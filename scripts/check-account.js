// Prints the deployer address and balance (never prints the key).
const hre = require("hardhat");
(async () => {
  const [s] = await hre.ethers.getSigners();
  if (!s) throw new Error("PRIVATE_KEY missing in .env");
  const bal = await hre.ethers.provider.getBalance(s.address);
  console.log("Network:", hre.network.name, "| Address:", s.address, "| Balance:", hre.ethers.formatEther(bal), "ETH");
})().catch((e) => { console.error(e.message); process.exit(1); });
