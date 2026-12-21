import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
const here = path.dirname(fileURLToPath(import.meta.url));
const { decodeSnakeFile, encodeSnakeFile } = await import('../js/snk.js');
const snakes = JSON.parse(fs.readFileSync(path.join(here, '../assets/data/snakes.json'), 'utf8'));
let ok = 0;
for (const s of snakes) {
  const raw = Uint8Array.from(Buffer.from(s.raw, 'base64'));
  const d = decodeSnakeFile(raw);
  const same = d.name === s.name && d.rating === s.rating && d.rounds === s.rounds && d.password === s.password && d.level === s.level && d.color === s.color && d.cards.length === s.ncards && d.cards.every((c, i) => JSON.stringify(c.cells) === JSON.stringify(s.cards[i].cells) && c.border === s.cards[i].border && c.headRow === s.cards[i].headRow);
  const re = encodeSnakeFile(d, 0x5a);
  const d2 = decodeSnakeFile(re);
  const same2 = JSON.stringify(d2.cards) === JSON.stringify(d.cards) && d2.name === d.name && d2.password === d.password && d2.author === d.author && d2.motto === d.motto && d2.comment === d.comment && d2.color === d.color && d2.rating === d.rating;
  if (same && same2) ok++; else console.error('MISMATCH', s.id);
}
console.log(`snk OK: ${ok}/${snakes.length} bundled snakes decode and re-encode identically`);
if (ok !== snakes.length) process.exit(1);
