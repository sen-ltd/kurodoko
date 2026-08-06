import { describe, expect, it } from 'vitest';
import {
  BLACK,
  DOWN,
  LEFT,
  RIGHT,
  RULE_SETS,
  UNKNOWN,
  UP,
  WHITE,
  compositions,
  countByCells,
  countByRays,
  countDecided,
  countWithRules,
  findRival,
  makeBoard,
  makePuzzle,
  maxClue,
  mulberry32,
  neighbours,
  propagateAdjacency,
  propagateConnectivity,
  propagateCounts,
  propagateRays,
  propagatorFor,
  ray,
  rayBounds,
  step,
  validate,
} from './kurodoko';
import { clueValueAt, difficultyOf, generate, randomShading } from './generate';

describe('geometry', () => {
  it('steps and stops at the edges', () => {
    expect(step(0, RIGHT, 4)).toBe(1);
    expect(step(0, LEFT, 4)).toBe(-1);
    expect(step(0, UP, 4)).toBe(-1);
    expect(step(15, DOWN, 4)).toBe(-1);
  });

  it('rays run to the board edge', () => {
    expect(ray(0, RIGHT, 4)).toEqual([1, 2, 3]);
    expect(ray(5, UP, 4)).toEqual([1]);
    expect(ray(5, DOWN, 4)).toEqual([9, 13]);
    expect(ray(3, RIGHT, 4)).toEqual([]);
  });

  it('caps the largest legal clue at a full row plus a full column', () => {
    expect(maxClue(6)).toBe(11);
    // A board with no black cells at all: the centre clue sees its whole row
    // and column, counting itself once.
    const n = 5;
    const b = new Int8Array(n * n).fill(WHITE);
    expect(clueValueAt(b, 12, n)).toBe(maxClue(n));
  });
});

describe('ray bounds', () => {
  it('separates what is proven white from what is merely possible', () => {
    const n = 5;
    const b = new Int8Array(n * n).fill(UNKNOWN);
    // row 0: clue at 0, cell 1 white, cell 2 unknown, cell 3 black
    b[1] = WHITE;
    b[3] = BLACK;
    expect(rayBounds(b, 0, RIGHT, n)).toEqual({ min: 1, max: 2 });
  });

  it('stops counting at the first gap, not the first black', () => {
    const n = 5;
    const b = new Int8Array(n * n).fill(UNKNOWN);
    b[1] = UNKNOWN;
    b[2] = WHITE;
    expect(rayBounds(b, 0, RIGHT, n)).toEqual({ min: 0, max: 4 });
  });
});

describe('compositions', () => {
  it('enumerates the ways a clue can split its count across four rays', () => {
    expect(compositions(2, [2, 2, 0, 0])).toEqual([
      [0, 2, 0, 0],
      [1, 1, 0, 0],
      [2, 0, 0, 0],
    ]);
  });

  it('respects every cap', () => {
    for (const parts of compositions(5, [3, 1, 4, 2])) {
      expect(parts.reduce((a, b) => a + b, 0)).toBe(5);
      expect(parts[0]).toBeLessThanOrEqual(3);
      expect(parts[1]).toBeLessThanOrEqual(1);
      expect(parts[2]).toBeLessThanOrEqual(4);
      expect(parts[3]).toBeLessThanOrEqual(2);
    }
  });

  it('has no compositions when the total exceeds the caps', () => {
    expect(compositions(9, [2, 2, 2, 2])).toEqual([]);
  });
});

describe('propagators are sound', () => {
  // Soundness is the property the whole "finished without search = unique"
  // argument rests on: run on a real puzzle, a propagator must never write a
  // value that disagrees with the real solution.
  //
  // This suite is not decoration. It caught a genuinely wrong rule: from "this
  // ray is at most `hi` long" it looked obvious that cells[hi] must be black,
  // but the run can stop short, leaving cells[hi] beyond the stopping cell and
  // completely free.
  it('never contradicts the intended solution', () => {
    const r = mulberry32(11);
    for (let i = 0; i < 12; i++) {
      const g = generate(6, r, { level: 'probe' });
      for (const rules of RULE_SETS) {
        const b = makeBoard(g.puzzle);
        expect(propagatorFor(rules)(b, g.puzzle)).toBe(true);
        for (let k = 0; k < b.length; k++) {
          if (b[k] === UNKNOWN) continue;
          expect(b[k]).toBe(g.solution[k]);
        }
      }
    }
  });

  it('each individual propagator accepts the finished solution', () => {
    const r = mulberry32(13);
    const g = generate(6, r, { level: 'probe' });
    for (const prop of [
      propagateAdjacency,
      propagateCounts,
      propagateRays,
      propagateConnectivity,
    ]) {
      const b = g.solution.slice();
      expect(prop(b, g.puzzle)).toBe(true);
      expect([...b]).toEqual([...g.solution]);
    }
  });

  it('gets monotonically stronger along the rule sets', () => {
    const r = mulberry32(17);
    for (let i = 0; i < 8; i++) {
      const g = generate(6, r, { level: 'probe' });
      let previous = -1;
      for (const rules of RULE_SETS) {
        const b = makeBoard(g.puzzle);
        propagatorFor(rules)(b, g.puzzle);
        expect(countDecided(b)).toBeGreaterThanOrEqual(previous);
        previous = countDecided(b);
      }
    }
  });

  it('refuses a board where a clue cannot possibly be satisfied', () => {
    // A clue asking to see more cells than the board can offer.
    const p = makePuzzle(4, [{ cell: 0, count: 16 }]);
    const b = makeBoard(p);
    expect(propagateCounts(b, p)).toBe(false);
  });
});

