// Génère une promotion fictive de diplômes PDF : node scripts/generer-diplomes.mjs [nombre] [dossier]
import { randomBytes } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";

const nombre = Number(process.argv[2] ?? 12);
const dossier = process.argv[3] ?? "exemples/diplomes";
mkdirSync(dossier, { recursive: true });

const bleu = rgb(0.07, 0.24, 0.4), gris = rgb(0.35, 0.35, 0.35);
for (let i = 1; i <= nombre; i++) {
  const numero = String(i).padStart(3, "0");
  const pdf = await PDFDocument.create();
  pdf.setTitle(`Diplôme fictif ${numero}`);
  const page = pdf.addPage([842, 595]);
  const [serif, gras, sans] = await Promise.all([StandardFonts.TimesRoman, StandardFonts.TimesRomanBold, StandardFonts.Helvetica].map((f) => pdf.embedFont(f)));
  const centrer = (texte, y, taille, police, color = rgb(0, 0, 0)) =>
    page.drawText(texte, { x: (842 - police.widthOfTextAtSize(texte, taille)) / 2, y, size: taille, font: police, color });

  page.drawRectangle({ x: 24, y: 24, width: 794, height: 547, borderColor: bleu, borderWidth: 3 });
  page.drawRectangle({ x: 32, y: 32, width: 778, height: 531, borderColor: bleu, borderWidth: 0.75 });
  centrer("UNIVERSITÉ DE DÉMONSTRATION", 500, 20, gras, bleu);
  centrer("Diplôme national d'ingénieur", 430, 34, gras);
  centrer("Spécialité : Génie logiciel", 395, 18, serif);
  centrer("décerné à", 335, 15, serif, gris);
  centrer(`Étudiant Fictif ${numero}`, 295, 28, gras, bleu);
  centrer("Promotion 2026", 250, 16, serif);
  centrer("SPÉCIMEN - document fictif sans valeur, généré pour le projet Blockchain GL5", 120, 11, sans, gris);
  // Code aléatoire de 128 bits : sans lui, on pourrait retrouver l'empreinte d'un diplôme en essayant tous les noms.
  centrer(`Code de contrôle : ${randomBytes(16).toString("hex")}`, 70, 9, sans, gris);
  writeFileSync(join(dossier, `diplome-${numero}.pdf`), await pdf.save());
}
console.log(`${nombre} diplômes fictifs dans ${dossier}`);
