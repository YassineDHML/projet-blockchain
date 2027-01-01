// Déploie CertificateRegistry : npx hardhat run scripts/deployer.js --network <pow|poa>
const { writeFileSync, mkdirSync } = require("node:fs");
const { join } = require("node:path");
const hre = require("hardhat");
const comptes = require("../network/comptes/comptes.json");

async function main() {
  const [admin] = await hre.ethers.getSigners();
  const { chainId } = await hre.ethers.provider.getNetwork();
  const registre = await hre.ethers.deployContract("CertificateRegistry", [comptes.issuer], admin);
  await registre.waitForDeployment();
  const recu = await registre.deploymentTransaction().wait();

  const deploiement = {
    reseau: hre.network.name,
    chainId: Number(chainId),
    adresse: await registre.getAddress(),
    admin: admin.address,
    issuer: comptes.issuer,
    bloc: recu.blockNumber,
    transaction: recu.hash,
    gasUsed: Number(recu.gasUsed),
  };
  const dossier = join(__dirname, "../deploiements");
  mkdirSync(dossier, { recursive: true });
  writeFileSync(join(dossier, `${chainId}.json`), JSON.stringify(deploiement, null, 2) + "\n");
  const { abi } = await hre.artifacts.readArtifact("CertificateRegistry");
  writeFileSync(join(dossier, "abi.json"), JSON.stringify(abi, null, 1) + "\n");

  console.log(`CertificateRegistry déployé sur ${hre.network.name} (chainId ${chainId})`);
  console.log(`  adresse : ${deploiement.adresse}`);
  console.log(`  bloc    : ${deploiement.bloc}, gas : ${deploiement.gasUsed}`);
  console.log(`  ADMIN   : ${admin.address} -> ${await registre.hasRole(await registre.ADMIN_ROLE(), admin.address)}`);
  console.log(`  ISSUER  : ${comptes.issuer} -> ${await registre.hasRole(await registre.ISSUER_ROLE(), comptes.issuer)}`);
}
main().catch((e) => { console.error(e); process.exitCode = 1; });
