// Devoirs d'École Directe (version Windows seulement) : la page demande au
// processus principal de se connecter (main-ecole-directe.js), propose les
// correspondances de matières, montre ce qui va changer, puis écrit.
// La logique est dans import-devoirs.js ; ici, la fenêtre #import-ed.

import { nettoyerHtml, texteBrut } from '../contenu.js';
import * as edt from '../emploi-du-temps.js';
import { ecrituresDepuisChoix, planifierImport, proposerCorrespondances } from '../import-devoirs.js';
import { $, appliquerStyles, echapper, journaliser, maintenant, pastille, pluriel } from './commun.js';
import { chargerDevoirs, planifierSauvegarde, stockage } from './donnees.js';

const pont = window.sablio?.ecoleDirecte ?? null;
export const importEdPossible = Boolean(pont);

// Ce qui a été reçu, les correspondances en cours, le plan affiché.
export const importEd = { lot: null, correspondances: null, plan: null, termine: null };
let questionEnAttente = false;
if (pont) $('#menu-ecole-directe').hidden = false;

const hm = (d) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
const coursSablio = (iso) => edt.coursDuJour(edt.dateDepuisIso(iso))
  .map((o) => ({ cle: o.cle, serie: o.serie, dateOrigine: o.dateOrigine, debut: hm(o.debut), fin: hm(o.fin) }));
const nettoyer = (html) => {
  const contenu = nettoyerHtml(html);
  return { contenu, texte: texteBrut(contenu) };
};
const jourTexte = (iso) => edt.dateLongue(edt.dateDepuisIso(iso));
const etapeCourante = () => document.querySelector('#import-ed [data-etape]:not([hidden])')?.dataset.etape;

function etape(nom) {
  for (const x of document.querySelectorAll('#import-ed [data-etape]')) x.hidden = x.dataset.etape !== nom;
}

function erreur(message) {
  $('#ed-erreur').textContent = message;
  $('#ed-erreur').hidden = false;
  etape('connexion');
}

export async function ouvrirImportEd() {
  if (!pont) return;
  const compte = await pont.etat();
  importEd.lot = null;
  importEd.plan = null;
  importEd.termine = null;
  $('#ed-erreur').hidden = true;
  $('#ed-identifiant').value = compte.identifiant;
  $('#ed-mot-de-passe').value = '';
  $('#ed-retenir').checked = compte.motDePasseRetenu;
  $('#ed-retenir-ligne').hidden = !compte.retenirPossible;
  // Mot de passe retenu : un clic suffit.
  $('#ed-identifiants').hidden = compte.motDePasseRetenu;
  $('#ed-compte').hidden = !compte.motDePasseRetenu;
  $('#ed-compte').textContent = `Compte ${compte.identifiant}${compte.eleve ? ` (${compte.eleve.prenom})` : ''}, mot de passe retenu sur cet ordinateur.`;
  $('#ed-changer').hidden = !compte.identifiant;
  etape('connexion');
  $('#import-ed').showModal();
  ($('#ed-identifiants').hidden ? $('#import-ed button[value="connecter"]') : compte.identifiant ? $('#ed-mot-de-passe') : $('#ed-identifiant')).focus();
}

// Autre compte : on oublie l'identifiant, l'appareil de confiance et le mot de passe retenus.
export async function changerCompteEd() {
  if (!confirm('Changer de compte École Directe ?\n\nCet ordinateur oublie le compte actuel : la question de sécurité sera reposée.')) return;
  await pont.oublier();
  $('#ed-identifiants').hidden = false;
  $('#ed-compte').hidden = true;
  $('#ed-changer').hidden = true;
  $('#ed-identifiant').value = '';
  $('#ed-identifiant').focus();
}

