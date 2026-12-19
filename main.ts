// THERMAL THIEF entrypoint: hands the static game, its screenshots and the
// judge dossier to the grader. Node 22, standard library only, no network.
// The dossier itself is built by the kit's vendored builder, unmodified.
import { cpSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-game.ts';

const repoRoot = dirname(fileURLToPath(import.meta.url));
const outputDir = resolve(process.env.MAKEFUN_OUTPUT_DIR || '/output');

// This bounty's dossier caps: 1.5 MiB of text, at most 4 screenshots of at
// most 256 KiB each (the first by name is the cover).
const DOSSIER_CAPS = {
  text_max_bytes: 1572864,
  screenshots: { max: 4, max_bytes: 262144 },
};

function copyTreeIntoOutput(name: string): void {
  const from = join(repoRoot, name);
  if (!existsSync(from)) throw new Error('missing ' + name + '/ in the entry repository');
  cpSync(from, join(outputDir, name), { recursive: true });
}

function main(): void {
  mkdirSync(outputDir, { recursive: true });
  copyTreeIntoOutput('game');
  copyTreeIntoOutput('screenshots');
  const dossier = buildDossier(repoRoot, DOSSIER_CAPS);
  writeFileSync(join(outputDir, 'dossier.bin'), dossier);
  console.log('thermal-thief: game/ + screenshots/ copied, dossier ' + dossier.length + ' bytes');
}

main();
