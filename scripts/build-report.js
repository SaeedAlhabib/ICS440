// node scripts/build-report.js -> docs/ICS440_Group-9_ProjectReport.pdf
const path = require("path");
const puppeteer = require("puppeteer-core");
(async () => {
  const b = await puppeteer.launch({ executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe", headless: true });
  const p = await b.newPage();
  await p.goto(require("url").pathToFileURL(path.resolve("docs/report/report.html")).href, { waitUntil: "networkidle0" });
  await p.pdf({
    path: "docs/ICS440_Group-9_ProjectReport.pdf", format: "A4", printBackground: true, displayHeaderFooter: true,
    margin: { top: "17mm", bottom: "14mm", left: "16mm", right: "16mm" },
    headerTemplate: '<div style="font:9px Times New Roman;width:100%;padding:0 16mm;display:flex;justify-content:space-between;border-bottom:0.5px solid #999;padding-bottom:2px"><span>ICS 440 – Credential Verification Project (Group 9)</span><span class="pageNumber"></span></div>',
    footerTemplate: "<div></div>",
  });
  await b.close();
})();
