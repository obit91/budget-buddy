// Repository policy checks that enforce the conventions documented in
// CONTRIBUTING.md. Runs in CI (see .github/workflows/ci.yml) and locally via
// `npm run policies`. Pure helpers are exported for unit tests; the runner at
// the bottom walks the tree and reports violations.
//
// Policies enforced:
//   1. Every src/ and public/ JavaScript module has its own `node --check`
//      clause in package.json's `check` script (syntax-check completeness).
//   2. public/ HTML references no external/CDN <script src> or <link href>
//      assets — the frontend stays vanilla and loopback-only.
//   3. The local `.env` file is never tracked by git (secret hygiene).

import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { execFileSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(fileURLToPath(new URL("..", import.meta.url)));
const MODULE_DIRS = ["src", "public"];

// ── Pure helpers (unit-tested) ─────────────────────────────────────────────

// Collect the set of file paths that already have a `node --check <path>`
// clause in the given check script, normalized to forward slashes.
export function collectCheckedPaths(checkScript) {
  const checked = new Set();
  const clause = /node\s+--check\s+(\S+)/g;
  let match;
  while ((match = clause.exec(String(checkScript || ""))) !== null) {
    checked.add(match[1].replace(/\\/g, "/"));
  }
  return checked;
}

// Return the module paths that are missing a `node --check` clause.
export function findUncheckedModules(checkScript, moduleRelPaths) {
  const checked = collectCheckedPaths(checkScript);
  return (moduleRelPaths || [])
    .map((relPath) => relPath.replace(/\\/g, "/"))
    .filter((relPath) => !checked.has(relPath));
}

// Return external/network asset references from <script src> and <link href>
// tags. Anchor (<a href>) and relative/local paths are intentionally ignored.
export function findExternalAssetRefs(htmlText) {
  const violations = [];
  const tagPattern = /<(script|link)\b[^>]*>/gi;
  let match;
  while ((match = tagPattern.exec(String(htmlText || ""))) !== null) {
    const tag = match[0];
    const name = match[1].toLowerCase();
    const attr = name === "script" ? "src" : "href";
    const attrPattern = new RegExp(`${attr}\\s*=\\s*["']([^"']+)["']`, "i");
    const urlMatch = attrPattern.exec(tag);
    if (!urlMatch) {
      continue;
    }
    const url = urlMatch[1].trim();
    if (/^https?:\/\//i.test(url) || url.startsWith("//")) {
      violations.push({ tag: name, attr, url });
    }
  }
  return violations;
}

// ── Filesystem / git runners ───────────────────────────────────────────────

function walkFiles(dir, predicate) {
  const results = [];
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return results;
  }
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(full, predicate));
    } else if (entry.isFile() && predicate(entry.name)) {
      results.push(full);
    }
  }
  return results;
}

function toRelPosix(absPath) {
  return path.relative(ROOT, absPath).replace(/\\/g, "/");
}

function checkModuleCoverage() {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
  const checkScript = pkg.scripts?.check || "";
  const modules = MODULE_DIRS.flatMap((dir) =>
    walkFiles(path.join(ROOT, dir), (name) => name.endsWith(".js")).map(toRelPosix),
  );
  const missing = findUncheckedModules(checkScript, modules);
  return missing.map(
    (relPath) =>
      `Module "${relPath}" is missing a \`node --check ${relPath}\` clause in package.json's check script.`,
  );
}

function checkVanillaFrontend() {
  const htmlFiles = walkFiles(path.join(ROOT, "public"), (name) => name.endsWith(".html"));
  const violations = [];
  for (const file of htmlFiles) {
    const refs = findExternalAssetRefs(fs.readFileSync(file, "utf8"));
    for (const ref of refs) {
      violations.push(
        `${toRelPosix(file)} loads an external <${ref.tag} ${ref.attr}="${ref.url}">. ` +
          `The frontend must stay vanilla and loopback-only (no CDN/network assets).`,
      );
    }
  }
  return violations;
}

function checkEnvNotTracked() {
  let tracked;
  try {
    tracked = execFileSync("git", ["ls-files", ".env"], { cwd: ROOT, encoding: "utf8" }).trim();
  } catch {
    // git unavailable (e.g. non-repo context) — skip rather than fail.
    return [];
  }
  return tracked
    ? [`"${tracked}" is tracked by git. The local .env holding secrets must never be committed.`]
    : [];
}

function main() {
  const checks = [
    ["Syntax-check completeness", checkModuleCoverage],
    ["Vanilla frontend (no external assets)", checkVanillaFrontend],
    ["Secret hygiene (.env untracked)", checkEnvNotTracked],
  ];

  let failed = false;
  for (const [label, run] of checks) {
    const violations = run();
    if (violations.length === 0) {
      console.log(`\u2713 ${label}`);
    } else {
      failed = true;
      console.error(`\u2717 ${label}`);
      for (const violation of violations) {
        console.error(`    - ${violation}`);
      }
    }
  }

  if (failed) {
    console.error("\nPolicy checks failed. See CONTRIBUTING.md for the conventions above.");
    process.exit(1);
  }
  console.log("\nAll policy checks passed.");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main();
}
