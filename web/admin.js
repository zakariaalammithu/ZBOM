// web/admin.js — ZBOM Remote Admin panel (Batch 1, 1.0.52; Batch 3,
// 1.0.55: reverse import, module access/grants/recovery, temp reset).
// Main Admin only: sign-in reuses POST /api/login (env-var admin,
// 30-minute HMAC token in sessionStorage, shared with the main app).
// All data comes from /api/admin/*; the browser never talks to
// Supabase directly and never sees any password hash.
"use strict";
  var PANEL_ROLES = [
    { value: "standard_user", label: "Standard User" },
    { value: "power_user", label: "Power User" },
    { value: "master_user", label: "Master User" },
    { value: "department_head", label: "Department Head" },
    { value: "admin", label: "Admin" },
    { value: "company_admin", label: "Company Admin" }
  ];
  function roleLabel(role) {
    if (role === "free_user") return "Free User";
    var found = PANEL_ROLES.find(function (r) { return r.value === role; });
    return found ? found.label : "Standard User";
  }

(function () {
  var TOKEN_KEY = "zbom-online-token";
  var state = { users: [], selectedId: "", sync: null, pendingOps: [], departments: [],
    moduleAccessModules: [], grantModules: [], access: null, grants: null, importState: null,
    actor: null, companies: [] };

  function $(id) { return document.getElementById(id); }
  function esc(value) {
    return String(value == null ? "" : value)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }
  function getToken() {
    try { return window.sessionStorage ? window.sessionStorage.getItem(TOKEN_KEY) : null; }
    catch (e) { return null; }
  }
  function setToken(token) {
    try {
      if (!window.sessionStorage) return;
      if (token) window.sessionStorage.setItem(TOKEN_KEY, token);
      else window.sessionStorage.removeItem(TOKEN_KEY);
    } catch (e) { /* session storage unavailable */ }
  }

  function showSignIn(message) {
    $("panel").classList.add("hidden");
    $("signInCard").classList.remove("hidden");
    $("applyCard").classList.remove("hidden");
    $("signOutBtn").classList.add("hidden");
    $("whoAmI").textContent = "";
    var err = $("signInError");
    if (message) { err.textContent = message; err.classList.remove("hidden"); }
    else err.classList.add("hidden");
  }

  function showPanel() {
    $("signInCard").classList.add("hidden");
    $("applyCard").classList.add("hidden");
    $("panel").classList.remove("hidden");
    $("signOutBtn").classList.remove("hidden");
  }

  function panelMessage(text, kind) {
    var box = $("panelMessage");
    if (!text) { box.classList.add("hidden"); return; }
    box.className = "banner " + (kind || "ok");
    box.textContent = text;
    box.classList.remove("hidden");
  }

  async function api(path, options) {
    var opts = options || {};
    var headers = { Accept: "application/json" };
    var token = getToken();
    if (token) headers.Authorization = "Bearer " + token;
    if (opts.body !== undefined) headers["Content-Type"] = "application/json";
    var res = await fetch(path, {
      method: opts.method || "GET",
      headers: headers,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    });
    if (res.status === 401) {
      setToken(null);
      showSignIn("Your session has ended. Please sign in again.");
      throw new Error("unauthorized");
    }
    return res;
  }

  async function apiJson(path, options) {
    var res = await api(path, options);
    var data = await res.json().catch(function () { return {}; });
    if (!res.ok || data.ok === false) {
      throw new Error(data.message || ("Request failed (" + res.status + ")."));
    }
    return data;
  }

  function fmtDate(iso) {
    if (!iso) return "—";
    var d = new Date(iso);
    if (isNaN(d.getTime())) return String(iso);
    return d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
  }

  function validityPill(user) {
    if (!user.active) return '<span class="pill grey">Removed</span>';
    var until = Date.parse(user.validUntil || "");
    var now = Date.now();
    if (!isFinite(until) || until <= now) return '<span class="pill red">Expired</span>';
    if (until - now <= 30 * 24 * 60 * 60 * 1000) return '<span class="pill amber">Expiring</span>';
    return '<span class="pill green">Valid</span>';
  }

  function renderSync() {
    var banner = $("syncBanner");
    var sync = state.sync;
    if (!sync || !sync.synced) {
      banner.className = "banner warn";
      banner.textContent = "Office state not synced yet — import a state file first. "
        + "You can prepare changes below, but the update file cannot be downloaded until the first import.";
      $("exportBtn").disabled = true;
      $("exportBaseInfo").textContent = "Base: not synced yet.";
    } else {
      var ageDays = (Date.now() - Date.parse(sync.lastOfficeImportAt)) / 86400000;
      banner.className = "banner " + (ageDays > 7 ? "warn" : "ok");
      banner.textContent = "Office state last synced: " + fmtDate(sync.lastOfficeImportAt) + "."
        + (ageDays > 7 ? " This base is over 7 days old — import a fresh state file before a big export." : "");
      $("exportBtn").disabled = state.pendingOps.length === 0;
      $("exportBaseInfo").textContent = "Base synced " + fmtDate(sync.lastOfficeImportAt)
        + (sync.lastExportFileId ? " · Last export: " + sync.lastExportFileId : "");
    }
  }

  function renderPendingOps() {
    var box = $("pendingOpsBox");
    if (!state.pendingOps.length) {
      box.innerHTML = '<p class="muted">No pending changes. Changes you make above will appear here until they are exported.</p>';
    } else {
      box.innerHTML = "<p><strong>" + state.pendingOps.length + " pending change(s)</strong></p>"
        + '<div class="ops">' + state.pendingOps.map(function (row) {
          var op = row.op || {};
          var target = op.employeeId || (op.account && op.account.employeeId) || "";
          return esc(op.type) + (target ? " · " + esc(target) : "") + " · " + esc(fmtDate(row.createdAt));
        }).join("\n") + "</div>";
    }
    renderSync();
  }

  function renderUsers() {
    var body = $("usersBody");
    if (!state.users.length) {
      body.innerHTML = '<tr><td colspan="7" class="muted">No users found. '
        + (state.sync && !state.sync.synced
          ? "Office accounts appear here after the first state import; accounts you add below appear immediately."
          : "")
        + "</td></tr>";
    } else {
      body.innerHTML = state.users.map(function (user) {
        return '<tr class="clickable' + (user.employeeId === state.selectedId ? " selected" : "")
          + '" data-employee-id="' + esc(user.employeeId) + '">'
          + "<td>" + esc(user.employeeId) + "</td>"
          + "<td>" + esc(user.username || "—") + "</td>"
          + "<td>" + esc(user.fullName) + "</td>"
          + "<td>" + esc(user.department) + "</td>"
          + "<td>" + esc(roleLabel(user.role)) + "</td>"
          + "<td>" + esc(fmtDate(user.validUntil)) + "</td>"
          + "<td>" + validityPill(user)
          + (user.requestStatus === "pending" ? ' <span class="pill amber">Sub-Admin requested</span>' : "")
          + "</td></tr>";
      }).join("");
      body.querySelectorAll("tr[data-employee-id]").forEach(function (tr) {
        tr.addEventListener("click", function () { selectUser(tr.dataset.employeeId); });
      });
    }
    renderSubAdminRequests();
    renderUserDetail();
  }

  function renderSubAdminRequests() {
    var pending = state.users.filter(function (u) { return u.requestStatus === "pending"; });
    var box = $("subAdminList");
    if (!pending.length) {
      box.innerHTML = '<p class="muted">No pending requests.</p>';
      return;
    }
    box.innerHTML = pending.map(function (user) {
      return '<div class="row" style="align-items:center;border-bottom:1px solid var(--line);padding:8px 0">'
        + "<div><strong>" + esc(user.fullName) + "</strong> (" + esc(user.employeeId) + ")<br>"
        + '<span class="muted">Requested department: ' + esc(user.requestedDepartment || user.department) + "</span></div>"
        + '<div style="flex:0"><button class="small" data-approve="' + esc(user.employeeId) + '">Approve</button> '
        + '<button class="small secondary" data-reject="' + esc(user.employeeId) + '">Reject</button></div></div>';
    }).join("");
    box.querySelectorAll("[data-approve]").forEach(function (btn) {
      btn.addEventListener("click", function () { reviewSubAdmin(btn.dataset.approve, true); });
    });
    box.querySelectorAll("[data-reject]").forEach(function (btn) {
      btn.addEventListener("click", function () { reviewSubAdmin(btn.dataset.reject, false); });
    });
  }

  function selectedUser() {
    return state.users.find(function (u) { return u.employeeId === state.selectedId; }) || null;
  }

  function selectUser(employeeId) {
    state.selectedId = state.selectedId === employeeId ? "" : employeeId;
    renderUsers();
  }

  function renderUserDetail() {
    var box = $("userDetail");
    var user = selectedUser();
    if (!user) { box.classList.add("hidden"); box.innerHTML = ""; return; }
    box.classList.remove("hidden");
    box.innerHTML =
      "<h3 style='margin:0 0 6px'>" + esc(user.fullName) + " (" + esc(user.employeeId) + ")</h3>"
      + '<p class="muted" style="margin:0 0 12px">'
      + esc(user.designation) + " · " + esc(user.department) + " · " + esc(user.company)
      + " · Mobile " + esc(user.mobile || "—")
      + (user.telephone ? " · Tel " + esc(user.telephone) : "")
      + " · Valid until " + esc(fmtDate(user.validUntil))
      + " · Password " + (user.passwordSet ? "set" : "not set yet")
      + " · " + (user.syncLabel || (user.passwordSet ? "Synced — can sign in on any computer" : "Not synced yet — no online password"))
      + "</p>"
      + '<div class="row">'
      + '<div><label>Renew validity</label><select id="renewMonths">'
      + '<option value="1">1 month</option><option value="2">2 months</option>'
      + '<option value="3" selected>3 months</option><option value="6">6 months</option>'
      + '<option value="12">12 months</option></select></div>'
      + '<div><label>Or custom expiry date</label><input id="renewCustom" type="date"></div>'
      + '<div style="flex:0"><button id="renewBtn">Renew</button></div>'
      + '<div><label>Role</label><select id="roleSelect">'
      + PANEL_ROLES.map(function (r) {
          return '<option value="' + r.value + '"' + (user.role === r.value ? " selected" : "") + ">" + r.label + "</option>";
        }).join("")
      + "</select></div>"
      + '<div style="flex:0"><button id="roleBtn" class="secondary">Set Role</button></div>'
      + "</div>"
      + '<div class="row" style="margin-top:14px">'
      + '<div><label>Temporary password reset</label>'
      + '<p class="muted" style="margin:0">Creates a one-time temporary password (shown once). The user signs in with it and sets their own password. It works in the office after the update file is applied there.</p></div>'
      + '<div style="flex:0"><button id="resetPasswordBtn" class="secondary">Reset Password</button></div>'
      + "</div>"
      + '<div class="row" style="margin-top:14px">'
      + '<div><label>Remove account — reason (required)</label><input id="removeReason" placeholder="Why is this account being removed?"></div>'
      + '<div style="flex:0"><button id="removeBtn" class="danger">Remove Account</button></div>'
      + "</div>";
    $("renewBtn").addEventListener("click", renewSelected);
    $("roleBtn").addEventListener("click", setRoleSelected);
    $("resetPasswordBtn").addEventListener("click", resetPasswordSelected);
    $("removeBtn").addEventListener("click", removeSelected);
  }

  function applyActorVisibility() {
    var isSuper = !state.actor || state.actor.isSuperAdmin;
    // Square office bridge + platform cards are Super Admin only.
    ["importCard", "exportCard", "applicationsCard", "createCompanyBox"].forEach(function (id) {
      var el = $(id);
      if (el) el.classList.toggle("hidden", !isSuper);
    });
    if (state.actor && state.actor.company) {
      $("whoAmI").textContent = (isSuper ? "Super Admin" : "Company Admin")
        + " · " + state.actor.company.name;
    }
    renderMessageBackupScope();
  }

  // Message Backup (1.0.80): Super Admin chooses all companies or
  // one company; a Company Admin only ever gets their own company
  // (the server enforces it — the select is hidden for them).
  function renderMessageBackupScope() {
    var isSuper = !state.actor || state.actor.isSuperAdmin;
    var wrap = $("messageBackupCompanyWrap");
    if (wrap) wrap.classList.toggle("hidden", !isSuper);
    var note = $("messageBackupScopeNote");
    if (note) {
      note.textContent = isSuper
        ? "Download a backup of online Messages (direct chats and groups) for all companies, or for one company."
        : "Download a backup of your company's online Messages (direct chats and groups). Other companies' messages are never included.";
    }
    var select = $("messageBackupCompany");
    if (select && isSuper) {
      var current = select.value;
      select.innerHTML = '<option value="">All companies</option>'
        + (state.companies || []).map(function (c) {
          return '<option value="' + esc(c.id) + '">' + esc(c.name) + "</option>";
        }).join("");
      select.value = current;
    }
  }

  async function downloadMessageBackup() {
    var range = $("messageBackupRange").value;
    var from = $("messageBackupFrom").value;
    var to = $("messageBackupTo").value;
    if (range === "custom" && (!from || !to)) {
      panelMessage("Choose a From date and a To date for the custom range.", "err");
      return;
    }
    if (range === "custom" && from > to) {
      panelMessage("The From date must be on or before the To date.", "err");
      return;
    }
    var btn = $("messageBackupBtn");
    btn.disabled = true;
    btn.textContent = "Preparing backup…";
    try {
      await guard(async function () {
        var isSuper = !state.actor || state.actor.isSuperAdmin;
        var res = await api("/api/admin/message-backup", {
          method: "POST",
          body: {
            format: $("messageBackupFormat").value,
            range: range, from: from, to: to,
            companyId: isSuper ? $("messageBackupCompany").value : "",
          },
        });
        if (!res.ok) {
          var data = await res.json().catch(function () { return {}; });
          throw new Error(data.message || "The message backup could not be downloaded.");
        }
        var disposition = res.headers.get("Content-Disposition") || "";
        var match = disposition.match(/filename="([^"]+)"/);
        var filename = match ? match[1] : "ZBOM-Message-Backup.xlsx";
        var blob = await res.blob();
        var url = URL.createObjectURL(blob);
        var a = document.createElement("a");
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);
        var truncated = res.headers.get("X-ZBOM-Backup-Truncated") === "1";
        var text = "Message backup downloaded: " + filename + "."
          + (truncated
            ? " It reached the 10,000-message limit and holds the newest messages — choose a shorter date range for older messages."
            : "");
        $("messageBackupResult").textContent = text;
        panelMessage(text, "ok");
      });
    } finally {
      btn.disabled = false;
      btn.textContent = "Download Message Backup";
    }
  }

  async function refreshAll() {
    var stateData = await apiJson("/api/admin/state");
    state.actor = stateData.actor || null;
    applyActorVisibility();
    state.sync = stateData.sync;
    state.pendingOps = stateData.pendingOps || [];
    state.departments = stateData.departments || [];
    state.moduleAccessModules = stateData.moduleAccessModules || [];
    state.grantModules = stateData.grantModules || [];
    fillDepartments();
    await refreshUsers();
    renderPendingOps();
    await refreshExportLog();
    await refreshRecovery();
    await refreshPasswordResets().catch(function () {});
    await refreshSessions().catch(function () {});
    await refreshAccessRequests().catch(function () {});
    await refreshAccessAndGrants();
    await refreshActivity();
    await refreshMasters();
    await refreshCompanies();
    if (!state.actor || state.actor.isSuperAdmin) await refreshApplications();
    await refreshSupportAccess();
    await refreshAuditLog();
    await refreshUserSummary();
  }

  // ---- User Summary (Batch B2) ----
  async function refreshUserSummary() {
    var body = $("userSummaryBody");
    if (!body) return;
    try {
      var data = await apiJson("/api/admin/user-summary");
      var card = function (label, value, sub) {
        return '<div style="flex:1;min-width:140px;border:1px solid var(--line);border-radius:10px;padding:12px">'
          + '<div class="muted">' + esc(label) + '</div>'
          + '<div style="font-size:26px;font-weight:700">' + esc(value) + '</div>'
          + '<div class="muted">' + esc(sub || "") + '</div></div>';
      };
      var reg = data.registered || {};
      var free = data.freeUsers || {};
      var comp = data.companyUsers || {};
      var guest = data.guestUsage;
      var html = '<div style="display:flex;gap:12px;flex-wrap:wrap;margin-bottom:12px">'
        + card("Today", reg.today || 0, "registered users active")
        + card("This Week (last 7 days)", reg.week || 0, "registered users active")
        + card("This Month (last 30 days)", reg.month || 0, "registered users active")
        + card("Total Registered", reg.total || 0,
            (free.total || 0) + " FREE · " + (comp.total || 0) + " company")
        + "</div>";
      html += '<p class="muted">FREE users active — today: ' + (free.today || 0)
        + " · this week: " + (free.week || 0)
        + " · this month: " + (free.month || 0)
        + " · total FREE: " + (free.total || 0)
        + "<br>Company users active — today: " + (comp.today || 0)
        + " · this week: " + (comp.week || 0)
        + " · this month: " + (comp.month || 0)
        + " · total company: " + (comp.total || 0) + "</p>";
      if (guest) {
        html += '<p class="muted">Guest calculator use (anonymous) — today: ' + (guest.today || 0)
          + " · this week: " + (guest.week || 0)
          + " · this month: " + (guest.month || 0)
          + " · total: " + (guest.total || 0) + "</p>";
      } else if (data.guestUsageNote) {
        html += '<p class="muted">' + esc(data.guestUsageNote) + "</p>";
      }
      var users = data.users || [];
      html += '<div style="overflow-x:auto"><table><thead><tr>'
        + "<th>Name</th><th>Email / ID</th><th>Company</th><th>Role</th><th>Last Active</th><th>Active</th>"
        + "</tr></thead><tbody>"
        + (users.length ? users.map(function (u) {
            var active = u.activeToday ? "Today"
              : u.activeThisWeek ? "This week"
              : u.activeThisMonth ? "This month" : "Earlier";
            return "<tr><td>" + esc(u.fullName) + "</td><td>" + esc(u.email || u.employeeId)
              + "</td><td>" + esc(u.company) + "</td><td>" + esc(roleLabel(u.role))
              + "</td><td>" + esc(u.lastActiveAt ? fmtDate(u.lastActiveAt) : "Never")
              + "</td><td>" + esc(active) + "</td></tr>";
          }).join("")
          : '<tr><td colspan="6" class="muted">No registered users yet.</td></tr>')
        + "</tbody></table></div>";
      if (data.note) html += '<p class="muted">' + esc(data.note) + "</p>";
      body.innerHTML = html;
    } catch (error) {
      body.innerHTML = '<p class="muted">' + esc(error.message || "User Summary could not be loaded.") + "</p>";
    }
  }

  // ---- Companies / applications / support / audit (Batch B1) ----
  async function refreshCompanies() {
    var body = $("companiesBody");
    try {
      var data = await apiJson("/api/admin/companies");
      state.companies = data.companies || [];
      var isSuper = !state.actor || state.actor.isSuperAdmin;
      body.innerHTML = state.companies.length ? state.companies.map(function (c) {
        var actions = "";
        if (isSuper && c.slug !== "square-fashions") {
          actions = '<button class="small secondary" data-company-plan="' + esc(c.id) + '">Set plan</button> '
            + (c.status === "closed"
              ? '<button class="small" data-company-open="' + esc(c.id) + '">Reopen</button>'
              : '<button class="small danger" data-company-close="' + esc(c.id) + '">Close</button>')
            + ' <button class="small secondary" data-support-request="' + esc(c.id) + '">Request support access</button>';
        }
        return "<tr><td><strong>" + esc(c.name) + "</strong></td><td>" + esc(c.slug)
          + "</td><td>" + esc(c.country || "—") + "</td><td>"
          + (c.status === "closed" ? '<span class="pill red">Closed</span>' : '<span class="pill green">Active</span>')
          + "</td><td>" + esc(c.plan) + "</td><td>" + Number(c.userCount || 0)
          + "</td><td>" + actions + "</td></tr>";
      }).join("") : '<tr><td colspan="7" class="muted">No companies yet.</td></tr>';
      body.querySelectorAll("[data-company-close]").forEach(function (btn) {
        btn.addEventListener("click", function () { updateCompany(btn.dataset.companyClose, { status: "closed" }); });
      });
      body.querySelectorAll("[data-company-open]").forEach(function (btn) {
        btn.addEventListener("click", function () { updateCompany(btn.dataset.companyOpen, { status: "active" }); });
      });
      body.querySelectorAll("[data-company-plan]").forEach(function (btn) {
        btn.addEventListener("click", function () {
          var plan = window.prompt("Plan (free, standard, premium, enterprise):", "free");
          if (plan) updateCompany(btn.dataset.companyPlan, { plan: plan.trim().toLowerCase() });
        });
      });
      body.querySelectorAll("[data-support-request]").forEach(function (btn) {
        btn.addEventListener("click", function () { requestSupportAccess(btn.dataset.supportRequest); });
      });
      renderMessageBackupScope();
    } catch (error) {
      body.innerHTML = '<tr><td colspan="7" class="muted">' + esc(error.message) + "</td></tr>";
    }
  }

  async function updateCompany(companyId, patch) {
    await guard(async function () {
      await apiJson("/api/admin/companies/update", {
        method: "POST", body: Object.assign({ companyId: companyId }, patch),
      });
      panelMessage("Company updated.", "ok");
      await refreshAll();
    });
  }

  async function createCompany() {
    await guard(async function () {
      var data = await apiJson("/api/admin/companies/create", {
        method: "POST",
        body: {
          name: $("newCompanyName").value.trim(),
          country: $("newCompanyCountry").value.trim(),
          plan: $("newCompanyPlan").value,
          adminName: $("newCompanyAdminName").value.trim(),
          adminEmail: $("newCompanyAdminEmail").value.trim(),
          adminPhone: $("newCompanyAdminPhone").value.trim(),
        },
      });
      panelMessage(data.message || "Company created.", "ok");
      if (data.tempPassword) {
        $("companyTempValue").textContent = data.tempPassword;
        $("companyTempBox").classList.remove("hidden");
      }
      await refreshCompanies();
    });
  }

  async function refreshApplications() {
    var box = $("applicationsList");
    try {
      var data = await apiJson("/api/admin/company-applications");
      var pending = (data.applications || []).filter(function (a) { return a.status === "pending"; });
      if (!pending.length) {
        box.innerHTML = '<p class="muted">No pending company applications.</p>';
        return;
      }
      box.innerHTML = pending.map(function (a) {
        return '<div class="row" style="align-items:center;border-bottom:1px solid var(--line);padding:8px 0">'
          + "<div><strong>" + esc(a.companyName) + "</strong> (" + esc(a.country) + ")<br>"
          + '<span class="muted">' + esc(a.applicantName) + " · " + esc(a.email) + " · " + esc(a.phone)
          + (a.department ? " · " + esc(a.department) : "")
          + (a.message ? "<br>" + esc(a.message) : "") + "</span></div>"
          + '<div style="flex:0"><button class="small" data-app-approve="' + esc(a.id) + '">Approve</button> '
          + '<button class="small secondary" data-app-reject="' + esc(a.id) + '">Reject</button></div></div>';
      }).join("");
      box.querySelectorAll("[data-app-approve]").forEach(function (btn) {
        btn.addEventListener("click", function () { decideApplication(btn.dataset.appApprove, true); });
      });
      box.querySelectorAll("[data-app-reject]").forEach(function (btn) {
        btn.addEventListener("click", function () { decideApplication(btn.dataset.appReject, false); });
      });
    } catch (error) {
      box.innerHTML = '<p class="muted">' + esc(error.message) + "</p>";
    }
  }

  async function decideApplication(applicationId, approved) {
    await guard(async function () {
      var data = await apiJson(
        "/api/admin/company-applications/" + (approved ? "approve" : "reject"),
        { method: "POST", body: { applicationId: applicationId } });
      panelMessage(data.message || "Done.", "ok");
      if (data.tempPassword) {
        $("companyTempValue").textContent = data.tempPassword;
        $("companyTempBox").classList.remove("hidden");
        $("companiesCard").scrollIntoView({ behavior: "smooth" });
      }
      await refreshAll();
    });
  }

  async function requestSupportAccess(companyId) {
    var reason = window.prompt("Reason for support access (the Company Admin will see this):", "");
    if (!reason) return;
    var hours = window.prompt("Hours of access after approval (1-168):", "24");
    await guard(async function () {
      var data = await apiJson("/api/admin/support-access/request", {
        method: "POST",
        body: { companyId: companyId, reason: reason, durationHours: Number(hours) || 24 },
      });
      panelMessage(data.message || "Support access requested.", "ok");
      await refreshSupportAccess();
    });
  }

  async function refreshSupportAccess() {
    var box = $("supportList");
    try {
      var data = await apiJson("/api/admin/support-access");
      var grants = data.grants || [];
      if (!grants.length) {
        box.innerHTML = '<p class="muted">No support access requests.</p>';
        return;
      }
      var isSuper = !state.actor || state.actor.isSuperAdmin;
      box.innerHTML = grants.slice(0, 50).map(function (g) {
        var company = state.companies.find(function (c) { return c.id === g.companyId; });
        var actions = "";
        if (!isSuper && g.status === "pending") {
          actions = '<button class="small" data-support-approve="' + esc(g.id) + '">Approve</button> '
            + '<button class="small secondary" data-support-reject="' + esc(g.id) + '">Reject</button>';
        }
        if (g.active) {
          actions += ' <button class="small danger" data-support-revoke="' + esc(g.id) + '">Revoke</button>';
        }
        return '<div class="row" style="align-items:center;border-bottom:1px solid var(--line);padding:8px 0">'
          + "<div><strong>" + esc(company ? company.name : "Company") + "</strong> "
          + '<span class="pill ' + (g.active ? "green" : g.status === "pending" ? "amber" : "grey") + '">'
          + esc(g.active ? "active" : g.status) + "</span><br>"
          + '<span class="muted">' + esc(g.reason || "")
          + (g.expiresAt ? " · expires " + esc(fmtDate(g.expiresAt)) : "")
          + "</span></div>"
          + '<div style="flex:0">' + actions + "</div></div>";
      }).join("");
      box.querySelectorAll("[data-support-approve]").forEach(function (btn) {
        btn.addEventListener("click", function () { respondSupportAccess(btn.dataset.supportApprove, true); });
      });
      box.querySelectorAll("[data-support-reject]").forEach(function (btn) {
        btn.addEventListener("click", function () { respondSupportAccess(btn.dataset.supportReject, false); });
      });
      box.querySelectorAll("[data-support-revoke]").forEach(function (btn) {
        btn.addEventListener("click", function () { revokeSupportAccess(btn.dataset.supportRevoke); });
      });
    } catch (error) {
      box.innerHTML = '<p class="muted">' + esc(error.message) + "</p>";
    }
  }

  async function respondSupportAccess(grantId, approved) {
    await guard(async function () {
      var data = await apiJson("/api/admin/support-access/respond", {
        method: "POST", body: { grantId: grantId, approved: approved },
      });
      panelMessage(data.message || "Done.", "ok");
      await refreshSupportAccess();
      await refreshAuditLog();
    });
  }

  async function revokeSupportAccess(grantId) {
    await guard(async function () {
      var data = await apiJson("/api/admin/support-access/revoke", {
        method: "POST", body: { grantId: grantId },
      });
      panelMessage(data.message || "Support access revoked.", "ok");
      await refreshSupportAccess();
      await refreshAuditLog();
    });
  }

  async function refreshAuditLog() {
    var box = $("auditList");
    try {
      var data = await apiJson("/api/admin/audit-log");
      var entries = data.entries || [];
      box.innerHTML = entries.length ? entries.slice(0, 50).map(function (e) {
        return '<div style="border-bottom:1px solid var(--line);padding:6px 0">'
          + "<strong>" + esc(e.action) + "</strong> "
          + '<span class="muted">' + esc(e.actor || "") + " · " + esc(fmtDate(e.createdAt)) + "</span></div>";
      }).join("") : '<p class="muted">No audit entries yet.</p>';
    } catch (error) {
      box.innerHTML = '<p class="muted">' + esc(error.message) + "</p>";
    }
  }

  async function submitApplication() {
    var result = $("applyResult");
    result.classList.add("hidden");
    try {
      var res = await fetch("/api/admin/company-applications/apply", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({
          applicantName: $("applyName").value.trim(),
          email: $("applyEmail").value.trim(),
          phone: $("applyPhone").value.trim(),
          companyName: $("applyCompany").value.trim(),
          country: $("applyCountry").value.trim(),
          department: $("applyDepartment").value,
          message: $("applyMessage").value.trim(),
        }),
      });
      var data = await res.json().catch(function () { return {}; });
      result.textContent = data.message || "Please complete the application.";
      result.className = "banner " + (data.ok ? "ok" : "err");
    } catch (error) {
      result.textContent = "Could not reach the server. Check your connection and try again.";
      result.className = "banner err";
    }
  }

  async function refreshMasters() {
    var body = $("mastersBody");
    try {
      var data = await apiJson("/api/admin/masters");
      var isSuper = !state.actor || state.actor.isSuperAdmin;
      var rows = (data.masters || []).map(function (m) {
        return "<tr><td>" + esc(m.label) + "</td><td>"
          + (m.uploaded ? '<span class="pill green">Uploaded</span>'
            : '<span class="pill grey">' + (isSuper ? "Bundled data" : "Not uploaded") + "</span>")
          + "</td><td>" + Number(m.rowCount || 0).toLocaleString() + "</td><td>" + esc(m.sourceFilename || "—")
          + "</td><td>" + fmtDate(m.updatedAt) + "</td>"
          + (isSuper && ["manpower", "machineProfile", "sapAssistant", "diaWiseSummary"].indexOf(m.key) >= 0
            ? '<td><button class="secondary master-export" data-master="' + esc(m.key) + '"'
              + (m.uploaded ? "" : " disabled") + '>Export sealed update</button> '
              + '<button class="secondary master-import" data-master="' + esc(m.key) + '">Import office file</button></td></tr>'
            : '<td class="muted">' + (isSuper
              ? "Website master — upload from the website Administration / module page."
              : "Upload from the website Administration / module page. The sealed office bridge is Square Fashions only.")
              + "</td></tr>");
      });
      if (data.fabricMasterNote) {
        rows.push('<tr><td colspan="6" class="muted">' + esc(data.fabricMasterNote) + "</td></tr>");
      }
      body.innerHTML = rows.join("");
      body.querySelectorAll(".master-export").forEach(function (btn) {
        btn.addEventListener("click", function () { exportSealedMaster(btn.dataset.master); });
      });
      body.querySelectorAll(".master-import").forEach(function (btn) {
        btn.addEventListener("click", function () {
          state.masterImportKey = btn.dataset.master;
          $("masterImportFile").value = "";
          $("masterImportFile").click();
        });
      });
      $("mastersNote").textContent = "";
    } catch (error) {
      body.innerHTML = '<tr><td colspan="6" class="muted">Master storage is not set up yet.</td></tr>';
      $("mastersNote").textContent = "One-time setup: run supabase/zbom-masters-schema.sql in the Supabase SQL editor, then refresh this panel.";
    }
  }

  async function exportSealedMaster(key) {
    await guard(async function () {
      var res = await api("/api/admin/masters/" + key + "/export-sealed", { method: "POST", body: {} });
      if (!res.ok) {
        var data = await res.json().catch(function () { return {}; });
        throw new Error(data.message || "Export failed.");
      }
      var disposition = res.headers.get("Content-Disposition") || "";
      var match = disposition.match(/filename="([^"]+)"/);
      var filename = match ? match[1] : "ZBOM-Master-Update-" + key + ".json";
      var blob = await res.blob();
      var url = URL.createObjectURL(blob);
      var a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      panelMessage("Sealed master update downloaded: " + filename + ". Send it to any office user by WhatsApp or Outlook — the office desktop applies it automatically.", "ok");
    });
  }

  async function reviewMasterImport(file) {
    var key = state.masterImportKey;
    if (!key || !file) return;
    await guard(async function () {
      var text = await file.text();
      var parsed;
      try { parsed = JSON.parse(text); }
      catch (e) { throw new Error("That file is not valid JSON. Choose the ZBOM-Master-State-….json file exported from the desktop."); }
      var data = await apiJson("/api/admin/masters/" + key + "/import-diff", { method: "POST", body: { state: parsed } });
      state.masterImportState = parsed;
      var d = data.diff;
      var box = $("masterImportBox");
      box.classList.remove("hidden");
      box.innerHTML =
        "<p style='margin:0'><strong>Import office " + esc(d.label) + "</strong></p>"
        + "<p class='muted'>Office file: " + Number(d.incoming.rowCount).toLocaleString() + " row(s), exported "
        + esc(fmtDate(d.incoming.exportedAt)) + (d.incoming.exportedBy ? " by " + esc(d.incoming.exportedBy) : "")
        + (d.incoming.sourceFilename ? " from " + esc(d.incoming.sourceFilename) : "") + ".<br>"
        + "Current website: " + (d.current.uploaded
          ? Number(d.current.rowCount).toLocaleString() + " row(s), updated " + esc(fmtDate(d.current.updatedAt))
            + (d.current.updatedBy ? " by " + esc(d.current.updatedBy) : "")
            + (d.current.sourceFilename ? " from " + esc(d.current.sourceFilename) : "") + "."
          : "bundled data (nothing uploaded yet).")
        + "</p>"
        + (d.warning ? "<p style='color:#b3261e'><strong>Warning:</strong> " + esc(d.warning) + "</p>" : "")
        + '<div class="row" style="margin-top:10px">'
        + '<div><p class="muted" style="margin:0">Nothing is saved until you confirm. After confirming, the website shows the office data.</p></div>'
        + '<div style="flex:0"><button id="masterImportConfirmBtn">Confirm Import</button></div>'
        + '<div style="flex:0"><button id="masterImportCancelBtn" class="secondary">Cancel</button></div>'
        + "</div>";
      $("masterImportConfirmBtn").addEventListener("click", confirmMasterImport);
      $("masterImportCancelBtn").addEventListener("click", function () {
        state.masterImportState = null;
        box.classList.add("hidden");
        box.innerHTML = "";
      });
      box.scrollIntoView({ behavior: "smooth", block: "center" });
    });
  }

  async function confirmMasterImport() {
    if (!state.masterImportState || !state.masterImportKey) return;
    await guard(async function () {
      var data = await apiJson("/api/admin/masters/" + state.masterImportKey + "/import-confirm", {
        method: "POST",
        body: { state: state.masterImportState, confirm: true },
      });
      state.masterImportState = null;
      $("masterImportBox").classList.add("hidden");
      $("masterImportBox").innerHTML = "";
      panelMessage(data.message || "Office master imported.", "ok");
      await refreshMasters();
    });
  }

  function fillDepartments() {
    var filter = $("userDepartment");
    var add = $("addDepartment");
    var currentFilter = filter.value;
    filter.innerHTML = '<option value="">All departments</option>'
      + state.departments.map(function (d) { return '<option value="' + esc(d) + '">' + esc(d) + "</option>"; }).join("");
    filter.value = currentFilter;
    var currentAdd = add.value;
    add.innerHTML = state.departments.map(function (d) { return '<option value="' + esc(d) + '">' + esc(d) + "</option>"; }).join("");
    if (currentAdd) add.value = currentAdd;
  }

  async function refreshUsers() {
    var params = new URLSearchParams();
    if ($("userSearch").value.trim()) params.set("q", $("userSearch").value.trim());
    if ($("userDepartment").value) params.set("department", $("userDepartment").value);
    if ($("userValidity").value) params.set("validity", $("userValidity").value);
    var data = await apiJson("/api/admin/users?" + params.toString());
    state.users = data.users || [];
    state.blockingRecords = data.blockingRecords || [];
    renderBlockingRecords();
    if (data.sync) state.sync = data.sync;
    renderUsers();
    renderSync();
  }

  async function refreshExportLog() {
    var data = await apiJson("/api/admin/export-log");
    var body = $("exportLogBody");
    if (!data.files.length) {
      body.innerHTML = '<tr><td colspan="4" class="muted">No update file exported yet.</td></tr>';
      return;
    }
    body.innerHTML = data.files.map(function (file) {
      var changes = Object.entries(file.opsSummary || {})
        .map(function (entry) { return entry[0] + " ×" + entry[1]; }).join(", ");
      return "<tr><td>" + esc(file.fileId) + "</td><td>" + esc(fmtDate(file.createdAt))
        + "</td><td>" + esc(changes) + "</td><td>"
        + (file.status === "applied"
          ? '<span class="pill green">Applied</span>'
          : '<span class="pill amber">Exported</span>')
        + "</td></tr>";
    }).join("");
  }

  async function refreshActivity() {
    var data = await apiJson("/api/admin/activity");
    var box = $("activityList");
    if (!data.activity.length) {
      box.innerHTML = '<p class="muted">No activity yet.</p>';
      return;
    }
    // 1.0.63: web usage (sign-in, module opens, uploads/downloads)
    // is recorded too — show the latest 100 with module/file/detail.
    // The full per-user view with filters + CSV export is in the web
    // app: Administration -> User Activity Summary (desktop parity).
    box.innerHTML = data.activity.slice(0, 100).map(function (entry) {
      var detail = entry.detail || {};
      var extra = detail.detail || detail.moduleLabel || detail.file || "";
      return '<div style="border-bottom:1px solid var(--line);padding:6px 0;font-size:13.5px">'
        + "<strong>" + esc(entry.action) + "</strong>"
        + (entry.targetEmployeeId ? " · " + esc(entry.targetEmployeeId) : "")
        + (extra ? " · " + esc(extra) : "")
        + ' <span class="muted">by ' + esc(entry.actor) + " · " + esc(fmtDate(entry.at)) + "</span></div>";
    }).join("");
  }

  async function guard(fn) {
    try { await fn(); }
    catch (error) {
      if (error.message !== "unauthorized") panelMessage(error.message, "err");
    }
  }

  async function reviewSubAdmin(employeeId, approved) {
    await guard(async function () {
      await apiJson("/api/admin/subadmin-review", {
        method: "POST", body: { employeeId: employeeId, approved: approved },
      });
      panelMessage(approved ? "Sub-Admin request approved." : "Sub-Admin request rejected.", "ok");
      await refreshAll();
    });
  }

  async function renewSelected() {
    var user = selectedUser();
    if (!user) return;
    await guard(async function () {
      var custom = $("renewCustom").value;
      var body = custom
        ? { employeeId: user.employeeId, customDate: custom }
        : { employeeId: user.employeeId, months: Number($("renewMonths").value) };
      var data = await apiJson("/api/admin/users/renew", { method: "POST", body: body });
      panelMessage("Validity renewed until " + fmtDate(data.user.validUntil) + ". Export the update file to apply it in the office.", "ok");
      await refreshAll();
    });
  }

  async function setRoleSelected() {
    var user = selectedUser();
    if (!user) return;
    await guard(async function () {
      await apiJson("/api/admin/users/role", {
        method: "POST", body: { employeeId: user.employeeId, role: $("roleSelect").value },
      });
      panelMessage("Role updated. Export the update file to apply it in the office.", "ok");
      await refreshAll();
    });
  }

  async function removeSelected() {
    var user = selectedUser();
    if (!user) return;
    var reason = $("removeReason").value.trim();
    if (!reason) { panelMessage("Write a reason before removing the account.", "err"); return; }
    if (!window.confirm("Remove account " + user.fullName + " (" + user.employeeId + ")? "
      + "It takes effect in the office when the update file is applied there.")) return;
    await guard(async function () {
      await apiJson("/api/admin/users/remove", {
        method: "POST", body: { employeeId: user.employeeId, reason: reason },
      });
      state.selectedId = "";
      panelMessage("Account marked for removal. Export the update file to apply it in the office.", "ok");
      await refreshAll();
    });
  }

  async function addUser() {
    await guard(async function () {
      var data = await apiJson("/api/admin/users/create", {
        method: "POST",
        body: {
          fullName: $("addFullName").value,
          employeeId: $("addEmployeeId").value,
          username: $("addUsername") ? $("addUsername").value : "",
          mobile: $("addMobile").value,
          telephone: $("addTelephone").value,
          designation: $("addDesignation").value,
          department: $("addDepartment").value,
          company: $("addCompany").value,
          role: $("addRole").value,
        },
      });
      $("tempPasswordNote").textContent = "Temporary password for " + data.user.fullName
        + " (" + data.user.employeeId + ") — shown only once. It works once and expires "
        + fmtDate(data.tempExpiresAt) + ". The user sets their own password at first sign-in.";
      $("tempPasswordValue").textContent = data.tempPassword;
      $("tempPasswordBox").classList.remove("hidden");
      panelMessage("Account created. Export the update file so the office receives it.", "ok");
      await refreshAll();
    });
  }

  async function exportUpdate() {
    await guard(async function () {
      var res = await api("/api/admin/export", { method: "POST", body: {} });
      if (!res.ok) {
        var data = await res.json().catch(function () { return {}; });
        throw new Error(data.message || "Export failed.");
      }
      var disposition = res.headers.get("Content-Disposition") || "";
      var match = disposition.match(/filename="([^"]+)"/);
      var filename = match ? match[1] : "ZBOM-User-Update.json";
      var blob = await res.blob();
      var url = URL.createObjectURL(blob);
      var a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      panelMessage("Update file downloaded: " + filename + ". Send it to any office user by WhatsApp or Outlook.", "ok");
      await refreshAll();
    });
  }

  async function resetPasswordSelected() {
    var user = selectedUser();
    if (!user) return;
    if (!window.confirm("Create a temporary password for " + user.fullName + " (" + user.employeeId + ")? "
      + "Their current password keeps working until they sign in with the temporary one.")) return;
    await guard(async function () {
      var data = await apiJson("/api/admin/users/reset-password", {
        method: "POST", body: { employeeId: user.employeeId },
      });
      $("tempPasswordNote").textContent = "Temporary password for " + user.fullName
        + " (" + user.employeeId + ") — shown only once. Export the update file so the office receives it; "
        + "the 24-hour window starts when the file is applied in the office.";
      $("tempPasswordValue").textContent = data.tempPassword;
      $("tempPasswordBox").classList.remove("hidden");
      $("tempPasswordBox").scrollIntoView({ behavior: "smooth", block: "center" });
      panelMessage("Temporary password created. Export the update file to apply it in the office.", "ok");
      await refreshAll();
    });
  }

  // ---- Reverse import (Batch 3) ----
  function diffList(title, entries, render) {
    if (!entries.length) return "";
    return "<p style='margin:10px 0 4px'><strong>" + esc(title) + " (" + entries.length + ")</strong></p>"
      + '<div class="ops">' + entries.map(render).join("\n") + "</div>";
  }

  async function reviewImport() {
    var input = $("importFile");
    var file = input.files && input.files[0];
    if (!file) { panelMessage("Choose the ZBOM-User-State file first.", "err"); return; }
    await guard(async function () {
      var text = await file.text();
      var parsed;
      try { parsed = JSON.parse(text); }
      catch (e) { throw new Error("That file is not valid JSON. Choose the ZBOM-User-State-….json file exported from the desktop."); }
      var data = await apiJson("/api/admin/import-state/diff", { method: "POST", body: { state: parsed } });
      state.importState = parsed;
      var d = data.diff;
      var box = $("importDiffBox");
      box.classList.remove("hidden");
      box.innerHTML =
        "<p style='margin:0'><strong>State exported " + esc(fmtDate(d.exportedAt))
        + (d.exportedBy ? " by " + esc(d.exportedBy) : "") + "</strong> · "
        + d.counts.accountsInFile + " account(s) in the file.</p>"
        + (data.pendingOpsCount
          ? '<p class="muted">You have ' + data.pendingOpsCount + " pending change(s) not yet exported. "
            + "Accounts they target are kept"
            + (data.pendingWholeSetRules ? ", and your unsaved-to-office module rules are kept — re-save them after importing so they export against the new base" : "")
            + ".</p>"
          : "")
        + diffList("Accounts added from the office", d.added, function (a) {
            return "+ " + a.employeeId + " · " + a.fullName + " · " + a.department + (a.returning ? " (returning)" : "");
          })
        + diffList("Accounts removed in the office (will be marked removed here)", d.removed, function (a) {
            return "- " + a.employeeId + " · " + a.fullName + " · " + a.department;
          })
        + diffList("Panel accounts kept (pending changes target them)", d.keptPending, function (a) {
            return "= " + a.employeeId + " · " + a.fullName;
          })
        + diffList("Accounts changed", d.changed, function (a) {
            return "~ " + a.employeeId + " · " + a.fullName + ": "
              + a.fields.map(function (f) { return f.field + " " + (f.from || "—") + " → " + (f.to || "—"); }).join("; ");
          })
        + (d.moduleAccessChanges.length
          ? "<p style='margin:10px 0 4px'><strong>Module access rules change</strong> ("
            + d.moduleAccessChanges.map(function (c) { return c.label; }).join(", ") + ")</p>"
          : "")
        + (d.moduleGrantsChange ? "<p style='margin:10px 0 4px'><strong>Module grants change</strong></p>" : "")
        + "<p style='margin:10px 0 4px'><strong>Recovery requests pending in the office: "
        + d.counts.recoveryPending + "</strong></p>"
        + '<div class="row" style="margin-top:14px">'
        + '<div><p class="muted" style="margin:0">Nothing is saved until you confirm. After confirming, this becomes the panel base and export is unlocked.</p></div>'
        + '<div style="flex:0"><button id="importConfirmBtn">Confirm Import</button></div>'
        + '<div style="flex:0"><button id="importCancelBtn" class="secondary">Cancel</button></div>'
        + "</div>";
      $("importConfirmBtn").addEventListener("click", confirmImport);
      $("importCancelBtn").addEventListener("click", function () {
        state.importState = null;
        box.classList.add("hidden");
        box.innerHTML = "";
      });
      box.scrollIntoView({ behavior: "smooth", block: "center" });
    });
  }

  async function confirmImport() {
    if (!state.importState) return;
    await guard(async function () {
      var data = await apiJson("/api/admin/import-state/confirm", {
        method: "POST",
        body: {
          state: state.importState,
          confirm: true,
          fingerprint: state.importState.registryFingerprint,
        },
      });
      state.importState = null;
      $("importDiffBox").classList.add("hidden");
      $("importDiffBox").innerHTML = "";
      $("importFile").value = "";
      panelMessage(data.message || "Office state imported.", "ok");
      await refreshAll();
    });
  }

  // ---- Stuck/blocking records + password resets (1.0.92) ----
  function renderBlockingRecords() {
    var box = $("blockingRecords");
    if (!box) return;
    var records = state.blockingRecords || [];
    if (!records.length) { box.innerHTML = ""; return; }
    box.innerHTML = '<p style="margin:14px 0 4px"><strong>Blocking record found</strong> — this ID/username exists but is not in this company\'s user list, so a new account cannot be created with it:</p>'
      + records.map(function (r) {
        return '<div class="row" style="align-items:center;border:1px solid var(--line);border-radius:8px;padding:10px;margin:8px 0">'
          + "<div><strong>" + esc(r.employeeId) + "</strong>"
          + (r.username ? " · @" + esc(r.username) : "")
          + '<br><span class="muted">' + esc(r.categoryLabel) + " · "
          + (r.active ? "Active" : "Inactive") + " · Created " + esc(fmtDate(r.createdAt)) + "</span></div>"
          + (r.canRepair
            ? '<div style="flex:0"><button class="small" data-repair-bring="' + esc(r.employeeId) + '">Bring Into This Company</button> '
              + '<button class="small secondary" data-repair-archive="' + esc(r.employeeId) + '">Archive &amp; Free The ID</button></div>'
            : '<div style="flex:0"><span class="muted">Cannot be changed here.</span></div>')
          + "</div>";
      }).join("");
    box.querySelectorAll("[data-repair-bring]").forEach(function (btn) {
      btn.addEventListener("click", function () { repairRecord(btn.dataset.repairBring, "bring-in"); });
    });
    box.querySelectorAll("[data-repair-archive]").forEach(function (btn) {
      btn.addEventListener("click", function () { repairRecord(btn.dataset.repairArchive, "archive"); });
    });
  }
  async function repairRecord(employeeId, action) {
    var text = action === "bring-in"
      ? "Bring this account into this company? The user keeps their existing password and can sign in at once."
      : "Archive this blocking record? It is NOT deleted — its ID/username is released so a fresh account can be created.";
    if (!window.confirm(text)) return;
    await guard(async function () {
      var data = await apiJson("/api/admin/users/repair", {
        method: "POST", body: { employeeId: employeeId, action: action },
      });
      panelMessage(data.message, "ok");
      await refreshAll();
    });
  }
  async function refreshSessions() {
    var box = $("sessionsList");
    if (!box) return;
    var data = await apiJson("/api/admin/sessions");
    if (data.enforced === false) {
      box.innerHTML = '<p class="muted">Single-device enforcement is not active yet — run supabase/zbom-single-device-sessions.sql in the Supabase SQL editor.</p>';
      return;
    }
    var sessions = data.sessions || [];
    if (!sessions.length) {
      box.innerHTML = '<p class="muted">Nobody is signed in online right now.</p>';
      return;
    }
    box.innerHTML = sessions.map(function (r) {
      var limit = r.deviceLimit == null ? "Main Admin"
        : "Limit: " + r.deviceLimit + (r.deviceLimit === 1 ? " computer" : " computers");
      var limitBtn = r.deviceLimit == null ? ""
        : '<button class="small secondary" data-session-limit="' + esc(r.employeeId)
          + '" data-limit="' + (r.deviceLimit === 2 ? "1" : "2") + '">'
          + (r.deviceLimit === 2 ? "Limit to 1 computer" : "Allow 2 computers") + "</button> ";
      return '<div class="row" style="align-items:center;border-bottom:1px solid var(--line);padding:8px 0">'
        + "<div><strong>" + esc(r.fullName || r.employeeId) + "</strong> (" + esc(r.employeeId) + ")<br>"
        + '<span class="muted">' + esc(r.deviceName || "Unknown device")
        + (r.deviceType ? " · " + esc(r.deviceType) : "")
        + (r.surface ? " · " + esc(r.surface) : "")
        + " · Signed in " + esc(fmtDate(r.signedInAt))
        + " · Last active " + esc(fmtDate(r.lastActiveAt))
        + " · " + esc(limit) + "</span></div>"
        + '<div style="flex:0">' + limitBtn
        + '<button class="small" data-session-revoke="' + esc(r.sessionId) + '">Force Logout</button></div></div>';
    }).join("");
    box.querySelectorAll("[data-session-revoke]").forEach(function (btn) {
      btn.addEventListener("click", function () { revokeSession(btn.dataset.sessionRevoke); });
    });
    box.querySelectorAll("[data-session-limit]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        setDeviceLimit(btn.dataset.sessionLimit, Number(btn.dataset.limit));
      });
    });
  }
  async function revokeSession(sessionId) {
    if (!window.confirm("Force-logout this device? The user will be signed out at the next check.")) return;
    await guard(async function () {
      var data = await apiJson("/api/admin/sessions/revoke", {
        method: "POST", body: { sessionId: sessionId },
      });
      panelMessage(data.message, "ok");
      await refreshSessions();
    });
  }
  async function setDeviceLimit(employeeId, deviceLimit) {
    await guard(async function () {
      var data = await apiJson("/api/admin/users/device-limit", {
        method: "POST", body: { employeeId: employeeId, deviceLimit: deviceLimit },
      });
      panelMessage(data.message, "ok");
      await refreshSessions();
    });
  }
  async function refreshPasswordResets() {
    var box = $("passwordResetList");
    if (!box) return;
    var data = await apiJson("/api/admin/password-resets");
    if (data.schemaReady === false) {
      box.innerHTML = '<p class="muted">' + esc(data.message) + "</p>";
      return;
    }
    var pending = (data.requests || []).filter(function (r) { return r.status === "pending"; });
    if (!pending.length) {
      box.innerHTML = '<p class="muted">No pending password reset requests.</p>';
      return;
    }
    box.innerHTML = pending.map(function (r) {
      return '<div class="row" style="align-items:center;border-bottom:1px solid var(--line);padding:8px 0">'
        + "<div><strong>" + esc(r.fullName || r.employeeId) + "</strong> (" + esc(r.employeeId)
        + (r.username ? " · @" + esc(r.username) : "") + ")<br>"
        + '<span class="muted">Requested ' + esc(fmtDate(r.requestedAt))
        + (r.note ? " · " + esc(r.note) : "") + "</span></div>"
        + '<div style="flex:0"><button class="small" data-pwr-reset="' + esc(r.id) + '">Reset Password</button> '
        + '<button class="small secondary" data-pwr-reject="' + esc(r.id) + '">Reject</button></div></div>';
    }).join("");
    box.querySelectorAll("[data-pwr-reset]").forEach(function (btn) {
      btn.addEventListener("click", function () { respondPasswordReset(btn.dataset.pwrReset, "reset"); });
    });
    box.querySelectorAll("[data-pwr-reject]").forEach(function (btn) {
      btn.addEventListener("click", function () { respondPasswordReset(btn.dataset.pwrReject, "reject"); });
    });
  }
  async function respondPasswordReset(requestId, action) {
    await guard(async function () {
      var data = await apiJson("/api/admin/password-resets/respond", {
        method: "POST", body: { requestId: requestId, action: action },
      });
      if (data.tempPassword) {
        $("tempPasswordNote").textContent = "Temporary password for " + data.employeeId
          + " — shown only once. It works once and expires " + fmtDate(data.tempExpiresAt)
          + ". The user must set a new password at sign-in.";
        $("tempPasswordValue").textContent = data.tempPassword;
        $("tempPasswordBox").classList.remove("hidden");
        $("tempPasswordBox").scrollIntoView({ behavior: "smooth", block: "center" });
      }
      panelMessage(data.message, "ok");
      await refreshAll();
    });
  }

  // ---- Recovery requests (Batch 3) ----
  async function refreshRecovery() {
    var data = await apiJson("/api/admin/recovery-requests");
    var pending = (data.requests || []).filter(function (r) { return r.status === "pending"; });
    var box = $("recoveryList");
    if (!pending.length) {
      box.innerHTML = '<p class="muted">No pending recovery requests. Requests made in the office appear here after a state import.</p>';
      return;
    }
    box.innerHTML = pending.map(function (r) {
      return '<div class="row" style="align-items:center;border-bottom:1px solid var(--line);padding:8px 0">'
        + "<div><strong>" + esc(r.employeeId) + "</strong><br>"
        + '<span class="muted">Requested ' + esc(fmtDate(r.requestedAt))
        + (r.note ? " · " + esc(r.note) : "") + "</span></div>"
        + '<div style="flex:0"><label>Renew</label><select data-recovery-months="' + esc(r.id) + '">'
        + '<option value="1">1 month</option><option value="3" selected>3 months</option>'
        + '<option value="6">6 months</option><option value="12">12 months</option></select></div>'
        + '<div style="flex:0"><button class="small" data-recovery-approve="' + esc(r.id) + '">Approve</button> '
        + '<button class="small secondary" data-recovery-reject="' + esc(r.id) + '">Reject</button></div></div>';
    }).join("");
    box.querySelectorAll("[data-recovery-approve]").forEach(function (btn) {
      btn.addEventListener("click", function () { respondRecovery(btn.dataset.recoveryApprove, true); });
    });
    box.querySelectorAll("[data-recovery-reject]").forEach(function (btn) {
      btn.addEventListener("click", function () { respondRecovery(btn.dataset.recoveryReject, false); });
    });
  }

  async function respondRecovery(requestId, approved) {
    await guard(async function () {
      var monthsSelect = document.querySelector('[data-recovery-months="' + requestId + '"]');
      await apiJson("/api/admin/recovery-requests/respond", {
        method: "POST",
        body: { requestId: requestId, approved: approved, months: monthsSelect ? Number(monthsSelect.value) : 3 },
      });
      panelMessage(approved
        ? "Recovery approved and validity renewed. Export the update file to apply it in the office."
        : "Recovery request rejected. Export the update file to apply it in the office.", "ok");
      await refreshAll();
    });
  }


  // ---- Access Requests (1.0.88) ----
  async function refreshAccessRequests() {
    var box = $("accessRequestsList");
    if (!box) return;
    var data;
    try {
      data = await apiJson("/api/access-requests/list", { method: "POST", body: {} });
    } catch (error) {
      box.innerHTML = '<p class="muted">' + esc(error.message || "Access requests are not available.") + "</p>";
      return;
    }
    var requests = data.requests || [];
    if (!requests.length) {
      box.innerHTML = '<p class="muted">No access requests yet.</p>';
      return;
    }
    box.innerHTML = requests.map(function (r) {
      var head = "<strong>" + esc(r.userName || r.userId) + "</strong> (" + esc(r.userId) + ")"
        + (r.department ? " · " + esc(r.department) : "")
        + (r.companyName ? " · " + esc(r.companyName) : "")
        + "<br>Module: <strong>" + esc(r.moduleLabel || r.moduleId) + "</strong>"
        + '<br><span class="muted">Requested ' + esc(fmtDate(r.createdAt))
        + (r.note ? " · Note: " + esc(r.note) : "") + "</span>";
      if (r.status !== "pending") {
        return '<div class="row" style="align-items:center;border-bottom:1px solid var(--line);padding:8px 0"><div>'
          + head + '<br><span class="pill ' + (r.status === "approved" ? "green" : "grey") + '">'
          + esc(r.status) + "</span>"
          + (r.rejectReason ? ' <span class="muted">' + esc(r.rejectReason) + "</span>" : "")
          + "</div></div>";
      }
      return '<div class="row" style="align-items:center;border-bottom:1px solid var(--line);padding:8px 0"><div>'
        + head + "</div>"
        + '<div style="flex:1;min-width:160px"><label>Reject reason (optional)</label>'
        + '<input data-access-reason="' + esc(r.id) + '" placeholder="Reason if rejecting"></div>'
        + '<div style="flex:0"><button class="small" data-access-approve="' + esc(r.id) + '">Approve</button> '
        + '<button class="small secondary" data-access-reject="' + esc(r.id) + '">Reject</button></div></div>';
    }).join("");
    box.querySelectorAll("[data-access-approve]").forEach(function (btn) {
      btn.addEventListener("click", function () { decideAccessRequest(btn.dataset.accessApprove, "approved"); });
    });
    box.querySelectorAll("[data-access-reject]").forEach(function (btn) {
      btn.addEventListener("click", function () { decideAccessRequest(btn.dataset.accessReject, "rejected"); });
    });
  }

  async function decideAccessRequest(id, decision) {
    await guard(async function () {
      var reasonInput = document.querySelector('[data-access-reason="' + id + '"]');
      var data = await apiJson("/api/access-requests/decide", {
        method: "POST",
        body: { id: id, decision: decision, reason: reasonInput ? reasonInput.value : "" },
      });
      panelMessage(data.message || "Done.", "ok");
      await refreshAccessRequests();
    });
  }

  // ---- Module access + grants (Batch 3) ----
  function moduleLabel(id) {
    return id.replace(/([A-Z])/g, " $1").replace(/^./, function (c) { return c.toUpperCase(); });
  }

  function renderAccessModules(checked) {
    $("accessModules").innerHTML = state.moduleAccessModules.map(function (id) {
      return '<label style="display:inline-block;font-weight:400;margin:4px 14px 4px 0">'
        + '<input type="checkbox" data-access-module="' + esc(id) + '"'
        + (checked.indexOf(id) >= 0 ? " checked" : "")
        + ' style="width:auto;margin-right:6px">' + esc(moduleLabel(id)) + "</label>";
    }).join("");
  }

  function accessScope() {
    var type = $("accessScopeType").value;
    var key = $("accessScopeKey").value.trim().toLowerCase();
    return { type: type, key: key };
  }

  function currentAccessDenies() {
    var scope = accessScope();
    if (!state.access || !scope.key) return [];
    var map = scope.type === "user" ? state.access.userDenies : state.access.departmentDenies;
    return (map && map[scope.key]) || [];
  }

  function renderAccessCurrent() {
    if (!state.access) { $("accessCurrent").textContent = ""; return; }
    var lines = [];
    Object.entries(state.access.userDenies || {}).forEach(function (e) {
      lines.push("User " + e[0] + ": blocked " + e[1].join(", "));
    });
    Object.entries(state.access.departmentDenies || {}).forEach(function (e) {
      lines.push("Department " + e[0] + ": blocked " + e[1].join(", "));
    });
    $("accessCurrent").innerHTML = lines.length
      ? "<strong>Current rules</strong><br>" + lines.map(esc).join("<br>")
      : "No module access restrictions right now.";
  }

  function renderGrants() {
    $("grantsList").innerHTML = state.grantModules.map(function (id) {
      var ids = (state.grants && state.grants.grants && state.grants.grants[id]) || [];
      return '<div class="row" style="align-items:center">'
        + '<div style="flex:0;min-width:230px"><label>' + esc(moduleLabel(id)) + "</label></div>"
        + '<div><input data-grant-module="' + esc(id) + '" value="' + esc(ids.join(", ")) + '" placeholder="Employee IDs, comma-separated"></div>'
        + "</div>";
    }).join("");
  }

  async function refreshAccessAndGrants() {
    state.access = await apiJson("/api/admin/module-access");
    state.grants = await apiJson("/api/admin/module-grants");
    renderAccessModules(currentAccessDenies());
    renderAccessCurrent();
    renderGrants();
  }

  async function saveModuleAccess() {
    var scope = accessScope();
    if (!scope.key) { panelMessage("Write the Employee ID or department first.", "err"); return; }
    var checked = Array.prototype.map.call(
      document.querySelectorAll("[data-access-module]:checked"),
      function (box) { return box.dataset.accessModule; },
    );
    await guard(async function () {
      var userDenies = Object.assign({}, state.access.userDenies);
      var departmentDenies = Object.assign({}, state.access.departmentDenies);
      var target = scope.type === "user" ? userDenies : departmentDenies;
      if (checked.length) target[scope.key] = checked;
      else delete target[scope.key];
      await apiJson("/api/admin/module-access", {
        method: "POST", body: { userDenies: userDenies, departmentDenies: departmentDenies },
      });
      panelMessage("Module access saved. Export the update file to apply it in the office.", "ok");
      await refreshAll();
    });
  }

  async function saveGrants() {
    var grants = {};
    document.querySelectorAll("[data-grant-module]").forEach(function (input) {
      var ids = input.value.split(",").map(function (v) { return v.trim().toLowerCase(); }).filter(Boolean);
      if (ids.length) grants[input.dataset.grantModule] = ids;
    });
    await guard(async function () {
      await apiJson("/api/admin/module-grants", { method: "POST", body: { grants: grants } });
      panelMessage("Grants saved. Export the update file to apply them in the office.", "ok");
      await refreshAll();
    });
  }

  // ---- Allow-based permissions matrix (Batch D, 1.0.71) ----
  // Tri-state per cell: Inherit (role/department decides) / Allow /
  // Deny. Effective access is shown beside each module; Preview
  // shows gained/lost before saving. Salary is never listed.
  var permState = { mode: "user", modules: [], actions: [], explicit: null, effective: null };
  function permKey() { return $("permKey").value.trim(); }
  function renderPermMatrix() {
    var box = $("permMatrix");
    if (!permState.modules.length) { box.innerHTML = ""; return; }
    var head = "<tr><th>Module</th>" + permState.actions.map(function (a) {
      return "<th>" + esc(a.charAt(0).toUpperCase() + a.slice(1)) + "</th>";
    }).join("") + "<th>Effective now</th></tr>";
    var rows = permState.modules.map(function (mod) {
      var cells = permState.actions.map(function (action) {
        var val = (permState.explicit && permState.explicit[mod.id]
          && permState.explicit[mod.id][action]) || "inherit";
        return '<td><select data-perm-module="' + esc(mod.id) + '" data-perm-action="'
          + esc(action) + '" style="width:auto">'
          + ["inherit", "allow", "deny"].map(function (v) {
            return '<option value="' + v + '"' + (v === val ? " selected" : "") + ">"
              + (v === "inherit" ? "Inherit" : v === "allow" ? "Allow" : "Deny") + "</option>";
          }).join("") + "</select></td>";
      }).join("");
      var eff = permState.effective && permState.effective[mod.id]
        ? permState.actions.filter(function (a) {
            return permState.effective[mod.id][a];
          }).join(", ") || "none"
        : "—";
      return "<tr><td>" + esc(mod.label)
        + (mod.grantLocked ? ' <span class="pill amber">grant only</span>' : "")
        + "</td>" + cells + '<td class="muted">' + esc(eff) + "</td></tr>";
    }).join("");
    box.innerHTML = '<div style="overflow-x:auto"><table><thead>' + head
      + "</thead><tbody>" + rows + "</tbody></table></div>";
  }
  function readPermMatrix() {
    var matrix = {};
    document.querySelectorAll("[data-perm-module]").forEach(function (sel) {
      if (sel.value === "inherit") return;
      if (!matrix[sel.dataset.permModule]) matrix[sel.dataset.permModule] = {};
      matrix[sel.dataset.permModule][sel.dataset.permAction] = sel.value;
    });
    return matrix;
  }
  function renderPermDiff(diff) {
    var box = $("permPreview");
    if (!diff) { box.innerHTML = ""; return; }
    function line(item, sign) {
      return "<li>" + sign + " " + esc(item.moduleLabel) + " — " + esc(item.action) + "</li>";
    }
    box.innerHTML = "<strong>Preview of effective access change</strong>"
      + (diff.gained.length || diff.lost.length
        ? "<ul>" + diff.gained.map(function (i) { return line(i, "Gains"); }).join("")
          + diff.lost.map(function (i) { return line(i, "Loses"); }).join("") + "</ul>"
        : '<p class="muted">No effective change.</p>');
  }
  async function loadPermissions() {
    permState.mode = $("permMode").value;
    var key = permKey();
    if (permState.mode === "company") {
      var data = await apiJson("/api/admin/company-modules");
      permState.modules = data.modules; permState.actions = data.actions;
      permState.explicit = {};
      permState.modules.forEach(function (mod) {
        permState.explicit[mod.id] = { view: data.settings[mod.id] ? "allow" : "deny" };
      });
      permState.effective = null;
      permState.loadedKey = ""; permState.loadedMode = "company";
      $("permNote").textContent = "Company module switches: Allow = module enabled for the whole company, Deny = closed for everyone except the Main Admin. Only the View column is used here.";
      renderPermMatrix(); renderPermDiff(null);
      return;
    }
    if (!key) { panelMessage(permState.mode === "user" ? "Write the Employee ID first." : "Write the department name first.", "err"); return; }
    var path = permState.mode === "user"
      ? "/api/admin/permissions?employeeId=" + encodeURIComponent(key.toLowerCase())
      : "/api/admin/department-permissions?department=" + encodeURIComponent(key);
    var result = await apiJson(path);
    permState.modules = result.modules; permState.actions = result.actions;
    permState.explicit = result.explicit;
    permState.effective = result.effective || null;
    permState.loadedKey = key; permState.loadedMode = permState.mode;
    $("permNote").textContent = result.note || "";
    renderPermMatrix(); renderPermDiff(null);
  }
  async function previewPermissions() {
    if (permState.mode !== "user") {
      panelMessage("Preview is available for one user. Load a user first.", "err");
      return;
    }
    var data = await apiJson("/api/admin/permissions/preview", {
      method: "POST",
      body: { employeeId: permKey().toLowerCase(), matrix: readPermMatrix() },
    });
    permState.effective = data.effective;
    // Keep the admin's current selections across the re-render.
    var chosen = readPermMatrix();
    permState.explicit = {};
    permState.modules.forEach(function (mod) {
      permState.explicit[mod.id] = {};
      permState.actions.forEach(function (a) {
        permState.explicit[mod.id][a] =
          (chosen[mod.id] && chosen[mod.id][a]) || "inherit";
      });
    });
    renderPermMatrix(); renderPermDiff(data.diff);
  }
  function setPermSaveStatus(message, kind) {
    var box = $("permSaveStatus");
    if (!box) return;
    box.textContent = message || "";
    box.className = "banner " + (kind || "ok") + (message ? "" : " hidden");
  }
  async function savePermissions() {
    // 1.0.107: visible save feedback beside the button (the top
    // panelMessage is far from this card and easy to miss).
    var btn = $("permSaveBtn");
    var key = permKey();
    if (permState.mode !== "company" && !key) {
      setPermSaveStatus("✗ Write the " + (permState.mode === "user" ? "Employee ID" : "department name") + " and press Load first — nothing was saved.", "err");
      return;
    }
    if (permState.loadedMode !== permState.mode
        || (permState.mode !== "company" && permState.loadedKey !== key)) {
      setPermSaveStatus("✗ Press Load first, then change Allow/Deny and Save — nothing was saved.", "err");
      return;
    }
    var matrix = readPermMatrix();
    var data;
    var savedMessage;
    if (btn) { btn.disabled = true; btn.textContent = "Saving…"; btn.classList.remove("saved"); }
    setPermSaveStatus("Saving…", "warn");
    try {
      if (permState.mode === "company") {
        var settings = {};
        permState.modules.forEach(function (mod) {
          settings[mod.id] = !(matrix[mod.id] && matrix[mod.id].view === "deny");
        });
        data = await apiJson("/api/admin/company-modules", { method: "POST", body: { settings: settings } });
        savedMessage = "Company module switches saved.";
      } else if (permState.mode === "department") {
        data = await apiJson("/api/admin/department-permissions", {
          method: "POST", body: { department: key, matrix: matrix },
        });
        savedMessage = data.message || "Department permissions saved.";
      } else {
        data = await apiJson("/api/admin/permissions", {
          method: "POST", body: { employeeId: key.toLowerCase(), matrix: matrix },
        });
        permState.effective = data.effective;
        renderPermDiff(data.diff);
        savedMessage = data.message || "Permissions saved.";
      }
    } catch (error) {
      if (btn) { btn.disabled = false; btn.textContent = "Save Permissions"; }
      setPermSaveStatus("✗ Could not save: " + (error && error.message ? error.message : error) + " Nothing was changed.", "err");
      throw error;
    }
    await refreshAll();
    await loadPermissions().catch(function () {});
    // Confirmation AFTER the reload so nothing overwrites it, and the
    // Effective now column already shows the saved state.
    var time = new Date().toLocaleTimeString();
    setPermSaveStatus("✓ Saved OK — " + savedMessage + " (" + time + ") The Effective now column above is updated.", "ok");
    panelMessage("✓ " + savedMessage, "ok");
    if (btn) {
      btn.disabled = false;
      btn.textContent = "✓ Saved";
      btn.classList.add("saved");
      window.clearTimeout(savePermissions.timer);
      savePermissions.timer = window.setTimeout(function () {
        btn.textContent = "Save Permissions";
        btn.classList.remove("saved");
      }, 5000);
    }
  }
  async function signIn() {
    var email = $("loginEmail").value.trim();
    var password = $("loginPassword").value;
    var err = $("signInError");
    err.classList.add("hidden");
    try {
      // Web login handles the Main Admin (env credential) and a
      // Company Admin profile; the panel then scopes itself by the
      // actor the server reports.
      var res = await fetch("/api/web-login", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ employeeId: email, password: password }),
      });
      var data = await res.json().catch(function () { return {}; });
      if ((!res.ok || !data.ok || !data.token) && email.indexOf("@") >= 0) {
        res = await fetch("/api/login", {
          method: "POST",
          headers: { "Content-Type": "application/json", Accept: "application/json" },
          body: JSON.stringify({ username: email, password: password }),
        });
        data = await res.json().catch(function () { return {}; });
      }
      if (!res.ok || !data.ok || !data.token) {
        err.textContent = data.message || "Incorrect username or password.";
        err.classList.remove("hidden");
        return;
      }
      setToken(data.token);
      $("loginPassword").value = "";
      $("whoAmI").textContent = email;
      showPanel();
      await guard(refreshAll);
    } catch (error) {
      err.textContent = "Could not reach the server. Check your connection and try again.";
      err.classList.remove("hidden");
    }
  }

  document.querySelectorAll(".toggle-password").forEach(function (button) {
    button.addEventListener("click", function () {
      var input = document.getElementById(button.dataset.passwordTarget);
      if (!input) return;
      var showing = input.type === "text";
      input.type = showing ? "password" : "text";
      button.classList.toggle("showing", !showing);
      button.title = showing ? "Show password" : "Hide password";
      button.setAttribute("aria-label", button.title);
      input.focus();
    });
  });
  $("signInBtn").addEventListener("click", signIn);
  $("loginPassword").addEventListener("keydown", function (e) { if (e.key === "Enter") signIn(); });
  $("signOutBtn").addEventListener("click", function () {
    setToken(null);
    showSignIn("");
  });
  $("refreshUsersBtn").addEventListener("click", function () { guard(refreshUsers); });
  $("userSearch").addEventListener("input", function () { guard(refreshUsers); });
  $("userDepartment").addEventListener("change", function () { guard(refreshUsers); });
  $("userValidity").addEventListener("change", function () { guard(refreshUsers); });
  $("addUserBtn").addEventListener("click", addUser);
  $("exportBtn").addEventListener("click", exportUpdate);
  $("importDiffBtn").addEventListener("click", reviewImport);
  $("masterImportFile").addEventListener("change", function (e) {
    reviewMasterImport(e.target.files && e.target.files[0]);
  });
  $("accessLoadBtn").addEventListener("click", function () { renderAccessModules(currentAccessDenies()); });
  $("accessSaveBtn").addEventListener("click", saveModuleAccess);
  $("grantsSaveBtn").addEventListener("click", saveGrants);
  $("permLoadBtn").addEventListener("click", function () { guard(loadPermissions); });
  $("permPreviewBtn").addEventListener("click", function () { guard(previewPermissions); });
  $("permSaveBtn").addEventListener("click", function () { guard(savePermissions); });
  $("applyBtn").addEventListener("click", submitApplication);
  $("userSummaryBtn").addEventListener("click", refreshUserSummary);
  $("createCompanyBtn").addEventListener("click", createCompany);
  $("messageBackupBtn").addEventListener("click", downloadMessageBackup);
  $("messageBackupRange").addEventListener("change", function (e) {
    $("messageBackupCustom").classList.toggle("hidden", e.target.value !== "custom");
  });

  // Existing session (shared with the main app) goes straight in.
  if (getToken()) {
    showPanel();
    guard(refreshAll);
  } else {
    showSignIn("");
  }
})();
