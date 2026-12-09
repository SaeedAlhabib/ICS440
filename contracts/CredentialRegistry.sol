// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title Decentralized Academic Credential Verification (ICS 440, Term 261)
/// @notice Only a salted keccak256 hash of each credential is stored on-chain; raw student data never is.
///         The institution also ECDSA-signs each hash (MetaMask personal_sign) and the contract checks
///         that the signature recovers to the institution address before accepting it.
contract CredentialRegistry {
    enum Status { None, Active, Revoked }

    struct Credential {
        bytes32 credentialHash;   // keccak256(instCode + canonicalJSON(data))
        address holder;
        address issuer;
        uint64 issuedAt;
        uint64 revokedAt;
        Status status;
        bytes signature;          // institution's ECDSA signature over credentialHash
        string revokeReason;
    }

    // ---- Group-specific parameters (Section 5) ----
    string public institutionName;  // "KFUPM-" + instCode
    bytes4 public instCode;         // first 8 hex chars of keccak256(sorted concatenated IDs)
    string public assignedProgram;

    address public owner;                          // deploying institution (admin)
    mapping(address => bool) public isInstitution; // role-based access control
    uint256 public verificationFee;                // optional fee (wei)
    mapping(address => uint256) public balances;   // fee balances (pull-payment)

    mapping(string => Credential) private credentials;
    string[] private credentialIds;

    event InstitutionUpdated(address indexed account, bool allowed);
    event CredentialIssued(string credentialId, bytes32 indexed credentialHash, address indexed holder, address indexed issuer, uint256 timestamp);
    event CredentialRevoked(string credentialId, address indexed issuer, string reason, uint256 timestamp);
    event VerificationRequested(string credentialId, address indexed verifier, bool valid, bool hashMatches, uint256 feePaid);
    event FeeUpdated(uint256 newFee);
    event BalanceTransferred(address indexed from, address indexed to, uint256 amount);
    event Withdrawn(address indexed account, uint256 amount);

    modifier onlyOwner() { require(msg.sender == owner, "Not owner"); _; }
    modifier onlyInstitution() { require(isInstitution[msg.sender], "Not an authorized institution"); _; }

    constructor(string memory _institutionName, bytes4 _instCode, string memory _assignedProgram, uint256 _verificationFee) {
        owner = msg.sender;
        institutionName = _institutionName;
        instCode = _instCode;
        assignedProgram = _assignedProgram;
        verificationFee = _verificationFee;
        isInstitution[msg.sender] = true;
        emit InstitutionUpdated(msg.sender, true);
    }

    // ---------------- Admin ----------------
    function setInstitution(address account, bool allowed) external onlyOwner {
        isInstitution[account] = allowed;
        emit InstitutionUpdated(account, allowed);
    }

    function setVerificationFee(uint256 fee) external onlyOwner {
        verificationFee = fee;
        emit FeeUpdated(fee);
    }

    // ---------------- Core ----------------
    function issueCredential(string calldata credentialId, bytes32 credentialHash, address holder, bytes calldata signature)
        external onlyInstitution
    {
        require(bytes(credentialId).length > 0, "Empty ID");
        require(credentialHash != bytes32(0), "Empty hash");
        require(credentials[credentialId].status == Status.None, "ID already used");
        require(recoverSigner(credentialHash, signature) == msg.sender, "Bad institution signature");

        credentials[credentialId] = Credential({
            credentialHash: credentialHash,
            holder: holder,
            issuer: msg.sender,
            issuedAt: uint64(block.timestamp),
            revokedAt: 0,
            status: Status.Active,
            signature: signature,
            revokeReason: ""
        });
        credentialIds.push(credentialId);
        emit CredentialIssued(credentialId, credentialHash, holder, msg.sender, block.timestamp);
    }

    function revokeCredential(string calldata credentialId, string calldata reason) external onlyInstitution {
        Credential storage c = credentials[credentialId];
        require(c.status == Status.Active, "Not active");
        require(c.issuer == msg.sender || msg.sender == owner, "Not issuer");
        c.status = Status.Revoked;          // record is kept (history preserved)
        c.revokedAt = uint64(block.timestamp);
        c.revokeReason = reason;
        emit CredentialRevoked(credentialId, msg.sender, reason, block.timestamp);
    }

    /// @notice Free read-only verification (no transaction needed).
    function verifyCredential(string calldata credentialId, bytes32 presentedHash)
        public view returns (bool exists, bool valid, bool hashMatches, bool issuerAuthorized, bool signatureValid)
    {
        Credential storage c = credentials[credentialId];
        exists = c.status != Status.None;
        if (!exists) return (false, false, false, false, false);
        valid = c.status == Status.Active;
        hashMatches = c.credentialHash == presentedHash;
        issuerAuthorized = isInstitution[c.issuer];
        signatureValid = recoverSigner(c.credentialHash, c.signature) == c.issuer;
    }

    /// @notice QR extension: QR payload format "<instCode-hex>:<credentialId>", e.g. "56d04a00:CRED-2026-001".
    function verifyByQRCode(string calldata qrPayload, bytes32 presentedHash)
        external view returns (bool exists, bool valid, bool hashMatches, bool issuerAuthorized, bool signatureValid)
    {
        bytes memory p = bytes(qrPayload);
        require(p.length > 9 && p[8] == ":", "Bad QR payload");
        bytes memory code = new bytes(8);
        for (uint i = 0; i < 8; i++) code[i] = p[i];
        require(keccak256(code) == keccak256(bytes(_toHex4(instCode))), "QR from another institution");
        bytes memory id = new bytes(p.length - 9);
        for (uint i = 9; i < p.length; i++) id[i - 9] = p[i];
        return this.verifyCredential(string(id), presentedHash);
    }

    /// @notice Fee extension: pay the verification fee; result is logged on-chain as an auditable event.
    function requestVerification(string calldata credentialId, bytes32 presentedHash) external payable returns (bool valid, bool hashMatches) {
        require(msg.value >= verificationFee, "Fee too low");
        (, valid, hashMatches, , ) = verifyCredential(credentialId, presentedHash);
        address issuer = credentials[credentialId].issuer;
        balances[issuer == address(0) ? owner : issuer] += msg.value;
        emit VerificationRequested(credentialId, msg.sender, valid, hashMatches, msg.value);
    }

    /// @notice Spec's optional transferBalance(sender, receiver): move internal fee balance between accounts.
    function transferBalance(address receiver, uint256 amount) external {
        require(balances[msg.sender] >= amount, "Insufficient balance");
        balances[msg.sender] -= amount;
        balances[receiver] += amount;
        emit BalanceTransferred(msg.sender, receiver, amount);
    }

    function withdraw() external {
        uint256 amount = balances[msg.sender];
        require(amount > 0, "Nothing to withdraw");
        balances[msg.sender] = 0;
        (bool ok, ) = payable(msg.sender).call{value: amount}("");
        require(ok, "Transfer failed");
        emit Withdrawn(msg.sender, amount);
    }

    function getCredentialDetails(string calldata credentialId) external view returns (
        bytes32 credentialHash, address holder, address issuer, uint64 issuedAt, uint64 revokedAt,
        string memory status, string memory revokeReason, bytes memory signature
    ) {
        Credential storage c = credentials[credentialId];
        require(c.status != Status.None, "Not found");
        status = c.status == Status.Active ? "Active" : "Revoked";
        return (c.credentialHash, c.holder, c.issuer, c.issuedAt, c.revokedAt, status, c.revokeReason, c.signature);
    }

    function totalCredentials() external view returns (uint256) { return credentialIds.length; }
    function credentialIdAt(uint256 i) external view returns (string memory) { return credentialIds[i]; }

    // ---------------- Crypto helpers ----------------
    /// @dev Recovers the signer of an EIP-191 personal_sign over the 32-byte hash.
    function recoverSigner(bytes32 hash, bytes memory sig) public pure returns (address) {
        if (sig.length != 65) return address(0);
        bytes32 r; bytes32 s; uint8 v;
        assembly { r := mload(add(sig, 32)) s := mload(add(sig, 64)) v := byte(0, mload(add(sig, 96))) }
        if (v < 27) v += 27;
        if (v != 27 && v != 28) return address(0);
        if (uint256(s) > 0x7FFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF5D576E7357A4501DDFE92F46681B20A0) return address(0);
        bytes32 ethHash = keccak256(abi.encodePacked("\x19Ethereum Signed Message:\n32", hash));
        return ecrecover(ethHash, v, r, s);
    }

    function _toHex4(bytes4 b) internal pure returns (string memory) {
        bytes memory hexChars = "0123456789abcdef";
        bytes memory out = new bytes(8);
        for (uint i = 0; i < 4; i++) {
            out[2 * i] = hexChars[uint8(b[i]) >> 4];
            out[2 * i + 1] = hexChars[uint8(b[i]) & 0x0f];
        }
        return string(out);
    }
}
