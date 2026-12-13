// api/_auth.cjs — shared auth helpers for the online API.
//
// Underscore-prefixed so Vercel does NOT treat this file as a serverless
// function; it is required by api/login.js and api/state.js.
//
// Phase 2-lite: ONE admin account only, configured by environment
// variables (see ONLINE_PLAN.md). Regular-user web sign-in (1.0.60,
// parity Batch A) lives in api/_admin.cjs against Supabase profiles;
// this file only owns token issue/verify + the shared role model.
//   ZBOM_ADMIN_USERNAME       — admin login email (e.g. mithusquare@gmail.com)
//   ZBOM_ADMIN_PASSWORD_HASH  — JSON {"salt","hash"} (PBKDF2, see below)
//   ZBOM_SESSION_SECRET       — long random string used to sign tokens
//
// Password hashing matches the desktop app exactly
// (desktop-client/main.cjs hashPassword): PBKDF2-SHA256, 150,000
// iterations, 32-byte key, hex salt (16 random bytes) and hex hash.
// Sessions last 30 minutes, same as the desktop SESSION_TIMEOUT_MS.
// Tokens are base64url(JSON payload) + "." + base64url(HMAC-SHA256).
//
// If any env var is missing or malformed, verification always fails —
// never crash, never accept. NO password or hash value may ever be
// written into this file or any other repo file.
"use strict";

const crypto = require("node:crypto");

const SESSION_TTL_MS = 30 * 60 * 1000;
// Remember Me (1.0.92): checked at sign-in = stay signed in 30 days
// (server-validated token expiry); unchecked = 30-minute session.
const REMEMBER_TTL_MS = 30 * 24 * 60 * 60 * 1000;
function credentialFingerprint(credential) {
  if (!credential || !credential.salt || !credential.hash) return "";
  return crypto.createHash("sha256")
    .update(String(credential.salt) + "|" + String(credential.hash))
    .digest("hex").slice(0, 24);
}

const DEPARTMENTS = [
  "Circular Knitting",
  "Flat Knitting",
  "Yarn Processing",
  "Fabric Processing",
  "Fabric Finishing",
  "Fabric Quality",
  "Marketing Department",
  "Others",
];

// main_admin permission set, copied from desktop-client/main.cjs
// ROLE_PERMISSIONS.main_admin.
const MAIN_ADMIN_PERMISSIONS = [
  "view",
  "export",
  "upload",
  "import",
  "manage_all_data",
  "approve",
  "review",
  "department_control",
  "user_management",
  "system_control",
];

// Desktop role model (desktop-client/main.cjs ROLES / ROLE_PERMISSIONS /
// normalizeRole), mirrored for the web session (1.0.60). "user" and
// "sub_admin" are legacy desktop names; sub-admin is not a role —
// approval flips standard_user to power_user (see api/_admin.cjs).
// Batch B1 (1.0.67): company_admin manages only their own company
// (server-side company scoping in api/_company.cjs); free_user has
// no company and gets the public calculators only.
const ROLES = ["guest", "standard_user", "power_user", "master_user", "department_head", "admin", "company_admin", "free_user"];
const ROLE_PERMISSIONS = {
  guest: ["view"],
  standard_user: ["view", "export"],
  power_user: ["view", "export", "upload", "import", "manage_own_data"],
  master_user: ["view", "export", "upload", "import", "manage_all_data"],
  department_head: ["view", "export", "upload", "import", "manage_own_data", "approve", "review", "department_control"],
  admin: ["view", "export", "upload", "import", "manage_all_data", "approve", "review", "department_control", "user_management", "system_control"],
  // Company Admin: admin-level inside their own company only. The
  // permission list matches admin; the company scope (enforced on
  // every API query) is what limits it.
  company_admin: ["view", "export", "upload", "import", "manage_all_data", "approve", "review", "department_control", "user_management", "system_control"],
  // Free user: calculators only. "view" here never opens company
  // data — moduleDataGate refuses every private module for free_user.
  free_user: ["view"],
  main_admin: MAIN_ADMIN_PERMISSIONS,
};

