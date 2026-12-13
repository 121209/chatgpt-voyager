const fs = require("fs");
const path = require("path");

const rootDir = path.resolve(__dirname, "..");
const errors = [];

function check(condition, message) {
  if (!condition) errors.push(message);
}

function read(rel) {
  return fs.readFileSync(path.join(rootDir, rel), "utf8");
}

function walkFiles(dirRel) {
  const out = [];
  const full = path.join(rootDir, dirRel);
  if (!fs.existsSync(full)) return out;
  for (const dirent of fs.readdirSync(full, { withFileTypes: true })) {
    const rel = path.join(dirRel, dirent.name).replace(/\\/g, "/");
    if (dirent.isDirectory()) out.push(...walkFiles(rel));
    else out.push(rel);
  }
  return out;
}

// 1. Manifest & package invariants
const manifest = JSON.parse(read("manifest.json"));
const pkg = JSON.parse(read("package.json"));

check(manifest.manifest_version === 3, "manifest.json must stay Manifest V3.");
check(manifest.version === pkg.version, `Version mismatch: manifest.json (${manifest.version}) !== package.json (${pkg.version}).`);
check(!pkg.dependencies || Object.keys(pkg.dependencies).length === 0, "Runtime dependencies must remain empty (zero-dependency extension).");

const ALLOWED_PERMISSIONS = new Set(["storage", "activeTab", "downloads"]);
for (const perm of manifest.permissions || []) {
  check(ALLOWED_PERMISSIONS.has(perm), `Unexpected manifest permission "${perm}" — requires explicit privacy review.`);
}
check(
  JSON.stringify(manifest.host_permissions) === JSON.stringify(["https://chatgpt.com/*"]),
  `host_permissions must remain strictly ["https://chatgpt.com/*"]; got ${JSON.stringify(manifest.host_permissions)}.`
);

// Verify all files referenced by manifest exist on disk
const manifestFiles = [
  manifest.background?.service_worker,
  manifest.action?.default_popup,
  manifest.options_page,
  ...Object.values(manifest.icons || {}),
  ...Object.values(manifest.action?.default_icon || {}),
  ...(manifest.content_scripts || []).flatMap((cs) => [...(cs.js || []), ...(cs.css || [])])
].filter(Boolean);

for (const rel of manifestFiles) {
  check(fs.existsSync(path.join(rootDir, rel)), `Manifest references missing file: ${rel}`);
}

// 2. Privacy & security invariants across src/
const srcFiles = walkFiles("src");
const jsFiles = srcFiles.filter((f) => f.endsWith(".js"));

for (const rel of jsFiles) {
  const code = read(rel);
  check(!/\b(?:fetch|XMLHttpRequest|WebSocket|EventSource)\b|navigator\.sendBeacon\b/.test(code),
    `Privacy invariant violated: network API found in ${rel}.`);
  check(!/\beval\s*\(|new\s+Function\s*\(/.test(code),
    `Security invariant violated: dynamic code execution found in ${rel}.`);
  check(!/\bFORMULA_COPY_DEBUG\s*=\s*true\b/.test(code),
    `Hygiene invariant violated: FORMULA_COPY_DEBUG must be false in production (${rel}).`);
}

// 3. Single formula copy implementation & MathML sanitization
const contentJs = read("src/content/content.js");
check(!contentJs.includes("initFormulaCopyFallback"),
  "content.js must not duplicate formula copy UI; FormulaCopyManager.js is the single source of truth.");
check(!contentJs.includes("handleRailWheel"),
  "content.js must not keep dead right-rail wheel interception logic.");
check(contentJs.includes("sanitizeMathML") || read("src/content/formulaCopy/clipboard.js").includes("sanitizeMathML"),
  "PDF export must sanitize MathML before injecting into print preview HTML.");

// 4. Popup host-permission & option parity
const popupJs = read("src/popup/popup.js");
const popupHtml = read("src/popup/popup.html");
check(!popupJs.includes("chat\\.openai"),
  "popup.js must match manifest host_permissions (chatgpt.com only), not unsupported chat.openai.com.");
check(!/<option\s+value="json"/i.test(popupHtml),
  "popup.html must not advertise an unimplemented JSON export format.");

// 5. All JS files under src/ and scripts/ syntax-checked automatically
const { spawnSync } = require("child_process");
const allJs = [...jsFiles, ...walkFiles("scripts").filter((f) => f.endsWith(".js")), ...walkFiles("tests").filter((f) => f.endsWith(".js"))];
for (const rel of allJs) {
  const res = spawnSync(process.execPath, ["--check", path.join(rootDir, rel)], { encoding: "utf8" });
  check(res.status === 0, `Syntax error in ${rel}: ${(res.stderr || "").trim()}`);
}

if (errors.length > 0) {
  console.error("[architecture-invariants] FAILED:");
  errors.forEach((e) => console.error(`  - ${e}`));
  process.exit(1);
}

console.log(`[architecture-invariants] ok (${manifestFiles.length} manifest refs, ${allJs.length} JS files checked)`);
