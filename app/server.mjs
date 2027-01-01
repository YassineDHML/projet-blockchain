// Serveur de fichiers statiques des deux applications. Il ne voit passer ni PDF, ni clé, ni transaction.
//   node app/server.mjs delivrance     -> http://localhost:3001 (nœud Université, 8042)
//   node app/server.mjs verification   -> http://localhost:3002 (nœud Vérificateur, 8044)
import { randomBytes } from "node:crypto";
import { createReadStream } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, join, normalize, sep } from "node:path";
import { fileURLToPath } from "node:url";

const APPLICATIONS = { delivrance: { port: 3001, rpc: "http://localhost:8042" }, verification: { port: 3002, rpc: "http://localhost:8044" } };
const nom = process.argv[2];
if (!APPLICATIONS[nom]) { console.error("Usage : node app/server.mjs <delivrance|verification>"); process.exit(1); }
const { port, rpc } = APPLICATIONS[nom];
const racine = fileURLToPath(new URL("..", import.meta.url));

// Seuls ces dossiers sont accessibles : les keystores de network/ ne sont jamais servis.
const ROUTES = [["/vendor/ethers.min.js", "node_modules/ethers/dist/ethers.min.js"], ["/lib/", "lib/"], ["/deploiements/", "deploiements/"], ["/style.css", "app/style.css"], ["/", `app/${nom}/`]];
const TYPES = { ".html": "text/html", ".css": "text/css", ".js": "text/javascript", ".mjs": "text/javascript", ".json": "application/json" };

createServer(async (requete, reponse) => {
  try {
    const chemin = decodeURIComponent(new URL(requete.url, "http://localhost").pathname);
    const [prefixe, cible] = ROUTES.find(([p]) => chemin.startsWith(p));
    const fichier = normalize(join(racine, cible, chemin === "/" ? "index.html" : chemin.slice(prefixe.length)));
    if (!fichier.startsWith(normalize(join(racine, cible)).replace(/[\\/]$/, "")) || fichier.includes(`${sep}..`) || !(await stat(fichier)).isFile()) throw new Error("introuvable");
    const type = TYPES[extname(fichier)] ?? "application/octet-stream";
    reponse.setHeader("content-type", `${type}; charset=utf-8`);
    reponse.setHeader("x-content-type-options", "nosniff");
    reponse.setHeader("cache-control", "no-store");
    if (!fichier.endsWith(".html")) return void createReadStream(fichier).pipe(reponse);
    // La page ne peut parler qu'à elle-même et à son nœud : une clé déchiffrée ne peut pas être envoyée ailleurs.
    const nonce = randomBytes(16).toString("base64");
    reponse.setHeader("content-security-policy", `default-src 'self'; script-src 'self' 'nonce-${nonce}'; connect-src 'self' ${rpc}; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'`);
    reponse.end((await readFile(fichier, "utf8")).replaceAll("__NONCE__", nonce).replaceAll("__RPC__", rpc));
  } catch {
    reponse.writeHead(404).end("Introuvable");
  }
}).listen(port, "127.0.0.1", () => console.log(`Application « ${nom} » : http://localhost:${port} (nœud ${rpc})`));
