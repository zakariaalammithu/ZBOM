const state = {
  view: "dashboard",
  snapshot: { materials: [], summary: [], diaWiseSummary: [], diaWiseTotals: {}, finishType: [], sources: {}, updatedAt: null },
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
  trial: null,
  trialPopupShown: false,
  validity: null,
  validityPopupShown: false,
  validityAdmin: null,
  networkReachable: null,
  networkOverlayShown: false,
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
  // Message notification sound (1.0.18): on by default, persisted in
  // localStorage so a mute survives an app restart.
  messageSoundEnabled: (() => {
    try { return localStorage.getItem("zbom-message-sound") !== "0"; } catch { return true; }
  })(),
  // Unread total at the last badge refresh; the first reading after a
  // sign-in is the baseline, so old unread messages never ding.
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
  moduleAccess: {},
  modulePermissions: null,
  moduleAccessRules: null,
  moduleAccessAudit: [],
  lockedModules: [],
  moduleGrants: null,
  moduleGrantsLoaded: false,
  hasSavedLogin: false,
  tempPasswordValue: "",
};

// Module Access Control (Admin): the files/modules the Main Admin can
// enable/disable per user or per department. IDs are the renderer view IDs.
// A module is disabled for a user when it is in their user deny list, or in
// the deny list of any department they belong to. Main Admin is never denied.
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
  { id: "manpower", label: "Knitting Team", section: "Circular Knitting" },
  { id: "machineProfile", label: "Machine Profile", section: "Circular Knitting" },
  { id: "productionCalculation", label: "Production Calculation", section: "Circular Knitting" },
  { id: "ydStripeCalculator", label: "YD Stripe Calculator", section: "Circular Knitting" },
  { id: "fleeceCalculation", label: "Fabric Yarn Calculation", section: "Circular Knitting" },
];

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
if (previewMode) $("#previewBadge")?.classList.remove("hidden");

// Access Management Batch A2 (1.0.66): a desktop guest gets ONLY the
// public calculators — header Calculator (popup, #calculatorBtn),
// Production Calculation, YD Stripe Calculator and Fabric Yarn
// Calculation (fleeceCalculation; the 7 ready fabrics — 2 Thread,
// Design, 3 Thread, 3 Thread Fleece, Fleece, 4 Thread, Interlock —
// cover the circular-knitting fabrics, hence the name) — plus
// sign-in and the visible Reviews list. Every other view is private
// company data: hidden from guest navigation AND blocked in
// changeView, so signing out can never widen access. The main
// process enforces the same rule at the IPC boundary; this UI gate
// is the visible half, never the only half.
const PUBLIC_GUEST_VIEWS = new Set([
  "productionCalculation", "ydStripeCalculator", "fleeceCalculation",
]);
function isGuestPublicOnly() {
  return !state.authenticated;
}

// Locked-but-visible sidebar (1.0.75): guests SEE every module,
// marked with a lock; only the calculators work. Clicking a locked
// module shows the sign-in prompt and loads no data — IPC
// enforcement in the main process is unchanged.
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
function showGuestLockedPrompt() {
  const overlay = $("#guestLockedOverlay");
  if (overlay) overlay.classList.remove("hidden");
  else openAdminLogin();
}
function applyGuestNavLockdown() {
  const guest = !state.authenticated;
  if (!guest) { markLockedNav(null); return; }
  markLockedNav(PUBLIC_GUEST_VIEWS);
  $("#administrationSubmodules")?.classList.add("hidden");
  $("#headerProfileSupportBtn")?.classList.add("hidden");
  $("#sideStatus")?.classList.add("hidden");
}

function showNotice(message, type = "info", action) {
  const element = $("#notice");
  element.textContent = message;
  element.className = `notice ${type}`;
  window.clearTimeout(showNotice.timer);
  // A notice with an action (for example "Open File" after a download)
  // stays longer and gets a button the user can click.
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

// ---- 7-Day Free Trial (guests only) ----
// Guest calculators are FREE for 7 days from first launch on this
// computer (1.0.66). Every day during the trial a friendly prompt
// invites the guest to sign in / register FREE with minimal info,
// showing the remaining free days; it can be dismissed for that
// day. After 7 days the calculators require login — no login, no
// use (only sign-in/register and the visible Reviews remain).
// Signed-in users are never trial-gated.
function guestTrialExpired() {
  return !state.authenticated && Boolean(state.trial?.expired);
}
async function refreshTrialStatus(showExpiredPopup = false) {
  try {
    const trial = await window.erp.getTrialStatus();
    if (!trial) return null;
    state.trial = trial;
    renderTrialStatus();
    applyTrialLock();
    if (!state.authenticated && trial.expired) {
      if (showExpiredPopup && !state.trialPopupShown) {
        state.trialPopupShown = true;
        showTrialExpiredPopup();
      }
    } else if (!state.authenticated) {
      maybeShowTrialDailyPrompt();
    }
    return trial;
  } catch {
    return null;
  }
}

function trialAllowsFileOps() {
  if (state.authenticated) return true;
  if (!state.trial) return true; // trial status not loaded yet — do not block
  return !state.trial.expired;
}

// Post-expiry calculator lock: hide the calculator nav + header
// Calculator and the calculator views themselves. Sign-in/register
// and the visible Reviews stay available. Signing in unlocks.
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
    closeCalculator();
  } else {
    $("#calculatorBtn")?.classList.remove("hidden");
    PUBLIC_GUEST_VIEWS.forEach((view) => document.getElementById(view)?.classList.remove("hidden"));
  }
}

// Daily free-registration prompt (dismissible for that day).
const TRIAL_PROMPT_DATE_KEY = "zbom-trial-prompt-date";
function trialPromptToday() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
function maybeShowTrialDailyPrompt() {
  if (state.authenticated || !state.trial || state.trial.expired) return;
  let shownDate = "";
  try { shownDate = localStorage.getItem(TRIAL_PROMPT_DATE_KEY) || ""; } catch {}
  if (shownDate === trialPromptToday()) return;
  const days = state.trial.daysLeft;
  const title = $("#trialDailyTitle");
  const text = $("#trialDailyText");
  if (title) title.textContent = days <= 1
    ? "Last free day!"
    : `${days} free days left`;
  if (text) text.textContent = `Enjoy the ZBOM calculators free — ${days} day${days === 1 ? "" : "s"} remaining. `
    + "Sign in or register FREE with minimal info to keep using ZBOM after the free days end.";
  $("#trialDailyOverlay")?.classList.remove("hidden");
}
function dismissTrialDailyPrompt() {
  try { localStorage.setItem(TRIAL_PROMPT_DATE_KEY, trialPromptToday()); } catch {}
  $("#trialDailyOverlay")?.classList.add("hidden");
}

function renderTrialStatus() {
  const el = $("#trialStatus");
  if (!el || !state.trial) return;
  if (state.authenticated) {
    el.textContent = "";
    el.classList.add("hidden");
    return;
  }
  el.classList.remove("hidden");
  if (state.trial.expired) {
    el.textContent = "Free Trial expired — sign in to continue using the calculators";
  } else if (state.trial.daysLeft <= 1) {
    el.textContent = "Free Trial — last day";
  } else {
    el.textContent = `Free Trial — ${state.trial.daysLeft} days left`;
  }
  renderTrialManagement();
}

// Main Admin panel: trial start / expiry / status + Reset / Extend.
function renderTrialManagement() {
  const el = $("#trialManagementStatus");
  if (!el || !state.trial) return;
  const t = state.trial;
  const status = t.expired ? "Expired" : `Active — ${t.daysLeft} day${t.daysLeft === 1 ? "" : "s"} left`;
  el.innerHTML = `<p><b>Status:</b> ${status}</p>`
    + `<p><b>Trial started:</b> ${formatDate(t.startedAt)}</p>`
    + `<p><b>Expires:</b> ${formatDate(t.expiresAt)}</p>`
    + `<p><b>Trial length:</b> ${t.trialDays} days</p>`;
}

function showTrialExpiredPopup() {
  $("#trialExpiredOverlay")?.classList.remove("hidden");
}

function hideTrialExpiredPopup() {
  $("#trialExpiredOverlay")?.classList.add("hidden");
}

