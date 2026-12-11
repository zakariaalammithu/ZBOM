// GET /api/admin/state — sync state + pending ops for the panel.
// Main Admin only (env-var admin HMAC token). Logic: api/_admin.cjs.
"use strict";
module.exports = require("../_admin.cjs").route("getState");
