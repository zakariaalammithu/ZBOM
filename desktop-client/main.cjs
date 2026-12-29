const { app, BrowserWindow, Menu, dialog, ipcMain, shell, safeStorage, nativeImage } = require("electron");
const fs = require("node:fs");
const fsp = require("node:fs/promises");
const path = require("node:path");
const crypto = require("node:crypto");
const os = require("node:os");
const zlib = require("node:zlib");
const { spawn } = require("node:child_process");
const JSZip = require("jszip/dist/jszip.js");
const XLSX = require("xlsx");
// Shared access + temporary-password logic (single source of truth —
// see access.js). The renderer reaches the same code via preload.
const {
  TEMP_PASSWORD_HOURS,
  hashPassword,
  passwordMatches,
  generateTempPasswordValue,
  buildTempCredential,
  normalizeTempCredential,
  checkTempCredential,
  tempCredentialStatus,
  tempPasswordForAccount,
  setTempPasswordForAccount,
} = require("./access.js");
const userUpdate = require("./user-update.js");
const messageBackup = require("./message-backup.js");

// LAN location (user 2026-12-14): new office folder. Spaces are part
// of the path and are kept exactly.
const DEFAULT_SHARE = "\\\\172.26.43.3\\ZKNG- Material code\\Material Code\\2026\\ZBOM";
const OLD_SQUAREGROUP_SHARE = "\\\\squaregroup.com\\bigdata\\DATABANK\\SFLFU1\\Knitting\\sflfu-erplap-1\\ZBOM";
const PREVIOUS_SHARE = "\\\\172.26.43.3\\ZKNG- Material code";
const PREVIOUS_SHARE_ZBOM = "\\\\172.26.43.3\\ZKNG- Material code\\ZBOM";
const MATERIAL_PATTERN = /fabric\s*material\s*code/i;
const SUMMARY_PATTERN = /(?:z|knitting)\s*summary|circular\s*knitting/i;
const FINISH_TYPE_PATTERN = /(?:finish|finsih)\s*type\s*short\s*name/i;
const DEFAULT_DEPARTMENTS = [
  "Circular Knitting",
  "Flat Knitting",
  "Yarn Processing",
  "Fabric Processing",
  "Fabric Finishing",
  "Fabric Quality",
  "Marketing Department",
  "Others",
];
const MAIN_ADMIN_USERS = new Set(["zakaria-sflfu", "zakaria", "31001625"]);

// Text usernames (1.0.92, mirror of api/_admin.cjs): optional text
// sign-in name beside the Employee ID. One username = one user,
// case-insensitive, never colliding with another account's Employee
// ID or email. Sign-in accepts Employee ID, username, or email.
const RESERVED_USERNAMES = new Set([
  "admin", "main_admin", "guest", "zakaria", "zakaria-sflfu",
  "31001625", "support", "zbom", "system", "root", "superadmin",
]);
function validateUsername(value) {
  const username = String(value || "").trim().toLowerCase();
  if (!username) return { ok: true, username: "" };
  if (!/^[a-z0-9][a-z0-9._-]{2,31}$/.test(username) || /^\d+$/.test(username)
    || RESERVED_USERNAMES.has(username)) {
    return {
      ok: false,
      message: "Username must be 3-32 characters using letters, numbers, dot, underscore or hyphen, must contain a letter, and must not be a reserved name.",
    };
  }
  return { ok: true, username };
}
function accountIdentifiers(account) {
  return [account?.employeeId, account?.windowsUsername, account?.username, account?.email]
    .map((v) => String(v || "").trim().toLowerCase()).filter(Boolean);
}
function findAccountByIdentifier(registry, identifier, { activeOnly = false } = {}) {
  const id = String(identifier || "").trim().toLowerCase();
  if (!id) return null;
  return (registry?.subAdmins || []).find((account) =>
    (!activeOnly || account.active !== false)
    && accountIdentifiers(account).includes(id)) || null;
}
function usernameConflictInRegistry(registry, username, exceptAccount = null) {
  if (!username) return false;
  return (registry?.subAdmins || []).some((account) =>
    account !== exceptAccount && accountIdentifiers(account).includes(username));
}
// "Real account" test (1.0.94, user rule: say an account exists ONLY
// when a real account truly exists). A record is real when it is
// active AND somebody can actually sign in with it: a password
// credential, or a live (unused, unexpired) temporary password.
// Anything else — an inactive record, an admin-created placeholder
// with no password yet (e.g. a Knitting Team person pre-entered in Account
// Management), an expired/used temp credential — is NOT an account
// yet: registration completes/reactivates it instead of falsely
// saying "already created". A Knitting Team person record is never an
// account and is never consulted here.
function isRealDesktopAccount(account, nowMs = Date.now()) {
  if (!account || account.active === false) return false;
  if (account.passwordCredential?.salt && account.passwordCredential?.hash) return true;
  const temp = tempCredentialStatus(account.tempPasswordCredential, nowMs);
  return temp.hasTemp && !temp.used && !temp.expired;
}
function findAccountsByIdentifier(registry, identifier) {
  const id = String(identifier || "").trim().toLowerCase();
  if (!id) return [];
  return (registry?.subAdmins || []).filter((account) =>
    accountIdentifiers(account).includes(id));
}
// Release a username held only by non-real records (inactive /
// placeholder): clear it there so the new real account can take it.
// Returns true when a REAL account holds the username (true conflict).
function releaseStaleUsername(registry, username, exceptAccount = null) {
  if (!username) return false;
  let realConflict = false;
  for (const account of registry?.subAdmins || []) {
    if (account === exceptAccount) continue;
    if (!accountIdentifiers(account).includes(username)) continue;
    if (isRealDesktopAccount(account)) { realConflict = true; continue; }
    if (String(account.username || "").trim().toLowerCase() === username) account.username = "";
    if (String(account.email || "").trim().toLowerCase() === username) account.email = "";
  }
  return realConflict;
}

// ---------------------------------------------------------------------------
// Module Access Control (Admin — Department & File Access)
// ---------------------------------------------------------------------------
// The Main Admin can enable/disable each file/module separately, for a
// specific user (by Employee ID) or for a whole department. Rules are deny
// rules: a module is disabled for a user when it is in their user deny list
// or in the deny list of any department they belong to. The Main Admin is
// never denied (full control, cannot lock themselves out). Guests have no
// Employee ID and no department, so no deny rule ever matches them.
// Rules live on the LAN share (ZBOM-Admin/module-access.json) with a local
// cache fallback, like access.json. Every change is written to an audit log
// (ZBOM-Admin/module-access-audit.json).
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
  { id: "knittingSop", label: "Knitting SOP", section: "Circular Knitting" },
  { id: "productionCalculation", label: "Production Calculation", section: "Circular Knitting" },
  { id: "ydStripeCalculator", label: "YD Stripe Calculator", section: "Circular Knitting" },
  { id: "fleeceCalculation", label: "Fabric Yarn Calculation", section: "Circular Knitting" },
  { id: "masterFileUpload", label: "Master File Upload", section: "Administration" },
];

// Access Management Batch A2 (1.0.66): a desktop guest gets ONLY the
// public calculators — header Calculator (renderer popup), Production
// Calculation, YD Stripe Calculator and Fabric Yarn Calculation
// (internal key fleeceCalculation, kept stable so stored permissions
// and saved calculator data keep working) — plus sign-in and the
// visible Reviews list. Every other module is private company data:
// hidden in the renderer AND blocked at the IPC boundary below, so
// signing out can never widen access.
const PUBLIC_GUEST_MODULE_IDS = new Set([
  "productionCalculation", "ydStripeCalculator", "fleeceCalculation",
]);
// Salary grant ids from before 1.0.66. Salary is Main-Admin-only now;
// these legacy ids are ignored wherever they still appear (stored
// grants, sealed update files, reverse state files) — they never
// reveal salary to anyone again.
const LEGACY_SALARY_GRANT_IDS = new Set([
  "manpowerSalary", "manpowerSalaryOwn", "manpowerSalaryFloorUnit1",
  "manpowerSalaryFloorUnit2", "manpowerSalaryFloorUnit3",
  "manpowerSalaryFloorFlat", "manpowerSalaryDeptKnitting",
  "manpowerSalaryDeptFlat",
]);

let mainWindow;
let lastUnreadBadgeCount = 0;
let previewWatcher;
let currentActiveSession = null;
const authenticatedAdminSessions = new Map();
const accountActivitySessions = new Map();
const lastModuleOpenByUser = new Map();
const isPreview = process.env.ZBOM_PREVIEW === "1";
const SESSION_TIMEOUT_MS = 30 * 60 * 1000;
const ROLES = ["guest", "standard_user", "power_user", "master_user", "department_head", "admin"];
const ROLE_PERMISSIONS = {
  guest: new Set(["view"]),
  standard_user: new Set(["view", "export"]),
  power_user: new Set(["view", "export", "upload", "import", "manage_own_data"]),
  master_user: new Set(["view", "export", "upload", "import", "manage_all_data"]),
  department_head: new Set(["view", "export", "upload", "import", "manage_own_data", "approve", "review", "department_control"]),
  admin: new Set(["view", "export", "upload", "import", "manage_all_data", "approve", "review", "department_control", "user_management", "system_control"]),
  main_admin: new Set(["view", "export", "upload", "import", "manage_all_data", "approve", "review", "department_control", "user_management", "system_control"]),
  user: new Set(["view", "export"]),
  sub_admin: new Set(["view", "export", "upload", "import", "manage_own_data"]),
};

function normalizeRole(role, isMainAdmin = false) {
  if (isMainAdmin || role === "main_admin") return "main_admin";
  if (role === "user") return "standard_user";
  if (role === "sub_admin") return "power_user";
  if (ROLES.includes(role)) return role;
  return "standard_user";
}

function roleLabel(role) {
  return ({ guest: "Guest User", standard_user: "Standard User", power_user: "Power User", master_user: "Master User", department_head: "Department Head", admin: "Admin", main_admin: "Admin" })[normalizeRole(role)] || "Standard User";
}

function hasPermission(access, permission) {
  return ROLE_PERMISSIONS[access?.role]?.has(permission) === true;
}

function sessionForEvent(event, touch = true) {
  const session = (event?.sender?.id ? authenticatedAdminSessions.get(event.sender.id) : null) || currentActiveSession;
  if (!session) return null;
  // Remembered session (1.0.92): stays signed in until its 30-day
  // expiry instead of the 30-minute idle timeout.
  const rememberedUntil = Number(session.rememberedUntil) || 0;
  if (rememberedUntil ? Date.now() > rememberedUntil
    : Date.now() - session.lastActivityAt > SESSION_TIMEOUT_MS) {
    authenticatedAdminSessions.clear();
    accountActivitySessions.clear();
    currentActiveSession = null;
    return null;
  }
  if (touch) session.lastActivityAt = Date.now();
  return session;
}

async function requirePermission(event, permission) {
  const session = sessionForEvent(event);
  if (!session) return { ok: false, message: "Your session expired. Please sign in again." };
  const access = await getCurrentAccess(session.username);
  if (!hasPermission(access, permission)) return { ok: false, message: "You do not have permission for this action." };
  return { ok: true, access };
}

function userFile(name) {
  return path.join(app.getPath("userData"), name);
}

async function readJson(file, fallback) {
  try {
    return JSON.parse(await fsp.readFile(file, "utf8"));
  } catch {
    return fallback;
  }
}

async function writeJsonAtomic(file, value) {
  const temporary = `${file}.${process.pid}-${Date.now()}-${crypto.randomBytes(4).toString("hex")}.new`;
  await fsp.mkdir(path.dirname(file), { recursive: true });
  const content = JSON.stringify(value);
  await fsp.writeFile(temporary, content);
  for (let attempt = 0; attempt < 5; attempt += 1) {
    try {
      await fsp.rename(temporary, file);
      return;
    } catch (error) {
      if (!["EPERM", "EACCES", "EEXIST"].includes(error.code) || attempt === 4) break;
      await new Promise((resolve) => setTimeout(resolve, 40 * (attempt + 1)));
    }
  }
  // Some Windows security/indexing tools briefly lock an existing JSON file.
  // A direct overwrite keeps the UI responsive when atomic replacement is blocked.
  await fsp.writeFile(file, content);
  try { await fsp.unlink(temporary); } catch {}
}

// ---------------------------------------------------------------------------
// 7-Day Free Trial (guests only)
// ---------------------------------------------------------------------------
// A computer with no ZBOM account gets 7 days of free use, counted from the
// first launch on that computer. The trial record lives in the app's local
// data folder AND in a second file under the user's home folder; the
// earliest valid start date wins, so deleting one copy does not restart
// the trial. Each record carries a checksum over (machineId + startedAt +
// expiresAt), so editing the start date by hand is detected and treated
// as expired. Signed-in users are never trial-gated: creating a free
// account and signing in restores full access immediately.
// Honest limit: this is an offline app, so a user who deletes BOTH local
// trial files can start a fresh trial. A server-side trial would be
// needed to make that impossible.
const TRIAL_DAYS = 7;
const TRIAL_CHECKSUM_SALT = "zbom-trial-v1";
const TRIAL_MS = TRIAL_DAYS * 24 * 60 * 60 * 1000;

function trialMachineId() {
  try {
    const nets = os.networkInterfaces();
    const macs = [];
    for (const list of Object.values(nets)) {
      for (const entry of list || []) {
        if (entry && entry.mac && entry.mac !== "00:00:00:00:00:00" && !entry.internal) macs.push(entry.mac);
      }
    }
    macs.sort();
    const raw = `${os.hostname()}|${macs[0] || "no-mac"}`;
    return crypto.createHash("sha256").update(raw).digest("hex").slice(0, 32);
  } catch {
    return "unknown-machine";
  }
}

function trialChecksum(machineId, startedAt, expiresAt) {
  return crypto.createHash("sha256").update(`${machineId}|${startedAt}|${expiresAt || ""}|${TRIAL_CHECKSUM_SALT}`).digest("hex");
}

function trialPrimaryFile() { return userFile("trial.json"); }
function trialBackupFile() { return path.join(os.homedir(), ".zbom", "trial.json"); }

function readTrialFile(file) {
  // Returns { ok: true, record } for a valid record, { ok: false, exists }
  // otherwise. A file that EXISTS but fails validation (bad checksum,
  // bad dates) is tampering, not a first launch — it must not silently
  // grant a fresh trial.
  try {
    const raw = fs.readFileSync(file, "utf8");
    const rec = JSON.parse(raw);
    if (!rec || typeof rec.startedAt !== "string" || typeof rec.machineId !== "string") return { ok: false, exists: true };
    if (rec.checksum !== trialChecksum(rec.machineId, rec.startedAt, rec.expiresAt || "")) return { ok: false, exists: true };
    const started = Date.parse(rec.startedAt);
    if (!Number.isFinite(started) || started > Date.now()) return { ok: false, exists: true };
    if (rec.expiresAt && (!Number.isFinite(Date.parse(rec.expiresAt)) || Date.parse(rec.expiresAt) < started)) return { ok: false, exists: true };
    return { ok: true, exists: true, record: { startedAt: rec.startedAt, expiresAt: rec.expiresAt || "", machineId: rec.machineId } };
  } catch (error) {
    return { ok: false, exists: error && error.code !== "ENOENT" };
  }
}

function writeTrialFile(file, record) {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const stamped = { ...record, checksum: trialChecksum(record.machineId, record.startedAt, record.expiresAt || "") };
    // Atomic write (temp + rename) so a crash cannot leave a half-written
    // file that would look like tampering.
    const tmp = `${file}.${process.pid}-${Date.now()}.new`;
    fs.writeFileSync(tmp, JSON.stringify(stamped));
    fs.renameSync(tmp, file);
    return true;
  } catch {
    return false;
  }
}

function getTrialStatus() {
  // Read both copies; the earliest valid start date wins.
  const reads = [readTrialFile(trialPrimaryFile()), readTrialFile(trialBackupFile())];
  const candidates = reads.filter((r) => r.ok).map((r) => r.record);
  let record = null;
  if (candidates.length) {
    record = candidates.sort((a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt))[0];
  }
  if (!record) {
    if (reads.some((r) => r.exists)) {
      // A trial file exists but none is valid: the record was tampered
      // with. Do NOT start a fresh trial — treat it as expired. The
      // Main Admin can reset the trial from Free Trial Management.
      return {
        startedAt: new Date(Date.now() - TRIAL_MS - 24 * 60 * 60 * 1000).toISOString(),
        expiresAt: new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString(),
        daysLeft: 0,
        expired: true,
        trialDays: TRIAL_DAYS,
        tampered: true,
      };
    }
    // First launch on this computer: the 7-day trial starts now.
    record = { startedAt: new Date().toISOString(), expiresAt: "", machineId: trialMachineId() };
    writeTrialFile(trialPrimaryFile(), record);
    writeTrialFile(trialBackupFile(), record);
  } else {
    // Repair a missing or stale copy so both files stay in sync.
    writeTrialFile(trialPrimaryFile(), record);
    writeTrialFile(trialBackupFile(), record);
  }
  const startedMs = Date.parse(record.startedAt);
  const expiresMs = record.expiresAt ? Date.parse(record.expiresAt) : startedMs + TRIAL_MS;
  const now = Date.now();
  const msLeft = expiresMs - now;
  const daysLeft = Math.max(0, Math.ceil(msLeft / (24 * 60 * 60 * 1000)));
  return {
    startedAt: record.startedAt,
    expiresAt: new Date(expiresMs).toISOString(),
    daysLeft,
    expired: now >= expiresMs,
    trialDays: TRIAL_DAYS,
  };
}

// Main Admin only: start a fresh 7-day trial on this computer.
function resetTrialRecord() {
  const record = { startedAt: new Date().toISOString(), expiresAt: "", machineId: trialMachineId() };
  writeTrialFile(trialPrimaryFile(), record);
  writeTrialFile(trialBackupFile(), record);
  return getTrialStatus();
}

// Main Admin only: add days to the current expiry (or from now if expired).
function extendTrialRecord(days) {
  const status = getTrialStatus();
  const addDays = Math.max(1, Math.min(365, Number(days) || 7));
  const base = Math.max(Date.parse(status.expiresAt), Date.now());
  const record = {
    startedAt: status.startedAt,
    expiresAt: new Date(base + addDays * 24 * 60 * 60 * 1000).toISOString(),
    machineId: trialMachineId(),
  };
  writeTrialFile(trialPrimaryFile(), record);
  writeTrialFile(trialBackupFile(), record);
  return getTrialStatus();
}

function isSignedInNow() {
  return Boolean(currentActiveSession) || authenticatedAdminSessions.size > 0;
}

// Returns null when file operations are allowed, or a { ok:false,
// trialExpired:true, message } result when a guest's trial has expired.
function trialGate() {
  if (isSignedInNow()) return null;
  const status = getTrialStatus();
  if (!status.expired) return null;
  return {
    ok: false,
    trialExpired: true,
    message: "Your 7-Day Free Trial Has Expired! Create your FREE account to continue using ZBOM and access your files and features.",
  };
}

// ---------------------------------------------------------------------------
// Shared JSON stores (ZBOM-Admin on the office network, local cache fallback)
// ---------------------------------------------------------------------------
// Reads prefer the network copy (1500 ms timeout) and fall back to the
// local cache; writes try the network copy and ALWAYS update the local
// cache, so a message or review sent while the network is down is kept
// locally and is visible again when the network returns. Nothing here
// ever shows the network location to the user.
// A Windows UNC network path (\\server\share\...) is not a real path on
// Linux/macOS: fs would treat it as a relative directory name and even
// create a junk folder with backslashes in its name. ZBOM is a Windows
// desktop app, so on other platforms a UNC share is simply unreachable
// and everything falls back to the local cache. A real local folder
// path (used for testing) still works on any platform.
const isUncSharePath = (p) => typeof p === "string" && p.startsWith("\\\\");
const sharePathUsable = (p) => Boolean(p) && (process.platform === "win32" || !isUncSharePath(p));
function sharedJsonFile(config, name) {
  return sharePathUsable(config?.sharePath) ? path.join(config.sharePath, "ZBOM-Admin", name) : null;
}
function sharedCacheFile(name) {
  return userFile(`${name.replace(/\.json$/, "")}-cache.json`);
}
async function loadSharedJson(config, name, fallback) {
  const local = await readJson(sharedCacheFile(name), fallback);
  const sharedPath = sharedJsonFile(config, name);
  if (!sharedPath) return local;
  try {
    const data = await Promise.race([
      fsp.readFile(sharedPath, "utf8"),
      new Promise((_, reject) => setTimeout(() => reject(new Error("Timeout")), 1500)),
    ]);
    return JSON.parse(data);
  } catch {
    return local;
  }
}
async function saveSharedJson(config, name, value) {
  const sharedPath = sharedJsonFile(config, name);
  if (sharedPath) {
    // Data preservation (1.0.5): back up the current share file first.
    await backupSharedFile(config, name);
    try { await writeJsonAtomic(sharedPath, value); } catch {}
  }
  await writeJsonAtomic(sharedCacheFile(name), value).catch(() => {});
  return value;
}

// Merge a freshly re-read share list with a locally built one, newest
// first, dropping exact duplicates. Used by the append-only logs so an
// entry added on another computer is never overwritten (1.0.5).
function mergeAppendLists(list, fresh, max) {
  const keyOf = (e) => { try { return JSON.stringify(e); } catch { return String(e); } };
  const merged = [];
  const seen = new Set();
  for (const e of list) {
    const k = keyOf(e);
    if (!seen.has(k)) { seen.add(k); merged.push(e); }
  }
  if (Array.isArray(fresh)) {
    for (const e of fresh) {
      const k = keyOf(e);
      if (!seen.has(k)) { seen.add(k); merged.push(e); }
    }
  }
  merged.sort((a, b) => String(b.at || "").localeCompare(String(a.at || "")));
  return merged.slice(0, max);
}

async function isShareReachable(config) {
  if (!sharePathUsable(config?.sharePath)) return false;
  return Promise.race([
    fsp.stat(config.sharePath).then(() => true).catch(() => false),
    new Promise((resolve) => setTimeout(() => resolve(false), 1500)),
  ]);
}

// ---------------------------------------------------------------------------
// Account Validity (3-month default) + Recovery
// ---------------------------------------------------------------------------
// Every user account gets a validity period (3 months by default, from
// creation). When it ends, the account is NOT deleted or disabled: the
// user can still sign in, but cannot do any file work until the Main
// Admin renews the account (1 / 2 / 3 / 6 / 12 months, or a custom
// date). The Main Admin never expires — they are the one who renews
// everyone else, and expiring them would lock every account out.
// Guests have no account, so validity does not apply to them; guests
// are covered by the free trial instead. Validity dates live in the
// account record in access.json (the office network is the source of
// truth). Accounts created before this feature are migrated on load:
// they get 3 months from the upgrade, so nobody is locked out by the
// upgrade itself.
// Clock-rollback guard: the last time the app saw an account
// (lastSeenAt, updated on sign-in) is remembered; if the clock now reads
// more than a day BEFORE that, the account is treated as expired —
// rolling the system clock back cannot extend a validity period.
const VALIDITY_DEFAULT_MONTHS = 3;
const VALIDITY_MONTH_OPTIONS = [1, 2, 3, 6, 12];
const VALIDITY_ROLLBACK_TOLERANCE_MS = 24 * 60 * 60 * 1000;

function addMonthsToDate(date, months) {
  const d = new Date(date);
  if (isNaN(d.getTime())) return null;
  const day = d.getDate();
  d.setDate(1);
  d.setMonth(d.getMonth() + months);
  const lastDay = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  d.setDate(Math.min(day, lastDay));
  return d;
}

function validityForAccount(account) {
  if (!account) return { hasAccount: false, valid: true, guest: true, expired: false, validUntil: "", createdAt: "", daysLeft: 0, clockRollback: false };
  const now = Date.now();
  const createdAt = String(account.createdAt || "");
  let expiresMs = Date.parse(String(account.validUntil || ""));
  if (!Number.isFinite(expiresMs)) {
    // Defensive fallback (the loadAccessRegistry migration normally sets
    // validUntil first): 3 months from now.
    expiresMs = addMonthsToDate(new Date(), VALIDITY_DEFAULT_MONTHS).getTime();
  }
  const validUntil = new Date(expiresMs).toISOString();
  const lastSeen = Date.parse(String(account.lastSeenAt || ""));
  const clockRollback = Number.isFinite(lastSeen) && now < lastSeen - VALIDITY_ROLLBACK_TOLERANCE_MS;
  const expired = clockRollback || now >= expiresMs;
  const daysLeft = Math.max(0, Math.ceil((expiresMs - now) / (24 * 60 * 60 * 1000)));
  return {
    hasAccount: true,
    valid: !expired,
    expired,
    clockRollback,
    validUntil,
    createdAt,
    daysLeft,
    isMainAdmin: false,
  };
}

async function getAccountValidityFor(username) {
  const key = String(username || "").trim().toLowerCase();
  if (!key) return { hasAccount: false, valid: true, guest: true, expired: false, validUntil: "", createdAt: "", daysLeft: 0, clockRollback: false };
  if (MAIN_ADMIN_USERS.has(key) || key === "admin" || key === "main_admin") {
    return { hasAccount: true, valid: true, expired: false, isMainAdmin: true, validUntil: "", createdAt: "", daysLeft: 0, clockRollback: false };
  }
  const config = await getConfig();
  const registry = await loadAccessRegistry(config);
  const account = (registry.subAdmins || []).find(
    (item) => String(item.windowsUsername || "").trim().toLowerCase() === key
      || String(item.employeeId || "").trim().toLowerCase() === key,
  );
  if (!account) return { hasAccount: false, valid: true, guest: true, expired: false, validUntil: "", createdAt: "", daysLeft: 0, clockRollback: false };
  const status = validityForAccount(account);
  status.employeeId = String(account.employeeId || "");
  status.fullName = String(account.fullName || "");
  status.role = normalizeRole(account.role);
  return status;
}

// Returns null when file operations are allowed, or a { ok:false,
// accountExpired:true, message } result when the signed-in user's
// account validity has ended. Guests are not validity-gated (they are
// trial-gated); the Main Admin never expires.
async function validityGate(event) {
  const session = sessionForEvent(event);
  if (!session) return null;
  const status = await getAccountValidityFor(session.username);
  if (status.valid) return null;
  return {
    ok: false,
    accountExpired: true,
    message: "Your Account Validity Has Expired! Please request the Admin to renew your account access.",
  };
}

// Synchronous validity check for the will-download backstop (the
// download event cannot wait for the network). It reads the local
// account cache — the latest registry this computer has seen — so a
// renewal made on another computer reaches it on the next sync.
function validityGateSync() {
  if (!currentActiveSession) return null;
  const username = String(currentActiveSession.username || "").trim().toLowerCase();
  if (!username || MAIN_ADMIN_USERS.has(username) || username === "admin" || username === "main_admin") return null;
  try {
    const registry = JSON.parse(fs.readFileSync(userFile("access-cache.json"), "utf8"));
    const account = (registry.subAdmins || []).find(
      (item) => String(item.windowsUsername || "").trim().toLowerCase() === username
        || String(item.employeeId || "").trim().toLowerCase() === username,
    );
    if (!account) return null;
    const status = validityForAccount(account);
    if (status.valid) return null;
    return {
      ok: false,
      accountExpired: true,
      message: "Your Account Validity Has Expired! Please request the Admin to renew your account access.",
    };
  } catch {
    return null;
  }
}

const RECOVERY_REQUESTS_FILE = "account-recovery-requests.json";
const VALIDITY_AUDIT_FILE = "account-validity-audit.json";
const VALIDITY_AUDIT_MAX = 500;

async function loadRecoveryRequests(config) {
  const raw = await loadSharedJson(config, RECOVERY_REQUESTS_FILE, []);
  return Array.isArray(raw) ? raw : [];
}
async function saveRecoveryRequests(config, list) {
  return saveSharedJson(config, RECOVERY_REQUESTS_FILE, list);
}

// Forgot-password requests (1.0.92): from the sign-in screen, stored
// on the LAN share for the Admin (Administration -> Password Reset
// Requests) and also sent online when internet is available, so the
// Admin Panel sees them too. Answer is always generic.
const PASSWORD_RESET_REQUESTS_FILE = "password-reset-requests.json";
async function loadPasswordResetRequests(config) {
  const raw = await loadSharedJson(config, PASSWORD_RESET_REQUESTS_FILE, []);
  return Array.isArray(raw) ? raw : [];
}
async function savePasswordResetRequests(config, list) {
  return saveSharedJson(config, PASSWORD_RESET_REQUESTS_FILE, list);
}
async function loadValidityAudit(config) {
  const raw = await loadSharedJson(config, VALIDITY_AUDIT_FILE, []);
  return Array.isArray(raw) ? raw : [];
}
async function appendValidityAudit(config, entry) {
  const list = await loadValidityAudit(config);
  list.unshift(entry);
  let trimmed = list.slice(0, VALIDITY_AUDIT_MAX);
  // Data preservation (1.0.5): merge with the fresh share copy so
  // entries added on another computer are kept.
  try {
    const data = await Promise.race([
      fsp.readFile(sharedJsonFile(config, VALIDITY_AUDIT_FILE), "utf8"),
      new Promise((_, reject) => setTimeout(() => reject(new Error("Timeout")), 1500)),
    ]);
    const fresh = JSON.parse(data);
    if (Array.isArray(fresh)) trimmed = mergeAppendLists(trimmed, fresh, VALIDITY_AUDIT_MAX);
  } catch {}
  await saveSharedJson(config, VALIDITY_AUDIT_FILE, trimmed);
  return trimmed;
}

// Renew one account. `spec` is { months } (1/2/3/6/12) or { customDate }
// (a future date). The new expiry is counted from the later of the
// current expiry and now, so renewing early does not waste the
// remaining days. Returns the updated account + the previous expiry.
async function renewAccountValidity(config, registry, account, spec, by) {
  const now = new Date();
  const currentMs = Date.parse(String(account.validUntil || ""));
  const baseMs = Number.isFinite(currentMs) ? Math.max(currentMs, now.getTime()) : now.getTime();
  let newUntil;
  if (spec.customDate) {
    const custom = new Date(spec.customDate);
    if (isNaN(custom.getTime()) || custom.getTime() <= now.getTime()) {
      return { ok: false, message: "Choose a custom expiry date in the future." };
    }
    newUntil = custom;
  } else {
    const months = VALIDITY_MONTH_OPTIONS.includes(Number(spec.months)) ? Number(spec.months) : VALIDITY_DEFAULT_MONTHS;
    newUntil = addMonthsToDate(new Date(baseMs), months);
  }
  const previousValidUntil = String(account.validUntil || "");
  account.validUntil = newUntil.toISOString();
  account.updatedAt = now.toISOString();
  account.updatedBy = by || "";
  await saveAccessRegistry(config, registry);
  return { ok: true, previousValidUntil, newValidUntil: account.validUntil };
}

// ---------------------------------------------------------------------------
// Message attachments (shared limits for user-to-user Messages)
// ---------------------------------------------------------------------------
// Up to 5 files per message, 10 MB per file. The stored name is
// "<attachmentId>-<safe original name>"; only the file metadata (name,
// size, type) is stored in the message JSON — never the file content.
const MESSAGE_ATTACHMENT_MAX_FILES = 5;
const MESSAGE_ATTACHMENT_MAX_BYTES = 10 * 1024 * 1024; // 10 MB per file
function messageAttachmentStoredName(attachmentId, originalName) {
  const safe = String(originalName || "file").replace(/[^A-Za-z0-9._-]+/g, "_").replace(/^\.+/, "").slice(0, 120) || "file";
  return `${attachmentId}-${safe}`;
}
function validateMessageAttachmentList(list) {
  if (!Array.isArray(list) || !list.length) return [];
  if (list.length > MESSAGE_ATTACHMENT_MAX_FILES) throw new Error("Attach up to 5 files per message.");
  return list.map((file) => {
    if (!file || typeof file.name !== "string" || !file.name.trim() || !file.data) {
      throw new Error("An attachment is incomplete.");
    }
    return { name: file.name.slice(0, 200), size: Number(file.size) || 0, mime: String(file.mime || ""), data: String(file.data) };
  });
}

// ---------------------------------------------------------------------------
// Genuine User Reviews (4 or 5 stars only, one active review per user)
// ---------------------------------------------------------------------------
// Reviews live on the office network (reviews.json) with a local cache
// fallback. Only signed-in users can submit; a user has one active
// review and updates it instead of adding another. No review is ever
// created by the system — every review here was typed by a user. The
// Admin can hide, unhide or remove a review; every moderation action is
// kept in that review's history.
const REVIEWS_FILE = "reviews.json";
const REVIEW_STARS = [4, 5];

function emptyReviewStore() { return { version: 1, reviews: [] }; }
async function loadReviews(config) {
  const raw = await loadSharedJson(config, REVIEWS_FILE, emptyReviewStore());
  if (raw && Array.isArray(raw.reviews)) return raw;
  return emptyReviewStore();
}
async function saveReviews(config, store) {
  store.version = 1;
  return saveSharedJson(config, REVIEWS_FILE, store);
}
// Access Requests (1.0.88): ZBOM-Admin/access-requests.json on the LAN
// share (local cache fallback via loadSharedJson), same shape as web.
const ACCESS_REQUESTS_FILE = "access-requests.json";
async function loadAccessRequests(config) {
  const raw = await loadSharedJson(config, ACCESS_REQUESTS_FILE, { version: 1, requests: [] });
  if (raw && Array.isArray(raw.requests)) return raw;
  return { version: 1, requests: [] };
}
async function saveAccessRequests(config, store) {
  store.version = 1;
  return saveSharedJson(config, ACCESS_REQUESTS_FILE, store);
}
function reviewSummary(reviews) {
  const visible = reviews.filter((r) => !r.hidden && !r.removed);
  const four = visible.filter((r) => r.stars === 4).length;
  const five = visible.filter((r) => r.stars === 5).length;
  const total = visible.length;
  const average = total ? Number(((four * 4 + five * 5) / total).toFixed(1)) : 0;
  return { four, five, total, average };
}

function formatDDMMYYYY(val) {
  if (!val && val !== 0) return "";
  if (val instanceof Date) {
    const d = val;
    if (isNaN(d.getTime())) return String(val);
    const day = String(d.getDate()).padStart(2, "0");
    const month = String(d.getMonth() + 1).padStart(2, "0");
    const year = d.getFullYear();
    return `${day}.${month}.${year}`;
  }
  const str = String(val).trim();
  if (/^\d{2}\.\d{2}\.\d{4}$/.test(str)) return str;
  const isoMatch = str.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (isoMatch) return `${isoMatch[3]}.${isoMatch[2]}.${isoMatch[1]}`;
  const slashMatch = str.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (slashMatch) {
    const p1 = String(slashMatch[1]).padStart(2, "0");
    const p2 = String(slashMatch[2]).padStart(2, "0");
    const y = slashMatch[3];
    return `${p1}.${p2}.${y}`;
  }
  const parsed = new Date(str);
  if (!isNaN(parsed.getTime())) {
    const day = String(parsed.getDate()).padStart(2, "0");
    const month = String(parsed.getMonth() + 1).padStart(2, "0");
    const year = parsed.getFullYear();
    return `${day}.${month}.${year}`;
  }
  return str;
}

async function updateZkngFileWithCurrentDate(filePath) {
  if (!filePath || !fs.existsSync(filePath)) return;
  try {
    const now = new Date();
    const day = String(now.getDate()).padStart(2, "0");
    const month = String(now.getMonth() + 1).padStart(2, "0");
    const year = now.getFullYear();
    const currentDateStr = `${day}.${month}.${year}`;

    const wb = XLSX.readFile(filePath, { cellDates: true });
    if (!wb || !wb.SheetNames || !wb.SheetNames.length) return;
    const sheetName = wb.SheetNames[0];
    const ws = wb.Sheets[sheetName];
    if (!ws || !ws["!ref"]) return;

    const range = XLSX.utils.decode_range(ws["!ref"]);
    const targetColIndexes = new Set([91, 93, 95, 122]); // Default 0-based for CN (91), CP (93), CR (95), DS (122)

    for (let C = range.s.c; C <= range.e.c; ++C) {
      const headerCell = ws[XLSX.utils.encode_cell({ r: range.s.r, c: C })];
      if (headerCell && headerCell.v) {
        const headerText = String(headerCell.v).trim().toLowerCase();
        if (
          headerText.includes("listed in the store") ||
          headerText.includes("listed in the distribution center") ||
          headerText.includes("sold in the store") ||
          headerText.includes("sold in the distribution center") ||
          headerText === "cn" || headerText === "cp" || headerText === "cr" || headerText === "ds"
        ) {
          targetColIndexes.add(C);
        }
      }
    }

    targetColIndexes.forEach((C) => {
      for (let R = Math.max(range.s.r + 1, 3); R <= range.e.r; ++R) {
        const cellRef = XLSX.utils.encode_cell({ r: R, c: C });
        ws[cellRef] = { t: "s", v: currentDateStr };
      }
    });

    XLSX.writeFile(wb, filePath);
  } catch (err) {
    console.error("Error updating ZKNG file dates:", err);
  }
}

function sourceMaterialValue(row, headings) {
  if (!row) return "";
  if (!row._lookup) {
    const lookup = new Map();
    for (const [key, value] of Object.entries(row)) {
      if (key !== "_lookup") {
        lookup.set(normalizedMaterialHeader(key), value);
      }
    }
    Object.defineProperty(row, "_lookup", { value: lookup, enumerable: false, writable: true });
  }
  const lookup = row._lookup;
  for (let i = 0; i < headings.length; i += 1) {
    const value = lookup.get(normalizedMaterialHeader(headings[i]));
    if (value !== undefined && value !== null && String(value).trim() !== "") return value;
  }
  return "";
}

function escapeSpreadsheetXml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function replaceSpreadsheetCell(rowXml, ref, value) {
  const cellPattern = new RegExp(`<c\\b([^>]*\\br="${ref}"[^>]*)(?:\\/>|>[\\s\\S]*?<\\/c>)`);
  const match = rowXml.match(cellPattern);
  let replacement;
  if (match) {
    const styleMatch = match[1].match(/\bs="([^"]+)"/);
    const style = styleMatch ? ` s="${styleMatch[1]}"` : "";
    if (value === "" || value === null || value === undefined) {
      replacement = `<c r="${ref}"${style}/>`;
    } else if (typeof value === "number" && Number.isFinite(value)) {
      replacement = `<c r="${ref}"${style}><v>${value}</v></c>`;
    } else {
      const text = String(value);
      const preserveSpace = /^\s|\s$/.test(text) ? ' xml:space="preserve"' : "";
      replacement = `<c r="${ref}"${style} t="inlineStr"><is><t${preserveSpace}>${escapeSpreadsheetXml(text)}</t></is></c>`;
    }
    return rowXml.replace(cellPattern, replacement);
  } else {
    if (value === "" || value === null || value === undefined) return rowXml;
    if (typeof value === "number" && Number.isFinite(value)) {
      replacement = `<c r="${ref}"><v>${value}</v></c>`;
    } else {
      const text = String(value);
      const preserveSpace = /^\s|\s$/.test(text) ? ' xml:space="preserve"' : "";
      replacement = `<c r="${ref}" t="inlineStr"><is><t${preserveSpace}>${escapeSpreadsheetXml(text)}</t></is></c>`;
    }
    return rowXml.replace(/<\/row>/, `${replacement}</row>`);
  }
}

async function generateZkngReadyWorkbook(templatePath, materialRows, outputPath) {
  let sourceRows = materialRows.filter((row) => String(sourceMaterialValue(row, ["Material Number", "MATERIAL NUMBER", "Material Code", "MATERIAL CODE", "MATNR", "GREY MATERIAL", "Grey Material", "Fabric Code", "FABRIC CODE", "CODE", "Code", "ITEM CODE", "Item Code", "MATERIAL"])).trim());
  if (!sourceRows.length) {
    sourceRows = materialRows.filter((row) => Object.values(row || {}).some((v) => v !== "" && v !== null && v !== undefined));
  }
  if (!sourceRows.length) throw new Error("No data rows found in the selected Material Code file.");

  const wb = XLSX.readFile(templatePath, { cellDates: true });
  const sheetName = wb.SheetNames[0];
  const ws = wb.Sheets[sheetName];

  const today = formatDDMMYYYY(new Date());
  const now = new Date();
  const excelDate = (Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) - Date.UTC(1899, 11, 30)) / 86400000;

  // Extract all columns present in template row 4 to preserve all fixed SAP values (G..FF)
  const templateRow4Cells = {};
  Object.keys(ws).forEach((cellRef) => {
    const match = cellRef.match(/^([A-Z]{1,3})4$/);
    if (match) {
      const colLetter = match[1];
      templateRow4Cells[colLetter] = ws[cellRef];
    }
  });

  sourceRows.forEach((sourceRow, rowOffset) => {
    const r = 4 + rowOffset; // 1-indexed row 4, 5, 6...

    // First copy all template row 4 cells into row r so fixed columns (G, H, I, J, K... FF) match 100%
    Object.entries(templateRow4Cells).forEach(([colLetter, cellObj]) => {
      ws[`${colLetter}${r}`] = { ...cellObj };
    });

    const materialNumberRaw = sourceMaterialValue(sourceRow, ["Material Number", "MATERIAL NUMBER", "Material Code", "MATERIAL CODE", "MATNR", "GREY MATERIAL", "Grey Material", "Fabric Code", "FABRIC CODE"]);
    const description = sourceMaterialValue(sourceRow, ["DESCRIPTION", "Material Description", "MAKTX"]);
    const groupRaw = sourceMaterialValue(sourceRow, ["GROUP", "GRUIP", "Material Group", "MATKL"]);
    const materialTypeRaw = sourceMaterialValue(sourceRow, ["MATERIAL TYPE", "Material Type", "MTART"]);
    const baseUnitRaw = sourceMaterialValue(sourceRow, ["BASE UNIT OF MEASURE", "Base Unit of Measure", "MEINS", "UOM", "UNIT"]);
    const netWeightRaw = sourceMaterialValue(sourceRow, ["NET WEIGHT", "Net Weight", "NTGEW", "WEIGHT", "Weight"]);

    const materialNumberText = String(materialNumberRaw).trim();
    const materialNumber = /^\d+$/.test(materialNumberText) && Number.isSafeInteger(Number(materialNumberText))
      ? Number(materialNumberText)
      : materialNumberText;
    const groupText = String(groupRaw).trim();
    const group = /^\d+$/.test(groupText) ? Number(groupText) : groupText;
    const groupNumber = Number(groupText);

    const materialType = "ZKNG";
    const baseUnit = String(baseUnitRaw || "").trim() || (groupNumber >= 160013 && groupNumber <= 160020 ? "ST" : "KG");
    const netWeightStr = String(netWeightRaw || "").trim() || "0";

    const productionStorage = groupNumber >= 160001 && groupNumber <= 160012
      ? "KP10"
      : groupNumber >= 160013 && groupNumber <= 160020
        ? "CC11"
        : "KP10";
    const descriptionText = String(description || "");
    const standardPrice = baseUnit === "ST" ? 10 : /^SD/i.test(descriptionText) ? 315 : /^YD/i.test(descriptionText) ? 375 : "";

    ws[`A${r}`] = { t: typeof materialNumber === "number" ? "n" : "s", v: materialNumber };
    ws[`B${r}`] = { t: "s", v: materialType };
    ws[`C${r}`] = { t: "s", v: descriptionText };
    ws[`D${r}`] = { t: "s", v: baseUnit };
    ws[`E${r}`] = { t: typeof group === "number" ? "n" : "s", v: group };
    ws[`F${r}`] = { t: "s", v: netWeightStr };
    ws[`AI${r}`] = { t: "s", v: productionStorage };
    ws[`BM${r}`] = { t: "n", v: standardPrice };
    ws[`CN${r}`] = { t: "n", v: excelDate, z: "dd.mm.yyyy" };
    ws[`CP${r}`] = { t: "n", v: excelDate, z: "dd.mm.yyyy" };
    ws[`CR${r}`] = { t: "n", v: excelDate, z: "dd.mm.yyyy" };
    ws[`DS${r}`] = { t: "n", v: excelDate, z: "dd.mm.yyyy" };
  });

  const maxRow = 3 + sourceRows.length;
  ws["!ref"] = XLSX.utils.encode_range({ s: { c: 0, r: 0 }, e: { c: 161, r: maxRow - 1 } });
  ws["!pageSetup"] = { orientation: "landscape", paperSize: 9, fitToWidth: 1, fitToHeight: 0 };

  await fsp.mkdir(path.dirname(outputPath), { recursive: true });
  XLSX.writeFile(wb, outputPath);
  return { rowCount: sourceRows.length, sheetName: sheetName || "Formet", range: `A1:FF${maxRow}`, date: today };
}


// ---- Characteristics / LSMW master-driven generation (preview) ----
// Characteristics: the master workbook is the output template — its
// header row, Plant value and sheet name drive generation. LSMW: the
// master carries the fixed Header/Item values (Plant, BOM Usage,
// BOM status, Valid-From Date, Unit, Item category, Scrap Percent,
// BOM Item Text). Base quantity is NOT read from the LSMW master:
// user-confirmed rule 2026-12-29 — SOLID DYED 99.15 (groups
// 160005/160011 = 99), YARN DYED 94, flat groups 160013-160019 = 1000.
const CHARACTERISTICS_DEFAULT_HEADERS = [
  "Material Number", "Plant", "Material Description", "Fabric Type",
  "Fabrication", "Design / Jacquard Design", "Fabric Composition",
  "GSM", "Finish Type", "Yarn Count & Process-1", "Fibre Type",
  "Special Treatment", "Color Code / Color", "Color Combo", "Repeat Size",
];
function masterGridValue(value) {
  if (value instanceof Date) {
    const d = String(value.getDate()).padStart(2, "0");
    const m = String(value.getMonth() + 1).padStart(2, "0");
    return `${d}.${m}.${value.getFullYear()}`;
  }
  return value;
}
function masterNumericOrText(value, fallback) {
  const text = String(masterGridValue(value) ?? "").trim();
  if (!text) return fallback;
  return /^-?\d+(?:\.\d+)?$/.test(text) ? Number(text) : text;
}
function characteristicsConfigFromGrid(grid, sheetName) {
  const config = {
    headers: [...CHARACTERISTICS_DEFAULT_HEADERS],
    plant: 8110,
    sheetName: "Characteristics Upload Format",
  };
  if (!Array.isArray(grid)) return config;
  const headerIdx = grid.findIndex((row) => {
    const cells = (row || []).map((v) => String(v ?? "").trim().toLowerCase());
    return cells.includes("material number") && cells.includes("plant");
  });
  if (headerIdx < 0) return config;
  const headers = (grid[headerIdx] || []).map((v) => String(v ?? "").trim());
  while (headers.length && !headers[headers.length - 1]) headers.pop();
  if (headers.length >= 2 && headers.every(Boolean)) config.headers = headers;
  const plantIdx = config.headers.findIndex((h) => h.toLowerCase() === "plant");
  for (const row of grid.slice(headerIdx + 1)) {
    const value = plantIdx >= 0 ? String(masterGridValue(row?.[plantIdx]) ?? "").trim() : "";
    if (value) { config.plant = masterNumericOrText(value, 8110); break; }
  }
  const name = String(sheetName || "").trim();
  if (name && name.length <= 31) config.sheetName = name;
  return config;
}
function lsmwConfigFromGrid(grid) {
  const config = {
    headerPlant: 8110, itemPlant: 8110, bomUsage: 1, bomStatus: 1,
    validFromDate: "01.01.2017", unit: "KG", itemCategory: "L",
    scrapPercent: "", itemText: "",
  };
  if (!Array.isArray(grid)) return config;
  const plants = [];
  for (const row of grid) {
    const label = String(row?.[0] ?? "").trim().toLowerCase();
    const value = masterGridValue(row?.[1]);
    if (label === "plant") plants.push(value);
    else if (label === "bom usage") config.bomUsage = masterNumericOrText(value, config.bomUsage);
    else if (label === "bom status") config.bomStatus = masterNumericOrText(value, config.bomStatus);
    else if (label === "valid-from date") config.validFromDate = String(value ?? "").trim() || config.validFromDate;
    else if (label === "unit") config.unit = String(value ?? "").trim() || config.unit;
    else if (label === "item category") config.itemCategory = String(value ?? "").trim() || config.itemCategory;
    else if (label === "scrap percent") config.scrapPercent = masterNumericOrText(value, "");
    else if (label === "bom item text (line 1)") config.itemText = String(value ?? "").trim();
    // "Base quantity" rows in the master are deliberately ignored:
    // the confirmed rule in lsmwBaseQuantity() always applies.
  }
  if (plants.length) config.headerPlant = masterNumericOrText(plants[0], 8110);
  config.itemPlant = plants.length > 1 ? masterNumericOrText(plants[1], config.headerPlant) : config.headerPlant;
  return config;
}
function lsmwBaseQuantity(fabricType, materialGroup) {
  const fabType = String(fabricType || "").trim().toUpperCase();
  const group = Number(materialGroup);
  if (group >= 160013 && group <= 160019) return 1000;
  if (fabType === "YARN DYED") return 94;
  if (group === 160005 || group === 160011) return 99;
  return 99.15;
}
function characteristicsCellValue(header, row, config) {
  const key = String(header || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  const text = (aliases) => String(sourceMaterialValue(row, aliases)).trim();
  switch (key) {
    case "MATERIALNUMBER": {
      const t = text(["Material Number", "MATERIAL NUMBER", "Material Code", "MATERIAL CODE", "MATNR", "GREY MATERIAL", "Grey Material", "Fabric Code", "FABRIC CODE"]);
      return /^\d+$/.test(t) && Number.isSafeInteger(Number(t)) ? Number(t) : t;
    }
    case "PLANT": return config.plant;
    case "MATERIALDESCRIPTION": return text(["DESCRIPTION", "Material Description", "MAKTX"]);
    case "FABRICTYPE": return text(["FABRIC TYPE", "Fabric Type"]);
    case "FABRICATION": return text(["FABRICATION", "Fabrication"]);
    case "DESIGNJACQUARDDESIGN": return text(["DESIGN/JACQUARD DESIGN", "DESIGN", "JACQUARD DESIGN"]);
    case "FABRICCOMPOSITION": return text(["FABRIC COMPOSITION", "Fabric Composition", "COMPOSITION"]);
    case "GSM": {
      const raw = sourceMaterialValue(row, ["GSM", "Gsm"]);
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

async function generateCharacteristicsReadyWorkbook(materialRows, outputPath, masterConfig) {
  let sourceRows = materialRows.filter((row) => String(sourceMaterialValue(row, ["Material Number", "MATERIAL NUMBER", "Material Code", "MATERIAL CODE", "MATNR", "GREY MATERIAL", "Grey Material", "Fabric Code", "FABRIC CODE", "CODE", "Code", "ITEM CODE", "Item Code", "MATERIAL"])).trim());
  if (!sourceRows.length) {
    sourceRows = materialRows.filter((row) => Object.values(row || {}).some((v) => v !== "" && v !== null && v !== undefined));
  }
  if (!sourceRows.length) throw new Error("No data rows found in the selected Material Code file.");

  const config = masterConfig || characteristicsConfigFromGrid(null);
  const headers = config.headers;
  const charRows = sourceRows.map((r) => headers.map((h) => characteristicsCellValue(h, r, config)));

  const outSheet = XLSX.utils.aoa_to_sheet([headers, ...charRows]);
  outSheet["!autofilter"] = { ref: `A1:${XLSX.utils.encode_col(headers.length - 1)}${charRows.length + 1}` };
  const widthByHeader = { "Material Number": 14, Plant: 8, "Material Description": 30, "Fabric Type": 16, Fabrication: 16, "Design / Jacquard Design": 22, "Fabric Composition": 20, GSM: 8, "Finish Type": 14, "Yarn Count & Process-1": 22, "Fibre Type": 14, "Special Treatment": 18, "Color Code / Color": 18, "Color Combo": 16, "Repeat Size": 14 };
  outSheet["!cols"] = headers.map((h) => ({ wch: widthByHeader[h] || 16 }));

  const outWb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(outWb, outSheet, config.sheetName);

  await fsp.mkdir(path.dirname(outputPath), { recursive: true });
  XLSX.writeFile(outWb, outputPath);
  return { rowCount: charRows.length };
}

async function getConfig() {
  const config = await readJson(userFile("config.json"), {
    sharePath: DEFAULT_SHARE,
    autoUpdate: true,
    sources: {},
  });
  // The LAN data moved on 2026-11-26 to the squaregroup.com share
  // (...\\sflfu-erplap-1\\ZBOM). A computer that still has either old
  // location saved (the 2026-11-15 ZBOM folder or the older share root)
  // switches over automatically and the new location is stored, so
  // nobody has to retype it in Settings.
  const savedShare = String(config.sharePath || "").trim().replace(/\\+$/, "");
  if (!savedShare) {
    config.sharePath = DEFAULT_SHARE;
  } else if (!config.sharePathCustom && (savedShare.toLowerCase() === PREVIOUS_SHARE.toLowerCase()
    || savedShare.toLowerCase() === PREVIOUS_SHARE_ZBOM.toLowerCase()
    || savedShare.toLowerCase() === OLD_SQUAREGROUP_SHARE.toLowerCase())) {
    // Existing PCs move to the new LAN location automatically
    // (2026-12-14), unless the Main Admin set a custom location.
    config.sharePath = DEFAULT_SHARE;
    writeJsonAtomic(userFile("config.json"), config).catch(() => {});
  }
  return config;
}

async function saveConfig(next) {
  const current = await getConfig();
  const merged = { ...current, ...next };
  await writeJsonAtomic(userFile("config.json"), merged);
  return merged;
}

function normalizedUsername() {
  return String(os.userInfo().username || "").trim().toLowerCase();
}

function accessFile(sharePath) {
  return sharePathUsable(sharePath) ? path.join(sharePath, "ZBOM-Admin", "access.json") : null;
}

// (hashPassword / passwordMatches live in access.js — imported above.)

// ---------------------------------------------------------------------------
// Remember Me: a random per-computer session token, stored encrypted.
// The token restores the SESSION on launch. The sign-in FIELDS are filled
// separately: when Remember Me is checked, the Employee ID and password
// are saved (encrypted, never plain text) in saved-signin.json — see
// saveSavedSignin below. On Windows the secrets are encrypted
// with the OS credential store (DPAPI via Electron safeStorage), so only
// the signed-in Windows user can read it back — an Admin or another user
// on the same computer cannot see it, and copying the file to another
// computer or user does not work. On Linux without a secret service
// safeStorage is unavailable, so the token is encrypted with AES-256-GCM
// using a key derived from this computer's id — good enough for the
// offline test computer, but the Windows DPAPI path is the secure one.
// A remembered login is valid for 30 days (1.0.92). Restoring a session
// re-validates the account from the registry (must still exist and be
// active) and its account validity (must not be expired); permissions
// and module access are reloaded by the normal post-login refresh, so a
// remembered login can never bypass an expiry or a permission change.
// Logging out clears the remembered login immediately (password
// required next time), as do unchecking Remember Me, a password
// change, account disable, and validity expiry. Signing in as
// another user replaces it.
const REMEMBER_ME_DAYS = 30;
function credentialFingerprint(credential) {
  if (!credential?.salt || !credential?.hash) return "";
  return crypto.createHash("sha256")
    .update(`${credential.salt}|${credential.hash}`).digest("hex").slice(0, 24);
}
async function currentCredentialFingerprint(username) {
  const config = await getConfig();
  const registry = await loadAccessRegistry(config, true);
  const id = String(username || "").trim().toLowerCase();
  if (MAIN_ADMIN_USERS.has(id) || id === "31001625") {
    return credentialFingerprint(registry.mainAdminPasswordCredential);
  }
  const account = findAccountByIdentifier(registry, id);
  return credentialFingerprint(account?.passwordCredential);
}
const rememberMeFile = () => userFile("remember-me.json");
function rememberMeKey() {
  return crypto.createHash("sha256").update(`zbom-remember-me-v1|${trialMachineId()}`).digest();
}
function encryptRememberToken(token) {
  if (safeStorage.isEncryptionAvailable()) {
    return { method: "safestorage", data: safeStorage.encryptString(token).toString("base64") };
  }
  const key = rememberMeKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(token, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return { method: "aes-gcm", data: Buffer.concat([iv, tag, encrypted]).toString("base64") };
}
function decryptRememberToken(record) {
  try {
    if (!record || typeof record !== "object") return null;
    if (record.method === "safestorage") {
      if (!safeStorage.isEncryptionAvailable()) return null;
      return safeStorage.decryptString(Buffer.from(record.data, "base64"));
    }
    if (record.method === "aes-gcm") {
      const buf = Buffer.from(record.data, "base64");
      const iv = buf.subarray(0, 12);
      const tag = buf.subarray(12, 28);
      const encrypted = buf.subarray(28);
      const decipher = crypto.createDecipheriv("aes-256-gcm", rememberMeKey(), iv);
      decipher.setAuthTag(tag);
      return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString("utf8");
    }
  } catch { return null; }
  return null;
}
// Online Master Sync token (1.0.100): the Main Admin desktop
// password can differ from the admin-panel password, so a desktop
// sign-in may hold no online token and master uploads could not
// reach website users. Settings -> Online Master Sync lets the Main
// Admin connect once with the panel password; only the encrypted
// token is stored (never the password), in its own file, and it is
// kept in session.masterSyncToken — separate from onlineToken so
// logout/password-change flows never revoke or misuse it.
const onlineMasterSyncFile = () => userFile("online-master-sync.json");
function onlineTokenExpiryMs(token) {
  try {
    const payload = JSON.parse(Buffer.from(String(token).split(".")[0], "base64url").toString("utf8"));
    return Number(payload.exp) || 0;
  } catch { return 0; }
}
async function saveOnlineMasterSyncToken(token) {
  await writeJsonAtomic(onlineMasterSyncFile(), {
    version: 1,
    encrypted: encryptRememberToken(token),
    expiresAt: new Date(onlineTokenExpiryMs(token) || (Date.now() + 30 * 86400000)).toISOString(),
    connectedAt: new Date().toISOString(),
  });
}
async function loadOnlineMasterSyncToken() {
  const record = await readJson(onlineMasterSyncFile(), null);
  if (!record?.encrypted) return "";
  if (Date.parse(record.expiresAt || 0) && Date.parse(record.expiresAt) < Date.now()) return "";
  const token = decryptRememberToken(record.encrypted) || "";
  if (token && onlineTokenExpiryMs(token) && onlineTokenExpiryMs(token) < Date.now()) return "";
  return token;
}
async function onlineMasterSyncStatus() {
  const record = await readJson(onlineMasterSyncFile(), null);
  const token = await loadOnlineMasterSyncToken().catch(() => "");
  const config = await getConfig().catch(() => ({}));
  return {
    connected: Boolean(token),
    expiresAt: record?.expiresAt || "",
    pendingPublish: Object.keys(config.pendingMasterPublish || {}),
    pendingClear: Object.keys(config.pendingMasterClear || {}),
  };
}
async function attachOnlineMasterSyncToken(access) {
  if (!currentActiveSession || currentActiveSession.onlineToken) return;
  if (access?.role !== "main_admin") return;
  const token = await loadOnlineMasterSyncToken().catch(() => "");
  if (token) currentActiveSession.masterSyncToken = token;
}
async function saveRememberMe(username, fingerprint = "", sessionId = "") {
  const token = crypto.randomBytes(32).toString("hex");
  const now = Date.now();
  const record = {
    version: 1,
    username: String(username).trim().toLowerCase(),
    tokenHash: crypto.createHash("sha256").update(token).digest("hex"),
    encrypted: encryptRememberToken(token),
    credentialFingerprint: fingerprint || await currentCredentialFingerprint(username),
    // Single-device binding (1.0.96): the remembered session dies
    // when this account signs in on another computer.
    deviceSessionId: sessionId || "",
    createdAt: new Date(now).toISOString(),
    expiresAt: new Date(now + REMEMBER_ME_DAYS * 24 * 60 * 60 * 1000).toISOString(),
  };
  await writeJsonAtomic(rememberMeFile(), record);
  return { ok: true };
}
async function clearRememberMe() {
  try { await fsp.unlink(rememberMeFile()); } catch {}
  return { ok: true };
}
async function hasRememberedLogin() {
  const record = await readJson(rememberMeFile(), null);
  return Boolean(record && typeof record === "object" && record.username);
}

// Saved sign-in credentials (field prefill, NOT session restore).
// When Remember Me is checked at sign-in, the Employee ID and password
// are stored here so the sign-in fields are filled on the next launch.
// The password is NEVER written in plain text: it lives only inside
// the encrypted blob (same mechanism as the session token — DPAPI via
// safeStorage on Windows, AES-256-GCM with a machine-derived key as
// the fallback). The file is separate from remember-me.json on purpose:
// a failed session restore (e.g. the LAN share briefly unreachable)
// deletes the token record, but the saved fields must survive that.
// Signing in with Remember Me off, forgetting the saved login, or
// changing the password clears this file.
const savedSigninFile = () => userFile("saved-signin.json");
async function saveSavedSignin(username) {
  // The raw password is NEVER stored (1.0.92): staying signed in uses the
  // revocable remember-me session token above; here only the username is
  // kept, encrypted, so the ID field can be prefilled. After the 30-day
  // remembered session ends the user types the password once — nobody,
  // including an Admin on this computer, can view a saved password.
  const record = {
    version: 2,
    username: String(username).trim().toLowerCase(),
    credentials: encryptRememberToken(JSON.stringify({ username: String(username).trim() })),
    savedAt: new Date().toISOString(),
  };
  await writeJsonAtomic(savedSigninFile(), record);
  return { ok: true };
}
async function clearSavedSignin(onlyUsername) {
  if (onlyUsername) {
    const record = await readJson(savedSigninFile(), null);
    if (!record || String(record.username || "").toLowerCase() !== String(onlyUsername).trim().toLowerCase()) return { ok: true };
  }
  try { await fsp.unlink(savedSigninFile()); } catch {}
  return { ok: true };
}
async function getSavedSignin() {
  const record = await readJson(savedSigninFile(), null);
  if (!record || typeof record !== "object" || !record.credentials) return { hasSaved: false };
  const plain = decryptRememberToken(record.credentials);
  if (!plain) return { hasSaved: false };
  try {
    const creds = JSON.parse(plain);
    if (creds && typeof creds.username === "string") {
      // Old records also held the password: never return it, and rewrite
      // the record without it so no raw password stays on disk.
      if (typeof creds.password === "string") saveSavedSignin(creds.username).catch(() => {});
      return { hasSaved: true, username: creds.username };
    }
  } catch { /* corrupted record — treat as no saved sign-in */ }
  return { hasSaved: false };
}
async function tryRememberedLogin(event) {
  const record = await readJson(rememberMeFile(), null);
  if (!record || typeof record !== "object" || !record.username || !record.encrypted) {
    return { ok: false, message: "No saved login on this computer." };
  }
  if (record.expiresAt && Date.parse(record.expiresAt) <= Date.now()) {
    await clearRememberMe();
    return { ok: false, expired: true, message: "Your saved login has expired. Please sign in again." };
  }
  const token = decryptRememberToken(record.encrypted);
  if (!token) return { ok: false, message: "Your saved login could not be read on this computer. Please sign in again." };
  const tokenHash = crypto.createHash("sha256").update(token).digest("hex");
  if (tokenHash !== record.tokenHash) {
    await clearRememberMe();
    return { ok: false, message: "Your saved login is no longer valid. Please sign in again." };
  }
  // Re-validate the account, exactly like a fresh sign-in.
  const access = await getCurrentAccess(record.username).catch(() => null);
  if (!access || !access.employeeId) {
    await clearRememberMe();
    return { ok: false, message: "Your saved account no longer exists or is not active. Please sign in again." };
  }
  const validity = await getAccountValidityFor(access.username);
  if (validity.expired) {
    await clearRememberMe();
    await clearSavedSignin(access.username);
    return { ok: false, accountExpired: true, message: "Your account validity has expired. Please request the Admin to renew your account access." };
  }
  // Password changed/reset since the remembered login was saved:
  // the remembered session is invalidated.
  if (record.credentialFingerprint) {
    const current = await currentCredentialFingerprint(access.username);
    if (current && current !== record.credentialFingerprint) {
      await clearRememberMe();
      await clearSavedSignin(access.username);
      return { ok: false, message: "Your password was changed. Please sign in again." };
    }
  }
  // Single-device binding (1.0.96): if this remembered session was
  // revoked (account signed in on another computer, or admin
  // force-logout), the saved login dies here.
  if (record.deviceSessionId) {
    const check = await checkLanDeviceSession({ deviceSessionId: record.deviceSessionId });
    if (!check.ok) {
      await clearRememberMe();
      await clearSavedSignin(access.username);
      return { ok: false, sessionRevoked: true, message: check.message };
    }
  }
  currentActiveSession = {
    username: access.username, lastActivityAt: Date.now(),
    rememberedUntil: Date.parse(record.expiresAt) || (Date.now() + REMEMBER_ME_DAYS * 86400000),
  };
  currentActiveSession.deviceSessionId = await registerLanDeviceSession(access, true).catch(() => "");
  if (currentActiveSession.deviceSessionId
    && currentActiveSession.deviceSessionId !== record.deviceSessionId) {
    record.deviceSessionId = currentActiveSession.deviceSessionId;
    await writeJsonAtomic(rememberMeFile(), record).catch(() => {});
  }
  await attachOnlineMasterSyncToken(access).catch(() => {});
  authenticatedAdminSessions.set(event.sender.id, currentActiveSession);
  accountActivitySessions.set(event.sender.id, { username: access.username, lastHeartbeat: Date.now() });
  recordAccountActivity(access.username, { login: true }).catch((error) => {
    console.warn("Login activity could not be saved:", error.message);
  });
  logUserActivityByUser(access.employeeId || access.username, access.fullName, {
    action: "login", detail: `Signed in as ${access.fullName || access.username} (remembered login).`,
  }).catch(() => {});
  const moduleAccess = await effectiveModuleAccessForAccess(access);
  return { ok: true, access, validity, remembered: true, moduleAccess, modulePermissions: await effectivePermissionsForAccess(access), lockedModules: GRANT_MODULES.filter((m) => moduleAccess[m.id] === false).map((m) => m.id), message: `Signed in as ${access.fullName} (remembered login).` };
}

// ---------------------------------------------------------------------------
// Single-device enforcement (1.0.96): one account, one computer at a
// time. LAN sign-ins register in ZBOM-Admin/device-sessions.json on
// the office share; a new sign-in revokes the account's older
// sessions beyond its device limit (default 1; Main Admin may allow
// a specific user 2 — account.deviceLimit, set in the Admin Panel
// and shipped to the share, or set in desktop Administration).
// The 60-second heartbeat re-checks the registry (share and, when
// this session also holds an online token, the server), so a revoked
// device is signed out with "Your account was signed in on another
// computer." Remember Me stores its session id and is revoked the
// same way. Honest offline limit: a computer that can reach neither
// the share nor the internet keeps working until first contact.
// Main Admin sessions are registered for visibility but never
// auto-revoked (the owner uses panel + website + desktop).
const DEVICE_SESSIONS_FILE = "device-sessions.json";
const SESSION_REVOKED_MESSAGE = "Your account was signed in on another computer. Please sign in again.";
const SESSION_FORCE_LOGOUT_MESSAGE = "You were signed out by the Admin. Please sign in again.";
function deviceLimitForAccount(account) {
  const raw = Number(account && account.deviceLimit);
  if (!Number.isFinite(raw) || raw < 1) return 1;
  return Math.min(5, Math.floor(raw));
}
async function localDeviceIdentity() {
  const file = userFile("device-id.json");
  let record = await readJson(file, null);
  if (!record || typeof record.deviceId !== "string" || !record.deviceId) {
    record = { deviceId: crypto.randomUUID(), createdAt: new Date().toISOString() };
    await writeJsonAtomic(file, record).catch(() => {});
  }
  return {
    deviceId: record.deviceId,
    deviceName: os.hostname() || "Office computer",
    deviceType: "Desktop app",
  };
}
async function readDeviceSessions(config) {
  const file = sharedJsonFile(config, DEVICE_SESSIONS_FILE);
  if (!file) return null;
  const data = await readJson(file, null);
  if (!data || !Array.isArray(data.sessions)) return { sessions: [] };
  return data;
}
async function writeDeviceSessions(config, data) {
  const file = sharedJsonFile(config, DEVICE_SESSIONS_FILE);
  if (!file) return false;
  await fsp.mkdir(path.dirname(file), { recursive: true });
  await writeJsonAtomic(file, data);
  return true;
}
// Register this sign-in on the share and revoke older sessions of
// the same account beyond the limit. Returns the session id, or ""
// when the share cannot be reached (offline: no LAN enforcement
// until contact; the online token check still applies when present).
async function registerLanDeviceSession(access, remember) {
  try {
    const config = await getConfig();
    if (!sharedJsonFile(config, DEVICE_SESSIONS_FILE)) return "";
    if (!(await isShareReachable(config))) return "";
    const device = await localDeviceIdentity();
    const data = await readDeviceSessions(config);
    if (!data) return "";
    const now = Date.now();
    const sessionId = crypto.randomUUID();
    const username = String(access.username || "").toLowerCase();
    data.sessions = (data.sessions || []).filter((row) =>
      !row.revokedAt || now - Date.parse(row.revokedAt || "") < 30 * 86400000);
    data.sessions.push({
      sessionId,
      username,
      employeeId: access.employeeId || username,
      fullName: access.fullName || "",
      deviceId: device.deviceId,
      deviceName: device.deviceName,
      deviceType: device.deviceType,
      surface: "desktop",
      rememberMe: remember === true,
      createdAt: new Date(now).toISOString(),
      lastActiveAt: new Date(now).toISOString(),
      expiresAt: new Date(now + (remember ? REMEMBER_ME_DAYS * 86400000 : SESSION_TIMEOUT_MS)).toISOString(),
      revokedAt: "",
      revokeReason: "",
    });
    const limit = access.role === "main_admin" ? 999 : deviceLimitForAccount(access);
    const active = data.sessions
      .filter((row) => row.sessionId !== sessionId
        && String(row.username || "").toLowerCase() === username
        && !row.revokedAt
        && Date.parse(row.expiresAt || "") > now)
      .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
    for (const old of active.slice(Math.max(0, limit - 1))) {
      old.revokedAt = new Date(now).toISOString();
      old.revokeReason = "signed-in-elsewhere";
    }
    await writeDeviceSessions(config, data);
    return sessionId;
  } catch {
    return "";
  }
}
// Check this session against the share registry. { ok:true } when
// active or when the share cannot be reached (offline limit);
// { ok:false, message } when revoked.
async function checkLanDeviceSession(session) {
  if (!session || !session.deviceSessionId) return { ok: true };
  try {
    const config = await getConfig();
    if (!sharedJsonFile(config, DEVICE_SESSIONS_FILE)) return { ok: true };
    if (!(await isShareReachable(config))) return { ok: true };
    const data = await readDeviceSessions(config);
    const row = (data.sessions || []).find((r) => r.sessionId === session.deviceSessionId);
    if (!row) return { ok: true };
    if (row.revokedAt) {
      return {
        ok: false,
        message: row.revokeReason === "admin-force-logout"
          ? SESSION_FORCE_LOGOUT_MESSAGE : SESSION_REVOKED_MESSAGE,
      };
    }
    const lastMs = Date.parse(row.lastActiveAt || "");
    if (!Number.isFinite(lastMs) || Date.now() - lastMs > 5 * 60 * 1000) {
      row.lastActiveAt = new Date().toISOString();
      if (!session.rememberedUntil) {
        row.expiresAt = new Date(Date.now() + SESSION_TIMEOUT_MS).toISOString();
      }
      await writeDeviceSessions(config, data).catch(() => {});
    }
    return { ok: true };
  } catch {
    return { ok: true };
  }
}
async function revokeLanDeviceSession(sessionId, reason) {
  if (!sessionId) return;
  try {
    const config = await getConfig();
    if (!(await isShareReachable(config))) return;
    const data = await readDeviceSessions(config);
    const row = (data.sessions || []).find((r) => r.sessionId === sessionId);
    if (row && !row.revokedAt) {
      row.revokedAt = new Date().toISOString();
      row.revokeReason = reason || "logout";
      await writeDeviceSessions(config, data);
    }
  } catch { /* best effort */ }
}
// Admin view (desktop Administration): active LAN sessions +
// force-logout + per-user device limit on the registry record.
async function listLanDeviceSessions() {
  const config = await getConfig();
  const data = await readDeviceSessions(config);
  const now = Date.now();
  return (data?.sessions || [])
    .filter((row) => !row.revokedAt && Date.parse(row.expiresAt || "") > now)
    .sort((a, b) => String(b.lastActiveAt).localeCompare(String(a.lastActiveAt)))
    .map((row) => ({
      sessionId: row.sessionId,
      employeeId: row.employeeId || row.username,
      fullName: row.fullName || "",
      deviceName: row.deviceName || "Unknown device",
      deviceType: row.deviceType || "",
      surface: row.surface || "desktop",
      rememberMe: row.rememberMe === true,
      signedInAt: row.createdAt || "",
      lastActiveAt: row.lastActiveAt || "",
    }));
}

// ---------------------------------------------------------------------------
// Temporary Password: a one-time, 24-hour password the Main Admin creates
// for a user who cannot sign in. The temporary password is stored only as
// a salt+hash (like every password here) with an expiry and a used flag,
// on the account itself — the main password credential is never touched.
// Sign-in accepts it only while it is unused and unexpired; a successful
// sign-in with it marks it used at once, so it cannot be used again, and
// the user is asked to set a new password right away. Expired or already
// used temporary passwords are rejected with a specific message.
// The old manual method (a password pasted into access.json by hand) had
// no expiry, no one-time use and no in-app way to create or check one —
// that is why temporary passwords kept "not working": a file put in the
// wrong folder, or an old cached credential, silently decided the result.
// Temporary-password helpers live in access.js (imported above).
async function generateTempPassword(targetUsername, access) {
  const config = await getConfig();
  // Force a fresh read of the share first: generating on a stale registry
  // and saving it back would silently erase anything added to the share
  // since this computer last read it (e.g. a temp credential pasted from
  // another computer, or an account created there).
  const registry = await loadAccessRegistry(config, true);
  const normalizedTarget = String(targetUsername || "").trim().toLowerCase();
  const isMainTarget = MAIN_ADMIN_USERS.has(normalizedTarget) || normalizedTarget === "admin" || normalizedTarget === "main_admin" || normalizedTarget === "31001625";
  const account = isMainTarget ? null : findAccountByIdentifier(registry, normalizedTarget);
  if (!isMainTarget && !account) return { ok: false, message: "Select a valid account first." };
  const tempPassword = generateTempPasswordValue();
  const credential = buildTempCredential(tempPassword, access.username || "31001625");
  setTempPasswordForAccount(registry, account, isMainTarget, credential);
  try {
    await saveAccessRegistry(config, registry);
  } catch (error) {
    return { ok: false, message: error.message || String(error) };
  }
  return {
    ok: true,
    tempPassword,
    expiresAt: credential.expiresAt,
    targetUsername: isMainTarget ? "31001625" : (account.employeeId || account.windowsUsername),
    targetName: isMainTarget ? "Zakaria Alam Mithu" : account.fullName,
    message: `Temporary password created for ${isMainTarget ? "Zakaria Alam Mithu" : account.fullName}. It works once, for ${TEMP_PASSWORD_HOURS} hours.`,
  };
}

function publicSubAdmin(admin) {
  const { passwordCredential, tempPasswordCredential, ...safeAdmin } = admin;
  return { ...safeAdmin, role: normalizeRole(admin.role), passwordSet: Boolean(passwordCredential?.hash) };
}

// ---------------------------------------------------------------------------
// Data preservation: guarded saves + automatic backups (2026-11-30, 1.0.5)
// ---------------------------------------------------------------------------
// Root causes found 2026-11-30, after accounts disappeared when a new
// version was installed:
//  (1) A registry write made from a stale in-memory/local copy silently
//      overwrote the LAN share's access.json and erased accounts created
//      on another computer. 1.0.2 did this on every writer (non-forced
//      loads); 1.0.3 forced fresh loads, but a forced load STILL falls
//      back to the local cache — or an empty seed registry with no
//      accounts at all — when the share read fails or times out, and the
//      following save then writes that stale/seed registry to the share.
//  (2) Replacing the share's access.json by hand (e.g. pasting an older
//      delivered file over a newer one) erases newer accounts, and no
//      backup existed to recover from.
//  (3) No backup was ever taken before a share write or a software update.
// The installer itself never deletes user data: accounts live on the LAN
// share (never in the install folder) and the local cache in userData
// survives reinstalls. But a bad save can still wipe the share copy, so:
//  - every share write is preceded by a timestamped backup copy,
//  - a registry/rules save first re-reads the share and REFUSES to write
//    when the share holds accounts/rules the in-memory copy no longer has,
//  - an update install backs up the whole ZBOM-Admin data set first.
// A refused save changes nothing on the share; the caller reports it in
// plain words and the user retries. Backups live in ZBOM-Admin/backups/
// as plain JSON files, so the Main Admin can restore one by copying it
// back over the live file — no special tool is needed.
const DATA_BACKUP_DIRNAME = "backups";
const DATA_BACKUP_KEEP = 10;
const DATA_BACKUP_MIN_INTERVAL_MS = 60 * 60 * 1000;
const SHARED_DATA_FILES = [
  "access.json", "module-access.json", "module-grants.json",
  "module-access-audit.json", "user-activity.json", "support-messages.json",
  "user-messages.json", "bom-check-history.json",
  "reviews.json", "account-recovery-requests.json", "account-validity-audit.json",
  "password-reset-requests.json",
  "user-update-log.json",
];
function backupTimestamp(date = new Date()) {
  const p = (n) => String(n).padStart(2, "0");
  return `${date.getFullYear()}${p(date.getMonth() + 1)}${p(date.getDate())}-${p(date.getHours())}${p(date.getMinutes())}${p(date.getSeconds())}`;
}
function backupBaseName(name) {
  return String(name || "").replace(/\.json$/i, "");
}
// Copy the CURRENT share file to ZBOM-Admin/backups/ before it is
// overwritten, keeping the newest DATA_BACKUP_KEEP copies per file.
// Best-effort: a backup failure never blocks the save itself. When
// force is false (high-frequency log appends), at most one backup per
// hour per file is made, so the folder is not flooded with copies.
async function backupSharedFile(config, name, { force = true } = {}) {
  try {
    const sharedPath = sharedJsonFile(config, name);
    if (!sharedPath) return false;
    if (!fs.existsSync(sharedPath)) return false;
    const dir = path.join(config.sharePath, "ZBOM-Admin", DATA_BACKUP_DIRNAME);
    await fsp.mkdir(dir, { recursive: true });
    const base = backupBaseName(name);
    const stamp = backupTimestamp();
    if (!force) {
      const existing = (await fsp.readdir(dir).catch(() => []))
        .filter((f) => f.startsWith(`${base}-`) && f.endsWith(".json"))
        .map((f) => ({ f, mtime: fs.statSync(path.join(dir, f)).mtimeMs }))
        .sort((a, b) => b.mtime - a.mtime);
      if (existing.length && Date.now() - existing[0].mtime < DATA_BACKUP_MIN_INTERVAL_MS) return false;
    }
    const dest = path.join(dir, `${base}-${stamp}.json`);
    await fsp.copyFile(sharedPath, dest);
    const kept = (await fsp.readdir(dir).catch(() => []))
      .filter((f) => f.startsWith(`${base}-`) && f.endsWith(".json"))
      .sort()
      .reverse();
    for (const old of kept.slice(DATA_BACKUP_KEEP)) {
      await fsp.unlink(path.join(dir, old)).catch(() => {});
    }
    return true;
  } catch {
    return false;
  }
}
// Back up every ZBOM-Admin data file into one timestamped folder, used
// before a software update is installed. Best-effort; never throws.
async function backupAllSharedData(config, label) {
  try {
    const stamp = backupTimestamp();
    const dir = path.join(config.sharePath, "ZBOM-Admin", DATA_BACKUP_DIRNAME, `${label}-${stamp}`);
    await fsp.mkdir(dir, { recursive: true });
    let copied = 0;
    for (const name of SHARED_DATA_FILES) {
      const sharedPath = sharedJsonFile(config, name);
      if (sharedPath && fs.existsSync(sharedPath)) {
        await fsp.copyFile(sharedPath, path.join(dir, name)).catch(() => {});
        copied += 1;
      }
    }
    return copied;
  } catch {
    return 0;
  }
}
function registryAccountIds(registry) {
  const ids = new Set();
  for (const account of registry?.subAdmins || []) {
    for (const value of [account.employeeId, account.windowsUsername]) {
      const key = String(value || "").trim().toLowerCase();
      if (key) ids.add(key);
    }
  }
  return ids;
}
// Re-read the share's access.json right before a save. Returns
// { status, registry }: "ok" (fresh copy), "missing" (no file on the
// share — a genuinely fresh setup), or "unreadable" (the file is there
// but could not be read or parsed — never write blind in this case).
async function readSharedAccessRegistryFresh(config) {
  const sharedPath = accessFile(config?.sharePath);
  if (!sharedPath) return { status: "unreadable", registry: null };
  try {
    await fsp.stat(sharedPath);
  } catch {
    return { status: "missing", registry: null };
  }
  try {
    const data = await Promise.race([
      fsp.readFile(sharedPath, "utf8"),
      new Promise((_, reject) => setTimeout(() => reject(new Error("Timeout")), 1500)),
    ]);
    const remote = JSON.parse(data);
    if (remote && remote.departments) return { status: "ok", registry: remote };
  } catch {}
  return { status: "unreadable", registry: null };
}
// The guard every registry save must pass. Refuses (throws a plain-words
// error, changing nothing) when the share's current file holds accounts
// the registry being saved no longer has — e.g. the in-memory copy is
// stale, or is an empty seed because the share read failed. Accounts
// deliberately removed by this very save are listed in removedIds and
// are allowed to be missing. A missing share file (fresh setup) allows
// the save; an unreadable one refuses it.
async function guardRegistrySave(config, registry, removedIds = []) {
  const removed = new Set((removedIds || []).map((v) => String(v || "").trim().toLowerCase()).filter(Boolean));
  const fresh = await readSharedAccessRegistryFresh(config);
  if (fresh.status === "missing") return;
  if (fresh.status !== "ok") {
    throw new Error("The account data on the office network could not be verified right now. Nothing was changed. Please try again.");
  }
  const saveIds = registryAccountIds(registry);
  const missing = [...registryAccountIds(fresh.registry)].filter((id) => !saveIds.has(id) && !removed.has(id));
  if (missing.length) {
    throw new Error("The account data on the office network changed just now (another computer saved first). Nothing was changed. Please try again — your change was not saved.");
  }
  if (fresh.registry.mainAdminPasswordCredential?.hash && !registry.mainAdminPasswordCredential?.hash) {
    throw new Error("The account data on the office network changed just now (another computer saved first). Nothing was changed. Please try again — your change was not saved.");
  }
}
// Re-read a small shared rules store (module-access / module-grants)
// right before saving it, and refuse when the share holds scope keys
// (or grant entries) the copy being saved no longer has. Keys the caller
// deliberately removed in this very save are listed in removedKeys and
// are allowed to be missing — without that, a legitimate revoke/enable
// would be refused as a concurrent change (caught by the grants suite).
async function guardSharedRulesSave(config, fileName, freshKeys, saveKeys, removedKeys = []) {
  const sharedPath = sharedJsonFile(config, fileName);
  if (!sharedPath) return;
  try {
    await fsp.stat(sharedPath);
  } catch {
    return;
  }
  let fresh = null;
  try {
    const data = await Promise.race([
      fsp.readFile(sharedPath, "utf8"),
      new Promise((_, reject) => setTimeout(() => reject(new Error("Timeout")), 1500)),
    ]);
    fresh = JSON.parse(data);
  } catch {
    throw new Error("The settings on the office network could not be verified right now. Nothing was changed. Please try again.");
  }
  const freshSet = new Set(freshKeys(fresh));
  const saveSet = new Set(saveKeys);
  const removed = new Set(removedKeys || []);
  const missing = [...freshSet].filter((k) => !saveSet.has(k) && !removed.has(k));
  if (missing.length) {
    throw new Error("The settings on the office network changed just now (another computer saved first). Nothing was changed. Please try again — your change was not saved.");
  }
}

let cachedAccessRegistry = null;
let cachedAccessRegistryTime = 0;

// Department list migrations for the access registry. Every copy of the
// registry — local cache, forced share read, background share refresh —
// must pass through here, because the background refresh replaces the
// in-memory registry with the share copy: a migration applied only to the
// local copy would be lost as soon as the share read lands, and the new
// department would not appear until some account save persisted it.
// Migrations are idempotent. The migrated list is saved to the local
// cache with the registry below, and to the network copy the next time
// any account is saved.
function migrateRegistryDepartments(registry) {
  registry.departments = registry.departments?.length ? registry.departments : DEFAULT_DEPARTMENTS;
  if (!registry.departmentSchemaVersion || registry.departmentSchemaVersion < 2) {
    registry.departments = registry.departments.map((name) => name === "Knitting" ? "Circular Knitting" : name);
    if (!registry.departments.includes("Flat Knitting")) registry.departments.splice(1, 0, "Flat Knitting");
    (registry.subAdmins || []).forEach((admin) => {
      if (admin.department === "Knitting") admin.department = "Circular Knitting";
    });
    registry.departmentSchemaVersion = 2;
  }
  if (!registry.departmentSchemaVersion || registry.departmentSchemaVersion < 3) {
    // Marketing Department (1.0.22): a new department workspace below
    // Fabric Quality.
    if (!registry.departments.includes("Marketing Department")) {
      const qualityIndex = registry.departments.indexOf("Fabric Quality");
      if (qualityIndex >= 0) registry.departments.splice(qualityIndex + 1, 0, "Marketing Department");
      else registry.departments.push("Marketing Department");
    }
    registry.departmentSchemaVersion = 3;
  }
  if (!registry.departmentSchemaVersion || registry.departmentSchemaVersion < 4) {
    // Others (1.0.84): account-creation department for users who do
    // not belong to a named department, so an "others user" is clear.
    if (!registry.departments.includes("Marketing Department")) {
      registry.departments.push("Marketing Department");
    }
    if (!registry.departments.includes("Others")) {
      registry.departments.push("Others");
    }
    registry.departmentSchemaVersion = 4;
  }
}

async function loadAccessRegistry(config, force = false, meta = null) {
  const now = Date.now();
  if (!force && cachedAccessRegistry && (now - cachedAccessRegistryTime < 30000)) {
    return cachedAccessRegistry;
  }

  const fallback = await readJson(userFile("access-cache.json"), { departments: DEFAULT_DEPARTMENTS, subAdmins: [] });
  fallback.departments = fallback.departments?.length ? fallback.departments : DEFAULT_DEPARTMENTS;
  fallback.subAdmins ||= [];

  let registry = fallback;
  cachedAccessRegistry = registry;
  cachedAccessRegistryTime = now;

  const sharedPath = accessFile(config?.sharePath);
  const readShared = async () => {
    if (!sharedPath) { if (meta) meta.sharedStatus = "missing"; return null; }
    try {
      const data = await Promise.race([
        fsp.readFile(sharedPath, "utf8"),
        new Promise((_, reject) => setTimeout(() => reject(new Error("Timeout")), 1500)),
      ]);
      const remote = JSON.parse(data);
      if (remote && remote.departments) {
        if (meta) meta.sharedStatus = "ok";
        return remote;
      }
      if (meta) meta.sharedStatus = "unreadable";
    } catch (error) {
      if (meta) meta.sharedStatus = error && error.code === "ENOENT" ? "missing" : "unreadable";
    }
    return null;
  };

  if (force) {
    // Password checks must see the credential that is actually on the
    // share right now (e.g. right after access.json was replaced for a
    // password reset). Wait for the share read instead of returning the
    // stale local cache. Falls back to the local cache when the share
    // cannot be reached, so offline sign-in still works.
    const remote = await readShared();
    // Callers that must explain WHY sign-in failed (1.0.51) need to
    // know whether the registry in use came from the share or is only
    // the local cache because the share could not be read.
    if (meta) meta.fromShare = Boolean(remote);
    if (remote) {
      registry = remote;
      migrateRegistryDepartments(registry);
      cachedAccessRegistry = remote;
      cachedAccessRegistryTime = Date.now();
      writeJsonAtomic(userFile("access-cache.json"), remote).catch(() => {});
    }
  } else if (sharedPath) {
    // Background refresh for the normal fast path.
    readShared().then((remote) => {
      if (remote) {
        migrateRegistryDepartments(remote);
        cachedAccessRegistry = remote;
        cachedAccessRegistryTime = Date.now();
        writeJsonAtomic(userFile("access-cache.json"), remote).catch(() => {});
      }
    });
  }

  migrateRegistryDepartments(registry);
  registry.subAdmins ||= [];
  if (!registry.roleSchemaVersion || registry.roleSchemaVersion < 2) {
    registry.subAdmins.forEach((admin) => {
      admin.role = normalizeRole(admin.role);
    });
    registry.roleSchemaVersion = 2;
  }
  if (!registry.userIdLoginSchemaVersion || registry.userIdLoginSchemaVersion < 1) {
    registry.subAdmins.forEach((admin) => {
      if (admin.employeeId) admin.windowsUsername = String(admin.employeeId).trim().toLowerCase();
      admin.designation ||= "";
      admin.role = normalizeRole(admin.role || "power_user");
    });
    registry.userIdLoginSchemaVersion = 1;
  }
  // Account validity (2026-11-28): every account gets a validUntil.
  // Accounts created before this feature have none, so they get 3 months
  // from the upgrade — nobody is locked out by the upgrade itself. The
  // migrated date is saved to the local cache with the registry below,
  // and to the network copy the next time any account is saved.
  if (!registry.validitySchemaVersion || registry.validitySchemaVersion < 1) {
    const migrationUntil = addMonthsToDate(new Date(), VALIDITY_DEFAULT_MONTHS).toISOString();
    (registry.subAdmins || []).forEach((admin) => {
      if (!admin.validUntil || !Number.isFinite(Date.parse(String(admin.validUntil)))) {
        admin.validUntil = migrationUntil;
      }
    });
    registry.validitySchemaVersion = 1;
  }

  cachedAccessRegistry = registry;
  cachedAccessRegistryTime = now;

  writeJsonAtomic(userFile("access-cache.json"), registry).catch(() => {});
  return registry;
}

// Save the access registry (accounts, roles, departments) to the LAN
// share and the local cache, and refresh the in-memory copy. The registry
// is the source of truth on the LAN share, so — like registerUserAccount —
// check reachability first and throw a plain-words error when the share
// cannot be reached or written (the ZBOM-Admin folder must exist there
// and this computer must have write permission). Throws on failure so
// callers (saveSubAdmin, reviewSubAdminRequest, manageSubAdminAccount,
// changeAccountRole) report the real problem instead of a success.
async function saveAccessRegistry(config, registry, opts = {}) {
  registry.version = Date.now();
  const shareReachable = await Promise.race([
    fsp.stat(config.sharePath).then(() => true).catch(() => false),
    new Promise((resolve) => setTimeout(() => resolve(false), 1500)),
  ]);
  if (!shareReachable) {
    throw new Error(`The office network is not reachable. Please connect to the office network and try again.`);
  }
  // Data preservation (1.0.5): back up the current share file, then
  // refuse to overwrite it when it holds accounts this copy no longer
  // has. Activity flushes pass backup:false — they only touch
  // timestamps, and a backup on every flush would flood the folder.
  if (opts.backup !== false) await backupSharedFile(config, "access.json");
  await guardRegistrySave(config, registry, opts.removedIds || []);
  try {
    await writeJsonAtomic(accessFile(config.sharePath), registry);
  } catch (error) {
    throw new Error(`Could not save the account: the office network folder could not be created. Please check that this computer has write permission on the office network.`);
  }
  await writeJsonAtomic(userFile("access-cache.json"), registry);
  cachedAccessRegistry = registry;
  cachedAccessRegistryTime = Date.now();
  return { ok: true };
}

function moduleAccessFile(sharePath) {
  return path.join(sharePath, "ZBOM-Admin", "module-access.json");
}
function moduleAccessAuditFile(sharePath) {
  return path.join(sharePath, "ZBOM-Admin", "module-access-audit.json");
}
function emptyModuleAccess() {
  return { version: 1, updatedAt: "", updatedBy: "", userDenies: {}, departmentDenies: {} };
}
function normalizeModuleAccess(raw) {
  const rules = emptyModuleAccess();
  if (raw && typeof raw === "object") {
    if (raw.userDenies && typeof raw.userDenies === "object") rules.userDenies = raw.userDenies;
    if (raw.departmentDenies && typeof raw.departmentDenies === "object") rules.departmentDenies = raw.departmentDenies;
    if (typeof raw.updatedAt === "string") rules.updatedAt = raw.updatedAt;
    if (typeof raw.updatedBy === "string") rules.updatedBy = raw.updatedBy;
  }
  return rules;
}

let cachedModuleAccess = null;
let cachedModuleAccessTime = 0;
async function loadModuleAccess(config, force = false) {
  const now = Date.now();
  if (!force && cachedModuleAccess && now - cachedModuleAccessTime < 30000) return cachedModuleAccess;
  const fallback = normalizeModuleAccess(await readJson(userFile("module-access-cache.json"), emptyModuleAccess()));
  let rules = fallback;
  cachedModuleAccess = rules;
  cachedModuleAccessTime = now;
  const sharedPath = config?.sharePath ? moduleAccessFile(config.sharePath) : null;
  if (sharedPath) {
    try {
      const data = await Promise.race([
        fsp.readFile(sharedPath, "utf8"),
        new Promise((_, reject) => setTimeout(() => reject(new Error("Timeout")), 1500)),
      ]);
      const remote = normalizeModuleAccess(JSON.parse(data));
      rules = remote;
      cachedModuleAccess = remote;
      cachedModuleAccessTime = Date.now();
      writeJsonAtomic(userFile("module-access-cache.json"), remote).catch(() => {});
    } catch {}
  }
  return rules;
}
async function saveModuleAccess(config, rules, opts = {}) {
  rules.updatedAt = new Date().toISOString();
  const shareReachable = await Promise.race([
    fsp.stat(config.sharePath).then(() => true).catch(() => false),
    new Promise((resolve) => setTimeout(() => resolve(false), 1500)),
  ]);
  if (!shareReachable) {
    throw new Error(`The office network is not reachable. Please connect to the office network and try again.`);
  }
  // Data preservation (1.0.5): back up, then refuse when the share holds
  // deny-rule scopes this copy no longer has.
  await backupSharedFile(config, "module-access.json");
  await guardSharedRulesSave(
    config,
    "module-access.json",
    (fresh) => [...Object.keys(normalizeModuleAccess(fresh).userDenies || {}), ...Object.keys(normalizeModuleAccess(fresh).departmentDenies || {})],
    [...Object.keys(rules.userDenies || {}), ...Object.keys(rules.departmentDenies || {})],
    opts.removedScopeKeys || [],
  );
  try {
    await writeJsonAtomic(moduleAccessFile(config.sharePath), rules);
  } catch (error) {
    throw new Error(`Could not save module access: the office network folder could not be written. Please check that this computer has write permission on the office network.`);
  }
  await writeJsonAtomic(userFile("module-access-cache.json"), rules);
  cachedModuleAccess = rules;
  cachedModuleAccessTime = Date.now();
  return { ok: true };
}
async function loadModuleAccessAudit(config) {
  const fallback = await readJson(userFile("module-access-audit-cache.json"), []);
  const list = Array.isArray(fallback) ? fallback : [];
  const sharedPath = config?.sharePath ? moduleAccessAuditFile(config.sharePath) : null;
  if (sharedPath) {
    try {
      const data = await Promise.race([
        fsp.readFile(sharedPath, "utf8"),
        new Promise((_, reject) => setTimeout(() => reject(new Error("Timeout")), 1500)),
      ]);
      const remote = JSON.parse(data);
      if (Array.isArray(remote)) return remote;
    } catch {}
  }
  return list;
}
async function appendModuleAccessAudit(config, entry) {
  const list = await loadModuleAccessAudit(config);
  list.unshift(entry);
  let trimmed = list.slice(0, 500);
  // Data preservation (1.0.5): merge with the fresh share copy so
  // entries added on another computer are kept.
  try {
    const data = await Promise.race([
      fsp.readFile(moduleAccessAuditFile(config.sharePath), "utf8"),
      new Promise((_, reject) => setTimeout(() => reject(new Error("Timeout")), 1500)),
    ]);
    const fresh = JSON.parse(data);
    if (Array.isArray(fresh)) trimmed = mergeAppendLists(trimmed, fresh, 500);
  } catch {}
  await backupSharedFile(config, "module-access-audit.json", { force: false });
  try {
    await writeJsonAtomic(moduleAccessAuditFile(config.sharePath), trimmed);
  } catch {}
  await writeJsonAtomic(userFile("module-access-audit-cache.json"), trimmed).catch(() => {});
  return trimmed;
}

function isModuleDeniedFor(rules, username, departments, moduleId) {
  const userKey = String(username || "").trim().toLowerCase();
  if (userKey) {
    const denied = rules.userDenies?.[userKey];
    if (Array.isArray(denied) && denied.includes(moduleId)) return true;
  }
  for (const dept of departments || []) {
    const slug = departmentSlug(dept);
    if (!slug) continue;
    const denied = rules.departmentDenies?.[slug];
    if (Array.isArray(denied) && denied.includes(moduleId)) return true;
  }
  return false;
}
function effectiveModuleAccess(rules, username, departments, isMainAdmin, grants = null) {
  const map = {};
  for (const mod of MODULE_ACCESS_MODULES) {
    if (GRANT_MODULE_IDS.has(mod.id)) {
      // Restricted modules are default-locked: only the Main Admin or a
      // user with an explicit grant may use them. When grants cannot be
      // loaded (null), fail closed — locked for everyone but the Admin.
      map[mod.id] = isMainAdmin ? true : (grants ? isModuleGrantedFor(grants, username, mod.id) : false);
    } else {
      map[mod.id] = isMainAdmin ? true : !isModuleDeniedFor(rules, username, departments, mod.id);
    }
  }
  return map;
}
async function effectiveModuleAccessForAccess(access) {
  // Batch D: view column of the allow-based matrix (guest/free
  // calculators-only and grant-locked strictness live in the
  // engine; legacy deny/grant state is folded in).
  const matrix = await effectivePermissionsForAccess(access);
  const map = {};
  for (const mod of MODULE_ACCESS_MODULES) {
    map[mod.id] = Boolean(matrix[mod.id] && matrix[mod.id].view);
  }
  return map;
}
async function moduleAccessDenied(event, moduleId, action = "view", payload = null) {
  return permissionDenied(event, moduleId, action, payload);
}

// ---------------------------------------------------------------------------
// Restricted modules: default-locked, per-user grants only.
// Fabric Material Code and Dia Wise Summary are locked for everyone by
// default. The Main Admin can grant one user access to one module at a
// time; grants are independent — granting Fabric Material Code never
// grants Dia Wise Summary, and vice versa. There are no department grants
// for these modules. Guests have no Employee ID, so they are never
// granted. The Main Admin is always allowed (they grant the access).
// Grants live on the LAN share (ZBOM-Admin/module-grants.json) with a
// local cache fallback, like the deny rules. Changes are written to the
// same access-change audit log (ZBOM-Admin/module-access-audit.json).
const GRANT_MODULES = [
  { id: "materials", label: "Fabric Material Code" },
  { id: "diaWiseSummary", label: "Dia Wise Summary" },
  // Knitting Team Salary grants were REMOVED in 1.0.66: salary is visible
  // to the Main Admin only. Legacy manpowerSalary* ids still stored
  // in module-grants.json are dropped by normalizeModuleGrants and
  // never reveal salary (see LEGACY_SALARY_GRANT_IDS).
];
const GRANT_MODULE_IDS = new Set(GRANT_MODULES.map((m) => m.id));

function moduleGrantsFile(sharePath) {
  return path.join(sharePath, "ZBOM-Admin", "module-grants.json");
}
function emptyModuleGrants() {
  return { version: 1, updatedAt: "", updatedBy: "", grants: { materials: [], diaWiseSummary: [] } };
}
function normalizeModuleGrants(raw) {
  const store = emptyModuleGrants();
  if (raw && typeof raw === "object") {
    if (raw.grants && typeof raw.grants === "object") {
      for (const mod of GRANT_MODULES) {
        const list = raw.grants[mod.id];
        if (Array.isArray(list)) store.grants[mod.id] = list.map((v) => String(v).trim().toLowerCase()).filter(Boolean);
      }
    }
    if (typeof raw.updatedAt === "string") store.updatedAt = raw.updatedAt;
    if (typeof raw.updatedBy === "string") store.updatedBy = raw.updatedBy;
  }
  return store;
}

let cachedModuleGrants = null;
let cachedModuleGrantsTime = 0;
async function loadModuleGrants(config, force = false) {
  const now = Date.now();
  if (!force && cachedModuleGrants && now - cachedModuleGrantsTime < 30000) return cachedModuleGrants;
  const fallback = normalizeModuleGrants(await readJson(userFile("module-grants-cache.json"), emptyModuleGrants()));
  let store = fallback;
  cachedModuleGrants = store;
  cachedModuleGrantsTime = now;
  const sharedPath = config?.sharePath ? moduleGrantsFile(config.sharePath) : null;
  if (sharedPath) {
    try {
      const data = await Promise.race([
        fsp.readFile(sharedPath, "utf8"),
        new Promise((_, reject) => setTimeout(() => reject(new Error("Timeout")), 1500)),
      ]);
      const remote = normalizeModuleGrants(JSON.parse(data));
      store = remote;
      cachedModuleGrants = remote;
      cachedModuleGrantsTime = Date.now();
      writeJsonAtomic(userFile("module-grants-cache.json"), remote).catch(() => {});
    } catch {}
  }
  return store;
}
async function saveModuleGrants(config, store, opts = {}) {
  store.updatedAt = new Date().toISOString();
  const shareReachable = await Promise.race([
    fsp.stat(config.sharePath).then(() => true).catch(() => false),
    new Promise((resolve) => setTimeout(() => resolve(false), 1500)),
  ]);
  if (!shareReachable) {
    throw new Error(`The office network is not reachable. Please connect to the office network and try again.`);
  }
  // Data preservation (1.0.5): back up, then refuse when the share holds
  // grant entries this copy no longer has.
  await backupSharedFile(config, "module-grants.json");
  await guardSharedRulesSave(
    config,
    "module-grants.json",
    (fresh) => Object.values(normalizeModuleGrants(fresh).grants || {}).flat(),
    Object.values(store.grants || {}).flat(),
    opts.removedIds || [],
  );
  try {
    await writeJsonAtomic(moduleGrantsFile(config.sharePath), store);
  } catch (error) {
    throw new Error(`Could not save module grants: the office network folder could not be written. Please check that this computer has write permission on the office network.`);
  }
  await writeJsonAtomic(userFile("module-grants-cache.json"), store);
  cachedModuleGrants = store;
  cachedModuleGrantsTime = Date.now();
  return { ok: true };
}
function isModuleGrantedFor(store, employeeId, moduleId) {
  const key = String(employeeId || "").trim().toLowerCase();
  if (!key) return false;
  const list = store?.grants?.[moduleId];
  return Array.isArray(list) && list.includes(key);
}
async function moduleGrantDenied(event, moduleId) {
  const access = await accessForEvent(event);
  if (access.mustChangePassword) {
    return { ok: false, code: "must-change-password", message: "Please set a new password first — a temporary-password sign-in can only change the password." };
  }
  if (access.role === "main_admin") return null;
  const config = await getConfig();
  const store = await loadModuleGrants(config);
  const key = String(access.employeeId || access.username || "").trim().toLowerCase();
  if (isModuleGrantedFor(store, key, moduleId)) return null;
  const label = (GRANT_MODULES.find((m) => m.id === moduleId) || {}).label || moduleId;
  return { ok: false, message: `Access to ${label} is locked. Please ask the Main Admin for access.` };
}


// ---------------------------------------------------------------------------
// Allow-based permissions (Batch D, 1.0.71) — desktop mirror of
// api/_permissions.cjs. Explicit rows live on the LAN share in
// ZBOM-Admin/permissions.json { users:{id:rows}, departments:{name:rows},
// companySettings:{moduleId:bool} } with a local cache fallback.
// Role defaults reproduce pre-D access; legacy deny rules are
// explicit deny overrides and legacy Fabric/Dia grants explicit
// user allows, so nobody loses access. Grant-locked modules open
// only with a per-user Allow (or Main Admin). Salary is never a
// permission (Main-Admin-only, 1.0.66). Panel changes arrive via
// sealed ops (set-permissions / set-department-permissions /
// set-company-modules in user-update.js).
// ---------------------------------------------------------------------------
const PERMISSION_ACTIONS = ["view", "upload", "download", "edit", "delete", "manage"];
const PERMISSION_MODULES = [
  ...MODULE_ACCESS_MODULES.map((m) => ({
    ...m,
    grantLocked: GRANT_MODULE_IDS.has(m.id),
    calculator: PUBLIC_GUEST_MODULE_IDS.has(m.id),
    explicitOnly: m.id === "masterFileUpload",
  })),
  { id: "departmentFiles", label: "Department Files" },
  { id: "administration", label: "Administration" },
];
function permissionsFile(sharePath) {
  return path.join(sharePath, "ZBOM-Admin", "permissions.json");
}
function emptyPermissions() {
  return { version: 1, updatedAt: "", updatedBy: "", users: {}, departments: {}, companySettings: {} };
}
function normalizePermissions(raw) {
  const clean = userUpdate.normalizePermissionsState(raw || {});
  const store = emptyPermissions();
  store.users = clean.users;
  store.departments = clean.departments;
  store.companySettings = clean.companySettings;
  if (raw && typeof raw.updatedAt === "string") store.updatedAt = raw.updatedAt;
  if (raw && typeof raw.updatedBy === "string") store.updatedBy = raw.updatedBy;
  return store;
}
let cachedPermissions = null;
let cachedPermissionsTime = 0;
async function loadPermissions(config, force = false) {
  const now = Date.now();
  if (!force && cachedPermissions && now - cachedPermissionsTime < 30000) return cachedPermissions;
  let store = normalizePermissions(await readJson(userFile("permissions-cache.json"), emptyPermissions()));
  cachedPermissions = store;
  cachedPermissionsTime = now;
  const sharedPath = config?.sharePath ? permissionsFile(config.sharePath) : null;
  if (sharedPath) {
    try {
      const data = await Promise.race([
        fsp.readFile(sharedPath, "utf8"),
        new Promise((_, reject) => setTimeout(() => reject(new Error("Timeout")), 1500)),
      ]);
      store = normalizePermissions(JSON.parse(data));
      cachedPermissions = store;
      cachedPermissionsTime = Date.now();
      writeJsonAtomic(userFile("permissions-cache.json"), store).catch(() => {});
    } catch {}
  }
  return store;
}
async function savePermissions(config, store, opts = {}) {
  store.updatedAt = new Date().toISOString();
  const shareReachable = await Promise.race([
    fsp.stat(config.sharePath).then(() => true).catch(() => false),
    new Promise((resolve) => setTimeout(() => resolve(false), 1500)),
  ]);
  if (!shareReachable) {
    throw new Error("The office network is not reachable. Please connect to the office network and try again.");
  }
  await backupSharedFile(config, "permissions.json");
  const scopeKeys = (s) => [
    ...Object.keys(s.users || {}).map((k) => "user:" + k),
    ...Object.keys(s.departments || {}).map((k) => "dept:" + k),
  ];
  await guardSharedRulesSave(
    config, "permissions.json",
    (fresh) => scopeKeys(normalizePermissions(fresh)),
    scopeKeys(store),
    opts.removedScopeKeys || [],
  );
  try {
    await writeJsonAtomic(permissionsFile(config.sharePath), store);
  } catch (error) {
    throw new Error("Could not save permissions: the office network folder could not be written. Please check that this computer has write permission on the office network.");
  }
  await writeJsonAtomic(userFile("permissions-cache.json"), store);
  cachedPermissions = store;
  cachedPermissionsTime = Date.now();
  return { ok: true };
}
function permissionRoleDefaults(role) {
  const base = {
    standard_user: ["view", "download"],
    power_user: ["view", "download", "upload", "edit"],
    department_head: ["view", "download", "upload", "edit"],
    master_user: ["view", "download", "upload", "edit", "delete"],
    admin: PERMISSION_ACTIONS.slice(),
    company_admin: PERMISSION_ACTIONS.slice(),
  }[role] || ["view", "download"];
  const out = {};
  for (const mod of PERMISSION_MODULES) {
    if (mod.calculator) out[mod.id] = ["view", "download"];
    else if (mod.grantLocked) out[mod.id] = [];
    else if (mod.explicitOnly) out[mod.id] = (role === "admin" || role === "company_admin") ? PERMISSION_ACTIONS.slice() : [];
    else if (mod.id === "administration") {
      out[mod.id] = (role === "admin" || role === "company_admin")
        ? PERMISSION_ACTIONS.slice()
        : role === "department_head" ? ["view"] : [];
    } else out[mod.id] = base.slice();
  }
  return out;
}
// Effective matrix for an access object. Pure given the stores, so
// tests can spot-check precedence without Electron.
function effectivePermissionsFor(access, rules, grants, store) {
  const matrix = {};
  const role = normalizeRole(access.role || "standard_user");
  if (role === "main_admin") {
    for (const mod of PERMISSION_MODULES) {
      matrix[mod.id] = Object.fromEntries(PERMISSION_ACTIONS.map((a) => [a, true]));
    }
    return matrix;
  }
  const key = String(access.employeeId || access.username || "").trim().toLowerCase();
  const departments = access.departments || [];
  const defaults = permissionRoleDefaults(role);
  const userRows = (store && store.users && store.users[key]) || [];
  const userMap = new Map(userRows.map((r) => [r.module_id + "|" + r.action, r.effect]));
  const deptMaps = departments.map((dept) => {
    const rows = (store && store.departments
      && (store.departments[dept]
        || Object.entries(store.departments).find(([name]) =>
          departmentSlug(name) === departmentSlug(dept))?.[1])) || [];
    return new Map(rows.map((r) => [r.module_id + "|" + r.action, r.effect]));
  });
  const grantActions = ["view", "download",
    ...((defaults.manpower || []).includes("upload") ? ["upload", "edit"] : []),
    ...((defaults.manpower || []).includes("delete") ? ["delete"] : [])];
  for (const mod of PERMISSION_MODULES) {
    matrix[mod.id] = {};
    const companyDisabled = store && store.companySettings
      && store.companySettings[mod.id] === false;
    const hasGrant = mod.grantLocked && grants && isModuleGrantedFor(grants, key, mod.id);
    for (const action of PERMISSION_ACTIONS) {
      const cell = mod.id + "|" + action;
      let allowed;
      if (companyDisabled) allowed = false;
      else if (role === "guest" || access.mustChangePassword) {
        allowed = Boolean(mod.calculator) && (action === "view" || action === "download");
      } else if (userMap.has(cell)) allowed = userMap.get(cell) === "allow";
      else if (hasGrant && grantActions.includes(action)) allowed = true;
      else if (rules && isModuleDeniedFor(rules, key, [], mod.id)) allowed = false;
      else if (!mod.grantLocked && deptMaps.some((m) => m.get(cell) === "deny")) allowed = false;
      else if (!mod.grantLocked && !mod.explicitOnly && deptMaps.some((m) => m.get(cell) === "allow")) allowed = true;
      else if (!mod.grantLocked && rules && isModuleDeniedFor(rules, "", departments, mod.id)) allowed = false;
      else allowed = (defaults[mod.id] || []).includes(action);
      matrix[mod.id][action] = allowed;
    }
  }
  return matrix;
}
async function effectivePermissionsForAccess(access) {
  const config = await getConfig();
  const [rules, grants, store] = await Promise.all([
    loadModuleAccess(config), loadModuleGrants(config), loadPermissions(config),
  ]);
  return effectivePermissionsFor(access, rules, grants, store);
}
// Master File Upload: a user with explicit Allow on masterFileUpload
// may update every master THROUGH the one-workbook page only. The
// flag alone grants nothing; the permission matrix is re-checked.
async function hasMasterFileUpload(event, action = "upload") {
  const access = await accessForEvent(event);
  if (!access || access.role === "guest" || access.mustChangePassword) return false;
  if (access.role === "main_admin" || access.role === "admin") return true;
  if (action === "download") return false; // full workbook: Admin only
  const matrix = await effectivePermissionsForAccess(access);
  return Boolean(matrix.masterFileUpload && matrix.masterFileUpload[action]);
}
async function permissionDenied(event, moduleId, action = "view", payload = null) {
  const access = await accessForEvent(event);
  if (access.mustChangePassword) {
    return { ok: false, code: "must-change-password", message: "Please set a new password first — a temporary-password sign-in can only change the password." };
  }
  const label = (PERMISSION_MODULES.find((m) => m.id === moduleId) || {}).label || moduleId;
  if (access.role === "guest" && !PUBLIC_GUEST_MODULE_IDS.has(moduleId)) {
    return { ok: false, code: "sign-in-required", message: `Sign in to access ${label}.` };
  }
  if (access.role === "main_admin") return null;
  if (payload && payload.viaMasterFileUpload && action === "upload"
      && await hasMasterFileUpload(event, "upload")) return null;
  const matrix = await effectivePermissionsForAccess(access);
  if (matrix[moduleId] && matrix[moduleId][action]) return null;
  return {
    ok: false, code: "module-denied",
    message: action === "view" && GRANT_MODULE_IDS.has(moduleId)
      ? `Access to ${label} is locked. Please ask the Main Admin for access.`
      : action === "view"
      ? `Access to ${label} is disabled by the Admin.`
      : `You do not have ${action} permission for ${label}. Please contact the Admin.`,
  };
}

// ---------------------------------------------------------------------------
// User Activity Log (Admin — User Activity Summary & Monitoring)
// ---------------------------------------------------------------------------
// Every important user action is appended here (newest first, capped at
// 2000 entries) on the LAN share (ZBOM-Admin/user-activity.json) with a
// local cache fallback. The Admin dashboard reads this file — nothing is
// invented: when a user has no entries, the dashboard shows
// "No Historical Data Available".
const USER_ACTIVITY_MAX_ENTRIES = 2000;
function userActivityFile(sharePath) {
  return path.join(sharePath, "ZBOM-Admin", "user-activity.json");
}
async function loadUserActivity(config) {
  const fallback = await readJson(userFile("user-activity-cache.json"), []);
  const list = Array.isArray(fallback) ? fallback : [];
  const sharedPath = config?.sharePath ? userActivityFile(config.sharePath) : null;
  if (sharedPath) {
    try {
      const data = await Promise.race([
        fsp.readFile(sharedPath, "utf8"),
        new Promise((_, reject) => setTimeout(() => reject(new Error("Timeout")), 1500)),
      ]);
      const remote = JSON.parse(data);
      if (Array.isArray(remote)) return remote;
    } catch {}
  }
  return list;
}
// Activity-log writes are SERIALIZED through one promise queue. The
// load → re-read → merge → write sequence is not atomic: two appends
// running at the same time (e.g. a handler's audit entry racing the
// 60-second usage ping from recordUsage) can both load the same base
// list, and the last writer then clobbers the first writer's entry —
// the merge only protects against entries written BEFORE the re-read.
// The loss is silent (every caller swallows errors), so entries vanished
// with the operation still reporting success. Serializing the appends
// makes the sequence atomic with respect to other appends on this
// computer; the re-read merge still protects against other computers.
let userActivityWriteQueue = Promise.resolve();
async function appendUserActivity(config, entry) {
  const run = async () => {
    const list = await loadUserActivity(config);
    list.unshift(entry);
    let trimmed = list.slice(0, USER_ACTIVITY_MAX_ENTRIES);
    // Data preservation (1.0.5): re-read the share copy right before
    // writing and merge, so entries added by another computer in between
    // are kept instead of being overwritten.
    try {
      const data = await Promise.race([
        fsp.readFile(userActivityFile(config.sharePath), "utf8"),
        new Promise((_, reject) => setTimeout(() => reject(new Error("Timeout")), 1500)),
      ]);
      const fresh = JSON.parse(data);
      if (Array.isArray(fresh)) trimmed = mergeAppendLists(trimmed, fresh, USER_ACTIVITY_MAX_ENTRIES);
    } catch {}
    await backupSharedFile(config, "user-activity.json", { force: false });
    try {
      await writeJsonAtomic(userActivityFile(config.sharePath), trimmed);
    } catch {}
    await writeJsonAtomic(userFile("user-activity-cache.json"), trimmed).catch(() => {});
    return trimmed;
  };
  const queued = userActivityWriteQueue.then(run, run);
  userActivityWriteQueue = queued.catch(() => {});
  return queued;
}


// ---------------------------------------------------------------------------
// Remote Admin Batch 2 (1.0.54): sealed user-update watcher + apply +
// reverse state export. Plan: remote-admin-plan.md §2, §5–§8.
// The SEAL is the authority: a file exported from the Main Admin's web
// panel and verified against the trusted Ed25519 public key is applied
// by whichever office PC sees it first — any signed-in role, even a
// Guest session (user confirmation of this one point is still pending;
// see the Batch 2 report). A bad/missing seal, an unknown version or
// an invalid op rejects the whole file untouched. When the office
// network is unreachable the file waits in place and is retried — it
// is NEVER applied to the local cache alone.
// ---------------------------------------------------------------------------
const USER_UPDATE_LOG_FILE = "user-update-log.json";
const USER_UPDATE_LOG_MAX = 200;
const userUpdateState = {
  enabled: true,
  folders: [], // [{ label, path, found }]
  publicKeySource: "none", // "share" | "baked" | "none"
  queue: Promise.resolve(),
  watchers: [],
  lastResult: null,
  retryTimer: null,
};

function bakedUpdatePublicKeyPath() {
  return path.join(__dirname, "update-public-key.pem");
}
async function readPublicKeyFile(file) {
  try {
    const pem = await fsp.readFile(file, "utf8");
    // Validate it really is a public key before trusting it.
    crypto.createPublicKey(pem);
    return pem;
  } catch {
    return null;
  }
}
// Trusted public key: share copy preferred (rotation = replace the
// share copy), baked-in build copy as fallback, none = watcher idle
// (fail closed, plan §6).
async function resolveUpdatePublicKey(config) {
  const shareKeyPath = sharePathUsable(config?.sharePath)
    ? path.join(config.sharePath, "ZBOM-Admin", "update-public-key.pem")
    : null;
  if (shareKeyPath) {
    const shareKey = await readPublicKeyFile(shareKeyPath);
    if (shareKey) return { pem: shareKey, source: "share" };
  }
  const baked = await readPublicKeyFile(bakedUpdatePublicKeyPath());
  if (baked) return { pem: baked, source: "baked" };
  return { pem: null, source: "none" };
}
// One-time setup helper (plan §11): write the baked public key to the
// share when it is missing there. Never overwrites an existing share
// copy (that is how key rotation works).
async function ensureShareUpdatePublicKey(config) {
  try {
    if (!sharePathUsable(config?.sharePath)) return false;
    if (!(await isShareReachable(config))) return false;
    const shareKeyPath = path.join(config.sharePath, "ZBOM-Admin", "update-public-key.pem");
    if (fs.existsSync(shareKeyPath)) return false;
    const baked = await readPublicKeyFile(bakedUpdatePublicKeyPath());
    if (!baked) return false;
    await fsp.mkdir(path.dirname(shareKeyPath), { recursive: true });
    await fsp.writeFile(shareKeyPath, baked, { flag: "wx" });
    return true;
  } catch {
    return false;
  }
}

async function loadUserUpdateLog(config) {
  const raw = await loadSharedJson(config, USER_UPDATE_LOG_FILE, []);
  return Array.isArray(raw) ? raw : [];
}
async function appendUserUpdateLog(config, entry) {
  const list = await loadUserUpdateLog(config);
  list.unshift(entry);
  let trimmed = list.slice(0, USER_UPDATE_LOG_MAX);
  // Re-read-merge like the other append-only logs (1.0.5) so an entry
  // written by another computer is never overwritten.
  try {
    const data = await Promise.race([
      fsp.readFile(sharedJsonFile(config, USER_UPDATE_LOG_FILE), "utf8"),
      new Promise((_, reject) => setTimeout(() => reject(new Error("Timeout")), 1500)),
    ]);
    const fresh = JSON.parse(data);
    if (Array.isArray(fresh)) {
      const seen = new Set(trimmed.map((e) => e.fileId));
      for (const e of fresh) if (e && e.fileId && !seen.has(e.fileId)) trimmed.push(e);
      trimmed.sort((a, b) => String(b.appliedAt || "").localeCompare(String(a.appliedAt || "")));
      trimmed = trimmed.slice(0, USER_UPDATE_LOG_MAX);
    }
  } catch {}
  await saveSharedJson(config, USER_UPDATE_LOG_FILE, trimmed);
  return trimmed;
}

function userUpdateLastResultFile() {
  return userFile("user-update-last-result.json");
}
async function recordUserUpdateResult(result) {
  userUpdateState.lastResult = result;
  await writeJsonAtomic(userUpdateLastResultFile(), result).catch(() => {});
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send("zbom:user-update-notice", result);
  }
  return result;
}
async function auditUserUpdate(config, action, detail) {
  // On a non-Windows test machine the UNC share path is not a real
  // folder; appendUserActivity would create a junk directory named
  // after it. The share audit only makes sense on a usable share.
  if (!sharePathUsable(config?.sharePath)) return;
  await appendUserActivity(config, {
    at: new Date().toISOString(),
    by: "web-admin-panel",
    byName: "Web Admin Panel",
    action,
    detail,
  }).catch(() => {});
}

// Read one ZBOM-Admin JSON file straight from the share (forced, no
// cache fallback). Returns { status:"ok", data } | { status:"missing" }
// | { status:"unreadable" } — apply must never guess from the cache.
async function readShareJsonFresh(config, name) {
  const sharedPath = sharedJsonFile(config, name);
  if (!sharedPath) return { status: "unreadable", data: null };
  try {
    await fsp.stat(sharedPath);
  } catch {
    return { status: "missing", data: null };
  }
  try {
    const data = await Promise.race([
      fsp.readFile(sharedPath, "utf8"),
      new Promise((_, reject) => setTimeout(() => reject(new Error("Timeout")), 1500)),
    ]);
    return { status: "ok", data: JSON.parse(data) };
  } catch {
    return { status: "unreadable", data: null };
  }
}

// The one apply pipeline (plan §7.3) — watcher and manual import both
// run it. Returns a result object; never throws for file problems.
// status: "applied" | "rejected" | "skipped" | "queued"
async function applyUserUpdateFile(buffer, source) {
  const config = await getConfig();
  const pc = os.hostname();
  const reject = async (message, fileId = "") => {
    const result = { status: "rejected", ok: false, fileId, source, pc, at: new Date().toISOString(), message };
    await auditUserUpdate(config, "user-update-rejected", `${message}${fileId ? ` File ${fileId}.` : ""} Source: ${source}, PC: ${pc}.`);
    return recordUserUpdateResult(result);
  };

  if (!Buffer.isBuffer(buffer) || buffer.length > userUpdate.UPDATE_FILE_MAX_BYTES) {
    return reject("This update file is too large and was not applied.");
  }
  let file;
  try {
    file = JSON.parse(buffer.toString("utf8"));
  } catch {
    return reject("This file could not be read as a ZBOM user update and was not applied.");
  }
  const shape = userUpdate.validateUpdateFileShape(file);
  if (!shape.ok) return reject(shape.message, String(file?.fileId || ""));
  if (shape.legacyCompany) {
    // Pre-1.0.67 sealed file without company identity: accepted
    // during the B1 transition, audit-logged (seal still verified
    // below before anything applies).
    await auditUserUpdate(config, "user-update-legacy-company",
      `Legacy user update file ${file.fileId} has no company identity and was accepted for Square Fashions during the transition. Source: ${source}, PC: ${pc}.`);
  }

  const { pem, source: keySource } = await resolveUpdatePublicKey(config);
  userUpdateState.publicKeySource = keySource;
  if (!pem) {
    return reject("No trusted update key is installed on this computer, so the file was not applied.", file.fileId);
  }
  if (!userUpdate.verifyUpdateFile(file, pem)) {
    return reject("This file could not be verified — it was not applied. Only files exported from the admin panel are accepted.", file.fileId);
  }

  // Share must be reachable and freshly readable; otherwise queue.
  if (!(await isShareReachable(config))) {
    const result = {
      status: "queued", ok: false, fileId: file.fileId, source, pc, at: new Date().toISOString(),
      message: "A signed user update is waiting: the office network could not be reached, so it will be applied when the network returns.",
    };
    return recordUserUpdateResult(result);
  }
  await ensureShareUpdatePublicKey(config);

  const log = await loadUserUpdateLog(config);
  if (log.some((e) => e && e.fileId === file.fileId)) {
    const result = {
      status: "skipped", ok: true, fileId: file.fileId, source, pc, at: new Date().toISOString(),
      message: `User update ${file.fileId} was already applied and was skipped.`,
    };
    await auditUserUpdate(config, "user-update-skipped", `${result.message} Source: ${source}, PC: ${pc}.`);
    return recordUserUpdateResult(result);
  }

  const registryMeta = {};
  const registry = await loadAccessRegistry(config, true, registryMeta);
  const moduleAccessFresh = await readShareJsonFresh(config, "module-access.json");
  const moduleGrantsFresh = await readShareJsonFresh(config, "module-grants.json");
  const recoveryFresh = await readShareJsonFresh(config, RECOVERY_REQUESTS_FILE);
  const permissionsFresh = await readShareJsonFresh(config, "permissions.json");
  if (!registryMeta.fromShare
    || moduleAccessFresh.status === "unreadable"
    || moduleGrantsFresh.status === "unreadable"
    || recoveryFresh.status === "unreadable"
    || permissionsFresh.status === "unreadable") {
    const result = {
      status: "queued", ok: false, fileId: file.fileId, source, pc, at: new Date().toISOString(),
      message: "A signed user update is waiting: the office account data could not be read just now, so it will be applied when the network returns.",
    };
    return recordUserUpdateResult(result);
  }
  const freshState = {
    registry,
    moduleAccess: normalizeModuleAccess(moduleAccessFresh.data),
    moduleGrants: normalizeModuleGrants(moduleGrantsFresh.data),
    recoveryRequests: Array.isArray(recoveryFresh.data) ? recoveryFresh.data : [],
    permissions: normalizePermissions(permissionsFresh.data),
  };

  let applied;
  try {
    applied = userUpdate.applyOps(freshState, file.ops, {
      mainAdminIds: MAIN_ADMIN_USERS,
      moduleAccessModuleIds: MODULE_ACCESS_MODULES.map((m) => m.id),
      grantModuleIds: GRANT_MODULES.map((m) => m.id),
      baseFingerprint: String(file.base?.registryFingerprint || ""),
    });
  } catch (error) {
    return reject(`This update file was not applied: ${error.message}`, file.fileId);
  }

  // Pre-flight every guard before saving anything, so a guard refusal
  // changes nothing on the share (plan §7.3 step 6, §7.5).
  try {
    if (applied.changed.registry) await guardRegistrySave(config, applied.state.registry, applied.removedIds);
    if (applied.changed.moduleAccess) {
      await guardSharedRulesSave(
        config, "module-access.json",
        (fresh) => [...Object.keys(normalizeModuleAccess(fresh).userDenies), ...Object.keys(normalizeModuleAccess(fresh).departmentDenies)],
        [...Object.keys(applied.state.moduleAccess.userDenies), ...Object.keys(applied.state.moduleAccess.departmentDenies)],
        applied.removedScopeKeys,
      );
    }
    if (applied.changed.moduleGrants) {
      await guardSharedRulesSave(
        config, "module-grants.json",
        (fresh) => Object.values(normalizeModuleGrants(fresh).grants).flat(),
        Object.values(applied.state.moduleGrants.grants).flat(),
        applied.removedGrantIds,
      );
    }
  } catch (error) {
    const result = {
      status: "queued", ok: false, fileId: file.fileId, source, pc, at: new Date().toISOString(),
      message: `${error.message} The signed update file stays queued and will be retried.`,
    };
    await auditUserUpdate(config, "user-update-queued", `${result.message} File ${file.fileId}. Source: ${source}, PC: ${pc}.`);
    return recordUserUpdateResult(result);
  }

  try {
    if (applied.changed.registry) {
      await saveAccessRegistry(config, applied.state.registry, { removedIds: applied.removedIds });
    }
    if (applied.changed.moduleAccess) {
      await saveModuleAccess(config, applied.state.moduleAccess, { removedScopeKeys: applied.removedScopeKeys });
    }
    if (applied.changed.moduleGrants) {
      // normalizeModuleGrants drops empty lists on load; restore the
      // full grant-module shape before saving, like the desktop does.
      const store = normalizeModuleGrants(applied.state.moduleGrants);
      store.grants = { ...emptyModuleGrants().grants, ...applied.state.moduleGrants.grants };
      store.updatedBy = "web-admin-panel";
      await saveModuleGrants(config, store, { removedIds: applied.removedGrantIds });
    }
    if (applied.changed.recovery) {
      await saveRecoveryRequests(config, applied.state.recoveryRequests);
    }
    if (applied.changed.permissions) {
      const store = normalizePermissions(applied.state.permissions);
      store.updatedBy = "web-admin-panel";
      const freshKeys = [
        ...Object.keys(freshState.permissions.users || {}).map((k) => "user:" + k),
        ...Object.keys(freshState.permissions.departments || {}).map((k) => "dept:" + k),
      ];
      const nextKeys = new Set([
        ...Object.keys(store.users || {}).map((k) => "user:" + k),
        ...Object.keys(store.departments || {}).map((k) => "dept:" + k),
      ]);
      await savePermissions(config, store, {
        removedScopeKeys: freshKeys.filter((k) => !nextKeys.has(k)),
      });
    }
  } catch (error) {
    const result = {
      status: "queued", ok: false, fileId: file.fileId, source, pc, at: new Date().toISOString(),
      message: `${error.message} The signed update file stays queued and will be retried.`,
    };
    await auditUserUpdate(config, "user-update-queued", `${result.message} File ${file.fileId}. Source: ${source}, PC: ${pc}.`);
    return recordUserUpdateResult(result);
  }

  const s = applied.summary;
  const parts = [];
  if (s.added) parts.push(`added ${s.added}`);
  if (s.updated) parts.push(`updated ${s.updated}`);
  if (s.removed) parts.push(`removed ${s.removed}`);
  if (s.renewed) parts.push(`renewed ${s.renewed}`);
  if (s.roleChanged) parts.push(`role changed ${s.roleChanged}`);
  if (s.passwordResets) parts.push(`password reset ${s.passwordResets}`);
  if (s.passwordsSet) parts.push(`password updated ${s.passwordsSet}`);
  if (s.moduleAccessUpdated) parts.push("module access updated");
  if (s.moduleGrantsUpdated) parts.push("module grants updated");
  if (s.permissionsUpdated) parts.push("permissions updated");
  if (s.recoveryApproved) parts.push(`recovery approved ${s.recoveryApproved}`);
  if (s.recoveryRejected) parts.push(`recovery rejected ${s.recoveryRejected}`);
  let message = `User update applied: ${parts.length ? parts.join(", ") : "no changes"}. File ${file.fileId}.`;
  if (s.baseMismatch && s.keptOfficeAccountIds.length) {
    message += ` ${s.keptOfficeAccountIds.length} office account(s) created after the export were kept.`;
  }
  for (const skip of applied.skipped) message += ` Skipped: ${skip.reason}`;

  const appliedByUser = currentActiveSession?.username || "guest";
  await appendUserUpdateLog(config, {
    fileId: file.fileId,
    appliedAt: new Date().toISOString(),
    appliedByPc: pc,
    appliedByUser,
    summary: { ...s, skipped: applied.skipped },
    registryFingerprintAfter: userUpdate.registryFingerprint(applied.state.registry),
  }).catch(() => {});
  await auditUserUpdate(config, "user-update-applied", `${message} Source: ${source}, PC: ${pc}, signed-in user: ${appliedByUser}.`);
  const result = {
    status: "applied", ok: true, fileId: file.fileId, source, pc,
    at: new Date().toISOString(), message, summary: s, skipped: applied.skipped,
  };
  return recordUserUpdateResult(result);
}

// ---------------------------------------------------------------------------
// Master sync bridge (1.0.59): sealed master update apply (panel ->
// office) + office master state export (office -> panel). Same seal,
// same watcher folders, same applied log as user updates; distinct
// format string. Apply merges into the LAN-share master using the
// SAME merge functions as a desktop upload (merge-only, blank never
// erases, supervisor-J wholesale, Machine column-V authoritative, SAP
// drop-by-name); Knitting Team salary on the share is preserved because
// the sealed payload carries no salary and the merge never erases it.
// Queued when the office network is unreachable — never applied to
// the local cache alone.
// ---------------------------------------------------------------------------
const MASTER_BRIDGE_LABELS = {
  manpower: "Knitting Team",
  machineProfile: "Machine Profile",
  sapAssistant: "SAP Assistant",
  diaWiseSummary: "Dia Wise Summary (Z Summary)",
};

async function applyMasterUpdateFile(buffer, source) {
  const config = await getConfig();
  const pc = os.hostname();
  const reject = async (message, fileId = "") => {
    const result = { status: "rejected", ok: false, fileId, source, pc, at: new Date().toISOString(), message };
    await auditUserUpdate(config, "master-update-rejected", `${message}${fileId ? ` File ${fileId}.` : ""} Source: ${source}, PC: ${pc}.`);
    return recordUserUpdateResult(result);
  };

  if (!Buffer.isBuffer(buffer) || buffer.length > userUpdate.MASTER_UPDATE_FILE_MAX_BYTES) {
    return reject("This master update file is too large and was not applied.");
  }
  let file;
  try {
    file = JSON.parse(buffer.toString("utf8"));
  } catch {
    return reject("This file could not be read as a ZBOM master update and was not applied.");
  }
  const shape = userUpdate.validateMasterUpdateFileShape(file);
  if (!shape.ok) return reject(shape.message, String(file?.fileId || ""));
  if (shape.legacyCompany) {
    await auditUserUpdate(config, "master-update-legacy-company",
      `Legacy master update file ${file.fileId} has no company identity and was accepted for Square Fashions during the transition. Source: ${source}, PC: ${pc}.`);
  }
  const label = MASTER_BRIDGE_LABELS[file.master] || file.master;

  const { pem, source: keySource } = await resolveUpdatePublicKey(config);
  userUpdateState.publicKeySource = keySource;
  if (!pem) {
    return reject("No trusted update key is installed on this computer, so the file was not applied.", file.fileId);
  }
  if (!userUpdate.verifyUpdateFile(file, pem)) {
    return reject("This file could not be verified — it was not applied. Only files exported from the admin panel are accepted.", file.fileId);
  }

  if (!(await isShareReachable(config))) {
    const result = {
      status: "queued", ok: false, fileId: file.fileId, source, pc, at: new Date().toISOString(),
      message: `A signed ${label} master update is waiting: the office network could not be reached, so it will be applied when the network returns.`,
    };
    return recordUserUpdateResult(result);
  }
  await ensureShareUpdatePublicKey(config);

  const log = await loadUserUpdateLog(config);
  if (log.some((e) => e && e.fileId === file.fileId)) {
    const result = {
      status: "skipped", ok: true, fileId: file.fileId, source, pc, at: new Date().toISOString(),
      message: `${label} master update ${file.fileId} was already applied and was skipped.`,
    };
    await auditUserUpdate(config, "master-update-skipped", `${result.message} Source: ${source}, PC: ${pc}.`);
    return recordUserUpdateResult(result);
  }

  // Pull the latest share masters first so the merge base is the
  // office's current data, not this PC's possibly stale local copy.
  await syncSharedMasterFiles(config, true).catch(() => {});

  // Defence in depth: salary never enters from a file, even a sealed
  // one (the panel strips it; a hand-crafted payload is stripped here).
  const payload = file.master === "manpower"
    ? userUpdate.stripSalaryKeys(file.payload)
    : file.payload;
  const sourceName = String(file.source?.sourceFilename || `Panel ${label} export`);

  let totals = null;
  let published = { ok: true };
  try {
    if (file.master === "manpower") {
      const existing = await loadManpowerData();
      const merged = mergeManpowerData(existing, payload);
      totals = merged.result.totals;
      published = (await saveManpowerData(merged.data, sourceName, { skipOnline: true })).published;
    } else if (file.master === "machineProfile") {
      const existing = await loadMachineProfileData();
      const merged = mergeMachineProfileData(existing, payload);
      totals = merged.result.totals;
      published = (await saveMachineProfileData(merged.data, sourceName, { skipOnline: true })).published;
    } else if (file.master === "sapAssistant") {
      const existing = await loadSapAssistantData();
      const merged = mergeSapAssistantData(existing, payload);
      totals = merged.result.totals;
      published = (await saveSapAssistantData(merged.data, sourceName, { skipOnline: true })).published;
    } else if (file.master === "diaWiseSummary") {
      // Dia Wise has no merge: a Z Summary upload replaces the rows
      // (snapshot.zSummary), exactly like the desktop upload handler.
      const snapshot = await loadCache();
      snapshot.zSummary = payload.rows;
      snapshot.zSummaryMeta = {
        filename: sourceName,
        uploadedAt: new Date().toISOString(),
        rowCount: payload.rows.length,
        hasBoking: payload.rows.some((r) => r && (r.Boking === "MRP" || r.Boking === "TBC")),
      };
      snapshot.sources = snapshot.sources || {};
      snapshot.sources.zSummary = {
        filename: sourceName,
        size: buffer.length,
        modifiedAt: new Date().toISOString(),
      };
      snapshot.version = String(Date.now());
      snapshot.updatedAt = new Date().toISOString();
      await writeJsonAtomic(userFile("snapshot.json"), snapshot);
      cachedSnapshot = null;
      const localJson = userFile(path.join("master-files", "Z Summary.json"));
      await writeJsonAtomic(localJson, { rows: snapshot.zSummary, meta: snapshot.zSummaryMeta });
      published = await publishSharedMasterFile("diaWiseSummary", localJson, { skipOnline: true });
      totals = { added: payload.rows.length, updated: 0, unchanged: 0, skipped: 0 };
    }
  } catch (error) {
    return reject(`This ${label} master update was not applied: ${error.message}`, file.fileId);
  }

  if (published && !published.ok) {
    const result = {
      status: "queued", ok: false, fileId: file.fileId, source, pc, at: new Date().toISOString(),
      message: `${label} master merged on this computer but could not be published to the office share (${published.message || "share unavailable"}). The signed file stays queued and will be retried.`,
    };
    await auditUserUpdate(config, "master-update-queued", `${result.message} File ${file.fileId}. Source: ${source}, PC: ${pc}.`);
    return recordUserUpdateResult(result);
  }

  const message = file.master === "diaWiseSummary"
    ? `${label} master update applied: ${totals.added.toLocaleString()} rows. File ${file.fileId}.`
    : `${label} master update applied: ${totals.added} new, ${totals.updated} updated, ${totals.unchanged} unchanged, ${totals.skipped} skipped. File ${file.fileId}.`;
  const appliedByUser = currentActiveSession?.username || "guest";
  await appendUserUpdateLog(config, {
    fileId: file.fileId,
    master: file.master,
    appliedAt: new Date().toISOString(),
    appliedByPc: pc,
    appliedByUser,
    summary: { master: file.master, totals },
  }).catch(() => {});
  await auditUserUpdate(config, "master-update-applied", `${message} Source: ${source}, PC: ${pc}, signed-in user: ${appliedByUser}.`);
  const result = {
    status: "applied", ok: true, fileId: file.fileId, master: file.master, source, pc,
    at: new Date().toISOString(), message, summary: { master: file.master, totals },
  };
  return recordUserUpdateResult(result);
}

// Office -> panel: write the current office master data to Downloads
// for the Main Admin to import into the web panel. Knitting Team salary is
// stripped before the file is written (buildMasterStateExport).
async function exportMasterStateFile(access, master) {
  if (!userUpdate.MASTER_KEYS.includes(master)) {
    return { ok: false, message: "Unknown master." };
  }
  const config = await getConfig();
  if (!(await isShareReachable(config))) {
    return { ok: false, message: "The office network could not be reached. Connect to the office network and try again." };
  }
  await syncSharedMasterFiles(config, true).catch(() => {});
  const label = MASTER_BRIDGE_LABELS[master];
  let payload;
  let sourceFilename = "";
  if (master === "manpower") {
    payload = await loadManpowerData();
    sourceFilename = MANPOWER_MASTER_FILE;
  } else if (master === "machineProfile") {
    payload = await loadMachineProfileData();
    sourceFilename = MACHINE_PROFILE_MASTER_FILE;
  } else if (master === "sapAssistant") {
    payload = await loadSapAssistantData();
    sourceFilename = SAP_ASSISTANT_MASTER_FILE;
  } else {
    const snapshot = await loadCache();
    payload = { rows: Array.isArray(snapshot.zSummary) ? snapshot.zSummary : [] };
    sourceFilename = snapshot.zSummaryMeta?.filename || "Z Summary";
  }
  const state = userUpdate.buildMasterStateExport({
    master, payload, sourceFilename, exportedBy: access?.username || "",
  });
  if (!state.rowCount) {
    return { ok: false, message: `No ${label} data on this computer yet — nothing to export.` };
  }
  const downloads = app.getPath("downloads");
  await fsp.mkdir(downloads, { recursive: true });
  const filename = userUpdate.masterStateFilename(master);
  const target = path.join(downloads, filename);
  await fsp.writeFile(target, JSON.stringify(state, null, 2), "utf8");
  await auditUserUpdate(config, "master-state-exported",
    `Office ${label} master exported to ${filename} (${state.rowCount} rows) by ${access?.username || "unknown"} on PC ${os.hostname()}.`);
  return {
    ok: true,
    filename,
    path: target,
    rowCount: state.rowCount,
    message: `${label} master exported: ${filename} (${state.rowCount.toLocaleString()} rows) in your Downloads folder. Send this file to the Main Admin to import into the web panel.`,
  };
}

// One entry point for every sealed file (watcher + manual import):
// dispatch on the format string; unknown formats go to the user-update
// pipeline, which rejects them with a clear message.
async function applySealedUpdateFile(buffer, source) {
  let format = "";
  try {
    format = String(JSON.parse(buffer.toString("utf8"))?.format || "");
  } catch { /* the pipelines below report the parse failure */ }
  if (format === userUpdate.MASTER_UPDATE_FORMAT) return applyMasterUpdateFile(buffer, source);
  return applyUserUpdateFile(buffer, source);
}

// Watched folders (plan §7.1). Downloads + share ZBOM-Updates always;
// WhatsApp Desktop transfers resolved by globbing the Store package
// folder (and the direct-download locations) at startup.
async function resolveUserUpdateFolders(config) {
  const folders = [];
  const add = (label, folder, recursive) => {
    if (folder && !folders.some((f) => f.path === folder)) {
      folders.push({ label, path: folder, recursive: Boolean(recursive), found: fs.existsSync(folder) });
    }
  };
  try { add("Downloads", app.getPath("downloads"), false); } catch {}
  if (sharePathUsable(config?.sharePath)) {
    add("Office ZBOM-Updates", path.join(config.sharePath, "ZBOM-Updates"), false);
  }
  const localAppData = process.env.LOCALAPPDATA || "";
  const appData = process.env.APPDATA || "";
  if (localAppData) {
    const packagesDir = path.join(localAppData, "Packages");
    try {
      for (const entry of await fsp.readdir(packagesDir)) {
        if (!/whatsappdesktop/i.test(entry)) continue;
        add("WhatsApp Desktop transfers",
          path.join(packagesDir, entry, "LocalState", "shared", "transfers"), true);
        const sessionsDir = path.join(packagesDir, entry, "LocalState", "sessions");
        try {
          for (const session of await fsp.readdir(sessionsDir)) {
            add("WhatsApp Desktop transfers",
              path.join(sessionsDir, session, "transfers"), true);
          }
        } catch {}
      }
    } catch {}
    add("WhatsApp Desktop", path.join(localAppData, "WhatsApp"), true);
  }
  if (appData) add("WhatsApp Desktop", path.join(appData, "WhatsApp"), true);
  // Test hook: extra watched folder (fake Downloads in CDP tests).
  if (process.env.ZBOM_USER_UPDATE_WATCH_DIR) {
    add("Test watch folder", process.env.ZBOM_USER_UPDATE_WATCH_DIR, true);
  }
  return folders;
}

async function listUserUpdateFiles(folder, recursive, depth = 0) {
  const out = [];
  let entries;
  try {
    entries = await fsp.readdir(folder, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const entry of entries) {
    const full = path.join(folder, entry.name);
    if (entry.isFile() && userUpdate.UPDATE_FILENAME_RE.test(entry.name)) out.push(full);
    else if (recursive && entry.isDirectory() && depth < 4) {
      out.push(...await listUserUpdateFiles(full, recursive, depth + 1));
    }
  }
  return out;
}

// Stability check (plan §7.2): only process a file whose size is
// unchanged across two checks ~2 s apart, so a download in progress
// is never read half-written.
async function waitForStableFile(file) {
  let previous = -1;
  for (let i = 0; i < 6; i += 1) {
    let size;
    try {
      size = (await fsp.stat(file)).size;
    } catch {
      return false;
    }
    if (size === previous) return true;
    previous = size;
    await new Promise((resolve) => setTimeout(resolve, 2000));
  }
  return false;
}

async function archiveAppliedUpdateFile(file, fileId) {
  try {
    const dir = path.join(app.getPath("userData"), "zbom-update-applied");
    await fsp.mkdir(dir, { recursive: true });
    const safeId = String(fileId || path.basename(file)).replace(/[^A-Za-z0-9._-]+/g, "_");
    await fsp.rename(file, path.join(dir, `${safeId}.json`));
  } catch {
    // Cross-device rename (share -> local) can fail; copy + remove.
    try {
      const dir = path.join(app.getPath("userData"), "zbom-update-applied");
      await fsp.mkdir(dir, { recursive: true });
      const safeId = String(fileId || path.basename(file)).replace(/[^A-Za-z0-9._-]+/g, "_");
      await fsp.copyFile(file, path.join(dir, `${safeId}.json`));
      await fsp.unlink(file);
    } catch {}
  }
}

// Serial queue (plan §7.2): one file at a time, each apply runs to
// completion before the next starts.
function queueUserUpdateFile(file, label) {
  const run = async () => {
    if (!userUpdateState.enabled) return;
    if (!(await waitForStableFile(file))) return;
    let buffer;
    try {
      buffer = await fsp.readFile(file);
    } catch {
      return;
    }
    const result = await applySealedUpdateFile(buffer, `watcher:${label}`);
    if (result.status === "applied" || result.status === "skipped") {
      await archiveAppliedUpdateFile(file, result.fileId);
    } else if (result.status === "queued") {
      scheduleUserUpdateRetry();
    }
    // Rejected files stay where they are with the notice shown.
  };
  userUpdateState.queue = userUpdateState.queue.then(run, run);
  return userUpdateState.queue;
}

async function scanUserUpdateFolders() {
  if (!userUpdateState.enabled) return;
  const config = await getConfig();
  userUpdateState.folders = await resolveUserUpdateFolders(config);
  for (const folder of userUpdateState.folders) {
    if (!folder.found) continue;
    for (const file of await listUserUpdateFiles(folder.path, folder.recursive)) {
      queueUserUpdateFile(file, folder.label);
    }
  }
}

function scheduleUserUpdateRetry() {
  if (userUpdateState.retryTimer) return;
  userUpdateState.retryTimer = setTimeout(() => {
    userUpdateState.retryTimer = null;
    scanUserUpdateFolders().catch(() => {});
  }, 60 * 1000);
}

async function startUserUpdateWatcher() {
  try {
    const config = await getConfig();
    userUpdateState.enabled = config.userUpdateWatcherEnabled !== false;
    const { source } = await resolveUpdatePublicKey(config);
    userUpdateState.publicKeySource = source;
    userUpdateState.lastResult = await readJson(userUpdateLastResultFile(), null);
    await ensureShareUpdatePublicKey(config);
    userUpdateState.folders = await resolveUserUpdateFolders(config);
    for (const watcher of userUpdateState.watchers) { try { watcher.close(); } catch {} }
    userUpdateState.watchers = [];
    if (userUpdateState.enabled && source !== "none") {
      for (const folder of userUpdateState.folders) {
        if (!folder.found) continue;
        try {
          let debounce = null;
          const watcher = fs.watch(folder.path, { recursive: folder.recursive }, (_event, filename) => {
            if (filename && !userUpdate.UPDATE_FILENAME_RE.test(String(filename))) return;
            clearTimeout(debounce);
            debounce = setTimeout(() => scanUserUpdateFolders().catch(() => {}), 2000);
          });
          watcher.on("error", () => {});
          userUpdateState.watchers.push(watcher);
        } catch {}
      }
      // Launch-scan safety net (plan §7.2).
      scanUserUpdateFolders().catch(() => {});
    }
  } catch (error) {
    console.warn("User update watcher could not start:", error.message);
  }
}

async function userUpdateWatcherStatus() {
  const config = await getConfig();
  const { source } = await resolveUpdatePublicKey(config);
  userUpdateState.publicKeySource = source;
  if (!userUpdateState.folders.length) {
    userUpdateState.folders = await resolveUserUpdateFolders(config);
  }
  return {
    ok: true,
    enabled: userUpdateState.enabled,
    publicKeySource: source,
    folders: userUpdateState.folders.map((f) => ({ label: f.label, found: f.found })),
    lastResult: userUpdateState.lastResult,
  };
}

// Reverse export (plan §8): write the current office user state to
// Downloads for the Main Admin to carry home. Public records only.
async function exportUserStateFile(access) {
  const config = await getConfig();
  if (!(await isShareReachable(config))) {
    return { ok: false, message: "The office network could not be reached. Connect to the office network and try again." };
  }
  const registryMeta = {};
  const registry = await loadAccessRegistry(config, true, registryMeta);
  if (!registryMeta.fromShare) {
    return { ok: false, message: "The office account data could not be read just now. Please try again." };
  }
  const state = userUpdate.buildReverseState({
    registry,
    moduleAccess: normalizeModuleAccess((await readShareJsonFresh(config, "module-access.json")).data),
    moduleGrants: normalizeModuleGrants((await readShareJsonFresh(config, "module-grants.json")).data),
    permissions: normalizePermissions((await readShareJsonFresh(config, "permissions.json")).data),
    recoveryRequests: await loadRecoveryRequests(config),
    appliedLog: await loadUserUpdateLog(config),
    exportedBy: access?.username || "",
  });
  const downloads = app.getPath("downloads");
  await fsp.mkdir(downloads, { recursive: true });
  const filename = userUpdate.stateFilename();
  const target = path.join(downloads, filename);
  await fsp.writeFile(target, JSON.stringify(state, null, 2), "utf8");
  await auditUserUpdate(config, "user-state-exported",
    `Office user state exported to ${filename} (${state.accounts.length} accounts) by ${access?.username || "unknown"} on PC ${os.hostname()}.`);
  return {
    ok: true,
    filename,
    path: target,
    accountCount: state.accounts.length,
    message: `User state exported: ${filename} (${state.accounts.length} accounts) in your Downloads folder. Send this file to the Main Admin to import into the web panel.`,
  };
}

// User Usage Ranking (Admin panel): the panel was never fed any data —
// no handler returned usageAnalytics, so it always showed "0 USERS".
// It is now built from the recorded activity log + the account records
// (1.0.5), so the Admin can see that usage data survived an update.
// Users whose accounts no longer exist still appear, from their log
// entries, marked as "Account not found".
async function buildUsageAnalytics(config) {
  const [registry, activity] = await Promise.all([
    loadAccessRegistry(config),
    loadUserActivity(config),
  ]);
  const byId = new Map();
  const ensure = (id, fullName, role) => {
    const key = String(id || "").trim().toLowerCase();
    if (!key) return null;
    if (!byId.has(key)) {
      byId.set(key, { key, fullName: fullName || "", role: role || "", totalSeconds: 0, uses: 0, modules: new Map(), lastUsedAt: "", lastFile: "" });
    }
    return byId.get(key);
  };
  const main = ensure("31001625", "Zakaria Alam Mithu", "main_admin");
  if (main) main.totalSeconds = Number(registry.mainAdminActivity?.totalUsageSeconds) || 0;
  for (const account of registry.subAdmins || []) {
    const rec = ensure(account.employeeId || account.windowsUsername, account.fullName, normalizeRole(account.role));
    if (rec) rec.totalSeconds = Number(account.totalUsageSeconds) || 0;
  }
  for (const e of activity || []) {
    const key = String(e.by || "").trim().toLowerCase();
    if (!key) continue;
    let rec = byId.get(key);
    if (!rec) rec = ensure(key, e.byName || "", "Account not found");
    if (!rec) continue;
    rec.uses += 1;
    if (e.at && (!rec.lastUsedAt || e.at > rec.lastUsedAt)) {
      rec.lastUsedAt = e.at;
      if (e.file) rec.lastFile = e.file;
    }
    if (e.action === "module_open" && (e.moduleLabel || e.module)) {
      const label = e.moduleLabel || e.module;
      const mod = rec.modules.get(label) || { seconds: 0, uses: 0, lastFile: "" };
      mod.uses += 1;
      if (e.file) mod.lastFile = e.file;
      rec.modules.set(label, mod);
    }
  }
  const records = [...byId.values()].filter((r) => r.uses > 0 || r.totalSeconds > 0);
  const totalSeconds = records.reduce((sum, r) => sum + r.totalSeconds, 0);
  records.sort((a, b) => (b.totalSeconds - a.totalSeconds) || (b.uses - a.uses));
  return records.map((r, i) => ({
    rank: i + 1,
    fullName: r.fullName,
    username: r.key,
    role: r.role,
    totalSeconds: r.totalSeconds,
    percentage: totalSeconds ? (r.totalSeconds / totalSeconds) * 100 : 0,
    totalUses: r.uses,
    modules: Object.fromEntries([...r.modules.entries()]
      .sort((a, b) => b[1].uses - a[1].uses)
      .map(([label, m]) => [label, { seconds: m.seconds, lastFile: m.lastFile }])),
    lastUsedAt: r.lastUsedAt,
  }));
}
function userActivityEntry({ by, byName, action, module = "", moduleLabel = "", file = "", detail = "", status = "success" }) {
  return {
    at: new Date().toISOString(),
    by: String(by || "").trim().toLowerCase(),
    byName: byName || "",
    action, module, moduleLabel, file, detail, status,
  };
}
async function logUserActivityByUser(username, fullName, entry) {
  try {
    const config = await getConfig();
    await appendUserActivity(config, userActivityEntry({ by: username, byName: fullName, ...entry }));
  } catch {}
}
async function logUserActivity(event, entry) {
  try {
    const access = await accessForEvent(event);
    await logUserActivityByUser(access.employeeId || access.username, access.fullName, entry);
  } catch {}
}
async function recordAccountLogout(username) {
  const config = await getConfig();
  const registry = await loadAccessRegistry(config, true);
  const normalized = String(username || "").trim().toLowerCase();
  const now = new Date().toISOString();
  let activity = null;
  if (MAIN_ADMIN_USERS.has(normalized)) {
    registry.mainAdminActivity ||= {};
    activity = registry.mainAdminActivity;
  } else {
    activity = (registry.subAdmins || []).find(
      (account) => String(account.windowsUsername || "").trim().toLowerCase() === normalized
        || String(account.employeeId || "").trim().toLowerCase() === normalized,
    );
  }
  if (!activity) return;
  activity.lastLogoutAt = now;
  activity.lastSeenAt = now;
  registry.version = Date.now();
  try {
    // Guarded save (1.0.5): a refused save keeps the activity in the
    // local cache only — it never wipes the share's accounts.
    await saveAccessRegistry(config, registry, { backup: false });
  } catch {}
  await writeJsonAtomic(userFile("access-cache.json"), registry);
  cachedAccessRegistry = registry;
  cachedAccessRegistryTime = Date.now();
}

async function getCurrentAccess(usernameOverride = "") {
  const config = await getConfig();
  const rawUsername = String(usernameOverride || normalizedUsername()).trim();
  const username = rawUsername.toLowerCase();
  const registry = await loadAccessRegistry(config);
  const isMainAdmin = MAIN_ADMIN_USERS.has(username) || username === "admin" || username === "main_admin" || username === "31001625" || username === "zakaria" || username === "zakaria-sflfu";
  const subAdmin = isMainAdmin ? null
    : findAccountByIdentifier(registry, username, { activeOnly: true });
  const accountUsername = isMainAdmin ? "31001625"
    : (subAdmin?.employeeId || subAdmin?.windowsUsername || username || "guest");
  const accountRole = normalizeRole(subAdmin?.role || "standard_user", isMainAdmin);
  const activity = isMainAdmin ? registry.mainAdminActivity || {} : subAdmin || {};
  return {
    username: accountUsername,
    role: accountRole,
    fullName: isMainAdmin ? "Zakaria Alam Mithu" : subAdmin?.fullName || username,
    employeeId: isMainAdmin ? "31001625" : subAdmin?.employeeId || "",
    textUsername: subAdmin?.username || "",
    email: subAdmin?.email || "",
    designation: isMainAdmin ? "CTM" : subAdmin?.designation || "",
    lastLoginAt: activity.lastLoginAt || "",
    lastSeenAt: activity.lastSeenAt || "",
    totalUsageSeconds: Number(activity.totalUsageSeconds) || 0,
    loginCount: Number(activity.loginCount) || 0,
    departments: hasPermission({ role: accountRole }, "manage_all_data")
      ? registry.departments
      : subAdmin?.department
        ? [subAdmin.department]
        : [],
    allDepartments: registry.departments,
    passwordSet: isMainAdmin
      ? Boolean(registry.mainAdminPasswordCredential?.hash)
      : Boolean(subAdmin?.passwordCredential?.hash),
    permissions: [...(ROLE_PERMISSIONS[accountRole] || [])],
    filePermissions: Array.isArray(subAdmin?.filePermissions)
      ? subAdmin.filePermissions
      : ["materials", "codeRequirement", "routingUploadFormat", "zkngMaterialUpload", "lsmwBomUpload", "characteristicsUpload", "sapAssistant", "summary", "diaWiseSummary", "manpower", "department"],
    sessionTimeoutMinutes: SESSION_TIMEOUT_MS / 60000,
    deviceLimit: isMainAdmin ? null : deviceLimitForAccount(subAdmin),
    subAdmins: hasPermission({ role: accountRole }, "user_management") ? (registry.subAdmins || []).map(publicSubAdmin) : [],
  };
}

async function verifyAdminPassword(usernameInput, password) {
  const username = String(usernameInput || "").trim().toLowerCase();
  if (!username) return { accountExists: false, active: false, valid: false };
  const config = await getConfig();
  // Force a fresh read of the share's access.json: sign-in (and the
  // current-password check) must be judged against the credential on
  // the share right now, not a cached copy from before access.json
  // was replaced.
  const registryMeta = {};
  const registry = await loadAccessRegistry(config, true, registryMeta);
  const access = await getCurrentAccess(username);
  const registeredAccount = findAccountByIdentifier(registry, access.username)
    || findAccountByIdentifier(registry, username);
  const credential = access.role === "main_admin"
    ? registry.mainAdminPasswordCredential
    : registeredAccount?.passwordCredential;

  // Login requires both a known employee ID / username and its password.
  let isValid = Boolean(access && access.username) && passwordMatches(password, credential);
  let tempPasswordUsed = false;
  let tempError = "";
  let tempCredential = null;
  if (!isValid) {
    // Fall back to a temporary password created by the Main Admin: it
    // works once, within 24 hours, and is then marked used. The main
    // password is never changed by this. The decision (used / expired /
    // mismatch / ok) lives in access.js — this is its only caller.
    const temp = tempPasswordForAccount(registry, registeredAccount, access.role === "main_admin");
    tempCredential = temp;
    const check = checkTempCredential(temp, password);
    if (check.status === "used" || check.status === "expired") {
      tempError = check.error;
    } else if (check.status === "ok") {
      isValid = true;
      tempPasswordUsed = true;
      // Upgrade old-format credentials to the full format as they are
      // used, so the used mark is recorded and they can never be reused.
      const upgraded = normalizeTempCredential(temp);
      upgraded.used = true;
      upgraded.usedAt = new Date().toISOString();
      setTempPasswordForAccount(registry, registeredAccount, access.role === "main_admin", upgraded);
      try {
        await saveAccessRegistry(config, registry);
      } catch {
        // The share is unreachable: still mark it used in the local
        // cache, so this computer cannot reuse it offline.
        try {
          await writeJsonAtomic(userFile("access-cache.json"), registry);
          cachedAccessRegistry = registry;
          cachedAccessRegistryTime = Date.now();
        } catch {}
      }
    }
  }

  // 1.0.51: distinguish "the password is wrong" from "this computer
  // has nothing to check the password against" — a fresh install at
  // home, where the office share cannot be read and the local cache
  // holds no credential (main or temporary) for the entered account.
  // The accept/reject outcome is unchanged; only the explanation the
  // sign-in dialog shows differs. When the share WAS read, an unknown
  // account stays indistinguishable from a wrong password.
  const hasSavedCredential = Boolean(credential?.salt && credential?.hash) || Boolean(tempCredential);
  return {
    access,
    accountExists: true,
    active: true,
    valid: isValid,
    tempPasswordUsed,
    tempError,
    noSavedAccount: !hasSavedCredential && registryMeta.fromShare === false,
    // 1.0.95: no local credential to check against (account created
    // online, or only a password-less placeholder on the LAN) — the
    // sign-in handler may verify online even when the share answers.
    noLocalCredential: !hasSavedCredential,
    shareReachable: registryMeta.fromShare === true,
  };
}

// ---------------------------------------------------------------------------
// Desktop online sign-in (Batch 5). When the office share cannot be
// read and local sign-in fails, try the server (wifi/internet) before
// giving up: POST /api/desktop-login on the ZBOM website. On success
// the account is cached in the local access-cache (never written to
// the share from here), so later offline sign-in works on this
// computer. Office PCs have no internet, but they also reach the
// share, so the online attempt never runs there — the LAN path is
// untouched. The attempt is time-bounded so a dead connection cannot
// hang the sign-in dialog.
// ---------------------------------------------------------------------------
const ONLINE_API_DEFAULT = "https://zbom.b2bgdc.com";
const ONLINE_LOGIN_TIMEOUT_MS = 4000;

function onlineApiBase(config) {
  const fromEnv = String(process.env.ZBOM_ONLINE_API_URL || "").trim();
  const fromConfig = String(config?.onlineApiUrl || "").trim();
  return (fromEnv || fromConfig || ONLINE_API_DEFAULT).replace(/\/+$/, "");
}

async function onlineApiPost(config, route, body, token, timeoutMs = ONLINE_LOGIN_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${onlineApiBase(config)}${route}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(body || {}),
      signal: controller.signal,
    });
    const data = await res.json().catch(() => null);
    return { reachable: true, status: res.status, data };
  } catch {
    return { reachable: false, status: 0, data: null };
  } finally {
    clearTimeout(timer);
  }
}

async function onlineApiGet(config, route, token, timeoutMs = 10000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${onlineApiBase(config)}${route}`, {
      headers: {
        Accept: "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      signal: controller.signal,
    });
    const data = await res.json().catch(() => null);
    return { reachable: true, status: res.status, data };
  } catch {
    return { reachable: false, status: 0, data: null };
  } finally {
    clearTimeout(timer);
  }
}

// Cache an online-verified account locally. The entered password is
// hashed locally (never stored in plain text) so offline sign-in keeps
// working; a temporary password is never cached as the account
// password — the user must set a new one first (change flow below).
async function cacheOnlineAccount(profile, password, mustChangePassword) {
  const config = await getConfig();
  const registry = await loadAccessRegistry(config, true);
  const employeeId = String(profile?.employeeId || "").trim().toLowerCase();
  if (profile?.role === "main_admin" || MAIN_ADMIN_USERS.has(employeeId)) {
    if (!mustChangePassword) registry.mainAdminPasswordCredential = hashPassword(password);
  } else if (employeeId) {
    registry.subAdmins ||= [];
    const index = registry.subAdmins.findIndex(
      (item) => String(item.employeeId || "").trim().toLowerCase() === employeeId
        || String(item.windowsUsername || "").trim().toLowerCase() === employeeId,
    );
    const existing = index >= 0 ? registry.subAdmins[index] : null;
    const account = {
      ...(existing || {}),
      windowsUsername: employeeId,
      username: String(profile.username || existing?.username || ""),
      email: String(profile.email || existing?.email || ""),
      fullName: String(profile.fullName || existing?.fullName || employeeId),
      employeeId,
      mobile: String(profile.mobile || existing?.mobile || ""),
      telephone: String(profile.telephone || existing?.telephone || ""),
      designation: String(profile.designation || existing?.designation || ""),
      department: String(profile.department || existing?.department || ""),
      company: String(profile.company || existing?.company || ""),
      role: normalizeRole(profile.role || existing?.role || "standard_user"),
      active: profile.active !== false,
      validUntil: String(profile.validUntil || existing?.validUntil || ""),
      requestStatus: String(profile.requestStatus || existing?.requestStatus || "none"),
      subAdminRequested: profile.subAdminRequested === true,
      requestedDepartment: String(profile.requestedDepartment || existing?.requestedDepartment || ""),
      createdAt: String(profile.createdAt || existing?.createdAt || new Date().toISOString()),
      updatedAt: new Date().toISOString(),
      updatedBy: "online-sign-in",
      filePermissions: Array.isArray(existing?.filePermissions) ? existing.filePermissions : undefined,
    };
    if (!mustChangePassword) {
      account.passwordCredential = hashPassword(password);
      delete account.tempPasswordCredential;
    }
    if (index >= 0) registry.subAdmins[index] = account;
    else registry.subAdmins.push(account);
  }
  registry.version = Date.now();
  await writeJsonAtomic(userFile("access-cache.json"), registry);
  cachedAccessRegistry = registry;
  cachedAccessRegistryTime = Date.now();
  return registry;
}

// Returns { attempted, reachable, ok, access, tempPasswordUsed,
// onlineToken, message } — message is the server's failure text when
// the server answered and refused (generic, or temp used/expired).
async function tryOnlineSignIn(username, password, opts = {}) {
  const config = await getConfig();
  const device = await localDeviceIdentity().catch(() => ({}));
  const result = await onlineApiPost(config, "/api/desktop-login", {
    employeeId: username,
    rememberMe: opts.rememberMe === true,
    deviceId: device.deviceId || "",
    deviceName: device.deviceName || "",
    deviceType: device.deviceType || "Desktop app",
    password: String(password || ""),
  });
  if (!result.reachable) return { attempted: true, reachable: false, ok: false };
  const data = result.data || {};
  if (!data.ok || !data.profile || !data.token) {
    return {
      attempted: true,
      reachable: true,
      ok: false,
      status: result.status,
      code: String(data.code || ""),
      message: String(data.message || ""),
    };
  }
  const mustChangePassword = data.mustChangePassword === true;
  await cacheOnlineAccount(data.profile, password, mustChangePassword);
  const access = await getCurrentAccess(data.profile.employeeId || username);
  return {
    attempted: true,
    reachable: true,
    ok: true,
    access,
    tempPasswordUsed: mustChangePassword,
    onlineToken: data.token,
  };
}


// LAN -> online credential sync (1.0.96): an account created on
// this office PC must sign in on any other PC. When internet is
// available, send the LAN salt+hash (never a stored plaintext; the
// password travels once over TLS so the server can prove it matches
// the hash) so the online profile can verify this account. The
// server never overwrites a different existing online credential.
async function syncCredentialOnline(username, password, accountOverride) {
  try {
    const config = await getConfig();
    let account = accountOverride || null;
    if (!account) {
      const registry = await loadAccessRegistry(config, true);
      account = findAccountByIdentifier(registry, username);
    }
    if (!account || !account.passwordCredential?.salt || !account.passwordCredential?.hash) {
      return { ok: false, reachable: false };
    }
    const result = await onlineApiPost(config, "/api/desktop-sync-credential", {
      employeeId: account.employeeId || username,
      password,
      passwordCredential: account.passwordCredential,
      profile: {
        fullName: account.fullName || "",
        username: account.username || "",
        mobile: account.mobile || "",
        telephone: account.telephone || "",
        designation: account.designation || "",
        department: account.department || "",
        company: account.company || "",
        validUntil: account.validUntil || "",
      },
    }, "", 10000);
    return {
      ok: result.reachable && result.data?.ok === true,
      reachable: result.reachable,
      code: String(result.data?.code || ""),
      message: String(result.data?.message || ""),
    };
  } catch {
    return { ok: false, reachable: false };
  }
}

// Update only the LOCAL cached credential after an online password
// change, so offline sign-in on this computer uses the new password.
// The share is never written from here.
async function updateLocalCachedPassword(username, newPassword) {
  const config = await getConfig();
  const registry = await loadAccessRegistry(config, true);
  const key = String(username || "").trim().toLowerCase();
  if (MAIN_ADMIN_USERS.has(key)) {
    registry.mainAdminPasswordCredential = hashPassword(newPassword);
  } else {
    const account = (registry.subAdmins || []).find(
      (item) => String(item.employeeId || "").trim().toLowerCase() === key
        || String(item.windowsUsername || "").trim().toLowerCase() === key,
    );
    if (!account) return false;
    account.passwordCredential = hashPassword(newPassword);
    delete account.tempPasswordCredential;
    account.updatedAt = new Date().toISOString();
  }
  registry.version = Date.now();
  await writeJsonAtomic(userFile("access-cache.json"), registry);
  cachedAccessRegistry = registry;
  cachedAccessRegistryTime = Date.now();
  return true;
}

// 1.0.97: persist online-sync status on the account record so the
// Administration list can show Synced / Not synced yet instead of
// failing silently (accounts created before 1.0.95, or by an Admin
// on the desktop, never synced and nobody could see why other
// computers rejected them). Never stores a password.
async function recordOnlineSyncStatus(employeeId, synced) {
  try {
    const config = await getConfig();
    const registry = await loadAccessRegistry(config, true);
    const account = findAccountByIdentifier(registry, employeeId);
    if (!account) return;
    account.onlineSync = {
      status: synced?.ok ? "synced" : "not-synced",
      at: new Date().toISOString(),
      message: synced?.ok
        ? "Synced — can sign in on any computer"
        : String(synced?.message || "Not synced yet — sign in once with internet on this computer, or ask the Admin to reset the password from the Admin Panel."),
    };
    registry.version = Date.now();
    await saveAccessRegistry(config, registry);
  } catch {}
}

function adminAuthorized(event, access) {
  const session = sessionForEvent(event);
  return Boolean(session) && session.username === access.username;
}

async function accessForEvent(event) {
  const session = sessionForEvent(event);
  if (session) {
    const access = await getCurrentAccess(session.username);
    // Temporary-password sign-in (1.0.66): the session may only change
    // the password until it does — every private IPC is blocked at
    // the central gate and in the module/grant checks.
    access.mustChangePassword = session.mustChangePassword === true;
    return access;
  }
  const guest = await getCurrentAccess("__zbom_guest__");
  return {
    ...guest,
    username: "",
    role: "guest",
    fullName: "Guest User",
    employeeId: "",
    designation: "",
    departments: [],
    allDepartments: [],
    permissions: ["view"],
    // Guest = public calculators only (1.0.66).
    filePermissions: [...PUBLIC_GUEST_MODULE_IDS],
    passwordSet: false,
    subAdmins: [],
    mustChangePassword: false,
  };
}

// Snapshot sanitizer (1.0.66): the full offline snapshot must never
// leave the main process for a caller who may not see it. Guest and
// temporary-password sessions get an empty snapshot; signed-in users
// lose every module that is grant-locked or deny-disabled for them
// (this also closes the old erp:update full-snapshot gap).
function emptySnapshot() {
  return {
    version: "0", updatedAt: null, materials: [], summary: [],
    diaWiseSummary: [], diaWiseTotals: {}, zSummary: [],
    zSummaryMeta: null, finishType: [], sources: {},
  };
}
function sanitizeSnapshotForAccess(snapshot, access, moduleAccess) {
  if (!snapshot || access.role === "guest" || access.mustChangePassword) {
    return emptySnapshot();
  }
  const clean = { ...snapshot, sources: { ...(snapshot.sources || {}) } };
  if (moduleAccess.materials === false) { clean.materials = []; delete clean.sources.materials; }
  if (moduleAccess.summary === false) { clean.summary = []; delete clean.sources.summary; }
  if (moduleAccess.finishType === false) { clean.finishType = []; delete clean.sources.finishType; }
  if (moduleAccess.diaWiseSummary === false) {
    clean.diaWiseSummary = [];
    clean.diaWiseTotals = {};
    clean.zSummary = [];
    clean.zSummaryMeta = null;
    delete clean.sources.zSummary;
  }
  return clean;
}
// Config for the renderer: the share path and other private locations
// are Main-Admin territory; a guest/temp session gets no paths at all.
function publicConfigForAccess(config, access) {
  if (access.role === "guest" || access.mustChangePassword) {
    return { autoUpdate: config.autoUpdate !== false };
  }
  if (access.role !== "main_admin") {
    const { sharePath, profileImageFile, profileImageFiles, ...rest } = config;
    return rest;
  }
  return config;
}

async function saveSubAdmin(record, access) {
  access ||= await getCurrentAccess();
  if (!hasPermission(access, "user_management")) {
    return { ok: false, message: "Main Admin login is required to configure user accounts." };
  }
  const employeeId = String(record.employeeId || "").trim().toLowerCase();
  const config = await getConfig();
  const registry = await loadAccessRegistry(config, true);
  if (!record.fullName || !employeeId || !record.department) {
    return { ok: false, message: "Full Name, Employee ID, and Department are required." };
  }
  if (!registry.departments.includes(record.department) && record.department !== "All Departments") {
    return { ok: false, message: "Select a valid department." };
  }
  const subAdmins = registry.subAdmins || [];
  const existingIndex = subAdmins.findIndex(
    (item) => String(item.windowsUsername || "").trim().toLowerCase() === employeeId
      || String(item.employeeId || "").trim().toLowerCase() === employeeId,
  );
  const existing = existingIndex >= 0 ? subAdmins[existingIndex] : null;
  const usernameCheck = validateUsername(
    record.username !== undefined ? record.username : (existing?.username || ""));
  if (!usernameCheck.ok) return { ok: false, message: usernameCheck.message };
  if (releaseStaleUsername(registry, usernameCheck.username, existing)) {
    return { ok: false, message: "That username is already taken by an existing account. Please choose another username." };
  }
  const role = normalizeRole(record.role || existing?.role || "standard_user");
  const account = {
    windowsUsername: employeeId,
    username: usernameCheck.username,
    email: String(record.email || existing?.email || "").trim().toLowerCase(),
    fullName: String(record.fullName).trim(),
    employeeId,
    mobile: String(record.mobile || "").trim(),
    telephone: String(record.telephone || "").trim(),
    designation: String(record.designation || "").trim(),
    department: record.department,
    company: String(record.company || "SFL").trim(),
    role,
    active: existing ? existing.active !== false : true,
    passwordCredential: record.password ? hashPassword(record.password) : existing?.passwordCredential,
    filePermissions: Array.isArray(record.filePermissions)
      ? [...new Set(record.filePermissions.map((value) => String(value).trim()).filter(Boolean))]
      : (Array.isArray(existing?.filePermissions) ? existing.filePermissions : []),
    updatedAt: new Date().toISOString(),
    updatedBy: access.username,
    createdAt: existing ? (existing.createdAt || "") : new Date().toISOString(),
    // A new account is valid for 3 months; editing an existing account
    // never resets its validity — only a renewal does.
    validUntil: existing?.validUntil || addMonthsToDate(new Date(), VALIDITY_DEFAULT_MONTHS).toISOString(),
  };
  if (existingIndex >= 0) subAdmins[existingIndex] = account;
  else subAdmins.push(account);

  const next = { ...registry, version: Date.now(), departments: registry.departments, subAdmins };
  await saveAccessRegistry(config, next);
  // 1.0.97: Admin-created accounts must reach the Admin Panel and
  // sign in on any computer (central control, like SAP head office).
  // Previously saveSubAdmin never synced online at all. With a
  // password we can prove + register the hashed credential now;
  // without one the account is LAN-only until the user signs in
  // once with internet or the Admin sets a password — say so.
  let syncNote = "";
  if (record.password) {
    const synced = await syncCredentialOnline(employeeId, record.password, account).catch(() => null);
    account.onlineSync = {
      status: synced?.ok ? "synced" : "not-synced",
      at: new Date().toISOString(),
      message: synced?.ok
        ? "Synced — can sign in on any computer"
        : String(synced?.message || "Not synced yet — check the internet connection and save again, or the user signs in once with internet."),
    };
    await saveAccessRegistry(config, { ...next, version: Date.now() }).catch(() => {});
    syncNote = synced?.ok
      ? " Synced online — visible in the Admin Panel and can sign in on any computer."
      : " WARNING: not synced online yet (" + account.onlineSync.message + ") It will not appear in the Admin Panel or sign in on other computers until synced.";
  } else if (!existing?.passwordCredential) {
    account.onlineSync = {
      status: "not-synced",
      at: new Date().toISOString(),
      message: "No password set — LAN only until a password is set or the user signs in once with internet.",
    };
    await saveAccessRegistry(config, { ...next, version: Date.now() }).catch(() => {});
    syncNote = " No password was set, so this account is office-network only for now and will not appear in the Admin Panel until a password is set.";
  }
  return {
    ok: true,
    message: `${record.fullName} was saved as ${roleLabel(role)}.` + syncNote,
    subAdmins: subAdmins.map(publicSubAdmin),
  };
}

async function registerUserAccount(record) {
  const employeeId = String(record.employeeId || "").trim().toLowerCase();
  const usernameCheck = validateUsername(record.username);
  if (!usernameCheck.ok) return { ok: false, message: usernameCheck.message };
  const department = String(record.department || "").trim();
  const password = String(record.password || "");
  const config = await getConfig();
  // Basic field validation first, so a form mistake is never
  // reported as a network problem (department membership is checked
  // against the registry / server below).
  if (!record.fullName || !employeeId || !record.mobile || !record.designation
    || !record.company || !department || password.length < 6) {
    return { ok: false, message: "Complete all required fields and use a password of at least 6 characters." };
  }
  // LAN first: the account normally lives on the office share, and
  // the existence verdict is only ever made against the share's
  // registry read just now (judging from a stale local cache
  // produced false blocks, 1.0.94). The probe allows 4 s — a slow
  // first SMB touch used to be misread as "not reachable" at 1.5 s.
  const shareReachable = sharePathUsable(config.sharePath) && await Promise.race([
    fsp.stat(config.sharePath).then(() => true).catch(() => false),
    new Promise((resolve) => setTimeout(() => resolve(false), 4000)),
  ]);
  if (!shareReachable) {
    // Online fallback (1.0.95): the office has an internet line, so
    // a PC that cannot reach the LAN share can still create the
    // company account online with the same form. The server makes
    // the same truthful existence check; the account appears in the
    // Admin Panel at once and queues for the office LAN.
    const online = await onlineApiPost(config, "/api/desktop-register", {
      fullName: String(record.fullName).trim(),
      employeeId,
      username: usernameCheck.username,
      mobile: String(record.mobile).trim(),
      telephone: String(record.telephone || "").trim(),
      designation: String(record.designation).trim(),
      department,
      company: String(record.company).trim(),
      password,
      requestSubAdmin: Boolean(record.requestSubAdmin),
    }, "", 10000).catch(() => ({ reachable: false, status: 0, data: null }));
    if (!online.reachable) {
      return {
        ok: false,
        message: "The office network could not be reached, and online account creation could not be reached either. Check the office network or internet connection and try again.",
      };
    }
    const data = online.data || {};
    if (!data.ok) {
      return {
        ok: false,
        message: String(data.message || "Online account creation is not available right now. Please try again."),
      };
    }
    // Cache the new account on this computer (password hashed
    // locally) so sign-in works right away, even offline later.
    if (data.profile) {
      await cacheOnlineAccount(data.profile, password, false).catch(() => {});
    }
    return {
      ok: true,
      username: employeeId,
      message: String(data.message || "User account created successfully. Please sign in."),
    };
  }
  const registryMeta = {};
  let registry = await loadAccessRegistry(config, true, registryMeta);
  if (registryMeta.sharedStatus === "unreadable") {
    // The share answered but its account file could not be read:
    // never guess existence from the local cache.
    return {
      ok: false,
      message: "The account data on the office network could not be read right now. Nothing was changed. Please try again.",
    };
  }
  if (registryMeta.sharedStatus === "missing") {
    // No account file on the share yet: the truthful registry is
    // empty (the local cache may hold accounts from another share).
    registry = { departments: registry.departments?.length ? registry.departments : DEFAULT_DEPARTMENTS, subAdmins: [] };
  }
  if (!registry.departments.includes(department)) {
    return { ok: false, message: "Complete all required fields and use a password of at least 6 characters." };
  }
  if (MAIN_ADMIN_USERS.has(employeeId)) {
    return {
      ok: false,
      message: "An account already exists for this Employee ID. Please sign in, or use \"Forgot password?\" on the sign-in screen if you cannot sign in.",
    };
  }
  // Truthful existence check (1.0.94): block ONLY when a real,
  // sign-in-able account holds this ID (see isRealDesktopAccount).
  // Inactive records reactivate; password-less placeholders complete;
  // duplicate leftovers archive (never deleted). Only then may the
  // message say an account already exists.
  const matches = findAccountsByIdentifier(registry, employeeId);
  const realAccount = matches.find((account) => isRealDesktopAccount(account));
  if (realAccount) {
    const exactId = [realAccount.employeeId, realAccount.windowsUsername]
      .some((v) => String(v || "").trim().toLowerCase() === employeeId);
    return {
      ok: false,
      message: exactId
        ? "An account already exists for this Employee ID. Please sign in, or use \"Forgot password?\" on the sign-in screen if you cannot sign in."
        : "This Employee ID is already used as the username or email of an existing account. Please sign in with that account, or ask the Main Admin for help.",
    };
  }
  const existingAccount = matches.find((account) =>
    [account.employeeId, account.windowsUsername]
      .some((v) => String(v || "").trim().toLowerCase() === employeeId)) || matches[0] || null;
  if (releaseStaleUsername(registry, usernameCheck.username, existingAccount)) {
    return { ok: false, message: "That username is already taken by an existing account. Please choose another username." };
  }
  const wasInactive = Boolean(existingAccount) && existingAccount.active === false;
  const now = new Date().toISOString();
  const account = {
    ...(existingAccount || {}),
    windowsUsername: employeeId,
    username: usernameCheck.username || existingAccount?.username || "",
    email: String(record.email || existingAccount?.email || "").trim().toLowerCase(),
    fullName: String(record.fullName).trim(),
    employeeId,
    mobile: String(record.mobile).trim(),
    telephone: String(record.telephone || "").trim(),
    designation: String(record.designation).trim(),
    department,
    company: String(record.company).trim(),
    role: "standard_user",
    active: true,
    passwordCredential: hashPassword(password),
    subAdminRequested: Boolean(record.requestSubAdmin),
    requestedDepartment: Boolean(record.requestSubAdmin) ? department : "",
    requestStatus: record.requestSubAdmin ? "pending" : "none",
    createdAt: existingAccount?.createdAt || now,
    // A new (or reactivated) account is valid for 3 months.
    validUntil: addMonthsToDate(new Date(now), VALIDITY_DEFAULT_MONTHS).toISOString(),
    updatedAt: now,
    updatedBy: employeeId,
  };
  registry.subAdmins ||= [];
  // Archive every other leftover record that matched this ID
  // (duplicates from older versions) — kept, never deleted.
  const leftovers = matches.filter((item) => item !== existingAccount);
  if (leftovers.length) {
    registry.archivedAccounts = [
      ...(registry.archivedAccounts || []),
      ...leftovers.map((item) => ({
        ...item, archivedAt: now, archivedBy: employeeId,
        archiveReason: "superseded-by-registration",
      })),
    ];
    registry.subAdmins = registry.subAdmins.filter((item) => !leftovers.includes(item));
  }
  if (existingAccount) {
    registry.subAdmins[registry.subAdmins.indexOf(existingAccount)] = account;
  } else {
    registry.subAdmins.push(account);
  }
  registry.version = Date.now();
  try {
    // Guarded save (1.0.5): refuses when the share holds accounts this
    // copy no longer has, so a stale registry can never erase them.
    // Archived leftovers are deliberate removals, named for the guard.
    await saveAccessRegistry(config, registry, {
      removedIds: leftovers.flatMap((item) => [item.employeeId, item.windowsUsername]),
    });
  } catch (error) {
    // The account lives on the LAN share: the ZBOM-Admin folder must be
    // created there first. A raw mkdir error (UNKNOWN/EPERM) only confuses,
    // so say plainly what is blocked and what to check.
    return {
      ok: false,
      message: error?.message || `Could not save the account: the office network folder could not be created. Please check that this computer has write permission on the office network.`,
    };
  }
  // Register the hashed credential online too (best-effort), so
  // this account can sign in on any other computer with internet
  // even when that PC cannot read the office share.
  const synced = await syncCredentialOnline(employeeId, password, account).catch(() => null);
  await recordOnlineSyncStatus(employeeId, synced);
  return {
    ok: true,
    username: employeeId,
    onlineSynced: synced?.ok === true,
    message: (wasInactive
      ? "Your previous account was found and reactivated with your new password. Please sign in."
      : existingAccount
      ? "An account record was found for this Employee ID and has been completed with your new password. Please sign in."
      : record.requestSubAdmin
      ? "User account created. Sub-Admin access is waiting for Main Admin approval."
      : "User account created successfully.")
      + (synced?.ok
        ? " It can now sign in on other computers too."
        : " It could not sync online yet, so for now it signs in only on the office network. Sign in once with internet to finish syncing."),
  };
}

async function reviewSubAdminRequest(username, approved, access) {
  if (!hasPermission(access, "user_management")) {
    return { ok: false, message: "Admin permission is required to review access requests." };
  }
  const normalized = String(username || "").trim().toLowerCase();
  const config = await getConfig();
  const registry = await loadAccessRegistry(config, true);
  const account = (registry.subAdmins || []).find(
    (item) => String(item.windowsUsername || "").trim().toLowerCase() === normalized,
  );
  if (!account || account.requestStatus !== "pending") {
    return { ok: false, message: "No pending Sub-Admin request was found." };
  }
  account.requestStatus = approved ? "approved" : "rejected";
  account.requestReviewedAt = new Date().toISOString();
  account.requestReviewedBy = access.username;
  if (approved) {
    account.role = "power_user";
    account.department = account.requestedDepartment || account.department;
  } else {
    account.role = "standard_user";
  }
  await saveAccessRegistry(config, registry);
  return {
    ok: true,
    message: `${account.fullName}'s Sub-Admin request was ${approved ? "approved" : "rejected"}.`,
    subAdmins: registry.subAdmins.map(publicSubAdmin),
  };
}

async function manageSubAdminAccount(action, access) {
  access ||= await getCurrentAccess();
  if (!hasPermission(access, "user_management")) {
    return { ok: false, message: "Admin permission is required to control user accounts." };
  }
  const username = String(action.username || "").trim().toLowerCase();
  const config = await getConfig();
  const registry = await loadAccessRegistry(config, true);
  const index = (registry.subAdmins || []).findIndex(
    (item) => String(item.windowsUsername || "").trim().toLowerCase() === username
      || String(item.employeeId || "").trim().toLowerCase() === username,
  );
  if (index < 0) return { ok: false, message: "Select a valid Sub Admin account." };
  if (action.mode === "delete") {
    registry.subAdmins.splice(index, 1);
  } else if (action.mode === "toggle") {
    registry.subAdmins[index].active = action.active !== false;
    registry.subAdmins[index].updatedAt = new Date().toISOString();
    registry.subAdmins[index].updatedBy = access.username;
  } else {
    return { ok: false, message: "Invalid account action." };
  }
  // A deliberate delete is the one save allowed to drop an account from
  // the share copy: the removed id is passed to the guard (1.0.5).
  await saveAccessRegistry(config, registry, { removedIds: action.mode === "delete" ? [username] : [] });
  return {
    ok: true,
    message: action.mode === "delete"
      ? `${username} was removed.`
      : `${username} is now ${action.active !== false ? "active" : "inactive"}.`,
    subAdmins: registry.subAdmins.map(publicSubAdmin),
  };
}

async function changeAccountRole(username, role, access) {
  access ||= await getCurrentAccess();
  if (!hasPermission(access, "user_management")) {
    return { ok: false, message: "Admin permission is required to change account roles." };
  }
  if (!ROLES.includes(role)) {
    return { ok: false, message: "Select a valid role." };
  }
  const normalized = String(username || "").trim().toLowerCase();
  const config = await getConfig();
  const registry = await loadAccessRegistry(config, true);
  const account = (registry.subAdmins || []).find(
    (item) => String(item.windowsUsername || "").trim().toLowerCase() === normalized
      || String(item.employeeId || "").trim().toLowerCase() === normalized,
  );
  if (!account) return { ok: false, message: "Account was not found." };
  account.role = role;
  if (["admin", "master_user"].includes(role)) {
    account.department = "All Departments";
  } else if (!registry.departments.includes(account.department)) {
    account.department = registry.departments[0];
  }
  account.updatedAt = new Date().toISOString();
  account.updatedBy = access.username;
  await saveAccessRegistry(config, registry);
  logUserActivityByUser(normalized, account.fullName, {
    action: "permission_change",
    detail: `Role changed to ${roleLabel(role)} by ${access.fullName || "Main Admin"}.`,
  }).catch(() => {});
  return {
    ok: true,
    message: `${account.fullName}'s role changed to ${roleLabel(role)}.`,
    subAdmins: registry.subAdmins.map(publicSubAdmin),
  };
}

async function setAdminPassword(targetUsername, password) {
  if (String(password || "").length < 6) {
    return { ok: false, message: "Password must contain at least 6 characters." };
  }
  const config = await getConfig();
  const registry = await loadAccessRegistry(config, true);
  const normalizedTarget = String(targetUsername || "").trim().toLowerCase();
  if (MAIN_ADMIN_USERS.has(normalizedTarget)) {
    registry.mainAdminPasswordCredential = hashPassword(password);
  } else {
    const admin = (registry.subAdmins || []).find((item) => [item.windowsUsername, item.employeeId]
      .map((value) => String(value || "").trim().toLowerCase())
      .includes(normalizedTarget));
    if (!admin) return { ok: false, message: "Select a valid Main Admin or Sub Admin." };
    admin.passwordCredential = hashPassword(password);
  }
  try {
    // Guarded save (1.0.5): refuses when the share holds accounts this
    // copy no longer has, so a stale registry can never erase them.
    await saveAccessRegistry(config, registry);
  } catch (error) {
    return { ok: false, message: error?.message || "Could not save the new password. Please try again." };
  }
  return {
    ok: true,
    message: MAIN_ADMIN_USERS.has(normalizedTarget)
      ? "Main Admin password updated."
      : "Sub Admin password reset successfully.",
  };
}

async function recordAccountActivity(username, { login = false, seconds = 0 } = {}) {
  const config = await getConfig();
  const registry = await loadAccessRegistry(config, true);
  const normalized = String(username || "").trim().toLowerCase();
  const now = new Date().toISOString();
  let activity;
  if (MAIN_ADMIN_USERS.has(normalized)) {
    registry.mainAdminActivity ||= {};
    activity = registry.mainAdminActivity;
  } else {
    activity = (registry.subAdmins || []).find(
      (account) => String(account.windowsUsername || "").trim().toLowerCase() === normalized,
    );
  }
  if (!activity) return;
  if (login) {
    activity.lastLoginAt = now;
    activity.loginCount = (Number(activity.loginCount) || 0) + 1;
  }
  activity.lastSeenAt = now;
  activity.totalUsageSeconds = (Number(activity.totalUsageSeconds) || 0) + Math.max(0, Math.round(seconds));
  try {
    // Guarded save (1.0.5): a refused save keeps the activity in the
    // local cache only — it never wipes the share's accounts.
    await saveAccessRegistry(config, registry, { backup: false });
  } catch {
    // Activity remains recorded locally until LAN is available again.
    await writeJsonAtomic(userFile("access-cache.json"), registry).catch(() => {});
  }
}

async function flushAccountActivity(event) {
  const session = accountActivitySessions.get(event.sender.id);
  if (!session) return;
  const now = Date.now();
  const seconds = Math.min(120, Math.max(0, (now - session.lastHeartbeat) / 1000));
  session.lastHeartbeat = now;
  await recordAccountActivity(session.username, { seconds });
}

function departmentSlug(department) {
  return department.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

async function loadDepartmentStatuses(config, departments) {
  const cached = await readJson(userFile("department-status-cache.json"), {});
  const statuses = { ...cached };
  let sharedFolderAvailable = false;
  const statusPromise = Promise.all((departments || []).map(async (department) => {
    const manifestPath = path.join(
      config.sharePath,
      "ZBOM-Departments",
      departmentSlug(department),
      "latest.json",
    );
    try {
      statuses[department] = JSON.parse(await fsp.readFile(manifestPath, "utf8"));
      sharedFolderAvailable = true;
    } catch {}
  }));
  await Promise.race([
    statusPromise,
    new Promise((resolve) => setTimeout(resolve, 150)),
  ]);
  if (sharedFolderAvailable) writeJsonAtomic(userFile("department-status-cache.json"), statuses).catch(() => {});
  return statuses;
}

async function loadDepartmentFiles(config, departments) {
  const cachedPath = userFile("department-files-cache.json");
  const cached = await readJson(cachedPath, []);
  const filesPromise = Promise.all((departments || []).map(async (department) => {
    const historyPath = path.join(
      config.sharePath,
      "ZBOM-Departments",
      departmentSlug(department),
      "files.json",
    );
    const history = await readJson(historyPath, []);
    return Array.isArray(history) ? history.map((item) => ({ ...item, department: item.department || department })) : [];
  })).then((histories) => histories.flat().sort((l, r) => Date.parse(r.uploadedAt || 0) - Date.parse(l.uploadedAt || 0)).slice(0, 500));

  const result = await Promise.race([
    filesPromise,
    new Promise((resolve) => setTimeout(() => resolve(null), 150)),
  ]);

  if (result) {
    writeJsonAtomic(cachedPath, result).catch(() => {});
    return result;
  }
  return cached;
}

async function manageDepartment(action, access) {
  access ||= await getCurrentAccess();
  if (!hasPermission(access, "system_control")) return { ok: false, message: "Admin permission is required to manage departments." };
  const config = await getConfig();
  const registry = await loadAccessRegistry(config, true);
  const departments = [...registry.departments];
  const newName = String(action.newName || "").trim();
  const oldName = String(action.oldName || "").trim();
  if (!newName) return { ok: false, message: "Enter a department name." };
  if (departments.some((name) => name.toLowerCase() === newName.toLowerCase() && name !== oldName)) {
    return { ok: false, message: "That department already exists." };
  }
  if (action.mode === "add") {
    departments.push(newName);
  } else if (action.mode === "rename") {
    const index = departments.indexOf(oldName);
    if (index < 0) return { ok: false, message: "Select a valid department to rename." };
    departments[index] = newName;
    (registry.subAdmins || []).forEach((admin) => {
      if (admin.department === oldName) admin.department = newName;
    });
    const oldFolder = path.join(config.sharePath, "ZBOM-Departments", departmentSlug(oldName));
    const newFolder = path.join(config.sharePath, "ZBOM-Departments", departmentSlug(newName));
    try {
      if (fs.existsSync(oldFolder) && !fs.existsSync(newFolder)) await fsp.rename(oldFolder, newFolder);
    } catch {
      // A locked legacy folder does not prevent the shared department registry from updating.
    }
  } else {
    return { ok: false, message: "Invalid department action." };
  }
  const next = { ...registry, version: Date.now(), departments };
  await writeJsonAtomic(accessFile(config.sharePath), next);
  await writeJsonAtomic(userFile("access-cache.json"), next);
  const online = await publishMasterOnline("departments").catch(() => null);
  return {
    ok: true,
    message: (action.mode === "add" ? `${newName} added.` : `${oldName} renamed to ${newName}.`)
      + onlinePublishNote({ online }),
    departments,
    subAdmins: (next.subAdmins || []).map(publicSubAdmin),
  };
}

async function uploadDepartmentFile(department, fileSlot, access) {
  access ||= await getCurrentAccess();
  if (!hasPermission(access, "upload")) {
    return { ok: false, message: "Your role does not have file-upload permission." };
  }
  if (!access.allDepartments.includes(department)) return { ok: false, message: "Invalid department." };
  if (!access.departments.includes(department)) {
    return { ok: false, message: `You do not have upload permission for ${department}.` };
  }
  const normalizedSlot = String(fileSlot || "").trim();
  if (!normalizedSlot) return { ok: false, message: "Enter the separate file name / slot before uploading." };
  const result = await dialog.showOpenDialog(mainWindow, {
    title: `Select ${normalizedSlot} file for ${department}`,
    properties: ["openFile"],
  });
  if (result.canceled || !result.filePaths.length) return { ok: false, canceled: true };
  const config = await getConfig();
  const folder = path.join(config.sharePath, "ZBOM-Departments", departmentSlug(department));
  await fsp.mkdir(folder, { recursive: true });
  const historyFile = path.join(folder, "files.json");
  const history = await readJson(historyFile, []);
  const manifests = [];
  for (const source of result.filePaths) {
    const parsed = path.parse(path.basename(source));
    let destination = path.join(folder, path.basename(source));
    let copyNumber = 1;
    while (fs.existsSync(destination)) {
      destination = path.join(folder, `${parsed.name}-${copyNumber}${parsed.ext}`);
      copyNumber += 1;
    }
    await fsp.copyFile(source, destination);
    if (
      department === access.allDepartments[0]
      && (MATERIAL_PATTERN.test(parsed.base) || SUMMARY_PATTERN.test(parsed.base) || FINISH_TYPE_PATTERN.test(parsed.base))
    ) {
      await fsp.copyFile(source, path.join(config.sharePath, parsed.base));
    }
    if (normalizedSlot.toLowerCase().includes("lsmw bom")) {
      const lsmwMaster = userFile(path.join("lsmw-bom", "LSMW BOM Upload Master File.xlsx"));
      await fsp.mkdir(path.dirname(lsmwMaster), { recursive: true });
      await fsp.copyFile(source, lsmwMaster);
    }
    if (normalizedSlot.toLowerCase().includes("zkng")) {
      const zkngMaster = userFile(path.join("zkng", "ZKNG Master.xlsx"));
      await fsp.mkdir(path.dirname(zkngMaster), { recursive: true });
      await fsp.copyFile(source, zkngMaster);
    }
    if (normalizedSlot.toLowerCase().includes("routing")) {
      const routingMaster = userFile(path.join("routing", "Routing Master.xlsx"));
      await fsp.mkdir(path.dirname(routingMaster), { recursive: true });
      await fsp.copyFile(source, routingMaster);
    }
    const info = await fsp.stat(destination);
    manifests.push({
      department,
      fileSlot: normalizedSlot,
      file: path.basename(destination),
      size: info.size,
      uploadedAt: new Date().toISOString(),
      uploadedBy: access.fullName,
      windowsUsername: access.username,
      extension: path.extname(destination).toLowerCase(),
      category: /\.(xlsx|xls|csv)$/i.test(destination) ? "data" : "attachment",
    });
  }
  const manifest = manifests[manifests.length - 1];
  await writeJsonAtomic(path.join(folder, "latest.json"), manifest);
  await writeJsonAtomic(historyFile, [...manifests].reverse().concat(Array.isArray(history) ? history : []).slice(0, 500));
  return {
    ok: true,
    message: `${normalizedSlot}: ${manifest.file} uploaded separately for ${department}.`,
    manifest,
    manifests,
  };
}

async function profileImageDataUrl(username) {
  const config = await getConfig();
  const normalized = String(username || "").trim().toLowerCase();
  const profileFile = config.profileImageFiles?.[normalized]
    || (MAIN_ADMIN_USERS.has(normalized) ? config.profileImageFile : "");
  if (!profileFile) return "";
  try {
    const buffer = await Promise.race([
      fsp.readFile(profileFile),
      new Promise((_, reject) => setTimeout(() => reject(new Error("Timeout")), 100)),
    ]);
    const extension = path.extname(profileFile).toLowerCase();
    const mime = extension === ".png" ? "image/png" : extension === ".webp" ? "image/webp" : "image/jpeg";
    return `data:${mime};base64,${buffer.toString("base64")}`;
  } catch {
    return "";
  }
}

async function chooseProfileImage(username) {
  const normalized = String(username || "").trim().toLowerCase();
  if (!normalized) return { ok: false, message: "Sign in before changing your profile photo." };
  const result = await dialog.showOpenDialog(mainWindow, {
    title: "Select your profile photo",
    properties: ["openFile"],
    filters: [{ name: "Images", extensions: ["png", "jpg", "jpeg", "webp"] }],
  });
  if (result.canceled || !result.filePaths[0]) return { ok: false, canceled: true };
  const source = result.filePaths[0];
  const info = await fsp.stat(source);
  if (info.size > 5 * 1024 * 1024) return { ok: false, message: "Profile photo must be 5 MB or smaller." };
  const safeUsername = normalized.replace(/[^a-z0-9_-]+/g, "-");
  const destination = userFile(path.join("profile-images", `${safeUsername}${path.extname(source).toLowerCase()}`));
  await fsp.mkdir(path.dirname(destination), { recursive: true });
  await fsp.copyFile(source, destination);
  const config = await getConfig();
  await saveConfig({
    profileImageFiles: { ...(config.profileImageFiles || {}), [normalized]: destination },
    profileImageUpdatedAt: { ...(config.profileImageUpdatedAt || {}), [normalized]: new Date().toISOString() },
  });
  return { ok: true, imageDataUrl: await profileImageDataUrl(normalized), message: "Your profile photo was updated." };
}

async function downloadBundledResource(resourceId) {
  const codeRequirementOverride = userFile(path.join("master-files", "Code Requirement.xlsx"));
  const resources = {
    codeRequirement: {
      source: fs.existsSync(codeRequirementOverride)
        ? codeRequirementOverride
        : path.join(__dirname, "seed-data", "Code Requirement.xlsx"),
      downloadName: "Zbom-CodeRequirement",
    },
  };
  const resource = resources[resourceId];
  if (!resource || !fs.existsSync(resource.source)) {
    return { ok: false, message: "The requested resource file is not available." };
  }
  const confirmation = await dialog.showMessageBox(mainWindow, {
    type: "question",
    title: "New Code Requirement",
    message: "Download the Code Requirement file?",
    detail: "Use this Excel file to submit a new code requirement.",
    buttons: ["Download", "Cancel"],
    defaultId: 0,
    cancelId: 1,
    noLink: true,
  });
  if (confirmation.response !== 0) return { ok: false, canceled: true };
  const downloadsFolder = app.getPath("downloads");
  const config = await getConfig();
  const sourceHash = await sha256(resource.source);
  const savedDownload = config.resourceDownloads?.[resourceId];
  const counter = savedDownload?.sha256 === sourceHash ? Number(savedDownload.count) || 0 : 0;
  const extension = path.extname(resource.source);
  const destination = path.join(
    downloadsFolder,
    `${resource.downloadName}${counter || ""}${extension}`,
  );
  if (fs.existsSync(destination)) {
    const timestamp = new Date().toISOString().replace(/[-:T]/g, "").slice(0, 14);
    let archiveCounter = 0;
    let archive;
    do {
      archive = path.join(
        downloadsFolder,
        `${resource.downloadName}-Previous-${timestamp}${archiveCounter || ""}${extension}`,
      );
      archiveCounter += 1;
    } while (fs.existsSync(archive));
    await fsp.copyFile(destination, archive);
  }
  await fsp.copyFile(resource.source, destination);
  await saveConfig({
    resourceDownloads: {
      ...(config.resourceDownloads || {}),
      [resourceId]: { sha256: sourceHash, count: counter + 1 },
    },
  });
  return { ok: true, path: destination, message: "Code Requirement file downloaded." };
}

function loadCodeRequirementPreview() {
  const override = userFile(path.join("master-files", "Code Requirement.xlsx"));
  const file = fs.existsSync(override)
    ? override
    : path.join(__dirname, "seed-data", "Code Requirement.xlsx");
  try {
    const workbook = XLSX.readFile(file, { cellDates: true, dense: true });
    const sheetName = workbook.SheetNames[0];
    const sheet = workbook.Sheets[sheetName];
    const rows = XLSX.utils.sheet_to_json(sheet, {
      defval: "",
      raw: false,
      dateNF: "yyyy-mm-dd",
    });
    const columnCount = rows.length ? Object.keys(rows[0]).length : 0;
    const columnWidths = (sheet["!cols"] || []).slice(0, columnCount).map((column) =>
      Math.max(70, Math.min(260, Number(column?.wpx) || (Number(column?.wch) || 12) * 7)));
    return {
      ok: true,
      file: path.basename(file),
      sheetName,
      rows,
      columnWidths,
      worksheetRange: sheet["!ref"] || "",
    };
  } catch (error) {
    return { ok: false, file: "Code Requirement file.xlsx", sheetName: "", rows: [], message: error.message };
  }
}

function compareVersions(left, right) {
  const a = String(left).split(".").map((value) => Number(value) || 0);
  const b = String(right).split(".").map((value) => Number(value) || 0);
  for (let index = 0; index < Math.max(a.length, b.length); index += 1) {
    if ((a[index] || 0) > (b[index] || 0)) return 1;
    if ((a[index] || 0) < (b[index] || 0)) return -1;
  }
  return 0;
}

async function sha256(filePath) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash("sha256");
    const stream = fs.createReadStream(filePath);
    stream.on("error", reject);
    stream.on("data", (chunk) => hash.update(chunk));
    stream.on("end", () => resolve(hash.digest("hex")));
  });
}

async function checkSoftwareUpdate() {
  const config = await getConfig();
  const updateFolder = path.join(config.sharePath, "ZBOM-Updates");
  const manifestPath = path.join(updateFolder, "version.json");
  try {
    const manifest = JSON.parse(await fsp.readFile(manifestPath, "utf8"));
    const installer = path.join(updateFolder, path.basename(manifest.file || ""));
    if (!manifest.version || !manifest.file || !manifest.sha256 || !fs.existsSync(installer)) {
      return { ok: false, available: false, message: "Update manifest is incomplete." };
    }
    const available = compareVersions(manifest.version, app.getVersion()) > 0;
    return {
      ok: true,
      available,
      currentVersion: app.getVersion(),
      manifest,
      installer,
      message: available ? `ZBOM ${manifest.version} is available.` : "ZBOM is up to date.",
    };
  } catch {
    return {
      ok: false,
      available: false,
      currentVersion: app.getVersion(),
      message: "Software update folder is not available.",
    };
  }
}

// ---------------------------------------------------------------------------
// Fully automatic update (1.0.94). When a newer version is found
// (LAN ZBOM-Updates preferred at the office, online fallback), the
// installer is downloaded/copied in the background, SHA-256
// verified, and kept as a PENDING update: it installs automatically
// when ZBOM is closed (never interrupting active work), or at once
// via "Restart now". The manual Settings check/install path remains.
// An unverified file is never installed; a failed download simply
// retries at the next check.
// ---------------------------------------------------------------------------
function pendingUpdateFile() {
  return path.join(app.getPath("userData"), "zbom-pending-update.json");
}
async function readPendingUpdate() {
  try {
    const pending = JSON.parse(await fsp.readFile(pendingUpdateFile(), "utf8"));
    if (!pending || !pending.version || !pending.installerPath || !pending.sha256) return null;
    if (compareVersions(pending.version, app.getVersion()) <= 0) {
      await fsp.unlink(pendingUpdateFile()).catch(() => {});
      return null;
    }
    if (!fs.existsSync(pending.installerPath)) return null;
    return pending;
  } catch { return null; }
}
async function writePendingUpdate(pending) {
  await writeJsonAtomic(pendingUpdateFile(), pending);
}
async function clearPendingUpdate() {
  await fsp.unlink(pendingUpdateFile()).catch(() => {});
}

// Download/copy + verify the installer for one update source.
// Returns { ok, version, file, sha256, source, publishedAt,
// installerPath } with a verified local installer, or a failure.
async function prepareLanUpdate() {
  const update = await checkSoftwareUpdate();
  if (!update.available) return update;
  const calculatedHash = await sha256(update.installer);
  if (calculatedHash.toLowerCase() !== update.manifest.sha256.toLowerCase()) {
    return { ok: false, available: true, message: "Update verification failed. The installer was not opened." };
  }
  const localInstaller = path.join(app.getPath("userData"), path.basename(update.manifest.file));
  await fsp.copyFile(update.installer, localInstaller);
  const localHash = await sha256(localInstaller);
  if (localHash.toLowerCase() !== update.manifest.sha256.toLowerCase()) {
    await fsp.unlink(localInstaller).catch(() => {});
    return { ok: false, available: true, message: "Downloaded update verification failed." };
  }
  return {
    ok: true, available: true, source: "lan",
    version: update.manifest.version, file: path.basename(update.manifest.file),
    sha256: update.manifest.sha256, publishedAt: update.manifest.publishedAt || "",
    installerPath: localInstaller,
  };
}

async function runPreparedInstaller(prepared, { relaunch = true } = {}) {
  // Re-verify immediately before running: never install unverified.
  const hash = await sha256(prepared.installerPath).catch(() => "");
  if (hash.toLowerCase() !== String(prepared.sha256).toLowerCase()) {
    await fsp.unlink(prepared.installerPath).catch(() => {});
    await clearPendingUpdate();
    return { ok: false, available: true, message: "Update verification failed. The installer was not opened." };
  }
  // Data preservation (1.0.5): back up shared data before installing
  // (best-effort — never blocks the update itself).
  try {
    const config = await getConfig();
    await backupAllSharedData(config, `update-${app.getVersion()}-to-${prepared.version}`);
  } catch {}
  if (process.env.ZBOM_UPDATE_DRY_RUN === "1" || process.platform !== "win32") {
    return { ok: true, available: true, verified: true, dryRun: true, message: `ZBOM ${prepared.version} downloaded and verified.` };
  }
  const updaterScript = path.join(app.getPath("temp"), `zbom-update-${Date.now()}.cmd`);
  const installedExe = path.join(process.env.LOCALAPPDATA || "", "Programs", "ZBOM", "ZBOM.exe");
  const script = [
    "@echo off",
    "timeout /t 3 /nobreak >nul",
    `"${prepared.installerPath}" /S`,
    ...(relaunch ? [`if exist "${installedExe}" start "" "${installedExe}"`] : []),
    "del \"%~f0\"",
  ].join("\r\n");
  await fsp.writeFile(updaterScript, script, "utf8");
  spawn("cmd.exe", ["/c", updaterScript], { detached: true, stdio: "ignore", windowsHide: true }).unref();
  await clearPendingUpdate();
  setTimeout(() => app.quit(), 500);
  return { ok: true, installing: true, message: "Installing verified update…" };
}

async function installSoftwareUpdate() {
  const prepared = await prepareLanUpdate();
  if (!prepared.ok || !prepared.available) return prepared;
  return runPreparedInstaller(prepared, { relaunch: true });
}

let autoUpdateInFlight = null;
// Background auto-download: newest of LAN/online (LAN wins ties —
// preferred at the office), verified, stored as pending install.
async function autoDownloadUpdate() {
  if (autoUpdateInFlight) return autoUpdateInFlight;
  autoUpdateInFlight = (async () => {
    const [lan, online] = await Promise.all([
      checkSoftwareUpdate().catch(() => null),
      checkOnlineUpdate().catch(() => null),
    ]);
    const candidates = [];
    if (lan && lan.available) candidates.push({ source: "lan", version: lan.manifest.version });
    if (online && online.available) candidates.push({ source: "online", version: online.manifest.version });
    if (!candidates.length) {
      return { ok: true, available: false, pending: await readPendingUpdate(), currentVersion: app.getVersion() };
    }
    candidates.sort((a, b) => compareVersions(b.version, a.version)
      || (a.source === "lan" ? -1 : 1));
    const best = candidates[0];
    const existing = await readPendingUpdate();
    if (existing && compareVersions(existing.version, best.version) >= 0) {
      return { ok: true, available: true, downloaded: true, pending: existing, currentVersion: app.getVersion() };
    }
    const prepared = best.source === "lan"
      ? await prepareLanUpdate()
      : await prepareOnlineUpdate();
    if (!prepared.ok || !prepared.available) {
      // Silent failure: the next check retries.
      return { ok: false, available: true, downloaded: false, silent: true, message: prepared.message || "Update download failed.", currentVersion: app.getVersion() };
    }
    const pending = {
      version: prepared.version, file: prepared.file, sha256: prepared.sha256,
      source: prepared.source, publishedAt: prepared.publishedAt || "",
      installerPath: prepared.installerPath, downloadedAt: new Date().toISOString(),
    };
    await writePendingUpdate(pending);
    return { ok: true, available: true, downloaded: true, pending, currentVersion: app.getVersion() };
  })();
  try { return await autoUpdateInFlight; }
  finally { autoUpdateInFlight = null; }
}

async function autoUpdateStatus() {
  const pending = await readPendingUpdate();
  return { ok: true, pending, currentVersion: app.getVersion() };
}

async function restartToUpdate() {
  const pending = await readPendingUpdate();
  if (!pending) return { ok: false, available: false, message: "No downloaded update is waiting." };
  return runPreparedInstaller(pending, { relaunch: true });
}

// Install the pending update when ZBOM closes (1.0.94): verify once
// more, spawn the silent installer without relaunching (the user
// chose to close; the next launch is the new version), then quit.
let pendingInstallOnQuitStarted = false;
async function installPendingUpdateOnQuit() {
  const pending = await readPendingUpdate();
  if (!pending) return false;
  const hash = await sha256(pending.installerPath).catch(() => "");
  if (hash.toLowerCase() !== String(pending.sha256).toLowerCase()) {
    await fsp.unlink(pending.installerPath).catch(() => {});
    await clearPendingUpdate();
    return false;
  }
  try {
    const config = await getConfig();
    await backupAllSharedData(config, `update-${app.getVersion()}-to-${pending.version}`);
  } catch {}
  if (process.env.ZBOM_UPDATE_DRY_RUN === "1" || process.platform !== "win32") {
    return true;
  }
  const updaterScript = path.join(app.getPath("temp"), `zbom-update-${Date.now()}.cmd`);
  const script = [
    "@echo off",
    "timeout /t 3 /nobreak >nul",
    `"${pending.installerPath}" /S`,
    "del \"%~f0\"",
  ].join("\r\n");
  await fsp.writeFile(updaterScript, script, "utf8");
  spawn("cmd.exe", ["/c", updaterScript], { detached: true, stdio: "ignore", windowsHide: true }).unref();
  await clearPendingUpdate();
  return true;
}

// ---------------------------------------------------------------------------
// Online auto-update (1.0.85). Desktop checks the published version
// info at <onlineApiBase>/web/update.json (repo file web/update.json,
// updated each release: version + installer download URL + sha256).
// Office PCs have no general internet: the check is time-bounded and
// fails SILENTLY; the LAN ZBOM-Updates flow above is unchanged and
// preferred there. Security: version info only from the configured
// online base (https://zbom.b2bgdc.com by default), installer URL
// must be https (http allowed only for a localhost test base), and
// SHA-256 verification is mandatory before anything runs.
// ---------------------------------------------------------------------------
const ONLINE_UPDATE_TIMEOUT_MS = 5000;
const ONLINE_UPDATE_MAX_BYTES = 400 * 1024 * 1024;

function onlineUpdateUrlAllowed(url, base) {
  try {
    const parsed = new URL(url);
    if (parsed.protocol === "https:") return true;
    const baseHost = new URL(base).hostname;
    return parsed.protocol === "http:"
      && ["127.0.0.1", "localhost"].includes(parsed.hostname)
      && ["127.0.0.1", "localhost"].includes(baseHost);
  } catch { return false; }
}

async function checkOnlineUpdate() {
  const config = await getConfig();
  const base = onlineApiBase(config);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ONLINE_UPDATE_TIMEOUT_MS);
  try {
    const res = await fetch(`${base}/web/update.json`, {
      headers: { Accept: "application/json" }, signal: controller.signal,
    });
    if (!res.ok) return { ok: false, available: false, silent: true, currentVersion: app.getVersion(), message: "Online update check is not available." };
    const manifest = await res.json().catch(() => null);
    if (!manifest || !/^\d+\.\d+\.\d+$/.test(String(manifest.version || ""))
      || !manifest.url || !/^[a-f0-9]{64}$/i.test(String(manifest.sha256 || ""))
      || !onlineUpdateUrlAllowed(manifest.url, base)) {
      return { ok: false, available: false, silent: true, currentVersion: app.getVersion(), message: "Online update info is incomplete." };
    }
    const available = compareVersions(manifest.version, app.getVersion()) > 0;
    return {
      ok: true, available, online: true,
      currentVersion: app.getVersion(),
      manifest: {
        version: manifest.version,
        file: path.basename(String(manifest.file || `ZBOM-Setup-${manifest.version}.exe`)),
        url: manifest.url, sha256: manifest.sha256,
        publishedAt: manifest.publishedAt || "",
      },
      message: available ? `ZBOM ${manifest.version} is available.` : "ZBOM is up to date.",
    };
  } catch {
    // No internet (office PCs) or timeout: silent by design.
    return { ok: false, available: false, silent: true, currentVersion: app.getVersion(), message: "Online update check is not available." };
  } finally {
    clearTimeout(timer);
  }
}

async function prepareOnlineUpdate() {
  const update = await checkOnlineUpdate();
  if (!update.available) return update;
  const localInstaller = path.join(app.getPath("userData"), path.basename(update.manifest.file));
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10 * 60 * 1000);
  try {
    const res = await fetch(update.manifest.url, { signal: controller.signal });
    if (!res.ok || !res.body) {
      return { ok: false, available: true, message: "Update download failed. Please try again." };
    }
    const declared = Number(res.headers.get("content-length") || 0);
    if (declared > ONLINE_UPDATE_MAX_BYTES) {
      return { ok: false, available: true, message: "Update download is too large. The installer was not opened." };
    }
    const hash = crypto.createHash("sha256");
    let received = 0;
    const out = fs.createWriteStream(localInstaller);
    try {
      for await (const chunk of res.body) {
        received += chunk.length;
        if (received > ONLINE_UPDATE_MAX_BYTES) throw new Error("too-large");
        hash.update(chunk);
        if (!out.write(chunk)) await new Promise((r) => out.once("drain", r));
      }
    } finally {
      out.end();
      await new Promise((r) => out.once("close", r));
    }
    if (hash.digest("hex").toLowerCase() !== update.manifest.sha256.toLowerCase()) {
      await fsp.unlink(localInstaller).catch(() => {});
      return { ok: false, available: true, message: "Update verification failed. The installer was not opened." };
    }
  } catch {
    await fsp.unlink(localInstaller).catch(() => {});
    return { ok: false, available: true, message: "Update download failed. Please try again." };
  } finally {
    clearTimeout(timer);
  }
  return {
    ok: true, available: true, source: "online",
    version: update.manifest.version, file: path.basename(update.manifest.file),
    sha256: update.manifest.sha256, publishedAt: update.manifest.publishedAt || "",
    installerPath: localInstaller,
  };
}

async function installOnlineUpdate() {
  const prepared = await prepareOnlineUpdate();
  if (!prepared.ok || !prepared.available) return prepared;
  return runPreparedInstaller(prepared, { relaunch: true });
}

async function publishSoftwareUpdate(version, access) {
  access ||= await getCurrentAccess();
  if (access.role !== "main_admin") {
    return { ok: false, message: "Only the Main Admin can publish ZBOM software updates." };
  }
  if (!/^\d+\.\d+\.\d+$/.test(String(version))) {
    return { ok: false, message: "Version must look like 1.0.2." };
  }
  const result = await dialog.showOpenDialog(mainWindow, {
    title: "Select the approved ZBOM installer",
    properties: ["openFile"],
    filters: [{ name: "ZBOM installer", extensions: ["exe"] }],
  });
  if (result.canceled || !result.filePaths[0]) return { ok: false, canceled: true };

  const config = await getConfig();
  const updateFolder = path.join(config.sharePath, "ZBOM-Updates");
  await fsp.mkdir(updateFolder, { recursive: true });
  const filename = `ZBOM-Setup-${version}.exe`;
  const destination = path.join(updateFolder, filename);
  await fsp.copyFile(result.filePaths[0], destination);
  const manifest = {
    version,
    file: filename,
    sha256: await sha256(destination),
    publishedAt: new Date().toISOString(),
    publishedBy: "Administrator",
  };
  await writeJsonAtomic(path.join(updateFolder, "version.json"), manifest);
  return { ok: true, message: `ZBOM ${version} published for all users.`, manifest };
}

async function findSourceFiles(sharePath, options = {}) {
  async function collectFiles(folder, depth = 0) {
    const entries = await fsp.readdir(folder, { withFileTypes: true });
    const collected = [];
    for (const entry of entries) {
      const fullPath = path.join(folder, entry.name);
      if (entry.isFile() && /\.(xlsx|xls|csv)$/i.test(entry.name)) {
        collected.push({ name: entry.name, fullPath });
      } else if (entry.isDirectory() && depth < 1 && !entry.name.startsWith(".")) {
        collected.push(...await collectFiles(fullPath, depth + 1));
      }
    }
    return collected;
  }
  let files = [];
  try {
    const scanPromise = collectFiles(sharePath);
    files = await Promise.race([
      scanPromise,
      new Promise((_, reject) => setTimeout(() => reject(new Error("Network timeout")), 300)),
    ]);
  } catch {
    files = [];
  }

  const sources = {
    materials: files.find((file) => MATERIAL_PATTERN.test(file.name)) || null,
    summary: files.find((file) => /circular\s*knitting/i.test(file.name))
      || files.find((file) => SUMMARY_PATTERN.test(file.name))
      || null,
    finishType: files.find((file) => FINISH_TYPE_PATTERN.test(file.name)) || null,
  };
  const localOverrides = {
    materials: userFile(path.join("master-files", MASTER_SECTION_DEFAULT_FILE.materials)),
    summary: userFile(path.join("master-files", MASTER_SECTION_DEFAULT_FILE.summary)),
    finishType: userFile(path.join("master-files", MASTER_SECTION_DEFAULT_FILE.finishType)),
  };
  for (const [kind, localFile] of Object.entries(localOverrides)) {
    if (fs.existsSync(localFile)) {
      sources[kind] = { name: path.basename(localFile), fullPath: localFile };
    } else if (options.clearedMasterSections?.[kind]) {
      sources[kind] = null;
    }
  }
  if (!sources.finishType) {
    const bundled = path.join(__dirname, "seed-data", "Finsih Type Short Name.xlsx");
    if (fs.existsSync(bundled)) {
      sources.finishType = { name: path.basename(bundled), fullPath: bundled };
    }
  }
  return sources;
}

function makeUniqueHeaders(primary, secondary = []) {
  const used = new Map();
  return primary.map((value, index) => {
    const first = String(value ?? "").trim();
    const second = String(secondary[index] ?? "").trim();
    let header = first || second || `Column ${index + 1}`;
    const count = (used.get(header) || 0) + 1;
    used.set(header, count);
    if (count > 1) header = `${header} (${count})`;
    return header;
  });
}

function readSummaryWorkbook(workbook) {
  const sheetName = workbook.SheetNames.find((name) => /mastar\s*file/i.test(name))
    || workbook.SheetNames[0];
  const sheet = workbook.Sheets[sheetName];
  const matrix = XLSX.utils.sheet_to_json(sheet, {
    header: 1,
    defval: "",
    raw: false,
    dateNF: "dd.mm.yyyy",
  });
  const headerIndex = matrix.findIndex((row) =>
    row.some((value) => /buyer/i.test(String(value)))
    && row.some((value) => /knitted\s*qty/i.test(String(value))),
  );
  if (headerIndex < 0) return [];
  const headers = makeUniqueHeaders(matrix[headerIndex]);
  return matrix.slice(headerIndex + 1)
    .filter((row) => row.some((value) => String(value ?? "").trim()))
    .map((row) => Object.fromEntries(headers.map((header, index) => [header, row[index] ?? ""])))
    .filter((row) => String(row["Order NO"] || "").trim() || String(row.Buyer || "").trim());
}

function readDiaWiseSummaryWorkbook(workbook) {
  const sheetName = workbook.SheetNames.find((name) => /dia\s*wise\s*summa/i.test(name));
  if (!sheetName) return [];
  const matrix = XLSX.utils.sheet_to_json(workbook.Sheets[sheetName], {
    header: 1,
    defval: "",
    raw: false,
    dateNF: "dd.mm.yyyy",
  });
  const headerIndex = matrix.findIndex((row) =>
    row.some((value) => /buyer/i.test(String(value)))
    && row.some((value) => /need\s*dia/i.test(String(value)))
    && row.some((value) => /knitting\s*balance/i.test(String(value))),
  );
  if (headerIndex < 0) return [];
  const headers = makeUniqueHeaders(matrix[headerIndex]);
  return matrix.slice(headerIndex + 1)
    .filter((row) => row.some((value) => String(value ?? "").trim()))
    .map((row) => Object.fromEntries(headers.map((header, index) => [header, row[index] ?? ""])))
    .filter((row) => {
      const serial = String(row["Sl. NO"] || "").trim();
      return Boolean(serial) && Number.isFinite(Number(serial));
    });
}

function readDiaWiseTotalsWorkbook(workbook) {
  const sheetName = workbook.SheetNames.find((name) => /dia\s*wise\s*summa/i.test(name));
  if (!sheetName) return {};
  const matrix = XLSX.utils.sheet_to_json(workbook.Sheets[sheetName], {
    header: 1,
    defval: "",
    raw: false,
    dateNF: "dd.mm.yyyy",
  });
  const headerIndex = matrix.findIndex((row) =>
    row.some((value) => /buyer/i.test(String(value)))
    && row.some((value) => /need\s*dia/i.test(String(value))),
  );
  if (headerIndex < 0) return {};
  const headers = makeUniqueHeaders(matrix[headerIndex]);
  const totalRow = matrix.slice(headerIndex + 1).find((row) =>
    row.some((value) => /^total$/i.test(String(value).trim())));
  return totalRow
    ? Object.fromEntries(headers.map((header, index) => [header, totalRow[index] ?? ""]))
    : {};
}

// Z Summary file (1.0.25): the file the user uploads in Dia Wise Summary
// from now on. Sheet "Mastar File", header row 1, 20 columns incl. Boking
// (MRP / TBC). Columns are matched by HEADER NAME (trimmed, case- and
// punctuation-insensitive), never by position. Same logic as
// parseZSummaryGrid() in z-summary-engine-proto.mjs and web/web-erp.js —
// keep the three in sync. Balance Qty. is in KG; Knitted Qty. and Balance
// Qty. are stored as numbers, everything else as text.
const Z_SUMMARY_COLUMNS = [
  "Buyer",
  "Order NO",
  "Boking",
  "SO-Item",
  "Style",
  "Material Number",
  "Material Description",
  "Color",
  "Note",
  "Knitting Start Date",
  "Knitting Complite Date",
  "S.L",
  "M/C Dia",
  "F/Dia",
  "Yarn",
  "Yarn Allocation",
  "Knit-Floor/Factory",
  "Link",
  "Knitted Qty.",
  "Balance Qty.",
];

function normZSummaryHeader(value) {
  return String(value ?? "").replace(/^\ufeff/, "").trim().toUpperCase().replace(/[^A-Z0-9]+/g, "");
}

function zSummaryNumber(value) {
  if (value === null || value === undefined || value === "") return 0;
  const n = Number(String(value).replace(/,/g, "").trim());
  return Number.isFinite(n) ? n : 0;
}

function readZSummaryWorkbook(workbook) {
  const sheetName = workbook.SheetNames.find((name) => /mastar\s*file/i.test(name))
    || workbook.SheetNames[0];
  if (!sheetName) return { ok: false, rows: [], meta: null, message: "The file has no sheets." };
  const matrix = XLSX.utils.sheet_to_json(workbook.Sheets[sheetName], {
    header: 1,
    defval: "",
    raw: false,
    dateNF: "dd.mm.yyyy",
  });
  const byNorm = new Map(Z_SUMMARY_COLUMNS.map((c) => [normZSummaryHeader(c), c]));
  let headerIndex = -1;
  let headerMap = null;
  for (let i = 0; i < Math.min(matrix.length, 10); i += 1) {
    const row = matrix[i] || [];
    const map = new Map();
    row.forEach((cell, idx) => {
      const canon = byNorm.get(normZSummaryHeader(cell));
      if (canon && !map.has(canon)) map.set(canon, idx);
    });
    if (map.has("Buyer") && map.has("Balance Qty.")) {
      headerIndex = i;
      headerMap = map;
      break;
    }
  }
  if (headerIndex < 0 || !headerMap) {
    return { ok: false, rows: [], meta: null, message: "Could not find the Z Summary header row (needs Buyer and Balance Qty.)." };
  }
  const hasBoking = headerMap.has("Boking");
  const rows = [];
  for (let i = headerIndex + 1; i < matrix.length; i += 1) {
    const raw = matrix[i] || [];
    if (!raw.some((v) => String(v ?? "").trim() !== "")) continue;
    const row = {};
    for (const col of Z_SUMMARY_COLUMNS) {
      const idx = headerMap.get(col);
      row[col] = idx === undefined ? "" : raw[idx] ?? "";
    }
    raw.forEach((v, idx) => {
      const header = String(matrix[headerIndex][idx] ?? "").trim();
      if (header && !Z_SUMMARY_COLUMNS.includes(header) && row[header] === undefined) row[header] = v ?? "";
    });
    row["Knitted Qty."] = zSummaryNumber(row["Knitted Qty."]);
    row["Balance Qty."] = zSummaryNumber(row["Balance Qty."]);
    if (String(row.Buyer || "").trim() || String(row["Order NO"] || "").trim()) rows.push(row);
  }
  if (!rows.length) {
    return { ok: false, rows: [], meta: null, message: "No Z Summary rows were found below the header row." };
  }
  return {
    ok: true,
    rows,
    meta: { columns: Z_SUMMARY_COLUMNS, hasBoking, headerRow: headerIndex + 1, rowCount: rows.length },
    message: "",
  };
}

// SAP Assistant engine (1.0.76). SAME logic as sap-assistant-engine-proto.mjs
// and parseSapAssistantGrids() in web/web-erp.js — keep the three in sync.
// Auto-generated from the proto by extract-sap-engine-for-main.mjs; do not
// hand-edit this block — edit the proto and re-extract.
// SAP-ASSISTANT-ENGINE-START
const SAP_SHEET_DISPLAY = {
  finishTypeShortName: "Finish Type Short Name",
  fabricShortName: "Fabric short name",
  yarnType: "Yarn Type",
  buyerShortNames: "Buyer Short names",
  yarnColor: "Yarn Color",
  routing: "Routing",
  bom: "BOM",
};

// Data-table configs, in the user's serial order (1.0.76). `sheets` lists
// the normalized sheet names that feed the table (new name first, old
// layout name as alias so an old master/upload still merges). `keys` are
// the natural-key columns for upsert. `keepExtraColumns` keeps any other
// non-blank column (e.g. Routing's note columns, stored as "Column J").
const SAP_DATA_TABLES = [
  { id: "finishTypeShortName", sheets: ["FINISH TYPE SHORT NAME", "FIBRE TYPE & SPECIAL TREATMENT"], columns: ["Short Name", "Full Name", "Remarks", "Department"], keys: ["Short Name", "Full Name"] },
  { id: "fabricShortName", sheets: ["FABRIC SHORT NAME"], columns: ["FABRICATION Descraption", "FABRICATION SHORT NAME", "FABRICATION FULL NAME", "FABRICATION", "GROUP"], keys: ["FABRICATION Descraption", "FABRICATION", "GROUP", "FABRICATION FULL NAME"] },
  { id: "yarnType", sheets: ["YARN TYPE", "FILAMENT TYPE"], columns: ["Code", "Full Name", "Example"], keys: ["Code"], headerless: true },
  { id: "buyerShortNames", sheets: ["BUYER SHORT NAMES", "BUYER NAMES"], columns: ["Buyer Name", "Buyer short name", "Need Check Color"], keys: ["Buyer Name"] },
  { id: "yarnColor", sheets: ["YARN COLOR"], columns: ["Color Name", "Buyer names", "Yarn / Lycra", "Remarks"], keys: ["Color Name", "Buyer names", "Yarn / Lycra"] },
  { id: "routing", sheets: ["ROUTING"], columns: ["FABRACTION", "MATERIAL GROUP", "FABRIC TYPE", "MATERIAL BASE UNIT OF MEASURE", "WORK CENTRE", "CONTROL KEY", "OPERATION DESCRIPTION", "BASE QUANTITY"], keys: ["FABRACTION", "MATERIAL GROUP", "FABRIC TYPE"], keepExtraColumns: true, aliases: { "OPERATION DESCRIPTION": ["OERATION DESCRIPTION"] } },
  { id: "bom", sheets: ["BOM"], columns: ["FABRIC TYPE", "Material Type", "Material Type Description", "Base quantity", "WEIGHT (Gram)", "Yarn Process Loss (%)", "Component Quantity (Kg) Including P/L"], keys: ["FABRIC TYPE", "Material Type", "Material Type Description"] },
];

// Old stored table ids -> current ids (1.0.76 migration). Tables not
// listed here and not in SAP_DATA_TABLES (lycraWhite, lycraBlack,
// buyerYarnPct, noteYarnPct, guides) are pruned by
// normalizeSapAssistantData.
const SAP_LEGACY_TABLE_IDS = {
  fibreTreatment: "finishTypeShortName",
  filamentType: "yarnType",
  buyerNames: "buyerShortNames",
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
const SAP_DROPPED_SHEET_NAMES = [
  "NOTE", "NOTE - YARN %", "PRODUCATION REPORT", "ORDER SHEET",
  "GROUP CHANGE", "CULCALATION OF KP11", "DESCRIPTION CHANGE",
  "STOK CHACK", "CL20N", "CL24N",
  "CS15-SINGLE LEVLE WHERE", "MAIL",
  // Removed by user request (same drop-by-name pattern as the guides):
  // these never enter storage, display, seed, template or download —
  // not even via a later upload of an old file (which still HAS them;
  // the file itself is never modified). "BOM" is NOT here any more: since
  // 1.0.76 it is a real data table (the old guide BOM sheet has no data
  // header row, so it is skipped by the header check instead).
  "YARN USE", "YARN COUNT WISE GSM",
  "LYCRA USE", "LYCRA USE - WHITE", "LYCRA USE - BLACK",
  "SAP PROCESS LOSS %", "BUYER NAME & SAP YARN %",
];

function normSapSheetName(value) {
  return String(value ?? "").replace(/^\uFEFF/, "").trim().toUpperCase().replace(/\s+/g, " ");
}

function normSapHeader(value) {
  return String(value ?? "").replace(/^\uFEFF/, "").trim().toUpperCase().replace(/[^A-Z0-9]+/g, "");
}

function sapCellText(value) {
  if (value === null || value === undefined) return "";
  if (value instanceof Date) {
    const d = String(value.getDate()).padStart(2, "0");
    const m = String(value.getMonth() + 1).padStart(2, "0");
    return `${d}.${m}.${value.getFullYear()}`;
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
  return keyColumns.map((c) => normKeyPart(row[c])).join("‖");
}

function rowIsBlank(row) {
  return !row.some((v) => sapCellText(v) !== "");
}

function trimRowEnd(row) {
  const out = row.map((v) => sapCellText(v));
  while (out.length && out[out.length - 1] === "") out.pop();
  return out;
}

// Find the header row: first row (within the first 6) that contains the
// normalized first column AND at least one other expected column.
// Returns { headerIndex, headerMap: Map<canonicalCol, colIdx> } or null.
function findSapHeaderRow(matrix, columns, aliases) {
  const byNorm = new Map(columns.map((c) => [normSapHeader(c), c]));
  for (const [canon, aliasList] of Object.entries(aliases || {})) {
    for (const alias of aliasList) byNorm.set(normSapHeader(alias), canon);
  }
  for (let i = 0; i < Math.min(matrix.length, 6); i += 1) {
    const row = matrix[i] || [];
    const map = new Map();
    row.forEach((cell, idx) => {
      const canon = byNorm.get(normSapHeader(cell));
      if (canon && !map.has(canon)) map.set(canon, idx);
    });
    if (map.has(columns[0]) && map.size >= 2) return { headerIndex: i, headerMap: map };
  }
  return null;
}

function columnLetter(idx) {
  let out = "";
  let n = idx;
  do {
    out = String.fromCharCode(65 + (n % 26)) + out;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return out;
}

function parseSapDataTable(matrix, config) {
  const found = findSapHeaderRow(matrix, config.columns, config.aliases);
  if (!found) return { ok: false, rows: [], columns: config.columns, message: `Could not find the header row for ${config.id}.` };
  const { headerIndex, headerMap } = found;
  const usedIdx = new Set(headerMap.values());
  const extraMap = new Map();
  if (config.keepExtraColumns) {
    // Extra columns with a real header (e.g. ROUTING's note columns).
    (matrix[headerIndex] || []).forEach((cell, idx) => {
      const text = sapCellText(cell);
      if (text && !usedIdx.has(idx)) extraMap.set(idx, text);
    });
    // Columns whose header is blank but which hold values below.
    for (let r = headerIndex + 1; r < matrix.length; r += 1) {
      const row = matrix[r] || [];
      row.forEach((cell, idx) => {
        if (sapCellText(cell) !== "" && !usedIdx.has(idx) && !extraMap.has(idx)) {
          extraMap.set(idx, `Column ${columnLetter(idx)}`);
        }
      });
    }
  }
  const columns = [...config.columns];
  for (const label of extraMap.values()) if (!columns.includes(label)) columns.push(label);
  const rows = [];
  for (let i = headerIndex + 1; i < matrix.length; i += 1) {
    const raw = matrix[i] || [];
    if (rowIsBlank(raw)) continue;
    const row = {};
    for (const col of config.columns) {
      const idx = headerMap.get(col);
      row[col] = idx === undefined ? "" : sapCellText(raw[idx]);
    }
    for (const [idx, label] of extraMap) row[label] = sapCellText(raw[idx]);
    // A repeated header row inside the sheet (section divider, e.g. yarn
    // count wise gsm repeats its header 11 times) is not a data row.
    if (config.columns.every((c) => row[c] === c)) continue;
    rows.push(row);
  }
  return { ok: true, rows, columns, message: "" };
}

// Yarn Type (old "Filament type"): the original sheet has NO header row
// (row 1 holds a "for example" note, data starts at row 2, positional
// columns Code / Full Name / Example). The current sheet has a real
// header row. Accept both.
function parseSapYarnTypeTable(matrix, config) {
  const found = findSapHeaderRow(matrix, config.columns);
  if (found) return parseSapDataTable(matrix, config);
  const rows = [];
  for (let i = 1; i < matrix.length; i += 1) {
    const raw = matrix[i] || [];
    if (rowIsBlank(raw)) continue;
    rows.push({
      Code: sapCellText(raw[0]),
      "Full Name": sapCellText(raw[1]),
      Example: sapCellText(raw[2]),
    });
  }
  return { ok: true, rows, columns: config.columns, message: "" };
}

// Retained for the guide re-enable path (1.0.28): unused while guides
// are dropped (parseSapAssistantGrids skips guide sheets by name).
function parseSapGuideSheet(matrix) {
  const grid = matrix.map((row) => trimRowEnd(row || []));
  while (grid.length && grid[grid.length - 1].length === 0) grid.pop();
  return { ok: true, grid, message: "" };
}

// sheets: [{ name, aoa }] in workbook order. Returns the parsed dataset:
// { tables: {id: {id, name, kind:"data", columns, rows}}, guides: {id: {id, name, kind:"guide", grid}}, sheetOrder: [ids], meta }
function parseSapAssistantGrids(sheets) {
  const tables = {};
  const guides = {};
  const sheetOrder = [];
  const skipped = [];
  const byId = (id) => SAP_DATA_TABLES.find((c) => c.id === id);
  const pushOrder = (id) => { if (!sheetOrder.includes(id)) sheetOrder.push(id); };

  for (const sheet of sheets) {
    const name = sheet.name;
    const normName = normSapSheetName(name);
    const matrix = sheet.aoa || [];
    if (!matrix.length || !matrix.some((r) => !rowIsBlank(r || []))) { skipped.push(name); continue; }

    // Guides were removed in 1.0.28 (user request): drop the 12 guide
    // sheets BY NAME — they never enter storage, display, seed,
    // template or download, and a later upload cannot re-add them.
    if (SAP_DROPPED_SHEET_NAMES.includes(normName)) { skipped.push(name); continue; }

    const config = SAP_DATA_TABLES.find((c) => c.sheets.includes(normName));
    if (config) {
      const parsed = config.headerless ? parseSapYarnTypeTable(matrix, config) : parseSapDataTable(matrix, config);
      if (!parsed.ok || !parsed.rows.length) { skipped.push(name); continue; }
      tables[config.id] = { id: config.id, name: SAP_SHEET_DISPLAY[config.id], kind: "data", columns: parsed.columns, rows: parsed.rows };
      pushOrder(config.id);
      continue;
    }

    // Unknown sheet: skipped, not kept as a guide — guides were removed
    // in 1.0.28, so no sheet may become a guide. The name is recorded
    // in meta.skippedSheets, so nothing is silently lost.
    skipped.push(name);
  }

  // Serial order is the user's table order, whatever order the sheets
  // appear in the uploaded workbook.
  sheetOrder.sort((a, b) => SAP_DATA_TABLES.findIndex((c) => c.id === a) - SAP_DATA_TABLES.findIndex((c) => c.id === b));

  const meta = {
    sheetCount: sheets.length,
    parsedTables: Object.keys(tables).length,
    parsedGuides: Object.keys(guides).length,
    skippedSheets: skipped,
  };
  if (!Object.values(tables).some((t) => t.rows && t.rows.length)) return { ok: false, message: "No SAP Assistant rows found — check the sheet names and headers. Nothing was changed." };
  return { ok: true, tables, guides, sheetOrder, meta, message: "" };
}

function sapRowEquals(a, b, columns) {
  return columns.every((c) => sapCellText(a[c]) === sapCellText(b[c]));
}

// Guide dedupe key: the row's non-empty cells joined. For NOTE the P–V
// block (cols 16+) is excluded — it lives in the noteYarnPct table, and
// including it would duplicate rows when the user edits the P–V values.
function sapGuideLineKey(row, sheetId) {
  const cells = (sheetId === "note" ? row.slice(0, 15) : row).map((v) => sapCellText(v)).filter((v) => v !== "");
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
  const data = { tables: {}, guides: {}, sheetOrder: [] };
  const src = input && typeof input === "object" ? input : {};
  const srcTables = src.tables || {};
  for (const config of SAP_DATA_TABLES) {
    let table = srcTables[config.id];
    if (!table) {
      const legacyId = Object.keys(SAP_LEGACY_TABLE_IDS).find((k) => SAP_LEGACY_TABLE_IDS[k] === config.id);
      if (legacyId) table = srcTables[legacyId];
    }
    if (!table || !Array.isArray(table.rows)) continue;
    const columns = [...config.columns];
    if (config.keepExtraColumns) {
      for (const col of table.columns || []) if (!columns.includes(col)) columns.push(col);
    }
    data.tables[config.id] = {
      id: config.id,
      name: SAP_SHEET_DISPLAY[config.id],
      kind: "data",
      columns,
      rows: table.rows.map((row) => {
        const out = {};
        for (const col of columns) out[col] = sapCellText(row ? row[col] : "");
        return out;
      }),
    };
    data.sheetOrder.push(config.id);
  }
  return data;
}

function emptySapData() {
  return { tables: {}, guides: {}, sheetOrder: [] };
}

// Merge uploaded data into existing data. Never deletes: a sheet missing
// from the uploaded file leaves the stored data untouched. Rows with a
// blank natural key are skipped and counted. Same file twice → 0 new.
function mergeSapAssistantData(existing, uploaded) {
  const data = normalizeSapAssistantData(existing && typeof existing === "object" ? JSON.parse(JSON.stringify(existing)) : emptySapData());
  const result = { sheets: [], totals: { added: 0, updated: 0, unchanged: 0, skipped: 0 } };
  const note = (entry) => {
    result.sheets.push(entry);
    result.totals.added += entry.added;
    result.totals.updated += entry.updated;
    result.totals.unchanged += entry.unchanged;
    result.totals.skipped += entry.skipped;
  };
  const pushOrder = (id) => { if (!data.sheetOrder.includes(id)) data.sheetOrder.push(id); };

  for (const table of Object.values(uploaded.tables || {})) {
    const config = SAP_DATA_TABLES.find((c) => c.id === table.id);
    const keys = config ? config.keys : [table.columns[0]];
    const entry = { id: table.id, name: table.name, kind: "data", added: 0, updated: 0, unchanged: 0, skipped: 0 };
    const stored = data.tables[table.id];
    if (!stored) {
      const columns = [...table.columns];
      data.tables[table.id] = { id: table.id, name: table.name, kind: "data", columns, rows: [] };
      pushOrder(table.id);
    }
    const target = data.tables[table.id];
    for (const col of table.columns) if (!target.columns.includes(col)) target.columns.push(col);
    const byKey = new Map();
    target.rows.forEach((row, idx) => byKey.set(sapTableKey(row, keys), idx));
    // A key that appears twice in ONE upload (the source file has such
    // duplicates, e.g. Yarn Color) is merged only once: the first occurrence
    // is the authority (full blank-preserving update); later duplicates can
    // only fill a field that is still blank. Plain last-wins would make the
    // merge oscillate — conflicting duplicates flip the stored value on
    // every re-upload — and idempotency breaks.
    const seenThisUpload = new Set();
    for (const row of table.rows) {
      const key = sapTableKey(row, keys);
      if (!key.replace(/‖/g, "").trim()) { entry.skipped += 1; continue; }
      const at = byKey.get(key);
      if (at === undefined) {
        const fresh = {};
        for (const col of target.columns) fresh[col] = sapCellText(row[col]);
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
        const merged = { ...target.rows[at] };
        for (const col of target.columns) {
          const v = sapCellText(row[col]);
          if (v !== "") merged[col] = v;
        }
        if (sapRowEquals(target.rows[at], merged, target.columns)) {
          entry.unchanged += 1;
        } else {
          target.rows[at] = merged;
          entry.updated += 1;
        }
      } else {
        const merged = { ...target.rows[at] };
        let changed = false;
        for (const col of target.columns) {
          const v = sapCellText(row[col]);
          if (v !== "" && target.rows[at][col] === "") { merged[col] = v; changed = true; }
        }
        if (changed) { target.rows[at] = merged; entry.updated += 1; }
        else entry.unchanged += 1;
      }
    }
    note(entry);
  }

  data.sheetOrder.sort((a, b) => SAP_DATA_TABLES.findIndex((c) => c.id === a) - SAP_DATA_TABLES.findIndex((c) => c.id === b));

  for (const guide of Object.values(uploaded.guides || {})) {
    const entry = { id: guide.id, name: guide.name, kind: "guide", added: 0, updated: 0, unchanged: 0, skipped: 0 };
    const stored = data.guides[guide.id];
    if (!stored) {
      data.guides[guide.id] = { id: guide.id, name: guide.name, kind: "guide", grid: [] };
      pushOrder(guide.id);
    }
    const target = data.guides[guide.id];
    // Multiset (count-based) dedupe: identical lines legitimately repeat
    // across different email templates in MAIL ("Dear sir,", "BEST REGARD",
    // "MD:Israil Hossain" ...), so a line is "unchanged" only while an
    // unconsumed stored copy of it remains; surplus copies are appended.
    const counts = new Map();
    for (const r of target.grid) {
      const k = sapGuideLineKey(r, guide.id);
      if (k) counts.set(k, (counts.get(k) || 0) + 1);
    }
    for (const row of guide.grid) {
      if (rowIsBlank(row)) continue;
      const key = sapGuideLineKey(row, guide.id);
      if (!key) continue;
      if ((counts.get(key) || 0) > 0) {
        counts.set(key, counts.get(key) - 1);
        entry.unchanged += 1;
        continue;
      }
      // NOTE: do NOT add the new line to `counts` — a copy appended by this
      // very merge must not be "consumed" by a later occurrence of the same
      // line in the same upload, or repeated lines (MAIL) lose copies.
      target.grid.push(row.map((v) => sapCellText(v)));
      entry.added += 1;
    }
    note(entry);
  }

  return { data, result };
}

// Serialize the dataset back to workbook sheets [{name, aoa}] in display
// order (the user's serial table order).
function buildSapAssistantSheets(input) {
  const data = normalizeSapAssistantData(input);
  const out = [];
  const order = data.sheetOrder;
  for (const id of order) {
    const table = (data.tables || {})[id];
    if (table) {
      const aoa = [table.columns.map((c) => c)];
      for (const row of table.rows) aoa.push(table.columns.map((c) => row[c] ?? ""));
      out.push({ name: SAP_SHEET_DISPLAY[id] || table.name, aoa });
      continue;
    }
    const guide = (data.guides || {})[id];
    if (guide) out.push({ name: guide.name, aoa: guide.grid.map((r) => [...r]) });
  }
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

function sapRowMatches(row, columns, query) {
  const terms = searchTerms(query);
  if (!terms.length) return true;
  return terms.every((term) => columns.some((c) => searchValueMatches(row[c], term)));
}

function sapGuideLineMatches(row, query) {
  const terms = searchTerms(query);
  if (!terms.length) return true;
  return terms.every((term) => row.some((v) => searchValueMatches(v, term)));
}
// SAP-ASSISTANT-ENGINE-END

// Knitting Team engine (1.0.29). SAME logic as manpower-engine-proto.mjs
// and parseManpowerGrids() in web/web-erp.js — keep the three in sync.
// Auto-generated from the proto by extract-manpower-engine-for-main.mjs; do not
// hand-edit this block — edit the proto and re-extract.
// Knitting Team engine (1.0.29). SAME logic as manpower-engine-proto.mjs
// and parseManpowerGrids() in web/web-erp.js — keep the three in sync.
// Auto-generated from the proto by extract-manpower-engine-for-main.mjs; do not
// hand-edit this block — edit the proto and re-extract.
// Knitting Team engine (1.0.29). SAME logic as manpower-engine-proto.mjs
// and parseManpowerGrids() in web/web-erp.js — keep the three in sync.
// Auto-generated from the proto by extract-manpower-engine-for-main.mjs; do not
// hand-edit this block — edit the proto and re-extract.
// Knitting Team engine (1.0.31). SAME logic as manpower-engine-proto.mjs
// and parseManpowerGrids() in web/web-erp.js — keep the three in sync.
// Auto-generated from the proto by extract-manpower-engine-for-main.mjs; do not
// hand-edit this block — edit the proto and re-extract.
// Knitting Team engine (1.0.31). SAME logic as manpower-engine-proto.mjs
// and parseManpowerGrids() in web/web-erp.js — keep the three in sync.
// Auto-generated from the proto by extract-manpower-engine-for-main.mjs; do not
// hand-edit this block — edit the proto and re-extract.
// Knitting Team engine (1.0.31). SAME logic as manpower-engine-proto.mjs
// and parseManpowerGrids() in web/web-erp.js — keep the three in sync.
// Auto-generated from the proto by extract-manpower-engine-for-main.mjs; do not
// hand-edit this block — edit the proto and re-extract.
// Knitting Team engine (1.0.47). SAME logic as manpower-engine-proto.mjs
// and parseManpowerGrids() in web/web-erp.js — keep the three in sync.
// Auto-generated from the proto by extract-manpower-engine-for-main.mjs; do not
// hand-edit this block — edit the proto and re-extract.
// Knitting Team engine (1.0.50). SAME logic as manpower-engine-proto.mjs
// and parseManpowerGrids() in web/web-erp.js — keep the three in sync.
// Auto-generated from the proto by extract-manpower-engine-for-main.mjs; do not
// hand-edit this block — edit the proto and re-extract.
// MANPOWER-ENGINE-START
const MP_HEADER_COLUMNS = [
  "ID", "EMPLOYEE NAME", "DESIGNATION", "DEPARTMENT", "WORK LOCATION",
  "Floor", "Supervisor", "Work Place", "shift", "JOINING DATE",
  "Sellary", "Sellary years", "Phone number",
];

// Header aliases. Keys are the canonical column names from
// MP_HEADER_COLUMNS (the alias loop maps a normalized alias to its
// canonical name — never the other way round).
const MP_HEADER_ALIASES = {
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
  "Photo Updated At": ["PHOTO UPDATED AT"],
};

// Person photo (1.0.102): a small data URL stored in the Knitting Team
// master itself (Photo column), so it travels with LAN + online master
// sync to every user. Renderer resizes to <=256px JPEG; the cap keeps
// the value inside Excel's 32,767-char cell limit. Anything else is
// dropped, never stored.
function validMpPhoto(value) {
  const text = typeof value === "string" ? value.trim() : "";
  return text.length <= 32000 && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(text) ? text : "";
}

// Shift value mapping (normalized lowercase input -> canonical output).
// Anything unlisted is kept as-is (trimmed) so new values stay visible.
const MP_SHIFT_MAP = {
  shift: "Shift",
  "#n/a": "",
  "n/a": "",
  relaver: "Relaver",
  general: "General",
  shifting: "Shifting",
  "a shift": "A shift",
  "c shift": "C shift",
  "b shift fixt": "B Shift Fixed",
  "b shift fixed": "B Shift Fixed",
};

function mpCellText(value) {
  if (value === null || value === undefined) return "";
  if (value instanceof Date) {
    const d = String(value.getDate()).padStart(2, "0");
    const m = String(value.getMonth() + 1).padStart(2, "0");
    return `${d}.${m}.${value.getFullYear()}`;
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
// attached people to the wrong supervisor (e.g. 'Mizanur Rahman' is
// NOT 'Md. Mizanur Rahman', and three similar names made it ambiguous).
// A J value that matches nobody is shown as plain text, never linked.

function cleanMpShift(value) {
  const raw = mpCellText(value);
  if (!raw) return "";
  if (raw === "B Shift") return "B Shift"; // capital S in user file = fixed B, never rotates
  if (raw.toLowerCase() === "b shift") return "B shift"; // rotating A/B/C group
  const mapped = MP_SHIFT_MAP[raw.toLowerCase()];
  return mapped !== undefined ? mapped : raw;
}
// Shift rotation (user 2026-12-24, direction corrected same night): the
// Excel SHIFT column is the shift from 1 January 2027. A/B/C rotate
// A->C->B->A on the 1st, 8th, 16th and
// 24th of every month (next change 1st of next month). General, fixed
// B ("B Shift" / "B Shift Fixed"), Relaver and Shifting never change.
// Dates before 2027-01-01 count backwards the same way, so today shows
// today's real shift automatically.
function mpShiftPeriod(date) {
  const d = date instanceof Date ? date : new Date(date || Date.now());
  const bucket = d.getDate() < 8 ? 0 : d.getDate() < 16 ? 1 : d.getDate() < 24 ? 2 : 3;
  return (d.getFullYear() * 12 + d.getMonth()) * 4 + bucket;
}
function mpCurrentShift(baseShift, date) {
  const base = cleanMpShift(baseShift);
  const m = base.match(/^([ABC]) shift$/);
  if (!m) return base;
  const letters = ["A", "C", "B"];
  const diff = mpShiftPeriod(date) - mpShiftPeriod(new Date(2027, 0, 1));
  return letters[(((letters.indexOf(m[1]) + diff) % 3) + 3) % 3] + " shift";
}
function mpNextShiftChange(date) {
  const d = date instanceof Date ? new Date(date) : new Date(date || Date.now());
  const day = d.getDate();
  const next = day < 8 ? new Date(d.getFullYear(), d.getMonth(), 8)
    : day < 16 ? new Date(d.getFullYear(), d.getMonth(), 16)
    : day < 24 ? new Date(d.getFullYear(), d.getMonth(), 24)
    : new Date(d.getFullYear(), d.getMonth() + 1, 1);
  return next.getFullYear() + "-" + String(next.getMonth() + 1).padStart(2, "0") + "-" + String(next.getDate()).padStart(2, "0");
}
function mpWithCurrentShift(row, date) {
  if (!row) return row;
  const copy = Object.assign({}, row);
  copy.baseShift = cleanMpShift(row.baseShift || row.shift);
  copy.shift = mpCurrentShift(copy.baseShift, date);
  copy.nextShiftChange = /^[ABC] shift$/.test(copy.baseShift) ? mpNextShiftChange(date) : "";
  copy.offDay = mpCleanOffDay(row.offDay);
  const duty = mpTodayDuty(copy, date);
  copy.todayDutyKey = duty.key; copy.todayDutyLabel = duty.label; copy.todayWeekday = duty.today;
  return copy;
}

const MP_WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
function mpOffDayList(value) {
  return mpCellText(value).split(/[,/&+]|\band\b/i).map((v) => {
    const t = v.trim().toLowerCase();
    return MP_WEEKDAYS.find((d) => d.toLowerCase() === t || d.slice(0, 3).toLowerCase() === t) || "";
  }).filter(Boolean);
}
function mpCleanOffDay(value) {
  const list = mpOffDayList(value);
  return list.length ? [...new Set(list)].join(", ") : mpCellText(value);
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
  const v = String((row && row.floorAll) || "").trim();
  if (v) return v;
  const f = String((row && row.floor) || "").trim();
  return f === "Unit-1" ? "Floor 1" : f === "Unit-2" ? "Floor 2" : f === "Unit-3" ? "Floor 3" : /^flat/i.test(f) ? "COLLAR" : "";
}


function mpTodayShiftCategory(baseShift, date) {
  const cur = mpCurrentShift(baseShift, date);
  if (cur === "B Shift" || cur === "B Shift Fixed") return "Fixed B";
  return cur || "No shift";
}
function mpFloorAllLabel(row) {
  const fa = mpFloorAllOf(row);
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
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    const shifted = new Date(value.getTime() + 12 * 60 * 60 * 1000);
    const y = shifted.getFullYear();
    const m = String(shifted.getMonth() + 1).padStart(2, "0");
    const d = String(shifted.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }
  // A NUMBER is an Excel serial (e.g. 39212 = 2007-05-10): convert
  // arithmetically to a UTC date. 25569 = days from 1899-12-30 (the
  // Excel epoch, including the phantom 1900-02-29) to 1970-01-01.
  // Timezone-free. The range guard keeps non-date numbers on the text
  // path (joining serials here are ~37000–46000).
  if (typeof value === "number" && Number.isFinite(value) && value >= 20000 && value < 100000) {
    const day = new Date(Math.round((value - 25569) * 86400 * 1000));
    const y = day.getUTCFullYear();
    const m = String(day.getUTCMonth() + 1).padStart(2, "0");
    const d = String(day.getUTCDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }
  const text = mpCellText(value);
  if (!text) return "";
  // Already YYYY-MM-DD, or DD.MM.YYYY / DD/MM/YYYY.
  const iso = text.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const dmy = text.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/);
  if (dmy) return `${dmy[3]}-${dmy[2].padStart(2, "0")}-${dmy[1].padStart(2, "0")}`;
  // "10-May-07" / "2-May-19" (the file's cells format dates this way when
  // read with raw: false): 2-digit years pivot at 70 (joining years here
  // are 2002-2026, so 02-26 land in the 2000s).
  const mon = text.match(/^(\d{1,2})-([A-Za-z]{3,9})-(\d{2,4})$/);
  if (mon) {
    const months = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
    const m = months[mon[2].slice(0, 3).toLowerCase()];
    if (m) {
      let y = Number(mon[3]);
      if (y < 100) y += y < 70 ? 2000 : 1900;
      return `${y}-${String(m).padStart(2, "0")}-${mon[1].padStart(2, "0")}`;
    }
  }
  return text;
}

function mpSalaryNumber(value) {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "number" && Number.isFinite(value)) return value;
  const n = Number(String(value).replace(/[^0-9.]/g, ""));
  return Number.isFinite(n) && String(value).replace(/[^0-9]/g, "") !== "" ? n : null;
}

// The salary year: the first 4-digit year in the cell ("2026", 2026).
// Anything else (blank, "5 years") is not a year.
function mpSalaryYear(value) {
  const m = mpCellText(value).match(/(\d{4})/);
  return m ? m[1] : "";
}

// Latest year in a salaryByYear map ("" when there is no salary).
function latestManpowerSalaryYear(salaryByYear) {
  const years = Object.keys(salaryByYear || {}).filter((y) => /^\d{4}$/.test(y)).sort();
  return years.length ? years[years.length - 1] : "";
}

// Sorted unique salary years across rows (["2026"], later ["2026","2027"]).
function manpowerSalaryYears(rows) {
  const years = new Set();
  for (const r of rows || []) {
    for (const y of Object.keys(r?.salaryByYear || {})) if (/^\d{4}$/.test(y)) years.add(y);
  }
  return [...years].sort();
}

// Find the header row: first row (within the first 6) that contains
// "EMPLOYEE NAME" and "ID". Returns { headerIndex, headerMap,
// salaryYearColumns } or null. G ("Section") and I ("Group") have NO
// header in the file: they are the columns right after WORK LOCATION and
// right after Floor. salaryYearColumns maps a year ("2026") to the index
// of a "Salary YYYY" header (ZBOM-managed masters); the user's original
// file has none — its year comes from column O ("Sellary years").
function findManpowerHeaderRow(matrix) {
  const byNorm = new Map(MP_HEADER_COLUMNS.map((c) => [normMpHeader(c), c]));
  for (const [canon, aliases] of Object.entries(MP_HEADER_ALIASES)) {
    for (const alias of aliases) byNorm.set(normMpHeader(alias), canon);
  }
  for (let i = 0; i < Math.min(matrix.length, 6); i += 1) {
    const row = matrix[i] || [];
    const map = new Map();
    const salaryYearColumns = new Map();
    row.forEach((cell, idx) => {
      const canon = byNorm.get(normMpHeader(cell));
      if (canon && !map.has(canon)) map.set(canon, idx);
      const yearMatch = normMpHeader(cell).match(/^SALARY(\d{4})$/);
      if (yearMatch && !salaryYearColumns.has(yearMatch[1])) salaryYearColumns.set(yearMatch[1], idx);
    });
    if (map.has("EMPLOYEE NAME") && map.has("ID") && map.size >= 4) {
      return { headerIndex: i, headerMap: map, salaryYearColumns };
    }
  }
  return null;
}

function mpRowFromCells(cells, headerMap, salaryYearColumns, defaultYear) {
  const at = (canon) => {
    const idx = headerMap.get(canon);
    return idx === undefined ? "" : mpCellText(cells[idx]);
  };
  const workLocationIdx = headerMap.get("WORK LOCATION");
  const floorIdx = headerMap.get("Floor");
  // Column G is "Serial" (1.0.103; old files had no header / "Section")
  // and column I is "Group": prefer the named header, fall back to the
  // old positional columns (right after WORK LOCATION / Floor).
  // Column G is "Team Head" in 01-Knitting_Team.xlsx (1.0.113): when
  // that header is present there is no Serial column, and the merge
  // must not erase stored Serials — so serial is only set when a
  // Serial/Section column (or the old positional layout) exists.
  const hasTeamHeadCol = headerMap.has("Team Head");
  const serial = headerMap.has("Serial") ? at("Serial")
    : hasTeamHeadCol ? undefined
    : workLocationIdx !== undefined && cells[workLocationIdx + 1] !== undefined
      ? mpCellText(cells[workLocationIdx + 1]) : "";
  const teamHead = hasTeamHeadCol
    ? /team\s*head|head of department|^head$|^yes$|^true$|^1$/i.test(at("Team Head")) : undefined;
  const section = serial;
  const group = headerMap.has("Group") ? at("Group")
    : floorIdx !== undefined && cells[floorIdx + 1] !== undefined
      ? mpCellText(cells[floorIdx + 1]) : "";
  const supervisorRaw = at("Supervisor");
  const supervisor = supervisorRaw === "0" || supervisorRaw.toUpperCase() === "#N/A" ? "" : supervisorRaw;
  // Salary, per year (1.0.30). A "Salary YYYY" column gives that year's
  // amount directly. Otherwise the legacy columns: N ("Sellary") is the
  // amount and O ("Sellary years") is its year; a row with an amount but
  // a blank/invalid year takes the file's modal year (defaultYear).
  const salaryByYear = {};
  const addSalary = (year, value) => {
    const amount = mpSalaryNumber(value);
    const y = mpSalaryYear(year);
    if (amount !== null && y) salaryByYear[y] = amount;
  };
  for (const [year, idx] of salaryYearColumns || []) addSalary(year, cells[idx]);
  const legacySalary = mpSalaryNumber(cells[headerMap.get("Sellary")]);
  if (legacySalary !== null) {
    const year = mpSalaryYear(at("Sellary years")) || defaultYear || "2026";
    if (!salaryByYear[year]) salaryByYear[year] = legacySalary;
  }
  const latestYear = latestManpowerSalaryYear(salaryByYear);
  return {
    id: at("ID"),
    name: at("EMPLOYEE NAME"),
    designation: at("DESIGNATION"),
    // User file spells it "Circullar Knitting" (1.0.104): normalize to
    // the canonical "Knitting" so cards/filters keep matching.
    department: /circu+l+ar knitting/i.test(at("DEPARTMENT")) ? "Knitting" : at("DEPARTMENT"),
    workLocation: at("WORK LOCATION"),
    ...(serial !== undefined ? { serial } : {}),
    ...(teamHead !== undefined ? { teamHead } : {}),
    section: serial || "",
    floor: at("Floor"), floorAll: at("FloorAll"),
    group,
    supervisor,
    workPlace: at("Work Place"),
    shift: cleanMpShift(at("shift")),
    joiningDate: mpJoiningDate(cells[headerMap.get("JOINING DATE")]),
    qualification: at("Qualification"),
    dateOfBirth: mpJoiningDate(cells[headerMap.get("DATE OF BIRTH")]),
    salary: latestYear ? salaryByYear[latestYear] : null,
    salaryYears: latestYear,
    salaryByYear,
    phone: at("Phone number"),
    ipNumber: at("IP Number"),
    email: at("Email"),
    jobDescription: at("Job Description"),
    sop: at("SOP"),
    // Photo key exists ONLY when the file has a Photo column: a blank
    // cell in a ZBOM master means "photo removed" (merge erases), while
    // an old upload without the column must never erase photos.
    ...(headerMap.has("Off Day") ? { offDay: mpCleanOffDay(at("Off Day")) } : {}),
    ...(headerMap.has("Photo") ? { photo: validMpPhoto(at("Photo")), photoUpdatedAt: at("Photo Updated At") || "" } : {}),
  };
}

// Parse one or more sheets (grids: [{ name, aoa }]). Uses the first sheet
// whose first 6 rows contain the manpower header. Rows with a blank ID
// are skipped and counted.
function parseManpowerGrids(grids) {
  const list = Array.isArray(grids) ? grids : [];
  let found = null;
  for (const sheet of list) {
    const matrix = Array.isArray(sheet?.aoa) ? sheet.aoa : [];
    const header = findManpowerHeaderRow(matrix);
    if (header) { found = { name: sheet.name, matrix, header }; break; }
  }
  if (!found) {
    return { ok: false, message: "No manpower table found. The file needs the columns ID, EMPLOYEE NAME, DESIGNATION, DEPARTMENT and WORK LOCATION.", rows: [], meta: {} };
  }
  const { matrix, header } = found;
  // The salary year for rows whose O cell is blank: the file's modal
  // valid year (2026 in the file the user gave — 570 of 573 rows carry
  // it). A future file whose rows mostly say 2027 defaults its blank
  // rows to 2027 the same way, so a 2027 salary can never be misfiled
  // as 2026.
  const yearIdx = header.headerMap.get("Sellary years");
  const yearCounts = {};
  if (yearIdx !== undefined) {
    for (let i = header.headerIndex + 1; i < matrix.length; i += 1) {
      const y = mpSalaryYear((matrix[i] || [])[yearIdx]);
      if (y) yearCounts[y] = (yearCounts[y] || 0) + 1;
    }
  }
  const defaultYear = Object.entries(yearCounts).sort((a, b) => b[1] - a[1] || b[0].localeCompare(a[0]))[0]?.[0] || "2026";
  // Floor/ALL column (user file column W) has a BLANK header, so it
  // cannot be found by header name — and columns may be shuffled
  // (user 2026-12-26: header exact, column order may change), so its
  // old fixed position must not be trusted either. Identify it by its
  // values instead: an unmapped column whose non-blank cells are
  // (almost) all ALL / Floor 1-3 / COLLAR.
  if (!header.headerMap.has("FloorAll")) {
    const mapped = new Set(header.headerMap.values());
    const headerRow = matrix[header.headerIndex] || [];
    let bestIdx = -1, bestMatches = 0;
    for (let c = 0; c < headerRow.length; c += 1) {
      if (mapped.has(c) || mpCellText(headerRow[c])) continue;
      let matches = 0, nonBlank = 0;
      for (let i = header.headerIndex + 1; i < matrix.length; i += 1) {
        const v = mpCellText((matrix[i] || [])[c]);
        if (!v) continue;
        nonBlank += 1;
        if (/^(ALL|Floor [123]|COLLAR)$/i.test(v)) matches += 1;
      }
      if (matches >= 10 && matches >= nonBlank * 0.8 && matches > bestMatches) { bestIdx = c; bestMatches = matches; }
    }
    if (bestIdx >= 0) header.headerMap.set("FloorAll", bestIdx);
  }
  const rows = [];
  let skipped = 0;
  for (let i = header.headerIndex + 1; i < matrix.length; i += 1) {
    const cells = matrix[i] || [];
    if (!cells.some((v) => mpCellText(v) !== "")) continue;
    const person = mpRowFromCells(cells, header.headerMap, header.salaryYearColumns, defaultYear);
    if (!person.name) { skipped += 1; continue; } // ID may be pending (e.g. new Department Head 2026-12-21)
    if (!person.department) person.department = /^flat/i.test(person.floor) ? "Flat Knitting" : "Knitting";
    person.sl = rows.length + 1;
    rows.push(person);
  }
  return {
    ok: true,
    rows,
    meta: { sheetName: found.name, rowCount: rows.length, skippedRows: skipped },
  };
}

function emptyManpowerData() {
  return { rows: [], meta: { sourceFile: null, updatedAt: null } };
}

function mpPersonKey(person) {
  const id = normMpText(person?.id);
  if (id) return id;
  const name = normMpText(person?.name);
  return name ? "name:" + name : "";
}

function mpFieldChanged(oldValue, newValue) {
  return normMpText(oldValue) !== normMpText(newValue);
}

// Merge: key = ID (normalized). A blank incoming value never erases an
// existing value (including salary and empty SOP) — EXCEPT the supervisor
// (column J), which is wholesale-replaced from the incoming file: the
// file's J is authoritative, and a blank J means "no supervisor" (1.0.44).
// Salary merges PER YEAR: an incoming year value overwrites that year
// only; a missing year never erases an existing year. Counts added /
// updated / unchanged / skipped (blank-ID rows).
function mergeManpowerData(existing, uploaded) {
  const base = existing && Array.isArray(existing.rows) ? existing.rows : [];
  // Copy rows WITHOUT materializing an empty salaryByYear: a row with no
  // salary years carries no salary keys at all. (The web seed stores rows
  // that way — salary stripped at build time — and the web contract is
  // "salary never included anywhere", so the merged session must not
  // grow empty salary fields either.)
  const rows = base.map((r) => {
    const copy = { ...r };
    const years = { ...(r.salaryByYear || {}) };
    if (Object.keys(years).length) copy.salaryByYear = years;
    else delete copy.salaryByYear;
    return copy;
  });
  const byKey = new Map(rows.map((r) => [mpPersonKey(r), r]));
  const totals = { added: 0, updated: 0, unchanged: 0, skipped: 0 };
  const fields = ["name", "designation", "department", "workLocation", "floor", "floorAll", "group", "workPlace", "shift", "joiningDate", "qualification", "dateOfBirth", "offDay", "phone", "ipNumber", "email", "jobDescription", "sop"];
  for (const incoming of (uploaded?.rows || [])) {
    const key = mpPersonKey(incoming);
    if (!key) { totals.skipped += 1; continue; }
    const current = byKey.get(key);
    if (!current) {
      const years = { ...(incoming.salaryByYear || {}) };
      const person = { ...incoming, sl: rows.length + 1 };
      if ("photo" in person) person.photo = validMpPhoto(person.photo);
      if (Object.keys(years).length) person.salaryByYear = years;
      else delete person.salaryByYear;
      rows.push(person);
      byKey.set(key, person);
      totals.added += 1;
      continue;
    }
    let changed = false;
    // Supervisor (column J) is authoritative and wholesale-replaced,
    // INCLUDING blank incoming (blank J = no supervisor). Every other
    // field below keeps "blank never erases".
    if ((current.supervisor || "") !== (incoming.supervisor || "")) {
      current.supervisor = incoming.supervisor || "";
      changed = true;
    }
    // Serial (column G, 1.0.104) is ordering-only and the latest upload
    // wins wholesale, blank included: removing a Serial in the file
    // moves the person after the Serial rows. File order (sl) also
    // follows the latest upload for ties within one Serial.
    if (Object.prototype.hasOwnProperty.call(incoming, "serial")) {
      const nextSerial = incoming.serial || "";
      if ((current.serial || "") !== nextSerial) { current.serial = nextSerial; current.section = nextSerial; changed = true; }
    }
    if (Object.prototype.hasOwnProperty.call(incoming, "teamHead")) {
      const nextHead = !!incoming.teamHead;
      if (!!current.teamHead !== nextHead) { current.teamHead = nextHead; changed = true; }
    }
    if (Number.isFinite(Number(incoming.sl)) && Number(incoming.sl) > 0) current.sl = Number(incoming.sl);
    for (const field of fields) {
      const next = incoming[field];
      if (next === "" || next === null || next === undefined) continue;
      if (mpFieldChanged(current[field], next)) { current[field] = next; changed = true; }
    }
    // Photo (1.0.102; timestamp 1.0.107): explicit key replaces
    // wholesale, blank included (removal propagates); absent key
    // leaves the photo untouched. When BOTH sides carry a
    // photoUpdatedAt, the newer change wins (profile <-> Knitting Team
    // last-change-wins), so an older master copy cannot resurrect
    // a photo that was changed later elsewhere.
    if (Object.prototype.hasOwnProperty.call(incoming, "photo")) {
      const nextPhoto = validMpPhoto(incoming.photo);
      const nextTs = String(incoming.photoUpdatedAt || "");
      const curTs = String(current.photoUpdatedAt || "");
      if (!nextTs || !curTs || nextTs >= curTs) {
        if ((current.photo || "") !== nextPhoto) { current.photo = nextPhoto; changed = true; }
        if (nextTs && curTs !== nextTs) { current.photoUpdatedAt = nextTs; changed = true; }
      }
    }
    const incomingYears = incoming.salaryByYear && typeof incoming.salaryByYear === "object" ? incoming.salaryByYear : {};
    for (const [year, next] of Object.entries(incomingYears)) {
      if (next === null || next === undefined || next === "") continue;
      if (!current.salaryByYear || typeof current.salaryByYear !== "object") current.salaryByYear = {};
      if (current.salaryByYear[year] !== next) { current.salaryByYear[year] = next; changed = true; }
    }
    // Legacy plain-salary rows (no salaryByYear — only from very old
    // callers): tag with the row's own year when it has one; a year-less
    // value never touches a dated salary.
    if (Object.keys(incomingYears).length === 0 && incoming.salary !== null && incoming.salary !== undefined && incoming.salary !== "") {
      const y = mpSalaryYear(incoming.salaryYears);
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
    const latest = latestManpowerSalaryYear(current.salaryByYear);
    const derivedSalary = latest ? current.salaryByYear[latest] : null;
    if ((current.salary ?? null) !== derivedSalary) { current.salary = derivedSalary; changed = true; }
    if ((current.salaryYears || "") !== latest) { current.salaryYears = latest; changed = true; }
    totals[changed ? "updated" : "unchanged"] += 1;
  }
  return { data: { rows, meta: existing?.meta || emptyManpowerData().meta }, result: { totals } };
}

// The aggregate key for people with no supervisor (blank J): the
// Supervisor-wise box shows it as a row ("No supervisor", 213) that
// scopes to those people; the filter matches it to a blank supervisor.
const MP_NO_SUPERVISOR = "No supervisor";
const MP_NO_GROUP = "No group";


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
const MP_GROUP_ORDER = [
  "Head of Department",
  "Head of East Jamirdia",
  "Knitting Production Planning",
  "SAP Fabric Code Team",
  "Fabric Code Team",
  "Sample & Development",
  "SubContact",
  "Subcontract",
];
function mpGroupNorm(key) {
  return String(key ?? "").toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9]+/g, " ").trim().replace(/\s+/g, " ");
}
// "Knitting Production Planning" is group #3 (user 2026-12-14).
// Faisal's Excel group/work place reads "Knitting and Collar
// Production Planning" (also written with "&") — same group, shown
// under the #3 display name everywhere in Group-wise.
function mpGroupDisplay(key) {
  const norm = mpGroupNorm(key);
  if (norm === "knitting production planning" ||
      norm === "knitting and collar production planning" ||
      norm === "knitting collar production planning") {
    return "Knitting Production Planning";
  }
  return String(key ?? "").trim();
}
// Bundled group (1.0.106, user Excel 2026-12-14): Faisal Reza
// Shahajahan (31003612) is in "Knitting & Collar Production
// Planning" in the Excel (Group col I and Work Place col K), but the
// live master had not been Upload & Merged yet, so he did not appear
// under the group. Fill only when the master group is blank; the
// latest uploaded file always wins.
const MP_BUNDLED_GROUPS = { "31003612": "Knitting & Collar Production Planning" };
function mpEffectiveGroup(row) {
  const g = String(row?.group ?? "").trim();
  return g || MP_BUNDLED_GROUPS[String(row?.id ?? "")] || "";
}
function mpGroupRank(key) {
  const norm = mpGroupNorm(key);
  const idx = MP_GROUP_ORDER.findIndex((g) => mpGroupNorm(g) === norm);
  if (idx >= 0) return idx;
  if (norm === "m c operator" || norm === "mc operator" || norm === "machine operator") return 1000;
  return 100;
}
function sortManpowerGroups(groups) {
  return [...groups].sort((a, b) =>
    mpGroupRank(a.key) - mpGroupRank(b.key) ||
    b.rows - a.rows ||
    (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
}

// Designation-wise order (1.0.105, user 2026-12-14): seniority order,
// most senior at top, most junior at bottom — AGM, Sr. Manager,
// Deputy Manager, Sr. Executive-I/II, Executive-I/II/III, Production
// Officer, Asst. Production Officer, TO, ATO, Sr. Supervisor,
// Supervisor, Asst. Supervisor, Fitters, Sr. Operator, Operator,
// Jr. Operator, Helper last. Unknown designations sit between the
// officer and supervisor blocks (rank 250) so a new title is visible,
// never buried. Names matched case/spacing/punctuation-insensitively.
const MP_DESIGNATION_RANK = {"chief executive officer": 10, "ceo": 10, "managing director": 20, "director": 30, "general manager": 40, "gm": 40, "assistant general manager": 50, "agm": 50, "senior manager": 60, "sr manager": 60, "manager": 70, "deputy manager": 80, "assistant manager": 90, "asst manager": 90, "senior executive i": 100, "sr executive i": 100, "senior executive 1": 100, "sr executive 1": 100, "senior executive ii": 110, "sr executive ii": 110, "senior executive 2": 110, "sr executive 2": 110, "senior executive iii": 120, "sr executive iii": 120, "senior executive 3": 120, "sr executive 3": 120, "executive i": 130, "executive 1": 130, "executive ii": 140, "executive 2": 140, "executive iii": 150, "executive 3": 150, "production officer": 160, "po": 160, "assistant production officer": 170, "asst production officer": 170, "technical officer": 180, "to": 180, "assistant technical officer": 190, "ato": 190, "senior supervisor": 300, "sr supervisor": 300, "supervisor": 310, "assistant supervisor": 320, "asst supervisor": 320, "senior knitting fitter": 330, "sr knitting fitter": 330, "knitting fitter": 340, "senior fitter": 350, "sr fitter": 350, "fitter": 360, "junior fitter": 370, "jr fitter": 370, "senior operator": 380, "sr operator": 380, "operator": 390, "knitting operator": 395, "junior operator": 400, "jr operator": 400, "helper": 410};
function mpDesignationRank(key) {
  const rank = MP_DESIGNATION_RANK[mpGroupNorm(key)];
  return rank == null ? 250 : rank;
}
function sortManpowerDesignations(groups) {
  return [...groups].sort((a, b) =>
    mpDesignationRank(a.key) - mpDesignationRank(b.key) ||
    b.rows - a.rows ||
    (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
}

// Serial-wise order (1.0.103, column G): people WITH a Serial come
// first in natural order (1, 2, 10A, 20A, 40A, 90A ...), people with
// a blank Serial after them; ties keep file order (sl). Serial falls
// back to the legacy section value for rows stored before 1.0.103.
function mpSerialOf(row) {
  return String(row?.serial ?? row?.section ?? "").trim();
}
function sortManpowerBySerial(rows) {
  return [...(Array.isArray(rows) ? rows : [])].sort((a, b) => {
    const sa = mpSerialOf(a), sb = mpSerialOf(b);
    if (!!sa !== !!sb) return sa ? -1 : 1;
    if (sa && sb) {
      const c = mpNaturalCompare(sa.toUpperCase(), sb.toUpperCase());
      if (c) return c;
    }
    return (a.sl || 0) - (b.sl || 0);
  });
}

// Natural sort for floor names: "Unit-1" < "Unit-2" < "Unit-3"
// (plain string sort would put "Unit-10" before "Unit-2").
function mpNaturalCompare(a, b) {
  const pa = String(a ?? "").split(/(\d+)/);
  const pb = String(b ?? "").split(/(\d+)/);
  for (let i = 0; i < Math.max(pa.length, pb.length); i += 1) {
    const x = pa[i] ?? "";
    const y = pb[i] ?? "";
    if (x === y) continue;
    const nx = Number(x);
    const ny = Number(y);
    if (x !== "" && y !== "" && Number.isFinite(nx) && Number.isFinite(ny)) return nx - ny;
    return x < y ? -1 : 1;
  }
  return 0;
}

// Floor-wise tree for the dashboard picker (1.0.47): two top-level
// departments — Knitting (Circular knitting) first, Flat Knitting
// second (user order 2026-12-10), anything else after by rows desc —
// each with its floors nested underneath, floors in natural order.
// Built from the data (never hardcoded), so a new floor or a new
// department appears automatically. Shape: [{ department (display),
// rows, floors: [{ key (display), rows }] }].
function mpFloorKeyNorm(r) { var f = ((r && r.floor) || "").trim(); return /^flat/i.test(f) ? "Flat Knitting" : (f || "Unclassified"); }
function mpDeptKeyNorm(r) { var d = ((r && r.department) || "").trim(); if (/^flat/i.test(d) || mpFloorKeyNorm(r) === "Flat Knitting") return "Flat Knitting"; return d || "Unclassified"; }
function manpowerDepartmentFloors(rows) {
  const list = Array.isArray(rows) ? rows : [];
  const deptKey = mpDeptKeyNorm;
  const floorKey = mpFloorKeyNorm;
  const rank = (key) => (key === "Knitting" ? 0 : key === "Flat Knitting" ? 1 : 2);
  const deptCounts = new Map();
  for (const r of list) {
    const k = deptKey(r);
    deptCounts.set(k, (deptCounts.get(k) || 0) + 1);
  }
  const depts = [...deptCounts.entries()]
    .map(([key, rows]) => ({ key, rows }))
    .sort((a, b) => rank(a.key) - rank(b.key) || b.rows - a.rows);
  return depts.map((d) => {
    const floors = new Map();
    for (const r of list) {
      if (deptKey(r) !== d.key) continue;
      const k = floorKey(r);
      floors.set(k, (floors.get(k) || 0) + 1);
    }
    return {
      department: d.key,
      rows: d.rows,
      floors: [...floors.entries()]
        .map(([key, rows]) => ({ key, rows }))
        .sort((a, b) => mpNaturalCompare(a.key, b.key)),
    };
  });
}

// Cards + filter groupings. Each group: { key, rows } sorted by rows desc.
// The top cards and ALL boxes (Floor-wise tree, Designation-wise,
// Supervisor-wise) are ALWAYS global (all people) — the boxes are scope
// pickers, only the people list below changes. With a scope
// { department, floor, designation, supervisor, shift } (1.0.47
// dashboard clicks), scopeTotal is the scoped people count and scope
// echoes the scope; without a scope scopeTotal is the total and scope
// is null.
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
const MP_TEAM_ORDER = ["SAP Fabric Code Team", "Sample & Development", "Subcontract", "Excel Order Sheet", "Yarn Dyed", "Knitting SOP & Job Card", "Technical", "Yarn Packaging & delivery", "SAP Delivery", "Delivery", "Yarn Allocation", "Reconing & Barcode Machine", "Office"];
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
  const list = Array.isArray(rows) ? rows : [];
  const s = scope || {};
  const hasScope = !!(s.department || s.floor || s.floorTeam || s.floorAll || s.designation || s.supervisor || s.shift || s.group || s.workLocation || s.todayDuty || s.offDay);
  const scoped = hasScope
    ? filterManpowerPeople(list, { query: "", department: s.department || "", floor: s.floor || "", floorTeam: s.floorTeam || "", floorAll: s.floorAll || "", designation: s.designation || "", supervisor: s.supervisor || "", shift: s.shift || "", group: s.group || "", workLocation: s.workLocation || "", todayDuty: s.todayDuty || "", offDay: s.offDay || "" })
    : list;
  const group = (keyOf) => {
    const map = new Map();
    for (const row of list) {
      const key = String(keyOf(row) ?? "").trim() || "Unclassified";
      const entry = map.get(key) || { key, rows: 0 };
      entry.rows += 1;
      map.set(key, entry);
    }
    return [...map.values()].sort((a, b) => b.rows - a.rows || (a.key < b.key ? -1 : 1));
  };
  const byJoiningYear = group((r) => (r.joiningDate || "").slice(0, 4) || "Unknown");
  // Department counts for the summary cards (1.0.50, like Machine
  // Profile's agg.circular / agg.flat): Knitting = Circular Knitting.
  const shiftOrder = ["General", "A shift", "B shift", "C shift", "Fixed B", "Shifting", "Relaver"];
  const byTodayShift = group((r) => mpTodayShiftCategory(r.shift))
    .sort((a, b) => { const ia = shiftOrder.indexOf(a.key), ib = shiftOrder.indexOf(b.key); return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || b.rows - a.rows || (a.key < b.key ? -1 : 1); });
  const floorAllOrder = ["Unit-1", "Unit-2", "Unit-3", "Flat Knitting", "ALL"];
  const byFloorAll = group((r) => mpFloorAllLabel(r))
    .sort((a, b) => { const ia = floorAllOrder.indexOf(a.key), ib = floorAllOrder.indexOf(b.key); return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || b.rows - a.rows || (a.key < b.key ? -1 : 1); });
  let circular = 0, flat = 0;
  for (const r of list) {
    const d = mpDeptKeyNorm(r);
    if (d === "Knitting") circular += 1;
    else if (d === "Flat Knitting") flat += 1;
  }
  return {
    total: list.length,
    circular,
    flat,
    scopeTotal: scoped.length,
    scope: hasScope ? { department: s.department || "", floor: s.floor || "", floorTeam: s.floorTeam || "", floorAll: s.floorAll || "", designation: s.designation || "", supervisor: s.supervisor || "", shift: s.shift || "", group: s.group || "", workLocation: s.workLocation || "", todayDuty: s.todayDuty || "", offDay: s.offDay || "" } : null,
    byTodayDuty: ["duty", "off", "not-set"].map((key) => ({ key, rows: list.filter((r) => mpTodayDuty(r).key === key).length })),
    byOffDay: group((r) => mpCleanOffDay(r.offDay) || "Not set"),
    byFloor: group((r) => mpFloorKeyNorm(r)),
    byFloorAll,
    byShift: byTodayShift,
    byTodayShift,
    byDesignation: sortManpowerDesignations(group((r) => r.designation)),
    byGroup: sortManpowerGroups(group((r) => mpGroupDisplay(mpEffectiveGroup(r)) || MP_NO_GROUP)),
    bySupervisor: group((r) => r.supervisor || MP_NO_SUPERVISOR),
    byJoiningYear,
    bySection: group((r) => r.section),
    byDepartmentFloor: manpowerDepartmentFloors(list),
    byWorkLocation: group((r) => r.workLocation),
    byDepartment: group((r) => mpDeptKeyNorm(r)),
    directory: manpowerDirectory(list),
  };
}

// Resolve each person's supervisor to an employee ID in the file, by
// EXACT name match only (1.0.44): the J value, trimmed, must equal an
// employee's name exactly. Self-supervisors (J == own name — the
// Technical Masters) resolve to null: they head their group, they are
// not their own team. A J value that matches nobody resolves to null
// and is shown as plain text. Duplicate names (3 J names match 2+
// employees) resolve to the FIRST by file order (Sl) — the pre-existing
// deterministic rule; flagged for the user, never guessed.
// Returns { [personId]: supervisorId | null }.
function resolveManpowerSupervisors(rows) {
  const list = Array.isArray(rows) ? rows : [];
  const byName = new Map();
  for (const person of list) {
    const key = (person.name || "").trim();
    if (key && !byName.has(key)) byName.set(key, person.id);
  }
  const resolved = {};
  for (const person of list) {
    const sup = (person.supervisor || "").trim();
    if (!sup) { resolved[person.id] = null; continue; }
    if (sup === (person.name || "").trim()) { resolved[person.id] = null; continue; }
    resolved[person.id] = byName.get(sup) ?? null;
  }
  return resolved;
}

// Supervisor name -> employee ID for the Supervisor-wise box (1.0.47):
// a row's name is a link to the supervisor's detail when the J value
// resolves to a person (exact match, first by file order); the 6
// unresolvable names are absent — their rows show as plain text.
function manpowerSupervisorIds(rows, resolved) {
  const map = resolved || resolveManpowerSupervisors(rows);
  const out = {};
  for (const person of (Array.isArray(rows) ? rows : [])) {
    const sup = (person.supervisor || "").trim();
    if (!sup || map[person.id] == null) continue;
    if (!(sup in out)) out[sup] = map[person.id];
  }
  return out;
}

// Team below, from real J links only (1.0.44): person X's team is every
// person whose resolved supervisor is X. No inference — a blank J
// puts nobody anywhere, and an unresolvable J puts nobody anywhere.
// Returns { [supervisorId]: [personId, ...] } (only supervisors with
// at least one report appear).
function manpowerTeamBelow(rows, resolved) {
  const team = {};
  const map = resolved || resolveManpowerSupervisors(rows);
  for (const person of (Array.isArray(rows) ? rows : [])) {
    const supId = map[person.id];
    if (!supId || supId === person.id) continue;
    (team[supId] || (team[supId] = [])).push(person.id);
  }
  return team;
}

// J names that appear in the file but match no employee exactly,
// excluding self-supervisors (J == own name). Sorted, for diagnostics.
function unresolvedManpowerSupervisors(rows, resolved) {
  const map = resolved || resolveManpowerSupervisors(rows);
  const out = new Set();
  for (const person of (Array.isArray(rows) ? rows : [])) {
    const sup = (person.supervisor || "").trim();
    if (!sup) continue;
    if (sup === (person.name || "").trim()) continue;
    if (!map[person.id]) out.add(sup);
  }
  return [...out].sort();
}

// Search (1.0.30): ID (exact or prefix) or NAME (partial,
// case-insensitive) only — nothing else. "31001" matches every ID that
// starts with it; "zakaria" matches the one person named Zakaria (a
// supervisor's name does NOT match their reports).
function manpowerRowMatches(row, query) {
  const q = normMpText(query);
  if (!q) return true;
  const id = normMpText(row.id);
  if (id && (id === q || id.startsWith(q))) return true;
  const hay = [row.name, row.department, mpEffectiveGroup(row), row.designation, row.floor, row.workLocation, row.workPlace]
    .map((v) => normMpText(v)).join(" | ");
  return hay.includes(q);
}

// People listing: ID/name search AND optional exact department /
// floor / designation / supervisor / shift filters — all must match.
// Empty query + no filters matches everything (the renderer still
// shows the hint and makes no call in that case). A supervisor filter
// of "No supervisor" matches people with a blank supervisor.
function filterManpowerPeople(rows, { query, floor, floorTeam, floorAll, department, designation, supervisor, shift, group, team, workLocation, todayDuty, offDay } = {}) {
  const f = (floor || "").trim();
  const d = (department || "").trim();
  const dg = (designation || "").trim();
  const sv = (supervisor || "").trim();
  const sh = (shift || "").trim();
  const gr = (group || team || "").trim();
  const wl = (workLocation || "").trim();
  const ft = (floorTeam || "").trim();
  const ftIds = ft ? mpFloorTeamIds(rows, ft) : null;
  const faRaw = (floorAll || "").trim();
  const fa = faRaw === "Unit-1" ? "Floor 1" : faRaw === "Unit-2" ? "Floor 2" : faRaw === "Unit-3" ? "Floor 3" : /^flat/i.test(faRaw) ? "COLLAR" : faRaw;
  const shNorm = (sh === "B Shift" || sh === "B Shift Fixed") ? "Fixed B" : sh;
  const td = (todayDuty || "").trim();
  const od = mpCleanOffDay(offDay);
  return sortManpowerBySerial((Array.isArray(rows) ? rows : []).filter((r) => {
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
    return manpowerRowMatches(r, query);
  }));
}

// Salary must never reach the renderer for a non-granted user, and never
// reach the web bundle at all. Returns deep copies without salary fields.
function stripManpowerSalary(rows) {
  return (Array.isArray(rows) ? rows : []).map((r) => {
    const copy = { ...r };
    delete copy.salary;
    delete copy.salaryYears;
    delete copy.salaryByYear;
    return copy;
  });
}

// Serialize to AoA for the master xlsx / download: original 16 columns
// (G headed "Section", I headed "Group") + one "Salary YYYY" column per
// salary year present in the data + SOP as the last column. A 2027 salary
// adds a "Salary 2027" column; the 2026 column is untouched.
function manpowerMasterHeader(rows) {
  const years = manpowerSalaryYears(rows);
  return [
    "Sl", "ID", "EMPLOYEE NAME", "DESIGNATION", "DEPARTMENT", "WORK LOCATION",
    "Serial", "Team Head", "Floor", "Floor / ALL", "Group", "Supervisor", "Work Place", "shift",
    "JOINING DATE", "Qualification", "DATE OF BIRTH", "Off Day", ...years.map((y) => `Salary ${y}`), "Phone number", "IP Number", "Email", "Job Description", "SOP", "Photo", "Photo Updated At",
  ];
}

function manpowerToAoA(rows) {
  const list = [...(Array.isArray(rows) ? rows : [])].sort((a, b) => (a.sl || 0) - (b.sl || 0));
  const years = manpowerSalaryYears(list);
  const aoa = [manpowerMasterHeader(list)];
  for (const [i, r] of list.entries()) {
    aoa.push([
      i + 1,
      r.id ?? "",
      r.name ?? "",
      r.designation ?? "",
      r.department ?? "",
      r.workLocation ?? "",
      r.serial ?? r.section ?? "",
      r.teamHead ? "Team Head" : "",
      r.floor ?? "",
      mpFloorAllOf(r),
      r.group ?? "",
      r.supervisor ?? "",
      r.workPlace ?? "",
      r.shift ?? "",
      r.joiningDate ?? "",
      r.qualification ?? "",
      r.dateOfBirth ?? "",
      mpCleanOffDay(r.offDay),
      ...years.map((y) => r.salaryByYear?.[y] ?? ""),
      r.phone ?? "",
      r.ipNumber ?? "",
      r.email ?? "",
      r.jobDescription ?? "",
      r.sop ?? "",
      validMpPhoto(r.photo),
      r.photoUpdatedAt ?? "",
    ]);
  }
  return aoa;
}
// MANPOWER-ENGINE-END

// Machine Profile engine (1.0.33). SAME logic as machine-profile-engine-proto.mjs
// and parseMachineProfileGrids() in web/web-erp.js — keep the three in sync.
// Auto-generated from the proto by extract-machine-profile-engine-for-main.mjs; do not
// hand-edit this block — edit the proto and re-extract.
// MACHINE-PROFILE-ENGINE-START
const MCPF_HEADER_COLUMNS = [
  "Company Name", "Department", "Floor", "Work Center", "M/C Number",
  "DIA", "Guage", "Extra Cyelender Guage", "Extra Cyelender Pcs",
  "NO Needle", "Type", "Model", "Capitalized On", "Machine Serial",
  "Brand", "Origin", "Feeder", "Machine Capacity (Kg)", "Asset",
  "Stander RPM", "Running RPM", "M/C Status",
];

// Header aliases. Keys are the canonical column names from
// MCPF_HEADER_COLUMNS (the alias loop maps a normalized alias to its
// canonical name — never the other way round). The ZBOM-managed master
// writes clean headers ("Gauge", "Standard RPM", "Extra Cylinder
// Gauge"); the user's file has the misspelled originals.
const MCPF_HEADER_ALIASES = {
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
  Remarks: ["REMARKS", "REMARK"],
};

function mcpCellText(value) {
  if (value === null || value === undefined) return "";
  if (value instanceof Date) {
    const d = String(value.getDate()).padStart(2, "0");
    const m = String(value.getMonth() + 1).padStart(2, "0");
    return `${d}.${m}.${value.getFullYear()}`;
  }
  return String(value).replace(/[\u00A0\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, " ").trim();
}

function normMcpText(value) {
  return mcpCellText(value).toUpperCase().replace(/\s+/g, " ");
}

function normMcpHeader(value) {
  return mcpCellText(value).toUpperCase().replace(/[^A-Z0-9]+/g, "");
}

// Grouping key: case-insensitive, whitespace-collapsed. "S/J Open Width"
// and "S/J Open width" group together; "Fukuhara" and "FUKUHARA" group
// together. Original spellings are stored per row; the group's display
// value is the most frequent original spelling (ties: first seen).
function mcpGroupKey(value) {
  return normMcpText(value);
}

function mcpParseNumber(value) {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "number" && Number.isFinite(value)) return value;
  const cleaned = String(value).replace(/[^0-9.\-]/g, "");
  if (cleaned === "" || cleaned === "-" || cleaned === ".") return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

// DIA: '30"' -> 30, 30 -> 30, '30 inch' -> 30. Null when unparseable.
function mcpParseDia(value) {
  return mcpParseNumber(value);
}

// A date is a CALENDAR date (no time component): the parsed value must
// equal the date Excel shows, in EVERY timezone. Same approach as the
// Knitting Team joining-date fix (1.0.31): SheetJS (cellDates: true) builds
// the Date from the Excel serial using LOCAL time components, landing
// within ~1 minute of midnight on the intended date — shift 12h forward
// so local getters land near local noon on that date in every timezone.
// A NUMBER is an Excel serial: convert arithmetically to a UTC date.
function mcpParseDate(value) {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    const shifted = new Date(value.getTime() + 12 * 60 * 60 * 1000);
    const y = shifted.getFullYear();
    const m = String(shifted.getMonth() + 1).padStart(2, "0");
    const d = String(shifted.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }
  if (typeof value === "number" && Number.isFinite(value) && value >= 20000 && value < 100000) {
    const day = new Date(Math.round((value - 25569) * 86400 * 1000));
    const y = day.getUTCFullYear();
    const m = String(day.getUTCMonth() + 1).padStart(2, "0");
    const d = String(day.getUTCDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }
  const text = mcpCellText(value);
  if (!text) return "";
  const iso = text.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const dmy = text.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/);
  if (dmy) return `${dmy[3]}-${dmy[2].padStart(2, "0")}-${dmy[1].padStart(2, "0")}`;
  const mon = text.match(/^(\d{1,2})-([A-Za-z]{3,9})-(\d{2,4})$/);
  if (mon) {
    const months = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
    const m = months[mon[2].slice(0, 3).toLowerCase()];
    if (m) {
      let y = Number(mon[3]);
      if (y < 100) y += y < 70 ? 2000 : 1900;
      return `${y}-${String(m).padStart(2, "0")}-${mon[1].padStart(2, "0")}`;
    }
  }
  return text;
}

// Parse one M/C Status cell (column V of the 2026-12-10 file).
// Returns { status, stopReason, stoppedSince, statusRaw }:
//   - blank -> Active, no reason/date (statusRaw "").
//   - "Active" (any case) -> Active, no reason/date.
//   - "Inactive" (any case) -> Inactive, no reason/date (nothing invented).
//   - anything else -> Inactive; reason = text before "from-"
//     (the whole text when there is no "from-"), stoppedSince = the
//     DD.MM.YYYY after "from-" as ISO, or "" when it cannot be parsed.
//     The raw text is always kept verbatim (trimmed) as statusRaw.
// mcpCellText already turns a trailing NBSP into a space and trims.
function mcpParseStoppedStatus(rawValue) {
  const text = mcpCellText(rawValue);
  if (!text) return { status: "Active", stopReason: "", stoppedSince: "", statusRaw: "" };
  const norm = text.toUpperCase();
  if (norm === "ACTIVE") return { status: "Active", stopReason: "", stoppedSince: "", statusRaw: text };
  if (norm === "INACTIVE") return { status: "Inactive", stopReason: "", stoppedSince: "", statusRaw: text };
  const parts = text.split(/from\s*-/i);
  const reason = (parts[0] || "").trim();
  let stoppedSince = "";
  if (parts.length > 1) {
    const iso = mcpParseDate(parts.slice(1).join("-").trim());
    if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) stoppedSince = iso;
  }
  return { status: "Inactive", stopReason: reason, stoppedSince, statusRaw: text };
}

// "2025-11-01" -> "01 Nov 2025" (display form for the detail page).
function mcpFormatStoppedSince(isoDate) {
  const m = String(isoDate || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return "";
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return `${m[3]} ${months[Number(m[2]) - 1]} ${m[1]}`;
}

// Find the header row: first row (within the first 6) that contains
// "Work Center" and "DIA". Returns { headerIndex, headerMap } or null.
function findMachineProfileHeaderRow(matrix) {
  const byNorm = new Map(MCPF_HEADER_COLUMNS.map((c) => [normMcpHeader(c), c]));
  for (const [canon, aliases] of Object.entries(MCPF_HEADER_ALIASES)) {
    for (const alias of aliases) byNorm.set(normMcpHeader(alias), canon);
  }
  for (let i = 0; i < Math.min(matrix.length, 6); i += 1) {
    const row = matrix[i] || [];
    const map = new Map();
    row.forEach((cell, idx) => {
      const canon = byNorm.get(normMcpHeader(cell));
      if (canon && !map.has(canon)) map.set(canon, idx);
    });
    if (map.has("Work Center") && map.has("DIA") && map.size >= 6) {
      return { headerIndex: i, headerMap: map };
    }
  }
  return null;
}

function mcpRowFromCells(cells, headerMap) {
  const at = (canon) => {
    const idx = headerMap.get(canon);
    return idx === undefined ? "" : mcpCellText(cells[idx]);
  };
  const atNum = (canon) => {
    const idx = headerMap.get(canon);
    return idx === undefined ? null : mcpParseNumber(cells[idx]);
  };
  const diaRaw = at("DIA");
  // Status resolution (1.0.45). The file's M/C Status column (V) is
  // authoritative when present: blank V = Active, non-blank V =
  // Inactive with reason + stopped-since date parsed from the text.
  // A file WITHOUT a V column carries no status information: fall back
  // to the ZBOM-managed Status column ("Active"/"Inactive") when it
  // exists, else BLANK — the merge skips a blank status, so re-uploading
  // the original file never resets an admin's Inactive back to Active.
  const hasStatusColumn = headerMap.has("M/C Status");
  const statusRaw = at("M/C Status");
  const managedStatus = at("Status");
  let status = "";
  let stopReason = "";
  let stoppedSince = "";
  if (hasStatusColumn && (managedStatus === "Active" || managedStatus === "Inactive")) {
    // User file 2026-12-19: Status (W) is authoritative for Active/
    // Inactive; M/C Status (V) is kept exactly as written — an Active
    // machine may carry "Problematic m/c" / "Cylinder problem" in V
    // without being Inactive. Reason/date parse only when Inactive.
    status = managedStatus;
    if (status === "Inactive") {
      const parsedStatus = mcpParseStoppedStatus(statusRaw);
      stopReason = parsedStatus.stopReason;
      stoppedSince = parsedStatus.stoppedSince;
    }
  } else if (hasStatusColumn) {
    const parsedStatus = mcpParseStoppedStatus(statusRaw);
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
    capitalizedOn: mcpParseDate(cells[headerMap.get("Capitalized On")]),
    machineSerial: at("Machine Serial"),
    brand: at("Brand"),
    origin: at("Origin"),
    feeder: atNum("Feeder"),
    capacityKg: atNum("Machine Capacity (Kg)"),
    asset: at("Asset"),
    stdRpm: atNum("Stander RPM"),
    runRpm: atNum("Running RPM"),
    // M/C Status raw text (column V), stop reason and stopped-since date
    // (ISO, "" when the file gives no date). status is "Active" /
    // "Inactive" as resolved above, or "" when the file carries no
    // status information at all (merge skips it then).
    status,
    statusRaw: hasStatusColumn ? mcpCellText(statusRaw) : "",
    stopReason,
    stoppedSince,
    remarks: at("Remarks"),
  };
}

// Parse one or more sheets (grids: [{ name, aoa }]). Uses the first sheet
// whose first 6 rows contain the machine-profile header. Rows with a
// blank Work Center are skipped and counted.
function parseMachineProfileGrids(grids) {
  const list = Array.isArray(grids) ? grids : [];
  let found = null;
  for (const sheet of list) {
    const matrix = Array.isArray(sheet?.aoa) ? sheet.aoa : [];
    const header = findMachineProfileHeaderRow(matrix);
    if (header) { found = { name: sheet.name, matrix, header }; break; }
  }
  if (!found) {
    return { ok: false, message: "No machine profile table found. The file needs the columns Work Center, DIA, Type, Brand, Model and Floor.", rows: [], meta: {} };
  }
  const { matrix, header } = found;
  const rows = [];
  let skipped = 0;
  for (let i = header.headerIndex + 1; i < matrix.length; i += 1) {
    const cells = matrix[i] || [];
    if (!cells.some((v) => mcpCellText(v) !== "")) continue;
    const machine = mcpRowFromCells(cells, header.headerMap);
    if (!machine.workCenter) { skipped += 1; continue; }
    machine.sl = rows.length + 1;
    rows.push(machine);
  }
  return {
    ok: true,
    rows,
    meta: { sheetName: found.name, rowCount: rows.length, skippedRows: skipped, hasStatusColumn: header.headerMap.has("M/C Status") },
  };
}

function emptyMachineProfileData() {
  return { rows: [], meta: { sourceFile: null, updatedAt: null } };
}

// The merge key: Work Center, normalized (uppercase, whitespace
// collapsed). "CKMC1004" and " ckmc1004 " are the same machine.
function mcpMachineKey(machine) {
  return normMcpText(machine?.workCenter);
}

function mcpFieldChanged(oldValue, newValue) {
  return normMcpText(oldValue) !== normMcpText(newValue);
}

// Merge: key = Work Center (normalized). A blank incoming value never
// erases an existing value — including Remarks. Status is the exception
// and follows the file: when the uploaded file HAS an M/C Status column
// (meta.hasStatusColumn), its status is AUTHORITATIVE for every row —
// blank V writes Active and clears reason/date, V text writes Inactive
// with reason + date. When the uploaded file has NO Status column (the
// original file), status fields are skipped entirely, so re-uploading
// it never resets an admin's Inactive back to Active. Counts added /
// updated / unchanged / skipped (blank-Work-Center rows).
function mergeMachineProfileData(existing, uploaded) {
  const base = existing && Array.isArray(existing.rows) ? existing.rows : [];
  const rows = base.map((r) => ({ ...r }));
  const byKey = new Map(rows.map((r) => [mcpMachineKey(r), r]));
  const totals = { added: 0, updated: 0, unchanged: 0, skipped: 0 };
  const statusAuthoritative = !!(uploaded && uploaded.meta && uploaded.meta.hasStatusColumn);
  const fields = ["company", "department", "floor", "mcNumber", "dia", "gauge", "extraCylinderGauge", "extraCylinderPcs", "needle", "type", "model", "capitalizedOn", "machineSerial", "brand", "origin", "feeder", "capacityKg", "asset", "stdRpm", "runRpm", "remarks"];
  for (const incoming of (uploaded?.rows || [])) {
    const key = mcpMachineKey(incoming);
    if (!key) { totals.skipped += 1; continue; }
    const current = byKey.get(key);
    if (!current) {
      const machine = { ...incoming, sl: rows.length + 1 };
      // New rows default to Active (a parsed row from a file without a
      // Status column carries status "" — see mcpRowFromCells).
      if (!machine.status) machine.status = "Active";
      if (machine.statusRaw === undefined) machine.statusRaw = "";
      if (machine.stopReason === undefined) machine.stopReason = "";
      if (machine.stoppedSince === undefined) machine.stoppedSince = "";
      rows.push(machine);
      byKey.set(key, machine);
      totals.added += 1;
      continue;
    }
    let changed = false;
    for (const field of fields) {
      const next = incoming[field];
      if (next === "" || next === null || next === undefined) continue;
      if (field === "diaInches") continue;
      if (mcpFieldChanged(current[field], next)) { current[field] = next; changed = true; }
    }
    // Status: authoritative only when the uploaded file has an M/C
    // Status column — then blank V (Active) and reason/date clear too.
    // Otherwise the stored status/reason/date are left untouched.
    if (statusAuthoritative) {
      for (const field of ["status", "statusRaw", "stopReason", "stoppedSince"]) {
        const next = incoming[field] === undefined || incoming[field] === null ? "" : incoming[field];
        if (mcpFieldChanged(current[field] || "", next)) { current[field] = next; changed = true; }
      }
    }
    // Dia: keep the raw string in sync with the parsed inches.
    if (incoming.dia !== "" && incoming.dia !== null && incoming.dia !== undefined
      && mcpFieldChanged(current.dia, incoming.dia)) {
      current.dia = incoming.dia;
      current.diaInches = incoming.diaInches ?? mcpParseDia(incoming.dia);
      changed = true;
    }
    totals[changed ? "updated" : "unchanged"] += 1;
  }
  return { data: { rows, meta: existing?.meta || emptyMachineProfileData().meta }, result: { totals } };
}

// Grouped counts for one field: [{ key (display), norm, rows }], sorted
// by rows desc, then display asc. Grouping is by normalized value; the
// display value is the most frequent original spelling in the group.
function mcpGroupCounts(rows, field) {
  const map = new Map();
  for (const row of Array.isArray(rows) ? rows : []) {
    const raw = row?.[field];
    const display = mcpCellText(raw);
    const norm = mcpGroupKey(raw);
    const key = display === "" ? "Unclassified" : norm;
    const entry = map.get(key) || { key: display === "" ? "Unclassified" : display, norm: key, rows: 0, spellings: new Map() };
    entry.rows += 1;
    if (display !== "") entry.spellings.set(display, (entry.spellings.get(display) || 0) + 1);
    map.set(key, entry);
  }
  const out = [...map.values()].map((e) => {
    let display = e.key;
    let best = -1;
    for (const [spelling, n] of e.spellings.entries()) {
      if (n > best) { best = n; display = spelling; }
    }
    return { key: display, norm: e.norm, rows: e.rows };
  });
  return out.sort((a, b) => b.rows - a.rows || (a.key < b.key ? -1 : 1));
}

// Natural sort for floor names: "Floor-1" < "Floor-2" < "Floor-3"
// (plain string sort would put "Floor-10" before "Floor-2").
function mcpNaturalCompare(a, b) {
  const pa = String(a ?? "").split(/(\d+)/);
  const pb = String(b ?? "").split(/(\d+)/);
  for (let i = 0; i < Math.max(pa.length, pb.length); i += 1) {
    const x = pa[i] ?? "";
    const y = pb[i] ?? "";
    if (x === y) continue;
    const nx = Number(x);
    const ny = Number(y);
    if (x !== "" && y !== "" && Number.isFinite(nx) && Number.isFinite(ny)) return nx - ny;
    return x < y ? -1 : 1;
  }
  return 0;
}

// Floor-wise tree for the dashboard picker (1.0.45): two top-level
// departments — Knitting (Circular knitting) first, Flat Knitting second
// (user order 2026-12-10, flipped from the 1.0.45 order), anything else
// after by rows desc — each with its floors nested underneath, floors in
// natural
// order. Built from the data (never hardcoded), so a new floor or a new
// department appears automatically. Shape: [{ department (display),
// norm, rows, floors: [{ key (display), norm, rows }] }].
function mcpDepartmentFloors(rows) {
  const list = Array.isArray(rows) ? rows : [];
  const rank = (norm) => (norm === "KNITTING" ? 0 : norm === "FLAT KNITTING" ? 1 : 2);
  const depts = mcpGroupCounts(list, "department");
  depts.sort((a, b) => rank(a.norm) - rank(b.norm) || b.rows - a.rows);
  return depts.map((d) => ({
    department: d.key,
    norm: d.norm,
    rows: d.rows,
    floors: mcpGroupCounts(
      list.filter((r) => normMcpText(r.department) === d.norm),
      "floor",
    )
      .map((f) => ({ key: f.key, norm: f.norm, rows: f.rows }))
      .sort((a, b) => mcpNaturalCompare(a.key, b.key)),
  }));
}

// Dashboard aggregation. The top cards (total / circular / flat / active /
// inactive), byFloor and byDepartmentFloor are ALWAYS global (all
// machines) — the Floor-wise box is the scope picker and the cards are the
// overall totals. With a scope { department, floor, status } (1.0.45,
// Floor-wise click or department card click; 1.0.46 adds the status part
// via the Active / Inactive cards), the four breakdown boxes (byType /
// byDia / byBrand / byModel / byGauge) are recomputed over the scoped
// machines only; scopeTotal is the scoped machine count. Without a scope
// the breakdowns cover all machines, exactly as before.
function aggregateMachineProfile(rows, scope) {
  const list = Array.isArray(rows) ? rows : [];
  const s = scope || {};
  const scoped = s.department || s.floor || s.status
    ? filterMachines(list, {
      department: s.department || "",
      floor: s.floor || "",
      query: "",
      type: "",
      dia: "",
      brand: "",
      model: "",
      status: s.status || "",
    })
    : list;
  const circular = list.filter((r) => normMcpText(r.department) === "KNITTING");
  const flat = list.filter((r) => normMcpText(r.department) === "FLAT KNITTING");
  const active = list.filter((r) => (r.status || "Active") === "Active");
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
    attention: list.filter((r) => (r.status || "Active") === "Inactive" || mcpCellText(r.remarks) !== "" || mcpCellText(r.statusRaw) !== "").length,
    scopeTotal: scoped.length,
    scope: s.department || s.floor || s.status ? { department: s.department || "", floor: s.floor || "", status: s.status || "" } : null,
    byType: mcpGroupCounts(scoped, "type"),
    byDia: mcpGroupCounts(scoped, "dia"),
    byBrand: mcpGroupCounts(scoped, "brand"),
    byModel: mcpGroupCounts(scoped, "model"),
    byFloor: mcpGroupCounts(list, "floor"),
    byGauge: mcpGroupCounts(scoped, "gauge"),
    byDepartmentFloor: mcpDepartmentFloors(list),
  };
}

// Distinct filter options for a department's rows: the values a filter
// dropdown shows, built from the data (never hardcoded) — a new value
// added via Add/Edit appears automatically. Each option: { value
// (display), norm, rows }.
function machineProfileFilterOptions(rows) {
  const list = Array.isArray(rows) ? rows : [];
  return {
    types: mcpGroupCounts(list, "type"),
    dias: mcpGroupCounts(list, "dia"),
    brands: mcpGroupCounts(list, "brand"),
    models: mcpGroupCounts(list, "model"),
    floors: mcpGroupCounts(list, "floor"),
  };
}

// Filters combine with AND. type/brand/model/floor match by normalized
// group (so "S/J Open width" matches the "S/J Open Width" group); dia
// matches by inches (number) or raw string; query matches Work Center,
// M/C Number, Machine Serial, Model, Type or Brand (partial,
// case-insensitive). department: "Knitting" | "Flat Knitting" | "" (all).
function filterMachines(rows, filters = {}) {
  const list = Array.isArray(rows) ? rows : [];
  const f = filters || {};
  const q = normMcpText(f.query);
  return list.filter((r) => {
    if (f.department && normMcpText(r.department) !== normMcpText(f.department)) return false;
    if (f.type && mcpGroupKey(r.type) !== mcpGroupKey(f.type)) return false;
    if (f.brand && mcpGroupKey(r.brand) !== mcpGroupKey(f.brand)) return false;
    if (f.model && mcpGroupKey(r.model) !== mcpGroupKey(f.model)) return false;
    if (f.floor && mcpGroupKey(r.floor) !== mcpGroupKey(f.floor)) return false;
    if (f.dia !== "" && f.dia !== null && f.dia !== undefined) {
      const want = mcpParseDia(f.dia);
      if (want !== null) {
        if (r.diaInches === null || Math.abs(r.diaInches - want) > 0.001) return false;
      } else if (mcpGroupKey(r.dia) !== mcpGroupKey(f.dia)) return false;
    }
    if (f.status === "Attention") {
      if ((r.status || "Active") !== "Inactive" && mcpCellText(r.remarks) === "" && mcpCellText(r.statusRaw) === "") return false;
    } else if (f.status && (r.status || "Active") !== f.status) return false;
    if (q) {
      const hay = [r.workCenter, r.mcNumber, r.machineSerial, r.model, r.type, r.brand, r.remarks, r.statusRaw]
        .map((v) => normMcpText(v)).join(" ");
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

function getMachineByWorkCenter(rows, workCenter) {
  const key = mcpMachineKey({ workCenter });
  if (!key) return null;
  return (Array.isArray(rows) ? rows : []).find((r) => mcpMachineKey(r) === key) || null;
}

// Validate one machine row for Add (isEdit=false) or Edit (isEdit=true).
// Returns an array of error strings (empty = valid). Duplicate Work
// Center is checked against existingRows (for Edit, the row itself is
// excluded by passing its own workCenter as excludeKey).
function validateMachineProfileRow(row, existingRows = [], isEdit = false, excludeKey = "") {
  const errors = [];
  const r = row || {};
  if (!mcpCellText(r.workCenter)) errors.push("Work Center (Machine ID) is required.");
  if (!mcpCellText(r.dia) || mcpParseDia(r.dia) === null) errors.push("Dia is required (e.g. 30\").");
  if (!mcpCellText(r.department)) {
    errors.push("Department is required (Knitting or Flat Knitting).");
  } else if (!["KNITTING", "FLAT KNITTING"].includes(normMcpText(r.department))) {
    errors.push("Department must be Knitting or Flat Knitting.");
  }
  if (!mcpCellText(r.type)) errors.push("Machine Type is required.");
  if (!mcpCellText(r.floor)) errors.push("Floor is required.");
  if (r.status && !["Active", "Inactive"].includes(r.status)) errors.push("Status must be Active or Inactive.");
  for (const [field, label] of [["gauge", "Gauge"], ["needle", "NO Needle"], ["feeder", "Feeder"], ["capacityKg", "Machine Capacity (Kg)"], ["stdRpm", "Standard RPM"], ["runRpm", "Running RPM"], ["extraCylinderGauge", "Extra Cylinder Gauge"], ["extraCylinderPcs", "Extra Cylinder Pcs"]]) {
    const v = r[field];
    if (v !== "" && v !== null && v !== undefined && (typeof v !== "number" || !Number.isFinite(v) || v < 0)) {
      errors.push(`${label} must be a number.`);
    }
  }
  const key = mcpMachineKey(r);
  if (key && key !== normMcpText(excludeKey)) {
    const clash = (Array.isArray(existingRows) ? existingRows : []).some((e) => mcpMachineKey(e) === key);
    if (clash) errors.push(`A machine with Work Center ${mcpCellText(r.workCenter)} already exists.`);
  }
  return errors;
}

// ---------------------------------------------------------------------------
// Machine Requirement Calculator
// ---------------------------------------------------------------------------
// Production formula (existing ZBOM Production Calculation):
//   Production/Shift (kg) = Needles x StitchLength x Feeders x RPM x 60
//   x Hours x Efficiency / (25.4 x 36 x 840 x Count x 2.2046)
// Daily capacity uses Hours = daily working hours. The file's NO Needle
// is used as-is (it already reflects the machine's beds — no extra
// production factor). RPM: Running RPM when listed, else Standard RPM
// (flagged), else no formula capacity.
const PROD_DENOM = 25.4 * 36 * 840 * 2.2046; // x Count below

function machineFormulaCapacityKgPerDay(machine, fabric = {}) {
  const m = machine || {};
  const missing = [];
  const sl = mcpParseNumber(fabric.stitchLengthMm);
  const count = mcpParseNumber(fabric.yarnCountNe);
  const eff = mcpParseNumber(fabric.efficiencyPct);
  const hours = mcpParseNumber(fabric.dailyHours);
  if (sl === null || sl <= 0) missing.push("Stitch Length (mm)");
  if (count === null || count <= 0) missing.push("Yarn Count (Ne)");
  if (eff === null || eff <= 0 || eff > 100) missing.push("Efficiency (%)");
  if (hours === null || hours <= 0 || hours > 24) missing.push("Daily Working Hours");
  if (m.needle === null || m.needle === undefined) missing.push("NO Needle (not listed for this machine)");
  if (m.feeder === null || m.feeder === undefined) missing.push("Feeder (not listed for this machine)");
  let rpm = null;
  let rpmUsed = null;
  if (typeof m.runRpm === "number" && m.runRpm > 0) { rpm = m.runRpm; rpmUsed = "running"; }
  else if (typeof m.stdRpm === "number" && m.stdRpm > 0) { rpm = m.stdRpm; rpmUsed = "standard"; }
  if (rpm === null) missing.push("RPM (neither Running nor Standard RPM is listed)");
  if (missing.length) return { kgPerDay: null, rpmUsed, missing };
  const kgPerDay = (m.needle * sl * m.feeder * rpm * 60 * hours * (eff / 100)) / (PROD_DENOM * count);
  return { kgPerDay, rpmUsed, missing: [] };
}

// Requirement calculation. `machines` = the already-filtered candidate
// list (active only — inactive machines never count). `input`:
//   { requiredKg, requiredDia, fabric: { stitchLengthMm, yarnCountNe,
//     efficiencyPct, dailyHours } }
// Returns the matching machines with per-machine capacities, totals,
// the minimal machine set (greedy, largest formula capacity first),
// estimated days (with ALL matching machines, and with the minimal set),
// and shortage/extra capacity. When fabric inputs are missing, formula
// fields are null and missingInputs names them — required count and days
// are NOT computed from the listed capacity (its time basis is unknown).
function calculateMachineRequirement(machines, input = {}) {
  const list = (Array.isArray(machines) ? machines : []).filter((m) => (m.status || "Active") === "Active");
  const requiredKg = mcpParseNumber(input.requiredKg);
  const requiredDia = mcpParseDia(input.requiredDia);
  const fabric = input.fabric || {};
  // User-excluded machines (uncheck in the UI) stay in `entries` — greyed
  // out, unchecked, re-includable — but never count toward the totals, the
  // minimal set, or matchingCount. (Before 1.0.45 the IPC pre-filtered them
  // out, so their checkbox vanished with the row and an excluded machine
  // could never be re-included without reloading the page.)
  const excludedSet = new Set((input.excludedWorkCenters || []).map((w) => String(w).toUpperCase()));
  const missingInputs = [];
  if (requiredKg === null || requiredKg <= 0) missingInputs.push("Required Production (KG)");
  if (requiredDia === null) missingInputs.push("Required Machine Dia");
  const fabricMissing = [];
  if (mcpParseNumber(fabric.stitchLengthMm) === null) fabricMissing.push("Stitch Length (mm)");
  if (mcpParseNumber(fabric.yarnCountNe) === null) fabricMissing.push("Yarn Count (Ne)");
  if (mcpParseNumber(fabric.efficiencyPct) === null) fabricMissing.push("Efficiency (%)");
  if (mcpParseNumber(fabric.dailyHours) === null) fabricMissing.push("Daily Working Hours");
  const withCapacity = list.map((m) => {
    const formula = machineFormulaCapacityKgPerDay(m, fabric);
    return {
      machine: m,
      excluded: excludedSet.has(String(m.workCenter).toUpperCase()),
      listedKg: typeof m.capacityKg === "number" ? m.capacityKg : null,
      formulaKgPerDay: formula.kgPerDay,
      rpmUsed: formula.rpmUsed,
      formulaMissing: formula.missing,
    };
  });
  // Totals, minimal set and counts use the available (non-excluded) entries
  // only; the excluded entries are carried along for display only.
  const available = withCapacity.filter((e) => !e.excluded);
  const totalListedKg = available.reduce((s, e) => s + (e.listedKg || 0), 0);
  const withFormula = available.filter((e) => e.formulaKgPerDay !== null);
  const totalFormulaKgPerDay = withFormula.reduce((s, e) => s + e.formulaKgPerDay, 0);
  const result = {
    requiredKg,
    requiredDia,
    matchingCount: available.length,
    formulaAvailableCount: withFormula.length,
    totalListedKg,
    totalFormulaKgPerDay: withFormula.length ? totalFormulaKgPerDay : null,
    missingInputs,
    fabricMissing,
    entries: withCapacity,
    excludedCount: withCapacity.length - available.length,
    selectedWorkCenters: [],
    requiredCount: null,
    estimatedDaysAll: null,
    estimatedDaysMinimal: null,
    shortageKg: null,
    extraKgPerDay: null,
  };
  if (missingInputs.length || fabricMissing.length || !withFormula.length || requiredKg === null) {
    return result;
  }
  // Greedy minimal set: largest daily formula capacity first; ties break
  // by Work Center ascending (deterministic — four 36" machines tie at
  // 526.93 kg/day, so any three of them is a valid minimal set).
  const sorted = [...withFormula].sort((a, b) => b.formulaKgPerDay - a.formulaKgPerDay || (a.machine.workCenter < b.machine.workCenter ? -1 : 1));
  let sum = 0;
  const selected = [];
  for (const e of sorted) {
    selected.push(e);
    sum += e.formulaKgPerDay;
    if (sum >= requiredKg) break;
  }
  result.selectedWorkCenters = selected.map((e) => e.machine.workCenter);
  result.requiredCount = selected.length;
  result.estimatedDaysAll = requiredKg / totalFormulaKgPerDay;
  result.estimatedDaysMinimal = requiredKg / sum;
  result.shortageKg = Math.max(0, requiredKg - totalFormulaKgPerDay);
  result.extraKgPerDay = Math.max(0, totalFormulaKgPerDay - requiredKg);
  return result;
}

// Serialize to AoA for the master xlsx / download: the 22 file columns
// (clean headers — the parser accepts them via aliases) + Status +
// Remarks. Missing values write as blank, never 0. The "M/C Status"
// column carries the raw file text ("Electrical Problem from-
// 01.11.2025"); the "Status" column carries the derived Active/Inactive.
function machineProfileMasterHeader() {
  return [
    "Company Name", "Department", "Floor", "Work Center", "M/C Number",
    "DIA", "Gauge", "Extra Cylinder Gauge", "Extra Cylinder Pcs",
    "NO Needle", "Type", "Model", "Capitalized On", "Machine Serial",
    "Brand", "Origin", "Feeder", "Machine Capacity (Kg)", "Asset",
    "Standard RPM", "Running RPM", "M/C Status", "Status", "Remarks",
  ];
}

function machineProfileToAoA(rows) {
  const list = [...(Array.isArray(rows) ? rows : [])].sort((a, b) => (a.sl || 0) - (b.sl || 0));
  const aoa = [machineProfileMasterHeader()];
  for (const r of list) {
    // M/C Status (V) and Status must agree in every file we write: the
    // parser reads V only, so an Inactive machine with an empty raw V
    // would come back Active on reload. That is exactly what an admin
    // form edit produces (the form has no stop-reason/date fields, so
    // statusRaw stays "") — write "Inactive" into V then, so the status
    // survives the round-trip. A file-originated Inactive keeps its raw
    // "Electrical Problem from- ..." text untouched; Active stays blank.
    const statusRaw = (r.statusRaw ?? "") || (r.status === "Inactive" ? "Inactive" : "");
    aoa.push([
      r.company ?? "",
      r.department ?? "",
      r.floor ?? "",
      r.workCenter ?? "",
      r.mcNumber ?? "",
      r.dia ?? "",
      r.gauge ?? "",
      r.extraCylinderGauge ?? "",
      r.extraCylinderPcs ?? "",
      r.needle ?? "",
      r.type ?? "",
      r.model ?? "",
      r.capitalizedOn ?? "",
      r.machineSerial ?? "",
      r.brand ?? "",
      r.origin ?? "",
      r.feeder ?? "",
      r.capacityKg ?? "",
      r.asset ?? "",
      r.stdRpm ?? "",
      r.runRpm ?? "",
      statusRaw,
      r.status ?? "Active",
      r.remarks ?? "",
    ]);
  }
  return aoa;
}

// Requirement result as AoA (summary block + one row per machine).
function machineRequirementToAoA(result, input = {}) {
  const r = result || {};
  // Listed capacity unit (1.0.45) follows the department: Flat Knitting
  // counts pieces (collar/cuff), Circular Knitting counts kg. The numbers
  // never change — only the label. input.department is the calculator's
  // Category; fall back to the entries' own departments when it is absent
  // (engine tests), and label Kg / Pcs if a result ever mixes departments.
  const aoaEntries = r.entries || [];
  const aoaHasFlat = aoaEntries.some((e) => (e.machine || {}).department === "Flat Knitting");
  const aoaHasCircular = aoaEntries.some((e) => (e.machine || {}).department === "Knitting");
  const listedUnit = (input || {}).department === "Flat Knitting" ? "Pcs"
    : (input || {}).department === "Knitting" ? "Kg"
    : aoaHasFlat && !aoaHasCircular ? "Pcs"
    : aoaHasCircular && !aoaHasFlat ? "Kg"
    : aoaHasFlat && aoaHasCircular ? "Kg / Pcs" : "Kg";
  const listedCell = (e) => {
    if (e.listedKg == null) return "";
    const n = Number(e.listedKg).toLocaleString();
    return listedUnit === "Kg / Pcs" ? `${n} ${(e.machine || {}).department === "Flat Knitting" ? "pcs" : "kg"}` : e.listedKg;
  };
  const aoa = [
    ["Machine Requirement Calculation"],
    ["Required Production (KG)", r.requiredKg ?? ""],
    ["Required Machine Dia", r.requiredDia != null ? `${r.requiredDia}"` : ""],
    ["Matching machines (Active)", r.matchingCount ?? 0],
    ["Machines with formula capacity", r.formulaAvailableCount ?? 0],
    [`Total listed capacity (${listedUnit}) — as listed in profile`, r.totalListedKg ?? ""],
    ["Total formula capacity (Kg/Day)", r.totalFormulaKgPerDay != null ? Math.round(r.totalFormulaKgPerDay * 100) / 100 : ""],
    ["Required machine count", r.requiredCount ?? ""],
    ["Estimated days (all matching machines)", r.estimatedDaysAll != null ? Math.round(r.estimatedDaysAll * 100) / 100 : ""],
    ["Estimated days (minimal set)", r.estimatedDaysMinimal != null ? Math.round(r.estimatedDaysMinimal * 100) / 100 : ""],
    ["Shortage (KG)", r.shortageKg != null ? Math.round(r.shortageKg * 100) / 100 : ""],
    ["Extra capacity (Kg/Day)", r.extraKgPerDay != null ? Math.round(r.extraKgPerDay * 100) / 100 : ""],
    [],
    ["Work Center", "Type", "Dia", "Gauge", "Brand", "Model", "Floor", "Feeder", "Running RPM", `Listed Capacity (${listedUnit})`, "Formula Capacity (Kg/Day)", "Selected"],
  ];
  // The export lists the calculated result only — user-excluded machines
  // are left out (they are still visible, greyed out, in the on-screen
  // result so they can be re-included).
  for (const e of r.entries || []) {
    if (e.excluded) continue;
    const m = e.machine || {};
    aoa.push([
      m.workCenter ?? "",
      m.type ?? "",
      m.dia ?? "",
      m.gauge ?? "",
      m.brand ?? "",
      m.model ?? "",
      m.floor ?? "",
      m.feeder ?? "",
      m.runRpm ?? "",
      listedCell(e),
      e.formulaKgPerDay != null ? Math.round(e.formulaKgPerDay * 100) / 100 : "",
      (r.selectedWorkCenters || []).includes(m.workCenter) ? "Yes" : "",
    ]);
  }
  return aoa;
}
// MACHINE-PROFILE-ENGINE-END


// SAP Assistant storage (desktop, 1.0.26): the merged master lives at
// userFile("sap-assistant")/SAP Assistant.xlsx and is published to the LAN
// share (ZBOM-Master-Files) so other machines pick it up on launch. A
// timestamped backup of the previous merged file is kept (last 5).
const SAP_ASSISTANT_DIR = "sap-assistant";
const SAP_ASSISTANT_MASTER_FILE = "SAP Assistant.xlsx";
const SAP_ASSISTANT_BACKUPS_KEEP = 5;

function readSapAssistantWorkbook(workbook) {
  const grids = workbook.SheetNames.map((name) => ({
    name,
    aoa: XLSX.utils.sheet_to_json(workbook.Sheets[name], { header: 1, defval: "", raw: false, dateNF: "dd.mm.yyyy" }),
  }));
  return parseSapAssistantGrids(grids);
}

let cachedSapAssistant = null; // { key, data }
async function loadSapAssistantData() {
  const masterPath = userFile(path.join(SAP_ASSISTANT_DIR, SAP_ASSISTANT_MASTER_FILE));
  let key = null;
  try {
    const stat = await fsp.stat(masterPath);
    key = `${stat.size}:${stat.mtimeMs}`;
  } catch {}
  if (key && cachedSapAssistant && cachedSapAssistant.key === key) {
    return JSON.parse(JSON.stringify(cachedSapAssistant.data));
  }
  if (!key) return emptySapData();
  try {
    const workbook = XLSX.readFile(masterPath, { cellDates: true, dense: true });
    const parsed = readSapAssistantWorkbook(workbook);
    if (!parsed.ok) return emptySapData();
    const data = { tables: parsed.tables, guides: parsed.guides, sheetOrder: parsed.sheetOrder };
    cachedSapAssistant = { key, data };
    return JSON.parse(JSON.stringify(data));
  } catch {
    return emptySapData();
  }
}

async function saveSapAssistantData(data, sourceFilename, opts = {}) {
  const targetDir = userFile(SAP_ASSISTANT_DIR);
  await fsp.mkdir(targetDir, { recursive: true });
  const masterPath = path.join(targetDir, SAP_ASSISTANT_MASTER_FILE);
  // Timestamped backup of the previous merged file (keep last 5).
  if (fs.existsSync(masterPath)) {
    const backupDir = path.join(targetDir, "backups");
    await fsp.mkdir(backupDir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    await fsp.copyFile(masterPath, path.join(backupDir, `SAP Assistant-${stamp}.xlsx`));
    const backups = (await fsp.readdir(backupDir)).filter((f) => /^SAP Assistant-.*\.xlsx$/.test(f)).sort();
    for (const old of backups.slice(0, Math.max(0, backups.length - SAP_ASSISTANT_BACKUPS_KEEP))) {
      await fsp.unlink(path.join(backupDir, old)).catch(() => {});
    }
  }
  const sheets = buildSapAssistantSheets(data);
  const workbook = XLSX.utils.book_new();
  for (const sheet of sheets) {
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(sheet.aoa), sheet.name);
  }
  XLSX.writeFile(workbook, masterPath);
  cachedSapAssistant = null;
  const published = await publishSharedMasterFile("sapAssistant", masterPath, { ...opts, sourceFilename: sourceFilename || "" });
  const sessionFile = path.join(targetDir, "session.json");
  const previous = await readJson(sessionFile, {});
  const counts = {};
  for (const [id, table] of Object.entries(data.tables || {})) counts[id] = table.rows.length;
  for (const [id, guide] of Object.entries(data.guides || {})) counts[id] = guide.grid.filter((r) => r.some((v) => String(v ?? "").trim() !== "")).length;
  const next = {
    ...previous,
    masterFile: SAP_ASSISTANT_MASTER_FILE,
    masterUpdatedAt: new Date().toISOString(),
    sourceFile: sourceFilename || previous.sourceFile || null,
    counts,
    publishedOk: published.ok,
  };
  await writeJsonAtomic(sessionFile, next);
  return { published, session: next };
}

// One page of a sheet for the UI: data tables are filtered across all
// columns (case-insensitive substring), guides across their lines. The
// Yarn Color table has 8,853 rows — the renderer never receives them all.
function sapAssistantSheetPage(input, id, query, page, pageSize) {
  const data = normalizeSapAssistantData(input);
  const size = Math.min(200, Math.max(10, Number(pageSize) || 100));
  const table = (data.tables || {})[id];
  const guide = (data.guides || {})[id];
  if (table) {
    const q = String(query || "").trim().toLowerCase();
    const rows = q ? table.rows.filter((r) => sapRowMatches(r, table.columns, q)) : table.rows;
    const total = rows.length;
    const pageCount = Math.max(1, Math.ceil(total / size));
    const p = Math.min(Math.max(1, Number(page) || 1), pageCount);
    return { id, name: table.name, kind: "data", columns: table.columns, rows: rows.slice((p - 1) * size, p * size), total, page: p, pageCount, pageSize: size };
  }
  if (guide) {
    const q = String(query || "").trim().toLowerCase();
    const lines = q ? guide.grid.filter((r) => sapGuideLineMatches(r, q)) : guide.grid;
    const total = lines.length;
    const pageCount = Math.max(1, Math.ceil(total / size));
    const p = Math.min(Math.max(1, Number(page) || 1), pageCount);
    return { id, name: guide.name, kind: "guide", columns: [], rows: lines.slice((p - 1) * size, p * size), total, page: p, pageCount, pageSize: size };
  }
  return null;
}

const MATERIAL_COLUMN_ORDER = [
  "FINISH MATERIAL CODE",
  "Material Number",
  "DESCRIPTION",
  "MATERIAL TYPE",
  "GROUP",
  "FABRIC TYPE",
  "FABRICATION",
  "DESIGN/JACQUARD DESIGN",
  "FABRIC COMPOSITION",
  "GSM",
  "FINISH TYPE",
  "YARN COUNT & PROCESS-1",
  "FIBRE TYPE",
  "SPECIAL TREATMENT",
  "COLOR CODE / COLOR",
  "COLOR COMBO",
  "REPET SIZE",
];

function normalizedMaterialHeader(value) {
  return String(value || "")
    .replace(/^\ufeff/, "")
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "");
}

const MATERIAL_HEADER_ALIASES = {
  FINISHMATERIALCODE: ["FINISHEDMATERIALCODE", "FINISHMATCODE", "FINISHEDMATCODE"],
  MATERIALNUMBER: ["MATERIALNO", "MATERIALNUM", "MATERIALCODE"],
  MATERIALTYPE: ["MTYPE", "MATTYPE"],
  DESIGNJACQUARDDESIGN: ["DESIGNJACQUARD", "JACQUARDDESIGN"],
  FABRICCOMPOSITION: ["COMPOSITION", "FABRICCONTENT"],
  YARNCOUNTPROCESS1: ["YARNCOUNTPROCESS", "YARNCOUNTANDPROCESS1", "YARNCOUNTANDPROCESS"],
  FIBRETYPE: ["FIBERTYPE"],
  SPECIALTREATMENT: ["SPECIALTREATEMENT", "SPLTREATMENT"],
  COLORCODECOLOR: ["COLOURCODECOLOUR", "COLORCODE", "COLOURCODE"],
  COLORCOMBO: ["COLOURCOMBO", "COLORCOMBINATION"],
  REPETSIZE: ["REPEATSIZE", "REPEATERSIZE"],
};

function normalizeMaterialRows(rows) {
  if (!Array.isArray(rows)) return [];
  return rows.map((row) => {
    const sourceEntries = Object.entries(row || {});
    const sourceByHeader = new Map(sourceEntries.map(([key, value]) => [normalizedMaterialHeader(key), { key, value }]));
    const consumed = new Set();
    const normalized = {};
    for (const heading of MATERIAL_COLUMN_ORDER) {
      const canonical = normalizedMaterialHeader(heading);
      const candidates = [canonical, ...(MATERIAL_HEADER_ALIASES[canonical] || [])];
      const match = candidates.map((candidate) => sourceByHeader.get(candidate)).find(Boolean);
      normalized[heading] = match?.value ?? "";
      if (match) consumed.add(match.key);
    }
    for (const [key, value] of sourceEntries) {
      if (!consumed.has(key)) normalized[key] = value;
    }
    return normalized;
  });
}

function readWorkbook(filePath, kind = "") {
  const workbook = XLSX.readFile(filePath, { cellDates: true, dense: true, cellStyles: false, cellHTML: false, cellFormula: false });
  if (kind === "summary") return readSummaryWorkbook(workbook);
  const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
  const rows = XLSX.utils.sheet_to_json(firstSheet, {
    defval: "",
    raw: false,
    dateNF: "dd.mm.yyyy",
  });
  return kind === "materials" ? normalizeMaterialRows(rows) : rows;
}

// Memoized snapshot cache (1.0.19): normalizeMaterialRows costs ~2.5 s on
// the real 106,722-row master, and loadCache() runs on every state refresh
// and every check. Cache by file (mtimeMs, size) and return a SHALLOW COPY
// each time — two call sites mutate the returned object (clearMasterSection
// clears fields before rewriting the file; erp:get-state blanks materials
// when the module is denied), and a shared object would poison the cache.
// Any rewrite changes mtime/size, so the cache re-reads.
let cachedSnapshot = null; // { key, value }

// Knitting Team storage (desktop, 1.0.29): the merged master lives at
// userFile("manpower")/Manpower.xlsx and is published to the LAN share
// (ZBOM-Master-Files) so other machines pick it up on launch. A
// timestamped backup of the previous merged file is kept (last 5).
// Until the first upload, the bundled seed (seed-data/Manpower.xlsx,
// built from the file the user gave) is used read-only.
const MANPOWER_DIR = "manpower";
const MANPOWER_MASTER_FILE = "Manpower.xlsx";
const MANPOWER_BACKUPS_KEEP = 5;
const MP_BUNDLED_SEED_STAMP = "2026-12-26T13:47:46+06:00"; // 2026-12-26: user Excel update, Off Day column, GM head/shift intact

function readManpowerWorkbook(workbook) {
  const grids = workbook.SheetNames.map((name) => ({
    name,
    aoa: XLSX.utils.sheet_to_json(workbook.Sheets[name], { header: 1, defval: "", raw: false, dateNF: "dd.mm.yyyy" }),
  }));
  return parseManpowerGrids(grids);
}

let cachedManpower = null; // { key, data }
let mpSeedOverlayPersisted = false;
async function loadManpowerData() {
  const masterPath = userFile(path.join(MANPOWER_DIR, MANPOWER_MASTER_FILE));
  let key = null;
  let sourcePath = masterPath;
  try {
    const stat = await fsp.stat(masterPath);
    key = `${stat.size}:${stat.mtimeMs}`;
  } catch {
    const seedPath = path.join(__dirname, "seed-data", MANPOWER_MASTER_FILE);
    try {
      const seedStat = await fsp.stat(seedPath);
      key = `seed:${seedStat.size}:${seedStat.mtimeMs}`;
      sourcePath = seedPath;
    } catch {
      return emptyManpowerData();
    }
  }
  if (key && cachedManpower && cachedManpower.key === key) {
    return JSON.parse(JSON.stringify(cachedManpower.data));
  }
  try {
    const workbook = XLSX.readFile(sourcePath, { cellDates: true, dense: true });
    const parsed = readManpowerWorkbook(workbook);
    if (!parsed.ok) return emptyManpowerData();
    let rows = parsed.rows;
    // Bundled Excel refresh (1.0.116, user 2026-12-17): the Excel the
    // user handed over is bundled as the seed (salary/phone stripped).
    // A live master saved BEFORE the seed stamp is stale (old group
    // names/designations), so the seed replaces it in memory —
    // preserving photo/salary/phone/SOP from the master. A master
    // saved/uploaded AFTER the stamp always wins, so a newer admin
    // upload is never rolled back. Persisting happens on the next
    // admin save/upload, which then publishes the refreshed data.
    if (sourcePath === masterPath && rows.length) {
      const session = await readJson(userFile(path.join(MANPOWER_DIR, "session.json")), {});
      const config = await getConfig().catch(() => ({}));
      const masterStampMs = Math.max(0, ...[session.masterUpdatedAt, config?.sharedMasterVersions?.manpower]
        .map((v) => Date.parse(v || "") || 0));
      if (!masterStampMs || masterStampMs <= Date.parse(MP_BUNDLED_SEED_STAMP)) {
        try {
          const seedWb = XLSX.readFile(path.join(__dirname, "seed-data", MANPOWER_MASTER_FILE), { cellDates: true, dense: true });
          const seedParsed = readManpowerWorkbook(seedWb);
          if (seedParsed.ok && seedParsed.rows.length) {
            rows = replaceManpowerData({ rows }, seedParsed).data.rows;
            if (!mpSeedOverlayPersisted) {
              mpSeedOverlayPersisted = true;
              saveManpowerData({ rows }, MANPOWER_MASTER_FILE, { skipOnline: true }).catch(() => {});
            }
          }
        } catch { /* seed unreadable: keep master */ }
      }
    }
    const data = { rows, meta: { sourceFile: MANPOWER_MASTER_FILE, updatedAt: null } };
    cachedManpower = { key, data };
    return JSON.parse(JSON.stringify(data));
  } catch {
    return emptyManpowerData();
  }
}

async function saveManpowerData(data, sourceFilename, opts = {}) {
  const targetDir = userFile(MANPOWER_DIR);
  await fsp.mkdir(targetDir, { recursive: true });
  const masterPath = path.join(targetDir, MANPOWER_MASTER_FILE);
  if (fs.existsSync(masterPath)) {
    const backupDir = path.join(targetDir, "backups");
    await fsp.mkdir(backupDir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    await fsp.copyFile(masterPath, path.join(backupDir, `Manpower-${stamp}.xlsx`));
    const backups = (await fsp.readdir(backupDir)).filter((f) => /^Manpower-.*\.xlsx$/.test(f)).sort();
    for (const old of backups.slice(0, Math.max(0, backups.length - MANPOWER_BACKUPS_KEEP))) {
      await fsp.unlink(path.join(backupDir, old)).catch(() => {});
    }
  }
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(manpowerToAoA(data.rows)), "2027");
  XLSX.writeFile(workbook, masterPath);
  cachedManpower = null;
  const published = await publishSharedMasterFile("manpower", masterPath, { ...opts, sourceFilename: sourceFilename || "" });
  const sessionFile = path.join(targetDir, "session.json");
  const previous = await readJson(sessionFile, {});
  const next = {
    ...previous,
    masterFile: MANPOWER_MASTER_FILE,
    masterUpdatedAt: new Date().toISOString(),
    sourceFile: sourceFilename || previous.sourceFile || null,
    counts: { people: data.rows.length },
    publishedOk: published.ok,
  };
  await writeJsonAtomic(sessionFile, next);
  return { published, session: next };
}

// Machine Profile persistence (desktop, 1.0.45). Mirrors the Knitting Team
// pattern: a LAN-share-backed master (publishSharedMasterFile + backups,
// last 5) with a bundled seed master under seed-data/ ("Machine
// Profile.xlsx", 322 machines, 12 Inactive from the file's M/C Status
// column V).
const MACHINE_PROFILE_DIR = "machine-profile";
const MACHINE_PROFILE_MASTER_FILE = "Machine Profile.xlsx";
const MACHINE_PROFILE_BACKUPS_KEEP = 5;

function readMachineProfileWorkbook(workbook) {
  const grids = workbook.SheetNames.map((name) => ({
    name,
    // raw: true + cellDates: true — the same read the web upload and the
    // seed builder use, so the stored master is identical either way.
    aoa: XLSX.utils.sheet_to_json(workbook.Sheets[name], { header: 1, defval: "", raw: true }),
  }));
  return parseMachineProfileGrids(grids);
}

let cachedMachineProfile = null; // { key, data }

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

async function loadMachineProfileData() {
  const masterPath = userFile(path.join(MACHINE_PROFILE_DIR, MACHINE_PROFILE_MASTER_FILE));
  let key = null;
  let sourcePath = masterPath;
  try {
    const stat = await fsp.stat(masterPath);
    key = `${stat.size}:${stat.mtimeMs}`;
  } catch {
    const seedPath = path.join(__dirname, "seed-data", MACHINE_PROFILE_MASTER_FILE);
    try {
      const seedStat = await fsp.stat(seedPath);
      key = `seed:${seedStat.size}:${seedStat.mtimeMs}`;
      sourcePath = seedPath;
    } catch {
      return emptyMachineProfileData();
    }
  }
  if (key && cachedMachineProfile && cachedMachineProfile.key === key) {
    return JSON.parse(JSON.stringify(cachedMachineProfile.data));
  }
  try {
    const workbook = XLSX.readFile(sourcePath, { cellDates: true, dense: true });
    const parsed = readMachineProfileWorkbook(workbook);
    if (!parsed.ok) return emptyMachineProfileData();
    const data = { rows: applyBundledMachineStatusRemarks(parsed.rows), meta: { sourceFile: MACHINE_PROFILE_MASTER_FILE, updatedAt: null } };
    cachedMachineProfile = { key, data };
    return JSON.parse(JSON.stringify(data));
  } catch {
    return emptyMachineProfileData();
  }
}

async function saveMachineProfileData(data, sourceFilename, opts = {}) {
  const targetDir = userFile(MACHINE_PROFILE_DIR);
  await fsp.mkdir(targetDir, { recursive: true });
  const masterPath = path.join(targetDir, MACHINE_PROFILE_MASTER_FILE);
  if (fs.existsSync(masterPath)) {
    const backupDir = path.join(targetDir, "backups");
    await fsp.mkdir(backupDir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    await fsp.copyFile(masterPath, path.join(backupDir, `Machine Profile-${stamp}.xlsx`));
    const backups = (await fsp.readdir(backupDir)).filter((f) => /^Machine Profile-.*\.xlsx$/.test(f)).sort();
    for (const old of backups.slice(0, Math.max(0, backups.length - MACHINE_PROFILE_BACKUPS_KEEP))) {
      await fsp.unlink(path.join(backupDir, old)).catch(() => {});
    }
  }
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(machineProfileToAoA(data.rows)), "Machine Profile");
  XLSX.writeFile(workbook, masterPath);
  cachedMachineProfile = null;
  const published = await publishSharedMasterFile("machineProfile", masterPath, { ...opts, sourceFilename: sourceFilename || "" });
  const sessionFile = path.join(targetDir, "session.json");
  const previous = await readJson(sessionFile, {});
  const next = {
    ...previous,
    masterFile: MACHINE_PROFILE_MASTER_FILE,
    masterUpdatedAt: new Date().toISOString(),
    sourceFile: sourceFilename || previous.sourceFile || null,
    counts: { machines: data.rows.length },
    publishedOk: published.ok,
  };
  await writeJsonAtomic(sessionFile, next);
  return { published, session: next };
}
// Salary visibility (1.0.66): ONLY the Main Admin sees salary —
// desktop and web. The per-user salary grants (all / own / floor /
// department) were removed; legacy manpowerSalary* grant ids are
// ignored and reveal nothing. Every manpower IPC strips salary per
// row through stripManpowerSalaryScoped() before responding, and the
// generated download carries a Salary column only for the Main
// Admin. The office LAN master keeps the salary data itself (for the
// Main Admin); nothing here deletes it. The web never carries salary.
async function manpowerSalaryScope(event) {
  const access = await accessForEvent(event);
  const employeeId = String(access.employeeId || access.username || "").trim().toLowerCase();
  if (access.role === "main_admin" && !access.mustChangePassword) {
    return { level: "all", employeeId };
  }
  return { level: "none", employeeId };
}
function manpowerSalaryVisibleFor(scope, row) {
  // 1.0.66: "all" is the Main Admin only; everyone else is "none".
  return Boolean(scope) && scope.level === "all";
}
// Per-row strip: returns copies with salary fields kept ONLY on rows the
// caller may see AND that actually have a salary value. A row with no
// salary at all (e.g. the AGM, whose salary is blank) carries no salary
// keys even for a caller whose scope would cover it — otherwise a
// "no salary anywhere in this response" check (and any consumer) sees
// empty salary fields for a person with nothing to show.
function stripManpowerSalaryScoped(rows, scope) {
  return (Array.isArray(rows) ? rows : []).map((row) => {
    const copy = { ...row };
    const hasValue = copy.salary != null
      || (copy.salaryByYear && Object.keys(copy.salaryByYear).length > 0);
    if (!manpowerSalaryVisibleFor(scope, row) || !hasValue) {
      delete copy.salary;
      delete copy.salaryYears;
      delete copy.salaryByYear;
      return copy;
    }
    copy.salaryByYear = { ...(row.salaryByYear || {}) };
    return copy;
  });
}

async function loadCache() {
  const snapshotPath = userFile("snapshot.json");
  let key = null;
  try {
    const stat = await fsp.stat(snapshotPath);
    key = `${stat.size}:${stat.mtimeMs}`;
  } catch {}
  if (key && cachedSnapshot && cachedSnapshot.key === key) {
    return { ...cachedSnapshot.value };
  }
  const snapshot = await readJson(snapshotPath, {
    version: "0",
    updatedAt: null,
    materials: [],
    summary: [],
    diaWiseSummary: [],
    diaWiseTotals: {},
    zSummary: [],
    zSummaryMeta: null,
    finishType: [],
    sources: {},
  });
  snapshot.materials = normalizeMaterialRows(snapshot.materials || []);
  if (!snapshot.diaWiseSummary?.length || !Object.keys(snapshot.diaWiseTotals || {}).length) {
    const seedFile = path.join(__dirname, "seed-data", "Circular Knitting.xls");
    try {
      const workbook = XLSX.readFile(seedFile, { cellDates: true, dense: true });
      if (!snapshot.diaWiseSummary?.length) snapshot.diaWiseSummary = readDiaWiseSummaryWorkbook(workbook);
      if (!Object.keys(snapshot.diaWiseTotals || {}).length) snapshot.diaWiseTotals = readDiaWiseTotalsWorkbook(workbook);
    } catch {
      snapshot.diaWiseSummary ||= [];
    }
  }
  if (key) cachedSnapshot = { key, value: snapshot };
  return { ...snapshot };
}

async function updateFromShare(force = false) {
  const config = await getConfig();
  let previous = await loadCache();
  let masterSync = { changes: [], masterKeys: [], versions: config.sharedMasterVersions || {} };
  try {
    masterSync = await syncSharedMasterFiles(config, force);
    // Z Summary sync writes the snapshot itself; reload so the copy
    // below cannot overwrite it with the pre-sync snapshot.
    if ((masterSync.masterKeys || []).includes("diaWiseSummary")) {
      cachedSnapshot = null;
      previous = await loadCache();
    }
  } catch {
    // Normal data updates can continue if the master manifest is temporarily unavailable.
  }
  let files;
  try {
    files = await findSourceFiles(config.sharePath, config);
  } catch (error) {
    // Master files may already have synced even when source-file
    // discovery fails — report that change instead of stale data.
    if (masterSync.changes.length) {
      await saveConfig({ sharedMasterVersions: masterSync.versions }).catch(() => {});
      return {
        ok: true, changed: true, masterKeys: masterSync.masterKeys || [],
        message: `Update complete — ${masterSync.changes.join(", ")}`,
        snapshot: await loadCache(),
      };
    }
    return {
      ok: false,
      offline: true,
      message: `Shared folder is not available. Please connect to the office network and try again.`,
      error: error.message,
      snapshot: previous,
    };
  }

  if (!files.materials && !files.summary && !files.finishType && !masterSync.changes.length) {
    return {
      ok: false,
      offline: false,
      message: "No configured ZBOM data file was found.",
      snapshot: previous,
    };
  }

  const next = { ...previous, sources: { ...previous.sources } };
  const changes = [...masterSync.changes];

  for (const [kind, file] of Object.entries(files)) {
    if (!file) continue;
    const info = await fsp.stat(file.fullPath);
    const fingerprint = `${info.size}:${info.mtimeMs}`;
    if (!force && previous.sources?.[kind]?.fingerprint === fingerprint) continue;
    // An online master applied after this file was written wins over
    // the older share/local file (1.0.100 stale-overwrite guard).
    const masterKey = { materials: "fabricMaster", summary: "summary", finishType: "finishType" }[kind];
    const appliedAtMs = masterKey && config.masterAppliedAt?.[masterKey]
      ? Date.parse(config.masterAppliedAt[masterKey]) : 0;
    if (!force && appliedAtMs && info.mtimeMs < appliedAtMs - 2000) continue;
    next[kind] = readWorkbook(file.fullPath, kind);
    if (kind === "summary") {
      const workbook = XLSX.readFile(file.fullPath, { cellDates: true, dense: true });
      next.diaWiseSummary = readDiaWiseSummaryWorkbook(workbook);
      next.diaWiseTotals = readDiaWiseTotalsWorkbook(workbook);
    }
    next.sources[kind] = {
      filename: file.name,
      size: info.size,
      modifiedAt: info.mtime.toISOString(),
      fingerprint,
    };
    const diaSummaryNote = kind === "summary" && next.diaWiseSummary?.length
      ? `, ${next.diaWiseSummary.length.toLocaleString()} dia summary rows`
      : "";
    changes.push(`${file.name}: ${next[kind].length.toLocaleString()} records${diaSummaryNote}`);
  }

  if (!changes.length) {
    await saveConfig({ sharedMasterVersions: masterSync.versions });
    return { ok: true, changed: false, message: "Your offline data is already up to date.", snapshot: previous };
  }

  next.version = String(Date.now());
  next.updatedAt = new Date().toISOString();
  await writeJsonAtomic(userFile("snapshot.json"), next);
  await saveConfig({ sources: next.sources, sharedMasterVersions: masterSync.versions });
  return {
    ok: true,
    changed: true,
    message: `Update complete — ${changes.join(", ")}`,
    snapshot: next,
  };
}

const MASTER_CONTROL_ROLES = new Set(["power_user", "master_user", "department_head", "admin", "main_admin"]);

async function requireMasterControl(event) {
  const access = await accessForEvent(event);
  if (access.mustChangePassword) {
    return { ok: false, code: "must-change-password", message: "Please set a new password first — a temporary-password sign-in can only change the password." };
  }
  if (!MASTER_CONTROL_ROLES.has(access.role) && !(access.permissions || []).includes("upload")) {
    return { ok: false, message: "Upload permission is required to manage master files." };
  }
  return { ok: true, access };
}

const MASTER_SECTION_KIND = {
  materials: "materials",
  finishType: "finishType",
  summary: "summary",
  diaWiseSummary: "summary",
};
const MASTER_SECTION_DEFAULT_FILE = {
  materials: "Fabric Material Code.xlsx",
  finishType: "Finish Type Short Name.xlsx",
  summary: "Circular Knitting.xlsx",
  diaWiseSummary: "Circular Knitting.xlsx",
};
const MASTER_SECTION_LOCAL_FILE = {
  codeRequirement: ["master-files", "Code Requirement.xlsx"],
  routingUploadFormat: ["routing", "Routing Master.xlsx"],
  zkngMaterialUpload: ["zkng", "ZKNG Master.xlsx"],
  lsmwBomUpload: ["lsmw-bom", "LSMW BOM Upload Master File.xlsx"],
};
const SHARED_MASTER_FILES = {
  codeRequirement: { local: ["master-files", "Code Requirement.xlsx"], file: "Code Requirement.xlsx" },
  routingUploadFormat: { local: ["routing", "Routing Master.xlsx"], file: "Routing Master.xlsx" },
  zkngMaterialUpload: { local: ["zkng", "ZKNG Master.xlsx"], file: "ZKNG Master.xlsx" },
  lsmwBomUpload: { local: ["lsmw-bom", "LSMW BOM Upload Master File.xlsx"], file: "LSMW BOM Upload Master File.xlsx" },
  characteristicsUpload: { local: ["characteristics", "Characteristics Master.xlsx"], file: "Characteristics Master.xlsx" },
  yarnBomCheck: { local: ["yarn-master", "Yarn for BOM Check.xlsx"], file: "Yarn for BOM Check.xlsx" },
  sapAssistant: { local: ["sap-assistant", "SAP Assistant.xlsx"], file: "SAP Assistant.xlsx" },
  manpower: { local: ["manpower", "Manpower.xlsx"], file: "Manpower.xlsx" },
  machineProfile: { local: ["machine-profile", "Machine Profile.xlsx"], file: "Machine Profile.xlsx" },
  // Snapshot masters (1.0.100): previously a desktop upload of these
  // stayed on the uploading PC only. Now they publish to the share
  // like every other master (Z Summary as JSON rows + meta).
  materials: { local: ["master-files", "Fabric Material Code.xlsx"], file: "Fabric Material Code.xlsx" },
  summary: { local: ["master-files", "Circular Knitting.xlsx"], file: "Circular Knitting.xlsx" },
  finishType: { local: ["master-files", "Finish Type Short Name.xlsx"], file: "Finish Type Short Name.xlsx" },
  diaWiseSummary: { local: ["master-files", "Z Summary.json"], file: "Z Summary.json" },
  knittingSop: { local: ["knitting-sop", "Knitting SOP.json"], file: "Knitting SOP.json" },
  subcontractStatus: { local: ["subcontract-status", "Subcontract Status.json"], file: "Subcontract Status.json" },
};
// Desktop section id -> online master key (api/_masters.cjs).
const MASTER_ONLINE_KEYS = {
  codeRequirement: "codeRequirement",
  routingUploadFormat: "routing",
  zkngMaterialUpload: "zkng",
  lsmwBomUpload: "lsmwBom",
  characteristicsUpload: "characteristics",
  yarnBomCheck: "yarnBomCheck",
  sapAssistant: "sapAssistant",
  manpower: "manpower",
  machineProfile: "machineProfile",
  materials: "fabricMaster",
  summary: "summary",
  finishType: "finishType",
  diaWiseSummary: "diaWiseSummary",
  knittingSop: "knittingSop",
  subcontractStatus: "subcontractStatus",
};
const MASTER_LABELS = {
  manpower: "Knitting Team", machineProfile: "Machine Profile",
  sapAssistant: "SAP Assistant", diaWiseSummary: "Dia Wise Summary (Z Summary)",
  zkng: "ZKNG Master", lsmwBom: "LSMW BOM Master", routing: "ROUTING Master",
  characteristics: "Characteristics Master", finishType: "Finish Type Short Name",
  summary: "Circular Knitting Summary", codeRequirement: "Code Requirement File",
  yarnBomCheck: "Yarn for BOM Check", fabricMaster: "Fabric Master",
  departments: "Departments", knittingSop: "Knitting SOP", subcontractStatus: "Subcontract Status",
};

// ---------------------------------------------------------------------------
// Master propagation (1.0.100). Root cause of "Admin uploads, other
// users do not receive it": desktop uploads published only to the LAN
// share (Z Summary not even that), website uploads only to Supabase,
// and already-open sessions refreshed at most every 60s (and only
// the snapshot). Now: every desktop master save publishes LAN +
// online (queued + retried when offline / not connected), and every
// signed-in desktop polls LAN manifest + online versions every
// 5 seconds and applies changes to the open module. Salary is
// stripped before any online publish and preserved on merge.
// ---------------------------------------------------------------------------
async function masterSyncConfigPatch(patchFn) {
  const config = await getConfig();
  const next = {
    onlineMasterVersions: { ...(config.onlineMasterVersions || {}) },
    masterAppliedAt: { ...(config.masterAppliedAt || {}) },
    pendingMasterPublish: { ...(config.pendingMasterPublish || {}) },
    pendingMasterClear: { ...(config.pendingMasterClear || {}) },
    pendingSharedMasterPublish: { ...(config.pendingSharedMasterPublish || {}) },
    sharedMasterVersions: { ...(config.sharedMasterVersions || {}) },
  };
  patchFn(next);
  await saveConfig(next);
  return { ...config, ...next };
}
async function noteMasterApplied(key, at, onlineVersion) {
  const when = at || new Date().toISOString();
  await masterSyncConfigPatch((next) => {
    if (!next.masterAppliedAt[key] || Date.parse(when) >= Date.parse(next.masterAppliedAt[key])) {
      next.masterAppliedAt[key] = when;
    }
    if (onlineVersion !== undefined) next.onlineMasterVersions[key] = onlineVersion || "none";
  }).catch(() => {});
}
function masterSessionToken() {
  return currentActiveSession?.onlineToken || currentActiveSession?.masterSyncToken || "";
}
async function queueMasterPublish(key, sourceFilename, queuedBy) {
  await masterSyncConfigPatch((next) => {
    next.pendingMasterPublish[key] = {
      queuedAt: new Date().toISOString(),
      sourceFilename: sourceFilename || "",
      queuedBy: queuedBy || currentActiveSession?.username || "",
    };
    delete next.pendingMasterClear[key];
    next.masterAppliedAt[key] = new Date().toISOString();
  }).catch(() => {});
}
async function queueMasterClear(key, queuedBy) {
  await masterSyncConfigPatch((next) => {
    next.pendingMasterClear[key] = {
      queuedAt: new Date().toISOString(),
      queuedBy: queuedBy || currentActiveSession?.username || "",
    };
    delete next.pendingMasterPublish[key];
    next.masterAppliedAt[key] = new Date().toISOString();
  }).catch(() => {});
}

function workbookGrid(filePath) {
  const workbook = XLSX.readFile(filePath, { cellDates: true, dense: true });
  const sheetName = workbook.SheetNames[0];
  const grid = XLSX.utils.sheet_to_json(workbook.Sheets[sheetName], {
    header: 1, defval: "", raw: false, dateNF: "dd.mm.yyyy",
  });
  return { workbook, sheetName, grid };
}
function uniqueHeaderNames(headerRow) {
  const seen = new Map();
  return (headerRow || []).map((value, index) => {
    const base = String(value ?? "").trim() || `Column ${index + 1}`;
    const count = (seen.get(base) || 0) + 1;
    seen.set(base, count);
    return count > 1 ? `${base} (${count})` : base;
  });
}

// Build the online payload for a master from current local data, in
// exactly the shape web/web-erp.js uploads (api/_masters.cjs
// validates + strips salary again server-side).
async function buildOnlineMasterPayload(key) {
  if (key === "manpower") {
    const data = await loadManpowerData();
    if (!data.rows.length) return null;
    return { payload: { rows: stripManpowerSalary(data.rows) }, sourceFilename: MANPOWER_MASTER_FILE };
  }
  if (key === "machineProfile") {
    const data = await loadMachineProfileData();
    if (!data.rows.length) return null;
    return { payload: { rows: data.rows }, sourceFilename: MACHINE_PROFILE_MASTER_FILE };
  }
  if (key === "sapAssistant") {
    const data = normalizeSapAssistantData(await loadSapAssistantData());
    const total = Object.values(data.tables || {}).reduce((n, t) => n + ((t && t.rows) ? t.rows.length : 0), 0);
    if (!total) return null;
    return { payload: { tables: data.tables, sheetOrder: data.sheetOrder }, sourceFilename: SAP_ASSISTANT_MASTER_FILE };
  }
  if (key === "diaWiseSummary") {
    const snapshot = await loadCache();
    if (!Array.isArray(snapshot.zSummary) || !snapshot.zSummary.length) return null;
    return {
      payload: { rows: snapshot.zSummary, meta: snapshot.zSummaryMeta || null },
      sourceFilename: snapshot.zSummaryMeta?.filename || "Z Summary",
    };
  }
  if (key === "summary" || key === "finishType") {
    const localFile = userFile(path.join("master-files", MASTER_SECTION_DEFAULT_FILE[key]));
    let rows = [];
    let sheetName = "";
    if (fs.existsSync(localFile)) {
      const workbook = XLSX.readFile(localFile, { cellDates: true, dense: true });
      sheetName = workbook.SheetNames[0];
      rows = key === "summary" ? readSummaryWorkbook(workbook) : readWorkbook(localFile);
    } else {
      const snapshot = await loadCache();
      rows = snapshot[key] || [];
    }
    if (!rows.length) return null;
    return { payload: { rows, sheetName }, sourceFilename: path.basename(localFile) };
  }
  if (key === "fabricMaster") {
    const localFile = userFile(path.join("master-files", MASTER_SECTION_DEFAULT_FILE.materials));
    let rows = [];
    if (fs.existsSync(localFile)) rows = readWorkbook(localFile, "materials");
    else rows = (await loadCache()).materials || [];
    if (!rows.length) return null;
    const columns = MATERIAL_COLUMN_ORDER.slice();
    const fabricRows = rows.map((row) => columns.map((column) => row[column] ?? ""));
    const gzipB64 = zlib.gzipSync(Buffer.from(JSON.stringify({
      generatedAt: new Date().toISOString(), columns, rows: fabricRows,
    }), "utf8")).toString("base64");
    return {
      payload: { gzipB64, columns, rowCount: fabricRows.length },
      sourceFilename: path.basename(localFile),
    };
  }
  if (key === "codeRequirement") {
    const localFile = userFile(path.join("master-files", "Code Requirement.xlsx"));
    if (!fs.existsSync(localFile)) return null;
    const { sheetName, grid } = workbookGrid(localFile);
    if (!grid.length) return null;
    return {
      payload: { rows: grid, sheetName, worksheetRange: "", columnWidths: [] },
      sourceFilename: path.basename(localFile),
    };
  }
  if (key === "zkng") {
    const localFile = userFile(path.join("zkng", "ZKNG Master.xlsx"));
    if (!fs.existsSync(localFile)) return null;
    const workbook = XLSX.readFile(localFile, { cellDates: true, dense: true });
    const sheetName = workbook.SheetNames[0];
    const ws = workbook.Sheets[sheetName];
    const cells = {};
    for (let r = 1; r <= 4; r += 1) {
      for (let c = 0; c < 162; c += 1) {
        const ref = XLSX.utils.encode_cell({ r: r - 1, c });
        const cell = ws[ref];
        if (!cell) continue;
        const out = {};
        if (cell.t !== undefined) out.t = cell.t;
        if (cell.f !== undefined) out.f = cell.f;
        if (cell.v !== undefined) out.v = cell.v instanceof Date ? cell.v.toISOString() : cell.v;
        if (cell.z !== undefined) out.z = cell.z;
        if (out.v !== undefined || out.f !== undefined) cells[ref] = out;
      }
    }
    if (!Object.keys(cells).length) return null;
    return {
      payload: { source: path.basename(localFile), sheetName, columns: 162, templateRow: 4, cells },
      sourceFilename: path.basename(localFile),
    };
  }
  if (key === "routing") {
    const localFile = userFile(path.join("routing", "Routing Master.xlsx"));
    if (!fs.existsSync(localFile)) return null;
    const { sheetName, grid } = workbookGrid(localFile);
    const entries = {};
    for (const masterRow of grid.slice(2)) {
      const link = (String(masterRow[1] || "").trim() + String(masterRow[2] || "").trim()
        + String(masterRow[3] || "").trim()).replace(/\s+/g, "").toLowerCase();
      if (!link || /^coming soon/i.test(link) || entries[link]) continue;
      entries[link] = {
        unit: String(masterRow[4] || "").trim(),
        workCentre: String(masterRow[5] || "").trim(),
        controlKey: String(masterRow[6] || "").trim(),
        operationDescription: String(masterRow[7] || "").trim(),
        baseQuantity: String(masterRow[8] || "").trim(),
      };
    }
    if (!Object.keys(entries).length) return null;
    return {
      payload: { source: path.basename(localFile), sheetName, entries, count: Object.keys(entries).length },
      sourceFilename: path.basename(localFile),
    };
  }
  if (key === "lsmwBom" || key === "characteristics") {
    const localFile = key === "lsmwBom"
      ? userFile(path.join("lsmw-bom", "LSMW BOM Upload Master File.xlsx"))
      : userFile(path.join("characteristics", "Characteristics Master.xlsx"));
    if (!fs.existsSync(localFile)) return null;
    const { sheetName, grid } = workbookGrid(localFile);
    return {
      payload: { rows: grid, sheetName, fileName: path.basename(localFile), rowCount: Math.max(0, grid.length - 1) },
      sourceFilename: path.basename(localFile),
    };
  }
  if (key === "yarnBomCheck") {
    const localFile = userFile(path.join("yarn-master", "Yarn for BOM Check.xlsx"));
    if (!fs.existsSync(localFile)) return null;
    const { grid } = workbookGrid(localFile);
    let headerIdx = -1;
    for (let i = 0; i < Math.min(5, grid.length); i += 1) {
      if ((grid[i] || []).some((c) => normalizedMaterialHeader(c) === "BOMCOMPONENT")) { headerIdx = i; break; }
    }
    if (headerIdx < 0) return null;
    const normed = (grid[headerIdx] || []).map((h) => normalizedMaterialHeader(h));
    const idx = {};
    for (const name of ["BOMCOMPONENT", "FABRICTYPE", "YARNCOUNT", "FIBRETYPE", "SPECIALTREATMENT", "BOMCOLOR", "SAPMATERIALDESCRIPTION"]) {
      const i = normed.indexOf(name);
      if (i >= 0) idx[name] = i;
    }
    if (idx.BOMCOMPONENT === undefined) return null;
    const seen = new Set();
    const rows = [];
    let total = 0;
    for (const gridRow of grid.slice(headerIdx + 1)) {
      const component = String(gridRow[idx.BOMCOMPONENT] ?? "").trim();
      if (!component) continue;
      total += 1;
      const norm = component.toLowerCase().replace(/\s+/g, " ");
      if (seen.has(norm)) continue;
      seen.add(norm);
      rows.push({
        fabricType: String(gridRow[idx.FABRICTYPE] ?? "").trim(),
        component,
        count: String(gridRow[idx.YARNCOUNT] ?? "").trim(),
        fibre: String(gridRow[idx.FIBRETYPE] ?? "").trim(),
        treatment: String(gridRow[idx.SPECIALTREATMENT] ?? "").trim(),
        color: String(gridRow[idx.BOMCOLOR] ?? "").trim(),
        sapDesc: idx.SAPMATERIALDESCRIPTION !== undefined ? String(gridRow[idx.SAPMATERIALDESCRIPTION] ?? "").trim() : "",
      });
    }
    if (!rows.length) return null;
    const meta = await readJson(userFile(path.join("yarn-master", "yarn-master.json")), null);
    return {
      payload: {
        rows,
        meta: meta || {
          file: "Yarn for BOM Check.xlsx", uploadedAt: new Date().toISOString(),
          rows: total, components: rows.length, duplicates: total - rows.length,
          sourceFileName: path.basename(localFile),
        },
        history: [],
      },
      sourceFilename: meta?.sourceFileName || path.basename(localFile),
    };
  }
  if (key === "knittingSop") {
    const data = await readJson(userFile(path.join("knitting-sop", "Knitting SOP.json")), null);
    if (!data || !Array.isArray(data.rows)) return null;
    return { payload: data, sourceFilename: "Knitting SOP.json" };
  }
  if (key === "subcontractStatus") {
    const data = await readJson(userFile(path.join("subcontract-status", "Subcontract Status.json")), null);
    if (!data || !Array.isArray(data.rows) || !data.rows.length) return null;
    return { payload: data, sourceFilename: "Subcontract Status.json" };
  }
  if (key === "departments") {
    const config = await getConfig();
    const registry = await loadAccessRegistry(config, true);
    const departments = (registry.departments || []).filter(Boolean);
    if (!departments.length) return null;
    return { payload: { rows: departments.map((name) => ({ name })) }, sourceFilename: "Departments" };
  }
  return null;
}

// Publish one master online now; queue for automatic retry when
// offline or when this session has no online token (Main Admin
// desktop password differs from the panel password — Settings >
// Online Master Sync connects once). Never claims success it did
// not get: the caller surfaces `message` to the Admin.
function onlinePublishNote(published) {
  if (!published?.online) return "";
  return published.online.ok
    ? " All users receive it within seconds."
    : (published.online.message ? ` ${published.online.message}` : "");
}
async function publishMasterOnline(key, opts = {}) {
  const label = MASTER_LABELS[key] || key;
  await queueMasterPublish(key, opts.sourceFilename || "", opts.queuedBy || "");
  const token = masterSessionToken();
  if (!token) {
    return {
      ok: false, queued: true,
      message: opts.lanOk === false
        ? `${label} online publish is queued — connect Online Master Sync in Settings (Main Admin) so website users receive it too.`
        : `${label} is published to office users. Online publish is queued — connect Online Master Sync in Settings (Main Admin) so website users receive it too.`,
    };
  }
  let built = null;
  try {
    built = await buildOnlineMasterPayload(key);
  } catch (error) {
    return { ok: false, queued: true, message: `${label} online publish is queued (${error.message}). It will retry automatically.` };
  }
  if (!built) {
    await masterSyncConfigPatch((next) => { delete next.pendingMasterPublish[key]; }).catch(() => {});
    return { ok: false, queued: false, message: `${label} has no data to publish online yet.` };
  }
  const config = await getConfig();
  const plainPayload = JSON.stringify(built.payload);
  const wirePayload = plainPayload.length > 900000 && !built.payload.gzipB64
    ? { gzipPayloadB64: zlib.gzipSync(Buffer.from(plainPayload)).toString("base64") }
    : built.payload;
  const result = await onlineApiPost(config, "/api/masters/publish", {
    key, payload: wirePayload,
    sourceFilename: opts.sourceFilename || built.sourceFilename || "",
  }, token, 30000);
  if (result.reachable && result.data?.ok) {
    const updatedAt = result.data.master?.updatedAt || new Date().toISOString();
    await masterSyncConfigPatch((next) => {
      delete next.pendingMasterPublish[key];
      next.onlineMasterVersions[key] = updatedAt;
      next.masterAppliedAt[key] = updatedAt;
    }).catch(() => {});
    return { ok: true, message: `${label} published — all users receive it within seconds.` };
  }
  const reason = !result.reachable
    ? "no internet connection"
    : (result.data?.message || `online publish failed (${result.status})`);
  return {
    ok: false, queued: true,
    message: opts.lanOk === false
      ? `${label} online publish is queued (${reason}) and will retry automatically.`
      : `${label} is published to office users. Online publish is queued (${reason}) and will retry automatically.`,
  };
}
async function clearMasterOnline(key, opts = {}) {
  const label = MASTER_LABELS[key] || key;
  await queueMasterClear(key, opts.queuedBy || "");
  const token = masterSessionToken();
  if (!token) {
    return { ok: false, queued: true, message: `${label} cleared for office users. Online clear is queued — connect Online Master Sync in Settings (Main Admin).` };
  }
  const config = await getConfig();
  const result = await onlineApiPost(config, "/api/masters/clear", { key }, token, 15000);
  if (result.reachable && result.data?.ok) {
    await masterSyncConfigPatch((next) => {
      delete next.pendingMasterClear[key];
      next.onlineMasterVersions[key] = "none";
    }).catch(() => {});
    return { ok: true, message: `${label} cleared for all users.` };
  }
  return { ok: false, queued: true, message: `${label} cleared for office users. Online clear is queued and will retry automatically.` };
}
// Retry queued publishes/clears (called from the 5s poll). Only a
// session that may upload attempts it; the server re-checks anyway.
async function retryPendingMasterPublish(access) {
  const config = await getConfig();
  const pendingPublish = Object.keys(config.pendingMasterPublish || {});
  const pendingClear = Object.keys(config.pendingMasterClear || {});
  if (!pendingPublish.length && !pendingClear.length) return [];
  if (!masterSessionToken()) return [];
  const role = access?.role || "";
  if (!["master_user", "admin", "main_admin", "company_admin", "power_user", "department_head"].includes(role)) return [];
  const done = [];
  for (const key of pendingPublish) {
    const entry = (await getConfig()).pendingMasterPublish?.[key];
    if (!entry) continue;
    const result = await publishMasterOnline(key, { sourceFilename: entry.sourceFilename || "" }).catch(() => null);
    if (result?.ok) done.push(key);
  }
  for (const key of pendingClear) {
    const result = await clearMasterOnline(key).catch(() => null);
    if (result?.ok) done.push(key);
  }
  return done;
}

async function writeLocalWorkbook(filePath, sheetName, aoa) {
  await fsp.mkdir(path.dirname(filePath), { recursive: true });
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(aoa), sheetName || "Sheet1");
  XLSX.writeFile(workbook, filePath);
}
async function updateMasterSessionMeta(dir, patch) {
  const sessionFile = userFile(path.join(dir, "session.json"));
  const previous = await readJson(sessionFile, {});
  await writeJsonAtomic(sessionFile, { ...previous, ...patch }).catch(() => {});
}

// Apply one online master payload locally (website -> desktop).
// Merge masters merge (salary preserved); replace masters replace.
// LAN publish afterwards only where reconstruction is lossless
// (Knitting Team/Machine/SAP/Z Summary) so other office PCs get it too.
async function applyOnlineMaster(key, payload, info) {
  const sourceName = info?.sourceFilename || MASTER_LABELS[key] || key;
  const updatedAt = info?.updatedAt || new Date().toISOString();
  if (key === "manpower") {
    const existing = await loadManpowerData();
    const incoming = { rows: userUpdate.stripSalaryKeys(payload.rows || []) };
    const merged = (Date.parse(updatedAt || "") || 0) <= Date.parse(MP_BUNDLED_SEED_STAMP)
      ? replaceManpowerData(incoming, existing)
      : mergeManpowerData(existing, incoming);
    await saveManpowerData(merged.data, sourceName, { skipOnline: true });
  } else if (key === "machineProfile") {
    const existing = await loadMachineProfileData();
    const merged = mergeMachineProfileData(existing, { rows: payload.rows || [] });
    await saveMachineProfileData(merged.data, sourceName, { skipOnline: true });
  } else if (key === "sapAssistant") {
    const existing = await loadSapAssistantData();
    const merged = mergeSapAssistantData(existing, payload);
    await saveSapAssistantData(merged.data, sourceName, { skipOnline: true });
  } else if (key === "diaWiseSummary") {
    const snapshot = await loadCache();
    snapshot.zSummary = payload.rows || [];
    snapshot.zSummaryMeta = payload.meta || {
      filename: sourceName, uploadedAt: updatedAt,
      rowCount: snapshot.zSummary.length,
      hasBoking: snapshot.zSummary.some((r) => r && (r.Boking === "MRP" || r.Boking === "TBC")),
    };
    snapshot.sources = snapshot.sources || {};
    snapshot.sources.zSummary = { filename: sourceName, size: 0, modifiedAt: updatedAt };
    snapshot.version = String(Date.now());
    snapshot.updatedAt = new Date().toISOString();
    await writeJsonAtomic(userFile("snapshot.json"), snapshot);
    cachedSnapshot = null;
    const localJson = userFile(path.join("master-files", "Z Summary.json"));
    await writeJsonAtomic(localJson, { rows: snapshot.zSummary, meta: snapshot.zSummaryMeta });
    await publishSharedMasterFile("diaWiseSummary", localJson, { skipOnline: true, publishedAt: updatedAt }).catch(() => {});
  } else if (key === "summary" || key === "finishType") {
    const snapshot = await loadCache();
    snapshot[key] = payload.rows || [];
    snapshot.sources = snapshot.sources || {};
    snapshot.sources[key] = { filename: sourceName, sheet: payload.sheetName || "", modifiedAt: updatedAt };
    snapshot.version = String(Date.now());
    snapshot.updatedAt = new Date().toISOString();
    await writeJsonAtomic(userFile("snapshot.json"), snapshot);
    cachedSnapshot = null;
  } else if (key === "fabricMaster") {
    const index = JSON.parse(zlib.gunzipSync(Buffer.from(payload.gzipB64 || "", "base64")).toString("utf8"));
    const columns = index.columns || payload.columns || [];
    const rows = (index.rows || []).map((arr) => Object.fromEntries(columns.map((c, i) => [c, arr[i] ?? ""])));
    const snapshot = await loadCache();
    snapshot.materials = normalizeMaterialRows(rows);
    snapshot.sources = snapshot.sources || {};
    snapshot.sources.materials = { filename: sourceName, sheet: "Mastar file", modifiedAt: updatedAt };
    snapshot.version = String(Date.now());
    snapshot.updatedAt = new Date().toISOString();
    await writeJsonAtomic(userFile("snapshot.json"), snapshot);
    cachedSnapshot = null;
  } else if (key === "codeRequirement") {
    await writeLocalWorkbook(
      userFile(path.join("master-files", "Code Requirement.xlsx")),
      payload.sheetName || "Sheet1", payload.rows || []);
  } else if (key === "zkng") {
    const sheet = {};
    let maxRow = 0;
    let maxCol = 0;
    for (const [ref, cell] of Object.entries(payload.cells || {})) {
      sheet[ref] = { ...cell };
      const pos = XLSX.utils.decode_cell(ref);
      maxRow = Math.max(maxRow, pos.r);
      maxCol = Math.max(maxCol, pos.c);
    }
    sheet["!ref"] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: maxRow, c: maxCol } });
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, sheet, payload.sheetName || "Sheet1");
    const target = userFile(path.join("zkng", "ZKNG Master.xlsx"));
    await fsp.mkdir(path.dirname(target), { recursive: true });
    XLSX.writeFile(workbook, target);
    await updateMasterSessionMeta("zkng", { masterFile: sourceName, masterUpdatedAt: updatedAt });
  } else if (key === "routing") {
    const aoa = [[], ["", "Link 1", "Link 2", "Link 3", "Unit", "Work Centre", "Control Key", "Operation Description", "Base Quantity"]];
    for (const [link, entry] of Object.entries(payload.entries || {})) {
      aoa.push(["", link, "", "", entry.unit || "", entry.workCentre || "", entry.controlKey || "", entry.operationDescription || "", entry.baseQuantity || ""]);
    }
    await writeLocalWorkbook(userFile(path.join("routing", "Routing Master.xlsx")), payload.sheetName || "Sheet1", aoa);
    await updateMasterSessionMeta("routing", { masterFile: sourceName, masterUpdatedAt: updatedAt });
  } else if (key === "lsmwBom" || key === "characteristics") {
    const isLsmw = key === "lsmwBom";
    const target = userFile(path.join(isLsmw ? "lsmw-bom" : "characteristics", isLsmw ? "LSMW BOM Upload Master File.xlsx" : "Characteristics Master.xlsx"));
    if (Array.isArray(payload.rows) && payload.rows.length && Array.isArray(payload.rows[0])) {
      await writeLocalWorkbook(target, payload.sheetName || "Sheet1", payload.rows);
      await publishSharedMasterFile(isLsmw ? "lsmwBomUpload" : "characteristicsUpload", target, { skipOnline: true, publishedAt: updatedAt }).catch(() => {});
    }
    await updateMasterSessionMeta(isLsmw ? "lsmw-bom" : "characteristics", { masterFile: sourceName, masterUpdatedAt: updatedAt });
  } else if (key === "yarnBomCheck") {
    const aoa = [["Fabric Type", "BOM COMPONENT", "YARN COUNT", "FIBRE TYPE", "SPECIAL TREATMENT", "BOM COLOR", "SAP Material Description"]];
    for (const entry of payload.rows || []) {
      aoa.push([entry.fabricType || "", entry.component || "", entry.count || "", entry.fibre || "", entry.treatment || "", entry.color || "", entry.sapDesc || ""]);
    }
    const target = userFile(path.join("yarn-master", "Yarn for BOM Check.xlsx"));
    await writeLocalWorkbook(target, "Sheet1", aoa);
    const stat = await fsp.stat(target).catch(() => null);
    await writeJsonAtomic(userFile(path.join("yarn-master", "yarn-master.json")), {
      ...(payload.meta || {}),
      file: "Yarn for BOM Check.xlsx",
      uploadedAt: updatedAt,
      sourceFileName: sourceName,
      size: stat?.size || 0,
      mtimeMs: stat?.mtimeMs || Date.now(),
    }).catch(() => {});
  } else if (key === "knittingSop") {
    const localJson = userFile(path.join("knitting-sop", "Knitting SOP.json"));
    await writeJsonAtomic(localJson, payload);
    await publishSharedMasterFile("knittingSop", localJson, { skipOnline: true, publishedAt: updatedAt }).catch(() => {});
  } else if (key === "subcontractStatus") {
    const localJson = userFile(path.join("subcontract-status", "Subcontract Status.json"));
    await writeJsonAtomic(localJson, payload);
    await publishSharedMasterFile("subcontractStatus", localJson, { skipOnline: true, publishedAt: updatedAt }).catch(() => {});
  } else if (key === "departments") {
    const names = (payload.rows || []).map((r) => r && r.name).filter(Boolean);
    if (names.length) {
      const cache = await readJson(userFile("access-cache.json"), null);
      if (cache) {
        cache.departments = names;
        await writeJsonAtomic(userFile("access-cache.json"), cache).catch(() => {});
      }
    }
  }
  await noteMasterApplied(key, updatedAt, updatedAt);
}

async function applyOnlineMasterClear(key) {
  const snapshotKeys = { diaWiseSummary: "zSummary", summary: "summary", finishType: "finishType", fabricMaster: "materials" };
  if (snapshotKeys[key]) {
    const snapshot = await loadCache();
    snapshot[snapshotKeys[key]] = [];
    if (key === "diaWiseSummary") snapshot.zSummaryMeta = null;
    if (snapshot.sources) delete snapshot.sources[key === "fabricMaster" ? "materials" : key];
    snapshot.version = String(Date.now());
    snapshot.updatedAt = new Date().toISOString();
    await writeJsonAtomic(userFile("snapshot.json"), snapshot);
    cachedSnapshot = null;
  }
  const localFiles = {
    manpower: path.join(MANPOWER_DIR, MANPOWER_MASTER_FILE),
    machineProfile: path.join(MACHINE_PROFILE_DIR, MACHINE_PROFILE_MASTER_FILE),
    sapAssistant: path.join(SAP_ASSISTANT_DIR, SAP_ASSISTANT_MASTER_FILE),
    codeRequirement: path.join("master-files", "Code Requirement.xlsx"),
    zkng: path.join("zkng", "ZKNG Master.xlsx"),
    routing: path.join("routing", "Routing Master.xlsx"),
    yarnBomCheck: path.join("yarn-master", "Yarn for BOM Check.xlsx"),
    diaWiseSummary: path.join("master-files", "Z Summary.json"),
    knittingSop: path.join("knitting-sop", "Knitting SOP.json"),
    subcontractStatus: path.join("subcontract-status", "Subcontract Status.json"),
  };
  if (localFiles[key]) await fsp.unlink(userFile(localFiles[key])).catch(() => {});
  if (key === "manpower") cachedManpower = null;
  if (key === "machineProfile") cachedMachineProfile = null;
  if (key === "sapAssistant") cachedSapAssistant = null;
  await noteMasterApplied(key, new Date().toISOString(), "none");
}

let masterCheckInFlight = false;
// The 5-second propagation check (renderer poll -> this IPC):
// LAN manifest sync + queued publish retry + online versions apply.
async function checkMasterUpdatesMain(event) {
  const session = sessionForEvent(event, false);
  if (!session || session.mustChangePassword) return { ok: true, changed: [] };
  if (masterCheckInFlight) return { ok: true, changed: [], busy: true };
  masterCheckInFlight = true;
  try {
    const access = await accessForEvent(event);
    const changed = [];
    const seen = new Set();
    const markChanged = (key) => {
      if (!key || seen.has(key)) return;
      seen.add(key);
      changed.push({ key, label: MASTER_LABELS[key] || key });
    };
    // 1) LAN share masters.
    let config = await getConfig();
    try {
      const lan = await syncSharedMasterFiles(config, false);
      for (const key of lan.masterKeys || []) markChanged(key);
      if ((lan.masterKeys || []).length) {
        await masterSyncConfigPatch((next) => { next.sharedMasterVersions = lan.versions; }).catch(() => {});
        // Snapshot masters copied from the share need a snapshot reload.
        if (lan.masterKeys.some((k) => ["fabricMaster", "summary", "finishType"].includes(k))) {
          await updateFromShare(false).catch(() => {});
        }
      }
    } catch { /* share unreachable: online path below still runs */ }
    // 1b) Queued LAN publishes (share was unwritable at upload).
    await retryPendingSharedMasterPublish().catch(() => {});
    // 2) Queued online publishes/clears from this PC.
    await retryPendingMasterPublish(access).catch(() => {});
    // 3) Online versions.
    const token = masterSessionToken();
    config = await getConfig();
    if (token) {
      const versionsResult = await onlineApiGet(config, "/api/masters/versions", token, 8000);
      if (versionsResult.reachable && versionsResult.data?.ok) {
        const versions = versionsResult.data.versions || {};
        const known = { ...(config.onlineMasterVersions || {}) };
        const appliedAt = { ...(config.masterAppliedAt || {}) };
        const pending = config.pendingMasterPublish || {};
        for (const key of Object.keys(MASTER_LABELS)) {
          const info = versions[key] || null;
          const serverVersion = info ? (info.updatedAt || "uploaded") : "none";
          if (known[key] === serverVersion) continue;
          // A newer local upload still queued must not be overwritten
          // by an older online master.
          if (pending[key] && info
            && Date.parse(pending[key].queuedAt) >= Date.parse(info.updatedAt || 0)) {
            continue;
          }
          if (!info) {
            if (known[key] === undefined) {
              await noteMasterApplied(key, appliedAt[key] || new Date().toISOString(), "none");
              continue;
            }
            if (known[key] !== "none") {
              await applyOnlineMasterClear(key).catch(() => {});
              markChanged(key);
            }
            continue;
          }
          const localAt = appliedAt[key] ? Date.parse(appliedAt[key]) : 0;
          const serverAt = Date.parse(info.updatedAt || 0);
          if (known[key] !== undefined && serverAt <= localAt) {
            await noteMasterApplied(key, appliedAt[key], serverVersion);
            continue;
          }
          if (known[key] === undefined && localAt && serverAt <= localAt) {
            await noteMasterApplied(key, appliedAt[key], serverVersion);
            continue;
          }
          const payloadResult = await onlineApiGet(config, `/api/masters/${key}`, token, 30000);
          if (payloadResult.reachable && payloadResult.data?.ok && payloadResult.data.payload) {
            await applyOnlineMaster(key, payloadResult.data.payload, {
              ...info,
              updatedAt: payloadResult.data.master?.updatedAt || info.updatedAt,
              sourceFilename: payloadResult.data.master?.sourceFilename || info.sourceFilename,
            });
            markChanged(key);
          }
        }
      }
    }
    const result = { ok: true, changed, onlineConnected: Boolean(token) };
    if (changed.length) {
      const snapshot = await loadCache();
      const moduleAccess = await effectiveModuleAccessForAccess(access);
      result.snapshot = sanitizeSnapshotForAccess(snapshot, access, moduleAccess);
      result.codeRequirementPreview = moduleAccess.codeRequirement === false
        ? { rows: [], file: "", sheetName: "" }
        : loadCodeRequirementPreview();
    }
    return result;
  } finally {
    masterCheckInFlight = false;
  }
}

async function retryPendingSharedMasterPublish() {
  const config = await getConfig();
  const pending = Object.keys(config.pendingSharedMasterPublish || {});
  for (const section of pending) {
    const definition = SHARED_MASTER_FILES[section];
    if (!definition) continue;
    const localPath = userFile(path.join(...definition.local));
    if (!fs.existsSync(localPath)) continue;
    await publishSharedMasterFile(section, localPath, { skipOnline: true }).catch(() => null);
  }
}
async function publishSharedMasterFile(section, localPath, opts = {}) {
  const definition = SHARED_MASTER_FILES[section];
  const onlineKey = MASTER_ONLINE_KEYS[section];
  if (!definition) {
    // No LAN file for this section: still publish online.
    if (onlineKey && !opts.skipOnline) {
      const online = await publishMasterOnline(onlineKey, opts).catch(() => null);
      return { ok: true, online };
    }
    return { ok: true };
  }
  let lanResult;
  try {
    const config = await getConfig();
    const folder = path.join(config.sharePath, "ZBOM-Master-Files");
    await fsp.mkdir(folder, { recursive: true });
    const destination = path.join(folder, definition.file);
    if (path.resolve(localPath).toLowerCase() !== path.resolve(destination).toLowerCase()) await fsp.copyFile(localPath, destination);
    const manifestPath = path.join(folder, "manifest.json");
    const manifest = await readJson(manifestPath, { files: {} });
    const publishedAt = opts.publishedAt || new Date().toISOString();
    manifest.files ||= {};
    manifest.files[section] = { file: definition.file, size: (await fsp.stat(destination)).size, publishedAt };
    manifest.updatedAt = publishedAt;
    await writeJsonAtomic(manifestPath, manifest);
    // This PC already has the newest copy: record the version so the
    // 5s poll does not re-copy it, and stamp appliedAt so an older
    // online/share copy can never overwrite this upload.
    await masterSyncConfigPatch((next) => {
      next.sharedMasterVersions[section] = publishedAt;
      if (onlineKey) next.masterAppliedAt[onlineKey] = publishedAt;
      delete next.pendingSharedMasterPublish[section];
    }).catch(() => {});
    lanResult = { ok: true, publishedAt };
  } catch (error) {
    // Share unreachable / no write permission (raw mkdir UNKNOWN on
    // Windows): keep the local master, queue the LAN publish for
    // automatic retry, and never surface the network path.
    await masterSyncConfigPatch((next) => {
      next.pendingSharedMasterPublish[section] = {
        queuedAt: new Date().toISOString(),
        sourceFilename: opts.sourceFilename || "",
      };
    }).catch(() => {});
    lanResult = { ok: false, queuedLan: true, message: "office share could not be written (share unavailable or no write permission) — saved on this computer and queued; it will publish automatically when the share is available" };
  }
  // Online publish (1.0.100) so website users receive it too. Even
  // when the LAN share is unreachable the online path still runs.
  if (onlineKey && !opts.skipOnline) {
    const online = await publishMasterOnline(onlineKey, { ...opts, lanOk: lanResult.ok }).catch(() => null);
    lanResult.online = online;
    if (online && !online.ok && online.message) {
      lanResult.message = lanResult.ok ? online.message : `${lanResult.message} ${online.message}`;
    } else if (online && online.ok && !lanResult.ok) {
      lanResult.message = `${lanResult.message} Online publish succeeded, so signed-in users receive it online.`;
    }
  }
  return lanResult;
}

// LAN tombstone for a cleared master (1.0.100) + online clear.
async function publishSharedMasterClear(section, opts = {}) {
  const definition = SHARED_MASTER_FILES[section];
  const onlineKey = MASTER_ONLINE_KEYS[section];
  let lanOk = true;
  if (definition) {
    try {
      const config = await getConfig();
      const folder = path.join(config.sharePath, "ZBOM-Master-Files");
      await fsp.mkdir(folder, { recursive: true });
      const manifestPath = path.join(folder, "manifest.json");
      const manifest = await readJson(manifestPath, { files: {} });
      const publishedAt = new Date().toISOString();
      manifest.files ||= {};
      manifest.files[section] = { file: definition.file, cleared: true, publishedAt };
      manifest.updatedAt = publishedAt;
      await writeJsonAtomic(manifestPath, manifest);
      await fsp.unlink(path.join(folder, definition.file)).catch(() => {});
      await masterSyncConfigPatch((next) => {
        next.sharedMasterVersions[section] = publishedAt;
        if (onlineKey) next.masterAppliedAt[onlineKey] = publishedAt;
      }).catch(() => {});
    } catch { lanOk = false; }
  }
  let online = null;
  if (onlineKey && !opts.skipOnline) online = await clearMasterOnline(onlineKey, opts).catch(() => null);
  return { ok: lanOk, online };
}

async function syncSharedMasterFiles(config, force = false) {
  const folder = path.join(config.sharePath, "ZBOM-Master-Files");
  const manifest = await readJson(path.join(folder, "manifest.json"), null);
  if (!manifest?.files) return { changes: [], masterKeys: [], versions: config.sharedMasterVersions || {} };
  const versions = { ...(config.sharedMasterVersions || {}) };
  const appliedAt = { ...(config.masterAppliedAt || {}) };
  const changes = [];
  const masterKeys = [];
  for (const [section, definition] of Object.entries(SHARED_MASTER_FILES)) {
    const entry = manifest.files[section];
    if (!entry?.file || (!force && versions[section] === entry.publishedAt)) continue;
    const onlineKey = MASTER_ONLINE_KEYS[section];
    const publishedMs = Date.parse(entry.publishedAt || 0) || 0;
    // Never let an older share copy overwrite a newer local/online
    // master (e.g. this PC uploaded while the share was unreachable).
    if (!force && onlineKey && appliedAt[onlineKey]
      && publishedMs && publishedMs < Date.parse(appliedAt[onlineKey])) {
      versions[section] = entry.publishedAt;
      continue;
    }
    const destination = userFile(path.join(...definition.local));
    if (entry.cleared) {
      await fsp.unlink(destination).catch(() => {});
      versions[section] = entry.publishedAt;
      if (onlineKey) {
        await applyOnlineMasterClear(onlineKey).catch(() => {});
        masterKeys.push(onlineKey);
      }
      changes.push(`${definition.file} cleared`);
      continue;
    }
    const source = path.join(folder, path.basename(entry.file));
    if (!fs.existsSync(source)) continue;
    await fsp.mkdir(path.dirname(destination), { recursive: true });
    await fsp.copyFile(source, destination);
    versions[section] = entry.publishedAt || String((await fsp.stat(source)).mtimeMs);
    if (section === "manpower") cachedManpower = null;
    if (section === "machineProfile") cachedMachineProfile = null;
    if (section === "sapAssistant") cachedSapAssistant = null;
    if (section === "diaWiseSummary") {
      // Z Summary JSON -> snapshot, so the open Dia module refreshes.
      const data = await readJson(destination, null);
      if (data && Array.isArray(data.rows)) {
        const snapshot = await loadCache();
        snapshot.zSummary = data.rows;
        snapshot.zSummaryMeta = data.meta || snapshot.zSummaryMeta;
        snapshot.sources = snapshot.sources || {};
        snapshot.sources.zSummary = {
          filename: data.meta?.filename || "Z Summary", size: 0,
          modifiedAt: entry.publishedAt || new Date().toISOString(),
        };
        snapshot.version = String(Date.now());
        snapshot.updatedAt = new Date().toISOString();
        await writeJsonAtomic(userFile("snapshot.json"), snapshot);
        cachedSnapshot = null;
      }
    }
    if (onlineKey) {
      masterKeys.push(onlineKey);
      await noteMasterApplied(onlineKey, entry.publishedAt || new Date().toISOString()).catch(() => {});
    }
    changes.push(`${definition.file} updated`);
  }
  return { changes, masterKeys, versions };
}

async function requireSecuredProcessor(event, payload = null) {
  const session = sessionForEvent(event);
  if (!session) {
    return { ok: false, message: "Access Restricted. Please log in as Master User or Admin to access this module." };
  }
  if (session.mustChangePassword) {
    return { ok: false, code: "must-change-password", message: "Please set a new password first — a temporary-password sign-in can only change the password." };
  }
  const access = await getCurrentAccess(session.username);
  const allowedRoles = new Set(["master_user", "admin", "main_admin"]);
  if (!allowedRoles.has(access.role)
      && !(payload && payload.viaMasterFileUpload && await hasMasterFileUpload(event))) {
    return { ok: false, message: "Access Restricted. Please log in as Master User or Admin to access this module." };
  }
  return { ok: true, access };
}


// Person photos (1.0.104): Admin AND Sub Admin (power_user) may upload
// photos one by one or in bulk, plus Master User / Main Admin.
async function requirePhotoEditor(event) {
  const session = sessionForEvent(event);
  if (!session) return { ok: false, message: "Access Restricted. Please log in as Admin or Sub Admin to upload person photos." };
  if (session.mustChangePassword) {
    return { ok: false, code: "must-change-password", message: "Please set a new password first — a temporary-password sign-in can only change the password." };
  }
  const access = await getCurrentAccess(session.username);
  if (!["power_user", "master_user", "admin", "main_admin"].includes(access.role)) {
    return { ok: false, message: "Access Restricted. Admin or Sub Admin only can upload person photos." };
  }
  return { ok: true, access };
}

// Knitting Team admin-only (1.0.115 user spec): only Admin/Main Admin
// see and use Upload Knitting Team File / Upload Photos / Photo Folder /
// Download Master, enforced in IPC too. Own profile photo stays allowed.
async function requireTeamAdmin(event, payload = null) {
  const session = sessionForEvent(event);
  if (!session) return { ok: false, message: "Access Restricted. Admin only." };
  if (session.mustChangePassword) return { ok: false, code: "must-change-password", message: "Please set a new password first." };
  const access = await getCurrentAccess(session.username);
  if (!["admin", "main_admin"].includes(access.role)
      && !(payload && payload.viaMasterFileUpload && await hasMasterFileUpload(event))) {
    return { ok: false, message: "Access Restricted. Admin only can upload or download Knitting Team data and photos." };
  }
  return { ok: true, access };
}

// Master upload staging (1.0.98): Upload first opens the file
// chooser; the chosen file is read/validated and held here, and the
// renderer then shows the Save bar (file name + preview). Nothing is
// applied until Save (applyStaged). Cancel drops the staged file.
const stagedMasterUploads = new Map();
async function defaultMasterUploadPreview(source) {
  const info = await fsp.stat(source);
  let detail = `${Math.max(1, Math.round(info.size / 1024)).toLocaleString()} KB`;
  try {
    const workbook = XLSX.readFile(source, { dense: true });
    const sheet = workbook.Sheets[workbook.SheetNames[0]];
    const rows = sheet ? XLSX.utils.sheet_to_json(sheet, { header: 1, defval: "" }).length : 0;
    detail += `, ${workbook.SheetNames.length} sheet${workbook.SheetNames.length === 1 ? "" : "s"}, ${rows.toLocaleString()} rows in first sheet`;
  } catch { /* preview detail is best-effort; apply re-validates */ }
  return detail;
}
async function chooseMasterUploadFile(key, payload, dialogOptions, previewFile) {
  if (payload?.cancelStaged) {
    stagedMasterUploads.delete(key);
    return { result: { ok: true, canceled: true, stagedCanceled: true } };
  }
  if (payload?.applyStaged) {
    const staged = stagedMasterUploads.get(key);
    stagedMasterUploads.delete(key);
    if (!staged) return { result: { ok: false, message: "No selected file to save. Please choose the file again." } };
    return { source: staged.source };
  }
  if (payload && typeof payload.fileDataBase64 === "string" && payload.fileDataBase64) {
    // One-workbook Master File Upload: renderer split one sheet into
    // its own workbook and sends the bytes; same staging/preview path.
    const safeName = path.basename(String(payload.fileName || "master.xlsx")).replace(/[^A-Za-z0-9._ -]/g, "_");
    const dir = userFile("master-upload-temp");
    await fsp.mkdir(dir, { recursive: true });
    const source = path.join(dir, safeName);
    await fsp.writeFile(source, Buffer.from(payload.fileDataBase64, "base64"));
    let preview = "";
    try {
      preview = previewFile ? await previewFile(source) : await defaultMasterUploadPreview(source);
    } catch (error) {
      return { result: { ok: false, message: `Could not read the file: ${error.message}` } };
    }
    if (preview && typeof preview === "object") {
      if (preview.ok === false) return { result: preview };
      preview = preview.preview || "";
    }
    if (payload.stageOnly) {
      stagedMasterUploads.set(key, { source });
      return { result: { ok: true, staged: true, fileName: safeName, preview: String(preview || ""), message: `File selected: ${safeName}` } };
    }
    return { source };
  }
  const result = await dialog.showOpenDialog(mainWindow, dialogOptions);
  if (result.canceled || !result.filePaths.length) return { result: { ok: false, canceled: true } };
  const source = result.filePaths[0];
  let preview = "";
  try {
    preview = previewFile ? await previewFile(source) : await defaultMasterUploadPreview(source);
  } catch (error) {
    return { result: { ok: false, message: `Could not read the file: ${error.message}` } };
  }
  if (preview && typeof preview === "object") {
    if (preview.ok === false) return { result: preview };
    preview = preview.preview || "";
  }
  if (payload?.stageOnly) {
    stagedMasterUploads.set(key, { source });
    return { result: { ok: true, staged: true, fileName: path.basename(source), preview: String(preview || ""), message: `File selected: ${path.basename(source)}` } };
  }
  return { source };
}
function validateMasterWorkbook(source, kind) {
  try {
    const wb = XLSX.readFile(source, { cellDates: true, dense: true });
    const sheet = wb.Sheets[wb.SheetNames[0]];
    if (!sheet) return { ok: false, message: "No sheet found in this master file. Nothing was changed." };
    const grid = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: "", raw: true });
    const rows = grid.filter((r) => r.some((v) => String(v ?? "").trim() !== ""));
    if (rows.length < 2) return { ok: false, message: "This master file has no data rows. Nothing was changed." };
    const text = rows.slice(0, 5).flat().map((v) => String(v || "").toLowerCase()).join(" ");
    if (kind === "materials" && !(/description/.test(text) && /fabric type/.test(text))) return { ok: false, message: "Fabric Master header (DESCRIPTION / FABRIC TYPE) not found. Nothing was changed." };
    if (kind === "summary" && !(/buyer/.test(text) && /knitted|balance/.test(text))) return { ok: false, message: "Circular Knitting Summary header (Buyer / Knitted Qty) not found. Nothing was changed." };
    if (kind === "routing") {
      const entries = grid.slice(2).filter((r) => String(r[1]||"").trim() || String(r[2]||"").trim() || String(r[3]||"").trim());
      if (!entries.length) return { ok: false, message: "No ROUTING lookup rows found. Nothing was changed." };
      return { ok: true, preview: entries.length.toLocaleString() + " ROUTING rows" };
    }
    if (kind === "characteristics") {
      const found = grid.some((row) => {
        const cells = (row || []).map((v) => String(v ?? "").trim().toLowerCase());
        return cells.includes("material number") && cells.includes("plant");
      });
      if (!found) return { ok: false, message: "Characteristics Master header row (Material Number / Plant) not found. Nothing was changed." };
      return { ok: true, preview: rows.length.toLocaleString() + " rows" };
    }
    if (kind === "lsmwBom") {
      const labels = grid.map((row) => String(row?.[0] ?? "").trim().toLowerCase());
      if (!labels.includes("plant") || !labels.includes("bom usage")) {
        return { ok: false, message: "LSMW BOM Master fixed values (Plant / BOM Usage) not found. Nothing was changed." };
      }
      return { ok: true, preview: rows.length.toLocaleString() + " rows" };
    }
    if (kind === "zkng") {
      const row4 = (grid[3] || []).filter((v) => String(v ?? "").trim() !== "").length;
      if (row4 < 50) return { ok: false, message: "ZKNG template row 4 is missing or incomplete. Nothing was changed." };
      return { ok: true, preview: "ZKNG template, " + row4 + " template cells" };
    }
    return { ok: true, preview: rows.length.toLocaleString() + " rows" };
  } catch (error) { return { ok: false, message: "Could not read this master file: " + error.message + ". Nothing was changed." }; }
}
function parsedRowsPreview(readWorkbookFn, label) {
  return (source) => {
    const parsed = readWorkbookFn(XLSX.readFile(source, { cellDates: true, dense: true }));
    if (!parsed.ok) return parsed;
    const count = parsed.rows ? parsed.rows.length
      : Object.values(parsed.tables || {}).reduce((n, t) => n + ((t && t.rows) ? t.rows.length : 0), 0);
    return `${count.toLocaleString()} ${label} rows`;
  };
}

async function masterSectionTarget(section) {
  const normalized = String(section || "").trim();
  const localParts = MASTER_SECTION_LOCAL_FILE[normalized];
  if (localParts) return { section: normalized, target: userFile(path.join(...localParts)), kind: "local" };
  const dataKind = MASTER_SECTION_KIND[normalized];
  if (!dataKind) return null;
  return {
    section: normalized,
    dataKind,
    kind: "shared",
    target: userFile(path.join("master-files", MASTER_SECTION_DEFAULT_FILE[normalized])),
  };
}

async function clearMasterSection(section) {
  const resolved = await masterSectionTarget(section);
  if (!resolved) return { ok: false, message: "This section does not have a master-file control." };
  if (fs.existsSync(resolved.target)) await fsp.unlink(resolved.target);
  let clearedSnapshot;
  if (resolved.kind === "shared") {
    const snapshot = await loadCache();
    if (resolved.dataKind === "summary") {
      snapshot.summary = [];
      snapshot.diaWiseSummary = [];
      snapshot.diaWiseTotals = {};
    } else {
      snapshot[resolved.dataKind] = [];
    }
    delete snapshot.sources?.[resolved.dataKind];
    snapshot.version = String(Date.now());
    snapshot.updatedAt = new Date().toISOString();
    await writeJsonAtomic(userFile("snapshot.json"), snapshot);
    const config = await getConfig();
    await saveConfig({
      clearedMasterSections: { ...(config.clearedMasterSections || {}), [resolved.dataKind]: true },
    });
    clearedSnapshot = snapshot;
  }
  // Master propagation (1.0.100): clear reaches every other user too
  // (LAN tombstone + online clear, queued when offline).
  const clearSection = resolved.section === "diaWiseSummary" ? "summary" : resolved.section;
  const cleared = await publishSharedMasterClear(clearSection).catch(() => null);
  return {
    ok: true,
    message: "Old master file and its cached data were cleared successfully."
      + (cleared?.online?.ok ? " Cleared for all users."
        : cleared?.online?.message ? ` ${cleared.online.message}` : ""),
    snapshot: clearedSnapshot,
  };
}

async function uploadMasterSection(section, payload) {
  const resolved = await masterSectionTarget(section);
  if (!resolved) return { ok: false, message: "This section does not have a master-file control." };
  const chosen = await chooseMasterUploadFile(`master-section:${resolved.section}`, payload, {
    title: "Select the new master file",
    properties: ["openFile"],
    filters: [{ name: "Excel or CSV files", extensions: ["xlsx", "xls", "csv"] }],
  }, (src) => validateMasterWorkbook(src, resolved.section));
  if (chosen.result) return chosen.result;
  const source = chosen.source;
  const valid = validateMasterWorkbook(source, resolved.section);
  if (!valid.ok) return valid;
  await fsp.mkdir(path.dirname(resolved.target), { recursive: true });
  if (path.resolve(source).toLowerCase() !== path.resolve(resolved.target).toLowerCase()) {
    await fsp.copyFile(source, resolved.target);
  }
  const publishSection = resolved.section === "diaWiseSummary" ? "summary" : resolved.section;
  const published = await publishSharedMasterFile(publishSection, resolved.target, {
    sourceFilename: path.basename(source),
  });
  if (resolved.kind === "shared") {
    const config = await getConfig();
    await saveConfig({
      clearedMasterSections: { ...(config.clearedMasterSections || {}), [resolved.dataKind]: false },
    });
  }
  const update = resolved.kind === "shared" ? await updateFromShare(true) : null;
  return {
    ok: update ? update.ok : true,
    message: update?.ok === false ? update.message : published.ok
      ? "New master file uploaded, activated and published to all users."
        + (published.online && !published.online.ok && published.online.message ? ` ${published.online.message}` : "")
      : published.message,
    snapshot: update?.snapshot,
  };
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1024,
    minHeight: 650,
    backgroundColor: "#f5f6f7",
    title: "ZBOM",
    icon: path.join(__dirname, "renderer", "assets", "zcode.ico"),
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      // Spelling correction while typing (1.0.91): red underline
      // in the Messages composer + right-click suggestions below.
      spellcheck: true,
    },
  });
  mainWindow.setMenuBarVisibility(false);
  // Spellchecker languages: English always; Bengali too when the
  // platform dictionary offers it (Windows ships bn; Linux may
  // not). Only languages Electron reports as available are set.
  try {
    const ses = mainWindow.webContents.session;
    const available = ses.availableSpellCheckerLanguages || [];
    const wanted = ["en-US", "en-GB", "bn", "bn-BD"]
      .filter((lang) => available.includes(lang));
    const chosen = wanted.filter((lang) => lang.startsWith("en")).slice(0, 1)
      .concat(wanted.filter((lang) => lang.startsWith("bn")).slice(0, 1));
    if (chosen.length) ses.setSpellCheckerLanguages(chosen);
  } catch {}
  // Right-click menu: spelling suggestions + Add to dictionary on
  // a misspelled word, standard edit actions in text fields.
  // Voice messages (1.0.91): allow microphone capture in the app
  // window; other permission requests keep Electron's default.
  mainWindow.webContents.session.setPermissionRequestHandler(
    (_webContents, permission, callback) => {
      callback(["media", "notifications", "clipboard-read", "clipboard-sanitized-write"].includes(permission));
    });
  mainWindow.webContents.on("context-menu", (_event, params) => {
    const template = [];
    for (const suggestion of params.dictionarySuggestions || []) {
      template.push({
        label: suggestion,
        click: () => mainWindow.webContents.replaceMisspelling(suggestion),
      });
    }
    if (params.misspelledWord) {
      if (template.length) template.push({ type: "separator" });
      template.push({
        label: "Add to dictionary",
        click: () => mainWindow.webContents.session
          .addWordToSpellCheckerDictionary(params.misspelledWord),
      });
      template.push({ type: "separator" });
    }
    if (params.isEditable) {
      template.push(
        { role: "cut" }, { role: "copy" }, { role: "paste" },
        { type: "separator" }, { role: "selectAll" });
    } else if (params.selectionText) {
      template.push({ role: "copy" }, { type: "separator" }, { role: "selectAll" });
    }
    if (template.length) Menu.buildFromTemplate(template).popup();
  });
  mainWindow.on("focus", () => { try { mainWindow.flashFrame(false); } catch {} });
  // Downloads go straight to the Downloads folder with no Save dialog:
  // clicking a download button (Example File, Download Excel, exports,
  // ZKNG / LSMW / Routing ready files, ...) saves the file directly.
  // A number is added when the same name already exists, so an earlier
  // download is never overwritten.
  mainWindow.webContents.session.on("will-download", (_event, item) => {
    // Trial backstop (1.0.66): guest calculators are free for the
    // 7-day trial only. After expiry a guest cannot use the
    // calculators or download their files — sign-in/register only.
    // Private downloads are blocked at the IPC boundary regardless.
    if (!isSignedInNow() && getTrialStatus().expired) {
      _event.preventDefault();
      mainWindow.webContents.send("zbom:download-blocked-trial", { filename: item.getFilename() || "download" });
      return;
    }
    // Validity backstop: a signed-in user whose account expired cannot
    // download anything. The renderer checks first; this stops a
    // download that slips past the UI check.
    if (isSignedInNow() && validityGateSync()) {
      _event.preventDefault();
      mainWindow.webContents.send("zbom:download-blocked-validity", { filename: item.getFilename() || "download" });
      return;
    }
    try {
      const downloadsDir = app.getPath("downloads");
      const filename = item.getFilename() || "download";
      const ext = path.extname(filename);
      const base = path.basename(filename, ext);
      let candidate = path.join(downloadsDir, filename);
      let n = 1;
      while (fs.existsSync(candidate)) {
        n += 1;
        candidate = path.join(downloadsDir, `${base} (${n})${ext}`);
      }
      item.setSavePath(candidate);
      item.on("updated", (_e, state) => {
        if (state !== "progressing") return;
        const received = item.getReceivedBytes();
        const total = item.getTotalBytes();
        mainWindow.webContents.send("zbom:download-progress", {
          filename: item.getFilename(),
          received,
          total,
          percent: total > 0 ? Math.round((received / total) * 100) : null,
        });
      });
      item.on("done", (_e, state) => {
        if (state === "completed") {
          mainWindow.webContents.send("zbom:download-complete", {
            filename: item.getFilename(),
            path: item.getSavePath(),
          });
        } else {
          mainWindow.webContents.send("zbom:download-failed", {
            filename: item.getFilename(),
            state,
          });
        }
      });
    } catch {}
  });
  mainWindow.webContents.on("console-message", (_event, level, message, line, sourceId) => {
    try {
      const logLine = `[RENDERER ${level}] ${message} (${sourceId}:${line})\n`;
      fs.appendFileSync(userFile("renderer-debug.log"), logLine);
    } catch {}
  });
  mainWindow.loadFile(path.join(__dirname, "renderer", "index.html"), {
    query: isPreview ? { preview: "1" } : {},
  });
  mainWindow.once("ready-to-show", () => {
    mainWindow.show();
    mainWindow.focus();
    mainWindow.setAlwaysOnTop(true);
    mainWindow.setAlwaysOnTop(false);
  });

  if (isPreview) {
    let reloadTimer;
    previewWatcher = fs.watch(
      path.join(__dirname, "renderer"),
      { recursive: true },
      () => {
        clearTimeout(reloadTimer);
        reloadTimer = setTimeout(() => {
          if (mainWindow && !mainWindow.isDestroyed()) mainWindow.reload();
        }, 250);
      },
    );
  }
}

// Single instance (1.0.82): only one ZBOM may run at a time. Without
// this, double-clicking the shortcut again (or a copy left running
// after its shortcut was deleted) left extra ZBOM.exe processes
// alive with no visible window; closing the window quit only that
// copy, and the installer then failed with "ZBOM cannot be closed"
// because a process still held the installed files. A second launch
// now focuses the running window instead. There is no tray/background
// mode: closing the main window quits the app completely
// (window-all-closed below).
const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });
}

app.whenReady().then(async () => {
  if (!gotSingleInstanceLock) return;
  // Every app launch starts in Guest mode. The saved-accounts feature was
  // removed (2026-11-15): no login is ever saved on this computer, and any
  // saved-accounts.json left from an older version is deleted here.
  fsp.unlink(userFile("saved-accounts.json")).catch(() => {});
  authenticatedAdminSessions.clear();
  accountActivitySessions.clear();
  // Central IPC gate (1.0.66, Batch A2). Guest = public calculators
  // only: every private channel is refused here even if a renderer
  // path (or a signed-out denied/expired user) asks for it — the
  // visible nav lockdown is never the only half. A temporary-password
  // session may only change its password (plus the same public /
  // sign-in channels a guest may use). Signed-in sessions pass to the
  // per-handler role/grant/deny checks as before.
  const GUEST_ALLOWED_CHANNELS = new Set([
    "erp:get-state", "erp:get-access", "erp:get-trial-status",
    "erp:get-my-validity", "erp:get-network-status", "erp:admin-login",
    "erp:register-account", "erp:request-password-reset",
    "erp:try-remembered-login",
    "erp:has-remembered-login", "erp:forget-remembered-login",
    "erp:get-saved-signin", "erp:logout", "erp:get-reviews",
    "erp:check-software-update", "erp:check-online-update",
    "erp:install-online-update", "erp:auto-download-update",
    "erp:auto-update-status", "erp:restart-to-update",
    "erp:reload-app", "erp:record-usage",
    "erp:open-path", "erp:account-heartbeat",
  ]);
  const TEMP_ALLOWED_CHANNELS = new Set([
    ...GUEST_ALLOWED_CHANNELS, "erp:change-own-password",
  ]);
  const rawIpcHandle = ipcMain.handle.bind(ipcMain);
  ipcMain.handle = (channel, handler) => rawIpcHandle(channel, async (event, ...args) => {
    const session = sessionForEvent(event, false);
    if (!session && !GUEST_ALLOWED_CHANNELS.has(channel)) {
      return { ok: false, code: "sign-in-required", message: "Sign in to access this module. Guests can use the public calculators only." };
    }
    if (session?.mustChangePassword && !TEMP_ALLOWED_CHANNELS.has(channel)) {
      return { ok: false, code: "must-change-password", message: "Please set a new password first — a temporary-password sign-in can only change the password." };
    }
    return handler(event, ...args);
  });
  ipcMain.handle("erp:get-state", async (event) => {
    const access = await accessForEvent(event);
    const config = await getConfig();
    const [snapshot, departmentStatuses, departmentFiles, profileImage, codeRequirementPreview] = await Promise.all([
      loadCache(),
      loadDepartmentStatuses(config, access.allDepartments),
      loadDepartmentFiles(config, access.departments),
      profileImageDataUrl(access.username),
      Promise.resolve().then(() => loadCodeRequirementPreview()),
    ]);
    const moduleAccess = await effectiveModuleAccessForAccess(access);
    // IPC-level enforcement (1.0.66): private data never leaves the
    // main process for a guest / temporary-password session, and a
    // signed-in user loses every grant-locked or deny-disabled
    // module — even though the local offline cache still holds it.
    const lockedModules = GRANT_MODULES.filter((m) => moduleAccess[m.id] === false).map((m) => m.id);
    const guestLike = access.role === "guest" || access.mustChangePassword;
    return {
      config: publicConfigForAccess(config, access),
      snapshot: sanitizeSnapshotForAccess(snapshot, access, moduleAccess),
      appVersion: app.getVersion(),
      access,
      // Department NAMES only for guests (Create Account dropdown +
      // locked sidebar); statuses/files stay empty. Emptying this
      // broke department selection at account creation (1.0.84).
      departments: access.allDepartments,
      departmentStatuses: guestLike ? {} : departmentStatuses,
      departmentFiles: guestLike ? [] : departmentFiles,
      authenticated: adminAuthorized(event, access),
      profileImageDataUrl: guestLike ? "" : profileImage,
      profileImageUpdatedAt: guestLike ? "" : (config.profileImageUpdatedAt?.[String(access.username || "").toLowerCase()] || ""),
      codeRequirementPreview: guestLike || moduleAccess.codeRequirement === false
        ? { rows: [], file: "", sheetName: "" }
        : codeRequirementPreview,
      moduleAccess,
      modulePermissions: await effectivePermissionsForAccess(access),
      lockedModules,
    };
  });
  ipcMain.handle("erp:get-access", async (event) => {
    const access = await accessForEvent(event);
    const config = await getConfig();
    const moduleAccess = await effectiveModuleAccessForAccess(access);
    const lockedModules = GRANT_MODULES.filter((m) => moduleAccess[m.id] === false).map((m) => m.id);
    const guestLike = access.role === "guest" || access.mustChangePassword;
    return {
      access,
      departments: access.allDepartments,
      departmentStatuses: guestLike ? {} : await loadDepartmentStatuses(config, access.allDepartments),
      departmentFiles: guestLike ? [] : await loadDepartmentFiles(config, access.departments),
      authenticated: adminAuthorized(event, access),
      profileImageDataUrl: guestLike ? "" : await profileImageDataUrl(access.username),
      profileImageUpdatedAt: guestLike ? "" : (config.profileImageUpdatedAt?.[String(access.username || "").toLowerCase()] || ""),
      moduleAccess,
      modulePermissions: await effectivePermissionsForAccess(access),
      lockedModules,
      // User Usage Ranking (1.0.5): built from the activity log, so the
      // Admin panel shows recorded usage instead of always "0 USERS".
      // Private metadata — Main Admin only since 1.0.66.
      usageAnalytics: access.role === "main_admin" && !access.mustChangePassword
        ? await buildUsageAnalytics(config).catch(() => [])
        : [],
    };
  });
  // 7-Day Free Trial: status for this computer, and Main-Admin controls.
  ipcMain.handle("erp:get-trial-status", () => getTrialStatus());
  // Taskbar unread badge (1.0.77, WhatsApp-style): the renderer draws
  // the count badge (canvas PNG, capped 99+) and sends it here; main
  // sets it as the Windows taskbar overlay icon, clears it at zero,
  // and flashes the taskbar button briefly when the count grows while
  // the window is unfocused. setOverlayIcon is Windows-only — guarded
  // so other platforms simply skip it.
  ipcMain.handle("erp:set-unread-badge", (_event, payload) => {
    const count = Math.max(0, Math.floor(Number(payload?.count) || 0));
    const dataUrl = typeof payload?.dataUrl === "string" ? payload.dataUrl : "";
    if (!mainWindow || mainWindow.isDestroyed()) return { ok: false };
    try {
      if (count > 0 && dataUrl.startsWith("data:image/png;base64,") && dataUrl.length < 200000) {
        const image = nativeImage.createFromDataURL(dataUrl);
        if (!image.isEmpty() && typeof mainWindow.setOverlayIcon === "function") {
          mainWindow.setOverlayIcon(image, `${count} unread message${count === 1 ? "" : "s"}`);
        }
      } else if (typeof mainWindow.setOverlayIcon === "function") {
        mainWindow.setOverlayIcon(null, "");
      }
      if (count > lastUnreadBadgeCount && lastUnreadBadgeCount >= 0 && !mainWindow.isFocused()) {
        mainWindow.flashFrame(true);
      }
    } catch {}
    lastUnreadBadgeCount = count;
    return { ok: true, count };
  });

  ipcMain.handle("erp:reset-trial", async (event) => {
    const access = await accessForEvent(event);
    if (access.role !== "main_admin") return { ok: false, message: "Only the Main Admin can manage the free trial." };
    return { ok: true, trial: resetTrialRecord() };
  });
  ipcMain.handle("erp:extend-trial", async (event, days) => {
    const access = await accessForEvent(event);
    if (access.role !== "main_admin") return { ok: false, message: "Only the Main Admin can manage the free trial." };
    return { ok: true, trial: extendTrialRecord(days) };
  });
  // Account Validity: status for this user, recovery requests, Main-Admin renewal.
  ipcMain.handle("erp:get-my-validity", async (event) => {
    const session = sessionForEvent(event, false);
    if (!session) return { hasAccount: false, valid: true, guest: true, expired: false, validUntil: "", createdAt: "", daysLeft: 0, clockRollback: false };
    return getAccountValidityFor(session.username);
  });
  ipcMain.handle("erp:get-network-status", async () => {
    const config = await getConfig();
    const reachable = await isShareReachable(config);
    return { reachable, checkedAt: new Date().toISOString() };
  });
  ipcMain.handle("erp:request-account-recovery", async (event) => {
    const session = sessionForEvent(event, false);
    if (!session) return { ok: false, message: "Sign in before requesting account recovery." };
    const status = await getAccountValidityFor(session.username);
    if (!status.hasAccount) return { ok: false, message: "No account was found for this user." };
    if (status.isMainAdmin) return { ok: false, message: "The Main Admin account never expires." };
    if (status.valid) return { ok: false, message: "Your account is still valid — no recovery is needed." };
    const config = await getConfig();
    const requests = await loadRecoveryRequests(config);
    const key = String(status.employeeId || session.username).toLowerCase();
    const existing = requests.find((r) => String(r.employeeId || "").toLowerCase() === key && r.status === "pending");
    if (existing) return { ok: true, alreadyPending: true, request: existing, message: "Your recovery request is already waiting for the Admin." };
    const request = {
      id: `rec-${Date.now()}-${crypto.randomBytes(4).toString("hex")}`,
      employeeId: key,
      fullName: status.fullName || "",
      previousValidUntil: status.validUntil || "",
      requestedAt: new Date().toISOString(),
      status: "pending",
      resolvedAt: "",
      resolvedBy: "",
      newValidUntil: "",
      note: "",
    };
    requests.unshift(request);
    await saveRecoveryRequests(config, requests);
    await appendValidityAudit(config, {
      at: request.requestedAt, by: key, byName: request.fullName,
      employeeId: key, action: "recovery_requested",
      previousValidUntil: request.previousValidUntil, newValidUntil: "",
      detail: "Account recovery requested.",
    });
    return { ok: true, request, message: "Your recovery request was sent to the Admin. Your access will return after the Admin renews your account." };
  });
  // Forgot password (1.0.92): public, from the sign-in screen.
  ipcMain.handle("erp:request-password-reset", async (_event, payload) => {
    const identifier = String(payload?.identifier || "").trim().toLowerCase();
    const generic = {
      ok: true,
      message: "If an account matches, your password reset request was sent to the Admin. The Admin will give you a temporary password — sign in with it and set a new password.",
    };
    if (!identifier || MAIN_ADMIN_USERS.has(identifier)
      || identifier === "admin" || identifier === "main_admin") return generic;
    const config = await getConfig();
    const registry = await loadAccessRegistry(config, true);
    const account = findAccountByIdentifier(registry, identifier, { activeOnly: true });
    if (account) {
      const requests = await loadPasswordResetRequests(config);
      const key = String(account.employeeId || account.windowsUsername).toLowerCase();
      if (!requests.some((r) => String(r.employeeId || "").toLowerCase() === key && r.status === "pending")) {
        requests.unshift({
          id: `pwr-${Date.now()}-${crypto.randomBytes(4).toString("hex")}`,
          employeeId: key,
          username: account.username || "",
          identifier,
          fullName: account.fullName || "",
          note: String(payload?.note || "").trim().slice(0, 300),
          requestedAt: new Date().toISOString(),
          status: "pending",
          handledBy: "",
          handledAt: "",
        });
        await savePasswordResetRequests(config, requests).catch(() => {});
      }
    }
    // Also send online (best effort) so the Admin Panel sees it.
    onlineApiPost(config, "/api/forgot-password", { identifier }).catch(() => {});
    return generic;
  });
  ipcMain.handle("erp:get-password-reset-requests", async (event) => {
    const access = await accessForEvent(event);
    if (!(access.role === "main_admin" || access.role === "admin") || !adminAuthorized(event, access)) {
      return { ok: false, message: "Admin authentication is required." };
    }
    const config = await getConfig();
    return { ok: true, requests: await loadPasswordResetRequests(config) };
  });
  ipcMain.handle("erp:respond-password-reset", async (event, payload) => {
    const access = await accessForEvent(event);
    if (!(access.role === "main_admin" || access.role === "admin") || !adminAuthorized(event, access)) {
      return { ok: false, message: "Admin authentication is required." };
    }
    const config = await getConfig();
    const requests = await loadPasswordResetRequests(config);
    const request = requests.find((r) => r.id === String(payload?.requestId || ""));
    if (!request || request.status !== "pending") {
      return { ok: false, message: "No pending password reset request was found." };
    }
    if (payload?.action === "reject") {
      request.status = "rejected";
      request.handledBy = access.username;
      request.handledAt = new Date().toISOString();
      await savePasswordResetRequests(config, requests);
      return { ok: true, message: "Password reset request rejected.", requests };
    }
    const result = await generateTempPassword(request.employeeId, access);
    if (!result.ok) return result;
    request.status = "done";
    request.handledBy = access.username;
    request.handledAt = new Date().toISOString();
    await savePasswordResetRequests(config, requests);
    return { ...result, requests };
  });
  // Duplicate-record repair (1.0.92): older versions could push a
  // second record for the same ID when an inactive account
  // re-registered. Merge: keep the active/newest record, archive the
  // extras into registry.archivedAccounts (never deleted).
  ipcMain.handle("erp:repair-duplicate-accounts", async (event) => {
    const access = await accessForEvent(event);
    if (!(access.role === "main_admin" || access.role === "admin") || !adminAuthorized(event, access)) {
      return { ok: false, message: "Admin authentication is required." };
    }
    const config = await getConfig();
    const registry = await loadAccessRegistry(config, true);
    const byId = new Map();
    for (const account of registry.subAdmins || []) {
      const key = String(account.employeeId || account.windowsUsername || "").trim().toLowerCase();
      if (!key) continue;
      if (!byId.has(key)) byId.set(key, []);
      byId.get(key).push(account);
    }
    const archived = [];
    const kept = [];
    for (const account of registry.subAdmins || []) {
      const key = String(account.employeeId || account.windowsUsername || "").trim().toLowerCase();
      const group = byId.get(key) || [account];
      if (group.length < 2) { kept.push(account); continue; }
      const winner = group.slice().sort((a, b) =>
        (Number(b.active !== false) - Number(a.active !== false))
        || String(b.updatedAt || "").localeCompare(String(a.updatedAt || "")))[0];
      if (account === winner) kept.push(account);
      else archived.push({ ...account, archivedAt: new Date().toISOString(), archivedBy: access.username, archiveReason: "duplicate-record-repair" });
    }
    if (!archived.length) return { ok: true, archived: 0, message: "No duplicate account records were found." };
    registry.subAdmins = kept;
    registry.archivedAccounts = [...(registry.archivedAccounts || []), ...archived];
    await saveAccessRegistry(config, registry, {
      removedIds: archived.map((a) => String(a.employeeId || a.windowsUsername).toLowerCase()),
    });
    return {
      ok: true, archived: archived.length,
      message: `${archived.length} duplicate record(s) archived. The active account for each ID was kept.`,
      subAdmins: kept.map(publicSubAdmin),
    };
  });
  ipcMain.handle("erp:get-account-validity", async (event) => {
    const access = await accessForEvent(event);
    if (access.role !== "main_admin") return { ok: false, message: "Only the Main Admin can manage account validity." };
    const config = await getConfig();
    const registry = await loadAccessRegistry(config);
    const users = (registry.subAdmins || []).map((account) => {
      const status = validityForAccount(account);
      return {
        employeeId: String(account.employeeId || ""),
        fullName: String(account.fullName || ""),
        department: String(account.department || ""),
        designation: String(account.designation || ""),
        role: normalizeRole(account.role),
        active: account.active !== false,
        createdAt: String(account.createdAt || ""),
        validUntil: status.validUntil,
        expired: status.expired,
        daysLeft: status.daysLeft,
        clockRollback: status.clockRollback,
      };
    });
    return {
      ok: true,
      users,
      requests: await loadRecoveryRequests(config),
      audit: await loadValidityAudit(config),
    };
  });
  ipcMain.handle("erp:renew-account", async (event, payload) => {
    const access = await accessForEvent(event);
    if (access.role !== "main_admin") return { ok: false, message: "Only the Main Admin can renew accounts." };
    const employeeId = String(payload?.employeeId || "").trim().toLowerCase();
    if (!employeeId) return { ok: false, message: "Choose a user first." };
    const config = await getConfig();
    const registry = await loadAccessRegistry(config, true);
    const account = (registry.subAdmins || []).find(
      (item) => String(item.employeeId || "").trim().toLowerCase() === employeeId
        || String(item.windowsUsername || "").trim().toLowerCase() === employeeId,
    );
    if (!account) return { ok: false, message: "No account was found for this user." };
    let renewed;
    try {
      renewed = await renewAccountValidity(config, registry, account, payload || {}, access.username);
    } catch (error) {
      return { ok: false, message: error.message || String(error) };
    }
    if (!renewed.ok) return renewed;
    // A renewal also approves any pending recovery request for this user.
    const requests = await loadRecoveryRequests(config);
    let resolvedRequest = null;
    for (const req of requests) {
      if (String(req.employeeId || "").toLowerCase() === employeeId && req.status === "pending") {
        req.status = "approved";
        req.resolvedAt = new Date().toISOString();
        req.resolvedBy = access.username || "31001625";
        req.newValidUntil = renewed.newValidUntil;
        resolvedRequest = req;
      }
    }
    if (resolvedRequest) await saveRecoveryRequests(config, requests);
    await appendValidityAudit(config, {
      at: new Date().toISOString(), by: access.username || "31001625", byName: access.fullName || "",
      employeeId, action: "renewed",
      previousValidUntil: renewed.previousValidUntil, newValidUntil: renewed.newValidUntil,
      detail: `Renewed by the Main Admin${resolvedRequest ? " (recovery request approved)" : ""}.`,
    });
    return { ok: true, previousValidUntil: renewed.previousValidUntil, newValidUntil: renewed.newValidUntil, message: `${account.fullName || employeeId}'s account is valid until ${formatDDMMYYYY(renewed.newValidUntil)}.` };
  });
  ipcMain.handle("erp:respond-recovery-request", async (event, payload) => {
    const access = await accessForEvent(event);
    if (access.role !== "main_admin") return { ok: false, message: "Only the Main Admin can answer recovery requests." };
    const requestId = String(payload?.requestId || "");
    const approved = payload?.approved === true;
    const config = await getConfig();
    const requests = await loadRecoveryRequests(config);
    const request = requests.find((r) => r.id === requestId);
    if (!request || request.status !== "pending") return { ok: false, message: "No pending recovery request was found." };
    if (!approved) {
      request.status = "rejected";
      request.resolvedAt = new Date().toISOString();
      request.resolvedBy = access.username || "31001625";
      request.note = String(payload?.note || "");
      await saveRecoveryRequests(config, requests);
      await appendValidityAudit(config, {
        at: request.resolvedAt, by: access.username || "31001625", byName: access.fullName || "",
        employeeId: request.employeeId, action: "recovery_rejected",
        previousValidUntil: request.previousValidUntil, newValidUntil: "",
        detail: "Recovery request rejected by the Main Admin.",
      });
      return { ok: true, message: "The recovery request was rejected." };
    }
    // Approving a request renews the account with the chosen period.
    const registry = await loadAccessRegistry(config, true);
    const account = (registry.subAdmins || []).find(
      (item) => String(item.employeeId || "").trim().toLowerCase() === String(request.employeeId || "").toLowerCase()
        || String(item.windowsUsername || "").trim().toLowerCase() === String(request.employeeId || "").toLowerCase(),
    );
    if (!account) return { ok: false, message: "No account was found for this user." };
    let renewed;
    try {
      renewed = await renewAccountValidity(config, registry, account, payload || {}, access.username);
    } catch (error) {
      return { ok: false, message: error.message || String(error) };
    }
    if (!renewed.ok) return renewed;
    request.status = "approved";
    request.resolvedAt = new Date().toISOString();
    request.resolvedBy = access.username || "31001625";
    request.newValidUntil = renewed.newValidUntil;
    await saveRecoveryRequests(config, requests);
    await appendValidityAudit(config, {
      at: request.resolvedAt, by: access.username || "31001625", byName: access.fullName || "",
      employeeId: request.employeeId, action: "recovery_approved",
      previousValidUntil: renewed.previousValidUntil, newValidUntil: renewed.newValidUntil,
      detail: "Recovery request approved — account renewed by the Main Admin.",
    });
    return { ok: true, newValidUntil: renewed.newValidUntil, message: `${account.fullName || request.employeeId}'s account is valid until ${formatDDMMYYYY(renewed.newValidUntil)}.` };
  });
  // ---------------------------------------------------------------------------
  // User-to-User Messages (any signed-in user <-> any other user, text only)
  // ---------------------------------------------------------------------------
  // Conversations live on the office network (user-messages.json) with a
  // local cache fallback. One
  // conversation per pair of users, keyed by the two employeeIds sorted
  // alphabetically and joined with "|". Messages carry readBy (employeeIds
  // that have read them), so unread counts work on every computer.
  // Messaging is a communication channel: it has NO trial,
  // validity or module-access gates — an expired user must still be able
  // to reach people. Only a signed-in, non-guest user (employeeId) can
  // use it; the Main Admin is a normal participant.
  // Concurrency: two computers can write at once. A write re-reads the
  // share fresh first and merges message arrays by id (union of readBy),
  // so the other side's message is never overwritten — the same
  // append-only merge idea as mergeAppendLists for the logs.
  const USER_MESSAGES_FILE = "user-messages.json";
  const USER_MESSAGES_MAX = 500;
  const USER_MESSAGE_MAX_CHARS = 2000;
  const USER_GROUP_NAME_MAX = 50;
  function emptyUserMessageStore() { return { version: 1, conversations: {}, groups: {}, blocks: {} }; }
  // Block / unblock (1.0.69, Batch C1): desktop LAN Messages are
  // single-company, so blocks live in the same user-messages.json
  // store as a `blocks` map keyed "blocker|blocked". Entries keep
  // an `active` flag + `updatedAt` tombstone after unblock so the
  // merge below never resurrects a block another computer removed.
  // Rules mirror online Messages: a blocked person cannot send
  // direct messages to the blocker, the blocker cannot send to
  // someone they blocked until they unblock (same generic
  // cannot-send answer either way), group messages from a blocked
  // person are hidden for the blocker only, the Main Admin can
  // never be blocked, anyone can message the Main Admin, the Main
  // Admin can message anyone, and the Main Admin can remove any
  // block. Saves go through saveUserMessagesMerged (fresh re-read
  // + merge + backed-up atomic write), like every message save.
  const USER_MESSAGE_BLOCKED_SEND = "This message could not be sent.";
  function userMessageBlockKey(blocker, blocked) {
    return `${String(blocker || "").trim().toLowerCase()}|${String(blocked || "").trim().toLowerCase()}`;
  }
  function userMessageIsMainAdminId(employeeId, directory) {
    const id = String(employeeId || "").trim().toLowerCase();
    return MAIN_ADMIN_USERS.has(id) || id === "31001625"
      || (directory && directory.get(id)?.role === "main_admin");
  }
  function userMessageBlockedIds(store, me) {
    const out = new Set();
    for (const entry of Object.values(store?.blocks || {})) {
      if (entry && entry.active !== false
        && String(entry.blocker || "").toLowerCase() === me) {
        out.add(String(entry.blocked || "").toLowerCase());
      }
    }
    return out;
  }
  function userMessageBlockActive(store, blocker, blocked) {
    const entry = store?.blocks?.[userMessageBlockKey(blocker, blocked)];
    return Boolean(entry && entry.active !== false);
  }
  // Direct-send gate: true when the send must be refused with the
  // generic answer. Main Admin pairs never refuse.
  function userMessageDirectSendBlocked(store, me, peerId, directory, access) {
    if (access?.role === "main_admin" || MAIN_ADMIN_USERS.has(me)) return false;
    if (userMessageIsMainAdminId(peerId, directory)) return false;
    return userMessageBlockActive(store, peerId, me)
      || userMessageBlockActive(store, me, peerId);
  }
  // Plain-text preview: strip the safe formatting markup
  // (**bold**, _italic_, ~~strike~~, [color=name]…[/color]).
  function stripUserMessageFormatting(text) {
    return String(text || "")
      .replace(/\[color=(?:red|blue|green|orange|purple|pink|teal|brown|#[0-9a-f]{6})\]/gi, "")
      .replace(/\[\/color\]/gi, "")
      .replace(/\*\*([^*]+)\*\*/g, "$1")
      .replace(/~~([^~]+)~~/g, "$1")
      .replace(/_([^_]+)_/g, "$1");
  }
  function userMessageKey(a, b) {
    return [String(a || "").trim().toLowerCase(), String(b || "").trim().toLowerCase()].sort().join("|");
  }
  async function loadUserMessages(config) {
    const raw = await loadSharedJson(config, USER_MESSAGES_FILE, emptyUserMessageStore());
    if (raw && raw.conversations && typeof raw.conversations === "object") {
      if (!raw.groups || typeof raw.groups !== "object") raw.groups = {};
      if (!raw.blocks || typeof raw.blocks !== "object") raw.blocks = {};
      return raw;
    }
    return emptyUserMessageStore();
  }
  async function saveUserMessages(config, store) {
    store.version = 1;
    return saveSharedJson(config, USER_MESSAGES_FILE, store);
  }
  function mergeUserMessageStores(base, incoming) {
    // Union the two stores by conversation key and message id. readBy is
    // unioned too, so a read marker made on another computer survives.
    const out = { version: 1, conversations: {}, groups: {}, blocks: {} };
    const mergeMessages = (a, b) => {
      const byId = new Map();
      for (const m of [...(a || []), ...(b || [])]) {
        if (!m || !m.id) continue;
        const prev = byId.get(m.id);
        if (prev) {
          // Batch C2 merge: mutable fields (text/edited/deleted/
          // pinned) come from the copy with the newer updatedAt,
          // so an edit or delete on another computer is never
          // resurrected by a stale store. Per-user sets union:
          // readBy, deletedFor, starredBy; readAt keeps the
          // earliest time per reader; reactions merge per user,
          // newest wins (an empty-emoji tombstone removes it).
          const newer = String(m.updatedAt || m.at || "")
            >= String(prev.updatedAt || prev.at || "") ? m : prev;
          const older = newer === m ? prev : m;
          const merged = { ...older, ...newer };
          merged.readBy = [...new Set([...(prev.readBy || []), ...(m.readBy || [])])];
          merged.deliveredBy = [...new Set(
            [...(prev.deliveredBy || []), ...(m.deliveredBy || []), ...merged.readBy])];
          merged.deletedFor = [...new Set(
            [...(prev.deletedFor || []), ...(m.deletedFor || [])])];
          // Stars merge per user with tombstones (starState), so
          // an unstar on one computer is not resurrected by a
          // stale store; legacy starredBy-only copies union.
          const starState = {};
          for (const src of [prev, m]) {
            for (const [uid, st] of Object.entries(src.starState || {})) {
              if (!starState[uid] || String(st.at || "") >= String(starState[uid].at || "")) {
                starState[uid] = { ...st };
              }
            }
          }
          merged.starState = starState;
          merged.starredBy = Object.keys(starState).length
            ? Object.entries(starState).filter(([, st]) => st.starred).map(([uid]) => uid)
            : [...new Set([...(prev.starredBy || []), ...(m.starredBy || [])])];
          merged.readAt = { ...(older.readAt || {}) };
          for (const [reader, at] of Object.entries(newer.readAt || {})) {
            if (!merged.readAt[reader] || String(at) < String(merged.readAt[reader])) {
              merged.readAt[reader] = at;
            }
          }
          const reactionBy = new Map();
          for (const r of [...(prev.reactions || []), ...(m.reactions || [])]) {
            if (!r || !r.employeeId) continue;
            const existing = reactionBy.get(r.employeeId);
            if (!existing || String(r.at || "") >= String(existing.at || "")) {
              reactionBy.set(r.employeeId, { ...r });
            }
          }
          merged.reactions = [...reactionBy.values()];
          byId.set(m.id, merged);
        } else {
          byId.set(m.id, { ...m, readBy: [...(m.readBy || [])],
            deliveredBy: [...new Set([...(m.deliveredBy || []), ...(m.readBy || [])])] });
        }
      }
      return [...byId.values()]
        .sort((x, y) => String(x.at || "").localeCompare(String(y.at || "")))
        .slice(-USER_MESSAGES_MAX);
    };
    const keys = new Set([...Object.keys(base?.conversations || {}), ...Object.keys(incoming?.conversations || {})]);
    for (const key of keys) {
      const b = base?.conversations?.[key];
      const inc = incoming?.conversations?.[key];
      out.conversations[key] = { participants: (inc || b).participants, messages: mergeMessages(b?.messages, inc?.messages) };
    }
    // Groups merge the same way for messages, but membership is
    // last-writer-wins by updatedAt — unioning members would resurrect a
    // member another computer just removed.
    const groupIds = new Set([...Object.keys(base?.groups || {}), ...Object.keys(incoming?.groups || {})]);
    for (const gid of groupIds) {
      const b = base?.groups?.[gid];
      const inc = incoming?.groups?.[gid];
      const newer = (inc && (!b || String(inc.updatedAt || "") >= String(b.updatedAt || ""))) ? inc : b;
      out.groups[gid] = { ...(newer || {}), id: gid, messages: mergeMessages(b?.messages, inc?.messages) };
    }
    // Blocks merge newest-wins per pair; the unblock tombstone
    // (active:false) is kept so a stale store cannot resurrect it.
    const blockKeys = new Set([...Object.keys(base?.blocks || {}), ...Object.keys(incoming?.blocks || {})]);
    for (const key of blockKeys) {
      const b = base?.blocks?.[key];
      const inc = incoming?.blocks?.[key];
      const newer = (inc && (!b || String(inc.updatedAt || inc.at || "") >= String(b.updatedAt || b.at || ""))) ? inc : b;
      if (newer) out.blocks[key] = { ...newer };
    }
    return out;
  }
  async function saveUserMessagesMerged(config, store) {
    // Re-read fresh, merge, then save — never a blind overwrite.
    const fresh = await loadUserMessages(config);
    return saveUserMessages(config, mergeUserMessageStores(fresh, store));
  }
  // User-message attachments: files / images sent with a message (up to
  // 5 files per message, 10 MB per file). Files live under
  // ZBOM-Admin/user-message-attachments/<key>/ on
  // the office network, with a local-cache copy when the network is down.
  // Only metadata (name, size, type) is stored in user-messages.json.
  const USER_MESSAGE_ATTACHMENTS_FOLDER = "user-message-attachments";
  function userMessageAttachmentIsImage(attachment) {
    return String(attachment?.mime || "").startsWith("image/") || /\.(png|jpe?g|gif|bmp|webp)$/i.test(attachment?.name || "");
  }
  function userMessageAttachmentLabel(attachment) {
    if (userMessageAttachmentIsImage(attachment)) return "📷 Photo";
    return `📎 ${attachment?.name || "File"}`;
  }
  function userMessagePreviewText(m) {
    if (!m) return "";
    if (m.deletedForEveryone) return "🚫 This message was deleted";
    if (m.text) return stripUserMessageFormatting(m.text);
    const atts = m.attachments || [];
    if (!atts.length) return "";
    if (atts.length === 1) return userMessageAttachmentLabel(atts[0]);
    return `📎 ${atts.length} files`;
  }
  // ---- Message options (1.0.70, Batch C2, desktop LAN) ----
  // Same shapes and rules as online Messages (api/_messages.cjs).
  // Optional fields on each stored message: replyToId, editedAt,
  // deletedForEveryone, deletedFor [], forwarded, pinned/
  // pinnedBy/pinnedAt, mentions [], reactions [{employeeId,
  // emoji, at}] (empty emoji = removed tombstone), starredBy []
  // (personal), readAt {employeeId: iso}, updatedAt (merge clock).
  // Old messages without these fields keep working unchanged.
  const USER_MESSAGE_REACTIONS = ["👍", "❤️", "😂", "😮", "😢", "🙏"];
  const USER_MESSAGE_PIN_MAX = 3;
  function userMessageVisibleFor(m, me) {
    return !(m.deletedFor || []).includes(me);
  }
  function userMessageLastVisible(messages, me) {
    const list = (messages || []).filter((m) => userMessageVisibleFor(m, me));
    return list.length ? list[list.length - 1] : null;
  }
  // Shape stored messages for one viewer: delete-for-me filtered
  // out, delete-for-everyone and blocked-group authors masked
  // (body, attachments, quote, reactions never leave main.cjs),
  // reply quote resolved, starred resolved for the viewer.
  function shapeUserMessagesForViewer(messages, me, blockedIds) {
    const byId = new Map((messages || []).map((m) => [m.id, m]));
    const out = [];
    for (const m of messages || []) {
      if (!userMessageVisibleFor(m, me)) continue;
      const deleted = Boolean(m.deletedForEveryone);
      const hidden = Boolean(blockedIds && blockedIds.size
        && m.type !== "system" && m.from !== me && blockedIds.has(m.from));
      let replyTo = null;
      if (m.replyToId && !hidden) {
        const orig = byId.get(m.replyToId);
        if (orig) {
          const origHidden = Boolean(blockedIds && blockedIds.size
            && orig.from !== me && blockedIds.has(orig.from));
          const origDeleted = Boolean(orig.deletedForEveryone);
          replyTo = {
            id: orig.id, from: orig.from,
            authorName: origHidden ? "" : (orig.authorName || ""),
            text: (origDeleted || origHidden) ? ""
              : stripUserMessageFormatting(orig.text || "").slice(0, 300),
            deleted: origDeleted, hiddenBlocked: origHidden,
            hasAttachments: Boolean((orig.attachments || []).length),
          };
        }
      }
      out.push({
        ...m,
        authorName: hidden ? "" : (m.authorName || ""),
        text: (deleted || hidden) ? "" : (m.text || ""),
        attachments: (deleted || hidden) ? [] : (m.attachments || []),
        replyTo,
        editedAt: m.editedAt || "",
        deletedForEveryone: deleted,
        forwarded: Boolean(m.forwarded),
        pinned: Boolean(m.pinned),
        mentions: hidden ? [] : (m.mentions || []),
        reactions: hidden ? [] : (m.reactions || [])
          .filter((r) => r && r.emoji)
          .map((r) => ({ employeeId: r.employeeId, emoji: r.emoji })),
        starred: (m.starredBy || []).includes(me),
        readAt: m.readAt || {},
        ...(hidden ? { hiddenBlocked: true } : {}),
      });
    }
    return out;
  }
  function userMessagePinnedForViewer(messages, me, blockedIds) {
    return shapeUserMessagesForViewer(
      (messages || []).filter((m) => m.pinned && !m.deletedForEveryone),
      me, blockedIds);
  }
  // @mentions: explicit ids validated against membership, unioned
  // with @Full Name / unique @FirstName parsed from the text.
  function resolveUserMessageMentions(text, members, explicitIds, me) {
    const memberIds = new Set(members.map((m) => m.employeeId));
    const out = new Set();
    for (const id of explicitIds || []) {
      const clean = String(id || "").trim().toLowerCase();
      if (memberIds.has(clean) && clean !== me) out.add(clean);
    }
    const haystack = ` ${String(text || "").toLowerCase()} `;
    const firstNameCount = new Map();
    for (const m of members) {
      const first = String(m.fullName || "").trim().split(/\s+/)[0].toLowerCase();
      if (first) firstNameCount.set(first, (firstNameCount.get(first) || 0) + 1);
    }
    for (const m of members) {
      if (m.employeeId === me) continue;
      const full = String(m.fullName || "").trim().toLowerCase();
      const first = full.split(/\s+/)[0];
      if (full && haystack.includes(`@${full}`)) out.add(m.employeeId);
      else if (first && firstNameCount.get(first) === 1
        && new RegExp(`@${first.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![a-z0-9])`)
          .test(haystack)) out.add(m.employeeId);
    }
    return [...out];
  }
  // A reply must reference a live message in the same container,
  // visible to the replier. Returns the id or an error message.
  function validateUserMessageReply(container, replyToId, me, blockedIds) {
    const id = String(replyToId || "").trim();
    if (!id) return { id: "" };
    const orig = (container.messages || []).find((m) => m.id === id);
    if (!orig || orig.type === "system" || orig.deletedForEveryone
      || !userMessageVisibleFor(orig, me)
      || (blockedIds && blockedIds.has(orig.from) && orig.from !== me)) {
      return { error: "That message could not be replied to." };
    }
    return { id: orig.id };
  }
  // Thread stamp: changes on add/edit/delete/pin/react/star so
  // badge polling refreshes an open thread even when the message
  // count is unchanged (mirrors online conversationStamp).
  function userMessageThreadStamp(messages) {
    let hash = 0;
    const mix = (value) => {
      const str = String(value || "");
      for (let i = 0; i < str.length; i++) {
        hash = ((hash * 31) + str.charCodeAt(i)) >>> 0;
      }
    };
    for (const m of messages || []) {
      mix(m.id); mix(m.at); mix(m.updatedAt); mix(m.editedAt);
      mix(m.deletedForEveryone ? "1" : "0");
      mix(m.pinned ? "1" : "0");
      mix((m.deletedFor || []).length);
      mix((m.reactions || []).filter((r) => r.emoji).length);
      mix((m.starredBy || []).length);
      mix((m.readBy || []).length);
    }
    return String(hash);
  }
  function touchUserMessage(m) {
    m.updatedAt = new Date().toISOString();
    return m.updatedAt;
  }
  function userMessageAttachmentPaths(config, conversationKey, storedName) {
    const safeConv = String(conversationKey || "").replace(/[^A-Za-z0-9-]+/g, "_");
    const shared = sharePathUsable(config?.sharePath)
      ? path.join(config.sharePath, "ZBOM-Admin", USER_MESSAGE_ATTACHMENTS_FOLDER, safeConv, storedName) : null;
    const local = path.join(app.getPath("userData"), `${USER_MESSAGE_ATTACHMENTS_FOLDER}-cache`, safeConv, storedName);
    return { shared, local };
  }
  async function saveUserMessageAttachment(config, conversationKey, file) {
    const buffer = Buffer.from(String(file.data || ""), "base64");
    if (!buffer.length) throw new Error(`"${file.name}" is empty.`);
    if (buffer.length > MESSAGE_ATTACHMENT_MAX_BYTES) throw new Error(`"${file.name}" is larger than 10 MB.`);
    const id = `att-${Date.now()}-${crypto.randomBytes(4).toString("hex")}`;
    const storedName = messageAttachmentStoredName(id, file.name);
    const { shared, local } = userMessageAttachmentPaths(config, conversationKey, storedName);
    let stored = "local";
    if (shared) {
      try {
        await fsp.mkdir(path.dirname(shared), { recursive: true });
        await fsp.writeFile(shared, buffer);
        stored = "share";
      } catch {}
    }
    if (stored !== "share") {
      await fsp.mkdir(path.dirname(local), { recursive: true });
      await fsp.writeFile(local, buffer);
    }
    return { id, name: file.name, size: buffer.length, mime: file.mime || "", stored, file: storedName };
  }
  async function readUserMessageAttachmentFile(config, conversationKey, attachment) {
    // Path guard: the resolved file must stay inside the conversation's
    // attachments folder — never serve a path outside it.
    const { shared, local } = userMessageAttachmentPaths(config, conversationKey, String(attachment.file || ""));
    for (const candidate of [shared, local]) {
      if (!candidate) continue;
      const base = path.dirname(candidate);
      const resolved = path.resolve(candidate);
      if (resolved !== candidate && !resolved.startsWith(base + path.sep)) continue;
      try {
        const data = await fsp.readFile(resolved);
        return { data, mime: attachment.mime || "", name: attachment.name || "", path: resolved };
      } catch {}
    }
    return null;
  }
  function chatUserRequired(access) {
    if (!access || access.role === "guest" || !access.employeeId) {
      return { ok: false, message: "Please sign in to message other users." };
    }
    return null;
  }
  function listChatUsersFromRegistry(registry) {
    // Main Admin + every active account, sorted by name. Guests have no
    // employeeId, so they never appear. No credentials are ever returned.
    const users = [{
      employeeId: "31001625",
      fullName: "Zakaria Alam Mithu",
      department: "All Departments",
      designation: "CTM",
      role: "main_admin",
    }];
    for (const a of registry.subAdmins || []) {
      if (a.active === false) continue;
      const employeeId = String(a.employeeId || "").trim().toLowerCase();
      if (!employeeId) continue;
      users.push({
        employeeId,
        fullName: String(a.fullName || employeeId),
        department: String(a.department || ""),
        designation: String(a.designation || ""),
        role: normalizeRole(a.role),
      });
    }
    users.sort((x, y) => String(x.fullName || "").localeCompare(String(y.fullName || ""), undefined, { sensitivity: "base" }));
    return users;
  }
  function userMessageUnreadFor(conversation, me, blockedIds) {
    return (conversation?.messages || []).filter((m) => m.type !== "system"
      && m.from !== me && !m.deletedForEveryone
      && userMessageVisibleFor(m, me)
      && !(m.readBy || []).includes(me)
      && !(blockedIds && blockedIds.has(m.from))).length;
  }
  // ---- User-message groups (WhatsApp-style) ----
  // Same user-messages.json file, new top-level `groups` map. A group
  // message reuses the 1:1 message shape; a `type: "system"` entry is a
  // centred event pill ("X added Y"), never a bubble, and never counts
  // toward unread. New members see the full group history (office
  // catch-up). Only members can read or send; only the creator or the
  // Main Admin can add/remove members.
  function userGroupId() {
    return `ugrp-${Date.now()}-${crypto.randomBytes(4).toString("hex")}`;
  }
  function userGroupIsMember(group, me) {
    return (group?.members || []).includes(me);
  }
  function userGroupCanManage(group, me) {
    return group?.createdBy === me || MAIN_ADMIN_USERS.has(me);
  }
  function userGroupUnreadFor(group, me, blockedIds) {
    return (group?.messages || []).filter((m) => m.type !== "system" && m.from !== me
      && !m.deletedForEveryone && userMessageVisibleFor(m, me)
      && !(m.readBy || []).includes(me)
      && !(blockedIds && blockedIds.has(m.from))).length;
  }
  function userGroupMentionUnreadFor(group, me, blockedIds) {
    return (group?.messages || []).filter((m) => m.type !== "system" && m.from !== me
      && !m.deletedForEveryone && userMessageVisibleFor(m, me)
      && (m.mentions || []).includes(me)
      && !(m.readBy || []).includes(me)
      && !(blockedIds && blockedIds.has(m.from))).length;
  }
  function userGroupSystemMessage(actorName, text) {
    return {
      id: `umsg-${Date.now()}-${crypto.randomBytes(4).toString("hex")}`,
      type: "system", from: "system", authorName: actorName || "", text,
      at: new Date().toISOString(), readBy: [], attachments: [],
    };
  }
  function userGroupSummary(group, directory, me, blockedIds) {
    const members = (group.members || []).map((id) => directory.get(id) || { employeeId: id, fullName: id, department: "", designation: "", role: "standard_user" });
    const last = userMessageLastVisible(group.messages, me);
    const lastHidden = Boolean(last && last.type !== "system" && last.from !== me
      && blockedIds && blockedIds.has(last.from));
    return {
      id: group.id, name: group.name, members, memberCount: members.length,
      createdBy: group.createdBy, createdAt: group.createdAt,
      unread: userGroupUnreadFor(group, me, blockedIds),
      mentionUnread: userGroupMentionUnreadFor(group, me, blockedIds),
      threadStamp: userMessageThreadStamp(group.messages),
      messageCount: (group.messages || []).filter((m) => userMessageVisibleFor(m, me)).length,
      lastMessage: lastHidden ? "🚫 Blocked message hidden" : userMessagePreviewText(last),
      lastMessageFrom: last ? last.from : "",
      lastMessageFromName: lastHidden ? "" : (last ? (last.authorName || "") : ""),
      lastMessageAt: last ? last.at : "",
      lastMessageHasAttachments: Boolean((last?.attachments || []).length),
    };
  }
  function userGroupDetail(group, directory, me, blockedIds) {
    // Group mute: a blocked person's messages are masked for the
    // blocker only (body + attachments never leave main.cjs).
    // C2 shaping also filters delete-for-me and masks
    // delete-for-everyone, quotes and reactions.
    const messages = shapeUserMessagesForViewer(group.messages, me, blockedIds);
    const pinned = userMessagePinnedForViewer(group.messages, me, blockedIds);
    return { ...userGroupSummary(group, directory, me, blockedIds), messages, pinned };
  }
  ipcMain.handle("erp:list-chat-users", async (event) => {
    const access = await accessForEvent(event);
    const blocked = chatUserRequired(access);
    if (blocked) return blocked;
    const config = await getConfig();
    const registry = await loadAccessRegistry(config);
    const me = String(access.employeeId).toLowerCase();
    const users = listChatUsersFromRegistry(registry).filter((u) => u.employeeId !== me);
    return { ok: true, users };
  });
  // Delivered ticks (1.0.91): when a user's app fetches the
  // conversation/group list (badge poll), messages addressed to
  // them count as delivered to their app — WhatsApp double grey
  // check. Read (opening the thread) still drives double blue.
  function markUserMessagesDelivered(store, me) {
    let changed = false;
    const scan = (messages) => {
      for (const m of messages || []) {
        if (m.type === "system" || m.from === me) continue;
        if (!userMessageVisibleFor(m, me)) continue;
        if (!(m.deliveredBy || []).includes(me)) {
          m.deliveredBy = [...(m.deliveredBy || []), me];
          changed = true;
        }
      }
    };
    for (const conv of Object.values(store.conversations || {})) {
      if ((conv.participants || []).includes(me)) scan(conv.messages);
    }
    for (const group of Object.values(store.groups || {})) {
      if (userGroupIsMember(group, me)) scan(group.messages);
    }
    return changed;
  }
  ipcMain.handle("erp:get-user-conversations", async (event) => {
    const access = await accessForEvent(event);
    const blocked = chatUserRequired(access);
    if (blocked) return blocked;
    const me = String(access.employeeId).toLowerCase();
    const config = await getConfig();
    const registry = await loadAccessRegistry(config);
    const directory = new Map(listChatUsersFromRegistry(registry).map((u) => [u.employeeId, u]));
    const store = await loadUserMessages(config);
    if (markUserMessagesDelivered(store, me)) {
      await saveUserMessagesMerged(config, store);
    }
    const blockedIds = userMessageBlockedIds(store, me);
    const conversations = [];
    for (const [key, conv] of Object.entries(store.conversations || {})) {
      const parts = Array.isArray(conv.participants) ? conv.participants : key.split("|");
      if (!parts.includes(me)) continue;
      const peerId = parts.find((p) => p !== me) || "";
      const peer = directory.get(peerId) || { employeeId: peerId, fullName: peerId, department: "", designation: "", role: "standard_user" };
      const last = userMessageLastVisible(conv.messages, me);
      conversations.push({
        key, peer, blocked: blockedIds.has(peerId),
        unread: userMessageUnreadFor(conv, me, blockedIds),
        mentionUnread: 0,
        threadStamp: userMessageThreadStamp(conv.messages),
        messageCount: (conv.messages || []).filter((m) => userMessageVisibleFor(m, me)).length,
        lastMessage: userMessagePreviewText(last),
        lastMessageFrom: last ? last.from : "",
        lastMessageAt: last ? last.at : "",
        lastMessageHasAttachments: Boolean((last?.attachments || []).length),
      });
    }
    conversations.sort((a, b) => String(b.lastMessageAt || "").localeCompare(String(a.lastMessageAt || "")));
    return { ok: true, conversations, totalUnread: conversations.reduce((sum, c) => sum + c.unread, 0) };
  });
  ipcMain.handle("erp:get-user-conversation", async (event, payload) => {
    const access = await accessForEvent(event);
    const blocked = chatUserRequired(access);
    if (blocked) return blocked;
    const me = String(access.employeeId).toLowerCase();
    const peerId = String(payload?.with || "").trim().toLowerCase();
    if (!peerId) return { ok: false, message: "Choose a user to message." };
    if (peerId === me) return { ok: false, message: "You cannot message yourself." };
    const config = await getConfig();
    const registry = await loadAccessRegistry(config);
    const peer = listChatUsersFromRegistry(registry).find((u) => u.employeeId === peerId);
    if (!peer) return { ok: false, message: "That user was not found." };
    const store = await loadUserMessages(config);
    const key = userMessageKey(me, peerId);
    let conversation = store.conversations[key];
    if (!conversation) {
      conversation = { participants: [me, peerId].sort(), messages: [] };
    }
    // Privacy (1.0.113): explicit participant check — only the two
    // participants can read a direct thread.
    const parts = (conversation.participants || []).map((id) => String(id).toLowerCase());
    if (!parts.includes(me) || !parts.includes(peerId)) {
      return { ok: false, message: "That user was not found." };
    }
    // Opening the conversation marks the peer's messages as read for me.
    let changed = false;
    const readNow = new Date().toISOString();
    for (const m of conversation.messages) {
      if (m.from !== me && userMessageVisibleFor(m, me)
        && !(m.readBy || []).includes(me)) {
        m.readBy = [...(m.readBy || []), me];
        if (!(m.deliveredBy || []).includes(me)) {
          m.deliveredBy = [...(m.deliveredBy || []), me];
        }
        m.readAt = { ...(m.readAt || {}), [me]: readNow };
        changed = true;
      }
    }
    if (changed) await saveUserMessagesMerged(config, store);
    return { ok: true, peer, blockedByMe: userMessageBlockActive(store, me, peerId), conversation: { key, participants: conversation.participants, messages: shapeUserMessagesForViewer(conversation.messages, me, null), pinned: userMessagePinnedForViewer(conversation.messages, me, null), threadStamp: userMessageThreadStamp(conversation.messages) } };
  });
  ipcMain.handle("erp:send-user-message", async (event, payload) => {
    const access = await accessForEvent(event);
    const blocked = chatUserRequired(access);
    if (blocked) return blocked;
    const me = String(access.employeeId).toLowerCase();
    const to = String(payload?.to || "").trim().toLowerCase();
    const text = String(payload?.text || "").trim();
    let attachmentsIn = [];
    try {
      attachmentsIn = validateMessageAttachmentList(payload?.attachments || []);
    } catch (error) {
      return { ok: false, message: error.message || String(error) };
    }
    if (!text && !attachmentsIn.length) return { ok: false, message: "Write a message or attach a file first." };
    if (text.length > USER_MESSAGE_MAX_CHARS) return { ok: false, message: "Please keep the message under 2000 characters." };
    if (!to) return { ok: false, message: "Choose a user to message." };
    if (to === me) return { ok: false, message: "You cannot message yourself." };
    const config = await getConfig();
    const registry = await loadAccessRegistry(config);
    const users = listChatUsersFromRegistry(registry);
    const peer = users.find((u) => u.employeeId === to);
    if (!peer) return { ok: false, message: "That user was not found." };
    const store = await loadUserMessages(config);
    const directory = new Map(users.map((u) => [u.employeeId, u]));
    if (userMessageDirectSendBlocked(store, me, to, directory, access)) {
      return { ok: false, message: USER_MESSAGE_BLOCKED_SEND };
    }
    const key = userMessageKey(me, to);
    let conversation = store.conversations[key];
    if (!conversation) {
      conversation = { participants: [me, to].sort(), messages: [] };
      store.conversations[key] = conversation;
    }
    const reply = validateUserMessageReply(conversation, payload?.replyToId, me, null);
    if (reply.error) return { ok: false, message: reply.error };
    const attachments = [];
    for (const file of attachmentsIn) {
      try {
        attachments.push(await saveUserMessageAttachment(config, key, file));
      } catch (error) {
        return { ok: false, message: error.message || String(error) };
      }
    }
    const sentAt = new Date().toISOString();
    conversation.messages.push({
      id: `umsg-${Date.now()}-${crypto.randomBytes(4).toString("hex")}`,
      from: me,
      authorName: access.fullName || access.username || "",
      text,
      at: sentAt,
      readBy: [me],
      deliveredBy: [me],
      readAt: { [me]: sentAt },
      attachments,
      ...(reply.id ? { replyToId: reply.id } : {}),
    });
    if (conversation.messages.length > USER_MESSAGES_MAX) {
      conversation.messages = conversation.messages.slice(-USER_MESSAGES_MAX);
    }
    await saveUserMessagesMerged(config, store);
    return { ok: true, conversation: { key, participants: conversation.participants, messages: shapeUserMessagesForViewer(conversation.messages, me, null), pinned: userMessagePinnedForViewer(conversation.messages, me, null), threadStamp: userMessageThreadStamp(conversation.messages) }, message: "Message sent." };
  });
  ipcMain.handle("erp:mark-user-conversation-read", async (event, payload) => {
    const access = await accessForEvent(event);
    const blocked = chatUserRequired(access);
    if (blocked) return blocked;
    const me = String(access.employeeId).toLowerCase();
    const peerId = String(payload?.with || "").trim().toLowerCase();
    if (!peerId || peerId === me) return { ok: false, message: "Choose a user to message." };
    const config = await getConfig();
    const store = await loadUserMessages(config);
    const conversation = store.conversations[userMessageKey(me, peerId)];
    if (!conversation) return { ok: true, unread: 0 };
    let changed = false;
    const readNow = new Date().toISOString();
    for (const m of conversation.messages) {
      if (m.from !== me && userMessageVisibleFor(m, me)
        && !(m.readBy || []).includes(me)) {
        m.readBy = [...(m.readBy || []), me];
        if (!(m.deliveredBy || []).includes(me)) {
          m.deliveredBy = [...(m.deliveredBy || []), me];
        }
        m.readAt = { ...(m.readAt || {}), [me]: readNow };
        changed = true;
      }
    }
    if (changed) await saveUserMessagesMerged(config, store);
    return { ok: true, unread: userMessageUnreadFor(conversation, me, userMessageBlockedIds(store, me)) };
  });
  // ---- User-message groups: create / list / open / send / leave /
  // add / remove. Only members can read or send; only the creator or
  // the Main Admin can add or remove members.
  ipcMain.handle("erp:create-user-group", async (event, payload) => {
    const access = await accessForEvent(event);
    const blocked = chatUserRequired(access);
    if (blocked) return blocked;
    const me = String(access.employeeId).toLowerCase();
    const actorName = access.fullName || access.username || me;
    const name = String(payload?.name || "").trim();
    if (!name) return { ok: false, message: "Give the group a name." };
    if (name.length > USER_GROUP_NAME_MAX) return { ok: false, message: "Keep the group name under 50 characters." };
    const memberIds = [...new Set((payload?.members || []).map((m) => String(m || "").trim().toLowerCase()).filter(Boolean))].filter((m) => m !== me);
    if (!memberIds.length) return { ok: false, message: "Choose at least one other member." };
    const config = await getConfig();
    const registry = await loadAccessRegistry(config);
    const directory = new Map(listChatUsersFromRegistry(registry).map((u) => [u.employeeId, u]));
    const unknown = memberIds.filter((m) => !directory.has(m));
    if (unknown.length) return { ok: false, message: "That user was not found." };
    const store = await loadUserMessages(config);
    const now = new Date().toISOString();
    const group = {
      id: userGroupId(), name, members: [me, ...memberIds].sort(),
      createdBy: me, createdAt: now, updatedAt: now,
      messages: [userGroupSystemMessage(actorName, `${actorName} created the group`)],
    };
    store.groups[group.id] = group;
    await saveUserMessagesMerged(config, store);
    return { ok: true, group: userGroupDetail(group, directory, me, userMessageBlockedIds(store, me)) };
  });
  ipcMain.handle("erp:get-user-groups", async (event) => {
    const access = await accessForEvent(event);
    const blocked = chatUserRequired(access);
    if (blocked) return blocked;
    const me = String(access.employeeId).toLowerCase();
    const config = await getConfig();
    const registry = await loadAccessRegistry(config);
    const directory = new Map(listChatUsersFromRegistry(registry).map((u) => [u.employeeId, u]));
    const store = await loadUserMessages(config);
    const groups = [];
    for (const group of Object.values(store.groups || {})) {
      if (!userGroupIsMember(group, me)) continue;
      groups.push(userGroupSummary(group, directory, me, userMessageBlockedIds(store, me)));
    }
    groups.sort((a, b) => String(b.lastMessageAt || "").localeCompare(String(a.lastMessageAt || "")));
    return { ok: true, groups, totalUnread: groups.reduce((sum, g) => sum + g.unread, 0) };
  });
  ipcMain.handle("erp:get-user-group", async (event, payload) => {
    const access = await accessForEvent(event);
    const blocked = chatUserRequired(access);
    if (blocked) return blocked;
    const me = String(access.employeeId).toLowerCase();
    const groupId = String(payload?.id || "").trim().toLowerCase();
    const config = await getConfig();
    const registry = await loadAccessRegistry(config);
    const directory = new Map(listChatUsersFromRegistry(registry).map((u) => [u.employeeId, u]));
    const store = await loadUserMessages(config);
    const group = store.groups?.[groupId];
    if (!group || !userGroupIsMember(group, me)) return { ok: false, message: "That group was not found." };
    // Opening the group marks the others' messages as read for me.
    let changed = false;
    const readNow = new Date().toISOString();
    for (const m of group.messages) {
      if (m.type === "system") continue;
      if (m.from !== me && userMessageVisibleFor(m, me)
        && !(m.readBy || []).includes(me)) {
        m.readBy = [...(m.readBy || []), me];
        if (!(m.deliveredBy || []).includes(me)) {
          m.deliveredBy = [...(m.deliveredBy || []), me];
        }
        m.readAt = { ...(m.readAt || {}), [me]: readNow };
        changed = true;
      }
    }
    if (changed) {
      group.updatedAt = new Date().toISOString();
      await saveUserMessagesMerged(config, store);
    }
    return { ok: true, group: userGroupDetail(group, directory, me, userMessageBlockedIds(store, me)) };
  });
  ipcMain.handle("erp:send-user-group-message", async (event, payload) => {
    const access = await accessForEvent(event);
    const blocked = chatUserRequired(access);
    if (blocked) return blocked;
    const me = String(access.employeeId).toLowerCase();
    const groupId = String(payload?.groupId || "").trim().toLowerCase();
    const text = String(payload?.text || "").trim();
    let attachmentsIn = [];
    try {
      attachmentsIn = validateMessageAttachmentList(payload?.attachments || []);
    } catch (error) {
      return { ok: false, message: error.message || String(error) };
    }
    if (!text && !attachmentsIn.length) return { ok: false, message: "Write a message or attach a file first." };
    if (text.length > USER_MESSAGE_MAX_CHARS) return { ok: false, message: "Please keep the message under 2000 characters." };
    if (!groupId) return { ok: false, message: "Choose a group to message." };
    const config = await getConfig();
    const registry = await loadAccessRegistry(config);
    const directory = new Map(listChatUsersFromRegistry(registry).map((u) => [u.employeeId, u]));
    const store = await loadUserMessages(config);
    const group = store.groups?.[groupId];
    if (!group || !userGroupIsMember(group, me)) return { ok: false, message: "That group was not found." };
    const blockedIds = userMessageBlockedIds(store, me);
    const reply = validateUserMessageReply(group, payload?.replyToId, me, blockedIds);
    if (reply.error) return { ok: false, message: reply.error };
    const members = (group.members || []).map(
      (id) => directory.get(id) || { employeeId: id, fullName: id });
    const mentions = resolveUserMessageMentions(text, members, payload?.mentions || [], me);
    const attachments = [];
    for (const file of attachmentsIn) {
      try {
        attachments.push(await saveUserMessageAttachment(config, groupId, file));
      } catch (error) {
        return { ok: false, message: error.message || String(error) };
      }
    }
    const sentAt = new Date().toISOString();
    group.messages.push({
      id: `umsg-${Date.now()}-${crypto.randomBytes(4).toString("hex")}`,
      from: me,
      authorName: access.fullName || access.username || "",
      text,
      at: sentAt,
      readBy: [me],
      deliveredBy: [me],
      readAt: { [me]: sentAt },
      attachments,
      ...(reply.id ? { replyToId: reply.id } : {}),
      ...(mentions.length ? { mentions } : {}),
    });
    if (group.messages.length > USER_MESSAGES_MAX) {
      group.messages = group.messages.slice(-USER_MESSAGES_MAX);
    }
    group.updatedAt = new Date().toISOString();
    await saveUserMessagesMerged(config, store);
    return { ok: true, group: userGroupDetail(group, directory, me, userMessageBlockedIds(store, me)), message: "Message sent." };
  });
  ipcMain.handle("erp:leave-user-group", async (event, payload) => {
    const access = await accessForEvent(event);
    const blocked = chatUserRequired(access);
    if (blocked) return blocked;
    const me = String(access.employeeId).toLowerCase();
    const actorName = access.fullName || access.username || me;
    const groupId = String(payload?.id || "").trim().toLowerCase();
    const config = await getConfig();
    const store = await loadUserMessages(config);
    const group = store.groups?.[groupId];
    if (!group || !userGroupIsMember(group, me)) return { ok: false, message: "That group was not found." };
    group.members = (group.members || []).filter((m) => m !== me);
    group.messages.push(userGroupSystemMessage(actorName, `${actorName} left the group`));
    if (group.messages.length > USER_MESSAGES_MAX) {
      group.messages = group.messages.slice(-USER_MESSAGES_MAX);
    }
    group.updatedAt = new Date().toISOString();
    await saveUserMessagesMerged(config, store);
    return { ok: true };
  });
  ipcMain.handle("erp:add-user-group-members", async (event, payload) => {
    const access = await accessForEvent(event);
    const blocked = chatUserRequired(access);
    if (blocked) return blocked;
    const me = String(access.employeeId).toLowerCase();
    const actorName = access.fullName || access.username || me;
    const groupId = String(payload?.id || "").trim().toLowerCase();
    const memberIds = [...new Set((payload?.members || []).map((m) => String(m || "").trim().toLowerCase()).filter(Boolean))].filter((m) => m !== me);
    if (!memberIds.length) return { ok: false, message: "Choose at least one user to add." };
    const config = await getConfig();
    const registry = await loadAccessRegistry(config);
    const directory = new Map(listChatUsersFromRegistry(registry).map((u) => [u.employeeId, u]));
    const unknown = memberIds.filter((m) => !directory.has(m));
    if (unknown.length) return { ok: false, message: "That user was not found." };
    const store = await loadUserMessages(config);
    const group = store.groups?.[groupId];
    if (!group || !userGroupIsMember(group, me)) return { ok: false, message: "That group was not found." };
    if (!userGroupCanManage(group, me)) return { ok: false, message: "Only the group creator or the Main Admin can add members." };
    const added = memberIds.filter((m) => !(group.members || []).includes(m));
    if (!added.length) return { ok: false, message: "Those users are already members." };
    group.members = [...(group.members || []), ...added].sort();
    const names = added.map((m) => directory.get(m)?.fullName || m).join(", ");
    group.messages.push(userGroupSystemMessage(actorName, `${actorName} added ${names}`));
    if (group.messages.length > USER_MESSAGES_MAX) {
      group.messages = group.messages.slice(-USER_MESSAGES_MAX);
    }
    group.updatedAt = new Date().toISOString();
    await saveUserMessagesMerged(config, store);
    return { ok: true, group: userGroupDetail(group, directory, me, userMessageBlockedIds(store, me)) };
  });
  ipcMain.handle("erp:remove-user-group-member", async (event, payload) => {
    const access = await accessForEvent(event);
    const blocked = chatUserRequired(access);
    if (blocked) return blocked;
    const me = String(access.employeeId).toLowerCase();
    const actorName = access.fullName || access.username || me;
    const groupId = String(payload?.id || "").trim().toLowerCase();
    const target = String(payload?.member || "").trim().toLowerCase();
    if (!target) return { ok: false, message: "Choose a member to remove." };
    if (target === me) return { ok: false, message: "Use Leave group to remove yourself." };
    const config = await getConfig();
    const registry = await loadAccessRegistry(config);
    const directory = new Map(listChatUsersFromRegistry(registry).map((u) => [u.employeeId, u]));
    const store = await loadUserMessages(config);
    const group = store.groups?.[groupId];
    if (!group || !userGroupIsMember(group, me)) return { ok: false, message: "That group was not found." };
    if (!userGroupCanManage(group, me)) return { ok: false, message: "Only the group creator or the Main Admin can remove members." };
    if (!(group.members || []).includes(target)) return { ok: false, message: "That user is not a member." };
    const targetName = directory.get(target)?.fullName || target;
    group.members = (group.members || []).filter((m) => m !== target);
    group.messages.push(userGroupSystemMessage(actorName, `${actorName} removed ${targetName}`));
    if (group.messages.length > USER_MESSAGES_MAX) {
      group.messages = group.messages.slice(-USER_MESSAGES_MAX);
    }
    group.updatedAt = new Date().toISOString();
    await saveUserMessagesMerged(config, store);
    return { ok: true, group: userGroupDetail(group, directory, me, userMessageBlockedIds(store, me)) };
  });
  // User-message attachments: read one (image preview) or open it with the
  // system's default app. Only the two participants of the conversation
  // can open its files; the path guard in readUserMessageAttachmentFile
  // keeps every read inside the conversation's attachments folder. A
  // group id (ugrp-…) resolves to the group instead — members only.
  function userMessageAttachmentContainer(store, me, withParam) {
    const withValue = String(withParam || "").trim().toLowerCase();
    if (withValue.startsWith("ugrp-")) {
      const group = store.groups?.[withValue];
      if (!group || !userGroupIsMember(group, me)) return null;
      return { key: withValue, container: group };
    }
    const key = userMessageKey(me, withValue);
    const conversation = store.conversations[key];
    if (!conversation || !(conversation.participants || []).includes(me)) return null;
    return { key, container: conversation };
  }
  // Shared attachment resolution for preview / open / download:
  // participant-or-member only, deleted/blocked hidden, path guard
  // inside readUserMessageAttachmentFile.
  async function resolveUserMessageAttachment(event, payload) {
    const access = await accessForEvent(event);
    const blocked = chatUserRequired(access);
    if (blocked) return { error: blocked };
    const me = String(access.employeeId).toLowerCase();
    const config = await getConfig();
    const store = await loadUserMessages(config);
    const found = userMessageAttachmentContainer(store, me, payload?.with);
    if (!found) {
      return { error: { ok: false, message: "This attachment is not available." } };
    }
    const { key, container } = found;
    const attachment = (container.messages || [])
      .flatMap((m) => m.attachments || [])
      .find((a) => a.id === String(payload?.attachmentId || ""));
    if (!attachment) {
      return { error: { ok: false, message: "This attachment is not available." } };
    }
    const ownerMessage = (container.messages || []).find((m) =>
      (m.attachments || []).some((a) => a.id === attachment.id));
    if (!ownerMessage || ownerMessage.deletedForEveryone
      || !userMessageVisibleFor(ownerMessage, me)) {
      return { error: { ok: false, message: "This attachment is not available." } };
    }
    if (key.startsWith("ugrp-") && ownerMessage.from !== me
      && userMessageBlockedIds(store, me).has(ownerMessage.from)) {
      return { error: { ok: false, message: "This attachment is not available." } };
    }
    const file = await readUserMessageAttachmentFile(config, key, attachment);
    if (!file) {
      return { error: { ok: false, message: "The attachment file could not be found." } };
    }
    return { file, attachment };
  }
  ipcMain.handle("erp:get-user-message-attachment", async (event, payload) => {
    const { file, error } = await resolveUserMessageAttachment(event, payload);
    if (error) return error;
    return {
      ok: true, name: file.name, mime: file.mime, size: file.data.length,
      dataUrl: `data:${file.mime || "application/octet-stream"};base64,${file.data.toString("base64")}`,
    };
  });
  // Download (1.0.91): copy the attachment into the user's
  // Downloads folder with the original filename, de-duplicated
  // as "name (1).ext" — never overwrites an existing file.
  ipcMain.handle("erp:download-user-message-attachment", async (event, payload) => {
    const { file, error } = await resolveUserMessageAttachment(event, payload);
    if (error) return error;
    const downloads = app.getPath("downloads");
    await fsp.mkdir(downloads, { recursive: true });
    const safeName = path.basename(String(file.name || "attachment"))
      .replace(/[\\/:*?"<>|]/g, "_") || "attachment";
    const ext = path.extname(safeName);
    const stem = ext ? safeName.slice(0, -ext.length) : safeName;
    let filename = safeName;
    for (let n = 1; fs.existsSync(path.join(downloads, filename)); n += 1) {
      filename = `${stem} (${n})${ext}`;
    }
    const target = path.join(downloads, filename);
    await fsp.writeFile(target, file.data);
    return {
      ok: true, filename, path: target,
      message: `Downloaded: ${filename} (Downloads folder)`,
    };
  });
  ipcMain.handle("erp:open-user-message-attachment", async (event, payload) => {
    const { file, error } = await resolveUserMessageAttachment(event, payload);
    if (error) return error;
    const opened = await shell.openPath(file.path);
    if (opened) return { ok: false, message: opened };
    return { ok: true };
  });
  // Block / unblock (1.0.69, Batch C1) — same shapes as online
  // Messages (api/_messages.cjs blocks/block/unblock). A normal
  // user lists only their own blocks; the Main Admin lists every
  // block and can remove any of them (unblock with `blocker`).
  ipcMain.handle("erp:get-blocked-users", async (event) => {
    const access = await accessForEvent(event);
    const blocked = chatUserRequired(access);
    if (blocked) return blocked;
    const me = String(access.employeeId).toLowerCase();
    const isMainAdmin = access.role === "main_admin" || MAIN_ADMIN_USERS.has(me);
    const config = await getConfig();
    const registry = await loadAccessRegistry(config);
    const directory = new Map(listChatUsersFromRegistry(registry).map((u) => [u.employeeId, u]));
    const store = await loadUserMessages(config);
    const out = [];
    for (const entry of Object.values(store.blocks || {})) {
      if (!entry || entry.active === false) continue;
      const blockerId = String(entry.blocker || "").toLowerCase();
      const blockedId = String(entry.blocked || "").toLowerCase();
      if (!isMainAdmin && blockerId !== me) continue;
      const person = directory.get(blockedId)
        || { employeeId: blockedId, fullName: blockedId, department: "", designation: "", role: "standard_user" };
      out.push({
        ...person,
        blockedAt: entry.at || "",
        ...(isMainAdmin
          ? { blockerId, blockerName: directory.get(blockerId)?.fullName || blockerId }
          : {}),
      });
    }
    out.sort((a, b) => String(a.fullName || "").localeCompare(String(b.fullName || ""), undefined, { sensitivity: "base" }));
    return { ok: true, blocked: out, isMainAdmin };
  });
  ipcMain.handle("erp:block-user", async (event, payload) => {
    const access = await accessForEvent(event);
    const blocked = chatUserRequired(access);
    if (blocked) return blocked;
    const me = String(access.employeeId).toLowerCase();
    const target = String(payload?.blocked || payload?.with || payload?.employeeId || "").trim().toLowerCase();
    if (!target) return { ok: false, message: "Choose a user to block." };
    if (target === me) return { ok: false, message: "You cannot block yourself." };
    const config = await getConfig();
    const registry = await loadAccessRegistry(config);
    const directory = new Map(listChatUsersFromRegistry(registry).map((u) => [u.employeeId, u]));
    if (userMessageIsMainAdminId(target, directory)) {
      return { ok: false, message: "The Main Admin cannot be blocked." };
    }
    const store = await loadUserMessages(config);
    if (!directory.has(target)) {
      const coMember = Object.values(store.groups || {}).some((g) =>
        userGroupIsMember(g, me) && (g.members || []).includes(target));
      if (!coMember) return { ok: false, message: "That user was not found." };
    }
    if (userMessageBlockActive(store, me, target)) {
      return { ok: true, message: "That user is already blocked." };
    }
    const now = new Date().toISOString();
    store.blocks[userMessageBlockKey(me, target)] = {
      blocker: me, blocked: target, at: now, updatedAt: now, active: true,
    };
    await saveUserMessagesMerged(config, store);
    const name = directory.get(target)?.fullName || target;
    return { ok: true, message: `${name} is blocked. They can no longer message you directly, and their group messages are hidden for you.` };
  });
  ipcMain.handle("erp:unblock-user", async (event, payload) => {
    const access = await accessForEvent(event);
    const blocked = chatUserRequired(access);
    if (blocked) return blocked;
    const me = String(access.employeeId).toLowerCase();
    const isMainAdmin = access.role === "main_admin" || MAIN_ADMIN_USERS.has(me);
    const target = String(payload?.blocked || payload?.with || payload?.employeeId || "").trim().toLowerCase();
    if (!target) return { ok: false, message: "Choose a user to unblock." };
    // Only the Main Admin may remove someone else's block.
    const blocker = isMainAdmin
      ? (String(payload?.blocker || "").trim().toLowerCase() || me) : me;
    const config = await getConfig();
    const store = await loadUserMessages(config);
    const key = userMessageBlockKey(blocker, target);
    const entry = store.blocks?.[key];
    if (!entry || entry.active === false) {
      return { ok: true, message: "That user is not blocked." };
    }
    const now = new Date().toISOString();
    store.blocks[key] = { ...entry, active: false, updatedAt: now };
    await saveUserMessagesMerged(config, store);
    return { ok: true, message: "Block removed. Direct messages are open again." };
  });
  // Message options (1.0.70, Batch C2) — same rules/shapes as
  // online Messages. One IPC: { action, with, messageId, ... }
  // where action is react/star/pin/edit/delete/forward/info and
  // `with` is the peer Employee ID or group id. Only the author
  // edits or deletes for everyone; delete-for-me touches only
  // the caller's view; reactions/forward respect block rules
  // (desktop LAN is single-company, so company scoping is the
  // directory itself); pin is in-conversation, star is personal.
  ipcMain.handle("erp:user-message-action", async (event, payload) => {
    const access = await accessForEvent(event);
    const blocked = chatUserRequired(access);
    if (blocked) return blocked;
    const me = String(access.employeeId).toLowerCase();
    const action = String(payload?.action || "");
    const config = await getConfig();
    const registry = await loadAccessRegistry(config);
    const directory = new Map(listChatUsersFromRegistry(registry).map((u) => [u.employeeId, u]));
    const store = await loadUserMessages(config);
    const blockedIds = userMessageBlockedIds(store, me);
    const found = userMessageAttachmentContainer(store, me, payload?.with);
    if (!found) return { ok: false, message: "That message was not found." };
    const { key, container } = found;
    const isGroup = key.startsWith("ugrp-");
    const message = (container.messages || []).find(
      (m) => m.id === String(payload?.messageId || ""));
    if (!message || !userMessageVisibleFor(message, me)) {
      return { ok: false, message: "That message was not found." };
    }
    const hidden = Boolean(isGroup && message.type !== "system"
      && message.from !== me && blockedIds.has(message.from));
    const pairBlocked = (otherId) => {
      if (access.role === "main_admin" || MAIN_ADMIN_USERS.has(me)) return false;
      if (userMessageIsMainAdminId(otherId, directory) || otherId === me) return false;
      return userMessageBlockActive(store, otherId, me)
        || userMessageBlockActive(store, me, otherId);
    };
    const shaped = () => shapeUserMessagesForViewer(
      [message], me, isGroup ? blockedIds : null)[0];
    const save = async () => {
      if (isGroup) container.updatedAt = new Date().toISOString();
      await saveUserMessagesMerged(config, store);
    };
    if (action === "info") {
      if (message.type === "system" || hidden) {
        return { ok: false, message: "That message was not found." };
      }
      const memberIds = isGroup ? (container.members || [])
        : (container.participants || []);
      const nameOf = (id) => directory.get(id)?.fullName
        || (id === message.from ? (message.authorName || id) : id);
      const readBy = (message.readBy || [])
        .filter((id) => id !== message.from)
        .map((id) => ({
          employeeId: id, fullName: nameOf(id),
          readAt: (message.readAt || {})[id] || "",
        }));
      const notReadBy = memberIds
        .filter((id) => id !== message.from && !(message.readBy || []).includes(id))
        .map((id) => ({ employeeId: id, fullName: nameOf(id) }));
      return {
        ok: true,
        info: {
          message: shaped(), sentAt: message.at || "",
          editedAt: message.editedAt || "",
          authorName: message.authorName || nameOf(message.from),
          readBy, notReadBy,
        },
      };
    }
    if (message.type === "system") {
      return { ok: false, message: "That message was not found." };
    }
    if (action === "react") {
      const emoji = String(payload?.emoji || "");
      if (emoji && !USER_MESSAGE_REACTIONS.includes(emoji)) {
        return { ok: false, message: "Choose a reaction." };
      }
      if (message.deletedForEveryone || hidden) {
        return { ok: false, message: "That message was not found." };
      }
      if (pairBlocked(message.from)) {
        return { ok: false, message: USER_MESSAGE_BLOCKED_SEND };
      }
      const now = new Date().toISOString();
      message.reactions = [
        ...(message.reactions || []).filter((r) => r.employeeId !== me),
        { employeeId: me, emoji, at: now },
      ];
      touchUserMessage(message);
      await save();
      return { ok: true, message: shaped() };
    }
    if (action === "star") {
      if (message.deletedForEveryone || hidden) {
        return { ok: false, message: "That message was not found." };
      }
      const want = payload?.starred !== false;
      message.starredBy = want
        ? [...new Set([...(message.starredBy || []), me])]
        : (message.starredBy || []).filter((id) => id !== me);
      message.starState = { ...(message.starState || {}),
        [me]: { starred: want, at: new Date().toISOString() } };
      touchUserMessage(message);
      await save();
      return { ok: true, starred: want, message: shaped() };
    }
    if (action === "pin") {
      if (message.deletedForEveryone || hidden) {
        return { ok: false, message: "That message was not found." };
      }
      const want = payload?.pinned !== false;
      if (want && !message.pinned) {
        const pinnedCount = (container.messages || []).filter(
          (m) => m.pinned && !m.deletedForEveryone).length;
        if (pinnedCount >= USER_MESSAGE_PIN_MAX) {
          return { ok: false, message: `You can pin up to ${USER_MESSAGE_PIN_MAX} messages in a chat. Unpin one first.` };
        }
      }
      message.pinned = want;
      message.pinnedBy = want ? me : "";
      message.pinnedAt = want ? new Date().toISOString() : "";
      touchUserMessage(message);
      await save();
      return { ok: true, pinned: want, message: shaped() };
    }
    if (action === "edit") {
      const text = String(payload?.text || "").trim();
      if (!text) return { ok: false, message: "Write a message first." };
      if (text.length > USER_MESSAGE_MAX_CHARS) {
        return { ok: false, message: "Please keep the message under 2000 characters." };
      }
      if (message.deletedForEveryone) {
        return { ok: false, message: "That message was not found." };
      }
      if (message.from !== me) {
        return { ok: false, message: "You can only edit your own messages." };
      }
      message.text = text;
      message.editedAt = new Date().toISOString();
      if (isGroup) {
        const members = (container.members || []).map(
          (id) => directory.get(id) || { employeeId: id, fullName: id });
        message.mentions = resolveUserMessageMentions(
          text, members, payload?.mentions || [], me);
      }
      touchUserMessage(message);
      await save();
      return { ok: true, message: shaped() };
    }
    if (action === "delete") {
      const scope = String(payload?.scope || "me");
      if (!["me", "everyone"].includes(scope)) {
        return { ok: false, message: "Choose how to delete this message." };
      }
      if (scope === "everyone") {
        if (message.from !== me) {
          return { ok: false, message: "You can only delete your own messages for everyone." };
        }
        if (!message.deletedForEveryone) {
          // Content is cleared in the store, not only masked.
          message.text = "";
          message.attachments = [];
          message.reactions = [];
          message.starredBy = [];
          message.starState = {};
          message.mentions = [];
          message.pinned = false;
          message.deletedForEveryone = true;
          touchUserMessage(message);
          await save();
        }
        return { ok: true, message: shaped() };
      }
      message.deletedFor = [...new Set([...(message.deletedFor || []), me])];
      message.starredBy = (message.starredBy || []).filter((id) => id !== me);
      message.starState = { ...(message.starState || {}),
        [me]: { starred: false, at: new Date().toISOString() } };
      const now = new Date().toISOString();
      message.reactions = [
        ...(message.reactions || []).filter((r) => r.employeeId !== me),
        { employeeId: me, emoji: "", at: now },
      ];
      touchUserMessage(message);
      await save();
      return { ok: true, deletedForMe: true };
    }
    if (action === "forward") {
      if (message.deletedForEveryone || hidden) {
        return { ok: false, message: "That message was not found." };
      }
      if (!message.text && !(message.attachments || []).length) {
        return { ok: false, message: "That message has nothing to forward." };
      }
      const toGroupId = String(payload?.toGroupId || "").trim().toLowerCase();
      const to = String(payload?.to || "").trim().toLowerCase();
      let target = null;
      let targetKey = "";
      let targetLabel = "";
      if (toGroupId) {
        target = store.groups?.[toGroupId];
        if (!target || !userGroupIsMember(target, me)) {
          return { ok: false, message: "That group was not found." };
        }
        targetKey = toGroupId;
        targetLabel = target.name || "the group";
      } else if (to) {
        if (to === me) return { ok: false, message: "You cannot message yourself." };
        const peer = directory.get(to);
        if (!peer) return { ok: false, message: "That user was not found." };
        if (userMessageDirectSendBlocked(store, me, to, directory, access)) {
          return { ok: false, message: USER_MESSAGE_BLOCKED_SEND };
        }
        targetKey = userMessageKey(me, to);
        target = store.conversations[targetKey];
        if (!target) {
          target = { participants: [me, to].sort(), messages: [] };
          store.conversations[targetKey] = target;
        }
        targetLabel = peer.fullName || to;
      } else {
        return { ok: false, message: "Choose where to forward this message." };
      }
      // Attachments are copied into the target conversation's
      // folder (files are stored per conversation on the share).
      const attachments = [];
      for (const att of message.attachments || []) {
        const file = await readUserMessageAttachmentFile(config, key, att);
        if (!file) return { ok: false, message: "The attachment file could not be found." };
        attachments.push(await saveUserMessageAttachment(config, targetKey, {
          name: att.name, mime: att.mime || "",
          data: file.data.toString("base64"),
        }));
      }
      const sentAt = new Date().toISOString();
      target.messages.push({
        id: `umsg-${Date.now()}-${crypto.randomBytes(4).toString("hex")}`,
        from: me,
        authorName: access.fullName || access.username || "",
        text: message.text || "",
        at: sentAt,
        readBy: [me],
      deliveredBy: [me],
        readAt: { [me]: sentAt },
        attachments,
        forwarded: true,
      });
      if (target.messages.length > USER_MESSAGES_MAX) {
        target.messages = target.messages.slice(-USER_MESSAGES_MAX);
      }
      if (toGroupId) target.updatedAt = sentAt;
      await saveUserMessagesMerged(config, store);
      return { ok: true, message: `Forwarded to ${targetLabel}.` };
    }
    return { ok: false, message: "That message option is not available." };
  });
  // Starred messages (personal, Batch C2): only the caller's
  // stars, only in conversations they still belong to.
  ipcMain.handle("erp:get-starred-messages", async (event) => {
    const access = await accessForEvent(event);
    const blocked = chatUserRequired(access);
    if (blocked) return blocked;
    const me = String(access.employeeId).toLowerCase();
    const config = await getConfig();
    const registry = await loadAccessRegistry(config);
    const directory = new Map(listChatUsersFromRegistry(registry).map((u) => [u.employeeId, u]));
    const store = await loadUserMessages(config);
    const blockedIds = userMessageBlockedIds(store, me);
    const out = [];
    for (const [key, conv] of Object.entries(store.conversations || {})) {
      const parts = Array.isArray(conv.participants) ? conv.participants : key.split("|");
      if (!parts.includes(me)) continue;
      const peerId = parts.find((part) => part !== me) || "";
      for (const m of conv.messages || []) {
        if (!(m.starredBy || []).includes(me) || m.deletedForEveryone
          || !userMessageVisibleFor(m, me) || m.type === "system") continue;
        out.push({
          message: shapeUserMessagesForViewer([m], me, null)[0],
          conversationKind: "direct", groupId: "", groupName: "",
          peerId, peerName: directory.get(peerId)?.fullName || peerId,
        });
      }
    }
    for (const group of Object.values(store.groups || {})) {
      if (!userGroupIsMember(group, me)) continue;
      for (const m of group.messages || []) {
        if (!(m.starredBy || []).includes(me) || m.deletedForEveryone
          || !userMessageVisibleFor(m, me) || m.type === "system") continue;
        if (m.from !== me && blockedIds.has(m.from)) continue;
        out.push({
          message: shapeUserMessagesForViewer([m], me, blockedIds)[0],
          conversationKind: "group", groupId: group.id,
          groupName: group.name || "", peerId: "", peerName: "",
        });
      }
    }
    out.sort((a, b) => String(b.message.at || "").localeCompare(String(a.message.at || "")));
    return { ok: true, starred: out.slice(0, 200) };
  });

  // Message Backup (1.0.80): Excel/JSON export of LAN messages to
  // Downloads. scope "own" = only conversations the signed-in user
  // participates in (any signed-in user; delete-for-me messages are
  // excluded and blocked group authors stay masked, exactly like
  // the thread view). scope "all" = every LAN conversation, Main
  // Admin only — enforced here in IPC, not just by hiding the menu
  // item. Attachment files are listed by name/size only. Every
  // download is written to the user-activity log.
  ipcMain.handle("erp:export-message-backup", async (event, payload) => {
    const access = await accessForEvent(event);
    const blocked = chatUserRequired(access);
    if (blocked) return blocked;
    const me = String(access.employeeId).toLowerCase();
    const scope = payload?.scope === "all" ? "all" : "own";
    if (scope === "all" && access.role !== "main_admin") {
      return { ok: false, message: "Only the Main Admin can download the full message backup. You can download your own message backup from the Messages menu." };
    }
    const options = messageBackup.parseBackupOptions(payload || {});
    if (!options.ok) return { ok: false, message: options.message };
    const config = await getConfig();
    const registry = await loadAccessRegistry(config);
    const directory = new Map(
      listChatUsersFromRegistry(registry).map((u) => [u.employeeId, u]));
    const store = await loadUserMessages(config);
    const blockedIds = userMessageBlockedIds(store, me);
    const nameOf = (id) => directory.get(String(id || "").toLowerCase())?.fullName || "";
    const normalizeMessage = (m, isGroup) => {
      const from = String(m.from || "").toLowerCase();
      const hidden = scope === "own" && isGroup && m.type !== "system"
        && from !== me && blockedIds.has(from);
      return {
        id: m.id,
        senderId: from,
        authorName: hidden ? "" : (m.authorName || nameOf(from)),
        kind: m.type === "system" ? "system" : "user",
        body: hidden ? "" : (m.text || ""),
        at: m.at || "",
        replyToId: m.replyToId || "",
        editedAt: m.editedAt || "",
        deletedForEveryone: Boolean(m.deletedForEveryone),
        deletedFor: m.deletedFor || [],
        forwarded: Boolean(m.forwarded),
        pinned: Boolean(m.pinned),
        pinnedBy: m.pinnedBy || "",
        pinnedAt: m.pinnedAt || "",
        mentions: hidden ? [] : (m.mentions || []),
        reactions: hidden ? [] : (m.reactions || []),
        starredBy: m.starredBy || [],
        readBy: m.readBy || [],
        readAt: m.readAt || {},
        attachments: hidden ? [] : (m.attachments || []).map((a) => ({
          id: a.id || "", name: a.name || "", mime: a.mime || "",
          sizeBytes: Number(a.size) || 0,
        })),
      };
    };
    const pickMessages = (messages, isGroup) => (messages || [])
      .filter((m) => messageBackup.inRange(m.at, options))
      .filter((m) => scope === "all" || userMessageVisibleFor(m, me))
      .map((m) => normalizeMessage(m, isGroup));
    const conversations = [];
    for (const [key, conv] of Object.entries(store.conversations || {})) {
      const parts = (Array.isArray(conv.participants) && conv.participants.length
        ? conv.participants : key.split("|"))
        .map((id) => String(id).toLowerCase());
      if (scope === "own" && !parts.includes(me)) continue;
      conversations.push({
        id: `direct:${key}`,
        kind: "direct",
        name: "",
        companyId: null,
        companyName: "Square Fashions",
        createdBy: "",
        createdAt: "",
        updatedAt: "",
        members: parts.map((id) => ({
          employeeId: id, fullName: nameOf(id),
        })),
        messages: pickMessages(conv.messages, false),
      });
    }
    for (const group of Object.values(store.groups || {})) {
      const members = (group.members || []).map((id) => String(id).toLowerCase());
      if (scope === "own" && !members.includes(me)) continue;
      conversations.push({
        id: group.id,
        kind: "group",
        name: group.name || "",
        companyId: null,
        companyName: "Square Fashions",
        createdBy: group.createdBy || "",
        createdAt: group.createdAt || "",
        updatedAt: group.updatedAt || "",
        members: members.map((id) => ({
          employeeId: id, fullName: nameOf(id),
        })),
        messages: pickMessages(group.messages, true),
      });
    }
    // Cap honestly: keep the newest MAX_MESSAGES across the backup.
    let total = conversations.reduce((sum, c) => sum + c.messages.length, 0);
    let truncated = false;
    if (total > messageBackup.MAX_MESSAGES) {
      truncated = true;
      const stamped = [];
      for (const conv of conversations) {
        for (const m of conv.messages) stamped.push({ at: m.at || "", conv, m });
      }
      stamped.sort((a, b) => String(b.at).localeCompare(String(a.at)));
      const keep = new Set(
        stamped.slice(0, messageBackup.MAX_MESSAGES).map((x) => x.m));
      for (const conv of conversations) {
        conv.messages = conv.messages.filter((m) => keep.has(m));
      }
      total = messageBackup.MAX_MESSAGES;
    }
    const backup = messageBackup.buildBackup({
      meta: {
        source: "desktop",
        scope,
        scopeLabel: scope === "all"
          ? "All office LAN conversations (Main Admin backup)"
          : "My conversations only",
        company: "Square Fashions",
        exportedBy: access.fullName || access.username || me,
        exportedById: me,
      },
      options,
      conversations,
      truncated,
      scanTruncated: false,
      optionsAvailable: true,
    });
    const file = await messageBackup.buildBackupFile(backup, options);
    const downloads = app.getPath("downloads");
    await fsp.mkdir(downloads, { recursive: true });
    const baseName = messageBackup.backupFilename(
      scope === "all" ? "ZBOM-Message-Backup" : "ZBOM-My-Message-Backup",
      options.format);
    const ext = path.extname(baseName);
    const stem = path.basename(baseName, ext);
    let filename = baseName;
    let destPath = path.join(downloads, filename);
    let n = 1;
    while (fs.existsSync(destPath)) {
      filename = `${stem}_${n}${ext}`;
      destPath = path.join(downloads, filename);
      n += 1;
    }
    await fsp.writeFile(destPath, file.buffer);
    await appendUserActivity(config, userActivityEntry({
      by: me,
      byName: access.fullName || "",
      action: "message-backup-download",
      module: "Messages",
      moduleLabel: "Messages",
      file: filename,
      detail: `Message backup downloaded: scope=${scope}, range=${options.range}, format=${options.format}, messages=${backup.counts.messages}, conversations=${backup.counts.conversations}${truncated ? ", truncated at cap" : ""}.`,
    })).catch(() => {});
    return {
      ok: true,
      filename,
      path: destPath,
      messageCount: backup.counts.messages,
      conversationCount: backup.counts.conversations,
      truncated,
      message: `Message backup downloaded to Downloads: ${filename} (${backup.counts.messages.toLocaleString("en-US")} messages, ${backup.counts.conversations} conversations).`
        + (truncated
          ? ` It reached the ${messageBackup.MAX_MESSAGES.toLocaleString("en-US")}-message limit and holds the newest messages — choose a shorter date range for older messages.`
          : ""),
    };
  });

  // Genuine User Reviews: submit/update, list, and Admin moderation.
  ipcMain.handle("erp:submit-review", async (event, payload) => {
    const access = await accessForEvent(event);
    if (!access || access.role === "guest" || !access.employeeId) {
      return { ok: false, message: "Sign in before leaving a review." };
    }
    const stars = Number(payload?.stars);
    if (!REVIEW_STARS.includes(stars)) return { ok: false, message: "Please choose 4 stars or 5 stars." };
    const comment = String(payload?.comment || "").trim();
    if (!comment) return { ok: false, message: "Write a short comment about your experience." };
    if (comment.length > 1000) return { ok: false, message: "Please keep the comment under 1000 characters." };
    const userId = String(access.employeeId).toLowerCase();
    const config = await getConfig();
    const store = await loadReviews(config);
    const now = new Date().toISOString();
    let review = store.reviews.find((r) => String(r.userId || "").toLowerCase() === userId && !r.removed);
    if (review) {
      // One active review per user: submitting again updates it.
      review.stars = stars;
      review.comment = comment;
      review.updatedAt = now;
      review.history = review.history || [];
      review.history.push({ at: now, by: userId, action: "updated", note: "User updated their review." });
    } else {
      review = {
        id: `rev-${Date.now()}-${crypto.randomBytes(4).toString("hex")}`,
        userId,
        userName: access.fullName || access.username || "",
        stars,
        comment,
        createdAt: now,
        updatedAt: now,
        hidden: false,
        removed: false,
        history: [{ at: now, by: userId, action: "created", note: "Review submitted by the user." }],
      };
      store.reviews.unshift(review);
    }
    await saveReviews(config, store);
    return { ok: true, review, summary: reviewSummary(store.reviews), message: "Thank you — your review was saved." };
  });
  ipcMain.handle("erp:get-reviews", async (event) => {
    const access = await accessForEvent(event);
    const isMainAdmin = access.role === "main_admin";
    const config = await getConfig();
    const store = await loadReviews(config);
    const userId = String(access.employeeId || "").toLowerCase();
    const visible = store.reviews.filter((r) => !r.hidden && !r.removed);
    const own = userId ? store.reviews.find((r) => String(r.userId || "").toLowerCase() === userId && !r.removed) || null : null;
    // Public list (1.0.66, same shape as web): name/stars/comment/
    // dates only — no employee id, no moderation history. Only the
    // Main Admin `all` list carries those. Submit stays signed-in.
    const publicReviews = visible.map((r) => ({
      id: r.id, userName: r.userName || "", stars: r.stars,
      comment: r.comment || "", createdAt: r.createdAt || "",
      updatedAt: r.updatedAt || r.createdAt || "",
      hidden: false, removed: false,
    }));
    return {
      ok: true,
      reviews: publicReviews,
      all: isMainAdmin ? store.reviews : undefined,
      own,
      summary: reviewSummary(store.reviews),
      signedIn: access.role !== "guest",
    };
  });
  ipcMain.handle("erp:moderate-review", async (event, payload) => {
    const access = await accessForEvent(event);
    if (access.role !== "main_admin") return { ok: false, message: "Only the Main Admin can moderate reviews." };
    const reviewId = String(payload?.reviewId || "");
    const action = String(payload?.action || "");
    if (!["hide", "unhide", "remove"].includes(action)) return { ok: false, message: "Choose hide, unhide or remove." };
    const config = await getConfig();
    const store = await loadReviews(config);
    const review = store.reviews.find((r) => r.id === reviewId);
    if (!review) return { ok: false, message: "No review was found." };
    const now = new Date().toISOString();
    if (action === "hide") { review.hidden = true; review.updatedAt = now; }
    if (action === "unhide") { review.hidden = false; review.updatedAt = now; }
    if (action === "remove") { review.removed = true; review.updatedAt = now; }
    review.history = review.history || [];
    review.history.push({
      at: now,
      by: String(access.employeeId || access.username || "31001625").toLowerCase(),
      action: action === "remove" ? "removed" : action === "hide" ? "hidden" : "unhidden",
      note: `Review ${action === "remove" ? "removed" : action === "hide" ? "hidden" : "unhidden"} by the Main Admin.`,
    });
    await saveReviews(config, store);
    return { ok: true, review, summary: reviewSummary(store.reviews), message: `The review was ${action === "remove" ? "removed" : action === "hide" ? "hidden" : "shown again"}.` };
  });
  // Access Requests (1.0.88): submit / mine / list / decide.
  // Salary can never be requested. Approve grants View: grant-locked
  // modules via module-grants.json, deny-locked by removing the user
  // deny in module-access.json. Audit via module-access audit log.
  ipcMain.handle("erp:submit-access-request", async (event, payload) => {
    const access = await accessForEvent(event);
    if (!access || access.role === "guest" || !access.employeeId) {
      return { ok: false, message: "Sign in with your company account first, then request access." };
    }
    if (access.role === "free_user") {
      return { ok: false, message: "A company account is needed to request module access." };
    }
    const moduleId = String(payload?.moduleId || "").trim();
    if (/salar|sellary/i.test(moduleId)) return { ok: false, message: "Salary access cannot be requested." };
    const mod = MODULE_ACCESS_MODULES.find((m) => m.id === moduleId);
    if (!mod) return { ok: false, message: "Unknown module." };
    const note = String(payload?.note || "").trim().slice(0, 500);
    const userId = String(access.employeeId).toLowerCase();
    const config = await getConfig();
    const store = await loadAccessRequests(config);
    const now = new Date().toISOString();
    let request = store.requests.find((r) => r.userId === userId && r.moduleId === moduleId && r.status === "pending");
    if (request) {
      request.note = note;
      request.updatedAt = now;
      await saveAccessRequests(config, store);
      return { ok: true, request, message: "Your access request is already pending — the note was updated." };
    }
    request = {
      id: `ar-${Date.now()}-${crypto.randomBytes(4).toString("hex")}`,
      userId, userName: access.fullName || access.username || "",
      companyName: "Square Fashions", department: access.department || "",
      moduleId, moduleLabel: mod.label, note, status: "pending",
      rejectReason: "", createdAt: now, updatedAt: now, decidedBy: "", decidedAt: null,
    };
    store.requests.unshift(request);
    await saveAccessRequests(config, store);
    return { ok: true, request, message: "Access request sent. The Admin will review it." };
  });
  ipcMain.handle("erp:get-my-access-requests", async (event) => {
    const access = await accessForEvent(event);
    if (!access || !access.employeeId) return { ok: false, message: "Sign in first." };
    const config = await getConfig();
    const store = await loadAccessRequests(config);
    const userId = String(access.employeeId).toLowerCase();
    return { ok: true, requests: store.requests.filter((r) => r.userId === userId) };
  });
  ipcMain.handle("erp:list-access-requests", async (event) => {
    const access = await accessForEvent(event);
    if (access.role !== "main_admin" && access.role !== "admin") {
      return { ok: false, message: "Only an Admin can review access requests." };
    }
    const config = await getConfig();
    const store = await loadAccessRequests(config);
    return { ok: true, requests: store.requests };
  });
  ipcMain.handle("erp:decide-access-request", async (event, payload) => {
    const access = await accessForEvent(event);
    if (access.role !== "main_admin" && access.role !== "admin") {
      return { ok: false, message: "Only an Admin can review access requests." };
    }
    const decision = String(payload?.decision || "");
    if (!["approved", "rejected"].includes(decision)) {
      return { ok: false, message: "Decision must be approved or rejected." };
    }
    const config = await getConfig();
    const store = await loadAccessRequests(config);
    const request = store.requests.find((r) => r.id === String(payload?.id || ""));
    if (!request) return { ok: false, message: "Request not found." };
    if (request.status !== "pending") return { ok: false, message: `This request was already ${request.status}.` };
    const actor = String(access.employeeId || access.username || "admin").toLowerCase();
    if (decision === "approved") {
      if (GRANT_MODULES.some((m) => m.id === request.moduleId)) {
        const grants = await loadModuleGrants(config, true);
        const ids = new Set((grants.grants[request.moduleId] || []).map((v) => String(v).toLowerCase()));
        ids.add(request.userId);
        grants.grants[request.moduleId] = [...ids];
        grants.updatedBy = actor;
        await saveModuleGrants(config, grants);
      }
      const rules = await loadModuleAccess(config, true);
      const denied = rules.userDenies?.[request.userId];
      if (Array.isArray(denied) && denied.includes(request.moduleId)) {
        rules.userDenies[request.userId] = denied.filter((m) => m !== request.moduleId);
        if (!rules.userDenies[request.userId].length) delete rules.userDenies[request.userId];
        rules.updatedBy = actor;
        await saveModuleAccess(config, rules, { removedIds: [request.userId] });
      }
    }
    const now = new Date().toISOString();
    request.status = decision;
    request.rejectReason = decision === "rejected" ? String(payload?.reason || "").trim().slice(0, 500) : "";
    request.decidedBy = actor;
    request.decidedAt = now;
    request.updatedAt = now;
    await saveAccessRequests(config, store);
    await appendModuleAccessAudit(config, {
      at: now, by: actor, action: `access-request-${decision}`,
      moduleId: request.moduleId, userId: request.userId,
    }).catch(() => {});
    return {
      ok: true, request,
      message: decision === "approved"
        ? `Access approved — ${request.userName || request.userId} can now view ${request.moduleLabel || request.moduleId}.`
        : "Access request rejected.",
    };
  });

function rolePermissionFlags(role) {
  const perms = ROLE_PERMISSIONS[normalizeRole(role)] || new Set();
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
function summarizeUserActivity(events) {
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
    lastModule: lastModuleEvent?.module || "",
    lastModuleLabel: lastModuleEvent?.moduleLabel || lastModuleEvent?.module || "",
    lastFile: lastModuleEvent?.file || "",
    lastAccessAt: events[0]?.at || "",
    lastDataUpdateAt: lastDataEvent?.at || "",
  };
}
  ipcMain.handle("erp:get-user-activity", async (event, payload) => {
    const access = await accessForEvent(event);
    if (access.role !== "main_admin") {
      return { ok: false, message: "Only the Main Admin can view user activity." };
    }
    const config = await getConfig();
    const registry = await loadAccessRegistry(config);
    const rules = await loadModuleAccess(config);
    const grants = await loadModuleGrants(config);
    const activity = await loadUserActivity(config);
    const selectedId = String(payload?.employeeId || "").trim().toLowerCase();
    const profiles = [];
    const mainAdminProfile = {
      employeeId: "31001625",
      username: "31001625",
      fullName: "Zakaria Alam Mithu",
      department: "All Departments",
      designation: "Main Admin",
      role: "main_admin",
      active: true,
      createdAt: "",
      lastLoginAt: registry.mainAdminActivity?.lastLoginAt || "",
      lastLogoutAt: registry.mainAdminActivity?.lastLogoutAt || "",
      lastSeenAt: registry.mainAdminActivity?.lastSeenAt || "",
      loginCount: registry.mainAdminActivity?.loginCount || 0,
      totalUsageSeconds: registry.mainAdminActivity?.totalUsageSeconds || 0,
      filePermissions: [],
      departments: [...(registry.departments || [])],
      matchIds: ["31001625", "zakaria", "zakaria-sflfu"],
    };
    profiles.push(mainAdminProfile);
    for (const account of registry.subAdmins || []) {
      const employeeId = String(account.employeeId || "").trim().toLowerCase();
      const username = String(account.windowsUsername || account.employeeId || "").trim().toLowerCase();
      profiles.push({
        employeeId,
        username,
        fullName: account.fullName || "",
        department: account.department || "",
        designation: account.designation || "",
        role: normalizeRole(account.role),
        active: account.active !== false,
        createdAt: account.createdAt || "",
        lastLoginAt: account.lastLoginAt || "",
        lastLogoutAt: account.lastLogoutAt || "",
        lastSeenAt: account.lastSeenAt || "",
        loginCount: account.loginCount || 0,
        totalUsageSeconds: account.totalUsageSeconds || 0,
        filePermissions: Array.isArray(account.filePermissions) ? account.filePermissions : [],
        departments: ["main_admin", "admin", "master_user"].includes(normalizeRole(account.role))
          ? [...(registry.departments || [])]
          : (account.department ? [account.department] : []),
        matchIds: [...new Set([employeeId, username].filter(Boolean))],
      });
    }
    for (const profile of profiles) {
      profile.permissions = rolePermissionFlags(profile.role);
      profile.moduleAccess = effectiveModuleAccess(rules, profile.employeeId, profile.departments, profile.role === "main_admin", grants);
      profile.disabledModules = MODULE_ACCESS_MODULES.filter((m) => profile.moduleAccess[m.id] === false).map((m) => m.id);
      const events = activity.filter((e) => profile.matchIds.includes(e.by));
      profile.activitySummary = summarizeUserActivity(events);
      profile.hasActivity = events.length > 0;
    }
    const moduleCounts = {};
    for (const e of activity) {
      if (e.action === "module_open" && (e.module || e.moduleLabel)) {
        const key = e.module || e.moduleLabel;
        moduleCounts[key] = moduleCounts[key] || { module: key, moduleLabel: e.moduleLabel || key, count: 0 };
        moduleCounts[key].count += 1;
      }
    }
    const mostUsedModules = Object.values(moduleCounts).sort((a, b) => b.count - a.count).slice(0, 5);
    const filtered = selectedId ? activity.filter((e) => {
      const profile = profiles.find((u) => u.employeeId === selectedId || u.username === selectedId);
      return profile ? profile.matchIds.includes(e.by) : e.by === selectedId;
    }) : activity;
    return {
      ok: true,
      users: profiles,
      activity: filtered.slice(0, 500),
      totalActivityEntries: activity.length,
      overview: {
        totalUsers: profiles.length,
        activeUsers: profiles.filter((u) => u.active).length,
        inactiveUsers: profiles.filter((u) => !u.active).length,
        mostUsedModules,
      },
    };
  });
  ipcMain.handle("erp:get-module-access", async (event) => {
    const access = await accessForEvent(event);
    const config = await getConfig();
    const rules = await loadModuleAccess(config);
    const isMainAdmin = access.role === "main_admin";
    const effective = await effectiveModuleAccessForAccess(access);
    return {
      ok: true,
      modules: MODULE_ACCESS_MODULES,
      effective,
      rules: isMainAdmin ? rules : null,
      audit: isMainAdmin ? await loadModuleAccessAudit(config) : null,
    };
  });
  ipcMain.handle("erp:set-module-access", async (event, payload) => {
    const access = await accessForEvent(event);
    if (access.role !== "main_admin") {
      return { ok: false, message: "Only the Main Admin can change module access." };
    }
    const scope = payload?.scope === "department" ? "department" : "user";
    const scopeId = String(payload?.scopeId || "").trim();
    const moduleId = String(payload?.module || "").trim();
    const deny = payload?.deny === true;
    if (!MODULE_ACCESS_MODULES.some((m) => m.id === moduleId)) {
      return { ok: false, message: "Unknown module." };
    }
    if (!scopeId) return { ok: false, message: "Choose a user or department first." };
    const config = await getConfig();
    // Forced fresh load (1.0.5): saving from the 30s cache could erase
    // deny rules set on another computer.
    const rules = await loadModuleAccess(config, true);
    const key = scope === "department" ? departmentSlug(scopeId) : scopeId.toLowerCase();
    if (scope === "department" && !key) return { ok: false, message: "Choose a department first." };
    const store = scope === "department" ? rules.departmentDenies : rules.userDenies;
    const list = Array.isArray(store[key]) ? [...store[key]] : [];
    const already = list.includes(moduleId);
    if (deny && !already) list.push(moduleId);
    if (!deny && already) list.splice(list.indexOf(moduleId), 1);
    if (list.length) store[key] = list; else delete store[key];
    rules.updatedBy = access.username || "31001625";
    try {
      // An enable that empties a scope's list deliberately removes that
      // scope key — the guard must allow it (1.0.5).
      await saveModuleAccess(config, rules, { removedScopeKeys: list.length ? [] : [key] });
    } catch (error) {
      return { ok: false, message: error.message || String(error) };
    }
    const label = (MODULE_ACCESS_MODULES.find((m) => m.id === moduleId) || {}).label || moduleId;
    const targetLabel = scope === "department" ? `department ${scopeId}` : `user ${scopeId}`;
    await appendModuleAccessAudit(config, {
      at: new Date().toISOString(),
      by: access.username || "31001625",
      byName: access.fullName || "",
      scope, scopeId, module: moduleId, moduleLabel: label,
      action: deny ? "disabled" : "enabled",
      note: `${label} ${deny ? "disabled" : "enabled"} for ${targetLabel}.`,
    }).catch(() => {});
    return {
      ok: true,
      message: `${label} ${deny ? "disabled" : "enabled"} for ${targetLabel}.`,
      rules,
      effective: await effectiveModuleAccessForAccess(access),
      audit: await loadModuleAccessAudit(config),
    };
  });
  ipcMain.handle("erp:get-module-grants", async (event) => {
    const access = await accessForEvent(event);
    if (access.role !== "main_admin") {
      return { ok: false, message: "Only the Main Admin can manage restricted module access." };
    }
    const config = await getConfig();
    return {
      ok: true,
      modules: GRANT_MODULES,
      grants: await loadModuleGrants(config),
      audit: await loadModuleAccessAudit(config),
    };
  });
  ipcMain.handle("erp:set-module-grant", async (event, payload) => {
    const access = await accessForEvent(event);
    if (access.role !== "main_admin") {
      return { ok: false, message: "Only the Main Admin can manage restricted module access." };
    }
    const moduleId = String(payload?.module || "").trim();
    const employeeId = String(payload?.employeeId || "").trim().toLowerCase();
    const granted = payload?.granted === true;
    if (!GRANT_MODULE_IDS.has(moduleId)) {
      return { ok: false, message: "Unknown restricted module." };
    }
    if (!employeeId) return { ok: false, message: "Choose a user first." };
    const config = await getConfig();
    // Forced fresh load (1.0.5): saving from the 30s cache could erase
    // grants set on another computer.
    const store = await loadModuleGrants(config, true);
    const list = Array.isArray(store.grants[moduleId]) ? [...store.grants[moduleId]] : [];
    const already = list.includes(employeeId);
    if (granted && !already) list.push(employeeId);
    if (!granted && already) list.splice(list.indexOf(employeeId), 1);
    store.grants[moduleId] = list;
    store.updatedBy = access.username || "31001625";
    try {
      // A revoke deliberately removes this employee from the grant list —
      // the guard must allow it (1.0.5).
      await saveModuleGrants(config, store, { removedIds: (!granted && already) ? [employeeId] : [] });
    } catch (error) {
      return { ok: false, message: error.message || String(error) };
    }
    const label = (GRANT_MODULES.find((m) => m.id === moduleId) || {}).label || moduleId;
    await appendModuleAccessAudit(config, {
      at: new Date().toISOString(),
      by: access.username || "31001625",
      byName: access.fullName || "",
      scope: "user",
      scopeId: employeeId,
      module: moduleId,
      moduleLabel: label,
      action: granted ? "granted" : "revoked",
      note: `${label} ${granted ? "granted to" : "revoked from"} user ${employeeId}.`,
    }).catch(() => {});
    return {
      ok: true,
      message: `${label} ${granted ? "granted to" : "revoked from"} user ${employeeId}.`,
      grants: store,
      audit: await loadModuleAccessAudit(config),
    };
  });
  // Allow-based permissions (Batch D): Main Admin matrix for one
  // Square user, stored in LAN permissions.json. Salary is never a
  // permission; Dia/Fabric view Allow also syncs the legacy grant.
  ipcMain.handle("erp:get-permissions", async (event, payload) => {
    const access = await accessForEvent(event);
    if (access.role !== "main_admin") {
      return { ok: false, message: "Only the Main Admin can manage permissions." };
    }
    const employeeId = String(payload?.employeeId || "").trim().toLowerCase();
    if (!employeeId) return { ok: false, message: "Choose a user first." };
    const config = await getConfig();
    const registry = await loadAccessRegistry(config);
    const account = (registry.subAdmins || []).find((a) =>
      String(a.employeeId || a.windowsUsername || "").toLowerCase() === employeeId);
    if (!account) return { ok: false, message: "No account was found for this Employee ID." };
    const [rules, grants, store] = await Promise.all([
      loadModuleAccess(config), loadModuleGrants(config), loadPermissions(config, true),
    ]);
    const targetAccess = {
      role: account.role, employeeId,
      departments: account.department ? [account.department] : [],
    };
    const explicit = {};
    for (const mod of PERMISSION_MODULES) {
      explicit[mod.id] = Object.fromEntries(PERMISSION_ACTIONS.map((a) => [a, "inherit"]));
    }
    for (const row of store.users[employeeId] || []) explicit[row.module_id][row.action] = row.effect;
    return {
      ok: true, employeeId,
      modules: PERMISSION_MODULES, actions: PERMISSION_ACTIONS,
      explicit,
      effective: effectivePermissionsFor(targetAccess, rules, grants, store),
      note: "Fabric Material Code and Dia Wise Summary open only with an explicit per-user Allow. Salary is Main-Admin-only and is never a permission.",
    };
  });
  ipcMain.handle("erp:preview-permissions", async (event, payload) => {
    const access = await accessForEvent(event);
    if (access.role !== "main_admin") return { ok: false, message: "Only the Main Admin can manage permissions." };
    const employeeId = String(payload?.employeeId || "").trim().toLowerCase();
    if (!employeeId || MAIN_ADMIN_USERS.has(employeeId)) return { ok: false, message: "Choose a user first. The Main Admin always has full access." };
    const rows = [];
    for (const [moduleId, actions] of Object.entries(payload?.matrix || {})) {
      if (/salar|sellary/i.test(moduleId)) return { ok: false, message: "Salary is visible to the Main Admin only and can never be granted as a permission." };
      for (const [action, effect] of Object.entries(actions || {})) {
        if (effect === "allow" || effect === "deny") rows.push({ module_id: moduleId, action, effect });
      }
    }
    const cleanRows = userUpdate.normalizePermissionRows(rows);
    if (!cleanRows) return { ok: false, message: "Invalid permission rows." };
    const config = await getConfig();
    const registry = await loadAccessRegistry(config);
    const account = (registry.subAdmins || []).find((a) => String(a.employeeId || a.windowsUsername || "").toLowerCase() === employeeId);
    if (!account) return { ok: false, message: "No account was found for this Employee ID." };
    const [rules, grants, store] = await Promise.all([loadModuleAccess(config), loadModuleGrants(config), loadPermissions(config, true)]);
    const targetAccess = { role: account.role, employeeId, departments: account.department ? [account.department] : [] };
    const before = effectivePermissionsFor(targetAccess, rules, grants, store);
    const proposed = structuredClone(store);
    if (cleanRows.length) proposed.users[employeeId] = cleanRows; else delete proposed.users[employeeId];
    const after = effectivePermissionsFor(targetAccess, rules, grants, proposed);
    const gained = []; const lost = [];
    for (const mod of PERMISSION_MODULES) for (const action of PERMISSION_ACTIONS) {
      if (after[mod.id][action] && !before[mod.id][action]) gained.push({ moduleId: mod.id, moduleLabel: mod.label, action });
      if (!after[mod.id][action] && before[mod.id][action]) lost.push({ moduleId: mod.id, moduleLabel: mod.label, action });
    }
    return { ok: true, employeeId, effective: after, diff: { gained, lost } };
  });
  ipcMain.handle("erp:set-permissions", async (event, payload) => {
    const access = await accessForEvent(event);
    if (access.role !== "main_admin") {
      return { ok: false, message: "Only the Main Admin can manage permissions." };
    }
    const employeeId = String(payload?.employeeId || "").trim().toLowerCase();
    if (!employeeId || MAIN_ADMIN_USERS.has(employeeId)) {
      return { ok: false, message: "Choose a user first. The Main Admin always has full access." };
    }
    const matrix = payload?.matrix || {};
    const rows = [];
    for (const [moduleId, actions] of Object.entries(matrix)) {
      if (/salar|sellary/i.test(moduleId)) {
        return { ok: false, message: "Salary is visible to the Main Admin only and can never be granted as a permission." };
      }
      for (const [action, effect] of Object.entries(actions || {})) {
        if (effect === "allow" || effect === "deny") {
          rows.push({ module_id: moduleId, action, effect });
        }
      }
    }
    const cleanRows = userUpdate.normalizePermissionRows(rows);
    if (!cleanRows) return { ok: false, message: "Invalid permission rows." };
    const config = await getConfig();
    const store = await loadPermissions(config, true);
    const removedScopeKeys = store.users[employeeId] && !cleanRows.length
      ? ["user:" + employeeId] : [];
    if (cleanRows.length) store.users[employeeId] = cleanRows;
    else delete store.users[employeeId];
    store.updatedBy = access.username || "31001625";
    try {
      await savePermissions(config, store, { removedScopeKeys });
    } catch (error) {
      return { ok: false, message: error.message || String(error) };
    }
    // Sync legacy view deny/grant so older readers agree.
    const viewRows = cleanRows.filter((r) => r.action === "view");
    if (viewRows.length) {
      const rules = await loadModuleAccess(config, true);
      const grants = await loadModuleGrants(config, true);
      let rulesChanged = false; let grantsChanged = false;
      for (const r of viewRows) {
        if (GRANT_MODULE_IDS.has(r.module_id)) {
          const list = new Set(grants.grants[r.module_id] || []);
          if (r.effect === "allow" && !list.has(employeeId)) { list.add(employeeId); grantsChanged = true; }
          if (r.effect === "deny" && list.has(employeeId)) { list.delete(employeeId); grantsChanged = true; }
          grants.grants[r.module_id] = [...list];
        } else {
          const list = new Set(rules.userDenies[employeeId] || []);
          if (r.effect === "deny" && !list.has(r.module_id)) { list.add(r.module_id); rulesChanged = true; }
          if (r.effect === "allow" && list.has(r.module_id)) { list.delete(r.module_id); rulesChanged = true; }
          if (list.size) rules.userDenies[employeeId] = [...list];
          else delete rules.userDenies[employeeId];
        }
      }
      if (rulesChanged) await saveModuleAccess(config, rules, { removedScopeKeys: rules.userDenies[employeeId] ? [] : [employeeId] }).catch(() => {});
      if (grantsChanged) await saveModuleGrants(config, grants, { removedIds: [] }).catch(() => {});
    }
    await appendModuleAccessAudit(config, {
      at: new Date().toISOString(),
      by: access.username || "31001625", byName: access.fullName || "",
      scope: "user", scopeId: employeeId, module: "permissions",
      moduleLabel: "Permissions", action: "permissions-changed",
      note: `Permissions updated for user ${employeeId} (${cleanRows.length} explicit rules).`,
    }).catch(() => {});
    // Publish online too (website user must see the same Allow).
    // Needs the Main Admin online/master-sync token; without it the
    // LAN save still stands and the message says so honestly.
    let onlineNote = " Saved on the office network; website sync needs Settings → Online Master Sync Connect.";
    const token = masterSessionToken();
    if (token) {
      const online = await onlineApiPost(config, "/api/admin/permissions", { employeeId, matrix }, token, 15000).catch(() => null);
      onlineNote = online?.reachable && online.data?.ok
        ? " Saved on the office network and website."
        : ` Saved on the office network; website sync failed${online?.data?.message ? ": " + online.data.message : ""}.`;
    }
    return { ok: true, message: `Permissions saved for user ${employeeId}.${onlineNote}`, rows: cleanRows };
  });
  ipcMain.handle("erp:get-user-update-status", async () => userUpdateWatcherStatus());
  ipcMain.handle("erp:set-user-update-watcher", async (event, payload) => {
    const access = await accessForEvent(event);
    if (access.role !== "main_admin") return { ok: false, message: "Only the Main Admin can change the update file watcher." };
    const enabled = payload?.enabled !== false;
    await saveConfig({ userUpdateWatcherEnabled: enabled });
    userUpdateState.enabled = enabled;
    await startUserUpdateWatcher();
    return { ...(await userUpdateWatcherStatus()), message: enabled ? "Auto-apply signed user updates is ON." : "Auto-apply signed user updates is OFF." };
  });
  ipcMain.handle("erp:import-user-update-file", async (event) => {
    const access = await accessForEvent(event);
    if (access.role !== "main_admin") return { ok: false, message: "Only the Main Admin can import a user update file." };
    const picked = await dialog.showOpenDialog(mainWindow, {
      title: "Import signed update file",
      properties: ["openFile"],
      filters: [{ name: "ZBOM signed update", extensions: ["json"] }],
    });
    if (picked.canceled || !picked.filePaths.length) return { ok: false, canceled: true, message: "Import cancelled." };
    const buffer = await fsp.readFile(picked.filePaths[0]);
    return applySealedUpdateFile(buffer, "manual-import");
  });
  ipcMain.handle("erp:export-master-state", async (event, payload) => {
    const access = await accessForEvent(event);
    if (access.role !== "main_admin") return { ok: false, message: "Only the Main Admin can export office master data." };
    return exportMasterStateFile(access, String(payload?.master || ""));
  });
  ipcMain.handle("erp:export-user-state", async (event) => {
    const access = await accessForEvent(event);
    if (access.role !== "main_admin") return { ok: false, message: "Only the Main Admin can export the office user state." };
    return exportUserStateFile(access);
  });
  ipcMain.handle("erp:update", async (event, force) => {
    // Signed-in only (central gate); the returned snapshot is
    // sanitized for the caller (1.0.66 — was a full-snapshot gap).
    const result = await updateFromShare(Boolean(force));
    if (result && result.snapshot) {
      const access = await accessForEvent(event);
      const moduleAccess = await effectiveModuleAccessForAccess(access);
      result.snapshot = sanitizeSnapshotForAccess(result.snapshot, access, moduleAccess);
    }
    return result;
  });
  ipcMain.handle("erp:save-settings", async (event, settings) => {
    // Guests never reach here (central gate). The share path itself
    // is Main-Admin-only (1.0.66): a signed-in non-admin may save
    // their own preferences but cannot move the office data folder.
    const access = await accessForEvent(event);
    const next = { ...(settings || {}) };
    if (access.role !== "main_admin") { delete next.sharePath; delete next.sharePathCustom; }
    else if (typeof next.sharePath === "string" && next.sharePath.trim()) {
      next.sharePath = next.sharePath.trim().replace(/\\+$/, "");
      next.sharePathCustom = true;
    }
    const saved = await saveConfig(next);
    return publicConfigForAccess(saved, access);
  });
  // Test a LAN/file location before saving (Main Admin only, 1.0.104).
  // Checks reachability, ZBOM-Admin / ZBOM-Updates presence and write
  // access without changing anything.
  ipcMain.handle("erp:test-share-path", async (event, payload) => {
    const access = await accessForEvent(event);
    if (access.role !== "main_admin") return { ok: false, message: "Only the Main Admin can test the office network location." };
    const target = String(payload?.sharePath || "").trim().replace(/\\+$/, "");
    if (!target) return { ok: false, message: "Enter a location first." };
    const timed = (promise) => Promise.race([promise, new Promise((r) => setTimeout(() => r(null), 8000))]);
    const stat = await timed(fsp.stat(target).catch(() => null));
    if (!stat || !stat.isDirectory()) {
      return { ok: false, reachable: false, message: "Not reachable: this folder could not be opened from this computer. Check the location and network, then test again." };
    }
    const hasAdmin = Boolean(await timed(fsp.stat(path.join(target, "ZBOM-Admin")).catch(() => null)));
    const hasUpdates = Boolean(await timed(fsp.stat(path.join(target, "ZBOM-Updates")).catch(() => null)));
    let writable = false;
    try { await fsp.access(hasAdmin ? path.join(target, "ZBOM-Admin") : target, fs.constants.W_OK); writable = true; } catch { writable = false; }
    return {
      ok: true, reachable: true, hasAdmin, hasUpdates, writable,
      message: `Connected. ZBOM-Admin: ${hasAdmin ? "found" : "not found"} · ZBOM-Updates: ${hasUpdates ? "found" : "not found"} · Write access: ${writable ? "yes" : "no"}.`
        + (hasAdmin ? "" : " Copy ZBOM-Admin (and ZBOM-Updates) from the old location before saving, or accounts and masters will not be there."),
    };
  });
  ipcMain.handle("erp:choose-folder", async (event) => {
    const access = await accessForEvent(event);
    if (access.role !== "main_admin") return null;
    const result = await dialog.showOpenDialog(mainWindow, { properties: ["openDirectory"] });
    return result.canceled ? null : result.filePaths[0];
  });
  ipcMain.handle("erp:export", async (event, { rows, format, defaultName, tableType, diaTotals, knittingBalance }) => {
    const trialBlocked = trialGate();
    if (trialBlocked) return trialBlocked;
    const validityBlocked = await validityGate(event);
    if (validityBlocked) return validityBlocked;
    const access = await accessForEvent(event);
    if (!adminAuthorized(event, access)) {
      return { ok: false, message: "Create an account or sign in before downloading files." };
    }
    if (!hasPermission(access, "export")) {
      return { ok: false, message: "Export permission is required to save CSV/Excel files." };
    }
    // Restricted modules: no export without a grant, even when the rows
    // were supplied by the caller.
    if (GRANT_MODULE_IDS.has(tableType)) {
      const grantDenied = await moduleGrantDenied(event, tableType);
      if (grantDenied) return grantDenied;
    } else if (MODULE_ACCESS_MODULES.some((m) => m.id === tableType)) {
      const moduleDenied = await moduleAccessDenied(event, tableType, "download");
      if (moduleDenied) return moduleDenied;
    }
    if (tableType === "materials" && rows.length > 50000) {
      return {
        ok: false,
        limitExceeded: true,
        message: "Fabric Material Code exports are limited to 50,000 records at a time. Please make the search or filter more specific.",
      };
    }
    const extension = format === "csv" ? "csv" : "xlsx";
    const safeBaseName = String(defaultName || "Zbom-Download").replace(/[<>:"/\\|?*\x00-\x1f]/g, "-");
    const downloadsFolder = app.getPath("downloads");
    let counter = 0;
    let filePath;
    do {
      const candidateBase = path.join(downloadsFolder, `${safeBaseName}${counter || ""}`);
      filePath = `${candidateBase}.${extension}`;
      counter += 1;
    } while (fs.existsSync(filePath) || fs.existsSync(filePath.replace(/\.(xlsx|csv)$/i, ".xlsx")) || fs.existsSync(filePath.replace(/\.(xlsx|csv)$/i, ".csv")));
    let sheet;
    if (tableType === "diaWiseSummary") {
      const columns = rows.length ? Object.keys(rows[0]) : [];
      const totalLines = (Array.isArray(diaTotals) ? diaTotals : []).reduce((lines, item, index) => {
        if (index % 6 === 0) lines.push([]);
        lines[lines.length - 1].push(`${item.label}: ${Math.round((Number(item.value) || 0) / 1000)} Ton`);
        return lines;
      }, []);
      const report = [["DIA WISE SUMMARY"], [`Generated: ${new Date().toLocaleString("en-GB")}`], [`Knitting Balance Qty: ${Math.round((Number(knittingBalance) || 0) / 1000)} Ton`], [], ...totalLines, [], columns, ...rows.map((row) => columns.map((column) => row[column] ?? ""))];
      sheet = XLSX.utils.aoa_to_sheet(report);
      const detailHeaderRow = 5 + totalLines.length;
      const endColumn = Math.max(0, columns.length - 1);
      const endRow = Math.max(detailHeaderRow, report.length - 1);
      sheet["!merges"] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: Math.min(endColumn, 5) } }];
      sheet["!cols"] = columns.map((column) => ({ wch: Math.min(28, Math.max(11, String(column).length + 3)) }));
      sheet["!pageSetup"] = { orientation: "landscape", fitToWidth: 1, fitToHeight: 0, paperSize: 9 };
      sheet["!margins"] = { left: 0.25, right: 0.25, top: 0.5, bottom: 0.5, header: 0.2, footer: 0.2 };
      sheet["!printArea"] = `A1:${XLSX.utils.encode_col(endColumn)}${endRow + 1}`;
      sheet["!autofilter"] = { ref: `A${detailHeaderRow + 1}:${XLSX.utils.encode_col(endColumn)}${endRow + 1}` };
    } else {
      sheet = XLSX.utils.json_to_sheet(rows);
    }
    if (format === "csv") {
      await fsp.writeFile(filePath, `\ufeff${XLSX.utils.sheet_to_csv(sheet)}`, "utf8");
    } else {
      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook, sheet, tableType === "diaWiseSummary" ? "Dia Wise Summary" : "Search Results");
      XLSX.writeFile(workbook, filePath);
    }
    return { ok: true, path: filePath };
  });
  ipcMain.handle("erp:open-path", async (event, target) => {
    // Only ZBOM download / app-data locations may be opened (1.0.66 —
    // was an arbitrary-path open). A guest may open their own public
    // calculator download from the Downloads folder.
    const access = await accessForEvent(event);
    const resolved = path.resolve(String(target || ""));
    const roots = [app.getPath("downloads")];
    if (access.role !== "guest") roots.push(app.getPath("userData"));
    const allowed = roots.some((root) => {
      const rel = path.relative(path.resolve(root), resolved);
      return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
    });
    if (!allowed) return "This location cannot be opened from ZBOM.";
    return shell.openPath(resolved);
  });
  ipcMain.handle("erp:record-usage", async (event, payload) => {
    try {
      const access = await accessForEvent(event);
      const username = String(access.employeeId || access.username || "").trim().toLowerCase();
      if (!username) return { ok: true };
      const label = String(payload?.module || "").trim();
      const file = String(payload?.file || "").trim();
      const moduleId = String(payload?.moduleId || "").trim();
      const seconds = Math.max(0, Math.round(Number(payload?.seconds) || 0));
      const now = Date.now();
      const explicitAction = String(payload?.action || "").trim();
      if (explicitAction) {
        await logUserActivityByUser(username, access.fullName, {
          action: explicitAction, module: moduleId, moduleLabel: label, file,
          detail: String(payload?.detail || "").trim() || (file ? `${label} — ${file}.` : `${label}.`),
        });
      } else if (/download/i.test(label)) {
        await logUserActivityByUser(username, access.fullName, {
          action: "download", module: moduleId, moduleLabel: label, file,
          detail: file ? `Downloaded ${file}.` : "Downloaded a ready file.",
        });
      } else if (label) {
        // Module open: at most once a minute per user+module, so rapid
        // view switching does not flood the log.
        const key = `${username}|${moduleId || label}`;
        const lastAt = lastModuleOpenByUser.get(key) || 0;
        if (now - lastAt > 60000) {
          lastModuleOpenByUser.set(key, now);
          await logUserActivityByUser(username, access.fullName, {
            action: "module_open", module: moduleId, moduleLabel: label, file,
            detail: `Opened ${label}.`,
          });
        }
      }
      if (seconds > 0) {
        await recordAccountActivity(username, { seconds }).catch(() => {});
      }
    } catch {}
    return { ok: true };
  });
  ipcMain.handle("erp:get-characteristics-state", async (event) => {
    const moduleDenied = await moduleAccessDenied(event, "characteristicsUpload");
    if (moduleDenied) return moduleDenied;
    const access = await accessForEvent(event);
    const targetDir = userFile("characteristics");
    const sessionFile = path.join(targetDir, "session.json");
    const session = await readJson(sessionFile, {});
    const readyFileExists = session.readyFile ? fs.existsSync(path.join(targetDir, session.readyFile)) : false;
    const ready = Boolean(session.ready || readyFileExists);
    return {
      masterReady: true,
      canManageMaster: hasPermission(access, "system_control"),
      canImport: ["master_user", "admin", "main_admin"].includes(access.role),
      materialFile: session.materialFile || null,
      generatedAt: session.generatedAt || null,
      importedRows: session.importedRows || 0,
      matchedRows: session.matchedRows || session.importedRows || 0,
      unmatchedRows: 0,
      readyFile: session.readyFile || null,
      ready,
    };
  });
  ipcMain.handle("erp:upload-characteristics-master", async (event, payload) => {
    const trialBlocked = trialGate();
    if (trialBlocked) return trialBlocked;
    const validityBlocked = await validityGate(event);
    if (validityBlocked) return validityBlocked;
    const moduleDenied = await moduleAccessDenied(event, "characteristicsUpload", "upload", payload);
    if (moduleDenied) return moduleDenied;
    const access = await accessForEvent(event);
    if (!["master_user", "admin", "main_admin"].includes(access.role)
        && !(payload && payload.viaMasterFileUpload && await hasMasterFileUpload(event))) {
      return { ok: false, message: "Access Restricted. Please log in as Master User or Admin to access this module." };
    }
    const chosen = await chooseMasterUploadFile("characteristics", payload, {
      title: "Select Characteristics Master File",
      properties: ["openFile"],
      filters: [{ name: "Excel files", extensions: ["xlsx", "xls"] }],
    }, (src) => validateMasterWorkbook(src, "characteristics"))
    if (chosen.result) return chosen.result;
    const validMaster = validateMasterWorkbook(chosen.source, "characteristics");
    if (!validMaster.ok) return validMaster;
    const source = chosen.source;
    const targetDir = userFile("characteristics");
    await fsp.mkdir(targetDir, { recursive: true });
    await fsp.copyFile(source, path.join(targetDir, "Characteristics Master.xlsx"));
    const published = await publishSharedMasterFile("characteristicsUpload", path.join(targetDir, "Characteristics Master.xlsx"));
    const sessionFile = path.join(targetDir, "session.json");
    const previous = await readJson(sessionFile, {});
    const next = { ...previous, masterFile: path.basename(source), masterUpdatedAt: new Date().toISOString() };
    await writeJsonAtomic(sessionFile, next);
    return { ok: published.ok, message: published.ok ? `Characteristics Master updated: ${path.basename(source)}${onlinePublishNote(published)}` : published.message, state: { ...next, masterReady: true, canManageMaster: true, canImport: true, ready: Boolean(next.ready) } };
  });
  ipcMain.handle("erp:import-characteristics-material", async (event) => {
    const trialBlocked = trialGate();
    if (trialBlocked) return trialBlocked;
    const validityBlocked = await validityGate(event);
    if (validityBlocked) return validityBlocked;
    const moduleDenied = await moduleAccessDenied(event, "characteristicsUpload");
    if (moduleDenied) return moduleDenied;
    const authorization = await requireSecuredProcessor(event);
    if (!authorization.ok) return authorization;
    const access = authorization.access;
    const result = await dialog.showOpenDialog(mainWindow, {
      title: "Select Material Code File for Characteristics",
      properties: ["openFile"],
      filters: [{ name: "Excel/CSV files", extensions: ["xlsx", "xls", "csv"] }],
    });
    if (result.canceled || !result.filePaths.length) return { ok: false, canceled: true };
    const source = result.filePaths[0];
    const matRows = readWorkbook(source);
    if (!Array.isArray(matRows) || !matRows.length) {
      return { ok: false, message: "No valid rows were found in the selected Material Code file." };
    }

    const now = new Date();
    const day = String(now.getDate()).padStart(2, "0");
    const month = String(now.getMonth() + 1).padStart(2, "0");
    const year = now.getFullYear();
    const dateStr = `${day}.${month}.${year}`;

    const targetDir = userFile("characteristics");
    await fsp.mkdir(targetDir, { recursive: true });
    const readyFileName = `Characteristics Upload File - Ready-${dateStr}.xlsx`;
    const fullPath = path.join(targetDir, readyFileName);
    const charMasterPath = path.join(targetDir, "Characteristics Master.xlsx");
    const charConfig = fs.existsSync(charMasterPath)
      ? (() => { const g = workbookGrid(charMasterPath); return characteristicsConfigFromGrid(g.grid, g.sheetName); })()
      : characteristicsConfigFromGrid(null);
    const generated = await generateCharacteristicsReadyWorkbook(matRows, fullPath, charConfig);

    const sessionFile = path.join(targetDir, "session.json");
    const nextState = {
      masterReady: true,
      canManageMaster: hasPermission(access, "system_control"),
      canImport: true,
      materialFile: path.basename(source),
      generatedAt: new Date().toISOString(),
      importedRows: generated.rowCount,
      matchedRows: generated.rowCount,
      unmatchedRows: 0,
      readyFile: readyFileName,
      ready: true,
    };
    await writeJsonAtomic(sessionFile, nextState);
    return { ok: true, message: `Characteristics processing complete: ${generated.rowCount} SAP-ready rows generated.`, state: nextState };
  });
  ipcMain.handle("erp:download-characteristics-ready", async (event) => {
    const trialBlocked = trialGate();
    if (trialBlocked) return trialBlocked;
    const validityBlocked = await validityGate(event);
    if (validityBlocked) return validityBlocked;
    const moduleDenied = await moduleAccessDenied(event, "characteristicsUpload");
    if (moduleDenied) return moduleDenied;
    const authorization = await requireSecuredProcessor(event);
    if (!authorization.ok) return authorization;
    const targetDir = userFile("characteristics");
    const session = await readJson(path.join(targetDir, "session.json"), {});
    if (!session.ready || !session.readyFile) return { ok: false, message: "No ready Characteristics file is available." };
    const source = path.join(targetDir, session.readyFile);
    if (!fs.existsSync(source)) return { ok: false, message: "Characteristics Ready file not found." };
    const downloadsFolder = app.getPath("downloads");
    const parsed = path.parse(session.readyFile);
    let destination = path.join(downloadsFolder, session.readyFile);
    let copyNumber = 1;
    while (fs.existsSync(destination)) {
      destination = path.join(downloadsFolder, `${parsed.name}-${copyNumber}${parsed.ext}`);
      copyNumber += 1;
    }
    await fsp.copyFile(source, destination);
    return { ok: true, path: destination, message: `Characteristics Upload File downloaded: ${path.basename(destination)}` };
  });
  ipcMain.handle("erp:clear-characteristics-session", async (event) => {
    const moduleDenied = await moduleAccessDenied(event, "characteristicsUpload");
    if (moduleDenied) return moduleDenied;
    const authorization = await requireSecuredProcessor(event);
    if (!authorization.ok) return authorization;
    const targetDir = userFile("characteristics");
    const sessionFile = path.join(targetDir, "session.json");
    const previous = await readJson(sessionFile, {});
    if (previous.readyFile) {
      try { await fsp.unlink(path.join(targetDir, path.basename(previous.readyFile))); } catch {}
    }
    const nextState = {
      masterReady: true,
      canManageMaster: false,
      canImport: true,
      materialFile: null,
      generatedAt: null,
      importedRows: 0,
      matchedRows: 0,
      unmatchedRows: 0,
      readyFile: null,
      ready: false,
    };
    await writeJsonAtomic(sessionFile, nextState);
    return { ok: true, message: "Previous Material Code input and Characteristics Ready file were removed.", state: nextState };
  });
  // SAP Assistant (1.0.26): searchable SAP reference tables + guides.
  // VIEW is open to every role (a daily lookup for the whole team); only
  // the Module Access deny rules can hide it. UPLOAD merges into the
  // shared master and DOWNLOAD exports the master file — both are
  // Master User / Admin only.
  ipcMain.handle("erp:get-sap-assistant-state", async (event) => {
    const moduleDenied = await moduleAccessDenied(event, "sapAssistant");
    if (moduleDenied) return moduleDenied;
    const access = await accessForEvent(event);
    const targetDir = userFile(SAP_ASSISTANT_DIR);
    const session = await readJson(path.join(targetDir, "session.json"), {});
    const data = await loadSapAssistantData();
    const sheets = [];
    for (const id of data.sheetOrder || []) {
      const table = data.tables[id];
      const guide = data.guides[id];
      if (table) sheets.push({ id, name: table.name, kind: "data", rows: table.rows.length });
      else if (guide) sheets.push({ id, name: guide.name, kind: "guide", rows: guide.grid.filter((r) => r.some((v) => String(v ?? "").trim() !== "")).length });
    }
    return {
      ok: true,
      masterReady: fs.existsSync(path.join(targetDir, SAP_ASSISTANT_MASTER_FILE)),
      canUpload: ["master_user", "admin", "main_admin"].includes(access.role),
      canDownload: ["master_user", "admin", "main_admin"].includes(access.role),
      masterFile: session.masterFile || null,
      masterUpdatedAt: session.masterUpdatedAt || null,
      sourceFile: session.sourceFile || null,
      lastUpload: session.lastUpload || null,
      sheets,
    };
  });
  ipcMain.handle("erp:get-sap-assistant-sheet", async (event, payload) => {
    const moduleDenied = await moduleAccessDenied(event, "sapAssistant");
    if (moduleDenied) return moduleDenied;
    const data = await loadSapAssistantData();
    const page = sapAssistantSheetPage(data, payload?.id, payload?.query, payload?.page, payload?.pageSize);
    if (!page) return { ok: false, message: "Sheet not found." };
    return { ok: true, ...page };
  });
  ipcMain.handle("erp:upload-sap-assistant-file", async (event, payload) => {
    const trialBlocked = trialGate();
    if (trialBlocked) return trialBlocked;
    const validityBlocked = await validityGate(event);
    if (validityBlocked) return validityBlocked;
    const moduleDenied = await moduleAccessDenied(event, "sapAssistant", "upload", payload);
    if (moduleDenied) return moduleDenied;
    const authorization = await requireSecuredProcessor(event, payload);
    if (!authorization.ok) return authorization;
    const chosen = await chooseMasterUploadFile("sapAssistant", payload, {
      title: "Select SAP Assistant File (merge — existing data is kept)",
      properties: ["openFile"],
      filters: [{ name: "Excel files", extensions: ["xlsx", "xls"] }],
    }, parsedRowsPreview(readSapAssistantWorkbook, "SAP Assistant"));
    if (chosen.result) return chosen.result;
    const source = chosen.source;
    let parsed;
    try {
      const workbook = XLSX.readFile(source, { cellDates: true, dense: true });
      parsed = readSapAssistantWorkbook(workbook);
    } catch (error) {
      return { ok: false, message: `Could not read the file: ${error.message}` };
    }
    if (!parsed.ok) return { ok: false, message: parsed.message };
    const existing = await loadSapAssistantData();
    const { data, result: mergeResult } = mergeSapAssistantData(existing, parsed);
    const saved = await saveSapAssistantData(data, path.basename(source));
    const sessionFile = path.join(userFile(SAP_ASSISTANT_DIR), "session.json");
    const session = await readJson(sessionFile, {});
    session.lastUpload = {
      filename: path.basename(source),
      at: new Date().toISOString(),
      added: mergeResult.totals.added,
      updated: mergeResult.totals.updated,
      unchanged: mergeResult.totals.unchanged,
      skipped: mergeResult.totals.skipped,
    };
    await writeJsonAtomic(sessionFile, session);
    const t = mergeResult.totals;
    return {
      ok: true,
      message: saved.published.ok
        ? `SAP Assistant merged: ${t.added} new, ${t.updated} updated, ${t.unchanged} unchanged, ${t.skipped} skipped.${onlinePublishNote(saved.published)}`
        : `SAP Assistant merged locally (${t.added} new, ${t.updated} updated), but could not be published to users: ${saved.published.message || "share unavailable"}`,
      result: mergeResult,
      state: { ...session, masterReady: true, canUpload: true, canDownload: true },
    };
  });
  ipcMain.handle("erp:download-sap-assistant-master", async (event) => {
    const trialBlocked = trialGate();
    if (trialBlocked) return trialBlocked;
    const validityBlocked = await validityGate(event);
    if (validityBlocked) return validityBlocked;
    const moduleDenied = await moduleAccessDenied(event, "sapAssistant", "download");
    if (moduleDenied) return moduleDenied;
    const authorization = await requireSecuredProcessor(event);
    if (!authorization.ok) return authorization;
    const data = await loadSapAssistantData();
    const sheets = buildSapAssistantSheets(data);
    if (!sheets.length) return { ok: false, message: "No SAP Assistant master file is available yet. Upload a file first." };
    const downloadsFolder = app.getPath("downloads");
    const parsedName = path.parse(SAP_ASSISTANT_MASTER_FILE);
    let destination = path.join(downloadsFolder, SAP_ASSISTANT_MASTER_FILE);
    let copyNumber = 1;
    while (fs.existsSync(destination)) {
      destination = path.join(downloadsFolder, `${parsedName.name}-${copyNumber}${parsedName.ext}`);
      copyNumber += 1;
    }
    // Rebuild from the normalized dataset (exactly the 7 current tables,
    // 1.0.76) — never copy a possibly-old master file with removed tables.
    const workbook = XLSX.utils.book_new();
    for (const sheet of sheets) {
      XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(sheet.aoa), sheet.name);
    }
    XLSX.writeFile(workbook, destination);
    return { ok: true, path: destination, message: `SAP Assistant master downloaded: ${path.basename(destination)}` };
  });

  // Knitting Team (1.0.29): searchable people for signed-in users (guests
  // get only the public calculators since 1.0.66); Module Access deny
  // rules can still hide it. UPLOAD merges into the shared master and
  // is Master User / Admin only. SALARY is Main-Admin-only (1.0.66):
  // stripped from EVERY response for everyone else, downloads too.
  ipcMain.handle("erp:get-manpower-state", async (event, payload) => {
    const moduleDenied = await moduleAccessDenied(event, "manpower");
    if (moduleDenied) return moduleDenied;
    const access = await accessForEvent(event);
    const targetDir = userFile(MANPOWER_DIR);
    const session = await readJson(path.join(targetDir, "session.json"), {});
    const data = await loadManpowerData();
    const scope = await manpowerSalaryScope(event);
    const salaryAllowed = scope.level !== "none";
    const rows = stripManpowerSalaryScoped(data.rows, scope);
    // 1.0.44: supervisors come ONLY from column J (exact match) — no
    // hierarchy inference. The tree is gone; unresolved J names are
    // listed for diagnostics.
    const resolved = resolveManpowerSupervisors(data.rows);
    return {
      ok: true,
      masterReady: fs.existsSync(path.join(targetDir, MANPOWER_MASTER_FILE)) || fs.existsSync(path.join(__dirname, "seed-data", MANPOWER_MASTER_FILE)),
      canUpload: ["admin", "main_admin"].includes(access.role),
      canEditSop: ["admin", "main_admin"].includes(access.role),
      canEditPhoto: ["admin", "main_admin"].includes(access.role),
      canDownload: ["admin", "main_admin"].includes(access.role),
      salaryAllowed,
      // Salary years present in the data (["2026"], later ["2026","2027"]).
      // Year labels only — no values; the renderer uses the latest year
      // for the Salary column header.
      salaryYears: salaryAllowed ? manpowerSalaryYears(data.rows) : [],
      masterFile: session.masterFile || (rows.length ? MANPOWER_MASTER_FILE : null),
      masterUpdatedAt: session.masterUpdatedAt || null,
      sourceFile: session.sourceFile || null,
      lastUpload: session.lastUpload || null,
      total: rows.length,
      agg: aggregateManpower(rows, payload?.scope),
      unresolvedSupervisors: unresolvedManpowerSupervisors(data.rows, resolved),
      // Supervisor name -> employee ID for the Supervisor-wise box:
      // a row's name links to the supervisor's detail when the J value
      // resolves (exact match); unresolvable names are absent.
      supervisorIds: manpowerSupervisorIds(data.rows, resolved),
    };
  });
  ipcMain.handle("erp:get-manpower-people", async (event, payload) => {
    const moduleDenied = await moduleAccessDenied(event, "manpower");
    if (moduleDenied) return moduleDenied;
    const scope = await manpowerSalaryScope(event);
    const salaryAllowed = scope.level !== "none";
    const data = await loadManpowerData();
    // Search-first (1.0.30) + dashboard scope (1.0.47): ID/name
    // search AND optional department / floor / designation / supervisor
    // / shift filters — all must match. A scope with no text lists
    // that group's people.
    const rows = filterManpowerPeople(data.rows, payload);
    const total = rows.length;
    const pageSize = Math.min(200, Math.max(1, Number(payload?.pageSize) || 100));
    const pages = Math.max(1, Math.ceil(total / pageSize));
    const page = Math.min(pages, Math.max(1, Number(payload?.page) || 1));
    const pageRows = rows.slice((page - 1) * pageSize, page * pageSize);
    return {
      ok: true,
      total,
      page,
      pageSize,
      pages,
      salaryAllowed,
      salaryYears: salaryAllowed ? manpowerSalaryYears(data.rows) : [],
      rows: stripManpowerSalaryScoped(pageRows, scope).map((r) => mpWithCurrentShift(r)),
    };
  });
  ipcMain.handle("erp:get-manpower-person", async (event, payload) => {
    const moduleDenied = await moduleAccessDenied(event, "manpower");
    if (moduleDenied) return moduleDenied;
    const scope = await manpowerSalaryScope(event);
    const salaryAllowed = scope.level !== "none";
    const data = await loadManpowerData();
    const person = data.rows.find((r) => String(r.id) === String(payload?.id) || mpPersonKey(r) === String(payload?.id));
    if (!person) return { ok: false, message: "Person not found." };
    // 1.0.44: supervisor + team below come ONLY from exact J links.
    // Blank or unresolvable J => supervisor null (the renderer shows
    // "—" for blank, or the J value as plain text when unresolvable).
    const resolved = resolveManpowerSupervisors(data.rows);
    const teamIds = manpowerTeamBelow(data.rows, resolved)[String(person.id)] || [];
    const byId = new Map(data.rows.map((r) => [String(r.id), r]));
    const team = teamIds.map((id) => byId.get(id)).filter(Boolean);
    const supervisorId = resolved[person.id] || null;
    const supervisor = supervisorId ? byId.get(supervisorId) : null;
    // Per-row strip: the person's own salary shows only if the caller
    // may see THIS person (own / their floor / their department / all);
    // the same rule applies to each team member and the supervisor.
    const strip = (row) => stripManpowerSalaryScoped([row], scope)[0];
    return {
      ok: true,
      salaryAllowed,
      salaryYears: salaryAllowed ? manpowerSalaryYears(data.rows) : [],
      person: mpWithCurrentShift(strip(person)),
      team: team.map((r) => mpWithCurrentShift(strip(r))),
      supervisor: supervisor ? mpWithCurrentShift(strip(supervisor)) : null,
      teamCount: team.length,
    };
  });
  ipcMain.handle("erp:upload-manpower-file", async (event, payload) => {
    const trialBlocked = trialGate();
    if (trialBlocked) return trialBlocked;
    const validityBlocked = await validityGate(event);
    if (validityBlocked) return validityBlocked;
    const moduleDenied = await moduleAccessDenied(event, "manpower", "upload", payload);
    if (moduleDenied) return moduleDenied;
    const authorization = await requireTeamAdmin(event, payload);
    if (!authorization.ok) return authorization;
    const chosen = await chooseMasterUploadFile("manpower", payload, {
      title: "Select Knitting Team File (replace — Excel is the master)",
      properties: ["openFile"],
      filters: [{ name: "Excel files", extensions: ["xlsx", "xls"] }],
    }, async (source) => {
      const parsedPreview = readManpowerWorkbook(XLSX.readFile(source, { cellDates: true, dense: true }));
      if (!parsedPreview.ok) return parsedPreview;
      const current = await loadManpowerData();
      const pv = manpowerReplacePreview(current, parsedPreview);
      const t = pv.totals;
      return `${pv.total.toLocaleString()} people — Save REPLACES the directory: ${t.added} new, ${t.updated} updated, ${t.unchanged} unchanged, ${t.removed} removed${pv.removedNames.length ? ` (${pv.removedNames.join(", ")}${t.removed > pv.removedNames.length ? ", …" : ""})` : ""}${t.duplicates ? `, ${t.duplicates} duplicate IDs ignored` : ""}${t.skipped ? `, ${t.skipped} skipped` : ""}. Photos and written SOPs are kept; previous master is backed up.`;
    });
    if (chosen.result) return chosen.result;
    const source = chosen.source;
    let parsed;
    try {
      const workbook = XLSX.readFile(source, { cellDates: true, dense: true });
      parsed = readManpowerWorkbook(workbook);
    } catch (error) {
      return { ok: false, message: `Could not read the file: ${error.message}` };
    }
    if (!parsed.ok) return { ok: false, message: parsed.message };
    const existing = await loadManpowerData();
    const { data, result: mergeResult } = replaceManpowerData(existing, parsed);
    const saved = await saveManpowerData(data, path.basename(source)); // backs up previous master first
    const sessionFile = path.join(userFile(MANPOWER_DIR), "session.json");
    const session = await readJson(sessionFile, {});
    const t = mergeResult.totals;
    session.lastUpload = {
      filename: path.basename(source), at: new Date().toISOString(),
      added: t.added, updated: t.updated, unchanged: t.unchanged,
      removed: t.removed, skipped: t.skipped, total: data.rows.length,
    };
    session.uploadHistory = [...(Array.isArray(session.uploadHistory) ? session.uploadHistory : []), session.lastUpload].slice(-20);
    await writeJsonAtomic(sessionFile, session);
    return {
      ok: true,
      message: saved.published.ok
        ? `Knitting Team replaced from Excel: ${data.rows.length} people (${t.added} new, ${t.updated} updated, ${t.unchanged} unchanged, ${t.removed} removed, ${t.skipped} skipped).${onlinePublishNote(saved.published)}`
        : `Knitting Team replaced locally (${data.rows.length} people, ${t.removed} removed), but could not be published to users: ${saved.published.message || "share unavailable"}`,
      result: mergeResult,
      state: { ...session, masterReady: true, canUpload: true },
    };
  });
  ipcMain.handle("erp:download-manpower-master", async (event) => {
    const trialBlocked = trialGate();
    if (trialBlocked) return trialBlocked;
    const validityBlocked = await validityGate(event);
    if (validityBlocked) return validityBlocked;
    const moduleDenied = await moduleAccessDenied(event, "manpower", "download");
    if (moduleDenied) return moduleDenied;
    const authorization = await requireTeamAdmin(event);
    if (!authorization.ok) return authorization;
    const targetDir = userFile(MANPOWER_DIR);
    const source = path.join(targetDir, MANPOWER_MASTER_FILE);
    const seedPath = path.join(__dirname, "seed-data", MANPOWER_MASTER_FILE);
    if (!fs.existsSync(source) && !fs.existsSync(seedPath)) return { ok: false, message: "No Knitting Team master file is available yet. Upload a file first." };
    // The export is GENERATED from the loaded data, never a copy of the
    // stored master: salary is Main-Admin-only (1.0.66), so an Admin /
    // Master download contains no salary column at all.
    const scope = await manpowerSalaryScope(event);
    const data = await loadManpowerData();
    if (!data.rows.length) return { ok: false, message: "No Knitting Team data is available yet." };
    const rows = stripManpowerSalaryScoped(data.rows, scope);
    const downloadsFolder = app.getPath("downloads");
    const parsedName = path.parse(MANPOWER_MASTER_FILE);
    let destination = path.join(downloadsFolder, MANPOWER_MASTER_FILE);
    let copyNumber = 1;
    while (fs.existsSync(destination)) {
      destination = path.join(downloadsFolder, `${parsedName.name}-${copyNumber}${parsedName.ext}`);
      copyNumber += 1;
    }
    try {
      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(manpowerToAoA(rows)), "2027");
      XLSX.writeFile(workbook, destination);
    } catch (error) {
      return { ok: false, message: `Could not write the download: ${error.message}` };
    }
    return { ok: true, path: destination, message: `Knitting Team master downloaded: ${path.basename(destination)}` };
  });
  ipcMain.handle("erp:download-manpower-team", async (event) => {
    const trialBlocked = trialGate();
    if (trialBlocked) return trialBlocked;
    const validityBlocked = await validityGate(event);
    if (validityBlocked) return validityBlocked;
    const moduleDenied = await moduleAccessDenied(event, "manpower", "download");
    if (moduleDenied) return moduleDenied;
    const authorization = await requireTeamAdmin(event);
    if (!authorization.ok) return authorization;
    const data = await loadManpowerData();
    if (!data.rows.length) return { ok: false, message: "No Knitting Team data is available yet." };
    const sheet = mpTeamSheetData(data.rows);
    const downloadsFolder = app.getPath("downloads");
    let destination = path.join(downloadsFolder, "Knitting Team.xlsx");
    let copyNumber = 1;
    while (fs.existsSync(destination)) {
      destination = path.join(downloadsFolder, `Knitting Team-${copyNumber}.xlsx`);
      copyNumber += 1;
    }
    try {
      const workbook = XLSX.utils.book_new();
      const ws = XLSX.utils.aoa_to_sheet(sheet.aoa);
      ws["!cols"] = MP_TEAM_SHEET_WIDTHS.map((w) => ({ wch: Math.max(1, w - 0.83203125) }));
      XLSX.utils.book_append_sheet(workbook, ws, "Team");
      const buffer = XLSX.write(workbook, { bookType: "xlsx", type: "buffer" });
      const zip = await JSZip.loadAsync(buffer);
      zip.file("xl/styles.xml", MP_TEAM_SHEET_STYLES_XML);
      const xml = await zip.file("xl/worksheets/sheet1.xml").async("string");
      zip.file("xl/worksheets/sheet1.xml", mpTeamSheetStyleXml(xml, sheet.styles));
      await fsp.writeFile(destination, await zip.generateAsync({ type: "nodebuffer" }));
    } catch (error) {
      return { ok: false, message: `Could not write the download: ${error.message}` };
    }
    return { ok: true, path: destination, message: `Team Excel downloaded: ${path.basename(destination)}` };
  });
  ipcMain.handle("erp:save-manpower-sop", async (event, payload) => {
    const trialBlocked = trialGate();
    if (trialBlocked) return trialBlocked;
    const validityBlocked = await validityGate(event);
    if (validityBlocked) return validityBlocked;
    const moduleDenied = await moduleAccessDenied(event, "manpower", "edit");
    if (moduleDenied) return moduleDenied;
    const authorization = await requireTeamAdmin(event);
    if (!authorization.ok) return authorization;
    const data = await loadManpowerData();
    const person = data.rows.find((r) => String(r.id) === String(payload?.id));
    if (!person) return { ok: false, message: "Person not found." };
    person.sop = String(payload?.sop || "").trim();
    const saved = await saveManpowerData(data, null);
    return {
      ok: true,
      message: saved.published.ok ? `SOP saved.${onlinePublishNote(saved.published)}` : `SOP saved locally, but could not be published to users: ${saved.published.message || "share unavailable"}`,
      publishedOk: saved.published.ok,
    };
  });
  // Person photo (1.0.102): Master User / Admin / Main Admin change or
  // remove a person's photo. Stored in the master (Photo column) and
  // published LAN + online by saveManpowerData, so every user sees it.
  // Empty photo = remove (initials avatar returns everywhere).
  ipcMain.handle("erp:save-manpower-photo", async (event, payload) => {
    const trialBlocked = trialGate();
    if (trialBlocked) return trialBlocked;
    const validityBlocked = await validityGate(event);
    if (validityBlocked) return validityBlocked;
    // 1.0.107: a user may change their OWN photo (profile photo sync);
    // anyone else's photo still needs Admin/Sub Admin.
    const accessSelf = await accessForEvent(event);
    const isSelfPhoto = String(payload?.id || "").trim().toLowerCase()
      === String(accessSelf.employeeId || accessSelf.username || "").trim().toLowerCase()
      && Boolean(payload?.id);
    if (!isSelfPhoto) {
      const moduleDenied = await moduleAccessDenied(event, "manpower", "edit");
      if (moduleDenied) return moduleDenied;
      const authorization = await requireTeamAdmin(event);
      if (!authorization.ok) return authorization;
    }
    const photo = validMpPhoto(payload?.photo);
    if (payload?.photo && !photo) {
      return { ok: false, message: "That photo could not be used. Please choose a PNG, JPG or WebP image." };
    }
    const data = await loadManpowerData();
    const person = data.rows.find((r) => String(r.id) === String(payload?.id));
    if (!person) return { ok: false, message: "Person not found." };
    person.photo = photo;
    person.photoUpdatedAt = new Date().toISOString();
    const saved = await saveManpowerData(data, null);
    return {
      ok: true,
      photo,
      message: saved.published.ok
        ? `${photo ? "Photo saved." : "Photo removed."}${onlinePublishNote(saved.published)}`
        : `${photo ? "Photo saved" : "Photo removed"} locally, but could not be published to users: ${saved.published.message || "share unavailable"}`,
      publishedOk: saved.published.ok,
    };
  });
  // Bulk person photos (1.0.102): many images at once, matched by
  // Employee ID (renderer takes the ID from the file name, e.g.
  // 31001625.jpg). dryRun = preview only (matched/unmatched, nothing
  // saved); Save applies all in ONE master save + publish. Re-uploading
  // the same ID replaces that person's photo.
  // Profile photos by Employee ID (1.0.107): Knitting Team master photo is
  // the shared photo everywhere (header, Messages, Knitting Team).
  ipcMain.handle("erp:get-profile-photos", async (event, payload) => {
    const wanted = new Set((Array.isArray(payload?.ids) ? payload.ids : [])
      .map((id) => String(id || "").trim().toLowerCase()).filter(Boolean));
    const data = await loadManpowerData();
    const photos = {};
    for (const r of data.rows || []) {
      const key = String(r.id || "").trim().toLowerCase();
      if (wanted.has(key)) photos[key] = { photo: validMpPhoto(r.photo), photoUpdatedAt: r.photoUpdatedAt || "" };
    }
    return { ok: true, photos };
  });
  ipcMain.handle("erp:save-manpower-photos", async (event, payload) => {
    const trialBlocked = trialGate();
    if (trialBlocked) return trialBlocked;
    const validityBlocked = await validityGate(event);
    if (validityBlocked) return validityBlocked;
    const moduleDenied = await moduleAccessDenied(event, "manpower", "edit");
    if (moduleDenied) return moduleDenied;
    const authorization = await requireTeamAdmin(event);
    if (!authorization.ok) return authorization;
    const items = Array.isArray(payload?.items) ? payload.items.slice(0, 2000) : [];
    if (!items.length) return { ok: false, message: "No photos were selected." };
    const data = await loadManpowerData();
    const byId = new Map(data.rows.map((r) => [String(r.id).trim().toLowerCase(), r]));
    const matched = [];
    const unmatched = [];
    const seen = new Set();
    let duplicates = 0;
    for (const item of items) {
      const person = byId.get(String(item?.id || "").trim().toLowerCase());
      const photo = validMpPhoto(item?.photo);
      if (!person || !photo) { unmatched.push(String(item?.filename || item?.id || "")); continue; }
      if (seen.has(String(person.id))) duplicates += 1;
      seen.add(String(person.id));
      matched.push({ person, photo, filename: String(item?.filename || "") });
    }
    const preview = {
      ok: true,
      matchedCount: seen.size,
      unmatchedCount: unmatched.length,
      unmatched: unmatched.slice(0, 50),
      duplicates,
      matched: [...seen].slice(0, 50),
    };
    if (payload?.dryRun) return { ...preview, message: `${seen.size} photo(s) matched, ${unmatched.length} unmatched.` };
    if (!matched.length) return { ok: false, ...preview, message: "No photo matched an Employee ID. File name must start with the Employee ID, e.g. 31001625.jpg." };
    for (const entry of matched) { entry.person.photo = entry.photo; entry.person.photoUpdatedAt = new Date().toISOString(); }
    const saved = await saveManpowerData(data, null);
    return {
      ...preview,
      message: saved.published.ok
        ? `${seen.size} photo(s) saved${unmatched.length ? `, ${unmatched.length} unmatched skipped` : ""}.${onlinePublishNote(saved.published)}`
        : `${seen.size} photo(s) saved locally, but could not be published to users: ${saved.published.message || "share unavailable"}`,
      publishedOk: saved.published.ok,
    };
  });
  // Machine Profile (1.0.45). VIEW is open to all (only the Module Access
  // deny rules can hide it). Add/Edit/Delete/Import are Master User /
  // Admin only. Work Center is the unique Machine ID; a duplicate is
  // rejected. Status comes from the source file (column V, "M/C Status").
  ipcMain.handle("erp:get-knitting-sop-state", async (event) => {
    const moduleDenied = await moduleAccessDenied(event, "knittingSop");
    if (moduleDenied) return moduleDenied;
    const access = await accessForEvent(event);
    if (!access || access.role === "guest" || access.role === "free_user") return { ok: false, message: "Sign in to access Knitting SOP." };
    const data = await readJson(userFile(path.join("knitting-sop", "Knitting SOP.json")), { rows: [] });
    return { ok: true, payload: data };
  });
  ipcMain.handle("erp:save-knitting-sop-state", async (event, payload) => {
    const moduleDenied = await moduleAccessDenied(event, "knittingSop", "upload", payload);
    if (moduleDenied) return moduleDenied;
    const access = await accessForEvent(event);
    const canSave = ["power_user","master_user","department_head","admin","main_admin"].includes(access.role)
      || (access.permissions || []).includes("upload") || (access.permissions || []).includes("edit")
      || (payload && payload.viaMasterFileUpload && await hasMasterFileUpload(event));
    if (!canSave) return { ok: false, message: "Access Restricted. Authorized users only can save Knitting SOP records; master upload is Admin only." };
    const data = payload?.payload || payload;
    if (!data || !Array.isArray(data.rows) || data.rows.some((r) => !r || typeof r !== "object" || !r.fields)) {
      return { ok: false, message: "Knitting SOP data shape is invalid. Nothing was saved." };
    }
    const localJson = userFile(path.join("knitting-sop", "Knitting SOP.json"));
    // Backup before every save (last 5, local).
    const prev = await readJson(localJson, null);
    if (prev) {
      const bdir = userFile(path.join("knitting-sop", "backups"));
      await fsp.mkdir(bdir, { recursive: true }).catch(() => {});
      await writeJsonAtomic(path.join(bdir, "sop-" + Date.now() + ".json"), prev).catch(() => {});
      const files = (await fsp.readdir(bdir).catch(() => [])).sort();
      for (const old of files.slice(0, Math.max(0, files.length - 5))) await fsp.unlink(path.join(bdir, old)).catch(() => {});
    }
    await writeJsonAtomic(localJson, data);
    const published = await publishSharedMasterFile("knittingSop", localJson, { sourceFilename: "Knitting SOP.json" });
    return { ok: true, message: published?.message || "Saved — office users receive it via the shared folder, website users online." };
  });
  ipcMain.handle("erp:get-subcontract-status-state", async (event) => {
    const moduleDenied = await moduleAccessDenied(event, "subcontractStatus");
    if (moduleDenied) return moduleDenied;
    const access = await accessForEvent(event);
    if (!access || access.role === "guest" || access.role === "free_user") return { ok: false, message: "Sign in to access Subcontract Status." };
    const data = await readJson(userFile(path.join("subcontract-status", "Subcontract Status.json")), { rows: [] });
    return { ok: true, payload: data };
  });
  ipcMain.handle("erp:save-subcontract-status-state", async (event, payload) => {
    const moduleDenied = await moduleAccessDenied(event, "subcontractStatus", "upload", payload);
    if (moduleDenied) return moduleDenied;
    const access = await accessForEvent(event);
    if (!["admin", "main_admin"].includes(access.role)
        && !(payload && payload.viaMasterFileUpload && await hasMasterFileUpload(event))) {
      return { ok: false, message: "Access Restricted. Admin only can upload Subcontract Status master. Nothing was saved." };
    }
    const data = payload?.payload || payload;
    if (!data || !Array.isArray(data.rows) || !data.rows.length) {
      return { ok: false, message: "Subcontract Status data shape is invalid. Nothing was saved." };
    }
    const localJson = userFile(path.join("subcontract-status", "Subcontract Status.json"));
    const prev = await readJson(localJson, null);
    if (prev) {
      const bdir = userFile(path.join("subcontract-status", "backups"));
      await fsp.mkdir(bdir, { recursive: true }).catch(() => {});
      await writeJsonAtomic(path.join(bdir, "subcontract-" + Date.now() + ".json"), prev).catch(() => {});
      const files = (await fsp.readdir(bdir).catch(() => [])).sort();
      for (const old of files.slice(0, Math.max(0, files.length - 5))) await fsp.unlink(path.join(bdir, old)).catch(() => {});
    }
    await writeJsonAtomic(localJson, data);
    const published = await publishSharedMasterFile("subcontractStatus", localJson, { sourceFilename: payload?.sourceFilename || "Subcontract Status.json" });
    return { ok: true, message: published?.message || "Saved — office users receive it via the shared folder, website users online." };
  });
  // AE/AF/AG lookup from the Fabric Material Code master by Fabric Code.
  ipcMain.handle("erp:lookup-subcontract-fabric-codes", async (event, codes) => {
    const access = await accessForEvent(event);
    if (!access || access.role === "guest" || access.role === "free_user") return { ok: false, message: "Sign in first." };
    const wanted = new Set((Array.isArray(codes) ? codes : []).map((c) => String(c).trim()).filter(Boolean).slice(0, 1000));
    const snapshot = await loadCache();
    const map = {};
    for (const row of snapshot.materials || []) {
      const code = String(sourceMaterialValue(row, ["MATERIAL NUMBER", "Material Number", "GREY MATERIAL", "Grey Material"])).trim();
      if (wanted.has(code) && !map[code]) {
        map[code] = {
          ae: String(sourceMaterialValue(row, ["GROUP", "Material Group", "MATKL"])).trim(),
          af: String(sourceMaterialValue(row, ["FABRIC TYPE", "Fabric Type"])).trim(),
          ag: String(sourceMaterialValue(row, ["FABRICATION", "Fabrication"])).trim(),
        };
        if (Object.keys(map).length >= wanted.size) break;
      }
    }
    return { ok: true, map };
  });
  ipcMain.handle("erp:get-machine-profile-state", async (event, payload) => {
    const moduleDenied = await moduleAccessDenied(event, "machineProfile");
    if (moduleDenied) return moduleDenied;
    const access = await accessForEvent(event);
    const targetDir = userFile(MACHINE_PROFILE_DIR);
    const session = await readJson(path.join(targetDir, "session.json"), {});
    const data = await loadMachineProfileData();
    // Dashboard scope (1.0.45, Floor-wise click / department card click):
    // the breakdown boxes recompute over the scoped machines; the top
    // cards and the filter dropdown options stay global (all machines).
    const scope = payload?.scope || null;
    const agg = aggregateMachineProfile(data.rows, scope);
    const aggAll = aggregateMachineProfile(data.rows);
    // Distinct filter values from the live data (never hardcoded), so a
    // value added via Add/Edit appears as a filter option automatically.
    const filterOptions = {
      types: aggAll.byType.map((e) => e.key),
      dias: aggAll.byDia.map((e) => e.key),
      brands: aggAll.byBrand.map((e) => e.key),
      models: aggAll.byModel.map((e) => e.key),
      floors: aggAll.byFloor.map((e) => e.key),
    };
    return {
      ok: true,
      masterReady: fs.existsSync(path.join(targetDir, MACHINE_PROFILE_MASTER_FILE)) || fs.existsSync(path.join(__dirname, "seed-data", MACHINE_PROFILE_MASTER_FILE)),
      canUpload: ["master_user", "admin", "main_admin"].includes(access.role),
      canEdit: ["master_user", "admin", "main_admin"].includes(access.role),
      canDownload: ["master_user", "admin", "main_admin"].includes(access.role),
      masterFile: session.masterFile || (data.rows.length ? MACHINE_PROFILE_MASTER_FILE : null),
      masterUpdatedAt: session.masterUpdatedAt || null,
      sourceFile: session.sourceFile || null,
      lastUpload: session.lastUpload || null,
      total: data.rows.length,
      agg,
      filterOptions,
    };
  });
  ipcMain.handle("erp:get-machine-profile-machines", async (event, payload) => {
    const moduleDenied = await moduleAccessDenied(event, "machineProfile");
    if (moduleDenied) return moduleDenied;
    const data = await loadMachineProfileData();
    const rows = filterMachines(data.rows, {
      department: payload?.department || "",
      query: payload?.query || "",
      type: payload?.type || "",
      dia: payload?.dia || "",
      brand: payload?.brand || "",
      model: payload?.model || "",
      floor: payload?.floor || "",
      status: payload?.status || "",
    });
    const total = rows.length;
    const pageSize = Math.min(200, Math.max(1, Number(payload?.pageSize) || 100));
    const pages = Math.max(1, Math.ceil(total / pageSize));
    const page = Math.min(pages, Math.max(1, Number(payload?.page) || 1));
    return { ok: true, total, page, pageSize, pages, rows: rows.slice((page - 1) * pageSize, page * pageSize) };
  });
  ipcMain.handle("erp:get-machine-profile-machine", async (event, payload) => {
    const moduleDenied = await moduleAccessDenied(event, "machineProfile");
    if (moduleDenied) return moduleDenied;
    const data = await loadMachineProfileData();
    const machine = getMachineByWorkCenter(data.rows, String(payload?.workCenter || ""));
    if (!machine) return { ok: false, message: "Machine not found." };
    return { ok: true, machine };
  });
  ipcMain.handle("erp:save-machine-profile-machine", async (event, payload) => {
    const trialBlocked = trialGate();
    if (trialBlocked) return trialBlocked;
    const validityBlocked = await validityGate(event);
    if (validityBlocked) return validityBlocked;
    const moduleDenied = await moduleAccessDenied(event, "machineProfile", "edit");
    if (moduleDenied) return moduleDenied;
    const authorization = await requireSecuredProcessor(event);
    if (!authorization.ok) return authorization;
    const machine = { ...(payload?.machine || {}) };
    machine.workCenter = String(machine.workCenter || "").trim().toUpperCase();
    const diaInches = mcpParseDia(machine.dia);
    if (diaInches == null) return { ok: false, message: "DIA must be a number, e.g. 30 or 30\"." };
    machine.dia = `${diaInches}"`;
    machine.diaInches = diaInches;
    if (machine.capitalizedOn) {
      const parsedDate = mcpParseDate(machine.capitalizedOn);
      if (!parsedDate) return { ok: false, message: "Capitalized On must be a date (YYYY-MM-DD)." };
      machine.capitalizedOn = parsedDate;
    } else {
      machine.capitalizedOn = "";
    }
    machine.status = machine.status === "Inactive" ? "Inactive" : "Active";
    const data = await loadMachineProfileData();
    const errors = validateMachineProfileRow(machine, data.rows, !payload?.isAdd, payload?.isAdd ? null : machine.workCenter);
    if (errors.length) return { ok: false, message: errors.join(" ") };
    const isAdd = !!payload?.isAdd;
    // The Edit form has no stop-reason/date fields: keep the stored ones
    // when the machine stays Inactive, clear them when it is set Active.
    if (isAdd) {
      machine.statusRaw = "";
      machine.stopReason = "";
      machine.stoppedSince = "";
    } else {
      const existingRow = data.rows.find((r) => String(r.workCenter).toUpperCase() === machine.workCenter);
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
      const index = data.rows.findIndex((r) => String(r.workCenter).toUpperCase() === machine.workCenter);
      if (index < 0) return { ok: false, message: "Machine not found." };
      machine.sl = data.rows[index].sl;
      data.rows[index] = machine;
    }
    const saved = await saveMachineProfileData(data, null);
    await logUserActivity(event, {
      action: isAdd ? "add" : "edit", module: "machineProfile", moduleLabel: "Machine Profile",
      detail: isAdd ? `Added machine ${machine.workCenter} (${machine.type || ""}, ${machine.dia || ""}, ${machine.brand || ""}).` : `Edited machine ${machine.workCenter} (${machine.type || ""}, ${machine.dia || ""}, ${machine.brand || ""}).`,
    });
    return {
      ok: true,
      message: saved.published.ok ? `${isAdd ? `Machine ${machine.workCenter} added.` : `Machine ${machine.workCenter} updated.`}${onlinePublishNote(saved.published)}` : `Saved locally, but could not be published to users: ${saved.published.message || "share unavailable"}`,
      machine,
    };
  });
  ipcMain.handle("erp:delete-machine-profile-machine", async (event, payload) => {
    const trialBlocked = trialGate();
    if (trialBlocked) return trialBlocked;
    const validityBlocked = await validityGate(event);
    if (validityBlocked) return validityBlocked;
    const moduleDenied = await moduleAccessDenied(event, "machineProfile", "delete");
    if (moduleDenied) return moduleDenied;
    const authorization = await requireSecuredProcessor(event);
    if (!authorization.ok) return authorization;
    const workCenter = String(payload?.workCenter || "").trim().toUpperCase();
    const data = await loadMachineProfileData();
    const index = data.rows.findIndex((r) => String(r.workCenter).toUpperCase() === workCenter);
    if (index < 0) return { ok: false, message: "Machine not found." };
    const removed = data.rows[index];
    data.rows.splice(index, 1);
    const saved = await saveMachineProfileData(data, null);
    await logUserActivity(event, {
      action: "delete", module: "machineProfile", moduleLabel: "Machine Profile",
      detail: `Deleted machine ${workCenter} (${removed.type || ""}, ${removed.dia || ""}, ${removed.brand || ""}).`,
    });
    return {
      ok: true,
      message: saved.published.ok ? `Machine ${workCenter} deleted.${onlinePublishNote(saved.published)}` : `Deleted locally, but could not be published to users: ${saved.published.message || "share unavailable"}`,
    };
  });
  ipcMain.handle("erp:upload-machine-profile-file", async (event, payload) => {
    const trialBlocked = trialGate();
    if (trialBlocked) return trialBlocked;
    const validityBlocked = await validityGate(event);
    if (validityBlocked) return validityBlocked;
    const moduleDenied = await moduleAccessDenied(event, "machineProfile", "upload", payload);
    if (moduleDenied) return moduleDenied;
    const authorization = await requireSecuredProcessor(event, payload);
    if (!authorization.ok) return authorization;
    const chosen = await chooseMasterUploadFile("machineProfile", payload, {
      title: "Select Machine Profile File (merge — existing data is kept)",
      properties: ["openFile"],
      filters: [{ name: "Excel files", extensions: ["xlsx", "xls"] }],
    }, parsedRowsPreview(readMachineProfileWorkbook, "Machine Profile"));
    if (chosen.result) return chosen.result;
    const source = chosen.source;
    let parsed;
    try {
      const workbook = XLSX.readFile(source, { cellDates: true, dense: true });
      parsed = readMachineProfileWorkbook(workbook);
    } catch (error) {
      return { ok: false, message: `Could not read the file: ${error.message}` };
    }
    if (!parsed.ok) return { ok: false, message: parsed.message };
    const existing = await loadMachineProfileData();
    const { data, result: mergeResult } = mergeMachineProfileData(existing, parsed);
    const saved = await saveMachineProfileData(data, path.basename(source));
    const sessionFile = path.join(userFile(MACHINE_PROFILE_DIR), "session.json");
    const session = await readJson(sessionFile, {});
    session.lastUpload = {
      filename: path.basename(source),
      at: new Date().toISOString(),
      added: mergeResult.totals.added,
      updated: mergeResult.totals.updated,
      unchanged: mergeResult.totals.unchanged,
      skipped: mergeResult.totals.skipped,
    };
    await writeJsonAtomic(sessionFile, session);
    await logUserActivity(event, {
      action: "import", module: "machineProfile", moduleLabel: "Machine Profile",
      detail: `Imported ${path.basename(source)}: ${mergeResult.totals.added} new, ${mergeResult.totals.updated} updated, ${mergeResult.totals.unchanged} unchanged.`,
    });
    const t = mergeResult.totals;
    return {
      ok: true,
      message: saved.published.ok
        ? `Machine Profile merged: ${t.added} new, ${t.updated} updated, ${t.unchanged} unchanged, ${t.skipped} skipped.${onlinePublishNote(saved.published)}`
        : `Machine Profile merged locally (${t.added} new, ${t.updated} updated), but could not be published to users: ${saved.published.message || "share unavailable"}`,
      result: mergeResult,
      state: { ...session, masterReady: true, canUpload: true },
    };
  });
  ipcMain.handle("erp:download-machine-profile-master", async (event) => {
    const trialBlocked = trialGate();
    if (trialBlocked) return trialBlocked;
    const validityBlocked = await validityGate(event);
    if (validityBlocked) return validityBlocked;
    const moduleDenied = await moduleAccessDenied(event, "machineProfile", "download");
    if (moduleDenied) return moduleDenied;
    const authorization = await requireSecuredProcessor(event);
    if (!authorization.ok) return authorization;
    const data = await loadMachineProfileData();
    if (!data.rows.length) return { ok: false, message: "No Machine Profile data is available yet." };
    const downloadsFolder = app.getPath("downloads");
    const parsedName = path.parse(MACHINE_PROFILE_MASTER_FILE);
    let destination = path.join(downloadsFolder, MACHINE_PROFILE_MASTER_FILE);
    let copyNumber = 1;
    while (fs.existsSync(destination)) {
      destination = path.join(downloadsFolder, `${parsedName.name}-${copyNumber}${parsedName.ext}`);
      copyNumber += 1;
    }
    try {
      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(machineProfileToAoA(data.rows)), "Machine Profile");
      XLSX.writeFile(workbook, destination);
    } catch (error) {
      return { ok: false, message: `Could not write the download: ${error.message}` };
    }
    return { ok: true, path: destination, message: `Machine Profile master downloaded: ${path.basename(destination)}` };
  });
  ipcMain.handle("erp:calculate-machine-profile-requirement", async (event, payload) => {
    const moduleDenied = await moduleAccessDenied(event, "machineProfile");
    if (moduleDenied) return moduleDenied;
    const data = await loadMachineProfileData();
    const machines = filterMachines(data.rows, {
      department: payload?.department || "Knitting",
      query: "",
      type: payload?.type || "",
      dia: payload?.requiredDia || "",
      brand: payload?.brand || "",
      model: payload?.model || "",
      floor: payload?.floor || "",
      status: "Active",
    });
    const excludedWorkCenters = payload?.excludedWorkCenters || [];
    const result = calculateMachineRequirement(machines, {
      requiredKg: Number(payload?.requiredKg) || 0,
      requiredDia: Number(payload?.requiredDia) || 0,
      fabric: payload?.fabric || {},
      excludedWorkCenters,
    });
    return { ok: true, result };
  });
  ipcMain.handle("erp:download-machine-profile-requirement", async (event, payload) => {
    const moduleDenied = await moduleAccessDenied(event, "machineProfile");
    if (moduleDenied) return moduleDenied;
    const authorization = await requireSecuredProcessor(event);
    if (!authorization.ok) return authorization;
    const data = await loadMachineProfileData();
    const machines = filterMachines(data.rows, {
      department: payload?.department || "Knitting",
      query: "",
      type: payload?.type || "",
      dia: payload?.requiredDia || "",
      brand: payload?.brand || "",
      model: payload?.model || "",
      floor: payload?.floor || "",
      status: "Active",
    });
    const excludedWorkCenters = payload?.excludedWorkCenters || [];
    const result = calculateMachineRequirement(machines, {
      requiredKg: Number(payload?.requiredKg) || 0,
      requiredDia: Number(payload?.requiredDia) || 0,
      fabric: payload?.fabric || {},
      excludedWorkCenters,
    });
    const downloadsFolder = app.getPath("downloads");
    const stamp = new Date().toISOString().slice(0, 10);
    const baseName = `Machine Requirement-${stamp}`;
    let destination = path.join(downloadsFolder, `${baseName}.xlsx`);
    let copyNumber = 1;
    while (fs.existsSync(destination)) {
      destination = path.join(downloadsFolder, `${baseName}-${copyNumber}.xlsx`);
      copyNumber += 1;
    }
    try {
      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(machineRequirementToAoA(result, payload || {})), "Requirement");
      XLSX.writeFile(workbook, destination);
    } catch (error) {
      return { ok: false, message: `Could not write the download: ${error.message}` };
    }
    return { ok: true, path: destination, message: `Machine requirement exported: ${path.basename(destination)}` };
  });
  ipcMain.handle("erp:get-routing-state", async (event) => {
    const moduleDenied = await moduleAccessDenied(event, "routingUploadFormat");
    if (moduleDenied) return moduleDenied;
    const access = await accessForEvent(event);
    const targetDir = userFile("routing");
    const session = await readJson(path.join(targetDir, "session.json"), {});
    const masterPath = path.join(targetDir, "Routing Master.xlsx");
    const builtInMaster = path.join(__dirname, "seed-data", "Routing Upload File Master.xlsx");
    return {
      masterReady: fs.existsSync(masterPath) || fs.existsSync(builtInMaster),
      masterFile: session.masterFile || (fs.existsSync(masterPath) ? "Routing Master.xlsx" : "Built-in ROUTING Master"),
      masterUpdatedAt: session.masterUpdatedAt || null,
      canManageMaster: hasPermission(access, "system_control"),
      canImport: ["master_user", "admin", "main_admin"].includes(access.role),
      materialFile: session.materialFile || null,
      generatedAt: session.generatedAt || null,
      importedRows: session.importedRows || 0,
      matchedRows: session.matchedRows || 0,
      unmatchedRows: session.unmatchedRows || 0,
      unmatchedKeys: session.unmatchedKeys || [],
      readyFile: session.readyFile || null,
      ready: Boolean(session.ready),
    };
  });
  ipcMain.handle("erp:upload-routing-master", async (event, payload) => {
    const trialBlocked = trialGate();
    if (trialBlocked) return trialBlocked;
    const validityBlocked = await validityGate(event);
    if (validityBlocked) return validityBlocked;
    const moduleDenied = await moduleAccessDenied(event, "routingUploadFormat", "upload", payload);
    if (moduleDenied) return moduleDenied;
    const access = await accessForEvent(event);
    if (!["master_user", "admin", "main_admin"].includes(access.role)
        && !(payload && payload.viaMasterFileUpload && await hasMasterFileUpload(event))) {
      return { ok: false, message: "Access Restricted. Please log in as Master User or Admin to access this module." };
    }
    const chosen = await chooseMasterUploadFile("routing", payload, {
      title: "Select ROUTING Master File",
      properties: ["openFile"],
      filters: [{ name: "Excel files", extensions: ["xlsx", "xls"] }],
    }, (src) => validateMasterWorkbook(src, "routing"))
    if (chosen.result) return chosen.result;
    const validMaster = validateMasterWorkbook(chosen.source, "routing");
    if (!validMaster.ok) return validMaster;
    const source = chosen.source;
    const targetDir = userFile("routing");
    await fsp.mkdir(targetDir, { recursive: true });
    await fsp.copyFile(source, path.join(targetDir, "Routing Master.xlsx"));
    const published = await publishSharedMasterFile("routingUploadFormat", path.join(targetDir, "Routing Master.xlsx"));
    const sessionFile = path.join(targetDir, "session.json");
    const previous = await readJson(sessionFile, {});
    const next = { ...previous, masterFile: path.basename(source), masterUpdatedAt: new Date().toISOString() };
    await writeJsonAtomic(sessionFile, next);
    return { ok: published.ok, message: published.ok ? `ROUTING Master updated and published to all users: ${path.basename(source)}${onlinePublishNote(published)}` : published.message, state: { ...next, masterReady: true, canManageMaster: true, canImport: true, ready: Boolean(next.ready) } };
  });
  ipcMain.handle("erp:import-routing-material", async (event) => {
    const trialBlocked = trialGate();
    if (trialBlocked) return trialBlocked;
    const validityBlocked = await validityGate(event);
    if (validityBlocked) return validityBlocked;
    const moduleDenied = await moduleAccessDenied(event, "routingUploadFormat");
    if (moduleDenied) return moduleDenied;
    const authorization = await requireSecuredProcessor(event);
    if (!authorization.ok) return authorization;
    const access = authorization.access;
    const result = await dialog.showOpenDialog(mainWindow, {
      title: "Select Material Code File for ROUTING",
      properties: ["openFile"],
      filters: [{ name: "Excel/CSV files", extensions: ["xlsx", "xls", "csv"] }],
    });
    if (result.canceled || !result.filePaths.length) return { ok: false, canceled: true };
    const source = result.filePaths[0];
    const sourceRows = readWorkbook(source);
    if (!Array.isArray(sourceRows) || !sourceRows.length) return { ok: false, message: "No valid Material Code rows were found." };

    const targetDir = userFile("routing");
    const customMaster = path.join(targetDir, "Routing Master.xlsx");
    const seedMaster = path.join(__dirname, "seed-data", "Routing Upload File Master.xlsx");
    let masterPath = seedMaster;
    if (fs.existsSync(customMaster)) {
      try {
        const testWb = XLSX.readFile(customMaster, { cellFormula: true, cellDates: true });
        const testSheet = testWb.Sheets[testWb.SheetNames[0]];
        const testMatrix = XLSX.utils.sheet_to_json(testSheet, { header: 1, defval: "", raw: false });
        const headers = (testMatrix[1] || []).map((c) => String(c || "").toLowerCase());
        if (headers.some((h) => h.includes("work centre") || h.includes("control key") || h.includes("sutro link") || h.includes("operation description"))) {
          masterPath = customMaster;
        } else {
          try { fs.unlinkSync(customMaster); } catch {}
        }
      } catch {}
    }
    if (!fs.existsSync(masterPath)) return { ok: false, message: "ROUTING Master is not available. Admin must upload the fixed ROUTING format file." };

    const masterWorkbook = XLSX.readFile(masterPath, { cellFormula: true, cellDates: true });
    const masterSheet = masterWorkbook.Sheets[masterWorkbook.SheetNames[0]];
    const masterMatrix = XLSX.utils.sheet_to_json(masterSheet, { header: 1, defval: "", raw: false });
    const routingLookup = new Map();
    for (const masterRow of masterMatrix.slice(2)) {
      const materialType = String(masterRow[1] ?? "").trim();
      const group = String(masterRow[2] ?? "").trim();
      const fabricType = String(masterRow[3] ?? "").trim();
      const rawLink = `${materialType}${group}${fabricType}`;
      const link = rawLink.replace(/\s+/g, "").toLowerCase();
      if (!link || /^coming soon/i.test(link) || routingLookup.has(link)) continue;
      routingLookup.set(link, {
        unit: String(masterRow[4] ?? "").trim(),
        workCentre: String(masterRow[5] ?? "").trim(),
        controlKey: String(masterRow[6] ?? "").trim(),
        operationDescription: String(masterRow[7] ?? "").trim(),
        baseQuantity: String(masterRow[8] ?? "").trim(),
      });
    }

    const routingRows = [];
    const unmatchedKeys = [];
    for (const row of sourceRows) {
      const materialNumberText = String(sourceMaterialValue(row, ["MATERIAL NUMBER", "MATERIAL CODE", "Material Number", "Material Code", "MATNR", "GREY MATERIAL", "Grey Material", "Fabric Code", "FABRIC CODE"])).trim();
      if (!materialNumberText) continue;
      const materialType = String(sourceMaterialValue(row, ["MATERIAL TYPE", "Material Type"])).trim();
      const group = String(sourceMaterialValue(row, ["GROUP", "MATERIAL GROUP", "Material Group", "MATKL"])).trim();
      const fabricType = String(sourceMaterialValue(row, ["FABRIC TYPE", "Fabric Type"])).trim();
      const link = `${materialType}${group}${fabricType}`.replace(/\s+/g, "").toLowerCase();
      const matched = routingLookup.get(link);
      if (!matched) {
        unmatchedKeys.push({ materialNumber: materialNumberText, key: link || "Blank link" });
        continue;
      }
      const materialNumber = /^\d+$/.test(materialNumberText) && Number.isSafeInteger(Number(materialNumberText))
        ? Number(materialNumberText)
        : materialNumberText;
      const baseQuantity = /^[-+]?\d+(?:\.\d+)?$/.test(matched.baseQuantity)
        ? Number(matched.baseQuantity)
        : matched.baseQuantity;
      routingRows.push([
        materialNumber,
        8110,
        "",
        matched.unit,
        "01.01.2017",
        `x${String(routingRows.length + 1).padStart(7, "0")}`,
        matched.workCentre,
        matched.controlKey,
        matched.operationDescription,
        baseQuantity,
        "",
        "      ",
        24,
        "H",
      ]);
    }
    const importedRows = sourceRows.filter((row) => String(sourceMaterialValue(row, ["MATERIAL NUMBER", "MATERIAL CODE", "Material Number", "Material Code", "MATNR", "GREY MATERIAL", "Grey Material", "Fabric Code", "FABRIC CODE"])).trim()).length;
    if (!importedRows) return { ok: false, message: "A Material Number or Material Code column is required." };

    const headers = ["Material Number", "Plant", "Material Description", "Material Base Unit of Measure", "Valid from", "Operation Number", "Work Centre", "Control Key", "Oeration Description", "Base Quantity", "Time 1", "UoM of Time1", "Time 2", "UoM of Time2"];
    const sheet = XLSX.utils.aoa_to_sheet([headers, ...routingRows]);
    sheet["!cols"] = [10.21, 5.21, 8.93, 6.5, 9.93, 10.36, 11.79, 7.79, 13.93, 6.5, 3.93, 3.64, 6.5, 6.93].map((wch) => ({ wch }));
    sheet["!autofilter"] = { ref: "A1:N1" };
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, sheet, "ROUTING Upload Format");

    const now = new Date();
    const dateStr = `${String(now.getDate()).padStart(2, "0")}.${String(now.getMonth() + 1).padStart(2, "0")}.${now.getFullYear()}`;
    await fsp.mkdir(targetDir, { recursive: true });
    const readyFile = `Routing Upload File - Ready-${dateStr}.xlsx`;
    const sessionFile = path.join(targetDir, "session.json");
    const previous = await readJson(sessionFile, {});
    const next = {
      ...previous,
      masterFile: previous.masterFile || "Built-in ROUTING Master",
      canManageMaster: hasPermission(access, "system_control"),
      canImport: true,
      materialFile: path.basename(source),
      generatedAt: new Date().toISOString(),
      importedRows,
      matchedRows: routingRows.length,
      unmatchedRows: unmatchedKeys.length,
      unmatchedKeys,
      readyFile: unmatchedKeys.length ? null : readyFile,
      ready: unmatchedKeys.length === 0,
    };
    if (unmatchedKeys.length) {
      try { await fsp.unlink(path.join(targetDir, readyFile)); } catch {}
    } else {
      XLSX.writeFile(workbook, path.join(targetDir, readyFile));
    }
    await writeJsonAtomic(sessionFile, next);
    return {
      ok: unmatchedKeys.length === 0,
      message: unmatchedKeys.length
        ? `${unmatchedKeys.length} ROUTING link(s) were not found in the Master file. Admin must update the ROUTING Master.`
        : `ROUTING processing completed: ${routingRows.length} SAP-ready rows generated.`,
      state: { ...next, masterReady: true },
    };
  });
  ipcMain.handle("erp:download-routing-ready", async (event) => {
    const trialBlocked = trialGate();
    if (trialBlocked) return trialBlocked;
    const validityBlocked = await validityGate(event);
    if (validityBlocked) return validityBlocked;
    const moduleDenied = await moduleAccessDenied(event, "routingUploadFormat");
    if (moduleDenied) return moduleDenied;
    const authorization = await requireSecuredProcessor(event);
    if (!authorization.ok) return authorization;
    const targetDir = userFile("routing");
    const session = await readJson(path.join(targetDir, "session.json"), {});
    if (!session.ready || !session.readyFile) return { ok: false, message: "No ROUTING Ready file is available." };
    const source = path.join(targetDir, path.basename(session.readyFile));
    if (!fs.existsSync(source)) return { ok: false, message: "ROUTING Ready file was not found." };
    const downloadsFolder = app.getPath("downloads");
    const parsed = path.parse(session.readyFile);
    let destination = path.join(downloadsFolder, session.readyFile);
    let copyNumber = 1;
    while (fs.existsSync(destination)) {
      destination = path.join(downloadsFolder, `${parsed.name}-${copyNumber}${parsed.ext}`);
      copyNumber += 1;
    }
    await fsp.copyFile(source, destination);
    return { ok: true, path: destination, message: `ROUTING Upload File downloaded: ${path.basename(destination)}` };
  });
  ipcMain.handle("erp:clear-routing-session", async (event, kind = "routing") => {
    const moduleDenied = await moduleAccessDenied(event, "routingUploadFormat");
    if (moduleDenied) return moduleDenied;
    const authorization = await requireSecuredProcessor(event);
    if (!authorization.ok) return authorization;
    if (kind !== "zkng") {
      const targetDir = userFile("routing");
      const sessionFile = path.join(targetDir, "session.json");
      const previous = await readJson(sessionFile, {});
      if (previous.readyFile) {
        try { await fsp.unlink(path.join(targetDir, path.basename(previous.readyFile))); } catch {}
      }
      const next = {
        masterReady: true,
        masterFile: previous.masterFile || "Built-in ROUTING Master",
        masterUpdatedAt: previous.masterUpdatedAt || null,
        canManageMaster: false,
        canImport: true,
        materialFile: null,
        generatedAt: null,
        importedRows: 0,
        matchedRows: 0,
        unmatchedRows: 0,
        unmatchedKeys: [],
        readyFile: null,
        ready: false,
      };
      await writeJsonAtomic(sessionFile, next);
      return { ok: true, message: "Previous Material Code input and ROUTING Ready file were removed.", state: next };
    }
    const targetDir = userFile("zkng");
    const sessionFile = path.join(targetDir, "session.json");
    const previous = await readJson(sessionFile, {});
    const generatedFiles = [previous.materialReadyFile, previous.routingReadyFile]
      .filter(Boolean)
      .map((file) => path.join(targetDir, path.basename(file)));
    await Promise.all(generatedFiles.map((file) => fsp.unlink(file).catch(() => {})));
    const nextState = {
      masterReady: true,
      zkngMasterReady: true,
      canManageMaster: false,
      canImport: true,
      masterFile: previous.masterFile || "ZKNG Master.xlsx",
      masterUpdatedAt: previous.masterUpdatedAt || null,
      materialFile: null,
      generatedAt: null,
      importedRows: 0,
      matchedRows: 0,
      unmatchedRows: 0,
      materialReadyFile: null,
      materialReady: false,
      ready: false,
    };
    await writeJsonAtomic(sessionFile, nextState);
    return { ok: true, message: "Previous Material Code input and ZKNG Ready file were removed.", state: nextState };
  });
  ipcMain.handle("erp:save-department-file", async () => ({ ok: true }));
  ipcMain.handle("erp:check-software-update", () => checkSoftwareUpdate());
  ipcMain.handle("erp:install-software-update", () => installSoftwareUpdate());
  ipcMain.handle("erp:check-online-update", () => checkOnlineUpdate());
  ipcMain.handle("erp:install-online-update", () => installOnlineUpdate());
  ipcMain.handle("erp:auto-download-update", () => autoDownloadUpdate());
  ipcMain.handle("erp:auto-update-status", () => autoUpdateStatus());
  ipcMain.handle("erp:restart-to-update", () => restartToUpdate());
  ipcMain.handle("erp:reload-app", (event) => {
    event.sender.reload();
    return { ok: true };
  });
  ipcMain.handle("erp:admin-login", async (event, payload) => {
    const username = String(payload?.username || "").trim().toLowerCase();
    let result = await verifyAdminPassword(username, payload?.password);
    if (!result.accountExists || !result.active) return { ok: false, message: "This account is not active." };
    let onlineToken = "";
    if (!result.valid) {
      // Batch 5 + 1.0.95: local sign-in failed and either the office
      // share cannot be read (home / any computer with wifi) or this
      // account has no local credential to check against (created
      // online while the share was unreachable, or only a
      // password-less placeholder synced to the LAN) — try online
      // sign-in before giving up. A real LAN account with a wrong
      // password never reaches here, so office sign-in is unchanged.
      const online = await tryOnlineSignIn(username, payload?.password, { rememberMe: payload?.rememberMe === true }).catch(() => null);
      if (online?.ok) {
        result = {
          ...result,
          valid: true,
          access: online.access,
          tempPasswordUsed: online.tempPasswordUsed === true,
          tempError: "",
        };
        onlineToken = online.onlineToken || "";
      } else if (online) {
        result = { ...result, onlineAttempted: true, onlineReachable: online.reachable === true, onlineMessage: online.message || "", onlineCode: online.code || "" };
      }
    }
    if (!result.valid) {
      // Fresh install away from the office: no saved account on this
      // computer and the office network cannot be reached, so the
      // password was never actually checked locally — say so instead
      // of blaming the password (1.0.51), updated for the online
      // attempt (Batch 5): the server refusing stays generic, and an
      // unreachable server points at the internet connection.
      let message = result.tempError || "Incorrect username or password.";
      if (!result.tempError && result.noSavedAccount) {
        if (result.onlineAttempted && result.onlineReachable) {
          message = result.onlineMessage && result.onlineMessage !== "Incorrect username or password."
            ? result.onlineMessage
            : "Online sign-in did not accept this Employee ID and password. If this account was created in the office, the Main Admin must first reset its password from the admin panel; then sign in with the temporary password.";
        } else if (result.onlineAttempted) {
          message = "The office network could not be reached, this computer has no saved account yet, and online sign-in could not be reached either. Check the internet connection and try again — or sign in once at the office.";
        } else {
          message = "The office network could not be reached, and this computer has no saved account yet. Sign in once at the office — after that, sign-in works from home too.";
        }
      } else if (!result.tempError && result.onlineMessage
        && result.onlineMessage !== "Incorrect username or password.") {
        message = result.onlineMessage;
      }
      return { ok: false, message };
    }
    currentActiveSession = { username: result.access.username, lastActivityAt: Date.now() };
    if (payload?.rememberMe === true && !result.tempPasswordUsed) {
      currentActiveSession.rememberedUntil = Date.now() + REMEMBER_ME_DAYS * 24 * 60 * 60 * 1000;
    }
    authenticatedAdminSessions.set(event.sender.id, currentActiveSession);
    accountActivitySessions.set(event.sender.id, { username: result.access.username, lastHeartbeat: Date.now() });
    // A temporary-password sign-in must set a new password right away:
    // the temporary password is already used up, so it cannot serve as
    // the "current password" for the change.
    currentActiveSession.mustChangePassword = result.tempPasswordUsed === true;
    if (onlineToken) currentActiveSession.onlineToken = onlineToken;
    // Single-device enforcement (1.0.96): register this sign-in on
    // the office share (revokes this account's older LAN sessions
    // beyond its device limit) and, when the sign-in was local and
    // internet is available, also register online with the same
    // password so a later web sign-in revokes this device too.
    // Online registration is best-effort: an office account whose
    // online password is not set yet simply stays LAN-enforced.
    currentActiveSession.deviceSessionId = await registerLanDeviceSession(
      result.access, payload?.rememberMe === true && !result.tempPasswordUsed).catch(() => "");
    if (!onlineToken && !result.tempPasswordUsed) {
      let online = await tryOnlineSignIn(username, payload?.password, {
        rememberMe: payload?.rememberMe === true,
      }).catch(() => null);
      if (!online?.ok) {
        // Account created on this PC but never synced online:
        // register the hashed LAN credential now, then retry so
        // other computers can sign in with the same password.
        const synced = await syncCredentialOnline(username, payload?.password).catch(() => null);
        await recordOnlineSyncStatus(result.access.employeeId || username, synced);
        if (synced?.ok) {
          online = await tryOnlineSignIn(username, payload?.password, {
            rememberMe: payload?.rememberMe === true,
          }).catch(() => null);
        }
      }
      if (online?.ok && online.onlineToken) {
        currentActiveSession.onlineToken = online.onlineToken;
        await recordOnlineSyncStatus(result.access.employeeId || username, { ok: true });
      }
    }

    await attachOnlineMasterSyncToken(result.access).catch(() => {});
    // Remember Me: save the encrypted token only when the user asked for
    // it; signing in without it forgets any saved login on this computer.
    // A temporary-password sign-in never saves a login — the user must
    // set a new password first.
    if (payload?.rememberMe === true && !result.tempPasswordUsed) {
      await saveRememberMe(result.access.username, "", currentActiveSession.deviceSessionId || "").catch(() => {});
      await saveSavedSignin(result.access.username).catch(() => {});
    } else {
      await clearRememberMe().catch(() => {});
      await clearSavedSignin().catch(() => {});
    }

    recordAccountActivity(result.access.username, { login: true }).catch((error) => {
      console.warn("Login activity could not be saved:", error.message);
    });
    logUserActivityByUser(result.access.employeeId || result.access.username, result.access.fullName, {
      action: "login", detail: `Signed in as ${result.access.fullName || result.access.username}.`,
    }).catch(() => {});


    // An expired account still signs in (the account is not deleted or
    // disabled), but cannot do file work until the Main Admin renews it.
    // The renderer shows the expiry notice from this validity status.
    const validity = await getAccountValidityFor(result.access.username);
    const moduleAccess = await effectiveModuleAccessForAccess(result.access);
    return { ok: true, access: result.access, validity, tempPasswordUsed: result.tempPasswordUsed === true, moduleAccess, modulePermissions: await effectivePermissionsForAccess(result.access), lockedModules: GRANT_MODULES.filter((m) => moduleAccess[m.id] === false).map((m) => m.id), message: `Signed in as ${result.access.fullName}.` };
  });
  ipcMain.handle("erp:try-remembered-login", async (event) => tryRememberedLogin(event));
  ipcMain.handle("erp:has-remembered-login", async () => ({ hasSavedLogin: await hasRememberedLogin() }));
  ipcMain.handle("erp:forget-remembered-login", async () => { await clearRememberMe(); await clearSavedSignin(); return { ok: true }; });
  ipcMain.handle("erp:get-saved-signin", async () => getSavedSignin());
  ipcMain.handle("erp:generate-temp-password", async (event, payload) => {
    const access = await accessForEvent(event);
    if (!(access.role === "main_admin" || access.role === "admin") || !adminAuthorized(event, access)) {
      return { ok: false, message: "Admin authentication is required." };
    }
    return generateTempPassword(payload?.targetUsername, access);
  });
  // Current temp-password status for one account (Admin panel display).
  // Uses the shared access.js status logic; never returns a password,
  // a hash or a salt.
  ipcMain.handle("erp:get-temp-password-status", async (event, payload) => {
    const access = await accessForEvent(event);
    if (!(access.role === "main_admin" || access.role === "admin") || !adminAuthorized(event, access)) {
      return { ok: false, message: "Admin authentication is required." };
    }
    const config = await getConfig();
    const registry = await loadAccessRegistry(config, true);
    const normalizedTarget = String(payload?.targetUsername || "").trim().toLowerCase();
    const isMainTarget = MAIN_ADMIN_USERS.has(normalizedTarget) || normalizedTarget === "admin" || normalizedTarget === "main_admin" || normalizedTarget === "31001625";
    const account = isMainTarget ? null : (registry.subAdmins || []).find((item) => [item.windowsUsername, item.employeeId]
      .map((value) => String(value || "").trim().toLowerCase())
      .includes(normalizedTarget));
    if (!isMainTarget && !account) return { ok: false, message: "Select a valid account first." };
    const temp = tempPasswordForAccount(registry, account, isMainTarget);
    return { ok: true, ...tempCredentialStatus(temp) };
  });
  // Master propagation poll (1.0.100): renderer calls every 5s.
  ipcMain.handle("erp:check-master-updates", async (event) => checkMasterUpdatesMain(event));
  ipcMain.handle("erp:online-master-sync-status", async (event) => {
    const access = await accessForEvent(event);
    if (access.role !== "main_admin") return { ok: false, connected: false };
    return { ok: true, ...(await onlineMasterSyncStatus()) };
  });
  ipcMain.handle("erp:online-master-sync-connect", async (event, payload) => {
    const access = await accessForEvent(event);
    if (access.role !== "main_admin" || !adminAuthorized(event, access)) {
      return { ok: false, message: "Only the Main Admin can connect Online Master Sync." };
    }
    const password = String(payload?.password || "");
    if (!password) return { ok: false, message: "Enter the admin panel password." };
    const config = await getConfig();
    const device = await localDeviceIdentity().catch(() => ({}));
    const result = await onlineApiPost(config, "/api/desktop-login", {
      employeeId: "31001625",
      password,
      rememberMe: true,
      deviceId: device.deviceId || "",
      deviceName: device.deviceName || "",
      deviceType: device.deviceType || "Desktop app",
    });
    if (!result.reachable) {
      return { ok: false, message: "Could not reach the online service. Check the internet connection and try again." };
    }
    if (!result.data?.ok || !result.data?.token) {
      return { ok: false, message: "That admin panel password was not accepted. Use the password you use for the admin panel." };
    }
    await saveOnlineMasterSyncToken(result.data.token);
    if (currentActiveSession) currentActiveSession.masterSyncToken = result.data.token;
    const retried = await retryPendingMasterPublish(access).catch(() => []);
    const status = await onlineMasterSyncStatus();
    return {
      ok: true, ...status,
      message: retried.length
        ? `Online Master Sync connected. ${retried.length} waiting master update(s) published — all users receive them within seconds.`
        : "Online Master Sync connected. Master uploads from this computer now reach every user within seconds.",
    };
  });
  ipcMain.handle("erp:online-master-sync-disconnect", async (event) => {
    const access = await accessForEvent(event);
    if (access.role !== "main_admin" || !adminAuthorized(event, access)) {
      return { ok: false, message: "Only the Main Admin can disconnect Online Master Sync." };
    }
    await fsp.unlink(onlineMasterSyncFile()).catch(() => {});
    if (currentActiveSession) delete currentActiveSession.masterSyncToken;
    return { ok: true, connected: false, message: "Online Master Sync disconnected on this computer." };
  });
  ipcMain.handle("erp:register-account", async (_event, record) => registerUserAccount(record));
  ipcMain.handle("erp:logout", async (event) => {
    const logoutSession = sessionForEvent(event, false);
    const logoutUsername = logoutSession?.username || "";
    if (logoutSession?.deviceSessionId) {
      await revokeLanDeviceSession(logoutSession.deviceSessionId, "logout").catch(() => {});
    }
    if (logoutSession?.onlineToken) {
      const config = await getConfig().catch(() => null);
      if (config) {
        await onlineApiPost(config, "/api/session-check",
          { action: "logout" }, logoutSession.onlineToken).catch(() => {});
      }
    }
    const logoutAccess = logoutUsername ? await getCurrentAccess(logoutUsername).catch(() => null) : null;
    currentActiveSession = null;
    authenticatedAdminSessions.clear();
    accountActivitySessions.clear();
    // Logout immediately clears Remember Me (1.0.92): the password
    // is required at the next sign-in.
    await clearRememberMe().catch(() => {});
    await clearSavedSignin().catch(() => {});
    const activityFlush = flushAccountActivity(event).catch((error) => {
      console.warn("Logout activity could not be flushed:", error.message);
    });
    void activityFlush;
    if (logoutUsername) {
      recordAccountLogout(logoutUsername).catch(() => {});
      logUserActivityByUser(logoutUsername, logoutAccess?.fullName || "", {
        action: "logout", detail: `Signed out${logoutAccess?.fullName ? ` (${logoutAccess.fullName})` : ""}.`,
      }).catch(() => {});
    }
    return {
      ok: true,
      authenticated: false,
      message: "Signed out successfully. You are now using Guest mode.",
    };
  });
  ipcMain.handle("erp:account-heartbeat", async (event) => {
    if (!authenticatedAdminSessions.has(event.sender.id)) return { ok: false };
    // Single-device enforcement (1.0.96): check the LAN registry
    // and, when this session holds an online token, the server.
    // A revoked device is signed out here; the renderer shows
    // "Your account was signed in on another computer."
    const session = sessionForEvent(event, false);
    if (session) {
      let revokedMessage = "";
      const lanCheck = await checkLanDeviceSession(session).catch(() => ({ ok: true }));
      if (!lanCheck.ok) revokedMessage = lanCheck.message;
      if (!revokedMessage && session.onlineToken) {
        const config = await getConfig().catch(() => null);
        if (config) {
          const online = await onlineApiPost(config, "/api/session-check", {}, session.onlineToken)
            .catch(() => null);
          if (online?.reachable && online.data?.sessionRevoked) {
            revokedMessage = String(online.data.message || SESSION_REVOKED_MESSAGE);
          }
        }
      }
      if (revokedMessage) {
        currentActiveSession = null;
        authenticatedAdminSessions.clear();
        accountActivitySessions.clear();
        await clearRememberMe().catch(() => {});
        await clearSavedSignin(session.username).catch(() => {});
        return { ok: false, sessionRevoked: true, message: revokedMessage };
      }
    }
    await flushAccountActivity(event);
    return { ok: true };
  });
  // Desktop Administration: signed-in devices (LAN) + force-logout
  // + per-user device limit (1.0.96).
  ipcMain.handle("erp:list-device-sessions", async (event) => {
    const access = await accessForEvent(event);
    if (!(access.role === "main_admin" || access.role === "admin") || !adminAuthorized(event, access)) {
      return { ok: false, message: "Admin authentication is required.", sessions: [] };
    }
    return { ok: true, sessions: await listLanDeviceSessions() };
  });
  ipcMain.handle("erp:revoke-device-session", async (event, payload) => {
    const access = await accessForEvent(event);
    if (!(access.role === "main_admin" || access.role === "admin") || !adminAuthorized(event, access)) {
      return { ok: false, message: "Admin authentication is required." };
    }
    await revokeLanDeviceSession(String(payload?.sessionId || ""), "admin-force-logout");
    return { ok: true, message: "That device will be signed out at its next check." };
  });
  ipcMain.handle("erp:set-device-limit", async (event, payload) => {
    const access = await accessForEvent(event);
    if (!(access.role === "main_admin" || access.role === "admin") || !adminAuthorized(event, access)) {
      return { ok: false, message: "Admin authentication is required." };
    }
    const limit = Math.floor(Number(payload?.deviceLimit));
    if (![1, 2].includes(limit)) {
      return { ok: false, message: "Choose a device limit of 1 or 2." };
    }
    const config = await getConfig();
    const registry = await loadAccessRegistry(config, true);
    const account = findAccountByIdentifier(registry, String(payload?.employeeId || ""));
    if (!account) return { ok: false, message: "Select a valid account first." };
    account.deviceLimit = limit;
    account.updatedAt = new Date().toISOString();
    try {
      await saveAccessRegistry(config, registry);
    } catch (error) {
      return { ok: false, message: error.message || String(error) };
    }
    return {
      ok: true, deviceLimit: limit,
      message: limit === 2
        ? `${account.fullName || account.employeeId} may now use 2 computers at the same time.`
        : `${account.fullName || account.employeeId} is limited to 1 computer at a time.`,
    };
  });
  ipcMain.handle("erp:change-own-password", async (event, payload) => {
    const username = sessionForEvent(event)?.username;
    if (!username) return { ok: false, message: "Sign in before changing your password." };
    if (String(payload?.newPassword || "").length < 6) {
      return { ok: false, message: "New password must contain at least 6 characters." };
    }
    const session = sessionForEvent(event, false);
    if (session?.onlineToken) {
      // Batch 5: this session signed in online, so the new password
      // must be saved on the server first (later online sign-ins use
      // it; a set-password op is queued for the office share). Only
      // then is the local cache updated for offline sign-in. If the
      // server cannot be reached, nothing changes anywhere.
      const config = await getConfig();
      const online = await onlineApiPost(config, "/api/desktop-change-password", {
        currentPassword: String(payload?.currentPassword || ""),
        newPassword: String(payload.newPassword),
      }, session.onlineToken);
      if (!online.reachable) {
        return { ok: false, message: "The new password could not be saved online — check the internet connection and try again. Nothing was changed." };
      }
      if (!online.data?.ok) {
        return { ok: false, message: String(online.data?.message || "The new password could not be saved online. Please try again.") };
      }
      await updateLocalCachedPassword(username, payload.newPassword).catch(() => {});
      // If the office share is reachable again, save there too so the
      // office sign-in updates immediately instead of waiting for the
      // sealed update file.
      if (await isShareReachable(config)) {
        await setAdminPassword(username, payload.newPassword).catch(() => {});
      }
      session.mustChangePassword = false;
      delete session.onlineToken;
      await clearSavedSignin(username).catch(() => {});
      await clearRememberMe().catch(() => {});
      return { ok: true, message: "Password updated. Use the new password for online and office sign-in." };
    }
    if (!session?.mustChangePassword) {
      const verification = await verifyAdminPassword(username, payload?.currentPassword);
      if (!verification.valid) return { ok: false, message: "Current password is incorrect." };
    }
    const result = await setAdminPassword(username, payload.newPassword);
    if (result.ok && session) session.mustChangePassword = false;
    // The saved password is now stale — clear it so the next sign-in
    // does not prefill a password that no longer works. (Only this
    // user's saved record is cleared; another user's is untouched.)
    if (result.ok) {
      await clearSavedSignin(username).catch(() => {});
      await clearRememberMe().catch(() => {});
    }
    return result;
  });
  ipcMain.handle("erp:set-admin-password", async (event, payload) => {
    const access = await accessForEvent(event);
    if (!(access.role === "main_admin" || access.role === "admin") || !adminAuthorized(event, access)) {
      return { ok: false, message: "Admin authentication is required." };
    }
    const result = await setAdminPassword(payload.targetUsername, payload.password);
    if (result.ok) authenticatedAdminSessions.set(event.sender.id, { username: access.username, lastActivityAt: Date.now() });
    return result;
  });
  ipcMain.handle("erp:publish-software-update", async (event, version) => {
    const access = await accessForEvent(event);
    if (!adminAuthorized(event, access)) return { ok: false, message: "Admin login is required." };
    return publishSoftwareUpdate(version, access);
  });
  ipcMain.handle("erp:save-sub-admin", async (event, record) => {
    const access = await accessForEvent(event);
    if (!adminAuthorized(event, access)) return { ok: false, message: "Main Admin login is required." };
    return saveSubAdmin(record, access);
  });
  ipcMain.handle("erp:manage-sub-admin", async (event, action) => {
    const access = await accessForEvent(event);
    if (!adminAuthorized(event, access)) return { ok: false, message: "Main Admin login is required." };
    return manageSubAdminAccount(action, access);
  });
  ipcMain.handle("erp:change-account-role", async (event, payload) => {
    const access = await accessForEvent(event);
    if (!adminAuthorized(event, access)) return { ok: false, message: "Main Admin login is required." };
    return changeAccountRole(payload.username, payload.role, access);
  });
  ipcMain.handle("erp:review-sub-admin-request", async (event, payload) => {
    const access = await accessForEvent(event);
    if (!adminAuthorized(event, access)) return { ok: false, message: "Main Admin login is required." };
    return reviewSubAdminRequest(payload.username, Boolean(payload.approved), access);
  });
  // Master-section upload/clear (1.0.66): role AND module right.
  // Fabric Material Code / Dia Wise Summary additionally need their
  // grant (Main Admin always) — a Power User can no longer overwrite
  // or clear them grant-free. The processor masters (ZKNG / LSMW /
  // ROUTING) need the secured-processor role, like their own upload
  // paths. Dia delete is this clear path: Main Admin or Dia grant.
  async function masterSectionGate(event, section, payload = null) {
    if (payload && payload.viaMasterFileUpload && await hasMasterFileUpload(event)) {
      return { ok: true, access: await accessForEvent(event) };
    }
    const permission = await requireMasterControl(event);
    if (!permission.ok) return permission;
    const moduleId = String(section || "").trim();
    if (moduleId === "materials" || moduleId === "diaWiseSummary") {
      const grantDenied = await moduleGrantDenied(event, moduleId);
      if (grantDenied) return grantDenied;
    } else if (["zkngMaterialUpload", "lsmwBomUpload", "routingUploadFormat"].includes(moduleId)) {
      const secured = await requireSecuredProcessor(event);
      if (!secured.ok) return secured;
    } else if (MODULE_ACCESS_MODULES.some((m) => m.id === moduleId)) {
      const moduleDenied = await moduleAccessDenied(event, moduleId);
      if (moduleDenied) return moduleDenied;
    }
    return { ok: true, access: permission.access };
  }
  ipcMain.handle("erp:download-master-workbook", async (event) => {
    if (!(await hasMasterFileUpload(event, "download"))) {
      return { ok: false, message: "Access Restricted. Master File Upload permission is required. Please contact the Admin." };
    }
    const source = path.join(__dirname, "seed-data", "ZBOM-All-Master-Files.xlsx");
    if (!fs.existsSync(source)) return { ok: false, message: "The full master workbook is not included in this version." };
    const dir = app.getPath("downloads");
    let dest = path.join(dir, "ZBOM-All-Master-Files.xlsx");
    let n = 1;
    while (fs.existsSync(dest)) { n += 1; dest = path.join(dir, `ZBOM-All-Master-Files (${n}).xlsx`); }
    await fsp.copyFile(source, dest);
    return { ok: true, message: `Downloaded: ${path.basename(dest)}`, path: dest };
  });
  ipcMain.handle("erp:clear-master-section", async (event, section) => {
    const gate = await masterSectionGate(event, section);
    if (!gate.ok) return gate;
    const result = await clearMasterSection(section);
    if (result && result.snapshot) {
      const moduleAccess = await effectiveModuleAccessForAccess(gate.access);
      result.snapshot = sanitizeSnapshotForAccess(result.snapshot, gate.access, moduleAccess);
    }
    return result;
  });
  ipcMain.handle("erp:upload-master-section", async (event, section, payload) => {
    const trialBlocked = trialGate();
    if (trialBlocked) return trialBlocked;
    const validityBlocked = await validityGate(event);
    if (validityBlocked) return validityBlocked;
    const gate = await masterSectionGate(event, section, payload);
    if (!gate.ok) return gate;
    const result = await uploadMasterSection(section, payload);
    if (result && result.snapshot) {
      const moduleAccess = await effectiveModuleAccessForAccess(gate.access);
      result.snapshot = sanitizeSnapshotForAccess(result.snapshot, gate.access, moduleAccess);
    }
    return result;
  });
  // Z Summary upload (1.0.25): the Dia Wise Summary module's own upload
  // for the Z Summary file (sheet "Mastar File", Boking MRP/TBC). The
  // parsed rows live in snapshot.zSummary (local offline cache, like the
  // other snapshot data) — the original file is never modified. The
  // native file dialog cannot be driven by CDP; the parser is covered by
  // test-z-summary-engine.mjs and the UI by test-desktop-z-summary.mjs
  // (seeded snapshot).
  ipcMain.handle("erp:upload-z-summary-file", async (event, payload) => {
    const trialBlocked = trialGate();
    if (trialBlocked) return trialBlocked;
    const validityBlocked = await validityGate(event);
    if (validityBlocked) return validityBlocked;
    const moduleDenied = await moduleAccessDenied(event, "diaWiseSummary", "upload", payload);
    if (moduleDenied) return moduleDenied;
    // Dia Wise Summary is grant-only (1.0.66): upload needs the Dia
    // grant (or Main Admin) on top of the master-control role.
    const viaMaster = payload && payload.viaMasterFileUpload && await hasMasterFileUpload(event);
    if (!viaMaster) {
      const grantDenied = await moduleGrantDenied(event, "diaWiseSummary");
      if (grantDenied) return grantDenied;
      const permission = await requireMasterControl(event);
      if (!permission.ok) return permission;
    }
    const chosen = await chooseMasterUploadFile("zSummary", payload, {
      title: "Select Z Summary File",
      properties: ["openFile"],
      filters: [{ name: "Excel files", extensions: ["xlsx", "xls"] }],
    }, parsedRowsPreview(readZSummaryWorkbook, "Z Summary"));
    if (chosen.result) return chosen.result;
    const source = chosen.source;
    let parsed;
    try {
      const workbook = XLSX.readFile(source, { cellDates: true, dense: true });
      parsed = readZSummaryWorkbook(workbook);
    } catch (error) {
      return { ok: false, message: `Could not read the file: ${error.message}` };
    }
    if (!parsed.ok) return { ok: false, message: parsed.message };
    const info = await fsp.stat(source);
    const snapshot = await loadCache();
    snapshot.zSummary = parsed.rows;
    snapshot.zSummaryMeta = {
      filename: path.basename(source),
      uploadedAt: new Date().toISOString(),
      rowCount: parsed.rows.length,
      hasBoking: parsed.meta.hasBoking,
    };
    snapshot.sources = snapshot.sources || {};
    snapshot.sources.zSummary = {
      filename: path.basename(source),
      size: info.size,
      modifiedAt: info.mtime.toISOString(),
    };
    snapshot.version = String(Date.now());
    snapshot.updatedAt = new Date().toISOString();
    await writeJsonAtomic(userFile("snapshot.json"), snapshot);
    cachedSnapshot = null;
    // Master propagation (1.0.100): Z Summary previously stayed on
    // this PC only. Publish to the office share + online so every
    // other user receives it within seconds.
    const localJson = userFile(path.join("master-files", "Z Summary.json"));
    await writeJsonAtomic(localJson, { rows: snapshot.zSummary, meta: snapshot.zSummaryMeta });
    const published = await publishSharedMasterFile("diaWiseSummary", localJson, {
      sourceFilename: path.basename(source),
    });
    const uploadAccess = await accessForEvent(event);
    const uploadModuleAccess = await effectiveModuleAccessForAccess(uploadAccess);
    return {
      ok: true,
      message: `Z Summary uploaded: ${path.basename(source)} (${parsed.rows.length.toLocaleString()} rows).`
        + (published.online?.ok
          ? " Published — all users receive it within seconds."
          : published.message ? ` ${published.message}` : " Published to office users."),
      snapshot: sanitizeSnapshotForAccess(snapshot, uploadAccess, uploadModuleAccess),
    };
  });
  ipcMain.handle("erp:upload-department-file", async (event, payload) => {
    const trialBlocked = trialGate();
    if (trialBlocked) return trialBlocked;
    const validityBlocked = await validityGate(event);
    if (validityBlocked) return validityBlocked;
    const authorization = await requirePermission(event, "upload");
    if (!authorization.ok) return authorization;
    const department = typeof payload === "string" ? payload : payload?.department;
    const fileSlot = typeof payload === "string" ? "Department File" : payload?.fileSlot;
    return uploadDepartmentFile(department, fileSlot, authorization.access);
  });
  ipcMain.handle("erp:manage-department", async (event, action) => {
    const access = await accessForEvent(event);
    if (!adminAuthorized(event, access)) return { ok: false, message: "Main Admin login is required." };
    return manageDepartment(action, access);
  });
  ipcMain.handle("erp:choose-profile-image", async (event) => {
    const access = await accessForEvent(event);
    return chooseProfileImage(access.username);
  });
  ipcMain.handle("erp:download-resource", async (event, resourceId) => {
    const trialBlocked = trialGate();
    if (trialBlocked) return trialBlocked;
    const validityBlocked = await validityGate(event);
    if (validityBlocked) return validityBlocked;
    const moduleDenied = await moduleAccessDenied(event, "codeRequirement");
    if (moduleDenied) return moduleDenied;
    return downloadBundledResource(resourceId);
  });
  ipcMain.handle("erp:get-zkng-state", async (event) => {
    const moduleDenied = await moduleAccessDenied(event, "zkngMaterialUpload");
    if (moduleDenied) return moduleDenied;
    const access = await accessForEvent(event);
    const targetDir = userFile("zkng");
    const sessionFile = path.join(targetDir, "session.json");
    const session = await readJson(sessionFile, {});
    const readyFileExists = session.materialReadyFile ? fs.existsSync(path.join(targetDir, session.materialReadyFile)) : false;
    const materialReady = Boolean(session.materialReady || readyFileExists);
    return {
      masterReady: true,
      zkngMasterReady: true,
      zkngMasterFile: session.masterFile || "ZKNG Master.xlsx",
      zkngMasterUpdatedAt: session.masterUpdatedAt || null,
      canManageMaster: hasPermission(access, "system_control"),
      canImport: ["master_user", "admin", "main_admin"].includes(access.role),
      materialFile: session.materialFile || null,
      generatedAt: session.generatedAt || null,
      importedRows: session.importedRows || 0,
      matchedRows: session.matchedRows || 0,
      unmatchedRows: session.unmatchedRows || 0,
      materialReadyFile: session.materialReadyFile || null,
      materialReady: materialReady,
      ready: materialReady,
    };
  });
  ipcMain.handle("erp:upload-zkng-master", async (event, payload) => {
    const trialBlocked = trialGate();
    if (trialBlocked) return trialBlocked;
    const validityBlocked = await validityGate(event);
    if (validityBlocked) return validityBlocked;
    const moduleDenied = await moduleAccessDenied(event, "zkngMaterialUpload", "upload", payload);
    if (moduleDenied) return moduleDenied;
    const access = await accessForEvent(event);
    if (!["master_user", "admin", "main_admin"].includes(access.role)
        && !(payload && payload.viaMasterFileUpload && await hasMasterFileUpload(event))) return { ok: false, message: "Access Restricted. Please log in as Master User or Admin to access this module." };
    const chosen = await chooseMasterUploadFile("zkng", payload, {
      title: "Select ZKNG Master File",
      properties: ["openFile"],
      filters: [{ name: "Excel files", extensions: ["xlsx", "xls"] }],
    }, (src) => validateMasterWorkbook(src, "zkng"))
    if (chosen.result) return chosen.result;
    const validMaster = validateMasterWorkbook(chosen.source, "zkng");
    if (!validMaster.ok) return validMaster;
    const source = chosen.source;
    const destination = userFile(path.join("zkng", "ZKNG Master.xlsx"));
    await fsp.mkdir(path.dirname(destination), { recursive: true });
    await fsp.copyFile(source, destination);
    const published = await publishSharedMasterFile("zkngMaterialUpload", destination);
    const sessionFile = userFile(path.join("zkng", "session.json"));
    const previous = await readJson(sessionFile, {});
    const next = { ...previous, masterFile: path.basename(source), masterUpdatedAt: new Date().toISOString() };
    await writeJsonAtomic(sessionFile, next);
    return { ok: published.ok, message: published.ok ? `ZKNG Master replaced and published to all users: ${path.basename(source)}${onlinePublishNote(published)}` : published.message, state: { ...next, masterReady: true, zkngMasterReady: true, canManageMaster: true, canImport: true, ready: Boolean(next.ready), materialReady: Boolean(next.materialReady) } };
  });
  ipcMain.handle("erp:import-zkng-material", async (event) => {
    const trialBlocked = trialGate();
    if (trialBlocked) return trialBlocked;
    const validityBlocked = await validityGate(event);
    if (validityBlocked) return validityBlocked;
    const moduleDenied = await moduleAccessDenied(event, "zkngMaterialUpload");
    if (moduleDenied) return moduleDenied;
    const authorization = await requireSecuredProcessor(event);
    if (!authorization.ok) return authorization;
    const access = authorization.access;
    const result = await dialog.showOpenDialog(mainWindow, {
      title: "Select Material Code File for ZKNG",
      properties: ["openFile"],
      filters: [{ name: "Excel/CSV files", extensions: ["xlsx", "xls", "csv"] }],
    });
    if (result.canceled || !result.filePaths.length) return { ok: false, canceled: true };
    const source = result.filePaths[0];
    const matRows = readWorkbook(source);
    if (!Array.isArray(matRows) || !matRows.length) {
      return { ok: false, message: "No valid rows were found in the selected Material Code file." };
    }

    const dateStr = formatDDMMYYYY(new Date());
    const targetDir = userFile("zkng");
    await fsp.mkdir(targetDir, { recursive: true });
    const customMaster = path.join(targetDir, "ZKNG Master.xlsx");
    const builtInMaster = path.join(__dirname, "seed-data", "ZKNG Material Upload File.xlsx");
    const templatePath = fs.existsSync(customMaster) ? customMaster : (fs.existsSync(builtInMaster) ? builtInMaster : path.join(__dirname, "seed-data", "ZKNG Master.xlsx"));
    if (!fs.existsSync(templatePath)) {
      return { ok: false, message: "ZKNG master template is not available. Please upload ZKNG Material Upload File.xlsx first." };
    }
    const matXlsxName = `ZKNG Material Upload File - Ready-${dateStr}.xlsx`;
    const fullMatPath = path.join(targetDir, matXlsxName);
    const generated = await generateZkngReadyWorkbook(templatePath, matRows, fullMatPath);

    const sessionFile = path.join(targetDir, "session.json");
    const nextState = {
      masterReady: true,
      zkngMasterReady: true,
      canManageMaster: hasPermission(access, "system_control"),
      canImport: true,
      materialFile: path.basename(source),
      generatedAt: new Date().toISOString(),
      importedRows: generated.rowCount,
      matchedRows: generated.rowCount,
      unmatchedRows: 0,
      materialReadyFile: matXlsxName,
      materialReady: true,
      ready: true,
    };
    await writeJsonAtomic(sessionFile, nextState);
    return { ok: true, message: `Processing completed: ${generated.rowCount} rows added to the ZKNG Material Upload Ready file.`, state: nextState };
  });
  ipcMain.handle("erp:download-zkng-ready", async (event, includeRouting = false) => {
    const trialBlocked = trialGate();
    if (trialBlocked) return trialBlocked;
    const validityBlocked = await validityGate(event);
    if (validityBlocked) return validityBlocked;
    const moduleDenied = await moduleAccessDenied(event, "zkngMaterialUpload");
    if (moduleDenied) return moduleDenied;
    const authorization = await requireSecuredProcessor(event);
    if (!authorization.ok) return authorization;
    const targetDir = userFile("zkng");
    const session = await readJson(path.join(targetDir, "session.json"), {});
    if (!session.materialReady || !session.materialReadyFile) {
      return { ok: false, message: "No ready ZKNG Material Upload file available." };
    }
    const downloadsFolder = app.getPath("downloads");
    const srcPath = path.join(targetDir, session.materialReadyFile);
    if (!fs.existsSync(srcPath)) return { ok: false, message: "ZKNG Material Upload file not found." };

    const now = new Date();
    const day = String(now.getDate()).padStart(2, "0");
    const month = String(now.getMonth() + 1).padStart(2, "0");
    const year = now.getFullYear();
    const dateStr = `${day}.${month}.${year}`;

    const baseName = `ZKNG Material Upload File - Ready-${dateStr}`;
    let copyNumber = 0;
    let destFileName;
    let destPath;
    do {
      destFileName = `${baseName}${copyNumber ? `-${copyNumber}` : ""}.xlsx`;
      destPath = path.join(downloadsFolder, destFileName);
      copyNumber += 1;
    } while (fs.existsSync(destPath));

    await fsp.copyFile(srcPath, destPath);
    return {
      ok: true,
      path: destPath,
      paths: [destPath],
      message: `ZKNG Material Upload File downloaded: ${destFileName}`,
    };
  });
  ipcMain.handle("erp:get-lsmw-bom-state", async (event) => {
    const moduleDenied = await moduleAccessDenied(event, "lsmwBomUpload");
    if (moduleDenied) return moduleDenied;
    const access = await accessForEvent(event);
    const sessionFile = userFile(path.join("lsmw-bom", "session.json"));
    const session = await readJson(sessionFile, {});
    return {
      masterReady: true,
      masterFile: session.masterFile || "LSMW BOM Upload Master File.xlsx",
      masterUpdatedAt: session.masterUpdatedAt || null,
      canManageMaster: hasPermission(access, "system_control"),
      canImport: ["master_user", "admin", "main_admin"].includes(access.role),
      materialFile: session.materialFile || null,
      generatedAt: session.generatedAt || null,
      importedRows: session.importedRows || 0,
      headerRowsCount: session.headerRowsCount || 0,
      itemRowsCount: session.itemRowsCount || 0,
      generatedFiles: session.generatedFiles || [],
      ready: Boolean(session.ready),
    };
  });
  ipcMain.handle("erp:upload-lsmw-bom-master", async (event, payload) => {
    const trialBlocked = trialGate();
    if (trialBlocked) return trialBlocked;
    const validityBlocked = await validityGate(event);
    if (validityBlocked) return validityBlocked;
    const moduleDenied = await moduleAccessDenied(event, "lsmwBomUpload", "upload", payload);
    if (moduleDenied) return moduleDenied;
    const access = await accessForEvent(event);
    if (!["master_user", "admin", "main_admin"].includes(access.role)
        && !(payload && payload.viaMasterFileUpload && await hasMasterFileUpload(event))) return { ok: false, message: "Access Restricted. Please log in as Master User or Admin to access this module." };
    const chosen = await chooseMasterUploadFile("lsmwBom", payload, {
      title: "Select LSMW BOM Master File",
      properties: ["openFile"],
      filters: [{ name: "Excel files", extensions: ["xlsx", "xls"] }],
    }, (src) => validateMasterWorkbook(src, "lsmwBom"))
    if (chosen.result) return chosen.result;
    const validMaster = validateMasterWorkbook(chosen.source, "lsmwBom");
    if (!validMaster.ok) return validMaster;
    const source = chosen.source;
    const destination = userFile(path.join("lsmw-bom", "LSMW BOM Upload Master File.xlsx"));
    await fsp.mkdir(path.dirname(destination), { recursive: true });
    await fsp.copyFile(source, destination);
    const published = await publishSharedMasterFile("lsmwBomUpload", destination);
    const sessionFile = userFile(path.join("lsmw-bom", "session.json"));
    const previous = await readJson(sessionFile, {});
    const next = { ...previous, masterFile: path.basename(source), masterUpdatedAt: new Date().toISOString() };
    await writeJsonAtomic(sessionFile, next);
    return { ok: published.ok, message: published.ok ? `LSMW BOM Master replaced and published to all users: ${path.basename(source)}${onlinePublishNote(published)}` : published.message, state: { ...next, masterReady: true, canManageMaster: true, canImport: true, ready: Boolean(next.ready) } };
  });
  ipcMain.handle("erp:import-lsmw-bom-material", async (event) => {
    const trialBlocked = trialGate();
    if (trialBlocked) return trialBlocked;
    const validityBlocked = await validityGate(event);
    if (validityBlocked) return validityBlocked;
    const moduleDenied = await moduleAccessDenied(event, "lsmwBomUpload");
    if (moduleDenied) return moduleDenied;
    const authorization = await requireSecuredProcessor(event);
    if (!authorization.ok) return authorization;
    const access = authorization.access;
    const result = await dialog.showOpenDialog(mainWindow, {
      title: "Select Material Code File for LSMW BOM",
      properties: ["openFile"],
      filters: [{ name: "Excel/CSV files", extensions: ["xlsx", "xls", "csv"] }],
    });
    if (result.canceled || !result.filePaths.length) return { ok: false, canceled: true };
    const source = result.filePaths[0];
    const matRows = readWorkbook(source);
    if (!Array.isArray(matRows) || !matRows.length) {
      return { ok: false, message: "No valid rows were found in the selected Material Code file." };
    }

    const now = new Date();
    const day = String(now.getDate()).padStart(2, "0");
    const month = String(now.getMonth() + 1).padStart(2, "0");
    const year = now.getFullYear();
    const dateStr = `${day}.${month}.${year}`;

    const codeAliases = ["MATERIAL CODE", "Material Code", "Material Number", "MATERIAL NUMBER", "Material", "MATNR", "GREY MATERIAL", "Grey Material", "Fabric Code", "FABRIC CODE", "CODE", "Code", "ITEM CODE", "Item Code", "MATERIAL"];
    const yarnAliases = ["YARN CODE", "Yarn Code", "BOM component", "BOM Component", "Yarn", "YARN", "YARN COUNT", "Yarn Count", "COMPONENT", "Component"];
    const qtyAliases = ["YARN %", "Yarn %", "Quantity", "QUANTITY", "QTY", "Qty", "PERCENT", "Percent", "%"];

    function getRowMaterialCode(r) {
      const found = String(sourceMaterialValue(r, codeAliases)).trim();
      if (found) return found;
      const values = Object.values(r || {});
      for (const val of values) {
        const text = String(val || "").trim();
        if (text && text.toLowerCase() !== "null" && text.toLowerCase() !== "undefined") return text;
      }
      return "";
    }

    const lsmwMasterPath = userFile(path.join("lsmw-bom", "LSMW BOM Upload Master File.xlsx"));
    const lsmwSeedPath = path.join(__dirname, "seed-data", "LSMW BOM Upload Master File.xlsx");
    const lsmwConfig = fs.existsSync(lsmwMasterPath)
      ? lsmwConfigFromGrid(workbookGrid(lsmwMasterPath).grid)
      : fs.existsSync(lsmwSeedPath)
        ? lsmwConfigFromGrid(workbookGrid(lsmwSeedPath).grid)
        : lsmwConfigFromGrid(null);
    const uniqueHeaderMap = new Map();
    matRows.forEach((r) => {
      const code = getRowMaterialCode(r);
      if (!code) return;
      if (!uniqueHeaderMap.has(code)) {
        const fabType = String(sourceMaterialValue(r, ["FABRIC TYPE", "Fabric Type"])).trim().toUpperCase();
        const materialGroup = Number(String(sourceMaterialValue(r, ["MATERIAL GROUP", "GROUP", "Material Group", "MATKL"])).trim());
        uniqueHeaderMap.set(code, {
          "Material Number": isNaN(Number(code)) ? code : Number(code),
          Plant: lsmwConfig.headerPlant,
          "BOM Usage": lsmwConfig.bomUsage,
          "BOM status": lsmwConfig.bomStatus,
          "Base quantity": lsmwBaseQuantity(fabType, materialGroup),
          "Valid-From Date": lsmwConfig.validFromDate,
        });
      }
    });
    const headerRows = Array.from(uniqueHeaderMap.values());

    const itemRows = matRows.map((r) => {
      const code = getRowMaterialCode(r);
      const yarnCode = String(sourceMaterialValue(r, yarnAliases)).trim();
      const quantityText = String(sourceMaterialValue(r, qtyAliases)).trim();
      const parsedQuantity = Number(quantityText.replace(/,/g, ""));
      const quantity = quantityText === "" ? "" : Number.isFinite(parsedQuantity) ? parsedQuantity : quantityText;
      if (!code) return null;
      return {
        "Material Number": code,
        Plant: lsmwConfig.itemPlant,
        " BOM component": yarnCode,
        "BOM Item Text (Line 1)": lsmwConfig.itemText,
        " Quantity": quantity,
        " Unit": lsmwConfig.unit,
        " Item category": lsmwConfig.itemCategory,
        " Scrap Percent": lsmwConfig.scrapPercent,
      };
    }).filter(Boolean);

    const targetDir = userFile("lsmw-bom");
    await fsp.mkdir(targetDir, { recursive: true });

    const headXlsxName = `Header_BOM-${dateStr}.xlsx`;
    const headTxtName = `Header_BOM-${dateStr}.txt`;
    const itemXlsxName = `Item_BOM-${dateStr}.xlsx`;
    const itemTxtName = `Item_BOM-${dateStr}.txt`;

    // 1. Header_BOM.xlsx — same column order and display format as the approved reference.
    const headHeaders = ["Material Number", "Plant", "BOM Usage", "BOM status", "Base quantity", "Valid-From Date", "", "", ""];
    const headMatrix = [headHeaders, ...headerRows.map((r) => [
      r["Material Number"], r.Plant, r["BOM Usage"], r["BOM status"], r["Base quantity"], r["Valid-From Date"], "", "", "",
    ])];
    const headSheet = XLSX.utils.aoa_to_sheet(headMatrix);
    headSheet["!cols"] = [{ wch: 14 }, { wch: 9 }, { wch: 11 }, { wch: 11 }, { wch: 14 }, { wch: 15 }, { wch: 9 }, { wch: 9 }, { wch: 9 }];
    headSheet["!autofilter"] = { ref: `A1:F${headerRows.length + 1}` };
    for (let row = 2; row <= headerRows.length + 1; row += 1) headSheet[`E${row}`].z = "0.000";
    const headWb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(headWb, headSheet, "Sheet1");
    XLSX.writeFile(headWb, path.join(targetDir, headXlsxName));

    // 2. Header_BOM.txt
    const headTxtLines = [`${headHeaders.slice(0, 6).join("\t")}\t\t\t`];
    headerRows.forEach((r) => {
      const bq = Number(r["Base quantity"]).toFixed(3);
      headTxtLines.push(`${[r["Material Number"], r.Plant, r["BOM Usage"], r["BOM status"], bq, r["Valid-From Date"]].join("\t")}\t\t\t`);
    });
    await fsp.writeFile(path.join(targetDir, headTxtName), `${headTxtLines.join("\r\n")}\r\n`, "utf8");

    // 3. Item_BOM.xlsx
    const itemHeaders = ["Material Number", "Plant", " BOM component", "BOM Item Text (Line 1)", " Quantity", " Unit", " Item category", " Scrap Percent"];
    const itemMatrix = [itemHeaders, ...itemRows.map((r) => [
      r["Material Number"], r.Plant, r[" BOM component"], r["BOM Item Text (Line 1)"], r[" Quantity"], r[" Unit"], r[" Item category"], r[" Scrap Percent"],
    ])];
    const itemSheet = XLSX.utils.aoa_to_sheet(itemMatrix);
    itemSheet["!cols"] = [{ wch: 14 }, { wch: 13 }, { wch: 16 }, { wch: 19 }, { wch: 15 }, { wch: 11 }, { wch: 16 }, { wch: 14 }];
    itemSheet["!autofilter"] = { ref: `A1:H${itemRows.length + 1}` };
    for (let row = 2; row <= itemRows.length + 1; row += 1) {
      if (itemSheet[`E${row}`]?.t === "n") itemSheet[`E${row}`].z = "0.000";
    }
    const itemWb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(itemWb, itemSheet, "Sheet1");
    XLSX.writeFile(itemWb, path.join(targetDir, itemXlsxName));

    // 4. Item_BOM.txt
    const itemTxtLines = [itemHeaders.join("\t")];
    itemRows.forEach((r) => {
      const quantity = typeof r[" Quantity"] === "number" ? r[" Quantity"].toFixed(3) : r[" Quantity"];
      itemTxtLines.push([r["Material Number"], r.Plant, r[" BOM component"], r["BOM Item Text (Line 1)"], quantity, r[" Unit"], r[" Item category"], r[" Scrap Percent"]].join("\t"));
    });
    await fsp.writeFile(path.join(targetDir, itemTxtName), `${itemTxtLines.join("\r\n")}\r\n`, "utf8");

    const sessionFile = path.join(targetDir, "session.json");
    const nextState = {
      masterReady: true,
      canManageMaster: hasPermission(access, "system_control"),
      canImport: true,
      materialFile: path.basename(source),
      generatedAt: new Date().toISOString(),
      importedRows: matRows.length,
      headerRowsCount: headerRows.length,
      itemRowsCount: itemRows.length,
      generatedFiles: [headXlsxName, headTxtName, itemXlsxName, itemTxtName],
      ready: true,
    };
    await writeJsonAtomic(sessionFile, nextState);
    return { ok: true, message: `LSMW BOM processing complete: Generated 4 ready files (${headerRows.length} Header & ${itemRows.length} Item rows).`, state: nextState };
  });
  ipcMain.handle("erp:download-lsmw-bom-ready", async (event, fileType = "all") => {
    const trialBlocked = trialGate();
    if (trialBlocked) return trialBlocked;
    const validityBlocked = await validityGate(event);
    if (validityBlocked) return validityBlocked;
    const moduleDenied = await moduleAccessDenied(event, "lsmwBomUpload");
    if (moduleDenied) return moduleDenied;
    const authorization = await requireSecuredProcessor(event);
    if (!authorization.ok) return authorization;
    const targetDir = userFile("lsmw-bom");
    const session = await readJson(path.join(targetDir, "session.json"), {});
    if (!session.ready || !Array.isArray(session.generatedFiles) || !session.generatedFiles.length) {
      return { ok: false, message: "No ready LSMW BOM files available." };
    }
    const downloadsFolder = app.getPath("downloads");
    await fsp.mkdir(downloadsFolder, { recursive: true });
    let outputFolder = downloadsFolder;
    if (fileType === "all") {
      const now = new Date();
      const dateStr = `${String(now.getDate()).padStart(2, "0")}.${String(now.getMonth() + 1).padStart(2, "0")}.${now.getFullYear()}`;
      const baseFolderName = `BOM Ready File-${dateStr}`;
      outputFolder = path.join(downloadsFolder, baseFolderName);
      let folderNumber = 1;
      while (fs.existsSync(outputFolder)) {
        outputFolder = path.join(downloadsFolder, `${baseFolderName}-${folderNumber}`);
        folderNumber += 1;
      }
      await fsp.mkdir(outputFolder, { recursive: true });
    }
    const copiedFiles = [];
    for (const fileName of session.generatedFiles) {
      if (fileType !== "all") {
        const expected = fileType.toLowerCase();
        const extension = path.extname(expected);
        const stem = path.basename(expected, extension);
        if (!fileName.toLowerCase().startsWith(`${stem}-`) || path.extname(fileName).toLowerCase() !== extension) continue;
      }
      const srcPath = path.join(targetDir, fileName);
      const parsed = path.parse(fileName);
      let destPath = path.join(outputFolder, fileName);
      let copyNumber = 1;
      while (fs.existsSync(destPath)) {
        destPath = path.join(outputFolder, `${parsed.name}-${copyNumber}${parsed.ext}`);
        copyNumber += 1;
      }
      if (fs.existsSync(srcPath)) {
        await fsp.copyFile(srcPath, destPath);
        copiedFiles.push(destPath);
      }
    }
    if (!copiedFiles.length) return { ok: false, message: "Requested LSMW BOM file not found." };
    return {
      ok: true,
      path: fileType === "all" ? outputFolder : copiedFiles[0],
      paths: copiedFiles,
      message: fileType === "all"
        ? `Downloaded all 4 LSMW BOM files to ${path.basename(outputFolder)}.`
        : `Downloaded ${path.basename(copiedFiles[0])} to Downloads.`,
    };
  });
  ipcMain.handle("erp:clear-lsmw-bom-session", async (event) => {
    const moduleDenied = await moduleAccessDenied(event, "lsmwBomUpload");
    if (moduleDenied) return moduleDenied;
    const authorization = await requireSecuredProcessor(event);
    if (!authorization.ok) return authorization;
    const access = await accessForEvent(event);
    const sessionFile = userFile(path.join("lsmw-bom", "session.json"));
    const previous = await readJson(sessionFile, {});
    const targetDir = userFile("lsmw-bom");
    for (const fileName of previous.generatedFiles || []) {
      const safeName = path.basename(String(fileName));
      if (safeName === fileName) {
        try { await fsp.unlink(path.join(targetDir, safeName)); } catch {}
      }
    }
    const nextState = {
      masterReady: true,
      canManageMaster: hasPermission(access, "system_control"),
      canImport: true,
      materialFile: null,
      generatedAt: null,
      importedRows: 0,
      headerRowsCount: 0,
      itemRowsCount: 0,
      generatedFiles: [],
      ready: false,
    };
    await writeJsonAtomic(sessionFile, nextState);
    return { ok: true, message: "LSMW BOM session cleared.", state: nextState };
  });

  // ---- BOM Check v2: check a BOM file against the Yarn master + Fabric Material Code master ----
  // Replaces v1 (LSMW structural checks). Rules are the proven ones in
  // bom-check-v2-design.md §1 — do not invent others. SOLID DYED matches on
  // Yarn Count / Fibre / Treatment only (color ignored); YARN DYED also
  // matches on Color. BOM Component description is checked against the yarn
  // master's SAP Material Description (rule 7, corrected 2026-12-01).
  // Base quantity / Quantity are informational only and never validated.
  function normBomText(value) {
    return String(value ?? "").toUpperCase().replace(/[\s.\-]/g, "");
  }

  function splitPlusRespectingParens(value) {
    const parts = [];
    let depth = 0;
    let current = "";
    for (const ch of String(value ?? "")) {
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
  const BOM_CHECK_V2_SPEC_NOTE = /\(\s*\d+\s*PLY\s*\)|\([^()]*\b(?:FITTER|FEEDER)\b[^()]*\)/gi;
  function extractYarnSpecs(kValue) {
    const seen = new Set();
    const out = [];
    for (const part of splitPlusRespectingParens(kValue)) {
      const cleaned = part.replace(BOM_CHECK_V2_SPEC_NOTE, "").trim();
      if (!cleaned) continue;
      const key = normBomText(cleaned);
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(cleaned);
    }
    return out;
  }

  const BOM_CHECK_V2_TREATMENT_MAP = { "Y/S": "SINGING", "Y/SINGING": "SINGING", SINGING: "SINGING", MER: "MER", "D/M": "D/M", "F/S": "F/S" };
  function bomCheckV2TreatmentTokens(value) {
    return String(value ?? "").split("+").map((token) => {
      const key = token.trim().toUpperCase().replace(/[\s.\-]/g, "");
      return BOM_CHECK_V2_TREATMENT_MAP[key] || key;
    }).filter(Boolean);
  }

  const BOM_CHECK_V2_REASON_ORDER = [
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
    const set = new Set(reasons);
    return BOM_CHECK_V2_REASON_ORDER.filter((reason) => set.has(reason));
  }

  const BOM_CHECK_V2_HEADER_ALIASES = {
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
    const n = parseInt(String(value).trim(), 10);
    return Number.isFinite(n) ? n : null;
  }

  // Header-name based column detection (never position-based). Returns the
  // parsed rows with their original sheet row numbers; values are trimmed
  // strings for matching — the output report is rebuilt from the stored
  // file copy, so original numbers/dates are never re-typed here.
  function parseBomCheckV2Grid(aoa) {
    let headerIdx = -1;
    for (let i = 0; i < Math.min(5, aoa.length); i += 1) {
      const cells = (aoa[i] || []).map((c) => normalizedMaterialHeader(c));
      if (cells.some((c) => BOM_CHECK_V2_HEADER_ALIASES.material.includes(c))) { headerIdx = i; break; }
    }
    if (headerIdx < 0) return { ok: false, message: "Material column not found in the BOM file. The file needs a Material (or Material Code / Material Number) column." };
    const headers = (aoa[headerIdx] || []).map((c) => String(c ?? "").trim());
    const normed = headers.map((h) => normalizedMaterialHeader(h));
    const findIdx = (aliases, from = 0) => {
      for (let i = from; i < normed.length; i += 1) if (aliases.includes(normed[i])) return i;
      return -1;
    };
    const materialIdx = findIdx(BOM_CHECK_V2_HEADER_ALIASES.material);
    const componentIdx = findIdx(BOM_CHECK_V2_HEADER_ALIASES.component);
    const itemIdx = findIdx(BOM_CHECK_V2_HEADER_ALIASES.item);
    const descIdxs = [];
    for (let i = 0; i < normed.length; i += 1) {
      if (BOM_CHECK_V2_HEADER_ALIASES.materialDesc.includes(normed[i])) descIdxs.push(i);
    }
    let materialDescIdx = -1;
    let componentDescIdx = -1;
    for (const di of descIdxs) {
      if (materialIdx >= 0 && di > materialIdx && (componentIdx < 0 || di < componentIdx) && materialDescIdx < 0) materialDescIdx = di;
      else if (componentIdx >= 0 && di > componentIdx && componentDescIdx < 0) componentDescIdx = di;
    }
    if (materialDescIdx < 0 && descIdxs.length === 1 && materialIdx >= 0 && descIdxs[0] !== materialIdx) materialDescIdx = descIdxs[0];
    const rows = [];
    for (let r = headerIdx + 1; r < aoa.length; r += 1) {
      const gridRow = aoa[r] || [];
      const cell = (idx) => (idx >= 0 && idx < gridRow.length ? gridRow[idx] : "");
      rows.push({
        sheetRow: r + 1,
        material: String(cell(materialIdx) ?? "").trim(),
        materialDesc: materialDescIdx >= 0 ? String(cell(materialDescIdx) ?? "").trim() : "",
        component: componentIdx >= 0 ? String(cell(componentIdx) ?? "").trim() : "",
        componentDesc: componentDescIdx >= 0 ? String(cell(componentDescIdx) ?? "").trim() : "",
        item: itemIdx >= 0 ? String(cell(itemIdx) ?? "").trim() : "",
        itemNum: itemIdx >= 0 ? bomCheckV2ItemNum(cell(itemIdx)) : null,
      });
    }
    return {
      ok: true,
      headerRow: headerIdx + 1,
      headers,
      hasComponentCol: componentIdx >= 0,
      hasMaterialDescCol: materialDescIdx >= 0,
      hasComponentDescCol: componentDescIdx >= 0,
      rows,
    };
  }

  const BOM_CHECK_V2_YARN_REQUIRED = [
    { key: "FABRICTYPE", label: "FABRIC TYPE" },
    { key: "BOMCOMPONENT", label: "BOM COMPONENT" },
    { key: "YARNCOUNT", label: "YARN COUNT" },
    { key: "FIBRETYPE", label: "FIBRE TYPE" },
    { key: "SPECIALTREATMENT", label: "SPECIAL TREATMENT" },
    { key: "BOMCOLOR", label: "BOM COLOR" },
  ];

  function parseBomCheckV2YarnGrid(aoa) {
    let headerIdx = -1;
    for (let i = 0; i < Math.min(5, aoa.length); i += 1) {
      if ((aoa[i] || []).some((c) => normalizedMaterialHeader(c) === "BOMCOMPONENT")) { headerIdx = i; break; }
    }
    if (headerIdx < 0) return { ok: false, message: "BOM COMPONENT header not found in the Yarn master file." };
    const headers = (aoa[headerIdx] || []).map((c) => String(c ?? "").trim());
    const normed = headers.map((h) => normalizedMaterialHeader(h));
    const idx = {};
    for (const req of [...BOM_CHECK_V2_YARN_REQUIRED, { key: "SAPMATERIALDESCRIPTION", label: "SAP Material Description" }]) {
      const i = normed.indexOf(req.key);
      if (i >= 0) idx[req.key] = i;
    }
    const missing = BOM_CHECK_V2_YARN_REQUIRED.filter((req) => !(req.key in idx));
    if (missing.length) {
      return { ok: false, message: `Yarn master file is missing required column(s): ${missing.map((m) => m.label).join(", ")}` };
    }
    const byComponent = new Map();
    let rows = 0;
    let duplicates = 0;
    for (let r = headerIdx + 1; r < aoa.length; r += 1) {
      const gridRow = aoa[r] || [];
      const component = String(gridRow[idx.BOMCOMPONENT] ?? "").trim();
      if (!component) continue;
      rows += 1;
      const key = normBomText(component);
      if (byComponent.has(key)) { duplicates += 1; continue; }
      byComponent.set(key, {
        fabricType: String(gridRow[idx.FABRICTYPE] ?? "").trim(),
        component,
        count: String(gridRow[idx.YARNCOUNT] ?? "").trim(),
        fibre: String(gridRow[idx.FIBRETYPE] ?? "").trim(),
        treatment: String(gridRow[idx.SPECIALTREATMENT] ?? "").trim(),
        color: String(gridRow[idx.BOMCOLOR] ?? "").trim(),
        sapDesc: idx.SAPMATERIALDESCRIPTION !== undefined ? String(gridRow[idx.SAPMATERIALDESCRIPTION] ?? "").trim() : "",
      });
    }
    if (!rows) return { ok: false, message: "Yarn master file has no data rows (no BOM COMPONENT values found)." };
    return { ok: true, headerRow: headerIdx + 1, headers, byComponent, rows, components: byComponent.size, duplicates };
  }

  function buildBomCheckV2FabricMap(fabricRows) {
    const map = new Map();
    for (const row of fabricRows || []) {
      const number = String(row["Material Number"] ?? "").trim();
      if (!number) continue;
      const key = normBomText(number);
      if (!map.has(key)) map.set(key, row);
    }
    return map;
  }

  function runBomCheckV2OnRows(parsedBom, fabricByMaterial, yarnByComponent) {
    const results = [];
    let checked = 0;
    let ok = 0;
    let notOk = 0;
    let skipped = 0;
    const groups = new Map();
    for (const row of parsedBom.rows) {
      if (!row.material) { skipped += 1; results.push({ ...row, fabricK: "", fabricFibre: "", fabricTreatment: "", fabricColor: "", status: "", comment: "Skipped — no Material Code", reasons: [] }); continue; }
      if (!groups.has(row.material)) groups.set(row.material, []);
      groups.get(row.material).push(row);
    }
    for (const [material, groupRows] of groups) {
      const fabricRow = fabricByMaterial.get(normBomText(material));
      const fabricType = fabricRow ? String(fabricRow["FABRIC TYPE"] ?? "").trim().toUpperCase() : "";
      const fabricK = fabricRow ? String(fabricRow["YARN COUNT & PROCESS-1"] ?? "").trim() : "";
      const fabricFibre = fabricRow ? String(fabricRow["FIBRE TYPE"] ?? "").trim() : "";
      const fabricTreatment = fabricRow ? String(fabricRow["SPECIAL TREATMENT"] ?? "").trim() : "";
      const fabricColor = fabricRow ? String(fabricRow["COLOR CODE / COLOR"] ?? "").trim() : "";
      const fabricDesc = fabricRow ? String(fabricRow["DESCRIPTION"] ?? "").trim() : "";
      const specs = fabricRow ? extractYarnSpecs(fabricK) : [];
      // Item order is the true yarn order (Item 10 -> 1st K spec, 20 -> 2nd,
      // 30 -> 3rd). BOM files do not always list rows in Item order — e.g.
      // bom_3.12.26.xlsx lists material 1400000000 as Item 20, 10, 30, so
      // file-order mapping flagged the first two rows "Yarn Count Not
      // Matched" even though the yarns are correct. Sort each material
      // group by Item before the positional mapping. Rows without a numeric
      // Item keep file order after the numbered rows; files with no Item
      // column behave exactly as before (file order). The report itself
      // stays in file order (results are re-sorted by sheetRow below).
      groupRows.sort((a, b) => {
        const an = a.itemNum, bn = b.itemNum;
        if (an != null && bn != null) return an - bn;
        if (an != null) return -1;
        if (bn != null) return 1;
        return 0;
      });
      const fabricDataBlank = Boolean(fabricRow) && !fabricK && !fabricFibre && !fabricTreatment && !fabricColor;
      const pushResult = (row, status, comment, reasons) => {
        results.push({ ...row, fabricK, fabricFibre, fabricTreatment, fabricColor, status, comment, reasons });
      };
      let position = 0;
      // K specs already claimed by an earlier row (by count, not by
      // position): a yarn matched to any unused spec is right, however
      // jumbled the Item order is.
      const usedSpecs = new Set();
      for (const row of groupRows) {
        checked += 1;
        const reasons = [];
        if (!fabricRow) {
          reasons.push("Material Code Not Found", "Not Found in Fabric Material Code Master File");
          const ordered = orderBomCheckV2Reasons(reasons);
          pushResult(row, "NOT OK", ordered.join("; "), ordered);
          notOk += 1;
          continue;
        }
        if (parsedBom.hasMaterialDescCol && row.materialDesc && fabricDesc && normBomText(row.materialDesc) !== normBomText(fabricDesc)) {
          reasons.push("Material Description Not Matched");
        }
        if (fabricDataBlank) {
          reasons.push("Required Master Data Missing");
          const ordered = orderBomCheckV2Reasons(reasons);
          pushResult(row, "NOT OK", ordered.join("; "), ordered);
          notOk += 1;
          continue;
        }
        if (!row.component) {
          const ordered = orderBomCheckV2Reasons(reasons);
          pushResult(row, ordered.length ? "NOT OK" : "OK", ordered.length ? ordered.join("; ") : "Matched", ordered);
          if (ordered.length) notOk += 1; else ok += 1;
          continue;
        }
        const pos = position;
        position += 1;
        const yarnRow = yarnByComponent.get(normBomText(row.component));
        if (!yarnRow) {
          reasons.push("Yarn Combination Not Found", "Not Found in Yarn Master File");
          const ordered = orderBomCheckV2Reasons(reasons);
          pushResult(row, "NOT OK", ordered.join("; "), ordered);
          notOk += 1;
          continue;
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
          const countKey = normBomText(yarnRow.count);
          let countMatched = false;
          if (pos < specs.length && !usedSpecs.has(pos) && normBomText(specs[pos]) === countKey) {
            usedSpecs.add(pos);
            countMatched = true;
          } else {
            for (let j = 0; j < specs.length; j += 1) {
              if (!usedSpecs.has(j) && normBomText(specs[j]) === countKey) {
                usedSpecs.add(j);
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
          const required = bomCheckV2TreatmentTokens(yarnRow.treatment).filter((t) => ["MER", "SINGING", "D/M"].includes(t));
          const fabricTokens = new Set(bomCheckV2TreatmentTokens(fabricTreatment));
          if (required.some((t) => !fabricTokens.has(t))) reasons.push("Special Treatment Not Matched");
          if (yarnRow.color) {
            const colorParts = splitPlusRespectingParens(fabricColor).map((p) => normBomText(p.trim())).filter(Boolean);
            if (!colorParts.includes(normBomText(yarnRow.color))) reasons.push("Color Not Matched");
          }
        }
        const ordered = orderBomCheckV2Reasons(reasons);
        pushResult(row, ordered.length ? "NOT OK" : "OK", ordered.length ? ordered.join("; ") : "Matched", ordered);
        if (ordered.length) notOk += 1; else ok += 1;
      }
    }
    results.sort((a, b) => a.sheetRow - b.sheetRow);
    return { checked, ok, notOk, skipped, results };
  }

  function readBomCheckV2WorkbookGrid(filePath) {
    const workbook = XLSX.readFile(filePath, { cellDates: true, dense: true, cellStyles: false, cellHTML: false, cellFormula: false });
    const sheetName = workbook.SheetNames[0];
    const sheet = workbook.Sheets[sheetName];
    const aoa = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: "", raw: true });
    return { sheetName, aoa };
  }

  // BOM Check progress events (1.0.19): the main process reports real
  // stages to the renderer over `erp:bom-check-v2-progress` so the
  // loading overlay shows what is actually happening (never a timer).
  function bomCheckV2Progress(event, stage, percent, label) {
    try { event?.sender?.send("erp:bom-check-v2-progress", { stage, percent, label }); } catch {}
  }

  // BOM Check history on the share (1.0.19): one file,
  // ZBOM-Admin/bom-check-history.json — { yarnUploads: [...], checks: [...] }
  // — via loadSharedJson/saveSharedJson (local-cache fallback), added to
  // SHARED_DATA_FILES so it is backed up. No caps: every upload/check
  // APPENDS, never deletes or replaces. History copies (past yarn masters
  // + past result files) live under ZBOM-Admin/bom-check-history/<yarn|results>/;
  // when the share is unreachable they fall back to the local userFile dirs.
  const BOM_CHECK_HISTORY_NAME = "bom-check-history.json";
  function bomCheckHistoryDir(config, kind) {
    const base = sharePathUsable(config?.sharePath)
      ? path.join(config.sharePath, "ZBOM-Admin", "bom-check-history", kind)
      : null;
    return base || userFile(path.join("bom-check-v2", "history-files", kind));
  }
  function bomCheckHistoryFileLocation(config, kind, file) {
    // Finds a stored history file, preferring the share copy.
    const sharedDir = sharePathUsable(config?.sharePath)
      ? path.join(config.sharePath, "ZBOM-Admin", "bom-check-history", kind)
      : null;
    const sharedFull = sharedDir ? path.join(sharedDir, path.basename(file)) : null;
    if (sharedFull && fs.existsSync(sharedFull)) return { dir: sharedDir, full: sharedFull, location: "share" };
    const localDir = userFile(path.join("bom-check-v2", "history-files", kind));
    return { dir: localDir, full: path.join(localDir, path.basename(file)), location: "local" };
  }
  async function readBomCheckHistoryShared() {
    await migrateBomCheckHistoryToShare();
    const config = await getConfig();
    const data = await loadSharedJson(config, BOM_CHECK_HISTORY_NAME, { yarnUploads: [], checks: [] });
    return {
      yarnUploads: Array.isArray(data?.yarnUploads) ? data.yarnUploads : [],
      checks: Array.isArray(data?.checks) ? data.checks : [],
    };
  }
  async function appendBomCheckHistoryShared(kind, entry) {
    const config = await getConfig();
    const data = await readBomCheckHistoryShared();
    data[kind].push(entry);
    await saveSharedJson(config, BOM_CHECK_HISTORY_NAME, data);
    return data;
  }
  // One-time migration (1.0.19): import the old local-only history files
  // into the share file, deduplicated by (file, uploadedAt) / id. Runs at
  // most once per process; after that the local files are read-only legacy.
  let bomCheckHistoryMigrated = false;
  async function migrateBomCheckHistoryToShare() {
    if (bomCheckHistoryMigrated) return;
    bomCheckHistoryMigrated = true;
    try {
      const config = await getConfig();
      if (!sharedJsonFile(config, BOM_CHECK_HISTORY_NAME)) return;
      const data = await loadSharedJson(config, BOM_CHECK_HISTORY_NAME, { yarnUploads: [], checks: [] });
      const yarnUploads = Array.isArray(data?.yarnUploads) ? data.yarnUploads : [];
      const checks = Array.isArray(data?.checks) ? data.checks : [];
      const localYarn = await readJson(BOM_CHECK_V2_YARN_HISTORY_FILE, []);
      const localChecks = await readBomCheckV2History();
      const yarnSeen = new Set(yarnUploads.map((e) => `${e.file}|${e.uploadedAt}`));
      const checkSeen = new Set(checks.map((e) => e.id));
      let added = 0;
      for (const e of Array.isArray(localYarn) ? localYarn : []) {
        const key = `${e.file}|${e.uploadedAt}`;
        if (yarnSeen.has(key)) continue;
        yarnSeen.add(key);
        // Move the stored copy into the share history dir (local fallback
        // if the share cannot be written) so the record stays downloadable.
        let location = "local";
        const base = path.basename(String(e.file || ""));
        const localOld = base ? path.join(BOM_CHECK_V2_YARN_HISTORY_DIR, base) : "";
        if (localOld && fs.existsSync(localOld)) {
          try {
            const target = bomCheckHistoryFileLocation(config, "yarn", base);
            fs.mkdirSync(target.dir, { recursive: true });
            if (!fs.existsSync(target.full)) fs.copyFileSync(localOld, target.full);
            if (fs.existsSync(target.full)) location = target.location;
          } catch {}
        }
        yarnUploads.push({ ...e, location });
        added += 1;
      }
      for (const e of localChecks) {
        if (!e.id || checkSeen.has(e.id)) continue;
        checkSeen.add(e.id);
        checks.push({ ...e, resultFile: null, resultLocation: null });
        added += 1;
      }
      if (added) await saveSharedJson(config, BOM_CHECK_HISTORY_NAME, { yarnUploads, checks });
    } catch {}
  }
  async function getBomCheckV2YarnHistory() {
    const data = await readBomCheckHistoryShared();
    return data.yarnUploads;
  }

  // Builds the BOM Check result workbook (original columns + 6 appended
  // check columns) from the stored BOM file and a run's results. Shared by
  // the download handler and executeBomCheckV2 (which saves one copy per
  // run into the history results dir). Returns { buffer, headerIdx } with
  // the freeze pane already applied.
  async function buildBomCheckV2ReportBuffer({ bomPath, headerRow, bomSheetName, results }) {
    const grid = readBomCheckV2WorkbookGrid(bomPath);
    const headerIdx = (headerRow || 1) - 1;
    const resultsByRow = new Map((results || []).map((r) => [r.sheetRow, r]));
    const outRows = grid.aoa.map((gridRow, i) => {
      const out = [...(gridRow || [])];
      if (i === headerIdx) { out.push("BOM Check Status", "BOM Check Comment", "YARN COUNT & PROCESS-1", "FIBRE TYPE", "SPECIAL TREATMENT", "COLOR CODE / COLOR"); }
      else {
        const found = resultsByRow.get(i + 1);
        out.push(found ? found.status : "", found ? found.comment : "", found ? (found.fabricK || "") : "", found ? (found.fabricFibre || "") : "", found ? (found.fabricTreatment || "") : "", found ? (found.fabricColor || "") : "");
      }
      return out;
    });
    const columnCount = Math.max(...outRows.map((r) => r.length), 2);
    const widths = [];
    for (let c = 0; c < columnCount; c += 1) {
      let max = 10;
      for (let r = 0; r < Math.min(outRows.length, 201); r += 1) {
        const value = outRows[r]?.[c];
        const len = value === undefined || value === null ? 0 : String(value).length;
        if (len > max) max = len;
      }
      widths.push({ wch: Math.min(50, Math.max(11, max + 2)) });
    }
    const sheetName = String(bomSheetName || "Sheet1").replace(/[\\/?*[\]:]/g, " ").slice(0, 31) || "Sheet1";
    const sheet = XLSX.utils.aoa_to_sheet(outRows);
    sheet["!cols"] = widths;
    const lastCol = XLSX.utils.encode_col(columnCount - 1);
    sheet["!autofilter"] = { ref: `A${headerIdx + 1}:${lastCol}${outRows.length}` };
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, sheet, sheetName);
    let buffer = XLSX.write(workbook, { type: "buffer", bookType: "xlsx" });
    buffer = await bomCheckV2AddFreezePane(buffer, headerIdx + 1);
    return { buffer, headerIdx };
  }

  // New export file name (1.0.19):
  // ZBOM_BOM-Check-<original>_<DD.MM.YYYY>_<HH-mm>.xlsx with _1/_2/...
  // dedup until the name is unique in the folder.
  function bomCheckV2ExportFileName(bomFile, date = new Date()) {
    const pad = (n) => String(n).padStart(2, "0");
    const baseName = path.basename(bomFile || "BOM", path.extname(bomFile || ""));
    const stamp = `${pad(date.getDate())}.${pad(date.getMonth() + 1)}.${date.getFullYear()}_${pad(date.getHours())}-${pad(date.getMinutes())}`;
    return { base: `ZBOM_BOM-Check-${baseName}_${stamp}`, ext: ".xlsx" };
  }
  function bomCheckV2UniqueExportPath(folder, bomFile, date = new Date()) {
    const { base, ext } = bomCheckV2ExportFileName(bomFile, date);
    let fileName = `${base}${ext}`;
    let destPath = path.join(folder, fileName);
    let n = 1;
    while (fs.existsSync(destPath)) {
      fileName = `${base}_${n}${ext}`;
      destPath = path.join(folder, fileName);
      n += 1;
    }
    return { fileName, destPath };
  }

  // ---- Yarn master storage (local) ----
  const BOM_CHECK_V2_YARN_FILE = "Yarn for BOM Check.xlsx";
  const BOM_CHECK_V2_YARN_DIR = userFile("yarn-master");
  const BOM_CHECK_V2_YARN_PATH = path.join(BOM_CHECK_V2_YARN_DIR, BOM_CHECK_V2_YARN_FILE);
  const BOM_CHECK_V2_YARN_META = path.join(BOM_CHECK_V2_YARN_DIR, "yarn-master.json");
  const BOM_CHECK_V2_YARN_HISTORY_DIR = path.join(BOM_CHECK_V2_YARN_DIR, "history");
  const BOM_CHECK_V2_YARN_HISTORY_FILE = path.join(BOM_CHECK_V2_YARN_DIR, "history.json");
  const BOM_CHECK_V2_DIR = userFile("bom-check-v2");
  const BOM_CHECK_V2_SESSION_FILE = path.join(BOM_CHECK_V2_DIR, "session.json");
  const BOM_CHECK_V2_HISTORY_FILE = path.join(BOM_CHECK_V2_DIR, "history.json");

  function bomCheckV2Timestamp(date = new Date()) {
    const pad = (n) => String(n).padStart(2, "0");
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
  }

  // Parsed yarn master cache (1.0.19): the XLSX parse costs ~2 s on the
  // real 36,231-row file and executeBomCheckV2 re-parsed it on every
  // check. Cache by (path, size, mtimeMs); the parsed object (incl. the
  // byComponent Map) is read-only downstream. A replaced master changes
  // size/mtime, so the cache re-parses.
  let bomCheckV2YarnParseCache = null; // { key, value }
  async function parseBomCheckV2YarnFile(filePath) {
    try {
      const stat = await fsp.stat(filePath);
      const key = `${filePath}:${stat.size}:${stat.mtimeMs}`;
      if (bomCheckV2YarnParseCache && bomCheckV2YarnParseCache.key === key) return bomCheckV2YarnParseCache.value;
      const grid = readBomCheckV2WorkbookGrid(filePath);
      const parsed = parseBomCheckV2YarnGrid(grid.aoa);
      if (parsed.ok) bomCheckV2YarnParseCache = { key, value: parsed };
      return parsed;
    } catch (error) {
      return { ok: false, message: `Could not read the Yarn master file: ${error.message}` };
    }
  }

  // Current yarn master status. Re-parses only when the stored meta no
  // longer matches the file on disk (e.g. after a share sync replaced it).
  async function getBomCheckV2YarnStatus() {
    const meta = await readJson(BOM_CHECK_V2_YARN_META, null);
    if (!fs.existsSync(BOM_CHECK_V2_YARN_PATH)) return { ready: false, meta: null };
    const stat = await fsp.stat(BOM_CHECK_V2_YARN_PATH);
    if (meta && meta.size === stat.size && meta.mtimeMs === stat.mtimeMs) return { ready: true, meta };
    const parsed = await parseBomCheckV2YarnFile(BOM_CHECK_V2_YARN_PATH);
    if (!parsed.ok) return { ready: false, meta, parseError: parsed.message };
    const next = {
      file: BOM_CHECK_V2_YARN_FILE,
      uploadedAt: meta?.uploadedAt || new Date(stat.mtimeMs).toISOString(),
      uploadedBy: meta?.uploadedBy || "",
      rows: parsed.rows,
      components: parsed.components,
      duplicates: parsed.duplicates,
      sourceFileName: meta?.sourceFileName || BOM_CHECK_V2_YARN_FILE,
      size: stat.size,
      mtimeMs: stat.mtimeMs,
    };
    await writeJsonAtomic(BOM_CHECK_V2_YARN_META, next);
    return { ready: true, meta: next };
  }

  async function readBomCheckV2Session() {
    return readJson(BOM_CHECK_V2_SESSION_FILE, {});
  }

  async function readBomCheckV2History() {
    // Legacy local-only check history (pre-1.0.19). Kept as the migration
    // source only; new runs append to the share file instead.
    const history = await readJson(BOM_CHECK_V2_HISTORY_FILE, []);
    return Array.isArray(history) ? history : [];
  }

  function bomCheckV2StateShape({ yarnStatus, fabricRows, fabricUpdatedAt, canUploadYarnMaster, session, history, yarnHistory }) {
    const lastRun = (session.runs || [])[(session.runs || []).length - 1] || null;
    const bomRows = Array.isArray(session.rows) ? session.rows : [];
    return {
      yarnMaster: yarnStatus.ready ? yarnStatus.meta : null,
      yarnMasterError: yarnStatus.ready ? null : (yarnStatus.parseError || null),
      fabricMaster: { rows: fabricRows, updatedAt: fabricUpdatedAt || null },
      canUploadYarnMaster: Boolean(canUploadYarnMaster),
      bom: session.bomFile ? {
        file: session.bomFile,
        sheetName: session.bomSheetName || null,
        uploadedAt: session.uploadedAt || null,
        headers: session.headers || [],
        rows: bomRows.length,
        checkable: bomRows.filter((r) => r.material).length,
        skipped: bomRows.filter((r) => !r.material).length,
        hasComponentCol: Boolean(session.hasComponentCol),
        hasMaterialDescCol: Boolean(session.hasMaterialDescCol),
        hasComponentDescCol: Boolean(session.hasComponentDescCol),
      } : null,
      lastRun,
      runCount: (session.runs || []).length,
      history: history || [],
      yarnHistory: yarnHistory || [],
    };
  }

  async function executeBomCheckV2(kind, event) {
    const session = await readBomCheckV2Session();
    if (!session.bomFile || !session.bomPath || !fs.existsSync(session.bomPath) || !Array.isArray(session.rows)) {
      return { ok: false, message: "Upload a BOM file first." };
    }
    if (kind === "recheck" && !(session.runs || []).length) {
      return { ok: false, message: "Run BOM Check first — there is no earlier check to recheck." };
    }
    bomCheckV2Progress(event, "loading", 20, "Loading Fabric master…");
    const snapshot = await loadCache();
    const fabricRows = snapshot.materials || [];
    if (!fabricRows.length) {
      return { ok: false, message: "Fabric Material Code master not loaded. Update the Fabric Material Code master first." };
    }
    bomCheckV2Progress(event, "loading", 40, "Loading Yarn master…");
    const yarnStatus = await getBomCheckV2YarnStatus();
    if (!yarnStatus.ready) {
      return { ok: false, message: yarnStatus.parseError || "Yarn for BOM Check master is not uploaded yet. Upload the Yarn master file first." };
    }
    const yarnParsed = await parseBomCheckV2YarnFile(BOM_CHECK_V2_YARN_PATH);
    if (!yarnParsed.ok) return { ok: false, message: yarnParsed.message };
    const parsedBom = {
      rows: session.rows,
      hasMaterialDescCol: Boolean(session.hasMaterialDescCol),
      hasComponentDescCol: Boolean(session.hasComponentDescCol),
    };
    bomCheckV2Progress(event, "checking", 65, "Checking BOM rows…");
    const outcome = runBomCheckV2OnRows(parsedBom, buildBomCheckV2FabricMap(fabricRows), yarnParsed.byComponent);
    const run = {
      id: `run-${Date.now().toString(36)}-${crypto.randomBytes(3).toString("hex")}`,
      at: new Date().toISOString(),
      kind,
      bomFile: session.bomFile,
      yarnMasterAt: yarnStatus.meta.uploadedAt || null,
      yarnMasterFile: yarnStatus.meta.file,
      fabricRows: fabricRows.length,
      fabricUpdatedAt: snapshot.updatedAt || null,
      totals: { checked: outcome.checked, ok: outcome.ok, notOk: outcome.notOk, skipped: outcome.skipped },
      results: outcome.results,
    };
    bomCheckV2Progress(event, "saving", 85, "Saving check result…");
    // Save one result-file copy per run into the history results dir, so
    // any past check can be viewed/downloaded later (1.0.19).
    let resultFile = null;
    let resultLocation = null;
    try {
      const built = await buildBomCheckV2ReportBuffer({ bomPath: session.bomPath, headerRow: session.headerRow, bomSheetName: session.bomSheetName, results: outcome.results });
      const config = await getConfig();
      const dir = bomCheckHistoryDir(config, "results");
      await fsp.mkdir(dir, { recursive: true });
      resultFile = `${run.id}.xlsx`;
      await fsp.writeFile(path.join(dir, resultFile), built.buffer);
      resultLocation = sharePathUsable(config?.sharePath) ? "share" : "local";
    } catch {}
    run.resultFile = resultFile;
    run.resultLocation = resultLocation;
    const runs = [...(session.runs || [])];
    if (runs.length) delete runs[runs.length - 1].results;
    runs.push(run);
    await writeJsonAtomic(BOM_CHECK_V2_SESSION_FILE, { ...session, runs });
    await appendBomCheckHistoryShared("checks", {
      id: run.id,
      at: run.at,
      kind,
      bomFile: run.bomFile,
      yarnMasterAt: run.yarnMasterAt,
      totals: run.totals,
      resultFile,
      resultLocation,
    });
    bomCheckV2Progress(event, "done", 100, "Check complete.");
    return {
      ok: true,
      message: `BOM Check complete: ${run.totals.ok} OK, ${run.totals.notOk} NOT OK out of ${run.totals.checked} materials (${run.totals.skipped} skipped).`,
      run,
    };
  }

  // Freeze the header row of a SheetJS-generated .xlsx via JSZip (SheetJS
  // community edition cannot write freeze panes). Never breaks the file:
  // on any failure the unmodified buffer is used.
  async function bomCheckV2AddFreezePane(buffer, headerRow) {
    try {
      const zip = await JSZip.loadAsync(buffer);
      const sheetFile = Object.keys(zip.files).find((name) => /^xl\/worksheets\/sheet\d+\.xml$/.test(name));
      if (!sheetFile) return buffer;
      let xml = await zip.file(sheetFile).async("string");
      const ySplit = Math.max(1, headerRow || 1);
      const topLeft = `A${ySplit + 1}`;
      const paneXml = `<pane ySplit="${ySplit}" topLeftCell="${topLeft}" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="${topLeft}" sqref="${topLeft}"/>`;
      if (/<sheetView[^>]*\/>/.test(xml)) {
        xml = xml.replace(/<sheetView([^>]*)\/>/, `<sheetView$1>${paneXml}</sheetView>`);
      } else if (/<sheetView[^>]*>/.test(xml) && !xml.includes("<pane ")) {
        xml = xml.replace(/(<sheetView[^>]*>)/, `$1${paneXml}`);
      } else if (!xml.includes("<pane ")) {
        xml = xml.replace(/(<worksheet[^>]*>)/, `$1<sheetViews><sheetView workbookViewId="0">${paneXml}</sheetView></sheetViews>`);
      } else {
        return buffer;
      }
      zip.file(sheetFile, xml);
      return await zip.generateAsync({ type: "nodebuffer" });
    } catch {
      return buffer;
    }
  }

  ipcMain.handle("erp:get-bom-check-v2-state", async (event) => {
    const moduleDenied = await moduleAccessDenied(event, "lsmwBomUpload");
    if (moduleDenied) return moduleDenied;
    const access = await accessForEvent(event);
    const moduleAccess = await effectiveModuleAccessForAccess(access);
    const snapshot = await loadCache();
    const fabricRows = moduleAccess.materials === false ? 0 : (snapshot.materials || []).length;
    const yarnStatus = await getBomCheckV2YarnStatus();
    const session = await readBomCheckV2Session();
    const sharedHistory = await readBomCheckHistoryShared();
    return bomCheckV2StateShape({
      yarnStatus,
      fabricRows,
      fabricUpdatedAt: snapshot.updatedAt,
      canUploadYarnMaster: ["master_user", "admin", "main_admin"].includes(access.role),
      session,
      history: sharedHistory.checks,
      yarnHistory: sharedHistory.yarnUploads,
    });
  });

  ipcMain.handle("erp:upload-yarn-master", async (event, payload) => {
    const trialBlocked = trialGate();
    if (trialBlocked) return trialBlocked;
    const validityBlocked = await validityGate(event);
    if (validityBlocked) return validityBlocked;
    const moduleDenied = await moduleAccessDenied(event, "lsmwBomUpload", "upload", payload);
    if (moduleDenied) return moduleDenied;
    const access = await accessForEvent(event);
    if (!["master_user", "admin", "main_admin"].includes(access.role)
        && !(payload && payload.viaMasterFileUpload && await hasMasterFileUpload(event))) return { ok: false, message: "Access Restricted. Please log in as Master User or Admin to access this module." };
    const chosen = await chooseMasterUploadFile("yarnMaster", payload, {
      title: "Select Yarn for BOM Check Master File",
      properties: ["openFile"],
      filters: [{ name: "Excel files", extensions: ["xlsx", "xls"] }],
    }, async (source) => { const p = await parseBomCheckV2YarnFile(source); return p.ok ? `${p.rows.toLocaleString()} rows, ${p.components.toLocaleString()} components` : p; });
    if (chosen.result) return chosen.result;
    const source = chosen.source;
    bomCheckV2Progress(event, "reading", 20, "Reading Yarn master file…");
    const parsed = await parseBomCheckV2YarnFile(source);
    if (!parsed.ok) return { ok: false, message: parsed.message };
    bomCheckV2Progress(event, "validating", 45, "Validating headers…");
    await fsp.mkdir(BOM_CHECK_V2_YARN_DIR, { recursive: true });
    await fsp.copyFile(source, BOM_CHECK_V2_YARN_PATH);
    const stat = await fsp.stat(BOM_CHECK_V2_YARN_PATH);
    const uploadedAt = new Date().toISOString();
    const meta = {
      file: BOM_CHECK_V2_YARN_FILE,
      uploadedAt,
      uploadedBy: access.username || "",
      rows: parsed.rows,
      components: parsed.components,
      duplicates: parsed.duplicates,
      sourceFileName: path.basename(source),
      size: stat.size,
      mtimeMs: stat.mtimeMs,
    };
    await writeJsonAtomic(BOM_CHECK_V2_YARN_META, meta);
    bomCheckV2Progress(event, "saving", 70, "Saving master and history…");
    // History copy on the share (local fallback when the share is
    // unreachable). No cap: every upload is kept, never deleted.
    const config = await getConfig();
    const historyDir = bomCheckHistoryDir(config, "yarn");
    const historyFileName = `Yarn for BOM Check-${bomCheckV2Timestamp()}.xlsx`;
    let historyLocation = sharePathUsable(config?.sharePath) ? "share" : "local";
    try {
      await fsp.mkdir(historyDir, { recursive: true });
      await fsp.copyFile(BOM_CHECK_V2_YARN_PATH, path.join(historyDir, historyFileName));
    } catch {
      const localDir = userFile(path.join("bom-check-v2", "history-files", "yarn"));
      await fsp.mkdir(localDir, { recursive: true });
      await fsp.copyFile(BOM_CHECK_V2_YARN_PATH, path.join(localDir, historyFileName));
      historyLocation = "local";
    }
    await appendBomCheckHistoryShared("yarnUploads", { file: historyFileName, sourceFileName: meta.sourceFileName, uploadedAt, uploadedBy: meta.uploadedBy, rows: meta.rows, components: meta.components, valid: true, location: historyLocation });
    const published = await publishSharedMasterFile("yarnBomCheck", BOM_CHECK_V2_YARN_PATH);
    bomCheckV2Progress(event, "done", 100, "Yarn master ready.");
    const yarnStatus = { ready: true, meta };
    const snapshot = await loadCache();
    const moduleAccess = await effectiveModuleAccessForAccess(access);
    const session = await readBomCheckV2Session();
    const sharedHistory = await readBomCheckHistoryShared();
    const state = bomCheckV2StateShape({
      yarnStatus,
      fabricRows: moduleAccess.materials === false ? 0 : (snapshot.materials || []).length,
      fabricUpdatedAt: snapshot.updatedAt,
      canUploadYarnMaster: true,
      session,
      history: sharedHistory.checks,
      yarnHistory: sharedHistory.yarnUploads,
    });
    return {
      ok: published.ok,
      message: published.ok
        ? `Yarn master replaced: ${meta.sourceFileName} (${meta.rows.toLocaleString()} rows, ${meta.components.toLocaleString()} components). BOM Check will use the new master.${onlinePublishNote(published)}`
        : published.message,
      state,
    };
  });

  ipcMain.handle("erp:get-yarn-master-history", async (event) => {
    const moduleDenied = await moduleAccessDenied(event, "lsmwBomUpload");
    if (moduleDenied) return moduleDenied;
    return { history: await getBomCheckV2YarnHistory() };
  });

  // Download one stored past yarn-master copy (1.0.19). Admin-only, like
  // the upload. The file name is already timestamped; dedup with _1/_2.
  ipcMain.handle("erp:download-yarn-master-history", async (event, payload) => {
    const trialBlocked = trialGate();
    if (trialBlocked) return trialBlocked;
    const validityBlocked = await validityGate(event);
    if (validityBlocked) return validityBlocked;
    const moduleDenied = await moduleAccessDenied(event, "lsmwBomUpload");
    if (moduleDenied) return moduleDenied;
    const access = await accessForEvent(event);
    if (!["master_user", "admin", "main_admin"].includes(access.role)
        && !(payload && payload.viaMasterFileUpload && await hasMasterFileUpload(event))) return { ok: false, message: "Access Restricted. Please log in as Master User or Admin to access this module." };
    const file = String(payload?.file || "");
    if (!file || file.includes("/") || file.includes("\\") || file.includes("..")) return { ok: false, message: "Unknown history file." };
    const config = await getConfig();
    const found = bomCheckHistoryFileLocation(config, "yarn", file);
    if (!fs.existsSync(found.full)) return { ok: false, message: "That history file is no longer available." };
    const downloadsFolder = app.getPath("downloads");
    await fsp.mkdir(downloadsFolder, { recursive: true });
    let destName = file;
    let destPath = path.join(downloadsFolder, destName);
    let n = 1;
    while (fs.existsSync(destPath)) {
      destName = `${path.basename(file, ".xlsx")}_${n}.xlsx`;
      destPath = path.join(downloadsFolder, destName);
      n += 1;
    }
    await fsp.copyFile(found.full, destPath);
    return { ok: true, path: destPath, message: `Downloaded ${destName} to Downloads.` };
  });

  ipcMain.handle("erp:upload-bom-file-v2", async (event) => {
    const trialBlocked = trialGate();
    if (trialBlocked) return trialBlocked;
    const validityBlocked = await validityGate(event);
    if (validityBlocked) return validityBlocked;
    const moduleDenied = await moduleAccessDenied(event, "lsmwBomUpload", "upload", payload);
    if (moduleDenied) return moduleDenied;
    const authorization = await requireSecuredProcessor(event);
    if (!authorization.ok) return authorization;
    const result = await dialog.showOpenDialog(mainWindow, {
      title: "Select BOM File to Check",
      properties: ["openFile"],
      filters: [{ name: "Excel files", extensions: ["xlsx", "xls"] }],
    });
    if (result.canceled || !result.filePaths.length) return { ok: false, canceled: true };
    const source = result.filePaths[0];
    bomCheckV2Progress(event, "reading", 25, "Reading BOM file…");
    let grid;
    try {
      grid = readBomCheckV2WorkbookGrid(source);
    } catch (error) {
      return { ok: false, message: `Could not read the BOM file: ${error.message}` };
    }
    bomCheckV2Progress(event, "validating", 55, "Detecting columns…");
    const parsed = parseBomCheckV2Grid(grid.aoa);
    if (!parsed.ok) return { ok: false, message: parsed.message };
    await fsp.mkdir(BOM_CHECK_V2_DIR, { recursive: true });
    const storedName = `bom${path.extname(source).toLowerCase() || ".xlsx"}`;
    const storedPath = path.join(BOM_CHECK_V2_DIR, storedName);
    if (path.resolve(source).toLowerCase() !== path.resolve(storedPath).toLowerCase()) {
      await fsp.copyFile(source, storedPath);
    }
    const checkable = parsed.rows.filter((r) => r.material).length;
    const session = {
      bomFile: path.basename(source),
      bomPath: storedPath,
      bomSheetName: grid.sheetName,
      uploadedAt: new Date().toISOString(),
      headerRow: parsed.headerRow,
      headers: parsed.headers,
      hasComponentCol: parsed.hasComponentCol,
      hasMaterialDescCol: parsed.hasMaterialDescCol,
      hasComponentDescCol: parsed.hasComponentDescCol,
      rows: parsed.rows,
      runs: [],
    };
    await writeJsonAtomic(BOM_CHECK_V2_SESSION_FILE, session);
    bomCheckV2Progress(event, "saving", 80, "Saving BOM session…");
    const yarnStatus = await getBomCheckV2YarnStatus();
    const snapshot = await loadCache();
    const moduleAccess = await effectiveModuleAccessForAccess(authorization.access);
    const sharedHistory = await readBomCheckHistoryShared();
    const state = bomCheckV2StateShape({
      yarnStatus,
      fabricRows: moduleAccess.materials === false ? 0 : (snapshot.materials || []).length,
      fabricUpdatedAt: snapshot.updatedAt,
      canUploadYarnMaster: ["master_user", "admin", "main_admin"].includes(authorization.access.role),
      session,
      history: sharedHistory.checks,
      yarnHistory: sharedHistory.yarnUploads,
    });
    bomCheckV2Progress(event, "done", 100, "BOM file ready.");
    return {
      ok: true,
      message: `BOM file ready: ${session.bomFile} — ${checkable} materials to check (${parsed.rows.length} rows, ${parsed.rows.length - checkable} skipped).`,
      state,
    };
  });

  ipcMain.handle("erp:run-bom-check-v2", async (event) => {
    const trialBlocked = trialGate();
    if (trialBlocked) return trialBlocked;
    const validityBlocked = await validityGate(event);
    if (validityBlocked) return validityBlocked;
    const moduleDenied = await moduleAccessDenied(event, "lsmwBomUpload", "edit");
    if (moduleDenied) return moduleDenied;
    const authorization = await requireSecuredProcessor(event);
    if (!authorization.ok) return authorization;
    const result = await executeBomCheckV2("check", event);
    return result;
  });

  ipcMain.handle("erp:recheck-bom-check-v2", async (event) => {
    const trialBlocked = trialGate();
    if (trialBlocked) return trialBlocked;
    const validityBlocked = await validityGate(event);
    if (validityBlocked) return validityBlocked;
    const moduleDenied = await moduleAccessDenied(event, "lsmwBomUpload", "edit");
    if (moduleDenied) return moduleDenied;
    const authorization = await requireSecuredProcessor(event);
    if (!authorization.ok) return authorization;
    return executeBomCheckV2("recheck", event);
  });

  ipcMain.handle("erp:download-bom-check-v2-report", async (event) => {
    const trialBlocked = trialGate();
    if (trialBlocked) return trialBlocked;
    const validityBlocked = await validityGate(event);
    if (validityBlocked) return validityBlocked;
    const moduleDenied = await moduleAccessDenied(event, "lsmwBomUpload");
    if (moduleDenied) return moduleDenied;
    const authorization = await requireSecuredProcessor(event);
    if (!authorization.ok) return authorization;
    const session = await readBomCheckV2Session();
    const lastRun = (session.runs || [])[(session.runs || []).length - 1] || null;
    if (!lastRun || !Array.isArray(lastRun.results)) return { ok: false, message: "Run BOM Check first — there is no check result to download yet." };
    if (!session.bomPath || !fs.existsSync(session.bomPath)) return { ok: false, message: "The uploaded BOM file is missing. Upload the BOM file again." };
    const downloadsFolder = app.getPath("downloads");
    await fsp.mkdir(downloadsFolder, { recursive: true });
    const { fileName, destPath } = bomCheckV2UniqueExportPath(downloadsFolder, session.bomFile);
    // Prefer the copy saved at check time (identical bytes, no rebuild).
    const config = await getConfig();
    const saved = lastRun.resultFile ? bomCheckHistoryFileLocation(config, "results", lastRun.resultFile) : null;
    if (saved && fs.existsSync(saved.full)) {
      bomCheckV2Progress(event, "writing", 75, "Writing to Downloads…");
      await fsp.copyFile(saved.full, destPath);
      bomCheckV2Progress(event, "done", 100, "Download ready.");
      return { ok: true, path: destPath, message: `Downloaded ${fileName} to Downloads.` };
    }
    bomCheckV2Progress(event, "building", 40, "Building result file…");
    let built;
    try {
      built = await buildBomCheckV2ReportBuffer({ bomPath: session.bomPath, headerRow: session.headerRow, bomSheetName: session.bomSheetName, results: lastRun.results });
    } catch (error) {
      return { ok: false, message: `Could not read the uploaded BOM file: ${error.message}` };
    }
    bomCheckV2Progress(event, "writing", 75, "Writing to Downloads…");
    await fsp.writeFile(destPath, built.buffer);
    bomCheckV2Progress(event, "done", 100, "Download ready.");
    return { ok: true, path: destPath, message: `Downloaded ${fileName} to Downloads.` };
  });

  // Download one stored past check result (1.0.19). The file is copied
  // out under the NEW export name (with _1/_2 dedup).
  ipcMain.handle("erp:download-bom-check-v2-history", async (event, payload) => {
    const trialBlocked = trialGate();
    if (trialBlocked) return trialBlocked;
    const validityBlocked = await validityGate(event);
    if (validityBlocked) return validityBlocked;
    const moduleDenied = await moduleAccessDenied(event, "lsmwBomUpload");
    if (moduleDenied) return moduleDenied;
    const authorization = await requireSecuredProcessor(event);
    if (!authorization.ok) return authorization;
    const data = await readBomCheckHistoryShared();
    const entry = data.checks.find((e) => e.id === String(payload?.id || ""));
    if (!entry) return { ok: false, message: "Unknown check history record." };
    if (!entry.resultFile) return { ok: false, message: "No result file was saved for this check (it ran before result files were kept)." };
    const config = await getConfig();
    const found = bomCheckHistoryFileLocation(config, "results", entry.resultFile);
    if (!fs.existsSync(found.full)) return { ok: false, message: "That result file is no longer available." };
    const downloadsFolder = app.getPath("downloads");
    await fsp.mkdir(downloadsFolder, { recursive: true });
    const { fileName, destPath } = bomCheckV2UniqueExportPath(downloadsFolder, entry.bomFile);
    await fsp.copyFile(found.full, destPath);
    return { ok: true, path: destPath, message: `Downloaded ${fileName} to Downloads.` };
  });

  // View one stored past check result in the results table (1.0.19):
  // reads the stored result file and maps its columns back to rows.
  ipcMain.handle("erp:get-bom-check-v2-history-result", async (event, payload) => {
    const trialBlocked = trialGate();
    if (trialBlocked) return trialBlocked;
    const validityBlocked = await validityGate(event);
    if (validityBlocked) return validityBlocked;
    const moduleDenied = await moduleAccessDenied(event, "lsmwBomUpload");
    if (moduleDenied) return moduleDenied;
    const authorization = await requireSecuredProcessor(event);
    if (!authorization.ok) return authorization;
    const data = await readBomCheckHistoryShared();
    const entry = data.checks.find((e) => e.id === String(payload?.id || ""));
    if (!entry) return { ok: false, message: "Unknown check history record." };
    if (!entry.resultFile) return { ok: false, message: "No result file was saved for this check (it ran before result files were kept)." };
    const config = await getConfig();
    const found = bomCheckHistoryFileLocation(config, "results", entry.resultFile);
    if (!fs.existsSync(found.full)) return { ok: false, message: "That result file is no longer available." };
    let grid;
    try {
      grid = readBomCheckV2WorkbookGrid(found.full);
    } catch (error) {
      return { ok: false, message: `Could not read the result file: ${error.message}` };
    }
    const headerIdx = grid.aoa.findIndex((r) => (r || []).some((c) => String(c || "").trim() === "BOM Check Status"));
    if (headerIdx < 0) return { ok: false, message: "This result file has no BOM Check columns." };
    const headerRow = grid.aoa[headerIdx] || [];
    const colIdx = (name) => headerRow.findIndex((c) => String(c || "").trim().toLowerCase() === name.toLowerCase());
    const materialIdx = colIdx("Material");
    const componentIdx = colIdx("Component");
    const descCandidates = headerRow.map((c, i) => i).filter((i) => /material description/i.test(String(headerRow[i] || "")));
    const descIdx = descCandidates.find((i) => i > componentIdx) ?? descCandidates[0] ?? -1;
    const statusIdx = colIdx("BOM Check Status");
    const commentIdx = colIdx("BOM Check Comment");
    const kIdx = colIdx("YARN COUNT & PROCESS-1");
    const fibreIdx = colIdx("FIBRE TYPE");
    const treatIdx = colIdx("SPECIAL TREATMENT");
    const colorIdx = colIdx("COLOR CODE / COLOR");
    const rows = [];
    for (let i = headerIdx + 1; i < grid.aoa.length; i += 1) {
      const r = grid.aoa[i] || [];
      const status = statusIdx >= 0 ? String(r[statusIdx] ?? "") : "";
      const hasAny = r.some((c) => c !== "" && c !== null && c !== undefined);
      if (!hasAny && !status) continue;
      rows.push({
        sheetRow: i + 1,
        material: materialIdx >= 0 ? String(r[materialIdx] ?? "") : "",
        component: componentIdx >= 0 ? String(r[componentIdx] ?? "") : "",
        componentDesc: descIdx >= 0 ? String(r[descIdx] ?? "") : "",
        status,
        comment: commentIdx >= 0 ? String(r[commentIdx] ?? "") : "",
        fabricK: kIdx >= 0 ? String(r[kIdx] ?? "") : "",
        fabricFibre: fibreIdx >= 0 ? String(r[fibreIdx] ?? "") : "",
        fabricTreatment: treatIdx >= 0 ? String(r[treatIdx] ?? "") : "",
        fabricColor: colorIdx >= 0 ? String(r[colorIdx] ?? "") : "",
      });
    }
    return { ok: true, entry, rows };
  });

  ipcMain.handle("erp:get-bom-check-v2-history", async (event) => {
    const moduleDenied = await moduleAccessDenied(event, "lsmwBomUpload");
    if (moduleDenied) return moduleDenied;
    const data = await readBomCheckHistoryShared();
    return { history: data.checks };
  });

  // New Batch Check: clear the current BOM file and its last result so the
  // next file starts clean. The yarn master, fabric master and check
  // history are NOT touched — only the in-progress batch is cleared.
  ipcMain.handle("erp:clear-bom-check-v2-batch", async (event) => {
    const trialBlocked = trialGate();
    if (trialBlocked) return trialBlocked;
    const validityBlocked = await validityGate(event);
    if (validityBlocked) return validityBlocked;
    const moduleDenied = await moduleAccessDenied(event, "lsmwBomUpload");
    if (moduleDenied) return moduleDenied;
    const authorization = await requireSecuredProcessor(event);
    if (!authorization.ok) return authorization;
    const access = await accessForEvent(event);
    const session = await readBomCheckV2Session();
    if (session.bomPath) {
      const stored = path.resolve(session.bomPath);
      if (stored.startsWith(path.resolve(BOM_CHECK_V2_DIR) + path.sep)) {
        try { await fsp.unlink(stored); } catch {}
      }
    }
    await writeJsonAtomic(BOM_CHECK_V2_SESSION_FILE, {});
    const yarnStatus = await getBomCheckV2YarnStatus();
    const snapshot = await loadCache();
    const moduleAccess = await effectiveModuleAccessForAccess(access);
    const sharedHistory = await readBomCheckHistoryShared();
    const state = bomCheckV2StateShape({
      yarnStatus,
      fabricRows: moduleAccess.materials === false ? 0 : (snapshot.materials || []).length,
      fabricUpdatedAt: snapshot.updatedAt,
      canUploadYarnMaster: ["master_user", "admin", "main_admin"].includes(access.role),
      session: {},
      history: sharedHistory.checks,
      yarnHistory: sharedHistory.yarnUploads,
    });
    return { ok: true, message: "Ready for a new batch — select a BOM file.", state };
  });

  createWindow();
  startUserUpdateWatcher().catch(() => {});
});

app.on("window-all-closed", () => {
  previewWatcher?.close();
  if (process.platform !== "darwin") app.quit();
});
app.on("before-quit", (event) => {
  if (pendingInstallOnQuitStarted) return;
  pendingInstallOnQuitStarted = true;
  event.preventDefault();
  installPendingUpdateOnQuit()
    .catch(() => {})
    .finally(() => app.quit());
});
