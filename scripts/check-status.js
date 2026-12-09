const hre = require("hardhat");
const C = require("fs").readFileSync("frontend/contract.js", "utf8");
const addr = C.match(/"address": "(0x[0-9a-fA-F]+)"/)[1];
(async () => {
  const c = await hre.ethers.getContractAt("CredentialRegistry", addr);
  for (const id of ["ICS-2026-0001", "ICS-2026-0002", "ICS-2026-0003"]) {
    const d = await c.getCredentialDetails(id);
    console.log(id, d.status, d.revokeReason);
  }
  try { await c.revokeCredential.staticCall("ICS-2026-0003", "again"); console.log("revoke twice: succeeded?!"); }
  catch (e) { console.log("revoke twice reverted:", e.reason || e.shortMessage); }
})();