// Call before any client-side file operation (Production/Yarn upload or
// download). Returns true when the operation may proceed.
function ensureTrialForFileOp() {
  if (trialAllowsFileOps()) return true;
  showTrialExpiredPopup();
  return false;
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

// ---- Account Validity (3-month default) + Recovery ----
// A signed-in user whose account validity ended can still sign in, but
// cannot do any file work until the Main Admin renews the account.
// The Main Admin never expires; guests are covered by the free trial.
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

function validityAllowsFileOps() {
  // Guests and the Main Admin are never validity-gated; a signed-in
  // user is allowed while their account is valid.
  if (!state.authenticated) return true;
  if (!state.validity) return true; // validity not loaded yet — do not block
  return state.validity.valid !== false;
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
    el.textContent = v.clockRollback
      ? "Account expired — system date changed, request recovery"
      : "Account expired — request recovery to continue";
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
function ensureFileOpAllowed() {
  if (!ensureTrialForFileOp()) return false;
  if (!validityAllowsFileOps()) {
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

// Main Admin panel: account validity, renewal, recovery requests, history.
let validityPanelLoaded = false;
async function loadValidityPanel(force = false) {
  if (!force && validityPanelLoaded) return;
  if (typeof window.erp?.getAccountValidity !== "function") return;
  try {
    const result = await window.erp.getAccountValidity();
    if (!result || !result.ok) return;
    state.validityAdmin = result;
    validityPanelLoaded = true;
    renderValidityPanel();
  } catch (e) {}
}

function renderValidityPanel() {
  const panel = $("#validityManagementPanel");
  if (!panel || state.access.role !== "main_admin") return;
  const data = state.validityAdmin || { users: [], requests: [], audit: [] };
  const tbody = $("#validityUserTable");
  if (tbody) {
    tbody.innerHTML = (data.users || []).map((u) => {
      const status = !u.active ? "Inactive" : u.expired ? "Expired" : u.daysLeft <= 7 ? `Expiring (${u.daysLeft}d left)` : "Active";
      return `<tr><td>${escapeHtml(u.fullName || "")}<br><small>${escapeHtml(u.employeeId || "")}</small></td>`
        + `<td>${escapeHtml(u.role || "")}</td><td>${escapeHtml(u.department || "")}</td>`
        + `<td>${u.createdAt ? formatDate(u.createdAt) : "Not recorded"}</td>`
        + `<td>${u.validUntil ? formatDate(u.validUntil) : "—"}</td>`
        + `<td>${status}${u.clockRollback ? " · date changed" : ""}</td></tr>`;
    }).join("") || `<tr><td colspan="6">No user accounts yet.</td></tr>`;
  }
  const select = $("#validityUserSelect");
  if (select) {
    const current = select.value;
    select.innerHTML = (data.users || []).filter((u) => u.active !== false).map((u) =>
      `<option value="${escapeHtml(u.employeeId)}">${escapeHtml(u.fullName || u.employeeId)} (${escapeHtml(u.employeeId)})${u.expired ? " — expired" : ""}</option>`).join("");
    if (current && [...select.options].some((o) => o.value === current)) select.value = current;
  }
  const reqList = $("#validityRequests");
  if (reqList) {
    const pending = (data.requests || []).filter((r) => r.status === "pending");
    reqList.innerHTML = pending.length ? pending.map((r) =>
      `<div class="validity-request"><div><b>${escapeHtml(r.fullName || r.employeeId)}</b> <small>(${escapeHtml(r.employeeId)})</small><br>`
      + `<small>Requested ${formatDate(r.requestedAt)} · was valid until ${r.previousValidUntil ? formatDate(r.previousValidUntil) : "—"}</small></div>`
      + `<div><button class="secondary" data-recovery-approve="${escapeHtml(r.id)}">Approve &amp; Renew</button> <button class="secondary" data-recovery-reject="${escapeHtml(r.id)}">Reject</button></div></div>`).join("")
      : `<p class="module-access-note">No pending recovery requests.</p>`;
  }
  const auditBody = $("#validityAuditTable");
  if (auditBody) {
    auditBody.innerHTML = (data.audit || []).slice(0, 100).map((a) =>
      `<tr><td>${formatDate(a.at)}</td><td>${escapeHtml(a.byName || a.by || "")}</td><td>${escapeHtml(a.employeeId || "")}</td>`
      + `<td>${escapeHtml(a.action || "")}</td><td>${a.previousValidUntil ? formatDate(a.previousValidUntil) : "—"}</td>`
      + `<td>${a.newValidUntil ? formatDate(a.newValidUntil) : "—"}</td></tr>`).join("")
      || `<tr><td colspan="6">No validity changes recorded yet.</td></tr>`;
  }
  const count = $("#validityAuditCount");
  if (count) count.textContent = `${(data.audit || []).length} CHANGES`;
}

function validityRenewalPayload() {
  const employeeId = $("#validityUserSelect")?.value || "";
  const duration = $("#validityDuration")?.value || "3";
  const customDate = $("#validityCustomDate")?.value || "";
  if (!employeeId) return { error: "Choose a user first." };
  if (duration === "custom") {
    if (!customDate) return { error: "Choose a custom expiry date." };
    return { employeeId, customDate: new Date(`${customDate}T23:59:59`).toISOString() };
  }
  return { employeeId, months: Number(duration) };
}

async function renewSelectedAccount() {
  const payload = validityRenewalPayload();
  if (payload.error) { showNotice(payload.error, "warning"); return; }
  const btn = $("#validityRenewBtn");
  if (btn) { btn.disabled = true; btn.textContent = "Renewing…"; }
  try {
    const result = await window.erp.renewAccount(payload);
    if (!result || !result.ok) { showNotice(result?.message || "The account could not be renewed.", "warning"); return; }
    showNotice(result.message || "Account renewed.", "success");
    validityPanelLoaded = false;
    await loadValidityPanel(true);
  } catch (error) {
    showNotice(`The account could not be renewed: ${error.message}`, "warning");
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = "Approve / Extend"; }
  }
}

async function respondRecoveryRequest(requestId, approved) {
  const payload = { requestId, approved };
  if (approved) {
    const renewal = validityRenewalPayload();
    if (renewal.error) { showNotice(`${renewal.error} (renewal period above).`, "warning"); return; }
    payload.months = renewal.months;
    payload.customDate = renewal.customDate;
  }
  try {
    const result = await window.erp.respondRecoveryRequest(payload);
    if (!result || !result.ok) { showNotice(result?.message || "The request could not be answered.", "warning"); return; }
    showNotice(result.message || "Done.", "success");
    validityPanelLoaded = false;
    await loadValidityPanel(true);
  } catch (error) {
    showNotice(`The request could not be answered: ${error.message}`, "warning");
  }
}

// ---- Office Network Connection Validation ----
// ZBOM works from the office network. When it is not reachable, a
// professional message is shown (never the network location itself).
async function refreshNetworkStatus(showOverlay = false) {
  try {
    const result = await window.erp.getNetworkStatus();
    if (!result) return null;
    const wasReachable = state.networkReachable;
    state.networkReachable = result.reachable === true;
    setConnection(state.networkReachable);
    const shareInput = $("#sharePathInput");
    if (shareInput && state.access?.role === "main_admin" && document.activeElement !== shareInput && state.config?.sharePath) {
      shareInput.value = state.config.sharePath;
    }
    const statusEl = $("#networkStatusLine");
    if (statusEl) {
      statusEl.textContent = state.networkReachable
        ? "Office network: Connected"
        : "Office network: Not connected";
      statusEl.className = state.networkReachable ? "network-status-line ok" : "network-status-line bad";
    }
    if (!state.networkReachable) {
      if (showOverlay || wasReachable === true) showNetworkOverlay();
    } else if (state.networkOverlayShown) {
      hideNetworkOverlay();
      if (wasReachable === false) showNotice("Office network is available again.", "success");
    }
    return result;
  } catch {
    return null;
  }
}

function showNetworkOverlay() {
  state.networkOverlayShown = true;
  $("#networkUnavailableOverlay")?.classList.remove("hidden");
}

function hideNetworkOverlay() {
  state.networkOverlayShown = false;
  $("#networkUnavailableOverlay")?.classList.add("hidden");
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
  if (guestTrialExpired()) { showTrialExpiredPopup(); return; }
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
// and paste both feed files here, so the 5-file / 10 MB limits and the
// chip rendering are identical on both paths (paste added in 1.0.49).
async function messageFilesAddFiles(files, target, renderChips) {
  for (const file of files || []) {
    const name = file.name || "pasted-image.png";
    if (state[target].length >= 5) { showNotice("Attach up to 5 files per message.", "warning"); break; }
    if (file.size > 10 * 1024 * 1024) { showNotice(`"${name}" is larger than 10 MB.`, "warning"); continue; }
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

// User-to-User Messages: any signed-in user <-> any other user.
// WhatsApp-style bubbles for a conversation with a peer user. Unread
// counts come from the 60s poll (refreshUserMessagesBadge).
function userMessagesMyId() {
  return String(state.access?.employeeId || "").toLowerCase();
}
function userMessagesCanChat() {
  return state.authenticated && Boolean(userMessagesMyId());
}

// Message notification sound (1.0.18): a short offline "ding" when a new
// message arrives from someone else. Plays the shipped WAV
// (renderer/assets/message-notification.wav — no network, no dependency);
// if the file cannot play (e.g. audio is unavailable in this session), a
// Web Audio two-tone beep is the fallback, so the user is never left in
// silence by a missing file. `window.__zbomMessageSoundPlays` counts every
// attempted play so the CDP tests can observe the sound path without
// needing to hear audio in the test VM.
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
  try {
    const audio = new Audio("assets/message-notification.wav");
    audio.volume = 0.7;
    await audio.play();
    return true;
  } catch {
    return userMessageSoundFallbackBeep();
  }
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
  if (countEl) countEl.textContent = state.userMessagesUsers.length ? `${state.userMessagesUsers.length} users` : "";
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
// paste to attach (1.0.49).
// Limits: up to 5 files per message, 10 MB per file (enforced by
// messageFilesFromInput on pick, and again in main).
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
  if (meta) meta.textContent = peer ? ([peer.designation, peer.department, peer.employeeId ? `ID ${peer.employeeId}` : ""].filter(Boolean).join(" · ") || peer.employeeId || "") : "Messages are saved on the office network — the other user sees them when they open ZBOM.";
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
      meta.textContent = "Messages are saved on the office network — the other user sees them when they open ZBOM.";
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

// Taskbar unread badge (1.0.77): draw the count (cap 99+) as a red
// circle PNG and send it to main for the Windows taskbar overlay icon.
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
let lastTaskbarBadgeTotal = null;
function updateTaskbarBadge(total) {
  if (total === lastTaskbarBadgeTotal) return;
  lastTaskbarBadgeTotal = total;
  try {
    window.erp.setUnreadBadge?.({ count: total, dataUrl: total > 0 ? drawUnreadBadgeDataUrl(total) : "" });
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
  updateTaskbarBadge(total);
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
    if (!result || !result.ok) return;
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

// ---- Download progress / completion (main process reports via will-download) ----
// After a file downloads, the user gets a success message with an "Open File"
// button on the same page; a failed download shows an error and the
// Download button stays available for a retry.
// ---- Remote Admin Batch 2: sealed user-update watcher (Settings) ----
async function refreshUserUpdateWatcher() {
  if (!window.erp || typeof window.erp.getUserUpdateStatus !== "function") return;
  try {
    const status = await window.erp.getUserUpdateStatus();
    if (!status || !status.ok) return;
    const el = $("#userUpdateWatcherStatus");
    if (el) {
      const folders = (status.folders || []).map((f) => `${f.label}: ${f.found ? "found" : "not found"}`).join(" · ");
      const key = status.publicKeySource === "share" ? "trusted key on office network"
        : status.publicKeySource === "baked" ? "trusted key built into ZBOM" : "NO trusted key — watcher idle";
      el.textContent = `Watcher ${status.enabled ? "ON" : "OFF"} · ${key} · ${folders}`;
    }
    const toggle = $("#userUpdateWatcherToggle");
    if (toggle) toggle.checked = status.enabled !== false;
    const last = $("#userUpdateLastResult");
    if (last) {
      last.textContent = status.lastResult
        ? `Last update file: ${status.lastResult.message}`
        : "No user update file has been processed on this computer yet.";
    }
  } catch {}
}
function wireUserUpdateWatcher() {
  if (!window.erp || typeof window.erp.onUserUpdateNotice !== "function") return;
  if (wireUserUpdateWatcher.done) return;
  wireUserUpdateWatcher.done = true;
  window.erp.onUserUpdateNotice((result) => {
    if (!result || !result.message) return;
    showNotice(result.message, result.status === "applied" ? "success" : "warning");
    refreshUserUpdateWatcher();
    if (result.status === "applied") refreshAccess().catch(() => {});
  });
  $("#userUpdateWatcherToggle")?.addEventListener("change", async (event) => {
    const result = await window.erp.setUserUpdateWatcher({ enabled: event.target.checked });
    showNotice(result?.message || "Watcher setting saved.", result?.ok ? "success" : "warning");
    refreshUserUpdateWatcher();
  });
  $("#importUserUpdateFile")?.addEventListener("click", async () => {
    const result = await window.erp.importUserUpdateFile();
    if (result && !result.canceled) {
      showNotice(result.message || "Import finished.", result.ok ? "success" : "warning");
      refreshUserUpdateWatcher();
      if (result.status === "applied") refreshAccess().catch(() => {});
    }
  });
  $("#exportUserState")?.addEventListener("click", async () => {
    const result = await window.erp.exportUserState();
    showNotice(result?.message || "Export finished.", result?.ok ? "success" : "warning");
  });
  document.querySelectorAll(".export-master-state").forEach((button) => {
    button.addEventListener("click", async () => {
      const result = await window.erp.exportMasterState({ master: button.dataset.master });
      showNotice(result?.message || "Export finished.", result?.ok ? "success" : "warning");
    });
  });
  refreshUserUpdateWatcher();
}

function wireDownloadListeners() {
  if (!window.erp || typeof window.erp.onDownloadComplete !== "function") return;
  if (wireDownloadListeners.done) return;
  wireDownloadListeners.done = true;
  window.erp.onDownloadProgress((data) => {
    if (!data || !data.filename) return;
    const pct = data.percent != null ? ` — ${data.percent}%` : "";
    showNotice(`Downloading ${data.filename}${pct}…`, "info");
  });
  window.erp.onDownloadComplete((data) => {
    if (!data || !data.filename) return;
    // Use the existing download bar (same as material export and the
    // ZKNG / LSMW / Routing ready downloads): filename + Open File.
    if (data.path) state.lastDownloadedFile = data.path;
    const nameEl = $("#downloadedFileName");
    if (nameEl) nameEl.textContent = data.filename;
    $("#downloadComplete")?.classList.remove("hidden");
    showNotice(`Downloaded ${data.filename} to your Downloads folder.`, "success");
  });
  window.erp.onDownloadFailed((data) => {
    if (!data || !data.filename) return;
    showNotice(`Download failed for ${data.filename} (${data.state || "interrupted"}). Please try downloading again.`, "warning");
  });
  window.erp.onDownloadBlockedTrial(() => {
    showTrialExpiredPopup();
  });
  if (typeof window.erp.onDownloadBlockedValidity === "function") {
    window.erp.onDownloadBlockedValidity(() => {
      showValidityExpiredPopup();
    });
  }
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
  selectAll.title = "Select all visible rows";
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
  meta.textContent = `${firstRecord.toLocaleString()}–${lastRecord.toLocaleString()} of ${totalRows.toLocaleString()} · 100 per page`;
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
    `${preview.file} · Sheet: ${preview.sheetName} · Range: ${preview.worksheetRange || "—"} · ${columns.length} columns · ${rows.length} data rows`;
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
  $("#routingReviewMessage").textContent = routing.canManageMaster ? "Admin review required for the following ROUTING references." : "Some ROUTING rows need Admin review before download.";
  $("#routingUnmatchedList").classList.toggle("hidden", !routing.canManageMaster);
  $("#routingUnmatchedList").replaceChildren(...unmatched.map((item) => {
    const chip = document.createElement("span");
    chip.textContent = `${item.materialNumber}: ${item.key || "Blank link"}`;
    return chip;
  }));
  $("#downloadRoutingReady").disabled = !routing.ready;
  $("#routingReadyInfo").textContent = routing.ready
    ? `${Number(routing.importedRows || 0).toLocaleString()} structured ROUTING rows ready · Excel format`
    : routing.unmatchedRows
      ? `${Number(routing.unmatchedRows).toLocaleString()} rows need Admin review before the Ready file can be downloaded.`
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
  if ($("#zkngReadyInfo")) $("#zkngReadyInfo").textContent = zkng.materialReady ? `${Number(zkng.importedRows || 0).toLocaleString()} fixed-value rows ready · Direct SAP upload format` : "Process a Material Code file to prepare the ZKNG Ready file.";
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
  if ($("#lsmwBomReadyInfo")) $("#lsmwBomReadyInfo").textContent = ready ? `Ready: ${Number(lsmwBom.headerRowsCount || 0).toLocaleString()} Header rows · ${Number(lsmwBom.itemRowsCount || 0).toLocaleString()} Item rows · 4 files` : "Process a Material Code file to prepare all four LSMW BOM files.";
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
  const viewing = state.bomCheckViewingHistory || null;
  const displayTotals = viewing ? viewing.totals : totals;
  if ($("#bomCheckServiceStatus")) $("#bomCheckServiceStatus").textContent = lastRun ? (totals.notOk === 0 ? "Passed" : `${totals.notOk} NOT OK`) : "No check yet";
  if ($("#bomCheckServiceStatus")) $("#bomCheckServiceStatus").classList.toggle("not-ready", Boolean(lastRun && totals.notOk > 0));
  if ($("#bomCheckServiceStatus")) $("#bomCheckServiceStatus").classList.toggle("idle", !lastRun);
  if ($("#bomCheckServiceDate")) $("#bomCheckServiceDate").textContent = lastRun ? `Checked ${formatDate(lastRun.at)} · ${lastRun.bomFile || ""}` : "Upload a BOM file and run a check";
  if ($("#bomCheckYarnMasterInfo")) {
    $("#bomCheckYarnMasterInfo").textContent = yarn
      ? `${yarn.file} · Uploaded ${formatDate(yarn.uploadedAt)}${yarn.uploadedBy ? ` by ${yarn.uploadedBy}` : ""} · ${Number(yarn.rows || 0).toLocaleString()} rows · ${Number(yarn.components || 0).toLocaleString()} components${yarn.duplicates ? ` · ${Number(yarn.duplicates).toLocaleString()} duplicate rows` : ""}`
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
      ? `${bom.file} · Uploaded ${formatDate(bom.uploadedAt)} · ${bom.checkable} materials to check (${bom.rows} rows, ${bom.skipped} skipped)`
      : "No BOM file selected.";
  }
  if ($("#runBomCheckV2")) $("#runBomCheckV2").disabled = !bom;
  if ($("#recheckBomCheckV2")) $("#recheckBomCheckV2").disabled = !lastRun;
  if ($("#bomCheckRunInfo")) {
    $("#bomCheckRunInfo").textContent = lastRun
      ? `Last ${lastRun.kind === "recheck" ? "recheck" : "check"} ${formatDate(lastRun.at)} · ${totals.ok} OK, ${totals.notOk} NOT OK`
      : (bom ? "Ready to check." : "Upload a BOM file to enable the check.");
  }
  if ($("#bomCheckResults")) $("#bomCheckResults").classList.toggle("hidden", !lastRun && !viewing);
  if (displayTotals) {
    if ($("#bomCheckTotalRows")) $("#bomCheckTotalRows").textContent = Number(displayTotals.checked || 0).toLocaleString();
    if ($("#bomCheckOkRows")) $("#bomCheckOkRows").textContent = Number(displayTotals.ok || 0).toLocaleString();
    if ($("#bomCheckNotOkRows")) $("#bomCheckNotOkRows").textContent = Number(displayTotals.notOk || 0).toLocaleString();
    if ($("#bomCheckSkippedRows")) $("#bomCheckSkippedRows").textContent = Number(displayTotals.skipped || 0).toLocaleString();
  }
  if ($("#bomCheckResultsCard")) $("#bomCheckResultsCard").classList.toggle("hidden", !lastRun && !viewing);
  if ($("#bomCheckDownloadCard")) $("#bomCheckDownloadCard").classList.toggle("hidden", !lastRun);
  if ($("#downloadBomCheckV2Report")) $("#downloadBomCheckV2Report").disabled = !lastRun;
  if ($("#bomCheckReadyInfo")) $("#bomCheckReadyInfo").textContent = lastRun ? `Checked ${formatDate(lastRun.at)} · ${totals.ok} OK, ${totals.notOk} NOT OK` : "Run a check to enable the download.";
  renderBomCheckResults();
  renderBomCheckHistory();
}

function renderBomCheckResults() {
  const viewing = state.bomCheckViewingHistory || null;
  const lastRun = state.bomCheck?.lastRun;
  const table = $("#bomCheckResultsTable");
  const filters = $("#bomCheckFilters");
  if (!table || !filters) return;
  const results = viewing ? viewing.rows : (lastRun?.results || []);
  const totals = viewing ? viewing.totals : (lastRun?.totals || { ok: 0, notOk: 0 });
  const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  filters.innerHTML = "";
  if (viewing) {
    const back = document.createElement("button");
    back.type = "button";
    back.textContent = "← Latest result";
    back.addEventListener("click", () => { state.bomCheckViewingHistory = null; renderBomCheckState(); });
    filters.appendChild(back);
  }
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
  if (title) title.textContent = viewing ? `Results — history ${formatDate(viewing.entry.at)}` : (lastRun ? `Results — ${shown.length} shown` : "Results");
  const meta = $("#bomCheckResultsMeta");
  if (meta) meta.textContent = viewing ? `${viewing.entry.bomFile || ""} · History ${formatDate(viewing.entry.at)} · ${Number(totals.ok || 0)} OK, ${Number(totals.notOk || 0)} NOT OK` : (lastRun ? `${lastRun.bomFile || ""} · ${lastRun.kind === "recheck" ? "Recheck" : "Check"} ${formatDate(lastRun.at)}` : "");
  table.innerHTML = `<thead><tr><th>Row</th><th>Material</th><th>Component</th><th>Yarn description</th><th>Status</th><th>Comment</th><th>YARN COUNT &amp; PROCESS-1</th><th>FIBRE TYPE</th><th>SPECIAL TREATMENT</th><th>COLOR CODE / COLOR</th></tr></thead><tbody>${
    shown.length
      ? shown.map((row) => `<tr><td>${escapeHtml(row.sheetRow ?? "")}</td><td>${escapeHtml(row.material || "")}</td><td>${escapeHtml(row.component || "")}</td><td>${escapeHtml(row.componentDesc || "")}</td><td>${escapeHtml(row.status || "")}</td><td>${escapeHtml(row.comment || "")}</td><td>${escapeHtml(row.fabricK || "")}</td><td>${escapeHtml(row.fabricFibre || "")}</td><td>${escapeHtml(row.fabricTreatment || "")}</td><td>${escapeHtml(row.fabricColor || "")}</td></tr>`).join("")
      : `<tr><td colspan="10">${lastRun ? "No rows in this filter." : "Run BOM Check to see results here."}</td></tr>`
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
  table.innerHTML = `<thead><tr><th>Uploaded</th><th>Uploaded by</th><th>File</th><th>Rows</th><th>Components</th><th></th></tr></thead><tbody>${
    rows.map((entry) => `<tr><td>${escapeHtml(formatDate(entry.uploadedAt))}</td><td>${escapeHtml(entry.uploadedBy || "")}</td><td>${escapeHtml(entry.sourceFileName || entry.file || "")}</td><td>${escapeHtml(Number(entry.rows || 0).toLocaleString())}</td><td>${escapeHtml(Number(entry.components || 0).toLocaleString())}</td><td><button type="button" class="secondary bom-check-history-btn" data-yarn-history-download="${escapeHtml(entry.file || "")}">Download</button></td></tr>`).join("")
  }</tbody>`;
  table.querySelectorAll("[data-yarn-history-download]").forEach((button) => {
    button.addEventListener("click", async () => {
      button.disabled = true;
      try {
        const result = await window.erp.downloadYarnMasterHistory({ file: button.dataset.yarnHistoryDownload });
        showNotice(result.message, result.ok ? "success" : "warning");
        if (result.ok) {
          state.lastDownloadedFile = result.path;
          $("#downloadedFileName").textContent = result.path.split(/[\\/]/).pop();
          $("#downloadComplete").classList.remove("hidden");
        }
      } catch (error) {
        showNotice(`Download failed: ${error.message}`, "warning");
      } finally {
        button.disabled = false;
      }
    });
  });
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
  table.innerHTML = `<thead><tr><th>When</th><th>Kind</th><th>BOM file</th><th>Yarn master</th><th>Checked</th><th>OK</th><th>NOT OK</th><th>Skipped</th><th></th></tr></thead><tbody>${
    rows.map((entry) => `<tr><td>${escapeHtml(formatDate(entry.at))}</td><td>${escapeHtml(entry.kind === "recheck" ? "Recheck" : "Check")}</td><td>${escapeHtml(entry.bomFile || "")}</td><td>${escapeHtml(formatDate(entry.yarnMasterAt))}</td><td>${escapeHtml(Number(entry.totals?.checked || 0))}</td><td>${escapeHtml(Number(entry.totals?.ok || 0))}</td><td>${escapeHtml(Number(entry.totals?.notOk || 0))}</td><td>${escapeHtml(Number(entry.totals?.skipped || 0))}</td><td><button type="button" class="secondary bom-check-history-btn" data-history-view="${escapeHtml(entry.id || "")}">View</button> <button type="button" class="secondary bom-check-history-btn" data-history-download="${escapeHtml(entry.id || "")}">Download</button></td></tr>`).join("")
  }</tbody>`;
  table.querySelectorAll("[data-history-view]").forEach((button) => {
    button.addEventListener("click", async () => {
      button.disabled = true;
      try {
        const result = await window.erp.getBomCheckV2HistoryResult({ id: button.dataset.historyView });
        if (!result.ok) { showNotice(result.message, "warning"); return; }
        state.bomCheckViewingHistory = { entry: result.entry, rows: result.rows, totals: result.entry.totals };
        renderBomCheckState();
        $("#bomCheckResultsCard")?.scrollIntoView({ behavior: "smooth", block: "start" });
      } catch (error) {
        showNotice(`Could not open that check: ${error.message}`, "warning");
      } finally {
        button.disabled = false;
      }
    });
  });
  table.querySelectorAll("[data-history-download]").forEach((button) => {
    button.addEventListener("click", async () => {
      button.disabled = true;
      try {
        const result = await window.erp.downloadBomCheckV2History({ id: button.dataset.historyDownload });
        showNotice(result.message, result.ok ? "success" : "warning");
        if (result.ok) {
          state.lastDownloadedFile = result.path;
          $("#downloadedFileName").textContent = result.path.split(/[\\/]/).pop();
          $("#downloadComplete").classList.remove("hidden");
        }
      } catch (error) {
        showNotice(`Download failed: ${error.message}`, "warning");
      } finally {
        button.disabled = false;
      }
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
  if ($("#characteristicsReadyInfo")) $("#characteristicsReadyInfo").textContent = characteristics.ready ? `${Number(characteristics.importedRows || 0).toLocaleString()} SAP-ready characteristics rows ready · Excel format` : "Process a Material Code file to prepare the Characteristics Upload Ready file.";
}

// SAP Assistant (1.0.26): searchable reference tables + guides. The sheet
// list comes from erp:get-sap-assistant-state; one sheet page at a time
// comes from erp:get-sap-assistant-sheet (server-side search + paging).
async function refreshSapAssistantState() {
  try {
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
    countsEl.textContent = sheets.length ? `${sheets.length} sheets · ${total.toLocaleString()} rows` : "";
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
      resultEl.innerHTML = `<b>Last merge — ${escapeHtml(last.filename || "")}</b><span>${Number(last.added || 0).toLocaleString()} new · ${Number(last.updated || 0).toLocaleString()} updated · ${Number(last.unchanged || 0).toLocaleString()} unchanged · ${Number(last.skipped || 0).toLocaleString()} skipped${last.at ? ` · ${formatDate(last.at)}` : ""}</span>`;
    } else {
      resultEl.classList.add("hidden");
      resultEl.innerHTML = "";
    }
  }
  renderSapAssistantSheetList();
}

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
  if (countEl) countEl.textContent = `${Number(data.total || 0).toLocaleString()} rows${state.sapAssistantSheet.query ? ` matching "${state.sapAssistantSheet.query}"` : ""}`;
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
      const head = `<thead><tr>${(data.columns || []).map((c) => `<th>${escapeHtml(c)}</th>`).join("")}</tr></thead>`;
      const body = data.rows.length
        ? `<tbody>${data.rows.map((row) => `<tr>${(data.columns || []).map((c) => `<td>${escapeHtml(row[c] ?? "")}</td>`).join("")}</tr>`).join("")}</tbody>`
        : `<tbody><tr><td colspan="${(data.columns || []).length || 1}">No rows match.</td></tr></tbody>`;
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

// Knitting Team renderer (desktop, 1.0.30). Search-first: a big ID/name
// search box is the way in — type an ID or a name, click a result for
// the full detail. No floor-wise tables, no filter drill-down (removed
// 1.0.30 on the user's order). The org tree was removed 1.0.43; the
// supervisor shown in a detail comes ONLY from column J (1.0.44).
// Salary renders per year ("Salary 2026", "Salary 2027") and ONLY for
// rows the main process left visible for this user (the main process
// strips the value for everyone else, so a renderer bug cannot leak it).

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
      resultEl.innerHTML = `<b>Last merge — ${escapeHtml(last.filename || "")}</b><span>${Number(last.added || 0).toLocaleString()} new · ${Number(last.updated || 0).toLocaleString()} updated · ${Number(last.unchanged || 0).toLocaleString()} unchanged · ${Number(last.skipped || 0).toLocaleString()} skipped${last.at ? ` · ${formatDate(last.at)}` : ""}</span>`;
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
  if (!want.department && !want.floor && !want.designation && !want.supervisor && !want.shift && !want.group) {
    next = null;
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
      ${t.head ? `<button type="button" class="mp-dir-team-head" data-mp-person="${escapeHtml(String(t.head.id))}">${escapeHtml(t.head.name)}</button><span class="mp-dir-team-head-role">${t.head.teamHead ? "Team Head" : escapeHtml(t.head.designation || "")}</span>` : ""}
      <span class="mp-dir-team-count">${Number(t.rows).toLocaleString()} ${t.rows === 1 ? "Member" : "Members"}</span>
      <button type="button" class="btn mp-dir-view" data-mp-scope='${escapeHtml(JSON.stringify({ group: t.name }))}'>View Team</button>
    </article>`).join("");
  const floorCards = (dir.floors || []).map((f) => `
    <article class="mp-dir-floor">
      <header>${escapeHtml(f.floor)}</header>
      <div class="mp-dir-floor-body">
        ${f.incharge ? `${mpDirectoryAvatar(f.incharge)}
        <button type="button" class="mp-dir-head-name" data-mp-person="${escapeHtml(String(f.incharge.id))}">${escapeHtml(f.incharge.name)}</button>
        <span class="mp-dir-head-role">Floor Incharge</span>` : `<span class="mp-dir-head-role">Floor Incharge —</span>`}
        <p class="mp-dir-floor-line"><b>Shift Incharge:</b> ${f.shiftIncharges?.length ? escapeHtml(f.shiftIncharges.slice(0, 3).map((s) => s.name).join(", ")) + (f.shiftIncharges.length > 3 ? ` +${f.shiftIncharges.length - 3} more` : "") : "—"}</p>
        <p class="mp-dir-floor-line"><b>M/C Operator:</b> ${Number(f.mcOperators || 0).toLocaleString()} Members</p>
        <p class="mp-dir-floor-line"><b>Total:</b> ${Number(f.rows || 0).toLocaleString()} people</p>
        <button type="button" class="btn mp-dir-view" data-mp-scope='${escapeHtml(JSON.stringify({ floor: f.floor }))}'>View Floor</button>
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
    ${tab === "department"
      ? `<div class="mp-dir-teams">${teamCards}</div>`
      : `<h4 class="mp-dir-floors-title">🏭 Knitting Floor Teams</h4><div class="mp-dir-floors">${floorCards}</div>`}
  </section>`;
}

function renderManpowerDashboard(agg, supervisorIds) {
  const el = $("#manpowerDashboard");
  if (!el) return;
  if (!agg) { el.innerHTML = ""; return; }
  const scope = state.manpowerScope || null;
  const deptTitle = (dept) => (dept === "Knitting" ? "Circular Knitting" : dept === "Flat Knitting" ? "Flat Knitting" : dept);
  const deptPickerLabel = (dept) => (dept === "Knitting" ? "Circular knitting" : dept === "Flat Knitting" ? "Flat knitting" : dept);
  // The nested floor under Flat Knitting is the floor value "Flat
  // Knitting" itself — display it as "Flat knit" (like Machine Profile)
  // so the category and the row do not read identically.
  const floorLabel = (dept, floor) => (dept === "Flat Knitting" && floor === "Flat Knitting" ? "Flat knit" : floor);
  const groupList = (title, entries, key) => {
    if (!entries?.length) return "";
    return `<div class="mcp-group"><h4>${escapeHtml(title)}</h4><ul>${entries.map((e) => `<li><button type="button" class="mcp-group-link" data-mp-scope='${escapeHtml(JSON.stringify({ [key]: e.key }))}'>${escapeHtml(String(e.key))}</button><span>${Number(e.rows).toLocaleString()}</span></li>`).join("")}</ul></div>`;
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
    return `<div class="mcp-group"><h4>${escapeHtml("Supervisor-wise")}</h4><ul>${entries.map((e) => `<li><button type="button" class="mcp-group-link" data-mp-scope='${escapeHtml(JSON.stringify({ supervisor: e.key }))}'>${escapeHtml(String(e.key))}</button><span>${Number(e.rows).toLocaleString()}</span></li>`).join("")}</ul></div>`;
  };
  // Floor-wise FIRST: two top-level categories — Circular knitting on
  // top, Flat knitting below (user order 2026-12-10) — each with its
  // floors nested underneath. Clicking a category filters to that
  // department; clicking a floor filters to that floor.
  const floorWise = (tree) => {
    if (!tree?.length) return "";
    const rows = tree.map((d) => {
      const deptSelected = !!scope && scope.department === d.department && !scope.floor;
      const cat = `<li><button type="button" class="mcp-group-link mcp-floor-cat${deptSelected ? " selected" : ""}" data-mp-scope='${escapeHtml(JSON.stringify({ department: d.department }))}'>${escapeHtml(deptPickerLabel(d.department))}</button><span>${Number(d.rows).toLocaleString()}</span></li>`;
      const floors = (d.floors || []).map((f) => {
        const selected = !!scope && scope.department === d.department && scope.floor === f.key;
        return `<li class="mcp-floor-sub"><button type="button" class="mcp-group-link${selected ? " selected" : ""}" data-mp-scope='${escapeHtml(JSON.stringify({ department: d.department, floor: f.key }))}'>${escapeHtml(floorLabel(d.department, f.key))}</button><span>${Number(f.rows).toLocaleString()}</span></li>`;
      }).join("");
      return cat + floors;
    }).join("");
    return `<div class="mcp-group"><h4>${escapeHtml("Floor-wise")}</h4><ul>${rows}<li><button type="button" class="mcp-group-link mcp-floor-all${!scope ? " selected" : ""}" data-mp-scope='{}'>${escapeHtml("All floors")}</button><span>${Number(agg.total || 0).toLocaleString()}</span></li></ul></div>`;
  };
  // Scope note names every part of the combined scope, e.g. "Unit-1 ·
  // Supervisor Faisal Reza Shahajahan · 15 people".
  const scopeParts = [];
  if (scope?.floor) scopeParts.push(floorLabel(scope.department, scope.floor));
  else if (scope?.department) scopeParts.push(deptTitle(scope.department));
  if (scope?.designation) scopeParts.push(scope.designation);
  if (scope?.supervisor) scopeParts.push(`Supervisor ${scope.supervisor}`);
  if (scope?.shift) scopeParts.push(scope.shift);
  if (scope?.group) scopeParts.push(`Group ${scope.group}`);
  const scopeNote = scope
    ? `<p class="mcp-scope-note">Showing ${escapeHtml(scopeParts.join(" · "))} · ${Number(agg.scopeTotal || 0).toLocaleString()} ${agg.scopeTotal === 1 ? "person" : "people"} — click the selected row or card again, or "Clear", to show all people.</p>`
    : "";
  el.innerHTML = renderManpowerDirectory(agg) + scopeNote +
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
  const card = (label, value, note, filter, selected) => `<article class="mp-card${selected ? " selected" : ""}" tabindex="0" data-mp-scope='${escapeHtml(JSON.stringify(filter))}'><small>${escapeHtml(label)}</small><strong>${Number(value).toLocaleString()}</strong><span>${escapeHtml(note)}</span></article>`;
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
  sel.innerHTML = `<option value="">All floors</option>` + floors.map((f) => `<option value="${escapeHtml(f)}">${escapeHtml(f)}</option>`).join("");
  sel.value = floors.includes(current) ? current : "";
  if (sel.value !== current && state.manpowerScope) {
    const next = { ...state.manpowerScope, floor: "" };
    state.manpowerScope = (!next.department && !next.designation && !next.supervisor && !next.shift && !next.group) ? null : next;
  }
}

async function loadManpowerPeople() {
  const current = state.manpowerPeople;
  if (!current) return;
  const scope = state.manpowerScope || null;
  // Empty search and no scope shows the hint, not all 573 people — no IPC call.
  if (!current.query && !scope) {
    current.data = { ok: true, total: 0, page: 1, pageSize: 100, pages: 1, rows: [] };
    renderManpowerPeople();
    return;
  }
  try {
    const result = await window.erp.getManpowerPeople({ query: current.query, ...(scope || {}), page: current.page, pageSize: 100 });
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

function mpLatestSalaryYear(data) {
  const years = Array.isArray(data?.salaryYears) ? data.salaryYears : [];
  return years.length ? years[years.length - 1] : "2026";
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
  if (scope?.group) scopeParts.push(`Group ${scope.group}`);
  const scopeLabel = scopeParts.length ? ` (${scopeParts.join(" · ")})` : "";
  if (current.query) return `No one matches "${escapeHtml(current.query)}"${scopeLabel}. Check the ID or the spelling of the name.`;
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
  if (!current.query && !state.manpowerScope) {
    if (countEl) countEl.textContent = "";
    if (tableEl) {
      tableEl.innerHTML = `<tbody><tr><td colspan="7" class="mp-search-hint">Search by ID or name — type an ID (e.g. 31001625) or a name (e.g. Zakaria) to find one person, or click a card or a dashboard row above to browse a group.</td></tr></tbody>`;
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
  if (scope?.group) scopeParts.push(`Group ${scope.group}`);
  const scopeSuffix = scopeParts.length ? ` · ${scopeParts.join(" · ")}` : "";
  if (countEl) {
    countEl.textContent = current.query
      ? `${Number(data.total || 0).toLocaleString()} ${data.total === 1 ? "person" : "people"} matching "${current.query}"${scopeSuffix}`
      : `${Number(data.total || 0).toLocaleString()} ${data.total === 1 ? "person" : "people"}${scopeSuffix}`;
  }
  const salaryAllowed = !!data.salaryAllowed;
  const salaryYear = mpLatestSalaryYear(data);
  const head = `<thead><tr><th>ID</th><th>Name</th><th>Designation</th><th>Department</th><th>Floor</th><th>Shift</th>${salaryAllowed ? `<th>Salary ${escapeHtml(salaryYear)}</th>` : ""}</tr></thead>`;
  const body = data.rows.length
    ? `<tbody>${data.rows.map((row) => `<tr class="z-summary-row" tabindex="0" data-mp-person="${escapeHtml(String(row.id))}"><td>${escapeHtml(String(row.id))}</td><td>${escapeHtml(row.name || "")}</td><td>${escapeHtml(row.designation || "")}</td><td>${escapeHtml(row.department || "")}</td><td>${escapeHtml(row.floor || "")}</td><td>${escapeHtml(row.shift || "")}</td>${salaryAllowed ? `<td class="numeric-cell">${row.salary == null ? "" : Number(row.salary).toLocaleString()}</td>` : ""}</tr>`).join("")}</tbody>`
    : `<tbody><tr><td colspan="${salaryAllowed ? 7 : 6}">${mpNoMatchText(current)}</td></tr></tbody>`;
  if (tableEl) tableEl.innerHTML = head + body;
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
const MP_BUNDLED_PHOTOS = {"31001625": "data:image/jpeg;base64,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", "31003612": "data:image/jpeg;base64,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", "31006155": "data:image/jpeg;base64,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", "32000880": "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAYEBAUEBAYFBQUGBgYHCQ4JCQgICRINDQoOFRIWFhUSFBQXGiEcFxgfGRQUHScdHyIjJSUlFhwpLCgkKyEkJST/2wBDAQYGBgkICREJCREkGBQYJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCT/wAARCAEAAQADASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwD0sClFAPNOArtOQMUEYp200uKYDMUYp+2lC0wIwKeopwWnhKQCAU7FOAwKcFpARgUpGBkngVl674q0bw1EX1G9jjfaWWEHMj/RRzXh3j74tXHiC5ksraU2tkp2iENzJx/Fjr9OlTKaRcYNnr2q/EnwrpDPHLqsU0yHBit/nbPpxxn8a5O++O0EbYs9Hcx8/vJ5MY+oH+NeRzTwRKojaGNmUM37vJ/AcVm6jfLOwilKhehO0oKxdVmqpo9Yf436lcPuiTT7fr8hBcn8yKfbfGPXZTu8jTnQc8Hk+33uteNzQWuyIW0hYMMOCcg/px+dSMZLSNRG3mIegD4I+hNLnl3K5I9j37TPjNbXHy32lzW7j7xRwwH4HH867XSfEuka4o+xXkckmMtEeHX6qea+TI725lQxwTIxBztkO3Pt7GrGna2bCTLStHKvIXPQ+xHT8OKaqtbkummfXuA3Q5pCK8D0D4zappsEX2h0vo8gMsx+cD2Yf1zXrPg/x/o/jBClrL5d0n3oHPP1HrWsZpmcqbR0eKTFSbaTHtVmZEVpCMVLik20ARtwKjqcjPamFKAGUU7Z7UjDFADCKYcU4moyaYDWHNNNOpDTEWAtPA5pVpwFSMMUoFLilA5oANlKFp4XPanhOKYyMLTgvNP2U5VpARuViRndlVFGWZjgAepNeU+OPjPbWvm6f4ekgmblGvN/yg/7A7/Wofjf4ywI/DdnOSrfPeeWckjtGfzyfoK8E1SeWzc20WI06qxA57YHqaxqVOiNoQ6s2rvUWvrjzZbh3u2Gd4+eQ89TniqtzbWulLF5c6pcEZffhyPbkgZ/Cuan1J4EMMJKnp8vVj9a6fwj8ONQ190uZ43VGGRkcVyzqqCvI6adJzdomLPdS3LsFmlLMcfcUDH4VCmmTr833yf7vH+Fe46Z8HLZIFEwYnqcDFaUPwltLY5RM59FrjeYQO6OWze54Mlhe7MBGHzcNnvWtZ+GNQvQVktdyH+LGCK9/wBM+HdqjhpYVYdwy/rXUWfg+whHywKOMYA4rKWP7G0cutufN0Xww1CQFo4pC/l7gev/AOuszXfh1rdmiTiGVzjbwDmvruHSYLcBI4lVR7dKnk8N2d3l2iXeR1IzUxxk2ypYKmlqfCMq39lP/pMUqnnIZcD/ACa6DwP4qu/DGt2V+kbvGsoyN2Nw+v0JH419PeJvhdo+qJJHJarvK8EcYr58+IPge58H3eHy0D8pycAgcYOenNddHFKbs9GcVfBuCutUe8eHfjBomstHFdQzWMjnCk4dCf8AeH9QK7tNkqB0YMpGQRXxzpeotPagjP7tsMFzlSPx5r1r4WfFA2UyabqshOnzFY4ZWIPksTjr/dJ/L2r0oVOjPNlT7HthWm7amZO9N2/WtjEj2imke1TFaawxQIhK1Ey5qcio2GKAICKjIwamYVGy0xMjxQRTttGPWmBaRKkWOlRRUwUVJRGI6UR1KEpwUZoCwwLingU7YKMUANxUGoXa6dp1zeMu4QRNIV9cDOKthK5b4qXa2Hw91uZi3NuYwF6ksQv9aTeg0rnyxq2v3Wrand3807s9xIzs7EgZJzgY9Og+lc9eX8szi2mUSy5+V8bWH+P1q7umaCdX6nlUz8q+px/X2rrfhD8Om8Y31xcXwf7Lb4CsONxP9K4KtRQi5M7aVNzkooT4d/DGbX547u5hYRKBtB7ivpbwr4UtbGFQyKFQAYA7Va0Pw7babbQxRRKixgAAD0rb8oRnAyozxivFnUlUlzS2Pep04048sRlzp1vt3RKB6VW+yJx8vStIKxHPTtUTowGcComk3c1hJrQqfZuQRwanihwfcd6lQE9RwKlVcHFSojcgjjB/H1qzGvWoEVieOMU/zCgx0PTNaRsjKV2Vb2LcSSM8V578S/CQ8RaHPHs3SbSUPXBr0guHBQ8kjFVruBfK2kZ4xUNtPmRSs1ys+HYrKTRdYe2chQSUkwehqxLdY2kEIvIB9x1B/wAa7/41eE49M103kceyCUFywGNr/wCHr/8AWrzV/lJjnBMWTtJ7EjgH0r3KNTngpHg16fs5uJ9b/DDxE/inwVp99MMTqphlx/eXj+WD+NdSVrxf9mbU45dK1XTFuC7xSrN5bdlIxkfiMH8K9sYYHSu+DujgkrMiK1GwqYimlc1RJAVqN1qyUpjrmncRUK0wjmrDpUZXNAEOKNpqTbijbTEWlFSAU0dakFIocOafimKKeKQxcYpVFGaUUAL2rifjO8kfw51Tyl3M3ljJ/h+cc13CgVwPx0mEXw9uoyWAmmiQ49N2f6VMthx3R8rRiJpmSQgq+0MSeo7D8+a+h/gJA6aJM8ijMkhbhcfSvnISfatTwVAAIYjpX038GJBLopwoAXHOfavJxj9yx62CXv3PTYQCOe3SrAQkeveo7WMFck7R61OLq1RDtmT5euDnFedCLZ6kpWJkQlecCo3iDHFUbjX7C3ba91GD6Z5qSDVrWfmOQN34NU4CTJxDzinBMn6Uw3KEZB4PekkvI4VVm4BHWpUS3csoozjkZ605kBBGefpWFd+LNPsf9bMoz74xS2fjTSbkFkuEZfXPStOS5nJ2ZqFNpqOdsjGKhHiXS53VGmVCxwC3HNTThfvKcispxaKjK55V8ZrBLnTFMwBQZZTjoa+bNRkQOYmUCP7uSOK+o/jBEJPDjFkzsP3gOn/1q+WLyZd80Ab905yD12nP/wBYV34GV4WPOx0feuemfs83lpY+OEgZ8SXFq8QIJG48EZ7dAee9fThFfHPwzvW0vxjo1xGQNt0iZ6naxx+XNfY55ANetSeh5NTciK80hFSdaQitTMjIpjDipT0qM0EkLCo2WpmFR4pgREYFJT2phoAuCngUxakHWkMWlFFKKBi04DNGKctACjrXmP7Q7MvgeILuO68jBx2GD1r08VwfxxgM3w41FhjdG0bA+nzAf1qJ7Djuj5MTcsztGD9/qOf8819VfCiz/s7wdaSSjaZV8zJ9DXy6izSzW9paIWkkkA56ctjk+gr2fQLW9k1yxsdRvJbnRHkfy41nYqFVcqpA6DpxXl4inz2Tdj1sLPlbaVz0rWPFq82sV7bwKo+di4Brl9U1mSTT/LtdTBcnrHG7/qBXRT3eleHtPe4MVtAgycqgGRXEa18SNYuLCa402KOG3SQR7nb5gD0OPSs6dG7tE6p1LK8jnrxb9W82e+uXY5wFSTI/StHRvG76M6pc3mWIA/eHbgfjWbpOua1rks6PMyyQxs7yM5VRzwAckZP9KS2N3e3KwTFWY8kvjkVdXDtOzFSrJ+9E9bsPGFhdWKype2zQoNu/zVxn65rH8R/EOwht1VdTtWO7ARJlLZ9MA5rE+GHgLQNY0iW6bS7aaPzmLGZA+5ixxgHgADAqXxt8PdH8N61o+qWenW1v50zQbokChWZGAyBx1xg1wckOfl1O1znyc2hgak974gb/AEaC6lLYy2zgD8cUuk+GfEUM28JMsIOWXzYwW/Wm3tzqmmxNFbsoVs4dCCGGccHpWVq1zrmm29vPb3Rm85CTsckxvn7rE+3PSuuNNvRficlSaXvM9Ss7TWRbJ/xJLiRRgc3UJz+oNXR4pvvDnzahp2pLYpkuwg83aP8AgBJwK8/8P+KvFdnpzXc8wuYxIFWAgl2GOSPpXeeH/GVprdt5gBSRDho5Bgg1nNcukkVCXMrxZOninwv8QLCfT9M1W2uriWNisGCHwBydpA6Zr5X1rTxpWoXVseWSV1PqOeP5frXsWneGIvCMi6xZJczaizylmiOVCu3AUdcgAfrXmXjF7aXVb3UhdxzrdyMwGNrxvn50df4SD+da4ZQjJ8j0ObFOTiudEfgSOL/hK9JRwWRb2EnAzkFhxX2jjgYr5D+EenG6+IWk2ksaybbnexVeMKCc+2OK+vjxXq0tjyau4zFIV4p1BrYyI2HFROOKnPSomFAiE0wipiKjYUCInqI1M4qBjTAug09eajUZNTKtIY4dKcBQFpwWgYuKXFKBTsUAItZfijS7fW9Cu9MunVEuk8sM3Y9j+eK1cVz3ju0F1oikg/u5VaubFVHTpSmuh1YKlGrXjCWzPm3xJ8INV8LarbTNfCa0muPKSSIEMS3G0+nevbo/Bmm6HaxDT4ikcIUFQxPsT71R8aQS2fhqwvZmYiCeOTL/ADYycf1FdxZItyoZxlWXBHsRXhTqymotnvRpRpylGJxd/wCGf7QniS63ywIdyp2JqxL4djkQp9hQqT3Arr57KRAMBZfQhsN+INVp7WZsCKFznn7w/wAap1X0ZUYI4a90BbWLy0SOPPJVP/1VXufDQvdFuI3hZHdR5e3hw2QQR79vxrtTY+XmT7M00g7Fxj9M1WMjzXsIZQhjO5o1Ofm7c+gpOtJbFqkpKxq+BPDcPhvw+tio/wBXHhiT1fqT+dL4+8Px+I/DstgSVkdA8Tj+CRTlT+YFbFnkWbfNkMcYqxLGHtCW6r0qdXqh2Wz2PKLPwqLfR7OGyZnSJTvSQ5YuSSc+4PFPttGgjf8AexsrdxnH6V1c8TWl001s+zz2DPE4yrHuR6ZqxLaG4jEsiRq2OMof8aXtZPdj9koqyRiR2FokG1Qm7p8yHNRR+FLdZTexR4KAklRjdW/Bpc0uWLxbSOAFJ/rWtb2iQhTKzSYIIGABn6DrUqTe4nGxlWmlRWkaI0YLqufXmvGNb+Fth4n+KV5BcO9vC4FxKYiAWB59PWve71o1O7GT2FeZ6ZdrefFHUvOuFhAhEaKercjoO44p0pOPM12MqkVNxi11Njw54U8DeCdVtV02y2agu5BcMzMxLDncc45r0FhXJ6tpax6jZyQx5zIhB7V1zivSyyrOXNGXSx5+bUYQ5JR63I+KaacRTTmvXPGGHimNzUjDimEUCYw1G3WpSuKjYUCIH5qErzVlhURFMCyi1MBio1FSrSGOFPApoHFOoGKKUGm0vWkA8VFf2y3djNCwyGU1IKkU8VE4KcXF9S6c3CSkuh5b8Q9VV7FNPhBbEkUfl+uGH+FdppELJCgJywUfyrnvE/hJr65uNUgcSGH70G3nd7Vv6Uzxw7nJy4DYIxjI6V8xays+h9XNptSXU1Ui3HB5zSywIp3A5OKhW7x069iagnvNqdaSki4xbKms6jHptszj72PzrI0fUbKz0q61XUJY4GYszvIcBFFOu0bUbkbh+7U5PvVXV/DVvqlsY33bfvEA8Nj1FEbs0laKsaHh7xnpfiK0a50e9hubdW2Eofut6EHkVc1nxTaaJpMuo6jcJDaQjLOcn9Bya46LQzpcZ/s8Rwk9VRcBh70ttp99fThL0rJAVz5eOB+fetOV302MPaK3mbI8T6N4r8PPdaVcrK2MxsMhg3pg81b8N667oLa8GJV6g1X0zw1Y6SWnSAb8ZLL39gKm1HTlMiXNuMSDnjjcPSs5xa1NqcotWOtgeIqNmCetSTOpToM1gabf70ABrTM+5dtL2mhEoa3K92BsOScjkGvG7+2nm1+51m2Qmaxl2kZ/gbJz9OB+dewzfvEYD6YrFtvC9tFdT42JaXXF0gYgt6AelOMkosi3vp9h/hPUH1+GGWbJNvIeD34rrjWVoVhb6fG8FnF5VtESqZOSx7kmtMnNe1llPlo37s8XNqvPW5VskIaYaeaaa9I8sbSEUpprUANPNRN1p7GozQIY1RtUjdKiamItrUimoVNSKaQyUGncVHnilU0DHinAU0UooAeKUGmg0oNIClqFo53MjbC5ySPaqUgaOQ568Zz9K2JMq3mBd4A+7WW0ksrO88DQlmO0N1I9a+cxFGUJybWh9LQrwnTik9V95Dvz+FU7uQhSuevHNXGwC2TWfq8bC23RjJ5zXEkd19CsZlgPytnaRVlbsA7SVXIyWPb6159qlxrl1eiLS4UXnl5c4/Ic1fTQ9a1AAanfTYUY2W2FUfTPNdcUktDnSc3qdG2oaeFKNdpuPBOePwqSHULFLjzXkXGP4TnNc0PCFoH+e41DJPG6YY/QVc/4RKzYgNeXroeNizhcfiKu3S51KjDc6pNQsLiINHdKWP8AC3BFVZ9ViDDPAB65681zs3gexlCtAdQVgc7vtRwfzrI1Pwj4ghKvaau5jj58qVA5OP8Aa4qH6mFSmo/CegIAJVkhwofr7mrrSOEBz2rnPC011cRxLcq25R82ema6QZKHK4JrlmkpaGkZNx1JLf5kDdzzzVm2tjMrEYBDcg+lVlxHGM9uams7ORpxeR3LorLsaMjI47j3rajRlV92Kuc9atGn70nY0yiR8IAPXFMoACjApCcV9JQp+zpqD6HzeIqe0qOS6hkU00E0hNbGIHpUbHinGmPxQAxjUZNObkVGaCRCaYRTj3ptMCwKeDmolOakB9KGNDgaeKjFPFIY8U7NMBpaAHg04Go804GgCSquppm380ZzEcnHp3qyDS8MCCMg8EGs6kFOLi+pdKbhJSXQwnIYZUjnnNVLyT/R2GetLdMdPuZLdslRyhPp6VSuHZyF7Ma+VqQcJNM+rpT5o3QaVZIE5UE5z0rQexD5bJU+1LYmMAKrYbuK0cK4C4yxHReppq7HoctdaFJdO2JHC/lUcXhh4z8hdWPXmuqa5hi+U8HoM9fpVYapDIWWJwZBzj8ea1V9gdtyrZ6K9sg8x2JPrzV77KoUk4OatW14ssJd+NpwwI+7VS61CGPkEbT1rKaaBNGZtayum2qQrntWhFKG6k1nyajBdFyGXCEYI7jipBIigPkEdc1k07jui1dzAAIOC1bduhjt41PBC81zlgDqGoo7DCZ4HsK6cmvbyymtZ/I8XM6mqj8xM00mlzTWr1zyRDTScUE4ppagBSajLZNKTTGNAhrUw9admmmgQw00mlaoyaYFlTTqYKep5oGPBqQVEDUimkMfTqj3Uu6gCTIpRTM04UAPFOApgrhPjB41Twt4altLaYLqV8pjjAPzIh+8/txwPc+1IDSudV0/X47mewl8+O3ma2dwOC64zg9xz1rmr/UZ7JWQ/NySpz2963/hn4daD4M6JcBCZJBLcy4HJV5CQfwAFZOsWikOGj3kA185i48tZ32Z9Jg5c1FW6Gb4f8X/AGjUUtHcJuIQE9XY5OAfoK7K0vd8r3MjEW+0KoHXcc9T2GBXlQDaZqLT28AXyv8AVupG4MRgnJ9tw/HvXb+Hr03mmyteymONMM5AwFIBGevocA+3vXRToQdpIxqV5RdnsW9W1O5tL5lfAdoDNEA3yscZwPpgVy+kalIJ5LhEIkYrGI92G3jAJz6HBNWtdu2giSSQRoWgMabmzsIIXHGcbkyDXDeGtQlbxQd0zvawxCOSXO05G7sB1y3+elaewS1M3iW1Y9w0xheWYhjyzOxcu3VjnJFc/q949laSL5iJ58oSAsehL9B+p/CrVvrEOmP9pWRSLeFgEOdrZbqD68c/QVzviDUUv5YbYb2O3z5GA/1ShFAKk98j9aHQi9WL6xJaIrw6pcmaeFY9sDhWx13ds46Dn+Vb+nvPKoMp2joF9qwNJgigO5QxwNqYbOV9/wCddNYwM+MgivNrtKTsehQTcVctajrX/CMaRPrP2VrmK1KNMinlYywUsPpurqrK9t9SsoL21lWWCdBJG69wajbwsNS8Ca7C6fvL6ylijB9ApIP54/KvGPgl8QYbCM+H9VnEcUj7raRzwjHqh9AT09zXuZdDlo6ni5hLmqu3Q9wprUpOKjY13HAIxFRk0MaYTQIXOaYSM0pNNNMQE0wmlY00mgBrGozTyaYaALCsPWnBuahWng96AJQacDTFOMU8EUDHinCowacDzQMlFOHNc14g+IHhzwyCuoalH5w/5YQ/PJ+Q6fjivO9Y+PtxPvXRNPS3j6Ca5+Zj9FHA/WlYdj0rxl4203wXprXN26vcuD5FsD80jf0Hqa+YvFHiC98SahPf6hKZJ5SSfRR2AHYCk1jW73Wr2S9v7mS4mkPLuc/h7D2rIkYtmqsWlY+2fg3NHd/Czw2ygFPsKoR15GQf5VmeMfCbWJe6tkLWr8nH/LL2PtWR+y/rY1P4aLZMf3mm3UkBGeisd4/9CNeuuiyIUZQysMEEZBFebiaEal4yOvD15UXzI+cb7SgJORx16VVuPtTQ/ZkCiNRjaBw2e5+n1r1vxR4FZQ91pce9OrW/cf7v+FcFJZ+UThehwQR0Pp7V5Eva0HZnswdKuro42e1muXJvldiAwjYfwZ46d+g/Gs+7tJLiHybaBYtuFJx97n/6wP4V38lmky4IXpmq40uPrj2rN4mVzSOGjbQ521muowoxvfYq7yORgdPpnJqyun3F7P5jFgOhI43f5FbaaYiHIXOfQZrRtbIJj5cZqZYiT6jjh4roQaVpO1UUDhQAK7bw54fOoT4IKwIQXb+g96Z4c8Ny6mVbDRWw+9Jjk+y16Fa2sNlAlvboEjQYAFdOFwrm+eexyYvFqC5IbkN+YrXTZ+AsUULHHoApr4DhmO8tngk/lmvt/wCKGrf2J8Ptfvs4ZLKRVP8AtMNo/U18MR5UAGvoKK0PDk9T2b4dfGUafFFpHiJpJIFwsN795kHo/cgevWvZ7a6t763W4tZo54XGVeNgwI/CvjtDxWnpmu6npDb9Ov7i0cc5icqD9fWtbEOJ9ZMO9RtXg+ifHXXrErFqsFvfxjgsRsc/iOP0r0HRPjD4Z1gKk8smnyn+G4Hy5/3hx+eKCHFna0hNMguYLuITW08U0Tch42DKfxFONAhpNMbrTzTDQIbmkJoJphNAEitT1NQ5CjcxAA6k9qw9W8feHtF3Ca/SaRf+WcHzn9OB+dMdjpQ2KS4vLeyhM1zPFBEOryMFH5mvHdd+Nl3IGTSrWO2XtJJ87/l0H6153rXijUdZlMt9eS3Dn++3A+g7UWKUT27xD8ZdB0gNHYB9RnH935Ywf949fwFeV+Jvi74h10PELv7Hbtx5Nt8vHuepriJrgvznNU3YlqRaii2JJLyXLs2Cck5qzv7DG0cAVXhUxwjP3jUqDIpoY9iMYxVZzzU7YA5qnNJvOF6DqaGB7f8AsneIhZ+J9Y0GSTCXsInjX/bQ8/8AjrfpX1N1r4F+HHiF/CnjrSNVRtqxXCrJ7o3ysPyJr72gkWWJXU5VgCDXPVWtyojiK5zxL4MttbDXFuwtr3HEgHyv7OO/1610uKSuecFNcsloawqSg+aLszwzULG50y9e0v7drecdOflceqnoRTYLcE88/WvZNe0/Tb7TpF1Tykt1GTLIwTy/cMeleVf2LJd3DN4e1nS9SsslfMacI6EdiMc/UV5NfATTvTV0ezh8whJWqaMekUaJ82AAPwro/DPhRtTKXd0rR2nVV6GX/AUeEfBbyTG41u6tbiSMgi0hkDhfQue/0r0FVCgAAADsK0w2Bt71X7jHFY7TlpP5jIoUgjWOJFRFGAqjAAp+KWkPSvUPJPGf2o9f/s3wDDpqSbZNRukQgd0T5j+u2vlVW3Y717B+1TrzX3jKx0hDmOxtt5Hbe5yf0ArxhWK4I/EV1wVkQy7G/GDTmbHSoY3DDinn17VoSOZtyZI6daaspU8HFNXIOBTX+Q7SPpSGbGkeJNS0aQSWF9PbN1/duQD9R0NeiaD8b9Rg2x6tbxXid5E+ST/A/lXkO7FSxyY60xWPprRviL4d1sKsd6LeVv8AlncfIc/XofzrotwYblIIPQjpXyalyw4zW7o3jTWdGI+x6hNGg/g3ZU/geKLEcp9JGo2ry3RvjPMNqarYpKO8sB2t/wB8nj+VdxpHjLQteCizv4xKf+WMvyP+R6/hSsS0zxDW/G+sa2T9svpSn/PNTtQfgK56S8J75FVHlzk1EX4znrTuakstyTxVZ3Ld6GJJxUbGkxiMx71EbhbciSRGZF5IFPJ45pjDeMGkBYh1a0vjiOdAf7p4NXA4jTJ6+lYUmkxXByUC/wC10q5a2/2WLYJHkx3c5/KhN9QJ5JWk4PC/rTRz7CgDPenUwI3G1lI4IOQa+8/htrI17wNo2oZy0lsgb6gYP8q+DZR8tfW/7MWsm/8AAC2bNk2kzxj2Gc/1rKqvdGtz2EVxvxH+KOjfDuyX7VItxqU6MbayVvmfH8Tf3Vz3/Kr3jzxpb+CtFe8MZuLt8rb2y9ZG9/RR3NfFni258RXXim68QazPOzXpKzXMgPyIeAgXsAOAB2qcPSU5Lm2FUbUbo6Xx7438ReNjDdavcyiJizR26vsgUA/woPT1OTXJoYhqzHdbCPBzulcpnH94ck/1otbtLzT43SBv3UhVpySQx6hcdsAH86uBl/twSNdWUXOTIkO6Icdlx+HTrXvxpxsuVHnOT6k+jXt/p6vd2N5NbToyFZIrkxuv0APP9K9s8F/tCy6W1nY+L1mmglQf8TDYAyc4ywH3l9xyPevEIJBHYXOPsx+6fn4fr/D/AFrFvb6V7yO3tImW5EYBjlG4SM3TaMdwQajEUacoe8iqc5c2h+gdle22o2kV5ZzxXFvMgeOWJgyup6EEdalavmD4Fa74l+HcKWGpRzS6HO254ZCS1uT1aP29R3+tfSU+owPpTX9vKksJjLo6ngjFfPyhZ2PS6HxZ8Z9TGsfE7XZ1OUSbylPsoA/pXEEYq/rV2b/W9Ruyd3nXEj59csapmuogYCQODgip0n+X5utQEZ4pNvGDgg9R60wILrWYYiUiBmk9F6D6mi0uLqcF7jAA+6oHAFPisbZDmNFQ+napSMcHApa9QH5Lcg05DxUa+ncVIp7U0BIGJ4qZWNVwP/rU8MaYi0JSKlW5w2ckY6Yqlvpd1O4EHA5zUZ5YnPFO5Az2qPkt7UgFPJ4PFRseRinMffFN6nvSGMYHjjinRFeeOQaGUtTFOy5Xj5X+U/XtQBOSW60ooPBpQeKYhoPPFOANN707PpQAj9CMV7t+y74jXTI9et5lYxw7JlUdSzZAA+uK8KJyK9J/Z5vxb+N7iyJ4vLRsD/aRgw/TdUyV0NH0lrPh+TWFXVbhvMlI/wBWRwq+grA1fwnpOraZLbXFrFNHKu10Zf8AOK9G0oCSxCNzjis2/wBJiBkbG2s4y1sUz428e+CL3wVqrpiWSzmy1vIi4BC46+4HX86jWUzXljMiWVuGRCCfmQcYy/Xk9SD69K+jPib4e026+HmrS6jcC3EGJIJTn5ZOgUY/vZ2/jXzZaeH7yYWNvF9o864/1aqwUTZJAI9Oh717GEm5JnBXiosbrEkkVhLGscLsXUblPzDr90eh+npXq3wN+FYeBPFGqxl3kO60jlXlU6Bjn26dq8q03RDPqunLeXUgtjepFcTTH5YlJ55UccZPevtqKxiiEdraIq28ahUC9AoHGPbFYYyq07F4eC3MM+H4mHmvECTwBis7xVLN4T8H6q8b4tmtZWMZ/gbaTkf4V3htQFBPavMf2iLr7F8OtQIODIgiH/AmA/rXnKV3Y7D5GgJ8sE8k8mnmmxDCCnmtiBoIpgOen6088GmNGGOV+VvbpSGKOuTUgbKktyo5qIByQCAMdx0NOnG2HbnliF/xoAIiSuemamzxxTFXj2p4H04oAcDSdScUpOKM8dKYgXp1qQdKjUjNP3CmBWZjzTM07p1ppIH1qQEwc0oHbFHalU9qYDTwPeoZkyhx1HI+tWDg0xsE4PSkMcknmqrAdeadmq9t8pePng5H0NT5/OgQhPNOH6Ume1OUfypgB9q6H4YamNH+Ieg3LHCG6WFzns4Kf+zVzh+tNSZ7WaO4jJDwusikdiDkfypMEfoNpQ2LtNS30PmLgdO9UPDOoJq2k2WoRnKXMKTD/gSg/wBa0tQlENu7kgcZz6VzO/MX0PC/j/4gW20OHw/Cyo1zMLiSVv8AlmqcD8SW/SvCLFrIGyWWa6ePA84qAGXk5CZ9sdfeuj8f63/wk/ifU9QihlvIt7CMMMIsSLjP581i2wvs6agNtHlVEJO0ADecFvxz17e1fQ4alyKx5lapd3KU/k7R5d3JA3mjDEcAc/Mcdxx27mvsP4Z65Brvg3SruAn5LeOCQE5KyIoVgfyz+NfIlzBdGC4G23kijmVpOV+Ygt07kHnp7V69+zv4nbT9dufDN2JIFulMkULdFnXO4D0yuOP9mufHU+aN+xphpWdj6MkIKj3rwr9qzUBB4TsLMNg3N2ox6hQSf6V7kTl1FfM37V+pifXtE00NxDHJOw9yQB/I15EFqd7PDl4XNBPNGPeiuggB1prdeKXsDSY4oATdimMS8yL2UZ/Onr1zmmWw8x3f+8ePpSAsgZGO9OAxxTVzTgNw470wDil3AcUhBximtxQA4EYoJ/KmGg9PSgBjHmm5xTmHJpvQ0AGfYUZoLYpRt79qQB1PNNYU8nrgUhwKAK7N5UyP2Pyn6GrJxnNQSqJEYetOgfzIge/Q/WhAPA5pc46UUZwaYBkc01hx0pwAFB6UAfYf7POtnWPh1pqM26S0DWzf8AJA/TFdJ8V9ZfQfBOo3sUiJKsRSMseNzcD+deS/smar5lrrOlluYZVnUezDH81rqf2k9TFv4WtLDYztd3Ixg8LtGcn8amlDmrxQVJWg2fOV55Wwwy6gzAQhkWNSRuYglD6d8+4qHFgkNrtWdpORNnAB+bjb+Hr3q1NBcrHef6BFAEdI33D5oz2AycgnBzS3Ul9MouZpbZHWdh5a7QVbIJOAOnA9q+jSPJuVx9hWC6Dx3Ac48j5hhfm/i9ePTvVjw7rD+G9btdVtLpw9pNHMqSL94/xfpkfSpHN5Ncahuv7Z2KFpm3jE2GBwvHJzg8elVpUvLx4yYbeYtbFYwu3IVc88fxDaevNRUjdWKhKzPtzT7uLUIYLqBg0UsYkRh0IIyK+Qf2g9T/tL4n3ig5W2hSEex5J/nX0H8D9dbVvhzazyrsa1VrYjOeE4H6Yr5V8fah/anjfW7stnfdOoPsvy/wBK+eUOWbXY9S90mYXUUEDpRxjHWjtVgIQBTcge1PyDTMYI70AMmJSInHJ4H1qSBPLQKOwxUMrb5Y489PmNWFYDAHNIB2TnkAU4AgVGX/GlyTyMUwJDwuOtNK45pMgdaQsKAE6UxpBg0FuKZIdoJoBH/9k="};
// Bundled Job Descriptions (1.0.105, user Excel 2026-12-14): shown
// when the master has no Job Description for that Employee ID, so
// they appear after update without waiting for a manual Knitting Team
// Upload & Merge. A Job Description from the latest uploaded file
// always replaces the bundled one.
const MP_BUNDLED_JOB_DESCRIPTIONS = {"31001625":"1.\tFabric Material Code Creation & ERP-CTM Support\r\n2.\tFabric Requirement Verification\r\n3.\tMaterial Characteristics & SAP Master Data\r\n4.\tBOM, Routing & Batch Assignment\r\n5.\tSAP Order & BOM Verification\r\n6.\tOrder Sheet Checking & Coordination\r\n7.\tYarn Allocation Support\r\n8.\tKnitting Order Summary & Production Balance Monitoring\r\n9.\tCross-Functional Coordination","31003612":"1. Prepare and execute daily, weekly, and monthly production plans for Knitting and Collar sections.\r\n2. Ensure timely fabric and collar production according to buyer requirements and delivery schedules.\r\n3. Allocate knitting machines, manpower, and production capacity based on order priorities.\r\n4. Monitor daily production targets and ensure achievement of planned production.\r\n5. Coordinate with Merchandising, Marketing, Dyeing, and other related departments to ensure smooth production flow.\r\n6. Monitor yarn availability, fabric requirements, and collar materials to avoid production delays.\r\n7. Ensure proper machine utilization and minimize machine downtime and production losses.\r\n8. Monitor fabric and collar quality and take necessary action to reduce defects and rejection.\r\n9. Analyze production performance, identify bottlenecks, and implement improvement plans to increase productivity.\r\n10. Lead and supervise the Knitting and Collar teams to ensure production efficiency, quality, and on-time delivery."};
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
function mpJobDescription(person) {
  return (person && person.jobDescription) || MP_BUNDLED_JOB_DESCRIPTIONS[String(person && person.id)] || "";
}

function mpPersonPhoto(person) {
  return mpValidPhoto(person && person.photo) || MP_BUNDLED_PHOTOS[String(person && person.id)] || "";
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
  return entry ? (mpValidPhoto(entry.photo) || MP_BUNDLED_PHOTOS[String(id)] || "") : "";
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
    const photo = mpValidPhoto(entry.photo) || MP_BUNDLED_PHOTOS[own] || "";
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
    panel.innerHTML = `<b>Photo preview failed.</b><span>${escapeHtml(preview?.message || "Please try again.")}</span>`;
    return;
  }
  pendingManpowerPhotos = items;
  const unmatchedList = (preview.unmatched || []).slice(0, 20)
    .map((name) => escapeHtml(name)).join(", ");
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
  const salaryAllowed = !!detail.salaryAllowed;
  const canEditSop = !!state.manpower?.canEditSop;
  const canEditPhoto = !!state.manpower?.canEditPhoto;
  const personPhoto = mpPersonPhoto(p);
  const avatarInner = personPhoto
    ? `<img class="mp-profile-avatar-img" src="${personPhoto}" alt="">`
    : escapeHtml(initials(p.name || "User"));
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
  const field = (label, value) => `<div class="mp-detail-field"><small>${escapeHtml(label)}</small><strong>${escapeHtml(value == null || value === "" ? "—" : String(value))}</strong></div>`;
  const supervisorHtml = detail.supervisor
    ? `<button type="button" class="mp-link" data-mp-person="${escapeHtml(String(detail.supervisor.id))}">${escapeHtml(detail.supervisor.name)}</button>`
    : escapeHtml(p.supervisor || "—");
  // Salary, per year, labelled "Salary 2026" / "Salary 2027" — only the
  // years the main process left visible for this user (and this person).
  // The whole Salary section is omitted when nothing is visible, so the
  // word "Salary" never appears in the detail for a hidden user.
  let salarySection = "";
  if (salaryAllowed) {
    const years = Object.keys(p.salaryByYear || {}).filter((y) => /^\d{4}$/.test(y)).sort();
    let salaryFields = "";
    if (years.length) {
      salaryFields = years.map((y) => field(`Salary ${y}`, Number(p.salaryByYear[y]).toLocaleString())).join("");
    } else if (p.salary != null) {
      salaryFields = field(`Salary ${mpLatestSalaryYear(detail)}`, Number(p.salary).toLocaleString());
    }
    if (salaryFields) salarySection = `<section class="mp-profile-section"><h4>Salary</h4><div class="mp-detail-grid">${salaryFields}</div></section>`;
  }
  el.innerHTML = `
    <div class="mp-profile">
      <button type="button" class="mp-profile-back" id="manpowerBackToSearch">← Back to search</button>
      <div class="mp-profile-head">
        ${avatarHtml}
        <div class="mp-profile-id">
          <h3>${escapeHtml(p.name || "")}</h3>
          <span class="mp-profile-line mp-profile-designation">${escapeHtml(p.designation || "—")}</span>
          <span class="mp-profile-line mp-profile-workplace">${escapeHtml(mpWorkPlace(p) || "—")}</span>
          <span class="mp-profile-line mp-profile-empid">Employee ID ${escapeHtml(String(p.id))}</span>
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
          <div class="mp-detail-field"><small>Service Length</small><strong>${escapeHtml(mpServiceLength(p.joiningDate))}</strong></div>
          ${field("Joining Date", p.joiningDate)}
          ${field("Phone", p.phone)}
          ${field("IP Number", mpIpNumber(p))}
          ${field("Email", mpEmail(p))}
        </div>
      </section>
      ${salarySection}
      <section class="mp-profile-section"><h4>Supervisor</h4>
        <div class="mp-detail-field"><small>Supervisor</small><strong>${supervisorHtml}</strong></div>
      </section>
      <section class="mp-profile-section"><h4>Job Description</h4>
        <div class="mp-detail-field">${mpJobDescription(p) ? `<p class="mp-long-text">${escapeHtml(mpJobDescription(p))}</p>` : `<p class="z-summary-note">No Job Description yet.</p>`}</div>
      </section>
      <section class="mp-profile-section"><h4>SOP — what this person does and how</h4>
        <div class="mp-detail-field">
          <textarea id="manpowerSop" rows="4" ${canEditSop ? "" : "readonly"} placeholder="No SOP yet. An admin can write the SOP here.">${escapeHtml(p.sop || "")}</textarea>
          ${canEditSop ? `<button type="button" class="btn primary" id="manpowerSaveSop">Save SOP</button><span class="z-summary-note" id="manpowerSopSaved"></span>` : `<p class="z-summary-note">SOP is editable by Master User / Admin only.</p>`}
        </div>
      </section>
      <section class="mp-profile-section"><h4>Team below ${escapeHtml(p.name || "")} (${Number(detail.teamCount || 0)})</h4>
        ${detail.team?.length
          ? `<div class="table-scroll z-summary-table-scroll"><table><thead><tr><th>Name</th><th>Designation</th><th>Floor</th></tr></thead><tbody>${detail.team.map((t) => `<tr class="z-summary-row" tabindex="0" data-mp-person="${escapeHtml(String(t.id))}"><td>${escapeHtml(t.name || "")}</td><td>${escapeHtml(t.designation || "")}</td><td>${escapeHtml(t.floor || "")}</td></tr>`).join("")}</tbody></table></div>`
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
  $("#finishTypeMatches").textContent = `${state.filteredFinishType.length.toLocaleString()} matching records`;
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
  $("#materialMatches").textContent = `${state.filteredMaterials.length.toLocaleString()} matching records`;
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
  $("#summaryMatches").textContent = `${state.filteredSummary.length.toLocaleString()} matching records`;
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
  // Fetch-then-blob: an anchor straight to the file:// asset never
  // triggers will-download in Electron, so the click did nothing
  // (1.0.99 fix; same approach as the web renderer).
  try {
    const response = await fetch("assets/ZBOM-Production-Template.xlsx");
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
    showNotice(`Template file could not be downloaded: ${error.message}`, "warning");
  }
}
function prodExportExcel() {
  if (!ensureFileOpAllowed()) return;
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
  if (!ensureFileOpAllowed()) return;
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
const YD_STRIPE_STORAGE_KEY = "zbom-yd-stripe-calculator-v1";
let ydStripeState = null;
function ydLoadState() {
  if (ydStripeState) return ydStripeState;
  try {
    const raw = window.localStorage.getItem(YD_STRIPE_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && Array.isArray(parsed.rows) && parsed.rows.length > 0) {
        // 1.0.39: the top common-count field is gone — old saved states
        // may still carry its fields; they are ignored.
        ydStripeState = {
          totalKgs: parsed.totalKgs ?? "",
          // 1.0.36: rows carry a type (yarn / lycra / filament); rows saved
          // before types existed default to "yarn".
          rows: parsed.rows.map((r) => ({ count: r.count ?? "", color: r.color ?? "", course: r.course ?? "", sl: r.sl ?? "", type: ydRowType(r) })),
        };
        return ydStripeState;
      }
    }
  } catch (e) {}
  ydStripeState = ydEmptyState();
  return ydStripeState;
}
function ydSaveState() {
  try { window.localStorage.setItem(YD_STRIPE_STORAGE_KEY, JSON.stringify(ydStripeState)); } catch (e) {}
}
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
  if (!ensureFileOpAllowed()) return;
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


// Machine Profile renderer (desktop, 1.0.33). A page INSIDE the Circular
// Knitting module: two tabs (Circular / Flat Knitting), data-driven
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
      resultEl.innerHTML = `<b>Last merge — ${escapeHtml(last.filename || "")}</b><span>${Number(last.added || 0).toLocaleString()} new · ${Number(last.updated || 0).toLocaleString()} updated · ${Number(last.unchanged || 0).toLocaleString()} unchanged · ${Number(last.skipped || 0).toLocaleString()} skipped${last.at ? ` · ${formatDate(last.at)}` : ""}</span>`;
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
  const card = (label, value, note, filter, selected) => `<article class="mcp-card${selected ? " selected" : ""}" tabindex="0" data-mcp-filter='${escapeHtml(JSON.stringify(filter))}'><small>${escapeHtml(label)}</small><strong>${Number(value).toLocaleString()}</strong><span>${escapeHtml(note)}</span></article>`;
  const groupList = (title, entries, key) => {
    if (!entries?.length) return "";
    return `<div class="mcp-group"><h4>${escapeHtml(title)}</h4><ul>${entries.map((e) => `<li><button type="button" class="mcp-group-link" data-mcp-filter='${escapeHtml(JSON.stringify({ [key]: e.key }))}'>${escapeHtml(String(e.key))}</button><span>${Number(e.rows).toLocaleString()}</span></li>`).join("")}</ul></div>`;
  };
  // Floor-wise FIRST (1.0.45): two top-level categories — Flat knitting,
  // then Circular knitting — each with its floors nested underneath.
  // Clicking a category filters to that department; clicking a floor
  // filters to that floor; the four boxes after it recompute for the scope.
  const floorWise = (tree) => {
    if (!tree?.length) return "";
    const rows = tree.map((d) => {
      const deptSelected = !!scope && scope.department === d.department && !scope.floor;
      const cat = `<li><button type="button" class="mcp-group-link mcp-floor-cat${deptSelected ? " selected" : ""}" data-mcp-scope='${escapeHtml(JSON.stringify({ department: d.department }))}'>${escapeHtml(deptPickerLabel(d.department))}</button><span>${Number(d.rows).toLocaleString()}</span></li>`;
      const floors = (d.floors || []).map((f) => {
        const selected = !!scope && scope.department === d.department && scope.floor === f.key;
        return `<li class="mcp-floor-sub"><button type="button" class="mcp-group-link${selected ? " selected" : ""}" data-mcp-scope='${escapeHtml(JSON.stringify({ department: d.department, floor: f.key }))}'>${escapeHtml(String(f.key))}</button><span>${Number(f.rows).toLocaleString()}</span></li>`;
      }).join("");
      return cat + floors;
    }).join("");
    return `<div class="mcp-group"><h4>${escapeHtml("Floor-wise")}</h4><ul>${rows}<li><button type="button" class="mcp-group-link mcp-floor-all${!scope ? " selected" : ""}" data-mcp-scope='{}'>${escapeHtml("All floors")}</button><span>${Number(agg.total || 0).toLocaleString()}</span></li></ul></div>`;
  };
  // Scope note names every part of the combined scope, e.g. "Floor-1 ·
  // Inactive · 7 machines" or "Circular Knitting · Inactive · 11 machines".
  const scopeParts = [];
  if (scope?.floor) scopeParts.push(scope.floor);
  else if (scope?.department) scopeParts.push(deptTitle(scope.department));
  if (scope?.status) scopeParts.push(scope.status);
  const scopeNote = scope
    ? `<p class="mcp-scope-note">Showing ${escapeHtml(scopeParts.join(" · "))} · ${Number(agg.scopeTotal || 0).toLocaleString()} machines — click the selected row or card again, or "All floors", to show all machines.</p>`
    : "";
  el.innerHTML =
    `<div class="z-summary-cards">` +
    card("Total machines", agg.total || 0, "All machines", {}, !scope) +
    card("Circular Knitting", agg.circular || 0, "Department = Knitting", { department: "Knitting" }, !!scope && scope.department === "Knitting" && !scope.floor) +
    card("Flat Knitting", agg.flat || 0, "Department = Flat Knitting", { department: "Flat Knitting" }, !!scope && scope.department === "Flat Knitting" && !scope.floor) +
    card("Active", agg.active || 0, "Ready for work", { status: "Active" }, !!scope && scope.status === "Active") +
    card("Inactive", agg.inactive || 0, "Excluded from the calculator", { status: "Inactive" }, !!scope && scope.status === "Inactive") +
    card("Needs Attention", agg.attention || 0, "Inactive or has Remarks \u2014 click \u26A0 in the list", { status: "Attention" }, !!scope && scope.status === "Attention") +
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
    el.innerHTML = opts.map((v) => `<option value="${escapeHtml(String(v))}"${String(v) === String(current) ? " selected" : ""}>${v === "" ? "All" : escapeHtml(String(v))}</option>`).join("");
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
    diaEl.innerHTML = (options?.dias || []).map((v) => `<option value="${escapeHtml(String(v))}"${String(v) === String(current) ? " selected" : ""}>${escapeHtml(String(v))}</option>`).join("");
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
    ? `<tbody>${data.rows.map((row) => `<tr class="z-summary-row" tabindex="0" data-mcp-machine="${escapeHtml(String(row.workCenter))}"><td><button type="button" class="mp-link" data-mcp-machine="${escapeHtml(String(row.workCenter))}">${escapeHtml(String(row.workCenter))}</button></td><td>${escapeHtml(row.type || "")}</td><td>${escapeHtml(row.dia || "")}</td><td class="numeric-cell">${row.gauge == null ? "" : row.gauge}</td><td>${escapeHtml(row.brand || "")}</td><td>${escapeHtml(row.model || "")}</td><td>${escapeHtml(row.floor || "")}</td><td class="numeric-cell">${row.feeder == null ? "" : row.feeder}</td><td class="numeric-cell">${row.capacityKg == null ? "" : Number(row.capacityKg).toLocaleString()}</td><td>${mcpStatusCell(row)}</td></tr>`).join("")}</tbody>`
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
  return `<span class="mcp-status-cell">${badge}<button type="button" class="mcp-attention-btn" data-mcp-attention="${escapeHtml(String(row.workCenter))}" title="${title}" aria-label="${title} ${escapeHtml(String(row.workCenter))}">\u26A0</button></span>`;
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
        <h3>${escapeHtml(String(m.workCenter))} ${mcpStatusBadge(m.status)}</h3>
        <button type="button" class="mcp-attention-close" aria-label="Close">\u00D7</button>
      </div>
      <p class="mcp-attention-sub">${escapeHtml([m.type, m.dia, m.brand, m.floor].filter(Boolean).join(" \u00B7 "))}</p>
      ${inactive ? `<div class="mcp-attention-block mcp-attention-bad"><small>Why inactive \u2014 M/C Status</small><strong>${escapeHtml(m.statusRaw || m.stopReason || "Inactive")}</strong>${m.stoppedSince ? `<span>Stopped since ${mcpFormatDateLong(m.stoppedSince)}</span>` : ""}</div>` : ""}
      ${String(m.remarks || "").trim() ? `<div class="mcp-attention-block mcp-attention-warn"><small>${inactive ? "Detail \u2014 Remarks" : "Why production is low / limited \u2014 Remarks"}</small><strong>${escapeHtml(m.remarks)}</strong></div>` : ""}
      ${!inactive && !String(m.remarks || "").trim() ? `<div class="mcp-attention-block"><small>Status</small><strong>Active \u2014 no remarks in the profile file.</strong></div>` : ""}
      <div class="mcp-detail-actions"><button type="button" class="btn primary" data-mcp-attention-open="${escapeHtml(String(m.workCenter))}">Open full profile</button></div>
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
      <div><small>M/C Status</small><strong>${escapeHtml(m.statusRaw || "\u2014")}</strong></div>
      ${inactive && m.stopReason ? `<div><small>Stop reason</small><strong>${escapeHtml(m.stopReason)}</strong></div>` : ""}
      ${inactive && m.stoppedSince ? `<div><small>Stopped since</small><strong>${mcpFormatDateLong(m.stoppedSince)}</strong></div>` : ""}
    </div>
    <div class="mcp-status-panel-remarks"><small>Remarks \u2014 why stopped / why production is low</small><strong>${escapeHtml(remarks || "No remarks for this machine.")}</strong></div>
  </div>`;
}

function mcpFormatDateLong(isoDate) {
  const m = String(isoDate || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return "";
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return `${m[3]} ${months[Number(m[2]) - 1]} ${m[1]}`;
}

function mcpField(label, value) {
  return `<div class="mp-detail-field"><small>${escapeHtml(label)}</small><strong>${escapeHtml(value == null || value === "" ? "—" : String(value))}</strong></div>`;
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
    ? `<div class="mcp-inactive-banner">\u26A0 This machine is Inactive \u2014 production is fully stopped.${m.stopReason ? ` Reason: ${escapeHtml(m.stopReason)}.` : ""}${m.stoppedSince ? ` Stopped since ${mcpFormatDateLong(m.stoppedSince)}.` : ""}</div>`
    : "";
  el.innerHTML = `
    <div class="mp-detail-head"><h3>${escapeHtml(String(m.workCenter))}</h3><span>${escapeHtml(m.type || "")} · ${escapeHtml(m.dia || "")} · ${escapeHtml(m.brand || "")} · ${escapeHtml(m.floor || "")}</span>${mcpStatusBadge(m.status)}</div>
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
  return `<label class="mcp-form-field"><span>${escapeHtml(label)}</span><input id="${id}" value="${escapeHtml(value == null ? "" : String(value))}" ${attrs}></label>`;
}

function renderMachineProfileForm(el, form) {
  const m = form.machine || {};
  const isAdd = !form.workCenter;
  el.innerHTML = `
    <div class="mp-detail-head"><h3>${isAdd ? "Add a machine" : `Edit ${escapeHtml(String(form.workCenter))}`}</h3><span>${isAdd ? "Work Center is the unique Machine ID — a duplicate is rejected." : "Blank never erases on import; here a blank clears the field."}</span></div>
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
      <label class="mcp-form-field mcp-form-field-wide"><span>Remarks</span><textarea id="mcpF_remarks" rows="2">${escapeHtml(m.remarks || "")}</textarea></label>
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
  const missingFabric = (r.fabricMissing || []).length ? `<p class="z-summary-note">Formula capacity is not shown — missing fabric inputs: ${r.fabricMissing.map((m) => escapeHtml(m)).join(", ")}. Enter them above to see kg/day from the Production formula.</p>` : "";
  const noMatch = r.matchingCount === 0
    ? `<p class="z-summary-note">No machines match Dia ${escapeHtml(String(state.machineProfileCalc.inputs?.requiredDia || ""))} in ${escapeHtml(state.machineProfileCalc.inputs?.department || "")}${state.machineProfileCalc.inputs?.type ? `, Type ${escapeHtml(state.machineProfileCalc.inputs.type)}` : ""}${state.machineProfileCalc.inputs?.brand ? `, Brand ${escapeHtml(state.machineProfileCalc.inputs.brand)}` : ""}${state.machineProfileCalc.inputs?.model ? `, Model ${escapeHtml(state.machineProfileCalc.inputs.model)}` : ""}${state.machineProfileCalc.inputs?.floor ? `, Floor ${escapeHtml(state.machineProfileCalc.inputs.floor)}` : ""}. Loosen a filter or check the Dia.</p>`
    : "";
  const selectedEntries = (r.entries || []).filter((e) => (r.selectedWorkCenters || []).includes(e.machine?.workCenter));
  const selectedRows = selectedEntries.map((e) => `<tr><td>${escapeHtml(String(e.machine?.workCenter || ""))}</td><td>${escapeHtml(e.machine?.type || "")}</td><td class="numeric-cell">${fmtKg(e.formulaKgPerDay)}</td><td class="numeric-cell">${listedCell(e)}</td></tr>`).join("");
  const machineRows = (r.entries || []).map((e) => {
    const m = e.machine || {};
    const excluded = !!state.machineProfileCalc.excluded[m.workCenter];
    return `<tr class="${excluded ? "mcp-excluded-row" : ""}"><td><input type="checkbox" data-mcp-exclude="${escapeHtml(String(m.workCenter))}" ${excluded ? "" : "checked"} aria-label="Include ${escapeHtml(String(m.workCenter))}"></td><td><button type="button" class="mp-link" data-mcp-machine="${escapeHtml(String(m.workCenter))}">${escapeHtml(String(m.workCenter))}</button></td><td>${escapeHtml(m.type || "")}</td><td>${escapeHtml(m.brand || "")}</td><td class="numeric-cell">${listedCell(e)}</td><td class="numeric-cell">${fmtKg(e.formulaKgPerDay)}</td><td>${escapeHtml(e.rpmUsed || "")}</td></tr>`;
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
  const rows = fleeceCompute(data).map((r, i) => ({ label: fleeceYarnLabel(data.yarns[i], data), pct: r.share }));
  const allFinite = rows.length > 0 && rows.every((row) => Number.isFinite(row.pct));
  const total = allFinite ? rows.reduce((s, row) => s + row.pct, 0).toFixed(3) : "—";
  const lines = ["SL no\tYarn count\tYarn %"];
  rows.forEach((row, i) => lines.push(`${i + 1}\t${row.label}\t${fleeceFmt(row.pct, 3)}`));
  lines.push(`\tTotal\t${total}`);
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
  if (!ensureFileOpAllowed()) return;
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
  if (!ensureFileOpAllowed()) return;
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
    parts.push(`<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${h.toFixed(1)}" class="${t < 0 ? "z-chart-bar-negative" : "z-chart-bar"}" rx="2"><title>${escSvgText(d.label)} — ${formatTons2(d.kg)} (${Number(d.rows).toLocaleString()} rows)</title></rect>`);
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
  const showRows = dim !== "buyer";
  for (const text of (showRows ? [title, "Rows", "Balance (Ton)"] : [title, "Balance (Ton)"])) {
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
    const count = document.createElement("td");
    count.textContent = Number(group.rows).toLocaleString();
    count.className = "numeric-cell";
    const balance = document.createElement("td");
    balance.textContent = formatTons2(group.kg);
    balance.className = "numeric-cell";
    if (group.kg < 0) balance.classList.add("negative-value");
    if (showRows) row.append(name, count, balance); else row.append(name, balance);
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
    metaEl.textContent = meta?.filename
      ? `${meta.filename} · ${Number(meta.rowCount || rows.length).toLocaleString()} rows${meta.uploadedAt ? ` · ${new Date(meta.uploadedAt).toLocaleDateString("en-GB")}` : ""}`
      : "No Z Summary file uploaded yet";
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
    { label: "Overall Balance", value: agg.totalKg, note: `${agg.totalRows.toLocaleString()} rows` },
    { label: "MRP Balance", value: mrp?.kg || 0, note: `${Number(mrp?.rows || 0).toLocaleString()} rows` },
    { label: "TBC Balance", value: tbc?.kg || 0, note: `${Number(tbc?.rows || 0).toLocaleString()} rows` },
  ];
  if (cardsEl) {
    cardsEl.replaceChildren(...cardDefs.map((card) => {
      const el = document.createElement("article");
      el.className = card.value < 0 ? "negative" : card.value > 0 ? "positive" : "zero";
      const label = document.createElement("small");
      label.textContent = card.label;
      const total = document.createElement("strong");
      total.textContent = formatTons2(card.value);
      const note = document.createElement("span");
      note.textContent = card.note;
      el.append(label, total, note);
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
  sub.textContent = `${groupRows.length.toLocaleString()} rows · Balance ${formatTons2(subKg)}`;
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
    note.textContent = `Showing first ${shown.length.toLocaleString()} of ${groupRows.length.toLocaleString()} rows.`;
    drillEl.appendChild(note);
  }
}

function renderDiaWiseSummary() {
  renderZSummarySection();
  const source = state.snapshot.diaWiseSummary || [];
  const term = normalizedSearchText($("#diaSummarySearch")?.value || "");
  const columnFilters = state.diaColumnFilters || {};
  state.filteredDiaWiseSummary = source.filter((row) =>
    (!term || normalizedSearchText(Object.values(row).join(" ")).includes(term))
    && Object.entries(columnFilters).every(([column, value]) =>
      !value || normalizedSearchText(String(row[column] ?? "")).includes(normalizedSearchText(value))));
  const rows = state.filteredDiaWiseSummary;
  $("#diaSummaryMatches").textContent = `${rows.length.toLocaleString()} matching records`;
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
    cell.title = `${column} — type to filter, double-click to clear all filters`;
    const label = document.createElement("div");
    label.textContent = column;
    const filter = document.createElement("input");
    filter.type = "search";
    filter.className = "dia-column-filter";
    filter.placeholder = "Filter";
    filter.dataset.diaFilterColumn = column;
    filter.value = (state.diaColumnFilters || {})[column] || "";
    filter.setAttribute("aria-label", `Filter ${column}`);
    cell.append(label, filter);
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
    $("#excelFilterNote").textContent =
      matching.length > visible.length
        ? `Showing first ${visible.length.toLocaleString()} of ${matching.length.toLocaleString()} values. Type to search more.`
        : `${matching.length.toLocaleString()} unique values`;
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
  $("#dataStatus").textContent = snapshot.updatedAt ? "Available offline" : "Update required";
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
  $("#materialFileName").textContent = snapshot.sources?.materials?.filename || "No source file";
  $("#summaryFileUpdated").textContent = snapshot.sources?.summary
    ? formatDate(snapshot.sources.summary.modifiedAt)
    : "Not updated yet";
  $("#summaryFileName").textContent = snapshot.sources?.summary?.filename || "No source file";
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
    file.textContent = item.file || "No file uploaded";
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
  $("#connection").textContent = online ? "● LAN available" : "● Offline";
  $("#connection").className = `connection ${online ? "online" : "offline"}`;
  $("#sideStatus").className = `side-status ${online ? "" : "offline"}`;
  $("#sideStatus b").textContent = online ? "LAN available" : "Offline data mode";
  if (message) $("#sideUpdated").textContent = message;
}

const RESTRICTED_MODULES = new Set(["zkngMaterialUpload", "lsmwBomUpload", "bomCheck", "routingUploadFormat", "characteristicsUpload"]);
const RESTRICTED_ROLES = new Set(["master_user", "admin", "main_admin"]);

function canAccessRestrictedModule() {
  return RESTRICTED_ROLES.has(state.access?.role);
}

function showAccessRestricted() {
  const overlay = $("#accessRestrictedOverlay");
  if (overlay) overlay.classList.remove("hidden");
  else showNotice("Access Restricted. Please log in as Master User or Admin to access this module.", "warning");
}

// Grant-restricted module (Fabric Material Code / Dia Wise Summary without
// a grant): same professional popup pattern as LSMW's access restriction,
// with the specified message. The module itself never shows a Locked badge.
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

function changeView(view, opts = {}) {
  if (!view) return;
  if (view === "settings" && typeof refreshOnlineMasterSyncPanel === "function") {
    refreshOnlineMasterSyncPanel().catch(() => {});
  }
  // Guest lockdown (1.0.66): private views redirect to a public
  // calculator instead of rendering company data. This also covers
  // a denied/expired user who signs out — guest is narrower, never
  // wider, than any signed-in account.
  if (isGuestPublicOnly() && !PUBLIC_GUEST_VIEWS.has(view)) {
    if (!PUBLIC_GUEST_VIEWS.has(state.view)) changeView("productionCalculation");
    if (!opts.silent) showGuestLockedPrompt();
    return;
  }
  if (guestTrialExpired() && PUBLIC_GUEST_VIEWS.has(view)) {
    // No login, no calculator use after the 7 free days (1.0.66).
    applyTrialLock();
    showTrialExpiredPopup();
    return;
  }
  try {
    if (RESTRICTED_MODULES.has(view) && !canAccessRestrictedModule()) {
      showAccessRestricted();
      return;
    }
    // BOM Check is part of LSMW: it follows the LSMW module-access flag.
    const accessView = view === "bomCheck" ? "lsmwBomUpload" : view;
    if (state.moduleAccess && state.moduleAccess[accessView] === false) {
      const label = (MODULE_ACCESS_MODULES.find((m) => m.id === accessView) || {}).label || accessView;
      if (!opts.silent) {
        showAccessDenied(accessView, label);
      }
      return;
    }
    const previousView = state.view;
    const seconds = Math.max(1, Math.round((Date.now() - (state.viewStartedAt || Date.now())) / 1000));
    const previousLabel = {
      dashboard: "Overview", materials: "Fabric Material Code", codeRequirement: "Code Requirement File",
      routingUploadFormat: "ROUTING Upload File", characteristicsUpload: "Characteristics Upload File", sapAssistant: "SAP Assistant",
      zkngMaterialUpload: "ZKNG Material Upload File", lsmwBomUpload: "LSMW BOM Upload File", bomCheck: "BOM Check",
      summary: "Circular Knitting", diaWiseSummary: "Dia Wise Summary", manpower: "Knitting Team", machineProfile: "Machine Profile", productionCalculation: "Production Calculation", fleeceCalculation: "Fabric Yarn Calculation", department: state.department || "Department Workspace",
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
    const summaryChildViews = new Set(["diaWiseSummary", "manpower", "machineProfile", "productionCalculation", "ydStripeCalculator", "fleeceCalculation"]);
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
        diaWiseSummary: "Dia Wise Summary",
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
    const syncText = admin.onlineSync?.status === "synced"
      ? "Synced online"
      : admin.onlineSync ? "Not synced yet" : "Sync status unknown — sign in once with internet";
    detail.textContent = `${admin.employeeId} · ${admin.designation || "No designation"} · Login ID: ${admin.employeeId} · ${syncText}`;
    identity.append(name, detail);
    const department = document.createElement("em");
    department.textContent = admin.department;
    row.append(identity, department);
    list.appendChild(row);
  });
}

function renderAdminDashboard() {
  renderUsageAnalytics();
  const accountRoleLabels = { guest: "Guest User", standard_user: "Standard User", power_user: "Power User", master_user: "Master User", department_head: "Department Head", admin: "Admin", main_admin: "Admin" };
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
      account.department, account.main ? (account.passwordSet ? "Set" : "Not set")
        : account.passwordSet
          ? (account.onlineSync?.status === "synced" ? "Set · Synced online" : "Set · Not synced yet")
          : "Not set · LAN only"].forEach((value) => {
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
        const allowed = Array.isArray(account.filePermissions) ? account.filePermissions : ["materials", "codeRequirement", "routingUploadFormat", "zkngMaterialUpload", "lsmwBomUpload", "characteristicsUpload", "sapAssistant", "summary", "diaWiseSummary", "manpower", "department"];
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
    const roleLabel = ({ guest: "Guest User", standard_user: "Standard User", power_user: "Power User", master_user: "Master User", department_head: "Department Head", admin: "Admin" })[admin.role] || "Standard User";
    option.textContent = `${roleLabel} — ${admin.fullName} (${admin.department})`;
    select.appendChild(option);
  });
  refreshTempPasswordStatus();
}

// Temporary-password status for the selected account (Admin panel).
// The status comes from the shared access.js logic via the preload bridge;
// the password itself is never shown or sent here.
async function refreshTempPasswordStatus() {
  const statusEl = $("#tempPasswordStatus");
  if (!statusEl) return;
  const targetUsername = $("#passwordAdminAccount")?.value || "";
  if (!targetUsername || typeof window.erp.getTempPasswordStatus !== "function") {
    statusEl.textContent = "";
    return;
  }
  try {
    const result = await window.erp.getTempPasswordStatus({ targetUsername });
    if (!result || !result.ok) { statusEl.textContent = ""; return; }
    if (!result.hasTemp) {
      statusEl.textContent = "No temporary password is set for this account.";
    } else if (result.used) {
      statusEl.textContent = "The current temporary password has already been used — generate a new one if needed.";
    } else if (result.expired) {
      statusEl.textContent = `The current temporary password expired on ${formatDate(result.expiresAt)} — generate a new one if needed.`;
    } else {
      statusEl.textContent = `A temporary password is active for this account, valid until ${formatDate(result.expiresAt)}.`;
    }
  } catch {
    statusEl.textContent = "";
  }
}
$("#passwordAdminAccount")?.addEventListener("change", () => refreshTempPasswordStatus());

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
  $("#bomCheckNav")?.classList.remove("hidden");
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
  };
  // Header profile (1.0.18): the name sits beside the round avatar in the
  // top-right header; the dropdown carries the account details.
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
    employeeIdEl.textContent = employeeId ? `Employee ID: ${employeeId}` : "";
    employeeIdEl.classList.toggle("hidden", !employeeId);
  }
  const logoutBtn = $("#logoutUser");
  if (logoutBtn) {
    logoutBtn.textContent = state.authenticated ? "Logout" : "Sign In / Create Account";
    logoutBtn.classList.toggle("signin-btn", !state.authenticated);
  }
  $("#changeProfilePhotoButton")?.classList.toggle("hidden", !state.authenticated);
  // Guests have no Messages, so the sound row is hidden for them.
  $("#headerProfileSoundBtn")?.classList.toggle("hidden", !state.authenticated);
  renderUserMessageSoundButtons();
  $("#administrationNav")?.classList.toggle("hidden", !(canUpload || isFullAdmin));
  // Messages is for signed-in users only — guests have no account to
  // message from, so the entry stays hidden until sign-in.
  $("#userMessagesNav")?.classList.toggle("hidden", !state.authenticated);
  if (!(canUpload || isFullAdmin)) {
    setNavGroupExpanded("administrationNav", "administrationSubmodules", false);
  }
  $$(".main-admin-only").forEach((element) => element.classList.toggle("hidden", !isFullAdmin));
  // LAN location field: Main Admin only, filled with the current
  // location (never shown to normal users).
  const shareBlock = $("#sharePathAdminBlock");
  if (shareBlock) shareBlock.classList.toggle("hidden", state.access?.role !== "main_admin");
  const shareInputEl = $("#sharePathInput");
  if (shareInputEl && state.access?.role === "main_admin" && document.activeElement !== shareInputEl && state.config?.sharePath) {
    shareInputEl.value = state.config.sharePath;
  }
  $$('[data-admin-section]:not([data-admin-section="departmentUploadPanel"])').forEach((element) =>
    element.classList.toggle("hidden", !isFullAdmin));
  if ($("#adminRoleChip")) $("#adminRoleChip").textContent = roleLabel.toUpperCase();
  fillDepartmentSelect($("#uploadDepartment"), state.access.departments || []);
  fillDepartmentSelect($("#subAdminDepartment"), departmentOptions());
  fillRegisterDepartmentSelect();
  fillDepartmentSelect($("#existingDepartment"), state.departments || []);
  renderDepartmentNavigation();
  const materialGroupAllowed = ["materials", "codeRequirement", "routingUploadFormat", "zkngMaterialUpload", "lsmwBomUpload", "characteristicsUpload", "sapAssistant"].some((id) => allowedFiles.includes(id));
  $("#materialModuleToggle")?.classList.toggle("hidden", !materialGroupAllowed);
  $("#zkngMaterialUploadNav")?.classList.remove("hidden");
  $("#lsmwBomUploadNav")?.classList.remove("hidden");
  $("#bomCheckNav")?.classList.remove("hidden");
  $("#characteristicsUploadNav")?.classList.remove("hidden");
  $("#sapAssistantNav")?.classList.remove("hidden");
  $("#primarySummaryNav")?.classList.toggle("hidden", !["summary", "diaWiseSummary", "manpower", "machineProfile", "productionCalculation", "ydStripeCalculator", "fleeceCalculation"].some((id) => allowedFiles.includes(id)));
  $$('[data-view="department"]').forEach((button) => button.classList.toggle("hidden", !allowedFiles.includes("department")));
  // Module Access Control (Admin): hide nav entries for disabled modules,
  // and hide a whole section group when every module inside it is disabled.
  // Grant-restricted modules (Fabric Material Code, Dia Wise Summary) are
  // never hidden and never show a Locked badge: they look exactly like any
  // other module (the LSMW pattern). Clicking one without a grant shows
  // the Access Denied popup instead — see changeView.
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
  // BOM Check is part of LSMW: it follows the LSMW module-access flag.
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
  if (isMainAdmin) loadModuleAccessPanel();
  if (isMainAdmin) loadModuleGrantsPanel();
  if (isMainAdmin) loadUserActivityPanel();
  if (isMainAdmin) loadValidityPanel();
  renderSubAdmins();
  renderDepartmentFiles();
  if (isFullAdmin) renderPasswordAccounts();
  if (isFullAdmin) renderAdminDashboard();
  renderProfileImage();
  renderOverviewStatus();
  // Guest lockdown last, so no earlier un-hide can reopen a private
  // module for a guest (1.0.66). If the current view is private and
  // the session is guest, move to a public calculator.
  if (state.authenticated) {
    applyNavAccessLocks();
    applyTrialLock();
    hideTrialExpiredPopup();
    $("#trialDailyOverlay")?.classList.add("hidden");
    $("#headerProfileSupportBtn")?.classList.remove("hidden");
    $$(".nav-group").forEach((el) => el.classList.remove("hidden"));
    $("#departmentNav")?.classList.remove("hidden");
  } else {
    applyGuestNavLockdown();
    applyTrialLock();
    if (!PUBLIC_GUEST_VIEWS.has(state.view) && !guestTrialExpired()) {
      changeView("productionCalculation", { silent: true });
    }
  }
}

// --- Module Access Control (Admin panel) ---
let moduleAccessPanelLoaded = false;
async function loadModuleAccessPanel(force = false) {
  if (!force && moduleAccessPanelLoaded) return;
  if (typeof window.erp?.getModuleAccess !== "function") return;
  try {
    const result = await window.erp.getModuleAccess();
    if (!result || !result.ok) return;
    state.moduleAccessRules = result.rules || null;
    state.moduleAccessAudit = Array.isArray(result.audit) ? result.audit : [];
    if (result.effective) state.moduleAccess = result.effective;
    moduleAccessPanelLoaded = true;
    renderModuleAccessPanel();
  } catch (e) {}
}
function moduleAccessCurrentScope() {
  const scope = $("#moduleAccessScopeType")?.value === "user" ? "user" : "department";
  const scopeId = scope === "user" ? ($("#moduleAccessUser")?.value || "") : ($("#moduleAccessDepartment")?.value || "");
  return { scope, scopeId };
}
function renderModuleAccessPanel() {
  const panel = $("#moduleAccessPanel");
  if (!panel || state.access.role !== "main_admin") return;
  const scopeType = $("#moduleAccessScopeType")?.value || "department";
  $("#moduleAccessDepartment")?.closest("label")?.classList.toggle("hidden", scopeType !== "department");
  $("#moduleAccessUserField")?.classList.toggle("hidden", scopeType !== "user");
  const deptSelect = $("#moduleAccessDepartment");
  if (deptSelect) {
    const current = deptSelect.value;
    deptSelect.replaceChildren(...(state.departments || []).map((d) => {
      const opt = document.createElement("option");
      opt.value = d;
      opt.textContent = d;
      return opt;
    }));
    if (current && (state.departments || []).includes(current)) deptSelect.value = current;
  }
  const userSelect = $("#moduleAccessUser");
  if (userSelect) {
    const users = (state.access.subAdmins || []).filter((u) => u.employeeId);
    const current = userSelect.value;
    userSelect.replaceChildren(...users.map((u) => {
      const opt = document.createElement("option");
      opt.value = u.employeeId;
      opt.textContent = `${u.fullName || u.employeeId} (${u.employeeId})`;
      return opt;
    }));
    if (current && users.some((u) => u.employeeId === current)) userSelect.value = current;
  }
  renderModuleAccessList();
  renderModuleAccessAudit();
}
function renderModuleAccessList() {
  const list = $("#moduleAccessList");
  if (!list) return;
  const { scope, scopeId } = moduleAccessCurrentScope();
  const rules = state.moduleAccessRules;
  if (!rules) {
    list.replaceChildren(Object.assign(document.createElement("p"), { textContent: "Loading access rules…" }));
    return;
  }
  if (!scopeId) {
    list.replaceChildren(Object.assign(document.createElement("p"), { textContent: `Choose a ${scope === "user" ? "user" : "department"} above to manage its module access.` }));
    return;
  }
  const key = scope === "department"
    ? scopeId.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "")
    : scopeId.trim().toLowerCase();
  const denied = scope === "department" ? (rules.departmentDenies?.[key] || []) : (rules.userDenies?.[key] || []);
  const sections = {};
  MODULE_ACCESS_MODULES.forEach((m) => {
    (sections[m.section] ||= []).push(m);
  });
  list.replaceChildren();
  Object.keys(sections).forEach((section) => {
    const heading = document.createElement("h4");
    heading.textContent = section;
    list.appendChild(heading);
    sections[section].forEach((mod) => {
      const isDenied = denied.includes(mod.id);
      const row = document.createElement("div");
      row.className = "module-access-row";
      const label = document.createElement("span");
      label.textContent = mod.label;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = isDenied ? "secondary module-access-toggle denied" : "primary module-access-toggle";
      btn.textContent = isDenied ? "Disabled" : "Enabled";
      btn.addEventListener("click", () => toggleModuleAccess(mod.id, !isDenied));
      row.appendChild(label);
      row.appendChild(btn);
      list.appendChild(row);
    });
  });
}
async function toggleModuleAccess(moduleId, deny) {
  const { scope, scopeId } = moduleAccessCurrentScope();
  if (!scopeId) {
    showNotice("Choose a user or department first.", "warning");
    return;
  }
  try {
    const result = await window.erp.setModuleAccess({ scope, scopeId, module: moduleId, deny });
    if (!result || !result.ok) {
      showNotice(result?.message || "Could not change module access.", "warning");
      return;
    }
    state.moduleAccessRules = result.rules || state.moduleAccessRules;
    state.moduleAccessAudit = Array.isArray(result.audit) ? result.audit : state.moduleAccessAudit;
    if (result.effective) state.moduleAccess = result.effective;
    showNotice(result.message || "Module access updated.", "success");
    renderModuleAccessPanel();
    renderAccess();
  } catch (error) {
    showNotice(`Could not change module access: ${error.message}`, "warning");
  }
}
function renderModuleAccessAudit() {
  const tbody = $("#moduleAccessAuditTable");
  const count = $("#moduleAccessAuditCount");
  if (!tbody) return;
  const audit = Array.isArray(state.moduleAccessAudit) ? state.moduleAccessAudit : [];
  if (count) count.textContent = `${audit.length} CHANGE${audit.length === 1 ? "" : "S"}`;
  tbody.replaceChildren(...audit.slice(0, 100).map((entry) => {
    const tr = document.createElement("tr");
    [
      entry.at ? formatDate(entry.at) : "—",
      entry.byName ? `${entry.byName} (${entry.by || ""})` : (entry.by || "—"),
      entry.moduleLabel || entry.module || "—",
      entry.scope === "department" ? `Department: ${entry.scopeId || ""}` : `User: ${entry.scopeId || ""}`,
      entry.action === "disabled" ? "Disabled" : entry.action === "granted" ? "Granted" : entry.action === "revoked" ? "Revoked" : "Enabled",
    ].forEach((text) => {
      const td = document.createElement("td");
      td.textContent = text;
      tr.appendChild(td);
    });
    return tr;
  }));
}

// ---------------------------------------------------------------------------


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
  setPermissionsSaveStatus(`✓ Saved OK — permissions for user ${employeeId} saved at ${time}. The Effective now column above is updated.`, "success");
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

// Restricted Module Access (Admin only): Fabric Material Code and Dia Wise
// Summary are locked for everyone by default. The Main Admin grants one
// user access to one module at a time; the two grants are independent.
// ---------------------------------------------------------------------------
const GRANT_MODULES = [
  { id: "materials", label: "Fabric Material Code" },
  { id: "diaWiseSummary", label: "Dia Wise Summary" },
  // Knitting Team Salary grants were removed in 1.0.66: salary is visible
  // to the Main Admin only, so there is no salary toggle to offer.
];
let moduleGrantsPanelLoaded = false;
async function loadModuleGrantsPanel(force = false) {
  if (!force && moduleGrantsPanelLoaded) return;
  if (typeof window.erp?.getModuleGrants !== "function") return;
  try {
    const result = await window.erp.getModuleGrants();
    if (!result || !result.ok) return;
    state.moduleGrants = result.grants || null;
    if (Array.isArray(result.audit)) state.moduleAccessAudit = result.audit;
    moduleGrantsPanelLoaded = true;
    renderModuleGrantsPanel();
  } catch (e) {}
}
function renderModuleGrantsPanel() {
  const panel = $("#moduleGrantsPanel");
  if (!panel || state.access.role !== "main_admin") return;
  const userSelect = $("#moduleGrantsUser");
  if (userSelect) {
    const users = (state.access.subAdmins || []).filter((u) => u.employeeId);
    const current = userSelect.value;
    userSelect.replaceChildren(...users.map((u) => {
      const opt = document.createElement("option");
      opt.value = u.employeeId;
      opt.textContent = `${u.fullName || u.employeeId} (${u.employeeId})`;
      return opt;
    }));
    if (current && users.some((u) => u.employeeId === current)) userSelect.value = current;
  }
  renderModuleGrantsList();
  renderModuleGrantsAudit();
}
function renderModuleGrantsList() {
  const list = $("#moduleGrantsList");
  if (!list) return;
  const employeeId = ($("#moduleGrantsUser")?.value || "").trim().toLowerCase();
  const grants = state.moduleGrants;
  if (!grants) {
    list.replaceChildren(Object.assign(document.createElement("p"), { textContent: "Loading grants…" }));
    return;
  }
  if (!employeeId) {
    list.replaceChildren(Object.assign(document.createElement("p"), { textContent: "Choose a user above to grant or revoke access." }));
    return;
  }
  list.replaceChildren();
  GRANT_MODULES.forEach((mod) => {
    const isGranted = Array.isArray(grants.grants?.[mod.id]) && grants.grants[mod.id].includes(employeeId);
    const row = document.createElement("div");
    row.className = "module-access-row";
    const label = document.createElement("span");
    label.textContent = mod.label;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = isGranted ? "primary module-access-toggle" : "secondary module-access-toggle denied";
    btn.textContent = isGranted ? "Access Granted" : "Locked";
    btn.addEventListener("click", () => toggleModuleGrant(mod.id, !isGranted));
    row.appendChild(label);
    row.appendChild(btn);
    list.appendChild(row);
  });
}
async function toggleModuleGrant(moduleId, granted) {
  const employeeId = ($("#moduleGrantsUser")?.value || "").trim();
  if (!employeeId) {
    showNotice("Choose a user first.", "warning");
    return;
  }
  try {
    const result = await window.erp.setModuleGrant({ module: moduleId, employeeId, granted });
    if (!result || !result.ok) {
      showNotice(result?.message || "Could not change access.", "warning");
      return;
    }
    state.moduleGrants = result.grants || state.moduleGrants;
    if (Array.isArray(result.audit)) state.moduleAccessAudit = result.audit;
    showNotice(result.message || "Access updated.", "success");
    renderModuleGrantsPanel();
    renderModuleAccessAudit();
    refreshAccess().catch(() => {});
  } catch (error) {
    showNotice(`Could not change access: ${error.message}`, "warning");
  }
}
function renderModuleGrantsAudit() {
  const tbody = $("#moduleGrantsAuditTable");
  const count = $("#moduleGrantsAuditCount");
  if (!tbody) return;
  const audit = (Array.isArray(state.moduleAccessAudit) ? state.moduleAccessAudit : [])
    .filter((entry) => entry.action === "granted" || entry.action === "revoked");
  if (count) count.textContent = `${audit.length} CHANGE${audit.length === 1 ? "" : "S"}`;
  tbody.replaceChildren(...audit.slice(0, 100).map((entry) => {
    const tr = document.createElement("tr");
    [
      entry.at ? formatDate(entry.at) : "—",
      entry.byName ? `${entry.byName} (${entry.by || ""})` : (entry.by || "—"),
      entry.moduleLabel || entry.module || "—",
      `User: ${entry.scopeId || ""}`,
      entry.action === "granted" ? "Granted" : "Revoked",
    ].forEach((text) => {
      const td = document.createElement("td");
      td.textContent = text;
      tr.appendChild(td);
    });
    return tr;
  }));
}

// ---------------------------------------------------------------------------
// User Activity Summary & Monitoring (Admin only)
// ---------------------------------------------------------------------------
// Data comes only from the recorded activity log (ZBOM-Admin/user-activity.json)
// and the account registry — nothing is invented. A user with no recorded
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
      ["Assigned Role", ({ guest: "Guest User", standard_user: "Standard User", power_user: "Power User", master_user: "Master User", department_head: "Department Head", admin: "Admin", main_admin: "Main Admin" })[user.role] || "Standard User"],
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
  state.moduleAccess = latest.moduleAccess || state.moduleAccess || {};
  state.modulePermissions = latest.modulePermissions || state.modulePermissions;
  applyPermissionUi();
  state.lockedModules = Array.isArray(latest.lockedModules) ? latest.lockedModules : (state.lockedModules || []);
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
  // Keep the free-trial status current after sign-in / sign-out, so the
  // trial line and the file-operation gate follow the signed-in state.
  refreshTrialStatus().catch(() => {});
  // Same for account validity: the sidebar line and the file-operation
  // gate follow the signed-in account.
  refreshValidityStatus().catch(() => {});
  refreshUserMessagesBadge().catch(() => {});
}

let softwareUpdateSource = "lan";
let softwareUpdateDismissed = false;
let softwareUpdateDismissedVersion = "";
let softwareUpdateDismissedAt = 0;
let softwareUpdateDownloadedVersion = "";
let softwareUpdateRetryTimer = null;
// Fully automatic update (1.0.94): check on startup, every 2 hours
// while running, and on sign-in. A newer version downloads in the
// background and installs when ZBOM closes — the banner only offers
// "Restart now" / "Later". Failed checks/downloads retry silently
// after 15 minutes; the manual Settings path remains.
const SOFTWARE_UPDATE_CHECK_MS = 2 * 60 * 60 * 1000;
const SOFTWARE_UPDATE_RETRY_MS = 15 * 60 * 1000;
function compareVersionStrings(left, right) {
  const a = String(left || "").split(".").map((v) => Number(v) || 0);
  const b = String(right || "").split(".").map((v) => Number(v) || 0);
  for (let i = 0; i < Math.max(a.length, b.length); i += 1) {
    if ((a[i] || 0) !== (b[i] || 0)) return (a[i] || 0) > (b[i] || 0) ? 1 : -1;
  }
  return 0;
}
function scheduleSoftwareUpdateRetry() {
  if (softwareUpdateRetryTimer) return;
  softwareUpdateRetryTimer = window.setTimeout(() => {
    softwareUpdateRetryTimer = null;
    checkSoftwareUpdate(true).catch(() => {});
  }, SOFTWARE_UPDATE_RETRY_MS);
}
function showSoftwareUpdateBanner(version, downloaded) {
  $("#softwareUpdateTitle").textContent = downloaded
    ? `New version ${version} downloaded`
    : `New version ${version} is available`;
  $("#softwareUpdateText").textContent = downloaded
    ? "It will install automatically when you close ZBOM. Restart now to use it right away."
    : "Downloading in the background — it will install automatically when you close ZBOM.";
  const button = $("#installSoftwareUpdate");
  if (button) {
    button.disabled = !downloaded;
    button.textContent = downloaded ? "Restart now" : "Downloading…";
  }
  const dismissedRecently = softwareUpdateDismissed
    && softwareUpdateDismissedVersion === version
    && Date.now() - softwareUpdateDismissedAt < SOFTWARE_UPDATE_CHECK_MS;
  if (!dismissedRecently) $("#softwareUpdate").classList.remove("hidden");
}
async function checkSoftwareUpdate(silent = true) {
  try {
    // LAN (office ZBOM-Updates) preferred, online fallback; when both
    // offer a version the newest wins (LAN on a tie).
    const [lan, online] = await Promise.all([
      window.erp.checkSoftwareUpdate().catch(() => null),
      typeof window.erp.checkOnlineUpdate === "function"
        ? window.erp.checkOnlineUpdate().catch(() => null)
        : Promise.resolve(null),
    ]);
    let result = null;
    if (lan && lan.available && online && online.available) {
      result = compareVersionStrings(online.manifest.version, lan.manifest.version) > 0 ? online : lan;
      softwareUpdateSource = result === online ? "online" : "lan";
    } else if (lan && lan.available) {
      result = lan; softwareUpdateSource = "lan";
    } else if (online && online.available) {
      result = online; softwareUpdateSource = "online";
    }
    if (!result) {
      // Nothing newer (or both checks failed silently): keep any
      // already-downloaded pending update visible, retry failures.
      const status = typeof window.erp.autoUpdateStatus === "function"
        ? await window.erp.autoUpdateStatus().catch(() => null) : null;
      if (status && status.pending) {
        softwareUpdateDownloadedVersion = status.pending.version;
        softwareUpdateSource = status.pending.source || softwareUpdateSource;
        showSoftwareUpdateBanner(status.pending.version, true);
        return { ok: true, available: true, downloaded: true, manifest: status.pending };
      }
      $("#softwareUpdate").classList.add("hidden");
      if ((!lan || !lan.ok) && (!online || !online.ok)) scheduleSoftwareUpdateRetry();
      if (!silent) {
        const known = (online && online.ok) ? online : lan;
        showNotice(known && known.ok ? "ZBOM is up to date." : "Update check is not available right now. It will retry automatically.",
          known && known.ok ? "success" : "warning");
      }
      return lan || online;
    }
    const version = result.manifest.version;
    showSoftwareUpdateBanner(version, softwareUpdateDownloadedVersion === version);
    if (!silent) showNotice(result.message, "success");
    // Background download + verify; install happens on close.
    if (typeof window.erp.autoDownloadUpdate === "function"
      && softwareUpdateDownloadedVersion !== version) {
      const downloaded = await window.erp.autoDownloadUpdate().catch(() => null);
      if (downloaded && downloaded.downloaded && downloaded.pending) {
        softwareUpdateDownloadedVersion = downloaded.pending.version;
        softwareUpdateSource = downloaded.pending.source || softwareUpdateSource;
        showSoftwareUpdateBanner(downloaded.pending.version, true);
        return { ...result, downloaded: true, manifest: downloaded.pending };
      }
      scheduleSoftwareUpdateRetry();
    }
    return result;
  } catch (error) {
    scheduleSoftwareUpdateRetry();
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
    setConnection(Boolean(result.ok), result.ok ? undefined : "Using saved offline data");
    if (!silent || result.changed) showNotice(result.message, result.ok ? "success" : "warning");
  } catch (error) {
    setConnection(false, "Using saved offline data");
    if (!silent) showNotice(`Update failed: ${error.message}`, "warning");
  } finally {
    state.updating = false;
    $("#updateNow").disabled = false;
    $("#updateNow").textContent = "Update Now";
  }
  return updateResult;
}

// Master propagation (1.0.100): every 5 seconds ask the main
// process whether any master changed (office share or online).
// When one did, refresh the open module and show a notice — no
// restart or re-login needed.
let masterPollRunning = false;
async function pollMasterUpdates() {
  if (masterPollRunning || !state.authenticated) return;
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
    if (state.view === "summary" && keys.has("summary")) renderSummary();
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

async function refreshOnlineMasterSyncPanel() {
  const panel = $("#onlineMasterSyncPanel");
  if (!panel) return;
  const isMainAdmin = state.access?.role === "main_admin";
  panel.classList.toggle("hidden", !isMainAdmin);
  if (!isMainAdmin || typeof window.erp.onlineMasterSyncStatus !== "function") return;
  const status = await window.erp.onlineMasterSyncStatus().catch(() => null);
  const line = $("#onlineMasterSyncStatus");
  if (!line || !status) return;
  const pending = [...(status.pendingPublish || []), ...(status.pendingClear || [])];
  line.textContent = status.connected
    ? `Connected. Master uploads from this computer reach every user within seconds.${pending.length ? ` Waiting to publish: ${pending.join(", ")}.` : ""}`
    : `Not connected yet. Office users still receive master uploads through the office network, but website users will not until you connect.${pending.length ? ` Waiting to publish: ${pending.join(", ")}.` : ""}`;
  $("#onlineMasterSyncDisconnect")?.classList.toggle("hidden", !status.connected);
  $("#onlineMasterSyncConnect")?.classList.toggle("hidden", Boolean(status.connected));
  const passwordInput = $("#onlineMasterSyncPassword");
  if (passwordInput) passwordInput.closest("label")?.classList.toggle("hidden", Boolean(status.connected));
}

async function updateEverything() {
  const dataResult = await updateData(true, false);
  if (!dataResult) return;
  $("#updateNow").disabled = true;
  $("#updateNow").textContent = "Checking Software...";
  const software = await checkSoftwareUpdate(true);
  if (software?.available) {
    $("#updateNow").textContent = "Installing...";
    const install = software.downloaded && typeof window.erp.restartToUpdate === "function"
      ? await window.erp.restartToUpdate()
      : softwareUpdateSource === "online"
      ? await window.erp.installOnlineUpdate()
      : await window.erp.installSoftwareUpdate();
    if (!install.ok) {
      showNotice(install.message || "Software update could not be installed.", "warning");
      $("#updateNow").disabled = false;
      $("#updateNow").textContent = "Update Now";
    }
    return;
  }
  $("#updateNow").disabled = false;
  $("#updateNow").textContent = "Update Now";
  showNotice(software?.ok ? "All data, permissions and software are up to date." : "Data updated. Software update folder is not available.", software?.ok ? "success" : "warning");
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
  // Dia Wise Summary is grant-only (1.0.66): no grant, no download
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
  const selected = [...(state.selectedRows[tableType] || [])];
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
  if (tableType === "materials" && rows.length > 50000) {
    showNotice(
      `${rows.length.toLocaleString()} matching records found. Please make the search/filter more specific; one download can contain at most 50,000 records.`,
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
        ? "Zbom-Dia-Wise-Summary-Print"
      : tableType === "finishType"
        ? "Zbom-FinishTypeShortName"
        : "Zbom-Fabriccode",
  });
  if (result.ok) {
    state.lastDownloadedFile = result.path;
    $("#downloadedFileName").textContent = `${result.path.split(/[\\/]/).pop()} · ${rows.length.toLocaleString()} rows`;
    $("#downloadComplete").classList.remove("hidden");
    showNotice("Search results saved successfully.", "success");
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
  let initialView = "productionCalculation";
  try {
    const savedView = sessionStorage.getItem("zbom-update-view");
    if (savedView && document.getElementById(savedView)) { initialView = savedView; sessionStorage.removeItem("zbom-update-view"); }
  } catch (e) {}
  changeView(initialView, { silent: true });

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
    state.profileImageDataUrl = initial.profileImageDataUrl || "";
    state.profileImageUpdatedAt = initial.profileImageUpdatedAt || "";
    if (state.access?.username) state.profileImagesByUser[state.access.username] = state.profileImageDataUrl;
    refreshOwnProfilePhotoFromManpower().catch(() => {});
    state.codeRequirementPreview = initial.codeRequirementPreview || state.codeRequirementPreview;
    state.moduleAccess = initial.moduleAccess || state.moduleAccess || {};
    state.modulePermissions = initial.modulePermissions || state.modulePermissions;
    applyPermissionUi();
    state.lockedModules = Array.isArray(initial.lockedModules) ? initial.lockedModules : (state.lockedModules || []);
    if ($("#currentAppVersion")) $("#currentAppVersion").textContent = `Current version ${initial.appVersion || "1.0.0"}`;
    if ($("#settingsCurrentVersion")) $("#settingsCurrentVersion").textContent = `Current version ${initial.appVersion || "1.0.0"}`;
    if ($("#autoUpdate")) $("#autoUpdate").checked = initial.config?.autoUpdate !== false;

    renderAccess();
    renderState();
    renderCodeRequirementPreview();
    // Signed-in users land on Fabric Material Code when they hold the
    // grant, otherwise the Overview; guests stay on the public
    // calculator (1.0.66).
    if (state.authenticated && !state.lockedModules.includes("materials")) changeView("materials");
    else if (state.authenticated) changeView("dashboard");
  }).catch(() => {});

  // Non-blocking background data sync
  setConnection(false, "Checking shared folder…");
  // Guests get no private data sync (1.0.66); the interval below
  // starts syncing once a user signs in.
  if (state.authenticated) updateData(false, true).catch(() => {});
  checkSoftwareUpdate(true).catch(() => {});
  // Free-trial status for this computer (guests only) + download events.
  wireDownloadListeners();
  wireUserUpdateWatcher();
  refreshTrialStatus(true).catch(() => {});
  // Account validity for the signed-in user (expired accounts see the
  // recovery notice) + office-network check at startup.
  refreshValidityStatus(true).catch(() => {});
  refreshNetworkStatus(true).catch(() => {});
  refreshUserMessagesBadge().catch(() => {});
  // Remember Me: if this computer has a saved login, restore the session
  // without asking for the password again. The main process re-validates
  // the account and its validity before restoring.
  window.erp.tryRememberedLogin().then((remembered) => {
    if (remembered?.ok) {
      state.authenticated = true;
      if (remembered.access) state.access = remembered.access;
      if (remembered.moduleAccess) state.moduleAccess = remembered.moduleAccess;
      if (remembered.modulePermissions) state.modulePermissions = remembered.modulePermissions;
      if (Array.isArray(remembered.lockedModules)) state.lockedModules = remembered.lockedModules;
      if (remembered.validity) {
        state.validity = remembered.validity;
        renderValidityStatus();
      }
      renderAccess();
      openAssignedDepartment();
      softwareUpdateDismissed = false;
      checkSoftwareUpdate(true).catch(() => {});
      showNotice(remembered.message || "Signed in with your saved login.", "success");
      window.erp.getState().then((fresh) => {
        if (fresh?.snapshot) { state.snapshot = fresh.snapshot; renderState(); }
      }).catch(() => {});
      refreshAccess().catch(() => {});
    }
  }).catch(() => {});

  window.setTimeout(() => pollMasterUpdates().catch(() => {}), 1500);
  window.setInterval(() => pollMasterUpdates().catch(() => {}), 5000);
  window.setInterval(() => {
    if ($("#autoUpdate")?.checked && state.authenticated) {
      updateData(false, true).catch(() => {});
    }
    // Re-validate the office network even when automatic updates are off.
    refreshNetworkStatus().catch(() => {});
    refreshUserMessagesBadge().catch(() => {});
  }, 60 * 1000);
  // Fully automatic software update: re-check every 2 hours while
  // ZBOM stays open, signed in or not (1.0.94).
  window.setInterval(() => {
    checkSoftwareUpdate(true).catch(() => {});
  }, SOFTWARE_UPDATE_CHECK_MS);
}

async function openAdminLogin() {
  const overlay = $("#adminLoginOverlay");
  if (overlay) overlay.classList.remove("hidden");

  const usernameInput = $("#adminLoginUsername");
  const passwordInput = $("#adminLoginPassword");
  // Always start hidden, even if the eye toggle was left on Show.
  if (passwordInput) passwordInput.type = "password";
  const errorMsg = $("#adminLoginError");

  if (errorMsg) errorMsg.classList.add("hidden");
  // Show "Forget saved login" only when this computer has a saved login
  // (a remembered session token or saved sign-in credentials).
  try {
    const saved = await window.erp.hasRememberedLogin();
    state.hasSavedLogin = saved?.hasSavedLogin === true;
  } catch { state.hasSavedLogin = false; }
  // Saved sign-in: if Remember Me was checked at the last sign-in, the
  // Employee ID and password are stored encrypted on this computer —
  // fill the fields so the user does not retype them after a restart.
  try {
    const creds = await window.erp.getSavedSignin();
    if (creds?.hasSaved) {
      if (usernameInput && creds.username) usernameInput.value = creds.username;
      // The password is never saved or prefilled — only the revocable
      // remembered-session token keeps the user signed in.
      const rememberBox = $("#rememberMeCheckbox");
      if (rememberBox) rememberBox.checked = true;
      state.hasSavedLogin = true;
    }
  } catch { /* no saved credentials — the fields stay blank */ }
  $("#forgetSavedLogin")?.classList.toggle("hidden", !state.hasSavedLogin);
  // A prefilled saved password must not be revealable until edited.
  protectSavedPassword(passwordInput);

  setTimeout(() => {
    if (usernameInput) (usernameInput.value ? passwordInput : usernameInput).focus();
  }, 10);
}

function openAssignedDepartment() {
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
  if (result.moduleAccess) state.moduleAccess = result.moduleAccess;
  if (result.modulePermissions) state.modulePermissions = result.modulePermissions;
  if (Array.isArray(result.lockedModules)) state.lockedModules = result.lockedModules;
  // An expired account still signs in, but cannot do file work until
  // the Main Admin renews it — show the expiry notice now.
  if (result.validity) {
    state.validity = result.validity;
    renderValidityStatus();
    if (result.validity.hasAccount && result.validity.expired) {
      state.validityPopupShown = true;
      showValidityExpiredPopup();
    }
  }
  $("#adminLoginOverlay").classList.add("hidden");
  $("#adminLoginError").classList.add("hidden");
  renderAccess();
  openAssignedDepartment();
  // Auto-update check on sign-in (1.0.94): a dismissed banner may
  // show again for the newly signed-in user.
  softwareUpdateDismissed = false;
  checkSoftwareUpdate(true).catch(() => {});
  showNotice(result.message, "success");
  // A temporary-password sign-in is one-time: the user must set a new
  // password right away (the temporary password is already used up).
  if (result.tempPasswordUsed) {
    showNotice("You signed in with a temporary password. Please set a new password now.", "warning", {
      label: "Change Password Now",
      onClick: () => {
        changeView("settings");
        document.querySelector(".my-password-panel")?.scrollIntoView({ behavior: "smooth", block: "start" });
        $("#newOwnPassword")?.focus();
      },
    });
  }

  // Reload the snapshot now that we are signed in: the guest snapshot
  // is empty by design, and without this the modules kept showing
  // stale/empty data (e.g. Dia Wise totals) until a restart (1.0.93).
  try {
    const fresh = await window.erp.getState();
    if (fresh?.snapshot) state.snapshot = fresh.snapshot;
    if (fresh?.config) state.config = fresh.config;
    renderState();
  } catch {}
  refreshAccess().catch((error) => {
    console.warn("Post-login refresh error:", error);
  });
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
  if (!$("#registerDepartment").value) {
    $("#registrationError").textContent = "Please select your department. Choose Others if your department is not listed.";
    $("#registrationError").classList.remove("hidden");
    $("#registerDepartment").focus();
    return;
  }
  const password = $("#registerPassword").value;
  if (password !== $("#registerConfirmPassword").value) {
    $("#registrationError").textContent = "Password confirmation does not match.";
    $("#registrationError").classList.remove("hidden");
    return;
  }
  const record = {
    fullName: $("#registerFullName").value.trim(),
    employeeId: $("#registerEmployeeId").value.trim(),
    username: $("#registerUsername")?.value.trim() || "",
    mobile: $("#registerMobile").value.trim(),
    telephone: $("#registerTelephone").value.trim(),
    designation: $("#registerDesignation").value.trim(),
    department: $("#registerDepartment").value,
    company: $("#registerCompany").value,
    password,
    requestSubAdmin: $("#registerRequestSubAdmin").checked,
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
    $("#submitRegistration").textContent = "Create Account";
  }
  if (!result.ok) {
    $("#registrationError").textContent = result.message;
    $("#registrationError").classList.remove("hidden");
    return;
  }
  const login = await window.erp.adminLogin({ username: result.username, password, remember: false });
  if (login.ok) {
    await refreshAccess();
    $("#registrationOverlay").classList.add("hidden");
    $("#adminLoginOverlay").classList.add("hidden");
    openAssignedDepartment();
    showNotice(`${result.message} You are now signed in and can download files.`, "success");
    return;
  }
  $("#registrationOverlay").classList.add("hidden");
  $("#adminLoginOverlay").classList.remove("hidden");
  $("#adminLoginUsername").value = result.username;
  showNotice(`${result.message} Please sign in to continue.`, "success");
  $("#adminLoginUsername").focus();
}

async function downloadResource(resourceId) {
  // Code Requirement is company data (1.0.66): sign-in required,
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
    const group = $("#summarySubmodules");
    const opening = Boolean(group && group.classList.contains("hidden"));
    setNavGroupExpanded("primarySummaryNav", "summarySubmodules", opening);
    // Same collapse rule as the material group (see above): an expand
    // click falls through to changeView("summary") below.
    if (!opening) return;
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
// Dia Wise detail column filters (1.0.93): type in a column's Filter
// box to filter that column; double-click any filter/header clears
// ALL filters (column filters + search).
state.diaColumnFilters = state.diaColumnFilters || {};
document.addEventListener("input", (event) => {
  const input = event.target.closest?.(".dia-column-filter");
  if (!input) return;
  const column = input.dataset.diaFilterColumn;
  if (input.value) state.diaColumnFilters[column] = input.value;
  else delete state.diaColumnFilters[column];
  const pos = input.selectionStart;
  renderDiaWiseSummary();
  const again = document.querySelector(`.dia-column-filter[data-dia-filter-column="${CSS.escape(column)}"]`);
  if (again) { again.focus(); try { again.setSelectionRange(pos, pos); } catch {} }
});
document.addEventListener("dblclick", (event) => {
  if (!event.target.closest?.("#diaSummaryTable thead")) return;
  state.diaColumnFilters = {};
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
    case "uploadCharacteristicsMaster": return window.erp.uploadCharacteristicsMaster(options);
    case "uploadRoutingMaster": return window.erp.uploadRoutingMaster(options);
    case "uploadZkngMaster": return window.erp.uploadZkngMaster(options);
    case "uploadYarnMaster": return window.erp.uploadYarnMaster(options);
    case "uploadLsmwBomMaster": return window.erp.uploadLsmwBomMaster(options);
    default: {
      if (!button.classList.contains("master-file-action")) return null;
      // Generic bottom-of-section Upload must use the dedicated parser
      // for its section (1.0.101): the generic desktop path copied the
      // file without parsing (Dia Wise Z Summary never updated) or
      // refreshing state (Routing/ZKNG/LSMW/Characteristics).
      const section = button.dataset.masterSection;
      if (section === "diaWiseSummary") return window.erp.uploadZSummaryFile(options);
      if (section === "routingUploadFormat") return window.erp.uploadRoutingMaster(options);
      if (section === "zkngMaterialUpload") return window.erp.uploadZkngMaster(options);
      if (section === "lsmwBomUpload") return window.erp.uploadLsmwBomMaster(options);
      if (section === "characteristicsUpload") return window.erp.uploadCharacteristicsMaster(options);
      return window.erp.uploadMasterSection(section, options);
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
$("#prodUploadedDownloadBtn")?.addEventListener("click", prodExportExcel);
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
  pendingExcluded.clear();
  if (!$("#excelSelectAll")?.checked) {
    allValues.forEach((value) => pendingExcluded.add(value));
  }
  renderExcelValueList();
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
$("#browseFolder")?.addEventListener("click", async () => {
  // The folder is chosen in the system picker and stored without ever
  // showing its network location in the app.
  const folder = await window.erp.chooseFolder();
  if (folder) {
    state.pendingSharePath = folder;
    const shareInput = $("#sharePathInput");
    if (shareInput) shareInput.value = folder;
    const note = $("#networkFolderNote");
    if (note) note.textContent = "A new folder was chosen — press Save Settings to use it.";
  }
});
$("#testSharePath")?.addEventListener("click", async () => {
  const note = $("#sharePathTestNote");
  const value = $("#sharePathInput")?.value.trim() || "";
  if (note) note.textContent = "Testing…";
  try {
    const result = await window.erp.testSharePath(value);
    if (note) note.textContent = result?.message || "Test failed.";
  } catch (error) {
    if (note) note.textContent = `Test failed: ${error.message}`;
  }
});
$("#saveSettings")?.addEventListener("click", async () => {
  const typedShare = state.access?.role === "main_admin" ? $("#sharePathInput")?.value.trim() : "";
  state.config = await window.erp.saveSettings({
    sharePath: state.pendingSharePath || typedShare || state.config.sharePath,
    autoUpdate: $("#autoUpdate").checked,
  });
  state.pendingSharePath = "";
  const note = $("#networkFolderNote");
  if (note) note.textContent = "";
  showNotice("Settings saved on this computer.", "success");
  refreshNetworkStatus().catch(() => {});
});
$("#openDownloadedFile")?.addEventListener("click", () => {
  if (state.lastDownloadedFile) window.erp.openPath(state.lastDownloadedFile);
  $("#downloadComplete").classList.add("hidden");
});
$("#closeDownloadNotice")?.addEventListener("click", () => $("#downloadComplete").classList.add("hidden"));
$("#checkSoftwareUpdate")?.addEventListener("click", () => checkSoftwareUpdate(false));
$("#dismissSoftwareUpdate")?.addEventListener("click", () => {
  // Later only hides the notice: the downloaded update still
  // installs automatically when ZBOM closes, and the banner returns
  // at the next check / sign-in / newer version.
  softwareUpdateDismissed = true;
  softwareUpdateDismissedVersion = softwareUpdateDownloadedVersion;
  softwareUpdateDismissedAt = Date.now();
  $("#softwareUpdate").classList.add("hidden");
});
$("#checkOnlineUpdate")?.addEventListener("click", () => {
  softwareUpdateDismissed = false;
  checkSoftwareUpdate(false);
});
$("#installSoftwareUpdate")?.addEventListener("click", async () => {
  $("#installSoftwareUpdate").disabled = true;
  $("#installSoftwareUpdate").textContent = softwareUpdateDownloadedVersion
    ? "Restarting…" : softwareUpdateSource === "online" ? "Downloading…" : "Verifying…";
  const result = softwareUpdateDownloadedVersion
    && typeof window.erp.restartToUpdate === "function"
    ? await window.erp.restartToUpdate()
    : softwareUpdateSource === "online"
    ? await window.erp.installOnlineUpdate()
    : await window.erp.installSoftwareUpdate();
  if (!result.ok) {
    showNotice(result.message, "warning");
    $("#installSoftwareUpdate").disabled = false;
    $("#installSoftwareUpdate").textContent = softwareUpdateDownloadedVersion
      ? "Restart now" : "Update Now & Restart";
  } else if (result.dryRun) {
    showNotice(result.message, "success");
    $("#installSoftwareUpdate").disabled = false;
    $("#installSoftwareUpdate").textContent = softwareUpdateDownloadedVersion
      ? "Restart now" : "Update Now & Restart";
  }
});
$("#publishSoftwareUpdate")?.addEventListener("click", async () => {
  const version = $("#publishVersion").value.trim();
  const result = await window.erp.publishSoftwareUpdate(version);
  if (result.canceled) return;
  showNotice(result.message, result.ok ? "success" : "warning");
  if (result.ok) checkSoftwareUpdate(true);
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
$("#userActivityUser")?.addEventListener("change", (event) => {
  state.userActivitySelected = event.target.value;
  renderUserActivityDetails();
});
["userActivitySearch", "userActivityFrom", "userActivityTo", "userActivityModuleFilter", "userActivityFileFilter"].forEach((id) => {
  $(`#${id}`)?.addEventListener("input", () => renderUserActivityTable());
  $(`#${id}`)?.addEventListener("change", () => renderUserActivityTable());
});
$("#userActivityExport")?.addEventListener("click", () => exportUserActivityCsv());
$("#moduleAccessScopeType")?.addEventListener("change", () => renderModuleAccessPanel());
$("#moduleAccessDepartment")?.addEventListener("change", () => renderModuleAccessList());
$("#moduleAccessUser")?.addEventListener("change", () => renderModuleAccessList());
$("#moduleGrantsUser")?.addEventListener("change", () => renderModuleGrantsList());
$("#forgetSavedLogin")?.addEventListener("click", async () => {
  await window.erp.forgetRememberedLogin().catch(() => {});
  state.hasSavedLogin = false;
  $("#forgetSavedLogin")?.classList.add("hidden");
  showNotice("Saved login forgotten on this computer.", "success");
});
$("#generateTempPassword")?.addEventListener("click", async () => {
  const btn = $("#generateTempPassword");
  const targetUsername = $("#passwordAdminAccount")?.value || "";
  if (!targetUsername) {
    showNotice("Choose an account first.", "warning");
    return;
  }
  btn.disabled = true;
  btn.textContent = "Generating…";
  try {
    const result = await window.erp.generateTempPassword({ targetUsername });
    if (!result || !result.ok) {
      showNotice(result?.message || "Could not create a temporary password.", "warning");
      return;
    }
    state.tempPasswordValue = result.tempPassword;
    const resultBox = $("#tempPasswordResult");
    if (resultBox) {
      resultBox.classList.remove("hidden");
      const valueInput = $("#tempPasswordValue");
      if (valueInput) valueInput.value = result.tempPassword;
      const meta = $("#tempPasswordMeta");
      if (meta) meta.textContent = `For ${result.targetName || result.targetUsername} · works once · valid until ${formatDate(result.expiresAt)} · the main password is unchanged.`;
    }
    showNotice(result.message || "Temporary password created.", "success");
    refreshTempPasswordStatus();
  } catch (error) {
    showNotice(`Could not create a temporary password: ${error.message}`, "warning");
  } finally {
    btn.disabled = false;
    btn.textContent = "Generate Temporary Password";
  }
});
$("#copyTempPassword")?.addEventListener("click", async () => {
  const value = state.tempPasswordValue || $("#tempPasswordValue")?.value || "";
  if (!value) return;
  try {
    await navigator.clipboard.writeText(value);
    showNotice("Temporary password copied.", "success");
  } catch {
    $("#tempPasswordValue")?.select();
    showNotice("Select the password above and copy it.", "info");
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
$("#openRegistration")?.addEventListener("click", openRegistration);
$("#cancelRegistration")?.addEventListener("click", closeRegistration);
$("#submitRegistration")?.addEventListener("click", submitRegistration);
$("#trialClose")?.addEventListener("click", hideTrialExpiredPopup);
$("#trialCreateAccount")?.addEventListener("click", () => { hideTrialExpiredPopup(); openRegistration(); });
$("#trialSignIn")?.addEventListener("click", () => { hideTrialExpiredPopup(); openAdminLogin(); });
$("#trialDailyContinue")?.addEventListener("click", dismissTrialDailyPrompt);
$("#trialDailySignIn")?.addEventListener("click", () => { dismissTrialDailyPrompt(); openAdminLogin(); });
$("#trialDailyCreateAccount")?.addEventListener("click", () => { dismissTrialDailyPrompt(); openRegistration(); });
$("#trialResetBtn")?.addEventListener("click", async () => {
  const btn = $("#trialResetBtn");
  btn.disabled = true;
  try {
    const result = await window.erp.resetTrial();
    if (result && result.ok) {
      state.trial = result.trial;
      renderTrialStatus();
      showNotice("Free trial reset — a new 7 days starts now on this computer.", "success");
    } else {
      showNotice(result?.message || "Trial could not be reset.", "warning");
    }
  } catch (e) {
    showNotice(`Trial could not be reset: ${e.message}`, "warning");
  } finally {
    btn.disabled = false;
  }
});
$("#trialExtendBtn")?.addEventListener("click", async () => {
  const btn = $("#trialExtendBtn");
  btn.disabled = true;
  try {
    const result = await window.erp.extendTrial(7);
    if (result && result.ok) {
      state.trial = result.trial;
      renderTrialStatus();
      showNotice("Free trial extended by 7 days.", "success");
    } else {
      showNotice(result?.message || "Trial could not be extended.", "warning");
    }
  } catch (e) {
    showNotice(`Trial could not be extended: ${e.message}`, "warning");
  } finally {
    btn.disabled = false;
  }
});
// Account validity: expiry notice + Main Admin renewal panel.
$("#validityCloseBtn")?.addEventListener("click", hideValidityExpiredPopup);
$("#validityRequestRecoveryBtn")?.addEventListener("click", requestAccountRecovery);
$("#validityDuration")?.addEventListener("change", () => {
  $("#validityCustomDateField")?.classList.toggle("hidden", $("#validityDuration")?.value !== "custom");
});
$("#validityRenewBtn")?.addEventListener("click", renewSelectedAccount);
$("#validityRequests")?.addEventListener("click", (event) => {
  const approveBtn = event.target.closest("[data-recovery-approve]");
  const rejectBtn = event.target.closest("[data-recovery-reject]");
  if (approveBtn) respondRecoveryRequest(approveBtn.dataset.recoveryApprove, true);
  else if (rejectBtn) respondRecoveryRequest(rejectBtn.dataset.recoveryReject, false);
});
// Office network: retry the connection check, or dismiss the message.
$("#networkRetryBtn")?.addEventListener("click", async () => {
  const btn = $("#networkRetryBtn");
  if (btn) { btn.disabled = true; btn.textContent = "Checking…"; }
  try {
    const result = await refreshNetworkStatus(true);
    if (result?.reachable) showNotice("Office network is available.", "success");
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = "Retry Connection"; }
  }
});
$("#networkCloseBtn")?.addEventListener("click", hideNetworkOverlay);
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
$("#userMessagesList")?.addEventListener("click", (event) => {
  const groupRow = event.target.closest("[data-user-messages-open-group]");
  if (groupRow) { selectUserMessagesGroup(groupRow.dataset.userMessagesOpenGroup); return; }
  const row = event.target.closest("[data-user-messages-open]");
  if (row) selectUserMessagesPeer(row.dataset.userMessagesOpen);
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
$("#cancelAdminLogin")?.addEventListener("click", () => $("#adminLoginOverlay").classList.add("hidden"));
$("#cancelAccessRestricted")?.addEventListener("click", () => $("#accessRestrictedOverlay").classList.add("hidden"));
$("#guestLockedClose")?.addEventListener("click", () => $("#guestLockedOverlay").classList.add("hidden"));
$("#guestLockedSignIn")?.addEventListener("click", () => { $("#guestLockedOverlay").classList.add("hidden"); openAdminLogin(); });
$("#guestLockedRegister")?.addEventListener("click", () => { $("#guestLockedOverlay").classList.add("hidden"); openRegistration(); });
$("#cancelAccessDenied")?.addEventListener("click", () => $("#accessDeniedOverlay").classList.add("hidden"));
$("#submitAccessRequestBtn")?.addEventListener("click", submitAccessRequest);
$("#accessRequestsRefreshBtn")?.addEventListener("click", loadAccessRequestsAdmin);
// Forgot password (1.0.92) + password reset requests + duplicate repair.
$("#forgotPasswordBtn")?.addEventListener("click", async () => {
  const identifier = $("#adminLoginUsername").value.trim()
    || window.prompt("Enter your Employee ID, username, or email:");
  if (!identifier) return;
  const result = await window.erp.requestPasswordReset({ identifier });
  showNotice(result.message, "info");
});
async function loadPasswordResetsAdmin() {
  const box = $("#passwordResetsAdminList");
  if (!box) return;
  const result = await window.erp.getPasswordResetRequests();
  if (!result.ok) { box.innerHTML = `<p class="module-access-note">${result.message}</p>`; return; }
  const pending = (result.requests || []).filter((r) => r.status === "pending");
  if (!pending.length) { box.innerHTML = '<p class="module-access-note">No pending password reset requests.</p>'; return; }
  box.innerHTML = "";
  pending.forEach((r) => {
    const row = document.createElement("div");
    row.className = "access-request-row";
    const label = document.createElement("span");
    label.textContent = `${r.fullName || r.employeeId} (${r.employeeId}${r.username ? " · @" + r.username : ""}) — ${new Date(r.requestedAt).toLocaleString()}`;
    const reset = document.createElement("button");
    reset.type = "button"; reset.textContent = "Reset Password";
    reset.addEventListener("click", async () => {
      const res = await window.erp.respondPasswordReset({ requestId: r.id, action: "reset" });
      if (res.ok && res.tempPassword) {
        window.prompt(`Temporary password for ${r.fullName || r.employeeId} (shown once, works 24 hours):`, res.tempPassword);
      } else showNotice(res.message, res.ok ? "success" : "warning");
      loadPasswordResetsAdmin();
    });
    const reject = document.createElement("button");
    reject.type = "button"; reject.textContent = "Reject";
    reject.addEventListener("click", async () => {
      const res = await window.erp.respondPasswordReset({ requestId: r.id, action: "reject" });
      showNotice(res.message, res.ok ? "success" : "warning");
      loadPasswordResetsAdmin();
    });
    row.append(label, reset, reject);
    box.appendChild(row);
  });
}
$("#passwordResetsRefreshBtn")?.addEventListener("click", loadPasswordResetsAdmin);

// Signed-In Devices (1.0.96): LAN session list, force-logout, and
// the per-user 2-computer allowance.
async function loadDeviceSessionsAdmin() {
  const box = $("#deviceSessionsAdminList");
  if (!box || typeof window.erp.listDeviceSessions !== "function") return;
  const result = await window.erp.listDeviceSessions();
  if (!result.ok) { box.innerHTML = `<p class="module-access-note">${escapeHtml(result.message || "Could not load devices.")}</p>`; return; }
  const sessions = result.sessions || [];
  if (!sessions.length) { box.innerHTML = `<p class="module-access-note">Nobody is signed in on the office network right now.</p>`; return; }
  const limits = {};
  (state.access?.subAdmins || []).forEach((u) => { limits[String(u.employeeId || u.windowsUsername || "").toLowerCase()] = u.deviceLimit === 2 ? 2 : 1; });
  box.innerHTML = sessions.map((r) => {
    const limit = limits[String(r.employeeId || "").toLowerCase()] || 1;
    return `<div class="access-request-row">
      <div><strong>${escapeHtml(r.fullName || r.employeeId)}</strong> (${escapeHtml(r.employeeId)})<br>
      <span class="module-access-note">${escapeHtml(r.deviceName || "Unknown device")} · ${escapeHtml(r.deviceType || "")} · Signed in ${escapeHtml(String(r.signedInAt || "").slice(0, 16).replace("T", " "))} · Last active ${escapeHtml(String(r.lastActiveAt || "").slice(0, 16).replace("T", " "))} · Limit: ${limit} computer${limit === 2 ? "s" : ""}</span></div>
      <div>
        <button type="button" data-device-limit="${escapeHtml(r.employeeId)}" data-limit="${limit === 2 ? "1" : "2"}">${limit === 2 ? "Limit to 1 computer" : "Allow 2 computers"}</button>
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
    await refreshAccess().catch(() => {});
    loadDeviceSessionsAdmin();
  }));
}
$("#deviceSessionsRefreshBtn")?.addEventListener("click", loadDeviceSessionsAdmin);
$("#repairDuplicatesBtn")?.addEventListener("click", async () => {
  if (!window.confirm("Merge duplicate account records? The active account for each ID is kept; extras are archived, never deleted.")) return;
  const result = await window.erp.repairDuplicateAccounts();
  showNotice(result.message, result.ok ? "success" : "warning");
  if (result.ok && result.subAdmins) { state.access.subAdmins = result.subAdmins; renderAccess(); }
});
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
$("#onlineMasterSyncConnect")?.addEventListener("click", async () => {
  const input = $("#onlineMasterSyncPassword");
  const button = $("#onlineMasterSyncConnect");
  if (button) { button.disabled = true; button.textContent = "Connecting…"; }
  try {
    const result = await window.erp.onlineMasterSyncConnect(input?.value || "");
    if (input) input.value = "";
    showNotice(result.message || (result.ok ? "Connected." : "Could not connect."), result.ok ? "success" : "warning");
    await refreshOnlineMasterSyncPanel();
  } catch (error) {
    showNotice(`Could not connect: ${error.message}`, "warning");
  } finally {
    if (button) { button.disabled = false; button.textContent = "Connect"; }
  }
});
$("#onlineMasterSyncDisconnect")?.addEventListener("click", async () => {
  const result = await window.erp.onlineMasterSyncDisconnect().catch(() => null);
  showNotice(result?.message || "Disconnected.", result?.ok ? "success" : "warning");
  await refreshOnlineMasterSyncPanel();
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
// Header profile dropdown (1.0.18): click the avatar + name in the
// top-right header to open the user settings; closes on outside click,
// Escape, or after choosing an action.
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
// 1.0.20: the name is a separate element left of the avatar (ManyReach
// style); clicking either one opens the same dropdown.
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
$("#headerProfileSoundBtn")?.addEventListener("click", (e) => {
  e.stopPropagation();
  toggleUserMessageSound();
});
$("#userMessagesSoundBtn")?.addEventListener("click", () => toggleUserMessageSound());
$("#changeProfilePhotoButton")?.addEventListener("click", (e) => {
  e.stopPropagation();
  toggleHeaderProfileDropdown(false);
  if (!state.authenticated) {
    openAdminLogin();
  } else {
    selectProfilePhoto();
  }
});
// Support row (1.0.19): the replacement contact channel after the old
// Support system was removed in 1.0.17. Opens Messages with the Main
// Admin conversation (found by role, never hardcoded); guests get the
// sign-in dialog. Logout stays the last row of the dropdown.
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
async function performLogoutAndSwitchUser() {
  // Logout must never transition into the sign-in flow. The user can choose
  // Sign In / Create Account afterward from Guest mode.
  toggleHeaderProfileDropdown(false);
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
  // (1.0.66 sign-out bypass fix): drop every private snapshot,
  // module state, message and department file before rendering the
  // guest view. Visible Reviews are public and reload on demand.
  state.snapshot = { materials: [], summary: [], diaWiseSummary: [], diaWiseTotals: {}, zSummary: [], zSummaryMeta: null, finishType: [], sources: {}, updatedAt: null };
  state.codeRequirementPreview = { rows: [], file: "", sheetName: "" };
  state.departmentFiles = [];
  state.departmentStatuses = {};
  state.departments = [];
  state.sapAssistant = null;
  state.sapAssistantSheet = { id: null, query: "", page: 1, data: null };
  state.manpower = null;
  state.manpowerPerson = null;
  state.manpowerPeople = { query: "", page: 1, data: null };
  state.machineProfile = null;
  state.machineProfileDetail = null;
  state.routing = {};
  state.zkng = {};
  state.lsmwBom = {};
  state.bomCheck = {};
  state.characteristics = {};
  state.userMessagesUsers = [];
  state.userMessagesConversations = [];
  state.userMessagesGroups = [];
  state.userMessagesThread = [];
  state.userMessagesTotalUnread = 0;
  state.userMessagesSelectedPeer = null;
  state.userMessagesSelectedGroup = null;
  state.reviewsData = null;
  state.filteredMaterials = [];
  state.filteredSummary = [];
  state.filteredDiaWiseSummary = [];
  state.filteredFinishType = [];
  state.moduleAccess = {};
  state.lockedModules = [];
  state.usageAnalytics = [];
  state.profileImageDataUrl = "";
  state.logoutCompletedAt = Date.now();
  state.validity = null;
  state.validityPopupShown = false;
  hideValidityExpiredPopup();
  renderAccess();
  changeView("productionCalculation");
  $("#adminLoginOverlay")?.classList.add("hidden");
  showNotice("Signed out successfully. You are now using Guest mode.", "success");
  // Refresh the trial status for the guest who is now using the app, so
  // the trial line and the file-operation gate use the current record.
  refreshTrialStatus().catch(() => {});
  refreshValidityStatus().catch(() => {});
  if (window.erp && typeof window.erp.logout === "function") {
    window.erp.logout().catch((err) => console.warn("Background logout error:", err));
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
  const fill = document.querySelector(".processing-progress-fill");
  if (fill) fill.style.width = "8%";
  overlay.classList.remove("hidden");
}

function hideProcessingOverlay() {
  const overlay = $("#fileProcessingOverlay");
  if (!overlay) return;
  overlay.classList.add("hidden");
  const fill = document.querySelector(".processing-progress-fill");
  if (fill) fill.style.width = "";
}

// Real staged progress (1.0.19): the main process reports
// erp:bom-check-v2-progress events at real work boundaries; the overlay
// fill + text follow them. window.__bomCheckV2ProgressLog records every
// stage for the CDP tests.
window.__bomCheckV2ProgressLog = [];
function setProcessingOverlayProgress(percent, text) {
  const fill = document.querySelector(".processing-progress-fill");
  if (fill) fill.style.width = `${Math.max(0, Math.min(100, Number(percent) || 0))}%`;
  if (text && $("#processingOverlayText")) $("#processingOverlayText").textContent = text;
}
if (typeof window.erp?.onBomCheckV2Progress === "function") {
  window.erp.onBomCheckV2Progress((data) => {
    window.__bomCheckV2ProgressLog.push(data);
    setProcessingOverlayProgress(data?.percent, data?.label);
  });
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
    showNotice(result.message, result.ok && !result.state?.unmatchedRows ? "success" : "warning");
    if (result.state) {
      state.routing = result.state;
      renderRoutingState();
      if (result.ok) window.erp.recordUsage({ action: "import", module: "ROUTING Material Import", moduleId: "routingUploadFormat", seconds: 0, file: result.state.materialFile || "", detail: result.message }).catch(() => {});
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
    showNotice(result.message, result.ok && !result.state?.unmatchedRows ? "success" : "warning");
    if (result.state) {
      state.zkng = result.state; renderZkngState();
      if (result.ok) window.erp.recordUsage({ action: "import", module: "ZKNG Material Import", moduleId: "zkngMaterialUpload", seconds: 0, file: result.state.materialFile || "", detail: result.message }).catch(() => {});
    }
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
      showNotice(result.message, result.ok ? "success" : "warning");
      if (result.state) {
        state.lsmwBom = result.state; renderLsmwBomState();
        if (result.ok) window.erp.recordUsage({ action: "import", module: "LSMW BOM Import", moduleId: "lsmwBomUpload", seconds: 0, file: result.state.materialFile || "", detail: result.message }).catch(() => {});
      }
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
  showProcessingOverlay("Uploading Yarn Master", "Choose a file…");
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
  showProcessingOverlay("Reading BOM File", "Choose a file…");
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
      state.bomCheckViewingHistory = null;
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
  state.bomCheckViewingHistory = null;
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
    showProcessingOverlay("Preparing Result File", "Building the result file, please wait…");
    try {
      const result = await window.erp.downloadBomCheckV2Report();
      hideProcessingOverlay();
      showNotice(result.message, result.ok ? "success" : "warning");
      if (result.ok) {
        state.lastDownloadedFile = result.path;
        $("#downloadedFileName").textContent = result.path.split(/[\\/]/).pop();
        $("#downloadComplete").classList.remove("hidden");
      }
    } catch (error) {
      hideProcessingOverlay();
      showNotice(`Download failed: ${error.message}`, "warning");
    } finally {
      hideProcessingOverlay();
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
      showNotice(result.message, result.ok ? "success" : "warning");
      if (result.state) {
        state.characteristics = result.state; renderCharacteristicsState();
        if (result.ok) window.erp.recordUsage({ action: "import", module: "Characteristics Import", moduleId: "characteristicsUpload", seconds: 0, file: result.state.materialFile || "", detail: result.message }).catch(() => {});
      }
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

// SAP Assistant (1.0.26): upload merges new rows into the shared master;
// search filters the current sheet (debounced, server-side); the pager
// moves one page at a time.
$("#uploadSapAssistantFile")?.addEventListener("click", async () => {
  if (typeof window.erp.uploadSapAssistantFile !== "function") return;
  const button = $("#uploadSapAssistantFile");
  button.disabled = true;
  showProcessingOverlay("Merging SAP Assistant File", "New rows are being merged into the master file, please wait…");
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

// Knitting Team (1.0.29): upload merges into the shared master; search filters
// (debounced); filter-table rows, tree nodes and people rows all drill
// down through event delegation on the section.
$("#uploadManpowerFile")?.addEventListener("click", async () => {
  if (typeof window.erp.uploadManpowerFile !== "function") return;
  const button = $("#uploadManpowerFile");
  button.disabled = true;
  showProcessingOverlay("Merging Knitting Team File", "New rows are being merged into the master file, please wait…");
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
$("#manpowerClearFilter")?.addEventListener("click", () => {
  const s = $("#manpowerSearch");
  if (s) s.value = "";
  const f = $("#manpowerFloor");
  if (f) f.value = "";
  state.manpowerPeople.query = "";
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
      applyManpowerScope(JSON.parse(scopeEl.dataset.mpScope || "{}"));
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
$$(".export").forEach((button) => button.addEventListener("click", () => exportCurrent(button.dataset.format)));

initialize().catch((error) => showNotice(`Software could not start: ${error.message}`, "warning"));
window.setInterval(async () => {
  const seconds = Math.max(1, Math.round((Date.now() - (state.viewStartedAt || Date.now())) / 1000));
  const currentLabel = { dashboard: "Overview", materials: "Fabric Material Code", codeRequirement: "Code Requirement File", routingUploadFormat: "ROUTING Upload File", characteristicsUpload: "Characteristics Upload File", sapAssistant: "SAP Assistant", zkngMaterialUpload: "ZKNG Material Upload File", lsmwBomUpload: "LSMW BOM Upload File", bomCheck: "BOM Check", summary: "Circular Knitting", diaWiseSummary: "Dia Wise Summary", manpower: "Knitting Team", machineProfile: "Machine Profile", productionCalculation: "Production Calculation", fleeceCalculation: "Fabric Yarn Calculation", department: state.department || "Department Workspace", administration: "Administration", settings: "Settings", userMessages: "Messages" }[state.view] || state.view;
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
