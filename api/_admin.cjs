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
const companyModule = require("./_company.cjs");
const permissionsModule = require("./_permissions.cjs");
const messageBackup = require("./_message-backup.cjs");
const sessionsModule = require("./_sessions.cjs");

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
  "materials", "codeRequirement", "zkngMaterialUpload",
  "lsmwBomUpload", "routingUploadFormat", "characteristicsUpload",
  "sapAssistant", "summary", "diaWiseSummary", "subcontractStatus", "manpower",
  "machineProfile", "knittingSop", "productionCalculation", "ydStripeCalculator",
  "fleeceCalculation",
];
// Salary grants were removed in 1.0.66: salary is Main-Admin-only
// (desktop) and never online. Legacy manpowerSalary* ids are
// accepted-and-dropped wherever they still appear (stored grants,
// reverse state files, panel saves) — they reveal nothing.
const GRANT_MODULE_IDS = ["materials", "diaWiseSummary"];
const LEGACY_SALARY_GRANT_IDS = new Set([
  "manpowerSalary", "manpowerSalaryOwn", "manpowerSalaryFloorUnit1",
  "manpowerSalaryFloorUnit2", "manpowerSalaryFloorUnit3",
  "manpowerSalaryFloorFlat", "manpowerSalaryDeptKnitting",
  "manpowerSalaryDeptFlat",
]);
function stripLegacySalaryGrants(grants) {
  const clean = {};
  for (const [moduleId, ids] of Object.entries(grants || {})) {
    if (LEGACY_SALARY_GRANT_IDS.has(moduleId)) continue;
    if (GRANT_MODULE_IDS.includes(moduleId)) clean[moduleId] = ids;
  }
  return clean;
}
// Desktop role set (main.cjs ROLES minus guest/main_admin), widened
// 1.0.60 (parity Batch A) from standard/power only. Sub-admin is not a
// role: approval flips standard_user -> power_user + department.
// Desktop apply (desktop-client/user-update.js PANEL_ROLES) accepts the
// same set, so sealed-file ops carrying these roles apply cleanly.
// Supabase needs supabase/zbom-roles-widening.sql before a widened role
// can be SAVED (the profiles check constraint); reads/sign-in already
// handle every role.
// Batch B1 (1.0.67): company_admin manages only their own company.
// free_user is deliberately NOT a panel role — free accounts are
// self-registered (Batch B2), never created by an admin, and never
// shipped to the Square desktop in a sealed file. A Square
// company_admin ships to the desktop as "admin" (the desktop role
// set has no company_admin; see accountRecordFromProfile).
const PANEL_ROLES = ["standard_user", "power_user", "master_user", "department_head", "admin", "company_admin"];
const PANEL_ROLE_LABELS = {
  standard_user: "Standard User", power_user: "Power User",
  master_user: "Master User", department_head: "Department Head", admin: "Admin",
  company_admin: "Company Admin",
};
function panelRoleMessage() {
  return "Role must be one of: " + PANEL_ROLES.map((r) => PANEL_ROLE_LABELS[r]).join(", ") + ".";
}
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

// ---------------------------------------------------------------------------
// Text usernames (1.0.92). An account may carry an optional text
// username (e.g. "zakariaalammithu") beside its Employee ID; sign-in
// accepts Employee ID, username, or email. One username = one user,
// case-insensitive (stored lowercase; partial unique index on
// lower(username) in supabase/zbom-username-password-reset.sql), and
// a username may never collide with another account's Employee ID or
// email, so an identifier always resolves to at most one account.
// Existing numeric Employee IDs are unchanged.
// ---------------------------------------------------------------------------
const RESERVED_USERNAMES = new Set([
  "admin", "main_admin", "guest", "zakaria", "zakaria-sflfu",
  "31001625", "support", "zbom", "system", "root", "superadmin",
]);
const USERNAME_PATTERN = /^[a-z0-9][a-z0-9._-]{2,31}$/;
function validateUsername(value) {
  const username = normalizeId(value);
  if (!username) return { ok: true, username: "" };
  if (!USERNAME_PATTERN.test(username) || /^\d+$/.test(username)
    || RESERVED_USERNAMES.has(username)) {
    return {
      ok: false,
      message: "Username must be 3-32 characters using letters, numbers, dot, underscore or hyphen, must contain a letter, and must not be a reserved name.",
    };
  }
  return { ok: true, username };
}
function profileIdentifiers(row) {
  return [row && row.employee_id, row && row.username, row && row.email]
    .map(normalizeId).filter(Boolean);
}
// Every profile whose Employee ID, username, or email equals the
// identifier. Username/email lookups use direct selects: pre-SQL the
// username column does not exist, and that must mean "no match",
// never an unfiltered select (selectRows strips unknown eq columns).
async function findProfilesByIdentifier(db, identifier) {
  const id = normalizeId(identifier);
  if (!db || !id) return [];
  const found = new Map();
  const add = (rows) => {
    for (const row of rows || []) {
      if (row) found.set(row.id || normalizeId(row.employee_id), row);
    }
  };
  add(await companyModule.selectRows(db, "profiles", { eq: { employee_id: id } }));
  for (const column of ["username", "email"]) {
    try {
      add(await db.select("profiles", { eq: { [column]: id } }));
    } catch (error) {
      if (!companyModule.isMissingSchemaError(error)) throw error;
    }
  }
  return [...found.values()];
}
// Returns a plain-words conflict message when `username` (or a new
// Employee ID) would collide with a DIFFERENT account's identifiers.
async function identifierConflict(db, { username = "", employeeId = "", exceptProfileId = null } = {}) {
  const checks = [];
  if (username) checks.push(["username", username]);
  if (employeeId) checks.push(["employeeId", employeeId]);
  for (const [kind, value] of checks) {
    const rows = await findProfilesByIdentifier(db, value);
    const clash = rows.find((row) => !exceptProfileId
      || String(row.id || "") !== String(exceptProfileId));
    if (clash) {
      return kind === "username"
        ? "That username is already taken. Please choose another username."
        : "An account already exists for this Employee ID.";
    }
  }
  return "";
}

