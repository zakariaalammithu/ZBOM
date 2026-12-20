// GET /api/materials?q=<text>&limit=<n> — server-side search over the
// Fabric Material master ("Fabric Material code-.xlsx", sheet "Mastar
// file": 103,710 rows x 17 columns).
//
// Multi-term match across all columns of a row, same matching rule as
// the desktop renderer filterRows()/rowMatchesQuery(): the query is split
// into terms (a "quoted phrase" stays one term) and a row matches when
// EVERY term matches SOME column value, so terms from different columns
// combine (e.g. "S/J 40/1" finds a row whose DESCRIPTION has S/J and whose
// yarn-count column has 40/1).
// Returns at most `limit` rows (default 50, max 100) plus the total match
// count — the full 103,710-row master is NEVER sent to the browser.
//
// Performance: parsing the 10.3 MB .xlsx with the xlsx library takes
// ~12 s and ~800 MB RSS, which exceeds a Vercel Hobby cold start
// (10 s / 1024 MB). So this function reads the pre-extracted compact
// index in api/materials-data/materials-index-*.json instead (4 chunks
// of ~26k rows, ~4.3 MB each, columns listed once, rows as arrays — see
// scripts/build-materials-index.cjs). First load parses them in ~0.2 s;
// the parsed index is cached in module scope, so warm invocations only
// pay the ~0.1-0.3 s search. Re-run `npm run build-index` after the
// master workbook changes.
//
// Why the chunks live under api/ (not data/): .vercelignore excluded
// data/, so Vercel never bundled the index into the function at all —
// live /api/materials 500'd with "ENOENT: scandir '/var/task/data'".
// Files under api/ are not served as public static assets, so the
// master stays out of browsers' reach while includeFiles still bundles
// the chunks into this function. Do NOT move them back to data/ and do
// NOT remove the api/ exclusion note in .vercelignore.
//
// Why chunks: the single 17.1 MB index file would not push to GitHub —
// the SSH proxy tunnel broke with "Broken pipe" on every attempt
// containing it. The loader below reads EVERY chunk file it finds, so a
// partial upload still serves the rows it has, and it fails with a clear
// 500 ("materials index is not fully uploaded yet") if no chunk is
// present at all, instead of crashing.
//
// Plain Node req/res only — no framework, works on Vercel and locally.
// The index chunks reach Vercel via vercel.json `functions.includeFiles`.
"use strict";

const fs = require("node:fs");
const zlib = require("node:zlib");
const path = require("node:path");
const auth = require("./_auth.cjs");
const adminCore = require("./_admin.cjs");
const companyModule = require("./_company.cjs");

const INDEX_DIR = path.join(__dirname, "materials-data");
const CHUNK_FILE = /^materials-index-(\d+)\.json$/;
const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 100;

// Matching rule — identical to the desktop renderer (renderer.js:
 // normalizedSearchText / searchValueMatches / searchTerms /
 // rowMatchesQuery). `text` is a pre-normalized cell value and `term` a
 // pre-normalized search term (see searchValues, built once in loadIndex).
 function normalizedSearchText(value) {
   return String(value ?? "").trim().toLowerCase().replace(/\s+/g, " ");
 }

 function searchValueMatchesNormalized(text, term) {
   if (!term) return true;
   if (/^\d+(?:\.\d+)?$/.test(term)) {
     const compactNumber = text.replace(/,/g, "");
     if (/^\d+(?:\.\d+)?$/.test(compactNumber)) return compactNumber === term;
     const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
     return new RegExp(`(^|[^0-9.])${escaped}([^0-9.]|$)`).test(text);
   }
   return text.includes(term)
     || text.replace(/\s+/g, "").includes(term.replace(/\s+/g, ""));
 }

 function searchTerms(query) {
   const terms = [];
   const expression = /"([^"]+)"|(\S+)/g;
   let match;
   while ((match = expression.exec(String(query || ""))) !== null) {
     const term = normalizedSearchText(match[1] || match[2]);
     if (term) terms.push(term);
   }
   return terms;
 }

 function rowMatchesTerms(values, terms) {
   if (!terms.length) return true;
   return terms.every((term) =>
     values.some((value) => searchValueMatchesNormalized(value, term)),
   );
 }

let cache = null; // { columns, rows, searchValues, generatedAt, sourceRows, chunksLoaded }

