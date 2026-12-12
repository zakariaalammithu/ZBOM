// api/_company.cjs — Company foundation helpers (1.0.67, Access
// Management Batch B1).
//
// Underscore-prefixed so Vercel does NOT treat this file as a
// serverless function; it is required by the existing dispatchers
// (the site stays at exactly 5 functions).
//
// Model (approved spec, access-audit-proposal §8-9):
//   * Square Fashions is Company #1 (slug "square-fashions"). Every
//     pre-B1 row belongs to it; the SQL migration backfills
//     company_id (supabase/zbom-company-foundation.sql).
//   * A signed-in profile resolves to ONE company scope. Every
//     private query is filtered by that scope server-side; a
//     cross-company ID answers the same 404 as a missing one.
//   * The Super Admin (env Main Admin identity) manages companies,
//     applications and plans, and keeps full Square Fashions
//     management — but does NOT see another company's private data
//     without an approved, unexpired support-access grant from that
//     company's Company Admin (audit-logged).
//   * Free users (role free_user, company_id null) get the public
//     calculators only (free registration UI/API is Batch B2).
//
// Backward compatibility: until the B1 SQL migration is run, the
// companies table / company_id columns do not exist. Every helper
// here degrades to the pre-B1 Square behaviour instead of crashing:
// writes retry without the new columns, reads retry without the
// company filter, and a legacy profile (no company_id, not a free
// user) resolves to the Square scope. Main Admin env sign-in and
// panel load never depend on the new schema.
"use strict";

const SQUARE_COMPANY = {
  id: null,
  name: "Square Fashions",
  slug: "square-fashions",
  country: "Bangladesh",
  status: "active",
  plan: "free",
};

// Plan is a label only (no pricing in B1). The Super Admin sets it;
// unknown values are refused so the field stays meaningful.
const COMPANY_PLANS = ["free", "standard", "premium", "enterprise"];
const COMPANY_STATUSES = ["active", "closed"];

// Columns added by the B1 migration. A write that fails because one
// of these does not exist yet is retried without them (pre-migration
// Square flows keep working exactly as before).
const NEW_COLUMNS = [
  "company_id", "email", "phone", "country", "company_name",
  "last_active_at",
  // 1.0.92 text username (supabase/zbom-username-password-reset.sql).
  // Writes retry without it pre-SQL; username lookups use direct
  // selects that treat a missing column as "no match" (an eq-filter
  // stripped by selectRows would silently become unfiltered).
  "username", "password_changed_at",
];

function normalizeId(value) {
  return String(value || "").trim().toLowerCase();
}

function slugifyCompany(name) {
  const slug = String(name || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-+$/g, "");
  return slug || "company";
}

function isSquareSlug(slug) {
  return normalizeId(slug) === SQUARE_COMPANY.slug;
}

// True when a Supabase/PostgREST error means "the B1 schema is not
// there yet" (missing table/column), as opposed to a real failure.
// Codes: 42P01 undefined_table, 42703 undefined_column,
// PGRST204 column not in schema cache, PGRST205 table not in schema
// cache. The message check is a fallback for mocks/proxies.
function isMissingSchemaError(error) {
  if (!error) return false;
  const code = String(error.upstreamCode || error.code || "");
  if (["42P01", "42703", "PGRST204", "PGRST205"].includes(code)) return true;
  const message = String(error.message || "");
  return /does not exist|schema cache|Could not find the .* column|relation .* does not exist/i.test(message)
    && /company|companies|audit_log|support_access|company_applications|guest_usage|username|password_reset|column|relation|table/i.test(message);
}

function stripNewColumns(row) {
  if (!row || typeof row !== "object") return row;
  const out = { ...row };
  let stripped = false;
  for (const col of NEW_COLUMNS) {
    if (col in out) { delete out[col]; stripped = true; }
  }
  return stripped ? out : null;
}

function stripColumnsFromList(columns) {
  if (!columns || columns === "*") return columns;
  const kept = String(columns).split(",").map((c) => c.trim())
    .filter((c) => c && !NEW_COLUMNS.includes(c));
  return kept.length ? kept.join(",") : "*";
}

// --- Schema-tolerant db wrappers -------------------------------------
// Each tries the B1 shape first and, only on a missing-schema error,
// retries in the pre-B1 shape. Real errors (network, permission)
// propagate unchanged so callers keep their honest 503 diagnostic.

