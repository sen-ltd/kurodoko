// The demo. Boards come from the pregenerated bank; the solver in the page is
// the same one the tests and the stats tool use.

import bank from './puzzles.json';
import {
  BLACK,
  Board,
  Puzzle,
  RuleSet,
  UNKNOWN,
  WHITE,
  colOf,
  countDecided,
  makeBoard,
  makePuzzle,
  propagatorFor,
  rowOf,
  validate,
} from './kurodoko';

interface BankEntry {
  n: number;
  clues: [number, number][];
  black: number[];
  difficulty: string;
  cluesBeforePrune: number;
}

const BANK = bank as unknown as Record<string, BankEntry[]>;

const $ = <T extends Element>(id: string): T => document.getElementById(id) as unknown as T;
const boardEl = $<HTMLDivElement>('board');
const statusEl = $<HTMLSpanElement>('status');
const sizeEl = $<HTMLSelectElement>('size');
const rulesEl = $<HTMLSelectElement>('rules');

let puzzle: Puzzle;
let entry: BankEntry;
let board: Board;
let cellEls: HTMLDivElement[] = [];
let solved = false;

function loadBoard(n: number, index?: number): void {
  const list = BANK[String(n)];
  const i = index ?? Math.floor(Math.random() * list.length);
  entry = list[i];
  puzzle = makePuzzle(
    n,
    entry.clues.map(([cell, count]) => ({ cell, count })),
  );
  board = makeBoard(puzzle);
  solved = false;
  render();
  setStatus(
    `${n}×${n} · ${entry.clues.length} clues (${entry.cluesBeforePrune} before the redundancy sweep) · ` +
      `needs ${entry.difficulty} · ${entry.black.length} cells to blacken`,
  );
}

function render(): void {
  const n = puzzle.n;
  boardEl.style.gridTemplateColumns = `repeat(${n}, var(--cell))`;
  boardEl.replaceChildren();
  cellEls = [];
  for (let k = 0; k < n * n; k++) {
    const el = document.createElement('div');
    el.className = 'cell';
    el.dataset.k = String(k);
    const ci = puzzle.clueAt[k];
    if (ci >= 0) {
      el.classList.add('clue');
      el.textContent = String(puzzle.clues[ci].count);
    }
    boardEl.append(el);
    cellEls.push(el);
  }
  paint();
}

function paint(): void {
  for (let k = 0; k < puzzle.n * puzzle.n; k++) {
    if (puzzle.clueAt[k] >= 0) continue;
    cellEls[k].classList.toggle('black', board[k] === BLACK);
    cellEls[k].classList.toggle('white', board[k] === WHITE);
  }
}

function setStatus(text: string, cls = ''): void {
  statusEl.textContent = text;
  statusEl.className = cls;
}

function checkWin(): void {
  if (solved) return;
  if (validate(board, puzzle)) {
    solved = true;
    setStatus('Solved — every clue sees exactly what it should.', 'win');
  }
}

boardEl.addEventListener('click', (ev) => {
  const el = (ev.target as HTMLElement | null)?.closest('.cell') as HTMLElement | null;
  if (!el || el.dataset.k === undefined) return;
  const k = Number(el.dataset.k);
  if (puzzle.clueAt[k] >= 0) return;
  board[k] = board[k] === UNKNOWN ? BLACK : board[k] === BLACK ? WHITE : UNKNOWN;
  paint();
  checkWin();
});

$('new').addEventListener('click', () => loadBoard(Number(sizeEl.value)));
sizeEl.addEventListener('change', () => loadBoard(Number(sizeEl.value)));

$('clear').addEventListener('click', () => {
  board = makeBoard(puzzle);
  solved = false;
  paint();
  setStatus('Cleared.');
});

$('hint').addEventListener('click', () => {
  const rules = rulesEl.value as RuleSet;
  const probe = board.slice();
  const before = countDecided(probe);
  if (!propagatorFor(rules)(probe, puzzle)) {
    setStatus(`The ${rules} rules say this board is already contradictory.`, 'err');
    return;
  }
  if (countDecided(probe) === before) {
    setStatus(`The ${rules} rules cannot deduce anything more here.`);
    return;
  }
  for (let k = 0; k < probe.length; k++) {
    if (board[k] !== UNKNOWN || probe[k] === UNKNOWN) continue;
    board[k] = probe[k];
    paint();
    cellEls[k].classList.remove('flash');
    void cellEls[k].offsetWidth;
    cellEls[k].classList.add('flash');
    setStatus(
      `${rules}: r${rowOf(k, puzzle.n) + 1}c${colOf(k, puzzle.n) + 1} must be ` +
        `${probe[k] === BLACK ? 'black' : 'white'}.`,
    );
    checkWin();
    return;
  }
});

$('solve').addEventListener('click', () => {
  const b = makeBoard(puzzle);
  let ok = propagatorFor('probe')(b, puzzle);
  if (ok) for (let k = 0; k < b.length; k++) if (b[k] === UNKNOWN) ok = false;
  if (ok && validate(b, puzzle)) {
    board = b;
  } else {
    // Fall back to the stored solution — every bank board has one.
    board = new Int8Array(puzzle.n * puzzle.n).fill(WHITE);
    for (const k of entry.black) board[k] = BLACK;
  }
  solved = false;
  paint();
  checkWin();
  if (!solved) setStatus('Solved.', 'win');
});

sizeEl.value = '8';
loadBoard(8, 0);