// Uploaded Fabric Master (1.0.64, parity Batch D): the Main Admin can
// replace the Fabric Master from the website — the browser gzips the
// compact index (~17.9 MB JSON -> ~2.1 MB gzip, measured) and stores
// it in Supabase masters.fabricMaster. Here it is loaded (cached 5 s
// per instance) and served instead of the bundled index; any failure
// (no upload, Supabase unreachable, bad payload) falls back to the
// bundled index — search never breaks because of the upload path.
// Batch B1: the uploaded Fabric Master is per-company. The cache is
// keyed by company so one company's index can never be served to
// another. The bundled index is Square Fashions data and is only
// ever a fallback for the Square scope.
const uploadedCacheByCompany = new Map(); // companyKey -> { index, checkedAt }
async function loadUploadedIndex(scope) {
  const effective = scope || companyModule.squareScope(null);
  const cacheKey = effective.companyId || (effective.isSquare ? "square-legacy" : "none");
  const now = Date.now();
  const cached = uploadedCacheByCompany.get(cacheKey);
  if (cached && now - cached.checkedAt < 5000) return cached.index;
  let index = null;
  try {
    const db = adminCore.createSupabaseDb();
    // Main Admin arrives with the legacy Square scope (no company
    // id); after the B1 migration the uploaded Square Fabric Master
    // carries the Square UUID, so resolve it before matching.
    // Best-effort: pre-migration this returns null and the legacy
    // scope (null company_id rows) applies.
    let matchScope = effective;
    if (effective.isSquare && !effective.companyId) {
      const square = await companyModule.loadSquareCompany(db);
      if (square) matchScope = companyModule.squareScope(square);
    }
    const rows = await companyModule.selectRows(db, "masters", {
      eq: { key: "fabricMaster" },
    });
    const row = (rows || []).find((r) => companyModule.rowMatchesScope(r, matchScope)) || null;
    const payload = row && row.payload;
    if (payload && typeof payload.gzipB64 === "string" && payload.gzipB64) {
      const parsed = JSON.parse(zlib.gunzipSync(Buffer.from(payload.gzipB64, "base64")).toString("utf8"));
      if (Array.isArray(parsed.columns) && Array.isArray(parsed.rows) && parsed.rows.length) {
        index = {
          columns: parsed.columns,
          rows: parsed.rows,
          generatedAt: row.updated_at || parsed.generatedAt || null,
          sourceRows: parsed.rows.length,
          chunksLoaded: 1,
          uploaded: true,
          sourceFile: row.source_filename || "Fabric Material code-.xlsx",
          searchValues: parsed.rows.map((row) => row.map((value) => normalizedSearchText(value))),
        };
      }
    }
  } catch (error) {
    index = null; // Square bundled fallback below; other companies get empty
  }
  uploadedCacheByCompany.set(cacheKey, { index, checkedAt: now });
  return index;
}

function loadIndex() {
  if (cache) return cache;
  let files = [];
  try {
    files = fs
      .readdirSync(INDEX_DIR)
      .filter((name) => CHUNK_FILE.test(name))
      .sort((a, b) => Number(a.match(CHUNK_FILE)[1]) - Number(b.match(CHUNK_FILE)[1]));
  } catch (error) {
    throw new Error(`materials index is not fully uploaded yet (could not read index directory: ${error.message})`);
  }
  if (files.length === 0) {
    throw new Error("materials index is not fully uploaded yet (no api/materials-data/materials-index-*.json chunk found)");
  }

  // Load every chunk present, in chunk-number order, and concatenate rows.
  // A partial upload still serves the rows it has; a chunk that fails to
  // parse is skipped, not fatal — but zero rows overall is an error.
  let columns = null;
  let generatedAt = null;
  let sourceRows = 0;
  const rows = [];
  let loaded = 0;
  for (const file of files) {
    let parsed;
    try {
      parsed = JSON.parse(fs.readFileSync(path.join(INDEX_DIR, file), "utf8"));
    } catch (error) {
      console.error(`materials index: skipping unreadable chunk ${file}: ${error.message}`);
      continue;
    }
    if (!Array.isArray(parsed.rows)) {
      console.error(`materials index: skipping chunk ${file}: no rows array`);
      continue;
    }
    if (!columns) {
      columns = parsed.columns;
      generatedAt = parsed.generatedAt;
    }
    sourceRows = parsed.sourceRows || sourceRows;
    rows.push(...parsed.rows);
    loaded += 1;
  }
  if (rows.length === 0) {
    throw new Error(`materials index is not fully uploaded yet (found ${files.length} chunk file(s), loaded 0 rows)`);
  }
  if (loaded < files.length) {
    console.error(`materials index: loaded ${loaded} of ${files.length} chunk file(s)`);
  }

  cache = {
    columns,
    rows,
    generatedAt,
    sourceRows,
    chunksLoaded: loaded,
    // One normalized (lowercase, single spaces) value list per row, built
    // once, so a search never re-normalizes the same cell.
    searchValues: rows.map((row) =>
      row.map((value) => normalizedSearchText(value)),
    ),
  };
  return cache;
}

