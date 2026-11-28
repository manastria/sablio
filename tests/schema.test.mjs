// Migrations de la base : chaque version précédente doit arriver à la
// dernière sans perdre de données. SQLite de Node (node:sqlite), en mémoire.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { MIGRATIONS, SCHEMA, VERSION, etapesDeMigration } from '../src/schema.js';

function ouvrir(db) {
  db.exec(SCHEMA);
  const version = db.prepare('PRAGMA user_version').get().user_version;
  db.exec('BEGIN');
  for (const sql of etapesDeMigration(version)) db.exec(sql);
  db.exec('COMMIT');
}

const version = (db) => db.prepare('PRAGMA user_version').get().user_version;
const tables = (db) => db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all().map((x) => x.name);

test('chaque version a sa migration', () => {
  for (let v = 2; v <= VERSION; v++) assert.equal(typeof MIGRATIONS[v], 'string', `migration ${v}`);
});

test('une base neuve arrive à la dernière version avec toutes ses tables', () => {
  const db = new DatabaseSync(':memory:');
  ouvrir(db);
  assert.equal(version(db), VERSION);
  assert.deepEqual(tables(db), ['categorie', 'devoir', 'exception', 'periode', 'reglage', 'serie']);
});

test('une base de la version 1 garde ses devoirs cochés', () => {
  const db = new DatabaseSync(':memory:');
  db.exec(`${SCHEMA} PRAGMA user_version = 1;`);
  db.prepare("INSERT INTO devoir (id, matiere, texte, pour, fait, modifie_le) VALUES ('x', 'ma', 'Ancien', '2026-11-20', 1, 0)").run();
  ouvrir(db);
  assert.equal(version(db), VERSION);
  const d = db.prepare('SELECT texte, fait, serie, contenu FROM devoir').get();
  assert.equal(d.texte, 'Ancien');
  assert.equal(d.fait, 1);
  assert.equal(d.serie, null);
  assert.equal(d.contenu, null);
});

test('une base de la version 3 garde le rattachement de ses devoirs à leur cours', () => {
  const db = new DatabaseSync(':memory:');
  db.exec(`${SCHEMA} ${MIGRATIONS[2]} ${MIGRATIONS[3]} PRAGMA user_version = 3;`);
  db.prepare("INSERT INTO devoir (id, matiere, texte, pour, serie, date_origine, modifie_le) VALUES ('x', 'ma', 'Ex.', '2026-11-23', 's1-0855-ma', '2026-11-23', 0)").run();
  ouvrir(db);
  assert.deepEqual({ ...db.prepare('SELECT serie, date_origine FROM devoir').get() }, { serie: 's1-0855-ma', date_origine: '2026-11-23' });
});

test('une base de la version 8 garde ses devoirs ; un devoir importé ne peut exister qu’une fois', () => {
  const db = new DatabaseSync(':memory:');
  db.exec(`${SCHEMA} ${[2, 3, 4, 5, 6, 7, 8].map((v) => MIGRATIONS[v]).join(' ')} PRAGMA user_version = 8;`);
  db.prepare("INSERT INTO devoir (id, matiere, texte, pour, fait, modifie_le) VALUES ('x', 'an', 'Saisi à la main', '2026-11-26', 1, 0)").run();
  ouvrir(db);
  assert.equal(version(db), VERSION);
  assert.deepEqual({ ...db.prepare('SELECT texte, fait, controle, origine, origine_id FROM devoir').get() },
    { texte: 'Saisi à la main', fait: 1, controle: null, origine: null, origine_id: null });

  const importer = db.prepare("INSERT INTO devoir (id, matiere, texte, pour, modifie_le, origine, origine_id) VALUES (?, 'ma', 'Ex. 49', '2026-11-27', 0, ?, ?)");
  importer.run('ed-1', 'ecoledirecte', '1');
  assert.throws(() => importer.run('ed-1-bis', 'ecoledirecte', '1'), /UNIQUE/);
  importer.run('autre-1', 'pronote', '1');
  // Les devoirs saisis à la main n'ont pas d'identifiant d'origine : pas de conflit.
  db.prepare("INSERT INTO devoir (id, matiere, texte, pour, modifie_le) VALUES ('y', 'fr', 'Lire', '2026-11-27', 0)").run();
  assert.equal(db.prepare('SELECT count(*) AS n FROM devoir').get().n, 4);
});

test('une base de la version 9 : les devoirs reliés redeviennent ceux de l’élève, les importés seront réécrits', () => {
  const db = new DatabaseSync(':memory:');
  db.exec(`${SCHEMA} ${[2, 3, 4, 5, 6, 7, 8, 9].map((v) => MIGRATIONS[v]).join(' ')} PRAGMA user_version = 9;`);
  const inserer = db.prepare(`INSERT INTO devoir (id, matiere, texte, pour, fait, supprime, modifie_le, controle, origine, origine_id,
    origine_empreinte, copie_empreinte) VALUES (?, ?, ?, '2026-11-26', ?, ?, 0, ?, ?, ?, ?, ?)`);
  inserer.run('m1', 'an', 'workbook p. 12', 1, 0, 1, 'ecoledirecte', '7', 'abc', 'texte-garde');
  inserer.run('m2', 'fr', 'supprimé après avoir été relié', 0, 1, null, 'ecoledirecte', '8', 'abc', 'texte-garde');
  inserer.run('ed-9', 'ma', 'Ex. 49', 0, 0, 1, 'ecoledirecte', '9', 'abc', 'def');
  inserer.run('x', 'hg', 'Saisi à la main', 0, 0, null, null, null, null, null);
  ouvrir(db);
  assert.equal(version(db), VERSION);
  const lignes = Object.fromEntries(db.prepare('SELECT id, texte, fait, controle, origine, origine_id, origine_empreinte, note FROM devoir').all()
    .map((d) => [d.id, { ...d }]));
  // Relié : il redevient un devoir saisi à la main (texte et « fait » gardés).
  assert.deepEqual(lignes.m1, { id: 'm1', texte: 'workbook p. 12', fait: 1, controle: null, origine: null, origine_id: null, origine_empreinte: null, note: null });
  // Relié puis supprimé : il garde son lien, le devoir reçu ne revient pas.
  assert.equal(lignes.m2.origine_id, '8');
  // Importé : gardé, empreinte effacée pour être réécrit au prochain import.
  assert.deepEqual([lignes['ed-9'].origine_id, lignes['ed-9'].origine_empreinte, lignes['ed-9'].controle], ['9', null, 1]);
  assert.equal(lignes.x.texte, 'Saisi à la main');
  const colonnes = db.prepare("SELECT name FROM pragma_table_info('devoir')").all().map((x) => x.name);
  assert.ok(colonnes.includes('note'));
  assert.ok(!colonnes.includes('copie_empreinte'));
});

test('rouvrir une base à jour ne change rien', () => {
  const db = new DatabaseSync(':memory:');
  ouvrir(db);
  const avant = db.prepare("SELECT count(*) AS n FROM pragma_table_info('serie')").get().n;
  ouvrir(db);
  assert.equal(db.prepare("SELECT count(*) AS n FROM pragma_table_info('serie')").get().n, avant);
  assert.equal(version(db), VERSION);
});

test('une base plus récente que l’application est refusée', () => {
  assert.throws(() => etapesDeMigration(VERSION + 1), /plus récente/);
});
