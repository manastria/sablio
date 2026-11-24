// Faux serveur École Directe, pour les captures et essais d'interface (main.js
// en mode --captures) et l'essai de bout en bout (ecole-directe.test.mjs).
// Il suit le protocole du vrai (jeton GTK, question de sécurité, appareil de
// confiance, jeton renouvelé) et met au format d'École Directe des données
// simples :
//   devoirs : [{ id, code, matiere, pour, html, fait, controle, donneLe }]
//   cours   : [{ code, matiere, date, debut, fin, annule, modifie }]
// Rien ne sort sur le réseau.

const b64 = (texte) => btoa(Array.from(new TextEncoder().encode(texte), (o) => String.fromCharCode(o)).join(''));

export const COMPTE = { identifiant: 'eleve.essai', motDePasse: 'essai', question: 'Quel est votre mois de naissance ?', propositions: ['janvier', 'mars', 'juin', 'octobre'], reponse: 'mars' };

export function creerFauxServeur({ devoirs = [], cours = [], compte = COMPTE, eleve = { id: 4242, prenom: 'Léo', nom: 'Essai', classe: '5E B' } } = {}) {
  const appels = [];
  const etat = { appareil: null, numero: 0 };
  const jeton = () => `jeton-${++etat.numero}`;
  const json = (corps, entetes = {}) => new Response(JSON.stringify(corps), { headers: { 'content-type': 'application/json', ...entetes } });
  const compteEleve = { id: eleve.id, typeCompte: 'E', prenom: eleve.prenom, nom: eleve.nom, nomEtablissement: 'Collège d’essai', profile: { classe: { id: 1, libelle: eleve.classe } } };

  async function fetch(url, init = {}) {
    const u = new URL(url);
    const entetes = Object.fromEntries(Object.entries(init.headers ?? {}).map(([k, v]) => [k.toLowerCase(), v]));
    const corps = init.body ? JSON.parse(String(init.body).replace(/^data=/, '')) : null;
    const chemin = u.pathname.replace(/^\/v3/, '');
    appels.push({ chemin, verbe: u.searchParams.get('verbe') });

    if (chemin === '/login.awp' && u.searchParams.get('gtk') === '1') {
      return new Response('', { headers: [['set-cookie', 'GTK=gtk-essai; path=/'], ['set-cookie', 'session=1; httponly']] });
    }
    if (chemin === '/login.awp') {
      if (entetes['x-gtk'] !== 'gtk-essai') return json({ code: 500, message: 'GTK manquant' });
      if (decodeURIComponent(corps.identifiant) !== compte.identifiant || decodeURIComponent(corps.motdepasse) !== compte.motDePasse) {
        return json({ code: 505, message: 'Identifiant et/ou mot de passe invalide !' });
      }
      const connu = etat.appareil && corps.cn === etat.appareil.cn && corps.cv === etat.appareil.cv;
      if (connu) return json({ code: 200, data: { accounts: [compteEleve] } }, { 'x-token': jeton() });
      return json({ code: 250, message: '' }, { 'x-token': jeton(), '2fa-token': 'jeton-2fa' });
    }
    if (chemin === '/connexion/doubleauth.awp') {
      if (u.searchParams.get('verbe') === 'get') {
        return json({ code: 200, data: { question: b64(compte.question), propositions: compte.propositions.map(b64) } }, { 'x-token': jeton() });
      }
      const choix = new TextDecoder().decode(Uint8Array.from(atob(corps.choix), (c) => c.charCodeAt(0)));
      if (choix !== compte.reponse) return json({ code: 200, data: {} }, { 'x-token': jeton() });
      etat.appareil = { cn: 'cn-essai', cv: 'cv-essai' };
      return json({ code: 200, data: etat.appareil }, { 'x-token': jeton() });
    }
    if (!entetes['x-token']) return json({ code: 520, message: 'Token invalide' });
    if (chemin === `/E/${eleve.id}/emploidutemps.awp`) {
      const liste = cours.filter((c) => c.date >= corps.dateDebut && c.date <= corps.dateFin).map((c, i) => ({
        id: i + 1, text: c.matiere, matiere: c.matiere, codeMatiere: c.code, typeCours: 'COURS',
        start_date: `${c.date} ${c.debut}`, end_date: `${c.date} ${c.fin}`, isAnnule: Boolean(c.annule), isModifie: Boolean(c.modifie),
        salle: '', prof: '', color: '#cccccc',
      }));
      return json({ code: 200, data: liste }, { 'x-token': jeton() });
    }
    if (chemin === `/Eleves/${eleve.id}/cahierdetexte.awp`) {
      const parDate = {};
      for (const d of devoirs) {
        (parDate[d.pour] ??= []).push({ matiere: d.matiere, codeMatiere: d.code, aFaire: true, idDevoir: d.id, donneLe: d.donneLe ?? d.pour, effectue: Boolean(d.fait), interrogation: Boolean(d.controle) });
      }
      return json(Object.keys(parDate).length ? { code: 200, data: parDate } : { code: 210, data: [] }, { 'x-token': jeton() });
    }
    const jour = chemin.match(new RegExp(`^/Eleves/${eleve.id}/cahierdetexte/(\\d{4}-\\d{2}-\\d{2})\\.awp$`))?.[1];
    if (jour) {
      const matieres = devoirs.filter((d) => d.pour === jour).map((d) => ({
        id: d.id, matiere: d.matiere, codeMatiere: d.code, interrogation: Boolean(d.controle), nomProf: '',
        aFaire: { idDevoir: d.id, contenu: b64(d.html ?? ''), effectue: Boolean(d.fait), donneLe: d.donneLe ?? jour, documents: [] },
      }));
      return json({ code: 200, data: { date: jour, matieres } }, { 'x-token': jeton() });
    }
    return json({ code: 404, message: `inconnu : ${chemin}` });
  }

  return {
    fetch,
    appels,
    // Pour changer les données entre deux imports (devoir modifié par le professeur…).
    remplacer({ devoirs: d, cours: c } = {}) {
      if (d) devoirs = d;
      if (c) cours = c;
    },
    oublierAppareil() { etat.appareil = null; },
  };
}
