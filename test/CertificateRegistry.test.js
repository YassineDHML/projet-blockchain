const { expect } = require("chai");
const { ethers } = require("hardhat");
const { loadFixture } = require("@nomicfoundation/hardhat-network-helpers");

const Statut = { Inconnu: 0n, Valide: 1n, Revoque: 2n };
const PROMOTION = 2026;
const LOT = ethers.encodeBytes32String("GL-2026");
const empreinte = (contenu) => ethers.sha256(ethers.toUtf8Bytes(contenu));

describe("CertificateRegistry", function () {
  let merkle;
  before(async () => { merkle = await import("../lib/merkle.mjs"); });

  async function deployer() {
    const [admin, universite, intrus, autreEmetteur] = await ethers.getSigners();
    const registre = await ethers.deployContract("CertificateRegistry", [universite.address], admin);
    return { registre, admin, universite, intrus, autreEmetteur };
  }
  async function avecDiplome() {
    const contexte = await deployer();
    const hash = empreinte("diplome-individuel");
    await contexte.registre.connect(contexte.universite).issueCertificate(hash, PROMOTION);
    return { ...contexte, hash };
  }
  async function avecLot() {
    const contexte = await deployer();
    const empreintes = Array.from({ length: 10 }, (_, i) => empreinte(`diplome-${i}`));
    const arbre = merkle.construireArbre(empreintes);
    await contexte.registre.connect(contexte.universite).issueBatch(LOT, arbre.racine, PROMOTION, arbre.taille);
    return { ...contexte, empreintes, arbre };
  }

  describe("Cas exigés par l'énoncé", function () {
    it("1. émet un diplôme et déclenche l'événement", async function () {
      const { registre, universite } = await loadFixture(deployer);
      const hash = empreinte("nouveau");
      await expect(registre.connect(universite).issueCertificate(hash, PROMOTION))
        .to.emit(registre, "CertificateIssued").withArgs(hash, universite.address, PROMOTION);
    });

    it("2. rejette la double émission", async function () {
      const { registre, universite, hash } = await loadFixture(avecDiplome);
      await expect(registre.connect(universite).issueCertificate(hash, PROMOTION))
        .to.be.revertedWithCustomError(registre, "AlreadyIssued").withArgs(hash);
    });

    it("3. rejette l'émission par un compte non autorisé, administrateur compris", async function () {
      const { registre, admin, intrus } = await loadFixture(deployer);
      for (const compte of [intrus, admin]) {
        await expect(registre.connect(compte).issueCertificate(empreinte("faux"), PROMOTION))
          .to.be.revertedWithCustomError(registre, "AccessControlUnauthorizedAccount")
          .withArgs(compte.address, await registre.ISSUER_ROLE());
        await expect(registre.connect(compte).issueBatch(LOT, empreinte("racine"), PROMOTION, 1))
          .to.be.revertedWithCustomError(registre, "AccessControlUnauthorizedAccount");
      }
    });

    it("4. vérifie un diplôme émis et signale une empreinte inconnue", async function () {
      const { registre, universite, hash } = await loadFixture(avecDiplome);
      const r = await registre.verifyCertificate(hash);
      expect([r.status, r.issuer, r.promotion]).to.deep.equal([Statut.Valide, universite.address, BigInt(PROMOTION)]);
      expect(r.issuedAt).to.be.greaterThan(0n);
      expect((await registre.verifyCertificate(empreinte("pdf modifié"))).status).to.equal(Statut.Inconnu);
    });

    it("5. révoque un diplôme avec un motif tracé par l'événement", async function () {
      const { registre, universite, hash } = await loadFixture(avecDiplome);
      await expect(registre.connect(universite).revokeCertificate(hash, "Erreur administrative"))
        .to.emit(registre, "CertificateRevoked").withArgs(hash, ethers.ZeroHash, universite.address, "Erreur administrative");
      const revocation = await registre.getRevocation(hash);
      expect([revocation.revokedBy, revocation.reason]).to.deep.equal([universite.address, "Erreur administrative"]);
    });

    it("6. vérifie un diplôme révoqué : statut Révoqué, émetteur toujours identifiable", async function () {
      const { registre, universite, hash } = await loadFixture(avecDiplome);
      await registre.connect(universite).revokeCertificate(hash, "Fraude");
      const r = await registre.verifyCertificate(hash);
      expect([r.status, r.issuer]).to.deep.equal([Statut.Revoque, universite.address]);
    });

    it("7. accepte une preuve de Merkle valide pour chaque diplôme du lot", async function () {
      const { registre, empreintes, arbre } = await loadFixture(avecLot);
      for (const e of empreintes)
        expect((await registre.verifyBatchCertificate(e, LOT, arbre.preuve(e))).status).to.equal(Statut.Valide);
    });

    it("8. rejette une preuve de Merkle incorrecte", async function () {
      const { registre, empreintes, arbre } = await loadFixture(avecLot);
      const preuve = arbre.preuve(empreintes[0]);
      const statut = async (...args) => (await registre.verifyBatchCertificate(...args)).status;
      const alteree = [ethers.keccak256(preuve[0]), ...preuve.slice(1)];
      expect(await statut(empreintes[0], LOT, alteree), "hash altéré").to.equal(Statut.Inconnu);
      expect(await statut(empreintes[0], LOT, preuve.slice(1)), "preuve tronquée").to.equal(Statut.Inconnu);
      expect(await statut(empreintes[0], LOT, [...preuve].reverse()), "ordre inversé").to.equal(Statut.Inconnu);
      expect(await statut(empreintes[1], LOT, preuve), "preuve d'un autre diplôme").to.equal(Statut.Inconnu);
      expect(await statut(empreintes[0], ethers.encodeBytes32String("AUTRE"), preuve), "lot inexistant").to.equal(Statut.Inconnu);
    });
  });

  describe("Rôles", function () {
    it("donne ADMIN au déployeur et ISSUER au compte de l'université, séparément", async function () {
      const { registre, admin, universite } = await loadFixture(deployer);
      const [ADMIN, ISSUER] = [await registre.ADMIN_ROLE(), await registre.ISSUER_ROLE()];
      expect(await registre.hasRole(ADMIN, admin.address)).to.equal(true);
      expect(await registre.hasRole(ISSUER, admin.address)).to.equal(false);
      expect(await registre.hasRole(ISSUER, universite.address)).to.equal(true);
      expect(await registre.hasRole(ADMIN, universite.address)).to.equal(false);
    });

    it("permet à ADMIN de remplacer un émetteur compromis", async function () {
      const { registre, admin, universite, autreEmetteur, hash } = await loadFixture(avecDiplome);
      const ISSUER = await registre.ISSUER_ROLE();
      await registre.connect(admin).revokeRole(ISSUER, universite.address);
      await registre.connect(admin).grantRole(ISSUER, autreEmetteur.address);
      await expect(registre.connect(universite).issueCertificate(empreinte("vol"), PROMOTION))
        .to.be.revertedWithCustomError(registre, "AccessControlUnauthorizedAccount");
      await expect(registre.connect(autreEmetteur).revokeCertificate(hash, "Clé compromise")).to.emit(registre, "CertificateRevoked");
    });

    it("interdit à un émetteur d'accorder des rôles", async function () {
      const { registre, universite, intrus } = await loadFixture(deployer);
      await expect(registre.connect(universite).grantRole(await registre.ISSUER_ROLE(), intrus.address))
        .to.be.revertedWithCustomError(registre, "AccessControlUnauthorizedAccount");
    });
  });

  describe("Émission par lot", function () {
    it("enregistre les informations du lot et l'événement", async function () {
      const { registre, universite, arbre } = await loadFixture(avecLot);
      const lot = await registre.getBatch(LOT);
      expect([lot.merkleRoot, lot.issuer, lot.promotion, lot.size]).to.deep.equal([arbre.racine, universite.address, BigInt(PROMOTION), 10n]);
      await expect(registre.connect(universite).issueBatch(ethers.encodeBytes32String("B"), arbre.racine, PROMOTION, 10))
        .to.emit(registre, "BatchIssued").withArgs(ethers.encodeBytes32String("B"), arbre.racine, universite.address, PROMOTION, 10);
    });

    it("rejette un identifiant de lot déjà utilisé, une racine nulle et un lot vide", async function () {
      const { registre, universite, arbre } = await loadFixture(avecLot);
      const r = registre.connect(universite);
      await expect(r.issueBatch(LOT, arbre.racine, PROMOTION, 10)).to.be.revertedWithCustomError(registre, "BatchAlreadyIssued");
      await expect(r.issueBatch(ethers.encodeBytes32String("B"), ethers.ZeroHash, PROMOTION, 1)).to.be.revertedWithCustomError(registre, "EmptyHash");
      await expect(r.issueBatch(ethers.encodeBytes32String("B"), arbre.racine, PROMOTION, 0)).to.be.revertedWithCustomError(registre, "EmptyBatch");
      await expect(r.issueCertificate(ethers.ZeroHash, PROMOTION)).to.be.revertedWithCustomError(registre, "EmptyHash");
    });
  });

  describe("Révocation", function () {
    it("révoque un seul diplôme d'un lot sans toucher aux autres", async function () {
      const { registre, universite, empreintes, arbre } = await loadFixture(avecLot);
      const [cible, ...autres] = empreintes;
      await expect(registre.connect(universite).revokeBatchCertificate(cible, LOT, arbre.preuve(cible), "Erreur de saisie"))
        .to.emit(registre, "CertificateRevoked").withArgs(cible, LOT, universite.address, "Erreur de saisie");
      expect((await registre.verifyBatchCertificate(cible, LOT, arbre.preuve(cible))).status).to.equal(Statut.Revoque);
      for (const e of autres)
        expect((await registre.verifyBatchCertificate(e, LOT, arbre.preuve(e))).status).to.equal(Statut.Valide);
    });

    it("rejette une révocation non autorisée, inconnue, répétée ou sans motif", async function () {
      const { registre, universite, intrus, hash } = await loadFixture(avecDiplome);
      const r = registre.connect(universite);
      await expect(registre.connect(intrus).revokeCertificate(hash, "x")).to.be.revertedWithCustomError(registre, "AccessControlUnauthorizedAccount");
      await expect(r.revokeCertificate(empreinte("jamais émis"), "x")).to.be.revertedWithCustomError(registre, "UnknownCertificate");
      await expect(r.revokeBatchCertificate(hash, LOT, [], "x")).to.be.revertedWithCustomError(registre, "UnknownCertificate");
      await expect(r.revokeCertificate(hash, "")).to.be.revertedWithCustomError(registre, "EmptyReason");
      await r.revokeCertificate(hash, "Fraude");
      await expect(r.revokeCertificate(hash, "Fraude")).to.be.revertedWithCustomError(registre, "AlreadyRevoked");
      await expect(r.issueCertificate(hash, PROMOTION), "un diplôme révoqué ne peut pas être réémis").to.be.revertedWithCustomError(registre, "AlreadyIssued");
    });
  });

  describe("Convention de Merkle partagée avec l'application", function () {
    it("produit la même racine et les mêmes preuves que @openzeppelin/merkle-tree, pour 1 à 33 diplômes", async function () {
      const { StandardMerkleTree } = require("@openzeppelin/merkle-tree");
      const { registre } = await loadFixture(deployer);
      for (let n = 1; n <= 33; n++) {
        const empreintes = Array.from({ length: n }, (_, i) => empreinte(`${n}-${i}`));
        const arbre = merkle.construireArbre(empreintes);
        const reference = StandardMerkleTree.of(empreintes.map((e) => [e]), ["bytes32"]);
        expect(arbre.racine).to.equal(reference.root);
        for (const e of empreintes) {
          expect(arbre.preuve(e)).to.deep.equal(reference.getProof([e]));
          expect(merkle.verifierPreuve(e, arbre.preuve(e), arbre.racine)).to.equal(true);
        }
      }
      expect(await registre.leafOf(empreinte("x"))).to.equal(merkle.feuille(empreinte("x")));
    });

    it("ne dépend pas de l'ordre des fichiers et refuse doublons et lot vide", async function () {
      const e = ["a", "b", "c", "d", "e"].map(empreinte);
      expect(merkle.construireArbre([...e].reverse()).racine).to.equal(merkle.construireArbre(e).racine);
      expect(() => merkle.construireArbre([e[0], e[0]])).to.throw("deux fois");
      expect(() => merkle.construireArbre([])).to.throw("au moins un");
      expect(() => merkle.construireArbre(e).preuve(empreinte("z"))).to.throw("ne fait pas partie");
    });

    it("n'accepte pas un nœud interne présenté comme un diplôme (seconde préimage)", async function () {
      const { registre, empreintes, arbre } = await loadFixture(avecLot);
      const preuve = arbre.preuve(empreintes[0]);
      const parent = merkle.hacherPaire(merkle.feuille(empreintes[0]), preuve[0]);
      expect((await registre.verifyBatchCertificate(parent, LOT, preuve.slice(1))).status).to.equal(Statut.Inconnu);
    });
  });

  it("ne contient pas l'instruction PUSH0, absente des deux réseaux privés", async function () {
    const { deployedBytecode, bytecode } = await require("hardhat").artifacts.readArtifact("CertificateRegistry");
    const contientPush0 = (code) => {
      const octets = ethers.getBytes(code);
      const fin = octets.length - (octets.at(-2) * 256 + octets.at(-1)) - 2; // métadonnées CBOR exclues
      for (let i = 0; i < fin; i++) {
        if (octets[i] === 0x5f) return true;
        if (octets[i] >= 0x60 && octets[i] <= 0x7f) i += octets[i] - 0x5f; // saute les données des PUSH1 à PUSH32
      }
      return false;
    };
    expect(contientPush0("0x5f6000" + "00".repeat(2)), "témoin").to.equal(true);
    expect(contientPush0(bytecode)).to.equal(false);
    expect(contientPush0(deployedBytecode)).to.equal(false);
  });
});
