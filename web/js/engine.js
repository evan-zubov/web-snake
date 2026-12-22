// Snake Battle (Gamos, 1992/1995) — core rules engine, ported from SNAKE.EXE
// Card matching: 0x82e8; turn/move logic: 0x86cc, 0x7e7c, 0x7d1b, 0x7dd4, 0x8b7b, 0x93b3, 0x9e5f
//
// Cell triple (as stored in .SNK): [elem, flag, expected]
//   elem     0..4  — element/colour group. T3 = [1,0,0,1,1]:
//                    elems 0,3,4 are AND-type groups, elems 1,2 are OR-type ("ИЛИ-ЦВЕТ") groups.
//   flag     0/1   — 0: cell must equal expected; 1: "КРОМЕ" (must differ).
//   expected 0..9  — value the field cell must show in the snake's 7x7 view:
//                    0 empty, 1 wall, 2 unused, 3 opponent tail, 4 own tail,
//                    5 opponent body, 6 own body, 7 opponent head, 8 own head (card head marker),
//                    9 empty card cell (ignored by matching).

export const T3 = [1, 0, 0, 1, 1];
export const DIR_LEFT = 0, DIR_DOWN = 1, DIR_RIGHT = 2, DIR_UP = 3;
export const DR = [0, 1, 0, -1];
export const DC = [-1, 0, 1, 0];
export const DIR_NAME = ['влево', 'вниз', 'вправо', 'вверх'];

// Element (colour) groups available in editor
export const ELEM_INFO = [
  { id: 0, kind: 'AND', name: 'И-цвет 1', color: '#55ffff' },
  { id: 1, kind: 'OR',  name: 'ИЛИ-цвет 1 (голубой)', color: '#55ffff' },
  { id: 2, kind: 'OR',  name: 'ИЛИ-цвет 2 (зелёный)', color: '#55ff55' },
  { id: 3, kind: 'AND', name: 'обычный', color: '#ffffff' },
  { id: 4, kind: 'AND', name: 'И-цвет 2', color: '#ffff55' },
];

export const EXPECTED_INFO = [
  { x: 0, name: 'пусто',        short: 'пусто' },
  { x: 1, name: 'стена',        short: 'стена' },
  { x: 2, name: 'яблоко',       short: 'яблоко' },
  { x: 3, name: 'хвост врага',  short: 'хвост вр.' },
  { x: 4, name: 'свой хвост',   short: 'свой хвост' },
  { x: 5, name: 'тело врага',   short: 'тело вр.' },
  { x: 6, name: 'своё тело',    short: 'своё тело' },
  { x: 7, name: 'голова врага', short: 'голова вр.' },
  { x: 8, name: 'своя голова',  short: 'своя голова' },
  { x: 9, name: '—',            short: '—' },
];

export function cloneCard(card) {
  return {
    border: card.border | 0,
    headRow: card.headRow | 0,
    headCol: card.headCol | 0,
    cells: card.cells.map(c => [c[0], c[1], c[2]]),
  };
}

export function makeEmptyCard(border = 0) {
  const cells = [];
  for (let i = 0; i < 49; i++) cells.push([3, 0, 9]);
  cells[3 * 7 + 3] = [3, 0, 8];
  return { border, headRow: 3, headCol: 3, cells };
}

// 0x729d: vertical flip (rows reversed, head row mirrored)
export function flipV(card) {
  const out = { border: card.border, headRow: 6 - card.headRow, headCol: card.headCol, cells: new Array(49) };
  for (let r = 0; r < 7; r++) for (let c = 0; c < 7; c++) {
    const src = card.cells[(6 - r) * 7 + c];
    out.cells[r * 7 + c] = [src[0], src[1], src[2]];
  }
  return out;
}

// 0x7344: 90-degree rotation
export function rotate90(card) {
  const out = { border: card.border, headRow: 6 - card.headCol, headCol: card.headRow, cells: new Array(49) };
  for (let r = 0; r < 7; r++) for (let c = 0; c < 7; c++) {
    const src = card.cells[c * 7 + (6 - r)];
    out.cells[r * 7 + c] = [src[0], src[1], src[2]];
  }
  return out;
}

