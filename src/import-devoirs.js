// Import de devoirs venus d'un autre service (École Directe aujourd'hui).
//
// L'emploi du temps saisi dans Sablio n'est pas touché : chaque devoir reçu
// (matière, date « pour le ») est rattaché au cours de cette matière ce
// jour-là dans Sablio, comme un devoir saisi à la main. S'il n'y en a pas, le
// devoir garde sa date et le signale.
//
// Deux sortes de devoirs : ceux de l'élève (il les note et les modifie) et
// ceux du professeur, importés, en lecture seule : texte, matière, date et
// « contrôle » réécrits sans rien demander quand le professeur les change
// (« fait » coché là-bas se coche ici, sans se décocher). L'import ne touche
// jamais aux devoirs de l'élève. À l'affichage, le devoir du professeur se
// range sous celui de l'élève de la même matière le même jour, comme support
// pour vérifier (rapprocherDevoirs) ; sinon il apparaît seul.
//
// Rien n'est écrit ici : planifierImport() dit ce qu'il faut faire de chaque
// devoir, ecrituresImport() le traduit pour le stockage. Logique pure, sans
// DOM, testée dans tests/import-devoirs.test.mjs.
//
// Formats d'entrée (voir extraireDevoirs et extraireCours, ecole-directe.js) :
//   devoir reçu : { origineId, code, matiere, pour, html, fait, controle }
//   cours reçu  : { code, matiere, date, debut, fin }
//   coursSablio(dateIso) → [{ cle, serie, dateOrigine, debut, fin }] (heures « HH:MM »)

