// api/_masters.cjs — website shared masters (1.0.58).
// Underscore-prefixed: NOT a serverless function. Admin save/list route
// through api/admin.js; signed-in read routes through api/state.js
// (vercel.json rewrites). Never add an api/ route file (Hobby limit).
//
// The browser does the Excel parse + merge with the SAME engine code the
// web modules already use (web/web-erp.js), then POSTs the merged dataset
// here for durable storage in Supabase (table: masters). Reads serve the
// uploaded dataset; the web app falls back to its bundled seed when no
// upload exists or this endpoint errors — never a blank page.
//
// Salary hard rule: Knitting Team payloads are stripped of every salary-ish
// key server-side before storage, whatever the client sent.
"use strict";

const zlib = require("node:zlib");
const auth = require("./_auth.cjs");
const companyModule = require("./_company.cjs");

const MAX_MASTER_BYTES = 3.8 * 1024 * 1024; // under Vercel's ~4.5 MB body limit

const MASTER_DEFS = {
  // Access Management Batch A1 (1.0.65): NO master is public-read.
  // Guests get only the public calculators (no private API); every
  // master below requires sign-in plus its module rule.
  manpower: { label: "Knitting Team", publicRead: false },
  machineProfile: { label: "Machine Profile", publicRead: false },
  sapAssistant: { label: "SAP Assistant", publicRead: false },
  // Dia Wise stored data is grant-locked like desktop (1.0.60): the
  // Main Admin and users with the diaWiseSummary grant may read it;
  // guests and users without the grant may not.
  diaWiseSummary: { label: "Dia Wise Summary (Z Summary)", publicRead: false },
  // Frozen seed masters (1.0.64, parity Batch D): desktop REPLACES
  // these master files wholesale (no merge — merge-only masters are
  // SAP Assistant / Knitting Team / Machine Profile above). The browser
  // parses the uploaded workbook into the same compact shape the
  // bundled seed JSON uses and POSTs it here; reads serve the upload,
  // seed fallback when none. Upload stays Main-Admin-only through
  // /api/admin/masters/<key> (existing masters system); desktop also
  // lets master_user/admin upload — on the website those roles get
  // the honest Main-Admin message (panel authority), documented.
  zkng: { label: "ZKNG Master", publicRead: false },
  lsmwBom: { label: "LSMW BOM Master", publicRead: false },
  routing: { label: "ROUTING Master", publicRead: false },
  characteristics: { label: "Characteristics Master", publicRead: false },
  finishType: { label: "Finish Type Short Name", publicRead: false },
  summary: { label: "Circular Knitting Summary", publicRead: false },
  codeRequirement: { label: "Code Requirement File", publicRead: false },
  // Yarn for BOM Check master (1.0.64): admin-uploaded on desktop,
  // replace semantics. Signed-in read only (guests never had it).
  yarnBomCheck: { label: "Yarn for BOM Check", publicRead: false },
  // Fabric Master (1.0.64): the compact index is ~17.9 MB JSON but
  // only ~2.1 MB gzipped (measured 2026-12-11 on the bundled index),
  // so the browser gzips + base64s it (~2.8 MB, under the 4.5 MB
  // body limit) and /api/materials serves the uploaded index,
  // falling back to the bundled one. Never served raw to browsers:
  // publicRead false and getMaster refuses this key outright.
  fabricMaster: { label: "Fabric Master", publicRead: false },
  // Department list managed in-app (1.0.64): rows of {name}.
  departments: { label: "Departments", publicRead: false },
  knittingSop: { label: "Knitting SOP", publicRead: false },
  subcontractStatus: { label: "Subcontract Status", publicRead: false },
};

// Safe diagnostic for 503 bodies (1.0.62) -- duplicated 4-liner from
// api/_admin.cjs supabaseDiag to avoid a circular require (_admin
// requires this module). ONLY upstream status + sanitized code;
// never upstream message/hint, URL, key, or payload.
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

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "Content-Length": Buffer.byteLength(body),
  });
  res.end(body);
}

function readBody(req, cap) {
  return new Promise((resolve) => {
    let data = "";
    let over = false;
    req.on("data", (chunk) => {
      data += chunk;
      if (data.length > cap) { over = true; req.destroy(); }
    });
    req.on("end", () => resolve(over ? null : data));
    req.on("error", () => resolve(null));
  });
}

function stripSalaryKeys(value) {
  if (Array.isArray(value)) return value.map(stripSalaryKeys);
  if (value && typeof value === "object") {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      if (/salar|sellary/i.test(k)) continue;
      out[k] = stripSalaryKeys(v);
    }
    return out;
  }
  return value;
}

function masterRowCount(key, payload) {
  if (!payload || typeof payload !== "object") return 0;
  if (key === "sapAssistant") {
    return Object.values(payload.tables || {}).reduce(
      (sum, t) => sum + (Array.isArray(t && t.rows) ? t.rows.length : 0), 0);
  }
  if (key === "fabricMaster") return Number(payload.rowCount) || 0;
  if (key === "zkng") return payload.cells && typeof payload.cells === "object" ? Object.keys(payload.cells).length : 0;
  if (key === "routing") return payload.entries && typeof payload.entries === "object" ? Object.keys(payload.entries).length : 0;
  return Array.isArray(payload.rows) ? payload.rows.length : 0;
}

