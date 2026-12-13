// POST /api/login — Phase 2-lite single-admin login for ZBOM online.
// Regular-user website sign-in (1.0.60) routes through this same
// function as __route=web-login / web-change-password /
// web-recovery-request (see api/_admin.cjs createWebLoginHandlers).
//
// The ONE admin account is configured by Vercel environment variables
// (see ONLINE_PLAN.md): ZBOM_ADMIN_USERNAME (default "31001625"),
// ZBOM_ADMIN_PASSWORD_HASH (JSON {"salt","hash"}, PBKDF2 — generate it
// with scripts/make-admin-hash.cjs), ZBOM_SESSION_SECRET (token signing).
// There is no user database; no other account can sign in.
//
// Success: 200 { ok: true, token, access } — token is an HMAC-signed
// session token, valid 30 minutes (see api/_auth.cjs). The browser sends
// it back as `Authorization: Bearer <token>`.
// Failure — wrong username, wrong password, or env vars unset — is
// always 401 { ok: false, message: "Incorrect username or password." }.
// The message never says which field failed, and a missing server
// configuration looks exactly like a wrong password.
// Plain Node req/res only — no framework, works on Vercel and locally.
"use strict";

const auth = require("./_auth.cjs");
const admin = require("./_admin.cjs");

const FAIL = { ok: false, message: "Incorrect username or password." };
// Per-IP failed-attempt cap (1.0.52): 10 failures in 15 minutes locks
// that IP out of further attempts until the window passes. In-memory
// per serverless instance — a speed bump, not a distributed lockout.
const loginLimiter = admin.createLoginLimiter({ maxFailures: 10, windowMs: 15 * 60 * 1000 });

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "Content-Length": Buffer.byteLength(body),
  });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve) => {
    let data = "";
    req.on("data", (chunk) => {
      data += chunk;
      // Never accept an unbounded body for a login request.
      if (data.length > 8192) req.destroy();
    });
    req.on("end", () => resolve(data));
    req.on("error", () => resolve(""));
  });
}

module.exports = async (req, res) => {
  // Batch 5: desktop online sign-in routes through THIS function via
  // vercel.json rewrites (/api/desktop-login and
  // /api/desktop-change-password -> /api/login?__route=...). Never add
  // a new api/ route file (Vercel Hobby 12-function limit).
  let routeName = "";
  try {
    routeName = new URL(req.url || "/", "http://localhost").searchParams.get("__route") || "";
  } catch (error) { routeName = ""; }
  if (routeName === "desktop-login" || routeName === "desktop-change-password" || routeName === "desktop-sync-credential") {
    return admin.dispatchDesktopLogin(req, res, routeName);
  }
  if (routeName === "web-login" || routeName === "web-change-password"
    || routeName === "web-recovery-request" || routeName === "web-register"
    || routeName === "guest-usage" || routeName === "forgot-password"
    || routeName === "desktop-register" || routeName === "session-check") {
    return admin.dispatchWebLogin(req, res, routeName);
  }
  if (req.method !== "POST") {
    res.writeHead(405, { Allow: "POST" });
    res.end("Method Not Allowed");
    return;
  }
  const ip = admin.clientIp(req);
  if (loginLimiter.isBlocked(ip)) {
    console.log("ZBOM login blocked: too many failed attempts from this IP");
    sendJson(res, 429, { ok: false, message: "Too many sign-in attempts. Please wait 15 minutes and try again." });
    return;
  }
  let body = {};
  try {
    body = JSON.parse((await readBody(req)) || "{}");
  } catch (error) {
    loginLimiter.recordFailure(ip);
    sendJson(res, 401, FAIL);
    return;
  }
  const config = auth.loadAdminConfig();
  const username = String(body.username || "").trim().toLowerCase();
  const password = String(body.password || "");
  // Diagnostic only: log WHICH check failed to Vercel Runtime Logs so a
  // persistent 401 can be diagnosed. The 401 response stays identical,
  // and nothing secret is ever logged (no password, no hash, no token).
  let failReason = null;
  if (!config.credential) {
    failReason = "no credential (ZBOM_ADMIN_PASSWORD_HASH missing or not JSON)";
  } else if (!config.secret) {
    failReason = "no secret (ZBOM_SESSION_SECRET missing)";
  } else if (username !== config.username) {
    failReason = "username mismatch";
  } else if (!auth.verifyPassword(password, config.credential)) {
    failReason = "password mismatch";
  }
  if (failReason) {
    loginLimiter.recordFailure(ip);
    console.log("ZBOM login fail: " + failReason);
    sendJson(res, 401, FAIL);
    return;
  }
  // Single-device registry (1.0.96): Main Admin sessions are
  // registered for panel visibility, never auto-revoked.
  let mainSession = { sessionId: null, deviceId: null };
  try {
    mainSession = await admin.registerSignInSession(admin.createSupabaseDb(), {
      employeeId: "31001625", fullName: "Zakaria Alam Mithu",
      body, surface: "web", remember: body.rememberMe === true, limit: 999,
    });
  } catch (error) { /* registry is best-effort at sign-in */ }
  const token = auth.issueToken(config.username, config.secret, {
    remember: body.rememberMe === true, credential: config.credential,
    sessionId: mainSession.sessionId, deviceId: mainSession.deviceId,
  });
  if (!token) {
    loginLimiter.recordFailure(ip);
    sendJson(res, 401, FAIL);
    return;
  }
  loginLimiter.recordSuccess(ip);
  sendJson(res, 200, { ok: true, token, access: auth.adminAccess(config.username) });
};
