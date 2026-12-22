// Original graphics rendered on canvas from data extracted out of SNAKE.GPF:
//  - bitmap fonts RSHRIF_1.BLO (bold white with black shadow) and RSHRIF_2.BLO (red)
//  - snake sprite sheet BODYALL.BLO (20 colour rows x 5 states x 4 directions, 15x11 tiles)
// Everything is drawn pixel-exact with the original EGA palette.
import { FONT_ROWS, SNAKE_TILES, SNAKE_PALETTES, SPECIAL_TILES } from './gfxdata.js';

export const EGA = [
  '#000000', '#0000aa', '#00aa00', '#00aaaa', '#aa0000', '#aa00aa', '#aa5500', '#aaaaaa',
  '#555555', '#5555ff', '#55ff55', '#55ffff', '#ff5555', '#ff55ff', '#ffff55', '#ffffff'
];

// EGA/VGA-style palette used by the extracted PNGs (0,85,170,255 levels) for sprites drawn from data
export const EGA_VGA = [
  '#000000', '#0000aa', '#00aa00', '#00aaaa', '#aa0000', '#aa00aa', '#aa5500', '#aaaaaa',
  '#555555', '#5555ff', '#55ff55', '#55ffff', '#ff5555', '#ff55ff', '#ffff55', '#ffffff'
];

export const COLOR_COUNT = 20;

// ------------------------------------------------------------------ fonts
const LAT_U = "ABCDEFGHIJKLMNOPQRSTUVWXYZ1234567890`-=\\[];',./ ";
const LAT_L = "abcdefghijklmnopqrstuvwxyz!@#$%^&*()~_+|{}:\"<>? ";
const CYR_U = "АБВГДЕЖЗИЙКЛМНОПРСТУФХЦЧШЩЪЫЬЭЮЯ1234567890`-=\\[];',./ ";
const CYR_L = "абвгдежзийклмнопрстуфхцчшщъыьэюя!@#$%^&*()~_+|{}:\"<>? ";

const GLYPH_MAP = new Map();
function registerRow(row, str) {
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    if (ch === ' ' || ch === '\u00a0') continue;
    if (!GLYPH_MAP.has(ch)) GLYPH_MAP.set(ch, [row, i]);
  }
}
// Cyrillic first so Cyrillic letters map to rows 2/3; Latin to rows 0/1.
registerRow(2, CYR_U);
registerRow(3, CYR_L);
registerRow(0, LAT_U);
registerRow(1, LAT_L);
// common typographic substitutions
const ALIASES = {
  'Ё': 'Е', 'ё': 'е', '—': '-', '–': '-', '−': '-', '«': '"', '»': '"', '„': '"', '“': '"', '”': '"',
  '…': '.', '№': '#', '·': '.', '•': '.', '×': 'x', '→': '>', '←': '<', '↑': '^', '↓': 'v', '✓': '+',
  '▲': '^', '▼': 'v', '◄': '<', '►': '>', '\t': ' ', '\u00a0': ' ',
};

function glyphOf(ch) {
  let g = GLYPH_MAP.get(ch);
  if (g) return g;
  if (ALIASES[ch]) {
    g = GLYPH_MAP.get(ALIASES[ch]);
    if (g) return g;
  }
  return null;
}

const atlasCache = new Map();
function getAtlas(font, ink, second) {
  const key = font + '|' + ink + '|' + (second || '-');
  let a = atlasCache.get(key);
  if (a) return a;
  const rows = FONT_ROWS[font] || FONT_ROWS[1];
  const c = document.createElement('canvas');
  c.width = 54 * 4 * 8; c.height = 8;
  const g = c.getContext('2d');
  g.imageSmoothingEnabled = false;
  for (let row = 0; row < 4; row++) {
    const rs = rows[row];
    for (let gi = 0; gi < 54; gi++) {
      const off = gi * 32;
      const hiI = parseInt(rs.substr(off, 8), 16), loI = parseInt(rs.substr(off + 8, 8), 16);
      const hiS = parseInt(rs.substr(off + 16, 8), 16), loS = parseInt(rs.substr(off + 24, 8), 16);
      const bx = (row * 54 + gi) * 8;
      for (let yy = 0; yy < 8; yy++) {
        const inkByte = yy < 4 ? (hiI >>> (24 - yy * 8)) & 255 : (loI >>> (24 - (yy - 4) * 8)) & 255;
        const shByte = yy < 4 ? (hiS >>> (24 - yy * 8)) & 255 : (loS >>> (24 - (yy - 4) * 8)) & 255;
        if (!inkByte && !shByte) continue;
        for (let xx = 0; xx < 8; xx++) {
          const bit = 0x80 >> xx;
          const hasInk = inkByte & bit, hasSh = shByte & bit;
          if (font === 2) {
            // font 2 (thin): ink mask = glyph body, shadow mask = drop shadow
            if (hasInk) { g.fillStyle = ink; g.fillRect(bx + xx, yy, 1, 1); }
            else if (hasSh && second) { g.fillStyle = second; g.fillRect(bx + xx, yy, 1, 1); }
          } else {
            // font 1 (bold): the shadow mask is the bold glyph body, the ink mask is the highlight.
            // Without a second colour the highlight is drawn in the text colour -> solid bold glyph.
            if (hasSh) { g.fillStyle = ink; g.fillRect(bx + xx, yy, 1, 1); }
            else if (hasInk) { g.fillStyle = second || ink; g.fillRect(bx + xx, yy, 1, 1); }
          }
        }
      }
    }
  }
  a = c; atlasCache.set(key, a);
  return a;
}

