// api/_admin.cjs — Remote Admin panel backend core (Batch 1, 1.0.52;
// Batch 3, 1.0.55: reverse import + temp-password reset).
//
// Underscore-prefixed so Vercel does NOT treat this file as a serverless
// function. ALL /api/admin/* paths route through ONE catch-all function
// (api/admin/[...route].js) that dispatches here — the Vercel Hobby plan
// allows at most 12 serverless functions per deployment, so never add a
// per-route file under api/ again (1.0.52 failed to deploy that way).
//
// Design: ~/workspace/zbom/remote-admin-plan.md. The browser talks only
// to /api/admin/* with the existing env-var admin HMAC token
// (api/_auth.cjs). Supabase is reached server-side only, with the
// service-role / secret key from Vercel env vars — the key is never
// committed, never sent to the browser, never logged.
//
// Fail closed: until the first reverse import from the office lands
// (sync_state.last_office_import_at), export is disabled. No seed
// accounts are ever invented here.
//
// Passwords: panel-created accounts get a GENERATED temp password
// (desktop rules, desktop-client/access.js). Only its PBKDF2 hash is
// stored (profiles.temp_credential, server-side only) and shipped in
// the signed update file as tempPasswordCredential; the plaintext is
// returned exactly once, in the create response, for the Main Admin
// to pass to the user. Hashes are never returned by any other route.
"use strict";

const crypto = require("node:crypto");
const auth = require("./_auth.cjs");
const mastersModule = require("./_masters.cjs");

// ---------------------------------------------------------------------------
// Constants mirrored from desktop-client/main.cjs (keep in sync by hand;
// the desktop values are the source of truth).
// ---------------------------------------------------------------------------
const DEPARTMENTS = auth.DEPARTMENTS.slice();
const MAIN_ADMIN_USERS = new Set(["zakaria-sflfu", "zakaria", "31001625"]);
const VALIDITY_DEFAULT_MONTHS = 3;
const VALIDITY_MONTH_OPTIONS = [1, 2, 3, 6, 12];
const TEMP_PASSWORD_HOURS = 24;
const TEMP_PASSWORD_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const TEMP_PASSWORD_LENGTH = 10;
const MODULE_ACCESS_MODULE_IDS = [
  "materials", "finishType", "codeRequirement", "zkngMaterialUpload",
  "lsmwBomUpload", "routingUploadFormat", "characteristicsUpload",
  "sapAssistant", "summary", "diaWiseSummary", "manpower",
  "machineProfile", "productionCalculation", "ydStripeCalculator",
  "fleeceCalculation",
];
const GRANT_MODULE_IDS = [
  "materials", "diaWiseSummary", "manpowerSalary", "manpowerSalaryOwn",
  "manpowerSalaryFloorUnit1", "manpowerSalaryFloorUnit2",
  "manpowerSalaryFloorUnit3", "manpowerSalaryFloorFlat",
  "manpowerSalaryDeptKnitting", "manpowerSalaryDeptFlat",
];
const PANEL_ROLES = ["standard_user", "power_user"];
const MAX_BODY_BYTES = 64 * 1024;
const MAX_IMPORT_BODY_BYTES = 1024 * 1024; // reverse state file (plan §4/§8)
const ACTIVITY_KEEP = 2000;

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------
function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "Content-Length": Buffer.byteLength(body),
  });
  res.end(body);
}

function readBody(req, cap = MAX_BODY_BYTES) {
  return new Promise((resolve) => {
    let data = "";
    req.on("data", (chunk) => {
      data += chunk;
      if (data.length > cap) req.destroy();
    });
    req.on("end", () => resolve(data));
    req.on("error", () => resolve(""));
  });
}

async function readJsonBody(req, cap = MAX_BODY_BYTES) {
  try {
    return JSON.parse((await readBody(req, cap)) || "{}");
  } catch (error) {
    return null;
  }
}

function normalizeId(value) {
  return String(value || "").trim().toLowerCase();
}

function isMainAdminId(employeeId) {
  const id = normalizeId(employeeId);
  return MAIN_ADMIN_USERS.has(id) || id === "admin" || id === "main_admin";
}

// Desktop hashPassword (access.js): PBKDF2-SHA256, 150,000 iterations,
// 32-byte key, 16-byte hex salt (the hex string itself is the salt).
function hashPassword(password, salt = crypto.randomBytes(16).toString("hex")) {
  const hash = crypto.pbkdf2Sync(String(password), salt, 150000, 32, "sha256").toString("hex");
  return { salt, hash };
}

function generateTempPasswordValue() {
  let value = "";
  for (let i = 0; i < TEMP_PASSWORD_LENGTH; i += 1) {
    value += TEMP_PASSWORD_ALPHABET[crypto.randomInt(TEMP_PASSWORD_ALPHABET.length)];
  }
  return value;
}

// Same record shape as desktop buildTempCredential (access.js).
function buildTempCredential(tempPassword, createdBy, now = new Date()) {
  return {
    ...hashPassword(tempPassword),
    expiresAt: new Date(now.getTime() + TEMP_PASSWORD_HOURS * 60 * 60 * 1000).toISOString(),
    createdAt: now.toISOString(),
    createdBy: createdBy || "",
    used: false,
  };
}

// Desktop addMonthsToDate (main.cjs): clamp the day to the target month.
function addMonthsToDate(date, months) {
  const d = new Date(date);
  if (isNaN(d.getTime())) return null;
  const day = d.getDate();
  d.setDate(1);
  d.setMonth(d.getMonth() + months);
  const lastDay = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  d.setDate(Math.min(day, lastDay));
  return d;
}

// Desktop renewAccountValidity maths: new expiry counted from the later
// of the current expiry and now; custom date must be in the future.
// Returns { ok, validUntil } or { ok:false, message }.
function computeRenewal(currentValidUntil, spec, now = new Date()) {
  if (spec && spec.customDate) {
    const custom = new Date(spec.customDate);
    if (isNaN(custom.getTime()) || custom.getTime() <= now.getTime()) {
      return { ok: false, message: "Choose a custom expiry date in the future." };
    }
    return { ok: true, validUntil: custom.toISOString() };
  }
  const months = Number(spec && spec.months);
  if (!VALIDITY_MONTH_OPTIONS.includes(months)) {
    return { ok: false, message: "Choose a renewal period of 1, 2, 3, 6, or 12 months, or a custom date." };
  }
  const currentMs = Date.parse(String(currentValidUntil || ""));
  const baseMs = Number.isFinite(currentMs) ? Math.max(currentMs, now.getTime()) : now.getTime();
  return { ok: true, validUntil: addMonthsToDate(new Date(baseMs), months).toISOString() };
}

// ---------------------------------------------------------------------------
// Canonical JSON + Ed25519 signing (plan §5.1, §6)
// ---------------------------------------------------------------------------
function canonicalJson(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return "[" + value.map(canonicalJson).join(",") + "]";
  const keys = Object.keys(value).sort();
  return "{" + keys.map((k) => JSON.stringify(k) + ":" + canonicalJson(value[k])).join(",") + "}";
}

function signUpdateFile(fileWithoutSignature, privateKeyPem) {
  const payload = Buffer.from(canonicalJson(fileWithoutSignature), "utf8");
  const signature = crypto.sign(null, payload, privateKeyPem);
  return { ...fileWithoutSignature, signature: signature.toString("base64") };
}

function verifyUpdateFile(file, publicKeyPem) {
  try {
    if (!file || typeof file !== "object" || typeof file.signature !== "string") return false;
    const { signature, ...rest } = file;
    const payload = Buffer.from(canonicalJson(rest), "utf8");
    return crypto.verify(null, payload, publicKeyPem, Buffer.from(signature, "base64"));
  } catch (error) {
    return false;
  }
}

function newFileId(now = new Date()) {
  return "upd_" + now.getTime().toString(36) + crypto.randomBytes(6).toString("hex");
}

function exportFilename(now = new Date()) {
  const p = (n) => String(n).padStart(2, "0");
  return `ZBOM-User-Update-${now.getUTCFullYear()}-${p(now.getUTCMonth() + 1)}-${p(now.getUTCDate())}-${p(now.getUTCHours())}${p(now.getUTCMinutes())}.json`;
}

// ---------------------------------------------------------------------------
// Per-IP login-attempt cap (plan §4). In-memory per serverless instance —
// a speed bump against password guessing, not a distributed lockout.
// ---------------------------------------------------------------------------
function createLoginLimiter({ maxFailures = 10, windowMs = 15 * 60 * 1000, now = () => Date.now() } = {}) {
  const failures = new Map(); // ip -> [timestamps]
  function prune(ip) {
    const cutoff = now() - windowMs;
    const list = (failures.get(ip) || []).filter((t) => t > cutoff);
    if (list.length) failures.set(ip, list);
    else failures.delete(ip);
    return list;
  }
  return {
    isBlocked(ip) {
      return prune(String(ip || "unknown")).length >= maxFailures;
    },
    recordFailure(ip) {
      const key = String(ip || "unknown");
      const list = prune(key);
      list.push(now());
      failures.set(key, list);
      return list.length;
    },
    recordSuccess(ip) {
      failures.delete(String(ip || "unknown"));
    },
  };
}

function clientIp(req) {
  const forwarded = String((req.headers && req.headers["x-forwarded-for"]) || "");
  if (forwarded) return forwarded.split(",")[0].trim();
  return (req.socket && req.socket.remoteAddress) || "unknown";
}