// Build the 8 orientations exactly like 0x73eb + 0x729d/0x7344:
// ori[o] = rotate^o(card); flip[o] = rotate^o(flipV(card)), o = 0..3.
export function cardOrientations(card) {
  const ori = [], flip = [];
  let a = cloneCard(card), b = flipV(card);
  for (let o = 0; o < 4; o++) {
    ori.push(a); flip.push(b);
    a = rotate90(a); b = rotate90(b);
  }
  return { ori, flip };
}

// cmp of two match results {a,b}: 0 if p<q, 1 if equal, 2 if p>q (0x8292)
export function cmpMatch(p, q) {
  if (!p.a) return q.a ? 0 : 1;
  if (!q.a) return 2;
  if (p.b < q.b) return 0;
  if (p.b === q.b) return 1;
  return 2;
}

// 0x82e8: compare a card against the 13x13 window (values relative to the snake, head at [6][6]).
// Returns {a: 0|1 matched, b: match quality/score}.
export function matchCard(win13, card) {
  const T1 = [0, 0, 0, 0, 0];
  const T2 = [0, 0, 0, 0, 0];
  const f6 = T3[card.border & 7] | 0;
  const cells = card.cells;
  const baseR = 6 - card.headRow;
  const baseC = 6 - card.headCol;
  for (let r = 0; r < 7; r++) {
    const wr = baseR + r;
    for (let c = 0; c < 7; c++) {
      const cell = cells[r * 7 + c];
      const x = cell[2];
      if (x === 9 || x === 8) continue;
      const e = cell[0];
      const f = cell[1];
      const w = win13[wr * 13 + (baseC + c)];
      const matched = ((w === x) ? 1 : 0) ^ (f & 1);
      if (matched) {
        // 0x83de branch
        if (T3[e] === 0) {
          T2[e]++;
        } else if (T1[e] === 0 || T2[e] !== 0) {
          T2[e]++;
        }
        T1[e] = 1;
      } else {
        // 0x842b branch
        if (T3[e] !== 0) {
          if (f6) return { a: 0, b: 0 };
          T2[e] = 0;
        }
        T1[e] = 1;
      }
    }
  }
  let used = 0, sum = 0;
  for (let e = 0; e < 5; e++) {
    if (T1[e] !== 0) {
      if (f6 && T2[e] === 0) return { a: 0, b: 0 };
      sum += T2[e];
      used++;
    }
  }
  return { a: (used > 0 && sum > 0) ? 1 : 0, b: sum };
}

// View value conversion for a field cell as seen by `slot`
export function viewValue(cell, slot) {
  let v = cell.el;
  if (v >= 4 && cell.owner !== slot) v--;
  return v;
}

// Build 13x13 relative view around head (r,c). field is 37x37 array of {owner, el}.
export function buildView(field, W, H, hr, hc, slot) {
  const win = new Uint8Array(13 * 13);
  for (let r = 0; r < 13; r++) {
    const fr = hr + r - 6;
    for (let c = 0; c < 13; c++) {
      const fc = hc + c - 6;
      let v = 1; // out of field = wall
      if (fr >= 0 && fr < H && fc >= 0 && fc < W) v = viewValue(field[fr * W + fc], slot);
      win[r * 13 + c] = v;
    }
  }
  return win;
}

