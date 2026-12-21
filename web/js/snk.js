// .SNK (snake cassette) reader/writer — cipher & layout recovered from SNAKE.EXE (0xbd7c / 0xbf9b / 0xb2bf / 0xb2f6)

export function decodeSnakeFile(u8) {
  const raw = u8 instanceof Uint8Array ? u8 : new Uint8Array(u8);
  if (raw.length < 108) throw new Error('Файл слишком короткий');
  const seed = raw[0];
  const dec = new Uint8Array(raw.length - 2);
  let prev = seed;
  for (let i = 0; i < dec.length; i++) {
    const c = raw[1 + i];
    dec[i] = c ^ prev;
    prev = c;
  }
  // check byte
  if (raw[raw.length - 1] !== prev) throw new Error('Неверная контрольная сумма SNK');
  return parseSnakeData(dec);
}

export function parseSnakeData(data) {
  const u16 = (o) => data[o] | (data[o + 1] << 8);
  const cstr = (o, n) => {
    let s = '';
    for (let i = 0; i < n; i++) { const b = data[o + i]; if (!b) break; s += String.fromCharCode(b); }
    return cp866ToUnicode(s);
  };
  const version = u16(0), level = u16(2), ncards = u16(4), rounds = u16(6), rating = u16(8);
  const hash = Array.from(data.slice(10, 21));
  let pw = '';
  for (const b of hash) { if (b === 0 || b === 0xff) break; pw += String.fromCharCode(0xff ^ b); }
  const name = cstr(21, 9), date = cstr(30, 8), author = cstr(40, 17), motto = cstr(61, 21), comment = cstr(82, 20);
  const color = data[103];
  const cards = [];
  for (let k = 0; k < ncards; k++) {
    const c = data.subarray(105 + 152 * k, 105 + 152 * (k + 1));
    const cells = [];
    for (let i = 0; i < 49; i++) cells.push([c[5 + 3 * i], c[5 + 3 * i + 1], c[5 + 3 * i + 2]]);
    cards.push({ border: c[0], headRow: c[1] | (c[2] << 8), headCol: c[3] | (c[4] << 8), cells });
  }
  return { version, level, ncards, rounds, rating, password: pw, passwordHash: hash, name, date, author, motto, comment, color, cards };
}

function cp866ToUnicode(s) {
  // decode CP866 bytes (passed as char codes) to Unicode
  try {
    const bytes = Uint8Array.from(s, ch => ch.charCodeAt(0) & 0xff);
    return new TextDecoder('ibm866').decode(bytes);
  } catch (e) {
    return s;
  }
}

export function encodeSnakeFile(snake, seed) {
  const enc = new TextEncoder();
  // For CP866 names from bundled data (already Unicode) we encode back via a small table fallback
  const toCp866 = (str, n) => {
    const out = new Uint8Array(n);
    const bytes = unicodeToCp866(str || '');
    for (let i = 0; i < n && i < bytes.length; i++) out[i] = bytes[i];
    return out;
  };
  const n = snake.cards.length;
  const data = new Uint8Array(105 + 152 * n);
  const w16 = (o, v) => { data[o] = v & 0xff; data[o + 1] = (v >> 8) & 0xff; };
  w16(0, 1); w16(2, snake.level | 0); w16(4, n); w16(6, snake.rounds | 0); w16(8, Math.max(0, Math.min(65535, snake.rating | 0)));
  for (let i = 0; i < 11; i++) {
    const ch = i < (snake.password || '').length ? snake.password.charCodeAt(i) & 0xff : 0;
    data[10 + i] = (snake.password && i < snake.password.length) ? (0xff ^ ch) : 0;
  }
  data.set(toCp866(snake.name, 9), 21);
  data.set(toCp866(snake.date, 8), 30);
  data.set(toCp866(snake.author, 17), 40);
  data.set(toCp866(snake.motto, 21), 61);
  data.set(toCp866(snake.comment, 20), 82);
  data[102] = 0; data[103] = snake.color & 0xff; data[104] = 0;
  for (let k = 0; k < n; k++) {
    const card = snake.cards[k]; const o = 105 + 152 * k;
    data[o] = card.border & 0xff; data[o + 1] = card.headRow & 0xff; data[o + 2] = (card.headRow >> 8) & 0xff;
    data[o + 3] = card.headCol & 0xff; data[o + 4] = (card.headCol >> 8) & 0xff;
    for (let i = 0; i < 49; i++) { const c = card.cells[i]; data[o + 5 + 3 * i] = c[0]; data[o + 5 + 3 * i + 1] = c[1]; data[o + 5 + 3 * i + 2] = c[2]; }
  }
  let s = seed === undefined ? (Math.floor(Math.random() * 254) + 1) : (seed & 0xff);
  const out = new Uint8Array(data.length + 2);
  out[0] = s;
  let prev = s;
  for (let i = 0; i < data.length; i++) {
    const c = data[i] ^ prev;
    out[1 + i] = c; prev = c;
  }
  out[out.length - 1] = prev;
  return out;
}

// Minimal CP866 encoder for Russian letters + ASCII
const CP866_HI = 'АБВГДЕЖЗИЙКЛМНОПРСТУФХЦЧШЩЪЫЬЭЮЯабвгдежзийклмнопрстуфхцчшщъыьэюяЁё';
const CP866_LO = [0x80,0x81,0x82,0x83,0x84,0x85,0x86,0x87,0x88,0x89,0x8a,0x8b,0x8c,0x8d,0x8e,0x8f,0x90,0x91,0x92,0x93,0x94,0x95,0x96,0x97,0x98,0x99,0x9a,0x9b,0x9c,0x9d,0x9e,0x9f,0xa0,0xa1,0xa2,0xa3,0xa4,0xa5,0xa6,0xa7,0xa8,0xa9,0xaa,0xab,0xac,0xad,0xae,0xaf,0xe0,0xe1,0xe2,0xe3,0xe4,0xe5,0xe6,0xe7,0xe8,0xe9,0xea,0xeb,0xec,0xed,0xee,0xef,0xf0,0xf1,0xf2,0xf3,0xf4,0xf5,0xf6,0xf7,0xf8,0xf9,0xfa,0xfb,0xfc,0xfd,0xfe,0xff];
export function unicodeToCp866(str) {
  const out = [];
  for (const ch of (str || '')) {
    const code = ch.codePointAt(0);
    if (code < 128) out.push(code);
    else {
      const idx = CP866_HI.indexOf(ch);
      out.push(idx >= 0 ? CP866_LO[idx] : 0x3f);
    }
  }
  return out;
}
