// Pregenerate the puzzle bank the demo ships with.
//
//   npm run generate            # default: 16 boards each of 6, 8, 10
//   npm run generate -- 8 4     # 4 boards of size 8

import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { BLACK, mulberry32 } from '../src/kurodoko';
import { generate, puzzleToJSON } from '../src/generate';

const args = process.argv.slice(2).map(Number).filter((x) => !Number.isNaN(x));
const plan: [number, number][] =
  args.length >= 2 ? [[args[0], args[1]]] : [[6, 16], [8, 16], [10, 16]];

interface BankEntry {
  n: number;
  clues: [number, number][];
  black: number[];
  difficulty: string;
  cluesBeforePrune: number;
}

const bank: Record<string, BankEntry[]> = {};
const rng = mulberry32(20260805);

for (const [size, want] of plan) {
  const list: BankEntry[] = [];
  while (list.length < want) {
    const t0 = Date.now();
    const g = generate(size, rng, { level: 'probe' });
    const black: number[] = [];
    for (let k = 0; k < size * size; k++) if (g.solution[k] === BLACK) black.push(k);
    list.push({ ...puzzleToJSON(g.puzzle), black, difficulty: g.difficulty, cluesBeforePrune: g.cluesBeforePrune });
    console.log(
      `${size}x${size} #${list.length}/${want}: ${Date.now() - t0}ms, ` +
        `${g.puzzle.clues.length} clues (pre-prune ${g.cluesBeforePrune}), ${black.length} black, ${g.difficulty}`,
    );
  }
  bank[String(size)] = list;
}

const out = join(dirname(fileURLToPath(import.meta.url)), '../src/puzzles.json');
writeFileSync(out, JSON.stringify(bank));
console.log(`wrote ${out}`);