// 0x86cc (card/direction decision part). Returns {dir, cardIndex, variant, oriFlags} or null if no direction is free.
// state: {ring, headpos, length, dirsBlocked...}; precomputed orientations per card (state.cardsOri).
export function chooseMove(state, field, W, H, rng) {
  const head = state.ring[state.headpos];
  const headDir = head.dir;
  const win = buildView(field, W, H, head.r, head.c, state.slot);
  const active = [1, 1, 1, 1];
  active[(headDir + 2) & 3] = 0;
  let count = 3;
  for (let i = 0; i < 4; i++) {
    if (!active[i]) continue;
    const v = win[(6 + DR[i]) * 13 + (6 + DC[i])];
    if (v === 1 || v === 5 || v === 6 || v === 7) { active[i] = 0; count--; }
  }
  if (count === 0) return null;

  const cards = state.cardsOri || [];
  let chosenCard = -1;
  const variantFlags = [0, 0, 0, 0];
  let equalCount = 0;
  for (let ci = 0; ci < cards.length; ci++) {
    const vf = [0, 0, 0, 0];
    let curBest = { a: 0, b: 0 };
    equalCount = 0;
    for (let ori = 0; ori < 4; ori++) {
      if (!active[ori]) continue;
      const A = matchCard(win, cards[ci].ori[ori]);
      const B = matchCard(win, cards[ci].flip[ori]);
      let best, variant;
      // original 0x86cc: cmpMatch(A, B) == 0 (A < B) -> take the flipped variant B (better), else A
      if (cmpMatch(A, B) === 0) { best = B; variant = 1; } else { best = A; variant = 0; }
      vf[ori] = variant;
      const res = cmpMatch(best, curBest);
      if (res === 0) {
        active[ori] = 0;
      } else if (res === 1) {
        equalCount++;
      } else {
        equalCount = 1;
        curBest = best;
        for (let k = 0; k < ori; k++) active[k] = 0;
      }
    }
    if (curBest.a !== 0) {
      chosenCard = ci;
      for (let k = 0; k < 4; k++) variantFlags[k] = vf[k];
      break;
    }
  }
  let ori;
  if (chosenCard >= 0 && equalCount > 1) {
    ori = Math.floor(rng() * 4) % 4;
  } else {
    ori = 0;
  }
  let found = false;
  for (let n = 0; n < 4; n++) {
    if (active[ori]) { found = true; break; }
    ori = (ori + 1) & 3;
  }
  if (!found) return null;
  return { dir: ori, cardIndex: chosenCard, variant: chosenCard >= 0 ? variantFlags[ori] : 0, view: win };
}

// ------------------------- Battle -------------------------

export const FIELD_W = 37, FIELD_H = 37;
export const ARENA_MIN = 6, ARENA_MAX = 30;
export const RING = 41;
export const TIME_SEGMENTS = 22;       // 0x34af 0..21, then round ends
export const TICKS_PER_SEGMENT = 25;   // 0x34b1

// Initial snake layout (from 0x8e40): slot -> {r, c, dir}; length 10
export const START_POS = [
  { r: 18, c: 30, dir: DIR_LEFT },
  { r: 6,  c: 18, dir: DIR_DOWN },
  { r: 18, c: 6,  dir: DIR_RIGHT },
  { r: 30, c: 18, dir: DIR_UP },
];

