// The entry program: copy game/ and screenshots/ into the output directory, then write the dossier
// the bounty's scorer checks. Node 22+ runs this file directly, no build and no install.

import { cpSync, mkdirSync, existsSync, writeFileSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { buildDossier } from './vendor/makefun-game.ts';

const here = import.meta.dirname;
const out = resolve(process.env.MAKEFUN_OUTPUT_DIR ?? '/output');

// The caps the bounty's gate.json names. Only text_max_bytes shapes the dossier's bytes; the rest
// are limits the scorer refuses on, and passing them here makes this program fail where it would.
const CAPS = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

for (const dir of ['game', 'screenshots']) {
  const from = join(here, dir);
  if (!existsSync(from)) throw new Error(`main.ts: ${dir}/ is missing from the repository`);
  const to = join(out, dir);
  rmSync(to, { recursive: true, force: true });
  mkdirSync(to, { recursive: true });
  cpSync(from, to, { recursive: true });
}

const dossier = buildDossier(out, CAPS);
mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'dossier.json'), dossier);

console.log(`wrote ${join(out, 'dossier.json')} (${dossier.length} bytes)`);