async function recuperer(supplement = {}) {
  const demande = { aujourdhui: `${edt.isoLocal(maintenant())}T12:00`, ...supplement };
  if (!$('#ed-identifiants').hidden && !supplement.eleveId) {
    demande.identifiant = $('#ed-identifiant').value.trim();
    demande.motDePasse = $('#ed-mot-de-passe').value;
    demande.retenir = !$('#ed-retenir-ligne').hidden && $('#ed-retenir').checked;
    if (!demande.identifiant || !demande.motDePasse) {
      erreur('Il faut l’identifiant et le mot de passe d’École Directe.');
      return;
    }
  }
  $('#ed-erreur').hidden = true;
  $('#ed-attente').textContent = 'Connexion à École Directe…';
  etape('attente');
  const r = await pont.recuperer(demande);
  $('#ed-mot-de-passe').value = '';
  if (!$('#import-ed').open) return;
  if (r.erreur) {
    journaliser(`École Directe : ${r.erreur}`);
    if (r.besoin === 'identifiants' || r.code === 505) {
      $('#ed-identifiants').hidden = false;
      $('#ed-compte').hidden = true;
    }
    erreur(r.erreur);
    return;
  }
  if (r.eleves) {
    $('#ed-eleves').innerHTML = r.eleves.map((e, i) => `<label class="choix-seance"><input type="radio" name="ed-eleve" value="${echapper(e.id)}" ${i ? '' : 'checked'}>
      <span><strong>${echapper(e.prenom)}</strong> <span class="precision">${echapper(e.classe)}</span></span></label>`).join('');
    etape('eleve');
    return;
  }
  importEd.lot = r;
  journaliser(`École Directe : ${pluriel(r.devoirs.length, 'devoir')} à venir et ${r.cours.length} cours reçus pour ${r.eleve.prenom}`);
  await preparer();
}

// Question de sécurité : posée par le processus principal pendant la connexion.
pont?.surQuestion(({ question, propositions }) => {
  questionEnAttente = true;
  $('#ed-question').textContent = question;
  $('#ed-propositions').innerHTML = propositions.map((p) => `<label class="choix-seance"><input type="radio" name="ed-reponse" value="${echapper(p)}"><span>${echapper(p)}</span></label>`).join('');
  etape('question');
});

function repondre() {
  const choix = document.querySelector('input[name="ed-reponse"]:checked')?.value;
  if (!choix) return;
  questionEnAttente = false;
  $('#ed-attente').textContent = 'Vérification de la réponse…';
  etape('attente');
  pont.repondre(choix);
}

async function preparer() {
  const d = await stockage.emploiDuTemps();
  const connues = d.reglages?.ecoleDirecte?.correspondances ?? {};
  const { devoirs, cours } = importEd.lot;
  const matieres = [...new Map([...devoirs, ...cours].map((x) => [x.code, { code: x.code, matiere: x.matiere }])).values()];
  importEd.correspondances = proposerCorrespondances({ matieres, categories: edt.matieres(), coursRecus: cours, coursSablio, connues });
  if (Object.values(importEd.correspondances).some((x) => x.raison !== 'retenue')) afficherMatieres();
  else await revoir();
}

const RAISONS = { horaires: 'reconnue par les horaires', nom: 'reconnue par le nom', retenue: 'choisie avant', null: 'à choisir' };
export function afficherMatieres() {
  const options = edt.matieres();
  const lignes = Object.entries(importEd.correspondances).sort((a, b) => a[1].matiere.localeCompare(b[1].matiere, 'fr'));
  $('#ed-matieres').innerHTML = lignes.map(([code, x]) => `
    <label class="ed-matiere"><span>${echapper(x.matiere)}<span class="precision">${RAISONS[x.raison]}</span></span>
      <select data-code="${echapper(code)}">
        <option value="">— ignorer —</option>
        ${options.map((c) => `<option value="${echapper(c.cle)}" ${c.cle === x.cle ? 'selected' : ''}>${echapper(c.nom)}</option>`).join('')}
      </select></label>`).join('');
  etape('matieres');
}

