// api/_parity.cjs — Reviews + User Activity (1.0.63, parity Batch C).
//
// Underscore-prefixed so Vercel does NOT treat this as a serverless
// function. Requests arrive through the EXISTING api/state.js function:
// vercel.json rewrites /api/reviews/<route> to /api/state?__rev=<route>
// and /api/activity/<route> to /api/state?__act=<route> (Vercel Hobby
// 12-function limit — the site stays at exactly 5 functions:
// login/state/materials/admin/auth). Every route is POST with a JSON
// body (the desktop window.erp payloads, unchanged).
//
// Reviews mirror desktop exactly (desktop-client/main.cjs
// erp:submit-review / erp:get-reviews / erp:moderate-review):
//   - ONLY 4 or 5 stars; a comment is required (<= 1000 chars).
//   - Signed-in users only for submit (guest gets the desktop
//     "Sign in before leaving a review." — checked before the
//     database is touched, so it holds even while Supabase is down).
//   - One active review per user: submitting again UPDATES it (with a
//     history entry); a removed review no longer counts, so the user
//     can submit a fresh one afterwards (desktop rule).
//   - The visible list (not hidden, not removed) is public — guests
//     see it too (approved: Reviews public, no company name). Since
//     1.0.65 the public/signed-in list carries no employee id and no
//     moderation history; only the Main Admin `all` list has those.
//     `own` is the caller's active
//     review. Only the Main Admin receives `all` (incl. hidden /
//     removed) and can hide / unhide / remove; every moderation
//     action is kept in that review's history.
//   - Table: supabase/zbom-reviews-schema.sql (RLS on, no policies,
//     service_role grant, partial unique index for one active review).
//
// User Activity mirrors desktop (erp:record-usage +
// erp:get-user-activity) over the EXISTING user_activity table:
//   - record: signed-in web usage only (guest = desktop no-op).
//     Explicit actions are whitelisted to the desktop set; a label
//     containing "download" becomes a download event; otherwise it is
//     a module_open, throttled to once a minute per user+module
//     (desktop rule; in-memory per serverless instance, best effort).
//     Sign-in is already recorded by /api/web-login
//     ("web-online-login"); logout is recorded by the client before
//     the token is dropped. Message contents and salary are NEVER
//     recorded — detail/file/module strings are length-capped and
//     any salary/message keys are stripped.
//   - user-activity: Main Admin only, desktop response shape
//     { users, activity, totalActivityEntries, overview } with
//     per-user profile / permissions / moduleAccess /
//     activitySummary, so the ported desktop panel in the web
//     Administration view works unchanged. Panel/admin actions and
//     desktop-online logins already in user_activity are mapped into
//     the same event shape (actor -> by, detail jsonb -> fields).
//     lastLoginAt / lastLogoutAt / loginCount are derived from the
//     recorded login/logout events (the web has no registry counters
//     — nothing is invented: no events = "Never" / 0, exactly the
//     desktop panel's empty state).
"use strict";

const crypto = require("node:crypto");
const auth = require("./_auth.cjs");
const companyModule = require("./_company.cjs");

const MAIN_ADMIN_ID = "31001625";
const REVIEW_STARS = [4, 5];
const REVIEW_COMMENT_MAX = 1000;
const ACTIVITY_KEEP = 2000;
const ACTIVITY_PAGE_MAX = 500; // desktop returns the latest 500
const MAX_BODY_BYTES = 64 * 1024;

const REVIEW_ROUTES = new Set(["list", "submit", "moderate"]);
const ACTIVITY_ROUTES = new Set(["record", "user-activity"]);

// Desktop record-usage explicit actions (renderer call sites) plus the
// login/logout pair the web records itself.
const ACTIVITY_ACTIONS = new Set([
  "login", "logout", "module_open", "file_access", "upload",
  "download", "import", "export", "create", "edit", "delete",
  "permission_change", "check",
]);

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "Content-Length": Buffer.byteLength(body),
  });
  res.end(body);
}

