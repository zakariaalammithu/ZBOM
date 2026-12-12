// api/_persist.cjs — BOM Check persistence + Department files (1.0.64,
// parity Batch D). Underscore-prefixed: NOT a serverless function.
// Requests arrive through the EXISTING api/state.js function:
// vercel.json rewrites /api/persist/<route> to /api/state?__pd=<route>
// (site stays at exactly 5 functions: login/state/materials/admin/auth).
//
// BOM Check history mirrors desktop: every check/recheck run is kept
// (older records are never deleted by a new run), per signed-in user
// (desktop history is share-backed and admin-gated; online each
// admin's runs are private to that admin — another user asking for
// the id gets 404, never the report). The stored payload is the
// original BOM grid + per-row results so the report workbook can be
// rebuilt exactly after a reload, with the desktop export name
// ZBOM_BOM-Check-<Original>_<DD.MM.YYYY>_<HH-mm>.xlsx (client adds
// _1/_2 dedup against its own download names).
// Cap (honest): one run's stored payload is capped at ~2.5 MB JSON
// (Vercel body limit is ~4.5 MB). A typical BOM (hundreds of rows)
// is tens of KB. Over the cap the grid is dropped first, then the
// results; the history entry + totals always survive and say so.
//
// Department files mirror desktop uploadDepartmentFile: upload
// permission + own department (manage_all_data roles: every
// department), one file per slot name, history kept (latest 500
// listed), dedup file naming (name-1.ext). Online cap (honest):
// 2.5 MB per file (base64 in the request body under the 4.5 MB
// limit); desktop has no such cap. Stored in Supabase
// department_files; list/status never carries file data.
//
// Tables: supabase/zbom-persist-schema.sql (RLS on, no policies,
// service_role grant only).
"use strict";

const crypto = require("node:crypto");
const auth = require("./_auth.cjs");
const companyModule = require("./_company.cjs");
const permissionsModule = require("./_permissions.cjs");

const BOM_PAYLOAD_CAP = 2.5 * 1024 * 1024;
const DEPT_FILE_CAP = 2.5 * 1024 * 1024;
const MAX_BODY_BYTES = 3.9 * 1024 * 1024;

const ROUTES = new Set([
  "bom-save-run", "bom-history", "bom-run",
  "dept-list", "dept-upload", "dept-download",
]);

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
    let tooBig = false;
    req.on("data", (chunk) => {
      data += chunk;
      if (data.length > MAX_BODY_BYTES) { tooBig = true; req.destroy(); }
    });
    req.on("end", () => {
      if (tooBig) return resolve(null);
      try { resolve(JSON.parse(data || "{}")); } catch (error) { resolve(null); }
    });
    req.on("error", () => resolve(null));
    req.on("close", () => resolve(null));
  });
}

function supabaseDiag(error) {
  const raw = error && error.upstreamCode != null ? String(error.upstreamCode) : "";
  const host = error && /^[a-z0-9.-]{1,80}$/.test(String(error.upstreamHost || ""))
    ? String(error.upstreamHost) : null;
  return {
    upstreamStatus: error && Number.isInteger(error.upstreamStatus) ? error.upstreamStatus : null,
    upstreamCode: /^[A-Za-z0-9_]{3,12}$/.test(raw) ? raw : null,
    upstreamHost: host,
    serviceKeyPresent: Boolean(error && error.serviceKeyPresent),
    serviceKeyFormat: ["sb_secret", "sb_publishable", "sb_other", "jwt", "other", "missing"]
      .includes(error && error.serviceKeyFormat) ? error.serviceKeyFormat : "missing",
    serviceKeyLengthBucket: ["0", "1-20", "21-50", "51-100", "101-200", "201+"]
      .includes(error && error.serviceKeyLengthBucket) ? error.serviceKeyLengthBucket : "0",
  };
}

function capText(value, max) {
  return String(value == null ? "" : value).trim().slice(0, max);
}

