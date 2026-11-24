// Client École Directe (ecole-directe.js) face à un faux serveur qui suit le
// protocole : jeton GTK, question de sécurité, appareil de confiance (cn/cv),
// jeton renouvelé à chaque réponse. Aucun accès au réseau.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as ed from '../src/ecole-directe.js';

const QUESTION = 'Quelle est votre année de naissance ?';
const PROPOSITIONS = ['2008', '2009', '2010', '2011'];
const APPAREIL = { cn: 'CN-SERVEUR', cv: 'CV-SERVEUR' };
const COMPTE_ELEVE = {
  id: 4242, typeCompte: 'E', prenom: 'Léo', nom: 'Martin', nomEtablissement: 'Lycée Exemple',
  profile: { classe: { id: 7, libelle: 'Seconde 3' } },
};

// Faux serveur : `options` règle son comportement, `appels` garde chaque requête.
function fauxServeur(options = {}) {
  const o = { motDePasse: 'Mot de passe+%é', reponse: '2009', appareilValide: true, ...options };
  const appels = [];
  let numeroJeton = 0;
  const nouveauJeton = () => `jeton-${++numeroJeton}`;
  const json = (corps, entetes = {}) => new Response(JSON.stringify(corps), { headers: { 'content-type': 'application/json', ...entetes } });

  async function fetch(url, init = {}) {
    const u = new URL(url);
    const entetes = Object.fromEntries(Object.entries(init.headers ?? {}).map(([k, v]) => [k.toLowerCase(), v]));
    const corps = init.body ? JSON.parse(init.body.replace(/^data=/, '')) : null;
    const appel = { chemin: u.pathname, verbe: u.searchParams.get('verbe'), version: u.searchParams.get('v'), entetes, corps };
    appels.push(appel);

    if (u.pathname === '/v3/login.awp' && u.searchParams.get('gtk') === '1') {
      return new Response('', { headers: [['set-cookie', 'GTK=valeur-gtk; path=/; secure'], ['set-cookie', 'autre=42; httponly']] });
    }
    if (o.versionRefusee) return json({ code: 517, message: 'Version invalide' });
    if (u.pathname === '/v3/login.awp') {
      assert.equal(entetes['x-gtk'], 'valeur-gtk');
      assert.equal(entetes.cookie, 'GTK=valeur-gtk; autre=42');
      if (decodeURIComponent(corps.motdepasse) !== o.motDePasse) return json({ code: 505, message: 'Identifiant et/ou mot de passe invalide !' });
      const appareilConnu = corps.cn === APPAREIL.cn && corps.cv === APPAREIL.cv && corps.fa?.[0]?.cn === APPAREIL.cn;
      if (appareilConnu && o.appareilValide) return json({ code: 200, data: { accounts: [COMPTE_ELEVE] } }, { 'x-token': nouveauJeton() });
      return json({ code: 250, message: '' }, { 'x-token': nouveauJeton(), '2fa-token': 'jeton-2fa' });
    }
    if (u.pathname === '/v3/connexion/doubleauth.awp') {
      assert.equal(entetes['2fa-token'], 'jeton-2fa');
      if (appel.verbe === 'get') {
        return json({ code: 200, data: { question: ed.encoderBase64(QUESTION), propositions: PROPOSITIONS.map(ed.encoderBase64) } }, { 'x-token': nouveauJeton() });
      }
      if (ed.decoderBase64(corps.choix) !== o.reponse) return json({ code: 200, data: {} }, { 'x-token': nouveauJeton() });
      o.appareilValide = true;
      return json({ code: 200, data: APPAREIL }, { 'x-token': nouveauJeton() });
    }
    if (!entetes['x-token']) return json({ code: 520, message: 'Token invalide' });
    if (u.pathname === '/v3/E/4242/emploidutemps.awp') {
      return json({ code: 200, data: [{ id: 1, matiere: 'MATHEMATIQUES', start_date: `${corps.dateDebut} 08:00`, end_date: `${corps.dateDebut} 09:00`, isAnnule: false }] }, { 'x-token': nouveauJeton() });
    }
    if (u.pathname === '/v3/Eleves/4242/cahierdetexte.awp') return json({ code: 210, data: [] }, { 'x-token': nouveauJeton() });
    if (u.pathname === '/v3/Eleves/4242/cahierdetexte/2026-11-25.awp') {
      return json({ code: 200, data: { date: '2026-11-25', matieres: [{ id: 9, matiere: 'FRANCAIS', aFaire: { contenu: ed.encoderBase64('<p>Lire le chapitre 3 : « Gargantua »</p>'), effectue: false } }] } });
    }
    return new Response('introuvable', { status: 404, headers: { 'x-code': '404' } });
  }
  return { fetch, appels, options: o };
}