function readJsonBody(req) {
  return new Promise((resolve) => {
    let data = "";
    let tooBig = false;
    req.on("data", (chunk) => {
      data += chunk;
      if (data.length > MAX_BODY_BYTES) { tooBig = true; req.destroy(); }
    });
    req.on("end", () => {
      if (tooBig) return resolve(null);
      try { resolve(JSON.parse(data || "{}")); } catch (error) { resolve(null); }
    });
    req.on("error", () => resolve(null));
    req.on("close", () => resolve(null));
  });
}

function normalizeId(value) {
  return String(value || "").trim().toLowerCase();
}

function capText(value, max) {
  return String(value || "").trim().slice(0, max);
}

// Session resolution shared by both features. Kinds: main_admin (env
// token, no database needed), web_user (profile re-read; inactive /
// removed profile = guest), guest. Throws only on database failure
// for a web_user token. Expired validity does NOT block reviews or
// activity recording (desktop: reviews/activity have no validity
// gate; an expired user must still be able to reach the Main Admin).
async function resolveParitySession(db, req) {
  const header = String((req.headers && req.headers.authorization) || "");
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  const config = auth.loadAdminConfig();
  if (!token || !config.secret) return { kind: "guest", employeeId: "", fullName: "" };
  const adminUsername = auth.verifyToken(token, config.secret);
  if (adminUsername && adminUsername.toLowerCase() === config.username) {
    return {
      kind: "main_admin", employeeId: MAIN_ADMIN_ID, fullName: "Zakaria Alam Mithu",
      scope: companyModule.squareScope(
        db ? await companyModule.loadSquareCompany(db) : null),
      role: "main_admin",
    };
  }
  const payload = auth.verifyWebToken(token, config.secret);
  // Temporary-password token: password change only (1.0.66) — here it
  // is a guest, so the public review list still works and submit /
  // activity recording are refused.
  if (!payload || payload.mustChangePassword) return { kind: "guest", employeeId: "", fullName: "" };
  const employeeId = normalizeId(payload.u);
  if (!db) {
    const error = new Error("Supabase is not configured.");
    error.upstreamStatus = 0;
    error.upstreamCode = null;
    throw error;
  }
  const rows = await companyModule.selectRows(db, "profiles", {
    eq: { employee_id: employeeId },
  });
  const profile = companyModule.pickProfileCandidate(rows, payload.cid);
  if (!profile || profile.active === false) return { kind: "guest", employeeId: "", fullName: "" };
  return {
    kind: "web_user",
    employeeId,
    fullName: profile.full_name || employeeId,
    profile,
    role: profile.role || "standard_user",
    scope: await companyModule.scopeForProfile(db, profile),
  };
}

// True when the bearer token is a well-formed ZBOM session token
// (Main Admin or web_user). Lets guest denials answer without the
// database even when a stale/invalid token is presented.
function hasValidSessionToken(req) {
  const header = String((req.headers && req.headers.authorization) || "");
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  const config = auth.loadAdminConfig();
  if (!token || !config.secret) return false;
  const username = auth.verifyToken(token, config.secret);
  if (username && username.toLowerCase() === config.username) return true;
  const payload = auth.verifyWebToken(token, config.secret);
  return Boolean(payload && !payload.mustChangePassword);
}

function isMainAdminToken(req) {
  const header = String((req.headers && req.headers.authorization) || "");
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  const config = auth.loadAdminConfig();
  if (!token || !config.secret) return false;
  const username = auth.verifyToken(token, config.secret);
  return Boolean(username && username.toLowerCase() === config.username);
}

