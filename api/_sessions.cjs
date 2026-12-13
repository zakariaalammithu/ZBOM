// api/_sessions.cjs — single-device account enforcement (1.0.96).
//
// One account, one computer at a time (user-approved 2026-12-13).
// Tokens stay stateless HMAC (api/_auth.cjs) but now carry a session
// id (`sid`) + device id (`did`) claim; this module owns the
// server-side session registry (Supabase `user_sessions`, see
// supabase/zbom-single-device-sessions.sql) that makes a token
// revocable:
//
//   * Sign-in registers a session row and revokes the account's
//     older active sessions beyond its device limit (default 1; the
//     Main Admin may allow a specific user 2 — profiles.device_limit).
//   * Every authenticated request path checks the registry
//     (resolveWebSession / resolvePanelActor / session-check), so a
//     revoked device is signed out at its next check/action with
//     "Your account was signed in on another computer."
//   * Remember Me tokens carry the same sid, so signing in
//     elsewhere revokes the remembered session too.
//   * The Admin Panel lists active sessions (who, which device,
//     last active) and can force-logout any of them.
//
// Migration / backward compatibility:
//   * Tokens issued before 1.0.96 carry no sid — they are accepted
//     as legacy sessions until they expire (30 min, or 30 days for
//     Remember Me), so nobody is mass-logged-out by the update.
//     The first sign-in after the update registers the device and
//     enforcement applies from then on.
//   * Until the SQL is run the user_sessions table does not exist:
//     registration/checks degrade to "not enforced" instead of
//     breaking sign-in (same pattern as the company foundation).
//   * The env Main Admin is registered for visibility but never
//     auto-revoked (limit = unlimited): the owner signs in from the
//     panel, website and desktop and must not kick himself out.
//     Force-logout from the panel still works on those rows.
//
// Honest offline limit: a device with no internet (and no office
// LAN) keeps its local session until it next contacts the server
// or the share — checks run on startup, sign-in, heartbeat and
// authenticated requests, so revocation lands at first contact.
"use strict";

const crypto = require("node:crypto");
const companyModule = require("./_company.cjs");

const SESSIONS_TABLE = "user_sessions";
const REVOKE_REASON_ELSEWHERE = "signed-in-elsewhere";
const REVOKE_REASON_ADMIN = "admin-force-logout";
const REVOKE_REASON_LOGOUT = "logout";
const REVOKED_MESSAGE = "Your account was signed in on another computer. Please sign in again.";
const FORCE_LOGOUT_MESSAGE = "You were signed out by the Admin. Please sign in again.";
// last_active_at is stamped at most this often per session so
// authenticated data calls stay cheap.
const TOUCH_INTERVAL_MS = 5 * 60 * 1000;

function isMissingSessionsSchema(error) {
  if (!error) return false;
  const code = String(error.upstreamCode || error.code || "");
  if (["42P01", "42703", "PGRST204", "PGRST205"].includes(code)) return true;
  const message = String(error.message || "");
  return /user_sessions|device_limit/i.test(message)
    && /does not exist|schema cache|Could not find/i.test(message);
}

// Per-user device limit: default 1, Main Admin may set 2 (clamped
// 1..5 so a bad value can never mean "unlimited" for a regular user).
function deviceLimitFor(profile) {
  const raw = Number(profile && profile.device_limit);
  if (!Number.isFinite(raw) || raw < 1) return 1;
  return Math.min(5, Math.floor(raw));
}

function cleanDeviceField(value, max = 80) {
  return String(value || "").replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, max);
}

// Device identity from a sign-in body. Clients send a stable
// per-device id (desktop: persisted uuid; web: localStorage uuid)
// plus a human label. Missing values fall back to a surface label —
// enforcement still works (each sign-in is its own session), the
// panel just shows a generic device name.
function deviceFromBody(body, surface) {
  const fallbackType = surface === "desktop" ? "Desktop app" : "Web browser";
  return {
    deviceId: cleanDeviceField(body && body.deviceId, 64) || "",
    deviceName: cleanDeviceField(body && body.deviceName) || fallbackType,
    deviceType: cleanDeviceField(body && body.deviceType, 40) || fallbackType,
  };
}

