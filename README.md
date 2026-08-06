# kurodoko

**Kurodoko** (also sold as Kuromasu and 黒マスはどこだ) with **four rule sets**
inside.

Blacken some cells. A numbered cell is always white, and its number is how many
white cells it can **see** — itself, plus the unbroken runs of white in all four
directions, each stopping at the first black cell or the edge. **No two black
cells touch**, and **all the white cells form one connected group**.

![Kurodoko](assets/screenshot.png)

**Live demo:** https://sen.ltd/portfolio/kurodoko/

## The variable is not the cell

A clue with number *k* says

```
1 + up + right + down + left == k
```

where each term is the length of an unbroken white run with a hard geometric
cap. Four bounded integers summing to a constant is a shape a solver already
knows what to do with — a direction's run is at least the total minus what the
other three could contribute at their most generous, and at most the total
minus what they must contribute at their meanest.

That lifting is where nearly all the deductive power lives. The clue's whole
domain is small enough to write down:

| board | mean compositions per clue | largest | raw cell space |
|---|---|---|---|
| 6×6 | 9.9 | 28 | 2⁠³⁶ ≈ 6.9e10 |
| 8×8 | 19.0 | 60 | 2⁠⁶⁴ ≈ 1.8e19 |
| 10×10 | 35.2 | 100 | 2⁠¹⁰⁰ ≈ 1.3e30 |

Measured on boards carrying the same number of clues as the shipped banks but
**never filtered for solvability** — so the last column is not circular:

| board | cells | rays | connect | probe |
|---|---|---|---|---|
| 6×6 cells decided | 8% | 25% | 25% | 74% |
| 8×8 cells decided | 8% | 34% | 35% | 86% |

Reading a clue on its own gets 8%. Lifting it to four integers gets 25–34%.

## The wrong rule that looked obviously right

Tightening a run to `[lo, hi]` seems to pay out twice: the first `lo` cells of
the ray must be white, and the cell at `hi` must be black. **The first half is
sound and the second is not.**

"At most `hi`" does not put a black cell at `hi`. The run may stop short — and
then the cell at `hi` sits beyond the stopping cell, outside the clue's view
entirely, and is completely free. The step is only justified once the whole
prefix is already known white, which pins the run at exactly `hi`.

That bug shipped into the first working version and produced boards that looked
fine. It was caught by two brute-force counters disagreeing with a third, and
removing it changed the difficulty labels of the entire bank.

## Where you measure a rule decides whether it looks useless

Drop one propagator from the strongest **fixpoint** and count again:

| dropped | free cells still decided |
|---|---|
| nothing | 35% |
| shaded-adjacency | 26% |
| plain per-clue counting | 35% (no change — the lifting subsumes it) |
| **the ray lifting** | **7%** |
| **connectivity** | **34% (no change worth the name)** |

On that evidence connectivity is dead weight. It is not. Measure the same rule
inside **singleton consistency**, where its job is to refute an assumption
rather than to decide a cell outright:

| | free cells decided | boards finished |
|---|---|---|
| probe **with** connectivity | 100% | **25/25** |
| probe **without** connectivity | 90% | **8/25** |

Same propagator, same boards. Judged on what it decides by itself it is worth
one percentage point; judged on what it kills when you hand it a wrong guess,
it is the difference between finishing 8 boards and finishing all 25.

## Adding a clue never changes the answer

A clue cell is just a white cell carrying a number, and it was white already.
So **adding a clue cannot change the solution** — it can only remove rivals.

That makes the whole pipeline monotone, and termination free: paint a legal
board, then keep adding clues until nothing else solves it, since in the worst
case every white cell becomes a clue and the board is pinned by construction.
Then run it backwards and drop every clue that turns out not to be pulling its
weight:

| board | clues after the walk | after the sweep | removed |
|---|---|---|---|
| 6×6 | 7.8 | 6.2 | 21% |
| 8×8 | 12.5 | 10.0 | 20% |
| 10×10 | 18.1 | 15.1 | 17% |

The test for keeping a clue is "can the rule set still finish the board",
which is strictly stronger than uniqueness — a rule set that decides every cell
has *proved* the board unique, because every propagator here is sound.

[Yajilin](https://github.com/sen-ltd/yajilin), the previous puzzle in this
series, has exactly the opposite character: there a clue cell sits *off* the
loop, so every clue you add changes the solution, and one whole half of the
puzzle — the routing — cannot be pinned by clues at all.

## One Tarjan pass instead of a flood fill per cell

The connectivity propagator asks which still-open cells would strand a white
cell if blackened. The obvious implementation blanks each candidate and redoes
the flood fill: O(cells²) per pass — and it sits inside singleton consistency,
so that factor gets cubed and a 10×10 board stops finishing at all.

One Tarjan pass answers it for every cell at once. An articulation point of the
not-black graph separates whites exactly when some child subtree holds a white
cell and at least one white cell lies outside it.

| board | blunt | Tarjan | speedup | disagreements |
|---|---|---|---|---|
| 6×6, 200 partial boards | 11ms | 2ms | 5.5× | 0 |
| 10×10, 200 partial boards | 52ms | 5ms | 10.4× | 0 |

The blunt version is kept in the test suite as the reference the fast one is
checked against.

## Soundness is cross-checked

Two brute-force counters enumerate **opposite halves** of the problem and share
no logic with the propagators:

1. **by cells** — walk the grid in row-major order, pruning on clue bounds
2. **by rays** — walk the clues, choosing each one's four ray lengths from the
   compositions of *k*−1, and paint the consequences

Plus a propagation-backed counter and an independent validator that re-derives
every rule from scratch. All of them must agree on solution counts, which is
how the unsound ray rule above was caught. 27 tests.

## Run it

```sh
npm install
npm run dev        # play at http://localhost:5173
npm test           # vitest, 27 tests
npm run generate   # regenerate the puzzle bank (src/puzzles.json)
npm run stats      # remeasure every number quoted above
```

No runtime dependencies. TypeScript everywhere. MIT.

<!-- sen-publish:links -->
## Links

- 🌐 Demo: https://sen.ltd/portfolio/kurodoko/
- 📝 記事: https://qiita.com/sen-ltd/items/70d928bb3f0d7ef4ada9
- 📝 dev.to: https://dev.to/sendotltd/solving-kurodoko-whether-a-rule-looks-useless-depends-on-where-you-measure-it-3ob8
<!-- /sen-publish:links -->
