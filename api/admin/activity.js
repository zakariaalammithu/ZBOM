// GET /api/admin/activity — panel activity log.
// Main Admin only (env-var admin HMAC token). Logic: api/_admin.cjs.
"use strict";
module.exports = require("../_admin.cjs").route("activity");