export function makeRng(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class Battle {
  constructor(snakes, rng) {
    // snakes: array of 4 entries (null for empty slot) with {cards:[...], name, color, ...}
    this.rng = rng || Math.random;
    this.snakes = snakes.map((s, slot) => {
      if (!s) return null;
      const cardsOri = s.cards.map(c => cardOrientations(c));
      return {
        slot, data: s, cardsOri,
        ring: new Array(RING).fill(null).map(() => ({ r: 0, c: 0, dir: 0 })),
        headpos: 0, length: 0, score: 0, alive: true,
        color: s.color | 0,
      };
    });
    this.field = new Array(FIELD_W * FIELD_H);
    for (let i = 0; i < this.field.length; i++) this.field[i] = { owner: -1, el: 0 };
    this.activeSlots = [];
    this.initRound();
  }

  initRound() {
    const f = this.field;
    for (let i = 0; i < f.length; i++) { f[i].owner = -1; f[i].el = 0; }
    // arena walls (0x7aac: x1=6,y1=6,x2=30,y2=30, border +-1)
    for (let r = 0; r < FIELD_H; r++) for (let c = 0; c < FIELD_W; c++) {
      const inside = (r >= ARENA_MIN && r <= ARENA_MAX && c >= ARENA_MIN && c <= ARENA_MAX);
      f[r * FIELD_W + c].el = inside ? 0 : 1;
    }
    this.activeSlots = [];
    for (let s = 0; s < 4; s++) {
      const S = this.snakes[s];
      if (!S) continue;
      this.activeSlots.push(s);
      S.alive = true;
      this.growSnake(s);
    }
    this.aliveCount = this.activeSlots.length;
    this.singleMode = this.aliveCount === 1;
    this.alive = [false, false, false, false];
    this.pending = [0, 0, 0, 0];
    for (const s of this.activeSlots) this.alive[s] = true;
    this.pendingCount = 0;
    this.ticksLeft = TICKS_PER_SEGMENT;
    this.segments = 0;     // 0..21
    this.moves = 0;        // full steps done
    this.stepMoved = false;
    this.roundOver = false;
    this.endReason = '';
    this.turnSlot = -1;
    this.lastDecision = null;
    this.history = [];
  }

  // 0x8c1e/0x8b7b: grow initial snake of length 10
  growSnake(slot) {
    const S = this.snakes[slot];
    const st = START_POS[slot];
    S.ring = S.ring.map(() => ({ r: 0, c: 0, dir: 0 }));
    const cells = [];
    for (let i = 0; i < 10; i++) {
      cells.push({ r: st.r + DR[st.dir] * i, c: st.c + DC[st.dir] * i, dir: st.dir });
    }
    // headpos after 9 moves = 31; ring[31+i] = cells[9-i]
    S.headpos = 31;
    for (let i = 0; i < 10; i++) S.ring[(S.headpos + i) % RING] = { ...cells[9 - i] };
    S.length = 10; S.score = 10;
    for (let i = 0; i < 10; i++) {
      const cell = this.field[cells[i].r * FIELD_W + cells[i].c];
      cell.owner = slot;
      cell.el = (i === 0) ? 4 : (i === 9 ? 8 : 6);
    }
  }

  // 0x81b7: choose next snake to move (random permutation of alive snakes per step)
  nextTurn() {
    if (this.pendingCount === 0) {
      for (let s = 0; s < 4; s++) this.pending[s] = this.alive[s] ? 1 : 0;
      this.pendingCount = this.aliveCount;
      this.stepMoved = false;
    }
    let r = Math.floor(this.rng() * 4) % 4;
    for (let n = 0; n < 4; n++) {
      if (this.pending[r]) { this.pending[r] = 0; this.pendingCount--; this.turnSlot = r; return r; }
      r = (r + 1) & 3;
    }
    this.turnSlot = -1;
    return -1;
  }

  // 0x7d1b: mark the current tail cell as tail (el=4), copy direction byte
  refreshTail(slot) {
    const S = this.snakes[slot];
    let idx = (S.headpos + S.length - 2) % RING;
    if (idx < 0) idx += RING;
    const idx2 = (idx + 1) % RING;
    const prev = S.ring[idx], tail = S.ring[idx2];
    const cell = this.field[tail.r * FIELD_W + tail.c];
    cell.el = 4;
    tail.dir = prev.dir;
  }

  // 0x7dd4: remove old tail (normal move / surviving bite)
  removeTail(slot) {
    const S = this.snakes[slot];
    let idx = (S.headpos + S.length - 1) % RING;
    if (idx < 0) idx += RING;
    const tail = S.ring[idx];
    this.field[tail.r * FIELD_W + tail.c].el = 0;
    this.field[tail.r * FIELD_W + tail.c].owner = -1;
    S.length--; S.score--;
    this.refreshTail(slot);
  }

  // 0x7e7c: move snake in direction dir. Returns info about event.
  moveSnake(slot, dir) {
    const S = this.snakes[slot];
    const f = this.field;
    const oldHead = S.ring[S.headpos];
    const oldLen = S.length;
    f[oldHead.r * FIELD_W + oldHead.c].el = 6;
    S.length++; S.score++;
    S.headpos = (S.headpos + RING - 1) % RING;
    const nh = S.ring[S.headpos];
    nh.r = oldHead.r + DR[dir];
    nh.c = oldHead.c + DC[dir];
    nh.dir = dir;
    const target = f[nh.r * FIELD_W + nh.c];
    let event = { type: 'move', slot, dir, bite: false, killed: false };
    this.stepMoved = true;
    if (target.el === 4) {
      const victimSlot = target.owner;
      const V = this.snakes[victimSlot];
      event.bite = true; event.victim = victimSlot;
      V.length--; V.score--;
      const rem = V.length;
      if (rem <= 1) {
        if (rem === 1) {
          const vh = V.ring[V.headpos];
          f[vh.r * FIELD_W + vh.c].el = 4;
        } else {
          this.aliveCount--;
          V.alive = false; this.alive[victimSlot] = false;
          event.killed = true;
        }
        // clear pending flags for victim (0x1b4d & 0x1b45 arrays)
        if (this.pending[victimSlot]) { this.pending[victimSlot] = 0; this.pendingCount--; }
        if (rem > 0) this.refreshTail(victimSlot);
      } else {
        // 0x804c -> 0x80de: victim survives, its new tail becomes element 4
        this.refreshTail(victimSlot);
      }
    } else {
      this.removeTail(slot);
    }
    target.owner = slot;
    target.el = 8;
    event.len = S.length;
    event.score = S.score;
    if (S.length !== oldLen) event.grew = true;
    return event;
  }

  // one snake's turn (0x86cc): returns {event, decision} ; decision may be null if blocked
  takeTurn(slot) {
    const S = this.snakes[slot];
    if (!S || !S.alive) return { event: null, decision: null };
    const dec = chooseMove(S, this.field, FIELD_W, FIELD_H, this.rng);
    this.lastDecision = { slot, ...(dec || {}) };
    if (!dec) return { event: null, decision: null };
    const event = this.moveSnake(slot, dec.dir);
    return { event, decision: dec };
  }

  // 0x93b3 checks: returns true if round must end
  checkEnd() {
    if (this.roundOver) return true;
    if (this.aliveCount <= 1 && !this.singleMode) { this.finish('elimination'); return true; }
    if (this.pendingCount === 0) {
      if (this.stepMoved) {
        this.stepMoved = false;
        this.ticksLeft--;
        if (this.ticksLeft === 0) {
          this.ticksLeft = TICKS_PER_SEGMENT;
          this.segments++;
          if (this.segments >= TIME_SEGMENTS) { this.finish('time'); return true; }
        }
      }
      this.moves++;
    }
    return false;
  }

  // Perform one full step (all alive snakes move once in random order). Returns list of turn results.
  doStep() {
    if (this.roundOver) return [];
    const results = [];
    let guard = 0;
    while (!this.roundOver && guard++ < 8) {
      const slot = this.nextTurn();
      if (slot < 0) break;
      results.push({ slot, ...this.takeTurn(slot) });
      if (this.aliveCount <= 1 && !this.singleMode) { this.finish('elimination'); break; }
      if (this.pendingCount === 0) break; // all alive snakes have moved once
    }
    if (!this.roundOver) this.checkEnd();
    return results;
  }

  finish(reason) {
    if (this.roundOver) return;
    this.roundOver = true;
    this.endReason = reason;
  }

  // Stop button: ends round immediately
  stop() { this.finish('stop'); }

  // 0x9e5f..0x9f4c: rating update + winner detection. Mutates snake data (rounds, rating).
  finalizeRound() {
    let winner = -1, best = -1, tie = false;
    for (const s of this.activeSlots) {
      const S = this.snakes[s];
      const d = S.data;
      d.rounds = (d.rounds | 0) + 1;
      let num = S.score - 10;
      let delta = Math.trunc(num / d.rounds);
      if (delta === 0 && num !== 0) delta = num > 0 ? 1 : -1;
      d.rating = Math.max(0, (d.rating | 0) + delta);
      d.lastDelta = delta;
      if (S.score > best) { best = S.score; winner = s; tie = false; }
      else if (S.score === best) { tie = true; }
    }
    this.winner = tie ? -1 : winner;
    this.bestScore = best;
    return { winner: this.winner, bestScore: best, activeSlots: this.activeSlots.slice() };
  }
}

// Convenience: simulate a whole round headlessly (for tests / autoplay)
export function simulateRound(snakes, seed) {
  const b = new Battle(snakes, makeRng(seed));
  let guard = 0;
  while (!b.roundOver && guard++ < 5000) b.doStep();
  return b;
}
