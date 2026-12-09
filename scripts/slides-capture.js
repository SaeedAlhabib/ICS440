// Captures slide images into docs/slides-img (frontend must run on :8080)
const fs = require("fs");
const puppeteer = require("puppeteer-core");
const S = JSON.parse(fs.readFileSync("docs/slides-demo.json", "utf8"));
const OUT = "docs/slides-img/";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const b = await puppeteer.launch({ executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe", headless: true });
  const p = await b.newPage();
  await p.setViewport({ width: 1000, height: 800, deviceScaleFactor: 2 });
  await p.emulateMediaFeatures([{ name: "prefers-color-scheme", value: "light" }]);
  await p.goto("http://localhost:8080", { waitUntil: "networkidle0" });
  await p.waitForFunction(() => !document.getElementById("deployBody").innerText.includes("Loading"), { timeout: 30000 });
  await (await p.$("#deployment")).screenshot({ path: OUT + "deployment.png" });

  await p.evaluate((d) => {
    const set = (k, v) => (document.getElementById(k).value = v);
    set("cId", "ICS-2026-0004"); set("fName", d.studentName); set("fSid", d.studentId); set("fProgram", d.program);
    set("fDegree", d.degree); set("fDate", d.graduationDate); set("fGpa", d.gpa);
    document.getElementById("previewBtn").click();
    document.getElementById("issueOut").textContent += "\nInstitution signature (personal_sign): " + window.__sig;
  }, S.data);
  await p.evaluate((sig) => { const o = document.getElementById("issueOut"); o.textContent = o.textContent.replace("undefined", sig); }, S.sig);
  await (await p.$("#issue")).screenshot({ path: OUT + "issue-hash.png", clip: undefined });

  const verify = async (name, id, data) => {
    await p.evaluate((id, d) => {
      const set = (k, v) => (document.getElementById(k).value = v);
      document.querySelector('nav button[data-tab="verify"]').click();
      set("vId", id); set("vName", d.studentName); set("vSid", d.studentId); set("vProgram", d.program);
      set("vDegree", d.degree); set("vDate", d.graduationDate); set("vGpa", d.gpa);
      document.getElementById("verifyOut").innerHTML = ""; document.getElementById("verifyBtn").click();
    }, id, data);
    await p.waitForFunction(() => document.getElementById("verifyOut").innerText.trim().length > 0, { timeout: 30000 });
    await sleep(400);
    await (await p.$("#verifyOut")).screenshot({ path: OUT + name + ".png" });
  };
  await verify("verify-valid", "56d04a00:" + S.id, S.data);
  await verify("verify-tampered", S.id, { ...S.data, gpa: "3.92" });
  await verify("verify-unknown", "ICS-2026-0999", S.data);
  await verify("verify-revoked", "ICS-2026-0003", { studentName: "Test Student", studentId: "202300001", program: "Information and Computer Science", degree: "B.S.", graduationDate: "2026-06-01", gpa: "2.95" });

  await p.evaluate((payload) => {
    document.querySelector('nav button[data-tab="issue"]').click();
    const box = document.getElementById("qrBox");
    box.innerHTML = `<p>QR payload <code>${payload}</code></p>`;
    new QRCode(box, { text: payload, width: 200, height: 200 });
  }, "56d04a00:" + S.id);
  await sleep(500);
  await (await p.$("#qrBox")).screenshot({ path: OUT + "qr.png" });

  await p.evaluate(() => { document.querySelector('nav button[data-tab="history"]').click(); document.getElementById("historyBtn").click(); });
  await p.waitForFunction(() => !document.getElementById("historyBody").innerText.includes("Loading"), { timeout: 60000 });
  await (await p.$("#history")).screenshot({ path: OUT + "history.png" });

  const term = async (name, title, text) => {
    const esc = text.replace(/&/g, "&amp;").replace(/</g, "&lt;");
    await p.setViewport({ width: 1000, height: 200, deviceScaleFactor: 2 });
    await p.setContent(`<body style="margin:0;background:#1e1e1e"><div style="font:14px/1.5 Consolas,monospace;color:#d4d4d4;padding:16px;white-space:pre-wrap;width:968px"><div style="color:#9cdcfe;margin-bottom:6px">${title}</div>${esc}</div></body>`);
    await p.screenshot({ path: OUT + name + ".png", fullPage: true });
  };
  await term("access-control", "&gt; scripts/slides-demo.js  (calls simulated from an unauthorized wallet on Sepolia)", fs.readFileSync("docs/access-control.txt", "utf8"));
  await term("tests", "&gt; npx hardhat test", fs.readFileSync("docs/test-output.txt", "utf8").replace(/\x1b\[[0-9;]*m/g, "").trim());

  await p.setViewport({ width: 1280, height: 900, deviceScaleFactor: 1.5 });
  await p.setUserAgent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36");
  await p.goto("https://sepolia.etherscan.io/tx/" + S.tx, { waitUntil: "networkidle2" }); await sleep(3000);
  await p.evaluate(() => { const c = document.querySelector("#btnCookie"); if (c) c.click(); });
  await sleep(800);
  await p.screenshot({ path: OUT + "etherscan-issue-tx.png" });
  await b.close();
})();
