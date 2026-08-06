// Kurodoko, also sold as Kuromasu and 黒マスはどこだ.
//
// Shade some cells black. A numbered cell is always white, and its number is
// the count of white cells it can *see* — itself, plus the unbroken runs of
// white running away from it in all four directions, each run stopping at the
// first black cell or the edge of the board. No two black cells touch
// orthogonally, and all the white cells form one connected group.
//
// The interesting move is that the natural variable is not the cell. A clue
// with number k says
//
//     1 + up + right + down + left == k
//
// where each term is a run length with a hard geometric cap. Four bounded
// integers summing to a constant is a shape a solver already knows what to do
// with, and it is where nearly all of this puzzle's deductive power lives.

export type Dir = 0 | 1 | 2 | 3;
export const UP: Dir = 0;
export const RIGHT: Dir = 1;
export const DOWN: Dir = 2;
export const LEFT: Dir = 3;
export const DIRS: Dir[] = [UP, RIGHT, DOWN, LEFT];

export const UNKNOWN = 0;
export const WHITE = 1;
export const BLACK = 2;

export interface Clue {
  cell: number;
  /** how many white cells this one can see, itself included */
  count: number;
}

export interface Puzzle {
  n: number;
  clues: Clue[];
  /** cell -> index into clues, or -1 */
  clueAt: Int32Array;
}

/** Per cell: UNKNOWN | WHITE | BLACK. */
export type Board = Int8Array;

export type RuleSet = 'cells' | 'rays' | 'connect' | 'probe';
export const RULE_SETS: RuleSet[] = ['cells', 'rays', 'connect', 'probe'];

// ---------------------------------------------------------------------------
// geometry
// ---------------------------------------------------------------------------

export const rowOf = (k: number, n: number): number => (k / n) | 0;
export const colOf = (k: number, n: number): number => k % n;

export function step(k: number, dir: Dir, n: number): number {
  const r = rowOf(k, n);
  const c = colOf(k, n);
  if (dir === UP) return r === 0 ? -1 : k - n;
  if (dir === DOWN) return r === n - 1 ? -1 : k + n;
  if (dir === LEFT) return c === 0 ? -1 : k - 1;
  return c === n - 1 ? -1 : k + 1;
}

/** Every cell from k in direction dir, exclusive of k, out to the edge. */
export function ray(k: number, dir: Dir, n: number): number[] {
  const out: number[] = [];
  let cur = step(k, dir, n);
  while (cur >= 0) {
    out.push(cur);
    cur = step(cur, dir, n);
  }
  return out;
}

export function neighbours(k: number, n: number): number[] {
  const out: number[] = [];
  for (const d of DIRS) {
    const m = step(k, d, n);
    if (m >= 0) out.push(m);
  }
  return out;
}

/**
 * The largest number any clue on an n×n board can carry: a full row plus a
 * full column, counting the clue itself once. Reached only when the clue's
 * entire row and column are white.
 */
export const maxClue = (n: number): number => 2 * n - 1;

// ---------------------------------------------------------------------------
// puzzle construction
// ---------------------------------------------------------------------------

export function makePuzzle(n: number, clues: Clue[]): Puzzle {
  const clueAt = new Int32Array(n * n).fill(-1);
  clues.forEach((c, i) => {
    clueAt[c.cell] = i;
  });
  return { n, clues, clueAt };
}

/** A fresh board: clue cells are white from the start, nothing else is known. */
export function makeBoard(p: Puzzle): Board {
  const b = new Int8Array(p.n * p.n).fill(UNKNOWN);
  for (const c of p.clues) b[c.cell] = WHITE;
  return b;
}

export function countDecided(b: Board): number {
  let d = 0;
  for (let k = 0; k < b.length; k++) if (b[k] !== UNKNOWN) d++;
  return d;
}

// ---------------------------------------------------------------------------
// the ray view
// ---------------------------------------------------------------------------

export interface RayBounds {
  min: number;
  max: number;
}

/**
 * How far the white run from `k` in direction `dir` could reach, given what is
 * already decided. `min` is what is already proven white; `max` stops at the
 * first proven black.
 */
export function rayBounds(b: Board, k: number, dir: Dir, n: number): RayBounds {
  let min = 0;
  let max = 0;
  let counting = true;
  for (const m of ray(k, dir, n)) {
    if (b[m] === BLACK) break;
    max++;
    if (counting && b[m] === WHITE) min++;
    else counting = false;
  }
  return { min, max };
}