const choisir = (reponse) => {
  const questions = [];
  const repondre = async ({ question, propositions }) => {
    questions.push({ question, propositions });
    return reponse;
  };
  return { repondre, questions };
};

test('base64 en UTF-8 dans les deux sens, accents et guillemets compris', () => {
  const texte = 'Quelle est la ville de naissance de votre mère ? « Évreux »';
  assert.equal(ed.decoderBase64(ed.encoderBase64(texte)), texte);
  assert.equal(ed.decoderBase64(''), '');
  assert.equal(ed.decoderBase64(null), '');
});

test('première connexion : question de sécurité, puis appareil de confiance', async () => {
  const s = fauxServeur();
  const { repondre, questions } = choisir('2009');
  const client = ed.creerClient({ fetch: s.fetch });
  const r = await client.connecter({ identifiant: 'leo.martin', motDePasse: 'Mot de passe+%é', repondre });

  assert.deepEqual(questions, [{ question: QUESTION, propositions: PROPOSITIONS }]);
  assert.deepEqual(r.appareil, APPAREIL);
  assert.deepEqual(r.eleves, [{ id: '4242', prenom: 'Léo', nom: 'Martin', classe: 'Seconde 3', etablissement: 'Lycée Exemple' }]);
  assert.equal(client.connecte, true);
  // GTK, connexion, question, réponse, GTK, connexion avec cn/cv.
  assert.deepEqual(s.appels.map((a) => `${a.chemin.replace('/v3/', '')}${a.verbe ? `:${a.verbe}` : ''}`),
    ['login.awp', 'login.awp', 'connexion/doubleauth.awp:get', 'connexion/doubleauth.awp:post', 'login.awp', 'login.awp']);
  assert.ok(s.appels.every((a) => a.version === ed.VERSION_API));
  // Le mot de passe part encodé : « + » et « % » ne doivent pas être mal lus.
  assert.equal(s.appels[1].corps.motdepasse, 'Mot%20de%20passe%2B%25%C3%A9');
  assert.equal(ed.decoderBase64(s.appels[3].corps.choix), '2009');
  assert.deepEqual(s.appels[5].corps.fa, [APPAREIL]);
});

test('appareil de confiance accepté : pas de question, une seule connexion', async () => {
  const s = fauxServeur();
  const { repondre, questions } = choisir('2009');
  const r = await ed.creerClient({ fetch: s.fetch }).connecter({ identifiant: 'leo.martin', motDePasse: 'Mot de passe+%é', appareil: APPAREIL, repondre });
  assert.equal(questions.length, 0);
  assert.deepEqual(r.appareil, APPAREIL);
  assert.equal(s.appels.filter((a) => a.chemin === '/v3/login.awp' && a.corps).length, 1);
});

test('appareil de confiance refusé : nouvelle question, nouvel appareil', async () => {
  const s = fauxServeur({ appareilValide: false });
  const { repondre, questions } = choisir('2009');
  const r = await ed.creerClient({ fetch: s.fetch }).connecter({ identifiant: 'leo.martin', motDePasse: 'Mot de passe+%é', appareil: APPAREIL, repondre });
  assert.equal(questions.length, 1);
  assert.deepEqual(r.appareil, APPAREIL);
});

test('mauvais mot de passe : erreur claire, une seule tentative (risque de blocage du compte)', async () => {
  const s = fauxServeur();
  const { repondre, questions } = choisir('2009');
  await assert.rejects(
    ed.creerClient({ fetch: s.fetch }).connecter({ identifiant: 'leo.martin', motDePasse: 'faux', appareil: APPAREIL, repondre }),
    { name: 'ErreurEcoleDirecte', code: 505, message: /mot de passe incorrect/ },
  );
  assert.equal(questions.length, 0);
  assert.equal(s.appels.filter((a) => a.corps?.motdepasse).length, 1);
});

test('réponse fausse à la question de sécurité : pas de nouvel essai', async () => {
  const s = fauxServeur();
  const { repondre } = choisir('2010');
  await assert.rejects(
    ed.creerClient({ fetch: s.fetch }).connecter({ identifiant: 'leo.martin', motDePasse: 'Mot de passe+%é', repondre }),
    /question de sécurité refusée/,
  );
  assert.equal(s.appels.filter((a) => a.verbe === 'post').length, 1);
});

