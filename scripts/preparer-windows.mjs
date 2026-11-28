// Prépare une version Windows portable du prototype dans dist/windows,
// depuis Linux ou WSL : télécharge Electron pour Windows et y copie l'application.
// Aucune installation : on lance dist/windows/Sablio-prototype.exe.
// L'exécutable d'Electron prend l'icône et le nom de Sablio (resedit, sans
// Wine) : Explorateur, épingle de la barre des tâches, Gestionnaire des tâches.

import { downloadArtifact } from '@electron/get';
import * as ResEdit from 'resedit';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const racine = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const paquet = JSON.parse(fs.readFileSync(path.join(racine, 'package.json'), 'utf8'));
const version = paquet.devDependencies.electron;
const destination = path.join(racine, 'dist', 'windows');

const archive = await downloadArtifact({ version, artifactName: 'electron', platform: 'win32', arch: 'x64' });
fs.rmSync(destination, { recursive: true, force: true });
fs.mkdirSync(destination, { recursive: true });
execFileSync('unzip', ['-q', archive, '-d', destination]);
const exe = path.join(destination, 'Sablio-prototype.exe');
fs.renameSync(path.join(destination, 'electron.exe'), exe);
habiller(exe);

const app = path.join(destination, 'resources', 'app');
fs.mkdirSync(app, { recursive: true });
fs.cpSync(path.join(racine, 'src'), path.join(app, 'src'), { recursive: true });
fs.copyFileSync(path.join(racine, 'package.json'), path.join(app, 'package.json'));

console.log(`Electron ${version} pour Windows prêt dans ${destination}`);

// Icône (groupe 1 d'electron.exe, langue 1033) et informations de version.
// Modifier l'exécutable invalide la signature d'Electron (GitHub) : on la
// retire, l'exécutable est donc non signé, comme le reste de la version Windows.
function habiller(fichier) {
  const binaire = ResEdit.NtExecutable.from(fs.readFileSync(fichier), { ignoreCert: true });
  const ressources = ResEdit.NtExecutableResource.from(binaire);
  const icone = ResEdit.Data.IconFile.from(fs.readFileSync(path.join(racine, 'src', 'icones', 'sablio.ico')));
  const [groupe] = ResEdit.Resource.IconGroupEntry.fromEntries(ressources.entries);
  ResEdit.Resource.IconGroupEntry.replaceIconsForResource(ressources.entries, groupe.id, groupe.lang, icone.icons.map((x) => x.data));

  const [infos] = ResEdit.Resource.VersionInfo.fromEntries(ressources.entries);
  const [langue] = infos.getAvailableLanguages();
  const [majeur, mineur, correctif] = paquet.version.split('.').map(Number);
  infos.removeAllStringValues(langue, false);
  infos.setStringValues(langue, {
    FileDescription: 'Sablio',
    ProductName: 'Sablio',
    CompanyName: 'Sablio',
    FileVersion: paquet.version,
    ProductVersion: paquet.version,
    InternalName: 'Sablio-prototype.exe',
    OriginalFilename: 'Sablio-prototype.exe',
    LegalCopyright: `Sablio ; Electron ${version}, licence MIT (voir LICENSE)`,
  });
  infos.setFileVersion(majeur, mineur, correctif, 0, langue.lang);
  infos.setProductVersion(majeur, mineur, correctif, 0, langue.lang);
  infos.outputToResourceEntries(ressources.entries);
  ressources.outputResource(binaire);
  fs.writeFileSync(fichier, Buffer.from(binaire.generate()));
}