// ---------------------------------------------------------------------------
// Reviews
// ---------------------------------------------------------------------------
function reviewView(row) {
  return {
    id: row.id,
    userId: row.user_id,
    companyId: row.company_id || null,
    userName: row.user_name || "",
    stars: Number(row.stars) || 0,
    comment: row.comment || "",
    createdAt: row.created_at || "",
    updatedAt: row.updated_at || row.created_at || "",
    hidden: row.hidden === true,
    removed: row.removed === true,
    history: Array.isArray(row.history) ? row.history : [],
  };
}

// Public review shape: name/stars/comment/dates only — no employee
// id, no history, no company data.
function publicReviewView(review) {
  return {
    id: review.id,
    userName: review.userName || "",
    stars: review.stars,
    comment: review.comment || "",
    createdAt: review.createdAt || "",
    updatedAt: review.updatedAt || review.createdAt || "",
    hidden: false,
    removed: false,
  };
}

function reviewSummary(reviews) {
  const visible = reviews.filter((r) => !r.hidden && !r.removed);
  const four = visible.filter((r) => r.stars === 4).length;
  const five = visible.filter((r) => r.stars === 5).length;
  const total = visible.length;
  const average = total ? Number(((four * 4 + five * 5) / total).toFixed(1)) : 0;
  return { four, five, total, average };
}

function createReviewHandlers(deps = {}) {
  const db = deps.db;
  const nowFn = deps.now || (() => new Date());

  async function loadAll() {
    const rows = await db.select("reviews", {
      order: { column: "created_at", ascending: false },
      limit: 1000,
    });
    return (rows || []).map(reviewView);
  }

  return {
    // Desktop erp:get-reviews shape. Guests see the visible list and
    // signedIn: false (the panel then shows the Sign In button).
    async list(session) {
      const reviews = await loadAll();
      const isMainAdmin = session.kind === "main_admin";
      const userId = normalizeId(session.employeeId);
      const visible = reviews.filter((r) => !r.hidden && !r.removed);
      const scope = session.scope || companyModule.squareScope(null);
      const own = userId
        ? reviews.find((r) => normalizeId(r.userId) === userId && !r.removed
          && (scope.isFree ? !r.companyId
            : companyModule.rowMatchesScope({ company_id: r.companyId }, scope))) || null
        : null;
      return {
        status: 200,
        payload: {
          ok: true,
          reviews: visible.map(publicReviewView),
          all: isMainAdmin ? reviews : undefined,
          own,
          summary: reviewSummary(reviews),
          signedIn: session.kind !== "guest",
        },
      };
    },

    async submit(session, body) {
      if (session.kind === "guest" || !session.employeeId) {
        return { status: 401, payload: { ok: false, code: "sign-in-required", message: "Sign in before leaving a review." } };
      }
      const stars = Number(body && body.stars);
      if (!REVIEW_STARS.includes(stars)) {
        return { status: 200, payload: { ok: false, message: "Please choose 4 stars or 5 stars." } };
      }
      const comment = String((body && body.comment) || "").trim();
      if (!comment) {
        return { status: 200, payload: { ok: false, message: "Write a short comment about your experience." } };
      }
      if (comment.length > REVIEW_COMMENT_MAX) {
        return { status: 200, payload: { ok: false, message: "Please keep the comment under 1000 characters." } };
      }
      const userId = normalizeId(session.employeeId);
      const now = nowFn().toISOString();
      // One active review per (company, user): the same Employee ID
      // in another company has its own review. Reviews stay public
      // without any company name (publicReviewView).
      const scope = session.scope || companyModule.squareScope(null);
      const existingRows = (await companyModule.selectRows(db, "reviews", {
        eq: { user_id: userId },
      }) || []).filter((row) => scope.isFree
        ? !row.company_id
        : companyModule.rowMatchesScope(row, scope));
      const existing = existingRows.map(reviewView).find((r) => !r.removed);
      let review;
      if (existing) {
        // One active review per user: submitting again updates it.
        const history = [...(existing.history || []),
          { at: now, by: userId, action: "updated", note: "User updated their review." }];
        const rows = await db.update("reviews", { id: existing.id }, {
          stars, comment, updated_at: now, history,
          user_name: session.fullName || existing.userName || "",
        });
        review = reviewView((rows && rows[0]) || { ...existing, stars, comment, updated_at: now, history });
      } else {
        const row = {
          id: `rev-${Date.now()}-${crypto.randomBytes(4).toString("hex")}`,
          user_id: userId,
          company_id: scope.isFree ? null : scope.companyId,
          user_name: session.fullName || "",
          stars,
          comment,
          hidden: false,
          removed: false,
          history: [{ at: now, by: userId, action: "created", note: "Review submitted by the user." }],
          created_at: now,
          updated_at: now,
        };
        const inserted = await companyModule.insertRow(db, "reviews", row);
        review = reviewView(inserted || row);
      }
      const reviews = await loadAll();
      return {
        status: 200,
        payload: {
          ok: true, review, summary: reviewSummary(reviews),
          message: "Thank you — your review was saved.",
        },
      };
    },

    async moderate(session, body) {
      if (session.kind !== "main_admin") {
        return { status: session.kind === "guest" ? 401 : 403, payload: { ok: false, message: "Only the Main Admin can moderate reviews." } };
      }
      const reviewId = String((body && body.reviewId) || "");
      const action = String((body && body.action) || "");
      if (!["hide", "unhide", "remove"].includes(action)) {
        return { status: 200, payload: { ok: false, message: "Choose hide, unhide or remove." } };
      }
      const rows = await db.select("reviews", { eq: { id: reviewId }, limit: 1 });
      const existing = rows && rows[0] ? reviewView(rows[0]) : null;
      if (!existing) {
        return { status: 200, payload: { ok: false, message: "No review was found." } };
      }
      const now = nowFn().toISOString();
      const patch = { updated_at: now };
      if (action === "hide") patch.hidden = true;
      if (action === "unhide") patch.hidden = false;
      if (action === "remove") patch.removed = true;
      patch.history = [...(existing.history || []), {
        at: now,
        by: MAIN_ADMIN_ID,
        action: action === "remove" ? "removed" : action === "hide" ? "hidden" : "unhidden",
        note: `Review ${action === "remove" ? "removed" : action === "hide" ? "hidden" : "unhidden"} by the Main Admin.`,
      }];
      const updated = await db.update("reviews", { id: reviewId }, patch);
      const review = reviewView((updated && updated[0]) || { ...existing, ...patch });
      const reviews = await loadAll();
      return {
        status: 200,
        payload: {
          ok: true, review, summary: reviewSummary(reviews),
          message: `The review was ${action === "remove" ? "removed" : action === "hide" ? "hidden" : "shown again"}.`,
        },
      };
    },
  };
}

