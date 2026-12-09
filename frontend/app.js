/* global ethers, QRCode, Html5Qrcode */
const P = window.GROUP_PARAMS;
const C = window.CONTRACT;
const $ = (id) => document.getElementById(id);
let provider, signer, contract;
// Read-only access (no wallet needed) for verifiers, through a public Sepolia RPC
const READ_RPC = "https://ethereum-sepolia-rpc.publicnode.com";
const readProvider = C ? new ethers.JsonRpcProvider(READ_RPC, C.chainId, { staticNetwork: true }) : null;
const readContract = C ? new ethers.Contract(C.address, C.abi, readProvider) : null;

// Salted hash: keccak256(instCode + canonicalJSON(data)) -- identical to scripts/hash.js
function canonicalJSON(obj) {
  return JSON.stringify(Object.keys(obj).sort().reduce((o, k) => ((o[k] = String(obj[k]).trim()), o), {}));
}
const credHash = (data) => ethers.keccak256(ethers.toUtf8Bytes(P.instCode + canonicalJSON(data)));
const readForm = (p) => ({
  studentName: $(p + "Name").value, studentId: $(p + "Sid").value, program: $(p + "Program").value,
  degree: $(p + "Degree").value, graduationDate: $(p + "Date").value, gpa: $(p + "Gpa").value,
});
const explorer = (tx) => (C && C.chainId === 11155111
  ? `<a target="_blank" href="https://sepolia.etherscan.io/tx/${tx}">${tx.slice(0, 12)}…</a>`
  : tx.slice(0, 12) + "…");
const errMsg = (e) => e.shortMessage || e.reason || e.message;

// Tabs
document.querySelectorAll("nav button").forEach((b) => (b.onclick = () => {
  document.querySelectorAll("nav button, .tab").forEach((e) => e.classList.remove("active"));
  b.classList.add("active");
  $(b.dataset.tab).classList.add("active");
}));

$("instInfo").textContent = `${P.institutionName} · instCode ${P.instCode} · Program: ${P.assignedProgram}` +
  (C ? ` · Contract ${C.address} (${C.network})` : " · contract not deployed yet (run npm run deploy:...)");
if (!P.assignedProgram.startsWith("UNKNOWN")) $("fProgram").value = P.assignedProgram;

// Deployment panel: every value is read from the deployed contract, not from local config
async function loadDeployment() {
  const body = $("deployBody");
  if (!readContract) { body.innerHTML = "<tr><td>Contract not deployed yet</td></tr>"; return; }
  try {
    const [name, code, program, owner, total, fee, net] = await Promise.all([
      readContract.institutionName(), readContract.instCode(), readContract.assignedProgram(),
      readContract.owner(), readContract.totalCredentials(), readContract.verificationFee(), readProvider.getNetwork(),
    ]);
    const addrLink = (a) => `<a target="_blank" href="https://sepolia.etherscan.io/address/${a}">${a}</a>`;
    const rows = [
      ["Network", `${C.network} (chainId ${net.chainId})`],
      ["Contract", addrLink(C.address)],
      ["Institution wallet", addrLink(owner)],
      ["Institution name", name],
      ["instCode", code],
      ["Assigned program", program],
      ["Credentials issued", total.toString()],
      ["Verification fee", ethers.formatEther(fee) + " ETH"],
    ];
    body.innerHTML = rows.map(([k, v]) => `<tr><td>${k}</td><td>${v}</td></tr>`).join("");
  } catch (e) { body.innerHTML = `<tr><td class='bad'>${errMsg(e)}</td></tr>`; }
}
loadDeployment();

$("previewBtn").onclick = () => {
  const data = readForm("f");
  $("issueOut").textContent = `Canonical data (stays off-chain):\n${canonicalJSON(data)}\n\nSalted input: "${P.instCode}" + canonical data\nSalted hash (keccak256): ${credHash(data)}`;
};

async function connect() {
  if (!window.ethereum) return alert("Install MetaMask first.");
  if (!C) return alert("frontend/contract.js missing: deploy the contract first.");
  provider = new ethers.BrowserProvider(window.ethereum);
  await provider.send("eth_requestAccounts", []);
  const net = await provider.getNetwork();
  if (Number(net.chainId) !== C.chainId) {
    try { await provider.send("wallet_switchEthereumChain", [{ chainId: "0x" + C.chainId.toString(16) }]); }
    catch { return alert(`Switch MetaMask to chain ${C.chainId} (${C.network}).`); }
    provider = new ethers.BrowserProvider(window.ethereum);
  }
  signer = await provider.getSigner();
  contract = new ethers.Contract(C.address, C.abi, signer);
  const addr = await signer.getAddress();
  const isInst = await contract.isInstitution(addr);
  $("account").textContent = `${addr} ${isInst ? "(institution)" : "(verifier / holder)"}`;
}
$("connectBtn").onclick = connect;
const need = async () => { if (!contract) await connect(); return !!contract; };

// Issue
$("issueBtn").onclick = async () => {
  if (!(await need())) return;
  const out = $("issueOut");
  try {
    const id = $("cId").value.trim();
    const holder = $("cHolder").value.trim();
    const data = readForm("f");
    const h = credHash(data);
    out.textContent = `Canonical data (stays off-chain):\n${canonicalJSON(data)}\n\nSalted hash: ${h}\nSign in MetaMask…`;
    const sig = await signer.signMessage(ethers.getBytes(h)); // ECDSA personal_sign
    out.textContent += `\nSignature: ${sig}\nSending transaction…`;
    const tx = await contract.issueCredential(id, h, holder, sig);
    out.innerHTML = out.textContent + `\nTx: ${explorer(tx.hash)} (waiting…)`;
    await tx.wait();
    out.innerHTML += "\n<span class='ok'>Issued ✔</span>";
    const payload = `${P.instCode}:${id}`;
    $("qrBox").innerHTML = `<p>QR for the holder (payload <code>${payload}</code>):</p>`;
    new QRCode($("qrBox"), { text: payload, width: 160, height: 160 });
  } catch (e) { out.innerHTML += `\n<span class='bad'>${errMsg(e)}</span>`; }
};