// Returns { ok, payload, rowCount } or { ok:false, status, message }.
function validateMasterPayload(key, payload, fromGzip) {
  if (!MASTER_DEFS[key]) return { ok: false, status: 404, message: "Unknown master." };
  // Gzip transport (1.0.101): large masters (Yarn 36k rows, Circular
  // Knitting Summary) exceed the ~3.8 MB request cap as plain JSON.
  // Clients gzip the payload; the server stores the plain payload.
  if (payload && typeof payload.gzipPayloadB64 === "string" && payload.gzipPayloadB64) {
    if (payload.gzipPayloadB64.length > 3.9 * 1024 * 1024) {
      return { ok: false, status: 413, message: "Master data is too large to save online even gzipped (limit about 3.9 MB)." };
    }
    try {
      const inner = JSON.parse(zlib.gunzipSync(Buffer.from(payload.gzipPayloadB64, "base64"), { maxOutputLength: 40 * 1024 * 1024 }).toString("utf8"));
      return validateMasterPayload(key, inner, true);
    } catch (error) {
      return { ok: false, status: 400, message: "Master data could not be decompressed." };
    }
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return { ok: false, status: 400, message: "Master data is missing." };
  }
  let clean = payload;
  if (key === "manpower") {
    clean = stripSalaryKeys(payload);
    // Person photo (1.0.102): only a small image data URL may be
    // stored; anything else is blanked server-side, whatever the
    // client sent (same hard-rule style as salary stripping).
    if (Array.isArray(clean.rows)) {
      for (const row of clean.rows) {
        if (row && typeof row === "object" && "photo" in row) {
          const photo = typeof row.photo === "string" ? row.photo.trim() : "";
          row.photo = photo.length <= 32000
            && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(photo) ? photo : "";
        }
      }
    }
  }
  if (key === "sapAssistant") {
    if (!clean.tables || typeof clean.tables !== "object" || !Array.isArray(clean.sheetOrder)) {
      return { ok: false, status: 400, message: "SAP Assistant data shape is invalid." };
    }
  } else if (key === "fabricMaster") {
    if (typeof clean.gzipB64 !== "string" || !clean.gzipB64
      || !Array.isArray(clean.columns) || !clean.columns.length
      || !(Number(clean.rowCount) > 0)) {
      return { ok: false, status: 400, message: "Fabric Master data shape is invalid." };
    }
    // gzip+base64 of the real index measured ~2.8 MB; cap with headroom
    // under Vercel's ~4.5 MB body limit.
    if (clean.gzipB64.length > 3.9 * 1024 * 1024) {
      return { ok: false, status: 413, message: "Fabric Master is too large to save from the website (gzip limit about 3.9 MB). Split is not supported — use the desktop master + rebuild." };
    }
  } else if (key === "zkng") {
    if (!clean.cells || typeof clean.cells !== "object" || Array.isArray(clean.cells)) {
      return { ok: false, status: 400, message: "ZKNG Master data shape is invalid (template cells missing)." };
    }
  } else if (key === "routing") {
    if (!clean.entries || typeof clean.entries !== "object" || Array.isArray(clean.entries)) {
      return { ok: false, status: 400, message: "ROUTING Master data shape is invalid (lookup entries missing)." };
    }
  } else if (!Array.isArray(clean.rows)) {
    return { ok: false, status: 400, message: MASTER_DEFS[key].label + " data shape is invalid." };
  }
  if (key === "knittingSop" && (!Array.isArray(clean.rows) || clean.rows.some((r) => !r || typeof r !== "object" || !r.fields || typeof r.fields !== "object"))) {
    return { ok: false, status: 400, message: "Knitting SOP data shape is invalid." };
  }
  const rowCount = masterRowCount(key, clean);
  if (!rowCount && key !== "knittingSop") return { ok: false, status: 400, message: "Master data has no rows — refusing to save an empty master." };
  if (!fromGzip && JSON.stringify(clean).length > MAX_MASTER_BYTES) {
    return { ok: false, status: 413, message: "Master data is too large to save from the panel (limit about 3.8 MB)." };
  }
  return { ok: true, payload: clean, rowCount };
}

function masterView(row) {
  if (!row) return null;
  return {
    key: row.key,
    companyId: row.company_id || null,
    label: MASTER_DEFS[row.key] ? MASTER_DEFS[row.key].label : row.key,
    rowCount: row.row_count,
    sourceFilename: row.source_filename || "",
    updatedAt: row.updated_at || null,
    updatedBy: row.updated_by || "",
  };
}

function hasAdminToken(req) {
  const header = String((req.headers && req.headers.authorization) || "");
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  const config = auth.loadAdminConfig();
  return Boolean(token && config.secret && auth.verifyToken(token, config.secret));
}

// Master key -> module-access module id (same ids as desktop).
const MASTER_MODULE_IDS = {
  manpower: "manpower",
  machineProfile: "machineProfile",
  sapAssistant: "sapAssistant",
  diaWiseSummary: "diaWiseSummary",
  zkng: "zkngMaterialUpload",
  lsmwBom: "lsmwBomUpload",
  routing: "routingUploadFormat",
  characteristics: "characteristicsUpload",
  finishType: "finishType",
  summary: "summary",
  codeRequirement: "codeRequirement",
  yarnBomCheck: "lsmwBomUpload",
  fabricMaster: "materials",
  departments: "department",
  knittingSop: "knittingSop",
  subcontractStatus: "subcontractStatus",
};

