#!/usr/bin/env node
// No dependencies. Run after changing any precached asset or worker logic.
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const root = path.resolve(__dirname, "..");
const worker = path.join(root, "service-worker.js");
const source = fs.readFileSync(worker, "utf8");
const assetsPattern = /const ASSETS = (\{[\s\S]*?\});/;
const releasePattern = /const CACHE_NAME = "aboao-site-v6-[a-f0-9]{16}";/;
const original = source.match(assetsPattern);
if (!original || !releasePattern.test(source)) throw new Error("Worker format changed");
const assets = JSON.parse(original[1]);
for (const key of Object.keys(assets)) {
  const bytes = fs.readFileSync(path.join(root, decodeURIComponent(key)));
  assets[key] = crypto.createHash("sha1").update("blob " + bytes.length + "\0").update(bytes).digest("hex");
}
const template = source
  .replace(assetsPattern, "const ASSETS = " + JSON.stringify(assets, null, 2) + ";")
  .replace(releasePattern, 'const CACHE_NAME = "aboao-site-v6-RELEASE_HASH";');
const hash = crypto.createHash("sha256").update(template).digest("hex").slice(0, 16);
const updated = template.replace("RELEASE_HASH", hash);
if (process.argv.includes("--check")) {
  if (updated !== source) {
    console.error("PWA release is stale; run node scripts/update-pwa-cache.cjs");
    process.exitCode = 1;
  }
} else {
  fs.writeFileSync(worker, updated);
  console.log("PWA release:", hash);
}
