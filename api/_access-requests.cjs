// api/_access-requests.cjs — Access Request system (1.0.88).
// Underscore-prefixed: NOT a serverless function (5-function limit).
// Routes arrive via api/state.js ?__ar=<route> (vercel.json rewrite
// /api/access-requests/<route>). POST JSON only.
// - submit: signed-in company user requests a module (optional note).
//   One pending request per user+module; resubmit updates the note.
//   Salary can never be requested (Main-Admin-only, permanent).
// - mine: caller's own requests with status.
// - list: Main Admin sees all; Company Admin own company only.
// - decide: approve grants View (module_grants for grant-locked,
//   removes module-access user deny, user_permissions allow row when
//   that table exists) or reject with optional reason. Audit-logged
//   in user_activity (best effort). Status shows on the locked
//   screen; no system message is sent (stated honestly in UI notes).
// Table: supabase/zbom-access-requests.sql (user runs it; until then
// routes answer an honest 503 naming the file).
"use strict";

const parity = require("./_parity.cjs");
const permissions = require("./_permissions.cjs");

const SQL_FILE = "supabase/zbom-access-requests.sql";
const ROUTES = new Set(["submit", "mine", "list", "decide"]);
const MODULES = permissions.PERMISSION_MODULES.filter((m) => !m.calculator);
const MODULE_BY_ID = Object.fromEntries(MODULES.map((m) => [m.id, m]));

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "Content-Length": Buffer.byteLength(body),
  });
  res.end(body);
}
function readJsonBody(req) {
  return new Promise((resolve) => {
    let data = "";
    req.on("data", (c) => { data += c; if (data.length > 65536) req.destroy(); });
    req.on("end", () => { try { resolve(JSON.parse(data || "{}")); } catch { resolve(null); } });
    req.on("error", () => resolve(null));
    req.on("close", () => resolve(null));
  });
}
const cap = (v, n) => String(v || "").trim().slice(0, n);
const norm = (v) => String(v || "").trim().toLowerCase();

function view(row) {
  return {
    id: row.id, userId: row.user_id, userName: row.user_name || "",
    companyId: row.company_id || null, companyName: row.company_name || "",
    department: row.department || "", moduleId: row.module_id,
    moduleLabel: (MODULE_BY_ID[row.module_id] || {}).label || row.module_id,
    note: row.note || "", status: row.status || "pending",
    rejectReason: row.reject_reason || "",
    createdAt: row.created_at || "", updatedAt: row.updated_at || "",
    decidedBy: row.decided_by || "", decidedAt: row.decided_at || null,
  };
}

async function audit(db, actor, action, detail) {
  try {
    await db.insert("user_activity", {
      actor, action, detail: JSON.stringify(detail || {}),
      created_at: new Date().toISOString(),
    });
  } catch { /* audit is best effort; decision already saved */ }
}

async function grantView(db, row, actor) {
  const userId = norm(row.user_id);
  const moduleId = row.module_id;
  // Grant-locked modules open via module_grants {moduleId:[ids]}.
  const grantRows = await db.select("module_grants", { limit: 50 });
  const grantRow = grantRows.find((r) => (r.company_id || null) === (row.company_id || null))
    || grantRows[0];
  if (grantRow) {
    const grants = { ...(grantRow.grants || {}) };
    const ids = new Set((grants[moduleId] || []).map(norm));
    ids.add(userId);
    grants[moduleId] = [...ids];
    await db.update("module_grants", { id: grantRow.id }, {
      grants, updated_at: new Date().toISOString(), updated_by: actor,
    });
  }
  // Deny-locked modules open by removing the user deny.
  const accessRows = await db.select("module_access", { limit: 50 });
  const accessRow = accessRows.find((r) => (r.company_id || null) === (row.company_id || null))
    || accessRows[0];
  // user_denies shape: { employeeId: [moduleId, ...] }
  if (accessRow && accessRow.user_denies && Array.isArray(accessRow.user_denies[userId])) {
    const userDenies = { ...accessRow.user_denies };
    userDenies[userId] = userDenies[userId].filter((m) => m !== moduleId);
    if (!userDenies[userId].length) delete userDenies[userId];
    await db.update("module_access", { id: accessRow.id }, {
      user_denies: userDenies, updated_at: new Date().toISOString(), updated_by: actor,
    });
  }
  // Allow-based permission row (View) when that table exists.
  try {
    await db.insert("user_permissions", {
      company_id: row.company_id || null, employee_id: userId,
      module_id: moduleId, action: "view", effect: "allow",
      updated_by: actor, updated_at: new Date().toISOString(),
    });
  } catch { /* permissions SQL may not be run yet; grants above apply */ }
}

