// POST /api/admin/recovery-requests/respond — approve/reject a recovery request.
// Main Admin only (env-var admin HMAC token). Logic: api/_admin.cjs.
"use strict";
module.exports = require("../../_admin.cjs").route("respondRecovery");
