// Rubik's Cube solver for make.fun rubiks-cube-solver-01-run-20261206.
// Herbert Kociemba's two-phase algorithm, implemented from scratch in this
// file (cubie model, coordinates, move tables, pruning tables, IDA* search).
// It answers a whole set of 10 cubes in one run, Node 22, stdlib only.
// Deterministic: the search budget is counted in nodes, never read from the
// clock, and every iteration order is fixed, so two runs write identical
// bytes. No network, no environment, no files outside /input and /output
// (besides the MAKEFUN_* overrides the starter documents for local runs).
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const FACES = 'URFDLB';
// One clockwise quarter turn of each face, as cubie permutations and
// orientation deltas (the cube model the kit's cube.mjs defines).
const BASIC_CP = [
  [3, 0, 1, 2, 4, 5, 6, 7],
  [4, 1, 2, 0, 7, 5, 6, 3],
  [1, 5, 2, 3, 0, 4, 6, 7],
  [0, 1, 2, 3, 5, 6, 7, 4],
  [0, 2, 6, 3, 4, 1, 5, 7],
  [0, 1, 3, 7, 4, 5, 2, 6],
];
const BASIC_CO = [
  [0, 0, 0, 0, 0, 0, 0, 0],
  [2, 0, 0, 1, 1, 0, 0, 2],
  [1, 2, 0, 0, 2, 1, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0],
  [0, 1, 2, 0, 0, 2, 1, 0],
  [0, 0, 1, 2, 0, 0, 2, 1],
];
const BASIC_EP = [
  [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11],
  [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0],
  [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11],
  [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11],
  [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11],
  [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7],
];
const BASIC_EO = [
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1],
];
// Facelet indices of each corner and edge, Kociemba order U R F D L B.
const CORNER_FACELET = [
  [8, 9, 20], [6, 18, 38], [0, 36, 47], [2, 45, 11],
  [29, 26, 15], [27, 44, 24], [33, 53, 42], [35, 17, 51],
];
const EDGE_FACELET = [
  [5, 10], [7, 19], [3, 37], [1, 46],
  [32, 16], [28, 25], [30, 43], [34, 52],
  [23, 12], [21, 41], [50, 39], [48, 14],
];
const CORNER_COLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

type Cube = { cp: number[]; co: number[]; ep: number[]; eo: number[] };

function solvedCube(): Cube {
  return {
    cp: [0, 1, 2, 3, 4, 5, 6, 7],
    co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
    eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  };
}

function cloneCube(c: Cube): Cube {
  return { cp: c.cp.slice(), co: c.co.slice(), ep: c.ep.slice(), eo: c.eo.slice() };
}

// Applies one clockwise quarter turn of face f to cube c, in place.
function applyFace(c: Cube, f: number): void {
  const cp = new Array(8);
  const co = new Array(8);
  const ep = new Array(12);
  const eo = new Array(12);
  const bcp = BASIC_CP[f];
  const bco = BASIC_CO[f];
  const bep = BASIC_EP[f];
  const beo = BASIC_EO[f];
  for (let to = 0; to < 8; to++) {
    cp[to] = c.cp[bcp[to]];
    co[to] = (c.co[bcp[to]] + bco[to]) % 3;
  }
  for (let to = 0; to < 12; to++) {
    ep[to] = c.ep[bep[to]];
    eo[to] = (c.eo[bep[to]] + beo[to]) % 2;
  }
  c.cp = cp;
  c.co = co;
  c.ep = ep;
  c.eo = eo;
}

// Move number m = face * 3 + power (0 quarter, 1 half, 2 counter-quarter).
function applyMove(c: Cube, m: number): void {
  const f = (m / 3) | 0;
  const times = (m % 3) + 1;
  for (let k = 0; k < times; k++) applyFace(c, f);
}

function applyMoves(c: Cube, moves: number[]): void {
  for (const m of moves) applyMove(c, m);
}

