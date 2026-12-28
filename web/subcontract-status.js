/* ZBOM Subcontract Status — outside-knitting yarn status.
   Shared identical file: web/subcontract-status.js + desktop copy.
   Admin uploads the dated master sheet (A:AC, e.g. "19.12.26").
   AE (GROUP) / AF (FABRIC TYPE) / AG (FABRICATION) are looked up
   from the Fabric Material Code master by column T Fabric Code.
   Summary is the factory-wise Balance (column Q) by GROUP code,
   laid out exactly like the user's "<date> Sum" sheet; a new
   factory name in the upload appears in the summary automatically.
   Download / print of the summary is Admin only. */
(function () {
  "use strict";
  var HEADERS = ["Factory Name","Buyer","Order No","Item","PR.NO","PO.NO","M/C Dia, F/Dia, ","Yarn Code","Yarn Count","Lot","Order Qty","Today Yarn Delivery","Total Yarn Delivery","Total Yarn Return","Today Fabrics Receive","Total Fabric Receive","Balance","Last Fab-Receive Date","Yarn deli- date","Fabric Code","Material Description","GSM,S/L&Colour","Running M/C No","Balance","G.S.M","KC Date","A.Qty","Rate","Remarks"];
  // Summary columns C..M: GROUP code (Sum sheet row 4) + label (row 5).
  var CATEGORIES = [["160001","S/J"],["160002","L/S/J"],["160003","RIB"],["160004","L/RIB"],["160005","Design Rib"],["160006","Interlock"],["160007","L/Interlock"],["160009","PIQUE"],["160010","L/PIQUE"],["160011","JACQUARD"],["160012","FLEECE"]];
  // Sum sheet column widths A..N (Excel units, from the user's file).
  var SUM_WIDTHS = [6.140625,22.7109375,7,7.5703125,7,7.85546875,12.5703125,11.140625,12.85546875,8.7109375,10.42578125,12.85546875,9.28515625,7.7109375];
  var state = null, access = null, loaded = false, notice = "", pending = null, query = "";
  function $(s, r) { return (r || document).querySelector(s); }
  function esc(v) { return String(v == null ? "" : v).replace(/[&<>\"']/g, function (c) { return {"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]; }); }
  function norm(v) { return String(v == null ? "" : v).trim().toLowerCase().replace(/\s+/g, " "); }
  function num(v) { var n = parseFloat(String(v == null ? "" : v).replace(/,/g, "")); return isFinite(n) ? n : 0; }
  function fmt2(v) { return num(v).toFixed(2); }
  // Detail-table screen formatting (user rule 2026-12-20): Balance
  // columns (Q and X) show integer only, nothing after the point
  // (48.13 -> 48, 2.0 -> 2); other qty columns drop float artifacts
  // (1516.3000000000002 -> 1516.3). Display only — stored/downloaded
  // values stay exactly as uploaded; summary is already 0-decimal.
  var QTY_COLS = { 10: 1, 11: 1, 12: 1, 13: 1, 14: 1, 15: 1, 26: 1, 27: 1 };
  function fmtDetailCell(v, ci) {
    if (v === "" || v == null) return "";
    var isNum = typeof v === "number" || /^-?[\d,]+(\.\d+)?$/.test(String(v).trim());
    if (!isNum) return v;
    if (ci === 16 || ci === 23) return String(Math.round(num(v)) + 0); // +0 kills -0
    if (QTY_COLS[ci]) return String(Math.round(num(v) * 100) / 100 + 0);
    return v;
  }
  function me() { var a = (access && access.access) || access || {}; return { id: String(a.employeeId || a.username || ""), name: String(a.fullName || a.username || a.employeeId || "User"), role: String(a.role || "") }; }
  function isAdmin() { return ["admin","main_admin","company_admin"].indexOf(me().role) >= 0; }
  function emptyState() { return { rows: [], meta: {}, uploadHistory: [] }; }
  function normalizeState(s) {
    if (!s || !Array.isArray(s.rows) || !s.rows.length) {
      var seed = window.__SUBCONTRACT_SEED__;
      if (seed && Array.isArray(seed.rows) && seed.rows.length) return JSON.parse(JSON.stringify(seed));
      return emptyState();
    }
    return { rows: s.rows, meta: s.meta || {}, uploadHistory: s.uploadHistory || [] };
  }
  function balanceOf(r) {
    var cells = r.cells || [];
    if (cells[16] !== "" && cells[16] != null) return num(cells[16]);
    return num(cells[12]) - num(cells[15]) - num(cells[13]); // M - P - N
  }
  // Factory-wise summary: every factory in the data (new names add
  // automatically), sorted by Total Balance descending (highest
  // first, user rule 2026-12-20; ties alphabetical), Balance by GROUP.
  // Screen, print and download all use this order; SL renumbers 1..N.
  function summarize(rows) {
    var byFactory = {}, order = [], outside = 0;
    var catIndex = {};
    CATEGORIES.forEach(function (c, i) { catIndex[c[0]] = i; });
    (rows || []).forEach(function (r) {
      var factory = String((r.cells || [])[0] || "").trim();
      if (!factory) return;
      var key = norm(factory);
      if (!byFactory[key]) { byFactory[key] = { name: factory, values: CATEGORIES.map(function () { return 0; }) }; order.push(key); }
      var idx = catIndex[String(r.ae || "").trim()];
      if (idx == null) { outside += balanceOf(r); return; }
      byFactory[key].values[idx] += balanceOf(r);
    });
    var factories = order.map(function (k) { return byFactory[k]; })
      .sort(function (a, b) {
        var ta = a.values.reduce(function (s, v) { return s + v; }, 0);
        var tb = b.values.reduce(function (s, v) { return s + v; }, 0);
        if (tb !== ta) return tb - ta;
        return a.name.localeCompare(b.name, undefined, { sensitivity: "base" });
      });
    var totals = CATEGORIES.map(function (_, i) { return factories.reduce(function (s, f) { return s + f.values[i]; }, 0); });
    return { factories: factories, totals: totals, grand: totals.reduce(function (s, v) { return s + v; }, 0), outside: outside };
  }
  function sheetDateLabel() {
    var name = String((state.meta || {}).sheetName || "").trim();
    if (/^\d{1,2}\.\d{1,2}\.\d{2,4}$/.test(name)) return name;
    var d = String((state.meta || {}).date || "").slice(0, 10);
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d);
    if (m) return m[3] + "." + m[2] + "." + m[1].slice(2);
    var now = new Date();
    return String(now.getDate()).padStart(2, "0") + "." + String(now.getMonth() + 1).padStart(2, "0") + "." + String(now.getFullYear()).slice(2);
  }
  function summaryAoa() {
    var sum = summarize(state.rows);
    var aoa = [["Sub Contact Status " + (2000 + Number(sheetDateLabel().slice(-2)))],
      ["Factory wise Summary"], ["Knitting Department"],
      ["", ""].concat(CATEGORIES.map(function (c) { return Number(c[0]); })),
      ["SL no", "Factory Name"].concat(CATEGORIES.map(function (c) { return c[1]; }), ["Total"])];
    sum.factories.forEach(function (f, i) {
      aoa.push([i + 1, f.name].concat(f.values, [f.values.reduce(function (s, v) { return s + v; }, 0)]));
    });
    aoa.push(["Total", ""].concat(sum.totals, [sum.grand]));
    return aoa;
  }
  function summaryHtml() {
    var aoa = summaryAoa();
    var sum = summarize(state.rows);
    // Screen (user 2026-12-28): GROUP codes 160001..160012 do NOT show
    // in the software — they only work as the lookup link (AE). In
    // their place the group-wise total Balance shows in Ton. Print
    // keeps the exact Sum sheet (title + code row), download unchanged.
    // Columns are narrower (% widths) so every column is visible
    // without sideways scrolling at normal window width.
    var widths = [4, 16].concat(CATEGORIES.map(function () { return 6.7; }), [5.8]);
    var cols = widths.map(function (w) { return '<col style="width:' + w + '%">'; }).join("");
    var ton = function (v) { return (num(v) / 1000).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }); };
    var groupTotalRow = '<tr class="scs-grouptotal"><td colspan="2">Group Total (Ton)</td>' +
      sum.totals.map(function (v) { return "<td>" + ton(v) + "</td>"; }).join("") +
      "<td>" + ton(sum.grand) + "</td></tr>";
    var body = aoa.map(function (row, ri) {
      if (ri < 3) return '<tr class="scs-title"><td colspan="14">' + esc(row[0]) + "</td></tr>";
      var cells = row.map(function (v, ci) {
        if (ri === aoa.length - 1 && ci === 1) return ""; // Total merges A:B
        var cls = ri === 3 ? "scs-code" : ri === 4 ? "scs-head" : ri === aoa.length - 1 ? "scs-total" : ci === 13 ? "scs-rowtotal" : ci === 1 ? "scs-factory" : ci === 0 ? "scs-sl" : "scs-num";
        var text = ri >= 5 && ci >= 2 ? num(v).toFixed(0) : v; // Sum sheet number format is 0 (no decimals)
        if (ri >= 5 && ri < aoa.length - 1 && ci >= 2) cls += num(v) === 0 ? " scs-zero" : num(v) < 0 ? " scs-neg" : "";
        var span = ri === aoa.length - 1 && ci === 0 ? ' colspan="2"' : "";
        var title = ci === 1 && ri >= 5 && ri < aoa.length - 1 ? ' title="' + esc(text) + '"' : "";
        return '<td class="' + cls + '"' + span + title + ">" + esc(text) + "</td>";
      }).join("");
      var trCls = ri === 3 ? ' class="scs-coderow"' : "";
      return "<tr" + trCls + ">" + cells + (ri === 3 ? "" : "") + "</tr>" + (ri === 3 ? groupTotalRow : "");
    }).join("");
    return '<div class="scs-sheetwrap"><table class="scs-sheet"><colgroup>' + cols + "</colgroup><tbody>" + body + "</tbody></table></div>";
  }
  function fmt0(v) { return Math.round(num(v)).toLocaleString("en-US"); }
  // Screen-only KPI cards (not part of the print/download sheet).
  function kpiHtml(sum) {
    var top = CATEGORIES.map(function (c, i) { return { label: c[1], value: sum.totals[i] }; })
      .sort(function (a, b) { return b.value - a.value; })[0] || { label: "—", value: 0 };
    var active = sum.factories.filter(function (f) { return f.values.some(function (v) { return v !== 0; }); }).length;
    return '<div class="scs-kpis">' +
      '<article class="scs-kpi scs-kpi-main"><small>Total Subcontract Yarn Balance</small><strong>' + fmt0(sum.grand) + '</strong><span>Outside knitting · ' + esc(sheetDateLabel()) + "</span></article>" +
      '<article class="scs-kpi"><small>Factories</small><strong>' + sum.factories.length + '</strong><span>' + active + " with balance</span></article>" +
      '<article class="scs-kpi"><small>Highest Category</small><strong>' + esc(top.label) + '</strong><span>' + fmt0(top.value) + " balance</span></article>" +
      "</div>";
  }
  function detailHtml() {
    var q = norm(query);
    var rows = state.rows.filter(function (r) {
      if (!q) return true;
      return norm((r.cells || []).join(" ") + " " + r.ae + " " + r.af + " " + r.ag).indexOf(q) >= 0;
    });
    var head = HEADERS.concat(["AE · GROUP", "AF · FABRIC TYPE", "AG · FABRICATION"])
      .map(function (h) { return "<th>" + esc(h) + "</th>"; }).join("");
    var body = rows.map(function (r) {
      return "<tr>" + (r.cells || []).map(function (v, ci) { return "<td>" + esc(fmtDetailCell(v, ci)) + "</td>"; }).join("") +
        "<td>" + esc(r.ae) + "</td><td>" + esc(r.af) + "</td><td>" + esc(r.ag) + "</td></tr>";
    }).join("");
    // Filtered Balance total beside the heading (user rule 2026-12-20):
    // searching shows that search's total Balance qty, integer; with no
    // search it is the grand total. Recomputed on every render, and the
    // search input re-renders on each keystroke, so it updates live.
    var filteredBalance = rows.reduce(function (s, r) { return s + balanceOf(r); }, 0);
    return '<div class="scs-detail scs-card"><div class="scs-cardhead scs-detailhead"><h3>Subcontract Details</h3>' +
      '<span class="scs-detail-total" id="scsDetailTotal">Balance Qty: ' + fmt0(filteredBalance) + "</span>" +
      '<input id="scsSearch" class="scs-search" placeholder="Search factory, buyer, order, fabric code…" value="' + esc(query) + '"></div>' +
      '<div class="table-scroll scs-scroll"><table class="scs-detailtable"><thead><tr>' + head + "</tr></thead><tbody>" + body + "</tbody></table></div></div>";
  }
  function render() {
    var root = $("#subcontractStatus"); if (!root || !state) return;
    var admin = isAdmin();
    var sum = summarize(state.rows);
    // Admin actions live at the very bottom of the page (user rule
    // 2026-12-20), Admin only; notice + upload preview sit with them
    // so feedback is visible where the Admin clicked.
    var adminBlock =
      '<p id="scsNotice" class="scs-notice">' + esc(notice) + "</p>" +
      '<div id="scsPreview"></div>' +
      (admin
        ? '<div class="scs-actions scs-actions-bottom">' +
          '<label class="secondary scs-filebtn">Upload Subcontract Master<input type="file" id="scsUpload" accept=".xlsx,.xls" class="hidden"></label>' +
          '<button class="secondary" id="scsDownload">Download Summary Excel</button><button class="secondary" id="scsPrint">Print Summary</button>' +
          "</div>"
        : '<p class="z-summary-note">Master upload, download and print are Admin only. You can view the summary and details.</p>');
    root.innerHTML =
      '<div class="dia-summary-heading"><div><span>CIRCULAR KNITTING</span><h2>Subcontract Status</h2>' +
      "<p>Outside knitting yarn status — factory-wise Balance summary. AE / AF / AG come from the Fabric Material Code master by Fabric Code (column T).</p></div></div>" +
      (state.rows.length ? kpiHtml(sum) + '<div class="scs-card"><div class="scs-cardhead"><h3>Factory-wise Summary</h3><span>' + esc(sheetDateLabel()) + '</span></div><div id="scsPrintArea">' + summaryHtml() + "</div></div>" +
        (Math.abs(sum.outside) > 0.005 ? '<p class="scs-warn">Balance outside the summary GROUP codes: ' + fmt2(sum.outside) + " — check AE / Fabric Code for those records.</p>" : "") +
        detailHtml()
        : '<p class="z-summary-empty">No Subcontract Status data yet. Admin: upload the dated master sheet (A:AC) to build the summary.</p>') +
      adminBlock;
    bind();
  }
  async function load(force) {
    if (loaded && !force) { render(); return; }
    try { access = await window.erp.getAccessState(); } catch (e) { access = null; }
    try {
      var res = await window.erp.getSubcontractStatusState();
      if (res && res.ok) state = normalizeState(res.payload);
      else { state = normalizeState(null); notice = (res && res.message) || ""; }
    } catch (e) { state = normalizeState(null); notice = "Subcontract Status could not be loaded: " + e.message; }
    loaded = true; render();
  }
  function parseWorkbook(file) {
    return file.arrayBuffer().then(function (buf) {
      if (!window.XLSX) throw new Error("Excel library not loaded.");
      var wb = window.XLSX.read(buf, { type: "array", cellDates: true });
      var names = wb.SheetNames || [];
      var sheetName = names.filter(function (n) { return /^\d{1,2}\.\d{1,2}\.\d{2,4}$/.test(String(n).trim()); })[0]
        || names.filter(function (n) { return !/sum/i.test(n); })[0] || names[0];
      var grid = window.XLSX.utils.sheet_to_json(wb.Sheets[sheetName], { header: 1, defval: "", raw: true });
      var headerRow = -1;
      for (var i = 0; i < Math.min(grid.length, 10); i++) {
        if (norm((grid[i] || [])[0]) === "factory name") { headerRow = i; break; }
      }
      if (headerRow < 0) throw new Error('Header row not found — column A must start with "Factory Name" (sheet like 19.12.26, A:AC).');
      var date = "";
      // Date cell B1 of the master sheet, else the sheet name date.
      var b1 = (grid[0] || [])[1];
      if (b1 instanceof Date && !isNaN(b1)) date = b1.toISOString().slice(0, 10);
      var rows = [], errors = [];
      for (var r = headerRow + 1; r < grid.length; r++) {
        var raw = grid[r] || [];
        var cells = [];
        for (var c = 0; c < 29; c++) {
          var v = raw[c];
          if (v instanceof Date && !isNaN(v)) v = v.toISOString().slice(0, 10);
          cells.push(v == null ? "" : v);
        }
        if (!cells.some(function (v) { return String(v).trim() !== ""; })) continue;
        if (!String(cells[0]).trim()) { errors.push("Row " + (r + 1) + ": Factory Name is blank — skipped."); continue; }
        rows.push({ cells: cells,
          ae: String(raw[30] == null ? "" : raw[30]).trim(),
          af: String(raw[31] == null ? "" : raw[31]).trim(),
          ag: String(raw[32] == null ? "" : raw[32]).trim() });
      }
      if (!rows.length) throw new Error("No data records found below the header row.");
      return { sheetName: sheetName, date: date, rows: rows, errors: errors, fileName: file.name };
    });
  }
  async function applyLookup(parsed) {
    var codes = [];
    var seen = {};
    parsed.rows.forEach(function (r) {
      var code = String(r.cells[19] == null ? "" : r.cells[19]).trim();
      if (code && !seen[code]) { seen[code] = 1; codes.push(code); }
    });
    var found = {};
    if (codes.length && window.erp.lookupSubcontractFabricCodes) {
      var res = await window.erp.lookupSubcontractFabricCodes(codes);
      if (res && res.ok) found = res.map || {};
      else parsed.errors.push("Fabric Material Code lookup failed: " + ((res && res.message) || "unknown") + " — AE/AF/AG kept from the file where present.");
    }
    var unmatched = [];
    parsed.rows.forEach(function (r) {
      var code = String(r.cells[19] == null ? "" : r.cells[19]).trim();
      var hit = code ? found[code] : null;
      if (hit) { r.ae = hit.ae; r.af = hit.af; r.ag = hit.ag; }
      else if (code && !r.ae) unmatched.push(code);
    });
    parsed.unmatched = Array.from(new Set(unmatched));
    return parsed;
  }
  function showPreview() {
    var box = $("#scsPreview"); if (!box || !pending) return;
    var sum = summarize(pending.rows);
    box.innerHTML = '<div class="z-summary-panel"><h3>Upload Preview — nothing is saved yet</h3>' +
      "<p>Sheet <b>" + esc(pending.sheetName) + "</b> · " + pending.rows.length + " record(s) · " +
      sum.factories.length + " factor" + (sum.factories.length === 1 ? "y" : "ies") +
      " · Summary Balance total <b>" + fmt2(sum.grand) + "</b></p>" +
      (pending.unmatched && pending.unmatched.length
        ? '<p class="scs-warn">Fabric Code not found in Fabric Material Code master (' + pending.unmatched.length + "): " +
          esc(pending.unmatched.slice(0, 20).join(", ")) + (pending.unmatched.length > 20 ? "…" : "") +
          " — those records stay out of the GROUP summary until the code is added to the master.</p>" : "") +
      (pending.errors.length ? '<p class="scs-warn">' + pending.errors.map(esc).join("<br>") + "</p>" : "") +
      '<div class="scs-actions"><button class="primary" id="scsSave">Save Master</button>' +
      '<button class="secondary" id="scsCancel">Cancel</button></div></div>';
    $("#scsCancel").onclick = function () { pending = null; notice = "Upload cancelled — nothing was changed."; render(); };
    $("#scsSave").onclick = async function () {
      var next = { rows: pending.rows,
        meta: { sheetName: pending.sheetName, date: pending.date, sourceFilename: pending.fileName,
          uploadedAt: new Date().toISOString(), uploadedBy: me().name },
        uploadHistory: [{ file: pending.fileName, sheet: pending.sheetName, by: me().name, at: new Date().toISOString(), records: pending.rows.length }]
          .concat(state.uploadHistory || []).slice(0, 20) };
      notice = "Saving…"; render();
      try {
        var res = await window.erp.saveSubcontractStatusState({ payload: next, sourceFilename: pending.fileName });
        if (res && res.ok) { state = next; pending = null; notice = "✓ Saved OK — Subcontract Status master updated." + (res.message ? " " + res.message : ""); }
        else notice = "✗ Nothing was saved — " + ((res && res.message) || "save failed");
      } catch (e) { notice = "✗ Nothing was saved — " + e.message; }
      render();
    };
  }
  // Exact Sum-sheet styling for the downloaded workbook (JSZip post-process).
  var SUM_STYLES_XML =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
    '<numFmts count="0"/>' +
    '<fonts count="3">' +
    '<font><sz val="11"/><color theme="1"/><name val="Calibri"/><family val="2"/><scheme val="minor"/></font>' +
    '<font><b/><sz val="11"/><color theme="0"/><name val="Calibri"/><family val="2"/><scheme val="minor"/></font>' +
    '<font><b/><sz val="11"/><color theme="1"/><name val="Calibri"/><family val="2"/><scheme val="minor"/></font>' +
    "</fonts>" +
    '<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>' +
    '<fill><patternFill patternType="solid"><fgColor rgb="FF17375E"/><bgColor indexed="64"/></patternFill></fill></fills>' +
    '<borders count="4">' +
    '<border><left/><right/><top/><bottom/><diagonal/></border>' +
    '<border><left style="thin"/><right style="hair"/><top style="thin"/><bottom style="hair"/><diagonal/></border>' +
    '<border><left style="hair"/><right style="hair"/><top style="hair"/><bottom style="hair"/><diagonal/></border>' +
    '<border><left style="hair"/><right style="thin"/><top style="hair"/><bottom style="hair"/><diagonal/></border>' +
    "</borders>" +
    '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
    '<cellXfs count="9">' +
    '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' + // 0 title/code
    '<xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center"/></xf>' + // 1 head left
    '<xf numFmtId="0" fontId="1" fillId="2" borderId="2" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center"/></xf>' + // 2 head
    '<xf numFmtId="0" fontId="1" fillId="2" borderId="3" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center"/></xf>' + // 3 head right
    '<xf numFmtId="0" fontId="0" fillId="0" borderId="2" xfId="0" applyBorder="1" applyAlignment="1"><alignment horizontal="center"/></xf>' + // 4 SL
    '<xf numFmtId="0" fontId="0" fillId="0" borderId="2" xfId="0" applyBorder="1" applyAlignment="1"><alignment shrinkToFit="1"/></xf>' + // 5 factory
    '<xf numFmtId="1" fontId="0" fillId="0" borderId="2" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center"/></xf>' + // 6 number 0.00
    '<xf numFmtId="1" fontId="2" fillId="0" borderId="3" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center"/></xf>' + // 7 row total
    '<xf numFmtId="1" fontId="1" fillId="2" borderId="2" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center"/></xf>' + // 8 grand total row
    "</cellXfs>" +
    '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>' +
    '<dxfs count="0"/><tableStyles count="0" defaultTableStyle="TableStyleMedium9" defaultPivotStyle="PivotStyleMedium4"/>' +
    "</styleSheet>";
  async function downloadExcel() {
    if (!isAdmin()) { notice = "✗ Download is Admin only."; render(); return; }
    if (!window.XLSX || !window.JSZip) { notice = "✗ Excel library not loaded."; render(); return; }
    var label = sheetDateLabel();
    var wb = window.XLSX.utils.book_new();
    var masterAoa = [HEADERS.concat(["", "AE", "AF", "AG"])].concat(state.rows.map(function (r) {
      return (r.cells || []).concat(["", r.ae, r.af, r.ag]);
    }));
    window.XLSX.utils.book_append_sheet(wb, window.XLSX.utils.aoa_to_sheet(masterAoa), label);
    var sumWs = window.XLSX.utils.aoa_to_sheet(summaryAoa());
    sumWs["!cols"] = SUM_WIDTHS.map(function (w) { return { wch: Math.max(1, w - 0.83203125) }; });
    var lastRow = summaryAoa().length;
    sumWs["!merges"] = [{ s: { r: lastRow - 1, c: 0 }, e: { r: lastRow - 1, c: 1 } }];
    window.XLSX.utils.book_append_sheet(wb, sumWs, label + " Sum");
    var buf = window.XLSX.write(wb, { bookType: "xlsx", type: "array" });
    var zip = await window.JSZip.loadAsync(buf);
    zip.file("xl/styles.xml", SUM_STYLES_XML);
    // Style only the Sum sheet (sheet2): titles/codes plain, header and
    // Total dark-blue/white, numbers 0.00, hair borders — as the file.
    var name = "xl/worksheets/sheet2.xml";
    var xml = await zip.file(name).async("string");
    xml = xml.replace(/<c\b([^>]*)>/g, function (tag, attrs) {
      var m = /r="([A-Z]+)(\d+)"/.exec(attrs); if (!m) return tag;
      var col = m[1], row = Number(m[2]), xf = 0;
      if (row === 5) xf = col === "A" ? 1 : col === "N" ? 3 : 2;
      else if (row === lastRow) xf = 8;
      else if (row >= 6) xf = col === "A" ? 4 : col === "B" ? 5 : col === "N" ? 7 : 6;
      var cleaned = attrs.replace(/\ss="[^"]*"/, "");
      return "<c" + cleaned + ' s="' + xf + '">';
    });
    // Landscape, scale 94, narrow side margins — the Sum sheet print setup.
    xml = xml.replace(/<pageMargins[^>]*\/>/, "").replace(/<pageSetup[^>]*\/>/, "");
    xml = xml.replace("</worksheet>",
      '<pageMargins left="0.2" right="0.2" top="0.75" bottom="0.75" header="0.3" footer="0.3"/>' +
      '<pageSetup scale="94" orientation="landscape"/></worksheet>');
    zip.file(name, xml);
    var blob = await zip.generateAsync({ type: "blob", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "Subcontract_Status_" + label + ".xlsx";
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000);
    notice = "✓ Summary Excel downloaded (" + label + " Sum).";
    render();
  }
  function bind() {
    var up = $("#scsUpload");
    if (up) up.onchange = async function () {
      if (!up.files[0]) return;
      notice = "Reading Excel and looking up Fabric Code in Fabric Material Code master…"; render();
      try { pending = await applyLookup(await parseWorkbook(up.files[0])); notice = ""; render(); showPreview(); }
      catch (e) { pending = null; notice = "✗ Could not read Excel: " + e.message; render(); }
    };
    var dl = $("#scsDownload"); if (dl) dl.onclick = downloadExcel;
    var pr = $("#scsPrint");
    if (pr) pr.onclick = function () {
      if (!isAdmin()) { notice = "✗ Print is Admin only."; render(); return; }
      document.body.classList.add("scs-printing");
      window.print();
      setTimeout(function () { document.body.classList.remove("scs-printing"); }, 500);
    };
    var search = $("#scsSearch");
    if (search) search.oninput = function () {
      query = search.value; var pos = search.selectionStart; render();
      var n = $("#scsSearch"); if (n) { n.focus(); n.setSelectionRange(pos, pos); }
    };
  }
  function injectCss() {
    if ($("#scsCss")) return;
    var st = document.createElement("style"); st.id = "scsCss";
    st.textContent =
      ".scs-actions{display:flex;flex-wrap:wrap;gap:8px;margin:12px 0}.scs-actions-bottom{border-top:1px solid #d9e2ec;padding-top:14px;margin-top:16px}.scs-filebtn{display:inline-flex;align-items:center;cursor:pointer}" +
      ".scs-notice{font-weight:600}.scs-warn{color:#92400e;font-weight:600}" +
      ".scs-kpis{display:grid;grid-template-columns:1.5fr 1fr 1fr;gap:10px;margin:4px 0 12px}" +
      ".scs-kpi{background:#fff;border:1px solid #d9e2ec;border-top:3px solid #0a6ed1;border-radius:8px;padding:14px 16px;display:grid;gap:3px;align-content:center;box-shadow:0 1px 3px rgba(23,55,94,.06)}" +
      ".scs-kpi-main{background:linear-gradient(135deg,#17375e,#0a4a8a);border-color:#17375e;color:#fff}" +
      ".scs-kpi small{font-size:11px;font-weight:700;letter-spacing:.4px;text-transform:uppercase;opacity:.75}" +
      ".scs-kpi strong{font-size:28px;line-height:1.1;font-variant-numeric:tabular-nums}" +
      ".scs-kpi span{font-size:11px;opacity:.75}" +
      ".scs-card{overflow:hidden;background:#fff;border:1px solid #d9e2ec;border-radius:10px;padding:14px 16px;margin-bottom:12px;box-shadow:0 1px 3px rgba(23,55,94,.06)}" +
      ".scs-cardhead{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:10px}" +
      ".scs-cardhead h3{margin:0;font-size:14px;color:#17375e}.scs-cardhead span{flex:none;font-size:11px;font-weight:700;color:#52616e;background:#eef3f8;border-radius:99px;padding:3px 10px}" +
      ".scs-detailhead{justify-content:flex-start}.scs-detailhead .scs-search{margin-left:auto}" +
      ".scs-cardhead span.scs-detail-total{font-size:13px;font-weight:800;color:#17375e;background:#e3edf7;border:1px solid #b9cfe3;border-radius:99px;padding:4px 12px;font-variant-numeric:tabular-nums}" +
      ".scs-search{flex:1;min-width:220px;max-width:420px;height:34px;border:1px solid #c9d4de;border-radius:6px;padding:0 12px}" +
      ".scs-search:focus{outline:2px solid #0a6ed1;outline-offset:1px;border-color:#0a6ed1}" +
      "@media(max-width:760px){.scs-kpis{grid-template-columns:1fr}}" +
      ".scs-sheetwrap{overflow-x:auto;background:#fff;padding:8px;border:1px solid #d9e2ec;border-radius:8px}" +
      ".scs-sheet{table-layout:fixed;width:100%;min-width:840px;border-collapse:collapse;font-family:Calibri,Arial,sans-serif;font-size:13px;color:#000;background:#fff}" +
      ".scs-sheet td{max-width:none;text-overflow:clip;padding:3px 4px;white-space:nowrap;overflow:hidden}" +
      ".scs-title{display:none}.scs-title td{font-size:11pt}" +
      ".scs-coderow{display:none}" +
      ".scs-grouptotal td{background:#e3edf7;color:#17375e;font-weight:800;text-align:center;border:.5pt solid #9db8d2;font-variant-numeric:tabular-nums}" +
      ".scs-grouptotal td:first-child{text-align:right;padding-right:8px}" +
      ".scs-code{text-align:center}" +
      ".scs-head{background:#17375e;color:#fff;font-weight:700;text-align:center;border:.5pt solid #000;font-size:11.5px;white-space:normal;line-height:1.15}" +
      ".scs-sl,.scs-num{font-size:10pt;padding:1px;text-align:center;border:.5pt solid #808080}" +
      ".scs-factory{border:.5pt solid #808080;text-overflow:ellipsis}" +
      ".scs-rowtotal{font-size:10pt;padding:1px;text-align:center;font-weight:700;border:.5pt solid #808080}" +
      ".scs-total{font-size:10pt;padding:1px;background:#17375e;color:#fff;font-weight:700;text-align:center;border:.5pt solid #000}" +
      ".scs-sheet tbody tr:nth-child(even) td.scs-num,.scs-sheet tbody tr:nth-child(even) td.scs-sl,.scs-sheet tbody tr:nth-child(even) td.scs-factory,.scs-sheet tbody tr:nth-child(even) td.scs-rowtotal{background:#f4f8fb}" +
      ".scs-sheet td.scs-zero{color:#b6c2cc}.scs-sheet td.scs-neg{color:#bb0000;font-weight:700}" +
      ".scs-sheet td.scs-factory{font-weight:600;color:#223548}" +
      ".scs-scroll{max-height:520px;overflow:auto;border:1px solid #e2e8f0;border-radius:8px}.scs-detailtable{width:max-content;min-width:100%;border-collapse:collapse;font-size:12px}" +
      ".scs-detailtable th{position:sticky;top:0;background:#17375e;color:#fff;font-size:11px;letter-spacing:.2px;z-index:1}" +
      ".scs-detailtable th,.scs-detailtable td{border-bottom:1px solid #e2e8f0;padding:7px 9px;text-align:left;white-space:nowrap}" +
      ".scs-detailtable tbody tr:nth-child(even){background:#f8fafc}.scs-detailtable tbody tr:hover{background:#eef6ee}" +
      "@media print{.scs-title{display:table-row}.scs-coderow{display:table-row}.scs-grouptotal{display:none}.scs-sheet{width:1175px;min-width:1175px;font-size:10.5pt}.scs-sheet td{padding:1px 4px;height:15pt}.scs-sheet td.scs-zero,.scs-sheet td.scs-neg{color:#000;font-weight:400}.scs-sheet td.scs-factory{font-weight:400;color:#000}" +
      ".scs-sheet tbody tr:nth-child(even) td{background:#fff!important}.scs-card{border:0;box-shadow:none;padding:0}" +
      "body.scs-printing *{visibility:hidden}body.scs-printing #scsPrintArea,body.scs-printing #scsPrintArea *{visibility:visible}" +
      "body.scs-printing #scsPrintArea{position:absolute;left:0;top:0;width:100%}@page{size:landscape;margin:.2in .75in}}";
    document.head.appendChild(st);
  }
  function init() {
    injectCss();
    document.addEventListener("click", function (e) {
      var b = e.target.closest && e.target.closest('[data-view="subcontractStatus"]');
      if (b) setTimeout(function () { load(true); }, 50);
    });
    var root = $("#subcontractStatus");
    if (root && root.classList.contains("active")) load(true);
    window.__scs = { load: load, render: render, summarize: summarize, summaryAoa: summaryAoa,
      _state: function () { return state; },
      _setState: function (s, a) { state = normalizeState(s); access = a || access; loaded = true; render(); } };
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
})();
