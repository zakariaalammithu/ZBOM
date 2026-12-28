// user-update.js — Remote Admin Batch 2 (1.0.54): sealed user-update
// file verification + absolute-state op application + reverse state
// export. Pure logic only (no Electron, no filesystem): main.cjs owns
// the watcher, the share reads/writes and the guarded saves, and calls
// into here. Plan: ~/workspace/zbom/remote-admin-plan.md §5, §7, §8.
//
// Trust model (plan §2): the Ed25519 SEAL is the authority. A file
// that does not verify against the trusted public key is rejected
// untouched. Ops are absolute-state only, so re-applying a file is
// harmless; per-account ops never delete accounts they do not name
// (office-created accounts survive a stale panel base); whole-set ops
// (module access / grants) are skipped when the fresh share rule set
// no longer equals the base the panel exported from.
const crypto = require("node:crypto");

const UPDATE_FORMAT = "zbom-user-update";
const STATE_FORMAT = "zbom-user-state";
// Two-way master sync bridge (1.0.59): sealed master update files
// (panel -> office) and office master state exports (office -> panel).
// Distinct format strings so the watcher can tell them apart from
// user-update files; same Ed25519 seal, same canonical JSON.
const MASTER_UPDATE_FORMAT = "zbom-master-update";
const MASTER_STATE_FORMAT = "zbom-master-state";
const MASTER_KEYS = ["manpower", "machineProfile", "sapAssistant", "diaWiseSummary"];
const UPDATE_FILE_MAX_BYTES = 1024 * 1024; // 1 MB (plan §5.1)
// Master payloads are bigger (SAP Assistant ~1.06 MB object-form; the
// panel save cap is ~3.8 MB). 5 MB fits all four masters with headroom
// while still rejecting anything absurd cleanly.
const MASTER_UPDATE_FILE_MAX_BYTES = 5 * 1024 * 1024;
const UPDATE_FILENAME_RE = /^ZBOM-(User|Master)-Update-.*\.json$/i;
// Desktop role set minus guest/main_admin (widened 1.0.60, parity
// Batch A — keep in sync with api/_admin.cjs PANEL_ROLES).
const PANEL_ROLES = ["standard_user", "power_user", "master_user", "department_head", "admin"];
const TEMP_PASSWORD_HOURS = 24;
// Batch B1 (1.0.67): the office desktop is Square Fashions
// single-company. Sealed files carry their company identity inside
// the signed payload; a file naming another company is rejected
// before anything applies. A legacy sealed file with NO company
// identity (exported before 1.0.67) is still accepted during the
// transition — the seal is unchanged — and the apply is audit-
// logged as legacy by main.cjs.
const DESKTOP_COMPANY = { id: null, name: "Square Fashions", slug: "square-fashions" };

function checkCompanyIdentity(file) {
  const company = file && file.company;
  if (!company || typeof company !== "object" || !String(company.slug || "").trim()) {
    return { ok: true, legacyCompany: true };
  }
  if (String(company.slug).trim().toLowerCase() !== DESKTOP_COMPANY.slug) {
    return {
      ok: false,
      message: "This update file belongs to another company and was not applied. "
        + "This computer is bound to Square Fashions.",
    };
  }
  return { ok: true, legacyCompany: false };
}

// Account fields an upsert-account op may set / a reverse export may
// carry. passwordCredential and tempPasswordCredential are NEVER in
// this list: credentials are preserved on upsert and never exported.
const ACCOUNT_FIELDS = [
  "windowsUsername", "username", "email", "fullName", "employeeId", "mobile", "telephone",
  "designation", "department", "company", "role", "active",
  "validUntil", "requestStatus", "subAdminRequested",
  "requestedDepartment", "createdAt", "updatedAt", "updatedBy",
];

const normId = (v) => String(v || "").trim().toLowerCase();
const isPlainObject = (v) => Boolean(v) && typeof v === "object" && !Array.isArray(v);
const clone = (v) => JSON.parse(JSON.stringify(v ?? null));

// Canonical JSON for signing: keys sorted recursively, no whitespace.
// Must stay byte-identical with api/_admin.cjs canonicalJson.
function canonicalJson(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return "[" + value.map(canonicalJson).join(",") + "]";
  const keys = Object.keys(value).sort();
  return "{" + keys.map((k) => JSON.stringify(k) + ":" + canonicalJson(value[k])).join(",") + "}";
}

