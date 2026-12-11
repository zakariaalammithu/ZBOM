// api/_masters.cjs — website shared masters (1.0.58).
// Underscore-prefixed: NOT a serverless function. Admin save/list route
// through api/admin.js; public read routes through api/state.js
// (vercel.json rewrites). Never add an api/ route file (Hobby limit).
//
// The browser does the Excel parse + merge with the SAME engine code the
// web modules already use (web/web-erp.js), then POSTs the merged dataset
// here for durable storage in Supabase (table: masters). Reads serve the
// uploaded dataset; the web app falls back to its bundled seed when no
// upload exists or this endpoint errors — never a blank page.
//
// Salary hard rule: Manpower payloads are stripped of every salary-ish
// key server-side before storage, whatever the client sent.
"use strict";

const auth = require("./_auth.cjs");

const MAX_MASTER_BYTES = 3.8 * 1024 * 1024; // under Vercel's ~4.5 MB body limit

const MASTER_DEFS = {
  manpower: { label: "Manpower", publicRead: true },
  machineProfile: { label: "Machine Profile", publicRead: true },
  sapAssistant: { label: "SAP Assistant", publicRead: true },
  // Dia Wise data was never guest-visible as stored data on the web
  // (empty snapshot; only your own session upload showed). Persisted
  // Dia data therefore stays Main-Admin-only on read — no widening.
  diaWiseSummary: { label: "Dia Wise Summary (Z Summary)", publicRead: false },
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
  return Array.isArray(payload.rows) ? payload.rows.length : 0;
}

// Returns { ok, payload, rowCount } or { ok:false, status, message }.
function validateMasterPayload(key, payload) {
  if (!MASTER_DEFS[key]) return { ok: false, status: 404, message: "Unknown master." };
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return { ok: false, status: 400, message: "Master data is missing." };
  }
  let clean = payload;
  if (key === "manpower") clean = stripSalaryKeys(payload);
  if (key === "sapAssistant") {
    if (!clean.tables || typeof clean.tables !== "object" || !Array.isArray(clean.sheetOrder)) {
      return { ok: false, status: 400, message: "SAP Assistant data shape is invalid." };
    }
  } else if (!Array.isArray(clean.rows)) {
    return { ok: false, status: 400, message: MASTER_DEFS[key].label + " data shape is invalid." };
  }
  const rowCount = masterRowCount(key, clean);
  if (!rowCount) return { ok: false, status: 400, message: "Master data has no rows — refusing to save an empty master." };
  if (JSON.stringify(clean).length > MAX_MASTER_BYTES) {
    return { ok: false, status: 413, message: "Master data is too large to save from the panel (limit about 3.8 MB)." };
  }
  return { ok: true, payload: clean, rowCount };
}

function masterView(row) {
  if (!row) return null;
  return {
    key: row.key,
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

function createMasterHandlers(deps = {}) {
  const db = deps.db;
  const nowFn = deps.now || (() => new Date());
  const logActivity = deps.logActivity || (async () => {});

  // GET /api/admin/masters — status of every master (no payloads).
  const listMasters = async (req, res) => {
    if (req.method !== "GET") { res.writeHead(405, { Allow: "GET" }); res.end("Method Not Allowed"); return; }
    let rows = [];
    try {
      rows = await db.select("masters", {});
    } catch (error) {
      sendJson(res, 503, { ok: false, message: "Master storage is not available yet. Run supabase/zbom-masters-schema.sql in the Supabase SQL editor first." });
      return;
    }
    const byKey = {};
    for (const row of rows) byKey[row.key] = row;
    sendJson(res, 200, {
      ok: true,
      masters: Object.keys(MASTER_DEFS).map((key) => ({
        key,
        label: MASTER_DEFS[key].label,
        publicRead: MASTER_DEFS[key].publicRead,
        uploaded: Boolean(byKey[key]),
        ...(byKey[key] ? masterView(byKey[key]) : { rowCount: 0, sourceFilename: "", updatedAt: null, updatedBy: "" }),
      })),
      fabricMaster: {
        key: "fabricMaster",
        label: "Fabric Master",
        uploaded: false,
        blocked: "The Fabric Master search index is about 18 MB (106,723 rows) — over the panel upload limit. It stays on the bundled index until a chunked/Storage upload is built.",
      },
    });
  };

  // POST /api/admin/masters/<key> { payload, sourceFilename }
  // Auth is enforced by dispatchAdmin before this runs.
  const saveMaster = (key) => async (req, res, actor, parsedBody) => {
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
      saved = await db.upsert("masters", {
        key,
        payload: checked.payload,
        row_count: checked.rowCount,
        source_filename: String(body.sourceFilename || "").slice(0, 300),
        updated_at: nowIso,
        updated_by: actor || "",
      }, "key");
    } catch (error) {
      console.log("ZBOM master save failed: " + error.message);
      sendJson(res, 503, { ok: false, message: "Master could not be saved. Run supabase/zbom-masters-schema.sql in the Supabase SQL editor if you have not yet, then try again." });
      return;
    }
    await logActivity(actor || "", "master-upload", null, { key, rowCount: checked.rowCount, sourceFilename: String(body.sourceFilename || "") });
    sendJson(res, 200, { ok: true, master: masterView(saved || { key, row_count: checked.rowCount, source_filename: body.sourceFilename || "", updated_at: nowIso, updated_by: actor || "" }) });
  };

  // GET /api/masters/<key> — website read path (via api/state.js).
  const getMaster = async (req, res, key) => {
    if (!MASTER_DEFS[key]) { sendJson(res, 404, { ok: false, message: "Unknown master." }); return; }
    if (!MASTER_DEFS[key].publicRead && !hasAdminToken(req)) {
      sendJson(res, 401, { ok: false, message: "Main Admin sign-in is required." });
      return;
    }
    let rows;
    try {
      rows = await db.select("masters", { eq: { key }, limit: 1 });
    } catch (error) {
      sendJson(res, 503, { ok: false, message: "Master storage is not available right now." });
      return;
    }
    const row = rows[0] || null;
    if (!row) { sendJson(res, 404, { ok: false, code: "not-uploaded", message: "No uploaded master yet." }); return; }
    // Defence in depth: never serve salary keys even if a row predates
    // the strip rule.
    const payload = key === "manpower" ? stripSalaryKeys(row.payload) : row.payload;
    sendJson(res, 200, { ok: true, master: masterView(row), payload });
  };

  return { listMasters, saveMaster, getMaster };
}

module.exports = {
  MASTER_DEFS,
  MAX_MASTER_BYTES,
  stripSalaryKeys,
  masterRowCount,
  validateMasterPayload,
  masterView,
  createMasterHandlers,
};