function createMasterHandlers(deps = {}) {
  const db = deps.db;
  // Session resolution + data gate injected from api/_admin.cjs
  // (resolveWebSession / moduleDataGate) to avoid a circular require.
  // Without them (direct unit calls) only the Main Admin token counts,
  // exactly as before 1.0.60.
  const resolveSession = deps.resolveSession || null;
  const moduleDataGate = deps.moduleDataGate || null;
  const nowFn = deps.now || (() => new Date());
  const logActivity = deps.logActivity || (async () => {});
  // Master sync bridge (1.0.59): signing helpers injected from
  // api/_admin.cjs to avoid a circular require.
  const signUpdateFile = deps.signUpdateFile || null;
  const signingKeyPem = deps.signingKeyPem || (() => "");
  const newFileId = deps.newFileId || (() => "master-" + Date.now().toString(36));

  // Batch B1 company scoping. Panel handlers pass the resolved
  // scope; direct/unit calls default to the legacy Square scope.
  // A master row belongs to exactly one company: another company's
  // row is invisible (404 / not-uploaded), never served as a
  // fallback. The bundled Square seed fallback is client-side and
  // the seed endpoint is Square-only, so a new company starts with
  // its own empty masters.
  function effectiveScope(scope) {
    return scope || companyModule.squareScope(null);
  }
  async function findMasterRow(key, scope) {
    const rows = await companyModule.selectRows(db, "masters", { eq: { key } });
    return (rows || []).find((row) => companyModule.rowMatchesScope(row, effectiveScope(scope))) || null;
  }
  async function saveMasterRow(key, scope, fields) {
    const effective = effectiveScope(scope);
    const existing = await findMasterRow(key, effective);
    const row = { key, ...fields, company_id: effective.companyId };
    if (existing) {
      const eq = existing.company_id
        ? { key, company_id: existing.company_id }
        : { key };
      const opts = existing.company_id ? undefined : { isNull: ["company_id"] };
      const updated = await companyModule.updateRows(db, "masters", eq, row, opts);
      return (updated && updated[0]) || { ...existing, ...row };
    }
    return companyModule.insertRow(db, "masters", row);
  }

  // GET /api/admin/masters — status of every master (no payloads).
  const listMasters = async (req, res, scope) => {
    if (req.method !== "GET") { res.writeHead(405, { Allow: "GET" }); res.end("Method Not Allowed"); return; }
    let rows = [];
    try {
      rows = await companyModule.selectRows(db, "masters", {});
    } catch (error) {
      sendJson(res, 503, { ok: false, message: "Master storage is not available yet. Run supabase/zbom-masters-schema.sql in the Supabase SQL editor first.", ...supabaseDiag(error) });
      return;
    }
    const effective = effectiveScope(scope);
    const byKey = {};
    for (const row of rows || []) {
      if (companyModule.rowMatchesScope(row, effective)) byKey[row.key] = row;
    }
    sendJson(res, 200, {
      ok: true,
      masters: Object.keys(MASTER_DEFS).map((key) => ({
        key,
        label: MASTER_DEFS[key].label,
        publicRead: MASTER_DEFS[key].publicRead,
        uploaded: Boolean(byKey[key]),
        ...(byKey[key] ? masterView(byKey[key]) : { rowCount: 0, sourceFilename: "", updatedAt: null, updatedBy: "" }),
      })),
      company: companyModule.companyView(effective),
      fabricMasterNote: effective.isSquare
        ? "Fabric Master uploads are gzipped in the browser (~2.1 MB for the current index) and served by /api/materials; the bundled index is the fallback."
        : "Fabric Master uploads are gzipped in the browser and served by /api/materials for your company only. There is no bundled fallback for other companies.",
    });
  };

  // POST /api/admin/masters/<key> { payload, sourceFilename }
  // Auth is enforced by dispatchAdmin before this runs.
  const saveMaster = (key) => async (req, res, actor, parsedBody, scope) => {
    if (req.method !== "POST") { res.writeHead(405, { Allow: "POST" }); res.end("Method Not Allowed"); return; }
    let body = parsedBody || null;
    if (!body) {
      const raw = await readBody(req, MAX_MASTER_BYTES + 65536);
      try { body = raw ? JSON.parse(raw) : null; } catch (error) { body = null; }
    }
    if (!body) {
      sendJson(res, 413, { ok: false, message: "Upload is too large or invalid (limit about 3.8 MB)." });
      return;
    }
    const checked = validateMasterPayload(key, body.payload);
    if (!checked.ok) { sendJson(res, checked.status, { ok: false, message: checked.message }); return; }
    const nowIso = nowFn().toISOString();
    let saved;
    try {
      saved = await saveMasterRow(key, scope, {
        payload: checked.payload,
        row_count: checked.rowCount,
        source_filename: String(body.sourceFilename || "").slice(0, 300),
        updated_at: nowIso,
        updated_by: actor || "",
      });
    } catch (error) {
      console.log("ZBOM master save failed: " + error.message);
      sendJson(res, 503, { ok: false, message: "Master could not be saved. Run supabase/zbom-masters-schema.sql in the Supabase SQL editor if you have not yet, then try again.", ...supabaseDiag(error) });
      return;
    }
    await logActivity(actor || "", "master-upload", null, { key, rowCount: checked.rowCount, sourceFilename: String(body.sourceFilename || "") }, effectiveScope(scope));
    sendJson(res, 200, { ok: true, master: masterView(saved || { key, row_count: checked.rowCount, source_filename: body.sourceFilename || "", updated_at: nowIso, updated_by: actor || "" }) });
  };

  // Shared session resolution for the read / versions / publish
  // paths (1.0.100). Returns { session } or { error: {status,payload} }.
  // Guest is decided before the database is touched where possible;
  // a signed-in caller whose rules cannot load fails closed (503).
  async function resolveMasterSession(req) {
    let session = hasAdminToken(req)
      ? { kind: "main_admin", tokenKind: "main_admin", scope: companyModule.squareScope(null) }
      : { kind: "guest" };
    if (resolveSession && session.kind === "guest") {
      try {
        session = await resolveSession(req);
      } catch (error) {
        const header = String((req.headers && req.headers.authorization) || "");
        if (header.startsWith("Bearer ")) {
          console.log("ZBOM master session failed: " + error.message);
          return { error: { status: 503, payload: { ok: false, message: "Master storage is not available right now.", ...supabaseDiag(error) } } };
        }
        session = { kind: "guest" };
      }
    }
    if (session.kind === "main_admin" && db
      && session.scope && session.scope.isSquare && !session.scope.companyId) {
      try {
        const square = await companyModule.loadSquareCompany(db);
        if (square) session = { ...session, scope: companyModule.squareScope(square) };
      } catch (error) { /* legacy Square scope still applies */ }
    }
    return { session };
  }

  function masterGate(session, key, action) {
    if (moduleDataGate) {
      return moduleDataGate(session, MASTER_MODULE_IDS[key], MASTER_DEFS[key].label, action || "view");
    }
    return session.kind === "main_admin" ? null
      : { status: 401, payload: { ok: false, message: "Main Admin sign-in is required." } };
  }

  // GET /api/masters/versions — lightweight version map for the
  // 5-second propagation poll (1.0.100). Only masters the caller may
  // VIEW are listed, company-scoped, metadata only (never payloads,
  // never salary). A cleared master is simply absent, which clients
  // read as "fall back to seed / empty".
  const getMasterVersions = async (req, res) => {
    if (req.method !== "GET") { res.writeHead(405, { Allow: "GET" }); res.end("Method Not Allowed"); return; }
    const resolved = await resolveMasterSession(req);
    if (resolved.error) { sendJson(res, resolved.error.status, resolved.error.payload); return; }
    const session = resolved.session;
    if (session.kind === "guest") {
      sendJson(res, 401, { ok: false, code: "sign-in-required", message: "Sign in to access master updates." });
      return;
    }
    if (!db) {
      sendJson(res, 503, { ok: false, message: "Master storage is not available right now.", ...supabaseDiag(null) });
      return;
    }
    let rows;
    try {
      rows = await companyModule.selectRows(db, "masters", {});
    } catch (error) {
      sendJson(res, 503, { ok: false, message: "Master storage is not available right now.", ...supabaseDiag(error) });
      return;
    }
    const versions = {};
    for (const row of rows || []) {
      if (!MASTER_DEFS[row.key]) continue;
      if (!companyModule.rowMatchesScope(row, effectiveScope(session.scope))) continue;
      if (masterGate(session, row.key, "view")) continue;
      versions[row.key] = {
        label: MASTER_DEFS[row.key].label,
        updatedAt: row.updated_at || null,
        updatedBy: row.updated_by || "",
        rowCount: row.row_count || 0,
        sourceFilename: row.source_filename || "",
      };
    }
    sendJson(res, 200, { ok: true, versions, serverTime: nowFn().toISOString() });
  };

  // POST /api/masters/publish { key, payload, sourceFilename } —
  // desktop Admin upload publishing online (1.0.100) so website users
  // receive it within seconds. Same validation + salary strip as the
  // panel save; the caller needs UPLOAD permission for that module
  // (Main Admin / Company Admin / Master User matrix), company-scoped.
  const publishMaster = async (req, res) => {
    if (req.method !== "POST") { res.writeHead(405, { Allow: "POST" }); res.end("Method Not Allowed"); return; }
    const resolved = await resolveMasterSession(req);
    if (resolved.error) { sendJson(res, resolved.error.status, resolved.error.payload); return; }
    const session = resolved.session;
    if (session.kind === "guest") {
      sendJson(res, 401, { ok: false, code: "sign-in-required", message: "Sign in to publish master updates." });
      return;
    }
    const raw = await readBody(req, MAX_MASTER_BYTES + 65536);
    let body = null;
    try { body = raw ? JSON.parse(raw) : null; } catch (error) { body = null; }
    if (!body || !MASTER_DEFS[body.key]) {
      sendJson(res, 400, { ok: false, message: "Master publish request is invalid or too large (limit about 3.8 MB)." });
      return;
    }
    const key = body.key;
    let gate = masterGate(session, key, "upload");
    if (gate && body.viaMasterFileUpload && moduleDataGate) {
      // One-workbook Master File Upload: explicit per-user Allow on
      // masterFileUpload replaces the per-module upload gate.
      gate = moduleDataGate(session, "masterFileUpload", "Master File Upload", "upload");
    }
    if (gate) { sendJson(res, gate.status, gate.payload); return; }
    if (!db) {
      sendJson(res, 503, { ok: false, message: "Master storage is not available right now.", ...supabaseDiag(null) });
      return;
    }
    const checked = validateMasterPayload(key, body.payload);
    if (!checked.ok) { sendJson(res, checked.status, { ok: false, message: checked.message }); return; }
    const actor = session.employeeId || (session.access && session.access.username) || "";
    const nowIso = nowFn().toISOString();
    let saved;
    try {
      saved = await saveMasterRow(key, session.scope, {
        payload: checked.payload,
        row_count: checked.rowCount,
        source_filename: String(body.sourceFilename || "").slice(0, 300),
        updated_at: nowIso,
        updated_by: actor,
      });
    } catch (error) {
      console.log("ZBOM master publish failed: " + error.message);
      sendJson(res, 503, { ok: false, message: "Master could not be published online right now. It will retry automatically.", ...supabaseDiag(error) });
      return;
    }
    await logActivity(actor, "master-upload", null,
      { key, rowCount: checked.rowCount, sourceFilename: String(body.sourceFilename || ""), via: "desktop" },
      effectiveScope(session.scope));
    sendJson(res, 200, { ok: true, master: masterView(saved || { key, row_count: checked.rowCount, source_filename: body.sourceFilename || "", updated_at: nowIso, updated_by: actor }) });
  };

  // POST /api/masters/own-photo { photo, photoUpdatedAt } (1.0.107):
  // a signed-in user changes ONLY their own Knitting Team photo (profile
  // photo sync). Server finds the row by the session Employee ID —
  // the client cannot name another person. Last change wins by
  // timestamp: an older timestamp never overwrites a newer photo.
  const saveOwnPhoto = async (req, res) => {
    if (req.method !== "POST") { res.writeHead(405, { Allow: "POST" }); res.end("Method Not Allowed"); return; }
    const resolved = await resolveMasterSession(req);
    if (resolved.error) { sendJson(res, resolved.error.status, resolved.error.payload); return; }
    const session = resolved.session;
    const employeeId = String(session.employeeId
      || (session.access && (session.access.employeeId || session.access.username)) || "").trim();
    if (session.kind === "guest" || !employeeId) {
      sendJson(res, 401, { ok: false, code: "sign-in-required", message: "Sign in to change your photo." });
      return;
    }
    if (!db) { sendJson(res, 503, { ok: false, message: "Master storage is not available right now.", ...supabaseDiag(null) }); return; }
    const raw = await readBody(req, 65536);
    let body = null;
    try { body = raw ? JSON.parse(raw) : null; } catch (error) { body = null; }
    const photo = body && typeof body.photo === "string" ? body.photo.trim() : "";
    if (photo && !(photo.length <= 32000
      && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(photo))) {
      sendJson(res, 400, { ok: false, message: "That photo could not be used. Please choose a PNG, JPG or WebP image." });
      return;
    }
    const ts = body && typeof body.photoUpdatedAt === "string" && body.photoUpdatedAt
      ? body.photoUpdatedAt : nowFn().toISOString();
    const existing = await findMasterRow("manpower", session.scope);
    if (!existing || !existing.payload || !Array.isArray(existing.payload.rows)) {
      sendJson(res, 404, { ok: false, message: "Knitting Team master is not uploaded yet." });
      return;
    }
    const payload = JSON.parse(JSON.stringify(existing.payload));
    const person = payload.rows.find((r) =>
      String(r && r.id || "").trim().toLowerCase() === employeeId.toLowerCase());
    if (!person) {
      sendJson(res, 404, { ok: false, message: "Your Employee ID was not found in Knitting Team." });
      return;
    }
    if (person.photoUpdatedAt && String(person.photoUpdatedAt) > ts) {
      sendJson(res, 200, { ok: true, photo: person.photo || "", photoUpdatedAt: person.photoUpdatedAt, message: "A newer photo already exists; kept the newer one." });
      return;
    }
    person.photo = photo;
    person.photoUpdatedAt = ts;
    const checked = validateMasterPayload("manpower", payload);
    if (!checked.ok) { sendJson(res, checked.status, { ok: false, message: checked.message }); return; }
    const nowIso = nowFn().toISOString();
    let saved;
    try {
      saved = await saveMasterRow("manpower", session.scope, {
        payload: checked.payload, row_count: checked.rowCount,
        source_filename: existing.source_filename || "",
        updated_at: nowIso, updated_by: employeeId,
      });
    } catch (error) {
      console.log("ZBOM own-photo save failed: " + error.message);
      sendJson(res, 503, { ok: false, message: "Photo could not be saved online right now.", ...supabaseDiag(error) });
      return;
    }
    sendJson(res, 200, { ok: true, photo, photoUpdatedAt: ts, master: masterView(saved) });
  };

  // POST /api/masters/clear { key } — desktop Clear publishing online
  // (1.0.100), same upload gate as publish.
  const clearMasterOnline = async (req, res) => {
    if (req.method !== "POST") { res.writeHead(405, { Allow: "POST" }); res.end("Method Not Allowed"); return; }
    const resolved = await resolveMasterSession(req);
    if (resolved.error) { sendJson(res, resolved.error.status, resolved.error.payload); return; }
    const session = resolved.session;
    if (session.kind === "guest") {
      sendJson(res, 401, { ok: false, code: "sign-in-required", message: "Sign in to publish master updates." });
      return;
    }
    const raw = await readBody(req, 16384);
    let body = null;
    try { body = raw ? JSON.parse(raw) : null; } catch (error) { body = null; }
    if (!body || !MASTER_DEFS[body.key]) {
      sendJson(res, 400, { ok: false, message: "Unknown master." });
      return;
    }
    const gate = masterGate(session, body.key, "upload");
    if (gate) { sendJson(res, gate.status, gate.payload); return; }
    if (!db) {
      sendJson(res, 503, { ok: false, message: "Master storage is not available right now.", ...supabaseDiag(null) });
      return;
    }
    try {
      const existing = await findMasterRow(body.key, session.scope);
      if (existing) {
        const eq = existing.company_id
          ? { key: body.key, company_id: existing.company_id }
          : { key: body.key };
        await companyModule.removeRows(db, "masters", eq,
          existing.company_id ? undefined : { isNull: ["company_id"] });
      }
    } catch (error) {
      sendJson(res, 503, { ok: false, message: "Master could not be cleared online right now. It will retry automatically.", ...supabaseDiag(error) });
      return;
    }
    const actor = session.employeeId || "";
    await logActivity(actor, "master-clear", null, { key: body.key, via: "desktop" }, effectiveScope(session.scope));
    sendJson(res, 200, { ok: true, message: MASTER_DEFS[body.key].label + " cleared online." });
  };

  // GET /api/masters/<key> — website read path (via api/state.js).
  // Enforcement (1.0.65, Batch A1): guest/no-token is 401 for EVERY
  // master (decided before the database is touched, so it holds even
  // while Supabase is unreachable); a signed-in regular user gets
  // the desktop rule — denied module withheld (403), Dia/Fabric
  // need their grant, expired validity blocks data work.
  const getMaster = async (req, res, key) => {
    if (!MASTER_DEFS[key]) { sendJson(res, 404, { ok: false, message: "Unknown master." }); return; }
    const resolved = await resolveMasterSession(req);
    if (resolved.error) { sendJson(res, resolved.error.status, resolved.error.payload); return; }
    const session = resolved.session;
    if (key === "fabricMaster" && session.tokenKind !== "desktop_user") {
      // The full Fabric index is never sent to a browser (desktop
      // rule); search goes through /api/materials. The desktop app
      // itself (desktop_user token, 1.0.100) may fetch the gzipped
      // index to apply a website Fabric upload locally — it already
      // holds the full master offline.
      sendJson(res, 403, { ok: false, message: "Fabric Master is searched through /api/materials — the full index is not downloadable." });
      return;
    }
    if (session.kind === "guest") {
      sendJson(res, 401, {
        ok: false, code: "sign-in-required",
        message: key === "diaWiseSummary"
          ? "Sign in with Dia Wise Summary access to view this data."
          : "Sign in to access " + MASTER_DEFS[key].label + ".",
      });
      return;
    }
    if (!db) {
      sendJson(res, 503, { ok: false, message: "Master storage is not available right now.", ...supabaseDiag(null) });
      return;
    }
    const gate = masterGate(session, key, "view");
    if (gate) { sendJson(res, gate.status, gate.payload); return; }
    let row;
    try {
      row = await findMasterRow(key, session.scope);
    } catch (error) {
      sendJson(res, 503, { ok: false, message: "Master storage is not available right now.", ...supabaseDiag(error) });
      return;
    }
    if (!row) { sendJson(res, 404, { ok: false, code: "not-uploaded", message: "No uploaded master yet." }); return; }
    // Defence in depth: never serve salary keys even if a row predates
    // the strip rule.
    const payload = key === "manpower" ? stripSalaryKeys(row.payload) : row.payload;
    sendJson(res, 200, { ok: true, master: masterView(row), payload });
  };

  // -----------------------------------------------------------------
  // Master sync bridge (1.0.59), panel -> office: export the stored
  // website master as a SEALED file the office desktop watcher applies
  // as a merge into the LAN share. Same Ed25519 seal as user updates;
  // distinct format string so the watcher can tell them apart.
  // POST /api/admin/masters/<key>/export-sealed
  // -----------------------------------------------------------------
  const BRIDGE_KEYS = ["manpower", "machineProfile", "sapAssistant", "diaWiseSummary"];
  const exportSealedMaster = (key) => async (req, res, actor, scope) => {
    const effective = effectiveScope(scope);
    if (!effective.isSquare) {
      // The sealed office bridge is Square Fashions desktop only.
      sendJson(res, 409, { ok: false, message: "The sealed office bridge covers Square Fashions only. Your company masters stay on the website." });
      return;
    }
    if (req.method !== "POST") { res.writeHead(405, { Allow: "POST" }); res.end("Method Not Allowed"); return; }
    if (!BRIDGE_KEYS.includes(key)) {
      // The office desktop watcher applies sealed files for the four
      // bridge masters only; the Batch D frozen masters are
      // website-only until the desktop watcher learns them.
      sendJson(res, 409, { ok: false, message: MASTER_DEFS[key].label + " is a website master — the sealed office bridge covers Knitting Team, Machine Profile, SAP Assistant and Dia Wise Summary only." });
      return;
    }
    if (!signUpdateFile || !signingKeyPem()) {
      sendJson(res, 503, { ok: false, message: "Update signing is not configured yet (ZBOM_UPDATE_SIGNING_PRIVATE_KEY).", ...supabaseDiag(null) });
      return;
    }
    let row;
    try {
      row = await findMasterRow(key, effective);
    } catch (error) {
      sendJson(res, 503, { ok: false, message: "Master storage is not available yet. Run supabase/zbom-masters-schema.sql in the Supabase SQL editor first.", ...supabaseDiag(error) });
      return;
    }
    if (!row) {
      sendJson(res, 409, { ok: false, message: "No " + MASTER_DEFS[key].label + " master has been uploaded to the website yet — upload it first, then export the sealed file for the office." });
      return;
    }
    // Defence in depth: salary never rides in a sealed file.
    const payload = key === "manpower" ? stripSalaryKeys(row.payload) : row.payload;
    const checked = validateMasterPayload(key, payload);
    if (!checked.ok) { sendJson(res, checked.status, { ok: false, message: checked.message }); return; }
    const now = nowFn();
    const fileId = newFileId(now);
    const unsigned = {
      format: "zbom-master-update",
      version: 1,
      fileId,
      createdAt: now.toISOString(),
      createdBy: actor || "",
      // Batch B1: company identity inside the signed payload; the
      // Square desktop rejects another company's sealed master.
      company: {
        id: effective.companyId,
        name: effective.name,
        slug: effective.slug,
      },
      master: key,
      label: MASTER_DEFS[key].label,
      source: {
        updatedAt: row.updated_at || null,
        updatedBy: row.updated_by || "",
        sourceFilename: row.source_filename || "",
        rowCount: checked.rowCount,
      },
      payload: checked.payload,
    };
    let signed;
    try {
      signed = signUpdateFile(unsigned, signingKeyPem());
    } catch (error) {
      console.log("ZBOM master export signing failed: " + error.message);
      sendJson(res, 503, { ok: false, message: "Update signing is not configured correctly.", ...supabaseDiag(null) });
      return;
    }
    // Record in the same export log as user updates; the office
    // applied-log (carried back in the user state export) marks it
    // applied, exactly like a user update file.
    try {
      await companyModule.insertRow(db, "update_files", {
        file_id: fileId,
        created_at: now.toISOString(),
        created_by: actor || "",
        base_fingerprint: "",
        ops_summary: { ["master:" + key]: checked.rowCount },
        status: "exported",
        applied_at: null,
        applied_by_pc: null,
        company_id: effective.companyId,
      });
    } catch (error) { /* log row is best-effort; the file is the deliverable */ }
    await logActivity(actor || "", "master-export-sealed", null, { key, fileId, rowCount: checked.rowCount }, effective);
    const p = (n) => String(n).padStart(2, "0");
    const filename = "ZBOM-Master-Update-" + key + "-" + now.getFullYear() + "-" + p(now.getMonth() + 1) + "-" + p(now.getDate()) + "-" + p(now.getHours()) + p(now.getMinutes()) + ".json";
    const body = JSON.stringify(signed, null, 2);
    res.writeHead(200, {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "Content-Disposition": "attachment; filename=\"" + filename + "\"",
      "Content-Length": Buffer.byteLength(body),
    });
    res.end(body);
  };

  // -----------------------------------------------------------------
  // Master sync bridge (1.0.59), office -> panel: import an office
  // master state export (ZBOM-Master-State-<key>-….json written by the
  // desktop). Diff first (stores nothing), explicit confirm to save.
  // A stale office export never silently overwrites a newer panel
  // upload: the diff carries both timestamps and a stale flag.
  // -----------------------------------------------------------------
  function validateMasterStateFile(key, state) {
    if (!state || typeof state !== "object" || Array.isArray(state)) {
      return { ok: false, status: 400, message: "Choose the ZBOM-Master-State file exported from the desktop." };
    }
    if (state.format !== "zbom-master-state" || state.version !== 1) {
      return { ok: false, status: 400, message: "This is not a ZBOM master state file." };
    }
    // Batch B1: an office master state file naming another company
    // is refused; a legacy file without company identity is
    // accepted during the transition (Square desktop only).
    if (state.company && typeof state.company === "object"
      && state.company.slug && !companyModule.isSquareSlug(state.company.slug)) {
      return { ok: false, status: 400, message: "This master state file belongs to another company and cannot be imported into Square Fashions." };
    }
    if (state.master !== key) {
      return { ok: false, status: 400, message: "This file is for " + (MASTER_DEFS[state.master] ? MASTER_DEFS[state.master].label : state.master || "another master") + ", not " + MASTER_DEFS[key].label + "." };
    }
    const checked = validateMasterPayload(key, state.payload);
    if (!checked.ok) return checked;
    return {
      ok: true,
      payload: checked.payload,
      rowCount: checked.rowCount,
      exportedAt: typeof state.exportedAt === "string" ? state.exportedAt : "",
      exportedBy: String(state.exportedBy || "").slice(0, 200),
      sourceFilename: String(state.sourceFilename || "").slice(0, 300),
    };
  }

  async function masterImportDiff(key, state, scope) {
    const checked = validateMasterStateFile(key, state);
    if (!checked.ok) return checked;
    let row;
    try {
      row = await findMasterRow(key, scope);
    } catch (error) {
      return { ok: false, status: 503, message: "Master storage is not available yet. Run supabase/zbom-masters-schema.sql in the Supabase SQL editor first.", ...supabaseDiag(error) };
    }
    const currentUpdatedAt = row ? (row.updated_at || null) : null;
    const stale = Boolean(row && checked.exportedAt && currentUpdatedAt
      && Date.parse(checked.exportedAt) < Date.parse(currentUpdatedAt));
    return {
      ok: true,
      checked,
      diff: {
        master: key,
        label: MASTER_DEFS[key].label,
        current: row ? {
          uploaded: true,
          rowCount: row.row_count,
          updatedAt: currentUpdatedAt,
          updatedBy: row.updated_by || "",
          sourceFilename: row.source_filename || "",
        } : { uploaded: false, rowCount: 0, updatedAt: null, updatedBy: "", sourceFilename: "" },
        incoming: {
          rowCount: checked.rowCount,
          exportedAt: checked.exportedAt || null,
          exportedBy: checked.exportedBy,
          sourceFilename: checked.sourceFilename,
        },
        rowDelta: checked.rowCount - (row ? row.row_count : 0),
        stale,
        warning: stale
          ? "This office file was exported BEFORE the current website master was updated. Importing will replace the newer website data with this older office data."
          : "",
      },
    };
  }

  // POST /api/admin/masters/<key>/import-diff { state }
  const importMasterDiff = (key) => async (req, res, actor, parsedBody, scope) => {
    if (!effectiveScope(scope).isSquare) {
      sendJson(res, 409, { ok: false, message: "Office master state import covers Square Fashions only." });
      return;
    }
    if (req.method !== "POST") { res.writeHead(405, { Allow: "POST" }); res.end("Method Not Allowed"); return; }
    if (!BRIDGE_KEYS.includes(key)) {
      sendJson(res, 409, { ok: false, message: MASTER_DEFS[key].label + " is a website master — office state import covers the four bridge masters only." });
      return;
    }
    const result = await masterImportDiff(key, parsedBody && parsedBody.state, scope);
    if (!result.ok) { sendJson(res, result.status, { ok: false, message: result.message, ...(result.status === 503 ? supabaseDiag(result) : {}) }); return; }
    sendJson(res, 200, { ok: true, diff: result.diff });
  };

  // POST /api/admin/masters/<key>/import-confirm { state, confirm:true }
  const importMasterConfirm = (key) => async (req, res, actor, parsedBody, scope) => {
    if (!effectiveScope(scope).isSquare) {
      sendJson(res, 409, { ok: false, message: "Office master state import covers Square Fashions only." });
      return;
    }
    if (req.method !== "POST") { res.writeHead(405, { Allow: "POST" }); res.end("Method Not Allowed"); return; }
    if (!parsedBody || parsedBody.confirm !== true) {
      sendJson(res, 400, { ok: false, message: "Review the changes and confirm the import first." });
      return;
    }
    const result = await masterImportDiff(key, parsedBody.state, scope);
    if (!result.ok) { sendJson(res, result.status, { ok: false, message: result.message, ...(result.status === 503 ? supabaseDiag(result) : {}) }); return; }
    const nowIso = nowFn().toISOString();
    let saved;
    try {
      saved = await saveMasterRow(key, scope, {
        payload: result.checked.payload,
        row_count: result.checked.rowCount,
        source_filename: result.checked.sourceFilename || "Office master state import",
        updated_at: nowIso,
        updated_by: actor || "",
      });
    } catch (error) {
      console.log("ZBOM master import failed: " + error.message);
      sendJson(res, 503, { ok: false, message: "Master could not be saved. Run supabase/zbom-masters-schema.sql in the Supabase SQL editor if you have not yet, then try again.", ...supabaseDiag(error) });
      return;
    }
    await logActivity(actor || "", "master-import-office", null, {
      key, rowCount: result.checked.rowCount,
      exportedAt: result.checked.exportedAt, stale: result.diff.stale,
    }, effectiveScope(scope));
    sendJson(res, 200, {
      ok: true,
      diff: result.diff,
      master: masterView(saved || { key, row_count: result.checked.rowCount, source_filename: result.checked.sourceFilename, updated_at: nowIso, updated_by: actor || "" }),
      message: MASTER_DEFS[key].label + " imported from the office file (" + result.checked.rowCount.toLocaleString() + " rows). The website now shows this data.",
    });
  };

  // POST /api/admin/masters/<key>/clear — desktop Clear: remove the
  // uploaded master so the bundled seed / fallback applies again.
  const clearMaster = (key) => async (req, res, actor, scope) => {
    if (req.method !== "POST") { res.writeHead(405, { Allow: "POST" }); res.end("Method Not Allowed"); return; }
    const effective = effectiveScope(scope);
    try {
      const existing = await findMasterRow(key, effective);
      if (existing) {
        const eq = existing.company_id
          ? { key, company_id: existing.company_id }
          : { key };
        await companyModule.removeRows(db, "masters", eq,
          existing.company_id ? undefined : { isNull: ["company_id"] });
      }
    } catch (error) {
      sendJson(res, 503, { ok: false, message: "Master could not be cleared right now.", ...supabaseDiag(error) });
      return;
    }
    await logActivity(actor || "", "master-clear", null, { key }, effective);
    sendJson(res, 200, {
      ok: true,
      message: effective.isSquare
        ? MASTER_DEFS[key].label + " cleared — the built-in data applies again."
        : MASTER_DEFS[key].label + " cleared for your company.",
    });
  };

  return { listMasters, saveMaster, getMaster, getMasterVersions, publishMaster, saveOwnPhoto, clearMasterOnline, exportSealedMaster, importMasterDiff, importMasterConfirm, clearMaster };
}

module.exports = {
  MASTER_DEFS,
  MASTER_MODULE_IDS,
  MAX_MASTER_BYTES,
  stripSalaryKeys,
  masterRowCount,
  validateMasterPayload,
  masterView,
  createMasterHandlers,
  supabaseDiag,
};
