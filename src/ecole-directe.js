// Client École Directe : connexion (jeton GTK, question de sécurité, appareil
// de confiance) et lecture de l'emploi du temps et du cahier de textes.
//
// École Directe n'a pas d'interface publique : ce client imite le site, d'après
// la bibliothèque hacf-fr/ecoledirecte_api (licence MIT), qui sert de référence
// quand le site change. Son serveur n'accepte que les appels venant de
// www.ecoledirecte.com : ce module tourne hors du navigateur (processus
// principal d'Electron, pont local, essais). Il ne lit pas le réseau lui-même :
// on lui passe une fonction `fetch`, ce qui permet de le tester sans réseau.
//
// Prudence : chaque connexion sans appareil de confiance (paire cn/cv obtenue
// après la question de sécurité) compte comme un nouvel appareil, et le compte
// se bloque après quelques-unes. Aucune connexion n'est donc retentée ici.

export const API = 'https://api.ecoledirecte.com/v3';
// À suivre quand École Directe refuse la version (code 517).
export const VERSION_API = '4.104.3';
const NAVIGATEUR = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36 Edg/142.0.0.0';

export const CODES = { OK: 200, SANS_DONNEES: 210, DOUBLE_AUTH: 250 };
const MESSAGES = {
  505: 'Identifiant ou mot de passe incorrect.',
  516: 'Compte désactivé ou bloqué par École Directe.',
  517: 'École Directe refuse la version de l’API : elle a changé, VERSION_API est à mettre à jour.',
  520: 'Jeton refusé par École Directe : il faut se reconnecter.',
  525: 'Jeton expiré : il faut se reconnecter.',
};

export class ErreurEcoleDirecte extends Error {
  constructor(message, code = null) {
    super(message);
    this.name = 'ErreurEcoleDirecte';
    this.code = code;
  }
}

// --- Base64 en UTF-8 (questions, propositions, contenus des devoirs) ---
export function decoderBase64(texte) {
  if (!texte) return '';
  return new TextDecoder().decode(Uint8Array.from(atob(texte), (c) => c.charCodeAt(0)));
}
export function encoderBase64(texte) {
  return btoa(Array.from(new TextEncoder().encode(texte), (o) => String.fromCharCode(o)).join(''));
}

// Les élèves visibles depuis les comptes : compte élève (typeCompte « E »)
// ou compte famille qui liste ses enfants.
export function elevesDesComptes(comptes) {
  const eleves = [];
  for (const c of comptes ?? []) {
    if (c.typeCompte === 'E') {
      eleves.push({ id: String(c.id), prenom: c.prenom ?? '', nom: c.nom ?? '', classe: c.profile?.classe?.libelle ?? '', etablissement: c.nomEtablissement ?? '' });
    } else {
      for (const e of c.profile?.eleves ?? []) {
        eleves.push({ id: String(e.id), prenom: e.prenom ?? '', nom: e.nom ?? '', classe: e.classe?.libelle ?? '', etablissement: e.nomEtablissement ?? c.nomEtablissement ?? '' });
      }
    }
  }
  return eleves;
}

// --- Réponses réduites à ce dont Sablio a besoin, textes décodés ---
// C'est ce qui passe du processus principal à la page.

// Devoirs du cahier de textes, à partir des réponses de cahierDuJour rangées
// par date : { 'AAAA-MM-JJ': { date, matieres: [...] } }.
export function extraireDevoirs(jours) {
  const devoirs = [];
  for (const [date, jour] of Object.entries(jours ?? {})) {
    for (const m of jour?.matieres ?? []) {
      if (!m.aFaire) continue;
      devoirs.push({
        origineId: String(m.aFaire.idDevoir ?? m.id),
        code: m.codeMatiere ?? '',
        matiere: (m.matiere ?? '').trim(),
        pour: jour.date ?? date,
        html: decoderBase64(m.aFaire.contenu),
        fait: Boolean(m.aFaire.effectue),
        controle: Boolean(m.interrogation),
        donneLe: m.aFaire.donneLe ?? null,
      });
    }
  }
  return devoirs.sort((a, b) => a.pour.localeCompare(b.pour) || a.matiere.localeCompare(b.matiere));
}

// Cours datés de l'emploi du temps, sans les journées de congé.
export function extraireCours(liste) {
  return (liste ?? [])
    .filter((c) => c.typeCours !== 'CONGE' && (c.matiere ?? '').trim() && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(c.start_date ?? ''))
    .map((c) => ({
      code: c.codeMatiere ?? '',
      matiere: c.matiere.trim(),
      date: c.start_date.slice(0, 10),
      debut: c.start_date.slice(11, 16),
      fin: (c.end_date ?? '').slice(11, 16),
      annule: Boolean(c.isAnnule),
      modifie: Boolean(c.isModifie),
    }))
    .sort((a, b) => `${a.date} ${a.debut}`.localeCompare(`${b.date} ${b.debut}`));
}

