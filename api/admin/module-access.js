// GET/POST /api/admin/module-access — module deny rules (whole set).
// Main Admin only (env-var admin HMAC token). Logic: api/_admin.cjs.
"use strict";
const admin = require("../_admin.cjs");
module.exports = (req, res) => (req.method === "GET" ? admin.route("getModuleAccess") : admin.route("setModuleAccess"))(req, res);