// The cube a 54-letter facelet string names, or null when it names none.
function fromFacelets(s: string): Cube | null {
  if (!/^[URFDLB]{54}$/.test(s)) return null;
  for (let i = 0; i < 6; i++) if (s[9 * i + 4] !== FACES[i]) return null;
  const c = solvedCube();
  const seenC = new Set<number>();
  for (let i = 0; i < 8; i++) {
    let ori = 0;
    while (ori < 3 && s[CORNER_FACELET[i][ori]] !== 'U' && s[CORNER_FACELET[i][ori]] !== 'D') ori++;
    if (ori === 3) return null;
    const col1 = s[CORNER_FACELET[i][(ori + 1) % 3]];
    const col2 = s[CORNER_FACELET[i][(ori + 2) % 3]];
    const j = CORNER_COLOR.findIndex(
      (cc) => cc[0] === s[CORNER_FACELET[i][ori]] && cc[1] === col1 && cc[2] === col2,
    );
    if (j < 0 || seenC.has(j)) return null;
    seenC.add(j);
    c.cp[i] = j;
    c.co[i] = ori;
  }
  const seenE = new Set<number>();
  for (let i = 0; i < 12; i++) {
    const a = s[EDGE_FACELET[i][0]];
    const b = s[EDGE_FACELET[i][1]];
    let j = EDGE_COLOR.findIndex((ec) => ec[0] === a && ec[1] === b);
    let o = 0;
    if (j < 0) {
      j = EDGE_COLOR.findIndex((ec) => ec[0] === b && ec[1] === a);
      o = 1;
    }
    if (j < 0 || seenE.has(j)) return null;
    seenE.add(j);
    c.ep[i] = j;
    c.eo[i] = o;
  }
  return c;
}

const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320];
function binom(n: number, k: number): number {
  if (k < 0 || k > n) return 0;
  let r = 1;
  for (let i = 0; i < k; i++) r = (r * (n - i)) / (i + 1);
  return r;
}

// --- Coordinates ----------------------------------------------------------
// twist: corner orientation, 0..2186 (last corner fixed by the orientation sum).
function twistOf(co: number[]): number {
  let t = 0;
  for (let i = 6; i >= 0; i--) t = t * 3 + co[i];
  return t;
}
function twistToCube(t: number): Cube {
  const c = solvedCube();
  let sum = 0;
  for (let i = 0; i < 7; i++) {
    c.co[i] = t % 3;
    sum += c.co[i];
    t = (t / 3) | 0;
  }
  c.co[7] = (3 - (sum % 3)) % 3;
  return c;
}
// flip: edge orientation, 0..2047 (last edge fixed by the orientation parity).
function flipOf(eo: number[]): number {
  let f = 0;
  for (let i = 10; i >= 0; i--) f = f * 2 + eo[i];
  return f;
}
function flipToCube(f: number): Cube {
  const c = solvedCube();
  let sum = 0;
  for (let i = 0; i < 11; i++) {
    c.eo[i] = f % 2;
    sum += c.eo[i];
    f = (f / 2) | 0;
  }
  c.eo[11] = sum % 2;
  return c;
}
// slice: positions of the four UD-slice edges (ep 8..11) among the 12 slots, 0..494.
// Counted so the solved cube (slice edges in the middle layer) is 0.
function sliceOf(ep: number[]): number {
  let idx = 0;
  let k = 0;
  for (let i = 0; i < 12; i++) {
    if (ep[i] >= 8) {
      idx += binom(i, k + 1);
      k++;
    }
  }
  return 494 - idx;
}
function sliceToCube(s: number): Cube {
  const c = solvedCube();
  s = 494 - s;
  const pos = [-1, -1, -1, -1];
  for (let k = 3; k >= 0; k--) {
    let p = k;
    while (binom(p + 1, k + 1) <= s) p++;
    s -= binom(p, k + 1);
    pos[k] = p;
  }
  const inSlice = new Set(pos);
  let nextSlice = 0;
  let nextOther = 0;
  for (let i = 0; i < 12; i++) {
    c.ep[i] = inSlice.has(i) ? 8 + nextSlice++ : nextOther++;
  }
  return c;
}
// Permutation index (factorial number system) of an array holding 0..n-1.
function permIndex(p: number[]): number {
  let idx = 0;
  const n = p.length;
  for (let i = 0; i < n; i++) {
    let smaller = 0;
    for (let j = i + 1; j < n; j++) if (p[j] < p[i]) smaller++;
    idx += smaller * FACT[n - 1 - i];
  }
  return idx;
}
function permFromIndex(idx: number, n: number): number[] {
  const avail = [];
  for (let i = 0; i < n; i++) avail.push(i);
  const out = [];
  for (let i = 0; i < n; i++) {
    const f = FACT[n - 1 - i];
    const k = (idx / f) | 0;
    idx -= k * f;
    out.push(avail.splice(k, 1)[0]);
  }
  return out;
}
function cpOf(cp: number[]): number {
  return permIndex(cp);
}
function cpToCube(idx: number): Cube {
  const c = solvedCube();
  c.cp = permFromIndex(idx, 8);
  return c;
}
// Edge permutation of the eight non-slice edges (positions 0..7), 0..40319.
function ep8Of(ep: number[]): number {
  return permIndex(ep.slice(0, 8));
}
function ep8ToCube(idx: number): Cube {
  const c = solvedCube();
  c.ep = permFromIndex(idx, 8).concat([8, 9, 10, 11]);
  return c;
}
// Permutation of the four slice edges (positions 8..11), 0..23.
function slicePermOf(ep: number[]): number {
  return permIndex(ep.slice(8, 12).map((e) => e - 8));
}
function slicePermToCube(idx: number): Cube {
  const c = solvedCube();
  c.ep = [0, 1, 2, 3, 4, 5, 6, 7].concat(permFromIndex(idx, 4).map((e) => e + 8));
  return c;
}

