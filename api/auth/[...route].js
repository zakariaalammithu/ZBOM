// /api/auth/* — Google sign-in (ONE serverless function).
//
// Catch-all dispatcher preserving the exact URLs:
//   GET /api/auth/google           -> start OAuth (api/_google-start.js)
//   GET /api/auth/google/callback  -> finish OAuth (api/_google-callback.js)
// Consolidated in 1.0.53 for the Vercel Hobby 12-function limit; the
// handler code itself is unchanged.
"use strict";

const startGoogle = require("../_google-start.js");
const googleCallback = require("../_google-callback.js");

module.exports = (req, res) => {
  let pathname = "";
  try {
    pathname = new URL(req.url || "/", "http://localhost").pathname;
  } catch (error) {
    pathname = String(req.url || "").split("?")[0];
  }
  pathname = pathname.replace(/\/+$/, "");
  if (pathname === "/api/auth/google") return startGoogle(req, res);
  if (pathname === "/api/auth/google/callback") return googleCallback(req, res);
  res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
  res.end("Not Found");
};
