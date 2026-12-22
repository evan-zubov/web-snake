import fs from 'fs';
import { fileURLToPath } from 'url';
import path from 'path';
const here = path.dirname(fileURLToPath(import.meta.url));
const { Battle, makeRng, FIELD_W, RING } = await import('../js/engine.js');
const snakes = JSON.parse(fs.readFileSync(path.join(here, '../assets/data/snakes.json'), 'utf8'));
function mk(id) { if (!id) return null; const s = JSON.parse(JSON.stringify(snakes.find(x => x.id === id))); s.cards = s.cards.slice(0, s.ncards); return s; }
function check(b) {
  const f = b.field;
  for (const s of b.activeSlots) {
    const S = b.snakes[s];
    if (S.length <= 0 || !S.alive) continue;
    const L = S.length;
    for (let i = 0; i < L; i++) {
      const idx = (S.headpos + i) % RING; const c = S.ring[idx];
      const cell = f[c.r * FIELD_W + c.c];
      let ok;
      if (L === 1) ok = (cell.el === 4 || cell.el === 8);
      else if (i === 0) ok = (cell.el === 8);
      else if (i === L - 1) ok = (cell.el === 4 || cell.el === 6);
      else ok = (cell.el === 6);
      if (!ok) return `slot ${s} len ${L} i ${i} at (${c.r},${c.c}) el=${cell.el}`;
      if (cell.owner !== s) return `owner mismatch slot ${s} i ${i}`;
    }
  }
  return null;
}
const sets = [['REMBO', 'CHORUS', 'ANTONY', 'JOKER'], ['PAU1', 'PAU2', 'PAU3', 'PAU4'], ['HANTER', 'IGOR_I', 'SS-20', 'SUCKER'], ['OLEG', 'TEST', 'TRENTY', 'REMBO'], ['ASTRA', 'DIPSIK', 'REMBO', null]];
let bites = 0, kills = 0, rounds = 0, wins = {};
for (let t = 0; t < 120; t++) {
  const ids = sets[t % sets.length];
  const b = new Battle(ids.map(mk), makeRng(1000 + t));
  let err = check(b); if (err) { console.error('init err', err); process.exit(1); }
  let steps = 0;
  while (!b.roundOver && steps < 3000) {
    const res = b.doStep(); steps++;
    for (const r of res) { if (r.event && r.event.bite) bites++; if (r.event && r.event.killed) kills++; }
    err = check(b); if (err) { console.error('ERR seed', 1000 + t, 'step', steps, err); process.exit(1); }
  }
  const res = b.finalizeRound(); rounds++;
  const w = res.winner >= 0 ? ids[res.winner] : 'tie'; wins[w] = (wins[w] || 0) + 1;
}
console.log(`engine OK: ${rounds} rounds, ${bites} bites, ${kills} kills, winners:`, wins);