// ---------------------------------------------------------------------------
// Supabase (PostgREST) client — server-side only.
// Interface (also implemented by the test mock):
//   select(table, {eq, isNull, order:{column,ascending}, limit, offset})
//   insert(table, row)            -> inserted row
//   update(table, eq, patch)      -> updated rows
//   upsert(table, row, onConflict)-> row
//   remove(table, eq)             -> removed rows
// ---------------------------------------------------------------------------
function createSupabaseDb(env = process.env, fetchImpl = fetch) {
  const url = String(env.SUPABASE_URL || "").replace(/\/+$/, "");
  const key = String(env.SUPABASE_SERVICE_ROLE_KEY || "");
  if (!url || !key) {
    throw new Error("Supabase is not configured (SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY).");
  }
  const headers = {
    apikey: key,
    "Content-Type": "application/json",
    Prefer: "return=representation",
  };
  // Legacy service-role keys are JWTs and go in Authorization too. The
  // new sb_secret_ keys are not JWTs; Supabase expects them in the
  // apikey header only.
  if (!key.startsWith("sb_")) headers.Authorization = "Bearer " + key;

  async function request(method, path, body, extraHeaders) {
    const res = await fetchImpl(url + "/rest/v1/" + path, {
      method,
      headers: { ...headers, ...(extraHeaders || {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch (error) { data = null; }
    if (!res.ok) {
      const detail = data && (data.message || data.hint || data.code) ? String(data.message || data.hint || data.code) : text.slice(0, 200);
      throw new Error(`Supabase ${method} ${path.split("?")[0]} failed (${res.status}): ${detail}`);
    }
    return data;
  }

  function eqQuery(eq, isNull) {
    const parts = [];
    for (const [col, val] of Object.entries(eq || {})) {
      parts.push(`${col}=eq.${encodeURIComponent(val)}`);
    }
    for (const col of isNull || []) parts.push(`${col}=is.null`);
    return parts;
  }

  return {
    async select(table, opts = {}) {
      const parts = ["select=*", ...eqQuery(opts.eq, opts.isNull)];
      if (opts.order) parts.push(`order=${opts.order.column}.${opts.order.ascending === false ? "desc" : "asc"}`);
      if (opts.limit) parts.push(`limit=${Number(opts.limit)}`);
      if (opts.offset) parts.push(`offset=${Number(opts.offset)}`);
      const rows = await request("GET", `${table}?${parts.join("&")}`);
      return Array.isArray(rows) ? rows : [];
    },
    async insert(table, row) {
      const rows = await request("POST", table, row);
      return Array.isArray(rows) ? rows[0] : rows;
    },
    async update(table, eq, patch) {
      const rows = await request("PATCH", `${table}?${eqQuery(eq).join("&")}`, patch);
      return Array.isArray(rows) ? rows : [];
    },
    async upsert(table, row, onConflict) {
      const rows = await request(
        "POST",
        `${table}?on_conflict=${encodeURIComponent(onConflict)}`,
        row,
        { Prefer: "resolution=merge-duplicates,return=representation" },
      );
      return Array.isArray(rows) ? rows[0] : rows;
    },
    async remove(table, eq) {
      const rows = await request("DELETE", `${table}?${eqQuery(eq).join("&")}`);
      return Array.isArray(rows) ? rows : [];
    },
  };
}

// ---------------------------------------------------------------------------
// Profile mapping. The credential columns NEVER leave the server.
// ---------------------------------------------------------------------------
function publicProfile(row) {
  if (!row) return null;
  return {
    employeeId: row.employee_id,
    fullName: row.full_name || "",
    mobile: row.mobile || "",
    telephone: row.telephone || "",
    designation: row.designation || "",
    department: row.department || "",
    company: row.company || "",
    role: row.role || "standard_user",
    active: row.active !== false,
    validUntil: row.valid_until || "",
    requestStatus: row.request_status || "none",
    subAdminRequested: row.sub_admin_requested === true,
    requestedDepartment: row.requested_department || "",
    passwordSet: row.password_set === true,
    createdAt: row.created_at || "",
    updatedAt: row.updated_at || "",
    updatedBy: row.updated_by || "",
  };
}

// Desktop account-record shape for upsert-account ops (registerUserAccount).
function accountRecordFromProfile(row, extra = {}) {
  return {
    windowsUsername: row.employee_id,
    fullName: row.full_name || "",
    employeeId: row.employee_id,
    mobile: row.mobile || "",
    telephone: row.telephone || "",
    designation: row.designation || "",
    department: row.department || "",
    company: row.company || "",
    role: row.role || "standard_user",
    active: row.active !== false,
    validUntil: row.valid_until || "",
    requestStatus: row.request_status || "none",
    subAdminRequested: row.sub_admin_requested === true,
    requestedDepartment: row.requested_department || "",
    createdAt: row.created_at || "",
    updatedAt: row.updated_at || "",
    updatedBy: row.updated_by || "",
    ...extra,
  };
}

function validateCreateInput(body) {
  const input = {
    fullName: String(body.fullName || "").trim(),
    employeeId: normalizeId(body.employeeId),
    mobile: String(body.mobile || "").trim(),
    telephone: String(body.telephone || "").trim(),
    designation: String(body.designation || "").trim(),
    department: String(body.department || "").trim(),
    company: String(body.company || "").trim(),
    role: String(body.role || "standard_user").trim(),
  };
  if (!input.fullName || !input.employeeId || !input.mobile || !input.designation
    || !input.company || !DEPARTMENTS.includes(input.department)) {
    return { ok: false, message: "Complete all required fields and select a valid department." };
  }
  if (!PANEL_ROLES.includes(input.role)) {
    return { ok: false, message: "Role must be Standard User or Power User." };
  }
  return { ok: true, input };
}

function validateRuleMap(map, validIds, label) {
  if (!map || typeof map !== "object" || Array.isArray(map)) {
    return { ok: false, message: `${label} must be an object.` };
  }
  const clean = {};
  for (const [key, list] of Object.entries(map)) {
    const cleanKey = String(key).trim().toLowerCase();
    if (!cleanKey || !Array.isArray(list)) {
      return { ok: false, message: `${label} has an invalid entry.` };
    }
    const ids = [...new Set(list.map((v) => String(v).trim()).filter(Boolean))];
    const unknown = ids.filter((id) => !validIds.includes(id));
    if (unknown.length) {
      return { ok: false, message: `${label} contains unknown module: ${unknown[0]}` };
    }
    if (ids.length) clean[cleanKey] = ids;
  }
  return { ok: true, value: clean };
}

// ---------------------------------------------------------------------------
// Reverse state import (Batch 3, plan §8). The desktop writes
// ZBOM-User-State-*.json (desktop-client/user-update.js
// buildReverseState): public records only, NO hashes. Validation is
// strict — a malformed or wrong-format file changes nothing — and the
// registry fingerprint is recomputed here and must match the file, so
// a hand-edited or truncated file is rejected before any diff/confirm.
// ---------------------------------------------------------------------------
const STATE_ACCOUNT_FIELDS = [
  "windowsUsername", "fullName", "employeeId", "mobile", "telephone",
  "designation", "department", "company", "role", "active",
  "validUntil", "requestStatus", "subAdminRequested",
  "requestedDepartment", "createdAt", "updatedAt", "updatedBy",
];

function statePublicAccount(account) {
  const out = {};
  for (const field of STATE_ACCOUNT_FIELDS) {
    if (account && account[field] !== undefined) out[field] = account[field];
  }
  out.employeeId = normalizeId(out.employeeId || out.windowsUsername);
  out.windowsUsername = normalizeId(out.windowsUsername || out.employeeId);
  out.passwordSet = Boolean(account && account.passwordSet);
  return out;
}

// Must stay byte-identical with desktop registryFingerprint.
function registryFingerprintFromState(state) {
  const accounts = (state.accounts || [])
    .map(statePublicAccount)
    .sort((a, b) => a.employeeId.localeCompare(b.employeeId));
  const payload = { departments: [...(state.departments || [])], accounts };
  return crypto.createHash("sha256").update(canonicalJson(payload), "utf8").digest("hex");
}

function isPlainObject(v) {
  return Boolean(v) && typeof v === "object" && !Array.isArray(v);
}

// Returns { ok:true, state } (normalized) or { ok:false, message }.
function validateReverseState(raw) {
  const bad = (message) => ({ ok: false, message });
  if (!isPlainObject(raw)) return bad("The state file is not valid JSON data.");
  if (raw.format !== "zbom-user-state") return bad("This is not a ZBOM user state file. Export it from the desktop Admin panel (\"Export current user state…\").");
  if (raw.version !== 1) return bad(`Unsupported state file version: ${raw.version}.`);
  if (!Number.isFinite(Date.parse(String(raw.exportedAt || "")))) return bad("The state file has no valid export date.");
  if (!/^[0-9a-f]{64}$/i.test(String(raw.registryFingerprint || ""))) return bad("The state file has no valid registry fingerprint.");
  if (!Array.isArray(raw.departments) || raw.departments.some((d) => typeof d !== "string" || !d.trim())) {
    return bad("The state file has an invalid department list.");
  }
  if (!Array.isArray(raw.accounts)) return bad("The state file has no accounts list.");
  if (raw.accounts.length > 5000) return bad("The state file has too many accounts.");
  const seen = new Set();
  const accounts = [];
  for (const entry of raw.accounts) {
    if (!isPlainObject(entry)) return bad("The state file contains an invalid account record.");
    // Hashes must never travel in the state file (plan §8); refuse a
    // file that carries any, rather than silently importing them.
    if (entry.passwordCredential !== undefined || entry.tempPasswordCredential !== undefined) {
      return bad("The state file contains password credentials, which it must never carry. Nothing was imported.");
    }
    const account = statePublicAccount(entry);
    if (!account.employeeId) return bad("The state file contains an account with no Employee ID.");
    if (seen.has(account.employeeId)) return bad(`The state file contains Employee ID ${account.employeeId} twice.`);
    seen.add(account.employeeId);
    if (isMainAdminId(account.employeeId)) return bad("The state file contains the Main Admin account, which the panel never manages.");
    if (!String(account.fullName || "").trim()) return bad(`Account ${account.employeeId} has no full name.`);
    if (!raw.departments.includes(String(account.department || ""))) {
      return bad(`Account ${account.employeeId} has a department that is not in the file's department list.`);
    }
    if (!PANEL_ROLES.includes(String(account.role || "standard_user"))) {
      return bad(`Account ${account.employeeId} has an invalid role.`);
    }
    if (account.validUntil && !Number.isFinite(Date.parse(String(account.validUntil)))) {
      return bad(`Account ${account.employeeId} has an invalid validity date.`);
    }
    accounts.push(account);
  }
  const moduleAccess = isPlainObject(raw.moduleAccess) ? raw.moduleAccess : null;
  if (!moduleAccess) return bad("The state file has no module access rules.");
  const userDenies = validateRuleMap(moduleAccess.userDenies || {}, MODULE_ACCESS_MODULE_IDS, "User denies");
  if (!userDenies.ok) return bad(userDenies.message);
  const departmentDenies = validateRuleMap(moduleAccess.departmentDenies || {}, MODULE_ACCESS_MODULE_IDS, "Department denies");
  if (!departmentDenies.ok) return bad(departmentDenies.message);
  const grantsRaw = isPlainObject(raw.moduleGrants) && isPlainObject(raw.moduleGrants.grants)
    ? raw.moduleGrants.grants : null;
  if (!grantsRaw) return bad("The state file has no module grants.");
  const grants = {};
  for (const [moduleId, ids] of Object.entries(grantsRaw)) {
    if (!GRANT_MODULE_IDS.includes(moduleId)) return bad(`Module grants contains unknown module: ${moduleId}`);
    if (!Array.isArray(ids)) return bad("Module grants has an invalid entry.");
    const cleanIds = [...new Set(ids.map(normalizeId).filter(Boolean))].sort();
    if (cleanIds.length) grants[moduleId] = cleanIds;
  }
  const recoveryRequests = [];
  for (const entry of Array.isArray(raw.recoveryRequests) ? raw.recoveryRequests : []) {
    if (!isPlainObject(entry) || !String(entry.id || "").trim() || !normalizeId(entry.employeeId)) {
      return bad("The state file contains an invalid recovery request.");
    }
    recoveryRequests.push({
      id: String(entry.id).trim(),
      employeeId: normalizeId(entry.employeeId),
      fullName: String(entry.fullName || ""),
      previousValidUntil: String(entry.previousValidUntil || ""),
      requestedAt: Number.isFinite(Date.parse(String(entry.requestedAt || "")))
        ? new Date(entry.requestedAt).toISOString() : new Date(raw.exportedAt).toISOString(),
      status: "pending",
      note: String(entry.note || ""),
    });
  }
  const appliedLog = (Array.isArray(raw.appliedLog) ? raw.appliedLog : [])
    .filter((e) => isPlainObject(e) && String(e.fileId || "").trim())
    .slice(0, 200)
    .map((e) => ({
      fileId: String(e.fileId).trim(),
      appliedAt: Number.isFinite(Date.parse(String(e.appliedAt || ""))) ? new Date(e.appliedAt).toISOString() : null,
      appliedByPc: String(e.appliedByPc || ""),
    }));
  const state = {
    format: "zbom-user-state",
    version: 1,
    exportedAt: new Date(raw.exportedAt).toISOString(),
    exportedBy: String(raw.exportedBy || ""),
    registryFingerprint: String(raw.registryFingerprint).toLowerCase(),
    departments: raw.departments.slice(),
    accounts,
    moduleAccess: { userDenies: userDenies.value, departmentDenies: departmentDenies.value },
    moduleGrants: { grants },
    recoveryRequests,
    appliedLog,
  };
  if (registryFingerprintFromState(state) !== state.registryFingerprint) {
    return bad("The state file does not match its fingerprint — it may be edited or incomplete. Nothing was imported.");
  }
  return { ok: true, state };
}

const DIFF_FIELDS = [
  ["fullName", "full_name"], ["mobile", "mobile"], ["telephone", "telephone"],
  ["designation", "designation"], ["department", "department"], ["company", "company"],
  ["role", "role"], ["validUntil", "valid_until"], ["requestStatus", "request_status"],
  ["requestedDepartment", "requested_department"],
];

function diffReverseState(state, profiles, currentAccess, currentGrants, currentRecovery, pendingTargets) {
  const panelById = new Map(profiles.map((row) => [normalizeId(row.employee_id), row]));
  const fileIds = new Set(state.accounts.map((a) => a.employeeId));
  const added = [];
  const changed = [];
  for (const account of state.accounts) {
    const row = panelById.get(account.employeeId);
    if (!row || row.active === false) {
      added.push({ employeeId: account.employeeId, fullName: account.fullName, department: account.department, returning: Boolean(row) });
      continue;
    }
    const fields = [];
    for (const [fileField, rowField] of DIFF_FIELDS) {
      const from = String(row[rowField] || "");
      const to = String(account[fileField] || "");
      if (from !== to) fields.push({ field: fileField, from, to });
    }
    if (Boolean(row.password_set) !== Boolean(account.passwordSet)) {
      fields.push({ field: "passwordSet", from: String(Boolean(row.password_set)), to: String(Boolean(account.passwordSet)) });
    }
    if (fields.length) changed.push({ employeeId: account.employeeId, fullName: account.fullName, fields });
  }
  const removed = [];
  const keptPending = [];
  for (const row of profiles) {
    const id = normalizeId(row.employee_id);
    if (row.active === false || fileIds.has(id)) continue;
    const entry = { employeeId: id, fullName: row.full_name || "", department: row.department || "" };
    if (pendingTargets.has(id)) keptPending.push(entry);
    else removed.push(entry);
  }
  const ruleDiff = (label, from, to) => (canonicalJson(from || {}) === canonicalJson(to || {})
    ? null
    : { label, from: from || {}, to: to || {} });
  const moduleAccessChanges = [
    ruleDiff("userDenies", currentAccess.user_denies, state.moduleAccess.userDenies),
    ruleDiff("departmentDenies", currentAccess.department_denies, state.moduleAccess.departmentDenies),
  ].filter(Boolean);
  const moduleGrantsChange = ruleDiff("grants", currentGrants.grants, state.moduleGrants.grants);
  const panelRecoveryIds = new Set(currentRecovery
    .filter((r) => r.status === "pending")
    .map((r) => recoveryOfficeId(r))
    .filter(Boolean));
  const fileRecoveryIds = new Set(state.recoveryRequests.map((r) => r.id));
  return {
    exportedAt: state.exportedAt,
    exportedBy: state.exportedBy,
    registryFingerprint: state.registryFingerprint,
    departments: state.departments,
    counts: {
      accountsInFile: state.accounts.length,
      added: added.length,
      removed: removed.length,
      changed: changed.length,
      keptPending: keptPending.length,
      recoveryPending: state.recoveryRequests.length,
    },
    added,
    removed,
    keptPending,
    changed,
    moduleAccessChanges,
    moduleGrantsChange,
    recovery: {
      pending: state.recoveryRequests,
      newInOffice: state.recoveryRequests.filter((r) => !panelRecoveryIds.has(r.id)).map((r) => r.id),
      resolvedInOffice: [...panelRecoveryIds].filter((id) => !fileRecoveryIds.has(id)),
    },
    appliedFileIds: state.appliedLog.map((e) => e.fileId),
  };
}

// Desktop recovery ids are "rec-…" strings; the Supabase table's id is
// a uuid, so the office id rides in the note with a fixed prefix and
// is parsed back out for the respond-recovery op (the desktop matches
// requests by their office id). The prefix is stripped before display.
const RECOVERY_OFFICE_ID_PREFIX = "office-id:";
function recoveryNote(officeId, note) {
  return RECOVERY_OFFICE_ID_PREFIX + officeId + (note ? " | " + note : "");
}
function recoveryOfficeId(row) {
  const note = String((row && row.note) || "");
  if (!note.startsWith(RECOVERY_OFFICE_ID_PREFIX)) return "";
  return note.slice(RECOVERY_OFFICE_ID_PREFIX.length).split(" | ")[0].trim();
}
function recoveryDisplayNote(row) {
  const note = String((row && row.note) || "");
  if (!note.startsWith(RECOVERY_OFFICE_ID_PREFIX)) return note;
  const rest = note.slice(RECOVERY_OFFICE_ID_PREFIX.length);
  const idx = rest.indexOf(" | ");
  return idx >= 0 ? rest.slice(idx + 3) : "";
}

// ---------------------------------------------------------------------------
// Handlers. `deps.db` is the Supabase-shaped client above; `deps.now`
// and `deps.signingKeyPem` are injectable for tests.
// ---------------------------------------------------------------------------
function createAdminHandlers(deps = {}) {
  const db = deps.db;
  const nowFn = deps.now || (() => new Date());
  const signingKeyPem = () => deps.signingKeyPem || process.env.ZBOM_UPDATE_SIGNING_PRIVATE_KEY || "";

  function requireAdmin(req, res) {
    const header = String((req.headers && req.headers.authorization) || "");
    const token = header.startsWith("Bearer ") ? header.slice(7) : "";
    const config = auth.loadAdminConfig();
    const username = token && config.secret ? auth.verifyToken(token, config.secret) : null;
    if (!username) {
      sendJson(res, 401, { ok: false, message: "Main Admin sign-in is required." });
      return null;
    }
    return username;
  }

  async function logActivity(actor, action, targetEmployeeId, detail) {
    try {
      await db.insert("user_activity", {
        actor,
        action,
        target_employee_id: targetEmployeeId || null,
        detail: detail || {},
        at: nowFn().toISOString(),
      });
      const old = await db.select("user_activity", {
        order: { column: "at", ascending: false },
        limit: 500,
        offset: ACTIVITY_KEEP,
      });
      for (const row of old) await db.remove("user_activity", { id: row.id });
    } catch (error) {
      // Activity logging must never break the action itself.
      console.log("ZBOM admin activity log failed: " + error.message);
    }
  }

  async function appendOp(op, actor) {
    await db.insert("pending_ops", {
      op,
      created_at: nowFn().toISOString(),
      created_by: actor,
      exported_file_id: null,
    });
  }

  async function getProfile(employeeId) {
    const rows = await db.select("profiles", { eq: { employee_id: normalizeId(employeeId) }, limit: 1 });
    return rows[0] || null;
  }

  async function getSyncState() {
    const rows = await db.select("sync_state", { eq: { id: 1 }, limit: 1 });
    return rows[0] || { id: 1, last_office_fingerprint: null, last_office_import_at: null, last_export_file_id: null };
  }

  function syncView(sync) {
    return {
      synced: Boolean(sync.last_office_import_at),
      lastOfficeImportAt: sync.last_office_import_at || null,
      lastOfficeFingerprint: sync.last_office_fingerprint || null,
      lastExportFileId: sync.last_export_file_id || null,
    };
  }

  async function pendingOps() {
    return db.select("pending_ops", {
      isNull: ["exported_file_id"],
      order: { column: "created_at", ascending: true },
    });
  }

  // Wrap a handler: admin auth first, JSON body for POST, uniform errors.
  function handler(method, fn, cap = MAX_BODY_BYTES) {
    return async (req, res) => {
      if (req.method !== method) {
        res.writeHead(405, { Allow: method });
        res.end("Method Not Allowed");
        return;
      }
      const actor = requireAdmin(req, res);
      if (!actor) return;
      let body = {};
      if (method === "POST") {
        body = await readJsonBody(req, cap);
        if (body === null) {
          sendJson(res, 400, { ok: false, message: "Invalid request body." });
          return;
        }
      }
      try {
        await fn({ req, res, actor, body });
      } catch (error) {
        console.log("ZBOM admin route failed: " + error.message);
        sendJson(res, 500, { ok: false, message: "The admin panel could not complete that. Please try again." });
      }
    };
  }

  const getState = handler("GET", async ({ res }) => {
    const [sync, ops] = await Promise.all([getSyncState(), pendingOps()]);
    sendJson(res, 200, {
      ok: true,
      sync: syncView(sync),
      pendingOps: ops.map((row) => ({ id: row.id, op: row.op, createdAt: row.created_at, createdBy: row.created_by })),
      departments: DEPARTMENTS,
      moduleAccessModules: MODULE_ACCESS_MODULE_IDS,
      grantModules: GRANT_MODULE_IDS,
    });
  });

  const listUsers = handler("GET", async ({ req, res }) => {
    const url = new URL(req.url, "http://localhost");
    const q = normalizeId(url.searchParams.get("q"));
    const department = String(url.searchParams.get("department") || "").trim();
    const validity = String(url.searchParams.get("validity") || "").trim();
    const rows = await db.select("profiles", { order: { column: "full_name", ascending: true } });
    const now = nowFn().getTime();
    const users = rows.map(publicProfile).filter((user) => {
      if (q && !(user.employeeId.includes(q) || user.fullName.toLowerCase().includes(q))) return false;
      if (department && user.department !== department) return false;
      if (validity) {
        const until = Date.parse(user.validUntil || "");
        const expired = !Number.isFinite(until) || until <= now;
        const expiring = !expired && until - now <= 30 * 24 * 60 * 60 * 1000;
        if (validity === "expired" && !expired) return false;
        if (validity === "expiring" && !expiring) return false;
        if (validity === "valid" && expired) return false;
      }
      return true;
    });
    const sync = await getSyncState();
    sendJson(res, 200, { ok: true, users, sync: syncView(sync) });
  });

  const createUser = handler("POST", async ({ res, actor, body }) => {
    const validated = validateCreateInput(body);
    if (!validated.ok) {
      sendJson(res, 400, { ok: false, message: validated.message });
      return;
    }
    const input = validated.input;
    if (isMainAdminId(input.employeeId)) {
      sendJson(res, 400, { ok: false, message: "An account already exists for this Employee ID." });
      return;
    }
    const existing = await getProfile(input.employeeId);
    if (existing && existing.active !== false) {
      sendJson(res, 400, { ok: false, message: "An account already exists for this Employee ID." });
      return;
    }
    const now = nowFn();
    const tempPassword = generateTempPasswordValue();
    const tempCredential = buildTempCredential(tempPassword, actor, now);
    const row = {
      employee_id: input.employeeId,
      full_name: input.fullName,
      mobile: input.mobile,
      telephone: input.telephone,
      designation: input.designation,
      department: input.department,
      company: input.company,
      role: input.role,
      active: true,
      valid_until: addMonthsToDate(now, VALIDITY_DEFAULT_MONTHS).toISOString(),
      request_status: "none",
      sub_admin_requested: false,
      requested_department: "",
      password_set: false,
      password_credential: null,
      temp_credential: tempCredential,
      created_at: existing ? existing.created_at : now.toISOString(),
      updated_at: now.toISOString(),
      updated_by: actor,
    };
    const saved = await db.upsert("profiles", row, "employee_id");
    await appendOp({
      type: "upsert-account",
      account: accountRecordFromProfile(saved, { tempPasswordCredential: tempCredential }),
    }, actor);
    await logActivity(actor, "user-created", input.employeeId, { department: input.department, role: input.role });
    // The temp password plaintext is returned exactly once, here.
    sendJson(res, 200, {
      ok: true,
      user: publicProfile(saved),
      tempPassword,
      tempExpiresAt: tempCredential.expiresAt,
      message: "Account created. Give the temporary password to the user — it is shown only once.",
    });
  });

  const removeUser = handler("POST", async ({ res, actor, body }) => {
    const employeeId = normalizeId(body.employeeId);
    const reason = String(body.reason || "").trim();
    if (!employeeId || !reason) {
      sendJson(res, 400, { ok: false, message: "Employee ID and a reason are required." });
      return;
    }
    if (isMainAdminId(employeeId)) {
      sendJson(res, 400, { ok: false, message: "The Main Admin account cannot be removed." });
      return;
    }
    const existing = await getProfile(employeeId);
    if (!existing) {
      sendJson(res, 404, { ok: false, message: "No account was found for this Employee ID." });
      return;
    }
    const now = nowFn();
    const [saved] = await db.update("profiles", { employee_id: employeeId }, {
      active: false,
      updated_at: now.toISOString(),
      updated_by: actor,
    });
    await appendOp({ type: "remove-account", employeeId }, actor);
    await logActivity(actor, "user-removed", employeeId, { reason });
    sendJson(res, 200, { ok: true, user: publicProfile(saved || { ...existing, active: false }) });
  });

  const renewUser = handler("POST", async ({ res, actor, body }) => {
    const employeeId = normalizeId(body.employeeId);
    const existing = employeeId ? await getProfile(employeeId) : null;
    if (!existing) {
      sendJson(res, 404, { ok: false, message: "No account was found for this Employee ID." });
      return;
    }
    const renewal = computeRenewal(existing.valid_until, body, nowFn());
    if (!renewal.ok) {
      sendJson(res, 400, { ok: false, message: renewal.message });
      return;
    }
    const now = nowFn();
    const [saved] = await db.update("profiles", { employee_id: employeeId }, {
      valid_until: renewal.validUntil,
      updated_at: now.toISOString(),
      updated_by: actor,
    });
    await appendOp({ type: "set-validity", employeeId, validUntil: renewal.validUntil }, actor);
    await logActivity(actor, "user-renewed", employeeId, {
      previousValidUntil: existing.valid_until || "",
      newValidUntil: renewal.validUntil,
    });
    sendJson(res, 200, { ok: true, user: publicProfile(saved || { ...existing, valid_until: renewal.validUntil }) });
  });

  const setRole = handler("POST", async ({ res, actor, body }) => {
    const employeeId = normalizeId(body.employeeId);
    const role = String(body.role || "").trim();
    if (!PANEL_ROLES.includes(role)) {
      sendJson(res, 400, { ok: false, message: "Role must be Standard User or Power User." });
      return;
    }
    if (isMainAdminId(employeeId)) {
      sendJson(res, 400, { ok: false, message: "The Main Admin role cannot be changed from the panel." });
      return;
    }
    const existing = employeeId ? await getProfile(employeeId) : null;
    if (!existing) {
      sendJson(res, 404, { ok: false, message: "No account was found for this Employee ID." });
      return;
    }
    const now = nowFn();
    const [saved] = await db.update("profiles", { employee_id: employeeId }, {
      role,
      updated_at: now.toISOString(),
      updated_by: actor,
    });
    await appendOp({ type: "set-role", employeeId, role }, actor);
    await logActivity(actor, "user-role-changed", employeeId, { from: existing.role, to: role });
    sendJson(res, 200, { ok: true, user: publicProfile(saved || { ...existing, role }) });
  });

  const subadminReview = handler("POST", async ({ res, actor, body }) => {
    const employeeId = normalizeId(body.employeeId);
    const approved = body.approved === true;
    const existing = employeeId ? await getProfile(employeeId) : null;
    if (!existing || existing.request_status !== "pending") {
      sendJson(res, 404, { ok: false, message: "No pending Sub-Admin request was found." });
      return;
    }
    const now = nowFn();
    const patch = {
      request_status: approved ? "approved" : "rejected",
      role: approved ? "power_user" : "standard_user",
      department: approved ? (existing.requested_department || existing.department) : existing.department,
      updated_at: now.toISOString(),
      updated_by: actor,
    };
    const [saved] = await db.update("profiles", { employee_id: employeeId }, patch);
    const merged = saved || { ...existing, ...patch };
    await appendOp({ type: "upsert-account", account: accountRecordFromProfile(merged) }, actor);
    await logActivity(actor, approved ? "subadmin-approved" : "subadmin-rejected", employeeId, {});
    sendJson(res, 200, { ok: true, user: publicProfile(merged) });
  });

  async function getSingleRow(table, defaults) {
    const rows = await db.select(table, { eq: { id: 1 }, limit: 1 });
    return rows[0] || { id: 1, ...defaults };
  }

  const getModuleAccess = handler("GET", async ({ res }) => {
    const row = await getSingleRow("module_access", { user_denies: {}, department_denies: {} });
    sendJson(res, 200, {
      ok: true,
      userDenies: row.user_denies || {},
      departmentDenies: row.department_denies || {},
      updatedAt: row.updated_at || null,
      updatedBy: row.updated_by || null,
    });
  });

  const setModuleAccess = handler("POST", async ({ res, actor, body }) => {
    const userDenies = validateRuleMap(body.userDenies, MODULE_ACCESS_MODULE_IDS, "User denies");
    if (!userDenies.ok) { sendJson(res, 400, { ok: false, message: userDenies.message }); return; }
    const departmentDenies = validateRuleMap(body.departmentDenies, MODULE_ACCESS_MODULE_IDS, "Department denies");
    if (!departmentDenies.ok) { sendJson(res, 400, { ok: false, message: departmentDenies.message }); return; }
    const current = await getSingleRow("module_access", { user_denies: {}, department_denies: {}, synced_user_denies: {}, synced_department_denies: {} });
    const now = nowFn();
    await db.upsert("module_access", {
      id: 1,
      user_denies: userDenies.value,
      department_denies: departmentDenies.value,
      synced_user_denies: current.synced_user_denies || {},
      synced_department_denies: current.synced_department_denies || {},
      updated_at: now.toISOString(),
      updated_by: actor,
    }, "id");
    await appendOp({
      type: "set-module-access",
      userDenies: userDenies.value,
      departmentDenies: departmentDenies.value,
      baseUserDenies: current.synced_user_denies || {},
      baseDepartmentDenies: current.synced_department_denies || {},
    }, actor);
    await logActivity(actor, "module-access-changed", null, {});
    sendJson(res, 200, { ok: true, userDenies: userDenies.value, departmentDenies: departmentDenies.value });
  });

  const getModuleGrants = handler("GET", async ({ res }) => {
    const row = await getSingleRow("module_grants", { grants: {} });
    sendJson(res, 200, {
      ok: true,
      grants: row.grants || {},
      updatedAt: row.updated_at || null,
      updatedBy: row.updated_by || null,
    });
  });

  const setModuleGrants = handler("POST", async ({ res, actor, body }) => {
    // Grants map shape is {moduleId: [employeeId…]} — keys are module
    // ids (camelCase, exact), values are employee ids (lowercased).
    if (!body.grants || typeof body.grants !== "object" || Array.isArray(body.grants)) {
      sendJson(res, 400, { ok: false, message: "Grants must be an object." });
      return;
    }
    const clean = {};
    for (const [moduleId, ids] of Object.entries(body.grants)) {
      if (!GRANT_MODULE_IDS.includes(moduleId)) {
        sendJson(res, 400, { ok: false, message: `Grants contains unknown module: ${moduleId}` });
        return;
      }
      if (!Array.isArray(ids)) {
        sendJson(res, 400, { ok: false, message: "Grants has an invalid entry." });
        return;
      }
      const cleanIds = [...new Set(ids.map(normalizeId).filter(Boolean))];
      if (cleanIds.length) clean[moduleId] = cleanIds;
    }
    const current = await getSingleRow("module_grants", { grants: {}, synced_grants: {} });
    const now = nowFn();
    await db.upsert("module_grants", {
      id: 1,
      grants: clean,
      synced_grants: current.synced_grants || {},
      updated_at: now.toISOString(),
      updated_by: actor,
    }, "id");
    await appendOp({
      type: "set-module-grants",
      grants: clean,
      baseGrants: current.synced_grants || {},
    }, actor);
    await logActivity(actor, "module-grants-changed", null, {});
    sendJson(res, 200, { ok: true, grants: clean });
  });

  const listRecoveryRequests = handler("GET", async ({ res }) => {
    const rows = await db.select("recovery_requests", {
      order: { column: "requested_at", ascending: false },
      limit: 200,
    });
    sendJson(res, 200, {
      ok: true,
      requests: rows.map((row) => ({
        id: row.id,
        employeeId: row.employee_id,
        requestedAt: row.requested_at,
        status: row.status,
        reviewedAt: row.reviewed_at || null,
        reviewedBy: row.reviewed_by || null,
        note: recoveryDisplayNote(row),
      })),
    });
  });

  const respondRecovery = handler("POST", async ({ res, actor, body }) => {
    const requestId = String(body.requestId || "").trim();
    const approved = body.approved === true;
    const rows = requestId
      ? await db.select("recovery_requests", { eq: { id: requestId }, limit: 1 })
      : [];
    const request = rows[0];
    if (!request || request.status !== "pending") {
      sendJson(res, 404, { ok: false, message: "No pending recovery request was found." });
      return;
    }
    const employeeId = normalizeId(request.employee_id);
    let validUntil = null;
    if (approved) {
      const profile = await getProfile(employeeId);
      const renewal = computeRenewal(profile && profile.valid_until, body, nowFn());
      if (!renewal.ok) {
        sendJson(res, 400, { ok: false, message: renewal.message });
        return;
      }
      validUntil = renewal.validUntil;
      await db.update("profiles", { employee_id: employeeId }, {
        valid_until: validUntil,
        updated_at: nowFn().toISOString(),
        updated_by: actor,
      });
    }
    const now = nowFn();
    await db.update("recovery_requests", { id: requestId }, {
      status: approved ? "approved" : "rejected",
      reviewed_at: now.toISOString(),
      reviewed_by: actor,
    });
    const op = { type: "respond-recovery", requestId: recoveryOfficeId(request) || requestId, employeeId, approved };
    if (validUntil) op.validUntil = validUntil;
    await appendOp(op, actor);
    await logActivity(actor, approved ? "recovery-approved" : "recovery-rejected", employeeId, { requestId });
    sendJson(res, 200, { ok: true, requestId, employeeId, approved, validUntil });
  });

  // Temp-password reset (Batch 3, plan §5.2/§5.3): generated temp,
  // shown once, hash stored server-side only, shipped in the next
  // export as a reset-password op; the desktop refreshes the 24 h
  // window at apply time. This is also the one-time panel password
  // set that gives an existing office account online sign-in later
  // (Batch 5) — there is deliberately no "set password to X" box.
  const resetPassword = handler("POST", async ({ res, actor, body }) => {
    const employeeId = normalizeId(body.employeeId);
    if (isMainAdminId(employeeId)) {
      sendJson(res, 400, { ok: false, message: "The Main Admin password cannot be reset from the panel." });
      return;
    }
    const existing = employeeId ? await getProfile(employeeId) : null;
    if (!existing || existing.active === false) {
      sendJson(res, 404, { ok: false, message: "No active account was found for this Employee ID." });
      return;
    }
    const now = nowFn();
    const tempPassword = generateTempPasswordValue();
    const tempCredential = buildTempCredential(tempPassword, actor, now);
    await db.update("profiles", { employee_id: employeeId }, {
      temp_credential: tempCredential,
      updated_at: now.toISOString(),
      updated_by: actor,
    });
    await appendOp({ type: "reset-password", employeeId, tempPasswordCredential: tempCredential }, actor);
    await logActivity(actor, "password-reset", employeeId, {});
    sendJson(res, 200, {
      ok: true,
      employeeId,
      tempPassword,
      tempExpiresAt: tempCredential.expiresAt,
      message: "Temporary password created. Give it to the user — it is shown only once. It starts working in the office once the update file is applied there.",
    });
  });

  async function loadImportContext() {
    const [profiles, access, grants, recovery, ops] = await Promise.all([
      db.select("profiles"),
      getSingleRow("module_access", { user_denies: {}, department_denies: {} }),
      getSingleRow("module_grants", { grants: {} }),
      db.select("recovery_requests", { order: { column: "requested_at", ascending: false }, limit: 200 }),
      pendingOps(),
    ]);
    const pendingTargets = new Set();
    let pendingWholeSet = false;
    for (const row of ops) {
      const op = row.op || {};
      const target = normalizeId(op.employeeId || (op.account && op.account.employeeId));
      if (target) pendingTargets.add(target);
      if (op.type === "set-module-access" || op.type === "set-module-grants") pendingWholeSet = true;
    }
    return { profiles, access, grants, recovery, ops, pendingTargets, pendingWholeSet };
  }

  // Diff only — stores nothing (plan §8). The panel shows this and the
  // Main Admin must explicitly confirm before anything is written.
  const importStateDiff = handler("POST", async ({ res, body }) => {
    const validated = validateReverseState(body.state);
    if (!validated.ok) {
      sendJson(res, 400, { ok: false, message: validated.message });
      return;
    }
    const ctx = await loadImportContext();
    const diff = diffReverseState(validated.state, ctx.profiles, ctx.access, ctx.grants, ctx.recovery, ctx.pendingTargets);
    const sync = await getSyncState();
    sendJson(res, 200, {
      ok: true,
      diff,
      sync: syncView(sync),
      pendingOpsCount: ctx.ops.length,
      pendingWholeSetRules: ctx.pendingWholeSet,
    });
  }, MAX_IMPORT_BODY_BYTES);

  const importStateConfirm = handler("POST", async ({ res, actor, body }) => {
    if (body.confirm !== true) {
      sendJson(res, 400, { ok: false, message: "Import was not confirmed. Review the diff and confirm explicitly." });
      return;
    }
    const validated = validateReverseState(body.state);
    if (!validated.ok) {
      sendJson(res, 400, { ok: false, message: validated.message });
      return;
    }
    const state = validated.state;
    if (String(body.fingerprint || "").toLowerCase() !== state.registryFingerprint) {
      sendJson(res, 409, { ok: false, message: "The confirmed file does not match the diffed file. Upload it again and review the diff." });
      return;
    }
    const ctx = await loadImportContext();
    const diff = diffReverseState(state, ctx.profiles, ctx.access, ctx.grants, ctx.recovery, ctx.pendingTargets);
    const now = nowFn();
    const nowIso = now.toISOString();
    const panelById = new Map(ctx.profiles.map((row) => [normalizeId(row.employee_id), row]));

    for (const account of state.accounts) {
      const existing = panelById.get(account.employeeId);
      await db.upsert("profiles", {
        employee_id: account.employeeId,
        full_name: account.fullName || "",
        mobile: account.mobile || "",
        telephone: account.telephone || "",
        designation: account.designation || "",
        department: account.department || "",
        company: account.company || "",
        role: account.role || "standard_user",
        active: account.active !== false,
        valid_until: account.validUntil || null,
        request_status: account.requestStatus || "none",
        sub_admin_requested: account.subAdminRequested === true,
        requested_department: account.requestedDepartment || "",
        // Panel-side hashes are preserved; the file carries none.
        password_set: Boolean(account.passwordSet || (existing && existing.password_credential)),
        password_credential: existing ? existing.password_credential : null,
        temp_credential: existing ? existing.temp_credential : null,
        created_at: account.createdAt || (existing && existing.created_at) || nowIso,
        updated_at: account.updatedAt || nowIso,
        updated_by: account.updatedBy || actor,
      }, "employee_id");
    }
    for (const entry of diff.removed) {
      await db.update("profiles", { employee_id: entry.employeeId }, {
        active: false, updated_at: nowIso, updated_by: actor,
      });
    }

    // Whole-set rules: the office file becomes the synced base. Panel
    // rule changes still waiting for export are kept as the current
    // set (their pending op ships with the new base on next export
    // only if re-saved; the diff warns about this).
    await db.upsert("module_access", {
      id: 1,
      user_denies: ctx.pendingWholeSet ? (ctx.access.user_denies || {}) : state.moduleAccess.userDenies,
      department_denies: ctx.pendingWholeSet ? (ctx.access.department_denies || {}) : state.moduleAccess.departmentDenies,
      synced_user_denies: state.moduleAccess.userDenies,
      synced_department_denies: state.moduleAccess.departmentDenies,
      updated_at: nowIso,
      updated_by: actor,
    }, "id");
    await db.upsert("module_grants", {
      id: 1,
      grants: ctx.pendingWholeSet ? (ctx.grants.grants || {}) : state.moduleGrants.grants,
      synced_grants: state.moduleGrants.grants,
      updated_at: nowIso,
      updated_by: actor,
    }, "id");

    // Recovery: office pending set becomes the panel pending set.
    const fileRecoveryIds = new Set(state.recoveryRequests.map((r) => r.id));
    for (const row of ctx.recovery) {
      if (row.status === "pending" && !fileRecoveryIds.has(recoveryOfficeId(row))) {
        await db.remove("recovery_requests", { id: row.id });
      }
    }
    const existingRecovery = new Map(ctx.recovery.map((r) => [recoveryOfficeId(r), r]));
    for (const request of state.recoveryRequests) {
      const existing = existingRecovery.get(request.id);
      if (existing) {
        if (existing.status !== "pending") {
          await db.update("recovery_requests", { id: existing.id }, {
            status: "pending", reviewed_at: null, reviewed_by: null,
          });
        }
      } else {
        await db.insert("recovery_requests", {
          employee_id: request.employeeId,
          requested_at: request.requestedAt,
          status: "pending",
          reviewed_at: null,
          reviewed_by: null,
          note: recoveryNote(request.id, request.note),
        });
      }
    }

    // Reconcile the export log with what the office applied.
    for (const entry of state.appliedLog) {
      await db.update("update_files", { file_id: entry.fileId }, {
        status: "applied",
        applied_at: entry.appliedAt,
        applied_by_pc: entry.appliedByPc || null,
      });
    }

    const sync = await getSyncState();
    await db.upsert("sync_state", {
      id: 1,
      last_office_fingerprint: state.registryFingerprint,
      last_office_import_at: nowIso,
      last_export_file_id: sync.last_export_file_id || null,
    }, "id");
    await logActivity(actor, "office-state-imported", null, {
      exportedAt: state.exportedAt,
      counts: diff.counts,
    });
    sendJson(res, 200, {
      ok: true,
      diff,
      sync: { synced: true, lastOfficeImportAt: nowIso, lastOfficeFingerprint: state.registryFingerprint, lastExportFileId: sync.last_export_file_id || null },
      message: "Office state imported. The panel base is now synced and export is unlocked.",
    });
  }, MAX_IMPORT_BODY_BYTES);

  const exportUpdate = handler("POST", async ({ res, actor }) => {
    const sync = await getSyncState();
    if (!sync.last_office_import_at) {
      // Fail closed (plan §3): never export from an unsynced base.
      sendJson(res, 409, {
        ok: false,
        message: "Office state not synced yet — import a state file first. Export stays disabled until the first import.",
      });
      return;
    }
    const privateKey = signingKeyPem();
    if (!privateKey) {
      sendJson(res, 503, { ok: false, message: "Update signing is not configured yet (ZBOM_UPDATE_SIGNING_PRIVATE_KEY)." });
      return;
    }
    const ops = await pendingOps();
    if (!ops.length) {
      sendJson(res, 400, { ok: false, message: "There are no pending changes to export." });
      return;
    }
    const now = nowFn();
    const fileId = newFileId(now);
    const opList = ops.map((row) => row.op);
    const unsigned = {
      format: "zbom-user-update",
      version: 1,
      fileId,
      createdAt: now.toISOString(),
      createdBy: actor,
      base: {
        registryFingerprint: sync.last_office_fingerprint || "",
        exportedFrom: "panel",
        baseSyncedAt: sync.last_office_import_at,
      },
      ops: opList,
    };
    let signed;
    try {
      signed = signUpdateFile(unsigned, privateKey);
    } catch (error) {
      console.log("ZBOM export signing failed: " + error.message);
      sendJson(res, 503, { ok: false, message: "Update signing is not configured correctly." });
      return;
    }
    const opsSummary = {};
    for (const op of opList) opsSummary[op.type] = (opsSummary[op.type] || 0) + 1;
    await db.insert("update_files", {
      file_id: fileId,
      created_at: now.toISOString(),
      created_by: actor,
      base_fingerprint: sync.last_office_fingerprint || "",
      ops_summary: opsSummary,
      status: "exported",
      applied_at: null,
      applied_by_pc: null,
    });
    for (const row of ops) {
      await db.update("pending_ops", { id: row.id }, { exported_file_id: fileId });
    }
    await db.upsert("sync_state", {
      id: 1,
      last_office_fingerprint: sync.last_office_fingerprint,
      last_office_import_at: sync.last_office_import_at,
      last_export_file_id: fileId,
    }, "id");
    await logActivity(actor, "update-exported", null, { fileId, opsSummary });
    const body = JSON.stringify(signed, null, 2);
    res.writeHead(200, {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "Content-Disposition": `attachment; filename="${exportFilename(now)}"`,
      "Content-Length": Buffer.byteLength(body),
    });
    res.end(body);
  });

  const exportLog = handler("GET", async ({ res }) => {
    const rows = await db.select("update_files", {
      order: { column: "created_at", ascending: false },
      limit: 100,
    });
    sendJson(res, 200, {
      ok: true,
      files: rows.map((row) => ({
        fileId: row.file_id,
        createdAt: row.created_at,
        createdBy: row.created_by,
        baseFingerprint: row.base_fingerprint || "",
        opsSummary: row.ops_summary || {},
        status: row.status || "exported",
        appliedAt: row.applied_at || null,
        appliedByPc: row.applied_by_pc || null,
      })),
    });
  });

  const activity = handler("GET", async ({ res }) => {
    const rows = await db.select("user_activity", {
      order: { column: "at", ascending: false },
      limit: 200,
    });
    sendJson(res, 200, {
      ok: true,
      activity: rows.map((row) => ({
        actor: row.actor,
        action: row.action,
        targetEmployeeId: row.target_employee_id || null,
        detail: row.detail || {},
        at: row.at,
      })),
    });
  });

  return {
    getState,
    listUsers,
    createUser,
    removeUser,
    renewUser,
    setRole,
    subadminReview,
    getModuleAccess,
    setModuleAccess,
    getModuleGrants,
    setModuleGrants,
    listRecoveryRequests,
    respondRecovery,
    resetPassword,
    importStateDiff,
    importStateConfirm,
    exportUpdate,
    exportLog,
    activity,
    // Website shared masters (1.0.58, api/_masters.cjs). The handler()
    // wrapper enforces Main-Admin auth + body cap; saveMaster receives
    // the already-parsed body. Master sync bridge (1.0.59): sealed
    // export + office import route through the same dispatcher.
    listMasters: handler("GET", async ({ req, res }) => {
      await mastersModule.createMasterHandlers({ db, now: nowFn, logActivity }).listMasters(req, res);
    }),
    saveMaster: (key) => handler("POST", async ({ req, res, actor, body }) => {
      await mastersModule.createMasterHandlers({ db, now: nowFn, logActivity }).saveMaster(key)(req, res, actor, body);
    }, mastersModule.MAX_MASTER_BYTES + 65536),
    exportSealedMaster: (key) => handler("POST", async ({ req, res, actor }) => {
      await mastersModule.createMasterHandlers({
        db, now: nowFn, logActivity, signUpdateFile, signingKeyPem, newFileId,
      }).exportSealedMaster(key)(req, res, actor);
    }),
    importMasterDiff: (key) => handler("POST", async ({ req, res, actor, body }) => {
      await mastersModule.createMasterHandlers({ db, now: nowFn, logActivity }).importMasterDiff(key)(req, res, actor, body);
    }, mastersModule.MAX_MASTER_BYTES + 65536),
    importMasterConfirm: (key) => handler("POST", async ({ req, res, actor, body }) => {
      await mastersModule.createMasterHandlers({ db, now: nowFn, logActivity }).importMasterConfirm(key)(req, res, actor, body);
    }, mastersModule.MAX_MASTER_BYTES + 65536),
  };
}

// Route files call this: lazily builds handlers with the real Supabase
// client so a missing env var fails that route only, never the site.
let cachedHandlers = null;
function route(name) {
  return async (req, res) => {
    try {
      if (!cachedHandlers) cachedHandlers = createAdminHandlers({ db: createSupabaseDb() });
    } catch (error) {
      sendJson(res, 503, { ok: false, message: "The admin panel database is not configured yet." });
      return;
    }
    return cachedHandlers[name](req, res);
  };
}


// ---------------------------------------------------------------------------
// Desktop online sign-in (Batch 5, plan §12). POST /api/desktop-login
// and POST /api/desktop-change-password route through the EXISTING
// api/login.js function (vercel.json rewrites) — never a new api/ file
// (Vercel Hobby 12-function limit).
//
// Who can sign in: panel-created accounts (temp credential first, then
// their own password) and existing office accounts after a one-time
// panel temp-password reset (which writes profiles.temp_credential).
// Existing office accounts with no server credential cannot sign in
// online — hashes are deliberately never synced via the file bridge.
// The Main Admin signs in with the env-var admin credential (the admin
// panel password) using a Main Admin ID or the admin email; the
// desktop share password is never checked server-side.
//
// Unknown ID, inactive account, no server credential, and wrong
// password are indistinguishable (same 401 body, and a dummy PBKDF2
// run keeps the timing similar). A used/expired temp password is only
// named when the entered password actually matches that temp hash.
// No hash ever leaves the server. Expired validity still signs in
// (file work is gated on the desktop, mirroring office behaviour).
// ---------------------------------------------------------------------------
const DESKTOP_LOGIN_FAIL = { ok: false, message: "Incorrect username or password." };

function normalizeTempCredential(temp) {
  if (!temp || typeof temp !== "object" || !temp.salt || !temp.hash) return null;
  return {
    salt: temp.salt,
    hash: temp.hash,
    expiresAt: typeof temp.expiresAt === "string" ? temp.expiresAt : "",
    createdAt: typeof temp.createdAt === "string" ? temp.createdAt : "",
    createdBy: typeof temp.createdBy === "string" ? temp.createdBy : "",
    used: temp.used === true,
    usedAt: typeof temp.usedAt === "string" ? temp.usedAt : "",
  };
}

function createDesktopLoginHandlers(deps = {}) {
  const db = deps.db;
  const nowFn = deps.now || (() => new Date());
  const ipLimiter = deps.ipLimiter || createLoginLimiter({ maxFailures: 10, windowMs: 15 * 60 * 1000 });
  const accountLimiter = deps.accountLimiter || createLoginLimiter({ maxFailures: 10, windowMs: 15 * 60 * 1000 });

  async function logActivity(actor, action, targetEmployeeId, detail) {
    try {
      await db.insert("user_activity", {
        actor, action, target_employee_id: targetEmployeeId || null,
        detail: detail || {}, at: nowFn().toISOString(),
      });
    } catch (error) {
      console.log("ZBOM desktop-login activity log failed: " + error.message);
    }
  }

  function validityView(profile) {
    const validUntil = (profile && profile.valid_until) || "";
    const expiresMs = Date.parse(String(validUntil || ""));
    const expired = Number.isFinite(expiresMs) && nowFn().getTime() >= expiresMs;
    return { validUntil: validUntil || "", expired };
  }

  const desktopLogin = async (req, res) => {
    if (req.method !== "POST") {
      res.writeHead(405, { Allow: "POST" });
      res.end("Method Not Allowed");
      return;
    }
    const ip = clientIp(req);
    const body = await readJsonBody(req, 8192);
    if (!body) {
      ipLimiter.recordFailure(ip);
      sendJson(res, 401, DESKTOP_LOGIN_FAIL);
      return;
    }
    const employeeId = normalizeId(body.employeeId || body.username);
    const password = String(body.password || "");
    if (ipLimiter.isBlocked(ip) || (employeeId && accountLimiter.isBlocked(employeeId))) {
      sendJson(res, 429, { ok: false, message: "Too many sign-in attempts. Please wait 15 minutes and try again." });
      return;
    }
    const fail = (payload = DESKTOP_LOGIN_FAIL) => {
      ipLimiter.recordFailure(ip);
      if (employeeId) accountLimiter.recordFailure(employeeId);
      sendJson(res, 401, payload);
    };
    if (!employeeId || !password) { fail(); return; }

    const config = auth.loadAdminConfig();
    if (!config.secret) { fail(); return; }

    // Main Admin: env-var admin credential, entered with a Main Admin
    // ID or the admin email. The desktop share password is not known
    // to the server and is never checked here.
    if (isMainAdminId(employeeId) || employeeId === config.username) {
      if (!config.credential || !auth.verifyPassword(password, config.credential)) { fail(); return; }
      const token = auth.issueDesktopToken("31001625", config.secret);
      if (!token) { fail(); return; }
      ipLimiter.recordSuccess(ip);
      accountLimiter.recordSuccess(employeeId);
      sendJson(res, 200, {
        ok: true,
        token,
        mustChangePassword: false,
        profile: {
          employeeId: "31001625",
          fullName: "Zakaria Alam Mithu",
          mobile: "", telephone: "", designation: "CTM",
          department: "", company: "",
          role: "main_admin", active: true, validUntil: "",
          requestStatus: "none", subAdminRequested: false,
          requestedDepartment: "", passwordSet: true,
        },
        validity: { validUntil: "", expired: false },
      });
      return;
    }

    let profile = null;
    try {
      const rows = await db.select("profiles", { eq: { employee_id: employeeId }, limit: 1 });
      profile = rows[0] || null;
    } catch (error) {
      console.log("ZBOM desktop-login lookup failed: " + error.message);
      sendJson(res, 503, { ok: false, message: "Online sign-in is not available right now. Please try again." });
      return;
    }
    if (!profile || profile.active === false
      || (!profile.password_credential && !profile.temp_credential)) {
      // Dummy hash so unknown / no-credential IDs cost the same PBKDF2
      // work as a wrong password.
      hashPassword(password, "00000000000000000000000000000000");
      fail();
      return;
    }

    let mustChangePassword = false;
    if (profile.password_credential && auth.verifyPassword(password, profile.password_credential)) {
      mustChangePassword = false;
    } else {
      const temp = normalizeTempCredential(profile.temp_credential);
      if (!temp || !auth.verifyPassword(password, temp)) { fail(); return; }
      if (temp.used) {
        fail({ ok: false, message: "This temporary password has already been used. Please ask the Main Admin for a new one." });
        return;
      }
      if (temp.expiresAt && Date.parse(temp.expiresAt) <= nowFn().getTime()) {
        fail({ ok: false, message: "This temporary password has expired. Please ask the Main Admin for a new one." });
        return;
      }
      // Use-once: mark it used on the server before issuing the token.
      const usedTemp = { ...temp, used: true, usedAt: nowFn().toISOString() };
      try {
        await db.update("profiles", { employee_id: employeeId }, {
          temp_credential: usedTemp,
          updated_at: nowFn().toISOString(),
          updated_by: employeeId,
        });
      } catch (error) {
        console.log("ZBOM desktop-login temp mark-used failed: " + error.message);
        sendJson(res, 503, { ok: false, message: "Online sign-in is not available right now. Please try again." });
        return;
      }
      mustChangePassword = true;
    }

    const token = auth.issueDesktopToken(employeeId, config.secret, { mustChangePassword });
    if (!token) { fail(); return; }
    ipLimiter.recordSuccess(ip);
    accountLimiter.recordSuccess(employeeId);
    await logActivity(employeeId, "desktop-online-login", employeeId, { mustChangePassword });
    sendJson(res, 200, {
      ok: true,
      token,
      mustChangePassword,
      profile: publicProfile(profile),
      validity: validityView(profile),
    });
  };

  const desktopChangePassword = async (req, res) => {
    if (req.method !== "POST") {
      res.writeHead(405, { Allow: "POST" });
      res.end("Method Not Allowed");
      return;
    }
    const header = String((req.headers && req.headers.authorization) || "");
    const token = header.startsWith("Bearer ") ? header.slice(7) : "";
    const config = auth.loadAdminConfig();
    const payload = token && config.secret ? auth.verifyDesktopToken(token, config.secret) : null;
    if (!payload) {
      sendJson(res, 401, { ok: false, message: "Sign in before changing your password." });
      return;
    }
    const body = await readJsonBody(req, 8192);
    const newPassword = String((body && body.newPassword) || "");
    if (newPassword.length < 6) {
      sendJson(res, 400, { ok: false, message: "New password must contain at least 6 characters." });
      return;
    }
    const employeeId = normalizeId(payload.u);
    if (isMainAdminId(employeeId)) {
      sendJson(res, 400, {
        ok: false,
        message: "The Main Admin online password is the admin panel password and cannot be changed in the app.",
      });
      return;
    }
    let profile = null;
    try {
      const rows = await db.select("profiles", { eq: { employee_id: employeeId }, limit: 1 });
      profile = rows[0] || null;
    } catch (error) {
      console.log("ZBOM desktop-change-password lookup failed: " + error.message);
      sendJson(res, 503, { ok: false, message: "Online sign-in is not available right now. Please try again." });
      return;
    }
    if (!profile || profile.active === false) {
      sendJson(res, 401, { ok: false, message: "Sign in before changing your password." });
      return;
    }
    if (!payload.mustChangePassword) {
      const currentPassword = String((body && body.currentPassword) || "");
      if (!profile.password_credential || !auth.verifyPassword(currentPassword, profile.password_credential)) {
        sendJson(res, 401, { ok: false, message: "Current password is incorrect." });
        return;
      }
    }
    const credential = hashPassword(newPassword);
    const nowIso = nowFn().toISOString();
    try {
      await db.update("profiles", { employee_id: employeeId }, {
        password_credential: credential,
        password_set: true,
        temp_credential: null,
        updated_at: nowIso,
        updated_by: employeeId,
      });
      // Queue the same credential for the office share so the new
      // password also works at the office once the next sealed update
      // file is applied there (set-password op, Batch 5).
      await db.insert("pending_ops", {
        op: { type: "set-password", employeeId, passwordCredential: credential },
        created_at: nowIso,
        created_by: employeeId,
        exported_file_id: null,
      });
    } catch (error) {
      console.log("ZBOM desktop-change-password save failed: " + error.message);
      sendJson(res, 503, { ok: false, message: "The new password could not be saved online. Please try again." });
      return;
    }
    await logActivity(employeeId, "desktop-online-password-changed", employeeId, {});
    sendJson(res, 200, { ok: true, message: "Password updated. Use the new password for online and office sign-in." });
  };

  return { desktopLogin, desktopChangePassword };
}

// Production entry via api/login.js rewrites. A missing database
// config looks like a generic sign-in failure for login (no leak),
// and a plain 503 for the already-authenticated change endpoint.
let cachedDesktopHandlers = null;
async function dispatchDesktopLogin(req, res, routeName) {
  try {
    if (!cachedDesktopHandlers) {
      cachedDesktopHandlers = createDesktopLoginHandlers({ db: createSupabaseDb() });
    }
  } catch (error) {
    if (routeName === "desktop-change-password") {
      sendJson(res, 503, { ok: false, message: "Online sign-in is not available right now. Please try again." });
    } else {
      sendJson(res, 401, DESKTOP_LOGIN_FAIL);
    }
    return;
  }
  if (routeName === "desktop-change-password") {
    return cachedDesktopHandlers.desktopChangePassword(req, res);
  }
  return cachedDesktopHandlers.desktopLogin(req, res);
}

// ---------------------------------------------------------------------------
// Single-function dispatcher (1.0.53). Every /api/admin/* URL the panel
// calls maps to a handler above; api/admin/[...route].js is the only
// admin serverless function. Unknown paths 404; known paths keep the
// handlers' own auth (401), status codes, and response shapes.
// ---------------------------------------------------------------------------
const ADMIN_ROUTE_HANDLERS = {
  "state": "getState",
  "users": "listUsers",
  "users/create": "createUser",
  "users/remove": "removeUser",
  "users/renew": "renewUser",
  "users/role": "setRole",
  "users/reset-password": "resetPassword",
  "import-state/diff": "importStateDiff",
  "import-state/confirm": "importStateConfirm",
  "subadmin-review": "subadminReview",
  "recovery-requests": "listRecoveryRequests",
  "recovery-requests/respond": "respondRecovery",
  "export": "exportUpdate",
  "export-log": "exportLog",
  "activity": "activity",
};

function adminRouteKey(req) {
  let pathname = "";
  let rewritten = "";
  try {
    const url = new URL(req.url || "/", "http://localhost");
    pathname = url.pathname;
    // vercel.json rewrites /api/admin/<path> to the single function
    // as /api/admin?__route=<path> (1.0.56; the catch-all file only
    // matched one segment on Vercel plain-function routing).
    rewritten = url.searchParams.get("__route") || "";
  } catch (error) {
    pathname = String(req.url || "").split("?")[0];
  }
  try { pathname = decodeURIComponent(pathname); } catch (error) { /* keep raw */ }
  pathname = pathname.replace(/\/+$/, "");
  const prefix = "/api/admin/";
  if (pathname.startsWith(prefix)) return pathname.slice(prefix.length);
  if (rewritten) return rewritten.replace(/^\/+|\/+$/g, "");
  const segments = req.query && req.query.route;
  if (Array.isArray(segments)) return segments.join("/");
  if (typeof segments === "string") return segments;
  return "";
}

function resolveAdminHandler(handlers, key, method) {
  if (key === "masters") return handlers.listMasters;
  if (key.startsWith("masters/")) {
    const rest = key.slice("masters/".length);
    const [masterKey, action] = rest.split("/");
    if (!mastersModule.MASTER_DEFS[masterKey]) return null;
    if (!action) return handlers.saveMaster(masterKey);
    if (action === "export-sealed") return handlers.exportSealedMaster(masterKey);
    if (action === "import-diff") return handlers.importMasterDiff(masterKey);
    if (action === "import-confirm") return handlers.importMasterConfirm(masterKey);
    return null;
  }
  if (key === "module-access") {
    return method === "GET" ? handlers.getModuleAccess : handlers.setModuleAccess;
  }
  if (key === "module-grants") {
    return method === "GET" ? handlers.getModuleGrants : handlers.setModuleGrants;
  }
  const name = ADMIN_ROUTE_HANDLERS[key];
  return name ? handlers[name] : null;
}

function createAdminDispatcher(handlers) {
  return async (req, res) => {
    const handler = resolveAdminHandler(handlers, adminRouteKey(req), req.method);
    if (!handler) {
      sendJson(res, 404, { ok: false, message: "Not found." });
      return;
    }
    return handler(req, res);
  };
}

function hasValidAdminToken(req) {
  const header = String((req.headers && req.headers.authorization) || "");
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  const config = auth.loadAdminConfig();
  return Boolean(token && config.secret && auth.verifyToken(token, config.secret));
}

// Production entry for api/admin/[...route].js. Auth is checked before
// the database is touched so an unauthenticated call always gets 401
// (never 404/503); a valid token with no database config gets 503.
async function dispatchAdmin(req, res) {
  const key = adminRouteKey(req);
  const masterRoute = key.startsWith("masters/")
    ? key.slice("masters/".length).split("/")
    : null;
  const known = key === "module-access" || key === "module-grants" || key === "masters"
    || Boolean(masterRoute && mastersModule.MASTER_DEFS[masterRoute[0]]
      && (!masterRoute[1] || ["export-sealed", "import-diff", "import-confirm"].includes(masterRoute[1]))
      && masterRoute.length <= 2)
    || Object.prototype.hasOwnProperty.call(ADMIN_ROUTE_HANDLERS, key);
  if (!known) {
    sendJson(res, 404, { ok: false, message: "Not found." });
    return;
  }
  if (!hasValidAdminToken(req)) {
    sendJson(res, 401, { ok: false, message: "Main Admin sign-in is required." });
    return;
  }
  try {
    if (!cachedHandlers) cachedHandlers = createAdminHandlers({ db: createSupabaseDb() });
  } catch (error) {
    sendJson(res, 503, { ok: false, message: "The admin panel database is not configured yet." });
    return;
  }
  return resolveAdminHandler(cachedHandlers, key, req.method)(req, res);
}

module.exports = {
  DEPARTMENTS,
  MAIN_ADMIN_USERS,
  VALIDITY_MONTH_OPTIONS,
  MODULE_ACCESS_MODULE_IDS,
  GRANT_MODULE_IDS,
  hashPassword,
  generateTempPasswordValue,
  buildTempCredential,
  addMonthsToDate,
  computeRenewal,
  canonicalJson,
  signUpdateFile,
  verifyUpdateFile,
  newFileId,
  exportFilename,
  createLoginLimiter,
  clientIp,
  createSupabaseDb,
  publicProfile,
  accountRecordFromProfile,
  validateCreateInput,
  validateRuleMap,
  validateReverseState,
  diffReverseState,
  registryFingerprintFromState,
  createAdminHandlers,
  createDesktopLoginHandlers,
  dispatchDesktopLogin,
  createAdminDispatcher,
  dispatchAdmin,
  route,
};
