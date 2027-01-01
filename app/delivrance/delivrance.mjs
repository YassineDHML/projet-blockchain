import { Wallet } from "ethers";
import { $, connecter, element, suivreNoeud } from "/lib/page.mjs";
import { construireArbre } from "/lib/merkle.mjs";
import { creerPreuve, empreinteSha256, estPdf, expliquerErreur, idLot, lirePreuve, verifierDiplome } from "/lib/registre.mjs";

const contexte = await connecter().catch((e) => { $("etat").textContent = e.message; $("etat").className = "etat erreur"; });
if (contexte) await suivreNoeud(contexte, $("etat"));

let registre;          // contrat signé par le compte ouvert ; la clé déchiffrée ne quitte pas cette page
let diplomes = [];     // { nom, empreinte, etat, preuve }
const dire = (id, texte, classe = "") => { $(id).textContent = texte; $(id).className = `message ${classe}`; };
const modeLot = () => document.querySelector("[name=mode]:checked").value === "lot";

function actualiser() {
  $("liste").hidden = $("emission").hidden = diplomes.length === 0;
  $("liste").tBodies[0].replaceChildren(...diplomes.map((d) => element("tr", {},
    element("td", {}, d.nom), element("td", { className: "hash" }, d.empreinte),
    element("td", {}, d.etat, d.preuve && element("br"), d.preuve && lienPreuve(d)))));
  $("champ-lot").hidden = !modeLot();
  $("lot").required = modeLot();
  $("racine").textContent = modeLot() && diplomes.length ? `Racine de Merkle : ${construireArbre(diplomes.map((d) => d.empreinte)).racine}` : "";
  $("emettre").disabled = !registre || !diplomes.length;
  $("revoquer").disabled = !registre;
  $("telecharger").hidden = !diplomes.some((d) => d.preuve);
}
const lienPreuve = (d) => element("a", {
  href: URL.createObjectURL(new Blob([JSON.stringify(d.preuve, null, 2)], { type: "application/json" })),
  download: d.nom.replace(/\.pdf$/i, "") + ".preuve.json",
}, "Télécharger la preuve");

$("ouverture").addEventListener("submit", async (e) => {
  e.preventDefault();
  dire("compte", "Déchiffrement de la clé…");
  try {
    const wallet = await Wallet.fromEncryptedJson(await $("keystore").files[0].text(), $("motdepasse").value);
    const autorise = await contexte.registre.hasRole(await contexte.registre.ISSUER_ROLE(), wallet.address);
    registre = contexte.registre.connect(wallet.connect(contexte.fournisseur));
    dire("compte", `Compte ${wallet.address} ouvert. ${autorise ? "Il a le rôle ISSUER." : "Il n'a PAS le rôle ISSUER : le contrat refusera ses émissions."}`, autorise ? "succes" : "erreur");
  } catch (erreur) { registre = undefined; dire("compte", expliquerErreur(erreur), "erreur"); }
  $("motdepasse").value = "";
  actualiser();
});

$("pdfs").addEventListener("change", async () => {
  dire("suivi-emission", "");
  const lus = await Promise.all([...$("pdfs").files].map(async (f) => ({ nom: f.name, octets: await f.arrayBuffer() })));
  const refuses = lus.filter((f) => !estPdf(f.octets));
  const parEmpreinte = new Map();
  for (const f of lus.filter((f) => estPdf(f.octets))) {
    const empreinte = await empreinteSha256(f.octets);
    parEmpreinte.set(empreinte, { nom: f.nom, empreinte, etat: "Non émis" });
  }
  diplomes = [...parEmpreinte.values()];
  await Promise.all(diplomes.map(async (d) => {
    const { statut } = await verifierDiplome({ ...contexte, empreinte: d.empreinte });
    if (statut !== "inconnu") d.etat = statut === "valide" ? "Déjà émis" : "Révoqué";
  }));
  if (refuses.length) dire("suivi-emission", `Ignorés, ce ne sont pas des PDF : ${refuses.map((f) => f.nom).join(", ")}`, "erreur");
  actualiser();
});
document.querySelectorAll("[name=mode]").forEach((r) => r.addEventListener("change", actualiser));

$("emission").addEventListener("submit", async (e) => {
  e.preventDefault();
  $("emettre").disabled = true;
  const promotion = Number($("promotion").value);
  try {
    if (modeLot()) {
      const lot = $("lot").value.trim();
      const arbre = construireArbre(diplomes.map((d) => d.empreinte));
      const tx = await registre.issueBatch(idLot(lot), arbre.racine, promotion, arbre.taille);
      dire("suivi-emission", `Transaction ${tx.hash} envoyée, en attente d'un bloc…`);
      const recu = await tx.wait();
      for (const d of diplomes) Object.assign(d, { etat: `Émis, lot ${lot}`, preuve: creerPreuve({ lot, empreinte: d.empreinte, arbre, deploiement: contexte.deploiement }) });
      dire("suivi-emission", `Promotion de ${arbre.taille} diplômes inscrite au bloc ${recu.blockNumber} : 1 transaction, ${recu.gasUsed} gas. Remettez à chaque diplômé son PDF et son fichier de preuve.`, "succes");
    } else {
      const envois = [];
      for (const d of diplomes) { // l'envoi est séquentiel (nonces), l'attente commune
        envois.push([d, await registre.issueCertificate(d.empreinte, promotion, { nonce: envois.length ? envois.at(-1)[1].nonce + 1 : undefined })]);
        dire("suivi-emission", `${envois.length}/${diplomes.length} transactions envoyées…`);
      }
      const recus = await Promise.all(envois.map(async ([d, tx]) => { const r = await tx.wait(); d.etat = `Émis, bloc ${r.blockNumber}`; actualiser(); return r; }));
      dire("suivi-emission", `${recus.length} diplôme(s) inscrit(s) : ${recus.length} transaction(s), ${recus.reduce((s, r) => s + r.gasUsed, 0n)} gas au total.`, "succes");
    }
  } catch (erreur) { dire("suivi-emission", expliquerErreur(erreur), "erreur"); }
  actualiser();
});

$("telecharger").addEventListener("click", () => $("liste").querySelectorAll("a[download]").forEach((a, i) => setTimeout(() => a.click(), i * 150)));

$("revocation").addEventListener("submit", async (e) => {
  e.preventDefault();
  $("revoquer").disabled = true;
  try {
    const empreinte = await empreinteSha256(await $("pdf-revoque").files[0].arrayBuffer());
    const fichier = $("preuve-revoque").files[0];
    const preuve = fichier && lirePreuve(await fichier.text());
    const motif = $("motif").value;
    const tx = await (preuve ? registre.revokeBatchCertificate(empreinte, preuve.batchId, preuve.preuve, motif) : registre.revokeCertificate(empreinte, motif));
    dire("suivi-revocation", `Transaction ${tx.hash} envoyée, en attente d'un bloc…`);
    const recu = await tx.wait();
    dire("suivi-revocation", `Diplôme révoqué au bloc ${recu.blockNumber}, motif : ${motif}.`, "succes");
  } catch (erreur) { dire("suivi-revocation", expliquerErreur(erreur), "erreur"); }
  actualiser();
});
actualiser();
