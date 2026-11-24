// Import de devoirs (import-devoirs.js) : correspondance des matières,
// rattachement aux cours saisis dans Sablio, et décision pour chaque devoir.
// Données inventées, sur le modèle de vraies réponses d'École Directe.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as imp from '../src/import-devoirs.js';

// Matières telles qu'un élève les a saisies (noms libres, minuscules…).
const CATEGORIES = [
  ['fr', 'Français', 'Fr'], ['ma', 'Mathématiques', 'Ma'], ['hg', 'Histoire-géographie', 'HG'], ['an', 'Anglais', 'An'],
  ['svt', 'SVT', 'SVT'], ['pc', 'Physique-chimie', 'PC'], ['eps', 'EPS', 'EPS'], ['ap', 'Arts plastiques', 'AP'],
  ['mu', 'Musique', 'Mu'], ['te', 'Technologie', 'Te'], ['all', 'Allemand', 'all'], ['sm', 'soutien math', 'stm'],
  ['vdc', 'vie de classe', 'vdc'], ['lat', 'Latin', 'LAT'], ['rec', 'récréation', 'récr'], ['man', 'manger', 'mang'],
].map(([cle, nom, court]) => ({ cle, nom, court, nature: 'ecole' }));

// Matières d'École Directe (codes et libellés réels, génériques).
const MATIERES_ED = [
  ['FRANC', 'FRANCAIS'], ['MATHS', 'MATHEMATIQUES'], ['HI-GE', 'HISTOIRE-GEOGRAPHIE'], ['AGL1', 'ANGLAIS LV1'],
  ['SVT', 'SCIENCES VIE & TERRE'], ['PH-CH', 'PHYSIQUE-CHIMIE'], ['EPS', 'ED.PHYSIQUE & SPORT.'], ['A-PLA', 'ARTS PLASTIQUES'],
  ['EDMUS', 'EDUCATION MUSICALE'], ['TECHN', 'TECHNOLOGIE'], ['ALL1', 'ALLEMAND LV1'], ['SOUAP', 'SOUTIEN OU APPROFON.'],
  ['VICLA', 'VIE DE CLASSE'], ['LCALA', 'LCA LATIN'], ['DS', 'DEVOIR SURVEILLE'],
].map(([code, matiere]) => ({ code, matiere }));

// Emploi du temps saisi dans Sablio : semaine type, jour → cours.
const SEMAINE = {
  1: [['all', '08:30', '09:50'], ['rec', '09:50', '10:10'], ['an', '10:10', '11:05'], ['fr', '11:05', '12:25']],
  2: [['hg', '08:55', '09:50'], ['ma', '10:10', '11:05'], ['te', '11:05', '12:00'], ['pc', '15:50', '16:45']],
  3: [['ma', '10:10', '12:00']],
  4: [['an', '10:10', '11:05'], ['ma', '11:05', '12:00'], ['lat', '15:50', '16:45']],
  5: [['an', '08:30', '09:50'], ['ma', '13:45', '14:40'], ['svt', '14:40', '15:35'], ['fr', '15:35', '16:30']],
};
const jourDe = (iso) => new Date(`${iso}T12:00`).getDay();
const coursSablio = (iso) => (SEMAINE[jourDe(iso)] ?? []).map(([cle, debut, fin]) => ({ cle, serie: `s-${cle}-${jourDe(iso)}-${debut}`, dateOrigine: iso, debut, fin }));

const recu = (x) => ({ origineId: '1', code: 'MATHS', matiere: 'MATHEMATIQUES', pour: '2026-11-24', html: '<p>Ex. 49 p. 51</p>', fait: false, controle: false, ...x });
const CORRESPONDANCES = Object.fromEntries(MATIERES_ED.map(({ code, matiere }) => [code, { matiere, cle: { FRANC: 'fr', MATHS: 'ma', AGL1: 'an', SVT: 'svt', SOUAP: 'sm', LCALA: 'lat' }[code] ?? null }]));
// Nettoyage de l'application remplacé par une version simple (pas de DOM ici).
const nettoyer = (html) => ({ contenu: html, texte: html.replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim() });
const planifier = (devoirs, existants = []) => imp.planifierImport({ devoirs, correspondances: CORRESPONDANCES, existants, coursSablio, nettoyer });