// ---------------------------------------------------------------------------
// User Activity
// ---------------------------------------------------------------------------
// Module-open throttle (desktop: once a minute per user+module).
const lastModuleOpenByUser = new Map();

// Strip anything that must never be recorded (salary, message
// contents, credentials) from client-supplied strings. The client
// only sends module/file/detail labels, but the server does not
// trust that.
function safeActivityText(value, max) {
  const text = capText(value, max);
  if (/salary|password|credential/i.test(text)) return "";
  return text;
}

function createActivityHandlers(deps = {}) {
  const db = deps.db;
  const nowFn = deps.now || (() => new Date());
  // Lazy require: _admin.cjs owns the Supabase client + access rules;
  // requiring it at module load would be circular via api/state.js.
  const adminCore = deps.adminCore || require("./_admin.cjs");

  async function insertActivity(session, entry) {
    await companyModule.insertRow(db, "user_activity", {
      actor: normalizeId(session.employeeId),
      action: entry.action,
      target_employee_id: normalizeId(session.employeeId) || null,
      company_id: session.scope && !session.scope.isFree
        ? session.scope.companyId : null,
      detail: {
        byName: session.fullName || "",
        module: entry.module || "",
        moduleLabel: entry.moduleLabel || "",
        file: entry.file || "",
        detail: entry.detail || "",
        status: entry.status || "success",
        source: "web",
      },
      at: nowFn().toISOString(),
    });
    // Prune to the desktop cap (best effort, like the panel logger).
    try {
      const old = await companyModule.selectRows(db, "user_activity", {
        order: { column: "at", ascending: false },
        limit: 500,
        offset: ACTIVITY_KEEP,
      });
      for (const row of old || []) {
        if (!session.scope || companyModule.rowMatchesScope(row, session.scope)) {
          await db.remove("user_activity", { id: row.id });
        }
      }
    } catch (error) { /* pruning must never fail the record */ }
  }

  // Desktop erp:record-usage mirror.
  async function record(session, body) {
    if (session.kind === "guest" || !session.employeeId) {
      return { status: 401, payload: { ok: false, code: "sign-in-required", recorded: false, message: "Sign in before recording activity." } };
    }
    const label = safeActivityText(body && body.module, 120);
    const file = safeActivityText(body && body.file, 200);
    const moduleId = safeActivityText(body && body.moduleId, 80);
    const explicitAction = String((body && body.action) || "").trim();
    const detail = safeActivityText(body && body.detail, 300);
    let entry = null;
    if (explicitAction) {
      if (!ACTIVITY_ACTIONS.has(explicitAction)) {
        return { status: 200, payload: { ok: true, recorded: false } };
      }
      entry = {
        action: explicitAction, module: moduleId, moduleLabel: label, file,
        detail: detail || (file ? `${label} — ${file}.` : `${label}.`),
      };
    } else if (/download/i.test(label)) {
      entry = {
        action: "download", module: moduleId, moduleLabel: label, file,
        detail: file ? `Downloaded ${file}.` : "Downloaded a ready file.",
      };
    } else if (label) {
      const key = `${normalizeId(session.employeeId)}|${moduleId || label}`;
      const lastAt = lastModuleOpenByUser.get(key) || 0;
      if (nowFn().getTime() - lastAt <= 60000) {
        return { status: 200, payload: { ok: true, recorded: false, throttled: true } };
      }
      lastModuleOpenByUser.set(key, nowFn().getTime());
      entry = {
        action: "module_open", module: moduleId, moduleLabel: label, file,
        detail: `Opened ${label}.`,
      };
    }
    if (!entry) return { status: 200, payload: { ok: true, recorded: false } };
    await insertActivity(session, entry);
    return { status: 200, payload: { ok: true, recorded: true } };
  }

  // Map one user_activity row (any source: web record, panel action,
  // desktop-online / web login) into the desktop event shape.
  function activityEvent(row) {
    const detail = (row && typeof row.detail === "object" && row.detail) || {};
    let action = String((row && row.action) || "");
    let detailText = typeof detail.detail === "string" ? detail.detail : "";
    if (action === "web-online-login" || action === "desktop-online-login") {
      detailText = detailText || (action === "web-online-login"
        ? "Signed in on the website." : "Signed in online from the desktop app.");
      action = "login";
    } else if (action === "master-upload") {
      detailText = detailText || `Uploaded website master ${detail.key || ""}${detail.sourceFilename ? ` (${detail.sourceFilename})` : ""}.`.trim();
      action = "upload";
    } else if (!ACTIVITY_ACTIONS.has(action)) {
      // Panel/admin actions (user-created, password-reset, …): keep
      // the action name; the panel label map falls back to it.
      if (!detailText) {
        const bits = [];
        if (row.target_employee_id) bits.push(`User ${row.target_employee_id}`);
        if (detail.department) bits.push(String(detail.department));
        if (detail.role) bits.push(String(detail.role));
        if (detail.key) bits.push(String(detail.key));
        detailText = bits.join(" · ");
      }
    }
    const actor = normalizeId(row && row.actor);
    return {
      at: (row && row.at) || "",
      // Panel actions are recorded under the admin login id (email);
      // attribute them to the Main Admin profile, like desktop.
      by: actor === normalizeId(auth.loadAdminConfig().username) ? MAIN_ADMIN_ID : actor,
      byName: typeof detail.byName === "string" ? detail.byName : "",
      action,
      module: typeof detail.module === "string" ? detail.module : "",
      moduleLabel: typeof detail.moduleLabel === "string" ? detail.moduleLabel : "",
      file: typeof detail.file === "string" ? detail.file
        : (typeof detail.sourceFilename === "string" ? detail.sourceFilename : ""),
      detail: detailText,
      status: detail.status === "failed" ? "failed" : "success",
    };
  }

  // Desktop summarizeUserActivity mirror.
  function summarize(events) {
    const byAction = {};
    for (const e of events) byAction[e.action] = (byAction[e.action] || 0) + 1;
    const lastModuleEvent = events.find((e) => e.action === "module_open" || e.action === "download");
    const lastDataEvent = events.find((e) => ["upload", "import", "export", "create", "edit", "delete"].includes(e.action));
    return {
      totalActivities: events.length,
      totalFileAccess: (byAction.module_open || 0) + (byAction.file_access || 0),
      totalUpload: byAction.upload || 0,
      totalDownload: byAction.download || 0,
      totalImportExport: (byAction.import || 0) + (byAction.export || 0),
      lastModule: (lastModuleEvent && lastModuleEvent.module) || "",
      lastModuleLabel: (lastModuleEvent && (lastModuleEvent.moduleLabel || lastModuleEvent.module)) || "",
      lastFile: (lastModuleEvent && lastModuleEvent.file) || "",
      lastAccessAt: (events[0] && events[0].at) || "",
      lastDataUpdateAt: (lastDataEvent && lastDataEvent.at) || "",
    };
  }

  function rolePermissionFlags(role) {
    const perms = new Set(auth.permissionsForRole(role));
    const manage = perms.has("manage_own_data") || perms.has("manage_all_data");
    return {
      view: perms.has("view"),
      create: manage,
      edit: manage,
      delete: manage,
      upload: perms.has("upload"),
      importExport: perms.has("import") || perms.has("export"),
      approve: perms.has("approve"),
    };
  }

  // Desktop erp:get-user-activity mirror over Supabase profiles +
  // user_activity. Main Admin only (checked by the dispatcher before
  // the database is touched, and again here).
  async function userActivity(session, body) {
    const isCompanyAdmin = session.kind === "web_user"
      && session.role === "company_admin" && session.scope && !session.scope.isFree;
    if (session.kind !== "main_admin" && !isCompanyAdmin) {
      return { status: session.kind === "guest" ? 401 : 403, payload: { ok: false, message: "Only the Main Admin can view user activity." } };
    }
    if (isCompanyAdmin && session.scope.closed) {
      return { status: 403, payload: { ok: false, code: "company-closed", message: "This company workspace is closed. Please contact the Super Admin." } };
    }
    // Main Admin scope is Square Fashions; a Company Admin sees
    // only their own company's users and activity (B1).
    const scope = session.scope || companyModule.squareScope(null);
    const [allProfileRows, accessRows, grantRows, allActivityRows] = await Promise.all([
      companyModule.selectRows(db, "profiles", {
        columns: "employee_id,full_name,department,designation,role,active,created_at,company_id",
      }),
      companyModule.selectRows(db, "module_access", {}),
      companyModule.selectRows(db, "module_grants", {}),
      companyModule.selectRows(db, "user_activity", {
        order: { column: "at", ascending: false },
        limit: ACTIVITY_KEEP,
      }),
    ]);
    const profileRows = (allProfileRows || [])
      .filter((row) => companyModule.rowMatchesScope(row, scope));
    const rules = (accessRows || []).find((r) => companyModule.rowMatchesScope(r, scope))
      || { user_denies: {}, department_denies: {} };
    const grants = (grantRows || []).find((r) => companyModule.rowMatchesScope(r, scope))
      || { grants: {} };
    const activityRows = (allActivityRows || [])
      .filter((row) => companyModule.rowMatchesScope(row, scope));
    const activity = activityRows.map(activityEvent);
    const selectedId = normalizeId(body && body.employeeId);

    const profiles = scope.isSquare ? [{
      employeeId: MAIN_ADMIN_ID,
      username: MAIN_ADMIN_ID,
      fullName: "Zakaria Alam Mithu",
      department: "All Departments",
      designation: "Main Admin",
      role: "main_admin",
      active: true,
      createdAt: "",
      filePermissions: [],
      departments: auth.DEPARTMENTS.slice(),
      matchIds: [MAIN_ADMIN_ID, "zakaria", "zakaria-sflfu"],
    }] : [];
    for (const row of profileRows || []) {
      const employeeId = normalizeId(row.employee_id);
      if (!employeeId || employeeId === MAIN_ADMIN_ID) continue;
      const role = auth.normalizeRole(row.role);
      profiles.push({
        employeeId,
        username: employeeId,
        fullName: row.full_name || "",
        department: row.department || "",
        designation: row.designation || "",
        role,
        active: row.active !== false,
        createdAt: row.created_at || "",
        filePermissions: [],
        departments: ["main_admin", "admin", "master_user"].includes(role)
          ? auth.DEPARTMENTS.slice()
          : (row.department ? [row.department] : []),
        matchIds: [employeeId],
      });
    }
    for (const profile of profiles) {
      profile.permissions = rolePermissionFlags(profile.role);
      profile.moduleAccess = adminCore.effectiveModuleAccess(
        rules, grants, profile.employeeId, profile.department,
        profile.role === "main_admin");
      profile.disabledModules = adminCore.MODULE_ACCESS_MODULE_IDS
        .filter((id) => profile.moduleAccess[id] === false);
      const events = activity.filter((e) => profile.matchIds.includes(e.by));
      profile.activitySummary = summarize(events);
      profile.hasActivity = events.length > 0;
      // Derived from recorded events only — no invented counters.
      const logins = events.filter((e) => e.action === "login");
      const logouts = events.filter((e) => e.action === "logout");
      profile.lastLoginAt = (logins[0] && logins[0].at) || "";
      profile.lastLogoutAt = (logouts[0] && logouts[0].at) || "";
      profile.lastSeenAt = (events[0] && events[0].at) || "";
      profile.loginCount = logins.length;
      profile.totalUsageSeconds = 0;
    }
    const moduleCounts = {};
    for (const e of activity) {
      if (e.action === "module_open" && (e.module || e.moduleLabel)) {
        const key = e.module || e.moduleLabel;
        moduleCounts[key] = moduleCounts[key] || { module: key, moduleLabel: e.moduleLabel || key, count: 0 };
        moduleCounts[key].count += 1;
      }
    }
    const mostUsedModules = Object.values(moduleCounts)
      .sort((a, b) => b.count - a.count).slice(0, 5);
    const filtered = selectedId ? activity.filter((e) => {
      const profile = profiles.find((u) => u.employeeId === selectedId || u.username === selectedId);
      return profile ? profile.matchIds.includes(e.by) : e.by === selectedId;
    }) : activity;
    return {
      status: 200,
      payload: {
        ok: true,
        users: profiles,
        activity: filtered.slice(0, ACTIVITY_PAGE_MAX),
        totalActivityEntries: activity.length,
        overview: {
          totalUsers: profiles.length,
          activeUsers: profiles.filter((u) => u.active).length,
          inactiveUsers: profiles.filter((u) => !u.active).length,
          mostUsedModules,
        },
      },
    };
  }

  return { record, userActivity, activityEvent, summarize };
}