const isoLocal = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

// Tout ce que l'import de devoirs demande, avec un client connecté : les
// cours de quelques semaines à partir du lundi (pour reconnaître les
// matières par leurs horaires) et les devoirs à venir.
export async function recupererPourImport(client, eleveId, { aujourdhui = new Date(), semaines = 4, joursMax = 30 } = {}) {
  const lundi = new Date(aujourdhui);
  lundi.setHours(12, 0, 0, 0);
  lundi.setDate(lundi.getDate() - ((lundi.getDay() + 6) % 7));
  const fin = new Date(lundi);
  fin.setDate(lundi.getDate() + 7 * semaines - 1);
  const cours = extraireCours(await client.emploiDuTemps(eleveId, isoLocal(lundi), isoLocal(fin)));
  const aVenir = await client.devoirsAVenir(eleveId);
  const jours = {};
  for (const date of Object.keys(aVenir ?? {}).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort().slice(0, joursMax)) {
    jours[date] = await client.cahierDuJour(eleveId, date);
  }
  return { cours, devoirs: extraireDevoirs(jours) };
}

// Réponse École Directe : JSON { code, message, data, token }, ou à défaut
// le code dans l'en-tête x-code.
async function lireReponse(reponse) {
  const texte = await reponse.text();
  let corps = null;
  try { corps = JSON.parse(texte); } catch { /* pas du JSON */ }
  const code = corps?.code ?? (Number.parseInt(reponse.headers.get('x-code') ?? '', 10) || reponse.status);
  return {
    code,
    message: corps?.message ?? '',
    data: corps?.data,
    jeton: reponse.headers.get('x-token') || corps?.token || null,
    jetonDoubleAuth: reponse.headers.get('2fa-token') || null,
  };
}

function exiger(r, acceptes = [CODES.OK]) {
  if (acceptes.includes(r.code)) return r;
  if (r.code === CODES.DOUBLE_AUTH) throw new ErreurEcoleDirecte('École Directe demande la question de sécurité.', r.code);
  throw new ErreurEcoleDirecte(MESSAGES[r.code] ?? `École Directe a répondu ${r.code}${r.message ? ` : ${r.message}` : ''}.`, r.code);
}

const verifierId = (id) => {
  if (!/^\d+$/.test(String(id))) throw new ErreurEcoleDirecte(`Identifiant d’élève inattendu : ${id}`);
  return String(id);
};
const verifierDate = (date) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new ErreurEcoleDirecte(`Date inattendue : ${date}`);
  return date;
};