// ---------------------------------------------------------------------------
// propagators
//
// Every one is sound: it only ever writes a value that holds in every solution
// consistent with the board it was handed. That is what makes "finished
// without search" a uniqueness certificate.
// ---------------------------------------------------------------------------

function setCell(b: Board, k: number, v: number): boolean {
  if (b[k] === v) return true;
  if (b[k] !== UNKNOWN) return false;
  b[k] = v;
  return true;
}

/** No two black cells touch orthogonally. */
export function propagateAdjacency(b: Board, p: Puzzle): boolean {
  const { n } = p;
  for (let k = 0; k < b.length; k++) {
    if (b[k] !== BLACK) continue;
    for (const m of neighbours(k, n)) {
      if (b[m] === BLACK) return false;
      if (b[m] === UNKNOWN && !setCell(b, m, WHITE)) return false;
    }
  }
  return true;
}

/**
 * The weakest reading of a clue: count what is certainly visible and what
 * could possibly be visible, and object if k falls outside. No cell ever gets
 * written from this alone unless the two bounds meet.
 */
export function propagateCounts(b: Board, p: Puzzle): boolean {
  const { n } = p;
  for (const clue of p.clues) {
    let lo = 1;
    let hi = 1;
    for (const d of DIRS) {
      const { min, max } = rayBounds(b, clue.cell, d, n);
      lo += min;
      hi += max;
    }
    if (clue.count < lo || clue.count > hi) return false;
    if (lo === clue.count) {
      // Everything still open is out of reach: cap each ray where it stands.
      for (const d of DIRS) {
        const { min } = rayBounds(b, clue.cell, d, n);
        const cells = ray(clue.cell, d, n);
        if (min < cells.length && !setCell(b, cells[min], BLACK)) return false;
      }
    }
    if (hi === clue.count) {
      // Every cell that could be seen must be seen.
      for (const d of DIRS) {
        for (const m of ray(clue.cell, d, n)) {
          if (b[m] === BLACK) break;
          if (!setCell(b, m, WHITE)) return false;
        }
      }
    }
  }
  return true;
}

/**
 * The lifting. Treat each clue as four bounded integers summing to k-1 and run
 * ordinary interval propagation on them: a direction's run can be no shorter
 * than the total minus what the other three could contribute at their most
 * generous, and no longer than the total minus what they must contribute at
 * their meanest.
 *
 * Tightening a single direction to [lo, hi] pays out twice over: the first
 * `lo` cells of that ray are white, and if `hi` stops short of the board edge
 * the cell just past `hi` is black.
 */
export function propagateRays(b: Board, p: Puzzle): boolean {
  const { n } = p;
  for (const clue of p.clues) {
    const target = clue.count - 1;
    const bounds = DIRS.map((d) => rayBounds(b, clue.cell, d, n));
    let sumMin = 0;
    let sumMax = 0;
    for (const r of bounds) {
      sumMin += r.min;
      sumMax += r.max;
    }
    if (target < sumMin || target > sumMax) return false;

    for (let i = 0; i < DIRS.length; i++) {
      const d = DIRS[i];
      const othersMax = sumMax - bounds[i].max;
      const othersMin = sumMin - bounds[i].min;
      const lo = Math.max(bounds[i].min, target - othersMax);
      const hi = Math.min(bounds[i].max, target - othersMin);
      if (lo > hi) return false;

      const cells = ray(clue.cell, d, n);
      // The run is at least `lo` long, so its first `lo` cells are white.
      for (let j = 0; j < lo; j++) if (!setCell(b, cells[j], WHITE)) return false;
      // The run is at most `hi` long — but that alone says nothing about
      // cells[hi]. "At most hi" only forbids *all* of cells[0..hi] being
      // white; if the run already stops short, cells[hi] sits beyond the
      // stopping cell and is free. Writing it black regardless is the kind of
      // plausible-looking unsound step the cross-check exists to catch. It is
      // only forced once the whole prefix is known white, which pins the run
      // at exactly hi.
      if (hi < cells.length) {
        let prefixAllWhite = true;
        for (let j = 0; j < hi; j++) if (b[cells[j]] !== WHITE) prefixAllWhite = false;
        if (prefixAllWhite && !setCell(b, cells[hi], BLACK)) return false;
      }
    }
  }
  return true;
}