// Revoke
$("revokeBtn").onclick = async () => {
  if (!(await need())) return;
  const out = $("revokeOut");
  try {
    const tx = await contract.revokeCredential($("rId").value.trim(), $("rReason").value.trim());
    out.innerHTML = `Tx: ${explorer(tx.hash)} (waiting…)`;
    await tx.wait();
    out.innerHTML += " <span class='ok'>Revoked ✔</span>";
  } catch (e) { out.innerHTML = `<span class='bad'>${errMsg(e)}</span>`; }
};

// Verify
function parseId(raw) {
  raw = raw.trim();
  if (/^[0-9a-f]{8}:/i.test(raw)) {
    if (raw.slice(0, 8).toLowerCase() !== P.instCode) throw new Error("QR belongs to another institution");
    return raw.slice(9);
  }
  return raw;
}
async function showVerify(feeTxHash) {
  const out = $("verifyOut");
  try {
    const id = parseId($("vId").value);
    const h = credHash(readForm("v"));
    const [exists, valid, match, issuerOk, sigOk] = await readContract.verifyCredential(id, h);
    if (!exists) { out.innerHTML = `<p class='bad'>✘ No credential with ID "${id}"</p>`; return; }
    const d = await readContract.getCredentialDetails(id);
    // Independent off-chain ECDSA check of the stored signature
    const recovered = ethers.verifyMessage(ethers.getBytes(d.credentialHash), d.signature);
    const sigMatches = sigOk && recovered.toLowerCase() === d.issuer.toLowerCase();
    const row = (ok, t) => `<li class='${ok ? "ok" : "bad"}'>${ok ? "✔" : "✘"} ${t}</li>`;
    const overall = valid && match && issuerOk && sigMatches;
    const fmt = (t) => new Date(Number(t) * 1000).toLocaleString();
    out.innerHTML = `<h3 class='${overall ? "ok" : "bad"}'>${overall ? "AUTHENTIC & VALID" : "NOT VALID"}</h3><ul>
      ${row(valid, "Status: " + d.status + (d.revokeReason ? " (" + d.revokeReason + ")" : ""))}
      ${row(match, "Presented data matches on-chain hash")}
      ${row(issuerOk, "Issuer is an authorized institution")}
      ${row(sigMatches, "Institution ECDSA signature valid (recovered " + recovered + ")")}
      </ul><pre>Issuer: ${d.issuer}\nHolder: ${d.holder}\nIssued: ${fmt(d.issuedAt)}` +
      (Number(d.revokedAt) ? `\nRevoked: ${fmt(d.revokedAt)}` : "") +
      `\nStored hash:    ${d.credentialHash}\nPresented hash: ${h}` +
      (feeTxHash ? `\nFee receipt tx: ${feeTxHash}` : "") + "</pre>";
  } catch (e) { out.innerHTML = `<p class='bad'>${errMsg(e)}</p>`; }
}
$("verifyBtn").onclick = () => showVerify();
$("verifyFeeBtn").onclick = async () => {
  if (!(await need())) return;
  try {
    const fee = await contract.verificationFee();
    const tx = await contract.requestVerification(parseId($("vId").value), credHash(readForm("v")), { value: fee });
    $("verifyOut").textContent = "Paying fee… " + tx.hash;
    await tx.wait();
    showVerify(tx.hash);
  } catch (e) { $("verifyOut").innerHTML = `<p class='bad'>${errMsg(e)}</p>`; }
};

// QR scan (camera needs http://localhost or https)
let scanner;
$("scanBtn").onclick = async () => {
  try {
    scanner = scanner || new Html5Qrcode("reader");
    await scanner.start({ facingMode: "environment" }, { fps: 10, qrbox: 220 }, async (text) => {
      $("vId").value = text;
      await scanner.stop();
    });
  } catch (e) { alert("Camera error: " + errMsg(e)); }
};

// History
$("historyBtn").onclick = async () => {
  const body = $("historyBody");
  body.innerHTML = "<tr><td colspan=5>Loading…</td></tr>";
  try {
    const latest = await readProvider.getBlockNumber();
    const fromBlock = Math.max(0, latest - 49000);
    const names = ["CredentialIssued", "CredentialRevoked", "VerificationRequested"];
    const logs = (await Promise.all(names.map((n) => readContract.queryFilter(n, fromBlock)))).flat()
      .sort((a, b) => a.blockNumber - b.blockNumber);
    body.innerHTML = logs.map((l) => {
      const a = l.args;
      let det = "";
      if (l.fragment.name === "CredentialIssued") det = `hash ${a.credentialHash.slice(0, 14)}… holder ${a.holder}`;
      if (l.fragment.name === "CredentialRevoked") det = `reason: ${a.reason}`;
      if (l.fragment.name === "VerificationRequested") det = `by ${a.verifier} valid=${a.valid} match=${a.hashMatches} fee=${a.feePaid} wei`;
      return `<tr><td>${l.blockNumber}</td><td>${l.fragment.name}</td><td>${a.credentialId}</td><td>${det}</td><td>${explorer(l.transactionHash)}</td></tr>`;
    }).join("") || "<tr><td colspan=5>No events</td></tr>";
  } catch (e) { body.innerHTML = `<tr><td colspan=5 class='bad'>${errMsg(e)}</td></tr>`; }
};