function sameCompany(rowCompanyId, companyId) {
  return String(rowCompanyId || "") === String(companyId || "");
}

// Register a fresh session for an account and revoke older active
// sessions beyond the limit. Returns { sessionId, enforced }.
// enforced=false means the registry table is not there yet (SQL not
// run) or no db — sign-in proceeds exactly as before 1.0.96 and
// the token simply carries no sid.
async function registerSession(db, opts = {}) {
  if (!db) return { sessionId: null, enforced: false };
  const now = opts.now instanceof Date ? opts.now : new Date();
  const nowIso = now.toISOString();
  const employeeId = String(opts.employeeId || "").trim().toLowerCase();
  if (!employeeId) return { sessionId: null, enforced: false };
  const sessionId = crypto.randomUUID();
  // Guarantee strict ordering even for same-millisecond sign-ins:
  // the new session's created_at is always after every existing
  // row for this account, so "revoke the oldest" is unambiguous.
  let createdMs = now.getTime();
  try {
    const existing = await db.select(SESSIONS_TABLE, {
      eq: { employee_id: employeeId },
      order: { column: "created_at", ascending: false },
      limit: 1,
    });
    const maxMs = existing && existing[0]
      ? Date.parse(String(existing[0].created_at || "")) : NaN;
    if (Number.isFinite(maxMs) && maxMs >= createdMs) createdMs = maxMs + 1;
  } catch (error) {
    if (isMissingSessionsSchema(error)) return { sessionId: null, enforced: false };
    throw error;
  }
  const createdIso = new Date(createdMs).toISOString();
  const row = {
    id: sessionId,
    employee_id: employeeId,
    full_name: cleanDeviceField(opts.fullName, 120),
    company_id: opts.companyId || null,
    device_id: cleanDeviceField(opts.deviceId, 64),
    device_name: cleanDeviceField(opts.deviceName) || "Unknown device",
    device_type: cleanDeviceField(opts.deviceType, 40) || "Unknown",
    surface: cleanDeviceField(opts.surface, 20) || "web",
    remember_me: opts.remember === true,
    created_at: createdIso,
    last_active_at: createdIso,
    expires_at: opts.expiresAt || null,
    revoked_at: null,
    revoke_reason: "",
  };
  try {
    await db.insert(SESSIONS_TABLE, row);
  } catch (error) {
    if (isMissingSessionsSchema(error)) return { sessionId: null, enforced: false };
    throw error;
  }
  const limit = Number.isFinite(Number(opts.limit)) && Number(opts.limit) > 0
    ? Math.floor(Number(opts.limit)) : 1;
  try {
    const rows = await db.select(SESSIONS_TABLE, {
      eq: { employee_id: employeeId },
      order: { column: "created_at", ascending: false },
    });
    const active = (rows || []).filter((r) => r.id !== sessionId
      && !r.revoked_at
      && sameCompany(r.company_id, row.company_id)
      && (!r.expires_at || Date.parse(r.expires_at) > now.getTime()));
    // Keep the newest (limit - 1) older sessions; revoke the rest.
    const toRevoke = active.slice(Math.max(0, limit - 1));
    for (const old of toRevoke) {
      await db.update(SESSIONS_TABLE, { id: old.id }, {
        revoked_at: nowIso,
        revoke_reason: REVOKE_REASON_ELSEWHERE,
      });
    }
  } catch (error) {
    if (!isMissingSessionsSchema(error)) throw error;
  }
  return { sessionId, enforced: true };
}