test('réponse hors des propositions : abandon avant de l’envoyer', async () => {
  const s = fauxServeur();
  const { repondre } = choisir('1999');
  await assert.rejects(
    ed.creerClient({ fetch: s.fetch }).connecter({ identifiant: 'leo.martin', motDePasse: 'Mot de passe+%é', repondre }),
    /absente des propositions/,
  );
  assert.equal(s.appels.filter((a) => a.verbe === 'post').length, 0);
});

test('question demandée sans moyen d’y répondre : erreur 250', async () => {
  const s = fauxServeur();
  await assert.rejects(
    ed.creerClient({ fetch: s.fetch }).connecter({ identifiant: 'leo.martin', motDePasse: 'Mot de passe+%é' }),
    { code: 250 },
  );
});

test('version refusée : le message dit quoi mettre à jour', async () => {
  const s = fauxServeur({ versionRefusee: true });
  await assert.rejects(
    ed.creerClient({ fetch: s.fetch }).connecter({ identifiant: 'leo.martin', motDePasse: 'x' }),
    { code: 517, message: /VERSION_API/ },
  );
});

test('version de l’API réglable', async () => {
  const s = fauxServeur();
  await ed.creerClient({ fetch: s.fetch, version: '9.9.9' }).connecter({ identifiant: 'leo.martin', motDePasse: 'Mot de passe+%é', appareil: APPAREIL });
  assert.ok(s.appels.every((a) => a.version === '9.9.9'));
});

test('lectures : jeton renouvelé à chaque réponse, « sans données » devient vide', async () => {
  const s = fauxServeur();
  const client = ed.creerClient({ fetch: s.fetch });
  await assert.rejects(client.emploiDuTemps('4242', '2026-11-23', '2026-11-29'), /Pas connecté/);
  await client.connecter({ identifiant: 'leo.martin', motDePasse: 'Mot de passe+%é', appareil: APPAREIL });

  const cours = await client.emploiDuTemps('4242', '2026-11-23', '2026-12-06');
  assert.equal(cours.length, 1);
  assert.equal(cours[0].start_date, '2026-11-23 08:00');
  const appelEdt = s.appels.at(-1);
  assert.deepEqual(appelEdt.corps, { dateDebut: '2026-11-23', dateFin: '2026-12-06', avecTrous: false });
  assert.equal(appelEdt.verbe, 'get');

  assert.deepEqual(await client.devoirsAVenir('4242'), {});
  // Le jeton reçu avec l'emploi du temps sert à la requête suivante.
  assert.notEqual(s.appels.at(-1).entetes['x-token'], appelEdt.entetes['x-token']);

  const jour = await client.cahierDuJour('4242', '2026-11-25');
  assert.equal(ed.decoderBase64(jour.matieres[0].aFaire.contenu), '<p>Lire le chapitre 3 : « Gargantua »</p>');
});

test('lectures : identifiant et date contrôlés avant de construire l’adresse', async () => {
  const s = fauxServeur();
  const client = ed.creerClient({ fetch: s.fetch });
  await client.connecter({ identifiant: 'leo.martin', motDePasse: 'Mot de passe+%é', appareil: APPAREIL });
  await assert.rejects(client.devoirsAVenir('../4242'), /Identifiant d’élève inattendu/);
  await assert.rejects(client.cahierDuJour('4242', '25/11/2026'), /Date inattendue/);
});

test('élèves d’un compte famille', () => {
  const famille = {
    id: 1, typeCompte: '1', nomEtablissement: 'Collège Exemple',
    profile: { eleves: [
      { id: 11, prenom: 'Léo', nom: 'Martin', classe: { libelle: '4e B' } },
      { id: 12, prenom: 'Zoé', nom: 'Martin', classe: { libelle: '6e A' }, nomEtablissement: 'École Exemple' },
    ] },
  };
  assert.deepEqual(ed.elevesDesComptes([famille]).map((e) => `${e.id} ${e.prenom} ${e.classe} ${e.etablissement}`),
    ['11 Léo 4e B Collège Exemple', '12 Zoé 6e A École Exemple']);
  assert.deepEqual(ed.elevesDesComptes(undefined), []);
});