// --- Move tables and pruning tables ---------------------------------------
// Phase-2 moves: U, D in any power, R, L, F, B as half turns only.
const P2_MOVES = [0, 1, 2, 9, 10, 11, 4, 13, 7, 16];
const ALL_MOVES = [];
for (let m = 0; m < 18; m++) ALL_MOVES.push(m);
const OPP = [3, 4, 5, 0, 1, 2]; // opposite face of U R F D L B

function moveTable(
  size: number,
  toCube: (v: number) => Cube,
  ofCube: (c: Cube) => number,
  moves: number[],
): Uint16Array {
  const table = new Uint16Array(size * moves.length);
  for (let v = 0; v < size; v++) {
    for (let j = 0; j < moves.length; j++) {
      const c = toCube(v);
      applyMove(c, moves[j]);
      table[v * moves.length + j] = ofCube(c);
    }
  }
  return table;
}

function pruningTable(moveTbl: Uint16Array, size: number, nMoves: number): Int8Array {
  const dist = new Int8Array(size).fill(-1);
  dist[0] = 0;
  const queue = [0];
  let head = 0;
  while (head < queue.length) {
    const v = queue[head++];
    const d = dist[v];
    for (let j = 0; j < nMoves; j++) {
      const nv = moveTbl[v * nMoves + j];
      if (dist[nv] < 0) {
        dist[nv] = d + 1;
        queue.push(nv);
      }
    }
  }
  return dist;
}

let TW_MOVE: Uint16Array;
let FL_MOVE: Uint16Array;
let SL_MOVE: Uint16Array;
let CP_MOVE: Uint16Array;
let EP_MOVE: Uint16Array;
let SP_MOVE: Uint16Array;
let TW_PRUNE: Int8Array;
let FL_PRUNE: Int8Array;
let SL_PRUNE: Int8Array;
let CP_PRUNE: Int8Array;
let EP_PRUNE: Int8Array;
let SP_PRUNE: Int8Array;
// Combined pruning tables: the max of two coordinates is a far tighter
// lower bound than either alone. Indexed a * sizeB + b; transitions come
// from the separate move tables, so no combined move table is stored.
let TW_SL_PRUNE: Int8Array;
let FL_SL_PRUNE: Int8Array;
let CP_SP_PRUNE: Int8Array;
let EP_SP_PRUNE: Int8Array;