function verifyUpdateFile(file, publicKeyPem) {
  try {
    if (!isPlainObject(file) || typeof file.signature !== "string" || !publicKeyPem) return false;
    const { signature, ...rest } = file;
    const payload = Buffer.from(canonicalJson(rest), "utf8");
    return crypto.verify(null, payload, publicKeyPem, Buffer.from(signature, "base64"));
  } catch {
    return false;
  }
}

// Shape check before verification. Returns {ok} or {ok:false, message}.
// Unknown format/version is rejected, never guessed (plan §7.3).
function validateUpdateFileShape(file) {
  if (!isPlainObject(file)) return { ok: false, message: "The update file is not valid JSON data." };
  if (file.format !== UPDATE_FORMAT) return { ok: false, message: "This is not a ZBOM user update file." };
  if (file.version !== 1) return { ok: false, message: `Unsupported update file version: ${file.version}.` };
  if (!String(file.fileId || "").trim()) return { ok: false, message: "The update file has no file ID." };
  if (!Array.isArray(file.ops)) return { ok: false, message: "The update file has no operations list." };
  const companyCheck = checkCompanyIdentity(file);
  if (!companyCheck.ok) return companyCheck;
  return { ok: true, legacyCompany: companyCheck.legacyCompany };
}

function publicAccount(account) {
  const out = {};
  for (const field of ACCOUNT_FIELDS) {
    if (account && account[field] !== undefined) out[field] = account[field];
  }
  out.employeeId = normId(out.employeeId || out.windowsUsername);
  out.windowsUsername = normId(out.windowsUsername || out.employeeId);
  out.passwordSet = Boolean(account?.passwordCredential?.hash);
  return out;
}

// Fingerprint of the office registry as the panel last saw it
// (plan §5.4): SHA-256 of canonical JSON of departments + public
// account records sorted by employeeId. Credentials never included,
// so the fingerprint is safe to carry in files and logs.
function registryFingerprint(registry) {
  const accounts = (registry?.subAdmins || [])
    .map(publicAccount)
    .sort((a, b) => a.employeeId.localeCompare(b.employeeId));
  const payload = {
    departments: [...(registry?.departments || [])],
    accounts,
  };
  return crypto.createHash("sha256").update(canonicalJson(payload), "utf8").digest("hex");
}

// Normalize a deny-rule map {scopeKey: [moduleId…]} for comparison and
// storage: keys lowercased, ids deduped + sorted, empty lists dropped.
function normalizeRuleMap(map) {
  const clean = {};
  if (!isPlainObject(map)) return clean;
  for (const [key, list] of Object.entries(map)) {
    const cleanKey = normId(key);
    if (!cleanKey || !Array.isArray(list)) continue;
    const ids = [...new Set(list.map((v) => String(v).trim()).filter(Boolean))].sort();
    if (ids.length) clean[cleanKey] = ids;
  }
  return clean;
}

// Normalize a grants map {moduleId: [employeeId…]}: module keys exact
// (camelCase), employee ids lowercased, deduped + sorted, empties dropped.
// Legacy salary grant ids (pre-1.0.66): salary is Main-Admin-only
// now, so these are dropped wherever they appear — a sealed file
// exported by an older panel still applies, it just cannot grant
// salary visibility to anyone.
const LEGACY_SALARY_GRANT_IDS = new Set([
  "manpowerSalary", "manpowerSalaryOwn", "manpowerSalaryFloorUnit1",
  "manpowerSalaryFloorUnit2", "manpowerSalaryFloorUnit3",
  "manpowerSalaryFloorFlat", "manpowerSalaryDeptKnitting",
  "manpowerSalaryDeptFlat",
]);
function normalizeGrantsMap(map) {
  const clean = {};
  if (!isPlainObject(map)) return clean;
  for (const [moduleId, list] of Object.entries(map)) {
    if (LEGACY_SALARY_GRANT_IDS.has(moduleId)) continue;
    if (!Array.isArray(list)) continue;
    const ids = [...new Set(list.map(normId).filter(Boolean))].sort();
    if (ids.length) clean[moduleId] = ids;
  }
  return clean;
}

const sameCanonical = (a, b) => canonicalJson(a) === canonicalJson(b);

