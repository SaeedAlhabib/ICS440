const { expect } = require("chai");
const { ethers } = require("hardhat");
const { credentialHash } = require("../scripts/hash");
const params = require("../params.json");

describe("CredentialRegistry", () => {
  let c, inst, holder, verifier, other;
  const data = { studentName: "Test Student", studentId: "200000001", program: "Computer Engineering", graduationDate: "2026-06-01", gpa: "3.75" };
  const id = "CRED-2026-001";
  const h = credentialHash(params.instCode, data);

  beforeEach(async () => {
    [inst, holder, verifier, other] = await ethers.getSigners();
    c = await (await ethers.getContractFactory("CredentialRegistry")).deploy(params.institutionName, "0x" + params.instCode, "Computer Engineering", 1000n);
  });
  const sign = (s, hash) => s.signMessage(ethers.getBytes(hash));

  it("stores group parameters", async () => {
    expect(await c.institutionName()).to.equal("KFUPM-" + params.instCode);
    expect(await c.instCode()).to.equal("0x" + params.instCode);
  });

  it("issues and verifies", async () => {
    await expect(c.issueCredential(id, h, holder.address, await sign(inst, h))).to.emit(c, "CredentialIssued");
    const r = await c.verifyCredential(id, h);
    expect([...r]).to.deep.equal([true, true, true, true, true]);
  });

  it("detects tampered data", async () => {
    await c.issueCredential(id, h, holder.address, await sign(inst, h));
    const forged = credentialHash(params.instCode, { ...data, gpa: "4.00" });
    expect((await c.verifyCredential(id, forged)).hashMatches).to.equal(false);
  });

  it("rejects non-institution issuer and bad signature", async () => {
    await expect(c.connect(other).issueCredential(id, h, holder.address, await sign(other, h))).to.be.revertedWith("Not an authorized institution");
    await expect(c.issueCredential(id, h, holder.address, await sign(other, h))).to.be.revertedWith("Bad institution signature");
  });

  it("revokes but keeps history", async () => {
    await c.issueCredential(id, h, holder.address, await sign(inst, h));
    await expect(c.revokeCredential(id, "Issued in error")).to.emit(c, "CredentialRevoked");
    const d = await c.getCredentialDetails(id);
    expect(d.status).to.equal("Revoked");
    expect(d.credentialHash).to.equal(h);
    expect((await c.verifyCredential(id, h)).valid).to.equal(false);
  });

  it("verifies by QR payload", async () => {
    await c.issueCredential(id, h, holder.address, await sign(inst, h));
    expect((await c.verifyByQRCode(params.instCode + ":" + id, h)).valid).to.equal(true);
    await expect(c.verifyByQRCode("deadbeef:" + id, h)).to.be.revertedWith("QR from another institution");
  });

  it("charges fee, transfers and withdraws balance", async () => {
    await c.issueCredential(id, h, holder.address, await sign(inst, h));
    await expect(c.connect(verifier).requestVerification(id, h, { value: 999n })).to.be.revertedWith("Fee too low");
    await expect(c.connect(verifier).requestVerification(id, h, { value: 1000n })).to.emit(c, "VerificationRequested");
    expect(await c.balances(inst.address)).to.equal(1000n);
    await c.transferBalance(other.address, 400n);
    expect(await c.balances(other.address)).to.equal(400n);
    await expect(c.connect(other).withdraw()).to.changeEtherBalance(other, 400n);
  });
});
