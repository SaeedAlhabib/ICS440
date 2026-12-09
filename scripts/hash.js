// Salted credential hash: keccak256(instCode + canonicalJSON(data)). Same algorithm as frontend/app.js.
const { keccak256, toUtf8Bytes } = require("ethers");
function canonicalJSON(obj) {
  return JSON.stringify(Object.keys(obj).sort().reduce((o, k) => ((o[k] = String(obj[k]).trim()), o), {}));
}
function credentialHash(instCode, data) {
  return keccak256(toUtf8Bytes(instCode + canonicalJSON(data)));
}
module.exports = { canonicalJSON, credentialHash };
if (require.main === module) {
  const params = require("../params.json");
  const data = JSON.parse(process.argv[2] || "{}");
  console.log(credentialHash(params.instCode, data));
}
