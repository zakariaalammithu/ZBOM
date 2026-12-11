// POST /api/admin/users/create — create account, generated temp password shown once.
// Main Admin only (env-var admin HMAC token). Logic: api/_admin.cjs.
"use strict";
module.exports = require("../../_admin.cjs").route("createUser");