// Session: main_admin (env token, no db needed for identity) or
// web_user (profile re-read via injected resolver from _admin.cjs).
// Guest/invalid = guest. Throws only on db failure for a web token.
async function resolveSession(db, req, deps) {
  const header = String((req.headers && req.headers.authorization) || "");
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  const config = auth.loadAdminConfig();
  if (!token || !config.secret) return { kind: "guest", employeeId: "", access: null };
  const adminUsername = auth.verifyToken(token, config.secret);
  if (adminUsername && adminUsername.toLowerCase() === config.username) {
    const scope = companyModule.squareScope(
      db ? await companyModule.loadSquareCompany(db) : null);
    const access = auth.adminAccess(config.username);
    access.company = companyModule.companyView(scope);
    return {
      kind: "main_admin", employeeId: "31001625",
      access,
      scope,
      validity: { expired: false, isMainAdmin: true },
    };
  }
  const webPayload = auth.verifyWebToken(token, config.secret);
  if (!webPayload || webPayload.mustChangePassword) {
    return { kind: "guest", employeeId: "", access: null };
  }
  const session = await deps.resolveWebSession(db, req);
  if (!session || session.kind !== "web_user") {
    return { kind: "guest", employeeId: "", access: null };
  }
  return session;
}

// Batch D: allow-based action check. Main Admin bypasses; a
// session without a matrix (legacy/unit shape) keeps prior rules.
function permDenied(session, moduleId, action) {
  if (!session || session.kind === "main_admin") return false;
  const matrix = session.modulePermissions
    || (session.access && session.access.modulePermissions) || null;
  if (!matrix) return false;
  return !permissionsModule.can(matrix, moduleId, action);
}
function isBomAdmin(session) {
  const role = session && session.access && session.access.role;
  return role === "admin" || role === "main_admin" || role === "company_admin";
}

function sessionScope(session) {
  return (session && session.scope) || companyModule.squareScope(null);
}

function bomHistoryView(row) {
  return {
    id: row.id,
    at: row.created_at,
    kind: row.kind || "check",
    bomFile: row.bom_file || "",
    yarnMasterAt: row.yarn_master_at || null,
    yarnMasterFile: row.yarn_master_file || "",
    totals: row.totals || {},
    reportName: row.report_name || "",
    hasReport: Boolean(row.payload && (row.payload.grid || row.payload.results)),
    truncated: Boolean(row.payload && row.payload.truncated),
  };
}

function deptFileView(row) {
  return {
    id: row.id,
    department: row.department,
    fileSlot: row.file_slot || "",
    file: row.file_name || "",
    size: Number(row.size) || 0,
    extension: row.extension || "",
    category: row.category || "attachment",
    uploadedBy: row.uploaded_by || "",
    uploadedAt: row.uploaded_at || null,
  };
}

