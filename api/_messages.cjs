// api/_messages.cjs — online Messages (1.0.61, parity Batch B).
//
// Underscore-prefixed so Vercel does NOT treat this as a serverless
// function. Requests arrive through the EXISTING api/state.js function:
// vercel.json rewrites /api/messages/<route> to
// /api/state?__msg=<route> (Vercel Hobby 12-function limit — the site
// stays at exactly 5 functions: login/state/materials/admin/auth).
// Every route is POST with a JSON body (the desktop window.erp message
// payloads, unchanged), so no query-string merging is involved.
//
// Behaviour mirrors desktop Messages (desktop-client/main.cjs
// erp:list-chat-users … erp:open-user-message-attachment) exactly:
//   - Directory = Main Admin + every ACTIVE Supabase profile, sorted by
//     name; the caller is excluded. No credentials ever returned.
//   - 1:1 conversation per pair; opening it marks the peer's messages
//     read for me; readBy drives ✓ / ✓✓ ticks.
//   - Groups: creator + at least one member, name <= 50 chars, system
//     pills, only members read/send, only the creator or the Main
//     Admin adds/removes members, anyone can leave, new members see
//     the full history.
//   - Messaging has NO trial / validity / module-access gate (desktop
//     rule: an expired user must still be able to reach people). Only
//     a signed-in web_user or the Main Admin can use it; guests 401.
//   - Privacy is enforced server-side on every route: a non-member
//     group / attachment answer is indistinguishable from a
//     nonexistent one (same 404 + message as desktop).
//
// Attachments: desktop allows 5 files x 10 MB on the office LAN. The
// web request body cap on Vercel is 4.5 MB and base64 inflates data
// by 4/3, so the honest online cap is: up to 5 files, 3 MB TOTAL per
// message (3 MB -> 4 MB base64, inside the body cap with the JSON
// envelope). Files are stored base64 in msg_attachments (Supabase
// free-plan database; a Storage bucket is the documented future move
// if volume grows) and are only ever returned to a participant of the
// conversation the attachment belongs to. The cap is stated in the
// web UI copy — never a silent failure.
//
// Tables: supabase/zbom-messages-schema.sql (RLS on, no policies,
// server-side secret key only).
//
// Batch C1 (1.0.69) — direct-messaging rules + block/unblock:
//   - Same-company users message DIRECTLY (no friend requests).
//     Cross-company direct messaging is blocked server-side (the
//     peer answers 404, exactly like a nonexistent user). Anyone —
//     company user or free account — can message the Main Admin
//     directly, and the Main Admin can message anyone. The Main
//     Admin can never be blocked.
//   - Block: a blocked person can no longer send direct messages
//     to the blocker, and the blocker cannot send direct messages
//     to someone they blocked until they unblock (WhatsApp-style).
//     Both directions answer the same generic 403 "This message
//     could not be sent." so a blocked sender learns nothing about
//     whether they were blocked. In groups the blocked person's
//     messages are hidden for the blocker only (body + attachments
//     masked server-side, excluded from the blocker's unread
//     count); everyone else sees them normally and group sending
//     itself is never blocked. Unblock anytime; the Main Admin can
//     remove any block between users (blocks list shows all).
//   - Directory: own company + Main Admin; a free account sees only
//     the Main Admin; free accounts never appear in a company
//     directory. The Main Admin directory is Square + free accounts
//     (Employee IDs are only unique inside a company, so other
//     companies are reached through their existing conversation
//     with the Main Admin, or by a unique Employee ID).
//   - Group members must be same-company (+ Main Admin); adding a
//     cross-company or free-account member is rejected. Free
//     accounts cannot create groups — they message the Main Admin.
//   - Table: supabase/zbom-messages-block.sql (message_blocks).
//     Before that SQL runs, messaging works as before and only the
//     block actions answer an honest 503.
"use strict";

const crypto = require("node:crypto");
const auth = require("./_auth.cjs");
const companyModule = require("./_company.cjs");

const MAIN_ADMIN_ID = "31001625";
const MESSAGE_MAX_CHARS = 2000;
const GROUP_NAME_MAX = 50;
const THREAD_PAGE_MAX = 500; // desktop keeps the last 500 per thread
const ATTACHMENT_MAX_FILES = 5;
const ATTACHMENT_MAX_TOTAL_BYTES = 3 * 1024 * 1024; // online cap, see header
const MAX_BODY_BYTES = 4.4 * 1024 * 1024; // under Vercel's 4.5 MB cap

const ROUTES = new Set([
  "directory", "conversations", "thread", "send", "mark-read",
  "groups", "group", "group-create", "group-send", "group-leave",
  "group-add", "group-remove", "attachment",
  "blocks", "block", "unblock",
]);

// Generic cannot-send answer for a blocked direct message (either
// direction). Deliberately identical so the sender cannot tell
// whether they were blocked, blocked the peer, or something else
// refused the message.
const BLOCKED_SEND_MESSAGE = "This message could not be sent.";
const BLOCKS_NOT_READY_MESSAGE =
  "Blocking is not available yet — the Main Admin needs to run supabase/zbom-messages-block.sql in Supabase first.";

// Message formatting (1.0.69): the body stores a small safe markup
// subset — **bold**, _italic_, ~~strikethrough~~ and
// [color=name]text[/color] with a fixed palette — so old plain
// messages stay valid unchanged. Rendering (web + desktop
// renderers) escapes HTML first and only then applies the markup,
// so raw HTML in a message can never inject markup. The server
// only needs the plain-text form for list previews.
const MESSAGE_COLOR_NAMES = [
  "red", "blue", "green", "orange", "purple", "pink", "teal", "brown",
];
function stripMessageFormatting(text) {
  return String(text || "")
    .replace(/\[color=(?:red|blue|green|orange|purple|pink|teal|brown)\]/gi, "")
    .replace(/\[\/color\]/gi, "")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/~~([^~]+)~~/g, "$1")
    .replace(/_([^_]+)_/g, "$1");
}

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

function newId(prefix) {
  return `${prefix}-${Date.now()}-${crypto.randomBytes(4).toString("hex")}`;
}

function pairKey(a, b) {
  return [normalizeId(a), normalizeId(b)].sort().join("|");
}