async function validerMatieres() {
  for (const select of $('#ed-matieres').querySelectorAll('select[data-code]')) {
    const x = importEd.correspondances[select.dataset.code];
    importEd.correspondances[select.dataset.code] = { ...x, cle: select.value || null, raison: 'retenue' };
  }
  const d = await stockage.emploiDuTemps();
  const correspondances = Object.fromEntries(Object.entries(importEd.correspondances).map(([code, x]) => [code, x.cle]));
  await stockage.enregistrerReglage('ecoleDirecte', { ...d.reglages?.ecoleDirecte, correspondances });
  planifierSauvegarde();
  await revoir();
}

// --- Validation ---

const GROUPES_REVUE = [
  ['nouveau', 'Nouveaux devoirs'],
  ['relier', 'Déjà saisis à la main ?'],
  ['modifie', 'Modifiés par le professeur'],
  ['conflit', 'Modifiés des deux côtés'],
  ['fait', 'Cochés comme faits sur École Directe'],
];
const extrait = (texte, n = 160) => (texte.length > n ? `${texte.slice(0, n - 1).trimEnd()}…` : texte);

function carteDevoir(a) {
  const cat = edt.categorie(a.devoir?.matiere ?? a.existant?.matiere) ?? { nom: a.recu.matiere, picto: '❔', couleur: '#8a8a8a' };
  const precisions = [
    a.recu.controle ? '<span class="controle">Contrôle</span>' : '',
    a.recu.fait ? 'déjà fait' : '',
    a.sansCours ? `pas de cours de ${echapper(cat.nom)} ce jour-là dans ton emploi du temps` : '',
  ].filter(Boolean).join(' · ');
  const texte = a.devoir?.texte ?? a.existant?.texte ?? '';
  return `${pastille(cat)}<span class="texte"><span><strong>${echapper(cat.nom)}</strong> · pour ${echapper(jourTexte(a.recu.pour))}</span>
      <span class="extrait">${echapper(extrait(texte))}</span>${precisions ? `<span class="precision">${precisions}</span>` : ''}</span>`;
}

function htmlAction(a, i) {
  const cat = edt.categorie(a.devoir?.matiere ?? a.existant?.matiere);
  const css = cat ? `data-css="--couleur:${cat.couleur}"` : '';
  if (a.type === 'relier' || a.type === 'conflit') {
    const options = a.type === 'relier'
      ? [['garder', 'Garder mon texte', true], ['remplacer', 'Prendre celui d’École Directe'], ['deux', 'Garder les deux']]
      : [['garder', 'Garder ma version', true], ['remplacer', 'Prendre celle d’École Directe']];
    return `<div class="ed-devoir" ${css}>${carteDevoir(a)}
      <span class="ed-mien">Dans Sablio : « ${echapper(extrait(a.existant.texte, 120))} »</span>
      <span class="ed-options" role="radiogroup" aria-label="Que faire ?">${options.map(([v, libelle, defaut]) => `<label><input type="radio" name="ed-choix-${i}" data-choix="${i}" value="${v}" ${defaut ? 'checked' : ''}> ${libelle}</label>`).join('')}</span></div>`;
  }
  return `<label class="ed-devoir" ${css}><input type="checkbox" data-choix="${i}" checked>${carteDevoir(a)}</label>`;
}

