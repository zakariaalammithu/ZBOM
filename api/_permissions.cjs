// api/_permissions.cjs — allow-based permission engine (1.0.71,
// Access Management Batch D; audit §8.5/§8.8).
//
// Underscore-prefixed: NOT a serverless function (5-function limit).
//
// Model: every private module has six actions. Access is ALLOW-based:
// a user may do an action only when an allow resolves for it.
// Resolution order (audit §8.5):
//   1. closed company / company-disabled module  -> denied
//   2. user-specific deny                        -> denied
//   3. user-specific allow                       -> allowed
//   4. department deny (any of the user's depts) -> denied
//   5. department allow                          -> allowed
//   6. role default                              -> allowed/denied
//   7. otherwise                                 -> denied
//
// Migration mapping (nobody loses current access):
//   * Role defaults reproduce today's role behaviour: standard
//     view+download, power/department-head +upload+edit, master
//     +delete, admin/company-admin all actions (except the two
//     grant-locked modules below).
//   * Legacy deny rules (module_access) become explicit deny
//     overrides for every action of that module — applied only
//     where no new explicit user/department row exists for that
//     module+action, so a matrix edit supersedes the legacy rule.
//   * Legacy grants (module_grants) become explicit user allows
//     for Fabric Material Code / Dia Wise Summary (view+download,
//     plus upload/edit when the role generally uploads).
//   * Grant-locked modules (materials, diaWiseSummary) have NO
//     role default and NO department allow: only an explicit
//     per-user allow (or the Main Admin) opens them. Dia Wise in
//     Square is granted by the Main Admin only; in another company
//     its Company Admin grants it (enforced in api/_admin.cjs).
//   * Salary is NOT a permission and never appears here: salary is
//     Main-Admin-only on the desktop and never online (1.0.66).
//     Any salary module id in input is rejected.
//   * Guest/free users never reach this engine for private modules
//     (calculators only, Batches A/B); calculator modules resolve
//     view+download for every signed-in role.
//
// Storage (supabase/zbom-permissions.sql): user_permissions,
// department_permissions, company_module_settings — all
// company-scoped. Until that SQL is run the loader reports
// available:false and callers keep the exact pre-D deny/grant
// behaviour; the permission admin routes answer an honest 503
// naming the SQL file.
"use strict";

const companyModule = require("./_company.cjs");

const PERMISSION_ACTIONS = ["view", "upload", "download", "edit", "delete", "manage"];
const ACTION_LABELS = {
  view: "View", upload: "Upload", download: "Download",
  edit: "Edit", delete: "Delete", manage: "Manage",
};

// The 15 module-access modules (desktop MODULE_ACCESS_MODULES) plus
// department files and administration as file/admin surfaces.
const PERMISSION_MODULES = [
  { id: "materials", label: "Fabric Material Code", grantLocked: true },
  { id: "codeRequirement", label: "Code Requirement File" },
  { id: "zkngMaterialUpload", label: "ZKNG Material Upload File" },
  { id: "lsmwBomUpload", label: "LSMW BOM Upload File" },
  { id: "routingUploadFormat", label: "ROUTING Upload File" },
  { id: "characteristicsUpload", label: "Characteristics Upload File" },
  { id: "sapAssistant", label: "SAP Assistant" },
  { id: "summary", label: "Circular Knitting Summary" },
  { id: "diaWiseSummary", label: "Dia Wise Summary", grantLocked: true },
  { id: "subcontractStatus", label: "Subcontract Status" },
  { id: "manpower", label: "Knitting Team" },
  { id: "machineProfile", label: "Machine Profile" },
  { id: "knittingSop", label: "Knitting SOP" },
  { id: "productionCalculation", label: "Production Calculation", calculator: true },
  { id: "ydStripeCalculator", label: "YD Stripe Calculator", calculator: true },
  { id: "fleeceCalculation", label: "Fabric Yarn Calculation", calculator: true },
  { id: "departmentFiles", label: "Department Files" },
  { id: "administration", label: "Administration" },
  // Master File Upload (one-workbook upload): explicit per-user
  // Allow only. No role/department default except Admin/Main Admin.
  { id: "masterFileUpload", label: "Master File Upload", explicitOnly: true },
];
const PERMISSION_MODULE_IDS = PERMISSION_MODULES.map((m) => m.id);
const MODULE_BY_ID = Object.fromEntries(PERMISSION_MODULES.map((m) => [m.id, m]));
const GRANT_LOCKED_MODULE_IDS = PERMISSION_MODULES.filter((m) => m.grantLocked).map((m) => m.id);
const CALCULATOR_MODULE_IDS = PERMISSION_MODULES.filter((m) => m.calculator).map((m) => m.id);