// Allow-based permissions (Batch D, 1.0.71): sealed ops carry
// explicit rows only. Salary can never be a permission module.
const PERMISSION_MODULE_IDS = [
  "materials", "finishType", "codeRequirement", "zkngMaterialUpload",
  "lsmwBomUpload", "routingUploadFormat", "characteristicsUpload",
  "sapAssistant", "summary", "diaWiseSummary", "subcontractStatus", "manpower",
  "machineProfile", "knittingSop", "productionCalculation", "ydStripeCalculator",
  "fleeceCalculation", "departmentFiles", "administration", "masterFileUpload",
];
const PERMISSION_ACTIONS = ["view", "upload", "download", "edit", "delete", "manage"];
function normalizePermissionRows(rows) {
  if (!Array.isArray(rows)) return null;
  const clean = [];
  for (const row of rows) {
    if (!isPlainObject(row)) return null;
    const moduleId = String(row.module_id || row.moduleId || "");
    const action = String(row.action || "");
    const effect = String(row.effect || "");
    if (/salar|sellary/i.test(moduleId)) return null;
    if (!PERMISSION_MODULE_IDS.includes(moduleId)) return null;
    if (!PERMISSION_ACTIONS.includes(action)) return null;
    if (effect !== "allow" && effect !== "deny") return null;
    clean.push({ module_id: moduleId, action, effect });
  }
  return clean;
}
function normalizePermissionsState(raw) {
  const state = { users: {}, departments: {}, companySettings: {} };
  if (!isPlainObject(raw)) return state;
  if (isPlainObject(raw.users)) {
    for (const [id, rows] of Object.entries(raw.users)) {
      const clean = normalizePermissionRows(rows);
      if (clean && clean.length) state.users[normId(id)] = clean;
    }
  }
  if (isPlainObject(raw.departments)) {
    for (const [name, rows] of Object.entries(raw.departments)) {
      const clean = normalizePermissionRows(rows);
      if (clean && clean.length) state.departments[String(name)] = clean;
    }
  }
  if (isPlainObject(raw.companySettings)) {
    for (const [moduleId, enabled] of Object.entries(raw.companySettings)) {
      if (PERMISSION_MODULE_IDS.includes(moduleId)) {
        state.companySettings[moduleId] = enabled !== false;
      }
    }
  }
  return state;
}

function validTempCredential(temp) {
  return isPlainObject(temp)
    && /^[0-9a-f]+$/i.test(String(temp.salt || ""))
    && /^[0-9a-f]+$/i.test(String(temp.hash || ""));
}