async function selectRows(db, table, opts = {}) {
  try {
    return await db.select(table, opts);
  } catch (error) {
    if (!isMissingSchemaError(error)) throw error;
    const eq = { ...(opts.eq || {}) };
    let changed = false;
    for (const col of NEW_COLUMNS) {
      if (col in eq) { delete eq[col]; changed = true; }
    }
    const columns = stripColumnsFromList(opts.columns);
    if (columns !== opts.columns) changed = true;
    if (!changed) throw error;
    return db.select(table, { ...opts, eq, columns });
  }
}

async function insertRow(db, table, row) {
  try {
    return await db.insert(table, row);
  } catch (error) {
    if (!isMissingSchemaError(error)) throw error;
    const stripped = stripNewColumns(row);
    if (!stripped) throw error;
    return db.insert(table, stripped);
  }
}

async function updateRows(db, table, eq, patch, opts) {
  try {
    return await db.update(table, eq, patch, opts);
  } catch (error) {
    if (!isMissingSchemaError(error)) throw error;
    const cleanEq = { ...(eq || {}) };
    for (const col of NEW_COLUMNS) delete cleanEq[col];
    const stripped = stripNewColumns(patch) || patch;
    const cleanOpts = opts && opts.isNull
      ? { ...opts, isNull: opts.isNull.filter((c) => !NEW_COLUMNS.includes(c)) }
      : opts;
    return db.update(table, cleanEq, stripped, cleanOpts);
  }
}

// upsert with a legacy conflict target: post-migration the unique
// key is composite (company_id,key); pre-migration it is the old
// single column. `legacyOnConflict` may be null when there is no
// pre-B1 equivalent (new tables) — then the error propagates.
async function upsertRow(db, table, row, onConflict, legacyOnConflict) {
  try {
    return await db.upsert(table, row, onConflict);
  } catch (error) {
    if (!isMissingSchemaError(error) || !legacyOnConflict) throw error;
    const stripped = stripNewColumns(row) || row;
    return db.upsert(table, stripped, legacyOnConflict);
  }
}

async function removeRows(db, table, eq, opts) {
  try {
    return await db.remove(table, eq, opts);
  } catch (error) {
    if (!isMissingSchemaError(error)) throw error;
    const cleanEq = { ...(eq || {}) };
    for (const col of NEW_COLUMNS) delete cleanEq[col];
    const cleanOpts = opts && opts.isNull
      ? { ...opts, isNull: opts.isNull.filter((c) => !NEW_COLUMNS.includes(c)) }
      : opts;
    return db.remove(table, cleanEq, cleanOpts);
  }
}

// --- Company scope ----------------------------------------------------
// A scope is { companyId, slug, name, status, plan, isSquare, isFree,
// closed, legacy }. companyId is null in two cases: a free user (no
// company at all) and legacy Square mode before the migration (the
// Square row id is not known yet; rows with company_id null are
// Square rows). isSquare/isFree disambiguate.

function squareScope(companyRow) {
  return {
    companyId: (companyRow && companyRow.id) || null,
    slug: SQUARE_COMPANY.slug,
    name: (companyRow && companyRow.name) || SQUARE_COMPANY.name,
    status: (companyRow && companyRow.status) || "active",
    plan: (companyRow && companyRow.plan) || "free",
    isSquare: true,
    isFree: false,
    closed: Boolean(companyRow && companyRow.status === "closed"),
    legacy: !companyRow,
  };
}

function freeScope() {
  return {
    companyId: null,
    slug: null,
    name: "",
    status: "active",
    plan: "free",
    isSquare: false,
    isFree: true,
    closed: false,
    legacy: false,
  };
}

function scopeFromCompanyRow(row) {
  if (!row) return squareScope(null);
  if (isSquareSlug(row.slug)) return squareScope(row);
  return {
    companyId: row.id || null,
    slug: row.slug || "",
    name: row.name || "",
    status: row.status || "active",
    plan: row.plan || "free",
    isSquare: false,
    isFree: false,
    closed: row.status === "closed",
    legacy: false,
  };
}

function companyView(scopeOrRow) {
  if (!scopeOrRow) return null;
  if (scopeOrRow.isFree) return null;
  return {
    id: scopeOrRow.companyId || scopeOrRow.id || null,
    name: scopeOrRow.name || "",
    slug: scopeOrRow.slug || "",
    status: scopeOrRow.status || "active",
    plan: scopeOrRow.plan || "free",
  };
}

// Does a stored row belong to this scope? A row with no company_id
// is a legacy Square row (pre-migration / not yet backfilled): it is
// visible to the Square scope only, never to another company and
// never to a free user.
function rowMatchesScope(row, scope) {
  if (!row || !scope || scope.isFree) return false;
  const rowCompanyId = row.company_id || null;
  if (!rowCompanyId) return scope.isSquare === true;
  if (scope.companyId) return String(rowCompanyId) === String(scope.companyId);
  // Legacy Square scope (Square id unknown): a row that already has
  // a company_id cannot be proven to be Square's, so it stays hidden
  // until the scope resolves the Square row. Session resolution
  // loads the Square company whenever the table exists, so this
  // only bites in the pre-migration window where no row has one.
  return false;
}