// Lean session resolution for Messages: main_admin env token, or a
// web_user token whose profile still exists and is active. Expired
// validity does NOT block messaging (desktop rule). Module-access
// rules are not loaded — Messages is not a module-access module.
// Returns null for guest/invalid (caller sends 401). Throws only on
// database failure (caller sends 503 — but a guest with no token at
// all never touches the database, so guest 401 works even while
// Supabase is down).
async function resolveMessageSession(db, req) {
  const header = String((req.headers && req.headers.authorization) || "");
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  const config = auth.loadAdminConfig();
  if (!token || !config.secret) return null;
  const adminUsername = auth.verifyToken(token, config.secret);
  if (adminUsername && adminUsername.toLowerCase() === config.username) {
    return {
      employeeId: MAIN_ADMIN_ID, fullName: "Zakaria Alam Mithu", isMainAdmin: true,
      scope: companyModule.squareScope(
        db ? await companyModule.loadSquareCompany(db) : null),
      role: "main_admin",
    };
  }
  const payload = auth.verifyWebToken(token, config.secret);
  // Temporary-password token: password change only (1.0.66).
  if (!payload || payload.mustChangePassword) return null;
  const employeeId = normalizeId(payload.u);
  const rows = await companyModule.selectRows(db, "profiles", {
    eq: { employee_id: employeeId },
  });
  const profile = companyModule.pickProfileCandidate(rows, payload.cid);
  if (!profile || profile.active === false) return null;
  // Batch B1: Messages are company-internal. The session carries
  // the caller's company scope; the directory and every
  // conversation lookup are filtered by it. The Main Admin stays
  // reachable from every company (and free users can message only
  // the Main Admin); full friend/block rules are Batch C.
  const scope = await companyModule.scopeForProfile(db, profile);
  return {
    employeeId,
    fullName: profile.full_name || employeeId,
    isMainAdmin: employeeId === MAIN_ADMIN_ID,
    scope,
    role: profile.role || "standard_user",
    profile,
  };
}

function mainAdminDirectoryEntry() {
  return {
    employeeId: MAIN_ADMIN_ID,
    fullName: "Zakaria Alam Mithu",
    department: "All Departments",
    designation: "CTM",
    role: "main_admin",
  };
}

// Main Admin + every active profile (desktop listChatUsersFromRegistry
// mirror). A profile row for the Main Admin id never duplicates the
// Main Admin entry.
async function loadDirectory(db, scope, opts = {}) {
  const rows = await companyModule.selectRows(db, "profiles", {
    columns: "employee_id,full_name,department,designation,role,active,company_id",
  });
  const users = [mainAdminDirectoryEntry()];
  // Free users see only the Main Admin. A company user sees their
  // own company plus the Main Admin. The Main Admin (Square scope)
  // sees Square users; other companies reach the Main Admin from
  // their side, and the conversation then belongs to their company.
  if (scope && scope.isFree) return users;
  for (const row of rows || []) {
    if (row.active === false) continue;
    // Free accounts are never in a company directory (they can only
    // message the Main Admin). The Main Admin directory lists them
    // so the Admin can start a conversation with a free account.
    if (row.role === "free_user") {
      if (!opts.isMainAdmin) continue;
    } else if (scope && !companyModule.rowMatchesScope(row, scope)) continue;
    const employeeId = normalizeId(row.employee_id);
    if (!employeeId || employeeId === MAIN_ADMIN_ID) continue;
    users.push({
      employeeId,
      fullName: String(row.full_name || employeeId),
      department: String(row.department || ""),
      designation: String(row.designation || ""),
      role: auth.normalizeRole(row.role),
    });
  }
  users.sort((x, y) => String(x.fullName || "").localeCompare(
    String(y.fullName || ""), undefined, { sensitivity: "base" }));
  return users;
}

function attachmentIsImage(attachment) {
  return String((attachment && attachment.mime) || "").startsWith("image/")
    || /\.(png|jpe?g|gif|bmp|webp)$/i.test((attachment && attachment.name) || "");
}

function attachmentLabel(attachment) {
  if (attachmentIsImage(attachment)) return "📷 Photo";
  return `📎 ${(attachment && attachment.name) || "File"}`;
}

function previewText(message, attachments) {
  if (!message) return "";
  if (message.body) return stripMessageFormatting(message.body);
  const atts = attachments || [];
  if (!atts.length) return "";
  if (atts.length === 1) return attachmentLabel(atts[0]);
  return `📎 ${atts.length} files`;
}

// Validate the incoming attachment list BEFORE anything is stored.
// Same messages as desktop, with the online 3 MB total cap stated.
function validateAttachments(list) {
  if (!Array.isArray(list) || !list.length) return [];
  if (list.length > ATTACHMENT_MAX_FILES) {
    throw new Error("Attach up to 5 files per message.");
  }
  let total = 0;
  return list.map((file) => {
    if (!file || typeof file.name !== "string" || !file.name.trim() || !file.data) {
      throw new Error("An attachment is incomplete.");
    }
    const name = file.name.slice(0, 200);
    const buffer = Buffer.from(String(file.data), "base64");
    if (!buffer.length) throw new Error(`"${name}" is empty.`);
    total += buffer.length;
    if (buffer.length > ATTACHMENT_MAX_TOTAL_BYTES || total > ATTACHMENT_MAX_TOTAL_BYTES) {
      throw new Error(
        `"${name}" is too large for online Messages — up to 3 MB total per message online (the desktop app allows 10 MB per file).`);
    }
    return { name, size: buffer.length, mime: String(file.mime || ""), data: String(file.data) };
  });
}

