// /api/auth/* — Google sign-in (ONE serverless function).
//
// vercel.json rewrites /api/auth/<path> here as
// /api/auth?__route=<path>, preserving the exact public URLs:
//   GET /api/auth/google           -> start OAuth (api/_google-start.js)
//   GET /api/auth/google/callback  -> finish OAuth (api/_google-callback.js)
// Consolidated in 1.0.53 for the Vercel Hobby 12-function limit; the
// catch-all file only matched one segment live, so 1.0.56 uses this
// single function + rewrites. Handler code itself is unchanged.
"use strict";

const startGoogle = require("./_google-start.js");
const googleCallback = require("./_google-callback.js");

module.exports = (req, res) => {
  let pathname = "";
  let route = "";
  try {
    const url = new URL(req.url || "/", "http://localhost");
    pathname = url.pathname;
    route = url.searchParams.get("__route") || "";
  } catch (error) {
    pathname = String(req.url || "").split("?")[0];
  }
  pathname = pathname.replace(/\/+$/, "");
  const key = route.replace(/^\/+|\/+$/g, "")
    || pathname.replace(/^\/api\/auth\/?/, "");
  if (key === "google") return startGoogle(req, res);
  if (key === "google/callback") return googleCallback(req, res);
  res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
  res.end("Not Found");
};
