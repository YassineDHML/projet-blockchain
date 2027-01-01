// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {MerkleProof} from "@openzeppelin/contracts/utils/cryptography/MerkleProof.sol";

/// @title Registre des empreintes de diplômes
/// @notice Enregistre l'empreinte SHA-256 d'un diplôme, ou la racine de Merkle d'une promotion.
/// Aucune donnée personnelle ni aucun document n'est stocké : uniquement des empreintes et des informations techniques.
/// @dev Convention de Merkle (identique dans lib/merkle.mjs) :
///  - feuille = keccak256(keccak256(abi.encode(empreinteSha256))) ; le double hachage empêche de faire passer
///    un nœud interne de 64 octets pour une feuille (seconde préimage) ;
///  - nœud = keccak256(min(a, b) ‖ max(a, b)) : paires triées, donc une preuve sans indication gauche/droite.
contract CertificateRegistry is AccessControl {
    /// @notice ADMIN gère les autorisations. Alias du rôle administrateur par défaut d'OpenZeppelin.
    bytes32 public constant ADMIN_ROLE = DEFAULT_ADMIN_ROLE;
    /// @notice ISSUER émet et révoque les diplômes.
    bytes32 public constant ISSUER_ROLE = keccak256("ISSUER_ROLE");

    enum Status {
        Unknown,
        Valid,
        Revoked
    }

    /// @dev Tient dans un seul emplacement de stockage (20 + 8 + 4 octets).
    struct Certificate {
        address issuer;
        uint64 issuedAt;
        uint32 promotion;
    }

    struct Batch {
        bytes32 merkleRoot;
        address issuer;
        uint64 issuedAt;
        uint32 promotion;
        uint32 size;
    }

    struct Revocation {
        address revokedBy;
        uint64 revokedAt;
        string reason;
    }

    mapping(bytes32 certHash => Certificate) private _certificates;
    mapping(bytes32 batchId => Batch) private _batches;
    /// @dev Commun aux deux modes d'émission : révoquer une empreinte vaut pour toutes ses voies de vérification.
    mapping(bytes32 certHash => Revocation) private _revocations;

    event CertificateIssued(bytes32 indexed certHash, address indexed issuer, uint32 promotion);
    event BatchIssued(
        bytes32 indexed batchId,
        bytes32 indexed merkleRoot,
        address indexed issuer,
        uint32 promotion,
        uint32 size
    );
    /// @param batchId Lot d'origine, ou zéro pour un diplôme émis individuellement.
    event CertificateRevoked(
        bytes32 indexed certHash,
        bytes32 indexed batchId,
        address indexed revokedBy,
        string reason
    );

    error EmptyHash();
    error EmptyBatch();
    error EmptyReason();
    error AlreadyIssued(bytes32 certHash);
    error BatchAlreadyIssued(bytes32 batchId);
    error UnknownCertificate(bytes32 certHash);
    error AlreadyRevoked(bytes32 certHash);

    /// @param issuer Compte du nœud Université. Le déployeur reçoit le rôle ADMIN, pas le rôle ISSUER.
    constructor(address issuer) {
        _grantRole(ADMIN_ROLE, msg.sender);
        _grantRole(ISSUER_ROLE, issuer);
    }

    // --- Émission -------------------------------------------------------------------------------

    /// @notice Enregistre l'empreinte SHA-256 d'un diplôme.
    /// @param promotion Année de la promotion, seule information technique associée.
    function issueCertificate(bytes32 certHash, uint32 promotion) external onlyRole(ISSUER_ROLE) {
        if (certHash == bytes32(0)) revert EmptyHash();
        if (_certificates[certHash].issuer != address(0)) revert AlreadyIssued(certHash);
        _certificates[certHash] = Certificate(msg.sender, uint64(block.timestamp), promotion);
        emit CertificateIssued(certHash, msg.sender, promotion);
    }

    /// @notice Enregistre la racine de Merkle d'une promotion.
    /// @param batchId Identifiant choisi par l'émetteur. Il ne dépend pas de l'ordre des transactions :
    /// les fichiers de preuve restent donc valables après une réorganisation de la chaîne.
    /// @param size Nombre de diplômes du lot, à titre informatif.
    function issueBatch(
        bytes32 batchId,
        bytes32 merkleRoot,
        uint32 promotion,
        uint32 size
    ) external onlyRole(ISSUER_ROLE) {
        if (batchId == bytes32(0) || merkleRoot == bytes32(0)) revert EmptyHash();
        if (size == 0) revert EmptyBatch();
        if (_batches[batchId].issuer != address(0)) revert BatchAlreadyIssued(batchId);
        _batches[batchId] = Batch(merkleRoot, msg.sender, uint64(block.timestamp), promotion, size);
        emit BatchIssued(batchId, merkleRoot, msg.sender, promotion, size);
    }

    // --- Révocation -----------------------------------------------------------------------------

    /// @notice Révoque un diplôme émis individuellement.
    /// @param reason Motif administratif, public : ne doit contenir aucune donnée personnelle.
    function revokeCertificate(bytes32 certHash, string calldata reason) external onlyRole(ISSUER_ROLE) {
        if (_certificates[certHash].issuer == address(0)) revert UnknownCertificate(certHash);
        _revoke(certHash, bytes32(0), reason);
    }

    /// @notice Révoque un seul diplôme d'un lot ; les autres diplômes du lot restent valides.
    /// @dev La preuve est exigée pour ne jamais révoquer une empreinte étrangère au registre.
    function revokeBatchCertificate(
        bytes32 certHash,
        bytes32 batchId,
        bytes32[] calldata proof,
        string calldata reason
    ) external onlyRole(ISSUER_ROLE) {
        if (!_isInBatch(certHash, batchId, proof)) revert UnknownCertificate(certHash);
        _revoke(certHash, batchId, reason);
    }

    // --- Vérification (lecture seule) -----------------------------------------------------------

    /// @notice Statut d'un diplôme émis individuellement.
    function verifyCertificate(
        bytes32 certHash
    ) external view returns (Status status, address issuer, uint64 issuedAt, uint32 promotion) {
        Certificate memory c = _certificates[certHash];
        if (c.issuer == address(0)) return (Status.Unknown, address(0), 0, 0);
        return (_statusOf(certHash), c.issuer, c.issuedAt, c.promotion);
    }

    /// @notice Statut d'un diplôme émis par lot, à partir de sa preuve de Merkle.
    /// @return status Unknown si le lot n'existe pas ou si la preuve est incorrecte.
    function verifyBatchCertificate(
        bytes32 certHash,
        bytes32 batchId,
        bytes32[] calldata proof
    ) external view returns (Status status, address issuer, uint64 issuedAt, uint32 promotion) {
        if (!_isInBatch(certHash, batchId, proof)) return (Status.Unknown, address(0), 0, 0);
        Batch memory b = _batches[batchId];
        return (_statusOf(certHash), b.issuer, b.issuedAt, b.promotion);
    }

    function getBatch(bytes32 batchId) external view returns (Batch memory) {
        return _batches[batchId];
    }

    function getRevocation(bytes32 certHash) external view returns (Revocation memory) {
        return _revocations[certHash];
    }

    /// @notice Feuille de l'arbre de Merkle associée à une empreinte SHA-256.
    function leafOf(bytes32 certHash) public pure returns (bytes32) {
        return keccak256(bytes.concat(keccak256(abi.encode(certHash))));
    }

    // --- Interne --------------------------------------------------------------------------------

    function _isInBatch(bytes32 certHash, bytes32 batchId, bytes32[] calldata proof) private view returns (bool) {
        bytes32 root = _batches[batchId].merkleRoot;
        return root != bytes32(0) && MerkleProof.verifyCalldata(proof, root, leafOf(certHash));
    }

    function _statusOf(bytes32 certHash) private view returns (Status) {
        return _revocations[certHash].revokedAt == 0 ? Status.Valid : Status.Revoked;
    }

    function _revoke(bytes32 certHash, bytes32 batchId, string calldata reason) private {
        if (bytes(reason).length == 0) revert EmptyReason();
        if (_revocations[certHash].revokedAt != 0) revert AlreadyRevoked(certHash);
        _revocations[certHash] = Revocation(msg.sender, uint64(block.timestamp), reason);
        emit CertificateRevoked(certHash, batchId, msg.sender, reason);
    }
}
