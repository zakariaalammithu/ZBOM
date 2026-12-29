// web-erp.js — ZBOM online bridge (website window.erp).
//
// Loaded in web/index.html BEFORE renderer.js. It defines window.erp in a
// plain browser, with the same method names as desktop-client/preload.cjs
// (which uses Electron ipcRenderer), but backed by fetch() to /api/*
// where a real online implementation exists, and by safe no-ops elsewhere.
//
// What is REAL online:
//   - getState / getAccessState / update — guest state from /api/state,
//     plus the first 50 rows of the real Fabric Material master from
//     /api/materials (full server-side search is wired by web-online.js).
//   - adminLogin — REAL: POST /api/web-login (1.0.60, parity Batch A)
//     signs in regular users by Employee ID + password against the
//     Supabase profiles (temp password use-once + forced change,
//     validity, module-access denies and grants enforced server-side),
//     and the Main Admin by admin email or 31001625 + panel password.
//     On success the 30-minute session token is kept in sessionStorage
//     (per-tab; gone when the tab closes — the documented storage
//     choice, same scope as desktop's 30-minute session) and sent as
//     `Authorization: Bearer <token>`; getState/getAccessState then
//     return that user's real access object + moduleAccess map.
//     Logout clears the token; the token itself expires server-side
//     after 30 minutes and cannot be revoked earlier (stateless HMAC).
//   - getZkngState / getLsmwBomState / getRoutingState /
//     getCharacteristicsState — live in-memory session states for the
//     upload modules (see below). Since 1.0.65 they are private:
//     sign-in + module access required (guest = public calculators
//     only); the server gates every master/seed behind them.
//   - Upload modules — ZKNG / LSMW BOM / Routing / Characteristics
//     generation runs entirely in the browser, ported from the desktop
//     handlers in desktop-client/main.cjs (same matching rules, same
//     output shapes). The masters are bundled as JSON under
//     api/masters-data/ and served authenticated-only via
//     /api/seed/* (built by scripts/build-master-index.cjs); the
//     user's file is read with a file picker and never leaves their
//     computer; the ready file is generated in memory and downloaded
//     with a Blob. A page reload loses the ready file.
//   - exportRows — client-side CSV *and* real Excel (.xlsx) download
//     (1.0.64): same columns, Dia Wise report header/totals and
//     filename as desktop erp:export, styled via xlsx-style.js.
//   - saveSettings — echoes the settings back (no server settings store yet).
//   - Reviews (1.0.63, parity Batch C) — REAL: getReviews /
//     submitReview / moderateReview POST to /api/reviews/<route>
//     (api/_parity.cjs through the api/state.js dispatcher), desktop
//     rules exactly: 4 or 5 stars only, one active review per user,
//     visible list public, Main Admin hide/unhide/remove.
//   - User Activity (1.0.63) — recordUsage POSTs to
//     /api/activity/record (signed-in only; module opens throttled
//     server-side like desktop) and getUserActivity POSTs to
//     /api/activity/user-activity (Main Admin only, desktop shape).
//     Sign-in is recorded server-side by /api/web-login; logout is
//     recorded here before the token is dropped. accountHeartbeat
//     stays { ok: true } (desktop stub too).
//   - Change Photo (1.0.63) — chooseProfileImage opens a browser
//     file picker (png/jpg/jpeg/webp, 5 MB cap like desktop),
//     downscales large images for storage, and persists the data
//     URL in localStorage per user. The photo is per-browser online,
//     exactly like the desktop photo is per-machine local.
//
// What is HONESTLY NOT built online (see ONLINE_PLAN.md):
//   - registerAccount — REAL since 1.0.68 (Batch B2): FREE
//     self-registration (name/email/password) creates a free_user
//     account: calculators permanently, no company data, message
//     the Admin, apply for a company workspace later. Company
//     accounts are still admin-created / application-approved.
//   - Messages (1.0.61, parity Batch B) — REAL: the window.erp
//     message methods (listChatUsers, getUserConversations,
//     getUserConversation, sendUserMessage, markUserConversationRead,
//     getUserMessageAttachment, openUserMessageAttachment,
//     createUserGroup, getUserGroups, getUserGroup,
//     sendUserGroupMessage, leaveUserGroup, addUserGroupMembers,
//     removeUserGroupMember) POST to /api/messages/<route> with the
//     session token, returning the exact desktop handler shapes, so
//     the ported desktop Messages UI in renderer.js works unchanged.
//     Online attachment cap: 5 files, 3 MB total per message (Vercel
//     4.5 MB body limit); openUserMessageAttachment downloads the file
//     with a Blob instead of opening it with a desktop app.
//   - changeOwnPassword — REAL for regular users (POST
//     /api/web-change-password; the new password also queues for the
//     office via the sealed update file). The Main Admin panel
//     password still lives in Vercel env and cannot change in-app.
//   - Master uploads (1.0.64, parity Batch D) — REAL: ZKNG / LSMW /
//     ROUTING / Characteristics / Finish Type / Summary / Code
//     Requirement / Yarn for BOM Check replace the website master
//     (desktop replace semantics; merge masters stay merge), Fabric
//     Master uploads gzipped (~2.1 MB) and is served by
//     /api/materials with bundled fallback. Main-Admin-only online
//     (panel authority); seed fallback when nothing uploaded.
//   - BOM Check persistence (1.0.64) — yarn master + per-admin check
//     history + report data in Supabase, survive reload; guest /
//     signed-out keeps localStorage history metadata only.
//   - Department files (1.0.64) — upload/list/download/status via
//     Supabase, desktop gating, 2.5 MB/file online cap (honest).
//   - Administration panels (1.0.64) — in-app panels wired to
//     /api/admin/* (users/roles/validity/recovery/module-access/
//     grants/temp-reset/activity); departments managed in-app.
//   - Remember Me (1.0.64) — checkbox prefills the Employee ID and
//     keeps the 30-minute session token in localStorage across tab
//     close; the password is NEVER stored (desktop encrypts it with
//     DPAPI — a browser has no equivalent, so online Remember Me
//     deliberately does not save the password).
//   - Desktop-only actions (chooseFolder, openPath, reloadApp,
//     installer publish/install, saved accounts on this computer) —
//     safe no-ops / honest messages, they cannot exist in a browser.
//     checkSoftwareUpdate reports the deployed website version from
//     /api/state (appVersion); Update Now reloads the newest
//     deployed version — there is no installer on the website.
//
// This file must never be copied into desktop-client/: the desktop app
// keeps using preload.cjs + Electron IPC.
"use strict";

(function () {
  // FREE registration (1.0.68, Batch B2) is real: POST
  // /api/web-register. Company accounts remain admin-created.
  var PHASE2_FEATURE =
    "This cannot be done on the website — please use the desktop app.";
  var DESKTOP_ONLY = "This is available in the desktop app only, not online.";
  var PASSWORD_CHANGE_MESSAGE =
    "The online admin password cannot be changed from the app — update ZBOM_ADMIN_PASSWORD_HASH in Vercel and redeploy.";
  var TOKEN_KEY = "zbom-online-token";
  var PROFILE_IMAGES_KEY = "zbom-profile-images-v1";
  // Last signed-in identity seen by getState/getAccessState/login, so
  // chooseProfileImage knows whose photo slot to write (desktop keys
  // the photo by username the same way).
  var currentUsername = "";
  function loadProfileImages() {
    try {
      var raw = window.localStorage && window.localStorage.getItem(PROFILE_IMAGES_KEY);
      var parsed = raw ? JSON.parse(raw) : {};
      return parsed && typeof parsed === "object" ? parsed : {};
    } catch (error) { return {}; }
  }
  function profileImageFor(username) {
    if (!username) return "";
    var value = loadProfileImages()[String(username).toLowerCase()];
    if (value && typeof value === "object") value = value.url;
    return typeof value === "string" && value.startsWith("data:image/") ? value : "";
  }
  function profileImageUpdatedAtFor(username) {
    if (!username) return "";
    var value = loadProfileImages()[String(username).toLowerCase()];
    return value && typeof value === "object" ? String(value.updatedAt || "") : "";
  }
  function saveProfileImage(username, dataUrl) {
    try {
      var all = loadProfileImages();
      all[String(username).toLowerCase()] = { url: dataUrl, updatedAt: new Date().toISOString() };
      window.localStorage.setItem(PROFILE_IMAGES_KEY, JSON.stringify(all));
      return true;
    } catch (error) { return false; }
  }
  function noteIdentity(access, authenticated) {
    currentUsername = authenticated && access
      ? String(access.username || access.employeeId || "").toLowerCase() : "";
    return currentUsername;
  }

  function notAvailable(message) {
    return { ok: false, message: message || PHASE2_FEATURE };
  }

  // Session token storage + Remember Me (1.0.64, desktop parity).
  // Default: sessionStorage (per-tab, gone when the tab closes).
  // Remember Me CHECKED at sign-in: the token goes to localStorage
  // so the session survives tab close for 30 days (server-validated
  // token expiry; logout/password change/disable/validity expiry
  // invalidate it), and the Employee ID is
  // remembered for prefill. The PASSWORD IS NEVER STORED online:
  // desktop encrypts it with DPAPI/machine key; a browser has no
  // equivalent secret store, so saving it would be plain-text
  // credential storage. Unchecked sign-in forgets the remembered ID.
  var REMEMBER_ID_KEY = "zbom-remembered-employee-id";
  // Single-device enforcement (1.0.96): stable per-browser device
  // id + label sent at sign-in; the server registers the session
  // and revokes this account's older sessions (default limit 1).
  var DEVICE_ID_KEY = "zbom-device-id";
  function deviceIdentity() {
    var id = "";
    try {
      id = window.localStorage && window.localStorage.getItem(DEVICE_ID_KEY) || "";
      if (!id) {
        id = (window.crypto && window.crypto.randomUUID)
          ? window.crypto.randomUUID()
          : "web-" + Date.now() + "-" + Math.random().toString(16).slice(2);
        if (window.localStorage) window.localStorage.setItem(DEVICE_ID_KEY, id);
      }
    } catch (error) { id = id || "web-browser"; }
    var ua = String((window.navigator && window.navigator.userAgent) || "");
    var os = /Windows/i.test(ua) ? "Windows"
      : /Android/i.test(ua) ? "Android"
      : /iPhone|iPad/i.test(ua) ? "iPhone/iPad"
      : /Mac/i.test(ua) ? "Mac"
      : /Linux/i.test(ua) ? "Linux" : "";
    var browser = /Edg\//i.test(ua) ? "Edge"
      : /Chrome\//i.test(ua) ? "Chrome"
      : /Firefox\//i.test(ua) ? "Firefox"
      : /Safari\//i.test(ua) ? "Safari" : "Browser";
    return {
      deviceId: id,
      deviceName: (os ? os + " " : "") + browser,
      deviceType: /Mobi|Android|iPhone/i.test(ua) ? "Mobile web" : "Web browser",
    };
  }
  function getToken() {
    try {
      return (window.sessionStorage && window.sessionStorage.getItem(TOKEN_KEY))
        || (window.localStorage && window.localStorage.getItem(TOKEN_KEY))
        || null;
    } catch (error) {
      return null;
    }
  }

  function setToken(token, remember, employeeId) {
    try {
      if (remember) {
        if (window.localStorage) {
          window.localStorage.setItem(TOKEN_KEY, token);
          if (employeeId) window.localStorage.setItem(REMEMBER_ID_KEY, String(employeeId));
        }
        if (window.sessionStorage) window.sessionStorage.removeItem(TOKEN_KEY);
      } else {
        if (window.sessionStorage) window.sessionStorage.setItem(TOKEN_KEY, token);
        if (window.localStorage) {
          window.localStorage.removeItem(TOKEN_KEY);
          window.localStorage.removeItem(REMEMBER_ID_KEY);
        }
      }
    } catch (error) {
      // Storage unavailable — the login still succeeds, the session just
      // will not survive a reload.
    }
  }

  function clearToken() {
    try {
      if (window.sessionStorage) window.sessionStorage.removeItem(TOKEN_KEY);
      if (window.localStorage) window.localStorage.removeItem(TOKEN_KEY);
    } catch (error) {
      // Nothing to clear.
    }
  }

  function getRememberedLogin() {
    try {
      var id = window.localStorage && window.localStorage.getItem(REMEMBER_ID_KEY);
      return id ? { employeeId: id, remember: true } : { employeeId: "", remember: false };
    } catch (error) {
      return { employeeId: "", remember: false };
    }
  }

  function authHeaders() {
    var headers = { Accept: "application/json" };
    var token = getToken();
    if (token) headers.Authorization = "Bearer " + token;
    return headers;
  }

  async function apiJson(path) {
    var res = await fetch(path, { headers: authHeaders() });
    if (res.status === 401) {
      // Session expired or revoked server-side: drop the stale token so
      // the next call goes out as guest instead of retrying it forever.
      clearToken();
      throw new Error("Request failed: 401 " + path);
    }
    if (!res.ok) throw new Error("Request failed: " + res.status + " " + path);
    return res.json();
  }

  // POST helper that returns the parsed body even on a 4xx, because the
  // login endpoint answers failures with a JSON { ok: false, message }.
  async function apiPostJson(path, payload) {
    var res = await fetch(path, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(payload || {}),
    });
    var data = null;
    try {
      data = await res.json();
    } catch (error) {
      data = null;
    }
    if (!data || typeof data !== "object") {
      return { ok: false, message: "Sign in failed: " + res.status };
    }
    return data;
  }

  // Website shared masters (1.0.58): admin uploads are saved server-side
  // (Supabase via /api/admin/masters/<key>) and served to everyone on
  // read (/api/masters/<key>), subject to each module's existing gating.
  // Any failure falls back to the bundled seed — never a blank page.
  // Master propagation (1.0.100): every signed-in client polls
  // /api/masters/versions every 5 seconds; a changed version force-
  // reloads that master and refreshes the open module, and desktop
  // clients apply the same upload locally + to the office share.
  var masterVersionsKnown = {};
  var masterVersionsBaselined = false;
  function noteMasterVersion(key, updatedAt) {
    masterVersionsKnown[key] = updatedAt || "none";
  }
  async function fetchServerMaster(key) {
    try {
      var res = await fetch("/api/masters/" + key, { headers: authHeaders() });
      if (res.status === 401 || res.status === 403) {
        // Guest (401, 1.0.65) or signed-in user denied this module /
        // expired validity (403): the bundled seed must NOT be
        // substituted — data is withheld.
        var denied = await res.json().catch(function () { return null; });
        return { denied: true, code: denied && denied.code, message: denied && denied.message };
      }
      if (!res.ok) {
        // 404 not-uploaded: seed/none is current until an upload lands.
        if (res.status === 404) noteMasterVersion(key, null);
        return null;
      }
      var data = await res.json().catch(function () { return null; });
      if (data && data.ok && data.payload) {
        noteMasterVersion(key, data.master && data.master.updatedAt);
        return data;
      }
      return null;
    } catch (error) { return null; }
  }
  // Client-side module gate mirroring the server rule (1.0.65):
  // guest -> sign in; expired -> renew; denied / ungranted -> Access
  // Denied. Returns null when allowed, else { ok:false, message }.
  // The server re-checks every private API, so this is UX + defence
  // in depth for browser-local work (Dia local upload, generators).
  async function requireModuleAccess(moduleId, label) {
    var accessState;
    try { accessState = await getAccessState(); } catch (error) { accessState = null; }
    if (!accessState || !accessState.authenticated) {
      return { ok: false, message: "Sign in to access " + label + "." };
    }
    if (accessState.access && accessState.access.role === "main_admin") return null;
    if (viaMasterFileUploadFlag && await hasMasterFileUploadWeb("upload")) return null;
    if (accessState.validity && accessState.validity.expired) {
      return { ok: false, message: "Your Account Validity Has Expired! Please request the Admin to renew your account access." };
    }
    if (accessState.moduleAccess && accessState.moduleAccess[moduleId] === false) {
      return { ok: false, message: "Access Denied! You are not authorized to access this module. Please contact the Admin to request access." };
    }
    return null;
  }
  var viaMasterFileUploadFlag = false;
  async function hasMasterFileUploadWeb(action) {
    try {
      var accessState = await getAccessState();
      var role = accessState && accessState.access && accessState.access.role;
      if (role === "admin" || role === "main_admin") return true;
      var matrix = (accessState && (accessState.modulePermissions
        || (accessState.access && accessState.access.modulePermissions))) || null;
      return Boolean(matrix && matrix.masterFileUpload && matrix.masterFileUpload[action || "upload"]);
    } catch (error) { return false; }
  }
  async function persistMaster(key, payload, sourceFilename) {
    try {
      var token = getToken();
      if (!token) return { ok: false, message: "not signed in" };
      var wirePayload = payload;
      var plain = JSON.stringify(payload);
      if (plain.length > 900000 && !(payload && payload.gzipB64)) {
        wirePayload = { gzipPayloadB64: await gzipTextToB64(plain) };
      }
      var res = await fetch("/api/masters/publish", {
            method: "POST",
            headers: { "Content-Type": "application/json", Accept: "application/json", Authorization: "Bearer " + token },
            body: JSON.stringify({ key: key, payload: wirePayload, sourceFilename: sourceFilename || "", viaMasterFileUpload: Boolean(viaMasterFileUploadFlag) })
          });
      var data = await res.json().catch(function () { return null; });
      if (!res.ok || !data || data.ok === false) {
        return { ok: false, message: (data && data.message) || ("save failed (" + res.status + ")") };
      }
      if (data.master) noteMasterVersion(key, data.master.updatedAt);
      return { ok: true, master: data.master };
    } catch (error) {
      return { ok: false, message: error && error.message ? error.message : String(error) };
    }
  }
  function masterSavedNote(saved) {
    return saved && saved.ok
      ? " Saved for everyone — other users receive it within seconds."
      : " WARNING: could not save online (" + ((saved && saved.message) || "unknown error") + ") — kept in this browser session only.";
  }


  // ---- Batch D persistence helpers (1.0.64) -------------------------
  async function adminApi(path, method, body) {
    var token = getToken();
    if (!token) return { ok: false, message: "Main Admin sign-in is required." };
    try {
      var res = await fetch("/api/admin/" + path, {
        method: method || "GET",
        headers: { "Content-Type": "application/json", Accept: "application/json", Authorization: "Bearer " + token },
        body: method && method !== "GET" ? JSON.stringify(body || {}) : undefined,
      });
      var data = await res.json().catch(function () { return null; });
      return data && typeof data === "object" ? data
        : { ok: false, message: "Request failed: " + res.status };
    } catch (error) {
      return { ok: false, message: "Online storage is not available right now. Please try again." };
    }
  }
  async function persistApi(route, body) {
    try {
      var res = await fetch("/api/persist/" + route, {
        method: "POST",
        headers: Object.assign({ "Content-Type": "application/json" }, authHeaders()),
        body: JSON.stringify(body || {}),
      });
      var data = await res.json().catch(function () { return null; });
      return data && typeof data === "object" ? data
        : { ok: false, message: "Request failed: " + res.status };
    } catch (error) {
      return { ok: false, message: "Online storage is not available right now. Please try again." };
    }
  }
  function bytesToB64(bytes) {
    var binary = "";
    var chunk = 0x8000;
    for (var i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(binary);
  }
  function b64ToBytes(b64) {
    var binary = atob(b64);
    var bytes = new Uint8Array(binary.length);
    for (var i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    return bytes;
  }
  // Fabric Master gzip (1.0.64): ~17.9 MB index JSON -> ~2.1 MB gzip.
  async function gzipTextToB64(text) {
    if (typeof CompressionStream === "undefined") {
      throw new Error("This browser cannot compress the Fabric Master. Please use a current Chrome/Edge browser.");
    }
    var stream = new Blob([text]).stream().pipeThrough(new CompressionStream("gzip"));
    var buffer = await new Response(stream).arrayBuffer();
    return bytesToB64(new Uint8Array(buffer));
  }
  async function readWorkbookAllSheets(file) {
    var XLSXLib = requireSheetJS();
    var buffer = await file.arrayBuffer();
    return XLSXLib.read(buffer, { type: "array", cellDates: true });
  }
  function sheetGrid(wb, sheetName) {
    var XLSXLib = requireSheetJS();
    return XLSXLib.utils.sheet_to_json(wb.Sheets[sheetName], {
      header: 1, defval: "", raw: false, dateNF: "dd.mm.yyyy",
    });
  }
  function uniqueHeaders(headerRow) {
    var seen = {};
    return (headerRow || []).map(function (value, index) {
      var name = String(value == null ? "" : value).trim() || ("Column " + (index + 1));
      if (seen[name]) { seen[name] += 1; name = name + " (" + seen[name] + ")"; }
      else seen[name] = 1;
      return name;
    });
  }
  // Main-Admin-only master replace with honest failure (desktop
  // master_user/admin may also upload; online authority is the
  // Main Admin panel token — documented DIFFERENT).
  async function replaceServerMaster(key, payload, sourceFilename, label) {
    var accessState = await getAccessState();
    var role = accessState && accessState.access && accessState.access.role;
    if (role !== "main_admin"
        && !(viaMasterFileUploadFlag && await hasMasterFileUploadWeb("upload"))) {
      return {
        ok: false,
        message: "Access Restricted. On the website, " + label + " can be replaced by the Main Admin only. Please sign in as Main Admin.",
      };
    }
    var saved = await persistMaster(key, payload, sourceFilename);
    if (!saved.ok) {
      return { ok: false, message: label + " could not be saved on the website (" + saved.message + "). Nothing was changed." };
    }
    return { ok: true, master: saved.master };
  }
  async function clearServerMaster(key, label) {
    var accessState = await getAccessState();
    var role = accessState && accessState.access && accessState.access.role;
    if (role !== "main_admin") {
      return { ok: false, message: "Access Restricted. On the website, " + label + " can be cleared by the Main Admin only." };
    }
    var result = await adminApi("masters/" + key + "/clear", "POST", {});
    if (result.ok) noteMasterVersion(key, null);
    return result.ok
      ? { ok: true, message: "Old master file and its cached data were cleared successfully." }
      : { ok: false, message: result.message || "Master could not be cleared." };
  }

  function guestAccess() {
    return {
      role: "guest",
      fullName: "Guest User",
      username: "",
      employeeId: "",
      departments: [],
      subAdmins: [],
      permissions: ["view"],
    };
  }

  function emptySnapshot() {
    return {
      materials: [],
      summary: [],
      diaWiseSummary: [],
      diaWiseTotals: {},
      zSummary: [],
      zSummaryMeta: null,
      finishType: [],
      sources: {
        materials: {
          filename: "Fabric Material code-.xlsx",
          sheet: "Mastar file",
          modifiedAt: null,
        },
      },
      updatedAt: null,
    };
  }

  // First window of the real master, for the initial table render.
  // Full search (any query, whole 103,710-row master) is done by
  // web-online.js through /api/materials.
  async function loadMaterialWindow() {
    try {
      var data = await apiJson("/api/materials?q=&limit=50");
      return Array.isArray(data.rows) ? data.rows : [];
    } catch (error) {
      return [];
    }
  }


  // Administration state for the in-app panels (1.0.64): Main Admin
  // gets the real user list (desktop subAdmins shape), everyone
  // signed in gets department files/status; departments come from
  // the managed server list when one was saved. All best-effort:
  // Supabase down = empty panels with honest messages on write.
  var adminStateCache = { at: 0, key: "", value: null };
  async function loadAdminState(meta) {
    var cacheKey = (meta && meta.authenticated ? (meta.access && meta.access.role) || "user" : "guest")
      + "|" + (getToken() || "").slice(-12);
    if (adminStateCache.value && adminStateCache.key === cacheKey
      && Date.now() - adminStateCache.at < 15000) return adminStateCache.value;
    var out = {
      departments: (meta && meta.departments) || [],
      departmentFiles: [], departmentStatuses: {}, subAdmins: null,
    };
    var jobs = [];
    // Department list is company structure (1.0.65): guests do not
    // fetch it; /api/masters/departments is 401 for them anyway.
    var isFree = Boolean(meta && meta.access
      && (meta.access.isFreeUser || meta.access.role === "free_user"));
    if (meta && meta.authenticated && !isFree) jobs.push(fetchServerMaster("departments").then(function (data) {
      if (data && data.payload && Array.isArray(data.payload.rows) && data.payload.rows.length) {
        out.departments = data.payload.rows.map(function (r) { return r.name; }).filter(Boolean);
      }
    }).catch(function () {}));
    if (meta && meta.authenticated && !isFree) {
      jobs.push(persistApi("dept-list", {}).then(function (data) {
        if (data && data.ok) {
          out.departmentFiles = data.files || [];
          out.departmentStatuses = data.departmentStatuses || {};
        }
      }).catch(function () {}));
      if (meta.access && meta.access.role === "main_admin") {
        jobs.push(adminApi("users", "GET").then(function (data) {
          if (data && data.ok && Array.isArray(data.users)) {
            out.subAdmins = data.users.map(function (u) {
              return {
                fullName: u.fullName, employeeId: u.employeeId,
                windowsUsername: u.employeeId, username: u.employeeId,
                mobile: u.mobile || "", telephone: u.telephone || "",
                designation: u.designation || "", department: u.department || "",
                company: u.company || "SFL", role: u.role || "standard_user",
                active: u.active !== false, passwordSet: u.passwordSet === true,
                validUntil: u.validUntil || "", createdAt: u.createdAt || "",
                requestStatus: u.requestStatus || "none",
                filePermissions: null, lastSeenAt: null,
                totalUsageSeconds: 0, loginCount: 0,
              };
            });
          }
        }).catch(function () {}));
      }
    }
    await Promise.all(jobs);
    adminStateCache = { at: Date.now(), key: cacheKey, value: out };
    return out;
  }
  function invalidateAdminState() { adminStateCache = { at: 0, key: "", value: null }; }

  async function getState() {
    var meta = await apiJson("/api/state");
    // Access Management Batch A1 (1.0.65): a guest loads NO private
    // data at all — no Fabric window, no Finish/Code seeds, no Dia,
    // no frozen masters, no departments. The public calculators
    // need none of it. Trust the server's authenticated answer —
    // never upgrade the role in the browser.
    var authenticated = Boolean(meta.authenticated);
    var isFreeUser = Boolean(meta.access
      && (meta.access.isFreeUser || meta.access.role === "free_user"));
    var snapshot = emptySnapshot();
    var codeRequirementPreview = { rows: [], file: "", sheetName: "" };
    // Free user (Batch B2): calculators + Messages only — never ask
    // the server for private masters/seeds/materials (it would 403
    // anyway; not asking keeps the free session clean).
    if (authenticated && !isFreeUser) {
      var materials = meta.moduleAccess && meta.moduleAccess.materials === false
        ? []
        : await loadMaterialWindow();
      snapshot.materials = materials;
      snapshot.sources = (meta.snapshot && meta.snapshot.sources) || snapshot.sources;
      // Code Requirement seed data comes from the
      // authenticated /api/seed/* route (api/_seeds.cjs); a denied
      // module (403) leaves that view empty — the seed is never
      // substituted for a user the server withheld it from.
      if (!meta.moduleAccess || meta.moduleAccess.codeRequirement !== false) {
        try {
          var previewData = await fetchMasterJson("/api/seed/code-requirement-preview.json");
          codeRequirementPreview = {
            rows: Array.isArray(previewData.rows) ? previewData.rows : [],
            file: previewData.file || "Code Requirement.xlsx",
            sheetName: previewData.sheetName || "",
            worksheetRange: previewData.worksheetRange || "",
            columnWidths: previewData.columnWidths || [],
          };
        } catch (error) { /* leave the preview empty */ }
      }
      // Dia Wise stored data: grant-only, server-enforced. Only ask
      // when this user actually holds the grant (or is Main Admin),
      // so a non-granted user never receives stored Dia rows.
      var diaAllowed = (meta.access && meta.access.role === "main_admin")
        || (meta.moduleAccess && meta.moduleAccess.diaWiseSummary === true);
      if (diaAllowed) {
        try {
          var diaMaster = await fetchServerMaster("diaWiseSummary");
          if (diaMaster && diaMaster.payload && Array.isArray(diaMaster.payload.rows) && diaMaster.payload.rows.length) {
            snapshot.zSummary = diaMaster.payload.rows;
            snapshot.zSummaryMeta = diaMaster.payload.meta || {
              filename: diaMaster.master.sourceFilename || "Z Summary",
              uploadedAt: diaMaster.master.updatedAt, rowCount: diaMaster.master.rowCount, hasBoking: true
            };
            snapshot.sources.zSummary = { filename: snapshot.zSummaryMeta.filename, size: 0, modifiedAt: diaMaster.master.updatedAt };
          }
        } catch (error) { /* Dia Wise stays empty, as before */ }
      }
      // Uploaded frozen masters override the bundled seeds (1.0.64).
      // A denied master clears any seed copy instead of keeping it.
      try {
        var serverMasters = await Promise.all([
          fetchServerMaster("summary"),
          fetchServerMaster("codeRequirement"),
          fetchServerMaster("finishType"),
        ]);
        var summaryMaster = serverMasters[0];
        if (summaryMaster && summaryMaster.denied) {
          snapshot.summary = [];
        } else if (summaryMaster && summaryMaster.payload && Array.isArray(summaryMaster.payload.rows)
          && summaryMaster.payload.rows.length) {
          snapshot.summary = summaryMaster.payload.rows;
          snapshot.sources.summary = {
            filename: summaryMaster.master.sourceFilename || "Circular Knitting.xlsx",
            sheet: summaryMaster.payload.sheetName || "Mastar File",
            modifiedAt: summaryMaster.master.updatedAt,
          };
        }
        var codeMaster = serverMasters[1];
        if (codeMaster && codeMaster.denied) {
          codeRequirementPreview = { rows: [], file: "", sheetName: "" };
        } else if (codeMaster && codeMaster.payload && Array.isArray(codeMaster.payload.rows)
          && codeMaster.payload.rows.length) {
          codeRequirementPreview = {
            rows: codeMaster.payload.rows,
            file: codeMaster.master.sourceFilename || "Code Requirement.xlsx",
            sheetName: codeMaster.payload.sheetName || "",
            worksheetRange: codeMaster.payload.worksheetRange || "",
            columnWidths: codeMaster.payload.columnWidths || [],
          };
        }
        var finishMaster = serverMasters[2];
        if (finishMaster && finishMaster.denied) {
          snapshot.finishType = [];
        } else if (finishMaster && finishMaster.payload && Array.isArray(finishMaster.payload.rows)
          && finishMaster.payload.rows.length) {
          snapshot.finishType = finishMaster.payload.rows;
          snapshot.sources.finishType = {
            filename: finishMaster.master.sourceFilename || "Finish Type Short Name.xlsx",
            sheet: finishMaster.payload.sheetName || "",
            modifiedAt: finishMaster.master.updatedAt,
          };
        }
      } catch (error) { /* seeds stay for allowed modules */ }
    }
    var adminState = await loadAdminState(meta);
    // mustChangePassword (1.0.72): identity only, authenticated stays
    // false so guest lockdown holds; server already stripped access
    // to calculators-only with no departments/file permissions.
    var mustChange = Boolean(meta.mustChangePassword);
    var accessOut = (authenticated || mustChange) && meta.access ? meta.access : guestAccess();
    if (adminState.subAdmins) accessOut = Object.assign({}, accessOut, { subAdmins: adminState.subAdmins });
    return {
      config: meta.config || {},
      snapshot: snapshot,
      appVersion: meta.appVersion || "1.0.1",
      access: accessOut,
      moduleAccess: (authenticated || mustChange) ? (meta.moduleAccess || {}) : {},
      lockedModules: (authenticated || mustChange) ? (meta.lockedModules || []) : [],
      validity: (authenticated || mustChange) ? (meta.validity || null) : null,
      departments: authenticated ? adminState.departments : [],
      departmentStatuses: authenticated ? adminState.departmentStatuses : {},
      departmentFiles: authenticated ? adminState.departmentFiles : [],
      usageAnalytics: [],
      authenticated: authenticated,
      mustChangePassword: mustChange,
      profileImageDataUrl: profileImageFor(noteIdentity(meta.access, authenticated)),
      profileImageUpdatedAt: profileImageUpdatedAtFor(currentUsername),
      codeRequirementPreview: codeRequirementPreview,
    };
  }

  async function getAccessState() {
    var meta = await apiJson("/api/state");
    var authenticated = Boolean(meta.authenticated);
    var mustChange = Boolean(meta.mustChangePassword);
    var adminState = await loadAdminState(meta);
    var accessOut = (authenticated || mustChange) && meta.access ? meta.access : guestAccess();
    if (adminState.subAdmins) accessOut = Object.assign({}, accessOut, { subAdmins: adminState.subAdmins });
    return {
      access: accessOut,
      moduleAccess: (authenticated || mustChange) ? (meta.moduleAccess || {}) : {},
      lockedModules: (authenticated || mustChange) ? (meta.lockedModules || []) : [],
      validity: (authenticated || mustChange) ? (meta.validity || null) : null,
      departments: authenticated ? adminState.departments : [],
      departmentStatuses: authenticated ? adminState.departmentStatuses : {},
      departmentFiles: authenticated ? adminState.departmentFiles : [],
      usageAnalytics: [],
      authenticated: authenticated,
      mustChangePassword: mustChange,
      profileImageDataUrl: profileImageFor(noteIdentity(meta.access, authenticated)),
      profileImageUpdatedAt: profileImageUpdatedAtFor(currentUsername),
    };
  }

  // Mirrors desktop erp:update -> { ok, changed, message, snapshot }.
  async function update() {
    var state = await getState();
    return {
      ok: true,
      changed: true,
      message: "Online data refreshed from the Fabric Material master (first 50 rows shown — use search for the rest).",
      snapshot: state.snapshot,
    };
  }

  function csvCell(value) {
    var text = value === null || value === undefined ? "" : String(value);
    return /[",\n\r]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text;
  }

  // Client-side CSV + Excel download (1.0.64): mirrors desktop
  // erp:export — same columns, Dia Wise Summary report header +
  // totals lines, same default filename (browser adds its own
  // dedup), 50,000-row Fabric cap. Excel goes through SheetJS +
  // xlsx-style.js like every other web workbook.
  async function exportRows(payload) {
    var rows = (payload && payload.rows) || [];
    var format = (payload && payload.format) || "csv";
    if (rows.length > 50000) {
      return {
        ok: false,
        limitExceeded: true,
        message: "Fabric Material Code exports are limited to 50,000 records at a time. Please make the search or filter more specific.",
      };
    }
    var columns = rows.length ? Object.keys(rows[0]) : [];
    var name = String((payload && payload.defaultName) || "Zbom-Download").replace(/[<>:"/\\|?*\x00-\x1f]/g, "-");
    if (format === "csv" && payload && payload.tableType === "diaWiseSummary") {
      var diaTotalLines = (Array.isArray(payload.diaTotals) ? payload.diaTotals : []).reduce(function (acc, item, index) {
        if (index % 6 === 0) acc.push([]);
        acc[acc.length - 1].push(item.label + ": " + Math.round((Number(item.value) || 0) / 1000) + " Ton");
        return acc;
      }, []);
      var reportLines = [["DIA WISE SUMMARY"],
        ["Generated: " + new Date().toLocaleString("en-GB")],
        ["Knitting Balance Qty: " + Math.round((Number(payload.knittingBalance) || 0) / 1000) + " Ton"],
        []].concat(diaTotalLines).concat([[], columns],
        rows.map(function (row) {
          return columns.map(function (column) { return row[column] == null ? "" : row[column]; });
        }));
      var diaCsvName = name + ".csv";
      var diaBlob = new Blob(["\ufeff" + reportLines.map(function (line) {
        return line.map(csvCell).join(",");
      }).join("\r\n")], { type: "text/csv;charset=utf-8" });
      triggerDownload(diaBlob, diaCsvName);
      return { ok: true, path: diaCsvName };
    }
    if (format === "csv") {
      var lines = [columns.map(csvCell).join(",")];
      rows.forEach(function (row) {
        lines.push(columns.map(function (column) { return csvCell(row[column]); }).join(","));
      });
      var filename = name + ".csv";
      var blob = new Blob(["\ufeff" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" });
      triggerDownload(blob, filename);
      return { ok: true, path: filename };
    }
    var XLSXLib = requireSheetJS();
    var sheet;
    var sheetName = "Search Results";
    if (payload && payload.tableType === "diaWiseSummary") {
      sheetName = "Dia Wise Summary";
      var totalLines = (Array.isArray(payload.diaTotals) ? payload.diaTotals : []).reduce(function (acc, item, index) {
        if (index % 6 === 0) acc.push([]);
        acc[acc.length - 1].push(item.label + ": " + Math.round((Number(item.value) || 0) / 1000) + " Ton");
        return acc;
      }, []);
      var report = [["DIA WISE SUMMARY"],
        ["Generated: " + new Date().toLocaleString("en-GB")],
        ["Knitting Balance Qty: " + Math.round((Number(payload.knittingBalance) || 0) / 1000) + " Ton"],
        []].concat(totalLines).concat([[], columns],
        rows.map(function (row) {
          return columns.map(function (column) { return row[column] == null ? "" : row[column]; });
        }));
      sheet = XLSXLib.utils.aoa_to_sheet(report);
      var detailHeaderRow = 5 + totalLines.length;
      var endColumn = Math.max(0, columns.length - 1);
      sheet["!merges"] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: Math.min(endColumn, 5) } }];
      sheet["!cols"] = columns.map(function (column) {
        return { wch: Math.min(28, Math.max(11, String(column).length + 3)) };
      });
      sheet["!pageSetup"] = { orientation: "landscape", fitToWidth: 1, fitToHeight: 0, paperSize: 9 };
      sheet["!autofilter"] = {
        ref: "A" + (detailHeaderRow + 1) + ":" + XLSXLib.utils.encode_col(endColumn) + report.length,
      };
    } else {
      sheet = XLSXLib.utils.json_to_sheet(rows);
    }
    var workbook = XLSXLib.utils.book_new();
    XLSXLib.utils.book_append_sheet(workbook, sheet, sheetName);
    var xlsxName = name + ".xlsx";
    await downloadXlsxWorkbook(workbook, xlsxName);
    return { ok: true, path: xlsxName };
  }

  // ------------------------------------------------------------------
  // Free upload modules — ZKNG / LSMW BOM / Routing / Characteristics
  // ------------------------------------------------------------------
  // Client-side only: no login, no server, no database. The four
  // generators are ported from the desktop handlers in
  // desktop-client/main.cjs (same matching rules, same output shapes).
  // The masters are bundled as JSON under /api/seed/ (built by
  // scripts/build-master-index.cjs from the seed workbooks — the raw
  // master .xlsx files are never published). The user's file is read
  // with a file picker and never leaves their computer. The ready file
  // lives only in memory; a page reload loses it (see ONLINE_PLAN.md).

  // Master upload staging (1.0.98): Upload first opens the file
  // chooser; the chosen file is read/validated and held here, and the
  // renderer then shows the Save bar (file name + preview). Nothing is
  // applied until Save (applyStaged). Cancel drops the staged file.
  var stagedMasterUploads = {};
  async function masterFileForUpload(key, accept, options, pickedFile) {
    // One-workbook upload calls every uploader with a single options
    // object ({file, stageOnly, viaMasterFileUpload}); normalize it.
    if (pickedFile && typeof pickedFile === "object" && !pickedFile.arrayBuffer
        && (pickedFile.file || pickedFile.stageOnly || pickedFile.applyStaged || pickedFile.cancelStaged)) {
      options = pickedFile;
      pickedFile = pickedFile.file || null;
    }
    if (options && options.cancelStaged) {
      delete stagedMasterUploads[key];
      return { result: { ok: true, canceled: true, stagedCanceled: true } };
    }
    if (options && options.applyStaged) {
      var staged = stagedMasterUploads[key];
      delete stagedMasterUploads[key];
      if (!staged) return { result: { ok: false, message: "No selected file to save. Please choose the file again." } };
      return { file: staged, stageOnly: false };
    }
    if (options && options.viaMasterFileUpload) viaMasterFileUploadFlag = true;
    else if (options && options.viaMasterFileUpload === false) viaMasterFileUploadFlag = false;
    var file = pickedFile || (options && options.file) || await pickFile(accept);
    if (!file) return { result: { ok: false, canceled: true } };
    return { file: file, stageOnly: !!(options && options.stageOnly) };
  }
  function stagedMasterResult(key, file, preview) {
    stagedMasterUploads[key] = file;
    return { ok: true, staged: true, fileName: file.name, preview: preview || "", message: "File selected: " + file.name };
  }
  function masterFilePreview(file, detail) {
    var kb = Math.max(1, Math.round((file.size || 0) / 1024)).toLocaleString() + " KB";
    return detail ? kb + ", " + detail : kb;
  }

  function requireSheetJS() {
    if (typeof XLSX === "undefined") {
      throw new Error("Spreadsheet engine could not be loaded. Please reload the page and try again.");
    }
    return XLSX;
  }

  function todayDateStr() {
    var now = new Date();
    var day = String(now.getDate()).padStart(2, "0");
    var month = String(now.getMonth() + 1).padStart(2, "0");
    return day + "." + month + "." + now.getFullYear();
  }

  function excelSerialToday() {
    var now = new Date();
    return (Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) - Date.UTC(1899, 11, 30)) / 86400000;
  }

  // Ported verbatim from desktop-client/main.cjs.
  function formatDDMMYYYY(value) {
    if (!value) return "";
    if (value instanceof Date) return String(value.getDate()).padStart(2, "0") + "." + String(value.getMonth() + 1).padStart(2, "0") + "." + value.getFullYear();
    var text = String(value).trim();
    if (!text) return "";
    var isoMatch = /^(\d{4})-(\d{2})-(\d{2})/.exec(text);
    if (isoMatch) return isoMatch[3] + "." + isoMatch[2] + "." + isoMatch[1];
    var slashMatch = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(text);
    if (slashMatch) return String(slashMatch[1]).padStart(2, "0") + "." + String(slashMatch[2]).padStart(2, "0") + "." + slashMatch[3];
    return text;
  }

  // Ported verbatim from desktop-client/main.cjs.
  function normalizedMaterialHeader(value) {
    return String(value || "")
      .trim()
      .replace(/\s+/g, " ")
      .replace(/[\u200b-\u200f\u202a-\u202e\ufeff]/g, "")
      .toUpperCase()
      .replace(/[^A-Z0-9 ]/g, "");
  }

  // Ported verbatim from desktop-client/main.cjs.
  function sourceMaterialValue(row, headings) {
    if (!row) return "";
    var lookup = row._lookup;
    if (!lookup) {
      lookup = {};
      Object.keys(row).forEach(function (k) { lookup[normalizedMaterialHeader(k)] = row[k]; });
      Object.defineProperty(row, "_lookup", { value: lookup, enumerable: false });
    }
    var result = "";
    var found = false;
    (headings || []).some(function (heading) {
      var value = lookup[normalizedMaterialHeader(heading)];
      if (value !== undefined && value !== null && String(value).trim() !== "") {
        result = value;
        found = true;
        return true;
      }
      return false;
    });
    if (!found && headings && headings.length) {
      var first = lookup[normalizedMaterialHeader(headings[0])];
      if (first !== undefined && first !== null) return first;
    }
    return result;
  }

  var mastersCache = {};

  // Seed masters are authenticated-only since 1.0.65 (/api/seed/*,
  // api/_seeds.cjs): always send the session token; a guest gets
  // 401 and this throws, leaving the private view empty.
  function fetchMasterJson(urlPath) {
    if (mastersCache[urlPath]) return Promise.resolve(mastersCache[urlPath]);
    return fetch(urlPath, { headers: authHeaders() }).then(function (res) {
      if (!res.ok) throw new Error("Master data could not be loaded (" + res.status + "). Please reload the page and try again.");
      return res.json();
    }).then(function (data) {
      mastersCache[urlPath] = data;
      return data;
    });
  }

  // Hidden file picker. Resolves null when the user dismisses it.
  function pickFile(accept) {
    return new Promise(function (resolve) {
      var input = document.createElement("input");
      input.type = "file";
      input.accept = accept || ".xlsx,.xls,.csv";
      input.style.cssText = "position:fixed;left:-9999px;top:0;opacity:0;";
      var done = false;
      function finish(file) {
        if (done) return;
        done = true;
        window.removeEventListener("focus", onFocus);
        try { input.remove(); } catch (error) {}
        resolve(file || null);
      }
      function onFocus() {
        // Some browsers do not fire "cancel": if the picker closed with
        // no file chosen, treat the regained focus as a dismissal.
        window.setTimeout(function () {
          if (!done && !(input.files && input.files.length)) finish(null);
        }, 400);
      }
      input.addEventListener("change", function () {
        finish(input.files && input.files[0] ? input.files[0] : null);
      });
      input.addEventListener("cancel", function () { finish(null); });
      document.body.appendChild(input);
      window.addEventListener("focus", onFocus);
      input.click();
    });
  }

  // Reads the first sheet of an .xlsx/.xls/.csv file into the same row
  // objects the desktop readWorkbook() produces (string values,
  // dateNF "dd.mm.yyyy", empty cells as "").
  function readInputWorkbook(file) {
    var XLSXLib = requireSheetJS();
    function sheetRows(wb) {
      if (!wb || !wb.SheetNames || !wb.SheetNames.length) return [];
      var ws = wb.Sheets[wb.SheetNames[0]];
      if (!ws) return [];
      return XLSXLib.utils.sheet_to_json(ws, { defval: "", raw: false, dateNF: "dd.mm.yyyy" });
    }
    if (/\.csv$/i.test(file.name || "")) {
      return file.text().then(function (text) {
        return sheetRows(XLSXLib.read(text, { type: "string", cellDates: true }));
      });
    }
    return file.arrayBuffer().then(function (buf) {
      return sheetRows(XLSXLib.read(buf, { type: "array", cellDates: true }));
    });
  }

  function triggerDownload(blob, filename) {
    var url = URL.createObjectURL(blob);
    var link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(function () { URL.revokeObjectURL(url); }, 5000);
    return filename;
  }

  async function downloadXlsxWorkbook(wb, filename) {
    var XLSXLib = requireSheetJS();
    var bytes = XLSXLib.write(wb, { bookType: "xlsx", type: "array" });
    var blob = new Blob([bytes], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
    if (typeof window !== "undefined" && window.ZBOM_XLSX_STYLE) {
      blob = await window.ZBOM_XLSX_STYLE.styleXlsxBlob(blob);
    }
    return triggerDownload(blob, filename);
  }

  function downloadTextFile(text, filename) {
    return triggerDownload(new Blob([text], { type: "text/plain;charset=utf-8" }), filename);
  }

  // The material-code headings the desktop generators look for (the
  // fallback rule — a row counts if ANY of its cells is non-empty).
  var MATERIAL_CODE_HEADINGS = ["Material Number", "MATERIAL NUMBER", "Material Code", "MATERIAL CODE", "MATNR", "GREY MATERIAL", "Grey Material", "Fabric Code", "FABRIC CODE", "CODE", "Code", "ITEM CODE", "Item Code", "MATERIAL"];

  function sourceRowsWithMaterial(materialRows) {
    var sourceRows = materialRows.filter(function (row) {
      return String(sourceMaterialValue(row, MATERIAL_CODE_HEADINGS)).trim();
    });
    if (!sourceRows.length) {
      sourceRows = materialRows.filter(function (row) {
        return Object.values(row || {}).some(function (v) { return v !== "" && v !== null && v !== undefined; });
      });
    }
    return sourceRows;
  }

  // ---- ZKNG --------------------------------------------------------
  // Port of generateZkngReadyWorkbook() in desktop-client/main.cjs.
  // The template (Formet sheet, rows 1-4) comes from
  // /api/seed/zkng-template.json: rows 1-3 are the headers,
  // row 4 is the template row whose fixed columns (G..FF) are copied
  // into every output row, then A-F / AI / BM / CN / CP / CR / DS are
  // overwritten from the source row. One output row per source row.
  // Rules (exactly as the desktop): B is always "ZKNG"; C is the
  // DESCRIPTION; D is the base unit (or ST for groups 160013-160020,
  // else KG); E is the group; F is the net weight or "0"; AI is KP10
  // (groups 160001-160012) or CC11 (160013-160020); BM is the standard
  // price (10 for ST, 315 for SD descriptions, 375 for YD, else blank).
  function generateZkngWorkbook(template, materialRows) {
    var XLSXLib = requireSheetJS();
    var sourceRows = sourceRowsWithMaterial(materialRows);
    if (!sourceRows.length) throw new Error("No data rows found in the selected Material Code file.");
    var ws = {};
    var templateRow4 = {};
    Object.keys(template.cells || {}).forEach(function (ref) {
      var cell = template.cells[ref];
      var rebuilt = {};
      if (cell.t !== undefined) rebuilt.t = cell.t;
      if (cell.f !== undefined) rebuilt.f = cell.f;
      if (cell.v !== undefined) rebuilt.v = cell.t === "d" ? new Date(cell.v) : cell.v;
      if (cell.z !== undefined) rebuilt.z = cell.z;
      var rowMatch = /^([A-Z]{1,3})([0-9]+)$/.exec(ref);
      var rowNum = rowMatch ? Number(rowMatch[2]) : 0;
      if (rowNum >= 1 && rowNum <= 3) ws[ref] = rebuilt;
      if (rowNum === 4) templateRow4[rowMatch[1]] = rebuilt;
    });
    var today = todayDateStr();
    var excelDate = excelSerialToday();
    sourceRows.forEach(function (sourceRow, rowOffset) {
      var r = 4 + rowOffset;
      Object.keys(templateRow4).forEach(function (colLetter) {
        ws[colLetter + r] = Object.assign({}, templateRow4[colLetter]);
      });
      var materialNumberRaw = sourceMaterialValue(sourceRow, ["Material Number", "MATERIAL NUMBER", "Material Code", "MATERIAL CODE", "MATNR", "GREY MATERIAL", "Grey Material", "Fabric Code", "FABRIC CODE"]);
      var description = sourceMaterialValue(sourceRow, ["DESCRIPTION", "Material Description", "MAKTX"]);
      var groupRaw = sourceMaterialValue(sourceRow, ["GROUP", "GRUIP", "Material Group", "MATKL"]);
      // Read but intentionally unused, like the desktop: B is always "ZKNG".
      sourceMaterialValue(sourceRow, ["MATERIAL TYPE", "Material Type", "MTART"]);
      var baseUnitRaw = sourceMaterialValue(sourceRow, ["BASE UNIT OF MEASURE", "Base Unit of Measure", "MEINS", "UOM", "UNIT"]);
      var netWeightRaw = sourceMaterialValue(sourceRow, ["NET WEIGHT", "Net Weight", "NTGEW", "WEIGHT", "Weight"]);
      var materialNumberText = String(materialNumberRaw).trim();
      var materialNumber = /^\d+$/.test(materialNumberText) && Number.isSafeInteger(Number(materialNumberText)) ? Number(materialNumberText) : materialNumberText;
      var groupText = String(groupRaw).trim();
      var group = /^\d+$/.test(groupText) ? Number(groupText) : groupText;
      var groupNumber = Number(groupText);
      var materialType = "ZKNG";
      var baseUnit = String(baseUnitRaw || "").trim() || (groupNumber >= 160013 && groupNumber <= 160020 ? "ST" : "KG");
      var netWeightStr = String(netWeightRaw || "").trim() || "0";
      var productionStorage = groupNumber >= 160001 && groupNumber <= 160012 ? "KP10" : groupNumber >= 160013 && groupNumber <= 160020 ? "CC11" : "KP10";
      var descriptionText = String(description || "");
      var standardPrice = baseUnit === "ST" ? 10 : /^SD/i.test(descriptionText) ? 315 : /^YD/i.test(descriptionText) ? 375 : "";
      ws["A" + r] = { t: typeof materialNumber === "number" ? "n" : "s", v: materialNumber };
      ws["B" + r] = { t: "s", v: materialType };
      ws["C" + r] = { t: "s", v: descriptionText };
      ws["D" + r] = { t: "s", v: baseUnit };
      ws["E" + r] = { t: typeof group === "number" ? "n" : "s", v: group };
      ws["F" + r] = { t: "s", v: netWeightStr };
      ws["AI" + r] = { t: "s", v: productionStorage };
      ws["BM" + r] = { t: "n", v: standardPrice };
      ws["CN" + r] = { t: "n", v: excelDate, z: "dd.mm.yyyy" };
      ws["CP" + r] = { t: "n", v: excelDate, z: "dd.mm.yyyy" };
      ws["CR" + r] = { t: "n", v: excelDate, z: "dd.mm.yyyy" };
      ws["DS" + r] = { t: "n", v: excelDate, z: "dd.mm.yyyy" };
    });
    var maxRow = 3 + sourceRows.length;
    ws["!ref"] = XLSXLib.utils.encode_range({ s: { c: 0, r: 0 }, e: { c: 161, r: maxRow - 1 } });
    ws["!pageSetup"] = { orientation: "landscape", paperSize: 9, fitToWidth: 1, fitToHeight: 0 };
    var wb = XLSXLib.utils.book_new();
    XLSXLib.utils.book_append_sheet(wb, ws, template.sheetName || "Formet");
    return { wb: wb, rowCount: sourceRows.length, sheetName: template.sheetName || "Formet", range: "A1:FF" + maxRow, date: today };
  }

  // ---- Routing -----------------------------------------------------
  // Port of erp:import-routing-material in desktop-client/main.cjs.
  // The lookup (materialType+group+fabricType -> unit / work centre /
  // control key / operation description / base quantity) comes from
  // /api/seed/routing-lookup.json, built with the exact desktop
  // rules ("coming soon" and duplicate keys skipped).
  var routingLookupMap = null;

  function getRoutingLookup(lookupData) {
    if (routingLookupMap) return routingLookupMap;
    routingLookupMap = new Map();
    Object.keys(lookupData.entries || {}).forEach(function (key) {
      routingLookupMap.set(key, lookupData.entries[key]);
    });
    return routingLookupMap;
  }

  function matchRoutingRows(lookup, sourceRows) {
    var routingRows = [];
    var unmatchedKeys = [];
    sourceRows.forEach(function (row) {
      var materialNumberText = String(sourceMaterialValue(row, ["MATERIAL NUMBER", "MATERIAL CODE", "Material Number", "Material Code", "MATNR", "GREY MATERIAL", "Grey Material", "Fabric Code", "FABRIC CODE"])).trim();
      if (!materialNumberText) return;
      var materialType = String(sourceMaterialValue(row, ["MATERIAL TYPE", "Material Type"])).trim();
      var group = String(sourceMaterialValue(row, ["GROUP", "MATERIAL GROUP", "Material Group", "MATKL"])).trim();
      var fabricType = String(sourceMaterialValue(row, ["FABRIC TYPE", "Fabric Type"])).trim();
      var link = (materialType + group + fabricType).replace(/\s+/g, "").toLowerCase();
      var matched = lookup.get(link);
      if (!matched) {
        unmatchedKeys.push({ materialNumber: materialNumberText, key: link || "Blank link" });
        return;
      }
      var materialNumber = /^\d+$/.test(materialNumberText) && Number.isSafeInteger(Number(materialNumberText)) ? Number(materialNumberText) : materialNumberText;
      var baseQuantity = /^[-+]?\d+(?:\.\d+)?$/.test(matched.baseQuantity) ? Number(matched.baseQuantity) : matched.baseQuantity;
      routingRows.push([
        materialNumber, 8110, "", matched.unit, "01.01.2017",
        "x" + String(routingRows.length + 1).padStart(7, "0"),
        matched.workCentre, matched.controlKey, matched.operationDescription,
        baseQuantity, "", "      ", 24, "H",
      ]);
    });
    var importedRows = sourceRows.filter(function (row) {
      return String(sourceMaterialValue(row, ["MATERIAL NUMBER", "MATERIAL CODE", "Material Number", "Material Code", "MATNR", "GREY MATERIAL", "Grey Material", "Fabric Code", "FABRIC CODE"])).trim();
    }).length;
    return { routingRows: routingRows, unmatchedKeys: unmatchedKeys, importedRows: importedRows };
  }

  function buildRoutingWorkbook(routingRows) {
    var XLSXLib = requireSheetJS();
    var headers = ["Material Number", "Plant", "Material Description", "Material Base Unit of Measure", "Valid from", "Operation Number", "Work Centre", "Control Key", "Oeration Description", "Base Quantity", "Time 1", "UoM of Time1", "Time 2", "UoM of Time2"];
    var sheet = XLSXLib.utils.aoa_to_sheet([headers].concat(routingRows));
    sheet["!cols"] = [10.21, 5.21, 8.93, 6.5, 9.93, 10.36, 11.79, 7.79, 13.93, 6.5, 3.93, 3.64, 6.5, 6.93].map(function (wch) { return { wch: wch }; });
    sheet["!autofilter"] = { ref: "A1:N1" };
    var workbook = XLSXLib.utils.book_new();
    XLSXLib.utils.book_append_sheet(workbook, sheet, "ROUTING Upload Format");
    return workbook;
  }


  // ---- Characteristics / LSMW master-driven generation (preview) --
  // Characteristics: master header row, Plant and sheet name drive
  // generation. LSMW: master fixed values (Plant, BOM Usage, BOM
  // status, Valid-From Date, Unit, Item category, Scrap Percent,
  // BOM Item Text) drive generation. Base quantity is NOT read from
  // the LSMW master: confirmed rule 2026-12-29 — SOLID DYED 99.15
  // (groups 160005/160011 = 99), YARN DYED 94, flat 160013-160019 = 1000.
  var CHARACTERISTICS_DEFAULT_HEADERS = [
    "Material Number", "Plant", "Material Description", "Fabric Type",
    "Fabrication", "Design / Jacquard Design", "Fabric Composition",
    "GSM", "Finish Type", "Yarn Count & Process-1", "Fibre Type",
    "Special Treatment", "Color Code / Color", "Color Combo", "Repeat Size",
  ];
  function masterNumericOrText(value, fallback) {
    var text = String(value == null ? "" : value).trim();
    if (!text) return fallback;
    return /^-?\d+(?:\.\d+)?$/.test(text) ? Number(text) : text;
  }
  function characteristicsConfigFromGrid(grid, sheetName) {
    var config = {
      headers: CHARACTERISTICS_DEFAULT_HEADERS.slice(),
      plant: 8110,
      sheetName: "Characteristics Upload Format",
    };
    if (!Array.isArray(grid)) return config;
    var headerIdx = -1;
    for (var i = 0; i < grid.length; i += 1) {
      var cells = (grid[i] || []).map(function (v) { return String(v == null ? "" : v).trim().toLowerCase(); });
      if (cells.indexOf("material number") >= 0 && cells.indexOf("plant") >= 0) { headerIdx = i; break; }
    }
    if (headerIdx < 0) return config;
    var headers = (grid[headerIdx] || []).map(function (v) { return String(v == null ? "" : v).trim(); });
    while (headers.length && !headers[headers.length - 1]) headers.pop();
    if (headers.length >= 2 && headers.every(Boolean)) config.headers = headers;
    var plantIdx = config.headers.map(function (h) { return h.toLowerCase(); }).indexOf("plant");
    for (var r = headerIdx + 1; r < grid.length; r += 1) {
      var value = plantIdx >= 0 ? String((grid[r] || [])[plantIdx] == null ? "" : grid[r][plantIdx]).trim() : "";
      if (value) { config.plant = masterNumericOrText(value, 8110); break; }
    }
    var name = String(sheetName || "").trim();
    if (name && name.length <= 31) config.sheetName = name;
    return config;
  }
  function lsmwConfigFromGrid(grid) {
    var config = {
      headerPlant: 8110, itemPlant: 8110, bomUsage: 1, bomStatus: 1,
      validFromDate: "01.01.2017", unit: "KG", itemCategory: "L",
      scrapPercent: "", itemText: "",
    };
    if (!Array.isArray(grid)) return config;
    var plants = [];
    grid.forEach(function (row) {
      var label = String((row || [])[0] == null ? "" : row[0]).trim().toLowerCase();
      var value = (row || [])[1];
      if (label === "plant") plants.push(value);
      else if (label === "bom usage") config.bomUsage = masterNumericOrText(value, config.bomUsage);
      else if (label === "bom status") config.bomStatus = masterNumericOrText(value, config.bomStatus);
      else if (label === "valid-from date") config.validFromDate = String(value == null ? "" : value).trim() || config.validFromDate;
      else if (label === "unit") config.unit = String(value == null ? "" : value).trim() || config.unit;
      else if (label === "item category") config.itemCategory = String(value == null ? "" : value).trim() || config.itemCategory;
      else if (label === "scrap percent") config.scrapPercent = masterNumericOrText(value, "");
      else if (label === "bom item text (line 1)") config.itemText = String(value == null ? "" : value).trim();
      // "Base quantity" master rows deliberately ignored (confirmed rule).
    });
    if (plants.length) config.headerPlant = masterNumericOrText(plants[0], 8110);
    config.itemPlant = plants.length > 1 ? masterNumericOrText(plants[1], config.headerPlant) : config.headerPlant;
    return config;
  }
  function lsmwBaseQuantity(fabricType, materialGroup) {
    var fabType = String(fabricType || "").trim().toUpperCase();
    var group = Number(materialGroup);
    if (group >= 160013 && group <= 160019) return 1000;
    if (fabType === "YARN DYED") return 94;
    if (group === 160005 || group === 160011) return 99;
    return 99.15;
  }
  function characteristicsCellValue(header, row, config) {
    var key = String(header || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
    function text(aliases) { return String(sourceMaterialValue(row, aliases)).trim(); }
    switch (key) {
      case "MATERIALNUMBER": {
        var t = text(["Material Number", "MATERIAL NUMBER", "Material Code", "MATERIAL CODE", "MATNR", "GREY MATERIAL", "Grey Material", "Fabric Code", "FABRIC CODE"]);
        return /^\d+$/.test(t) && Number.isSafeInteger(Number(t)) ? Number(t) : t;
      }
      case "PLANT": return config.plant;
      case "MATERIALDESCRIPTION": return text(["DESCRIPTION", "Material Description", "MAKTX"]);
      case "FABRICTYPE": return text(["FABRIC TYPE", "Fabric Type"]);
      case "FABRICATION": return text(["FABRICATION", "Fabrication"]);
      case "DESIGNJACQUARDDESIGN": return text(["DESIGN/JACQUARD DESIGN", "DESIGN", "JACQUARD DESIGN"]);
      case "FABRICCOMPOSITION": return text(["FABRIC COMPOSITION", "Fabric Composition", "COMPOSITION"]);
      case "GSM": {
        var raw = sourceMaterialValue(row, ["GSM", "Gsm"]);
        return /^\d+(?:\.\d+)?$/.test(raw) ? Number(raw) : raw;
      }
      case "FINISHTYPE": return text(["FINISH TYPE", "Finish Type"]);
      case "YARNCOUNTPROCESS1": return text(["YARN COUNT & PROCESS-1", "YARN COUNT&PROCESS", "Yarn Count & Process-1"]);
      case "FIBRETYPE": return text(["FIBRE TYPE", "Fibre Type"]);
      case "SPECIALTREATMENT": return text(["SPECIAL TREATMENT", "Special Treatment"]);
      case "COLORCODECOLOR": return text(["COLOR/COLOR CODE", "COLOR CODE / COLOR", "COLOR CODE", "COLOR"]);
      case "COLORCOMBO": return text(["COLOR COMBO", "Color Combo"]);
      case "REPEATSIZE": return text(["REPEAT SIZE", "REPET SIZE", "Repeat Size"]);
      default: return text([header]);
    }
  }

  // ---- LSMW BOM ----------------------------------------------------
  // Port of the inline generation in erp:import-lsmw-bom-material in
  // desktop-client/main.cjs. Fixed values come from the LSMW master
  // (lsmwConfigFromGrid); base quantity uses the confirmed rule.
  // Produces four files — Header_BOM.xlsx/.txt and Item_BOM.xlsx/.txt.
  function buildLsmwBomFiles(matRows, dateStr, masterConfig) {
    var lsmwConfig = masterConfig || lsmwConfigFromGrid(null);
    var XLSXLib = requireSheetJS();
    var codeAliases = ["MATERIAL CODE", "Material Code", "Material Number", "MATERIAL NUMBER", "Material", "MATNR", "GREY MATERIAL", "Grey Material", "Fabric Code", "FABRIC CODE", "CODE", "Code", "ITEM CODE", "Item Code", "MATERIAL"];
    var yarnAliases = ["YARN CODE", "Yarn Code", "BOM component", "BOM Component", "Yarn", "YARN", "YARN COUNT", "Yarn Count", "COMPONENT", "Component"];
    var qtyAliases = ["YARN %", "Yarn %", "Quantity", "QUANTITY", "QTY", "Qty", "PERCENT", "Percent", "%"];
    function getRowMaterialCode(r) {
      var found = String(sourceMaterialValue(r, codeAliases)).trim();
      if (found) return found;
      var values = Object.values(r || {});
      for (var i = 0; i < values.length; i++) {
        var text = String(values[i] || "").trim();
        if (text && text.toLowerCase() !== "null" && text.toLowerCase() !== "undefined") return text;
      }
      return "";
    }
    var uniqueHeaderMap = new Map();
    matRows.forEach(function (r) {
      var code = getRowMaterialCode(r);
      if (!code) return;
      if (!uniqueHeaderMap.has(code)) {
        var fabType = String(sourceMaterialValue(r, ["FABRIC TYPE", "Fabric Type"])).trim().toUpperCase();
        var materialGroup = Number(String(sourceMaterialValue(r, ["MATERIAL GROUP", "GROUP", "Material Group", "MATKL"])).trim());
        uniqueHeaderMap.set(code, {
          "Material Number": isNaN(Number(code)) ? code : Number(code),
          Plant: lsmwConfig.headerPlant, "BOM Usage": lsmwConfig.bomUsage, "BOM status": lsmwConfig.bomStatus,
          "Base quantity": lsmwBaseQuantity(fabType, materialGroup), "Valid-From Date": lsmwConfig.validFromDate,
        });
      }
    });
    var headerRows = Array.from(uniqueHeaderMap.values());
    var itemRows = matRows.map(function (r) {
      var code = getRowMaterialCode(r);
      var yarnCode = String(sourceMaterialValue(r, yarnAliases)).trim();
      var quantityText = String(sourceMaterialValue(r, qtyAliases)).trim();
      var parsedQuantity = Number(quantityText.replace(/,/g, ""));
      var quantity = quantityText === "" ? "" : Number.isFinite(parsedQuantity) ? parsedQuantity : quantityText;
      if (!code) return null;
      return {
        "Material Number": code, Plant: lsmwConfig.itemPlant,
        " BOM component": yarnCode,
        "BOM Item Text (Line 1)": lsmwConfig.itemText,
        " Quantity": quantity,
        " Unit": lsmwConfig.unit,
        " Item category": lsmwConfig.itemCategory,
        " Scrap Percent": lsmwConfig.scrapPercent,
      };
    }).filter(Boolean);
    var headHeaders = ["Material Number", "Plant", "BOM Usage", "BOM status", "Base quantity", "Valid-From Date", "", "", ""];
    var headMatrix = [headHeaders].concat(headerRows.map(function (r) {
      return [r["Material Number"], r.Plant, r["BOM Usage"], r["BOM status"], r["Base quantity"], r["Valid-From Date"], "", "", ""];
    }));
    var headSheet = XLSXLib.utils.aoa_to_sheet(headMatrix);
    headSheet["!cols"] = [{ wch: 14 }, { wch: 9 }, { wch: 11 }, { wch: 11 }, { wch: 14 }, { wch: 15 }, { wch: 9 }, { wch: 9 }, { wch: 9 }];
    headSheet["!autofilter"] = { ref: "A1:F" + (headerRows.length + 1) };
    for (var row = 2; row <= headerRows.length + 1; row += 1) headSheet["E" + row].z = "0.000";
    var headWb = XLSXLib.utils.book_new();
    XLSXLib.utils.book_append_sheet(headWb, headSheet, "Sheet1");
    var headTxtLines = [headHeaders.slice(0, 6).join("\t") + "\t\t\t"];
    headerRows.forEach(function (r) {
      var bq = Number(r["Base quantity"]).toFixed(3);
      headTxtLines.push([r["Material Number"], r.Plant, r["BOM Usage"], r["BOM status"], bq, r["Valid-From Date"]].join("\t") + "\t\t\t");
    });
    var headTxt = headTxtLines.join("\r\n") + "\r\n";
    var itemHeaders = ["Material Number", "Plant", " BOM component", "BOM Item Text (Line 1)", " Quantity", " Unit", " Item category", " Scrap Percent"];
    var itemMatrix = [itemHeaders].concat(itemRows.map(function (r) {
      return [r["Material Number"], r.Plant, r[" BOM component"], r["BOM Item Text (Line 1)"], r[" Quantity"], r[" Unit"], r[" Item category"], r[" Scrap Percent"]];
    }));
    var itemSheet = XLSXLib.utils.aoa_to_sheet(itemMatrix);
    itemSheet["!cols"] = [{ wch: 14 }, { wch: 13 }, { wch: 16 }, { wch: 19 }, { wch: 15 }, { wch: 11 }, { wch: 16 }, { wch: 14 }];
    itemSheet["!autofilter"] = { ref: "A1:H" + (itemRows.length + 1) };
    for (var row2 = 2; row2 <= itemRows.length + 1; row2 += 1) {
      if (itemSheet["E" + row2] && itemSheet["E" + row2].t === "n") itemSheet["E" + row2].z = "0.000";
    }
    var itemWb = XLSXLib.utils.book_new();
    XLSXLib.utils.book_append_sheet(itemWb, itemSheet, "Sheet1");
    var itemTxtLines = [itemHeaders.join("\t")];
    itemRows.forEach(function (r) {
      var quantity = typeof r[" Quantity"] === "number" ? r[" Quantity"].toFixed(3) : r[" Quantity"];
      itemTxtLines.push([r["Material Number"], r.Plant, r[" BOM component"], r["BOM Item Text (Line 1)"], quantity, r[" Unit"], r[" Item category"], r[" Scrap Percent"]].join("\t"));
    });
    var itemTxt = itemTxtLines.join("\r\n") + "\r\n";
    return {
      headerRows: headerRows,
      itemRows: itemRows,
      files: [
        { name: "Header_BOM-" + dateStr + ".xlsx", kind: "xlsx", wb: headWb },
        { name: "Header_BOM-" + dateStr + ".txt", kind: "txt", text: headTxt },
        { name: "Item_BOM-" + dateStr + ".xlsx", kind: "xlsx", wb: itemWb },
        { name: "Item_BOM-" + dateStr + ".txt", kind: "txt", text: itemTxt },
      ],
    };
  }

  async function downloadLsmwFile(fileEntry) {
    if (fileEntry.kind === "txt") return downloadTextFile(fileEntry.text, fileEntry.name);
    return downloadXlsxWorkbook(fileEntry.wb, fileEntry.name);
  }

  // ---- Characteristics ---------------------------------------------
  // Port of generateCharacteristicsReadyWorkbook() in
  // desktop-client/main.cjs. Headers, Plant and sheet name come from
  // the Characteristics master (characteristicsConfigFromGrid).
  function buildCharacteristicsWorkbook(materialRows, masterConfig) {
    var config = masterConfig || characteristicsConfigFromGrid(null);
    var XLSXLib = requireSheetJS();
    var sourceRows = sourceRowsWithMaterial(materialRows);
    if (!sourceRows.length) throw new Error("No data rows found in the selected Material Code file.");
    var headers = config.headers;
    var charRows = sourceRows.map(function (r) {
      return headers.map(function (h) { return characteristicsCellValue(h, r, config); });
    });
    var outSheet = XLSXLib.utils.aoa_to_sheet([headers].concat(charRows));
    outSheet["!autofilter"] = { ref: "A1:" + XLSXLib.utils.encode_col(headers.length - 1) + (charRows.length + 1) };
    var widthByHeader = { "Material Number": 14, Plant: 8, "Material Description": 30, "Fabric Type": 16, Fabrication: 16, "Design / Jacquard Design": 22, "Fabric Composition": 20, GSM: 8, "Finish Type": 14, "Yarn Count & Process-1": 22, "Fibre Type": 14, "Special Treatment": 18, "Color Code / Color": 18, "Color Combo": 16, "Repeat Size": 14 };
    outSheet["!cols"] = headers.map(function (h) { return { wch: widthByHeader[h] || 16 }; });
    var outWb = XLSXLib.utils.book_new();
    XLSXLib.utils.book_append_sheet(outWb, outSheet, config.sheetName);
    return { wb: outWb, rowCount: charRows.length };
  }

  // ---- In-memory sessions ------------------------------------------
  // One session per module: the state the UI reads, plus the generated
  // workbook(s) held in memory until downloaded or cleared. A page
  // reload drops them (nothing is stored on a server or in localStorage).
  function initialZkngState() {
    return {
      masterReady: true, zkngMasterReady: true,
      zkngMasterFile: "ZKNG Master.xlsx", zkngMasterUpdatedAt: null,
      canManageMaster: true, canImport: true,
      materialFile: null, generatedAt: null,
      importedRows: 0, matchedRows: 0, unmatchedRows: 0,
      materialReadyFile: null, materialReady: false, ready: false,
    };
  }
  function initialLsmwState() {
    return {
      masterReady: true, lsmwBomMasterReady: true,
      lsmwBomMasterFile: "LSMW BOM Upload Master File.xlsx", lsmwBomMasterUpdatedAt: null,
      canManageMaster: true, canImport: true,
      materialFile: null, generatedAt: null,
      importedRows: 0, matchedRows: 0, unmatchedRows: 0,
      headerRowsCount: 0, itemRowsCount: 0,
      generatedFiles: null, ready: false,
    };
  }
  function initialRoutingState() {
    return {
      masterReady: true, masterFile: "Built-in ROUTING Master", masterUpdatedAt: null,
      canManageMaster: true, canImport: true,
      materialFile: null, generatedAt: null,
      importedRows: 0, matchedRows: 0, unmatchedRows: 0, unmatchedKeys: [],
      readyFile: null, ready: false,
    };
  }
  function initialCharacteristicsState() {
    return {
      masterReady: true,
      canManageMaster: true, canImport: true,
      materialFile: null, generatedAt: null,
      importedRows: 0, matchedRows: 0, unmatchedRows: 0,
      materialReadyFile: null, materialReady: false, ready: false,
    };
  }

  var zkngSession = { state: initialZkngState(), workbook: null, filename: null };
  var lsmwSession = { state: initialLsmwState(), files: null };
  var routingSession = { state: initialRoutingState(), workbook: null, filename: null };
  var characteristicsSession = { state: initialCharacteristicsState(), workbook: null, filename: null };

  // Ready-file restore after reload (1.0.64).
  function restoreReady(kind, session, apply) {
    // Generator ready files are private work product (1.0.65): a
    // guest never restores/downloads them, even from localStorage
    // left by a previous signed-in session on this browser.
    if (!getToken()) return;
    if (session.state && session.state.ready) return;
    var stored = loadReadyFile(kind);
    if (stored && stored.state && stored.files && stored.files.length) apply(stored);
  }
  async function getZkngState() {
    restoreReady("zkng", zkngSession, function (stored) {
      zkngSession.state = stored.state;
      zkngSession.storedFile = stored.files[0];
      zkngSession.filename = stored.files[0].name;
    });
    return zkngSession.state;
  }
  async function getLsmwBomState() {
    restoreReady("lsmw", lsmwSession, function (stored) {
      lsmwSession.state = stored.state;
      lsmwSession.storedFiles = stored.files;
    });
    return lsmwSession.state;
  }
  async function getRoutingState() {
    restoreReady("routing", routingSession, function (stored) {
      routingSession.state = stored.state;
      routingSession.storedFile = stored.files[0];
      routingSession.filename = stored.files[0].name;
    });
    return routingSession.state;
  }
  async function getCharacteristicsState() {
    restoreReady("characteristics", characteristicsSession, function (stored) {
      characteristicsSession.state = stored.state;
      characteristicsSession.storedFile = stored.files[0];
      characteristicsSession.filename = stored.files[0].name;
    });
    return characteristicsSession.state;
  }

  async function importZkngMaterial() {
    var gate = await requireModuleAccess("zkngMaterialUpload", "ZKNG Material Upload File");
    if (gate) return gate;
    try {
      requireSheetJS();
      var file = await pickFile(".xlsx,.xls,.csv");
      if (!file) return { ok: false, canceled: true };
      var matRows = await readInputWorkbook(file);
      if (!matRows.length) return { ok: false, message: "No valid rows were found in the selected Material Code file." };
      var serverTemplate = await fetchServerMaster("zkng");
      if (serverTemplate && serverTemplate.denied) {
        return { ok: false, message: serverTemplate.message || "Access Denied! You are not authorized to access this module." };
      }
      var template = serverTemplate && serverTemplate.payload && serverTemplate.payload.cells
        ? serverTemplate.payload
        : await fetchMasterJson("/api/seed/zkng-template.json");
      var dateStr = todayDateStr();
      var generated = generateZkngWorkbook(template, matRows);
      var readyName = "ZKNG Material Upload File - Ready-" + dateStr + ".xlsx";
      var nextState = Object.assign(initialZkngState(), {
        materialFile: file.name, generatedAt: new Date().toISOString(),
        importedRows: generated.rowCount, matchedRows: generated.rowCount, unmatchedRows: 0,
        materialReadyFile: readyName, materialReady: true, ready: true,
      });
      zkngSession.state = nextState;
      zkngSession.workbook = generated.wb;
      zkngSession.storedFile = null;
      zkngSession.filename = readyName;
      saveReadyFile("zkng", nextState, [{ name: readyName, wb: generated.wb }]);
      return { ok: true, message: "Processing completed: " + generated.rowCount + " rows added to the ZKNG Material Upload Ready file.", state: nextState };
    } catch (error) {
      return { ok: false, message: error && error.message ? error.message : String(error) };
    }
  }

  async function downloadZkngReady() {
    await getZkngState();
    if (!zkngSession.state.materialReady || (!zkngSession.workbook && !zkngSession.storedFile)) {
      return { ok: false, message: "No ready ZKNG Material Upload file available." };
    }
    var filename = zkngSession.workbook
      ? await downloadXlsxWorkbook(zkngSession.workbook, zkngSession.filename)
      : downloadStoredReady(zkngSession.storedFile);
    return { ok: true, path: filename, message: "Downloaded " + filename + " to Downloads." };
  }

  async function importLsmwBomMaterial() {
    var gate = await requireModuleAccess("lsmwBomUpload", "LSMW BOM Upload File");
    if (gate) return gate;
    try {
      requireSheetJS();
      var file = await pickFile(".xlsx,.xls,.csv");
      if (!file) return { ok: false, canceled: true };
      var matRows = await readInputWorkbook(file);
      if (!matRows.length) return { ok: false, message: "No valid rows were found in the selected Material Code file." };
      var dateStr = todayDateStr();
      var lsmwMaster = await fetchServerMaster("lsmwBom");
      if (lsmwMaster && lsmwMaster.denied) {
        return { ok: false, message: lsmwMaster.message || "Access Denied! You are not authorized to access this module." };
      }
      var lsmwConfig = lsmwMaster && lsmwMaster.payload
        ? lsmwConfigFromGrid(lsmwMaster.payload.rows)
        : lsmwConfigFromGrid(null);
      var generated = buildLsmwBomFiles(matRows, dateStr, lsmwConfig);
      var generatedFiles = generated.files.map(function (f) { return f.name; });
      var nextState = Object.assign(initialLsmwState(), {
        materialFile: file.name, generatedAt: new Date().toISOString(),
        importedRows: generated.itemRows.length, matchedRows: generated.itemRows.length, unmatchedRows: 0,
        headerRowsCount: generated.headerRows.length, itemRowsCount: generated.itemRows.length,
        generatedFiles: generatedFiles, ready: true,
      });
      lsmwSession.state = nextState;
      lsmwSession.files = generated.files;
      lsmwSession.storedFiles = null;
      saveReadyFile("lsmw", nextState, generated.files);
      lsmwSession.headerRows = generated.headerRows;
      lsmwSession.itemRows = generated.itemRows;
      return { ok: true, message: "Processing completed: " + generated.itemRows.length + " rows added to the LSMW BOM Upload Ready files.", state: nextState };
    } catch (error) {
      return { ok: false, message: error && error.message ? error.message : String(error) };
    }
  }

  async function downloadLsmwBomReady(fileType) {
    await getLsmwBomState();
    var files = lsmwSession.files || lsmwSession.storedFiles;
    if (!lsmwSession.state.ready || !files || !files.length) {
      return { ok: false, message: "No ready LSMW BOM files available." };
    }
    fileType = fileType || "all";
    var selected = files;
    if (fileType !== "all") {
      var expected = String(fileType).toLowerCase();
      var ext = expected.slice(expected.lastIndexOf("."));
      var stem = expected.slice(0, expected.lastIndexOf(".")).split("/").pop();
      selected = files.filter(function (f) {
        return f.name.toLowerCase().indexOf(stem + "-") === 0 && f.name.toLowerCase().slice(f.name.lastIndexOf(".")) === ext;
      });
    }
    if (!selected.length) return { ok: false, message: "Requested LSMW BOM file not found." };
    var downloaded = [];
    for (var i = 0; i < selected.length; i++) {
      if (selected[i].wb || selected[i].text !== undefined) await downloadLsmwFile(selected[i]);
      else downloadStoredReady(selected[i]);
      downloaded.push(selected[i].name);
    }
    if (fileType === "all") {
      return { ok: true, path: downloaded[0], paths: downloaded, message: "Downloaded all 4 LSMW BOM files to Downloads." };
    }
    return { ok: true, path: downloaded[0], paths: downloaded, message: "Downloaded " + downloaded[0] + " to Downloads." };
  }

  // ---- BOM Check v2 ------------------------------------------------
  // Replaces v1 (LSMW structural checks). Checks any BOM file against the
  // Yarn for BOM Check master (admin-uploaded, kept in this browser
  // session only — a reload drops it, like the LSMW ready files) and the
  // Fabric Material Code master (via /api/materials). Rules are the proven
  // ones in bom-check-v2-design.md §1 — do not invent others. SOLID DYED
  // matches on Yarn Count / Fibre / Treatment only (color ignored);
  // YARN DYED also matches on Color. BOM Component description is checked
  // against the yarn master's SAP Material Description (rule 7).
  // Base quantity / Quantity are informational only and never validated.
  function normBomText(value) {
    return String(value == null ? "" : value).toUpperCase().replace(/[\s.\-]/g, "");
  }

  function splitPlusRespectingParens(value) {
    var parts = [];
    var depth = 0;
    var current = "";
    var str = String(value == null ? "" : value);
    for (var i = 0; i < str.length; i += 1) {
      var ch = str[i];
      if (ch === "(") depth += 1;
      else if (ch === ")") depth = Math.max(0, depth - 1);
      if (ch === "+" && depth === 0) { parts.push(current); current = ""; continue; }
      current += ch;
    }
    parts.push(current);
    return parts;
  }

  // Fabric K ("YARN COUNT & PROCESS-1") is `+`-joined yarn specs; a `+`
  // inside parentheses (e.g. (50C+50M)) must not split. Strips "(N PLY)"
  // markers and feeder-note markers such as (FULL FITTER) / (FUFF FEEDER),
  // and dedupes identical specs, keeping order. Blend and shade parens
  // such as (60C+40P), (TW), (NIM), (S-212RBK/W1) ARE yarn identity and
  // are never stripped. To ignore a new note word, add it to the
  // FITTER|FEEDER group in BOM_CHECK_V2_SPEC_NOTE.
  var BOM_CHECK_V2_SPEC_NOTE = /\(\s*\d+\s*PLY\s*\)|\([^()]*\b(?:FITTER|FEEDER)\b[^()]*\)/gi;
  function extractYarnSpecs(kValue) {
    var seen = {};
    var out = [];
    var parts = splitPlusRespectingParens(kValue);
    for (var i = 0; i < parts.length; i += 1) {
      var cleaned = parts[i].replace(BOM_CHECK_V2_SPEC_NOTE, "").trim();
      if (!cleaned) continue;
      var key = normBomText(cleaned);
      if (seen[key]) continue;
      seen[key] = true;
      out.push(cleaned);
    }
    return out;
  }

  var BOM_CHECK_V2_TREATMENT_MAP = { "Y/S": "SINGING", "Y/SINGING": "SINGING", SINGING: "SINGING", MER: "MER", "D/M": "D/M", "F/S": "F/S" };
  function bomCheckV2TreatmentTokens(value) {
    return String(value == null ? "" : value).split("+").map(function (token) {
      var key = token.trim().toUpperCase().replace(/[\s.\-]/g, "");
      return BOM_CHECK_V2_TREATMENT_MAP[key] || key;
    }).filter(Boolean);
  }

  var BOM_CHECK_V2_REASON_ORDER = [
    "Material Code Not Found",
    "Yarn Combination Not Found",
    "Yarn Count Not Matched",
    "Yarn Description Not Matched",
    "Fibre Type Not Matched",
    "Special Treatment Not Matched",
    "Color Not Matched",
    "Material Description Not Matched",
    "Not Found in Yarn Master File",
    "Not Found in Fabric Material Code Master File",
    "Required Master Data Missing",
  ];
  function orderBomCheckV2Reasons(reasons) {
    var set = {};
    reasons.forEach(function (r) { set[r] = true; });
    return BOM_CHECK_V2_REASON_ORDER.filter(function (reason) { return set[reason]; });
  }

  // The desktop engine's normalizedMaterialHeader strips ALL non-alphanumeric
  // characters (including spaces); the web's shared helper keeps spaces, so
  // v2 header matching uses this spaceless variant to stay identical to the
  // desktop keys ("BOMCOMPONENT", "MATERIALDESCRIPTION", ...). The shared
  // helper is NOT changed — the rest of the web app relies on its
  // space-preserving behavior.
  function bomCheckV2NormHeader(value) {
    return normalizedMaterialHeader(value).replace(/ /g, "");
  }

  var BOM_CHECK_V2_HEADER_ALIASES = {
    material: ["MATERIAL", "MATERIALCODE", "MATERIALNUMBER", "MATNR"],
    materialDesc: ["MATERIALDESCRIPTION", "DESCRIPTION"],
    component: ["COMPONENT", "BOMCOMPONENT", "YARNCODE", "YARN"],
    item: ["ITEM"],
  };

  // BOM Item numbers ("0020", 10, 30) order the yarns within a material:
  // Item 10 -> 1st K spec, 20 -> 2nd, 30 -> 3rd. Blank or non-numeric
  // Items sort as missing (file order is kept for them).
  function bomCheckV2ItemNum(value) {
    if (value == null) return null;
    var n = parseInt(String(value).trim(), 10);
    return isFinite(n) ? n : null;
  }

  // Header-name based column detection (never position-based). Returns the
  // parsed rows with their original sheet row numbers; values are trimmed
  // strings for matching — the output report is rebuilt from the stored
  // grid, so original numbers/dates are never re-typed here.
  function parseBomCheckV2Grid(aoa) {
    var headerIdx = -1;
    var i;
    for (i = 0; i < Math.min(5, aoa.length); i += 1) {
      var cells = (aoa[i] || []).map(function (c) { return bomCheckV2NormHeader(c); });
      if (cells.some(function (c) { return BOM_CHECK_V2_HEADER_ALIASES.material.indexOf(c) >= 0; })) { headerIdx = i; break; }
    }
    if (headerIdx < 0) return { ok: false, message: "Material column not found in the BOM file. The file needs a Material (or Material Code / Material Number) column." };
    var headers = (aoa[headerIdx] || []).map(function (c) { return String(c == null ? "" : c).trim(); });
    var normed = headers.map(function (h) { return bomCheckV2NormHeader(h); });
    var findIdx = function (aliases, from) {
      for (var j = (from || 0); j < normed.length; j += 1) if (aliases.indexOf(normed[j]) >= 0) return j;
      return -1;
    };
    var materialIdx = findIdx(BOM_CHECK_V2_HEADER_ALIASES.material);
    var componentIdx = findIdx(BOM_CHECK_V2_HEADER_ALIASES.component);
    var itemIdx = findIdx(BOM_CHECK_V2_HEADER_ALIASES.item);
    var descIdxs = [];
    for (i = 0; i < normed.length; i += 1) {
      if (BOM_CHECK_V2_HEADER_ALIASES.materialDesc.indexOf(normed[i]) >= 0) descIdxs.push(i);
    }
    var materialDescIdx = -1;
    var componentDescIdx = -1;
    descIdxs.forEach(function (di) {
      if (materialIdx >= 0 && di > materialIdx && (componentIdx < 0 || di < componentIdx) && materialDescIdx < 0) materialDescIdx = di;
      else if (componentIdx >= 0 && di > componentIdx && componentDescIdx < 0) componentDescIdx = di;
    });
    if (materialDescIdx < 0 && descIdxs.length === 1 && materialIdx >= 0 && descIdxs[0] !== materialIdx) materialDescIdx = descIdxs[0];
    var rows = [];
    for (var r = headerIdx + 1; r < aoa.length; r += 1) {
      var gridRow = aoa[r] || [];
      var cell = function (idx) { return (idx >= 0 && idx < gridRow.length ? gridRow[idx] : ""); };
      rows.push({
        sheetRow: r + 1,
        material: String(cell(materialIdx) == null ? "" : cell(materialIdx)).trim(),
        materialDesc: materialDescIdx >= 0 ? String(cell(materialDescIdx) == null ? "" : cell(materialDescIdx)).trim() : "",
        component: componentIdx >= 0 ? String(cell(componentIdx) == null ? "" : cell(componentIdx)).trim() : "",
        componentDesc: componentDescIdx >= 0 ? String(cell(componentDescIdx) == null ? "" : cell(componentDescIdx)).trim() : "",
        item: itemIdx >= 0 ? String(cell(itemIdx) == null ? "" : cell(itemIdx)).trim() : "",
        itemNum: itemIdx >= 0 ? bomCheckV2ItemNum(cell(itemIdx)) : null,
      });
    }
    return {
      ok: true,
      headerRow: headerIdx + 1,
      headers: headers,
      hasComponentCol: componentIdx >= 0,
      hasMaterialDescCol: materialDescIdx >= 0,
      hasComponentDescCol: componentDescIdx >= 0,
      rows: rows,
    };
  }

  var BOM_CHECK_V2_YARN_REQUIRED = [
    { key: "FABRICTYPE", label: "FABRIC TYPE" },
    { key: "BOMCOMPONENT", label: "BOM COMPONENT" },
    { key: "YARNCOUNT", label: "YARN COUNT" },
    { key: "FIBRETYPE", label: "FIBRE TYPE" },
    { key: "SPECIALTREATMENT", label: "SPECIAL TREATMENT" },
    { key: "BOMCOLOR", label: "BOM COLOR" },
  ];

  function parseBomCheckV2YarnGrid(aoa) {
    var headerIdx = -1;
    var i;
    for (i = 0; i < Math.min(5, aoa.length); i += 1) {
      if ((aoa[i] || []).some(function (c) { return bomCheckV2NormHeader(c) === "BOMCOMPONENT"; })) { headerIdx = i; break; }
    }
    if (headerIdx < 0) return { ok: false, message: "BOM COMPONENT header not found in the Yarn master file." };
    var headers = (aoa[headerIdx] || []).map(function (c) { return String(c == null ? "" : c).trim(); });
    var normed = headers.map(function (h) { return bomCheckV2NormHeader(h); });
    var idx = {};
    BOM_CHECK_V2_YARN_REQUIRED.concat([{ key: "SAPMATERIALDESCRIPTION", label: "SAP Material Description" }]).forEach(function (req) {
      var at = normed.indexOf(req.key);
      if (at >= 0) idx[req.key] = at;
    });
    var missing = BOM_CHECK_V2_YARN_REQUIRED.filter(function (req) { return !(req.key in idx); });
    if (missing.length) {
      return { ok: false, message: "Yarn master file is missing required column(s): " + missing.map(function (m) { return m.label; }).join(", ") };
    }
    var byComponent = new Map();
    var rows = 0;
    var duplicates = 0;
    for (var r = headerIdx + 1; r < aoa.length; r += 1) {
      var gridRow = aoa[r] || [];
      var component = String(gridRow[idx.BOMCOMPONENT] == null ? "" : gridRow[idx.BOMCOMPONENT]).trim();
      if (!component) continue;
      rows += 1;
      var key = normBomText(component);
      if (byComponent.has(key)) { duplicates += 1; continue; }
      byComponent.set(key, {
        fabricType: String(gridRow[idx.FABRICTYPE] == null ? "" : gridRow[idx.FABRICTYPE]).trim(),
        component: component,
        count: String(gridRow[idx.YARNCOUNT] == null ? "" : gridRow[idx.YARNCOUNT]).trim(),
        fibre: String(gridRow[idx.FIBRETYPE] == null ? "" : gridRow[idx.FIBRETYPE]).trim(),
        treatment: String(gridRow[idx.SPECIALTREATMENT] == null ? "" : gridRow[idx.SPECIALTREATMENT]).trim(),
        color: String(gridRow[idx.BOMCOLOR] == null ? "" : gridRow[idx.BOMCOLOR]).trim(),
        sapDesc: idx.SAPMATERIALDESCRIPTION !== undefined ? String(gridRow[idx.SAPMATERIALDESCRIPTION] == null ? "" : gridRow[idx.SAPMATERIALDESCRIPTION]).trim() : "",
      });
    }
    if (!rows) return { ok: false, message: "Yarn master file has no data rows (no BOM COMPONENT values found)." };
    return { ok: true, headerRow: headerIdx + 1, headers: headers, byComponent: byComponent, rows: rows, components: byComponent.size, duplicates: duplicates };
  }

  // The API rows carry the material number under "Grey Material" (the
  // index's first column), so the key goes through the same alias list the
  // desktop generators use — never a fixed column position.
  var BOM_CHECK_V2_MATERIAL_ALIASES = ["Material Number", "MATERIAL NUMBER", "Material Code", "MATERIAL CODE", "MATNR", "GREY MATERIAL", "Grey Material", "Fabric Code", "FABRIC CODE", "CODE", "Code", "ITEM CODE", "Item Code", "MATERIAL"];
  function buildBomCheckV2FabricMap(fabricRows) {
    var map = new Map();
    (fabricRows || []).forEach(function (row) {
      var number = String(sourceMaterialValue(row, BOM_CHECK_V2_MATERIAL_ALIASES) || "").trim();
      if (!number) return;
      var key = normBomText(number);
      if (!map.has(key)) map.set(key, row);
    });
    return map;
  }

  function bomCheckV2FabricValue(row, headings) {
    return String(sourceMaterialValue(row, headings) == null ? "" : sourceMaterialValue(row, headings)).trim();
  }

  function runBomCheckV2OnRows(parsedBom, fabricByMaterial, yarnByComponent) {
    var results = [];
    var checked = 0;
    var ok = 0;
    var notOk = 0;
    var skipped = 0;
    var groups = new Map();
    parsedBom.rows.forEach(function (row) {
      if (!row.material) {
        skipped += 1;
        results.push(Object.assign({}, row, { fabricK: "", fabricFibre: "", fabricTreatment: "", fabricColor: "", status: "", comment: "Skipped — no Material Code", reasons: [] }));
        return;
      }
      if (!groups.has(row.material)) groups.set(row.material, []);
      groups.get(row.material).push(row);
    });
    groups.forEach(function (groupRows, material) {
      var fabricRow = fabricByMaterial.get(normBomText(material));
      var fabricType = fabricRow ? bomCheckV2FabricValue(fabricRow, ["FABRIC TYPE", "Fabric Type"]).toUpperCase() : "";
      var fabricK = fabricRow ? bomCheckV2FabricValue(fabricRow, ["YARN COUNT & PROCESS-1", "YARN COUNT&PROCESS", "Yarn Count & Process-1"]) : "";
      var fabricFibre = fabricRow ? bomCheckV2FabricValue(fabricRow, ["FIBRE TYPE", "Fibre Type"]) : "";
      var fabricTreatment = fabricRow ? bomCheckV2FabricValue(fabricRow, ["SPECIAL TREATMENT", "Special Treatment"]) : "";
      var fabricColor = fabricRow ? bomCheckV2FabricValue(fabricRow, ["COLOR/COLOR CODE", "COLOR CODE / COLOR", "COLOR CODE", "COLOR"]) : "";
      var fabricDesc = fabricRow ? bomCheckV2FabricValue(fabricRow, ["DESCRIPTION", "Description"]) : "";
      var specs = fabricRow ? extractYarnSpecs(fabricK) : [];
      // Item order is the true yarn order (Item 10 -> 1st K spec, 20 -> 2nd,
      // 30 -> 3rd). BOM files do not always list rows in Item order — e.g.
      // bom_3.12.26.xlsx lists material 1400000000 as Item 20, 10, 30, so
      // file-order mapping flagged the first two rows "Yarn Count Not
      // Matched" even though the yarns are correct. Sort each material
      // group by Item before the positional mapping. Rows without a numeric
      // Item keep file order after the numbered rows; files with no Item
      // column behave exactly as before (file order). The report itself
      // stays in file order (results are re-sorted by sheetRow below).
      groupRows.sort(function (a, b) {
        var an = a.itemNum, bn = b.itemNum;
        if (an != null && bn != null) return an - bn;
        if (an != null) return -1;
        if (bn != null) return 1;
        return 0;
      });
      var fabricDataBlank = Boolean(fabricRow) && !fabricK && !fabricFibre && !fabricTreatment && !fabricColor;
      var pushResult = function (row, status, comment, reasons) {
        results.push(Object.assign({}, row, { fabricK: fabricK, fabricFibre: fabricFibre, fabricTreatment: fabricTreatment, fabricColor: fabricColor, status: status, comment: comment, reasons: reasons }));
      };
      var position = 0;
      // K specs already claimed by an earlier row (by count, not by
      // position): a yarn matched to any unused spec is right, however
      // jumbled the Item order is.
      var usedSpecs = {};
      groupRows.forEach(function (row) {
        checked += 1;
        var reasons = [];
        if (!fabricRow) {
          reasons.push("Material Code Not Found", "Not Found in Fabric Material Code Master File");
          var orderedNoFabric = orderBomCheckV2Reasons(reasons);
          pushResult(row, "NOT OK", orderedNoFabric.join("; "), orderedNoFabric);
          notOk += 1;
          return;
        }
        if (parsedBom.hasMaterialDescCol && row.materialDesc && fabricDesc && normBomText(row.materialDesc) !== normBomText(fabricDesc)) {
          reasons.push("Material Description Not Matched");
        }
        if (fabricDataBlank) {
          reasons.push("Required Master Data Missing");
          var orderedBlank = orderBomCheckV2Reasons(reasons);
          pushResult(row, "NOT OK", orderedBlank.join("; "), orderedBlank);
          notOk += 1;
          return;
        }
        if (!row.component) {
          var orderedNoComp = orderBomCheckV2Reasons(reasons);
          pushResult(row, orderedNoComp.length ? "NOT OK" : "OK", orderedNoComp.length ? orderedNoComp.join("; ") : "Matched", orderedNoComp);
          if (orderedNoComp.length) notOk += 1; else ok += 1;
          return;
        }
        var pos = position;
        position += 1;
        var yarnRow = yarnByComponent.get(normBomText(row.component));
        if (!yarnRow) {
          reasons.push("Yarn Combination Not Found", "Not Found in Yarn Master File");
          var orderedNoYarn = orderBomCheckV2Reasons(reasons);
          pushResult(row, "NOT OK", orderedNoYarn.join("; "), orderedNoYarn);
          notOk += 1;
          return;
        }
        // Yarn Count / combination: match by yarn COUNT, not by row order.
        // The row's count is first tried against its positional K spec
        // (Item order), then against any other K spec not yet used by an
        // earlier row. A correct set of yarns is OK however jumbled the
        // Items are — only the Item number is wrong, not the yarn. A count
        // matching NO spec of this fabric is an error; fewer component
        // rows than specs is not (the user's need file omits the 70D LY
        // row for 1400116380 and is still correct).
        if (!yarnRow.count) {
          reasons.push("Required Master Data Missing");
        } else {
          var countKey = normBomText(yarnRow.count);
          var countMatched = false;
          if (pos < specs.length && !usedSpecs[pos] && normBomText(specs[pos]) === countKey) {
            usedSpecs[pos] = true;
            countMatched = true;
          } else {
            for (var j = 0; j < specs.length; j += 1) {
              if (!usedSpecs[j] && normBomText(specs[j]) === countKey) {
                usedSpecs[j] = true;
                countMatched = true;
                break;
              }
            }
          }
          if (!countMatched) {
            if (pos >= specs.length) reasons.push("Yarn Combination Not Found");
            else reasons.push("Yarn Count Not Matched");
          }
        }
        // Yarn Description: BOM component description vs yarn master L.
        if (parsedBom.hasComponentDescCol && row.componentDesc && yarnRow.sapDesc && normBomText(row.componentDesc) !== normBomText(yarnRow.sapDesc)) {
          reasons.push("Yarn Description Not Matched");
        }
        // Fibre Type: only when both sides carry a value (blank yarn D for
        // filament/lycra means "not applicable" — never flagged).
        if (yarnRow.fibre && fabricFibre && normBomText(yarnRow.fibre) !== normBomText(fabricFibre)) {
          reasons.push("Fibre Type Not Matched");
        }
        // Special Treatment + Color: YARN DYED fabrics only. SOLID DYED
        // ignores both (its fabric M is a fabric process, its yarn F is blank).
        if (fabricType === "YARN DYED") {
          var required = bomCheckV2TreatmentTokens(yarnRow.treatment).filter(function (t) { return ["MER", "SINGING", "D/M"].indexOf(t) >= 0; });
          var fabricTokens = {};
          bomCheckV2TreatmentTokens(fabricTreatment).forEach(function (t) { fabricTokens[t] = true; });
          if (required.some(function (t) { return !fabricTokens[t]; })) reasons.push("Special Treatment Not Matched");
          if (yarnRow.color) {
            var colorParts = splitPlusRespectingParens(fabricColor).map(function (p) { return normBomText(p.trim()); }).filter(Boolean);
            if (colorParts.indexOf(normBomText(yarnRow.color)) < 0) reasons.push("Color Not Matched");
          }
        }
        var ordered = orderBomCheckV2Reasons(reasons);
        pushResult(row, ordered.length ? "NOT OK" : "OK", ordered.length ? ordered.join("; ") : "Matched", ordered);
        if (ordered.length) notOk += 1; else ok += 1;
      });
    });
    results.sort(function (a, b) { return a.sheetRow - b.sheetRow; });
    return { checked: checked, ok: ok, notOk: notOk, skipped: skipped, results: results };
  }

  // Reads the first sheet of an .xlsx/.xls file as a raw grid (numbers
  // stay numbers, dates stay date serials) — the v2 report is rebuilt
  // from this grid, so original values are never re-typed.
  function readInputWorkbookGrid(file) {
    var XLSXLib = requireSheetJS();
    return file.arrayBuffer().then(function (buf) {
      var wb = XLSXLib.read(buf, { type: "array", cellDates: true });
      var sheetName = wb.SheetNames[0];
      var ws = wb.Sheets[sheetName];
      var aoa = XLSXLib.utils.sheet_to_json(ws, { header: 1, defval: "", raw: true });
      return { sheetName: sheetName, aoa: aoa };
    });
  }

  // ---- BOM Check v2 sessions (in-memory only; a reload drops them) ----
  var BOM_CHECK_V2_YARN_FILE = "Yarn for BOM Check.xlsx";
  var BOM_CHECK_V2_YARN_HISTORY_KEEP = 10;
  var BOM_CHECK_V2_HISTORY_KEEP = 50;
  var yarnMasterSession = { meta: null, byComponent: null, history: [] };
  var bomCheckV2Session = {
    bomFile: null, bomSheetName: null, uploadedAt: null, headerRow: null,
    headers: [], hasComponentCol: false, hasMaterialDescCol: false,
    hasComponentDescCol: false, grid: null, rows: [], runs: [], history: [],
  };

  function bomCheckV2Stamp(date) {
    var now = date || new Date();
    var pad = function (n) { return String(n).padStart(2, "0"); };
    return pad(now.getDate()) + "." + pad(now.getMonth() + 1) + "." + now.getFullYear() + "_" + pad(now.getHours()) + "-" + pad(now.getMinutes());
  }

  // Signed-in admin (role admin / main_admin) only — the yarn master is
  // an admin job, same as master replacement on the desktop.
  async function bomCheckV2IsAdmin() {
    try {
      var accessState = await getAccessState();
      var role = accessState && accessState.access && accessState.access.role;
      if (role === "admin" || role === "main_admin") return true;
      return viaMasterFileUploadFlag && await hasMasterFileUploadWeb("upload");
    } catch (error) {
      return false;
    }
  }

  // Person photos (1.0.104): Admin AND Sub Admin (power_user) may
  // upload, one by one or bulk; Master User / Main Admin too.
  async function mpCanEditPhoto() {
    // 1.0.115 (user spec): only Admin sees/uses Upload Photos / Photo
    // Folder and changes other people's photos. Own profile photo is
    // separate (own-photo route, server-scoped to the caller).
    return bomCheckV2IsAdmin();
  }

  // Photo saves publish through /api/masters/publish (upload-permission
  // gate) so a Sub Admin save really reaches everyone — the panel
  // route (/api/admin/masters) is Main-Admin authority only.
  async function persistManpowerPhotos() {
    try {
      var token = getToken();
      if (!token) return { ok: false, message: "not signed in" };
      var payload = { rows: stripManpowerSalary(manpowerSession.data.rows) };
      var plain = JSON.stringify(payload);
      var wirePayload = plain.length > 900000 ? { gzipPayloadB64: await gzipTextToB64(plain) } : payload;
      var res = await fetch("/api/masters/publish", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json", Authorization: "Bearer " + token },
        body: JSON.stringify({ key: "manpower", payload: wirePayload, sourceFilename: manpowerSession.meta ? manpowerSession.meta.filename : "" })
      });
      var data = await res.json().catch(function () { return null; });
      if (!res.ok || !data || data.ok === false) {
        return { ok: false, message: (data && data.message) || ("save failed (" + res.status + ")") };
      }
      if (data.master) noteMasterVersion("manpower", data.master.updatedAt);
      return { ok: true, master: data.master };
    } catch (error) {
      return { ok: false, message: error && error.message ? error.message : String(error) };
    }
  }

  // Own profile photo (1.0.107): server updates only the caller's
  // own Knitting Team row, so a normal user needs no master permission.
  async function persistOwnPhoto(photo, photoUpdatedAt) {
    try {
      var token = getToken();
      if (!token) return { ok: false, message: "not signed in" };
      var res = await fetch("/api/masters/own-photo", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json", Authorization: "Bearer " + token },
        body: JSON.stringify({ photo: photo, photoUpdatedAt: photoUpdatedAt })
      });
      var data = await res.json().catch(function () { return null; });
      if (!res.ok || !data || data.ok === false) {
        return { ok: false, message: (data && data.message) || ("save failed (" + res.status + ")") };
      }
      if (data.master) noteMasterVersion("manpower", data.master.updatedAt);
      return { ok: true, master: data.master };
    } catch (error) {
      return { ok: false, message: error && error.message ? error.message : String(error) };
    }
  }

  // Profile photos by Employee ID (1.0.107): Knitting Team master photo is
  // the shared photo everywhere (header, Messages, Knitting Team).
  async function getProfilePhotos(payload) {
    await ensureManpowerSeed();
    var wanted = {};
    ((payload && payload.ids) || []).forEach(function (id) {
      wanted[String(id || "").trim().toLowerCase()] = true;
    });
    var photos = {};
    (manpowerSession.data.rows || []).forEach(function (r) {
      var key = String(r.id || "").trim().toLowerCase();
      if (wanted[key]) photos[key] = { photo: validMpPhoto(r.photo), photoUpdatedAt: r.photoUpdatedAt || "" };
    });
    return { ok: true, photos: photos };
  }

  async function bomCheckV2AdminName() {
    try {
      var accessState = await getAccessState();
      var access = accessState && accessState.access;
      return (access && (access.username || access.email || access.employeeId)) || "";
    } catch (error) {
      return "";
    }
  }

  // One fabric row by material number, via /api/materials (server-side
  // search over the whole master). The query is the bare material number;
  // the row whose MATERIAL NUMBER (or Grey Material) equals it wins.
  // `cache` is a per-run Map so a material is fetched at most once.
  async function fetchBomCheckV2FabricRow(material, cache) {
    var key = normBomText(material);
    if (cache.has(key)) return cache.get(key);
    var found = null;
    try {
      var data = await apiJson("/api/materials?q=" + encodeURIComponent(material) + "&limit=100");
      var rows = Array.isArray(data.rows) ? data.rows : [];
      for (var i = 0; i < rows.length; i += 1) {
        if (normBomText(sourceMaterialValue(rows[i], BOM_CHECK_V2_MATERIAL_ALIASES)) === key) { found = rows[i]; break; }
      }
    } catch (error) {
      found = null;
    }
    cache.set(key, found);
    return found;
  }

  async function getBomCheckV2FabricStatus() {
    try {
      var data = await apiJson("/api/materials?q=&limit=1");
      return {
        rows: Number(data.total || 0),
        updatedAt: (data.source && data.source.indexGeneratedAt) || null,
      };
    } catch (error) {
      return { rows: 0, updatedAt: null };
    }
  }

  function bomCheckV2StateShape(state) {
    var lastRun = (state.runs || [])[(state.runs || []).length - 1] || null;
    var bomRows = Array.isArray(state.rows) ? state.rows : [];
    return {
      yarnMaster: yarnMasterSession.meta,
      yarnMasterError: null,
      fabricMaster: state.fabricMaster || { rows: 0, updatedAt: null },
      canUploadYarnMaster: Boolean(state.canUploadYarnMaster),
      bom: state.bomFile ? {
        file: state.bomFile,
        sheetName: state.bomSheetName || null,
        uploadedAt: state.uploadedAt || null,
        headers: state.headers || [],
        rows: bomRows.length,
        checkable: bomRows.filter(function (r) { return r.material; }).length,
        skipped: bomRows.filter(function (r) { return !r.material; }).length,
        hasComponentCol: Boolean(state.hasComponentCol),
        hasMaterialDescCol: Boolean(state.hasMaterialDescCol),
        hasComponentDescCol: Boolean(state.hasComponentDescCol),
      } : null,
      lastRun: lastRun,
      runCount: (state.runs || []).length,
      history: state.history || [],
    };
  }

  async function executeBomCheckV2(kind) {
    var session = bomCheckV2Session;
    if (!session.bomFile || !session.grid || !Array.isArray(session.rows)) {
      return { ok: false, message: "Upload a BOM file first." };
    }
    if (kind === "recheck" && !(session.runs || []).length) {
      return { ok: false, message: "Run BOM Check first — there is no earlier check to recheck." };
    }
    await ensureYarnMasterLoaded();
    var fabricStatus = await getBomCheckV2FabricStatus();
    if (!fabricStatus.rows) {
      return { ok: false, message: "Fabric Material Code master not loaded. Update the Fabric Material Code master first." };
    }
    if (!yarnMasterSession.meta || !yarnMasterSession.byComponent) {
      return { ok: false, message: "Yarn for BOM Check master is not uploaded yet. Upload the Yarn master file first." };
    }
    var materials = [];
    var seenMaterials = {};
    session.rows.forEach(function (row) {
      if (row.material && !seenMaterials[row.material]) { seenMaterials[row.material] = true; materials.push(row.material); }
    });
    var cache = new Map();
    var fetched = await Promise.all(materials.map(function (material) {
      return fetchBomCheckV2FabricRow(material, cache);
    }));
    var fabricRows = fetched.filter(function (row) { return !!row; });
    var parsedBom = {
      rows: session.rows,
      hasMaterialDescCol: Boolean(session.hasMaterialDescCol),
      hasComponentDescCol: Boolean(session.hasComponentDescCol),
    };
    var outcome = runBomCheckV2OnRows(parsedBom, buildBomCheckV2FabricMap(fabricRows), yarnMasterSession.byComponent);
    var run = {
      id: "run-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 8),
      at: new Date().toISOString(),
      kind: kind,
      bomFile: session.bomFile,
      yarnMasterAt: yarnMasterSession.meta.uploadedAt || null,
      yarnMasterFile: yarnMasterSession.meta.file,
      fabricRows: fabricStatus.rows,
      fabricUpdatedAt: fabricStatus.updatedAt,
      totals: { checked: outcome.checked, ok: outcome.ok, notOk: outcome.notOk, skipped: outcome.skipped },
      results: outcome.results,
    };
    var runs = (session.runs || []).slice();
    if (runs.length) delete runs[runs.length - 1].results;
    runs.push(run);
    session.runs = runs;
    var historyEntry = {
      id: run.id, at: run.at, kind: kind, bomFile: run.bomFile,
      yarnMasterAt: run.yarnMasterAt, totals: run.totals,
    };
    session.history = (session.history || []).concat([historyEntry]);
    bomSaveLocalHistory(historyEntry);
    var saved = await persistApi("bom-save-run", {
      run: run, grid: session.grid, sheetName: session.bomSheetName,
      headerRow: session.headerRow, headers: session.headers,
      bomRows: session.rows,
      hasComponentCol: session.hasComponentCol,
      hasMaterialDescCol: session.hasMaterialDescCol,
      hasComponentDescCol: session.hasComponentDescCol,
      reportName: bomReportName(run.bomFile, run.at),
    });
    return {
      ok: true,
      message: "BOM Check complete: " + run.totals.ok + " OK, " + run.totals.notOk + " NOT OK out of " + run.totals.checked + " materials (" + run.totals.skipped + " skipped)."
        + (saved && saved.ok ? " Saved to history — it will still be here after a reload."
          : " WARNING: history could not be saved online (" + ((saved && saved.message) || "unknown error") + ") — kept in this browser only."),
      run: run,
    };
  }


  // ---- BOM Check persistence (1.0.64) -------------------------------
  var BOM_LOCAL_HISTORY_KEY = "zbom-bom-check-history-meta";
  function bomLocalHistory() {
    try {
      var parsed = JSON.parse(window.localStorage.getItem(BOM_LOCAL_HISTORY_KEY) || "[]");
      return Array.isArray(parsed) ? parsed : [];
    } catch (error) { return []; }
  }
  function bomSaveLocalHistory(entry) {
    try {
      var all = bomLocalHistory().filter(function (e) { return e.id !== entry.id; });
      all.push(entry);
      window.localStorage.setItem(BOM_LOCAL_HISTORY_KEY, JSON.stringify(all.slice(-50)));
    } catch (error) {}
  }
  async function ensureYarnMasterLoaded() {
    if (yarnMasterSession.meta && yarnMasterSession.byComponent) return true;
    try {
      var data = await fetchServerMaster("yarnBomCheck");
      if (data && data.payload && Array.isArray(data.payload.rows) && data.payload.rows.length) {
        var byComponent = new Map();
        data.payload.rows.forEach(function (entry) {
          if (entry && entry.component) byComponent.set(normBomText(entry.component), entry);
        });
        yarnMasterSession.byComponent = byComponent;
        yarnMasterSession.meta = data.payload.meta || {
          file: BOM_CHECK_V2_YARN_FILE,
          uploadedAt: data.master.updatedAt,
          uploadedBy: data.master.updatedBy || "",
          rows: data.payload.rows.length,
          components: byComponent.size,
          duplicates: 0,
          sourceFileName: data.master.sourceFilename || "",
        };
        yarnMasterSession.history = Array.isArray(data.payload.history)
          ? data.payload.history : yarnMasterSession.history;
        return true;
      }
    } catch (error) {}
    return false;
  }
  async function loadBomServerHistory() {
    try {
      var data = await persistApi("bom-history", {});
      if (data && data.ok && Array.isArray(data.history)) {
        var byId = {};
        bomCheckV2Session.history.forEach(function (e) { byId[e.id] = e; });
        data.history.forEach(function (e) { byId[e.id] = e; });
        bomCheckV2Session.history = Object.values(byId).sort(function (a, b) {
          return String(a.at).localeCompare(String(b.at));
        });
        return true;
      }
    } catch (error) {}
    return false;
  }
  function bomReportName(bomFile, at) {
    var baseName = String(bomFile || "BOM").replace(/\.[^.]*$/, "");
    return "ZBOM_BOM-Check-" + baseName + "_" + bomCheckV2Stamp(at ? new Date(at) : new Date()) + ".xlsx";
  }
  function bomDedupReportName(name) {
    try {
      var key = "zbom-bom-report-names";
      var used = JSON.parse(window.localStorage.getItem(key) || "[]");
      var candidate = name;
      var n = 1;
      while (used.indexOf(candidate) >= 0) {
        candidate = name.replace(/\.xlsx$/i, "_" + n + ".xlsx");
        n += 1;
      }
      used.push(candidate);
      window.localStorage.setItem(key, JSON.stringify(used.slice(-200)));
      return candidate;
    } catch (error) { return name; }
  }
  async function openBomCheckHistoryEntry(id) {
    if (!(await bomCheckV2IsAdmin())) {
      return { ok: false, message: "Access Restricted. Please sign in as Admin to view BOM Check history." };
    }
    var data = await persistApi("bom-run", { id: id });
    if (!data || !data.ok) {
      return { ok: false, message: (data && data.message) || "That history entry could not be opened." };
    }
    var payload = data.payload || {};
    if (!payload.grid && !(payload.results && payload.results.length)) {
      return {
        ok: false,
        message: "This history entry was too large to store its report data online (2.5 MB cap). Its totals are kept in the history list.",
      };
    }
    bomCheckV2Session.bomFile = data.entry.bomFile;
    bomCheckV2Session.bomSheetName = payload.sheetName || "Sheet1";
    bomCheckV2Session.headerRow = payload.headerRow || 1;
    bomCheckV2Session.headers = payload.headers || [];
    bomCheckV2Session.hasComponentCol = Boolean(payload.hasComponentCol);
    bomCheckV2Session.hasMaterialDescCol = Boolean(payload.hasMaterialDescCol);
    bomCheckV2Session.hasComponentDescCol = Boolean(payload.hasComponentDescCol);
    bomCheckV2Session.grid = payload.grid || null;
    bomCheckV2Session.rows = payload.bomRows || [];
    bomCheckV2Session.runs = [{
      id: data.entry.id, at: data.entry.at, kind: data.entry.kind,
      bomFile: data.entry.bomFile, yarnMasterAt: data.entry.yarnMasterAt,
      yarnMasterFile: data.entry.yarnMasterFile, totals: data.entry.totals,
      results: payload.results || [],
    }];
    return {
      ok: true,
      message: "History result opened: " + data.entry.bomFile + ". Download the report or Recheck against the current masters.",
      state: await getBomCheckV2State(),
    };
  }

  async function getBomCheckV2State() {
    var canUpload = await bomCheckV2IsAdmin();
    if (canUpload) {
      await ensureYarnMasterLoaded();
      await loadBomServerHistory();
    } else if (!bomCheckV2Session.history.length) {
      bomCheckV2Session.history = bomLocalHistory();
    }
    var fabricMaster = await getBomCheckV2FabricStatus();
    return bomCheckV2StateShape({
      canUploadYarnMaster: canUpload,
      fabricMaster: fabricMaster,
      bomFile: bomCheckV2Session.bomFile,
      bomSheetName: bomCheckV2Session.bomSheetName,
      uploadedAt: bomCheckV2Session.uploadedAt,
      headerRow: bomCheckV2Session.headerRow,
      headers: bomCheckV2Session.headers,
      hasComponentCol: bomCheckV2Session.hasComponentCol,
      hasMaterialDescCol: bomCheckV2Session.hasMaterialDescCol,
      hasComponentDescCol: bomCheckV2Session.hasComponentDescCol,
      rows: bomCheckV2Session.rows,
      runs: bomCheckV2Session.runs,
      history: bomCheckV2Session.history,
    });
  }

  async function uploadYarnMaster(options) {
    try {
      requireSheetJS();
      if (!(await bomCheckV2IsAdmin())) return { ok: false, message: "Access Restricted. Please sign in as Admin to upload the Yarn master." };
      var chosen = await masterFileForUpload("yarnMaster", ".xlsx,.xls", options);
      if (chosen.result) return chosen.result;
      var file = chosen.file;
      var grid = await readInputWorkbookGrid(file);
      var parsed = parseBomCheckV2YarnGrid(grid.aoa);
      if (!parsed.ok) return { ok: false, message: parsed.message };
      if (chosen.stageOnly) return stagedMasterResult("yarnMaster", file, masterFilePreview(file, Number(parsed.rows).toLocaleString() + " rows, " + Number(parsed.components).toLocaleString() + " components"));
      var uploadedAt = new Date().toISOString();
      var uploadedBy = await bomCheckV2AdminName();
      yarnMasterSession.meta = {
        file: BOM_CHECK_V2_YARN_FILE,
        uploadedAt: uploadedAt,
        uploadedBy: uploadedBy,
        rows: parsed.rows,
        components: parsed.components,
        duplicates: parsed.duplicates,
        sourceFileName: file.name,
      };
      yarnMasterSession.byComponent = parsed.byComponent;
      yarnMasterSession.history = yarnMasterSession.history.concat([{
        file: file.name, uploadedAt: uploadedAt, uploadedBy: uploadedBy,
        rows: parsed.rows, components: parsed.components, valid: true,
      }]).slice(-BOM_CHECK_V2_YARN_HISTORY_KEEP);
      var yarnSaved = await persistMaster("yarnBomCheck", {
        rows: Array.from(parsed.byComponent.values()),
        meta: yarnMasterSession.meta,
        history: yarnMasterSession.history,
      }, file.name);
      return {
        ok: true,
        message: "Yarn master replaced: " + file.name + " (" + Number(parsed.rows).toLocaleString() + " rows, " + Number(parsed.components).toLocaleString() + " components). BOM Check will use the new master."
          + (yarnSaved.ok
            ? " Saved on the website — it survives reload for every admin."
            : " WARNING: could not save on the website (" + yarnSaved.message + ") — kept in this browser session only. Main Admin sign-in is required to save it permanently."),
        state: await getBomCheckV2State(),
      };
    } catch (error) {
      return { ok: false, message: error && error.message ? error.message : String(error) };
    }
  }

  // ---- Z Summary upload (1.0.25) ----
  // The Dia Wise Summary module's own upload for the Z Summary file
  // (sheet "Mastar File", Boking MRP/TBC). Same parse logic as
  // parseZSummaryGrid() in z-summary-engine-proto.mjs and
  // readZSummaryWorkbook() in desktop-client/main.cjs — keep the three in
  // sync. The rows live in state.snapshot (in-memory / session-only on
  // the web, like the yarn master) — the original file is never modified.
  var Z_SUMMARY_COLUMNS = [
    "Buyer", "Order NO", "Boking", "SO-Item", "Style",
    "Material Number", "Material Description", "Color", "Note",
    "Knitting Start Date", "Knitting Complite Date", "S.L", "M/C Dia",
    "F/Dia", "Yarn", "Yarn Allocation", "Knit-Floor/Factory", "Link",
    "Knitted Qty.", "Balance Qty.",
  ];
  function normZSummaryHeader(value) {
    return String(value == null ? "" : value).replace(/^\ufeff/, "").trim().toUpperCase().replace(/[^A-Z0-9]+/g, "");
  }
  function zSummaryNumber(value) {
    if (value === null || value === undefined || value === "") return 0;
    var n = Number(String(value).replace(/,/g, "").trim());
    return isFinite(n) ? n : 0;
  }
  function parseZSummaryGrid(matrix) {
    if (!matrix || !matrix.length) return { ok: false, rows: [], meta: null, message: "The file is empty." };
    var byNorm = {};
    Z_SUMMARY_COLUMNS.forEach(function (c) { byNorm[normZSummaryHeader(c)] = c; });
    var headerIndex = -1;
    var headerMap = null;
    for (var i = 0; i < Math.min(matrix.length, 10); i += 1) {
      var row = matrix[i] || [];
      var map = {};
      row.forEach(function (cell, idx) {
        var canon = byNorm[normZSummaryHeader(cell)];
        if (canon && map[canon] === undefined) map[canon] = idx;
      });
      if (map["Buyer"] !== undefined && map["Balance Qty."] !== undefined) {
        headerIndex = i;
        headerMap = map;
        break;
      }
    }
    if (headerIndex < 0 || !headerMap) {
      return { ok: false, rows: [], meta: null, message: "Could not find the Z Summary header row (needs Buyer and Balance Qty.)." };
    }
    var hasBoking = headerMap["Boking"] !== undefined;
    var rows = [];
    for (var j = headerIndex + 1; j < matrix.length; j += 1) {
      var raw = matrix[j] || [];
      var nonBlank = raw.some(function (v) { return String(v == null ? "" : v).trim() !== ""; });
      if (!nonBlank) continue;
      var out = {};
      Z_SUMMARY_COLUMNS.forEach(function (col) {
        var idx = headerMap[col];
        out[col] = idx === undefined ? "" : (raw[idx] == null ? "" : raw[idx]);
      });
      raw.forEach(function (v, idx) {
        var header = String(matrix[headerIndex][idx] == null ? "" : matrix[headerIndex][idx]).trim();
        if (header && Z_SUMMARY_COLUMNS.indexOf(header) < 0 && out[header] === undefined) out[header] = v == null ? "" : v;
      });
      out["Knitted Qty."] = zSummaryNumber(out["Knitted Qty."]);
      out["Balance Qty."] = zSummaryNumber(out["Balance Qty."]);
      if (String(out.Buyer || "").trim() || String(out["Order NO"] || "").trim()) rows.push(out);
    }
    if (!rows.length) {
      return { ok: false, rows: [], meta: null, message: "No Z Summary rows were found below the header row." };
    }
    return {
      ok: true,
      rows: rows,
      meta: { columns: Z_SUMMARY_COLUMNS, hasBoking: hasBoking, headerRow: headerIndex + 1, rowCount: rows.length },
      message: "",
    };
  }
  function readZSummaryWorkbookGrid(file) {
    var XLSXLib = requireSheetJS();
    return file.arrayBuffer().then(function (buf) {
      var wb = XLSXLib.read(buf, { type: "array", cellDates: true });
      var sheetName = null;
      for (var i = 0; i < wb.SheetNames.length; i += 1) {
        if (/mastar\s*file/i.test(wb.SheetNames[i])) { sheetName = wb.SheetNames[i]; break; }
      }
      if (!sheetName) sheetName = wb.SheetNames[0];
      var ws = wb.Sheets[sheetName];
      var aoa = XLSXLib.utils.sheet_to_json(ws, { header: 1, defval: "", raw: true });
      return { sheetName: sheetName, aoa: aoa };
    });
  }
  async function uploadZSummaryFile(options) {
    // Dia Wise Summary is grant-only (1.0.65): guest and signed-in
    // users without the grant cannot upload/view/download Dia data,
    // including a locally uploaded Z Summary. Main Admin may.
    var diaGate = await requireModuleAccess("diaWiseSummary", "Dia Wise Summary");
    if (diaGate) return diaGate;
    try {
      requireSheetJS();
      var chosen = await masterFileForUpload("zSummary", ".xlsx,.xls", options);
      if (chosen.result) return chosen.result;
      var file = chosen.file;
      var grid = await readZSummaryWorkbookGrid(file);
      var parsed = parseZSummaryGrid(grid.aoa);
      if (!parsed.ok) return { ok: false, message: parsed.message };
      if (chosen.stageOnly) return stagedMasterResult("zSummary", file, masterFilePreview(file, Number(parsed.rows.length).toLocaleString() + " rows"));
      state.snapshot.zSummary = parsed.rows;
      state.snapshot.zSummaryMeta = {
        filename: file.name,
        uploadedAt: new Date().toISOString(),
        rowCount: parsed.rows.length,
        hasBoking: parsed.meta.hasBoking,
      };
      state.snapshot.sources = state.snapshot.sources || {};
      state.snapshot.sources.zSummary = { filename: file.name, size: file.size || 0, modifiedAt: null };
      var diaNote = " The file is kept in this browser session only.";
      if (await bomCheckV2IsAdmin()) {
        var diaSaved = await persistMaster("diaWiseSummary",
          { rows: parsed.rows, meta: state.snapshot.zSummaryMeta }, file.name);
        diaNote = masterSavedNote(diaSaved);
      }
      return {
        ok: true,
        message: "Z Summary uploaded: " + file.name + " (" + Number(parsed.rows.length).toLocaleString() + " rows)." + diaNote,
        snapshot: state.snapshot,
      };
    } catch (error) {
      return { ok: false, message: error && error.message ? error.message : String(error) };
    }
  }

// SAP Assistant engine (1.0.76). SAME logic as
// sap-assistant-engine-proto.mjs and the block in desktop-client/main.cjs
// — keep the three in sync. ES5 style, like the rest of this file.
// The editable source is sap-assistant-engine-web.js in ~/workspace/zbom;
// after editing it, re-inline between these markers and re-run
// test-sap-assistant-engine-web.mjs.
// SAP-ASSISTANT-ENGINE-START
// SAP Assistant engine — WEB copy (ES5 style, like the rest of web-erp.js).
// SAME logic as sap-assistant-engine-proto.mjs and the block in
// desktop-client/main.cjs — keep the three in sync. This file is the
// editable source for the web copy: after editing, inline it into
// web/web-erp.js between the SAP-ASSISTANT-ENGINE markers (strip the
// module.exports line at the bottom) and re-run
// test-sap-assistant-engine-web.mjs.
// (Node test hook only; the browser never loads this file directly.)
var SAP_SHEET_DISPLAY = {
  finishTypeShortName: "Finish Type Short Name",
  fabricShortName: "Fabric short name",
  yarnType: "Yarn Type",
  buyerShortNames: "Buyer Short names",
  yarnColor: "Yarn Color",
  routing: "Routing",
  bom: "BOM"
};

// Data-table configs, in the user's serial order (1.0.76): exactly 7
// tables — Finish Type Short Name, Fabric short name, Yarn Type, Buyer
// Short names, Yarn Color, Routing, BOM. `sheets` lists the normalized
// sheet names that feed the table (new name first, old layout name as
// alias so an old master/upload still merges). `keys` are the natural-key
// columns for upsert. `keepExtraColumns` keeps any other non-blank column
// (e.g. Routing's note columns, stored as "Column J").
var SAP_DATA_TABLES = [
  { id: "finishTypeShortName", sheets: ["FINISH TYPE SHORT NAME", "FIBRE TYPE & SPECIAL TREATMENT"], columns: ["Short Name", "Full Name", "Remarks", "Department"], keys: ["Short Name", "Full Name"] },
  { id: "fabricShortName", sheets: ["FABRIC SHORT NAME"], columns: ["FABRICATION Descraption", "FABRICATION SHORT NAME", "FABRICATION FULL NAME", "FABRICATION", "GROUP"], keys: ["FABRICATION Descraption", "FABRICATION", "GROUP", "FABRICATION FULL NAME"] },
  { id: "yarnType", sheets: ["YARN TYPE", "FILAMENT TYPE"], columns: ["Code", "Full Name", "Example"], keys: ["Code"], headerless: true },
  { id: "buyerShortNames", sheets: ["BUYER SHORT NAMES", "BUYER NAMES"], columns: ["Buyer Name", "Buyer short name", "Need Check Color"], keys: ["Buyer Name"] },
  { id: "yarnColor", sheets: ["YARN COLOR"], columns: ["Color Name", "Buyer names", "Yarn / Lycra", "Remarks"], keys: ["Color Name", "Buyer names", "Yarn / Lycra"] },
  { id: "routing", sheets: ["ROUTING"], columns: ["FABRACTION", "MATERIAL GROUP", "FABRIC TYPE", "MATERIAL BASE UNIT OF MEASURE", "WORK CENTRE", "CONTROL KEY", "OPERATION DESCRIPTION", "BASE QUANTITY"], keys: ["FABRACTION", "MATERIAL GROUP", "FABRIC TYPE"], keepExtraColumns: true, aliases: { "OPERATION DESCRIPTION": ["OERATION DESCRIPTION"] } },
  { id: "bom", sheets: ["BOM"], columns: ["FABRIC TYPE", "Material Type", "Material Type Description", "Base quantity", "WEIGHT (Gram)", "Yarn Process Loss (%)", "Component Quantity (Kg) Including P/L"], keys: ["FABRIC TYPE", "Material Type", "Material Type Description"] }
];

// Old stored table ids -> current ids (1.0.76 migration). Tables not
// listed here and not in SAP_DATA_TABLES (lycraWhite, lycraBlack,
// buyerYarnPct, noteYarnPct, guides) are pruned by
// normalizeSapAssistantData.
var SAP_LEGACY_TABLE_IDS = {
  fibreTreatment: "finishTypeShortName",
  filamentType: "yarnType",
  buyerNames: "buyerShortNames"
};

// Guide sheets were REMOVED in 1.0.28 (user request, 2026-12-07): the
// sheets below are dropped BY NAME in parseSapAssistantGrids and can
// never enter storage, display, seed, template or download — not even
// via a later upload of the original file (which still HAS them; the
// file itself is never modified). "NOTE - YARN %" is the template-only
// sheet for the NOTE Yarn % table, which disappears with NOTE.
// To re-enable guides: restore the NOTE branch + the
// SAP_DROPPED_SHEET_NAMES branch + the unknown-sheet guide fallback in
// parseSapAssistantGrids, restore the noteYarnPct config in
// SAP_DATA_TABLES (and its SAP_SHEET_DISPLAY entry), and restore the
// "Guides" group in renderSapAssistantSheetList (both renderers).
// The guide helpers (parseSapGuideSheet, parseSapNotePvTable,
// sapGuideLineKey, sapGuideLineMatches) and the guide branches in
// mergeSapAssistantData / buildSapAssistantSheets /
// sapAssistantSheetPage are kept as the re-enable path — they are
// no-ops while no guides exist.
var SAP_DROPPED_SHEET_NAMES = [
  "NOTE", "NOTE - YARN %", "PRODUCATION REPORT", "ORDER SHEET",
  "GROUP CHANGE", "CULCALATION OF KP11", "DESCRIPTION CHANGE",
  "STOK CHACK", "CL20N", "CL24N",
  "CS15-SINGLE LEVLE WHERE", "MAIL",
  // Removed by user request (same drop-by-name pattern as the guides):
  // these never enter storage, display, seed, template or download.
  // "BOM" is NOT here any more: since 1.0.76 it is a real data table
  // (the old guide BOM sheet has no data header row, so it is skipped
  // by the header check instead).
  "YARN USE", "YARN COUNT WISE GSM",
  "LYCRA USE", "LYCRA USE - WHITE", "LYCRA USE - BLACK",
  "SAP PROCESS LOSS %", "BUYER NAME & SAP YARN %"
];

function normSapSheetName(value) {
  return String(value == null ? "" : value).replace(/^\uFEFF/, "").trim().toUpperCase().replace(/\s+/g, " ");
}

function normSapHeader(value) {
  return String(value == null ? "" : value).replace(/^\uFEFF/, "").trim().toUpperCase().replace(/[^A-Z0-9]+/g, "");
}

function sapCellText(value) {
  if (value === null || value === undefined) return "";
  if (value instanceof Date) {
    var d = String(value.getDate()).padStart(2, "0");
    var m = String(value.getMonth() + 1).padStart(2, "0");
    return d + "." + m + "." + value.getFullYear();
  }
  // Strip control characters (the source file has one: "EA4 DK SAPPHIRE\x02
  // CHILI OIL" in Yarn Color) — they are invisible garbage in the UI and
  // openpyxl refuses to write them into the template. Tab/newline/CR stay.
  return String(value).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, " ").trim();
}

function normKeyPart(value) {
  return sapCellText(value).toUpperCase().replace(/\s+/g, " ");
}

function sapTableKey(row, keyColumns) {
  return keyColumns.map(function (c) { return normKeyPart(row[c]); }).join("‖");
}

function rowIsBlank(row) {
  return !row.some(function (v) { return sapCellText(v) !== ""; });
}

function trimRowEnd(row) {
  var out = row.map(function (v) { return sapCellText(v); });
  while (out.length && out[out.length - 1] === "") out.pop();
  return out;
}

// Find the header row: first row (within the first 6) that contains the
// normalized first column AND at least one other expected column.
// Returns { headerIndex, headerMap: Map<canonicalCol, colIdx> } or null.
function findSapHeaderRow(matrix, columns, aliases) {
  var byNorm = new Map(columns.map(function (c) { return [normSapHeader(c), c]; }));
  Object.keys(aliases || {}).forEach(function (canon) {
    (aliases[canon] || []).forEach(function (alias) { byNorm.set(normSapHeader(alias), canon); });
  });
  for (var i = 0; i < Math.min(matrix.length, 6); i += 1) {
    var row = matrix[i] || [];
    var map = new Map();
    row.forEach(function (cell, idx) {
      var canon = byNorm.get(normSapHeader(cell));
      if (canon && !map.has(canon)) map.set(canon, idx);
    });
    if (map.has(columns[0]) && map.size >= 2) return { headerIndex: i, headerMap: map };
  }
  return null;
}

function columnLetter(idx) {
  var out = "";
  var n = idx;
  do {
    out = String.fromCharCode(65 + (n % 26)) + out;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return out;
}

function parseSapDataTable(matrix, config) {
  var found = findSapHeaderRow(matrix, config.columns, config.aliases);
  if (!found) return { ok: false, rows: [], columns: config.columns, message: "Could not find the header row for " + config.columns[0] + "." };
  var headerIndex = found.headerIndex;
  var headerMap = found.headerMap;
  var usedIdx = new Set(headerMap.values());
  var extraMap = new Map();
  if (config.keepExtraColumns) {
    // Extra columns with a real header (e.g. ROUTING's note columns).
    (matrix[headerIndex] || []).forEach(function (cell, idx) {
      var text = sapCellText(cell);
      if (text && !usedIdx.has(idx)) extraMap.set(idx, text);
    });
    // Columns whose header is blank but which hold values below.
    for (var r = headerIndex + 1; r < matrix.length; r += 1) {
      var row = matrix[r] || [];
      row.forEach(function (cell, idx) {
        if (sapCellText(cell) !== "" && !usedIdx.has(idx) && !extraMap.has(idx)) {
          extraMap.set(idx, "Column " + columnLetter(idx));
        }
      });
    }
  }
  var columns = config.columns.slice();
  extraMap.forEach(function (label) { if (columns.indexOf(label) < 0) columns.push(label); });
  var rows = [];
  for (var i = headerIndex + 1; i < matrix.length; i += 1) {
    var raw = matrix[i] || [];
    if (rowIsBlank(raw)) continue;
    var row = {};
    config.columns.forEach(function (col) {
      var idx = headerMap.get(col);
      row[col] = idx === undefined ? "" : sapCellText(raw[idx]);
    });
    extraMap.forEach(function (label, idx) { row[label] = sapCellText(raw[idx]); });
    // A repeated header row inside the sheet (section divider, e.g. yarn
    // count wise gsm repeats its header 11 times) is not a data row.
    if (config.columns.every(function (c) { return row[c] === c; })) continue;
    rows.push(row);
  }
  return { ok: true, rows: rows, columns: columns, message: "" };
}

// Filament type has NO header row: row 1 is a "for example" note, rows 2-5
// are NIM/LIM/SIM/HIM + full name + example. Positional columns.
function parseSapYarnTypeTable(matrix, config) {
  var rows = [];
  for (var i = 1; i < matrix.length; i += 1) {
    var raw = matrix[i] || [];
    if (rowIsBlank(raw)) continue;
    var row = {};
    config.columns.forEach(function (col, k) { row[col] = sapCellText(raw[k]); });
    if (!row.Code) continue;
    rows.push(row);
  }
  if (!rows.length) return { ok: false, rows: [], columns: config.columns, message: "No Filament type rows found." };
  return { ok: true, rows: rows, columns: config.columns, message: "" };
}

// Retained for the guide re-enable path (1.0.28): unused while guides
// are dropped (parseSapAssistantGrids skips guide sheets by name).
function parseSapGuideSheet(matrix) {
  var grid = matrix.map(function (row) { return trimRowEnd(row || []); });
  while (grid.length && grid[grid.length - 1].length === 0) grid.pop();
  return { ok: true, grid: grid, message: "" };
}

// sheets: [{ name, aoa }] in workbook order. Returns the parsed dataset:
// { tables: {id: {id, name, kind:"data", columns, rows}}, guides: {id: {id, name, kind:"guide", grid}}, sheetOrder: [ids], meta }
function parseSapAssistantGrids(sheets) {
  var tables = {};
  var guides = {};
  var sheetOrder = [];
  var skipped = [];
  var byId = function (id) { return SAP_DATA_TABLES.find(function (c) { return c.id === id; }); };
  var pushOrder = function (id) { if (sheetOrder.indexOf(id) < 0) sheetOrder.push(id); };

  sheets.forEach(function (sheet) {
    var name = sheet.name;
    var normName = normSapSheetName(name);
    var matrix = sheet.aoa || [];
    if (!matrix.length || !matrix.some(function (r) { return !rowIsBlank(r || []); })) { skipped.push(name); return; }

    // Guides were removed in 1.0.28 (user request): drop the 12 guide
    // sheets BY NAME — they never enter storage, display, seed,
    // template or download, and a later upload cannot re-add them.
    if (SAP_DROPPED_SHEET_NAMES.indexOf(normName) >= 0) { skipped.push(name); return; }

    var config = SAP_DATA_TABLES.find(function (c) { return c.sheets.indexOf(normName) >= 0; });
    if (config) {
      var parsedTable = config.headerless ? parseSapYarnTypeTable(matrix, config) : parseSapDataTable(matrix, config);
      if (!parsedTable.ok || !parsedTable.rows.length) { skipped.push(name); return; }
      tables[config.id] = { id: config.id, name: SAP_SHEET_DISPLAY[config.id], kind: "data", columns: parsedTable.columns, rows: parsedTable.rows };
      pushOrder(config.id);
      return;
    }

    // Unknown sheet: skipped, not kept as a guide — guides were removed
    // in 1.0.28, so no sheet may become a guide. The name is recorded
    // in meta.skippedSheets, so nothing is silently lost.
    skipped.push(name);
  });

  // Serial order is the user's table order, whatever order the sheets
  // appear in the uploaded workbook.
  sheetOrder.sort(function (a, b) {
    return SAP_DATA_TABLES.findIndex(function (c) { return c.id === a; }) - SAP_DATA_TABLES.findIndex(function (c) { return c.id === b; });
  });

  var meta = {
    sheetCount: sheets.length,
    parsedTables: Object.keys(tables).length,
    parsedGuides: Object.keys(guides).length,
    skippedSheets: skipped
  };
  if (!Object.values(tables).some(function (t) { return t.rows && t.rows.length; })) return { ok: false, message: "No SAP Assistant rows found — check the sheet names and headers. Nothing was changed." };
  return { ok: true, tables: tables, guides: guides, sheetOrder: sheetOrder, meta: meta, message: "" };
}

function sapRowEquals(a, b, columns) {
  return columns.every(function (c) { return sapCellText(a[c]) === sapCellText(b[c]); });
}

// Guide dedupe key: the row's non-empty cells joined. For NOTE the P-V
// block (cols 16+) is excluded — it lives in the noteYarnPct table, and
// including it would duplicate rows when the user edits the P-V values.
function sapGuideLineKey(row, sheetId) {
  var cells = (sheetId === "note" ? row.slice(0, 15) : row).map(function (v) { return sapCellText(v); }).filter(function (v) { return v !== ""; });
  return cells.join(" ‖ ");
}

// Prune/migrate a stored dataset to the current 7 tables (1.0.76):
// legacy ids move to their new ids, removed tables and guides are
// dropped, display names and column sets are reset to the config
// (Routing keeps its extra note columns), sheetOrder follows the
// user's serial order. Applied to existing data on every merge and to
// loaded seed/server data before display, so removed tables stop being
// served even before the next upload rewrites the stored master.
function normalizeSapAssistantData(input) {
  var data = { tables: {}, guides: {}, sheetOrder: [] };
  var src = input && typeof input === "object" ? input : {};
  var srcTables = src.tables || {};
  SAP_DATA_TABLES.forEach(function (config) {
    var table = srcTables[config.id];
    if (!table) {
      var legacyId = Object.keys(SAP_LEGACY_TABLE_IDS).find(function (k) { return SAP_LEGACY_TABLE_IDS[k] === config.id; });
      if (legacyId) table = srcTables[legacyId];
    }
    if (!table || !Array.isArray(table.rows)) return;
    var columns = config.columns.slice();
    if (config.keepExtraColumns) {
      (table.columns || []).forEach(function (col) { if (columns.indexOf(col) < 0) columns.push(col); });
    }
    data.tables[config.id] = {
      id: config.id,
      name: SAP_SHEET_DISPLAY[config.id],
      kind: "data",
      columns: columns,
      rows: table.rows.map(function (row) {
        var out = {};
        columns.forEach(function (col) { out[col] = sapCellText(row ? row[col] : ""); });
        return out;
      })
    };
    data.sheetOrder.push(config.id);
  });
  return data;
}

function emptySapData() {
  return { tables: {}, guides: {}, sheetOrder: [] };
}

// Merge uploaded data into existing data. Never deletes: a sheet missing
// from the uploaded file leaves the stored data untouched. Rows with a
// blank natural key are skipped and counted. Same file twice → 0 new.
function mergeSapAssistantData(existing, uploaded) {
  var data = normalizeSapAssistantData(existing && typeof existing === "object" ? JSON.parse(JSON.stringify(existing)) : emptySapData());
  var result = { sheets: [], totals: { added: 0, updated: 0, unchanged: 0, skipped: 0 } };
  var note = function (entry) {
    result.sheets.push(entry);
    result.totals.added += entry.added;
    result.totals.updated += entry.updated;
    result.totals.unchanged += entry.unchanged;
    result.totals.skipped += entry.skipped;
  };
  var pushOrder = function (id) { if (data.sheetOrder.indexOf(id) < 0) data.sheetOrder.push(id); };

  Object.keys(uploaded.tables || {}).forEach(function (tableId) {
    var table = uploaded.tables[tableId];
    var config = SAP_DATA_TABLES.find(function (c) { return c.id === table.id; });
    var keys = config ? config.keys : [table.columns[0]];
    var entry = { id: table.id, name: table.name, kind: "data", added: 0, updated: 0, unchanged: 0, skipped: 0 };
    var stored = data.tables[table.id];
    if (!stored) {
      var columns = table.columns.slice();
      data.tables[table.id] = { id: table.id, name: table.name, kind: "data", columns: columns, rows: [] };
      pushOrder(table.id);
    }
    var target = data.tables[table.id];
    table.columns.forEach(function (col) { if (target.columns.indexOf(col) < 0) target.columns.push(col); });
    var byKey = new Map();
    target.rows.forEach(function (row, idx) { byKey.set(sapTableKey(row, keys), idx); });
    // A key that appears twice in ONE upload (the source file has such
    // duplicates, e.g. Yarn Color) is merged only once: the first occurrence
    // is the authority (full blank-preserving update); later duplicates can
    // only fill a field that is still blank. Plain last-wins would make the
    // merge oscillate — conflicting duplicates flip the stored value on
    // every re-upload — and idempotency breaks.
    var seenThisUpload = new Set();
    table.rows.forEach(function (row) {
      var key = sapTableKey(row, keys);
      if (!key.replace(/‖/g, "").trim()) { entry.skipped += 1; return; }
      var at = byKey.get(key);
      if (at === undefined) {
        var fresh = {};
        target.columns.forEach(function (col) { fresh[col] = sapCellText(row[col]); });
        target.rows.push(fresh);
        byKey.set(key, target.rows.length - 1);
        seenThisUpload.add(key);
        entry.added += 1;
      } else if (!seenThisUpload.has(key)) {
        seenThisUpload.add(key);
        // Blank-preserving update: a non-blank incoming value overwrites,
        // a blank incoming value never erases an existing value. (The
        // source file has duplicate keys that differ only in Remarks, e.g.
        // Yarn Color V06/Napapijri/AVG has "VIOLET GOTHIC" once and blank
        // once — the meaningful value must survive.)
        var merged = Object.assign({}, target.rows[at]);
        target.columns.forEach(function (col) {
          var v = sapCellText(row[col]);
          if (v !== "") merged[col] = v;
        });
        if (sapRowEquals(target.rows[at], merged, target.columns)) {
          entry.unchanged += 1;
        } else {
          target.rows[at] = merged;
          entry.updated += 1;
        }
      } else {
        var mergedDup = Object.assign({}, target.rows[at]);
        var changed = false;
        target.columns.forEach(function (col) {
          var v = sapCellText(row[col]);
          if (v !== "" && target.rows[at][col] === "") { mergedDup[col] = v; changed = true; }
        });
        if (changed) { target.rows[at] = mergedDup; entry.updated += 1; }
        else entry.unchanged += 1;
      }
    });
    note(entry);
  });

  data.sheetOrder.sort(function (a, b) {
    return SAP_DATA_TABLES.findIndex(function (c) { return c.id === a; }) - SAP_DATA_TABLES.findIndex(function (c) { return c.id === b; });
  });

  Object.keys(uploaded.guides || {}).forEach(function (guideId) {
    var guide = uploaded.guides[guideId];
    var entry = { id: guide.id, name: guide.name, kind: "guide", added: 0, updated: 0, unchanged: 0, skipped: 0 };
    var stored = data.guides[guide.id];
    if (!stored) {
      data.guides[guide.id] = { id: guide.id, name: guide.name, kind: "guide", grid: [] };
      pushOrder(guide.id);
    }
    var target = data.guides[guide.id];
    // Multiset (count-based) dedupe: identical lines legitimately repeat
    // across different email templates in MAIL ("Dear sir,", "BEST REGARD",
    // "MD:Israil Hossain" ...), so a line is "unchanged" only while an
    // unconsumed stored copy of it remains; surplus copies are appended.
    var counts = new Map();
    target.grid.forEach(function (r) {
      var k = sapGuideLineKey(r, guide.id);
      if (k) counts.set(k, (counts.get(k) || 0) + 1);
    });
    guide.grid.forEach(function (row) {
      if (rowIsBlank(row)) return;
      var key = sapGuideLineKey(row, guide.id);
      if (!key) return;
      if ((counts.get(key) || 0) > 0) {
        counts.set(key, counts.get(key) - 1);
        entry.unchanged += 1;
        return;
      }
      // NOTE: do NOT add the new line to `counts` — a copy appended by this
      // very merge must not be "consumed" by a later occurrence of the same
      // line in the same upload, or repeated lines (MAIL) lose copies.
      target.grid.push(row.map(function (v) { return sapCellText(v); }));
      entry.added += 1;
    });
    note(entry);
  });

  return { data: data, result: result };
}

// Serialize the dataset back to workbook sheets [{name, aoa}] in display
// order (template layout: LYCRA USE split into WHITE / BLACK).
function buildSapAssistantSheets(input) {
  var data = normalizeSapAssistantData(input);
  var out = [];
  var order = data.sheetOrder;
  order.forEach(function (id) {
    var table = (data.tables || {})[id];
    if (table) {
      var aoa = [table.columns.map(function (c) { return c; })];
      table.rows.forEach(function (row) {
        aoa.push(table.columns.map(function (c) { return row[c] == null ? "" : row[c]; }));
      });
      out.push({ name: SAP_SHEET_DISPLAY[id] || table.name, aoa: aoa });
      return;
    }
    var guide = (data.guides || {})[id];
    if (guide) out.push({ name: guide.name, aoa: guide.grid.map(function (r) { return r.slice(); }) });
  });
  return out;
}

// Multi-term search — the SAME rule as Fabric Material Code
// (normalizedSearchText / searchValueMatches / searchTerms /
// rowMatchesQuery in the renderers, and api/materials.js): the query is
// split into terms (a "quoted phrase" stays one term) and a row matches
// only if EVERY term matches SOME column value (any column,
// case-insensitive substring; a pure-number term matches a pure-number
// cell only when equal, so "16001" does not match "160012").
function normalizedSearchText(value) {
  return String(value == null ? "" : value).trim().toLowerCase().replace(/\s+/g, " ");
}

function searchValueMatches(value, query) {
  var text = normalizedSearchText(value);
  var term = normalizedSearchText(query);
  if (!term) return true;
  if (/^\d+(?:\.\d+)?$/.test(term)) {
    var compactNumber = text.replace(/,/g, "");
    if (/^\d+(?:\.\d+)?$/.test(compactNumber)) return compactNumber === term;
    var escaped = term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp("(^|[^0-9.])" + escaped + "([^0-9.]|$)").test(text);
  }
  return text.indexOf(term) >= 0
    || text.replace(/\s+/g, "").indexOf(term.replace(/\s+/g, "")) >= 0;
}

function searchTerms(query) {
  var terms = [];
  var expression = /"([^"]+)"|(\S+)/g;
  var match;
  while ((match = expression.exec(String(query || ""))) !== null) {
    var term = normalizedSearchText(match[1] || match[2]);
    if (term) terms.push(term);
  }
  return terms;
}

function sapRowMatches(row, columns, query) {
  var terms = searchTerms(query);
  if (!terms.length) return true;
  return terms.every(function (term) {
    return columns.some(function (c) { return searchValueMatches(row[c], term); });
  });
}

function sapGuideLineMatches(row, query) {
  var terms = searchTerms(query);
  if (!terms.length) return true;
  return terms.every(function (term) {
    return row.some(function (v) { return searchValueMatches(v, term); });
  });
}

// One page of a sheet for the UI: data tables are filtered across all
// columns (case-insensitive substring), guides across their lines. The
// Yarn Color table has 8,853 rows — the renderer never receives them all.
function sapAssistantSheetPage(input, id, query, page, pageSize) {
  var data = normalizeSapAssistantData(input);
  var size = Math.min(200, Math.max(10, Number(pageSize) || 100));
  var table = (data.tables || {})[id];
  var guide = (data.guides || {})[id];
  if (table) {
    var q = String(query || "").trim().toLowerCase();
    var rows = q ? table.rows.filter(function (r) { return sapRowMatches(r, table.columns, q); }) : table.rows;
    var total = rows.length;
    var pageCount = Math.max(1, Math.ceil(total / size));
    var p = Math.min(Math.max(1, Number(page) || 1), pageCount);
    return { id: id, name: table.name, kind: "data", columns: table.columns, rows: rows.slice((p - 1) * size, p * size), total: total, page: p, pageCount: pageCount, pageSize: size };
  }
  if (guide) {
    var q2 = String(query || "").trim().toLowerCase();
    var lines = q2 ? guide.grid.filter(function (r) { return sapGuideLineMatches(r, q2); }) : guide.grid;
    var total2 = lines.length;
    var pageCount2 = Math.max(1, Math.ceil(total2 / size));
    var p2 = Math.min(Math.max(1, Number(page) || 1), pageCount2);
    return { id: id, name: guide.name, kind: "guide", columns: [], rows: lines.slice((p2 - 1) * size, p2 * size), total: total2, page: p2, pageCount: pageCount2, pageSize: size };
  }
  return null;
}// SAP-ASSISTANT-ENGINE-END
// Knitting Team engine (1.0.29). SAME logic as manpower-engine-web.js
// (ES5 source) and manpower-engine-proto.mjs — keep the three in sync.
// Auto-inlined from manpower-engine-web.js; edit that file and re-inline.
// MANPOWER-ENGINE-START
// Knitting Team engine — WEB copy (ES5 style, like the rest of web-erp.js).
// SAME logic as manpower-engine-proto.mjs and the block in
// desktop-client/main.cjs — keep the three in sync. This file is the
// editable source for the web copy: after editing, inline it into
// web/web-erp.js between the MANPOWER-ENGINE markers (strip the
// module.exports line at the bottom) and re-run
// test-manpower-engine-web.mjs.
// (Node test hook only; the browser never loads this file directly.)
//
// SALARY — PER YEAR (1.0.30): the salary in the file (column N) is the
// 2026 salary, and column O ("Sellary years") says which year it is.
// Stored as salaryByYear { "2026": value }; `salary` is the latest
// year's value (derived) and `salaryYears` the latest year. A 2027 file
// adds salaryByYear["2027"] without erasing 2026. ZBOM-managed masters
// write one "Salary YYYY" column per year. The web NEVER carries salary
// — the seed is built salary-free (build-manpower-seed.mjs) and uploads
// merge into an in-memory store that strips salary on parse. The engine
// keeps salary fields only so the desktop and web parsers stay identical;
// the web session never stores them (see mpSeedToData / uploadManpowerFile
// in web-erp.js).
//
// SEARCH (1.0.30): ID (exact or prefix) or NAME (partial,
// case-insensitive) only — nothing else.

var MP_HEADER_COLUMNS = [
  "ID", "EMPLOYEE NAME", "DESIGNATION", "DEPARTMENT", "WORK LOCATION",
  "Floor", "Supervisor", "Work Place", "shift", "JOINING DATE",
  "Sellary", "Sellary years", "Phone number"
];

var MP_HEADER_ALIASES = {
  ID: ["EMPLOYEE ID"],
  Serial: ["SERIAL", "SECTION"],
  Group: ["GROUP"],
  "Job Description": ["JOB DESCRIPTION", "JOBDESCRIPTION"],
  "EMPLOYEE NAME": ["NAME"],
  "WORK LOCATION": ["LOCATION"],
  "JOINING DATE": ["JOINING", "DATE OF JOINING"],
  Qualification: ["QUALIFICATION", "EDUCATION"],
  "DATE OF BIRTH": ["DATE OF BIRTH", "DOB", "BIRTH DATE"],
  Sellary: ["SALARY"],
  "Phone number": ["PHONE", "MOBILE NUMBER"],
  "IP Number": ["IP NUMBER", "IP", "TELEPHONE NUMBER", "TELEPHONE", "EXTENSION"],
  SOP: ["SOP"],
  Photo: ["PHOTO", "PHOTO DATA"],
  "Team Head": ["TEAM HEAD", "TEAMHEAD"],
  Email: ["EMAIL", "E-MAIL", "EMAIL ADDRESS", "MAIL"],
  "Off Day": ["OFF DAY", "OFFDAY", "WEEKLY OFF", "HOLIDAY"],
  FloorAll: ["FLOOR / ALL", "FLOOR ALL", "TEAM FLOOR", "FLOORALL"],
  "Photo Updated At": ["PHOTO UPDATED AT"]
};

// Person photo (1.0.102): small data URL in the Knitting Team master (Photo
// column), travels with master sync. Cap keeps it inside Excel's
// 32,767-char cell limit; anything else is dropped, never stored.
function validMpPhoto(value) {
  var text = typeof value === "string" ? value.trim() : "";
  return text.length <= 32000 && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(text) ? text : "";
}

var MP_SHIFT_MAP = {
  shift: "Shift", "#n/a": "", "n/a": "", relaver: "Relaver", general: "General",
  shifting: "Shifting", "a shift": "A shift", "c shift": "C shift",
  "b shift fixt": "B Shift Fixed", "b shift fixed": "B Shift Fixed"
};

function mpPad2(n) {
  var s = String(n);
  return s.length < 2 ? "0" + s : s;
}

function mpCellText(value) {
  if (value === null || value === undefined) return "";
  if (value instanceof Date) {
    return mpPad2(value.getDate()) + "." + mpPad2(value.getMonth() + 1) + "." + value.getFullYear();
  }
  return String(value).replace(/[\u00A0\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, " ").trim();
}

function normMpText(value) {
  return mpCellText(value).toUpperCase().replace(/\s+/g, " ");
}

function normMpHeader(value) {
  return mpCellText(value).toUpperCase().replace(/[^A-Z0-9]+/g, "");
}

// Supervisor name matching (1.0.44): EXACT match only. The J value,
// trimmed, must equal an employee's name exactly. No "Md." stripping,
// no token prefix/suffix matching, no guessing — the old fuzzy matcher
// attached people to the wrong supervisor. A J value that matches
// nobody is shown as plain text, never linked.

function cleanMpShift(value) {
  var raw = mpCellText(value);
  if (!raw) return "";
  if (raw === "B Shift") return "B Shift";
  if (raw.toLowerCase() === "b shift") return "B shift";
  var mapped = MP_SHIFT_MAP[raw.toLowerCase()];
  return mapped !== undefined ? mapped : raw;
}
// Shift rotation (user 2026-12-24, direction corrected same night):
// Excel SHIFT = shift from 1 Jan 2027; A/B/C rotate A->C->B->A on
// 1, 8, 16, 24 each month. General, fixed B,
// Relaver and Shifting never change. Earlier dates count backwards.
function mpShiftPeriod(date) {
  var d = date instanceof Date ? date : new Date(date || Date.now());
  var bucket = d.getDate() < 8 ? 0 : d.getDate() < 16 ? 1 : d.getDate() < 24 ? 2 : 3;
  return (d.getFullYear() * 12 + d.getMonth()) * 4 + bucket;
}
function mpCurrentShift(baseShift, date) {
  var base = cleanMpShift(baseShift);
  var m = base.match(/^([ABC]) shift$/);
  if (!m) return base;
  var letters = ["A", "C", "B"];
  var diff = mpShiftPeriod(date) - mpShiftPeriod(new Date(2027, 0, 1));
  return letters[(((letters.indexOf(m[1]) + diff) % 3) + 3) % 3] + " shift";
}
function mpNextShiftChange(date) {
  var d = date instanceof Date ? new Date(date) : new Date(date || Date.now());
  var day = d.getDate();
  var next = day < 8 ? new Date(d.getFullYear(), d.getMonth(), 8)
    : day < 16 ? new Date(d.getFullYear(), d.getMonth(), 16)
    : day < 24 ? new Date(d.getFullYear(), d.getMonth(), 24)
    : new Date(d.getFullYear(), d.getMonth() + 1, 1);
  return next.getFullYear() + "-" + mpPad2(next.getMonth() + 1) + "-" + mpPad2(next.getDate());
}
function mpWithCurrentShift(row, date) {
  if (!row) return row;
  var copy = Object.assign({}, row);
  copy.baseShift = cleanMpShift(row.baseShift || row.shift);
  copy.shift = mpCurrentShift(copy.baseShift, date);
  copy.nextShiftChange = /^[ABC] shift$/.test(copy.baseShift) ? mpNextShiftChange(date) : "";
  copy.offDay = mpCleanOffDay(row.offDay);
  var duty = mpTodayDuty(copy, date);
  copy.todayDutyKey = duty.key; copy.todayDutyLabel = duty.label; copy.todayWeekday = duty.today;
  return copy;
}

var MP_WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
function mpOffDayList(value) {
  return mpCellText(value).split(/[,/&+]|\band\b/i).map((v) => {
    const t = v.trim().toLowerCase();
    return MP_WEEKDAYS.find((d) => d.toLowerCase() === t || d.slice(0, 3).toLowerCase() === t) || "";
  }).filter(Boolean);
}
function mpCleanOffDay(value) {
  const list = mpOffDayList(value);
  return list.length ? list.filter(function (v, i) { return list.indexOf(v) === i; }).join(", ") : mpCellText(value);
}
// Today duty/off (user 2026-12-26): the Excel OFF DAY weekday decides.
// Blank OFF DAY is never guessed — it shows "Off Day not set".
// Known duty times only: General 7:30 AM-4:30 PM, B 2:00-10:00 PM
// (user 2026-12-24); A/C times were not given, so none is shown.
function mpTodayDuty(row, date) {
  const d = date instanceof Date ? date : new Date(date || Date.now());
  const today = MP_WEEKDAYS[d.getDay()];
  const offDays = mpOffDayList(row && row.offDay);
  const offDay = mpCleanOffDay(row && row.offDay);
  if (!offDays.length) return { key: "not-set", today, offDay, label: "Off Day not set" };
  if (offDays.includes(today)) return { key: "off", today, offDay, label: `Today Off Day (${today})` };
  const shift = mpCurrentShift(row && (row.baseShift || row.shift), d);
  const time = shift === "General" ? "7:30 AM\u20134:30 PM" : /^(B shift|B Shift|B Shift Fixed)$/.test(shift) ? "2:00 PM\u201310:00 PM" : "";
  return { key: "duty", today, offDay, label: `Today Duty${shift ? " \u00b7 " + shift : ""}${time ? " \u00b7 " + time : ""} \u00b7 Off Day ${offDay}` };
}
function mpFloorAllOf(row) {
  var v = String((row && row.floorAll) || "").trim();
  if (v) return v;
  var f = String((row && row.floor) || "").trim();
  return f === "Unit-1" ? "Floor 1" : f === "Unit-2" ? "Floor 2" : f === "Unit-3" ? "Floor 3" : /^flat/i.test(f) ? "COLLAR" : "";
}


function mpTodayShiftCategory(baseShift, date) {
  var cur = mpCurrentShift(baseShift, date);
  if (cur === "B Shift" || cur === "B Shift Fixed") return "Fixed B";
  return cur || "No shift";
}
function mpFloorAllLabel(row) {
  var fa = mpFloorAllOf(row);
  if (fa === "Floor 1") return "Unit-1";
  if (fa === "Floor 2") return "Unit-2";
  if (fa === "Floor 3") return "Unit-3";
  if (fa === "COLLAR") return "Flat Knitting";
  if (fa === "ALL") return "ALL";
  return fa || String((row && row.floor) || "").trim() || "Unclassified";
}

function mpJoiningDate(value) {
  // A joining date is a CALENDAR date (no time component): the parsed
  // value must equal the date Excel shows, in EVERY timezone.
  //
  // SheetJS (cellDates: true) builds the Date from the Excel serial
  // using LOCAL time components: the local time lands within ~1 minute
  // of midnight on the intended date (verified on the real file:
  // UTC 00:00:00, Dhaka 23:59:40 the day before, UTC+14 00:00:20,
  // UTC-11 00:00:48 — a float-precision quirk). Taking the local date
  // directly is one day early in Dhaka; taking UTC components is one
  // day early in UTC+12..+14. Shifting 12h forward puts the time near
  // local noon on the intended date in every timezone, so local
  // getters then give the date Excel shows. (1.0.31: before this, a
  // Dhaka upload "updated" all 573 joining dates to one day early —
  // W6 failed 23/24 — real data corruption on upload, not just a
  // wrong report.)
  if (value instanceof Date && !isNaN(value.getTime())) {
    var shifted = new Date(value.getTime() + 12 * 60 * 60 * 1000);
    return shifted.getFullYear() + "-" + mpPad2(shifted.getMonth() + 1) + "-" + mpPad2(shifted.getDate());
  }
  // A NUMBER is an Excel serial (e.g. 39212 = 2007-05-10): convert
  // arithmetically to a UTC date. 25569 = days from 1899-12-30 (the
  // Excel epoch, including the phantom 1900-02-29) to 1970-01-01.
  // Timezone-free. The range guard keeps non-date numbers on the text
  // path (joining serials here are ~37000–46000).
  if (typeof value === "number" && isFinite(value) && value >= 20000 && value < 100000) {
    var day = new Date(Math.round((value - 25569) * 86400 * 1000));
    return day.getUTCFullYear() + "-" + mpPad2(day.getUTCMonth() + 1) + "-" + mpPad2(day.getUTCDate());
  }
  var text = mpCellText(value);
  if (!text) return "";
  var iso = text.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return iso[1] + "-" + iso[2] + "-" + iso[3];
  var dmy = text.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/);
  if (dmy) return dmy[3] + "-" + mpPad2(dmy[2]) + "-" + mpPad2(dmy[1]);
  var mon = text.match(/^(\d{1,2})-([A-Za-z]{3,9})-(\d{2,4})$/);
  if (mon) {
    var months = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
    var m = months[mon[2].slice(0, 3).toLowerCase()];
    if (m) {
      var y = Number(mon[3]);
      if (y < 100) y += y < 70 ? 2000 : 1900;
      return y + "-" + mpPad2(m) + "-" + mpPad2(mon[1]);
    }
  }
  return text;
}

function mpSalaryNumber(value) {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "number" && isFinite(value)) return value;
  var n = Number(String(value).replace(/[^0-9.]/g, ""));
  return isFinite(n) && String(value).replace(/[^0-9]/g, "") !== "" ? n : null;
}

// The salary year: the first 4-digit year in the cell ("2026", 2026).
function mpSalaryYear(value) {
  var m = mpCellText(value).match(/(\d{4})/);
  return m ? m[1] : "";
}

// Latest year in a salaryByYear map ("" when there is no salary).
function latestManpowerSalaryYear(salaryByYear) {
  var years = Object.keys(salaryByYear || {}).filter(function (y) { return /^\d{4}$/.test(y); }).sort();
  return years.length ? years[years.length - 1] : "";
}

// Sorted unique salary years across rows (["2026"], later ["2026","2027"]).
function manpowerSalaryYears(rows) {
  var years = {};
  (Array.isArray(rows) ? rows : []).forEach(function (r) {
    Object.keys((r && r.salaryByYear) || {}).forEach(function (y) { if (/^\d{4}$/.test(y)) years[y] = true; });
  });
  return Object.keys(years).sort();
}

function findManpowerHeaderRow(matrix) {
  var byNorm = new Map(MP_HEADER_COLUMNS.map(function (c) { return [normMpHeader(c), c]; }));
  Object.keys(MP_HEADER_ALIASES).forEach(function (canon) {
    MP_HEADER_ALIASES[canon].forEach(function (alias) { byNorm.set(normMpHeader(alias), canon); });
  });
  for (var i = 0; i < Math.min(matrix.length, 6); i += 1) {
    var row = matrix[i] || [];
    var map = new Map();
    var salaryYearColumns = new Map();
    row.forEach(function (cell, idx) {
      var canon = byNorm.get(normMpHeader(cell));
      if (canon && !map.has(canon)) map.set(canon, idx);
      var yearMatch = normMpHeader(cell).match(/^SALARY(\d{4})$/);
      if (yearMatch && !salaryYearColumns.has(yearMatch[1])) salaryYearColumns.set(yearMatch[1], idx);
    });
    if (map.has("EMPLOYEE NAME") && map.has("ID") && map.size >= 4) {
      return { headerIndex: i, headerMap: map, salaryYearColumns: salaryYearColumns };
    }
  }
  return null;
}

function mpRowFromCells(cells, headerMap, salaryYearColumns, defaultYear) {
  var at = function (canon) {
    var idx = headerMap.get(canon);
    return idx === undefined ? "" : mpCellText(cells[idx]);
  };
  var workLocationIdx = headerMap.get("WORK LOCATION");
  var floorIdx = headerMap.get("Floor");
  var hasTeamHeadCol = headerMap.has("Team Head");
  var serial = headerMap.has("Serial") ? at("Serial")
    : hasTeamHeadCol ? undefined
    : workLocationIdx !== undefined && cells[workLocationIdx + 1] !== undefined
      ? mpCellText(cells[workLocationIdx + 1]) : "";
  var section = serial || "";
  var teamHead = hasTeamHeadCol
    ? /team\s*head|head of department|^head$|^yes$|^true$|^1$/i.test(at("Team Head")) : undefined;
  var group = headerMap.has("Group") ? at("Group")
    : floorIdx !== undefined && cells[floorIdx + 1] !== undefined
      ? mpCellText(cells[floorIdx + 1]) : "";
  var supervisorRaw = at("Supervisor");
  var supervisor = supervisorRaw === "0" || supervisorRaw.toUpperCase() === "#N/A" ? "" : supervisorRaw;
  // Salary, per year (1.0.30). A "Salary YYYY" column gives that year's
  // amount directly. Otherwise the legacy columns: N ("Sellary") is the
  // amount and O ("Sellary years") is its year; a row with an amount but
  // a blank/invalid year takes the file's modal year (defaultYear).
  var salaryByYear = {};
  var addSalary = function (year, value) {
    var amount = mpSalaryNumber(value);
    var y = mpSalaryYear(year);
    if (amount !== null && y) salaryByYear[y] = amount;
  };
  (salaryYearColumns || new Map()).forEach(function (idx, year) { addSalary(year, cells[idx]); });
  var legacySalary = mpSalaryNumber(cells[headerMap.get("Sellary")]);
  if (legacySalary !== null) {
    var year = mpSalaryYear(at("Sellary years")) || defaultYear || "2026";
    if (!salaryByYear[year]) salaryByYear[year] = legacySalary;
  }
  var latestYear = latestManpowerSalaryYear(salaryByYear);
  var joiningIdx = headerMap.get("JOINING DATE");
  var row = {
    id: at("ID"),
    name: at("EMPLOYEE NAME"),
    designation: at("DESIGNATION"),
    department: /circu+l+ar knitting/i.test(at("DEPARTMENT")) ? "Knitting" : at("DEPARTMENT"),
    workLocation: at("WORK LOCATION"),
    section: section,
    floor: at("Floor"), floorAll: at("FloorAll"),
    group: group,
    supervisor: supervisor,
    workPlace: at("Work Place"),
    shift: cleanMpShift(at("shift")),
    joiningDate: mpJoiningDate(joiningIdx === undefined ? "" : cells[joiningIdx]),
    qualification: at("Qualification"),
    dateOfBirth: mpJoiningDate(headerMap.get("DATE OF BIRTH") === undefined ? (headerMap.get("Date of Birth") === undefined ? "" : cells[headerMap.get("Date of Birth")]) : cells[headerMap.get("DATE OF BIRTH")]),
    salary: latestYear ? salaryByYear[latestYear] : null,
    salaryYears: latestYear,
    salaryByYear: salaryByYear,
    phone: at("Phone number"),
    ipNumber: at("IP Number"),
    email: at("Email"),
    jobDescription: at("Job Description"),
    sop: at("SOP")
  };
  // Photo key only when the file has a Photo column: blank cell in a
  // ZBOM master = removed; old upload without the column never erases.
  if (serial !== undefined) row.serial = serial;
  if (teamHead !== undefined) row.teamHead = teamHead;
  if (headerMap.has("Off Day")) row.offDay = mpCleanOffDay(at("Off Day"));
  if (headerMap.has("Photo")) { row.photo = validMpPhoto(at("Photo")); row.photoUpdatedAt = at("Photo Updated At") || ""; }
  return row;
}

function parseManpowerGrids(grids) {
  var list = Array.isArray(grids) ? grids : [];
  var found = null;
  for (var s = 0; s < list.length; s += 1) {
    var sheet = list[s];
    var matrix = sheet && Array.isArray(sheet.aoa) ? sheet.aoa : [];
    var header = findManpowerHeaderRow(matrix);
    if (header) { found = { name: sheet.name, matrix: matrix, header: header }; break; }
  }
  if (!found) {
    return { ok: false, message: "No manpower table found. The file needs the columns ID, EMPLOYEE NAME, DESIGNATION, DEPARTMENT and WORK LOCATION.", rows: [], meta: {} };
  }
  // The salary year for rows whose O cell is blank: the file's modal
  // valid year (2026 in the file the user gave).
  var yearIdx = found.header.headerMap.get("Sellary years");
  var yearCounts = {};
  if (yearIdx !== undefined) {
    for (var i = found.header.headerIndex + 1; i < found.matrix.length; i += 1) {
      var y = mpSalaryYear((found.matrix[i] || [])[yearIdx]);
      if (y) yearCounts[y] = (yearCounts[y] || 0) + 1;
    }
  }
  var defaultYear = Object.keys(yearCounts).sort(function (a, b) { return yearCounts[b] - yearCounts[a] || (a > b ? -1 : 1); })[0] || "2026";
  // Floor/ALL column (user file column W) has a BLANK header, so it
  // cannot be found by header name - and columns may be shuffled
  // (user 2026-12-26: header exact, column order may change), so its
  // old fixed position must not be trusted either. Identify it by its
  // values instead: an unmapped column whose non-blank cells are
  // (almost) all ALL / Floor 1-3 / COLLAR.
  if (!found.header.headerMap.has("FloorAll")) {
    var mappedCols = {};
    found.header.headerMap.forEach(function (idx) { mappedCols[idx] = 1; });
    var headerRow = found.matrix[found.header.headerIndex] || [];
    var bestIdx = -1, bestMatches = 0;
    for (var c = 0; c < headerRow.length; c += 1) {
      if (mappedCols[c] || mpCellText(headerRow[c])) continue;
      var matches = 0, nonBlank = 0;
      for (var r = found.header.headerIndex + 1; r < found.matrix.length; r += 1) {
        var v = mpCellText((found.matrix[r] || [])[c]);
        if (!v) continue;
        nonBlank += 1;
        if (/^(ALL|Floor [123]|COLLAR)$/i.test(v)) matches += 1;
      }
      if (matches >= 10 && matches >= nonBlank * 0.8 && matches > bestMatches) { bestIdx = c; bestMatches = matches; }
    }
    if (bestIdx >= 0) found.header.headerMap.set("FloorAll", bestIdx);
  }
  var rows = [];
  var skipped = 0;
  for (var j = found.header.headerIndex + 1; j < found.matrix.length; j += 1) {
    var cells = found.matrix[j] || [];
    var anyText = cells.some(function (v) { return mpCellText(v) !== ""; });
    if (!anyText) continue;
    var person = mpRowFromCells(cells, found.header.headerMap, found.header.salaryYearColumns, defaultYear);
    if (!person.name) { skipped += 1; continue; } // ID may be pending (e.g. new Department Head 2026-12-21)
    if (!person.department) person.department = /^flat/i.test(person.floor) ? "Flat Knitting" : "Knitting";
    person.sl = rows.length + 1;
    rows.push(person);
  }
  return {
    ok: true,
    rows: rows,
    meta: { sheetName: found.name, rowCount: rows.length, skippedRows: skipped }
  };
}

function emptyManpowerData() {
  return { rows: [], meta: { sourceFile: null, updatedAt: null } };
}

function mpPersonKey(person) {
  var id = normMpText(person ? person.id : "");
  if (id) return id;
  var name = normMpText(person ? person.name : "");
  return name ? "name:" + name : "";
}

function mpFieldChanged(oldValue, newValue) {
  return normMpText(oldValue) !== normMpText(newValue);
}

function mergeManpowerData(existing, uploaded) {
  var base = existing && Array.isArray(existing.rows) ? existing.rows : [];
  // Copy rows WITHOUT materializing an empty salaryByYear: a row with no
  // salary years carries no salary keys at all. (The web seed stores rows
  // that way — salary stripped at build time — and the web contract is
  // "salary never included anywhere", so the merged session must not
  // grow empty salary fields either.)
  var rows = base.map(function (r) {
    var copy = {};
    Object.keys(r).forEach(function (k) { copy[k] = r[k]; });
    var years = {};
    Object.keys(r.salaryByYear || {}).forEach(function (y) { years[y] = r.salaryByYear[y]; });
    if (Object.keys(years).length) copy.salaryByYear = years;
    else delete copy.salaryByYear;
    return copy;
  });
  var byKey = new Map(rows.map(function (r) { return [mpPersonKey(r), r]; }));
  var totals = { added: 0, updated: 0, unchanged: 0, skipped: 0 };
  var fields = ["name", "designation", "department", "workLocation", "floor", "floorAll", "group", "workPlace", "shift", "joiningDate", "qualification", "dateOfBirth", "offDay", "phone", "ipNumber", "email", "jobDescription", "sop"];
  (uploaded && uploaded.rows || []).forEach(function (incoming) {
    var key = mpPersonKey(incoming);
    if (!key) { totals.skipped += 1; return; }
    var current = byKey.get(key);
    if (!current) {
      var person = {};
      Object.keys(incoming).forEach(function (k) { person[k] = incoming[k]; });
      var newYears = {};
      Object.keys(incoming.salaryByYear || {}).forEach(function (y) { newYears[y] = incoming.salaryByYear[y]; });
      if (Object.keys(newYears).length) person.salaryByYear = newYears;
      else delete person.salaryByYear;
      if ("photo" in person) person.photo = validMpPhoto(person.photo);
      person.sl = rows.length + 1;
      rows.push(person);
      byKey.set(key, person);
      totals.added += 1;
      return;
    }
    var changed = false;
    // Supervisor (column J) is authoritative and wholesale-replaced,
    // INCLUDING blank incoming (blank J = no supervisor). Every other
    // field below keeps "blank never erases".
    if ((current.supervisor || "") !== (incoming.supervisor || "")) {
      current.supervisor = incoming.supervisor || "";
      changed = true;
    }
    // Serial (column G, 1.0.104): ordering-only, latest upload wins
    // wholesale (blank included); file order follows latest upload.
    if (Object.prototype.hasOwnProperty.call(incoming, "serial")) {
      var nextSerial = incoming.serial || "";
      if ((current.serial || "") !== nextSerial) { current.serial = nextSerial; current.section = nextSerial; changed = true; }
    }
    if (Object.prototype.hasOwnProperty.call(incoming, "teamHead")) {
      var nextHead = !!incoming.teamHead;
      if (!!current.teamHead !== nextHead) { current.teamHead = nextHead; changed = true; }
    }
    if (isFinite(Number(incoming.sl)) && Number(incoming.sl) > 0) current.sl = Number(incoming.sl);
    fields.forEach(function (field) {
      var next = incoming[field];
      if (next === "" || next === null || next === undefined) return;
      if (mpFieldChanged(current[field], next)) { current[field] = next; changed = true; }
    });
    // Photo (1.0.102): explicit key replaces wholesale, blank included
    // (removal propagates); absent key leaves the photo untouched.
    if (Object.prototype.hasOwnProperty.call(incoming, "photo")) {
      var nextPhoto = validMpPhoto(incoming.photo);
      var nextTs = String(incoming.photoUpdatedAt || "");
      var curTs = String(current.photoUpdatedAt || "");
      if (!nextTs || !curTs || nextTs >= curTs) {
        if ((current.photo || "") !== nextPhoto) { current.photo = nextPhoto; changed = true; }
        if (nextTs && curTs !== nextTs) { current.photoUpdatedAt = nextTs; changed = true; }
      }
    }
    // Salary, per year: an incoming year value overwrites that year only;
    // a missing year never erases an existing year.
    var incomingYears = incoming.salaryByYear && typeof incoming.salaryByYear === "object" ? incoming.salaryByYear : {};
    Object.keys(incomingYears).forEach(function (year) {
      var next = incomingYears[year];
      if (next === null || next === undefined || next === "") return;
      if (!current.salaryByYear || typeof current.salaryByYear !== "object") current.salaryByYear = {};
      if (current.salaryByYear[year] !== next) { current.salaryByYear[year] = next; changed = true; }
    });
    if (Object.keys(incomingYears).length === 0 && incoming.salary !== null && incoming.salary !== undefined && incoming.salary !== "") {
      var y = mpSalaryYear(incoming.salaryYears);
      if (y) {
        if (!current.salaryByYear || typeof current.salaryByYear !== "object") current.salaryByYear = {};
        if (current.salaryByYear[y] !== incoming.salary) { current.salaryByYear[y] = incoming.salary; changed = true; }
      }
    }
    // Derived conveniences, always kept in sync with salaryByYear.
    // Absent counts as null: the web seed stores rows with NO salary
    // keys, so re-merging the same file must not count "undefined
    // became null" as an update (W6: 0 new · 573 updated · 0 unchanged
    // was this bug — the merge logic, not a stale cache).
    var latest = latestManpowerSalaryYear(current.salaryByYear);
    var derivedSalary = latest ? current.salaryByYear[latest] : null;
    if ((current.salary === null || current.salary === undefined ? null : current.salary) !== derivedSalary) { current.salary = derivedSalary; changed = true; }
    if ((current.salaryYears || "") !== latest) { current.salaryYears = latest; changed = true; }
    totals[changed ? "updated" : "unchanged"] += 1;
  });
  return { data: { rows: rows, meta: (existing && existing.meta) || emptyManpowerData().meta }, result: { totals: totals } };
}


// Complete replacement (1.0.115, user spec 2026-12-17): the uploaded
// Excel is the master source. Employees/teams absent from the file are
// REMOVED from the directory, new ones added, same Employee ID updates
// in place (never a duplicate). Photos and admin-written SOP/Job
// Description (and IP/Email when the file cell is blank) are preserved
// so a replace never loses them; every other field takes the file
// value wholesale, blank included. Login accounts/permissions/audit
// live outside this data and are untouched.
function manpowerReplacePreview(existing, uploaded) {
  var base = existing && Array.isArray(existing.rows) ? existing.rows : [];
  var incoming = uploaded && Array.isArray(uploaded.rows) ? uploaded.rows : [];
  var baseByKey = {};
  base.forEach(function (r) { baseByKey[mpPersonKey(r)] = r; });
  var seen = {};
  var totals = { added: 0, updated: 0, unchanged: 0, removed: 0, skipped: 0, duplicates: 0 };
  var removedNames = [];
  var fields = ["name", "designation", "department", "workLocation", "floor", "group", "supervisor", "workPlace", "shift", "joiningDate", "qualification", "dateOfBirth", "offDay", "phone", "floorAll", "email", "ipNumber"];
  incoming.forEach(function (row) {
    var key = mpPersonKey(row);
    if (!key || !row.name) { totals.skipped += 1; return; }
    if (seen[key]) { totals.duplicates += 1; return; }
    seen[key] = 1;
    var cur = baseByKey[key];
    if (!cur) { totals.added += 1; return; }
    var changed = fields.some(function (f) { return mpFieldChanged(cur[f], row[f]); })
      || (!!cur.teamHead !== !!row.teamHead && Object.prototype.hasOwnProperty.call(row, "teamHead"));
    totals[changed ? "updated" : "unchanged"] += 1;
  });
  base.forEach(function (r) {
    if (!seen[mpPersonKey(r)]) { totals.removed += 1; if (removedNames.length < 10) removedNames.push((r.name || "") + " (" + r.id + ")"); }
  });
  return { totals: totals, removedNames: removedNames, total: Object.keys(seen).length };
}
function replaceManpowerData(existing, uploaded) {
  var base = existing && Array.isArray(existing.rows) ? existing.rows : [];
  var baseByKey = {};
  base.forEach(function (r) { baseByKey[mpPersonKey(r)] = r; });
  var preview = manpowerReplacePreview(existing, uploaded);
  var seen = {};
  var rows = [];
  (uploaded && uploaded.rows || []).forEach(function (incoming) {
    var key = mpPersonKey(incoming);
    if (!key || !incoming.name || seen[key]) return;
    seen[key] = 1;
    var person = {};
    Object.keys(incoming).forEach(function (k) { person[k] = incoming[k]; });
    var cur = baseByKey[key];
    if (cur) {
      if (!validMpPhoto(person.photo) && validMpPhoto(cur.photo)) {
        person.photo = cur.photo; person.photoUpdatedAt = cur.photoUpdatedAt || "";
      }
      ["sop", "jobDescription", "ipNumber", "email", "phone", "qualification", "dateOfBirth", "workLocation", "offDay"].forEach(function (f) {
        if (!String(person[f] || "").trim() && String(cur[f] || "").trim()) person[f] = cur[f];
      });
      if (!Object.keys(person.salaryByYear || {}).length && Object.keys(cur.salaryByYear || {}).length
          && !(incoming.salary !== null && incoming.salary !== undefined && incoming.salary !== "")) {
        person.salaryByYear = cur.salaryByYear; person.salary = cur.salary; person.salaryYears = cur.salaryYears;
      }
    }
    if ("photo" in person) person.photo = validMpPhoto(person.photo);
    person.sl = rows.length + 1;
    rows.push(person);
  });
  return { data: { rows: rows, meta: (existing && existing.meta) || emptyManpowerData().meta },
    result: { totals: preview.totals, removedNames: preview.removedNames } };
}

// Group-wise box order (1.0.105, user 2026-12-14): rank order, not
// count. These six groups first in this exact order, then every other
// group (count desc, as before), and Machine Operator (M/C Operator)
// always last. Names matched case/spacing-insensitively.
var MP_GROUP_ORDER = [
  "Head of Department",
  "Head of East Jamirdia",
  "Knitting Production Planning",
  "SAP Fabric Code Team",
  "Fabric Code Team",
  "Sample & Development",
  "SubContact",
  "Subcontract"
];
function mpGroupNorm(key) {
  return String(key == null ? "" : key).toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9]+/g, " ").trim().replace(/\s+/g, " ");
}
// "Knitting Production Planning" is group #3 (user 2026-12-14).
// Faisal's Excel group/work place reads "Knitting and Collar
// Production Planning" (also written with "&") — same group, shown
// under the #3 display name everywhere in Group-wise.
function mpGroupDisplay(key) {
  var norm = mpGroupNorm(key);
  if (norm === "knitting production planning" ||
      norm === "knitting and collar production planning" ||
      norm === "knitting collar production planning") {
    return "Knitting Production Planning";
  }
  return String(key == null ? "" : key).trim();
}
// Bundled group (1.0.106, user Excel 2026-12-14): Faisal Reza
// Shahajahan (31003612), "Knitting & Collar Production Planning"
// (Group col I, Work Place col K). Fills only a blank master group;
// the latest uploaded file always wins.
var MP_BUNDLED_GROUPS = { "31003612": "Knitting & Collar Production Planning" };
function mpEffectiveGroup(row) {
  var g = String((row && row.group) || "").trim();
  return g || MP_BUNDLED_GROUPS[String((row && row.id) || "")] || "";
}
function mpGroupRank(key) {
  var norm = mpGroupNorm(key);
  for (var i = 0; i < MP_GROUP_ORDER.length; i += 1) {
    if (mpGroupNorm(MP_GROUP_ORDER[i]) === norm) return i;
  }
  if (norm === "m c operator" || norm === "mc operator" || norm === "machine operator") return 1000;
  return 100;
}
function sortManpowerGroups(groups) {
  return groups.slice().sort(function (a, b) {
    return mpGroupRank(a.key) - mpGroupRank(b.key) ||
      b.rows - a.rows ||
      (a.key < b.key ? -1 : a.key > b.key ? 1 : 0);
  });
}

// Designation-wise order (1.0.105, user 2026-12-14): seniority order,
// most senior at top, most junior at bottom (AGM first, Helper last).
// Unknown designations sit between officer and supervisor blocks
// (rank 250). Names matched case/spacing/punctuation-insensitively.
var MP_DESIGNATION_RANK = {"chief executive officer": 10, "ceo": 10, "managing director": 20, "director": 30, "general manager": 40, "gm": 40, "assistant general manager": 50, "agm": 50, "senior manager": 60, "sr manager": 60, "manager": 70, "deputy manager": 80, "assistant manager": 90, "asst manager": 90, "senior executive i": 100, "sr executive i": 100, "senior executive 1": 100, "sr executive 1": 100, "senior executive ii": 110, "sr executive ii": 110, "senior executive 2": 110, "sr executive 2": 110, "senior executive iii": 120, "sr executive iii": 120, "senior executive 3": 120, "sr executive 3": 120, "executive i": 130, "executive 1": 130, "executive ii": 140, "executive 2": 140, "executive iii": 150, "executive 3": 150, "production officer": 160, "po": 160, "assistant production officer": 170, "asst production officer": 170, "technical officer": 180, "to": 180, "assistant technical officer": 190, "ato": 190, "senior supervisor": 300, "sr supervisor": 300, "supervisor": 310, "assistant supervisor": 320, "asst supervisor": 320, "senior knitting fitter": 330, "sr knitting fitter": 330, "knitting fitter": 340, "senior fitter": 350, "sr fitter": 350, "fitter": 360, "junior fitter": 370, "jr fitter": 370, "senior operator": 380, "sr operator": 380, "operator": 390, "knitting operator": 395, "junior operator": 400, "jr operator": 400, "helper": 410};
function mpDesignationRank(key) {
  var rank = MP_DESIGNATION_RANK[mpGroupNorm(key)];
  return rank == null ? 250 : rank;
}
function sortManpowerDesignations(groups) {
  return groups.slice().sort(function (a, b) {
    return mpDesignationRank(a.key) - mpDesignationRank(b.key) ||
      b.rows - a.rows ||
      (a.key < b.key ? -1 : a.key > b.key ? 1 : 0);
  });
}

// Team Directory (1.0.113, user design 2026-12-16): Department Head
// first, then senior heads, Department Teams (Group-wise cards with
// the Team Head marked in column G of 01-Knitting_Team.xlsx), and
// Knitting Floor Teams (Unit-1/2/3 + Flat Knitting with Floor
// Incharge, Shift Incharge and M/C Operator counts). Everything is
// derived from the uploaded file, so the latest Excel upload changes
// the directory. Bundled Team Head IDs (user Excel 2026-12-16) apply
// only when the master has no teamHead marking yet; an uploaded
// Team Head column always wins wholesale.
var MP_BUNDLED_TEAM_HEADS = { "31001625": 1, "31004992": 1, "31007767": 1, "31005843": 1, "31006391": 1, "31000240": 1, "31000599": 1, "31007384": 1, "31007728": 1, "32000876": 1, "31000113": 1 }; // user Excel 2026-12-19: 11 marked (incl. 4 Technical floor heads)
function mpIsTeamHead(row) {
  if (row && Object.prototype.hasOwnProperty.call(row, "teamHead")) return !!row.teamHead;
  return !!MP_BUNDLED_TEAM_HEADS[String(row && row.id)];
}
function mpPersonSummary(row) {
  if (!row) return null;
  return {
    id: row.id, name: row.name || "", designation: row.designation || "",
    group: mpGroupDisplay(mpEffectiveGroup(row)), groupRaw: mpEffectiveGroup(row), floor: row.floor || "", department: row.department || "", workLocation: row.workLocation || "", shift: mpCurrentShift(row.shift), baseShift: cleanMpShift(row.shift), floorAll: mpFloorAllOf(row), supervisor: row.supervisor || "", offDay: mpCleanOffDay(row.offDay), todayDutyKey: mpTodayDuty(row).key, todayDutyLabel: mpTodayDuty(row).label, todayWeekday: mpTodayDuty(row).today,
    photo: validMpPhoto(row.photo), teamHead: mpIsTeamHead(row)
  };
}
function mpSenioritySort(rows) {
  return (rows || []).slice().sort(function (a, b) {
    return mpDesignationRank(a.designation) - mpDesignationRank(b.designation) ||
      mpNaturalCompare(mpSerialOf(a).toUpperCase(), mpSerialOf(b).toUpperCase()) ||
      (a.sl || 0) - (b.sl || 0);
  });
}
var MP_TEAM_ORDER = ["SAP Fabric Code Team", "Sample & Development", "Subcontract", "Excel Order Sheet", "Yarn Dyed", "Knitting SOP & Job Card", "Technical", "Yarn Packaging & delivery", "SAP Delivery", "Delivery", "Yarn Allocation", "Reconing & Barcode Machine", "Office"];
var MP_TEAM_EXCLUDE = { "head of department": 1, "head of east jamirdia": 1, "knitting production planning": 1, "floor inchange": 1, "floor incharge": 1, "shift incharge": 1, "m c operator": 1, "mc operator": 1, "machine operator": 1, "knitting online": 1, "germents online": 1, "garments online": 1, "no group": 1, "": 1 };

// View Floor team (user 2026-12-17): only the Floor Incharge and the
// people under them in the Excel Supervisor column (direct reports
// plus their chain, same floor only) — not everyone sitting on that
// floor (department head, planning, other teams stay out).
function mpFloorTeamIds(rows, floor) {
  var list = Array.isArray(rows) ? rows : [];
  var inFloor = list.filter(function (r) { return String(r.floor || "").trim() === floor; });
  var incharge = mpSenioritySort(inFloor.filter(function (r) {
    var g = mpGroupNorm(mpEffectiveGroup(r));
    return g === "floor inchange" || g === "floor incharge";
  }))[0] || null;
  if (!incharge) return {};
  var ids = {};
  ids[String(incharge.id)] = 1;
  var queue = [String(incharge.name || "").trim().toLowerCase()];
  var seenNames = {};
  while (queue.length) {
    var name = queue.shift();
    if (!name || seenNames[name]) continue;
    seenNames[name] = 1;
    inFloor.forEach(function (r) {
      if (String(r.supervisor || "").trim().toLowerCase() === name && !ids[String(r.id)]) {
        ids[String(r.id)] = 1;
        queue.push(String(r.name || "").trim().toLowerCase());
      }
    });
  }
  return ids;
}

function manpowerDirectory(rows) {
  var list = Array.isArray(rows) ? rows : [];
  var byGroup = {};
  list.forEach(function (r) {
    var g = mpGroupDisplay(mpEffectiveGroup(r)) || MP_NO_GROUP;
    (byGroup[g] || (byGroup[g] = [])).push(r);
  });
  var senior = mpSenioritySort(list);
  var deptHeadRow = (byGroup["Head of Department"] || [])[0] || senior[0] || null;
  var seniorHeads = [];
  ["Head of East Jamirdia", "Knitting Production Planning"].forEach(function (g) {
    var p = mpSenioritySort(byGroup[g] || [])[0];
    if (p && (!deptHeadRow || p.id !== deptHeadRow.id)) seniorHeads.push(p);
  });
  senior.forEach(function (p) {
    if (seniorHeads.length >= 3) return;
    if (deptHeadRow && p.id === deptHeadRow.id) return;
    if (seniorHeads.some(function (h) { return h.id === p.id; })) return;
    if (mpDesignationRank(p.designation) <= 80) seniorHeads.push(p); // 1.0.114: top row only AGM/Sr Manager/Deputy Manager level (user removed Sr. Executive-II from senior row)
  });
  var teamRank = function (name) {
    var n = mpGroupNorm(name);
    for (var i = 0; i < MP_TEAM_ORDER.length; i += 1) if (mpGroupNorm(MP_TEAM_ORDER[i]) === n) return i;
    return 100;
  };
  var teams = Object.keys(byGroup)
    .filter(function (g) { return !MP_TEAM_EXCLUDE[mpGroupNorm(g)]; })
    .map(function (g) {
      var members = byGroup[g];
      var head = mpSenioritySort(members.filter(mpIsTeamHead))[0] || null; // 1.0.115: marked Team Head only, never guessed
      var entry = { name: g, rows: members.length, head: mpPersonSummary(head) };
      // 1.0.116 Technical floor split (user 2026-12-17): Technical is
      // shown as 4 floor Management Profile Cards. Floor head = G-marked
      // Team Head in that floor; if none marked (Excel has none for
      // Technical), the member named as Supervisor by the other members
      // of that floor whose own supervisor is outside the floor team —
      // taken from the Excel Supervisor column, never guessed.
      if (mpGroupNorm(g) === "technical") {
        entry.floorSplit = ["Unit-1", "Unit-2", "Unit-3", "Flat Knitting"].map(function (floor) {
          var inFloor = members.filter(function (r) { return String(r.floor || "").trim() === floor; });
          var fhead = mpSenioritySort(inFloor.filter(mpIsTeamHead))[0] || null;
          if (!fhead && inFloor.length) {
            var names = {};
            inFloor.forEach(function (r) { names[String(r.name || "").trim().toLowerCase()] = r; });
            var reports = {};
            inFloor.forEach(function (r) {
              var sup = String(r.supervisor || "").trim().toLowerCase();
              if (sup && names[sup] && names[sup].id !== r.id) reports[sup] = (reports[sup] || 0) + 1;
            });
            var cands = Object.keys(reports).map(function (k) { return names[k]; }).filter(function (r) {
              var own = String(r.supervisor || "").trim().toLowerCase();
              return !own || own === String(r.name || "").trim().toLowerCase() || !names[own];
            }).sort(function (a, b) {
              return (reports[String(b.name).trim().toLowerCase()] || 0) - (reports[String(a.name).trim().toLowerCase()] || 0);
            });
            fhead = cands[0] || null;
          }
          return {
            floor: floor,
            displayName: floor === "Unit-1" ? "Floor 1" : floor === "Unit-2" ? "Floor 2" : floor === "Unit-3" ? "Floor 3" : floor,
            rows: inFloor.length,
            head: mpPersonSummary(fhead)
          };
        }).filter(function (f) { return f.rows > 0; });
      }
      return entry;
    })
    .sort(function (a, b) { return teamRank(a.name) - teamRank(b.name) || b.rows - a.rows || (a.name < b.name ? -1 : 1); });
  var floorOrder = ["Unit-1", "Unit-2", "Unit-3", "Flat Knitting"];
  var floorsSeen = {};
  list.forEach(function (r) { if (r.floor) floorsSeen[String(r.floor).trim()] = 1; });
  var floorNames = floorOrder.filter(function (f) { return floorsSeen[f]; })
    .concat(Object.keys(floorsSeen).filter(function (f) { return floorOrder.indexOf(f) < 0; }).sort(mpNaturalCompare));
  var floors = floorNames.map(function (floor) {
    var inFloor = list.filter(function (r) { return String(r.floor || "").trim() === floor; });
    var grp = function (names) {
      return inFloor.filter(function (r) { return names.indexOf(mpGroupNorm(mpEffectiveGroup(r))) >= 0; });
    };
    var incharge = mpSenioritySort(grp(["floor inchange", "floor incharge"]))[0] || null;
    var shift = mpSenioritySort(grp(["shift incharge"]));
    return {
      floor: floor, displayName: floor, floorAll: floor === "Unit-1" ? "Floor 1" : floor === "Unit-2" ? "Floor 2" : floor === "Unit-3" ? "Floor 3" : "COLLAR", rows: list.filter(function (r) { return mpFloorAllOf(r) === (floor === "Unit-1" ? "Floor 1" : floor === "Unit-2" ? "Floor 2" : floor === "Unit-3" ? "Floor 3" : "COLLAR"); }).length, floorTotal: inFloor.length,
      incharge: mpPersonSummary(incharge),
      shiftIncharges: shift.map(mpPersonSummary),
      mcOperators: grp(["m c operator", "mc operator", "machine operator"]).length
    };
  });
  return {
    departmentHead: mpPersonSummary(deptHeadRow),
    seniorHeads: seniorHeads.map(mpPersonSummary),
    teams: teams,
    floors: floors
  };
}

// Team sheet download (user 2026-12-24): Admin-only Excel arranged
// exactly like the 'Team' sheet of the user's Knitting Team file —
// Department Head box (G2:G4, yellow label), senior boxes (E6/I6),
// team boxes in two rows (13/14/15 and 19/20, 'View Team' text),
// Unit floor boxes (23-26, 'Floor Inchange' as in the sheet).
// Generated from current directory data, never a stored copy.
var MP_TEAM_SHEET_WIDTHS = [18.28515625, 3.85546875, 16, 3.85546875, 16, 3.85546875, 19, 3.85546875, 16, 3.85546875, 16, 3.85546875, 16, 3.85546875, 16];
var MP_TEAM_SHEET_STYLES_XML =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
  '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
  '<numFmts count="0"/>' +
  '<fonts count="2">' +
  '<font><sz val="11"/><color theme="1"/><name val="Calibri"/><family val="2"/><scheme val="minor"/></font>' +
  '<font><sz val="9"/><color theme="1"/><name val="Calibri"/><family val="2"/><scheme val="minor"/></font>' +
  '</fonts>' +
  '<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>' +
  '<fill><patternFill patternType="solid"><fgColor rgb="FFFFFF00"/><bgColor indexed="64"/></patternFill></fill></fills>' +
  '<borders count="3">' +
  '<border><left/><right/><top/><bottom/><diagonal/></border>' +
  '<border><left style="hair"/><right style="hair"/><top style="hair"/><bottom style="hair"/><diagonal/></border>' +
  '<border><left style="thin"/><right style="thin"/><top style="thin"/><bottom style="thin"/><diagonal/></border>' +
  '</borders>' +
  '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
  '<cellXfs count="6">' +
  '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' + // 0 default
  '<xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center" shrinkToFit="1"/></xf>' + // 1 Head of Department (yellow)
  '<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment shrinkToFit="1"/></xf>' + // 2 head/senior text
  '<xf numFmtId="0" fontId="1" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" shrinkToFit="1"/></xf>' + // 3 team name
  '<xf numFmtId="0" fontId="1" fillId="0" borderId="2" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment shrinkToFit="1"/></xf>' + // 4 team head
  '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment shrinkToFit="1"/></xf>' + // 5 View Team / floor text
  '</cellXfs>' +
  '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>' +
  '<dxfs count="0"/><tableStyles count="0" defaultTableStyle="TableStyleMedium9" defaultPivotStyle="PivotStyleMedium4"/>' +
  '</styleSheet>';
function mpTeamSheetData(rows) {
  var dir = manpowerDirectory(rows);
  var aoa = [];
  for (var r = 0; r < 26; r += 1) aoa.push(new Array(15).fill(""));
  var styles = {};
  var colName = function (c) { return String.fromCharCode(65 + c); };
  var put = function (row, col, value, xf) {
    aoa[row - 1][col] = value == null ? "" : String(value);
    if (xf) styles[colName(col) + row] = xf;
  };
  var head = dir.departmentHead;
  put(2, 6, "Head of Department", 1);
  if (head) { put(3, 6, head.name, 2); put(4, 6, head.designation, 2); }
  (dir.seniorHeads || []).slice(0, 2).forEach(function (p, i) {
    var col = i === 0 ? 4 : 8;
    put(6, col, p.name, 2); put(7, col, p.groupRaw || p.group, 2); put(8, col, p.designation, 2);
  });
  var shortName = function (name) {
    var parts = String(name || "").trim().split(/\s+/).filter(function (w) { return !/^(md\.?|mohammad|muhammad)$/i.test(w); });
    return parts[0] || "";
  };
  var teamHeadText = function (t) {
    if (t.floorSplit && t.floorSplit.length) {
      return t.floorSplit.slice(0, 3).map(function (f) { return shortName(f.head && f.head.name); }).filter(Boolean).join(" / ");
    }
    return t.head ? t.head.name : "";
  };
  var cols = [0, 2, 4, 6, 8, 10, 12];
  (dir.teams || []).forEach(function (t, i) {
    var col, nameRow;
    if (i < 7) { col = cols[i]; nameRow = 13; }
    else if (i < 13) { col = cols[i - 7]; nameRow = 19; }
    else { col = cols[(i - 13) % 7]; nameRow = 29 + Math.floor((i - 13) / 7) * 4; }
    while (aoa.length < nameRow + 2) aoa.push(new Array(15).fill(""));
    put(nameRow, col, t.name, 3);
    if (nameRow === 13 || nameRow >= 29) put(nameRow + 1, col, teamHeadText(t), 4);
    put(nameRow === 19 ? 20 : nameRow + 2, col, "View Team", 5);
  });
  // The user's sheet carries a 'View Team' at M20 with no team above
  // it; kept so the download matches the sheet exactly.
  if ((dir.teams || []).length >= 13) put(20, 12, "View Team", 5);
  (dir.floors || []).slice(0, 4).forEach(function (f, i) {
    var col = [2, 4, 6, 8][i];
    put(23, col, f.displayName || f.floor, 5);
    put(24, col, f.incharge ? f.incharge.name : "", 5);
    put(25, col, "Floor Inchange", 5);
    put(26, col, "View Team", 5);
  });
  return { aoa: aoa, styles: styles };
}
function mpTeamSheetStyleXml(xml, styles) {
  return String(xml).replace(/<c\b([^>]*)>/g, function (tag, attrs) {
    var m = /r="([A-Z]+\d+)"/.exec(attrs);
    if (!m || !styles[m[1]]) return tag;
    return "<c" + attrs.replace(/\ss="[^"]*"/, "") + ' s="' + styles[m[1]] + '">';
  });
}

function aggregateManpower(rows, scope) {
  var list = Array.isArray(rows) ? rows : [];
  var s = scope || {};
  var hasScope = !!(s.department || s.floor || s.floorTeam || s.floorAll || s.designation || s.supervisor || s.shift || s.group || s.workLocation || s.todayDuty || s.offDay);
  var scoped = hasScope
    ? filterManpowerPeople(list, { query: "", department: s.department || "", floor: s.floor || "", floorTeam: s.floorTeam || "", floorAll: s.floorAll || "", designation: s.designation || "", supervisor: s.supervisor || "", shift: s.shift || "", group: s.group || "", workLocation: s.workLocation || "", todayDuty: s.todayDuty || "", offDay: s.offDay || "" })
    : list;
  var group = function (keyOf) {
    var map = new Map();
    list.forEach(function (row) {
      var key = String(keyOf(row) == null ? "" : keyOf(row)).trim() || "Unclassified";
      var entry = map.get(key) || { key: key, rows: 0 };
      entry.rows += 1;
      map.set(key, entry);
    });
    return Array.from(map.values()).sort(function (a, b) { return b.rows - a.rows || (a.key < b.key ? -1 : 1); });
  };
  // Department counts for the summary cards (1.0.50, like Machine
  // Profile's agg.circular / agg.flat): Knitting = Circular Knitting.
  var shiftOrder = ["General", "A shift", "B shift", "C shift", "Fixed B", "Shifting", "Relaver"];
  var byTodayShift = group(function (r) { return mpTodayShiftCategory(r.shift); })
    .sort(function (a, b) { var ia = shiftOrder.indexOf(a.key), ib = shiftOrder.indexOf(b.key); return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || b.rows - a.rows || (a.key < b.key ? -1 : 1); });
  var floorAllOrder = ["Unit-1", "Unit-2", "Unit-3", "Flat Knitting", "ALL"];
  var byFloorAll = group(function (r) { return mpFloorAllLabel(r); })
    .sort(function (a, b) { var ia = floorAllOrder.indexOf(a.key), ib = floorAllOrder.indexOf(b.key); return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || b.rows - a.rows || (a.key < b.key ? -1 : 1); });
  var circular = 0, flat = 0;
  list.forEach(function (r) {
    var d = mpDeptKeyNorm(r);
    if (d === "Knitting") circular += 1;
    else if (d === "Flat Knitting") flat += 1;
  });
  return {
    total: list.length,
    circular: circular,
    flat: flat,
    scopeTotal: scoped.length,
    scope: hasScope ? { department: s.department || "", floor: s.floor || "", floorTeam: s.floorTeam || "", floorAll: s.floorAll || "", designation: s.designation || "", supervisor: s.supervisor || "", shift: s.shift || "", group: s.group || "", workLocation: s.workLocation || "", todayDuty: s.todayDuty || "", offDay: s.offDay || "" } : null,
    byTodayDuty: ["duty", "off", "not-set"].map(function (key) { return { key: key, rows: list.filter(function (r) { return mpTodayDuty(r).key === key; }).length }; }),
    byOffDay: group(function (r) { return mpCleanOffDay(r.offDay) || "Not set"; }),
    byFloor: group(function (r) { return mpFloorKeyNorm(r); }),
    byFloorAll: byFloorAll,
    byShift: byTodayShift,
    byTodayShift: byTodayShift,
    byDesignation: sortManpowerDesignations(group(function (r) { return r.designation; })),
    byGroup: sortManpowerGroups(group(function (r) { return mpGroupDisplay(mpEffectiveGroup(r)) || MP_NO_GROUP; })),
    bySupervisor: group(function (r) { return r.supervisor || MP_NO_SUPERVISOR; }),
    byJoiningYear: group(function (r) { return (r.joiningDate || "").slice(0, 4) || "Unknown"; }),
    bySection: group(function (r) { return r.section; }),
    byDepartmentFloor: manpowerDepartmentFloors(list),
    byWorkLocation: group(function (r) { return r.workLocation; }),
    byDepartment: group(function (r) { return mpDeptKeyNorm(r); }),
    directory: manpowerDirectory(list),
  };
}

function resolveManpowerSupervisors(rows) {
  var list = Array.isArray(rows) ? rows : [];
  var byName = new Map();
  list.forEach(function (person) {
    var key = (person.name || "").trim();
    if (key && !byName.has(key)) byName.set(key, person.id);
  });
  var resolved = {};
  list.forEach(function (person) {
    var sup = (person.supervisor || "").trim();
    if (!sup) { resolved[person.id] = null; return; }
    if (sup === (person.name || "").trim()) { resolved[person.id] = null; return; }
    resolved[person.id] = byName.has(sup) ? byName.get(sup) : null;
  });
  return resolved;
}

// Supervisor name -> employee ID for the Supervisor-wise box (1.0.47).
function manpowerSupervisorIds(rows, resolved) {
  var map = resolved || resolveManpowerSupervisors(rows);
  var out = {};
  (Array.isArray(rows) ? rows : []).forEach(function (person) {
    var sup = (person.supervisor || "").trim();
    if (!sup || map[person.id] == null) return;
    if (!(sup in out)) out[sup] = map[person.id];
  });
  return out;
}

// Team below, from real J links only (1.0.44): person X's team is every
// person whose resolved supervisor is X. No inference — a blank J puts
// nobody anywhere, and an unresolvable J puts nobody anywhere.
function manpowerTeamBelow(rows, resolved) {
  var team = {};
  var map = resolved || resolveManpowerSupervisors(rows);
  (Array.isArray(rows) ? rows : []).forEach(function (person) {
    var supId = map[person.id];
    if (!supId || supId === person.id) return;
    if (!team[supId]) team[supId] = [];
    team[supId].push(person.id);
  });
  return team;
}

// J names that appear in the file but match no employee exactly,
// excluding self-supervisors (J == own name). Sorted, for diagnostics.
function unresolvedManpowerSupervisors(rows, resolved) {
  var map = resolved || resolveManpowerSupervisors(rows);
  var out = {};
  (Array.isArray(rows) ? rows : []).forEach(function (person) {
    var sup = (person.supervisor || "").trim();
    if (!sup) return;
    if (sup === (person.name || "").trim()) return;
    if (!map[person.id]) out[sup] = true;
  });
  return Object.keys(out).sort();
}

// Search (1.0.30): ID (exact or prefix) or NAME (partial,
// case-insensitive) only — nothing else.
var MP_NO_SUPERVISOR = "No supervisor";
var MP_NO_GROUP = "No group";

// Serial-wise order (1.0.103, column G): Serial first (natural order),
// blank Serial after; ties keep file order (sl).
function mpSerialOf(row) {
  return String(row && row.serial != null ? row.serial : row && row.section != null ? row.section : "").trim();
}
function sortManpowerBySerial(rows) {
  return (Array.isArray(rows) ? rows : []).slice().sort(function (a, b) {
    var sa = mpSerialOf(a), sb = mpSerialOf(b);
    if (!!sa !== !!sb) return sa ? -1 : 1;
    if (sa && sb) {
      var c = mpNaturalCompare(sa.toUpperCase(), sb.toUpperCase());
      if (c) return c;
    }
    return (a.sl || 0) - (b.sl || 0);
  });
}

// Natural sort for floor names: "Unit-1" < "Unit-2" < "Unit-3".
function mpNaturalCompare(a, b) {
  var pa = String(a == null ? "" : a).split(/(\d+)/);
  var pb = String(b == null ? "" : b).split(/(\d+)/);
  for (var i = 0; i < Math.max(pa.length, pb.length); i += 1) {
    var x = pa[i] == null ? "" : pa[i];
    var y = pb[i] == null ? "" : pb[i];
    if (x === y) continue;
    var nx = Number(x);
    var ny = Number(y);
    if (x !== "" && y !== "" && isFinite(nx) && isFinite(ny)) return nx - ny;
    return x < y ? -1 : 1;
  }
  return 0;
}

// Floor-wise tree for the dashboard picker (1.0.47): Knitting
// (Circular knitting) first, Flat Knitting second, anything else after
// by rows desc — each with its floors nested underneath, floors in
// natural order. Built from the data, never hardcoded.
function mpFloorKeyNorm(r) { var f = ((r && r.floor) || "").trim(); return /^flat/i.test(f) ? "Flat Knitting" : (f || "Unclassified"); }
function mpDeptKeyNorm(r) { var d = ((r && r.department) || "").trim(); if (/^flat/i.test(d) || mpFloorKeyNorm(r) === "Flat Knitting") return "Flat Knitting"; return d || "Unclassified"; }
function manpowerDepartmentFloors(rows) {
  var list = Array.isArray(rows) ? rows : [];
  var deptKey = mpDeptKeyNorm;
  var floorKey = mpFloorKeyNorm;
  var rank = function (key) { return key === "Knitting" ? 0 : key === "Flat Knitting" ? 1 : 2; };
  var deptCounts = {};
  list.forEach(function (r) {
    var k = deptKey(r);
    deptCounts[k] = (deptCounts[k] || 0) + 1;
  });
  var depts = Object.keys(deptCounts).map(function (key) { return { key: key, rows: deptCounts[key] }; })
    .sort(function (a, b) { return rank(a.key) - rank(b.key) || b.rows - a.rows; });
  return depts.map(function (d) {
    var floors = {};
    list.forEach(function (r) {
      if (deptKey(r) !== d.key) return;
      var k = floorKey(r);
      floors[k] = (floors[k] || 0) + 1;
    });
    return {
      department: d.key,
      rows: d.rows,
      floors: Object.keys(floors).map(function (key) { return { key: key, rows: floors[key] }; })
        .sort(function (a, b) { return mpNaturalCompare(a.key, b.key); })
    };
  });
}

function manpowerRowMatches(row, query) {
  var q = normMpText(query);
  if (!q) return true;
  var id = normMpText(row.id);
  if (id && (id === q || id.indexOf(q) === 0)) return true;
  // 1.0.115: search covers name, department, team, designation, floor, work location.
  var hay = [row.name, row.department, mpEffectiveGroup(row), row.designation, row.floor, row.workLocation, row.workPlace]
    .map(function (v) { return normMpText(v); }).join(" | ");
  return hay.indexOf(q) >= 0;
}

// People listing: ID/name search AND optional exact department /
// floor / designation / supervisor / shift filters — all must match.
// Empty query + no filters matches everything (the renderer still
// shows the hint and makes no call in that case). A supervisor filter
// of "No supervisor" matches people with a blank supervisor.
function filterManpowerPeople(rows, opts) {
  var f = ((opts && opts.floor) || "").trim();
  var d = ((opts && opts.department) || "").trim();
  var dg = ((opts && opts.designation) || "").trim();
  var sv = ((opts && opts.supervisor) || "").trim();
  var sh = ((opts && opts.shift) || "").trim();
  var gr = ((opts && (opts.group || opts.team)) || "").trim();
  var wl = ((opts && opts.workLocation) || "").trim();
  var ft = ((opts && opts.floorTeam) || "").trim();
  var ftIds = ft ? mpFloorTeamIds(rows, ft) : null;
  var faRaw = ((opts && opts.floorAll) || "").trim();
  var fa = faRaw === "Unit-1" ? "Floor 1" : faRaw === "Unit-2" ? "Floor 2" : faRaw === "Unit-3" ? "Floor 3" : /^flat/i.test(faRaw) ? "COLLAR" : faRaw;
  var shNorm = (sh === "B Shift" || sh === "B Shift Fixed") ? "Fixed B" : sh;
  var td = ((opts && opts.todayDuty) || "").trim();
  var od = mpCleanOffDay(opts && opts.offDay);
  return sortManpowerBySerial((Array.isArray(rows) ? rows : []).filter(function (r) {
    if (ftIds && !ftIds[String(r.id)]) return false;
    if (fa && mpFloorAllOf(r) !== fa) return false;
    if (f && mpFloorKeyNorm(r) !== (/^flat/i.test(f) ? "Flat Knitting" : f)) return false;
    if (d && mpDeptKeyNorm(r) !== (/^flat/i.test(d) ? "Flat Knitting" : d)) return false;
    if (dg && (r.designation || "").trim() !== dg) return false;
    if (sv && (sv === MP_NO_SUPERVISOR ? (r.supervisor || "").trim() !== "" : (r.supervisor || "").trim() !== sv)) return false;
    if (shNorm && mpTodayShiftCategory(r.shift) !== shNorm) return false;
    if (gr && (gr === MP_NO_GROUP ? mpEffectiveGroup(r) !== "" : mpGroupDisplay(mpEffectiveGroup(r)) !== mpGroupDisplay(gr))) return false;
    if (wl && (r.workLocation || "").trim() !== wl) return false;
    if (td && mpTodayDuty(r).key !== td) return false;
    if (od && mpCleanOffDay(r.offDay) !== od) return false;
    return manpowerRowMatches(r, opts && opts.query);
  }));
}

function stripManpowerSalary(rows) {
  return (Array.isArray(rows) ? rows : []).map(function (r) {
    var copy = {};
    Object.keys(r).forEach(function (k) { copy[k] = r[k]; });
    delete copy.salary;
    delete copy.salaryYears;
    delete copy.salaryByYear;
    return copy;
  });
}

// Serialize to AoA for the master xlsx / download: original 16 columns
// (G headed "Section", I headed "Group") + one "Salary YYYY" column per
// salary year present in the data + SOP as the last column.
function manpowerMasterHeader(rows) {
  var years = manpowerSalaryYears(rows);
  var header = [
    "Sl", "ID", "EMPLOYEE NAME", "DESIGNATION", "DEPARTMENT", "WORK LOCATION",
    "Serial", "Team Head", "Floor", "Floor / ALL", "Group", "Supervisor", "Work Place", "shift",
    "JOINING DATE", "Qualification", "DATE OF BIRTH", "Off Day"
  ];
  years.forEach(function (y) { header.push("Salary " + y); });
  header.push("Phone number", "IP Number", "Email", "Job Description", "SOP", "Photo", "Photo Updated At");
  return header;
}

function manpowerToAoA(rows) {
  var list = (Array.isArray(rows) ? rows : []).slice().sort(function (a, b) { return (a.sl || 0) - (b.sl || 0); });
  var years = manpowerSalaryYears(list);
  var aoa = [manpowerMasterHeader(list)];
  list.forEach(function (r, i) {
    var row = [
      i + 1,
      r.id == null ? "" : r.id,
      r.name == null ? "" : r.name,
      r.designation == null ? "" : r.designation,
      r.department == null ? "" : r.department,
      r.workLocation == null ? "" : r.workLocation,
      r.serial != null ? r.serial : r.section == null ? "" : r.section,
      r.teamHead ? "Team Head" : "",
      r.floor == null ? "" : r.floor, mpFloorAllOf(r),
      r.group == null ? "" : r.group,
      r.supervisor == null ? "" : r.supervisor,
      r.workPlace == null ? "" : r.workPlace,
      r.shift == null ? "" : r.shift,
      r.joiningDate == null ? "" : r.joiningDate,
      r.qualification == null ? "" : r.qualification,
      r.dateOfBirth == null ? "" : r.dateOfBirth,
      mpCleanOffDay(r.offDay)
    ];
    years.forEach(function (y) {
      row.push((r.salaryByYear && r.salaryByYear[y] != null) ? r.salaryByYear[y] : "");
    });
    row.push(r.phone == null ? "" : r.phone, r.ipNumber == null ? "" : r.ipNumber, r.email == null ? "" : r.email, r.jobDescription == null ? "" : r.jobDescription, r.sop == null ? "" : r.sop, validMpPhoto(r.photo), r.photoUpdatedAt || "");
    aoa.push(row);
  });
  return aoa;
}

// MANPOWER-ENGINE-END

// MACHINE-PROFILE-ENGINE-START
// Machine Profile engine — WEB copy (ES5 style, like the rest of web-erp.js).
// Same logic as machine-profile-engine-proto.mjs — keep the two in sync.
// Re-inline into web/web-erp.js between MACHINE-PROFILE-ENGINE markers
// with splice-machine-profile-engine.mjs; the blocks are verified
// byte-identical. (The Node export guard at the bottom is for the test
// harness only and is NOT inlined.)
var MCPF_HEADER_COLUMNS = [
  "Company Name", "Department", "Floor", "Work Center", "M/C Number",
  "DIA", "Guage", "Extra Cyelender Guage", "Extra Cyelender Pcs",
  "NO Needle", "Type", "Model", "Capitalized On", "Machine Serial",
  "Brand", "Origin", "Feeder", "Machine Capacity (Kg)", "Asset",
  "Stander RPM", "Running RPM", "M/C Status"
];
var MCPF_HEADER_ALIASES = {
  Guage: ["GAUGE"],
  "Extra Cyelender Guage": ["EXTRA CYLINDER GAUGE", "EXTRA CYLENDER GAUGE"],
  "Extra Cyelender Pcs": ["EXTRA CYLINDER PCS", "EXTRA CYLENDER PCS"],
  "NO Needle": ["NEEDLE", "NO OF NEEDLE", "NEEDLE COUNT"],
  "Machine Capacity (Kg)": ["MACHINE CAPACITY", "CAPACITY", "CAPACITY KG"],
  "Stander RPM": ["STANDARD RPM", "STD RPM"],
  "Running RPM": ["RUN RPM"],
  "M/C Number": ["MC NUMBER", "MACHINE NUMBER"],
  "M/C Status": ["MACHINE STATUS", "MACHINESTATUS", "MCSTATUS"],
  Status: ["STATUS"],
  Remarks: ["REMARKS", "REMARK"]
};
function mcpCellText(value) {
  if (value === null || value === undefined) return "";
  if (value instanceof Date) {
    var d = String(value.getDate());
    if (d.length < 2) d = "0" + d;
    var m = String(value.getMonth() + 1);
    if (m.length < 2) m = "0" + m;
    return d + "." + m + "." + value.getFullYear();
  }
  return String(value).replace(/[\u00A0\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, " ").trim();
}
function normMcpText(value) {
  return mcpCellText(value).toUpperCase().replace(/\s+/g, " ");
}
function normMcpHeader(value) {
  return mcpCellText(value).toUpperCase().replace(/[^A-Z0-9]+/g, "");
}
function mcpGroupKey(value) {
  return normMcpText(value);
}
function mcpParseNumber(value) {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "number" && isFinite(value)) return value;
  var cleaned = String(value).replace(/[^0-9.\-]/g, "");
  if (cleaned === "" || cleaned === "-" || cleaned === ".") return null;
  var n = Number(cleaned);
  return isFinite(n) ? n : null;
}
function mcpParseDia(value) {
  return mcpParseNumber(value);
}
function mcpPad2(n) {
  var s = String(n);
  return s.length < 2 ? "0" + s : s;
}
function mcpParseDate(value) {
  if (value instanceof Date && !isNaN(value.getTime())) {
    var shifted = new Date(value.getTime() + 12 * 60 * 60 * 1000);
    return shifted.getFullYear() + "-" + mcpPad2(shifted.getMonth() + 1) + "-" + mcpPad2(shifted.getDate());
  }
  if (typeof value === "number" && isFinite(value) && value >= 20000 && value < 100000) {
    var day = new Date(Math.round((value - 25569) * 86400 * 1000));
    return day.getUTCFullYear() + "-" + mcpPad2(day.getUTCMonth() + 1) + "-" + mcpPad2(day.getUTCDate());
  }
  var text = mcpCellText(value);
  if (!text) return "";
  var iso = text.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return iso[1] + "-" + iso[2] + "-" + iso[3];
  var dmy = text.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/);
  if (dmy) return dmy[3] + "-" + mcpPad2(dmy[2]) + "-" + mcpPad2(dmy[1]);
  var mon = text.match(/^(\d{1,2})-([A-Za-z]{3,9})-(\d{2,4})$/);
  if (mon) {
    var months = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
    var m = months[mon[2].slice(0, 3).toLowerCase()];
    if (m) {
      var y = Number(mon[3]);
      if (y < 100) y += y < 70 ? 2000 : 1900;
      return y + "-" + mcpPad2(m) + "-" + mcpPad2(mon[1]);
    }
  }
  return text;
}
// Parse one M/C Status cell (column V of the 2026-12-10 file).
// Blank -> Active; "Active" -> Active; "Inactive" -> Inactive with no
// reason/date; anything else -> Inactive, reason = text before "from-",
// stoppedSince = the DD.MM.YYYY after "from-" as ISO ("" when it cannot
// be parsed). The raw text is always kept verbatim (trimmed).
function mcpParseStoppedStatus(rawValue) {
  var text = mcpCellText(rawValue);
  if (!text) return { status: "Active", stopReason: "", stoppedSince: "", statusRaw: "" };
  var norm = text.toUpperCase();
  if (norm === "ACTIVE") return { status: "Active", stopReason: "", stoppedSince: "", statusRaw: text };
  if (norm === "INACTIVE") return { status: "Inactive", stopReason: "", stoppedSince: "", statusRaw: text };
  var parts = text.split(/from\s*-/i);
  var reason = (parts[0] || "").replace(/^\s+|\s+$/g, "");
  var stoppedSince = "";
  if (parts.length > 1) {
    var iso = mcpParseDate(parts.slice(1).join("-").replace(/^\s+|\s+$/g, ""));
    if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) stoppedSince = iso;
  }
  return { status: "Inactive", stopReason: reason, stoppedSince: stoppedSince, statusRaw: text };
}
// "2025-11-01" -> "01 Nov 2025" (display form for the detail page).
function mcpFormatStoppedSince(isoDate) {
  var m = String(isoDate || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return "";
  var months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return m[3] + " " + months[Number(m[2]) - 1] + " " + m[1];
}
function findMachineProfileHeaderRow(matrix) {
  var byNorm = {};
  var i, j, canon, aliases, a;
  for (i = 0; i < MCPF_HEADER_COLUMNS.length; i += 1) byNorm[normMcpHeader(MCPF_HEADER_COLUMNS[i])] = MCPF_HEADER_COLUMNS[i];
  for (canon in MCPF_HEADER_ALIASES) {
    if (!MCPF_HEADER_ALIASES.hasOwnProperty(canon)) continue;
    aliases = MCPF_HEADER_ALIASES[canon];
    for (a = 0; a < aliases.length; a += 1) byNorm[normMcpHeader(aliases[a])] = canon;
  }
  for (i = 0; i < Math.min(matrix.length, 6); i += 1) {
    var row = matrix[i] || [];
    var map = {};
    var size = 0;
    for (j = 0; j < row.length; j += 1) {
      var c = byNorm[normMcpHeader(row[j])];
      if (c && map[c] === undefined) { map[c] = j; size += 1; }
    }
    if (map["Work Center"] !== undefined && map["DIA"] !== undefined && size >= 6) {
      return { headerIndex: i, headerMap: map };
    }
  }
  return null;
}
function mcpRowFromCells(cells, headerMap) {
  function at(canon) {
    var idx = headerMap[canon];
    return idx === undefined ? "" : mcpCellText(cells[idx]);
  }
  function atNum(canon) {
    var idx = headerMap[canon];
    return idx === undefined ? null : mcpParseNumber(cells[idx]);
  }
  var diaRaw = at("DIA");
  // Status resolution (1.0.45). The file's M/C Status column (V) is
  // authoritative when present: blank V = Active, non-blank V =
  // Inactive with reason + stopped-since date parsed from the text.
  // A file WITHOUT a V column carries no status information: fall back
  // to the ZBOM-managed Status column ("Active"/"Inactive") when it
  // exists, else BLANK — the merge skips a blank status, so re-uploading
  // the original file never resets an admin's Inactive back to Active.
  var hasStatusColumn = headerMap["M/C Status"] !== undefined;
  var statusRaw = at("M/C Status");
  var managedStatus = at("Status");
  var status = "";
  var stopReason = "";
  var stoppedSince = "";
  if (hasStatusColumn && (managedStatus === "Active" || managedStatus === "Inactive")) {
    // User file 2026-12-19: Status (W) authoritative; M/C Status (V)
    // exact text — Active machines may carry "Problematic m/c".
    status = managedStatus;
    if (status === "Inactive") {
      var parsedStatus = mcpParseStoppedStatus(statusRaw);
      stopReason = parsedStatus.stopReason;
      stoppedSince = parsedStatus.stoppedSince;
    }
  } else if (hasStatusColumn) {
    var parsedStatus = mcpParseStoppedStatus(statusRaw);
    status = parsedStatus.status;
    stopReason = parsedStatus.stopReason;
    stoppedSince = parsedStatus.stoppedSince;
  } else if (managedStatus === "Inactive") {
    status = "Inactive";
  } else if (managedStatus === "Active") {
    status = "Active";
  }
  return {
    company: at("Company Name"),
    department: at("Department"),
    floor: at("Floor"),
    workCenter: at("Work Center"),
    mcNumber: at("M/C Number"),
    dia: diaRaw,
    diaInches: mcpParseDia(diaRaw),
    gauge: atNum("Guage"),
    extraCylinderGauge: atNum("Extra Cyelender Guage"),
    extraCylinderPcs: atNum("Extra Cyelender Pcs"),
    needle: atNum("NO Needle"),
    type: at("Type"),
    model: at("Model"),
    capitalizedOn: mcpParseDate(cells[headerMap["Capitalized On"]]),
    machineSerial: at("Machine Serial"),
    brand: at("Brand"),
    origin: at("Origin"),
    feeder: atNum("Feeder"),
    capacityKg: atNum("Machine Capacity (Kg)"),
    asset: at("Asset"),
    stdRpm: atNum("Stander RPM"),
    runRpm: atNum("Running RPM"),
    status: status,
    statusRaw: hasStatusColumn ? mcpCellText(statusRaw) : "",
    stopReason: stopReason,
    stoppedSince: stoppedSince,
    remarks: at("Remarks")
  };
}
function parseMachineProfileGrids(grids) {
  var list = Array.isArray(grids) ? grids : [];
  var found = null;
  var s, header, matrix;
  for (s = 0; s < list.length; s += 1) {
    matrix = Array.isArray(list[s] && list[s].aoa) ? list[s].aoa : [];
    header = findMachineProfileHeaderRow(matrix);
    if (header) { found = { name: list[s].name, matrix: matrix, header: header }; break; }
  }
  if (!found) {
    return { ok: false, message: "No machine profile table found. The file needs the columns Work Center, DIA, Type, Brand, Model and Floor.", rows: [], meta: {} };
  }
  matrix = found.matrix;
  header = found.header;
  var rows = [];
  var skipped = 0;
  var i;
  for (i = header.headerIndex + 1; i < matrix.length; i += 1) {
    var cells = matrix[i] || [];
    var any = false;
    var k;
    for (k = 0; k < cells.length; k += 1) { if (mcpCellText(cells[k]) !== "") { any = true; break; } }
    if (!any) continue;
    var machine = mcpRowFromCells(cells, header.headerMap);
    if (!machine.workCenter) { skipped += 1; continue; }
    machine.sl = rows.length + 1;
    rows.push(machine);
  }
  return { ok: true, rows: rows, meta: { sheetName: found.name, rowCount: rows.length, skippedRows: skipped, hasStatusColumn: header.headerMap["M/C Status"] !== undefined } };
}
function emptyMachineProfileData() {
  return { rows: [], meta: { sourceFile: null, updatedAt: null } };
}
function mcpMachineKey(machine) {
  return normMcpText(machine && machine.workCenter);
}
function mcpFieldChanged(oldValue, newValue) {
  return normMcpText(oldValue) !== normMcpText(newValue);
}
function mcpCopyRow(r) {
  var copy = {};
  var k;
  for (k in r) { if (r.hasOwnProperty(k)) copy[k] = r[k]; }
  return copy;
}
function mergeMachineProfileData(existing, uploaded) {
  var base = existing && Array.isArray(existing.rows) ? existing.rows : [];
  var rows = base.map(function (r) { return mcpCopyRow(r); });
  var byKey = {};
  var i;
  for (i = 0; i < rows.length; i += 1) byKey[mcpMachineKey(rows[i])] = rows[i];
  var totals = { added: 0, updated: 0, unchanged: 0, skipped: 0 };
  var statusAuthoritative = !!(uploaded && uploaded.meta && uploaded.meta.hasStatusColumn);
  var fields = ["company", "department", "floor", "mcNumber", "dia", "gauge", "extraCylinderGauge", "extraCylinderPcs", "needle", "type", "model", "capitalizedOn", "machineSerial", "brand", "origin", "feeder", "capacityKg", "asset", "stdRpm", "runRpm", "remarks"];
  var incomingList = (uploaded && uploaded.rows) || [];
  for (i = 0; i < incomingList.length; i += 1) {
    var incoming = incomingList[i];
    var key = mcpMachineKey(incoming);
    if (!key) { totals.skipped += 1; continue; }
    var current = byKey[key];
    if (!current) {
      var machine = mcpCopyRow(incoming);
      machine.sl = rows.length + 1;
      if (!machine.status) machine.status = "Active";
      if (machine.statusRaw === undefined) machine.statusRaw = "";
      if (machine.stopReason === undefined) machine.stopReason = "";
      if (machine.stoppedSince === undefined) machine.stoppedSince = "";
      rows.push(machine);
      byKey[key] = machine;
      totals.added += 1;
      continue;
    }
    var changed = false;
    var f;
    for (f = 0; f < fields.length; f += 1) {
      var field = fields[f];
      var next = incoming[field];
      if (next === "" || next === null || next === undefined) continue;
      if (mcpFieldChanged(current[field], next)) { current[field] = next; changed = true; }
    }
    // Status: authoritative only when the uploaded file has an M/C
    // Status column — then blank V (Active) and reason/date clear too.
    // Otherwise the stored status/reason/date are left untouched.
    if (statusAuthoritative) {
      var statusFields = ["status", "statusRaw", "stopReason", "stoppedSince"];
      var sf;
      for (sf = 0; sf < statusFields.length; sf += 1) {
        var sfield = statusFields[sf];
        var snext = incoming[sfield] === undefined || incoming[sfield] === null ? "" : incoming[sfield];
        if (mcpFieldChanged(current[sfield] || "", snext)) { current[sfield] = snext; changed = true; }
      }
    }
    if (incoming.dia !== "" && incoming.dia !== null && incoming.dia !== undefined && mcpFieldChanged(current.dia, incoming.dia)) {
      current.dia = incoming.dia;
      current.diaInches = incoming.diaInches !== null && incoming.diaInches !== undefined ? incoming.diaInches : mcpParseDia(incoming.dia);
      changed = true;
    }
    totals[changed ? "updated" : "unchanged"] += 1;
  }
  return { data: { rows: rows, meta: (existing && existing.meta) || emptyMachineProfileData().meta }, result: { totals: totals } };
}
function mcpGroupCounts(rows, field) {
  var map = {};
  var order = [];
  var list = Array.isArray(rows) ? rows : [];
  var i;
  for (i = 0; i < list.length; i += 1) {
    var row = list[i] || {};
    var raw = row[field];
    var display = mcpCellText(raw);
    var norm = mcpGroupKey(raw);
    var key = display === "" ? "Unclassified" : norm;
    if (!map[key]) { map[key] = { key: display === "" ? "Unclassified" : display, norm: key, rows: 0, spellings: {} }; order.push(key); }
    map[key].rows += 1;
    if (display !== "") map[key].spellings[display] = (map[key].spellings[display] || 0) + 1;
  }
  var out = [];
  for (i = 0; i < order.length; i += 1) {
    var e = map[order[i]];
    var best = -1;
    var disp = e.key;
    var sp;
    for (sp in e.spellings) {
      if (e.spellings.hasOwnProperty(sp) && e.spellings[sp] > best) { best = e.spellings[sp]; disp = sp; }
    }
    out.push({ key: disp, norm: e.norm, rows: e.rows });
  }
  out.sort(function (a, b) { return b.rows - a.rows || (a.key < b.key ? -1 : 1); });
  return out;
}
function mcpNaturalCompare(a, b) {
  var pa = String(a == null ? "" : a).split(/(\d+)/);
  var pb = String(b == null ? "" : b).split(/(\d+)/);
  for (var i = 0; i < Math.max(pa.length, pb.length); i += 1) {
    var x = pa[i] == null ? "" : pa[i];
    var y = pb[i] == null ? "" : pb[i];
    if (x === y) continue;
    var nx = Number(x);
    var ny = Number(y);
    if (x !== "" && y !== "" && isFinite(nx) && isFinite(ny)) return nx - ny;
    return x < y ? -1 : 1;
  }
  return 0;
}
function mcpDepartmentFloors(rows) {
  var list = Array.isArray(rows) ? rows : [];
  function rank(norm) { return norm === "KNITTING" ? 0 : norm === "FLAT KNITTING" ? 1 : 2; }
  var depts = mcpGroupCounts(list, "department");
  depts.sort(function (a, b) { return rank(a.norm) - rank(b.norm) || b.rows - a.rows; });
  return depts.map(function (d) {
    var floors = mcpGroupCounts(
      list.filter(function (r) { return normMcpText(r.department) === d.norm; }),
      "floor"
    ).map(function (f) { return { key: f.key, norm: f.norm, rows: f.rows }; });
    floors.sort(function (a, b) { return mcpNaturalCompare(a.key, b.key); });
    return { department: d.key, norm: d.norm, rows: d.rows, floors: floors };
  });
}
function aggregateMachineProfile(rows, scope) {
  var list = Array.isArray(rows) ? rows : [];
  var s = scope || {};
  var scoped = (s.department || s.floor || s.status)
    ? filterMachines(list, {
      department: s.department || "",
      floor: s.floor || "",
      query: "",
      type: "",
      dia: "",
      brand: "",
      model: "",
      status: s.status || ""
    })
    : list;
  var circular = list.filter(function (r) { return normMcpText(r.department) === "KNITTING"; });
  var flat = list.filter(function (r) { return normMcpText(r.department) === "FLAT KNITTING"; });
  var active = list.filter(function (r) { return (r.status || "Active") === "Active"; });
  return {
    total: list.length,
    circular: circular.length,
    circularActive: circular.filter((r) => (r.status || "Active") === "Active").length,
    circularInactive: circular.filter((r) => (r.status || "Active") !== "Active").length,
    circularAttention: circular.filter((r) => (r.status || "Active") === "Inactive" || mcpCellText(r.remarks) !== "" || mcpCellText(r.statusRaw) !== "").length,
    flat: flat.length,
    active: active.length,
    inactive: list.length - active.length,
    attention: list.filter((r) => (r.status || "Active") === "Inactive" || mcpCellText(r.remarks) !== "" || mcpCellText(r.statusRaw) !== "").length,
    scopeTotal: scoped.length,
    scope: (s.department || s.floor || s.status) ? { department: s.department || "", floor: s.floor || "", status: s.status || "" } : null,
    byType: mcpGroupCounts(scoped, "type"),
    byDia: mcpGroupCounts(scoped, "dia"),
    byBrand: mcpGroupCounts(scoped, "brand"),
    byModel: mcpGroupCounts(scoped, "model"),
    byFloor: mcpGroupCounts(list, "floor"),
    byGauge: mcpGroupCounts(scoped, "gauge"),
    byDepartmentFloor: mcpDepartmentFloors(list)
  };
}
function machineProfileFilterOptions(rows) {
  var list = Array.isArray(rows) ? rows : [];
  return {
    types: mcpGroupCounts(list, "type"),
    dias: mcpGroupCounts(list, "dia"),
    brands: mcpGroupCounts(list, "brand"),
    models: mcpGroupCounts(list, "model"),
    floors: mcpGroupCounts(list, "floor")
  };
}
function filterMachines(rows, filters) {
  var list = Array.isArray(rows) ? rows : [];
  var f = filters || {};
  var q = normMcpText(f.query);
  return list.filter(function (r) {
    if (f.department && normMcpText(r.department) !== normMcpText(f.department)) return false;
    if (f.type && mcpGroupKey(r.type) !== mcpGroupKey(f.type)) return false;
    if (f.brand && mcpGroupKey(r.brand) !== mcpGroupKey(f.brand)) return false;
    if (f.model && mcpGroupKey(r.model) !== mcpGroupKey(f.model)) return false;
    if (f.floor && mcpGroupKey(r.floor) !== mcpGroupKey(f.floor)) return false;
    if (f.dia !== "" && f.dia !== null && f.dia !== undefined) {
      var want = mcpParseDia(f.dia);
      if (want !== null) {
        if (r.diaInches === null || Math.abs(r.diaInches - want) > 0.001) return false;
      } else if (mcpGroupKey(r.dia) !== mcpGroupKey(f.dia)) return false;
    }
    if (f.status === "Attention") {
      if ((r.status || "Active") !== "Inactive" && mcpCellText(r.remarks) === "" && mcpCellText(r.statusRaw) === "") return false;
    } else if (f.status && (r.status || "Active") !== f.status) return false;
    if (q) {
      var hay = [r.workCenter, r.mcNumber, r.machineSerial, r.model, r.type, r.brand, r.remarks, r.statusRaw].map(function (v) { return normMcpText(v); }).join(" ");
      if (hay.indexOf(q) < 0) return false;
    }
    return true;
  });
}
function getMachineByWorkCenter(rows, workCenter) {
  var key = mcpMachineKey({ workCenter: workCenter });
  if (!key) return null;
  var list = Array.isArray(rows) ? rows : [];
  var i;
  for (i = 0; i < list.length; i += 1) {
    if (mcpMachineKey(list[i]) === key) return list[i];
  }
  return null;
}
function validateMachineProfileRow(row, existingRows, isEdit, excludeKey) {
  var errors = [];
  var r = row || {};
  if (!mcpCellText(r.workCenter)) errors.push("Work Center (Machine ID) is required.");
  if (!mcpCellText(r.dia) || mcpParseDia(r.dia) === null) errors.push("Dia is required (e.g. 30\").");
  if (!mcpCellText(r.department)) {
    errors.push("Department is required (Knitting or Flat Knitting).");
  } else if (["KNITTING", "FLAT KNITTING"].indexOf(normMcpText(r.department)) < 0) {
    errors.push("Department must be Knitting or Flat Knitting.");
  }
  if (!mcpCellText(r.type)) errors.push("Machine Type is required.");
  if (!mcpCellText(r.floor)) errors.push("Floor is required.");
  if (r.status && ["Active", "Inactive"].indexOf(r.status) < 0) errors.push("Status must be Active or Inactive.");
  var numericFields = [["gauge", "Gauge"], ["needle", "NO Needle"], ["feeder", "Feeder"], ["capacityKg", "Machine Capacity (Kg)"], ["stdRpm", "Standard RPM"], ["runRpm", "Running RPM"], ["extraCylinderGauge", "Extra Cylinder Gauge"], ["extraCylinderPcs", "Extra Cylinder Pcs"]];
  var i;
  for (i = 0; i < numericFields.length; i += 1) {
    var v = r[numericFields[i][0]];
    if (v !== "" && v !== null && v !== undefined && (typeof v !== "number" || !isFinite(v) || v < 0)) {
      errors.push(numericFields[i][1] + " must be a number.");
    }
  }
  var key = mcpMachineKey(r);
  if (key && key !== normMcpText(excludeKey || "")) {
    var list = Array.isArray(existingRows) ? existingRows : [];
    for (i = 0; i < list.length; i += 1) {
      if (mcpMachineKey(list[i]) === key) { errors.push("A machine with Work Center " + mcpCellText(r.workCenter) + " already exists."); break; }
    }
  }
  return errors;
}
var MCP_PROD_DENOM = 25.4 * 36 * 840 * 2.2046;
function machineFormulaCapacityKgPerDay(machine, fabric) {
  var m = machine || {};
  var f = fabric || {};
  var missing = [];
  var sl = mcpParseNumber(f.stitchLengthMm);
  var count = mcpParseNumber(f.yarnCountNe);
  var eff = mcpParseNumber(f.efficiencyPct);
  var hours = mcpParseNumber(f.dailyHours);
  if (sl === null || sl <= 0) missing.push("Stitch Length (mm)");
  if (count === null || count <= 0) missing.push("Yarn Count (Ne)");
  if (eff === null || eff <= 0 || eff > 100) missing.push("Efficiency (%)");
  if (hours === null || hours <= 0 || hours > 24) missing.push("Daily Working Hours");
  if (m.needle === null || m.needle === undefined) missing.push("NO Needle (not listed for this machine)");
  if (m.feeder === null || m.feeder === undefined) missing.push("Feeder (not listed for this machine)");
  var rpm = null;
  var rpmUsed = null;
  if (typeof m.runRpm === "number" && m.runRpm > 0) { rpm = m.runRpm; rpmUsed = "running"; }
  else if (typeof m.stdRpm === "number" && m.stdRpm > 0) { rpm = m.stdRpm; rpmUsed = "standard"; }
  if (rpm === null) missing.push("RPM (neither Running nor Standard RPM is listed)");
  if (missing.length) return { kgPerDay: null, rpmUsed: rpmUsed, missing: missing };
  var kgPerDay = (m.needle * sl * m.feeder * rpm * 60 * hours * (eff / 100)) / (MCP_PROD_DENOM * count);
  return { kgPerDay: kgPerDay, rpmUsed: rpmUsed, missing: [] };
}
function calculateMachineRequirement(machines, input) {
  var inp = input || {};
  var list = (Array.isArray(machines) ? machines : []).filter(function (m) { return (m.status || "Active") === "Active"; });
  var requiredKg = mcpParseNumber(inp.requiredKg);
  var requiredDia = mcpParseDia(inp.requiredDia);
  var fabric = inp.fabric || {};
  // User-excluded machines (uncheck in the UI) stay in `entries` — greyed
  // out, unchecked, re-includable — but never count toward the totals, the
  // minimal set, or matchingCount. (Before 1.0.45 the IPC pre-filtered them
  // out, so their checkbox vanished with the row and an excluded machine
  // could never be re-included without reloading the page.)
  var excludedSet = {};
  (inp.excludedWorkCenters || []).forEach(function (w) { excludedSet[String(w).toUpperCase()] = true; });
  var missingInputs = [];
  if (requiredKg === null || requiredKg <= 0) missingInputs.push("Required Production (KG)");
  if (requiredDia === null) missingInputs.push("Required Machine Dia");
  var fabricMissing = [];
  if (mcpParseNumber(fabric.stitchLengthMm) === null) fabricMissing.push("Stitch Length (mm)");
  if (mcpParseNumber(fabric.yarnCountNe) === null) fabricMissing.push("Yarn Count (Ne)");
  if (mcpParseNumber(fabric.efficiencyPct) === null) fabricMissing.push("Efficiency (%)");
  if (mcpParseNumber(fabric.dailyHours) === null) fabricMissing.push("Daily Working Hours");
  var withCapacity = list.map(function (m) {
    var formula = machineFormulaCapacityKgPerDay(m, fabric);
    return {
      machine: m,
      excluded: !!excludedSet[String(m.workCenter).toUpperCase()],
      listedKg: typeof m.capacityKg === "number" ? m.capacityKg : null,
      formulaKgPerDay: formula.kgPerDay,
      rpmUsed: formula.rpmUsed,
      formulaMissing: formula.missing
    };
  });
  // Totals, minimal set and counts use the available (non-excluded) entries
  // only; the excluded entries are carried along for display only.
  var available = withCapacity.filter(function (e) { return !e.excluded; });
  var totalListedKg = 0;
  var i;
  for (i = 0; i < available.length; i += 1) totalListedKg += available[i].listedKg || 0;
  var withFormula = available.filter(function (e) { return e.formulaKgPerDay !== null; });
  var totalFormulaKgPerDay = 0;
  for (i = 0; i < withFormula.length; i += 1) totalFormulaKgPerDay += withFormula[i].formulaKgPerDay;
  var result = {
    requiredKg: requiredKg,
    requiredDia: requiredDia,
    matchingCount: available.length,
    formulaAvailableCount: withFormula.length,
    totalListedKg: totalListedKg,
    totalFormulaKgPerDay: withFormula.length ? totalFormulaKgPerDay : null,
    missingInputs: missingInputs,
    fabricMissing: fabricMissing,
    entries: withCapacity,
    excludedCount: withCapacity.length - available.length,
    selectedWorkCenters: [],
    requiredCount: null,
    estimatedDaysAll: null,
    estimatedDaysMinimal: null,
    shortageKg: null,
    extraKgPerDay: null
  };
  if (missingInputs.length || fabricMissing.length || !withFormula.length || requiredKg === null) {
    return result;
  }
  var sorted = withFormula.slice().sort(function (a, b) { return b.formulaKgPerDay - a.formulaKgPerDay || (a.machine.workCenter < b.machine.workCenter ? -1 : 1); });
  var sum = 0;
  var selected = [];
  for (i = 0; i < sorted.length; i += 1) {
    selected.push(sorted[i]);
    sum += sorted[i].formulaKgPerDay;
    if (sum >= requiredKg) break;
  }
  result.selectedWorkCenters = selected.map(function (e) { return e.machine.workCenter; });
  result.requiredCount = selected.length;
  result.estimatedDaysAll = requiredKg / totalFormulaKgPerDay;
  result.estimatedDaysMinimal = requiredKg / sum;
  result.shortageKg = Math.max(0, requiredKg - totalFormulaKgPerDay);
  result.extraKgPerDay = Math.max(0, totalFormulaKgPerDay - requiredKg);
  return result;
}
function machineProfileMasterHeader() {
  return [
    "Company Name", "Department", "Floor", "Work Center", "M/C Number",
    "DIA", "Gauge", "Extra Cylinder Gauge", "Extra Cylinder Pcs",
    "NO Needle", "Type", "Model", "Capitalized On", "Machine Serial",
    "Brand", "Origin", "Feeder", "Machine Capacity (Kg)", "Asset",
    "Standard RPM", "Running RPM", "M/C Status", "Status", "Remarks"
  ];
}
function machineProfileToAoA(rows) {
  var list = (Array.isArray(rows) ? rows : []).slice().sort(function (a, b) { return (a.sl || 0) - (b.sl || 0); });
  var aoa = [machineProfileMasterHeader()];
  var i;
  for (i = 0; i < list.length; i += 1) {
    var r = list[i];
    // M/C Status (V) and Status must agree in every file we write: the
    // parser reads V only, so an Inactive machine with an empty raw V
    // would come back Active on reload. That is exactly what an admin
    // form edit produces (the form has no stop-reason/date fields, so
    // statusRaw stays "") — write "Inactive" into V then, so the status
    // survives the round-trip. A file-originated Inactive keeps its raw
    // "Electrical Problem from- ..." text untouched; Active stays blank.
    var statusRaw = (r.statusRaw !== undefined && r.statusRaw !== null ? r.statusRaw : "");
    if (!statusRaw && r.status === "Inactive") statusRaw = "Inactive";
    aoa.push([
      r.company !== undefined && r.company !== null ? r.company : "",
      r.department !== undefined && r.department !== null ? r.department : "",
      r.floor !== undefined && r.floor !== null ? r.floor : "",
      r.workCenter !== undefined && r.workCenter !== null ? r.workCenter : "",
      r.mcNumber !== undefined && r.mcNumber !== null ? r.mcNumber : "",
      r.dia !== undefined && r.dia !== null ? r.dia : "",
      r.gauge !== undefined && r.gauge !== null ? r.gauge : "",
      r.extraCylinderGauge !== undefined && r.extraCylinderGauge !== null ? r.extraCylinderGauge : "",
      r.extraCylinderPcs !== undefined && r.extraCylinderPcs !== null ? r.extraCylinderPcs : "",
      r.needle !== undefined && r.needle !== null ? r.needle : "",
      r.type !== undefined && r.type !== null ? r.type : "",
      r.model !== undefined && r.model !== null ? r.model : "",
      r.capitalizedOn !== undefined && r.capitalizedOn !== null ? r.capitalizedOn : "",
      r.machineSerial !== undefined && r.machineSerial !== null ? r.machineSerial : "",
      r.brand !== undefined && r.brand !== null ? r.brand : "",
      r.origin !== undefined && r.origin !== null ? r.origin : "",
      r.feeder !== undefined && r.feeder !== null ? r.feeder : "",
      r.capacityKg !== undefined && r.capacityKg !== null ? r.capacityKg : "",
      r.asset !== undefined && r.asset !== null ? r.asset : "",
      r.stdRpm !== undefined && r.stdRpm !== null ? r.stdRpm : "",
      r.runRpm !== undefined && r.runRpm !== null ? r.runRpm : "",
      statusRaw,
      r.status !== undefined && r.status !== null ? r.status : "Active",
      r.remarks !== undefined && r.remarks !== null ? r.remarks : ""
    ]);
  }
  return aoa;
}
function machineRequirementToAoA(result, input) {
  var r = result || {};
  // Listed capacity unit (1.0.45): Flat Knitting counts pieces, Circular
  // Knitting counts kg. Numbers never change — only the label.
  var aoaEntries = r.entries || [];
  var aoaHasFlat = false;
  var aoaHasCircular = false;
  var aoaI;
  for (aoaI = 0; aoaI < aoaEntries.length; aoaI += 1) {
    if ((aoaEntries[aoaI].machine || {}).department === "Flat Knitting") aoaHasFlat = true;
    if ((aoaEntries[aoaI].machine || {}).department === "Knitting") aoaHasCircular = true;
  }
  var listedUnit = (input || {}).department === "Flat Knitting" ? "Pcs"
    : (input || {}).department === "Knitting" ? "Kg"
    : aoaHasFlat && !aoaHasCircular ? "Pcs"
    : aoaHasCircular && !aoaHasFlat ? "Kg"
    : aoaHasFlat && aoaHasCircular ? "Kg / Pcs" : "Kg";
  function listedCell(e) {
    if (e.listedKg === null || e.listedKg === undefined) return "";
    var n = Number(e.listedKg).toLocaleString();
    return listedUnit === "Kg / Pcs" ? n + " " + ((e.machine || {}).department === "Flat Knitting" ? "pcs" : "kg") : e.listedKg;
  }
  function round2(v) { return v === null || v === undefined ? "" : Math.round(v * 100) / 100; }
  var aoa = [
    ["Machine Requirement Calculation"],
    ["Required Production (KG)", r.requiredKg !== null && r.requiredKg !== undefined ? r.requiredKg : ""],
    ["Required Machine Dia", r.requiredDia !== null && r.requiredDia !== undefined ? r.requiredDia + '"' : ""],
    ["Matching machines (Active)", r.matchingCount !== null && r.matchingCount !== undefined ? r.matchingCount : 0],
    ["Machines with formula capacity", r.formulaAvailableCount !== null && r.formulaAvailableCount !== undefined ? r.formulaAvailableCount : 0],
    ["Total listed capacity (" + listedUnit + ") — as listed in profile", r.totalListedKg !== null && r.totalListedKg !== undefined ? r.totalListedKg : ""],
    ["Total formula capacity (Kg/Day)", round2(r.totalFormulaKgPerDay)],
    ["Required machine count", r.requiredCount !== null && r.requiredCount !== undefined ? r.requiredCount : ""],
    ["Estimated days (all matching machines)", round2(r.estimatedDaysAll)],
    ["Estimated days (minimal set)", round2(r.estimatedDaysMinimal)],
    ["Shortage (KG)", round2(r.shortageKg)],
    ["Extra capacity (Kg/Day)", round2(r.extraKgPerDay)],
    [],
    ["Work Center", "Type", "Dia", "Gauge", "Brand", "Model", "Floor", "Feeder", "Running RPM", "Listed Capacity (" + listedUnit + ")", "Formula Capacity (Kg/Day)", "Selected"]
  ];
  var entries = r.entries || [];
  var i;
  // The export lists the calculated result only — user-excluded machines
  // are left out (they are still visible, greyed out, in the on-screen
  // result so they can be re-included).
  for (i = 0; i < entries.length; i += 1) {
    var e = entries[i];
    if (e.excluded) continue;
    var m = e.machine || {};
    aoa.push([
      m.workCenter !== undefined && m.workCenter !== null ? m.workCenter : "",
      m.type !== undefined && m.type !== null ? m.type : "",
      m.dia !== undefined && m.dia !== null ? m.dia : "",
      m.gauge !== undefined && m.gauge !== null ? m.gauge : "",
      m.brand !== undefined && m.brand !== null ? m.brand : "",
      m.model !== undefined && m.model !== null ? m.model : "",
      m.floor !== undefined && m.floor !== null ? m.floor : "",
      m.feeder !== undefined && m.feeder !== null ? m.feeder : "",
      m.runRpm !== undefined && m.runRpm !== null ? m.runRpm : "",
      listedCell(e),
      round2(e.formulaKgPerDay),
      (r.selectedWorkCenters || []).indexOf(m.workCenter) >= 0 ? "Yes" : ""
    ]);
  }
  return aoa;
}
// MACHINE-PROFILE-ENGINE-END


// SAP Assistant seed (1.0.27; authenticated-only since 1.0.65): signed-in
// users with module access see the data without any upload. The seed is the merged/deduped
// dataset built from the user's SAP_Assistant.xlsx (see
// build-sap-assistant-seed.mjs); it loads LAZILY on first open of the
// module, never on page load. A failed load leaves the view empty instead
// of breaking the page (same graceful pattern as the other seeds).
// Table rows are arrays aligned with `columns` in the seed file; convert
// them back to objects here — the merge logic itself is untouched.
function sapSeedToData(seed) {
  var data = emptySapData();
  data.sheetOrder = (seed.sheetOrder || []).slice();
  Object.keys(seed.tables || {}).forEach(function (id) {
    var t = seed.tables[id];
    var columns = (t.columns || []).slice();
    data.tables[id] = {
      id: t.id || id,
      name: t.name,
      kind: "data",
      columns: columns,
      rows: (t.rows || []).map(function (arr) {
        var row = {};
        columns.forEach(function (col, i) { row[col] = arr[i] == null ? "" : String(arr[i]); });
        return row;
      })
    };
  });
  Object.keys(seed.guides || {}).forEach(function (id) {
    var g = seed.guides[id];
    data.guides[id] = {
      id: g.id || id,
      name: g.name,
      kind: "guide",
      grid: (g.grid || []).map(function (r) { return (r || []).map(function (v) { return v == null ? "" : String(v); }); })
    };
  });
  return data;
}

var sapAssistantSeedState = { tried: false, loading: null };

async function ensureSapAssistantSeed() {
  if ((sapAssistantSession.data.sheetOrder || []).length) return;
  if (sapAssistantSeedState.tried) return;
  if (sapAssistantSeedState.loading) return sapAssistantSeedState.loading;
  sapAssistantSeedState.loading = (async function () {
    try {
      var serverMaster = await fetchServerMaster("sapAssistant");
      if (serverMaster && serverMaster.denied) { sapAssistantSeedState.tried = true; return; }
      if (serverMaster && serverMaster.payload.tables) {
        // Prune to the current 7 tables (1.0.76) even if the stored
        // master still holds removed tables.
        sapAssistantSession.data = normalizeSapAssistantData(serverMaster.payload);
        sapAssistantSession.meta = { filename: serverMaster.master.sourceFilename || "SAP Assistant.xlsx", uploadedAt: serverMaster.master.updatedAt, size: 0 };
        sapAssistantSeedState.tried = true;
        return;
      }
      var seed = await fetchMasterJson("/api/seed/sap-assistant.json");
      var data = normalizeSapAssistantData(sapSeedToData(seed));
      if (!(data.sheetOrder || []).length) throw new Error("SAP Assistant seed is empty.");
      sapAssistantSession.data = data;
      sapAssistantSession.meta = { filename: seed.file || "SAP_Assistant_Template.xlsx", uploadedAt: seed.generatedAt || null, size: 0 };
    } catch (error) {
      // Graceful: leave the view empty instead of breaking the page.
      sapAssistantSeedState.tried = true;
    }
  })();
  await sapAssistantSeedState.loading;
  sapAssistantSeedState.tried = true;
}

  // SAP Assistant session (1.0.26): in-memory only, like the yarn master —
  // a reload drops the data (documented limit). VIEW needs sign-in +
  // module access (1.0.65); UPLOAD and DOWNLOAD are admin-only.
  var sapAssistantSession = { data: emptySapData(), meta: null, lastUpload: null };

  async function getSapAssistantState() {
    await ensureSapAssistantSeed();
    // Exactly the 7 tables in the user's serial order (1.0.76).
    var data = normalizeSapAssistantData(sapAssistantSession.data);
    sapAssistantSession.data = data;
    var sheets = data.sheetOrder.map(function (id) {
      var table = data.tables[id];
      return { id: id, name: table.name, kind: "data", rows: table.rows.length };
    });
    return {
      ok: true,
      masterReady: sheets.length > 0,
      canUpload: await bomCheckV2IsAdmin(),
      canDownload: await bomCheckV2IsAdmin(),
      masterFile: sapAssistantSession.meta ? sapAssistantSession.meta.filename : null,
      masterUpdatedAt: sapAssistantSession.meta ? sapAssistantSession.meta.uploadedAt : null,
      sourceFile: sapAssistantSession.meta ? sapAssistantSession.meta.filename : null,
      lastUpload: sapAssistantSession.lastUpload,
      sheets: sheets
    };
  }

  async function getSapAssistantSheet(payload) {
    await ensureSapAssistantSeed();
    var page = sapAssistantSheetPage(sapAssistantSession.data, payload && payload.id, payload && payload.query, payload && payload.page, payload && payload.pageSize);
    if (!page) return { ok: false, message: "Sheet not found." };
    page.ok = true;
    return page;
  }

  function readSapAssistantWorkbookGrid(file) {
    var XLSXLib = requireSheetJS();
    return file.arrayBuffer().then(function (buf) {
      var wb = XLSXLib.read(buf, { type: "array", cellDates: true });
      return wb.SheetNames.map(function (name) {
        return { name: name, aoa: XLSXLib.utils.sheet_to_json(wb.Sheets[name], { header: 1, defval: "", raw: false, dateNF: "dd.mm.yyyy" }) };
      });
    });
  }

  async function uploadSapAssistantFile(options) {
    try {
      requireSheetJS();
      if (!(await bomCheckV2IsAdmin())) return { ok: false, message: "Access Restricted. Please sign in as Admin to upload an SAP Assistant file." };
      var chosen = await masterFileForUpload("sapAssistant", ".xlsx,.xls", options);
      if (chosen.result) return chosen.result;
      var file = chosen.file;
      var grids = await readSapAssistantWorkbookGrid(file);
      var parsed = parseSapAssistantGrids(grids);
      if (!parsed.ok) return { ok: false, message: parsed.message };
      if (chosen.stageOnly) return stagedMasterResult("sapAssistant", file, masterFilePreview(file, Number(parsed.rows ? parsed.rows.length : Object.keys(parsed.tables || {}).reduce(function (n, id) { return n + ((parsed.tables[id] && parsed.tables[id].rows) ? parsed.tables[id].rows.length : 0); }, 0)).toLocaleString() + " SAP Assistant rows"));
      await ensureSapAssistantSeed();
      var merged = mergeSapAssistantData(sapAssistantSession.data, parsed);
      sapAssistantSession.data = merged.data;
      sapAssistantSession.meta = { filename: file.name, uploadedAt: new Date().toISOString(), size: file.size || 0 };
      sapAssistantSession.lastUpload = {
        filename: file.name,
        at: new Date().toISOString(),
        added: merged.result.totals.added,
        updated: merged.result.totals.updated,
        unchanged: merged.result.totals.unchanged,
        skipped: merged.result.totals.skipped
      };
      var t = merged.result.totals;
      return {
        ok: true,
        message: "SAP Assistant merged: " + t.added + " new, " + t.updated + " updated, " + t.unchanged + " unchanged, " + t.skipped + " skipped." + masterSavedNote(await persistMaster("sapAssistant", sapAssistantSession.data, file.name)),
        result: merged.result,
        state: await getSapAssistantState()
      };
    } catch (error) {
      return { ok: false, message: error && error.message ? error.message : String(error) };
    }
  }

  async function downloadSapAssistantMaster() {
    try {
      if (!(await bomCheckV2IsAdmin())) return { ok: false, message: "Access Restricted. Please sign in as Admin to download an SAP Assistant file." };
      await ensureSapAssistantSeed();
      var sheets = buildSapAssistantSheets(sapAssistantSession.data);
      if (!sheets.length) return { ok: false, message: "No SAP Assistant master file is available yet. Upload a file first." };
      var XLSXLib = requireSheetJS();
      var wb = XLSXLib.utils.book_new();
      sheets.forEach(function (sheet) {
        XLSXLib.utils.book_append_sheet(wb, XLSXLib.utils.aoa_to_sheet(sheet.aoa), sheet.name);
      });
      await downloadXlsxWorkbook(wb, "SAP Assistant.xlsx");
      return { ok: true, message: "SAP Assistant master downloaded: SAP Assistant.xlsx", path: "SAP Assistant.xlsx" };
    } catch (error) {
      return { ok: false, message: error && error.message ? error.message : String(error) };
    }
  }


  // Knitting Team session (1.0.29): bundled seed + in-memory admin merge, like
  // SAP Assistant. VIEW needs sign-in + module access (1.0.65). UPLOAD and
  // SOP edit are admin-only. SALARY IS
  // NEVER HERE: the seed has no salary column (refused at load if one
  // appears), uploads are stripped of salary right after parsing, and
  // every response carries salaryAllowed: false. A reload drops uploads
  // and SOP edits (documented web limit, same as SAP Assistant).
  var manpowerSeedState = { tried: false, loading: null };
  var manpowerSession = { data: emptyManpowerData(), meta: null, lastUpload: null };

  function mpSeedToData(seed) {
    var columns = seed.columns || [];
    var hasSalary = columns.some(function (c) { return String(c).toLowerCase().indexOf("salar") >= 0; });
    if (hasSalary) throw new Error("Knitting Team seed contains a salary column — refusing to load.");
    var rows = (seed.rows || []).map(function (arr, i) {
      // No salary keys at all on web — not even null (a key named
      // "salary" must never appear in a web row object).
      var r = { sl: i + 1 };
      columns.forEach(function (c, j) { r[c] = arr[j] == null ? "" : arr[j]; });
      return r;
    });
    return { rows: rows, meta: { sourceFile: seed.file || null, updatedAt: seed.generatedAt || null } };
  }

  async function ensureManpowerSeed() {
    if ((manpowerSession.data.rows || []).length) return;
    if (manpowerSeedState.tried) return;
    if (manpowerSeedState.loading) return manpowerSeedState.loading;
    manpowerSeedState.loading = (async function () {
      try {
        var serverMaster = await fetchServerMaster("manpower");
        if (serverMaster && serverMaster.denied) { manpowerSeedState.tried = true; return; }
        var seed = await fetchMasterJson("/api/seed/manpower.json").catch(function () { return null; });
        if (serverMaster && Array.isArray(serverMaster.payload.rows) && serverMaster.payload.rows.length
          && !serverMaster.payload.rows.some(function (r) { return Object.keys(r || {}).some(function (k) { return /salar|sellary/i.test(k); }); })) {
          manpowerSession.uploadHistory = Array.isArray(serverMaster.payload.uploadHistory) ? serverMaster.payload.uploadHistory : [];
          // Bundled Excel refresh (1.0.116): a server master saved
          // before the bundled seed stamp is stale — seed replaces it
          // in memory (photo/SOP preserved). A newer admin upload
          // (updatedAt after the stamp) always wins.
          var seedData = seed ? mpSeedToData(seed) : null;
          if (seedData && seedData.rows.length
            && !(Date.parse(serverMaster.master.updatedAt || "") > Date.parse(seed.generatedAt || ""))) {
            manpowerSession.data = replaceManpowerData({ rows: serverMaster.payload.rows }, seedData).data;
            manpowerSession.meta = { filename: seed.file || "01-Knitting_Team.xlsx", uploadedAt: seed.generatedAt || null, size: 0 };
          } else {
            manpowerSession.data = { rows: serverMaster.payload.rows, meta: { sourceFile: serverMaster.master.sourceFilename, updatedAt: serverMaster.master.updatedAt } };
            manpowerSession.meta = { filename: serverMaster.master.sourceFilename || "Manpawer.xlsx", uploadedAt: serverMaster.master.updatedAt, size: 0 };
          }
          manpowerSeedState.tried = true;
          return;
        }
        if (!seed) throw new Error("Knitting Team seed unavailable.");
        var data = mpSeedToData(seed);
        if (!data.rows.length) throw new Error("Knitting Team seed is empty.");
        manpowerSession.data = data;
        manpowerSession.meta = { filename: seed.file || "Manpawer.xlsx", uploadedAt: seed.generatedAt || null, size: 0 };
      } catch (error) {
        // Graceful: leave the view empty instead of breaking the page.
        manpowerSeedState.tried = true;
      }
    })();
    await manpowerSeedState.loading;
    manpowerSeedState.tried = true;
  }

  async function getManpowerState(payload) {
    await ensureManpowerSeed();
    var data = manpowerSession.data;
    var resolved = resolveManpowerSupervisors(data.rows);
    var isAdmin = await bomCheckV2IsAdmin();
    return {
      ok: true,
      masterReady: data.rows.length > 0,
      canUpload: isAdmin,
      canEditSop: isAdmin,
      canEditPhoto: await mpCanEditPhoto(),
      canDownload: isAdmin,
      salaryAllowed: false,
      masterFile: manpowerSession.meta ? manpowerSession.meta.filename : null,
      masterUpdatedAt: manpowerSession.meta ? manpowerSession.meta.uploadedAt : null,
      sourceFile: manpowerSession.meta ? manpowerSession.meta.filename : null,
      lastUpload: manpowerSession.lastUpload,
      total: data.rows.length,
      agg: aggregateManpower(data.rows, payload && payload.scope),
      unresolvedSupervisors: unresolvedManpowerSupervisors(data.rows, resolved),
      supervisorIds: manpowerSupervisorIds(data.rows, resolved)
    };
  }

  async function getManpowerPeople(payload) {
    await ensureManpowerSeed();
    // Search-first (1.0.30) + dashboard scope (1.0.47): ID/name
    // search AND optional department / floor / designation / supervisor
    // / shift filters — all must match. A scope with no text lists
    // that group's people.
    var rows = filterManpowerPeople(manpowerSession.data.rows, payload);
    var total = rows.length;
    var pageSize = Math.min(200, Math.max(1, Number(payload && payload.pageSize) || 100));
    var pages = Math.max(1, Math.ceil(total / pageSize));
    var page = Math.min(pages, Math.max(1, Number(payload && payload.page) || 1));
    return {
      ok: true,
      total: total,
      page: page,
      pageSize: pageSize,
      pages: pages,
      salaryAllowed: false,
      rows: rows.slice((page - 1) * pageSize, page * pageSize).map(function (r) { return mpWithCurrentShift(r); })
    };
  }

  async function getManpowerPerson(payload) {
    await ensureManpowerSeed();
    var data = manpowerSession.data;
    var person = null;
    data.rows.forEach(function (r) { if (String(r.id) === String(payload && payload.id) || mpPersonKey(r) === String(payload && payload.id)) person = r; });
    if (!person) return { ok: false, message: "Person not found." };
    // 1.0.44: supervisor + team below come ONLY from exact J links.
    var resolved = resolveManpowerSupervisors(data.rows);
    var teamIds = manpowerTeamBelow(data.rows, resolved)[String(person.id)] || [];
    var byId = {};
    data.rows.forEach(function (r) { byId[String(r.id)] = r; });
    var team = teamIds.map(function (id) { return byId[id]; }).filter(function (r) { return !!r; });
    var supervisorId = resolved[String(person.id)] || null;
    var supervisor = supervisorId ? byId[supervisorId] : null;
    return {
      ok: true,
      salaryAllowed: false,
      person: mpWithCurrentShift(person),
      team: team.map(function (r) { return mpWithCurrentShift(r); }),
      supervisor: supervisor ? mpWithCurrentShift(supervisor) : null,
      teamCount: team.length
    };
  }

  async function uploadManpowerFile(options) {
    try {
      requireSheetJS();
      if (!(await bomCheckV2IsAdmin())) return { ok: false, message: "Access Restricted. Please sign in as Admin to upload a Knitting Team file." };
      var chosen = await masterFileForUpload("manpower", ".xlsx,.xls", options);
      if (chosen.result) return chosen.result;
      var file = chosen.file;
      var grids = await readManpowerWorkbookGrid(file);
      var parsed = parseManpowerGrids(grids);
      if (!parsed.ok) return { ok: false, message: parsed.message };
      // SALARY NEVER REACHES THE WEB STORE: strip it right after parsing.
      parsed.rows = stripManpowerSalary(parsed.rows);
      await ensureManpowerSeed();
      var preview = manpowerReplacePreview(manpowerSession.data, parsed);
      if (chosen.stageOnly) {
        var pv = preview.totals;
        return stagedMasterResult("manpower", file, masterFilePreview(file,
          preview.total.toLocaleString() + " people — Save REPLACES the directory: "
          + pv.added + " new, " + pv.updated + " updated, " + pv.unchanged + " unchanged, "
          + pv.removed + " removed" + (preview.removedNames.length ? " (" + preview.removedNames.join(", ") + (pv.removed > preview.removedNames.length ? ", …" : "") + ")" : "")
          + (pv.duplicates ? ", " + pv.duplicates + " duplicate IDs ignored" : "")
          + (pv.skipped ? ", " + pv.skipped + " skipped" : "")
          + ". Photos and written SOPs are kept. Backup is kept in upload history."));
      }
      var backupRows = manpowerSession.data.rows;
      var replaced = replaceManpowerData(manpowerSession.data, parsed);
      manpowerSession.data = replaced.data;
      manpowerSession.meta = { filename: file.name, uploadedAt: new Date().toISOString(), size: file.size || 0 };
      var t = replaced.result.totals;
      manpowerSession.lastUpload = {
        filename: file.name, at: new Date().toISOString(),
        added: t.added, updated: t.updated, unchanged: t.unchanged,
        removed: t.removed, skipped: t.skipped, total: replaced.data.rows.length
      };
      manpowerSession.uploadHistory = (manpowerSession.uploadHistory || []).concat([manpowerSession.lastUpload]).slice(-20);
      return {
        ok: true,
        message: "Knitting Team replaced from Excel: " + replaced.data.rows.length + " people (" + t.added + " new, " + t.updated + " updated, " + t.unchanged + " unchanged, " + t.removed + " removed, " + t.skipped + " skipped)." + masterSavedNote(await persistMaster("manpower", { rows: stripManpowerSalary(manpowerSession.data.rows), uploadHistory: manpowerSession.uploadHistory }, file.name)),
        result: replaced.result,
        state: await getManpowerState()
      };
    } catch (error) {
      return { ok: false, message: error && error.message ? error.message : String(error) };
    }
  }

  function readManpowerWorkbookGrid(file) {
    var XLSXLib = requireSheetJS();
    return file.arrayBuffer().then(function (buf) {
      var wb = XLSXLib.read(buf, { type: "array", cellDates: true });
      return wb.SheetNames.map(function (name) {
        return { name: name, aoa: XLSXLib.utils.sheet_to_json(wb.Sheets[name], { header: 1, defval: "", raw: false, dateNF: "dd.mm.yyyy" }) };
      });
    });
  }

  async function downloadManpowerMaster() {
    try {
      if (!(await bomCheckV2IsAdmin())) return { ok: false, message: "Access Restricted. Please sign in as Admin to download the Knitting Team master." };
      await ensureManpowerSeed();
      var rows = manpowerSession.data.rows;
      if (!rows.length) return { ok: false, message: "No Knitting Team data is available yet." };
      var XLSXLib = requireSheetJS();
      var wb = XLSXLib.utils.book_new();
      XLSXLib.utils.book_append_sheet(wb, XLSXLib.utils.aoa_to_sheet(manpowerToAoA(stripManpowerSalary(rows))), "2027");
      await downloadXlsxWorkbook(wb, "Manpower.xlsx");
      return { ok: true, message: "Knitting Team master downloaded: Manpower.xlsx", path: "Manpower.xlsx" };
    } catch (error) {
      return { ok: false, message: error && error.message ? error.message : String(error) };
    }
  }

  async function downloadManpowerTeam() {
    try {
      if (!(await bomCheckV2IsAdmin())) return { ok: false, message: "Access Restricted. Admin only can download the Team Excel." };
      await ensureManpowerSeed();
      var rows = manpowerSession.data.rows;
      if (!rows.length) return { ok: false, message: "No Knitting Team data is available yet." };
      if (typeof window === "undefined" || !window.JSZip) return { ok: false, message: "Excel library not loaded." };
      var XLSXLib = requireSheetJS();
      var sheet = mpTeamSheetData(rows);
      var wb = XLSXLib.utils.book_new();
      var ws = XLSXLib.utils.aoa_to_sheet(sheet.aoa);
      ws["!cols"] = MP_TEAM_SHEET_WIDTHS.map(function (w) { return { wch: Math.max(1, w - 0.83203125) }; });
      XLSXLib.utils.book_append_sheet(wb, ws, "Team");
      var buf = XLSXLib.write(wb, { bookType: "xlsx", type: "array" });
      var zip = await window.JSZip.loadAsync(buf);
      zip.file("xl/styles.xml", MP_TEAM_SHEET_STYLES_XML);
      var xml = await zip.file("xl/worksheets/sheet1.xml").async("string");
      zip.file("xl/worksheets/sheet1.xml", mpTeamSheetStyleXml(xml, sheet.styles));
      var blob = await zip.generateAsync({ type: "blob", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
      triggerDownload(blob, "Knitting Team.xlsx");
      return { ok: true, message: "Team Excel downloaded: Knitting Team.xlsx", path: "Knitting Team.xlsx" };
    } catch (error) {
      return { ok: false, message: error && error.message ? error.message : String(error) };
    }
  }

  async function saveManpowerSop(payload) {
    if (!(await bomCheckV2IsAdmin())) return { ok: false, message: "Access Restricted. Please sign in as Admin to edit an SOP." };
    await ensureManpowerSeed();
    var person = null;
    manpowerSession.data.rows.forEach(function (r) { if (String(r.id) === String(payload && payload.id)) person = r; });
    if (!person) return { ok: false, message: "Person not found." };
    person.sop = String(payload && payload.sop || "").trim();
    var sopSaved = await persistMaster("manpower", { rows: stripManpowerSalary(manpowerSession.data.rows) },
      manpowerSession.meta ? manpowerSession.meta.filename : "");
    return { ok: true, message: "SOP saved." + masterSavedNote(sopSaved) };
  }

  // Person photo (1.0.102): admin changes/removes a person's photo.
  // Stored in the Knitting Team master rows and persisted online, so every
  // user (web + desktop sync) sees it. Empty photo = remove.
  async function saveManpowerPhoto(payload) {
    // 1.0.107: own photo allowed (profile sync); others Admin/Sub Admin.
    var isSelfPhoto = Boolean(payload && payload.id)
      && String(payload.id).trim().toLowerCase() === String(currentUsername || "").trim().toLowerCase();
    if (!isSelfPhoto && !(await mpCanEditPhoto())) return { ok: false, message: "Access Restricted. Admin only can change a person photo." };
    var photo = validMpPhoto(payload && payload.photo);
    if (payload && payload.photo && !photo) {
      return { ok: false, message: "That photo could not be used. Please choose a PNG, JPG or WebP image." };
    }
    await ensureManpowerSeed();
    var person = null;
    manpowerSession.data.rows.forEach(function (r) { if (String(r.id) === String(payload && payload.id)) person = r; });
    if (!person) return { ok: false, message: "Person not found." };
    person.photo = photo;
    person.photoUpdatedAt = new Date().toISOString();
    // Own-photo saves go through the server own-photo route (a normal
    // user has no master-upload permission); editor saves publish the
    // whole master as before.
    var photoSaved = isSelfPhoto && !(await mpCanEditPhoto())
      ? await persistOwnPhoto(photo, person.photoUpdatedAt)
      : await persistManpowerPhotos();
    return { ok: true, photo: photo, message: (photo ? "Photo saved." : "Photo removed.") + masterSavedNote(photoSaved) };
  }

  // Bulk person photos (1.0.102): matched by Employee ID from the file
  // name. dryRun = preview only; Save applies all + one online persist.
  // Re-uploading the same ID replaces that person's photo.
  async function saveManpowerPhotos(payload) {
    if (!(await mpCanEditPhoto())) return { ok: false, message: "Access Restricted. Admin only can upload person photos." };
    var items = payload && Array.isArray(payload.items) ? payload.items.slice(0, 2000) : [];
    if (!items.length) return { ok: false, message: "No photos were selected." };
    await ensureManpowerSeed();
    var byId = {};
    manpowerSession.data.rows.forEach(function (r) { byId[String(r.id).trim().toLowerCase()] = r; });
    var matched = [];
    var unmatched = [];
    var seen = {};
    var duplicates = 0;
    items.forEach(function (item) {
      var person = byId[String(item && item.id || "").trim().toLowerCase()];
      var photo = validMpPhoto(item && item.photo);
      if (!person || !photo) { unmatched.push(String(item && (item.filename || item.id) || "")); return; }
      if (seen[String(person.id)]) duplicates += 1;
      seen[String(person.id)] = true;
      matched.push({ person: person, photo: photo });
    });
    var matchedCount = Object.keys(seen).length;
    var preview = {
      ok: true,
      matchedCount: matchedCount,
      unmatchedCount: unmatched.length,
      unmatched: unmatched.slice(0, 50),
      duplicates: duplicates,
      matched: Object.keys(seen).slice(0, 50)
    };
    if (payload && payload.dryRun) {
      preview.message = matchedCount + " photo(s) matched, " + unmatched.length + " unmatched.";
      return preview;
    }
    if (!matched.length) {
      preview.ok = false;
      preview.message = "No photo matched an Employee ID. File name must start with the Employee ID, e.g. 31001625.jpg.";
      return preview;
    }
    matched.forEach(function (entry) { entry.person.photo = entry.photo; entry.person.photoUpdatedAt = new Date().toISOString(); });
    var saved = await persistManpowerPhotos();
    preview.message = matchedCount + " photo(s) saved"
      + (unmatched.length ? ", " + unmatched.length + " unmatched skipped" : "")
      + "." + masterSavedNote(saved);
    return preview;
  }

  // Machine Profile session (1.0.33): bundled seed + in-memory admin merge,
  // like Knitting Team / SAP Assistant. VIEW needs sign-in + module access
  // (1.0.65). UPLOAD, Add/Edit/Delete are admin-only. A reload drops
  // uploads and edits (documented web
  // limit, same as Knitting Team / SAP Assistant).
  var machineProfileSeedState = { tried: false, loading: null };
  var machineProfileSession = { data: emptyMachineProfileData(), meta: null, lastUpload: null };

  function mcpSeedToData(seed) {
    var columns = seed.columns || [];
    var rows = (seed.rows || []).map(function (arr, i) {
      var r = { sl: i + 1 };
      columns.forEach(function (c, j) { r[c] = arr[j] == null ? "" : arr[j]; });
      return r;
    });
    return { rows: rows, meta: { sourceFile: seed.file || null, updatedAt: seed.generatedAt || null } };
  }


// Bundled Machine Profile Remarks / M/C Status (user file
// 02._Machine_Profile.xlsx 2026-12-19: col V = M/C Status, col X = Remarks,
// 51 machines). Fill blanks only, so the details show after update even
// before the file is Upload & Merged; uploaded values always win.
const MCP_BUNDLED_STATUS_REMARKS = {"CKMC1004": {"statusRaw": "Electrical Problem from- 01.11.2025", "remarks": "Motherboad Problem & Stitch Cam Problem That’S Why Needle Butt Decay Problem"}, "CKMC1029": {"statusRaw": "Electrical Problem from- 01.01.2025", "remarks": "Motherboad , Relay Card & Take Down Controller Problem"}, "CKMC1009": {"statusRaw": "Electrical Problem from- 30.03.2026", "remarks": "Motherboad & Stripping  Controller Problem"}, "CKMC1017": {"statusRaw": "Problematic m/c", "remarks": "Reversing Magnet Problem; Only 2 Finger Can Run Out Of 4 Finger"}, "CKMC1018": {"statusRaw": "Electrical Problem from- 12.11.2025", "remarks": "Motherboad & Reversing Magnet Problem"}, "CKMC1027": {"statusRaw": "Problematic m/c", "remarks": "Reversing Magnet Problem; Only 1 Finger Can Run Out Of 4 Finger"}, "CKMC1032": {"statusRaw": "Problematic m/c", "remarks": "Take Down R/R Tention Not Work Properly"}, "CKMC1016": {"statusRaw": "Problematic m/c", "remarks": "Only Specific Prog Can Do Due To Jacquard Controlling Problem That'S Why Some Time Miss Command Create & Complex Design Not Possible To Knit"}, "CKMC1025": {"statusRaw": "Electrical Problem from- 09.07.2026", "remarks": "Electrical Card Problem & Zero Sensor Problem"}, "CKMC1033": {"statusRaw": "Electrical Problem from- 20.09.2026", "remarks": "Stipping Controller & Cpu Card Problem.Only Specific Prog Can Do Due To Jacquard Controlling Problem That'S Why Some Time Miss Command Create & Complex Design Not Possible To Knit"}, "CKMC1038": {"statusRaw": "Electrical Problem from- 01.11.2026", "remarks": "Only Specific Prog Can Do Due To Jacquard Controlling Problem That'S Why Some Time Miss Command Create & Complex Design Not Possible To Knit; Reversing Magnet Problem That’S Why Only One Finger Working Out Of 4 Finger"}, "CKMC1042": {"statusRaw": "Problematic m/c", "remarks": "Only Specific Prog Can Do Due To Cam ,Positive Feeder, Cylinder , Yarn Carrier Corrosion   & M/C Main Bearing Problem  That’S Why Line Mark ,Pine Hole,Berry Mark Problem Create; Only  Pipping Run"}, "CKMC1046": {"statusRaw": "Problematic m/c", "remarks": "Only Specific Prog Can Do Due To Cam ,Positive Feeder, Cylinder,Yarn Carrier Corrosion  & M/C Main Bearing Problem  That’S Why Line Mark ,Pine Hole,Berry Mark Problem Create; Only Puma Plated Pipping Run"}, "CKMC1048": {"statusRaw": "Cylinder problem", "remarks": "Lycra S/Jersy Fabric Line Mark Problem Due Cylinder Corrosion Problem"}, "CKMC1049": {"statusRaw": "Cylinder problem", "remarks": "Lycra S/Jersy Fabric Line Mark Problem Due Cylinder Corrosion Problem"}, "CKMC1050": {"statusRaw": "Cylinder problem", "remarks": "Lycra S/Jersy Fabric Line Mark Problem Due Cylinder Corrosion Problem"}, "CKMC1051": {"statusRaw": "Cylinder problem", "remarks": "Lycra S/Jersy Fabric Line Mark Problem Due Cylinder Corrosion Problem"}, "CKMC1052": {"statusRaw": "Cylinder problem", "remarks": "Lycra S/Jersy Fabric Line Mark Problem Due Cylinder Corrosion Problem;"}, "CKMC1053": {"statusRaw": "Cylinder problem", "remarks": "Bird'S Eye Fabric Not Possible To Knit Due Cylinder Corrosion Problem"}, "CKMC1054": {"statusRaw": "Cylinder problem", "remarks": "Bird'S Eye Fabric Not Possible To Knit Due Cylinder Corrosion Problem"}, "CKMC1055": {"statusRaw": "Cylinder problem", "remarks": "Bird'S Eye Fabric Not Possible To Knit Due Cylinder Corrosion Problem;"}, "CKMC1044": {"statusRaw": "Problematic m/c", "remarks": "Only Specific Prog Can Do Due To Cam ,Positive Feeder, Yarn Carrier Corrosion   & M/C Main Bearing Problem ; Only P/Interlock & Puma Plated Pipping Run"}, "CKMC1045": {"statusRaw": "Problematic m/c", "remarks": "Only Specific Prog Can Do Due To Cam ,Positive Feeder, Cylinder, Yarn Carrier Corrosion    & M/C Main Bearing Problem ;Only P/Interlock & Puma Plated Pipping Run"}, "CKMC1030": {"statusRaw": "Problematic m/c", "remarks": "Only Specific Prog Can Do Due To Cam ,Positive Feeder, Cylinder, Yarn Carrier Corrosion    & M/C Main Bearing Problem"}, "CKMC1036": {"statusRaw": "Problematic m/c", "remarks": "Only Specific Prog Can Do Due To Cam ,Positive Feeder, Cylinder, Yarn Carrier Corrosion    & M/C Main Bearing Problem"}, "CKMC1041": {"statusRaw": "Problematic m/c", "remarks": "Only Specific Prog Can Do Due To Cam ,Positive Feeder, Cylinder, Yarn Carrier Corrosion    & M/C Main Bearing Problem"}, "CKMC1047": {"statusRaw": "Problematic m/c", "remarks": "Only Specific Prog Can Do Due To Cam ,Positive Feeder, Cylinder, Yarn Carrier Corrosion    & M/C Main Bearing Problem"}, "CKMC2003": {"statusRaw": "Electrical Problem from- 04.02.2018", "remarks": "Monitor Card Problem & Mother Boad Problem"}, "CKMC2004": {"statusRaw": "Electrical Problem from- 29.10.2020", "remarks": "Monitor Card Problem"}, "CKMC2005": {"statusRaw": "Electrical Problem from- 06.01.2018", "remarks": "Monitor Card Problem & Mother Boad Problem"}, "CKMC2006": {"statusRaw": "", "remarks": "Small Dia M/C"}, "CKMC2041": {"statusRaw": "Problematic m/c", "remarks": ""}, "CKMC2027": {"statusRaw": "Problematic m/c", "remarks": ""}, "CKMC2028": {"statusRaw": "Problematic m/c", "remarks": ""}, "CKMC2029": {"statusRaw": "Problematic m/c", "remarks": ""}, "CKMC2030": {"statusRaw": "Problematic m/c", "remarks": ""}, "CKMC2031": {"statusRaw": "Problematic m/c", "remarks": ""}, "CKMC2032": {"statusRaw": "Problematic m/c", "remarks": ""}, "CKMC2037": {"statusRaw": "Cylinder problem", "remarks": ""}, "CKMC2038": {"statusRaw": "Cylinder problem", "remarks": ""}, "CKMC2039": {"statusRaw": "Problematic m/c", "remarks": "Higher Stitch Length Not Possible For Pipping Rib Due To M/C Capacity Limitation"}, "CKMC2040": {"statusRaw": "Problematic m/c", "remarks": "Higher Stitch Length Not Possible For Pipping Rib Due To M/C Capacity Limitation & Gear Box Problem"}, "CKMC2017": {"statusRaw": "Problematic m/c", "remarks": "2 Ply Prog Specially Above 400 Gsm Not Possible Due Take Down Issue"}, "CKMC2018": {"statusRaw": "Problematic m/c", "remarks": "2 Ply Prog Specially Above 400 Gsm Not Possible Due Take Down Issue"}, "CKMC2021": {"statusRaw": "Problematic m/c", "remarks": "2 Ply Prog Specially Above 400 Gsm Not Possible Due Take Down Issue"}, "CKMC3018": {"statusRaw": "", "remarks": "Wear Track Problem( One Kind Of Bearing)& Gear Box Problem"}, "CKMC3015": {"statusRaw": "Problematic m/c", "remarks": "Take Up R/R Problem Only For Polyester Pk Fabric"}, "CKMC3071": {"statusRaw": "Problematic m/c", "remarks": "Cam Box Defact//Specific Fabric Only Ok"}, "CKMC3072": {"statusRaw": "Problematic m/c", "remarks": "Cam Box Defact & Positive Feeder Defact //Specific Fabric Only Ok"}, "CKMC3070": {"statusRaw": "Electrical Problem from- 21.11.2025", "remarks": "Motherboad Problem"}, "FKMC2043": {"statusRaw": "Electrical Problem from- 31.08.2026", "remarks": "Motherboad Problem"}};
function applyBundledMachineStatusRemarks(rows) {
  for (const row of Array.isArray(rows) ? rows : []) {
    const d = MCP_BUNDLED_STATUS_REMARKS[String(row?.workCenter || "").trim().toUpperCase()];
    if (!d) continue;
    if (!String(row.remarks || "").trim() && d.remarks) row.remarks = d.remarks;
    if (!String(row.statusRaw || "").trim() && d.statusRaw) {
      row.statusRaw = d.statusRaw;
      const parsed = mcpParseStoppedStatus(d.statusRaw);
      if (!row.stopReason) row.stopReason = parsed.stopReason;
      if (!row.stoppedSince) row.stoppedSince = parsed.stoppedSince;
    }
  }
  return rows;
}

  async function ensureMachineProfileSeed() {
    if ((machineProfileSession.data.rows || []).length) return;
    if (machineProfileSeedState.tried) return;
    if (machineProfileSeedState.loading) return machineProfileSeedState.loading;
    machineProfileSeedState.loading = (async function () {
      try {
        var serverMaster = await fetchServerMaster("machineProfile");
        if (serverMaster && serverMaster.denied) { machineProfileSeedState.tried = true; return; }
        if (serverMaster && Array.isArray(serverMaster.payload.rows) && serverMaster.payload.rows.length) {
          machineProfileSession.data = { rows: applyBundledMachineStatusRemarks(serverMaster.payload.rows), meta: { sourceFile: serverMaster.master.sourceFilename, updatedAt: serverMaster.master.updatedAt } };
          machineProfileSession.meta = { filename: serverMaster.master.sourceFilename || "Machine_profile.xls", uploadedAt: serverMaster.master.updatedAt, size: 0 };
          machineProfileSeedState.tried = true;
          return;
        }
        var seed = await fetchMasterJson("/api/seed/machine-profile.json");
        var data = mcpSeedToData(seed);
        if (!data.rows.length) throw new Error("Machine Profile seed is empty.");
        data.rows = applyBundledMachineStatusRemarks(data.rows);
        machineProfileSession.data = data;
        machineProfileSession.meta = { filename: seed.file || "Machine_profile.xls", uploadedAt: seed.generatedAt || null, size: 0 };
      } catch (error) {
        // Graceful: leave the view empty instead of breaking the page.
        machineProfileSeedState.tried = true;
      }
    })();
    await machineProfileSeedState.loading;
    machineProfileSeedState.tried = true;
  }

  function mcpFilterOptions(agg) {
    return {
      types: agg.byType.map(function (e) { return e.key; }),
      dias: agg.byDia.map(function (e) { return e.key; }),
      brands: agg.byBrand.map(function (e) { return e.key; }),
      models: agg.byModel.map(function (e) { return e.key; }),
      floors: agg.byFloor.map(function (e) { return e.key; })
    };
  }

  async function getMachineProfileState(scope) {
    await ensureMachineProfileSeed();
    var data = machineProfileSession.data;
    var isAdmin = await bomCheckV2IsAdmin();
    // Dashboard scope (1.0.45, Floor-wise click / department card click):
    // the breakdown boxes recompute over the scoped machines; the top
    // cards and the filter dropdown options stay global (all machines).
    // The renderer passes the desktop IPC payload shape { scope: {...} }
    // (the desktop handler unwraps payload.scope); unwrap it here too —
    // without this the scope was ignored and scopeTotal stayed 322.
    var realScope = (scope && scope.scope !== undefined) ? scope.scope : scope;
    var agg = aggregateMachineProfile(data.rows, realScope || null);
    var aggAll = aggregateMachineProfile(data.rows);
    return {
      ok: true,
      masterReady: data.rows.length > 0,
      canUpload: isAdmin,
      canEdit: isAdmin,
      canDownload: isAdmin,
      masterFile: machineProfileSession.meta ? machineProfileSession.meta.filename : null,
      masterUpdatedAt: machineProfileSession.meta ? machineProfileSession.meta.uploadedAt : null,
      sourceFile: machineProfileSession.meta ? machineProfileSession.meta.filename : null,
      lastUpload: machineProfileSession.lastUpload,
      total: data.rows.length,
      agg: agg,
      filterOptions: mcpFilterOptions(aggAll)
    };
  }

  async function getMachineProfileMachines(payload) {
    await ensureMachineProfileSeed();
    var rows = filterMachines(machineProfileSession.data.rows, {
      department: payload && payload.department || "",
      query: payload && payload.query || "",
      type: payload && payload.type || "",
      dia: payload && payload.dia || "",
      brand: payload && payload.brand || "",
      model: payload && payload.model || "",
      floor: payload && payload.floor || "",
      status: payload && payload.status || ""
    });
    var total = rows.length;
    var pageSize = Math.min(200, Math.max(1, Number(payload && payload.pageSize) || 100));
    var pages = Math.max(1, Math.ceil(total / pageSize));
    var page = Math.min(pages, Math.max(1, Number(payload && payload.page) || 1));
    return { ok: true, total: total, page: page, pageSize: pageSize, pages: pages, rows: rows.slice((page - 1) * pageSize, page * pageSize) };
  }

  async function getMachineProfileMachine(payload) {
    await ensureMachineProfileSeed();
    var machine = getMachineByWorkCenter(machineProfileSession.data.rows, String(payload && payload.workCenter || ""));
    if (!machine) return { ok: false, message: "Machine not found." };
    return { ok: true, machine: machine };
  }

  async function saveMachineProfileMachine(payload) {
    if (!(await bomCheckV2IsAdmin())) return { ok: false, message: "Access Restricted. Please sign in as Admin to add or edit a machine." };
    await ensureMachineProfileSeed();
    var machine = {};
    Object.keys(payload && payload.machine || {}).forEach(function (k) { machine[k] = payload.machine[k]; });
    machine.workCenter = String(machine.workCenter || "").trim().toUpperCase();
    var diaInches = mcpParseDia(machine.dia);
    if (diaInches == null) return { ok: false, message: "DIA must be a number, e.g. 30 or 30\"." };
    machine.dia = diaInches + "\"";
    machine.diaInches = diaInches;
    if (machine.capitalizedOn) {
      var parsedDate = mcpParseDate(machine.capitalizedOn);
      if (!parsedDate) return { ok: false, message: "Capitalized On must be a date (YYYY-MM-DD)." };
      machine.capitalizedOn = parsedDate;
    } else {
      machine.capitalizedOn = "";
    }
    machine.status = machine.status === "Inactive" ? "Inactive" : "Active";
    var data = machineProfileSession.data;
    var errors = validateMachineProfileRow(machine, data.rows, !payload || !payload.isAdd, payload && payload.isAdd ? null : machine.workCenter);
    if (errors.length) return { ok: false, message: errors.join(" ") };
    var isAdd = !!(payload && payload.isAdd);
    // The Edit form has no stop-reason/date fields: keep the stored ones
    // when the machine stays Inactive, clear them when it is set Active.
    if (isAdd) {
      machine.statusRaw = "";
      machine.stopReason = "";
      machine.stoppedSince = "";
    } else {
      var existingRow = null;
      data.rows.forEach(function (r) { if (String(r.workCenter).toUpperCase() === machine.workCenter) existingRow = r; });
      if (machine.status === "Active" || !existingRow) {
        machine.statusRaw = "";
        machine.stopReason = "";
        machine.stoppedSince = "";
      } else {
        machine.statusRaw = existingRow.statusRaw || "";
        machine.stopReason = existingRow.stopReason || "";
        machine.stoppedSince = existingRow.stoppedSince || "";
      }
    }
    if (isAdd) {
      machine.sl = data.rows.length + 1;
      data.rows.push(machine);
    } else {
      var index = -1;
      data.rows.forEach(function (r, i) { if (String(r.workCenter).toUpperCase() === machine.workCenter) index = i; });
      if (index < 0) return { ok: false, message: "Machine not found." };
      machine.sl = data.rows[index].sl;
      data.rows[index] = machine;
    }
    var machineSaved = await persistMaster("machineProfile", { rows: data.rows },
      machineProfileSession.meta ? machineProfileSession.meta.filename : "");
    return { ok: true, message: (isAdd ? ("Machine " + machine.workCenter + " added.") : ("Machine " + machine.workCenter + " updated.")) + masterSavedNote(machineSaved), machine: machine };
  }

  async function deleteMachineProfileMachine(payload) {
    if (!(await bomCheckV2IsAdmin())) return { ok: false, message: "Access Restricted. Please sign in as Admin to delete a machine." };
    await ensureMachineProfileSeed();
    var workCenter = String(payload && payload.workCenter || "").trim().toUpperCase();
    var data = machineProfileSession.data;
    var index = -1;
    data.rows.forEach(function (r, i) { if (String(r.workCenter).toUpperCase() === workCenter) index = i; });
    if (index < 0) return { ok: false, message: "Machine not found." };
    data.rows.splice(index, 1);
    var deleteSaved = await persistMaster("machineProfile", { rows: data.rows },
      machineProfileSession.meta ? machineProfileSession.meta.filename : "");
    return { ok: true, message: "Machine " + workCenter + " deleted." + masterSavedNote(deleteSaved) };
  }

  async function uploadMachineProfileFile(options) {
    try {
      requireSheetJS();
      if (!(await bomCheckV2IsAdmin())) return { ok: false, message: "Access Restricted. Please sign in as Admin to upload a Machine Profile file." };
      var chosen = await masterFileForUpload("machineProfile", ".xlsx,.xls", options);
      if (chosen.result) return chosen.result;
      var file = chosen.file;
      var grids = await readMachineProfileWorkbookGrid(file);
      var parsed = parseMachineProfileGrids(grids);
      if (!parsed.ok) return { ok: false, message: parsed.message };
      if (chosen.stageOnly) return stagedMasterResult("machineProfile", file, masterFilePreview(file, Number(parsed.rows ? parsed.rows.length : Object.keys(parsed.tables || {}).reduce(function (n, id) { return n + ((parsed.tables[id] && parsed.tables[id].rows) ? parsed.tables[id].rows.length : 0); }, 0)).toLocaleString() + " Machine Profile rows"));
      await ensureMachineProfileSeed();
      var merged = mergeMachineProfileData(machineProfileSession.data, parsed);
      machineProfileSession.data = merged.data;
      machineProfileSession.meta = { filename: file.name, uploadedAt: new Date().toISOString(), size: file.size || 0 };
      machineProfileSession.lastUpload = {
        filename: file.name,
        at: new Date().toISOString(),
        added: merged.result.totals.added,
        updated: merged.result.totals.updated,
        unchanged: merged.result.totals.unchanged,
        skipped: merged.result.totals.skipped
      };
      var t = merged.result.totals;
      return {
        ok: true,
        message: "Machine Profile merged: " + t.added + " new, " + t.updated + " updated, " + t.unchanged + " unchanged, " + t.skipped + " skipped." + masterSavedNote(await persistMaster("machineProfile", { rows: machineProfileSession.data.rows }, file.name)),
        result: merged.result,
        state: await getMachineProfileState()
      };
    } catch (error) {
      return { ok: false, message: error && error.message ? error.message : String(error) };
    }
  }

  function readMachineProfileWorkbookGrid(file) {
    var XLSXLib = requireSheetJS();
    return file.arrayBuffer().then(function (buf) {
      var wb = XLSXLib.read(buf, { type: "array", cellDates: true });
      return wb.SheetNames.map(function (name) {
        return { name: name, aoa: XLSXLib.utils.sheet_to_json(wb.Sheets[name], { header: 1, defval: "", raw: false, dateNF: "dd.mm.yyyy" }) };
      });
    });
  }

  async function downloadMachineProfileMaster() {
    try {
      if (!(await bomCheckV2IsAdmin())) return { ok: false, message: "Access Restricted. Please sign in as Admin to download a Machine Profile." };
      await ensureMachineProfileSeed();
      var rows = machineProfileSession.data.rows;
      if (!rows.length) return { ok: false, message: "No Machine Profile data is available yet." };
      var XLSXLib = requireSheetJS();
      var wb = XLSXLib.utils.book_new();
      XLSXLib.utils.book_append_sheet(wb, XLSXLib.utils.aoa_to_sheet(machineProfileToAoA(rows)), "Machine Profile");
      await downloadXlsxWorkbook(wb, "Machine Profile.xlsx");
      return { ok: true, message: "Machine Profile master downloaded: Machine Profile.xlsx", path: "Machine Profile.xlsx" };
    } catch (error) {
      return { ok: false, message: error && error.message ? error.message : String(error) };
    }
  }

  function mcpCalcMachines(payload) {
    var rows = filterMachines(machineProfileSession.data.rows, {
      department: payload && payload.department || "Knitting",
      query: "",
      type: payload && payload.type || "",
      dia: payload && payload.requiredDia || "",
      brand: payload && payload.brand || "",
      model: payload && payload.model || "",
      floor: payload && payload.floor || "",
      status: "Active"
    });
    var result = calculateMachineRequirement(rows, {
      requiredKg: Number(payload && payload.requiredKg) || 0,
      requiredDia: Number(payload && payload.requiredDia) || 0,
      fabric: payload && payload.fabric || {},
      excludedWorkCenters: payload && payload.excludedWorkCenters || []
    });
    return result;
  }

  async function calculateMachineProfileRequirement(payload) {
    await ensureMachineProfileSeed();
    return { ok: true, result: mcpCalcMachines(payload) };
  }

  async function downloadMachineProfileRequirement(payload) {
    try {
      if (!(await bomCheckV2IsAdmin())) return { ok: false, message: "Access Restricted. Please sign in as Admin to download a Machine Profile." };
      await ensureMachineProfileSeed();
      var result = mcpCalcMachines(payload);
      var XLSXLib = requireSheetJS();
      var wb = XLSXLib.utils.book_new();
      XLSXLib.utils.book_append_sheet(wb, XLSXLib.utils.aoa_to_sheet(machineRequirementToAoA(result, payload || {})), "Requirement");
      var stamp = new Date().toISOString().slice(0, 10);
      await downloadXlsxWorkbook(wb, "Machine Requirement-" + stamp + ".xlsx");
      return { ok: true, message: "Machine requirement exported: Machine Requirement-" + stamp + ".xlsx", path: "Machine Requirement-" + stamp + ".xlsx" };
    } catch (error) {
      return { ok: false, message: error && error.message ? error.message : String(error) };
    }
  }

  // ---- Frozen-master uploads + ready-file persistence (1.0.64) -----
  // Desktop replaces these master files wholesale. Online the parsed
  // compact shape is stored in Supabase masters and served to
  // everyone; the bundled seed is the fallback. Main-Admin-only.
  async function uploadZkngMaster(pickedFile, options) {
    try {
      requireSheetJS();
      var chosen = await masterFileForUpload("zkng", ".xlsx,.xls", options, pickedFile);
      if (chosen.result) return chosen.result;
      var file = chosen.file;
      var wb = await readWorkbookAllSheets(file);
      var sheetName = wb.SheetNames[0];
      var ws = wb.Sheets[sheetName];
      var XLSXLib = requireSheetJS();
      var cells = {};
      for (var r = 1; r <= 4; r += 1) {
        for (var c = 0; c < 162; c += 1) {
          var ref = XLSXLib.utils.encode_cell({ r: r - 1, c: c });
          var cell = ws[ref];
          if (!cell) continue;
          var out = {};
          if (cell.t !== undefined) out.t = cell.t;
          if (cell.f !== undefined) out.f = cell.f;
          if (cell.v !== undefined) out.v = cell.v instanceof Date ? cell.v.toISOString() : cell.v;
          if (cell.z !== undefined) out.z = cell.z;
          if (out.v !== undefined || out.f !== undefined) cells[ref] = out;
        }
      }
      if (Object.keys(cells).filter(function (r) { return /^[A-Z]+4$/.test(r); }).length < 50) return { ok: false, message: "ZKNG template row 4 is missing or incomplete. Nothing was changed." };
      if (chosen.stageOnly) return stagedMasterResult("zkng", file, masterFilePreview(file, wb.SheetNames.length + " sheets"));
      var saved = await replaceServerMaster("zkng",
        { source: file.name, sheetName: sheetName, columns: 162, templateRow: 4, cells: cells },
        file.name, "ZKNG Master");
      if (!saved.ok) return saved;
      zkngSession.state = Object.assign({}, zkngSession.state, {
        zkngMasterFile: file.name, zkngMasterUpdatedAt: new Date().toISOString(),
      });
      return { ok: true, message: "ZKNG Master replaced and published to all users: " + file.name, state: zkngSession.state };
    } catch (error) {
      return { ok: false, message: error && error.message ? error.message : String(error) };
    }
  }
  async function uploadRoutingMaster(pickedFile, options) {
    try {
      requireSheetJS();
      var chosen = await masterFileForUpload("routing", ".xlsx,.xls", options, pickedFile);
      if (chosen.result) return chosen.result;
      var file = chosen.file;
      var wb = await readWorkbookAllSheets(file);
      var sheetName = wb.SheetNames[0];
      var matrix = sheetGrid(wb, sheetName);
      var entries = {};
      matrix.slice(2).forEach(function (masterRow) {
        var link = (String(masterRow[1] || "").trim() + String(masterRow[2] || "").trim()
          + String(masterRow[3] || "").trim()).replace(/\s+/g, "").toLowerCase();
        if (!link || /^coming soon/i.test(link) || entries[link]) return;
        entries[link] = {
          unit: String(masterRow[4] || "").trim(),
          workCentre: String(masterRow[5] || "").trim(),
          controlKey: String(masterRow[6] || "").trim(),
          operationDescription: String(masterRow[7] || "").trim(),
          baseQuantity: String(masterRow[8] || "").trim(),
        };
      });
      if (!Object.keys(entries).length) return { ok: false, message: "No ROUTING lookup rows were found in this master file." };
      if (chosen.stageOnly) return stagedMasterResult("routing", file, masterFilePreview(file, Object.keys(entries).length.toLocaleString() + " ROUTING rows"));
      var saved = await replaceServerMaster("routing",
        { source: file.name, sheetName: sheetName, entries: entries, count: Object.keys(entries).length },
        file.name, "ROUTING Master");
      if (!saved.ok) return saved;
      routingLookupMap = null;
      routingSession.state = Object.assign({}, routingSession.state, {
        masterFile: file.name, masterUpdatedAt: new Date().toISOString(),
      });
      return { ok: true, message: "ROUTING Master updated and published to all users: " + file.name, state: routingSession.state };
    } catch (error) {
      return { ok: false, message: error && error.message ? error.message : String(error) };
    }
  }
  // LSMW / Characteristics masters drive generation (fixed values /
  // template) on desktop and web; the full grid is stored online.
  async function uploadRecordedMaster(key, label, session, statePatch, pickedFile, options) {
    try {
      requireSheetJS();
      var chosen = await masterFileForUpload(key, ".xlsx,.xls", options, pickedFile);
      if (chosen.result) return chosen.result;
      var file = chosen.file;
      var wb = await readWorkbookAllSheets(file);
      var sheetName = wb.SheetNames[0];
      var matrix = sheetGrid(wb, sheetName);
      var dataRows = matrix.filter(function (r) { return r.some(function (v) { return String(v == null ? "" : v).trim() !== ""; }); });
      if (dataRows.length < 2) return { ok: false, message: label + " file has no data rows. Nothing was changed." };
      if (key === "characteristics") {
        var hasHeader = matrix.some(function (row) {
          var cells = (row || []).map(function (v) { return String(v == null ? "" : v).trim().toLowerCase(); });
          return cells.indexOf("material number") >= 0 && cells.indexOf("plant") >= 0;
        });
        if (!hasHeader) return { ok: false, message: "Characteristics Master header row (Material Number / Plant) not found. Nothing was changed." };
      }
      if (key === "lsmwBom") {
        var labels = matrix.map(function (row) { return String((row || [])[0] == null ? "" : row[0]).trim().toLowerCase(); });
        if (labels.indexOf("plant") < 0 || labels.indexOf("bom usage") < 0) {
          return { ok: false, message: "LSMW BOM Master fixed values (Plant / BOM Usage) not found. Nothing was changed." };
        }
      }
      if (chosen.stageOnly) return stagedMasterResult(key, file, masterFilePreview(file, Math.max(0, dataRows.length - 1).toLocaleString() + " rows"));
      var saved = await replaceServerMaster(key,
        { rows: matrix, sheetName: sheetName, fileName: file.name, rowCount: Math.max(0, dataRows.length - 1) },
        file.name, label);
      if (!saved.ok) return saved;
      session.state = Object.assign({}, session.state, statePatch(file.name));
      return { ok: true, message: label + " replaced and published to all users: " + file.name, state: session.state };
    } catch (error) {
      return { ok: false, message: error && error.message ? error.message : String(error) };
    }
  }
  function uploadLsmwBomMaster(pickedFile, options) {
    return uploadRecordedMaster("lsmwBom", "LSMW BOM Master", lsmwSession, function (name) {
      return { lsmwBomMasterFile: name, lsmwBomMasterUpdatedAt: new Date().toISOString() };
    }, pickedFile, options);
  }
  function uploadCharacteristicsMaster(pickedFile, options) {
    return uploadRecordedMaster("characteristics", "Characteristics Master", characteristicsSession, function (name) {
      return { masterFile: name, masterUpdatedAt: new Date().toISOString() };
    }, pickedFile, options);
  }
  async function uploadMasterSection(section, pickedFile, options) {
    if (pickedFile && typeof pickedFile === "object" && !pickedFile.arrayBuffer
        && (pickedFile.file || pickedFile.stageOnly || pickedFile.applyStaged || pickedFile.cancelStaged)) {
      options = pickedFile;
      pickedFile = pickedFile.file || null;
    }
    try {
      requireSheetJS();
      if (section === "zkngMaterialUpload") return uploadZkngMaster(pickedFile, options);
      if (section === "lsmwBomUpload") return uploadLsmwBomMaster(pickedFile, options);
      if (section === "routingUploadFormat") return uploadRoutingMaster(pickedFile, options);
      if (section === "characteristicsUpload") return uploadCharacteristicsMaster(pickedFile, options);
      if (section === "diaWiseSummary") return uploadZSummaryFile(options);
      var chosen = await masterFileForUpload("master-section:" + section, ".xlsx,.xls,.csv", options, pickedFile);
      if (chosen.result) return chosen.result;
      var file = chosen.file;
      var wb = await readWorkbookAllSheets(file);
      if (section === "materials") {
        var fabricSheet = wb.SheetNames.filter(function (n) { return /mastar\s*file/i.test(n); })[0]
          || wb.SheetNames[0];
        var fabricGrid = sheetGrid(wb, fabricSheet);
        var headerIdx = -1;
        for (var i = 0; i < Math.min(fabricGrid.length, 10); i += 1) {
          var joined = (fabricGrid[i] || []).join(" ").toUpperCase();
          if (joined.indexOf("DESCRIPTION") >= 0 && joined.indexOf("FABRIC TYPE") >= 0) { headerIdx = i; break; }
        }
        if (headerIdx < 0) return { ok: false, message: "Fabric Master header row (DESCRIPTION / FABRIC TYPE) was not found in this file." };
        var columns = uniqueHeaders(fabricGrid[headerIdx]);
        var fabricRows = fabricGrid.slice(headerIdx + 1).filter(function (row) {
          return row.some(function (v) { return String(v == null ? "" : v).trim(); });
        }).map(function (row) {
          return columns.map(function (_, idx) {
            var value = row[idx] == null ? "" : row[idx];
            return typeof value === "string" && /^\d+$/.test(value.trim())
              && Number.isSafeInteger(Number(value)) ? Number(value) : value;
          });
        });
        if (!fabricRows.length) return { ok: false, message: "No Fabric Master rows were found in this file." };
        if (chosen.stageOnly) return stagedMasterResult("master-section:" + section, file, masterFilePreview(file, fabricRows.length.toLocaleString() + " Fabric Master rows"));
        var gzipB64 = await gzipTextToB64(JSON.stringify({
          generatedAt: new Date().toISOString(), columns: columns, rows: fabricRows,
        }));
        var fabricSaved = await replaceServerMaster("fabricMaster",
          { gzipB64: gzipB64, columns: columns, rowCount: fabricRows.length },
          file.name, "Fabric Master");
        if (!fabricSaved.ok) return fabricSaved;
        return {
          ok: true,
          message: "Fabric Master uploaded and activated for everyone: " + file.name
            + " (" + fabricRows.length.toLocaleString() + " rows). Search now uses the new master.",
        };
      }
      if (section === "summary" || section === "codeRequirement" || section === "finishType") {
        var sheetName = section === "summary"
          ? (wb.SheetNames.filter(function (n) { return /mastar\s*file/i.test(n); })[0] || wb.SheetNames[0])
          : wb.SheetNames[0];
        var grid = sheetGrid(wb, sheetName);
        var start = 0;
        if (section === "summary") {
          start = grid.findIndex(function (row) {
            return row.some(function (v) { return /buyer/i.test(String(v)); })
              && row.some(function (v) { return /knitted\s*qty/i.test(String(v)); });
          });
          if (start < 0) return { ok: false, message: "Circular Knitting Summary header row (Buyer / Knitted Qty) was not found." };
        }
        var headers = uniqueHeaders(grid[start]);
        var rows = grid.slice(start + 1).filter(function (row) {
          return row.some(function (v) { return String(v == null ? "" : v).trim(); });
        }).map(function (row) {
          var obj = {};
          headers.forEach(function (header, idx) { obj[header] = row[idx] == null ? "" : row[idx]; });
          return obj;
        });
        if (section === "summary") {
          rows = rows.filter(function (row) {
            return String(row["Order NO"] || "").trim() || String(row.Buyer || "").trim();
          });
        }
        if (!rows.length) return { ok: false, message: "No data rows were found in this file." };
        if (chosen.stageOnly) return stagedMasterResult("master-section:" + section, file, masterFilePreview(file, rows.length.toLocaleString() + " rows"));
        var label = section === "summary" ? "Circular Knitting Summary" : section === "finishType" ? "Finish Type Short Name" : "Code Requirement File";
        var payload = section === "codeRequirement"
          ? { rows: grid, sheetName: sheetName, worksheetRange: "", columnWidths: [] }
          : { rows: rows, columns: headers, sheetName: sheetName };
        var saved = await replaceServerMaster(section, payload, file.name, label);
        if (!saved.ok) return saved;
        var state = await getState();
        return {
          ok: true,
          message: "New master file uploaded, activated and published to all users. (" + rows.length.toLocaleString() + " rows)",
          snapshot: state.snapshot,
        };
      }
      return { ok: false, message: "This section does not have a master-file control." };
    } catch (error) {
      return { ok: false, message: error && error.message ? error.message : String(error) };
    }
  }
  async function clearMasterSection(section) {
    var map = {
      materials: ["fabricMaster", "Fabric Master"],
      summary: ["summary", "Circular Knitting Summary"],
      diaWiseSummary: ["diaWiseSummary", "Dia Wise Summary"],
      codeRequirement: ["codeRequirement", "Code Requirement File"],
      routingUploadFormat: ["routing", "ROUTING Master"],
      zkngMaterialUpload: ["zkng", "ZKNG Master"],
      lsmwBomUpload: ["lsmwBom", "LSMW BOM Master"],
      characteristicsUpload: ["characteristics", "Characteristics Master"],
    };
    var entry = map[section];
    if (!entry) return { ok: false, message: "This section does not have a master-file control." };
    var result = await clearServerMaster(entry[0], entry[1]);
    if (result.ok) {
      if (section === "routingUploadFormat") routingLookupMap = null;
      var state = await getState();
      result.snapshot = state.snapshot;
    }
    return result;
  }

  // Generator ready files survive reload (1.0.64): the generated
  // workbook bytes + state are kept in localStorage (cap ~3.5 MB
  // base64 — larger ready files stay session-only and say so in
  // the console; download still works). Browser download progress /
  // blocked events: a Blob download gives no progress or blocked
  // signal in any browser, so there is nothing honest to wire —
  // the download-complete card is the confirmation (documented).
  var READY_CAP_B64 = 3.5 * 1024 * 1024;
  function saveReadyFile(kind, state, files) {
    try {
      var XLSXLib = requireSheetJS();
      var stored = files.map(function (f) {
        if (f.text !== undefined) return { name: f.name, kind: "txt", text: f.text };
        var bytes = XLSXLib.write(f.wb, { bookType: "xlsx", type: "array" });
        return { name: f.name, kind: "xlsx", b64: bytesToB64(new Uint8Array(bytes)) };
      });
      var payload = JSON.stringify({ state: state, files: stored, at: new Date().toISOString() });
      if (payload.length > READY_CAP_B64) return false;
      window.localStorage.setItem("zbom-ready-" + kind, payload);
      return true;
    } catch (error) { return false; }
  }
  function loadReadyFile(kind) {
    try {
      var raw = window.localStorage && window.localStorage.getItem("zbom-ready-" + kind);
      return raw ? JSON.parse(raw) : null;
    } catch (error) { return null; }
  }
  function clearReadyFile(kind) {
    try { window.localStorage.removeItem("zbom-ready-" + kind); } catch (error) {}
  }
  function downloadStoredReady(file) {
    if (file.kind === "txt") return downloadTextFile(file.text, file.name);
    var blob = new Blob([b64ToBytes(file.b64)], {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    });
    return triggerDownload(blob, file.name);
  }

  async function getYarnMasterHistory() {
    await ensureYarnMasterLoaded();
    return { history: yarnMasterSession.history || [] };
  }

  async function uploadBomFileV2() {
    try {
      requireSheetJS();
      if (!(await bomCheckV2IsAdmin())) return { ok: false, message: "Access Restricted. Please sign in as Admin to upload a BOM file." };
      var file = await pickFile(".xlsx,.xls");
      if (!file) return { ok: false, canceled: true };
      var grid = await readInputWorkbookGrid(file);
      var parsed = parseBomCheckV2Grid(grid.aoa);
      if (!parsed.ok) return { ok: false, message: parsed.message };
      var checkable = parsed.rows.filter(function (r) { return r.material; }).length;
      bomCheckV2Session.bomFile = file.name;
      bomCheckV2Session.bomSheetName = grid.sheetName;
      bomCheckV2Session.uploadedAt = new Date().toISOString();
      bomCheckV2Session.headerRow = parsed.headerRow;
      bomCheckV2Session.headers = parsed.headers;
      bomCheckV2Session.hasComponentCol = parsed.hasComponentCol;
      bomCheckV2Session.hasMaterialDescCol = parsed.hasMaterialDescCol;
      bomCheckV2Session.hasComponentDescCol = parsed.hasComponentDescCol;
      bomCheckV2Session.grid = grid.aoa;
      bomCheckV2Session.rows = parsed.rows;
      bomCheckV2Session.runs = [];
      return {
        ok: true,
        message: "BOM file ready: " + file.name + " — " + checkable + " materials to check (" + parsed.rows.length + " rows, " + (parsed.rows.length - checkable) + " skipped).",
        state: await getBomCheckV2State(),
      };
    } catch (error) {
      return { ok: false, message: error && error.message ? error.message : String(error) };
    }
  }

  async function clearBomCheckV2Batch() {
    if (!(await bomCheckV2IsAdmin())) return { ok: false, message: "Access Restricted. Please sign in as Admin to start a new batch." };
    bomCheckV2Session.bomFile = null;
    bomCheckV2Session.bomSheetName = null;
    bomCheckV2Session.uploadedAt = null;
    bomCheckV2Session.headerRow = null;
    bomCheckV2Session.headers = [];
    bomCheckV2Session.hasComponentCol = false;
    bomCheckV2Session.hasMaterialDescCol = false;
    bomCheckV2Session.hasComponentDescCol = false;
    bomCheckV2Session.grid = null;
    bomCheckV2Session.rows = [];
    bomCheckV2Session.runs = [];
    return {
      ok: true,
      message: "Ready for a new batch — select a BOM file.",
      state: await getBomCheckV2State(),
    };
  }

  async function runBomCheckV2() {
    if (!(await bomCheckV2IsAdmin())) return { ok: false, message: "Access Restricted. Please sign in as Admin to run BOM Check." };
    return executeBomCheckV2("check");
  }

  async function recheckBomCheckV2() {
    if (!(await bomCheckV2IsAdmin())) return { ok: false, message: "Access Restricted. Please sign in as Admin to recheck." };
    return executeBomCheckV2("recheck");
  }

  async function downloadBomCheckV2Report() {
    if (!(await bomCheckV2IsAdmin())) return { ok: false, message: "Access Restricted. Please sign in as Admin to download the report." };
    var session = bomCheckV2Session;
    var lastRun = (session.runs || [])[(session.runs || []).length - 1] || null;
    if (!lastRun || !Array.isArray(lastRun.results)) return { ok: false, message: "Run BOM Check first — there is no check result to download yet." };
    if (!session.grid) return { ok: false, message: "The uploaded BOM file is missing. Upload the BOM file again." };
    var XLSXLib = requireSheetJS();
    var headerIdx = (session.headerRow || 1) - 1;
    var resultsByRow = new Map(lastRun.results.map(function (r) { return [r.sheetRow, r]; }));
    var outRows = session.grid.map(function (gridRow, i) {
      var out = (gridRow || []).slice();
      if (i === headerIdx) {
        out.push("BOM Check Status", "BOM Check Comment", "YARN COUNT & PROCESS-1", "FIBRE TYPE", "SPECIAL TREATMENT", "COLOR CODE / COLOR");
      } else {
        var found = resultsByRow.get(i + 1);
        out.push(
          found ? found.status : "",
          found ? found.comment : "",
          found ? (found.fabricK || "") : "",
          found ? (found.fabricFibre || "") : "",
          found ? (found.fabricTreatment || "") : "",
          found ? (found.fabricColor || "") : "",
        );
      }
      return out;
    });
    var columnCount = Math.max.apply(null, outRows.map(function (r) { return r.length; }).concat([2]));
    var widths = [];
    for (var c = 0; c < columnCount; c += 1) {
      var max = 10;
      for (var r = 0; r < Math.min(outRows.length, 201); r += 1) {
        var value = outRows[r] ? outRows[r][c] : undefined;
        var len = value === undefined || value === null ? 0 : String(value).length;
        if (len > max) max = len;
      }
      widths.push({ wch: Math.min(50, Math.max(11, max + 2)) });
    }
    var sheetName = String(session.bomSheetName || "Sheet1").replace(/[\\/?*[\]:]/g, " ").slice(0, 31) || "Sheet1";
    var sheet = XLSXLib.utils.aoa_to_sheet(outRows);
    sheet["!cols"] = widths;
    var lastCol = XLSXLib.utils.encode_col(columnCount - 1);
    sheet["!autofilter"] = { ref: "A" + (headerIdx + 1) + ":" + lastCol + outRows.length };
    var workbook = XLSXLib.utils.book_new();
    XLSXLib.utils.book_append_sheet(workbook, sheet, sheetName);
    var fileName = bomDedupReportName(bomReportName(session.bomFile, lastRun.at));
    await downloadXlsxWorkbook(workbook, fileName);
    return { ok: true, path: fileName, message: "Downloaded " + fileName + " to Downloads." };
  }

  async function getBomCheckV2History() {
    if (await bomCheckV2IsAdmin()) await loadBomServerHistory();
    else if (!bomCheckV2Session.history.length) bomCheckV2Session.history = bomLocalHistory();
    return { history: bomCheckV2Session.history || [] };
  }

  async function clearLsmwBomSession() {
    clearReadyFile("lsmw");
    lsmwSession.state = initialLsmwState();
    lsmwSession.files = null;
    lsmwSession.storedFiles = null;
    lsmwSession.headerRows = null;
    lsmwSession.itemRows = null;
    return { ok: true, message: "LSMW BOM session cleared.", state: lsmwSession.state };
  }

  async function importRoutingMaterial() {
    var gate = await requireModuleAccess("routingUploadFormat", "ROUTING Upload File");
    if (gate) return gate;
    try {
      requireSheetJS();
      var file = await pickFile(".xlsx,.xls,.csv");
      if (!file) return { ok: false, canceled: true };
      var sourceRows = await readInputWorkbook(file);
      if (!sourceRows.length) return { ok: false, message: "No valid Material Code rows were found." };
      var serverRouting = await fetchServerMaster("routing");
      if (serverRouting && serverRouting.denied) {
        return { ok: false, message: serverRouting.message || "Access Denied! You are not authorized to access this module." };
      }
      var lookupData = serverRouting && serverRouting.payload && serverRouting.payload.entries
        ? serverRouting.payload
        : await fetchMasterJson("/api/seed/routing-lookup.json");
      if (serverRouting && serverRouting.payload) routingLookupMap = null;
      var lookup = getRoutingLookup(lookupData);
      var matched = matchRoutingRows(lookup, sourceRows);
      if (!matched.importedRows) return { ok: false, message: "A Material Number or Material Code column is required." };
      var dateStr = todayDateStr();
      var readyFile = "Routing Upload File - Ready-" + dateStr + ".xlsx";
      var hasUnmatched = matched.unmatchedKeys.length > 0;
      var next = Object.assign(initialRoutingState(), {
        materialFile: file.name, generatedAt: new Date().toISOString(),
        importedRows: matched.importedRows, matchedRows: matched.routingRows.length,
        unmatchedRows: matched.unmatchedKeys.length, unmatchedKeys: matched.unmatchedKeys,
        readyFile: hasUnmatched ? null : readyFile,
        ready: !hasUnmatched,
      });
      if (hasUnmatched) {
        routingSession.workbook = null;
        routingSession.filename = null;
      } else {
        routingSession.workbook = buildRoutingWorkbook(matched.routingRows);
        routingSession.filename = readyFile;
      }
      routingSession.state = next;
      routingSession.storedFile = null;
      if (!hasUnmatched && routingSession.workbook) {
        saveReadyFile("routing", next, [{ name: readyFile, wb: routingSession.workbook }]);
      }
      return {
        ok: !hasUnmatched,
        message: hasUnmatched
          ? matched.unmatchedKeys.length + " ROUTING link(s) were not found in the Master file. Admin must update the ROUTING Master."
          : "ROUTING processing completed: " + matched.routingRows.length + " SAP-ready rows generated.",
        state: Object.assign({}, next, { masterReady: true }),
      };
    } catch (error) {
      return { ok: false, message: error && error.message ? error.message : String(error) };
    }
  }

  async function downloadRoutingReady() {
    await getRoutingState();
    if (!routingSession.state.ready || (!routingSession.workbook && !routingSession.storedFile)) {
      return { ok: false, message: "No ready ROUTING Upload file available." };
    }
    var filename = routingSession.workbook
      ? await downloadXlsxWorkbook(routingSession.workbook, routingSession.filename)
      : downloadStoredReady(routingSession.storedFile);
    return { ok: true, path: filename, message: "Downloaded " + filename + " to Downloads." };
  }

  // The desktop uses one clear handler for both Routing and ZKNG
  // (erp:clear-routing-session, kind "routing" | "zkng"); the renderer
  // calls it the same way.
  async function clearRoutingSession(kind) {
    if (kind === "zkng") {
      clearReadyFile("zkng");
      zkngSession.state = initialZkngState();
      zkngSession.workbook = null;
      zkngSession.storedFile = null;
      zkngSession.filename = null;
      return { ok: true, message: "ZKNG session cleared.", state: zkngSession.state };
    }
    clearReadyFile("routing");
    routingSession.state = initialRoutingState();
    routingSession.workbook = null;
    routingSession.storedFile = null;
    routingSession.filename = null;
    return { ok: true, message: "ROUTING session cleared.", state: routingSession.state };
  }

  async function importCharacteristicsMaterial() {
    var gate = await requireModuleAccess("characteristicsUpload", "Characteristics Upload File");
    if (gate) return gate;
    try {
      requireSheetJS();
      var file = await pickFile(".xlsx,.xls,.csv");
      if (!file) return { ok: false, canceled: true };
      var matRows = await readInputWorkbook(file);
      if (!matRows.length) return { ok: false, message: "No valid rows were found in the selected Material Code file." };
      var dateStr = todayDateStr();
      var charMaster = await fetchServerMaster("characteristics");
      if (charMaster && charMaster.denied) {
        return { ok: false, message: charMaster.message || "Access Denied! You are not authorized to access this module." };
      }
      var charConfig = charMaster && charMaster.payload
        ? characteristicsConfigFromGrid(charMaster.payload.rows, charMaster.payload.sheetName)
        : characteristicsConfigFromGrid(null);
      var generated = buildCharacteristicsWorkbook(matRows, charConfig);
      var readyName = "Characteristics Upload File - Ready-" + dateStr + ".xlsx";
      var nextState = Object.assign(initialCharacteristicsState(), {
        materialFile: file.name, generatedAt: new Date().toISOString(),
        importedRows: generated.rowCount, matchedRows: generated.rowCount, unmatchedRows: 0,
        materialReadyFile: readyName, materialReady: true, ready: true,
      });
      characteristicsSession.state = nextState;
      characteristicsSession.workbook = generated.wb;
      characteristicsSession.storedFile = null;
      characteristicsSession.filename = readyName;
      saveReadyFile("characteristics", nextState, [{ name: readyName, wb: generated.wb }]);
      return { ok: true, message: "Processing completed: " + generated.rowCount + " rows added to the Characteristics Upload Ready file.", state: nextState };
    } catch (error) {
      return { ok: false, message: error && error.message ? error.message : String(error) };
    }
  }

  async function downloadCharacteristicsReady() {
    await getCharacteristicsState();
    if (!characteristicsSession.state.materialReady
      || (!characteristicsSession.workbook && !characteristicsSession.storedFile)) {
      return { ok: false, message: "No ready Characteristics Upload file available." };
    }
    var filename = characteristicsSession.workbook
      ? await downloadXlsxWorkbook(characteristicsSession.workbook, characteristicsSession.filename)
      : downloadStoredReady(characteristicsSession.storedFile);
    return { ok: true, path: filename, message: "Downloaded " + filename + " to Downloads." };
  }

  async function clearCharacteristicsSession() {
    clearReadyFile("characteristics");
    characteristicsSession.state = initialCharacteristicsState();
    characteristicsSession.workbook = null;
    characteristicsSession.storedFile = null;
    characteristicsSession.filename = null;
    return { ok: true, message: "Characteristics session cleared.", state: characteristicsSession.state };
  }

  function resetMasterSessions() {
    // Sign-in/sign-out boundary (1.0.65): no seed, ready file or
    // generator session from the previous identity may leak into
    // the next one (guest included).
    mastersCache = {};
    ["zkng", "lsmw", "routing", "characteristics"].forEach(function (kind) {
      try { clearReadyFile(kind); } catch (error) {}
    });
    try {
      zkngSession = { state: initialZkngState(), workbook: null, filename: null, storedFile: null };
      lsmwSession = { state: initialLsmwState(), files: null, storedFiles: null };
      routingSession = { state: initialRoutingState(), workbook: null, filename: null, storedFile: null };
      characteristicsSession = { state: initialCharacteristicsState(), workbook: null, filename: null, storedFile: null };
      routingLookupMap = null;
    } catch (error) { /* sessions not initialised yet */ }
    try {
      sapAssistantSession = { data: emptySapData(), meta: null, lastUpload: null };
      sapAssistantSeedState = { tried: false, loading: null };
      manpowerSession = { data: emptyManpowerData(), meta: null, lastUpload: null };
      manpowerSeedState = { tried: false, loading: null };
      machineProfileSession = { data: emptyMachineProfileData(), meta: null, lastUpload: null };
      machineProfileSeedState = { tried: false, loading: null };
    } catch (error) { /* sessions not initialised yet */ }
    masterVersionsKnown = {};
    masterVersionsBaselined = false;
  }

  // Master propagation poll (1.0.100): compare server versions with
  // what this session loaded; force-reload changed session masters
  // here, and report snapshot masters so the renderer re-fetches
  // state and refreshes the open module. First poll only baselines
  // masters this session has not loaded yet (no notice storm at
  // sign-in); a master loaded from seed/none is already marked, so
  // the first real upload after that is always detected.
  var masterPollInFlight = false;
  var MASTER_LABELS = {
    manpower: "Knitting Team", machineProfile: "Machine Profile",
    sapAssistant: "SAP Assistant", diaWiseSummary: "Dia Wise Summary (Z Summary)",
    zkng: "ZKNG Master", lsmwBom: "LSMW BOM Master", routing: "ROUTING Master",
    characteristics: "Characteristics Master", finishType: "Finish Type Short Name",
    summary: "Circular Knitting Summary", codeRequirement: "Code Requirement File",
    yarnBomCheck: "Yarn for BOM Check", fabricMaster: "Fabric Master",
    departments: "Departments", knittingSop: "Knitting SOP", subcontractStatus: "Subcontract Status",
  };
  async function forceReloadMaster(key, versionInfo) {
    if (key === "manpower") {
      manpowerSession = { data: emptyManpowerData(), meta: null, lastUpload: manpowerSession.lastUpload };
      manpowerSeedState = { tried: false, loading: null };
      await ensureManpowerSeed();
    } else if (key === "machineProfile") {
      machineProfileSession = { data: emptyMachineProfileData(), meta: null, lastUpload: machineProfileSession.lastUpload };
      machineProfileSeedState = { tried: false, loading: null };
      await ensureMachineProfileSeed();
    } else if (key === "sapAssistant") {
      sapAssistantSession = { data: emptySapData(), meta: null, lastUpload: sapAssistantSession.lastUpload };
      sapAssistantSeedState = { tried: false, loading: null };
      await ensureSapAssistantSeed();
    } else if (key === "yarnBomCheck") {
      yarnMasterSession.meta = null;
      yarnMasterSession.byComponent = null;
      await ensureYarnMasterLoaded();
    } else if (key === "routing") {
      routingLookupMap = null;
      if (versionInfo) {
        routingSession.state = Object.assign({}, routingSession.state, {
          masterFile: versionInfo.sourceFilename || routingSession.state.masterFile,
          masterUpdatedAt: versionInfo.updatedAt,
        });
      }
    } else if (key === "zkng") {
      if (versionInfo) {
        zkngSession.state = Object.assign({}, zkngSession.state, {
          zkngMasterFile: versionInfo.sourceFilename || zkngSession.state.zkngMasterFile,
          zkngMasterUpdatedAt: versionInfo.updatedAt,
        });
      }
    } else if (key === "lsmwBom") {
      if (versionInfo) {
        lsmwSession.state = Object.assign({}, lsmwSession.state, {
          masterFile: versionInfo.sourceFilename || lsmwSession.state.masterFile,
          masterUpdatedAt: versionInfo.updatedAt,
        });
      }
    } else if (key === "characteristics") {
      if (versionInfo) {
        characteristicsSession.state = Object.assign({}, characteristicsSession.state, {
          masterFile: versionInfo.sourceFilename || characteristicsSession.state.masterFile,
          masterUpdatedAt: versionInfo.updatedAt,
        });
      }
    } else if (key === "departments") {
      invalidateAdminState();
    }
    // diaWiseSummary / summary / codeRequirement / finishType /
    // fabricMaster live in the snapshot: the renderer re-fetches
    // getState() (which reads the server master) on change.
  }
  async function checkMasterUpdates() {
    if (masterPollInFlight || !getToken()) return { ok: true, changed: [] };
    masterPollInFlight = true;
    try {
      var res = await fetch("/api/masters/versions", { headers: authHeaders() });
      if (!res.ok) return { ok: false, changed: [] };
      var data = await res.json().catch(function () { return null; });
      if (!data || !data.ok || !data.versions) return { ok: false, changed: [] };
      var changed = [];
      var keys = Object.keys(MASTER_LABELS);
      for (var i = 0; i < keys.length; i += 1) {
        var key = keys[i];
        var info = data.versions[key] || null;
        var serverVersion = info ? (info.updatedAt || "uploaded") : "none";
        var known = masterVersionsKnown[key];
        if (known === undefined) {
          masterVersionsKnown[key] = serverVersion;
          continue;
        }
        if (known !== serverVersion) {
          masterVersionsKnown[key] = serverVersion;
          await forceReloadMaster(key, info);
          // forceReload may re-note the version from the payload;
          // keep the server version as the comparison point.
          masterVersionsKnown[key] = serverVersion;
          changed.push({ key: key, label: (info && info.label) || MASTER_LABELS[key] });
        }
      }
      masterVersionsBaselined = true;
      return { ok: true, changed: changed };
    } catch (error) {
      return { ok: false, changed: [] };
    } finally {
      masterPollInFlight = false;
    }
  }


  // ---- Online Messages (1.0.61): desktop window.erp message methods
  // backed by POST /api/messages/<route> (api/_messages.cjs through
  // the api/state.js dispatcher). Shapes match desktop main.cjs.
  async function messageApi(route, payload) {
    var token = getToken();
    if (!token) return { ok: false, message: "Please sign in to message other users." };
    try {
      var res = await fetch("/api/messages/" + route, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json", Authorization: "Bearer " + token },
        body: JSON.stringify(payload || {}),
      });
      var data = await res.json().catch(function () { return null; });
      if (data && typeof data === "object") return data;
      return { ok: false, message: "Messages are not available right now. Please try again later." };
    } catch (error) {
      return { ok: false, message: "Messages are not available right now. Please try again later." };
    }
  }
  async function openMessageAttachment(payload) {
    var result = await messageApi("attachment", payload);
    if (!result.ok || !result.dataUrl) {
      return { ok: false, message: result.message || "This attachment is not available." };
    }
    try {
      var parts = String(result.dataUrl).split(",");
      var binary = atob(parts[1] || "");
      var bytes = new Uint8Array(binary.length);
      for (var i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
      var blob = new Blob([bytes], { type: result.mime || "application/octet-stream" });
      var url = URL.createObjectURL(blob);
      var a = document.createElement("a");
      a.href = url;
      a.download = result.name || "attachment";
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 5000);
      return { ok: true };
    } catch (error) {
      return { ok: false, message: "The attachment could not be opened." };
    }
  }

  // ---- Message Backup (1.0.80): own backup via the messages
  // route (participant-only, server-enforced); the Main Admin
  // "all" scope goes through the Admin Panel endpoint (all
  // companies). The server returns the file itself; the browser
  // saves it to Downloads.
  async function downloadMessageBackup(payload) {
    var token = getToken();
    if (!token) return { ok: false, message: "Please sign in to download your message backup." };
    var scope = payload && payload.scope === "all" ? "all" : "own";
    var url = scope === "all" ? "/api/admin/message-backup" : "/api/messages/backup";
    try {
      var res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
        body: JSON.stringify({
          format: (payload && payload.format) || "xlsx",
          range: (payload && payload.range) || "all",
          from: (payload && payload.from) || "",
          to: (payload && payload.to) || "",
        }),
      });
      if (!res.ok) {
        var data = await res.json().catch(function () { return null; });
        return { ok: false, message: (data && data.message)
          || "The message backup could not be downloaded. Please try again." };
      }
      var disposition = res.headers.get("Content-Disposition") || "";
      var match = disposition.match(/filename="([^"]+)"/);
      var filename = match ? match[1]
        : (scope === "all" ? "ZBOM-Message-Backup.xlsx" : "ZBOM-My-Message-Backup.xlsx");
      var blob = await res.blob();
      var objectUrl = URL.createObjectURL(blob);
      var a = document.createElement("a");
      a.href = objectUrl;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(function () { URL.revokeObjectURL(objectUrl); }, 5000);
      var truncated = res.headers.get("X-ZBOM-Backup-Truncated") === "1";
      return {
        ok: true, filename: filename, truncated: truncated,
        message: "Message backup downloaded: " + filename + "."
          + (truncated
            ? " It reached the 10,000-message limit and holds the newest messages — choose a shorter date range for older messages."
            : ""),
      };
    } catch (error) {
      return { ok: false, message: "The message backup could not be downloaded right now. Please try again later." };
    }
  }

  // ---- Reviews + User Activity (1.0.63): desktop window.erp shapes
  // backed by POST /api/reviews/<route> and /api/activity/<route>
  // (api/_parity.cjs through the api/state.js dispatcher).
  async function parityApi(kind, route, payload) {
    try {
      var res = await fetch("/api/" + kind + "/" + route, {
        method: "POST",
        headers: Object.assign(
          { "Content-Type": "application/json", Accept: "application/json" }, authHeaders()),
        body: JSON.stringify(payload || {}),
      });
      var data = await res.json().catch(function () { return null; });
      if (data && typeof data === "object") return data;
      return { ok: false, message: "This is not available right now. Please try again later." };
    } catch (error) {
      return { ok: false, message: "This is not available right now. Please try again later." };
    }
  }
  // Desktop erp:record-usage: fire-and-forget, signed-in only. The
  // server applies the desktop rules (explicit action whitelist,
  // download label, module-open once-a-minute throttle).
  async function recordUsage(payload) {
    if (!getToken()) return { ok: true, recorded: false };
    var result = await parityApi("activity", "record", payload || {});
    return result && typeof result === "object" ? result : { ok: true };
  }
  // Desktop erp:choose-profile-image: browser file picker, png/jpg/
  // jpeg/webp, 5 MB cap (desktop messages). Large images are
  // downscaled to avatar size before localStorage so the 5 MB cap
  // stays honest in a browser (localStorage holds ~5 MB total).
  function chooseProfileImage() {
    if (!currentUsername) {
      return Promise.resolve({ ok: false, message: "Sign in before changing your profile photo." });
    }
    return new Promise(function (resolve) {
      var input = document.createElement("input");
      input.type = "file";
      input.accept = ".png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp";
      input.style.display = "none";
      document.body.appendChild(input);
      var settled = false;
      function done(result) {
        if (settled) return;
        settled = true;
        input.remove();
        resolve(result);
      }
      input.addEventListener("change", function () {
        var file = input.files && input.files[0];
        if (!file) { done({ ok: false, canceled: true }); return; }
        if (!/\.(png|jpe?g|webp)$/i.test(file.name || "")
          && !/^image\/(png|jpeg|webp)$/.test(file.type || "")) {
          done({ ok: false, message: "Please choose a PNG, JPG or WebP image." });
          return;
        }
        if (file.size > 5 * 1024 * 1024) {
          done({ ok: false, message: "Profile photo must be 5 MB or smaller." });
          return;
        }
        var reader = new FileReader();
        reader.onerror = function () {
          done({ ok: false, message: "The photo could not be read. Please try another image." });
        };
        reader.onload = function () {
          var dataUrl = String(reader.result || "");
          function finish(finalUrl) {
            if (!saveProfileImage(currentUsername, finalUrl)) {
              done({ ok: false, message: "The photo could not be saved in this browser (storage is full). Please try a smaller image." });
              return;
            }
            done({ ok: true, imageDataUrl: finalUrl, message: "Your profile photo was updated." });
          }
          if (dataUrl.length <= 1800000) { finish(dataUrl); return; }
          var img = new Image();
          img.onerror = function () { finish(dataUrl); };
          img.onload = function () {
            try {
              var scale = Math.min(1, 512 / Math.max(img.width, img.height));
              var canvas = document.createElement("canvas");
              canvas.width = Math.max(1, Math.round(img.width * scale));
              canvas.height = Math.max(1, Math.round(img.height * scale));
              canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
              finish(canvas.toDataURL("image/jpeg", 0.85));
            } catch (error) { finish(dataUrl); }
          };
          img.src = dataUrl;
        };
        reader.readAsDataURL(file);
      });
      // Cancel: focus returns to the window with no file chosen.
      window.addEventListener("focus", function onFocus() {
        window.removeEventListener("focus", onFocus);
        window.setTimeout(function () {
          if (!input.files || !input.files.length) done({ ok: false, canceled: true });
        }, 400);
      });
      input.click();
    });
  }


  // ---- Department files + Administration panels (1.0.64) ----------
  var pendingDeptUpload = null;
  async function uploadDepartmentFile(payload) {
    try {
      var scope = payload && payload.scope;
      var department = scope === "material"
        ? "Material Related Files"
        : String((payload && payload.department) || "").trim();
      var fileSlot = String((payload && (payload.fileSlot || payload.slot)) || "").trim();
      if (!fileSlot) return { ok: false, message: "Enter the separate file name / slot before uploading." };
      if (!department) return { ok: false, message: "No department upload permission is assigned to this user." };
      var file = await pickFile("");
      if (!file) return { ok: false, canceled: true };
      if (file.size > 2.5 * 1024 * 1024) {
        return {
          ok: false,
          message: "Department files on the website are limited to 2.5 MB per file. This file is "
            + (file.size / 1024 / 1024).toFixed(1) + " MB — upload it from the desktop app instead.",
        };
      }
      pendingDeptUpload = {
        pendingId: "pending-" + Date.now().toString(36),
        scope: scope || "department", department: department,
        fileSlot: fileSlot, file: file,
      };
      return {
        ok: true, pending: true, pendingId: pendingDeptUpload.pendingId,
        file: file.name, headerCheck: null,
        message: file.name + " selected for " + fileSlot + ". Press Save to make it active.",
      };
    } catch (error) {
      return { ok: false, message: error && error.message ? error.message : String(error) };
    }
  }
  async function saveDepartmentFile(payload) {
    var pending = pendingDeptUpload;
    if (!pending || (payload && payload.pendingId && payload.pendingId !== pending.pendingId)) {
      return { ok: false, message: "Select a file before saving." };
    }
    try {
      var buffer = await pending.file.arrayBuffer();
      var result = await persistApi("dept-upload", {
        department: pending.department,
        fileSlot: pending.fileSlot,
        fileName: pending.file.name,
        size: pending.file.size,
        mime: pending.file.type || "application/octet-stream",
        dataB64: bytesToB64(new Uint8Array(buffer)),
      });
      if (!result.ok) return result;
      pendingDeptUpload = null;
      invalidateAdminState();
      var note = "";
      // Material Related Files also activate the matching master,
      // like desktop (slot name decides the master).
      if (pending.scope === "material") {
        var slot = pending.fileSlot.toLowerCase();
        var masterResult = null;
        if (slot.indexOf("fabric material") >= 0) masterResult = await uploadMasterSection("materials", pending.file);
        else if (slot.indexOf("zkng") >= 0) masterResult = await uploadZkngMaster(pending.file);
        else if (slot.indexOf("lsmw") >= 0) masterResult = await uploadLsmwBomMaster(pending.file);
        else if (slot.indexOf("routing") >= 0) masterResult = await uploadRoutingMaster(pending.file);
        else if (slot.indexOf("code requirement") >= 0) masterResult = await uploadMasterSection("codeRequirement", pending.file);
        if (masterResult) {
          note = masterResult.ok
            ? " " + masterResult.message
            : " WARNING: the master was not activated (" + masterResult.message + ")";
        }
      }
      return { ok: true, message: result.message + note, manifest: result.manifest };
    } catch (error) {
      return { ok: false, message: error && error.message ? error.message : String(error) };
    }
  }
  async function downloadDepartmentFile(id) {
    var result = await persistApi("dept-download", { id: id });
    if (!result.ok) return result;
    var blob = new Blob([b64ToBytes(result.dataB64)], { type: result.mime || "application/octet-stream" });
    triggerDownload(blob, result.file.file);
    return { ok: true, path: result.file.file, message: "Downloaded " + result.file.file + "." };
  }
  async function refreshSubAdmins() {
    invalidateAdminState();
    var accessState = await getAccessState();
    return (accessState.access && accessState.access.subAdmins) || [];
  }
  async function saveSubAdmin(record) {
    record = record || {};
    var employeeId = String(record.employeeId || "").trim().toLowerCase();
    if (!record.fullName || !employeeId || !record.department) {
      return { ok: false, message: "Full Name, Employee ID, and Department are required." };
    }
    if (record.role === "guest") {
      return { ok: false, message: "Guest is not an account role online. Choose Standard User or higher." };
    }
    var existing = (await refreshSubAdmins()).filter(function (u) {
      return String(u.employeeId).toLowerCase() === employeeId;
    })[0];
    if (existing) {
      var updated = await adminApi("users/update", "POST", {
        employeeId: employeeId, fullName: record.fullName, mobile: record.mobile,
        telephone: record.telephone, designation: record.designation,
        department: record.department, company: record.company, active: true,
        username: record.username || "",
      });
      if (!updated.ok) return updated;
      if (record.role && record.role !== existing.role) {
        var roleResult = await adminApi("users/role", "POST", { employeeId: employeeId, role: record.role });
        if (!roleResult.ok) return roleResult;
      }
      return {
        ok: true,
        message: "Account updated for " + record.fullName + " (" + employeeId + ")."
          + (record.password ? " The password field is not used online — use Password Control to issue a temporary password." : ""),
        subAdmins: await refreshSubAdmins(),
      };
    }
    var created = await adminApi("users/create", "POST", {
      fullName: record.fullName, employeeId: employeeId, mobile: record.mobile,
      telephone: record.telephone, designation: record.designation,
      department: record.department, company: record.company || "SFL",
      username: record.username || "",
      role: record.role || "standard_user",
    });
    if (!created.ok) return created;
    return {
      ok: true,
      message: "Account created for " + record.fullName + ". Temporary password (shown once, valid 24 hours): "
        + created.tempPassword + " — the user must change it at first sign-in."
        + (record.password ? " The typed initial password is not used online." : ""),
      tempPassword: created.tempPassword,
      subAdmins: await refreshSubAdmins(),
    };
  }
  async function manageSubAdmin(action) {
    action = action || {};
    var employeeId = String(action.username || "").trim().toLowerCase();
    var result;
    if (action.mode === "delete") {
      result = await adminApi("users/remove", "POST", {
        employeeId: employeeId, reason: "Removed from the Administration panel.",
      });
      if (result.ok) result.message = "Account removed.";
    } else if (action.mode === "toggle") {
      result = await adminApi("users/update", "POST", {
        employeeId: employeeId, active: action.active === true,
      });
      if (result.ok) result.message = action.active ? "Account activated." : "Account deactivated.";
    } else {
      return { ok: false, message: "Invalid account action." };
    }
    if (!result.ok) return result;
    result.subAdmins = await refreshSubAdmins();
    return result;
  }
  async function changeAccountRole(payload) {
    var result = await adminApi("users/role", "POST", {
      employeeId: String((payload && payload.username) || "").toLowerCase(),
      role: payload && payload.role,
    });
    if (!result.ok) return result;
    return { ok: true, message: "Role updated.", subAdmins: await refreshSubAdmins() };
  }
  async function reviewSubAdminRequest(payload) {
    var result = await adminApi("subadmin-review", "POST", {
      employeeId: String((payload && payload.username) || "").toLowerCase(),
      approved: Boolean(payload && payload.approved),
    });
    if (!result.ok) return result;
    return {
      ok: true,
      message: payload.approved ? "Sub-Admin request approved." : "Sub-Admin request rejected.",
      subAdmins: await refreshSubAdmins(),
    };
  }
  async function manageDepartment(action) {
    action = action || {};
    var accessState = await getAccessState();
    if (!accessState.access || accessState.access.role !== "main_admin") {
      return { ok: false, message: "Admin permission is required to manage departments." };
    }
    var departments = (accessState.departments || []).slice();
    var newName = String(action.newName || "").trim();
    var oldName = String(action.oldName || "").trim();
    if (!newName) return { ok: false, message: "Enter a department name." };
    if (departments.some(function (name) {
      return name.toLowerCase() === newName.toLowerCase() && name !== oldName;
    })) return { ok: false, message: "That department already exists." };
    if (action.mode === "add") {
      departments.push(newName);
    } else if (action.mode === "rename") {
      var index = departments.indexOf(oldName);
      if (index < 0) return { ok: false, message: "Select a valid department to rename." };
      departments[index] = newName;
    } else {
      return { ok: false, message: "Invalid department action." };
    }
    var saved = await persistMaster("departments",
      { rows: departments.map(function (name) { return { name: name }; }) }, "Departments");
    if (!saved.ok) {
      return { ok: false, message: "Departments could not be saved on the website (" + saved.message + ")." };
    }
    if (action.mode === "rename") {
      await adminApi("departments/rename", "POST", { oldName: oldName, newName: newName });
    }
    invalidateAdminState();
    return {
      ok: true,
      message: action.mode === "add" ? newName + " added." : oldName + " renamed to " + newName + ".",
      departments: departments,
      subAdmins: await refreshSubAdmins(),
    };
  }
  async function setAdminPasswordOnline(payload) {
    var target = String((payload && payload.targetUsername) || "").trim().toLowerCase();
    var accessState = await getAccessState();
    var ownId = accessState.access
      ? String(accessState.access.employeeId || accessState.access.username || "").toLowerCase() : "";
    if (!target || target === ownId || target === "31001625"
      || (accessState.access && target === String(accessState.access.email || "").toLowerCase())) {
      return { ok: false, message: PASSWORD_CHANGE_MESSAGE };
    }
    // Online there is deliberately no "set password to X": a
    // generated temporary password is issued (shown once), exactly
    // like the Admin Panel temp reset. Documented DIFFERENT.
    var result = await adminApi("users/reset-password", "POST", { employeeId: target });
    if (!result.ok) return result;
    return {
      ok: true,
      message: "Temporary password for " + target + " (shown once, valid 24 hours): "
        + result.tempPassword + " — the user must change it at next sign-in. "
        + "Online passwords are never set to a typed value.",
      tempPassword: result.tempPassword,
    };
  }
  // Data + writes for the in-app Module Access / Grants / Validity /
  // Temp Password panels (renderer port, 1.0.64).
  async function getAdminPanelData() {
    var results = await Promise.all([
      adminApi("users", "GET"), adminApi("module-access", "GET"),
      adminApi("module-grants", "GET"), adminApi("recovery-requests", "GET"),
      adminApi("state", "GET"),
    ]);
    if (!results[0].ok) return results[0];
    return {
      ok: true,
      users: results[0].users || [],
      moduleAccess: results[1].ok ? results[1] : { userDenies: {}, departmentDenies: {} },
      grants: results[2].ok ? (results[2].grants || {}) : {},
      recoveryRequests: results[3].ok ? (results[3].requests || []) : [],
      departments: results[4].ok ? (results[4].departments || []) : [],
      moduleAccessModules: results[4].ok ? (results[4].moduleAccessModules || []) : [],
      grantModules: results[4].ok ? (results[4].grantModules || []) : [],
    };
  }


  // Knitting SOP (1.0.122): whole SOP dataset in Supabase masters
  // (key knittingSop), read gated view, save via publish (upload gate).
  var knittingSopCache = null;
  async function getKnittingSopState() {
    var gate = await requireModuleAccess("knittingSop", "Knitting SOP");
    if (gate) return gate;
    var data = await fetchServerMaster("knittingSop");
    if (data && data.denied) return { ok: false, message: data.message || "Access Denied." };
    knittingSopCache = (data && data.payload) || { rows: [] };
    return { ok: true, payload: knittingSopCache, master: data && data.master };
  }
  async function saveKnittingSopState(payload) {
    var gate = await requireModuleAccess("knittingSop", "Knitting SOP");
    if (gate) return gate;
    var body = { key: "knittingSop", payload: (payload && payload.payload) || payload, sourceFilename: "Knitting SOP", viaMasterFileUpload: Boolean(payload && payload.viaMasterFileUpload) };
    var plain = JSON.stringify(body.payload);
    if (plain.length > 900000) body.payload = { gzipPayloadB64: await gzipTextToB64(plain) };
    try {
      var res = await fetch("/api/masters/publish", { method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json", Authorization: "Bearer " + getToken() },
        body: JSON.stringify(body) });
      var data = await res.json().catch(function () { return null; });
      if (!res.ok || !data || data.ok === false) return { ok: false, message: (data && data.message) || ("save failed (" + res.status + ")") };
      if (data.master) noteMasterVersion("knittingSop", data.master.updatedAt);
      knittingSopCache = (payload && payload.payload) || payload;
      return { ok: true, master: data.master, message: "Saved online — other users receive it within seconds." };
    } catch (error) { return { ok: false, message: error.message }; }
  }
  // Subcontract Status: whole dataset in Supabase masters
  // (key subcontractStatus), Admin-only save (server gate).
  var subcontractCache = null;
  async function getSubcontractStatusState() {
    var gate = await requireModuleAccess("subcontractStatus", "Subcontract Status");
    if (gate) return gate;
    var data = await fetchServerMaster("subcontractStatus");
    if (data && data.denied) return { ok: false, message: data.message || "Access Denied." };
    subcontractCache = (data && data.payload) || { rows: [] };
    return { ok: true, payload: subcontractCache, master: data && data.master };
  }
  async function saveSubcontractStatusState(payload) {
    var gate = await requireModuleAccess("subcontractStatus", "Subcontract Status");
    if (gate) return gate;
    var body = { key: "subcontractStatus", payload: (payload && payload.payload) || payload,
      sourceFilename: (payload && payload.sourceFilename) || "Subcontract Status",
      viaMasterFileUpload: Boolean(payload && payload.viaMasterFileUpload) };
    var plain = JSON.stringify(body.payload);
    if (plain.length > 900000) body.payload = { gzipPayloadB64: await gzipTextToB64(plain) };
    try {
      var res = await fetch("/api/masters/publish", { method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json", Authorization: "Bearer " + getToken() },
        body: JSON.stringify(body) });
      var data = await res.json().catch(function () { return null; });
      if (!res.ok || !data || data.ok === false) return { ok: false, message: (data && data.message) || ("save failed (" + res.status + ")") };
      if (data.master) noteMasterVersion("subcontractStatus", data.master.updatedAt);
      subcontractCache = (payload && payload.payload) || payload;
      return { ok: true, master: data.master, message: "Saved online — other users receive it within seconds." };
    } catch (error) { return { ok: false, message: error.message }; }
  }
  // AE/AF/AG lookup: Fabric Code (column T) -> GROUP / FABRIC TYPE /
  // FABRICATION from the Fabric Material Code master (batch, one call).
  async function lookupSubcontractFabricCodes(codes) {
    try {
      var data = await apiJson("/api/materials?codes=" + encodeURIComponent((codes || []).join(",")));
      return { ok: true, map: (data && data.map) || {} };
    } catch (error) { return { ok: false, message: error.message }; }
  }
  window.erp = {
    // ---- real in Phase 1 (API-backed) ----
    getState: getState,
    getAccessState: getAccessState,
    update: update,
    checkMasterUpdates: checkMasterUpdates,
    saveSettings: async function (settings) { return settings || {}; },
    exportRows: exportRows,

    // ---- service states: upload modules (in-memory sessions) ----
    getZkngState,
    getLsmwBomState,
    getRoutingState,
    getCharacteristicsState,
    getSapAssistantState,
    getSapAssistantSheet,
    uploadSapAssistantFile,
    downloadSapAssistantMaster,
    getManpowerState,
    getManpowerPeople,
    getManpowerPerson,
    uploadManpowerFile,
    downloadManpowerMaster,
    downloadManpowerTeam,
    saveManpowerSop,
    saveManpowerPhoto,
    saveManpowerPhotos,
    getProfilePhotos,
    getKnittingSopState,
    saveKnittingSopState,
    getSubcontractStatusState,
    saveSubcontractStatusState,
    lookupSubcontractFabricCodes,
    getMachineProfileState,
    getMachineProfileMachines,
    getMachineProfileMachine,
    saveMachineProfileMachine,
    deleteMachineProfileMachine,
    uploadMachineProfileFile,
    downloadMachineProfileMaster,
    calculateMachineProfileRequirement,
    downloadMachineProfileRequirement,

    // ---- User Activity (1.0.63): desktop record-usage + admin view ----
    recordUsage: recordUsage,
    // ---- Allow-based permissions (Batch D): in-app Administration
    // matrix talks to the panel routes (company-scoped server-side).
    getPermissions: function (payload) {
      return adminApi("permissions?employeeId="
        + encodeURIComponent((payload && payload.employeeId) || ""), "GET");
    },
    previewPermissions: function (payload) {
      return adminApi("permissions/preview", "POST", payload || {});
    },
    setPermissions: function (payload) {
      return adminApi("permissions", "POST", payload || {});
    },
    getUserActivity: function (employeeId) {
      return parityApi("activity", "user-activity", { employeeId: employeeId || "" });
    },
    // Single-device check (1.0.96): the 60s renderer heartbeat
    // asks the server whether this session was revoked (signed in
    // on another computer / admin force-logout).
    accountHeartbeat: async function () {
      var token = getToken();
      if (!token) return { ok: true };
      try {
        var res = await fetch("/api/session-check", {
          method: "POST",
          headers: { "Content-Type": "application/json", Accept: "application/json", Authorization: "Bearer " + token },
          body: "{}",
        });
        var data = await res.json().catch(function () { return null; });
        if (data && data.sessionRevoked) {
          clearToken();
          return { ok: false, sessionRevoked: true, message: data.message || "Your account was signed in on another computer. Please sign in again." };
        }
      } catch (error) { /* offline: keep working until next contact */ }
      return { ok: true };
    },

    // ---- Reviews (1.0.63): same names/shapes as desktop preload ----
    getReviews: function () { return parityApi("reviews", "list", {}); },
    submitReview: function (payload) { return parityApi("reviews", "submit", payload); },
    moderateReview: function (payload) { return parityApi("reviews", "moderate", payload); },

    // ---- Access Requests (1.0.88) ----
    submitAccessRequest: function (payload) { return parityApi("access-requests", "submit", payload); },
    getMyAccessRequests: function () { return parityApi("access-requests", "mine", {}); },
    listAccessRequests: function () { return parityApi("access-requests", "list", {}); },
    decideAccessRequest: function (payload) { return parityApi("access-requests", "decide", payload); },

    // ---- Messages (1.0.61): same names/shapes as desktop preload ----
    listChatUsers: function () { return messageApi("directory", {}); },
    getUserConversations: function () { return messageApi("conversations", {}); },
    getUserConversation: function (payload) { return messageApi("thread", payload); },
    sendUserMessage: function (payload) { return messageApi("send", payload); },
    markUserConversationRead: function (payload) { return messageApi("mark-read", payload); },
    getUserMessageAttachment: function (payload) { return messageApi("attachment", payload); },
    openUserMessageAttachment: openMessageAttachment,
    downloadUserMessageAttachment: async function (payload) {
      var result = await openMessageAttachment(payload);
      if (result && result.ok) {
        return { ok: true, message: "Downloaded to your Downloads folder." };
      }
      return result;
    },
    createUserGroup: function (payload) { return messageApi("group-create", payload); },
    getUserGroups: function () { return messageApi("groups", {}); },
    getUserGroup: function (payload) { return messageApi("group", payload); },
    sendUserGroupMessage: function (payload) { return messageApi("group-send", payload); },
    leaveUserGroup: function (payload) { return messageApi("group-leave", payload); },
    addUserGroupMembers: function (payload) { return messageApi("group-add", payload); },
    removeUserGroupMember: function (payload) { return messageApi("group-remove", payload); },
    getBlockedUsers: function () { return messageApi("blocks", {}); },
    blockUser: function (payload) { return messageApi("block", payload); },
    unblockUser: function (payload) { return messageApi("unblock", payload); },
    // ---- Message options (1.0.70, Batch C2): one desktop-shaped
    // action call mapped to the per-action online routes ----
    userMessageAction: function (payload) {
      var routes = { react: "react", star: "star", pin: "pin",
        edit: "edit", delete: "delete", forward: "forward", info: "info" };
      var route = routes[payload && payload.action];
      if (!route) return Promise.resolve({ ok: false, message: "That message option is not available." });
      return messageApi(route, payload);
    },
    getStarredMessages: function () { return messageApi("starred", {}); },
    downloadMessageBackup: downloadMessageBackup,

    // ---- auth: regular-user + Main Admin sign-in (1.0.60) ----
    // renderer.js calls adminLogin({ username, password, remember }) and
    // expects { ok, access, message } — same shape as the desktop
    // handler, plus moduleAccess / lockedModules / validity /
    // mustChangePassword. Employee ID for regular users; the Main
    // Admin may use the admin email or 31001625 + panel password.
    adminLogin: async function (payload) {
      var result;
      try {
        result = await apiPostJson("/api/web-login", {
          employeeId: (payload && payload.username) || "",
          rememberMe: Boolean(payload && (payload.rememberMe || payload.remember)),
          ...deviceIdentity(),
          password: (payload && payload.password) || "",
        });
      } catch (error) {
        return { ok: false, message: "Online sign-in failed — please try again later." };
      }
      if (result.ok && result.token) {
        var remember = Boolean(payload && (payload.rememberMe || payload.remember));
        setToken(result.token, remember,
          (result.access && (result.access.employeeId || result.access.username))
          || (payload && payload.username) || "");
        noteIdentity(result.access, true);
        invalidateAdminState();
        resetMasterSessions();
      }
      return result;
    },
    // FREE self-registration (Batch B2): name/email/password
    // required, phone/company/country optional. The server returns
    // a session token + free access object; store it exactly like a
    // sign-in. Failure messages are identical for invalid/duplicate
    // details by design (no account-existence leak).
    registerAccount: async function (payload) {
      var result;
      try {
        result = await apiPostJson("/api/web-register", {
          ...deviceIdentity(),
          fullName: (payload && payload.fullName) || "",
          email: (payload && payload.email) || "",
          password: (payload && payload.password) || "",
          phone: (payload && payload.phone) || "",
          username: (payload && payload.username) || "",
          department: (payload && payload.department) || "",
          companyName: (payload && payload.companyName) || "",
          country: (payload && payload.country) || "",
        });
      } catch (error) {
        return { ok: false, message: "Registration could not be completed right now. Please try again." };
      }
      if (result.ok && result.token) {
        setToken(result.token, false,
          (result.access && (result.access.employeeId || result.access.username))
          || (payload && payload.email) || "");
        noteIdentity(result.access, true);
        invalidateAdminState();
        resetMasterSessions();
      }
      return result;
    },
    // Anonymous guest calculator counter: at most one ping per
    // browser per day (renderer tracks the date); the server stores
    // only date + count. Fire-and-forget — never blocks the guest.
    guestUsagePing: async function () {
      try {
        await fetch("/api/guest-usage", {
          method: "POST",
          headers: { "Content-Type": "application/json", Accept: "application/json" },
          body: "{}",
        });
      } catch (error) { /* guest calculators never depend on this */ }
      return { ok: true };
    },
    logout: async function () {
      // User Activity (1.0.63): record the logout before the token
      // is dropped (desktop logs logout the same way).
      try {
        await recordUsage({ action: "logout", module: "ZBOM Website", seconds: 0, detail: "Signed out from the website." });
      } catch (error) { /* logout must never block on logging */ }
      // Revoke this device session server-side (1.0.96) so the
      // Admin Panel list never shows a signed-out device as active.
      try {
        var token = getToken();
        if (token) {
          await fetch("/api/session-check", {
            method: "POST",
            headers: { "Content-Type": "application/json", Accept: "application/json", Authorization: "Bearer " + token },
            body: JSON.stringify({ action: "logout" }),
          });
        }
      } catch (error) { /* logout must never block on the network */ }
      clearToken();
      try {
        if (window.localStorage) window.localStorage.removeItem(REMEMBER_ID_KEY);
      } catch (error) { /* logout must never block on storage */ }
      currentUsername = "";
      invalidateAdminState();
      resetMasterSessions();
      return { ok: true, message: "Signed out (Guest view)." };
    },
    changeOwnPassword: async function (payload) {
      var token = getToken();
      if (!token) return { ok: false, message: "Sign in before changing your password." };
      try {
        var res = await fetch("/api/web-change-password", {
          method: "POST",
          headers: { "Content-Type": "application/json", Accept: "application/json", Authorization: "Bearer " + token },
          body: JSON.stringify({
            currentPassword: (payload && payload.currentPassword) || "",
            newPassword: (payload && payload.newPassword) || "",
          }),
        });
        var data = await res.json().catch(function () { return null; });
        // 1.0.66: a temporary-password session is scoped to password
        // change only; the server returns a fresh full token here.
        if (data && data.ok && data.token) {
          var remembered = false;
          try { remembered = Boolean(localStorage.getItem("zbom-online-token")); } catch (e) {}
          setToken(data.token, remembered, currentUsername || "");
          invalidateAdminState();
          resetMasterSessions();
        }
        return data && typeof data === "object"
          ? data
          : { ok: false, message: "Password could not be changed: " + res.status };
      } catch (error) {
        return { ok: false, message: "Password could not be changed online. Please try again." };
      }
    },
    // Validity status for the signed-in user (desktop getMyValidity
    // shape), from /api/state; guest shape when not signed in.
    getMyValidity: async function () {
      try {
        var meta = await apiJson("/api/state");
        if (meta.authenticated && meta.validity) return meta.validity;
      } catch (error) { /* fall through to guest shape */ }
      return { hasAccount: false, valid: true, guest: true, expired: false, validUntil: "", daysLeft: 0, clockRollback: false };
    },
    requestAccountRecovery: async function () {
      var token = getToken();
      if (!token) return { ok: false, message: "Sign in before requesting account recovery." };
      try {
        var res = await fetch("/api/web-recovery-request", {
          method: "POST",
          headers: { "Content-Type": "application/json", Accept: "application/json", Authorization: "Bearer " + token },
          body: "{}",
        });
        var data = await res.json().catch(function () { return null; });
        return data && typeof data === "object"
          ? data
          : { ok: false, message: "Recovery request could not be sent: " + res.status };
      } catch (error) {
        return { ok: false, message: "Recovery request could not be sent. Please try again." };
      }
    },
    setAdminPassword: setAdminPasswordOnline,
    // Signed-In Devices (1.0.96) via the Admin Panel API.
    listDeviceSessions: async function () {
      var token = getToken();
      if (!token) return { ok: false, message: "Admin authentication is required.", sessions: [] };
      try {
        var res = await fetch("/api/admin/sessions", { headers: { Accept: "application/json", Authorization: "Bearer " + token } });
        var data = await res.json().catch(function () { return null; });
        return data && typeof data === "object" ? data : { ok: false, message: "Could not load devices.", sessions: [] };
      } catch (error) { return { ok: false, message: "Could not load devices.", sessions: [] }; }
    },
    revokeDeviceSession: async function (payload) {
      var token = getToken();
      if (!token) return { ok: false, message: "Admin authentication is required." };
      try {
        var res = await fetch("/api/admin/sessions/revoke", {
          method: "POST",
          headers: { "Content-Type": "application/json", Accept: "application/json", Authorization: "Bearer " + token },
          body: JSON.stringify({ sessionId: (payload && payload.sessionId) || "" }),
        });
        var data = await res.json().catch(function () { return null; });
        return data && typeof data === "object" ? data : { ok: false, message: "Force logout failed." };
      } catch (error) { return { ok: false, message: "Force logout failed." }; }
    },
    setDeviceLimit: async function (payload) {
      var token = getToken();
      if (!token) return { ok: false, message: "Admin authentication is required." };
      try {
        var res = await fetch("/api/admin/users/device-limit", {
          method: "POST",
          headers: { "Content-Type": "application/json", Accept: "application/json", Authorization: "Bearer " + token },
          body: JSON.stringify({ employeeId: (payload && payload.employeeId) || "", deviceLimit: (payload && payload.deviceLimit) || 1 }),
        });
        var data = await res.json().catch(function () { return null; });
        return data && typeof data === "object" ? data : { ok: false, message: "Could not save the device limit." };
      } catch (error) { return { ok: false, message: "Could not save the device limit." }; }
    },

    // ---- uploads / imports / generation / downloads ----
    // The four upload modules are private since 1.0.65 (sign-in +
    // module access; guest = public calculators only); master
    // replacement stays Main-Admin-only online.
    uploadZkngMaster: uploadZkngMaster,
    importZkngMaterial,
    downloadZkngReady,
    uploadLsmwBomMaster: uploadLsmwBomMaster,
    importLsmwBomMaterial,
    downloadLsmwBomReady,
    clearLsmwBomSession,
    getBomCheckV2State,
    uploadYarnMaster,
    uploadZSummaryFile,
    getYarnMasterHistory,
    uploadBomFileV2,
    clearBomCheckV2Batch,
    runBomCheckV2,
    recheckBomCheckV2,
    downloadBomCheckV2Report,
    getBomCheckV2History,
    uploadRoutingMaster: uploadRoutingMaster,
    importRoutingMaterial,
    downloadRoutingReady,
    clearRoutingSession,
    uploadCharacteristicsMaster: uploadCharacteristicsMaster,
    importCharacteristicsMaterial,
    downloadCharacteristicsReady,
    clearCharacteristicsSession,
    uploadMasterSection: uploadMasterSection,
    __setViaMasterFileUpload: function (v) { viaMasterFileUploadFlag = Boolean(v); },
    downloadMasterWorkbook: async function () {
      if (!(await hasMasterFileUploadWeb("download"))) {
        return { ok: false, message: "Access Restricted. Master File Upload permission is required. Please contact the Admin." };
      }
      try {
        var res = await fetch("/api/seed/zbom-all-master-files.xlsx", { headers: authHeaders() });
        if (!res.ok) return { ok: false, message: "Download failed (" + res.status + ")." };
        var blob = await res.blob();
        var url = URL.createObjectURL(blob);
        var a = document.createElement("a");
        a.href = url; a.download = "ZBOM-All-Master-Files.xlsx";
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
        return { ok: true, message: "Downloaded: ZBOM-All-Master-Files.xlsx" };
      } catch (error) { return { ok: false, message: error.message }; }
    },
    clearMasterSection: clearMasterSection,
    uploadDepartmentFile: uploadDepartmentFile,
    saveDepartmentFile: saveDepartmentFile,
    downloadDepartmentFile: downloadDepartmentFile,
    // Code Requirement is company data (1.0.65): sign-in + module
    // access required. The workbook is served from the authenticated
    // /api/seed/ route, never as a public static file.
    downloadResource: async function (resourceId) {
      if (resourceId !== "codeRequirement") return notAvailable();
      var gate = await requireModuleAccess("codeRequirement", "Code Requirement File");
      if (gate) return gate;
      try {
        var uploaded = await fetchServerMaster("codeRequirement");
        if (uploaded && uploaded.payload && Array.isArray(uploaded.payload.rows)
          && uploaded.payload.rows.length) {
          var XLSXLib2 = requireSheetJS();
          var wb2 = XLSXLib2.utils.book_new();
          XLSXLib2.utils.book_append_sheet(wb2,
            XLSXLib2.utils.aoa_to_sheet(uploaded.payload.rows),
            String(uploaded.payload.sheetName || "Sheet1").slice(0, 31));
          await downloadXlsxWorkbook(wb2, "Code Requirement.xlsx");
          return { ok: true, message: "Code Requirement file downloaded.", path: "Code Requirement.xlsx" };
        }
        var res = await fetch("/api/seed/code-requirement.xlsx", { headers: authHeaders() });
        if (!res.ok) return { ok: false, message: "Code Requirement template is not available. Please reload the page and try again." };
        var blob = await res.blob();
        triggerDownload(blob, "Code Requirement.xlsx");
        return { ok: true, message: "Code Requirement file downloaded.", path: "Code Requirement.xlsx" };
      } catch (error) {
        return { ok: false, message: "Code Requirement template is not available. Please reload the page and try again." };
      }
    },
    saveSubAdmin: saveSubAdmin,
    manageSubAdmin: manageSubAdmin,
    changeAccountRole: changeAccountRole,
    reviewSubAdminRequest: reviewSubAdminRequest,
    manageDepartment: manageDepartment,
    getAdminPanelData: getAdminPanelData,
    adminPanelApi: adminApi,
    openBomCheckHistoryEntry: openBomCheckHistoryEntry,
    getRememberedLogin: getRememberedLogin,

    // ---- desktop-only: safe no-ops in a browser ----
    chooseFolder: async function () { return null; },
    openPath: async function () { return undefined; },
    chooseProfileImage: chooseProfileImage,
    reloadApp: async function () { return notAvailable(DESKTOP_ONLY); },
    // Website version honesty (1.0.63): report the DEPLOYED version
    // from /api/state appVersion. There is no installer to publish
    // or install on the website — Update Now reloads the newest
    // deployed version (renderer updateEverything).
    checkSoftwareUpdate: async function () {
      try {
        var meta = await apiJson("/api/state");
        var version = meta.appVersion || "";
        return {
          ok: true, available: false, version: version,
          message: version
            ? "You are using the latest deployed website version (ZBOM " + version + ")."
            : "You are using the deployed website version.",
        };
      } catch (error) {
        return { ok: false, available: false, message: "The website version could not be checked right now." };
      }
    },
    installSoftwareUpdate: async function () {
      return { ok: false, message: "There is no installer on the website — press Update Now to reload the newest deployed version." };
    },
    publishSoftwareUpdate: async function () {
      return { ok: false, message: "Installer publishing is a desktop-app action. The website updates automatically when a new version is deployed." };
    },
  };
})();
