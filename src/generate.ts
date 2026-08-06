// Generating a Kurodoko board, and why it is so much gentler than the last
// puzzle in this series.
//
// In Yajilin a clue cell is *off* the loop, so adding a clue moves a cell out
// of the solution and changes it. Here a clue cell is simply a white cell that
// carries a number — and it was white already. **Adding a clue does not change
// the solution at all.** It only ever removes rivals.
//
// That single property makes the whole pipeline monotone: paint a valid board
// first, then keep adding clues until nothing else solves it. Termination is
// free, because in the worst case every white cell becomes a clue and the
// board is pinned by construction. Then run the process backwards and drop
// every clue that turns out not to be pulling its weight.

import {
  BLACK,
  Board,
  Clue,
  DIRS,
  Puzzle,
  RULE_SETS,
  RuleSet,
  UNKNOWN,
  WHITE,
  findRival,
  makeBoard,
  makePuzzle,
  neighbours,
  propagatorFor,
  ray,
  shuffle,
  validate,
} from './kurodoko';

export interface Generated {
  puzzle: Puzzle;
  solution: Board;
  /** weakest rule set that decides every cell with no search */
  difficulty: RuleSet;
  attempts: number;
  blackCells: number;
  /** clues before the redundancy sweep */
  cluesBeforePrune: number;
}

/**
 * A random legal shading: black cells never touch, and the white cells they
 * leave behind stay in one piece. Grown one cell at a time, rejecting any
 * placement that would break either rule, which is cheap because both are
 * checkable on the spot.
 */
export function randomShading(n: number, rng: () => number, density: number): Board | null {
  const total = n * n;
  const b = new Int8Array(total).fill(WHITE);
  const want = Math.round(total * density);
  let placed = 0;

  const whiteStaysConnected = (candidate: number): boolean => {
    b[candidate] = BLACK;
    let anchor = -1;
    let whites = 0;
    for (let k = 0; k < total; k++) {
      if (b[k] !== WHITE) continue;
      whites++;
      if (anchor < 0) anchor = k;
    }
    let ok = false;
    if (anchor >= 0) {
      const seen = new Uint8Array(total);
      const stack = [anchor];
      seen[anchor] = 1;
      let reached = 1;
      while (stack.length) {
        const k = stack.pop() as number;
        for (const m of neighbours(k, n)) {
          if (seen[m] || b[m] !== WHITE) continue;
          seen[m] = 1;
          reached++;
          stack.push(m);
        }
      }
      ok = reached === whites;
    }
    b[candidate] = WHITE;
    return ok;
  };

  for (const k of shuffle(
    Array.from({ length: total }, (_, i) => i),
    rng,
  )) {
    if (placed >= want) break;
    let clash = false;
    for (const m of neighbours(k, n)) if (b[m] === BLACK) clash = true;
    if (clash) continue;
    if (!whiteStaysConnected(k)) continue;
    b[k] = BLACK;
    placed++;
  }

  return placed > 0 ? b : null;
}

/** What a clue at this cell would have to say about the finished board. */
export function clueValueAt(b: Board, cell: number, n: number): number {
  let seen = 1;
  for (const d of DIRS) {
    for (const m of ray(cell, d, n)) {
      if (b[m] === BLACK) break;
      seen++;
    }
  }
  return seen;
}

export function decidesEveryCell(p: Puzzle, rules: RuleSet): boolean {
  const b = makeBoard(p);
  if (!propagatorFor(rules)(b, p)) return false;
  for (let k = 0; k < b.length; k++) if (b[k] === UNKNOWN) return false;
  return true;
}

export function difficultyOf(p: Puzzle): RuleSet | null {
  for (const rs of RULE_SETS) if (decidesEveryCell(p, rs)) return rs;
  return null;
}

export interface GenerateOptions {
  level?: RuleSet;
  /** share of the board that should end up black */
  density?: number;
  maxAttempts?: number;
  /** skip the uniqueness work — used to measure rule sets without circularity */
  mode?: 'unique' | 'any';
  /** how many clues to seed before the counterexample walk starts */
  seedClues?: number;
}

