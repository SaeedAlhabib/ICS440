// Issues one fictional credential for the slides and records access-control rejections.
// npx hardhat run scripts/slides-demo.js --network sepolia  -> docs/slides-demo.json, docs/access-control.txt
const fs = require("fs");
const hre = require("hardhat");
const { ethers } = hre;
const { credentialHash, canonicalJSON } = require("./hash");
const params = require("../params.json");
const demo = require("../docs/demo-log.json");

(async () => {
  const [inst] = await ethers.getSigners();
  const c = await ethers.getContractAt("CredentialRegistry", demo.contract, inst);
  const id = "ICS-2026-0004";
  const data = { studentName: "Sara Example", studentId: "209900004", program: params.assignedProgram, degree: "B.S.", graduationDate: "2026-12-20", gpa: "3.72" };
  const holder = ethers.Wallet.createRandom().address;
  const h = credentialHash(params.instCode, data);
  const sig = await inst.signMessage(ethers.getBytes(h));
  let tx = null;
  if ((await c.verifyCredential(id, h))[0] === false) {
    const t = await c.issueCredential(id, h, holder, sig);
    await t.wait(); tx = t.hash;
  }
  const lines = [];
  const out = (s) => { console.log(s); lines.push(s); };
  const outsider = ethers.Wallet.createRandom().connect(ethers.provider);
  out(`Unauthorized wallet: ${outsider.address}`);
  out(`isInstitution(${outsider.address.slice(0, 10)}…) = ${await c.isInstitution(outsider.address)}`);
  const before = await c.totalCredentials();
  const try_ = async (label, fn) => { try { await fn(); out(`${label}: UNEXPECTED success`); } catch (e) { out(`${label}: REJECTED -> "${e.reason || e.shortMessage || (e.info && e.info.error && e.info.error.message) || e.message.slice(0, 160)}"`); } };
  const oSig = await outsider.signMessage(ethers.getBytes(h));
  await try_(`issueCredential("ICS-2026-0999") from unauthorized wallet`, () => c.connect(outsider).issueCredential.staticCall("ICS-2026-0999", h, holder, oSig));
  await try_(`revokeCredential("${id}") from unauthorized wallet`, () => c.connect(outsider).revokeCredential.staticCall(id, "attack"));
  out(`totalCredentials before = ${before}, after = ${await c.totalCredentials()}`);
  const d = await c.getCredentialDetails(id);
  out(`${id} status after attempts = ${d.status}`);
  fs.writeFileSync("docs/access-control.txt", lines.join("\n"));
  fs.writeFileSync("docs/slides-demo.json", JSON.stringify({ id, data, canonical: canonicalJSON(data), hash: h, sig, holder, tx }, null, 2));
  console.log("issue tx", tx);
})().catch((e) => { console.error(e); process.exit(1); });