function createPersistHandlers(deps = {}) {
  const db = deps.db;
  const nowFn = deps.now || (() => new Date());
  const logActivity = deps.logActivity || (async () => {});

  async function bomSaveRun(req, res, session, body) {
    if (!isBomAdmin(session) || permDenied(session, "lsmwBomUpload", "edit")) {
      sendJson(res, 403, { ok: false, message: "Access Restricted. Please sign in as Admin to run BOM Check." });
      return;
    }
    const run = body && body.run;
    if (!run || typeof run !== "object" || !run.totals) {
      sendJson(res, 400, { ok: false, message: "BOM Check result is missing." });
      return;
    }
    let payload = {
      grid: Array.isArray(body.grid) ? body.grid : null,
      sheetName: capText(body.sheetName, 100),
      headerRow: Number(body.headerRow) || 1,
      headers: Array.isArray(body.headers) ? body.headers.slice(0, 200) : [],
      results: Array.isArray(run.results) ? run.results : [],
      bomRows: Array.isArray(body.bomRows) ? body.bomRows : [],
      hasComponentCol: Boolean(body.hasComponentCol),
      hasMaterialDescCol: Boolean(body.hasMaterialDescCol),
      hasComponentDescCol: Boolean(body.hasComponentDescCol),
    };
    let truncated = "";
    if (JSON.stringify(payload).length > BOM_PAYLOAD_CAP) {
      payload = { ...payload, grid: null };
      truncated = "grid";
    }
    if (JSON.stringify(payload).length > BOM_PAYLOAD_CAP) {
      payload = { ...payload, results: [], bomRows: [] };
      truncated = "report";
    }
    if (truncated) payload.truncated = truncated;
    const id = capText(run.id, 80) || ("run-" + crypto.randomUUID());
    const scope = sessionScope(session);
    const row = {
      id,
      employee_id: session.employeeId,
      company_id: scope.isFree ? null : scope.companyId,
      kind: run.kind === "recheck" ? "recheck" : "check",
      bom_file: capText(run.bomFile, 300),
      yarn_master_at: run.yarnMasterAt || null,
      yarn_master_file: capText(run.yarnMasterFile, 300),
      totals: run.totals || {},
      report_name: capText(body.reportName, 300),
      payload,
      created_at: capText(run.at, 40) || nowFn().toISOString(),
    };
    try {
      const existingRows = await companyModule.selectRows(db, "bom_check_history", {
        eq: { id }, limit: 1,
      });
      const existing = existingRows[0] || null;
      if (existing && (String(existing.employee_id) !== String(session.employeeId)
        || !companyModule.rowMatchesScope(existing, scope))) {
        // Another user's/company's run id: indistinguishable 404.
        sendJson(res, 404, { ok: false, message: "That BOM Check history entry was not found." });
        return;
      }
      if (existing) await companyModule.updateRows(db, "bom_check_history", { id }, row);
      else await companyModule.insertRow(db, "bom_check_history", row);
    } catch (error) {
      sendJson(res, 503, {
        ok: false,
        message: "BOM Check history could not be saved. Run supabase/zbom-persist-schema.sql in the Supabase SQL editor if you have not yet.",
        ...supabaseDiag(error),
      });
      return;
    }
    await logActivity(session.employeeId, "bom-check", session.employeeId, {
      kind: row.kind, bomFile: row.bom_file, totals: row.totals,
    });
    sendJson(res, 200, {
      ok: true, id, truncated: truncated || null,
      message: truncated
        ? "Check saved to history. The report data was too large to store online in full (2.5 MB cap) — download the report now to keep the file."
        : "Check saved to your BOM Check history.",
    });
  }

  async function bomHistory(req, res, session) {
    if (!isBomAdmin(session) || permDenied(session, "lsmwBomUpload", "view")) {
      sendJson(res, 403, { ok: false, message: "Access Restricted. Please sign in as Admin to view BOM Check history." });
      return;
    }
    let rows;
    try {
      const allRows = await companyModule.selectRows(db, "bom_check_history", {
        eq: { employee_id: session.employeeId },
        columns: "id,employee_id,kind,bom_file,yarn_master_at,yarn_master_file,totals,report_name,created_at,company_id",
        order: { column: "created_at", ascending: false },
        limit: 500,
      });
      rows = (allRows || [])
        .filter((row) => companyModule.rowMatchesScope(row, sessionScope(session)))
        .slice(0, 200);
    } catch (error) {
      sendJson(res, 503, { ok: false, message: "BOM Check history is not available right now.", ...supabaseDiag(error) });
      return;
    }
    // hasReport needs payload presence; the column list above skips
    // the payload itself, so report availability is resolved on open.
    sendJson(res, 200, {
      ok: true,
      history: rows.map((row) => ({ ...bomHistoryView(row), hasReport: true })),
    });
  }

  async function bomRun(req, res, session, body) {
    if (!isBomAdmin(session) || permDenied(session, "lsmwBomUpload", "view")) {
      sendJson(res, 403, { ok: false, message: "Access Restricted. Please sign in as Admin to view BOM Check history." });
      return;
    }
    const id = capText(body && body.id, 80);
    let rows;
    try {
      rows = await db.select("bom_check_history", { eq: { id }, limit: 1 });
    } catch (error) {
      sendJson(res, 503, { ok: false, message: "BOM Check history is not available right now.", ...supabaseDiag(error) });
      return;
    }
    const row = rows[0] || null;
    // Per-user + per-company privacy: another admin's/company's run
    // is indistinguishable from a missing one.
    if (!row || String(row.employee_id) !== String(session.employeeId)
      || !companyModule.rowMatchesScope(row, sessionScope(session))) {
      sendJson(res, 404, { ok: false, message: "That BOM Check history entry was not found." });
      return;
    }
    sendJson(res, 200, { ok: true, entry: bomHistoryView(row), payload: row.payload || {} });
  }

  function deptGate(session, department) {
    if (!session || session.kind === "guest") {
      return { status: 401, message: "Sign in before using department files." };
    }
    const scope = sessionScope(session);
    if (scope.isFree) {
      return { status: 403, message: "Free accounts can use the calculators. Apply for a company workspace to access company data." };
    }
    if (scope.closed) {
      return { status: 403, message: "This company workspace is closed. Please contact the Super Admin." };
    }
    if (session.validity && session.validity.expired) {
      return { status: 403, message: "Your Account Validity Has Expired! Please request the Admin to renew your account access." };
    }
    const access = session.access || {};
    const permissions = access.permissions || [];
    const matrix = session.modulePermissions || access.modulePermissions || null;
    if (matrix) {
      if (!permissionsModule.can(matrix, "departmentFiles", "upload")) {
        return { status: 403, message: "You do not have upload permission for Department Files. Please contact the Admin." };
      }
    } else if (!permissions.includes("upload")) {
      return { status: 403, message: "Your role does not have file-upload permission." };
    }
    const allowed = access.departments || [];
    if (department && !allowed.includes(department)) {
      return { status: 403, message: "You do not have upload permission for " + department + "." };
    }
    return null;
  }

  async function deptList(req, res, session) {
    if (!session || session.kind === "guest") {
      sendJson(res, 401, { ok: false, message: "Sign in before using department files." });
      return;
    }
    if (sessionScope(session).isFree) {
      sendJson(res, 403, { ok: false, code: "free-user", message: "Free accounts can use the calculators. Apply for a company workspace to access company data." });
      return;
    }
    if (permDenied(session, "departmentFiles", "view")) {
      sendJson(res, 403, { ok: false, code: "module-denied", message: "You do not have view permission for Department Files. Please contact the Admin." });
      return;
    }
    let rows;
    try {
      const allRows = await companyModule.selectRows(db, "department_files", {
        columns: "id,department,file_slot,file_name,size,extension,category,uploaded_by,uploaded_at,company_id",
        order: { column: "uploaded_at", ascending: false },
        limit: 1000,
      });
      rows = (allRows || [])
        .filter((row) => companyModule.rowMatchesScope(row, sessionScope(session)))
        .slice(0, 500);
    } catch (error) {
      sendJson(res, 503, {
        ok: false,
        message: "Department files are not available yet. Run supabase/zbom-persist-schema.sql in the Supabase SQL editor first.",
        ...supabaseDiag(error),
      });
      return;
    }
    const allowed = (session.access && session.access.departments) || [];
    const visible = rows.filter((row) =>
      row.department === "Material Related Files" || allowed.includes(row.department));
    const statuses = {};
    for (const row of visible) {
      if (!statuses[row.department]) {
        statuses[row.department] = {
          department: row.department, files: 0,
          lastFile: row.file_name || "", lastUploadedAt: row.uploaded_at || null,
          lastUploadedBy: row.uploaded_by || "",
        };
      }
      statuses[row.department].files += 1;
    }
    sendJson(res, 200, {
      ok: true,
      files: visible.map(deptFileView),
      departmentStatuses: statuses,
    });
  }

  async function deptUpload(req, res, session, body) {
    const department = capText(body && body.department, 120);
    const fileSlot = capText(body && body.fileSlot, 200);
    const gate = deptGate(session, department === "Material Related Files" ? "" : department);
    if (gate) { sendJson(res, gate.status, { ok: false, message: gate.message }); return; }
    if (department === "Material Related Files"
      && !(session.access.permissions || []).includes("manage_all_data")
      && session.kind !== "main_admin") {
      sendJson(res, 403, { ok: false, message: "Material Related Files are managed by Master User / Admin roles." });
      return;
    }
    if (!department || !fileSlot) {
      sendJson(res, 400, { ok: false, message: "Enter the separate file name / slot before uploading." });
      return;
    }
    const dataB64 = typeof (body && body.dataB64) === "string" ? body.dataB64 : "";
    const size = Number(body && body.size) || 0;
    if (!dataB64 || !size) {
      sendJson(res, 400, { ok: false, message: "Choose a file to upload first." });
      return;
    }
    if (size > DEPT_FILE_CAP || dataB64.length > Math.ceil(DEPT_FILE_CAP * 1.4)) {
      sendJson(res, 413, {
        ok: false,
        message: "Department files on the website are limited to 2.5 MB per file. This file is larger — upload it from the desktop app instead.",
      });
      return;
    }
    let fileName = capText(body.fileName, 300).replace(/[\\/]/g, "-") || "file";
    let existing = [];
    try {
      const existingRows = await companyModule.selectRows(db, "department_files", {
        eq: { department }, columns: "file_name,company_id", limit: 1000,
      });
      existing = (existingRows || [])
        .filter((row) => companyModule.rowMatchesScope(row, sessionScope(session)));
    } catch (error) {
      sendJson(res, 503, { ok: false, message: "Department files are not available yet. Run supabase/zbom-persist-schema.sql in the Supabase SQL editor first.", ...supabaseDiag(error) });
      return;
    }
    const names = new Set(existing.map((r) => String(r.file_name || "").toLowerCase()));
    if (names.has(fileName.toLowerCase())) {
      const dot = fileName.lastIndexOf(".");
      const stem = dot > 0 ? fileName.slice(0, dot) : fileName;
      const ext = dot > 0 ? fileName.slice(dot) : "";
      let n = 1;
      while (names.has((stem + "-" + n + ext).toLowerCase())) n += 1;
      fileName = stem + "-" + n + ext;
    }
    const extension = (fileName.match(/\.[^.]*$/) || [""])[0].toLowerCase();
    const scope = sessionScope(session);
    const row = {
      id: "dept-" + crypto.randomUUID(),
      company_id: scope.isFree ? null : scope.companyId,
      department,
      file_slot: fileSlot,
      file_name: fileName,
      size,
      extension,
      category: /\.(xlsx|xls|csv)$/i.test(fileName) ? "data" : "attachment",
      mime: capText(body.mime, 120) || "application/octet-stream",
      data_b64: dataB64,
      uploaded_by: (session.access && session.access.fullName) || session.employeeId,
      uploaded_by_id: session.employeeId,
      uploaded_at: nowFn().toISOString(),
    };
    try {
      await companyModule.insertRow(db, "department_files", row);
    } catch (error) {
      sendJson(res, 503, { ok: false, message: "The file could not be saved. Run supabase/zbom-persist-schema.sql in the Supabase SQL editor if you have not yet.", ...supabaseDiag(error) });
      return;
    }
    await logActivity(session.employeeId, "department-file-upload", session.employeeId, {
      department, fileSlot, file: fileName, size,
    });
    sendJson(res, 200, {
      ok: true,
      message: fileSlot + ": " + fileName + " uploaded separately for " + department + ".",
      manifest: deptFileView(row),
    });
  }

  async function deptDownload(req, res, session, body) {
    if (!session || session.kind === "guest") {
      sendJson(res, 401, { ok: false, message: "Sign in before using department files." });
      return;
    }
    if (sessionScope(session).isFree) {
      sendJson(res, 403, { ok: false, code: "free-user", message: "Free accounts can use the calculators. Apply for a company workspace to access company data." });
      return;
    }
    if (permDenied(session, "departmentFiles", "download")) {
      sendJson(res, 403, { ok: false, code: "module-denied", message: "You do not have download permission for Department Files. Please contact the Admin." });
      return;
    }
    const id = capText(body && body.id, 100);
    let rows;
    try {
      rows = await db.select("department_files", { eq: { id }, limit: 1 });
    } catch (error) {
      sendJson(res, 503, { ok: false, message: "Department files are not available right now.", ...supabaseDiag(error) });
      return;
    }
    const row = rows[0] || null;
    const allowed = (session.access && session.access.departments) || [];
    if (!row || !companyModule.rowMatchesScope(row, sessionScope(session))
      || (row.department !== "Material Related Files" && !allowed.includes(row.department))) {
      sendJson(res, 404, { ok: false, message: "That department file was not found." });
      return;
    }
    sendJson(res, 200, {
      ok: true, file: deptFileView(row), mime: row.mime || "application/octet-stream",
      dataB64: row.data_b64 || "",
    });
  }

  return { bomSaveRun, bomHistory, bomRun, deptList, deptUpload, deptDownload };
}

