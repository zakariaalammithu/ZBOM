const state = {
  view: "dashboard",
  snapshot: { materials: [], summary: [], diaWiseSummary: [], diaWiseTotals: {}, zSummary: [], zSummaryMeta: null, finishType: [], sources: {}, updatedAt: null },
  config: {},
  access: { role: "guest", fullName: "Guest User", employeeId: "", departments: [], subAdmins: [], permissions: ["view"] },
  departments: [],
  departmentStatuses: {},
  departmentFiles: [],
  usageAnalytics: [],
  userActivity: null,
  userActivitySelected: "",
  viewStartedAt: Date.now(),
  authenticated: false,
  // Module Access Control + grants + validity (1.0.60, parity Batch A):
  // filled from /api/state for signed-in users; guests keep {} / []
  // (guest website access unchanged — pending user decision).
  moduleAccess: {},
  modulePermissions: null,
  lockedModules: [],
  validity: null,
  validityPopupShown: false,
  // Online Messages (1.0.61, parity Batch B): same state fields as
  // desktop. Message sound on by default, persisted in localStorage
  // under the desktop key zbom-message-sound ("0" = muted).
  userMessagesUsers: [],
  userMessagesBlocked: [],
  userMessagesBlockedError: "",
  userMessagesConversations: [],
  userMessagesGroups: [],
  userMessagesTotalUnread: 0,
  userMessagesOwnerId: "",
  userMessagesSelectedId: "",
  userMessagesSelectedPeer: null,
  userMessagesSelectedGroupId: "",
  userMessagesSelectedGroup: null,
  userMessagesGroupPanelMode: "",
  userMessagesThread: [],
  userMessagesPendingFiles: [],
  userMessagesPinned: [],
  userMessagesThreadStamp: "",
  userMessagesReplyTo: null,
  userMessagesEditing: null,
  userMessagesMentions: [],
  userMessagesOptionsFor: "",
  userMessagesForwardFor: "",
  userMessageAttachmentUrls: {},
  messageSoundEnabled: (() => {
    try { return localStorage.getItem("zbom-message-sound") !== "0"; } catch { return true; }
  })(),
  messageSoundLastUnreadTotal: null,
  reviewsData: null,
  reviewsSelectedStars: 0,
  profileImageDataUrl: "",
  profileImageUpdatedAt: "",
  profileImagesByUser: {},
  profilePhotosById: {},
  codeRequirementPreview: { rows: [], file: "", sheetName: "" },
  appVersion: "0.0.0",
  filteredMaterials: [],
  filteredSummary: [],
  filteredDiaWiseSummary: [],
  filteredFinishType: [],
  excelFilters: {
    materials: new Map(),
    summary: new Map(),
    finishType: new Map(),
    diaWiseSummary: new Map(),
  },
  summaryValueSelections: new Map(),
  materialValueSelections: new Map(),
  selectedRows: {
    materials: new Set(),
    summary: new Set(),
    finishType: new Set(),
  },
  currentPage: {
    materials: 1,
    summary: 1,
    finishType: 1,
  },
  lastDownloadedFile: "",
  columnWidths: (() => {
    try {
      return JSON.parse(localStorage.getItem("zbom-column-widths") || '{"materials":{},"summary":{}}');
    } catch {
      return { materials: {}, summary: {} };
    }
  })(),
  openExcelFilter: null,
  updating: false,
  summaryCategorySelected: new Set(),
  summaryOptionsReady: false,
  routing: {},
  zkng: {},
  lsmwBom: {},
  bomCheck: {},
  characteristics: {},
  sapAssistant: null,
  sapAssistantSheet: { id: null, query: "", page: 1, data: null },
  manpower: null,
  manpowerPeople: { query: "", page: 1, data: null },
  manpowerFilters: {},
  // Dashboard scope (1.0.47): null = all people; { department, floor,
  // designation, supervisor, shift } = a dashboard click. The boxes
  // keep global counts; only the people list below changes.
  manpowerScope: null,
  manpowerPerson: null,
  machineProfile: null,
  machineProfileList: { tab: "Knitting", query: "", page: 1, pageSize: 100, data: null },
  // Dashboard scope (1.0.45): null = all machines; { department, floor } =
  // a Floor-wise row or department card click. The four breakdown boxes
  // (Type/Dia/Brand/Model-wise) recompute for the scope; the top cards
  // and the Floor-wise picker itself always show global counts.
  machineProfileScope: null,
  machineProfileDetail: null,
  machineProfileForm: null,
  machineProfileCalc: { inputs: null, result: null, excluded: {} },
  pendingDepartmentUpload: null,
};

const SUMMARY_CATEGORIES = [
  "34x24", "32x24", "L/RIB", "28x24", "36x24", "RIB", "28gg", "30x24",
  "L/S/J", "YARN DYED", "INTERLOCK", "FLEECE", "40X24", "38X24", "20gg",
  "14gg", "22gg", "26x24", "24x24", "NEED DIA",
];
const DIA_BALANCE_COLUMNS = [
  "Interlock", "Rib", "L/Rib", "22x24", "23x24", "24x24", "26x24",
  "28x24", "30x24", "32x24", "34x24", "36x24", "38x24", "40x24", "14gg",
  "20gg", "22gg", "28gg", "Fleece", "L/S/J", "YARN DYED", "Need Dia",
];
state.summaryCategorySelected = new Set(SUMMARY_CATEGORIES);

const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => [...document.querySelectorAll(selector)];
state.columnWidths.materials ||= {};
state.columnWidths.summary ||= {};
state.columnWidths.finishType ||= {};
const previewMode = new URLSearchParams(window.location.search).get("preview") === "1";

// Access Management Batch A1 (1.0.65): a guest gets ONLY the public
// calculators — header Calculator (popup, #calculatorBtn),
// Production Calculation, YD Stripe Calculator and Fabric Yarn Calculation
// (fleeceCalculation, renamed Fabric Yarn Calculation in 1.0.66)
// — plus sign-in and
// the visible Reviews list. Every other view is private company
// data and is hidden from guest navigation AND blocked in
// changeView, so signing out can never widen access. The server
// enforces the same rule on every private API (401 for guest);
// this UI gate is the visible half, never the only half.
const PUBLIC_GUEST_VIEWS = new Set([
  "productionCalculation", "ydStripeCalculator", "fleeceCalculation",
]);
function hasStoredSessionToken() {
  try {
    return Boolean(sessionStorage.getItem("zbom-online-token")
      || localStorage.getItem("zbom-online-token"));
  } catch (e) { return false; }
}
// True when the caller must be treated as guest right now. A stored
// token means sign-in state is still being confirmed by /api/state,
// so the initial private view is not yanked away from a signed-in
// user on reload; once state resolves as guest, renderAccess /
// changeView apply the public-only rule (and no private data was
// loaded in the meantime — web-erp.js skips it for guests).
function isGuestPublicOnly() {
  return !state.authenticated && !hasStoredSessionToken();
}

// Locked-but-visible sidebar (1.0.75): guests/free users SEE every
// module, marked with a lock; only allowed views work. Clicking a
// locked module shows the sign-in prompt and loads no data — the
// server/IPC enforcement is unchanged, this is only visibility.
function markLockedNav(allowedViews) {
  $$("nav button[data-view], .submodule-nav[data-view]").forEach((button) => {
    const locked = Boolean(allowedViews) && !allowedViews.has(button.dataset.view);
    if (allowedViews) button.classList.remove("hidden");
    button.classList.toggle("guest-locked", locked);
    let badge = button.querySelector(".lock-badge");
    if (locked && !badge) {
      badge = document.createElement("span");
      badge.className = "lock-badge";
      badge.textContent = "\u{1F512}";
      badge.title = "Sign in to access this module";
      button.appendChild(badge);
    } else if (!locked && badge) {
      badge.remove();
    }
  });
  if (allowedViews) {
    $$(".nav-group").forEach((el) => el.classList.remove("hidden"));
    $("#departmentNav")?.classList.remove("hidden");
    $("#materialSubmodules")?.classList.remove("hidden");
    $("#summarySubmodules")?.classList.remove("hidden");
  }
  const adminNav = $("#administrationNav");
  if (adminNav && allowedViews) adminNav.classList.remove("hidden");
  const panelNav = $("#adminPanelNav");
  if (panelNav && allowedViews) {
    panelNav.style.display = "flex";
    panelNav.classList.add("guest-locked");
    if (!panelNav.querySelector(".lock-badge")) {
      const badge = document.createElement("span");
      badge.className = "lock-badge";
      badge.textContent = "\u{1F512}";
      badge.style.marginLeft = "auto";
      panelNav.appendChild(badge);
    }
  } else if (panelNav) {
    panelNav.classList.remove("guest-locked");
    panelNav.querySelector(".lock-badge")?.remove();
  }
}
// Lock badges reflect ACTUAL permission (1.0.89): a user who can work
// on a module never sees a lock on it. Guests/free users keep the
// locked-but-visible sidebar; signed-in users get a lock ONLY on
// modules their effective moduleAccess denies (deny rules and
// ungranted grant modules such as Dia Wise Summary). Main Admin:
// no locks anywhere. Clicking a genuinely locked module still opens
// the Access Denied / Request Access flow in changeView.
function setNavLockBadge(button, locked, title) {
  button.classList.toggle("guest-locked", locked);
  let badge = button.querySelector(".lock-badge");
  if (locked && !badge) {
    badge = document.createElement("span");
    badge.className = "lock-badge";
    badge.textContent = "\u{1F512}";
    button.appendChild(badge);
  } else if (!locked && badge) {
    badge.remove();
    badge = null;
  }
  if (badge && title) badge.title = title;
}
function applyNavAccessLocks() {
  if (!state.authenticated) return; // guest/free handled by lockdown
  const isMainAdmin = state.access && state.access.role === "main_admin";
  const moduleAccess = state.moduleAccess || {};
  $$("nav button[data-view], .submodule-nav[data-view]").forEach((button) => {
    const view = button.dataset.view;
    const accessView = view === "bomCheck" ? "lsmwBomUpload" : view;
    const locked = !isMainAdmin && moduleAccess[accessView] === false;
    if (locked) button.classList.remove("hidden");
    setNavLockBadge(button, locked,
      "You do not have access to this module yet — click to request access");
  });
}
function showGuestLockedPrompt(freeUser) {
  const title = $("#guestLockedTitle");
  const text = $("#guestLockedText");
  const register = $("#guestLockedRegister");
  if (title) title.textContent = "Sign in to access this module";
  if (text) text.textContent = freeUser
    ? "This module contains company data. Sign in with your company account to access it. FREE accounts can use the calculators and message the Admin."
    : "This module contains company data. Sign in with your company account, or register FREE to keep using the calculators.";
  if (register) register.classList.toggle("hidden", Boolean(freeUser));
  const overlay = $("#guestLockedOverlay");
  if (overlay) overlay.classList.remove("hidden");
  else openAdminLogin();
}
function applyGuestNavLockdown() {
  const guest = !state.authenticated;
  if (guest) {
    markLockedNav(PUBLIC_GUEST_VIEWS);
    $("#administrationSubmodules")?.classList.add("hidden");
    $("#headerProfileSupportBtn")?.classList.add("hidden");
  } else {
    markLockedNav(null);
    $("#headerProfileSupportBtn")?.classList.remove("hidden");
  }
}
// ---- Web guest 7-day trial + FREE user (1.0.68, Batch B2) ----
// Guest calculators are free for 7 days from the first visit in
// this browser (first-seen date in browser storage — the honest
// limit is that clearing browser data restarts the trial). Every
// day a friendly prompt invites sign-in / FREE registration with
// minimal info and shows the remaining free days; it can be
// dismissed for that day. After 7 days the calculators require
// login (sign-in/register, visible Reviews and the company
// application link remain). Signed-in users are never trial-gated;
// a FREE account keeps the calculators permanently.
const GUEST_TRIAL_DAYS = 7;
const GUEST_FIRST_SEEN_KEY = "zbom-web-guest-first-seen";
const GUEST_PROMPT_DATE_KEY = "zbom-web-guest-prompt-date";
const GUEST_PING_DATE_KEY = "zbom-web-guest-ping-date";
function guestTrialToday() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
function guestFirstSeen() {
  let value = "";
  try { value = localStorage.getItem(GUEST_FIRST_SEEN_KEY) || ""; } catch (e) {}
  if (!Number.isFinite(Date.parse(value))) {
    value = new Date().toISOString();
    try { localStorage.setItem(GUEST_FIRST_SEEN_KEY, value); } catch (e) {}
  }
  return value;
}
// Mirrors guestTrialStatus in api/_admin.cjs (unit-tested there).
function guestTrialStatus() {
  const firstSeenMs = Date.parse(guestFirstSeen());
  const expiresMs = firstSeenMs + GUEST_TRIAL_DAYS * 24 * 60 * 60 * 1000;
  const msLeft = expiresMs - Date.now();
  return {
    expired: msLeft <= 0,
    daysLeft: Math.min(GUEST_TRIAL_DAYS,
      Math.max(0, Math.ceil(msLeft / (24 * 60 * 60 * 1000)))),
    trialDays: GUEST_TRIAL_DAYS,
  };
}
function isFreeUser() {
  return Boolean(state.authenticated && state.access
    && (state.access.isFreeUser || state.access.role === "free_user"));
}
const FREE_USER_VIEWS = new Set([
  "productionCalculation", "ydStripeCalculator", "fleeceCalculation",
  "userMessages", "settings",
]);
function guestTrialExpired() {
  return !state.authenticated && !hasStoredSessionToken()
    && guestTrialStatus().expired;
}
// Post-expiry calculator lock: hide calculator nav + header
// Calculator and the calculator views. Sign-in/register, Reviews
// and the company application link stay available.
function applyTrialLock() {
  const locked = guestTrialExpired();
  if (locked) {
    $$("nav button[data-view], .submodule-nav[data-view]").forEach((button) => {
      if (PUBLIC_GUEST_VIEWS.has(button.dataset.view)) {
        button.classList.remove("hidden");
        button.classList.add("guest-locked");
        if (!button.querySelector(".lock-badge")) {
          const badge = document.createElement("span");
          badge.className = "lock-badge";
          badge.textContent = "\u{1F512}";
          badge.title = "Sign in to access this module";
          button.appendChild(badge);
        }
      }
    });
    PUBLIC_GUEST_VIEWS.forEach((view) => document.getElementById(view)?.classList.add("hidden"));
    if (typeof closeCalculator === "function") closeCalculator();
  } else if (!state.authenticated || isFreeUser()) {
    $("#calculatorBtn")?.classList.remove("hidden");
    PUBLIC_GUEST_VIEWS.forEach((view) => document.getElementById(view)?.classList.remove("hidden"));
  }
  const el = $("#trialStatus");
  if (el) {
    if (state.authenticated) {
      el.textContent = "";
      el.classList.add("hidden");
    } else {
      const trial = guestTrialStatus();
      el.classList.remove("hidden");
      el.textContent = trial.expired
        ? "Free Trial expired — sign in or register FREE to continue using the calculators"
        : trial.daysLeft <= 1
          ? "Free Trial — last day. Register FREE to keep the calculators."
          : `Free Trial — ${trial.daysLeft} days left. Register FREE to keep the calculators.`;
    }
  }
}
function maybeShowTrialDailyPrompt() {
  if (state.authenticated || hasStoredSessionToken()) return;
  const trial = guestTrialStatus();
  if (trial.expired) {
    $("#trialExpiredOverlay")?.classList.remove("hidden");
    return;
  }
  let shownDate = "";
  try { shownDate = localStorage.getItem(GUEST_PROMPT_DATE_KEY) || ""; } catch (e) {}
  if (shownDate === guestTrialToday()) return;
  const title = $("#trialDailyTitle");
  const text = $("#trialDailyText");
  if (title) title.textContent = trial.daysLeft <= 1
    ? "Last free day!"
    : `${trial.daysLeft} free days left`;
  if (text) text.textContent = `Enjoy the ZBOM calculators free — ${trial.daysLeft} day${trial.daysLeft === 1 ? "" : "s"} remaining. `
    + "Sign in or register FREE with minimal info (name, email, password) to keep using ZBOM after the free days end.";
  $("#trialDailyOverlay")?.classList.remove("hidden");
}
function dismissTrialDailyPrompt() {
  try { localStorage.setItem(GUEST_PROMPT_DATE_KEY, guestTrialToday()); } catch (e) {}
  $("#trialDailyOverlay")?.classList.add("hidden");
}
// Anonymous guest counter ping: at most once per browser per day;
// the server stores only date + count (no identity).
function maybePingGuestUsage() {
  if (state.authenticated || hasStoredSessionToken()) return;
  let pingDate = "";
  try { pingDate = localStorage.getItem(GUEST_PING_DATE_KEY) || ""; } catch (e) {}
  if (pingDate === guestTrialToday()) return;
  try { localStorage.setItem(GUEST_PING_DATE_KEY, guestTrialToday()); } catch (e) {}
  if (window.erp && typeof window.erp.guestUsagePing === "function") {
    window.erp.guestUsagePing().catch(() => {});
  }
}
// Called once the session is known (initial state, sign-in,
// registration, sign-out): start/refresh the trial UI for guests,
// clear it for signed-in users.
function refreshGuestTrialUi(showPrompt = true) {
  applyTrialLock();
  if (state.authenticated) {
    $("#trialDailyOverlay")?.classList.add("hidden");
    $("#trialExpiredOverlay")?.classList.add("hidden");
    return;
  }
  maybePingGuestUsage();
  if (showPrompt) maybeShowTrialDailyPrompt();
}
// Free-user nav: calculators + Messages (+ Settings for password),
// Reviews and the company application link. Everything else is
// company data and stays hidden; the server 403s it regardless.
function applyFreeNavLockdown() {
  if (!isFreeUser()) return;
  markLockedNav(FREE_USER_VIEWS);
  $("#administrationSubmodules")?.classList.add("hidden");
  $("#userMessagesNav")?.classList.remove("hidden");
  $("#headerProfileSupportBtn")?.classList.remove("hidden");
  $("#calculatorBtn")?.classList.remove("hidden");
}
if (previewMode) $("#previewBadge")?.classList.remove("hidden");

function showNotice(message, type = "info", action) {
  const element = $("#notice");
  element.textContent = message;
  element.className = `notice ${type}`;
  window.clearTimeout(showNotice.timer);
  // A notice with an action (for example "Change Password Now" after a
  // temporary-password sign-in) stays longer and gets a button.
  const hideAfter = action ? 20000 : 7000;
  if (action && action.label) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "notice-action";
    btn.textContent = action.label;
    btn.addEventListener("click", () => {
      element.classList.add("hidden");
      window.clearTimeout(showNotice.timer);
      if (typeof action.onClick === "function") action.onClick();
    });
    element.appendChild(btn);
  }
  showNotice.timer = window.setTimeout(() => element.classList.add("hidden"), hideAfter);
}

// ---- Account Validity (3-month default) + Recovery ----
// A signed-in user whose account validity ended can still sign in, but
// cannot do any file/data work until the Main Admin renews the
// account (server-enforced). The Main Admin never expires.
async function refreshValidityStatus(showExpiredPopup = false) {
  try {
    const validity = await window.erp.getMyValidity();
    if (!validity) return null;
    state.validity = validity;
    renderValidityStatus();
    if (showExpiredPopup && state.authenticated && validity.hasAccount && validity.expired && !state.validityPopupShown) {
      state.validityPopupShown = true;
      showValidityExpiredPopup();
    }
    return validity;
  } catch {
    return null;
  }
}

function renderValidityStatus() {
  const el = $("#validityStatus");
  if (!el) return;
  const v = state.validity;
  if (!state.authenticated || !v || !v.hasAccount || v.isMainAdmin) {
    el.textContent = "";
    el.classList.add("hidden");
    return;
  }
  el.classList.remove("hidden");
  if (v.expired) {
    el.textContent = "Account expired — request recovery to continue";
  } else if (v.daysLeft <= 7) {
    el.textContent = `Account validity — ${v.daysLeft} day${v.daysLeft === 1 ? "" : "s"} left (until ${formatDate(v.validUntil)})`;
  } else {
    el.textContent = `Account valid until ${formatDate(v.validUntil)}`;
  }
}

function showValidityExpiredPopup() {
  const btn = $("#validityRequestRecoveryBtn");
  if (btn) { btn.disabled = false; btn.textContent = "Request Account Recovery"; }
  $("#validityRecoveryNote")?.classList.add("hidden");
  $("#validityExpiredOverlay")?.classList.remove("hidden");
}

function hideValidityExpiredPopup() {
  $("#validityExpiredOverlay")?.classList.add("hidden");
}

// Trial (guests) + validity (signed-in users) in one check, for every
// client-side file operation (Production/Yarn upload or download).
// Mirrors ensureFileOpAllowed in the desktop renderer — it was missing
// here, so the Production Calculation Template button threw a
// ReferenceError and silently did nothing (1.0.99 fix).
function ensureFileOpAllowed() {
  if (guestTrialExpired()) {
    $("#trialExpiredOverlay")?.classList.remove("hidden");
    return false;
  }
  const v = state.validity;
  if (state.authenticated && v && v.hasAccount && !v.isMainAdmin
      && (v.expired || v.valid === false)) {
    showValidityExpiredPopup();
    return false;
  }
  return true;
}

async function requestAccountRecovery() {
  const btn = $("#validityRequestRecoveryBtn");
  if (btn) { btn.disabled = true; btn.textContent = "Sending…"; }
  try {
    const result = await window.erp.requestAccountRecovery();
    if (!result || !result.ok) {
      showNotice(result?.message || "The recovery request could not be sent.", "warning");
      return;
    }
    $("#validityRecoveryNote")?.classList.remove("hidden");
    if (btn) btn.textContent = "Request Sent";
    showNotice(result.message || "Your recovery request was sent to the Admin.", "success");
  } catch (error) {
    showNotice(`The recovery request could not be sent: ${error.message}`, "warning");
  } finally {
    if (btn) btn.disabled = false;
  }
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

function formatDate(value) {
  if (!value) return "Never";
  const d = new Date(value);
  if (isNaN(d.getTime())) return String(value);
  const day = String(d.getDate()).padStart(2, "0");
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const year = d.getFullYear();
  const hours = String(d.getHours()).padStart(2, "0");
  const minutes = String(d.getMinutes()).padStart(2, "0");
  const seconds = String(d.getSeconds()).padStart(2, "0");
  if (d.getHours() === 0 && d.getMinutes() === 0 && d.getSeconds() === 0) {
    return `${day}.${month}.${year}`;
  }
  return `${day}.${month}.${year}, ${hours}:${minutes}:${seconds}`;
}

function formatFileSize(value) {
  const bytes = Number(value) || 0;
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function debounce(callback, wait = 180) {
  let timer;
  return (...args) => {
    window.clearTimeout(timer);
    timer = window.setTimeout(() => callback(...args), wait);
  };
}

function formatUsageTime(totalSeconds) {
  const seconds = Math.max(0, Number(totalSeconds) || 0);
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  if (hours) return `${hours}h ${minutes}m`;
  if (minutes) return `${minutes}m`;
  return seconds ? "< 1m" : "Not recorded";
}

function numberFrom(row, names) {
  for (const name of names) {
    if (row[name] !== undefined && row[name] !== "") {
      const value = Number(String(row[name]).replace(/,/g, ""));
      if (Number.isFinite(value)) return value;
    }
  }
  return 0;
}

function diaNumber(row, column) {
  const value = Number(String(row[column] ?? "").replace(/,/g, ""));
  return Number.isFinite(value) ? value : 0;
}

function formatTons(value) {
  const wholeTons = Math.round(value / 1000);
  return `${wholeTons} Ton`;
}

function dateFrom(row) {
  const value = row["Kniting Compolite Date"]
    || row["Knitting Complite Date"]
    || row["Order Sheet Received Date"]
    || row["Last Yarn Allocation Date "]
    || row["Plan Date"]
    || row.Date
    || row.DATE
    || row["Delivery Date"]
    || "";
  if (!value) return "";
  const parsed = new Date(value);
  return Number.isNaN(parsed.valueOf()) ? String(value).slice(0, 10) : parsed.toISOString().slice(0, 10);
}

function normalizedSearchText(value) {
  return String(value ?? "").trim().toLowerCase().replace(/\s+/g, " ");
}

function searchValueMatches(value, query) {
  const text = normalizedSearchText(value);
  const term = normalizedSearchText(query);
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

function rowMatchesQuery(row, query) {
  const terms = searchTerms(query);
  if (!terms.length) return true;
  const values = Object.values(row);
  return terms.every((term) => values.some((value) => searchValueMatches(value, term)));
}

function valueMatchesAllTerms(value, query) {
  return searchTerms(query).every((term) => searchValueMatches(value, term));
}

function filterRows(rows, query, from = "", to = "") {
  return rows.filter((row) => {
    const textMatch = rowMatchesQuery(row, query);
    const date = dateFrom(row);
    const fromMatch = !from || !date || date >= from;
    const toMatch = !to || !date || date <= to;
    return textMatch && fromMatch && toMatch;
  });
}

function excelValue(row, column) {
  const value = String(row[column] ?? "").trim();
  return value || "(Blanks)";
}

function applyExcelFilters(rows, tableType) {
  const filters = state.excelFilters[tableType];
  if (!filters?.size) return rows;
  return rows.filter((row) =>
    [...filters.entries()].every(([column, excluded]) =>
      !excluded.has(excelValue(row, column)),
    ),
  );
}

function sourceRowsFor(tableType) {
  if (tableType === "materials") return state.snapshot.materials || [];
  if (tableType === "summary") return state.snapshot.summary || [];
  if (tableType === "finishType") return state.snapshot.finishType || [];
  if (tableType === "diaWiseSummary") return state.snapshot.diaWiseSummary || [];
  return [];
}

function defaultColumnWidth(column) {
  const preferred = {
    "Short Name": 180,
    "Full Name": 420,
    Remarks: 360,
    "Grey Material": 120,
    DESCRIPTION: 220,
    "MATERIAL TYPE": 120,
    GROUP: 100,
    "FABRIC TYPE": 130,
    FABRICATION: 150,
    "DESIGN/JACQUARD DESIGN": 180,
    "FABRIC COMPOSITION": 160,
    GSM: 80,
    "FINISH TYPE": 110,
    "YARN COUNT & PROCESS-1": 190,
    "FIBRE TYPE": 120,
    "SPECIAL TREATMENT": 150,
    "COLOR CODE / COLOR": 150,
    "COLOR COMBO": 130,
    "REPET SIZE": 110,
  };
  return preferred[column] || Math.min(190, Math.max(100, column.length * 7 + 34));
}

function columnWidth(tableType, column) {
  const saved = state.columnWidths[tableType]?.[column];
  if (tableType === "finishType") {
    const readableMinimum = { "Short Name": 180, "Full Name": 420, Remarks: 360 }[column];
    if (readableMinimum) return Math.max(Number(saved) || 0, readableMinimum);
  }
  return saved || defaultColumnWidth(column);
}

const textMeasureCanvas = document.createElement("canvas");
const textMeasureContext = textMeasureCanvas.getContext("2d");

function shrinkToFitFontSize(text, width, baseSize = 9, reservedSpace = 18) {
  const available = Math.max(10, width - reservedSpace);
  textMeasureContext.font = `${baseSize}px "Segoe UI", Arial, sans-serif`;
  const measured = textMeasureContext.measureText(String(text || "")).width;
  if (measured <= available) return baseSize;
  return Math.max(6, Number((baseSize * available / measured).toFixed(2)));
}

function resizeCellText(cell, width) {
  const isHeader = cell.tagName === "TH";
  cell.style.fontSize = `${shrinkToFitFontSize(
    cell.dataset.fitText || cell.textContent,
    width,
    isHeader ? 9.5 : 9,
    isHeader ? 36 : 18,
  )}px`;
}

function saveColumnWidths() {
  localStorage.setItem("zbom-column-widths", JSON.stringify(state.columnWidths));
}

function updateFrozenColumns(table, tableType, columns) {
  if (tableType !== "materials") return;
  table.querySelectorAll(".select-column").forEach((cell) => {
    cell.classList.add("frozen-column", "frozen-select");
    cell.style.left = "0px";
  });
  let left = 38;
  columns.slice(0, 2).forEach((column, index) => {
    table.querySelectorAll(`[data-column-index="${index}"]`).forEach((cell) => {
      cell.classList.add("frozen-column");
      cell.classList.toggle("freeze-boundary", index === 1);
      cell.style.left = `${left}px`;
    });
    left += columnWidth(tableType, column);
  });
}

function startColumnResize(event, table, tableType, column, columnIndex) {
  event.preventDefault();
  event.stopPropagation();
  const startX = event.clientX;
  const startWidth = columnWidth(tableType, column);
  const col = table.querySelector(`col[data-column-index="${columnIndex}"]`);
  const cells = () => table.querySelectorAll(`[data-column-index="${columnIndex}"]`);

  const onMove = (moveEvent) => {
    const width = Math.max(55, Math.min(460, startWidth + moveEvent.clientX - startX));
    state.columnWidths[tableType][column] = width;
    if (col) col.style.width = `${width}px`;
    cells().forEach((cell) => {
      cell.style.width = `${width}px`;
      resizeCellText(cell, width);
    });
    const totalWidth = 38 + [...table.querySelectorAll("col[data-column-index]")]
      .reduce((sum, item) => sum + Number.parseFloat(item.style.width || "0"), 0);
    table.style.width = `${totalWidth}px`;
    const sourceRows = sourceRowsFor(tableType);
    const columns = sourceRows?.length ? Object.keys(sourceRows[0]) : [];
    updateFrozenColumns(table, tableType, columns);
  };

  const onUp = () => {
    document.removeEventListener("mousemove", onMove);
    document.removeEventListener("mouseup", onUp);
    document.body.classList.remove("resizing-column");
    saveColumnWidths();
  };

  document.body.classList.add("resizing-column");
  document.addEventListener("mousemove", onMove);
  document.addEventListener("mouseup", onUp);
}

function renderTable(table, rows, tableType) {
  const sourceRows = sourceRowsFor(tableType);
  const columns = sourceRows?.length ? Object.keys(sourceRows[0]) : [];
  const pageSize = 100;
  const totalPages = Math.max(1, Math.ceil(rows.length / pageSize));
  state.currentPage[tableType] = Math.min(Math.max(1, state.currentPage[tableType]), totalPages);
  const pageStart = (state.currentPage[tableType] - 1) * pageSize;
  const visibleRows = rows.slice(pageStart, pageStart + pageSize);
  const selected = state.selectedRows[tableType];
  table.innerHTML = "";
  const colgroup = document.createElement("colgroup");
  const selectCol = document.createElement("col");
  selectCol.style.width = "38px";
  colgroup.appendChild(selectCol);
  columns.forEach((column, index) => {
    const col = document.createElement("col");
    col.dataset.columnIndex = String(index);
    col.style.width = `${columnWidth(tableType, column)}px`;
    colgroup.appendChild(col);
  });
  table.appendChild(colgroup);
  table.style.width = `${38 + columns.reduce((sum, column) => sum + columnWidth(tableType, column), 0)}px`;
  const head = document.createElement("thead");
  const headRow = document.createElement("tr");
  const selectHead = document.createElement("th");
  selectHead.className = "select-column";
  const selectAll = document.createElement("input");
  selectAll.type = "checkbox";
  const selectedVisible = visibleRows.filter((row) => selected.has(row)).length;
  selectAll.checked = visibleRows.length > 0 && selectedVisible === visibleRows.length;
  selectAll.indeterminate = selectedVisible > 0 && selectedVisible < visibleRows.length;
  selectAll.title = "Select all visible";
  selectAll.addEventListener("change", () => {
    visibleRows.forEach((row) => {
      if (selectAll.checked) selected.add(row);
      else selected.delete(row);
    });
    renderTable(table, rows, tableType);
    updateExportLabels(tableType);
  });
  selectHead.appendChild(selectAll);
  headRow.appendChild(selectHead);
  columns.forEach((column, columnIndex) => {
    const cell = document.createElement("th");
    const width = columnWidth(tableType, column);
    cell.dataset.columnIndex = String(columnIndex);
    cell.dataset.fitText = column;
    cell.style.width = `${width}px`;
    resizeCellText(cell, width);
    const button = document.createElement("button");
    button.className = "table-filter-button";
    if (state.excelFilters[tableType]?.has(column)) button.classList.add("filtered");
    button.dataset.tableType = tableType;
    button.dataset.column = column;
    const label = document.createElement("span");
    label.textContent = column;
    const arrow = document.createElement("i");
    arrow.textContent = "▼";
    button.append(label, arrow);
    cell.appendChild(button);
    const resizer = document.createElement("span");
    resizer.className = "column-resizer";
    resizer.title = "Drag to resize column";
    resizer.addEventListener("mousedown", (event) =>
      startColumnResize(event, table, tableType, column, columnIndex),
    );
    cell.appendChild(resizer);
    headRow.appendChild(cell);
  });
  head.appendChild(headRow);
  table.appendChild(head);

  const body = document.createElement("tbody");
  for (const row of visibleRows) {
    const tr = document.createElement("tr");
    if (selected.has(row)) tr.classList.add("selected");
    const selectCell = document.createElement("td");
    selectCell.className = "select-column";
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.checked = selected.has(row);
    checkbox.title = "Select this row";
    checkbox.addEventListener("change", () => {
      if (checkbox.checked) selected.add(row);
      else selected.delete(row);
      tr.classList.toggle("selected", checkbox.checked);
      updateExportLabels(tableType);
    });
    selectCell.appendChild(checkbox);
    tr.appendChild(selectCell);
    columns.forEach((column, columnIndex) => {
      const cell = document.createElement("td");
      const width = columnWidth(tableType, column);
      cell.dataset.columnIndex = String(columnIndex);
      const cellText = String(row[column] ?? "");
      cell.dataset.fitText = cellText;
      cell.style.width = `${width}px`;
      resizeCellText(cell, width);
      cell.textContent = cellText;
      cell.title = cell.textContent;
      tr.appendChild(cell);
    });
    body.appendChild(tr);
  }
  table.appendChild(body);
  updateFrozenColumns(table, tableType, columns);
  renderPagination(tableType, rows.length, pageSize);
}

function renderPagination(tableType, totalRows, pageSize) {
  const page = state.currentPage[tableType];
  const totalPages = Math.max(1, Math.ceil(totalRows / pageSize));
  const prefix = tableType === "materials" ? "material" : tableType;
  const container = $(`#${prefix}Pagination`);
  const meta = $(`#${prefix}PageMeta`);
  const firstRecord = totalRows ? (page - 1) * pageSize + 1 : 0;
  const lastRecord = Math.min(page * pageSize, totalRows);
  meta.textContent = "Drag a header border to resize";
  container.innerHTML = "";

  const addButton = (label, targetPage, options = {}) => {
    const button = document.createElement("button");
    button.textContent = label;
    button.disabled = options.disabled;
    button.classList.toggle("active", options.active);
    button.addEventListener("click", () => {
      state.currentPage[tableType] = targetPage;
      if (tableType === "materials") renderMaterials();
      else if (tableType === "summary") renderSummary();
      else renderFinishType();
      const scroll = $(`#${prefix}Table`).closest(".table-scroll");
      if (scroll) scroll.scrollTop = 0;
    });
    container.appendChild(button);
  };

  addButton("« First Page", 1, { disabled: page <= 1 });
  addButton("‹ Previous", page - 1, { disabled: page <= 1 });
  const start = Math.max(1, Math.min(page - 3, totalPages - 6));
  const end = Math.min(totalPages, start + 6);
  for (let number = start; number <= end; number += 1) {
    addButton(String(number), number, { active: number === page });
  }
  addButton("Next ›", page + 1, { disabled: page >= totalPages });
  const summary = document.createElement("span");
  summary.textContent = `Page ${page.toLocaleString()} of ${totalPages.toLocaleString()}`;
  container.appendChild(summary);
}

function renderCodeRequirementPreview() {
  const preview = state.codeRequirementPreview || {};
  const rows = preview.rows || [];
  const table = $("#codeRequirementPreviewTable");
  table.innerHTML = "";
  if (!rows.length) {
    $("#codeRequirementPreviewInfo").textContent = preview.message || "Template preview is not available.";
    return;
  }
  const columns = Object.keys(rows[0]);
  const widths = columns.map((column, index) => {
    const workbookWidth = Number(preview.columnWidths?.[index]);
    if (workbookWidth > 0) return Math.max(80, Math.min(300, Math.round(workbookWidth * 1.35)));
    const longest = Math.max(
      column.length,
      ...rows.map((row) => String(row[column] ?? "").length),
    );
    return Math.min(250, Math.max(105, longest * 6 + 24));
  });
  const colgroup = document.createElement("colgroup");
  widths.forEach((width) => {
    const col = document.createElement("col");
    col.style.width = `${width}px`;
    colgroup.appendChild(col);
  });
  table.appendChild(colgroup);
  table.style.width = `${widths.reduce((sum, width) => sum + width, 0)}px`;
  const head = document.createElement("thead");
  const headerRow = document.createElement("tr");
  columns.forEach((column, index) => {
    const cell = document.createElement("th");
    cell.textContent = column;
    cell.title = column;
    cell.dataset.fitText = column;
    resizeCellText(cell, widths[index]);
    headerRow.appendChild(cell);
  });
  head.appendChild(headerRow);
  table.appendChild(head);
  const body = document.createElement("tbody");
  rows.forEach((row) => {
    const tableRow = document.createElement("tr");
    columns.forEach((column, index) => {
      const cell = document.createElement("td");
      const value = String(row[column] ?? "");
      cell.textContent = value;
      cell.title = value;
      cell.dataset.fitText = value;
      resizeCellText(cell, widths[index]);
      tableRow.appendChild(cell);
    });
    body.appendChild(tableRow);
  });
  table.appendChild(body);
  $("#codeRequirementPreviewInfo").textContent =
    `${preview.file} · Sheet: ${preview.sheetName} · Range: ${preview.worksheetRange || "—"} · ${columns.length} columns`;
}

function renderRoutingState() {
  const routing = state.routing || {};
  const isFullAdmin = state.access.role === "admin" || state.access.role === "main_admin";
  const serviceReady = routing.masterReady;
  $("#routingMasterStatus").textContent = serviceReady ? "Ready" : "Not Available";
  $("#routingMasterStatus").classList.toggle("not-ready", !serviceReady);
  $("#routingMasterDate").textContent = routing.masterUpdatedAt ? `Template updated ${formatDate(routing.masterUpdatedAt)}` : "Secured ROUTING template";
  $("#routingAdminMaster").classList.toggle("hidden", !isFullAdmin);
  $("#routingMasterAdminInfo").textContent = routing.masterFile
    ? `${routing.masterFile} · Updated ${formatDate(routing.masterUpdatedAt)}`
    : "Only Admin can view or replace this secured backend workbook.";
  $("#importRoutingMaterial").disabled = !routing.canImport;
  $("#clearRoutingMaterial").disabled = false;
  $("#importRoutingMaterial").title = !routing.canImport ? "Access Restricted. Please log in as Master User or Admin." : "";
  $("#routingMaterialInfo").textContent = routing.materialFile
    ? `${routing.materialFile} · Generated ${formatDate(routing.generatedAt)}`
    : "No Material Code file selected.";
  const hasImport = Boolean(routing.materialFile);
  $("#routingResults").classList.toggle("hidden", !hasImport);
  $("#routingImportedRows").textContent = Number(routing.importedRows || 0).toLocaleString();
  $("#routingMatchedRows").textContent = Number(routing.matchedRows || 0).toLocaleString();
  $("#routingUnmatchedRows").textContent = Number(routing.unmatchedRows || 0).toLocaleString();
  const unmatched = routing.unmatchedKeys || [];
  $("#routingUnmatched").classList.toggle("hidden", !unmatched.length);
  $("#routingReviewMessage").textContent = routing.canManageMaster ? "Admin review required for the following ROUTING references." : "Some ROUTING entries need Admin review before download.";
  $("#routingUnmatchedList").classList.toggle("hidden", !routing.canManageMaster);
  $("#routingUnmatchedList").replaceChildren(...unmatched.map((item) => {
    const chip = document.createElement("span");
    chip.textContent = `${item.materialNumber}: ${item.key || "Blank link"}`;
    return chip;
  }));
  $("#downloadRoutingReady").disabled = !routing.ready;
  $("#routingReadyInfo").textContent = routing.ready
    ? `${Number(routing.importedRows || 0).toLocaleString()} structured ROUTING entries ready · Excel format`
    : routing.unmatchedRows
      ? `${Number(routing.unmatchedRows).toLocaleString()} entries need Admin review before the Ready file can be downloaded.`
      : "Process a Material Code file to prepare the ROUTING Upload Ready file.";
}

function renderZkngState() {
  const zkng = state.zkng || {};
  const serviceReady = zkng.masterReady !== false;
  if ($("#zkngServiceStatus")) {
    $("#zkngServiceStatus").textContent = serviceReady ? "Ready" : "Not Available";
    $("#zkngServiceStatus").classList.toggle("not-ready", !serviceReady);
  }
  if ($("#zkngServiceDate")) {
    $("#zkngServiceDate").textContent = zkng.zkngMasterUpdatedAt ? `Template updated ${formatDate(zkng.zkngMasterUpdatedAt)}` : "Secured SAP template";
  }
  const isFullAdmin = state.access.role === "admin" || state.access.role === "main_admin";
  if ($("#zkngAdminMaster")) $("#zkngAdminMaster").classList.toggle("hidden", !isFullAdmin);
  if ($("#zkngMasterAdminInfo")) $("#zkngMasterAdminInfo").textContent = zkng.zkngMasterFile ? `${zkng.zkngMasterFile} · Updated ${formatDate(zkng.zkngMasterUpdatedAt)}` : "ZKNG Material Master is not available.";
  if ($("#importZkngMaterial")) $("#importZkngMaterial").disabled = !zkng.canImport;
  if ($("#clearZkngMaterial")) $("#clearZkngMaterial").disabled = false;
  if ($("#zkngMaterialInfo")) $("#zkngMaterialInfo").textContent = zkng.materialFile ? `${zkng.materialFile} · Processed ${formatDate(zkng.generatedAt)}` : "No Material Code file selected.";
  if ($("#zkngResults")) $("#zkngResults").classList.remove("hidden");
  if ($("#zkngImportedRows")) $("#zkngImportedRows").textContent = Number(zkng.importedRows || 0).toLocaleString();
  if ($("#zkngMatchedRows")) $("#zkngMatchedRows").textContent = Number(zkng.matchedRows || 0).toLocaleString();
  if ($("#zkngUnmatchedRows")) $("#zkngUnmatchedRows").textContent = Number(zkng.unmatchedRows || 0).toLocaleString();
  if ($("#downloadZkngReady")) $("#downloadZkngReady").disabled = !zkng.materialReady;
  if ($("#downloadBothReady")) $("#downloadBothReady").disabled = !(zkng.materialReady && zkng.ready);
  if ($("#zkngReadyInfo")) $("#zkngReadyInfo").textContent = zkng.materialReady ? `${Number(zkng.importedRows || 0).toLocaleString()} fixed-value entries ready · Direct SAP upload format` : "Process a Material Code file to prepare the ZKNG Ready file.";
}

async function refreshZkngState() {
  try { state.zkng = await window.erp.getZkngState(); renderZkngState(); } catch (error) { showNotice(`ZKNG service unavailable: ${error.message}`, "warning"); }
}

function renderLsmwBomState() {
  const lsmwBom = state.lsmwBom || {};
  const isFullAdmin = state.access.role === "admin" || state.access.role === "main_admin";
  const serviceReady = lsmwBom.masterReady !== false;
  if ($("#lsmwBomServiceStatus")) {
    $("#lsmwBomServiceStatus").textContent = serviceReady ? "Ready" : "Not Available";
    $("#lsmwBomServiceStatus").classList.toggle("not-ready", !serviceReady);
  }
  if ($("#lsmwBomServiceDate")) {
    $("#lsmwBomServiceDate").textContent = lsmwBom.masterUpdatedAt ? `Rules updated ${formatDate(lsmwBom.masterUpdatedAt)}` : "Secured BOM rules";
  }
  if ($("#lsmwBomAdminMaster")) $("#lsmwBomAdminMaster").classList.toggle("hidden", !isFullAdmin);
  if ($("#lsmwBomMasterAdminInfo")) $("#lsmwBomMasterAdminInfo").textContent = lsmwBom.masterFile ? `${lsmwBom.masterFile} · Updated ${formatDate(lsmwBom.masterUpdatedAt)}` : "LSMW BOM Master is ready.";
  if ($("#importLsmwBomMaterial")) $("#importLsmwBomMaterial").disabled = !lsmwBom.canImport;
  if ($("#clearLsmwBomMaterial")) $("#clearLsmwBomMaterial").disabled = false;
  if ($("#lsmwBomMaterialInfo")) $("#lsmwBomMaterialInfo").textContent = lsmwBom.materialFile ? `${lsmwBom.materialFile} · Processed ${formatDate(lsmwBom.generatedAt)}` : "No Material Code file selected.";
  if ($("#lsmwBomResults")) $("#lsmwBomResults").classList.toggle("hidden", !lsmwBom.materialFile);
  if ($("#lsmwBomImportedRows")) $("#lsmwBomImportedRows").textContent = Number(lsmwBom.importedRows || 0).toLocaleString();
  if ($("#lsmwBomHeaderRows")) $("#lsmwBomHeaderRows").textContent = Number(lsmwBom.headerRowsCount || 0).toLocaleString();
  if ($("#lsmwBomItemRows")) $("#lsmwBomItemRows").textContent = Number(lsmwBom.itemRowsCount || 0).toLocaleString();
  const ready = Boolean(lsmwBom.ready);
  ["downloadAllLsmwBom", "downloadHeaderBomXlsx", "downloadHeaderBomTxt", "downloadItemBomXlsx", "downloadItemBomTxt"].forEach((id) => {
    const btn = $(`#${id}`);
    if (btn) btn.disabled = !ready;
  });
  if ($("#lsmwBomReadyInfo")) $("#lsmwBomReadyInfo").textContent = ready ? "Ready: 4 files" : "Process a Material Code file to prepare all four LSMW BOM files.";
}

async function refreshLsmwBomState() {
  try {
    if (typeof window.erp.getLsmwBomState === "function") {
      state.lsmwBom = await window.erp.getLsmwBomState();
    } else {
      state.lsmwBom = { masterReady: true, canManageMaster: state.access?.role === "admin" || state.access?.role === "main_admin" };
    }
    renderLsmwBomState();
  } catch (error) {
    showNotice(`LSMW BOM status could not load: ${error.message}`, "warning");
  }
}

let bomCheckFilter = "all";

function renderBomCheckState() {
  const bomCheck = state.bomCheck || {};
  const yarn = bomCheck.yarnMaster || null;
  const fabric = bomCheck.fabricMaster || {};
  const bom = bomCheck.bom || null;
  const lastRun = bomCheck.lastRun || null;
  const totals = lastRun?.totals || null;
  if ($("#bomCheckServiceStatus")) $("#bomCheckServiceStatus").textContent = lastRun ? (totals.notOk === 0 ? "Passed" : `${totals.notOk} NOT OK`) : "No check yet";
  if ($("#bomCheckServiceStatus")) $("#bomCheckServiceStatus").classList.toggle("not-ready", Boolean(lastRun && totals.notOk > 0));
  if ($("#bomCheckServiceStatus")) $("#bomCheckServiceStatus").classList.toggle("idle", !lastRun);
  if ($("#bomCheckServiceDate")) $("#bomCheckServiceDate").textContent = lastRun ? `Checked ${formatDate(lastRun.at)} · ${lastRun.bomFile || ""}` : "Upload a BOM file and run a check";
  if ($("#bomCheckYarnMasterInfo")) {
    $("#bomCheckYarnMasterInfo").textContent = yarn
      ? `Uploaded ${formatDate(yarn.uploadedAt)}${yarn.uploadedBy ? ` by ${yarn.uploadedBy}` : ""} · ${Number(yarn.components || 0).toLocaleString()} components · kept in this browser session only`
      : (bomCheck.yarnMasterError ? `Yarn master could not be read: ${bomCheck.yarnMasterError}` : "No Yarn master uploaded yet.");
  }
  if ($("#uploadYarnMaster")) $("#uploadYarnMaster").classList.toggle("hidden", !bomCheck.canUploadYarnMaster);
  renderBomCheckYarnHistory();
  if ($("#bomCheckFabricMasterInfo")) {
    $("#bomCheckFabricMasterInfo").textContent = (fabric.rows || 0) > 0
      ? `${Number(fabric.rows).toLocaleString()} materials loaded · Last updated ${formatDate(fabric.updatedAt)}`
      : "Fabric master not loaded.";
  }
  if ($("#bomCheckMaterialInfo")) {
    $("#bomCheckMaterialInfo").textContent = bom
      ? `Uploaded ${formatDate(bom.uploadedAt)} · ${bom.checkable} materials to check (${bom.skipped} skipped)`
      : "No BOM file selected.";
  }
  if ($("#runBomCheckV2")) $("#runBomCheckV2").disabled = !bom;
  if ($("#recheckBomCheckV2")) $("#recheckBomCheckV2").disabled = !lastRun;
  if ($("#bomCheckRunInfo")) {
    $("#bomCheckRunInfo").textContent = lastRun
      ? `Last ${lastRun.kind === "recheck" ? "recheck" : "check"} ${formatDate(lastRun.at)} · ${totals.ok} OK, ${totals.notOk} NOT OK`
      : (bom ? "Ready to check." : "Upload a BOM file to enable the check.");
  }
  if ($("#bomCheckResults")) $("#bomCheckResults").classList.toggle("hidden", !lastRun);
  if (lastRun) {
    if ($("#bomCheckTotalRows")) $("#bomCheckTotalRows").textContent = Number(totals.checked || 0).toLocaleString();
    if ($("#bomCheckOkRows")) $("#bomCheckOkRows").textContent = Number(totals.ok || 0).toLocaleString();
    if ($("#bomCheckNotOkRows")) $("#bomCheckNotOkRows").textContent = Number(totals.notOk || 0).toLocaleString();
    if ($("#bomCheckSkippedRows")) $("#bomCheckSkippedRows").textContent = Number(totals.skipped || 0).toLocaleString();
  }
  if ($("#bomCheckResultsCard")) $("#bomCheckResultsCard").classList.toggle("hidden", !lastRun);
  if ($("#bomCheckDownloadCard")) $("#bomCheckDownloadCard").classList.toggle("hidden", !lastRun);
  if ($("#downloadBomCheckV2Report")) $("#downloadBomCheckV2Report").disabled = !lastRun;
  if ($("#bomCheckReadyInfo")) $("#bomCheckReadyInfo").textContent = lastRun ? `Checked ${formatDate(lastRun.at)} · ${totals.ok} OK, ${totals.notOk} NOT OK` : "Run a check to enable the download.";
  renderBomCheckResults();
  renderBomCheckHistory();
}

function renderBomCheckResults() {
  const lastRun = state.bomCheck?.lastRun;
  const table = $("#bomCheckResultsTable");
  const filters = $("#bomCheckFilters");
  if (!table || !filters) return;
  const results = lastRun?.results || [];
  const totals = lastRun?.totals || { ok: 0, notOk: 0 };
  const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  filters.innerHTML = "";
  const mkFilter = (label, value, count) => {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = `${label} (${Number(count || 0)})`;
    button.classList.toggle("active", bomCheckFilter === value);
    button.addEventListener("click", () => { bomCheckFilter = value; renderBomCheckResults(); });
    filters.appendChild(button);
  };
  mkFilter("All", "all", results.length);
  mkFilter("OK", "ok", totals.ok);
  mkFilter("NOT OK", "notOk", totals.notOk);
  const shown = results.filter((row) => bomCheckFilter === "all" || (bomCheckFilter === "ok" && row.status === "OK") || (bomCheckFilter === "notOk" && row.status === "NOT OK"));
  const title = $("#bomCheckResultsTitle");
  if (title) title.textContent = lastRun ? `Results — ${shown.length} shown` : "Results";
  const meta = $("#bomCheckResultsMeta");
  if (meta) meta.textContent = lastRun ? `${lastRun.bomFile || ""} · ${lastRun.kind === "recheck" ? "Recheck" : "Check"} ${formatDate(lastRun.at)}` : "";
  table.innerHTML = `<thead><tr><th>Row</th><th>Material</th><th>Component</th><th>Yarn description</th><th>Status</th><th>Comment</th><th>YARN COUNT &amp; PROCESS-1</th><th>FIBRE TYPE</th><th>SPECIAL TREATMENT</th><th>COLOR CODE / COLOR</th></tr></thead><tbody>${
    shown.length
      ? shown.map((row) => `<tr><td>${escapeHtml(row.sheetRow ?? "")}</td><td>${escapeHtml(row.material || "")}</td><td>${escapeHtml(row.component || "")}</td><td>${escapeHtml(row.componentDesc || "")}</td><td>${escapeHtml(row.status || "")}</td><td>${escapeHtml(row.comment || "")}</td><td>${escapeHtml(row.fabricK || "")}</td><td>${escapeHtml(row.fabricFibre || "")}</td><td>${escapeHtml(row.fabricTreatment || "")}</td><td>${escapeHtml(row.fabricColor || "")}</td></tr>`).join("")
      : `<tr><td colspan="10">${lastRun ? "Nothing in this filter." : "Run BOM Check to see results here."}</td></tr>`
  }</tbody>`;
}

function renderBomCheckYarnHistory() {
  const card = $("#bomCheckYarnHistoryCard");
  const table = $("#bomCheckYarnHistoryTable");
  if (!card || !table) return;
  const bomCheck = state.bomCheck || {};
  const history = bomCheck.yarnHistory || [];
  const show = Boolean(bomCheck.canUploadYarnMaster) && history.length > 0;
  card.classList.toggle("hidden", !show);
  if (!show) return;
  const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const meta = $("#bomCheckYarnHistoryMeta");
  if (meta) meta.textContent = `${history.length} upload${history.length === 1 ? "" : "s"}`;
  const rows = [...history].reverse();
  table.innerHTML = `<thead><tr><th>Uploaded</th><th>Uploaded by</th><th>File</th><th>Count</th><th>Components</th></tr></thead><tbody>${
    rows.map((entry) => `<tr><td>${escapeHtml(formatDate(entry.uploadedAt))}</td><td>${escapeHtml(entry.uploadedBy || "")}</td><td>${escapeHtml(entry.file || "")}</td><td>${escapeHtml(Number(entry.rows || 0).toLocaleString())}</td><td>${escapeHtml(Number(entry.components || 0).toLocaleString())}</td></tr>`).join("")
  }</tbody>`;
}

function renderBomCheckHistory() {
  const card = $("#bomCheckHistoryCard");
  const table = $("#bomCheckHistoryTable");
  if (!card || !table) return;
  const history = state.bomCheck?.history || [];
  card.classList.toggle("hidden", history.length === 0);
  if (!history.length) return;
  const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const meta = $("#bomCheckHistoryMeta");
  if (meta) meta.textContent = `${history.length} run${history.length === 1 ? "" : "s"}`;
  const rows = [...history].reverse();
  table.innerHTML = `<thead><tr><th>When</th><th>Kind</th><th>BOM file</th><th>Yarn master</th><th>Checked</th><th>OK</th><th>NOT OK</th><th>Skipped</th><th>Report</th></tr></thead><tbody>${
    rows.map((entry) => `<tr><td>${escapeHtml(formatDate(entry.at))}</td><td>${escapeHtml(entry.kind === "recheck" ? "Recheck" : "Check")}</td><td>${escapeHtml(entry.bomFile || "")}</td><td>${escapeHtml(formatDate(entry.yarnMasterAt))}</td><td>${escapeHtml(Number(entry.totals?.checked || 0))}</td><td>${escapeHtml(Number(entry.totals?.ok || 0))}</td><td>${escapeHtml(Number(entry.totals?.notOk || 0))}</td><td>${escapeHtml(Number(entry.totals?.skipped || 0))}</td><td><button type="button" class="table-action bom-history-open" data-history-id="${escapeHtml(entry.id || "")}">Open</button></td></tr>`).join("")
  }</tbody>`;
  table.querySelectorAll(".bom-history-open").forEach((button) => {
    button.addEventListener("click", async () => {
      const result = await window.erp.openBomCheckHistoryEntry(button.dataset.historyId);
      showNotice(result.message, result.ok ? "success" : "warning");
      if (result.ok && result.state) { state.bomCheck = result.state; renderBomCheckState(); }
    });
  });
}

async function refreshBomCheckState() {
  try {
    if (typeof window.erp.getBomCheckV2State === "function") {
      state.bomCheck = await window.erp.getBomCheckV2State();
      if (state.bomCheck?.canUploadYarnMaster && typeof window.erp.getYarnMasterHistory === "function") {
        try {
          const yarnHistory = await window.erp.getYarnMasterHistory();
          state.bomCheck.yarnHistory = yarnHistory.history || [];
        } catch {
          state.bomCheck.yarnHistory = [];
        }
      }
    } else {
      state.bomCheck = {};
    }
    renderBomCheckState();
  } catch (error) {
    state.bomCheck = {};
    renderBomCheckState();
  }
}

async function refreshCharacteristicsState() {
  try {
    if (typeof window.erp.getCharacteristicsState === "function") {
      state.characteristics = await window.erp.getCharacteristicsState();
    } else {
      state.characteristics = { masterReady: false, canManageMaster: false, canImport: false, ready: false };
    }
    renderCharacteristicsState();
  } catch (error) {
    showNotice(`Characteristics status could not load: ${error.message}`, "warning");
  }
}

function renderCharacteristicsState() {
  const characteristics = state.characteristics || {};
  const serviceReady = characteristics.masterReady !== false;
  if ($("#characteristicsStatus")) {
    $("#characteristicsStatus").textContent = serviceReady ? "Ready" : "Not Available";
    $("#characteristicsStatus").classList.toggle("not-ready", !serviceReady);
  }
  const isFullAdmin = state.access.role === "admin" || state.access.role === "main_admin";
  if ($("#characteristicsAdminMaster")) $("#characteristicsAdminMaster").classList.toggle("hidden", !isFullAdmin);
  if ($("#importCharacteristicsMaterial")) $("#importCharacteristicsMaterial").disabled = !characteristics.canImport;
  if ($("#clearCharacteristicsMaterial")) $("#clearCharacteristicsMaterial").disabled = false;
  if ($("#characteristicsMaterialInfo")) $("#characteristicsMaterialInfo").textContent = characteristics.materialFile ? `${characteristics.materialFile} · Processed ${formatDate(characteristics.generatedAt)}` : "No Material Code file selected.";
  if ($("#characteristicsResults")) $("#characteristicsResults").classList.toggle("hidden", !characteristics.materialFile);
  if ($("#characteristicsImportedRows")) $("#characteristicsImportedRows").textContent = Number(characteristics.importedRows || 0).toLocaleString();
  if ($("#characteristicsMatchedRows")) $("#characteristicsMatchedRows").textContent = Number(characteristics.matchedRows || 0).toLocaleString();
  if ($("#downloadCharacteristicsReady")) $("#downloadCharacteristicsReady").disabled = !characteristics.ready;
  if ($("#characteristicsReadyInfo")) $("#characteristicsReadyInfo").textContent = characteristics.ready ? `${Number(characteristics.importedRows || 0).toLocaleString()} SAP-ready characteristics ready · Excel format` : "Process a Material Code file to prepare the Characteristics Upload Ready file.";
}

// SAP Assistant (1.0.26): searchable reference tables + guides. The sheet
// list comes from erp:get-sap-assistant-state; one sheet page at a time
// comes from erp:get-sap-assistant-sheet (server-side search + paging).
async function refreshSapAssistantState() {
  try {
    // The seed loads lazily on first open (1.0.27) — show a loading state
    // while the fetch is in flight instead of "No SAP Assistant file
    // uploaded yet" flashing first.
    if (!state.sapAssistant?.masterReady) {
      const metaEl = $("#sapAssistantMeta");
      if (metaEl) metaEl.textContent = "Loading SAP Assistant data…";
      const listEl = $("#sapSheetList");
      if (listEl && !listEl.children.length) listEl.innerHTML = `<p class="sap-empty">Loading SAP Assistant data…</p>`;
    }
    if (typeof window.erp.getSapAssistantState === "function") {
      state.sapAssistant = await window.erp.getSapAssistantState();
    } else {
      state.sapAssistant = { ok: false, masterReady: false, canUpload: false, sheets: [] };
    }
    renderSapAssistantState();
    if (state.sapAssistant?.ok !== false) {
      const sheets = state.sapAssistant.sheets || [];
      if (!state.sapAssistantSheet.id || !sheets.some((sheet) => sheet.id === state.sapAssistantSheet.id)) {
        const preferred = sheets.find((sheet) => sheet.kind === "data") || sheets[0];
        state.sapAssistantSheet = { id: preferred?.id || null, query: "", page: 1, data: null };
      }
      if (state.sapAssistantSheet.id) {
        renderSapAssistantSheetList();
        await loadSapAssistantSheet();
      }
    }
  } catch (error) {
    showNotice(`SAP Assistant status could not load: ${error.message}`, "warning");
  }
}

function renderSapAssistantState() {
  const sap = state.sapAssistant || {};
  const metaEl = $("#sapAssistantMeta");
  if (metaEl) {
    metaEl.textContent = sap.masterReady
      ? `${sap.sourceFile || sap.masterFile || "SAP Assistant.xlsx"}${sap.masterUpdatedAt ? ` · ${formatDate(sap.masterUpdatedAt)}` : ""}`
      : "No SAP Assistant file uploaded yet";
  }
  const countsEl = $("#sapAssistantCounts");
  if (countsEl) {
    const sheets = sap.sheets || [];
    const total = sheets.reduce((n, sheet) => n + (sheet.rows || 0), 0);
    countsEl.textContent = sheets.length ? `${sheets.length} sheets` : "";
  }
  const uploadBtn = $("#uploadSapAssistantFile");
  if (uploadBtn) uploadBtn.classList.toggle("hidden", !sap.canUpload);
  const downloadBtn = $("#downloadSapAssistantMaster");
  if (downloadBtn) {
    downloadBtn.classList.toggle("hidden", !sap.canDownload);
    downloadBtn.disabled = !sap.masterReady || !sap.canDownload;
  }
  const last = sap.lastUpload;
  const resultEl = $("#sapUploadResult");
  if (resultEl) {
    if (last) {
      resultEl.classList.remove("hidden");
      resultEl.innerHTML = `<b>Last merge — ${escapeHtmlLocal(last.filename || "")}</b><span>${Number(last.added || 0).toLocaleString()} new · ${Number(last.updated || 0).toLocaleString()} updated · ${Number(last.unchanged || 0).toLocaleString()} unchanged · ${Number(last.skipped || 0).toLocaleString()} skipped${last.at ? ` · ${formatDate(last.at)}` : ""}</span>`;
    } else {
      resultEl.classList.add("hidden");
      resultEl.innerHTML = "";
    }
  }
  renderSapAssistantSheetList();
}

// Local alias kept for the tables below (global escapeHtml: 1.0.63).
const escapeHtmlLocal = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

function renderSapAssistantSheetList() {
  const listEl = $("#sapSheetList");
  if (!listEl) return;
  const sheets = state.sapAssistant?.sheets || [];
  if (!sheets.length) {
    listEl.innerHTML = `<p class="sap-empty">No sheets yet — upload an SAP Assistant file to see its tables here.</p>`;
    return;
  }
  const groups = [["Data tables", sheets.filter((sheet) => sheet.kind === "data")], ["Guides", sheets.filter((sheet) => sheet.kind === "guide")]];
  listEl.replaceChildren(...groups.flatMap(([title, items]) => {
    if (!items.length) return [];
    const heading = document.createElement("h4");
    heading.textContent = title;
    const buttons = items.map((sheet) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "sap-sheet-btn" + (state.sapAssistantSheet.id === sheet.id ? " active" : "");
      btn.dataset.sheetId = sheet.id;
      const name = document.createElement("span");
      name.textContent = sheet.name;
      const count = document.createElement("em");
      count.textContent = Number(sheet.rows || 0).toLocaleString();
      btn.append(name, count);
      btn.addEventListener("click", () => selectSapAssistantSheet(sheet.id));
      return btn;
    });
    return [heading, ...buttons];
  }));
}

async function selectSapAssistantSheet(id) {
  state.sapAssistantSheet = { id, query: "", page: 1, data: null };
  const searchEl = $("#sapSearch");
  if (searchEl) searchEl.value = "";
  renderSapAssistantSheetList();
  await loadSapAssistantSheet();
}

async function loadSapAssistantSheet() {
  const current = state.sapAssistantSheet;
  if (!current?.id) return;
  try {
    const result = await window.erp.getSapAssistantSheet({ id: current.id, query: current.query, page: current.page });
    if (!result?.ok) {
      showNotice(result?.message || "Could not load the sheet.", "warning");
      return;
    }
    state.sapAssistantSheet.data = result;
    renderSapAssistantSheet();
  } catch (error) {
    showNotice(`Could not load the sheet: ${error.message}`, "warning");
  }
}

function renderSapAssistantSheet() {
  const data = state.sapAssistantSheet.data;
  const titleEl = $("#sapSheetTitle");
  const countEl = $("#sapSheetCount");
  const tableEl = $("#sapTable");
  const guideEl = $("#sapGuideView");
  const pagerEl = $("#sapPager");
  if (!data) {
    if (titleEl) titleEl.textContent = "Select a sheet";
    if (countEl) countEl.textContent = "";
    if (tableEl) tableEl.innerHTML = "";
    if (guideEl) guideEl.innerHTML = "";
    if (pagerEl) pagerEl.classList.add("hidden");
    return;
  }
  if (titleEl) titleEl.textContent = data.name;
  if (countEl) countEl.textContent = state.sapAssistantSheet.query ? `Matching "${state.sapAssistantSheet.query}"` : "";
  if (data.kind === "guide") {
    if (guideEl) {
      guideEl.classList.remove("hidden");
      guideEl.replaceChildren(...data.rows.map((row) => {
        const cells = row.map((v) => String(v ?? "").trim()).filter(Boolean);
        const line = document.createElement("p");
        line.className = cells.length ? "sap-guide-line" : "sap-guide-blank";
        line.textContent = cells.join("   ");
        return line;
      }));
    }
    if (tableEl) tableEl.innerHTML = "";
  } else {
    if (guideEl) { guideEl.classList.add("hidden"); guideEl.innerHTML = ""; }
    if (tableEl) {
      const head = `<thead><tr>${(data.columns || []).map((c) => `<th>${escapeHtmlLocal(c)}</th>`).join("")}</tr></thead>`;
      const body = data.rows.length
        ? `<tbody>${data.rows.map((row) => `<tr>${(data.columns || []).map((c) => `<td>${escapeHtmlLocal(row[c] ?? "")}</td>`).join("")}</tr>`).join("")}</tbody>`
        : `<tbody><tr><td colspan="${(data.columns || []).length || 1}">No match.</td></tr></tbody>`;
      tableEl.innerHTML = head + body;
    }
  }
  if (pagerEl) {
    pagerEl.classList.toggle("hidden", !(data.pageCount > 1));
    const info = $("#sapPageInfo");
    if (info) info.textContent = `Page ${data.page} of ${data.pageCount}`;
    const prev = $("#sapPrevPage");
    if (prev) prev.disabled = data.page <= 1;
    const next = $("#sapNextPage");
    if (next) next.disabled = data.page >= data.pageCount;
  }
}

// Knitting Team renderer (web, 1.0.30). Search-first: a big ID/name
// search box is the way in — type an ID or a name, click a result for
// the full detail. No floor-wise tables, no filter drill-down (removed
// 1.0.30 on the user's order). The org tree was removed 1.0.43; the
// supervisor shown in a detail comes ONLY from column J (1.0.44).
// Same layout as the desktop module, but the web NEVER has salary: no
// salary column, no salary field — the seed is built salary-free and
// uploads are stripped on parse (see web-erp.js).

async function refreshManpowerState() {
  try {
    if (typeof window.erp.getManpowerState === "function") {
      state.manpower = await window.erp.getManpowerState({ scope: state.manpowerScope || null });
    } else {
      state.manpower = { ok: false, masterReady: false, canUpload: false, canDownload: false, total: 0 };
    }
    renderManpowerState();
    if (state.manpower?.ok !== false) {
      await loadManpowerPeople();
      // Keep an open person detail current when another user changes
      // the master (e.g. photo) — unless SOP is being typed right now.
      const openId = state.manpowerPerson?.person?.id;
      if (openId != null && document.activeElement?.id !== "manpowerSop") {
        const fresh = await window.erp.getManpowerPerson({ id: openId }).catch(() => null);
        if (fresh?.ok) { state.manpowerPerson = fresh; renderManpowerPerson(); }
      }
    }
  } catch (error) {
    showNotice(`Knitting Team status could not load: ${error.message}`, "warning");
  }
}

function renderManpowerState() {
  const mp = state.manpower || {};
  const uploadBtn = $("#uploadManpowerFile");
  if (uploadBtn) uploadBtn.classList.toggle("hidden", !mp.canUpload);
  $("#uploadManpowerPhotos")?.classList.toggle("hidden", !mp.canEditPhoto);
  $("#uploadManpowerPhotoFolder")?.classList.toggle("hidden", !mp.canEditPhoto);
  wireManpowerPhotoBulk();
  const downloadBtn = $("#downloadManpowerMaster");
  if (downloadBtn) {
    downloadBtn.classList.toggle("hidden", !mp.canDownload);
    downloadBtn.disabled = !mp.masterReady || !mp.canDownload;
  }
  const last = mp.lastUpload;
  const resultEl = $("#manpowerUploadResult");
  if (resultEl) {
    if (last) {
      resultEl.classList.remove("hidden");
      resultEl.innerHTML = `<b>Last Excel replace — ${escapeHtmlLocal(last.filename || "")}</b><span>${Number(last.added || 0).toLocaleString()} new · ${Number(last.updated || 0).toLocaleString()} updated · ${Number(last.unchanged || 0).toLocaleString()} unchanged · ${Number(last.removed || 0).toLocaleString()} removed · ${Number(last.skipped || 0).toLocaleString()} skipped${last.at ? ` · ${formatDate(last.at)}` : ""}</span>`;
    } else {
      resultEl.classList.add("hidden");
      resultEl.innerHTML = "";
    }
  }
  renderManpowerCards(mp.agg);
  renderManpowerDashboard(mp.agg, mp.supervisorIds);
  renderManpowerFloorFilter(mp);
}

// Dashboard scope (1.0.47): the summary cards + the three breakdown
// boxes below them are scope pickers, like Machine Profile's dashboard
// (1.0.45/1.0.46). The scope has five independent parts
// { department, floor, designation, supervisor, shift }; clicking a
// control toggles ONLY its own part (re-clicking the selected card
// clears just its own part, the other parts stay), and the Total card /
// "All floors" / Clear clears everything. The boxes themselves keep
// GLOBAL counts; only the people list below changes. The search text
// combines with the scope (AND) — it is NOT cleared by a scope click.
function applyManpowerScope(want) {
  const current = state.manpowerScope || null;
  const cur = {
    department: current?.department || "",
    floor: current?.floor || "",
    designation: current?.designation || "",
    supervisor: current?.supervisor || "",
    shift: current?.shift || "",
    group: current?.group || "",
  };
  let next;
  if (want.floorTeam) {
    // View Floor (user 2026-12-17): only people under the Floor
    // Incharge (Excel Supervisor chain), exclusive scope.
    next = { floorTeam: want.floorTeam };
  } else if (!want.department && !want.floor && !want.designation && !want.supervisor && !want.shift && !want.group) {
    next = null;
  } else if (want.group && want.floor) {
    // Technical floor card (1.0.116): team + floor together.
    next = { ...cur, group: want.group, floor: want.floor };
  } else if (want.shift || want.designation || want.supervisor || want.group) {
    // Single-part toggles: re-clicking the selected part clears just it.
    const key = want.shift ? "shift" : want.designation ? "designation" : want.supervisor ? "supervisor" : "group";
    next = { ...cur, [key]: cur[key] === want[key] ? "" : want[key] };
    if (!next.department && !next.floor && !next.designation && !next.supervisor && !next.shift && !next.group) next = null;
  } else {
    // Department / floor part: a floor row sets both; a department
    // category sets the department and clears the floor (widening);
    // re-clicking the same department+floor clears both.
    const sameDeptFloor = cur.department === (want.department || "") && cur.floor === (want.floor || "");
    next = { ...cur, department: sameDeptFloor ? "" : (want.department || ""), floor: sameDeptFloor ? "" : (want.floor || "") };
    if (!next.department && !next.floor && !next.designation && !next.supervisor && !next.shift && !next.group) next = null;
  }
  state.manpowerScope = next;
  state.manpowerPeople.page = 1;
  refreshManpowerState();
}

// Team Directory (1.0.113, user design 2026-12-16): Department Head
// first, senior heads, Department Teams cards (Team Head photo from
// column G marking) and Knitting Floor Teams cards. Clicking a person
// photo/box opens their detail; View Team / View Floor scopes the
// people list below. Existing dashboard boxes stay below unchanged.
function mpDirectoryAvatar(person, cls) {
  const photo = mpPersonPhoto(person);
  const inner = photo
    ? `<img src="${photo}" alt="">`
    : escapeHtml(initials(person?.name || "User"));
  return `<button type="button" class="mp-dir-avatar ${cls || ""}" data-mp-person="${escapeHtml(String(person?.id ?? ""))}" title="${escapeHtml(person?.name || "")}" aria-label="${escapeHtml(person?.name || "")}">${inner}</button>`;
}
function renderManpowerDirectory(agg) {
  const dir = agg?.directory;
  if (!dir || (!dir.departmentHead && !dir.teams?.length)) return "";
  const tab = state.manpowerDirectoryTab === "floor" ? "floor" : "department";
  const headCard = (p, role) => p ? `
    <article class="mp-dir-head">
      ${mpDirectoryAvatar(p, "mp-dir-avatar-lg")}
      <button type="button" class="mp-dir-head-name" data-mp-person="${escapeHtml(String(p.id))}">${escapeHtml(p.name)}</button>
      <span class="mp-dir-head-role">${escapeHtml(role || p.designation || "")}</span>
      ${role && p.designation ? `<span class="mp-dir-head-desig">${escapeHtml(p.designation)}</span>` : ""}
    </article>` : "";
  const teamCards = (dir.teams || []).map((t) => `
    <article class="mp-dir-team">
      ${t.head ? mpDirectoryAvatar(t.head) : `<span class="mp-dir-avatar mp-dir-avatar-empty" aria-hidden="true">👥</span>`}
      <h5>${escapeHtml(t.name)}</h5>
      ${t.head ? `<button type="button" class="mp-dir-team-head" data-mp-person="${escapeHtml(String(t.head.id))}">${escapeHtml(t.head.name)}</button><span class="mp-dir-head-desig">${escapeHtml(t.head.designation || "")}</span>` : `<span class="mp-dir-team-head-blank" aria-hidden="true"></span><span class="mp-dir-head-desig" aria-hidden="true"></span>`}
      <span class="mp-dir-team-count">${Number(t.rows).toLocaleString()} ${t.rows === 1 ? "Member" : "Members"}</span>
      <button type="button" class="btn mp-dir-view" data-mp-exclusive="1" data-mp-scope='${escapeHtml(JSON.stringify({ group: t.name }))}'>View Team</button>
    </article>`).join("");
  const floorCards = (dir.floors || []).map((f) => `
    <article class="mp-dir-floor">
      <header>${escapeHtml(f.displayName || f.floor)}</header>
      <div class="mp-dir-floor-body">
        ${f.incharge ? `${mpDirectoryAvatar(f.incharge)}
        <button type="button" class="mp-dir-head-name" data-mp-person="${escapeHtml(String(f.incharge.id))}">${escapeHtml(f.incharge.name)}</button>
        <span class="mp-dir-head-role">Floor Incharge</span>` : `<span class="mp-dir-avatar mp-dir-avatar-empty" aria-hidden="true">👤</span><span class="mp-dir-head-role">Floor Incharge —</span>`}
        <p class="mp-dir-floor-line"><b>Total:</b> ${Number(f.rows || 0).toLocaleString()} People</p>
        <button type="button" class="btn mp-dir-view" data-mp-exclusive="1" data-mp-scope='${escapeHtml(JSON.stringify({ floorTeam: f.floor }))}'>View Floor</button>
      </div>
    </article>`).join("");
  return `
  <section class="mp-directory" aria-label="Team Directory">
    <div class="mp-dir-head-row">
      <div><h3>Team Directory</h3><p>Our Team, Our Strength</p></div>
      <div class="mp-dir-tabs" role="tablist">
        <button type="button" role="tab" aria-selected="${tab === "department"}" class="mp-dir-tab${tab === "department" ? " active" : ""}" data-mp-dir-tab="department">👥 Department Teams</button>
        <button type="button" role="tab" aria-selected="${tab === "floor"}" class="mp-dir-tab${tab === "floor" ? " active" : ""}" data-mp-dir-tab="floor">🏭 Knitting Floor Teams</button>
      </div>
    </div>
    <div class="mp-dir-dept-head">${headCard(dir.departmentHead, "Head of Department")}</div>
    <div class="mp-dir-senior">${(dir.seniorHeads || []).map((p) => headCard(p, p.group || "")).join("")}</div>
    <div class="mp-dir-teams" id="mpDirTeams">${teamCards}</div>
    <h4 class="mp-dir-floors-title" id="mpDirFloors">🏭 Knitting Floor Teams</h4><div class="mp-dir-floors">${floorCards}</div>
  </section>`;
}

function renderManpowerDashboard(agg, supervisorIds) {
  const el = $("#manpowerDashboard");
  if (!el) return;
  const dirEl = $("#manpowerDirectory");
  if (!agg) { el.innerHTML = ""; if (dirEl) dirEl.innerHTML = ""; return; }
  // Landing: directory renders in its own container above the count
  // cards / dashboard boxes / search (user 2026-12-17).
  if (dirEl) dirEl.innerHTML = renderManpowerDirectory(agg);
  const scope = state.manpowerScope || null;
  const deptTitle = (dept) => (dept === "Knitting" ? "Circular Knitting" : dept === "Flat Knitting" ? "Flat Knitting" : dept);
  const deptPickerLabel = (dept) => (dept === "Knitting" ? "Circular knitting" : dept === "Flat Knitting" ? "Flat knitting" : dept);
  // The nested floor under Flat Knitting is the floor value "Flat
  // Knitting" itself — display it as "Flat knit" (like Machine Profile)
  // so the category and the row do not read identically.
  const floorLabel = (dept, floor) => (dept === "Flat Knitting" && floor === "Flat Knitting" ? "Flat knit" : floor);
  const groupList = (title, entries, key) => {
    if (!entries?.length) return "";
    return `<div class="mcp-group"><h4>${escapeHtmlLocal(title)}</h4><ul>${entries.map((e) => `<li><button type="button" class="mcp-group-link" data-mp-scope='${escapeHtmlLocal(JSON.stringify({ [key]: e.key }))}'>${escapeHtmlLocal(String(e.key))}</button><span>${Number(e.rows).toLocaleString()}</span></li>`).join("")}</ul></div>`;
  };
  // Supervisor rows (1.0.48): the WHOLE row is a scope button,
  // exactly like Designation-wise — clicking the NAME scopes the people
  // list to that supervisor's team. The 1.0.47 name-as-detail-link
  // swallowed the click (the section handler checks data-mp-person
  // first), so a real user clicking the name opened the detail instead
  // of scoping. Supervisor detail stays reachable from the people-list
  // rows and from the Supervisor link in a person's detail. Resolved
  // and unresolvable names behave identically here.
  const supervisorList = (entries) => {
    if (!entries?.length) return "";
    return `<div class="mcp-group"><h4>${escapeHtmlLocal("Supervisor-wise")}</h4><ul>${entries.map((e) => `<li><button type="button" class="mcp-group-link" data-mp-scope='${escapeHtmlLocal(JSON.stringify({ supervisor: e.key }))}'>${escapeHtmlLocal(String(e.key))}</button><span>${Number(e.rows).toLocaleString()}</span></li>`).join("")}</ul></div>`;
  };
  // Floor-wise FIRST: two top-level categories — Circular knitting on
  // top, Flat knitting below (user order 2026-12-10) — each with its
  // floors nested underneath. Clicking a category filters to that
  // department; clicking a floor filters to that floor.
  const floorWise = (tree) => {
    if (!tree?.length) return "";
    const rows = tree.map((d) => {
      const deptSelected = !!scope && scope.department === d.department && !scope.floor;
      const cat = `<li><button type="button" class="mcp-group-link mcp-floor-cat${deptSelected ? " selected" : ""}" data-mp-scope='${escapeHtmlLocal(JSON.stringify({ department: d.department }))}'>${escapeHtmlLocal(deptPickerLabel(d.department))}</button><span>${Number(d.rows).toLocaleString()}</span></li>`;
      const floors = (d.floors || []).map((f) => {
        const selected = !!scope && scope.department === d.department && scope.floor === f.key;
        return `<li class="mcp-floor-sub"><button type="button" class="mcp-group-link${selected ? " selected" : ""}" data-mp-scope='${escapeHtmlLocal(JSON.stringify({ department: d.department, floor: f.key }))}'>${escapeHtmlLocal(floorLabel(d.department, f.key))}</button><span>${Number(f.rows).toLocaleString()}</span></li>`;
      }).join("");
      return cat + floors;
    }).join("");
    return `<div class="mcp-group"><h4>${escapeHtmlLocal("Floor-wise")}</h4><ul>${rows}<li><button type="button" class="mcp-group-link mcp-floor-all${!scope ? " selected" : ""}" data-mp-scope='{}'>${escapeHtmlLocal("All floors")}</button><span>${Number(agg.total || 0).toLocaleString()}</span></li></ul></div>`;
  };
  // Scope note names every part of the combined scope, e.g. "Unit-1 ·
  // Supervisor Faisal Reza Shahajahan · 15 people".
  const scopeParts = [];
  if (scope?.floor) scopeParts.push(floorLabel(scope.department, scope.floor));
  else if (scope?.department) scopeParts.push(deptTitle(scope.department));
  if (scope?.designation) scopeParts.push(scope.designation);
  if (scope?.supervisor) scopeParts.push(`Supervisor ${scope.supervisor}`);
  if (scope?.shift) scopeParts.push(scope.shift);
  if (scope?.group) scopeParts.push(`Team ${scope.group}`);
  if (scope?.workLocation) scopeParts.push(scope.workLocation);
  const scopeNote = scope
    ? `<p class="mcp-scope-note">Showing ${escapeHtmlLocal(scopeParts.join(" · "))} · ${Number(agg.scopeTotal || 0).toLocaleString()} ${agg.scopeTotal === 1 ? "person" : "people"} — click the selected row or card again, or "Clear", to show all people.</p>`
    : "";
  el.innerHTML = (dirEl ? "" : renderManpowerDirectory(agg)) + scopeNote +
    `<div class="mcp-groups">` +
    floorWise(agg.byDepartmentFloor) +
    groupList("Group-wise", agg.byGroup, "group") +
    supervisorList(agg.bySupervisor) +
    groupList("Designation-wise", agg.byDesignation, "designation") +
    `</div>`;
}

function renderManpowerCards(agg) {
  const el = $("#manpowerCards");
  if (!el) return;
  if (!agg) { el.innerHTML = ""; return; }
  const scope = state.manpowerScope || null;
  // Summary counts only — no per-Unit cards (the floor breakdown lives
  // in the dashboard boxes below). The cards are scope controls, like
  // Machine Profile's top cards: Total clears, the department cards
  // scope (1.0.50: Circular Knitting / Flat Knitting replaced the
  // Shift / General / B Shift cards on the user's order).
  const card = (label, value, note, filter, selected) => `<article class="mp-card${selected ? " selected" : ""}" tabindex="0" data-mp-scope='${escapeHtmlLocal(JSON.stringify(filter))}'><small>${escapeHtmlLocal(label)}</small><strong>${Number(value).toLocaleString()}</strong><span>${escapeHtmlLocal(note)}</span></article>`;
  el.innerHTML =
    card("Total people", agg.total || 0, "All departments", {}, !scope) +
    card("Circular Knitting", agg.circular || 0, "Department = Knitting", { department: "Knitting" }, !!scope && scope.department === "Knitting" && !scope.floor) +
    card("Flat Knitting", agg.flat || 0, "Department = Flat Knitting", { department: "Flat Knitting" }, !!scope && scope.department === "Flat Knitting" && !scope.floor);
}

// Floor filter: options built from the data itself (agg.byFloor), so a
// new floor value added later appears automatically. The selection is
// the dashboard scope's floor part — it stays in sync with the
// Floor-wise box (picking a floor there sets this select, and picking
// here scopes the dashboard).
function renderManpowerFloorFilter(mp) {
  const sel = $("#manpowerFloor");
  if (!sel) return;
  const floors = (mp.agg?.byFloor || []).map((e) => e.key).filter(Boolean).sort();
  const current = state.manpowerScope?.floor || "";
  sel.innerHTML = `<option value="">All floors</option>` + floors.map((f) => `<option value="${escapeHtmlLocal(f)}">${escapeHtmlLocal(f)}</option>`).join("");
  sel.value = floors.includes(current) ? current : "";
  // 1.0.115 combined filters: department / team / designation / work location.
  const fillMpFilter = (id, entries, allLabel) => {
    const el = $(id); if (!el) return;
    const cur = el.value || "";
    const keys = (entries || []).map((e) => e.key).filter(Boolean);
    el.innerHTML = `<option value="">${allLabel}</option>` + keys.map((k) => `<option value="${escapeHtmlLocal(k)}">${escapeHtmlLocal(k)}</option>`).join("");
    el.value = keys.includes(cur) ? cur : "";
  };
  fillMpFilter("#manpowerFilterDepartment", mp.agg?.byDepartment, "All departments");
  fillMpFilter("#manpowerFilterTeam", mp.agg?.byGroup, "All teams");
  fillMpFilter("#manpowerFilterDesignation", mp.agg?.byDesignation, "All designations");
  fillMpFilter("#manpowerFilterWorkLocation", mp.agg?.byWorkLocation, "All work locations");
  fillMpFilter("#manpowerFilterShift", mp.agg?.byShift, "All shifts");
  if (sel.value !== current && state.manpowerScope) {
    const next = { ...state.manpowerScope, floor: "" };
    state.manpowerScope = (!next.department && !next.designation && !next.supervisor && !next.shift && !next.group) ? null : next;
  }
}

async function loadManpowerPeople() {
  const current = state.manpowerPeople;
  if (!current) return;
  // View Team replace guard (user 2026-12-17): only the latest
  // request may render — clicking SAP then Sample & Development
  // shows Sample only, never a stacked/stale SAP panel below.
  const seq = (current.seq = (current.seq || 0) + 1);
  const scope = state.manpowerScope || null;
  // Empty search and no scope shows the hint, not all 573 people — no fetch call.
  if (!current.query && !scope && !Object.values(state.manpowerFilters || {}).some(Boolean)) {
    current.data = { ok: true, total: 0, page: 1, pageSize: 100, pages: 1, rows: [] };
    renderManpowerPeople();
    return;
  }
  try {
    const result = await window.erp.getManpowerPeople({ query: current.query, ...(scope || {}), ...(state.manpowerFilters || {}), page: current.page, pageSize: 100 });
    if (seq !== current.seq) return; // superseded by a newer View Team/Floor click
    if (!result?.ok) {
      showNotice(result?.message || "Could not load people.", "warning");
      return;
    }
    current.data = result;
    renderManpowerPeople();
  } catch (error) {
    showNotice(`Could not load people: ${error.message}`, "warning");
  }
}

// No-match message for the people table: reflects the search text, the
// floor filter, or both — whichever the user set.
function mpNoMatchText(current) {
  const scope = state.manpowerScope || null;
  const scopeParts = [];
  if (scope?.floor) scopeParts.push(scope.floor);
  else if (scope?.department) scopeParts.push(scope.department === "Knitting" ? "Circular Knitting" : scope.department);
  if (scope?.designation) scopeParts.push(scope.designation);
  if (scope?.supervisor) scopeParts.push(`Supervisor ${scope.supervisor}`);
  if (scope?.shift) scopeParts.push(scope.shift);
  if (scope?.group) scopeParts.push(`Team ${scope.group}`);
  const flt = state.manpowerFilters || {};
  if (flt.department) scopeParts.push(flt.department);
  if (flt.group) scopeParts.push(`Team ${flt.group}`);
  if (flt.designation) scopeParts.push(flt.designation);
  if (flt.workLocation) scopeParts.push(flt.workLocation);
  if (flt.shift) scopeParts.push(`${flt.shift} shift`);
  const scopeLabel = scopeParts.length ? ` (${scopeParts.join(" · ")})` : "";
  if (current.query) return `No one matches "${escapeHtmlLocal(current.query)}"${scopeLabel}. Check the ID or the spelling of the name.`;
  return `No one${scopeLabel}.`;
}

function renderManpowerPeople() {
  const current = state.manpowerPeople;
  const data = current?.data;
  const countEl = $("#manpowerCount");
  const tableEl = $("#manpowerTable");
  const pagerEl = $("#manpowerPager");
  if (!data) {
    if (countEl) countEl.textContent = "";
    if (tableEl) tableEl.innerHTML = "";
    if (pagerEl) pagerEl.classList.add("hidden");
    return;
  }
  if (!current.query && !state.manpowerScope && !Object.values(state.manpowerFilters || {}).some(Boolean)) {
    if (countEl) countEl.textContent = "";
    const panelEl0 = $("#manpowerMgmtPanel"); if (panelEl0) panelEl0.innerHTML = "";
    if (tableEl) {
      tableEl.innerHTML = `<p class="mp-search-hint">Search by name, ID, department, team, designation, floor or work location — or click View Team / View Floor above.</p>`;
    }
    if (pagerEl) pagerEl.classList.add("hidden");
    return;
  }
  const scope = state.manpowerScope || null;
  const scopeParts = [];
  if (scope?.floor) scopeParts.push(scope.floor);
  else if (scope?.department) scopeParts.push(scope.department === "Knitting" ? "Circular Knitting" : scope.department);
  if (scope?.designation) scopeParts.push(scope.designation);
  if (scope?.supervisor) scopeParts.push(`Supervisor ${scope.supervisor}`);
  if (scope?.shift) scopeParts.push(scope.shift);
  if (scope?.group) scopeParts.push(`Team ${scope.group}`);
  const flt2 = state.manpowerFilters || {}; if (flt2.group) scopeParts.push(`Team ${flt2.group}`); if (flt2.designation) scopeParts.push(flt2.designation); if (flt2.workLocation) scopeParts.push(flt2.workLocation); if (flt2.department) scopeParts.push(flt2.department); if (flt2.shift) scopeParts.push(`${flt2.shift} shift`);
  const scopeSuffix = scopeParts.length ? ` · ${scopeParts.join(" · ")}` : "";
  if (countEl) {
    countEl.textContent = current.query
      ? `${Number(data.total || 0).toLocaleString()} ${data.total === 1 ? "person" : "people"} matching "${current.query}"${scopeSuffix}`
      : `${Number(data.total || 0).toLocaleString()} ${data.total === 1 ? "person" : "people"}${scopeSuffix}`;
  }
  // Employee profile cards (1.0.115): View Team / View Floor / search /
  // filters all land here. Photo or name click opens the full profile.
  const mpCard = (row) => {
    const photo = mpPersonPhoto(row);
    const avatar = photo ? `<img src="${photo}" alt="">` : escapeHtmlLocal(initials(row.name || "User"));
    const line = (label, value) => value ? `<p><span>${label}</span><b>${escapeHtmlLocal(String(value))}</b></p>` : "";
    return `<article class="mp-person-card">
      <button type="button" class="mp-dir-avatar mp-person-avatar" data-mp-person="${escapeHtmlLocal(String(row.id))}" aria-label="${escapeHtmlLocal(row.name || "")}">${avatar}</button>
      <button type="button" class="mp-dir-head-name" data-mp-person="${escapeHtmlLocal(String(row.id))}">${escapeHtmlLocal(row.name || "")}</button>
      <span class="mp-person-id">ID ${escapeHtmlLocal(String(row.id))}</span>
      <span class="mp-person-desig">${escapeHtmlLocal(row.designation || "")}</span>
      <div class="mp-person-meta">
        ${line("Department", row.department)}${line("Team", row.group)}${line("Floor", row.floor)}
        ${line("Work Location", row.workLocation)}${line("Shift", row.shift)}${line("Supervisor", row.supervisor)}
      </div>
      <button type="button" class="btn mp-dir-view mp-person-view" data-mp-person="${escapeHtmlLocal(String(row.id))}">View Profile</button>
    </article>`;
  };
  if (tableEl) {
    // Management Profile Cards (1.0.117 preview, user 2026-12-17):
    // View Team shows the team head on top in a large card and the
    // remaining members below. Technical floor view uses that floor's
    // head; View Floor uses the Floor Incharge. No head marked = no
    // guessed head card, members only under the team title.
    const dir = state.manpower?.agg?.directory;
    let mgmtTitle = "", mgmtHead = null, mgmtRole = "", mgmtFloorSplit = null;
    if (dir && scope?.group && !current.query && (data.page || 1) === 1) {
      const team = (dir.teams || []).find((t) => t.name === scope.group);
      if (team) {
        mgmtTitle = scope.floor ? `${team.name} — ${scope.floor === "Unit-1" ? "Floor 1" : scope.floor === "Unit-2" ? "Floor 2" : scope.floor === "Unit-3" ? "Floor 3" : scope.floor}` : team.name;
        const split = scope.floor ? (team.floorSplit || []).find((f) => f.floor === scope.floor) : null;
        mgmtHead = split ? split.head : team.head;
        mgmtRole = team.name; if (!scope.floor && team.floorSplit?.length) mgmtFloorSplit = team.floorSplit;
      }
    } else if (dir && scope?.floorTeam && !scope?.group && !current.query && (data.page || 1) === 1) {
      const fl = (dir.floors || []).find((f) => f.floor === scope.floorTeam);
      if (fl) { mgmtTitle = `Knitting Floor Team — ${fl.displayName || fl.floor}`; mgmtHead = fl.incharge; mgmtRole = "Floor Incharge"; }
    }
    if (mgmtTitle && data.rows.length) {
      const headRow = mgmtHead ? (data.rows.find((r) => String(r.id) === String(mgmtHead.id)) || mgmtHead) : null;
      const members = headRow ? data.rows.filter((r) => String(r.id) !== String(headRow.id)) : data.rows;
      const headPhoto = headRow ? mpPersonPhoto(headRow) : "";
      const headAvatar = headPhoto ? `<img src="${headPhoto}" alt="">` : escapeHtmlLocal(initials(headRow?.name || "User"));
      const headCard = headRow ? `
        <div class="mp-mgmt-head-wrap">
          <article class="mp-mgmt-head">
            <button type="button" class="mp-dir-avatar mp-dir-avatar-lg" data-mp-person="${escapeHtmlLocal(String(headRow.id))}" aria-label="${escapeHtmlLocal(headRow.name || "")}">${headAvatar}</button>
            <button type="button" class="mp-dir-head-name mp-mgmt-head-name" data-mp-person="${escapeHtmlLocal(String(headRow.id))}">${escapeHtmlLocal(headRow.name || "")}</button>
            <span class="mp-dir-head-role">${escapeHtmlLocal(mgmtRole)}</span>
            <span class="mp-dir-head-desig">${escapeHtmlLocal(headRow.designation || "")}</span>
            <span class="mp-person-id">ID ${escapeHtmlLocal(String(headRow.id))}</span>
            <button type="button" class="btn mp-dir-view mp-person-view" data-mp-person="${escapeHtmlLocal(String(headRow.id))}">View Profile</button>
          </article>
        </div>` : "";
      const panelEl = $("#manpowerMgmtPanel");
      const mgmtHtml = `
        <section class="mp-mgmt" aria-label="${escapeHtmlLocal(mgmtTitle)}">
          <h4 class="mp-mgmt-title">${escapeHtmlLocal(mgmtTitle)}</h4>
          ${headCard}
          ${mgmtFloorSplit ? `<div class="mp-dir-floors mp-mgmt-floors">${mgmtFloorSplit.map((f) => `
            <article class="mp-dir-floor mp-tech-floor">
              <div class="mp-mgmt-floor-head">${escapeHtmlLocal(mgmtTitle)} — ${escapeHtmlLocal(f.displayName)}</div>
              <div class="mp-dir-floor-body">
                ${f.head ? `<button type="button" class="mp-dir-avatar" data-mp-person="${escapeHtmlLocal(String(f.head.id))}" aria-label="${escapeHtmlLocal(f.head.name || "")}">${mpPersonPhoto(f.head) ? `<img src="${mpPersonPhoto(f.head)}" alt="">` : escapeHtmlLocal(initials(f.head.name || "User"))}</button>
                <button type="button" class="mp-dir-head-name" data-mp-person="${escapeHtmlLocal(String(f.head.id))}">${escapeHtmlLocal(f.head.name || "")}</button>
                <span class="mp-dir-head-role">${escapeHtmlLocal(f.head.designation || "")}</span>` : `<span class="mp-dir-avatar mp-dir-avatar-empty" aria-hidden="true">👥</span>`}
                <span class="mp-dir-team-count">${Number(f.rows).toLocaleString()} ${f.rows === 1 ? "Member" : "Members"}</span>
                <button type="button" class="btn mp-dir-view" data-mp-exclusive="1" data-mp-scope='${escapeHtmlLocal(JSON.stringify({ group: mgmtTitle, floor: f.floor }))}'>View Floor</button>
              </div>
            </article>`).join("")}</div>`
          : members.length ? `<h5 class="mp-mgmt-members-title">Team Members (${Math.max(0,(data.total||members.length)-(headRow?1:0)).toLocaleString()})</h5><div class="mp-mgmt-members">${members.map(mpCard).join("")}</div>` : ""}
        </section>`;
      if (panelEl) { panelEl.innerHTML = mgmtHtml; tableEl.innerHTML = ""; }
      else tableEl.innerHTML = mgmtHtml;
      if (state.mpScrollMgmt) {
        state.mpScrollMgmt = false;
        requestAnimationFrame(() => (panelEl || tableEl)?.scrollIntoView({ behavior: "auto", block: "start" }));
      }
    } else {
      const panelEl = $("#manpowerMgmtPanel"); if (panelEl) panelEl.innerHTML = "";
      tableEl.innerHTML = data.rows.length
        ? `<div class="mp-person-grid">${data.rows.map(mpCard).join("")}</div>`
        : `<p class="mp-search-hint">${mpNoMatchText(current)}</p>`;
    }
  }
  if (pagerEl) {
    pagerEl.classList.toggle("hidden", !(data.pages > 1));
    const info = $("#manpowerPageInfo");
    if (info) info.textContent = `Page ${data.page} of ${data.pages}`;
    const prev = $("#manpowerPrevPage");
    if (prev) prev.disabled = data.page <= 1;
    const next = $("#manpowerNextPage");
    if (next) next.disabled = data.page >= data.pages;
  }
}

async function selectManpowerPerson(id) {
  try {
    const result = await window.erp.getManpowerPerson({ id });
    if (!result?.ok) {
      showNotice(result?.message || "Could not load the person.", "warning");
      return;
    }
    state.manpowerPerson = result;
    renderManpowerPerson();
    $("#manpowerDetail")?.scrollIntoView({ behavior: "smooth", block: "start" });
  } catch (error) {
    showNotice(`Could not load the person: ${error.message}`, "warning");
  }
}


// Service Length (1.0.102): Joining Date -> today, computed at render
// so it changes by itself every day. Missing/invalid/future date = ""
// (blank, never a wrong value).
function mpServiceLength(joiningDate) {
  const m = String(joiningDate || "").trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return "";
  const jy = Number(m[1]), jm = Number(m[2]), jd = Number(m[3]);
  const join = new Date(jy, jm - 1, jd);
  if (join.getFullYear() !== jy || join.getMonth() !== jm - 1 || join.getDate() !== jd) return "";
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (join > today) return "";
  let years = today.getFullYear() - jy;
  let months = today.getMonth() - (jm - 1);
  let days = today.getDate() - jd;
  if (days < 0) {
    months -= 1;
    days += new Date(today.getFullYear(), today.getMonth(), 0).getDate();
  }
  if (months < 0) { years -= 1; months += 12; }
  const part = (n, unit) => `${n} ${unit}${n === 1 ? "" : "s"}`;
  return `${part(years, "year")} ${part(months, "month")} ${part(days, "day")}`;
}

function mpValidPhoto(value) {
  const text = typeof value === "string" ? value.trim() : "";
  return text.length <= 32000 && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(text) ? text : "";
}

// Bundled person photos (1.0.104, user supplied 2026-12-14): shown
// when the master has no photo for that Employee ID. A photo uploaded
// in Knitting Team (single or bulk) always replaces the bundled one, and
// Knitting Team file upload/merge never erases these.
const MP_BUNDLED_PHOTOS = { "31007196": "data:image/jpeg;base64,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","31004992": "data:image/jpeg;base64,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", "31001625": "data:image/jpeg;base64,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", "31003612": "data:image/jpeg;base64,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", "31006155": "data:image/jpeg;base64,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", "32000880": "data:image/jpeg;base64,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", "31000240": "data:image/jpeg;base64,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", "31000769": "data:image/jpeg;base64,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", "31004270": "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAYEBAUEBAYFBQUGBgYHCQ4JCQgICRINDQoOFRIWFhUSFBQXGiEcFxgfGRQUHScdHyIjJSUlFhwpLCgkKyEkJST/2wBDAQYGBgkICREJCREkGBQYJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCT/wAARCAEAAQADASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwD6oooooAKKMUUAFFFFABRRRQAUUUUAFFFec/Fz4oWfgDQRdrPGL2bckMRPz8ZBbb3/ABx0oA9GqG4vLazUNc3EUIJwDI4XJ/GvkqL9qbV7WzdIlmuriRD++uSPMjbvgAbMcYHHFeT+OPiH4g8ZambnWbppbhzlRkHYB0AHYew/rTsOx9k+J/2gfBXhid7ea6muZQuVECbg3GRz6e9eeXv7Ylmr/wCheFp3TcQDNcgFh64AOK+WpnLhTJIzMwA6nc3sP8aGSQESQL+8I24U5P0//VRYdj6zT9r7QjZLIfD980+cOglRUU/73PH4VqeH/wBqjwrfpnWrO40nrh1bz4+M9wAR07gZr4qM7QybMEL/ABjOFNa9hJHqsmIi8RQA5z3H9KLC0PvDw98a/Avia4htrLWljuJziKK5ieFpPpuFdwCGAIIIPIIr8131HUJLqSSa+kkZGJMjNj5uxzX0H8Gv2j/7FsINF8Vz3d9GGCRXLEFoBjoWJ+YdPvEY55oCx9TUVR0bXNM8Q2Ed/pN9b3ts44khcMB7HHQ+1XqQgoopKAFooooAKKKKACiijNABQKKKACiiigAoo6UUAFFFFABRRRQAUUVU1bVLXRdOuNRvpRFbW6F5HPYCgDjviT8SP+ESt5LLT7YXepvA0oDNtjhXB+Zj07dPp6ivkTxj4lk8e311qN/OplwH8tSAobgEKM/5xTPi98QLnxZ4lvr0sfs8sxMackMgACjj2Ga80+3PFLK8PyqwIAHI569ady9jpZEsNPiaKGQTywo3mOOcH2P41WtoodOtI9S1EsJ7hsxx4ywX19vxqhpTSJaMfmLO4VEHJY9c+w6VZuNE1fUpGk+zyyAIE3EZAwAP5Cpc4x3GoSlsiZpLNLV76JA85ACo3PJzyfwH61BErW8QldyzygEKpwcHkDA9ufxrTt/h1rt5Aq2lrKyrgucdT7+nao5vA2uQje0cju42lQDnHT8Kj6xTvuafVqu/KULmzjvIyyzKJeu1mGD+A71Vs3NkzFnEe0HpVm/0nWNKkK3EChQoyoUMoHYVRnSG4QSkCNjwAGO0+xHUVpGalqjKUJR0aJbK7WZljfCrnPTP5U+7m8lGeNztDbcKCM+n4VXtXeFj92Pjpu/n3q4Al4hjzy7qeOMAZyfpzVdCT174F/GK58D6ux1NZ7qxu4gko3ZbcPukE+nTn+92r7L0vU7XWdOt9RsZVmtrhBJG47g/1r83XvOV+zEMYvmJCg88cY/Cvq79mT4uxeJraXwvqjBdYBkukfoJl4zxjr39+TUjZ791ooooJCiiigAoopKAFooozQAUUnNKKACkpaKACiiigAooooAKKKKACvlj9qP4i3M+tQ+FoJXitLNfPuI4X+aRzkANj2GcZ7819T18A/EvU5NQ8e+Irm6i8iea9mHlhdxVVO0DrycAfjTQ0cpcag+pwMPJQSDghRwB6/WtLwn8NdQ8UTJ9ljP2csB5mOA1W/A3g2XxXrel6VEhSF3MkjscnHUg4/l719d+GvCNhoFv5VvCiseoVcDoBwPwFcWLxDg+SO56ODw0Z/vKmx5Z4U+BUFi0ZuIvMmQfNM33WPsP8+lek6b4E0uwjCfZ0YA5wRnJ9660RYHpTGjzXlzjKWsnc9SNRR0grGXHolnCxKQRqSMEgAcVmah4K0y6LEQhSwPPXB/GulI7YpCtZ8iLVRnlt18LrEzTy+SsjygK6v8ANkDocnv1/OvKPHfwkW0u2mESW1o3AkUYCHsD+oz9K+pHiBPPWq81nFKpSSJHUjBVlBBFKE6lOV4subhVjyzR8TXfgK+gl8pJIZ0U8FCSVHv2HWtOx+F2qXFtJgsrlflKjgj69/wr6uHg/RLcn7NpdpACdxWOMKM+uBxTJNBtAQFhUAdBjgVvLH1dkYRwFDdo+ILzT77w7qTW17C0cw4AIxlT3rpfh9rcfhzxho+pXEjQJa3UcplU4xzzz6YPPtXsvxy+HseoaM2sWkWLu0G4so5K9xXgEcYIUBgYWG5D3z3B+mcV62Fr+2hd7njYvDexnZbPY/S2CZLiGOaNldJFDqynIIIyCDT6434OapDrHwv8N3UDFgLJImyQSGQbSDj3HSuyroOMKKKKAEpaKKAEpaKSgBaKKKACiiigAooooAKKKKACiiigAr8/fiWwfxv4jESNGj38oxKpVtpc5Htk/pX6BV8OfGbQJrT4n6/bGPajXHmxjkjD4bPr3/PNNFR3N79nu1T/AISI3cu5pjEVjz0Ue3+e1fSsKjd714H8FNLEN8rZckqdnPA5P6Yr3qJ+cd68fETUqrZ7dCDjSSJnbFM3Z7Uvls9O+zEDk81k7vYtNIhJBo4p7W5piqQSKizvqXdCMAetRtweKmMZIprQ5FKUWVFoqSEjJqu5q68BNVJ4WSuaSaOiDTMLxXHFPoF4kw/dtGQT6V8dapai2vXAYoiucYHUZ5/nmvsXxJG02iXgTtGWI9QBzXyf4hjja+eULuQlvLBP8/zr1Mte55mZK6R9a/stXRuPhJaISCIbu4jBzzjfnn869crzD9mu0a1+D+jFsZmMsvCgcGQ+nX6/4V6fXqnihRRRQAUUUUAFH4UUUAFFFFABRRRQAUlLmigAozRRQAUUUUAFfLn7SGjx2nxEivjGxW809ZSAcAsjEYP4Yr6jrxX9pzRftOi6LqwjMn2a6Nu6lsLtkU4z/wACUfnSlsXT+JFH4M6bGPDMWqYQPPuRFUfdRXbH48/pXb32tWmjRPNcvjYM4wea5b4OqV8A2DMAPnl4Hb5zT9btLcySvfSSSK7fu1Unfk8AKPWvDbUZty7n0EIucEo9jH1v4+afpJ2tasGGSQTtx6Dnn9Kx4f2ndNaVY2sJXZsD5WAx+dVtf0fwpDCbjVYdMt+S5E2JJWA6njOcY5wpHvXALD4F1C98mwNiZGPAZDH7/wASDtXSppxvysz9i+bl5kfQHh34paX4jcLB5kZ25+cYye4/Cuthu0nQSLgqeQfWvBvD+hafbuIIPMtyjAlQSPxHJBH0r2jR4Wks0w24KB+NcirXlZHXPD8kbyL1zqUVohaTgAZ/CuN8Q/FXTdFgeb7+3jb05I4/z7VZ8Yt5dm3mS7ECnjuTXi+paFbapKzyRzTooP3n2ovuSeB+tKNa8rMPq/u3R2MX7RGmm42TxBVHG9Dnn6VsQ/F7TNTiV7aVJP4iO4GfTrXj8Hh/4Y2cxh1W923J5xDd7gp7jOAP1rvNJ8D+DLuFRoV2kkn+sUM25sfj1FdFRU0tUzmhGrzbr5Hoenala69aM8DbopQQfXkc18v/ABF0k6Tr2oWe0/uJCsY/vA8gj8DX0B4X0u50fVJFkcm3ZDhSOMjuPTivNPiFoo1z4zafpjRFlvLi1iKAdQ2N36A1WESVT3TLG609eh9Q/C/RT4e+Hnh7TW5aGyjLZXadzDcePqa6impGsMaxoNqIAqj0Ap1eseGFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQBT1fUotI06a9m+5Eua8/wDE+qL438KXmnTxRTWd9Fut7mBSWilHKEqfRgM9/auk+JBx4VuRk4PX6YNc3olqLTTUkiTa25iVA+8Acf0rzMTiKkavLF6JHu4LB0p4X2s1q3b8DH+FEEsHgiyiljMcglnBQnoRKwx+lP8AF+h6pfQPFpwQTS5XzCcGMHgkHscd66DQIVgsYEVQu4vKQOxZyx/nWpLHnnHXrXHOKm+ZnRTm6dkeX2HgLTtM8L6rpV9JO93qkJin1DZl4+OFH+wMcDPSuM8EfDiTw34iXWdWvEvILcFooy7kSNs2DO4fKoXHAz0Ar3W706K4OTJKnrsbGazj4atnfcUeZh0MzFgPwrb207WRcYUZPmlucjpmn2jTP9mtPKhblYkBKq/H3Se3sOK7/SYHtrHB+hpbXSIoBvOC/bjgfStERhbbaBjmslSblzBXxCkuVHBeMbd7sCIEncDtHfNYmkWEFvLa3Vzb29ykOAkM+RHGe+7qC2c8mux1q2xOJCOM9femwafFKC6ovzffQ9GrmptwmztUoumrni/iv4Uz6t4pnvLXUCun3c7yGKTewh8xtzhVA2tyMg8dBnpVvxL4Vmh1m2v/AA1bnT1gRElQHa0xUYDgDgNx1755r2BPD1hL/q/Otz/cjchfy6VInhm1iO/DO/8AfY5NdVSvUkrPY5Y0qEHeK1Oc8P3c93Cks8TxuFwysMHNYWl2dvF8cZddv8/ZtLs0mjRF3STStHsVVHsC5z2wOa72bT/IOQBWZDaCLX7uRFXzLmCHL4+7tLj/AArKhVlSu1uKvShWtF7HoeieLrbWLv7G0Jtrhk3pGzhmZfoOlb1eR+DoVt/HombJlkjZWY9Tg4H6GvXK9fBVpVYNz3TPIzXCQw1VRp7NJhRRRmus8wKKKSgBc0UlFAC0CiigAooooAKKKKAEpaKKACiiigDnPH8DXHhm6VRkhT/I159dtJc2djpu4qtxAgODjGRzz+Net6nai80+eDGd6HA9689GjxXcUayqRLagpFIOo9PrXj5hTftFJdUfSZRiYxouEujv96L2nKsUcSL9xEVQPYCtmMeYh7ViWCeVFEpbLBdpPuK0opyvFZU5JOzJqxctUPeAc5/SoXKQoS7YAqR7gDIJrKn33k5QEhR1q5NLYdKDl8WxoQ3L3ChoozsPQ461d2Fox0PqK5LXLrxPbxxW+jJaxoBgzTKXUf8AAQQah0rWtWs7QnXZtPeTcdstmWCke4bofxqlO26Klh29Y2N7UYVZDu+7jvWVYM9tKBcDETHCt6H3rnvFnjxbW1SKweCa6c4RJHwo9yRmqWheKdX1bNnfWsGSBtkgLbcfjXNPV8yOylSly8rPSDbj7wNJv2kKWGTzzUWnzuIAkmCQKdO65z3FU0rXRy2fNysgum4Oa5+aR7fWo7gMQhh8tlDcH5iela9zMT8uOtc/qNuL3Uk3zGOKGIyOF6t83A/Q1jfRs6KaSnFM2vD9s0vjiIpyI49x46A8/wDsv616dXD/AA9txcXV5qJXAKhF5zgdh+Q/Wu4r18vjalzd2eNnNTmrqP8AKkv1Ciiiu48kKKKKAAUUUUAFFFFABRRRQAUUUCgAooooAKKKKACuV1GwuLW4kZLKacMxZTEM5+vpXVUVjWoqorM3oV3Rd1qefxpcwyPFdweRMTvKA52gnjJ9cVZ8zAzVvxkhtLy0vQuUcGGQ+ncf1qgTz9K8jEU/Zzsj2sPV9rDmELsQccVWfVbSwUZcOzZyQe9WLsEWczIMsFJAzjNed3sWu6rfiHSLKCTyHG4zSFUIznHGfpUwfVm7TeiOxe9vNchxbxOsHUMcDn1PtWHrek332VxbmOSX5vkjcbmBHGQfT0qaSw8Y6rGDci1so14FtHIcfmBzWRPomvRzZZLU+XyvzMpb25BrocZNbHVh8JGW81cq3nguK52TSQwW1xKFLRSSYcYHPsKg0y11PwhKC0ElzEx453bvo34U640bxGXadjaornklmYqPyFQxHxTYTLFp32S5MvGyR2CL79D+lZzjLqbTwaguaL1O30zxbZ3KoGPlSMcbWHvitqaU47Zrze307UI54LC+t1juJ2wzQAmPOeSO46969BuSIVxzwMc1y1HbY5Ib6lS4lwGZjgDrVfTz58rs0Uq5wqPsJ39cjPfFRaxeLZW6lhuMny7fr3r0vwxZGw0O1jbHmOgkfHq3NdOFw/tU02cuKxfsGna4zwrYvY6XtkjMbSOXwww2OMZ/KtiijvXswgoRUV0PAq1HUm5vqFFFFWZhRRRQAUUUUAFFFFABRiiigAooooAKKM80UAGKKKKACiiigDI8WaM+u6DdWcL+XcFd0L/3XHI/Pp+NeceEfEK6xZNbyr5V3bfu5Yj1VgOf1r14V4h4006Twl4juPFFhG7QOWS+iUcJjpKAPYYP4HtXBjoppdz0svm032OvEhZSp6dKk0+NbSHHlqhYljisuw1qLULC2vkAMUyhwoPPPStOxMdwu7OM5+Unkc4rzKadz1ZyVg1G7McJfYWAHQV5l4t+LWn+F7kWl7bXCkgvyMceletm3hRf3rDHoa8h+Mvg3RfELxSTTGF4jgFTjefTJ4rrpKV/eeglWcYtU9zL0b4y6V4pnjtorG6V5DtSM8nOM844r0jRYdyK7QCHvjvmvHfhb4dsvCmuyvqzqBLgRO3Crz39DmvfY4YhGGXG3HWssT8Xu7G1OvOVNe0epWuZUidZWQbgcKaoTXYkdmPQcnNUfEPiCKynWFR5hwGXHIx0zXL+MvFsGkeHpnBc3DqpjCDO52+6K5OSUpJBzxUWy/pc8fjfx9b6PbuRFZOJpnUc7VwSD6Z4GfevfAAAAAAPSvG/2ffDMulJealqCj+07yINMw52gkEL+GK9lr3sLGKh7p89jZSdT3gooorpOQKKKKACik6UUALRRRQAUUlLQAUUUUAFFFFABRR1pKAFooooADRRSO6xozuyoigszMcAD1NAFTV9XsdA0u51TU7mO1srWMyzTSHARR/np3rlZ5YdVLXAjPk3SrMqSrztdQQCPx6V4D8ePiyPiLrFp4S0GYnRFu445JlPF5KXCg/7gzx6nn0r6K1G18hIpkH7uNRE+P4QOh+lPMMDJUFJ7728jfA4lRrW6PQ8G8b6XrXw+LvpSO+hySb0UEn7I3dfZSf54rN8PfHFILiSS627ZQmzBzsII3D/AD6173fWUN7bvDNGrowwVYZBr51+I/wBu7Z7i+8MBWhcAmx6EH1Q/wBK8ehUg/dqfeerWhP4qevkb+p/GZpLqWNZcKufLYkEAYGOPx/nXOx+ObfVoJ7a+ZJ0VSVZ+c8cc+ucmvGNRj1TT3eyvra5tmRsfvUIII4xVf8Ate5ijMUcoZRxk85r0Pq8WtDiWMlF2aPT5fF2YhG847sjrz26c9R7dutdJoPxnnttPa0kZjb7DsO75kOOv5ivBzqMj4TdtUDHHQe9XNI0rV9duFt9NtZ5gTgED5VHuegqZYeFryCOLqN2id7rHxLl1nVVkG5IFfIWPtn09OR29a9D8CeGL3W7qDWtZhMccIJtrZ8kgk8O3v6Csv4afBePT5Yr/Vytzcrgqm35IyPT1+te1papZ2/C4A6AdSfQe9eZicRFvkoo9PC4aaXPWfy/zJ9N8VWfgjT77WNSWT7BB5S3DouTErOF347gZycds16bbXEN5bxXNvKk0MyCSORDlXUjIIPcEV5V4j0JbvwJrenXIHmXllNvHXadh2j8MCvK/wBnH47xaDa2/hLxRcbNPLbbK8c8WxP/ACzc9kJ6Ht9On0dDAShh4r7SWp4GKxUateUlsz6topFYMoZSCCMgg8EUtYEBRRRQAUUUUAFFFFABRSUtABRRRQAUUUUAFFFFABRXF+NPjF4L8Bh01bWInu1/5c7X97Nn0IH3f+BEV4F41/a51zUPMt/CunRaTCeBcXGJZj7gfdX9a6aWEq1NUtCJVIxPqfU9W0/RbVrvUr62srdestxIEX8zXyz8bvj5L4v87w74akkg0QErPcjKve+w7iP26nvxxXjt/wCIta8VXLajrupXV/OfuNPIW2j2B4A+lVSDivZwmXRp+/N3Zy1K7eiJbG6+xanZXh6W9zFL+CuD/Svv6KQSLvGGjcZx2INfnw6bkdT3Ffbvwp8RDxN8PtC1Evuka1WKX/ronyN+q08xheKkRTfQ2rmyNsC8ILwf3epj/wAR/KqjxpKmRhgRwa6ADHIrPvdNL7pbTCyHlozwrn+hr5PFYDm9+n9x7eEzDltGp95x+ueDdJ8QRLFqFnFOqncA4yM9K4jU/gF4TuRmLS4Yh3CEjP5GvU45hIxjZTHKv3o34K0kpI4AJrx/ejom0e4nGW6TPILb4E+FrPA/suJx/tktn8zXWab4TstOiWG3to4kXsq4rrDGW5I/Oq7PidYIUM1w/KoP5n0HvUNTm1G7bNU4QV0kiKK2itIwSPYADlj6AVftNPZXW5ulAkH+rjzkR+59W/lVmz0z7M/nTMJbkjGf4U9lH9epqy4xya+jy7LFRaqVNZfl/wAE+czDM3VvTp/D+f8AwDB8W3a2HhnV7uQ4WKymcn6Ia+Frc7Y9p9K+vPj5ro0f4b6lGpxLfbbRB/vH5v8Ax0NXyJjHFfTU4+7c8W57h8Fv2jL3wUIdB8TGW/0MYSKYfNNZj2/vJ7dR29K+q/D3i/w/4st/P0LWLLUUxkiCUFl+q9R+Ir85Kmtb6802dLuxup7a4jOVlhco4+hHNclfBwqPmWjNoVWtD9LKK+KPB/7UHjzw2Ehv7mHXbVeNl6v7zHtIuD+ea9v8IftVeC9eCRazHc6DcNwTMPNhz/vryPxArz54OrHZX9DdVYs9ooqnpesabrlqt3pd/a31u3SW3lEi/mDVyuVq25oBooooAKKKKACis/WvEGkeHLQ3esalaWEA/juJQgP0z1PsK8l8U/tV+D9HLxaNbXmtzLwGVfJiP/Am5P4LWtOhUqfArkymluz2qqOra5pegWxutW1G0sIB/wAtLiVUH6nmvkXxR+1D4510PFp8lrosDcAWqbpMf77Z/QCvK9U1nU9cumutTvrm9nY5MtxIXb8zXfTyyT+N2MZV10PrDxj+1V4S0PfBoVvca5cDIEi/uoAf94jJ/AfjXhHjT9oLx14y8yA6kdLsnyPs1hmMEehf7x/PHtXnQTJ55pdmK9Glg6VPZa+ZjKrKRE292LOxJJySe9IkBllWMdDyx9BUjfKM1atovKTLD535Pt7V1KN2Zt2JQMAAAADgClxmgDpTWYL1rcgQ/KCTX0L+yx4iZtJ1bw/K/wA1tOLmJSeiuMEfmv6188Ektk/gPSvSv2eNTOn/ABGSEthby3eP6kYIrGtBVKcohezPsCB9y808pUMIwARVnrXzMtGdSM3UdMivkDH5Jl+5IOo/xHtXOXV3LpsnlXafR16N/ga434p/GXVLaG603wDZtqM1uxivNTiQSpasOqoozuYd2xtHuenzzpXxJ8YeHr68urfWLt57tw1ybk+b5hHru6fhit3kjxUOeXuvo/8AM6cPmUqD5Vqux9cW0s+rP5VlHnHDyt91Pr7+1b9npkGnRFYwWkf/AFkrfec/4e1fLNr8Tdf8V3Vvd2Him60TXLcYjtZGUWlz/sg4wCf7r5HvXqXw9+PUOr6kvhnxnbJouvhvKWRhshnf+6QfuOew6Hse1TDJXhFz35n37BiMxlifdtZdj1Z02jNULmXHAq9O3BHcVmTKSCa6aS7nDI+dv2l9fNzqOk6LG2UgVrmRR/ePyr+mfzrxF1ycjpXcfF3UzqnxA1STdlYWEC/RR/8AXrjGXuo/D1r1qsVG0V0M6e1yALUqR57UnHapo8Cs0iynLCYnx/C3T2pQpA4q5NEJYyMgdwfSqseHXIIPY4o5baBc0NE8Rax4duhdaRqV3YTj+O3lZCfrjr+New+Ef2rfF+kbIdbt7TW4FwC7jyZsf7yjB/Fa8SCUFDWdSjGfxq5Sm1sfavhP9pPwH4k2RXd3Lol03Gy+XCZ9pBlfzxXp9pe2uoW63Fncw3MD8rJC4dW+hHFfm2Cy9DWtoPi3XfC9wJ9G1a90+QHk28pUN9R0P4iuGpl0XrB2NY131P0Uor5H8KftZeKdKKQ69Z2mtQDgyAeRNj6qNp/75r2/wT+0D4H8aPFbJfNpd9IQBbXwCbj6K/3T+efauGpg6sNWrryNo1Ys+LtV8Sav4kunudY1K6v7hPkEtxKXYL2GTVIKW70Im28kTAw6hh+FWVTFfSRjpY4WyEIKcI8VLsxzShc1fKTci201lNTlaYU4p2C5VlhLoRkj6VXS4vbM4b/SIvRvvD6GtEpk4HJpRAG+9+VZyhfVOxSlYbbXiXUe+MOCDgq4xipAMnJOWpwjAxjApwjxWivbUh+QwrW98P786X450O6Dbdt2ik+zcf1rEI4pFle1kjuIzh4XWRfqDn+lUtwP0DtW3xKR3FeJ/H74p6nBa3PhHwf5hvZEKXt7EeYQf+WaH+8e57fXp39jrtzrujWEOks0b3lsk0t1jiBCo4Hq57eg59KztP8AhtpmnTecqtNPuLb5Ocn1ryKOHpQk3XfojVzk7cp8W6Nf6r4W1ERiS70+7jPVWMbD/GvQB4t07xDCIvFumLdORganZqI7pPdh92QexGfevWfjb4Asr7Q5tYXTkuLqxTzZVjG12hH3ipHQr19CARXjFp4Uh1bSjd+HtSi1DauZLKQiO6i/4Cfvj3X8q9qg6coaP/gGM3rdozvEvhxtDs11OzuotT0mVtsd3CMbW/uSKeUb2P4Gq9jZa18SrNVeKW4fTSqfav4jFjiMk9SMcegNU7K51A6umkW6s637ray256SbjjBHqD37V9WfDf4eWPhrQ7bT4lDiL5pHx/rZO7H/AD0xU1ZxSvU1W1hq/Tcz/hJ401pbOPw/4sgeKSPEVjeStkyKBgRyE/xejd+h56+jatMLWwnlPy+WjE+3FRXPhyyvHUSwI4Bz0rlfiXrF3ong/wAQIyFkitP9Hud3OW+XY3uMjB7/AM/PtTqVE6endFPmS1PkvVrw6lql5esTm4neT82OKrDmjGOPSnAcZFdM3d3COiGNFu5HBFQXFz9lwPKd3bgAdPzq6OBSFVbqM5qXF20Gn3MswXV5/wAfD7E/55p0/GrkVusSBEAAHapTCy8qc+xpy+h4PoaUaajr1BybIwpBpcVJtNLsI5NXYVyHFMZKs7aRk9qLBcqlO9RuxyqD+I1bKVX2brr2RM/ialxHct3A2XkEmOCSh/EVZ21Bfgi38wDmMhvyNWeoB65roS1aIvohhHqKNnFSUdKdhXIiMCmEHFTHmmlfzpWGVHJimjlBIXO1voaubeelV5k3oynuKkt5DLbqx5YfK31FSt7AP9vSlwT0o+lO4H1qgGEEDmmMuQQalbkUnbFID66+CeoDUfh3o8oxuSERNj1X5T/Ku+ZR1rxj9mLU/tHhK+sGOWtLxsf7rAMP1Jr2eZsRZ9a8XEpqqzph8Jyfji9t9N8J6/qN2sbQxWEw2yHCuSpAU455JA/GvlbStP0Xwv4dh1O+tYrvX7yPfZ27cpZxnpLIO7N/Cvpya9v+P+qpFpVnplySNOVhd3aA4NywJEUA+pDM3oFz6V882sd/4g1FgkT3N7eSYWKNclieiqPQdPYCvYwFFOHM/wCrHNVlrYp+Eb5bDx9p2p3AEghuRPOzjICDlmx7DJH0Ffc2leSbOKSB1eJ0Do69GB5BFfE/jCxs/B8UmjwzRXerzDF9LGcpbD/nip7n+8fwr6G/Zo8YP4k8Ef2TcyF7rR3EAJPJhPKflyv/AAEVy4yK5fd9TSF3qz15RgFjXkP7Rl99h8C/ZQ2Gv7uKM+4XLn/0EV7E4IUDFfO37UGqCS/0TS1PEaSXDD6kKP5NXLhNahdTRHg7DJpRkfSnHrRivRsZC4J+7SK3IBBU+9PAxTsgjkU7PoK4361Ugbz7uWXqqfu1/r+tT3kvk27yAfNjA9z2ptlD5Vui98c/WpesrDWxPtpRiloC4PNXYm4hHHSmkeoqTOKZxzmmAwiq0PKzyk/efaPoKmmYIjN2AqBQUsYvVhuP41D3KL0qCSF09RRYy+bZxZ6hcH8OKfuPSq2nNgTRd0kP681s3aSI6Fw0u7im5yetKODVCDk9RUZ60/dSHkcUDGEcVDbHy7iSM9HG4fXvVhgMVWnBTbKAcxnP1HeolpqNFkDDHilPzdabnIz2NO60ALSZFHfig+lAHsH7Mmq/Z/E+raYWwLmBJlHqVJB/9CFfSl222FTXx78GNTGk/E/R2LYS5L2zf8CXI/UCvsC/IEB9hmvLxkf3iZvD4T5N+MuuXnifx/e2is8sNpL9ktoUGeRgHA7kt/SkubmP4X6Y+m2Tq3iq7j23lyvP9nRsP9Sh/wCehH3m7dBU094vhF7vxLcqr+ItTmlm06Fxn7HEzH/SGH94/wAA/GuO0rSdR8TarFY2cUl3fXTnqclieSzE9B1JJr3YRTgo/ZS+/wD4H5nL1Ma30O88QajHZ2cRlnlOeegHdmPYDua9e+AOvWOhfEZPDGmusttNayxy3IH/AB8Trhsj/ZADAVyXinUtP8KabN4Z8OTrczy/Lqeqp/y3PeKI9ox3P8VZ/wAII7u2+Iui3ttGxjt7hTM/ZI2yhz/31XPWi5xdluXF2ab6H2233Sa+Rvj1qn9o/Ea9QNlLSKO3Hscbj+rV9bXLiO1dicYFfDfi/VP7Y8TarqG7IuLuV1P+zuOP0xXl4GO8jaq9kYvGetSLjA4qNfmNSjg4rvMhwGaNvNApQc8mrQildfvruGDqq/vG/pVxMDjFVbICV5bg/wAbYX6CrXSoh37jl2H5HWmk80m7ApjPzVtiHkgUxjmo2YkikJ9ai47FfUZMQlB1Y7R+NSXQ2hU9Biqs7CS8t4+2/J/DmrE5MkhPaoTvcq2xdJwcVUgbytQmTPDqGqY55INUZZPLvoXJ+8Chq6krWZMV0NUNj8aeDmoFYetSKSTgVqmSP4oHAzSZxmjPHWquAh5FNbnI45pxGKaR370MER2rfuih+9Gdv4dqlHaoCTFcqTwsg2n69qnxzgCs12Gx3pxQaQtzyaXrTAm0nUG0jXdN1EcfZbqKYn2DAn9M19xajeIuizXgIKrbtL9QFJr4SuULxMPavriw1xtV+By6mpLyPo7AgckuIypH1zXDio3cX5msHoz5faXU/FWsKxEt5qF9IFVVGSzHgKB6Dp7AV1es39v4E0ubw1o88cur3C7NW1GI5C+ttE390fxMOp4pHlT4a6c1nbsp8U3kW24mU5/s2Jh/q1P/AD1YdT2HFcxoHh+/8UarHpunxiSaTLFmOFjUfedj2UdSa9p2lq/hX4/8A5loQaF4cvfFGqJp9iilsb5JHOI4Yx1dz2UVr6z4lsNGks9D8Muf7Ns7qKa5vSMSX8qsDuPogxwKs+J/EOn6Tpj+FfC0pexJH2/UQMPqEg7D0iHYd+v157Q/DFz4jkuFR1t7S1iM11dycJBGB1J9T2HespLmXM9EUtD7I8c6sNL8D6nqQbAjs3kU++3j9cV8QvngH0r6j+MuuLH8GLRon3f2jHbRKfUEBj+imvlxz81eXhY8sH6m09WIop4PpSJTiPwrqRAoBxUGoSmG0YKfnf5B9TU6gmqk6rdXqxHJSEbjg/xGlNu1l1HHcsQKsMKIOwxTjKg/iFMMarwFH480xgwHBx9Ke2ghzzD0Y/hUTXGM8Y+pprKTyTUbKKhtjSHCQkk7hj2FHnbkBIxxUMjqqkZAok+RPoKm47EVu3m6iTnhEP61JPMSdq1UsGJedh95iFFXREEXLcmopNuNypaM/9k=", "31006391": "data:image/jpeg;base64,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", "31007728": "data:image/jpeg;base64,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", "31007767": "data:image/jpeg;base64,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", "31008686": "data:image/jpeg;base64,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", "33054067": "data:image/jpeg;base64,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", "31008145": "data:image/jpeg;base64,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", "32002078": "data:image/jpeg;base64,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"};
// Bundled Job Descriptions (1.0.105, user Excel 2026-12-14): shown
// when the master has no Job Description for that Employee ID, so
// they appear after update without waiting for a manual Knitting Team
// Upload & Merge. A Job Description from the latest uploaded file
// always replaces the bundled one.
// Bundled Job Descriptions from user Excel 01-Knitting_Team-4606b426.xlsx (2026-12-17):
// 303 employees, 21 distinct texts. A later Excel/admin Job Description in the master wins over these.
const MP_BUNDLED_JD_TEXTS = ["1. Prepare and execute daily, weekly, and monthly production plans for Knitting and Collar sections.\n2. Ensure timely fabric and collar production according to buyer requirements and delivery schedules.\n3. Allocate knitting machines, manpower, and production capacity based on order priorities.\n4. Monitor daily production targets and ensure achievement of planned production.\n5. Coordinate with Merchandising, Marketing, Dyeing, and other related departments to ensure smooth production flow.\n6. Monitor yarn availability, fabric requirements, and collar materials to avoid production delays.\n7. Ensure proper machine utilization and minimize machine downtime and production losses.\n8. Monitor fabric and collar quality and take necessary action to reduce defects and rejection.\n9. Analyze production performance, identify bottlenecks, and implement improvement plans to increase productivity.\n10. Lead and supervise the Knitting and Collar teams to ensure production efficiency, quality, and on-time delivery.", "Prepare the daily production plan and program according to collar and cuff orders and keep production running as per priority.\nAllocate flat knitting machines according to order size, gauge and style to ensure maximum machine utilization.\nBefore starting production, verify the yarn lot, count, color and batch against the order.\nRegularly check collar and cuff size, measurement, GSM and quality to ensure defect-free production.\nSupervise the work of supervisors and operators and ensure proper shift handover.\nMonitor daily production target, efficiency and downtime, and take immediate action in case of any shortfall.\nIn case of machine breakdown or technical problems, coordinate with the maintenance team to restart the machine quickly.\nEnsure correct settings, measurements and approval for new styles and sample development.\nPrepare production reports, follow up deliveries and coordinate regularly with the planning and merchandising teams.\nMaintain safety, 5S and discipline on the floor, and work on training and skill development of subordinates.", "1.\tFabric Material Code Creation & ERP-CTM Support\n2.\tFabric Requirement Verification\n3.\tMaterial Characteristics & SAP Master Data\n4.\tBOM, Routing & Batch Assignment\n5.\tSAP Order & BOM Verification\n6.\tOrder Sheet Checking & Coordination\n7.\tYarn Allocation Support\n8.\tKnitting Order Summary & Production Balance Monitoring\n9.\tCross-Functional Coordination", "1.\tAll MRP order update from SAP booking according to knitting requirement for production.\n2.\tOrder sheet check and problem identification discuss with AGM knitting/Sr.Manager knitting/Merchandiser and others person for update order sheet booking.\n3.\tRevise order sheet changing point inform Executive/Manager/ AGM Knitting Department.\n4.\tTBC Order booking sheet update in computer file according to knitting requirement for production.\n5.\tCutting department reduce fabric qty. adjust with order qty. and information update Knitting Department all floor.    \n6.\tAll excess mail fabric qty. update in computer file and information update to the senior’s person for necessary step.\n7.\tDaily production update in computer files as per knitting program.                  \n8.\tDaily machine wise production report and stoppage time check.   ", "1.\tTo collect order sheet from merchandiser\n2.\tTo analysis order sheet & check with sap\n3.\tTo give feedback to merchandiser if any discrepancy found between order sheet & sap\n4.\tTo make file for every order sheet \n5.\tTo give regular posting in excel file \n6.\tTo check mail & communicate with different departments for production purpose\n7.\tTo follow up SAP related issues of the section.\n8.\tTo follow up quality & production efficiency   ", "1.\tTo Execute & follow up grey knitting of sample fabric.\n2.\t Fabric structure analysis and make the exact design to the m/c.\n3.\t To mailing the risk analysis.\n4.\t To make sample production plan in floor.\n5.\t To design & check fabrics according to the buyers requirement/approval.\n6.\t To do the program with jacquard m/c auto stripe by jacquard software.\n7.\t To monitor sample production, quality and cleanness of the production   floor.\n8.\t To prepare sample production register every day.\n9.\t To control sample man power.\n10.\t To report to the Manager/AGM Sir.", "1.\tTo Execute & follow up grey knitting of sample fabric.\n2.\tFabric structure analysis and make the exact design to the m/c.\n3.\tTo check fabrics design according to the buyer’s requirement/approval.\n4.\tTo monitor sample production, quality and cleanness of the production floor.\n5.\tTo communicate with R&D concern & merchants for different types of problematic fabric solutions.\n6.\tTo analyze YD bulk fabrics order sheet which is given by the Merchandiser\n7.\tTo check daily YD Greige fabrics quality on the production floor.\n8.\tTo check and ensure SOP (stitch length, Finish Dia, gauge, yarn count) wise YD bulk production.\n9.\tTo follow up and prepare first batches program of yarn dyed fabrics.\n10.\tTo check and follow up daily problematic yarn dyed fabrics and take its solution.\n11.\tTo analyze the root cause and take corrective action for the future.", "1. Make new development of Dyed yarn Engineering & feeder Stripe for all Buyer.\n2. Make dyed yarn stripe breakdown & Yarn consumption of development Sample.\n3. To ensure the yarn allocation and yarn Dip follow up for yarn Dyeing.\n4. Take yarn dyeing status from that Department & procced to development knitting program.\n5. New Development Swatch analysis and make Design.\n6. To ensure good quality of fabrics & sending mail of risk analysis factor.\n7. Develop new jacquard fabric.\n8. Provide update all status to concern Central R&D & Merchandiser.\n9. To decision about outside program and communicate with concern person when needed.\n10. To provide sample data to Bulk Knitting program.", "1.\tTo design & Check fabrics (Collar & Cuff) according to the buyer’s requirement.\n2.\tTo make sample according to the buyer’s requirement\n3.\tTo do the program with Jacquard m/c, Auto Striper knitting m/c if required.\n4.\tTo follow up the Asst. Technician/ Fitter/Sr. Fitter and worker’s job.\n5.\tTo report to the Manager/ Sr. Executive on present situation of machine.\n6.\tTo execute production floor according to the direction of departmental head.\n7.\tTo control machine maintenance and m/c adjustment for production.\n8.\tTo report to the Manager/ Sr. Executive on present situation of needle sinker & others Machine parts.\n9.\tTo keep as record file sample and Bulk Fabric production parameter.\n10.\tTo solve critical machine problem.\n11.\tTo do yarn calculation for yarn requisition of buyer’s order sheet. ", "1.\tTo make a production plan in floor-1 following plan given by the department head.\n2.\tTo monitor production quality & cleaning of production floor.\n3.\tTo prepare program register every day for advance programing for all machine. \n4.\tTo follow up shift in charge / supervisor / fitter & workers task.\n5.\tTo report about present situation of production floor to the department head.\n6.\tTo control production floor according to the direction of Department Head.\n7.\tTo post in excel sheet order to order fabrics knitted in fu-1 and ensure assignee in SAP as per order & item.\n8.\tTo Follow up SAP team for on time fabrics delivery & others activities in SAP.\n9.\tTo assignee stock fabrics that are unrestricted/leftover in fabrics store location according to order & fabrication.\n10.\tTo keep all documentation about ISO, QMS, GOTS.RCS, OCS audit.", "01.\tTo make new order computer file as per order sheet booking\n02.\tTo make revise order sheet update in computer file according to the buyer’s requirement.\n03.\tRevise order sheet changing point inform Executive/ AGM/ Manager.\n04.\tCutting department reduce qty adjust in computer files.\n05.\tDaily production entry in computer files as per knitting program.                  \n06.\tTo prepare machine wise production report.                             \n07.\tTo prepare order wise production report.\n08.\tUpdate mail and transfer information to the seniors.     ", "01.\tTo make a production plan in floor following plan given by the department head.\n02.\tTo monitor production quality & cleaning of production floor.\n03.\tTo prepare program register every day for advance programing for all machine. \n04.\tTo follow up shift in charge / supervisor / fitter & workers task.\n05.\tTo report about present situation of production floor to the department head.\n06.\tTo control production floor according to the direction of Department Head.\n07.\tTo post in excel sheet order to order fabrics received from outside factory and assignee in SAP as per order & item.\n08.\tTo Follow up SAP team for on time fabrics delivery & others activities in SAP.\n09.\tTo inform IE about machine running & next program scheduled for FU-1 & FU-3 by mail regularly.\n10.\tTo keep all documentation about ISO & QMS audit.", "1.\tTo ensure yarn in floor following the plan given by Sr .Executive /Executive and to work accordingly.\n2.\tTo distribute yarn count & lot for floor production. \n3.\tTo monitor production quantity against supplied yarn.\n4.\tTo monitor cleanness of the production floor.\n5.\tTo control yarn supply in production floor according to the Buyers requirement.\n6.\tTo prepare yarn status regularly.\n7.\tTo follow up operator/helper for proper utilization of yarn.\n8.\tTo report to the Sr. Executive / Executive on every closed order status.\n9.\tTo check & return balance yarn to yarn store after knitting complete of any bulk order.", "1.\tTo collect grey & dyed yarn for according to order & batch with the instruction of P.O./Executive.\n2.\tTo distribute grey & dyed yarn according to program given by Sr. Executive / Executive.\n3.\tTo monitor all grey & dyed yarn machine & inform Sr. Executive / Executive if any problem create.\n4.\tTo report shift wise floor production of grey & yarn dyed to the Sr. Executive / Executive.\n5.\tTo ensure dyed yarn batch to batch & grey yarn lot to lot production\n6.\tTo ensure dyed yarn batch to batch & grey yarn lot to lot return after production completed.\n7.\tTo take all types of initiative to increase productivity & reduce wastage.", "01.\tTo design & Check fabrics according to the buyer’s requirement.\n02.\tTo recheck sample according to the buyer’s requirement.\n03.\tTo do the program with Fleece machine according to the buyer’s requirement.\n04.\tTo follow up the Sr. Fitter / Fitter and worker’s job.\n05.\tTo report to the AGM/ Sr. Manager/ Executive on present situation of machine.\n06.\tTo execute production floor according to the direction of departmental head.\n07.\tTo control machine maintenance and m/c adjustment for production.\n08.\tTo monitor Fabrics stitch length and quality.\n09.\tTo encored worker for better production and quality. ", "1.\tTo design & Check fabrics according to the buyer’s requirement.\n2.\tTo make sample according to the buyer’s requirement\n3.\tTo do the program with Jacquard m/c, Auto Striper knitting m/c if required.\n4.\tTo follow up the Asst. Technician/ Fitter/Sr. Fitter and worker’s job.\n5.\tTo report to the Manager/ Sr. Executive on present situation of machine.\n6.\tTo execute production floor according to the direction of departmental head.\n7.\tTo control machine maintenance and m/c adjustment for production.\n8.\tTo report to the Manager/ Sr. Executive on present situation of needle sinker & others Machine parts.\n9.\tTo keep as record file sample and Bulk Fabric production parameter.\n10.\tTo solve critical machine problem.", "1.\tTo setup the design cams as per written design given by Executive / Sr. Executive.\n2.\tTo adjust the GSM of the fabrics being advised by Sr. Executive / Executive.\n3.\tTo check needle oil & lubricating oil in the machine. \n4.\tTo do service work of the machine according to the scheduled given by Sr. Executive / Executive.\n5.\tTo look after fabrics quality always moving around the running machine.\n6.\tTo provide an instruction to the workers before starting the machine.\n7.\tTo train up the workers\n8.\tTo maintain loose needle stock in the floor.\n9.\tTo take all sorts of initiative to minimize needle broken.", "1.\tTo design & Check fabrics Stripe length according to the buyer’s requirement.\n2.\tTo recheck sample according to the buyer’s requirement\n3.\tTo do the program with Jacquard m/c, Auto striper knitting m/c.\n4.\tTo follow up the Sr. Fitter / Fitter and worker’s job.\n5.\tTo report to the Sr. Manager/ Sr. Executive on present situation of yarn dyed machine.\n6.\tTo execute production floor according to the direction of departmental head.\n7.\tTo control machine maintenance and m/c adjustment for production.\n8.\tTo receive sample yarn according to Buyers Color.\n9.\tTo monitor Fabrics stitch length.", "01.\tTo follow up the Sub-contract gray fabric.\n2.\tTo distribute manpower in different outside factory for sub-contract issue.\n3.\tTo distribute yarn according to order Count & lot for preparing sub contact order. \n4.\tTo prepare daily Sub-contract production report and inform to the concerned person.\n5.\tTo follow up product quality of Sub-contract fabric as per requirement.\n6.\tTo post production report in according to the production from the outside.\n7.\tTo close Sub-contract order from the outside factory.", "1.\tTo keep workers attendance.\n2.\tTo distribute the workers in different machine.\n3.\tTo ensure yarn according to order & lot.\n4.\tTo prepare production register after every shift.\n5.\tTo report shift wise floor production to the Sr. Executive / Executives.\n6.\tTo monitor product quality.\n7.\tTo take all types of initiative to reduce wastage.\n8.\tTo take all types of initiative to increase productivity", "> প্রথমে ডিউটিতে এসে মেশিন ভালভাবে বুঝে নিতে হবে।\n> মেশিনের প্রত্যেকটা হুইল চেক দিতে হবে।\n> মেশিনের প্রত্যেকটা ফিল্টার চেক দিতে হবে।\n- ওয়েল ঠিক মতো পাস হচ্ছে কিনা অথবা ওয়েল পরিমাণ মত আছে কিনা চেক দিতে হবে।\n> সুতার লট, কাউন্ট, ব্যাচ ঠিক আছে কিনা চেক দিতে হবে।\n> মেশিনের কাপড় ঠিক আছে কিনা চেক দিতে হবে।\n> সুতার কোনের পেছনে গিট দিয়ে মেশিন চালাতে হবে।\n- সুতা ছিঁড়ে গেলে গিট দিতে হবে, প্যাঁচানো যাবে না।\n> ইলেকট্রিক্যাল বা মেকানিক্যাল সমস্যা হলে তাৎক্ষণিক ফিটারম্যানকে জানাতে হবে।\n> হ্যান্ডেল টান দিয়ে দেখতে হবে মেশিন ঠিক আছে কিনা।\n- মেশিন সব সময় পরিষ্কার করে চালাতে হবে।\n> সুতা ছিঁড়ে গেলে ৩০ সেকেন্ডের মধ্যে সুতা গিট দিয়ে মেশিন চালাতে হবে।\n> সর্বক্ষণিক কাপড়ের কোয়ালিটি সম্পর্কে সজাগ দৃষ্টি রাখতে হবে।"];
const MP_BUNDLED_JD_BY_ID = {"31003612":0,"31008686":1,"31001625":2,"31004992":3,"32001571":4,"31007767":5,"32002683":6,"33054067":7,"31000083":8,"31000769":9,"31005843":10,"32002078":11,"31001073":12,"31001851":13,"31007384":14,"31007728":15,"32000876":15,"31000934":16,"31001242":16,"32000902":16,"31000115":16,"31003702":17,"31000240":18,"31001074":19,"32000383":19,"31000246":20,"31001049":20,"31001220":20,"31001359":20,"31001474":20,"31001507":20,"31001932":20,"31002622":20,"31003893":20,"31004661":20,"31004689":20,"31005115":20,"31005299":20,"31005329":20,"31005645":20,"31005657":20,"31005659":20,"31005774":20,"31006083":20,"31006194":20,"31006887":20,"31007128":20,"31007182":20,"31007232":20,"31007252":20,"31007267":20,"31007391":20,"31007839":20,"31008002":20,"31008343":20,"31008365":20,"31008397":20,"31008464":20,"32000051":20,"32000166":20,"32000996":20,"32001149":20,"32001849":20,"32001888":20,"32001889":20,"32002080":20,"32002264":20,"32002387":20,"32002482":20,"32002504":20,"32002515":20,"32002545":20,"32002559":20,"32002695":20,"32002792":20,"31000332":20,"31000359":20,"31000376":20,"31000604":20,"31001296":20,"31001426":20,"31001464":20,"31001467":20,"31001506":20,"31001706":20,"31002133":20,"31002298":20,"31002344":20,"31002567":20,"31003511":20,"31003658":20,"31003786":20,"31003813":20,"31003989":20,"31004048":20,"31004192":20,"31004332":20,"31004612":20,"31004774":20,"31004790":20,"31004817":20,"31004820":20,"31004825":20,"31004949":20,"31004953":20,"31005106":20,"31005181":20,"31005196":20,"31005204":20,"31005437":20,"31005643":20,"31005644":20,"31005750":20,"31005763":20,"31005768":20,"31006114":20,"31006270":20,"31006273":20,"31006277":20,"31006278":20,"31006280":20,"31006283":20,"31006285":20,"31006287":20,"31006292":20,"31006307":20,"31006308":20,"31006362":20,"31006384":20,"31006386":20,"31006412":20,"31006419":20,"31006466":20,"31006540":20,"31006542":20,"31006555":20,"31006570":20,"31006599":20,"31006673":20,"31006674":20,"31006681":20,"31006694":20,"31006695":20,"31006696":20,"31006699":20,"31006713":20,"31006715":20,"31006716":20,"31006724":20,"31006779":20,"31006790":20,"31006796":20,"31006864":20,"31006901":20,"31006912":20,"31006945":20,"31006951":20,"31006954":20,"31006958":20,"31006971":20,"31006976":20,"31006983":20,"31006991":20,"31007014":20,"31007033":20,"31007064":20,"31007111":20,"31007123":20,"31007158":20,"31007159":20,"31007165":20,"31007188":20,"31007199":20,"31007200":20,"31007204":20,"31007206":20,"31007212":20,"31007223":20,"31007225":20,"31007230":20,"31007233":20,"31007234":20,"31007237":20,"31007249":20,"31007251":20,"31007268":20,"31007288":20,"31007290":20,"31007292":20,"31007294":20,"31007304":20,"31007329":20,"31007337":20,"31007347":20,"31007388":20,"31007401":20,"31007403":20,"31007414":20,"31007416":20,"31007417":20,"31007425":20,"31007427":20,"31007428":20,"31007429":20,"31007430":20,"31007444":20,"31007445":20,"31007454":20,"31007457":20,"31007505":20,"31007509":20,"31007510":20,"31007511":20,"31007512":20,"31007535":20,"31007539":20,"31007561":20,"31007783":20,"31007790":20,"31007792":20,"31007842":20,"31007843":20,"31007844":20,"31007845":20,"31007847":20,"31007859":20,"31007893":20,"31008023":20,"31008027":20,"31008107":20,"31008152":20,"31008155":20,"31008158":20,"31008160":20,"31008161":20,"31008162":20,"31008196":20,"31008287":20,"31008292":20,"31008358":20,"31008359":20,"31008360":20,"31008361":20,"31008362":20,"31008366":20,"31008368":20,"31008390":20,"31008399":20,"31008450":20,"31008459":20,"31008460":20,"31008461":20,"31008466":20,"31008483":20,"31008484":20,"31008516":20,"31008517":20,"31008518":20,"31008520":20,"31008611":20,"32000252":20,"32000273":20,"32000321":20,"32000706":20,"32000934":20,"32000940":20,"32001025":20,"32001147":20,"32001148":20,"32001194":20,"32001225":20,"32001246":20,"32001282":20,"32001314":20,"32001339":20,"32001573":20,"32001741":20,"32001742":20,"32001745":20,"32001832":20,"32001886":20,"32001909":20,"32001910":20,"32002086":20,"32002329":20,"32002330":20,"32002333":20,"32002390":20,"32002501":20,"32002508":20,"32002518":20,"32002546":20,"32002573":20,"32002689":20,"32002697":20,"32002776":20,"32002795":20,"32002796":20,"32002797":20,"32002816":20,"32002812":20,"32002798":20,"32002814":20};
const MP_BUNDLED_JOB_DESCRIPTIONS = Object.fromEntries(Object.entries(MP_BUNDLED_JD_BY_ID).map(([id,i])=>[id,MP_BUNDLED_JD_TEXTS[i]]));
// Bundled Work Place (1.0.106, user Excel 2026-12-14): Faisal Reza
// Shahajahan (31003612) — "Knitting & Collar Production Planning"
// (Excel Work Place col K). Shown when the master Work Place is
// blank; the latest uploaded file always wins.
const MP_BUNDLED_WORK_PLACES = { "31003612": "Knitting & Collar Production Planning" };
// Bundled IP Numbers (1.0.110, user Excel 01-Manpower.xlsx col Q
// 2026-12-15): shown when the master IP Number is blank (live master
// not yet Upload & Merged with the new file); latest upload wins.
const MP_BUNDLED_IP_NUMBERS = {"31000083": "31611", "31000240": "31606", "31000769": "31606", "31001070": "31742", "31001073": "31507", "31001625": "31655", "31001851": "31108", "31003612": "31609", "31004992": "31108", "31005843": "31106", "31006155": "31107", "31006360": "32100", "31006361": "31110", "31007767": "31742", "31008145": "31409", "32000880": "31109", "32001571": "31620", "32002078": "32100", "32002683": "31742", "33054067": "31106"};
function mpIpNumber(person) {
  return (person && person.ipNumber) || MP_BUNDLED_IP_NUMBERS[String(person && person.id)] || "";
}
// Bundled Emails (1.0.113, user Excel 01-Knitting_Team.xlsx col P):
// shown when master Email is blank; latest upload wins.
const MP_BUNDLED_EMAILS = {"31006155":"mabud-sflfu@squaregroup.com","32000880":"aliahmed@squaregroup.com","31003612":"faisal-sflfu@squaregroup.com","31001625":"zakaria-sflfu@squaregroup.com","31004992":"skfl-knitting@squaregroup.com","31007767":"abubakar-sflfu@squaregroup.com","33054067":"saiful-sflfu1@squaregroup.com","31005843":"dyedyarn-sflfu@squaregroup.com","32002078":"tanjir-sflfu@squaregroup.com"};
function mpEmail(person) { return (person && person.email) || MP_BUNDLED_EMAILS[String(person && person.id)] || ""; }
function mpWorkPlace(person) {
  return (person && person.workPlace) || MP_BUNDLED_WORK_PLACES[String(person && person.id)] || "";
}
// Bundled M/C Operator Job Description (user text 2026-12-17):
// shown for every M/C Operator (Group / Work Place / Designation
// "M/C Operator" — 371 people in the 01-Knitting_Team Excel) when
// the master has no Job Description for that person. A Job
// Description from the latest uploaded Excel or an admin edit
// always replaces this bundled default. Text kept exactly as
// the user wrote it (user-generated content).
const MP_MC_OPERATOR_JOB_DESCRIPTION = `প্রথমে ডিউটিতে এসে মেশিন ভালভাবে বুঝে নিতে হবে।
মেশিনের প্রত্যেকটা হুইল চেক দিতে হবে।
মেশিনের প্রত্যেকটা ফিল্টার চেক দিতে হবে।
ওয়েল ঠিক মতো পাস হচ্ছে কিনা অথবা ওয়েল পরিমাণ মত আছে কিনা চেক দিতে হবে।
সুতার লট, কাউন্ট, ব্যাচ ঠিক আছে কিনা চেক দিতে হবে।
মেশিনের কাপড় ঠিক আছে কিনা চেক দিতে হবে।
সুতার কোনের পেছনে গিট দিয়ে মেশিন চালাতে হবে।
সুতা ছিঁড়ে গেলে গিট দিতে হবে, প্যাঁচানো যাবে না।
ইলেকট্রিক্যাল বা মেকানিক্যাল সমস্যা হলে তাৎক্ষণিক ফিটারম্যানকে জানাতে হবে।
হ্যান্ডেল টান দিয়ে দেখতে হবে মেশিন ঠিক আছে কিনা।
মেশিন সব সময় পরিষ্কার করে চালাতে হবে।
সুতা ছিঁড়ে গেলে ৩০ সেকেন্ডের মধ্যে সুতা গিট দিয়ে মেশিন চালাতে হবে।
সর্বক্ষণিক কাপড়ের কোয়ালিটি সম্পর্কে সজাগ দৃষ্টি রাখতে হবে।`;
function mpIsMcOperator(person) {
  if (!person) return false;
  const norm = (v) => String(v || "").trim().toLowerCase().replace(/\s+/g, " ");
  return norm(person.group) === "m/c operator" ||
    norm(person.workPlace) === "m/c operator" ||
    norm(person.designation) === "m/c operator";
}
// Bundled Flat Knitting Operator Job Description (user request
// 2026-12-17): like the M/C Operator JD, adapted for collar/cuff
// flat knitting — shown for Flat Knitting M/C Operators (93 people)
// when the master has no Job Description. Uploaded Excel / admin
// edit always wins.
const MP_FLAT_OPERATOR_JOB_DESCRIPTION = `প্রথমে ডিউটিতে এসে মেশিন ভালভাবে বুঝে নিতে হবে।
মেশিনের প্রত্যেকটা নিডল ও সিংকার চেক দিতে হবে।
মেশিনের ক্যারেজ, ক্যাম ও বেল্ট ঠিক আছে কিনা চেক দিতে হবে।
ওয়েল ঠিক মতো পাস হচ্ছে কিনা অথবা ওয়েল পরিমাণ মত আছে কিনা চেক দিতে হবে।
সুতার লট, কাউন্ট, কালার ও ব্যাচ অর্ডার অনুযায়ী ঠিক আছে কিনা চেক দিতে হবে।
কলার/কাফের সাইজ, মেজারমেন্ট ও জিএসএম ঠিক আছে কিনা চেক দিতে হবে।
সুতার কোনের পেছনে গিট দিয়ে মেশিন চালাতে হবে।
সুতা ছিঁড়ে গেলে গিট দিতে হবে, প্যাঁচানো যাবে না।
ইলেকট্রিক্যাল বা মেকানিক্যাল সমস্যা হলে তাৎক্ষণিক ফিটারম্যানকে জানাতে হবে।
হ্যান্ডেল টান দিয়ে দেখতে হবে মেশিন ঠিক আছে কিনা।
মেশিন সব সময় পরিষ্কার করে চালাতে হবে।
সুতা ছিঁড়ে গেলে ৩০ সেকেন্ডের মধ্যে সুতা গিট দিয়ে মেশিন চালাতে হবে।
কলার/কাফে হোল, ড্রপ স্টিচ বা দাগ থাকলে সঙ্গে সঙ্গে সুপারভাইজারকে জানাতে হবে।
সর্বক্ষণিক কলার/কাফের কোয়ালিটি সম্পর্কে সজাগ দৃষ্টি রাখতে হবে।`;
function mpIsFlatOperator(person) {
  if (!person || !mpIsMcOperator(person)) return false;
  const norm = (v) => String(v || "").trim().toLowerCase().replace(/\s+/g, " ");
  const places = [person.floor, person.workLocation, person.department].map(norm).join(" | ");
  return places.includes("flat");
}
// Bundled Job Description (user request 2026-12-17): Sr. Executive-I,
// Collar Flat Knitting — shown when the master has no Job Description
// for that person. A Job Description from the latest uploaded file or
// an admin edit wins over this bundled default.
const MP_COLLAR_FLAT_SR_EXECUTIVE_JOB_DESCRIPTION = `1. Prepare the daily production plan and program according to collar and cuff orders and keep production running as per priority.
2. Allocate flat knitting machines according to order size, gauge and style to ensure maximum machine utilization.
3. Before starting production, verify the yarn lot, count, color and batch against the order.
4. Regularly check collar and cuff size, measurement, GSM and quality to ensure defect-free production.
5. Supervise the work of supervisors and operators and ensure proper shift handover.
6. Monitor daily production target, efficiency and downtime, and take immediate action in case of any shortfall.
7. In case of machine breakdown or technical problems, coordinate with the maintenance team to restart the machine quickly.
8. Ensure correct settings, measurements and approval for new styles and sample development.
9. Prepare production reports, follow up deliveries and coordinate regularly with the planning and merchandising teams.
10. Maintain safety, 5S and discipline on the floor, and work on training and skill development of subordinates.`;
function mpIsCollarFlatSrExecutive(person) {
  if (!person) return false;
  const norm = (v) => String(v || "").trim().toLowerCase().replace(/\s+/g, " ");
  if (norm(person.designation) !== "sr. executive-i") return false;
  const places = [person.floor, person.workLocation, person.workPlace, person.group, person.department].map(norm).join(" | ");
  return places.includes("flat") || places.includes("collar");
}
function mpJobDescription(person) {
  return (person && person.jobDescription) ||
    MP_BUNDLED_JOB_DESCRIPTIONS[String(person && person.id)] ||
    (mpIsFlatOperator(person) ? MP_FLAT_OPERATOR_JOB_DESCRIPTION :
    (mpIsMcOperator(person) ? MP_MC_OPERATOR_JOB_DESCRIPTION :
    (mpIsCollarFlatSrExecutive(person) ? MP_COLLAR_FLAT_SR_EXECUTIVE_JOB_DESCRIPTION : "")));
}

// Photo corrections (1.0.116, user 2026-12-17): Md. Saiful Islam
// (31004992, Order Sheet) bundled photo was wrong and is removed —
// a master copy saved before the removal stamp is suppressed too; a
// photo uploaded after the stamp shows normally. Md. Saiful Islam
// Khokon (33054067) bundled photo added the same day; it wins over a
// master photo older than its stamp, a newer upload wins.
const MP_REMOVED_PHOTOS = {};
const MP_BUNDLED_PHOTO_STAMPS = { "31007196": "2026-12-17T16:05:00+06:00", "31001625": "2026-12-17T15:11:00+06:00", "31004992": "2026-12-17T14:17:00+06:00", "33054067": "2026-12-17T13:20:00+06:00", "31008145": "2026-12-17T15:36:00+06:00", "32002078": "2026-12-17T15:37:00+06:00" };
function mpResolvePhoto(id, photo, photoUpdatedAt) {
  const key = String(id || "");
  const ts = String(photoUpdatedAt || "");
  if (MP_REMOVED_PHOTOS[key] && ts <= MP_REMOVED_PHOTOS[key]) return "";
  const bundled = MP_BUNDLED_PHOTOS[key] || "";
  if (bundled && MP_BUNDLED_PHOTO_STAMPS[key] && ts <= MP_BUNDLED_PHOTO_STAMPS[key]) return bundled;
  return mpValidPhoto(photo) || bundled;
}
function mpPersonPhoto(person) {
  return mpResolvePhoto(person && person.id, person && person.photo, person && person.photoUpdatedAt);
}

// Resize a chosen photo to a small square JPEG data URL (<=256px,
// shrunk further until it fits the master Photo cell). Returns "" on
// any failure so the caller can show an honest message.
function mpPhotoDataUrl(file) {
  return new Promise((resolve) => {
    if (!file || !/^image\/(png|jpeg|webp)$/.test(file.type || "")) { resolve(""); return; }
    if (file.size > 10 * 1024 * 1024) { resolve(""); return; }
    const reader = new FileReader();
    reader.onerror = () => resolve("");
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => resolve("");
      img.onload = () => {
        try {
          const side = Math.min(img.width, img.height);
          const sx = Math.round((img.width - side) / 2);
          const sy = Math.round((img.height - side) / 2);
          for (const size of [256, 192, 160, 128]) {
            const canvas = document.createElement("canvas");
            canvas.width = size; canvas.height = size;
            canvas.getContext("2d").drawImage(img, sx, sy, side, side, 0, 0, size, size);
            for (const quality of [0.82, 0.7, 0.58, 0.46]) {
              const url = canvas.toDataURL("image/jpeg", quality);
              if (url.length <= 30000) { resolve(url); return; }
            }
          }
          resolve("");
        } catch { resolve(""); }
      };
      img.src = String(reader.result || "");
    };
    reader.readAsDataURL(file);
  });
}



// Profile <-> Knitting Team photo sync (1.0.107): one shared photo per
// Employee ID. The Knitting Team master photo is canonical; changing the
// profile photo writes through to Knitting Team, and a Knitting Team photo
// change updates header/profile/Messages. Last change wins by
// photoUpdatedAt timestamp.
function ownEmployeeId() {
  return String(state.access?.employeeId || state.access?.username || "").trim();
}
function mpPhotoDataUrlFromUrl(dataUrl) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onerror = () => resolve("");
    img.onload = () => {
      try {
        const side = Math.min(img.width, img.height);
        const sx = Math.round((img.width - side) / 2);
        const sy = Math.round((img.height - side) / 2);
        for (const size of [256, 192, 160, 128]) {
          const canvas = document.createElement("canvas");
          canvas.width = size; canvas.height = size;
          canvas.getContext("2d").drawImage(img, sx, sy, side, side, 0, 0, size, size);
          for (const quality of [0.82, 0.7, 0.58, 0.46]) {
            const url = canvas.toDataURL("image/jpeg", quality);
            if (url.length <= 30000) { resolve(url); return; }
          }
        }
        resolve("");
      } catch { resolve(""); }
    };
    img.src = String(dataUrl || "");
  });
}
async function fetchProfilePhotos(ids) {
  const wanted = [...new Set((ids || []).map((id) =>
    String(id || "").trim().toLowerCase()).filter(Boolean))];
  if (!wanted.length || typeof window.erp?.getProfilePhotos !== "function") return false;
  try {
    const result = await window.erp.getProfilePhotos({ ids: wanted });
    if (!result?.ok) return false;
    let changed = false;
    for (const [id, entry] of Object.entries(result.photos || {})) {
      const prev = state.profilePhotosById[id];
      if (!prev || prev.photo !== entry.photo || prev.photoUpdatedAt !== entry.photoUpdatedAt) {
        state.profilePhotosById[id] = entry;
        changed = true;
      }
    }
    return changed;
  } catch { return false; }
}
function photoForEmployee(id) {
  const entry = state.profilePhotosById[String(id || "").trim().toLowerCase()];
  return entry ? mpResolvePhoto(id, entry.photo, entry.photoUpdatedAt) : (MP_BUNDLED_PHOTOS[String(id)] || "");
}
async function refreshOwnProfilePhotoFromManpower() {
  const own = ownEmployeeId();
  if (!own || !state.authenticated) return;
  await fetchProfilePhotos([own]);
  const entry = state.profilePhotosById[own.toLowerCase()];
  if (!entry) return;
  const manpowerTs = String(entry.photoUpdatedAt || "");
  const localTs = String(state.profileImageUpdatedAt || "");
  // Knitting Team wins when it is newer (or there is no local timestamp);
  // a newer local profile photo was already written through.
  if (!localTs || manpowerTs >= localTs) {
    const photo = mpResolvePhoto(own, entry.photo, entry.photoUpdatedAt);
    if (state.profileImageDataUrl !== photo) {
      state.profileImageDataUrl = photo;
      if (state.access?.username) state.profileImagesByUser[state.access.username] = photo;
      renderProfileImage();
    }
    if (manpowerTs) state.profileImageUpdatedAt = manpowerTs;
  }
}
async function syncProfilePhotoToManpower(imageDataUrl) {
  const own = ownEmployeeId();
  if (!own || typeof window.erp?.saveManpowerPhoto !== "function") return { ok: false };
  const photo = await mpPhotoDataUrlFromUrl(imageDataUrl);
  if (!photo) return { ok: false, message: "photo resize failed" };
  const result = await window.erp.saveManpowerPhoto({ id: own, photo });
  if (result?.ok) {
    state.profilePhotosById[own.toLowerCase()] = { photo, photoUpdatedAt: new Date().toISOString() };
    state.profileImageUpdatedAt = state.profilePhotosById[own.toLowerCase()].photoUpdatedAt;
    if (state.manpowerPerson?.person
      && String(state.manpowerPerson.person.id) === own) {
      state.manpowerPerson.person.photo = photo;
      renderManpowerPerson();
    }
  }
  return result || { ok: false };
}
function noteManpowerPhotoChanged(id, photo) {
  const key = String(id || "").trim().toLowerCase();
  state.profilePhotosById[key] = { photo: photo || "", photoUpdatedAt: new Date().toISOString() };
  if (key && key === ownEmployeeId().toLowerCase()) {
    state.profileImageDataUrl = photo || "";
    state.profileImageUpdatedAt = state.profilePhotosById[key].photoUpdatedAt;
    if (state.access?.username) state.profileImagesByUser[state.access.username] = photo || "";
    renderProfileImage();
  }
}

// Bulk person photos (1.0.102): select many images, a zip, or a whole
// folder; file name must start with the Employee ID (31001625.jpg).
// Preview matched/unmatched first; Save appears only after selection,
// like master upload. Nothing changes until Save.
let pendingManpowerPhotos = null;

function mpPhotoIdFromFilename(filename) {
  const base = String(filename || "").split(/[\\/]/).pop().replace(/\.[^.]+$/, "").trim();
  const token = base.split(/[\s_-]+/)[0] || "";
  return token;
}

async function mpCollectPhotoFiles(fileList) {
  const files = [...(fileList || [])];
  const images = [];
  for (const file of files) {
    if (/\.zip$/i.test(file.name || "")) {
      if (typeof JSZip === "undefined") continue;
      const zip = await JSZip.loadAsync(file).catch(() => null);
      if (!zip) continue;
      for (const entry of Object.values(zip.files)) {
        if (entry.dir) continue;
        const name = entry.name.split("/").pop();
        if (!name || name.startsWith(".") || entry.name.includes("__MACOSX")) continue;
        if (!/\.(png|jpe?g|webp)$/i.test(name)) continue;
        const blob = await entry.async("blob").catch(() => null);
        if (blob) images.push(new File([blob], name, { type: blob.type || "image/jpeg" }));
      }
    } else if (/\.(png|jpe?g|webp)$/i.test(file.name || "") || /^image\/(png|jpeg|webp)$/.test(file.type || "")) {
      images.push(file);
    }
  }
  return images.slice(0, 2000);
}

async function mpPrepareBulkPhotos(fileList) {
  const panel = $("#manpowerPhotoBulk");
  if (!panel) return;
  panel.classList.remove("hidden");
  panel.innerHTML = `<b>Reading photos…</b>`;
  const images = await mpCollectPhotoFiles(fileList);
  if (!images.length) {
    pendingManpowerPhotos = null;
    panel.innerHTML = `<b>No photos found.</b><span>Select image files (PNG/JPG/WebP), a zip of images, or a photo folder. File name must start with the Employee ID, e.g. 31001625.jpg.</span>`;
    return;
  }
  const items = [];
  for (let i = 0; i < images.length; i += 1) {
    if (i % 20 === 0) panel.innerHTML = `<b>Reading photos… ${i}/${images.length}</b>`;
    const photo = await mpPhotoDataUrl(images[i]);
    items.push({ id: mpPhotoIdFromFilename(images[i].name), filename: images[i].name, photo });
  }
  let preview = null;
  try {
    preview = await window.erp.saveManpowerPhotos({ items, dryRun: true });
  } catch (error) {
    preview = { ok: false, message: error.message };
  }
  if (!preview?.ok) {
    pendingManpowerPhotos = null;
    panel.innerHTML = `<b>Photo preview failed.</b><span>${escapeHtmlLocal(preview?.message || "Please try again.")}</span>`;
    return;
  }
  pendingManpowerPhotos = items;
  const unmatchedList = (preview.unmatched || []).slice(0, 20)
    .map((name) => escapeHtmlLocal(name)).join(", ");
  panel.innerHTML = `
    <b>${Number(preview.matchedCount || 0).toLocaleString()} photo(s) matched · ${Number(preview.unmatchedCount || 0).toLocaleString()} unmatched</b>
    <span>Matched by Employee ID from the file name (e.g. 31001625.jpg). Re-uploading the same ID replaces that person's photo. Nothing changes until you press Save Photos.${preview.duplicates ? ` ${preview.duplicates} duplicate ID(s) in the selection — the last one wins.` : ""}${unmatchedList ? `<br>Unmatched: ${unmatchedList}${preview.unmatchedCount > 20 ? " …" : ""}` : ""}</span>
    <div class="mp-photo-actions">
      <button type="button" class="btn primary" id="manpowerSavePhotos" ${preview.matchedCount ? "" : "disabled"}>Save Photos</button>
      <button type="button" class="btn" id="manpowerCancelPhotos">Cancel</button>
    </div>`;
  $("#manpowerCancelPhotos")?.addEventListener("click", () => {
    pendingManpowerPhotos = null;
    panel.classList.add("hidden");
    panel.innerHTML = "";
  });
  $("#manpowerSavePhotos")?.addEventListener("click", async () => {
    if (!pendingManpowerPhotos) return;
    const button = $("#manpowerSavePhotos");
    if (button) button.disabled = true;
    try {
      const result = await window.erp.saveManpowerPhotos({ items: pendingManpowerPhotos });
      showNotice(result?.message || "Photos saved.", result?.ok ? "success" : "warning");
      if (result?.ok) {
        pendingManpowerPhotos = null;
        panel.classList.add("hidden");
        panel.innerHTML = "";
        await refreshManpowerState();
      } else if (button) {
        button.disabled = false;
      }
    } catch (error) {
      showNotice(`Photo upload failed: ${error.message}`, "warning");
      if (button) button.disabled = false;
    }
  });
}

function wireManpowerPhotoBulk() {
  const photosBtn = $("#uploadManpowerPhotos");
  if (!photosBtn || photosBtn.dataset.wired) return;
  photosBtn.dataset.wired = "1";
  photosBtn.addEventListener("click", () => $("#manpowerPhotosInput")?.click());
  $("#uploadManpowerPhotoFolder")?.addEventListener("click", () => $("#manpowerPhotoFolderInput")?.click());
  for (const selector of ["#manpowerPhotosInput", "#manpowerPhotoFolderInput"]) {
    $(selector)?.addEventListener("change", async (event) => {
      const files = event.target.files;
      const list = files ? [...files] : [];
      event.target.value = "";
      if (list.length) await mpPrepareBulkPhotos(list);
    });
  }
}

// Profile photo zoom (1.0.104): click the photo -> large lightbox;
// click anywhere, the × button, or Esc closes it.
function mpZoomPhoto(photo, name) {
  if (!photo) return;
  document.querySelector(".mp-photo-lightbox")?.remove();
  const box = document.createElement("div");
  box.className = "mp-photo-lightbox";
  box.setAttribute("role", "dialog");
  box.setAttribute("aria-label", "Photo");
  const img = document.createElement("img");
  img.src = photo;
  img.alt = name || "";
  const close = document.createElement("button");
  close.type = "button";
  close.className = "mp-photo-lightbox-close";
  close.textContent = "×";
  close.setAttribute("aria-label", "Close");
  box.append(img, close);
  const dismiss = () => { box.remove(); document.removeEventListener("keydown", onKey); };
  const onKey = (event) => { if (event.key === "Escape") dismiss(); };
  box.addEventListener("click", dismiss);
  document.addEventListener("keydown", onKey);
  document.body.appendChild(box);
  close.focus();
}

function renderManpowerPerson() {
  const detail = state.manpowerPerson;
  const el = $("#manpowerDetail");
  if (!el) return;
  if (!detail) {
    el.innerHTML = `<p class="z-summary-empty">Click a person to see their detail here.</p>`;
    return;
  }
  const p = detail.person;
  const canEditSop = !!state.manpower?.canEditSop;
  const canEditPhoto = !!state.manpower?.canEditPhoto;
  const personPhoto = mpPersonPhoto(p);
  const avatarInner = personPhoto
    ? `<img class="mp-profile-avatar-img" src="${personPhoto}" alt="">`
    : escapeHtmlLocal(initials(p.name || "User"));
  // Clicking the photo zooms it (lightbox) for everyone; editors
  // change it with the Add/Change Photo button below the name.
  // With no photo yet, an editor clicking the initials adds one.
  const avatarHtml = personPhoto
    ? `<button type="button" class="mp-profile-avatar mp-profile-avatar-btn" id="manpowerPhotoZoomBtn" title="Zoom photo" aria-label="Zoom photo">${avatarInner}</button>`
    : canEditPhoto
      ? `<button type="button" class="mp-profile-avatar mp-profile-avatar-btn" id="manpowerPhotoBtn" title="Add photo" aria-label="Add photo">${avatarInner}</button>`
      : `<span class="mp-profile-avatar" aria-hidden="true">${avatarInner}</span>`;
  const photoActionsHtml = canEditPhoto
    ? `<div class="mp-photo-actions"><button type="button" class="btn" id="manpowerChangePhoto">${personPhoto ? "Change Photo" : "Add Photo"}</button>${mpValidPhoto(p.photo) ? `<button type="button" class="btn" id="manpowerRemovePhoto">Remove Photo</button>` : ""}<input type="file" id="manpowerPhotoInput" accept=".png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp" hidden></div>`
    : "";
  const field = (label, value) => `<div class="mp-detail-field"><small>${escapeHtmlLocal(label)}</small><strong>${escapeHtmlLocal(value == null || value === "" ? "—" : String(value))}</strong></div>`;
  const supervisorHtml = detail.supervisor
    ? `<button type="button" class="mp-link" data-mp-person="${escapeHtmlLocal(String(detail.supervisor.id))}">${escapeHtmlLocal(detail.supervisor.name)}</button>`
    : escapeHtmlLocal(p.supervisor || "—");
  el.innerHTML = `
    <div class="mp-profile">
      <button type="button" class="mp-profile-back" id="manpowerBackToSearch">← Back to search</button>
      <div class="mp-profile-head">
        ${avatarHtml}
        <div class="mp-profile-id">
          <h3>${escapeHtmlLocal(p.name || "")}</h3>
          <span class="mp-profile-line mp-profile-designation">${escapeHtmlLocal(p.designation || "—")}</span>
          <span class="mp-profile-line mp-profile-workplace">${escapeHtmlLocal(mpWorkPlace(p) || "—")}</span>
          <span class="mp-profile-line mp-profile-empid">Employee ID ${escapeHtmlLocal(String(p.id))}</span>
          ${photoActionsHtml}
        </div>
      </div>
      <section class="mp-profile-section"><h4>Work</h4>
        <div class="mp-detail-grid">
          ${field("Department", p.department)}
          ${field("Work Location", p.workLocation)}
          ${field("Floor", p.floor)}
          ${field("Work Place / Job", mpWorkPlace(p))}
          ${field("Shift", p.shift)}
        </div>
      </section>
      <section class="mp-profile-section"><h4>Contact &amp; Dates</h4>
        <div class="mp-detail-grid">
          <div class="mp-detail-field"><small>Service Length</small><strong>${escapeHtmlLocal(mpServiceLength(p.joiningDate))}</strong></div>
          ${field("Joining Date", p.joiningDate)}
          ${field("Phone", p.phone)}
          ${field("IP Number", mpIpNumber(p))}
          ${field("Email", mpEmail(p))}
        </div>
      </section>
      <section class="mp-profile-section"><h4>Supervisor</h4>
        <div class="mp-detail-field"><small>Supervisor</small><strong>${supervisorHtml}</strong></div>
      </section>
      <section class="mp-profile-section"><h4>Job Description</h4>
        <div class="mp-detail-field">${mpJobDescription(p) ? `<p class="mp-long-text">${escapeHtmlLocal(mpJobDescription(p))}</p>` : `<p class="z-summary-note">No Job Description yet.</p>`}</div>
      </section>
      <section class="mp-profile-section"><h4>SOP — what this person does and how</h4>
        <div class="mp-detail-field">
          <textarea id="manpowerSop" rows="4" ${canEditSop ? "" : "readonly"} placeholder="No SOP yet. An admin can write the SOP here.">${escapeHtmlLocal(p.sop || "")}</textarea>
          ${canEditSop ? `<button type="button" class="btn primary" id="manpowerSaveSop">Save SOP</button><span class="z-summary-note" id="manpowerSopSaved"></span>` : `<p class="z-summary-note">SOP is editable by Admin only (and kept in this browser session only).</p>`}
        </div>
      </section>
      <section class="mp-profile-section"><h4>Team below ${escapeHtmlLocal(p.name || "")} (${Number(detail.teamCount || 0)})</h4>
        ${detail.team?.length
          ? `<div class="table-scroll z-summary-table-scroll"><table><thead><tr><th>Name</th><th>Designation</th><th>Floor</th></tr></thead><tbody>${detail.team.map((t) => `<tr class="z-summary-row" tabindex="0" data-mp-person="${escapeHtmlLocal(String(t.id))}"><td>${escapeHtmlLocal(t.name || "")}</td><td>${escapeHtmlLocal(t.designation || "")}</td><td>${escapeHtmlLocal(t.floor || "")}</td></tr>`).join("")}</tbody></table></div>`
          : `<strong>—</strong>`}
      </section>
    </div>`;
  $("#manpowerBackToSearch")?.addEventListener("click", () => {
    const q = $("#manpowerSearch");
    q?.scrollIntoView({ behavior: "smooth", block: "start" });
    q?.focus();
  });
  const photoInput = $("#manpowerPhotoInput");
  const openPhotoPicker = () => photoInput?.click();
  $("#manpowerPhotoBtn")?.addEventListener("click", openPhotoPicker);
  $("#manpowerPhotoZoomBtn")?.addEventListener("click", () => mpZoomPhoto(personPhoto, p.name));
  $("#manpowerChangePhoto")?.addEventListener("click", openPhotoPicker);
  photoInput?.addEventListener("change", async () => {
    const file = photoInput.files && photoInput.files[0];
    photoInput.value = "";
    if (!file) return;
    const photo = await mpPhotoDataUrl(file);
    if (!photo) {
      showNotice("That photo could not be used. Please choose a PNG, JPG or WebP image up to 10 MB.", "warning");
      return;
    }
    try {
      const result = await window.erp.saveManpowerPhoto({ id: p.id, photo });
      if (result?.ok) {
        state.manpowerPerson.person.photo = photo;
        noteManpowerPhotoChanged(p.id, photo);
        renderManpowerPerson();
        showNotice(result.message || "Photo saved.");
      } else {
        showNotice(result?.message || "Could not save the photo.", "warning");
      }
    } catch (error) {
      showNotice(`Could not save the photo: ${error.message}`, "warning");
    }
  });
  $("#manpowerRemovePhoto")?.addEventListener("click", async () => {
    try {
      const result = await window.erp.saveManpowerPhoto({ id: p.id, photo: "" });
      if (result?.ok) {
        state.manpowerPerson.person.photo = "";
        noteManpowerPhotoChanged(p.id, "");
        renderManpowerPerson();
        showNotice(result.message || "Photo removed.");
      } else {
        showNotice(result?.message || "Could not remove the photo.", "warning");
      }
    } catch (error) {
      showNotice(`Could not remove the photo: ${error.message}`, "warning");
    }
  });
  $("#manpowerSaveSop")?.addEventListener("click", async () => {
    const sop = $("#manpowerSop")?.value || "";
    try {
      const result = await window.erp.saveManpowerSop({ id: p.id, sop });
      const savedEl = $("#manpowerSopSaved");
      if (result?.ok) {
        if (savedEl) savedEl.textContent = "Saved.";
        state.manpowerPerson.person.sop = sop;
      } else {
        showNotice(result?.message || "Could not save the SOP.", "warning");
      }
    } catch (error) {
      showNotice(`Could not save the SOP: ${error.message}`, "warning");
    }
  });
}

async function refreshRoutingState() {
  try {
    state.routing = await window.erp.getRoutingState();
    renderRoutingState();
  } catch (error) {
    showNotice(`ROUTING status could not load: ${error.message}`, "warning");
  }
}

function updateExportLabels(tableType) {
  const count = state.selectedRows[tableType].size;
  const section = `#${tableType}`;
  const hasFilter = tableType === "materials"
    ? Boolean(
        $("#materialSearch").value.trim() ||
        state.materialValueSelections.size ||
        state.excelFilters.materials.size
      )
    : tableType === "summary" ? Boolean(
        $$("[data-summary-column]").some((input) => input.value.trim()) ||
        state.summaryCategorySelected.size !== SUMMARY_CATEGORIES.length ||
        state.summaryValueSelections.size ||
        state.excelFilters.summary.size
      ) : Boolean($("#finishTypeSearch").value.trim() || state.excelFilters.finishType.size);
  const resultCount = tableType === "materials"
    ? state.filteredMaterials.length
    : tableType === "summary"
      ? state.filteredSummary.length
      : state.filteredFinishType.length;
  $$(`${section} .export`).forEach((button) => {
    const base = button.dataset.format === "csv" ? "CSV" : "Excel ↓";
    const exportCount = tableType === "materials" && hasFilter ? resultCount : count;
    const exportLabel = tableType === "materials" && hasFilter
      ? `${base} (${exportCount.toLocaleString()} matching)`
      : exportCount ? `${base} (${exportCount} selected)` : base;
    button.textContent = exportLabel;
    button.disabled = tableType === "finishType"
      ? resultCount === 0
      : count === 0 && (!hasFilter || resultCount === 0);
  });
}

function renderFinishType() {
  const query = $("#finishTypeSearch").value;
  state.filteredFinishType = applyExcelFilters(
    filterRows(state.snapshot.finishType || [], query),
    "finishType",
  );
  $("#finishTypeMatches").textContent = "";
  renderTable($("#finishTypeTable"), state.filteredFinishType, "finishType");
  updateExportLabels("finishType");
}

function renderMaterials() {
  const query = $("#materialSearch").value;
  const searchedRows = filterRows(state.snapshot.materials || [], query).filter((row) =>
    [...state.materialValueSelections.entries()].every(([column, selected]) =>
      selected.has(excelValue(row, column))),
  );
  state.filteredMaterials = applyExcelFilters(searchedRows, "materials");
  $("#materialMatches").textContent = "";
  renderTable($("#materialTable"), state.filteredMaterials, "materials");
  const hasFilter = Boolean(query.trim() || state.materialValueSelections.size || state.excelFilters.materials.size);
  $$("#materials .export").forEach((button) => {
    button.disabled = !hasFilter || !state.filteredMaterials.length;
  });
  updateMaterialValueFilterButtons();
  renderActiveMaterialFilters();
  updateExportLabels("materials");
}

function materialRowsForFilterOptions(excludedColumn = "") {
  let rows = filterRows(state.snapshot.materials || [], $("#materialSearch").value).filter((row) =>
    [...state.materialValueSelections.entries()].every(([column, selected]) =>
      column === excludedColumn || selected.has(excelValue(row, column))),
  );
  if (state.excelFilters.materials?.size) {
    rows = rows.filter((row) => [...state.excelFilters.materials.entries()].every(([column, excluded]) =>
      column === excludedColumn || !excluded.has(excelValue(row, column))));
  }
  return rows;
}

function pruneDependentMaterialSelections(protectedColumn) {
  for (const [column, selected] of [...state.materialValueSelections.entries()]) {
    if (column === protectedColumn) continue;
    const available = new Set(materialRowsForFilterOptions(column).map((row) => excelValue(row, column)));
    for (const value of [...selected]) {
      if (!available.has(value)) selected.delete(value);
    }
    if (!selected.size) state.materialValueSelections.delete(column);
  }
}

function finishTypeRowsForFilterOptions(excludedColumn = "") {
  let rows = filterRows(state.snapshot.finishType || [], $("#finishTypeSearch").value);
  if (state.excelFilters.finishType?.size) {
    rows = rows.filter((row) => [...state.excelFilters.finishType.entries()].every(([column, excluded]) =>
      column === excludedColumn || !excluded.has(excelValue(row, column))));
  }
  return rows;
}

function updateMaterialValueFilterButtons() {
  $$("#materials .material-value-filter-button").forEach((button) => {
    const selected = state.materialValueSelections.get(button.dataset.column);
    button.classList.toggle("active", Boolean(selected?.size));
    button.textContent = selected?.size ? `${selected.size.toLocaleString()} selected` : "Search and select...";
  });
}

function renderActiveMaterialFilters() {
  const chips = [];
  for (const [column, selected] of state.materialValueSelections.entries()) {
    selected.forEach((value) => chips.push({ column, value }));
  }
  const panel = $("#materialActiveFilters");
  const container = $("#materialActiveFilterChips");
  panel.classList.toggle("hidden", chips.length === 0);
  container.replaceChildren(...chips.map(({ column, value }) => {
    const chip = document.createElement("span");
    chip.append(document.createTextNode(value));
    const remove = document.createElement("button");
    remove.type = "button";
    remove.textContent = "×";
    remove.title = `Remove ${value} from ${column}`;
    remove.dataset.materialFilterColumn = column;
    remove.dataset.materialFilterValue = value;
    chip.append(remove);
    return chip;
  }));
}


// ---- Circular Knitting Dashboard (preview, user 2026-12-18) ----
// Clicking Circular Knitting opens this dashboard instead of the old
// duplicate search page (that search stays available via the
// "Search Orders" shortcut below). Balance figures reuse
// aggregateZSummary() so they match Dia Wise Summary exactly
// (negative over-knit rows count as 0 in totals, 1.0.109 rule).
function renderCircularDashboard() {
  const el = $("#circularDashboard");
  if (!el) return;
  const wrap = $("#summarySearchWrap");
  if (wrap) wrap.classList.toggle("hidden", !state.circularSearchOpen);
  const zRows = state.snapshot.zSummary || [];
  const summaryRows = state.snapshot.summary || [];
  const agg = aggregateZSummary(zRows);
  const meta = state.snapshot.zSummaryMeta || null;
  const fallbackKg = summaryRows.reduce((s, r) => s + Math.max(0, Number(r["Balance Qty."]) || 0), 0);
  const hasBalance = zRows.length > 0 || summaryRows.length > 0;
  const balanceKg = zRows.length ? agg.totalKg : fallbackKg;
  const mrp = agg.byBooking.find((g) => g.key === "MRP");
  const tbc = agg.byBooking.find((g) => g.key === "TBC");
  const diaMax = Math.max(1, ...agg.byDia.map((g) => g.kg));
  const mp = state.machineProfile || null;
  const mAgg = mp && mp.agg ? mp.agg : null;
  if (!mAgg && !state.circularMachineRequested
      && window.erp && typeof window.erp.getMachineProfileState === "function") {
    state.circularMachineRequested = true;
    refreshMachineProfileState().then(() => {
      if (state.view === "summary") renderCircularDashboard();
    }).catch(() => {});
  }
  // Subcontract Yarn Balance card: total from the Subcontract Status
  // summary (same summarize() as the module). Access-gated fetch;
  // the bundled seed is used only when the fetch is allowed but empty,
  // exactly like the module itself — never for a denied user.
  if (!state.circularSubcontract && !state.circularSubcontractRequested
      && window.erp && typeof window.erp.getSubcontractStatusState === "function") {
    state.circularSubcontractRequested = true;
    window.erp.getSubcontractStatusState().then((res) => {
      if (res && res.ok) {
        const rows = (res.payload && Array.isArray(res.payload.rows) && res.payload.rows.length)
          ? res.payload.rows : ((window.__SUBCONTRACT_SEED__ || {}).rows || []);
        const meta = (res.payload && res.payload.meta && res.payload.meta.sheetName)
          ? res.payload.meta : ((window.__SUBCONTRACT_SEED__ || {}).meta || {});
        const sum = window.__scs ? window.__scs.summarize(rows) : null;
        state.circularSubcontract = sum
          ? { total: sum.grand, factories: sum.factories.length, date: meta.sheetName || "" }
          : { total: null };
      } else state.circularSubcontract = { total: null };
      if (state.view === "summary") renderCircularDashboard();
    }).catch(() => { state.circularSubcontract = { total: null }; });
  }
  const scs = state.circularSubcontract || null;
  const circularFloors = mAgg && Array.isArray(mAgg.byDepartmentFloor)
    ? ((mAgg.byDepartmentFloor.find((d) => d.department === "Knitting") || {}).floors || [])
    : [];
  const esc = escapeHtmlLocal;
  const diaRows = zRows.length
    ? agg.byDia.map((g) => `<div class="ckd-dia-row"><span>${esc(g.key)}</span><div class="ckd-bar"><i style="width:${Math.max(2, Math.round((g.kg / diaMax) * 100))}%"></i></div><b>${esc(formatTons2(g.kg))}</b></div>`).join("")
    : `<p class="ckd-empty">Upload the latest Z Summary file in Dia Wise Summary to see MRP / TBC and DIA balances here.</p>`;
  const machineBody = mAgg
    ? `<div class="ckd-machine-grid">
        <article><small>Circular Machines</small><strong>${Number(mAgg.circular || 0).toLocaleString()}</strong></article>
        <article><small>Active</small><strong class="ckd-good">${Number(mAgg.circularActive ?? mAgg.active ?? 0).toLocaleString()}</strong></article>
        <article><small>Inactive</small><strong class="ckd-bad">${Number(mAgg.circularInactive ?? mAgg.inactive ?? 0).toLocaleString()}</strong></article>
        <article><small>Needs Attention</small><strong class="ckd-warn">${Number(mAgg.circularAttention ?? mAgg.attention ?? 0).toLocaleString()}</strong></article>
      </div>
      ${circularFloors.length ? `<div class="ckd-floors">${circularFloors.map((f) => `<span>${esc(f.label || f.key)} <b>${Number(f.rows ?? f.count ?? f.total ?? 0).toLocaleString()}</b></span>`).join("")}</div>` : ""}`
    : `<p class="ckd-empty">Machine status is loading…</p>`;
  const shortcuts = [
    ["diaWiseSummary", "Dia Wise Summary", "MRP / TBC, buyer and DIA balances"],
    ["subcontractStatus", "Subcontract Status", "Outside knitting yarn balance"],
    ["manpower", "Knitting Team", "Team directory and floor teams"],
    ["machineProfile", "Machine Profile", "Machines, status and remarks"],
    ["knittingSop", "Knitting SOP", "Standard Operating Procedures"],
    ["productionCalculation", "Production Calculation", "Machine-wise production plan"],
    ["ydStripeCalculator", "YD Stripe Calculator", "Yarn-dyed stripe composition"],
    ["fleeceCalculation", "Fabric Yarn Calculation", "Yarn composition by fabric"],
  ];
  el.innerHTML = `
    <div class="ckd-hero">
      <div class="ckd-balance">
        <small>Knitting Balance Quantity</small>
        <strong>${hasBalance ? esc(formatTons2(balanceKg)) : "No data yet"}</strong>
      </div>
      <div class="ckd-booking">
        <article><small>MRP Balance</small><strong>${zRows.length ? esc(formatTons2(mrp ? mrp.kg : 0)) : "—"}</strong></article>
        <article><small>TBC Balance</small><strong>${zRows.length ? esc(formatTons2(tbc ? tbc.kg : 0)) : "—"}</strong></article>
        <button type="button" class="ckd-subcontract" data-go="subcontractStatus">
          <small>Subcontract Status · Total Subcontract Yarn Balance</small>
          <strong>${scs && scs.total != null ? Math.round(scs.total).toLocaleString("en-US") : "…"}</strong>
          <span>${scs && scs.total != null ? `Outside knitting${scs.factories ? ` · ${scs.factories} factories` : ""}${scs.date ? ` · ${esc(scs.date)}` : ""} — open Subcontract Status` : "Open Subcontract Status"}</span>
        </button>
      </div>
    </div>
    <div class="ckd-panels">
      <section class="ckd-panel"><h3>DIA-wise Balance</h3>${diaRows}</section>
      <section class="ckd-panel"><h3>Machine Status</h3>${machineBody}</section>
    </div>
    <div class="ckd-shortcuts">
      ${shortcuts.map(([view, label, note]) => `<button type="button" data-go="${view}"><b>${esc(label)}</b><small>${esc(note)}</small></button>`).join("")}
      <button type="button" id="circularSearchToggle"><b>${state.circularSearchOpen ? "Hide Order Search" : "Search Orders"}</b><small>Buyer, order, style and material search</small></button>
    </div>`;
  const toggle = $("#circularSearchToggle");
  if (toggle) toggle.onclick = () => {
    state.circularSearchOpen = !state.circularSearchOpen;
    renderCircularDashboard();
    if (state.circularSearchOpen) $("#summarySearchWrap")?.scrollIntoView({ behavior: "smooth", block: "start" });
  };
}

function renderSummary() {
  const columnFilters = $$("[data-summary-column]")
    .map((input) => ({
      column: input.dataset.summaryColumn,
      value: input.value.trim(),
    }))
    .filter((filter) => filter.value);
  const selectedCategories = state.summaryCategorySelected;
  const categoryFilterActive = selectedCategories.size !== SUMMARY_CATEGORIES.length;
  const searchedRows = (state.snapshot.summary || []).filter((row) =>
    columnFilters.every((filter) => valueMatchesAllTerms(row[filter.column], filter.value))
    && [...state.summaryValueSelections.entries()].every(([column, selected]) =>
      selected.has(excelValue(row, column)))
    && (!categoryFilterActive
      || [...selectedCategories].some((category) => rowMatchesSummaryCategory(row, category))),
  );
  state.filteredSummary = applyExcelFilters(
    searchedRows,
    "summary",
  );
  $("#summaryMatches").textContent = "";
  renderTable($("#summaryTable"), state.filteredSummary, "summary");
  // Negative (over-knit) balance counts as 0 (1.0.109/1.0.110), same
  // as Dia Wise Summary, so both modules show the SAME qty from the
  // same file. Detail rows still show the negative honestly.
  const balance = state.filteredSummary.reduce((sum, row) => sum + Math.max(0, numberFrom(row, ["Balance Qty."])), 0);
  $("#balanceTotal").textContent = balance.toLocaleString();
  updateSummaryFieldFilterButtons();
  renderSummaryCategoryOptions();
  renderActiveSummaryFilters();
  const filtered = Boolean(
    columnFilters.length
    || categoryFilterActive
    || state.excelFilters.summary.size
    || state.summaryValueSelections.size
  );
  $$("#summary .export").forEach((button) => {
    button.disabled = !filtered || !state.filteredSummary.length;
  });
  updateExportLabels("summary");
}


// ---- Production Calculation (Circular Knitting) ----
// Formulae from the user's Production_Calculation.xls (sheet "S.J or Pique"):
//   Production / shift (kg) = PI * Dia * Gauge * StitchLength * Feeders * RPM * 60 * shiftHours * efficiency
//                             / (25.4 * 36 * 840 * YarnCount * 2.2046)
//   Counter (rev)           = Production * 25.4 * 36 * 840 * YarnCount * 2.2046
//                             / (PI * Dia * Gauge * Feeders * StitchLength)
//   Production from counter = PI * Dia * Gauge * StitchLength * Feeders * Counter
//                             / (25.4 * 36 * 840 * YarnCount * 2.2046)
// The two counter conversions in the sheet carry no efficiency factor (theoretical,
// 100% efficiency); only the per-shift production uses the efficiency.
// The standard formula is the same for every fabric, with a production factor:
// x1 for single-bed fabrics, x2 for double-bed fabrics (needles = PI x Dia x
// Gauge x 2 — see PROD_FABRIC_INFO below).
const PROD_PI = 3.1416;
const PROD_MM_PER_INCH = 25.4;
const PROD_INCH_PER_YARD = 36;
const PROD_YARDS_PER_HANK = 840;
const PROD_LB_PER_KG = 2.2046;
// Production factor per fabric (researched 2026-11-16): needles =
// PI x Dia x Gauge for a single-bed machine, x2 for a double-bed
// machine — Rib, Interlock and other double-jersey fabrics have two
// needle beds, so they knit twice the yarn per course at the same
// stitch length; the weight constant is C = 1 for single-bed and C = 2
// for balanced double-bed structures. Sources: textilecalculations.com
// ("Important Formula for Knitting Production"), Toolsnests circular
// knitting calculator, "Calculation in Weft Knitting" (C = 1 single
// jersey / C = 2 double jersey). Lycra fabrics use the same factor as
// their base fabric — the lycra yarn is fed together with the main
// yarn and its weight is extra. Jacquard here is single-bed jacquard
// (factor 1); set 2 for a double-bed jacquard. The factor is editable
// per fabric below.
const PROD_FABRIC_INFO = {
  "Single Jersey": { factor: 1, note: "Single-bed fabric — one set of loops. Covers every single-bed single-yarn fabric (Pique, Lacoste, Jacquard, Honeycomb); turn the Lycra button on for a lycra fabric, set the factor to 2 for a double-bed fabric." },
  "Rib": { factor: 2, note: "Double-bed rib — one Rib for every double-bed single-yarn fabric (all ribs, Interlock, Double Pique, Birdseye, Ponte, Eightlock, Double Face); set the needle count for your fabric, turn the Lycra button on for a lycra fabric." },
  "French Terry": { factor: 1, note: "Single-bed terry — face yarn + loop yarn; each yarn has its own count and stitch length, and their productions add up. Also covers Terry Velour and Polar Fleece (same yarns); turn the Lycra button on for a lycra terry." },
  Fleece: { factor: 1, note: "Single-bed fleece — face + binder + back yarns; each has its own count and stitch length, and their productions add up." },
  "2 Thread Fleece": { factor: 1, note: "Single-bed two-thread fleece — face + back yarns; their productions add up." },
  "3 Thread Fleece": { factor: 1, note: "Single-bed three-thread fleece — face + filament binder + back; their productions add up. Turn the Lycra button on for Lycra Fleece." },
};
// Multi-yarn fabrics (2026-11-17): the extra yarns of a machine, as in the
// Fabric Yarn Calculation (same labels, counts and stitch lengths). The machine
// row itself is the FIRST yarn (its Yarn Count + Stitch Length cells);
// each yarn listed here gets a companion row below the machine row, with
// its own Yarn Count + Stitch Length inputs, and its production ADDS to
// the machine's total — one machine, one combined result (the user chose
// "all yarns' production adds up", 2026-11-17). Dia, Gauge, Feeders and
// RPM are the machine's own values, mirrored in the yarn rows like the
// Lycra row. `kind: "Denier"` yarns take a denier (count = 5315/denier).
// `main` is the label of the machine row's own yarn, shown in the yarn
// breakdown under the table.
const PROD_MULTI_YARN = {
  "Fleece": { main: "Face Loop", extra: [
    { label: "Binder", kind: "Ne", count: 28, sl: 3.85 },
    { label: "Back Loop", kind: "Ne", count: 5, sl: 1.95 },
  ]},
  "2 Thread Fleece": { main: "Face Loop", extra: [
    { label: "Back Loop", kind: "Ne", count: 10, sl: 2 },
  ]},
  "3 Thread Fleece": { main: "Face Loop", extra: [
    { label: "Binder — Filament", kind: "Denier", denier: 75, sl: 2.75 },
    { label: "Back Loop", kind: "Ne", count: 10, sl: 1.6 },
  ]},
  "French Terry": { main: "Face Loop", extra: [
    { label: "Loop", kind: "Ne", count: 20, sl: 1.4 },
  ]},
};
// Fabrics removed from the list (2026-11-20 / 2026-11-21): six entries now
// cover every fabric — "Single Jersey" for every single-bed single-yarn
// fabric, "Rib" for every double-bed single-yarn fabric, and the four
// multi-yarn fabrics (Fleece, 2/3 Thread Fleece, French Terry). A removed
// fabric maps to the entry that does its work; its saved rows stay in
// localStorage, and a saved fabric that was removed opens its entry
// instead (see loadProdCalc).
const PROD_REMOVED_FABRIC_FALLBACK = {
  // Rib variants (2026-11-20): one "Rib" covers every rib.
  "Rib 1x1": "Rib", "Rib 2x1": "Rib", "Rib 2x2": "Rib", "Rib 2x3": "Rib", "Rib 3x3": "Rib",
  "Lycra Rib 1x1": "Rib", "Lycra Rib 2x1": "Rib", "Lycra Rib 2x2": "Rib", "Lycra Rib 2x3": "Rib", "Lycra Rib 3x3": "Rib",
  "Rib (Custom Ratio)": "Rib", "Rib-Interlock": "Rib", "Ottoman Rib": "Rib", "Milano Rib": "Rib", "Full Cardigan": "Rib", "Half Cardigan": "Rib",
  // Single-bed single-yarn fabrics (2026-11-21): "Single Jersey" (factor 1).
  "Lycra Single Jersey": "Single Jersey", "Pique": "Single Jersey", "Lycra Pique": "Single Jersey",
  "Single Lacoste (S/L)": "Single Jersey", "Double Lacoste (D/L)": "Single Jersey",
  "Jacquard": "Single Jersey", "Honeycomb": "Single Jersey",
  // Double-bed single-yarn fabrics (2026-11-21): "Rib" (factor 2).
  "Interlock": "Rib", "Lycra Interlock": "Rib", "Double Pique": "Rib", "Birdseye Pique": "Rib",
  "Ponte di Roma": "Rib", "Eightlock": "Rib", "Double Face": "Rib",
  // Multi-yarn variants (2026-11-21): the base fabric + the Lycra button.
  "Lycra French Terry": "French Terry", "Terry Velour": "French Terry", "Polar Fleece": "French Terry",
  "Lycra Fleece": "3 Thread Fleece",
};
const PROD_BUILTIN_FABRICS = Object.keys(PROD_FABRIC_INFO);
const PROD_STORAGE_KEY = "zbom-production-calculation-v1";
const PROD_SAMPLE_ROW = { machine: "1", count: 50, stitchLength: 2.2, dia: 30, gauge: 28, needles: "", feeders: 96, rpm: 25 };
let prodCalc = loadProdCalc();

function prodDefaultState() {
  return {
    fabric: "Single Jersey",
    shiftHours: 24,
    efficiency: 85,
    addedFabrics: [],
    factors: {},
    ratios: {},
    lycra: {},
    extras: {},
    columns: {},
    machinePresets: [],
    inputGiven: {},
    rows: Object.fromEntries(PROD_BUILTIN_FABRICS.map((name) => [name, [{ ...PROD_SAMPLE_ROW }]])),
  };
}
function loadProdCalc() {
  try {
    const raw = window.localStorage.getItem(PROD_STORAGE_KEY);
    if (!raw) return prodDefaultState();
    const parsed = JSON.parse(raw);
    const base = prodDefaultState();
    const merged = { ...base, ...parsed, rows: { ...base.rows, ...(parsed.rows || {}) } };
    merged.addedFabrics = (parsed.addedFabrics || []).filter((name) => typeof name === "string" && name.trim() && !PROD_BUILTIN_FABRICS.includes(name));
    merged.factors = { ...(parsed.factors || {}) };
    merged.ratios = { ...(parsed.ratios || {}) };
    merged.lycra = { ...(parsed.lycra || {}) };
    merged.extras = { ...(parsed.extras || {}) };
    merged.columns = { ...(parsed.columns || {}) };
    merged.machinePresets = Array.isArray(parsed.machinePresets) ? parsed.machinePresets.map(prodNormalizeMachinePreset).filter(Boolean) : [];
    merged.inputGiven = { ...(parsed.inputGiven || {}) };
    PROD_BUILTIN_FABRICS.forEach((name) => { if (!Array.isArray(merged.rows[name]) || !merged.rows[name].length) merged.rows[name] = [{ ...PROD_SAMPLE_ROW }]; });
    merged.addedFabrics.forEach((name) => { if (!Array.isArray(merged.rows[name]) || !merged.rows[name].length) merged.rows[name] = [{ ...PROD_SAMPLE_ROW }]; });
    if (PROD_REMOVED_FABRIC_FALLBACK[merged.fabric]) merged.fabric = PROD_REMOVED_FABRIC_FALLBACK[merged.fabric];
    return merged;
  } catch (e) {
    return prodDefaultState();
  }
}
function saveProdCalc() {
  try { window.localStorage.setItem(PROD_STORAGE_KEY, JSON.stringify(prodCalc)); } catch (e) {}
}
function prodEsc(value) {
  return String(value ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
function prodAvailableFabrics() { return [...PROD_BUILTIN_FABRICS, ...prodCalc.addedFabrics]; }
function prodRows() { return prodCalc.rows[prodCalc.fabric] || []; }
// Ready Production Calculation file (1.0.98): the download below the
// table appears ONLY after the user gives input for this fabric —
// typed values or an uploaded file — never before.
function prodHasUserInput() {
  if (prodCalc.inputGiven && prodCalc.inputGiven[prodCalc.fabric]) return true;
  const rows = prodRows();
  if (rows.length !== 1) return rows.length > 1;
  const r = rows[0] || {};
  const sample = PROD_SAMPLE_ROW;
  return String(r.machine ?? "") !== String(sample.machine)
    || prodNum(r.count) !== sample.count
    || prodNum(r.stitchLength) !== sample.stitchLength
    || prodNum(r.dia) !== sample.dia
    || prodNum(r.gauge) !== sample.gauge
    || prodNum(r.feeders) !== sample.feeders
    || prodNum(r.rpm) !== sample.rpm
    || String(r.needles ?? "") !== ""
    || Boolean(r.extra && Object.keys(r.extra).length)
    || Boolean(r.yarns && r.yarns.length)
    || Number.isFinite(prodNum(r.lycraDenier)) || Number.isFinite(prodNum(r.filamentDenier));
}
function prodRenderReadyButton() {
  $("#prodUploadedDownloadBtn")?.classList.toggle("hidden", !prodHasUserInput());
}
function prodMarkInputGiven() {
  if (!prodCalc.inputGiven) prodCalc.inputGiven = {};
  prodCalc.inputGiven[prodCalc.fabric] = true;
  saveProdCalc();
  prodRenderReadyButton();
}
// Extra columns: the user can add any columns of their own to the uploaded
// Excel file (for example Color, Balancer Qty, Operator Name). They have no
// effect on the calculation — they are kept as they are and returned in the
// downloaded Excel file, in the same order they were uploaded. prodColumns()
// is the full column layout for the current fabric: the input columns
// (including Needles) plus any extra columns, in upload order.
function prodDefaultColumns() {
  const cols = PROD_IMPORT_COLUMNS.map((c) => ({ key: c.key, label: c.label }));
  // The two Needles columns sit after RPM (the last input column): the own
  // (typed) count first, then the count actually used in the calculation.
  cols.push(
    { key: PROD_NEEDLES_COLUMN.key, label: PROD_NEEDLES_COLUMN.label },
    { key: PROD_NEEDLES_USED_COLUMN.key, label: PROD_NEEDLES_USED_COLUMN.label },
  );
  return cols;
}
function prodColumns() {
  const stored = prodCalc.columns && prodCalc.columns[prodCalc.fabric];
  let base = null;
  if (Array.isArray(stored)) {
    const keys = stored.map((c) => c && c.key).filter(Boolean);
    if (PROD_IMPORT_COLUMNS.every((c) => keys.includes(c.key))) base = stored;
  }
  if (!base) base = prodDefaultColumns();
  // The two Needles columns always sit after RPM: the own (typed) count,
  // then the count actually used. Older saved layouts and older uploaded
  // files have a single Needles column after Gauge — migrate them here.
  const out = base.filter((c) => c && c.key !== PROD_NEEDLES_COLUMN.key && c.key !== PROD_NEEDLES_USED_COLUMN.key);
  const rpmIdx = out.findIndex((c) => c && c.key === "rpm");
  out.splice(rpmIdx >= 0 ? rpmIdx + 1 : out.length, 0,
    { key: PROD_NEEDLES_COLUMN.key, label: PROD_NEEDLES_COLUMN.label },
    { key: PROD_NEEDLES_USED_COLUMN.key, label: PROD_NEEDLES_USED_COLUMN.label });
  return out;
}

function prodNum(value) { const n = parseFloat(value); return Number.isFinite(n) ? n : NaN; }
function prodFactor() {
  const saved = prodCalc.factors && prodCalc.factors[prodCalc.fabric];
  const info = PROD_FABRIC_INFO[prodCalc.fabric];
  const v = Number.isFinite(prodNum(saved)) ? prodNum(saved) : (info ? info.factor : 1);
  return Number.isFinite(v) && v > 0 ? v : 1;
}
function prodRatio() {
  const saved = prodCalc.ratios && prodCalc.ratios["Rib (Custom Ratio)"];
  const face = saved ? prodNum(saved.face) : NaN;
  const back = saved ? prodNum(saved.back) : NaN;
  return { face: Number.isFinite(face) && face > 0 ? face : 2, back: Number.isFinite(back) && back > 0 ? back : 1 };
}
function prodRenderFactorNote() {
  const note = $("#prodFactorNote");
  if (!note) return;
  const f = prodFactor();
  const info = PROD_FABRIC_INFO[prodCalc.fabric];
  const bed = f === 2 ? "Double-bed fabric" : f === 1 ? "Single-bed fabric" : "Custom factor";
  note.textContent = info ? `${bed} — ${info.note}` : `${bed}.`;
}
// Needles: the total needle count of a machine (dial + cylinder). The
// production formula is really (Needles x SL x Feeders x RPM x 60 x Hours
// x Efficiency) / (25.4 x 36 x 840 x Count x 2.2046), because
// PI x Dia x Gauge x factor IS the total needle count. So the user can type
// the needle count directly — one Rib covers 1x1, 2x2, 2x4 and Lycra rib,
// only the needle count changes — or leave it blank and it is worked out
// from Dia x Gauge x factor. A typed needle count wins; clearing it goes
// back to the worked-out value (for when the needle count is not remembered).
function prodNeedlesFor(row) {
  const manual = prodNum(row && row.needles);
  if (Number.isFinite(manual) && manual > 0) return manual;
  const dia = prodNum(row && row.dia), gauge = prodNum(row && row.gauge);
  if (!Number.isFinite(dia) || dia <= 0 || !Number.isFinite(gauge) || gauge <= 0) return NaN;
  return Math.round(PROD_PI * dia * gauge * prodFactor());
}
function prodNeedlesText(row) {
  const n = prodNeedlesFor(row);
  return Number.isFinite(n) ? String(n) : "";
}
function prodProductionFor(row, count) {
  const sl = prodNum(row.stitchLength), needles = prodNeedlesFor(row);
  const feeders = prodNum(row.feeders), rpm = prodNum(row.rpm);
  if ([count, sl, needles, feeders, rpm].some((v) => !Number.isFinite(v) || v <= 0)) return NaN;
  const eff = prodCalc.efficiency / 100, hours = prodCalc.shiftHours;
  if (!Number.isFinite(eff) || eff <= 0 || !Number.isFinite(hours) || hours <= 0) return NaN;
  return (needles * sl * feeders * rpm * 60 * hours * eff)
    / (PROD_MM_PER_INCH * PROD_INCH_PER_YARD * PROD_YARDS_PER_HANK * count * PROD_LB_PER_KG);
}
function prodProductionPerShift(row) {
  return prodProductionFor(row, prodNum(row.count));
}
// Lycra yarn production uses the same formula as the main yarn; the lycra
// count in Ne is 5315 / denier (the same denier conversion the Yarn
// Calculation uses), with its own stitch length, needle count and feeder
// count — each follows the machine row until you type your own. Each
// machine has its own Lycra row in the table, right below the machine
// row, with a denier input in place of the Yarn Count. Enter the denier
// (20, 30, 40, 50, 100, 150, 200 or any number) and the system converts
// it to the count automatically.
function prodLycraDenierFor(row) {
  const v = prodNum(row && row.lycraDenier);
  if (Number.isFinite(v) && v > 0) return v;
  // A fabric whose name has "Lycra" is a lycra fabric, so Lycra is always
  // on there (40D). Any other fabric only has Lycra where the machine was
  // actually given a Lycra denier — a blank column means no Lycra.
  return prodCalc.fabric.includes("Lycra") ? 40 : NaN;
}
function prodLycraPerShift(row) {
  return prodProductionFor({ ...row, stitchLength: prodLycraSlFor(row), needles: prodLycraNeedlesFor(row), feeders: prodLycraFeedersFor(row) }, 5315 / prodLycraDenierFor(row));
}
// A Lycra row appears below a machine for fabrics whose name has "Lycra",
// or for any fabric where the user switched the Lycra button on. A
// Filament row appears only where the user switched the Filament button on.
// Both rows add their production to the machine's one result, so a single
// "Rib" covers a normal rib, a Lycra rib and a filament rib.
function prodHasLycra() {
  return prodCalc.fabric.includes("Lycra") || !!(prodCalc.extras && prodCalc.extras[prodCalc.fabric] && prodCalc.extras[prodCalc.fabric].lycra);
}
function prodHasFilament() {
  return !!(prodCalc.extras && prodCalc.extras[prodCalc.fabric] && prodCalc.extras[prodCalc.fabric].filament);
}
// A single machine has Lycra / Filament only where that machine was
// actually given values. A blank Lycra / Filament column in the uploaded
// file means no Lycra / Filament for that machine — even when other
// machines in the same fabric have it. (A fabric whose name has "Lycra"
// is a lycra fabric, so every machine has Lycra there.)
function prodRowHasLycra(row) {
  return prodCalc.fabric.includes("Lycra") || (row && Number.isFinite(prodNum(row.lycraDenier)) && prodNum(row.lycraDenier) > 0);
}
function prodRowHasFilament(row) {
  return !!(row && Number.isFinite(prodNum(row.filamentDenier)) && prodNum(row.filamentDenier) > 0);
}
// Filament: a denier yarn with its own stitch length (like the filament in
// 3 Thread Fleece: 75D, SL 2.75). Defaults match that filament.
function prodFilamentDenierFor(row) {
  const v = prodNum(row && row.filamentDenier);
  // No default: a machine only has Filament where a denier was given.
  // A blank Filament column in the uploaded file means no filament.
  return Number.isFinite(v) && v > 0 ? v : NaN;
}
function prodFilamentSlFor(row) {
  const v = prodNum(row && row.filamentSl);
  if (Number.isFinite(v) && v > 0) return v;
  return prodRowHasFilament(row) ? 2.75 : NaN;
}
function prodFilamentPerShift(row) {
  return prodProductionFor({ ...row, stitchLength: prodFilamentSlFor(row), needles: prodFilamentNeedlesFor(row), feeders: prodFilamentFeedersFor(row) }, 5315 / prodFilamentDenierFor(row));
}
// A Lycra / Filament row's stitch length, needle count and feeder count
// follow the machine row until a value is typed for that row — the same
// "blank = follow, typed = own" rule as the Needles column. (The filament
// stitch length instead defaults to 2.75, the filament of 3 Thread Fleece.)
// Lycra stitch length defaults by fabric bed: jersey / Pique / any
// single-bed jersey fabric uses 0.90 mm, Rib / Interlock (double-bed,
// production factor 2) uses 0.05 mm. These are defaults only — the user
// can type any value to override; clearing the cell returns to the default.
function prodLycraDefaultSl() {
  return prodFactor() === 2 ? 0.05 : 0.9;
}
function prodLycraSlFor(row) {
  const v = prodNum(row && row.lycraSl);
  if (Number.isFinite(v) && v > 0) return v;
  return prodRowHasLycra(row) ? prodLycraDefaultSl() : NaN;
}
function prodLycraNeedlesFor(row) {
  if (!prodRowHasLycra(row)) return NaN;
  const needles = prodNeedlesFor(row);
  const v = prodNum(row && row.lycraNeedles);
  return Number.isFinite(v) && v > 0 ? v : needles;
}
function prodLycraFeedersFor(row) {
  if (!prodRowHasLycra(row)) return NaN;
  const feeders = prodNum(row && row.feeders);
  // Half feeder: Lycra runs on every other feeder, so it uses half the
  // machine's feeders. The needle count stays the machine's full count.
  if (row && row.lycraFeederHalf) {
    return Number.isFinite(feeders) && feeders > 0 ? Math.round(feeders / 2) : NaN;
  }
  const v = prodNum(row && row.lycraFeeders);
  return Number.isFinite(v) && v > 0 ? v : feeders;
}
function prodFilamentNeedlesFor(row) {
  if (!prodRowHasFilament(row)) return NaN;
  const needles = prodNeedlesFor(row);
  const v = prodNum(row && row.filamentNeedles);
  return Number.isFinite(v) && v > 0 ? v : needles;
}
function prodFilamentFeedersFor(row) {
  if (!prodRowHasFilament(row)) return NaN;
  const feeders = prodNum(row && row.feeders);
  // Half feeder: Filament runs on every other feeder, so it uses half the
  // machine's feeders.
  if (row && row.filamentFeederHalf) {
    return Number.isFinite(feeders) && feeders > 0 ? Math.round(feeders / 2) : NaN;
  }
  const v = prodNum(row && row.filamentFeeders);
  return Number.isFinite(v) && v > 0 ? v : feeders;
}
function prodValText(v) {
  return Number.isFinite(v) ? String(v) : "";
}
// The extra yarns of a multi-yarn fabric (PROD_MULTI_YARN), resolved with
// the structure's defaults when a machine has no saved value for a yarn.
// `count` is the yarn's count in Ne (5315 / denier for denier yarns).
function prodYarnValues(row) {
  const spec = PROD_MULTI_YARN[prodCalc.fabric];
  if (!spec) return [];
  return spec.extra.map((y, j) => {
    const saved = (row.yarns && row.yarns[j]) || {};
    if (y.kind === "Denier") {
      const denier = Number.isFinite(prodNum(saved.denier)) && prodNum(saved.denier) > 0 ? prodNum(saved.denier) : y.denier;
      return { label: y.label, kind: y.kind, denier, count: 5315 / denier, sl: Number.isFinite(prodNum(saved.sl)) && prodNum(saved.sl) > 0 ? prodNum(saved.sl) : y.sl };
    }
    return { label: y.label, kind: y.kind, denier: undefined, count: Number.isFinite(prodNum(saved.count)) ? prodNum(saved.count) : y.count, sl: Number.isFinite(prodNum(saved.sl)) && prodNum(saved.sl) > 0 ? prodNum(saved.sl) : y.sl };
  });
}
// Production of one extra yarn: the same machine settings as the main
// yarn, but this yarn's own count and stitch length.
function prodYarnPerShift(row, yv) {
  return prodProductionFor({ ...row, stitchLength: yv.sl }, yv.count);
}
// A machine has ONE production result: the main yarn plus every extra
// yarn (and the lycra / filament yarns, where switched on) together —
// one machine, one fabric. Single-yarn fabrics have just the main yarn.
function prodRowProduction(row) {
  const main = prodProductionPerShift(row);
  if (!Number.isFinite(main)) return main;
  let total = main;
  prodYarnValues(row).forEach((yv) => {
    const p = prodYarnPerShift(row, yv);
    if (Number.isFinite(p)) total += p;
  });
  if (prodHasLycra()) {
    const lycra = prodLycraPerShift(row);
    if (Number.isFinite(lycra)) total += lycra;
  }
  if (prodHasFilament()) {
    const filament = prodFilamentPerShift(row);
    if (Number.isFinite(filament)) total += filament;
  }
  return total;
}
function prodUpdateLycraRow(i) {
  const row = prodRows()[i];
  const tr = document.querySelector(`#prodTableBody [data-lycra-row="${i}"]`);
  if (!tr || !row) return;
  const denier = prodLycraDenierFor(row);
  const label = tr.querySelector(".prod-lycra-label");
  if (label) label.textContent = `${row.machine ?? i + 1} · Lycra`;
  const countEl = tr.querySelector(".prod-lycra-count");
  if (countEl) countEl.textContent = `= ${prodFmt(5315 / denier, 2)} Ne`;
  // Stitch Length / Needles / Feeder follow the machine row until a value
  // is typed for this row — refresh them here when nothing was typed, so
  // they track the machine row (like the Needles column does).
  const slInput = tr.querySelector('input[data-field="lycraSl"]');
  if (slInput && !Number.isFinite(prodNum(row.lycraSl))) slInput.value = prodValText(prodLycraSlFor(row));
  const needlesInput = tr.querySelector('input[data-field="lycraNeedles"]');
  if (needlesInput) needlesInput.value = row.lycraNeedles ?? "";
  const needlesUsed = tr.querySelector('[data-lycra-needles-used]');
  if (needlesUsed) needlesUsed.textContent = prodValText(prodLycraNeedlesFor(row));
  const feedersInput = tr.querySelector('input[data-field="lycraFeeders"]');
  if (feedersInput && (row.lycraFeederHalf || !Number.isFinite(prodNum(row.lycraFeeders)))) feedersInput.value = prodValText(prodLycraFeedersFor(row));
  const feederMode = tr.querySelector('select[data-field="lycraFeederMode"]');
  if (feederMode) feederMode.value = row.lycraFeederHalf ? "half" : "full";
  ["dia", "gauge", "rpm"].forEach((key) => {
    const cell = tr.querySelector(`[data-mirror="${key}"]`);
    if (cell) cell.textContent = row[key] ?? "";
  });
  const pctCell = tr.querySelector("[data-lycra-pct]");
  if (pctCell) pctCell.textContent = prodYarnPct(prodLycraPerShift(row), prodRowProduction(row));
}
function prodUpdateYarnRow(i) {
  const row = prodRows()[i];
  if (!row) return;
  prodYarnValues(row).forEach((yv, j) => {
    const tr = document.querySelector(`#prodTableBody [data-yarn-row="${i}"][data-yarn-idx="${j}"]`);
    if (!tr) return;
    const label = tr.querySelector(".prod-yarn-label");
    if (label) label.textContent = `${row.machine ?? i + 1} · ${yv.label}`;
    const countEl = tr.querySelector(".prod-yarn-count");
    if (countEl && yv.kind === "Denier") countEl.textContent = `= ${prodFmt(yv.count, 2)} Ne`;
    ["dia", "gauge", "needles", "needlesUsed", "feeders", "rpm"].forEach((key) => {
      const cell = tr.querySelector(`[data-mirror="${key}"]`);
      if (cell) cell.textContent = key === "needles" ? (row.needles ?? "") : key === "needlesUsed" ? prodNeedlesText(row) : (row[key] ?? "");
    });
    const pctCell = tr.querySelector("[data-yarn-pct]");
    if (pctCell) pctCell.textContent = prodYarnPct(prodYarnPerShift(row, yv), prodRowProduction(row));
  });
}
function prodUpdateLycraTotals() {
  const wrap = $("#prodLycraTotals");
  if (!wrap) return;
  const isLycra = prodHasLycra();
  wrap.classList.toggle("hidden", !isLycra);
  if (!isLycra) return;
  const rows = prodRows();
  const lycraTotal = rows.reduce((s, r) => s + (prodLycraPerShift(r) || 0), 0);
  const grandTotal = rows.reduce((s, r) => s + (prodRowProduction(r) || 0), 0);
  const prodEl = $("#prodLycraProductionTotal");
  if (prodEl) prodEl.textContent = `${prodFmt(lycraTotal)} kg (${prodYarnPct(lycraTotal, grandTotal)}%)`;
}
function prodUpdateFilamentRow(i) {
  const row = prodRows()[i];
  const tr = document.querySelector(`#prodTableBody [data-filament-row="${i}"]`);
  if (!tr || !row) return;
  const denier = prodFilamentDenierFor(row);
  const label = tr.querySelector(".prod-filament-label");
  if (label) label.textContent = `${row.machine ?? i + 1} · Filament`;
  const countEl = tr.querySelector(".prod-filament-count");
  if (countEl) countEl.textContent = `= ${prodFmt(5315 / denier, 2)} Ne`;
  const slInput = tr.querySelector('input[data-field="filamentSl"]');
  if (slInput && !Number.isFinite(prodNum(row.filamentSl))) slInput.value = prodValText(prodFilamentSlFor(row));
  const needlesInput = tr.querySelector('input[data-field="filamentNeedles"]');
  if (needlesInput) needlesInput.value = row.filamentNeedles ?? "";
  const needlesUsed = tr.querySelector('[data-filament-needles-used]');
  if (needlesUsed) needlesUsed.textContent = prodValText(prodFilamentNeedlesFor(row));
  const feedersInput = tr.querySelector('input[data-field="filamentFeeders"]');
  if (feedersInput && (row.filamentFeederHalf || !Number.isFinite(prodNum(row.filamentFeeders)))) feedersInput.value = prodValText(prodFilamentFeedersFor(row));
  const feederMode = tr.querySelector('select[data-field="filamentFeederMode"]');
  if (feederMode) feederMode.value = row.filamentFeederHalf ? "half" : "full";
  ["dia", "gauge", "rpm"].forEach((key) => {
    const cell = tr.querySelector(`[data-mirror="${key}"]`);
    if (cell) cell.textContent = row[key] ?? "";
  });
  const pctCell = tr.querySelector("[data-filament-pct]");
  if (pctCell) pctCell.textContent = prodYarnPct(prodFilamentPerShift(row), prodRowProduction(row));
}
function prodUpdateFilamentTotals() {
  const wrap = $("#prodFilamentTotals");
  if (!wrap) return;
  const hasFil = prodHasFilament();
  wrap.classList.toggle("hidden", !hasFil);
  if (!hasFil) return;
  const rows = prodRows();
  const total = rows.reduce((s, r) => s + (prodFilamentPerShift(r) || 0), 0);
  const grandTotal = rows.reduce((s, r) => s + (prodRowProduction(r) || 0), 0);
  const el = $("#prodFilamentProductionTotal");
  if (el) el.textContent = `${prodFmt(total)} kg (${prodYarnPct(total, grandTotal)}%)`;
}
// Yarn % summary table (below the Production table): one row per yarn —
// main + each extra yarn + Lycra + Filament, summed across all machines —
// with Yarn % (3 decimals) and Production (kg). The largest yarn absorbs
// any 0.001 rounding remainder so the %s sum to exactly 100.000.
function prodRenderSummary() {
  const body = $("#prodSummaryBody");
  if (!body) return;
  const rows = prodRows();
  const spec = PROD_MULTI_YARN[prodCalc.fabric];
  const grandTotal = rows.reduce((s, r) => s + (prodRowProduction(r) || 0), 0);
  const first = rows[0];
  const yarns = [];
  const mainTotal = rows.reduce((s, r) => s + (prodProductionPerShift(r) || 0), 0);
  const mainCount = first ? prodNum(first.count) : NaN;
  yarns.push({ label: spec ? spec.main : "Main", count: Number.isFinite(mainCount) ? String(mainCount) : "—", prod: mainTotal });
  if (spec) {
    spec.extra.forEach((y, j) => {
      const t = rows.reduce((s, r) => s + (prodYarnPerShift(r, prodYarnValues(r)[j]) || 0), 0);
      const yv = first ? prodYarnValues(first)[j] : null;
      const count = yv ? (yv.kind === "Denier" ? `${yv.denier}D` : String(yv.count)) : "—";
      yarns.push({ label: y.label, count, prod: t });
    });
  }
  if (prodHasLycra()) {
    const lt = rows.reduce((s, r) => s + (prodLycraPerShift(r) || 0), 0);
    const denier = first ? prodLycraDenierFor(first) : NaN;
    yarns.push({ label: "Lycra", count: Number.isFinite(denier) ? `${denier}D` : "—", prod: lt });
  }
  if (prodHasFilament()) {
    const ft = rows.reduce((s, r) => s + (prodFilamentPerShift(r) || 0), 0);
    const denier = first ? prodFilamentDenierFor(first) : NaN;
    yarns.push({ label: "Filament", count: Number.isFinite(denier) ? `${denier}D` : "—", prod: ft });
  }
  const exact = yarns.map((y) => (Number.isFinite(y.prod) && Number.isFinite(grandTotal) && grandTotal > 0 ? (y.prod / grandTotal) * 100 : NaN));
  const rounded = exact.map((v) => (Number.isFinite(v) ? Math.round(v * 1000) / 1000 : NaN));
  const finiteIdx = rounded.map((v, i) => (Number.isFinite(v) ? i : -1)).filter((i) => i >= 0);
  if (finiteIdx.length > 0) {
    const sum = finiteIdx.reduce((s, i) => s + rounded[i], 0);
    const diff = Math.round((100 - sum) * 1000) / 1000;
    if (diff !== 0) {
      let maxI = finiteIdx[0];
      finiteIdx.forEach((i) => { if (yarns[i].prod > yarns[maxI].prod) maxI = i; });
      rounded[maxI] = Math.round((rounded[maxI] + diff) * 1000) / 1000;
    }
  }
  body.innerHTML = yarns.map((y, i) => `<tr><td>${prodEsc(y.label)}</td><td>${prodEsc(y.count)}</td><td>${Number.isFinite(rounded[i]) ? rounded[i].toFixed(3) : "—"}</td><td>${prodKg(y.prod)}</td></tr>`).join("");
  const pctTotal = $("#prodSummaryTotalPct");
  if (pctTotal) pctTotal.textContent = finiteIdx.length > 0 ? "100.000" : "—";
  const kgTotal = $("#prodSummaryTotalKg");
  if (kgTotal) kgTotal.textContent = prodKg(grandTotal);
}
function prodCopySummaryText(lines) {
  const note = $("#prodCopySummaryNote");
  const done = () => { if (note) { note.textContent = "Copied — paste into Excel or SAP."; setTimeout(() => { note.textContent = ""; }, 3000); } };
  const fail = () => { if (note) note.textContent = "Copy did not work — select the table and press Ctrl+C."; };
  const text = lines.join("\n");
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(done, fail);
  } else {
    fail();
  }
}
function prodSummaryRows() {
  const rows = [];
  document.querySelectorAll("#prodSummaryBody tr").forEach((tr) => {
    rows.push(Array.from(tr.querySelectorAll("td")).map((td) => td.textContent.trim()));
  });
  return rows;
}
function prodCopySummaryTable() {
  const lines = [["Yarn", "Yarn Count", "Yarn %", "Production / Shift (kg)"]];
  prodSummaryRows().forEach((cells) => lines.push(cells));
  const pct = document.querySelector("#prodSummaryTotalPct");
  const kg = document.querySelector("#prodSummaryTotalKg");
  lines.push(["", "Total", pct ? pct.textContent.trim() : "", kg ? kg.textContent.trim() : ""]);
  prodCopySummaryText(lines.map((cells) => cells.join("\t")));
}
function prodCopySummaryPct() {
  prodCopySummaryText(prodSummaryRows().map((cells) => cells[2]));
}
function prodUpdateYarnTotals() {
  prodRenderSummary();
  const wrap = $("#prodYarnTotals");
  if (!wrap) return;
  const spec = PROD_MULTI_YARN[prodCalc.fabric];
  wrap.classList.toggle("hidden", !spec);
  if (!spec) return;
  const rows = prodRows();
  const el = $("#prodYarnBreakdown");
  if (!el) return;
  const mainTotal = rows.reduce((s, r) => s + (prodProductionPerShift(r) || 0), 0);
  const grandTotal = rows.reduce((s, r) => s + (prodRowProduction(r) || 0), 0);
  const parts = [`${spec.main} ${prodFmt(mainTotal)} kg (${prodYarnPct(mainTotal, grandTotal)}%)`];
  spec.extra.forEach((y, j) => {
    const t = rows.reduce((s, r) => s + (prodYarnPerShift(r, prodYarnValues(r)[j]) || 0), 0);
    parts.push(`${y.label} ${prodFmt(t)} kg (${prodYarnPct(t, grandTotal)}%)`);
  });
  if (prodHasLycra()) {
    const lt = rows.reduce((s, r) => s + (prodLycraPerShift(r) || 0), 0);
    parts.push(`Lycra ${prodFmt(lt)} kg (${prodYarnPct(lt, grandTotal)}%)`);
  }
  if (prodHasFilament()) {
    const ft = rows.reduce((s, r) => s + (prodFilamentPerShift(r) || 0), 0);
    parts.push(`Filament ${prodFmt(ft)} kg (${prodYarnPct(ft, grandTotal)}%)`);
  }
  el.textContent = parts.join(" · ");
}

function prodFmt(value, decimals = 2) {
  return Number.isFinite(value) ? value.toLocaleString("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals }) : "—";
}
// Yarn %: one yarn's share of its machine's (or all machines') total
// production, like the Fabric Yarn Calculation summary — 3 decimals.
function prodYarnPct(part, total) {
  if (!Number.isFinite(part) || !Number.isFinite(total) || total <= 0) return "—";
  return prodFmt((part / total) * 100, 3);
}
function prodKg(value) {
  return Number.isFinite(value) ? `${prodFmt(value)} kg` : "—";
}
function prodFillFabricSelect() {
  const select = $("#prodFabricSelect");
  if (!select) return;
  const available = prodAvailableFabrics();
  select.innerHTML = available.map((name) => `<option value="${prodEsc(name)}">${prodEsc(name)}</option>`).join("");
  select.value = prodCalc.fabric;
  if (select.value !== prodCalc.fabric) select.value = available[0];
}
function renderProductionCalculation() {
  prodFillFabricSelect();
  const shiftInput = $("#prodShiftHours"), effInput = $("#prodEfficiency");
  if (shiftInput) shiftInput.value = prodCalc.shiftHours;
  if (effInput) effInput.value = prodCalc.efficiency;
  const factorInput = $("#prodFactor");
  if (factorInput) factorInput.value = prodFactor();
  prodRenderFactorNote();
  prodRenderExtraToggles();
  const ratioRow = $("#prodRatioRow");
  if (ratioRow) ratioRow.classList.toggle("hidden", prodCalc.fabric !== "Rib (Custom Ratio)");
  const ratio = prodRatio();
  const ratioFace = $("#prodRatioFace"), ratioBack = $("#prodRatioBack");
  if (ratioFace) ratioFace.value = ratio.face;
  if (ratioBack) ratioBack.value = ratio.back;
  const inputFabric = $("#prodInputFabric");
  if (inputFabric) inputFabric.textContent = prodCalc.fabric;
  const ready = prodAvailableFabrics().includes(prodCalc.fabric);
  $("#prodCalcBody")?.classList.toggle("hidden", !ready);
  const notice = $("#prodFabricNotice");
  if (notice) {
    notice.classList.toggle("hidden", ready);
    if (!ready) {
      notice.innerHTML = `Production calculation for <b>${prodEsc(prodCalc.fabric)}</b> is not available.`;
    }
  }
  if (ready) {
    renderProdTable();
  }
}
// The Lycra and Filament buttons switch an extra row below every machine
// of the current fabric on or off. For a fabric whose name already has
// "Lycra" the lycra row is always on, so its button is disabled.
function prodToggleExtra(kind) {
  if (kind === "lycra" && prodCalc.fabric.includes("Lycra")) return;
  if (!prodCalc.extras) prodCalc.extras = {};
  const cur = prodCalc.extras[prodCalc.fabric] || {};
  cur[kind] = !cur[kind];
  prodCalc.extras[prodCalc.fabric] = cur;
  // The extra lives on the machine, not the fabric: switching it on
  // writes its defaults into every machine that has no values yet, and
  // switching it off clears the values, so a machine only ever carries
  // an extra it was actually given.
  const rows = prodRows();
  if (cur[kind]) {
    rows.forEach((row) => {
      if (kind === "lycra") {
        if (!Number.isFinite(prodNum(row.lycraDenier)) || prodNum(row.lycraDenier) <= 0) row.lycraDenier = 40;
      } else if (!Number.isFinite(prodNum(row.filamentDenier)) || prodNum(row.filamentDenier) <= 0) {
        row.filamentDenier = 75;
      }
    });
  } else {
    rows.forEach((row) => {
      if (kind === "lycra") { delete row.lycraDenier; delete row.lycraSl; delete row.lycraNeedles; delete row.lycraFeeders; delete row.lycraFeederHalf; }
      else { delete row.filamentDenier; delete row.filamentSl; delete row.filamentNeedles; delete row.filamentFeeders; delete row.filamentFeederHalf; }
    });
  }
  saveProdCalc();
  prodRenderExtraToggles();
  renderProdTable();
}
// The ✕ on a Lycra / Filament row removes that extra from just that
// machine, not from the whole fabric.
function prodRemoveExtraRow(kind, i) {
  const row = prodRows()[i];
  if (!row) return;
  if (kind === "lycra") { delete row.lycraDenier; delete row.lycraSl; delete row.lycraNeedles; delete row.lycraFeeders; delete row.lycraFeederHalf; }
  else { delete row.filamentDenier; delete row.filamentSl; delete row.filamentNeedles; delete row.filamentFeeders; delete row.filamentFeederHalf; }
  // If no machine carries this extra any more, switch its flag off too.
  if (!prodCalc.extras) prodCalc.extras = {};
  const cur = prodCalc.extras[prodCalc.fabric] || {};
  const rows = prodRows();
  if (kind === "lycra") cur.lycra = rows.some((r) => prodRowHasLycra(r));
  else cur.filament = rows.some((r) => prodRowHasFilament(r));
  prodCalc.extras[prodCalc.fabric] = cur;
  saveProdCalc();
  prodRenderExtraToggles();
  renderProdTable();
}
function prodRenderExtraToggles() {
  const lycraBtn = $("#prodLycraToggle"), filBtn = $("#prodFilamentToggle");
  const hasLycra = prodHasLycra(), hasFil = prodHasFilament();
  if (lycraBtn) {
    lycraBtn.setAttribute("aria-pressed", String(hasLycra));
    lycraBtn.classList.toggle("active", hasLycra);
    lycraBtn.disabled = prodCalc.fabric.includes("Lycra");
  }
  if (filBtn) {
    filBtn.setAttribute("aria-pressed", String(hasFil));
    filBtn.classList.toggle("active", hasFil);
  }
}
function renderProdTable() {
  prodRenderReadyButton();
  const headRow = $("#prodTableHeadRow");
  if (headRow) headRow.innerHTML = prodColumns().map((c) => `<th>${prodEsc(c.label)}</th>`).join("") + `<th>Yarn %</th><th>Production / Shift (kg)</th><th></th>`;
  const body = $("#prodTableBody");
  if (!body) return;
  const rows = prodRows();
  const columns = prodColumns();
  body.innerHTML = rows.map((row, i) => {
    const main = `
    <tr data-row="${i}">
      ${columns.map((c) => {
        if (c.key === "machine") return `<td><input data-field="machine" value="${prodEsc(row.machine ?? "")}" inputmode="numeric"></td>`;
        if (c.key === "needles") return `<td><input data-field="needles" type="number" min="0" step="1" value="${prodEsc(row.needles ?? "")}" placeholder="auto"></td>`;
        if (c.key === "needlesUsed") return `<td class="prod-needles-used" data-needles-used>${prodNeedlesText(row)}</td>`;
        if (c.key) return `<td><input data-field="${c.key}" type="number" min="0" step="${c.key === "feeders" ? "1" : "any"}" value="${prodEsc(row[c.key] ?? "")}"></td>`;
        return `<td><input data-field="extra" data-extra="${prodEsc(c.label)}" value="${prodEsc(row.extra && row.extra[c.label] != null ? row.extra[c.label] : "")}"></td>`;
      }).join("")}
      <td class="prod-yarn-pct" data-main-pct="${i}">${prodYarnPct(prodProductionPerShift(row), prodRowProduction(row))}</td>
      <td class="prod-result" data-result="${i}">${prodKg(prodRowProduction(row))}</td>
      <td><button type="button" class="secondary prod-remove-row" data-row="${i}" title="Remove machine">✕</button></td>
    </tr>`;
    const yarns = prodYarnValues(row);
    const yarnRows = yarns.map((yv, j) => `
    <tr class="prod-yarn-table-row" data-yarn-row="${i}" data-yarn-idx="${j}">
      ${columns.map((c) => {
        if (c.key === "machine") return `<td class="prod-yarn-label">${prodEsc(row.machine ?? i + 1)} · ${prodEsc(yv.label)}</td>`;
        if (c.key === "count") {
          if (yv.kind === "Denier") return `<td><input data-field="yarnDenier" type="number" min="0" step="any" value="${yv.denier}" placeholder="Denier"><div class="prod-yarn-count">= ${prodFmt(yv.count, 2)} Ne</div></td>`;
          return `<td><input data-field="yarnCount" type="number" min="0" step="any" value="${yv.count}"></td>`;
        }
        if (c.key === "stitchLength") return `<td><input data-field="yarnSl" type="number" min="0" step="any" value="${yv.sl}"></td>`;
        if (c.key) return `<td class="prod-yarn-mirror" data-mirror="${c.key}">${prodEsc(c.key === "needles" ? (row.needles ?? "") : c.key === "needlesUsed" ? prodNeedlesText(row) : (row[c.key] ?? ""))}</td>`;
        return `<td class="prod-yarn-mirror">${prodEsc(row.extra && row.extra[c.label] != null ? row.extra[c.label] : "")}</td>`;
      }).join("")}
      <td class="prod-yarn-pct" data-yarn-pct="${i}-${j}">${prodYarnPct(prodYarnPerShift(row, yv), prodRowProduction(row))}</td>
      <td></td>
      <td></td>
    </tr>`).join("");
    let extra = "";
    if (prodRowHasLycra(row)) {
      const denier = prodLycraDenierFor(row);
      extra += `
    <tr class="prod-lycra-table-row" data-lycra-row="${i}">
      ${columns.map((c) => {
        if (c.key === "machine") return `<td class="prod-lycra-label">${prodEsc(row.machine ?? i + 1)} · Lycra</td>`;
        if (c.key === "count") return `<td><input data-field="lycraDenier" type="number" min="0" step="any" value="${prodValText(denier)}" placeholder="Denier"><div class="prod-lycra-count">= ${prodFmt(5315 / denier, 2)} Ne</div></td>`;
        if (c.key === "stitchLength") return `<td><input data-field="lycraSl" type="number" min="0" step="any" value="${prodValText(prodLycraSlFor(row))}"></td>`;
        if (c.key === "needles") return `<td><input data-field="lycraNeedles" type="number" min="0" step="1" value="${prodEsc(row.lycraNeedles ?? "")}" placeholder="auto"></td>`;
        if (c.key === "needlesUsed") return `<td class="prod-needles-used" data-lycra-needles-used>${prodValText(prodLycraNeedlesFor(row))}</td>`;
        if (c.key === "feeders") return `<td><input data-field="lycraFeeders" type="number" min="0" step="1" value="${prodValText(prodLycraFeedersFor(row))}"><select data-field="lycraFeederMode" class="prod-feeder-mode" title="Lycra feeders: Full or Half"><option value="full"${row.lycraFeederHalf ? "" : " selected"}>Full</option><option value="half"${row.lycraFeederHalf ? " selected" : ""}>Half</option></select></td>`;
        if (c.key) return `<td class="prod-lycra-mirror" data-mirror="${c.key}">${prodEsc(row[c.key] ?? "")}</td>`;
        return `<td class="prod-lycra-mirror">${prodEsc(row.extra && row.extra[c.label] != null ? row.extra[c.label] : "")}</td>`;
      }).join("")}
      <td class="prod-yarn-pct" data-lycra-pct="${i}">${prodYarnPct(prodLycraPerShift(row), prodRowProduction(row))}</td>
      <td></td>
      <td><button type="button" class="secondary prod-remove-lycra" data-row="${i}" title="Remove Lycra row">✕</button></td>
    </tr>`;
    }
    if (prodRowHasFilament(row)) {
      const fDenier = prodFilamentDenierFor(row);
      const fSl = prodFilamentSlFor(row);
      extra += `
    <tr class="prod-filament-table-row" data-filament-row="${i}">
      ${columns.map((c) => {
        if (c.key === "machine") return `<td class="prod-filament-label">${prodEsc(row.machine ?? i + 1)} · Filament</td>`;
        if (c.key === "count") return `<td><input data-field="filamentDenier" type="number" min="0" step="any" value="${prodValText(fDenier)}" placeholder="Denier"><div class="prod-filament-count">= ${prodFmt(5315 / fDenier, 2)} Ne</div></td>`;
        if (c.key === "stitchLength") return `<td><input data-field="filamentSl" type="number" min="0" step="any" value="${prodValText(fSl)}"></td>`;
        if (c.key === "needles") return `<td><input data-field="filamentNeedles" type="number" min="0" step="1" value="${prodEsc(row.filamentNeedles ?? "")}" placeholder="auto"></td>`;
        if (c.key === "needlesUsed") return `<td class="prod-needles-used" data-filament-needles-used>${prodValText(prodFilamentNeedlesFor(row))}</td>`;
        if (c.key === "feeders") return `<td><input data-field="filamentFeeders" type="number" min="0" step="1" value="${prodValText(prodFilamentFeedersFor(row))}"><select data-field="filamentFeederMode" class="prod-feeder-mode" title="Filament feeders: Full or Half"><option value="full"${row.filamentFeederHalf ? "" : " selected"}>Full</option><option value="half"${row.filamentFeederHalf ? " selected" : ""}>Half</option></select></td>`;
        if (c.key) return `<td class="prod-filament-mirror" data-mirror="${c.key}">${prodEsc(row[c.key] ?? "")}</td>`;
        return `<td class="prod-filament-mirror">${prodEsc(row.extra && row.extra[c.label] != null ? row.extra[c.label] : "")}</td>`;
      }).join("")}
      <td class="prod-yarn-pct" data-filament-pct="${i}">${prodYarnPct(prodFilamentPerShift(row), prodRowProduction(row))}</td>
      <td></td>
      <td><button type="button" class="secondary prod-remove-filament" data-row="${i}" title="Remove Filament row">✕</button></td>
    </tr>`;
    }
    return main + yarnRows + extra;
  }).join("");
  prodUpdateTotals();
}
function prodUpdateTotals() {
  const rows = prodRows();
  prodUpdateLycraTotals();
  prodUpdateFilamentTotals();
  prodUpdateYarnTotals();
  const total = rows.reduce((sum, row) => sum + (prodRowProduction(row) || 0), 0);
  const totalEl = $("#prodTotal");
  if (totalEl) totalEl.textContent = `${prodFmt(total)} kg`;
  const matches = $("#prodMatches");
  if (matches) matches.textContent = `${rows.length} machine${rows.length === 1 ? "" : "s"}`;
}
function prodRecalcRow(i) {
  const row = prodRows()[i];
  const cell = document.querySelector(`#prodTableBody [data-result="${i}"]`);
  if (cell && row) cell.textContent = prodKg(prodRowProduction(row));
  const pctCell = document.querySelector(`#prodTableBody [data-main-pct="${i}"]`);
  if (pctCell && row) pctCell.textContent = prodYarnPct(prodProductionPerShift(row), prodRowProduction(row));
  // "Needles (own)" shows the typed count (blank = auto) and "Needles
  // (used)" shows the effective count. Both are refreshed here whenever
  // the row changes: the used count follows Dia x Gauge x factor unless
  // an own count was typed.
  if (row) {
    const ownInput = document.querySelector(`#prodTableBody [data-row="${i}"] input[data-field="needles"]`);
    if (ownInput) ownInput.value = row.needles ?? "";
    const usedCell = document.querySelector(`#prodTableBody [data-row="${i}"] [data-needles-used]`);
    if (usedCell) usedCell.textContent = prodNeedlesText(row);
  }
  prodUpdateLycraRow(i);
  prodUpdateFilamentRow(i);
  prodUpdateYarnRow(i);
  prodUpdateTotals();
}
// ---- Production Calculation: bulk Excel import / export ("Input Name") ----
// Uses the vendored SheetJS (window.XLSX), loaded on the web and in the
// desktop app. The template has the input columns (including Needles); the user can add any
// extra columns of their own (Color, Balancer Qty, Operator Name, ...).
// Extra columns have no effect on the calculation — they are kept and
// returned in the export, in the same order they were uploaded. The export
// adds a "Production / Shift (kg)" column plus a separate "Production" sheet.
const PROD_NEEDLES_COLUMN = { key: "needles", label: "Needles (own — blank = auto)", match: ["needles", "needle", "no of needles", "no. of needles", "needle count", "total needles", "needles (own)", "needles (own — blank = auto)", "needles own", "needles (optional)"] };
const PROD_NEEDLES_USED_COLUMN = { key: "needlesUsed", label: "Needles (used)", match: ["needles (used)", "needles used", "used needles"] };
const PROD_IMPORT_COLUMNS = [
  { key: "machine", label: "M/C No", match: ["m/c no", "machine", "m/c", "mc no", "m/c no."] },
  { key: "count", label: "Yarn Count (Ne)", match: ["yarn count (ne)", "yarn count", "count", "count ne", "count (ne)"] },
  { key: "stitchLength", label: "Stitch Length (mm)", match: ["stitch length (mm)", "stitch length", "s/l", "sl", "stitch length mm"] },
  { key: "dia", label: "Dia (inch)", match: ["dia (inch)", "dia", "diameter", "diameter (inch)"] },
  { key: "gauge", label: "Gauge", match: ["gauge"] },
  { key: "feeders", label: "No of Feeder", match: ["no of feeder", "no. of feeder", "feeders", "feeder", "no of feeders"] },
  { key: "rpm", label: "RPM", match: ["rpm"] },
];
// ---- Production Calculation: Machine presets ----
// A machine is its Dia, Gauge, Needles, No of Feeder and RPM. Save a
// machine once (yours, or any other company's) and reuse it for any
// machine row, in any fabric — so the calculation works for any circular
// knitting machine in the world, not just the ones with the sample
// settings. Presets live in prodCalc (localStorage) and are not part of
// the Excel template/export; the Excel file already carries each row's
// machine settings.
function prodNormalizeMachinePreset(p) {
  if (!p || typeof p !== "object") return null;
  const name = String(p.name || "").trim();
  const dia = prodNum(p.dia), gauge = prodNum(p.gauge), needles = prodNum(p.needles), feeders = prodNum(p.feeders), rpm = prodNum(p.rpm);
  if (!name) return null;
  if (![dia, gauge, feeders, rpm].every((v) => Number.isFinite(v) && v > 0)) return null;
  return { name, dia, gauge, needles: Number.isFinite(needles) && needles > 0 ? needles : "", feeders, rpm };
}
function prodRenderMachinePresets() {
  const list = document.getElementById("prodMachinePresetList");
  if (!list) return;
  const presets = Array.isArray(prodCalc.machinePresets) ? prodCalc.machinePresets : [];
  if (!presets.length) {
    list.innerHTML = `<p class="prod-machine-empty">No machines saved yet. Set a machine row's Dia, Gauge, Needles, No of Feeder and RPM in the table, type a name above, and press "Save current machine".</p>`;
    return;
  }
  list.innerHTML = presets.map((p, i) => {
    const needles = p.needles !== "" && p.needles !== null && p.needles !== undefined ? ` · Needles ${p.needles}` : "";
    return `<div class="prod-machine-preset"><b>${prodEsc(p.name)}</b><span>Dia ${p.dia} · Gauge ${p.gauge}${needles} · Feeder ${p.feeders} · RPM ${p.rpm}</span><button type="button" class="secondary" data-machine-apply="${i}">Add row</button><button type="button" class="secondary" data-machine-delete="${i}">Delete</button></div>`;
  }).join("");
}
function prodSaveMachinePreset() {
  const nameInput = document.getElementById("prodMachinePresetName");
  const rows = prodRows();
  const row = rows && rows[0];
  if (!row) return;
  const name = String(nameInput?.value || "").trim() || `${prodNum(row.dia) || "?"}in × ${prodNum(row.gauge) || "?"}G`;
  const preset = prodNormalizeMachinePreset({ name, dia: row.dia, gauge: row.gauge, needles: row.needles, feeders: row.feeders, rpm: row.rpm });
  const note = document.getElementById("prodMachineNote");
  if (!preset) {
    if (note) note.textContent = "Set Dia, Gauge, No of Feeder and RPM (numbers greater than 0) in the first machine row first.";
    return;
  }
  if (!Array.isArray(prodCalc.machinePresets)) prodCalc.machinePresets = [];
  const existing = prodCalc.machinePresets.findIndex((p) => p.name === preset.name);
  if (existing >= 0) prodCalc.machinePresets[existing] = preset; else prodCalc.machinePresets.push(preset);
  saveProdCalc();
  if (nameInput) nameInput.value = "";
  if (note) note.textContent = `"${preset.name}" saved.`;
  prodRenderMachinePresets();
}
function prodApplyMachinePreset(index) {
  const presets = Array.isArray(prodCalc.machinePresets) ? prodCalc.machinePresets : [];
  const preset = presets[index];
  if (!preset) return;
  const rows = prodRows();
  const first = rows && rows[0];
  const base = first ? { count: first.count, stitchLength: first.stitchLength } : { count: PROD_SAMPLE_ROW.count, stitchLength: PROD_SAMPLE_ROW.stitchLength };
  rows.push({ ...PROD_SAMPLE_ROW, ...base, machine: String(rows.length + 1), dia: preset.dia, gauge: preset.gauge, needles: preset.needles, feeders: preset.feeders, rpm: preset.rpm });
  saveProdCalc();
  renderProdTable();
  showNotice(`Machine "${preset.name}" added as M/C ${rows.length}.`, "success");
}
function prodDeleteMachinePreset(index) {
  if (!Array.isArray(prodCalc.machinePresets)) return;
  const removed = prodCalc.machinePresets[index];
  if (!removed) return;
  prodCalc.machinePresets.splice(index, 1);
  saveProdCalc();
  prodRenderMachinePresets();
  // Clear the "saved" status line so it does not keep claiming a deleted preset is still saved.
  const note = document.getElementById("prodMachineNote");
  if (note) note.textContent = "";
  showNotice(`Machine "${removed.name}" deleted.`, "warning");
}
async function prodDownloadBlob(blob, filename) {
  const styled = window.ZBOM_XLSX_STYLE ? await window.ZBOM_XLSX_STYLE.styleXlsxBlob(blob) : blob;
  const url = URL.createObjectURL(styled);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function prodXlsxMime() { return "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"; }
async function prodDownloadTemplate() {
  if (!ensureFileOpAllowed()) return;
  // The user's own template file, bundled unchanged (1.0.98).
  // Fetch-then-blob so the browser always saves the file instead of
  // navigating to it; plain anchor as fallback.
  try {
    const response = await fetch("/web/assets/ZBOM-Production-Template.xlsx");
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const blob = await response.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "ZBOM-Production-Template.xlsx";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch (error) {
    const a = document.createElement("a");
    a.href = "/web/assets/ZBOM-Production-Template.xlsx";
    a.download = "ZBOM-Production-Template.xlsx";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  }
}
function prodExportExcel() {
  if (!window.XLSX) { showNotice("Excel support is not available in this version.", "warning"); return; }
  const rows = prodRows();
  if (!rows.length) { showNotice("There are no machines to download for this fabric.", "warning"); return; }
  const yarnSpec = (PROD_MULTI_YARN[prodCalc.fabric] || {}).extra || [];
  const num2 = (v) => Number.isFinite(v) ? Number(v.toFixed(2)) : NaN;
  const yarnLabel = (yv) => yv.kind === "Denier" ? `${yv.denier}D` : `${yv.count}/1`;
  const mainLabel = (row) => { const c = prodNum(row.count); return Number.isFinite(c) ? `${c}/1` : "Main Yarn"; };

  // Per machine: the materials that really have production, each rounded
  // to 2 decimals, the machine total as the sum of those rounded values,
  // and each material's share of that total.
  const machines = rows.map((row) => {
    const main = prodProductionPerShift(row);
    const materials = [];
    if (Number.isFinite(main) && main > 0) materials.push({ label: mainLabel(row), type: "Main Yarn", production: num2(main) });
    prodYarnValues(row).forEach((yv) => {
      const pv = prodYarnPerShift(row, yv);
      if (Number.isFinite(pv) && pv > 0) materials.push({ label: yarnLabel(yv), type: yv.label, production: num2(pv) });
    });
    if (prodRowHasLycra(row)) {
      const pv = prodLycraPerShift(row);
      if (Number.isFinite(pv) && pv > 0) materials.push({ label: `${prodLycraDenierFor(row)}D LY`, type: "Lycra", production: num2(pv) });
    }
    if (prodRowHasFilament(row)) {
      const pv = prodFilamentPerShift(row);
      if (Number.isFinite(pv) && pv > 0) materials.push({ label: `${prodFilamentDenierFor(row)}D Filament`, type: "Filament", production: num2(pv) });
    }
    const total = materials.reduce((s, m) => s + m.production, 0);
    materials.forEach((m) => { m.pct = total > 0 ? (m.production / total) * 100 : 0; });
    return { row, main: num2(main), materials, total: Number(total.toFixed(2)) };
  });
  const hasLycra = machines.some((m) => m.materials.some((x) => x.type === "Lycra"));
  const hasFilament = machines.some((m) => m.materials.some((x) => x.type === "Filament"));
  const sumMat = (type) => machines.reduce((s, m) => s + m.materials.filter((x) => x.type === type).reduce((a, x) => a + x.production, 0), 0);
  const sumExtra = (j) => machines.reduce((s, m) => {
    const yv = prodYarnValues(m.row)[j];
    if (!yv) return s;
    const pv = prodYarnPerShift(m.row, yv);
    return s + (Number.isFinite(pv) && pv > 0 ? num2(pv) : 0);
  }, 0);
  const mainTotal = Number(machines.reduce((s, m) => s + (Number.isFinite(m.main) ? m.main : 0), 0).toFixed(2));
  const extraTotals = yarnSpec.map((y, j) => Number(sumExtra(j).toFixed(2)));
  const yarnTotal = Number((mainTotal + extraTotals.reduce((s, v) => s + v, 0)).toFixed(2));
  const lycraTotal = hasLycra ? Number(sumMat("Lycra").toFixed(2)) : 0;
  const filamentTotal = hasFilament ? Number(sumMat("Filament").toFixed(2)) : 0;
  const grandTotal = Number((yarnTotal + lycraTotal + filamentTotal).toFixed(2));
  const share = (v) => grandTotal > 0 ? (v / grandTotal) * 100 : 0;

  const wb = window.XLSX.utils.book_new();

  // ---- Sheet 1: Machine Details ----
  const detailsHeader = ["M/C No", "Yarn Count (Ne)", "Stitch Length (mm)", "Dia (inch)", "Gauge", "Feeders", "RPM", "Needles Used", "Main Yarn Production (kg)"];
  yarnSpec.forEach((y) => detailsHeader.push(`${y.label} Production (kg)`));
  if (hasLycra) detailsHeader.push("Lycra Denier (D)", "Lycra Production (kg)");
  if (hasFilament) detailsHeader.push("Filament Denier (D)", "Filament Production (kg)");
  const detailsData = machines.map((m) => {
    const r = m.row;
    const vals = [r.machine ?? "", prodNum(r.count), prodNum(r.stitchLength), prodNum(r.dia), prodNum(r.gauge), prodNum(r.feeders), prodNum(r.rpm), prodNeedlesFor(r), Number.isFinite(m.main) && m.main > 0 ? m.main : ""];
    yarnSpec.forEach((y, j) => {
      const yv = prodYarnValues(r)[j];
      const pv = yv ? prodYarnPerShift(r, yv) : NaN;
      vals.push(Number.isFinite(pv) && pv > 0 ? num2(pv) : "");
    });
    if (hasLycra) vals.push(prodRowHasLycra(r) ? prodLycraDenierFor(r) : "", (() => { const pv = prodLycraPerShift(r); return prodRowHasLycra(r) && Number.isFinite(pv) && pv > 0 ? num2(pv) : ""; })());
    if (hasFilament) vals.push(prodRowHasFilament(r) ? prodFilamentDenierFor(r) : "", (() => { const pv = prodFilamentPerShift(r); return prodRowHasFilament(r) && Number.isFinite(pv) && pv > 0 ? num2(pv) : ""; })());
    return vals;
  });
  const detailsAoA = [
    ["ZBOM | MACHINE DETAILS"],
    ["Production input and output by machine"],
    [],
    detailsHeader,
    ...detailsData,
  ];
  const detailsWs = window.XLSX.utils.aoa_to_sheet(detailsAoA);
  detailsWs["!cols"] = [{ wch: 14 }, { wch: 15 }, { wch: 18 }, { wch: 13 }, { wch: 10 }, { wch: 12 }, { wch: 10 }, { wch: 15 }, { wch: 24 }, ...yarnSpec.map(() => ({ wch: 22 })), ...(hasLycra ? [{ wch: 17 }, { wch: 22 }] : []), ...(hasFilament ? [{ wch: 17 }, { wch: 22 }] : [])];
  detailsWs["!merges"] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: detailsHeader.length - 1 } }, { s: { r: 1, c: 0 }, e: { r: 1, c: detailsHeader.length - 1 } }];
  const detailsLastRow = 4 + detailsData.length;
  detailsWs["!autofilter"] = { ref: `A4:${String.fromCharCode(64 + detailsHeader.length)}${detailsLastRow}` };
  window.XLSX.utils.book_append_sheet(wb, detailsWs, "Machine Details");

  // ---- Sheet 2: Material-wise Yarn % ----
  const matAoA = [
    ["ZBOM | MATERIAL-WISE YARN %"],
    ["Each machine's material percentages are listed vertically for easy copy and comparison"],
    [],
    ["M/C No", "Material / Yarn Count", "Material Type", "Production (kg)", "Material % of M/C Total"],
  ];
  machines.forEach((m) => {
    m.materials.forEach((x) => matAoA.push([m.row.machine ?? "", x.label, x.type, x.production, x.pct]));
    if (m.materials.length) matAoA.push([m.row.machine ?? "", "M/C TOTAL", "", m.total, 100]);
  });
  const matLastDataRow = matAoA.length;
  matAoA.push([]);
  const noteRow = matAoA.length + 1;
  matAoA.push(["Note: Only materials with actual production data in the uploaded result are included. Add/enter Filament or other yarn production data in the source before a percentage can be calculated for those materials."]);
  const matWs = window.XLSX.utils.aoa_to_sheet(matAoA);
  matWs["!cols"] = [{ wch: 14 }, { wch: 25 }, { wch: 18 }, { wch: 20 }, { wch: 25 }];
  matWs["!merges"] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: 4 } }, { s: { r: 1, c: 0 }, e: { r: 1, c: 4 } }, { s: { r: noteRow - 1, c: 0 }, e: { r: noteRow - 1, c: 4 } }];
  matWs["!autofilter"] = { ref: `A4:E${matLastDataRow}` };
  window.XLSX.utils.book_append_sheet(wb, matWs, "Material-wise Yarn %");

  // ---- Sheet 3: Production Summary ----
  const sumAoA = [
    ["ZBOM | PRODUCTION SUMMARY"],
    [`${prodCalc.fabric} \u2022 Production report`],
    [],
    ["Production Overview"],
    ["Fabric Type", prodCalc.fabric],
    ["Shift Hours", prodCalc.shiftHours],
    ["Efficiency %", prodCalc.efficiency],
    ["Production Factor", prodFactor()],
    ["Total Machines", rows.length],
    ["Main Yarn Production (kg)", mainTotal],
  ];
  yarnSpec.forEach((y, j) => sumAoA.push([`${y.label} Production (kg)`, extraTotals[j]]));
  if (yarnSpec.length) sumAoA.push(["Total Yarn Production (kg)", yarnTotal]);
  if (hasLycra) sumAoA.push(["Lycra Production (kg)", lycraTotal]);
  if (hasFilament) sumAoA.push(["Filament Production (kg)", filamentTotal]);
  sumAoA.push(["Total Material Output (kg)", grandTotal]);
  if (grandTotal > 0) {
    sumAoA.push(["Main Yarn Share %", share(mainTotal)]);
    // Every material that feeds the total gets a share row, so the shares
    // always add up to 100% — including the extra yarns of a multi-yarn
    // fabric (a missing share row would leave the total unexplained).
    yarnSpec.forEach((y, j) => sumAoA.push([`${y.label} Share %`, share(extraTotals[j])]));
    if (hasLycra) sumAoA.push(["Lycra Share %", share(lycraTotal)]);
    if (hasFilament) sumAoA.push(["Filament Share %", share(filamentTotal)]);
  }
  const sumWs = window.XLSX.utils.aoa_to_sheet(sumAoA);
  sumWs["!cols"] = [{ wch: 35 }, { wch: 26 }];
  sumWs["!merges"] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: 1 } }, { s: { r: 1, c: 0 }, e: { r: 1, c: 1 } }];
  window.XLSX.utils.book_append_sheet(wb, sumWs, "Production Summary");

  const buf = window.XLSX.write(wb, { bookType: "xlsx", type: "array" });
  const safe = String(prodCalc.fabric).replace(/[^A-Za-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "Fabric";
  const date = new Date().toISOString().slice(0, 10);
  prodDownloadReportBlob(new Blob([buf], { type: prodXlsxMime() }), `ZBOM-Production-${safe}-${date}.xlsx`);
  showNotice(`Downloaded ${rows.length} machine${rows.length === 1 ? "" : "s"} for ${prodCalc.fabric} as Excel.`, "success");
}

// Download a Production report through the report styler (navy/blue
// professional design). Falls back to the plain file if styling fails.
async function prodDownloadReportBlob(blob, filename) {
  const styled = window.ZBOM_XLSX_STYLE && window.ZBOM_XLSX_STYLE.styleProductionReportBlob
    ? await window.ZBOM_XLSX_STYLE.styleProductionReportBlob(blob)
    : blob;
  const url = URL.createObjectURL(styled);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function prodFindColumn(headers, col) {
  const hs = headers.map((h) => String(h ?? "").trim().toLowerCase());
  for (const alias of col.match) {
    const i = hs.indexOf(alias);
    if (i >= 0) return i;
  }
  return -1;
}
// Columns ZBOM itself calculates and writes ("Production / Shift (kg)",
// "Lycra Production (kg)") are never treated as extra columns, and the
// "Total" row of a downloaded file is skipped silently — so a downloaded
// file can be uploaded again unchanged.
const PROD_COMPUTED_COLUMN_LABELS = ["production / shift (kg)", "lycra production (kg)", "filament production (kg)", "needles (used)"];
const PROD_LYCRA_DENIER_ALIASES = ["lycra denier (d)", "lycra denier", "denier"];
const PROD_FILAMENT_DENIER_ALIASES = ["filament denier (d)", "filament denier", "filament"];
const PROD_FILAMENT_SL_ALIASES = ["filament stitch length (mm)", "filament stitch length", "filament s/l"];
const PROD_LYCRA_SL_ALIASES = ["lycra stitch length (mm)", "lycra stitch length", "lycra s/l"];
const PROD_LYCRA_NEEDLES_ALIASES = ["lycra needles", "lycra needle", "lycra needle count", "lycra no of needles", "lycra total needles"];
const PROD_LYCRA_FEEDERS_ALIASES = ["lycra no of feeder", "lycra no. of feeder", "lycra feeders", "lycra feeder", "lycra no of feeders"];
const PROD_FILAMENT_NEEDLES_ALIASES = ["filament needles", "filament needle", "filament needle count", "filament no of needles", "filament total needles"];
const PROD_FILAMENT_FEEDERS_ALIASES = ["filament no of feeder", "filament no. of feeder", "filament feeders", "filament feeder", "filament no of feeders"];
function prodParseImport(workbook) {
  const sheetName = workbook.SheetNames.includes("Machines") ? "Machines" : workbook.SheetNames[0];
  const ws = workbook.Sheets[sheetName];
  if (!ws) return { rows: [], problems: [], missing: ["the file has no sheets"], columns: [] };
  const aoa = window.XLSX.utils.sheet_to_json(ws, { header: 1, defval: "", raw: true });
  if (!aoa.length) return { rows: [], problems: [], missing: ["the sheet is empty"], columns: [] };
  const headers = aoa[0].map((h) => String(h ?? "").trim());
  const colIndex = {};
  const missing = [];
  PROD_IMPORT_COLUMNS.forEach((col) => {
    const i = prodFindColumn(headers, col);
    if (i < 0) missing.push(col.label); else colIndex[col.key] = i;
  });
  // Needles is optional: a file may have a Needles column (typed counts) or
  // not (older templates). When it is there, Dia and Gauge may be blank.
  const needlesIdx = prodFindColumn(headers, PROD_NEEDLES_COLUMN);
  if (missing.length) return { rows: [], problems: [], missing, columns: [] };
  // The full column layout, in the order it was uploaded: the 7 input
  // columns (canonical labels) plus any extra columns the user added
  // (their own header text). Extra columns are never validated and have
  // no effect on the calculation — they are kept and returned on export.
  const knownLabels = new Set([...PROD_IMPORT_COLUMNS.flatMap((c) => [c.label.toLowerCase(), ...c.match]), PROD_NEEDLES_COLUMN.label.toLowerCase(), ...PROD_NEEDLES_COLUMN.match, PROD_NEEDLES_USED_COLUMN.label.toLowerCase(), ...PROD_NEEDLES_USED_COLUMN.match]);
  // Yarn columns for the current fabric (multi-yarn only): "<Label> Count
  // (Ne)" / "<Label> Denier (D)" + "<Label> Stitch Length (mm)" are
  // inputs, and "<Label> Production (kg)" is computed (ignored on import,
  // like the main Production column). They are never extra columns.
  const yarnSpec = (PROD_MULTI_YARN[prodCalc.fabric] || {}).extra || [];
  const yarnColIndex = yarnSpec.map(() => ({ count: -1, denier: -1, sl: -1 }));
  const yarnHeaderIdx = new Set();
  const yarnProductionLabels = new Set(yarnSpec.map((y) => `${y.label.toLowerCase()} production (kg)`));
  headers.forEach((h, i) => {
    const low = h.toLowerCase();
    yarnSpec.forEach((y, j) => {
      if (y.kind === "Denier") {
        if (low === `${y.label.toLowerCase()} denier (d)` || low === `${y.label.toLowerCase()} denier`) { yarnColIndex[j].denier = i; yarnHeaderIdx.add(i); }
      } else if (low === `${y.label.toLowerCase()} count (ne)` || low === `${y.label.toLowerCase()} count`) { yarnColIndex[j].count = i; yarnHeaderIdx.add(i); }
      if (low === `${y.label.toLowerCase()} stitch length (mm)` || low === `${y.label.toLowerCase()} stitch length` || low === `${y.label.toLowerCase()} s/l`) { yarnColIndex[j].sl = i; yarnHeaderIdx.add(i); }
    });
  });
  const columns = [];
  const extraCols = [];
  let denierIdx = -1;
  let filamentDenierIdx = -1;
  let filamentSlIdx = -1;
  let lycraSlIdx = -1;
  let lycraNeedlesIdx = -1;
  let lycraFeedersIdx = -1;
  let filamentNeedlesIdx = -1;
  let filamentFeedersIdx = -1;
  headers.forEach((h, i) => {
    const col = PROD_IMPORT_COLUMNS.find((c) => colIndex[c.key] === i);
    if (col) { columns.push({ key: col.key, label: col.label }); return; }
    if (i === needlesIdx) { columns.push({ key: PROD_NEEDLES_COLUMN.key, label: PROD_NEEDLES_COLUMN.label }); return; }
    const low = h.toLowerCase();
    if (yarnHeaderIdx.has(i) || yarnProductionLabels.has(low)) return;
    if (!low || PROD_COMPUTED_COLUMN_LABELS.includes(low) || knownLabels.has(low)) return;
    if (PROD_LYCRA_DENIER_ALIASES.includes(low)) { if (denierIdx < 0) denierIdx = i; return; }
    if (PROD_FILAMENT_DENIER_ALIASES.includes(low)) { if (filamentDenierIdx < 0) filamentDenierIdx = i; return; }
    if (PROD_FILAMENT_SL_ALIASES.includes(low)) { if (filamentSlIdx < 0) filamentSlIdx = i; return; }
    if (PROD_LYCRA_SL_ALIASES.includes(low)) { if (lycraSlIdx < 0) lycraSlIdx = i; return; }
    if (PROD_LYCRA_NEEDLES_ALIASES.includes(low)) { if (lycraNeedlesIdx < 0) lycraNeedlesIdx = i; return; }
    if (PROD_LYCRA_FEEDERS_ALIASES.includes(low)) { if (lycraFeedersIdx < 0) lycraFeedersIdx = i; return; }
    if (PROD_FILAMENT_NEEDLES_ALIASES.includes(low)) { if (filamentNeedlesIdx < 0) filamentNeedlesIdx = i; return; }
    if (PROD_FILAMENT_FEEDERS_ALIASES.includes(low)) { if (filamentFeedersIdx < 0) filamentFeedersIdx = i; return; }
    if (extraCols.some((e) => e.label.toLowerCase() === low)) return;
    columns.push({ key: null, label: h });
    extraCols.push({ label: h, index: i });
  });
  const rows = [], problems = [];
  for (let r = 1; r < aoa.length; r++) {
    const line = aoa[r];
    if (!line || line.every((v) => v === "" || v === null || v === undefined)) continue;
    const sheetRow = r + 1;
    const get = (key) => line[colIndex[key]];
    const rowProblems = [];
    const machine = get("machine");
    if (machine === "" || machine === null || machine === undefined) rowProblems.push("M/C No is missing");
    const vals = {};
    const needleVal = needlesIdx >= 0 ? prodNum(line[needlesIdx]) : NaN;
    const hasNeedles = Number.isFinite(needleVal) && needleVal > 0;
    if (hasNeedles) vals.needles = needleVal;
    ["count", "stitchLength", "feeders", "rpm"].forEach((key) => {
      const label = PROD_IMPORT_COLUMNS.find((c) => c.key === key).label;
      const v = prodNum(get(key));
      if (!Number.isFinite(v) || v <= 0) rowProblems.push(`${label} must be a number greater than 0`);
      else vals[key] = v;
    });
    // Dia and Gauge are only needed when no needle count is given — the
    // needles are worked out from them. With a needle count they may be blank.
    ["dia", "gauge"].forEach((key) => {
      const label = PROD_IMPORT_COLUMNS.find((c) => c.key === key).label;
      const v = prodNum(get(key));
      if (Number.isFinite(v) && v > 0) vals[key] = v;
      else if (!hasNeedles) rowProblems.push(`${label} must be a number greater than 0`);
    });
    const yarns = yarnSpec.map(() => ({}));
    let yarnSet = false;
    yarnSpec.forEach((y, j) => {
      const ci = yarnColIndex[j];
      const entry = yarns[j];
      if (ci.count >= 0 && line[ci.count] !== "" && line[ci.count] != null) {
        const v = prodNum(line[ci.count]);
        if (!Number.isFinite(v) || v <= 0) rowProblems.push(`${y.label} Count must be a number greater than 0`);
        else { entry.count = v; yarnSet = true; }
      }
      if (ci.denier >= 0 && line[ci.denier] !== "" && line[ci.denier] != null) {
        const v = prodNum(line[ci.denier]);
        if (!Number.isFinite(v) || v <= 0) rowProblems.push(`${y.label} Denier must be a number greater than 0`);
        else { entry.denier = v; yarnSet = true; }
      }
      if (ci.sl >= 0 && line[ci.sl] !== "" && line[ci.sl] != null) {
        const v = prodNum(line[ci.sl]);
        if (!Number.isFinite(v) || v <= 0) rowProblems.push(`${y.label} Stitch Length must be a number greater than 0`);
        else { entry.sl = v; yarnSet = true; }
      }
    });
    const filamentDenier = filamentDenierIdx >= 0 ? prodNum(line[filamentDenierIdx]) : NaN;
    const filamentSl = filamentSlIdx >= 0 ? prodNum(line[filamentSlIdx]) : NaN;
    if (filamentDenierIdx >= 0 && line[filamentDenierIdx] !== "" && line[filamentDenierIdx] != null && (!Number.isFinite(filamentDenier) || filamentDenier <= 0)) rowProblems.push("Filament Denier must be a number greater than 0");
    if (filamentSlIdx >= 0 && line[filamentSlIdx] !== "" && line[filamentSlIdx] != null && (!Number.isFinite(filamentSl) || filamentSl <= 0)) rowProblems.push("Filament Stitch Length must be a number greater than 0");
    const lycraSl = lycraSlIdx >= 0 ? prodNum(line[lycraSlIdx]) : NaN;
    const lycraNeedles = lycraNeedlesIdx >= 0 ? prodNum(line[lycraNeedlesIdx]) : NaN;
    const lycraFeeders = lycraFeedersIdx >= 0 ? prodNum(line[lycraFeedersIdx]) : NaN;
    const filamentNeedles = filamentNeedlesIdx >= 0 ? prodNum(line[filamentNeedlesIdx]) : NaN;
    const filamentFeeders = filamentFeedersIdx >= 0 ? prodNum(line[filamentFeedersIdx]) : NaN;
    if (lycraSlIdx >= 0 && line[lycraSlIdx] !== "" && line[lycraSlIdx] != null && (!Number.isFinite(lycraSl) || lycraSl <= 0)) rowProblems.push("Lycra Stitch Length must be a number greater than 0");
    if (lycraNeedlesIdx >= 0 && line[lycraNeedlesIdx] !== "" && line[lycraNeedlesIdx] != null && (!Number.isFinite(lycraNeedles) || lycraNeedles <= 0)) rowProblems.push("Lycra Needles must be a number greater than 0");
    if (lycraFeedersIdx >= 0 && line[lycraFeedersIdx] !== "" && line[lycraFeedersIdx] != null && (!Number.isFinite(lycraFeeders) || lycraFeeders <= 0)) rowProblems.push("Lycra No of Feeder must be a number greater than 0");
    if (filamentNeedlesIdx >= 0 && line[filamentNeedlesIdx] !== "" && line[filamentNeedlesIdx] != null && (!Number.isFinite(filamentNeedles) || filamentNeedles <= 0)) rowProblems.push("Filament Needles must be a number greater than 0");
    if (filamentFeedersIdx >= 0 && line[filamentFeedersIdx] !== "" && line[filamentFeedersIdx] != null && (!Number.isFinite(filamentFeeders) || filamentFeeders <= 0)) rowProblems.push("Filament No of Feeder must be a number greater than 0");
    // The Total row of a file ZBOM downloaded is not a machine.
    if (rowProblems.length && String(machine ?? "").trim().toLowerCase() === "total"
      && ["count", "stitchLength", "dia", "gauge", "feeders", "rpm"].every((key) => { const v = get(key); return v === "" || v === null || v === undefined; })
      && (needlesIdx < 0 || line[needlesIdx] === "" || line[needlesIdx] == null)
      && (denierIdx < 0 || line[denierIdx] === "" || line[denierIdx] == null)
      && (filamentDenierIdx < 0 || line[filamentDenierIdx] === "" || line[filamentDenierIdx] == null)
      && (filamentSlIdx < 0 || line[filamentSlIdx] === "" || line[filamentSlIdx] == null)
      && (lycraSlIdx < 0 || line[lycraSlIdx] === "" || line[lycraSlIdx] == null)
      && (lycraNeedlesIdx < 0 || line[lycraNeedlesIdx] === "" || line[lycraNeedlesIdx] == null)
      && (lycraFeedersIdx < 0 || line[lycraFeedersIdx] === "" || line[lycraFeedersIdx] == null)
      && (filamentNeedlesIdx < 0 || line[filamentNeedlesIdx] === "" || line[filamentNeedlesIdx] == null)
      && (filamentFeedersIdx < 0 || line[filamentFeedersIdx] === "" || line[filamentFeedersIdx] == null)) continue;
    if (rowProblems.length) { problems.push({ row: sheetRow, message: rowProblems.join("; ") }); continue; }
    const extra = {};
    extraCols.forEach(({ label, index }) => { const v = line[index]; if (v !== "" && v !== null && v !== undefined) extra[label] = v; });
    const lycraDenier = denierIdx >= 0 ? prodNum(line[denierIdx]) : NaN;
    rows.push({ machine: String(machine), count: vals.count, stitchLength: vals.stitchLength, dia: vals.dia ?? "", gauge: vals.gauge ?? "", feeders: vals.feeders, rpm: vals.rpm, ...(hasNeedles ? { needles: vals.needles } : {}), ...(Object.keys(extra).length ? { extra } : {}), ...(Number.isFinite(lycraDenier) && lycraDenier > 0 ? { lycraDenier } : {}), ...(Number.isFinite(lycraSl) && lycraSl > 0 ? { lycraSl } : {}), ...(Number.isFinite(lycraNeedles) && lycraNeedles > 0 ? { lycraNeedles } : {}), ...(Number.isFinite(lycraFeeders) && lycraFeeders > 0 ? { lycraFeeders } : {}), ...(Number.isFinite(filamentDenier) && filamentDenier > 0 ? { filamentDenier } : {}), ...(Number.isFinite(filamentSl) && filamentSl > 0 ? { filamentSl } : {}), ...(Number.isFinite(filamentNeedles) && filamentNeedles > 0 ? { filamentNeedles } : {}), ...(Number.isFinite(filamentFeeders) && filamentFeeders > 0 ? { filamentFeeders } : {}), ...(yarnSet ? { yarns } : {}) });
  }
  return { rows, problems, missing: [], columns };
}
function prodProblemsHtml(problems) {
  if (!problems.length) return "";
  const shown = problems.slice(0, 50);
  const more = problems.length - shown.length;
  return `<ul class="prod-import-problems">` + shown.map((p) => `<li>Row ${p.row}: ${prodEsc(p.message)}</li>`).join("") + `</ul>` + (more > 0 ? `<p class="prod-import-warn">…and ${more} more problem rows.</p>` : "");
}
async function prodHandleUpload(file) {
  const report = $("#prodImportReport");
  const quickReport = $("#prodQuickReport");
  const setReport = (html) => { if (report) report.innerHTML = html; if (quickReport) quickReport.innerHTML = html; };
  if (!file) return;
  if (!window.XLSX) { setReport(`<p class="prod-import-error">Excel support is not available in this version.</p>`); return; }
  try {
    const buf = await file.arrayBuffer();
    const wb = window.XLSX.read(buf, { type: "array" });
    const { rows, problems, missing, columns } = prodParseImport(wb);
    if (missing.length) {
      setReport(`<p class="prod-import-error">Could not import <b>${prodEsc(file.name)}</b> — missing column${missing.length === 1 ? "" : "s"}: ${missing.map(prodEsc).join(", ")}. Please use the downloaded template.</p>`);
      showNotice("Import failed — a required column is missing. See the Input Name panel.", "warning");
      return;
    }
    if (!rows.length) {
      setReport(`<p class="prod-import-error">No valid machine rows found in <b>${prodEsc(file.name)}</b>${problems.length ? ` (${problems.length} row${problems.length === 1 ? "" : "s"} had problems)` : " — the file has no filled machine rows yet"}. Fill the template (one machine per row, starting at row 2) and upload it again.</p>` + prodProblemsHtml(problems));
      showNotice("Import failed — no valid machine rows found.", "warning");
      return;
    }
    prodCalc.rows[prodCalc.fabric] = rows;
    if (!prodCalc.columns) prodCalc.columns = {};
    prodCalc.columns[prodCalc.fabric] = columns;
    // The extra belongs to the machines that carry it: the flag follows
    // the uploaded list, so a file with no Filament anywhere switches
    // Filament off for this fabric instead of leaving it on.
    if (!prodCalc.extras) prodCalc.extras = {};
    const uploadedExtras = prodCalc.extras[prodCalc.fabric] || {};
    uploadedExtras.lycra = rows.some((r) => ["lycraDenier", "lycraSl", "lycraNeedles", "lycraFeeders"].some((k) => Number.isFinite(prodNum(r[k])) && prodNum(r[k]) > 0));
    uploadedExtras.filament = rows.some((r) => ["filamentDenier", "filamentSl", "filamentNeedles", "filamentFeeders"].some((k) => Number.isFinite(prodNum(r[k])) && prodNum(r[k]) > 0));
    prodCalc.extras[prodCalc.fabric] = uploadedExtras;
    saveProdCalc();
    prodRenderExtraToggles();
    renderProdTable();
    const extraNames = (columns || []).filter((c) => !c.key).map((c) => c.label);
    const ok = `<p class="prod-import-ok">Imported <b>${rows.length}</b> machine${rows.length === 1 ? "" : "s"} into <b>${prodEsc(prodCalc.fabric)}</b> from <b>${prodEsc(file.name)}</b>${extraNames.length ? ` — kept ${extraNames.length} extra column${extraNames.length === 1 ? "" : "s"} (${extraNames.map(prodEsc).join(", ")}), they will be returned in the download.` : "."}</p>`;
    const bad = problems.length
      ? `<p class="prod-import-warn">${problems.length} row${problems.length === 1 ? "" : "s"} had problems and were skipped:</p>` + prodProblemsHtml(problems)
      : `<p class="prod-import-ok">All rows were valid.</p>`;
    setReport(ok + bad);
    showNotice(`Imported ${rows.length} machines into ${prodCalc.fabric}${problems.length ? ` — ${problems.length} rows skipped, see the Input Name panel.` : "."}`, problems.length ? "warning" : "success");
    // After a successful upload the Ready Production Calculation file
    // download appears below the table.
    prodMarkInputGiven();
  } catch (e) {
    setReport(`<p class="prod-import-error">Could not read <b>${prodEsc(file.name)}</b> — the file may be damaged or not an Excel file.</p>`);
    showNotice("Import failed — the file could not be read.", "warning");
  }
}

// ---- Fabric Yarn Calculation (Circular Knitting) ----
// Formulae from the user's Yarn_Consumption_Fleece.xlsx (sheet "Sheet1").
// Four fleece blocks from that file, plus the three fleece types from
// FLEECE_YARN___CALCULATION.xlsx (Fleece, Two Thread Fleece, Three Thread
// Fleece); each yarn row has a Count Type, Yarn label, Yarn Count
// (Ne, denier, or Lycra), a Cotton/Poly/Others composition, Feeder and
// Stitch Length. Ratio = Stitch Length x Feeder / Yarn Count; for denier
// yarns Ratio = Denier x Feeder x Stitch Length / 5315; for Lycra the count
// is 5315 / denier. Consuming % = Ratio / sum(Ratio) x 100.
// Individual composition = Consuming % x yarn composition; Fabric Composition
// sums those per fibre; Yarn Qty = Fabric Qty x Consuming %.
// Other circular knitting fabrics can be added below (same formula, own yarn
// rows, up to 8 yarns); everything persists in localStorage.
// <YD-STRIPE-ENGINE>
// YD Stripe Calculator engine (ZBOM 1.0.34) — pure functions, no DOM.
// Canonical source. Inlined verbatim into desktop-client/renderer/renderer.js
// and web/renderer.js between // <YD-STRIPE-ENGINE> markers (see
// extract-yd-stripe-engine.mjs). Written ES5 on purpose so the same text
// works in both renderers; the two inlined copies are verified byte-identical.
//
// FORMULA (derived from first principles + the existing Production/Yarn
// Calculation code — full derivation in ~/workspace/zbom/yd-stripe-notes.md):
//   One yarn's weight share is proportional to (courses it knits) x (yarn
//   length per course) x (linear density). Yarn length per course is
//   proportional to stitch length; linear density tex = 590.5 x ply / Ne
//   for a count written "Ne/ply" (denier yarns: tex = denier / 9).
//   So weight factor w_i = Course_i x tex_i x SL_i, and:
//     Yarn %_i = w_i / sum(w) x 100
//     Kgs_i    = Yarn %_i x Total Kgs / 100
//   This is the SAME physics the Fabric Yarn Calculation already uses:
//   fleeceYarnRatio = SL x Feeder / Count for Ne yarns (ratio ~ SL x Feeder
//   x tex / 590.5) and Denier x Feeder x SL / 5315 for denier yarns
//   (5315 / 9 = 590.56 ~ 590.5). Here "Course / MM" plays the role of
//   Feeder: the number of courses knitted with that yarn.
//   Stitch length: when it is the same for every yarn (the normal YD
//   stripe case — one fabric, one machine), SL cancels out of the ratio,
//   so Course + Count alone determine the percentage. There is NO top-level
//   common stitch length field (removed in 1.0.34 — it served no purpose,
//   since a common SL cancels). Each row has an optional per-yarn Stitch
//   Length: blank means the baseline (1) — leave it blank unless that yarn
//   runs at a different stitch length. A per-yarn value is used as entered
//   against blank = 1, so if one yarn differs, enter its stitch length;
//   for an exact result when the other yarns share a known stitch length,
//   enter that value in their rows too. No stitch-length value is ever
//   invented: with no SL given anywhere, SL = 1 for every yarn, which is
//   exactly the Course x tex case.
//   Displayed % and Kgs are largest-remainder rounded (the same method as
//   fleeceRoundToSum) so the shown % adds to exactly 100.00 and the shown
//   Kgs add to exactly Total Kgs.
//
//   Color Name is OPTIONAL (1.0.34): a row with Yarn Count + Course / MM
//   and no color calculates normally. Duplicate = identical Yarn Count
//   (same tex) + identical Color (case-insensitive, trimmed) on two used
//   rows — blank counts as a value, so 30/1 with no color twice IS a
//   duplicate, while 30/1 White vs 30/1 with no color is NOT.
//   Top common-count field (1.0.34, fixed 1.0.35, REMOVED 1.0.39 on the
//   user's order): a top-level field that filled every row's Yarn Count
//   below. Removed — each row's own Yarn Count drives its % / Kgs; there
//   is no fill-down any more.
//
//   Row types (1.0.36): each row has a type — "yarn" (Count as Ne/ply),
//   "lycra" (Count as denier, button default 40D) or "filament" (Count as
//   denier, NO default — the user must type it). Mirrors the Yarn
//   Calculation, where yarn rows have a kind ("Ne" / "Denier" / "Lycra")
//   and the Lycra / Filament buttons add a denier row (Lycra 40D, SL
//   0.75; Filament 75D, SL 2.75 — the 3 Thread Fleece binder). Difference:
//   Fabric Yarn Calculation's buttons TOGGLE a single row; YD Stripe's ADD a row
//   on every click, because a stripe can hold two Lycra stripes. The
//   Duplicate = same tex + same Type + same Color.
const YD_TEX_PER_NE = 590.5;
const YD_ROWS_INITIAL = 5;
const YD_ROWS_MAX = 50;

function ydNum(value) {
  if (value === null || value === undefined || value === "") return NaN;
  var n = Number(value);
  return Number.isFinite(n) ? n : NaN;
}

function ydTrim(value) {
  return String(value === null || value === undefined ? "" : value).trim();
}

// Parse a yarn count. Accepted: "30/1" or "30 / 1" (Ne/ply), "30" (Ne,
// ply 1), "40D" / "40 D" (denier). Returns { ok, kind, ne, ply, denier,
// tex, error }.
function ydParseCount(text) {
  var raw = ydTrim(text);
  if (!raw) return { ok: false, error: "Yarn Count is missing." };
  var denier = raw.match(/^(\d+(?:\.\d+)?)\s*d$/i);
  if (denier) {
    var d = Number(denier[1]);
    if (!(d > 0)) return { ok: false, error: "Denier must be greater than 0." };
    return { ok: true, kind: "Denier", ne: 5315 / d, ply: 1, denier: d, tex: d / 9, error: "" };
  }
  var nePly = raw.match(/^(\d+(?:\.\d+)?)\s*\/\s*(\d+)$/);
  if (nePly) {
    var ne = Number(nePly[1]);
    var ply = Number(nePly[2]);
    if (!(ne > 0)) return { ok: false, error: "Yarn Count must be greater than 0." };
    if (!(ply >= 1) || Math.floor(ply) !== ply) return { ok: false, error: "Ply must be a whole number of 1 or more." };
    return { ok: true, kind: "Ne", ne: ne, ply: ply, denier: null, tex: (YD_TEX_PER_NE * ply) / ne, error: "" };
  }
  var plain = raw.match(/^(\d+(?:\.\d+)?)$/);
  if (plain) {
    var ne2 = Number(plain[1]);
    if (!(ne2 > 0)) return { ok: false, error: "Yarn Count must be greater than 0." };
    return { ok: true, kind: "Ne", ne: ne2, ply: 1, denier: null, tex: YD_TEX_PER_NE / ne2, error: "" };
  }
  return { ok: false, error: "Invalid Yarn Count — use Ne/ply (e.g. 30/1), Ne (e.g. 30) or denier (e.g. 40D)." };
}

// Row types (1.0.36) — mirrors the Fabric Yarn Calculation, where each yarn row
// has a kind ("Ne" / "Denier" / "Lycra") and the Lycra / Filament buttons
// add a denier row. A stripe row is a normal "yarn" (Count as Ne/ply),
// a "lycra" row (Count as denier, button default 40D — the project's
// Lycra convention) or a "filament" row (Count as denier, NO default —
// the user must type it; blank denier = incomplete row). tex for denier
// rows is denier / 9, exactly as for normal yarns, so Lycra / Filament
// rows take part in Yarn % and Kgs like any other row.
// Difference from Fabric Yarn Calculation: there the Lycra / Filament buttons
// TOGGLE a single row (remove it if present); here they ADD a row on every
// click, because a stripe can hold two Lycra stripes (e.g. two colours) —
// and the duplicate test needs two identical 40D Lycra rows to exist.
// The row's kind is set at creation by the button used; remove the row
// with its ✕ to change it.
function ydRowType(row) {
  var t = row && row.type;
  return (t === "lycra" || t === "filament") ? t : "yarn";
}
function ydTypeLabel(type) {
  return type === "lycra" ? "Lycra" : type === "filament" ? "Filament" : "Yarn";
}

// Parse a count for a row of the given type. Yarn rows take Ne counts
// only ("30/1", "30"); Lycra / Filament rows take denier counts only
// ("40D", or a bare number which means denier for these rows). Returns
// the same shape as ydParseCount.
function ydParseCountFor(text, type) {
  var raw = ydTrim(text);
  if (!raw) return { ok: false, error: "Yarn Count is missing." };
  if (type === "lycra" || type === "filament") {
    var label = type === "lycra" ? "Lycra" : "Filament";
    var denier = raw.match(/^(\d+(?:\.\d+)?)\s*d?$/i);
    if (denier) {
      var d = Number(denier[1]);
      if (!(d > 0)) return { ok: false, error: "Denier must be greater than 0." };
      return { ok: true, kind: "Denier", ne: 5315 / d, ply: 1, denier: d, tex: d / 9, error: "" };
    }
    return { ok: false, error: "A " + label + " row takes a denier count (e.g. 40D)." };
  }
  var p = ydParseCount(raw);
  if (!p.ok) return p;
  if (p.kind === "Denier") return { ok: false, error: "A denier count (" + raw + ") belongs on a Lycra / Filament row — use the Lycra / Filament buttons below." };
  return p;
}

// Largest-remainder rounding to 2 decimals: the returned values add up to
// exactly `target` (same method as fleeceRoundToSum in the renderers).
function ydRoundToSum(values, target) {
  var cents = values.map(function (v) { return Math.floor(v * 100 + 1e-9); });
  var left = Math.round(target * 100) - cents.reduce(function (s, c) { return s + c; }, 0);
  var order = values.map(function (v, i) { return { i: i, rem: v * 100 - cents[i] }; })
    .sort(function (a, b) { return b.rem - a.rem || a.i - b.i; });
  for (var k = 0; k < order.length && left > 0; k += 1) { cents[order[k].i] += 1; left -= 1; }
  for (var k2 = order.length - 1; k2 >= 0 && left < 0; k2 -= 1) { cents[order[k2].i] -= 1; left += 1; }
  return cents.map(function (c) { return c / 100; });
}

function ydEmptyState() {
  var rows = [];
  for (var i = 0; i < YD_ROWS_INITIAL; i += 1) {
    rows.push({ count: "", color: "", course: "", sl: "", type: "yarn" });
  }
  return { totalKgs: "", rows: rows };
}

// The top common-count field (1.0.34, fixed 1.0.35) was REMOVED in 1.0.39
// on the user's order — each row's own Yarn Count drives its % / Kgs.

// Compute the whole table. `state` = { totalKgs, rows } where a
// row is { count, color, course, sl } (all raw user strings).
// Color is OPTIONAL (1.0.34). A row is "used" when it has a Course / MM or
// a Color Name — a Yarn Count or Stitch Length on its own does not make a
// row used, so a row with only a count never raises "missing course" errors.
// Returns { rows, totalPct, totalKgs, errors, valid, canExport }.
function ydCompute(state) {
  var totalKgs = ydNum(state && state.totalKgs);
  var inputRows = (state && Array.isArray(state.rows)) ? state.rows : [];
  var errors = [];
  if (!Number.isFinite(totalKgs) || totalKgs <= 0) {
    errors.push("Enter Total Kgs (must be greater than 0).");
  }
  var rows = inputRows.map(function (r, i) {
    var label = "Yarn " + (i + 1);
    var type = ydRowType(r);
    var countText = ydTrim(r && r.count);
    var color = ydTrim(r && r.color);
    var courseText = ydTrim(r && r.course);
    var slText = ydTrim(r && r.sl);
    // Color is optional: a row counts as used by Course / MM or Color Name.
    // (Count / Stitch Length alone never make a row used — a row with only
    // a count and no course is just an empty stripe, not an error.)
    var used = courseText !== "" || color !== "";
    // 1.0.36: the count is parsed for the row's type — yarn rows take Ne
    // counts only, Lycra / Filament rows take denier counts only (a bare
    // number on those rows means denier).
    var parsed = countText ? ydParseCountFor(countText, type) : null;
    var course = courseText ? ydNum(courseText) : NaN;
    var sl = slText ? ydNum(slText) : NaN;
    var rowErrors = [];
    if (used) {
      if (!countText) rowErrors.push(label + ": Yarn Count is missing.");
      else if (!parsed.ok) rowErrors.push(label + ": " + parsed.error);
      if (!courseText) rowErrors.push(label + ": Course / MM is missing.");
      else if (!Number.isFinite(course) || course <= 0) rowErrors.push(label + ": Course / MM must be greater than 0.");
      if (slText !== "" && (!Number.isFinite(sl) || sl <= 0)) rowErrors.push(label + ": Stitch Length must be greater than 0, or left blank.");
    }
    var tex = parsed && parsed.ok ? parsed.tex : NaN;
    // No common stitch length (removed in 1.0.34): a blank per-yarn SL is
    // the baseline 1 — stitch length cancels when it is the same for every
    // yarn. A per-yarn value is used as entered against blank = 1.
    var effSl = Number.isFinite(sl) && sl > 0 ? sl : 1;
    var weight = (parsed && parsed.ok && Number.isFinite(course) && course > 0)
      ? course * tex * effSl : NaN;
    return {
      index: i, label: label, type: type, count: countText, color: color,
      course: courseText, sl: slText, used: used, tex: tex,
      denier: parsed && parsed.ok && parsed.kind === "Denier" ? parsed.denier : NaN,
      weight: weight, pctExact: NaN, pct: NaN, kgsExact: NaN, kgs: NaN,
      errors: rowErrors
    };
  });
  // Duplicate = identical Yarn Count (same tex) + identical Type +
  // identical Color (case-insensitive, trimmed) on two used rows. Blank
  // counts as a value: 30/1 with no color twice IS a duplicate; 30/1
  // White vs 30/1 with no color is NOT. 40D Lycra and 40D Filament have
  // the same tex but different types, so they are NOT duplicates of each
  // other — and neither duplicates a 30/1 yarn. The file itself has 30/1
  // Blue and 40/1 Blue — different tex, so NOT a duplicate.
  var seen = {};
  rows.forEach(function (r) {
    if (!r.used || !Number.isFinite(r.tex)) return;
    var key = r.tex.toFixed(4) + "|" + r.type + "|" + r.color.toLowerCase();
    if (seen[key] !== undefined) {
      var colorDesc = r.color ? "Color (" + r.color + ")" : "no Color";
      var typeDesc = r.type === "yarn" ? "Yarn Count" : ydTypeLabel(r.type) + " count";
      var msg = r.label + ": duplicate yarn — same " + typeDesc + " (" + r.count + ") and " + colorDesc + " as " + rows[seen[key]].label + ".";
      r.errors.push(msg);
      rows[seen[key]].errors.push(rows[seen[key]].label + ": duplicate yarn — same " + typeDesc + " (" + rows[seen[key]].count + ") and " + colorDesc + " as " + r.label + ".");
    } else {
      seen[key] = r.index;
    }
  });
  var usedCount = rows.filter(function (r) { return r.used; }).length;
  if (usedCount === 0) errors.push("Add at least one yarn (Yarn Count and Course / MM).");
  rows.forEach(function (r) { errors.push.apply(errors, r.errors); });
  var computable = rows.filter(function (r) { return Number.isFinite(r.weight) && r.weight > 0; });
  var totalWeight = computable.reduce(function (s, r) { return s + r.weight; }, 0);
  if (usedCount > 0 && computable.length === 0) {
    errors.push("Enter a valid Yarn Count and Course / MM for at least one yarn.");
  }
  var totalPct = NaN;
  var totalKgsShown = NaN;
  if (totalWeight > 0) {
    computable.forEach(function (r) { r.pctExact = (r.weight / totalWeight) * 100; });
    var pcts = ydRoundToSum(computable.map(function (r) { return r.pctExact; }), 100);
    computable.forEach(function (r, k) { r.pct = pcts[k]; });
    // The displayed values are 2dp; round the total the same way so a
    // floating-point sum (99.99999999999999) never leaks into the UI.
    totalPct = Math.round(computable.reduce(function (s, r) { return s + r.pct; }, 0) * 100) / 100;
    if (Number.isFinite(totalKgs) && totalKgs > 0) {
      computable.forEach(function (r) { r.kgsExact = (r.pctExact / 100) * totalKgs; });
      var targetKgs = Math.round(totalKgs * 100) / 100;
      var kgss = ydRoundToSum(computable.map(function (r) { return r.kgsExact; }), targetKgs);
      computable.forEach(function (r, k) { r.kgs = kgss[k]; });
      totalKgsShown = Math.round(computable.reduce(function (s, r) { return s + r.kgs; }, 0) * 100) / 100;
    }
  }
  return {
    rows: rows, totalPct: totalPct, totalKgs: totalKgsShown,
    errors: errors, valid: errors.length === 0, canExport: errors.length === 0 && computable.length > 0
  };
}

// Rows for the Excel export (values only, no formulas).
// 1.0.36: a Type column (Yarn / Lycra / Filament) after Material; the
// Yarn Count of a Lycra / Filament row is shown as denier with the "D"
// suffix (a row typed as bare "40" exports as "40D").
function ydExportRows(result, totalKgs) {
  var header = ["Material", "Type", "Yarn Count", "Color Name", "Course / MM", "Stitch Length (mm)", "Yarn %", "Kgs"];
  var body = result.rows.filter(function (r) { return r.used; }).map(function (r) {
    var countDisplay = (r.type === "lycra" || r.type === "filament") && Number.isFinite(r.denier)
      ? (r.denier + "D") : r.count;
    return [
      r.label, ydTypeLabel(r.type), countDisplay, r.color,
      r.course === "" ? "" : ydNum(r.course),
      r.sl === "" ? "" : ydNum(r.sl),
      Number.isFinite(r.pct) ? r.pct : "",
      Number.isFinite(r.kgs) ? r.kgs : ""
    ];
  });
  var totalRow = ["Total", "", "", "", "", "",
    Number.isFinite(result.totalPct) ? Math.round(result.totalPct * 100) / 100 : "",
    Number.isFinite(result.totalKgs) ? Math.round(result.totalKgs * 100) / 100 : ""];
  return { header: header, rows: body, totalRow: totalRow, totalKgs: totalKgs };
}
// </YD-STRIPE-ENGINE>

// ---- YD Stripe Calculator (1.0.34) ----
// Web is session-only: nothing is persisted (desktop keeps the entries in
// localStorage like the Fabric Yarn Calculation).
let ydStripeState = null;
function ydLoadState() {
  if (!ydStripeState) ydStripeState = ydEmptyState();
  return ydStripeState;
}
function ydSaveState() {}
function ydEsc(value) {
  return String(value ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
function renderYdStripeCalculator() {
  const state = ydLoadState();
  const totalInput = $("#ydTotalKgs");
  if (totalInput) totalInput.value = state.totalKgs ?? "";
  const body = $("#ydStripeBody");
  if (body) {
    // 1.0.36: a Type column (badge) shows whether the row is a Yarn, a
    // Lycra or a Filament row — the type is set at creation by the button
    // used (+ Add Yarn / Lycra / Filament). Denier rows take a denier
    // count (placeholder "Denier"); yarn rows take Ne ("e.g. 30/1").
    body.innerHTML = state.rows.map((r, i) => `<tr data-yarn="${i}">
      <td class="yd-material">Yarn ${i + 1}</td>
      <td class="yd-type"><span class="yd-type-badge yd-type-${ydRowType(r)}">${ydTypeLabel(ydRowType(r))}</span></td>
      <td><input data-field="count" value="${ydEsc(r.count ?? "")}" placeholder="${ydRowType(r) === "yarn" ? "e.g. 30/1" : "Denier"}" aria-label="Yarn Count"></td>
      <td><input data-field="color" value="${ydEsc(r.color ?? "")}" placeholder="Optional" aria-label="Color Name (optional)"></td>
      <td><input data-field="course" type="number" min="0" step="any" value="${ydEsc(r.course ?? "")}" placeholder="Course / MM" aria-label="Course / MM"></td>
      <td><input data-field="sl" type="number" min="0" step="any" value="${ydEsc(r.sl ?? "")}" placeholder="Optional" aria-label="Stitch Length (mm)"></td>
      <td class="yd-calc" data-pct="${i}">—</td>
      <td class="yd-calc" data-kgs="${i}">—</td>
      <td><button type="button" class="secondary yd-remove-yarn" data-remove-yarn="${i}" title="Remove yarn" ${state.rows.length <= 1 ? "disabled" : ""}>✕</button></td>
    </tr>`).join("");
  }
  ydRecalc();
}
// Updates only the calculated cells — never rebuilds the inputs, so typing
// in a row never loses focus (same pattern as fleeceRecalcMain).
function ydRecalc() {
  const state = ydLoadState();
  const result = ydCompute(state);
  result.rows.forEach((r, i) => {
    const pctEl = document.querySelector(`#ydStripeBody [data-pct="${i}"]`);
    if (pctEl) pctEl.textContent = Number.isFinite(r.pct) ? r.pct.toFixed(2) : "—";
    const kgsEl = document.querySelector(`#ydStripeBody [data-kgs="${i}"]`);
    if (kgsEl) kgsEl.textContent = Number.isFinite(r.kgs) ? r.kgs.toFixed(2) : "—";
    const rowEl = document.querySelector(`#ydStripeBody tr[data-yarn="${i}"]`);
    if (rowEl) rowEl.classList.toggle("yd-row-error", r.errors.length > 0);
  });
  const pctTotal = $("#ydTotalPct");
  if (pctTotal) pctTotal.textContent = Number.isFinite(result.totalPct) ? result.totalPct.toFixed(2) : "—";
  const kgsTotal = $("#ydTotalKgsResult");
  if (kgsTotal) kgsTotal.textContent = Number.isFinite(result.totalKgs) ? result.totalKgs.toFixed(2) : "—";
  const box = $("#ydValidation");
  if (box) {
    if (result.errors.length === 0) { box.classList.add("hidden"); box.innerHTML = ""; }
    else {
      box.classList.remove("hidden");
      box.innerHTML = "<b>Please fix the following before exporting:</b><ul>" + result.errors.map((e) => "<li>" + ydEsc(e) + "</li>").join("") + "</ul>";
    }
  }
  const exportBtn = $("#ydDownloadExcelBtn");
  if (exportBtn) {
    exportBtn.disabled = !result.canExport;
    exportBtn.title = result.canExport ? "" : "Fix the errors above to export.";
  }
  const addBtn = $("#ydAddYarn");
  if (addBtn) addBtn.disabled = state.rows.length >= YD_ROWS_MAX;
  const addLycraBtn = $("#ydAddLycra");
  if (addLycraBtn) addLycraBtn.disabled = state.rows.length >= YD_ROWS_MAX;
  const addFilamentBtn = $("#ydAddFilament");
  if (addFilamentBtn) addFilamentBtn.disabled = state.rows.length >= YD_ROWS_MAX;
}
function ydAddRow() {
  const state = ydLoadState();
  if (state.rows.length >= YD_ROWS_MAX) return;
  // A new row starts blank (1.0.39: the top common-count fill-down was
  // removed — each row's own Yarn Count drives its % / Kgs). Count alone
  // never makes a row "used", so this raises no validation errors.
  state.rows.push({ count: "", color: "", course: "", sl: "", type: "yarn" });
  ydSaveState();
  renderYdStripeCalculator();
  const last = document.querySelector(`#ydStripeBody tr[data-yarn="${state.rows.length - 1}"] input[data-field="count"]`);
  if (last) last.focus();
}
// Add a Lycra / Filament row (1.0.36) — mirrors the Fabric Yarn Calculation's
// Lycra / Filament buttons (same secondary style, same placement next to
// + Add Yarn). Lycra starts at 40D, the project's Lycra convention;
// Filament has NO default denier — the user must type it (blank denier
// is flagged by validation once the row is used). Unlike Yarn
// Calculation's buttons, which TOGGLE a single row, these ADD a row on
// every click — a stripe can hold two Lycra stripes.
function ydAddTypedRow(type) {
  const state = ydLoadState();
  if (state.rows.length >= YD_ROWS_MAX) return;
  if (type !== "lycra" && type !== "filament") return;
  state.rows.push({ count: type === "lycra" ? "40D" : "", color: "", course: "", sl: "", type: type });
  ydSaveState();
  renderYdStripeCalculator();
  const last = document.querySelector(`#ydStripeBody tr[data-yarn="${state.rows.length - 1}"] input[data-field="count"]`);
  if (last) last.focus();
}
function ydRemoveRow(index) {
  const state = ydLoadState();
  if (state.rows.length <= 1) return;
  if (index < 0 || index >= state.rows.length) return;
  state.rows.splice(index, 1);
  ydSaveState();
  renderYdStripeCalculator();
}
function ydReset() {
  ydStripeState = ydEmptyState();
  ydSaveState();
  renderYdStripeCalculator();
}
async function ydDownloadExcel() {
  const state = ydLoadState();
  const result = ydCompute(state);
  if (!result.canExport) { showNotice("Fix the errors above before exporting.", "warning"); return; }
  const note = document.getElementById("ydExportNote");
  if (!window.XLSX) { if (note) note.textContent = "Excel support is not available in this version."; return; }
  const exp = ydExportRows(result, ydNum(state.totalKgs));
  const d = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  const dateStr = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const sheet = [
    ["YD Stripe Calculator"],
    ["Total Kgs", exp.totalKgs],
    ["Date", dateStr],
    [],
    exp.header,
    ...exp.rows,
    exp.totalRow,
    [],
    ["Formula: Yarn % = (Course / MM x tex x Stitch Length) / sum(Course / MM x tex x Stitch Length) x 100; tex = 590.5 x ply / Ne (denier / 9 for denier yarns)."],
    ["Stitch Length cancels out when it is the same for every yarn — enter a per-yarn value only if a yarn runs at a different stitch length."],
    ["Lycra rows start at 40D (change the denier by hand); Filament rows need a denier typed in. The Type column shows Yarn / Lycra / Filament."],
    ["Totals are rounded so Yarn % adds to exactly 100.00 and Kgs add to exactly Total Kgs."],
  ];
  const wb = window.XLSX.utils.book_new();
  const ws = window.XLSX.utils.aoa_to_sheet(sheet);
  ws["!cols"] = [{ wch: 12 }, { wch: 10 }, { wch: 12 }, { wch: 14 }, { wch: 12 }, { wch: 18 }, { wch: 10 }, { wch: 12 }];
  window.XLSX.utils.book_append_sheet(wb, ws, "YD Stripe Calculator");
  const readme = window.XLSX.utils.aoa_to_sheet([
    ["How to use this file"],
    ["Values only — no formulas. Yellow cells in the app are the inputs; blue cells are calculated."],
    ["Yarn % and Kgs are calculated automatically from Yarn Count, Course / MM and Stitch Length (Color Name is optional)."],
    ["Lycra rows start at 40D (change the denier by hand); Filament rows need a denier typed in."],
  ]);
  readme["!cols"] = [{ wch: 100 }];
  window.XLSX.utils.book_append_sheet(wb, readme, "Read Me");
  const buf = window.XLSX.write(wb, { bookType: "xlsx", type: "array" });
  await fleeceDownloadBlob(new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), `ZBOM-YD-Stripe-Calculator-${dateStr}.xlsx`);
  if (note) { note.textContent = "Excel downloaded."; setTimeout(() => { note.textContent = ""; }, 3000); }
}


// Machine Profile renderer (web, 1.0.33). Same as the desktop renderer
// except escapeHtmlLocal (the desktop global escapeHtml does not exist on web).
// filters (Type / Dia / Brand / Model / Floor — option lists come from
// the data, so a new value added via Add/Edit appears automatically),
// a dashboard of live counts (click a count to filter), a clickable
// machine list, a full detail view (all 21 file fields + Status +
// Remarks), Add/Edit/Delete for Master User / Admin, Import (merge by
// Work Center) / Export, and a Machine Requirement Calculator section
// (Required KG + Dia + fabric inputs -> matching machines, required
// machine count, estimated days, shortage/extra).
// Machine Status comes from the source file (column V, "M/C Status"):
// blank = Active; a value (e.g. "Electrical Problem from- 01.11.2025")
// means Inactive, with the reason and the date production stopped.
// The detail page shows the reason and the stopped-since date.
// Capacity has NO time basis in the source file: the calculator shows
// the listed capacity as "Kg (as listed in profile)" for Circular
// Knitting and "Pcs (as listed in profile)" for Flat Knitting, AND the
// formula capacity (kg/day) from the Production formula; required count
// and days use the FORMULA capacity only.
// Listed capacity unit (1.0.45) follows the department: Flat Knitting
// machines count pieces (collar/cuff), Circular Knitting counts kg.
// The source file's column R stays "Machine Capacity (Kg)"; only the
// display unit changes — the numbers never change.
function mcpCapacityUnit(department) {
  return department === "Flat Knitting" ? "Pcs" : "Kg";
}

async function refreshMachineProfileState() {
  try {
    if (typeof window.erp.getMachineProfileState === "function") {
      state.machineProfile = await window.erp.getMachineProfileState({ scope: state.machineProfileScope || null });
    } else {
      state.machineProfile = { ok: false, masterReady: false, canUpload: false, canEdit: false, canDownload: false, total: 0 };
    }
    renderMachineProfileState();
    if (state.machineProfile?.ok !== false) {
      await loadMachineProfileMachines();
    }
  } catch (error) {
    showNotice(`Machine Profile status could not load: ${error.message}`, "warning");
  }
}

function renderMachineProfileState() {
  const mp = state.machineProfile || {};
  const metaEl = $("#machineProfileMeta");
  if (metaEl) {
    metaEl.textContent = mp.masterReady
      ? `${mp.sourceFile || mp.masterFile || "Machine Profile.xlsx"}${mp.masterUpdatedAt ? ` · ${formatDate(mp.masterUpdatedAt)}` : ""}`
      : "Seed data — upload a Machine Profile file to replace it";
  }
  const countsEl = $("#machineProfileCounts");
  if (countsEl) countsEl.textContent = mp.total ? `${Number(mp.total).toLocaleString()} machines` : "";
  const uploadBtn = $("#uploadMachineProfileFile");
  if (uploadBtn) uploadBtn.classList.toggle("hidden", !mp.canUpload);
  const addBtn = $("#addMachineProfileMachine");
  if (addBtn) addBtn.classList.toggle("hidden", !mp.canEdit);
  const downloadBtn = $("#downloadMachineProfileMaster");
  if (downloadBtn) {
    downloadBtn.classList.toggle("hidden", !mp.canDownload);
    downloadBtn.disabled = !mp.masterReady || !mp.canDownload;
  }
  const last = mp.lastUpload;
  const resultEl = $("#machineProfileUploadResult");
  if (resultEl) {
    if (last) {
      resultEl.classList.remove("hidden");
      resultEl.innerHTML = `<b>Last merge — ${escapeHtmlLocal(last.filename || "")}</b><span>${Number(last.added || 0).toLocaleString()} new · ${Number(last.updated || 0).toLocaleString()} updated · ${Number(last.unchanged || 0).toLocaleString()} unchanged · ${Number(last.skipped || 0).toLocaleString()} skipped${last.at ? ` · ${formatDate(last.at)}` : ""}</span>`;
    } else {
      resultEl.classList.add("hidden");
      resultEl.innerHTML = "";
    }
  }
  renderMachineProfileDashboard(mp.agg);
  renderMachineProfileFilterOptions(mp.filterOptions);
}

// Dashboard scope (1.0.45, extended 1.0.46 with a status part): apply a
// Floor-wise / department-card / status-card scope. The scope has three
// independent parts { department, floor, status }; clicking a control
// toggles ONLY its own part (re-clicking the selected Active/Inactive
// card clears just the status, the department/floor scope stays), and
// "All floors" / the Total card ({}) clears everything. The tab + floor
// + status selects are kept as mirrors of the scope so the Machines
// table filters to the same scope; the other filters reset for a clean
// filter (like every other dashboard click). Re-fetches the state
// (scoped breakdown boxes) and the list.
function applyMachineProfileScope(want) {
  const list = state.machineProfileList;
  const current = state.machineProfileScope || null;
  const cur = { department: current?.department || "", floor: current?.floor || "", status: current?.status || "" };
  let next;
  if (!want.department && !want.floor && !want.status) {
    next = null;
  } else if (want.status) {
    next = { ...cur, status: cur.status === want.status ? "" : want.status };
    if (!next.department && !next.floor && !next.status) next = null;
  } else {
    const sameDeptFloor = cur.department === (want.department || "") && cur.floor === (want.floor || "");
    next = { ...cur, department: sameDeptFloor ? "" : (want.department || ""), floor: sameDeptFloor ? "" : (want.floor || "") };
    if (!next.department && !next.floor && !next.status) next = null;
  }
  state.machineProfileScope = next;
  if (next?.department) {
    list.tab = next.department;
    $$(".mcp-tab").forEach((t) => t.classList.toggle("active", t.dataset.mcpTab === next.department));
  } else if (next) {
    // Status-only scope: the table spans departments, so no tab is the
    // table's department — clear the tab highlight, but keep list.tab as
    // the last chosen tab so clearing the scope restores it.
    $$(".mcp-tab").forEach((t) => t.classList.remove("active"));
  } else {
    $$(".mcp-tab").forEach((t) => t.classList.toggle("active", t.dataset.mcpTab === list.tab));
  }
  const floorSel = $("#mcpFilterFloor");
  if (floorSel) floorSel.value = next?.floor || "";
  const statusSel = $("#mcpFilterStatus");
  if (statusSel) statusSel.value = next?.status || "";
  list.query = "";
  const search = $("#machineProfileSearch");
  if (search) search.value = "";
  ["#mcpFilterType", "#mcpFilterDia", "#mcpFilterBrand", "#mcpFilterModel"].forEach((sel) => { const el = $(sel); if (el) el.value = ""; });
  list.page = 1;
  refreshMachineProfileState();
}

function renderMachineProfileDashboard(agg) {
  const el = $("#machineProfileDashboard");
  if (!el) return;
  if (!agg) { el.innerHTML = ""; return; }
  const scope = state.machineProfileScope || null;
  const deptTitle = (dept) => (dept === "Knitting" ? "Circular Knitting" : dept === "Flat Knitting" ? "Flat Knitting" : dept);
  const deptPickerLabel = (dept) => (dept === "Knitting" ? "Circular knitting" : dept === "Flat Knitting" ? "Flat knitting" : dept);
  const card = (label, value, note, filter, selected) => `<article class="mcp-card${selected ? " selected" : ""}" tabindex="0" data-mcp-filter='${escapeHtmlLocal(JSON.stringify(filter))}'><small>${escapeHtmlLocal(label)}</small><strong>${Number(value).toLocaleString()}</strong><span>${escapeHtmlLocal(note)}</span></article>`;
  const groupList = (title, entries, key) => {
    if (!entries?.length) return "";
    return `<div class="mcp-group"><h4>${escapeHtmlLocal(title)}</h4><ul>${entries.map((e) => `<li><button type="button" class="mcp-group-link" data-mcp-filter='${escapeHtmlLocal(JSON.stringify({ [key]: e.key }))}'>${escapeHtmlLocal(String(e.key))}</button><span>${Number(e.rows).toLocaleString()}</span></li>`).join("")}</ul></div>`;
  };
  // Floor-wise FIRST (1.0.45): two top-level categories — Flat knitting,
  // then Circular knitting — each with its floors nested underneath.
  // Clicking a category filters to that department; clicking a floor
  // filters to that floor; the four boxes after it recompute for the scope.
  const floorWise = (tree) => {
    if (!tree?.length) return "";
    const rows = tree.map((d) => {
      const deptSelected = !!scope && scope.department === d.department && !scope.floor;
      const cat = `<li><button type="button" class="mcp-group-link mcp-floor-cat${deptSelected ? " selected" : ""}" data-mcp-scope='${escapeHtmlLocal(JSON.stringify({ department: d.department }))}'>${escapeHtmlLocal(deptPickerLabel(d.department))}</button><span>${Number(d.rows).toLocaleString()}</span></li>`;
      const floors = (d.floors || []).map((f) => {
        const selected = !!scope && scope.department === d.department && scope.floor === f.key;
        return `<li class="mcp-floor-sub"><button type="button" class="mcp-group-link${selected ? " selected" : ""}" data-mcp-scope='${escapeHtmlLocal(JSON.stringify({ department: d.department, floor: f.key }))}'>${escapeHtmlLocal(String(f.key))}</button><span>${Number(f.rows).toLocaleString()}</span></li>`;
      }).join("");
      return cat + floors;
    }).join("");
    return `<div class="mcp-group"><h4>${escapeHtmlLocal("Floor-wise")}</h4><ul>${rows}<li><button type="button" class="mcp-group-link mcp-floor-all${!scope ? " selected" : ""}" data-mcp-scope='{}'>${escapeHtmlLocal("All floors")}</button><span>${Number(agg.total || 0).toLocaleString()}</span></li></ul></div>`;
  };
  // Scope note names every part of the combined scope, e.g. "Floor-1 ·
  // Inactive · 7 machines" or "Circular Knitting · Inactive · 11 machines".
  const scopeParts = [];
  if (scope?.floor) scopeParts.push(scope.floor);
  else if (scope?.department) scopeParts.push(deptTitle(scope.department));
  if (scope?.status) scopeParts.push(scope.status);
  const scopeNote = scope
    ? `<p class="mcp-scope-note">Showing ${escapeHtmlLocal(scopeParts.join(" · "))} · ${Number(agg.scopeTotal || 0).toLocaleString()} machines — click the selected row or card again, or "All floors", to show all machines.</p>`
    : "";
  el.innerHTML =
    `<div class="z-summary-cards">` +
    card("Total machines", agg.total || 0, "All machines", {}, !scope) +
    card("Circular Knitting", agg.circular || 0, "Department = Knitting", { department: "Knitting" }, !!scope && scope.department === "Knitting" && !scope.floor) +
    card("Flat Knitting", agg.flat || 0, "Department = Flat Knitting", { department: "Flat Knitting" }, !!scope && scope.department === "Flat Knitting" && !scope.floor) +
    card("Active", agg.active || 0, "Ready for work", { status: "Active" }, !!scope && scope.status === "Active") +
    card("Inactive", agg.inactive || 0, "Excluded from the calculator", { status: "Inactive" }, !!scope && scope.status === "Inactive") +
    card("Needs Attention", agg.attention || 0, "Inactive, M/C Status or Remarks \u2014 click \u26A0 in the list", { status: "Attention" }, !!scope && scope.status === "Attention") +
    `</div>` +
    scopeNote +
    `<div class="mcp-groups">` +
    floorWise(agg.byDepartmentFloor) +
    groupList("Type-wise", agg.byType, "type") +
    groupList("Dia-wise", agg.byDia, "dia") +
    groupList("Brand-wise", agg.byBrand, "brand") +
    groupList("Model-wise", agg.byModel, "model") +
    `</div>`;
}

function renderMachineProfileFilterOptions(options) {
  const fill = (id, values) => {
    const el = $(id);
    if (!el) return;
    const current = el.value;
    const opts = ["", ...(values || [])];
    el.innerHTML = opts.map((v) => `<option value="${escapeHtmlLocal(String(v))}"${String(v) === String(current) ? " selected" : ""}>${v === "" ? "All" : escapeHtmlLocal(String(v))}</option>`).join("");
    if (!opts.map(String).includes(String(current))) el.value = "";
  };
  fill("#mcpFilterType", options?.types);
  fill("#mcpFilterDia", options?.dias);
  fill("#mcpFilterBrand", options?.brands);
  fill("#mcpFilterModel", options?.models);
  fill("#mcpFilterFloor", options?.floors);
  // Calculator filter selects share the same distinct values.
  fill("#mcpCalcType", options?.types);
  fill("#mcpCalcBrand", options?.brands);
  fill("#mcpCalcModel", options?.models);
  fill("#mcpCalcFloor", options?.floors);
  const diaEl = $("#mcpCalcDia");
  if (diaEl) {
    const current = diaEl.value;
    diaEl.innerHTML = (options?.dias || []).map((v) => `<option value="${escapeHtmlLocal(String(v))}"${String(v) === String(current) ? " selected" : ""}>${escapeHtmlLocal(String(v))}</option>`).join("");
    // Default Dia for the calculator: 36" when nothing is chosen yet
    // (the user's worked example is 1,500 KG / 36").
    if (!diaEl.value && (options?.dias || []).includes('36"')) diaEl.value = '36"';
  }
}

function mcpCurrentFilters() {
  const list = state.machineProfileList;
  const scope = state.machineProfileScope || null;
  // When a dashboard scope is active, the table follows the scope (a
  // status-only scope spans departments, so department is "" = all);
  // without a scope it follows the tab + the filter selects, as before.
  return {
    department: scope ? (scope.department || "") : list.tab,
    query: list.query,
    type: $("#mcpFilterType")?.value || "",
    dia: $("#mcpFilterDia")?.value || "",
    brand: $("#mcpFilterBrand")?.value || "",
    model: $("#mcpFilterModel")?.value || "",
    floor: scope ? (scope.floor || "") : ($("#mcpFilterFloor")?.value || ""),
    status: scope ? (scope.status || "") : ($("#mcpFilterStatus")?.value || ""),
  };
}

async function loadMachineProfileMachines() {
  const current = state.machineProfileList;
  if (!current) return;
  try {
    const result = await window.erp.getMachineProfileMachines({ ...mcpCurrentFilters(), page: current.page, pageSize: current.pageSize || 100 });
    if (!result?.ok) {
      showNotice(result?.message || "Could not load machines.", "warning");
      return;
    }
    current.data = result;
    renderMachineProfileMachines();
  } catch (error) {
    showNotice(`Could not load machines: ${error.message}`, "warning");
  }
}

function renderMachineProfileMachines() {
  const current = state.machineProfileList;
  const data = current?.data;
  const countEl = $("#machineProfileCount");
  const tableEl = $("#machineProfileTable");
  const pagerEl = $("#machineProfilePager");
  if (!data) {
    if (countEl) countEl.textContent = "";
    if (tableEl) tableEl.innerHTML = "";
    if (pagerEl) pagerEl.classList.add("hidden");
    return;
  }
  // The count suffix and the Capacity unit follow the table's effective
  // department (1.0.46): a status-only scope spans departments, so there
  // is no department suffix and the unit reads "Kg / Pcs".
  const scope = state.machineProfileScope || null;
  const tableDept = scope ? scope.department || "" : current.tab;
  const deptSuffix = tableDept === "Knitting" ? " · Circular Knitting" : tableDept === "Flat Knitting" ? " · Flat Knitting" : "";
  const capUnit = tableDept ? mcpCapacityUnit(tableDept) : "Kg / Pcs";
  if (countEl) countEl.textContent = `${Number(data.total || 0).toLocaleString()} ${data.total === 1 ? "machine" : "machines"}${deptSuffix}`;
  const head = `<thead><tr><th>Work Center</th><th>Type</th><th>Dia</th><th>Gauge</th><th>Brand</th><th>Model</th><th>Floor</th><th>Feeder</th><th>Capacity (${capUnit})</th><th>Status</th></tr></thead>`;
  const body = data.rows.length
    ? `<tbody>${data.rows.map((row) => `<tr class="z-summary-row" tabindex="0" data-mcp-machine="${escapeHtmlLocal(String(row.workCenter))}"><td><button type="button" class="mp-link" data-mcp-machine="${escapeHtmlLocal(String(row.workCenter))}">${escapeHtmlLocal(String(row.workCenter))}</button></td><td>${escapeHtmlLocal(row.type || "")}</td><td>${escapeHtmlLocal(row.dia || "")}</td><td class="numeric-cell">${row.gauge == null ? "" : row.gauge}</td><td>${escapeHtmlLocal(row.brand || "")}</td><td>${escapeHtmlLocal(row.model || "")}</td><td>${escapeHtmlLocal(row.floor || "")}</td><td class="numeric-cell">${row.feeder == null ? "" : row.feeder}</td><td class="numeric-cell">${row.capacityKg == null ? "" : Number(row.capacityKg).toLocaleString()}</td><td>${mcpStatusCell(row)}</td></tr>`).join("")}</tbody>`
    : `<tbody><tr><td colspan="10">No machines match these filters. Try clearing a filter or switching tab.</td></tr></tbody>`;
  if (tableEl) tableEl.innerHTML = head + body;
  if (pagerEl) {
    pagerEl.classList.toggle("hidden", !(data.pages > 1));
    const info = $("#machineProfilePageInfo");
    if (info) info.textContent = `Page ${data.page} of ${data.pages}`;
    const prev = $("#machineProfilePrevPage");
    if (prev) prev.disabled = data.page <= 1;
    const next = $("#machineProfileNextPage");
    if (next) next.disabled = data.page >= data.pages;
  }
}

async function selectMachineProfileMachine(workCenter) {
  try {
    const result = await window.erp.getMachineProfileMachine({ workCenter });
    if (!result?.ok) {
      showNotice(result?.message || "Could not load the machine.", "warning");
      return;
    }
    state.machineProfileDetail = result;
    state.machineProfileForm = null;
    renderMachineProfileDetail();
    $("#machineProfileDetail")?.scrollIntoView({ behavior: "smooth", block: "start" });
  } catch (error) {
    showNotice(`Could not load the machine: ${error.message}`, "warning");
  }
}

function mcpHasAttention(m) {
  return !!m && ((m.status || "Active") === "Inactive" || String(m.remarks || "").trim() !== "" || String(m.statusRaw || "").trim() !== "");
}

function mcpStatusBadge(status) {
  const s = status || "Active";
  return s === "Inactive"
    ? `<span class="mcp-status-badge mcp-status-inactive">\u25CF Inactive</span>`
    : `<span class="mcp-status-badge mcp-status-active">\u25CF Active</span>`;
}

function mcpStatusCell(row) {
  const badge = mcpStatusBadge(row?.status);
  if (!mcpHasAttention(row)) return badge;
  const title = (row.status || "Active") === "Inactive" ? "Why is this machine inactive?" : "Why is production low / limited?";
  return `<span class="mcp-status-cell">${badge}<button type="button" class="mcp-attention-btn" data-mcp-attention="${escapeHtmlLocal(String(row.workCenter))}" title="${title}" aria-label="${title} ${escapeHtmlLocal(String(row.workCenter))}">\u26A0</button></span>`;
}

// Click the \u26A0 icon: why the machine is inactive / why production is
// low — M/C Status (file column V) + Remarks detail (column X).
function mcpShowAttention(workCenter) {
  const rows = state.machineProfileList?.data?.rows || [];
  const m = rows.find((r) => String(r.workCenter) === String(workCenter)) || state.machineProfileDetail?.machine;
  if (!m) return;
  document.querySelector(".mcp-attention-overlay")?.remove();
  const inactive = (m.status || "Active") === "Inactive";
  const overlay = document.createElement("div");
  overlay.className = "mcp-attention-overlay";
  overlay.innerHTML = `
    <div class="mcp-attention-dialog" role="dialog" aria-modal="true" aria-label="Machine status detail">
      <div class="mcp-attention-head">
        <h3>${escapeHtmlLocal(String(m.workCenter))} ${mcpStatusBadge(m.status)}</h3>
        <button type="button" class="mcp-attention-close" aria-label="Close">\u00D7</button>
      </div>
      <p class="mcp-attention-sub">${escapeHtmlLocal([m.type, m.dia, m.brand, m.floor].filter(Boolean).join(" \u00B7 "))}</p>
      ${inactive ? `<div class="mcp-attention-block mcp-attention-bad"><small>Why inactive \u2014 M/C Status</small><strong>${escapeHtmlLocal(m.statusRaw || m.stopReason || "Inactive")}</strong>${m.stoppedSince ? `<span>Stopped since ${mcpFormatDateLong(m.stoppedSince)}</span>` : ""}</div>` : ""}
      ${!inactive && String(m.statusRaw || "").trim() ? `<div class="mcp-attention-block mcp-attention-warn"><small>M/C Status</small><strong>${escapeHtmlLocal(m.statusRaw)}</strong></div>` : ""}
      ${String(m.remarks || "").trim() ? `<div class="mcp-attention-block mcp-attention-warn"><small>${inactive ? "Detail \u2014 Remarks" : "Why production is low / limited \u2014 Remarks"}</small><strong>${escapeHtmlLocal(m.remarks)}</strong></div>` : ""}
      ${!inactive && !String(m.remarks || "").trim() && !String(m.statusRaw || "").trim() ? `<div class="mcp-attention-block"><small>Status</small><strong>Active \u2014 no remarks in the profile file.</strong></div>` : ""}
      <div class="mcp-detail-actions"><button type="button" class="btn primary" data-mcp-attention-open="${escapeHtmlLocal(String(m.workCenter))}">Open full profile</button></div>
    </div>`;
  document.body.appendChild(overlay);
  const close = () => { overlay.remove(); document.removeEventListener("keydown", onKey); };
  const onKey = (e) => { if (e.key === "Escape") close(); };
  document.addEventListener("keydown", onKey);
  overlay.addEventListener("click", (e) => {
    if (e.target === overlay || e.target.closest(".mcp-attention-close")) { close(); return; }
    const open = e.target.closest("[data-mcp-attention-open]");
    if (open) { close(); selectMachineProfileMachine(open.dataset.mcpAttentionOpen); }
  });
  overlay.querySelector(".mcp-attention-close")?.focus();
}

function mcpStatusRemarksPanel(m) {
  const inactive = (m.status || "Active") === "Inactive";
  const remarks = String(m.remarks || "").trim();
  const cls = inactive ? "mcp-panel-bad" : remarks ? "mcp-panel-warn" : "mcp-panel-ok";
  return `<div class="mcp-status-panel ${cls}">
    <div class="mcp-status-panel-head"><h4>Status &amp; Remarks</h4>${mcpStatusBadge(m.status)}</div>
    <div class="mcp-status-panel-grid">
      <div><small>Status</small><strong>${inactive ? "Inactive \u2014 production is fully stopped" : "Active"}</strong></div>
      <div><small>M/C Status</small><strong>${escapeHtmlLocal(m.statusRaw || "\u2014")}</strong></div>
      ${inactive && m.stopReason ? `<div><small>Stop reason</small><strong>${escapeHtmlLocal(m.stopReason)}</strong></div>` : ""}
      ${inactive && m.stoppedSince ? `<div><small>Stopped since</small><strong>${mcpFormatDateLong(m.stoppedSince)}</strong></div>` : ""}
    </div>
    <div class="mcp-status-panel-remarks"><small>Remarks \u2014 why stopped / why production is low</small><strong>${escapeHtmlLocal(remarks || "No remarks for this machine.")}</strong></div>
  </div>`;
}

function mcpFormatDateLong(isoDate) {
  const m = String(isoDate || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return "";
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return `${m[3]} ${months[Number(m[2]) - 1]} ${m[1]}`;
}

function mcpField(label, value) {
  return `<div class="mp-detail-field"><small>${escapeHtmlLocal(label)}</small><strong>${escapeHtmlLocal(value == null || value === "" ? "—" : String(value))}</strong></div>`;
}

function renderMachineProfileDetail() {
  const el = $("#machineProfileDetail");
  if (!el) return;
  const detail = state.machineProfileDetail;
  const form = state.machineProfileForm;
  if (form) {
    renderMachineProfileForm(el, form);
    return;
  }
  if (!detail) {
    el.innerHTML = `<p class="z-summary-empty">Click a machine to see its full profile here.</p>`;
    return;
  }
  const m = detail.machine;
  const canEdit = !!state.machineProfile?.canEdit;
  const inactiveBanner = m.status === "Inactive"
    ? `<div class="mcp-inactive-banner">\u26A0 This machine is Inactive \u2014 production is fully stopped.${m.stopReason ? ` Reason: ${escapeHtmlLocal(m.stopReason)}.` : ""}${m.stoppedSince ? ` Stopped since ${mcpFormatDateLong(m.stoppedSince)}.` : ""}</div>`
    : "";
  el.innerHTML = `
    <div class="mp-detail-head"><h3>${escapeHtmlLocal(String(m.workCenter))}</h3><span>${escapeHtmlLocal(m.type || "")} · ${escapeHtmlLocal(m.dia || "")} · ${escapeHtmlLocal(m.brand || "")} · ${escapeHtmlLocal(m.floor || "")}</span>${mcpStatusBadge(m.status)}</div>
    ${mcpStatusRemarksPanel(m)}
    <div class="mp-detail-grid">
      ${mcpField("Floor", m.floor)}
      ${mcpField("Work Center (Machine ID)", m.workCenter)}
      ${mcpField("M/C Number", m.mcNumber)}
      ${mcpField("DIA", m.dia)}
      ${mcpField("Gauge", m.gauge)}
      ${mcpField("Extra Cylinder Gauge", m.extraCylinderGauge)}
      ${mcpField("Extra Cylinder Pcs", m.extraCylinderPcs)}
      ${mcpField("No. of Needles", m.needle)}
      ${mcpField("Type", m.type)}
      ${mcpField("Model", m.model)}
      ${mcpField("Capitalized On", m.capitalizedOn)}
      ${mcpField("Machine Serial", m.machineSerial)}
      ${mcpField("Brand", m.brand)}
      ${mcpField("Origin", m.origin)}
      ${mcpField("Feeder", m.feeder)}
      ${mcpField(`Machine Capacity (${mcpCapacityUnit(m.department)}) — as listed in profile`, m.capacityKg == null ? "" : Number(m.capacityKg).toLocaleString())}
      ${mcpField("Asset", m.asset)}
      ${mcpField("Standard RPM", m.stdRpm)}
      ${mcpField("Running RPM", m.runRpm)}
    </div>
    <div class="mcp-detail-actions">
      <button type="button" class="btn" id="mcpBackToList">← Back to list</button>
      ${canEdit ? `<button type="button" class="btn primary" id="mcpEditMachine">Edit</button><button type="button" class="btn danger" id="mcpDeleteMachine">Delete</button>` : `<p class="z-summary-note">Add / Edit / Delete is for Master User / Admin only.</p>`}
    </div>`;
  $("#mcpBackToList")?.addEventListener("click", () => {
    state.machineProfileDetail = null;
    renderMachineProfileDetail();
  });
  $("#mcpEditMachine")?.addEventListener("click", () => {
    state.machineProfileForm = { workCenter: m.workCenter, machine: JSON.parse(JSON.stringify(m)) };
    renderMachineProfileDetail();
  });
  const delBtn = $("#mcpDeleteMachine");
  delBtn?.addEventListener("click", async () => {
    if (delBtn.dataset.confirm !== "1") {
      delBtn.dataset.confirm = "1";
      delBtn.textContent = "Click again to confirm delete";
      return;
    }
    try {
      const result = await window.erp.deleteMachineProfileMachine({ workCenter: m.workCenter });
      if (!result?.ok) {
        showNotice(result?.message || "Could not delete the machine.", "warning");
        return;
      }
      showNotice(`Machine ${m.workCenter} deleted.`, "success");
      state.machineProfileDetail = null;
      renderMachineProfileDetail();
      await refreshMachineProfileState();
    } catch (error) {
      showNotice(`Could not delete the machine: ${error.message}`, "warning");
    }
  });
}

function mcpFormInput(id, label, value, attrs = "") {
  return `<label class="mcp-form-field"><span>${escapeHtmlLocal(label)}</span><input id="${id}" value="${escapeHtmlLocal(value == null ? "" : String(value))}" ${attrs}></label>`;
}

function renderMachineProfileForm(el, form) {
  const m = form.machine || {};
  const isAdd = !form.workCenter;
  el.innerHTML = `
    <div class="mp-detail-head"><h3>${isAdd ? "Add a machine" : `Edit ${escapeHtmlLocal(String(form.workCenter))}`}</h3><span>${isAdd ? "Work Center is the unique Machine ID — a duplicate is rejected." : "Blank never erases on import; here a blank clears the field."}</span></div>
    <div class="mcp-form-grid">
      <label class="mcp-form-field"><span>Department</span><select id="mcpF_department"><option value="Knitting"${m.department === "Knitting" ? " selected" : ""}>Knitting (Circular)</option><option value="Flat Knitting"${m.department === "Flat Knitting" ? " selected" : ""}>Flat Knitting</option></select></label>
      ${mcpFormInput("mcpF_floor", "Floor *", m.floor)}
      ${mcpFormInput("mcpF_workCenter", "Work Center (Machine ID) *", m.workCenter, isAdd ? "" : "readonly")}
      ${mcpFormInput("mcpF_mcNumber", "M/C Number", m.mcNumber)}
      ${mcpFormInput("mcpF_dia", "DIA (e.g. 30\") *", m.dia)}
      ${mcpFormInput("mcpF_gauge", "Gauge", m.gauge, 'inputmode="numeric"')}
      ${mcpFormInput("mcpF_extraCylinderGauge", "Extra Cylinder Gauge", m.extraCylinderGauge, 'inputmode="numeric"')}
      ${mcpFormInput("mcpF_extraCylinderPcs", "Extra Cylinder Pcs", m.extraCylinderPcs, 'inputmode="numeric"')}
      ${mcpFormInput("mcpF_needle", "No. of Needles", m.needle, 'inputmode="numeric"')}
      ${mcpFormInput("mcpF_type", "Type *", m.type)}
      ${mcpFormInput("mcpF_model", "Model", m.model)}
      ${mcpFormInput("mcpF_capitalizedOn", "Capitalized On", m.capitalizedOn, 'placeholder="YYYY-MM-DD"')}
      ${mcpFormInput("mcpF_machineSerial", "Machine Serial", m.machineSerial)}
      ${mcpFormInput("mcpF_brand", "Brand", m.brand)}
      ${mcpFormInput("mcpF_origin", "Origin", m.origin)}
      ${mcpFormInput("mcpF_feeder", "Feeder", m.feeder, 'inputmode="numeric"')}
      ${mcpFormInput("mcpF_capacityKg", `Machine Capacity (${mcpCapacityUnit(m.department)})`, m.capacityKg, 'inputmode="decimal"')}
      ${mcpFormInput("mcpF_asset", "Asset", m.asset)}
      ${mcpFormInput("mcpF_stdRpm", "Standard RPM", m.stdRpm, 'inputmode="numeric"')}
      ${mcpFormInput("mcpF_runRpm", "Running RPM", m.runRpm, 'inputmode="numeric"')}
      <label class="mcp-form-field"><span>Status</span><select id="mcpF_status"><option value="Active"${(m.status || "Active") === "Active" ? " selected" : ""}>Active</option><option value="Inactive"${m.status === "Inactive" ? " selected" : ""}>Inactive</option></select></label>
      <label class="mcp-form-field mcp-form-field-wide"><span>Remarks</span><textarea id="mcpF_remarks" rows="2">${escapeHtmlLocal(m.remarks || "")}</textarea></label>
    </div>
    <div class="mcp-detail-actions">
      <button type="button" class="btn" id="mcpCancelForm">Cancel</button>
      <button type="button" class="btn primary" id="mcpSaveForm">${isAdd ? "Add machine" : "Save changes"}</button>
      <span class="z-summary-note" id="mcpFormError"></span>
    </div>`;
  $("#mcpCancelForm")?.addEventListener("click", () => {
    state.machineProfileForm = null;
    renderMachineProfileDetail();
  });
  $("#mcpSaveForm")?.addEventListener("click", async () => {
    const val = (id) => $(`#${id}`)?.value ?? "";
    const num = (id) => { const v = val(id).trim(); return v === "" ? null : Number(v); };
    const machine = {
      company: m.company || "",
      department: val("mcpF_department"),
      floor: val("mcpF_floor").trim(),
      workCenter: val("mcpF_workCenter").trim().toUpperCase(),
      mcNumber: val("mcpF_mcNumber").trim(),
      dia: val("mcpF_dia").trim(),
      gauge: num("mcpF_gauge"),
      extraCylinderGauge: num("mcpF_extraCylinderGauge"),
      extraCylinderPcs: num("mcpF_extraCylinderPcs"),
      needle: num("mcpF_needle"),
      type: val("mcpF_type").trim(),
      model: val("mcpF_model").trim(),
      capitalizedOn: val("mcpF_capitalizedOn").trim(),
      machineSerial: val("mcpF_machineSerial").trim(),
      brand: val("mcpF_brand").trim(),
      origin: val("mcpF_origin").trim(),
      feeder: num("mcpF_feeder"),
      capacityKg: num("mcpF_capacityKg"),
      asset: val("mcpF_asset").trim(),
      stdRpm: num("mcpF_stdRpm"),
      runRpm: num("mcpF_runRpm"),
      status: val("mcpF_status"),
      remarks: val("mcpF_remarks").trim(),
    };
    const errEl = $("#mcpFormError");
    if (!machine.workCenter || !machine.dia || !machine.type || !machine.floor) {
      if (errEl) errEl.textContent = "Work Center, DIA, Type and Floor are required.";
      return;
    }
    try {
      const result = await window.erp.saveMachineProfileMachine({ machine, isAdd });
      if (!result?.ok) {
        if (errEl) errEl.textContent = result?.message || "Could not save the machine.";
        return;
      }
      showNotice(isAdd ? `Machine ${machine.workCenter} added.` : `Machine ${machine.workCenter} updated.`, "success");
      state.machineProfileForm = null;
      await refreshMachineProfileState();
      await selectMachineProfileMachine(machine.workCenter);
    } catch (error) {
      if (errEl) errEl.textContent = `Could not save the machine: ${error.message}`;
    }
  });
}

// ---- Requirement Calculator ----

function mcpCalcInputs() {
  const calc = state.machineProfileCalc;
  const val = (id) => $(`#${id}`)?.value ?? "";
  const num = (id) => { const v = val(id).trim(); return v === "" ? null : Number(v); };
  // Dia options carry the inch mark (e.g. '36"') — Number('36"') is NaN,
  // so strip it before parsing. (The list filter passes the raw string
  // to the engine, which parses it — only this Number() call needs it.)
  const diaNum = (id) => { const v = val(id).trim().replace(/"/g, ""); return v === "" ? null : Number(v); };
  return {
    requiredKg: num("mcpCalcRequiredKg"),
    requiredDia: diaNum("mcpCalcDia"),
    department: val("mcpCalcDepartment"),
    type: val("mcpCalcType"),
    brand: val("mcpCalcBrand"),
    model: val("mcpCalcModel"),
    floor: val("mcpCalcFloor"),
    fabric: {
      stitchLengthMm: num("mcpCalcStitchLength"),
      yarnCountNe: num("mcpCalcYarnCount"),
      efficiencyPct: num("mcpCalcEfficiency"),
      dailyHours: num("mcpCalcDailyHours"),
    },
    excludedWorkCenters: Object.keys(calc.excluded || {}).filter((w) => calc.excluded[w]),
  };
}

async function runMachineProfileCalculation() {
  const inputs = mcpCalcInputs();
  const errEl = $("#mcpCalcError");
  if (errEl) errEl.textContent = "";
  if (!inputs.requiredKg || inputs.requiredKg <= 0 || !inputs.requiredDia) {
    if (errEl) errEl.textContent = "Enter a Required Production (KG) above 0 and pick a Dia.";
    return;
  }
  try {
    const result = await window.erp.calculateMachineProfileRequirement(inputs);
    if (!result?.ok) {
      if (errEl) errEl.textContent = result?.message || "Could not calculate.";
      return;
    }
    state.machineProfileCalc.result = result;
    state.machineProfileCalc.inputs = inputs;
    renderMachineProfileCalculation();
  } catch (error) {
    if (errEl) errEl.textContent = `Could not calculate: ${error.message}`;
  }
}

function renderMachineProfileCalculation() {
  const el = $("#mcpCalcResult");
  if (!el) return;
  const result = state.machineProfileCalc.result;
  if (!result) {
    el.innerHTML = `<p class="z-summary-empty">Enter Required Production and Dia, then Calculate — the matching machines, required machine count and estimated days appear here.</p>`;
    return;
  }
  const r = result.result;
  const fmtKg = (v) => (v == null ? "—" : `${Number(v).toLocaleString(undefined, { maximumFractionDigits: 2 })} kg`);
  // Listed capacity unit (1.0.45) follows the department: Flat Knitting
  // counts pieces, Circular Knitting counts kg. The calculator form only
  // allows one department per run, so entries cannot mix — but if they
  // ever do (direct engine call), each row carries its own unit.
  const calcDept = state.machineProfileCalc.inputs?.department;
  const entryHasFlat = (r.entries || []).some((e) => e.machine?.department === "Flat Knitting");
  const entryHasCircular = (r.entries || []).some((e) => e.machine?.department === "Knitting");
  const mixedDepts = entryHasFlat && entryHasCircular;
  const listedUnit = mixedDepts ? "Kg / Pcs" : (calcDept === "Flat Knitting" || (entryHasFlat && !entryHasCircular) ? "Pcs" : "Kg");
  const fmtListed = (v) => (v == null ? "—" : `${Number(v).toLocaleString(undefined, { maximumFractionDigits: 2 })} ${listedUnit === "Pcs" ? "pcs" : listedUnit === "Kg" ? "kg" : "kg / pcs"}`);
  const listedCell = (e) => (e.listedKg == null ? "" : `${Number(e.listedKg).toLocaleString()}${mixedDepts ? ` ${e.machine?.department === "Flat Knitting" ? "pcs" : "kg"}` : ""}`);
  const fmtDays = (v) => (v == null ? "—" : `${Number(v).toFixed(2)} days`);
  const missingFabric = (r.fabricMissing || []).length ? `<p class="z-summary-note">Formula capacity is not shown — missing fabric inputs: ${r.fabricMissing.map((m) => escapeHtmlLocal(m)).join(", ")}. Enter them above to see kg/day from the Production formula.</p>` : "";
  const noMatch = r.matchingCount === 0
    ? `<p class="z-summary-note">No machines match Dia ${escapeHtmlLocal(String(state.machineProfileCalc.inputs?.requiredDia || ""))} in ${escapeHtmlLocal(state.machineProfileCalc.inputs?.department || "")}${state.machineProfileCalc.inputs?.type ? `, Type ${escapeHtmlLocal(state.machineProfileCalc.inputs.type)}` : ""}${state.machineProfileCalc.inputs?.brand ? `, Brand ${escapeHtmlLocal(state.machineProfileCalc.inputs.brand)}` : ""}${state.machineProfileCalc.inputs?.model ? `, Model ${escapeHtmlLocal(state.machineProfileCalc.inputs.model)}` : ""}${state.machineProfileCalc.inputs?.floor ? `, Floor ${escapeHtmlLocal(state.machineProfileCalc.inputs.floor)}` : ""}. Loosen a filter or check the Dia.</p>`
    : "";
  const selectedEntries = (r.entries || []).filter((e) => (r.selectedWorkCenters || []).includes(e.machine?.workCenter));
  const selectedRows = selectedEntries.map((e) => `<tr><td>${escapeHtmlLocal(String(e.machine?.workCenter || ""))}</td><td>${escapeHtmlLocal(e.machine?.type || "")}</td><td class="numeric-cell">${fmtKg(e.formulaKgPerDay)}</td><td class="numeric-cell">${listedCell(e)}</td></tr>`).join("");
  const machineRows = (r.entries || []).map((e) => {
    const m = e.machine || {};
    const excluded = !!state.machineProfileCalc.excluded[m.workCenter];
    return `<tr class="${excluded ? "mcp-excluded-row" : ""}"><td><input type="checkbox" data-mcp-exclude="${escapeHtmlLocal(String(m.workCenter))}" ${excluded ? "" : "checked"} aria-label="Include ${escapeHtmlLocal(String(m.workCenter))}"></td><td><button type="button" class="mp-link" data-mcp-machine="${escapeHtmlLocal(String(m.workCenter))}">${escapeHtmlLocal(String(m.workCenter))}</button></td><td>${escapeHtmlLocal(m.type || "")}</td><td>${escapeHtmlLocal(m.brand || "")}</td><td class="numeric-cell">${listedCell(e)}</td><td class="numeric-cell">${fmtKg(e.formulaKgPerDay)}</td><td>${escapeHtmlLocal(e.rpmUsed || "")}</td></tr>`;
  }).join("");
  el.innerHTML = `
    ${noMatch}
    <div class="z-summary-cards">
      <article><small>Matching machines</small><strong>${Number(r.matchingCount || 0).toLocaleString()}</strong><span>${Number(r.excludedCount || 0)} excluded by you</span></article>
      <article><small>Available capacity (listed)</small><strong>${fmtListed(r.totalListedKg)}</strong><span>Sum of profile Capacity (${listedUnit}), basis not stated in file</span></article>
      <article><small>Available capacity (formula)</small><strong>${fmtKg(r.totalFormulaKgPerDay)}</strong><span>kg/day from the Production formula${r.formulaAvailableCount != null && r.matchingCount ? ` · ${r.formulaAvailableCount} of ${r.matchingCount} machines` : ""}</span></article>
      <article><small>Required machines</small><strong>${r.requiredCount == null ? "—" : Number(r.requiredCount).toLocaleString()}</strong><span>Greedy by formula capacity, largest first</span></article>
      <article><small>Estimated days (all machines)</small><strong>${fmtDays(r.estimatedDaysAll)}</strong><span>Required KG ÷ total formula kg/day</span></article>
      <article><small>Estimated days (minimal set)</small><strong>${fmtDays(r.estimatedDaysMinimal)}</strong><span>Required KG ÷ minimal-set kg/day</span></article>
      <article><small>${r.shortageKg ? "Shortage" : "Extra capacity"}</small><strong>${fmtKg(r.shortageKg ? r.shortageKg : r.extraKgPerDay)}</strong><span>${r.shortageKg ? "Required KG exceeds total formula capacity" : "kg/day above the required production"}</span></article>
    </div>
    ${missingFabric}
    ${selectedRows ? `<h4>Minimal set — ${(r.selectedWorkCenters || []).length} machine${(r.selectedWorkCenters || []).length === 1 ? "" : "s"} to cover ${Number(state.machineProfileCalc.inputs?.requiredKg || 0).toLocaleString()} kg</h4><div class="table-scroll sap-table-scroll"><table><thead><tr><th>Work Center</th><th>Type</th><th>Formula kg/day</th><th>Listed ${listedUnit}</th></tr></thead><tbody>${selectedRows}</tbody></table></div>` : ""}
    ${machineRows ? `<h4>Matching machines — uncheck to exclude a machine, then Calculate again</h4><div class="table-scroll sap-table-scroll"><table><thead><tr><th>Use</th><th>Work Center</th><th>Type</th><th>Brand</th><th>Listed ${listedUnit}</th><th>Formula kg/day</th><th>RPM</th></tr></thead><tbody>${machineRows}</tbody></table></div>` : ""}
    ${state.machineProfile?.canDownload ? `<div class="mcp-detail-actions"><button type="button" class="btn" id="mcpCalcExport">Export result to Excel</button><span class="z-summary-note" id="mcpCalcExportNote"></span></div>` : `<p class="z-summary-note">Export result to Excel is for Master User / Admin only.</p>`}`;
  el.querySelectorAll("[data-mcp-exclude]").forEach((box) => {
    box.addEventListener("change", () => {
      state.machineProfileCalc.excluded[box.dataset.mcpExclude] = !box.checked;
    });
  });
  $("#mcpCalcExport")?.addEventListener("click", async () => {
    const note = $("#mcpCalcExportNote");
    try {
      const res = await window.erp.downloadMachineProfileRequirement(state.machineProfileCalc.inputs || {});
      if (note) note.textContent = res?.ok ? (res.message || "Exported.") : (res?.message || "Export failed.");
      if (!res?.ok) showNotice(res?.message || "Export failed.", "warning");
    } catch (error) {
      if (note) note.textContent = `Export failed: ${error.message}`;
    }
  });
}
const FLEECE_STORAGE_KEY = "zbom-fleece-calculation-v1";
const FLEECE_BUILTIN_TYPES = [
  { value: "twoThread", label: "2 Thread" },
  { value: "design", label: "Design" },
  { value: "interlock", label: "Interlock" },
  { value: "threeThread", label: "3 Thread" },
  { value: "threeThreadFleece", label: "3 Thread Fleece" },
  { value: "fleece", label: "Fleece" },
  { value: "fourThread", label: "4 Thread" },
];
// Fabrics removed in the 2026-11-21 consolidation (13 -> 6). A saved
// fabric of a removed type opens the entry that does its work; the saved
// yarn rows stay in localStorage and are not deleted.
const FLEECE_REMOVED_FABRIC_FALLBACK = {
  twoThreadFleece: "twoThread",
  frenchTerry: "twoThread",
  terryVelour: "twoThread",
  plaited: "twoThread",
  lycraDesign: "design",
  twoThreadNoPoly: "threeThread",
  threeThreadPoly: "threeThreadFleece",
  lycraFleece: "threeThreadFleece",
  // "Interlock" (capital I) was the suggested-fabric name before Interlock
  // became a builtin (value key "interlock"); a saved type of "Interlock"
  // opens the builtin.
  Interlock: "interlock",
};
const FLEECE_TYPE_SUBTITLES = {
  twoThread: "Two yarns (Ne + Ne) — covers 2 Thread, Two Thread Fleece, French Terry, Terry Velour and Plaited. Edit the counts for your fabric.",
  design: "Plated rib design — Face + Back, two yarns plated together. Use the Lycra button for Lycra Design.",
  interlock: "Double-bed interlock — Face + Back, two yarns. Edit the counts for your fabric.",
  threeThread: "Three yarns (Ne + Ne + Denier) — Plain + Binding + Loop, all cotton.",
  threeThreadFleece: "Three-thread fleece, filament used — Face + Filament Binder + Back. Covers 3 Thread with Polyester. Use the Lycra button for Lycra Fleece.",
  fleece: "Three-thread fleece, filament not used — Face + Binder + Back. The Binder count follows the Face count, as in the sheet.",
  fourThread: "Four yarns — cotton count (Ne), including Lycra.",
};
const FLEECE_SUGGESTED_FABRICS = [];
const FLEECE_MAX_YARNS = 12;
const FLEECE_DENIER_CONSTANT = 5315;
const FLEECE_SAMPLE_YARNS = [
  { label: "Yarn-1", yarn: "", kind: "Ne", count: 30, cotton: 100, poly: 0, others: 0, feeder: 1, sl: 3.9 },
  { label: "Yarn-2", yarn: "", kind: "Ne", count: 30, cotton: 100, poly: 0, others: 0, feeder: 1, sl: 3.85 },
  { label: "Yarn-3", yarn: "", kind: "Ne", count: 10, cotton: 100, poly: 0, others: 0, feeder: 1, sl: 1.95 },
];
// Yarn descriptions the user wrote in their all-fabrics Excel file
// (2026-11-17). The Yarn column is blank by default and shows the
// description lightly as the input's placeholder until the user types.
// Rows with no description here (custom fabrics) show their yarn
// count lightly instead, so every fabric has a light hint.
// (Declared before `fleeceCalc` loads, so the migration can use it.)
const FLEECE_LEGACY_YARN_LABELS = {
  twoThread: ["40/1 CC", "75D/36 Poly"],
  threeThread: ["40/1 CC", "75D/36 Poly", "40D Lycra"],
  fourThread: ["30/1 CB", "34/1 PV", "10/1 CD", "70D Lycra"],
  fleece: ["30/1 CC", "30/1 CC", "10/1 Kh"],
  threeThreadFleece: ["24/1 CC", "75D/36 Poly", "10/1 CC"],
  design: ["28/1", "50D/36 FILA (NIM)"],
};
// The file labels these descriptions replaced (2026-11-17 and before).
// A saved row still carrying one of them is blanked on load, so the
// new description shows lightly instead.
const FLEECE_OLD_YARN_LABELS = {
  twoThread: ["40/1 CB", "50D Poly"],
  threeThread: ["40", "75", "40D"],
  fourThread: ["30/1 CB", "34/1 PV", "10/1 CD", "70D Lycra"],
  threeThreadFleece: [null, "75D Poly", null],
};
// The four file types used to default to their file quantities.
// A saved qty that still equals the old file quantity is reset to
// 100 KG on load (the new default for every fabric).
const FLEECE_OLD_FABRIC_QTY = { twoThread: 23, fourThread: 3000 };
function fleeceYarnPlaceholder(y, i, data) {
  const legacy = FLEECE_LEGACY_YARN_LABELS[fleeceCalc.type];
  const hint = (legacy && legacy[i]) || fleeceYarnLabel(y, data);
  return hint && hint !== "—" ? ` placeholder="${fleeceEsc(hint)}"` : "";
}
let fleeceCalc = loadFleeceCalc();

function fleeceBuiltinDefaults() {
  return {
    twoThread: { fabricQty: 100, lycraFactor: null, yarns: [
      { label: "Plain (Ne)", yarn: "", kind: "Ne", count: 40, cotton: 100, poly: 0, others: 0, feeder: 1, sl: 1.25 },
      { label: "Loop (Ne)", yarn: "", kind: "Ne", count: 46, cotton: 0, poly: 100, others: 0, feeder: 1, sl: 0.9 },
    ]},
    threeThread: { fabricQty: 100, lycraFactor: null, yarns: [
      { label: "Plain (Ne)", yarn: "", kind: "Ne", count: 40, cotton: 100, poly: 0, others: 0, feeder: 1, sl: 1.35 },
      { label: "Binding (Ne)", yarn: "", kind: "Ne", count: 75, cotton: 100, poly: 0, others: 0, feeder: 1, sl: 1.25 },
      { label: "Loop", yarn: "", kind: "Denier", denier: 40, cotton: 100, poly: 0, others: 0, feeder: 1, sl: 0.6 },
    ]},
    fourThread: { fabricQty: 100, lycraFactor: 60, yarns: [
      { label: "Yarn-1", yarn: "", kind: "Ne", count: 30, cotton: 100, poly: 0, others: 0, feeder: 1, sl: 4.5 },
      { label: "Yarn-2", yarn: "", kind: "Ne", count: 34, cotton: 60, poly: 40, others: 0, feeder: 1, sl: 3.5 },
      { label: "Yarn-3", yarn: "", kind: "Ne", count: 10, cotton: 100, poly: 0, others: 0, feeder: 1, sl: 2.1 },
      { label: "Yarn-4 (Lycra)", yarn: "", kind: "Lycra", denier: 70, cotton: 0, poly: 0, others: 100, feeder: 1, sl: 0.75 },
    ]},
    fleece: { fabricQty: 100, lycraFactor: null, yarns: [
      { label: "Face Loop", yarn: "", kind: "Ne", count: 28, cotton: 100, poly: 0, others: 0, feeder: 1, sl: 4.9 },
      { label: "Binder", yarn: "", kind: "Mirror", mirror: 0, cotton: 100, poly: 0, others: 0, feeder: 1, sl: 3.85 },
      { label: "Back Loop", yarn: "", kind: "Ne", count: 5, cotton: 100, poly: 0, others: 0, feeder: 1, sl: 1.95 },
    ]},
    threeThreadFleece: { fabricQty: 100, lycraFactor: null, yarns: [
      { label: "Face Loop", yarn: "", kind: "Ne", count: 24, cotton: 100, poly: 0, others: 0, feeder: 1, sl: 4.4 },
      { label: "Binder — Filament", yarn: "", kind: "Denier", denier: 75, cotton: 0, poly: 100, others: 0, feeder: 1, sl: 2.75 },
      { label: "Back Loop", yarn: "", kind: "Ne", count: 10, cotton: 100, poly: 0, others: 0, feeder: 1, sl: 1.6 },
    ]},
    design: { fabricQty: 100, lycraFactor: null, yarns: [
      { label: "Face", yarn: "", kind: "Ne", count: 28, cotton: 100, poly: 0, others: 0, feeder: 1, sl: 2.8 },
      { label: "Back", yarn: "", kind: "Denier", denier: 50, cotton: 0, poly: 100, others: 0, feeder: 1, sl: 2.8 },
    ]},
    interlock: { fabricQty: 100, lycraFactor: null, yarns: [
      { label: "Face", yarn: "", kind: "Ne", count: 30, cotton: 100, poly: 0, others: 0, feeder: 1, sl: 2.8 },
      { label: "Back", yarn: "", kind: "Ne", count: 30, cotton: 100, poly: 0, others: 0, feeder: 1, sl: 2.8 },
    ]},
  };
}
function fleeceDefaultState() {
  return { type: "twoThread", addedFabrics: [], data: fleeceBuiltinDefaults() };
}
function fleeceNormalizeYarn(y) {
  const row = { label: "", yarn: "", kind: "Ne", count: "", denier: "", cotton: 100, poly: 0, others: 0, feeder: 1, sl: "", ...(y || {}) };
  if (!["Ne", "Denier", "Lycra", "Mirror"].includes(row.kind)) row.kind = "Ne";
  return row;
}
function loadFleeceCalc() {
  try {
    const raw = window.localStorage.getItem(FLEECE_STORAGE_KEY);
    if (!raw) return fleeceDefaultState();
    const parsed = JSON.parse(raw);
    const base = fleeceDefaultState();
    const srcData = parsed.data || {};
    const merged = { type: parsed.type || base.type, addedFabrics: [], data: {} };
    FLEECE_BUILTIN_TYPES.forEach((t) => {
      const d = srcData[t.value] || {};
      merged.data[t.value] = {
        fabricQty: d.fabricQty !== undefined && d.fabricQty !== null ? d.fabricQty : base.data[t.value].fabricQty,
        lycraFactor: d.lycraFactor !== undefined && d.lycraFactor !== null ? d.lycraFactor : base.data[t.value].lycraFactor,
        yarns: Array.isArray(d.yarns) && d.yarns.length ? d.yarns.map(fleeceNormalizeYarn) : base.data[t.value].yarns.map((y) => ({ ...y })),
      };
    });
    // Saved Lycra rows from before the denier input have no denier — fill it
    // from the builtin defaults (70D for 4 Thread, 40D for Lycra Fleece).
    FLEECE_BUILTIN_TYPES.forEach((t) => {
      const baseYarns = base.data[t.value].yarns;
      merged.data[t.value].yarns.forEach((y, i) => {
        if (y.kind === "Lycra" && !(Number.isFinite(parseFloat(y.denier)) && parseFloat(y.denier) > 0) && baseYarns[i] && baseYarns[i].kind === "Lycra") {
          y.denier = baseYarns[i].denier;
        }
      });
    });
    // An empty Fabric Qty means "never set" — default it to 100 KG so the
    // Yarn Qty column shows values.
    FLEECE_BUILTIN_TYPES.forEach((t) => {
      if (merged.data[t.value].fabricQty === "") merged.data[t.value].fabricQty = 100;
    });
    // The four file types used to default to their file quantities
    // (23 / 325 / 1000 / 3000); the user wants 100 KG by default in
    // every fabric — reset a saved qty that still equals the old file
    // quantity; anything the user typed stays.
    FLEECE_BUILTIN_TYPES.forEach((t) => {
      const oldQty = FLEECE_OLD_FABRIC_QTY[t.value];
      if (oldQty !== undefined && Number(merged.data[t.value].fabricQty) === oldQty) merged.data[t.value].fabricQty = 100;
    });
    // Saved Yarn labels — blank a row's label when it still equals the
    // old file label or the user's description for that row; anything
    // the user typed stays (the description shows lightly instead).
    FLEECE_BUILTIN_TYPES.forEach((t) => {
      const legacy = FLEECE_LEGACY_YARN_LABELS[t.value];
      const oldLegacy = FLEECE_OLD_YARN_LABELS[t.value];
      merged.data[t.value].yarns.forEach((y, i) => {
        if ((legacy && legacy[i] && y.yarn === legacy[i]) || (oldLegacy && oldLegacy[i] && y.yarn === oldLegacy[i])) y.yarn = "";
      });
    });
    merged.addedFabrics = (parsed.addedFabrics || []).filter((name) => typeof name === "string" && name.trim() && !FLEECE_BUILTIN_TYPES.some((t) => t.value === name));
    merged.addedFabrics.forEach((name) => {
      const d = srcData[name];
      if (d && Array.isArray(d.yarns) && d.yarns.length) {
        merged.data[name] = { fabricQty: d.fabricQty ?? "", lycraFactor: null, yarns: d.yarns.map(fleeceNormalizeYarn) };
      } else if (parsed.yarns && Array.isArray(parsed.yarns[name]) && parsed.yarns[name].length) {
        merged.data[name] = { fabricQty: 100, lycraFactor: null, yarns: parsed.yarns[name].map((y, i) => fleeceNormalizeYarn({ label: `Yarn-${i + 1}`, kind: "Ne", count: y.count, sl: y.sl })) };
      } else {
        merged.data[name] = { fabricQty: 100, lycraFactor: null, yarns: FLEECE_SAMPLE_YARNS.map((y) => ({ ...y })) };
      }
    });
    merged.addedFabrics.forEach((name) => {
      if (merged.data[name] && merged.data[name].fabricQty === "") merged.data[name].fabricQty = 100;
    });
    if (FLEECE_REMOVED_FABRIC_FALLBACK[merged.type]) merged.type = FLEECE_REMOVED_FABRIC_FALLBACK[merged.type];
    if (![...FLEECE_BUILTIN_TYPES.map((t) => t.value), ...merged.addedFabrics].includes(merged.type)) merged.type = base.type;
    return merged;
  } catch (e) {
    return fleeceDefaultState();
  }
}
function saveFleeceCalc() {
  try { window.localStorage.setItem(FLEECE_STORAGE_KEY, JSON.stringify(fleeceCalc)); } catch (e) {}
}
function fleeceEsc(value) {
  return String(value ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
function fleeceNum(value) { const x = parseFloat(value); return Number.isFinite(x) ? x : NaN; }
function fleeceAvailableTypes() { return [...FLEECE_BUILTIN_TYPES.map((t) => t.value), ...fleeceCalc.addedFabrics]; }
function fleeceTypeLabel(value) {
  const builtin = FLEECE_BUILTIN_TYPES.find((t) => t.value === value);
  return builtin ? builtin.label : value;
}
function fleeceTypeSubtitle(value) {
  return FLEECE_TYPE_SUBTITLES[value] || "Yarn percentage share — enter Yarn Count and Stitch Length for each yarn (up to 8 yarns).";
}
function fleeceFillTypeSelect() {
  const select = $("#fleeceTypeSelect");
  if (!select) return;
  const available = fleeceAvailableTypes();
  const pending = FLEECE_SUGGESTED_FABRICS.filter((name) => !available.includes(name));
  let html = `<optgroup label="Ready">` + available.map((name) => `<option value="${fleeceEsc(name)}">${fleeceEsc(fleeceTypeLabel(name))}</option>`).join("") + `</optgroup>`;
  if (pending.length) html += `<optgroup label="Not added yet">` + pending.map((name) => `<option value="${fleeceEsc(name)}">${fleeceEsc(name)} — not added yet</option>`).join("") + `</optgroup>`;
  select.innerHTML = html;
  select.value = fleeceCalc.type;
  if (select.value !== fleeceCalc.type) select.value = available[0];
}
function fleeceCurrentData() { return fleeceCalc.data[fleeceCalc.type] || null; }
function fleeceYarnCount(y, data) {
  if (y.kind === "Mirror") {
    const src = data && data.yarns && data.yarns[y.mirror];
    return src ? fleeceNum(src.count) : NaN;
  }
  if (y.kind === "Denier") return fleeceNum(y.denier);
  if (y.kind === "Lycra") {
    const d = fleeceNum(y.denier);
    return Number.isFinite(d) && d > 0 ? FLEECE_DENIER_CONSTANT / d : NaN;
  }
  return fleeceNum(y.count);
}
function fleeceYarnRatio(y, data) {
  const sl = fleeceNum(y.sl), feeder = fleeceNum(y.feeder);
  if (!Number.isFinite(sl) || sl < 0 || !Number.isFinite(feeder) || feeder <= 0) return NaN;
  if (y.kind === "Denier") {
    const d = fleeceNum(y.denier);
    if (!Number.isFinite(d) || d <= 0) return NaN;
    return (d * feeder * sl) / FLEECE_DENIER_CONSTANT;
  }
  const count = fleeceYarnCount(y, data);
  if (!Number.isFinite(count) || count <= 0) return NaN;
  return (sl * feeder) / count;
}
function fleeceYarnLabel(y, data) {
  if (y.kind === "Denier") { const d = fleeceNum(y.denier); return Number.isFinite(d) ? `${d}D` : "—"; }
  if (y.kind === "Lycra") { const c = fleeceYarnCount(y, data); return Number.isFinite(c) ? c.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : "—"; }
  const c = fleeceYarnCount(y, data);
  return Number.isFinite(c) ? `${c}/1` : "—";
}
function fleeceFmt(value, decimals) {
  return Number.isFinite(value) ? value.toLocaleString("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals }) : "—";
}
function fleecePct(value) { return Number.isFinite(value) ? `${fleeceFmt(value, 2)}%` : "—"; }
function fleecePct3(value) { return Number.isFinite(value) ? `${fleeceFmt(value, 3)}%` : "—"; }
// Round values to 2 decimals (largest remainder) so the displayed values
// add up to exactly `target` — the Consuming % column always sums to 100.
function fleeceRoundToSum(values, target) {
  const cents = values.map((v) => Math.floor(v * 100 + 1e-9));
  let left = Math.round(target * 100) - cents.reduce((s, c) => s + c, 0);
  const order = values.map((v, i) => ({ i, rem: v * 100 - cents[i] }))
    .sort((a, b) => b.rem - a.rem || a.i - b.i);
  for (let k = 0; k < order.length && left > 0; k += 1) { cents[order[k].i] += 1; left -= 1; }
  for (let k = order.length - 1; k >= 0 && left < 0; k -= 1) { cents[order[k].i] -= 1; left += 1; }
  return cents.map((c) => c / 100);
}
function fleeceCompute(data) {
  const yarns = data ? data.yarns : [];
  const ratios = yarns.map((y) => fleeceYarnRatio(y, data));
  const totalRatio = ratios.reduce((s, v) => s + (Number.isFinite(v) && v >= 0 ? v : 0), 0);
  const fabricQty = fleeceNum(data ? data.fabricQty : NaN);
  const canAdjust = totalRatio > 0 && ratios.every((v) => Number.isFinite(v) && v >= 0);
  const exactShares = ratios.map((v) => (totalRatio > 0 && Number.isFinite(v) ? (v / totalRatio) * 100 : NaN));
  const shares = canAdjust ? fleeceRoundToSum(exactShares, 100) : exactShares;
  return yarns.map((y, i) => {
    const share = shares[i];
    const frac = Number.isFinite(share) ? share / 100 : NaN;
    const exactFrac = Number.isFinite(exactShares[i]) ? exactShares[i] / 100 : NaN;
    const compExact = (pct) => { const p = fleeceNum(pct); return Number.isFinite(exactFrac) && Number.isFinite(p) ? exactFrac * p : NaN; };
    let ind = [compExact(y.cotton), compExact(y.poly), compExact(y.others)];
    if (canAdjust) {
      // Individual values from the ADJUSTED share, rounded within the row so
      // the row's Cotton + Poly + Others add up to its Consuming %.
      const adj = [y.cotton, y.poly, y.others].map((pct) => { const p = fleeceNum(pct); return Number.isFinite(frac) && Number.isFinite(p) ? frac * p : NaN; });
      if (adj.every((v) => Number.isFinite(v) && v >= 0)) {
        const rowTarget = Math.round(adj.reduce((s, v) => s + v, 0) * 100) / 100;
        ind = fleeceRoundToSum(adj, rowTarget);
      }
    }
    return {
      // Displayed ratio/qty are rounded to their shown decimals, so each
      // Total equals the sum of the values shown in its column.
      ratio: Number.isFinite(ratios[i]) ? Math.round(ratios[i] * 1e5) / 1e5 : ratios[i],
      share,
      cotton: ind[0], poly: ind[1], others: ind[2],
      qty: Number.isFinite(exactFrac) && Number.isFinite(fabricQty) ? Math.round(fabricQty * exactFrac * 100) / 100 : NaN,
    };
  });
}
function fleeceRenderSummary(rows) {
  const body = $("#fleeceSummaryBody");
  if (body) {
    body.innerHTML = rows.map((row, i) => `<tr><td>${i + 1}</td><td>${fleeceEsc(row.label)}</td><td>${fleeceFmt(row.pct, 3)}</td><td>${fleeceFmt(row.qty, 2)}</td></tr>`).join("");
  }
  const totalEl = $("#fleeceSummaryTotal");
  if (totalEl) {
    const allFinite = rows.length > 0 && rows.every((row) => Number.isFinite(row.pct));
    totalEl.textContent = allFinite ? rows.reduce((s, row) => s + row.pct, 0).toFixed(3) : "—";
  }
  const qtyTotalEl = $("#fleeceSummaryQtyTotal");
  if (qtyTotalEl) {
    const allFiniteQty = rows.length > 0 && rows.every((row) => Number.isFinite(row.qty));
    qtyTotalEl.textContent = allFiniteQty ? fleeceFmt(rows.reduce((s, row) => s + row.qty, 0), 2) : "—";
  }
}
function fleeceCopyTable() {
  const data = fleeceCurrentData();
  if (!data) return;
  const rows = fleeceCompute(data).map((r, i) => ({ label: fleeceYarnLabel(data.yarns[i], data), pct: r.share, qty: r.qty }));
  const allFinite = rows.length > 0 && rows.every((row) => Number.isFinite(row.pct));
  const total = allFinite ? rows.reduce((s, row) => s + row.pct, 0).toFixed(3) : "—";
  const allFiniteQty = rows.length > 0 && rows.every((row) => Number.isFinite(row.qty));
  const qtyTotal = allFiniteQty ? fleeceFmt(rows.reduce((s, row) => s + row.qty, 0), 2) : "—";
  const lines = ["SL no\tYarn count\tYarn %\tYarn Qty"];
  rows.forEach((row, i) => lines.push(`${i + 1}\t${row.label}\t${fleeceFmt(row.pct, 3)}\t${fleeceFmt(row.qty, 2)}`));
  lines.push(`\tTotal\t${total}\t${qtyTotal}`);
  const text = lines.join("\n");
  const note = $("#fleeceCopyNote");
  const done = () => { if (note) { note.textContent = "Copied — paste into Excel or SAP."; setTimeout(() => { note.textContent = ""; }, 3000); } };
  const fail = () => { if (note) note.textContent = "Copy did not work — select the table and press Ctrl+C."; };
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(done, () => fleeceCopyFallback(text, done, fail));
  } else {
    fleeceCopyFallback(text, done, fail);
  }
}
function fleeceCopyPct() {
  const data = fleeceCurrentData();
  if (!data) return;
  const text = fleeceCompute(data).map((r) => fleeceFmt(r.share, 3)).join("\n");
  const note = $("#fleeceCopyNote");
  const done = () => { if (note) { note.textContent = "Yarn % copied — paste into Excel or SAP."; setTimeout(() => { note.textContent = ""; }, 3000); } };
  const fail = () => { if (note) note.textContent = "Copy did not work — select the Yarn % cells and press Ctrl+C."; };
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(done, () => fleeceCopyFallback(text, done, fail));
  } else {
    fleeceCopyFallback(text, done, fail);
  }
}

// ---- Fabric Yarn Calculation report (A4 print + PDF download) ----
// One data builder feeds both outputs: the A4 print layout (window.print,
// the browser's print dialog offers Save as PDF) and the real PDF file
// built with the vendored jsPDF + autotable.
function fleeceReportDate() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
function fleeceReportData() {
  const data = fleeceCurrentData();
  if (!data) return null;
  const rows = fleeceCompute(data);
  const sumFinite = (key) => rows.reduce((s, r) => s + (Number.isFinite(r[key]) ? r[key] : 0), 0);
  const allFinite = (key) => rows.length > 0 && rows.every((r) => Number.isFinite(r[key]));
  return {
    fabric: fleeceTypeLabel(fleeceCalc.type),
    subtitle: FLEECE_TYPE_SUBTITLES[fleeceCalc.type] || "",
    date: fleeceReportDate(),
    fabricQty: data.fabricQty,
    yarns: data.yarns.map((y, i) => {
      const r = rows[i];
      return {
        kind: y.kind, yarn: y.yarn, countLabel: fleeceYarnLabel(y, data),
        cotton: y.cotton, poly: y.poly, others: y.others,
        feeder: y.feeder, sl: y.sl,
        ratio: r.ratio, share: r.share, cCotton: r.cotton, cPoly: r.poly, cOthers: r.others, qty: r.qty,
      };
    }),
    totals: {
      ratio: allFinite("ratio") ? sumFinite("ratio") : NaN,
      share: allFinite("share") ? 100 : NaN,
      cotton: allFinite("cotton") ? sumFinite("cotton") : NaN,
      poly: allFinite("poly") ? sumFinite("poly") : NaN,
      others: allFinite("others") ? sumFinite("others") : NaN,
      qty: allFinite("qty") ? sumFinite("qty") : NaN,
    },
  };
}
function fleeceReportHTML() {
  const rep = fleeceReportData();
  if (!rep) return "";
  const t = rep.totals;
  const rowsHtml = rep.yarns.map((y) => `<tr><td>${fleeceEsc(y.kind)}</td><td>${fleeceEsc(y.yarn ?? "")}</td><td>${fleeceEsc(y.countLabel)}</td><td>${fleeceFmt(y.cotton, 2)}</td><td>${fleeceFmt(y.poly, 2)}</td><td>${fleeceFmt(y.others, 2)}</td><td>${fleeceFmt(y.feeder, 0)}</td><td>${fleeceFmt(y.sl, 2)}</td><td>${fleeceFmt(y.ratio, 5)}</td><td>${fleecePct(y.share)}</td><td>${fleeceFmt(y.cCotton, 2)}</td><td>${fleeceFmt(y.cPoly, 2)}</td><td>${fleeceFmt(y.cOthers, 2)}</td><td>${fleeceFmt(y.qty, 2)}</td></tr>`).join("");
  const summaryHtml = rep.yarns.map((y, i) => `<tr><td>${i + 1}</td><td>${fleeceEsc(y.countLabel)}</td><td>${fleecePct3(y.share)}</td><td>${fleeceFmt(y.qty, 2)}</td></tr>`).join("");
  const qtyLine = rep.fabricQty !== "" && rep.fabricQty !== null && rep.fabricQty !== undefined ? ` &nbsp;·&nbsp; Fabric Qty: ${fleeceEsc(String(rep.fabricQty))}` : "";
  return `<div class="fleece-report-head"><div class="fleece-report-title">ZBOM — Fabric Yarn Calculation Report</div><div class="fleece-report-meta"><strong>${fleeceEsc(rep.fabric)}</strong>${rep.subtitle ? ` — ${fleeceEsc(rep.subtitle)}` : ""}</div><div class="fleece-report-meta">Date: ${rep.date}${qtyLine}</div></div>`
    + `<table class="fleece-report-table"><thead><tr><th>Count Type</th><th>Yarn</th><th>Yarn Count</th><th>Cotton %</th><th>Poly %</th><th>Others %</th><th>Feeder</th><th>Stitch Length</th><th>Ratio</th><th>Consuming %</th><th>Cotton</th><th>Poly</th><th>Others</th><th>Yarn Qty</th></tr></thead><tbody>${rowsHtml}</tbody><tfoot><tr><td colspan="8">Total</td><td>${fleeceFmt(t.ratio, 5)}</td><td>${Number.isFinite(t.share) ? "100" : "—"}</td><td>${fleeceFmt(t.cotton, 2)}</td><td>${fleeceFmt(t.poly, 2)}</td><td>${fleeceFmt(t.others, 2)}</td><td>${fleeceFmt(t.qty, 2)}</td></tr></tfoot></table>`
    + `<div class="fleece-report-sub">Fabric Yarn Calculation</div><table class="fleece-report-summary"><thead><tr><th>SL no</th><th>Yarn count</th><th>Yarn %</th><th>Yarn Qty</th></tr></thead><tbody>${summaryHtml}</tbody><tfoot><tr><td></td><td>Total</td><td>${Number.isFinite(t.share) ? "100.000" : "—"}</td><td>${fleeceFmt(t.qty, 2)}</td></tr></tfoot></table>`
    + `<div class="fleece-report-foot">Generated by ZBOM · ${rep.date}</div>`;
}
function fleecePrintReport() {
  const host = document.getElementById("fleecePrintReport");
  if (!host) return;
  host.innerHTML = fleeceReportHTML();
  window.print();
}
// ---- Fabric Yarn Calculation: Download Excel + Upload Excel ----
// The downloaded file has VALUES ONLY (no formulas). Edit the input
// columns (Yarn, Yarn Count, Cotton/Poly/Others %, Feeder, Stitch Length)
// and upload it again — the yarns replace the current fabric's yarns and
// Ratio / Consuming % / Yarn Qty are recalculated by the app.
const FLEECE_EXCEL_COLUMNS = [
  { key: "label", label: "Count Type", match: ["count type", "type"] },
  { key: "yarn", label: "Yarn", match: ["yarn"] },
  { key: "kind", label: "Count Kind", match: ["count kind", "kind"] },
  { key: "countValue", label: "Yarn Count", match: ["yarn count", "count", "yarn count (ne)", "count (ne)"] },
  { key: "cotton", label: "Cotton %", match: ["cotton %", "cotton"] },
  { key: "poly", label: "Poly %", match: ["poly %", "poly"] },
  { key: "others", label: "Others %", match: ["others %", "others"] },
  { key: "feeder", label: "Feeder", match: ["feeder", "feeders"] },
  { key: "sl", label: "Stitch Length (mm)", match: ["stitch length (mm)", "stitch length", "s/l", "sl", "stitch length mm"] },
];
async function fleeceDownloadBlob(blob, filename) {
  const styled = window.ZBOM_XLSX_STYLE ? await window.ZBOM_XLSX_STYLE.styleXlsxBlob(blob) : blob;
  const url = URL.createObjectURL(styled);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function fleeceXlsxMime() { return "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"; }
function fleeceDownloadExcel() {
  const note = document.getElementById("fleeceCopyNote");
  if (!window.XLSX) {
    if (note) note.textContent = "Excel support is not available in this version.";
    return;
  }
  const data = fleeceCurrentData();
  if (!data) return;
  const computed = fleeceCompute(data);
  const fabric = fleeceTypeLabel(fleeceCalc.type);
  const date = fleeceReportDate();
  const sumFinite = (key) => computed.reduce((s, r) => s + (Number.isFinite(r[key]) ? r[key] : 0), 0);
  const allFinite = (key) => computed.length > 0 && computed.every((r) => Number.isFinite(r[key]));
  const numOrBlank = (v) => (Number.isFinite(v) ? v : "");
  const header = ["Count Type", "Yarn", "Count Kind", "Yarn Count", "Cotton %", "Poly %", "Others %", "Feeder", "Stitch Length (mm)", "Ratio", "Consuming %", "Cotton", "Poly", "Others", "Yarn Qty"];
  const rows = data.yarns.map((y, i) => {
    const c = computed[i] || {};
    const countValue = y.kind === "Mirror" ? "" : ((y.kind === "Denier" || y.kind === "Lycra") ? fleeceNum(y.denier) : fleeceNum(y.count));
    return [
      y.label ?? "", y.yarn ?? "", y.kind ?? "Ne", numOrBlank(countValue),
      numOrBlank(fleeceNum(y.cotton)), numOrBlank(fleeceNum(y.poly)), numOrBlank(fleeceNum(y.others)),
      numOrBlank(fleeceNum(y.feeder)), numOrBlank(fleeceNum(y.sl)),
      numOrBlank(c.ratio), numOrBlank(c.share), numOrBlank(c.cotton), numOrBlank(c.poly), numOrBlank(c.others), numOrBlank(c.qty),
    ];
  });
  const totalRow = ["Total", "", "", "", "", "", "", "", "",
    allFinite("ratio") ? sumFinite("ratio") : "",
    allFinite("share") ? 100 : "",
    allFinite("cotton") ? sumFinite("cotton") : "",
    allFinite("poly") ? sumFinite("poly") : "",
    allFinite("others") ? sumFinite("others") : "",
    allFinite("qty") ? sumFinite("qty") : "",
  ];
  const summaryRows = data.yarns.map((y, i) => {
    const c = computed[i] || {};
    return [i + 1, fleeceYarnLabel(y, data), numOrBlank(c.share), numOrBlank(c.qty)];
  });
  const summaryTotal = ["", "Total", allFinite("share") ? 100 : "", allFinite("qty") ? sumFinite("qty") : ""];
  const wb = window.XLSX.utils.book_new();
  const sheet = [
    ["Fabric", fabric],
    ["Total Fabric Qty (KG)", numOrBlank(fleeceNum(data.fabricQty))],
    ["Date", date],
    [],
    header,
    ...rows,
    totalRow,
    [],
    ["Fabric Yarn Calculation"],
    ["SL no", "Yarn count", "Yarn %", "Yarn Qty"],
    ...summaryRows,
    summaryTotal,
  ];
  const ws = window.XLSX.utils.aoa_to_sheet(sheet);
  ws["!cols"] = header.map(() => ({ wch: 16 }));
  window.XLSX.utils.book_append_sheet(wb, ws, "Fabric Yarn Calculation");
  const readme = window.XLSX.utils.aoa_to_sheet([
    ["How to use this file"],
    ["Values only — no formulas. Edit the input columns, then upload with Upload Excel in Fabric Yarn Calculation."],
    ["Do not change the header names."],
    ["Uploading replaces the current fabric's yarns (up to 8 yarns)."],
  ]);
  readme["!cols"] = [{ wch: 100 }];
  window.XLSX.utils.book_append_sheet(wb, readme, "Read Me");
  const buf = window.XLSX.write(wb, { bookType: "xlsx", type: "array" });
  const safe = fabric.replace(/[^A-Za-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "Fabric";
  fleeceDownloadBlob(new Blob([buf], { type: fleeceXlsxMime() }), `ZBOM-Fabric-Yarn-Calculation-${safe}-${date}.xlsx`);
  if (note) { note.textContent = "Excel downloaded."; setTimeout(() => { note.textContent = ""; }, 3000); }
}
function fleeceParseUpload(workbook) {
  const sheetName = workbook.SheetNames.includes("Fabric Yarn Calculation") ? "Fabric Yarn Calculation"
    : workbook.SheetNames.includes("Yarn Calculation") ? "Yarn Calculation" : workbook.SheetNames[0];
  const ws = sheetName ? workbook.Sheets[sheetName] : null;
  if (!ws) return { yarns: [], problems: [{ row: 0, message: "No sheet found." }], fabricQty: null, fabric: "" };
  const grid = window.XLSX.utils.sheet_to_json(ws, { header: 1, defval: "" });
  let fabric = "", fabricQty = null, headerIdx = -1;
  for (let i = 0; i < grid.length; i++) {
    const row = grid[i] || [];
    const first = String(row[0] ?? "").trim().toLowerCase();
    if (first === "fabric") fabric = String(row[1] ?? "").trim();
    if (first.startsWith("total fabric qty")) { const q = parseFloat(row[1]); if (Number.isFinite(q)) fabricQty = q; }
    if (row.some((c) => String(c ?? "").trim().toLowerCase() === "yarn count")) { headerIdx = i; break; }
  }
  if (headerIdx < 0) return { yarns: [], problems: [{ row: 0, message: "Could not find the header row (Yarn Count)." }], fabricQty, fabric };
  const headers = (grid[headerIdx] || []).map((h) => String(h ?? "").trim().toLowerCase());
  const colIndex = {};
  FLEECE_EXCEL_COLUMNS.forEach((col) => {
    const idx = headers.findIndex((h) => col.match.includes(h));
    if (idx >= 0) colIndex[col.key] = idx;
  });
  if (colIndex.countValue === undefined) return { yarns: [], problems: [{ row: headerIdx + 1, message: "The Yarn Count column is missing." }], fabricQty, fabric };
  const yarns = [], problems = [];
  let capped = false;
  for (let r = headerIdx + 1; r < grid.length; r++) {
    const row = grid[r] || [];
    const excelRow = r + 1;
    const first = String(row[0] ?? "").trim();
    if (row.every((c) => c === "" || c === null || c === undefined)) continue;
    if (first.toLowerCase() === "total" || first.toLowerCase() === "yarn calculation" || first.toLowerCase() === "sl no") break;
    if (yarns.length >= FLEECE_MAX_YARNS) {
      if (!capped) { problems.push({ row: excelRow, message: `Only the first ${FLEECE_MAX_YARNS} yarns are kept (maximum ${FLEECE_MAX_YARNS}).` }); capped = true; }
      continue;
    }
    const get = (key) => (colIndex[key] !== undefined ? row[colIndex[key]] : "");
    const label = String(get("label") ?? "").trim();
    const yarn = String(get("yarn") ?? "").trim();
    const kindRaw = String(get("kind") ?? "").trim().toLowerCase();
    const kind = kindRaw === "denier" ? "Denier" : kindRaw === "lycra" ? "Lycra" : kindRaw === "mirror" ? "Mirror" : "Ne";
    const countNum = parseFloat(get("countValue"));
    const feederRaw = get("feeder");
    const feeder = feederRaw === "" || feederRaw === null || feederRaw === undefined ? 1 : parseFloat(feederRaw);
    const slRaw = get("sl");
    const sl = slRaw === "" || slRaw === null || slRaw === undefined ? NaN : parseFloat(slRaw);
    const toNum = (v) => (v === "" || v === null || v === undefined ? NaN : parseFloat(v));
    let c = toNum(get("cotton")), p = toNum(get("poly")), o = toNum(get("others"));
    if (kind !== "Mirror" && (!Number.isFinite(countNum) || countNum <= 0)) { problems.push({ row: excelRow, message: "Yarn Count must be a number greater than 0." }); continue; }
    if (!Number.isFinite(feeder) || feeder <= 0) { problems.push({ row: excelRow, message: "Feeder must be a number greater than 0." }); continue; }
    if (!Number.isFinite(sl) || sl < 0) { problems.push({ row: excelRow, message: "Stitch Length must be a number (0 or more)." }); continue; }
    if (!Number.isFinite(c) && !Number.isFinite(p) && !Number.isFinite(o)) { c = 100; p = 0; o = 0; }
    if (!Number.isFinite(c)) c = 0;
    if (!Number.isFinite(p)) p = 0;
    if (!Number.isFinite(o)) o = 0;
    yarns.push(fleeceNormalizeYarn({
      label: label || `Yarn-${yarns.length + 1}`,
      yarn,
      kind,
      count: kind === "Ne" ? countNum : "",
      denier: (kind === "Denier" || kind === "Lycra") ? countNum : "",
      cotton: c, poly: p, others: o,
      feeder, sl,
      ...(kind === "Mirror" ? { mirror: 0 } : {}),
    }));
  }
  return { yarns, problems, fabricQty, fabric };
}
function fleeceUploadProblemsHtml(problems) {
  if (!problems.length) return "";
  const shown = problems.slice(0, 50);
  const more = problems.length - shown.length;
  return `<ul class="fleece-upload-problems">` + shown.map((p) => `<li>Row ${p.row}: ${fleeceEsc(p.message)}</li>`).join("") + `</ul>` + (more > 0 ? `<p class="fleece-upload-warn">…and ${more} more problem rows.</p>` : "");
}
async function fleeceHandleUpload(file) {
  const report = document.getElementById("fleeceExcelReport");
  const setReport = (html) => { if (report) report.innerHTML = html; };
  if (!file) return;
  if (!window.XLSX) { setReport(`<p class="fleece-upload-error">Excel support is not available in this version.</p>`); return; }
  let wb;
  try {
    const buf = await file.arrayBuffer();
    wb = window.XLSX.read(buf, { type: "array" });
  } catch (e) {
    setReport(`<p class="fleece-upload-error">Import failed — the file could not be read.</p>`);
    return;
  }
  const { yarns, problems, fabricQty, fabric } = fleeceParseUpload(wb);
  const data = fleeceCurrentData();
  if (!data) return;
  if (!yarns.length) {
    setReport(`<p class="fleece-upload-error">No valid yarn rows found in <b>${fleeceEsc(file.name)}</b>. Fill the downloaded file (one yarn per row) and upload it again.</p>` + fleeceUploadProblemsHtml(problems));
    return;
  }
  data.yarns = yarns;
  if (Number.isFinite(fabricQty)) data.fabricQty = fabricQty;
  saveFleeceCalc();
  renderFleeceMain();
  const fabricNote = fabric ? ` (file was for <b>${fleeceEsc(fabric)}</b>)` : "";
  setReport(`<p class="fleece-upload-ok">Imported <b>${yarns.length}</b> yarn${yarns.length === 1 ? "" : "s"} into <b>${fleeceEsc(fleeceTypeLabel(fleeceCalc.type))}</b> from <b>${fleeceEsc(file.name)}</b>${fabricNote}.</p>` + (problems.length ? `<p class="fleece-upload-warn">${problems.length} row${problems.length === 1 ? "" : "s"} had problems and were skipped:</p>` + fleeceUploadProblemsHtml(problems) : ""));
}
function fleeceCopyFallback(text, done, fail) {
  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed"; ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(ta);
    if (ok) done(); else fail();
  } catch (e) { fail(); }
}
function renderFleeceCalculation() {
  fleeceFillTypeSelect();
  const ready = fleeceAvailableTypes().includes(fleeceCalc.type);
  const notice = $("#fleeceFabricNotice");
  if (notice) {
    notice.classList.toggle("hidden", ready);
    if (!ready) {
      notice.innerHTML = `Yarn calculation for <b>${fleeceEsc(fleeceCalc.type)}</b> is not added yet. <button type="button" class="secondary" id="fleeceAddThisFabric">Add ${fleeceEsc(fleeceCalc.type)} Calculation</button>`;
      $("#fleeceAddThisFabric")?.addEventListener("click", () => fleeceAddFabric(fleeceCalc.type));
    }
  }
  $("#fleecePanelMain")?.classList.toggle("hidden", !ready);
  if (ready) renderFleeceMain();
}
function renderFleeceMain() {
  const data = fleeceCurrentData();
  const title = $("#fleeceMainTitle");
  if (title) title.textContent = fleeceTypeLabel(fleeceCalc.type);
  const sub = $("#fleeceMainSubtitle");
  if (sub) sub.textContent = fleeceTypeSubtitle(fleeceCalc.type);
  const body = $("#fleeceMainBody");
  const yarns = data ? data.yarns : [];
  if (body) {
    body.innerHTML = yarns.map((y, i) => {
      const countCell = y.kind === "Mirror"
        ? `<span class="fleece-readonly-count" data-count="${i}">—</span>`
        : (y.kind === "Denier" || y.kind === "Lycra")
          ? `<input data-field="denier" type="number" min="0" step="any" value="${fleeceEsc(y.denier ?? "")}">${y.kind === "Lycra" ? `<div class="fleece-lycra-count" data-lycra-count="${i}">—</div>` : ""}`
          : `<input data-field="count" type="number" min="0" step="any" value="${fleeceEsc(y.count ?? "")}">`;
      return `<tr data-yarn="${i}">
        <td><input data-field="label" value="${fleeceEsc(y.label ?? "")}"></td>
        <td><input data-field="yarn" value="${fleeceEsc(y.yarn ?? "")}"${fleeceYarnPlaceholder(y, i, data)}></td>
        <td>${countCell}</td>
        <td><input data-field="cotton" type="number" min="0" max="100" step="any" value="${fleeceEsc(y.cotton ?? "")}"></td>
        <td><input data-field="poly" type="number" min="0" max="100" step="any" value="${fleeceEsc(y.poly ?? "")}"></td>
        <td><input data-field="others" type="number" min="0" max="100" step="any" value="${fleeceEsc(y.others ?? "")}"></td>
        <td><input data-field="feeder" type="number" min="0" step="any" value="${fleeceEsc(y.feeder ?? "")}"></td>
        <td><input data-field="sl" type="number" min="0" step="any" value="${fleeceEsc(y.sl ?? "")}"></td>
        <td class="fleece-num" data-ratio="${i}">—</td>
        <td class="fleece-num" data-share="${i}">—</td>
        <td class="fleece-num" data-cotton="${i}">—</td>
        <td class="fleece-num" data-poly="${i}">—</td>
        <td class="fleece-num" data-others="${i}">—</td>
        <td class="fleece-num" data-qty="${i}">—</td>
        <td><button type="button" class="secondary fleece-remove-yarn" data-remove-yarn="${i}" title="Remove yarn" ${yarns.length <= 1 ? "disabled" : ""}>✕</button></td>
      </tr>`;
    }).join("");
  }
  const qtyInput = $("#fleeceFabricQty");
  if (qtyInput) qtyInput.value = data && data.fabricQty !== undefined && data.fabricQty !== null ? data.fabricQty : "";
  const addBtn = $("#fleeceAddYarn");
  if (addBtn) addBtn.disabled = yarns.length >= FLEECE_MAX_YARNS;
  const lycraBtn = $("#fleeceLycraToggle");
  if (lycraBtn) {
    lycraBtn.setAttribute("aria-pressed", String(yarns.some((y) => y.kind === "Lycra")));
    lycraBtn.disabled = yarns.length >= FLEECE_MAX_YARNS;
  }
  const filamentBtn = $("#fleeceFilamentToggle");
  if (filamentBtn) {
    const hasFilament = yarns.some((y) => y.kind === "Denier" && y.label === "Filament");
    filamentBtn.setAttribute("aria-pressed", String(hasFilament));
    filamentBtn.disabled = yarns.length >= FLEECE_MAX_YARNS;
  }
  fleeceRecalcMain();
}
// Updates only the calculated cells — never rebuilds the inputs, so typing
// in a row never loses focus.
function fleeceRecalcMain() {
  const data = fleeceCurrentData();
  if (!data) return;
  const rows = fleeceCompute(data);
  const setCell = (attr, i, text) => { const el = document.querySelector(`#fleeceMainBody [${attr}="${i}"]`); if (el) el.textContent = text; };
  const setText = (id, text) => { const el = $(id); if (el) el.textContent = text; };
  rows.forEach((r, i) => {
    setCell("data-ratio", i, fleeceFmt(r.ratio, 5));
    setCell("data-share", i, fleecePct(r.share));
    setCell("data-cotton", i, fleeceFmt(r.cotton, 2));
    setCell("data-poly", i, fleeceFmt(r.poly, 2));
    setCell("data-others", i, fleeceFmt(r.others, 2));
    setCell("data-qty", i, fleeceFmt(r.qty, 2));
    const countEl = document.querySelector(`#fleeceMainBody [data-count="${i}"]`);
    if (countEl) countEl.textContent = fleeceFmt(fleeceYarnCount(data.yarns[i], data), 2);
    const lycraCountEl = document.querySelector(`#fleeceMainBody [data-lycra-count="${i}"]`);
    if (lycraCountEl) {
      const c = fleeceYarnCount(data.yarns[i], data);
      lycraCountEl.textContent = Number.isFinite(c) ? `= ${fleeceFmt(c, 2)} Ne` : "—";
    }
  });
  const allFinite = (key) => rows.length > 0 && rows.every((r) => Number.isFinite(r[key]));
  const sumFinite = (key) => rows.reduce((s, r) => s + (Number.isFinite(r[key]) ? r[key] : 0), 0);
  setText("#fleeceMainRatioTotal", allFinite("ratio") ? fleeceFmt(sumFinite("ratio"), 5) : "—");
  setText("#fleeceMainConsumingTotal", allFinite("share") ? "100" : "—");
  setText("#fleeceMainCottonTotal", allFinite("cotton") ? fleeceFmt(sumFinite("cotton"), 2) : "—");
  setText("#fleeceMainPolyTotal", allFinite("poly") ? fleeceFmt(sumFinite("poly"), 2) : "—");
  setText("#fleeceMainOthersTotal", allFinite("others") ? fleeceFmt(sumFinite("others"), 2) : "—");
  setText("#fleeceMainQtyTotal", allFinite("qty") ? fleeceFmt(sumFinite("qty"), 2) : "—");
  fleeceRenderSummary(rows.map((r, i) => ({ label: fleeceYarnLabel(data.yarns[i], data), pct: r.share, qty: r.qty })));
  // Keep the A4 print report current on every change, so any print path
  // (Print button, Ctrl+P, browser menu) prints the report, not a blank page.
  const printHost = document.getElementById("fleecePrintReport");
  if (printHost) printHost.innerHTML = fleeceReportHTML();
}
function fleeceAddFabric(name) {
  const clean = String(name || "").trim();
  if (!clean) { showNotice("Enter a fabric name to add it.", "warning"); return; }
  if (fleeceAvailableTypes().includes(clean)) {
    fleeceCalc.type = clean;
    saveFleeceCalc();
    renderFleeceCalculation();
    return;
  }
  fleeceCalc.addedFabrics.push(clean);
  fleeceCalc.data[clean] = { fabricQty: 100, lycraFactor: null, yarns: FLEECE_SAMPLE_YARNS.map((y) => ({ ...y })) };
  fleeceCalc.type = clean;
  saveFleeceCalc();
  renderFleeceCalculation();
  showNotice(`${clean} yarn calculation added.`, "success");
}
function fleeceAddYarn() {
  const data = fleeceCurrentData();
  if (!data || data.yarns.length >= FLEECE_MAX_YARNS) return;
  data.yarns.push({ label: `Yarn-${data.yarns.length + 1}`, yarn: "", kind: "Ne", count: "", cotton: 100, poly: 0, others: 0, feeder: 1, sl: "" });
  saveFleeceCalc();
  renderFleeceMain();
}
function fleeceRemoveYarn(index) {
  const data = fleeceCurrentData();
  if (!data || data.yarns.length <= 1) return;
  data.yarns.splice(index, 1);
  saveFleeceCalc();
  renderFleeceMain();
}

// The Lycra / Filament buttons each ADD another row every click
// (1.0.98): multiple Lycra rows (e.g. 150D + 40D) and multiple
// Filament rows, each with its own denier / stitch length /
// composition. Remove any row with its ✕ button. Totals and the
// summary include every row.
function fleeceAddLycraRow() {
  const data = fleeceCurrentData();
  if (!data || data.yarns.length >= FLEECE_MAX_YARNS) return;
  const n = data.yarns.filter((y) => y.kind === "Lycra").length;
  data.yarns.push(fleeceNormalizeYarn({ label: n ? `Lycra-${n + 1}` : "Lycra", yarn: "", kind: "Lycra", denier: 40, cotton: 0, poly: 0, others: 100, feeder: 1, sl: 0.75 }));
  saveFleeceCalc();
  renderFleeceMain();
}
function fleeceAddFilamentRow() {
  const data = fleeceCurrentData();
  if (!data || data.yarns.length >= FLEECE_MAX_YARNS) return;
  const n = data.yarns.filter((y) => y.kind === "Denier" && String(y.label || "").startsWith("Filament")).length;
  data.yarns.push(fleeceNormalizeYarn({ label: n ? `Filament-${n + 1}` : "Filament", yarn: "", kind: "Denier", denier: 75, cotton: 0, poly: 100, others: 0, feeder: 1, sl: 2.75 }));
  saveFleeceCalc();
  renderFleeceMain();
}
// Z Summary (1.0.25) — Booking / Buyer / Dia balance summaries from the
// uploaded Z Summary file (state.snapshot.zSummary). Balance Qty. is in
// KG; tons = kg / 1000, shown with 2 decimals. Same grouping logic as
// aggregateZSummary() in z-summary-engine-proto.mjs and web/renderer.js —
// keep the three in sync. "BCT" means Booking (column C, MRP / TBC):
// the word BCT does not appear in the file.
function formatTons2(kg) {
  const tons = (Number(kg) || 0) / 1000;
  const text = tons.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `${text} Ton`;
}

// DIA-wise buckets come from M/C Dia (machine dia), not F/Dia CM
// values (205CM / 195CM removed 1.0.93): Dia up to 30, Dia > 30
// (31-36), Dia > 36, and Dia not set for blank/0/unparseable.
function zSummaryDiaBucket(row) {
  const n = parseFloat(String(row?.["M/C Dia"] ?? "").trim());
  if (!Number.isFinite(n) || n <= 0) return "Dia not set";
  if (n > 36) return "Dia > 36";
  if (n > 30) return "Dia > 30";
  return "Dia up to 30";
}
const Z_SUMMARY_DIA_ORDER = ["Dia up to 30", "Dia > 30", "Dia > 36", "Dia not set"];

function aggregateZSummary(rows) {
  const list = Array.isArray(rows) ? rows : [];
  const group = (keyOf) => {
    const map = new Map();
    for (const row of list) {
      const key = String(keyOf(row) ?? "").trim() || "Unclassified";
      const entry = map.get(key) || { key, rows: 0, kg: 0 };
      entry.rows += 1;
      // Negative (over-knit) balance counts as 0 in every total
      // (1.0.109): detail rows still show the negative honestly.
      entry.kg += Math.max(0, Number(row["Balance Qty."]) || 0);
      map.set(key, entry);
    }
    return [...map.values()].sort((a, b) => b.kg - a.kg || b.rows - a.rows || (a.key < b.key ? -1 : 1));
  };
  return {
    totalRows: list.length,
    totalKg: list.reduce((s, r) => s + Math.max(0, Number(r["Balance Qty."]) || 0), 0),
    totalKnittedKg: list.reduce((s, r) => s + (Number(r["Knitted Qty."]) || 0), 0),
    byBooking: group((r) => r.Boking),
    byBuyer: group((r) => r.Buyer),
    byDia: group(zSummaryDiaBucket)
      .sort((a, b) => Z_SUMMARY_DIA_ORDER.indexOf(a.key) - Z_SUMMARY_DIA_ORDER.indexOf(b.key)),
  };
}

function zSummaryChartSeries(groups, topN = 10) {
  const list = Array.isArray(groups) ? groups : [];
  const series = list.slice(0, topN).map((g) => ({ label: g.key, kg: g.kg, rows: g.rows }));
  const rest = list.slice(topN);
  if (rest.length) {
    series.push({
      label: "Others",
      kg: rest.reduce((s, g) => s + g.kg, 0),
      rows: rest.reduce((s, g) => s + g.rows, 0),
    });
  }
  return series;
}

function escSvgText(value) {
  return String(value ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

// Inline SVG bar chart (offline, no CDN). Top 10 groups + "Others".
// Negative bars go BELOW the zero line in red; positive bars are blue.
function zSummaryBarChart(series, title) {
  const data = Array.isArray(series) ? series : [];
  if (!data.length) return `<p class="z-summary-empty">No data to chart.</p>`;
  const W = 660;
  const H = 280;
  const left = 64;
  const right = 10;
  const top = 26;
  const bottom = 32;
  const plotW = W - left - right;
  const plotH = H - top - bottom;
  const tons = data.map((d) => (Number(d.kg) || 0) / 1000);
  const posMax = Math.max(0, ...tons);
  const negMax = Math.max(0, ...tons.map((t) => -t));
  const niceCeil = (v) => {
    if (v <= 0) return 0;
    const pow = 10 ** Math.floor(Math.log10(v));
    for (const m of [1, 2, 2.5, 5, 10]) if (m * pow >= v) return m * pow;
    return 10 * pow;
  };
  const yPos = niceCeil(posMax) || 1;
  const yNeg = niceCeil(negMax) || 0;
  const total = yPos + yNeg;
  const zeroY = top + (plotH * yPos) / total;
  const yFor = (t) => zeroY - (plotH * t) / total;
  const slot = plotW / data.length;
  const barW = Math.min(44, slot * 0.62);
  const fmtTick = (t) => (Math.abs(t) >= 100 ? String(Math.round(t)) : t.toFixed(1));
  const parts = [];
  parts.push(`<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${escSvgText(title)}" class="z-summary-svg">`);
  const ticks = [
    [yPos, `+${fmtTick(yPos)}t`],
    [yPos / 2, `+${fmtTick(yPos / 2)}t`],
    [0, "0t"],
    ...(yNeg ? [[-yNeg / 2, `-${fmtTick(yNeg / 2)}t`], [-yNeg, `-${fmtTick(yNeg)}t`]] : []),
  ];
  for (const [value, label] of ticks) {
    const y = yFor(value);
    parts.push(`<line x1="${left}" y1="${y.toFixed(1)}" x2="${W - right}" y2="${y.toFixed(1)}" class="z-chart-grid${value === 0 ? " z-chart-zero" : ""}"/><text x="${left - 6}" y="${(y + 3).toFixed(1)}" class="z-chart-tick" text-anchor="end">${escSvgText(label)}</text>`);
  }
  data.forEach((d, i) => {
    const t = tons[i];
    const x = left + (i * slot + (slot - barW) / 2);
    const y = t >= 0 ? yFor(t) : zeroY;
    const h = Math.max(t === 0 ? 0 : 1.5, Math.abs(yFor(t) - zeroY));
    const label = d.label.length > 12 ? `${d.label.slice(0, 11)}…` : d.label;
    parts.push(`<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${h.toFixed(1)}" class="${t < 0 ? "z-chart-bar-negative" : "z-chart-bar"}" rx="2"><title>${escSvgText(d.label)} — ${formatTons2(d.kg)}</title></rect>`);
    parts.push(`<text x="${(x + barW / 2).toFixed(1)}" y="${(t >= 0 ? y - 5 : y + h + 12).toFixed(1)}" class="z-chart-value" text-anchor="middle">${escSvgText(fmtTick(t))}t</text>`);
    parts.push(`<text x="${(x + barW / 2).toFixed(1)}" y="${H - 10}" class="z-chart-label" text-anchor="middle"><title>${escSvgText(d.label)}</title>${escSvgText(label)}</text>`);
  });
  parts.push("</svg>");
  return parts.join("");
}

const Z_SUMMARY_DETAIL_COLUMNS = [
  "Buyer", "Order NO", "Boking", "Style", "Material Number",
  "Material Description", "Color", "F/Dia", "Knitted Qty.", "Balance Qty.",
];

function zSummaryGroupTable(tableEl, groups, dim, title) {
  const table = tableEl;
  table.innerHTML = "";
  const head = document.createElement("thead");
  const headerRow = document.createElement("tr");
  for (const text of [title, "Balance (Ton)"]) {
    const cell = document.createElement("th");
    cell.textContent = text;
    headerRow.appendChild(cell);
  }
  head.appendChild(headerRow);
  table.appendChild(head);
  const body = document.createElement("tbody");
  for (const group of groups) {
    const row = document.createElement("tr");
    row.className = "z-summary-row";
    row.tabIndex = 0;
    row.dataset.zDim = dim;
    row.dataset.zKey = group.key;
    row.title = `Click to see ${group.key} detail`;
    const name = document.createElement("td");
    name.textContent = group.key;
    const balance = document.createElement("td");
    balance.textContent = formatTons2(group.kg);
    balance.className = "numeric-cell";
    if (group.kg < 0) balance.classList.add("negative-value");
    row.append(name, balance);
    body.appendChild(row);
  }
  table.appendChild(body);
}

function renderZSummarySection() {
  const section = $("#zSummarySection");
  if (!section) return;
  const rows = state.snapshot.zSummary || [];
  const meta = state.snapshot.zSummaryMeta || null;
  const metaEl = $("#zSummaryMeta");
  if (metaEl) {
    metaEl.textContent = meta?.uploadedAt ? `Last updated ${new Date(meta.uploadedAt).toLocaleDateString("en-GB")}` : "";
  }
  const cardsEl = $("#zSummaryCards");
  const groupsEl = $("#zSummaryGroups");
  const drillEl = $("#zSummaryDrilldown");
  if (!rows.length) {
    if (cardsEl) cardsEl.innerHTML = `<p class="z-summary-empty">Upload the latest Z Summary file to see MRP / TBC, BUYER, Booking and DIA balances here.</p>`;
    if (groupsEl) groupsEl.classList.add("hidden");
    if (drillEl) drillEl.classList.add("hidden");
    ["#zSummaryBuyerChart", "#zSummaryBookingChart", "#zSummaryDiaChart"].forEach((sel) => { const el = $(sel); if (el) el.innerHTML = ""; });
    ["#zSummaryBuyerTable", "#zSummaryBookingTable", "#zSummaryDiaTable"].forEach((sel) => { const el = $(sel); if (el) el.innerHTML = ""; });
    return;
  }
  const agg = aggregateZSummary(rows);
  const drill = state.zSummaryDrilldown || null;
  if (drill) {
    if (cardsEl) cardsEl.innerHTML = "";
    if (groupsEl) groupsEl.classList.add("hidden");
    renderZSummaryDrilldown(drill, agg);
    return;
  }
  if (groupsEl) groupsEl.classList.remove("hidden");
  if (drillEl) drillEl.classList.add("hidden");
  const mrp = agg.byBooking.find((g) => g.key === "MRP");
  const tbc = agg.byBooking.find((g) => g.key === "TBC");
  const cardDefs = [
    { label: "Overall Balance", value: agg.totalKg },
    { label: "MRP Balance", value: mrp?.kg || 0 },
    { label: "TBC Balance", value: tbc?.kg || 0 },
  ];
  if (cardsEl) {
    cardsEl.replaceChildren(...cardDefs.map((card) => {
      const el = document.createElement("article");
      el.className = card.value < 0 ? "negative" : card.value > 0 ? "positive" : "zero";
      const label = document.createElement("small");
      label.textContent = card.label;
      const total = document.createElement("strong");
      total.textContent = formatTons2(card.value);
      el.append(label, total);
      return el;
    }));
  }
  const buyerChart = $("#zSummaryBuyerChart");
  if (buyerChart) buyerChart.innerHTML = zSummaryBarChart(zSummaryChartSeries(agg.byBuyer), "BUYER-wise balance");
  const bookingChart = $("#zSummaryBookingChart");
  if (bookingChart) bookingChart.innerHTML = zSummaryBarChart(zSummaryChartSeries(agg.byBooking), "Booking-wise balance");
  const diaChart = $("#zSummaryDiaChart");
  if (diaChart) diaChart.innerHTML = zSummaryBarChart(zSummaryChartSeries(agg.byDia), "DIA-wise balance");
  zSummaryGroupTable($("#zSummaryBuyerTable"), agg.byBuyer, "buyer", "Buyer");
  zSummaryGroupTable($("#zSummaryBookingTable"), agg.byBooking, "booking", "Booking");
  zSummaryGroupTable($("#zSummaryDiaTable"), agg.byDia, "dia", "Dia");
}

function renderZSummaryDrilldown(drill, agg) {
  const drillEl = $("#zSummaryDrilldown");
  if (!drillEl) return;
  const rows = state.snapshot.zSummary || [];
  const keyOf = drill.dim === "buyer" ? ((r) => r.Buyer) : drill.dim === "booking" ? ((r) => r.Boking) : zSummaryDiaBucket;
  const groupRows = rows.filter((r) => (String(keyOf(r) ?? "").trim() || "Unclassified") === drill.key);
  const subKg = groupRows.reduce((s, r) => s + Math.max(0, Number(r["Balance Qty."]) || 0), 0);
  const shown = groupRows.slice(0, 500);
  const dimLabel = drill.dim === "buyer" ? "Buyer" : drill.dim === "booking" ? "Booking" : "Dia (M/C Dia)";
  drillEl.classList.remove("hidden");
  drillEl.innerHTML = "";
  const head = document.createElement("div");
  head.className = "z-summary-drill-head";
  const back = document.createElement("button");
  back.type = "button";
  back.className = "secondary";
  back.id = "zSummaryBackBtn";
  back.textContent = "← Back to summaries";
  const title = document.createElement("h4");
  title.textContent = `${dimLabel}: ${drill.key}`;
  const sub = document.createElement("span");
  sub.className = "z-summary-drill-sub";
  sub.textContent = `Balance ${formatTons2(subKg)}`;
  if (subKg < 0) sub.classList.add("negative-value");
  head.append(back, title, sub);
  drillEl.appendChild(head);
  const wrap = document.createElement("div");
  wrap.className = "table-scroll z-summary-table-scroll";
  const table = document.createElement("table");
  const thead = document.createElement("thead");
  const headerRow = document.createElement("tr");
  for (const col of Z_SUMMARY_DETAIL_COLUMNS) {
    const cell = document.createElement("th");
    cell.textContent = col;
    headerRow.appendChild(cell);
  }
  thead.appendChild(headerRow);
  table.appendChild(thead);
  const body = document.createElement("tbody");
  for (const row of shown) {
    const tr = document.createElement("tr");
    for (const col of Z_SUMMARY_DETAIL_COLUMNS) {
      const cell = document.createElement("td");
      const value = row[col] ?? "";
      if (col === "Knitted Qty." || col === "Balance Qty.") {
        cell.textContent = Number(value || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
        cell.className = "numeric-cell";
        if (col === "Balance Qty." && Number(value) < 0) cell.classList.add("negative-value");
      } else {
        cell.textContent = String(value);
        cell.title = cell.textContent;
      }
      tr.appendChild(cell);
    }
    body.appendChild(tr);
  }
  table.appendChild(body);
  wrap.appendChild(table);
  drillEl.appendChild(wrap);
  if (groupRows.length > shown.length) {
    const note = document.createElement("p");
    note.className = "z-summary-note";
    note.textContent = "Showing the first part only — download the Excel file for the complete detail.";
    drillEl.appendChild(note);
  }
}

// Dia Wise Excel-style filters (user 2026-12-19): each column header
// opens the shared Excel filter menu (search + multi-select
// checkboxes + Select All/Clear + OK/Cancel). Options cascade from
// the other active column filters and the search box, like Excel.
function diaRowsForFilterOptions(excludedColumn = "") {
  const term = normalizedSearchText($("#diaSummarySearch")?.value || "");
  let rows = (state.snapshot.diaWiseSummary || []).filter((row) =>
    !term || normalizedSearchText(Object.values(row).join(" ")).includes(term));
  if (state.excelFilters.diaWiseSummary?.size) {
    rows = rows.filter((row) => [...state.excelFilters.diaWiseSummary.entries()].every(([column, excluded]) =>
      column === excludedColumn || !excluded.has(excelValue(row, column))));
  }
  return rows;
}

function renderDiaActiveFilters(source) {
  const panel = $("#diaActiveFilters");
  const container = $("#diaActiveFilterChips");
  if (!panel || !container) return;
  const filters = state.excelFilters.diaWiseSummary || new Map();
  panel.classList.toggle("hidden", filters.size === 0);
  container.replaceChildren(...[...filters.entries()].map(([column, excluded]) => {
    const all = [...new Set((source || []).map((row) => excelValue(row, column)))];
    const selected = all.filter((value) => !excluded.has(value));
    const chip = document.createElement("span");
    const text = selected.length ? `${column}: ${compactFilterValues(selected)}` : `${column}: (none selected)`;
    chip.append(document.createTextNode(text));
    const remove = document.createElement("button");
    remove.type = "button";
    remove.textContent = "×";
    remove.title = `Remove ${column} filter`;
    remove.dataset.diaFilterRemove = column;
    chip.append(remove);
    return chip;
  }));
}

function renderDiaWiseSummary() {
  renderZSummarySection();
  const source = state.snapshot.diaWiseSummary || [];
  const term = normalizedSearchText($("#diaSummarySearch")?.value || "");
  state.filteredDiaWiseSummary = applyExcelFilters(source.filter((row) =>
    !term || normalizedSearchText(Object.values(row).join(" ")).includes(term)), "diaWiseSummary");
  const rows = state.filteredDiaWiseSummary;
  $("#diaSummaryMatches").textContent = "";
  renderDiaActiveFilters(source);
  // Totals are ALWAYS recomputed from the rows actually loaded (the
  // uploaded file), never from a cached/seed Total row (1.0.93: the
  // heading stayed at the seed 2598 Ton after a new upload).
  const totalFor = (column) => rows.reduce((sum, row) => sum + Math.max(0, diaNumber(row, column)), 0);
  const zRows = state.snapshot.zSummary || [];
  $("#diaKnittingBalance").textContent = zRows.length
    ? formatTons2(zRows.reduce((sum, row) => sum + Math.max(0, Number(row["Balance Qty."]) || 0), 0))
    : formatTons(totalFor("Knitting Balance"));

  const balanceGrid = $("#diaBalanceGrid");
  balanceGrid.replaceChildren(...DIA_BALANCE_COLUMNS.map((column) => {
    const value = totalFor(column);
    const card = document.createElement("article");
    card.className = value < 0 ? "negative" : value > 0 ? "positive" : "zero";
    const label = document.createElement("small");
    label.textContent = column;
    const total = document.createElement("strong");
    total.textContent = formatTons(value);
    card.append(label, total);
    return card;
  }));

  const table = $("#diaSummaryTable");
  table.innerHTML = "";
  const columns = source.length ? Object.keys(source[0]) : [];
  if (!columns.length) {
    const body = document.createElement("tbody");
    const row = document.createElement("tr");
    const cell = document.createElement("td");
    cell.textContent = "Dia Wise Summary sheet is not available. Press Update Now after adding the latest Circular Knitting workbook.";
    row.appendChild(cell);
    body.appendChild(row);
    table.appendChild(body);
    return;
  }
  const widths = columns.map((column) => {
    const longest = Math.max(column.length, ...rows.slice(0, 100).map((row) => String(row[column] ?? "").length));
    return Math.min(230, Math.max(90, longest * 6 + 24));
  });
  const colgroup = document.createElement("colgroup");
  widths.forEach((width) => {
    const col = document.createElement("col");
    col.style.width = `${width}px`;
    colgroup.appendChild(col);
  });
  table.appendChild(colgroup);
  table.style.width = `${widths.reduce((sum, width) => sum + width, 0)}px`;
  const head = document.createElement("thead");
  const headerRow = document.createElement("tr");
  columns.forEach((column) => {
    const cell = document.createElement("th");
    cell.title = `${column} — click to filter like Excel, double-click to clear all filters`;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "table-filter-button dia-filter-button";
    if (state.excelFilters.diaWiseSummary?.has(column)) button.classList.add("filtered");
    button.dataset.tableType = "diaWiseSummary";
    button.dataset.column = column;
    button.setAttribute("aria-label", `Filter ${column}`);
    const label = document.createElement("span");
    label.textContent = column;
    const arrow = document.createElement("i");
    arrow.textContent = "▼";
    button.append(label, arrow);
    cell.appendChild(button);
    headerRow.appendChild(cell);
  });
  head.appendChild(headerRow);
  table.appendChild(head);
  const body = document.createElement("tbody");
  rows.forEach((row) => {
    const tableRow = document.createElement("tr");
    columns.forEach((column) => {
      const cell = document.createElement("td");
      const value = row[column] ?? "";
      cell.textContent = String(value);
      cell.title = cell.textContent;
      if (DIA_BALANCE_COLUMNS.includes(column) || ["Order Qty", "Knitting QTY.", "Knitting Balance", "Yarn Balance"].includes(column)) {
        const numeric = diaNumber(row, column);
        cell.classList.add("numeric-cell");
        if (numeric < 0) cell.classList.add("negative-value");
      }
      tableRow.appendChild(cell);
    });
    body.appendChild(tableRow);
  });
  table.appendChild(body);
}

function compactFilterValues(values) {
  if (values.length <= 8) return values.join(", ");
  return `${values.slice(0, 6).join(", ")} +${values.length - 6} more`;
}

function renderActiveSummaryFilters() {
  const chips = [];
  for (const [column, selected] of state.summaryValueSelections.entries()) {
    selected.forEach((value) => chips.push({
      key: column,
      value,
      label: value,
    }));
  }
  if (state.summaryCategorySelected.size !== SUMMARY_CATEGORIES.length) {
    [...state.summaryCategorySelected].forEach((value) => chips.push({
      key: "__category__",
      value,
      label: value,
    }));
  }
  const panel = $("#summaryActiveFilters");
  const container = $("#summaryActiveFilterChips");
  panel.classList.toggle("hidden", chips.length === 0);
  container.replaceChildren(...chips.map(({ key, value, label }) => {
    const chip = document.createElement("span");
    chip.append(document.createTextNode(label));
    const remove = document.createElement("button");
    remove.type = "button";
    remove.textContent = "×";
    remove.title = value
      ? `Remove ${value} from ${key}`
      : `Clear ${key === "__category__" ? "Machine / Dia / Fabric Type" : key} filter`;
    remove.dataset.summaryFilterKey = key;
    if (value) remove.dataset.summaryFilterValue = value;
    chip.append(remove);
    return chip;
  }));
}

function updateSummaryFieldFilterButtons() {
  $$("#summary .summary-field-filter-button").forEach((button) => {
    const selected = state.summaryValueSelections.get(button.dataset.column);
    button.classList.toggle("active", Boolean(selected?.size));
    button.textContent = selected?.size
      ? `${selected.size.toLocaleString()} selected`
      : "Search and select...";
    button.title = selected?.size
      ? `${selected.size} value(s) selected. Click to change.`
      : `Select multiple ${button.dataset.column} values`;
  });
}

function populateSummarySearchOptions() {
  const mappings = [
    ["Buyer", "summaryBuyerOptions"],
    ["Order NO", "summaryOrderOptions"],
    ["SO-Item", "summarySoItemOptions"],
    ["Style", "summaryStyleOptions"],
    ["Material Number", "summaryMaterialOptions"],
    ["Material Description", "summaryDescriptionOptions"],
  ];
  for (const [column, listId] of mappings) {
    const list = $(`#${listId}`);
    if (!list) continue;
    const values = [...new Set(
      (state.snapshot.summary || [])
        .map((row) => String(row[column] ?? "").trim())
        .filter(Boolean),
    )].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    list.replaceChildren(...values.map((value) => {
      const option = document.createElement("option");
      option.value = value;
      return option;
    }));
  }
}

function rowMatchesSummaryCategory(row, category) {
  const machineDia = String(row["M/C Dia"] ?? "").trim();
  const searchable = Object.values(row).map((value) => String(value ?? "")).join(" ");
  if (category === "NEED DIA") return !machineDia || machineDia === "0";
  if (category === "L/RIB") return /l\s*\/\s*rib/i.test(searchable);
  if (category === "RIB") return /\brib\b/i.test(searchable) && !/l\s*\/\s*rib/i.test(searchable);
  if (category === "L/S/J") return /l\s*\/\s*s\s*\/\s*j/i.test(searchable);
  return searchValueMatches(searchable, category);
}

function summaryRowsForFilterOptions(excludedColumn = "") {
  const columnFilters = $$('[data-summary-column]')
    .map((input) => ({ column: input.dataset.summaryColumn, value: input.value.trim() }))
    .filter((filter) => filter.value && filter.column !== excludedColumn);
  const categoryFilterActive = excludedColumn !== "__category__"
    && state.summaryCategorySelected.size !== SUMMARY_CATEGORIES.length;
  let rows = (state.snapshot.summary || []).filter((row) =>
    columnFilters.every((filter) => valueMatchesAllTerms(row[filter.column], filter.value))
    && [...state.summaryValueSelections.entries()].every(([column, selected]) =>
      column === excludedColumn || selected.has(excelValue(row, column)))
    && (!categoryFilterActive
      || [...state.summaryCategorySelected].some((category) => rowMatchesSummaryCategory(row, category))),
  );
  if (state.excelFilters.summary?.size) {
    rows = rows.filter((row) => [...state.excelFilters.summary.entries()].every(([column, excluded]) =>
      column === excludedColumn || !excluded.has(excelValue(row, column))));
  }
  return rows;
}

function pruneDependentSummarySelections(protectedColumn) {
  for (const [column, selected] of [...state.summaryValueSelections.entries()]) {
    if (column === protectedColumn) continue;
    const available = new Set(summaryRowsForFilterOptions(column).map((row) => excelValue(row, column)));
    for (const value of [...selected]) {
      if (!available.has(value)) selected.delete(value);
    }
    if (!selected.size) state.summaryValueSelections.delete(column);
  }
  if (protectedColumn !== "__category__"
    && state.summaryCategorySelected.size !== SUMMARY_CATEGORIES.length) {
    const relatedRows = summaryRowsForFilterOptions("__category__");
    const availableCategories = new Set(SUMMARY_CATEGORIES.filter((category) =>
      relatedRows.some((row) => rowMatchesSummaryCategory(row, category))));
    state.summaryCategorySelected = new Set(
      [...state.summaryCategorySelected].filter((category) => availableCategories.has(category)),
    );
    if (!state.summaryCategorySelected.size) {
      state.summaryCategorySelected = new Set(SUMMARY_CATEGORIES);
    }
  }
}

function renderSummaryCategoryOptions() {
  const container = $("#summaryCategoryOptions");
  const relatedRows = summaryRowsForFilterOptions("__category__");
  const availableCategories = SUMMARY_CATEGORIES.filter((category) =>
    relatedRows.some((row) => rowMatchesSummaryCategory(row, category)));
  container.replaceChildren(...availableCategories.map((category) => {
    const label = document.createElement("label");
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.value = category;
    checkbox.checked = state.summaryCategorySelected.has(category);
    const span = document.createElement("span");
    span.textContent = category;
    label.append(checkbox, span);
    return label;
  }));
  const selected = state.summaryCategorySelected.size;
  $("#summaryCategoryButton").textContent = selected === SUMMARY_CATEGORIES.length
    ? "All results ▾"
    : selected === 0
      ? "No category selected ▾"
      : `${selected} categories selected ▾`;
  updateSummaryCategoryToggleLabel();
}

function updateSummaryCategoryToggleLabel() {
  const checkboxes = $$("#summaryCategoryOptions input");
  const allChecked = checkboxes.length > 0 && checkboxes.every((checkbox) => checkbox.checked);
  $("#summaryCategoryToggleAll").textContent = allChecked ? "Clear All" : "Select All";
}

function currentExcelSource() {
  if (!state.openExcelFilter) return [];
  return sourceRowsFor(state.openExcelFilter.tableType);
}

function renderExcelValueList() {
  if (!state.openExcelFilter) return;
  const { column, pendingExcluded, pendingSelected, allValues, summaryTopMode, valueFilterTable } = state.openExcelFilter;
  const term = $("#excelValueSearch").value.trim().toLowerCase();
  const matching = term
    ? allValues.filter((value) => value.toLowerCase().includes(term))
    : allValues;
  const visible = matching.slice(0, 400);
  const list = $("#excelValueList");
  list.innerHTML = "";

  for (const value of visible) {
    const label = document.createElement("label");
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.checked = summaryTopMode ? pendingSelected.has(value) : !pendingExcluded.has(value);
    checkbox.addEventListener("change", () => {
      if (summaryTopMode) {
        if (checkbox.checked) pendingSelected.add(value);
        else pendingSelected.delete(value);
        const selections = valueFilterTable === "materials"
          ? state.materialValueSelections
          : state.summaryValueSelections;
        if (pendingSelected.size) selections.set(column, new Set(pendingSelected));
        else selections.delete(column);
        if (valueFilterTable === "materials") pruneDependentMaterialSelections(column);
        else pruneDependentSummarySelections(column);
        refreshFilteredTable(valueFilterTable);
      } else if (checkbox.checked) {
        pendingExcluded.delete(value);
      } else {
        pendingExcluded.add(value);
      }
      $("#excelSelectAll").checked = pendingExcluded.size === 0;
      $("#excelSelectAll").indeterminate = pendingExcluded.size > 0 && pendingExcluded.size < allValues.length;
      updateExcelSelectAllLabel();
      renderExcelPendingSelection();
    });
    const text = document.createElement("span");
    text.textContent = value;
    label.append(checkbox, text);
    list.appendChild(label);
  }

  if ($("#excelFilterNote")) {
    $("#excelFilterNote").textContent = matching.length > visible.length ? "Type to search for more values." : "";
  }
  if ($("#excelSelectAll")) $("#excelSelectAll").checked = summaryTopMode ? false : pendingExcluded.size === 0;
  if ($("#excelSelectAll")) $("#excelSelectAll").indeterminate = summaryTopMode ? false : pendingExcluded.size > 0 && pendingExcluded.size < allValues.length;
  updateExcelSelectAllLabel();
  renderExcelPendingSelection();
}

function updateExcelSelectAllLabel() {
  const menu = $("#excelFilterMenu");
  const label = menu.querySelector(".excel-select-all span");
  if (!label) return;
  label.textContent = menu.classList.contains("summary-top-excel-filter")
    ? ($("#excelSelectAll").checked ? "Clear All" : "Select All")
    : "(Select All)";
}

function renderExcelPendingSelection() {
  const container = $("#excelPendingSelection");
  const menu = $("#excelFilterMenu");
  if (!state.openExcelFilter || menu.classList.contains("summary-top-excel-filter")) {
    container.classList.add("hidden");
    container.replaceChildren();
    return;
  }
  const { allValues, pendingExcluded } = state.openExcelFilter;
  const included = allValues.filter((value) => !pendingExcluded.has(value));
  const showIncluded = included.length <= pendingExcluded.size;
  const values = showIncluded ? included : [...pendingExcluded];
  const heading = document.createElement("b");
  if (pendingExcluded.size === 0) heading.textContent = "All results selected";
  else if (included.length === 0) heading.textContent = "No value selected";
  else heading.textContent = showIncluded ? `Selected (${included.length})` : `Excluded (${pendingExcluded.size})`;
  const chips = document.createElement("div");
  const visible = values.slice(0, 10);
  visible.forEach((value) => {
    const chip = document.createElement("span");
    chip.append(document.createTextNode(value));
    const remove = document.createElement("button");
    remove.type = "button";
    remove.textContent = "×";
    remove.dataset.pendingFilterValue = value;
    remove.dataset.pendingFilterMode = showIncluded ? "included" : "excluded";
    chip.append(remove);
    chips.append(chip);
  });
  if (values.length > visible.length) {
    const more = document.createElement("em");
    more.textContent = `+${values.length - visible.length} more`;
    chips.append(more);
  }
  container.classList.remove("hidden");
  container.replaceChildren(heading, chips);
}

function closeExcelFilter() {
  $("#excelFilterMenu").classList.add("hidden");
  state.openExcelFilter = null;
}

function openExcelFilter(button) {
  const tableType = button.dataset.tableType;
  const column = button.dataset.column;
  const summaryTopMode = button.classList.contains("summary-field-filter-button");
  const valueFilterTable = button.dataset.valueFilter || (summaryTopMode ? "summary" : "");
  const sourceRows = valueFilterTable === "materials"
    ? materialRowsForFilterOptions(column)
    : summaryTopMode
      ? summaryRowsForFilterOptions(column)
      : tableType === "materials"
        ? materialRowsForFilterOptions(column)
        : tableType === "summary"
          ? summaryRowsForFilterOptions(column)
          : tableType === "diaWiseSummary"
            ? diaRowsForFilterOptions(column)
            : finishTypeRowsForFilterOptions(column);
  const allValues = [...new Set(sourceRows.map((row) => excelValue(row, column)))]
    .sort((left, right) => left.localeCompare(right, undefined, { numeric: true }));
  const saved = state.excelFilters[tableType].get(column);
  state.openExcelFilter = {
    tableType,
    column,
    allValues,
    pendingExcluded: new Set(saved || []),
    pendingSelected: new Set(summaryTopMode
      ? ((valueFilterTable === "materials" ? state.materialValueSelections : state.summaryValueSelections).get(column) || [])
      : []),
    summaryTopMode,
    valueFilterTable,
  };
  $("#excelFilterTitle").textContent = column;
  $("#excelValueSearch").value = "";
  const menu = $("#excelFilterMenu");
  menu.classList.toggle("summary-top-excel-filter", summaryTopMode);
  if ($("#applyExcelFilter")) $("#applyExcelFilter").classList.toggle("hidden", summaryTopMode);
  if ($("#cancelExcelFilter")) $("#cancelExcelFilter").classList.toggle("hidden", summaryTopMode);
  if ($("#clearExcelFilter")) $("#clearExcelFilter").classList.toggle("hidden", summaryTopMode);
  menu.classList.remove("hidden");
  const rect = button.getBoundingClientRect();
  const menuWidth = summaryTopMode ? 330 : 242;
  const left = Math.min(Math.max(8, rect.left), window.innerWidth - menuWidth - 8);
  const menuHeight = summaryTopMode ? 455 : 340;
  const top = Math.min(rect.bottom + 4, window.innerHeight - menuHeight);
  menu.style.left = `${left}px`;
  menu.style.top = `${Math.max(8, top)}px`;
  renderExcelValueList();
  $("#excelValueSearch").focus();
}

function refreshFilteredTable(tableType) {
  if (tableType === "diaWiseSummary") { renderDiaWiseSummary(); return; }
  state.currentPage[tableType] = 1;
  if (tableType === "materials") renderMaterials();
  else if (tableType === "summary") renderSummary();
  else renderFinishType();
}

function renderState() {
  const { snapshot } = state;
  state.selectedRows.materials.clear();
  state.selectedRows.summary.clear();
  state.selectedRows.finishType.clear();
  $("#materialCount").textContent = (snapshot.materials || []).length.toLocaleString();
  $("#summaryCount").textContent = (snapshot.summary || []).length.toLocaleString();
  state.summaryOptionsReady = false;
  $("#lastUpdate").textContent = formatDate(snapshot.updatedAt);
  $("#dataStatus").textContent = snapshot.updatedAt ? "Available online" : "Update required";
  $("#sideUpdated").textContent = snapshot.updatedAt ? `Updated ${formatDate(snapshot.updatedAt)}` : "No local update";
  $("#materialSource").textContent = snapshot.sources?.materials
    ? `${snapshot.sources.materials.filename} · ${formatDate(snapshot.sources.materials.modifiedAt)}`
    : "Waiting for first update";
  $("#summarySource").textContent = snapshot.sources?.summary
    ? `${snapshot.sources.summary.filename} · ${formatDate(snapshot.sources.summary.modifiedAt)}`
    : "Waiting for first update";
  $("#materialFileUpdated").textContent = snapshot.sources?.materials
    ? formatDate(snapshot.sources.materials.modifiedAt)
    : "Not updated yet";
  $("#materialFileName").textContent = "";
  $("#summaryFileUpdated").textContent = snapshot.sources?.summary
    ? formatDate(snapshot.sources.summary.modifiedAt)
    : "Not updated yet";
  $("#summaryFileName").textContent = "";
  if (state.view === "materials") renderMaterials();
  if (state.view === "summary") {
    populateSummarySearchOptions();
    state.summaryOptionsReady = true;
    renderSummary();
  }
  if (state.view === "diaWiseSummary") renderDiaWiseSummary();
  if (state.view === "manpower") refreshManpowerState();
  if (state.view === "machineProfile") refreshMachineProfileState();
  renderOverviewStatus();
  updateHeaderLastUpdated();
}

function renderOverviewStatus() {
  const list = $("#overviewDepartmentStatus");
  if (!list) return;
  list.innerHTML = "";
  const moduleRows = [
    {
      name: "Fabric Material Code",
      file: state.snapshot.sources?.materials?.filename,
      updatedAt: state.snapshot.sources?.materials?.modifiedAt,
      view: "materials",
    },
  ];
  const departmentRows = (state.departments || []).map((department, index) => {
    const status = state.departmentStatuses?.[department];
    const summarySource = index === 0 ? state.snapshot.sources?.summary : null;
    return {
      name: department,
      file: status?.file || summarySource?.filename,
      updatedAt: status?.uploadedAt || summarySource?.modifiedAt,
      view: index === 0 ? "summary" : "department",
      department,
    };
  });
  const rows = [...moduleRows, ...departmentRows];
  const availableDepartments = departmentRows.filter((row) => row.file).length;
  $("#departmentFilesCount").textContent = `${availableDepartments} / ${departmentRows.length}`;
  $("#overviewStatusSummary").textContent = `${rows.filter((row) => row.file).length} of ${rows.length} modules ready`;
  rows.forEach((item) => {
    const row = document.createElement("button");
    row.className = `overview-status-row ${item.file ? "ready" : "waiting"}`;
    const name = document.createElement("span");
    name.innerHTML = `<i></i><b></b>`;
    name.querySelector("b").textContent = item.name;
    const file = document.createElement("span");
    file.textContent = "";
    const updated = document.createElement("span");
    updated.textContent = item.updatedAt ? formatDate(item.updatedAt) : "Not updated yet";
    const status = document.createElement("em");
    status.textContent = item.file ? "Available" : "Pending";
    row.append(name, file, updated, status);
    row.addEventListener("click", () => {
      if (item.department) state.department = item.department;
      changeView(item.view);
    });
    list.appendChild(row);
  });
}

function setConnection(online, message) {
  $("#connection").textContent = online ? "● Online" : "● Connection problem";
  $("#connection").className = `connection ${online ? "online" : "offline"}`;
  $("#sideStatus").className = `side-status ${online ? "" : "offline"}`;
  $("#sideStatus b").textContent = online ? "Online" : "Connection problem";
  if (message) $("#sideUpdated").textContent = message;
}

// ---------------------------------------------------------------------------
// Professional Calculator (header button): a floating ERP-style panel.
// It never changes the current module or page. Keyboard works while it is
// open. Evaluation is a small tokenizer with correct precedence — no eval().
// ---------------------------------------------------------------------------
const calc = { expr: "", fresh: true, error: false };
function calcSetDisplay(value) {
  const el = $("#calculatorDisplay");
  if (el) el.textContent = value;
}
function calcFormatResult(value) {
  if (!Number.isFinite(value)) return "Error";
  const rounded = Math.round(value * 1e10) / 1e10;
  let text = String(rounded);
  if (text.length > 15) text = Number(rounded).toPrecision(12).replace(/\.?0+$/, "");
  return text;
}
function calcEvaluate(expr) {
  // Tokens: numbers (with at most one ".") and + - × ÷ operators. %
  // uses standard calculator semantics (1.0.93): 100 + 10% = 110 and
  // 100 - 10% = 90 (percent of the left value), 100 × 10% = 10,
  // standalone 50% = 0.5.
  const tokens = [];
  let current = "";
  const flush = () => {
    if (current !== "" && current !== "-") tokens.push(parseFloat(current));
    current = "";
  };
  for (let i = 0; i < expr.length; i += 1) {
    const ch = expr[i];
    if (/[0-9.]/.test(ch)) {
      current += ch;
    } else if (ch === "%") {
      flush();
      const last = tokens[tokens.length - 1];
      if (typeof last === "number") tokens[tokens.length - 1] = { pct: last };
      else return NaN;
    } else if ("+-×÷".includes(ch)) {
      // A leading minus (or a minus after an operator) starts a negative number.
      if (ch === "-" && current === "" && (tokens.length === 0 || typeof tokens[tokens.length - 1] === "string")) {
        current = "-";
      } else {
        flush();
        tokens.push(ch);
      }
    } else {
      return NaN;
    }
  }
  flush();
  if (!tokens.length) return NaN;
  if (typeof tokens[tokens.length - 1] === "string") return NaN;
  const pctValue = (token) => (typeof token === "number" ? token : token && typeof token.pct === "number" ? token.pct / 100 : NaN);
  // First pass: × and ÷.
  const first = [];
  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i];
    if (token === "×" || token === "÷") {
      const left = pctValue(first.pop());
      const right = pctValue(tokens[i + 1]);
      if (!Number.isFinite(left) || !Number.isFinite(right)) return NaN;
      if (token === "÷" && right === 0) return NaN;
      first.push(token === "×" ? left * right : left / right);
      i += 1;
    } else {
      first.push(token);
    }
  }
  // Second pass: + and -.
  let result = pctValue(first[0]);
  if (!Number.isFinite(result)) return NaN;
  for (let i = 1; i < first.length; i += 2) {
    const op = first[i];
    const raw = first[i + 1];
    // After + or -, a percent operand is a percent OF the running
    // result: 100 + 10% = 110 (order 100 kg + 10% process loss).
    const right = raw && typeof raw.pct === "number" ? (result * raw.pct) / 100 : raw;
    if (typeof right !== "number" || !Number.isFinite(right)) return NaN;
    if (op === "+") result += right;
    else if (op === "-") result -= right;
    else return NaN;
  }
  return result;
}
function calcCurrentNumber() {
  const parts = calc.expr.split(/[+×÷-]/);
  return parts[parts.length - 1] || "";
}
function calcInput(key) {
  const panel = $("#calculatorPanel");
  if (!panel) return;
  if (calc.error && key !== "C" && key !== "⌫") {
    calc.expr = "";
    calc.error = false;
  }
  if (key === "C") {
    calc.expr = "";
    calc.fresh = true;
    calc.error = false;
    calcSetDisplay("0");
    return;
  }
  if (key === "⌫") {
    calc.expr = calc.expr.slice(0, -1);
    calc.fresh = false;
    calcSetDisplay(calc.expr === "" ? "0" : calc.expr);
    return;
  }
  if (key === "=") {
    if (calc.expr === "") return;
    const value = calcEvaluate(calc.expr);
    if (Number.isNaN(value)) {
      calc.error = true;
      calcSetDisplay("Error");
      calc.expr = "";
    } else {
      const text = calcFormatResult(value);
      calc.expr = text;
      calc.fresh = true;
      calcSetDisplay(text);
    }
    return;
  }
  if (key === "%") {
    if (calc.expr === "" || /[+×÷-]$/.test(calc.expr)) return;
    calc.expr += "%";
    calc.fresh = false;
    calcSetDisplay(calc.expr);
    return;
  }
  if ("+-×÷".includes(key)) {
    if (calc.expr === "") {
      if (key === "-") { calc.expr = "-"; calcSetDisplay("-"); }
      return;
    }
    if (/[+×÷-]$/.test(calc.expr)) {
      calc.expr = calc.expr.slice(0, -1) + key;
    } else {
      calc.expr += key;
    }
    calc.fresh = false;
    calcSetDisplay(calc.expr);
    return;
  }
  // Digits and decimal point.
  if (key === ".") {
    if (calcCurrentNumber().includes(".")) return;
    if (calc.fresh) {
      calc.expr = "0.";
      calc.fresh = false;
    } else if (calc.expr === "" || /[+×÷-]$/.test(calc.expr)) {
      calc.expr += "0.";
    } else {
      calc.expr += ".";
    }
    calcSetDisplay(calc.expr);
    return;
  }
  if (calc.fresh) {
    calc.expr = key;
    calc.fresh = false;
  } else {
    calc.expr += key;
  }
  calcSetDisplay(calc.expr);
}
function toggleCalculator() {
  if (guestTrialExpired()) {
    $("#trialExpiredOverlay")?.classList.remove("hidden");
    return;
  }
  const panel = $("#calculatorPanel");
  if (!panel) return;
  const willOpen = panel.classList.contains("hidden");
  panel.classList.toggle("hidden", !willOpen);
  if (willOpen) {
    if (calc.expr === "" && !calc.error) calcSetDisplay("0");
    $("#calculatorBtn")?.classList.add("active");
  } else {
    $("#calculatorBtn")?.classList.remove("active");
  }
}
function closeCalculator() {
  $("#calculatorPanel")?.classList.add("hidden");
  $("#calculatorBtn")?.classList.remove("active");
}

// The four upload modules are private since 1.0.65 (sign-in +
// module access; guests get only the public calculators — see
// PUBLIC_GUEST_VIEWS above). This set stays empty because the
// guest/module-access gates in changeView do the restricting.
// To restrict a module again later, add its view id back here.
const RESTRICTED_MODULES = new Set([]);
const RESTRICTED_ROLES = new Set(["master_user", "admin", "main_admin"]);

function canAccessRestrictedModule() {
  return RESTRICTED_ROLES.has(state.access?.role);
}

function showAccessRestricted() {
  const overlay = $("#accessRestrictedOverlay");
  if (overlay) overlay.classList.remove("hidden");
  else showNotice("Access Restricted. Please log in as Master User or Admin to access this module.", "warning");
}

// Module Access Control modules (desktop MODULE_ACCESS_MODULES mirror).
const MODULE_ACCESS_MODULES = [
  { id: "materials", label: "Fabric Material Code", section: "Fabric Material Code" },
  { id: "codeRequirement", label: "Code Requirement File", section: "Fabric Material Code" },
  { id: "zkngMaterialUpload", label: "ZKNG Material Upload File", section: "Fabric Material Code" },
  { id: "lsmwBomUpload", label: "LSMW BOM Upload File", section: "Fabric Material Code" },
  { id: "routingUploadFormat", label: "ROUTING Upload File", section: "Fabric Material Code" },
  { id: "characteristicsUpload", label: "Characteristics Upload File", section: "Fabric Material Code" },
  { id: "sapAssistant", label: "SAP Assistant", section: "Fabric Material Code" },
  { id: "summary", label: "Circular Knitting Summary", section: "Circular Knitting" },
  { id: "diaWiseSummary", label: "Dia Wise Summary", section: "Circular Knitting" },
  { id: "subcontractStatus", label: "Subcontract Status", section: "Circular Knitting" },
  { id: "manpower", label: "Knitting Team", section: "Circular Knitting" },
  { id: "machineProfile", label: "Machine Profile", section: "Circular Knitting" },
  { id: "productionCalculation", label: "Production Calculation", section: "Circular Knitting" },
  { id: "ydStripeCalculator", label: "YD Stripe Calculator", section: "Circular Knitting" },
  { id: "fleeceCalculation", label: "Fabric Yarn Calculation", section: "Circular Knitting" },
];

// Grant-restricted module (Fabric Material Code / Dia Wise Summary
// without a grant): professional popup, never a Locked badge.
// ---- Access Requests admin list (1.0.88) ----
async function loadAccessRequestsAdmin() {
  const box = $("#accessRequestsAdminList");
  if (!box || !window.erp || typeof window.erp.listAccessRequests !== "function") return;
  box.innerHTML = '<p class="module-access-note">Loading…</p>';
  let result;
  try { result = await window.erp.listAccessRequests(); }
  catch (error) { result = { ok: false, message: error.message }; }
  if (!result || !result.ok) {
    box.innerHTML = `<p class="module-access-note">${escapeHtml((result && result.message) || "Access requests are not available.")}</p>`;
    return;
  }
  const requests = result.requests || [];
  if (!requests.length) {
    box.innerHTML = '<p class="module-access-note">No access requests yet.</p>';
    return;
  }
  box.innerHTML = requests.map((r) => {
    const head = `<b>${escapeHtml(r.userName || r.userId)}</b> (${escapeHtml(r.userId)})`
      + `${r.department ? " · " + escapeHtml(r.department) : ""}`
      + `${r.companyName ? " · " + escapeHtml(r.companyName) : ""}`
      + `<br>Module: <b>${escapeHtml(r.moduleLabel || r.moduleId)}</b>`
      + `<br><small>Requested ${escapeHtml(formatDate(r.createdAt))}${r.note ? " · Note: " + escapeHtml(r.note) : ""}</small>`;
    if (r.status !== "pending") {
      return `<div style="border-bottom:1px solid var(--line);padding:8px 0">${head}<br><b>${escapeHtml(r.status)}</b>${r.rejectReason ? " · " + escapeHtml(r.rejectReason) : ""}</div>`;
    }
    return `<div style="border-bottom:1px solid var(--line);padding:8px 0">${head}`
      + `<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:6px;align-items:center">`
      + `<input data-access-reason="${escapeHtml(r.id)}" placeholder="Reject reason (optional)" style="flex:1;min-width:160px">`
      + `<button type="button" class="primary" data-access-approve="${escapeHtml(r.id)}">Approve</button>`
      + `<button type="button" class="secondary" data-access-reject="${escapeHtml(r.id)}">Reject</button></div></div>`;
  }).join("");
  box.querySelectorAll("[data-access-approve]").forEach((btn) => {
    btn.addEventListener("click", () => decideAccessRequestAdmin(btn.dataset.accessApprove, "approved"));
  });
  box.querySelectorAll("[data-access-reject]").forEach((btn) => {
    btn.addEventListener("click", () => decideAccessRequestAdmin(btn.dataset.accessReject, "rejected"));
  });
}
async function decideAccessRequestAdmin(id, decision) {
  const reason = document.querySelector(`[data-access-reason="${id}"]`)?.value || "";
  const result = await window.erp.decideAccessRequest({ id, decision, reason });
  showNotice((result && result.message) || "Done.", result && result.ok ? "success" : "warning");
  await loadAccessRequestsAdmin();
}

// ---- Access Requests (1.0.88): locked module -> Request Access ----
let accessRequestModule = null;
async function showAccessDenied(moduleId, label) {
  const overlay = $("#accessDeniedOverlay");
  const moduleLabel = label
    || (typeof MODULE_ACCESS_MODULES !== "undefined"
      ? (MODULE_ACCESS_MODULES.find((m) => m.id === moduleId) || {}).label : "")
    || "this module";
  accessRequestModule = moduleId || null;
  const text = $("#accessDeniedText");
  if (text) text.textContent = `You do not have access to ${moduleLabel} yet. You can request access from the Admin below.`;
  const note = $("#accessRequestNote");
  if (note) note.value = "";
  const status = $("#accessRequestStatus");
  if (status) status.textContent = "";
  const btn = $("#submitAccessRequestBtn");
  if (btn) { btn.disabled = !moduleId; btn.textContent = "Request Access"; }
  if (overlay) overlay.classList.remove("hidden");
  else showNotice("Access Denied! You are not authorized to access this module.", "warning");
  // Show own existing request status for this module, if any.
  if (moduleId && window.erp && typeof window.erp.getMyAccessRequests === "function") {
    try {
      const result = await window.erp.getMyAccessRequests();
      const mine = result && result.ok
        ? (result.requests || []).find((r) => r.moduleId === moduleId) : null;
      if (mine && status) {
        status.textContent = mine.status === "pending"
          ? "Your request for this module is Pending — the Admin will review it. You can update the note and send again."
          : mine.status === "approved"
            ? "Your request was Approved. If the module still does not open, sign out and sign in again."
            : `Your last request was Rejected${mine.rejectReason ? `: ${mine.rejectReason}` : ""}. You can send a new request.`;
        if (note && mine.note) note.value = mine.note;
      }
    } catch (e) {}
  }
}
async function submitAccessRequest() {
  if (!accessRequestModule) return;
  const btn = $("#submitAccessRequestBtn");
  const status = $("#accessRequestStatus");
  if (btn) { btn.disabled = true; btn.textContent = "Sending…"; }
  try {
    const result = await window.erp.submitAccessRequest({
      moduleId: accessRequestModule,
      note: ($("#accessRequestNote")?.value || "").trim(),
    });
    if (result && result.ok) {
      showNotice(result.message || "Access request sent.", "success");
      if (status) status.textContent = "Status: Pending — the Admin will review your request.";
      if (btn) btn.textContent = "Request Sent";
    } else {
      showNotice((result && result.message) || "The request could not be sent.", "warning");
      if (btn) { btn.disabled = false; btn.textContent = "Request Access"; }
    }
  } catch (error) {
    showNotice(`The request could not be sent: ${error.message}`, "warning");
    if (btn) { btn.disabled = false; btn.textContent = "Request Access"; }
  }
}

// Sidebar groups (1.0.39): ONE rule for every group — one click expands
// (children below, arrow points down), next click collapses (arrow points
// right). The arrow is the .nav-expand-arrow inside the toggle button; it
// rotates via the .expanded class (see styles.css). Every writer of a
// group's visibility must go through this helper, so arrow and visibility
// never disagree again (before: Circular Knitting's handler only ever
// expanded, and its arrow had no rotation rule, so it showed ">" while
// its children were visible).
function setNavGroupExpanded(toggleId, groupId, expanded) {
  const group = $("#" + groupId);
  const toggle = $("#" + toggleId);
  if (!group || !toggle) return;
  group.classList.toggle("hidden", !expanded);
  toggle.classList.toggle("expanded", expanded);
  toggle.setAttribute("aria-expanded", String(expanded));
}
function setMaterialMenuExpanded(expanded) {
  setNavGroupExpanded("materialModuleToggle", "materialSubmodules", expanded);
}


// =====================================================================
// Online Messages (1.0.61, parity Batch B) — ported from
// desktop-client/renderer/renderer.js. (Global escapeHtml added
// 1.0.63 for Reviews, desktop verbatim.)

// Shared message helpers (used by user-to-user Messages): byte sizes,
// initials avatars, short times, and picking attachment files.
function messageFormatBytes(bytes) {
  const n = Number(bytes) || 0;
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}
function messageInitials(name) {
  const parts = String(name || "?").trim().split(/\s+/).filter(Boolean);
  const first = (parts[0] || "?")[0] || "?";
  const second = parts.length > 1 ? (parts[parts.length - 1][0] || "") : "";
  return (first + second).toUpperCase();
}
function messageAvatarHtml(employeeId, name) {
  const photo = photoForEmployee(employeeId);
  if (photo) return `<span class="message-avatar"><img class="message-avatar-img" src="${photo}" alt=""></span>`;
  return `<span class="message-avatar">${escapeHtml(messageInitials(name || "?"))}</span>`;
}

function messageTimeShort(at) {
  const d = new Date(at);
  if (isNaN(d.getTime())) return "";
  const now = new Date();
  if (d.toDateString() === now.toDateString()) return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (d.toDateString() === yesterday.toDateString()) return "Yesterday";
  return d.toLocaleDateString([], { day: "2-digit", month: "short" });
}
function arrayBufferToBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  return btoa(binary);
}
// Shared attachment intake for the Messages composer: the attach button
// and paste both feed files here, so the limits and the chip rendering
// are identical on both paths (paste added in 1.0.49 on desktop).
// ONLINE CAP (1.0.61): up to 5 files, 3 MB TOTAL per message — the
// Vercel request-body limit is 4.5 MB and base64 inflates by 4/3.
// The desktop app keeps 5 x 10 MB on the office LAN. The cap is also
// stated in the composer copy and enforced again server-side.
const USER_MESSAGE_ONLINE_ATTACHMENT_MAX_TOTAL = 3 * 1024 * 1024;
async function messageFilesAddFiles(files, target, renderChips) {
  for (const file of files || []) {
    const name = file.name || "pasted-image.png";
    if (state[target].length >= 5) { showNotice("Attach up to 5 files per message.", "warning"); break; }
    const pendingTotal = state[target].reduce((sum, f) => sum + (Number(f.size) || 0), 0);
    if (pendingTotal + file.size > USER_MESSAGE_ONLINE_ATTACHMENT_MAX_TOTAL) {
      showNotice(`"${name}" is too large for online Messages — up to 3 MB total per message online (the desktop app allows 10 MB per file).`, "warning");
      continue;
    }
    const buffer = await file.arrayBuffer();
    state[target].push({ name, size: file.size, mime: file.type || "", data: arrayBufferToBase64(buffer) });
  }
  renderChips();
}
async function messageFilesFromInput(input, target, renderChips) {
  const files = [...(input.files || [])];
  input.value = "";
  await messageFilesAddFiles(files, target, renderChips);
}
// Paste support (1.0.49): like WhatsApp, a screenshot copied with the
// Snipping Tool (or any copied file, e.g. a zip from Explorer) pasted
// into the composer becomes an attachment. Plain-text pastes are left
// alone so pasting text still works.
async function userMessagesOnPaste(event) {
  const items = event.clipboardData?.items || [];
  const files = [];
  for (const item of items) {
    if (item.kind === "file") {
      const file = item.getAsFile?.();
      if (file) files.push(file);
    }
  }
  if (!files.length) return;
  event.preventDefault();
  await messageFilesAddFiles(files, "userMessagesPendingFiles", renderUserMessagesFileChips);
}


// Online Messages (1.0.61, parity Batch B): any signed-in user <->
// any other user, ported from the desktop renderer (same functions,
// same shapes; window.erp message methods are shimmed in web-erp.js
// to POST /api/messages/<route>). WhatsApp-style bubbles for a
// conversation with a peer user. Polling (no realtime in the
// serverless model): open thread every 5s, badge/list every 15s —
// see pollUserMessages below. Desktop Messages stay LAN-only; there
// is no office<->online live messaging.
function userMessagesMyId() {
  return String(state.access?.employeeId || "").toLowerCase();
}
function userMessagesCanChat() {
  return state.authenticated && Boolean(userMessagesMyId());
}

// Message notification sound: a short "ding" when a new message
// arrives from someone else. Desktop plays a shipped WAV with a Web
// Audio two-tone fallback; online there is no WAV asset, so the same
// 0.45s two-tone Web Audio beep (880 Hz then 1318.5 Hz) is the sound.
// `window.__zbomMessageSoundPlays` counts every attempted play so the
// CDP tests can observe the sound path without hearing audio.
const MESSAGE_SOUND_KEY = "zbom-message-sound";
window.__zbomMessageSoundPlays = 0;
function userMessageSoundEnabled() {
  return state.messageSoundEnabled !== false;
}
function renderUserMessageSoundButtons() {
  const on = userMessageSoundEnabled();
  const headBtn = $("#userMessagesSoundBtn");
  if (headBtn) {
    headBtn.textContent = on ? "🔊" : "🔇";
    headBtn.title = on ? "Message sound on — click to mute" : "Message sound off — click to unmute";
    headBtn.classList.toggle("muted", !on);
  }
  const dropBtn = $("#headerProfileSoundBtn");
  if (dropBtn) dropBtn.textContent = `${on ? "🔊" : "🔇"} Message sound: ${on ? "On" : "Off"}`;
  const menuSoundBtn = $("#userMessagesMenuSound");
  if (menuSoundBtn) menuSoundBtn.textContent = `Message sound: ${on ? "On" : "Off"}`;
}
function setUserMessageSoundEnabled(on) {
  state.messageSoundEnabled = Boolean(on);
  try { localStorage.setItem(MESSAGE_SOUND_KEY, state.messageSoundEnabled ? "1" : "0"); } catch {}
  renderUserMessageSoundButtons();
}
function toggleUserMessageSound() {
  setUserMessageSoundEnabled(!userMessageSoundEnabled());
}
function userMessageSoundFallbackBeep() {
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return false;
    const ctx = new Ctx();
    for (const [freq, delay] of [[880, 0], [1318.5, 0.2]]) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = freq;
      const t = ctx.currentTime + delay;
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(0.25, t + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.25);
    }
    return true;
  } catch { return false; }
}
async function playUserMessageSound() {
  if (!userMessageSoundEnabled()) return false;
  window.__zbomMessageSoundPlays = (window.__zbomMessageSoundPlays || 0) + 1;
  return userMessageSoundFallbackBeep();
}
// The unread total only grows when a message arrives from someone else:
// own messages and system pills never count as unread (see main.cjs).
// Called with the fresh total from refreshUserMessagesBadge.
function userMessageSoundMaybePlay(totalUnread) {
  const prev = state.messageSoundLastUnreadTotal;
  state.messageSoundLastUnreadTotal = totalUnread;
  if (prev !== null && totalUnread > prev) playUserMessageSound();
}
async function loadUserMessagesView() {
  // The renderer state survives sign-in switches in one Electron session:
  // when the signed-in user changes, drop the previous user's open thread
  // and selection instead of flashing it to the new user.
  if (state.userMessagesOwnerId !== userMessagesMyId()) {
    state.userMessagesOwnerId = userMessagesMyId();
    state.userMessagesSelectedId = "";
    state.userMessagesSelectedPeer = null;
    state.userMessagesSelectedGroupId = "";
    state.userMessagesSelectedGroup = null;
    state.userMessagesGroupPanelMode = "";
    state.userMessagesThread = [];
    state.userMessagesConversations = [];
    state.userMessagesGroups = [];
    state.userMessagesTotalUnread = 0;
    state.userMessagesPendingFiles = [];
    state.userMessagesPinned = [];
    clearUserMessageReplyEdit();
    state.userMessagesBlocked = [];
    state.userMessagesBlockedError = "";
    state.userMessageAttachmentUrls = {};
    state.messageSoundLastUnreadTotal = null;
    renderUserMessagesFileChips();
    toggleUserMessagesEmojiPanel(false);
    closeUserMessagesGroupPanel();
    renderUserMessagesBadge();
    // Web: clear the previous user's list/thread from the DOM at once,
    // before the directory fetch returns — never flash another user's
    // conversations to the newly signed-in user.
    renderUserMessagesList();
    renderUserMessagesThread();
  }
  if (!userMessagesCanChat()) {
    state.userMessagesUsers = [];
    state.userMessagesConversations = [];
    state.userMessagesGroups = [];
    state.userMessagesTotalUnread = 0;
    renderUserMessagesList();
    renderUserMessagesThread();
    return;
  }
  renderUserMessagesFormatBar();
  await Promise.all([loadUserMessagesDirectory(), refreshUserMessagesBadge(true), loadUserMessagesBlocked()]);
  if (state.userMessagesSelectedGroupId) await loadUserMessagesGroup();
  else if (state.userMessagesSelectedId) await loadUserMessagesConversation();
}
async function loadUserMessagesDirectory() {
  try {
    const result = await window.erp.listChatUsers();
    if (!result || !result.ok) { state.userMessagesUsers = []; return; }
    state.userMessagesUsers = result.users || [];
    renderUserMessagesList();
  } catch { state.userMessagesUsers = []; }
}
function userMessagesConversationFor(peerId) {
  return (state.userMessagesConversations || []).find((c) => c.peer?.employeeId === peerId) || null;
}
function userMessagesGroupFor(groupId) {
  return (state.userMessagesGroups || []).find((g) => g.id === groupId) || null;
}
function userMessagesFirstName(fullName) {
  return String(fullName || "").trim().split(/\s+/)[0] || "";
}
// ---- Message formatting + block/unblock (1.0.69, Batch C1) ----
// The stored body carries a small safe markup subset: **bold**,
// _italic_, ~~strikethrough~~ and [color=name]text[/color] with a
// fixed palette. Rendering escapes HTML first (every plain segment
// goes through escapeHtml) and only then applies the markup, so
// raw HTML typed in a message can never inject markup (no XSS).
// Old plain messages render exactly as before.
// [zbom-format-start]
const MESSAGE_FORMAT_COLORS = {
  red: "#d32f2f", blue: "#1565c0", green: "#2e7d32", orange: "#e65100",
  purple: "#6a1b9a", pink: "#c2185b", teal: "#00796b", brown: "#5d4037",
};
function formatMessageText(text) {
  const src = String(text || "");
  function renderSegment(str) {
    let html = "";
    let i = 0;
    while (i < str.length) {
      const rest = str.slice(i);
      let matched = false;
      const colorOpen = rest.match(/^\[color=(red|blue|green|orange|purple|pink|teal|brown|#[0-9a-f]{6})\]/i);
      if (colorOpen) {
        const closeAt = rest.toLowerCase().indexOf("[/color]", colorOpen[0].length);
        if (closeAt > colorOpen[0].length) {
          const inner = rest.slice(colorOpen[0].length, closeAt);
          const colorValue = colorOpen[1].startsWith("#") ? colorOpen[1].toLowerCase() : MESSAGE_FORMAT_COLORS[colorOpen[1].toLowerCase()];
          html += `<span style="color:${colorValue}">${renderSegment(inner)}</span>`;
          i += closeAt + "[/color]".length;
          matched = true;
        }
      }
      if (!matched) {
        for (const [marker, tag] of [["**", "strong"], ["~~", "s"]]) {
          if (rest.startsWith(marker)) {
            const closeAt = rest.indexOf(marker, marker.length);
            if (closeAt > marker.length) {
              html += `<${tag}>${renderSegment(rest.slice(marker.length, closeAt))}</${tag}>`;
              i += closeAt + marker.length;
              matched = true;
            }
            break;
          }
        }
      }
      if (!matched && rest.startsWith("_")) {
        // Italic only at word boundaries, so snake_case stays plain.
        const before = i === 0 ? "" : str[i - 1];
        if (!/[A-Za-z0-9]/.test(before)) {
          const closeAt = rest.indexOf("_", 1);
          if (closeAt > 1) {
            const after = rest[closeAt + 1] || "";
            if (!/[A-Za-z0-9]/.test(after)) {
              html += `<em>${renderSegment(rest.slice(1, closeAt))}</em>`;
              i += closeAt + 1;
              matched = true;
            }
          }
        }
      }
      if (!matched) {
        html += escapeHtml(str[i]);
        i += 1;
      }
    }
    return html;
  }
  return renderSegment(src);
}
function stripMessageFormatting(text) {
  return String(text || "")
    .replace(/\[color=(?:red|blue|green|orange|purple|pink|teal|brown|#[0-9a-f]{6})\]/gi, "")
    .replace(/\[\/color\]/gi, "")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/~~([^~]+)~~/g, "$1")
    .replace(/_([^_]+)_/g, "$1");
}
// [zbom-format-end]
const MESSAGE_COLOR_PALETTE = [
  "#000000", "#434343", "#666666", "#999999", "#cccccc", "#ffffff", "#980000", "#ff0000", "#ff9900",
  "#ffff00", "#00ff00", "#00ffff", "#4a86e8", "#0000ff", "#9900ff", "#ff00ff", "#e6b8af", "#f4cccc",
  "#fce5cd", "#fff2cc", "#d9ead3", "#d0e0e3", "#c9daf8", "#cfe2f3", "#d9d2e9", "#ead1dc", "#dd7e6b",
  "#ea9999", "#f9cb9c", "#ffe599", "#b6d7a8", "#a2c4c9", "#a4c2f4", "#9fc5e8", "#b4a7d6", "#d5a6bd",
];
let userMessagesCurrentColor = "#d32f2f";
function renderUserMessagesFormatBar() {
  const grid = $("#userMessagesColorGrid");
  if (!grid || grid.innerHTML) return;
  grid.innerHTML = MESSAGE_COLOR_PALETTE.map((hex) =>
    `<button type="button" class="user-messages-color-swatch" data-message-color="${hex}" title="${hex}" aria-label="Text color ${hex}" style="background:${hex}"></button>`).join("");
}
function toggleUserMessagesColorPalette(show) {
  const palette = $("#userMessagesColorPalette");
  if (!palette) return;
  const next = show === undefined ? palette.classList.contains("hidden") : show;
  palette.classList.toggle("hidden", !next);
  if (next) renderUserMessagesFormatBar();
}
function applyUserMessageColor(value) {
  userMessagesCurrentColor = value;
  const indicator = $("#userMessagesTextColorIndicator");
  if (indicator) indicator.style.background = value.startsWith("#") ? value : (MESSAGE_FORMAT_COLORS[value] || value);
  wrapUserMessageFormat("color", value);
  toggleUserMessagesColorPalette(false);
}
function applyCustomUserMessageColor() {
  const input = $("#userMessagesColorHex");
  const error = $("#userMessagesColorError");
  const raw = String(input?.value || "").trim();
  const match = raw.match(/^#?([0-9a-fA-F]{6})$/);
  if (!match) {
    if (error) { error.textContent = "Enter a valid color code like #1a73e8."; error.classList.remove("hidden"); }
    return;
  }
  if (error) error.classList.add("hidden");
  applyUserMessageColor("#" + match[1].toLowerCase());
}
function wrapUserMessageFormat(kind, colorName) {
  const input = $("#userMessagesInput");
  if (!input || input.disabled) return;
  const start = input.selectionStart ?? input.value.length;
  const end = input.selectionEnd ?? input.value.length;
  const selected = input.value.slice(start, end) || "text";
  const wrappers = {
    bold: ["**", "**"], italic: ["_", "_"], strike: ["~~", "~~"],
    color: [`[color=${colorName}]`, "[/color]"],
  };
  const [open, close] = wrappers[kind] || wrappers.bold;
  input.value = input.value.slice(0, start) + open + selected + close + input.value.slice(end);
  input.focus();
  input.setSelectionRange(start + open.length, start + open.length + selected.length);
  userMessagesAutoGrow();
}
// Blocked users: my own blocks (the Main Admin sees every block and
// can remove any). Group messages from a blocked person arrive
// masked from the server (hiddenBlocked) and render as a muted
// placeholder; direct history stays visible but sending is refused
// until unblock.
function userMessagesBlockedIds() {
  const me = userMessagesMyId();
  return new Set((state.userMessagesBlocked || [])
    .filter((b) => !b.blockerId || b.blockerId === me)
    .map((b) => String(b.employeeId || "").toLowerCase()));
}
function isUserMessageBlocked(employeeId) {
  return userMessagesBlockedIds().has(String(employeeId || "").toLowerCase());
}
async function loadUserMessagesBlocked() {
  try {
    const result = await window.erp.getBlockedUsers();
    if (result && result.ok) {
      state.userMessagesBlocked = result.blocked || [];
      state.userMessagesBlockedError = "";
    } else {
      state.userMessagesBlocked = [];
      state.userMessagesBlockedError = result?.message || "Blocked users are not available right now.";
    }
  } catch (error) {
    state.userMessagesBlocked = [];
    state.userMessagesBlockedError = error.message || "Blocked users are not available right now.";
  }
  renderUserMessagesBlockedPanel();
  renderUserMessagesBlockButton();
}
function renderUserMessagesBlockButton() {
  const wrap = $("#userMessagesPeerActions");
  const btn = $("#userMessagesBlockBtn");
  if (!wrap || !btn) return;
  const peer = state.userMessagesSelectedPeer;
  const peerId = String(state.userMessagesSelectedId || "").toLowerCase();
  const show = Boolean(peer && peerId && !state.userMessagesSelectedGroupId
    && peer.role !== "main_admin" && peerId !== userMessagesMyId());
  wrap.classList.toggle("hidden", !show);
  if (show) btn.textContent = isUserMessageBlocked(peerId) ? "Unblock" : "Block";
}
function syncUserMessagesComposerBlocked() {
  const input = $("#userMessagesInput");
  const sendBtn = $("#userMessagesSendBtn");
  if (!input) return;
  const peerId = String(state.userMessagesSelectedId || "").toLowerCase();
  const blocked = Boolean(peerId && !state.userMessagesSelectedGroupId
    && isUserMessageBlocked(peerId));
  input.disabled = blocked;
  if (sendBtn) sendBtn.disabled = blocked;
  input.placeholder = blocked
    ? "You blocked this user — unblock to send a message."
    : "Write a message…";
}
function openUserMessagesBlockedPanel() {
  const panel = $("#userMessagesBlockedPanel");
  const chat = panel?.closest(".user-messages-chat");
  if (!panel || !chat) return;
  $("#userMessagesGroupPanel")?.classList.add("hidden");
  $("#userMessagesOptionsPanel")?.classList.add("hidden");
  state.userMessagesGroupPanelMode = "";
  chat.classList.add("message-group-panel-open");
  panel.classList.remove("hidden");
  renderUserMessagesBlockedPanel();
  loadUserMessagesBlocked();
}
function closeUserMessagesBlockedPanel() {
  const panel = $("#userMessagesBlockedPanel");
  const chat = panel?.closest(".user-messages-chat");
  if (!panel || !chat) return;
  chat.classList.remove("message-group-panel-open");
  panel.classList.add("hidden");
  renderUserMessagesThread();
}
function renderUserMessagesBlockedPanel() {
  const body = $("#userMessagesBlockedPanelBody");
  if (!body) return;
  const me = userMessagesMyId();
  const isAdmin = state.access?.role === "main_admin";
  const note = `<p class="user-messages-blocked-note">${isAdmin
    ? "Every block between users is listed here. You can remove any block. The Main Admin can never be blocked."
    : "A blocked user cannot message you directly, and their group messages are hidden for you. You cannot message them either until you unblock. The Main Admin can never be blocked."}</p>`;
  if (state.userMessagesBlockedError) {
    body.innerHTML = note + `<p class="module-access-note">${escapeHtml(state.userMessagesBlockedError)}</p>`;
    return;
  }
  const rows = state.userMessagesBlocked || [];
  if (!rows.length) {
    body.innerHTML = note + `<p class="module-access-note">No blocked users.</p>`;
    return;
  }
  body.innerHTML = note + rows.map((b) => {
    const mine = !b.blockerId || b.blockerId === me;
    const meta = [b.designation, b.department, b.employeeId ? `ID ${b.employeeId}` : "",
      isAdmin && b.blockerName ? `blocked by ${b.blockerName}` : ""].filter(Boolean).join(" · ");
    return `<div class="message-group-member-row"><span class="message-avatar">${escapeHtml(messageInitials(b.fullName || "?"))}</span><span class="message-group-member-main"><b>${escapeHtml(b.fullName || b.employeeId || "")}</b><small>${escapeHtml(meta)}</small></span><button type="button" class="message-head-btn" data-user-message-unblock="${escapeHtml(b.employeeId || "")}" data-user-message-unblock-blocker="${escapeHtml(b.blockerId || "")}" data-user-message-unblock-company="${escapeHtml(b.companyId || "")}">${mine ? "Unblock" : "Remove block"}</button></div>`;
  }).join("");
}
async function refreshAfterBlockChange() {
  await loadUserMessagesBlocked();
  renderUserMessagesList();
  if (state.userMessagesSelectedGroupId) await loadUserMessagesGroup();
  else if (state.userMessagesSelectedId) await loadUserMessagesConversation();
  await refreshUserMessagesBadge(true);
  syncUserMessagesComposerBlocked();
  renderUserMessagesBlockButton();
}
async function blockUserMessageUser(employeeId) {
  if (!employeeId) return;
  try {
    const result = await window.erp.blockUser({ blocked: employeeId });
    if (!result || !result.ok) { showNotice(result?.message || "That user could not be blocked.", "warning"); return; }
    showNotice(result.message || "User blocked.", "success");
    await refreshAfterBlockChange();
  } catch (error) {
    showNotice(`That user could not be blocked: ${error.message}`, "warning");
  }
}
async function unblockUserMessageUser(employeeId, blockerId, companyId) {
  if (!employeeId) return;
  try {
    const result = await window.erp.unblockUser({
      blocked: employeeId, blocker: blockerId || "", companyId: companyId || "",
    });
    if (!result || !result.ok) { showNotice(result?.message || "That block could not be removed.", "warning"); return; }
    showNotice(result.message || "Block removed.", "success");
    await refreshAfterBlockChange();
  } catch (error) {
    showNotice(`That block could not be removed: ${error.message}`, "warning");
  }
}
function toggleUserMessagesMenu(show) {
  const menu = $("#userMessagesMenu");
  if (!menu) return;
  const willShow = typeof show === "boolean" ? show : menu.classList.contains("hidden");
  menu.classList.toggle("hidden", !willShow);
  if (willShow) {
    renderUserMessageSoundButtons();
    // Full backup is Main Admin only (enforced server/IPC-side too).
    $("#userMessagesMenuBackupAll")?.classList.toggle(
      "hidden", state.access?.role !== "main_admin");
  }
}

// ---- Message options (1.0.70, Batch C2) ----
// WhatsApp-style per-message options: reply/quote, emoji
// reactions, forward, star (personal), pin (in-conversation),
// edit own, delete for everyone / for me, copy, message info,
// group @mentions. The server / desktop main process enforces
// every rule; this UI only offers what the viewer may do.
// Quoted and edited text goes through the same escape-first
// formatting renderer, so it can never inject markup.
const USER_MESSAGE_REACTIONS = ["👍", "❤️", "😂", "😮", "😢", "🙏"];
function userMessagesContextWith() {
  return state.userMessagesSelectedGroupId || state.userMessagesSelectedId || "";
}
function userMessageById(messageId) {
  return (state.userMessagesThread || []).find((m) => m.id === messageId) || null;
}
function highlightMessageMentions(html, message) {
  // Mention names are escaped before matching, and the formatted
  // HTML is already escaped, so wrapping a name in a span here
  // cannot inject markup.
  const members = state.userMessagesSelectedGroup?.members || [];
  let out = html;
  const names = members
    .filter((m) => (message.mentions || []).includes(
      String(m.employeeId || "").toLowerCase()))
    .map((m) => m.fullName || "")
    .filter(Boolean)
    .sort((a, b) => b.length - a.length);
  for (const name of names) {
    const escaped = escapeHtml(name);
    const pattern = new RegExp(
      `@${escaped.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`, "g");
    out = out.replace(pattern, `<span class="message-mention">@${escaped}</span>`);
  }
  return out;
}
function userMessageQuoteHtml(m) {
  if (!m.replyTo) return "";
  const q = m.replyTo;
  const label = q.hiddenBlocked
    ? "🚫 Message from a blocked user is hidden."
    : q.deleted ? "🚫 This message was deleted"
      : (stripMessageFormatting(q.text || "")
        || (q.hasAttachments ? "📎 Attachment" : "Message"));
  const author = q.authorName
    ? `<b>${escapeHtml(userMessagesFirstName(q.authorName))}</b>` : "";
  return `<div class="message-quote" data-message-quote="${escapeHtml(q.id || "")}">${author}<span>${escapeHtml(label)}</span></div>`;
}
function userMessageReactionsHtml(m) {
  const reactions = m.reactions || [];
  if (!reactions.length) return "";
  const me = userMessagesMyId();
  const byEmoji = new Map();
  for (const r of reactions) {
    if (!byEmoji.has(r.emoji)) byEmoji.set(r.emoji, []);
    byEmoji.get(r.emoji).push(r.employeeId);
  }
  const chips = [...byEmoji.entries()].map(([emoji, ids]) =>
    `<button type="button" class="message-reaction-chip${ids.includes(me) ? " mine" : ""}" data-message-react-chip="${escapeHtml(m.id)}" data-message-react-emoji="${escapeHtml(emoji)}" title="${ids.length} reaction${ids.length === 1 ? "" : "s"}">${escapeHtml(emoji)}${ids.length > 1 ? ` ${ids.length}` : ""}</button>`).join("");
  return `<div class="message-reactions">${chips}</div>`;
}
// WhatsApp-style ticks on every own bubble (text, file, image):
// single grey check = sent, double grey = delivered to the other
// user's app, double blue = read (group: read by everyone else).
function userMessageTicksHtml(m, others) {
  const ids = (others || []).filter(Boolean);
  if (!ids.length) return `<span class="message-ticks" title="Sent">✓</span>`;
  const readCount = ids.filter((id) => (m.readBy || []).includes(id)).length;
  const deliveredCount = ids.filter((id) =>
    (m.deliveredBy || []).includes(id) || (m.readBy || []).includes(id)).length;
  if (readCount === ids.length) {
    return `<span class="message-ticks read" title="Read">✓✓</span>`;
  }
  if (deliveredCount > 0) {
    return `<span class="message-ticks delivered" title="Delivered">✓✓</span>`;
  }
  return `<span class="message-ticks" title="Sent">✓</span>`;
}
// One bubble, shared by direct and group threads.
function userMessageBubbleHtml(m, opts) {
  const mine = opts.mine;
  const deleted = Boolean(m.deletedForEveryone);
  const sender = opts.senderHtml || "";
  let inner = sender;
  if (m.forwarded && !deleted) {
    inner += `<div class="message-forwarded">↪ Forwarded</div>`;
  }
  inner += userMessageQuoteHtml(m);
  if (deleted) {
    inner += `<div class="message-bubble-body message-deleted">🚫 ${mine ? "You deleted this message" : "This message was deleted"}</div>`;
  } else if (m.text) {
    inner += `<div class="message-bubble-body">${highlightMessageMentions(formatMessageText(m.text), m)}</div>`;
  }
  if (!deleted) inner += userMessageAttachmentsHtml(m, opts.contextKey);
  const flags = `${m.pinned ? '<span class="message-flag" title="Pinned">📌</span>' : ""}${m.starred ? '<span class="message-flag" title="Starred">⭐</span>' : ""}${m.editedAt && !deleted ? '<span class="message-edited">Edited</span>' : ""}`;
  inner += `<span class="message-bubble-meta">${flags}${escapeHtml(userMessageTime(m.at))}${opts.ticks || ""}</span>`;
  inner += userMessageReactionsHtml(m);
  const menuBtn = m.hiddenBlocked ? ""
    : `<button type="button" class="message-options-btn" data-message-options="${escapeHtml(m.id)}" title="Message options" aria-label="Message options">⌄</button>`;
  const heartMine = (m.reactions || []).some(
    (r) => r.employeeId === userMessagesMyId() && r.emoji === "❤️");
  const heartBtn = (m.hiddenBlocked || deleted) ? ""
    : `<button type="button" class="message-heart-btn${heartMine ? " active" : ""}" data-message-heart="${escapeHtml(m.id)}" data-message-emoji="❤️" title="${heartMine ? "Remove love reaction" : "Love this message"}" aria-label="Love this message">${heartMine ? "❤️" : "🤍"}</button>`;
  return `<div class="message-row ${mine ? "mine" : "theirs"}" data-message-row="${escapeHtml(m.id)}"><div class="message-bubble ${mine ? "mine" : "theirs"}${deleted ? " deleted" : ""}">${menuBtn}${heartBtn}${inner}</div></div>`;
}
function renderUserMessagesPinnedBanner() {
  const banner = $("#userMessagesPinnedBanner");
  if (!banner) return;
  const pinned = state.userMessagesPinned || [];
  if (!pinned.length || (!state.userMessagesSelectedId && !state.userMessagesSelectedGroupId)) {
    banner.classList.add("hidden");
    banner.innerHTML = "";
    return;
  }
  const latest = pinned[pinned.length - 1];
  const label = latest.hiddenBlocked
    ? "🚫 Message from a blocked user is hidden."
    : stripMessageFormatting(latest.text || "")
      || ((latest.attachments || []).length ? "📎 Attachment" : "Pinned message");
  banner.innerHTML = `<span class="message-pinned-icon">📌</span><span class="message-pinned-main"><b>Pinned message${pinned.length > 1 ? ` (${pinned.length})` : ""}</b><small>${escapeHtml(label)}</small></span><button type="button" class="message-head-btn" data-message-pinned-jump="${escapeHtml(latest.id)}">View</button>`;
  banner.classList.remove("hidden");
}
function closeUserMessageOptionsMenu() {
  $("#userMessagesOptionsMenu")?.classList.add("hidden");
  state.userMessagesOptionsFor = "";
}
function openUserMessageOptionsMenu(messageId, anchorEl) {
  const m = userMessageById(messageId);
  const menu = $("#userMessagesOptionsMenu");
  if (!m || !menu) return;
  const me = userMessagesMyId();
  const mine = m.from === me;
  const deleted = Boolean(m.deletedForEveryone);
  state.userMessagesOptionsFor = messageId;
  state.userMessagesOptionsOpenedAt = Date.now();
  const items = [];
  if (!deleted) {
    items.push(`<span class="message-options-reactions">${USER_MESSAGE_REACTIONS.map((e) =>
      `<button type="button" data-message-action="react" data-message-emoji="${e}" title="React ${e}">${e}</button>`).join("")}</span>`);
    items.push(`<button type="button" data-message-action="reply">↩ Reply</button>`);
    items.push(`<button type="button" data-message-action="forward">↪ Forward</button>`);
    items.push(`<button type="button" data-message-action="star">${m.starred ? "☆ Unstar" : "⭐ Star"}</button>`);
    items.push(`<button type="button" data-message-action="pin">${m.pinned ? "📌 Unpin" : "📌 Pin"}</button>`);
    if (m.text) items.push(`<button type="button" data-message-action="copy">⧉ Copy</button>`);
    if (mine && m.text) items.push(`<button type="button" data-message-action="edit">✎ Edit</button>`);
  }
  items.push(`<button type="button" data-message-action="info">ⓘ Message info</button>`);
  if (mine && !deleted) {
    items.push(`<button type="button" class="danger" data-message-action="delete-everyone">🗑 Delete for everyone</button>`);
  }
  items.push(`<button type="button" class="danger" data-message-action="delete-me">🗑 Delete for me</button>`);
  menu.innerHTML = items.join("");
  menu.classList.remove("hidden");
  const rect = anchorEl?.getBoundingClientRect();
  const width = 230;
  let left = rect ? rect.left - width + 24 : 40;
  let top = rect ? rect.bottom + 4 : 120;
  left = Math.max(8, Math.min(left, window.innerWidth - width - 8));
  top = Math.max(8, Math.min(top, window.innerHeight - 340));
  menu.style.left = `${left}px`;
  menu.style.top = `${top}px`;
}
async function reloadUserMessagesThread() {
  if (state.userMessagesSelectedGroupId) await loadUserMessagesGroup();
  else if (state.userMessagesSelectedId) await loadUserMessagesConversation();
  await refreshUserMessagesBadge(true);
}
async function runUserMessageAction(payload, successMessage) {
  try {
    const result = await window.erp.userMessageAction(payload);
    if (!result || !result.ok) {
      showNotice(result?.message || "That could not be done.", "warning");
      return null;
    }
    if (successMessage) showNotice(successMessage, "success");
    else if (payload.action === "forward" && result.message) {
      showNotice(result.message, "success");
    }
    await reloadUserMessagesThread();
    return result;
  } catch (error) {
    showNotice(`That could not be done: ${error.message}`, "warning");
    return null;
  }
}
function renderUserMessagesComposerPreview() {
  const bar = $("#userMessagesComposerPreview");
  if (!bar) return;
  const reply = state.userMessagesReplyTo;
  const editing = state.userMessagesEditing;
  if (!reply && !editing) {
    bar.classList.add("hidden");
    bar.innerHTML = "";
    return;
  }
  const label = editing
    ? `<b>Editing message</b><small>${escapeHtml(stripMessageFormatting(editing.text || ""))}</small>`
    : `<b>Replying to ${escapeHtml(userMessagesFirstName(reply.authorName || reply.from || ""))}</b><small>${escapeHtml(stripMessageFormatting(reply.text || "") || "📎 Attachment")}</small>`;
  bar.innerHTML = `<span class="message-composer-preview-main">${label}</span><button type="button" id="userMessagesComposerPreviewClose" aria-label="Cancel">×</button>`;
  bar.classList.remove("hidden");
}
function clearUserMessageReplyEdit() {
  state.userMessagesReplyTo = null;
  state.userMessagesEditing = null;
  state.userMessagesMentions = [];
  renderUserMessagesComposerPreview();
  hideUserMessageMentionPanel();
}
function startUserMessageReply(m) {
  state.userMessagesEditing = null;
  state.userMessagesReplyTo = m;
  renderUserMessagesComposerPreview();
  $("#userMessagesInput")?.focus();
}
function startUserMessageEdit(m) {
  state.userMessagesReplyTo = null;
  state.userMessagesEditing = m;
  const input = $("#userMessagesInput");
  if (input) { input.value = m.text || ""; userMessagesAutoGrow(); input.focus(); }
  renderUserMessagesComposerPreview();
}
async function copyUserMessageText(m) {
  const text = stripMessageFormatting(m.text || "");
  try {
    await navigator.clipboard.writeText(text);
    showNotice("Message copied.", "success");
  } catch {
    const area = document.createElement("textarea");
    area.value = text;
    document.body.appendChild(area);
    area.select();
    try { document.execCommand("copy"); showNotice("Message copied.", "success"); }
    catch { showNotice("Copy is not available here.", "warning"); }
    area.remove();
  }
}
// Generic options panel (forward picker / message info / starred).
function openUserMessagesOptionsPanel(title, bodyHtml) {
  const panel = $("#userMessagesOptionsPanel");
  const chat = panel?.closest(".user-messages-chat");
  if (!panel || !chat) return;
  $("#userMessagesGroupPanel")?.classList.add("hidden");
  $("#userMessagesBlockedPanel")?.classList.add("hidden");
  state.userMessagesGroupPanelMode = "";
  $("#userMessagesOptionsPanelTitle").textContent = title;
  $("#userMessagesOptionsPanelBody").innerHTML = bodyHtml;
  chat.classList.add("message-group-panel-open");
  panel.classList.remove("hidden");
}
function closeUserMessagesOptionsPanel() {
  const panel = $("#userMessagesOptionsPanel");
  const chat = panel?.closest(".user-messages-chat");
  if (!panel || !chat) return;
  chat.classList.remove("message-group-panel-open");
  panel.classList.add("hidden");
  renderUserMessagesThread();
}
function openUserMessageForwardPanel(m) {
  state.userMessagesForwardFor = m.id;
  const users = (state.userMessagesUsers || []).map((u) =>
    `<div class="message-group-member-row" data-message-forward-to="${escapeHtml(u.employeeId)}"><span class="message-avatar">${escapeHtml(messageInitials(u.fullName || "?"))}</span><span class="message-group-member-main"><b>${escapeHtml(u.fullName || u.employeeId)}</b><small>${escapeHtml([u.designation, u.department].filter(Boolean).join(" · "))}</small></span></div>`).join("");
  const groups = (state.userMessagesGroups || []).map((g) =>
    `<div class="message-group-member-row" data-message-forward-group="${escapeHtml(g.id)}"><span class="message-group-icon">👥</span><span class="message-group-member-main"><b>${escapeHtml(g.name || "Group")}</b><small>${g.memberCount || (g.members || []).length} members</small></span></div>`).join("");
  openUserMessagesOptionsPanel("Forward message",
    `<p class="user-messages-blocked-note">Choose where to forward this message.</p>${groups}${users || '<p class="module-access-note">No users available.</p>'}`);
}
async function openUserMessageInfo(m) {
  try {
    const result = await window.erp.userMessageAction({
      action: "info", with: userMessagesContextWith(), messageId: m.id,
    });
    if (!result || !result.ok) {
      showNotice(result?.message || "Message info is not available.", "warning");
      return;
    }
    const info = result.info || {};
    const when = (iso) => iso
      ? `${userMessageDayLabel(iso)} ${userMessageTime(iso)}` : "";
    const readRows = (info.readBy || []).map((r) =>
      `<div class="message-info-row"><b>${escapeHtml(r.fullName || r.employeeId)}</b><small>${r.readAt ? `Read ${escapeHtml(when(r.readAt))}` : "Read"}</small></div>`).join("");
    const notReadRows = (info.notReadBy || []).map((r) =>
      `<div class="message-info-row"><b>${escapeHtml(r.fullName || r.employeeId)}</b><small>Not read yet</small></div>`).join("");
    openUserMessagesOptionsPanel("Message info",
      `<div class="message-info-row"><b>From</b><small>${escapeHtml(info.authorName || "")}</small></div>`
      + `<div class="message-info-row"><b>Sent</b><small>${escapeHtml(when(info.sentAt))}</small></div>`
      + (info.editedAt ? `<div class="message-info-row"><b>Edited</b><small>${escapeHtml(when(info.editedAt))}</small></div>` : "")
      + `<h4 class="message-info-head">Read by</h4>${readRows || '<p class="module-access-note">Nobody has read this message yet.</p>'}`
      + (notReadRows ? `<h4 class="message-info-head">Not read yet</h4>${notReadRows}` : ""));
  } catch (error) {
    showNotice(`Message info is not available: ${error.message}`, "warning");
  }
}
// Message Backup (1.0.80): own backup for every signed-in user,
// full backup for the Main Admin (desktop LAN / online own scope;
// the Admin Panel holds the all-companies online backup). The
// server / desktop main process enforces the scope — this panel
// only collects the date range and format.
function openUserMessagesBackupPanel(scope) {
  const isAll = scope === "all";
  openUserMessagesOptionsPanel(
    isAll ? "Download all message backup" : "Download my message backup",
    `<p class="user-messages-blocked-note">${isAll
      ? "Main Admin backup of every conversation. The download is recorded in the activity log."
      : "Only conversations you take part in — your direct chats and your groups. Nobody else's conversations are included. The download is recorded in the activity log."}</p>`
    + '<label class="message-backup-label">Date range'
    + '<select id="userMessagesBackupRange">'
    + '<option value="all">All time</option>'
    + '<option value="last30">Last 30 days</option>'
    + '<option value="custom">Custom dates</option></select></label>'
    + '<div id="userMessagesBackupCustom" class="message-backup-custom hidden">'
    + '<label class="message-backup-label">From<input type="date" id="userMessagesBackupFrom"></label>'
    + '<label class="message-backup-label">To<input type="date" id="userMessagesBackupTo"></label></div>'
    + '<label class="message-backup-label">Format'
    + '<select id="userMessagesBackupFormat">'
    + '<option value="xlsx">Excel (.xlsx) — readable</option>'
    + '<option value="json">JSON — restore-grade copy</option></select></label>'
    + '<p class="module-access-note">Attachment files themselves are not included — their names and sizes are listed. Maximum 10,000 messages per backup (the newest in the chosen range). The JSON file is the restore-grade copy; restore import is not available yet, so keep it as your backup.</p>'
    + '<p class="module-access-note hidden" id="userMessagesBackupError"></p>'
    + `<button type="button" class="primary message-backup-download" id="userMessagesBackupDownload" data-backup-scope="${isAll ? "all" : "own"}">Download backup</button>`);
  $("#userMessagesBackupRange")?.addEventListener("change", (event) => {
    $("#userMessagesBackupCustom")?.classList.toggle(
      "hidden", event.target.value !== "custom");
  });
  $("#userMessagesBackupDownload")?.addEventListener("click", () => {
    downloadUserMessagesBackup(isAll ? "all" : "own");
  });
}
async function downloadUserMessagesBackup(scope) {
  const range = $("#userMessagesBackupRange")?.value || "all";
  const format = $("#userMessagesBackupFormat")?.value || "xlsx";
  const from = $("#userMessagesBackupFrom")?.value || "";
  const to = $("#userMessagesBackupTo")?.value || "";
  const errorBox = $("#userMessagesBackupError");
  const fail = (message) => {
    if (errorBox) { errorBox.textContent = message; errorBox.classList.remove("hidden"); }
    showNotice(message, "warning");
  };
  if (range === "custom" && (!from || !to)) {
    fail("Choose a From date and a To date for the custom range.");
    return;
  }
  if (range === "custom" && from > to) {
    fail("The From date must be on or before the To date.");
    return;
  }
  const btn = $("#userMessagesBackupDownload");
  if (btn) { btn.disabled = true; btn.textContent = "Preparing backup…"; }
  try {
    const result = await window.erp.downloadMessageBackup(
      { scope, format, range, from, to });
    if (!result || !result.ok) {
      fail(result?.message || "The message backup could not be downloaded.");
      return;
    }
    showNotice(result.message || "Message backup downloaded.", "success");
    closeUserMessagesOptionsPanel();
  } catch (error) {
    fail(`The message backup could not be downloaded: ${error.message}`);
  } finally {
    if (btn && document.body.contains(btn)) {
      btn.disabled = false;
      btn.textContent = "Download backup";
    }
  }
}
async function openUserMessagesStarredPanel() {
  openUserMessagesOptionsPanel("Starred messages",
    '<p class="module-access-note">Loading…</p>');
  try {
    const result = await window.erp.getStarredMessages();
    if (!result || !result.ok) {
      $("#userMessagesOptionsPanelBody").innerHTML =
        `<p class="module-access-note">${escapeHtml(result?.message || "Starred messages are not available right now.")}</p>`;
      return;
    }
    const rows = result.starred || [];
    if (!rows.length) {
      $("#userMessagesOptionsPanelBody").innerHTML =
        '<p class="module-access-note">No starred messages yet. Star a message from its ⌄ menu and it will appear here.</p>';
      return;
    }
    $("#userMessagesOptionsPanelBody").innerHTML = rows.map((item) => {
      const m = item.message || {};
      const where = item.conversationKind === "group"
        ? `👥 ${item.groupName || "Group"}` : (item.peerName || item.peerId || "");
      const openAttr = item.conversationKind === "group"
        ? `data-message-starred-group="${escapeHtml(item.groupId)}"`
        : `data-message-starred-peer="${escapeHtml(item.peerId)}"`;
      return `<div class="message-group-member-row" ${openAttr}><span class="message-group-member-main"><b>${escapeHtml(where)}</b><small>${escapeHtml(stripMessageFormatting(m.text || "") || "📎 Attachment")} · ${escapeHtml(userMessageDayLabel(m.at))} ${escapeHtml(userMessageTime(m.at))}</small></span><span>⭐</span></div>`;
    }).join("");
  } catch (error) {
    $("#userMessagesOptionsPanelBody").innerHTML =
      `<p class="module-access-note">${escapeHtml(error.message)}</p>`;
  }
}
// Group @mention autocomplete: typing @ in a group lists members.
function hideUserMessageMentionPanel() {
  $("#userMessagesMentionPanel")?.classList.add("hidden");
}
function updateUserMessageMentionPanel() {
  const panel = $("#userMessagesMentionPanel");
  const input = $("#userMessagesInput");
  if (!panel || !input) return;
  const group = state.userMessagesSelectedGroup;
  if (!state.userMessagesSelectedGroupId || !group) { hideUserMessageMentionPanel(); return; }
  const before = input.value.slice(0, input.selectionStart ?? input.value.length);
  const match = before.match(/(^|\s)@([A-Za-z][A-Za-z ]{0,30})?$/);
  if (!match) { hideUserMessageMentionPanel(); return; }
  const query = (match[2] || "").trim().toLowerCase();
  const me = userMessagesMyId();
  const members = (group.members || [])
    .filter((m) => String(m.employeeId || "").toLowerCase() !== me)
    .filter((m) => !query || String(m.fullName || "").toLowerCase().includes(query))
    .slice(0, 8);
  if (!members.length) { hideUserMessageMentionPanel(); return; }
  panel.innerHTML = members.map((m) =>
    `<button type="button" class="message-mention-option" data-message-mention="${escapeHtml(m.employeeId)}" data-message-mention-name="${escapeHtml(m.fullName || m.employeeId)}"><span class="message-avatar">${escapeHtml(messageInitials(m.fullName || "?"))}</span><b>${escapeHtml(m.fullName || m.employeeId)}</b></button>`).join("");
  panel.classList.remove("hidden");
}
function insertUserMessageMention(employeeId, fullName) {
  const input = $("#userMessagesInput");
  if (!input) return;
  const caret = input.selectionStart ?? input.value.length;
  const before = input.value.slice(0, caret);
  const replaced = before.replace(/(^|\s)@([A-Za-z][A-Za-z ]{0,30})?$/,
    (whole, lead) => `${lead}@${fullName} `);
  input.value = replaced + input.value.slice(caret);
  state.userMessagesMentions = [...new Set(
    [...(state.userMessagesMentions || []), String(employeeId).toLowerCase()])];
  hideUserMessageMentionPanel();
  input.focus();
  const pos = replaced.length;
  input.setSelectionRange(pos, pos);
  userMessagesAutoGrow();
}
async function handleUserMessageOption(action, m, btn) {
  const withValue = userMessagesContextWith();
  closeUserMessageOptionsMenu();
  if (!m) return;
  if (action === "reply") startUserMessageReply(m);
  else if (action === "edit") startUserMessageEdit(m);
  else if (action === "copy") copyUserMessageText(m);
  else if (action === "forward") openUserMessageForwardPanel(m);
  else if (action === "info") openUserMessageInfo(m);
  else if (action === "react") {
    const emoji = btn?.dataset.messageEmoji || btn?.dataset.messageReactEmoji || "";
    const mine = (m.reactions || []).some(
      (r) => r.employeeId === userMessagesMyId() && r.emoji === emoji);
    await runUserMessageAction({
      action: "react", with: withValue, messageId: m.id,
      emoji: mine ? "" : emoji,
    });
  } else if (action === "star") {
    await runUserMessageAction({
      action: "star", with: withValue, messageId: m.id, starred: !m.starred,
    }, m.starred ? "Removed from starred messages." : "Message starred.");
  } else if (action === "pin") {
    await runUserMessageAction({
      action: "pin", with: withValue, messageId: m.id, pinned: !m.pinned,
    }, m.pinned ? "Message unpinned." : "Message pinned.");
  } else if (action === "delete-me") {
    await runUserMessageAction(
      { action: "delete", with: withValue, messageId: m.id, scope: "me" },
      "Message deleted for you.");
  } else if (action === "delete-everyone") {
    await runUserMessageAction(
      { action: "delete", with: withValue, messageId: m.id, scope: "everyone" },
      "Message deleted for everyone.");
  }
}


function renderUserMessagesList() {
  const list = $("#userMessagesList");
  const countEl = $("#userMessagesCount");
  if (countEl) countEl.textContent = ""; // privacy: never show total user count
  if (!list) return;
  if (!userMessagesCanChat()) {
    list.innerHTML = `<div class="user-messages-empty" style="padding:20px"><b>Sign in to message other users</b><p>Messages are only available to signed-in users.</p></div>`;
    return;
  }
  const search = ($("#userMessagesSearch")?.value || "").trim().toLowerCase();
  const me = userMessagesMyId();
  // Unified list: 1:1 chats + groups, most recent message first (users
  // with no conversation yet sort last, by name).
  const items = [];
  const listTab = state.userMessagesListTab === "new" ? "new" : "chats";
  // Privacy (1.0.117): New Chat never lists all accounts. It stays
  // empty until the user searches by name or ID (min 3 characters);
  // only matching people are shown.
  if (listTab === "new" && search.length < 3) {
    document.querySelectorAll("[data-msg-list-tab]").forEach((b) => b.classList.toggle("active", b.dataset.msgListTab === listTab));
    if (countEl) countEl.textContent = "";
    list.innerHTML = `<div class="user-messages-empty" style="padding:20px"><b>Search by name or ID</b><p>Type at least 3 characters to find a person. The full user list is private and is never shown.</p></div>`;
    return;
  }
  document.querySelectorAll("[data-msg-list-tab]").forEach((b) => b.classList.toggle("active", b.dataset.msgListTab === listTab));
  for (const u of state.userMessagesUsers) {
    if (search && !`${u.fullName || ""} ${u.employeeId || ""} ${u.department || ""} ${u.designation || ""}`.toLowerCase().includes(search)) continue;
    const conv = userMessagesConversationFor(u.employeeId);
    // Privacy (1.0.113): Chats shows ONLY my own conversations;
    // New Chat is the directory and never shows message previews.
    if (listTab === "chats" && !(conv && (conv.messageCount > 0 || conv.lastMessageAt))) continue;
    const last = stripMessageFormatting(conv?.lastMessage || "");
    const preview = listTab === "chats" && last ? `${conv.lastMessageFrom === me ? "You: " : ""}${last}` : (u.designation || u.department || u.employeeId || "");
    items.push({
      kind: "chat", id: u.employeeId, name: u.fullName || u.employeeId,
      unread: conv?.unread || 0, lastMessageAt: conv?.lastMessageAt || "",
      preview, when: conv?.lastMessageAt ? messageTimeShort(conv.lastMessageAt) : "",
      meta: [u.designation, u.department, u.employeeId ? `ID ${u.employeeId}` : "", isUserMessageBlocked(u.employeeId) ? "🚫 Blocked" : ""].filter(Boolean).join(" · "),
    });
  }
  for (const g of listTab === "chats" ? (state.userMessagesGroups || []) : []) {
    const memberText = (g.members || []).map((m) => `${m.fullName || ""} ${m.employeeId || ""}`).join(" ");
    if (search && !`${g.name || ""} ${memberText}`.toLowerCase().includes(search)) continue;
    let preview = stripMessageFormatting(g.lastMessage || "");
    if (g.lastMessageFrom === "system") preview = g.lastMessage || "";
    else if (g.lastMessageFrom === me) preview = `You: ${preview}`;
    else if (g.lastMessageFromName) preview = `${userMessagesFirstName(g.lastMessageFromName)}: ${preview}`;
    items.push({
      kind: "group", id: g.id, name: g.name || "Group",
      unread: g.unread || 0, mentionUnread: g.mentionUnread || 0,
      lastMessageAt: g.lastMessageAt || "",
      preview, when: g.lastMessageAt ? messageTimeShort(g.lastMessageAt) : "",
      meta: `${g.memberCount || (g.members || []).length} member${(g.memberCount || (g.members || []).length) === 1 ? "" : "s"}`,
    });
  }
  items.sort((a, b) => String(b.lastMessageAt || "").localeCompare(String(a.lastMessageAt || ""))
    || String(a.name || "").localeCompare(String(b.name || ""), undefined, { sensitivity: "base" }));
  if (!items.length) {
    list.innerHTML = `<div class="user-messages-empty" style="padding:20px"><b>${listTab === "chats" ? "No chats yet" : "No users found"}</b><p>${search ? "Try a different search." : listTab === "chats" ? "Tap New Chat to message someone. Your messages are private — only you and the other person can see them." : "No other users yet."}</p></div>`;
    return;
  }
  const missingPhotoIds = items.filter((i) => i.kind !== "group"
    && !state.profilePhotosById[String(i.id || "").toLowerCase()]).map((i) => i.id);
  if (missingPhotoIds.length) {
    fetchProfilePhotos(missingPhotoIds).then((changed) => {
      if (changed && state.view === "userMessages") renderUserMessagesList();
    }).catch(() => {});
  }
  list.innerHTML = items.map((item) => {
    if (item.kind === "group") {
      const selected = item.id === state.userMessagesSelectedGroupId;
      return `<div class="user-messages-user-row ${selected ? "selected" : ""}" data-user-messages-open-group="${escapeHtml(item.id)}">`
        + `<span class="message-group-icon">👥</span>`
        + `<div class="user-messages-user-row-main"><div class="user-messages-user-row-top"><b>${escapeHtml(item.name)}</b><small>${escapeHtml(item.when)}</small></div>`
        + `<small class="preview${item.unread ? " unread" : ""}">${escapeHtml(item.preview)}</small>`
        + `<small>${escapeHtml(item.meta)}${item.mentionUnread ? ' <span class="message-mention-badge" title="You were mentioned">@</span>' : ""}${item.unread ? ` <span class="message-unread-count">${item.unread}</span>` : ""}</small></div></div>`;
    }
    const selected = item.id === state.userMessagesSelectedId;
    return `<div class="user-messages-user-row ${selected ? "selected" : ""}" data-user-messages-open="${escapeHtml(item.id)}">`
      + messageAvatarHtml(item.id, item.name)
      + `<div class="user-messages-user-row-main"><div class="user-messages-user-row-top"><b>${escapeHtml(item.name)}</b><small>${escapeHtml(item.when)}</small></div>`
      + `<small class="preview${item.unread ? " unread" : ""}">${escapeHtml(item.preview)}</small>`
      + `<small>${escapeHtml(item.meta)}${item.unread ? ` <span class="message-unread-count">${item.unread}</span>` : ""}</small></div></div>`;
  }).join("");
}
function clearUserMessagesComposer() {
  const input = $("#userMessagesInput");
  if (input) { input.value = ""; userMessagesAutoGrow(); }
  clearUserMessageReplyEdit();
  state.userMessagesPendingFiles = [];
  renderUserMessagesFileChips();
  toggleUserMessagesEmojiPanel(false);
}
async function selectUserMessagesPeer(employeeId) {
  const peer = (state.userMessagesUsers || []).find((u) => u.employeeId === employeeId);
  if (!peer) return;
  state.userMessagesSelectedId = employeeId;
  state.userMessagesSelectedPeer = peer;
  state.userMessagesSelectedGroupId = "";
  state.userMessagesSelectedGroup = null;
  state.userMessagesPinned = [];
  closeUserMessagesGroupPanel();
  closeUserMessagesOptionsPanel();
  clearUserMessagesComposer();
  renderUserMessagesList();
  await loadUserMessagesConversation();
  $("#userMessagesInput")?.focus();
}
async function selectUserMessagesGroup(groupId) {
  const group = userMessagesGroupFor(groupId);
  if (!group) return;
  state.userMessagesSelectedGroupId = groupId;
  state.userMessagesSelectedGroup = group;
  state.userMessagesSelectedId = "";
  state.userMessagesSelectedPeer = null;
  state.userMessagesPinned = [];
  closeUserMessagesGroupPanel();
  closeUserMessagesOptionsPanel();
  clearUserMessagesComposer();
  renderUserMessagesList();
  await loadUserMessagesGroup();
  $("#userMessagesInput")?.focus();
}
async function loadUserMessagesGroup() {
  const groupId = state.userMessagesSelectedGroupId;
  if (!groupId) { renderUserMessagesThread(); return; }
  try {
    const result = await window.erp.getUserGroup({ id: groupId });
    if (!result || !result.ok) { showNotice(result?.message || "The group could not be opened.", "warning"); return; }
    state.userMessagesSelectedGroup = result.group || state.userMessagesSelectedGroup;
    state.userMessagesThread = (result.group?.messages || []).slice();
    state.userMessagesPinned = (result.group?.pinned || []).slice();
    if (result.group?.threadStamp) state.userMessagesThreadStamp = result.group.threadStamp;
    renderUserMessagesThread();
    // Opening the group cleared its unread count — refresh the list.
    await refreshUserMessagesBadge(true);
  } catch (error) {
    showNotice(`The group could not be opened: ${error.message}`, "warning");
  }
}
async function loadUserMessagesConversation() {
  const peerId = state.userMessagesSelectedId;
  if (!peerId) { renderUserMessagesThread(); return; }
  try {
    const result = await window.erp.getUserConversation({ with: peerId });
    if (!result || !result.ok) { showNotice(result?.message || "The conversation could not be opened.", "warning"); return; }
    state.userMessagesSelectedPeer = result.peer || state.userMessagesSelectedPeer;
    state.userMessagesThread = (result.conversation?.messages || []).slice();
    state.userMessagesPinned = (result.conversation?.pinned || []).slice();
    if (result.conversation?.threadStamp) state.userMessagesThreadStamp = result.conversation.threadStamp;
    renderUserMessagesThread();
    // Opening the conversation cleared its unread count — refresh the list.
    await refreshUserMessagesBadge(true);
  } catch (error) {
    showNotice(`The conversation could not be opened: ${error.message}`, "warning");
  }
}
// Messages composer: auto-growing box, emoji picker, file attachments,
// paste to attach (desktop 1.0.49).
// Online limits: up to 5 files, 3 MB total per message (enforced by
// messageFilesAddFiles on pick/paste, and again server-side).
// Categorized emoji picker (1.0.91): many more emojis, grouped
// like WhatsApp. Plain data — insert path unchanged.
const USER_MESSAGE_EMOJI_GROUPS = [
  { label: "Smileys", emojis: ["😀","😃","😄","😁","😆","😅","😂","🤣","😊","😇","🙂","🙃","😉","😌","😍","🥰","😘","😗","😙","😚","😋","😛","😝","😜","🤪","🤨","🧐","🤓","😎","🥸","🤩","🥳","😏","😒","😞","😔","😟","😕","🙁","☹️","😣","😖","😫","😩","🥺","😢","😭","😤","😠","😡","🤬","🤯","😳","🥵","🥶","😱","😨","😰","😥","😓","🤗","🤔","🤭","🤫","🤥","😶","😐","😑","😬","🙄","😯","😦","😧","😮","😲","🥱","😴","🤤","😪","😵","🤐","🥴","🤢","🤮","🤧","😷","🤒","🤕","🤑","🤠","😈","👿","👹","👺","🤡","💩","👻","💀","☠️","👽","👾","🤖","🎃","😺","😸","😹","😻","😼","😽","🙀","😿","😾"] },
  { label: "Gestures & People", emojis: ["👋","🤚","🖐️","✋","🖖","👌","🤌","🤏","✌️","🤞","🤟","🤘","🤙","👈","👉","👆","🖕","👇","☝️","👍","👎","✊","👊","🤛","🤜","👏","🙌","👐","🤲","🤝","🙏","✍️","💅","🤳","💪","🦾","🦿","🦵","🦶","👂","🦻","👃","🧠","🫀","🫁","🦷","🦴","👀","👁️","👅","👄","💋","🩸","👶","🧒","👦","👧","🧑","👱","👨","🧔","👩","🧓","👴","👵","🙍","🙎","🙅","🙆","💁","🙋","🧏","🙇","🤦","🤷","👮","🕵️","💂","🥷","👷","🤴","👸","👳","👲","🧕","🤵","👰","🤰","🤱","👼","🎅","🤶","🦸","🦹","🧙","🧚","🧛","🧜","🧝","🧞","🧟","💆","💇","🚶","🧍","🧎","🏃","💃","🕺","🕴️","👯","🧖","🧗","🤺","🏇","⛷️","🏂","🏌️","🏄","🚣","🏊","⛹️","🏋️","🚴","🚵","🤸","🤼","🤽","🤾","🤹","🧘","🛀","🛌"] },
  { label: "Hearts & Symbols", emojis: ["❤️","🧡","💛","💚","💙","💜","🖤","🤍","🤎","💔","❣️","💕","💞","💓","💗","💖","💘","💝","💟","☮️","✝️","☪️","🕉️","☸️","✡️","🔯","🕎","☯️","☦️","🛐","⛎","♈","♉","♊","♋","♌","♍","♎","♏","♐","♑","♒","♓","🆔","⚛️","🉑","☢️","☣️","📴","📳","🈶","🈚","🈸","🈺","🈷️","✴️","🆚","💮","🉐","㊙️","㊗️","🈴","🈵","🈹","🈲","🅰️","🅱️","🆎","🆑","🅾️","🆘","❌","⭕","🛑","⛔","📛","🚫","💯","💢","♨️","🚷","🚯","🚳","🚱","🔞","📵","🚭","❗","❕","❓","❔","‼️","⁉️","🔅","🔆","〽️","⚠️","🚸","🔱","⚜️","🔰","♻️","✅","🈯","💹","❇️","✳️","❎","🌐","💠","Ⓜ️","🌀","💤","🏧","🚾","♿","🅿️","🛗","🈳","🈂️","🛂","🛃","🛄","🛅","🚹","🚺","🚼","🚻","🚮","🎦","📶","🈁","🔣","ℹ️","🔤","🔡","🔠","🆖","🆗","🆙","🆒","🆕","🆓","0️⃣","1️⃣","2️⃣","3️⃣","4️⃣","5️⃣","6️⃣","7️⃣","8️⃣","9️⃣","🔟","#️⃣","*️⃣","⏏️","▶️","⏸️","⏯️","⏹️","⏺️","⏭️","⏮️","⏩","⏪","⏫","⏬","◀️","🔼","🔽","➡️","⬅️","⬆️","⬇️","↗️","↘️","↙️","↖️","↕️","↔️","↪️","↩️","⤴️","⤵️","🔀","🔁","🔂","🔄","🔃","🎵","🎶","➕","➖","➗","✖️","♾️","💲","💱","™️","©️","®️","〰️","➰","➿","🔚","🔙","🔛","🔝","🔜","✔️","☑️","🔘","⚪","⚫","🔴","🔵","🟠","🟡","🟢","🟣","🟤","🔺","🔻","🔸","🔹","🔶","🔷","🔳","🔲","▪️","▫️","◾","◽","◼️","◻️","🟥","🟧","🟨","🟩","🟦","🟪","🟫","⬛","⬜","🔈","🔇","🔉","🔊","🔔","🔕","📣","📢","💬","💭","🗯️","♠️","♣️","♥️","♦️","🃏","🎴","🀄","🕐","🕑","🕒","🕓","🕔","🕕","🕖","🕗","🕘","🕙","🕚","🕛"] },
  { label: "Animals & Nature", emojis: ["🐶","🐱","🐭","🐹","🐰","🦊","🐻","🐼","🐻‍❄️","🐨","🐯","🦁","🐮","🐷","🐽","🐸","🐵","🙈","🙉","🙊","🐒","🐔","🐧","🐦","🐤","🐣","🐥","🦆","🦅","🦉","🦇","🐺","🐗","🐴","🦄","🐝","🪱","🐛","🦋","🐌","🐞","🐜","🪰","🪲","🪳","🦟","🦗","🕷️","🕸️","🦂","🐢","🐍","🦎","🦖","🦕","🐙","🦑","🦐","🦞","🦀","🐡","🐠","🐟","🐬","🐳","🐋","🦈","🐊","🐅","🐆","🦓","🦍","🦧","🦣","🐘","🦛","🦏","🐪","🐫","🦒","🦘","🦬","🐃","🐂","🐄","🐎","🐖","🐏","🐑","🦙","🐐","🦌","🐕","🐩","🦮","🐕‍🦺","🐈","🐈‍⬛","🪶","🐓","🦃","🦤","🦚","🦜","🦢","🦩","🕊️","🐇","🦝","🦨","🦡","🦦","🦥","🐁","🐀","🐿️","🦔","🌵","🎄","🌲","🌳","🌴","🪵","🌱","🌿","☘️","🍀","🎍","🪴","🎋","🍃","🍂","🍁","🍄","🐚","🪨","🌾","💐","🌷","🌹","🥀","🌺","🌸","🌼","🌻","🌞","🌝","🌛","🌜","🌚","🌕","🌖","🌗","🌘","🌑","🌒","🌓","🌔","🌙","🌎","🌍","🌏","🪐","💫","⭐","🌟","✨","⚡","☄️","💥","🔥","🌪️","🌈","☀️","🌤️","⛅","🌥️","☁️","🌦️","🌧️","⛈️","🌩️","🌨️","❄️","☃️","⛄","🌬️","💨","💧","💦","☔","☂️","🌊","🌫️"] },
  { label: "Food & Drink", emojis: ["🍏","🍎","🍐","🍊","🍋","🍌","🍉","🍇","🍓","🫐","🍈","🍒","🍑","🥭","🍍","🥥","🥝","🍅","🍆","🥑","🥦","🥬","🥒","🌶️","🫑","🌽","🥕","🫒","🧄","🧅","🥔","🍠","🥐","🥯","🍞","🥖","🥨","🧀","🥚","🍳","🧈","🥞","🧇","🥓","🥩","🍗","🍖","🦴","🌭","🍔","🍟","🍕","🫓","🥪","🥙","🧆","🌮","🌯","🫔","🥗","🥘","🫕","🥫","🍝","🍜","🍲","🍛","🍣","🍱","🥟","🦪","🍤","🍙","🍚","🍘","🍥","🥠","🥮","🍢","🍡","🍧","🍨","🍦","🥧","🧁","🍰","🎂","🍮","🍭","🍬","🍫","🍿","🍩","🍪","🌰","🥜","🍯","🥛","🍼","🫖","☕","🍵","🧃","🥤","🧋","🍶","🍺","🍻","🥂","🍷","🥃","🍸","🍹","🧉","🍾","🧊","🥄","🍴","🍽️","🥣","🥡","🥢","🧂"] },
  { label: "Activities & Objects", emojis: ["⚽","🏀","🏈","⚾","🥎","🎾","🏐","🏉","🥏","🎱","🪀","🏓","🏸","🏒","🏑","🥍","🏏","🪃","🥅","⛳","🪁","🏹","🎣","🤿","🥊","🥋","🎽","🛹","🛼","🛷","⛸️","🥌","🎿","⛷️","🏂","🪂","🏋️","🤼","🤸","⛹️","🤺","🤾","🏌️","🏇","🧘","🏄","🏊","🤽","🚣","🧗","🚵","🚴","🏆","🥇","🥈","🥉","🏅","🎖️","🏵️","🎗️","🎫","🎟️","🎪","🤹","🎭","🩰","🎨","🎬","🎤","🎧","🎼","🎹","🥁","🪘","🎷","🎺","🪗","🎸","🪕","🎻","🎲","♟️","🎯","🎳","🎮","🎰","🧩","⌚","📱","📲","💻","⌨️","🖥️","🖨️","🖱️","🖲️","🕹️","🗜️","💽","💾","💿","📀","📼","📷","📸","📹","🎥","📽️","🎞️","📞","☎️","📟","📠","📺","📻","🎙️","🎚️","🎛️","🧭","⏱️","⏲️","⏰","🕰️","⌛","⏳","📡","🔋","🔌","💡","🔦","🕯️","🪔","🧯","🛢️","💸","💵","💴","💶","💷","🪙","💰","💳","💎","⚖️","🪜","🧰","🪛","🔧","🔨","⚒️","🛠️","⛏️","🪚","🔩","⚙️","🪤","🧱","⛓️","🧲","🔫","💣","🧨","🪓","🔪","🗡️","⚔️","🛡️","🚬","⚰️","🪦","⚱️","🏺","🔮","📿","🧿","💈","⚗️","🔭","🔬","🕳️","🩹","🩺","💊","💉","🩸","🧬","🦠","🧫","🧪","🌡️","🧹","🪠","🧺","🧻","🚽","🚰","🚿","🛁","🛀","🧼","🪥","🪒","🧽","🧴","🛎️","🔑","🗝️","🚪","🪑","🛏️","🛋️","🧸","🪆","🖼️","🪞","🪟","🛍️","🛒","🎁","🎈","🎏","🎀","🪄","🪅","🎊","🎉","🎎","🏮","🎐","🧧","✉️","📩","📨","📧","💌","📥","📤","📦","🏷️","📪","📫","📬","📭","📮","📯","📜","📃","📄","📑","🧾","📊","📈","📉","🗒️","🗓️","📆","📅","🗑️","📇","🗃️","🗳️","🗄️","📋","📁","📂","🗂️","🗞️","📰","📓","📔","📒","📕","📗","📘","📙","📚","📖","🔖","🧷","🔗","📎","🖇️","📐","📏","🧮","📌","📍","✂️","🖊️","🖋️","✒️","🖌️","🖍️","📝","✏️","🔍","🔎","🔏","🔐","🔒","🔓"] },
  { label: "Travel & Places", emojis: ["🚗","🚕","🚙","🚌","🚎","🏎️","🚓","🚑","🚒","🚐","🛻","🚚","🚛","🚜","🏍️","🛵","🚲","🛴","🛹","🛼","🚏","🛣️","🛤️","🛢️","⛽","🚨","🚥","🚦","🛑","🚧","⚓","⛵","🛶","🚤","🛳️","⛴️","🛥️","🚢","✈️","🛩️","🛫","🛬","🪂","💺","🚁","🚟","🚠","🚡","🛰️","🚀","🛸","🧳","🏖️","🏝️","🏜️","🏔️","⛰️","🌋","🗻","🏕️","⛺","🏠","🏡","🏘️","🏚️","🏗️","🏭","🏢","🏬","🏣","🏤","🏥","🏦","🏨","🏪","🏫","🏩","💒","🏛️","⛪","🕌","🕍","🛕","🕋","⛲","⛺","🌁","🌃","🏙️","🌄","🌅","🌆","🌇","🌉","♨️","🎠","🎡","🎢","💈","🎪","🚂","🚃","🚄","🚅","🚆","🚇","🚈","🚉","🚊","🚝","🚞","🚋","🚌","🚍","🚘","🚖","🚡","🚠","🚟","🗺️","🗿","🗽","🗼","🏰","🏯","🏟️","🎡","🎢","🎠","⛲","⛱️","🏖️","🏝️","🏜️","🌋","⛰️","🏔️","🗻","🏕️"] },
];
const USER_MESSAGE_EMOJIS = USER_MESSAGE_EMOJI_GROUPS.flatMap((g) => g.emojis);
function userMessagesAutoGrow() {
  const input = $("#userMessagesInput");
  if (!input) return;
  input.style.height = "auto";
  input.style.height = `${Math.min(Math.max(input.scrollHeight, 48), 160)}px`;
}
function renderUserMessagesEmojiPanel() {
  const panel = $("#userMessagesEmojiPanel");
  if (!panel) return;
  panel.innerHTML = USER_MESSAGE_EMOJI_GROUPS.map((g) =>
    `<div class="user-messages-emoji-heading">${g.label}</div><div class="user-messages-emoji-grid">${g.emojis.map((e) => `<button type="button" data-user-message-emoji="${e}">${e}</button>`).join("")}</div>`).join("");
}
function toggleUserMessagesEmojiPanel(show) {
  const panel = $("#userMessagesEmojiPanel");
  if (!panel) return;
  const willShow = typeof show === "boolean" ? show : panel.classList.contains("hidden");
  if (willShow && !panel.innerHTML) renderUserMessagesEmojiPanel();
  panel.classList.toggle("hidden", !willShow);
}
function insertUserMessageEmoji(emoji) {
  const input = $("#userMessagesInput");
  if (!input) return;
  const start = input.selectionStart ?? input.value.length;
  const end = input.selectionEnd ?? input.value.length;
  input.value = input.value.slice(0, start) + emoji + input.value.slice(end);
  const caret = start + emoji.length;
  input.focus();
  input.setSelectionRange(caret, caret);
  userMessagesAutoGrow();
}
function userMessageIsImage(attachment) {
  return String(attachment?.mime || "").startsWith("image/") || /\.(png|jpe?g|gif|bmp|webp)$/i.test(attachment?.name || "");
}

// ---- Voice messages (1.0.91): record with MediaRecorder, send as
// an audio attachment (same storage/limits as files), play back
// in the bubble. Duration travels in the filename (voice-…-12s.webm)
// so no schema change is needed on LAN or online.
let userMessageRecorder = null;
let userMessageRecordChunks = [];
let userMessageRecordStream = null;
let userMessageRecordStartedAt = 0;
let userMessageRecordTimer = null;
let userMessageRecordCancelled = false;
const USER_MESSAGE_VOICE_MAX_SECONDS = 300;
function userMessageVoiceDurationLabel(totalSeconds) {
  const s = Math.max(0, Math.round(Number(totalSeconds) || 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}
function userMessageIsVoice(attachment) {
  return String(attachment?.mime || "").startsWith("audio/")
    || /^voice-.*\.(webm|ogg|mp3|m4a|wav)$/i.test(attachment?.name || "");
}
function userMessageVoiceSeconds(attachment) {
  const m = String(attachment?.name || "").match(/-(\d+)s\.[^.]+$/i);
  return m ? Number(m[1]) : 0;
}
function stopUserMessageRecordTimer() {
  if (userMessageRecordTimer) clearInterval(userMessageRecordTimer);
  userMessageRecordTimer = null;
}
function setUserMessageRecordingUi(recording) {
  $("#userMessagesRecordingBar")?.classList.toggle("hidden", !recording);
  $("#userMessagesMicBtn")?.classList.toggle("recording", recording);
}
async function startUserMessageRecording() {
  if (userMessageRecorder) return;
  if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
    showNotice("Voice recording is not supported on this device.", "warning");
    return;
  }
  if (!state.userMessagesSelectedId && !state.userMessagesSelectedGroupId) {
    showNotice("Choose a user to message first.", "warning");
    return;
  }
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  } catch {
    showNotice("Microphone permission was denied. Allow microphone access to send a voice message.", "warning");
    return;
  }
  const mimeType = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg"]
    .find((type) => MediaRecorder.isTypeSupported(type)) || "";
  userMessageRecordStream = stream;
  userMessageRecordChunks = [];
  userMessageRecordCancelled = false;
  userMessageRecorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
  userMessageRecorder.ondataavailable = (event) => {
    if (event.data && event.data.size) userMessageRecordChunks.push(event.data);
  };
  userMessageRecorder.onstop = () => {
    stopUserMessageRecordTimer();
    setUserMessageRecordingUi(false);
    const seconds = Math.max(1, Math.round((Date.now() - userMessageRecordStartedAt) / 1000));
    const type = userMessageRecorder?.mimeType || mimeType || "audio/webm";
    const chunks = userMessageRecordChunks;
    userMessageRecorder = null;
    userMessageRecordChunks = [];
    userMessageRecordStream?.getTracks().forEach((track) => track.stop());
    userMessageRecordStream = null;
    if (userMessageRecordCancelled) return;
    const blob = new Blob(chunks, { type });
    if (!blob.size) { showNotice("The voice message was empty.", "warning"); return; }
    const ext = type.includes("mp4") ? "m4a" : type.includes("ogg") ? "ogg" : "webm";
    const reader = new FileReader();
    reader.onload = async () => {
      const data = String(reader.result || "").split(",")[1] || "";
      state.userMessagesPendingFiles.push({
        name: `voice-${Date.now()}-${seconds}s.${ext}`,
        mime: type.split(";")[0], size: blob.size, data,
      });
      renderUserMessagesFileChips();
      await sendUserMessage();
    };
    reader.readAsDataURL(blob);
  };
  userMessageRecordStartedAt = Date.now();
  userMessageRecorder.start();
  setUserMessageRecordingUi(true);
  const timeEl = $("#userMessagesRecordingTime");
  if (timeEl) timeEl.textContent = "0:00";
  userMessageRecordTimer = setInterval(() => {
    const elapsed = Math.floor((Date.now() - userMessageRecordStartedAt) / 1000);
    if (timeEl) timeEl.textContent = userMessageVoiceDurationLabel(elapsed);
    if (elapsed >= USER_MESSAGE_VOICE_MAX_SECONDS) stopUserMessageRecording(false);
  }, 500);
}
function stopUserMessageRecording(cancelled) {
  if (!userMessageRecorder) return;
  userMessageRecordCancelled = Boolean(cancelled);
  try { userMessageRecorder.stop(); } catch { setUserMessageRecordingUi(false); }
}
// Voice playback: one Audio element per attachment key, loaded
// on first play through the normal attachment read path.
const userMessageVoicePlayers = new Map();
async function toggleUserMessageVoice(key, btn) {
  const wrap = btn.closest(".message-voice");
  const bar = wrap?.querySelector(".message-voice-progress-fill");
  const timeEl = wrap?.querySelector(".message-voice-time");
  let player = userMessageVoicePlayers.get(key);
  if (player && !player.paused) {
    player.pause();
    btn.textContent = "▶";
    return;
  }
  if (!player) {
    let dataUrl = state.userMessageAttachmentUrls[key];
    if (!dataUrl) {
      const [peerId, attachmentId] = String(key || "").split("|");
      try {
        const result = await window.erp.getUserMessageAttachment({ with: peerId, attachmentId });
        if (!result || !result.ok || !result.dataUrl) {
          showNotice(result?.message || "The voice message could not be played.", "warning");
          return;
        }
        dataUrl = result.dataUrl;
        state.userMessageAttachmentUrls[key] = dataUrl;
      } catch (error) {
        showNotice(`The voice message could not be played: ${error.message}`, "warning");
        return;
      }
    }
    player = new Audio(dataUrl);
    userMessageVoicePlayers.set(key, player);
    player.addEventListener("timeupdate", () => {
      const total = player.duration && isFinite(player.duration)
        ? player.duration : Number(wrap?.dataset.voiceSeconds || 0);
      if (bar && total > 0) bar.style.width = `${Math.min(100, (player.currentTime / total) * 100)}%`;
      if (timeEl) timeEl.textContent = userMessageVoiceDurationLabel(player.currentTime);
    });
    player.addEventListener("ended", () => {
      btn.textContent = "▶";
      if (bar) bar.style.width = "0%";
      if (timeEl) timeEl.textContent = userMessageVoiceDurationLabel(
        Number(wrap?.dataset.voiceSeconds || 0));
    });
  }
  for (const [otherKey, other] of userMessageVoicePlayers) {
    if (otherKey !== key && !other.paused) other.pause();
  }
  document.querySelectorAll("[data-message-voice]").forEach((el) => {
    if (el !== btn) el.textContent = "▶";
  });
  try {
    await player.play();
    btn.textContent = "⏸";
  } catch {
    showNotice("The voice message could not be played.", "warning");
  }
}

function userMessageAttachmentsHtml(message, contextKey) {
  const attachments = Array.isArray(message.attachments) ? message.attachments : [];
  if (!attachments.length) return "";
  const context = String(contextKey || "").toLowerCase();
  return `<div class="message-attachments">` + attachments.map((a) => {
    const key = `${context}|${a.id}`;
    if (userMessageIsVoice(a)) {
      const seconds = userMessageVoiceSeconds(a);
      return `<span class="message-voice" data-voice-seconds="${seconds}"><button type="button" class="message-voice-play" data-message-voice="${escapeHtml(key)}" title="Play voice message" aria-label="Play voice message">▶</button><span class="message-voice-main"><span class="message-voice-progress"><span class="message-voice-progress-fill"></span></span><span class="message-voice-time">${userMessageVoiceDurationLabel(seconds)}</span></span><button type="button" class="message-voice-download" data-message-download-file="${escapeHtml(key)}" title="Download voice message" aria-label="Download">⬇</button></span>`;
    }
    if (userMessageIsImage(a)) {
      const cached = state.userMessageAttachmentUrls[key];
      if (cached) {
        return `<span class="message-attachment-image-wrap"><button type="button" class="message-attachment-image-btn" data-message-open-file="${escapeHtml(key)}" title="${escapeHtml(a.name || "")} — click to open"><img class="message-attachment-image" src="${cached}" alt="${escapeHtml(a.name || "")}"></button><button type="button" class="message-attachment-download-overlay" data-message-download-file="${escapeHtml(key)}" title="Download ${escapeHtml(a.name || "")}" aria-label="Download">⬇</button></span>`;
      }
      return `<button type="button" class="message-attachment-loading" data-message-attachment="${escapeHtml(key)}">📷 ${escapeHtml(a.name || "")} · ${messageFormatBytes(a.size)}</button>`;
    }
    const icon = /\.(xlsx?|csv)$/i.test(a.name || "") ? "📊" : /\.pdf$/i.test(a.name || "") ? "📄" : /\.(docx?|txt)$/i.test(a.name || "") ? "📝" : "📎";
    return `<span class="message-attachment-file-wrap"><button type="button" class="message-attachment-file" data-message-open-file="${escapeHtml(key)}" title="Open ${escapeHtml(a.name || "")}"><span class="message-attachment-icon">${icon}</span><span class="message-attachment-name">${escapeHtml(a.name || "")}</span><span class="message-attachment-size">${messageFormatBytes(a.size)}</span><span class="message-attachment-open">Open</span></button><button type="button" class="message-attachment-download" data-message-download-file="${escapeHtml(key)}" title="Download ${escapeHtml(a.name || "")}">⬇ Download</button></span>`;
  }).join("") + `</div>`;
}
async function loadUserMessageAttachmentImages(scope) {
  const root = scope || document;
  const placeholders = [...root.querySelectorAll("[data-message-attachment]")];
  for (const el of placeholders) {
    const key = el.dataset.messageAttachment || "";
    const [peerId, attachmentId] = key.split("|");
    if (!peerId || !attachmentId || state.userMessageAttachmentUrls[key]) continue;
    try {
      const result = await window.erp.getUserMessageAttachment({ with: peerId, attachmentId });
      if (result && result.ok && result.dataUrl) {
        state.userMessageAttachmentUrls[key] = result.dataUrl;
        const wrap = document.createElement("span");
        wrap.className = "message-attachment-image-wrap";
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "message-attachment-image-btn";
        btn.dataset.messageOpenFile = key;
        btn.title = "Click to open";
        const img = document.createElement("img");
        img.className = "message-attachment-image";
        img.src = result.dataUrl;
        img.alt = "";
        btn.appendChild(img);
        const dl = document.createElement("button");
        dl.type = "button";
        dl.className = "message-attachment-download-overlay";
        dl.dataset.messageDownloadFile = key;
        dl.title = "Download";
        dl.setAttribute("aria-label", "Download");
        dl.textContent = "⬇";
        wrap.appendChild(btn);
        wrap.appendChild(dl);
        el.replaceWith(wrap);
      } else {
        el.textContent = "📷 Attachment unavailable";
      }
    } catch {
      el.textContent = "📷 Attachment unavailable";
    }
  }
}
async function openUserMessageAttachment(key) {
  const [peerId, attachmentId] = String(key || "").split("|");
  if (!peerId || !attachmentId) return;
  try {
    const result = await window.erp.openUserMessageAttachment({ with: peerId, attachmentId });
    if (!result || !result.ok) showNotice(result?.message || "The attachment could not be opened.", "warning");
  } catch (error) {
    showNotice(`The attachment could not be opened: ${error.message}`, "warning");
  }
}
async function downloadUserMessageAttachment(key) {
  const [peerId, attachmentId] = String(key || "").split("|");
  if (!peerId || !attachmentId) return;
  try {
    const result = await window.erp.downloadUserMessageAttachment({ with: peerId, attachmentId });
    if (!result || !result.ok) {
      showNotice(result?.message || "The attachment could not be downloaded.", "warning");
    } else {
      showNotice(result.message || "Downloaded to your Downloads folder.", "success");
    }
  } catch (error) {
    showNotice(`The attachment could not be downloaded: ${error.message}`, "warning");
  }
}
function renderUserMessagesFileChips() {
  const wrap = $("#userMessagesFileChips");
  if (!wrap) return;
  wrap.innerHTML = state.userMessagesPendingFiles.map((f, i) =>
    `<span class="user-messages-file-chip">${escapeHtml(f.name)} · ${messageFormatBytes(f.size)}<button type="button" data-user-message-remove-file="${i}" title="Remove">×</button></span>`).join("");
  wrap.classList.toggle("hidden", !state.userMessagesPendingFiles.length);
}
// WhatsApp-style thread rendering for user-to-user Messages: no avatars,
// own bubbles right (green) with sent/read ticks, theirs left (white),
// one date pill per day ("Today" / "Yesterday" / "5 Dec 2026").
function userMessageDayKey(iso) {
  const d = new Date(iso);
  return isNaN(d.getTime()) ? "" : d.toDateString();
}
function userMessageDayLabel(iso) {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "";
  const now = new Date();
  if (d.toDateString() === now.toDateString()) return "Today";
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (d.toDateString() === yesterday.toDateString()) return "Yesterday";
  return `${d.getDate()} ${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][d.getMonth()]} ${d.getFullYear()}`;
}
function userMessageTime(iso) {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "";
  return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}
// WhatsApp-style group thread: sender names above bubbles (one stable
// colour per member), system events as centred pills, ticks: single grey
// = sent, double grey = read by at least one other member, double blue =
// read by every other member.
const USER_MESSAGE_SENDER_COLORS = ["#00a884", "#027eb5", "#7c3aed", "#d97706", "#dc2626", "#db2777", "#4d7c0f", "#0891b2"];
function userMessageSenderColor(employeeId) {
  let h = 0;
  const s = String(employeeId || "");
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return USER_MESSAGE_SENDER_COLORS[h % USER_MESSAGE_SENDER_COLORS.length];
}
function renderUserMessagesThread() {
  if (state.userMessagesSelectedGroupId) { renderUserMessagesGroupThread(); return; }
  renderUserMessagesPinnedBanner();
  const head = $("#userMessagesPeerName");
  const meta = $("#userMessagesPeerMeta");
  const avatar = $("#userMessagesPeerAvatar");
  const thread = $("#userMessagesThread");
  const peer = state.userMessagesSelectedPeer;
  $("#userMessagesGroupActions")?.classList.add("hidden");
  renderUserMessagesBlockButton();
  syncUserMessagesComposerBlocked();
  if (head) head.textContent = peer ? (peer.fullName || peer.employeeId || "") : "Select a user to start messaging";
  if (meta) meta.textContent = peer ? ([peer.designation, peer.department, peer.employeeId ? `ID ${peer.employeeId}` : ""].filter(Boolean).join(" · ") || peer.employeeId || "") : "Messages are saved online — the other user sees them when they sign in on the website.";
  if (avatar) {
    const peerPhoto = peer ? photoForEmployee(peer.employeeId) : "";
    if (peerPhoto) avatar.innerHTML = `<img class="message-avatar-img" src="${peerPhoto}" alt="">`;
    else avatar.textContent = peer ? messageInitials(peer.fullName || "?") : "?";
    if (peer?.employeeId) fetchProfilePhotos([peer.employeeId]).then((changed) => {
      if (changed && state.userMessagesSelectedId) renderUserMessagesThread();
    }).catch(() => {});
  }
  if (!thread) return;
  const me = userMessagesMyId();
  if (!userMessagesCanChat()) {
    thread.innerHTML = `<div class="user-messages-empty"><b>Sign in to message other users</b><p>Messages are only available to signed-in users.</p></div>`;
    return;
  }
  if (!peer) {
    thread.innerHTML = `<div class="user-messages-empty"><b>No conversation selected</b><p>Choose a user on the left to start messaging.</p></div>`;
    return;
  }
  const messages = state.userMessagesThread || [];
  const blockedBanner = isUserMessageBlocked(state.userMessagesSelectedId)
    ? `<div class="message-blocked-banner"><span>You blocked ${escapeHtml(peer.fullName || peer.employeeId || "this user")}. They cannot message you, and you cannot message them until you unblock.</span><button type="button" class="message-head-btn" data-user-message-unblock="${escapeHtml(state.userMessagesSelectedId)}">Unblock</button></div>`
    : "";
  if (!messages.length) {
    thread.innerHTML = blockedBanner + `<div class="user-messages-empty"><b>No messages yet</b><p>Write the first message to ${escapeHtml(peer.fullName || peer.employeeId || "")} below.</p></div>`;
    return;
  }
  const peerId = String(state.userMessagesSelectedId || "").toLowerCase();
  let html = blockedBanner;
  let lastDay = "";
  for (const m of messages) {
    const day = userMessageDayKey(m.at);
    if (day && day !== lastDay) {
      html += `<div class="message-date-sep">${escapeHtml(userMessageDayLabel(m.at))}</div>`;
      lastDay = day;
    }
    const mine = m.from === me;
    const ticks = mine ? userMessageTicksHtml(m, [peerId]) : "";
    html += userMessageBubbleHtml(m, { mine, ticks, contextKey: peerId });
  }
  thread.innerHTML = html;
  renderUserMessagesPinnedBanner();
  loadUserMessageAttachmentImages(thread);
  thread.scrollTop = thread.scrollHeight;
}
function renderUserMessagesGroupThread() {
  renderUserMessagesPinnedBanner();
  const head = $("#userMessagesPeerName");
  const meta = $("#userMessagesPeerMeta");
  const avatar = $("#userMessagesPeerAvatar");
  const thread = $("#userMessagesThread");
  const actions = $("#userMessagesGroupActions");
  const addBtn = $("#userMessagesGroupAddBtn");
  const group = state.userMessagesSelectedGroup;
  const me = userMessagesMyId();
  $("#userMessagesPeerActions")?.classList.add("hidden");
  syncUserMessagesComposerBlocked();
  if (head) head.textContent = group ? (group.name || "Group") : "Select a user to start messaging";
  if (meta) {
    if (!group) {
      meta.textContent = "Messages are saved online — the other user sees them when they sign in on the website.";
    } else {
      const names = (group.members || []).map((m) => userMessagesFirstName(m.fullName || m.employeeId)).filter(Boolean);
      meta.textContent = `${names.join(", ")} · ${group.memberCount || (group.members || []).length} members`;
    }
  }
  if (avatar) avatar.textContent = group ? "👥" : "?";
  if (actions) actions.classList.toggle("hidden", !group);
  if (addBtn && group) {
    const canManage = group.createdBy === me || state.access?.role === "main_admin";
    addBtn.classList.toggle("hidden", !canManage);
  }
  if (!thread) return;
  if (!userMessagesCanChat()) {
    thread.innerHTML = `<div class="user-messages-empty"><b>Sign in to message other users</b><p>Messages are only available to signed-in users.</p></div>`;
    return;
  }
  if (!group) {
    thread.innerHTML = `<div class="user-messages-empty"><b>No conversation selected</b><p>Choose a user on the left to start messaging.</p></div>`;
    return;
  }
  const messages = state.userMessagesThread || [];
  if (!messages.length) {
    thread.innerHTML = `<div class="user-messages-empty"><b>No messages yet</b><p>Write the first message to the group below.</p></div>`;
    return;
  }
  const others = (group.members || []).map((m) => String(m.employeeId || "").toLowerCase()).filter((id) => id && id !== me);
  let html = "";
  let lastDay = "";
  for (const m of messages) {
    const day = userMessageDayKey(m.at);
    if (day && day !== lastDay) {
      html += `<div class="message-date-sep">${escapeHtml(userMessageDayLabel(m.at))}</div>`;
      lastDay = day;
    }
    if (m.type === "system") {
      html += `<div class="message-system">${escapeHtml(m.text || "")}</div>`;
      continue;
    }
    const mine = m.from === me;
    const ticks = mine ? userMessageTicksHtml(m, others) : "";
    const sender = mine ? "" : `<div class="message-sender-name" style="color:${userMessageSenderColor(m.from)}">${escapeHtml(userMessagesFirstName(m.authorName || m.from))}</div>`;
    if (m.hiddenBlocked) {
      html += `<div class="message-row theirs"><div class="message-bubble theirs hidden-blocked">${sender}<div class="message-bubble-body">🚫 Message from a blocked user is hidden.</div><span class="message-bubble-meta">${escapeHtml(userMessageTime(m.at))}</span></div></div>`;
      continue;
    }
    html += userMessageBubbleHtml(m, { mine, ticks, senderHtml: sender, contextKey: group.id });
  }
  thread.innerHTML = html;
  renderUserMessagesPinnedBanner();
  loadUserMessageAttachmentImages(thread);
  thread.scrollTop = thread.scrollHeight;
}

// Unread badge (1.0.77): document title count prefix + favicon badge.
const ZBOM_BASE_TITLE = document.title || "ZBOM";
let zbomFaviconOriginal = null;
function drawUnreadBadgeDataUrl(total) {
  const label = total > 99 ? "99+" : String(total);
  const canvas = document.createElement("canvas");
  canvas.width = 32; canvas.height = 32;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#e53935";
  ctx.beginPath(); ctx.arc(16, 16, 15, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = "#ffffff";
  ctx.font = `bold ${label.length > 2 ? 13 : label.length > 1 ? 16 : 19}px Arial, sans-serif`;
  ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.fillText(label, 16, 17);
  return canvas.toDataURL("image/png");
}
let lastTitleBadgeTotal = null;
function updateTitleBadge(total) {
  if (total === lastTitleBadgeTotal) return;
  lastTitleBadgeTotal = total;
  document.title = total > 0 ? `(${total > 99 ? "99+" : total}) ${ZBOM_BASE_TITLE}` : ZBOM_BASE_TITLE;
  try {
    let link = document.querySelector('link[rel="icon"]');
    if (!link) { link = document.createElement("link"); link.rel = "icon"; document.head.appendChild(link); }
    if (zbomFaviconOriginal === null) zbomFaviconOriginal = link.getAttribute("href") || "";
    link.setAttribute("href", total > 0 ? drawUnreadBadgeDataUrl(total) : zbomFaviconOriginal);
  } catch {}
}
function renderUserMessagesBadge() {
  const total = state.userMessagesTotalUnread || 0;
  const navBadge = $("#userMessagesNavBadge");
  if (navBadge) {
    navBadge.textContent = total > 0 ? String(total) : "";
    navBadge.classList.toggle("hidden", total <= 0);
  }
  const totalBadge = $("#userMessagesTotalBadge");
  if (totalBadge) {
    totalBadge.textContent = total > 0 ? String(total) : "";
    totalBadge.classList.toggle("hidden", total <= 0);
  }
  updateTitleBadge(total);
}
async function refreshUserMessagesBadge(refreshList = false) {
  if (!userMessagesCanChat()) {
    if (state.userMessagesTotalUnread !== 0) { state.userMessagesTotalUnread = 0; renderUserMessagesBadge(); }
    state.messageSoundLastUnreadTotal = null;
    return;
  }
  try {
    const [convResult, groupResult] = await Promise.all([
      window.erp.getUserConversations(),
      window.erp.getUserGroups(),
    ]);
    if (convResult && convResult.ok) state.userMessagesConversations = convResult.conversations || [];
    if (groupResult && groupResult.ok) state.userMessagesGroups = groupResult.groups || [];
    state.userMessagesTotalUnread = (convResult?.totalUnread || 0) + (groupResult?.totalUnread || 0);
    // A new message from someone else grows the unread total — ding once.
    // The first reading after sign-in is the baseline, so old unread
    // messages never sound. This runs before the open thread reloads (and
    // marks its messages read), so a reply in the open chat still dings.
    userMessageSoundMaybePlay(state.userMessagesTotalUnread);
    renderUserMessagesBadge();
    if (refreshList || state.view === "userMessages") renderUserMessagesList();
    // A new reply in the open chat appears without re-opening it.
    if (state.view === "userMessages" && state.userMessagesSelectedGroupId) {
      const group = userMessagesGroupFor(state.userMessagesSelectedGroupId);
      if (group && ((group.messageCount || 0) !== (state.userMessagesThread || []).length
        || (group.threadStamp && group.threadStamp !== state.userMessagesThreadStamp))) {
        await loadUserMessagesGroup();
      }
    } else if (state.view === "userMessages" && state.userMessagesSelectedId) {
      const conv = userMessagesConversationFor(state.userMessagesSelectedId);
      if (conv && ((conv.messageCount || 0) !== (state.userMessagesThread || []).length
        || (conv.threadStamp && conv.threadStamp !== state.userMessagesThreadStamp))) {
        await loadUserMessagesConversation();
      }
    }
  } catch {}
}
async function sendUserMessage() {
  if (state.userMessagesEditing) {
    const input = $("#userMessagesInput");
    const text = (input?.value || "").trim();
    if (!text) { showNotice("Write a message first.", "warning"); return; }
    const editing = state.userMessagesEditing;
    const result = await runUserMessageAction({
      action: "edit", with: userMessagesContextWith(),
      messageId: editing.id, text,
      mentions: state.userMessagesMentions || [],
    }, "Message edited.");
    if (result) clearUserMessagesComposer();
    return;
  }
  if (state.userMessagesSelectedGroupId) { await sendUserGroupMessage(); return; }
  const input = $("#userMessagesInput");
  const peerId = state.userMessagesSelectedId;
  if (!peerId) { showNotice("Choose a user to message first.", "warning"); return; }
  const text = (input?.value || "").trim();
  const attachments = state.userMessagesPendingFiles.slice();
  if (!text && !attachments.length) { showNotice("Write a message or attach a file first.", "warning"); return; }
  const btn = $("#userMessagesSendBtn");
  if (btn) btn.disabled = true;
  try {
    const result = await window.erp.sendUserMessage({
      to: peerId, text, attachments,
      replyToId: state.userMessagesReplyTo?.id || "",
    });
    if (!result || !result.ok) { showNotice(result?.message || "The message could not be sent.", "warning"); return; }
    if (input) { input.value = ""; userMessagesAutoGrow(); }
    clearUserMessageReplyEdit();
    state.userMessagesPendingFiles = [];
    renderUserMessagesFileChips();
    toggleUserMessagesEmojiPanel(false);
    state.userMessagesThread = (result.conversation?.messages || []).slice();
    renderUserMessagesThread();
    await refreshUserMessagesBadge(true);
  } catch (error) {
    showNotice(`The message could not be sent: ${error.message}`, "warning");
  } finally {
    if (btn) btn.disabled = false;
  }
}

async function sendUserGroupMessage() {
  const input = $("#userMessagesInput");
  const groupId = state.userMessagesSelectedGroupId;
  if (!groupId) { showNotice("Choose a group to message first.", "warning"); return; }
  const text = (input?.value || "").trim();
  const attachments = state.userMessagesPendingFiles.slice();
  if (!text && !attachments.length) { showNotice("Write a message or attach a file first.", "warning"); return; }
  const btn = $("#userMessagesSendBtn");
  if (btn) btn.disabled = true;
  try {
    const result = await window.erp.sendUserGroupMessage({
      groupId, text, attachments,
      replyToId: state.userMessagesReplyTo?.id || "",
      mentions: state.userMessagesMentions || [],
    });
    if (!result || !result.ok) { showNotice(result?.message || "The message could not be sent.", "warning"); return; }
    if (input) { input.value = ""; userMessagesAutoGrow(); }
    clearUserMessageReplyEdit();
    state.userMessagesPendingFiles = [];
    renderUserMessagesFileChips();
    toggleUserMessagesEmojiPanel(false);
    state.userMessagesSelectedGroup = result.group || state.userMessagesSelectedGroup;
    state.userMessagesThread = (result.group?.messages || []).slice();
    state.userMessagesPinned = (result.group?.pinned || []).slice();
    if (result.group?.threadStamp) state.userMessagesThreadStamp = result.group.threadStamp;
    renderUserMessagesThread();
    await refreshUserMessagesBadge(true);
  } catch (error) {
    showNotice(`The message could not be sent: ${error.message}`, "warning");
  } finally {
    if (btn) btn.disabled = false;
  }
}

// ---- User-message groups: New Group panel (create) + Manage panel ----
function openUserMessagesGroupPanel(mode) {
  const panel = $("#userMessagesGroupPanel");
  const chat = panel?.closest(".user-messages-chat");
  if (!panel || !chat) return;
  $("#userMessagesBlockedPanel")?.classList.add("hidden");
  $("#userMessagesOptionsPanel")?.classList.add("hidden");
  state.userMessagesGroupPanelMode = mode;
  $("#userMessagesGroupPanelTitle").textContent = mode === "manage" ? "Manage Group" : "New Group";
  chat.classList.add("message-group-panel-open");
  panel.classList.remove("hidden");
  renderUserMessagesGroupPanel();
  $("#userMessagesGroupName")?.focus();
}
function closeUserMessagesGroupPanel() {
  const panel = $("#userMessagesGroupPanel");
  const chat = panel?.closest(".user-messages-chat");
  if (!panel || !chat) return;
  state.userMessagesGroupPanelMode = "";
  chat.classList.remove("message-group-panel-open");
  panel.classList.add("hidden");
  renderUserMessagesThread();
}
function renderUserMessagesGroupPanel() {
  const body = $("#userMessagesGroupPanelBody");
  if (!body) return;
  if (state.userMessagesGroupPanelMode === "manage") { renderUserMessagesGroupManage(body); return; }
  // Create mode: name + member picker over the recognizable directory.
  const search = ($("#userMessagesGroupSearch")?.value || "").trim().toLowerCase();
  const picked = new Set([...body.querySelectorAll("[data-user-message-group-member]:checked")].map((el) => el.dataset.userMessageGroupMember));
  const users = state.userMessagesUsers.filter((u) => {
    if (!search) return true;
    return `${u.fullName || ""} ${u.employeeId || ""} ${u.department || ""} ${u.designation || ""}`.toLowerCase().includes(search);
  });
  body.innerHTML = `<label class="message-group-field">Group name<input id="userMessagesGroupName" maxlength="50" placeholder="e.g. Knitting Team" value="${escapeHtml(body.querySelector("#userMessagesGroupName")?.value || "")}"></label>`
    + `<label class="message-group-field">Add members<input id="userMessagesGroupSearch" placeholder="Search name, ID, department…" value="${escapeHtml(search)}"></label>`
    + `<div class="message-group-members">${users.length ? users.map((u) => `<label class="message-group-member-row"><input type="checkbox" data-user-message-group-member="${escapeHtml(u.employeeId)}" ${picked.has(u.employeeId) ? "checked" : ""}><span class="message-avatar">${escapeHtml(messageInitials(u.fullName || "?"))}</span><span class="message-group-member-main"><b>${escapeHtml(u.fullName || "")}</b><small>${escapeHtml([u.designation, u.department, u.employeeId ? `ID ${u.employeeId}` : ""].filter(Boolean).join(" · "))}</small></span></label>`).join("") : `<p class="module-access-note">No users found.</p>`}</div>`
    + `<div class="message-group-actions"><button type="button" class="primary" id="userMessagesGroupCreateBtn">Create Group</button><button type="button" class="secondary" id="userMessagesGroupCancelBtn">Cancel</button></div>`;
  const searchInput = body.querySelector("#userMessagesGroupSearch");
  searchInput?.addEventListener("input", () => {
    const caret = searchInput.selectionStart ?? searchInput.value.length;
    renderUserMessagesGroupPanel();
    const next = body.querySelector("#userMessagesGroupSearch");
    if (next) { next.focus(); next.setSelectionRange(caret, caret); }
  });
}
function renderUserMessagesGroupManage(body) {
  const group = state.userMessagesSelectedGroup;
  if (!group) { body.innerHTML = `<p class="module-access-note">Open a group first.</p>`; return; }
  const me = userMessagesMyId();
  const canManage = group.createdBy === me || state.access?.role === "main_admin";
  const memberIds = new Set((group.members || []).map((m) => String(m.employeeId || "").toLowerCase()));
  const search = ($("#userMessagesGroupSearch")?.value || "").trim().toLowerCase();
  const picked = new Set([...body.querySelectorAll("[data-user-message-group-member]:checked")].map((el) => el.dataset.userMessageGroupMember));
  const nonMembers = state.userMessagesUsers.filter((u) => !memberIds.has(u.employeeId) && (!search || `${u.fullName || ""} ${u.employeeId || ""} ${u.department || ""} ${u.designation || ""}`.toLowerCase().includes(search)));
  body.innerHTML = `<div class="message-group-section"><b>Members (${memberIds.size})</b>`
    + (group.members || []).map((m) => `<div class="message-group-member-row"><span class="message-avatar">${escapeHtml(messageInitials(m.fullName || "?"))}</span><span class="message-group-member-main"><b>${escapeHtml(m.fullName || "")}</b><small>${escapeHtml([m.designation, m.department, m.employeeId ? `ID ${m.employeeId}` : ""].filter(Boolean).join(" · "))}${m.employeeId === group.createdBy ? " · Creator" : ""}</small></span>${m.employeeId !== me && m.role !== "main_admin" ? `<button type="button" class="message-head-btn" data-user-message-block-toggle="${escapeHtml(m.employeeId)}">${isUserMessageBlocked(m.employeeId) ? "Unblock" : "Block"}</button>` : ""}${canManage && m.employeeId !== me ? `<button type="button" class="message-head-btn" data-user-message-group-remove="${escapeHtml(m.employeeId)}">Remove</button>` : ""}</div>`).join("")
    + `</div>`
    + (canManage ? `<div class="message-group-section"><b>Add members</b><label class="message-group-field"><input id="userMessagesGroupSearch" placeholder="Search name, ID, department…" value="${escapeHtml(search)}"></label><div class="message-group-members">${nonMembers.length ? nonMembers.map((u) => `<label class="message-group-member-row"><input type="checkbox" data-user-message-group-member="${escapeHtml(u.employeeId)}" ${picked.has(u.employeeId) ? "checked" : ""}><span class="message-avatar">${escapeHtml(messageInitials(u.fullName || "?"))}</span><span class="message-group-member-main"><b>${escapeHtml(u.fullName || "")}</b><small>${escapeHtml([u.designation, u.department, u.employeeId ? `ID ${u.employeeId}` : ""].filter(Boolean).join(" · "))}</small></span></label>`).join("") : `<p class="module-access-note">Everyone is already a member.</p>`}</div><div class="message-group-actions"><button type="button" class="primary" id="userMessagesGroupAddMembersBtn">Add Selected</button><button type="button" class="secondary" id="userMessagesGroupCancelBtn">Done</button></div></div>`
      : `<div class="message-group-actions"><button type="button" class="secondary" id="userMessagesGroupCancelBtn">Done</button></div>`);
  const searchInput = body.querySelector("#userMessagesGroupSearch");
  searchInput?.addEventListener("input", () => {
    const caret = searchInput.selectionStart ?? searchInput.value.length;
    renderUserMessagesGroupPanel();
    const next = body.querySelector("#userMessagesGroupSearch");
    if (next) { next.focus(); next.setSelectionRange(caret, caret); }
  });
}
async function submitUserMessagesGroupCreate() {
  const body = $("#userMessagesGroupPanelBody");
  if (!body) return;
  const name = (body.querySelector("#userMessagesGroupName")?.value || "").trim();
  const members = [...body.querySelectorAll("[data-user-message-group-member]:checked")].map((el) => el.dataset.userMessageGroupMember);
  if (!name) { showNotice("Give the group a name.", "warning"); return; }
  if (!members.length) { showNotice("Choose at least one member.", "warning"); return; }
  try {
    const result = await window.erp.createUserGroup({ name, members });
    if (!result || !result.ok) { showNotice(result?.message || "The group could not be created.", "warning"); return; }
    const groupId = result.group?.id || "";
    closeUserMessagesGroupPanel();
    await refreshUserMessagesBadge(true);
    if (groupId) await selectUserMessagesGroup(groupId);
    showNotice("Group created.", "success");
  } catch (error) {
    showNotice(`The group could not be created: ${error.message}`, "warning");
  }
}
async function submitUserMessagesGroupAdd() {
  const body = $("#userMessagesGroupPanelBody");
  const groupId = state.userMessagesSelectedGroupId;
  if (!body || !groupId) return;
  const members = [...body.querySelectorAll("[data-user-message-group-member]:checked")].map((el) => el.dataset.userMessageGroupMember);
  if (!members.length) { showNotice("Choose at least one user to add.", "warning"); return; }
  try {
    const result = await window.erp.addUserGroupMembers({ id: groupId, members });
    if (!result || !result.ok) { showNotice(result?.message || "Members could not be added.", "warning"); return; }
    state.userMessagesSelectedGroup = result.group || state.userMessagesSelectedGroup;
    state.userMessagesThread = (result.group?.messages || []).slice();
    state.userMessagesPinned = (result.group?.pinned || []).slice();
    if (result.group?.threadStamp) state.userMessagesThreadStamp = result.group.threadStamp;
    closeUserMessagesGroupPanel();
    renderUserMessagesThread();
    await refreshUserMessagesBadge(true);
    showNotice("Members added.", "success");
  } catch (error) {
    showNotice(`Members could not be added: ${error.message}`, "warning");
  }
}
async function removeUserMessagesGroupMember(memberId) {
  const groupId = state.userMessagesSelectedGroupId;
  if (!groupId || !memberId) return;
  try {
    const result = await window.erp.removeUserGroupMember({ id: groupId, member: memberId });
    if (!result || !result.ok) { showNotice(result?.message || "That member could not be removed.", "warning"); return; }
    state.userMessagesSelectedGroup = result.group || state.userMessagesSelectedGroup;
    state.userMessagesThread = (result.group?.messages || []).slice();
    state.userMessagesPinned = (result.group?.pinned || []).slice();
    if (result.group?.threadStamp) state.userMessagesThreadStamp = result.group.threadStamp;
    renderUserMessagesGroupPanel();
    renderUserMessagesThread();
    await refreshUserMessagesBadge(true);
    showNotice("Member removed.", "success");
  } catch (error) {
    showNotice(`That member could not be removed: ${error.message}`, "warning");
  }
}
async function leaveUserMessagesGroup() {
  const groupId = state.userMessagesSelectedGroupId;
  if (!groupId) return;
  try {
    const result = await window.erp.leaveUserGroup({ id: groupId });
    if (!result || !result.ok) { showNotice(result?.message || "You could not leave the group.", "warning"); return; }
    state.userMessagesSelectedGroupId = "";
    state.userMessagesSelectedGroup = null;
    state.userMessagesThread = [];
    renderUserMessagesThread();
    await refreshUserMessagesBadge(true);
    showNotice("You left the group.", "success");
  } catch (error) {
    showNotice(`You could not leave the group: ${error.message}`, "warning");
  }
}

// ---- Genuine User Reviews (4 or 5 stars only) ----

// ---- Online Messages polling (1.0.61) ----
// Realtime does not fit the serverless function model, so the web UI
// polls: the open thread every 5 seconds while the Messages view is
// showing, and the unread badge / conversation list every 15 seconds
// otherwise (the 5s tick also refreshes the badge first, so a reply
// in the open chat still dings before it is marked read — the same
// ordering as desktop). The thread fetch compares a signature so an
// unchanged thread (including read ticks) never re-renders or jumps
// the scroll position while the user is reading history.
const USER_MESSAGES_THREAD_POLL_MS = 5000;
const USER_MESSAGES_BADGE_POLL_MS = 15000;
let userMessagesPollTick = 0;
let userMessagesPollBusy = false;
async function pollUserMessagesThread() {
  const threadEl = $("#userMessagesThread");
  const wasNearBottom = !threadEl
    || threadEl.scrollHeight - threadEl.scrollTop - threadEl.clientHeight < 80;
  const prevScrollTop = threadEl ? threadEl.scrollTop : 0;
  let result = null;
  try {
    if (state.userMessagesSelectedGroupId) {
      result = await window.erp.getUserGroup({ id: state.userMessagesSelectedGroupId });
      if (!result || !result.ok) return;
      const next = result.group?.messages || [];
      if (JSON.stringify(next) === JSON.stringify(state.userMessagesThread)
        && JSON.stringify(result.group?.pinned || []) === JSON.stringify(state.userMessagesPinned || [])
        && JSON.stringify(result.group?.members || []) === JSON.stringify(state.userMessagesSelectedGroup?.members || [])) return;
      state.userMessagesSelectedGroup = result.group || state.userMessagesSelectedGroup;
      state.userMessagesThread = next.slice();
    } else if (state.userMessagesSelectedId) {
      result = await window.erp.getUserConversation({ with: state.userMessagesSelectedId });
      if (!result || !result.ok) return;
      const next = result.conversation?.messages || [];
      if (JSON.stringify(next) === JSON.stringify(state.userMessagesThread)
        && JSON.stringify(result.conversation?.pinned || []) === JSON.stringify(state.userMessagesPinned || [])) return;
      state.userMessagesSelectedPeer = result.peer || state.userMessagesSelectedPeer;
      state.userMessagesThread = next.slice();
    } else {
      return;
    }
  } catch { return; }
  renderUserMessagesThread();
  if (threadEl && !wasNearBottom) threadEl.scrollTop = prevScrollTop;
}
async function pollUserMessages() {
  if (userMessagesPollBusy || !userMessagesCanChat()) return;
  userMessagesPollBusy = true;
  try {
    userMessagesPollTick += 1;
    const inMessages = state.view === "userMessages";
    const badgeEvery = Math.max(1, Math.round(USER_MESSAGES_BADGE_POLL_MS / USER_MESSAGES_THREAD_POLL_MS));
    if (inMessages || userMessagesPollTick % badgeEvery === 0) {
      await refreshUserMessagesBadge(inMessages);
    }
    if (inMessages) await pollUserMessagesThread();
  } catch {} finally {
    userMessagesPollBusy = false;
  }
}
function startUserMessagesPolling() {
  window.setInterval(() => { pollUserMessages().catch(() => {}); }, USER_MESSAGES_THREAD_POLL_MS);
}

// User-to-User Messages: send, Enter to send, auto-growing box, emoji
// picker, file attachments, search, and user selection.
$("#userMessagesSendBtn")?.addEventListener("click", sendUserMessage);
$("#userMessagesInput")?.addEventListener("keydown", (event) => {
  if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); sendUserMessage(); }
});
$("#userMessagesInput")?.addEventListener("input", () => {
  userMessagesAutoGrow();
  updateUserMessageMentionPanel();
});
$("#userMessagesInput")?.addEventListener("paste", userMessagesOnPaste);
$("#userMessagesEmojiBtn")?.addEventListener("click", (event) => { event.stopPropagation(); toggleUserMessagesEmojiPanel(); });
$("#userMessagesEmojiPanel")?.addEventListener("click", (event) => {
  const btn = event.target.closest("[data-user-message-emoji]");
  if (btn) insertUserMessageEmoji(btn.dataset.userMessageEmoji || "");
});
$("#userMessagesAttachBtn")?.addEventListener("click", (event) => {
  event.stopPropagation();
  $("#userMessagesAttachMenu")?.classList.toggle("hidden");
});
$("#userMessagesAttachMenu")?.addEventListener("click", (event) => {
  const option = event.target.closest("[data-attach-kind]");
  if (!option) return;
  $("#userMessagesAttachMenu")?.classList.add("hidden");
  const input = $("#userMessagesFileInput");
  if (!input) return;
  input.accept = option.dataset.attachKind === "media" ? "image/*,video/*" : "";
  input.click();
});
document.addEventListener("click", (event) => {
  if (!event.target.closest("#userMessagesAttachMenu")
    && !event.target.closest("#userMessagesAttachBtn")) {
    $("#userMessagesAttachMenu")?.classList.add("hidden");
  }
});
$("#userMessagesMicBtn")?.addEventListener("click", () => {
  if (userMessageRecorder) stopUserMessageRecording(false);
  else startUserMessageRecording();
});
$("#userMessagesRecordingSend")?.addEventListener("click", () => stopUserMessageRecording(false));
$("#userMessagesRecordingCancel")?.addEventListener("click", () => stopUserMessageRecording(true));
$("#userMessagesFileInput")?.addEventListener("change", (event) => messageFilesFromInput(event.target, "userMessagesPendingFiles", renderUserMessagesFileChips));
$("#userMessagesFileChips")?.addEventListener("click", (event) => {
  const btn = event.target.closest("[data-user-message-remove-file]");
  if (!btn) return;
  state.userMessagesPendingFiles.splice(Number(btn.dataset.userMessageRemoveFile), 1);
  renderUserMessagesFileChips();
});
$("#userMessagesThread")?.addEventListener("click", (event) => {
  const optionsBtn = event.target.closest("[data-message-options]");
  if (optionsBtn) {
    event.stopPropagation();
    openUserMessageOptionsMenu(optionsBtn.dataset.messageOptions, optionsBtn);
    return;
  }
  const heartBtn = event.target.closest("[data-message-heart]");
  if (heartBtn) {
    const m = userMessageById(heartBtn.dataset.messageHeart);
    if (m) handleUserMessageOption("react", m, heartBtn);
    return;
  }
  const chip = event.target.closest("[data-message-react-chip]");
  if (chip) {
    const m = userMessageById(chip.dataset.messageReactChip);
    if (m) handleUserMessageOption("react", m, chip);
    return;
  }
  const quote = event.target.closest("[data-message-quote]");
  if (quote) {
    const row = document.querySelector(
      `[data-message-row="${CSS.escape(quote.dataset.messageQuote)}"]`);
    row?.scrollIntoView({ behavior: "smooth", block: "center" });
    row?.classList.add("message-row-flash");
    setTimeout(() => row?.classList.remove("message-row-flash"), 1200);
    return;
  }
  const voiceBtn = event.target.closest("[data-message-voice]");
  if (voiceBtn) { toggleUserMessageVoice(voiceBtn.dataset.messageVoice, voiceBtn); return; }
  const downloadBtn = event.target.closest("[data-message-download-file]");
  if (downloadBtn) { downloadUserMessageAttachment(downloadBtn.dataset.messageDownloadFile); return; }
  const openBtn = event.target.closest("[data-message-open-file]");
  if (openBtn) openUserMessageAttachment(openBtn.dataset.messageOpenFile);
});
// Long-press / right-click a bubble opens the same options menu.
let userMessageLongPressTimer = null;
$("#userMessagesThread")?.addEventListener("pointerdown", (event) => {
  const row = event.target.closest("[data-message-row]");
  if (!row || event.target.closest("button")) return;
  userMessageLongPressTimer = setTimeout(() => {
    openUserMessageOptionsMenu(row.dataset.messageRow, row);
  }, 550);
});
["pointerup", "pointercancel", "pointermove"].forEach((name) =>
  $("#userMessagesThread")?.addEventListener(name, () => {
    if (userMessageLongPressTimer) clearTimeout(userMessageLongPressTimer);
    userMessageLongPressTimer = null;
  }));
$("#userMessagesThread")?.addEventListener("contextmenu", (event) => {
  const row = event.target.closest("[data-message-row]");
  if (!row) return;
  event.preventDefault();
  openUserMessageOptionsMenu(row.dataset.messageRow, row);
});
$("#userMessagesOptionsMenu")?.addEventListener("click", (event) => {
  const btn = event.target.closest("[data-message-action]");
  if (!btn) return;
  const m = userMessageById(state.userMessagesOptionsFor);
  // Reaction buttons carry the emoji in data-message-emoji; the
  // chip handler shape expects dataset.messageEmoji — same thing.
  handleUserMessageOption(btn.dataset.messageAction, m, btn);
});
document.addEventListener("click", (event) => {
  const menu = $("#userMessagesOptionsMenu");
  if (menu && !menu.classList.contains("hidden")
    && Date.now() - (state.userMessagesOptionsOpenedAt || 0) > 450
    && !event.target.closest("#userMessagesOptionsMenu")
    && !event.target.closest("[data-message-options]")) {
    closeUserMessageOptionsMenu();
  }
  if (event.target.closest("#userMessagesComposerPreviewClose")) {
    clearUserMessageReplyEdit();
    const input = $("#userMessagesInput");
    if (input) { input.value = ""; userMessagesAutoGrow(); }
  }
  const pinnedJump = event.target.closest("[data-message-pinned-jump]");
  if (pinnedJump) {
    const row = document.querySelector(
      `[data-message-row="${CSS.escape(pinnedJump.dataset.messagePinnedJump)}"]`);
    if (row) {
      row.scrollIntoView({ behavior: "smooth", block: "center" });
      row.classList.add("message-row-flash");
      setTimeout(() => row.classList.remove("message-row-flash"), 1200);
    } else {
      showNotice("The pinned message is in older history.", "info");
    }
  }
});
$("#userMessagesMentionPanel")?.addEventListener("click", (event) => {
  const btn = event.target.closest("[data-message-mention]");
  if (btn) insertUserMessageMention(
    btn.dataset.messageMention, btn.dataset.messageMentionName || "");
});
$("#userMessagesOptionsPanelClose")?.addEventListener("click", closeUserMessagesOptionsPanel);
$("#userMessagesOptionsPanelBody")?.addEventListener("click", async (event) => {
  const forwardTo = event.target.closest("[data-message-forward-to]");
  const forwardGroup = event.target.closest("[data-message-forward-group]");
  if (forwardTo || forwardGroup) {
    const messageId = state.userMessagesForwardFor;
    closeUserMessagesOptionsPanel();
    await runUserMessageAction({
      action: "forward", with: userMessagesContextWith(), messageId,
      to: forwardTo?.dataset.messageForwardTo || "",
      toGroupId: forwardGroup?.dataset.messageForwardGroup || "",
    });
    return;
  }
  const starredPeer = event.target.closest("[data-message-starred-peer]");
  const starredGroup = event.target.closest("[data-message-starred-group]");
  if (starredPeer) {
    closeUserMessagesOptionsPanel();
    selectUserMessagesPeer(starredPeer.dataset.messageStarredPeer);
  } else if (starredGroup) {
    closeUserMessagesOptionsPanel();
    selectUserMessagesGroup(starredGroup.dataset.messageStarredGroup);
  }
});
document.addEventListener("click", (event) => {
  const panel = $("#userMessagesEmojiPanel");
  if (panel && !panel.classList.contains("hidden")
    && !event.target.closest("#userMessagesEmojiPanel")
    && !event.target.closest("#userMessagesEmojiBtn")) {
    toggleUserMessagesEmojiPanel(false);
  }
});
$("#userMessagesSearch")?.addEventListener("input", () => renderUserMessagesList());
document.querySelectorAll("[data-msg-list-tab]").forEach((b) => b.addEventListener("click", () => {
  state.userMessagesListTab = b.dataset.msgListTab === "new" ? "new" : "chats";
  const s = $("#userMessagesSearch"); if (s) s.placeholder = state.userMessagesListTab === "new" ? "Search users…" : "Search chats…";
  renderUserMessagesList();
}));
$("#userMessagesMenuBtn")?.addEventListener("click", (event) => { event.stopPropagation(); toggleUserMessagesMenu(); });
$("#userMessagesMenuNewGroup")?.addEventListener("click", () => { toggleUserMessagesMenu(false); openUserMessagesGroupPanel("create"); });
$("#userMessagesMenuBlocked")?.addEventListener("click", () => { toggleUserMessagesMenu(false); openUserMessagesBlockedPanel(); });
$("#userMessagesMenuStarred")?.addEventListener("click", () => { toggleUserMessagesMenu(false); openUserMessagesStarredPanel(); });
$("#userMessagesMenuBackup")?.addEventListener("click", () => { toggleUserMessagesMenu(false); openUserMessagesBackupPanel("own"); });
$("#userMessagesMenuBackupAll")?.addEventListener("click", () => { toggleUserMessagesMenu(false); openUserMessagesBackupPanel("all"); });
$("#userMessagesMenuSound")?.addEventListener("click", () => { toggleUserMessageSound(); });
document.addEventListener("click", (event) => {
  const menu = $("#userMessagesMenu");
  if (menu && !menu.classList.contains("hidden")
    && !event.target.closest("#userMessagesMenu")
    && !event.target.closest("#userMessagesMenuBtn")) {
    toggleUserMessagesMenu(false);
  }
  const unblockBtn = event.target.closest("[data-user-message-unblock]");
  if (unblockBtn) {
    unblockUserMessageUser(unblockBtn.dataset.userMessageUnblock,
      unblockBtn.dataset.userMessageUnblockBlocker || "",
      unblockBtn.dataset.userMessageUnblockCompany || "");
  }
});
$("#userMessagesBlockedPanelClose")?.addEventListener("click", closeUserMessagesBlockedPanel);
$("#userMessagesBlockBtn")?.addEventListener("click", () => {
  const peerId = String(state.userMessagesSelectedId || "").toLowerCase();
  if (!peerId) return;
  if (isUserMessageBlocked(peerId)) unblockUserMessageUser(peerId);
  else blockUserMessageUser(peerId);
});
$("#userMessagesFormatBar")?.addEventListener("click", (event) => {
  if (event.target.closest("#userMessagesTextColorBtn")) { toggleUserMessagesColorPalette(); return; }
  const formatBtn = event.target.closest("[data-message-format]");
  if (formatBtn) wrapUserMessageFormat(formatBtn.dataset.messageFormat);
});
$("#userMessagesColorPalette")?.addEventListener("click", (event) => {
  const swatch = event.target.closest("[data-message-color]");
  if (swatch) { applyUserMessageColor(swatch.dataset.messageColor); return; }
  if (event.target.closest("#userMessagesColorApply")) applyCustomUserMessageColor();
});
$("#userMessagesColorHex")?.addEventListener("keydown", (event) => {
  if (event.key === "Enter") { event.preventDefault(); applyCustomUserMessageColor(); }
});
document.addEventListener("click", (event) => {
  const palette = $("#userMessagesColorPalette");
  if (palette && !palette.classList.contains("hidden")
    && !event.target.closest("#userMessagesColorPalette")
    && !event.target.closest("#userMessagesTextColorBtn")) {
    toggleUserMessagesColorPalette(false);
  }
});
$("#userMessagesGroupPanelClose")?.addEventListener("click", closeUserMessagesGroupPanel);
$("#userMessagesGroupAddBtn")?.addEventListener("click", () => openUserMessagesGroupPanel("manage"));
$("#userMessagesGroupLeaveBtn")?.addEventListener("click", leaveUserMessagesGroup);
$("#userMessagesGroupPanelBody")?.addEventListener("click", (event) => {
  if (event.target.closest("#userMessagesGroupCreateBtn")) { submitUserMessagesGroupCreate(); return; }
  if (event.target.closest("#userMessagesGroupAddMembersBtn")) { submitUserMessagesGroupAdd(); return; }
  if (event.target.closest("#userMessagesGroupCancelBtn")) { closeUserMessagesGroupPanel(); return; }
  const removeBtn = event.target.closest("[data-user-message-group-remove]");
  if (removeBtn) removeUserMessagesGroupMember(removeBtn.dataset.userMessageGroupRemove);
  const blockToggleBtn = event.target.closest("[data-user-message-block-toggle]");
  if (blockToggleBtn) {
    const memberId = blockToggleBtn.dataset.userMessageBlockToggle;
    if (isUserMessageBlocked(memberId)) unblockUserMessageUser(memberId);
    else blockUserMessageUser(memberId);
  }
});
$("#calculatorBtn")?.addEventListener("click", toggleCalculator);
$("#calculatorCloseBtn")?.addEventListener("click", closeCalculator);
$("#calculatorKeys")?.addEventListener("click", (event) => {
  const btn = event.target.closest("[data-calc-key]");
  if (btn) calcInput(btn.dataset.calcKey);
});
document.addEventListener("keydown", (event) => {
  if ($("#calculatorPanel")?.classList.contains("hidden")) return;
  const tag = event.target?.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
  const key = event.key;
  if (/^[0-9]$/.test(key) || key === ".") { calcInput(key); event.preventDefault(); }
  else if (key === "+" || key === "-") { calcInput(key); event.preventDefault(); }
  else if (key === "*") { calcInput("×"); event.preventDefault(); }
  else if (key === "/") { calcInput("÷"); event.preventDefault(); }
  else if (key === "%") { calcInput("%"); event.preventDefault(); }
  else if (key === "Enter" || key === "=") { calcInput("="); event.preventDefault(); }
  else if (key === "Backspace") { calcInput("⌫"); event.preventDefault(); }
  else if (key === "Escape") { closeCalculator(); }
  else if (key.toLowerCase() === "c") { calcInput("C"); }
});
// User reviews: floating button, star choice, submit, Admin moderation.
$("#reviewNavBtn")?.addEventListener("click", () => { document.body.classList.remove("drawer-open"); toggleReviewPanel(); });
$("#reviewCloseBtn")?.addEventListener("click", toggleReviewPanel);
$("#reviewForm")?.addEventListener("click", (event) => {
  const starBtn = event.target.closest("[data-review-stars]");
  if (starBtn) {
    state.reviewsSelectedStars = Number(starBtn.dataset.reviewStars);
    $$(".review-star-btn").forEach((b) => b.classList.toggle("selected", Number(b.dataset.reviewStars) === state.reviewsSelectedStars));
    return;
  }
  if (event.target.closest("#reviewSubmitBtn")) submitReview();
  else if (event.target.closest("#reviewSignInBtn")) { toggleReviewPanel(); openAdminLogin(); }
});
$("#reviewList")?.addEventListener("click", (event) => {
  const hideBtn = event.target.closest("[data-review-hide]");
  const unhideBtn = event.target.closest("[data-review-unhide]");
  const removeBtn = event.target.closest("[data-review-remove]");
  if (hideBtn) moderateReview(hideBtn.dataset.reviewHide, "hide");
  else if (unhideBtn) moderateReview(unhideBtn.dataset.reviewUnhide, "unhide");
  else if (removeBtn) moderateReview(removeBtn.dataset.reviewRemove, "remove");
});
$("#userMessagesList")?.addEventListener("click", (event) => {
  const groupRow = event.target.closest("[data-user-messages-open-group]");
  if (groupRow) { selectUserMessagesGroup(groupRow.dataset.userMessagesOpenGroup); return; }
  const row = event.target.closest("[data-user-messages-open]");
  if (row) selectUserMessagesPeer(row.dataset.userMessagesOpen);
});
// Message sound toggles (Messages head + profile dropdown) and the
// Support row: opens Messages with the Main Admin conversation
// (found by role in the directory, never hardcoded); guests get the
// sign-in dialog. Logout stays the last row of the dropdown.
$("#headerProfileSoundBtn")?.addEventListener("click", (e) => {
  e.stopPropagation();
  toggleUserMessageSound();
});
$("#changeProfilePhotoButton")?.addEventListener("click", (e) => {
  e.stopPropagation();
  toggleHeaderProfileDropdown(false);
  if (!state.authenticated) {
    openAdminLogin();
  } else {
    selectProfilePhoto();
  }
});
$("#userMessagesSoundBtn")?.addEventListener("click", () => toggleUserMessageSound());
$("#headerProfileSupportBtn")?.addEventListener("click", async (e) => {
  e.stopPropagation();
  toggleHeaderProfileDropdown(false);
  if (!state.authenticated) {
    openAdminLogin();
    return;
  }
  try {
    if (!state.userMessagesUsers?.length) await loadUserMessagesView();
  } catch {}
  const admin = (state.userMessagesUsers || []).find((u) => u.role === "main_admin");
  if (!admin) {
    showNotice("The Main Admin is not available in the user directory.", "warning");
    return;
  }
  changeView("userMessages");
  await selectUserMessagesPeer(admin.employeeId);
});

// ---- Genuine User Reviews (4 or 5 stars only) ----
function toggleReviewPanel() {
  const panel = $("#reviewPanel");
  if (!panel) return;
  const opening = panel.classList.contains("hidden");
  panel.classList.toggle("hidden", !opening);
  if (opening) loadReviewsPanel();
}

async function loadReviewsPanel() {
  try {
    const result = await window.erp.getReviews();
    if (!result || !result.ok) {
      showNotice(result?.message || "Reviews are not available right now.", "warning");
      return;
    }
    state.reviewsData = result;
    renderReviewsPanel();
  } catch {}
}

function renderReviewsPanel() {
  const data = state.reviewsData || { reviews: [], own: null, summary: { four: 0, five: 0, total: 0, average: 0 }, signedIn: false };
  const summaryEl = $("#reviewSummary");
  if (summaryEl) {
    const s = data.summary || { four: 0, five: 0, total: 0, average: 0 };
    summaryEl.innerHTML = `<b>${s.total} review${s.total === 1 ? "" : "s"}</b> · ⭐⭐⭐⭐ ${s.four} · ⭐⭐⭐⭐⭐ ${s.five}${s.total ? ` · average ${s.average}` : ""}`;
  }
  const list = $("#reviewList");
  const isAdmin = state.access.role === "main_admin";
  if (list) {
    const rows = isAdmin && data.all ? data.all : data.reviews;
    list.innerHTML = (rows || []).length ? (rows || []).map((r) => {
      const stars = "⭐".repeat(r.stars || 5);
      const controls = isAdmin
        ? `<div class="review-controls"><button class="secondary" data-review-hide="${r.id}" ${r.hidden ? "disabled" : ""}>Hide</button><button class="secondary" data-review-unhide="${r.id}" ${!r.hidden || r.removed ? "disabled" : ""}>Unhide</button><button class="secondary" data-review-remove="${r.id}" ${r.removed ? "disabled" : ""}>Remove</button></div>`
        : "";
      const flags = `${r.hidden ? " · hidden" : ""}${r.removed ? " · removed" : ""}`;
      return `<article class="review-item"><div class="review-stars">${stars}</div><p>${escapeHtml(r.comment || "")}</p><small>${escapeHtml(r.userName || "")} · ${formatDate(r.createdAt)}${r.updatedAt && r.updatedAt !== r.createdAt ? ` · updated ${formatDate(r.updatedAt)}` : ""}${flags}</small>${controls}</article>`;
    }).join("") : `<p class="module-access-note">No reviews yet — be the first to share your experience.</p>`;
  }
  const form = $("#reviewForm");
  if (form) {
    if (!data.signedIn) {
      form.innerHTML = `<p class="module-access-note">Please sign in to leave a review.</p><button class="primary" id="reviewSignInBtn">Sign In</button>`;
    } else {
      const own = data.own;
      const stars = state.reviewsSelectedStars || own?.stars || 0;
      form.innerHTML = `<p><b>${own ? "Your review (update it below)" : "Leave a review"}</b></p>`
        + `<div class="review-stars-select"><button type="button" class="review-star-btn ${stars === 4 ? "selected" : ""}" data-review-stars="4">⭐⭐⭐⭐<small>4 stars</small></button><button type="button" class="review-star-btn ${stars === 5 ? "selected" : ""}" data-review-stars="5">⭐⭐⭐⭐⭐<small>5 stars</small></button></div>`
        + `<textarea id="reviewComment" placeholder="Write about your experience with ZBOM…" rows="3">${own ? escapeHtml(own.comment || "") : ""}</textarea>`
        + `<button class="primary" id="reviewSubmitBtn">${own ? "Update Review" : "Submit Review"}</button>`;
    }
  }
}

async function submitReview() {
  const stars = state.reviewsSelectedStars || state.reviewsData?.own?.stars || 0;
  const comment = ($("#reviewComment")?.value || "").trim();
  if (![4, 5].includes(stars)) { showNotice("Please choose 4 stars or 5 stars.", "warning"); return; }
  if (!comment) { showNotice("Write a short comment about your experience.", "warning"); return; }
  const btn = $("#reviewSubmitBtn");
  if (btn) { btn.disabled = true; btn.textContent = "Saving…"; }
  try {
    const result = await window.erp.submitReview({ stars, comment });
    if (!result || !result.ok) { showNotice(result?.message || "The review could not be saved.", "warning"); return; }
    state.reviewsSelectedStars = 0;
    showNotice(result.message || "Thank you — your review was saved.", "success");
    await loadReviewsPanel();
  } catch (error) {
    showNotice(`The review could not be saved: ${error.message}`, "warning");
  } finally {
    if (btn) { btn.disabled = false; }
  }
}

async function moderateReview(reviewId, action) {
  try {
    const result = await window.erp.moderateReview({ reviewId, action });
    if (!result || !result.ok) { showNotice(result?.message || "The review could not be moderated.", "warning"); return; }
    showNotice(result.message || "Done.", "success");
    await loadReviewsPanel();
  } catch (error) {
    showNotice(`The review could not be moderated: ${error.message}`, "warning");
  }
}

function changeView(view) {
  if (!view) return;
  // Guest lockdown (1.0.65): private views redirect to a public
  // calculator instead of rendering company data. This also covers
  // a denied/expired user who signs out — guest is narrower, never
  // wider, than any signed-in account.
  if (isGuestPublicOnly() && !PUBLIC_GUEST_VIEWS.has(view)) {
    if (!PUBLIC_GUEST_VIEWS.has(state.view)) changeView("productionCalculation");
    else showGuestLockedPrompt(false);
    return;
  }
  // Guest trial expired (Batch B2): calculators require login.
  if (guestTrialExpired() && PUBLIC_GUEST_VIEWS.has(view)) {
    applyTrialLock();
    $("#trialExpiredOverlay")?.classList.remove("hidden");
    return;
  }
  // Free user (Batch B2): calculators + Messages + Settings only.
  if (isFreeUser() && !FREE_USER_VIEWS.has(view)) {
    if (!FREE_USER_VIEWS.has(state.view)) changeView("productionCalculation");
    else showGuestLockedPrompt(true);
    return;
  }
  try {
    if (RESTRICTED_MODULES.has(view) && !canAccessRestrictedModule()) {
      showAccessRestricted();
      return;
    }
    // BOM Check is part of LSMW: it follows the LSMW module-access flag.
    const accessView = view === "bomCheck" ? "lsmwBomUpload" : view;
    if (state.moduleAccess && state.moduleAccess[accessView] === false
      && !(PUBLIC_GUEST_VIEWS.has(accessView) && (isFreeUser() || !state.authenticated))) {
      const label = (MODULE_ACCESS_MODULES.find((m) => m.id === accessView) || {}).label || accessView;
      showAccessDenied(accessView, label);
      return;
    }
    const previousView = state.view;
    const seconds = Math.max(1, Math.round((Date.now() - (state.viewStartedAt || Date.now())) / 1000));
    const previousLabel = {
      dashboard: "Overview", materials: "Fabric Material Code", codeRequirement: "Code Requirement File",
      routingUploadFormat: "ROUTING Upload File", characteristicsUpload: "Characteristics Upload File", sapAssistant: "SAP Assistant",
      summary: "Circular Knitting", diaWiseSummary: "Dia Wise Summary", manpower: "Knitting Team", machineProfile: "Machine Profile", productionCalculation: "Production Calculation", ydStripeCalculator: "YD Stripe Calculator", fleeceCalculation: "Fabric Yarn Calculation", department: state.department || "Department Workspace",
      administration: "Administration", settings: "Settings", userMessages: "Messages",
    }[previousView] || previousView;
    if (previousView && window.erp && typeof window.erp.recordUsage === "function") {
      try {
        window.erp.recordUsage({ module: previousLabel, moduleId: previousView, seconds, file: state.departmentStatuses?.[state.department]?.file || "" }).catch(() => {});
      } catch (e) {}
    }
    state.view = view;
    state.viewStartedAt = Date.now();
    const materialChildViews = new Set(["codeRequirement", "zkngMaterialUpload", "lsmwBomUpload", "bomCheck", "routingUploadFormat", "characteristicsUpload", "sapAssistant"]);
    if (materialChildViews.has(view) || view === "materials") setMaterialMenuExpanded(true);
    const summaryChildViews = new Set(["diaWiseSummary", "subcontractStatus", "manpower", "machineProfile", "productionCalculation", "ydStripeCalculator", "fleeceCalculation"]);
    if (summaryChildViews.has(view) || view === "summary") setNavGroupExpanded("primarySummaryNav", "summarySubmodules", true);
    if (view === "administration") setNavGroupExpanded("administrationNav", "administrationSubmodules", true);
    $$(".view").forEach((element) => element.classList.toggle("active", element.id === view));
    $$("nav button, .submodule-nav").forEach((button) => button.classList.toggle(
      "active",
      button.dataset.view === view && (view !== "department" || button.dataset.department === state.department),
    ));
    const pageTitle = $("#pageTitle");
    if (pageTitle) {
      pageTitle.textContent = {
        dashboard: "Overview",
        materials: "Fabric Material Code",
        codeRequirement: "Code Requirement File",
        routingUploadFormat: "ROUTING Upload File",
        zkngMaterialUpload: "ZKNG Material Upload File",
        lsmwBomUpload: "LSMW BOM Upload File",
        bomCheck: "BOM Check",
        characteristicsUpload: "Characteristics Upload File",
        sapAssistant: "SAP Assistant",
        summary: state.departments[0] || "Circular Knitting",
        diaWiseSummary: "Dia Wise Summary", subcontractStatus: "Subcontract Status",
        manpower: "Knitting Team", machineProfile: "Machine Profile",
        productionCalculation: "Production Calculation",
        ydStripeCalculator: "YD Stripe Calculator",
        fleeceCalculation: "Fabric Yarn Calculation",
        department: state.department || "Department Workspace",
        administration: "Administration",
        settings: "Settings",
        userMessages: "Messages",
      }[view] || "Overview";
    }
    if (view === "userMessages") loadUserMessagesView();
    if (view === "dashboard") renderOverviewStatus();
    if (view === "department") {
      if ($("#departmentWorkspaceTitle")) $("#departmentWorkspaceTitle").textContent = state.department;
      renderDepartmentStatus(state.department);
    }
    if (view === "materials") renderMaterials();
    if (view === "codeRequirement") renderCodeRequirementPreview();
    if (view === "summary") {
      state.circularSearchOpen = false;
      renderCircularDashboard();
      if (!state.summaryOptionsReady) {
        populateSummarySearchOptions();
        state.summaryOptionsReady = true;
      }
      renderSummary();
    }
    if (view === "diaWiseSummary") renderDiaWiseSummary();
    if (view === "manpower") refreshManpowerState();
    if (view === "machineProfile") refreshMachineProfileState();
    if (view === "productionCalculation") renderProductionCalculation();
    if (view === "ydStripeCalculator") renderYdStripeCalculator();
    if (view === "fleeceCalculation") renderFleeceCalculation();
    if (view === "routingUploadFormat") refreshRoutingState();
    if (view === "zkngMaterialUpload") refreshZkngState();
    if (view === "lsmwBomUpload") refreshLsmwBomState();
    if (view === "bomCheck") refreshBomCheckState();
    if (view === "characteristicsUpload") refreshCharacteristicsState();
    if (view === "sapAssistant") refreshSapAssistantState();
    updateHeaderLastUpdated(view);
  } catch (error) {
    console.error("changeView error:", error);
  }
}

function updateHeaderLastUpdated(view = state.view) {
  const sourceId = {
    materials: "materialFileUpdated",
    codeRequirement: "materialFileUpdated",
    routingUploadFormat: "materialFileUpdated",
    zkngMaterialUpload: "materialFileUpdated",
    lsmwBomUpload: "materialFileUpdated",
    bomCheck: "materialFileUpdated",
    summary: "summaryFileUpdated",
    diaWiseSummary: "summaryFileUpdated",
    department: "departmentFileUpdated",
  }[view];
  const headerUpdate = $("#headerLastUpdated");
  if (!sourceId) {
    headerUpdate.classList.add("hidden");
    return;
  }
  const value = $(`#${sourceId}`)?.textContent || "Not updated yet";
  headerUpdate.querySelector("strong").textContent = value;
  headerUpdate.classList.remove("hidden");
}

function renderDepartmentStatus(department) {
  const status = state.departmentStatuses?.[department];
  $("#departmentUpdateTitle").textContent = department || "Department";
  $("#departmentFileUpdated").textContent = status?.uploadedAt ? formatDate(status.uploadedAt) : "Not updated yet";
  $("#departmentFileName").textContent = status?.file || "No file uploaded";
  if (state.view === "department") updateHeaderLastUpdated("department");
}

function initials(name) {
  return String(name || "User")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0])
    .join("")
    .toUpperCase();
}

// Canonical department list (1.0.84): account-creation dropdowns must
// NEVER be empty, even before state loads or offline. Marketing
// Department + Others included; server/registry list wins when present.
const FALLBACK_DEPARTMENTS = [
  "Circular Knitting", "Flat Knitting", "Yarn Processing",
  "Fabric Processing", "Fabric Finishing", "Fabric Quality",
  "Marketing Department", "Others",
];
function departmentOptions() {
  const list = Array.isArray(state.departments) && state.departments.length
    ? state.departments.slice() : FALLBACK_DEPARTMENTS.slice();
  for (const name of ["Marketing Department", "Others"]) {
    if (!list.includes(name)) list.push(name);
  }
  return list;
}
function fillRegisterDepartmentSelect() {
  const select = $("#registerDepartment");
  if (!select) return;
  const current = select.value;
  select.innerHTML = "";
  const placeholder = document.createElement("option");
  placeholder.value = "";
  placeholder.textContent = "Select department";
  select.appendChild(placeholder);
  departmentOptions().forEach((department) => {
    const option = document.createElement("option");
    option.value = department;
    option.textContent = department;
    select.appendChild(option);
  });
  if (current) select.value = current;
}

function fillDepartmentSelect(select, departments) {
  select.innerHTML = "";
  departments.forEach((department) => {
    const option = document.createElement("option");
    option.value = department;
    option.textContent = department;
    select.appendChild(option);
  });
}

function openDepartmentView(department) {
  state.department = department;
  changeView("department");
}

// Sidebar icons (1.0.23): Lucide icons (ISC) inlined as SVG so the offline app
// needs no CDN. One icon per department; unknown/custom departments fall back
// to the generic department icon.
const DEPARTMENT_NAV_ICONS = {
  "Circular Knitting": '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8" /><path d="M21 3v5h-5" /><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16" /><path d="M8 16H3v5" /></svg>',
  "Flat Knitting": '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect width="18" height="18" x="3" y="3" rx="2" /><path d="M3 9h18" /><path d="M3 15h18" /><path d="M9 3v18" /><path d="M15 3v18" /></svg>',
  "Yarn Processing": '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="19" cy="5" r="2" /><circle cx="5" cy="19" r="2" /><path d="M5 17A12 12 0 0 1 17 5" /></svg>',
  "Fabric Processing": '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 16h.01" /><path d="M16 16h.01" /><path d="M3 19a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V8.5a.5.5 0 0 0-.769-.422l-4.462 2.844A.5.5 0 0 1 15 10.5v-2a.5.5 0 0 0-.769-.422L9.77 10.922A.5.5 0 0 1 9 10.5V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2z" /><path d="M8 16h.01" /></svg>',
  "Fabric Finishing": '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11.017 2.814a1 1 0 0 1 1.966 0l1.051 5.558a2 2 0 0 0 1.594 1.594l5.558 1.051a1 1 0 0 1 0 1.966l-5.558 1.051a2 2 0 0 0-1.594 1.594l-1.051 5.558a1 1 0 0 1-1.966 0l-1.051-5.558a2 2 0 0 0-1.594-1.594l-5.558-1.051a1 1 0 0 1 0-1.966l5.558-1.051a2 2 0 0 0 1.594-1.594z" /><path d="M20 2v4" /><path d="M22 4h-4" /><circle cx="4" cy="20" r="2" /></svg>',
  "Fabric Quality": '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.85 8.62a4 4 0 0 1 4.78-4.77 4 4 0 0 1 6.74 0 4 4 0 0 1 4.78 4.78 4 4 0 0 1 0 6.74 4 4 0 0 1-4.77 4.78 4 4 0 0 1-6.75 0 4 4 0 0 1-4.78-4.77 4 4 0 0 1 0-6.76" /><path d="m16 9-5.5 5.5L8 12" /></svg>',
  "Marketing Department": '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 6a13 13 0 0 0 8.4-2.8A1 1 0 0 1 21 4v12a1 1 0 0 1-1.6.8A13 13 0 0 0 11 14H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2z" /><path d="M6 14a12 12 0 0 0 2.4 7.2 2 2 0 0 0 3.2-2.4A8 8 0 0 1 10 14" /><path d="M8 6v8" /></svg>',
  "__fallback": '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect width="7" height="7" x="3" y="3" rx="1" /><rect width="7" height="7" x="14" y="3" rx="1" /><rect width="7" height="7" x="14" y="14" rx="1" /><rect width="7" height="7" x="3" y="14" rx="1" /></svg>',
};

function renderDepartmentNavigation() {
  const primary = state.departments[0] || "Circular Knitting";
  $("#primarySummaryNav span").textContent = primary;
  $("#dashboardSummaryName").firstChild.textContent = primary;
  $("#summaryMetricName").textContent = `${primary} records`;
  $("#summarySourceName").textContent = primary;
  $("#summaryUpdateTitle").textContent = primary;
  const nav = $("#departmentNav");
  nav.innerHTML = "";
  state.departments.slice(1).forEach((department) => {
    const button = document.createElement("button");
    button.dataset.view = "department";
    button.dataset.department = department;
    const icon = document.createElement("i");
    icon.innerHTML = DEPARTMENT_NAV_ICONS[department] || DEPARTMENT_NAV_ICONS.__fallback;
    button.append(icon, document.createTextNode(department));
    button.addEventListener("click", () => openDepartmentView(department));
    nav.appendChild(button);
  });
}

function renderSubAdmins() {
  const list = $("#subAdminList");
  list.innerHTML = "";
  if (!state.access.subAdmins?.length) {
    const empty = document.createElement("small");
    empty.textContent = "No Sub Admin has been assigned yet.";
    list.appendChild(empty);
    return;
  }
  state.access.subAdmins.forEach((admin) => {
    const row = document.createElement("div");
    const identity = document.createElement("span");
    const name = document.createElement("b");
    const detail = document.createElement("small");
    name.textContent = admin.fullName;
    detail.textContent = `${admin.employeeId} · ${admin.designation || "No designation"} · Login ID: ${admin.employeeId}`;
    identity.append(name, detail);
    const department = document.createElement("em");
    department.textContent = admin.department;
    row.append(identity, department);
    list.appendChild(row);
  });
}

function renderAdminDashboard() {
  renderUsageAnalytics();
  const accountRoleLabels = { guest: "Guest User", standard_user: "Standard User", power_user: "Power User", master_user: "Master User", department_head: "Department Head", admin: "Admin", main_admin: "Admin", company_admin: "Company Admin", free_user: "Free User" };
  const subAdmins = state.access.subAdmins || [];
  $("#adminTotalUsers").textContent = String(1 + subAdmins.length);
  $("#adminActiveUsers").textContent = String(1 + subAdmins.filter((admin) => admin.active !== false).length);
  $("#adminDepartmentCount").textContent = String((state.departments || []).length);
  $("#adminUploadedFiles").textContent = String(state.departmentFiles.length);
  const body = $("#adminUserTable");
  if (!body) return;
  body.innerHTML = "";
  const protectedAdmin = state.access.protectedMainAdmin || {
    fullName: "Zakaria Alam Mithu", employeeId: "31001625", username: "31001625",
    designation: "CTM", department: "All Departments", passwordSet: false,
  };
  const accounts = [{
    fullName: protectedAdmin.fullName, employeeId: protectedAdmin.employeeId,
    windowsUsername: protectedAdmin.username, roleLabel: "Main Admin",
    designation: protectedAdmin.designation, department: protectedAdmin.department,
    recoveryEmail: protectedAdmin.recoveryEmail, passwordSet: protectedAdmin.passwordSet,
    active: true, main: true,
  }, ...subAdmins.map((admin) => ({
    ...admin,
    roleLabel: accountRoleLabels[admin.role] || "Standard User",
    main: false,
  }))];
  accounts.forEach((account) => {
    const row = document.createElement("tr");
    [account.fullName, account.employeeId, account.designation, account.roleLabel,
      account.department, account.passwordSet ? "Set" : "Not set"].forEach((value) => {
      const cell = document.createElement("td");
      cell.textContent = value || "";
      cell.title = value || "";
      row.appendChild(cell);
    });
    if (!account.main) {
      const roleCell = row.children[3];
      roleCell.textContent = "";
      const roleSelect = document.createElement("select");
      roleSelect.className = "inline-role-select";
      [
        ["admin", "Admin"],
        ["department_head", "Department Head"],
        ["master_user", "Master User"],
        ["power_user", "Power User"],
        ["standard_user", "Standard User"],
        ["guest", "Guest User"],
      ].forEach(([value, label]) => {
        const option = document.createElement("option");
        option.value = value;
        option.textContent = label;
        roleSelect.appendChild(option);
      });
      roleSelect.value = account.role || "standard_user";
      const roleSave = document.createElement("button");
      roleSave.type = "button";
      roleSave.className = "inline-role-save";
      roleSave.textContent = "Save";
      roleSave.disabled = true;
      roleSelect.addEventListener("change", () => {
        roleSave.disabled = roleSelect.value === (account.role || "standard_user");
      });
      roleSave.addEventListener("click", async () => {
        const previousRole = account.role || "standard_user";
        roleSelect.disabled = true;
        roleSave.disabled = true;
        roleSave.textContent = "Saving…";
        const result = await changeAccountRole(account, roleSelect.value);
        if (!result.ok) roleSelect.value = previousRole;
        roleSelect.disabled = false;
        roleSave.textContent = "Save";
        roleSave.disabled = roleSelect.value === previousRole;
      });
      const roleEditor = document.createElement("div");
      roleEditor.className = "inline-role-editor";
      roleEditor.append(roleSelect, roleSave);
      roleCell.appendChild(roleEditor);
    }
    const status = document.createElement("td");
    const statusText = account.active === false
      ? "Inactive"
      : account.requestStatus === "pending"
        ? "Active · Sub-Admin Pending"
        : "Active";
    status.innerHTML = `<span class="account-status${account.active === false ? " inactive" : account.requestStatus === "pending" ? " pending" : ""}">${statusText}</span>`;
    status.title = statusText;
    row.appendChild(status);
    [account.lastSeenAt ? formatDate(account.lastSeenAt) : "Never",
      formatUsageTime(account.totalUsageSeconds),
      String(Number(account.loginCount) || 0)].forEach((value) => {
      const cell = document.createElement("td");
      cell.textContent = value;
      cell.title = value;
      row.appendChild(cell);
    });
    const control = document.createElement("td");
    control.className = "account-controls";
    const passwordControl = document.createElement("button");
    passwordControl.className = "table-action";
    passwordControl.textContent = "Password";
    passwordControl.addEventListener("click", () => {
      $("#passwordAdminAccount").value = account.windowsUsername;
      $("#newAdminPassword").value = "";
      $("#confirmAdminPassword").value = "";
      $("#adminPasswordPanel").scrollIntoView({ behavior: "smooth", block: "start" });
      window.setTimeout(() => $("#newAdminPassword").focus(), 350);
    });
    if (account.main) {
      const protectedLabel = document.createElement("span");
      protectedLabel.textContent = account.recoveryEmail
        ? `Permanent protected account · Recovery: ${account.recoveryEmail}`
        : "Permanent protected account";
      protectedLabel.title = "Role, department, status and account identity cannot be changed by another user.";
      control.append(protectedLabel);
      if (state.access.role === "main_admin") control.append(passwordControl);
    } else {
      const edit = document.createElement("button");
      edit.className = "table-action";
      edit.textContent = "Edit All";
      edit.addEventListener("click", () => {
        $("#subAdminName").value = account.fullName || "";
        $("#subAdminEmployeeId").value = account.employeeId || "";
        if ($("#subAdminUsername")) $("#subAdminUsername").value = account.username || "";
        $("#subAdminMobile").value = account.mobile || "";
        $("#subAdminTelephone").value = account.telephone || "";
        $("#subAdminDesignation").value = account.designation || "";
        $("#subAdminCompany").value = account.company || "SFL";
        $("#subAdminRole").value = account.role || "standard_user";
        $("#subAdminDepartment").value = account.department || "";
        $("#subAdminDepartment").disabled = ["admin", "master_user"].includes(account.role || "standard_user");
        $("#subAdminPassword").value = "";
        const allowed = Array.isArray(account.filePermissions) ? account.filePermissions : ["materials", "codeRequirement", "routingUploadFormat", "zkngMaterialUpload", "lsmwBomUpload", "characteristicsUpload", "sapAssistant", "summary", "diaWiseSummary", "department"];
        $$("#subAdminFilePermissions input").forEach((input) => { input.checked = allowed.includes(input.value); });
        $("#subAdminName").scrollIntoView({ behavior: "smooth", block: "center" });
      });
      const toggle = document.createElement("button");
      toggle.className = "table-action";
      toggle.textContent = account.active === false ? "Activate" : "Deactivate";
      toggle.addEventListener("click", () => controlSubAdmin({ mode: "toggle", username: account.windowsUsername, active: account.active === false, button: toggle }));
      const remove = document.createElement("button");
      remove.className = "table-action danger";
      remove.textContent = "Remove";
      remove.addEventListener("click", () => {
        if (window.confirm(`Remove ${account.fullName}'s account?`)) {
          controlSubAdmin({ mode: "delete", username: account.windowsUsername, button: remove });
        }
      });
      control.append(edit, passwordControl, toggle, remove);
      if (account.requestStatus === "pending") {
        const approve = document.createElement("button");
        approve.className = "table-action approve";
        approve.textContent = "Approve Sub-Admin";
        approve.addEventListener("click", () => reviewSubAdminRequest(account, true, approve));
        const reject = document.createElement("button");
        reject.className = "table-action danger";
        reject.textContent = "Reject";
        reject.addEventListener("click", () => reviewSubAdminRequest(account, false, reject));
        control.prepend(approve, reject);
      }
    }
    row.appendChild(control);
    body.appendChild(row);
  });
}

function renderUsageAnalytics() {
  const body = $("#usageAnalyticsTable");
  if (!body) return;
  const records = state.usageAnalytics || [];
  $("#usageUserCount").textContent = `${records.length} USER${records.length === 1 ? "" : "S"}`;
  body.innerHTML = "";
  if (!records.length) {
    const row = document.createElement("tr");
    const cell = document.createElement("td");
    cell.colSpan = 8;
    cell.textContent = "Usage will appear after users start opening modules and files.";
    row.appendChild(cell);
    body.appendChild(row);
    return;
  }
  records.forEach((record) => {
    const modules = Object.entries(record.modules || {}).sort((a, b) => (Number(b[1].seconds) || 0) - (Number(a[1].seconds) || 0));
    const [moduleName, moduleInfo = {}] = modules[0] || ["No module recorded", {}];
    const row = document.createElement("tr");
    const modulePercent = Number(record.totalSeconds) ? ((Number(moduleInfo.seconds) || 0) / Number(record.totalSeconds)) * 100 : 0;
    const values = [record.rank, record.fullName || record.username, String(record.role || "").replaceAll("_", " "), formatUsageTime(record.totalSeconds), Number(record.percentage || 0).toFixed(1), record.totalUses || 0, `${moduleName} · ${modulePercent.toFixed(1)}% · ${formatUsageTime(moduleInfo.seconds)}${moduleInfo.lastFile ? ` · ${moduleInfo.lastFile}` : ""}`, record.lastUsedAt ? formatDate(record.lastUsedAt) : "Never"];
    values.forEach((value, index) => {
      const cell = document.createElement("td");
      if (index === 0) cell.className = "usage-rank";
      if (index === 4) {
        cell.className = "usage-percent";
        cell.innerHTML = `${value}%<span><i style="width:${Math.min(100, Number(value))}%"></i></span>`;
      } else cell.textContent = value;
      cell.title = String(value);
      row.appendChild(cell);
    });
    body.appendChild(row);
  });
}

function renderDepartmentFiles() {
  const body = $("#departmentFilesTable");
  if (!body) return;
  $("#departmentFileCount").textContent = `${state.departmentFiles.length} FILE${state.departmentFiles.length === 1 ? "" : "S"}`;
  const lastSaved = state.departmentFiles[0];
  $("#uploadLastSaved").textContent = lastSaved
    ? `Last saved upload: ${lastSaved.fileSlot || lastSaved.file} · ${formatDate(lastSaved.uploadedAt)}`
    : "Last saved upload: No file saved yet";
  body.innerHTML = "";
  const files = state.departmentFiles.length ? state.departmentFiles : [{ empty: true }];
  files.forEach((file) => {
    const row = document.createElement("tr");
    const values = file.empty ? ["No uploaded files found.", "", "", "", "", "", ""] : [file.department, file.fileSlot || "Department File", file.file, file.extension || "File", formatFileSize(file.size), file.uploadedBy, formatDate(file.uploadedAt)];
    values.forEach((value) => {
      const cell = document.createElement("td");
      cell.textContent = value || "";
      cell.title = value || "";
      row.appendChild(cell);
    });
    if (!file.empty && file.id) {
      const actionCell = document.createElement("td");
      const download = document.createElement("button");
      download.type = "button";
      download.className = "table-action";
      download.textContent = "Download";
      download.addEventListener("click", async () => {
        const result = await window.erp.downloadDepartmentFile(file.id);
        showNotice(result.message, result.ok ? "success" : "warning");
      });
      actionCell.appendChild(download);
      row.appendChild(actionCell);
    }
    body.appendChild(row);
  });
  renderUploadFileSlots();
}

function renderUploadFileSlots() {
  const select = $("#uploadFileSlot");
  if (!select) return;
  const scope = $("#uploadScope").value;
  const department = $("#uploadDepartment").value;
  $("#uploadDepartmentField").classList.toggle("hidden", scope !== "department");
  const previous = select.value;
  const isAdmin = Boolean(state.access?.permissions?.includes("system_control"));
  const fixed = scope === "material"
    ? ["LSMW BOM Upload File", "ZKNG Material Upload File", "Routing Upload File", "Fabric Material Code", "Code Requirement File"]
    : ["Department File"];
  const area = scope === "material" ? "Material Related Files" : department;
  const automatic = state.departmentFiles
    .filter((file) => file.department === area && file.fileSlot)
    .map((file) => file.fileSlot)
    .filter((name) => String(name).toLowerCase() !== "routing upload format - material code");
  const names = [...new Set([...fixed, ...automatic])];
  select.replaceChildren(...names.map((name) => {
    const option = document.createElement("option");
    option.value = name;
    option.textContent = name === "Routing Upload File" ? "ROUTING Upload File" : name;
    return option;
  }));
  const addNew = document.createElement("option");
  addNew.value = "__new__";
  addNew.textContent = "+ Add New File Name";
  select.appendChild(addNew);
  select.value = names.includes(previous) || previous === "__new__" ? previous : names[0];
  $("#uploadNewFileSlotField").classList.toggle("hidden", select.value !== "__new__");
}

function renderUploadHeaderCheck(check) {
  const panel = $("#uploadHeaderCheck");
  panel.innerHTML = "";
  if (!check) {
    panel.classList.add("hidden");
    $("#saveDepartmentFile").disabled = false;
    return;
  }
  panel.classList.remove("hidden");
  const title = document.createElement("strong");
  title.textContent = `Header Column Check · Sheet: ${check.sheetName}`;
  const status = document.createElement("div");
  status.className = `upload-header-status${check.complete ? " ok" : ""}`;
  status.textContent = check.complete
    ? `All ${check.expected.length} required columns matched automatically.`
    : `${check.matched} of ${check.expected.length} matched. Select the missing columns manually.`;
  const mappedColumns = new Set((check.mappings || []).filter((index) => Number(index) >= 0));
  const extraColumns = check.headers
    .map((header, index) => ({ header, index }))
    .filter(({ index }) => !mappedColumns.has(index));
  const extras = document.createElement("div");
  extras.className = "upload-extra-columns";
  if (extraColumns.length) {
    const extraTitle = document.createElement("strong");
    extraTitle.textContent = "Extra columns · automatically removed when saved:";
    extras.appendChild(extraTitle);
    extraColumns.forEach(({ header, index }) => {
      const chip = document.createElement("button");
      chip.type = "button";
      chip.className = "upload-extra-chip";
      chip.dataset.columnIndex = String(index);
      chip.textContent = `${index < 26 ? String.fromCharCode(65 + index) : `Column ${index + 1}`}: ${header}  ×`;
      chip.title = "Remove this source column from the mapping list";
      chip.addEventListener("click", () => {
        document.querySelectorAll(`.upload-header-map option[value="${index}"]`).forEach((option) => {
          if (option.parentElement.value === String(index)) option.parentElement.value = "-1";
          option.remove();
        });
        chip.remove();
        updateUploadMappingStatus();
      });
      extras.appendChild(chip);
    });
  } else {
    extras.classList.add("clean");
    extras.textContent = "No extra columns found. The uploaded headers match the approved Material Code format.";
  }
  const grid = document.createElement("div");
  grid.className = "upload-header-grid";
  check.expected.forEach((expected, expectedIndex) => {
    const label = document.createElement("label");
    label.textContent = expected;
    const sample = document.createElement("div");
    sample.className = "upload-column-sample";
    const showSample = (columnIndex) => {
      if (Number(columnIndex) < 0) {
        sample.textContent = "Data: Select a source column to preview";
        sample.title = "";
        sample.classList.add("empty");
        return;
      }
      const columnData = check.columnSamples?.[Number(columnIndex)] || { filledRows: 0, samples: [] };
      const values = Array.isArray(columnData) ? columnData.map((value, index) => ({ row: index + 2, value })) : (columnData.samples || []);
      const filledRows = Array.isArray(columnData) ? values.length : Number(columnData.filledRows || 0);
      sample.textContent = values.length
        ? `${filledRows.toLocaleString()} filled rows · ${values.map((item) => `Row ${item.row}: ${item.value}`).join("  ·  ")}`
        : "0 filled rows · No value found in this column";
      sample.title = values.map((item) => `Row ${item.row}: ${item.value}`).join(" | ");
      sample.classList.toggle("empty", !values.length);
    };
    const select = document.createElement("select");
    select.className = "upload-header-map";
    select.dataset.expectedIndex = String(expectedIndex);
    const placeholder = document.createElement("option");
    placeholder.value = "-1";
    placeholder.textContent = "Select source column...";
    select.appendChild(placeholder);
    check.headers.forEach((header, columnIndex) => {
      const option = document.createElement("option");
      option.value = String(columnIndex);
      option.textContent = `${columnIndex < 26 ? String.fromCharCode(65 + columnIndex) : `Column ${columnIndex + 1}`}: ${header}`;
      select.appendChild(option);
    });
    select.value = String(check.mappings[expectedIndex] ?? -1);
    select.classList.toggle("missing", Number(select.value) < 0);
    showSample(select.value);
    select.addEventListener("change", () => {
      showSample(select.value);
      updateUploadMappingStatus();
    });
    grid.append(label, sample, select);
  });
  panel.append(title, status, extras, grid);
  updateUploadMappingStatus();
}

function uploadHeaderMappings() {
  return [...document.querySelectorAll(".upload-header-map")]
    .sort((a, b) => Number(a.dataset.expectedIndex) - Number(b.dataset.expectedIndex))
    .map((select) => Number(select.value));
}

function updateUploadMappingStatus() {
  const selects = [...document.querySelectorAll(".upload-header-map")];
  selects.forEach((select) => select.classList.toggle("missing", Number(select.value) < 0));
  const values = selects.map((select) => Number(select.value));
  const complete = !selects.length || (values.every((value) => value >= 0) && new Set(values).size === values.length);
  $("#saveDepartmentFile").disabled = !state.pendingDepartmentUpload || !complete;
  const status = $("#uploadHeaderCheck")?.querySelector(".upload-header-status");
  if (status && complete) {
    status.classList.add("ok");
    status.textContent = `All ${selects.length} required columns are mapped. Ready to Save.`;
  } else if (status && values.every((value) => value >= 0)) {
    status.classList.remove("ok");
    status.textContent = "A source column cannot be assigned more than once. Please correct the mapping.";
  }
}

async function controlSubAdmin(action) {
  const button = action.button;
  const request = { ...action };
  delete request.button;
  if (button) {
    button.disabled = true;
    button.dataset.originalText = button.textContent;
    button.textContent = action.mode === "delete" ? "Deleting..." : "Processing...";
  }
  try {
    const result = await window.erp.manageSubAdmin(request);
    showNotice(result.message, result.ok ? "success" : "warning");
    if (!result.ok) return;
    state.access.subAdmins = result.subAdmins;
    renderSubAdmins();
    renderDepartmentFiles();
    renderPasswordAccounts();
    renderAdminDashboard();
  } catch (error) {
    showNotice(`Account action failed: ${error.message}`, "warning");
  } finally {
    if (button) {
      button.disabled = false;
      button.textContent = button.dataset.originalText || "Process";
    }
  }
}

async function reviewSubAdminRequest(account, approved, actionButton = null) {
  if (actionButton) {
    actionButton.disabled = true;
    actionButton.textContent = approved ? "Approving..." : "Rejecting...";
  }
  try {
    const result = await window.erp.reviewSubAdminRequest({ username: account.employeeId, approved });
    showNotice(result.message, result.ok ? "success" : "warning");
    if (!result.ok) return;
    state.access.subAdmins = result.subAdmins;
    renderAccess();
  } catch (error) {
    showNotice(`Request action failed: ${error.message}`, "warning");
  } finally {
    if (actionButton) actionButton.disabled = false;
  }
}

async function changeAccountRole(account, role) {
  try {
    const result = await window.erp.changeAccountRole({
      username: account.employeeId,
      role,
    });
    showNotice(result.message, result.ok ? "success" : "warning");
    if (!result.ok) return result;
    state.access.subAdmins = result.subAdmins;
    renderAccess();
    return result;
  } catch (error) {
    showNotice(`Role change failed: ${error.message}`, "warning");
    return { ok: false, message: error.message };
  }
}

function renderPasswordAccounts() {
  const select = $("#passwordAdminAccount");
  select.innerHTML = "";
  const mainOption = document.createElement("option");
  mainOption.value = state.access.username;
  mainOption.textContent = `Admin - ${state.access.fullName}`;
  select.appendChild(mainOption);
  (state.access.subAdmins || []).forEach((admin) => {
    const option = document.createElement("option");
    option.value = admin.windowsUsername;
    const roleLabel = ({ guest: "Guest User", standard_user: "Standard User", power_user: "Power User", master_user: "Master User", department_head: "Department Head", admin: "Admin", company_admin: "Company Admin", free_user: "Free User" })[admin.role] || "Standard User";
    option.textContent = `${roleLabel} — ${admin.fullName} (${admin.department})`;
    select.appendChild(option);
  });
}

function renderProfileImage() {
  const hasImage = Boolean(state.profileImageDataUrl);
  $("#profileImage").classList.toggle("hidden", !hasImage);
  $("#profileInitials").classList.toggle("hidden", hasImage);
  if (hasImage) $("#profileImage").src = state.profileImageDataUrl;
}

function ensureMasterFileControls() {
  // The former top-level Admin Upload buttons are superseded by the secured
  // two-button Master File Control shown at the bottom of each section.
  $$(".admin-upload-btn").forEach((button) => button.remove());
  const sections = {
    materials: "Fabric Material Code",
    codeRequirement: "Code Requirement File",
    routingUploadFormat: "ROUTING Upload File",
    zkngMaterialUpload: "ZKNG Material Upload File",
    lsmwBomUpload: "LSMW BOM Upload File",
    summary: "Circular Knitting Summary",
    diaWiseSummary: "Dia Wise Summary",
  };
  Object.entries(sections).forEach(([sectionId, label]) => {
    const section = document.getElementById(sectionId);
    if (!section || section.querySelector(`.master-file-control[data-master-section="${sectionId}"]`)) return;
    const control = document.createElement("div");
    control.className = "master-file-control hidden";
    control.dataset.masterSection = sectionId;
    control.innerHTML = `
      <div class="master-file-control-actions">
        <button type="button" class="secondary master-file-action" data-master-action="clear" data-master-section="${sectionId}">Clear</button>
        <button type="button" class="primary master-file-action" data-master-action="upload" data-master-section="${sectionId}">Upload</button>
      </div>`;
    section.appendChild(control);
  });
}


// ---- Administration panels in web main UI (1.0.64, parity Batch D) --
// Module Access / Restricted Module Access (grants) / Account
// Validity / Temporary Password, wired to the same /api/admin/*
// endpoints as the Admin Panel page. Main Admin only (server
// enforces). Audit tables show the recorded activity entries for
// these actions (user_activity) — the panel API has no separate
// audit store, so nothing is invented.
const GRANT_MODULES = [
  { id: "materials", label: "Fabric Material Code" },
  { id: "diaWiseSummary", label: "Dia Wise Summary" },
  // Knitting Team Salary grants were removed in 1.0.66: salary is visible
  // to the Main Admin only (desktop), never online — no toggle here.
];
let adminPanelData = null;
let adminPanelLoading = false;
async function loadAdminPanels(force = false) {
  if (state.access.role !== "main_admin") return;
  if (adminPanelLoading || (adminPanelData && !force)) { renderAdminPanels(); return; }
  if (typeof window.erp?.getAdminPanelData !== "function") return;
  adminPanelLoading = true;
  try {
    const data = await window.erp.getAdminPanelData();
    if (data?.ok) adminPanelData = data;
  } catch (e) { /* panels stay with honest empty state */ }
  adminPanelLoading = false;
  renderAdminPanels();
}
function adminPanelUsers() {
  return (adminPanelData?.users || []).filter((u) => u.active !== false);
}
function fillUserSelect(select, users) {
  if (!select) return;
  const previous = select.value;
  select.innerHTML = "";
  users.forEach((u) => {
    const option = document.createElement("option");
    option.value = u.employeeId;
    option.textContent = `${u.fullName} (${u.employeeId}) — ${u.department || ""}`;
    select.appendChild(option);
  });
  if (previous && users.some((u) => u.employeeId === previous)) select.value = previous;
}
function renderAdminPanels() {
  if (!adminPanelData) return;
  const users = adminPanelUsers();
  // Module Access
  const scopeType = $("#moduleAccessScopeType");
  const deptSelect = $("#moduleAccessDepartment");
  const userSelect = $("#moduleAccessUser");
  if (deptSelect && !deptSelect.options.length) {
    (state.departments || []).forEach((d) => {
      const option = document.createElement("option");
      option.value = d; option.textContent = d;
      deptSelect.appendChild(option);
    });
  }
  fillUserSelect(userSelect, users);
  const scope = scopeType?.value || "department";
  $("#moduleAccessUserField")?.classList.toggle("hidden", scope !== "user");
  deptSelect?.closest("label")?.classList.toggle("hidden", scope === "user");
  const denies = scope === "user"
    ? (adminPanelData.moduleAccess.userDenies?.[String(userSelect?.value || "").toLowerCase()] || [])
    : (adminPanelData.moduleAccess.departmentDenies?.[String(deptSelect?.value || "").toLowerCase()] || []);
  const list = $("#moduleAccessList");
  if (list) {
    list.innerHTML = "";
    MODULE_ACCESS_MODULES.forEach((mod) => {
      const row = document.createElement("label");
      row.className = "module-access-row";
      const checkbox = document.createElement("input");
      checkbox.type = "checkbox";
      checkbox.checked = !denies.includes(mod.id);
      checkbox.dataset.moduleId = mod.id;
      checkbox.addEventListener("change", () => saveModuleAccessRule(mod, checkbox.checked));
      const text = document.createElement("span");
      text.textContent = `${mod.label} — ${checkbox.checked ? "Enabled" : "Disabled"}`;
      row.append(checkbox, text);
      list.appendChild(row);
    });
  }
  // Grants
  fillUserSelect($("#moduleGrantsUser"), users);
  const grantsUser = String($("#moduleGrantsUser")?.value || "").toLowerCase();
  const grantsList = $("#moduleGrantsList");
  if (grantsList) {
    grantsList.innerHTML = "";
    GRANT_MODULES.forEach((mod) => {
      const granted = (adminPanelData.grants?.[mod.id] || []).includes(grantsUser);
      const row = document.createElement("label");
      row.className = "module-access-row";
      const checkbox = document.createElement("input");
      checkbox.type = "checkbox";
      checkbox.checked = granted;
      checkbox.addEventListener("change", () => saveModuleGrant(mod, checkbox.checked));
      const text = document.createElement("span");
      text.textContent = `${mod.label} — ${granted ? "Granted" : "Not granted"}`;
      row.append(checkbox, text);
      grantsList.appendChild(row);
    });
  }
  // Validity
  const validityBody = $("#validityUserTable");
  if (validityBody) {
    validityBody.innerHTML = "";
    const now = Date.now();
    adminPanelData.users.forEach((u) => {
      const row = document.createElement("tr");
      const until = Date.parse(u.validUntil || "");
      const status = u.active === false ? "Inactive"
        : (!Number.isFinite(until) || until <= now) ? "Expired" : "Valid";
      [u.fullName, u.role, u.department, formatDate(u.createdAt),
        u.validUntil ? formatDate(u.validUntil) : "—", status].forEach((value) => {
        const cell = document.createElement("td");
        cell.textContent = value || "";
        row.appendChild(cell);
      });
      validityBody.appendChild(row);
    });
  }
  fillUserSelect($("#validityUserSelect"), users);
  const requests = (adminPanelData.recoveryRequests || []).filter((r) => r.status === "pending");
  const requestsEl = $("#validityRequests");
  if (requestsEl) {
    requestsEl.innerHTML = "";
    if (!requests.length) {
      requestsEl.innerHTML = '<p class="module-access-note">No pending recovery requests.</p>';
    }
    requests.forEach((r) => {
      const row = document.createElement("div");
      row.className = "module-access-row";
      const text = document.createElement("span");
      text.textContent = `${r.employeeId} — requested ${formatDate(r.requestedAt)}${r.note ? " · " + r.note : ""}`;
      const approve = document.createElement("button");
      approve.type = "button"; approve.className = "secondary"; approve.textContent = "Approve (3 months)";
      approve.addEventListener("click", () => respondRecoveryPanel(r.id, true));
      const reject = document.createElement("button");
      reject.type = "button"; reject.className = "secondary"; reject.textContent = "Reject";
      reject.addEventListener("click", () => respondRecoveryPanel(r.id, false));
      row.append(text, approve, reject);
      requestsEl.appendChild(row);
    });
  }
  // Temp password
  fillUserSelect($("#tempPasswordUser"), users);
}
async function saveModuleAccessRule(mod, enabled) {
  const scope = $("#moduleAccessScopeType")?.value || "department";
  const key = scope === "user"
    ? String($("#moduleAccessUser")?.value || "").toLowerCase()
    : String($("#moduleAccessDepartment")?.value || "").toLowerCase();
  if (!key) { showNotice("Choose a department or a user first.", "warning"); return; }
  const userDenies = JSON.parse(JSON.stringify(adminPanelData.moduleAccess.userDenies || {}));
  const departmentDenies = JSON.parse(JSON.stringify(adminPanelData.moduleAccess.departmentDenies || {}));
  const map = scope === "user" ? userDenies : departmentDenies;
  const current = new Set(map[key] || []);
  if (enabled) current.delete(mod.id); else current.add(mod.id);
  if (current.size) map[key] = [...current]; else delete map[key];
  const result = await window.erp.adminPanelApi("module-access", "POST", { userDenies, departmentDenies });
  showNotice(result.ok
    ? `${mod.label} ${enabled ? "enabled" : "disabled"} for ${key}. Changes apply immediately.`
    : (result.message || "Module access could not be saved."), result.ok ? "success" : "warning");
  if (result.ok) {
    adminPanelData.moduleAccess.userDenies = userDenies;
    adminPanelData.moduleAccess.departmentDenies = departmentDenies;
  }
  renderAdminPanels();
}
async function saveModuleGrant(mod, granted) {
  const employeeId = String($("#moduleGrantsUser")?.value || "").toLowerCase();
  if (!employeeId) { showNotice("Choose a user first.", "warning"); return; }
  const grants = JSON.parse(JSON.stringify(adminPanelData.grants || {}));
  const current = new Set(grants[mod.id] || []);
  if (granted) current.add(employeeId); else current.delete(employeeId);
  if (current.size) grants[mod.id] = [...current]; else delete grants[mod.id];
  const result = await window.erp.adminPanelApi("module-grants", "POST", { grants });
  showNotice(result.ok
    ? `${mod.label} ${granted ? "granted to" : "revoked from"} ${employeeId}. Changes apply immediately.`
    : (result.message || "Grant could not be saved."), result.ok ? "success" : "warning");
  if (result.ok) adminPanelData.grants = grants;
  renderAdminPanels();
}
async function respondRecoveryPanel(requestId, approved) {
  const result = await window.erp.adminPanelApi("recovery-requests/respond", "POST", {
    requestId, approved, months: 3,
  });
  showNotice(result.ok
    ? (approved ? "Recovery approved — account renewed." : "Recovery request rejected.")
    : (result.message || "Recovery request could not be answered."), result.ok ? "success" : "warning");
  if (result.ok) loadAdminPanels(true);
}

function renderAccess() {
  const isMainAdmin = state.access.role === "main_admin";
  const isFullAdmin = isMainAdmin || state.access.role === "admin";
  const isAuthorizedUploadRole = ["power_user", "master_user", "department_head", "admin", "main_admin"].includes(state.access.role) || (state.access.permissions || []).includes("upload");
  const canUpload = isAuthorizedUploadRole;
  const allowedFiles = Array.isArray(state.access.filePermissions) ? state.access.filePermissions : ["materials", "codeRequirement", "routingUploadFormat", "zkngMaterialUpload", "lsmwBomUpload", "characteristicsUpload", "sapAssistant", "summary", "diaWiseSummary", "manpower", "machineProfile", "productionCalculation", "ydStripeCalculator", "fleeceCalculation", "department"];

  $$(".admin-upload-btn, [data-admin-upload]").forEach((button) => {
    button.classList.toggle("hidden", !isAuthorizedUploadRole);
  });
  $$(".master-file-control").forEach((control) => {
    control.classList.toggle("hidden", !isFullAdmin);
  });
  if ($("#zkngAdminMaster")) {
    $("#zkngAdminMaster").classList.toggle("hidden", !isFullAdmin);
  }
  $$('nav button[data-view], .submodule-nav').forEach((button) => {
    button.classList.remove("hidden");
  });
  $("#materialModuleToggle")?.classList.remove("hidden");
  setNavGroupExpanded("materialModuleToggle", "materialSubmodules", true);
  $("#zkngMaterialUploadNav")?.classList.remove("hidden");
  $("#lsmwBomUploadNav")?.classList.remove("hidden");
  $("#primarySummaryNav")?.classList.remove("hidden");
  setNavGroupExpanded("primarySummaryNav", "summarySubmodules", true);
  const roleLabels = {
    guest: "Guest User",
    user: "Standard User",
    standard_user: "Standard User",
    sub_admin: "Power User",
    power_user: "Power User",
    master_user: "Master User",
    department_head: "Department Head",
    admin: "Admin",
    main_admin: "Admin",
    company_admin: "Company Admin",
    free_user: "Free User",
  };
  if ($("#profileName")) $("#profileName").textContent = state.access.fullName || state.access.username || "ZBOM User";
  if ($("#profileFullName")) $("#profileFullName").textContent = state.access.fullName || state.access.username || "ZBOM User";
  if ($("#profileInitials")) $("#profileInitials").textContent = initials(state.access.fullName || state.access.username);
  if ($("#overviewUserName")) $("#overviewUserName").textContent = state.access.fullName || state.access.username || "User";
  const roleLabel = roleLabels[state.access.role] || "Standard User";
  const departmentLabel = state.access.departments?.length === state.departments?.length
    ? "All Departments"
    : state.access.departments?.[0] || "Not signed in";
  if ($("#profileRole")) $("#profileRole").textContent = `${roleLabel} · ${departmentLabel}`;
  if ($("#overviewUserRole")) $("#overviewUserRole").textContent = roleLabel;
  const employeeId = state.access.employeeId || "";
  const employeeIdEl = $("#profileEmployeeId");
  if (employeeIdEl) {
    employeeIdEl.textContent = employeeId
      ? (isFreeUser() ? employeeId : `Employee ID: ${employeeId}`) : "";
    employeeIdEl.classList.toggle("hidden", !employeeId);
  }
  // Admin Panel link: Main Admin only (hidden for guests and regular
  // signed-in users — the panel API rejects their tokens anyway).
  const adminPanelNav = $("#adminPanelNav");
  if (adminPanelNav) adminPanelNav.style.display = isMainAdmin ? "" : "none";
  renderValidityStatus();
  const logoutBtn = $("#logoutUser");
  if (logoutBtn) {
    logoutBtn.textContent = state.authenticated ? "Logout" : "Sign In / Create Account";
    logoutBtn.classList.toggle("signin-btn", !state.authenticated);
  }
  $("#administrationNav")?.classList.toggle("hidden", !(canUpload || isFullAdmin));
  if (!(canUpload || isFullAdmin)) {
    setNavGroupExpanded("administrationNav", "administrationSubmodules", false);
  }
  $$(".main-admin-only").forEach((element) => element.classList.toggle("hidden", !isFullAdmin));
  $$('[data-admin-section]:not([data-admin-section="departmentUploadPanel"])').forEach((element) =>
    element.classList.toggle("hidden", !isFullAdmin));
  if ($("#adminRoleChip")) $("#adminRoleChip").textContent = roleLabel.toUpperCase();
  fillDepartmentSelect($("#uploadDepartment"), state.access.departments || []);
  fillDepartmentSelect($("#subAdminDepartment"), departmentOptions());
  fillDepartmentSelect($("#existingDepartment"), state.departments || []);
  fillRegisterDepartmentSelect();
  renderDepartmentNavigation();
  const materialGroupAllowed = ["materials", "codeRequirement", "routingUploadFormat", "zkngMaterialUpload", "lsmwBomUpload", "characteristicsUpload", "sapAssistant"].some((id) => allowedFiles.includes(id));
  $("#materialModuleToggle")?.classList.toggle("hidden", !materialGroupAllowed);
  $("#zkngMaterialUploadNav")?.classList.remove("hidden");
  $("#lsmwBomUploadNav")?.classList.remove("hidden");
  $("#characteristicsUploadNav")?.classList.remove("hidden");
  $("#sapAssistantNav")?.classList.remove("hidden");
  $("#primarySummaryNav")?.classList.toggle("hidden", !["summary", "diaWiseSummary", "manpower", "machineProfile", "productionCalculation", "ydStripeCalculator", "fleeceCalculation"].some((id) => allowedFiles.includes(id)));
  $$('[data-view="department"]').forEach((button) => button.classList.toggle("hidden", !allowedFiles.includes("department")));
  // Module Access Control: hide nav entries for denied modules, and a
  // whole section group when every module inside it is denied.
  // Grant-restricted modules are never hidden and never show a Locked
  // badge: clicking one without a grant shows Access Denied instead.
  const moduleAccess = state.moduleAccess || {};
  const lockedModules = new Set(state.lockedModules || []);
  $$("nav button[data-view], .submodule-nav[data-view]").forEach((button) => {
    const view = button.dataset.view;
    button.classList.remove("nav-locked");
    button.querySelector(".nav-lock")?.remove();
    if (moduleAccess[view] === false) {
      // Denied/ungranted: visible with a lock badge (1.0.89) so the
      // user can click and Request Access; never hidden for a
      // signed-in user, never locked for a user who has access.
      button.classList.remove("hidden");
    }
  });
  if (moduleAccess.lsmwBomUpload === false) {
    $("#bomCheckNav")?.classList.remove("hidden");
  }
  const materialViews = ["materials", "codeRequirement", "zkngMaterialUpload", "lsmwBomUpload", "routingUploadFormat", "characteristicsUpload", "sapAssistant"];
  const summaryViews = ["summary", "diaWiseSummary", "manpower", "machineProfile", "productionCalculation", "ydStripeCalculator", "fleeceCalculation"];
  if (!state.authenticated && materialViews.every((id) => moduleAccess[id] === false) && !materialViews.some((id) => lockedModules.has(id))) {
    $("#materialModuleToggle")?.classList.add("hidden");
    setNavGroupExpanded("materialModuleToggle", "materialSubmodules", false);
  }
  if (!state.authenticated && summaryViews.every((id) => moduleAccess[id] === false) && !summaryViews.some((id) => lockedModules.has(id))) {
    $("#primarySummaryNav")?.classList.add("hidden");
    setNavGroupExpanded("primarySummaryNav", "summarySubmodules", false);
  }
  // Messages is for signed-in users only — guests have no account to
  // message from, so the entry (and the sound row) stays hidden until
  // sign-in. This runs after the module-access nav loop above, which
  // would otherwise un-hide it (Messages is not a module-access module).
  $("#userMessagesNav")?.classList.toggle("hidden", !state.authenticated);
  $("#headerProfileSoundBtn")?.classList.toggle("hidden", !state.authenticated);
  $("#changeProfilePhotoButton")?.classList.toggle("hidden", !state.authenticated);
  if (isMainAdmin) loadUserActivityPanel();
  renderUserMessageSoundButtons();
  renderSubAdmins();
  renderDepartmentFiles();
  if (isFullAdmin) renderPasswordAccounts();
  if (isFullAdmin) renderAdminDashboard();
  if (isMainAdmin) loadAdminPanels();
  renderProfileImage();
  renderOverviewStatus();
  // Guest lockdown last, so no earlier un-hide can reopen a private
  // module for a guest (1.0.65). If the current view is private and
  // the session resolved as guest, move to a public calculator.
  applyGuestNavLockdown();
  applyFreeNavLockdown();
  if (state.authenticated && !isFreeUser()) applyNavAccessLocks();
  applyTrialLock();
  if (isFreeUser() && !FREE_USER_VIEWS.has(state.view)) {
    changeView("productionCalculation");
  }
  if (!state.authenticated && !hasStoredSessionToken()
    && !PUBLIC_GUEST_VIEWS.has(state.view)) {
    changeView("productionCalculation");
  }
}

async function refreshSnapshot() {
  try {
    const latest = await window.erp.getState();
    if (!latest) return;
    state.snapshot = latest.snapshot || state.snapshot;
    state.access = latest.access || state.access;
    state.authenticated = latest.authenticated;
    state.moduleAccess = latest.moduleAccess || {};
    state.modulePermissions = latest.modulePermissions || state.modulePermissions;
    applyPermissionUi();
    state.lockedModules = latest.lockedModules || [];
    state.validity = latest.validity || null;
    renderAccess();
    renderState();
    if (state.view === "diaWiseSummary") renderDiaWiseSummary();
  } catch (error) {
    console.warn("Snapshot refresh error:", error);
  }
}

// ---------------------------------------------------------------------------
// User Activity Summary & Monitoring (Admin only)
// ---------------------------------------------------------------------------
// Data comes only from the recorded online activity log (Supabase
// user_activity via /api/activity/user-activity) and the profiles —
// nothing is invented. A user with no recorded
// activity shows "No Historical Data Available".
let userActivityPanelLoaded = false;
const USER_ACTIVITY_ACTION_LABELS = {
  login: "Login", logout: "Logout", module_open: "Module Open", file_access: "File Access",
  upload: "Upload", download: "Download", import: "Import", export: "Export",
  create: "Create", edit: "Edit", delete: "Delete", permission_change: "Permission Change",
};
async function loadUserActivityPanel(force = false) {
  if (!force && userActivityPanelLoaded) return;
  if (!window.erp || typeof window.erp.getUserActivity !== "function") return;
  try {
    const result = await window.erp.getUserActivity(state.userActivitySelected || "");
    if (!result.ok) return;
    state.userActivity = result;
    userActivityPanelLoaded = true;
    renderUserActivityPanel();
  } catch {}
}
function userActivitySelectedUser() {
  const users = state.userActivity?.users || [];
  return users.find((u) => u.employeeId === state.userActivitySelected)
    || users.find((u) => u.username === state.userActivitySelected)
    || users[0] || null;
}
function userActivityFormatDate(value) {
  if (!value) return "—";
  const d = new Date(value);
  return isNaN(d) ? "—" : d.toLocaleString();
}
function renderUserActivityPanel() {
  const data = state.userActivity;
  if (!data) return;
  const users = data.users || [];
  const overview = data.overview || {};
  const overviewEl = $("#userActivityOverview");
  if (overviewEl) {
    const mostUsed = (overview.mostUsedModules || []).map((m) => `${m.moduleLabel || m.module} (${m.count})`).join(" · ") || "No module usage recorded yet";
    overviewEl.innerHTML = "";
    [
      ["Total Users", String(overview.totalUsers || 0)],
      ["Active Users", String(overview.activeUsers || 0)],
      ["Inactive Users", String(overview.inactiveUsers || 0)],
      ["Most Used Modules", mostUsed],
    ].forEach(([label, value]) => {
      const box = document.createElement("div");
      box.className = "user-activity-overview-box";
      const b = document.createElement("b");
      b.textContent = value;
      const span = document.createElement("span");
      span.textContent = label;
      box.appendChild(b);
      box.appendChild(span);
      overviewEl.appendChild(box);
    });
  }
  const select = $("#userActivityUser");
  if (select) {
    const previous = state.userActivitySelected;
    select.innerHTML = "";
    users.forEach((user) => {
      const option = document.createElement("option");
      option.value = user.employeeId;
      option.textContent = `${user.fullName || user.username} — ${user.employeeId}`;
      select.appendChild(option);
    });
    if (previous && users.some((u) => u.employeeId === previous)) select.value = previous;
    else if (users.length) { select.value = users[0].employeeId; state.userActivitySelected = users[0].employeeId; }
  }
  renderUserActivityDetails();
}
function renderUserActivityDetails() {
  const user = userActivitySelectedUser();
  if (!user) return;
  const profile = $("#userActivityProfile");
  if (profile) {
    const rows = [
      ["Full Name", user.fullName || "—"],
      ["Employee ID", user.employeeId || "—"],
      ["Username", user.username || "—"],
      ["Department", user.department || "—"],
      ["Designation", user.designation || "—"],
      ["Assigned Role", ({ guest: "Guest User", standard_user: "Standard User", power_user: "Power User", master_user: "Master User", department_head: "Department Head", admin: "Admin", main_admin: "Main Admin", company_admin: "Company Admin", free_user: "Free User" })[user.role] || "Standard User"],
      ["Account Status", user.active ? "Active" : "Inactive"],
      ["Account Created", user.createdAt ? userActivityFormatDate(user.createdAt) : "Not recorded"],
      ["Last Login", user.lastLoginAt ? userActivityFormatDate(user.lastLoginAt) : "Never"],
      ["Last Logout", user.lastLogoutAt ? userActivityFormatDate(user.lastLogoutAt) : "Never"],
    ];
    profile.innerHTML = "";
    rows.forEach(([label, value]) => {
      const row = document.createElement("div");
      row.className = "user-activity-kv";
      const k = document.createElement("span");
      k.textContent = label;
      const v = document.createElement("b");
      v.textContent = value;
      row.appendChild(k);
      row.appendChild(v);
      profile.appendChild(row);
    });
  }
  const perm = $("#userActivityPermissions");
  if (perm) {
    perm.innerHTML = "";
    const modules = MODULE_ACCESS_MODULES || [];
    const allowed = modules.filter((m) => user.moduleAccess?.[m.id] !== false);
    const disabled = modules.filter((m) => user.moduleAccess?.[m.id] === false);
    const section = (title, items, emptyText, cls) => {
      const h = document.createElement("h5");
      h.textContent = title;
      perm.appendChild(h);
      const wrap = document.createElement("div");
      wrap.className = "user-activity-chips";
      if (!items.length) {
        const span = document.createElement("span");
        span.className = "user-activity-chip muted";
        span.textContent = emptyText;
        wrap.appendChild(span);
      } else {
        items.forEach((item) => {
          const span = document.createElement("span");
          span.className = `user-activity-chip ${cls || ""}`;
          span.textContent = item;
          wrap.appendChild(span);
        });
      }
      perm.appendChild(wrap);
    };
    section("Modules this user can access", allowed.map((m) => m.label), "None", "ok");
    section("Modules disabled for this user", disabled.map((m) => m.label), "None disabled", "bad");
    section("File access (account file permissions)", (user.filePermissions || []).length ? user.filePermissions : [], "No file permissions assigned", "");
    section("Departments whose data this user can access", user.departments || [], "None", "");
    const flags = user.permissions || {};
    const flagRows = [
      ["View", flags.view], ["Create", flags.create], ["Edit", flags.edit], ["Delete", flags.delete],
      ["Upload", flags.upload], ["Import / Export", flags.importExport], ["Approve / Reject", flags.approve],
    ];
    const h = document.createElement("h5");
    h.textContent = "Permissions";
    perm.appendChild(h);
    const flagWrap = document.createElement("div");
    flagWrap.className = "user-activity-chips";
    flagRows.forEach(([label, yes]) => {
      const span = document.createElement("span");
      span.className = `user-activity-chip ${yes ? "ok" : "bad"}`;
      span.textContent = `${label}: ${yes ? "Yes" : "No"}`;
      flagWrap.appendChild(span);
    });
    perm.appendChild(flagWrap);
  }
  const summary = $("#userActivitySummary");
  if (summary) {
    const s = user.activitySummary || {};
    summary.innerHTML = "";
    const cards = [
      ["Last Used Module", s.lastModuleLabel || "No Historical Data Available"],
      ["Last Used File", s.lastFile || "No Historical Data Available"],
      ["Last Access", s.lastAccessAt ? userActivityFormatDate(s.lastAccessAt) : "No Historical Data Available"],
      ["Total File Access", String(s.totalFileAccess || 0)],
      ["Total Upload", String(s.totalUpload || 0)],
      ["Total Download", String(s.totalDownload || 0)],
      ["Total Import / Export", String(s.totalImportExport || 0)],
      ["Last Data Update", s.lastDataUpdateAt ? userActivityFormatDate(s.lastDataUpdateAt) : "No Historical Data Available"],
      ["Total Activities", String(s.totalActivities || 0)],
    ];
    cards.forEach(([label, value]) => {
      const box = document.createElement("div");
      box.className = "user-activity-card-box";
      const b = document.createElement("b");
      b.textContent = value;
      const span = document.createElement("span");
      span.textContent = label;
      box.appendChild(b);
      box.appendChild(span);
      summary.appendChild(box);
    });
  }
  renderUserActivityTable();
}
function userActivityFilteredEvents() {
  const user = userActivitySelectedUser();
  if (!user) return [];
  const all = state.userActivity?.activity || [];
  const matchIds = user.matchIds || [user.employeeId, user.username];
  const events = all.filter((e) => matchIds.includes(e.by));
  const search = ($("#userActivitySearch")?.value || "").trim().toLowerCase();
  const from = $("#userActivityFrom")?.value || "";
  const to = $("#userActivityTo")?.value || "";
  const moduleFilter = $("#userActivityModuleFilter")?.value || "";
  const fileFilter = ($("#userActivityFileFilter")?.value || "").trim().toLowerCase();
  return events.filter((e) => {
    if (search) {
      const hay = `${e.action} ${e.moduleLabel || e.module || ""} ${e.file || ""} ${e.detail || ""}`.toLowerCase();
      if (!hay.includes(search)) return false;
    }
    if (from && String(e.at || "").slice(0, 10) < from) return false;
    if (to && String(e.at || "").slice(0, 10) > to) return false;
    if (moduleFilter && (e.module || e.moduleLabel) !== moduleFilter) return false;
    if (fileFilter && !(e.file || "").toLowerCase().includes(fileFilter)) return false;
    return true;
  });
}
function renderUserActivityTable() {
  const body = $("#userActivityTable");
  if (!body) return;
  const user = userActivitySelectedUser();
  const events = userActivityFilteredEvents();
  const count = $("#userActivityCount");
  if (count) count.textContent = `${events.length} ACTIVIT${events.length === 1 ? "Y" : "IES"}`;
  const moduleFilter = $("#userActivityModuleFilter");
  if (moduleFilter) {
    const current = moduleFilter.value;
    const modules = [...new Set((state.userActivity?.activity || []).filter((e) => (user?.matchIds || []).includes(e.by)).map((e) => e.module || e.moduleLabel).filter(Boolean))];
    moduleFilter.innerHTML = "";
    const allOpt = document.createElement("option");
    allOpt.value = "";
    allOpt.textContent = "All modules";
    moduleFilter.appendChild(allOpt);
    modules.forEach((m) => {
      const opt = document.createElement("option");
      opt.value = m;
      opt.textContent = m;
      moduleFilter.appendChild(opt);
    });
    if (current && modules.includes(current)) moduleFilter.value = current;
  }
  body.innerHTML = "";
  if (!events.length) {
    const row = document.createElement("tr");
    const cell = document.createElement("td");
    cell.colSpan = 6;
    cell.textContent = user?.hasActivity
      ? "No activities match the current filters."
      : "No Historical Data Available — no activity has been recorded for this user yet. Future activity will appear here automatically.";
    row.appendChild(cell);
    body.appendChild(row);
    return;
  }
  events.forEach((e) => {
    const row = document.createElement("tr");
    const d = new Date(e.at);
    const dateStr = isNaN(d) ? (e.at || "—") : d.toLocaleString();
    const values = [
      dateStr,
      USER_ACTIVITY_ACTION_LABELS[e.action] || e.action || "—",
      e.moduleLabel || e.module || "—",
      e.file || "—",
      e.detail || "—",
      e.status === "failed" ? "Failed" : "Success",
    ];
    values.forEach((value) => {
      const cell = document.createElement("td");
      cell.textContent = value;
      cell.title = String(value);
      row.appendChild(cell);
    });
    body.appendChild(row);
  });
}
function exportUserActivityCsv() {
  const user = userActivitySelectedUser();
  if (!user) return;
  const events = userActivityFilteredEvents();
  const esc = (v) => `"${String(v ?? "").replaceAll('"', '""')}"`;
  const lines = [["Date & Time", "Action", "Module", "File", "Details", "Status"].map(esc).join(",")];
  events.forEach((e) => {
    lines.push([
      e.at || "", USER_ACTIVITY_ACTION_LABELS[e.action] || e.action || "",
      e.moduleLabel || e.module || "", e.file || "", e.detail || "",
      e.status === "failed" ? "Failed" : "Success",
    ].map(esc).join(","));
  });
  const blob = new Blob([lines.join("\r\n")], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `ZBOM-User-Activity-${(user.employeeId || "user").replace(/[^a-z0-9]+/gi, "-")}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

async function refreshAccess() {
  const latest = await window.erp.getAccessState();
  state.access = latest.access;
  state.departments = latest.departments || [];
  state.departmentStatuses = latest.departmentStatuses || {};
  state.departmentFiles = latest.departmentFiles || [];
  state.usageAnalytics = latest.usageAnalytics || [];
  state.authenticated = latest.authenticated;
  state.moduleAccess = latest.moduleAccess || {};
  state.modulePermissions = latest.modulePermissions || state.modulePermissions;
  applyPermissionUi();
  state.lockedModules = latest.lockedModules || [];
  state.validity = latest.validity || null;
  if (latest.profileImageDataUrl !== undefined) {
    state.profileImagesByUser[state.access.username] = latest.profileImageDataUrl || "";
  }
  if (latest.profileImageUpdatedAt !== undefined) {
    state.profileImageUpdatedAt = latest.profileImageUpdatedAt || "";
  }
  state.profileImageDataUrl = state.profileImagesByUser[state.access.username] || "";
  refreshOwnProfilePhotoFromManpower().catch(() => {});
  renderAccess();
  if (state.view === "department") renderDepartmentStatus(state.department);
  renderOverviewStatus();
  refreshUserMessagesBadge().catch(() => {});
}

async function checkSoftwareUpdate(silent = true) {
  try {
    const result = await window.erp.checkSoftwareUpdate();
    if (result.available) {
      $("#softwareUpdateTitle").textContent = `Update required · ZBOM ${result.manifest.version}`;
      $("#softwareUpdateText").textContent = `New features are ready. Click Update Now to reload with the newest version · Published ${formatDate(result.manifest.publishedAt)}`;
      $("#softwareUpdate").classList.remove("hidden");
      if (!silent) showNotice(result.message, "success");
    } else {
      $("#softwareUpdate").classList.add("hidden");
      if (!silent) showNotice(result.message, result.ok ? "success" : "warning");
    }
    return result;
  } catch (error) {
    if (!silent) showNotice(`Update check failed: ${error.message}`, "warning");
    return null;
  }
}

async function updateData(force = false, silent = false) {
  if (state.updating) return null;
  state.updating = true;
  $("#updateNow").disabled = true;
  $("#updateNow").textContent = "Updating…";
  let updateResult = null;
  try {
    const result = await window.erp.update(force);
    updateResult = result;
    if (result.snapshot) {
      state.snapshot = result.snapshot;
      renderState();
    }
    await refreshAccess();
    setConnection(Boolean(result.ok), result.ok ? undefined : "Could not refresh online data");
    if (!silent || result.changed) showNotice(result.message, result.ok ? "success" : "warning");
  } catch (error) {
    setConnection(false, "Could not refresh online data");
    if (!silent) showNotice(`Update failed: ${error.message}`, "warning");
  } finally {
    state.updating = false;
    $("#updateNow").disabled = false;
    $("#updateNow").textContent = "Update Now";
  }
  return updateResult;
}

// Master propagation (1.0.100): poll master versions every 5
// seconds; when Admin uploads a master, this session reloads it and
// refreshes the open module within seconds — no restart/re-login.
let masterPollRunning = false;
async function pollMasterUpdates() {
  if (masterPollRunning || !state.authenticated || isFreeUser()) return;
  if (typeof window.erp.checkMasterUpdates !== "function") return;
  masterPollRunning = true;
  try {
    const result = await window.erp.checkMasterUpdates();
    const changed = (result && result.changed) || [];
    if (!changed.length) return;
    if (result.snapshot) {
      state.snapshot = result.snapshot;
      renderState();
    }
    if (result.codeRequirementPreview) {
      state.codeRequirementPreview = result.codeRequirementPreview;
      renderCodeRequirementPreview();
    }
    const keys = new Set(changed.map((c) => c.key));
    const snapshotKeys = ["diaWiseSummary", "summary", "codeRequirement", "finishType", "fabricMaster", "departments"];
    if (!result.snapshot && snapshotKeys.some((k) => keys.has(k))) {
      await updateData(true, true);
    }
    if (keys.has("departments")) await refreshAccess().catch(() => {});
    if (keys.has("manpower")) await refreshOwnProfilePhotoFromManpower();
    if (state.view === "manpower" && keys.has("manpower")) await refreshManpowerState();
    if (state.view === "machineProfile" && keys.has("machineProfile")) await refreshMachineProfileState();
    if (state.view === "sapAssistant" && keys.has("sapAssistant")) await refreshSapAssistantState();
    if (state.view === "diaWiseSummary" && keys.has("diaWiseSummary")) renderDiaWiseSummary();
    if (state.view === "summary" && keys.has("summary")) { renderCircularDashboard(); renderSummary(); }
    if (state.view === "materials" && keys.has("fabricMaster")) renderMaterials();
    if (state.view === "codeRequirement" && keys.has("codeRequirement")) renderCodeRequirementPreview();
    if (state.view === "zkngMaterialUpload" && keys.has("zkng")) await refreshZkngState();
    if (state.view === "routingUploadFormat" && keys.has("routing")) await refreshRoutingState();
    if (state.view === "lsmwBomUpload" && keys.has("lsmwBom")) await refreshLsmwBomState();
    if (state.view === "characteristicsUpload" && keys.has("characteristics")) await refreshCharacteristicsState();
    if (state.view === "bomCheck" && (keys.has("yarnBomCheck") || keys.has("fabricMaster"))) await refreshBomCheckState();
    showNotice(`Master updated: ${changed.map((c) => c.label).join(", ")}`, "success");
  } catch (error) { /* next poll retries */ } finally {
    masterPollRunning = false;
  }
}

async function updateEverything() {
  const dataResult = await updateData(true, false);
  if (!dataResult) return;
  $("#updateNow").disabled = true;
  $("#updateNow").textContent = "Checking Software...";
  const software = await checkSoftwareUpdate(true);
  if (software?.available) {
    $("#updateNow").textContent = "Installing...";
    const install = await window.erp.installSoftwareUpdate();
    if (!install.ok) {
      showNotice(install.message || "Software update could not be installed.", "warning");
      $("#updateNow").disabled = false;
      $("#updateNow").textContent = "Update Now";
    }
    return;
  }
  $("#updateNow").disabled = false;
  $("#updateNow").textContent = "Update Now";
  showNotice(software?.ok ? (software.message || "All data and permissions are up to date.") : "Data updated. The website version could not be checked.", software?.ok ? "success" : "warning");
  // On the website there is no desktop installer to run, so pull the
  // newest deployed version by reloading the page. The current view is
  // saved and restored after the reload (see initialize). Desktop loads
  // from a local file, so it never reloads here.
  if (location.protocol !== "file:") {
    try { sessionStorage.setItem("zbom-update-view", state.view || "dashboard"); } catch (e) {}
    window.setTimeout(() => window.location.reload(), 900);
  }
}

async function exportCurrent(format) {
  // Dia Wise Summary is grant-only (1.0.65): no grant, no download
  // of stored or locally uploaded Dia data. Main Admin always may.
  if (state.view === "diaWiseSummary" && state.access.role !== "main_admin"
    && (!state.authenticated || (state.moduleAccess || {}).diaWiseSummary !== true)) {
    showAccessDenied("diaWiseSummary", "Dia Wise Summary");
    return;
  }
  if (!state.authenticated) {
    showNotice("Create an account or sign in before downloading files.", "warning");
    openAdminLogin();
    return;
  }
  if (!(state.access.permissions || []).includes("export")) {
    showNotice("Guest User role has View Only access. Sign in as Standard User or higher for Data Export.", "warning");
    openAdminLogin();
    return;
  }
  const tableType = state.view === "summary"
    ? "summary"
    : state.view === "diaWiseSummary"
      ? "diaWiseSummary"
    : state.view === "finishType"
      ? "finishType"
      : "materials";
  // Dia Wise Summary download = the current filtered view only:
  // recompute from the live search + Excel filters right now, so a
  // stale selection or an earlier render can never leak unfiltered
  // records into the file.
  if (tableType === "diaWiseSummary") renderDiaWiseSummary();
  const selected = tableType === "diaWiseSummary" ? [] : [...(state.selectedRows[tableType] || [])];
  const materialSearchActive = tableType === "materials" && Boolean(
    $("#materialSearch").value.trim() ||
    state.materialValueSelections.size ||
    state.excelFilters.materials.size,
  );
  const rows = materialSearchActive
    ? state.filteredMaterials
    : selected.length
    ? selected
    : tableType === "diaWiseSummary"
      ? state.filteredDiaWiseSummary
    : tableType === "summary"
      ? state.filteredSummary
      : tableType === "finishType"
        ? state.filteredFinishType
        : state.filteredMaterials;
  if (tableType === "diaWiseSummary" && !rows.length) {
    showNotice("No Dia Wise Summary records match the current filter, so nothing was downloaded. Clear or change the filter and try again.", "warning");
    return;
  }
  if (tableType === "materials" && rows.length > 50000) {
    showNotice(
      "Too much data for one download. Please make the search/filter more specific.",
      "warning",
    );
    return;
  }
  const result = await window.erp.exportRows({
    rows,
    format,
    tableType,
    diaTotals: tableType === "diaWiseSummary" ? DIA_BALANCE_COLUMNS.map((column) => ({ label: column, value: rows.reduce((sum, row) => sum + Math.max(0, diaNumber(row, column)), 0) })) : undefined,
    knittingBalance: tableType === "diaWiseSummary" ? rows.reduce((sum, row) => sum + Math.max(0, diaNumber(row, "Knitting Balance")), 0) : undefined,
    defaultName: tableType === "summary"
      ? `Zbom-${(state.departments[0] || "Circular Knitting").replace(/\s+/g, "")}`
      : tableType === "diaWiseSummary"
        ? `Zbom-Dia-Wise-Summary-${new Date().toLocaleDateString("en-CA")}`
      : tableType === "finishType"
        ? "Zbom-FinishTypeShortName"
        : "Zbom-Fabriccode",
  });
  if (result.ok) {
    state.lastDownloadedFile = result.path;
    $("#downloadedFileName").textContent = result.path.split(/[\\/]/).pop();
    $("#downloadComplete").classList.remove("hidden");
    window.erp.recordUsage({ action: "download", module: "Search Results Download", moduleId: state.view, seconds: 0, file: result.path.split(/[\\/]/).pop(), detail: `Downloaded ${rows.length.toLocaleString()} rows.` }).catch(() => {});
    showNotice(tableType === "diaWiseSummary" ? "Filtered Dia Wise Summary downloaded successfully." : "Search results saved successfully.", "success");
  } else if (result.message) {
    showNotice(result.message, "warning");
  }
}

async function initialize() {
  ensureMasterFileControls();

  // Render default UI and activate views instantly (0.00ms delay!)
  renderAccess();
  renderState();
  renderCodeRequirementPreview();
  // After an "Update Now" reload, return to the view the user was on.
  let initialView = hasStoredSessionToken() ? "materials" : "productionCalculation";
  try {
    const savedView = sessionStorage.getItem("zbom-update-view");
    if (savedView && document.getElementById(savedView)) { initialView = savedView; sessionStorage.removeItem("zbom-update-view"); }
  } catch (e) {}
  changeView(initialView);

  // Asynchronous background state fetch
  window.erp.getState().then((initial) => {
    if (!initial) return;
    state.snapshot = initial.snapshot || state.snapshot;
    state.config = initial.config || state.config;
    state.appVersion = initial.appVersion || state.appVersion;
    state.access = initial.access || state.access;
    state.departments = initial.departments || state.departments;
    state.departmentStatuses = initial.departmentStatuses || state.departmentStatuses;
    state.departmentFiles = initial.departmentFiles || state.departmentFiles;
    state.usageAnalytics = initial.usageAnalytics || state.usageAnalytics;
    state.authenticated = initial.authenticated;
    state.moduleAccess = initial.moduleAccess || {};
    state.modulePermissions = initial.modulePermissions || state.modulePermissions;
    applyPermissionUi();
    state.lockedModules = initial.lockedModules || [];
    state.validity = initial.validity || null;
    if (state.authenticated && state.validity?.hasAccount && state.validity.expired && !state.validityPopupShown) {
      state.validityPopupShown = true;
      showValidityExpiredPopup();
    }
    state.profileImageDataUrl = initial.profileImageDataUrl || "";
    state.profileImageUpdatedAt = initial.profileImageUpdatedAt || "";
    if (state.access?.username) state.profileImagesByUser[state.access.username] = state.profileImageDataUrl;
    refreshOwnProfilePhotoFromManpower().catch(() => {});
    state.codeRequirementPreview = initial.codeRequirementPreview || state.codeRequirementPreview;
    if ($("#currentAppVersion")) $("#currentAppVersion").textContent = `Current version ${initial.appVersion || "1.0.0"}`;
    if ($("#settingsCurrentVersion")) $("#settingsCurrentVersion").textContent = `Current version ${initial.appVersion || "1.0.0"}`;
    if ($("#autoUpdate")) $("#autoUpdate").checked = initial.config?.autoUpdate !== false;

    renderAccess();
    renderState();
    renderCodeRequirementPreview();
    refreshUserMessagesBadge().catch(() => {});
    refreshGuestTrialUi(true);
  }).catch(() => { refreshGuestTrialUi(true); });
  // Online Messages polling: open thread 5s, badge/list 15s.
  startUserMessagesPolling();

  // Non-blocking background data sync
  setConnection(false, "Checking connection…");
  updateData(false, true).catch(() => {});
  checkSoftwareUpdate(true).catch(() => {});

  window.setInterval(() => {
    if ($("#autoUpdate")?.checked) {
      updateData(false, true).catch(() => {});
      checkSoftwareUpdate(true).catch(() => {});
    }
  }, 60 * 1000);
  // Master propagation (1.0.100): independent of the auto-update
  // checkbox — Admin master uploads reach this session in seconds.
  window.setTimeout(() => pollMasterUpdates().catch(() => {}), 1500);
  window.setInterval(() => pollMasterUpdates().catch(() => {}), 5000);
}

async function openAdminLogin() {
  const overlay = $("#adminLoginOverlay");
  if (overlay) overlay.classList.remove("hidden");
  // Remember Me prefill (1.0.64): Employee ID only, never a password.
  try {
    const remembered = window.erp.getRememberedLogin?.();
    if (remembered?.employeeId) {
      $("#adminLoginUsername").value = remembered.employeeId;
      const box = $("#rememberMeCheckbox");
      if (box) box.checked = true;
    }
  } catch (e) {}

  const usernameInput = $("#adminLoginUsername");
  const passwordInput = $("#adminLoginPassword");
  // Always start hidden, even if the eye toggle was left on Show.
  if (passwordInput) passwordInput.type = "password";
  const errorMsg = $("#adminLoginError");

  if (errorMsg) errorMsg.classList.add("hidden");

  // Any value already present (saved/autofilled) is protected until edited.
  protectSavedPassword(passwordInput);
  setTimeout(() => {
    if (usernameInput) (usernameInput.value ? passwordInput : usernameInput).focus();
  }, 10);
}

function openAssignedDepartment() {
  if (isFreeUser()) {
    changeView("productionCalculation");
    return;
  }
  const departments = Array.isArray(state.access.departments) ? state.access.departments.filter((name) => name && name !== "All Departments") : [];
  if (departments.length !== 1) {
    changeView("dashboard");
    return;
  }
  state.department = departments[0];
  if (state.department === "Circular Knitting") {
    changeView("summary");
  } else {
    changeView("department");
  }
}

async function confirmAdminLogin() {
  const username = $("#adminLoginUsername").value.trim();
  const password = $("#adminLoginPassword").value;
  const signInButton = $("#confirmAdminLogin");
  signInButton.disabled = true;
  signInButton.textContent = "Signing In...";
  let result;
  try {
    result = await window.erp.adminLogin({ username, password, rememberMe: $("#rememberMeCheckbox")?.checked === true });
  } catch (error) {
    $("#adminLoginError").textContent = `Sign in failed: ${error.message}`;
    $("#adminLoginError").classList.remove("hidden");
    return;
  } finally {
    signInButton.disabled = false;
    signInButton.textContent = "Sign In";
  }
  if (!result.ok) {
    $("#adminLoginError").textContent = result.message;
    $("#adminLoginError").classList.remove("hidden");
    return;
  }
  // Instant UI state update on the spot (0.00ms delay!)
  state.authenticated = true;
  if (result.access) state.access = result.access;
  state.moduleAccess = result.moduleAccess || {};
  state.modulePermissions = result.modulePermissions || state.modulePermissions;
  applyPermissionUi();
  state.lockedModules = result.lockedModules || [];
  state.validity = result.validity || null;
  state.validityPopupShown = false;
  $("#adminLoginOverlay").classList.add("hidden");
  $("#adminLoginError").classList.add("hidden");
  renderAccess();
  refreshGuestTrialUi(false);
  openAssignedDepartment();
  showNotice(result.message, "success");
  // An expired account still signs in, but data work is gated until
  // the Main Admin renews it — show the expiry notice now.
  if (state.validity?.hasAccount && state.validity.expired) {
    state.validityPopupShown = true;
    showValidityExpiredPopup();
  }
  // A temporary-password sign-in is one-time: set a new password now.
  if (result.mustChangePassword) {
    showNotice("You signed in with a temporary password. Please set a new password now.", "warning", {
      label: "Change Password Now",
      onClick: () => {
        changeView("settings");
        document.querySelector(".my-password-panel")?.scrollIntoView({ behavior: "smooth", block: "start" });
        $("#newOwnPassword")?.focus();
      },
    });
  }

  refreshAccess().catch((error) => {
    console.warn("Post-login refresh error:", error);
  });
  refreshSnapshot();
}

function openRegistration() {
  $("#adminLoginOverlay").classList.add("hidden");
  $("#registrationOverlay").classList.remove("hidden");
  $("#registrationError").classList.add("hidden");
  window.setTimeout(() => $("#registerFullName").focus(), 50);
}

function closeRegistration() {
  $("#registrationOverlay").classList.add("hidden");
  $("#adminLoginOverlay").classList.remove("hidden");
}

async function submitRegistration() {
  const fullName = $("#registerFullName").value.trim();
  const email = $("#registerEmail").value.trim();
  const password = $("#registerPassword").value;
  const showError = (message) => {
    $("#registrationError").textContent = message;
    $("#registrationError").classList.remove("hidden");
  };
  if (!fullName || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
    showError("Please enter your full name and a valid email. Your email is your sign-in ID — there is no email verification, so please type it carefully.");
    return;
  }
  if (password.length < 6) {
    showError("Password must contain at least 6 characters.");
    return;
  }
  if (password !== $("#registerConfirmPassword").value) {
    showError("Password confirmation does not match.");
    return;
  }
  const department = $("#registerDepartment")?.value || "";
  if (!department) {
    showError("Please select your department. Choose Others if your department is not listed.");
    $("#registerDepartment")?.focus();
    return;
  }
  const record = {
    fullName,
    email,
    username: $("#registerUsername")?.value.trim() || "",
    password,
    department,
    phone: $("#registerPhone").value.trim(),
    companyName: $("#registerCompanyName").value.trim(),
    country: $("#registerCountry").value.trim(),
  };
  $("#submitRegistration").disabled = true;
  $("#submitRegistration").textContent = "Creating...";
  let result;
  try {
    result = await window.erp.registerAccount(record);
  } catch (error) {
    result = { ok: false, message: `Account could not be created: ${error.message}` };
  } finally {
    $("#submitRegistration").disabled = false;
    $("#submitRegistration").textContent = "Create FREE Account";
  }
  if (!result.ok) {
    showError(result.message);
    return;
  }
  // Registration already signed the free user in (server token);
  // refresh the full state so nav/access match the free account.
  $("#registrationOverlay").classList.add("hidden");
  $("#adminLoginOverlay").classList.add("hidden");
  await refreshAccess();
  refreshGuestTrialUi(false);
  changeView("productionCalculation");
  showNotice(result.message || "Your FREE account is ready.", "success");
}

async function downloadResource(resourceId) {
  // Code Requirement is company data (1.0.65): sign-in required,
  // guests get only the public calculators.
  if (!state.authenticated) {
    showNotice("Create an account or sign in before downloading this file.", "warning");
    openAdminLogin();
    return;
  }
  const result = await window.erp.downloadResource(resourceId);
  if (result.canceled) return;
  showNotice(result.message, result.ok ? "success" : "warning");
  if (!result.ok) return;
  state.lastDownloadedFile = result.path;
  $("#downloadedFileName").textContent = result.path.split(/[\\/]/).pop();
  $("#downloadComplete").classList.remove("hidden");
}

async function triggerAdminUpload(slot) {
  const isAuthorizedUploadRole = ["power_user", "master_user", "department_head", "admin", "main_admin"].includes(state.access.role) || (state.access.permissions || []).includes("upload");
  if (!isAuthorizedUploadRole) {
    showNotice("Access denied. Only Power User, Master User, Department Head, and Admin roles can use File Upload & Admin options.", "warning");
    openAdminLogin();
    return;
  }
  if (slot === "zkngMaterialUpload") {
    const btn = $("#uploadZkngMaster");
    if (btn) btn.click();
    else showNotice("Admin ZKNG Master Control active.", "info");
    return;
  }
  if (slot === "lsmwBomUpload") {
    const btn = $("#uploadLsmwBomMaster");
    if (btn) btn.click();
    else showNotice("Admin LSMW BOM Master Control active.", "info");
    return;
  }
  if (slot === "routingUploadFormat") {
    const btn = $("#uploadRoutingMaster");
    if (btn) btn.click();
    else showNotice("Admin ROUTING Master Control active.", "info");
    return;
  }
  
  const dept = (state.access.departments && state.access.departments.length > 0 && state.access.departments[0] !== "All Departments")
    ? state.access.departments[0]
    : (state.departments?.[0] || "Circular Knitting");
    
  const result = await window.erp.uploadDepartmentFile({ department: dept, slot });
  if (result && result.canceled) return;
  if (result && result.ok) {
    showNotice(result.message, "success");
    await refreshAccess();
  } else if (result && result.message) {
    showNotice(result.message, "warning");
  }
}

document.addEventListener("click", async (event) => {
  const button = event.target.closest(".master-file-action");
  if (!button) return;
  event.preventDefault();
  event.stopImmediatePropagation();
  const allowed = ["power_user", "master_user", "department_head", "admin", "main_admin"].includes(state.access.role);
  if (!allowed) {
    showNotice("Only Power User, Master User, Department Head, and Admin can manage master files.", "warning");
    return;
  }
  const section = button.dataset.masterSection;
  const action = button.dataset.masterAction;
  const control = button.closest(".master-file-control");
  const status = control?.querySelector(".master-file-status");
  if (action === "clear" && !window.confirm("Clear/remove the old master file and its cached data for this section?")) return;
  button.disabled = true;
  const originalLabel = button.textContent;
  button.textContent = action === "clear" ? "Clearing..." : "Uploading...";
  if (status) {
    status.className = "master-file-status processing";
    status.textContent = action === "clear" ? "Processing: clearing old master file..." : "Processing file: copying, validating and importing...";
  }
  try {
    const result = action === "clear"
      ? await window.erp.clearMasterSection(section)
      : await window.erp.uploadMasterSection(section);
    if (result?.canceled) {
      if (status) {
        status.className = "master-file-status";
        status.textContent = "Upload canceled. No file was changed.";
      }
      return;
    }
    showNotice(result?.message || "Master-file action completed.", result?.ok ? "success" : "warning");
    if (status) {
      status.className = `master-file-status ${result?.ok ? "completed" : "failed"}`;
      status.textContent = result?.ok
        ? (action === "clear" ? "Completed: old master file and data cleared." : "Upload completed: new master file imported and activated.")
        : `Upload failed: ${result?.message || "The file could not be processed."}`;
    }
    if (result?.snapshot) {
      state.snapshot = result.snapshot;
      renderState();
      renderCodeRequirementPreview();
    } else if (result?.ok && action === "clear") {
      const refreshed = await window.erp.update(true);
      if (refreshed?.snapshot) {
        state.snapshot = refreshed.snapshot;
        renderState();
      }
    }
  } catch (error) {
    if (status) {
      status.className = "master-file-status failed";
      status.textContent = `Upload failed: ${error.message}`;
    }
    showNotice(`Master file could not be processed: ${error.message}`, "warning");
  } finally {
    button.disabled = false;
    button.textContent = originalLabel;
  }
});

document.addEventListener("click", async (event) => {
  const btn = event.target.closest("button, aside button, nav button, .submodule-nav, [data-view], [data-go], [data-admin-upload]");
  if (!btn) return;
  if (btn.dataset.adminUpload) {
    await triggerAdminUpload(btn.dataset.adminUpload);
    return;
  }
  const targetView = btn.dataset.view;
  if (btn.dataset.go) {
    changeView(btn.dataset.go);
    return;
  }
  if (btn.dataset.resource) {
    await downloadResource(btn.dataset.resource);
    return;
  }
  if (targetView === "administration" && !state.authenticated) {
    openAdminLogin();
    return;
  }
  if (btn.dataset.department) {
    state.department = btn.dataset.department;
    openDepartmentView(btn.dataset.department);
    return;
  }
  if (btn.id === "materialModuleToggle"
    && state.moduleAccess?.materials === false
    && (state.lockedModules || []).includes("materials")) {
    // Grant-locked: every click shows Access Denied (the group toggle
    // would otherwise just collapse silently when already expanded).
    showAccessDenied("materials", "Fabric Material Code");
    return;
  }
  if (btn.id === "materialModuleToggle") {
    const group = $("#materialSubmodules");
    const opening = Boolean(group && group.classList.contains("hidden"));
    setMaterialMenuExpanded(opening);
    // A collapse click stops here: falling through to changeView below
    // would re-expand the group for the materials page, so the group
    // could never be collapsed. An expand click falls through so the
    // button also opens the material search (data-view="materials").
    if (!opening) return;
  }
  if (btn.id === "primarySummaryNav") {
    // Circular Knitting opens its Dashboard (user 2026-12-18): always
    // expand the group and fall through to changeView("summary").
    setNavGroupExpanded("primarySummaryNav", "summarySubmodules", true);
  }
  if (btn.id === "administrationNav") {
    const group = $("#administrationSubmodules");
    const opening = Boolean(group && group.classList.contains("hidden"));
    setNavGroupExpanded("administrationNav", "administrationSubmodules", opening);
    // Same collapse rule as the other groups (see above).
    if (!opening) return;
  }
  if (targetView) {
    changeView(targetView);
  }
  if (btn.dataset.adminSection) {
    window.setTimeout(() => document.getElementById(btn.dataset.adminSection)?.scrollIntoView({
      behavior: "smooth",
      block: "start",
    }), 30);
  }
});
$("#materialSearch")?.addEventListener("input", debounce(() => refreshFilteredTable("materials")));
$("#diaSummarySearch")?.addEventListener("input", debounce(renderDiaWiseSummary, 120));
// Dia Wise Excel-style column filters (user 2026-12-19): header
// button opens search + multi-select menu; double-click any header
// clears ALL filters (column filters + search).
document.addEventListener("click", (event) => {
  const remove = event.target.closest?.("[data-dia-filter-remove]");
  if (remove) {
    state.excelFilters.diaWiseSummary.delete(remove.dataset.diaFilterRemove);
    renderDiaWiseSummary();
    return;
  }
  if (event.target.closest?.("#clearAllDiaFilters")) {
    state.excelFilters.diaWiseSummary.clear();
    const search = $("#diaSummarySearch");
    if (search) search.value = "";
    closeExcelFilter();
    renderDiaWiseSummary();
    showNotice("All Dia Wise filters cleared.", "success");
  }
});
document.addEventListener("dblclick", (event) => {
  if (!event.target.closest?.("#diaSummaryTable thead")) return;
  state.excelFilters.diaWiseSummary.clear();
  const search = $("#diaSummarySearch");
  if (search) search.value = "";
  renderDiaWiseSummary();
  showNotice("All Dia Wise filters cleared.", "success");
});

// Master upload flow (1.0.98, user rule): clicking Upload opens the
// file chooser FIRST. Only after a file is selected and read does the
// Save bar appear (file name + preview) at the base of the section;
// nothing is applied until Save is clicked. Cancel discards the
// selected file and changes nothing. There is no Save button before
// a file is chosen.
function masterUploadCall(button, options) {
  // Dedicated id handlers first (1.0.101): Characteristics/ZKNG buttons
  // also carry .master-file-action, and the generic master-section path
  // cannot handle Characteristics on desktop (no target) and does not
  // refresh ZKNG state — Save never appeared / data never updated.
  switch (button.id) {
    case "uploadZSummaryBtn": return window.erp.uploadZSummaryFile(options);
    case "uploadManpowerFile": return window.erp.uploadManpowerFile(options);
    case "uploadMachineProfileFile": return window.erp.uploadMachineProfileFile(options);
    case "uploadSapAssistantFile": return window.erp.uploadSapAssistantFile(options);
    case "uploadCharacteristicsMaster": return window.erp.uploadCharacteristicsMaster(null, options);
    case "uploadRoutingMaster": return window.erp.uploadRoutingMaster(null, options);
    case "uploadZkngMaster": return window.erp.uploadZkngMaster(null, options);
    case "uploadYarnMaster": return window.erp.uploadYarnMaster(options);
    case "uploadLsmwBomMaster": return window.erp.uploadLsmwBomMaster(null, options);
    default: {
      if (!button.classList.contains("master-file-action")) return null;
      const section = button.dataset.masterSection;
      if (section === "diaWiseSummary") return window.erp.uploadZSummaryFile(options);
      if (section === "routingUploadFormat") return window.erp.uploadRoutingMaster(null, options);
      if (section === "zkngMaterialUpload") return window.erp.uploadZkngMaster(null, options);
      if (section === "lsmwBomUpload") return window.erp.uploadLsmwBomMaster(null, options);
      if (section === "characteristicsUpload") return window.erp.uploadCharacteristicsMaster(null, options);
      return window.erp.uploadMasterSection(section, null, options);
    }
  }
}
async function masterUploadAfter(button, result) {
  if (button.classList.contains("master-file-action") && !document.getElementById(button.id)?.matches("#uploadCharacteristicsMaster,#uploadZkngMaster")) {
    const control = button.closest(".master-file-control");
    const status = control?.querySelector(".master-file-status");
    if (status) {
      status.className = `master-file-status ${result?.ok ? "completed" : "failed"}`;
      status.textContent = result?.ok
        ? "Upload completed: new master file imported and activated."
        : `Upload failed: ${result?.message || "The file could not be processed."}`;
    }
    if (result?.snapshot) {
      state.snapshot = result.snapshot;
      state.zSummaryDrilldown = null;
      renderState();
      renderCodeRequirementPreview();
    }
    const section = button.dataset.masterSection;
    if (result?.ok && section === "routingUploadFormat") await refreshRoutingState().catch(() => {});
    if (result?.ok && section === "zkngMaterialUpload") await refreshZkngState().catch(() => {});
    if (result?.ok && section === "lsmwBomUpload") await refreshLsmwBomState().catch(() => {});
    if (result?.ok && section === "characteristicsUpload") await refreshCharacteristicsState().catch(() => {});
    if (result?.state && section === "characteristicsUpload") { state.characteristics = result.state; renderCharacteristicsState(); }
    if (result?.state && section === "routingUploadFormat") { state.routing = result.state; renderRoutingState(); }
    if (result?.state && section === "zkngMaterialUpload") { state.zkng = result.state; renderZkngState(); }
    if (result?.state && section === "lsmwBomUpload") { state.lsmwBom = result.state; renderLsmwBomState(); }
    return;
  }
  switch (button.id) {
    case "uploadZSummaryBtn":
      if (result?.snapshot) {
        state.snapshot = result.snapshot;
        state.zSummaryDrilldown = null;
        renderState();
      }
      break;
    case "uploadManpowerFile":
      if (result?.ok) await refreshManpowerState();
      break;
    case "uploadMachineProfileFile":
      if (result?.ok) await refreshMachineProfileState();
      break;
    case "uploadSapAssistantFile":
      if (result?.ok) {
        if (result.result) {
          const t = result.result.totals || {};
          const resultEl = $("#sapUploadResult");
          if (resultEl) {
            resultEl.classList.remove("hidden");
            resultEl.innerHTML = `<b>Merge complete</b><span>${Number(t.added || 0).toLocaleString()} new · ${Number(t.updated || 0).toLocaleString()} updated · ${Number(t.unchanged || 0).toLocaleString()} unchanged · ${Number(t.skipped || 0).toLocaleString()} skipped</span>`;
          }
        }
        await refreshSapAssistantState();
      }
      break;
    case "uploadCharacteristicsMaster":
      if (result?.state) { state.characteristics = result.state; renderCharacteristicsState(); }
      break;
    case "uploadRoutingMaster":
      if (result?.state) { state.routing = result.state; renderRoutingState(); }
      break;
    case "uploadZkngMaster":
      if (result?.state) { state.zkng = result.state; renderZkngState(); }
      break;
    case "uploadYarnMaster":
      if (result?.ok) await refreshBomCheckState();
      else if (result?.state) { state.bomCheck = result.state; renderBomCheckState(); }
      break;
    case "uploadLsmwBomMaster":
      if (result?.state) { state.lsmwBom = result.state; renderLsmwBomState(); }
      break;
  }
}
const MASTER_UPLOAD_SELECTORS = [
  "#uploadZSummaryBtn", "#uploadManpowerFile", "#uploadMachineProfileFile",
  "#uploadSapAssistantFile", "#uploadCharacteristicsMaster", "#uploadRoutingMaster",
  "#uploadZkngMaster", "#uploadYarnMaster", "#uploadLsmwBomMaster",
  ".master-file-action[data-master-action=\"upload\"]",
].join(",");
document.addEventListener("click", async (event) => {
  const button = event.target.closest?.(MASTER_UPLOAD_SELECTORS);
  if (!button || button.disabled) return;
  event.preventDefault();
  event.stopPropagation();
  if (button.classList.contains("master-file-action")
      && !["power_user", "master_user", "department_head", "admin", "main_admin"].includes(state.access.role)) {
    showNotice("Only Power User, Master User, Department Head, and Admin can manage master files.", "warning");
    return;
  }
  document.querySelectorAll(".master-save-bar").forEach((bar) => bar.remove());
  button.disabled = true;
  let staged;
  try {
    staged = await masterUploadCall(button, { stageOnly: true });
  } catch (error) {
    button.disabled = false;
    showNotice(`Upload failed: ${error.message}`, "warning");
    return;
  }
  button.disabled = false;
  if (!staged || staged.canceled) return; // chooser canceled: no Save bar, no change
  if (!staged.staged) {
    if (staged.ok) {
      showNotice(staged.message || "Master file saved.", "success");
      await masterUploadAfter(button, staged);
    } else {
      // Persistent, impossible-to-miss error bar (1.0.101): a transient
      // notice was easy to miss, leaving the user thinking no Save
      // button appeared and nothing updated.
      const errBar = document.createElement("div");
      errBar.className = "master-save-bar master-save-error";
      const errText = document.createElement("span");
      errText.textContent = `Upload failed: ${staged.message || "The file could not be read."} No data was changed. Please check the file and upload again.`;
      const close = document.createElement("button");
      close.type = "button";
      close.className = "master-save-cancel";
      close.textContent = "Close";
      close.addEventListener("click", () => errBar.remove());
      errBar.append(errText, close);
      document.body.appendChild(errBar);
      close.focus();
    }
    return;
  }
  const bar = document.createElement("div");
  bar.className = "master-save-bar";
  const text = document.createElement("span");
  text.textContent = `Selected file: ${staged.fileName}${staged.preview ? ` (${staged.preview})` : ""}. Click Save to apply it. Nothing changes until you save.`;
  const save = document.createElement("button");
  save.type = "button";
  save.className = "master-save-btn";
  save.textContent = "Save";
  const cancel = document.createElement("button");
  cancel.type = "button";
  cancel.className = "master-save-cancel";
  cancel.textContent = "Cancel";
  cancel.addEventListener("click", async () => {
    bar.remove();
    try { await masterUploadCall(button, { cancelStaged: true }); } catch {}
    showNotice("Upload canceled. No file was changed.", "info");
  });
  save.addEventListener("click", async () => {
    save.disabled = true;
    cancel.disabled = true;
    save.textContent = "Saving...";
    try {
      const result = await masterUploadCall(button, { applyStaged: true });
      bar.remove();
      if (result?.canceled) return;
      showNotice(result?.message || "Master file saved.", result?.ok ? "success" : "warning");
      await masterUploadAfter(button, result);
    } catch (error) {
      bar.remove();
      showNotice(`Upload failed: ${error.message}`, "warning");
    }
  });
  bar.append(text, save, cancel);
  // Fixed to the bottom of the window (1.0.101): appending at the end
  // of a long section (Dia Wise Summary detail table) hid the Save
  // button far below the fold, so users never saw it and data never
  // updated. Body-append also survives module re-renders/polling.
  document.body.appendChild(bar);
  save.focus();
}, true);

// Z Summary upload + drill-down (1.0.25): row clicks and the back button
// are delegated on the section because the drill-down is re-rendered.
$("#uploadZSummaryBtn")?.addEventListener("click", async () => {
  if (typeof window.erp?.uploadZSummaryFile !== "function") {
    showNotice("Upload is not available in this version.", "warning");
    return;
  }
  const button = $("#uploadZSummaryBtn");
  button.disabled = true;
  const originalLabel = button.textContent;
  button.textContent = "Uploading...";
  try {
    const result = await window.erp.uploadZSummaryFile();
    if (result?.canceled) return;
    showNotice(result?.message || "Z Summary upload completed.", result?.ok ? "success" : "warning");
    if (result?.snapshot) {
      state.snapshot = result.snapshot;
      state.zSummaryDrilldown = null;
      renderState();
    }
  } finally {
    button.disabled = false;
    button.textContent = originalLabel;
  }
});
$("#zSummarySection")?.addEventListener("click", (event) => {
  if (event.target.closest("#zSummaryBackBtn")) {
    state.zSummaryDrilldown = null;
    renderZSummarySection();
    return;
  }
  const row = event.target.closest("[data-z-dim]");
  if (!row) return;
  state.zSummaryDrilldown = { dim: row.dataset.zDim, key: row.dataset.zKey };
  renderZSummarySection();
  $("#zSummaryDrilldown")?.scrollIntoView({ behavior: "smooth", block: "start" });
});
$("#zSummarySection")?.addEventListener("keydown", (event) => {
  if (event.key !== "Enter" && event.key !== " ") return;
  const row = event.target.closest("[data-z-dim]");
  if (!row) return;
  event.preventDefault();
  state.zSummaryDrilldown = { dim: row.dataset.zDim, key: row.dataset.zKey };
  renderZSummarySection();
});
// Production Calculation listeners
$("#prodFabricSelect")?.addEventListener("change", (event) => { prodCalc.fabric = event.target.value; saveProdCalc(); renderProductionCalculation(); });
$("#prodShiftHours")?.addEventListener("input", debounce(() => { const v = prodNum($("#prodShiftHours").value); if (Number.isFinite(v) && v > 0) { prodCalc.shiftHours = v; saveProdCalc(); renderProdTable(); } }, 250));
$("#prodEfficiency")?.addEventListener("input", debounce(() => { const v = prodNum($("#prodEfficiency").value); if (Number.isFinite(v) && v > 0 && v <= 100) { prodCalc.efficiency = v; saveProdCalc(); renderProdTable(); } }, 250));
$("#prodFactor")?.addEventListener("input", debounce(() => { const v = prodNum($("#prodFactor").value); if (Number.isFinite(v) && v > 0) { if (!prodCalc.factors) prodCalc.factors = {}; prodCalc.factors[prodCalc.fabric] = v; (prodRows() || []).forEach((r) => { if (r) { r.needles = ""; r.lycraNeedles = ""; r.filamentNeedles = ""; } }); saveProdCalc(); prodRenderFactorNote(); renderProdTable(); } }, 250));
$("#prodRatioFace")?.addEventListener("input", debounce(() => { const v = prodNum($("#prodRatioFace").value); if (Number.isFinite(v) && v > 0) { if (!prodCalc.ratios) prodCalc.ratios = {}; if (!prodCalc.ratios["Rib (Custom Ratio)"]) prodCalc.ratios["Rib (Custom Ratio)"] = { face: 2, back: 1 }; prodCalc.ratios["Rib (Custom Ratio)"].face = v; saveProdCalc(); } }, 250));
$("#prodRatioBack")?.addEventListener("input", debounce(() => { const v = prodNum($("#prodRatioBack").value); if (Number.isFinite(v) && v > 0) { if (!prodCalc.ratios) prodCalc.ratios = {}; if (!prodCalc.ratios["Rib (Custom Ratio)"]) prodCalc.ratios["Rib (Custom Ratio)"] = { face: 2, back: 1 }; prodCalc.ratios["Rib (Custom Ratio)"].back = v; saveProdCalc(); } }, 250));
$("#prodAddMachine")?.addEventListener("click", () => { const rows = prodRows(); rows.push({ ...PROD_SAMPLE_ROW, machine: String(rows.length + 1) }); prodMarkInputGiven(); renderProdTable(); });
$("#prodTemplateBtn")?.addEventListener("click", prodDownloadTemplate);
$("#prodUploadedDownloadBtn")?.addEventListener("click", prodExportExcel);
$("#prodQuickUploadBtn")?.addEventListener("click", () => $("#prodQuickUploadInput")?.click());
$("#prodQuickUploadInput")?.addEventListener("change", (event) => { const file = event.target.files && event.target.files[0]; event.target.value = ""; if (file) prodHandleUpload(file); });
$("#prodMachineToggle")?.addEventListener("click", () => { $("#prodMachinePanel")?.classList.toggle("hidden"); prodRenderMachinePresets(); });
$("#prodMachineClose")?.addEventListener("click", () => { $("#prodMachinePanel")?.classList.add("hidden"); });
$("#prodSaveMachinePresetBtn")?.addEventListener("click", prodSaveMachinePreset);
$("#prodMachinePresetName")?.addEventListener("keydown", (event) => { if (event.key === "Enter") prodSaveMachinePreset(); });
$("#prodMachinePresetList")?.addEventListener("click", (event) => {
  const applyBtn = event.target.closest("[data-machine-apply]");
  const deleteBtn = event.target.closest("[data-machine-delete]");
  if (applyBtn) prodApplyMachinePreset(Number(applyBtn.dataset.machineApply));
  else if (deleteBtn) prodDeleteMachinePreset(Number(deleteBtn.dataset.machineDelete));
});
$("#prodReset")?.addEventListener("click", () => { prodCalc.rows[prodCalc.fabric] = [{ ...PROD_SAMPLE_ROW }]; if (prodCalc.inputGiven) delete prodCalc.inputGiven[prodCalc.fabric]; saveProdCalc(); renderProdTable(); });
$("#prodTableBody")?.addEventListener("input", (event) => {
  const input = event.target.closest("input[data-field]");
  if (!input) return;
  // The Lycra row below a machine has data-lycra-row instead of data-row,
  // a filament row has data-filament-row, and a yarn row has
  // data-yarn-row + data-yarn-idx.
  const tr = input.closest("tr[data-row]") || input.closest("tr[data-lycra-row]") || input.closest("tr[data-filament-row]") || input.closest("tr[data-yarn-row]");
  const idx = Number(tr?.dataset.row ?? tr?.dataset.lycraRow ?? tr?.dataset.filamentRow ?? tr?.dataset.yarnRow);
  const row = prodRows()[idx];
  if (!row) return;
  if (tr?.dataset.yarnIdx !== undefined) {
    const j = Number(tr.dataset.yarnIdx);
    if (!Array.isArray(row.yarns)) row.yarns = [];
    if (!row.yarns[j]) row.yarns[j] = {};
    const f = input.dataset.field;
    if (f === "yarnCount") row.yarns[j].count = input.value;
    else if (f === "yarnDenier") row.yarns[j].denier = input.value;
    else if (f === "yarnSl") row.yarns[j].sl = input.value;
  } else if (input.dataset.field === "extra") {
    if (!row.extra) row.extra = {};
    row.extra[input.dataset.extra] = input.value;
  } else {
    row[input.dataset.field] = input.value;
  }
  // Dia / Gauge drive the needle count: changing either clears a typed
  // Needles value so the count is worked out again from Dia x Gauge x factor.
  if (input.dataset.field === "dia" || input.dataset.field === "gauge") {
    row.needles = "";
    // Companion rows follow the machine needles: clear their typed needle
    // counts too so they are worked out again from the new Dia / Gauge.
    // (Half flags stay, so a Half setting keeps computing half of the new count.)
    row.lycraNeedles = "";
    row.filamentNeedles = "";
  }
  // Typing a Lycra feeder number means a custom (Full) value, not Half mode.
  if (input.dataset.field === "lycraFeeders") row.lycraFeederHalf = false;
  // Same for Filament: typing a number means a custom (Full) value.
  if (input.dataset.field === "filamentFeeders") row.filamentFeederHalf = false;
  prodMarkInputGiven();
  prodRecalcRow(idx);
});
$("#prodTableBody")?.addEventListener("change", (event) => {
  const select = event.target.closest("select[data-field=\"lycraFeederMode\"], select[data-field=\"filamentFeederMode\"]");
  if (!select) return;
  const tr = select.closest("tr[data-lycra-row], tr[data-filament-row]");
  const idx = Number(tr?.dataset.lycraRow ?? tr?.dataset.filamentRow);
  const row = prodRows()[idx];
  if (!row) return;
  if (select.dataset.field === "lycraFeederMode") row.lycraFeederHalf = select.value === "half";
  else if (select.dataset.field === "filamentFeederMode") row.filamentFeederHalf = select.value === "half";
  saveProdCalc();
  prodRecalcRow(idx);
});
$("#prodTableBody")?.addEventListener("click", (event) => {
  // The ✕ on a Lycra / Filament row removes that extra from just that
  // machine, not from the whole fabric.
  const lycraBtn = event.target.closest(".prod-remove-lycra");
  if (lycraBtn) { prodRemoveExtraRow("lycra", Number(lycraBtn.dataset.row)); return; }
  const filBtn = event.target.closest(".prod-remove-filament");
  if (filBtn) { prodRemoveExtraRow("filament", Number(filBtn.dataset.row)); return; }
  const btn = event.target.closest(".prod-remove-row");
  if (!btn) return;
  const rows = prodRows();
  if (rows.length <= 1) { showNotice("At least one machine row is needed.", "warning"); return; }
  rows.splice(Number(btn.dataset.row), 1);
  saveProdCalc();
  renderProdTable();
});
$("#prodKeepFirst")?.addEventListener("click", () => {
  const rows = prodRows();
  if (rows.length <= 1) { showNotice("There is only one machine.", "info"); return; }
  const removed = rows.length - 1;
  if (!window.confirm(`Keep only the first machine and delete the other ${removed} machine${removed === 1 ? "" : "s"}?`)) return;
  rows.splice(1);
  saveProdCalc();
  renderProdTable();
  showNotice(`Kept only the first machine — deleted ${removed} machine${removed === 1 ? "" : "s"}.`, "success");
});
$("#prodInputToggle")?.addEventListener("click", () => { $("#prodInputPanel")?.classList.toggle("hidden"); });
$("#prodLycraToggle")?.addEventListener("click", () => prodToggleExtra("lycra"));
$("#prodFilamentToggle")?.addEventListener("click", () => prodToggleExtra("filament"));
$("#prodCopySummaryBtn")?.addEventListener("click", prodCopySummaryTable);
$("#prodCopySummaryPctBtn")?.addEventListener("click", prodCopySummaryPct);
$("#prodDownloadTemplateBtn")?.addEventListener("click", prodDownloadTemplate);
$("#prodInputClose")?.addEventListener("click", () => { $("#prodInputPanel")?.classList.add("hidden"); });
$("#prodUploadBtn")?.addEventListener("click", () => $("#prodUploadInput")?.click());
$("#prodUploadInput")?.addEventListener("change", (event) => { const file = event.target.files && event.target.files[0]; event.target.value = ""; if (file) prodHandleUpload(file); });
// Fabric Yarn Calculation listeners (inputs are the yellow cells, as in the sheet)
$("#fleeceTypeSelect")?.addEventListener("change", (event) => {
  fleeceCalc.type = event.target.value;
  saveFleeceCalc();
  renderFleeceCalculation();
});
$("#fleeceAddFabricToggle")?.addEventListener("click", () => $("#fleeceAddFabricPanel")?.classList.toggle("hidden"));
$("#fleeceAddFabricBtn")?.addEventListener("click", () => { fleeceAddFabric($("#fleeceNewFabricName")?.value); const input = $("#fleeceNewFabricName"); if (input) input.value = ""; });
$$("#fleeceAddFabricPanel [data-add-fabric]").forEach((btn) => btn.addEventListener("click", () => fleeceAddFabric(btn.dataset.addFabric)));
$("#fleeceCopyBtn")?.addEventListener("click", fleeceCopyTable);
  $("#fleeceCopyPctBtn")?.addEventListener("click", fleeceCopyPct);
$("#fleecePrintBtn")?.addEventListener("click", fleecePrintReport);
$("#fleeceDownloadExcelBtn")?.addEventListener("click", fleeceDownloadExcel);
$("#fleeceUploadExcelBtn")?.addEventListener("click", () => $("#fleeceUploadExcelInput")?.click());
$("#fleeceUploadExcelInput")?.addEventListener("change", (event) => { const file = event.target.files && event.target.files[0]; event.target.value = ""; if (file) fleeceHandleUpload(file); });
window.addEventListener("beforeprint", () => {
  const host = document.getElementById("fleecePrintReport");
  if (host) host.innerHTML = fleeceReportHTML();
});
$("#fleeceAddYarn")?.addEventListener("click", fleeceAddYarn);
$("#fleeceLycraToggle")?.addEventListener("click", fleeceAddLycraRow);
$("#fleeceFilamentToggle")?.addEventListener("click", fleeceAddFilamentRow);
$("#fleeceFabricQty")?.addEventListener("input", (event) => {
  const data = fleeceCurrentData();
  if (!data) return;
  const v = parseFloat(event.target.value);
  data.fabricQty = Number.isFinite(v) ? v : "";
  saveFleeceCalc();
  fleeceRecalcMain();
});

$("#ydTotalKgs")?.addEventListener("input", (event) => {
  const state = ydLoadState();
  state.totalKgs = event.target.value;
  ydSaveState();
  ydRecalc();
});
$("#ydStripeBody")?.addEventListener("input", (event) => {
  const input = event.target.closest("input");
  if (!input) return;
  const row = event.target.closest("tr[data-yarn]");
  if (!row) return;
  const state = ydLoadState();
  const yarn = state.rows[parseInt(row.dataset.yarn, 10)];
  if (!yarn) return;
  yarn[input.dataset.field] = input.value;
  ydSaveState();
  ydRecalc();
});
$("#ydStripeBody")?.addEventListener("click", (event) => {
  const btn = event.target.closest("[data-remove-yarn]");
  if (!btn) return;
  ydRemoveRow(parseInt(btn.dataset.removeYarn, 10));
});
$("#ydAddYarn")?.addEventListener("click", () => ydAddRow());
$("#ydAddLycra")?.addEventListener("click", () => ydAddTypedRow("lycra"));
$("#ydAddFilament")?.addEventListener("click", () => ydAddTypedRow("filament"));
$("#ydResetBtn")?.addEventListener("click", () => ydReset());
$("#ydDownloadExcelBtn")?.addEventListener("click", () => ydDownloadExcel());

$("#fleeceMainBody")?.addEventListener("input", (event) => {
  const input = event.target.closest("input");
  if (!input) return;
  const row = event.target.closest("tr[data-yarn]");
  if (!row) return;
  const data = fleeceCurrentData();
  const yarn = data && data.yarns[parseInt(row.dataset.yarn, 10)];
  if (!yarn) return;
  const field = input.dataset.field;
  if (field === "label" || field === "yarn") {
    yarn[field] = input.value;
  } else {
    const value = parseFloat(input.value);
    yarn[field] = Number.isFinite(value) ? value : "";
  }
  saveFleeceCalc();
  fleeceRecalcMain();
});
$("#fleeceMainBody")?.addEventListener("click", (event) => {
  const btn = event.target.closest("[data-remove-yarn]");
  if (!btn) return;
  fleeceRemoveYarn(parseInt(btn.dataset.removeYarn, 10));
});



$$("[data-material-column]").forEach((input) =>
  input.addEventListener("input", debounce(() => refreshFilteredTable("materials"))),
);
$("#toggleMaterialFilters")?.addEventListener("click", () => {
  const panel = $("#materialColumnFilters");
  const opening = panel.classList.contains("hidden");
  panel.classList.toggle("hidden", !opening);
  $("#materials").classList.toggle("filters-open", opening);
  $("#toggleMaterialFilters").classList.toggle("active", opening);
  $("#toggleMaterialFilters").textContent = opening ? "☷ Hide Filter" : "☷ Filter";
});
$("#clearMaterialFilters")?.addEventListener("click", () => {
  $("#materialSearch").value = "";
  $$("[data-material-column]").forEach((input) => {
    input.value = "";
  });
  state.excelFilters.materials.clear();
  state.materialValueSelections.clear();
  refreshFilteredTable("materials");
});
$("#clearAllMaterialFilters")?.addEventListener("click", () => {
  $("#materialSearch").value = "";
  $$("[data-material-column]").forEach((input) => {
    input.value = "";
  });
  state.excelFilters.materials.clear();
  state.materialValueSelections.clear();
  closeExcelFilter();
  refreshFilteredTable("materials");
  showNotice("All Fabric Material filters cleared.", "success");
});
$("#clearAllSummaryFilters")?.addEventListener("click", () => {
  $$("[data-summary-column]").forEach((input) => {
    input.value = "";
  });
  state.summaryCategorySelected = new Set(SUMMARY_CATEGORIES);
  renderSummaryCategoryOptions();
  state.excelFilters.summary.clear();
  state.summaryValueSelections.clear();
  closeExcelFilter();
  refreshFilteredTable("summary");
  showNotice(`All ${state.departments[0] || "Circular Knitting"} filters cleared.`, "success");
});
document.addEventListener("click", (event) => {
  const filterButton = event.target.closest(".table-filter-button");
  if (filterButton) {
    event.stopPropagation();
    openExcelFilter(filterButton);
    return;
  }
  if (!event.target.closest("#excelFilterMenu")) closeExcelFilter();
});
$$(".summary-field-filter-button").forEach((button) => {
  button.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    openExcelFilter(button);
  });
});
$("#closeExcelFilter")?.addEventListener("click", closeExcelFilter);
$("#cancelExcelFilter")?.addEventListener("click", closeExcelFilter);
$("#excelValueSearch")?.addEventListener("input", renderExcelValueList);
$("#excelSelectAll")?.addEventListener("change", () => {
  if (!state.openExcelFilter) return;
  const { allValues, pendingExcluded } = state.openExcelFilter;
  const term = $("#excelValueSearch").value.trim().toLowerCase();
  const targets = term ? allValues.filter((value) => value.toLowerCase().includes(term)) : allValues;
  if ($("#excelSelectAll")?.checked) targets.forEach((value) => pendingExcluded.delete(value));
  else targets.forEach((value) => pendingExcluded.add(value));
  renderExcelValueList();
});
$("#clearExcelFilter")?.addEventListener("click", () => {
  if (!state.openExcelFilter) return;
  const { tableType, column } = state.openExcelFilter;
  state.excelFilters[tableType]?.delete(column);
  closeExcelFilter();
  refreshFilteredTable(tableType);
});
$("#excelPendingSelection")?.addEventListener("click", (event) => {
  const remove = event.target.closest("[data-pending-filter-value]");
  if (!remove || !state.openExcelFilter) return;
  const value = remove.dataset.pendingFilterValue;
  if (remove.dataset.pendingFilterMode === "included") {
    state.openExcelFilter.pendingExcluded.add(value);
  } else {
    state.openExcelFilter.pendingExcluded.delete(value);
  }
  renderExcelValueList();
});
$("#applyExcelFilter")?.addEventListener("click", () => {
  if (!state.openExcelFilter) return;
  const { tableType, column, pendingExcluded } = state.openExcelFilter;
  if (pendingExcluded.size) state.excelFilters[tableType].set(column, new Set(pendingExcluded));
  else state.excelFilters[tableType].delete(column);
  closeExcelFilter();
  refreshFilteredTable(tableType);
});
$$("[data-summary-column]").forEach((input) =>
  input.addEventListener("input", debounce(() => refreshFilteredTable("summary"), 150)),
);
$("#summaryCategoryButton")?.addEventListener("click", (event) => {
  event.stopPropagation();
  const menu = $("#summaryCategoryMenu");
  const opening = menu.classList.contains("hidden");
  menu.classList.toggle("hidden");
  if (opening) {
    $("#summaryCategorySearch").value = "";
    $$("#summaryCategoryOptions label").forEach((label) => label.classList.remove("hidden"));
    $("#summaryCategorySearch").focus();
  }
});
$("#summaryCategoryMenu")?.addEventListener("click", (event) => event.stopPropagation());
$("#summaryCategoryToggleAll")?.addEventListener("click", () => {
  const checkboxes = $$("#summaryCategoryOptions input");
  const allChecked = checkboxes.every((checkbox) => checkbox.checked);
  checkboxes.forEach((checkbox) => {
    checkbox.checked = !allChecked;
  });
  updateSummaryCategoryToggleLabel();
});
$("#summaryCategoryOptions")?.addEventListener("change", updateSummaryCategoryToggleLabel);
$("#summaryCategorySearch")?.addEventListener("input", () => {
  const term = normalizedSearchText($("#summaryCategorySearch").value);
  $$("#summaryCategoryOptions label").forEach((label) => {
    label.classList.toggle("hidden", Boolean(term) && !normalizedSearchText(label.textContent).includes(term));
  });
});
$("#summaryCategoryApply")?.addEventListener("click", () => {
  state.summaryCategorySelected = new Set(
    $$("#summaryCategoryOptions input:checked").map((input) => input.value),
  );
  renderSummaryCategoryOptions();
  $("#summaryCategoryMenu").classList.add("hidden");
  refreshFilteredTable("summary");
});
$("#summaryActiveFilterChips")?.addEventListener("click", (event) => {
  const remove = event.target.closest("[data-summary-filter-key]");
  if (!remove) return;
  const key = remove.dataset.summaryFilterKey;
  if (key === "__category__") {
    if (remove.dataset.summaryFilterValue) {
      state.summaryCategorySelected.delete(remove.dataset.summaryFilterValue);
    } else {
      state.summaryCategorySelected = new Set(SUMMARY_CATEGORIES);
    }
    renderSummaryCategoryOptions();
  } else if (remove.dataset.summaryFilterValue) {
    const selected = state.summaryValueSelections.get(key);
    selected?.delete(remove.dataset.summaryFilterValue);
    if (!selected?.size) state.summaryValueSelections.delete(key);
    pruneDependentSummarySelections(key);
  } else {
    state.summaryValueSelections.delete(key);
  }
  refreshFilteredTable("summary");
});
$("#materialActiveFilterChips")?.addEventListener("click", (event) => {
  const remove = event.target.closest("[data-material-filter-column]");
  if (!remove) return;
  const column = remove.dataset.materialFilterColumn;
  const selected = state.materialValueSelections.get(column);
  selected?.delete(remove.dataset.materialFilterValue);
  if (!selected?.size) state.materialValueSelections.delete(column);
  pruneDependentMaterialSelections(column);
  refreshFilteredTable("materials");
});
document.addEventListener("click", (event) => {
  if (!event.target.closest(".summary-multi-filter")) $("#summaryCategoryMenu").classList.add("hidden");
});
renderSummaryCategoryOptions();
$("#finishTypeSearch")?.addEventListener("input", debounce(() => refreshFilteredTable("finishType"), 120));
$("#updateNow")?.addEventListener("click", updateEverything);
$("#forceUpdate")?.addEventListener("click", () => updateData(true));
$("#saveSettings")?.addEventListener("click", async () => {
  state.config = await window.erp.saveSettings({
    autoUpdate: $("#autoUpdate").checked,
  });
  showNotice("Settings saved in this browser.", "success");
});
$("#openDownloadedFile")?.addEventListener("click", () => {
  if (state.lastDownloadedFile) window.erp.openPath(state.lastDownloadedFile);
  $("#downloadComplete").classList.add("hidden");
});
$("#closeDownloadNotice")?.addEventListener("click", () => $("#downloadComplete").classList.add("hidden"));
$("#checkSoftwareUpdate")?.addEventListener("click", () => checkSoftwareUpdate(false));
$("#installSoftwareUpdate")?.addEventListener("click", async () => {
  // Website: no installer — Update Now reloads the newest deployed
  // version with the latest data (updateEverything).
  $("#installSoftwareUpdate").disabled = true;
  $("#installSoftwareUpdate").textContent = "Updating…";
  await updateEverything();
  $("#installSoftwareUpdate").disabled = false;
  $("#installSoftwareUpdate").textContent = "Update Now & Restart";
});
$("#uploadScope")?.addEventListener("change", () => {
  const departmentScope = $("#uploadScope").value === "department";
  $("#uploadDepartmentField").classList.toggle("hidden", !departmentScope);
  renderUploadFileSlots();
});
$("#uploadDepartment")?.addEventListener("change", renderUploadFileSlots);
$("#uploadFileSlot")?.addEventListener("change", () => {
  const custom = $("#uploadFileSlot").value === "__new__";
  $("#uploadNewFileSlotField").classList.toggle("hidden", !custom);
  if (custom) $("#uploadNewFileSlot").focus();
});
$("#uploadDepartmentFile")?.addEventListener("click", async () => {
  const scope = $("#uploadScope").value;
  const department = $("#uploadDepartment").value;
  const selectedSlot = $("#uploadFileSlot").value;
  const fileSlot = selectedSlot === "__new__" ? $("#uploadNewFileSlot").value.trim() : selectedSlot.trim();
  if (scope === "department" && !department) {
    showNotice("No department upload permission is assigned to this user.", "warning");
    return;
  }
  if (!fileSlot) {
    showNotice("Enter a separate File Slot / Document Name first.", "warning");
    (selectedSlot === "__new__" ? $("#uploadNewFileSlot") : $("#uploadFileSlot")).focus();
    return;
  }
  $("#uploadDepartmentFile").disabled = true;
  $("#uploadDepartmentFile").textContent = "Uploading…";
  try {
    const result = await window.erp.uploadDepartmentFile({ department, fileSlot, scope });
    if (result.canceled) return;
    showNotice(result.message, result.ok ? "success" : "warning");
    if (result.ok && result.pending) {
      state.pendingDepartmentUpload = { pendingId: result.pendingId, scope, department, fileSlot, headerCheck: result.headerCheck };
      $("#uploadResult").textContent = `${result.file} · Selected for ${fileSlot} · Not saved yet`;
      $("#uploadResult").classList.remove("hidden", "completed");
      renderUploadHeaderCheck(result.headerCheck);
    }
  } catch (error) {
    showNotice(`Upload failed: ${error.message}`, "warning");
  } finally {
    $("#uploadDepartmentFile").disabled = false;
    $("#uploadDepartmentFile").textContent = "Select One File & Upload";
  }
});
$("#saveDepartmentFile")?.addEventListener("click", async () => {
  const pending = state.pendingDepartmentUpload;
  if (!pending) {
    showNotice("Select a file before saving.", "warning");
    return;
  }
  const button = $("#saveDepartmentFile");
  button.disabled = true;
  button.textContent = "Saving...";
  try {
    const result = await window.erp.saveDepartmentFile({ pendingId: pending.pendingId, mappings: uploadHeaderMappings() });
    showNotice(result.message, result.ok ? "success" : "warning");
    if (result.ok) {
      if (pending.scope === "department") state.departmentStatuses[pending.department] = result.manifest;
      $("#uploadResult").textContent = `${result.manifest.file} · Saved successfully · Upload completed`;
      $("#uploadResult").classList.add("completed");
      $("#uploadNewFileSlot").value = "";
      state.pendingDepartmentUpload = null;
      await refreshAccess();
      $("#uploadLastSaved").textContent = `Last saved upload: ${result.manifest.fileSlot || result.manifest.file} · ${formatDate(result.manifest.uploadedAt)}`;
      renderUploadHeaderCheck(null);
    }
  } catch (error) {
    showNotice(`Save failed: ${error.message}`, "warning");
  } finally {
    button.disabled = !state.pendingDepartmentUpload;
    button.textContent = "Save";
  }
});
$("#saveSubAdmin")?.addEventListener("click", async (event) => {
  event.preventDefault();
  const saveButton = $("#saveSubAdmin");
  const record = {
    fullName: $("#subAdminName").value.trim(),
    employeeId: $("#subAdminEmployeeId").value.trim(),
    username: $("#subAdminUsername")?.value.trim() || "",
    mobile: $("#subAdminMobile").value.trim(),
    telephone: $("#subAdminTelephone").value.trim(),
    designation: $("#subAdminDesignation").value.trim(),
    company: $("#subAdminCompany").value,
    role: $("#subAdminRole").value,
    windowsUsername: $("#subAdminEmployeeId").value.trim(),
    department: $("#subAdminDepartment").value,
    password: $("#subAdminPassword").value,
    filePermissions: $$("#subAdminFilePermissions input:checked").map((input) => input.value),
  };
  if (!record.fullName || !record.employeeId || !record.department) {
    showNotice("Full Name, Employee ID, and Department are required.", "warning");
    return;
  }
  saveButton.disabled = true;
  saveButton.textContent = "Saving Account...";
  try {
    const result = await window.erp.saveSubAdmin(record);
    showNotice(result.message, result.ok ? "success" : "warning");
    if (!result.ok) return;
    state.access.subAdmins = result.subAdmins;
    $$("#subAdminFilePermissions input").forEach((input) => { input.checked = true; });
    ["subAdminName", "subAdminEmployeeId", "subAdminUsername", "subAdminMobile", "subAdminTelephone", "subAdminDesignation", "subAdminPassword"].forEach((id) => {
      $(`#${id}`).value = "";
    });
    renderAccess();
  } catch (error) {
    showNotice(`Sub Admin could not be saved: ${error.message}`, "warning");
  } finally {
    saveButton.disabled = false;
    saveButton.textContent = "Add / Update Account";
  }
});
$("#subAdminRole")?.addEventListener("change", () => {
  const isAdminRole = ["admin", "master_user"].includes($("#subAdminRole").value);
  $("#subAdminDepartment").disabled = isAdminRole;
  $("#subAdminDepartment").title = isAdminRole ? "Admin has access to all departments." : "";
});
async function submitDepartmentChange(mode) {
  const oldName = $("#existingDepartment").value;
  const newName = $("#departmentName").value.trim();
  try {
    const result = await window.erp.manageDepartment({ mode, oldName, newName });
    showNotice(result.message, result.ok ? "success" : "warning");
    if (!result.ok) return;
    if (state.department === oldName) state.department = newName;
    state.departments = result.departments;
    state.access.allDepartments = result.departments;
    state.access.subAdmins = result.subAdmins;
    if (state.access.role === "main_admin") state.access.departments = result.departments;
    $("#departmentName").value = "";
    renderAccess();
  } catch (error) {
    showNotice(`Department could not be updated: ${error.message}`, "warning");
  }
}
function triggerReloadApp() {
  if (window.erp && typeof window.erp.reloadApp === "function") {
    window.erp.reloadApp();
  } else {
    window.location.reload();
  }
}

$("#reloadApp")?.addEventListener("click", triggerReloadApp);
$("#reloadAppSettings")?.addEventListener("click", triggerReloadApp);

window.addEventListener("keydown", (event) => {
  if (event.key === "F5" || (event.ctrlKey && (event.key === "r" || event.key === "R"))) {
    event.preventDefault();
    triggerReloadApp();
  }
});

$("#addDepartment")?.addEventListener("click", () => submitDepartmentChange("add"));
$("#renameDepartment")?.addEventListener("click", () => submitDepartmentChange("rename"));
$("#confirmAdminLogin")?.addEventListener("click", confirmAdminLogin);
$("#googleSignIn")?.addEventListener("click", () => { window.location.href = "/api/auth/google"; });
$("#openRegistration")?.addEventListener("click", openRegistration);
$("#forgotPasswordBtn")?.addEventListener("click", async () => {
  const identifier = $("#adminLoginUsername").value.trim()
    || window.prompt("Enter your Employee ID, username, or email:");
  if (!identifier) return;
  try {
    const res = await fetch("/api/forgot-password", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ identifier }),
    });
    const data = await res.json().catch(() => ({}));
    showNotice(data.message || "If an account matches, your password reset request was sent to the Admin.", "info");
  } catch {
    showNotice("Password reset request could not be sent. Please contact the Main Admin.", "warning");
  }
});
$("#cancelRegistration")?.addEventListener("click", closeRegistration);
$("#submitRegistration")?.addEventListener("click", submitRegistration);
$("#trialDailyContinue")?.addEventListener("click", dismissTrialDailyPrompt);
$("#trialDailySignIn")?.addEventListener("click", () => { dismissTrialDailyPrompt(); openAdminLogin(); });
$("#trialDailyCreateAccount")?.addEventListener("click", () => { dismissTrialDailyPrompt(); openRegistration(); });
$("#trialExpiredClose")?.addEventListener("click", () => $("#trialExpiredOverlay")?.classList.add("hidden"));
$("#trialExpiredSignIn")?.addEventListener("click", () => { $("#trialExpiredOverlay")?.classList.add("hidden"); openAdminLogin(); });
$("#trialExpiredCreateAccount")?.addEventListener("click", () => { $("#trialExpiredOverlay")?.classList.add("hidden"); openRegistration(); });
$("#cancelAdminLogin")?.addEventListener("click", () => $("#adminLoginOverlay").classList.add("hidden"));
$("#cancelAccessRestricted")?.addEventListener("click", () => $("#accessRestrictedOverlay").classList.add("hidden"));
$("#guestLockedClose")?.addEventListener("click", () => $("#guestLockedOverlay").classList.add("hidden"));
$("#guestLockedSignIn")?.addEventListener("click", () => { $("#guestLockedOverlay").classList.add("hidden"); openAdminLogin(); });
$("#guestLockedRegister")?.addEventListener("click", () => { $("#guestLockedOverlay").classList.add("hidden"); openRegistration(); });
$("#adminPanelNav")?.addEventListener("click", (event) => {
  if (!state.authenticated || isFreeUser()) {
    event.preventDefault();
    showGuestLockedPrompt(isFreeUser());
  }
});
$("#cancelAccessDenied")?.addEventListener("click", () => $("#accessDeniedOverlay").classList.add("hidden"));
$("#submitAccessRequestBtn")?.addEventListener("click", submitAccessRequest);
$("#accessRequestsRefreshBtn")?.addEventListener("click", loadAccessRequestsAdmin);
$("#validityCloseBtn")?.addEventListener("click", hideValidityExpiredPopup);
$("#validityRequestRecoveryBtn")?.addEventListener("click", requestAccountRecovery);
$("#goToLoginFromRestricted")?.addEventListener("click", () => {
  $("#accessRestrictedOverlay").classList.add("hidden");
  openAdminLogin();
});
$("#adminLoginPassword")?.addEventListener("keydown", (event) => {
  if (event.key === "Enter") $("#adminLoginPassword").focus();
});
$("#adminLoginUsername")?.addEventListener("keydown", (event) => {
  if (event.key === "Enter") confirmAdminLogin();
});
// Saved-password protection (1.0.73): a prefilled saved password
// (Remember Me) must not be revealable. The eye stays hidden while
// the field holds the untouched saved value; once the user types or
// edits (clearing and retyping counts), the eye becomes available.
function protectSavedPassword(input) {
  if (!input) return;
  const button = document.querySelector(`.toggle-password[data-password-target="${input.id}"]`);
  if (!input.value) {
    delete input.dataset.savedPrefill;
    if (button) { button.classList.remove("saved-hidden"); button.disabled = false; }
    return;
  }
  input.dataset.savedPrefill = "1";
  input.type = "password";
  if (button) {
    button.classList.add("saved-hidden");
    button.classList.remove("showing");
    button.disabled = true;
    button.title = "Show password";
    button.setAttribute("aria-label", "Show password");
  }
  if (!input.dataset.savedPrefillWatched) {
    input.dataset.savedPrefillWatched = "1";
    input.addEventListener("input", () => {
      if (!input.dataset.savedPrefill) return;
      delete input.dataset.savedPrefill;
      const btn = document.querySelector(`.toggle-password[data-password-target="${input.id}"]`);
      if (btn) { btn.classList.remove("saved-hidden"); btn.disabled = false; }
    });
  }
}
$$(".toggle-password").forEach((button) => button.addEventListener("click", () => {
  const input = document.getElementById(button.dataset.passwordTarget);
  if (!input || input.dataset.savedPrefill) return;
  const showing = input.type === "text";
  input.type = showing ? "password" : "text";
  button.classList.toggle("showing", !showing);
  button.title = showing ? "Show password" : "Hide password";
  button.setAttribute("aria-label", button.title);
  input.focus();
}));
$("#setAdminPassword")?.addEventListener("click", async () => {
  const password = $("#newAdminPassword").value;
  const confirmation = $("#confirmAdminPassword").value;
  if (password !== confirmation) {
    showNotice("Password confirmation does not match.", "warning");
    return;
  }
  const result = await window.erp.setAdminPassword({
    targetUsername: $("#passwordAdminAccount").value,
    password,
  });
  showNotice(result.message, result.ok ? "success" : "warning");
  if (!result.ok) return;
  state.authenticated = true;
  $("#newAdminPassword").value = "";
  $("#confirmAdminPassword").value = "";
  await refreshAccess();
});

$("#moduleAccessScopeType")?.addEventListener("change", renderAdminPanels);
$("#moduleAccessDepartment")?.addEventListener("change", renderAdminPanels);
$("#moduleAccessUser")?.addEventListener("change", renderAdminPanels);
$("#moduleGrantsUser")?.addEventListener("change", renderAdminPanels);
$("#validityDuration")?.addEventListener("change", () => {
  $("#validityCustomDateField")?.classList.toggle("hidden", $("#validityDuration").value !== "custom");
});
$("#validityRenewBtn")?.addEventListener("click", async () => {
  const employeeId = $("#validityUserSelect")?.value;
  if (!employeeId) { showNotice("Choose a user first.", "warning"); return; }
  const duration = $("#validityDuration")?.value || "3";
  const body = duration === "custom"
    ? { employeeId, customDate: $("#validityCustomDate")?.value }
    : { employeeId, months: Number(duration) };
  const result = await window.erp.adminPanelApi("users/renew", "POST", body);
  showNotice(result.ok
    ? `Account renewed for ${employeeId} until ${formatDate(result.user?.validUntil)}.`
    : (result.message || "Account could not be renewed."), result.ok ? "success" : "warning");
  if (result.ok) loadAdminPanels(true);
});
$("#tempPasswordIssueBtn")?.addEventListener("click", async () => {
  const employeeId = $("#tempPasswordUser")?.value;
  if (!employeeId) { showNotice("Choose a user first.", "warning"); return; }
  const result = await window.erp.adminPanelApi("users/reset-password", "POST", { employeeId });
  const note = $("#tempPasswordResult");
  if (result.ok) {
    if (note) note.textContent = `Temporary password for ${employeeId} (shown once, valid 24 hours): ${result.tempPassword} — give it to the user directly. They must change it at next sign-in.`;
    showNotice("Temporary password issued.", "success");
  } else {
    showNotice(result.message || "Temporary password could not be issued.", "warning");
  }
});
$("#changeOwnPassword")?.addEventListener("click", async () => {
  const currentPassword = $("#currentOwnPassword").value;
  const newPassword = $("#newOwnPassword").value;
  const confirmation = $("#confirmOwnPassword").value;
  if (newPassword !== confirmation) {
    showNotice("New password confirmation does not match.", "warning");
    return;
  }
  const result = await window.erp.changeOwnPassword({ currentPassword, newPassword });
  showNotice(result.message, result.ok ? "success" : "warning");
  if (!result.ok) return;
  ["currentOwnPassword", "newOwnPassword", "confirmOwnPassword"].forEach((id) => {
    $(`#${id}`).value = "";
  });
});
// Header profile dropdown (1.0.24, web parity batch 1): same as desktop —
// the name (left) and the avatar (right) open the same dropdown; it closes
// on outside click, Escape, or after choosing an action. The web dropdown
// holds account info, Change Photo (1.0.63 — browser file picker,
// photo kept in this browser's localStorage, like the desktop photo
// is kept on that computer), Message sound, Support (Messages with
// the Main Admin, 1.0.61) and Sign In / Logout.
async function selectProfilePhoto() {
  const result = await window.erp.chooseProfileImage();
  if (result.canceled) return;
  if (!result.ok) { showNotice(result.message, "warning"); return; }
  state.profileImageDataUrl = result.imageDataUrl;
  state.profileImageUpdatedAt = new Date().toISOString();
  state.profileImagesByUser[state.access.username] = result.imageDataUrl;
  renderProfileImage();
  // 1.0.107: profile photo change also updates the Knitting Team photo
  // (same Employee ID) so it shows everywhere for every user.
  const synced = await syncProfilePhotoToManpower(result.imageDataUrl).catch(() => null);
  if (synced?.ok) {
    showNotice("Your profile photo was updated everywhere (profile + Knitting Team).", "success");
  } else {
    showNotice("Profile photo updated on this computer, but the Knitting Team photo could not be updated"
      + (synced?.message ? `: ${synced.message}` : "") + ".", "warning");
  }
}
function toggleHeaderProfileDropdown(show) {
  const drop = $("#headerProfileDropdown");
  const btn = $("#headerProfileBtn");
  const nameBtn = $("#headerProfileNameBtn");
  if (!drop || !btn) return;
  const willShow = typeof show === "boolean" ? show : drop.classList.contains("hidden");
  drop.classList.toggle("hidden", !willShow);
  btn.setAttribute("aria-expanded", String(willShow));
  nameBtn?.setAttribute("aria-expanded", String(willShow));
}
$("#headerProfileBtn")?.addEventListener("click", (e) => {
  e.stopPropagation();
  toggleHeaderProfileDropdown();
});
$("#headerProfileNameBtn")?.addEventListener("click", (e) => {
  e.stopPropagation();
  toggleHeaderProfileDropdown();
});
document.addEventListener("click", (e) => {
  if (!e.target.closest("#headerProfile")) toggleHeaderProfileDropdown(false);
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") toggleHeaderProfileDropdown(false);
});
async function performLogoutAndSwitchUser() {
  // Logout must never transition into the sign-in flow. The user can choose
  // Sign In / Create Account afterward from Guest mode.
  state.logoutCompletedAt = Date.now();
  $("#adminLoginOverlay")?.classList.add("hidden");
  state.authenticated = false;
  state.access = {
    username: "",
    role: "guest",
    fullName: "Guest User",
    employeeId: "",
    designation: "",
    departments: [],
    permissions: ["view"],
    filePermissions: ["productionCalculation", "ydStripeCalculator", "fleeceCalculation"],
  };
  // Sign-out must not leave company data on screen or in memory
  // (1.0.65 sign-out bypass fix): drop every private snapshot,
  // module state, message and department file before rendering the
  // guest view. Visible Reviews are public and reload on demand.
  state.snapshot = { materials: [], summary: [], diaWiseSummary: [], diaWiseTotals: {}, zSummary: [], zSummaryMeta: null, finishType: [], sources: {}, updatedAt: null };
  state.codeRequirementPreview = { rows: [], file: "", sheetName: "" };
  state.departmentFiles = [];
  state.departmentStatuses = {};
  state.departments = [];
  state.sapAssistant = null;
  state.manpower = null;
  state.manpowerPerson = null;
  state.machineProfile = null;
  state.machineProfileDetail = null;
  state.userMessagesUsers = [];
  state.userMessagesConversations = [];
  state.userMessagesGroups = [];
  state.userMessagesThread = [];
  state.userMessagesTotalUnread = 0;
  state.reviewsData = null;
  state.filteredMaterials = [];
  state.filteredSummary = [];
  state.filteredDiaWiseSummary = [];
  state.filteredFinishType = [];
  state.profileImageDataUrl = "";
  state.moduleAccess = {};
  state.lockedModules = [];
  state.validity = null;
  state.validityPopupShown = false;
  state.logoutCompletedAt = Date.now();
  renderAccess();
  refreshUserMessagesBadge().catch(() => {});
  refreshGuestTrialUi(true);
  changeView("productionCalculation");
  $("#adminLoginOverlay")?.classList.add("hidden");
  showNotice("Signed out successfully. You are now using Guest mode.", "success");
  if (window.erp && typeof window.erp.logout === "function") {
    window.erp.logout()
      .then(() => refreshSnapshot())
      .catch((err) => console.warn("Background logout error:", err));
  }
}

$("#logoutUser")?.addEventListener("click", async (event) => {
  event?.stopPropagation();
  event?.stopImmediatePropagation();
  event?.preventDefault();
  toggleHeaderProfileDropdown(false);
  if (state.authenticated) {
    const logoutButton = $("#logoutUser");
    logoutButton.disabled = true;
    logoutButton.textContent = "Logging out...";
    try {
      await performLogoutAndSwitchUser();
    } finally {
      logoutButton.disabled = false;
    }
  } else {
    openAdminLogin();
  }
});

$("#downloadCodeRequirement")?.addEventListener("click", () => downloadResource("codeRequirement"));
$("#uploadRoutingMaster")?.addEventListener("click", async () => {
  const button = $("#uploadRoutingMaster");
  button.disabled = true;
  button.textContent = "Uploading...";
  try {
    const result = await window.erp.uploadRoutingMaster();
    if (result.canceled) return;
    showNotice(result.message, result.ok ? "success" : "warning");
    if (result.state) {
      state.routing = result.state;
      renderRoutingState();
    }
  } finally {
    button.disabled = false;
    button.textContent = "Replace ROUTING Master";
  }
});
$("#uploadZkngMaster")?.addEventListener("click", async () => {
  const button = $("#uploadZkngMaster");
  button.disabled = true;
  button.textContent = "Uploading...";
  try {
    const result = await window.erp.uploadZkngMaster();
    if (result.canceled) return;
    showNotice(result.message, result.ok ? "success" : "warning");
    if (result.state) { state.zkng = result.state; renderZkngState(); }
  } catch (error) {
    showNotice(`ZKNG Master upload failed: ${error.message}`, "warning");
  } finally {
    button.disabled = false;
    button.textContent = "Replace ZKNG Master";
  }
});
function showProcessingOverlay(title = "Processing File…", text = "File is processing, please wait…") {
  const overlay = $("#fileProcessingOverlay");
  if (!overlay) return;
  if ($("#processingOverlayTitle")) $("#processingOverlayTitle").textContent = title;
  if ($("#processingOverlayText")) $("#processingOverlayText").textContent = text;
  overlay.classList.remove("hidden");
}

function hideProcessingOverlay() {
  const overlay = $("#fileProcessingOverlay");
  if (!overlay) return;
  overlay.classList.add("hidden");
}

$("#importRoutingMaterial")?.addEventListener("click", async () => {
  const button = $("#importRoutingMaterial");
  button.disabled = true;
  button.innerHTML = '<span class="spinner-icon"></span> Processing...';
  showProcessingOverlay("Processing ROUTING Material File", "File is processing, please wait…");
  try {
    const result = await window.erp.importRoutingMaterial();
    hideProcessingOverlay();
    if (result.canceled) return;
    if (result.ok) window.erp.recordUsage({ action: "import", module: "ROUTING Material Import", moduleId: "routingUploadFormat", seconds: 0, file: result.state.materialFile || "", detail: result.message }).catch(() => {});
    showNotice(result.message, result.ok && !result.state?.unmatchedRows ? "success" : "warning");
    if (result.state) {
      state.routing = result.state;
      renderRoutingState();
    }
  } catch (error) {
    hideProcessingOverlay();
    showNotice(`Material import failed: ${error.message}`, "warning");
  } finally {
    hideProcessingOverlay();
    button.innerHTML = "Select & Process File";
    button.disabled = false;
  }
});
$("#importZkngMaterial")?.addEventListener("click", async () => {
  const button = $("#importZkngMaterial");
  button.disabled = true;
  button.innerHTML = '<span class="spinner-icon"></span> Processing...';
  showProcessingOverlay("Processing ZKNG Material File", "File is processing, please wait…");
  try {
    const result = await window.erp.importZkngMaterial();
    hideProcessingOverlay();
    if (result.canceled) return;
    if (result.ok) window.erp.recordUsage({ action: "import", module: "ZKNG Material Import", moduleId: "zkngMaterialUpload", seconds: 0, file: result.state.materialFile || "", detail: result.message }).catch(() => {});
    showNotice(result.message, result.ok && !result.state?.unmatchedRows ? "success" : "warning");
    if (result.state) { state.zkng = result.state; renderZkngState(); }
  } catch (error) {
    hideProcessingOverlay();
    showNotice(`ZKNG Material import failed: ${error.message}`, "warning");
  } finally {
    hideProcessingOverlay();
    button.innerHTML = "Select & Process File";
    button.disabled = false;
  }
});
$("#downloadRoutingReady")?.addEventListener("click", async () => {
  const button = $("#downloadRoutingReady");
  button.disabled = true;
  try {
    const result = await window.erp.downloadRoutingReady();
    showNotice(result.message, result.ok ? "success" : "warning");
    if (result.ok) {
      state.lastDownloadedFile = result.path;
      window.erp.recordUsage({ module: "ROUTING Ready File Download", seconds: 0, file: result.path.split(/[\\/]/).pop() }).catch(() => {});
      $("#downloadedFileName").textContent = result.path.split(/[\\/]/).pop();
      $("#downloadComplete").classList.remove("hidden");
    }
  } finally {
    button.disabled = !state.routing?.ready;
  }
});
async function downloadZkngFiles(includeRouting) {
  const button = includeRouting ? $("#downloadBothReady") : $("#downloadZkngReady");
  button.disabled = true;
  button.classList.add("processing");
  try {
    const result = await window.erp.downloadZkngReady(includeRouting);
    showNotice(result.message, result.ok ? "success" : "warning");
    if (result.ok) {
      state.lastDownloadedFile = result.path;
      $("#downloadedFileName").textContent = (result.paths || [result.path]).map((file) => file.split(/[\\/]/).pop()).join(" + ");
      $("#downloadComplete").classList.remove("hidden");
      window.erp.recordUsage({ module: includeRouting ? "Material + ROUTING Ready Download" : "ZKNG Material Ready Download", seconds: 0, file: $("#downloadedFileName").textContent }).catch(() => {});
    }
  } catch (error) {
    showNotice(`Ready file download failed: ${error.message}`, "warning");
  } finally {
    button.classList.remove("processing");
    button.disabled = includeRouting ? !(state.zkng?.materialReady && state.zkng?.ready) : !state.zkng?.materialReady;
  }
}
$("#downloadZkngReady")?.addEventListener("click", () => downloadZkngFiles(false));
$("#downloadBothReady")?.addEventListener("click", () => downloadZkngFiles(true));
$("#clearRoutingMaterial")?.addEventListener("click", async () => {
  if (!window.confirm("Reset the previous Material Code input and ROUTING Ready file?")) return;
  const button = $("#clearRoutingMaterial");
  button.disabled = true;
  button.textContent = "Removing...";
  try {
    const result = await window.erp.clearRoutingSession("routing");
    showNotice(result.message, result.ok ? "success" : "warning");
    if (result.ok && result.state) {
      state.routing = result.state;
      renderRoutingState();
    }
  } catch (error) {
    showNotice(`Previous ROUTING file could not be removed: ${error.message}`, "warning");
  } finally {
    button.textContent = "Reset Input";
    button.disabled = !state.routing?.canImport || !state.routing?.materialFile;
  }
});
$("#clearZkngMaterial")?.addEventListener("click", async () => {
  const button = $("#clearZkngMaterial");
  button.disabled = true;
  button.textContent = "Resetting...";
  try {
    const result = await window.erp.clearRoutingSession("zkng");
    showNotice(result.message, result.ok ? "success" : "warning");
    if (result.state) { state.zkng = result.state; renderZkngState(); }
  } catch (error) {
    showNotice(`ZKNG input could not be reset: ${error.message}`, "warning");
  } finally {
    button.textContent = "Reset Input";
    button.disabled = !state.zkng?.canImport || !state.zkng?.materialFile;
  }
});
$("#uploadLsmwBomMaster")?.addEventListener("click", async () => {
  if (typeof window.erp.uploadLsmwBomMaster === "function") {
    const result = await window.erp.uploadLsmwBomMaster();
    if (result.state) { state.lsmwBom = result.state; renderLsmwBomState(); }
    showNotice(result.message, result.ok ? "success" : "warning");
  }
});
$("#importLsmwBomMaterial")?.addEventListener("click", async () => {
  const button = $("#importLsmwBomMaterial");
  button.disabled = true;
  button.innerHTML = '<span class="spinner-icon"></span> Processing...';
  showProcessingOverlay("Processing LSMW BOM Material File", "File is processing, please wait…");
  try {
    if (typeof window.erp.importLsmwBomMaterial === "function") {
      const result = await window.erp.importLsmwBomMaterial();
      hideProcessingOverlay();
      if (result.canceled) return;
      if (result.ok) window.erp.recordUsage({ action: "import", module: "LSMW BOM Import", moduleId: "lsmwBomUpload", seconds: 0, file: result.state.materialFile || "", detail: result.message }).catch(() => {});
      showNotice(result.message, result.ok ? "success" : "warning");
      if (result.state) { state.lsmwBom = result.state; renderLsmwBomState(); }
    } else {
      hideProcessingOverlay();
      showNotice("BOM file processing ready.", "info");
    }
  } catch (error) {
    hideProcessingOverlay();
    showNotice(`BOM import failed: ${error.message}`, "warning");
  } finally {
    hideProcessingOverlay();
    button.innerHTML = "Select & Process File";
    button.disabled = false;
  }
});
async function handleLsmwBomDownload(fileType) {
  if (typeof window.erp.downloadLsmwBomReady === "function") {
    const result = await window.erp.downloadLsmwBomReady(fileType);
    showNotice(result.message, result.ok ? "success" : "warning");
    if (result.ok) {
      state.lastDownloadedFile = result.path;
      $("#downloadedFileName").textContent = (result.paths || [result.path]).map((f) => f.split(/[\\/]/).pop()).join(" + ");
      $("#downloadComplete").classList.remove("hidden");
      window.erp.recordUsage({ module: "LSMW BOM Ready File Download", moduleId: "lsmwBomUpload", seconds: 0, file: $("#downloadedFileName").textContent }).catch(() => {});
    }
  }
}
$("#downloadAllLsmwBom")?.addEventListener("click", () => handleLsmwBomDownload("all"));
$("#downloadHeaderBomXlsx")?.addEventListener("click", () => handleLsmwBomDownload("Header_BOM.xlsx"));
$("#downloadHeaderBomTxt")?.addEventListener("click", () => handleLsmwBomDownload("Header_BOM.txt"));
$("#downloadItemBomXlsx")?.addEventListener("click", () => handleLsmwBomDownload("Item_BOM.xlsx"));
$("#downloadItemBomTxt")?.addEventListener("click", () => handleLsmwBomDownload("Item_BOM.txt"));
$("#clearLsmwBomMaterial")?.addEventListener("click", async () => {
  if (typeof window.erp.clearLsmwBomSession === "function") {
    const result = await window.erp.clearLsmwBomSession();
    if (result.state) { state.lsmwBom = result.state; renderLsmwBomState(); }
    showNotice(result.message, result.ok ? "success" : "warning");
  }
});
$("#uploadYarnMaster")?.addEventListener("click", async () => {
  const button = $("#uploadYarnMaster");
  button.disabled = true;
  showProcessingOverlay("Uploading Yarn Master", "Validating the Yarn master file, please wait…");
  try {
    if (typeof window.erp.uploadYarnMaster === "function") {
      const result = await window.erp.uploadYarnMaster();
      hideProcessingOverlay();
      if (result.canceled) return;
      showNotice(result.message, result.ok ? "success" : "warning");
      if (result.ok) {
        window.erp.recordUsage({ action: "upload", module: "BOM Check", moduleId: "bomCheck", seconds: 0, file: "Yarn for BOM Check.xlsx", detail: result.message }).catch(() => {});
        await refreshBomCheckState();
      } else if (result.state) {
        state.bomCheck = result.state; renderBomCheckState();
      }
    } else {
      hideProcessingOverlay();
      showNotice("Yarn master upload is not available.", "warning");
    }
  } catch (error) {
    hideProcessingOverlay();
    showNotice(`Yarn master upload failed: ${error.message}`, "warning");
  } finally {
    hideProcessingOverlay();
    button.disabled = false;
  }
});
$("#uploadBomFileV2")?.addEventListener("click", async () => {
  const button = $("#uploadBomFileV2");
  button.disabled = true;
  button.textContent = "Selecting...";
  showProcessingOverlay("Reading BOM File", "Detecting columns and reading the BOM file, please wait…");
  try {
    if (typeof window.erp.uploadBomFileV2 === "function") {
      const result = await window.erp.uploadBomFileV2();
      hideProcessingOverlay();
      if (result.canceled) return;
      showNotice(result.message, result.ok ? "success" : "warning");
      if (result.state) { state.bomCheck = result.state; renderBomCheckState(); }
      if (result.ok) window.erp.recordUsage({ action: "import", module: "BOM Check", moduleId: "bomCheck", seconds: 0, file: result.state?.bom?.file || "", detail: result.message }).catch(() => {});
    } else {
      hideProcessingOverlay();
      showNotice("BOM file upload is not available.", "warning");
    }
  } catch (error) {
    hideProcessingOverlay();
    showNotice(`BOM file upload failed: ${error.message}`, "warning");
  } finally {
    hideProcessingOverlay();
    button.textContent = "Select BOM File";
    button.disabled = false;
  }
});
async function handleBomCheckV2Run(kind) {
  const button = $(kind === "recheck" ? "#recheckBomCheckV2" : "#runBomCheckV2");
  if (button) { button.disabled = true; button.textContent = kind === "recheck" ? "Rechecking..." : "Checking..."; }
  showProcessingOverlay(kind === "recheck" ? "Rechecking BOM" : "Running BOM Check", "Checking every BOM row against the current masters, please wait…");
  try {
    const fn = kind === "recheck" ? window.erp.recheckBomCheckV2 : window.erp.runBomCheckV2;
    if (typeof fn === "function") {
      const result = await fn();
      hideProcessingOverlay();
      showNotice(result.message, result.ok ? "success" : "warning");
      if (result.ok && result.run) {
        window.erp.recordUsage({ action: "check", module: "BOM Check", moduleId: "bomCheck", seconds: 0, file: result.run.bomFile || "", detail: result.message }).catch(() => {});
      }
      await refreshBomCheckState();
    } else {
      hideProcessingOverlay();
      showNotice("BOM Check is not available.", "warning");
    }
  } catch (error) {
    hideProcessingOverlay();
    showNotice(`BOM Check failed: ${error.message}`, "warning");
  } finally {
    hideProcessingOverlay();
    if (button) button.textContent = kind === "recheck" ? "Recheck BOM" : "Check BOM";
    renderBomCheckState();
  }
}
$("#runBomCheckV2")?.addEventListener("click", () => handleBomCheckV2Run("check"));
$("#recheckBomCheckV2")?.addEventListener("click", () => handleBomCheckV2Run("recheck"));

// New Batch Check: clear the current BOM file and its last result, then
// take the user to Step 3 and open the file picker for the next batch.
// The yarn master, fabric master and check history are kept.
async function startNewBomCheckBatch() {
  const buttons = ["#newBomCheckBatch", "#newBomCheckBatchResult"].map((selector) => $(selector)).filter(Boolean);
  buttons.forEach((button) => { button.disabled = true; });
  try {
    if (typeof window.erp.clearBomCheckV2Batch === "function") {
      const result = await window.erp.clearBomCheckV2Batch();
      if (result.state) { state.bomCheck = result.state; renderBomCheckState(); }
      showNotice(result.message, result.ok ? "success" : "warning");
      if (!result.ok) return;
    } else {
      showNotice("New batch check is not available.", "warning");
      return;
    }
  } catch (error) {
    showNotice(`Could not start a new batch: ${error.message}`, "warning");
    return;
  } finally {
    buttons.forEach((button) => { button.disabled = false; });
  }
  const step3 = $("#uploadBomFileV2");
  if (step3) {
    step3.scrollIntoView({ behavior: "smooth", block: "center" });
    step3.focus();
    step3.click();
  }
}
$("#newBomCheckBatch")?.addEventListener("click", startNewBomCheckBatch);
$("#newBomCheckBatchResult")?.addEventListener("click", startNewBomCheckBatch);
$("#downloadBomCheckV2Report")?.addEventListener("click", async () => {
  if (typeof window.erp.downloadBomCheckV2Report === "function") {
    const result = await window.erp.downloadBomCheckV2Report();
    showNotice(result.message, result.ok ? "success" : "warning");
    if (result.ok) {
      state.lastDownloadedFile = result.path;
      $("#downloadedFileName").textContent = result.path.split(/[\\/]/).pop();
      $("#downloadComplete").classList.remove("hidden");
      window.erp.recordUsage({ module: "BOM Check Result Download", moduleId: "bomCheck", seconds: 0, file: $("#downloadedFileName").textContent }).catch(() => {});
    }
  }
});
$("#uploadCharacteristicsMaster")?.addEventListener("click", async () => {
  if (typeof window.erp.uploadCharacteristicsMaster === "function") {
    const result = await window.erp.uploadCharacteristicsMaster();
    if (result.state) { state.characteristics = result.state; renderCharacteristicsState(); }
    showNotice(result.message, result.ok ? "success" : "warning");
  }
});
$("#importCharacteristicsMaterial")?.addEventListener("click", async () => {
  const button = $("#importCharacteristicsMaterial");
  button.disabled = true;
  button.innerHTML = '<span class="spinner-icon"></span> Processing...';
  showProcessingOverlay("Processing Characteristics Material File", "File is processing, please wait…");
  try {
    if (typeof window.erp.importCharacteristicsMaterial === "function") {
      const result = await window.erp.importCharacteristicsMaterial();
      hideProcessingOverlay();
      if (result.canceled) return;
      if (result.ok) window.erp.recordUsage({ action: "import", module: "Characteristics Import", moduleId: "characteristicsUpload", seconds: 0, file: result.state.materialFile || "", detail: result.message }).catch(() => {});
      showNotice(result.message, result.ok ? "success" : "warning");
      if (result.state) { state.characteristics = result.state; renderCharacteristicsState(); }
    }
  } catch (error) {
    hideProcessingOverlay();
    showNotice(`Characteristics import failed: ${error.message}`, "warning");
  } finally {
    hideProcessingOverlay();
    button.innerHTML = "Select & Process File";
    button.disabled = false;
  }
});
$("#downloadCharacteristicsReady")?.addEventListener("click", async () => {
  if (typeof window.erp.downloadCharacteristicsReady === "function") {
    const result = await window.erp.downloadCharacteristicsReady();
    showNotice(result.message, result.ok ? "success" : "warning");
    if (result.ok) {
      state.lastDownloadedFile = result.path;
      window.erp.recordUsage({ module: "Characteristics Ready File Download", seconds: 0, file: result.path.split(/[\\/]/).pop() }).catch(() => {});
      $("#downloadedFileName").textContent = result.path.split(/[\\/]/).pop();
      $("#downloadComplete").classList.remove("hidden");
    }
  }
});

// SAP Assistant (1.0.26): upload merges new rows into the session master;
// search filters the current sheet (debounced, server-side); the pager
// moves one page at a time. Upload needs the admin sign-in (the erp layer
// enforces it); view/download need sign-in + module access (1.0.65).
$("#uploadSapAssistantFile")?.addEventListener("click", async () => {
  if (typeof window.erp.uploadSapAssistantFile !== "function") return;
  const button = $("#uploadSapAssistantFile");
  button.disabled = true;
  showProcessingOverlay("Merging SAP Assistant File", "New rows are being merged, please wait…");
  try {
    const result = await window.erp.uploadSapAssistantFile();
    hideProcessingOverlay();
    if (result.canceled) return;
    showNotice(result.message, result.ok ? "success" : "warning");
    if (result.ok) {
      if (result.result) {
        const t = result.result.totals || {};
        const resultEl = $("#sapUploadResult");
        if (resultEl) {
          resultEl.classList.remove("hidden");
          resultEl.innerHTML = `<b>Merge complete</b><span>${Number(t.added || 0).toLocaleString()} new · ${Number(t.updated || 0).toLocaleString()} updated · ${Number(t.unchanged || 0).toLocaleString()} unchanged · ${Number(t.skipped || 0).toLocaleString()} skipped</span>`;
        }
      }
      await refreshSapAssistantState();
    }
  } catch (error) {
    hideProcessingOverlay();
    showNotice(`SAP Assistant upload failed: ${error.message}`, "warning");
  } finally {
    hideProcessingOverlay();
    button.disabled = false;
  }
});
$("#downloadSapAssistantMaster")?.addEventListener("click", async () => {
  if (typeof window.erp.downloadSapAssistantMaster === "function") {
    const result = await window.erp.downloadSapAssistantMaster();
    showNotice(result.message, result.ok ? "success" : "warning");
    if (result.ok) {
      state.lastDownloadedFile = result.path;
      $("#downloadedFileName").textContent = result.path.split(/[\\/]/).pop();
      $("#downloadComplete").classList.remove("hidden");
    }
  }
});
let sapSearchTimer = null;
$("#sapSearch")?.addEventListener("input", () => {
  clearTimeout(sapSearchTimer);
  sapSearchTimer = setTimeout(() => {
    state.sapAssistantSheet.query = $("#sapSearch").value.trim();
    state.sapAssistantSheet.page = 1;
    loadSapAssistantSheet();
  }, 250);
});
$("#sapPrevPage")?.addEventListener("click", () => {
  if (state.sapAssistantSheet.page > 1) {
    state.sapAssistantSheet.page -= 1;
    loadSapAssistantSheet();
  }
});
$("#sapNextPage")?.addEventListener("click", () => {
  const data = state.sapAssistantSheet.data;
  if (data && state.sapAssistantSheet.page < data.pageCount) {
    state.sapAssistantSheet.page += 1;
    loadSapAssistantSheet();
  }
});

// Knitting Team (1.0.29, web): upload merges into the session (admin only);
// search filters (debounced); filter-table rows, tree nodes and people
// rows drill down through event delegation on the section. The web has
// NO salary anywhere — nothing to hide here.
$("#uploadManpowerFile")?.addEventListener("click", async () => {
  if (typeof window.erp.uploadManpowerFile !== "function") return;
  const button = $("#uploadManpowerFile");
  button.disabled = true;
  showProcessingOverlay("Merging Knitting Team File", "New rows are being merged, please wait…");
  try {
    const result = await window.erp.uploadManpowerFile();
    hideProcessingOverlay();
    if (result.canceled) return;
    showNotice(result.message, result.ok ? "success" : "warning");
    if (result.ok) await refreshManpowerState();
  } catch (error) {
    hideProcessingOverlay();
    showNotice(`Knitting Team upload failed: ${error.message}`, "warning");
  } finally {
    hideProcessingOverlay();
    button.disabled = false;
  }
});
$("#downloadManpowerMaster")?.addEventListener("click", async () => {
  if (typeof window.erp.downloadManpowerMaster === "function") {
    const result = await window.erp.downloadManpowerMaster();
    showNotice(result.message, result.ok ? "success" : "warning");
    if (result.ok) {
      state.lastDownloadedFile = result.path;
      $("#downloadedFileName").textContent = result.path.split(/[\\/]/).pop();
      $("#downloadComplete").classList.remove("hidden");
    }
  }
});
let manpowerSearchTimer = null;
$("#manpowerSearch")?.addEventListener("input", () => {
  clearTimeout(manpowerSearchTimer);
  manpowerSearchTimer = setTimeout(() => {
    state.manpowerPeople.query = $("#manpowerSearch").value.trim();
    state.manpowerPeople.page = 1;
    loadManpowerPeople();
  }, 250);
});
$("#manpowerFloor")?.addEventListener("change", () => {
  const value = $("#manpowerFloor").value || "";
  const scope = state.manpowerScope || null;
  // The Floor dropdown is the dashboard scope too: picking a floor
  // scopes to it (same as clicking the Floor-wise row); clearing it
  // steps back to the department scope, or to all people.
  if (value) {
    const tree = state.manpower?.agg?.byDepartmentFloor || [];
    const dept = tree.find((d) => (d.floors || []).some((fl) => fl.key === value))?.department || "";
    state.manpowerScope = { ...(scope || {}), department: dept, floor: value };
  } else if (scope) {
    const next = { ...scope, floor: "" };
    state.manpowerScope = (!next.department && !next.designation && !next.supervisor && !next.shift) ? null : next;
  }
  state.manpowerPeople.page = 1;
  refreshManpowerState();
});
[["#manpowerFilterDepartment", "department"], ["#manpowerFilterTeam", "group"], ["#manpowerFilterDesignation", "designation"], ["#manpowerFilterWorkLocation", "workLocation"], ["#manpowerFilterShift", "shift"]].forEach(([sel, key]) => {
  $(sel)?.addEventListener("change", () => {
    state.manpowerFilters = { ...(state.manpowerFilters || {}), [key]: $(sel).value || "" };
    state.manpowerPeople.page = 1;
    loadManpowerPeople();
  });
});
$("#manpowerClearFilter")?.addEventListener("click", () => {
  const s = $("#manpowerSearch");
  if (s) s.value = "";
  const f = $("#manpowerFloor");
  if (f) f.value = "";
  state.manpowerPeople.query = "";
  state.manpowerFilters = {};
  ["#manpowerFilterDepartment", "#manpowerFilterTeam", "#manpowerFilterDesignation", "#manpowerFilterWorkLocation", "#manpowerFilterShift"].forEach((sel) => { const el = $(sel); if (el) el.value = ""; });
  state.manpowerScope = null;
  state.manpowerPeople.page = 1;
  refreshManpowerState();
  s?.focus();
});
$("#manpowerPrevPage")?.addEventListener("click", () => {
  if (state.manpowerPeople.page > 1) {
    state.manpowerPeople.page -= 1;
    loadManpowerPeople();
  }
});
$("#manpowerNextPage")?.addEventListener("click", () => {
  const data = state.manpowerPeople.data;
  if (data && state.manpowerPeople.page < data.pages) {
    state.manpowerPeople.page += 1;
    loadManpowerPeople();
  }
});
$("#manpower")?.addEventListener("click", (event) => {
  const dirTab = event.target.closest("[data-mp-dir-tab]");
  if (dirTab) {
    state.manpowerDirectoryTab = dirTab.dataset.mpDirTab === "floor" ? "floor" : "department";
    renderManpowerDashboard(state.manpower?.agg, state.manpower?.supervisorIds);
    document.getElementById(state.manpowerDirectoryTab === "floor" ? "mpDirFloors" : "mpDirTeams")?.scrollIntoView({ behavior: "smooth", block: "start" });
    return;
  }
  const techSplitBtn = event.target.closest("[data-mp-tech-split]");
  if (techSplitBtn) {
    state.manpowerTechSplit = !state.manpowerTechSplit;
    renderManpowerDashboard(state.manpower?.agg, state.manpower?.supervisorIds);
    if (state.manpowerTechSplit) document.getElementById("mpTechSplit")?.scrollIntoView({ behavior: "smooth", block: "start" });
    return;
  }
  const personBtn = event.target.closest("[data-mp-person]");
  if (personBtn) {
    selectManpowerPerson(personBtn.dataset.mpPerson);
    return;
  }
  // Dashboard scope controls (1.0.47/1.0.48): cards, Floor-wise /
  // Designation-wise / Supervisor-wise rows. data-mp-person above
  // takes precedence for people-list rows and the supervisor link in
  // a person's detail — the Supervisor-wise box itself carries no
  // data-mp-person since 1.0.48, so its rows always scope.
  const scopeEl = event.target.closest("[data-mp-scope]");
  if (scopeEl) {
    try {
      // View Team / View Floor (1.0.115): exclusive — show that team/floor only.
      const exclusive = !!scopeEl.dataset.mpExclusive;
      if (exclusive) { state.manpowerScope = null; state.manpowerFilters = {}; state.manpowerPeople.query = ""; const sq = $("#manpowerSearch"); if (sq) sq.value = ""; state.manpowerPeople.data = null; state.mpScrollMgmt = true; renderManpowerPeople(); }
      applyManpowerScope(JSON.parse(scopeEl.dataset.mpScope || "{}"));
      // Exclusive View Team/View Floor: panel renders at top and scrolls
      // there after load — do not scroll to the table below (that raced
      // and hid the management panel, user 2026-12-17).
      if (!exclusive) document.querySelector("#manpowerTable")?.scrollIntoView({ behavior: "smooth", block: "start" });
    } catch {}
    return;
  }
});
$("#manpower")?.addEventListener("keydown", (event) => {
  if (event.key !== "Enter" && event.key !== " ") return;
  const row = event.target.closest("[data-mp-person]");
  if (row) {
    event.preventDefault();
    row.click();
    return;
  }
  // Summary cards are <article> elements (not buttons), so Enter/Space
  // does not fire a click natively — apply the scope here. Buttons
  // (group links) fire click natively and must NOT be double-applied.
  const scopeEl = event.target.closest("[data-mp-scope]");
  if (scopeEl && scopeEl.tagName !== "BUTTON") {
    event.preventDefault();
    try {
      applyManpowerScope(JSON.parse(scopeEl.dataset.mpScope || "{}"));
    } catch {}
  }
});

// Machine Profile (1.0.33): upload merges into the shared master (desktop)
// / session (web); tabs, filters and search reload the list; dashboard
// cards and group links apply a filter; table rows drill down to the
// detail through event delegation on the section.
$("#uploadMachineProfileFile")?.addEventListener("click", async () => {
  if (typeof window.erp.uploadMachineProfileFile !== "function") return;
  const button = $("#uploadMachineProfileFile");
  button.disabled = true;
  showProcessingOverlay("Merging Machine Profile File", "New rows are being merged, please wait…");
  try {
    const result = await window.erp.uploadMachineProfileFile();
    hideProcessingOverlay();
    if (result.canceled) return;
    showNotice(result.message, result.ok ? "success" : "warning");
    if (result.ok) await refreshMachineProfileState();
  } catch (error) {
    hideProcessingOverlay();
    showNotice(`Machine Profile upload failed: ${error.message}`, "warning");
  } finally {
    hideProcessingOverlay();
    button.disabled = false;
  }
});
$("#downloadMachineProfileMaster")?.addEventListener("click", async () => {
  if (typeof window.erp.downloadMachineProfileMaster === "function") {
    const result = await window.erp.downloadMachineProfileMaster();
    showNotice(result.message, result.ok ? "success" : "warning");
    if (result.ok) {
      state.lastDownloadedFile = result.path;
      $("#downloadedFileName").textContent = result.path.split(/[\\/]/).pop();
      $("#downloadComplete").classList.remove("hidden");
    }
  }
});
$("#addMachineProfileMachine")?.addEventListener("click", () => {
  state.machineProfileDetail = null;
  state.machineProfileForm = { workCenter: null, machine: { department: state.machineProfileList.tab, status: "Active" } };
  renderMachineProfileDetail();
  $("#machineProfileDetail")?.scrollIntoView({ behavior: "smooth", block: "start" });
});
let machineProfileSearchTimer = null;
$("#machineProfileSearch")?.addEventListener("input", () => {
  clearTimeout(machineProfileSearchTimer);
  machineProfileSearchTimer = setTimeout(() => {
    state.machineProfileList.query = $("#machineProfileSearch").value.trim();
    state.machineProfileList.page = 1;
    loadMachineProfileMachines();
  }, 250);
});
$$(".mcp-tab")?.forEach((tab) => tab.addEventListener("click", () => {
  state.machineProfileList.tab = tab.dataset.mcpTab;
  state.machineProfileList.page = 1;
  $$(".mcp-tab").forEach((t) => t.classList.toggle("active", t === tab));
  // Switching tabs clears the dashboard scope (a floor belongs to one
  // department — keeping a stale floor filter would show 0 machines) and
  // the floor select, then re-fetches the global breakdown boxes.
  state.machineProfileScope = null;
  const floorSel = $("#mcpFilterFloor");
  if (floorSel) floorSel.value = "";
  const statusSel = $("#mcpFilterStatus");
  if (statusSel) statusSel.value = "";
  refreshMachineProfileState();
}));
["#mcpFilterType", "#mcpFilterDia", "#mcpFilterBrand", "#mcpFilterModel"].forEach((sel) => {
  $(sel)?.addEventListener("change", () => {
    state.machineProfileList.page = 1;
    loadMachineProfileMachines();
  });
});
// The Status dropdown is the dashboard scope too (like the Floor
// dropdown): picking a status scopes the breakdown boxes to it, combined
// with any department/floor scope; clearing it drops only the status part.
$("#mcpFilterStatus")?.addEventListener("change", () => {
  const value = $("#mcpFilterStatus")?.value || "";
  const scope = state.machineProfileScope || null;
  state.machineProfileScope = (scope?.department || scope?.floor || value)
    ? { department: scope?.department || "", floor: scope?.floor || "", status: value }
    : null;
  state.machineProfileList.page = 1;
  refreshMachineProfileState();
});
// The Floor dropdown is the dashboard scope too: picking a floor scopes
// the breakdown boxes to it (same as clicking the Floor-wise row);
// clearing it steps back to the department scope, or to all machines.
$("#mcpFilterFloor")?.addEventListener("change", () => {
  const value = $("#mcpFilterFloor")?.value || "";
  const scope = state.machineProfileScope || null;
  state.machineProfileScope = value
    ? { department: state.machineProfileList.tab, floor: value, status: scope?.status || "" }
    : (scope?.department || scope?.status ? { department: scope?.department || "", floor: "", status: scope?.status || "" } : null);
  state.machineProfileList.page = 1;
  refreshMachineProfileState();
});
$("#mcpResetFilters")?.addEventListener("click", () => {
  state.machineProfileList.query = "";
  const search = $("#machineProfileSearch");
  if (search) search.value = "";
  ["#mcpFilterType", "#mcpFilterDia", "#mcpFilterBrand", "#mcpFilterModel", "#mcpFilterFloor", "#mcpFilterStatus"].forEach((sel) => { const el = $(sel); if (el) el.value = ""; });
  state.machineProfileScope = null;
  state.machineProfileList.page = 1;
  refreshMachineProfileState();
});
$("#machineProfilePrevPage")?.addEventListener("click", () => {
  if (state.machineProfileList.page > 1) {
    state.machineProfileList.page -= 1;
    loadMachineProfileMachines();
  }
});
$("#machineProfileNextPage")?.addEventListener("click", () => {
  const data = state.machineProfileList.data;
  if (data && state.machineProfileList.page < data.pages) {
    state.machineProfileList.page += 1;
    loadMachineProfileMachines();
  }
});
$("#machineProfile")?.addEventListener("click", (event) => {
  // Floor-wise rows (1.0.45): the same scope mechanism as the cards.
  const scopeEl = event.target.closest("[data-mcp-scope]");
  if (scopeEl) {
    try {
      applyMachineProfileScope(JSON.parse(scopeEl.dataset.mcpScope || "{}"));
    } catch {}
    return;
  }
  // Dashboard cards and group links: a clean filter each time — reset
  // the selects and search first, then apply the clicked filter.
  const filterEl = event.target.closest("[data-mcp-filter]");
  if (filterEl) {
    try {
      const filter = JSON.parse(filterEl.dataset.mcpFilter || "{}");
      // Department / status cards set the dashboard scope (the Floor-wise
      // row highlights with them); the Total card clears it. A status
      // card toggles only the status part of the scope (1.0.46).
      if (filterEl.classList.contains("mcp-card") && (filter.department || filter.status || Object.keys(filter).length === 0)) {
        applyMachineProfileScope(filter.status ? { status: filter.status } : filter.department ? { department: filter.department } : {});
        return;
      }
      state.machineProfileList.query = "";
      const search = $("#machineProfileSearch");
      if (search) search.value = "";
      ["#mcpFilterType", "#mcpFilterDia", "#mcpFilterBrand", "#mcpFilterModel", "#mcpFilterFloor", "#mcpFilterStatus"].forEach((sel) => { const el = $(sel); if (el) el.value = ""; });
      if (filter.department) {
        state.machineProfileList.tab = filter.department;
        $$(".mcp-tab").forEach((t) => t.classList.toggle("active", t.dataset.mcpTab === filter.department));
      }
      const setSelect = (id, value) => { const el = $(id); if (el && value != null) el.value = String(value); };
      setSelect("#mcpFilterType", filter.type);
      setSelect("#mcpFilterDia", filter.dia);
      setSelect("#mcpFilterBrand", filter.brand);
      setSelect("#mcpFilterModel", filter.model);
      setSelect("#mcpFilterFloor", filter.floor);
      setSelect("#mcpFilterStatus", filter.status);
      state.machineProfileList.page = 1;
      // Any other dashboard click clears the scope (its selects were
      // just reset above) and re-fetches the global breakdown boxes.
      state.machineProfileScope = null;
      refreshMachineProfileState();
    } catch {}
    return;
  }
  const attentionBtn = event.target.closest("[data-mcp-attention]");
  if (attentionBtn) { mcpShowAttention(attentionBtn.dataset.mcpAttention); return; }
  const row = event.target.closest("[data-mcp-machine]");
  if (row) selectMachineProfileMachine(row.dataset.mcpMachine);
});
$("#machineProfile")?.addEventListener("keydown", (event) => {
  if (event.key !== "Enter" && event.key !== " ") return;
  const row = event.target.closest("[data-mcp-machine]");
  if (!row) return;
  event.preventDefault();
  row.click();
});
$("#mcpCalcRun")?.addEventListener("click", () => { runMachineProfileCalculation(); });
$("#clearCharacteristicsMaterial")?.addEventListener("click", async () => {
  if (typeof window.erp.clearCharacteristicsSession === "function") {
    const result = await window.erp.clearCharacteristicsSession();
    if (result.state) { state.characteristics = result.state; renderCharacteristicsState(); }
    showNotice(result.message, result.ok ? "success" : "warning");
  }
});
$("#userActivityUser")?.addEventListener("change", (event) => {
  state.userActivitySelected = event.target.value;
  renderUserActivityDetails();
});
["userActivitySearch", "userActivityFrom", "userActivityTo", "userActivityModuleFilter", "userActivityFileFilter"].forEach((id) => {
  $(`#${id}`)?.addEventListener("input", () => renderUserActivityTable());
  $(`#${id}`)?.addEventListener("change", () => renderUserActivityTable());
});
$("#userActivityExport")?.addEventListener("click", () => exportUserActivityCsv());
$$(".export").forEach((button) => button.addEventListener("click", () => exportCurrent(button.dataset.format)));


// Signed-In Devices (1.0.96): online session list, force-logout,
// and the per-user 2-computer allowance.
async function loadDeviceSessionsAdmin() {
  const box = $("#deviceSessionsAdminList");
  if (!box || typeof window.erp.listDeviceSessions !== "function") return;
  const result = await window.erp.listDeviceSessions();
  if (!result.ok) { box.innerHTML = `<p class="module-access-note">${escapeHtml(result.message || "Could not load devices.")}</p>`; return; }
  if (result.enforced === false) { box.innerHTML = `<p class="module-access-note">Single-device enforcement is not active yet — the Admin must run the sessions SQL first.</p>`; return; }
  const sessions = result.sessions || [];
  if (!sessions.length) { box.innerHTML = `<p class="module-access-note">Nobody is signed in online right now.</p>`; return; }
  box.innerHTML = sessions.map((r) => {
    const limit = r.deviceLimit == null ? null : r.deviceLimit;
    return `<div class="access-request-row">
      <div><strong>${escapeHtml(r.fullName || r.employeeId)}</strong> (${escapeHtml(r.employeeId)})<br>
      <span class="module-access-note">${escapeHtml(r.deviceName || "Unknown device")} · ${escapeHtml(r.deviceType || "")} · Signed in ${escapeHtml(String(r.signedInAt || "").slice(0, 16).replace("T", " "))} · Last active ${escapeHtml(String(r.lastActiveAt || "").slice(0, 16).replace("T", " "))}${limit == null ? " · Main Admin" : ` · Limit: ${limit} computer${limit === 2 ? "s" : ""}`}</span></div>
      <div>
        ${limit == null ? "" : `<button type="button" data-device-limit="${escapeHtml(r.employeeId)}" data-limit="${limit === 2 ? "1" : "2"}">${limit === 2 ? "Limit to 1 computer" : "Allow 2 computers"}</button>`}
        <button type="button" data-device-revoke="${escapeHtml(r.sessionId)}">Force Logout</button>
      </div>
    </div>`;
  }).join("");
  box.querySelectorAll("[data-device-revoke]").forEach((btn) => btn.addEventListener("click", async () => {
    if (!window.confirm("Force-logout this device? The user will be signed out at the next check.")) return;
    const res = await window.erp.revokeDeviceSession({ sessionId: btn.dataset.deviceRevoke });
    showNotice(res.message, res.ok ? "success" : "warning");
    loadDeviceSessionsAdmin();
  }));
  box.querySelectorAll("[data-device-limit]").forEach((btn) => btn.addEventListener("click", async () => {
    const res = await window.erp.setDeviceLimit({ employeeId: btn.dataset.deviceLimit, deviceLimit: Number(btn.dataset.limit) });
    showNotice(res.message, res.ok ? "success" : "warning");
    loadDeviceSessionsAdmin();
  }));
}
$("#deviceSessionsRefreshBtn")?.addEventListener("click", loadDeviceSessionsAdmin);

initialize().catch((error) => showNotice(`Software could not start: ${error.message}`, "warning"));
window.setInterval(async () => {
  const seconds = Math.max(1, Math.round((Date.now() - (state.viewStartedAt || Date.now())) / 1000));
  const currentLabel = { dashboard: "Overview", materials: "Fabric Material Code", codeRequirement: "Code Requirement File", routingUploadFormat: "ROUTING Upload File", characteristicsUpload: "Characteristics Upload File", sapAssistant: "SAP Assistant", zkngMaterialUpload: "ZKNG Material Upload File", lsmwBomUpload: "LSMW BOM Upload File", summary: "Circular Knitting", diaWiseSummary: "Dia Wise Summary", manpower: "Knitting Team", machineProfile: "Machine Profile", productionCalculation: "Production Calculation", ydStripeCalculator: "YD Stripe Calculator", fleeceCalculation: "Fabric Yarn Calculation", department: state.department || "Department Workspace", administration: "Administration", settings: "Settings", userMessages: "Messages" }[state.view] || state.view;
  window.erp.recordUsage({ module: currentLabel, seconds, count: false, file: state.departmentStatuses?.[state.department]?.file || "" }).catch(() => {});
  state.viewStartedAt = Date.now();
  const result = await window.erp.accountHeartbeat();
  // Single-device enforcement (1.0.96): this account signed in on
  // another computer (or the Admin force-logged-out this device).
  if (result && result.sessionRevoked && state.authenticated) {
    await performLogoutAndSwitchUser();
    showNotice(result.message || "Your account was signed in on another computer. Please sign in again.", "warning");
    openAdminLogin();
    return;
  }
  if (result.ok && state.access.role === "main_admin" && state.view === "administration") {
    await refreshAccess();
  }
}, 60 * 1000);


const PERMISSION_BUTTON_MAP = [
  ["#downloadManpowerMaster", "manpower", "download"],
  ["#uploadManpowerFile", "manpower", "upload"],
  ["#downloadMachineProfileMaster", "machineProfile", "download"],
  ["#uploadMachineProfileFile", "machineProfile", "upload"],
  ["#downloadSapAssistantMaster", "sapAssistant", "download"],
  ["#uploadSapAssistantFile", "sapAssistant", "upload"],
  ["#uploadZSummaryBtn", "diaWiseSummary", "upload"],
  ["#uploadCharacteristicsMaster", "characteristicsUpload", "upload"],
  ["#uploadRoutingMaster", "routingUploadFormat", "upload"],
  ["#uploadZkngMaster", "zkngMaterialUpload", "upload"],
  ["#uploadYarnMaster", "lsmwBomUpload", "upload"],
];
function applyPermissionUi() {
  const matrix = state.modulePermissions;
  if (!matrix) return;
  for (const [selector, moduleId, action] of PERMISSION_BUTTON_MAP) {
    const el = $(selector);
    if (!el) continue;
    const allowed = Boolean(matrix[moduleId] && matrix[moduleId][action]);
    el.disabled = !allowed;
    el.title = allowed ? "" : "You do not have " + action + " permission for this module. Please contact the Admin.";
    el.classList.toggle("permission-disabled", !allowed);
  }
}
// --- Allow-based Permissions panel (Batch D, 1.0.71) ---
let permissionsPanelState = { modules: [], actions: [], explicit: null, effective: null, loadedEmployeeId: "" };
function setPermissionsSaveStatus(message, kind) {
  const box = $("#permissionsSaveStatus");
  if (!box) return;
  box.textContent = message || "";
  box.className = "permissions-save-status" + (kind ? " " + kind : "") + (message ? "" : " hidden");
}
function resetPermissionsSaveButton() {
  const btn = $("#permissionsSaveBtn");
  if (!btn) return;
  btn.disabled = false;
  btn.textContent = "Save Permissions";
  btn.classList.remove("permissions-saved");
}
function renderPermissionsMatrix() {
  const box = $("#permissionsMatrix");
  if (!box || !permissionsPanelState.modules.length) return;
  const head = "<tr><th>Module</th>" + permissionsPanelState.actions.map((a) =>
    "<th>" + escapeHtml(a.charAt(0).toUpperCase() + a.slice(1)) + "</th>").join("")
    + "<th>Effective now</th></tr>";
  const rows = permissionsPanelState.modules.map((mod) => {
    const cells = permissionsPanelState.actions.map((action) => {
      const val = permissionsPanelState.explicit?.[mod.id]?.[action] || "inherit";
      return '<td><select data-perm-module="' + escapeHtml(mod.id)
        + '" data-perm-action="' + escapeHtml(action) + '">'
        + ["inherit", "allow", "deny"].map((v) =>
          '<option value="' + v + '"' + (v === val ? " selected" : "") + ">"
          + (v === "inherit" ? "Inherit" : v === "allow" ? "Allow" : "Deny")
          + "</option>").join("") + "</select></td>";
    }).join("");
    const eff = permissionsPanelState.effective?.[mod.id]
      ? permissionsPanelState.actions.filter((a) =>
          permissionsPanelState.effective[mod.id][a]).join(", ") || "none"
      : "—";
    return "<tr><td>" + escapeHtml(mod.label) + "</td>" + cells
      + "<td>" + escapeHtml(eff) + "</td></tr>";
  }).join("");
  box.innerHTML = '<table class="department-file-table"><thead>' + head
    + "</thead><tbody>" + rows + "</tbody></table>";
}
function readPermissionsMatrix() {
  const matrix = {};
  document.querySelectorAll("[data-perm-module]").forEach((sel) => {
    if (sel.value === "inherit") return;
    if (!matrix[sel.dataset.permModule]) matrix[sel.dataset.permModule] = {};
    matrix[sel.dataset.permModule][sel.dataset.permAction] = sel.value;
  });
  return matrix;
}
async function loadPermissionsPanel() {
  const employeeId = ($("#permissionsEmployeeId")?.value || "").trim().toLowerCase();
  const note = $("#permissionsNote");
  if (!employeeId) { if (note) note.textContent = "Write the Employee ID first."; return; }
  if (typeof window.erp?.getPermissions !== "function") {
    if (note) note.textContent = "Permissions are managed in the Admin Panel.";
    return;
  }
  const result = await window.erp.getPermissions({ employeeId });
  if (!result || !result.ok) {
    if (note) note.textContent = (result && result.message) || "Could not load permissions.";
    return;
  }
  permissionsPanelState = {
    modules: result.modules || [], actions: result.actions || [],
    explicit: result.explicit || {}, effective: result.effective || null,
    loadedEmployeeId: employeeId,
  };
  if (note) note.textContent = result.note || "";
  renderPermissionsMatrix();
}
async function previewPermissionsPanel() {
  const employeeId = ($("#permissionsEmployeeId")?.value || "").trim().toLowerCase();
  const box = $("#permissionsPreview");
  if (typeof window.erp?.previewPermissions !== "function") {
    if (box) box.textContent = "Preview is available in the Admin Panel (Permissions card). Save shows the effective change here.";
    return;
  }
  const result = await window.erp.previewPermissions({
    employeeId, matrix: readPermissionsMatrix(),
  });
  if (!result || !result.ok) {
    if (box) box.textContent = (result && result.message) || "Preview failed.";
    return;
  }
  permissionsPanelState.effective = result.effective;
  const chosen = readPermissionsMatrix();
  permissionsPanelState.explicit = {};
  for (const mod of permissionsPanelState.modules) {
    permissionsPanelState.explicit[mod.id] = {};
    for (const a of permissionsPanelState.actions) {
      permissionsPanelState.explicit[mod.id][a] = chosen[mod.id]?.[a] || "inherit";
    }
  }
  renderPermissionsMatrix();
  const diff = result.diff || { gained: [], lost: [] };
  if (box) {
    box.innerHTML = "<strong>Preview:</strong> "
      + escapeHtml(diff.gained.map((i) => "Gains " + i.moduleLabel + " " + i.action)
        .concat(diff.lost.map((i) => "Loses " + i.moduleLabel + " " + i.action))
        .join("; ") || "No effective change.");
  }
}
async function savePermissionsPanel() {
  const employeeId = ($("#permissionsEmployeeId")?.value || "").trim().toLowerCase();
  const btn = $("#permissionsSaveBtn");
  // 1.0.107: clear save feedback. Before, the success text went into
  // the small note above the matrix and loadPermissionsPanel()
  // overwrote it instantly, so Save looked like it did nothing.
  if (!employeeId) {
    setPermissionsSaveStatus("✗ Write the Employee ID and press Load Permissions first — nothing was saved.", "error");
    showNotice("Write the Employee ID and press Load Permissions first — nothing was saved.", "warning");
    $("#permissionsEmployeeId")?.focus();
    return;
  }
  if (permissionsPanelState.loadedEmployeeId !== employeeId) {
    setPermissionsSaveStatus(`✗ Press Load Permissions for user ${employeeId} first, then change Allow/Deny and Save — nothing was saved.`, "error");
    showNotice(`Press Load Permissions for user ${employeeId} first — nothing was saved.`, "warning");
    return;
  }
  if (typeof window.erp?.setPermissions !== "function") {
    setPermissionsSaveStatus("✗ Permissions cannot be saved here. Use the Admin Panel.", "error");
    return;
  }
  if (btn) { btn.disabled = true; btn.textContent = "Saving…"; btn.classList.remove("permissions-saved"); }
  setPermissionsSaveStatus("Saving…", "info");
  let result;
  try {
    result = await window.erp.setPermissions({
      employeeId, matrix: readPermissionsMatrix(),
    });
  } catch (error) {
    result = { ok: false, message: error?.message || String(error) };
  }
  if (!result || !result.ok) {
    resetPermissionsSaveButton();
    const msg = (result && result.message) || "Save failed.";
    setPermissionsSaveStatus(`✗ Could not save: ${msg} Nothing was changed.`, "error");
    showNotice(`Could not save permissions: ${msg}`, "warning");
    return;
  }
  // Reload first so "Effective now" shows the saved state, THEN show
  // the confirmation (the reload must not overwrite it).
  await loadPermissionsPanel();
  const time = new Date().toLocaleTimeString();
  setPermissionsSaveStatus(`✓ Saved OK — permissions for user ${employeeId} saved at ${time}. ${result.message || ""} The Effective now column above is updated. The user should refresh or sign in again to see the change.`, "success");
  showNotice(`✓ Permissions saved for user ${employeeId}.`, "success");
  if (btn) {
    btn.disabled = false;
    btn.textContent = "✓ Saved";
    btn.classList.add("permissions-saved");
    window.clearTimeout(savePermissionsPanel.timer);
    savePermissionsPanel.timer = window.setTimeout(resetPermissionsSaveButton, 5000);
  }
}
document.addEventListener("click", (event) => {
  if (event.target?.id === "permissionsLoadBtn") loadPermissionsPanel();
  if (event.target?.id === "permissionsPreviewBtn") previewPermissionsPanel();
  if (event.target?.id === "permissionsSaveBtn") savePermissionsPanel();
});

/* ===== Responsive drawer + Messages single-pane (1.0.81) =====
   Injects the header hamburger button, the drawer scrim and the
   Messages back button so web and desktop share one implementation.
   The matching CSS lives at the end of styles.css (<=1024px drawer,
   <=768px single-pane Messages). Desktop layout is untouched: the
   injected controls are display:none above those widths. */
(function responsiveLayout() {
  function init() {
    var header = document.querySelector("main header");
    if (!header || document.getElementById("navHamburger")) return;
    var burger = document.createElement("button");
    burger.type = "button";
    burger.id = "navHamburger";
    burger.className = "nav-hamburger";
    burger.setAttribute("aria-label", "Open menu");
    burger.setAttribute("aria-expanded", "false");
    burger.textContent = "☰";
    header.insertBefore(burger, header.firstChild);
    var scrim = document.createElement("div");
    scrim.className = "nav-scrim";
    scrim.id = "navScrim";
    document.body.appendChild(scrim);
    function setDrawer(open) {
      document.body.classList.toggle("drawer-open", open);
      burger.setAttribute("aria-expanded", open ? "true" : "false");
      burger.setAttribute("aria-label", open ? "Close menu" : "Open menu");
    }
    burger.addEventListener("click", function () {
      setDrawer(!document.body.classList.contains("drawer-open"));
    });
    scrim.addEventListener("click", function () { setDrawer(false); });
    document.addEventListener("keydown", function (event) {
      if (event.key === "Escape") setDrawer(false);
    });
    window.addEventListener("resize", function () {
      if (window.innerWidth > 1024) setDrawer(false);
    });
    /* Choosing a module closes the drawer; group expand/collapse
       toggles (aria-controls) keep it open so submodules stay reachable. */
    var nav = document.querySelector("aside nav");
    if (nav) {
      nav.addEventListener("click", function (event) {
        var item = event.target.closest("button, a");
        if (!item || item.hasAttribute("aria-controls")) return;
        setDrawer(false);
      });
    }
    /* Messages single-pane: tapping a conversation opens the thread,
       the back button returns to the list. The group / blocked /
       starred panels live inside the thread pane, so opening them
       from the list menu also switches panes. */
    var layout = document.querySelector(".user-messages-layout");
    var chatHead = document.querySelector(".user-messages-chat-head");
    if (layout && chatHead && !document.getElementById("msgBackBtn")) {
      var back = document.createElement("button");
      back.type = "button";
      back.id = "msgBackBtn";
      back.className = "msg-back-btn";
      back.setAttribute("aria-label", "Back to conversations");
      back.textContent = "←";
      chatHead.insertBefore(back, chatHead.firstChild);
      back.addEventListener("click", function () {
        layout.classList.remove("msg-thread-open");
      });
      document.addEventListener("click", function (event) {
        if (event.target.closest(".user-messages-user-row")) {
          layout.classList.add("msg-thread-open");
        }
        var id = event.target.id || "";
        if (id === "userMessagesMenuNewGroup" ||
            id === "userMessagesMenuBlocked" ||
            id === "userMessagesMenuStarred") {
          layout.classList.add("msg-thread-open");
        }
      });
    }
  }
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
