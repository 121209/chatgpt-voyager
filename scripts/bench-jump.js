const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawn } = require("child_process");
const { performance } = require("perf_hooks");

const root = path.resolve(__dirname, "..");
const fixtureServerPath = path.join(root, "scripts", "serve-navigation-fixture.js");
const port = 4310 + Math.floor(Math.random() * 500);
const profilePath = fs.mkdtempSync(path.join(os.tmpdir(), "voyager-jump-bench-"));
const chromePath = process.env.CHROME_PATH || "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";

function waitForServer(server) {
  return new Promise((resolve, reject) => {
    let out = "";
    const t = setTimeout(() => reject(new Error("server timeout")), 5000);
    const onData = (c) => {
      out += c.toString();
      if (out.includes("Voyager navigation fixture:")) { clearTimeout(t); resolve(); }
    };
    server.stdout.on("data", onData);
    server.stderr.on("data", onData);
  });
}

function runTimedScenario(scenario, runId) {
  return new Promise((resolve, reject) => {
    const url = `http://127.0.0.1:${port}/tests/navigation-core-fixture.html?scenario=${scenario}&fixtureRun=${runId}`;
    const t0 = performance.now();
    const browser = spawn(chromePath, [
      "--headless=new", "--disable-gpu", "--no-first-run", "--no-default-browser-check",
      `--user-data-dir=${profilePath}`, "--virtual-time-budget=90000", "--dump-dom", url
    ], { windowsHide: true });
    let stdout = "";
    browser.stdout.on("data", (c) => { stdout += c.toString(); });
    browser.once("close", (code) => {
      const wallMs = Number((performance.now() - t0).toFixed(1));
      const status = stdout.match(/data-fixture-status="(PASS|FAIL)"/)?.[1] || "UNKNOWN";
      const jumpMs = stdout.match(/data-jump-ms="([^"]+)"/)?.[1] || null;
      const captureMs = stdout.match(/data-capture-ms="([^"]+)"/)?.[1] || null;
      if (code !== 0) reject(new Error(`exit ${code}`));
      else resolve({ scenario, status, wallMs, jumpMs: jumpMs ? Number(jumpMs) : null, captureMs: captureMs ? Number(captureMs) : null });
    });
  });
}

async function main() {
  const server = spawn(process.execPath, [fixtureServerPath, String(port)], { cwd: root, windowsHide: true });
  try {
    await waitForServer(server);
    const runId = `jb-${Date.now().toString(36)}`;
    const virt = await runTimedScenario("virtualized", runId);
    const rest = await runTimedScenario("restore", runId);
    const drift = await runTimedScenario("drifted-jump", runId);
    console.log(JSON.stringify({ virtualized: virt, restore: rest, driftedJump: drift }, null, 2));
  } finally {
    server.kill();
    try { fs.rmSync(profilePath, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch {}
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