export function generate(n: number, rng: () => number, opts: GenerateOptions = {}): Generated {
  const level = opts.level ?? 'connect';
  const density = opts.density ?? 0.22;
  const maxAttempts = opts.maxAttempts ?? 200;
  const mode = opts.mode ?? 'unique';

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const solution = randomShading(n, rng, density);
    if (!solution) continue;

    const whiteCells: number[] = [];
    for (let k = 0; k < n * n; k++) if (solution[k] === WHITE) whiteCells.push(k);
    if (whiteCells.length < 4) continue;

    const seed = opts.seedClues ?? Math.max(2, Math.round(whiteCells.length * 0.08));
    let clueCells = shuffle(whiteCells, rng).slice(0, seed);

    const build = (): Puzzle =>
      makePuzzle(
        n,
        clueCells.map<Clue>((cell) => ({ cell, count: clueValueAt(solution, cell, n) })),
      );

    if (mode === 'any') {
      const p = build();
      if (!validate(solution, p)) continue;
      const difficulty = difficultyOf(p);
      return {
        puzzle: p,
        solution,
        difficulty: difficulty ?? 'probe',
        attempts: attempt,
        blackCells: n * n - whiteCells.length,
        cluesBeforePrune: clueCells.length,
      };
    }

    // --- the counterexample walk -------------------------------------------
    //
    // Every clue we add is placed on a cell the intended solution already
    // paints white, so the intended solution survives untouched. Prefer a cell
    // where the rival disagrees *and* our answer is white: putting a clue
    // there kills that rival outright, since a clue cell can never be black.
    let pinned = false;
    for (let guard = 0; guard <= whiteCells.length; guard++) {
      const p = build();
      if (!validate(solution, p)) break;
      const rival = findRival(p, solution);
      if (!rival) {
        pinned = true;
        break;
      }
      const taken = new Set(clueCells);
      const direct = whiteCells.filter((k) => !taken.has(k) && rival[k] !== WHITE);
      const nearby = whiteCells.filter(
        (k) => !taken.has(k) && neighbours(k, n).some((m) => rival[m] !== solution[m]),
      );
      const pool = direct.length ? direct : nearby.length ? nearby : whiteCells.filter((k) => !taken.has(k));
      if (pool.length === 0) break;
      clueCells = [...clueCells, shuffle(pool, rng)[0]];
    }
    if (!pinned) continue;

    // Unique is not the same as *solvable by propagation*. A board can have
    // exactly one solution that no sound rule set can reach without guessing,
    // and shipping those would leave the demo's hint button with nothing to
    // say. Keep feeding it clues until the requested rule set can finish it.
    const solvableAt = (cells: number[]): RuleSet | null => {
      const trial = makePuzzle(
        n,
        cells.map<Clue>((cell) => ({ cell, count: clueValueAt(solution, cell, n) })),
      );
      const d = difficultyOf(trial);
      return d && RULE_SETS.indexOf(d) <= RULE_SETS.indexOf(level) ? d : null;
    };

    while (!solvableAt(clueCells)) {
      const taken = new Set(clueCells);
      const rest = whiteCells.filter((k) => !taken.has(k));
      if (rest.length === 0) break;
      clueCells = [...clueCells, shuffle(rest, rng)[0]];
    }
    if (!solvableAt(clueCells)) continue;

    const cluesBeforePrune = clueCells.length;

    // --- the redundancy sweep ----------------------------------------------
    //
    // Run the walk backwards: a clue only earns its place if taking it away
    // costs the board something. The test is "can the rule set still finish
    // it", which is strictly stronger than uniqueness — a rule set that
    // decides every cell has also *proved* the board unique, because every
    // propagator here is sound. Order is shuffled so the surviving set is not
    // biased towards whichever clue happened to be added first.
    for (const victim of shuffle(clueCells, rng)) {
      const kept = clueCells.filter((k) => k !== victim);
      if (kept.length === 0) continue;
      if (solvableAt(kept)) clueCells = kept;
    }

    const p = build();
    if (!validate(solution, p)) continue;
    const difficulty = difficultyOf(p);
    if (!difficulty || RULE_SETS.indexOf(difficulty) > RULE_SETS.indexOf(level)) continue;

    return {
      puzzle: p,
      solution,
      difficulty,
      attempts: attempt,
      blackCells: n * n - whiteCells.length,
      cluesBeforePrune,
    };
  }

  throw new Error(`generate: gave up after ${maxAttempts} attempts at n=${n}`);
}

export function puzzleToJSON(p: Puzzle): { n: number; clues: [number, number][] } {
  return { n: p.n, clues: p.clues.map((c) => [c.cell, c.count]) };
}

export function puzzleFromJSON(data: { n: number; clues: [number, number][] }): Puzzle {
  return makePuzzle(
    data.n,
    data.clues.map(([cell, count]) => ({ cell, count })),
  );
}
