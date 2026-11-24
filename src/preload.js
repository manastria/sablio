'use strict';

// Seul pont entre la page et le système : la page n'a pas accès à Node.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('sablio', {
  environnement: () => ipcRenderer.invoke('environnement'),
  notifier: (titre, texte) => ipcRenderer.invoke('notifier', titre, texte),
  testerSqlite: () => ipcRenderer.invoke('tester-sqlite'),
  testerSqliteDossier: () => ipcRenderer.invoke('tester-sqlite-dossier'),
  basculerPleinEcran: () => ipcRenderer.invoke('basculer-plein-ecran'),
  basculerCompact: () => ipcRenderer.invoke('basculer-compact'),
  copier: (texte) => ipcRenderer.invoke('copier', texte),
  premierRendu: () => ipcRenderer.send('premier-rendu'),
  surFenetre: (rappel) => ipcRenderer.on('fenetre', (_e, etat) => rappel(etat)),
  // École Directe : la connexion se fait dans le processus principal.
  ecoleDirecte: {
    etat: () => ipcRenderer.invoke('ecole-directe-etat'),
    recuperer: (demande) => ipcRenderer.invoke('ecole-directe-recuperer', demande),
    repondre: (choix) => ipcRenderer.invoke('ecole-directe-repondre', choix),
    oublier: () => ipcRenderer.invoke('ecole-directe-oublier'),
    surQuestion: (rappel) => ipcRenderer.on('ecole-directe-question', (_e, question) => rappel(question)),
    // Captures seulement : données du faux serveur.
    essai: (donnees) => ipcRenderer.invoke('ecole-directe-essai', donnees),
  },
});
