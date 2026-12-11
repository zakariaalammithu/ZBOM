// web/admin.js — ZBOM Remote Admin panel (Batch 1, 1.0.52).
// Main Admin only: sign-in reuses POST /api/login (env-var admin,
// 30-minute HMAC token in sessionStorage, shared with the main app).
// All data comes from /api/admin/*; the browser never talks to
// Supabase directly and never sees any password hash.
"use strict";

(function () {
  var TOKEN_KEY = "zbom-online-token";
  var state = { users: [], selectedId: "", sync: null, pendingOps: [], departments: [] };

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
    $("signOutBtn").classList.add("hidden");
    $("whoAmI").textContent = "";
    var err = $("signInError");
    if (message) { err.textContent = message; err.classList.remove("hidden"); }
    else err.classList.add("hidden");
  }

  function showPanel() {
    $("signInCard").classList.add("hidden");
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
      banner.className = "banner ok";
      banner.textContent = "Office state last synced: " + fmtDate(sync.lastOfficeImportAt) + ".";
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
      body.innerHTML = '<tr><td colspan="6" class="muted">No users found. '
        + (state.sync && !state.sync.synced
          ? "Office accounts appear here after the first state import; accounts you add below appear immediately."
          : "")
        + "</td></tr>";
    } else {
      body.innerHTML = state.users.map(function (user) {
        return '<tr class="clickable' + (user.employeeId === state.selectedId ? " selected" : "")
          + '" data-employee-id="' + esc(user.employeeId) + '">'
          + "<td>" + esc(user.employeeId) + "</td>"
          + "<td>" + esc(user.fullName) + "</td>"
          + "<td>" + esc(user.department) + "</td>"
          + "<td>" + esc(user.role === "power_user" ? "Power User" : "Standard User") + "</td>"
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
      + "</p>"
      + '<div class="row">'
      + '<div><label>Renew validity</label><select id="renewMonths">'
      + '<option value="1">1 month</option><option value="2">2 months</option>'
      + '<option value="3" selected>3 months</option><option value="6">6 months</option>'
      + '<option value="12">12 months</option></select></div>'
      + '<div><label>Or custom expiry date</label><input id="renewCustom" type="date"></div>'
      + '<div style="flex:0"><button id="renewBtn">Renew</button></div>'
      + '<div><label>Role</label><select id="roleSelect">'
      + '<option value="standard_user"' + (user.role === "standard_user" ? " selected" : "") + ">Standard User</option>"
      + '<option value="power_user"' + (user.role === "power_user" ? " selected" : "") + ">Power User</option>"
      + "</select></div>"
      + '<div style="flex:0"><button id="roleBtn" class="secondary">Set Role</button></div>'
      + "</div>"
      + '<div class="row" style="margin-top:14px">'
      + '<div><label>Remove account — reason (required)</label><input id="removeReason" placeholder="Why is this account being removed?"></div>'
      + '<div style="flex:0"><button id="removeBtn" class="danger">Remove Account</button></div>'
      + "</div>";
    $("renewBtn").addEventListener("click", renewSelected);
    $("roleBtn").addEventListener("click", setRoleSelected);
    $("removeBtn").addEventListener("click", removeSelected);
  }

  async function refreshAll() {
    var stateData = await apiJson("/api/admin/state");
    state.sync = stateData.sync;
    state.pendingOps = stateData.pendingOps || [];
    state.departments = stateData.departments || [];
    fillDepartments();
    await refreshUsers();
    renderPendingOps();
    await refreshExportLog();
    await refreshActivity();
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
    box.innerHTML = data.activity.slice(0, 30).map(function (entry) {
      return '<div style="border-bottom:1px solid var(--line);padding:6px 0;font-size:13.5px">'
        + "<strong>" + esc(entry.action) + "</strong>"
        + (entry.targetEmployeeId ? " · " + esc(entry.targetEmployeeId) : "")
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

  async function signIn() {
    var email = $("loginEmail").value.trim();
    var password = $("loginPassword").value;
    var err = $("signInError");
    err.classList.add("hidden");
    try {
      var res = await fetch("/api/login", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ username: email, password: password }),
      });
      var data = await res.json().catch(function () { return {}; });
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

  // Existing session (shared with the main app) goes straight in.
  if (getToken()) {
    showPanel();
    guard(refreshAll);
  } else {
    showSignIn("");
  }
})();