test('empreinte : stable, et différente pour un texte différent', () => {
  assert.equal(imp.empreinte('Ex. 49 p. 51'), imp.empreinte('Ex. 49 p. 51'));
  assert.notEqual(imp.empreinte('Ex. 49 p. 51'), imp.empreinte('Ex. 49 p. 52'));
  assert.notEqual(imp.empreinteSource(recu()), imp.empreinteSource(recu({ controle: true })));
  assert.equal(imp.empreinteSource(recu()), imp.empreinteSource(recu({ fait: true })), '« fait » est suivi à part');
});

test('ressemblance des noms : identiques, initiales, mots en commun', () => {
  const cat = (nom, court = '') => ({ nom, court });
  assert.equal(imp.ressemblance('HISTOIRE-GEOGRAPHIE', cat('Histoire-géographie')), 1);
  assert.equal(imp.ressemblance('ANGLAIS LV1', cat('Anglais')), 1);
  assert.equal(imp.ressemblance('SCIENCES VIE & TERRE', cat('SVT')), 0.9);
  assert.equal(imp.ressemblance('ED.PHYSIQUE & SPORT.', cat('EPS')), 0.9);
  assert.ok(imp.ressemblance('ED.PHYSIQUE & SPORT.', cat('Physique-chimie')) < 0.5);
  assert.equal(imp.ressemblance('EDUCATION MUSICALE', cat('Musique')), 0.5);
  assert.equal(imp.ressemblance('MATHEMATIQUES', cat('Maths')), 1);
  assert.equal(imp.ressemblance('LCA LATIN', cat('Langues anciennes', 'Latin')), 0.5);
  assert.equal(imp.ressemblance('DEVOIR SURVEILLE', cat('Dessin')), 0);
});

test('correspondances par les noms : toutes les matières d’un collège, sauf le devoir surveillé', () => {
  const r = imp.proposerCorrespondances({ matieres: MATIERES_ED, categories: CATEGORIES });
  assert.deepEqual(Object.fromEntries(Object.entries(r).map(([code, x]) => [code, x.cle])), {
    FRANC: 'fr', MATHS: 'ma', 'HI-GE': 'hg', AGL1: 'an', SVT: 'svt', 'PH-CH': 'pc', EPS: 'eps', 'A-PLA': 'ap',
    EDMUS: 'mu', TECHN: 'te', ALL1: 'all', SOUAP: 'sm', VICLA: 'vdc', LCALA: 'lat', DS: null,
  });
  assert.equal(r.MATHS.raison, 'nom');
  assert.equal(r.DS.raison, null);
});

test('correspondances par les horaires : un nom inconnu, mais des cours qui tombent ensemble', () => {
  // Trois cours d'un intitulé sans rapport, aux heures des maths ; un quatrième
  // au mauvais moment (semaine A/B inversée) ne change pas la majorité.
  const coursRecus = [
    ['2026-11-24', '10:10', '11:05'], ['2026-11-26', '11:05', '12:00'], ['2026-11-27', '13:45', '14:40'], ['2026-11-27', '14:40', '15:35'],
  ].map(([date, debut, fin]) => ({ code: 'X1', matiere: 'GROUPE 5E2 OPTION', date, debut, fin }));
  const r = imp.proposerCorrespondances({ matieres: [{ code: 'X1', matiere: 'GROUPE 5E2 OPTION' }], categories: CATEGORIES, coursRecus, coursSablio });
  assert.deepEqual(r.X1, { matiere: 'GROUPE 5E2 OPTION', cle: 'ma', raison: 'horaires' });
});

test('correspondances déjà choisies : gardées, même « ignorée » ; oubliées si la matière a disparu', () => {
  const r = imp.proposerCorrespondances({
    matieres: [{ code: 'MATHS', matiere: 'MATHEMATIQUES' }, { code: 'DS', matiere: 'DEVOIR SURVEILLE' }, { code: 'AGL1', matiere: 'ANGLAIS LV1' }],
    categories: CATEGORIES,
    connues: { MATHS: 'sm', DS: null, AGL1: 'matiere-supprimee' },
  });
  assert.deepEqual([r.MATHS.cle, r.MATHS.raison, r.DS.cle, r.DS.raison, r.AGL1.cle, r.AGL1.raison], ['sm', 'retenue', null, 'retenue', 'an', 'nom']);
});