// Empreinte courte d'un texte (cyrb53) : pour savoir si quelque chose a
// changé, pas pour la sécurité.
export function empreinte(texte) {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < texte.length; i++) {
    const c = texte.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

// La version reçue (sans « fait », suivi à part).
export const empreinteSource = (d) => empreinte(JSON.stringify([d.code, d.pour, d.html, Boolean(d.controle)]));

// --- Correspondance des matières ---

const VIDES = new Set(['et', 'de', 'du', 'des', 'la', 'le', 'les', 'ou', 'd', 'l', 'en']);
export const normaliser = (s) => (s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
  .replace(/[^a-z0-9]+/g, ' ').trim();
// Mots qui comptent : sans les petits mots ni « LV1 », « LV2 ».
const mots = (s) => normaliser(s).split(' ').filter((m) => m && !VIDES.has(m) && !/^lv\d$/.test(m));
const memeMot = (a, b) => a === b || (a.length >= 4 && b.length >= 4 && a.slice(0, 4) === b.slice(0, 4));

// Ressemblance entre un nom reçu (« SCIENCES VIE & TERRE ») et une matière
// de Sablio (nom ou abréviation) : 1 identique, 0,9 initiales, sinon la part
// de mots en commun (« EDUCATION MUSICALE » / « Musique » : un mot sur deux).
export function ressemblance(nomRecu, categorie) {
  const a = mots(nomRecu);
  if (!a.length) return 0;
  let meilleur = 0;
  for (const nom of [categorie.nom, categorie.court]) {
    const b = mots(nom);
    if (!b.length) continue;
    if (a.join(' ') === b.join(' ')) return 1;
    const initiales = a.map((m) => m[0]).join('');
    if (b.length === 1 && initiales.length > 1 && initiales === b[0]) meilleur = Math.max(meilleur, 0.9);
    const communs = a.filter((m) => b.some((n) => memeMot(m, n))).length;
    meilleur = Math.max(meilleur, communs / Math.max(a.length, b.length));
  }
  return meilleur;
}

const chevauche = (a, b) => a.debut < b.fin && b.debut < a.fin;

// Pour chaque matière reçue : la matière de Sablio proposée, et pourquoi.
//   « retenue »  : choisie auparavant (`connues`, null = matière ignorée) ;
//   « horaires » : les cours des deux emplois du temps tombent ensemble ;
//   « nom »      : les noms se ressemblent ;
//   null         : rien de sûr, à choisir.
export function proposerCorrespondances({ matieres, categories, coursRecus = [], coursSablio = () => [], connues = {} }) {
  const ecole = categories.filter((c) => c.nature === 'ecole');
  const existe = new Set(ecole.map((c) => c.cle));
  // Votes : pour chaque cours reçu, les matières de Sablio présentes au même moment.
  const votes = {};
  const parDate = new Map();
  for (const c of coursRecus) {
    if (!parDate.has(c.date)) parDate.set(c.date, coursSablio(c.date).filter((o) => existe.has(o.cle)));
    for (const o of parDate.get(c.date)) {
      if (!chevauche(c, o)) continue;
      votes[c.code] ??= {};
      votes[c.code][o.cle] = (votes[c.code][o.cle] ?? 0) + 1;
    }
  }
  const resultat = {};
  for (const { code, matiere } of matieres) {
    if (code in resultat) continue;
    if (code in connues && (connues[code] === null || existe.has(connues[code]))) {
      resultat[code] = { matiere, cle: connues[code], raison: 'retenue' };
      continue;
    }
    const classement = Object.entries(votes[code] ?? {}).sort((a, b) => b[1] - a[1]);
    const [premier, second] = classement;
    if (premier && premier[1] >= 2 && premier[1] > 2 * (second?.[1] ?? 0)) {
      resultat[code] = { matiere, cle: premier[0], raison: 'horaires' };
      continue;
    }
    const noms = ecole.map((c) => [c.cle, ressemblance(matiere, c)]).sort((a, b) => b[1] - a[1]);
    if (noms[0] && noms[0][1] >= 0.5 && noms[0][1] > (noms[1]?.[1] ?? 0)) {
      resultat[code] = { matiere, cle: noms[0][0], raison: 'nom' };
      continue;
    }
    resultat[code] = { matiere, cle: null, raison: null };
  }
  return resultat;
}

// --- Ce qu'il faut faire de chaque devoir reçu ---

// Le cours de cette matière ce jour-là dans Sablio (le premier s'il y en a plusieurs).
export function rattacher(cle, pour, coursSablio) {
  const o = coursSablio(pour).find((x) => x.cle === cle);
  return o ? { serie: o.serie, dateOrigine: o.dateOrigine ?? pour } : null;
}

// `existants` : devoirs de Sablio, supprimés compris (un devoir importé puis
// supprimé ne doit pas revenir), avec origine, origineId, origineEmpreinte,
// supprime.
// `nettoyer(html)` → { contenu, texte } : nettoyage de l'application (DOM).
//
// Actions, une par devoir reçu :
//   nouveau  : à ajouter (`devoir`) ; `sansCours` s'il ne tombe sur aucun
//              cours ; `aCote` : devoirs saisis par l'élève pour la même
//              matière le même jour (pour information, rien n'est fusionné) ;
//   modifie  : changé dans le service (ou matière associée autrement) : la
//              copie de Sablio est réécrite (`devoir`), « fait » gardé ;
//   fait     : seulement coché dans le service : à cocher dans Sablio ;
//   inchange, supprime (supprimé dans Sablio : ignoré), sansMatiere (à associer).
export function planifierImport({
  devoirs, correspondances, existants = [], coursSablio = () => [], origine = 'ecoledirecte', prefixe = 'ed',
  nettoyer = (html) => ({ contenu: html, texte: html }),
}) {
  const parOrigine = new Map(existants.filter((d) => d.origine === origine && d.origineId).map((d) => [String(d.origineId), d]));
  const manuels = existants.filter((d) => !d.origineId && !d.supprime);
  const actions = [];

  for (const recu of devoirs) {
    const cle = correspondances[recu.code]?.cle ?? null;
    if (!cle) {
      actions.push({ type: 'sansMatiere', recu });
      continue;
    }
    const { contenu, texte } = nettoyer(recu.html);
    const place = rattacher(cle, recu.pour, coursSablio);
    const propose = {
      matiere: cle,
      texte: texte.trim() || 'Voir le cahier de textes',
      contenu: texte.trim() ? contenu : null,
      pour: recu.pour,
      serie: place?.serie ?? null,
      dateOrigine: place?.dateOrigine ?? null,
      fait: recu.fait,
      controle: recu.controle,
      origine,
      origineId: recu.origineId,
      origineEmpreinte: empreinteSource(recu),
    };
    const sansCours = !place;
    const local = parOrigine.get(String(recu.origineId));

    if (local?.supprime) {
      actions.push({ type: 'supprime', recu, existant: local });
    } else if (local) {
      const change = local.origineEmpreinte !== propose.origineEmpreinte || local.matiere !== cle;
      if (change) actions.push({ type: 'modifie', recu, existant: local, devoir: { ...propose, id: local.id, fait: Boolean(local.fait || recu.fait) }, sansCours });
      else actions.push({ type: recu.fait && !local.fait ? 'fait' : 'inchange', recu, existant: local });
    } else {
      const aCote = manuels.filter((d) => d.matiere === cle && d.pour === recu.pour);
      actions.push({ type: 'nouveau', recu, devoir: { ...propose, id: `${prefixe}-${recu.origineId}` }, sansCours, aCote });
    }
  }

  const resume = {};
  for (const a of actions) resume[a.type] = (resume[a.type] ?? 0) + 1;
  resume.sansCours = actions.filter((a) => a.sansCours).length;
  return { actions, resume };
}

// --- Écritures pour le stockage (sans question à l'élève) ---
//   ajouter   : nouveau devoir ;
//   remplacer : la version reçue est réécrite (« fait » ne se décoche pas,
//               le jour de travail reste) ;
//   fait      : coché.
export function ecrituresImport(actions) {
  const ecritures = [];
  for (const a of actions) {
    if (a.type === 'nouveau') ecritures.push({ op: 'ajouter', devoir: a.devoir });
    else if (a.type === 'modifie') ecritures.push({ op: 'remplacer', devoir: a.devoir });
    else if (a.type === 'fait') ecritures.push({ op: 'fait', id: a.existant.id });
  }
  return ecritures;
}

// --- Devoirs du professeur rangés sous ceux de l'élève ---

// `devoirs` : [{ id, origine, matiere (clé), jour (« AAAA-MM-JJ », jour de
// rendu) }]. Chaque devoir importé va sous le premier devoir de l'élève de la
// même matière le même jour (plusieurs peuvent aller sous le même).
// Renvoie Map(id du devoir importé → id du devoir de l'élève) ; un devoir
// importé absent de la Map s'affiche seul.
export function rapprocherDevoirs(devoirs) {
  const eleve = new Map();
  for (const d of devoirs) {
    const cle = `${d.matiere}|${d.jour}`;
    if (!d.origine && !eleve.has(cle)) eleve.set(cle, d.id);
  }
  const rattaches = new Map();
  for (const d of devoirs) {
    const cible = d.origine ? eleve.get(`${d.matiere}|${d.jour}`) : null;
    if (cible) rattaches.set(d.id, cible);
  }
  return rattaches;
}

// Élève non autonome (réglage « devoirs de l'ENT en premier ») : le devoir du
// prof est le principal, et porte au plus un devoir de l'élève (« Mon
// devoir », ce qu'il ajoute). Pour chaque matière et chaque jour, les devoirs
// de l'élève et ceux du prof sont appariés dans l'ordre.
// Renvoie Map(id du devoir de l'élève → id du devoir du prof).
export function apparierDevoirs(devoirs) {
  const prof = new Map();
  for (const d of devoirs) {
    if (!d.origine) continue;
    const cle = `${d.matiere}|${d.jour}`;
    if (!prof.has(cle)) prof.set(cle, []);
    prof.get(cle).push(d.id);
  }
  const paires = new Map();
  for (const d of devoirs) {
    if (d.origine) continue;
    const libre = prof.get(`${d.matiere}|${d.jour}`)?.shift();
    if (libre) paires.set(d.id, libre);
  }
  return paires;
}
