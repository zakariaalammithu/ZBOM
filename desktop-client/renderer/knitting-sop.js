/* ZBOM Knitting SOP — Buyer-wise & Order-wise Technical Reference.
   Shared identical file: web/knitting-sop.js + desktop renderer copy.
   Data: one master payload {rows,buyers,uploadHistory,backups,
   fieldMappings,config,audit} via window.erp get/saveKnittingSopState
   (web: Supabase masters; desktop: LAN JSON + online publish).
   No stitch-length formula is guessed anywhere: previous successful
   SOPs are shown, the programmer decides. */
(function () {
  "use strict";
  var FIELDS = ["SOP ID","SOP Status","Version","Customer Name","Sales Order","Sales Order Item","Style Number","Purchase Requisition","Created By","Requisition Date","Deletion Indicator","Finish Quantity","Grey Quantity","Unit","Finish Material","Grey Material","Description","Material Type","Group","Fabric Type","Fabrication","Design/Jacquard Design","Fabric Composition","GSM Target","Finish Type","Yarn Count & Process-1","Fiber Type","Special Treatment","Color/Color Code","Color Combo","Repeat Size","Finish Dia","Shrinkage L (%)","Shrinkage W (%)","Shrinkage SP (%)","Machine Type","M/C Dia (inch)","Gauge","Stitch Length (mm)","Feeder","Target GSM","Actual GSM","Actual Finish Dia","Actual Shrinkage L (%)","Actual Shrinkage W (%)","Actual Shrinkage SP (%)","Knitting Programmer","Technical Reviewer","Recommended By","Approved By","Approval Date","Effective Date","Review Due Date","Technical Remarks","Production Result","Previous SOP Reference","Revision Reason"];
  var ORDER_FIELDS = FIELDS.slice(3, 36);
  var TECH_FIELDS = ["Machine Type","M/C Dia (inch)","Gauge","Stitch Length (mm)","Feeder","Target GSM","Knitting Programmer","Technical Remarks"];
  var ACTUAL_FIELDS = ["Actual GSM","Actual Finish Dia","Actual Shrinkage L (%)","Actual Shrinkage W (%)","Actual Shrinkage SP (%)","Production Result","Technical Remarks"];
  var STATUSES = ["Draft","Submitted","Under Review","Correction Required","Recommended","Pending Approval","Approved","Rejected","Archived"];
  var DEFAULT_BUYERS = []; /* Buyer names never shown on screen; only inside filter menu */
  var MATCH = [["Customer Name",18],["Fabric Type",14],["Fabrication",14],["Fabric Composition",12],["Design/Jacquard Design",8],["Yarn Count & Process-1",10],["Fiber Type",6],["Gauge",6],["Target GSM",6],["Finish Type",3],["Finish Dia",3]];
  var state = null, access = null, selectedUid = "", editingUid = "", pendingUpload = null, loaded = false, notice = "";
  var filters = {}; var openFilter = ""; var filterSearch = "";
  function $(s, r) { return (r || document).querySelector(s); }
  function esc(v) { return String(v == null ? "" : v).replace(/[&<>"']/g, function (c) { return {"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]; }); }
  function norm(v) { return String(v == null ? "" : v).trim().toLowerCase().replace(/\s+/g, " "); }
  function num(v) { var n = parseFloat(String(v == null ? "" : v).replace(/[^0-9.\-]/g, "")); return isFinite(n) ? n : null; }
  function now() { return new Date().toISOString(); }
  function uid() { return "sop-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 8); }
  function me() { var a = (access && access.access) || access || {}; return { id: String(a.employeeId || a.username || ""), name: String(a.fullName || a.username || a.employeeId || "User"), role: String(a.role || ""), perms: a.permissions || [], mp: (a.modulePermissions && a.modulePermissions.knittingSop) || null }; }
  function isAdmin() { return ["admin","main_admin","company_admin"].indexOf(me().role) >= 0; }
  function canEdit() { var m = me(); return isAdmin() || ["power_user","master_user","department_head"].indexOf(m.role) >= 0 || m.perms.indexOf("edit") >= 0 || m.perms.indexOf("upload") >= 0 || (m.mp && (m.mp.edit || m.mp.upload)); }
  function emptyState() { return { rows: [], buyers: DEFAULT_BUYERS.slice(), uploadHistory: [], backups: [], fieldMappings: {}, config: { reviewer: "", recommender: "", approver: "", allowSelfApproveOverride: false }, audit: [] }; }
  function normalizeState(s) { var e = emptyState(); if (!s || typeof s !== "object") return e; e.rows = Array.isArray(s.rows) ? s.rows : []; e.buyers = Array.isArray(s.buyers) && s.buyers.length ? s.buyers : e.buyers; e.uploadHistory = s.uploadHistory || []; e.backups = s.backups || []; e.fieldMappings = s.fieldMappings || {}; e.config = Object.assign(e.config, s.config || {}); e.audit = s.audit || []; return e; }
  function f(r, k) { return r && r.fields ? (r.fields[k] == null ? "" : r.fields[k]) : ""; }
  function statusOf(r) { var s = String(f(r, "SOP Status") || r.status || "Draft"); if (/under technical review/i.test(s)) s = "Under Review"; return STATUSES.indexOf(s) >= 0 ? s : s; }
  function orderKey(fields) { return [fields["Customer Name"], fields["Sales Order"], fields["Sales Order Item"], fields["Style Number"]].map(norm).join("|"); }
  function audit(action, detail) { state.audit.unshift({ at: now(), by: me().name, byId: me().id, action: action, detail: detail || "" }); state.audit = state.audit.slice(0, 500); }
  function hist(r, action, detail, changes) { r.history = r.history || []; r.history.unshift({ at: now(), by: me().name, byId: me().id, action: action, detail: detail || "", changes: changes || [] }); }
  async function save(msg) {
    renderNotice("Saving…");
    try {
      var res = await window.erp.saveKnittingSopState({ payload: state, sourceFilename: "Knitting SOP" });
      if (res && res.ok) { notice = "✓ Saved OK" + (msg ? " — " + msg : "") + (res.message ? " " + res.message : ""); }
      else notice = "✗ Nothing was saved — " + ((res && res.message) || "save failed");
    } catch (e) { notice = "✗ Nothing was saved — " + e.message; }
    render();
    return notice.indexOf("✓") === 0;
  }
  function renderNotice(t) { var el = $("#ksopNotice"); if (el) el.textContent = t; }
  async function load(force) {
    if (loaded && !force) { render(); return; }
    try { access = await window.erp.getAccessState(); } catch (e) { access = null; }
    try {
      var res = await window.erp.getKnittingSopState();
      if (res && res.ok) state = normalizeState(res.payload);
      else { state = emptyState(); notice = (res && res.message) || "Sign in to access Knitting SOP."; }
    } catch (e) { state = emptyState(); notice = "Knitting SOP data could not be loaded: " + e.message; }
    loaded = true; render();
  }
  function buyers() {
    var set = {};
    (state.buyers || []).forEach(function (b) { set[b] = 1; });
    state.rows.forEach(function (r) { var b = String(f(r, "Customer Name") || "").trim(); if (b) set[b] = 1; });
    return Object.keys(set);
  }
  function filtered() {
    return state.rows.filter(function (r) {
      for (var k in filters) {
        if (k === "q") {
          var q = norm(filters[k]); if (!q) continue;
          var v = norm(FIELDS.map(function (x) { return f(r, x); }).join(" ") + " " + JSON.stringify(r.extra || {}));
          if (v.indexOf(q) < 0) return false;
        } else if (Array.isArray(filters[k]) && filters[k].length) {
          var val = k === "SOP Status" ? statusOf(r) : String(f(r, k) == null ? "" : f(r, k)).trim();
          if (filters[k].map(norm).indexOf(norm(val)) < 0) return false;
        }
      }
      return true;
    }).sort(function (a, b) { return String(b.updatedAt || "").localeCompare(String(a.updatedAt || "")); });
  }
  function matchScore(target, r) {
    var score = 0, max = 0, why = [], miss = [];
    MATCH.forEach(function (pair) {
      var k = pair[0], w = pair[1], tv = target[k], rv = f(r, k);
      if (tv == null || String(tv).trim() === "") return;
      max += w;
      var hit = false;
      if (k === "Target GSM") { var a = num(tv), b = num(rv) || num(f(r, "GSM Target")); hit = a != null && b != null && Math.abs(a - b) <= Math.max(5, a * 0.05); }
      else hit = norm(tv) !== "" && norm(tv) === norm(rv);
      if (hit) { score += w; why.push(k + " match (+" + w + ")"); } else miss.push(k + " differs");
    });
    var bonus = 0;
    if (statusOf(r) === "Approved") { bonus += 10; why.push("Approved SOP (+10)"); }
    if (/successful/i.test(String(f(r, "Production Result")))) { bonus += 10; why.push("Successful production (+10)"); }
    return { score: max ? Math.round((score / max) * 100) : 0, points: score + bonus, why: why, miss: miss };
  }
  function similar(target, excludeUid) {
    return state.rows.filter(function (r) { return r.uid !== excludeUid; })
      .map(function (r) { return { r: r, m: matchScore(target, r) }; })
      .filter(function (x) { return x.m.points > 0; })
      .sort(function (a, b) { return b.m.points - a.m.points || b.m.score - a.m.score; }).slice(0, 8);
  }
  function fieldGrid(r, keys) {
    return '<div class="ksop-grid">' + keys.map(function (k) {
      return '<div class="ksop-field"><span>' + esc(k) + '</span><b>' + esc(f(r, k) || "—") + "</b></div>";
    }).join("") + "</div>";
  }
  function workflowButtons(r) {
    if (!canEdit()) return "";
    var s = statusOf(r), b = [];
    function btn(to, label) { b.push('<button class="secondary" data-ksop-flow="' + esc(to) + '" data-uid="' + r.uid + '">' + esc(label || to) + "</button>"); }
    if (s === "Draft" || s === "Correction Required" || s === "Rejected") btn("Submitted", "Submit");
    if (s === "Submitted") { btn("Under Review", "Start Review"); btn("Correction Required"); }
    if (s === "Under Review") { btn("Recommended", "Recommend"); btn("Correction Required"); }
    if (s === "Recommended") btn("Pending Approval", "Send for Approval");
    if (s === "Pending Approval") { btn("Approved", "Approve"); btn("Rejected", "Reject"); }
    if (s === "Approved") { b.push('<button class="secondary" data-ksop-revision="' + r.uid + '">Create Revision</button>'); btn("Archived", "Archive"); }
    return b.join(" ");
  }
  function detailsHtml(r) {
    if (!r) return "";
    var sim = similar(r.fields, r.uid);
    var extra = Object.keys(r.extra || {});
    return '<div class="z-summary-panel ksop-details" id="ksopDetails">' +
      "<h3>" + esc(f(r, "SOP ID") || r.uid) + " — " + esc(f(r, "Sales Order")) + " / " + esc(f(r, "Style Number")) + "</h3>" +
      '<p>Status: <b>' + esc(statusOf(r)) + "</b> · Version " + esc(f(r, "Version") || "1.0") + " · Created by " + esc(r.createdByName || f(r, "Created By") || "—") + "</p>" +
      '<div class="ksop-actions">' + workflowButtons(r) +
      (canEdit() && statusOf(r) !== "Approved" ? '<button class="secondary" data-ksop-edit="' + r.uid + '">Edit / Actual Result</button>' : "") +
      (canEdit() ? '<button class="secondary" data-ksop-similar="' + r.uid + '">Find Previous Similar Orders</button>' : "") +
      '<button class="secondary" data-ksop-close="1">Close</button></div>' +
      "<h4>1. Order Information</h4>" + fieldGrid(r, ORDER_FIELDS.filter(function (k) { return k !== "Customer Name"; })) +
      "<h4>2. Fabric &amp; Material Details</h4>" + fieldGrid(r, ["Finish Material","Grey Material","Description","Material Type","Group","Fabric Type","Fabrication","Design/Jacquard Design","Fabric Composition","GSM Target","Finish Type","Yarn Count & Process-1","Fiber Type","Special Treatment","Color/Color Code","Color Combo","Repeat Size","Finish Dia","Shrinkage L (%)","Shrinkage W (%)","Shrinkage SP (%)"]) +
      "<h4>3. Knitting Technical Settings — Machine Dia &amp; Stitch Length</h4>" +
      '<div class="ksop-key"><div><span>M/C Dia</span><b>' + esc(f(r, "M/C Dia (inch)") || "—") + '</b></div><div><span>Stitch Length</span><b>' + esc(f(r, "Stitch Length (mm)") || "—") + '</b></div><div><span>Machine Type / Gauge</span><b>' + esc((f(r, "Machine Type") || "—") + " / " + (f(r, "Gauge") || "—")) + "</b></div></div>" +
      fieldGrid(r, TECH_FIELDS.concat(["Feeder"])) +
      "<h4>4. Actual Production Result</h4>" + fieldGrid(r, ACTUAL_FIELDS.concat(["Actual Machine Dia","Actual Stitch Length"].filter(function (k) { return r.extra && r.extra[k]; }))) +
      (extra.length ? "<h4>Extra Fields</h4>" + '<div class="ksop-grid">' + extra.map(function (k) { return '<div class="ksop-field"><span>' + esc(k) + "</span><b>" + esc(r.extra[k] || "—") + "</b></div>"; }).join("") + "</div>" : "") +
      "<h4>5. Previous Similar Orders</h4>" + similarHtml(sim, r.fields) +
      "<h4>6. Review &amp; Approval</h4>" + fieldGrid(r, ["Technical Reviewer","Recommended By","Approved By","Approval Date","Effective Date","Review Due Date","Previous SOP Reference","Revision Reason"]) +
      "<h4>7. Attachments (file name record only — file content is not stored)</h4><p>" + esc((r.attachments || []).map(function (a) { return a.name + " (" + a.at.slice(0, 10) + ")"; }).join(", ") || "None") + "</p>" +
      (canEdit() ? '<label class="secondary ksop-filebtn">Add Attachment Name<input type="file" id="ksopAttach" class="hidden"></label>' : "") +
      "<h4>8. Version &amp; Audit History</h4>" + historyHtml(r) + "</div>";
  }
  function historyHtml(r) {
    var h = (r.history || []).map(function (x) {
      var ch = (x.changes || []).map(function (c) { return esc(c.field) + ": " + esc(c.from || "—") + " → " + esc(c.to || "—"); }).join("; ");
      return "<li><b>" + esc(x.action) + "</b> — " + esc(x.by) + ", " + esc(String(x.at).slice(0, 16).replace("T", " ")) + (x.detail ? " · " + esc(x.detail) : "") + (ch ? "<br>" + ch : "") + "</li>";
    }).join("");
    var v = (r.versions || []).map(function (x) { return "<li>Version " + esc(x.version) + " snapshot — " + esc(String(x.at).slice(0, 10)) + " by " + esc(x.by) + " (" + esc(x.status) + ")</li>"; }).join("");
    return "<ul>" + (h || "<li>No history yet.</li>") + v + "</ul>";
  }
  function similarHtml(sim, target) {
    if (!sim.length) return '<p class="z-summary-empty">No similar previous order found yet. Approved / successful SOPs will appear here as reference.</p>';
    var rows = sim.map(function (x) {
      var r = x.r, prevGsm = num(f(r, "Target GSM")) || num(f(r, "GSM Target")), newGsm = num(target["Target GSM"]) || num(target["GSM Target"]);
      var diff = (prevGsm != null && newGsm != null) ? (newGsm - prevGsm) : null;
      return "<tr><td><b>" + x.m.score + "%</b><br><small>" + esc(x.m.why.join("; ")) + (x.m.miss.length ? "<br>Differs: " + esc(x.m.miss.join(", ")) : "") + "</small></td>" +
        "<td>" + esc(f(r, "Sales Order")) + "<br>" + esc(f(r, "Style Number")) + "</td>" +
        "<td>" + esc(f(r, "Fabric Type")) + " / " + esc(f(r, "Fabrication")) + "<br>" + esc(f(r, "Fabric Composition")) + "<br>" + esc(f(r, "Yarn Count & Process-1")) + "</td>" +
        "<td>Target " + esc(prevGsm == null ? "—" : prevGsm) + "<br>Actual " + esc(f(r, "Actual GSM") || "—") + (diff == null ? "" : "<br>GSM diff: " + (diff > 0 ? "+" : "") + diff) + "</td>" +
        "<td><b>Dia " + esc(f(r, "M/C Dia (inch)") || "—") + "</b><br><b>SL " + esc(f(r, "Stitch Length (mm)") || "—") + "</b><br>Gauge " + esc(f(r, "Gauge") || "—") + "</td>" +
        "<td>" + esc(statusOf(r)) + "<br>" + esc(f(r, "Production Result") || "—") + "<br><small>" + esc(f(r, "Technical Remarks")) + "</small></td>" +
        '<td><button class="secondary" data-ksop-open="' + r.uid + '">Open</button></td></tr>';
    }).join("");
    return '<p class="z-summary-note">Match score = matched criteria weight ÷ criteria present, +10 Approved, +10 Successful production. This is reference only — no stitch length is auto-calculated; the programmer decides.</p>' +
      '<div class="table-scroll"><table class="ksop-table"><thead><tr><th>Match</th><th>Previous Order</th><th>Construction</th><th>GSM</th><th>Dia / Stitch Length</th><th>Result</th><th></th></tr></thead><tbody>' + rows + "</tbody></table></div>";
  }
  function formHtml(r) {
    var vals = r ? r.fields : {};
    function inputs(keys) {
      return keys.map(function (k) {
        var v = vals[k] == null ? "" : vals[k];
        if (k === "SOP Status") return '<label>' + k + '<select name="' + esc(k) + '">' + STATUSES.map(function (s) { return '<option' + (s === v ? " selected" : "") + ">" + s + "</option>"; }).join("") + "</select></label>";
        return '<label>' + esc(k) + '<input name="' + esc(k) + '" value="' + esc(v) + '"></label>';
      }).join("");
    }
    return '<div class="z-summary-panel" id="ksopForm"><h3>' + (r ? "Edit SOP" : "New SOP (Manual Entry)") + "</h3>" +
      '<form id="ksopEntryForm"><h4>Order Information</h4><div class="ksop-formgrid">' + inputs(["SOP ID","SOP Status","Version"].concat(ORDER_FIELDS)) + "</div>" +
      "<h4>Knitting Technical Information</h4><div class=\"ksop-formgrid\">" + inputs(TECH_FIELDS.concat(["Machine Brand / Model"])) + "</div>" +
      "<h4>Actual Production Feedback</h4><div class=\"ksop-formgrid\">" + inputs(ACTUAL_FIELDS.concat(["Actual Machine Dia","Actual Stitch Length"])) + "</div>" +
      "<h4>Review / Approval</h4><div class=\"ksop-formgrid\">" + inputs(["Technical Reviewer","Recommended By","Approved By","Approval Date","Effective Date","Review Due Date","Previous SOP Reference","Revision Reason"]) + "</div>" +
      '<div id="ksopFormSimilar"></div>' +
      '<div class="ksop-actions"><button type="button" class="secondary" id="ksopCheckSimilar">Check Previous Similar Orders + GSM</button>' +
      '<button type="submit" class="primary">Save Draft</button><button type="button" class="secondary" id="ksopFormCancel">Cancel</button></div></form></div>';
  }
  function dashboardHtml() {
    var rows = state.rows;
    function c(fn) { return rows.filter(fn).length; }
    var cards = [["Total SOP Records", rows.length],["Approved SOP", c(function (r) { return statusOf(r) === "Approved"; })],
      ["Pending Review", c(function (r) { return ["Submitted","Under Review"].indexOf(statusOf(r)) >= 0; })],
      ["Pending Approval", c(function (r) { return ["Recommended","Pending Approval"].indexOf(statusOf(r)) >= 0; })],
      ["Successful Production", c(function (r) { return /successful/i.test(String(f(r, "Production Result"))); })],
      ["Correction / Revision Required", c(function (r) { return statusOf(r) === "Correction Required"; })]];
    var recent = rows.slice().sort(function (a, b) { return String(b.updatedAt || "").localeCompare(String(a.updatedAt || "")); }).slice(0, 5)
      .map(function (r) { return esc(f(r, "SOP ID") || f(r, "Sales Order")) + " (" + esc(statusOf(r)) + ", " + esc(String(r.updatedAt || "").slice(0, 10)) + ")"; }).join(" · ");
    return '<div class="ksop-cards">' + cards.map(function (x) { return '<div class="ksop-card"><span>' + x[0] + "</span><b>" + x[1] + "</b></div>"; }).join("") + "</div>" +
      (recent ? '<p class="z-summary-note">Recent updates: ' + recent + "</p>" : "");
  }

  var FILTER_KEYS = ["Customer Name","Sales Order","Style Number","Fabric Type","Fabrication","Target GSM","Machine Type","M/C Dia (inch)","Stitch Length (mm)","Yarn Count & Process-1","Gauge","SOP Status"];
  function filterValues(k) {
    var set = {};
    state.rows.forEach(function (r) { var v = k === "SOP Status" ? statusOf(r) : String(f(r, k) == null ? "" : f(r, k)).trim(); if (v) set[v] = 1; });
    return Object.keys(set).sort(function (a, b) { return a.localeCompare(b, undefined, { numeric: true }); });
  }
  function filterMenuHtml() {
    if (!openFilter) return "";
    var k = openFilter, sel = filters[k] || [], q = norm(filterSearch);
    var vals = filterValues(k).filter(function (v) { return !q || norm(v).indexOf(q) >= 0; });
    return '<div class="ksop-filtermenu" id="ksopFilterMenu"><b>' + esc(k) + '</b>' +
      '<input id="ksopFilterSearch" placeholder="Search…" value="' + esc(filterSearch) + '">' +
      '<div class="ksop-filtervals">' + (vals.length ? vals.map(function (v) {
        var checked = !sel.length || sel.map(norm).indexOf(norm(v)) >= 0;
        return '<label><input type="checkbox" data-ksop-fval="' + esc(v) + '"' + (checked ? " checked" : "") + "> " + esc(v) + "</label>";
      }).join("") : '<p class="z-summary-empty">No values.</p>') + "</div>" +
      '<div class="ksop-actions"><button class="secondary" id="ksopFilterAll">Select All</button>' +
      '<button class="secondary" id="ksopFilterClear">Clear Filter</button>' +
      '<button class="primary" id="ksopFilterOk">OK</button></div></div>';
  }
  function filtersHtml() {
    var chips = FILTER_KEYS.filter(function (k) { return Array.isArray(filters[k]) && filters[k].length; })
      .map(function (k) { return '<span class="ksop-chip">' + esc(k) + " (" + filters[k].length + ') <button data-ksop-unchip="' + esc(k) + '" title="Remove filter">×</button></span>'; }).join("");
    return '<div class="ksop-filters"><input id="ksopQ" placeholder="Search SOP ID, order, style, fabric…" value="' + esc(filters.q || "") + '">' +
      FILTER_KEYS.map(function (k) {
        var n = Array.isArray(filters[k]) ? filters[k].length : 0;
        return '<button class="secondary ksop-filterbtn' + (n ? " active" : "") + '" data-ksop-openfilter="' + esc(k) + '">' + esc(k) + (n ? " (" + n + ")" : "") + " ▼</button>";
      }).join("") +
      '<button class="secondary" id="ksopClearFilters">Clear All Filters</button></div>' +
      (chips ? '<div class="ksop-chips">' + chips + "</div>" : "") + filterMenuHtml();
  }
  function render() {
    var root = $("#knittingSop"); if (!root || !state) return;
    var admin = isAdmin(), edit = canEdit();
    var list = filtered();
    var sel = state.rows.filter(function (r) { return r.uid === selectedUid; })[0];
    var editing = editingUid === "new" ? null : state.rows.filter(function (r) { return r.uid === editingUid; })[0];
    var actionsHtml = '<div class="ksop-actions ksop-bottom-actions">' +
      (admin ? '<label class="secondary ksop-filebtn">Upload Knitting SOP Master<input type="file" id="ksopUpload" accept=".xlsx,.xls,.csv" class="hidden"></label>' : "") +
      (admin ? '<button class="secondary" id="ksopDownloadMaster">Download Master Excel</button><button class="secondary" id="ksopDownloadExample">Download Example Excel</button><button class="secondary" id="ksopHistoryBtn">Upload History</button><button class="secondary" id="ksopConfigBtn">Workflow / Field Mapping</button>' : "") +
      (edit ? '<button class="primary" id="ksopNew">+ New SOP</button>' : "") +
      '<button class="secondary" id="ksopExport">Export Filtered Excel</button></div>' +
      (admin ? "" : '<p class="z-summary-note">Master Excel upload / replace is Admin only.' + (edit ? " You can create and work on SOP records." : " You can view and search SOP records.") + "</p>");
    root.innerHTML =
      '<div class="dia-summary-heading"><div><span>CIRCULAR KNITTING</span><h2>Knitting SOP</h2><p>Order-wise Technical Reference — previous approved Machine Dia &amp; Stitch Length for new orders. No auto stitch-length calculation.</p></div></div>' +
      '<p id="ksopNotice" class="ksop-notice">' + esc(notice) + "</p>" + dashboardHtml() +
      filtersHtml() +
      (editingUid ? formHtml(editing) : "") +
      '<div class="z-summary-panel"><p><b>' + list.length + " SOP record(s)</b></p>" +
      (list.length ? '<div class="table-scroll"><table class="ksop-table"><thead><tr><th>SOP ID / Status</th><th>Order / Style</th><th>Fabric</th><th>GSM Target / Actual</th><th>M/C Dia</th><th>Stitch Length</th><th>Gauge</th><th>Result</th><th></th></tr></thead><tbody>' +
        list.map(function (r) {
          return "<tr><td><b>" + esc(f(r, "SOP ID") || "—") + "</b><br>" + esc(statusOf(r)) + " · v" + esc(f(r, "Version") || "1.0") + "</td><td>" + esc(f(r, "Sales Order")) + " / " + esc(f(r, "Style Number")) + "</td><td>" + esc(f(r, "Fabric Type")) + "<br><small>" + esc(f(r, "Fabrication")) + "</small></td><td>" + esc(f(r, "Target GSM") || f(r, "GSM Target") || "—") + " / " + esc(f(r, "Actual GSM") || "—") + "</td><td><b>" + esc(f(r, "M/C Dia (inch)") || "—") + "</b></td><td><b>" + esc(f(r, "Stitch Length (mm)") || "—") + "</b></td><td>" + esc(f(r, "Gauge") || "—") + "</td><td>" + esc(f(r, "Production Result") || "—") + '</td><td><button class="secondary" data-ksop-open="' + r.uid + '">Open</button></td></tr>';
        }).join("") + "</tbody></table></div>"
        : '<p class="z-summary-empty">No SOP records yet.' + (admin ? " Upload the Knitting SOP Master Excel, or create a manual entry." : "") + "</p>") + "</div>" +
      detailsHtml(sel) + '<div id="ksopUploadPreview"></div><div id="ksopExtraPanel"></div>' + actionsHtml;
    bind();
  }
  function downloadExcel(rows, name, extraSheets) {
    if (!window.XLSX) { notice = "Excel library not loaded."; render(); return; }
    var wb = window.XLSX.utils.book_new();
    var aoa = [FIELDS].concat(rows.map(function (r) {
      return FIELDS.map(function (k) { return k === "SOP Status" ? statusOf(r) : (f(r, k) == null ? "" : f(r, k)); });
    }));
    window.XLSX.utils.book_append_sheet(wb, window.XLSX.utils.aoa_to_sheet(aoa), "Knitting SOP Master");
    (extraSheets || []).forEach(function (s) { window.XLSX.utils.book_append_sheet(wb, window.XLSX.utils.aoa_to_sheet(s.aoa), s.name); });
    window.XLSX.writeFile(wb, name);
  }
  function parseWorkbook(file) {
    return file.arrayBuffer().then(function (buf) {
      var wb = window.XLSX.read(buf, { type: "array", cellDates: true });
      var sheetName = wb.SheetNames.filter(function (n) { return /sop/i.test(n); })[0] || wb.SheetNames[0];
      var grid = window.XLSX.utils.sheet_to_json(wb.Sheets[sheetName], { header: 1, defval: "", raw: false, dateNF: "yyyy-mm-dd" });
      var hi = grid.findIndex(function (row) { return row.some(function (c) { return norm(c) === "sop id" || norm(c) === "customer name"; }); });
      if (hi < 0) throw new Error("Header row with SOP ID / Customer Name not found.");
      var headers = grid[hi].map(function (h) { return String(h || "").trim(); });
      return { file: file, sheetName: sheetName, headers: headers, rows: grid.slice(hi + 1), headerRow: hi + 1 };
    });
  }
  function validateUpload(p, mapping) {
    var errors = [], warnings = [], records = [], seenId = {}, seenOrder = {};
    p.rows.forEach(function (row, i) {
      var rowNo = p.headerRow + 1 + i;
      if (!row.some(function (c) { return String(c || "").trim() !== ""; })) return;
      var fields = {}, extra = {};
      p.headers.forEach(function (h, ci) {
        if (!h) return;
        var target = mapping[h] || (FIELDS.indexOf(h) >= 0 ? h : "__extra__");
        var v = row[ci] == null ? "" : String(row[ci]).trim();
        if (target === "__extra__") { if (v) extra[h] = v; } else if (v !== "" || fields[target] == null) fields[target] = v;
      });
      if (/example/i.test(fields["SOP ID"] || "") || /example/i.test(fields["SOP Status"] || "")) { warnings.push("Row " + rowNo + ": example row skipped."); return; }
      ["Customer Name","Sales Order","Style Number"].forEach(function (k) { if (!fields[k]) errors.push("Row " + rowNo + ": " + k + " is required."); });
      ["Target GSM","GSM Target","M/C Dia (inch)","Stitch Length (mm)"].forEach(function (k) {
        if (fields[k] && num(fields[k]) == null) warnings.push("Row " + rowNo + ": " + k + " is not numeric ('" + fields[k] + "') — kept as typed, verify before production.");
      });
      var id = norm(fields["SOP ID"]);
      if (id && seenId[id]) errors.push("Row " + rowNo + ": duplicate SOP ID in file (" + fields["SOP ID"] + ").");
      if (id) seenId[id] = rowNo;
      var ok = orderKey(fields);
      if (seenOrder[ok]) warnings.push("Row " + rowNo + ": same Buyer/Order/Item/Style as row " + seenOrder[ok] + " (separate version will be kept).");
      seenOrder[ok] = rowNo;
      records.push({ fields: fields, extra: extra, rowNo: rowNo });
    });
    var existingIds = {}; state.rows.forEach(function (r) { existingIds[norm(f(r, "SOP ID"))] = r; });
    var summary = { total: records.length, insert: 0, update: 0, revision: 0 };
    records.forEach(function (rec) {
      var ex = existingIds[norm(rec.fields["SOP ID"])];
      if (!ex) summary.insert += 1;
      else if (statusOf(ex) === "Approved") summary.revision += 1;
      else summary.update += 1;
    });
    return { errors: errors, warnings: warnings, records: records, summary: summary };
  }
  function showUploadPreview() {
    var p = pendingUpload; if (!p) return;
    var unknown = p.headers.filter(function (h) { return h && FIELDS.indexOf(h) < 0; });
    var mapping = Object.assign({}, state.fieldMappings);
    unknown.forEach(function (h) { if (!mapping[h]) mapping[h] = "__extra__"; });
    p.mapping = mapping;
    var v = validateUpload(p, mapping); p.validation = v;
    var el = $("#ksopUploadPreview");
    el.innerHTML = '<div class="z-summary-panel"><h3>Upload Preview — ' + esc(p.file.name) + " (" + esc(p.sheetName) + ")</h3>" +
      "<p>" + v.summary.total + " record(s): " + v.summary.insert + " new, " + v.summary.update + " update, " + v.summary.revision + " approved → new revision (approved version is never overwritten).</p>" +
      (unknown.length ? "<h4>New columns — Field Mapping</h4>" + unknown.map(function (h) {
        return '<label>' + esc(h) + ' → <select data-ksop-map="' + esc(h) + '"><option value="__extra__">Keep as Extra Field</option>' +
          FIELDS.map(function (k) { return '<option value="' + esc(k) + '"' + (mapping[h] === k ? " selected" : "") + ">" + esc(k) + "</option>"; }).join("") + "</select></label> ";
      }).join("") : "") +
      (v.errors.length ? '<p class="ksop-error"><b>Errors (fix before save):</b><br>' + v.errors.map(esc).join("<br>") + "</p>" : "") +
      (v.warnings.length ? '<p class="ksop-warn"><b>Warnings:</b><br>' + v.warnings.map(esc).join("<br>") + "</p>" : "") +
      '<div class="table-scroll"><table class="ksop-table"><thead><tr><th>Row</th><th>SOP ID</th><th>Order</th><th>Style</th><th>Dia</th><th>SL</th><th>Status</th></tr></thead><tbody>' +
      v.records.slice(0, 50).map(function (r) { return "<tr><td>" + r.rowNo + "</td><td>" + esc(r.fields["SOP ID"]) + "</td><td>" + esc(r.fields["Sales Order"]) + "</td><td>" + esc(r.fields["Style Number"]) + "</td><td>" + esc(r.fields["M/C Dia (inch)"]) + "</td><td>" + esc(r.fields["Stitch Length (mm)"]) + "</td><td>" + esc(r.fields["SOP Status"]) + "</td></tr>"; }).join("") +
      "</tbody></table></div>" +
      '<label>Mode <select id="ksopUploadMode"><option value="merge">Replace / Update (merge by SOP ID)</option><option value="replace">Replace master (non-approved records absent from file are removed; Approved kept)</option></select></label>' +
      '<div class="ksop-actions"><button class="primary" id="ksopApplyUpload" ' + (v.errors.length ? "disabled" : "") + '>Save Upload (backup first)</button><button class="secondary" id="ksopCancelUpload">Cancel</button></div></div>';
    el.querySelectorAll("[data-ksop-map]").forEach(function (sel) {
      sel.addEventListener("change", function () { state.fieldMappings[sel.dataset.ksopMap] = sel.value; showUploadPreview(); });
    });
    var cancel = $("#ksopCancelUpload"); if (cancel) cancel.onclick = function () { pendingUpload = null; render(); };
    var apply = $("#ksopApplyUpload"); if (apply) apply.onclick = applyUpload;
    el.scrollIntoView({ behavior: "smooth", block: "start" });
  }
  async function applyUpload() {
    var p = pendingUpload, v = p.validation, mode = ($("#ksopUploadMode") || {}).value || "merge";
    state.backups.unshift({ at: now(), by: me().name, rows: JSON.parse(JSON.stringify(state.rows)) });
    state.backups = state.backups.slice(0, 2);
    downloadExcel(state.rows, "Knitting-SOP-Backup-" + new Date().toISOString().slice(0, 10) + ".xlsx");
    var byId = {}; state.rows.forEach(function (r) { byId[norm(f(r, "SOP ID"))] = r; });
    var incomingIds = {};
    v.records.forEach(function (rec) {
      var fields = Object.assign({}, rec.fields);
      if (!fields["SOP ID"]) fields["SOP ID"] = "CK-SOP-" + Date.now().toString(36).toUpperCase() + "-" + rec.rowNo;
      if (!fields["SOP Status"]) fields["SOP Status"] = "Draft";
      if (!fields["Version"]) fields["Version"] = "1.0";
      incomingIds[norm(fields["SOP ID"])] = 1;
      var ex = byId[norm(fields["SOP ID"])];
      if (ex && statusOf(ex) !== "Approved") {
        var changes = [];
        FIELDS.forEach(function (k) { if (String(f(ex, k) || "") !== String(fields[k] || "")) changes.push({ field: k, from: f(ex, k), to: fields[k] }); });
        ex.versions = ex.versions || []; ex.versions.unshift({ version: f(ex, "Version"), status: statusOf(ex), at: now(), by: me().name, fields: JSON.parse(JSON.stringify(ex.fields)) });
        ex.fields = Object.assign({}, ex.fields, fields); ex.extra = Object.assign({}, ex.extra, rec.extra);
        ex.updatedAt = now(); hist(ex, "Excel update", p.file.name, changes);
      } else {
        var r = { uid: uid(), fields: fields, extra: rec.extra, history: [], versions: [], attachments: [], createdById: me().id, createdByName: me().name, createdAt: now(), updatedAt: now() };
        if (ex && statusOf(ex) === "Approved") {
          r.fields["Version"] = String((parseFloat(f(ex, "Version")) || 1) + 0.1).replace(/\.0$/, ".1");
          r.fields["SOP Status"] = "Draft";
          r.fields["Previous SOP Reference"] = f(ex, "SOP ID") + " v" + f(ex, "Version");
          hist(r, "Revision created from Excel", "Approved version kept unchanged");
        } else hist(r, "Excel insert", p.file.name);
        state.rows.unshift(r);
      }
      var buyer = String(fields["Customer Name"] || "").trim();
      if (buyer && state.buyers.indexOf(buyer) < 0) state.buyers.push(buyer);
    });
    if (mode === "replace") {
      state.rows = state.rows.filter(function (r) { return incomingIds[norm(f(r, "SOP ID"))] || statusOf(r) === "Approved"; });
    }
    state.uploadHistory.unshift({ file: p.file.name, by: me().name, byId: me().id, at: now(), result: v.summary.total + " records (" + v.summary.insert + " new, " + v.summary.update + " updated, " + v.summary.revision + " revisions), mode " + mode });
    state.uploadHistory = state.uploadHistory.slice(0, 100);
    audit("master-upload", p.file.name + " — " + v.summary.total + " records");
    pendingUpload = null;
    await save("Knitting SOP master uploaded. Backup downloaded + stored.");
  }
  function assignedOk(step) {
    if (isAdmin()) return true;
    var want = step === "review" ? state.config.reviewer : step === "recommend" ? state.config.recommender : step === "approve" ? state.config.approver : "";
    if (!want) return canEdit();
    return norm(want) === norm(me().id) || norm(want) === norm(me().name);
  }
  async function transition(r, to) {
    var step = to === "Under Review" || to === "Correction Required" ? "review" : to === "Recommended" ? "recommend" : to === "Approved" || to === "Rejected" ? "approve" : "";
    if (step && !assignedOk(step)) { notice = "✗ This step is assigned to another user in Workflow configuration."; render(); return; }
    if (to === "Approved") {
      var creator = norm(r.createdById || f(r, "Created By"));
      var self = creator && (creator === norm(me().id) || creator === norm(me().name));
      if (self && !(isAdmin() && state.config.allowSelfApproveOverride)) { notice = "✗ You cannot final-approve your own SOP. Another approver is required (Admin override can be enabled in Workflow configuration)."; render(); return; }
      if (self) audit("self-approve-override", f(r, "SOP ID"));
      r.fields["Approved By"] = me().name; r.fields["Approval Date"] = now().slice(0, 10);
      if (!r.fields["Effective Date"]) r.fields["Effective Date"] = now().slice(0, 10);
    }
    if (to === "Under Review") r.fields["Technical Reviewer"] = me().name;
    if (to === "Recommended") r.fields["Recommended By"] = me().name;
    var from = statusOf(r);
    r.versions = r.versions || []; r.versions.unshift({ version: f(r, "Version"), status: from, at: now(), by: me().name, fields: JSON.parse(JSON.stringify(r.fields)) });
    r.fields["SOP Status"] = to; r.updatedAt = now();
    hist(r, "Status: " + from + " → " + to, "");
    audit("workflow", f(r, "SOP ID") + " " + from + " → " + to);
    await save(f(r, "SOP ID") + " is now " + to + ".");
  }
  function bind() {
    var root = $("#knittingSop"); if (!root) return;
    root.querySelectorAll("[data-ksop-open]").forEach(function (b) { b.onclick = function () { selectedUid = b.dataset.ksopOpen; editingUid = ""; render(); var d = $("#ksopDetails"); if (d) d.scrollIntoView({ behavior: "smooth" }); }; });
    root.querySelectorAll("[data-ksop-edit]").forEach(function (b) { b.onclick = function () { editingUid = b.dataset.ksopEdit; render(); }; });
    root.querySelectorAll("[data-ksop-flow]").forEach(function (b) { b.onclick = function () { var r = state.rows.filter(function (x) { return x.uid === b.dataset.uid; })[0]; if (r) transition(r, b.dataset.ksopFlow); }; });
    root.querySelectorAll("[data-ksop-revision]").forEach(function (b) { b.onclick = async function () {
      var ex = state.rows.filter(function (x) { return x.uid === b.dataset.ksopRevision; })[0]; if (!ex) return;
      var r = JSON.parse(JSON.stringify(ex)); r.uid = uid(); r.history = []; r.createdById = me().id; r.createdByName = me().name; r.createdAt = now(); r.updatedAt = now();
      r.fields["Version"] = String(Math.round(((parseFloat(f(ex, "Version")) || 1) + 0.1) * 10) / 10);
      r.fields["SOP Status"] = "Draft"; r.fields["Previous SOP Reference"] = f(ex, "SOP ID") + " v" + f(ex, "Version");
      r.fields["Approved By"] = ""; r.fields["Approval Date"] = "";
      hist(r, "Revision created", "Approved version remains official until this revision is approved");
      state.rows.unshift(r); selectedUid = r.uid; editingUid = r.uid;
      await save("Revision draft created. Approved version unchanged.");
    }; });
    root.querySelectorAll("[data-ksop-similar]").forEach(function (b) { b.onclick = function () { selectedUid = b.dataset.ksopSimilar; render(); }; });
    root.querySelectorAll("[data-ksop-close]").forEach(function (b) { b.onclick = function () { selectedUid = ""; render(); }; });
    var q = $("#ksopQ"); if (q) q.oninput = function () { filters.q = q.value; var pos = q.selectionStart; render(); var nq = $("#ksopQ"); nq.focus(); nq.setSelectionRange(pos, pos); };
    root.querySelectorAll("[data-ksop-openfilter]").forEach(function (b) { b.onclick = function () { openFilter = openFilter === b.dataset.ksopOpenfilter ? "" : b.dataset.ksopOpenfilter; filterSearch = ""; render(); var fs = $("#ksopFilterSearch"); if (fs) fs.focus(); }; });
    root.querySelectorAll("[data-ksop-unchip]").forEach(function (b) { b.onclick = function () { delete filters[b.dataset.ksopUnchip]; render(); }; });
    var fsearch = $("#ksopFilterSearch");
    if (fsearch) fsearch.oninput = function () { filterSearch = fsearch.value; var pos = fsearch.selectionStart; render(); var n = $("#ksopFilterSearch"); if (n) { n.focus(); n.setSelectionRange(pos, pos); } };
    root.querySelectorAll("[data-ksop-fval]").forEach(function (cb) { cb.onchange = function () {
      var k = openFilter, all = filterValues(k), sel = (filters[k] && filters[k].length) ? filters[k].slice() : all.slice();
      var v = cb.dataset.ksopFval;
      if (cb.checked) { if (sel.map(norm).indexOf(norm(v)) < 0) sel.push(v); }
      else sel = sel.filter(function (x) { return norm(x) !== norm(v); });
      if (sel.length >= all.length) delete filters[k]; else filters[k] = sel;
      render();
    }; });
    var fall = $("#ksopFilterAll"); if (fall) fall.onclick = function () {
      var k = openFilter, q = norm(filterSearch);
      if (!q) delete filters[k];
      else { var sel = (filters[k] || []).slice(); filterValues(k).forEach(function (v) { if (norm(v).indexOf(q) >= 0 && sel.map(norm).indexOf(norm(v)) < 0) sel.push(v); }); filters[k] = sel; }
      render();
    };
    var fclear = $("#ksopFilterClear"); if (fclear) fclear.onclick = function () { delete filters[openFilter]; render(); };
    var fok = $("#ksopFilterOk"); if (fok) fok.onclick = function () { openFilter = ""; filterSearch = ""; render(); };
    var clear = $("#ksopClearFilters"); if (clear) clear.onclick = function () { filters = {}; openFilter = ""; filterSearch = ""; render(); };
    var up = $("#ksopUpload"); if (up) up.onchange = async function () {
      if (!up.files[0]) return;
      try { pendingUpload = await parseWorkbook(up.files[0]); showUploadPreview(); }
      catch (e) { notice = "✗ Could not read Excel: " + e.message; render(); }
    };
    var dm = $("#ksopDownloadMaster"); if (dm) dm.onclick = function () { downloadExcel(state.rows, "Knitting_SOP_Master.xlsx"); };
    var de = $("#ksopDownloadExample"); if (de) de.onclick = function () {
      downloadExcel([], "Knitting_SOP_Master_Example.xlsx", [
        { name: "Field Guide", aoa: [["Field / Column","Purpose / Instruction","Required?"]].concat(FIELDS.map(function (k) { return [k, "Enter exact information from the order or verified technical record. Do not guess.", ["Customer Name","Sales Order","Style Number"].indexOf(k) >= 0 ? "Yes" : "As applicable"]; })) },
        { name: "Dropdown Lists", aoa: [["SOP Status","Machine Type","Deletion Indicator","Production Result","Unit"],["Draft","Single Jersey","Yes","Pending","KG"],["Submitted","Rib","No","Successful","Meter"],["Under Review","Interlock","","Unsuccessful","Yard"],["Correction Required","Fleece","","Under Review","Pcs"],["Recommended","Jacquard","","",""],["Pending Approval","Other","","",""],["Approved","","","",""],["Rejected","","","",""],["Archived","","","",""]] },
      ]);
    };
    var ex2 = $("#ksopExport"); if (ex2) ex2.onclick = function () { downloadExcel(filtered(), "Knitting_SOP_Export.xlsx"); };
    var nw = $("#ksopNew"); if (nw) nw.onclick = function () { editingUid = "new"; selectedUid = ""; render(); };
    var hb = $("#ksopHistoryBtn"); if (hb) hb.onclick = function () {
      $("#ksopExtraPanel").innerHTML = '<div class="z-summary-panel"><h3>Upload History</h3><ul>' +
        (state.uploadHistory.map(function (h) { return "<li>" + esc(h.file) + " — " + esc(h.by) + ", " + esc(String(h.at).slice(0, 16).replace("T", " ")) + " · " + esc(h.result) + "</li>"; }).join("") || "<li>No uploads yet.</li>") +
        "</ul><h3>Backups</h3><ul>" + (state.backups.map(function (b, i) { return "<li>" + esc(String(b.at).slice(0, 16).replace("T", " ")) + " by " + esc(b.by) + " (" + (b.rows || []).length + ' records) <button class="secondary" data-ksop-backup="' + i + '">Download</button></li>'; }).join("") || "<li>None.</li>") + "</ul></div>";
      root.querySelectorAll("[data-ksop-backup]").forEach(function (b) { b.onclick = function () { downloadExcel(state.backups[Number(b.dataset.ksopBackup)].rows || [], "Knitting-SOP-Backup.xlsx"); }; });
    };
    var cb = $("#ksopConfigBtn"); if (cb) cb.onclick = function () {
      var c = state.config;
      $("#ksopExtraPanel").innerHTML = '<div class="z-summary-panel"><h3>Workflow / Field Mapping Configuration (Admin)</h3>' +
        '<div class="ksop-formgrid"><label>Technical Reviewer (Name or Employee ID)<input id="ksopCfgReviewer" value="' + esc(c.reviewer) + '"></label>' +
        '<label>Recommender (e.g. Faisal Sir)<input id="ksopCfgRecommender" value="' + esc(c.recommender) + '"></label>' +
        '<label>Final Approver (AGM / GM)<input id="ksopCfgApprover" value="' + esc(c.approver) + '"></label>' +
        '<label><input type="checkbox" id="ksopCfgOverride" ' + (c.allowSelfApproveOverride ? "checked" : "") + '> Allow Admin self-approve override (audit-logged)</label></div>' +
        "<p>Saved field mappings: " + esc(JSON.stringify(state.fieldMappings)) + '</p><button class="primary" id="ksopCfgSave">Save Configuration</button></div>';
      $("#ksopCfgSave").onclick = async function () {
        state.config = { reviewer: $("#ksopCfgReviewer").value.trim(), recommender: $("#ksopCfgRecommender").value.trim(), approver: $("#ksopCfgApprover").value.trim(), allowSelfApproveOverride: $("#ksopCfgOverride").checked };
        audit("workflow-config", JSON.stringify(state.config)); await save("Workflow configuration saved.");
      };
    };
    var attach = $("#ksopAttach"); if (attach) attach.onchange = async function () {
      var r = state.rows.filter(function (x) { return x.uid === selectedUid; })[0]; if (!r || !attach.files[0]) return;
      r.attachments = r.attachments || []; r.attachments.push({ name: attach.files[0].name, size: attach.files[0].size, at: now(), by: me().name });
      hist(r, "Attachment name added", attach.files[0].name); await save("Attachment name recorded (content not stored).");
    };
    var form = $("#ksopEntryForm");
    if (form) {
      $("#ksopFormCancel").onclick = function () { editingUid = ""; render(); };
      $("#ksopCheckSimilar").onclick = function () {
        var fd = new FormData(form), target = {};
        FIELDS.forEach(function (k) { target[k] = fd.get(k) || ""; });
        var prev = similar(target, editingUid === "new" ? "" : editingUid);
        var newGsm = num(target["Target GSM"]) || num(target["GSM Target"]);
        $("#ksopFormSimilar").innerHTML = "<h4>Previous Similar Orders — GSM Comparison</h4><p>New Target GSM: <b>" + esc(newGsm == null ? "—" : newGsm) + "</b>. Previous Dia/Stitch Length are reference only; enter the new setting yourself — nothing is auto-calculated.</p>" + similarHtml(prev, target);
        bind();
      };
      form.onsubmit = async function (ev) {
        ev.preventDefault();
        var fd = new FormData(form), fields = {}, extra = {};
        FIELDS.forEach(function (k) { fields[k] = String(fd.get(k) || "").trim(); });
        ["Machine Brand / Model","Actual Machine Dia","Actual Stitch Length"].forEach(function (k) { var v = String(fd.get(k) || "").trim(); if (v) extra[k] = v; });
        if (!fields["Customer Name"] || !fields["Sales Order"] || !fields["Style Number"]) { notice = "✗ Customer Name, Sales Order and Style Number are required. Nothing was saved."; render(); return; }
        if (editingUid === "new") {
          if (!fields["SOP ID"]) fields["SOP ID"] = "CK-SOP-" + new Date().getFullYear() + "-" + String(state.rows.length + 1).padStart(4, "0");
          if (state.rows.some(function (r) { return norm(f(r, "SOP ID")) === norm(fields["SOP ID"]); })) { notice = "✗ SOP ID already exists. Nothing was saved."; render(); return; }
          fields["Version"] = fields["Version"] || "1.0";
          if (!fields["Created By"]) fields["Created By"] = me().name;
          var r = { uid: uid(), fields: fields, extra: extra, history: [], versions: [], attachments: [], createdById: me().id, createdByName: me().name, createdAt: now(), updatedAt: now() };
          hist(r, "Manual entry created", ""); state.rows.unshift(r); selectedUid = r.uid;
          audit("manual-create", fields["SOP ID"]);
        } else {
          var ex = state.rows.filter(function (x) { return x.uid === editingUid; })[0];
          if (!ex) return;
          if (statusOf(ex) === "Approved") { notice = "✗ Approved SOP cannot be edited directly — create a Revision."; render(); return; }
          var changes = [];
          FIELDS.forEach(function (k) { if (String(f(ex, k) || "") !== fields[k]) changes.push({ field: k, from: f(ex, k), to: fields[k] }); });
          ex.versions = ex.versions || []; ex.versions.unshift({ version: f(ex, "Version"), status: statusOf(ex), at: now(), by: me().name, fields: JSON.parse(JSON.stringify(ex.fields)) });
          ex.fields = fields; ex.extra = Object.assign({}, ex.extra, extra); ex.updatedAt = now();
          hist(ex, "Edited / actual result updated", "", changes); selectedUid = ex.uid;
          audit("manual-edit", fields["SOP ID"]);
        }
        var buyer = fields["Customer Name"]; if (buyer && state.buyers.indexOf(buyer) < 0) state.buyers.push(buyer);
        editingUid = "";
        await save("SOP saved.");
      };
    }
  }
  function injectCss() {
    if ($("#ksopCss")) return;
    var st = document.createElement("style"); st.id = "ksopCss";
    st.textContent = ".ksop-cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;margin:12px 0}.ksop-card{background:var(--panel,#fff);border:1px solid #d9e2ec;border-radius:12px;padding:12px}.ksop-card span{display:block;font-size:12px;color:#5b6b7c}.ksop-card b{font-size:24px}.ksop-actions{display:flex;flex-wrap:wrap;gap:8px;margin:12px 0}.ksop-filebtn{display:inline-flex;align-items:center;cursor:pointer}.ksop-tabs{display:flex;flex-wrap:wrap;gap:6px;margin:10px 0}.ksop-tabs button{padding:7px 12px;border-radius:999px;border:1px solid #cbd5e1;background:#fff;cursor:pointer}.ksop-tabs button.active{background:#0f766e;color:#fff}.ksop-filters{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:8px;margin:10px 0}.ksop-filters input,.ksop-formgrid input,.ksop-formgrid select{width:100%;padding:8px;border:1px solid #cbd5e1;border-radius:8px}.ksop-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:8px}.ksop-field{background:#f8fafc;border-radius:8px;padding:8px}.ksop-field span{display:block;font-size:11px;color:#64748b}.ksop-formgrid{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:10px}.ksop-formgrid label{font-size:12px;display:block}.ksop-table{width:100%;border-collapse:collapse}.ksop-table th,.ksop-table td{border-bottom:1px solid #e2e8f0;padding:8px;text-align:left;vertical-align:top}.ksop-key{display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:10px;margin:10px 0}.ksop-key div{background:#ecfdf5;border:1px solid #6ee7b7;border-radius:12px;padding:12px}.ksop-key span{display:block;font-size:12px}.ksop-key b{font-size:22px}.ksop-notice{font-weight:600}.ksop-filterbtn.active{background:#0f766e;color:#fff}.ksop-filtermenu{border:1px solid #cbd5e1;border-radius:12px;padding:12px;margin:8px 0;background:var(--panel,#fff);max-width:420px}.ksop-filtermenu input[type=text],.ksop-filtermenu>input{width:100%;padding:8px;border:1px solid #cbd5e1;border-radius:8px;margin:8px 0}.ksop-filtervals{max-height:220px;overflow:auto;display:grid;gap:4px}.ksop-filtervals label{display:flex;gap:8px;align-items:center}.ksop-chips{display:flex;flex-wrap:wrap;gap:6px;margin:6px 0}.ksop-chip{background:#ecfdf5;border:1px solid #6ee7b7;border-radius:999px;padding:3px 10px;font-size:12px}.ksop-chip button{border:0;background:none;cursor:pointer;font-weight:700}.ksop-bottom-actions{margin-top:16px}.ksop-error{color:#b91c1c}.ksop-warn{color:#92400e}";
    document.head.appendChild(st);
  }
  function init() {
    injectCss();
    document.addEventListener("click", function (e) {
      var b = e.target.closest && e.target.closest('[data-view="knittingSop"]');
      if (b) setTimeout(function () { load(true); }, 50);
    });
    var root = $("#knittingSop");
    if (root && root.classList.contains("active")) load(true);
    window.__ksop = { load: load, render: render, _state: function () { return state; }, _setState: function (s, a) { state = normalizeState(s); access = a || access; loaded = true; render(); }, matchScore: matchScore, validateUpload: validateUpload, FIELDS: FIELDS };
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
})();