function filterRowsForScope(rows, scope) {
  return (rows || []).filter((row) => rowMatchesScope(row, scope));
}

// Load one company row; null when the table/row is absent (including
// pre-migration). Real database failures propagate.
async function loadCompany(db, { id, slug } = {}) {
  if (!db || (!id && !slug)) return null;
  try {
    const rows = await db.select("companies", {
      eq: id ? { id } : { slug: normalizeId(slug) },
      limit: 1,
    });
    return (rows && rows[0]) || null;
  } catch (error) {
    // Pre-migration (no companies table) and transient failures both
    // degrade to "company row unknown": callers fall back to the
    // legacy Square scope or keep the profile's company_id, and the
    // data queries themselves still surface an honest 503.
    if (!isMissingSchemaError(error)) {
      console.log("ZBOM company lookup failed: " + error.message);
    }
    return null;
  }
}

async function loadSquareCompany(db) {
  return loadCompany(db, { slug: SQUARE_COMPANY.slug });
}

// Resolve the scope for a profile row. Free users have no company.
// A profile with company_id loads its company (closed status etc.);
// a legacy profile without one is Square Fashions.
async function scopeForProfile(db, profile) {
  if (!profile) return freeScope();
  if (profile.role === "free_user") return freeScope();
  if (profile.company_id) {
    const row = await loadCompany(db, { id: profile.company_id });
    if (row) return scopeFromCompanyRow(row);
    // Company row missing (deleted / pre-migration inconsistency):
    // keep the id so queries stay scoped to it and match nothing
    // else — fail closed, never fall back to Square data.
    return {
      companyId: profile.company_id,
      slug: "",
      name: profile.company_name || profile.company || "",
      status: "active",
      plan: "free",
      isSquare: false,
      isFree: false,
      closed: false,
      legacy: false,
    };
  }
  const square = await loadSquareCompany(db);
  return squareScope(square);
}

// Pick the right profile when an Employee ID exists in more than one
// company. Token company claim (cid) wins; otherwise prefer the
// Square/legacy row so pre-B1 tokens keep working.
function pickProfileCandidate(rows, companyIdClaim) {
  const list = (rows || []).filter(Boolean);
  if (!list.length) return null;
  if (companyIdClaim) {
    const match = list.find((r) => String(r.company_id || "") === String(companyIdClaim));
    if (match) return match;
  }
  if (list.length === 1) return list[0];
  return list.find((r) => !r.company_id && r.role !== "free_user")
    || list.find((r) => r.role === "free_user")
    || list[0];
}

// Insert-or-update without a composite ON CONFLICT target: find the
// existing row by `matchEq` (already scope-verified by the caller),
// update it by `updateEq`, otherwise insert. Works before and after
// the migration and with the test mocks.
async function saveScopedRow(db, table, row, matchEq, updateEq) {
  const existing = await selectRows(db, table, { eq: matchEq, limit: 1 });
  if (existing && existing[0]) {
    const updated = await updateRows(db, table, updateEq || matchEq, row);
    return (updated && updated[0]) || { ...existing[0], ...row };
  }
  return insertRow(db, table, row);
}

// --- Audit ------------------------------------------------------------
// Best effort: auditing must never break the action itself, and the
// audit_log table does not exist before the migration.
async function audit(db, { companyId = null, actor = "", action, detail = {} } = {}) {
  if (!db || !action) return false;
  try {
    await db.insert("audit_log", {
      company_id: companyId || null,
      actor: String(actor || ""),
      action: String(action),
      detail: detail || {},
      created_at: new Date().toISOString(),
    });
    return true;
  } catch (error) {
    console.log("ZBOM audit log failed: " + error.message);
    return false;
  }
}

// --- Support access ---------------------------------------------------
// An approved grant whose window covers `now` is the ONLY way the
// Super Admin may read another company's private data.
function supportGrantIsActive(grant, now = new Date()) {
  if (!grant || grant.status !== "approved") return false;
  const starts = Date.parse(grant.starts_at || "");
  const expires = Date.parse(grant.expires_at || "");
  const t = now.getTime();
  if (!Number.isFinite(expires) || expires <= t) return false;
  if (Number.isFinite(starts) && starts > t) return false;
  return true;
}