function normalizeRole(role, isMainAdmin = false) {
  if (isMainAdmin || role === "main_admin") return "main_admin";
  if (role === "user") return "standard_user";
  if (role === "sub_admin") return "power_user";
  if (ROLES.includes(role)) return role;
  return "standard_user";
}

function permissionsForRole(role) {
  return (ROLE_PERMISSIONS[normalizeRole(role)] || ROLE_PERMISSIONS.standard_user).slice();
}

function adminAccess(username) {
  const loginId = String(username || "31001625").trim().toLowerCase();
  return {
    username: loginId,
    email: loginId,
    role: "main_admin",
    fullName: "Zakaria Alam Mithu",
    employeeId: "31001625",
    designation: "CTM",
    departments: DEPARTMENTS.slice(),
    subAdmins: [],
    permissions: MAIN_ADMIN_PERMISSIONS.slice(),
    passwordSet: true,
    // Batch B1: the env Main Admin is the platform Super Admin and
    // the Square Fashions (Company #1) admin. Other companies'
    // private data needs a support-access grant (api/_company.cjs).
    isSuperAdmin: true,
    company: { id: null, name: "Square Fashions", slug: "square-fashions", status: "active", plan: "free" },
  };
}

function loadAdminConfig() {
  const username = String(process.env.ZBOM_ADMIN_USERNAME || "31001625").trim().toLowerCase();
  let credential = null;
  try {
    const parsed = JSON.parse(process.env.ZBOM_ADMIN_PASSWORD_HASH || "");
    if (parsed && typeof parsed.salt === "string" && typeof parsed.hash === "string") {
      credential = { salt: parsed.salt, hash: parsed.hash };
    }
  } catch (error) {
    credential = null;
  }
  const secret = process.env.ZBOM_SESSION_SECRET || "";
  return { username, credential, secret };
}

function verifyPassword(password, credential) {
  if (!credential || !credential.salt || !credential.hash) return false;
  let calculated;
  try {
    calculated = crypto
      .pbkdf2Sync(String(password), credential.salt, 150000, 32, "sha256")
      .toString("hex");
  } catch (error) {
    return false;
  }
  let calculatedBuffer;
  let storedBuffer;
  try {
    calculatedBuffer = Buffer.from(calculated, "hex");
    storedBuffer = Buffer.from(credential.hash, "hex");
  } catch (error) {
    return false;
  }
  return (
    calculatedBuffer.length === storedBuffer.length &&
    calculatedBuffer.length > 0 &&
    crypto.timingSafeEqual(calculatedBuffer, storedBuffer)
  );
}

function base64urlEncode(buffer) {
  return Buffer.from(buffer).toString("base64url");
}

function issueToken(username, secret, opts = {}) {
  if (!secret) return null;
  const now = Date.now();
  const remember = opts.remember === true;
  const payload = {
    u: username, role: "main_admin", iat: now, rem: remember,
    // Password-change invalidation: changing the panel password hash
    // in Vercel changes this fingerprint and kills remembered tokens.
    pwd: credentialFingerprint(opts.credential),
    // Single-device session registry (1.0.96, api/_sessions.cjs).
    sid: opts.sessionId || null,
    did: opts.deviceId || null,
    exp: now + (remember ? REMEMBER_TTL_MS : SESSION_TTL_MS),
  };
  const payloadPart = base64urlEncode(JSON.stringify(payload));
  const signature = crypto.createHmac("sha256", secret).update(payloadPart).digest();
  return payloadPart + "." + base64urlEncode(signature);
}