export function creerClient({ fetch = globalThis.fetch, version = VERSION_API, journal = () => {} } = {}) {
  let jeton = null;
  let jetonDoubleAuth = null;

  function entetes(supplement = {}) {
    const h = { Accept: 'application/json, text/plain, */*', 'User-Agent': NAVIGATEUR, ...supplement };
    if (jeton) h['X-Token'] = jeton;
    if (jetonDoubleAuth) h['2FA-Token'] = jetonDoubleAuth;
    return h;
  }

  function adresse(chemin, parametres = {}) {
    const url = new URL(API + chemin);
    for (const [k, v] of Object.entries(parametres)) url.searchParams.set(k, v);
    url.searchParams.set('v', version);
    return url;
  }

  // Toutes les requêtes passent un corps « data=<JSON> », comme le site.
  async function poster(chemin, parametres, corps, supplement = {}) {
    const reponse = await fetch(adresse(chemin, parametres), {
      method: 'POST',
      headers: entetes({ 'Content-Type': 'application/x-www-form-urlencoded', ...supplement }),
      body: `data=${JSON.stringify(corps)}`,
    });
    const r = await lireReponse(reponse);
    if (r.jeton) jeton = r.jeton;
    if (r.jetonDoubleAuth) jetonDoubleAuth = r.jetonDoubleAuth;
    return r;
  }

  // Le cookie GTK, à renvoyer avec les autres cookies et dans l'en-tête X-GTK.
  async function jetonGtk() {
    const reponse = await fetch(adresse('/login.awp', { gtk: 1 }), { headers: entetes() });
    await reponse.text();
    const cookies = (reponse.headers.getSetCookie?.() ?? [reponse.headers.get('set-cookie') ?? ''])
      .map((c) => c.split(';')[0].trim()).filter(Boolean);
    const gtk = cookies.find((c) => c.startsWith('GTK='))?.slice(4);
    if (!gtk) throw new ErreurEcoleDirecte('École Directe n’a pas donné de jeton GTK.');
    return { 'X-GTK': gtk, Cookie: cookies.join('; ') };
  }

  async function tenterConnexion(identifiant, motDePasse, appareil) {
    const gtk = await jetonGtk();
    const corps = {
      identifiant: encodeURIComponent(identifiant),
      motdepasse: encodeURIComponent(motDePasse),
      isReLogin: false,
      uuid: '',
    };
    if (appareil) Object.assign(corps, { cn: appareil.cn, cv: appareil.cv, fa: [{ cn: appareil.cn, cv: appareil.cv }] });
    journal(appareil ? 'Connexion avec l’appareil de confiance' : 'Connexion');
    return poster('/login.awp', {}, corps, gtk);
  }

  // Renvoie { comptes, eleves, appareil }. `appareil` est la paire cn/cv à
  // garder pour les prochaines connexions (éventuellement renouvelée).
  // `repondre({ question, propositions })` renvoie la proposition choisie.
  async function connecter({ identifiant, motDePasse, appareil = null, repondre }) {
    jeton = null;
    jetonDoubleAuth = null;
    let r;
    if (appareil?.cn && appareil?.cv) {
      r = await tenterConnexion(identifiant, motDePasse, appareil);
      if (r.code === CODES.OK) return resultat(r, appareil);
      exiger(r, [CODES.DOUBLE_AUTH]);
      journal('Appareil de confiance refusé : nouvelle question de sécurité');
      jeton = null;
      jetonDoubleAuth = null;
    }
    r = await tenterConnexion(identifiant, motDePasse, null);
    if (r.code === CODES.OK) return resultat(r, null);
    exiger(r, [CODES.DOUBLE_AUTH]);
    if (typeof repondre !== 'function') throw new ErreurEcoleDirecte('École Directe demande la question de sécurité.', CODES.DOUBLE_AUTH);

    const qcm = exiger(await poster('/connexion/doubleauth.awp', { verbe: 'get' }, {}));
    const question = decoderBase64(qcm.data?.question);
    const propositions = (qcm.data?.propositions ?? []).map(decoderBase64);
    const choix = await repondre({ question, propositions });
    if (!propositions.includes(choix)) throw new ErreurEcoleDirecte('Réponse absente des propositions : connexion abandonnée.');

    const verdict = exiger(await poster('/connexion/doubleauth.awp', { verbe: 'post' }, { choix: encoderBase64(choix) }));
    if (!verdict.data?.cn || !verdict.data?.cv) throw new ErreurEcoleDirecte('Réponse à la question de sécurité refusée.');
    const nouvelAppareil = { cn: verdict.data.cn, cv: verdict.data.cv };
    return resultat(exiger(await tenterConnexion(identifiant, motDePasse, nouvelAppareil)), nouvelAppareil);
  }

  function resultat(r, appareil) {
    exiger(r);
    const comptes = r.data?.accounts ?? [];
    return { comptes, eleves: elevesDesComptes(comptes), appareil };
  }

  async function lire(chemin, corps = {}) {
    if (!jeton) throw new ErreurEcoleDirecte('Pas connecté à École Directe.');
    const r = exiger(await poster(chemin, { verbe: 'get' }, corps), [CODES.OK, CODES.SANS_DONNEES]);
    return r.code === CODES.SANS_DONNEES ? null : r.data;
  }

  return {
    connecter,
    // Cours datés entre deux jours inclus (AAAA-MM-JJ) : liste brute.
    emploiDuTemps: async (eleve, du, au) => (await lire(`/E/${verifierId(eleve)}/emploidutemps.awp`, { dateDebut: verifierDate(du), dateFin: verifierDate(au), avecTrous: false })) ?? [],
    // Devoirs à venir : { 'AAAA-MM-JJ': [{ idDevoir, matiere, effectue, … }] }.
    devoirsAVenir: async (eleve) => (await lire(`/Eleves/${verifierId(eleve)}/cahierdetexte.awp`)) ?? {},
    // Détail d'un jour : { date, matieres: [{ id, matiere, aFaire: { contenu (base64), … } }] }.
    cahierDuJour: async (eleve, date) => (await lire(`/Eleves/${verifierId(eleve)}/cahierdetexte/${verifierDate(date)}.awp`)) ?? { date, matieres: [] },
    get connecte() { return Boolean(jeton); },
  };
}
