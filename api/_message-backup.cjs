// api/_message-backup.cjs — professional Message Backup (1.0.80).
//
// Underscore-prefixed so Vercel does NOT treat this as a serverless
// function (the site stays at exactly 5 functions). Two callers:
//   * Admin Panel backup — POST /api/admin/message-backup, dispatched
//     by api/_admin.cjs. Super/Main Admin: all companies (or one
//     named company). Company Admin: their own company only,
//     server-enforced here by the conversation filter the caller
//     passes; naming another company answers the same 404 as a
//     missing one.
//   * Own backup — POST /api/messages/backup, dispatched by
//     api/_messages.cjs. Any signed-in user (company, free, Main
//     Admin) exports ONLY conversations they participate in; the
//     participant + company-scope check runs on every conversation
//     server-side, so another user's 1:1 or a group they are not in
//     can never enter the file.
// The desktop app carries the same builder as
// desktop-client/message-backup.js (LAN store instead of Supabase);
// keep the two copies in step.
//
// Formats: Excel workbook (Read Me + Messages + Conversations,
// formatted headers, frozen panes, filters, print setup) for
// reading, and JSON (full fidelity: conversations, members,
// messages, reactions, stars, pins, edited/deleted markers,
// read receipts) as the restore-grade copy. There is NO restore
// import yet — the UI says backup-only, no fake restore button.
//
// Attachments: file names, sizes and types are listed; the files
// themselves are NOT included. Online attachment data lives base64
// in Supabase and a Vercel function response is capped (~4.5 MB),
// so a ZIP of attachment files cannot be promised honestly; the
// UI and the Read Me sheet state this plainly.
//
// Caps (stated in the UI and inside every file): at most
// MAX_MESSAGES messages per backup (the newest ones in the chosen
// range); a truncated backup says so in its metadata, its Read Me
// sheet and the X-ZBOM-Backup-Truncated response header. Salary is
// never stored online and never involved here.
"use strict";

const companyModule = require("./_company.cjs");

const MAX_MESSAGES = 10000;
const MAX_SCAN_MESSAGES = 60000;
const MAX_CONVERSATIONS = 5000;
const PAGE = 1000;
const MAIN_ADMIN_ID = "31001625";
const MAIN_ADMIN_NAME = "Zakaria Alam Mithu";
const XLSX_MIME =
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

function normalizeId(value) {
  return String(value || "").trim().toLowerCase();
}

// Same safe-markup strip as api/_messages.cjs (previews). The Excel
// sheet shows plain text; the JSON keeps the raw body plus plainText.
function stripMessageFormatting(text) {
  return String(text || "")
    .replace(/\[color=(?:red|blue|green|orange|purple|pink|teal|brown|#[0-9a-f]{6})\]/gi, "")
    .replace(/\[\/color\]/gi, "")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/~~([^~]+)~~/g, "$1")
    .replace(/_([^_]+)_/g, "$1");
}

// ---- Options ------------------------------------------------------------
// body: { format: "xlsx"|"json", range: "all"|"last30"|"custom",
//         from: "YYYY-MM-DD", to: "YYYY-MM-DD" }
// Custom dates are Bangladesh calendar days (the office timezone):
// from = that day 00:00 +06:00, to = that day 23:59:59.999 +06:00.
function parseBackupOptions(body, now = new Date()) {
  const input = body && typeof body === "object" ? body : {};
  let format = String(input.format || "xlsx").trim().toLowerCase();
  if (format === "excel") format = "xlsx";
  if (format !== "xlsx" && format !== "json") {
    return { ok: false, message: "Choose Excel or JSON format for the backup." };
  }
  const range = String(input.range || "all").trim().toLowerCase();
  if (!["all", "last30", "custom"].includes(range)) {
    return { ok: false, message: "Choose All time, Last 30 days, or a custom date range." };
  }
  let fromIso = "";
  let toIso = "";
  if (range === "last30") {
    fromIso = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000).toISOString();
    toIso = now.toISOString();
  } else if (range === "custom") {
    const from = String(input.from || "").trim();
    const to = String(input.to || "").trim();
    const dayRe = /^\d{4}-\d{2}-\d{2}$/;
    if (!dayRe.test(from) || !dayRe.test(to)) {
      return { ok: false, message: "Choose a From date and a To date for the custom range." };
    }
    const fromMs = Date.parse(`${from}T00:00:00+06:00`);
    const toMs = Date.parse(`${to}T23:59:59.999+06:00`);
    if (!Number.isFinite(fromMs) || !Number.isFinite(toMs)) {
      return { ok: false, message: "Those dates could not be read. Please choose valid dates." };
    }
    if (fromMs > toMs) {
      return { ok: false, message: "The From date must be on or before the To date." };
    }
    fromIso = new Date(fromMs).toISOString();
    toIso = new Date(toMs).toISOString();
  }
  return { ok: true, format, range, fromIso, toIso };
}

function rangeLabel(options) {
  if (options.range === "last30") return "Last 30 days";
  if (options.range === "custom") {
    return `Custom (${dhakaDate(options.fromIso)} to ${dhakaDate(options.toIso)})`;
  }
  return "All time";
}

function inRange(iso, options) {
  const t = Date.parse(iso || "");
  if (!Number.isFinite(t)) return false;
  if (options.fromIso && t < Date.parse(options.fromIso)) return false;
  if (options.toIso && t > Date.parse(options.toIso)) return false;
  return true;
}

// ---- Bangladesh date/time for display + file names ----------------------
const dhakaParts = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Dhaka",
  day: "2-digit", month: "2-digit", year: "numeric",
  hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false,
});
function dhakaStamp(isoOrDate) {
  const d = isoOrDate instanceof Date ? isoOrDate : new Date(isoOrDate || "");
  if (Number.isNaN(d.getTime())) return { date: "", time: "" };
  const parts = {};
  for (const p of dhakaParts.formatToParts(d)) parts[p.type] = p.value;
  const hour = parts.hour === "24" ? "00" : parts.hour;
  return {
    date: `${parts.day}.${parts.month}.${parts.year}`,
    time: `${hour}:${parts.minute}:${parts.second}`,
    hhmm: `${hour}-${parts.minute}`,
  };
}
function dhakaDate(iso) { return dhakaStamp(iso).date; }