async function dispatchPersist(req, res, route, deps = {}) {
  if (!ROUTES.has(route)) {
    sendJson(res, 404, { ok: false, message: "Not found." });
    return;
  }
  if (req.method !== "POST") {
    res.writeHead(405, { Allow: "POST" });
    res.end("Method Not Allowed");
    return;
  }
  // Guest first (1.0.65, Batch A1): every persist route is private
  // (BOM history / department files). No token or a token that is
  // not a valid ZBOM session is 401 before the body/database, so a
  // guest never gets 404/405/503 or any company data here.
  const header = String((req.headers && req.headers.authorization) || "");
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  const config = auth.loadAdminConfig();
  const webPayload = token && config.secret ? auth.verifyWebToken(token, config.secret) : null;
  const tokenValid = Boolean(token && config.secret && (
    (auth.verifyToken(token, config.secret)
      && auth.verifyToken(token, config.secret).toLowerCase() === config.username)
    || (webPayload && !webPayload.mustChangePassword)));
  if (!tokenValid) {
    sendJson(res, 401, { ok: false, code: "sign-in-required", message: "Sign in before using department files or BOM Check history." });
    return;
  }
  const body = await readJsonBody(req);
  if (body === null) {
    sendJson(res, 413, { ok: false, message: "Request is too large or invalid." });
    return;
  }
  let db = deps.db || null;
  if (!db) {
    try {
      db = require("./_admin.cjs").createSupabaseDb();
    } catch (error) {
      sendJson(res, 503, { ok: false, message: "Online storage is not available right now.", ...supabaseDiag(error) });
      return;
    }
  }
  const resolveDeps = {
    resolveWebSession: deps.resolveWebSession
      || ((d, r) => require("./_admin.cjs").resolveWebSession(d, r)),
  };
  let session;
  try {
    session = await resolveSession(db, req, resolveDeps);
  } catch (error) {
    sendJson(res, 503, { ok: false, message: "Online storage is not available right now.", ...supabaseDiag(error) });
    return;
  }
  const handlers = createPersistHandlers({ db, now: deps.now, logActivity: deps.logActivity });
  const map = {
    "bom-save-run": handlers.bomSaveRun,
    "bom-history": handlers.bomHistory,
    "bom-run": handlers.bomRun,
    "dept-list": handlers.deptList,
    "dept-upload": handlers.deptUpload,
    "dept-download": handlers.deptDownload,
  };
  await map[route](req, res, session, body);
}

module.exports = {
  ROUTES, BOM_PAYLOAD_CAP, DEPT_FILE_CAP,
  createPersistHandlers, dispatchPersist, bomHistoryView, deptFileView,
};
