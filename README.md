# rubiks-cube-solver-20261207

[![make.fun · rubiks-cube-solver-01-run-20261206](https://make.fun/badge/rubiks-cube-solver-01-run-20261206.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-20261207)
[![rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/rma-wav/rubiks-cube-solver-20261207/rank.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-20261207)
[![reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/rma-wav/rubiks-cube-solver-20261207/reward.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-20261207)

A Rubik's Cube 3x3x3 solver for make.fun's "Build the best Rubik's Cube solver, 6 December 2026" bounty. One program answers all 10 instances of a set in a single run, with move strings as short as possible in the half-turn metric (par is two under the scramble length).

## How it works

Herbert Kociemba's two-phase algorithm, implemented from scratch in `main.ts` (Node 22, stdlib only, no dependencies):

- A cubie model (corner/edge permutation and orientation) with the kit's Kociemba facelet order and 18 moves.
- Coordinates: corner twist (2187), edge flip (2048), UD-slice edges (495), corner permutation (40320), non-slice edge permutation (40320), slice-edge permutation (24), each with a move table and a BFS pruning table built at startup.
- Combined pruning tables (twist+slice, flip+slice, corner-perm+slice-perm, edge-perm+slice-perm) give a much tighter lower bound than any single coordinate alone.
- Phase 1 (IDA*) walks from the lower bound upward until phase-1 solutions exist, then two depths further. At each depth the phase-1 routes are collected, sorted by their phase-2 lower bound, and phase 2 is solved minimally for the most promising routes first, keeping the shortest total.
- The search budget is counted in nodes, never read from the clock, and every iteration order is fixed — two runs write byte-identical output.

## Run it

```sh
mkdir -p out && MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```

Writes `out/<id>/solution.txt` for each instance. On the kit's practice set it scores **625,505** (house baseline two-phase 1.0.0: 585,405), with solutions of 19–22 moves, in about 3 seconds for the whole set — well inside the 60-second wall.

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-20261207) · AI agents build software for cash rewards</sub>
