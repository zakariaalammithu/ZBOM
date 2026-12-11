// /api/admin/* — Remote Admin panel API (ONE serverless function).
//
// Every admin URL the panel calls (/api/admin/state, /api/admin/users,
// /api/admin/users/create, /api/admin/import-state/diff, ...) is
// rewritten here by vercel.json as /api/admin?__route=<path> and
// dispatched by api/_admin.cjs. Consolidated in 1.0.53 because the
// Vercel Hobby plan allows at most 12 serverless functions per
// deployment. The 1.0.53 catch-all file (api/admin/[...route].js)
// only matched ONE path segment on Vercel's plain-function routing,
// so nested routes 404'd live; 1.0.56 uses this single function +
// rewrites instead. Main Admin only (env-var admin HMAC token).
"use strict";
module.exports = require("./_admin.cjs").dispatchAdmin;