/**
 * All the white cells form one connected group, which is a property of the
 * whole board and gets its own global propagator.
 *
 *   - every cell already known white must sit in one component of the graph of
 *     cells that are not known black
 *   - a still-open cell whose blackening would strand some white cell is white
 */
export function propagateConnectivity(b: Board, p: Puzzle): boolean {
  const { n } = p;
  const total = n * n;

  const reachFrom = (start: number, blocked: number): Uint8Array => {
    const seen = new Uint8Array(total);
    if (start < 0) return seen;
    const stack = [start];
    seen[start] = 1;
    while (stack.length) {
      const k = stack.pop() as number;
      for (const m of neighbours(k, n)) {
        if (seen[m] || m === blocked) continue;
        if (b[m] === BLACK) continue;
        seen[m] = 1;
        stack.push(m);
      }
    }
    return seen;
  };

  let anchor = -1;
  let whiteTotal = 0;
  for (let k = 0; k < total; k++) {
    if (b[k] === WHITE) {
      whiteTotal++;
      if (anchor < 0) anchor = k;
    }
  }
  if (anchor < 0) return true;

  const seen = reachFrom(anchor, -1);
  for (let k = 0; k < total; k++) if (b[k] === WHITE && !seen[k]) return false;

  // Which still-open cells would strand a white cell if they were blackened?
  //
  // The obvious way to answer that is to blank each candidate in turn and redo
  // the flood fill, which is O(cells) per candidate and O(cells^2) per pass —
  // and this propagator sits inside singleton consistency, so that factor gets
  // cubed and a 10x10 board stops finishing. One Tarjan pass answers it for
  // every cell at once: an articulation point of the not-black graph separates
  // whites exactly when some child subtree holds a white cell and at least one
  // white cell lies outside it.
  const disc = new Int32Array(total).fill(-1);
  const low = new Int32Array(total);
  const whitesBelow = new Int32Array(total);
  const parent = new Int32Array(total).fill(-2);
  const mustBeWhite = new Uint8Array(total);
  let timer = 0;

  // Iterative DFS: the recursive form blows the stack on a 10x10 snake.
  const stack: [number, number][] = [[anchor, 0]];
  disc[anchor] = low[anchor] = timer++;
  whitesBelow[anchor] = b[anchor] === WHITE ? 1 : 0;
  parent[anchor] = -1;
  let rootChildren = 0;

  while (stack.length) {
    const frame = stack[stack.length - 1];
    const [k, idx] = frame;
    const nbrs = neighbours(k, n);
    if (idx < nbrs.length) {
      frame[1]++;
      const m = nbrs[idx];
      if (b[m] === BLACK || m === parent[k]) continue;
      if (disc[m] === -1) {
        parent[m] = k;
        disc[m] = low[m] = timer++;
        whitesBelow[m] = b[m] === WHITE ? 1 : 0;
        if (k === anchor) rootChildren++;
        stack.push([m, 0]);
      } else {
        if (disc[m] < low[k]) low[k] = disc[m];
      }
    } else {
      stack.pop();
      const p = parent[k];
      if (p >= 0) {
        if (low[k] < low[p]) low[p] = low[k];
        whitesBelow[p] += whitesBelow[k];
        // p is an articulation point separating this subtree from the rest.
        if (low[k] >= disc[p] && whitesBelow[k] > 0) {
          const outside = whiteTotal - whitesBelow[k] - (b[p] === WHITE ? 1 : 0);
          if (outside > 0) mustBeWhite[p] = 1;
        }
      }
    }
  }
  // The DFS root separates whites only when it has more than one child holding
  // them, which the child bookkeeping above already covers for non-roots.
  if (rootChildren > 1 && b[anchor] === UNKNOWN) mustBeWhite[anchor] = 1;

  for (let k = 0; k < total; k++) {
    if (b[k] !== UNKNOWN || !mustBeWhite[k]) continue;
    if (!setCell(b, k, WHITE)) return false;
  }

  return true;
}

// ---------------------------------------------------------------------------
// rule sets
// ---------------------------------------------------------------------------

export type Propagator = (b: Board, p: Puzzle) => boolean;

function fixpoint(b: Board, p: Puzzle, steps: Propagator[]): boolean {
  for (;;) {
    const before = countDecided(b);
    for (const s of steps) if (!s(b, p)) return false;
    if (countDecided(b) === before) return true;
  }
}