const SQL_FILE = "supabase/zbom-permissions.sql";
const PRE_SQL_MESSAGE = "Allow-based permissions are not set up yet. "
  + "Run " + SQL_FILE + " in the Supabase SQL editor, then reload. "
  + "Until then the existing module access and grants rules keep working.";

function normalizeId(value) {
  return String(value || "").trim().toLowerCase();
}
function departmentSlug(department) {
  return String(department || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}
function isSalaryModuleId(moduleId) {
  return /salar|sellary/i.test(String(moduleId || ""));
}

// Role defaults reproducing pre-D behaviour (see header). Returns
// { moduleId: [actions] }. Grant-locked modules get nothing for
// every role below Main Admin; administration is admin-only
// (department head: view, matching its department-control scope).
function roleDefaultActions(role) {
  const r = String(role || "standard_user");
  const base = {
    standard_user: ["view", "download"],
    power_user: ["view", "download", "upload", "edit"],
    department_head: ["view", "download", "upload", "edit"],
    master_user: ["view", "download", "upload", "edit", "delete"],
    admin: PERMISSION_ACTIONS.slice(),
    company_admin: PERMISSION_ACTIONS.slice(),
  }[r] || ["view", "download"];
  const out = {};
  for (const mod of PERMISSION_MODULES) {
    if (mod.calculator) { out[mod.id] = ["view", "download"]; continue; }
    if (mod.grantLocked) { out[mod.id] = []; continue; }
    if (mod.explicitOnly) { out[mod.id] = (r === "admin" || r === "company_admin") ? PERMISSION_ACTIONS.slice() : []; continue; }
    if (mod.id === "administration") {
      out[mod.id] = (r === "admin" || r === "company_admin")
        ? PERMISSION_ACTIONS.slice()
        : r === "department_head" ? ["view"] : [];
      continue;
    }
    out[mod.id] = base.slice();
  }
  return out;
}

// Legacy grant -> allow actions: view+download always, upload/edit
// when the role generally uploads (a granted power user could
// upload Dia data before; a granted standard user could not).
function legacyGrantActions(role) {
  const actions = ["view", "download"];
  const defaults = roleDefaultActions(role);
  if ((defaults.manpower || []).includes("upload")) actions.push("upload", "edit");
  if ((defaults.manpower || []).includes("delete")) actions.push("delete");
  return actions;
}

function rowsToMap(rows, keyOf) {
  // rows: [{module_id, action, effect, ...}] -> Map key -> Map
  // "module|action" -> effect. Deny wins if duplicates disagree.
  const out = new Map();
  for (const row of rows || []) {
    if (!row || !MODULE_BY_ID[row.module_id] || !PERMISSION_ACTIONS.includes(row.action)) continue;
    const key = keyOf(row);
    if (!key) continue;
    if (!out.has(key)) out.set(key, new Map());
    const inner = out.get(key);
    const cell = row.module_id + "|" + row.action;
    if (row.effect === "deny" || !inner.has(cell)) inner.set(cell, row.effect === "deny" ? "deny" : "allow");
  }
  return out;
}

// Effective permission matrix for one user.
// input: { role, employeeId, departments:[names], isMainAdmin,
//   closed, isFree, userRows, departmentRows, companySettings,
//   legacy: { userDenies, departmentDenies, grants } }
function effectivePermissions(input = {}) {
  const matrix = {};
  const defaults = roleDefaultActions(input.role);
  if (input.isMainAdmin) {
    for (const mod of PERMISSION_MODULES) {
      matrix[mod.id] = Object.fromEntries(PERMISSION_ACTIONS.map((a) => [a, true]));
    }
    return matrix;
  }
  const employeeId = normalizeId(input.employeeId);
  const deptSlugs = [...new Set((input.departments || []).map(departmentSlug).filter(Boolean))];
  const userMap = rowsToMap(input.userRows, (r) => normalizeId(r.employee_id))
    .get(employeeId) || new Map();
  const deptMaps = deptSlugs.map((slug) =>
    rowsToMap(input.departmentRows, (r) => departmentSlug(r.department)).get(slug) || new Map());
  const settings = {};
  for (const row of input.companySettings || []) {
    if (row && MODULE_BY_ID[row.module_id]) settings[row.module_id] = row.enabled !== false;
  }
  const legacy = input.legacy || {};
  const legacyUserDenies = (legacy.userDenies && legacy.userDenies[employeeId]) || [];
  const legacyDeptDenies = new Set();
  for (const slug of deptSlugs) {
    for (const id of (legacy.departmentDenies && legacy.departmentDenies[slug]) || []) {
      legacyDeptDenies.add(id);
    }
  }
  const legacyGrants = legacy.grants || {};
  const grantActions = legacyGrantActions(input.role);

  for (const mod of PERMISSION_MODULES) {
    matrix[mod.id] = {};
    const companyDisabled = settings[mod.id] === false;
    const hasLegacyGrant = mod.grantLocked && employeeId
      && Array.isArray(legacyGrants[mod.id])
      && legacyGrants[mod.id].map(normalizeId).includes(employeeId);
    for (const action of PERMISSION_ACTIONS) {
      const cell = mod.id + "|" + action;
      let allowed;
      if (input.closed || companyDisabled) {
        allowed = false;
      } else if (input.isFree) {
        allowed = Boolean(mod.calculator) && (action === "view" || action === "download");
      } else if (userMap.has(cell)) {
        allowed = userMap.get(cell) === "allow";
      } else if (hasLegacyGrant && grantActions.includes(action)) {
        // Explicit legacy grant = user allow (migration mapping).
        allowed = true;
      } else if (legacyUserDenies.includes(mod.id)) {
        // Legacy deny = explicit deny override (all actions).
        allowed = false;
      } else if (!mod.grantLocked && deptMaps.some((m) => m.get(cell) === "deny")) {
        allowed = false;
      } else if (!mod.grantLocked && !mod.explicitOnly && deptMaps.some((m) => m.get(cell) === "allow")) {
        allowed = true;
      } else if (legacyDeptDenies.has(mod.id) && !mod.grantLocked) {
        allowed = false;
      } else {
        // Grant-locked: no department/role path — only the explicit
        // user allow / legacy grant above (strict, per spec).
        allowed = (defaults[mod.id] || []).includes(action);
      }
      matrix[mod.id][action] = allowed;
    }
  }
  return matrix;
}

function can(matrix, moduleId, action = "view") {
  return Boolean(matrix && matrix[moduleId] && matrix[moduleId][action] === true);
}

// Validate a matrix edit from the admin UI:
// { moduleId: { action: "allow"|"deny"|null } } — null/absent =
// inherit (no explicit row). Returns { ok, rows:[{module_id,
// action, effect}] } or { ok:false, message }.
function validateMatrixInput(matrix) {
  if (!matrix || typeof matrix !== "object" || Array.isArray(matrix)) {
    return { ok: false, message: "Permissions must be an object." };
  }
  const rows = [];
  for (const [moduleId, actions] of Object.entries(matrix)) {
    if (isSalaryModuleId(moduleId)) {
      return { ok: false, message: "Salary is visible to the Main Admin only (desktop) and can never be granted as a permission." };
    }
    if (!MODULE_BY_ID[moduleId]) {
      return { ok: false, message: "Unknown module: " + moduleId };
    }
    if (!actions || typeof actions !== "object" || Array.isArray(actions)) {
      return { ok: false, message: "Permissions for " + moduleId + " must be an object." };
    }
    for (const [action, effect] of Object.entries(actions)) {
      if (!PERMISSION_ACTIONS.includes(action)) {
        return { ok: false, message: "Unknown action: " + action };
      }
      if (effect === null || effect === undefined || effect === "" || effect === "inherit") continue;
      if (effect !== "allow" && effect !== "deny") {
        return { ok: false, message: "Permission must be allow, deny or inherit." };
      }
      rows.push({ module_id: moduleId, action, effect });
    }
  }
  return { ok: true, rows };
}

// Explicit rows -> matrix shape for the UI (inherit where absent).
function rowsToMatrix(rows) {
  const matrix = {};
  for (const mod of PERMISSION_MODULES) {
    matrix[mod.id] = Object.fromEntries(PERMISSION_ACTIONS.map((a) => [a, "inherit"]));
  }
  for (const row of rows || []) {
    if (MODULE_BY_ID[row.module_id] && PERMISSION_ACTIONS.includes(row.action)) {
      matrix[row.module_id][row.action] = row.effect === "deny" ? "deny" : "allow";
    }
  }
  return matrix;
}

// Preview diff between two effective matrices: what the user gains
// and loses if the edit is saved (audit §8.8 preview).
function diffMatrices(before, after) {
  const gained = [];
  const lost = [];
  for (const mod of PERMISSION_MODULES) {
    for (const action of PERMISSION_ACTIONS) {
      const b = can(before, mod.id, action);
      const a = can(after, mod.id, action);
      if (a && !b) gained.push({ moduleId: mod.id, moduleLabel: mod.label, action });
      if (b && !a) lost.push({ moduleId: mod.id, moduleLabel: mod.label, action });
    }
  }
  return { gained, lost };
}

function isMissingPermissionSchema(error) {
  if (!error) return false;
  const code = String(error.upstreamCode || error.code || "");
  if (["42P01", "42703", "PGRST204", "PGRST205"].includes(code)) return true;
  const message = String(error.message || "");
  return /user_permissions|department_permissions|company_module_settings/.test(message)
    && /does not exist|schema cache|Could not find/i.test(message);
}

// Load all permission rows for one company scope. Returns
// { available:true, userRows, departmentRows, companySettings } or
// { available:false } before the SQL migration. Real DB errors
// propagate (caller decides 503 vs legacy fallback).
async function loadPermissionState(db, scope) {
  if (!db) return { available: false, userRows: [], departmentRows: [], companySettings: [] };
  try {
    const [userRows, departmentRows, companySettings] = await Promise.all([
      db.select("user_permissions", {}),
      db.select("department_permissions", {}),
      db.select("company_module_settings", {}),
    ]);
    const inScope = (rows) => (rows || []).filter((r) => companyModule.rowMatchesScope(r, scope));
    return {
      available: true,
      userRows: inScope(userRows),
      departmentRows: inScope(departmentRows),
      companySettings: inScope(companySettings),
    };
  } catch (error) {
    if (isMissingPermissionSchema(error)) {
      return { available: false, userRows: [], departmentRows: [], companySettings: [] };
    }
    throw error;
  }
}

module.exports = {
  PERMISSION_ACTIONS,
  ACTION_LABELS,
  PERMISSION_MODULES,
  PERMISSION_MODULE_IDS,
  MODULE_BY_ID,
  GRANT_LOCKED_MODULE_IDS,
  CALCULATOR_MODULE_IDS,
  SQL_FILE,
  PRE_SQL_MESSAGE,
  normalizeId,
  departmentSlug,
  isSalaryModuleId,
  roleDefaultActions,
  legacyGrantActions,
  effectivePermissions,
  can,
  validateMatrixInput,
  rowsToMatrix,
  diffMatrices,
  isMissingPermissionSchema,
  loadPermissionState,
};
