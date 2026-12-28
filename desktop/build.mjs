// Makes the Windows installer and the portable .exe in release/. Run it with: npm run package
import { build as bundle } from 'esbuild';
import { build as buildPage } from 'vite';
import { build as buildInstallers, Platform } from 'electron-builder';
import fs from 'node:fs';
import path from 'node:path';

const root = path.join(import.meta.dirname, '..');
process.chdir(root);
const stage = path.join(root, 'build', 'app');
const { version } = JSON.parse(fs.readFileSync('package.json', 'utf8'));
const electronVersion = JSON.parse(fs.readFileSync('node_modules/electron/package.json', 'utf8')).version;

fs.rmSync(stage, { recursive: true, force: true });
fs.mkdirSync(path.join(stage, 'desktop'), { recursive: true });
for (const file of ['main.mjs', 'preload.cjs']) fs.copyFileSync(`desktop/${file}`, path.join(stage, 'desktop', file));
fs.writeFileSync(
  path.join(stage, 'package.json'),
  JSON.stringify({
    name: 'docpar-studio',
    productName: 'AIS-DocPar Studio',
    description: 'AIS-DocPar Studio',
    author: 'AIS',
    version,
    type: 'module',
    main: 'desktop/main.mjs',
  })
);

await Promise.all([
  buildPage({ logLevel: 'warn', build: { outDir: path.join(stage, 'dist') } }),
  bundle({
    entryPoints: ['server.ts'],
    outfile: path.join(stage, 'server.mjs'),
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node22',
    external: ['vite'], // only used while developing
    banner: { js: "import { createRequire as __createRequire } from 'node:module'; const require = __createRequire(import.meta.url);" },
    logLevel: 'warning',
  }),
]);

await buildInstallers({
  targets: Platform.WINDOWS.createTarget(['nsis', 'portable']),
  publish: 'never',
  config: {
    appId: 'com.docpar.studio', // unchanged by the new name, so the installer replaces older versions
    productName: 'AIS-DocPar Studio',
    electronVersion,
    electronDist: 'node_modules/electron/dist',
    electronLanguages: ['en-US', 'ta'],
    directories: { app: stage, output: 'release', buildResources: 'desktop' },
    // Everything is bundled already. Without this, the project's whole node_modules folder is packed too.
    beforeBuild: async () => false,
    win: { icon: 'desktop/icon.ico' },
    nsis: {
      artifactName: 'AIS-DocPar Studio Setup ${version}.${ext}',
      installerSidebar: 'desktop/installerSidebar.bmp',
      uninstallerSidebar: 'desktop/installerSidebar.bmp',
      oneClick: false,
      perMachine: false,
      allowToChangeInstallationDirectory: true,
      createDesktopShortcut: true,
      deleteAppDataOnUninstall: false,
    },
    portable: { artifactName: 'AIS-DocPar Studio Portable ${version}.${ext}', splashImage: 'desktop/splash.bmp' },
  },
});