describe('the connectivity propagator', () => {
  // propagateConnectivity was rewritten from "blank each candidate and redo
  // the flood fill" into a single Tarjan pass, because the blunt version is
  // O(cells^2) per call and sits inside singleton consistency, where that
  // factor gets cubed. The rewrite is only worth having if it decides exactly
  // the same cells, so check it against the definition on random boards.
  const bluntly = (b: Int8Array, n: number): Set<number> => {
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
    if (whites.length === 0) return out;
    for (let k = 0; k < total; k++) {
      if (b[k] !== UNKNOWN) continue;
      const without = reach(whites[0], k);
      if (whites.some((w) => w !== k && !without[w])) out.add(k);
    }
    return out;
  };

  it('decides exactly the cells the definition says it should', () => {
    const r = mulberry32(97);
    let checked = 0;
    let sawForcedCell = false;
    for (let trial = 0; trial < 60; trial++) {
      const n = 6;
      const b = new Int8Array(n * n).fill(UNKNOWN);
      // A random partial board: some black, some white, the rest open.
      for (let k = 0; k < n * n; k++) {
        const t = r();
        if (t < 0.15) {
          let clash = false;
          for (const m of neighbours(k, n)) if (b[m] === BLACK) clash = true;
          if (!clash) b[k] = BLACK;
        } else if (t < 0.5) b[k] = WHITE;
      }
      const expected = bluntly(b, n);
      const got = b.slice();
      const p = makePuzzle(n, []);
      const ok = propagateConnectivity(got, p);
      // Skip boards the propagator rejects outright — the blunt reference
      // has nothing to say about those.
      if (!ok) continue;
      checked++;
      if (expected.size > 0) sawForcedCell = true;
      const written = new Set<number>();
      for (let k = 0; k < n * n; k++) if (b[k] === UNKNOWN && got[k] === WHITE) written.add(k);
      expect([...written].sort((x, y) => x - y)).toEqual([...expected].sort((x, y) => x - y));
    }
    // Guard against the comparison silently testing nothing.
    expect(checked).toBeGreaterThan(20);
    expect(sawForcedCell).toBe(true);
  });
});

describe('validate is the referee', () => {
  it('accepts the intended solution', () => {
    const r = mulberry32(23);
    for (let i = 0; i < 8; i++) {
      const g = generate(6, r, { level: 'probe' });
      expect(validate(g.solution, g.puzzle)).toBe(true);
    }
  });

  it('rejects two black cells that touch', () => {
    const r = mulberry32(29);
    const g = generate(6, r, { level: 'probe' });
    const b = g.solution.slice();
    outer: for (let k = 0; k < 36; k++) {
      if (b[k] !== BLACK) continue;
      for (const m of neighbours(k, 6)) {
        if (b[m] === WHITE && g.puzzle.clueAt[m] < 0) {
          b[m] = BLACK;
          break outer;
        }
      }
    }
    expect(validate(b, g.puzzle)).toBe(false);
  });

  it('rejects a wrong clue count', () => {
    const r = mulberry32(31);
    const g = generate(6, r, { level: 'probe' });
    const broken = makePuzzle(
      6,
      g.puzzle.clues.map((c, i) => (i === 0 ? { ...c, count: c.count + 1 } : c)),
    );
    expect(validate(g.solution, broken)).toBe(false);
  });

  it('rejects white cells split into two groups', () => {
    // A 3x3 whose middle row is black would disconnect top from bottom — and
    // is illegal for the adjacency rule too, so build the split with a corner.
    const n = 3;
    const b = new Int8Array(n * n).fill(WHITE);
    b[1] = BLACK;
    b[3] = BLACK;
    const p = makePuzzle(n, [{ cell: 0, count: 1 }]);
    expect(validate(b, p)).toBe(false);
  });

  it('rejects a black clue cell', () => {
    const r = mulberry32(37);
    const g = generate(6, r, { level: 'probe' });
    const b = g.solution.slice();
    b[g.puzzle.clues[0].cell] = BLACK;
    expect(validate(b, g.puzzle)).toBe(false);
  });
});