function createMessageHandlers(deps = {}) {
  const db = deps.db;
  const nowFn = deps.now || (() => new Date());

  async function directoryMap(session) {
    const users = await loadDirectory(db, session && session.scope,
      { isMainAdmin: Boolean(session && session.isMainAdmin) });
    return { users, byId: new Map(users.map((u) => [u.employeeId, u])) };
  }

  // Company a conversation belongs to: the non-Main-Admin side's
  // company. Square user <-> Main Admin is Square; another
  // company's user <-> Main Admin belongs to that company, so the
  // Main Admin reads it as a participant, not via support access.
  function conversationScope(session, peerId) {
    if (session.isMainAdmin && peerId && peerId !== MAIN_ADMIN_ID) {
      // Resolved by the caller from the peer profile when needed;
      // default Square keeps pre-B1 behaviour.
      return session.scope || companyModule.squareScope(null);
    }
    return session.scope || companyModule.squareScope(null);
  }
  function convMatchesSession(conv, session) {
    if (!conv) return false;
    if (session.isMainAdmin) return true; // participant check still applies
    return companyModule.rowMatchesScope(conv, session.scope);
  }

  function peerFallback(employeeId) {
    return { employeeId, fullName: employeeId, department: "", designation: "", role: "standard_user" };
  }

  async function membersOf(conversationId) {
    const rows = await db.select("msg_members", { eq: { conversation_id: conversationId } });
    return (rows || []).map((r) => normalizeId(r.employee_id)).filter(Boolean);
  }

  async function myConversationIds(me) {
    const rows = await db.select("msg_members", { eq: { employee_id: me } });
    return [...new Set((rows || []).map((r) => r.conversation_id).filter(Boolean))];
  }

  async function conversationsByIds(ids) {
    if (!ids.length) return [];
    return db.select("msg_conversations", { in: { column: "id", values: ids } });
  }

  // Desktop message shape: { id, from, authorName, text, at, readBy,
  // attachments: [{id,name,size,mime}], type?: "system" }.
  async function shapeMessages(rows) {
    if (!rows.length) return [];
    const ids = rows.map((r) => r.id);
    const reads = [];
    const atts = [];
    for (let i = 0; i < ids.length; i += 200) {
      const chunk = ids.slice(i, i + 200);
      reads.push(...await db.select("msg_reads", { in: { column: "message_id", values: chunk } }));
      atts.push(...await db.select("msg_attachments", {
        columns: "id,message_id,name,mime,size_bytes,created_at",
        in: { column: "message_id", values: chunk },
      }));
    }
    const readBy = new Map();
    for (const r of reads) {
      if (!readBy.has(r.message_id)) readBy.set(r.message_id, []);
      readBy.get(r.message_id).push(normalizeId(r.employee_id));
    }
    const attBy = new Map();
    for (const a of atts) {
      if (!attBy.has(a.message_id)) attBy.set(a.message_id, []);
      attBy.get(a.message_id).push({
        id: a.id, name: a.name || "", size: Number(a.size_bytes) || 0, mime: a.mime || "",
      });
    }
    return rows.map((r) => ({
      id: r.id,
      ...(r.kind === "system" ? { type: "system" } : {}),
      from: normalizeId(r.sender_id) || r.sender_id,
      authorName: r.author_name || "",
      text: r.body || "",
      at: r.created_at,
      readBy: readBy.get(r.id) || [],
      attachments: attBy.get(r.id) || [],
    }));
  }

  // Latest page of a thread, oldest-first inside the page (desktop
  // keeps the last 500; `before` pages further back by timestamp).
  async function threadMessages(conversationId, body, blockedIds, me) {
    const limit = Math.min(
      Math.max(Number(body && body.limit) || THREAD_PAGE_MAX, 1), THREAD_PAGE_MAX);
    const rows = await db.select("msg_messages", {
      eq: { conversation_id: conversationId },
      order: { column: "created_at", ascending: false },
      limit: limit + 1,
    });
    const hasMore = rows.length > limit;
    const page = rows.slice(0, limit).reverse();
    const messages = await shapeMessages(page);
    // Group mute (1.0.69): a blocked person's group messages are
    // hidden for the blocker only — body and attachments are
    // masked here, server-side, so they never reach the blocker.
    // Direct threads keep their history (new sends are refused
    // instead), so callers pass blockedIds only for groups.
    if (blockedIds && blockedIds.size) {
      for (const m of messages) {
        if (m.type !== "system" && m.from !== me && blockedIds.has(m.from)) {
          m.text = "";
          m.attachments = [];
          m.hiddenBlocked = true;
        }
      }
    }
    return { messages, hasMore };
  }

  async function markThreadRead(conversationId, me) {
    const rows = await db.select("msg_messages", {
      columns: "id,sender_id,kind",
      eq: { conversation_id: conversationId },
    });
    const others = (rows || []).filter(
      (r) => r.kind !== "system" && normalizeId(r.sender_id) !== me);
    if (!others.length) return 0;
    const mine = await db.select("msg_reads", { eq: { employee_id: me } });
    const readIds = new Set((mine || []).map((r) => r.message_id));
    const unread = others.filter((r) => !readIds.has(r.id));
    const at = nowFn().toISOString();
    const convRows = await companyModule.selectRows(db, "msg_conversations", {
      eq: { id: conversationId }, limit: 1,
    });
    const companyId = (convRows[0] && convRows[0].company_id) || null;
    for (const r of unread) {
      await companyModule.insertRow(db, "msg_reads", {
        message_id: r.id, employee_id: me, read_at: at, company_id: companyId,
      });
    }
    return unread.length;
  }

  async function unreadCount(conversationId, me, myReadIds, blockedIds) {
    const rows = await db.select("msg_messages", {
      columns: "id,sender_id,kind",
      eq: { conversation_id: conversationId },
    });
    return (rows || []).filter((r) => r.kind !== "system"
      && normalizeId(r.sender_id) !== me && !myReadIds.has(r.id)
      && !(blockedIds && blockedIds.has(normalizeId(r.sender_id)))).length;
  }

  async function lastMessage(conversationId) {
    const rows = await db.select("msg_messages", {
      eq: { conversation_id: conversationId },
      order: { column: "created_at", ascending: false },
      limit: 1,
    });
    const last = rows[0] || null;
    if (!last) return { row: null, attachments: [], count: 0 };
    const atts = await db.select("msg_attachments", {
      columns: "id,message_id,name,mime,size_bytes",
      eq: { message_id: last.id },
    });
    const all = await db.select("msg_messages", {
      columns: "id", eq: { conversation_id: conversationId },
    });
    return { row: last, attachments: atts || [], count: (all || []).length };
  }

  async function findDirect(session, peerId) {
    const me = session.employeeId;
    const key = pairKey(me, peerId);
    const rows = await companyModule.selectRows(db, "msg_conversations", {
      eq: { pair_key: key },
    });
    const list = (rows || []).filter((conv) => convMatchesSession(conv, session));
    if (!list.length) return null;
    if (list.length === 1) return list[0];
    // Same pair in two companies (e.g. Main Admin + an Employee ID
    // that exists twice): prefer the caller's own company scope.
    return list.find((conv) => companyModule.rowMatchesScope(conv, session.scope))
      || list[0];
  }

  async function ensureDirect(session, peerId) {
    const me = session.employeeId;
    const existing = await findDirect(session, peerId);
    if (existing) return existing;
    const at = nowFn().toISOString();
    let scope = conversationScope(session, peerId);
    if (session.isMainAdmin && peerId !== MAIN_ADMIN_ID) {
      // A conversation the Main Admin starts with another company's
      // user (or a free account) belongs to that user's company.
      const peerRows = await companyModule.selectRows(db, "profiles", {
        eq: { employee_id: peerId },
      });
      const active = (peerRows || []).filter((r) => r.active !== false);
      if (active.length === 1) {
        scope = await companyModule.scopeForProfile(db, active[0]);
      }
    }
    const conv = await companyModule.insertRow(db, "msg_conversations", {
      id: newId("udm"), kind: "direct", name: "", pair_key: pairKey(me, peerId),
      created_by: me, created_at: at, updated_at: at,
      company_id: scope.isFree ? null : scope.companyId,
    });
    await companyModule.insertRow(db, "msg_members", {
      conversation_id: conv.id, employee_id: me, joined_at: at,
      company_id: conv.company_id || null,
    });
    await companyModule.insertRow(db, "msg_members", {
      conversation_id: conv.id, employee_id: peerId, joined_at: at,
      company_id: conv.company_id || null,
    });
    return conv;
  }

  async function insertMessage(conversationId, session, text, attachments, kind = "user") {
    const at = nowFn().toISOString();
    const convRows = await companyModule.selectRows(db, "msg_conversations", {
      eq: { id: conversationId }, limit: 1,
    });
    const companyId = (convRows[0] && convRows[0].company_id) || null;
    const row = await companyModule.insertRow(db, "msg_messages", {
      id: newId("umsg"),
      conversation_id: conversationId,
      sender_id: kind === "system" ? "system" : session.employeeId,
      author_name: session.fullName || "",
      kind,
      body: text,
      created_at: at,
      company_id: companyId,
    });
    for (const file of attachments || []) {
      await companyModule.insertRow(db, "msg_attachments", {
        id: newId("att"),
        message_id: row.id,
        conversation_id: conversationId,
        name: file.name,
        mime: file.mime || "",
        size_bytes: file.size,
        data_base64: file.data,
        created_at: at,
        company_id: companyId,
      });
    }
    if (kind !== "system") {
      await companyModule.insertRow(db, "msg_reads", {
        message_id: row.id, employee_id: session.employeeId, read_at: at,
        company_id: companyId,
      });
    }
    await db.update("msg_conversations", { id: conversationId }, { updated_at: at });
    return row;
  }

  function systemSession(session) {
    return { employeeId: "system", fullName: session.fullName || "" };
  }

  async function groupSummary(conv, byId, me, myReadIds, blockedIds) {
    const memberIds = await membersOf(conv.id);
    const members = memberIds.map((id) => byId.get(id) || peerFallback(id));
    const last = await lastMessage(conv.id);
    const lastFrom = last.row ? normalizeId(last.row.sender_id) : "";
    const lastHidden = Boolean(last.row && last.row.kind !== "system"
      && lastFrom && lastFrom !== me && blockedIds && blockedIds.has(lastFrom));
    return {
      id: conv.id,
      name: conv.name || "",
      members,
      memberCount: members.length,
      createdBy: normalizeId(conv.created_by),
      createdAt: conv.created_at,
      unread: await unreadCount(conv.id, me, myReadIds, blockedIds),
      messageCount: last.count,
      lastMessage: lastHidden ? "🚫 Blocked message hidden"
        : previewText(last.row, last.attachments),
      lastMessageFrom: last.row ? normalizeId(last.row.sender_id) || last.row.sender_id : "",
      lastMessageFromName: lastHidden ? "" : (last.row ? (last.row.author_name || "") : ""),
      lastMessageAt: last.row ? last.row.created_at : "",
      lastMessageHasAttachments: last.attachments.length > 0,
    };
  }

  async function myReadIdSet(me) {
    const rows = await db.select("msg_reads", { eq: { employee_id: me } });
    return new Set((rows || []).map((r) => r.message_id));
  }

  // A group the caller is not a member of answers exactly like a
  // group that does not exist (desktop: "That group was not found.").
  async function memberGroup(session, groupId) {
    const id = String(groupId || "").trim().toLowerCase();
    if (!id) return null;
    const rows = await companyModule.selectRows(db, "msg_conversations", { eq: { id }, limit: 1 });
    const conv = rows[0] || null;
    if (!conv || conv.kind !== "group") return null;
    // Another company's group is indistinguishable from missing,
    // even if the caller somehow knows its ID.
    if (!convMatchesSession(conv, session)) return null;
    const memberIds = await membersOf(conv.id);
    if (!memberIds.includes(session.employeeId)) return null;
    return { conv, memberIds };
  }

  function canManage(conv, session) {
    return normalizeId(conv.created_by) === session.employeeId || session.isMainAdmin;
  }

  // ---- Block / unblock (1.0.69, Batch C1) ----
  // Rows live in message_blocks (supabase/zbom-messages-block.sql).
  // Before that SQL runs the table is missing: read paths degrade
  // to "no blocks" so messaging keeps working, and the block
  // actions answer an honest 503 (BLOCKS_NOT_READY_MESSAGE).
  function isBlocksMissing(error) {
    return companyModule.isMissingSchemaError(error)
      || /message_blocks/i.test(String((error && error.message) || ""));
  }
  // All block rows, or null when the table does not exist yet.
  async function loadBlockRows() {
    try {
      return await db.select("message_blocks", {});
    } catch (error) {
      if (isBlocksMissing(error)) return null;
      throw error;
    }
  }
  // Does a stored block row belong to this session's company? The
  // Main Admin sees every block; a free account only its own
  // NULL-company rows; a company user their company's rows (a
  // NULL-company row is a legacy Square row).
  function blockRowInScope(row, session) {
    if (session.isMainAdmin) return true;
    const scope = session.scope;
    if (!scope || scope.isFree) return !row.company_id;
    if (!row.company_id) return scope.isSquare === true;
    return String(row.company_id) === String(scope.companyId || "");
  }
  // Employee IDs this session has blocked (for masking / unread /
  // UI state). Empty before the SQL runs.
  async function myBlockedIds(session) {
    const rows = await loadBlockRows();
    if (!rows) return new Set();
    return new Set(rows
      .filter((r) => normalizeId(r.blocker_id) === session.employeeId
        && blockRowInScope(r, session))
      .map((r) => normalizeId(r.blocked_id))
      .filter(Boolean));
  }
  // Is `blockedId` blocked by `blockerId` in the given company?
  // The Main Admin is never blockable and can always send, so any
  // pair involving the Main Admin as the blocked side — or as the
  // sender checking the reverse — is answered by the callers'
  // admin exceptions, never by a stored row.
  async function blockExists(blockerId, blockedId, companyId) {
    const rows = await loadBlockRows();
    if (!rows) return false;
    return rows.some((r) => normalizeId(r.blocker_id) === blockerId
      && normalizeId(r.blocked_id) === blockedId
      && (!r.company_id || !companyId
        || String(r.company_id) === String(companyId)));
  }
  // Direct-send block gate. Returns true when the send must be
  // refused with the generic cannot-send answer: the recipient
  // blocked the sender, or the sender blocked the recipient and
  // has not unblocked yet. Anyone can message the Main Admin and
  // the Main Admin can message anyone, so admin pairs never refuse.
  async function directSendBlocked(session, peerId) {
    const me = session.employeeId;
    if (session.isMainAdmin || peerId === MAIN_ADMIN_ID) return false;
    const companyId = session.scope && !session.scope.isFree
      ? session.scope.companyId : null;
    if (await blockExists(peerId, me, companyId)) return true;
    if (await blockExists(me, peerId, companyId)) return true;
    return false;
  }
  // Active profile rows for an Employee ID across companies.
  async function profilesFor(employeeId) {
    const rows = await companyModule.selectRows(db, "profiles", {
      eq: { employee_id: employeeId },
    });
    return (rows || []).filter((r) => r.active !== false);
  }
  function profileDirectoryEntry(row) {
    return {
      employeeId: normalizeId(row.employee_id),
      fullName: String(row.full_name || row.employee_id),
      department: String(row.department || ""),
      designation: String(row.designation || ""),
      role: auth.normalizeRole(row.role),
    };
  }
  // Resolve a direct-message peer outside the caller's directory.
  // Only the Main Admin may start a conversation with someone
  // outside their directory (another company / a free account):
  // the Employee ID must identify exactly one active profile, or
  // an existing conversation must already disambiguate it. For
  // everyone else an out-of-directory peer is indistinguishable
  // from a nonexistent user (cross-company / free-account rule).
  async function resolveOutOfDirectoryPeer(session, peerId) {
    if (!session.isMainAdmin) return null;
    const conv = await findDirect(session, peerId);
    if (conv) {
      const memberIds = await membersOf(conv.id);
      if (!memberIds.includes(session.employeeId)) return null;
      const rows = await profilesFor(peerId);
      const match = rows.find((r) => conv.company_id
        ? String(r.company_id || "") === String(conv.company_id)
        : !r.company_id) || rows[0];
      return match ? profileDirectoryEntry(match) : peerFallback(peerId);
    }
    const rows = await profilesFor(peerId);
    if (rows.length !== 1) return null;
    return profileDirectoryEntry(rows[0]);
  }
  // Company a new direct conversation with this peer belongs to
  // when the Main Admin starts it (the peer's company; free
  // accounts and Square stay NULL/Square as before).
  async function peerCompanyScope(peerId) {
    const rows = await profilesFor(peerId);
    if (rows.length !== 1) return null;
    return companyModule.scopeForProfile(db, rows[0]);
  }

  const handlers = {
    async directory(session) {
      const { users } = await directoryMap(session);
      return { status: 200, payload: { ok: true, users: users.filter((u) => u.employeeId !== session.employeeId) } };
    },

    async conversations(session) {
      const me = session.employeeId;
      const { byId } = await directoryMap(session);
      const convs = (await conversationsByIds(await myConversationIds(me)))
        .filter((c) => c.kind === "direct" && convMatchesSession(c, session));
      const myReadIds = await myReadIdSet(me);
      const blockedIds = await myBlockedIds(session);
      const out = [];
      for (const conv of convs) {
        const memberIds = await membersOf(conv.id);
        if (!memberIds.includes(me)) continue;
        const peerId = memberIds.find((p) => p !== me) || "";
        const last = await lastMessage(conv.id);
        let peer = byId.get(peerId);
        if (!peer && session.isMainAdmin) {
          // Another company's user (or a free account) who wrote to
          // the Main Admin: show their real name in the list.
          peer = await resolveOutOfDirectoryPeer(session, peerId);
        }
        out.push({
          key: pairKey(me, peerId),
          peer: peer || peerFallback(peerId),
          blocked: blockedIds.has(peerId),
          unread: await unreadCount(conv.id, me, myReadIds, blockedIds),
          messageCount: last.count,
          lastMessage: previewText(last.row, last.attachments),
          lastMessageFrom: last.row ? normalizeId(last.row.sender_id) : "",
          lastMessageAt: last.row ? last.row.created_at : "",
          lastMessageHasAttachments: last.attachments.length > 0,
        });
      }
      out.sort((a, b) => String(b.lastMessageAt || "").localeCompare(String(a.lastMessageAt || "")));
      return { status: 200, payload: { ok: true, conversations: out, totalUnread: out.reduce((s, c) => s + c.unread, 0) } };
    },

    async thread(session, body) {
      const me = session.employeeId;
      const peerId = normalizeId(body && body.with);
      if (!peerId) return { status: 400, payload: { ok: false, message: "Choose a user to message." } };
      if (peerId === me) return { status: 400, payload: { ok: false, message: "You cannot message yourself." } };
      const { byId } = await directoryMap(session);
      let peer = byId.get(peerId);
      const conv = await findDirect(session, peerId);
      if (!peer) {
        // Outside the directory: only the Main Admin may open a
        // conversation there (another company / free account).
        // For everyone else this is the cross-company / free-user
        // rule — the same 404 as a nonexistent user, even when an
        // old conversation exists.
        peer = await resolveOutOfDirectoryPeer(session, peerId);
      }
      if (!peer) return { status: 404, payload: { ok: false, message: "That user was not found." } };
      const blockedByMe = (await myBlockedIds(session)).has(peerId);
      if (!conv) {
        return { status: 200, payload: { ok: true, peer, blockedByMe, conversation: { key: pairKey(me, peerId), participants: [me, peerId].sort(), messages: [] } } };
      }
      // Opening the conversation marks the peer's messages read (desktop).
      await markThreadRead(conv.id, me);
      const { messages, hasMore } = await threadMessages(conv.id, body);
      return { status: 200, payload: { ok: true, peer, blockedByMe, conversation: { key: pairKey(me, peerId), participants: [me, peerId].sort(), messages }, hasMore } };
    },

    async send(session, body) {
      const me = session.employeeId;
      const to = normalizeId(body && body.to);
      const text = String((body && body.text) || "").trim();
      let attachments;
      try { attachments = validateAttachments((body && body.attachments) || []); }
      catch (error) { return { status: 400, payload: { ok: false, message: error.message } }; }
      if (!text && !attachments.length) return { status: 400, payload: { ok: false, message: "Write a message or attach a file first." } };
      if (text.length > MESSAGE_MAX_CHARS) return { status: 400, payload: { ok: false, message: "Please keep the message under 2000 characters." } };
      if (!to) return { status: 400, payload: { ok: false, message: "Choose a user to message." } };
      if (to === me) return { status: 400, payload: { ok: false, message: "You cannot message yourself." } };
      const { byId } = await directoryMap(session);
      if (!byId.has(to)) {
        // Same-company direct messaging only; a free account
        // reaches only the Main Admin. The Main Admin may message
        // anyone (unique Employee ID or existing conversation).
        const peer = await resolveOutOfDirectoryPeer(session, to);
        if (!peer) {
          return { status: 404, payload: { ok: false, message: "That user was not found." } };
        }
      }
      if (await directSendBlocked(session, to)) {
        return { status: 403, payload: { ok: false, message: BLOCKED_SEND_MESSAGE } };
      }
      const conv = await ensureDirect(session, to);
      await insertMessage(conv.id, session, text, attachments);
      const { messages, hasMore } = await threadMessages(conv.id, body);
      return { status: 200, payload: { ok: true, conversation: { key: pairKey(me, to), participants: [me, to].sort(), messages }, hasMore, message: "Message sent." } };
    },

    async "mark-read"(session, body) {
      const me = session.employeeId;
      const peerId = normalizeId(body && body.with);
      if (!peerId || peerId === me) return { status: 400, payload: { ok: false, message: "Choose a user to message." } };
      const conv = await findDirect(session, peerId);
      if (!conv) return { status: 200, payload: { ok: true, unread: 0 } };
      await markThreadRead(conv.id, me);
      const unread = await unreadCount(conv.id, me, await myReadIdSet(me));
      return { status: 200, payload: { ok: true, unread } };
    },

    async groups(session) {
      const me = session.employeeId;
      const { byId } = await directoryMap(session);
      const convs = (await conversationsByIds(await myConversationIds(me)))
        .filter((c) => c.kind === "group" && convMatchesSession(c, session));
      const myReadIds = await myReadIdSet(me);
      const blockedIds = await myBlockedIds(session);
      const out = [];
      for (const conv of convs) {
        out.push(await groupSummary(conv, byId, me, myReadIds, blockedIds));
      }
      out.sort((a, b) => String(b.lastMessageAt || "").localeCompare(String(a.lastMessageAt || "")));
      return { status: 200, payload: { ok: true, groups: out, totalUnread: out.reduce((s, g) => s + g.unread, 0) } };
    },

    async group(session, body) {
      const found = await memberGroup(session, body && body.id);
      if (!found) return { status: 404, payload: { ok: false, message: "That group was not found." } };
      await markThreadRead(found.conv.id, session.employeeId);
      const { byId } = await directoryMap(session);
      const blockedIds = await myBlockedIds(session);
      const summary = await groupSummary(found.conv, byId, session.employeeId,
        await myReadIdSet(session.employeeId), blockedIds);
      const { messages, hasMore } = await threadMessages(
        found.conv.id, body, blockedIds, session.employeeId);
      return { status: 200, payload: { ok: true, group: { ...summary, messages }, hasMore } };
    },

    async "group-create"(session, body) {
      const me = session.employeeId;
      if (session.scope && session.scope.isFree) {
        return { status: 403, payload: { ok: false, message: "Free accounts can message the Main Admin directly. Groups are for company users." } };
      }
      const name = String((body && body.name) || "").trim();
      if (!name) return { status: 400, payload: { ok: false, message: "Give the group a name." } };
      if (name.length > GROUP_NAME_MAX) return { status: 400, payload: { ok: false, message: "Keep the group name under 50 characters." } };
      const memberIds = [...new Set(((body && body.members) || []).map(normalizeId).filter(Boolean))]
        .filter((m) => m !== me);
      if (!memberIds.length) return { status: 400, payload: { ok: false, message: "Choose at least one other member." } };
      const { byId } = await directoryMap(session);
      if (memberIds.some((m) => !byId.has(m))) {
        return { status: 404, payload: { ok: false, message: "That user was not found." } };
      }
      // Members are same-company (+ Main Admin) by directory
      // construction; a free account can never be a group member.
      if (memberIds.some((m) => (byId.get(m) || {}).role === "free_user")) {
        return { status: 404, payload: { ok: false, message: "That user was not found." } };
      }
      const at = nowFn().toISOString();
      const scope = session.scope || companyModule.squareScope(null);
      const conv = await companyModule.insertRow(db, "msg_conversations", {
        id: newId("ugrp"), kind: "group", name, pair_key: null,
        created_by: me, created_at: at, updated_at: at,
        company_id: scope.isFree ? null : scope.companyId,
      });
      for (const memberId of [me, ...memberIds].sort()) {
        await companyModule.insertRow(db, "msg_members", {
          conversation_id: conv.id, employee_id: memberId, joined_at: at,
          company_id: conv.company_id || null,
        });
      }
      await insertMessage(conv.id, systemSession(session),
        `${session.fullName || me} created the group`, [], "system");
      const blockedIds = await myBlockedIds(session);
      const summary = await groupSummary(conv, byId, me, await myReadIdSet(me), blockedIds);
      const { messages } = await threadMessages(conv.id, body, blockedIds, me);
      return { status: 200, payload: { ok: true, group: { ...summary, messages } } };
    },

    async "group-send"(session, body) {
      const text = String((body && body.text) || "").trim();
      let attachments;
      try { attachments = validateAttachments((body && body.attachments) || []); }
      catch (error) { return { status: 400, payload: { ok: false, message: error.message } }; }
      if (!text && !attachments.length) return { status: 400, payload: { ok: false, message: "Write a message or attach a file first." } };
      if (text.length > MESSAGE_MAX_CHARS) return { status: 400, payload: { ok: false, message: "Please keep the message under 2000 characters." } };
      if (!String((body && body.groupId) || "").trim()) {
        return { status: 400, payload: { ok: false, message: "Choose a group to message." } };
      }
      const found = await memberGroup(session, body.groupId);
      if (!found) return { status: 404, payload: { ok: false, message: "That group was not found." } };
      await insertMessage(found.conv.id, session, text, attachments);
      const { byId } = await directoryMap(session);
      const blockedIds = await myBlockedIds(session);
      const summary = await groupSummary(found.conv, byId, session.employeeId,
        await myReadIdSet(session.employeeId), blockedIds);
      const { messages, hasMore } = await threadMessages(
        found.conv.id, body, blockedIds, session.employeeId);
      return { status: 200, payload: { ok: true, group: { ...summary, messages }, hasMore, message: "Message sent." } };
    },

    async "group-leave"(session, body) {
      const found = await memberGroup(session, body && body.id);
      if (!found) return { status: 404, payload: { ok: false, message: "That group was not found." } };
      await db.remove("msg_members", {
        conversation_id: found.conv.id, employee_id: session.employeeId,
      });
      await insertMessage(found.conv.id, systemSession(session),
        `${session.fullName || session.employeeId} left the group`, [], "system");
      return { status: 200, payload: { ok: true } };
    },

    async "group-add"(session, body) {
      const me = session.employeeId;
      const memberIds = [...new Set(((body && body.members) || []).map(normalizeId).filter(Boolean))]
        .filter((m) => m !== me);
      if (!memberIds.length) return { status: 400, payload: { ok: false, message: "Choose at least one user to add." } };
      const { byId } = await directoryMap(session);
      if (memberIds.some((m) => !byId.has(m))) {
        return { status: 404, payload: { ok: false, message: "That user was not found." } };
      }
      const found = await memberGroup(session, body && body.id);
      if (!found) return { status: 404, payload: { ok: false, message: "That group was not found." } };
      if (!canManage(found.conv, session)) {
        return { status: 403, payload: { ok: false, message: "Only the group creator or the Main Admin can add members." } };
      }
      // Added members must belong to the group's company (the Main
      // Admin may join any group). This stops the Main Admin —
      // whose directory is Square — adding a Square user to
      // another company's group, and keeps free accounts out.
      for (const memberId of memberIds) {
        if (memberId === MAIN_ADMIN_ID) continue;
        if ((byId.get(memberId) || {}).role === "free_user") {
          return { status: 404, payload: { ok: false, message: "That user was not found." } };
        }
        const rows = await profilesFor(memberId);
        const groupCompanyId = found.conv.company_id || null;
        const matches = rows.some((r) => r.role !== "free_user"
          && (groupCompanyId
            ? String(r.company_id || "") === String(groupCompanyId)
            : !r.company_id));
        if (!matches) {
          return { status: 404, payload: { ok: false, message: "That user was not found." } };
        }
      }
      const added = memberIds.filter((m) => !found.memberIds.includes(m));
      if (!added.length) return { status: 400, payload: { ok: false, message: "Those users are already members." } };
      const at = nowFn().toISOString();
      for (const memberId of added) {
        await companyModule.insertRow(db, "msg_members", {
          conversation_id: found.conv.id, employee_id: memberId, joined_at: at,
          company_id: found.conv.company_id || null,
        });
      }
      const names = added.map((m) => (byId.get(m) || {}).fullName || m).join(", ");
      await insertMessage(found.conv.id, systemSession(session),
        `${session.fullName || me} added ${names}`, [], "system");
      const blockedIds = await myBlockedIds(session);
      const summary = await groupSummary(found.conv, byId, me, await myReadIdSet(me), blockedIds);
      const { messages } = await threadMessages(found.conv.id, body, blockedIds, me);
      return { status: 200, payload: { ok: true, group: { ...summary, messages } } };
    },

    async "group-remove"(session, body) {
      const me = session.employeeId;
      const target = normalizeId(body && body.member);
      if (!target) return { status: 400, payload: { ok: false, message: "Choose a member to remove." } };
      if (target === me) return { status: 400, payload: { ok: false, message: "Use Leave group to remove yourself." } };
      const found = await memberGroup(session, body && body.id);
      if (!found) return { status: 404, payload: { ok: false, message: "That group was not found." } };
      if (!canManage(found.conv, session)) {
        return { status: 403, payload: { ok: false, message: "Only the group creator or the Main Admin can remove members." } };
      }
      if (!found.memberIds.includes(target)) {
        return { status: 400, payload: { ok: false, message: "That user is not a member." } };
      }
      const { byId } = await directoryMap(session);
      const targetName = (byId.get(target) || {}).fullName || target;
      await db.remove("msg_members", { conversation_id: found.conv.id, employee_id: target });
      await insertMessage(found.conv.id, systemSession(session),
        `${session.fullName || me} removed ${targetName}`, [], "system");
      const blockedIds = await myBlockedIds(session);
      const summary = await groupSummary(found.conv, byId, me, await myReadIdSet(me), blockedIds);
      const { messages } = await threadMessages(found.conv.id, body, blockedIds, me);
      return { status: 200, payload: { ok: true, group: { ...summary, messages } } };
    },

    // Blocked users list. A normal user sees only their own
    // blocks; the Main Admin sees every block (and can remove
    // any of them with unblock + blocker). Entries carry the
    // blocked person's directory details where known.
    async blocks(session) {
      const rows = await loadBlockRows();
      if (!rows) {
        return { status: 503, payload: { ok: false, message: BLOCKS_NOT_READY_MESSAGE } };
      }
      const mine = rows.filter((r) => session.isMainAdmin
        || (normalizeId(r.blocker_id) === session.employeeId
          && blockRowInScope(r, session)));
      const { byId } = await directoryMap(session);
      const blocked = [];
      for (const row of mine) {
        const blockedId = normalizeId(row.blocked_id);
        const blockerId = normalizeId(row.blocker_id);
        let entry = byId.get(blockedId);
        if (!entry) {
          const profiles = await profilesFor(blockedId);
          const match = profiles.find((r) => row.company_id
            ? String(r.company_id || "") === String(row.company_id)
            : !r.company_id) || profiles[0];
          entry = match ? profileDirectoryEntry(match) : peerFallback(blockedId);
        }
        let blockerName = "";
        if (session.isMainAdmin) {
          const blockerEntry = byId.get(blockerId);
          if (blockerEntry) blockerName = blockerEntry.fullName;
          else {
            const profiles = await profilesFor(blockerId);
            blockerName = (profiles[0] && profiles[0].full_name) || blockerId;
          }
        }
        blocked.push({
          ...entry,
          blockedAt: row.created_at || "",
          ...(session.isMainAdmin
            ? { blockerId, blockerName, companyId: row.company_id || null }
            : {}),
        });
      }
      blocked.sort((a, b) => String(a.fullName || "").localeCompare(
        String(b.fullName || ""), undefined, { sensitivity: "base" }));
      return { status: 200, payload: { ok: true, blocked, isMainAdmin: session.isMainAdmin } };
    },

    async block(session, body) {
      const me = session.employeeId;
      const target = normalizeId(body && (body.blocked || body.with || body.employeeId));
      if (!target) return { status: 400, payload: { ok: false, message: "Choose a user to block." } };
      if (target === me) return { status: 400, payload: { ok: false, message: "You cannot block yourself." } };
      if (target === MAIN_ADMIN_ID) {
        return { status: 400, payload: { ok: false, message: "The Main Admin cannot be blocked." } };
      }
      const rows = await loadBlockRows();
      if (!rows) {
        return { status: 503, payload: { ok: false, message: BLOCKS_NOT_READY_MESSAGE } };
      }
      // The target must be someone the caller can actually reach:
      // in their directory, a group co-member, or (Main Admin) any
      // unique active profile. Anything else is the usual 404.
      const { byId } = await directoryMap(session);
      let targetProfile = null;
      if (!byId.has(target)) {
        let reachable = false;
        if (session.isMainAdmin) {
          const profiles = await profilesFor(target);
          if (profiles.length === 1) { reachable = true; targetProfile = profiles[0]; }
        }
        if (!reachable) {
          const myGroups = (await conversationsByIds(await myConversationIds(me)))
            .filter((c) => c.kind === "group");
          for (const conv of myGroups) {
            const memberIds = await membersOf(conv.id);
            if (memberIds.includes(target)) { reachable = true; break; }
          }
        }
        if (!reachable) {
          return { status: 404, payload: { ok: false, message: "That user was not found." } };
        }
      }
      if ((await myBlockedIds(session)).has(target)) {
        return { status: 200, payload: { ok: true, message: "That user is already blocked." } };
      }
      // Company recorded on the row: the blocker's company; for a
      // Main Admin block, the blocked person's company.
      let companyId = session.scope && !session.scope.isFree
        ? session.scope.companyId : null;
      if (session.isMainAdmin) {
        const scope = targetProfile
          ? await companyModule.scopeForProfile(db, targetProfile)
          : await peerCompanyScope(target);
        companyId = scope && !scope.isFree ? scope.companyId : null;
      }
      try {
        await db.insert("message_blocks", {
          company_id: companyId,
          blocker_id: me,
          blocked_id: target,
          created_at: nowFn().toISOString(),
        });
      } catch (error) {
        if (isBlocksMissing(error)) {
          return { status: 503, payload: { ok: false, message: BLOCKS_NOT_READY_MESSAGE } };
        }
        // Unique-pair race: already blocked is success.
        if (!/duplicate|unique|23505/i.test(String(error.message || error.code || ""))) throw error;
      }
      const name = (byId.get(target) || {}).fullName || target;
      return { status: 200, payload: { ok: true, message: `${name} is blocked. They can no longer message you directly, and their group messages are hidden for you.` } };
    },

    // Unblock: own block anytime. The Main Admin may also pass
    // `blocker` to remove a block between two other users; a
    // non-admin `blocker` value is ignored (own blocks only).
    async unblock(session, body) {
      const me = session.employeeId;
      const target = normalizeId(body && (body.blocked || body.with || body.employeeId));
      if (!target) return { status: 400, payload: { ok: false, message: "Choose a user to unblock." } };
      const rows = await loadBlockRows();
      if (!rows) {
        return { status: 503, payload: { ok: false, message: BLOCKS_NOT_READY_MESSAGE } };
      }
      const blocker = session.isMainAdmin
        ? (normalizeId(body && body.blocker) || me) : me;
      const companyId = body && body.companyId ? String(body.companyId) : null;
      const matching = rows.filter((r) => normalizeId(r.blocker_id) === blocker
        && normalizeId(r.blocked_id) === target
        && (session.isMainAdmin || blockRowInScope(r, session))
        && (!companyId || String(r.company_id || "") === companyId));
      if (!matching.length) {
        return { status: 200, payload: { ok: true, message: "That user is not blocked." } };
      }
      for (const row of matching) {
        // Remove by the full stored key so another company's pair
        // with the same Employee IDs is never touched. A NULL
        // company needs the isNull form (eq null never matches).
        const eq = { blocker_id: row.blocker_id, blocked_id: row.blocked_id };
        const opts = {};
        if (row.company_id) eq.company_id = row.company_id;
        else opts.isNull = ["company_id"];
        await db.remove("message_blocks", eq, opts);
      }
      return { status: 200, payload: { ok: true, message: "Block removed. Direct messages are open again." } };
    },

    // Desktop getUserMessageAttachment shape: { ok, name, mime, size,
    // dataUrl }. `with` is a peer employeeId (1:1) or a group id —
    // exactly the desktop container rule. Only a participant of that
    // conversation can read the file; everyone else gets the same
    // 404 as a nonexistent attachment.
    async attachment(session, body) {
      const me = session.employeeId;
      const withValue = normalizeId(body && body.with);
      const attachmentId = String((body && body.attachmentId) || "");
      const unavailable = { status: 404, payload: { ok: false, message: "This attachment is not available." } };
      if (!withValue || !attachmentId) return unavailable;
      let conv = null;
      if (withValue.startsWith("ugrp-")) {
        const found = await memberGroup(session, withValue);
        if (!found) return unavailable;
        conv = found.conv;
      } else {
        conv = await findDirect(session, withValue);
        if (!conv) return unavailable;
        const memberIds = await membersOf(conv.id);
        if (!memberIds.includes(me)) return unavailable;
      }
      const rows = await db.select("msg_attachments", { eq: { id: attachmentId }, limit: 1 });
      const att = rows[0] || null;
      if (!att || att.conversation_id !== conv.id) return unavailable;
      if (conv.kind === "group") {
        const msgRows = await db.select("msg_messages", {
          columns: "id,sender_id", eq: { id: att.message_id }, limit: 1,
        });
        const senderId = normalizeId(msgRows[0] && msgRows[0].sender_id);
        if (senderId && senderId !== me
          && (await myBlockedIds(session)).has(senderId)) return unavailable;
      }
      const size = Buffer.from(String(att.data_base64 || ""), "base64").length;
      return {
        status: 200,
        payload: {
          ok: true,
          name: att.name || "",
          mime: att.mime || "",
          size,
          dataUrl: `data:${att.mime || "application/octet-stream"};base64,${att.data_base64 || ""}`,
        },
      };
    },
  };

  return handlers;
}