// Scoped session tokens. Same HMAC scheme, distinct role claims so a
// token from one surface can never act on another:
//   main_admin   — env-var Main Admin (panel + web app), issueToken
//   desktop_user — desktop online sign-in (Batch 5), issueDesktopToken
//   web_user     — regular-user website sign-in (1.0.60), issueWebToken
// verifyToken accepts ONLY main_admin, verifyDesktopToken ONLY
// desktop_user, verifyWebToken ONLY web_user. mustChangePassword is set
// only for a temporary-password sign-in; it lets the change-password
// endpoint skip the current-password check (the temp password is
// already used). All tokens expire after SESSION_TTL_MS (30 minutes,
// same as desktop); there is no sliding renewal and no server-side
// revocation (stateless HMAC) — logout clears the browser copy.
function issueScopedToken(employeeId, secret, role, opts = {}) {
  if (!secret) return null;
  const payload = {
    u: String(employeeId || "").trim().toLowerCase(),
    role,
    mustChangePassword: opts.mustChangePassword === true,
    // Batch B1: company claim, so an Employee ID that exists in two
    // companies resolves to the right profile. The claim is only a
    // selector — the server re-reads the profile and its company on
    // every request and never trusts a client-sent company_id.
    cid: opts.companyId || null,
    // Single-device session registry (1.0.96, api/_sessions.cjs):
    // sid is checked against user_sessions on authenticated
    // requests; a revoked sid signs this device out. Tokens issued
    // before 1.0.96 have no sid and stay valid until expiry
    // (no mass logout on update).
    sid: opts.sessionId || null,
    did: opts.deviceId || null,
    cslug: opts.companySlug || null,
    iat: Date.now(),
    rem: opts.remember === true && opts.mustChangePassword !== true,
    exp: Date.now() + (opts.remember === true && opts.mustChangePassword !== true
      ? REMEMBER_TTL_MS : SESSION_TTL_MS),
  };
  const payloadPart = base64urlEncode(JSON.stringify(payload));
  const signature = crypto.createHmac("sha256", secret).update(payloadPart).digest();
  return payloadPart + "." + base64urlEncode(signature);
}

function verifyScopedToken(token, secret, role) {
  if (!token || typeof token !== "string" || !secret) return null;
  const parts = token.split(".");
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
  let expected;
  try {
    expected = crypto.createHmac("sha256", secret).update(parts[0]).digest();
  } catch (error) {
    return null;
  }
  let given;
  try {
    given = Buffer.from(parts[1], "base64url");
  } catch (error) {
    return null;
  }
  if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) {
    return null;
  }
  let payload;
  try {
    payload = JSON.parse(Buffer.from(parts[0], "base64url").toString("utf8"));
  } catch (error) {
    return null;
  }
  if (!payload || payload.role !== role || typeof payload.u !== "string" || !payload.u) return null;
  if (typeof payload.exp !== "number" || payload.exp <= Date.now()) return null;
  return payload;
}

function issueDesktopToken(employeeId, secret, opts = {}) {
  return issueScopedToken(employeeId, secret, "desktop_user", opts);
}

function verifyDesktopToken(token, secret) {
  return verifyScopedToken(token, secret, "desktop_user");
}

function issueWebToken(employeeId, secret, opts = {}) {
  return issueScopedToken(employeeId, secret, "web_user", opts);
}

function verifyWebToken(token, secret) {
  return verifyScopedToken(token, secret, "web_user");
}

function verifyTokenPayload(token, secret) {
  if (!token || typeof token !== "string" || !secret) return null;
  const parts = token.split(".");
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
  let expected;
  try {
    expected = crypto.createHmac("sha256", secret).update(parts[0]).digest();
  } catch (error) {
    return null;
  }
  let given;
  try {
    given = Buffer.from(parts[1], "base64url");
  } catch (error) {
    return null;
  }
  if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) {
    return null;
  }
  let payload;
  try {
    payload = JSON.parse(Buffer.from(parts[0], "base64url").toString("utf8"));
  } catch (error) {
    return null;
  }
  if (!payload || payload.role !== "main_admin" || typeof payload.u !== "string") return null;
  if (typeof payload.exp !== "number" || payload.exp <= Date.now()) return null;
  return payload;
}

function verifyToken(token, secret) {
  const payload = verifyTokenPayload(token, secret);
  return payload ? payload.u : null;
}

module.exports = {
  SESSION_TTL_MS,
  REMEMBER_TTL_MS,
  credentialFingerprint,
  DEPARTMENTS,
  MAIN_ADMIN_PERMISSIONS,
  adminAccess,
  loadAdminConfig,
  verifyPassword,
  issueToken,
  verifyToken,
  verifyTokenPayload,
  issueDesktopToken,
  verifyDesktopToken,
  issueWebToken,
  verifyWebToken,
  ROLES,
  ROLE_PERMISSIONS,
  normalizeRole,
  permissionsForRole,
};