// Check a token payload against the registry.
//   { ok: true, legacy }  — allowed (legacy = pre-1.0.96 token with
//                           no sid, or registry not installed yet)
//   { ok: false, code, reason, message } — revoked; caller must
//                           sign the device out with `message`.
async function checkSession(db, payload, now = new Date()) {
  if (!payload || !payload.sid) return { ok: true, legacy: true };
  if (!db) return { ok: true, legacy: true };
  let rows;
  try {
    rows = await db.select(SESSIONS_TABLE, { eq: { id: String(payload.sid) } });
  } catch (error) {
    if (isMissingSessionsSchema(error)) return { ok: true, legacy: true };
    throw error;
  }
  const row = (rows || [])[0];
  if (!row) {
    // The session row is gone (archived/cleaned): treat as revoked
    // so a copied token cannot outlive its registry entry.
    return {
      ok: false, code: "session-revoked", reason: REVOKE_REASON_ELSEWHERE,
      message: REVOKED_MESSAGE,
    };
  }
  if (row.revoked_at) {
    return {
      ok: false,
      code: "session-revoked",
      reason: row.revoke_reason || REVOKE_REASON_ELSEWHERE,
      message: row.revoke_reason === REVOKE_REASON_ADMIN
        ? FORCE_LOGOUT_MESSAGE : REVOKED_MESSAGE,
    };
  }
  const lastMs = Date.parse(String(row.last_active_at || ""));
  if (!Number.isFinite(lastMs) || now.getTime() - lastMs > TOUCH_INTERVAL_MS) {
    try {
      await db.update(SESSIONS_TABLE, { id: row.id }, {
        last_active_at: now.toISOString(),
      });
    } catch (error) {
      if (!isMissingSessionsSchema(error)) throw error;
    }
  }
  return { ok: true, legacy: false, session: row };
}

async function revokeSession(db, sessionId, reason, now = new Date()) {
  if (!db || !sessionId) return { ok: false, enforced: false };
  try {
    const rows = await db.update(SESSIONS_TABLE, { id: String(sessionId) }, {
      revoked_at: now.toISOString(),
      revoke_reason: reason || REVOKE_REASON_ADMIN,
    });
    return { ok: Array.isArray(rows) && rows.length > 0, enforced: true };
  } catch (error) {
    if (isMissingSessionsSchema(error)) return { ok: false, enforced: false };
    throw error;
  }
}

// Active (not revoked, not expired) sessions, newest first. The
// caller scopes by company; rows carry company_id for that filter.
async function listActiveSessions(db, now = new Date()) {
  if (!db) return { sessions: [], enforced: false };
  let rows;
  try {
    rows = await db.select(SESSIONS_TABLE, {
      order: { column: "last_active_at", ascending: false },
      limit: 500,
    });
  } catch (error) {
    if (isMissingSessionsSchema(error)) return { sessions: [], enforced: false };
    throw error;
  }
  const sessions = (rows || []).filter((r) => !r.revoked_at
    && (!r.expires_at || Date.parse(r.expires_at) > now.getTime()));
  return { sessions, enforced: true };
}

function sessionView(row) {
  return {
    sessionId: row.id,
    employeeId: row.employee_id,
    fullName: row.full_name || "",
    companyId: row.company_id || null,
    deviceName: row.device_name || "Unknown device",
    deviceType: row.device_type || "",
    surface: row.surface || "",
    rememberMe: row.remember_me === true,
    signedInAt: row.created_at || "",
    lastActiveAt: row.last_active_at || "",
  };
}

module.exports = {
  SESSIONS_TABLE,
  REVOKE_REASON_ELSEWHERE,
  REVOKE_REASON_ADMIN,
  REVOKE_REASON_LOGOUT,
  REVOKED_MESSAGE,
  FORCE_LOGOUT_MESSAGE,
  isMissingSessionsSchema,
  deviceLimitFor,
  deviceFromBody,
  registerSession,
  checkSession,
  revokeSession,
  listActiveSessions,
  sessionView,
};
