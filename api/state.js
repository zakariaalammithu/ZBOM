// GET /api/state — Phase 1 online state for ZBOM.
//
// Mirrors the shape of desktop main.cjs `erp:get-state` (config, snapshot,
// appVersion, access, departments, departmentStatuses, departmentFiles,
// authenticated, profileImageDataUrl, codeRequirementPreview) but with
// honest Phase 1 values: no account is signed in (guest, authenticated:
// false), no summary/finish-type data is loaded yet, and the material
// snapshot itself comes from /api/materials (see web/web-erp.js).
//
// Phase 2-lite: if the request carries a valid admin session token
// (`Authorization: Bearer <token>`, issued by POST /api/login), the
// response carries the main-admin access object and authenticated: true
// instead of the guest response. Regular-user web sign-in (1.0.60,
// parity Batch A): a web_user token (POST /api/web-login) returns that
// user's real access object + moduleAccess map + lockedModules +
// validity, mirroring desktop erp:get-state; the profile and rules are
// re-read from Supabase on every call so panel changes apply at once.
// No/invalid token gets the guest response: since 1.0.65 (Access
// Management Batch A1) that carries NO company data at all — no
// departments, no master source/row counts — because guests get
// only the public calculators, which need no private API.
// Plain Node req/res only — no framework.
//
// Online Messages (1.0.61, parity Batch B) also route through THIS
// function: vercel.json rewrites /api/messages/<route> here as
// ?__msg=<route> (see api/_messages.cjs). Reviews + User Activity
// (1.0.63, parity Batch C) do the same via ?__rev= / ?__act=;
// BOM history + department files (1.0.64, Batch D) via ?__pd=
// (see api/_parity.cjs). Still exactly 5 functions.
"use strict";

const auth = require("./_auth.cjs");
const adminCore = require("./_admin.cjs");
const mastersModule = require("./_masters.cjs");
const messagesModule = require("./_messages.cjs");
const parityModule = require("./_parity.cjs");
const accessRequestsModule = require("./_access-requests.cjs");
const persistModule = require("./_persist.cjs");
const seedsModule = require("./_seeds.cjs");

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