// Apply ops onto a deep copy of the fresh share state.
// state: { registry, moduleAccess, moduleGrants, recoveryRequests }
// opts: { mainAdminIds:Set, moduleAccessModuleIds:[], grantModuleIds:[],
//         now:Date, baseFingerprint:string }
// Throws Error (reject whole file, apply nothing) on any invalid op.
// Returns { state, summary, skipped, removedIds, removedScopeKeys,
//           removedGrantIds, changed }.
function applyOps(inputState, ops, opts = {}) {
  const mainAdminIds = opts.mainAdminIds || new Set();
  const moduleIds = opts.moduleAccessModuleIds || [];
  const grantIds = opts.grantModuleIds || [];
  const now = opts.now instanceof Date ? opts.now : new Date();
  const nowIso = now.toISOString();

  const state = {
    registry: clone(inputState.registry) || { departments: [], subAdmins: [] },
    moduleAccess: clone(inputState.moduleAccess) || { userDenies: {}, departmentDenies: {} },
    moduleGrants: clone(inputState.moduleGrants) || { grants: {} },
    permissions: normalizePermissionsState(inputState.permissions),
    recoveryRequests: clone(inputState.recoveryRequests) || [],
  };
  state.registry.subAdmins ||= [];
  state.moduleAccess.userDenies = normalizeRuleMap(state.moduleAccess.userDenies);
  state.moduleAccess.departmentDenies = normalizeRuleMap(state.moduleAccess.departmentDenies);
  state.moduleGrants.grants = normalizeGrantsMap(state.moduleGrants.grants);
  if (!Array.isArray(state.recoveryRequests)) state.recoveryRequests = [];

  const departments = state.registry.departments || [];
  const freshFingerprint = registryFingerprint(inputState.registry);
  const baseMismatch = Boolean(opts.baseFingerprint) && opts.baseFingerprint !== freshFingerprint;

  const summary = {
    added: 0, updated: 0, removed: 0, renewed: 0, roleChanged: 0, passwordResets: 0, passwordsSet: 0,
    moduleAccessUpdated: false, moduleGrantsUpdated: false, permissionsUpdated: false,
    recoveryApproved: 0, recoveryRejected: 0,
    baseMismatch, keptOfficeAccountIds: [],
  };
  const skipped = [];
  const removedIds = [];
  const changed = { registry: false, moduleAccess: false, moduleGrants: false, permissions: false, recovery: false };
  const targetedIds = new Set();

  const findAccount = (id) => state.registry.subAdmins.find(
    (a) => normId(a.employeeId) === id || normId(a.windowsUsername) === id,
  );
  const fail = (message) => { throw new Error(message); };
  const requireTargetId = (op) => {
    const id = normId(op.employeeId);
    if (!id) fail(`Operation ${op.type} has no Employee ID.`);
    if (mainAdminIds.has(id) || id === "admin" || id === "main_admin") {
      fail(`Operation ${op.type} targets the Main Admin account and was refused.`);
    }
    targetedIds.add(id);
    return id;
  };

  for (const op of ops) {
    if (!isPlainObject(op) || typeof op.type !== "string") fail("The update file contains an invalid operation.");
    switch (op.type) {
      case "upsert-account": {
        const record = op.account;
        if (!isPlainObject(record)) fail("An upsert-account operation has no account record.");
        const id = normId(record.employeeId || record.windowsUsername);
        if (!id) fail("An upsert-account operation has no Employee ID.");
        if (mainAdminIds.has(id) || id === "admin" || id === "main_admin") {
          fail("An upsert-account operation targets the Main Admin account and was refused.");
        }
        targetedIds.add(id);
        if (!String(record.fullName || "").trim()) fail(`Account ${id} has no full name.`);
        const department = String(record.department || "").trim();
        if (!departments.includes(department)) fail(`Account ${id} has an invalid department: ${department || "(blank)"}.`);
        const role = String(record.role || "standard_user").trim();
        if (!PANEL_ROLES.includes(role)) fail(`Account ${id} has an invalid role: ${role}.`);
        if (record.validUntil && !Number.isFinite(Date.parse(String(record.validUntil)))) {
          fail(`Account ${id} has an invalid validity date.`);
        }
        if (record.tempPasswordCredential !== undefined && !validTempCredential(record.tempPasswordCredential)) {
          fail(`Account ${id} has an invalid temporary credential.`);
        }
        // A plaintext-looking credential must never ride in the file.
        if (record.passwordCredential !== undefined) {
          fail(`Account ${id} carries a password credential, which update files must never contain.`);
        }
        const existing = findAccount(id);
        if (existing) {
          // Overwrite named fields only; passwordCredential,
          // tempPasswordCredential and desktop-only fields are preserved.
          for (const field of ACCOUNT_FIELDS) {
            if (record[field] !== undefined) existing[field] = record[field];
          }
          existing.employeeId = id;
          existing.windowsUsername = id;
          existing.role = role;
          existing.updatedAt = String(record.updatedAt || nowIso);
          existing.updatedBy = String(record.updatedBy || "web-admin-panel");
          summary.updated += 1;
        } else {
          const account = {};
          for (const field of ACCOUNT_FIELDS) {
            if (record[field] !== undefined) account[field] = record[field];
          }
          account.employeeId = id;
          account.windowsUsername = id;
          account.role = role;
          account.active = record.active !== false;
          account.createdAt = String(record.createdAt || nowIso);
          account.updatedAt = String(record.updatedAt || nowIso);
          account.updatedBy = String(record.updatedBy || "web-admin-panel");
          account.filePermissions = [];
          if (record.tempPasswordCredential) {
            // Refresh the 24 h window from apply time (plan §5.3): the
            // file bridge may have taken longer than the temp password's
            // life since panel creation. Use-once still applies.
            account.tempPasswordCredential = {
              salt: String(record.tempPasswordCredential.salt),
              hash: String(record.tempPasswordCredential.hash),
              expiresAt: new Date(now.getTime() + TEMP_PASSWORD_HOURS * 60 * 60 * 1000).toISOString(),
              createdAt: String(record.tempPasswordCredential.createdAt || nowIso),
              createdBy: String(record.tempPasswordCredential.createdBy || "web-admin-panel"),
              used: false,
            };
          }
          state.registry.subAdmins.push(account);
          summary.added += 1;
        }
        changed.registry = true;
        break;
      }
      case "remove-account": {
        const id = requireTargetId(op);
        const before = state.registry.subAdmins.length;
        state.registry.subAdmins = state.registry.subAdmins.filter(
          (a) => normId(a.employeeId) !== id && normId(a.windowsUsername) !== id,
        );
        if (state.registry.subAdmins.length < before) {
          summary.removed += 1;
          removedIds.push(id);
          changed.registry = true;
        }
        break;
      }
      case "set-validity": {
        const id = requireTargetId(op);
        const validUntil = String(op.validUntil || "");
        if (!Number.isFinite(Date.parse(validUntil))) fail(`set-validity for ${id} has an invalid date.`);
        const account = findAccount(id);
        if (!account) { skipped.push({ type: op.type, employeeId: id, reason: "Account not found in the office registry." }); break; }
        account.validUntil = new Date(validUntil).toISOString();
        account.updatedAt = nowIso;
        account.updatedBy = "web-admin-panel";
        summary.renewed += 1;
        changed.registry = true;
        break;
      }
      case "set-role": {
        const id = requireTargetId(op);
        const role = String(op.role || "").trim();
        if (!PANEL_ROLES.includes(role)) fail(`set-role for ${id} has an invalid role: ${role || "(blank)"}.`);
        const account = findAccount(id);
        if (!account) { skipped.push({ type: op.type, employeeId: id, reason: "Account not found in the office registry." }); break; }
        account.role = role;
        account.updatedAt = nowIso;
        account.updatedBy = "web-admin-panel";
        summary.roleChanged += 1;
        changed.registry = true;
        break;
      }
      case "reset-password": {
        // Batch 3 (plan §5.2): replace the account's temp credential.
        // The 24 h window refreshes from apply time, exactly like a
        // new account's tempPasswordCredential; use-once still applies
        // and the existing passwordCredential is left untouched until
        // the user signs in with the temp password and sets their own.
        const id = requireTargetId(op);
        if (!validTempCredential(op.tempPasswordCredential)) {
          fail(`reset-password for ${id} has an invalid temporary credential.`);
        }
        const account = findAccount(id);
        if (!account) { skipped.push({ type: op.type, employeeId: id, reason: "Account not found in the office registry." }); break; }
        account.tempPasswordCredential = {
          salt: String(op.tempPasswordCredential.salt),
          hash: String(op.tempPasswordCredential.hash),
          expiresAt: new Date(now.getTime() + TEMP_PASSWORD_HOURS * 60 * 60 * 1000).toISOString(),
          createdAt: String(op.tempPasswordCredential.createdAt || nowIso),
          createdBy: String(op.tempPasswordCredential.createdBy || "web-admin-panel"),
          used: false,
        };
        account.updatedAt = nowIso;
        account.updatedBy = "web-admin-panel";
        summary.passwordResets += 1;
        changed.registry = true;
        break;
      }
      case "set-password": {
        // Batch 5: the user set a new password during online sign-in;
        // the server queues the PBKDF2 credential so the same password
        // works at the office after this file is applied. Hash only,
        // never plaintext; the temp credential is cleared.
        const id = requireTargetId(op);
        if (!validTempCredential(op.passwordCredential)) {
          fail(`set-password for ${id} has an invalid password credential.`);
        }
        const account = findAccount(id);
        if (!account) { skipped.push({ type: op.type, employeeId: id, reason: "Account not found in the office registry." }); break; }
        account.passwordCredential = {
          salt: String(op.passwordCredential.salt),
          hash: String(op.passwordCredential.hash),
        };
        delete account.tempPasswordCredential;
        account.updatedAt = nowIso;
        account.updatedBy = id;
        summary.passwordsSet += 1;
        changed.registry = true;
        break;
      }
      case "set-module-access": {
        if (!isPlainObject(op.userDenies) || !isPlainObject(op.departmentDenies)) {
          fail("set-module-access has an invalid rule set.");
        }
        const nextUser = normalizeRuleMap(op.userDenies);
        const nextDept = normalizeRuleMap(op.departmentDenies);
        for (const map of [nextUser, nextDept]) {
          for (const ids of Object.values(map)) {
            const unknown = ids.filter((m) => moduleIds.length && !moduleIds.includes(m));
            if (unknown.length) fail(`set-module-access contains unknown module: ${unknown[0]}.`);
          }
        }
        // Whole-set base-match rule (plan §7.5): the fresh share rules
        // must equal the base the panel exported from, else skip.
        const baseUser = normalizeRuleMap(op.baseUserDenies);
        const baseDept = normalizeRuleMap(op.baseDepartmentDenies);
        if (!sameCanonical(state.moduleAccess.userDenies, baseUser)
          || !sameCanonical(state.moduleAccess.departmentDenies, baseDept)) {
          skipped.push({
            type: op.type,
            reason: "Module access was changed in the office after this file was exported — skipped. Re-import the office state into the panel and re-export.",
          });
          break;
        }
        state.moduleAccess.userDenies = nextUser;
        state.moduleAccess.departmentDenies = nextDept;
        state.moduleAccess.updatedBy = "web-admin-panel";
        summary.moduleAccessUpdated = true;
        changed.moduleAccess = true;
        break;
      }
      case "set-module-grants": {
        if (!isPlainObject(op.grants)) fail("set-module-grants has an invalid grants map.");
        const next = normalizeGrantsMap(op.grants);
        const unknown = Object.keys(next).filter((m) => grantIds.length && !grantIds.includes(m));
        if (unknown.length) fail(`set-module-grants contains unknown module: ${unknown[0]}.`);
        const base = normalizeGrantsMap(op.baseGrants);
        if (!sameCanonical(state.moduleGrants.grants, base)) {
          skipped.push({
            type: op.type,
            reason: "Module grants were changed in the office after this file was exported — skipped. Re-import the office state into the panel and re-export.",
          });
          break;
        }
        state.moduleGrants.grants = next;
        state.moduleGrants.updatedBy = "web-admin-panel";
        summary.moduleGrantsUpdated = true;
        changed.moduleGrants = true;
        break;
      }
      case "set-permissions": {
        const id = requireTargetId(op);
        const rows = normalizePermissionRows(op.rows);
        if (!rows) fail(`set-permissions for ${id} has invalid permission rows.`);
        if (rows.length) state.permissions.users[id] = rows;
        else delete state.permissions.users[id];
        summary.permissionsUpdated = true;
        changed.permissions = true;
        break;
      }
      case "set-department-permissions": {
        const department = String(op.department || "").trim();
        if (!department) fail("set-department-permissions has no department.");
        const rows = normalizePermissionRows(op.rows);
        if (!rows) fail("set-department-permissions has invalid permission rows.");
        if (rows.some((r) => ["materials", "diaWiseSummary"].includes(r.module_id) && r.effect === "allow")) {
          fail("Department permissions cannot grant Fabric Material Code or Dia Wise Summary.");
        }
        if (rows.length) state.permissions.departments[department] = rows;
        else delete state.permissions.departments[department];
        summary.permissionsUpdated = true;
        changed.permissions = true;
        break;
      }
      case "set-company-modules": {
        if (!isPlainObject(op.settings)) fail("set-company-modules has invalid settings.");
        const next = {};
        for (const [moduleId, enabled] of Object.entries(op.settings)) {
          if (/salar|sellary/i.test(moduleId) || !PERMISSION_MODULE_IDS.includes(moduleId)) {
            fail(`set-company-modules contains unknown module: ${moduleId}.`);
          }
          next[moduleId] = enabled === true;
        }
        state.permissions.companySettings = next;
        summary.permissionsUpdated = true;
        changed.permissions = true;
        break;
      }
      case "respond-recovery": {
        const id = requireTargetId(op);
        const requestId = String(op.requestId || "").trim();
        if (!requestId) fail("respond-recovery has no request ID.");
        if (typeof op.approved !== "boolean") fail("respond-recovery has no approved flag.");
        if (op.approved && op.validUntil && !Number.isFinite(Date.parse(String(op.validUntil)))) {
          fail(`respond-recovery for ${id} has an invalid validity date.`);
        }
        const request = state.recoveryRequests.find((r) => String(r.id) === requestId);
        if (request && request.status === "pending") {
          request.status = op.approved ? "approved" : "rejected";
          request.resolvedAt = nowIso;
          request.resolvedBy = "web-admin-panel";
          if (op.approved && op.validUntil) request.newValidUntil = new Date(op.validUntil).toISOString();
          changed.recovery = true;
        }
        if (op.approved) {
          const account = findAccount(id);
          if (account && op.validUntil) {
            account.validUntil = new Date(op.validUntil).toISOString();
            account.updatedAt = nowIso;
            account.updatedBy = "web-admin-panel";
            changed.registry = true;
          } else if (!account) {
            skipped.push({ type: op.type, employeeId: id, reason: "Account not found in the office registry." });
          }
          summary.recoveryApproved += 1;
        } else {
          summary.recoveryRejected += 1;
        }
        break;
      }
      default:
        fail(`Unknown operation type: ${op.type}. The whole file was rejected.`);
    }
  }

  if (baseMismatch) {
    summary.keptOfficeAccountIds = (inputState.registry?.subAdmins || [])
      .map((a) => normId(a.employeeId || a.windowsUsername))
      .filter((id) => id && !targetedIds.has(id))
      .slice(0, 50);
  }

  // Deliberate removals the guarded saves must allow (AGENTS.md
  // data-preservation note): scopes/entries present in the fresh share
  // copy but absent from the new whole-set state.
  const freshScopes = new Set([
    ...Object.keys(normalizeRuleMap(inputState.moduleAccess?.userDenies)),
    ...Object.keys(normalizeRuleMap(inputState.moduleAccess?.departmentDenies)),
  ]);
  const nextScopes = new Set([
    ...Object.keys(state.moduleAccess.userDenies),
    ...Object.keys(state.moduleAccess.departmentDenies),
  ]);
  const removedScopeKeys = [...freshScopes].filter((k) => !nextScopes.has(k));
  const freshGrantIds = new Set(Object.values(normalizeGrantsMap(inputState.moduleGrants?.grants)).flat());
  const nextGrantIds = new Set(Object.values(state.moduleGrants.grants).flat());
  const removedGrantIds = [...freshGrantIds].filter((k) => !nextGrantIds.has(k));

  return { state, summary, skipped, removedIds, removedScopeKeys, removedGrantIds, changed };
}

