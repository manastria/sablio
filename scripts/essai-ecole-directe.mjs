// Essai de connexion réelle à École Directe, depuis un terminal :
//   npm run essai-ecole-directe [-- --semaines 4 --version-api 4.104.3]
// Demande l'identifiant et le mot de passe (non affiché, jamais enregistré),
// la question de sécurité au premier passage, puis enregistre les réponses
// brutes dans essais-ed/ (non versionné : données personnelles) :
// emploi du temps de cette semaine et des suivantes (2 par défaut, 10 au
// plus), devoirs à venir.
// L'appareil de confiance (cn/cv) est gardé dans essais-ed/appareil.json pour
// éviter de reposer la question : chaque nouvelle question compte pour le
// blocage du compte.

import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline/promises';
import { Writable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import * as ed from '../src/ecole-directe.js';

const racine = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dossier = path.join(racine, 'essais-ed');
const fichierAppareil = path.join(dossier, 'appareil.json');
const option = (nom) => {
  const i = process.argv.indexOf(nom);
  return i >= 0 ? process.argv[i + 1] : undefined;
};
const version = option('--version-api') ?? ed.VERSION_API;
const semaines = Math.min(10, Math.max(1, Number.parseInt(option('--semaines') ?? '2', 10) || 2));

// Masquer la saisie du mot de passe : readline réaffiche chaque frappe sur sa
// sortie, qu'on rend muette le temps de la question.
let muet = false;
const sortie = new Writable({
  write(morceau, codage, suite) {
    if (!muet) process.stdout.write(morceau, codage);
    suite();
  },
});
const rl = readline.createInterface({ input: process.stdin, output: sortie, terminal: Boolean(process.stdin.isTTY) });
// File des lignes : une entrée redirigée arrive d'un bloc, avant les questions.
const lignes = [];
const attentes = [];
let fin = false;
rl.on('line', (l) => (attentes.length ? attentes.shift()(l) : lignes.push(l)));
rl.on('close', () => { fin = true; for (const a of attentes.splice(0)) a(null); });
const ligne = () => (lignes.length ? lignes.shift() : fin ? null : new Promise((r) => attentes.push(r)));

async function demander(question, { cache = false } = {}) {
  rl.setPrompt(question);
  rl.prompt();
  muet = cache;
  try {
    const l = await ligne();
    if (l === null) throw new ed.ErreurEcoleDirecte('Saisie interrompue.');
    return cache ? l : l.trim();
  } finally {
    if (cache) { muet = false; process.stdout.write('\n'); }
  }
}

const ecrireJson = (nom, donnees) => {
  fs.writeFileSync(path.join(dossier, nom), `${JSON.stringify(donnees, null, 2)}\n`, { mode: 0o600 });
  console.log(`  → essais-ed/${nom}`);
};
const isoLocal = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

async function principal() {
  fs.mkdirSync(dossier, { recursive: true, mode: 0o700 });
  const memoire = fs.existsSync(fichierAppareil) ? JSON.parse(fs.readFileSync(fichierAppareil, 'utf8')) : {};

  console.log(`École Directe, version d’API ${version}. Rien n’est retenté en cas d’échec.`);
  const identifiant = (await demander(`Identifiant${memoire.identifiant ? ` [${memoire.identifiant}]` : ''} : `)) || memoire.identifiant;
  if (!identifiant) throw new ed.ErreurEcoleDirecte('Identifiant manquant.');
  const motDePasse = await demander('Mot de passe (non affiché) : ', { cache: true });
  const appareil = memoire.identifiant === identifiant ? memoire.appareil : null;
  console.log(appareil ? 'Appareil de confiance connu : pas de question de sécurité attendue.' : 'Premier passage : École Directe va poser sa question de sécurité.');

  const client = ed.creerClient({ version, journal: (m) => console.log(`  … ${m}`) });
  const { eleves, appareil: nouvelAppareil } = await client.connecter({
    identifiant,
    motDePasse,
    appareil,
    repondre: async ({ question, propositions }) => {
      console.log(`\nQuestion de sécurité : ${question}`);
      propositions.forEach((p, n) => console.log(`  ${n + 1}. ${p}`));
      const n = Number.parseInt(await demander('Numéro de la bonne réponse : '), 10);
      return propositions[n - 1] ?? '';
    },
  });
  if (nouvelAppareil) {
    fs.writeFileSync(fichierAppareil, `${JSON.stringify({ identifiant, appareil: nouvelAppareil }, null, 2)}\n`, { mode: 0o600 });
    if (!appareil || appareil.cn !== nouvelAppareil.cn) console.log('Appareil de confiance enregistré dans essais-ed/appareil.json.');
  }

  console.log(`\nConnecté. ${eleves.length} élève(s) : ${eleves.map((e) => `${e.prenom} (${e.classe || 'classe inconnue'})`).join(', ') || 'aucun'}.`);
  if (!eleves.length) return;
  let eleve = eleves[0];
  if (eleves.length > 1) {
    eleves.forEach((e, n) => console.log(`  ${n + 1}. ${e.prenom} ${e.nom}`));
    eleve = eleves[Number.parseInt(await demander('Numéro de l’élève : '), 10) - 1] ?? eleve;
  }

  // Cette semaine et les suivantes, du lundi au dimanche.
  const lundi = new Date();
  lundi.setDate(lundi.getDate() - ((lundi.getDay() + 6) % 7));
  const dimanche = new Date(lundi);
  dimanche.setDate(lundi.getDate() + 7 * semaines - 1);
  console.log(`\nEmploi du temps du ${isoLocal(lundi)} au ${isoLocal(dimanche)}`);
  const cours = await client.emploiDuTemps(eleve.id, isoLocal(lundi), isoLocal(dimanche));
  ecrireJson('emploi-du-temps.json', cours);
  const matieres = [...new Set(cours.map((c) => c.matiere || c.text).filter(Boolean))].sort();
  console.log(`  ${cours.length} cours, dont ${cours.filter((c) => c.isAnnule).length} annulé(s) et ${cours.filter((c) => c.isModifie).length} modifié(s).`);
  console.log(`  Matières : ${matieres.join(', ')}`);

  console.log('\nDevoirs à venir');
  const aVenir = await client.devoirsAVenir(eleve.id);
  ecrireJson('devoirs-a-venir.json', aVenir);
  const jours = {};
  for (const date of Object.keys(aVenir).sort().slice(0, 15)) jours[date] = await client.cahierDuJour(eleve.id, date);
  ecrireJson('cahier-de-textes.json', jours);
  const devoirs = Object.values(jours).flatMap((j) => (j.matieres ?? []).filter((m) => m.aFaire));
  console.log(`  ${devoirs.length} devoir(s) sur ${Object.keys(jours).length} jour(s), dont ${devoirs.filter((m) => m.aFaire.effectue).length} déjà coché(s) comme fait(s).`);
  if (devoirs[0]) console.log(`  Exemple (${devoirs[0].matiere}) : ${ed.decoderBase64(devoirs[0].aFaire.contenu).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120)}`);
}

try {
  await principal();
  console.log('\nTerminé.');
} catch (e) {
  console.error(`\nÉchec : ${e.message}`);
  if (!(e instanceof ed.ErreurEcoleDirecte)) console.error(e);
  process.exitCode = 1;
} finally {
  rl.close();
}
