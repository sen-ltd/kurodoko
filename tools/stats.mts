// Every number quoted in the README, the demo page and the articles. All of it
// measured. Run with: npm run stats
//
// Sections:
//   1. how big a clue's domain is — the four-integer lifting, in numbers
//   2. rule-set reach, on boards generated with NO uniqueness filter
//   3. what each propagator is worth (ablation)
//   4. the redundancy sweep
//   5. the connectivity rewrite: Tarjan vs the blunt flood fill
//   6. the shipped banks

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import {
  BLACK,
  DIRS,
  RULE_SETS,
  UNKNOWN,
  WHITE,
  compositions,
  countDecided,
  makeBoard,
  makePuzzle,
  mulberry32,
  neighbours,
  propagateAdjacency,
  propagateConnectivity,
  propagateCounts,
  propagateRays,
  propagatorFor,
  ray,
} from '../src/kurodoko';
import { generate, randomShading } from '../src/generate';

const pct = (a: number, b: number): string => `${Math.round((a / b) * 100)}%`;
const rng = mulberry32(20260805);

console.log('== 1. the four-integer lifting, sized ==');
for (const n of [6, 8, 10]) {
  const N = 30;
  let domains = 0;
  let clues = 0;
  let biggest = 0;
  for (let i = 0; i < N; i++) {
    const g = generate(n, rng, { mode: 'any', level: 'probe' });
    for (const clue of g.puzzle.clues) {
      const caps = DIRS.map((d) => ray(clue.cell, d, n).length);
      const size = compositions(clue.count - 1, caps).length;
      domains += size;
      biggest = Math.max(biggest, size);
      clues++;
    }
  }
  const cellSpace = 2 ** (n * n);
  console.log(
    `  ${n}x${n}: mean clue domain ${(domains / clues).toFixed(1)} compositions ` +
      `(largest ${biggest}); the raw cell space is 2^${n * n} ~ ${cellSpace.toExponential(1)}`,
  );
}

console.log('\n== 2. rule-set reach on boards with NO uniqueness filter ==');
console.log('   (same clue count as the shipped banks, but never filtered for');
console.log('    solvability, so the last column is not circular)');
const REALISTIC_CLUES: Record<number, number> = { 6: 6, 8: 11, 10: 15 };
for (const n of [6, 8]) {
  const N = n === 6 ? 40 : 25;
  const decided: Record<string, number> = {};
  const finished: Record<string, number> = {};
  for (const rs of RULE_SETS) {
    decided[rs] = 0;
    finished[rs] = 0;
  }
  let free = 0;
  for (let i = 0; i < N; i++) {
    const g = generate(n, rng, { mode: 'any', level: 'probe', seedClues: REALISTIC_CLUES[n] });
    free += n * n - g.puzzle.clues.length;
    for (const rs of RULE_SETS) {
      const b = makeBoard(g.puzzle);
      if (!propagatorFor(rs)(b, g.puzzle)) continue;
      decided[rs] += countDecided(b) - g.puzzle.clues.length;
      let all = true;
      for (let k = 0; k < b.length; k++) if (b[k] === UNKNOWN) all = false;
      if (all) finished[rs]++;
    }
  }
  console.log(
    `  ${n}x${n} (N=${N}): ` +
      RULE_SETS.map((rs) => `${rs} ${pct(decided[rs], free)}/${pct(finished[rs], N)}`).join('  '),
  );
}

console.log('\n== 3. ablation: drop one propagator from the strongest fixpoint ==');
{
  const N = 30;
  const boards = Array.from({ length: N }, () => generate(6, rng, { level: 'probe' }));
  const drops = [
    ['nothing', [propagateAdjacency, propagateCounts, propagateRays, propagateConnectivity]],
    ['adjacency', [propagateCounts, propagateRays, propagateConnectivity]],
    ['plain counting', [propagateAdjacency, propagateRays, propagateConnectivity]],
    ['the ray lifting', [propagateAdjacency, propagateCounts, propagateConnectivity]],
    ['connectivity', [propagateAdjacency, propagateCounts, propagateRays]],
  ] as const;
  for (const [name, steps] of drops) {
    let decided = 0;
    let free = 0;
    for (const g of boards) {
      const b = makeBoard(g.puzzle);
      for (let round = 0; round < 60; round++) {
        const before = countDecided(b);
        let ok = true;
        for (const s of steps) if (!s(b, g.puzzle)) ok = false;
        if (!ok || countDecided(b) === before) break;
      }
      decided += countDecided(b) - g.puzzle.clues.length;
      free += 36 - g.puzzle.clues.length;
    }
    console.log(`  drop ${name.padEnd(16)}: ${pct(decided, free)} of free cells decided`);
  }
}

