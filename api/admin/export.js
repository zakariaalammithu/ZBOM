// POST /api/admin/export — sign + download the sealed update file.
// Main Admin only (env-var admin HMAC token). Logic: api/_admin.cjs.
"use strict";
module.exports = require("../_admin.cjs").route("exportUpdate");