// ZBOM-Message-Backup_<Date>_<Time>.xlsx / ZBOM-My-Message-Backup_…
// (same DD.MM.YYYY_HH-mm stamp as the BOM Check export names).
function backupFilename(prefix, format, now = new Date()) {
  const stamp = dhakaStamp(now);
  return `${prefix}_${stamp.date}_${stamp.hhmm}.${format === "json" ? "json" : "xlsx"}`;
}

function formatBytes(size) {
  const n = Number(size) || 0;
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

// ---- Backup object -------------------------------------------------------
// Input conversations are already scope-filtered by the caller and
// normalized to one shape (online rows and desktop LAN rows both map
// onto it). This builder sorts, labels, counts and stamps the file
// so Excel and JSON always describe the same backup.
function conversationLabel(conv) {
  if (conv.kind === "group") return conv.name || "Group";
  const names = (conv.members || [])
    .map((m) => m.fullName || m.employeeId).filter(Boolean);
  return names.length ? names.join(" & ") : (conv.name || conv.id);
}

function buildBackup({ meta, options, conversations, truncated, scanTruncated,
  optionsAvailable = true, now = new Date() }) {
  const convs = (conversations || []).map((conv) => {
    const messages = (conv.messages || [])
      .slice()
      .sort((a, b) => String(a.at || "").localeCompare(String(b.at || "")))
      .map((m) => ({
        id: m.id,
        senderId: normalizeId(m.senderId) || m.senderId || "",
        authorName: m.authorName || "",
        kind: m.kind === "system" ? "system" : "user",
        // A message deleted for everyone has its body cleared at
        // delete time (online + desktop); the marker stays honest.
        body: m.deletedForEveryone ? "" : (m.body || ""),
        plainText: m.deletedForEveryone ? "" : stripMessageFormatting(m.body || ""),
        at: m.at || "",
        replyToId: m.replyToId || "",
        editedAt: m.editedAt || "",
        deletedForEveryone: Boolean(m.deletedForEveryone),
        deletedFor: (m.deletedFor || []).map(normalizeId).filter(Boolean),
        forwarded: Boolean(m.forwarded),
        pinned: Boolean(m.pinned),
        pinnedBy: normalizeId(m.pinnedBy) || "",
        pinnedAt: m.pinnedAt || "",
        mentions: (m.mentions || []).map(normalizeId).filter(Boolean),
        reactions: (m.reactions || [])
          .filter((r) => r && r.emoji)
          .map((r) => ({
            employeeId: normalizeId(r.employeeId), emoji: String(r.emoji),
            ...(r.at ? { at: r.at } : {}),
          })),
        starredBy: (m.starredBy || []).map(normalizeId).filter(Boolean),
        readBy: (m.readBy || []).map(normalizeId).filter(Boolean),
        readAt: m.readAt || {},
        attachments: m.deletedForEveryone ? [] : (m.attachments || []).map((a) => ({
          id: a.id || "", name: a.name || "", mime: a.mime || "",
          sizeBytes: Number(a.sizeBytes ?? a.size) || 0,
          ...(a.createdAt ? { createdAt: a.createdAt } : {}),
        })),
      }));
    const out = {
      id: conv.id,
      kind: conv.kind === "group" ? "group" : "direct",
      name: conv.name || "",
      label: "",
      companyId: conv.companyId || null,
      company: conv.companyName || "",
      createdBy: normalizeId(conv.createdBy) || "",
      createdAt: conv.createdAt || "",
      updatedAt: conv.updatedAt || "",
      members: (conv.members || []).map((m) => ({
        employeeId: normalizeId(m.employeeId) || m.employeeId || "",
        fullName: m.fullName || "",
        ...(m.joinedAt ? { joinedAt: m.joinedAt } : {}),
      })),
      messageCount: messages.length,
      messages,
    };
    out.label = conversationLabel(out);
    return out;
  }).sort((a, b) =>
    String(a.company).localeCompare(String(b.company))
    || String(a.label).localeCompare(String(b.label)));
  const messageCount = convs.reduce((sum, c) => sum + c.messages.length, 0);
  const attachmentCount = convs.reduce(
    (sum, c) => sum + c.messages.reduce((s, m) => s + m.attachments.length, 0), 0);
  const notes = [
    "Attachment files themselves are not included in this backup — only their names, sizes and types are listed.",
    "The JSON backup is the restore-grade copy (full fidelity). Restore import is not available yet; this is a backup-only file for now.",
    "Messages deleted for everyone keep their deleted marker; their text was cleared when they were deleted and cannot be recovered from this backup.",
    "Excel dates and times are Bangladesh time (Asia/Dhaka). JSON timestamps are ISO 8601 UTC.",
  ];
  if (truncated) {
    notes.push(`This backup reached the limit of ${MAX_MESSAGES.toLocaleString("en-US")} messages per backup and contains the newest messages in the chosen range. Choose a shorter date range for a complete copy of older messages.`);
  }
  if (scanTruncated) {
    notes.push("The message store is very large, so older messages beyond the scan limit may be missing. Choose a shorter date range for a complete copy.");
  }
  if (!optionsAvailable) {
    notes.push("Reactions and starred flags could not be read (message-options tables not set up yet), so they are empty in this backup.");
  }
  return {
    zbomMessageBackup: 1,
    app: "ZBOM",
    exportedAt: now.toISOString(),
    source: meta.source || "online",
    scope: meta.scope,
    scopeLabel: meta.scopeLabel || "",
    company: meta.company || "",
    exportedBy: meta.exportedBy || "",
    exportedById: meta.exportedById || "",
    range: {
      type: options.range,
      label: rangeLabel(options),
      from: options.fromIso || "",
      to: options.toIso || "",
    },
    counts: {
      conversations: convs.length,
      messages: messageCount,
      attachments: attachmentCount,
    },
    cap: {
      maxMessagesPerBackup: MAX_MESSAGES,
      truncated: Boolean(truncated),
      scanTruncated: Boolean(scanTruncated),
    },
    notes,
    conversations: convs,
  };
}

// ---- Excel ---------------------------------------------------------------
const MESSAGE_HEADERS = [
  "Date", "Time", "Company", "Conversation", "Type", "Sender",
  "Sender ID", "Message", "Attachments", "Reactions", "Flags",
];
const CONVERSATION_HEADERS = [
  "Company", "Conversation", "Type", "Members", "Member IDs",
  "Messages in backup", "Created", "Created by", "Conversation ID",
];

function messageFlags(m) {
  const flags = [];
  if (m.kind === "system") flags.push("System");
  if (m.deletedForEveryone) flags.push("Deleted for everyone");
  if (m.editedAt) flags.push("Edited");
  if (m.forwarded) flags.push("Forwarded");
  if (m.pinned) flags.push("Pinned");
  if (m.starredBy && m.starredBy.length) {
    flags.push(`Starred by ${m.starredBy.join(", ")}`);
  }
  if (m.replyToId) flags.push("Reply");
  if (m.mentions && m.mentions.length) flags.push(`Mentions ${m.mentions.join(", ")}`);
  return flags.join("; ");
}

function excelRowsChronological(backup) {
  const stamped = [];
  for (const conv of backup.conversations) {
    for (const m of conv.messages) stamped.push({ at: m.at || "", conv, m });
  }
  stamped.sort((a, b) => String(a.at).localeCompare(String(b.at)));
  return stamped.map(({ conv, m }) => {
    const stamp = dhakaStamp(m.at);
    return [
      stamp.date, stamp.time, conv.company || "", conv.label,
      conv.kind === "group" ? "Group" : "Direct",
      m.kind === "system" ? "System" : (m.authorName || m.senderId),
      m.senderId,
      m.deletedForEveryone ? "This message was deleted" : m.plainText,
      m.attachments.map((a) => `${a.name} (${formatBytes(a.sizeBytes)})`).join("; "),
      m.reactions.map((r) => `${r.emoji} ${r.employeeId}`).join("; "),
      messageFlags(m),
    ];
  });
}

function readMeRows(backup) {
  const stamp = dhakaStamp(backup.exportedAt);
  const rows = [
    ["ZBOM Message Backup"],
    [""],
    ["Exported", `${stamp.date} ${stamp.time} (Bangladesh time)`],
    ["Exported by", backup.exportedBy
      ? `${backup.exportedBy}${backup.exportedById ? ` (${backup.exportedById})` : ""}` : ""],
    ["Scope", backup.scopeLabel || backup.scope],
    ["Company", backup.company || ""],
    ["Date range", backup.range.label],
    ["Conversations", backup.counts.conversations],
    ["Messages", backup.counts.messages],
    ["Attachments listed", backup.counts.attachments],
    ["Source", backup.source === "desktop"
      ? "ZBOM desktop (office LAN messages)" : "ZBOM website (online messages)"],
    [""],
    ["How to read this file"],
    ["Messages sheet", "One row per message, oldest first. Use the header filters to narrow by company, conversation or sender."],
    ["Conversations sheet", "One row per conversation in this backup, with its members."],
    ["JSON backup", "The JSON file is the restore-grade copy with full detail (reactions, stars, pins, read receipts, edited/deleted markers). Restore import is not available yet — backup only for now."],
    ["Attachments", "Attachment files themselves are not included — only names, sizes and types are listed in the Attachments column."],
    ["Deleted messages", "A message deleted for everyone shows as \"This message was deleted\"; its text was cleared when deleted."],
    ["Limit", `At most ${MAX_MESSAGES.toLocaleString("en-US")} messages per backup (the newest in the chosen range).`],
  ];
  if (backup.cap.truncated || backup.cap.scanTruncated) {
    rows.push(["WARNING", "This backup is incomplete — it reached the backup limit. Choose a shorter date range and download again for the older messages."]);
  }
  for (const note of backup.notes) rows.push(["Note", note]);
  return rows;
}

// Styles injected after SheetJS writes the workbook (community
// SheetJS cannot write cell styles or freeze panes). Same approach
// as web/xlsx-style.js: green header, bordered body, frozen header,
// print setup with the header row repeated.
const BACKUP_STYLES_XML =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
  + '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
  + '<numFmts count="0"/>'
  + '<fonts count="4">'
  + '<font><name val="Calibri"/><sz val="11"/><color rgb="FF1F2A36"/></font>'
  + '<font><name val="Calibri"/><sz val="11"/><b/><color rgb="FF1F2A36"/></font>'
  + '<font><name val="Calibri"/><sz val="16"/><b/><color rgb="FFFFFFFF"/></font>'
  + '<font><name val="Calibri"/><sz val="11"/><b/><color rgb="FF1450A0"/></font>'
  + '</fonts>'
  + '<fills count="4">'
  + '<fill><patternFill patternType="none"/></fill>'
  + '<fill><patternFill patternType="gray125"/></fill>'
  + '<fill><patternFill patternType="solid"><fgColor rgb="FFC3D69B"/><bgColor rgb="FFC3D69B"/></patternFill></fill>'
  + '<fill><patternFill patternType="solid"><fgColor rgb="FF0D3A78"/><bgColor rgb="FF0D3A78"/></patternFill></fill>'
  + '</fills>'
  + '<borders count="2">'
  + '<border><left/><right/><top/><bottom/><diagonal/></border>'
  + '<border>'
  + '<left style="thin"><color rgb="FF808080"/></left>'
  + '<right style="thin"><color rgb="FF808080"/></right>'
  + '<top style="thin"><color rgb="FF808080"/></top>'
  + '<bottom style="thin"><color rgb="FF808080"/></bottom>'
  + '<diagonal/></border>'
  + '</borders>'
  + '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
  + '<cellXfs count="5">'
  + '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'
  + '<xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>'
  + '<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>'
  + '<xf numFmtId="0" fontId="2" fillId="3" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="center"/></xf>'
  + '<xf numFmtId="0" fontId="3" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>'
  + '</cellXfs>'
  + '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>'
  + '<dxfs count="0"/>'
  + '<tableStyles count="0" defaultTableStyle="TableStyleMedium9" defaultPivotStyle="PivotStyleMedium4"/>'
  + '</styleSheet>';

function insertPageSetupXml(xml, pageSetupXml) {
  if (/<pageSetup\b/.test(xml)) return xml;
  const markers = ["<headerFooter", "<rowBreaks", "<colBreaks",
    "<ignoredErrors", "<drawing", "<legacyDrawing", "<tableParts",
    "<extLst", "</worksheet>"];
  let idx = -1;
  for (const marker of markers) {
    const at = xml.indexOf(marker);
    if (at !== -1 && (idx === -1 || at < idx)) idx = at;
  }
  if (idx === -1) return xml + pageSetupXml;
  return xml.slice(0, idx) + pageSetupXml + xml.slice(idx);
}

function styleBackupSheetXml(xml, kind) {
  const sheetDataMatch = /<sheetData>[\s\S]*?<\/sheetData>/.exec(xml);
  if (!sheetDataMatch) return xml;
  const sheetData = sheetDataMatch[0];
  const styledData = sheetData.replace(/<c\b([^>]*)>/g, (tag, attrs) => {
    const rMatch = /r="([A-Z]+)(\d+)"/.exec(attrs);
    if (!rMatch) return tag;
    const row = parseInt(rMatch[2], 10);
    const col = rMatch[1];
    let xf = 2; // body
    if (kind === "readme") xf = row === 1 ? 3 : (col === "A" ? 4 : 0);
    else if (row === 1) xf = 1; // header
    const cleaned = attrs.replace(/\ss="[^"]*"/, "");
    return `<c${cleaned} s="${xf}">`;
  });
  let out = xml.replace(sheetData, styledData);
  if (kind === "readme") {
    out = out.replace(/<row r="1"(?![^>]*\bht=)/,
      '<row r="1" ht="30" customHeight="1"');
  } else {
    out = out.replace(/<row r="1"(?![^>]*\bht=)/,
      '<row r="1" ht="30" customHeight="1"');
    out = out.replace(/<sheetView\b([^>]*?)\/>/,
      '<sheetView$1><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A2" sqref="A2"/></sheetView>');
  }
  if (!/<pageSetUpPr\b/.test(out)) {
    out = out.replace(/<worksheet\b([^>]*)>/,
      '$&<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>');
  }
  const orientation = kind === "readme" ? "portrait" : "landscape";
  out = insertPageSetupXml(out,
    '<pageMargins left="0.4" right="0.4" top="0.5" bottom="0.5" header="0.3" footer="0.3"/>'
    + `<pageSetup orientation="${orientation}" paperSize="9" fitToWidth="1" fitToHeight="0"/>`);
  return out;
}

async function buildExcelBuffer(backup) {
  const XLSX = require("xlsx");
  const JSZip = require("jszip");
  const wb = XLSX.utils.book_new();

  const readme = XLSX.utils.aoa_to_sheet(readMeRows(backup));
  readme["!cols"] = [{ wch: 24 }, { wch: 110 }];
  XLSX.utils.book_append_sheet(wb, readme, "Read Me");

  const messageRows = excelRowsChronological(backup);
  const messages = XLSX.utils.aoa_to_sheet([MESSAGE_HEADERS, ...messageRows]);
  messages["!cols"] = [
    { wch: 12 }, { wch: 10 }, { wch: 20 }, { wch: 30 }, { wch: 10 },
    { wch: 24 }, { wch: 16 }, { wch: 70 }, { wch: 34 }, { wch: 24 },
    { wch: 30 },
  ];
  messages["!autofilter"] = {
    ref: `A1:${XLSX.utils.encode_col(MESSAGE_HEADERS.length - 1)}${messageRows.length + 1}`,
  };
  messages["!rows"] = [null, ...messageRows.map((row) => {
    const len = String(row[7] || "").length;
    return len > 90 ? { hpt: Math.min(120, 15 + Math.ceil(len / 70) * 15) } : null;
  })];
  XLSX.utils.book_append_sheet(wb, messages, "Messages");

  const convRows = backup.conversations.map((conv) => [
    conv.company || "",
    conv.label,
    conv.kind === "group" ? "Group" : "Direct",
    conv.members.map((m) => m.fullName || m.employeeId).join(", "),
    conv.members.map((m) => m.employeeId).join(", "),
    conv.messageCount,
    dhakaStamp(conv.createdAt).date
      ? `${dhakaStamp(conv.createdAt).date} ${dhakaStamp(conv.createdAt).time}` : "",
    conv.createdBy || "",
    conv.id,
  ]);
  const conversations = XLSX.utils.aoa_to_sheet([CONVERSATION_HEADERS, ...convRows]);
  conversations["!cols"] = [
    { wch: 20 }, { wch: 32 }, { wch: 10 }, { wch: 50 }, { wch: 34 },
    { wch: 18 }, { wch: 20 }, { wch: 16 }, { wch: 30 },
  ];
  conversations["!autofilter"] = {
    ref: `A1:${XLSX.utils.encode_col(CONVERSATION_HEADERS.length - 1)}${convRows.length + 1}`,
  };
  XLSX.utils.book_append_sheet(wb, conversations, "Conversations");

  let buffer = XLSX.write(wb, { type: "buffer", bookType: "xlsx" });
  // Professional styling + freeze panes; on any failure the plain
  // SheetJS workbook is still a valid backup.
  try {
    const zip = await JSZip.loadAsync(buffer);
    const kinds = ["readme", "messages", "conversations"];
    zip.file("xl/styles.xml", BACKUP_STYLES_XML);
    for (let i = 0; i < kinds.length; i += 1) {
      const name = `xl/worksheets/sheet${i + 1}.xml`;
      const file = zip.file(name);
      if (!file) continue;
      zip.file(name, styleBackupSheetXml(await file.async("string"), kinds[i]));
    }
    // Repeat the header row on every printed page (Messages +
    // Conversations; localSheetId is the sheet index).
    const workbookFile = zip.file("xl/workbook.xml");
    if (workbookFile) {
      let workbookXml = await workbookFile.async("string");
      const entries = [1, 2].map((i) => {
        const sheetName = i === 1 ? "Messages" : "Conversations";
        return `<definedName name="_xlnm.Print_Titles" localSheetId="${i}">'${sheetName}'!$1:$1</definedName>`;
      }).join("");
      if (/<definedNames>/.test(workbookXml)) {
        workbookXml = workbookXml.replace(/<definedNames>/,
          `<definedNames>${entries}`);
      } else {
        workbookXml = workbookXml.replace(/<\/sheets>/,
          `</sheets><definedNames>${entries}</definedNames>`);
      }
      zip.file("xl/workbook.xml", workbookXml);
    }
    buffer = await zip.generateAsync({ type: "nodebuffer" });
  } catch (error) {
    console.log("ZBOM message backup styling skipped: " + error.message);
  }
  return buffer;
}

async function buildBackupFile(backup, options) {
  if (options.format === "json") {
    return {
      buffer: Buffer.from(JSON.stringify(backup, null, 2), "utf8"),
      contentType: "application/json; charset=utf-8",
    };
  }
  return { buffer: await buildExcelBuffer(backup), contentType: XLSX_MIME };
}

function sendDownload(res, { filename, contentType, buffer, truncated }) {
  res.writeHead(200, {
    "Content-Type": contentType,
    "Content-Disposition": `attachment; filename="${filename}"`,
    "Content-Length": buffer.length,
    "Cache-Control": "no-store",
    "X-ZBOM-Backup-Truncated": truncated ? "1" : "0",
  });
  res.end(buffer);
}

// ---- Online (Supabase) loader -------------------------------------------
// selectConversations(allRows) -> the rows this caller may export.
// The caller owns the scope rule (all companies / one company /
// own-participant); everything after that filter only ever touches
// the filtered conversation ids.
async function paginate(db, table, opts, maxRows) {
  const rows = [];
  for (let offset = 0; offset < maxRows; offset += PAGE) {
    const page = await db.select(table, {
      ...opts, limit: Math.min(PAGE, maxRows - offset), offset,
    });
    rows.push(...(page || []));
    if (!page || page.length < Math.min(PAGE, maxRows - offset)) break;
  }
  return rows;
}

async function selectInChunks(db, table, column, values, opts = {}) {
  const rows = [];
  for (let i = 0; i < values.length; i += 200) {
    rows.push(...await db.select(table, {
      ...opts, in: { column, values: values.slice(i, i + 200) },
    }));
  }
  return rows;
}

function isOptionsMissing(error) {
  return companyModule.isMissingSchemaError(error)
    || /msg_reactions|msg_stars/i.test(String((error && error.message) || ""));
}

async function loadOnlineBackup(db, { options, selectConversations }) {
  const allConvs = await paginate(db, "msg_conversations", {
    columns: "id,kind,name,pair_key,created_by,created_at,updated_at,company_id",
    order: { column: "created_at", ascending: true },
  }, MAX_CONVERSATIONS);
  const convs = await selectConversations(allConvs || []);
  const convIds = convs.map((c) => c.id);
  const convSet = new Set(convIds);

  // Members of the filtered conversations only.
  const memberRows = convIds.length
    ? await selectInChunks(db, "msg_members", "conversation_id", convIds,
      { columns: "conversation_id,employee_id,joined_at,company_id" })
    : [];
  const membersByConv = new Map();
  for (const row of memberRows) {
    if (!membersByConv.has(row.conversation_id)) {
      membersByConv.set(row.conversation_id, []);
    }
    membersByConv.get(row.conversation_id).push(row);
  }

  // Messages: newest first, filtered to the conversation set and
  // the date range, capped honestly.
  const collected = [];
  let scanned = 0;
  let truncated = false;
  let scanTruncated = false;
  if (convIds.length) {
    for (let offset = 0; offset < MAX_SCAN_MESSAGES; offset += PAGE) {
      const page = await db.select("msg_messages", {
        order: { column: "created_at", ascending: false },
        limit: PAGE, offset,
      });
      if (!page || !page.length) break;
      scanned += page.length;
      for (const row of page) {
        if (!convSet.has(row.conversation_id)) continue;
        if (!inRange(row.created_at, options)) continue;
        collected.push(row);
        if (collected.length > MAX_MESSAGES) { truncated = true; break; }
      }
      if (truncated) break;
      const oldest = page[page.length - 1];
      if (options.fromIso && oldest
        && Date.parse(oldest.created_at || "") < Date.parse(options.fromIso)) break;
      if (page.length < PAGE) break;
      if (offset + PAGE >= MAX_SCAN_MESSAGES) scanTruncated = true;
    }
  }
  const messageRows = collected.slice(0, MAX_MESSAGES);
  const messageIds = messageRows.map((r) => r.id);

  // Attachment metadata only — never data_base64.
  const attRows = messageIds.length
    ? await selectInChunks(db, "msg_attachments", "message_id", messageIds,
      { columns: "id,message_id,conversation_id,name,mime,size_bytes,created_at" })
    : [];
  const readRows = messageIds.length
    ? await selectInChunks(db, "msg_reads", "message_id", messageIds,
      { columns: "message_id,employee_id,read_at" })
    : [];
  let reactionRows = [];
  let starRows = [];
  let optionsAvailable = true;
  if (messageIds.length) {
    try {
      reactionRows = await selectInChunks(db, "msg_reactions", "message_id", messageIds);
      starRows = await selectInChunks(db, "msg_stars", "message_id", messageIds);
    } catch (error) {
      if (!isOptionsMissing(error)) throw error;
      optionsAvailable = false;
      reactionRows = [];
      starRows = [];
    }
  }

  // Company + profile names for labels. A missing companies table
  // (pre-migration) degrades to the Square name, never a crash.
  let companyRows = [];
  try {
    companyRows = await paginate(db, "companies",
      { columns: "id,name,slug" }, 1000);
  } catch (error) {
    if (!companyModule.isMissingSchemaError(error)) throw error;
  }
  const companyById = new Map((companyRows || []).map((c) => [String(c.id), c]));
  const companyNameOf = (conv) => {
    if (conv.company_id && companyById.has(String(conv.company_id))) {
      return companyById.get(String(conv.company_id)).name || "";
    }
    return "";
  };

  const profileRows = await paginate(db, "profiles", {
    columns: "employee_id,full_name,company_id,role",
  }, 10000).catch((error) => {
    if (companyModule.isMissingSchemaError(error)) return [];
    throw error;
  });
  const profileByKey = new Map();
  const profileById = new Map();
  for (const p of profileRows || []) {
    const id = normalizeId(p.employee_id);
    if (!id) continue;
    profileByKey.set(`${p.company_id || ""}|${id}`, p);
    if (!profileById.has(id)) profileById.set(id, []);
    profileById.get(id).push(p);
  }
  const nameOf = (employeeId, companyId) => {
    const id = normalizeId(employeeId);
    if (id === MAIN_ADMIN_ID) return MAIN_ADMIN_NAME;
    if (id === "system") return "System";
    const exact = profileByKey.get(`${companyId || ""}|${id}`);
    if (exact && exact.full_name) return exact.full_name;
    const candidates = profileById.get(id) || [];
    if (candidates.length === 1 && candidates[0].full_name) {
      return candidates[0].full_name;
    }
    return "";
  };
  // Free-account label: a no-company direct chat whose non-admin
  // member is a free_user profile.
  const resolveCompanyName = (conv) => {
    const named = companyNameOf(conv);
    if (named) return named;
    if (!conv.company_id) {
      const memberIds = (membersByConv.get(conv.id) || [])
        .map((m) => normalizeId(m.employee_id));
      const peer = memberIds.find((id) => id !== MAIN_ADMIN_ID);
      const peerProfiles = peer ? (profileById.get(peer) || []) : [];
      if (peerProfiles.some((p) => p.role === "free_user" && !p.company_id)) {
        return "Free account";
      }
      return companyModule.SQUARE_COMPANY.name;
    }
    return "";
  };

  const byMessage = (rows) => {
    const map = new Map();
    for (const row of rows || []) {
      if (!map.has(row.message_id)) map.set(row.message_id, []);
      map.get(row.message_id).push(row);
    }
    return map;
  };
  const attsBy = byMessage(attRows);
  const readsBy = byMessage(readRows);
  const reactionsBy = byMessage(reactionRows);
  const starsBy = byMessage(starRows);
  const messagesByConv = new Map();
  for (const row of messageRows) {
    if (!messagesByConv.has(row.conversation_id)) {
      messagesByConv.set(row.conversation_id, []);
    }
    const readAt = {};
    const readBy = [];
    for (const r of readsBy.get(row.id) || []) {
      const reader = normalizeId(r.employee_id);
      if (!reader) continue;
      readBy.push(reader);
      if (r.read_at) readAt[reader] = r.read_at;
    }
    let deletedFor = [];
    let mentions = [];
    try {
      deletedFor = Array.isArray(row.deleted_for) ? row.deleted_for
        : JSON.parse(row.deleted_for || "[]");
    } catch { deletedFor = []; }
    try {
      mentions = Array.isArray(row.mentions) ? row.mentions
        : JSON.parse(row.mentions || "[]");
    } catch { mentions = []; }
    messagesByConv.get(row.conversation_id).push({
      id: row.id,
      senderId: row.sender_id,
      authorName: row.author_name || nameOf(row.sender_id, row.company_id),
      kind: row.kind,
      body: row.body || "",
      at: row.created_at,
      replyToId: row.reply_to_id || "",
      editedAt: row.edited_at || "",
      deletedForEveryone: Boolean(row.deleted_for_everyone),
      deletedFor,
      forwarded: Boolean(row.forwarded),
      pinned: Boolean(row.pinned),
      pinnedBy: row.pinned_by || "",
      pinnedAt: row.pinned_at || "",
      mentions,
      reactions: (reactionsBy.get(row.id) || []).map((r) => ({
        employeeId: r.employee_id, emoji: r.emoji, at: r.created_at || "",
      })),
      starredBy: (starsBy.get(row.id) || []).map((r) => r.employee_id),
      readBy,
      readAt,
      attachments: (attsBy.get(row.id) || []).map((a) => ({
        id: a.id, name: a.name, mime: a.mime,
        sizeBytes: Number(a.size_bytes) || 0, createdAt: a.created_at || "",
      })),
    });
  }

  const conversations = convs.map((conv) => ({
    id: conv.id,
    kind: conv.kind,
    name: conv.name || "",
    companyId: conv.company_id || null,
    companyName: resolveCompanyName(conv),
    createdBy: conv.created_by || "",
    createdAt: conv.created_at || "",
    updatedAt: conv.updated_at || "",
    members: (membersByConv.get(conv.id) || []).map((m) => ({
      employeeId: m.employee_id,
      fullName: nameOf(m.employee_id, conv.company_id),
      joinedAt: m.joined_at || "",
    })),
    messages: messagesByConv.get(conv.id) || [],
  }));
  return { conversations, truncated, scanTruncated, optionsAvailable, scanned };
}

// Free-account conversations carry company_id NULL — the same as
// legacy Square rows — so a plain Square-scope filter would pull
// free users' chats with the Main Admin into a Square Company
// Admin backup. Identify them by their free_user member so the
// caller can exclude them from any company-scoped backup (the
// Super Admin all-companies backup keeps them, labelled
// "Free account").
async function freeAccountConversationIds(db, convs) {
  const candidates = (convs || []).filter(
    (c) => !c.company_id && c.kind === "direct");
  if (!candidates.length) return new Set();
  let freeIds = new Set();
  try {
    const profiles = await paginate(db, "profiles",
      { columns: "employee_id,role,company_id" }, 10000);
    freeIds = new Set((profiles || [])
      .filter((p) => p.role === "free_user" && !p.company_id)
      .map((p) => normalizeId(p.employee_id)));
  } catch (error) {
    if (!companyModule.isMissingSchemaError(error)) throw error;
    return new Set();
  }
  if (!freeIds.size) return new Set();
  const memberRows = await selectInChunks(
    db, "msg_members", "conversation_id",
    candidates.map((c) => c.id),
    { columns: "conversation_id,employee_id" });
  const out = new Set();
  for (const row of memberRows) {
    if (freeIds.has(normalizeId(row.employee_id))) out.add(row.conversation_id);
  }
  return out;
}

// Audit: existing user_activity + audit_log mechanisms, best effort
// (auditing must never break the download itself, the same rule as
// every other audit call in the panel). Returns what was written so
// tests can prove the log entry exists.
async function auditBackup(db, { actor, targetEmployeeId, companyId, detail, now }) {
  const written = { activity: false, audit: false };
  const at = (now || new Date()).toISOString();
  try {
    await companyModule.insertRow(db, "user_activity", {
      actor,
      action: "message-backup-download",
      target_employee_id: targetEmployeeId || null,
      detail: detail || {},
      company_id: companyId || null,
      at,
    });
    written.activity = true;
  } catch (error) {
    console.log("ZBOM message backup activity log failed: " + error.message);
  }
  written.audit = await companyModule.audit(db, {
    companyId: companyId || null,
    actor,
    action: "message-backup-download",
    detail: detail || {},
  });
  return written;
}

module.exports = {
  MAX_MESSAGES,
  MAX_SCAN_MESSAGES,
  MAX_CONVERSATIONS,
  XLSX_MIME,
  normalizeId,
  stripMessageFormatting,
  parseBackupOptions,
  rangeLabel,
  inRange,
  dhakaStamp,
  backupFilename,
  formatBytes,
  conversationLabel,
  buildBackup,
  MESSAGE_HEADERS,
  CONVERSATION_HEADERS,
  excelRowsChronological,
  readMeRows,
  buildExcelBuffer,
  buildBackupFile,
  sendDownload,
  loadOnlineBackup,
  freeAccountConversationIds,
  auditBackup,
};