console.log('\n== 3b. does connectivity earn its place inside singleton consistency? ==');
{
  const N = 25;
  const boards = Array.from({ length: N }, () => generate(6, rng, { level: 'probe' }));
  let withConn = 0;
  let withoutConn = 0;
  let free = 0;
  let finishedWith = 0;
  let finishedWithout = 0;
  const run = (g: (typeof boards)[number], steps: typeof propagateAdjacency[]): number => {
    // singleton consistency over the given fixpoint
    const fix = (bb: Int8Array): boolean => {
      for (;;) {
        const before = countDecided(bb);
        for (const s2 of steps) if (!s2(bb, g.puzzle)) return false;
        if (countDecided(bb) === before) return true;
      }
    };
    const b = makeBoard(g.puzzle);
    if (!fix(b)) return -1;
    for (;;) {
      let changed = false;
      for (let k = 0; k < b.length; k++) {
        if (b[k] !== UNKNOWN) continue;
        const t1 = b.slice();
        t1[k] = WHITE;
        const okW = fix(t1);
        const t2 = b.slice();
        t2[k] = BLACK;
        const okB = fix(t2);
        if (!okW && !okB) return -1;
        if (!okW || !okB) {
          b[k] = okW ? WHITE : BLACK;
          if (!fix(b)) return -1;
          changed = true;
        }
      }
      if (!changed) break;
    }
    return countDecided(b) - g.puzzle.clues.length;
  };
  for (const g of boards) {
    free += 36 - g.puzzle.clues.length;
    const a = run(g, [propagateAdjacency, propagateCounts, propagateRays, propagateConnectivity]);
    const b2 = run(g, [propagateAdjacency, propagateCounts, propagateRays]);
    withConn += Math.max(a, 0);
    withoutConn += Math.max(b2, 0);
    if (a === 36 - g.puzzle.clues.length) finishedWith++;
    if (b2 === 36 - g.puzzle.clues.length) finishedWithout++;
  }
  console.log(
    `  probe with connectivity:    ${pct(withConn, free)} of free cells, ${finishedWith}/${N} boards finished`,
  );
  console.log(
    `  probe without connectivity: ${pct(withoutConn, free)} of free cells, ${finishedWithout}/${N} boards finished`,
  );
}

console.log('\n== 4. the redundancy sweep ==');
for (const n of [6, 8, 10]) {
  const N = n === 10 ? 8 : 15;
  let before = 0;
  let after = 0;
  for (let i = 0; i < N; i++) {
    const g = generate(n, rng, { level: 'probe' });
    before += g.cluesBeforePrune;
    after += g.puzzle.clues.length;
  }
  console.log(
    `  ${n}x${n} (N=${N}): ${(before / N).toFixed(1)} clues after the walk -> ` +
      `${(after / N).toFixed(1)} after the sweep (${pct(before - after, before)} removed)`,
  );
}

console.log('\n== 5. connectivity: one Tarjan pass vs blanking each cell in turn ==');
{
  // The blunt version, kept here only to time it and to prove the rewrite
  // decides the same cells.
  const blunt = (b: Int8Array, n: number): Set<number> => {
    const total = n * n;
    const reach = (start: number, blocked: number): Uint8Array => {
      const seen = new Uint8Array(total);
      if (start < 0) return seen;
      const stack = [start];
      seen[start] = 1;
      while (stack.length) {
        const k = stack.pop() as number;
        for (const m of neighbours(k, n)) {
          if (seen[m] || m === blocked || b[m] === BLACK) continue;
          seen[m] = 1;
          stack.push(m);
        }
      }
      return seen;
    };
    const whites: number[] = [];
    for (let k = 0; k < total; k++) if (b[k] === WHITE) whites.push(k);
    const out = new Set<number>();
    if (!whites.length) return out;
    for (let k = 0; k < total; k++) {
      if (b[k] !== UNKNOWN) continue;
      const without = reach(whites[0], k);
      if (whites.some((w) => w !== k && !without[w])) out.add(k);
    }
    return out;
  };

  for (const n of [6, 10]) {
    const boards: Int8Array[] = [];
    for (let i = 0; i < 200; i++) {
      const s = randomShading(n, rng, 0.18);
      if (!s) continue;
      const b = s.slice();
      for (let k = 0; k < n * n; k++) if (b[k] === WHITE && rng() < 0.5) b[k] = UNKNOWN;
      boards.push(b);
    }
    let mismatches = 0;
    const p = makePuzzle(n, []);

    const t0 = Date.now();
    for (const b of boards) blunt(b, n);
    const bluntMs = Date.now() - t0;

    const t1 = Date.now();
    for (const b of boards) {
      const got = b.slice();
      propagateConnectivity(got, p);
    }
    const fastMs = Date.now() - t1;

    for (const b of boards) {
      const expected = blunt(b, n);
      const got = b.slice();
      if (!propagateConnectivity(got, p)) continue;
      const written = new Set<number>();
      for (let k = 0; k < n * n; k++) if (b[k] === UNKNOWN && got[k] === WHITE) written.add(k);
      if (written.size !== expected.size || [...written].some((k) => !expected.has(k))) {
        mismatches++;
      }
    }
    console.log(
      `  ${n}x${n} over ${boards.length} partial boards: blunt ${bluntMs}ms, Tarjan ${fastMs}ms ` +
        `(${(bluntMs / Math.max(fastMs, 1)).toFixed(1)}x), disagreements ${mismatches}`,
    );
  }
}

console.log('\n== 6. the shipped banks ==');
{
  const here = dirname(fileURLToPath(import.meta.url));
  const bank = JSON.parse(readFileSync(join(here, '../src/puzzles.json'), 'utf8'));
  for (const size of Object.keys(bank)) {
    const list = bank[size];
    const clues = list.map((e: { clues: unknown[] }) => e.clues.length);
    const black = list.map((e: { black: unknown[] }) => e.black.length);
    const pre = list.map((e: { cluesBeforePrune: number }) => e.cluesBeforePrune);
    const diffs: Record<string, number> = {};
    for (const e of list) diffs[e.difficulty] = (diffs[e.difficulty] ?? 0) + 1;
    const avg = (xs: number[]) => (xs.reduce((a, b) => a + b, 0) / xs.length).toFixed(1);
    console.log(
      `  ${size}x${size} (${list.length} boards): clues ${Math.min(...clues)}-${Math.max(...clues)} ` +
        `(mean ${avg(clues)}, from ${avg(pre)} before the sweep), black ${Math.min(...black)}-${Math.max(...black)} ` +
        `(${pct(+avg(black), +size * +size)} of the board), difficulty ${JSON.stringify(diffs)}`,
    );
  }
}