function combinedPruning(
  sizeA: number,
  sizeB: number,
  moveA: Uint16Array,
  moveB: Uint16Array,
  nMoves: number,
): Int8Array {
  const n = sizeA * sizeB;
  const dist = new Int8Array(n).fill(-1);
  dist[0] = 0;
  const queue = new Int32Array(n);
  let head = 0;
  let tail = 0;
  queue[tail++] = 0;
  while (head < tail) {
    const v = queue[head++];
    const d = dist[v];
    const a = (v / sizeB) | 0;
    const b = v % sizeB;
    const baseA = a * nMoves;
    const baseB = b * nMoves;
    for (let j = 0; j < nMoves; j++) {
      const nv = moveA[baseA + j] * sizeB + moveB[baseB + j];
      if (dist[nv] < 0) {
        dist[nv] = d + 1;
        queue[tail++] = nv;
      }
    }
  }
  return dist;
}

function initTables(): void {
  TW_MOVE = moveTable(2187, twistToCube, (c) => twistOf(c.co), ALL_MOVES);
  FL_MOVE = moveTable(2048, flipToCube, (c) => flipOf(c.eo), ALL_MOVES);
  SL_MOVE = moveTable(495, sliceToCube, (c) => sliceOf(c.ep), ALL_MOVES);
  CP_MOVE = moveTable(40320, cpToCube, (c) => cpOf(c.cp), P2_MOVES);
  EP_MOVE = moveTable(40320, ep8ToCube, (c) => ep8Of(c.ep), P2_MOVES);
  SP_MOVE = moveTable(24, slicePermToCube, (c) => slicePermOf(c.ep), P2_MOVES);
  TW_PRUNE = pruningTable(TW_MOVE, 2187, 18);
  FL_PRUNE = pruningTable(FL_MOVE, 2048, 18);
  SL_PRUNE = pruningTable(SL_MOVE, 495, 18);
  CP_PRUNE = pruningTable(CP_MOVE, 40320, 10);
  EP_PRUNE = pruningTable(EP_MOVE, 40320, 10);
  SP_PRUNE = pruningTable(SP_MOVE, 24, 10);
  TW_SL_PRUNE = combinedPruning(2187, 495, TW_MOVE, SL_MOVE, 18);
  FL_SL_PRUNE = combinedPruning(2048, 495, FL_MOVE, SL_MOVE, 18);
  CP_SP_PRUNE = combinedPruning(40320, 24, CP_MOVE, SP_MOVE, 10);
  EP_SP_PRUNE = combinedPruning(40320, 24, EP_MOVE, SP_MOVE, 10);
}

// --- Search ---------------------------------------------------------------
// Node budget: the only budget. Every DFS node visit counts one node; the
// search stops cleanly when the budget is spent, so the result depends on
// node counts only and never on timing.
let nodes = 0;
let nodeLimit = 0;
let aborted = false;
// Per-depth soft cap: one phase-1 depth may not eat the cube's whole
// budget, so deeper depths still get their turn. Enumeration has its own
// smaller cap inside it, so collecting routes cannot starve phase 2.
let depthLimit = 0;
let depthAborted = false;
let enumLimit = 0;
let enumAborted = false;

function tick(): boolean {
  nodes++;
  if (nodes > nodeLimit) {
    aborted = true;
    return true;
  }
  if (nodes > depthLimit) depthAborted = true;
  if (nodes > enumLimit) enumAborted = true;
  return false;
}

// Phase 1: enumerate solutions of exactly `depth` moves that bring
// (tw, fl, sl) to (0, 0, 0). Calls `found` with each solution's move list;
// when `found` returns false the enumeration stops. Same-face repeats are
// skipped, and of a commuting opposite-face pair (U/D, R/L, F/B) only the
// lower face first is kept: any solution has a representative of at most
// the same length in that form, so nothing is lost.
let enumStop = false;
function searchPhase1(
  tw: number,
  fl: number,
  sl: number,
  depth: number,
  lastFace: number,
  path: number[],
  found: (moves: number[]) => boolean,
): void {
  if (aborted || enumAborted || enumStop) return;
  if (tick()) return;
  if (depth === 0) {
    if (tw === 0 && fl === 0 && sl === 0 && !found(path.slice())) enumStop = true;
    return;
  }
  const h = Math.max(
    TW_PRUNE[tw],
    FL_PRUNE[fl],
    SL_PRUNE[sl],
    TW_SL_PRUNE[tw * 495 + sl],
    FL_SL_PRUNE[fl * 495 + sl],
  );
  if (h > depth) return;
  for (let m = 0; m < 18; m++) {
    const face = (m / 3) | 0;
    if (face === lastFace) continue;
    if (lastFace >= 0 && face === OPP[lastFace] && face < lastFace) continue;
    path.push(m);
    searchPhase1(
      TW_MOVE[tw * 18 + m],
      FL_MOVE[fl * 18 + m],
      SL_MOVE[sl * 18 + m],
      depth - 1,
      face,
      path,
      found,
    );
    path.pop();
    if (aborted || enumAborted || enumStop) return;
  }
}

