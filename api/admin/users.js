// GET /api/admin/users — list public profiles (never credentials).
// Main Admin only (env-var admin HMAC token). Logic: api/_admin.cjs.
"use strict";
module.exports = require("../_admin.cjs").route("listUsers");
