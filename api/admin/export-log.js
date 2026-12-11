// GET /api/admin/export-log — export history.
// Main Admin only (env-var admin HMAC token). Logic: api/_admin.cjs.
"use strict";
module.exports = require("../_admin.cjs").route("exportLog");
