// GET /api/admin/recovery-requests — list recovery requests.
// Main Admin only (env-var admin HMAC token). Logic: api/_admin.cjs.
"use strict";
const admin = require("../_admin.cjs");
module.exports = admin.route("listRecoveryRequests");