export function textWidth(text, scale = 1) {
  return String(text).length * 8 * scale;
}

// Draw text with an original 8x8 bitmap font.
// opts: {font: 1|2, color, shadow, scale, align:'left'|'center'|'right', maxChars}
export function text(ctx, str, x, y, opts = {}) {
  const font = opts.font || 1;
  const scale = opts.scale || 1;
  const ink = opts.color || (font === 2 ? '#ff5555' : '#ffffff');
  // font 1: optional highlight colour (null = solid bold); font 2: optional drop shadow (default black)
  const second = opts.shadow === undefined ? (font === 2 ? '#000000' : null) : opts.shadow;
  let s = String(str == null ? '' : str);
  if (opts.maxChars && s.length > opts.maxChars) s = s.slice(0, opts.maxChars);
  const atlas = getAtlas(font, ink, second);
  const w = s.length * 8 * scale;
  let px = Math.round(x);
  if (opts.align === 'center') px = Math.round(x - w / 2);
  else if (opts.align === 'right') px = Math.round(x - w);
  const py = Math.round(y);
  let prevSpace = true;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    let g = glyphOf(ch);
    if (!g) {
      if (ch === ' ') { prevSpace = true; continue; }
      g = GLYPH_MAP.get('?');
    }
    // proportional-ish: skip drawing blanks, but keep fixed 8px cell like the original
    const gx = (g[0] * 54 + g[1]) * 8;
    ctx.drawImage(atlas, gx, 0, 8, 8, px + i * 8 * scale, py, 8 * scale, 8 * scale);
  }
  return w;
}

// Wrap text to lines no wider than maxWidth logical pixels (font 8px per char * scale)
export function wrapText(str, maxWidth, scale = 1) {
  const maxChars = Math.max(4, Math.floor(maxWidth / (8 * scale)));
  const out = [];
  for (const para of String(str).split('\n')) {
    if (!para.trim()) { out.push(''); continue; }
    const words = para.split(/\s+/);
    let line = '';
    for (const w of words) {
      const t = line ? line + ' ' + w : w;
      if (t.length > maxChars && line) { out.push(line); line = w; }
      else line = t;
    }
    if (line) out.push(line);
  }
  return out;
}

// ------------------------------------------------------------------ snake tiles
const tileCache = new Map();

function renderTile(hex, w, h, palette) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  let i = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const v = parseInt(hex[i++], 16);
      if (v === 0 && palette === 'special') { /* keep black for special tiles */ }
      g.fillStyle = EGA[v & 15];
      g.fillRect(x, y, 1, 1);
    }
  }
  return c;
}

export function tileCanvas(colorIdx, idx) {
  const col = ((colorIdx | 0) % COLOR_COUNT + COLOR_COUNT) % COLOR_COUNT;
  const key = col + ':' + idx;
  let c = tileCache.get(key);
  if (!c) {
    c = renderTile(SNAKE_TILES[col][idx], 15, 11, 'snake');
    tileCache.set(key, c);
  }
  return c;
}

export function specialCanvas(idx) {
  const key = 's:' + idx;
  let c = tileCache.get(key);
  if (!c) {
    c = renderTile(SPECIAL_TILES[idx], 16, 12, 'special');
    tileCache.set(key, c);
  }
  return c;
}

// state: 0 head, 1 straight body, 2 tail, 3 left turn, 4 right turn
// dir: engine direction 0 left, 1 down, 2 right, 3 up  (original sprite sheet: 0 up, 1 right, 2 down, 3 left)
export function drawTile(ctx, colorIdx, state, dir, x, y) {
  const idx = state * 4 + ((3 - dir) & 3);
  ctx.drawImage(tileCanvas(colorIdx, idx), Math.round(x), Math.round(y));
}

export function drawSpecial(ctx, idx, x, y) {
  ctx.drawImage(specialCanvas(idx % SPECIAL_TILES.length), Math.round(x), Math.round(y));
}

// Small sample snake built from original tiles (head + body... + tail).
// dir: 2 = pointing right (horizontal), 1 = pointing down (vertical).
export function drawSnakePreview(ctx, colorIdx, x, y, len = 4, dir = 2) {
  const n = Math.max(2, len);
  for (let i = 0; i < n; i++) {
    const fromTail = n - 1 - i; // 0 = tail end
    const state = fromTail === 0 ? 2 : (i === n - 1 ? 0 : 1);
    if (dir === 1) drawTile(ctx, colorIdx, state, 1, x, y + i * 11);
    else drawTile(ctx, colorIdx, state, 2, x + i * 15, y);
  }
}

export function paletteOf(colorIdx) {
  const col = ((colorIdx | 0) % COLOR_COUNT + COLOR_COUNT) % COLOR_COUNT;
  const p = SNAKE_PALETTES[col] || [15, 12, 8];
  return [EGA[p[0]], EGA[p[1]], EGA[p[2] !== undefined ? p[2] : p[1]]];
}

// ------------------------------------------------------------------ misc helpers
export function drawImage(ctx, img, x, y, w, h) {
  if (!img) return;
  if (w === undefined) ctx.drawImage(img, Math.round(x), Math.round(y));
  else ctx.drawImage(img, Math.round(x), Math.round(y), Math.round(w), Math.round(h));
}