export function propagatorFor(rules: RuleSet): Propagator {
  const cells: Propagator[] = [propagateAdjacency, propagateCounts];
  if (rules === 'cells') return (b, p) => fixpoint(b, p, cells);
  const rays = [...cells, propagateRays];
  if (rules === 'rays') return (b, p) => fixpoint(b, p, rays);
  const connect = [...rays, propagateConnectivity];
  if (rules === 'connect') return (b, p) => fixpoint(b, p, connect);
  return (b, p) => probe(b, p, connect);
}

/** Singleton consistency: assume a cell, propagate, watch the board die. */
function probe(b: Board, p: Puzzle, steps: Propagator[]): boolean {
  if (!fixpoint(b, p, steps)) return false;
  for (;;) {
    let changed = false;
    for (let k = 0; k < b.length; k++) {
      if (b[k] !== UNKNOWN) continue;
      const t1 = b.slice();
      t1[k] = WHITE;
      const whiteOk = fixpoint(t1, p, steps);
      const t2 = b.slice();
      t2[k] = BLACK;
      const blackOk = fixpoint(t2, p, steps);
      if (!whiteOk && !blackOk) return false;
      if (!whiteOk || !blackOk) {
        b[k] = whiteOk ? WHITE : BLACK;
        if (!fixpoint(b, p, steps)) return false;
        changed = true;
      }
    }
    if (!changed) return true;
  }
}

// ---------------------------------------------------------------------------
// validation — shares nothing with the propagators
// ---------------------------------------------------------------------------

export function validate(b: Board, p: Puzzle): boolean {
  const { n } = p;
  const total = n * n;

  for (let k = 0; k < total; k++) if (b[k] === UNKNOWN) return false;
  for (const clue of p.clues) if (b[clue.cell] !== WHITE) return false;

  for (let k = 0; k < total; k++) {
    if (b[k] !== BLACK) continue;
    for (const m of neighbours(k, n)) if (b[m] === BLACK) return false;
  }

  for (const clue of p.clues) {
    let seen = 1;
    for (const d of DIRS) {
      for (const m of ray(clue.cell, d, n)) {
        if (b[m] === BLACK) break;
        seen++;
      }
    }
    if (seen !== clue.count) return false;
  }

  let anchor = -1;
  let whites = 0;
  for (let k = 0; k < total; k++) {
    if (b[k] !== WHITE) continue;
    whites++;
    if (anchor < 0) anchor = k;
  }
  if (anchor < 0) return false;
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
  return reached === whites;
}

// ---------------------------------------------------------------------------
// brute force, twice, from opposite ends
//
// Counter A walks the *cells* in row-major order. Counter B walks the *clues*,
// choosing each one's four ray lengths from the compositions of k-1 and
// painting the consequences. They share the geometry helpers and nothing else.
// ---------------------------------------------------------------------------

/** Counter A: assign cells, prune, validate. */
export function countByCells(p: Puzzle, cap = 100000): number {
  const { n } = p;
  const total = n * n;
  const b = new Int8Array(total).fill(UNKNOWN);
  for (const c of p.clues) b[c.cell] = WHITE;
  let found = 0;

  const stillPossible = (): boolean => {
    for (const clue of p.clues) {
      let lo = 1;
      let hi = 1;
      for (const d of DIRS) {
        const { min, max } = rayBounds(b, clue.cell, d, n);
        lo += min;
        hi += max;
      }
      if (clue.count < lo || clue.count > hi) return false;
    }
    return true;
  };

  const rec = (k: number): void => {
    if (found >= cap) return;
    if (k === total) {
      if (validate(b, p)) found++;
      return;
    }
    if (b[k] !== UNKNOWN) {
      rec(k + 1);
      return;
    }
    for (const v of [WHITE, BLACK]) {
      if (v === BLACK) {
        let clash = false;
        for (const m of neighbours(k, n)) if (b[m] === BLACK) clash = true;
        if (clash) continue;
      }
      b[k] = v;
      if (stillPossible()) rec(k + 1);
      b[k] = UNKNOWN;
      if (found >= cap) return;
    }
  };

  rec(0);
  return found;
}

/** All the ways to write `total` as four ordered parts within the caps. */
export function compositions(total: number, caps: number[]): number[][] {
  const out: number[][] = [];
  const cur: number[] = [];
  const rec = (i: number, left: number): void => {
    if (i === caps.length) {
      if (left === 0) out.push(cur.slice());
      return;
    }
    const hi = Math.min(caps[i], left);
    for (let v = 0; v <= hi; v++) {
      cur.push(v);
      rec(i + 1, left - v);
      cur.pop();
    }
  };
  rec(0, total);
  return out;
}

