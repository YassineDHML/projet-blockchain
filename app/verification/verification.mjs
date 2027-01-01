import { $, connecter, dateHeure, element, suivreNoeud } from "/lib/page.mjs";
import { empreinteSha256, expliquerErreur, lirePreuve, verifierDiplome } from "/lib/registre.mjs";

const TITRES = { valide: "✓ Diplôme valide", revoque: "⚠ Diplôme révoqué", inconnu: "✕ Diplôme inconnu ou invalide" };

const contexte = await connecter().catch((e) => { $("etat").textContent = e.message; $("etat").className = "etat erreur"; });
if (contexte) { await suivreNoeud(contexte, $("etat")); $("verifier").disabled = false; }

function afficher(r, bloc) {
  const details = element("dl");
  const ligne = (titre, valeur, classe = "") => valeur !== undefined && details.append(element("dt", {}, titre), element("dd", { className: classe }, String(valeur)));
  if (r.revocation) { ligne("Motif de la révocation", r.revocation.motif); ligne("Révoqué le", dateHeure(r.revocation.le)); }
  if (r.emisLe) ligne("Émis le", dateHeure(r.emisLe));
  ligne("Promotion", r.promotion);
  ligne("Lot", r.lot);
  ligne("Compte émetteur", r.emetteur, "hash");
  ligne("Empreinte SHA-256", r.empreinte, "hash");
  ligne("Lecture", `bloc ${bloc.number} du nœud Vérificateur, sans transaction`);
  $("resultat").replaceChildren(element("section", { className: `verdict ${r.statut}` },
    element("h2", {}, TITRES[r.statut]),
    r.raison && element("p", {}, r.raison),
    r.emetteurActif === false && element("p", {}, "Attention : le compte émetteur n'est plus autorisé à émettre. Contactez l'établissement."),
    details));
}

$("formulaire").addEventListener("submit", async (evenement) => {
  evenement.preventDefault();
  $("verifier").disabled = true;
  $("resultat").replaceChildren(); // un ancien verdict ne reste jamais affiché pendant une nouvelle vérification
  try {
    const empreinte = await empreinteSha256(await $("pdf").files[0].arrayBuffer());
    const fichierPreuve = $("preuve").files[0];
    const preuve = fichierPreuve && lirePreuve(await fichierPreuve.text());
    const bloc = await contexte.fournisseur.getBlock("latest");
    afficher(await verifierDiplome({ ...contexte, empreinte, preuve, blockTag: bloc.number }), bloc);
  } catch (e) {
    $("resultat").replaceChildren(element("p", { className: "message erreur" }, `Vérification impossible. ${expliquerErreur(e)}`));
  }
  $("verifier").disabled = false;
});
// Un résultat affiché ne doit jamais sembler concerner un fichier choisi ensuite.
for (const id of ["pdf", "preuve"]) $(id).addEventListener("change", () => $("resultat").replaceChildren());