// Reverse export (plan §8): current office user state for the panel to
// import. Public records only — NO password hashes, NO temp credentials.
function buildReverseState({ registry, moduleAccess, moduleGrants, permissions, recoveryRequests, appliedLog, exportedBy, now = new Date() }) {
  return {
    format: STATE_FORMAT,
    version: 1,
    company: { ...DESKTOP_COMPANY },
    exportedAt: now.toISOString(),
    exportedBy: String(exportedBy || ""),
    registryFingerprint: registryFingerprint(registry),
    departments: [...(registry?.departments || [])],
    accounts: (registry?.subAdmins || [])
      .map(publicAccount)
      .sort((a, b) => a.employeeId.localeCompare(b.employeeId)),
    moduleAccess: {
      userDenies: normalizeRuleMap(moduleAccess?.userDenies),
      departmentDenies: normalizeRuleMap(moduleAccess?.departmentDenies),
    },
    moduleGrants: { grants: normalizeGrantsMap(moduleGrants?.grants) },
    permissions: normalizePermissionsState(permissions),
    recoveryRequests: (Array.isArray(recoveryRequests) ? recoveryRequests : [])
      .filter((r) => r && r.status === "pending")
      .map((r) => ({
        id: String(r.id || ""),
        employeeId: normId(r.employeeId),
        fullName: String(r.fullName || ""),
        previousValidUntil: String(r.previousValidUntil || ""),
        requestedAt: String(r.requestedAt || ""),
        status: "pending",
        note: String(r.note || ""),
      })),
    appliedLog: (Array.isArray(appliedLog) ? appliedLog : []).slice(0, 200).map((e) => ({
      fileId: String(e.fileId || ""),
      appliedAt: String(e.appliedAt || ""),
      appliedByPc: String(e.appliedByPc || ""),
      registryFingerprintAfter: String(e.registryFingerprintAfter || ""),
    })),
  };
}