/** Counter B: choose each clue's four ray lengths, then paint and check. */
export function countByRays(p: Puzzle, cap = 100000): number {
  const { n } = p;
  const total = n * n;
  const empty = new Int8Array(total).fill(UNKNOWN);
  for (const c of p.clues) empty[c.cell] = WHITE;

  const options = p.clues.map((clue) =>
    compositions(
      clue.count - 1,
      DIRS.map((d) => ray(clue.cell, d, n).length),
    ),
  );

  let found = 0;

  const rec = (i: number, b: Int8Array): void => {
    if (found >= cap) return;
    if (i === p.clues.length) {
      // The clues fixed some cells; the rest are free. Fill them by search on
      // the leftovers only, which is a much smaller space than counter A's.
      const free: number[] = [];
      for (let k = 0; k < total; k++) if (b[k] === UNKNOWN) free.push(k);
      const fill = (j: number): void => {
        if (found >= cap) return;
        if (j === free.length) {
          if (validate(b, p)) found++;
          return;
        }
        for (const v of [WHITE, BLACK]) {
          b[free[j]] = v;
          fill(j + 1);
          b[free[j]] = UNKNOWN;
          if (found >= cap) return;
        }
      };
      fill(0);
      return;
    }
    const clue = p.clues[i];
    for (const parts of options[i]) {
      const next = b.slice();
      let ok = true;
      for (let di = 0; di < DIRS.length && ok; di++) {
        const cells = ray(clue.cell, DIRS[di], n);
        for (let j = 0; j < parts[di]; j++) {
          if (next[cells[j]] === BLACK) ok = false;
          else next[cells[j]] = WHITE;
        }
        if (ok && parts[di] < cells.length) {
          const stop = cells[parts[di]];
          if (next[stop] === WHITE) ok = false;
          else next[stop] = BLACK;
        }
      }
      if (ok) rec(i + 1, next);
      if (found >= cap) return;
    }
  };

  rec(0, empty);
  return found;
}

/** Propagation plus search. Fast enough for the generator's inner loop. */
export function countWithRules(p: Puzzle, rules: RuleSet = 'connect', cap = 8): number {
  const prop = propagatorFor(rules);
  let found = 0;

  const rec = (b: Board): void => {
    if (found >= cap) return;
    const t = b.slice();
    if (!prop(t, p)) return;
    let pick = -1;
    for (let k = 0; k < t.length; k++) {
      if (t[k] === UNKNOWN) {
        pick = k;
        break;
      }
    }
    if (pick < 0) {
      if (validate(t, p)) found++;
      return;
    }
    for (const v of [WHITE, BLACK]) {
      const next = t.slice();
      next[pick] = v;
      rec(next);
      if (found >= cap) return;
    }
  };

  rec(makeBoard(p));
  return found;
}

/**
 * One solution that differs from `intended`, or null if there is none.
 *
 * Uses the strongest rule set on purpose. Proving that *no* rival exists is
 * the expensive direction, and a weaker propagator leaves cells open that the
 * search then has to branch on — which is exponential on a 10x10. Singleton
 * consistency costs more per node and pays for itself many times over.
 */
export function findRival(p: Puzzle, intended: Board): Board | null {
  const prop = propagatorFor('probe');
  let result: Board | null = null;

  const rec = (b: Board): void => {
    if (result) return;
    const t = b.slice();
    if (!prop(t, p)) return;
    let pick = -1;
    for (let k = 0; k < t.length; k++) {
      if (t[k] === UNKNOWN) {
        pick = k;
        break;
      }
    }
    if (pick < 0) {
      if (!validate(t, p)) return;
      for (let k = 0; k < t.length; k++) {
        if (t[k] !== intended[k]) {
          result = t;
          return;
        }
      }
      return;
    }
    for (const v of [WHITE, BLACK]) {
      const next = t.slice();
      next[pick] = v;
      rec(next);
      if (result) return;
    }
  };

  rec(makeBoard(p));
  return result;
}

// ---------------------------------------------------------------------------
// rng
// ---------------------------------------------------------------------------

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function shuffle<T>(xs: T[], rng: () => number): T[] {
  const out = xs.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}
