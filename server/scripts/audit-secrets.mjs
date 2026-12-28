#!/usr/bin/env node
/**
 * Secret & hygiene audit — scans the working tree (and optionally git history)
 * for leaked credentials, exposed sensitive files, and VITE_* secret leaks.
 *
 * Usage: node scripts/audit-secrets.mjs          (working tree)
 *        node scripts/audit-secrets.mjs --history (also scan git log patches)
 */
import { execSync } from "node:child_process";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const root = process.cwd();
const scanHistory = process.argv.includes("--history");
const findings = [];

const SKIP_DIRS = new Set(["node_modules", "build", ".git", "dist", ".react-router", "coverage"]);
const SENSITIVE_FILES = [/^\.env$/, /^\.env\.(?!example$).+$/, /\.pem$/, /\.key$/, /\.p12$/, /id_rsa/, /\.bak$/];

const SECRET_PATTERNS = [
  { name: "AWS access key", re: /\bAKIA[0-9A-Z]{16}\b/ },
  { name: "Private key block", re: /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/ },
  { name: "Google API key", re: /\bAIza[0-9A-Za-z_-]{35}\b/ },
  { name: "OpenAI key", re: /\bsk-[A-Za-z0-9]{20,}\b/ },
  { name: "Stripe live key", re: /\bsk_live_[0-9a-zA-Z]{16,}\b/ },
  { name: "GitHub token", re: /\bgh[pousr]_[A-Za-z0-9]{20,}\b/ },
  { name: "Slack token", re: /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/ },
  { name: "VITE secret leak", re: /VITE_[A-Z0-9_]*(?:SECRET|PRIVATE|PASSWORD|API_KEY)\s*=/ },
];

function walk(dir) {
  for (const entry of readdirSync(dir)) {
    if (SKIP_DIRS.has(entry)) continue;
    const full = join(dir, entry);
    const rel = relative(root, full).replace(/\\/g, "/");
    let stats;
    try {
      stats = statSync(full);
    } catch {
      continue;
    }
    if (stats.isDirectory()) {
      walk(full);
      continue;
    }
    if (rel === "scripts/audit-secrets.mjs") continue;
    if (SENSITIVE_FILES.some((re) => re.test(entry))) {
      findings.push({ file: rel, issue: "Sensitive file present in workspace" });
      continue;
    }
    if (stats.size > 2_000_000) continue;
    if (!/\.(ts|tsx|js|jsx|mjs|cjs|json|yml|yaml|conf|md|html|css|prisma|sh)$/i.test(entry)) continue;
    const content = readFileSync(full, "utf8");
    for (const pattern of SECRET_PATTERNS) {
      if (pattern.re.test(content)) {
        findings.push({ file: rel, issue: `Possible secret: ${pattern.name}` });
      }
    }
  }
}

walk(root);

if (scanHistory) {
  try {
    const added = execSync("git log -p --all --no-color -- . ':!package-lock.json'", {
      encoding: "utf8",
      maxBuffer: 50 * 1024 * 1024,
    });
    for (const pattern of SECRET_PATTERNS) {
      if (pattern.re.test(added)) {
        findings.push({ file: "git history", issue: `Possible secret committed historically: ${pattern.name}` });
      }
    }
    if (added.includes("-----BEGIN PRIVATE KEY-----")) {
      findings.push({ file: "git history", issue: "Private key committed historically" });
    }
  } catch (error) {
    findings.push({ file: "git history", issue: `Unable to scan history: ${error.message}` });
  }
}

if (findings.length === 0) {
  console.log("✓ No leaked secrets or sensitive files detected.");
  process.exit(0);
}

console.error(`✗ ${findings.length} potential issue(s) found:`);
for (const finding of findings) {
  console.error(`  - ${finding.file}: ${finding.issue}`);
}
process.exit(1);