describe('counter agreement', () => {
  // Two brute forces from opposite ends: one walks the cells in row-major
  // order, the other walks the clues choosing each one's four ray lengths.
  // A third runs propagation plus search. All three must agree.
  it('all three agree on generated 6x6 boards', () => {
    const r = mulberry32(41);
    for (let i = 0; i < 8; i++) {
      const g = generate(6, r, { level: 'probe' });
      const a = countByCells(g.puzzle, 200);
      const b = countByRays(g.puzzle, 200);
      const c = countWithRules(g.puzzle, 'connect', 200);
      expect(a).toBe(1);
      expect(b).toBe(a);
      expect(c).toBe(a);
    }
  });

  it('agree on loose boards too, where the count is not 1', () => {
    const r = mulberry32(43);
    let sawLoose = false;
    for (let i = 0; i < 8; i++) {
      const g = generate(5, r, { mode: 'any', level: 'probe', seedClues: 1 });
      const a = countByCells(g.puzzle, 80);
      const b = countByRays(g.puzzle, 80);
      expect(b).toBe(a);
      expect(a).toBeGreaterThan(0);
      if (a > 1) sawLoose = true;
    }
    expect(sawLoose).toBe(true);
  });
});

describe('generation', () => {
  it('produces boards with exactly one solution', () => {
    const r = mulberry32(47);
    for (let i = 0; i < 8; i++) {
      const g = generate(6, r, { level: 'probe' });
      expect(findRival(g.puzzle, g.solution)).toBeNull();
    }
  });

  it('only ever puts a clue on a cell the solution paints white', () => {
    // This is the property that makes the whole pipeline monotone: adding a
    // clue cannot change the solution, so the walk can only ever remove
    // rivals and is guaranteed to terminate.
    const r = mulberry32(53);
    for (let i = 0; i < 8; i++) {
      const g = generate(6, r, { level: 'probe' });
      for (const clue of g.puzzle.clues) {
        expect(g.solution[clue.cell]).toBe(WHITE);
        expect(clue.count).toBe(clueValueAt(g.solution, clue.cell, 6));
      }
    }
  });

  it('the redundancy sweep actually removes clues', () => {
    const r = mulberry32(59);
    let removed = 0;
    for (let i = 0; i < 8; i++) {
      const g = generate(8, r, { level: 'probe' });
      expect(g.puzzle.clues.length).toBeLessThanOrEqual(g.cluesBeforePrune);
      removed += g.cluesBeforePrune - g.puzzle.clues.length;
    }
    expect(removed).toBeGreaterThan(0);
  });

  it('leaves no clue that could be dropped for free', () => {
    // Minimality, checked directly: drop any one clue and the board must stop
    // being solvable at its own difficulty.
    const r = mulberry32(61);
    const g = generate(6, r, { level: 'probe' });
    for (const victim of g.puzzle.clues) {
      const kept = g.puzzle.clues.filter((c) => c.cell !== victim.cell);
      const trial = makePuzzle(6, kept);
      expect(difficultyOf(trial)).toBeNull();
    }
  });

  it('shades a legal board: black cells apart, white in one piece', () => {
    const r = mulberry32(67);
    for (let i = 0; i < 10; i++) {
      const b = randomShading(7, r, 0.22);
      expect(b).not.toBeNull();
      const p = makePuzzle(7, []);
      // validate needs a clue-free puzzle to check only the structural rules
      expect(validate(b!, p)).toBe(true);
    }
  });

  it('scales to 8x8 and 10x10', () => {
    const r = mulberry32(71);
    for (const n of [8, 10]) {
      const g = generate(n, r, { level: 'probe' });
      expect(validate(g.solution, g.puzzle)).toBe(true);
      expect(g.puzzle.clues.length).toBeGreaterThan(0);
      expect(g.blackCells).toBeGreaterThan(0);
    }
  });
});

describe('rng', () => {
  it('is deterministic for a seed', () => {
    const a = mulberry32(5);
    const b = mulberry32(5);
    for (let i = 0; i < 20; i++) expect(a()).toBe(b());
  });
});
