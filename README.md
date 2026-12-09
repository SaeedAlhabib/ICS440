# ICS 440 – Decentralized Academic Credential Verification (Term 261)

**Group members:** Saeed Alhabib (202249540) · Asad Aldubaisi (202157950)
**Group number:** 9 → program index 9 mod 5 = 4

**Live site:** https://team9-blockchainproject.vercel.app

## Group-specific parameters (Section 5)

| Field | Value |
|---|---|
| Sorted, concatenated IDs | `202157950202249540` |
| keccak256 | `0x56d04a0048ed6a30d2dee37c5b3d8f62b19bf8cb8056f3686f5e14303fcfe7a5` |
| **instCode** | `56d04a00` |
| **Institution name** | `KFUPM-56d04a00` |
| Assigned program | 9 mod 5 = 4 → Information and Computer Science |
| Hash salt rule | `credentialHash = keccak256("56d04a00" + canonicalJSON(data))` |

Regenerate any time with `npm run params` (writes `params.json` and `frontend/params.js`).

## Layout

```
contracts/CredentialRegistry.sol   smart contract (issue / revoke / verify / details / QR / fee)
scripts/derive-params.js           Section 5 parameter derivation
scripts/hash.js                    salted credential hash (same algorithm as the frontend)
scripts/deploy.js                  deploys and writes frontend/contract.js (address + ABI)
test/CredentialRegistry.test.js    7 automated tests
frontend/                          HTML/JS dApp (ethers v6 + MetaMask + QR generate/scan)
```

## Contract features
- `issueCredential(id, hash, holder, signature)` – institution only; the contract checks that the ECDSA signature over the hash recovers to the sender.
- `revokeCredential(id, reason)` – institution only; history is kept on-chain.
- `verifyCredential(id, presentedHash)` – anyone, free; returns exists / valid / hashMatches / issuerAuthorized / signatureValid.
- `getCredentialDetails(id)` – hash, holder, issuer, issue/revoke dates, status, reason, signature.
- **Bonus:** `verifyByQRCode("56d04a00:<id>", hash)`, `requestVerification` (pays a fee and logs a receipt event), `transferBalance`, `withdraw`, role-based `setInstitution`.
- Events: `CredentialIssued`, `CredentialRevoked`, `VerificationRequested`, `BalanceTransferred`, ...

## Setup steps

### 1. One-time
1. Install the **MetaMask** extension and create a wallet. Make two or three accounts: *Institution*, *Holder*, *Verifier*.
2. Enable test networks in MetaMask → select **Sepolia**.
3. Get free Sepolia ETH for the Institution account from the Google Cloud Web3 faucet (https://cloud.google.com/application/web3/faucet/ethereum/sepolia). Send a little to the Verifier account too (for the fee demo).
4. In this folder: `npm install` (already done).
5. Ask the instructor for your **group number**, put it in `group.config.json` (`groupNumber`), and fill programs 2–4 from Appendix A. Then run `npm run params`.

### 2. Test locally
```
npm test
```

### 3. Deploy to Sepolia — Option A: Hardhat (recommended)
1. Copy `.env.example` to `.env`. Paste the Institution account's private key (MetaMask → account details → show private key; **test account only, never commit `.env`**).
2. `npm run deploy:sepolia` → prints the contract address + Etherscan link and writes `frontend/contract.js`.

### 3. Deploy to Sepolia — Option B: Remix + MetaMask (no private key in a file)
1. Open https://remix.ethereum.org, paste `contracts/CredentialRegistry.sol`, compile with 0.8.24.
2. Deploy & Run → Environment: *Injected Provider – MetaMask* (Sepolia). Constructor args:
   `"KFUPM-56d04a00", 0x56d04a00, "<your program>", 100000000000000`
3. Copy the address, and create `frontend/contract.js`:
   `window.CONTRACT = { address: "0x...", network: "sepolia", chainId: 11155111, abi: [ ...ABI copied from Remix... ] };`
   (or simply run `npx hardhat compile` and use Option A's script).

### 4. Run the frontend
```
npm run frontend
```
Open http://localhost:8080 in the browser with MetaMask (must be http://localhost, not file://, for MetaMask and the camera).