// Phase 2: first (shortest, by iterative deepening) solution of at most
// `maxDepth` moves that brings (cp, ep, sp) to (0, 0, 0), or null.
// A per-call node cap keeps one phase-2 attempt from eating the cube's
// whole budget; hitting it returns null without aborting the cube.
let softLimit = 0;
let softAborted = false;
function phase2Heuristic(cp: number, ep: number, sp: number): number {
  return Math.max(
    CP_PRUNE[cp],
    EP_PRUNE[ep],
    SP_PRUNE[sp],
    CP_SP_PRUNE[cp * 24 + sp],
    EP_SP_PRUNE[ep * 24 + sp],
  );
}
function searchPhase2(cp: number, ep: number, sp: number, maxDepth: number): number[] | null {
  const lb = phase2Heuristic(cp, ep, sp);
  softLimit = nodes + 10000;
  softAborted = false;
  for (let depth = lb; depth <= maxDepth; depth++) {
    const path: number[] = [];
    let result: number[] | null = null;
    const dfs = (c: number, e: number, s: number, d: number, lastFace: number): boolean => {
      if (aborted || softAborted || depthAborted) return false;
      if (tick()) return false;
      if (nodes > softLimit) {
        softAborted = true;
        return false;
      }
      if (d === 0) {
        if (c === 0 && e === 0 && s === 0) {
          result = path.slice();
          return true;
        }
        return false;
      }
      const h = phase2Heuristic(c, e, s);
      if (h > d) return false;
      for (let j = 0; j < P2_MOVES.length; j++) {
        const m = P2_MOVES[j];
        const face = (m / 3) | 0;
        if (face === lastFace) continue;
        if (lastFace >= 0 && face === OPP[lastFace] && face < lastFace) continue;
        path.push(m);
        const done = dfs(
          CP_MOVE[c * 10 + j],
          EP_MOVE[e * 10 + j],
          SP_MOVE[s * 10 + j],
          d - 1,
          face,
        );
        path.pop();
        if (done || aborted || softAborted || depthAborted) return done;
      }
      return false;
    };
    if (dfs(cp, ep, sp, depth, -1)) return result;
    if (aborted || softAborted || depthAborted) return null;
  }
  return null;
}

// Merge consecutive moves of the same face (powers add mod 4); a stack so
// chains collapse fully, e.g. U U2 U vanishes.
function simplify(moves: number[]): number[] {
  const out: number[] = [];
  for (const m of moves) {
    const face = (m / 3) | 0;
    const pow = (m % 3) + 1;
    const top = out.length - 1;
    if (top >= 0 && ((out[top] / 3) | 0) === face) {
      const total = (((out[top] % 3) + 1 + pow) % 4);
      out.pop();
      if (total !== 0) out.push(face * 3 + total - 1);
    } else {
      out.push(m);
    }
  }
  return out;
}

function moveName(m: number): string {
  return FACES[(m / 3) | 0] + ['', '2', "'"][m % 3];
}