function toObject(columns, row) {
  const object = {};
  columns.forEach((column, i) => {
    object[column] = row[i] ?? "";
  });
  return object;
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

module.exports = async (req, res) => {
  if (req.method !== "GET") {
    res.writeHead(405, { Allow: "GET" });
    res.end("Method Not Allowed");
    return;
  }
  // Fabric Material Code is grant-locked. Enforcement (1.0.65,
  // Access Management Batch A1): guest/no-token/invalid-token is
  // 401 — decided without touching the database or the index, so
  // no Fabric row ever reaches a guest. A signed-in regular user
  // needs the materials grant (and unexpired validity) — otherwise
  // 403, the Access Denied rule. The Main Admin is never gated.
  // Only a web_user token triggers the profile/rules lookup.
  const header = String((req.headers && req.headers.authorization) || "");
  const bearer = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  const config = auth.loadAdminConfig();
  const adminUsername = bearer && config.secret
    ? auth.verifyToken(bearer, config.secret) : null;
  const isMainAdmin = Boolean(adminUsername);
  let sessionScope = companyModule.squareScope(null);
  if (!isMainAdmin) {
    if (!bearer || !config.secret || !auth.verifyWebToken(bearer, config.secret)) {
      const gate = adminCore.moduleDataGate({ kind: "guest" }, "materials", "Fabric Material Code");
      sendJson(res, gate.status, gate.payload);
      return;
    }
    let session;
    try {
      session = await adminCore.resolveWebSession(adminCore.createSupabaseDb(), req);
    } catch (error) {
      console.log("ZBOM materials session failed: " + error.message);
      sendJson(res, 503, { ok: false, message: "Fabric Material Code search is not available right now. Please try again." });
      return;
    }
    const gate = adminCore.moduleDataGate(session, "materials", "Fabric Material Code");
    if (gate) { sendJson(res, gate.status, gate.payload); return; }
    sessionScope = session.scope || sessionScope;
  }
  let index = await loadUploadedIndex(sessionScope);
  if (!index && !sessionScope.isSquare) {
    // Another company with no uploaded Fabric Master: empty, never
    // the Square bundled index.
    sendJson(res, 404, {
      ok: false, code: "not-uploaded",
      message: "No Fabric Master has been uploaded for your company yet.",
      q: "", total: 0, returned: 0, columns: [], rows: [],
    });
    return;
  }
  try {
    if (!index) index = loadIndex();
  } catch (error) {
    const message = String(error && error.message ? error.message : error);
    // The "not fully uploaded yet" case gets its own clear error message;
    // anything else keeps the generic one with the detail attached.
    if (message.startsWith("materials index is not fully uploaded yet")) {
      sendJson(res, 500, { error: message });
    } else {
      sendJson(res, 500, {
        error: "materials index could not be loaded",
        detail: message,
      });
    }
    return;
  }

  const url = new URL(req.url, "http://localhost");
  // Batch exact lookup for Subcontract Status AE/AF/AG:
  // ?codes=1400...,1400... -> { map: { code: {ae,af,ag} } }
  // (GROUP / FABRIC TYPE / FABRICATION by MATERIAL NUMBER).
  const codesParam = url.searchParams.get("codes");
  if (codesParam != null) {
    const wanted = new Set(codesParam.split(",").map((c) => c.trim()).filter(Boolean).slice(0, 1000));
    const { columns, rows } = index;
    const ci = (name) => columns.findIndex((c) => String(c).trim().toUpperCase() === name);
    const iCode = Math.max(ci("MATERIAL NUMBER"), ci("GREY MATERIAL"));
    const iGroup = ci("GROUP"), iType = ci("FABRIC TYPE"), iFab = ci("FABRICATION");
    const map = {};
    for (const row of rows) {
      const code = String(row[iCode] ?? "").trim();
      if (wanted.has(code) && !map[code]) {
        map[code] = { ae: String(row[iGroup] ?? "").trim(), af: String(row[iType] ?? "").trim(), ag: String(row[iFab] ?? "").trim() };
        if (Object.keys(map).length >= wanted.size) break;
      }
    }
    sendJson(res, 200, { ok: true, map });
    return;
  }
  const q = (url.searchParams.get("q") || "").trim().toLowerCase();
  let limit = parseInt(url.searchParams.get("limit") || String(DEFAULT_LIMIT), 10);
  if (!Number.isFinite(limit) || limit < 1) limit = DEFAULT_LIMIT;
  if (limit > MAX_LIMIT) limit = MAX_LIMIT;

  const { columns, rows, searchValues } = index;
  const matches = [];
  if (!q) {
    for (let i = 0; i < rows.length && matches.length < limit; i++) matches.push(i);
    sendJson(res, 200, {
      q: "",
      total: rows.length,
      returned: matches.length,
      limit,
      columns,
      source: { file: index.sourceFile || "Fabric Material code-.xlsx", sheet: "Mastar file", indexGeneratedAt: index.generatedAt, uploaded: Boolean(index.uploaded) },
      rows: matches.map((i) => toObject(columns, rows[i])),
    });
    return;
  }

  const terms = searchTerms(q);
  let total = 0;
  for (let i = 0; i < rows.length; i++) {
    if (rowMatchesTerms(searchValues[i], terms)) {
      total += 1;
      if (matches.length < limit) matches.push(i);
    }
  }
  sendJson(res, 200, {
    q: url.searchParams.get("q") || "",
    total,
    returned: matches.length,
    limit,
    columns,
    source: { file: index.sourceFile || "Fabric Material code-.xlsx", sheet: "Mastar file", indexGeneratedAt: index.generatedAt, uploaded: Boolean(index.uploaded) },
    rows: matches.map((i) => toObject(columns, rows[i])),
  });
};