test('nouveau devoir rattaché au cours de la matière ce jour-là', () => {
  const { actions, resume } = planifier([recu({ controle: true, fait: true, html: '<p>Ex. 49&nbsp;p. 51</p>' })]);
  assert.deepEqual(resume, { nouveau: 1, sansCours: 0 });
  const { devoir } = actions[0];
  assert.deepEqual(
    { ...devoir, origineEmpreinte: typeof devoir.origineEmpreinte, copieEmpreinte: typeof devoir.copieEmpreinte },
    {
      id: 'ed-1', matiere: 'ma', texte: 'Ex. 49 p. 51', contenu: '<p>Ex. 49&nbsp;p. 51</p>', pour: '2026-11-24',
      serie: 's-ma-2-10:10', dateOrigine: '2026-11-24', fait: true, controle: true,
      origine: 'ecoledirecte', origineId: '1', origineEmpreinte: 'string', copieEmpreinte: 'string',
    },
  );
});

test('devoir pour un jour sans cours de la matière : importé avec sa date, signalé', () => {
  // SVT pour un mercredi : pas de SVT ce jour-là (travail à rendre en ligne).
  const { actions, resume } = planifier([recu({ code: 'SVT', matiere: 'SCIENCES VIE & TERRE', pour: '2026-11-25' })]);
  assert.equal(actions[0].type, 'nouveau');
  assert.equal(actions[0].sansCours, true);
  assert.deepEqual([actions[0].devoir.pour, actions[0].devoir.serie, actions[0].devoir.dateOrigine], ['2026-11-25', null, null]);
  assert.equal(resume.sansCours, 1);
});

test('matière sans correspondance : rien n’est proposé tant qu’elle n’est pas associée', () => {
  const { actions } = planifier([recu({ code: 'DS', matiere: 'DEVOIR SURVEILLE' })]);
  assert.equal(actions[0].type, 'sansMatiere');
  assert.equal(actions[0].devoir, undefined);
});

test('devoir déjà saisi à la main (même matière, même jour) : proposé à relier, une seule fois', () => {
  const manuel = { id: 'm1', matiere: 'an', pour: '2026-11-26', texte: 'workbook p. 12', fait: false, supprime: 0 };
  const { actions } = planifier([
    recu({ origineId: '7', code: 'AGL1', matiere: 'ANGLAIS LV1', pour: '2026-11-26', fait: true }),
    recu({ origineId: '8', code: 'AGL1', matiere: 'ANGLAIS LV1', pour: '2026-11-26', html: '<p>Apprendre le vocabulaire</p>' }),
  ], [manuel]);
  assert.deepEqual(actions.map((a) => a.type), ['relier', 'nouveau']);
  assert.equal(actions[0].existant, manuel);
  assert.deepEqual([actions[0].devoir.id, actions[0].devoir.origineId, actions[0].devoir.fait], ['m1', '7', true]);
});

test('déjà importé : inchangé, coché là-bas, modifié là-bas, modifié des deux côtés, supprimé ici', () => {
  // Ce que l'import aurait écrit la première fois.
  const ecrit = (x) => {
    const { devoir } = planifier([recu(x)]).actions[0];
    return { ...devoir, supprime: 0 };
  };
  const intact = ecrit({ origineId: '1' });
  const coche = ecrit({ origineId: '2' });
  const changeLa = ecrit({ origineId: '3' });
  const changeDesDeux = { ...ecrit({ origineId: '4' }), texte: 'Ex. 49 p. 51 (fini en classe)', contenu: '<p>Ex. 49 p. 51 (fini en classe)</p>' };
  const supprime = { ...ecrit({ origineId: '5' }), supprime: 1 };
  const faitIci = { ...ecrit({ origineId: '6' }), fait: true };

  const { actions, resume } = planifier([
    recu({ origineId: '1' }),
    recu({ origineId: '2', fait: true }),
    recu({ origineId: '3', html: '<p>Ex. 49 et 50 p. 51</p>' }),
    recu({ origineId: '4', html: '<p>Ex. 49 et 50 p. 51</p>' }),
    recu({ origineId: '5', html: '<p>Ex. 49 et 50 p. 51</p>' }),
    recu({ origineId: '6', pour: '2026-11-26' }),
  ], [intact, coche, changeLa, changeDesDeux, supprime, faitIci]);

  assert.deepEqual(actions.map((a) => a.type), ['inchange', 'fait', 'modifie', 'conflit', 'supprime', 'modifie']);
  assert.deepEqual(resume, { inchange: 1, fait: 1, modifie: 2, conflit: 1, supprime: 1, sansCours: 0 });
  // Mise à jour : même identifiant, nouveau texte ; « fait » ne se décoche jamais.
  assert.deepEqual([actions[2].devoir.id, actions[2].devoir.texte], [changeLa.id, 'Ex. 49 et 50 p. 51']);
  assert.equal(actions[5].devoir.fait, true);
  // Date changée là-bas : nouveau rattachement (jeudi 11 h 05).
  assert.deepEqual([actions[5].devoir.pour, actions[5].devoir.serie], ['2026-11-26', 's-ma-4-11:05']);
  // Conflit : la version de Sablio est gardée telle quelle (l'élève choisira).
  assert.equal(actions[3].existant.texte, 'Ex. 49 p. 51 (fini en classe)');
});

