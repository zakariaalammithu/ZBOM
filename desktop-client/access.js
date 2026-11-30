// access.js — shared access + temporary-password validation logic.
// Single source of truth for password hashing/matching and for the
// temporary-password lifecycle (generate, check, expire, use-once).
// The main process requires this module directly. The renderer reaches the
// same logic through the preload bridge (erp.getTempPasswordStatus), so the
// Admin panel shows a credential's status using this code — never a copy.
// No password value, hash or salt is ever sent to the renderer.
const crypto = require("crypto");

const TEMP_PASSWORD_HOURS = 24;
const TEMP_PASSWORD_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const TEMP_PASSWORD_LENGTH = 10;

function hashPassword(password, salt = crypto.randomBytes(16).toString("hex")) {
  const hash = crypto.pbkdf2Sync(String(password), salt, 150000, 32, "sha256").toString("hex");
  return { salt, hash };
}

function passwordMatches(password, credential) {
  if (!credential?.salt || !credential?.hash) return false;
  const calculated = hashPassword(password, credential.salt).hash;
  const calculatedBuffer = Buffer.from(calculated, "hex");
  const storedBuffer = Buffer.from(credential.hash, "hex");
  return calculatedBuffer.length === storedBuffer.length
    && crypto.timingSafeEqual(calculatedBuffer, storedBuffer);
}

function generateTempPasswordValue() {
  let value = "";
  for (let i = 0; i < TEMP_PASSWORD_LENGTH; i += 1) {
    value += TEMP_PASSWORD_ALPHABET[crypto.randomInt(TEMP_PASSWORD_ALPHABET.length)];
  }
  return value;
}

function buildTempCredential(tempPassword, createdBy) {
  const now = Date.now();
  return {
    ...hashPassword(tempPassword),
    expiresAt: new Date(now + TEMP_PASSWORD_HOURS * 60 * 60 * 1000).toISOString(),
    createdAt: new Date(now).toISOString(),
    createdBy: createdBy || "",
    used: false,
  };
}

// Old-format temp credentials (salt+hash only, no expiresAt/used) are still
// honored: they carry no expiry to enforce, but the first successful use
// upgrades them to the full format and marks them used, so they can never
// be reused. A credential without a salt/hash is not a credential at all.
function normalizeTempCredential(temp) {
  if (!temp || typeof temp !== "object") return null;
  if (!temp.salt || !temp.hash) return null;
  return {
    salt: temp.salt,
    hash: temp.hash,
    expiresAt: typeof temp.expiresAt === "string" ? temp.expiresAt : "",
    createdAt: typeof temp.createdAt === "string" ? temp.createdAt : "",
    createdBy: typeof temp.createdBy === "string" ? temp.createdBy : "",
    used: temp.used === true,
    usedAt: typeof temp.usedAt === "string" ? temp.usedAt : "",
  };
}

// Single decision point for a temp-password sign-in attempt.
// Returns { status: "ok"|"missing"|"used"|"expired"|"mismatch", error }.
// "ok" means the password matches and the credential is live; the caller
// marks it used (normalize + used=true + usedAt) and saves. The main
// password is never touched by this path.
function checkTempCredential(temp, password, nowMs = Date.now()) {
  const normalized = normalizeTempCredential(temp);
  if (!normalized) return { status: "missing", error: "" };
  if (normalized.used) {
    return { status: "used", error: "This temporary password has already been used. Please ask the Main Admin for a new one." };
  }
  if (normalized.expiresAt && Date.parse(normalized.expiresAt) <= nowMs) {
    return { status: "expired", error: "This temporary password has expired. Please ask the Main Admin for a new one." };
  }
  if (!passwordMatches(password, normalized)) return { status: "mismatch", error: "" };
  return { status: "ok", error: "" };
}

// Status of a stored temp credential, for the Admin panel display.
// Never includes the password, the hash or the salt.
function tempCredentialStatus(temp, nowMs = Date.now()) {
  const normalized = normalizeTempCredential(temp);
  if (!normalized) return { hasTemp: false, used: false, expired: false, expiresAt: "", createdAt: "", createdBy: "" };
  const expired = Boolean(normalized.expiresAt) && Date.parse(normalized.expiresAt) <= nowMs;
  return {
    hasTemp: true,
    used: normalized.used,
    expired,
    expiresAt: normalized.expiresAt,
    createdAt: normalized.createdAt,
    createdBy: normalized.createdBy,
  };
}

function tempPasswordForAccount(registry, account, isMainAdmin) {
  return isMainAdmin ? registry.mainAdminTempPassword : account?.tempPasswordCredential;
}

function setTempPasswordForAccount(registry, account, isMainAdmin, credential) {
  if (isMainAdmin) registry.mainAdminTempPassword = credential;
  else if (account) account.tempPasswordCredential = credential;
}

module.exports = {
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
};
