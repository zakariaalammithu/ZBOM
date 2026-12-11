// POST /api/admin/users/role — set standard_user / power_user.
// Main Admin only (env-var admin HMAC token). Logic: api/_admin.cjs.
"use strict";
module.exports = require("../../_admin.cjs").route("setRole");