test('devoir sans texte : un texte de repli, pas de contenu vide', () => {
  const { devoir } = planifier([recu({ html: '<p>&nbsp;</p>' })]).actions[0];
  assert.deepEqual([devoir.texte, devoir.contenu], ['Voir le cahier de textes', null]);
});

test('choix de l’élève en écritures : par défaut la proposition prudente', () => {
  const manuel = { id: 'm1', matiere: 'an', pour: '2026-11-26', texte: 'workbook p. 12', fait: false, supprime: 0 };
  const deja = { ...planifier([recu({ origineId: '9' })]).actions[0].devoir, supprime: 0, texte: 'modifié ici', contenu: 'modifié ici' };
  const { actions } = planifier([
    recu({ origineId: '1' }),
    recu({ origineId: '7', code: 'AGL1', matiere: 'ANGLAIS LV1', pour: '2026-11-26' }),
    recu({ origineId: '9', html: '<p>Changé là-bas</p>', fait: true }),
  ], [manuel, deja]);
  assert.deepEqual(actions.map((a) => a.type), ['nouveau', 'relier', 'conflit']);

  const parDefaut = imp.ecrituresDepuisChoix(actions);
  assert.deepEqual(parDefaut.map((e) => e.op), ['ajouter', 'relier', 'vu', 'fait']);
  assert.equal(parDefaut[1].devoir.id, 'm1');
  assert.equal(parDefaut[1].devoir.copieEmpreinte, imp.COPIE_GARDEE);
  assert.deepEqual(parDefaut[2].devoir, { id: deja.id, origineEmpreinte: actions[2].devoir.origineEmpreinte });

  const autres = imp.ecrituresDepuisChoix(actions, { 0: false, 1: 'deux', 2: 'remplacer' });
  assert.deepEqual(autres.map((e) => [e.op, e.devoir.id]), [['ajouter', 'ed-7'], ['remplacer', deja.id]]);
  assert.equal(autres[1].devoir.fait, true);
  assert.deepEqual(imp.ecrituresDepuisChoix(actions, { 1: 'remplacer' })[1].devoir.texte, 'Ex. 49 p. 51');
});

test('devoir relié en gardant son texte : une nouvelle version reçue devient un conflit, pas un écrasement', () => {
  const manuel = { id: 'm1', matiere: 'an', pour: '2026-11-26', texte: 'workbook p. 12', fait: false, supprime: 0 };
  const premier = planifier([recu({ origineId: '7', code: 'AGL1', matiere: 'ANGLAIS LV1', pour: '2026-11-26' })], [manuel]);
  const [{ devoir: relie }] = imp.ecrituresDepuisChoix(premier.actions);
  // Ce que le stockage garde : son texte, et les champs d'origine.
  const apres = { ...manuel, origine: relie.origine, origineId: relie.origineId, origineEmpreinte: relie.origineEmpreinte, copieEmpreinte: relie.copieEmpreinte };
  assert.equal(planifier([recu({ origineId: '7', code: 'AGL1', matiere: 'ANGLAIS LV1', pour: '2026-11-26' })], [apres]).actions[0].type, 'inchange');
  assert.equal(planifier([recu({ origineId: '7', code: 'AGL1', matiere: 'ANGLAIS LV1', pour: '2026-11-26', html: '<p>Nouveau</p>' })], [apres]).actions[0].type, 'conflit');
});
