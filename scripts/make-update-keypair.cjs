// Generate the Ed25519 keypair that seals ZBOM user-update files
// (Remote Admin, plan §6). The PRIVATE key signs exports server-side
// (Vercel env var ZBOM_UPDATE_SIGNING_PRIVATE_KEY only). The PUBLIC key
// is baked into the desktop build and copied to the office share — it
// is not secret.
//
// Usage:  node scripts/make-update-keypair.cjs
//
// The private key is printed ONCE to the terminal and never written to
// disk by this script. Paste it into Vercel immediately, then clear
// the terminal. Never commit it, never send it by chat/email/WhatsApp.
// Rotating the key invalidates files signed with the old key — see the
// rotation procedure in the plan (§6) before re-running this.
"use strict";

const crypto = require("node:crypto");

const { publicKey, privateKey } = crypto.generateKeyPairSync("ed25519");
const privatePem = privateKey.export({ type: "pkcs8", format: "pem" });
const publicPem = publicKey.export({ type: "spki", format: "pem" });

process.stdout.write("PRIVATE KEY — paste into Vercel as ZBOM_UPDATE_SIGNING_PRIVATE_KEY, then redeploy:\n\n");
process.stdout.write(privatePem + "\n");
process.stdout.write("PUBLIC KEY — commit as update-public-key.pem (desktop build + office share):\n\n");
process.stdout.write(publicPem);
