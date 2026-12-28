// api/_seeds.cjs — bundled website seed masters, AUTHENTICATED ONLY
// (1.0.65, Access Management Batch A1).
//
// These files used to live under web/masters-data/ and were public
// static assets: anyone could fetch Knitting Team (with phone numbers),
// Machine Profile, SAP Assistant, Finish Type, Code Requirement,
// ROUTING lookup and the ZKNG template directly, bypassing every
// module gate. They now live under api/masters-data/ (files under
// api/ are bundled into the function via vercel.json includeFiles
// and are NOT served as public static files — same rule as
// api/materials-data/) and are served only through this handler,
// routed via the EXISTING api/state.js function
// (/api/seed/<name> rewrites to /api/state?__seed=<name>), so the
// site stays at exactly 5 serverless functions.
//
// Gate: guest / no token / invalid token -> 401, never any seed
// bytes. Signed-in users get the same module rule as the uploaded
// masters (moduleDataGate: denied module 403, expired validity
// 403). Main Admin is never gated. Salary is not in any seed
// (Knitting Team seed has no salary column — verified by tests) and is
// stripped again here as defence in depth for the manpower seed.
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const auth = require("./_auth.cjs");
const { stripSalaryKeys } = require("./_masters.cjs");

const SEED_DIR = path.join(__dirname, "masters-data");

// name -> { file, moduleId, label, contentType }
const SEED_DEFS = {
  "manpower.json": { file: "manpower.json", moduleId: "manpower", label: "Knitting Team", contentType: "application/json; charset=utf-8" },
  "machine-profile.json": { file: "machine-profile.json", moduleId: "machineProfile", label: "Machine Profile", contentType: "application/json; charset=utf-8" },
  "sap-assistant.json": { file: "sap-assistant.json", moduleId: "sapAssistant", label: "SAP Assistant", contentType: "application/json; charset=utf-8" },
  "finish-type.json": { file: "finish-type.json", moduleId: "finishType", label: "Finish Type Short Name", contentType: "application/json; charset=utf-8" },
  "code-requirement-preview.json": { file: "code-requirement-preview.json", moduleId: "codeRequirement", label: "Code Requirement File", contentType: "application/json; charset=utf-8" },
  "code-requirement.xlsx": { file: "code-requirement.xlsx", moduleId: "codeRequirement", label: "Code Requirement File", contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" },
  "routing-lookup.json": { file: "routing-lookup.json", moduleId: "routingUploadFormat", label: "ROUTING Upload File", contentType: "application/json; charset=utf-8" },
  "zkng-template.json": { file: "zkng-template.json", moduleId: "zkngMaterialUpload", label: "ZKNG Material Upload File", contentType: "application/json; charset=utf-8" },
  "zbom-all-master-files.xlsx": { file: "zbom-all-master-files.xlsx", moduleId: "masterFileUpload", label: "Master File Upload", contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", action: "download", adminOnly: true },
};

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "Content-Length": Buffer.byteLength(body),
  });
  res.end(body);
}

function hasAdminToken(req) {
  const header = String((req.headers && req.headers.authorization) || "");
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  const config = auth.loadAdminConfig();
  // Same Main Admin token definition as api/_masters.cjs /
  // api/_admin.cjs requireAdmin (env admin + Google allowlist).
  return Boolean(token && config.secret && auth.verifyToken(token, config.secret));
}

function hasBearerToken(req) {
  const header = String((req.headers && req.headers.authorization) || "");
  return header.startsWith("Bearer ") && Boolean(header.slice(7).trim());
}

// deps: { db (may be null), resolveSession(req), moduleDataGate }
// resolveSession/moduleDataGate are injected from api/_admin.cjs by
// api/state.js to avoid a circular require.
async function serveSeed(req, res, name, deps = {}) {
  const def = SEED_DEFS[name];
  if (!def) { sendJson(res, 404, { ok: false, message: "Not found." }); return; }
  if (req.method !== "GET") {
    res.writeHead(405, { Allow: "GET" });
    res.end("Method Not Allowed");
    return;
  }
  // Guest first, without touching the database: no token (or a token
  // that is not a Main Admin token and cannot resolve to a profile)
  // gets 401 and zero seed bytes.
  let session = hasAdminToken(req) ? { kind: "main_admin" } : { kind: "guest" };
  if (session.kind === "guest" && hasBearerToken(req) && deps.resolveSession) {
    try {
      session = await deps.resolveSession(req);
    } catch (error) {
      // A presented token whose rules cannot be loaded fails closed.
      console.log("ZBOM seed session failed: " + error.message);
      sendJson(res, 503, { ok: false, message: "Master data is not available right now." });
      return;
    }
  }
  if (!session || session.kind === "guest") {
    sendJson(res, 401, {
      ok: false, code: "sign-in-required",
      message: "Sign in to access " + def.label + ".",
    });
    return;
  }
  // Batch B1: the bundled seeds are Square Fashions data. Another
  // company's user (or a free user) gets the same 404 as a missing
  // seed — their company starts with its own empty masters, never
  // Square's seed fallback.
  if (session.kind !== "main_admin"
    && !(session.scope && session.scope.isSquare)) {
    sendJson(res, 404, { ok: false, code: "not-uploaded", message: "No uploaded master yet." });
    return;
  }
  if (def.adminOnly && session.kind !== "main_admin"
      && !["admin","main_admin","company_admin"].includes(session.access && session.access.role)) {
    sendJson(res, 403, { ok: false, code: "admin-only", message: "Download is Admin only." }); return;
  }
  if (deps.moduleDataGate) {
    const gate = deps.moduleDataGate(session, def.moduleId, def.label, def.action || "view");
    if (gate) { sendJson(res, gate.status, gate.payload); return; }
  }
  let bytes;
  try {
    bytes = fs.readFileSync(path.join(SEED_DIR, def.file));
  } catch (error) {
    sendJson(res, 503, { ok: false, message: "Master data is not available right now." });
    return;
  }
  if (name === "manpower.json") {
    // Defence in depth: salary never leaves the server, even if a
    // future seed rebuild accidentally included a salary column.
    try {
      const parsed = JSON.parse(bytes.toString("utf8"));
      if (Array.isArray(parsed.columns)
        && parsed.columns.some((c) => /salar|sellary/i.test(String(c)))) {
        const keep = parsed.columns
          .map((c, i) => (/salar|sellary/i.test(String(c)) ? -1 : i))
          .filter((i) => i >= 0);
        parsed.columns = keep.map((i) => parsed.columns[i]);
        parsed.rows = (parsed.rows || []).map((row) => keep.map((i) => row[i]));
      }
      bytes = Buffer.from(JSON.stringify(stripSalaryKeys(parsed)), "utf8");
    } catch (error) {
      sendJson(res, 503, { ok: false, message: "Master data is not available right now." });
      return;
    }
  }
  res.writeHead(200, {
    "Content-Type": def.contentType,
    "Cache-Control": "no-store",
    "Content-Length": bytes.length,
  });
  res.end(bytes);
}

module.exports = { SEED_DEFS, SEED_DIR, serveSeed };
