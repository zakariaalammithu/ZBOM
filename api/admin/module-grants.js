// GET/POST /api/admin/module-grants — module grants (whole set).
// Main Admin only (env-var admin HMAC token). Logic: api/_admin.cjs.
"use strict";
const admin = require("../_admin.cjs");
module.exports = (req, res) => (req.method === "GET" ? admin.route("getModuleGrants") : admin.route("setModuleGrants"))(req, res);