function stateFilename(now = new Date()) {
  const p = (n) => String(n).padStart(2, "0");
  return `ZBOM-User-State-${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}-${p(now.getHours())}${p(now.getMinutes())}.json`;
}

// ---------------------------------------------------------------------------
// Master sync bridge (1.0.59) — pure helpers. main.cjs owns the share
// reads/writes and the per-master merge/save calls.
// ---------------------------------------------------------------------------

// Salary hard rule: no salary-ish key ever rides in a master file in
// either direction (same recursive strip as api/_masters.cjs).
function stripSalaryKeys(value) {
  if (Array.isArray(value)) return value.map(stripSalaryKeys);
  if (value && typeof value === "object") {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      if (/salar|sellary/i.test(k)) continue;
      out[k] = stripSalaryKeys(v);
    }
    return out;
  }
  return value;
}

function masterRowCount(key, payload) {
  if (!isPlainObject(payload)) return 0;
  if (key === "sapAssistant") {
    return Object.values(payload.tables || {}).reduce(
      (sum, t) => sum + (Array.isArray(t && t.rows) ? t.rows.length : 0), 0);
  }
  return Array.isArray(payload.rows) ? payload.rows.length : 0;
}

// Shape check for a sealed master update before verification.
function validateMasterUpdateFileShape(file) {
  if (!isPlainObject(file)) return { ok: false, message: "The master update file is not valid JSON data." };
  if (file.format !== MASTER_UPDATE_FORMAT) return { ok: false, message: "This is not a ZBOM master update file." };
  if (file.version !== 1) return { ok: false, message: `Unsupported master update file version: ${file.version}.` };
  if (!String(file.fileId || "").trim()) return { ok: false, message: "The master update file has no file ID." };
  if (!MASTER_KEYS.includes(file.master)) return { ok: false, message: `Unknown master in update file: ${file.master || "(blank)"}.` };
  if (!isPlainObject(file.payload)) return { ok: false, message: "The master update file has no master data." };
  if (file.master === "sapAssistant") {
    if (!isPlainObject(file.payload.tables) || !Array.isArray(file.payload.sheetOrder)) {
      return { ok: false, message: "The SAP Assistant data in this file is invalid." };
    }
  } else if (!Array.isArray(file.payload.rows)) {
    return { ok: false, message: "The master data in this file is invalid." };
  }
  if (!masterRowCount(file.master, file.payload)) {
    return { ok: false, message: "The master update file has no rows — refusing to apply an empty master." };
  }
  const companyCheck = checkCompanyIdentity(file);
  if (!companyCheck.ok) {
    return { ok: false, message: companyCheck.message.replace("update file", "master update file") };
  }
  return { ok: true, legacyCompany: companyCheck.legacyCompany };
}