const GUEST_ACCESS = {
  role: "guest",
  fullName: "Guest User",
  username: "",
  employeeId: "",
  departments: [],
  subAdmins: [],
  permissions: ["view"],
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

module.exports = async (req, res) => {
  // Website shared-master read (1.0.58): /api/masters/<key> rewrites
  // here as ?__master=<key> so no new serverless function is added.
  try {
    const params = new URL(req.url || "/", "http://localhost").searchParams;
    const msgRoute = params.get("__msg");
    if (msgRoute) {
      await messagesModule.dispatchMessages(req, res, msgRoute);
      return;
    }
    const revRoute = params.get("__rev");
    if (revRoute) {
      await parityModule.dispatchParity(req, res, "reviews", revRoute);
      return;
    }
    const actRoute = params.get("__act");
    if (actRoute) {
      await parityModule.dispatchParity(req, res, "activity", actRoute);
      return;
    }
    const arRoute = params.get("__ar");
    if (arRoute) {
      await accessRequestsModule.dispatchAccessRequests(req, res, arRoute);
      return;
    }
    const pdRoute = params.get("__pd");
    if (pdRoute) {
      await persistModule.dispatchPersist(req, res, pdRoute);
      return;
    }
    const seedName = params.get("__seed");
    if (seedName) {
      // Bundled seed masters (1.0.65): authenticated only, served
      // from api/masters-data/ — never public static files. A guest
      // is rejected inside serveSeed without touching the database.
      let db = null;
      try { db = adminCore.createSupabaseDb(); } catch (error) { db = null; }
      await seedsModule.serveSeed(req, res, seedName, {
        resolveSession: (r) => adminCore.resolveWebSession(db, r),
        moduleDataGate: adminCore.moduleDataGate,
      });
      return;
    }
    const masterKey = params.get("__master");
    if (masterKey) {
      // db may be null when Supabase is not configured: getMaster
      // still answers guest 401 first, signed-in gets an honest 503.
      // Master propagation (1.0.100): versions/publish/clear ride the
      // same rewrite (/api/masters/versions etc.) — still 5 functions.
      // Desktop tokens are accepted ONLY here (master sync), never
      // for /api/state itself.
      let db = null;
      try { db = adminCore.createSupabaseDb(); } catch (error) { db = null; }
      const masterHandlers = mastersModule.createMasterHandlers({
        db,
        resolveSession: (r) => adminCore.resolveWebSession(db, r, undefined, { allowDesktopToken: true }),
        moduleDataGate: adminCore.moduleDataGate,
      });
      if (masterKey === "versions") await masterHandlers.getMasterVersions(req, res);
      else if (masterKey === "publish") await masterHandlers.publishMaster(req, res);
      else if (masterKey === "own-photo") await masterHandlers.saveOwnPhoto(req, res);
      else if (masterKey === "clear") await masterHandlers.clearMasterOnline(req, res);
      else await masterHandlers.getMaster(req, res, masterKey);
      return;
    }
  } catch (error) {
    // A master route failure must answer honestly, not fall through
    // to a guest state payload.
    try {
      const params2 = new URL(req.url || "/", "http://localhost").searchParams;
      if (params2.get("__master")) {
        sendJson(res, 503, { ok: false, message: "Master storage is not available right now." });
        return;
      }
    } catch (ignored) { /* fall through */ }
  }
  if (req.method !== "GET") {
    res.writeHead(405, { Allow: "GET" });
    res.end("Method Not Allowed");
    return;
  }
  // Session resolution: main_admin token -> Main Admin access;
  // web_user token -> that user's access + moduleAccess/lockedModules/
  // validity (profile re-read; a removed/inactive profile falls back
  // to guest, never to wider access). Database failure with a
  // web_user token also falls back to guest here — data endpoints
  // (masters/materials) fail closed for signed-in users instead.
  let authenticated = false;
  let access = GUEST_ACCESS;
  let moduleAccess = {};
  let modulePermissions = null;
  let lockedModules = [];
  let validity = null;
  let sessionScope = null;
  let mustChangePassword = false;
  let sessionRevoked = false;
  let revokeMessage = "";
  const header = String((req.headers && req.headers.authorization) || "");
  const match = /^Bearer\s+(.+)$/.exec(header);
  if (match) {
    const config = auth.loadAdminConfig();
    const username = auth.verifyToken(match[1].trim(), config.secret);
    if (username && username.toLowerCase() === config.username) {
      authenticated = true;
      access = auth.adminAccess(config.username);
      sessionScope = { isSquare: true, isFree: false };
      moduleAccess = adminCore.effectiveModuleAccess(null, null, "31001625", "", true);
      modulePermissions = adminCore.mainAdminPermissions();
      access.modulePermissions = modulePermissions;
      validity = { hasAccount: true, valid: true, expired: false, validUntil: "", daysLeft: 0, isMainAdmin: true };
    } else if (config.secret && auth.verifyWebToken(match[1].trim(), config.secret)) {
      try {
        const session = await adminCore.resolveWebSession(adminCore.createSupabaseDb(), req);
        if (session.sessionRevoked) {
          sessionRevoked = true;
          revokeMessage = session.revokeMessage || "";
        }
        if (session.kind === "web_user") {
          authenticated = true;
          access = session.access;
          moduleAccess = session.moduleAccess;
          modulePermissions = session.modulePermissions || null;
          lockedModules = session.lockedModules;
          validity = session.validity;
          sessionScope = session.scope || null;
        } else if (session.kind === "must_change_password") {
          // Temporary-password token (1.0.66 scope, identity fixed
          // 1.0.72): NOT authenticated for data — guest lockdown,
          // calculators only, no departments/sources/materials —
          // but the header keeps the user's own name/ID so the
          // forced password-change notice is not overwritten by a
          // Guest User refresh. Own identity only; filePermissions
          // and departments are stripped.
          authenticated = false;
          mustChangePassword = true;
          access = {
            role: session.access.role,
            fullName: session.access.fullName,
            username: session.access.username,
            employeeId: session.access.employeeId,
            departments: [],
            subAdmins: [],
            permissions: ["view"],
            filePermissions: ["calculator", "productionCalculation",
              "ydStripeCalculator", "fleeceCalculation"],
            mustChangePassword: true,
          };
          moduleAccess = adminCore.calculatorOnlyModuleAccess();
          lockedModules = session.lockedModules || [];
          validity = session.validity;
          sessionScope = null;
        }
      } catch (error) {
        console.log("ZBOM state web session failed: " + error.message);
      }
    }
  }
  sendJson(res, 200, {
    appVersion: "1.0.118",
    phase: 1,
    online: true,
    config: { autoUpdate: false },
    snapshot: {
      materials: [],
      summary: [],
      diaWiseSummary: [],
      diaWiseTotals: {},
      zSummary: [],
      zSummaryMeta: null,
      finishType: [],
      // The bundled Fabric index is Square Fashions data; another
      // company (or a free user) never sees its source metadata.
      sources: authenticated && sessionScope && sessionScope.isSquare ? {
        materials: {
          filename: "Fabric Material code-.xlsx",
          sheet: "Mastar file",
          modifiedAt: null,
        },
      } : {},
      updatedAt: null,
    },
    access,
    publicModules: ["calculator", "productionCalculation", "ydStripeCalculator", "fleeceCalculation"],
    moduleAccess,
    modulePermissions,
    lockedModules,
    validity,
    // Department NAMES are public (sidebar shows them locked and the
    // account-creation form needs the list); statuses/files stay empty
    // for guests. Emptying this broke department selection (1.0.84).
    departments: !authenticated ? DEPARTMENTS.slice()
      : sessionScope && sessionScope.isSquare ? DEPARTMENTS
      : (access.departments || []),
    departmentStatuses: {},
    departmentFiles: [],
    usageAnalytics: [],
    authenticated,
    mustChangePassword,
    sessionRevoked,
    revokeMessage,
    profileImageDataUrl: "",
    codeRequirementPreview: { rows: [], file: "", sheetName: "" },
    materialsSource: authenticated && sessionScope && sessionScope.isSquare ? {
      file: "Fabric Material code-.xlsx",
      sheet: "Mastar file",
      rows: 103710,
      note: "Search via GET /api/materials?q=... — the full master is never sent to the browser.",
    } : null,
  });
};