// Entry point called from api/state.js for ?__msg=<route>.
// Auth is checked before the method/body so a guest always gets 401
// (never 404/405/503 for a known route); an unknown route is 404.
async function dispatchMessages(req, res, routeName, deps = {}) {
  if (!ROUTES.has(routeName)) {
    sendJson(res, 404, { ok: false, message: "Not found." });
    return;
  }
  let db = deps.db || null;
  if (!db) {
    // Lazy require: _admin.cjs owns the Supabase client factory.
    try { db = require("./_admin.cjs").createSupabaseDb(); }
    catch (error) {
      // No database configured: a tokenless guest still gets 401.
      const header = String((req.headers && req.headers.authorization) || "");
      if (!header.startsWith("Bearer ") || !header.slice(7).trim()) {
        sendJson(res, 401, { ok: false, message: "Please sign in to message other users." });
        return;
      }
      sendJson(res, 503, { ok: false, message: "Messages are not available right now. Please try again later." });
      return;
    }
  }
  let session;
  try {
    session = await resolveMessageSession(db, req);
  } catch (error) {
    console.log("ZBOM messages session failed: " + error.message);
    sendJson(res, 503, { ok: false, message: "Messages are not available right now. Please try again later." });
    return;
  }
  if (!session) {
    sendJson(res, 401, { ok: false, message: "Please sign in to message other users." });
    return;
  }
  if (req.method !== "POST") {
    res.writeHead(405, { Allow: "POST", "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify({ ok: false, message: "Method Not Allowed" }));
    return;
  }
  const body = await readJsonBody(req);
  if (body === null) {
    sendJson(res, 400, { ok: false, message: "The message could not be read. Attachments online are limited to 3 MB total per message." });
    return;
  }
  try {
    const result = await createMessageHandlers({ db, now: deps.now })[routeName](session, body);
    sendJson(res, result.status, result.payload);
  } catch (error) {
    console.log("ZBOM messages " + routeName + " failed: " + error.message);
    sendJson(res, 503, { ok: false, message: "Messages are not available right now. Please try again later." });
  }
}

module.exports = {
  ROUTES,
  BLOCKED_SEND_MESSAGE,
  BLOCKS_NOT_READY_MESSAGE,
  MESSAGE_COLOR_NAMES,
  stripMessageFormatting,
  ATTACHMENT_MAX_FILES,
  ATTACHMENT_MAX_TOTAL_BYTES,
  validateAttachments,
  resolveMessageSession,
  loadDirectory,
  createMessageHandlers,
  dispatchMessages,
};
