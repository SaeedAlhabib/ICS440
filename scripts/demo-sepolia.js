// End-to-end demo on Sepolia. Writes docs/demo-log.json and docs/demo-output.txt
// npx hardhat run scripts/demo-sepolia.js --network sepolia
const fs = require("fs");
const path = require("path");
const hre = require("hardhat");
const { ethers } = hre;
const { credentialHash, canonicalJSON } = require("./hash");
const params = require("../params.json");
const C = (() => { const t = fs.readFileSync(path.join(__dirname, "..", "frontend", "contract.js"), "utf8"); return JSON.parse(t.slice(t.indexOf("{"), t.lastIndexOf("}") + 1)); })();

const out = [];
const log = (...a) => { const s = a.join(" "); console.log(s); out.push(s); };
const result = { contract: C.address, steps: [] };
const step = (name, data) => result.steps.push({ name, ...data });
const ets = (h) => "https://sepolia.etherscan.io/tx/" + h;

async function expectRevert(name, fn) {
  try { await fn(); log(`[${name}] UNEXPECTED: call succeeded`); step(name, { reverted: false }); }
  catch (e) { const r = e.reason || e.shortMessage || e.message; log(`[${name}] reverted as expected: "${r}"`); step(name, { reverted: true, reason: r }); }
}