async function revoir() {
  const existants = await stockage.devoirsPourImport();
  importEd.plan = planifierImport({ devoirs: importEd.lot.devoirs, correspondances: importEd.correspondances, existants, coursSablio, nettoyer });
  const { actions, resume } = importEd.plan;
  const indexes = actions.map((a, i) => [a, i]);
  $('#ed-revue').innerHTML = GROUPES_REVUE.map(([type, titre]) => {
    const liste = indexes.filter(([a]) => a.type === type);
    return liste.length ? `<section class="ed-groupe"><h3>${titre} (${liste.length})</h3>${liste.map(([a, i]) => htmlAction(a, i)).join('')}</section>` : '';
  }).join('');
  appliquerStyles($('#ed-revue'));
  const aFaire = GROUPES_REVUE.reduce((n, [type]) => n + (resume[type] ?? 0), 0);
  const autres = [
    resume.inchange ? `${pluriel(resume.inchange, 'devoir')} déjà dans Sablio` : '',
    resume.supprime ? `${pluriel(resume.supprime, 'devoir')} que tu as supprimé${resume.supprime > 1 ? 's' : ''}` : '',
    resume.sansMatiere ? `${pluriel(resume.sansMatiere, 'devoir')} d’une matière ignorée` : '',
  ].filter(Boolean);
  $('#ed-resume').textContent = `${pluriel(importEd.lot.devoirs.length, 'devoir')} à venir sur École Directe.`
    + `${aFaire ? ` À vérifier : ${aFaire}.` : ' Rien de nouveau.'}${autres.length ? ` Ignorés : ${autres.join(', ')}.` : ''}`;
  $('#ed-importer').hidden = !aFaire;
  etape('revue');
}

async function importer() {
  const choix = {};
  for (const x of $('#ed-revue').querySelectorAll('[data-choix]')) {
    if (x.type === 'checkbox') choix[x.dataset.choix] = x.checked;
    else if (x.checked) choix[x.dataset.choix] = x.value;
  }
  const ecritures = ecrituresDepuisChoix(importEd.plan.actions, choix);
  try {
    const compte = ecritures.length ? await stockage.importerDevoirs(ecritures) : {};
    await chargerDevoirs();
    planifierSauvegarde();
    const morceaux = [
      compte.ajouter ? `${pluriel(compte.ajouter, 'devoir')} ajouté${compte.ajouter > 1 ? 's' : ''}` : '',
      compte.remplacer ? `${compte.remplacer} mis à jour` : '',
      compte.relier ? `${compte.relier} relié${compte.relier > 1 ? 's' : ''} à ceux déjà saisis` : '',
      compte.fait ? `${compte.fait} coché${compte.fait > 1 ? 's' : ''} comme fait${compte.fait > 1 ? 's' : ''}` : '',
    ].filter(Boolean);
    importEd.termine = compte;
    const texte = morceaux.length ? morceaux.join(', ') : 'rien n’a changé';
    journaliser(`École Directe importé : ${texte}`);
    $('#ed-fin').textContent = `C’est fait : ${texte}.`;
  } catch (e) {
    journaliser(`École Directe : import en échec (${e.message})`);
    $('#ed-fin').textContent = `L’import a échoué, rien n’a été modifié (${e.message}).`;
  }
  etape('fin');
}

// Un seul formulaire, plusieurs étapes : chaque bouton n'agit que dans la sienne
// (la touche Entrée envoie le premier bouton du formulaire, quelle que soit l'étape).
const ETAPE_DU_BOUTON = { connecter: 'connexion', repondre: 'question', eleve: 'eleve', matieres: 'matieres', importer: 'revue' };
$('#import-ed form').addEventListener('submit', (e) => {
  const valeur = e.submitter?.value ?? 'connecter';
  if (valeur === 'annuler') return;
  e.preventDefault();
  const ici = etapeCourante();
  if (ETAPE_DU_BOUTON[valeur] !== ici) {
    if (ici === 'question') repondre();
    return;
  }
  if (valeur === 'connecter') recuperer();
  else if (valeur === 'repondre') repondre();
  else if (valeur === 'eleve') recuperer({ eleveId: document.querySelector('input[name="ed-eleve"]:checked')?.value });
  else if (valeur === 'matieres') validerMatieres();
  else if (valeur === 'importer') importer();
});
// Fermée pendant la question : on abandonne sans rien envoyer.
$('#import-ed').addEventListener('close', () => {
  if (questionEnAttente) pont?.repondre('');
  questionEnAttente = false;
  $('#ed-mot-de-passe').value = '';
});
