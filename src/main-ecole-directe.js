'use strict';

// Processus principal : École Directe pour la page, par IPC. Le serveur
// d'École Directe refuse les appels venant d'une page (CORS) : c'est donc ici
// que la connexion se fait (client dans ecole-directe.js).
//
// Retenu dans <données>/ecole-directe.json : l'identifiant, l'appareil de
// confiance (pour ne pas reposer la question de sécurité : chaque nouvel
// appareil compte pour le blocage du compte), l'élève choisi et, si on le
// demande, le mot de passe. Mot de passe et appareil sont chiffrés par le
// système (safeStorage) ; sans chiffrement sûr, le mot de passe n'est pas
// retenu. La page ne reçoit jamais ni l'un ni l'autre.
//
// Aucune connexion n'est retentée automatiquement.

const { app, ipcMain, safeStorage } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

let client = null; // module ecole-directe.js, chargé à la première utilisation
const charger = async () => (client ??= await import('./ecole-directe.js'));

const fichier = () => path.join(app.getPath('userData'), 'ecole-directe.json');
function lire() {
  try { return JSON.parse(fs.readFileSync(fichier(), 'utf8')); } catch { return {}; }
}
function ecrire(conf) {
  fs.writeFileSync(fichier(), `${JSON.stringify(conf, null, 2)}\n`, { mode: 0o600 });
}

// Sous Linux sans trousseau, Electron « chiffre » avec une clé connue : ce
// n'est pas un vrai chiffrement, on ne retient alors pas le mot de passe.
function chiffrementSur() {
  if (!safeStorage.isEncryptionAvailable()) return false;
  return process.platform !== 'linux' || safeStorage.getSelectedStorageBackend?.() !== 'basic_text';
}
const proteger = (texte) => (safeStorage.isEncryptionAvailable()
  ? { chiffre: safeStorage.encryptString(texte).toString('base64') } : { clair: texte });
function lireProtege(valeur) {
  if (!valeur) return null;
  try {
    return valeur.chiffre ? safeStorage.decryptString(Buffer.from(valeur.chiffre, 'base64')) : valeur.clair ?? null;
  } catch {
    return null; // chiffré sur une autre session ou un autre ordinateur
  }
}

// En mode captures, un faux serveur remplace le vrai (voir installer()).
let fetchEcoleDirecte = (...args) => fetch(...args);
// Réponse attendue à la question de sécurité, et session gardée le temps de
// choisir l'élève quand le compte en a plusieurs.
let attenteReponse = null;
let session = null;

function etat() {
  const conf = lire();
  return {
    identifiant: conf.identifiant ?? '',
    motDePasseRetenu: Boolean(conf.motDePasse && lireProtege(conf.motDePasse)),
    appareilConnu: Boolean(conf.appareil),
    retenirPossible: chiffrementSur(),
    eleve: conf.eleve ?? null,
  };
}

async function recuperer(expediteur, demande = {}) {
  const ed = await charger();
  const conf = lire();
  const identifiant = String(demande.identifiant || conf.identifiant || '').trim();
  const memeCompte = identifiant === conf.identifiant;
  const motDePasse = demande.motDePasse || (memeCompte ? lireProtege(conf.motDePasse) : null);
  if (!identifiant || !motDePasse) return { erreur: 'Identifiant et mot de passe nécessaires.', besoin: 'identifiants' };

  try {
    // Élève choisi après coup : on reprend la session ouverte.
    let connexion = demande.eleveId && session?.identifiant === identifiant ? session : null;
    if (!connexion) {
      const c = ed.creerClient({ fetch: fetchEcoleDirecte });
      const appareilJson = memeCompte ? lireProtege(conf.appareil) : null;
      const r = await c.connecter({
        identifiant,
        motDePasse,
        appareil: appareilJson ? JSON.parse(appareilJson) : null,
        repondre: (question) => new Promise((resolve) => {
          attenteReponse = resolve;
          expediteur.send('ecole-directe-question', question);
        }),
      });
      connexion = { identifiant, client: c, eleves: r.eleves, depuis: Date.now() };
      session = connexion;
      const nouvelle = { identifiant, appareil: r.appareil ? proteger(JSON.stringify(r.appareil)) : memeCompte ? conf.appareil : undefined };
      if (memeCompte) nouvelle.eleve = conf.eleve;
      if (demande.retenir === true && chiffrementSur()) nouvelle.motDePasse = proteger(motDePasse);
      else if (demande.retenir === undefined && memeCompte && !demande.motDePasse) nouvelle.motDePasse = conf.motDePasse;
      ecrire(nouvelle);
    }
    const choisi = String(demande.eleveId ?? lire().eleve?.id ?? '');
    const eleve = connexion.eleves.find((e) => e.id === choisi) ?? (connexion.eleves.length === 1 ? connexion.eleves[0] : null);
    if (!connexion.eleves.length) return { erreur: 'Ce compte ne donne accès à aucun élève.' };
    if (!eleve) return { eleves: connexion.eleves.map(({ id, prenom, nom, classe }) => ({ id, prenom, nom, classe })) };
    ecrire({ ...lire(), eleve: { id: eleve.id, prenom: eleve.prenom, classe: eleve.classe } });
    const lot = await ed.recupererPourImport(connexion.client, eleve.id, { aujourdhui: demande.aujourdhui ? new Date(demande.aujourdhui) : new Date() });
    session = null;
    return { eleve: { prenom: eleve.prenom, classe: eleve.classe }, ...lot };
  } catch (e) {
    session = null;
    return { erreur: e.message, code: e.code ?? null };
  } finally {
    attenteReponse = null;
  }
}

function installer({ fetchEssai = null } = {}) {
  if (fetchEssai) fetchEcoleDirecte = fetchEssai;
  ipcMain.handle('ecole-directe-etat', () => etat());
  ipcMain.handle('ecole-directe-recuperer', (e, demande) => recuperer(e.sender, demande));
  // Réponse à la question de sécurité ('' : abandon, rien n'est envoyé).
  ipcMain.handle('ecole-directe-repondre', (_e, choix) => {
    const r = attenteReponse;
    attenteReponse = null;
    r?.(String(choix ?? ''));
    return Boolean(r);
  });
  ipcMain.handle('ecole-directe-oublier', () => {
    fs.rmSync(fichier(), { force: true });
    session = null;
    return true;
  });
}

module.exports = { installer };