async function dispatchAccessRequests(req, res, routeName, deps = {}) {
  if (!ROUTES.has(routeName)) return sendJson(res, 404, { ok: false, message: "Not found." });
  if (req.method !== "POST") return sendJson(res, 405, { ok: false, message: "Method Not Allowed" });
  let db = deps.db || null;
  if (!db) {
    try { db = require("./_admin.cjs").createSupabaseDb(); }
    catch {
      return sendJson(res, 503, { ok: false, message: "Access requests are not available right now. Please try again later." });
    }
  }
  const body = await readJsonBody(req);
  if (body === null) return sendJson(res, 400, { ok: false, message: "The request could not be read." });
  let session;
  try { session = await parity.resolveParitySession(db, req); }
  catch {
    return sendJson(res, 503, { ok: false, message: "Access requests are not available right now. Please try again later." });
  }
  const now = new Date().toISOString();
  try {
    if (routeName === "submit") {
      if (session.kind === "guest") {
        return sendJson(res, 401, { ok: false, code: "sign-in-required", message: "Sign in with your company account first, then request access." });
      }
      if (session.role === "free_user" || (session.scope && session.scope.isFree)) {
        return sendJson(res, 403, { ok: false, message: "A company account is needed to request module access. Apply for a company workspace first." });
      }
      const moduleId = cap(body.moduleId, 60);
      if (permissions.isSalaryModuleId(moduleId)) {
        return sendJson(res, 400, { ok: false, message: "Salary access cannot be requested." });
      }
      if (!MODULE_BY_ID[moduleId]) {
        return sendJson(res, 400, { ok: false, message: "Unknown module." });
      }
      const note = cap(body.note, 500);
      const existing = await db.select("access_requests", {
        eq: { user_id: session.employeeId, module_id: moduleId, status: "pending" },
      });
      if (existing.length) {
        const updated = await db.update("access_requests", { id: existing[0].id }, {
          note, updated_at: now,
        });
        return sendJson(res, 200, { ok: true, request: view(updated[0] || existing[0]), message: "Your access request is already pending — the note was updated." });
      }
      const row = await db.insert("access_requests", {
        user_id: session.employeeId, user_name: session.fullName || session.employeeId,
        company_id: (session.scope && session.scope.companyId) || null,
        company_name: (session.scope && session.scope.name) || "",
        department: (session.profile && session.profile.department) || "",
        module_id: moduleId, note, status: "pending",
        created_at: now, updated_at: now,
      });
      await audit(db, session.employeeId, "access-request-submitted", { moduleId });
      return sendJson(res, 200, { ok: true, request: view(row), message: "Access request sent. The Admin will review it." });
    }
    if (routeName === "mine") {
      if (session.kind === "guest") return sendJson(res, 401, { ok: false, message: "Sign in first." });
      const rows = await db.select("access_requests", {
        eq: { user_id: session.employeeId },
        order: { column: "created_at", ascending: false }, limit: 100,
      });
      return sendJson(res, 200, { ok: true, requests: rows.map(view) });
    }
    // list + decide: admins only.
    const isMain = session.kind === "main_admin";
    const isCompanyAdmin = session.role === "company_admin" || session.role === "admin";
    if (!isMain && !isCompanyAdmin) {
      return sendJson(res, 403, { ok: false, message: "Only an Admin can review access requests." });
    }
    const myCompanyId = (session.scope && session.scope.companyId) || null;
    const inScope = (row) => isMain || (row.company_id || null) === myCompanyId;
    if (routeName === "list") {
      const rows = await db.select("access_requests", {
        order: { column: "created_at", ascending: false }, limit: 500,
      });
      return sendJson(res, 200, { ok: true, requests: rows.filter(inScope).map(view) });
    }
    // decide
    const id = cap(body.id, 80);
    const decision = cap(body.decision, 20);
    if (!["approved", "rejected"].includes(decision)) {
      return sendJson(res, 400, { ok: false, message: "Decision must be approved or rejected." });
    }
    const rows = await db.select("access_requests", { eq: { id } });
    const row = rows[0];
    if (!row || !inScope(row)) return sendJson(res, 404, { ok: false, message: "Request not found." });
    if (row.status !== "pending") {
      return sendJson(res, 400, { ok: false, message: `This request was already ${row.status}.` });
    }
    if (decision === "approved"
      && row.module_id === "diaWiseSummary"
      && !isMain
      && (session.scope && session.scope.isSquare)) {
      return sendJson(res, 403, { ok: false, message: "Dia Wise Summary access in Square Fashions is given by the Main Admin only." });
    }
    const actor = session.employeeId || "admin";
    if (decision === "approved") await grantView(db, row, actor);
    const updated = await db.update("access_requests", { id: row.id }, {
      status: decision, reject_reason: decision === "rejected" ? cap(body.reason, 500) : "",
      decided_by: actor, decided_at: now, updated_at: now,
    });
    await audit(db, actor, `access-request-${decision}`, {
      moduleId: row.module_id, userId: row.user_id,
    });
    return sendJson(res, 200, {
      ok: true, request: view(updated[0] || row),
      message: decision === "approved"
        ? `Access approved — ${row.user_name || row.user_id} can now view ${(MODULE_BY_ID[row.module_id] || {}).label || row.module_id}.`
        : "Access request rejected.",
    });
  } catch (error) {
    const missing = /access_requests/.test(String(error && error.message))
      && /(404|42P01|PGRST205|does not exist|Could not find)/.test(String(error && error.message));
    return sendJson(res, 503, {
      ok: false,
      message: missing
        ? `Access requests are not set up yet. Run ${SQL_FILE} in the Supabase SQL editor, then reload.`
        : "Access requests are not available right now. Please try again later.",
    });
  }
}

module.exports = { dispatchAccessRequests, SQL_FILE, MODULES };
