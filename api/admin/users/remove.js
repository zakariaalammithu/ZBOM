// POST /api/admin/users/remove — remove account (reason required).
// Main Admin only (env-var admin HMAC token). Logic: api/_admin.cjs.
"use strict";
module.exports = require("../../_admin.cjs").route("removeUser");
