// POST /api/admin/users/renew — renew validity (months or custom date).
// Main Admin only (env-var admin HMAC token). Logic: api/_admin.cjs.
"use strict";
module.exports = require("../../_admin.cjs").route("renewUser");