async function hasActiveSupportGrant(db, companyId, now = new Date()) {
  if (!db || !companyId) return false;
  let rows;
  try {
    rows = await db.select("support_access_grants", {
      eq: { company_id: companyId, status: "approved" },
      order: { column: "expires_at", ascending: false },
      limit: 20,
    });
  } catch (error) {
    // Fail closed: no readable grant table = no support access.
    if (!isMissingSchemaError(error)) {
      console.log("ZBOM support grant lookup failed: " + error.message);
    }
    return false;
  }
  return (rows || []).some((grant) => supportGrantIsActive(grant, now));
}

function supportGrantView(row) {
  if (!row) return null;
  return {
    id: row.id,
    companyId: row.company_id || null,
    requestedBy: row.requested_by || "",
    approvedBy: row.approved_by || null,
    reason: row.reason || "",
    durationHours: Number(row.duration_hours) || 24,
    startsAt: row.starts_at || null,
    expiresAt: row.expires_at || null,
    status: row.status || "pending",
    createdAt: row.created_at || "",
    updatedAt: row.updated_at || "",
  };
}

function companyRowView(row, extra = {}) {
  if (!row) return null;
  return {
    id: row.id,
    name: row.name || "",
    slug: row.slug || "",
    country: row.country || "",
    status: row.status || "active",
    plan: row.plan || "free",
    createdAt: row.created_at || "",
    updatedAt: row.updated_at || "",
    createdBy: row.created_by || "",
    ...extra,
  };
}

function applicationView(row) {
  if (!row) return null;
  return {
    id: row.id,
    applicantName: row.applicant_name || "",
    email: row.email || "",
    phone: row.phone || "",
    companyName: row.company_name || "",
    country: row.country || "",
    department: row.department || "",
    message: row.message || "",
    status: row.status || "pending",
    reviewedBy: row.reviewed_by || null,
    reviewedAt: row.reviewed_at || null,
    companyId: row.company_id || null,
    createdAt: row.created_at || "",
  };
}

// Public application validation. Errors are deliberately generic and
// identical in shape whatever field failed, so the endpoint cannot
// be used to probe which emails/companies already exist.
const APPLICATION_FAIL = {
  ok: false,
  message: "Please complete the application with a valid name, email, phone, company name and country.",
};

function validateApplicationInput(body) {
  const input = {
    applicantName: String((body && body.applicantName) || "").trim().slice(0, 120),
    email: normalizeId(body && body.email).slice(0, 200),
    phone: String((body && body.phone) || "").trim().slice(0, 40),
    companyName: String((body && body.companyName) || "").trim().slice(0, 160),
    country: String((body && body.country) || "").trim().slice(0, 80),
    department: String((body && body.department) || "").trim().slice(0, 80),
    message: String((body && body.message) || "").trim().slice(0, 1000),
  };
  const emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(input.email);
  if (!input.applicantName || !emailOk || !input.phone
    || !input.companyName || !input.country) {
    return { ok: false, message: APPLICATION_FAIL.message };
  }
  return { ok: true, input };
}

// Small in-memory rate limiter for the public application endpoint
// (per serverless instance, like the login limiter — a speed bump
// against spam, not a distributed lockout).
function createRateLimiter({ max = 5, windowMs = 60 * 60 * 1000, now = () => Date.now() } = {}) {
  const hits = new Map();
  function prune(key) {
    const cutoff = now() - windowMs;
    const list = (hits.get(key) || []).filter((t) => t > cutoff);
    if (list.length) hits.set(key, list);
    else hits.delete(key);
    return list;
  }
  return {
    isBlocked(key) {
      return prune(String(key || "unknown")).length >= max;
    },
    record(key) {
      const k = String(key || "unknown");
      const list = prune(k);
      list.push(now());
      hits.set(k, list);
      return list.length;
    },
  };
}

module.exports = {
  SQUARE_COMPANY,
  COMPANY_PLANS,
  COMPANY_STATUSES,
  NEW_COLUMNS,
  normalizeId,
  slugifyCompany,
  isSquareSlug,
  isMissingSchemaError,
  stripNewColumns,
  selectRows,
  insertRow,
  updateRows,
  upsertRow,
  removeRows,
  saveScopedRow,
  squareScope,
  freeScope,
  scopeFromCompanyRow,
  companyView,
  rowMatchesScope,
  filterRowsForScope,
  loadCompany,
  loadSquareCompany,
  scopeForProfile,
  pickProfileCandidate,
  audit,
  supportGrantIsActive,
  hasActiveSupportGrant,
  supportGrantView,
  companyRowView,
  applicationView,
  validateApplicationInput,
  APPLICATION_FAIL,
  createRateLimiter,
};