test('devoirs extraits du cahier de textes : textes décodés, contrôles, faits', () => {
  const jours = {
    '2026-11-27': { date: '2026-11-27', matieres: [
      { id: 501, matiere: 'MATHEMATIQUES', codeMatiere: 'MATHS', interrogation: true,
        aFaire: { idDevoir: 501, contenu: ed.encoderBase64('<p>Réviser le chapitre 4&nbsp;</p>'), effectue: false, donneLe: '2026-11-20' } },
      // Contenu de séance seul : pas un devoir.
      { id: 502, matiere: 'FRANCAIS', codeMatiere: 'FRANC', contenuDeSeance: { contenu: ed.encoderBase64('<p>Cours</p>') } },
    ] },
    '2026-11-26': { date: '2026-11-26', matieres: [
      { id: 400, matiere: 'ANGLAIS LV1', codeMatiere: 'AGL1', interrogation: false,
        aFaire: { idDevoir: 400, contenu: '', effectue: true, donneLe: '2026-11-19' } },
    ] },
  };
  assert.deepEqual(ed.extraireDevoirs(jours), [
    { origineId: '400', code: 'AGL1', matiere: 'ANGLAIS LV1', pour: '2026-11-26', html: '', fait: true, controle: false, donneLe: '2026-11-19' },
    { origineId: '501', code: 'MATHS', matiere: 'MATHEMATIQUES', pour: '2026-11-27', html: '<p>Réviser le chapitre 4&nbsp;</p>', fait: false, controle: true, donneLe: '2026-11-20' },
  ]);
  assert.deepEqual(ed.extraireDevoirs(undefined), []);
});

test('cours extraits de l’emploi du temps, sans les journées de congé', () => {
  const liste = [
    { codeMatiere: 'EPS', matiere: 'ED.PHYSIQUE & SPORT.', typeCours: 'COURS', start_date: '2026-11-25 10:10', end_date: '2026-11-25 12:00', isAnnule: false, isModifie: false },
    { codeMatiere: 'SVT', matiere: 'SCIENCES VIE & TERRE', typeCours: 'COURS', start_date: '2026-11-24 15:50', end_date: '2026-11-24 16:45', isAnnule: true, isModifie: true },
    { codeMatiere: '', matiere: ' ', typeCours: 'CONGE', start_date: '2026-12-19 00:00', end_date: '2026-12-19 23:59' },
  ];
  assert.deepEqual(ed.extraireCours(liste), [
    { code: 'SVT', matiere: 'SCIENCES VIE & TERRE', date: '2026-11-24', debut: '15:50', fin: '16:45', annule: true, modifie: true },
    { code: 'EPS', matiere: 'ED.PHYSIQUE & SPORT.', date: '2026-11-25', debut: '10:10', fin: '12:00', annule: false, modifie: false },
  ]);
});

test('de bout en bout avec le faux serveur des captures : question, appareil, cours et devoirs', async () => {
  const { creerFauxServeur, COMPTE } = await import('./faux-ecole-directe.mjs');
  const serveur = creerFauxServeur({
    devoirs: [
      { id: 71, code: 'MATHS', matiere: 'MATHEMATIQUES', pour: '2026-11-26', html: '<p>Ex. 3 p. 40 « fractions »</p>', controle: true },
      { id: 72, code: 'AGL1', matiere: 'ANGLAIS LV1', pour: '2026-11-24', html: '<p>Workbook</p>', fait: true },
    ],
    cours: [
      { code: 'MATHS', matiere: 'MATHEMATIQUES', date: '2026-11-23', debut: '08:55', fin: '09:50' },
      { code: 'MATHS', matiere: 'MATHEMATIQUES', date: '2026-12-21', debut: '08:55', fin: '09:50' },
    ],
  });
  const client = ed.creerClient({ fetch: serveur.fetch });
  const questions = [];
  const r = await client.connecter({ identifiant: COMPTE.identifiant, motDePasse: COMPTE.motDePasse, repondre: async (q) => { questions.push(q.question); return COMPTE.reponse; } });
  assert.deepEqual(questions, [COMPTE.question]);
  assert.deepEqual(r.appareil, { cn: 'cn-essai', cv: 'cv-essai' });

  // Mercredi 25 novembre : du lundi 23 au dimanche 20 décembre (4 semaines).
  const lot = await ed.recupererPourImport(client, r.eleves[0].id, { aujourdhui: new Date('2026-11-25T10:00') });
  assert.deepEqual(lot.cours.map((c) => c.date), ['2026-11-23']);
  assert.deepEqual(lot.devoirs.map((d) => [d.origineId, d.pour, d.html, d.controle, d.fait]), [
    ['72', '2026-11-24', '<p>Workbook</p>', false, true],
    ['71', '2026-11-26', '<p>Ex. 3 p. 40 « fractions »</p>', true, false],
  ]);

  // Deuxième connexion avec l'appareil retenu : pas de question.
  const r2 = await ed.creerClient({ fetch: serveur.fetch }).connecter({ identifiant: COMPTE.identifiant, motDePasse: COMPTE.motDePasse, appareil: r.appareil, repondre: async () => assert.fail('question reposée') });
  assert.equal(r2.eleves[0].prenom, 'Léo');
});
