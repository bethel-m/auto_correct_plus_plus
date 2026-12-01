// Copies the Hunspell English dictionary into public/ so the browser can fetch it.
import { copyFileSync, mkdirSync, existsSync } from 'node:fs';

const src = 'node_modules/dictionary-en';
if (!existsSync(src)) process.exit(0); // first install pass, before deps land
mkdirSync('public/dict', { recursive: true });
copyFileSync(`${src}/index.aff`, 'public/dict/en.aff');
copyFileSync(`${src}/index.dic`, 'public/dict/en.dic');