// Office -> panel export: current office master data for the panel to
// import. Manpower salary is stripped before the file is written.
function buildMasterStateExport({ master, payload, sourceFilename, exportedBy, now = new Date() }) {
  const clean = master === "manpower" ? stripSalaryKeys(clone(payload)) : clone(payload);
  return {
    format: MASTER_STATE_FORMAT,
    version: 1,
    company: { ...DESKTOP_COMPANY },
    master,
    exportedAt: now.toISOString(),
    exportedBy: String(exportedBy || ""),
    sourceFilename: String(sourceFilename || ""),
    rowCount: masterRowCount(master, clean),
    payload: clean,
  };
}

function masterStateFilename(master, now = new Date()) {
  const p = (n) => String(n).padStart(2, "0");
  return `ZBOM-Master-State-${master}-${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}-${p(now.getHours())}${p(now.getMinutes())}.json`;
}

module.exports = {
  DESKTOP_COMPANY,
  checkCompanyIdentity,
  UPDATE_FORMAT,
  STATE_FORMAT,
  MASTER_UPDATE_FORMAT,
  MASTER_STATE_FORMAT,
  MASTER_KEYS,
  UPDATE_FILE_MAX_BYTES,
  MASTER_UPDATE_FILE_MAX_BYTES,
  UPDATE_FILENAME_RE,
  ACCOUNT_FIELDS,
  canonicalJson,
  verifyUpdateFile,
  validateUpdateFileShape,
  validateMasterUpdateFileShape,
  stripSalaryKeys,
  masterRowCount,
  buildMasterStateExport,
  masterStateFilename,
  publicAccount,
  registryFingerprint,
  normalizeRuleMap,
  normalizeGrantsMap,
  PERMISSION_MODULE_IDS,
  PERMISSION_ACTIONS,
  normalizePermissionRows,
  normalizePermissionsState,
  applyOps,
  buildReverseState,
  stateFilename,
};