// ---------------------------------------------------------------------------
// Dispatchers (called from api/state.js). Auth rules that can be
// decided without the database are decided first, so guest /
// non-admin answers are correct even while Supabase is unreachable;
// anything needing data answers an honest 503 (with the safe
// upstream diagnostic) instead of a fake empty result.
// ---------------------------------------------------------------------------
function unavailable(res, error, what) {
  let diag = { upstreamStatus: 0, upstreamCode: null };
  try { diag = require("./_admin.cjs").supabaseDiag(error); } catch (e) { /* keep default */ }
  sendJson(res, 503, {
    ok: false,
    code: "not-available",
    upstreamStatus: diag.upstreamStatus,
    upstreamCode: diag.upstreamCode,
    message: `${what} are not available right now. Please try again later.`,
  });
}

async function dispatchParity(req, res, kind, routeName, deps = {}) {
  const routes = kind === "reviews" ? REVIEW_ROUTES : ACTIVITY_ROUTES;
  if (!routes.has(routeName)) {
    sendJson(res, 404, { ok: false, message: "Not found." });
    return;
  }
  if (req.method !== "POST") {
    res.writeHead(405, { Allow: "POST", "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify({ ok: false, message: "Method Not Allowed" }));
    return;
  }
  // Database-free denials first (desktop messages, desktop shapes).
  if (kind === "reviews" && routeName === "submit" && !hasValidSessionToken(req)) {
    sendJson(res, 401, { ok: false, code: "sign-in-required", message: "Sign in before leaving a review." });
    return;
  }
  if (kind === "reviews" && routeName === "moderate" && !isMainAdminToken(req)) {
    sendJson(res, 403, { ok: false, message: "Only the Main Admin can moderate reviews." });
    return;
  }
  if (kind === "activity" && routeName === "user-activity"
    && !isMainAdminToken(req) && !hasValidSessionToken(req)) {
    sendJson(res, 403, { ok: false, message: "Only the Main Admin can view user activity." });
    return;
  }
  if (kind === "activity" && routeName === "record" && !hasValidSessionToken(req)) {
    sendJson(res, 401, { ok: false, code: "sign-in-required", recorded: false, message: "Sign in before recording activity." });
    return;
  }
  let db = deps.db || null;
  if (!db) {
    try { db = require("./_admin.cjs").createSupabaseDb(); }
    catch (error) {
      unavailable(res, error, kind === "reviews" ? "Reviews" : "User activity");
      return;
    }
  }
  const body = await readJsonBody(req);
  if (body === null) {
    sendJson(res, 400, { ok: false, message: "The request could not be read." });
    return;
  }
  let session;
  try {
    session = await resolveParitySession(db, req);
  } catch (error) {
    console.log(`ZBOM ${kind} session failed: ` + error.message);
    unavailable(res, error, kind === "reviews" ? "Reviews" : "User activity");
    return;
  }
  try {
    const handlers = kind === "reviews"
      ? createReviewHandlers({ db, now: deps.now })
      : createActivityHandlers({ db, now: deps.now, adminCore: deps.adminCore });
    const result = await handlers[routeName === "user-activity" ? "userActivity" : routeName](session, body);
    sendJson(res, result.status, result.payload);
  } catch (error) {
    console.log(`ZBOM ${kind} ${routeName} failed: ` + error.message);
    unavailable(res, error, kind === "reviews" ? "Reviews" : "User activity");
  }
}

module.exports = {
  REVIEW_ROUTES,
  ACTIVITY_ROUTES,
  REVIEW_STARS,
  ACTIVITY_ACTIONS,
  reviewSummary,
  resolveParitySession,
  createReviewHandlers,
  createActivityHandlers,
  dispatchParity,
  // Test seam: clear the module-open throttle between cases.
  _resetActivityThrottle() { lastModuleOpenByUser.clear(); },
};
