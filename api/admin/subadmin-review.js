// POST /api/admin/subadmin-review — approve/reject a sub-admin request.
// Main Admin only (env-var admin HMAC token). Logic: api/_admin.cjs.
"use strict";
module.exports = require("../_admin.cjs").route("subadminReview");