async function main() {
  const [inst] = await ethers.getSigners();
  const c = await ethers.getContractAt("CredentialRegistry", C.address, inst);
  log("Institution:", inst.address);
  log("Contract:", C.address, "|", await c.institutionName(), "| instCode", await c.instCode(), "|", await c.assignedProgram());

  const holder1 = ethers.Wallet.createRandom().address;
  const holder2 = ethers.Wallet.createRandom().address;
  const holder3 = ethers.Wallet.createRandom().address;
  const creds = [
    { id: "ICS-2026-0001", holder: holder1, data: { studentName: "Saeed Alhabib", studentId: "202249540", program: "Information and Computer Science", degree: "B.S.", graduationDate: "2026-12-20", gpa: "3.61" } },
    { id: "ICS-2026-0002", holder: holder2, data: { studentName: "Asad Aldubaisi", studentId: "202157950", program: "Information and Computer Science", degree: "B.S.", graduationDate: "2026-12-20", gpa: "3.48" } },
    { id: "ICS-2026-0003", holder: holder3, data: { studentName: "Test Student", studentId: "202300001", program: "Information and Computer Science", degree: "B.S.", graduationDate: "2026-06-01", gpa: "2.95" } },
  ];

  // 1. Issue three credentials (hash -> ECDSA sign -> tx)
  for (const cr of creds) {
    const h = credentialHash(params.instCode, cr.data);
    const sig = await inst.signMessage(ethers.getBytes(h));
    const tx = await c.issueCredential(cr.id, h, cr.holder, sig);
    const rc = await tx.wait();
    cr.hash = h; cr.sig = sig; cr.tx = tx.hash;
    log(`[issue ${cr.id}] hash ${h}\n   canonical: ${canonicalJSON(cr.data)}\n   signature: ${sig}\n   tx ${tx.hash} block ${rc.blockNumber} gas ${rc.gasUsed}`);
    step("issue", { id: cr.id, hash: h, sig, tx: tx.hash, block: rc.blockNumber, gas: rc.gasUsed.toString(), holder: cr.holder, data: cr.data });
  }

  // 2. Negative cases (simulated with staticCall, no gas spent)
  const [a] = creds;
  await expectRevert("duplicate ID", () => c.issueCredential.staticCall(a.id, a.hash, a.holder, a.sig));
  const outsider = ethers.Wallet.createRandom();
  const outsiderSig = await outsider.signMessage(ethers.getBytes(a.hash));
  await expectRevert("bad signature (signed by another key)", () => c.issueCredential.staticCall("ICS-2026-9999", a.hash, a.holder, outsiderSig));
  await expectRevert("unauthorized issuer", () => c.connect(outsider.connect(ethers.provider)).issueCredential.staticCall("ICS-2026-9998", a.hash, a.holder, outsiderSig, { from: outsider.address }));
  await expectRevert("revoke unknown ID", () => c.revokeCredential.staticCall("ICS-0000-0000", "x"));
  await expectRevert("QR from another institution", () => c.verifyByQRCode("deadbeef:" + a.id, a.hash));

  // 3. Verification results
  const show = async (label, id, h) => {
    const r = await c.verifyCredential(id, h);
    log(`[verify ${label}] exists=${r[0]} valid=${r[1]} hashMatches=${r[2]} issuerAuthorized=${r[3]} signatureValid=${r[4]}`);
    step("verify", { label, id, r: [...r] });
  };
  await show("genuine ICS-2026-0001", a.id, a.hash);
  await show("tampered GPA 3.61->3.95", a.id, credentialHash(params.instCode, { ...a.data, gpa: "3.95" }));
  await show("unsalted hash (no instCode)", a.id, ethers.keccak256(ethers.toUtf8Bytes(canonicalJSON(a.data))));
  await show("non-existent ID", "ICS-2026-7777", a.hash);
  const qr = await c.verifyByQRCode(params.instCode + ":" + a.id, a.hash);
  log(`[verify by QR ${params.instCode}:${a.id}] valid=${qr[1]} hashMatches=${qr[2]}`);

  // 4. Revoke the third credential
  const r3 = creds[2];
  const rtx = await c.revokeCredential(r3.id, "Issued in error - wrong graduation term");
  const rrc = await rtx.wait();
  log(`[revoke ${r3.id}] tx ${rtx.hash} block ${rrc.blockNumber} gas ${rrc.gasUsed}`);
  step("revoke", { id: r3.id, tx: rtx.hash, block: rrc.blockNumber, gas: rrc.gasUsed.toString() });
  await show("after revoke ICS-2026-0003", r3.id, r3.hash);
  await expectRevert("revoke twice", () => c.revokeCredential.staticCall(r3.id, "again"));

  // 5. Fee-based verification from a separate verifier wallet
  const verifier = ethers.Wallet.createRandom().connect(ethers.provider);
  const fund = await inst.sendTransaction({ to: verifier.address, value: ethers.parseEther("0.002") });
  await fund.wait();
  log(`[fund verifier ${verifier.address}] 0.002 ETH tx ${fund.hash}`);
  const fee = await c.verificationFee();
  await expectRevert("fee too low", () => c.connect(verifier).requestVerification.staticCall(a.id, a.hash, { value: fee - 1n }));
  const vtx = await c.connect(verifier).requestVerification(creds[1].id, creds[1].hash, { value: fee });
  const vrc = await vtx.wait();
  log(`[paid verification ${creds[1].id}] fee ${ethers.formatEther(fee)} ETH tx ${vtx.hash} gas ${vrc.gasUsed}`);
  step("paidVerify", { tx: vtx.hash, fee: fee.toString(), verifier: verifier.address });
  log(`[balance] institution internal balance = ${ethers.formatEther(await c.balances(inst.address))} ETH`);

  const half = fee / 2n;
  const ttx = await c.transferBalance(holder1, half); await ttx.wait();
  log(`[transferBalance] ${ethers.formatEther(half)} ETH to ${holder1} tx ${ttx.hash}`);
  step("transfer", { tx: ttx.hash });
  const wtx = await c.withdraw(); await wtx.wait();
  log(`[withdraw] institution withdrew remaining balance tx ${wtx.hash}`);
  step("withdraw", { tx: wtx.hash });

  // Return leftover test ETH from the throwaway verifier wallet
  const left = await ethers.provider.getBalance(verifier.address);
  const feeData = await ethers.provider.getFeeData();
  const cost = 21000n * (feeData.maxFeePerGas || feeData.gasPrice) * 2n;
  if (left > cost) { const back = await verifier.sendTransaction({ to: inst.address, value: left - cost, gasLimit: 21000n }); await back.wait(); log(`[refund] leftover returned tx ${back.hash}`); }

  log("Total credentials on-chain:", (await c.totalCredentials()).toString());
  fs.mkdirSync(path.join(__dirname, "..", "docs"), { recursive: true });
  fs.writeFileSync(path.join(__dirname, "..", "docs", "demo-log.json"), JSON.stringify(result, (k, v) => (typeof v === "bigint" ? v.toString() : v), 2));
  fs.writeFileSync(path.join(__dirname, "..", "docs", "demo-output.txt"), out.join("\n"));
}
main().catch((e) => { console.error(e); process.exit(1); });