// "Real account" test (1.0.94, mirror of desktop isRealDesktopAccount;
// user rule: say an account exists ONLY when a real account truly
// exists). Real = active AND sign-in-able: a password credential or a
// live (unused, unexpired) temporary password. Inactive rows,
// password-less placeholders (pre-entered Knitting Team people, unfinished
// imports), expired/used temp credentials are NOT accounts yet —
// creation completes/reactivates/converts them instead of falsely
// saying "already exists". A Knitting Team person record is never an
// account and is never consulted here.
function isRealProfile(row, nowMs = Date.now()) {
  if (!row || row.active === false) return false;
  const cred = row.password_credential;
  if (cred && cred.salt && cred.hash) return true;
  const temp = row.temp_credential;
  if (temp && temp.salt && temp.hash && temp.used !== true) {
    return !temp.expiresAt || Date.parse(temp.expiresAt) > nowMs;
  }
  return false;
}
function isArchivedProfile(row) {
  return /#archived-/.test(String((row && row.employee_id) || ""));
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
//   select(table, {eq, isNull, in:{column,values}, columns,
//                  order:{column,ascending}, limit, offset})
//                  (in/columns added 1.0.61 for online Messages:
//                  batch read-state lookup + attachment metadata
//                  without pulling base64 file data)
//   insert(table, row)            -> inserted row
//   update(table, eq, patch)      -> updated rows
//   upsert(table, row, onConflict)-> row
//   remove(table, eq)             -> removed rows
// ---------------------------------------------------------------------------
// Env values pasted into a dashboard often pick up surrounding
// whitespace or quotes; strip both (1.0.62 hardening).
function normalizeEnvValue(value) {
  // Strip ALL whitespace + invisible chars (zero-width, BOM): a pasted
  // URL/key never legitimately contains them, and one invisible char
  // in the host makes fetch throw a network error (1.0.90 hardening).
  let out = String(value || "").replace(/[\s\u200B-\u200D\uFEFF]+/g, "");
  for (let i = 0; i < 2; i += 1) {
    if (out.length >= 2
      && ((out.startsWith('"') && out.endsWith('"'))
        || (out.startsWith("'") && out.endsWith("'")))) {
      out = out.slice(1, -1).trim();
    } else break;
  }
  return out;
}

// Safe diagnostic for 503 bodies (1.0.62, extended 1.0.90): upstream
// HTTP status, sanitized upstream error code, the configured
// hostname ONLY (no scheme/path), and the service key's presence +
// format class + length bucket. Never the key itself, full URL,
// upstream message/hint, or payload. Lets the owner verify from the
// response alone that Vercel's SUPABASE_URL host is the intended
// project and the key is the secret (not publishable) one.
function supabaseEnvDiag(env = process.env) {
  const url = normalizeEnvValue(env.SUPABASE_URL)
    .replace(/\/+$/, "").replace(/\/rest\/v1$/i, "").replace(/\/+$/, "");
  let host = null;
  try { host = new URL(url).hostname.toLowerCase(); } catch (e) { host = null; }
  if (!host || !/^[a-z0-9.-]{1,80}$/.test(host)) host = null;
  const key = normalizeEnvValue(env.SUPABASE_SERVICE_ROLE_KEY)
    || normalizeEnvValue(env.SUPABASE_SECRET_KEY);
  let format = "missing";
  if (key.startsWith("sb_secret_")) format = "sb_secret";
  else if (key.startsWith("sb_publishable_")) format = "sb_publishable";
  else if (key.startsWith("sb_")) format = "sb_other";
  else if (/^eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(key)) format = "jwt";
  else if (key) format = "other";
  const len = key.length;
  const bucket = len === 0 ? "0" : len <= 20 ? "1-20" : len <= 50 ? "21-50"
    : len <= 100 ? "51-100" : len <= 200 ? "101-200" : "201+";
  return {
    upstreamHost: host,
    serviceKeyPresent: Boolean(key),
    serviceKeyFormat: format,
    serviceKeyLengthBucket: bucket,
  };
}

function supabaseDiag(error) {
  const status = error && Number.isInteger(error.upstreamStatus)
    ? error.upstreamStatus : null;
  const raw = error && error.upstreamCode != null
    ? String(error.upstreamCode) : "";
  // Prefer the diag captured when the error was thrown (the env the
  // client actually used); fall back to current env for errors that
  // carry none (e.g. not-configured paths).
  const envDiag = error && "upstreamHost" in error ? {
    upstreamHost: /^[a-z0-9.-]{1,80}$/.test(String(error.upstreamHost || ""))
      ? String(error.upstreamHost) : null,
    serviceKeyPresent: Boolean(error.serviceKeyPresent),
    serviceKeyFormat: ["sb_secret", "sb_publishable", "sb_other", "jwt", "other", "missing"]
      .includes(error.serviceKeyFormat) ? error.serviceKeyFormat : "missing",
    serviceKeyLengthBucket: ["0", "1-20", "21-50", "51-100", "101-200", "201+"]
      .includes(error.serviceKeyLengthBucket) ? error.serviceKeyLengthBucket : "0",
  } : supabaseEnvDiag();
  return {
    upstreamStatus: status,
    upstreamCode: /^[A-Za-z0-9_]{3,12}$/.test(raw) ? raw : null,
    ...envDiag,
  };
}

function createSupabaseDb(env = process.env, fetchImpl = fetch) {
  // Accept a pasted REST endpoint (…/rest/v1) or trailing slashes;
  // the client appends /rest/v1/<table> itself.
  const url = normalizeEnvValue(env.SUPABASE_URL)
    .replace(/\/+$/, "")
    .replace(/\/rest\/v1$/i, "")
    .replace(/\/+$/, "");
  const key = normalizeEnvValue(env.SUPABASE_SERVICE_ROLE_KEY)
    || normalizeEnvValue(env.SUPABASE_SECRET_KEY);
  // https everywhere; plain http only for a localhost mock (tests).
  if (!(/^(https:\/\/[^\/\s]+|http:\/\/(127\.0\.0\.1|localhost)(:\d+)?)$/.test(url)) || !key) {
    const error = new Error("Supabase is not configured (SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY).");
    error.code = "not-configured";
    error.upstreamStatus = 0;
    error.upstreamCode = null;
    Object.assign(error, supabaseEnvDiag(env));
    throw error;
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
    let res;
    let text;
    try {
      res = await fetchImpl(url + "/rest/v1/" + path, {
        method,
        headers: { ...headers, ...(extraHeaders || {}) },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      text = await res.text();
    } catch (cause) {
      // Network failure: no URL, no cause -- safe diagnostic only.
      const error = new Error(`Supabase ${method} ${path.split("?")[0]} failed (network).`);
      error.upstreamStatus = 0;
      error.upstreamCode = "network";
      Object.assign(error, supabaseEnvDiag(env));
      throw error;
    }
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch (error) { data = null; }
    if (!res.ok) {
      const detail = data && (data.message || data.hint || data.code) ? String(data.message || data.hint || data.code) : text.slice(0, 200);
      const error = new Error(`Supabase ${method} ${path.split("?")[0]} failed (${res.status}): ${detail}`);
      error.upstreamStatus = res.status;
      const rawCode = data && data.code != null ? String(data.code) : "";
      error.upstreamCode = /^[A-Za-z0-9_]{3,12}$/.test(rawCode) ? rawCode : null;
      Object.assign(error, supabaseEnvDiag(env));
      throw error;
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
      const parts = ["select=" + (opts.columns || "*"), ...eqQuery(opts.eq, opts.isNull)];
      if (opts.in && opts.in.column && Array.isArray(opts.in.values)) {
        const values = opts.in.values.map((v) => '"' + String(v).replace(/"/g, "") + '"');
        parts.push(`${opts.in.column}=in.(${values.join(",")})`);
      }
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
    async update(table, eq, patch, opts) {
      const rows = await request("PATCH", `${table}?${eqQuery(eq, opts && opts.isNull).join("&")}`, patch);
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
    async remove(table, eq, opts) {
      const rows = await request("DELETE", `${table}?${eqQuery(eq, opts && opts.isNull).join("&")}`);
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
    username: row.username || "",
    fullName: row.full_name || "",
    mobile: row.mobile || "",
    telephone: row.telephone || "",
    designation: row.designation || "",
    department: row.department || "",
    company: row.company || "",
    companyId: row.company_id || null,
    email: row.email || "",
    phone: row.phone || "",
    country: row.country || "",
    companyName: row.company_name || "",
    lastActiveAt: row.last_active_at || "",
    role: row.role || "standard_user",
    active: row.active !== false,
    validUntil: row.valid_until || "",
    requestStatus: row.request_status || "none",
    subAdminRequested: row.sub_admin_requested === true,
    requestedDepartment: row.requested_department || "",
    passwordSet: row.password_set === true,
    // 1.0.97: Admin Panel sync visibility. A profile with a hashed
    // credential can sign in on any computer ("Synced"); without one
    // it is a placeholder/LAN-only record ("Not synced yet").
    syncStatus: row.password_set === true || row.password_credential ? "synced" : "not-synced",
    syncLabel: row.password_set === true || row.password_credential
      ? "Synced — can sign in on any computer"
      : "Not synced yet — no online password", 
    deviceLimit: sessionsModule.deviceLimitFor(row),
    createdAt: row.created_at || "",
    updatedAt: row.updated_at || "",
    updatedBy: row.updated_by || "",
  };
}

// Desktop account-record shape for upsert-account ops (registerUserAccount).
function accountRecordFromProfile(row, extra = {}) {
  return {
    windowsUsername: row.employee_id,
    username: row.username || "",
    email: row.email || "",
    fullName: row.full_name || "",
    employeeId: row.employee_id,
    mobile: row.mobile || "",
    telephone: row.telephone || "",
    designation: row.designation || "",
    department: row.department || "",
    company: row.company || "",
    // Sealed-file role mapping (B1): the Square desktop knows no
    // company_admin/free_user role, so a Square Company Admin ships
    // as "admin". Non-Square/free accounts never enter pending ops.
    role: row.role === "company_admin" ? "admin"
      : row.role === "free_user" ? "standard_user"
      : (row.role || "standard_user"),
    active: row.active !== false,
    validUntil: row.valid_until || "",
    requestStatus: row.request_status || "none",
    subAdminRequested: row.sub_admin_requested === true,
    requestedDepartment: row.requested_department || "",
    deviceLimit: sessionsModule.deviceLimitFor(row),
    createdAt: row.created_at || "",
    updatedAt: row.updated_at || "",
    updatedBy: row.updated_by || "",
    ...extra,
  };
}

function validateCreateInput(body, scope) {
  const input = {
    fullName: String(body.fullName || "").trim(),
    employeeId: normalizeId(body.employeeId),
    username: normalizeId(body.username),
    mobile: String(body.mobile || "").trim(),
    telephone: String(body.telephone || "").trim(),
    designation: String(body.designation || "").trim(),
    department: String(body.department || "").trim(),
    company: String(body.company || "").trim(),
    role: String(body.role || "standard_user").trim(),
  };
  // Square Fashions keeps the fixed department list. Another
  // company names its own departments (its departments master is
  // per-company); the company label defaults to the company name.
  const isSquare = !scope || scope.isSquare;
  if (!isSquare && !input.company) input.company = scope.name || "";
  if (!input.fullName || !input.employeeId || !input.mobile || !input.designation
    || !input.company || !input.department
    || (isSquare && !DEPARTMENTS.includes(input.department))) {
    return { ok: false, message: "Complete all required fields and select a valid department." };
  }
  if (!PANEL_ROLES.includes(input.role)) {
    return { ok: false, message: panelRoleMessage() };
  }
  const usernameCheck = validateUsername(input.username);
  if (!usernameCheck.ok) return { ok: false, message: usernameCheck.message };
  input.username = usernameCheck.username;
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
  "windowsUsername", "username", "email", "fullName", "employeeId", "mobile", "telephone",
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
  // Batch B1: the office desktop is Square Fashions only. A state
  // file naming another company is refused; a legacy file with no
  // company identity is accepted during the transition (the import
  // is audit-logged as legacy by the caller).
  if (raw.company && typeof raw.company === "object"
    && raw.company.slug && !companyModule.isSquareSlug(raw.company.slug)) {
    return bad("This user state file belongs to another company and cannot be imported into Square Fashions. Nothing was imported.");
  }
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
    if (!GRANT_MODULE_IDS.includes(moduleId) && !LEGACY_SALARY_GRANT_IDS.has(moduleId)) return bad(`Module grants contains unknown module: ${moduleId}`);
    if (!Array.isArray(ids)) return bad("Module grants has an invalid entry.");
    const cleanIds = [...new Set(ids.map(normalizeId).filter(Boolean))].sort();
    if (cleanIds.length) grants[moduleId] = cleanIds;
  }
  // Batch D: optional explicit permissions from the office
  // permissions.json. Absent in older state files (accepted).
  let permissions = { users: {}, departments: {}, companySettings: {} };
  if (raw.permissions !== undefined) {
    if (!isPlainObject(raw.permissions)) return bad("The state file has invalid permissions.");
    const cleanRows = (rows) => {
      if (!Array.isArray(rows)) return null;
      const out = [];
      for (const row of rows) {
        if (!isPlainObject(row)) return null;
        const validated = permissionsModule.validateMatrixInput({
          [String(row.module_id || "")]: { [String(row.action || "")]: row.effect },
        });
        if (!validated.ok || validated.rows.length !== 1) return null;
        out.push(validated.rows[0]);
      }
      return out;
    };
    for (const [id, rows] of Object.entries(raw.permissions.users || {})) {
      const clean = cleanRows(rows);
      if (!clean) return bad("The state file has invalid user permissions.");
      if (clean.length) permissions.users[normalizeId(id)] = clean;
    }
    for (const [name, rows] of Object.entries(raw.permissions.departments || {})) {
      const clean = cleanRows(rows);
      if (!clean) return bad("The state file has invalid department permissions.");
      if (clean.length) permissions.departments[String(name)] = clean;
    }
    for (const [moduleId, enabled] of Object.entries(raw.permissions.companySettings || {})) {
      if (!permissionsModule.MODULE_BY_ID[moduleId]) {
        return bad("The state file has an unknown company module setting: " + moduleId);
      }
      permissions.companySettings[moduleId] = enabled !== false;
    }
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
    company: (raw.company && typeof raw.company === "object")
      ? {
        id: raw.company.id || null,
        name: String(raw.company.name || ""),
        slug: String(raw.company.slug || ""),
      }
      : null,
    exportedAt: new Date(raw.exportedAt).toISOString(),
    exportedBy: String(raw.exportedBy || ""),
    registryFingerprint: String(raw.registryFingerprint).toLowerCase(),
    departments: raw.departments.slice(),
    accounts,
    moduleAccess: { userDenies: userDenies.value, departmentDenies: departmentDenies.value },
    moduleGrants: { grants },
    permissions,
    recoveryRequests,
    appliedLog,
  };
  if (registryFingerprintFromState(state) !== state.registryFingerprint) {
    return bad("The state file does not match its fingerprint — it may be edited or incomplete. Nothing was imported.");
  }
  // Fingerprint verified over the file as exported; only now drop
  // legacy salary grants so they can never be stored or re-exported.
  state.moduleGrants = { grants: stripLegacySalaryGrants(state.moduleGrants.grants) };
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
  const applicationLimiter = deps.applicationLimiter
    || companyModule.createRateLimiter({ max: 5, windowMs: 60 * 60 * 1000 });

  // Panel actor (Batch B1): the env Main Admin token is the Super
  // Admin (platform + Square Fashions); a web_user token whose
  // profile role is company_admin is that company's admin and sees
  // ONLY their own company. Anyone else gets 401 — the panel never
  // widens a regular user's access.
  async function resolvePanelActor(req) {
    const header = String((req.headers && req.headers.authorization) || "");
    const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
    const config = auth.loadAdminConfig();
    if (!token || !config.secret) return null;
    const adminPayload = auth.verifyTokenPayload(token, config.secret);
    const adminUsername = adminPayload && !mainAdminTokenInvalid(adminPayload, config)
      ? adminPayload.u : null;
    if (adminUsername && adminUsername.toLowerCase() === config.username) {
      const square = db ? await companyModule.loadSquareCompany(db) : null;
      return {
        kind: "super_admin",
        actor: config.username,
        employeeId: "31001625",
        profile: null,
        scope: companyModule.squareScope(square),
      };
    }
    const payload = auth.verifyWebToken(token, config.secret);
    if (!payload || payload.mustChangePassword || !db) return null;
    const employeeId = normalizeId(payload.u);
    const rows = await companyModule.selectRows(db, "profiles", {
      eq: { employee_id: employeeId },
    });
    const profile = companyModule.pickProfileCandidate(rows, payload.cid);
    if (!profile || profile.active === false || profile.role !== "company_admin") return null;
    if (rememberedSessionInvalid(payload, profile, nowFn)) return null;
    // Single-device enforcement (1.0.96): a revoked session (signed
    // in elsewhere / admin force-logout) no longer enters the panel.
    const sessionCheck = await sessionsModule.checkSession(db, payload, nowFn());
    if (!sessionCheck.ok) return null;
    const scope = await companyModule.scopeForProfile(db, profile);
    return {
      kind: "company_admin",
      actor: employeeId,
      employeeId,
      profile,
      scope,
    };
  }

  // Which company's private data may this request touch?
  //   * Company Admin: always their own company; naming another
  //     company is a 404 (indistinguishable from missing).
  //   * Super Admin: Square Fashions by default; another company
  //     only with an approved, unexpired support-access grant —
  //     otherwise the same 404. Support use is audit-logged.
  // Returns { scope, supportAccess } or { error: {status, payload} }.
  async function resolvePanelScope(panelActor, req, body) {
    const notFound = {
      error: { status: 404, payload: { ok: false, message: "Not found." } },
    };
    let requestedId = "";
    let requestedSlug = "";
    try {
      const url = new URL((req && req.url) || "/", "http://localhost");
      requestedId = String(url.searchParams.get("companyId") || "").trim();
      requestedSlug = normalizeId(url.searchParams.get("companySlug"));
    } catch (error) { /* body-only request */ }
    if (body && typeof body === "object") {
      if (!requestedId && body.companyId) requestedId = String(body.companyId).trim();
      if (!requestedSlug && body.companySlug) requestedSlug = normalizeId(body.companySlug);
    }
    if (panelActor.kind === "company_admin") {
      if ((requestedId && String(requestedId) !== String(panelActor.scope.companyId || ""))
        || (requestedSlug && requestedSlug !== normalizeId(panelActor.scope.slug))) {
        return notFound;
      }
      if (panelActor.scope.closed) {
        return {
          error: {
            status: 403,
            payload: { ok: false, code: "company-closed", message: "This company workspace is closed. Please contact the Super Admin." },
          },
        };
      }
      return { scope: panelActor.scope, supportAccess: false };
    }
    // Super Admin.
    if (!requestedId && !requestedSlug) {
      return { scope: panelActor.scope, supportAccess: false };
    }
    const row = await companyModule.loadCompany(db, {
      id: requestedId || undefined,
      slug: requestedSlug || undefined,
    });
    if (!row) return notFound;
    const scope = companyModule.scopeFromCompanyRow(row);
    if (scope.isSquare) return { scope, supportAccess: false };
    const allowed = await companyModule.hasActiveSupportGrant(db, scope.companyId, nowFn());
    if (!allowed) return notFound;
    await companyModule.audit(db, {
      companyId: scope.companyId,
      actor: panelActor.actor,
      action: "support-access-used",
      detail: { companySlug: scope.slug },
    });
    return { scope, supportAccess: true };
  }

  async function logActivity(actor, action, targetEmployeeId, detail, scope) {
    try {
      await companyModule.insertRow(db, "user_activity", {
        actor,
        action,
        target_employee_id: targetEmployeeId || null,
        detail: detail || {},
        company_id: scope ? scope.companyId : null,
        at: nowFn().toISOString(),
      });
      const old = await db.select("user_activity", {
        order: { column: "at", ascending: false },
        limit: 500,
        offset: ACTIVITY_KEEP,
      });
      for (const row of old) {
        // Prune only this scope's rows (legacy rows are Square's).
        if (!scope || companyModule.rowMatchesScope(row, scope)) {
          await db.remove("user_activity", { id: row.id });
        }
      }
    } catch (error) {
      // Activity logging must never break the action itself.
      console.log("ZBOM admin activity log failed: " + error.message);
    }
  }

  // Pending ops ship to the Square Fashions office desktop in the
  // sealed update file. Another company's changes must NEVER enter
  // that file, so ops are queued for the Square scope only.
  async function appendOp(op, actor, scope) {
    if (scope && !scope.isSquare) return false;
    await companyModule.insertRow(db, "pending_ops", {
      op,
      created_at: nowFn().toISOString(),
      created_by: actor,
      exported_file_id: null,
      company_id: scope ? scope.companyId : null,
    });
    return true;
  }

  // Profile lookup inside one company scope. The same Employee ID
  // may exist in another company; that row is invisible here (the
  // caller answers the same 404 as for a missing account).
  async function getProfile(employeeId, scope) {
    const rows = await companyModule.selectRows(db, "profiles", {
      eq: { employee_id: normalizeId(employeeId) },
    });
    const list = rows || [];
    if (!scope) return companyModule.pickProfileCandidate(list, null);
    return list.find((row) => companyModule.rowMatchesScope(row, scope)) || null;
  }

  function profileEq(profile) {
    return profile && profile.id
      ? { id: profile.id }
      : { employee_id: normalizeId(profile && profile.employee_id) };
  }

  // Whole-set stores (module_access / module_grants / sync_state):
  // one row per company; the legacy Square row is id=1 with no
  // company_id until the migration backfills it.
  async function getSingleRowScoped(table, scope, defaults) {
    const rows = await companyModule.selectRows(db, table, {});
    const row = (rows || []).find((r) => companyModule.rowMatchesScope(r, scope));
    return row || { ...defaults, company_id: scope ? scope.companyId : null };
  }

  async function saveSingleRowScoped(table, scope, fields) {
    const rows = await companyModule.selectRows(db, table, {});
    const existing = (rows || []).find((r) => companyModule.rowMatchesScope(r, scope));
    const row = { ...fields, company_id: scope ? scope.companyId : null };
    if (existing) {
      const eq = existing.company_id
        ? { company_id: existing.company_id }
        : { id: existing.id };
      const updated = await companyModule.updateRows(db, table, eq, row);
      return (updated && updated[0]) || { ...existing, ...row };
    }
    return companyModule.insertRow(db, table, {
      id: scope && scope.isSquare ? 1 : null,
      ...row,
    });
  }

  async function getSyncState(scope) {
    return getSingleRowScoped("sync_state", scope || companyModule.squareScope(null), {
      last_office_fingerprint: null, last_office_import_at: null, last_export_file_id: null,
    });
  }

  function syncView(sync) {
    return {
      synced: Boolean(sync.last_office_import_at),
      lastOfficeImportAt: sync.last_office_import_at || null,
      lastOfficeFingerprint: sync.last_office_fingerprint || null,
      lastExportFileId: sync.last_export_file_id || null,
    };
  }

  async function pendingOps(scope) {
    const rows = await db.select("pending_ops", {
      isNull: ["exported_file_id"],
      order: { column: "created_at", ascending: true },
    });
    const effective = scope || companyModule.squareScope(null);
    return (rows || []).filter((row) => companyModule.rowMatchesScope(row, effective));
  }

  // Wrap a handler: panel auth first, JSON body for POST, uniform
  // errors. opts.superOnly restricts to the Super Admin;
  // opts.public skips auth (company application submit only, which
  // does its own rate limiting); opts.scope === false skips company
  // scope resolution (platform routes: companies/applications/
  // support/audit, which scope themselves).
  function handler(method, fn, cap = MAX_BODY_BYTES, opts = {}) {
    if (typeof cap === "object") { opts = cap; cap = MAX_BODY_BYTES; }
    return async (req, res) => {
      if (req.method !== method) {
        res.writeHead(405, { Allow: method });
        res.end("Method Not Allowed");
        return;
      }
      let body = {};
      if (method === "POST") {
        body = await readJsonBody(req, cap);
        if (body === null) {
          sendJson(res, 400, { ok: false, message: "Invalid request body." });
          return;
        }
      }
      try {
        if (opts.public) {
          await fn({ req, res, actor: "", panelActor: null, scope: null, body });
          return;
        }
        const panelActor = await resolvePanelActor(req);
        if (!panelActor) {
          sendJson(res, 401, { ok: false, message: "Main Admin sign-in is required." });
          return;
        }
        if (opts.superOnly && panelActor.kind !== "super_admin") {
          sendJson(res, 403, { ok: false, message: "Only the Super Admin can do this." });
          return;
        }
        let scope = panelActor.scope;
        let supportAccess = false;
        if (opts.scope !== false) {
          const resolved = await resolvePanelScope(panelActor, req, body);
          if (resolved.error) {
            sendJson(res, resolved.error.status, resolved.error.payload);
            return;
          }
          scope = resolved.scope;
          supportAccess = resolved.supportAccess;
        } else if (panelActor.kind === "company_admin" && panelActor.scope.closed
          && !opts.allowClosedCompany) {
          sendJson(res, 403, {
            ok: false, code: "company-closed",
            message: "This company workspace is closed. Please contact the Super Admin.",
          });
          return;
        }
        await fn({
          req, res, actor: panelActor.actor, panelActor, scope, supportAccess, body,
        });
      } catch (error) {
        console.log("ZBOM admin route failed: " + error.message);
        sendJson(res, 500, { ok: false, message: "The admin panel could not complete that. Please try again." });
      }
    };
  }

  const getState = handler("GET", async ({ res, panelActor, scope }) => {
    const [sync, ops] = await Promise.all([getSyncState(scope), pendingOps(scope)]);
    sendJson(res, 200, {
      ok: true,
      // Batch B1: who is acting and for which company, so the panel
      // shows Super Admin platform cards only to the Super Admin and
      // a Company Admin only their own company's management.
      actor: {
        kind: panelActor.kind,
        employeeId: panelActor.employeeId,
        isSuperAdmin: panelActor.kind === "super_admin",
        company: companyModule.companyView(scope),
      },
      sync: syncView(sync),
      pendingOps: ops.map((row) => ({ id: row.id, op: row.op, createdAt: row.created_at, createdBy: row.created_by })),
      departments: DEPARTMENTS,
      moduleAccessModules: MODULE_ACCESS_MODULE_IDS,
      grantModules: GRANT_MODULE_IDS,
      permissionModules: permissionsModule.PERMISSION_MODULES,
      permissionActions: permissionsModule.PERMISSION_ACTIONS,
      panelRoles: PANEL_ROLES,
    });
  });

  const listUsers = handler("GET", async ({ req, res, scope }) => {
    const url = new URL(req.url, "http://localhost");
    const q = normalizeId(url.searchParams.get("q"));
    const department = String(url.searchParams.get("department") || "").trim();
    const validity = String(url.searchParams.get("validity") || "").trim();
    const allRows = await companyModule.selectRows(db, "profiles", { order: { column: "full_name", ascending: true } });
    // Company scope: another company's users (and free users) are
    // never listed here.
    // Free accounts are not company users (User Summary counts
    // them); a free row blocking an ID surfaces via blockingRecords.
    const rows = (allRows || []).filter((row) => row.role !== "free_user"
      && companyModule.rowMatchesScope(row, scope));
    const now = nowFn().getTime();
    const users = rows.map(publicProfile).filter((user) => {
      if (q && !(user.employeeId.includes(q) || (user.username || "").includes(q)
        || (user.email || "").includes(q) || user.fullName.toLowerCase().includes(q))) return false;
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
    // 1.0.92 stuck-record visibility: an old account can block an ID
    // while staying invisible here (free account, legacy record with
    // no company, or another company's row — e.g. an account created
    // in the old desktop software that never reached this panel).
    // For an exact-ID/username/email search, surface those blocking
    // records masked (category only, no personal details) so the
    // Admin can repair them instead of hitting "already exists".
    let blockingRecords = [];
    if (q) {
      blockingRecords = (allRows || [])
        .filter((row) => (row.role === "free_user"
            || !companyModule.rowMatchesScope(row, scope))
          && profileIdentifiers(row).includes(q))
        .map((row) => blockingRecordView(row, scope));
    }
    const sync = await getSyncState(scope);
    sendJson(res, 200, {
      ok: true, users, blockingRecords,
      sync: syncView(sync), company: companyModule.companyView(scope),
    });
  });

  // Masked view of a record that blocks an identifier but is outside
  // this scope. Category only — another company's personal data is
  // never shown. Repair (bring-in/archive) is Super-Admin only and
  // only for free/legacy records, never another company's account.
  function blockingRecordView(row, scope) {
    const category = row.role === "free_user" ? "free"
      : !row.company_id ? "legacy" : "other-company";
    return {
      employeeId: row.employee_id,
      username: row.username || "",
      category,
      categoryLabel: category === "free" ? "Free account"
        : category === "legacy" ? "Legacy record (no company)"
          : "Another company's account",
      active: row.active !== false,
      role: row.role || "standard_user",
      createdAt: row.created_at || "",
      canRepair: category !== "other-company",
    };
  }

  // Repair a stuck/blocking record (1.0.92). "bring-in": a free or
  // legacy record becomes a normal account of this company, keeping
  // its password — the person can sign in at once. "archive": the
  // record is deactivated and its identifiers are released
  // (employee_id suffixed, username/email cleared) so a fresh
  // account can be created; the row itself is NEVER deleted and the
  // original identifiers are kept in the activity log.
  const repairUser = handler("POST", async ({ res, actor, body, scope }) => {
    const identifier = normalizeId(body.employeeId || body.identifier);
    const action = String(body.action || "").trim();
    if (!identifier || !["bring-in", "archive"].includes(action)) {
      sendJson(res, 400, { ok: false, message: "Employee ID and a repair action are required." });
      return;
    }
    if (isMainAdminId(identifier)) {
      sendJson(res, 400, { ok: false, message: "The Main Admin account cannot be repaired." });
      return;
    }
    const rows = await findProfilesByIdentifier(db, identifier);
    const row = rows.find((r) => !companyModule.rowMatchesScope(r, scope)) || rows[0];
    if (!row) {
      sendJson(res, 404, { ok: false, message: "No account record was found for this ID." });
      return;
    }
    const view = blockingRecordView(row, scope);
    if (!view.canRepair && !companyModule.rowMatchesScope(row, scope)) {
      sendJson(res, 403, { ok: false, message: "This record belongs to another company and cannot be changed here." });
      return;
    }
    const now = nowFn();
    if (action === "bring-in") {
      const validMs = Date.parse(String(row.valid_until || ""));
      const patch = {
        company_id: scope.companyId,
        company_name: scope.name || row.company_name || "",
        role: row.role === "free_user" ? "standard_user" : (row.role || "standard_user"),
        active: true,
        valid_until: Number.isFinite(validMs) && validMs > now.getTime()
          ? row.valid_until
          : addMonthsToDate(now, VALIDITY_DEFAULT_MONTHS).toISOString(),
        updated_at: now.toISOString(),
        updated_by: actor,
      };
      const [saved] = await companyModule.updateRows(db, "profiles", profileEq(row), patch);
      const merged = saved || { ...row, ...patch };
      await appendOp({ type: "upsert-account", account: accountRecordFromProfile(merged) }, actor, scope);
      await logActivity(actor, "account-repaired-bring-in", merged.employee_id,
        { category: view.category }, scope);
      sendJson(res, 200, {
        ok: true, user: publicProfile(merged),
        message: "Account repaired and brought into " + (scope.name || "this company")
          + ". The user can now sign in with their existing password, or use Forgot password.",
      });
      return;
    }
    const archivedId = normalizeId(row.employee_id) + "#archived-" + now.getTime().toString(36);
    const patch = {
      employee_id: archivedId,
      username: "",
      email: "",
      active: false,
      updated_at: now.toISOString(),
      updated_by: actor,
    };
    await companyModule.updateRows(db, "profiles", profileEq(row), patch);
    await logActivity(actor, "account-repaired-archive", normalizeId(row.employee_id), {
      category: view.category,
      originalEmployeeId: row.employee_id,
      originalUsername: row.username || "",
      originalEmail: row.email || "",
      archivedEmployeeId: archivedId,
    }, scope);
    sendJson(res, 200, {
      ok: true,
      message: "Blocking record archived (not deleted). The ID/username is now free — create the account again.",
    });
  }, { superOnly: true });

  // Archive-release a non-real blocking record (1.0.94): deactivate
  // and free its identifiers, row NEVER deleted, originals audit-
  // logged — same shape as the 1.0.92 repair archive.
  async function releaseBlockingRecord(row, actor, scope, reason) {
    const now = nowFn();
    const archivedId = normalizeId(row.employee_id) + "#archived-" + now.getTime().toString(36);
    await companyModule.updateRows(db, "profiles", profileEq(row), {
      employee_id: archivedId, username: "", email: "", active: false,
      updated_at: now.toISOString(), updated_by: actor,
    });
    await logActivity(actor, "account-record-archived", normalizeId(row.employee_id), {
      reason, originalEmployeeId: row.employee_id,
      originalUsername: row.username || "", originalEmail: row.email || "",
      archivedEmployeeId: archivedId,
    }, scope);
  }

  const createUser = handler("POST", async ({ res, actor, body, scope, panelActor }) => {
    const validated = validateCreateInput(body, scope);
    if (!validated.ok) {
      sendJson(res, 400, { ok: false, message: validated.message });
      return;
    }
    const input = validated.input;
    if (isMainAdminId(input.employeeId)) {
      sendJson(res, 400, { ok: false, message: "An account already exists for this Employee ID." });
      return;
    }
    // Truthful existence check (1.0.94): block ONLY when a real,
    // sign-in-able account holds this ID (isRealProfile). Inactive
    // records reactivate, password-less placeholders complete, free/
    // legacy records convert into this company, duplicate leftovers
    // archive-release — creation proceeds. Only a real account may
    // produce an "already exists" message, and it says where.
    const isSuper = panelActor && panelActor.kind === "super_admin";
    const matches = (await findProfilesByIdentifier(db, input.employeeId))
      .filter((row) => !isArchivedProfile(row));
    const exactRows = matches.filter(
      (row) => normalizeId(row.employee_id) === input.employeeId);
    const identifierRows = matches.filter(
      (row) => normalizeId(row.employee_id) !== input.employeeId);
    const inScope = (row) => companyModule.rowMatchesScope(row, scope);
    const categoryOf = (row) => row.role === "free_user" ? "free"
      : inScope(row) ? "company"
      : !row.company_id ? "legacy" : "other-company";
    const realExact = exactRows.find((row) => isRealProfile(row));
    if (realExact && categoryOf(realExact) === "company") {
      sendJson(res, 400, {
        ok: false,
        message: "An account already exists for this Employee ID in this company. The user can sign in, or use Forgot password / Reset password if they cannot.",
      });
      return;
    }
    if (realExact && categoryOf(realExact) === "other-company") {
      sendJson(res, 400, {
        ok: false,
        message: "An account already exists for this Employee ID in another company, so it cannot be created here. The Super Admin can review it from the exact-ID search above.",
      });
      return;
    }
    const realIdentifier = identifierRows.find((row) => isRealProfile(row));
    if (realIdentifier) {
      sendJson(res, 400, {
        ok: false,
        message: "This Employee ID is already used as the username or email of an existing account, so it cannot be created again.",
      });
      return;
    }
    // Pick the record to complete/convert: in-scope first, then
    // legacy/free, then (Super Admin only) another company's
    // non-real leftover. A Company Admin never touches another
    // company's record — that case says so plainly.
    const rank = (row) => categoryOf(row) === "company" ? 0
      : categoryOf(row) === "other-company" ? 2 : 1;
    const candidates = exactRows.slice().sort((a, b) => rank(a) - rank(b));
    let existing = candidates[0] || null;
    if (existing && categoryOf(existing) === "other-company" && !isSuper) {
      sendJson(res, 400, {
        ok: false,
        message: "An old record for this Employee ID exists in another company. Ask the Super Admin to release it, then create the account.",
      });
      return;
    }
    const convertedFrom = existing && categoryOf(existing) !== "company"
      ? categoryOf(existing) : "";
    // Archive-release every other leftover that matched this ID.
    for (const row of exactRows) {
      if (existing && String(row.id || "") === String(existing.id || "")) continue;
      if (categoryOf(row) === "other-company" && !isSuper) continue;
      await releaseBlockingRecord(row, actor, scope, "superseded-by-create-user");
    }
    for (const row of identifierRows) {
      if (categoryOf(row) === "other-company" && !isSuper) continue;
      await companyModule.updateRows(db, "profiles", profileEq(row), {
        username: normalizeId(row.username) === input.employeeId ? "" : row.username,
        email: normalizeId(row.email) === input.employeeId ? "" : row.email,
        updated_at: nowFn().toISOString(), updated_by: actor,
      });
    }
    // Username / email uniqueness: only a REAL account blocks; a
    // non-real holder releases the identifier.
    const emailInput = String(body.email || "").trim().toLowerCase().slice(0, 200);
    for (const [kind, value] of [["username", input.username], ["email", emailInput]]) {
      if (!value) continue;
      const holders = (await findProfilesByIdentifier(db, value))
        .filter((row) => !isArchivedProfile(row)
          && !(existing && String(row.id || "") === String(existing.id || "")));
      const realHolder = holders.find((row) => isRealProfile(row));
      if (realHolder) {
        sendJson(res, 400, {
          ok: false,
          message: kind === "username"
            ? "That username is already taken by an existing account. Please choose another username."
            : "That email is already used by an existing account.",
        });
        return;
      }
      for (const row of holders) {
        if (categoryOf(row) === "other-company" && !isSuper) continue;
        await companyModule.updateRows(db, "profiles", profileEq(row), {
          username: normalizeId(row.username) === value ? "" : row.username,
          email: normalizeId(row.email) === value ? "" : row.email,
          updated_at: nowFn().toISOString(), updated_by: actor,
        });
      }
    }
    const now = nowFn();
    const tempPassword = generateTempPasswordValue();
    const tempCredential = buildTempCredential(tempPassword, actor, now);
    const row = {
      employee_id: input.employeeId,
      username: input.username || (existing && existing.username) || "",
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
      company_id: scope.companyId,
      email: emailInput || (existing && existing.email) || "",
      phone: String(body.phone || input.mobile || "").trim().slice(0, 40),
      country: String(body.country || "").trim().slice(0, 80),
      company_name: scope.name || input.company,
    };
    const saved = existing
      ? (await companyModule.updateRows(db, "profiles", profileEq(existing), row))[0]
        || { ...existing, ...row }
      : await companyModule.insertRow(db, "profiles", row);
    await appendOp({
      type: "upsert-account",
      account: accountRecordFromProfile(saved, { tempPasswordCredential: tempCredential }),
    }, actor, scope);
    await logActivity(actor, "user-created", input.employeeId, {
      department: input.department, role: input.role,
      ...(convertedFrom ? { convertedFrom } : {}),
      ...(existing && !convertedFrom ? { completedExistingRecord: true } : {}),
    }, scope);
    // The temp password plaintext is returned exactly once, here.
    sendJson(res, 200, {
      ok: true,
      user: publicProfile(saved),
      tempPassword,
      tempExpiresAt: tempCredential.expiresAt,
      message: convertedFrom
        ? "Account created from the existing " + (convertedFrom === "free" ? "free" : "legacy")
          + " record. Give the temporary password to the user — it is shown only once."
        : existing
        ? "Account completed from the existing record. Give the temporary password to the user — it is shown only once."
        : "Account created. Give the temporary password to the user — it is shown only once.",
    });
  });

  const removeUser = handler("POST", async ({ res, actor, body, scope }) => {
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
    const existing = await getProfile(employeeId, scope);
    if (!existing) {
      sendJson(res, 404, { ok: false, message: "No account was found for this Employee ID." });
      return;
    }
    const now = nowFn();
    const [saved] = await companyModule.updateRows(db, "profiles", profileEq(existing), {
      active: false,
      updated_at: now.toISOString(),
      updated_by: actor,
    });
    await appendOp({ type: "remove-account", employeeId }, actor, scope);
    await logActivity(actor, "user-removed", employeeId, { reason }, scope);
    sendJson(res, 200, { ok: true, user: publicProfile(saved || { ...existing, active: false }) });
  });

  const renewUser = handler("POST", async ({ res, actor, body, scope }) => {
    const employeeId = normalizeId(body.employeeId);
    const existing = employeeId ? await getProfile(employeeId, scope) : null;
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
    const [saved] = await companyModule.updateRows(db, "profiles", profileEq(existing), {
      valid_until: renewal.validUntil,
      updated_at: now.toISOString(),
      updated_by: actor,
    });
    await appendOp({ type: "set-validity", employeeId, validUntil: renewal.validUntil }, actor, scope);
    await logActivity(actor, "user-renewed", employeeId, {
      previousValidUntil: existing.valid_until || "",
      newValidUntil: renewal.validUntil,
    }, scope);
    sendJson(res, 200, { ok: true, user: publicProfile(saved || { ...existing, valid_until: renewal.validUntil }) });
  });

  const setRole = handler("POST", async ({ res, actor, body, scope }) => {
    const employeeId = normalizeId(body.employeeId);
    const role = String(body.role || "").trim();
    if (!PANEL_ROLES.includes(role)) {
      sendJson(res, 400, { ok: false, message: panelRoleMessage() });
      return;
    }
    if (isMainAdminId(employeeId)) {
      sendJson(res, 400, { ok: false, message: "The Main Admin role cannot be changed from the panel." });
      return;
    }
    const existing = employeeId ? await getProfile(employeeId, scope) : null;
    if (!existing) {
      sendJson(res, 404, { ok: false, message: "No account was found for this Employee ID." });
      return;
    }
    const now = nowFn();
    const [saved] = await companyModule.updateRows(db, "profiles", profileEq(existing), {
      role,
      updated_at: now.toISOString(),
      updated_by: actor,
    });
    // Desktop role mapping for the sealed op (company_admin -> admin).
    await appendOp({
      type: "set-role", employeeId,
      role: role === "company_admin" ? "admin" : role,
    }, actor, scope);
    await logActivity(actor, "user-role-changed", employeeId, { from: existing.role, to: role }, scope);
    sendJson(res, 200, { ok: true, user: publicProfile(saved || { ...existing, role }) });
  });

  const subadminReview = handler("POST", async ({ res, actor, body, scope }) => {
    const employeeId = normalizeId(body.employeeId);
    const approved = body.approved === true;
    const existing = employeeId ? await getProfile(employeeId, scope) : null;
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
    const [saved] = await companyModule.updateRows(db, "profiles", profileEq(existing), patch);
    const merged = saved || { ...existing, ...patch };
    await appendOp({ type: "upsert-account", account: accountRecordFromProfile(merged) }, actor, scope);
    await logActivity(actor, approved ? "subadmin-approved" : "subadmin-rejected", employeeId, {}, scope);
    sendJson(res, 200, { ok: true, user: publicProfile(merged) });
  });

  const getModuleAccess = handler("GET", async ({ res, scope }) => {
    const row = await getSingleRowScoped("module_access", scope, { user_denies: {}, department_denies: {} });
    sendJson(res, 200, {
      ok: true,
      userDenies: row.user_denies || {},
      departmentDenies: row.department_denies || {},
      updatedAt: row.updated_at || null,
      updatedBy: row.updated_by || null,
    });
  });

  const setModuleAccess = handler("POST", async ({ res, actor, body, scope }) => {
    const userDenies = validateRuleMap(body.userDenies, MODULE_ACCESS_MODULE_IDS, "User denies");
    if (!userDenies.ok) { sendJson(res, 400, { ok: false, message: userDenies.message }); return; }
    const departmentDenies = validateRuleMap(body.departmentDenies, MODULE_ACCESS_MODULE_IDS, "Department denies");
    if (!departmentDenies.ok) { sendJson(res, 400, { ok: false, message: departmentDenies.message }); return; }
    const current = await getSingleRowScoped("module_access", scope, { user_denies: {}, department_denies: {}, synced_user_denies: {}, synced_department_denies: {} });
    const now = nowFn();
    await saveSingleRowScoped("module_access", scope, {
      user_denies: userDenies.value,
      department_denies: departmentDenies.value,
      synced_user_denies: current.synced_user_denies || {},
      synced_department_denies: current.synced_department_denies || {},
      updated_at: now.toISOString(),
      updated_by: actor,
    });
    await appendOp({
      type: "set-module-access",
      userDenies: userDenies.value,
      departmentDenies: departmentDenies.value,
      baseUserDenies: current.synced_user_denies || {},
      baseDepartmentDenies: current.synced_department_denies || {},
    }, actor, scope);
    await logActivity(actor, "module-access-changed", null, {}, scope);
    sendJson(res, 200, { ok: true, userDenies: userDenies.value, departmentDenies: departmentDenies.value });
  });

  const getModuleGrants = handler("GET", async ({ res, scope }) => {
    const row = await getSingleRowScoped("module_grants", scope, { grants: {} });
    sendJson(res, 200, {
      ok: true,
      grants: stripLegacySalaryGrants(row.grants || {}),
      updatedAt: row.updated_at || null,
      updatedBy: row.updated_by || null,
    });
  });

  const setModuleGrants = handler("POST", async ({ res, actor, panelActor, body, scope }) => {
    // Grants map shape is {moduleId: [employeeId…]} — keys are module
    // ids (camelCase, exact), values are employee ids (lowercased).
    if (!body.grants || typeof body.grants !== "object" || Array.isArray(body.grants)) {
      sendJson(res, 400, { ok: false, message: "Grants must be an object." });
      return;
    }
    const clean = {};
    for (const [moduleId, ids] of Object.entries(body.grants)) {
      if (LEGACY_SALARY_GRANT_IDS.has(moduleId)) continue;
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
    const current = await getSingleRowScoped("module_grants", scope, { grants: {}, synced_grants: {} });
    // Dia Wise strict (Batch D): in Square only the Main Admin
    // grants Dia; a Company Admin grants Dia only in their own
    // (non-Square) company. Removing Dia access stays allowed.
    if (scope.isSquare && panelActor.kind !== "super_admin") {
      const before = new Set(((current.grants || {}).diaWiseSummary || []).map(normalizeId));
      const added = (clean.diaWiseSummary || []).filter((id) => !before.has(id));
      if (added.length) {
        sendJson(res, 403, { ok: false, message: "Dia Wise Summary access in Square Fashions is given by the Main Admin only." });
        return;
      }
    }
    const now = nowFn();
    await saveSingleRowScoped("module_grants", scope, {
      grants: clean,
      synced_grants: current.synced_grants || {},
      updated_at: now.toISOString(),
      updated_by: actor,
    });
    await appendOp({
      type: "set-module-grants",
      grants: clean,
      baseGrants: current.synced_grants || {},
    }, actor, scope);
    await logActivity(actor, "module-grants-changed", null, {}, scope);
    sendJson(res, 200, { ok: true, grants: clean });
  });

  // ---- Allow-based permissions (Batch D, 1.0.71) ----
  // Company Admin manages only their own company (handler scope);
  // Super Admin manages Square (+ another company only through an
  // approved support-access scope). Cross-company targets answer
  // the same 404 as missing. Salary can never be a permission.
  // Dia Wise: Square grants are Main-Admin-only; another company's
  // Company Admin grants Dia inside their own company.
  async function permissionStateOr503(res, scope) {
    const state = await permissionsModule.loadPermissionState(db, scope);
    if (!state.available) {
      sendJson(res, 503, {
        ok: false, code: "permissions-schema-missing",
        message: permissionsModule.PRE_SQL_MESSAGE,
      });
      return null;
    }
    return state;
  }
  function diaGrantGuard(res, panelActor, scope, rows) {
    const grantsDia = (rows || []).some((r) =>
      r.module_id === "diaWiseSummary" && r.effect === "allow");
    if (grantsDia && scope.isSquare && panelActor.kind !== "super_admin") {
      sendJson(res, 403, {
        ok: false,
        message: "Dia Wise Summary access in Square Fashions is given by the Main Admin only.",
      });
      return false;
    }
    return true;
  }
  async function replacePermissionRows(table, scope, existingRows, newRows) {
    for (const row of existingRows || []) {
      if (row.id) await db.remove(table, { id: row.id });
    }
    const saved = [];
    for (const row of newRows) {
      saved.push(await companyModule.insertRow(db, table, {
        ...row, company_id: scope.companyId,
      }));
    }
    return saved;
  }
  // Keep legacy deny/grant stores in step with explicit view
  // allow/deny edits, so the desktop (sealed ops) and any pre-D
  // reader see the same access. Returns ops queued.
  async function syncLegacyFromMatrix(actor, scope, kind, key, rows) {
    const viewRows = (rows || []).filter((r) => r.action === "view");
    if (!viewRows.length) return;
    if (kind === "user") {
      const accessRow = await getSingleRowScoped("module_access", scope,
        { user_denies: {}, department_denies: {}, synced_user_denies: {}, synced_department_denies: {} });
      const grantsRow = await getSingleRowScoped("module_grants", scope,
        { grants: {}, synced_grants: {} });
      const userDenies = structuredClone(accessRow.user_denies || {});
      const grants = stripLegacySalaryGrants(structuredClone(grantsRow.grants || {}));
      let accessChanged = false;
      let grantsChanged = false;
      for (const r of viewRows) {
        if (permissionsModule.GRANT_LOCKED_MODULE_IDS.includes(r.module_id)) {
          const list = new Set((grants[r.module_id] || []).map(normalizeId));
          if (r.effect === "allow" && !list.has(key)) { list.add(key); grantsChanged = true; }
          if (r.effect === "deny" && list.has(key)) { list.delete(key); grantsChanged = true; }
          if (list.size) grants[r.module_id] = [...list]; else delete grants[r.module_id];
        } else {
          const list = new Set(userDenies[key] || []);
          if (r.effect === "deny" && !list.has(r.module_id)) { list.add(r.module_id); accessChanged = true; }
          if (r.effect === "allow" && list.has(r.module_id)) { list.delete(r.module_id); accessChanged = true; }
          if (list.size) userDenies[key] = [...list]; else delete userDenies[key];
        }
      }
      const nowIso = nowFn().toISOString();
      if (accessChanged) {
        await saveSingleRowScoped("module_access", scope, {
          user_denies: userDenies,
          department_denies: accessRow.department_denies || {},
          synced_user_denies: accessRow.synced_user_denies || {},
          synced_department_denies: accessRow.synced_department_denies || {},
          updated_at: nowIso, updated_by: actor,
        });
        await appendOp({
          type: "set-module-access", userDenies,
          departmentDenies: accessRow.department_denies || {},
          baseUserDenies: accessRow.synced_user_denies || {},
          baseDepartmentDenies: accessRow.synced_department_denies || {},
        }, actor, scope);
      }
      if (grantsChanged) {
        await saveSingleRowScoped("module_grants", scope, {
          grants, synced_grants: grantsRow.synced_grants || {},
          updated_at: nowIso, updated_by: actor,
        });
        await appendOp({
          type: "set-module-grants", grants,
          baseGrants: grantsRow.synced_grants || {},
        }, actor, scope);
      }
    } else if (kind === "department") {
      const slug = permissionsModule.departmentSlug(key);
      const accessRow = await getSingleRowScoped("module_access", scope,
        { user_denies: {}, department_denies: {}, synced_user_denies: {}, synced_department_denies: {} });
      const departmentDenies = structuredClone(accessRow.department_denies || {});
      const list = new Set(departmentDenies[slug] || []);
      let changed = false;
      for (const r of viewRows) {
        if (permissionsModule.GRANT_LOCKED_MODULE_IDS.includes(r.module_id)) continue;
        if (r.effect === "deny" && !list.has(r.module_id)) { list.add(r.module_id); changed = true; }
        if (r.effect === "allow" && list.has(r.module_id)) { list.delete(r.module_id); changed = true; }
      }
      if (!changed) return;
      if (list.size) departmentDenies[slug] = [...list]; else delete departmentDenies[slug];
      await saveSingleRowScoped("module_access", scope, {
        user_denies: accessRow.user_denies || {},
        department_denies: departmentDenies,
        synced_user_denies: accessRow.synced_user_denies || {},
        synced_department_denies: accessRow.synced_department_denies || {},
        updated_at: nowFn().toISOString(), updated_by: actor,
      });
      await appendOp({
        type: "set-module-access",
        userDenies: accessRow.user_denies || {}, departmentDenies,
        baseUserDenies: accessRow.synced_user_denies || {},
        baseDepartmentDenies: accessRow.synced_department_denies || {},
      }, actor, scope);
    }
  }
  async function effectiveForProfile(scope, profile, state, userRowsOverride) {
    const { rules, grants } = await loadAccessRules(db, scope);
    return permissionsModule.effectivePermissions({
      role: auth.normalizeRole(profile.role || "standard_user"),
      employeeId: profile.employee_id,
      departments: profile.department ? [profile.department] : [],
      closed: Boolean(scope.closed),
      userRows: userRowsOverride || state.userRows,
      departmentRows: state.departmentRows,
      companySettings: state.companySettings,
      legacy: {
        userDenies: rules.user_denies || {},
        departmentDenies: rules.department_denies || {},
        grants: grants.grants || {},
      },
    });
  }
  function permissionCatalog() {
    return {
      modules: permissionsModule.PERMISSION_MODULES,
      actions: permissionsModule.PERMISSION_ACTIONS,
      actionLabels: permissionsModule.ACTION_LABELS,
    };
  }

  const getPermissions = handler("GET", async ({ req, res, scope }) => {
    const url = new URL(req.url, "http://localhost");
    const employeeId = normalizeId(url.searchParams.get("employeeId"));
    const profile = employeeId ? await getProfile(employeeId, scope) : null;
    if (!profile) {
      sendJson(res, 404, { ok: false, message: "No account was found for this Employee ID." });
      return;
    }
    const state = await permissionStateOr503(res, scope);
    if (!state) return;
    const explicit = state.userRows.filter((r) => normalizeId(r.employee_id) === employeeId);
    sendJson(res, 200, {
      ok: true,
      user: publicProfile(profile),
      ...permissionCatalog(),
      explicit: permissionsModule.rowsToMatrix(explicit),
      effective: await effectiveForProfile(scope, profile, state),
      roleDefaults: permissionsModule.roleDefaultActions(profile.role),
      note: "Fabric Material Code and Dia Wise Summary open only with an explicit per-user Allow. Salary is Main-Admin-only (desktop) and is never a permission.",
    });
  });

  async function validateUserMatrix(res, panelActor, scope, body) {
    const employeeId = normalizeId(body.employeeId);
    if (isMainAdminId(employeeId)) {
      sendJson(res, 400, { ok: false, message: "The Main Admin always has full access; permissions cannot be set for the Main Admin." });
      return null;
    }
    const profile = employeeId ? await getProfile(employeeId, scope) : null;
    if (!profile) {
      sendJson(res, 404, { ok: false, message: "No account was found for this Employee ID." });
      return null;
    }
    const validated = permissionsModule.validateMatrixInput(body.matrix);
    if (!validated.ok) { sendJson(res, 400, { ok: false, message: validated.message }); return null; }
    if (!diaGrantGuard(res, panelActor, scope, validated.rows)) return null;
    return { employeeId, profile, rows: validated.rows };
  }

  const previewPermissions = handler("POST", async ({ res, panelActor, scope, body }) => {
    const checked = await validateUserMatrix(res, panelActor, scope, body);
    if (!checked) return;
    const state = await permissionStateOr503(res, scope);
    if (!state) return;
    const before = await effectiveForProfile(scope, checked.profile, state);
    const proposedRows = state.userRows
      .filter((r) => normalizeId(r.employee_id) !== checked.employeeId)
      .concat(checked.rows.map((r) => ({ ...r, employee_id: checked.employeeId })));
    const after = await effectiveForProfile(scope, checked.profile, state, proposedRows);
    sendJson(res, 200, {
      ok: true, employeeId: checked.employeeId,
      effective: after, diff: permissionsModule.diffMatrices(before, after),
    });
  });

  const setPermissions = handler("POST", async ({ res, actor, panelActor, scope, body }) => {
    const checked = await validateUserMatrix(res, panelActor, scope, body);
    if (!checked) return;
    const state = await permissionStateOr503(res, scope);
    if (!state) return;
    const before = await effectiveForProfile(scope, checked.profile, state);
    const nowIso = nowFn().toISOString();
    const existing = state.userRows.filter((r) => normalizeId(r.employee_id) === checked.employeeId);
    await replacePermissionRows("user_permissions", scope, existing,
      checked.rows.map((r) => ({
        employee_id: checked.employeeId, ...r,
        updated_at: nowIso, updated_by: actor,
      })));
    await syncLegacyFromMatrix(actor, scope, "user", checked.employeeId, checked.rows);
    // Sealed-file sync to the Square desktop (permissions.json).
    await appendOp({
      type: "set-permissions", employeeId: checked.employeeId,
      rows: checked.rows,
    }, actor, scope);
    const fresh = await permissionsModule.loadPermissionState(db, scope);
    const after = await effectiveForProfile(scope, checked.profile, fresh);
    const diff = permissionsModule.diffMatrices(before, after);
    await logActivity(actor, "permissions-changed", checked.employeeId, {
      rows: checked.rows, gained: diff.gained, lost: diff.lost,
    }, scope);
    await companyModule.audit(db, {
      companyId: scope.companyId, actor, action: "permissions-changed",
      detail: { employeeId: checked.employeeId, gained: diff.gained.length, lost: diff.lost.length },
    }).catch(() => {});
    sendJson(res, 200, {
      ok: true, employeeId: checked.employeeId,
      explicit: permissionsModule.rowsToMatrix(checked.rows),
      effective: after, diff,
      message: scope.isSquare
        ? "Permissions saved. Export the update file to apply them in the office."
        : "Permissions saved for your company.",
    });
  });

  const getDepartmentPermissions = handler("GET", async ({ req, res, scope }) => {
    const url = new URL(req.url, "http://localhost");
    const department = String(url.searchParams.get("department") || "").trim();
    if (!department) {
      sendJson(res, 400, { ok: false, message: "Department is required." });
      return;
    }
    const state = await permissionStateOr503(res, scope);
    if (!state) return;
    const slug = permissionsModule.departmentSlug(department);
    const explicit = state.departmentRows.filter((r) =>
      permissionsModule.departmentSlug(r.department) === slug);
    sendJson(res, 200, {
      ok: true, department, ...permissionCatalog(),
      explicit: permissionsModule.rowsToMatrix(explicit),
      note: "Department defaults apply to every user in the department unless a user permission overrides them. Fabric Material Code and Dia Wise Summary cannot be granted by department — per-user Allow only.",
    });
  });

  const setDepartmentPermissions = handler("POST", async ({ res, actor, panelActor, scope, body }) => {
    const department = String(body.department || "").trim();
    if (!department) {
      sendJson(res, 400, { ok: false, message: "Department is required." });
      return;
    }
    const validated = permissionsModule.validateMatrixInput(body.matrix);
    if (!validated.ok) { sendJson(res, 400, { ok: false, message: validated.message }); return; }
    if (validated.rows.some((r) =>
      permissionsModule.GRANT_LOCKED_MODULE_IDS.includes(r.module_id) && r.effect === "allow")) {
      sendJson(res, 400, {
        ok: false,
        message: "Fabric Material Code and Dia Wise Summary are granted per user only, never by department.",
      });
      return;
    }
    const state = await permissionStateOr503(res, scope);
    if (!state) return;
    const slug = permissionsModule.departmentSlug(department);
    const nowIso = nowFn().toISOString();
    const existing = state.departmentRows.filter((r) =>
      permissionsModule.departmentSlug(r.department) === slug);
    await replacePermissionRows("department_permissions", scope, existing,
      validated.rows.map((r) => ({
        department, ...r, updated_at: nowIso, updated_by: actor,
      })));
    await syncLegacyFromMatrix(actor, scope, "department", department, validated.rows);
    await appendOp({
      type: "set-department-permissions", department, rows: validated.rows,
    }, actor, scope);
    await logActivity(actor, "department-permissions-changed", null, {
      department, rows: validated.rows,
    }, scope);
    sendJson(res, 200, {
      ok: true, department,
      explicit: permissionsModule.rowsToMatrix(validated.rows),
      message: scope.isSquare
        ? "Department permissions saved. Export the update file to apply them in the office."
        : "Department permissions saved for your company.",
    });
  });

  const getCompanyModules = handler("GET", async ({ res, scope }) => {
    const state = await permissionStateOr503(res, scope);
    if (!state) return;
    const settings = {};
    for (const mod of permissionsModule.PERMISSION_MODULES) settings[mod.id] = true;
    for (const row of state.companySettings) settings[row.module_id] = row.enabled !== false;
    sendJson(res, 200, { ok: true, ...permissionCatalog(), settings });
  });

  const setCompanyModules = handler("POST", async ({ res, actor, scope, body }) => {
    const input = body.settings;
    if (!input || typeof input !== "object" || Array.isArray(input)) {
      sendJson(res, 400, { ok: false, message: "Settings must be an object." });
      return;
    }
    const rows = [];
    for (const [moduleId, enabled] of Object.entries(input)) {
      if (permissionsModule.isSalaryModuleId(moduleId)) {
        sendJson(res, 400, { ok: false, message: "Salary is Main-Admin-only (desktop) and is never a company module setting." });
        return;
      }
      if (!permissionsModule.MODULE_BY_ID[moduleId]) {
        sendJson(res, 400, { ok: false, message: "Unknown module: " + moduleId });
        return;
      }
      rows.push({ module_id: moduleId, enabled: enabled === true });
    }
    const state = await permissionStateOr503(res, scope);
    if (!state) return;
    const nowIso = nowFn().toISOString();
    await replacePermissionRows("company_module_settings", scope, state.companySettings,
      rows.map((r) => ({ ...r, updated_at: nowIso, updated_by: actor })));
    await appendOp({ type: "set-company-modules", settings: Object.fromEntries(rows.map((r) => [r.module_id, r.enabled])) }, actor, scope);
    await logActivity(actor, "company-modules-changed", null, { settings: input }, scope);
    sendJson(res, 200, { ok: true, settings: Object.fromEntries(rows.map((r) => [r.module_id, r.enabled])) });
  });

  const listRecoveryRequests = handler("GET", async ({ res, scope }) => {
    const allRows = await companyModule.selectRows(db, "recovery_requests", {
      order: { column: "requested_at", ascending: false },
      limit: 500,
    });
    const rows = (allRows || [])
      .filter((row) => companyModule.rowMatchesScope(row, scope))
      .slice(0, 200);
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

  const respondRecovery = handler("POST", async ({ res, actor, body, scope }) => {
    const requestId = String(body.requestId || "").trim();
    const approved = body.approved === true;
    const rows = requestId
      ? await db.select("recovery_requests", { eq: { id: requestId }, limit: 1 })
      : [];
    const request = rows[0];
    // Another company's request is indistinguishable from missing.
    if (!request || request.status !== "pending"
      || !companyModule.rowMatchesScope(request, scope)) {
      sendJson(res, 404, { ok: false, message: "No pending recovery request was found." });
      return;
    }
    const employeeId = normalizeId(request.employee_id);
    let validUntil = null;
    if (approved) {
      const profile = await getProfile(employeeId, scope);
      const renewal = computeRenewal(profile && profile.valid_until, body, nowFn());
      if (!renewal.ok) {
        sendJson(res, 400, { ok: false, message: renewal.message });
        return;
      }
      validUntil = renewal.validUntil;
      if (profile) {
        await companyModule.updateRows(db, "profiles", profileEq(profile), {
          valid_until: validUntil,
          updated_at: nowFn().toISOString(),
          updated_by: actor,
        });
      }
    }
    const now = nowFn();
    await db.update("recovery_requests", { id: requestId }, {
      status: approved ? "approved" : "rejected",
      reviewed_at: now.toISOString(),
      reviewed_by: actor,
    });
    const op = { type: "respond-recovery", requestId: recoveryOfficeId(request) || requestId, employeeId, approved };
    if (validUntil) op.validUntil = validUntil;
    await appendOp(op, actor, scope);
    await logActivity(actor, approved ? "recovery-approved" : "recovery-rejected", employeeId, { requestId }, scope);
    sendJson(res, 200, { ok: true, requestId, employeeId, approved, validUntil });
  });

  // Temp-password reset (Batch 3, plan §5.2/§5.3): generated temp,
  // shown once, hash stored server-side only, shipped in the next
  // export as a reset-password op; the desktop refreshes the 24 h
  // window at apply time. This is also the one-time panel password
  // set that gives an existing office account online sign-in later
  // (Batch 5) — there is deliberately no "set password to X" box.
  const resetPassword = handler("POST", async ({ res, actor, body, scope }) => {
    const employeeId = normalizeId(body.employeeId);
    if (isMainAdminId(employeeId)) {
      sendJson(res, 400, { ok: false, message: "The Main Admin password cannot be reset from the panel." });
      return;
    }
    const existing = employeeId ? await getProfile(employeeId, scope) : null;
    if (!existing || existing.active === false) {
      sendJson(res, 404, { ok: false, message: "No active account was found for this Employee ID." });
      return;
    }
    const now = nowFn();
    const tempPassword = generateTempPasswordValue();
    const tempCredential = buildTempCredential(tempPassword, actor, now);
    await companyModule.updateRows(db, "profiles", profileEq(existing), {
      temp_credential: tempCredential,
      password_changed_at: now.toISOString(),
      updated_at: now.toISOString(),
      updated_by: actor,
    });
    await appendOp({ type: "reset-password", employeeId, tempPasswordCredential: tempCredential }, actor, scope);
    await logActivity(actor, "password-reset", employeeId, {}, scope);
    sendJson(res, 200, {
      ok: true,
      employeeId,
      tempPassword,
      tempExpiresAt: tempCredential.expiresAt,
      message: scope.isSquare
        ? "Temporary password created. Give it to the user — it is shown only once. It starts working in the office once the update file is applied there."
        : "Temporary password created. Give it to the user — it is shown only once.",
    });
  });

  // Forgot-password requests (1.0.92): created from the sign-in
  // screen (POST /api/forgot-password), listed here for the Admin,
  // answered with a one-time temporary password (forced change at
  // next sign-in) or rejected. Pre-SQL the table does not exist and
  // the panel says so honestly instead of pretending.
  const PASSWORD_RESET_SCHEMA_MESSAGE = "Password reset requests are not available yet. Run supabase/zbom-username-password-reset.sql in the Supabase SQL editor first.";
  const listPasswordResets = handler("GET", async ({ res, scope }) => {
    let allRows;
    try {
      allRows = await db.select("password_reset_requests", {
        order: { column: "requested_at", ascending: false }, limit: 500,
      });
    } catch (error) {
      if (companyModule.isMissingSchemaError(error)) {
        sendJson(res, 200, { ok: true, requests: [], schemaReady: false, message: PASSWORD_RESET_SCHEMA_MESSAGE });
        return;
      }
      throw error;
    }
    const rows = (allRows || [])
      .filter((row) => companyModule.rowMatchesScope(row, scope))
      .slice(0, 200);
    sendJson(res, 200, {
      ok: true, schemaReady: true,
      requests: rows.map((row) => ({
        id: row.id,
        employeeId: row.employee_id || "",
        username: row.username || "",
        identifier: row.identifier || "",
        fullName: row.full_name || "",
        status: row.status,
        note: row.note || "",
        requestedAt: row.requested_at,
        handledBy: row.handled_by || "",
        handledAt: row.handled_at || null,
      })),
    });
  });

  const respondPasswordReset = handler("POST", async ({ res, actor, body, scope }) => {
    const requestId = String(body.requestId || "").trim();
    const action = String(body.action || "").trim();
    if (!requestId || !["reset", "reject"].includes(action)) {
      sendJson(res, 400, { ok: false, message: "Choose a request and an action." });
      return;
    }
    let rows;
    try {
      rows = await db.select("password_reset_requests", { eq: { id: requestId }, limit: 1 });
    } catch (error) {
      if (companyModule.isMissingSchemaError(error)) {
        sendJson(res, 503, { ok: false, message: PASSWORD_RESET_SCHEMA_MESSAGE });
        return;
      }
      throw error;
    }
    const request = rows && rows[0];
    if (!request || request.status !== "pending"
      || !companyModule.rowMatchesScope(request, scope)) {
      sendJson(res, 404, { ok: false, message: "No pending password reset request was found." });
      return;
    }
    const now = nowFn();
    if (action === "reject") {
      await db.update("password_reset_requests", { id: requestId }, {
        status: "rejected", handled_by: actor, handled_at: now.toISOString(),
      });
      await logActivity(actor, "password-reset-rejected", request.employee_id || "", { requestId }, scope);
      sendJson(res, 200, { ok: true, requestId, message: "Password reset request rejected." });
      return;
    }
    const profile = await getProfile(request.employee_id, scope)
      || (await findProfilesByIdentifier(db, request.identifier))
        .find((row) => companyModule.rowMatchesScope(row, scope)
          || row.role === "free_user");
    if (!profile || profile.active === false || isMainAdminId(profile.employee_id)) {
      sendJson(res, 404, { ok: false, message: "No active account was found for this request." });
      return;
    }
    const tempPassword = generateTempPasswordValue();
    const tempCredential = buildTempCredential(tempPassword, actor, now);
    await companyModule.updateRows(db, "profiles", profileEq(profile), {
      temp_credential: tempCredential,
      password_changed_at: now.toISOString(),
      updated_at: now.toISOString(),
      updated_by: actor,
    });
    await appendOp({
      type: "reset-password", employeeId: profile.employee_id,
      tempPasswordCredential: tempCredential,
    }, actor, scope);
    await db.update("password_reset_requests", { id: requestId }, {
      status: "done", handled_by: actor, handled_at: now.toISOString(),
    });
    await logActivity(actor, "password-reset-approved", profile.employee_id, { requestId }, scope);
    sendJson(res, 200, {
      ok: true, requestId, employeeId: profile.employee_id,
      tempPassword, tempExpiresAt: tempCredential.expiresAt,
      message: "Temporary password created. Give it to the user — it is shown only once. They must set a new password at sign-in.",
    });
  });

  async function loadImportContext(scope) {
    const [allProfiles, access, grants, allRecovery, ops] = await Promise.all([
      companyModule.selectRows(db, "profiles", {}),
      getSingleRowScoped("module_access", scope, { user_denies: {}, department_denies: {} }),
      getSingleRowScoped("module_grants", scope, { grants: {} }),
      companyModule.selectRows(db, "recovery_requests", { order: { column: "requested_at", ascending: false }, limit: 500 }),
      pendingOps(scope),
    ]);
    // The office state file is Square Fashions only: other
    // companies' profiles/requests never enter the diff (so they
    // can never look "removed" and be deactivated by an import).
    const profiles = (allProfiles || []).filter((r) => companyModule.rowMatchesScope(r, scope));
    const recovery = (allRecovery || [])
      .filter((r) => companyModule.rowMatchesScope(r, scope)).slice(0, 200);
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
  const importStateDiff = handler("POST", async ({ res, body, scope }) => {
    if (!scope.isSquare) { sendJson(res, 404, { ok: false, message: "Not found." }); return; }
    const validated = validateReverseState(body.state);
    if (!validated.ok) {
      sendJson(res, 400, { ok: false, message: validated.message });
      return;
    }
    const ctx = await loadImportContext(scope);
    const diff = diffReverseState(validated.state, ctx.profiles, ctx.access, ctx.grants, ctx.recovery, ctx.pendingTargets);
    const sync = await getSyncState(scope);
    sendJson(res, 200, {
      ok: true,
      diff,
      sync: syncView(sync),
      pendingOpsCount: ctx.ops.length,
      pendingWholeSetRules: ctx.pendingWholeSet,
    });
  }, MAX_IMPORT_BODY_BYTES, { superOnly: true });

  const importStateConfirm = handler("POST", async ({ res, actor, body, scope }) => {
    if (!scope.isSquare) { sendJson(res, 404, { ok: false, message: "Not found." }); return; }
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
    const ctx = await loadImportContext(scope);
    const diff = diffReverseState(state, ctx.profiles, ctx.access, ctx.grants, ctx.recovery, ctx.pendingTargets);
    const now = nowFn();
    const nowIso = now.toISOString();
    const panelById = new Map(ctx.profiles.map((row) => [normalizeId(row.employee_id), row]));

    for (const account of state.accounts) {
      const existing = panelById.get(account.employeeId);
      const profileRow = {
        employee_id: account.employeeId,
        // Username/email from the office registry; never erase a
        // panel-set username with a blank from an older export.
        username: normalizeId(account.username) || (existing && existing.username) || "",
        email: normalizeId(account.email) || (existing && existing.email) || "",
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
        company_id: scope.companyId,
      };
      if (existing) {
        await companyModule.updateRows(db, "profiles", profileEq(existing), profileRow);
      } else {
        await companyModule.insertRow(db, "profiles", profileRow);
      }
    }
    for (const entry of diff.removed) {
      const removedProfile = panelById.get(entry.employeeId);
      await companyModule.updateRows(
        db, "profiles",
        removedProfile ? profileEq(removedProfile) : { employee_id: entry.employeeId },
        { active: false, updated_at: nowIso, updated_by: actor });
    }

    // Whole-set rules: the office file becomes the synced base. Panel
    // rule changes still waiting for export are kept as the current
    // set (their pending op ships with the new base on next export
    // only if re-saved; the diff warns about this).
    await saveSingleRowScoped("module_access", scope, {
      user_denies: ctx.pendingWholeSet ? (ctx.access.user_denies || {}) : state.moduleAccess.userDenies,
      department_denies: ctx.pendingWholeSet ? (ctx.access.department_denies || {}) : state.moduleAccess.departmentDenies,
      synced_user_denies: state.moduleAccess.userDenies,
      synced_department_denies: state.moduleAccess.departmentDenies,
      updated_at: nowIso,
      updated_by: actor,
    });
    await saveSingleRowScoped("module_grants", scope, {
      grants: ctx.pendingWholeSet ? (ctx.grants.grants || {}) : state.moduleGrants.grants,
      synced_grants: state.moduleGrants.grants,
      updated_at: nowIso,
      updated_by: actor,
    });

    // Batch D permissions: office explicit rows become the panel
    // rows when the tables exist and no panel permission change is
    // still waiting for export (pending panel change wins).
    try {
      const permState = await permissionsModule.loadPermissionState(db, scope);
      const pendingPerm = (ctx.ops || []).some((row) =>
        ["set-permissions", "set-department-permissions", "set-company-modules"]
          .includes(row.op && row.op.type));
      if (permState.available && !pendingPerm && state.permissions) {
        await replacePermissionRows("user_permissions", scope, permState.userRows,
          Object.entries(state.permissions.users || {}).flatMap(([employeeId, rows]) =>
            rows.map((r) => ({ employee_id: employeeId, ...r, updated_at: nowIso, updated_by: actor }))));
        await replacePermissionRows("department_permissions", scope, permState.departmentRows,
          Object.entries(state.permissions.departments || {}).flatMap(([department, rows]) =>
            rows.map((r) => ({ department, ...r, updated_at: nowIso, updated_by: actor }))));
        await replacePermissionRows("company_module_settings", scope, permState.companySettings,
          Object.entries(state.permissions.companySettings || {}).map(([module_id, enabled]) =>
            ({ module_id, enabled, updated_at: nowIso, updated_by: actor })));
      }
    } catch (error) {
      console.log("ZBOM import permissions failed: " + error.message);
    }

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
        await companyModule.insertRow(db, "recovery_requests", {
          employee_id: request.employeeId,
          requested_at: request.requestedAt,
          status: "pending",
          reviewed_at: null,
          reviewed_by: null,
          note: recoveryNote(request.id, request.note),
          company_id: scope.companyId,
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

    const sync = await getSyncState(scope);
    await saveSingleRowScoped("sync_state", scope, {
      last_office_fingerprint: state.registryFingerprint,
      last_office_import_at: nowIso,
      last_export_file_id: sync.last_export_file_id || null,
    });
    await logActivity(actor, "office-state-imported", null, {
      exportedAt: state.exportedAt,
      counts: diff.counts,
      legacyCompanyIdentity: !state.company,
    }, scope);
    if (!state.company) {
      // Legacy state file without company identity: accepted during
      // the B1 transition, audit-logged (see validateReverseState).
      await companyModule.audit(db, {
        companyId: scope.companyId, actor,
        action: "legacy-state-import-accepted",
        detail: { exportedAt: state.exportedAt },
      });
    }
    sendJson(res, 200, {
      ok: true,
      diff,
      sync: { synced: true, lastOfficeImportAt: nowIso, lastOfficeFingerprint: state.registryFingerprint, lastExportFileId: sync.last_export_file_id || null },
      message: "Office state imported. The panel base is now synced and export is unlocked.",
    });
  }, MAX_IMPORT_BODY_BYTES, { superOnly: true });

  const exportUpdate = handler("POST", async ({ res, actor, scope }) => {
    if (!scope.isSquare) { sendJson(res, 404, { ok: false, message: "Not found." }); return; }
    const sync = await getSyncState(scope);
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
    const ops = await pendingOps(scope);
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
      // Batch B1: sealed files carry their company identity inside
      // the signed payload; the Square desktop rejects a file that
      // names another company before applying anything.
      company: {
        id: scope.companyId,
        name: scope.name,
        slug: scope.slug,
      },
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
    await companyModule.insertRow(db, "update_files", {
      file_id: fileId,
      created_at: now.toISOString(),
      created_by: actor,
      base_fingerprint: sync.last_office_fingerprint || "",
      ops_summary: opsSummary,
      status: "exported",
      applied_at: null,
      applied_by_pc: null,
      company_id: scope.companyId,
    });
    for (const row of ops) {
      await db.update("pending_ops", { id: row.id }, { exported_file_id: fileId });
    }
    await saveSingleRowScoped("sync_state", scope, {
      last_office_fingerprint: sync.last_office_fingerprint,
      last_office_import_at: sync.last_office_import_at,
      last_export_file_id: fileId,
    });
    await logActivity(actor, "update-exported", null, { fileId, opsSummary }, scope);
    const body = JSON.stringify(signed, null, 2);
    res.writeHead(200, {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "Content-Disposition": `attachment; filename="${exportFilename(now)}"`,
      "Content-Length": Buffer.byteLength(body),
    });
    res.end(body);
  }, { superOnly: true });

  const exportLog = handler("GET", async ({ res, scope }) => {
    const allRows = await companyModule.selectRows(db, "update_files", {
      order: { column: "created_at", ascending: false },
      limit: 500,
    });
    const rows = (allRows || [])
      .filter((row) => companyModule.rowMatchesScope(row, scope))
      .slice(0, 100);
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

  // Single-device sessions (1.0.96): who is signed in where, admin
  // force-logout, and the per-user device limit (default 1, Main
  // Admin may allow 2). Company-scoped like every panel list; the
  // env Main Admin's own sessions ride the Square scope.
  const listSessions = handler("GET", async ({ res, scope }) => {
    const { sessions, enforced } = await sessionsModule.listActiveSessions(db, nowFn());
    const rows = sessions.filter((row) => companyModule.rowMatchesScope(row, scope)
      || (scope.isSquare && row.employee_id === "31001625"));
    // Device limits for the listed users, so the panel can show
    // "1 of 1 device" and offer the 2-device allowance.
    const limits = {};
    try {
      const profiles = await companyModule.selectRows(db, "profiles", {});
      for (const profile of profiles || []) {
        limits[normalizeId(profile.employee_id)] = sessionsModule.deviceLimitFor(profile);
      }
    } catch (error) { /* limits are display-only here */ }
    sendJson(res, 200, {
      ok: true, enforced,
      sessions: rows.map((row) => ({
        ...sessionsModule.sessionView(row),
        deviceLimit: row.employee_id === "31001625" ? null
          : (limits[normalizeId(row.employee_id)] || 1),
      })),
    });
  });

  const revokeSession = handler("POST", async ({ res, actor, body, scope }) => {
    const sessionId = String(body.sessionId || "").trim();
    if (!sessionId) {
      sendJson(res, 400, { ok: false, message: "Select a session first." });
      return;
    }
    const { sessions } = await sessionsModule.listActiveSessions(db, nowFn());
    const row = sessions.find((r) => String(r.id) === sessionId);
    if (!row || !(companyModule.rowMatchesScope(row, scope)
      || (scope.isSquare && row.employee_id === "31001625"))) {
      sendJson(res, 404, { ok: false, message: "Not found." });
      return;
    }
    await sessionsModule.revokeSession(
      db, sessionId, sessionsModule.REVOKE_REASON_ADMIN, nowFn());
    await logActivity(actor, "session-force-logout", row.employee_id, {
      deviceName: row.device_name || "", surface: row.surface || "",
    }, scope);
    sendJson(res, 200, {
      ok: true,
      message: `Signed out ${row.full_name || row.employee_id} on ${row.device_name || "that device"}.`,
    });
  });

  const setDeviceLimit = handler("POST", async ({ res, actor, body, scope }) => {
    const employeeId = normalizeId(body.employeeId);
    const limit = Math.floor(Number(body.deviceLimit));
    if (!employeeId || isMainAdminId(employeeId) || ![1, 2].includes(limit)) {
      sendJson(res, 400, { ok: false, message: "Choose a user and a device limit of 1 or 2." });
      return;
    }
    const rows = await companyModule.selectRows(db, "profiles", {
      eq: { employee_id: employeeId },
    });
    const profile = (rows || []).find((row) => companyModule.rowMatchesScope(row, scope));
    if (!profile) {
      sendJson(res, 404, { ok: false, message: "Not found." });
      return;
    }
    const nowIso = nowFn().toISOString();
    try {
      await db.update("profiles",
        profile.id ? { id: profile.id } : { employee_id: employeeId },
        { device_limit: limit, updated_at: nowIso, updated_by: actor });
    } catch (error) {
      if (sessionsModule.isMissingSessionsSchema(error)) {
        sendJson(res, 503, {
          ok: false,
          message: "Run supabase/zbom-single-device-sessions.sql in the Supabase SQL editor first.",
        });
        return;
      }
      throw error;
    }
    // Ship the allowance to the office desktop registry too, so LAN
    // sign-in enforces the same limit (Square scope only).
    if (scope.isSquare) {
      await appendOp({
        type: "upsert-account",
        account: accountRecordFromProfile({ ...profile, device_limit: limit }),
      }, actor, scope).catch(() => {});
    }
    await logActivity(actor, "device-limit-set", employeeId, { deviceLimit: limit }, scope);
    sendJson(res, 200, {
      ok: true, employeeId, deviceLimit: limit,
      message: limit === 2
        ? `${profile.full_name || employeeId} may now use 2 computers at the same time.`
        : `${profile.full_name || employeeId} is limited to 1 computer at a time.`,
    });
  });

  const activity = handler("GET", async ({ res, scope }) => {
    const allRows = await companyModule.selectRows(db, "user_activity", {
      order: { column: "at", ascending: false },
      limit: 1000,
    });
    const rows = (allRows || [])
      .filter((row) => companyModule.rowMatchesScope(row, scope))
      .slice(0, 200);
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

  // Account edit / activate-deactivate from the in-app Administration
  // panels (1.0.64, parity Batch D). Desktop saveSubAdmin edits the
  // registry record; online the profile row is the record and the
  // change ships to the office as an upsert-account op.
  const updateUser = handler("POST", async ({ res, actor, body, scope }) => {
    const employeeId = normalizeId(body.employeeId);
    if (!employeeId || isMainAdminId(employeeId)) {
      sendJson(res, 400, { ok: false, message: "A valid Employee ID is required." });
      return;
    }
    const existing = await getProfile(employeeId, scope);
    if (!existing) {
      sendJson(res, 404, { ok: false, message: "No account was found for this Employee ID." });
      return;
    }
    const patch = { updated_at: nowFn().toISOString(), updated_by: actor };
    const text = (v, max) => String(v == null ? "" : v).trim().slice(0, max);
    if (body.fullName !== undefined) patch.full_name = text(body.fullName, 120) || existing.full_name;
    if (body.mobile !== undefined) patch.mobile = text(body.mobile, 40);
    if (body.telephone !== undefined) patch.telephone = text(body.telephone, 40);
    if (body.designation !== undefined) patch.designation = text(body.designation, 120);
    if (body.department !== undefined) patch.department = text(body.department, 120) || existing.department;
    if (body.company !== undefined) patch.company = text(body.company, 40) || existing.company;
    if (body.active !== undefined) patch.active = body.active !== false;
    if (body.username !== undefined) {
      const usernameCheck = validateUsername(body.username);
      if (!usernameCheck.ok) {
        sendJson(res, 400, { ok: false, message: usernameCheck.message });
        return;
      }
      // Only a real account's username blocks (1.0.94); a non-real
      // holder releases it.
      const holders = (await findProfilesByIdentifier(db, usernameCheck.username))
        .filter((row) => !isArchivedProfile(row)
          && String(row.id || "") !== String(existing.id || ""));
      if (holders.some((row) => isRealProfile(row))) {
        sendJson(res, 400, {
          ok: false,
          message: "That username is already taken by an existing account. Please choose another username.",
        });
        return;
      }
      for (const row of holders) {
        await companyModule.updateRows(db, "profiles", profileEq(row), {
          username: normalizeId(row.username) === usernameCheck.username ? "" : row.username,
          email: normalizeId(row.email) === usernameCheck.username ? "" : row.email,
          updated_at: nowFn().toISOString(), updated_by: actor,
        });
      }
      patch.username = usernameCheck.username;
    }
    const [saved] = await companyModule.updateRows(db, "profiles", profileEq(existing), patch);
    const merged = saved || { ...existing, ...patch };
    await appendOp({ type: "upsert-account", account: accountRecordFromProfile(merged) }, actor, scope);
    await logActivity(actor, "user-updated", employeeId, { active: merged.active !== false }, scope);
    sendJson(res, 200, { ok: true, user: publicProfile(merged), message: "Account updated." });
  });

  // Department rename propagation (1.0.64): desktop renames the
  // department in the registry and every account in it. Online the
  // department list lives in masters.departments (saved by the
  // client); this moves the profiles.
  const renameDepartment = handler("POST", async ({ res, actor, body, scope }) => {
    const oldName = String(body.oldName || "").trim();
    const newName = String(body.newName || "").trim();
    if (!oldName || !newName || oldName === newName) {
      sendJson(res, 400, { ok: false, message: "Old and new department names are required." });
      return;
    }
    const allRows = await companyModule.selectRows(db, "profiles", { eq: { department: oldName } });
    const rows = (allRows || []).filter((row) => companyModule.rowMatchesScope(row, scope));
    for (const row of rows) {
      await companyModule.updateRows(db, "profiles", profileEq(row), {
        department: newName, updated_at: nowFn().toISOString(), updated_by: actor,
      });
      await appendOp({
        type: "upsert-account",
        account: accountRecordFromProfile({ ...row, department: newName }),
      }, actor, scope);
    }
    await logActivity(actor, "department-renamed", null, { oldName, newName, users: rows.length }, scope);
    sendJson(res, 200, { ok: true, moved: rows.length, message: oldName + " renamed to " + newName + "." });
  });


  // -----------------------------------------------------------------
  // Companies, applications, support access, audit (Batch B1).
  // Platform routes (opts.scope === false): they scope themselves —
  // Super Admin sees companies/applications/support/audit; a Company
  // Admin sees only their own company and its support requests.
  // -----------------------------------------------------------------
  function schemaNotReady(res, what) {
    sendJson(res, 503, {
      ok: false,
      message: what + " is not available yet. Run supabase/zbom-company-foundation.sql in the Supabase SQL editor first.",
    });
  }

  async function uniqueCompanySlug(baseName) {
    const base = companyModule.slugifyCompany(baseName);
    let slug = base;
    for (let n = 2; n < 100; n += 1) {
      const existing = await companyModule.loadCompany(db, { slug });
      if (!existing) return slug;
      slug = base + "-" + n;
    }
    return base + "-" + Date.now().toString(36);
  }

  // Create a company + its first Company Admin (temp password shown
  // once, exactly like panel-created accounts). Used by application
  // approval and direct Super Admin creation.
  async function createCompanyWithAdmin(actor, input) {
    const now = nowFn();
    const slug = input.slug
      ? companyModule.slugifyCompany(input.slug)
      : await uniqueCompanySlug(input.name);
    if (input.slug) {
      const clash = await companyModule.loadCompany(db, { slug });
      if (clash) return { ok: false, status: 400, message: "A company with this slug already exists." };
    }
    // Truthful duplicate check (1.0.94): a real company account with
    // the admin email blocks with an accurate message BEFORE anything
    // is created; a free/legacy/non-real record converts into the
    // Company Admin instead of duplicating the identity.
    let existingAdmin = null;
    if (input.adminEmail) {
      const matches = (await findProfilesByIdentifier(db, normalizeId(input.adminEmail)))
        .filter((row) => !isArchivedProfile(row));
      const realCompany = matches.find((row) => isRealProfile(row)
        && row.role !== "free_user" && row.company_id);
      if (realCompany) {
        return {
          ok: false, status: 400,
          message: "An account already exists for this email in another company, so a new company cannot be created with it.",
        };
      }
      existingAdmin = matches.find(
        (row) => normalizeId(row.employee_id) === normalizeId(input.adminEmail)) || null;
    }
    let company;
    try {
      company = await db.insert("companies", {
        name: input.name,
        slug,
        country: input.country || "",
        status: "active",
        plan: companyModule.COMPANY_PLANS.includes(input.plan) ? input.plan : "free",
        created_at: now.toISOString(),
        updated_at: now.toISOString(),
        created_by: actor,
      });
    } catch (error) {
      if (companyModule.isMissingSchemaError(error)) return { ok: false, schema: true };
      throw error;
    }
    let adminUser = null;
    let tempPassword = null;
    let tempExpiresAt = null;
    if (input.adminEmail || input.adminName) {
      const employeeId = normalizeId(input.adminEmail);
      tempPassword = generateTempPasswordValue();
      const tempCredential = buildTempCredential(tempPassword, actor, now);
      tempExpiresAt = tempCredential.expiresAt;
      const row = {
        employee_id: employeeId,
        full_name: input.adminName || employeeId,
        mobile: input.adminPhone || "",
        telephone: "",
        designation: "Company Admin",
        department: input.adminDepartment || "Administration",
        company: input.name,
        role: "company_admin",
        active: true,
        valid_until: addMonthsToDate(now, VALIDITY_DEFAULT_MONTHS).toISOString(),
        request_status: "none",
        sub_admin_requested: false,
        requested_department: "",
        password_set: false,
        password_credential: null,
        temp_credential: tempCredential,
        created_at: now.toISOString(),
        updated_at: now.toISOString(),
        updated_by: actor,
        company_id: company.id,
        email: employeeId,
        phone: input.adminPhone || "",
        country: input.country || "",
        company_name: input.name,
      };
      adminUser = existingAdmin
        ? (await companyModule.updateRows(db, "profiles", profileEq(existingAdmin), {
            ...row, created_at: existingAdmin.created_at || row.created_at,
          }))[0] || { ...existingAdmin, ...row }
        : await companyModule.insertRow(db, "profiles", row);
    }
    await companyModule.audit(db, {
      companyId: company.id, actor, action: "company-created",
      detail: { name: company.name, slug: company.slug, plan: company.plan },
    });
    return { ok: true, company, adminUser, tempPassword, tempExpiresAt };
  }

  const listCompanies = handler("GET", async ({ res, panelActor }) => {
    let rows;
    try {
      rows = await db.select("companies", { order: { column: "created_at", ascending: true } });
    } catch (error) {
      if (companyModule.isMissingSchemaError(error)) { schemaNotReady(res, "Companies"); return; }
      throw error;
    }
    let companies = rows || [];
    if (panelActor.kind === "company_admin") {
      companies = companies.filter((row) => String(row.id) === String(panelActor.scope.companyId || ""));
    }
    // User counts per company (Super Admin platform view; counts
    // only, never another company's private rows).
    let profiles = [];
    try { profiles = await companyModule.selectRows(db, "profiles", { columns: "employee_id,company_id,role,active" }); }
    catch (error) { profiles = []; }
    const counts = {};
    for (const profile of profiles || []) {
      if (profile.company_id && profile.active !== false) {
        counts[profile.company_id] = (counts[profile.company_id] || 0) + 1;
      }
    }
    sendJson(res, 200, {
      ok: true,
      companies: companies.map((row) => companyModule.companyRowView(row, {
        userCount: counts[row.id] || 0,
      })),
    });
  }, { scope: false });

  const createCompany = handler("POST", async ({ res, actor, body }) => {
    const name = String(body.name || "").trim().slice(0, 160);
    if (!name) {
      sendJson(res, 400, { ok: false, message: "Company name is required." });
      return;
    }
    const plan = String(body.plan || "free").trim().toLowerCase();
    if (!companyModule.COMPANY_PLANS.includes(plan)) {
      sendJson(res, 400, { ok: false, message: "Plan must be one of: " + companyModule.COMPANY_PLANS.join(", ") + "." });
      return;
    }
    const adminEmail = normalizeId(body.adminEmail);
    if (adminEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(adminEmail)) {
      sendJson(res, 400, { ok: false, message: "Enter a valid Company Admin email." });
      return;
    }
    const result = await createCompanyWithAdmin(actor, {
      name,
      slug: String(body.slug || "").trim(),
      country: String(body.country || "").trim().slice(0, 80),
      plan,
      adminEmail,
      adminName: String(body.adminName || "").trim().slice(0, 120),
      adminPhone: String(body.adminPhone || "").trim().slice(0, 40),
    });
    if (!result.ok) {
      if (result.schema) { schemaNotReady(res, "Companies"); return; }
      sendJson(res, result.status || 400, { ok: false, message: result.message });
      return;
    }
    sendJson(res, 200, {
      ok: true,
      company: companyModule.companyRowView(result.company),
      adminUser: result.adminUser ? publicProfile(result.adminUser) : null,
      tempPassword: result.tempPassword,
      tempExpiresAt: result.tempExpiresAt,
      message: result.tempPassword
        ? "Company created. Give the Company Admin temporary password to the admin — it is shown only once."
        : "Company created.",
    });
  }, { superOnly: true, scope: false });

  // Close / reopen / plan / rename: Super Admin only. Closing a
  // company blocks its private access server-side (data gate +
  // panel); Square Fashions cannot be closed from here.
  const updateCompany = handler("POST", async ({ res, actor, body }) => {
    const companyId = String(body.companyId || "").trim();
    const row = companyId ? await companyModule.loadCompany(db, { id: companyId }) : null;
    if (!row) {
      sendJson(res, 404, { ok: false, message: "That company was not found." });
      return;
    }
    const patch = { updated_at: nowFn().toISOString() };
    if (body.status !== undefined) {
      const status = String(body.status || "").trim().toLowerCase();
      if (!companyModule.COMPANY_STATUSES.includes(status)) {
        sendJson(res, 400, { ok: false, message: "Status must be active or closed." });
        return;
      }
      if (status === "closed" && companyModule.isSquareSlug(row.slug)) {
        sendJson(res, 400, { ok: false, message: "Square Fashions cannot be closed." });
        return;
      }
      patch.status = status;
    }
    if (body.plan !== undefined) {
      const plan = String(body.plan || "").trim().toLowerCase();
      if (!companyModule.COMPANY_PLANS.includes(plan)) {
        sendJson(res, 400, { ok: false, message: "Plan must be one of: " + companyModule.COMPANY_PLANS.join(", ") + "." });
        return;
      }
      patch.plan = plan;
    }
    if (body.name !== undefined) {
      const name = String(body.name || "").trim().slice(0, 160);
      if (!name) { sendJson(res, 400, { ok: false, message: "Company name is required." }); return; }
      patch.name = name;
    }
    if (body.country !== undefined) patch.country = String(body.country || "").trim().slice(0, 80);
    const [saved] = await db.update("companies", { id: row.id }, patch);
    const merged = saved || { ...row, ...patch };
    await companyModule.audit(db, {
      companyId: row.id, actor,
      action: patch.status === "closed" ? "company-closed"
        : patch.status === "active" ? "company-reopened"
        : patch.plan ? "company-plan-changed" : "company-updated",
      detail: { slug: row.slug, status: merged.status, plan: merged.plan },
    });
    sendJson(res, 200, { ok: true, company: companyModule.companyRowView(merged) });
  }, { superOnly: true, scope: false });

  // Public application submit: rate-limited, generic errors, no
  // probing of existing emails/companies.
  const submitApplication = handler("POST", async ({ req, res, body }) => {
    const ip = clientIp(req);
    if (applicationLimiter.isBlocked(ip)) {
      sendJson(res, 429, { ok: false, message: "Too many applications from this connection. Please try again later." });
      return;
    }
    const validated = companyModule.validateApplicationInput(body);
    if (!validated.ok) {
      applicationLimiter.record(ip);
      sendJson(res, 400, { ok: false, message: validated.message });
      return;
    }
    applicationLimiter.record(ip);
    const input = validated.input;
    if (input.department && !DEPARTMENTS.includes(input.department)) {
      sendJson(res, 400, { ok: false, message: companyModule.APPLICATION_FAIL.message });
      return;
    }
    const applicationRow = {
      applicant_name: input.applicantName,
      email: input.email,
      phone: input.phone,
      company_name: input.companyName,
      country: input.country,
      department: input.department || "Others",
      message: input.message,
      status: "pending",
      created_at: nowFn().toISOString(),
    };
    try {
      await db.insert("company_applications", applicationRow);
    } catch (error) {
      if (!companyModule.isMissingSchemaError(error)) throw error;
      // department column not migrated yet
      // (supabase/zbom-application-department.sql): save without it
      // rather than losing the application.
      const { department: _department, ...legacyRow } = applicationRow;
      try {
        await db.insert("company_applications", legacyRow);
      } catch (retryError) {
        if (companyModule.isMissingSchemaError(retryError)) { schemaNotReady(res, "Company applications"); return; }
        throw retryError;
      }
    }
    await companyModule.audit(db, {
      actor: input.email, action: "company-application-submitted",
      detail: { companyName: input.companyName, country: input.country },
    });
    sendJson(res, 200, {
      ok: true,
      message: "Thank you — your company application was received. The Super Admin will review it.",
    });
  }, { public: true });

  const listApplications = handler("GET", async ({ res }) => {
    let rows;
    try {
      rows = await db.select("company_applications", {
        order: { column: "created_at", ascending: false }, limit: 200,
      });
    } catch (error) {
      if (companyModule.isMissingSchemaError(error)) { schemaNotReady(res, "Company applications"); return; }
      throw error;
    }
    sendJson(res, 200, {
      ok: true,
      applications: (rows || []).map(companyModule.applicationView),
    });
  }, { superOnly: true, scope: false });

  const approveApplication = handler("POST", async ({ res, actor, body }) => {
    const applicationId = String(body.applicationId || "").trim();
    let rows = [];
    try {
      rows = applicationId
        ? await db.select("company_applications", { eq: { id: applicationId }, limit: 1 })
        : [];
    } catch (error) {
      if (companyModule.isMissingSchemaError(error)) { schemaNotReady(res, "Company applications"); return; }
      throw error;
    }
    const application = rows[0];
    if (!application || application.status !== "pending") {
      sendJson(res, 404, { ok: false, message: "No pending application was found." });
      return;
    }
    const plan = String(body.plan || "free").trim().toLowerCase();
    if (!companyModule.COMPANY_PLANS.includes(plan)) {
      sendJson(res, 400, { ok: false, message: "Plan must be one of: " + companyModule.COMPANY_PLANS.join(", ") + "." });
      return;
    }
    const result = await createCompanyWithAdmin(actor, {
      name: application.company_name,
      country: application.country,
      plan,
      adminDepartment: DEPARTMENTS.includes(application.department)
        ? application.department : undefined,
      adminEmail: application.email,
      adminName: application.applicant_name,
      adminPhone: application.phone,
    });
    if (!result.ok) {
      if (result.schema) { schemaNotReady(res, "Companies"); return; }
      sendJson(res, result.status || 400, { ok: false, message: result.message });
      return;
    }
    await db.update("company_applications", { id: application.id }, {
      status: "approved",
      reviewed_by: actor,
      reviewed_at: nowFn().toISOString(),
      company_id: result.company.id,
    });
    await companyModule.audit(db, {
      companyId: result.company.id, actor,
      action: "company-application-approved",
      detail: { applicationId: application.id, slug: result.company.slug },
    });
    sendJson(res, 200, {
      ok: true,
      company: companyModule.companyRowView(result.company),
      adminUser: result.adminUser ? publicProfile(result.adminUser) : null,
      tempPassword: result.tempPassword,
      tempExpiresAt: result.tempExpiresAt,
      message: "Application approved. Give the Company Admin temporary password to the applicant — it is shown only once.",
    });
  }, { superOnly: true, scope: false });

  const rejectApplication = handler("POST", async ({ res, actor, body }) => {
    const applicationId = String(body.applicationId || "").trim();
    let rows = [];
    try {
      rows = applicationId
        ? await db.select("company_applications", { eq: { id: applicationId }, limit: 1 })
        : [];
    } catch (error) {
      if (companyModule.isMissingSchemaError(error)) { schemaNotReady(res, "Company applications"); return; }
      throw error;
    }
    const application = rows[0];
    if (!application || application.status !== "pending") {
      sendJson(res, 404, { ok: false, message: "No pending application was found." });
      return;
    }
    await db.update("company_applications", { id: application.id }, {
      status: "rejected",
      reviewed_by: actor,
      reviewed_at: nowFn().toISOString(),
    });
    await companyModule.audit(db, {
      actor, action: "company-application-rejected",
      detail: { applicationId: application.id, companyName: application.company_name },
    });
    sendJson(res, 200, { ok: true, message: "Application rejected." });
  }, { superOnly: true, scope: false });

  // Support access: Super Admin requests, Company Admin consents.
  const requestSupportAccess = handler("POST", async ({ res, actor, body }) => {
    const companyId = String(body.companyId || "").trim();
    const row = companyId ? await companyModule.loadCompany(db, { id: companyId }) : null;
    if (!row || companyModule.isSquareSlug(row.slug)) {
      sendJson(res, 404, { ok: false, message: "That company was not found." });
      return;
    }
    const reason = String(body.reason || "").trim().slice(0, 500);
    if (!reason) {
      sendJson(res, 400, { ok: false, message: "Give a reason for the support access request." });
      return;
    }
    const durationHours = Math.min(24 * 7, Math.max(1, Number(body.durationHours) || 24));
    let grant;
    try {
      grant = await db.insert("support_access_grants", {
        company_id: row.id,
        requested_by: actor,
        reason,
        duration_hours: durationHours,
        status: "pending",
        created_at: nowFn().toISOString(),
        updated_at: nowFn().toISOString(),
      });
    } catch (error) {
      if (companyModule.isMissingSchemaError(error)) { schemaNotReady(res, "Support access"); return; }
      throw error;
    }
    await companyModule.audit(db, {
      companyId: row.id, actor, action: "support-access-requested",
      detail: { grantId: grant.id, reason, durationHours },
    });
    sendJson(res, 200, {
      ok: true,
      grant: companyModule.supportGrantView(grant),
      message: "Support access requested. The Company Admin must approve it before any private data can be viewed.",
    });
  }, { superOnly: true, scope: false });

  const listSupportAccess = handler("GET", async ({ res, panelActor }) => {
    let rows;
    try {
      rows = await db.select("support_access_grants", {
        order: { column: "created_at", ascending: false }, limit: 200,
      });
    } catch (error) {
      if (companyModule.isMissingSchemaError(error)) { schemaNotReady(res, "Support access"); return; }
      throw error;
    }
    let grants = rows || [];
    if (panelActor.kind === "company_admin") {
      grants = grants.filter((g) => String(g.company_id) === String(panelActor.scope.companyId || ""));
    }
    const now = nowFn();
    sendJson(res, 200, {
      ok: true,
      grants: grants.map((g) => ({
        ...companyModule.supportGrantView(g),
        active: companyModule.supportGrantIsActive(g, now),
      })),
    });
  }, { scope: false });

  const respondSupportAccess = handler("POST", async ({ res, actor, panelActor, body }) => {
    if (panelActor.kind !== "company_admin") {
      sendJson(res, 403, { ok: false, message: "Only the Company Admin can approve or reject support access for their company." });
      return;
    }
    const grantId = String(body.grantId || "").trim();
    let rows = [];
    try {
      rows = grantId
        ? await db.select("support_access_grants", { eq: { id: grantId }, limit: 1 })
        : [];
    } catch (error) {
      if (companyModule.isMissingSchemaError(error)) { schemaNotReady(res, "Support access"); return; }
      throw error;
    }
    const grant = rows[0];
    // Another company's grant is indistinguishable from missing.
    if (!grant || grant.status !== "pending"
      || String(grant.company_id) !== String(panelActor.scope.companyId || "")) {
      sendJson(res, 404, { ok: false, message: "No pending support access request was found." });
      return;
    }
    const approved = body.approved === true;
    const now = nowFn();
    const patch = approved
      ? {
        status: "approved",
        approved_by: actor,
        starts_at: now.toISOString(),
        expires_at: new Date(now.getTime()
          + (Number(grant.duration_hours) || 24) * 60 * 60 * 1000).toISOString(),
        updated_at: now.toISOString(),
      }
      : { status: "rejected", approved_by: actor, updated_at: now.toISOString() };
    const [saved] = await db.update("support_access_grants", { id: grant.id }, patch);
    await companyModule.audit(db, {
      companyId: grant.company_id, actor,
      action: approved ? "support-access-approved" : "support-access-rejected",
      detail: { grantId: grant.id, expiresAt: patch.expires_at || null },
    });
    sendJson(res, 200, {
      ok: true,
      grant: companyModule.supportGrantView(saved || { ...grant, ...patch }),
      message: approved
        ? "Support access approved for the requested time. It is audit-logged and expires automatically."
        : "Support access rejected.",
    });
  }, { scope: false });

  const revokeSupportAccess = handler("POST", async ({ res, actor, panelActor, body }) => {
    const grantId = String(body.grantId || "").trim();
    let rows = [];
    try {
      rows = grantId
        ? await db.select("support_access_grants", { eq: { id: grantId }, limit: 1 })
        : [];
    } catch (error) {
      if (companyModule.isMissingSchemaError(error)) { schemaNotReady(res, "Support access"); return; }
      throw error;
    }
    const grant = rows[0];
    const ownCompany = grant
      && String(grant.company_id) === String(panelActor.scope.companyId || "");
    if (!grant || (panelActor.kind === "company_admin" && !ownCompany)) {
      sendJson(res, 404, { ok: false, message: "That support access grant was not found." });
      return;
    }
    const [saved] = await db.update("support_access_grants", { id: grant.id }, {
      status: "revoked",
      updated_at: nowFn().toISOString(),
    });
    await companyModule.audit(db, {
      companyId: grant.company_id, actor, action: "support-access-revoked",
      detail: { grantId: grant.id },
    });
    sendJson(res, 200, {
      ok: true,
      grant: companyModule.supportGrantView(saved || { ...grant, status: "revoked" }),
      message: "Support access revoked.",
    });
  }, { scope: false });

  const auditLog = handler("GET", async ({ res, panelActor }) => {
    let rows;
    try {
      rows = await db.select("audit_log", {
        order: { column: "created_at", ascending: false }, limit: 500,
      });
    } catch (error) {
      if (companyModule.isMissingSchemaError(error)) { schemaNotReady(res, "Audit log"); return; }
      throw error;
    }
    let entries = rows || [];
    if (panelActor.kind === "company_admin") {
      entries = entries.filter((e) => String(e.company_id || "") === String(panelActor.scope.companyId || ""));
    }
    sendJson(res, 200, {
      ok: true,
      entries: entries.slice(0, 200).map((e) => ({
        id: e.id,
        companyId: e.company_id || null,
        actor: e.actor || "",
        action: e.action || "",
        detail: e.detail || {},
        createdAt: e.created_at || "",
      })),
    });
  }, { scope: false });

  // User Summary (Batch B2): who used the site today / this week
  // (last 7 days) / this month (last 30 days) / total, from
  // profiles.last_active_at, plus the anonymous guest calculator
  // counter. Super Admin sees everyone (free + all companies);
  // a Company Admin sees only their own company's users and no
  // guest counter. Salary is never online and never appears here.
  const userSummary = handler("GET", async ({ res, panelActor }) => {
    let profiles;
    try {
      // Direct select with the B1/B2 columns named: pre-migration
      // this fails and the panel gets the honest 503 naming the
      // SQL file instead of silently wrong counts.
      profiles = await db.select("profiles", {
        columns: "employee_id,full_name,email,phone,country,company,company_name,company_id,role,active,last_active_at,created_at",
        order: { column: "last_active_at", ascending: false },
        limit: 5000,
      });
    } catch (error) {
      sendJson(res, 503, {
        ok: false,
        message: "User Summary is not available yet. Run supabase/zbom-company-foundation.sql and then supabase/zbom-free-users-summary.sql in the Supabase SQL editor first.",
        ...supabaseDiag(error),
      });
      return;
    }
    const isSuper = panelActor.kind === "super_admin";
    let rows = (profiles || []).filter((row) => row.active !== false);
    if (!isSuper) {
      rows = rows.filter((row) => companyModule.rowMatchesScope(row, panelActor.scope));
    }
    // Company names for the list (Super Admin platform view).
    const companyNames = {};
    if (isSuper) {
      try {
        const companies = await db.select("companies", { columns: "id,name,slug" });
        for (const c of companies || []) companyNames[String(c.id)] = c.name || "";
      } catch (error) { /* names fall back to the profile fields */ }
    }
    const starts = summaryPeriodStarts(nowFn());
    const freeRows = rows.filter((row) => row.role === "free_user");
    const companyRows = rows.filter((row) => row.role !== "free_user");
    const periodCounts = (list) => ({
      today: countActiveSince(list, starts.today),
      week: countActiveSince(list, starts.week),
      month: countActiveSince(list, starts.month),
      total: list.length,
    });
    let guestUsage = null;
    let guestUsageAvailable = false;
    if (isSuper) {
      try {
        const guestRows = await db.select("guest_usage_daily", {
          order: { column: "usage_date", ascending: false }, limit: 400,
        });
        guestUsage = guestUsageTotals(guestRows, nowFn());
        guestUsageAvailable = true;
      } catch (error) {
        // Registered-user summary still works; the panel names the
        // SQL file for the guest counter.
        guestUsage = null;
        guestUsageAvailable = false;
      }
    }
    const users = rows
      .slice()
      .sort((a, b) => String(b.last_active_at || "").localeCompare(String(a.last_active_at || "")))
      .slice(0, 200)
      .map((row) => {
        const lastMs = Date.parse(String(row.last_active_at || ""));
        return {
          fullName: row.full_name || row.employee_id,
          email: row.email || (row.role === "free_user" ? row.employee_id : ""),
          employeeId: row.employee_id,
          company: row.role === "free_user"
            ? (row.company_name || "Free account")
            : (companyNames[String(row.company_id || "")]
              || row.company_name || row.company || "Square Fashions"),
          role: row.role || "standard_user",
          lastActiveAt: row.last_active_at || "",
          createdAt: row.created_at || "",
          activeToday: Number.isFinite(lastMs) && lastMs >= starts.today,
          activeThisWeek: Number.isFinite(lastMs) && lastMs >= starts.week,
          activeThisMonth: Number.isFinite(lastMs) && lastMs >= starts.month,
        };
      });
    sendJson(res, 200, {
      ok: true,
      scope: isSuper ? "all" : "company",
      periods: {
        today: "Today",
        week: "This Week (last 7 days)",
        month: "This Month (last 30 days)",
        total: "Total Registered",
      },
      registered: periodCounts(rows),
      freeUsers: periodCounts(freeRows),
      companyUsers: periodCounts(companyRows),
      guestUsage,
      guestUsageAvailable,
      guestUsageNote: isSuper && !guestUsageAvailable
        ? "Guest calculator counter is not available yet. Run supabase/zbom-free-users-summary.sql in the Supabase SQL editor first."
        : "",
      users,
      note: "Counts come from each account's last activity. Guest calculator use is counted anonymously per day — no guest identity is stored. The Main Admin sign-in itself is not counted here.",
    });
  }, { scope: false });

  // Message Backup (1.0.80): POST /api/admin/message-backup.
  // Super/Main Admin exports ALL companies (or one named company);
  // a Company Admin exports ONLY their own company — naming
  // another company answers the same 404 as a missing one, and the
  // conversation filter below is server-side, so cross-company
  // messages can never enter a Company Admin backup. Standard,
  // free and guest users never reach here (resolvePanelActor
  // answers 401). Every download is audit-logged. Attachment files
  // are listed by name/size only (see api/_message-backup.cjs).
  const messageBackupDownload = handler("POST", async ({ res, panelActor, body }) => {
    const options = messageBackup.parseBackupOptions(body, nowFn());
    if (!options.ok) {
      sendJson(res, 400, { ok: false, message: options.message });
      return;
    }
    const requestedId = String((body && body.companyId) || "").trim();
    const requestedSlug = normalizeId(body && body.companySlug);
    let scope = null; // null = all companies (Super Admin only)
    let scopeKind = "all";
    let companyLabel = "All companies";
    if (panelActor.kind === "company_admin") {
      if ((requestedId && String(requestedId) !== String(panelActor.scope.companyId || ""))
        || (requestedSlug && requestedSlug !== normalizeId(panelActor.scope.slug))) {
        sendJson(res, 404, { ok: false, message: "Not found." });
        return;
      }
      scope = panelActor.scope;
      scopeKind = "company";
      companyLabel = scope.name || "";
    } else if (requestedId || requestedSlug) {
      const row = await companyModule.loadCompany(db, {
        id: requestedId || undefined,
        slug: requestedSlug || undefined,
      });
      if (!row) {
        sendJson(res, 404, { ok: false, message: "Not found." });
        return;
      }
      scope = companyModule.scopeFromCompanyRow(row);
      scopeKind = "company";
      companyLabel = scope.name || row.name || "";
    }
    const loaded = await messageBackup.loadOnlineBackup(db, {
      options,
      selectConversations: async (allConvs) => {
        if (!scope) return allConvs || [];
        // Free-account chats (company_id NULL) must never enter a
        // company backup — they look like legacy Square rows to a
        // plain scope filter.
        const freeConvs = await messageBackup
          .freeAccountConversationIds(db, allConvs || []);
        return (allConvs || []).filter(
          (conv) => companyModule.rowMatchesScope(conv, scope)
            && !freeConvs.has(conv.id));
      },
    });
    const isSuper = panelActor.kind === "super_admin";
    const backup = messageBackup.buildBackup({
      meta: {
        source: "online",
        scope: scopeKind,
        scopeLabel: scopeKind === "all"
          ? "All companies (Super Admin backup)"
          : `Company backup: ${companyLabel}`,
        company: companyLabel,
        exportedBy: isSuper
          ? "Zakaria Alam Mithu (Super Admin)"
          : ((panelActor.profile && panelActor.profile.full_name)
            || panelActor.employeeId),
        exportedById: panelActor.employeeId,
      },
      options,
      conversations: loaded.conversations,
      truncated: loaded.truncated,
      scanTruncated: loaded.scanTruncated,
      optionsAvailable: loaded.optionsAvailable,
      now: nowFn(),
    });
    const file = await messageBackup.buildBackupFile(backup, options);
    await messageBackup.auditBackup(db, {
      actor: panelActor.actor,
      targetEmployeeId: panelActor.employeeId,
      companyId: scope ? scope.companyId : null,
      now: nowFn(),
      detail: {
        scope: scopeKind,
        company: companyLabel,
        companyId: scope ? (scope.companyId || "") : "",
        range: options.range,
        from: options.fromIso || "",
        to: options.toIso || "",
        format: options.format,
        messageCount: backup.counts.messages,
        conversationCount: backup.counts.conversations,
        truncated: backup.cap.truncated,
      },
    });
    messageBackup.sendDownload(res, {
      filename: messageBackup.backupFilename(
        "ZBOM-Message-Backup", options.format, nowFn()),
      contentType: file.contentType,
      buffer: file.buffer,
      truncated: backup.cap.truncated || backup.cap.scanTruncated,
    });
  }, { scope: false });

  async function panelMasterGate(res, panelActor, scope, masterKey, action) {
    if (panelActor.kind === "super_admin") return true;
    const moduleId = mastersModule.MASTER_MODULE_IDS[masterKey] || "administration";
    const { rules, grants } = await loadAccessRules(db, scope);
    const perm = await permissionsForProfile(db, scope, panelActor.profile, rules, grants);
    if (permissionsModule.can(perm.matrix, moduleId, action)) return true;
    sendJson(res, 403, {
      ok: false, code: "module-denied",
      message: "You do not have " + action + " permission for this module. Please contact the Admin.",
    });
    return false;
  }

  return {
    getState,
    listUsers,
    repairUser,
    createUser,
    removeUser,
    renewUser,
    setRole,
    subadminReview,
    getModuleAccess,
    setModuleAccess,
    getModuleGrants,
    setModuleGrants,
    getPermissions,
    setPermissions,
    previewPermissions,
    getDepartmentPermissions,
    setDepartmentPermissions,
    getCompanyModules,
    setCompanyModules,
    listRecoveryRequests,
    respondRecovery,
    listPasswordResets,
    respondPasswordReset,
    resetPassword,
    updateUser,
    renameDepartment,
    importStateDiff,
    importStateConfirm,
    exportUpdate,
    exportLog,
    listSessions,
    revokeSession,
    setDeviceLimit,
    activity,
    listCompanies,
    createCompany,
    updateCompany,
    submitApplication,
    listApplications,
    approveApplication,
    rejectApplication,
    requestSupportAccess,
    listSupportAccess,
    respondSupportAccess,
    revokeSupportAccess,
    auditLog,
    userSummary,
    messageBackup: messageBackupDownload,
    // Website shared masters (1.0.58, api/_masters.cjs). The handler()
    // wrapper enforces Main-Admin auth + body cap; saveMaster receives
    // the already-parsed body. Master sync bridge (1.0.59): sealed
    // export + office import route through the same dispatcher.
    // Batch D: panel master actions check the actor's allow-based
    // permission for that module+action (Super Admin bypasses;
    // Company Admin needs e.g. Dia upload Allow, granted per user).
    listMasters: handler("GET", async ({ req, res, scope }) => {
      await mastersModule.createMasterHandlers({ db, now: nowFn, logActivity }).listMasters(req, res, scope);
    }),
    saveMaster: (key) => handler("POST", async ({ req, res, actor, panelActor, body, scope }) => {
      if (!await panelMasterGate(res, panelActor, scope, key, "upload")) return;
      await mastersModule.createMasterHandlers({ db, now: nowFn, logActivity }).saveMaster(key)(req, res, actor, body, scope);
    }, mastersModule.MAX_MASTER_BYTES + 65536),
    exportSealedMaster: (key) => handler("POST", async ({ req, res, actor, panelActor, scope }) => {
      if (!await panelMasterGate(res, panelActor, scope, key, "download")) return;
      await mastersModule.createMasterHandlers({
        db, now: nowFn, logActivity, signUpdateFile, signingKeyPem, newFileId,
      }).exportSealedMaster(key)(req, res, actor, scope);
    }),
    importMasterDiff: (key) => handler("POST", async ({ req, res, actor, body, scope }) => {
      await mastersModule.createMasterHandlers({ db, now: nowFn, logActivity }).importMasterDiff(key)(req, res, actor, body, scope);
    }, mastersModule.MAX_MASTER_BYTES + 65536),
    importMasterConfirm: (key) => handler("POST", async ({ req, res, actor, panelActor, body, scope }) => {
      if (!await panelMasterGate(res, panelActor, scope, key, "upload")) return;
      await mastersModule.createMasterHandlers({ db, now: nowFn, logActivity }).importMasterConfirm(key)(req, res, actor, body, scope);
    }, mastersModule.MAX_MASTER_BYTES + 65536),
    clearMaster: (key) => handler("POST", async ({ req, res, actor, panelActor, scope }) => {
      if (!await panelMasterGate(res, panelActor, scope, key, "delete")) return;
      await mastersModule.createMasterHandlers({ db, now: nowFn, logActivity }).clearMaster(key)(req, res, actor, scope);
    }),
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


// ---------------------------------------------------------------------------
// Shared profile credential verification (Batch 5 desktop + 1.0.60 web).
// Unknown ID, inactive account, no server credential, and wrong password
// are indistinguishable (same 401 body, dummy PBKDF2 for timing). A
// used/expired temp password is only named when the entered password
// actually matches that temp hash; a live temp is marked used BEFORE
// any token is issued (use-once). Returns { ok:true, profile,
// mustChangePassword } or { ok:false, status, payload }.
// ---------------------------------------------------------------------------
async function verifyProfileCredential(db, employeeId, password, nowFn, logLabel) {
  let candidates = [];
  try {
    // Batch B1: the same Employee ID may exist in more than one
    // company. Every candidate is tried; the credential match
    // decides which company the session belongs to. Unknown ID,
    // inactive, no credential and wrong password stay
    // indistinguishable (same 401, dummy PBKDF2 for timing).
    // 1.0.92: the identifier may be the Employee ID, the text
    // username, or the email — all resolve to the same account.
    const rows = await findProfilesByIdentifier(db, employeeId);
    candidates = (rows || []).filter((row) => row && row.active !== false
      && (row.password_credential || row.temp_credential));
    // Account exists online but carries no credential yet (created
    // on an office PC, never synced): say so accurately instead of
    // blaming the password (user report 2026-12-13, ID 32002278
    // signed in on one computer, "Incorrect username or password"
    // on another). Unknown ID / wrong password stay generic.
    if (!candidates.length && (rows || []).some((row) => row && row.active !== false)) {
      return {
        ok: false, status: 401,
        payload: {
          ok: false, code: "account-not-synced",
          message: "This account is not synced for online sign-in yet. Sign in once on the computer where the account was created (with internet), or ask the Admin to reset the password from the Admin Panel.",
        },
      };
    }
  } catch (error) {
    console.log("ZBOM " + logLabel + " lookup failed: " + error.message);
    return { ok: false, status: 503, payload: { ok: false, message: "Online sign-in is not available right now. Please try again.", ...supabaseDiag(error) } };
  }
  if (!candidates.length) {
    hashPassword(password, "00000000000000000000000000000000");
    return { ok: false, status: 401, payload: DESKTOP_LOGIN_FAIL };
  }
  for (const profile of candidates) {
    if (profile.password_credential && auth.verifyPassword(password, profile.password_credential)) {
      return { ok: true, profile, mustChangePassword: false };
    }
  }
  for (const profile of candidates) {
    const temp = normalizeTempCredential(profile.temp_credential);
    if (!temp || !auth.verifyPassword(password, temp)) continue;
    if (temp.used) {
      return { ok: false, status: 401, payload: { ok: false, message: "This temporary password has already been used. Please ask the Main Admin for a new one." } };
    }
    if (temp.expiresAt && Date.parse(temp.expiresAt) <= nowFn().getTime()) {
      return { ok: false, status: 401, payload: { ok: false, message: "This temporary password has expired. Please ask the Main Admin for a new one." } };
    }
    const usedTemp = { ...temp, used: true, usedAt: nowFn().toISOString() };
    try {
      await companyModule.updateRows(
        db, "profiles",
        profile.id ? { id: profile.id } : { employee_id: profile.employee_id },
        {
          temp_credential: usedTemp,
          updated_at: nowFn().toISOString(),
          updated_by: employeeId,
        });
    } catch (error) {
      console.log("ZBOM " + logLabel + " temp mark-used failed: " + error.message);
      return { ok: false, status: 503, payload: { ok: false, message: "Online sign-in is not available right now. Please try again.", ...supabaseDiag(error) } };
    }
    return { ok: true, profile, mustChangePassword: true };
  }
  return { ok: false, status: 401, payload: DESKTOP_LOGIN_FAIL };
}

// Best-effort last_active_at stamp (User Summary, Batch B2). Never
// blocks sign-in; pre-migration the column does not exist and the
// schema-tolerant update simply drops it.
async function touchLastActive(db, profile, nowFn) {
  if (!db || !profile) return;
  try {
    await companyModule.updateRows(
      db, "profiles",
      profile.id ? { id: profile.id } : { employee_id: normalizeId(profile.employee_id) },
      { last_active_at: nowFn().toISOString() });
  } catch (error) {
    console.log("ZBOM last-active stamp failed: " + error.message);
  }
}

// Desktop validity view (validityForAccount shape, minus clock-rollback:
// the server clock is the authority online). Expired users still sign
// in; file/data work is gated, mirroring the office desktop.
function validityViewFor(profile, nowFn) {
  const validUntil = (profile && profile.valid_until) || "";
  const expiresMs = Date.parse(String(validUntil || ""));
  const expired = Number.isFinite(expiresMs) && nowFn().getTime() >= expiresMs;
  return {
    hasAccount: true,
    valid: !expired,
    expired,
    validUntil: validUntil || "",
    daysLeft: Number.isFinite(expiresMs)
      ? Math.max(0, Math.ceil((expiresMs - nowFn().getTime()) / (24 * 60 * 60 * 1000)))
      : 0,
    isMainAdmin: false,
  };
}

// Remembered-session invalidation (1.0.92): a 30-day remembered token
// dies when the password changed/was reset after it was issued, the
// account is disabled (checked by callers), or validity expired.
function rememberedSessionInvalid(payload, profile, nowFn) {
  if (!payload || payload.rem !== true) return false;
  const changedMs = Date.parse(String((profile && profile.password_changed_at) || ""));
  if (Number.isFinite(changedMs) && typeof payload.iat === "number"
    && payload.iat < changedMs) return true;
  if (profile && profile.role !== "free_user") {
    const validity = validityViewFor(profile, nowFn || (() => new Date()));
    if (validity.expired) return true;
  }
  return false;
}
function mainAdminTokenInvalid(payload, config) {
  return Boolean(payload && payload.pwd && config && config.credential
    && payload.pwd !== auth.credentialFingerprint(config.credential));
}

// Single-device sign-in registration (1.0.96). Best-effort by
// design: a registry failure must never break a valid sign-in —
// the token then simply carries no sid (legacy behaviour) and
// enforcement resumes at the next successful registration.
async function registerSignInSession(db, opts) {
  try {
    const device = sessionsModule.deviceFromBody(opts.body, opts.surface);
    const remember = opts.remember === true;
    const ttl = remember ? auth.REMEMBER_TTL_MS : auth.SESSION_TTL_MS;
    const result = await sessionsModule.registerSession(db, {
      employeeId: opts.employeeId,
      fullName: opts.fullName || "",
      companyId: opts.companyId || null,
      deviceId: device.deviceId,
      deviceName: device.deviceName,
      deviceType: device.deviceType,
      surface: opts.surface,
      remember,
      limit: opts.limit,
      expiresAt: new Date(Date.now() + ttl).toISOString(),
    });
    return { sessionId: result.sessionId, deviceId: device.deviceId || null };
  } catch (error) {
    console.log("ZBOM session registration failed: " + error.message);
    return { sessionId: null, deviceId: null };
  }
}

function departmentSlug(department) {
  return String(department || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

// Desktop effectiveModuleAccess mirror: grant modules (materials,
// diaWiseSummary) are default-locked, grant-only; every other module
// is open unless denied for the user or their department (slug keys).
// Main Admin is never denied. Salary grant ids are field-level and
// have no web effect (salary never leaves the office) — they are not
// part of this map, exactly as on desktop.
const GRANT_LOCKED_MODULE_IDS = ["materials", "diaWiseSummary"];
// Public calculator modules (Batch B2): the only modules a guest
// (7-day trial) or a free user (permanent) may open. The header
// Calculator popup is client-side and needs no module id.
const CALCULATOR_MODULE_IDS = [
  "productionCalculation", "ydStripeCalculator", "fleeceCalculation",
];
function calculatorOnlyModuleAccess() {
  return Object.fromEntries(MODULE_ACCESS_MODULE_IDS.map((id) => [
    id, CALCULATOR_MODULE_IDS.includes(id),
  ]));
}
function effectiveModuleAccess(rules, grants, employeeId, department, isMainAdmin) {
  const userDenies = (rules && rules.user_denies) || {};
  const departmentDenies = (rules && rules.department_denies) || {};
  const grantMap = (grants && grants.grants) || {};
  const id = normalizeId(employeeId);
  const slug = departmentSlug(department);
  const map = {};
  for (const moduleId of MODULE_ACCESS_MODULE_IDS) {
    if (isMainAdmin) { map[moduleId] = true; continue; }
    if (GRANT_LOCKED_MODULE_IDS.includes(moduleId)) {
      const list = Array.isArray(grantMap[moduleId]) ? grantMap[moduleId].map(normalizeId) : [];
      map[moduleId] = Boolean(id) && list.includes(id);
    } else {
      const deniedForUser = Array.isArray(userDenies[id]) && userDenies[id].includes(moduleId);
      const deniedForDept = Boolean(slug) && Array.isArray(departmentDenies[slug])
        && departmentDenies[slug].includes(moduleId);
      map[moduleId] = !(deniedForUser || deniedForDept);
    }
  }
  return map;
}

function heldGrants(grants, employeeId) {
  const grantMap = (grants && grants.grants) || {};
  const id = normalizeId(employeeId);
  if (!id) return [];
  // Only the two module grants: salary grant ids have no web effect
  // and salary must never be referenced in a web response.
  return GRANT_LOCKED_MODULE_IDS.filter((moduleId) =>
    Array.isArray(grantMap[moduleId]) && grantMap[moduleId].map(normalizeId).includes(id));
}

// Web renderer access object for a signed-in regular user, mirroring
// desktop getCurrentAccess + the parity Batch A extras (validity,
// deniedModules, grants). departments: manage_all_data roles see all
// departments, everyone else their own (desktop rule).
function webAccessForProfile(profile, moduleAccess, grants, nowFn, scope, modulePermissions) {
  const role = auth.normalizeRole(profile.role || "standard_user");
  const department = profile.department || "";
  const validity = validityViewFor(profile, nowFn);
  return {
    username: profile.employee_id,
    textUsername: profile.username || "",
    employeeId: profile.employee_id,
    fullName: profile.full_name || profile.employee_id,
    designation: profile.designation || "",
    department,
    company: profile.company || "",
    email: profile.email || "",
    phone: profile.phone || "",
    country: profile.country || "",
    companyName: profile.company_name || "",
    mobile: profile.mobile || "",
    telephone: profile.telephone || "",
    role,
    // Batch B1: the access object carries the user's company (null
    // for a free user). Departments: Square manage_all_data roles
    // see the Square list; another company sees its own department
    // (its departments master is per-company); free users none.
    companyInfo: scope ? companyModule.companyView(scope) : null,
    isCompanyAdmin: role === "company_admin",
    isFreeUser: role === "free_user",
    departments: role === "free_user" ? []
      : auth.permissionsForRole(role).includes("manage_all_data")
        && (!scope || scope.isSquare)
        ? DEPARTMENTS.slice()
        : (department ? [department] : []),
    allDepartments: (!scope || scope.isSquare) ? DEPARTMENTS.slice() : (department ? [department] : []),
    subAdmins: [],
    permissions: auth.permissionsForRole(role),
    // Batch D: effective allow-based matrix (module x action) for
    // UI hide/disable. Server gates re-check every action; this
    // copy is display-only. Salary is never in the matrix.
    modulePermissions: modulePermissions || null,
    passwordSet: profile.password_set === true,
    validUntil: validity.validUntil,
    validity,
    deniedModules: MODULE_ACCESS_MODULE_IDS.filter((id) => moduleAccess[id] === false
      && !GRANT_LOCKED_MODULE_IDS.includes(id)),
    grants: heldGrants(grants, profile.employee_id),
    sessionTimeoutMinutes: auth.SESSION_TTL_MS / 60000,
    rememberDays: 7,
  };
}

async function loadAccessRules(db, scope) {
  const effective = scope || companyModule.squareScope(null);
  const [accessRows, grantRows] = await Promise.all([
    companyModule.selectRows(db, "module_access", {}),
    companyModule.selectRows(db, "module_grants", {}),
  ]);
  // One rule set per company; another company's rules are never
  // applied here, and a company with no saved rules gets the empty
  // set (grant modules stay locked, the rest open — Batch D makes
  // this allow-based).
  return {
    rules: (accessRows || []).find((r) => companyModule.rowMatchesScope(r, effective))
      || { user_denies: {}, department_denies: {} },
    grants: (grantRows || []).find((r) => companyModule.rowMatchesScope(r, effective))
      || { grants: {} },
  };
}

// Batch D: effective allow-based matrix for a profile. Legacy
// deny/grant state is folded in by the engine (migration mapping in
// api/_permissions.cjs), so pre-SQL (available:false, no rows) the
// matrix reproduces exactly the pre-D access.
async function permissionsForProfile(db, scope, profile, rules, grants) {
  const state = scope && scope.isFree
    ? { available: false, userRows: [], departmentRows: [], companySettings: [] }
    : await permissionsModule.loadPermissionState(db, scope);
  const matrix = permissionsModule.effectivePermissions({
    role: auth.normalizeRole(profile.role || "standard_user"),
    employeeId: profile.employee_id,
    departments: profile.department ? [profile.department] : [],
    closed: Boolean(scope && scope.closed),
    isFree: Boolean(scope && scope.isFree),
    userRows: state.userRows,
    departmentRows: state.departmentRows,
    companySettings: state.companySettings,
    legacy: {
      userDenies: (rules && rules.user_denies) || {},
      departmentDenies: (rules && rules.department_denies) || {},
      grants: (grants && grants.grants) || {},
    },
  });
  return { matrix, available: state.available };
}
function moduleAccessFromPermissions(matrix) {
  return Object.fromEntries(MODULE_ACCESS_MODULE_IDS.map((id) => [
    id, permissionsModule.can(matrix, id, "view"),
  ]));
}
function mainAdminPermissions() {
  return permissionsModule.effectivePermissions({ isMainAdmin: true });
}

// Resolve the caller's web session for data endpoints (state, masters,
// materials). Kinds: "main_admin" (env token), "web_user" (profile
// token, profile re-read so removal/role/deny changes apply at once),
// "guest" (no/invalid token, or profile gone/inactive — since
// 1.0.65 a guest session reaches only the public calculators, so
// falling back to guest never widens access). Throws only on
// database failure; the caller decides whether that is a 503 (signed-in) or guest fallback.
async function resolveWebSession(db, req, nowFn = () => new Date(), opts = {}) {
  const header = String((req.headers && req.headers.authorization) || "");
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  const config = auth.loadAdminConfig();
  if (!token || !config.secret) return { kind: "guest" };
  // Master propagation (1.0.100): the desktop app polls/publishes
  // masters with its desktop_user token. Only the master endpoints
  // opt in (opts.allowDesktopToken) — /api/state and the browser
  // surfaces keep refusing desktop tokens exactly as before. The
  // profile, company scope, permissions and single-device checks
  // below are identical, so this never widens what the user may see.
  const desktopPayload = opts.allowDesktopToken
    ? auth.verifyDesktopToken(token, config.secret) : null;
  if (desktopPayload && isMainAdminId(normalizeId(desktopPayload.u))) {
    if (db && desktopPayload.sid) {
      const adminSessionCheck = await sessionsModule.checkSession(db, desktopPayload, nowFn());
      if (!adminSessionCheck.ok) {
        return { kind: "guest", sessionRevoked: true, revokeMessage: adminSessionCheck.message };
      }
    }
    const moduleAccess = effectiveModuleAccess(null, null, "31001625", "", true);
    let scope = companyModule.squareScope(null);
    if (db) scope = companyModule.squareScope(await companyModule.loadSquareCompany(db));
    const access = auth.adminAccess(config.username);
    access.company = companyModule.companyView(scope);
    access.modulePermissions = mainAdminPermissions();
    return {
      kind: "main_admin", tokenKind: "desktop_user",
      employeeId: "31001625", access, scope,
      company: companyModule.companyView(scope),
      moduleAccess, modulePermissions: access.modulePermissions,
      lockedModules: [],
      validity: { hasAccount: true, valid: true, expired: false, validUntil: "", daysLeft: 0, isMainAdmin: true },
    };
  }
  const adminPayload = auth.verifyTokenPayload(token, config.secret);
  const adminUsername = adminPayload && !mainAdminTokenInvalid(adminPayload, config)
    ? adminPayload.u : null;
  if (adminUsername && adminUsername.toLowerCase() === config.username) {
    // Single-device registry (1.0.96): Main Admin sessions are
    // registered for visibility and can be force-logged-out from
    // the panel, but are never auto-revoked by another sign-in.
    if (db && adminPayload.sid) {
      const adminSessionCheck = await sessionsModule.checkSession(db, adminPayload, nowFn());
      if (!adminSessionCheck.ok) {
        return { kind: "guest", sessionRevoked: true, revokeMessage: adminSessionCheck.message };
      }
    }
    const moduleAccess = effectiveModuleAccess(null, null, "31001625", "", true);
    // Super Admin session scope is Square Fashions. Other
    // companies' private data is reachable only through the panel
    // with an approved support-access grant — never through the
    // regular data endpoints.
    let scope = companyModule.squareScope(null);
    if (db) {
      scope = companyModule.squareScope(await companyModule.loadSquareCompany(db));
    }
    const access = auth.adminAccess(config.username);
    access.company = companyModule.companyView(scope);
    access.modulePermissions = mainAdminPermissions();
    return {
      kind: "main_admin", tokenKind: "main_admin",
      employeeId: "31001625",
      access,
      scope,
      company: companyModule.companyView(scope),
      moduleAccess,
      modulePermissions: access.modulePermissions,
      lockedModules: [],
      validity: { hasAccount: true, valid: true, expired: false, validUntil: "", daysLeft: 0, isMainAdmin: true },
    };
  }
  const payload = auth.verifyWebToken(token, config.secret) || desktopPayload;
  if (!payload) return { kind: "guest" };
  const employeeId = normalizeId(payload.u);
  const rows = await companyModule.selectRows(db, "profiles", {
    eq: { employee_id: employeeId },
  });
  const profile = companyModule.pickProfileCandidate(rows, payload.cid);
  if (!profile || profile.active === false) return { kind: "guest" };
  if (rememberedSessionInvalid(payload, profile, nowFn)) return { kind: "guest" };
  // Single-device enforcement (1.0.96): revoked session = guest
  // (data gates 401) + a flag so /api/state can tell the client to
  // show "Your account was signed in on another computer."
  const sessionCheck = await sessionsModule.checkSession(db, payload, nowFn());
  if (!sessionCheck.ok) {
    return { kind: "guest", sessionRevoked: true, revokeMessage: sessionCheck.message };
  }
  const scope = await companyModule.scopeForProfile(db, profile);
  const { rules, grants } = scope.isFree
    ? { rules: { user_denies: {}, department_denies: {} }, grants: { grants: {} } }
    : await loadAccessRules(db, scope);
  const perm = await permissionsForProfile(db, scope, profile, rules, grants);
  const modulePermissions = perm.matrix;
  let moduleAccess = moduleAccessFromPermissions(modulePermissions);
  if (scope.isFree) {
    // Free users (Batch B2): the public calculators stay open
    // permanently; every private module is closed (moduleDataGate
    // also refuses free users on every private API).
    moduleAccess = calculatorOnlyModuleAccess();
  } else if (scope.closed) {
    // Closed company: no private module opens.
    moduleAccess = Object.fromEntries(
      MODULE_ACCESS_MODULE_IDS.map((id) => [id, false]));
  }
  // User Summary (Batch B2): stamp last_active_at on activity, at
  // most once an hour per user so data calls stay cheap. Best
  // effort — touchLastActive never throws.
  const lastActiveMs = Date.parse(String(profile.last_active_at || ""));
  if (!Number.isFinite(lastActiveMs)
    || nowFn().getTime() - lastActiveMs > 60 * 60 * 1000) {
    await touchLastActive(db, profile, nowFn);
  }
  return {
    // Temporary-password token (1.0.66): scoped to password change
    // only. Data gates refuse this kind; /api/state treats it as
    // guest; only web-change-password accepts the token itself.
    kind: payload.mustChangePassword === true ? "must_change_password" : "web_user",
    tokenKind: desktopPayload ? "desktop_user" : "web_user",
    employeeId,
    profile,
    scope,
    company: companyModule.companyView(scope),
    mustChangePassword: payload.mustChangePassword === true,
    access: webAccessForProfile(profile, moduleAccess, grants, nowFn, scope, modulePermissions),
    moduleAccess,
    modulePermissions,
    permissionsAvailable: perm.available,
    lockedModules: GRANT_LOCKED_MODULE_IDS.filter((id) => moduleAccess[id] === false),
    validity: validityViewFor(profile, nowFn),
  };
}

// Server-side data gate for a module, mirroring desktop IPC gates.
// Returns null when allowed, or { status, payload } to send.
// Access Management Batch A1 (1.0.65): guests get ONLY the public
// calculators, which need no private API — every private module is
// 401 for guest/no-token/invalid-token, so signing out can never
// widen access (sign-out bypass closed). Signed-in users get the
// full desktop rule: expired validity blocks data work, grant
// modules need a grant, denied modules are withheld. Main Admin is
// never gated. Salary has no web gate because salary is never
// online for anyone, Main Admin included.
function moduleDataGate(session, moduleId, label, action = "view") {
  if (session && session.kind === "main_admin") return null;
  // Knitting Team admin-only (1.0.115 user spec): upload/edit/download/
  // delete of team data + photos is Admin only at API level too,
  // whatever the permission matrix says. View stays permission-based.
  if (moduleId === "subcontractStatus" && action !== "view") {
    const role = session && session.access && session.access.role;
    if (!["admin", "main_admin", "company_admin"].includes(role)) {
      return { status: 403, payload: { ok: false, code: "admin-only", message: "Access Restricted. Admin only can upload or download Subcontract Status data." } };
    }
  }
  if (moduleId === "manpower" && action !== "view") {
    const role = session && session.access && session.access.role;
    if (!["admin", "main_admin", "company_admin"].includes(role)) {
      return { status: 403, payload: { ok: false, code: "admin-only", message: "Access Restricted. Admin only can upload or download Knitting Team data and photos." } };
    }
  }
  if (!session || session.kind === "guest") {
    return {
      status: 401,
      payload: {
        ok: false, code: "sign-in-required",
        message: "Sign in to access " + (label || moduleId) + ".",
      },
    };
  }
  if (session.kind === "must_change_password" || session.mustChangePassword) {
    return {
      status: 403,
      payload: {
        ok: false, code: "must-change-password",
        message: "Please set a new password first — a temporary-password sign-in can only change the password.",
      },
    };
  }
  if (session.scope && session.scope.isFree) {
    return {
      status: 403,
      payload: {
        ok: false, code: "free-user",
        message: "Free accounts can use the calculators. Apply for a company workspace to access company data.",
      },
    };
  }
  if (session.scope && session.scope.closed) {
    return {
      status: 403,
      payload: {
        ok: false, code: "company-closed",
        message: "This company workspace is closed. Please contact the Super Admin.",
      },
    };
  }
  if (session.validity && session.validity.expired) {
    return {
      status: 403,
      payload: {
        ok: false, code: "account-expired", accountExpired: true,
        message: "Your Account Validity Has Expired! Please request the Admin to renew your account access.",
      },
    };
  }
  // Batch D: the allow-based matrix decides per action. Sessions
  // built without a matrix (legacy/unit shapes) fall back to the
  // view map for view, and deny other actions only when view is
  // denied — role gates elsewhere still apply.
  const matrix = session.modulePermissions
    || (session.access && session.access.modulePermissions) || null;
  const denied = matrix
    ? !permissionsModule.can(matrix, moduleId, action)
    : Boolean(session.moduleAccess && session.moduleAccess[moduleId] === false);
  if (denied) {
    if (GRANT_LOCKED_MODULE_IDS.includes(moduleId)) {
      return {
        status: 403,
        payload: {
          ok: false, code: "access-denied",
          message: "Access Denied! You are not authorized to access this module. Please contact the Admin to request access.",
        },
      };
    }
    return {
      status: 403,
      payload: {
        ok: false, code: "module-denied",
        message: action === "view"
          ? "Access to " + (label || moduleId) + " is disabled by the Admin."
          : "You do not have " + action + " permission for " + (label || moduleId) + ". Please contact the Admin.",
      },
    };
  }
  return null;
}

function createDesktopLoginHandlers(deps = {}) {
  const db = deps.db;
  const nowFn = deps.now || (() => new Date());
  const ipLimiter = deps.ipLimiter || createLoginLimiter({ maxFailures: 10, windowMs: 15 * 60 * 1000 });
  const accountLimiter = deps.accountLimiter || createLoginLimiter({ maxFailures: 10, windowMs: 15 * 60 * 1000 });

  async function logActivity(actor, action, targetEmployeeId, detail, scope) {
    try {
      await companyModule.insertRow(db, "user_activity", {
        actor, action, target_employee_id: targetEmployeeId || null,
        detail: detail || {}, company_id: scope ? scope.companyId : null,
        at: nowFn().toISOString(),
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
      const mainSession = await registerSignInSession(db, {
        employeeId: "31001625", fullName: "Zakaria Alam Mithu",
        body, surface: "desktop", remember: body.rememberMe === true,
        limit: 999,
      });
      const token = auth.issueDesktopToken("31001625", config.secret, {
        remember: body.rememberMe === true,
        sessionId: mainSession.sessionId, deviceId: mainSession.deviceId,
      });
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

    if (!db) { fail(); return; }
    const verified = await verifyProfileCredential(db, employeeId, password, nowFn, "desktop-login");
    if (!verified.ok) {
      if (verified.status === 401) fail(verified.payload);
      else sendJson(res, verified.status, verified.payload);
      return;
    }
    const profile = verified.profile;
    const mustChangePassword = verified.mustChangePassword;
    const scope = await companyModule.scopeForProfile(db, profile);
    // The office desktop is Square Fashions single-company (B1):
    // another company's account (or a free account) cannot sign in
    // to it online — indistinguishable from a wrong password.
    if (!scope.isSquare) { fail(); return; }

    const deviceSession = await registerSignInSession(db, {
      employeeId: profile.employee_id, fullName: profile.full_name || "",
      companyId: scope.companyId, body, surface: "desktop",
      remember: body.rememberMe === true,
      limit: sessionsModule.deviceLimitFor(profile),
    });
    const token = auth.issueDesktopToken(profile.employee_id, config.secret, {
      mustChangePassword,
      remember: body.rememberMe === true,
      companyId: scope.companyId,
      companySlug: scope.slug,
      sessionId: deviceSession.sessionId, deviceId: deviceSession.deviceId,
    });
    if (!token) { fail(); return; }
    ipLimiter.recordSuccess(ip);
    accountLimiter.recordSuccess(employeeId);
    await touchLastActive(db, profile, nowFn);
    await logActivity(employeeId, "desktop-online-login", employeeId, { mustChangePassword }, scope);
    sendJson(res, 200, {
      ok: true,
      token,
      mustChangePassword,
      profile: publicProfile(profile),
      validity: validityView(profile),
    });
  };

  // LAN -> online credential sync (1.0.96). An account created on
  // an office PC lives on the LAN share; another PC that cannot
  // read the share verifies online, so the hashed credential must
  // exist online too. The desktop sends the LAN salt+hash plus the
  // password once over TLS; the server proves the password matches
  // the supplied hash, stores ONLY the hash, and never overwrites
  // an existing online credential with a different one.
  const desktopSyncCredential = async (req, res) => {
    if (req.method !== "POST") {
      res.writeHead(405, { Allow: "POST" });
      res.end("Method Not Allowed");
      return;
    }
    const ip = clientIp(req);
    const body = await readJsonBody(req, 16384);
    const employeeId = normalizeId(body && (body.employeeId || body.username));
    const password = String((body && body.password) || "");
    const credential = body && body.passwordCredential;
    const credentialOk = credential
      && /^[0-9a-f]{32}$/i.test(String(credential.salt || ""))
      && /^[0-9a-f]{64}$/i.test(String(credential.hash || ""));
    if (!body || !employeeId || isMainAdminId(employeeId) || !password || !credentialOk
      || !auth.verifyPassword(password, credential)) {
      ipLimiter.recordFailure(ip);
      sendJson(res, 400, { ok: false, message: "Credential sync could not be verified." });
      return;
    }
    if (ipLimiter.isBlocked(ip) || accountLimiter.isBlocked(employeeId)) {
      sendJson(res, 429, { ok: false, message: "Too many attempts. Please wait 15 minutes and try again." });
      return;
    }
    if (!db) {
      sendJson(res, 503, { ok: false, message: "Online sign-in is not available right now. Please try again." });
      return;
    }
    const profileInput = (body && body.profile) || {};
    let rows;
    try {
      rows = await findProfilesByIdentifier(db, employeeId);
    } catch (error) {
      sendJson(res, 503, { ok: false, message: "Online sign-in is not available right now. Please try again.", ...supabaseDiag(error) });
      return;
    }
    const square = await companyModule.loadSquareCompany(db).catch(() => null);
    const squareScope = companyModule.squareScope(square);
    const existing = (rows || []).find((row) =>
      [row.employee_id, row.windowsUsername].some(
        (v) => normalizeId(v) === employeeId)
      && companyModule.rowMatchesScope(row, squareScope))
      || (rows || []).find((row) => normalizeId(row.employee_id) === employeeId);
    const nowIso = nowFn().toISOString();
    if (existing && existing.active === false) {
      sendJson(res, 403, {
        ok: false, code: "account-inactive",
        message: "This account is not active online. Please contact the Admin.",
      });
      return;
    }
    if (existing && existing.password_credential) {
      if (auth.verifyPassword(password, existing.password_credential)) {
        // 1.0.97: a matching credential on a free/legacy/no-company
        // row used to return "already synced" while the account stayed
        // invisible in the Admin Panel and scoped wrong at sign-in.
        // Convert it into Square Fashions now (password proof above is
        // the authority). Another company's row is never converted.
        const inSquare = companyModule.rowMatchesScope(existing, squareScope);
        if (!inSquare && existing.company_id) {
          sendJson(res, 409, {
            ok: false, code: "other-company",
            message: "This account belongs to another company online. Please contact the Admin.",
          });
          return;
        }
        if (!inSquare || existing.role === "free_user") {
          try {
            await companyModule.updateRows(db, "profiles",
              existing.id ? { id: existing.id } : { employee_id: existing.employee_id },
              {
                company_id: squareScope.companyId,
                role: existing.role === "free_user" ? "standard_user" : (existing.role || "standard_user"),
                active: true,
                password_set: true,
                updated_at: nowIso,
                updated_by: employeeId,
              });
          } catch (error) {
            sendJson(res, 503, { ok: false, message: "Online sign-in is not available right now. Please try again.", ...supabaseDiag(error) });
            return;
          }
          await logActivity(employeeId, "desktop-credential-synced", employeeId, { converted: true }, squareScope);
        }
        ipLimiter.recordSuccess(ip);
        sendJson(res, 200, { ok: true, alreadySynced: true, message: "Account is already synced for online sign-in." });
        return;
      }
      // Never overwrite a different online credential from a LAN
      // claim — that would be an account-takeover path.
      sendJson(res, 409, {
        ok: false, code: "credential-differs",
        message: "The online password for this account is different from the office password. Sign in with the online password, or ask the Admin to reset it from the Admin Panel.",
      });
      return;
    }
    const fields = {
      full_name: String(profileInput.fullName || (existing && existing.full_name) || employeeId).slice(0, 120),
      username: normalizeId(profileInput.username || (existing && existing.username) || ""),
      mobile: String(profileInput.mobile || (existing && existing.mobile) || "").slice(0, 40),
      telephone: String(profileInput.telephone || (existing && existing.telephone) || "").slice(0, 40),
      designation: String(profileInput.designation || (existing && existing.designation) || "").slice(0, 80),
      department: DEPARTMENTS.includes(profileInput.department)
        ? profileInput.department
        : ((existing && existing.department) || "Circular Knitting"),
      company: String(profileInput.company || (existing && existing.company) || "SFLFU").slice(0, 80),
      company_id: squareScope.companyId,
      role: existing && existing.role && existing.role !== "free_user" ? existing.role : "standard_user",
      active: true,
      password_credential: { salt: String(credential.salt), hash: String(credential.hash) },
      password_set: true,
      password_changed_at: nowIso,
      updated_at: nowIso,
      updated_by: employeeId,
    };
    try {
      if (existing) {
        await companyModule.updateRows(db, "profiles",
          existing.id ? { id: existing.id } : { employee_id: existing.employee_id },
          fields);
      } else {
        await companyModule.insertRow(db, "profiles", {
          employee_id: employeeId,
          role: "standard_user",
          active: true,
          company_id: squareScope.companyId,
          valid_until: profileInput.validUntil || addMonthsToDate(nowFn(), VALIDITY_DEFAULT_MONTHS).toISOString(),
          request_status: "none",
          sub_admin_requested: false,
          requested_department: "",
          temp_credential: null,
          created_at: nowIso,
          ...fields,
        });
      }
    } catch (error) {
      sendJson(res, 503, { ok: false, message: "Online sign-in is not available right now. Please try again.", ...supabaseDiag(error) });
      return;
    }
    ipLimiter.recordSuccess(ip);
    accountLimiter.recordSuccess(employeeId);
    await logActivity(employeeId, "desktop-credential-synced", employeeId, {}, squareScope);
    sendJson(res, 200, {
      ok: true, synced: true,
      message: "Account synced — it can now sign in on other computers too.",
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
    if (!db) {
      sendJson(res, 503, { ok: false, message: "Online sign-in is not available right now. Please try again." });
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
      const rows = await companyModule.selectRows(db, "profiles", { eq: { employee_id: employeeId } });
      profile = companyModule.pickProfileCandidate(rows, payload.cid);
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
    const scope = await companyModule.scopeForProfile(db, profile);
    try {
      await companyModule.updateRows(
        db, "profiles",
        profile.id ? { id: profile.id } : { employee_id: employeeId },
        {
          password_credential: credential,
          password_changed_at: nowIso,
          password_set: true,
          temp_credential: null,
          updated_at: nowIso,
          updated_by: employeeId,
        });
      // Queue the same credential for the office share so the new
      // password also works at the office once the next sealed update
      // file is applied there (set-password op, Batch 5). Square
      // scope only — another company's credential never enters the
      // Square sealed file.
      if (scope.isSquare) {
        await companyModule.insertRow(db, "pending_ops", {
          op: { type: "set-password", employeeId, passwordCredential: credential },
          created_at: nowIso,
          created_by: employeeId,
          exported_file_id: null,
          company_id: scope.companyId,
        });
      }
    } catch (error) {
      console.log("ZBOM desktop-change-password save failed: " + error.message);
      sendJson(res, 503, { ok: false, message: "The new password could not be saved online. Please try again." });
      return;
    }
    await logActivity(employeeId, "desktop-online-password-changed", employeeId, {}, scope);
    sendJson(res, 200, { ok: true, message: "Password updated. Use the new password for online and office sign-in." });
  };

  return { desktopLogin, desktopChangePassword, desktopSyncCredential };
}



// ---------------------------------------------------------------------------
// Free registration + guest usage + User Summary (1.0.68, Batch B2).
//
// Free account: profiles row with role 'free_user', company_id NULL,
// employee_id = email. Calculators permanently, no company data
// (moduleDataGate), Messages to the Main Admin only (directory in
// api/_messages.cjs), company application link in the UI. There is
// deliberately NO email verification (choice, stated in the UI):
// the email is the sign-in ID and the password is PBKDF2-hashed
// exactly like every other account. Every registration failure —
// invalid field, weak password, duplicate email/ID, reserved admin
// email — returns the SAME message, so the endpoint cannot be used
// to probe whether an account exists. Rate-limited per IP.
// ---------------------------------------------------------------------------
const FREE_REGISTER_FAIL = {
  ok: false,
  message: "Registration could not be completed. Please check your name, email and password (at least 6 characters) — if you already have an account, sign in instead.",
};
const FREE_SCHEMA_MESSAGE = "Free registration is not available yet. Run supabase/zbom-company-foundation.sql and then supabase/zbom-free-users-summary.sql in the Supabase SQL editor first.";

function validateFreeRegistration(body) {
  const input = {
    fullName: String((body && (body.fullName || body.name)) || "").trim().slice(0, 120),
    email: normalizeId(body && body.email).slice(0, 200),
    password: String((body && body.password) || ""),
    phone: String((body && body.phone) || "").trim().slice(0, 40),
    companyName: String((body && body.companyName) || "").trim().slice(0, 160),
    country: String((body && body.country) || "").trim().slice(0, 80),
    department: String((body && body.department) || "").trim().slice(0, 80),
    username: normalizeId(body && body.username),
  };
  const emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(input.email);
  if (!input.fullName || !emailOk || input.password.length < 6
    || input.password.length > 200
    || (input.department && !DEPARTMENTS.includes(input.department))
    || !validateUsername(input.username).ok) {
    return { ok: false, message: FREE_REGISTER_FAIL.message };
  }
  return { ok: true, input };
}

// Guest trial day maths (web, Batch B2) — mirrored in
// web/renderer.js. First-seen is stored in browser storage; the
// honest limit is that clearing browser data restarts the trial.
const GUEST_TRIAL_DAYS = 7;
function guestTrialStatus(firstSeenIso, now = new Date()) {
  const firstSeenMs = Date.parse(String(firstSeenIso || ""));
  if (!Number.isFinite(firstSeenMs)) {
    return { started: false, expired: false, daysLeft: GUEST_TRIAL_DAYS, trialDays: GUEST_TRIAL_DAYS };
  }
  const expiresMs = firstSeenMs + GUEST_TRIAL_DAYS * 24 * 60 * 60 * 1000;
  const msLeft = expiresMs - now.getTime();
  return {
    started: true,
    expired: msLeft <= 0,
    daysLeft: Math.min(GUEST_TRIAL_DAYS,
      Math.max(0, Math.ceil(msLeft / (24 * 60 * 60 * 1000)))),
    trialDays: GUEST_TRIAL_DAYS,
    startedAt: new Date(firstSeenMs).toISOString(),
    expiresAt: new Date(expiresMs).toISOString(),
  };
}

// User Summary periods. "Today" is the Asia/Dhaka calendar day
// (UTC+6, no daylight saving); week/month are rolling last-7 /
// last-30 days including today, labelled as such in the panel.
const DHAKA_OFFSET_MS = 6 * 60 * 60 * 1000;
function dhakaDateString(now = new Date()) {
  return new Date(now.getTime() + DHAKA_OFFSET_MS).toISOString().slice(0, 10);
}
function summaryPeriodStarts(now = new Date()) {
  const dhaka = new Date(now.getTime() + DHAKA_OFFSET_MS);
  const todayStart = Date.UTC(
    dhaka.getUTCFullYear(), dhaka.getUTCMonth(), dhaka.getUTCDate())
    - DHAKA_OFFSET_MS;
  return {
    today: todayStart,
    week: todayStart - 6 * 24 * 60 * 60 * 1000,
    month: todayStart - 29 * 24 * 60 * 60 * 1000,
  };
}
function countActiveSince(rows, sinceMs) {
  return (rows || []).filter((row) => {
    const at = Date.parse(String(row.last_active_at || ""));
    return Number.isFinite(at) && at >= sinceMs;
  }).length;
}
function guestUsageTotals(rows, now = new Date()) {
  const today = dhakaDateString(now);
  const weekStart = dhakaDateString(new Date(now.getTime() - 6 * 24 * 60 * 60 * 1000));
  const monthStart = dhakaDateString(new Date(now.getTime() - 29 * 24 * 60 * 60 * 1000));
  const totals = { today: 0, week: 0, month: 0, total: 0 };
  for (const row of rows || []) {
    const date = String(row.usage_date || "").slice(0, 10);
    const count = Number(row.guest_count) || 0;
    if (!date || count <= 0) continue;
    totals.total += count;
    if (date >= monthStart) totals.month += count;
    if (date >= weekStart) totals.week += count;
    if (date === today) totals.today += count;
  }
  return totals;
}

// ---------------------------------------------------------------------------
// Regular-user website sign-in (1.0.60, parity Batch A). POST
// /api/web-login, /api/web-change-password and /api/web-recovery-request
// route through the EXISTING api/login.js function (vercel.json
// rewrites) — never a new api/ file (Vercel Hobby 12-function limit).
//
// Same credential store and rules as desktop online sign-in (shared
// verifyProfileCredential): panel-created accounts + office accounts
// after a one-time panel temp-password reset. The Main Admin signs in
// with the admin email OR 31001625 + the panel password and receives
// the usual main_admin token (panel + web app), exactly as /api/login.
// Regular users receive a distinct web_user token that the panel and
// desktop endpoints reject. Expired validity still signs in (popup +
// recovery on the client, data gated server-side). Unknown / inactive
// / no-credential / wrong password are byte-identical 401s.
// ---------------------------------------------------------------------------
function createWebLoginHandlers(deps = {}) {
  const db = deps.db;
  const nowFn = deps.now || (() => new Date());
  const ipLimiter = deps.ipLimiter || createLoginLimiter({ maxFailures: 10, windowMs: 15 * 60 * 1000 });
  const accountLimiter = deps.accountLimiter || createLoginLimiter({ maxFailures: 10, windowMs: 15 * 60 * 1000 });
  const registerLimiter = deps.registerLimiter
    || companyModule.createRateLimiter({ max: 10, windowMs: 60 * 60 * 1000 });
  const guestPingLimiter = deps.guestPingLimiter
    || companyModule.createRateLimiter({ max: 30, windowMs: 60 * 60 * 1000 });

  async function logActivity(actor, action, targetEmployeeId, detail, scope) {
    if (!db) return;
    try {
      await companyModule.insertRow(db, "user_activity", {
        actor, action, target_employee_id: targetEmployeeId || null,
        detail: detail || {}, company_id: scope ? scope.companyId : null,
        at: nowFn().toISOString(),
      });
    } catch (error) {
      console.log("ZBOM web-login activity log failed: " + error.message);
    }
  }

  const webLogin = async (req, res) => {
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

    // Main Admin: env-var credential, admin email or a Main Admin ID.
    if (isMainAdminId(employeeId) || employeeId === config.username) {
      if (!config.credential || !auth.verifyPassword(password, config.credential)) { fail(); return; }
      const mainSession = await registerSignInSession(db, {
        employeeId: "31001625", fullName: "Zakaria Alam Mithu",
        body, surface: "web", remember: body.rememberMe === true,
        limit: 999,
      });
      const token = auth.issueToken(config.username, config.secret, {
        remember: body.rememberMe === true, credential: config.credential,
        sessionId: mainSession.sessionId, deviceId: mainSession.deviceId,
      });
      if (!token) { fail(); return; }
      ipLimiter.recordSuccess(ip);
      accountLimiter.recordSuccess(employeeId);
      // User Activity (1.0.63): Main Admin sign-ins are recorded too
      // (best effort — logActivity no-ops without a database).
      await logActivity("31001625", "web-online-login", "31001625", {});
      const moduleAccess = effectiveModuleAccess(null, null, "31001625", "", true);
      sendJson(res, 200, {
        ok: true,
        token,
        mustChangePassword: false,
        access: { ...auth.adminAccess(config.username), modulePermissions: mainAdminPermissions() },
        moduleAccess,
        modulePermissions: mainAdminPermissions(),
        lockedModules: [],
        validity: { hasAccount: true, valid: true, expired: false, validUntil: "", daysLeft: 0, isMainAdmin: true },
        message: "Signed in as Main Admin.",
      });
      return;
    }

    if (!db) { fail(); return; }
    const verified = await verifyProfileCredential(db, employeeId, password, nowFn, "web-login");
    if (!verified.ok) {
      if (verified.status === 401) fail(verified.payload);
      else sendJson(res, verified.status, verified.payload);
      return;
    }
    const profile = verified.profile;
    const scope = await companyModule.scopeForProfile(db, profile);
    const deviceSession = await registerSignInSession(db, {
      employeeId: profile.employee_id, fullName: profile.full_name || "",
      companyId: scope.companyId, body, surface: "web",
      remember: body.rememberMe === true,
      limit: sessionsModule.deviceLimitFor(profile),
    });
    const token = auth.issueWebToken(profile.employee_id, config.secret, {
      mustChangePassword: verified.mustChangePassword,
      remember: body.rememberMe === true,
      companyId: scope.companyId,
      companySlug: scope.slug,
      sessionId: deviceSession.sessionId, deviceId: deviceSession.deviceId,
    });
    if (!token) { fail(); return; }
    let rules = { user_denies: {}, department_denies: {} };
    let grants = { grants: {} };
    try {
      if (!scope.isFree) ({ rules, grants } = await loadAccessRules(db, scope));
    } catch (error) {
      // Sign-in itself succeeded; access rules failing to load must not
      // lock the user out of the sign-in response — /api/state re-reads
      // them and data endpoints fail closed for signed-in users.
      console.log("ZBOM web-login access rules failed: " + error.message);
    }
    let modulePermissions = null;
    try {
      modulePermissions = (await permissionsForProfile(db, scope, profile, rules, grants)).matrix;
    } catch (error) {
      console.log("ZBOM web-login permissions failed: " + error.message);
    }
    let moduleAccess = modulePermissions
      ? moduleAccessFromPermissions(modulePermissions)
      : effectiveModuleAccess(rules, grants, employeeId, profile.department, false);
    if (scope.isFree) {
      moduleAccess = calculatorOnlyModuleAccess();
    } else if (scope.closed) {
      moduleAccess = Object.fromEntries(
        MODULE_ACCESS_MODULE_IDS.map((id) => [id, false]));
    }
    ipLimiter.recordSuccess(ip);
    accountLimiter.recordSuccess(employeeId);
    await touchLastActive(db, profile, nowFn);
    await logActivity(employeeId, "web-online-login", employeeId, {
      mustChangePassword: verified.mustChangePassword,
    }, scope);
    sendJson(res, 200, {
      ok: true,
      token,
      mustChangePassword: verified.mustChangePassword,
      access: webAccessForProfile(profile, moduleAccess, grants, nowFn, scope, modulePermissions),
      moduleAccess,
      modulePermissions,
      lockedModules: GRANT_LOCKED_MODULE_IDS.filter((id) => moduleAccess[id] === false),
      validity: validityViewFor(profile, nowFn),
      message: "Signed in successfully.",
    });
  };

  const webChangePassword = async (req, res) => {
    if (req.method !== "POST") {
      res.writeHead(405, { Allow: "POST" });
      res.end("Method Not Allowed");
      return;
    }
    const header = String((req.headers && req.headers.authorization) || "");
    const token = header.startsWith("Bearer ") ? header.slice(7) : "";
    const config = auth.loadAdminConfig();
    if (token && config.secret && auth.verifyToken(token, config.secret)) {
      sendJson(res, 400, {
        ok: false,
        message: "The Main Admin online password is the admin panel password and cannot be changed in the app.",
      });
      return;
    }
    const payload = token && config.secret ? auth.verifyWebToken(token, config.secret) : null;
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
    let profile = null;
    try {
      const rows = await companyModule.selectRows(db, "profiles", { eq: { employee_id: employeeId } });
      profile = companyModule.pickProfileCandidate(rows, payload.cid);
    } catch (error) {
      console.log("ZBOM web-change-password lookup failed: " + error.message);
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
    const scope = await companyModule.scopeForProfile(db, profile);
    try {
      await companyModule.updateRows(
        db, "profiles",
        profile.id ? { id: profile.id } : { employee_id: employeeId },
        {
          password_credential: credential,
          password_changed_at: nowIso,
          password_set: true,
          temp_credential: null,
          updated_at: nowIso,
          updated_by: employeeId,
        });
      // Same set-password op as desktop change: the new password also
      // works at the office once the next sealed update file applies.
      // Square scope only (B1 sealed-file company identity).
      if (scope.isSquare) {
        await companyModule.insertRow(db, "pending_ops", {
          op: { type: "set-password", employeeId, passwordCredential: credential },
          created_at: nowIso,
          created_by: employeeId,
          exported_file_id: null,
          company_id: scope.companyId,
        });
      }
    } catch (error) {
      console.log("ZBOM web-change-password save failed: " + error.message);
      sendJson(res, 503, { ok: false, message: "The new password could not be saved online. Please try again." });
      return;
    }
    await logActivity(employeeId, "web-online-password-changed", employeeId, {}, scope);
    // Fresh token without the must-change scope, so the session that
    // just changed its password can use the app without signing in
    // again (the old temporary-scoped token stays scoped).
    const freshToken = auth.issueWebToken(employeeId, config.secret, {
      mustChangePassword: false,
      remember: payload.rem === true,
      companyId: scope.companyId,
      companySlug: scope.slug,
      sessionId: payload.sid || null, deviceId: payload.did || null,
    });
    sendJson(res, 200, { ok: true, token: freshToken, mustChangePassword: false, message: "Password updated. Use the new password for online and office sign-in." });
  };

  // Recovery request creation (desktop erp:request-account-recovery
  // mirror): expired signed-in user asks the Main Admin to renew. The
  // row lands in recovery_requests, which the panel already lists and
  // responds to; approval renews validity + queues the office op.
  const webRecoveryRequest = async (req, res) => {
    if (req.method !== "POST") {
      res.writeHead(405, { Allow: "POST" });
      res.end("Method Not Allowed");
      return;
    }
    const header = String((req.headers && req.headers.authorization) || "");
    const token = header.startsWith("Bearer ") ? header.slice(7) : "";
    const config = auth.loadAdminConfig();
    const payload = token && config.secret ? auth.verifyWebToken(token, config.secret) : null;
    if (!payload || payload.mustChangePassword) {
      sendJson(res, 401, { ok: false, message: "Sign in before requesting account recovery." });
      return;
    }
    if (!db) {
      sendJson(res, 503, { ok: false, message: "Account recovery is not available right now. Please try again." });
      return;
    }
    const employeeId = normalizeId(payload.u);
    let profile = null;
    try {
      const rows = await companyModule.selectRows(db, "profiles", { eq: { employee_id: employeeId } });
      profile = companyModule.pickProfileCandidate(rows, payload.cid);
    } catch (error) {
      console.log("ZBOM web-recovery lookup failed: " + error.message);
      sendJson(res, 503, { ok: false, message: "Account recovery is not available right now. Please try again." });
      return;
    }
    if (!profile || profile.active === false) {
      sendJson(res, 401, { ok: false, message: "Sign in before requesting account recovery." });
      return;
    }
    if (profile.role === "free_user") {
      sendJson(res, 400, { ok: false, message: "Free accounts do not need account recovery." });
      return;
    }
    const scope = await companyModule.scopeForProfile(db, profile);
    const validity = validityViewFor(profile, nowFn);
    if (!validity.expired) {
      sendJson(res, 400, { ok: false, message: "Your account is still valid — no recovery is needed." });
      return;
    }
    try {
      const existingRows = await companyModule.selectRows(db, "recovery_requests", {
        eq: { employee_id: employeeId, status: "pending" },
      });
      const existing = (existingRows || [])
        .filter((row) => companyModule.rowMatchesScope(row, scope));
      if (existing.length) {
        sendJson(res, 200, {
          ok: true, alreadyPending: true,
          message: "Your recovery request is already waiting for the Admin.",
        });
        return;
      }
      await companyModule.insertRow(db, "recovery_requests", {
        employee_id: employeeId,
        requested_at: nowFn().toISOString(),
        status: "pending",
        note: "Requested from the website. Previous validity until " + (validity.validUntil || "unknown") + ".",
        company_id: scope.companyId,
      });
    } catch (error) {
      console.log("ZBOM web-recovery save failed: " + error.message);
      sendJson(res, 503, { ok: false, message: "Your recovery request could not be sent. Please try again." });
      return;
    }
    await logActivity(employeeId, "web-recovery-requested", employeeId, {}, scope);
    sendJson(res, 200, {
      ok: true,
      message: "Your recovery request was sent to the Admin. Your access will return after the Admin renews your account.",
    });
  };

  // FREE registration (Batch B2). See the design note above
  // validateFreeRegistration: identical failure message for every
  // invalid/duplicate/reserved case, PBKDF2 password, employee_id =
  // email, company_id NULL, auto sign-in on success.
  const webRegister = async (req, res) => {
    if (req.method !== "POST") {
      res.writeHead(405, { Allow: "POST" });
      res.end("Method Not Allowed");
      return;
    }
    const ip = clientIp(req);
    if (registerLimiter.isBlocked(ip)) {
      sendJson(res, 429, { ok: false, message: "Too many registration attempts. Please try again later." });
      return;
    }
    const body = await readJsonBody(req, 8192);
    const validated = validateFreeRegistration(body || {});
    if (!validated.ok) {
      registerLimiter.record(ip);
      sendJson(res, 400, FREE_REGISTER_FAIL);
      return;
    }
    registerLimiter.record(ip);
    const input = validated.input;
    const config = auth.loadAdminConfig();
    if (!config.secret || !db) {
      sendJson(res, 503, { ok: false, message: FREE_SCHEMA_MESSAGE });
      return;
    }
    if (isMainAdminId(input.email) || input.email === config.username) {
      hashPassword(input.password, "00000000000000000000000000000000");
      sendJson(res, 400, FREE_REGISTER_FAIL);
      return;
    }
    // Duplicate check across ALL companies: a Company Admin's
    // employee_id is also their email, and a free account must
    // never shadow (or be shadowed by) a company account at
    // sign-in. Direct db.select (not the schema-tolerant wrapper)
    // so a pre-migration database answers the honest 503 instead
    // of silently dropping the email filter.
    let existing = [];
    try {
      const byId = await db.select("profiles", {
        eq: { employee_id: input.email }, limit: 5,
      });
      const byEmail = await db.select("profiles", {
        eq: { email: input.email }, limit: 5,
      });
      existing = [...(byId || []), ...(byEmail || [])];
    } catch (error) {
      console.log("ZBOM web-register lookup failed: " + error.message);
      sendJson(res, 503, {
        ok: false, message: FREE_SCHEMA_MESSAGE, ...supabaseDiag(error),
      });
      return;
    }
    if (existing.length) {
      // Dummy PBKDF2 keeps duplicate timing close to success.
      hashPassword(input.password, "00000000000000000000000000000000");
      sendJson(res, 400, FREE_REGISTER_FAIL);
      return;
    }
    if (input.username) {
      const conflict = await identifierConflict(db, { username: input.username });
      if (conflict) {
        hashPassword(input.password, "00000000000000000000000000000000");
        sendJson(res, 400, FREE_REGISTER_FAIL);
        return;
      }
    }
    const nowIso = nowFn().toISOString();
    const row = {
      employee_id: input.email,
      username: input.username || "",
      full_name: input.fullName,
      mobile: input.phone,
      telephone: "",
      designation: "",
      department: input.department || "Others",
      company: input.companyName,
      role: "free_user",
      active: true,
      valid_until: null,
      request_status: "none",
      sub_admin_requested: false,
      requested_department: "",
      password_set: true,
      password_credential: hashPassword(input.password),
      temp_credential: null,
      created_at: nowIso,
      updated_at: nowIso,
      updated_by: input.email,
      company_id: null,
      email: input.email,
      phone: input.phone,
      country: input.country,
      company_name: input.companyName,
      last_active_at: nowIso,
    };
    let saved;
    try {
      // Direct insert: the schema-tolerant wrapper would strip the
      // new columns pre-migration and create a broken account.
      saved = await db.insert("profiles", row);
    } catch (error) {
      const code = String(error.upstreamCode || error.code || "");
      if (code === "23505") {
        // Unique-index race: same identical message as a duplicate.
        sendJson(res, 400, FREE_REGISTER_FAIL);
        return;
      }
      console.log("ZBOM web-register insert failed: " + error.message);
      sendJson(res, 503, {
        ok: false, message: FREE_SCHEMA_MESSAGE, ...supabaseDiag(error),
      });
      return;
    }
    const profile = saved && saved.employee_id ? saved : row;
    const scope = companyModule.freeScope();
    const moduleAccess = calculatorOnlyModuleAccess();
    const deviceSession = await registerSignInSession(db, {
      employeeId: input.email, fullName: input.fullName,
      companyId: null, body, surface: "web", remember: false,
      limit: sessionsModule.deviceLimitFor(profile),
    });
    const token = auth.issueWebToken(input.email, config.secret, {
      mustChangePassword: false, companyId: null, companySlug: null,
      sessionId: deviceSession.sessionId, deviceId: deviceSession.deviceId,
    });
    await logActivity(input.email, "web-free-register", input.email, {}, scope);
    sendJson(res, 200, {
      ok: true,
      token,
      mustChangePassword: false,
      username: input.email,
      access: webAccessForProfile(profile, moduleAccess, { grants: {} }, nowFn, scope,
        permissionsModule.effectivePermissions({ role: "free_user", isFree: true })),
      moduleAccess,
      lockedModules: GRANT_LOCKED_MODULE_IDS.slice(),
      validity: validityViewFor(profile, nowFn),
      message: "Your FREE account is ready. The calculators are yours permanently — apply for a company workspace any time for company data.",
    });
  };

  // Desktop company-account registration, online fallback (1.0.95).
  // The desktop app registers on the office LAN share first; when
  // that share cannot be reached but the computer has internet, it
  // posts the same form here so the account is created online
  // instead of failing with "office network is not reachable"
  // (user report 2026-12-13, ID 32002278 — office has an internet
  // line, the LAN share was simply not reachable from that PC).
  // Same truthful existence rule as desktop/panel creation
  // (1.0.94): only a real, sign-in-able account blocks with
  // "already exists"; inactive records reactivate, password-less
  // placeholders complete, free/legacy records convert into Square
  // Fashions, duplicate leftovers archive (never deleted). The
  // account appears in the Admin Panel immediately and an
  // upsert-account pending op queues it for the office LAN via the
  // sealed-file bridge (password hashes are never synced that way —
  // office sign-in verifies online until the LAN record gains its
  // own credential, see desktop sign-in fallback).
  const desktopRegister = async (req, res) => {
    if (req.method !== "POST") {
      res.writeHead(405, { Allow: "POST" });
      res.end("Method Not Allowed");
      return;
    }
    const ip = clientIp(req);
    if (registerLimiter.isBlocked(ip)) {
      sendJson(res, 429, { ok: false, message: "Too many registration attempts. Please try again later." });
      return;
    }
    registerLimiter.record(ip);
    const body = await readJsonBody(req, 8192) || {};
    const input = {
      fullName: String(body.fullName || "").trim().slice(0, 200),
      employeeId: normalizeId(body.employeeId),
      username: normalizeId(body.username),
      mobile: String(body.mobile || "").trim().slice(0, 40),
      telephone: String(body.telephone || "").trim().slice(0, 40),
      designation: String(body.designation || "").trim().slice(0, 200),
      department: String(body.department || "").trim(),
      company: String(body.company || "").trim(),
      password: String(body.password || ""),
      requestSubAdmin: body.requestSubAdmin === true,
    };
    const usernameCheck = validateUsername(input.username);
    if (!usernameCheck.ok) {
      sendJson(res, 400, { ok: false, message: usernameCheck.message });
      return;
    }
    input.username = usernameCheck.username;
    if (!input.fullName || !input.employeeId || !input.mobile || !input.designation
      || !DEPARTMENTS.includes(input.department) || input.password.length < 6) {
      sendJson(res, 400, {
        ok: false,
        message: "Complete all required fields, select a valid department, and use a password of at least 6 characters.",
      });
      return;
    }
    if (!["SFL", "SFLFU"].includes(input.company)) {
      sendJson(res, 400, { ok: false, message: "Select a valid company." });
      return;
    }
    if (isMainAdminId(input.employeeId)) {
      sendJson(res, 400, {
        ok: false,
        message: "An account already exists for this Employee ID. Please sign in, or use \"Forgot password?\" on the sign-in screen if you cannot sign in.",
      });
      return;
    }
    if (!db) {
      sendJson(res, 503, { ok: false, message: "Online account creation is not available right now. Please try again." });
      return;
    }
    const profileEq = (profile) => profile && profile.id
      ? { id: profile.id }
      : { employee_id: normalizeId(profile && profile.employee_id) };
    try {
      const square = await companyModule.loadSquareCompany(db);
      const scope = companyModule.squareScope(square);
      const inScope = (row) => companyModule.rowMatchesScope(row, scope);
      const categoryOf = (row) => row.role === "free_user" ? "free"
        : inScope(row) ? "company"
        : !row.company_id ? "legacy" : "other-company";
      const releaseRecord = async (row, reason) => {
        const archivedId = normalizeId(row.employee_id)
          + "#archived-" + nowFn().getTime().toString(36);
        await companyModule.updateRows(db, "profiles", profileEq(row), {
          employee_id: archivedId, username: "", email: "", active: false,
          updated_at: nowFn().toISOString(), updated_by: input.employeeId,
        });
        await logActivity(input.employeeId, "account-record-archived",
          normalizeId(row.employee_id), {
            reason, originalEmployeeId: row.employee_id,
            originalUsername: row.username || "", originalEmail: row.email || "",
            archivedEmployeeId: archivedId,
          }, scope);
      };
      const matches = (await findProfilesByIdentifier(db, input.employeeId))
        .filter((row) => !isArchivedProfile(row));
      const exactRows = matches.filter(
        (row) => normalizeId(row.employee_id) === input.employeeId);
      const identifierRows = matches.filter(
        (row) => normalizeId(row.employee_id) !== input.employeeId);
      const realExact = exactRows.find((row) => isRealProfile(row));
      if (realExact) {
        sendJson(res, 400, {
          ok: false,
          message: categoryOf(realExact) === "other-company"
            ? "An account already exists for this Employee ID in another company, so it cannot be created here. Please ask the Main Admin for help."
            : "An account already exists for this Employee ID. Please sign in, or use \"Forgot password?\" on the sign-in screen if you cannot sign in.",
        });
        return;
      }
      const realIdentifier = identifierRows.find((row) => isRealProfile(row));
      if (realIdentifier) {
        sendJson(res, 400, {
          ok: false,
          message: "This Employee ID is already used as the username or email of an existing account. Please sign in with that account, or ask the Main Admin for help.",
        });
        return;
      }
      const rank = (row) => categoryOf(row) === "company" ? 0
        : categoryOf(row) === "other-company" ? 2 : 1;
      const existing = exactRows.slice().sort((a, b) => rank(a) - rank(b))[0] || null;
      if (existing && categoryOf(existing) === "other-company") {
        sendJson(res, 400, {
          ok: false,
          message: "An old record for this Employee ID exists in another company. Please ask the Main Admin to release it, then create the account.",
        });
        return;
      }
      // Username uniqueness: only a REAL account blocks; a non-real
      // holder in reach releases the username.
      if (input.username) {
        const holders = (await findProfilesByIdentifier(db, input.username))
          .filter((row) => !isArchivedProfile(row)
            && !(existing && String(row.id || "") === String(existing.id || "")));
        if (holders.some((row) => isRealProfile(row)
          || categoryOf(row) === "other-company")) {
          sendJson(res, 400, {
            ok: false,
            message: "That username is already taken by an existing account. Please choose another username.",
          });
          return;
        }
        for (const row of holders) {
          await companyModule.updateRows(db, "profiles", profileEq(row), {
            username: normalizeId(row.username) === input.username ? "" : row.username,
            email: normalizeId(row.email) === input.username ? "" : row.email,
            updated_at: nowFn().toISOString(), updated_by: input.employeeId,
          });
        }
      }
      // Archive-release duplicate leftovers for this ID (kept, never
      // deleted); another company's leftovers are never touched.
      for (const row of exactRows) {
        if (existing && String(row.id || "") === String(existing.id || "")) continue;
        if (categoryOf(row) === "other-company") continue;
        await releaseRecord(row, "superseded-by-desktop-register");
      }
      for (const row of identifierRows) {
        if (categoryOf(row) === "other-company") continue;
        await companyModule.updateRows(db, "profiles", profileEq(row), {
          username: normalizeId(row.username) === input.employeeId ? "" : row.username,
          email: normalizeId(row.email) === input.employeeId ? "" : row.email,
          updated_at: nowFn().toISOString(), updated_by: input.employeeId,
        });
      }
      const now = nowFn();
      const wasInactive = Boolean(existing) && existing.active === false;
      const convertedFrom = existing && categoryOf(existing) !== "company"
        ? categoryOf(existing) : "";
      const row = {
        employee_id: input.employeeId,
        username: input.username || (existing && existing.username) || "",
        full_name: input.fullName,
        mobile: input.mobile,
        telephone: input.telephone,
        designation: input.designation,
        department: input.department,
        company: input.company,
        role: "standard_user",
        active: true,
        valid_until: addMonthsToDate(now, VALIDITY_DEFAULT_MONTHS).toISOString(),
        request_status: input.requestSubAdmin ? "pending" : "none",
        sub_admin_requested: input.requestSubAdmin,
        requested_department: input.requestSubAdmin ? input.department : "",
        password_set: true,
        password_credential: hashPassword(input.password),
        temp_credential: null,
        created_at: existing ? existing.created_at : now.toISOString(),
        updated_at: now.toISOString(),
        updated_by: input.employeeId,
        company_id: scope.companyId,
        email: (existing && existing.email) || "",
        phone: input.mobile,
        country: (existing && existing.country) || "",
        company_name: scope.name || input.company,
        last_active_at: now.toISOString(),
      };
      const saved = existing
        ? (await companyModule.updateRows(db, "profiles", profileEq(existing), row))[0]
          || { ...existing, ...row }
        : await companyModule.insertRow(db, "profiles", row);
      // Queue the account for the office LAN (sealed-file bridge).
      // Best effort: the online account already works without it.
      try {
        await companyModule.insertRow(db, "pending_ops", {
          op: { type: "upsert-account", account: accountRecordFromProfile(saved) },
          created_at: now.toISOString(),
          created_by: input.employeeId,
          exported_file_id: null,
          company_id: scope.companyId,
        });
      } catch (error) {
        console.log("ZBOM desktop-register pending op failed: " + error.message);
      }
      await logActivity(input.employeeId, "desktop-online-register", input.employeeId, {
        department: input.department,
        ...(convertedFrom ? { convertedFrom } : {}),
        ...(existing && !convertedFrom ? { completedExistingRecord: true } : {}),
      }, scope);
      sendJson(res, 200, {
        ok: true,
        username: input.employeeId,
        profile: publicProfile(saved),
        message: wasInactive
          ? "Your previous account was found and reactivated with your new password. Please sign in."
          : existing
          ? "An account record was found for this Employee ID and has been completed with your new password. Please sign in."
          : input.requestSubAdmin
          ? "User account created. Sub-Admin access is waiting for Main Admin approval."
          : "User account created successfully. Please sign in.",
      });
    } catch (error) {
      console.log("ZBOM desktop-register failed: " + error.message);
      sendJson(res, 503, {
        ok: false,
        message: "Online account creation is not available right now. Please try again.",
        ...supabaseDiag(error),
      });
    }
  };

  // Forgot password (1.0.92): from the sign-in screen, identifier =
  // Employee ID, username, or email. The answer is ALWAYS the same
  // generic message (no account probing); when an active account
  // matches, a pending request lands in password_reset_requests for
  // the Admin, who resets with a one-time temporary password. No
  // email is sent — no mail service is configured. Rate-limited.
  const FORGOT_PASSWORD_MESSAGE = "If an account matches, your password reset request was sent to the Admin. The Admin will give you a temporary password — sign in with it and set a new password.";
  const forgotPassword = async (req, res) => {
    if (req.method !== "POST") {
      res.writeHead(405, { Allow: "POST" });
      res.end("Method Not Allowed");
      return;
    }
    const ip = clientIp(req);
    if (registerLimiter.isBlocked(ip)) {
      sendJson(res, 429, { ok: false, message: "Too many requests. Please try again later." });
      return;
    }
    registerLimiter.record(ip);
    const body = await readJsonBody(req, 8192);
    const identifier = normalizeId(body && (body.identifier || body.employeeId || body.username || body.email));
    const note = String((body && body.note) || "").trim().slice(0, 300);
    if (!identifier || isMainAdminId(identifier) || !db) {
      // Main Admin recovery is documented in the panel (env-var hash
      // reset); never create a request for it here.
      sendJson(res, 200, { ok: true, message: FORGOT_PASSWORD_MESSAGE });
      return;
    }
    try {
      const rows = await findProfilesByIdentifier(db, identifier);
      const profile = rows.find((row) => row.active !== false);
      if (profile) {
        const pending = await db.select("password_reset_requests", {
          eq: { employee_id: profile.employee_id, status: "pending" }, limit: 1,
        });
        if (!pending || !pending.length) {
          await db.insert("password_reset_requests", {
            employee_id: profile.employee_id,
            username: profile.username || "",
            identifier,
            full_name: profile.full_name || "",
            company_id: profile.company_id || null,
            status: "pending",
            note,
            requested_at: nowFn().toISOString(),
          });
        }
      }
    } catch (error) {
      console.log("ZBOM forgot-password failed: " + error.message);
      if (companyModule.isMissingSchemaError(error)) {
        sendJson(res, 503, {
          ok: false,
          message: "Password reset requests are not available yet. Please contact the Main Admin.",
        });
        return;
      }
    }
    sendJson(res, 200, { ok: true, message: FORGOT_PASSWORD_MESSAGE });
  };

  // Anonymous guest calculator counter (Batch B2): the browser
  // pings at most once per day; only date + count are stored — no
  // IP, no identity. Any failure is invisible to the guest (the
  // calculators are client-side and keep working pre-SQL).
  const guestUsagePing = async (req, res) => {
    if (req.method !== "POST") {
      res.writeHead(405, { Allow: "POST" });
      res.end("Method Not Allowed");
      return;
    }
    const ip = clientIp(req);
    if (guestPingLimiter.isBlocked(ip) || !db) {
      sendJson(res, 200, { ok: true, counted: false });
      return;
    }
    guestPingLimiter.record(ip);
    try {
      const date = dhakaDateString(nowFn());
      const rows = await db.select("guest_usage_daily", {
        eq: { usage_date: date }, limit: 1,
      });
      const current = rows && rows[0] ? Number(rows[0].guest_count) || 0 : 0;
      await db.upsert("guest_usage_daily", {
        usage_date: date,
        guest_count: current + 1,
        updated_at: nowFn().toISOString(),
      }, "usage_date");
      sendJson(res, 200, { ok: true, counted: true });
    } catch (error) {
      console.log("ZBOM guest usage ping failed: " + error.message);
      sendJson(res, 200, { ok: true, counted: false });
    }
  };

  // Single-device session check (1.0.96): web + desktop clients
  // poll this (startup, heartbeat, focus) so a device signed in
  // elsewhere — or force-logged-out by the Admin — is signed out
  // with a clear message at its next check. Also revokes the
  // caller's own session on logout (action=logout) so the panel
  // list never shows a signed-out device as active.
  const sessionCheck = async (req, res) => {
    if (req.method !== "POST") {
      res.writeHead(405, { Allow: "POST" });
      res.end("Method Not Allowed");
      return;
    }
    const header = String((req.headers && req.headers.authorization) || "");
    const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
    const config = auth.loadAdminConfig();
    const payload = token && config.secret
      ? (auth.verifyWebToken(token, config.secret)
        || auth.verifyDesktopToken(token, config.secret)
        || auth.verifyTokenPayload(token, config.secret))
      : null;
    if (!payload) {
      sendJson(res, 401, { ok: false, code: "sign-in-required", message: "Sign in first." });
      return;
    }
    const body = await readJsonBody(req, 8192);
    if (body && body.action === "logout" && payload.sid && db) {
      await sessionsModule.revokeSession(
        db, payload.sid, sessionsModule.REVOKE_REASON_LOGOUT, nowFn()).catch(() => {});
      sendJson(res, 200, { ok: true, signedOut: true });
      return;
    }
    const check = await sessionsModule.checkSession(db, payload, nowFn());
    if (!check.ok) {
      sendJson(res, 401, {
        ok: false, code: check.code, sessionRevoked: true, message: check.message,
      });
      return;
    }
    sendJson(res, 200, { ok: true, legacy: check.legacy === true });
  };

  return { webLogin, webChangePassword, webRecoveryRequest, webRegister, guestUsagePing, forgotPassword, desktopRegister, sessionCheck };
}

let cachedWebHandlers = null;
async function dispatchWebLogin(req, res, routeName) {
  let handlers = cachedWebHandlers;
  if (!handlers) {
    let db = null;
    try { db = createSupabaseDb(); } catch (error) { db = null; }
    handlers = createWebLoginHandlers({ db });
    // Only cache when the database is configured; a null-db handler
    // still serves Main Admin env sign-in (as /api/login always has)
    // and generic 401/503 for regular users.
    if (db) cachedWebHandlers = handlers;
  }
  if (routeName === "web-change-password") return handlers.webChangePassword(req, res);
  if (routeName === "web-recovery-request") return handlers.webRecoveryRequest(req, res);
  if (routeName === "web-register") return handlers.webRegister(req, res);
  if (routeName === "guest-usage") return handlers.guestUsagePing(req, res);
  if (routeName === "forgot-password") return handlers.forgotPassword(req, res);
  if (routeName === "desktop-register") return handlers.desktopRegister(req, res);
  if (routeName === "session-check") return handlers.sessionCheck(req, res);
  return handlers.webLogin(req, res);
}

// Production entry via api/login.js rewrites. A missing database
// config looks like a generic sign-in failure for login (no leak),
// and a plain 503 for the already-authenticated change endpoint.
let cachedDesktopHandlers = null;
async function dispatchDesktopLogin(req, res, routeName) {
  let handlers = cachedDesktopHandlers;
  if (!handlers) {
    let db = null;
    try { db = createSupabaseDb(); } catch (error) { db = null; }
    handlers = createDesktopLoginHandlers({ db });
    if (db) cachedDesktopHandlers = handlers;
  }
  if (routeName === "desktop-change-password") {
    return handlers.desktopChangePassword(req, res);
  }
  if (routeName === "desktop-sync-credential") {
    return handlers.desktopSyncCredential(req, res);
  }
  return handlers.desktopLogin(req, res);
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
  "users/repair": "repairUser",
  "users/remove": "removeUser",
  "users/renew": "renewUser",
  "users/role": "setRole",
  "users/reset-password": "resetPassword",
  "users/update": "updateUser",
  "departments/rename": "renameDepartment",
  "import-state/diff": "importStateDiff",
  "import-state/confirm": "importStateConfirm",
  "subadmin-review": "subadminReview",
  "recovery-requests": "listRecoveryRequests",
  "recovery-requests/respond": "respondRecovery",
  "password-resets": "listPasswordResets",
  "password-resets/respond": "respondPasswordReset",
  "export": "exportUpdate",
  "export-log": "exportLog",
  "activity": "activity",
  // Batch B1 platform routes. company-applications/apply is the one
  // public route (rate-limited inside the handler).
  "companies": "listCompanies",
  "companies/create": "createCompany",
  "companies/update": "updateCompany",
  "company-applications/apply": "submitApplication",
  "company-applications": "listApplications",
  "company-applications/approve": "approveApplication",
  "company-applications/reject": "rejectApplication",
  "support-access/request": "requestSupportAccess",
  "support-access": "listSupportAccess",
  "support-access/respond": "respondSupportAccess",
  "support-access/revoke": "revokeSupportAccess",
  "audit-log": "auditLog",
  "user-summary": "userSummary",
  "message-backup": "messageBackup",
  // Single-device sessions (1.0.96).
  "sessions": "listSessions",
  "sessions/revoke": "revokeSession",
  "users/device-limit": "setDeviceLimit",
};

const PUBLIC_ADMIN_ROUTES = new Set(["company-applications/apply"]);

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
    if (action === "clear") return handlers.clearMaster(masterKey);
    return null;
  }
  if (key === "module-access") {
    return method === "GET" ? handlers.getModuleAccess : handlers.setModuleAccess;
  }
  if (key === "module-grants") {
    return method === "GET" ? handlers.getModuleGrants : handlers.setModuleGrants;
  }
  if (key === "permissions") {
    return method === "GET" ? handlers.getPermissions : handlers.setPermissions;
  }
  if (key === "permissions/preview") return handlers.previewPermissions;
  if (key === "department-permissions") {
    return method === "GET" ? handlers.getDepartmentPermissions : handlers.setDepartmentPermissions;
  }
  if (key === "company-modules") {
    return method === "GET" ? handlers.getCompanyModules : handlers.setCompanyModules;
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
  if (!token || !config.secret) return false;
  const adminPayload = auth.verifyTokenPayload(token, config.secret);
  if (adminPayload && !mainAdminTokenInvalid(adminPayload, config)) return true;
  // Batch B1: a Company Admin's web_user token may enter the panel
  // dispatcher; the handler re-reads the profile and refuses anyone
  // who is not a company_admin (401), and every query is scoped to
  // their company. A temporary-password token never enters.
  const payload = auth.verifyWebToken(token, config.secret);
  return Boolean(payload && !payload.mustChangePassword);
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
    || key === "permissions" || key === "permissions/preview"
    || key === "department-permissions" || key === "company-modules"
    || Boolean(masterRoute && mastersModule.MASTER_DEFS[masterRoute[0]]
      && (!masterRoute[1] || ["export-sealed", "import-diff", "import-confirm", "clear"].includes(masterRoute[1]))
      && masterRoute.length <= 2)
    || Object.prototype.hasOwnProperty.call(ADMIN_ROUTE_HANDLERS, key);
  if (!known) {
    sendJson(res, 404, { ok: false, message: "Not found." });
    return;
  }
  if (!PUBLIC_ADMIN_ROUTES.has(key) && !hasValidAdminToken(req)) {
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
  supabaseDiag,
  supabaseEnvDiag,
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
  createWebLoginHandlers,
  dispatchWebLogin,
  registerSignInSession,
  verifyProfileCredential,
  validityViewFor,
  effectiveModuleAccess,
  permissionsForProfile,
  moduleAccessFromPermissions,
  mainAdminPermissions,
  webAccessForProfile,
  resolveWebSession,
  moduleDataGate,
  PANEL_ROLES,
  loadAccessRules,
  touchLastActive,
  CALCULATOR_MODULE_IDS,
  calculatorOnlyModuleAccess,
  validateFreeRegistration,
  validateUsername,
  findProfilesByIdentifier,
  identifierConflict,
  isRealProfile,
  FREE_REGISTER_FAIL,
  guestTrialStatus,
  GUEST_TRIAL_DAYS,
  dhakaDateString,
  summaryPeriodStarts,
  guestUsageTotals,
  createAdminDispatcher,
  dispatchAdmin,
  route,
};
