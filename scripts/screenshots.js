// Captures report screenshots into docs/screenshots. Frontend must be running on :8080.
// node scripts/screenshots.js
const fs = require("fs");
const path = require("path");
const puppeteer = require("puppeteer-core");

const OUT = path.join(__dirname, "..", "docs", "screenshots");
fs.mkdirSync(OUT, { recursive: true });
const CHROME = "C:/Program Files/Google/Chrome/Application/chrome.exe";
const C = (() => { const t = fs.readFileSync(path.join(__dirname, "..", "frontend", "contract.js"), "utf8"); return JSON.parse(t.slice(t.indexOf("{"), t.lastIndexOf("}") + 1)); })();
const demo = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "docs", "demo-log.json"), "utf8"));
const issued = demo.steps.filter((s) => s.name === "issue");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function fillVerify(page, payload, data) {
  await page.evaluate((payload, d) => {
    const set = (id, v) => { document.getElementById(id).value = v; };
    document.querySelector('nav button[data-tab="verify"]').click();
    set("vId", payload); set("vName", d.studentName); set("vSid", d.studentId); set("vProgram", d.program);
    set("vDegree", d.degree); set("vDate", d.graduationDate); set("vGpa", d.gpa);
    document.getElementById("verifyOut").innerHTML = "";
    document.getElementById("verifyBtn").click();
  }, payload, data);
  await page.waitForFunction(() => document.getElementById("verifyOut").innerText.trim().length > 0, { timeout: 30000 });
  await sleep(500);
}

async function shot(page, name, clipSel) {
  const file = path.join(OUT, name + ".png");
  if (clipSel) { const el = await page.$(clipSel); await el.screenshot({ path: file }); }
  else await page.screenshot({ path: file, fullPage: true });
  console.log("saved", name);
}

(async () => {
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ["--window-size=1100,900"] });
  const page = await browser.newPage();
  await page.setViewport({ width: 1000, height: 800, deviceScaleFactor: 1.5 });
  await page.emulateMediaFeatures([{ name: "prefers-color-scheme", value: "light" }]);

  // ---- Frontend ----
  await page.goto("http://localhost:8080", { waitUntil: "networkidle0" });
  const s1 = issued[0].data;
  await page.evaluate((d, id, holder) => {
    const set = (k, v) => { document.getElementById(k).value = v; };
    set("cId", id); set("cHolder", holder); set("fName", d.studentName); set("fSid", d.studentId);
    set("fProgram", d.program); set("fDegree", d.degree); set("fDate", d.graduationDate); set("fGpa", d.gpa);
  }, s1, issued[0].id, issued[0].holder);
  await shot(page, "f01_institution_form");

  // QR code exactly as the issue flow generates it
  await page.evaluate((payload) => {
    const box = document.getElementById("qrBox");
    box.innerHTML = `<p>QR for the holder (payload <code>${payload}</code>):</p>`;
    new QRCode(box, { text: payload, width: 160, height: 160 });
  }, "56d04a00:" + issued[0].id);
  await sleep(500);
  await shot(page, "f02_qr_code", "#qrBox");

  await fillVerify(page, "56d04a00:" + issued[0].id, s1);
  await shot(page, "f03_verify_valid_qr", "#verify");

  await fillVerify(page, issued[0].id, { ...s1, gpa: "3.95" });
  await shot(page, "f04_verify_tampered_gpa", "#verify");

  await fillVerify(page, issued[2].id, issued[2].data);
  await shot(page, "f05_verify_revoked", "#verify");

  await fillVerify(page, "ICS-2026-7777", s1);
  await shot(page, "f06_verify_not_found", "#verify");

  await fillVerify(page, "deadbeef:" + issued[0].id, s1);
  await shot(page, "f07_verify_other_institution_qr", "#verify");

  await fillVerify(page, issued[1].id, issued[1].data);
  await shot(page, "f08_verify_valid_asad", "#verify");

  await page.evaluate(() => { document.querySelector('nav button[data-tab="history"]').click(); document.getElementById("historyBtn").click(); });
  await page.waitForFunction(() => !document.getElementById("historyBody").innerText.includes("Loading"), { timeout: 60000 });
  await sleep(500);
  await shot(page, "f09_history", "#history");

  // ---- Terminal outputs rendered as a console window ----
  const term = async (name, title, text) => {
    const esc = text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/\x1b\[[0-9;]*m/g, "");
    await page.setContent(`<body style="margin:0;background:#1e1e1e"><div style="font:13px/1.45 Consolas,monospace;color:#d4d4d4;padding:14px;white-space:pre-wrap;word-break:break-all;width:1100px"><div style="color:#9cdcfe;margin-bottom:6px">${title}</div>${esc}</div></body>`);
    await page.setViewport({ width: 1130, height: 300, deviceScaleFactor: 1.5 });
    await shot(page, name);
  };
  if (fs.existsSync(path.join(OUT, "..", "test-output.txt"))) await term("t01_tests", "PS ICS 440 Project&gt; npx hardhat test", fs.readFileSync(path.join(OUT, "..", "test-output.txt"), "utf8"));
  await term("t02_params", "PS ICS 440 Project&gt; npm run params", fs.readFileSync(path.join(OUT, "..", "params-output.txt"), "utf8"));
  const demoTxt = fs.readFileSync(path.join(OUT, "..", "demo-output.txt"), "utf8").split("\n");
  const cut = demoTxt.findIndex((l) => l.startsWith("[duplicate ID]"));
  await term("t03_demo_issue", "PS ICS 440 Project&gt; npx hardhat run scripts/demo-sepolia.js --network sepolia", demoTxt.slice(0, cut).join("\n"));
  await term("t04_demo_rest", "(continued)", demoTxt.slice(cut).join("\n"));

  // ---- Etherscan ----
  await page.setViewport({ width: 1280, height: 900, deviceScaleFactor: 1.25 });
  await page.setUserAgent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36");
  const tx = (n) => demo.steps.find((s) => s.name === n).tx;
  const pages = [
    ["e01_contract", `https://sepolia.etherscan.io/address/${C.address}`],
    ["e02_read_contract", `https://sepolia.etherscan.io/address/${C.address}#readContract`],
    ["e03_issue_tx", `https://sepolia.etherscan.io/tx/${issued[0].tx}`],
    ["e04_issue_logs", `https://sepolia.etherscan.io/tx/${issued[0].tx}#eventlog`],
    ["e05_revoke_tx", `https://sepolia.etherscan.io/tx/${tx("revoke")}`],
    ["e06_paid_verify_tx", `https://sepolia.etherscan.io/tx/${tx("paidVerify")}`],
    ["e07_events", `https://sepolia.etherscan.io/address/${C.address}#events`],
  ];
  for (const [name, url] of pages) {
    try {
      await page.goto(url, { waitUntil: "networkidle2", timeout: 60000 });
      await sleep(4000);
      await page.screenshot({ path: path.join(OUT, name + ".png") });
      console.log("saved", name, "|", await page.title());
    } catch (e) { console.log("FAILED", name, e.message); }
  }
  await browser.close();
})();