// --- Per-cube solver ------------------------------------------------------
// Find the shortest solution the node budget allows: walk phase-1 depth
// upward from its lower bound until phase-1 solutions exist at all, then
// two depths further, solving phase 2 minimally for the first few phase-1
// routes at each depth and keeping the shortest total. The house baseline
// takes the first solution of at most 22 moves; trying several phase-1
// routes at several depths and keeping the shortest total is what beats
// it. Each depth gets its own node cap so a deep phase-1 depth cannot
// starve the later, often better, depths.
function solveCube(cube: Cube, budget: number): number[] {
  const startNodes = nodes;
  const cubeEnd = startNodes + budget;
  nodeLimit = cubeEnd;
  aborted = false;
  const tw0 = twistOf(cube.co);
  const fl0 = flipOf(cube.eo);
  const sl0 = sliceOf(cube.ep);
  const d1min = Math.max(
    TW_PRUNE[tw0],
    FL_PRUNE[fl0],
    SL_PRUNE[sl0],
    TW_SL_PRUNE[tw0 * 495 + sl0],
    FL_SL_PRUNE[fl0 * 495 + sl0],
  );
  let best: number[] | null = null;
  let firstDepth = -1;
  for (let d1 = d1min; d1 <= 12; d1++) {
    if (aborted) break;
    if (best !== null && d1 >= best.length) break;
    if (firstDepth >= 0 && d1 > firstDepth + 4) break;
    depthLimit = Math.min(cubeEnd, nodes + (best === null ? 1500000 : 1200000));
    enumLimit = Math.min(depthLimit, nodes + 600000);
    depthAborted = false;
    enumAborted = false;
    const cap = best === null ? 200 : 120;
    // Collect the phase-1 routes at this depth with their phase-2 lower
    // bounds, then try phase 2 best-first: the routes likeliest to beat
    // the current best go first, and the bound prunes the rest early.
    const routes: { p1: number[]; d2lb: number }[] = [];
    enumStop = false;
    searchPhase1(tw0, fl0, sl0, d1, -1, [], (p1) => {
      const c = cloneCube(cube);
      applyMoves(c, p1);
      routes.push({ p1: p1.slice(), d2lb: phase2Heuristic(cpOf(c.cp), ep8Of(c.ep), slicePermOf(c.ep)) });
      if (aborted || enumAborted) return false;
      return routes.length < cap;
    });
    routes.sort((a, b) => a.d2lb - b.d2lb);
    for (const r of routes) {
      if (aborted || depthAborted) break;
      if (best !== null && d1 + r.d2lb >= best.length) continue;
      const c = cloneCube(cube);
      applyMoves(c, r.p1);
      const p2 = searchPhase2(cpOf(c.cp), ep8Of(c.ep), slicePermOf(c.ep), Math.min(16, 24 - d1));
      if (p2 !== null) {
        const total = simplify(r.p1.concat(p2));
        if (best === null || total.length < best.length) best = total;
      }
      if (best !== null && best.length <= 17) break;
    }
    if (best !== null && firstDepth < 0) firstDepth = d1;
    if (best !== null && best.length <= 17) break;
  }
  // Fallback: if the budget ran out before any solution, spend a fresh
  // allowance on deeper phase-1 routes with a generous phase-2 limit.
  if (best === null && !aborted) {
    nodeLimit = nodes + budget;
    depthLimit = nodeLimit;
    enumLimit = nodeLimit;
    depthAborted = false;
    enumAborted = false;
    for (let d1 = d1min; d1 <= 12 && best === null && !aborted; d1++) {
      enumStop = false;
      searchPhase1(tw0, fl0, sl0, d1, -1, [], (p1) => {
        const c = cloneCube(cube);
        applyMoves(c, p1);
        const p2 = searchPhase2(cpOf(c.cp), ep8Of(c.ep), slicePermOf(c.ep), 18);
        if (p2 !== null) best = simplify(p1.concat(p2));
        return false;
      });
    }
  }
  return best ?? [];
}

// --- Entry point ----------------------------------------------------------
const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
const PER_CUBE_NODES = 4000000;

initTables();
for (const id of readdirSync(I).sort()) {
  let moves: number[] = [];
  try {
    const cube = fromFacelets(readFileSync(join(I, id, 'cube.txt'), 'utf8').trim());
    if (cube !== null) moves = solveCube(cube, PER_CUBE_NODES);
  } catch {
    moves = [];
  }
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), moves.map(moveName).join(' ') + '\n');
}
