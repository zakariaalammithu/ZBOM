// /api/admin/* — Remote Admin panel API (ONE serverless function).
//
// Catch-all dispatcher: every admin URL the panel calls
// (/api/admin/state, /api/admin/users, /api/admin/users/create, ...)
// lands here and is dispatched by api/_admin.cjs to the same handlers
// Batch 1 shipped as separate route files. Consolidated in 1.0.53
// because the Vercel Hobby plan allows at most 12 serverless
// functions per deployment and the per-route files broke the deploy.
// Main Admin only (env-var admin HMAC token). Logic: api/_admin.cjs.
"use strict";
module.exports = require("../_admin.cjs").dispatchAdmin;
