// Snake Battle — HTML5 port. UI / screens / input.
// All graphics are rendered on canvas from the original resources:
//   bitmap fonts (RSHRIF_1/2), snake tiles (BODYALL), backgrounds (PLAN1/3, RPLAN2),
//   original panels/cards/pictograms (15-PICT, OPNCARD, RPASOPEN, MUNUP, COL-UP ...).
import * as UI from './ui.js';
import * as GFX from './gfx.js';
import {
  Battle, makeEmptyCard, cloneCard, cardOrientations, ELEM_INFO, DIR_NAME, FIELD_W, RING
} from './engine.js';
import { decodeSnakeFile, encodeSnakeFile } from './snk.js';

const { W, H, IMG, SNAKE_COLORS, BORDER_COLORS, LEVEL_NAMES, COLOR_NAMES, snakeColors } = UI;
const COLOR_COUNT = GFX.COLOR_COUNT; // 20 original colour rows in BODYALL.BLO
const canvas = document.getElementById('screen');
const ctx = UI.setupCanvas(canvas, 2);
const dialogRoot = document.getElementById('dialog');
UI.initDialogs(dialogRoot);

const STORE_KEY = 'snakebattle.v1';

let app = {
  snakes: {}, order: [], slots: [null, null, null, null], workSlot: 0,
  selBank: null, bankScroll: 0, soundOn: true,
};
let helpData = { ru: [], en: [] };
let screen = 'boot';
let mouse = { x: -100, y: -100 };
let nowMs = 0;
let lastTs = 0;

// icon of 15-PICT.BLO for each expected field value 0..8
const EXPECTED_ICON = [10, 6, 1, 4, 5, 2, 0, 3, 11];

function workSnake() { const id = app.slots[app.workSlot]; return id ? app.snakes[id] : null; }
function beep(f, d, t = 'square', v = 0.035) { if (app.soundOn) UI.beep(f, d, t, v); }
function mod(n, m) { return ((n % m) + m) % m; }

// ------------------------------------------------------------------ original 15-PICT icons
const pictCache = new Map();
function pict15Canvas(icon) {
  let c = pictCache.get(icon);
  if (c) return c;
  c = document.createElement('canvas'); c.width = 16; c.height = 12;
  const g = c.getContext('2d');
  const im = IMG['15-pict'];
  if (im) {
    g.drawImage(im, icon * 18, 0, 16, 12, 0, 0, 16, 12);
    try {
      const id = g.getImageData(0, 0, 16, 12); const d = id.data;
      for (let i = 0; i < d.length; i += 4) {
        // EGA colour 10 (light green) is the transparent key in 15-PICT
        if (d[i] === 85 && d[i + 1] === 255 && d[i + 2] === 85) d[i + 3] = 0;
      }
      g.putImageData(id, 0, 0);
    } catch (e) { /* ignore */ }
  }
  pictCache.set(icon, c);
  return c;
}
function drawPict15(icon, x, y) {
  if (icon == null || icon < 0 || icon > 15) return;
  ctx.drawImage(pict15Canvas(icon), Math.round(x), Math.round(y));
}

// original-style 3D button
function drawButton(x, y, w, h, label, opts = {}) {
  const hov = !!opts.hover && !opts.disabled, active = !!opts.active, dis = !!opts.disabled;
  const face = dis ? '#555555' : (active ? '#00aaaa' : '#aaaaaa');
  ctx.fillStyle = '#000000'; ctx.fillRect(x, y, w, h);
  ctx.fillStyle = face; ctx.fillRect(x + 1, y + 1, w - 2, h - 2);
  ctx.fillStyle = dis ? '#777777' : (active ? '#55ffff' : '#ffffff');
  ctx.fillRect(x + 1, y + 1, w - 2, 2); ctx.fillRect(x + 1, y + 1, 2, h - 2);
  ctx.fillStyle = dis ? '#333333' : (active ? '#007777' : '#555555');
  ctx.fillRect(x + 1, y + h - 3, w - 2, 2); ctx.fillRect(x + w - 3, y + 1, 2, h - 2);
  if (hov) { ctx.strokeStyle = '#ffff55'; ctx.lineWidth = 2; ctx.strokeRect(x + 1, y + 1, w - 2, h - 2); }
  if (label) {
    const ink = dis ? '#777777' : (active ? '#000060' : '#0000aa');
    GFX.text(ctx, label, x + w / 2, y + Math.floor((h - 8) / 2), { font: 1, color: ink, shadow: null, align: 'center' });
  }
  return hov;
}

function saveState() {
  try {
    const cleanSnakes = {};
    for (const id in app.snakes) {
      const { pwOk, _fresh, ...rest } = app.snakes[id];
      cleanSnakes[id] = rest;
    }
    const data = {
      snakes: cleanSnakes, order: app.order, slots: app.slots, workSlot: app.workSlot,
      bankScroll: app.bankScroll, soundOn: app.soundOn,
    };
    localStorage.setItem(STORE_KEY, JSON.stringify(data));
  } catch (e) { console.warn('save failed', e); }
}

function bankList() { return app.order.filter(id => !app.slots.includes(id)); }

function syncSnake(s) { s.ncards = s.cards.length; s.cards.forEach(c => normalizeCard(c)); }
function normalizeCard(c) {
  c.headRow = Math.max(0, Math.min(6, c.headRow | 0));
  c.headCol = Math.max(0, Math.min(6, c.headCol | 0));
  c.border = Math.max(0, Math.min(4, c.border | 0));
  if (!c.cells || c.cells.length !== 49) {
    const cells = []; for (let i = 0; i < 49; i++) cells.push([3, 0, 9]); c.cells = cells;
  }
  c.cells[c.headRow * 7 + c.headCol] = [c.cells[c.headRow * 7 + c.headCol][0] | 0, 0, 8];
}

// ============================== BOOT ==============================
let fileInput = null;
async function main() {
  await UI.loadAssets('assets/');
  const [snakes, help] = await Promise.all([
    fetch('assets/data/snakes.json').then(r => r.json()),
    fetch('assets/data/help.json').then(r => r.json()).catch(() => ({ ru: [], en: [] })),
  ]);
  helpData = help;
  let local = {};
  try { local = JSON.parse(localStorage.getItem(STORE_KEY) || '{}') || {}; } catch (e) { local = {}; }
  const saved = local.snakes || {};
  for (const s of snakes) {
    const { raw, ...rest } = s;
    rest.bundled = true;
    app.snakes[rest.id] = saved[rest.id] ? { ...rest, ...saved[rest.id], bundled: true, id: rest.id } : rest;
    app.order.push(rest.id);
  }
  for (const id in saved) {
    if (!app.snakes[id]) { app.snakes[id] = saved[id]; app.order.push(id); }
  }
  if (local.order && local.order.length) {
    const ord = local.order.filter(id => app.snakes[id]);
    for (const id of app.order) if (!ord.includes(id)) ord.push(id);
    app.order = ord;
  }
  for (const s of Object.values(app.snakes)) {
    if (!s.cards || !s.cards.length) s.cards = [makeEmptyCard(0)];
    syncSnake(s);
  }
  if (Array.isArray(local.slots) && local.slots.length === 4) {
    app.slots = local.slots.map(id => (id && app.snakes[id]) ? id : null);
  }
  app.workSlot = (local.workSlot | 0); if (app.workSlot < 0 || app.workSlot > 3) app.workSlot = 0;
  app.bankScroll = local.bankScroll | 0;
  app.soundOn = local.soundOn !== false;

  fileInput = document.createElement('input');
  fileInput.type = 'file'; fileInput.accept = '.snk,.SNK'; fileInput.style.display = 'none';
  document.body.appendChild(fileInput);
  fileInput.addEventListener('change', onImportFile);

  canvas.addEventListener('pointermove', (e) => { const p = toLogical(e); mouse.x = p.x; mouse.y = p.y; });
  canvas.addEventListener('pointerdown', (e) => { e.preventDefault(); const p = toLogical(e); mouse.x = p.x; mouse.y = p.y; onPointerDown(p.x, p.y); });
  canvas.addEventListener('pointerleave', () => { mouse.x = -100; mouse.y = -100; });
  canvas.addEventListener('wheel', onWheel, { passive: false });
  window.addEventListener('keydown', onKeyDown);
  initStageLayout();
  screen = 'title';
  requestAnimationFrame(frame);
}

// ---------- stage scaling: keep text readable on small windows / phones ----------
let zoomMul = 1, fitOnly = false;
function applyStageLayout() {
  const stageEl = document.getElementById('stage');
  if (!stageEl) return;
  const vw = window.innerWidth, vh = window.innerHeight;
  const full = !!document.fullscreenElement;
  const barH = 32;
  const fitW = Math.max(320, Math.min(vw - 8, (vh - barH - 16) * 640 / 350, 1280));
  // On narrow screens enlarge the stage to at least 1000px (page becomes scrollable) so the 8x8 font stays readable.
  const minW = (fitOnly || full) ? 0 : 1000;
  const base = Math.max(fitW, minW);
  const w = Math.round(Math.max(320, Math.min(4800, base * zoomMul)));
  stageEl.style.width = w + 'px';
  stageEl.style.maxWidth = 'none';
  const info = document.getElementById('zoom-info');
  if (info) info.textContent = 'МАСШТАБ ' + Math.round(w / fitW * 100) + '%';
  const hint = document.getElementById('hint');
  if (hint) hint.textContent = (fitW < 1000 && !fitOnly)
    ? 'Игра увеличена для читаемости текста — прокрутите страницу или нажмите «ПО РАЗМЕРУ»'
    : 'Змеиный бой (Gamos, 1992–1995) · HTML5-порт по декомпилированному SNAKE.EXE · мышь / клавиатура';
}
function initStageLayout() {
  const byId = (id) => document.getElementById(id);
  const btn = (id, fn) => { const b = byId(id); if (b) b.onclick = (e) => { fn(); if (e.currentTarget && e.currentTarget.blur) e.currentTarget.blur(); }; };
  btn('zoom-in', () => { zoomMul = Math.min(4, zoomMul * 1.25); fitOnly = false; applyStageLayout(); });
  btn('zoom-out', () => { zoomMul = Math.max(0.3, zoomMul / 1.25); fitOnly = false; applyStageLayout(); });
  btn('zoom-fit', () => { zoomMul = 1; fitOnly = true; applyStageLayout(); });
  btn('fs-btn', () => {
    if (document.fullscreenElement) { document.exitFullscreen && document.exitFullscreen(); }
    else if (document.documentElement.requestFullscreen) document.documentElement.requestFullscreen().catch(() => {});
  });
  window.addEventListener('resize', applyStageLayout);
  window.addEventListener('orientationchange', () => setTimeout(applyStageLayout, 150));
  document.addEventListener('fullscreenchange', applyStageLayout);
  applyStageLayout();
}

function toLogical(e) {
  const r = canvas.getBoundingClientRect();
  return { x: (e.clientX - r.left) / r.width * W, y: (e.clientY - r.top) / r.height * H };
}

function frame(ts) {
  const dt = Math.min(60, ts - (lastTs || ts)); lastTs = ts; nowMs = ts;
  if (screen === 'battle') updateBattle(dt);
  if (!UI.isDialogOpen()) draw();
  requestAnimationFrame(frame);
}

function onWheel(e) {
  if (UI.isDialogOpen()) return;
  if (screen === 'menu') {
    e.preventDefault();
    const list = bankList();
    const max = Math.max(0, list.length - BANK_ROWS);
    if (!max) return;
    app.bankScroll = Math.max(0, Math.min(max, app.bankScroll + (e.deltaY > 0 ? 1 : -1)));
    beep(460, 0.02);
  }
}

// ============================== INPUT ==============================
function onPointerDown(x, y) {
  if (UI.isDialogOpen()) return;
  switch (screen) {
    case 'title': screen = 'menu'; beep(660, 0.08); break;
    case 'menu': onMenuClick(x, y); break;
    case 'battle': onBattleClick(x, y); break;
    case 'editor': onEditorClick(x, y); break;
    case 'color': onColorClick(x, y); break;
    case 'help': onHelpClick(x, y); break;
    case 'passport': onPassportClick(x, y); break;
    case 'titles': case 'exit': screen = 'menu'; beep(440, 0.05); break;
  }
}

function onKeyDown(e) {
  if (UI.isDialogOpen()) return;
  const k = e.key;
  if (screen === 'title') { screen = 'menu'; beep(660, 0.08); return; }
  if (screen === 'battle') {
    if (k === ' ' || k === 'Enter') {
      e.preventDefault();
      if (bt.phase === 'over') { exitBattle(); }
      else if (bt.phase === 'intro') { bt.phase = 'ready'; }
      else if (bt.phase === 'ready') { bt.phase = 'run'; bt.acc = 0; beep(660, 0.07); }
      else if (bt.phase === 'run' && bt.slowMode) battleStep();
    } else if (k === 'Escape') {
      if (bt.phase === 'run') { bt.E.stop(); finishBattle(); } else exitBattle();
    } else if (k === 's' || k === 'S' || k === 'ы' || k === 'Ы') { toggleSound(); }
    return;
  }
  if (screen === 'editor') {
    if (k === 'Escape') { edSave(); screen = 'menu'; beep(440, 0.05); }
    else if (k === 'Tab') { e.preventDefault(); edCycleMode(); }
    else if (k === 'Enter') { edSave(); beep(660, 0.05); }
    return;
  }
  if (screen === 'color') {
    if (k === 'ArrowLeft') { colorState.sel = mod(colorState.sel - 1, COLOR_COUNT); beep(520, 0.04); }
    else if (k === 'ArrowRight') { colorState.sel = mod(colorState.sel + 1, COLOR_COUNT); beep(600, 0.04); }
    else if (k === 'ArrowUp') { colorState.sel = mod(colorState.sel - 5, COLOR_COUNT); beep(520, 0.04); }
    else if (k === 'ArrowDown') { colorState.sel = mod(colorState.sel + 5, COLOR_COUNT); beep(600, 0.04); }
    else if (k === 'Enter') colorSave();
    else if (k === 'Escape') { screen = 'menu'; beep(440, 0.05); }
    return;
  }
  if (screen === 'help') {
    if (k === 'ArrowLeft' || k === 'PageUp') helpNav(-1);
    else if (k === 'ArrowRight' || k === ' ' || k === 'PageDown' || k === 'Enter') { e.preventDefault(); helpNav(1); }
    else if (k === 'Escape') { screen = 'menu'; beep(440, 0.05); }
    return;
  }
  if (screen === 'passport') {
    if (k === 'Escape' || k === 'Enter') { screen = 'menu'; beep(440, 0.05); }
    return;
  }
  if (screen === 'titles' || screen === 'exit') { screen = 'menu'; return; }
}

// ============================== DRAW DISPATCH ==============================
function draw() {
  ctx.clearRect(0, 0, W, H);
  switch (screen) {
    case 'title': drawTitle(); break;
    case 'menu': drawMenu(); break;
    case 'battle': drawBattle(); break;
    case 'editor': drawEditor(); break;
    case 'color': drawColor(); break;
    case 'help': drawHelp(); break;
    case 'passport': drawPassport(); break;
    case 'titles': drawTitles(); break;
    case 'exit': drawExit(); break;
    default: ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H);
  }
}

// ============================== TITLE ==============================
function drawTitle() {
  UI.drawImg(ctx, 'plan1', 0, 0);
  const blink = Math.floor(nowMs / 450) % 2 === 0;
  UI.rect(ctx, 176, 300, 288, 18, '#000060', '#ffff55', 2);
  if (blink) GFX.text(ctx, 'НАЖМИТЕ ЛЮБУЮ КЛАВИШУ', 320, 305, { font: 1, color: '#ffff55', align: 'center' });
}

// ============================== MENU ==============================
const MENU_RECTS = {
  passport: [28, 22, 204, 128],
  battle: [238, 22, 204, 128],
  color: [28, 154, 204, 128],
  brain: [238, 154, 204, 128],
};
const MENU_CAPTIONS = { passport: 'ПАСПОРТ', battle: 'БОЙ', color: 'ЦВЕТ', brain: 'ИНТЕЛЛЕКТ' };
// right panel rows of RPLAN2.BLO: 4 working slots + 11 bank rows (bevelled 128x15 faces)
const SLOT_ROWS = [0, 1, 2, 3].map(i => ({ x: 494, y: 9 + 21 * i, w: 128, h: 15, hit: [490, 5 + 21 * i, 138, 21] }));
const BANK_Y0 = 115, BANK_PITCH = 21, BANK_ROWS = 10;
const BANK_ROW_RECTS = Array.from({ length: BANK_ROWS }, (_, i) => ({ x: 494, y: BANK_Y0 + BANK_PITCH * i, w: 128, h: 15, hit: [490, BANK_Y0 + BANK_PITCH * i - 4, 138, 21] }));
const BANK_UP = [516, 325, 48, 15], BANK_DOWN = [574, 325, 48, 15];
const BAR_RECTS = [[37, 284, 125, 20], [171, 284, 125, 20], [305, 284, 125, 20]];
const BAR_LABELS = ['ПОМОЩЬ', 'ТИТРЫ', 'ВЫХОД'];

function drawSnakeRow(row, snake, active, selected) {
  const { x, y, w, h } = row;
  if (!snake) {
    GFX.text(ctx, active ? 'РАБОЧАЯ ЯЧЕЙКА' : 'пусто', x + 3, y + 4, { font: 1, color: active ? '#0000aa' : '#555555', shadow: null });
    if (active) { ctx.strokeStyle = '#ffff55'; ctx.lineWidth = 2; ctx.strokeRect(x - 1, y - 1, w + 2, h + 2); }
    return;
  }
  // two original snake tiles (body + head) as a colour preview
  GFX.drawTile(ctx, snake.color, 1, 2, x + 2, y + 2);
  GFX.drawTile(ctx, snake.color, 0, 2, x + 17, y + 2);
  GFX.text(ctx, snake.name.slice(0, 7), x + 34, y + 4, { font: 1, color: selected ? '#ffff55' : '#0000aa', shadow: selected ? '#000000' : null });
  GFX.text(ctx, String(snake.rating), x + w - 2, y + 4, { font: 1, color: '#0000aa', shadow: null, align: 'right', maxChars: 4 });
  if (active || selected) { ctx.strokeStyle = '#ffff55'; ctx.lineWidth = 2; ctx.strokeRect(x - 1, y - 1, w + 2, h + 2); }
}

function drawMenu() {
  UI.drawImg(ctx, 'rplan2', 0, 0);
  // hover frames on the four big pictures
  for (const key in MENU_RECTS) {
    const r = MENU_RECTS[key];
    if (UI.inRect(mouse.x, mouse.y, r)) {
      ctx.strokeStyle = '#ffff55'; ctx.lineWidth = 2; ctx.strokeRect(r[0] + 1, r[1] + 1, r[2] - 2, r[3] - 2);
      UI.rect(ctx, r[0] + 22, r[1] + r[3] - 24, r[2] - 44, 16, '#000060', '#ffff55', 1);
      GFX.text(ctx, MENU_CAPTIONS[key], r[0] + r[2] / 2, r[1] + r[3] - 20, { font: 1, color: '#ffff55', align: 'center' });
    }
  }
  // working stack
  for (let i = 0; i < 4; i++) {
    const id = app.slots[i];
    drawSnakeRow(SLOT_ROWS[i], id ? app.snakes[id] : null, i === app.workSlot, false);
  }
  // bank
  const list = bankList();
  const maxScroll = Math.max(0, list.length - BANK_ROWS);
  if (app.bankScroll > maxScroll) app.bankScroll = maxScroll;
  if (app.bankScroll < 0) app.bankScroll = 0;
  for (let row = 0; row < BANK_ROWS; row++) {
    const id = list[app.bankScroll + row];
    drawSnakeRow(BANK_ROW_RECTS[row], id ? app.snakes[id] : null, false, app.selBank === id && !!id);
  }
  // scroll arrows (original MUNUP / MUNDOWN sprites)
  for (const [r, name] of [[BANK_UP, 'munup'], [BANK_DOWN, 'mundown']]) {
    const hov = UI.inRect(mouse.x, mouse.y, r);
    if (hov) UI.rect(ctx, r[0], r[1], r[2], r[3], '#000080', '#ffff55', 1);
    UI.drawImg(ctx, name, r[0] + 3, r[1] + 2);
  }
  const from = list.length ? app.bankScroll + 1 : 0;
  const to = Math.min(app.bankScroll + BANK_ROWS, list.length);
  UI.rect(ctx, 536, 340, 58, 10, '#000060', '#00aaaa', 1);
  GFX.text(ctx, `${from}-${to}/${list.length}`, 565, 341, { font: 1, color: '#ffff55', shadow: null, align: 'center' });

  // bottom buttons
  for (let i = 0; i < 3; i++) {
    const r = BAR_RECTS[i];
    const hov = UI.inRect(mouse.x, mouse.y, r);
    if (hov) { ctx.strokeStyle = '#ffff55'; ctx.lineWidth = 2; ctx.strokeRect(r[0] + 1, r[1] + 1, r[2] - 2, r[3] - 2); }
    GFX.text(ctx, BAR_LABELS[i], r[0] + r[2] / 2, r[1] + 6, { font: 1, color: hov ? '#000060' : '#0000aa', shadow: null, align: 'center' });
  }
  // status line above the pictures
  let hint;
  if (app.selBank) {
    const s = app.snakes[app.selBank];
    hint = `ВЫБРАНА: ${s.name} - УКАЖИТЕ ЯЧЕЙКУ 1-4`;
  } else if (workSnake()) {
    const s = workSnake();
    hint = `РАБОЧАЯ: ${s.name} - РЕЙТИНГ ${s.rating} - ${LEVEL_NAMES[s.level] || ''}`;
  } else {
    hint = 'ВЫБЕРИТЕ ЗМЕЮ ИЗ БАНКА ИЛИ СОЗДАЙТЕ НОВУЮ (ЯЧЕЙКА 1)';
  }
  GFX.text(ctx, hint, 232, 6, { font: 1, color: '#0000aa', shadow: null, align: 'center', maxChars: 46 });
}

function onMenuClick(x, y) {
  if (UI.inRect(x, y, MENU_RECTS.passport)) { actPassport(); return; }
  if (UI.inRect(x, y, MENU_RECTS.battle)) { actBattle(); return; }
  if (UI.inRect(x, y, MENU_RECTS.color)) { actColor(); return; }
  if (UI.inRect(x, y, MENU_RECTS.brain)) { actBrain(); return; }
  for (let i = 0; i < 4; i++) {
    if (UI.inRect(x, y, SLOT_ROWS[i].hit)) {
      if (app.selBank) {
        app.slots[i] = app.selBank; app.selBank = null; app.workSlot = i; beep(700, 0.07); saveState();
      } else if (app.slots[i]) {
        app.workSlot = i; beep(520, 0.05);
      } else if (i === app.workSlot) {
        newSnakeFlow('menu');
      } else {
        app.workSlot = i; beep(520, 0.05);
      }
      return;
    }
  }
  const list = bankList();
  for (let row = 0; row < BANK_ROWS; row++) {
    if (UI.inRect(x, y, BANK_ROW_RECTS[row].hit)) {
      const id = list[app.bankScroll + row];
      if (id) { app.selBank = (app.selBank === id) ? null : id; beep(620, 0.05); }
      return;
    }
  }
  if (UI.inRect(x, y, BANK_UP)) {
    app.bankScroll = Math.max(0, app.bankScroll - 1); beep(480, 0.05); return;
  }
  if (UI.inRect(x, y, BANK_DOWN)) {
    app.bankScroll = Math.min(Math.max(0, list.length - BANK_ROWS), app.bankScroll + 1); beep(480, 0.05); return;
  }
  if (UI.inRect(x, y, BAR_RECTS[0])) { openHelp(); return; }
  if (UI.inRect(x, y, BAR_RECTS[1])) { screen = 'titles'; beep(600, 0.06); return; }
  if (UI.inRect(x, y, BAR_RECTS[2])) { screen = 'exit'; beep(300, 0.15, 'sawtooth'); return; }
}

// ---------- menu actions ----------
async function checkAccess(snake) {
  if (!snake.password || snake.pwOk) return true;
  const res = await UI.dialogForm(`ПАРОЛЬ ЗМЕИ «${snake.name}»`, 'Змея защищена паролем. Введите пароль (или откройте без пароля в режиме порта).',
    [{ name: 'pass', label: 'Пароль', maxlength: 10, type: 'password' }],
    [{ id: 'ok', label: 'ВОЙТИ', primary: true }, { id: 'bypass', label: 'БЕЗ ПАРОЛЯ' }, { id: 'cancel', label: 'ОТМЕНА' }]);
  if (res.button === 'cancel') return false;
  if (res.button === 'bypass') { snake.pwOk = true; return true; }
  if ((res.values.pass || '') === snake.password) { snake.pwOk = true; beep(880, 0.07); return true; }
  await UI.dialogInfo('Неверный пароль', 'Пароль не подходит.');
  return false;
}

async function newSnakeFlow(next) {
  const res = await UI.dialogForm('НОВАЯ ЗМЕЯ', 'Введите имя змеи (латиницей или кириллицей, до 8 символов) и, при желании, пароль.',
    [
      { name: 'name', label: 'Имя', maxlength: 8, placeholder: 'SNAKE' },
      { name: 'pass', label: 'Пароль', maxlength: 10 },
      { name: 'pass2', label: 'Повтор', maxlength: 10 },
    ], [{ id: 'ok', label: 'СОЗДАТЬ', primary: true }, { id: 'cancel', label: 'ОТМЕНА' }]);
  if (res.button !== 'ok') return null;
  const name = (res.values.name || '').trim().toUpperCase();
  if (!name) { await UI.dialogInfo('Ошибка', 'Имя не может быть пустым.'); return null; }
  if ((res.values.pass || '') !== (res.values.pass2 || '')) { await UI.dialogInfo('Ошибка', 'Пароли не совпадают.'); return null; }
  const existing = app.order.find(id => (app.snakes[id].name || '').toUpperCase() === name);
  if (existing) {
    app.slots[app.workSlot] = existing; app.selBank = null; saveState();
    await UI.dialogInfo('Змея уже существует', `Змея «${name}» загружена из банка в рабочую ячейку.`);
    return app.snakes[existing];
  }
  const today = new Date();
  const date = `${String(today.getDate()).padStart(2, '0')}.${String(today.getMonth() + 1).padStart(2, '0')}.${String(today.getFullYear()).slice(-2)}`;
  let id = name, n = 2;
  while (app.snakes[id]) id = name + '_' + (n++);
  const snake = {
    id, name, date, author: '', motto: '', comment: '', level: 0, rounds: 0, rating: 1000,
    password: res.values.pass || '', color: Math.floor(Math.random() * COLOR_COUNT),
    cards: [makeEmptyCard(0)], ncards: 1, bundled: false, pwOk: true, _fresh: true,
  };
  app.snakes[id] = snake; app.order.push(id); app.slots[app.workSlot] = id; app.selBank = null;
  saveState(); beep(880, 0.1);
  return snake;
}

async function chooseLevel(snake) {
  const res = await UI.dialogForm('УРОВЕНЬ СЛОЖНОСТИ', 'Выберите уровень инструментов программирования для новой змеи:',
    [], [
      { id: '0', label: 'НОВИЧОК', primary: true },
      { id: '1', label: 'ЛЮБИТЕЛЬ' },
      { id: '2', label: 'ПРОФЕССИОНАЛ' },
      { id: 'cancel', label: 'ОТМЕНА' },
    ],
    '<div class="dlg-note">НОВИЧОК: обычные элементы и КРОМЕ. ЛЮБИТЕЛЬ: + ИЛИ-ЦВЕТ. ПРОФЕССИОНАЛ: все цвета, сдвиг головы и цвет рамки.</div>');
  if (res.button === 'cancel') return null;
  snake.level = parseInt(res.button, 10);
  return snake.level;
}

async function actPassport() {
  let snake = workSnake();
  if (!snake) { snake = await newSnakeFlow('passport'); if (!snake) return; }
  if (snake._fresh) { delete snake._fresh; saveState(); }
  if (!(await checkAccess(snake))) return;
  openPassport(snake);
}
async function actColor() {
  let snake = workSnake();
  if (!snake) { snake = await newSnakeFlow('color'); if (!snake) return; }
  if (snake._fresh) { delete snake._fresh; saveState(); }
  if (!(await checkAccess(snake))) return;
  openColor(snake);
}
async function actBrain() {
  let snake = workSnake();
  if (!snake) {
    snake = await newSnakeFlow('brain'); if (!snake) return;
  }
  if (!(await checkAccess(snake))) return;
  if (snake._fresh) {
    const lv = await chooseLevel(snake);
    if (lv === null) return;
    delete snake._fresh; saveState();
  }
  openEditor(snake);
}
async function actBattle() {
  const ids = app.slots.filter(Boolean);
  if (!ids.length) { await UI.dialogInfo('Бой', 'В рабочей стопке нет змей. Сначала выберите змей из банка и вставьте их в ячейки 1–4.'); return; }
  startBattle(app.slots.slice());
}
async function actNewPassword() {
  const snake = workSnake();
  if (!snake) { await UI.dialogInfo('Новый пароль', 'Сначала выберите змею в рабочую ячейку.'); return; }
  if (!(await checkAccess(snake))) return;
  const res = await UI.dialogForm(`НОВЫЙ ПАРОЛЬ «${snake.name}»`, 'Введите новый пароль (до 10 символов). Пустой пароль снимает защиту.',
    [{ name: 'p1', label: 'Новый', maxlength: 10 }, { name: 'p2', label: 'Повтор', maxlength: 10 }],
    [{ id: 'ok', label: 'СОХРАНИТЬ', primary: true }, { id: 'cancel', label: 'ОТМЕНА' }]);
  if (res.button !== 'ok') return;
  if ((res.values.p1 || '') !== (res.values.p2 || '')) { await UI.dialogInfo('Ошибка', 'Пароли не совпадают.'); return; }
  snake.password = res.values.p1 || ''; snake.pwOk = true; saveState();
  await UI.dialogInfo('Пароль изменён', snake.password ? 'Новый пароль установлен.' : 'Защита паролем снята.');
}

// ============================== PASSPORT (canvas, RPASOPEN.BLO) ==============================
let pp = null;
const PP_FIELDS = {
  author: [410, 64, 214, 18],
  motto: [410, 90, 214, 18],
  comment: [410, 116, 214, 18],
};
const PP_BTNS = [
  { id: 'pass', rect: [410, 212, 214, 22], label: 'СМЕНИТЬ ПАРОЛЬ' },
  { id: 'export', rect: [410, 238, 214, 22], label: 'СКАЧАТЬ .SNK' },
  { id: 'import', rect: [410, 264, 214, 22], label: 'ЗАГРУЗИТЬ .SNK' },
  { id: 'close', rect: [410, 290, 214, 22], label: 'ЗАКРЫТЬ' },
];
function openPassport(snake) { pp = { snake }; screen = 'passport'; beep(600, 0.06); }

function drawPassport() {
  if (!pp) { screen = 'menu'; return; }
  const s = pp.snake;
  ctx.fillStyle = '#000060'; ctx.fillRect(0, 0, W, H);
  UI.rect(ctx, 3, 3, W - 6, H - 6, null, '#000000', 4);
  UI.rect(ctx, 6, 6, W - 12, H - 12, null, '#00aaaa', 2);
  UI.rect(ctx, 9, 9, W - 18, H - 18, null, '#55ffff', 1);
  GFX.text(ctx, 'ПАСПОРТ ЗМЕИ', 320, 15, { font: 1, color: '#ffff55', scale: 2, align: 'center' });
  // original passport art (187x108) at 2x
  const px = 28, py = 46;
  UI.drawImg(ctx, 'rpasopen', px, py, 374, 216);
  // values over the art
  GFX.text(ctx, s.name, 114, 75, { font: 1, color: '#000000', shadow: '#ffffff', maxChars: 10 });
  GFX.text(ctx, String(s.rating), 163, 136, { font: 1, color: '#000000', shadow: '#ffffff', maxChars: 4 });
  GFX.text(ctx, s.comment || '—', 48, 183, { font: 1, color: '#000000', shadow: '#ffffff', maxChars: 17 });
  // colour swatch (top-right box of RPASOPEN) with a snake head tile
  const pal = snakeColors(s.color);
  UI.rect(ctx, 348, 64, 32, 28, pal[0], '#0000aa', 1);
  GFX.drawTile(ctx, s.color, 0, 2, 356, 72);
  // 3x3 card grid (cells 32x20 at 206+40c, 88+26r)
  for (let i = 0; i < 9; i++) {
    const card = s.cards[i]; if (!card) continue;
    const gx = 206 + (i % 3) * 40, gy = 88 + Math.floor(i / 3) * 26;
    for (let r = 0; r < 7; r++) for (let c = 0; c < 7; c++) {
      const cell = card.cells[r * 7 + c];
      if (cell[2] === 9) continue;
      const info = ELEM_INFO[cell[0]] || ELEM_INFO[3];
      ctx.fillStyle = (cell[1] & 1) ? '#ff5555' : info.color;
      ctx.fillRect(gx + 2 + c * 4, gy + 3 + r * 2, 4, 2);
    }
  }
  // right column: editable dossier fields + stats
  GFX.text(ctx, 'АВТОР:', 410, 52, { font: 1, color: '#ffff55', shadow: null });
  GFX.text(ctx, s.author || '—', 412, 68, { font: 1, color: '#ffffff', maxChars: 17 });
  GFX.text(ctx, 'ДЕВИЗ:', 410, 78, { font: 1, color: '#ffff55', shadow: null });
  GFX.text(ctx, s.motto || '—', 412, 94, { font: 1, color: '#ffffff', maxChars: 21 });
  GFX.text(ctx, 'ДОСЬЕ:', 410, 104, { font: 1, color: '#ffff55', shadow: null });
  GFX.text(ctx, s.comment || '—', 412, 120, { font: 1, color: '#ffffff', maxChars: 20 });
  for (const key of Object.keys(PP_FIELDS)) {
    const r = PP_FIELDS[key];
    if (UI.inRect(mouse.x, mouse.y, r)) UI.rect(ctx, r[0] - 2, r[1] - 1, r[2] + 4, r[3] + 2, null, '#55ffff', 1);
  }
  GFX.text(ctx, `БОЁВ: ${s.rounds}   КАРТ: ${s.cards.length}`, 410, 140, { font: 1, color: '#55ffff', shadow: null });
  GFX.text(ctx, `УРОВЕНЬ: ${LEVEL_NAMES[s.level] || '—'}`, 410, 152, { font: 1, color: '#55ffff', shadow: null });
  GFX.text(ctx, `ПАРОЛЬ: ${s.password ? 'ЕСТЬ' : 'НЕТ'}`, 410, 164, { font: 1, color: '#55ffff', shadow: null });
  GFX.text(ctx, `ЦВЕТ: ${mod(s.color | 0, COLOR_COUNT) + 1}`, 410, 176, { font: 1, color: '#55ffff', shadow: null });
  GFX.text(ctx, COLOR_NAMES[mod(s.color | 0, COLOR_COUNT)] || '', 410, 188, { font: 1, color: '#aaaaaa', shadow: null, maxChars: 19 });
  GFX.text(ctx, `ДАТА: ${s.date || '—'}`, 410, 200, { font: 1, color: '#55ffff', shadow: null, maxChars: 19 });
  // buttons
  for (const b of PP_BTNS) {
    drawButton(b.rect[0], b.rect[1], b.rect[2], b.rect[3], b.label, { hover: UI.inRect(mouse.x, mouse.y, b.rect) });
  }
  GFX.text(ctx, 'КЛИК ПО ПОЛЮ АВТОР/ДЕВИЗ/ДОСЬЕ — РЕДАКТИРОВАТЬ. ESC — ВЫХОД.', 320, 326, { font: 1, color: '#55ffff', shadow: null, align: 'center', maxChars: 72 });
}

async function editPassportField(key) {
  const s = pp.snake;
  const meta = { author: ['АВТОР', 17], motto: ['ДЕВИЗ', 21], comment: ['ДОСЬЕ', 20] }[key];
  const res = await UI.dialogForm(meta[0], 'Введите текст (до ' + meta[1] + ' символов):',
    [{ name: 'v', label: meta[0], value: s[key] || '', maxlength: meta[1] }],
    [{ id: 'ok', label: 'СОХРАНИТЬ', primary: true }, { id: 'cancel', label: 'ОТМЕНА' }]);
  if (res.button !== 'ok') return;
  s[key] = (res.values.v || '').slice(0, meta[1]);
  saveState(); beep(880, 0.06);
}

async function onPassportClick(x, y) {
  if (!pp) return;
  const s = pp.snake;
  for (const b of PP_BTNS) {
    if (!UI.inRect(x, y, b.rect)) continue;
    if (b.id === 'close') { screen = 'menu'; beep(440, 0.05); }
    else if (b.id === 'pass') { await actNewPassword(); }
    else if (b.id === 'export') { exportSnake(s); }
    else if (b.id === 'import') { if (fileInput) { fileInput.value = ''; fileInput.click(); } }
    return;
  }
  for (const key of Object.keys(PP_FIELDS)) {
    if (UI.inRect(x, y, PP_FIELDS[key])) { await editPassportField(key); return; }
  }
  // "Досье" box on the RPASOPEN art
  if (x >= 40 && x < 196 && y >= 160 && y < 208) { await editPassportField('comment'); return; }
}

function exportSnake(snake) {
  const bytes = encodeSnakeFile(snake);
  const blob = new Blob([bytes], { type: 'application/octet-stream' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = (snake.name || 'snake') + '.snk';
  document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  beep(880, 0.08);
}

async function onImportFile(ev) {
  const file = ev.target.files && ev.target.files[0]; if (!file) return;
  const snake = pp && pp.snake;
  if (!snake) return;
  try {
    const buf = await file.arrayBuffer();
    const d = decodeSnakeFile(new Uint8Array(buf));
    for (const k of ['name', 'date', 'author', 'motto', 'comment', 'level', 'rounds', 'rating', 'password', 'color', 'cards', 'ncards']) snake[k] = d[k];
    snake.cards.forEach(normalizeCard); syncSnake(snake); saveState(); beep(880, 0.1);
  } catch (err) {
    await UI.dialogInfo('Ошибка импорта', 'Не удалось прочитать файл .SNK: ' + err.message);
  }
}

// ============================== COLOR SCREEN ==============================
let colorState = null;
function openColor(snake) { colorState = { snake, sel: mod(snake.color | 0, COLOR_COUNT) }; screen = 'color'; }
function colorSave() { colorState.snake.color = colorState.sel; saveState(); beep(880, 0.08); screen = 'menu'; }
const COLOR_SW = Array.from({ length: COLOR_COUNT }, (_, i) => [310 + (i % 5) * 56, 46 + Math.floor(i / 5) * 48, 54, 44]);
const COLOR_UP_RECT = [600, 46, 20, 20], COLOR_DOWN_RECT = [600, 220, 20, 20];
const COLOR_SAVE = [150, 306, 140, 26], COLOR_BACK = [350, 306, 140, 26];

// sample snake path for the preview (tail -> head): [col, row, dir]
const SAMPLE_PATH = [];
(function () {
  for (let c = 1; c <= 7; c++) SAMPLE_PATH.push([c, 15, 2]);
  for (let r = 14; r >= 11; r--) SAMPLE_PATH.push([7, r, 3]);
  for (let c = 8; c <= 13; c++) SAMPLE_PATH.push([c, 11, 2]);
  for (let r = 12; r <= 17; r++) SAMPLE_PATH.push([13, r, 1]);
})();

function drawColor() {
  ctx.fillStyle = '#000060'; ctx.fillRect(0, 0, W, H);
  UI.rect(ctx, 3, 3, W - 6, H - 6, null, '#000000', 4);
  UI.rect(ctx, 6, 6, W - 12, H - 12, null, '#00aaaa', 2);
  UI.rect(ctx, 9, 9, W - 18, H - 18, null, '#55ffff', 1);
  GFX.text(ctx, `ВЫБОР ЦВЕТА ЗМЕИ «${colorState.snake.name}»`, 320, 15, { font: 1, color: '#ffff55', scale: 2, align: 'center', maxChars: 36 });
  // preview panel
  UI.rect(ctx, 22, 42, 284, 242, '#000030', '#00aaaa', 2);
  const ox = 58, oy = 92;
  const n = SAMPLE_PATH.length;
  for (let i = 0; i < n; i++) {
    const [c, r, d] = SAMPLE_PATH[i];
    let state;
    if (i === 0) state = 2;
    else if (i === n - 1) state = 0;
    else { const dn = SAMPLE_PATH[i + 1][2]; state = (d === dn) ? 1 : (dn === ((d + 3) & 3) ? 4 : 3); }
    GFX.drawTile(ctx, colorState.sel, state, d, ox + (c - 1) * 16, oy + (r - 11) * 11);
  }
  GFX.text(ctx, 'ОБРАЗЕЦ ЗМЕИ НА ПОЛЕ', 164, 204, { font: 1, color: '#55ffff', shadow: null, align: 'center' });
  GFX.text(ctx, `ЦВЕТ № ${colorState.sel + 1}`, 164, 224, { font: 1, color: '#ffff55', align: 'center' });
  GFX.text(ctx, COLOR_NAMES[colorState.sel] || '', 164, 240, { font: 1, color: '#ffffff', shadow: null, align: 'center', maxChars: 30 });
  // 20 colour swatches: mini snake (tail + body + head) drawn from original tiles
  for (let i = 0; i < COLOR_COUNT; i++) {
    const [x, y, w, h] = COLOR_SW[i];
    const sel = colorState.sel === i, hov = UI.inRect(mouse.x, mouse.y, [x, y, w, h]);
    UI.rect(ctx, x, y, w, h, sel ? '#0000aa' : (hov ? '#000080' : '#000040'), sel ? '#ffff55' : '#00aaaa', sel ? 2 : 1);
    GFX.drawSnakePreview(ctx, i, x + 5, y + 9, 3, 2);
    GFX.text(ctx, String(i + 1), x + w / 2, y + 26, { font: 1, color: sel ? '#ffff55' : '#ffffff', shadow: null, align: 'center' });
  }
  // arrows (original COL-UP / COLDOWN sprites)
  for (const [r, name] of [[COLOR_UP_RECT, 'col-up'], [COLOR_DOWN_RECT, 'coldown']]) {
    const hov = UI.inRect(mouse.x, mouse.y, r);
    UI.rect(ctx, r[0], r[1], r[2], r[3], hov ? '#0000aa' : '#000060', '#ffff55', 1);
    UI.drawImg(ctx, name, r[0] + 4, r[1] + 2);
  }
  GFX.text(ctx, 'СТРЕЛКИ — ВЫБОР ЦВЕТА - ENTER — СОХРАНИТЬ - ESC — НАЗАД', 320, 292, { font: 1, color: '#55ffff', shadow: null, align: 'center', maxChars: 56 });
  drawButton(COLOR_SAVE[0], COLOR_SAVE[1], COLOR_SAVE[2], COLOR_SAVE[3], 'СОХРАНИТЬ', { hover: UI.inRect(mouse.x, mouse.y, COLOR_SAVE) });
  drawButton(COLOR_BACK[0], COLOR_BACK[1], COLOR_BACK[2], COLOR_BACK[3], 'НАЗАД', { hover: UI.inRect(mouse.x, mouse.y, COLOR_BACK) });
}
function onColorClick(x, y) {
  for (let i = 0; i < COLOR_COUNT; i++) if (UI.inRect(x, y, COLOR_SW[i])) { colorState.sel = i; beep(620, 0.05); return; }
  if (UI.inRect(x, y, COLOR_UP_RECT)) { colorState.sel = mod(colorState.sel - 1, COLOR_COUNT); beep(520, 0.05); return; }
  if (UI.inRect(x, y, COLOR_DOWN_RECT)) { colorState.sel = mod(colorState.sel + 1, COLOR_COUNT); beep(600, 0.05); return; }
  if (UI.inRect(x, y, COLOR_SAVE)) { colorSave(); return; }
  if (UI.inRect(x, y, COLOR_BACK)) { screen = 'menu'; beep(440, 0.05); return; }
}

// ============================== EDITOR ==============================
// 9 card slots (3x3), each an original OPNCARD.BLO frame (131x90, 7x7 cells of 18x12 pitch)
const CARD_X0 = 24, CARD_Y0 = 26, CARD_DX = 145, CARD_DY = 104, CARD_W = 131, CARD_H = 90;
const CARD_RECTS = Array.from({ length: 9 }, (_, i) => [CARD_X0 + (i % 3) * CARD_DX, CARD_Y0 + Math.floor(i / 3) * CARD_DY, CARD_W, CARD_H]);
const SYMBOL_BTN = [];
for (let i = 0; i < 9; i++) SYMBOL_BTN.push([476 + (i % 3) * 52, 52 + Math.floor(i / 3) * 30, 50, 28]);
const SYMBOL_LABELS = ['ПУСТО', 'СТЕНА', 'ЯБЛОКО', 'ХВ.ВР.', 'ХВ.СВ.', 'ТЕЛ.ВР', 'ТЕЛ.СВ', 'ГОЛ.ВР', 'ГОЛ.СВ'];
const COLOR_BTN = [0, 1, 2, 3, 4].map(i => [476 + i * 31, 157, 30, 30]);
const EXCEPT_BTN = [476, 191, 74, 18];
const BORDER_BTN = [0, 1, 2, 3, 4].map(i => [557 + i * 15, 191, 14, 18]);
const MODE_BTN = [[476, 222, 50, 20], [528, 222, 50, 20], [580, 222, 50, 20]];
const ED_SAVE_BTN = [476, 244, 156, 20];
const ED_EXIT_BTN = [476, 266, 156, 20];
const ED_CLEAR_BTN = [476, 288, 156, 20];
const ED_MODES = ['edit', 'insert', 'delete'];
const ED_MODE_LABELS = ['ПРАВКА', 'ВСТАВ.', 'УДАЛ.'];
let ed = null;

function openEditor(snake) {
  ed = {
    snake, level: snake.level | 0, cards: snake.cards.map(cloneCard), sel: 0, mode: 'edit',
    brush: { e: 3, f: 0, x: 9 }, msg: '',
  };
  if (!ed.cards.length) ed.cards.push(makeEmptyCard(0));
  if (ed.level < 2) ed.cards.forEach(c => { c.border = ed.level === 0 ? 0 : c.border; });
  screen = 'editor';
}
function edSave() {
  if (!ed) return;
  const s = ed.snake;
  s.cards = ed.cards.map(cloneCard); s.level = ed.level; syncSnake(s); saveState();
  ed.msg = 'СОХРАНЕНО В БАНК';
}
function edCycleMode() { ed.mode = ED_MODES[(ED_MODES.indexOf(ed.mode) + 1) % 3]; ed.msg = ''; beep(520, 0.05); }

function drawCardCell(cell, x, y, isHead) {
  // x,y = interior origin (17x11 cell), icon is 16x12 drawn at x+1
  if (cell[2] !== 9) {
    drawPict15(EXPECTED_ICON[cell[2]], x + 1, y);
    const info = ELEM_INFO[cell[0]] || ELEM_INFO[3];
    ctx.fillStyle = info.color;
    if (info.kind === 'OR') {
      ctx.beginPath(); ctx.arc(x + 14, y + 8, 2.6, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#000000'; ctx.lineWidth = 1; ctx.stroke();
    } else {
      ctx.fillRect(x + 11, y + 6, 5, 5);
      ctx.strokeStyle = '#000000'; ctx.strokeRect(x + 11.5, y + 6.5, 4, 4);
    }
  }
  if (cell[1] & 1) {
    ctx.strokeStyle = '#ff5555'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(x + 2, y + 1); ctx.lineTo(x + 15, y + 10); ctx.moveTo(x + 15, y + 1); ctx.lineTo(x + 2, y + 10); ctx.stroke();
  }
  if (isHead) { ctx.strokeStyle = '#ffff55'; ctx.lineWidth = 1; ctx.strokeRect(x + 0.5, y + 0.5, 16, 10); }
}

function drawEditor() {
  UI.drawImg(ctx, 'plan3', 0, 0);
  // darken the left part slightly to separate cards from the battle background
  UI.rect(ctx, 0, 0, 468, H, 'rgba(0,0,32,0.55)', null);
  for (let i = 0; i < 9; i++) {
    const [cx, cy, cw, ch] = CARD_RECTS[i]; const card = ed.cards[i];
    if (card) {
      const isSel = i === ed.sel;
      UI.drawImg(ctx, 'opncard', cx, cy);
      for (let r = 0; r < 7; r++) for (let c = 0; c < 7; c++) {
        const isHead = (r === card.headRow && c === card.headCol);
        drawCardCell(card.cells[r * 7 + c], cx + 3 + c * 18, cy + 3 + r * 12, isHead);
      }
      // card frame: selected = yellow, otherwise card border colour
      ctx.strokeStyle = isSel ? '#ffff55' : BORDER_COLORS[card.border];
      ctx.lineWidth = isSel ? 2 : 1;
      ctx.strokeRect(cx - 1, cy - 1, cw + 2, ch + 2);
      if (isSel) { ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1; ctx.strokeRect(cx - 3, cy - 3, cw + 6, ch + 6); }
      GFX.text(ctx, `КАРТА ${i + 1}`, cx + 2, cy - 10, { font: 1, color: isSel ? '#ffff55' : '#ffffff' });
      // border colour chip
      UI.rect(ctx, cx + cw - 10, cy - 10, 8, 8, BORDER_COLORS[card.border], '#000000', 1);
      if (ed.mode === 'delete' && UI.inRect(mouse.x, mouse.y, [cx, cy, cw, ch])) {
        UI.rect(ctx, cx, cy, cw, ch, 'rgba(255,0,0,0.35)', '#ff5555', 2);
      }
    } else {
      UI.rect(ctx, cx, cy, cw, ch, 'rgba(0,0,32,0.6)', '#005555', 1);
      if (ed.mode === 'insert' && UI.inRect(mouse.x, mouse.y, [cx, cy, cw, ch])) {
        UI.rect(ctx, cx, cy, cw, ch, 'rgba(0,255,0,0.15)', '#55ff55', 2);
        GFX.text(ctx, '+', cx + cw / 2, cy + ch / 2 - 8, { font: 1, color: '#55ff55', scale: 2, align: 'center' });
      }
    }
  }
  // right panel
  UI.rect(ctx, 470, 4, 166, 342, '#000060', '#00aaaa', 2);
  UI.rect(ctx, 473, 7, 160, 336, null, '#000080', 1);
  GFX.text(ctx, ed.snake.name.slice(0, 9), 477, 10, { font: 1, color: '#ffff55', maxChars: 9 });
  UI.drawImg(ctx, ['novice', 'advanced', 'expert'][ed.level] || 'novice', 611, 8);
  GFX.text(ctx, `УРОВ.: ${LEVEL_NAMES[ed.level] || ''}`, 477, 22, { font: 1, color: '#55ffff', shadow: null, maxChars: 19 });
  GFX.text(ctx, `КАРТ: ${ed.cards.length}/9`, 477, 33, { font: 1, color: '#ffffff', shadow: null });
  // symbols
  GFX.text(ctx, 'СИМВОЛ:', 477, 43, { font: 1, color: '#ffff55', shadow: null });
  for (let x = 0; x <= 8; x++) {
    const r = SYMBOL_BTN[x]; const hov = UI.inRect(mouse.x, mouse.y, r); const act = ed.brush.x === x;
    const disabled = (x === 8 && ed.level < 2);
    UI.rect(ctx, r[0], r[1], r[2], r[3], act ? '#0000aa' : (hov && !disabled ? '#000080' : '#000040'), act ? '#ffff55' : '#00aaaa', act ? 2 : 1);
    drawPict15(EXPECTED_ICON[x], r[0] + 17, r[1] + 2);
    GFX.text(ctx, SYMBOL_LABELS[x], r[0] + r[2] / 2, r[1] + 17, { font: 1, color: disabled ? '#555555' : (act ? '#ffff55' : '#ffffff'), shadow: null, align: 'center' });
  }
  // element colours
  GFX.text(ctx, 'ЦВЕТ ЭЛЕМЕНТА:', 477, 146, { font: 1, color: '#ffff55', shadow: null });
  const elemAllowed = (e) => ed.level === 2 || (ed.level === 1 ? (e === 2 || e === 3) : e === 3);
  for (let e = 0; e < 5; e++) {
    const r = COLOR_BTN[e]; const hov = UI.inRect(mouse.x, mouse.y, r); const act = ed.brush.e === e; const ok = elemAllowed(e);
    UI.rect(ctx, r[0], r[1], r[2], r[3], act ? '#0000aa' : (hov && ok ? '#000080' : '#000040'), act ? '#ffff55' : '#00aaaa', act ? 2 : 1);
    const info = ELEM_INFO[e];
    ctx.fillStyle = ok ? info.color : '#444444';
    if (info.kind === 'OR') { ctx.beginPath(); ctx.arc(r[0] + 15, r[1] + 10, 6, 0, Math.PI * 2); ctx.fill(); }
    else ctx.fillRect(r[0] + 8, r[1] + 4, 14, 12);
    GFX.text(ctx, ['И1', 'ОР1', 'ОР2', 'ОБ', 'И2'][e], r[0] + 15, r[1] + 19, { font: 1, color: ok ? (act ? '#ffff55' : '#ffffff') : '#555555', shadow: null, align: 'center' });
  }
  // КРОМЕ
  {
    const r = EXCEPT_BTN; const hov = UI.inRect(mouse.x, mouse.y, r); const ok = ed.level >= 1; const act = ed.brush.f === 1;
    UI.rect(ctx, r[0], r[1], r[2], r[3], act ? '#aa0000' : (hov && ok ? '#000080' : '#000040'), act ? '#ff5555' : '#00aaaa', act ? 2 : 1);
    GFX.text(ctx, 'КРОМЕ', r[0] + r[2] / 2, r[1] + 5, { font: 1, color: ok ? (act ? '#ffffff' : '#ffff55') : '#555555', align: 'center', shadow: act ? '#000000' : null });
  }
  // card border colours (expert)
  for (let b = 0; b < 5; b++) {
    const r = BORDER_BTN[b]; const ok = ed.level === 2; const card = ed.cards[ed.sel]; const act = card && card.border === b;
    UI.rect(ctx, r[0], r[1], r[2], r[3], ok ? BORDER_COLORS[b] : '#333333', act ? '#ffffff' : '#00aaaa', act ? 2 : 1);
  }
  GFX.text(ctx, 'РАМКА КАРТЫ', 477, 212, { font: 1, color: ed.level === 2 ? '#ffff55' : '#555555', shadow: null, maxChars: 20 });
  // mode buttons
  for (let m = 0; m < 3; m++) {
    const r = MODE_BTN[m];
    drawButton(r[0], r[1], r[2], r[3], ED_MODE_LABELS[m], { hover: UI.inRect(mouse.x, mouse.y, r), active: ed.mode === ED_MODES[m] });
  }
  // save / exit / clear
  for (const [r, label] of [[ED_SAVE_BTN, 'СОХРАНИТЬ'], [ED_EXIT_BTN, 'ОСНОВНОЕ МЕНЮ'], [ED_CLEAR_BTN, 'ОЧИСТИТЬ КАРТУ']]) {
    drawButton(r[0], r[1], r[2], r[3], label, { hover: UI.inRect(mouse.x, mouse.y, r) });
  }
  // message / help (wrapped to panel width, font 2)
  const helpText = ed.msg ? ed.msg : (ed.mode === 'edit'
    ? 'Клик по клетке:\nпоставить символ.\nПовторный - стереть'
    : (ed.mode === 'insert' ? 'Клик по карте:\nвставить копию\nперед ней (до 9).' : 'Клик по карте:\nудалить её\n(минимум 1 карта).'));
  const lines = GFX.wrapText(helpText, 154, 1).slice(0, 3);
  lines.forEach((l, i) => GFX.text(ctx, l, 477, 312 + i * 9, { font: 1, color: ed.msg ? '#55ff55' : '#aaaaaa', shadow: null, maxChars: 19 }));
}

function elemAllowedInEditor(e) { return ed.level === 2 || (ed.level === 1 ? (e === 2 || e === 3) : e === 3); }

function applyBrush(card, r, c) {
  const idx = r * 7 + c; const cell = card.cells[idx];
  const isHead = (card.headRow === r && card.headCol === c);
  if (ed.brush.x === 8) {
    if (ed.level < 2) { ed.msg = 'СДВИГ ГОЛОВЫ - ТОЛЬКО ПРОФЕССИОНАЛ'; beep(200, 0.08); return; }
    if (isHead) { ed.msg = 'ГОЛОВА УЖЕ ЗДЕСЬ'; return; }
    const old = card.cells[card.headRow * 7 + card.headCol];
    old[0] = 3; old[1] = 0; old[2] = 9;
    cell[0] = 3; cell[1] = 0; cell[2] = 8;
    card.headRow = r; card.headCol = c; ed.msg = 'ГОЛОВА ПЕРЕНЕСЕНА'; beep(760, 0.05); return;
  }
  if (isHead) { ed.msg = 'КЛЕТКА ГОЛОВЫ: ДВИГАЙТЕ СИМВОЛОМ ГОЛ.СВ'; beep(200, 0.08); return; }
  if (ed.brush.x === 9 || (cell[0] === ed.brush.e && cell[1] === ed.brush.f && cell[2] === ed.brush.x)) {
    cell[0] = 3; cell[1] = 0; cell[2] = 9;
  } else {
    cell[0] = ed.brush.e; cell[1] = ed.brush.f; cell[2] = ed.brush.x;
  }
  ed.msg = ''; beep(620, 0.03);
}

function onEditorClick(x, y) {
  if (x >= 470) { onEditorPanel(x, y); return; }
  for (let i = 0; i < 9; i++) {
    const [cx, cy, cw, ch] = CARD_RECTS[i];
    if (!UI.inRect(x, y, [cx - 3, cy - 3, cw + 6, ch + 6])) continue;
    if (ed.mode === 'insert') {
      if (ed.cards.length >= 9) { ed.msg = 'УЖЕ 9 КАРТ - БОЛЬШЕ НЕЛЬЗЯ'; beep(200, 0.08); return; }
      const at = Math.min(i, ed.cards.length);
      const src = ed.cards[Math.min(ed.sel, ed.cards.length - 1)] || makeEmptyCard(0);
      ed.cards.splice(at, 0, cloneCard(src)); ed.sel = at; ed.mode = 'edit'; ed.msg = `КАРТА ВСТАВЛЕНА (${at + 1})`; beep(760, 0.06); return;
    }
    if (ed.mode === 'delete') {
      if (ed.cards.length <= 1) { ed.msg = 'НЕЛЬЗЯ УДАЛИТЬ ЕДИНСТВЕННУЮ КАРТУ'; beep(200, 0.08); return; }
      if (i >= ed.cards.length) return;
      ed.cards.splice(i, 1); ed.sel = Math.min(ed.sel, ed.cards.length - 1); ed.msg = 'КАРТА УДАЛЕНА'; beep(300, 0.07); return;
    }
    if (i >= ed.cards.length) return;
    ed.sel = i; ed.msg = '';
    const r = Math.floor((y - (cy + 3)) / 12), c = Math.floor((x - (cx + 3)) / 18);
    if (r >= 0 && r < 7 && c >= 0 && c < 7) applyBrush(ed.cards[i], r, c);
    return;
  }
}

function onEditorPanel(x, y) {
  for (let i = 0; i <= 8; i++) if (UI.inRect(x, y, SYMBOL_BTN[i])) {
    if (i === 8 && ed.level < 2) { ed.msg = 'СДВИГ ГОЛОВЫ - ТОЛЬКО ПРОФЕССИОНАЛ'; beep(200, 0.08); return; }
    ed.brush.x = i; ed.msg = ''; beep(600, 0.04); return;
  }
  for (let e = 0; e < 5; e++) if (UI.inRect(x, y, COLOR_BTN[e])) {
    if (!elemAllowedInEditor(e)) { ed.msg = 'ЭТОТ ЦВЕТ НЕДОСТУПЕН НА ВАШЕМ УРОВНЕ'; beep(200, 0.08); return; }
    ed.brush.e = e; ed.msg = ''; beep(600, 0.04); return;
  }
  if (UI.inRect(x, y, EXCEPT_BTN)) {
    if (ed.level < 1) { ed.msg = 'КРОМЕ ДОСТУПНО С УРОВНЯ ЛЮБИТЕЛЬ'; beep(200, 0.08); return; }
    ed.brush.f ^= 1; ed.msg = ''; beep(500, 0.04); return;
  }
  for (let b = 0; b < 5; b++) if (UI.inRect(x, y, BORDER_BTN[b])) {
    if (ed.level < 2) { ed.msg = 'ЦВЕТ РАМКИ - ТОЛЬКО ПРОФЕССИОНАЛ'; beep(200, 0.08); return; }
    ed.cards[ed.sel].border = b; ed.msg = 'ЦВЕТ РАМКИ ИЗМЕНЁН'; beep(600, 0.04); return;
  }
  for (let m = 0; m < 3; m++) if (UI.inRect(x, y, MODE_BTN[m])) { ed.mode = ED_MODES[m]; ed.msg = ''; beep(520, 0.05); return; }
  if (UI.inRect(x, y, ED_SAVE_BTN)) { edSave(); beep(880, 0.08); return; }
  if (UI.inRect(x, y, ED_CLEAR_BTN)) {
    const c = ed.cards[ed.sel]; const hr = c.headRow, hc = c.headCol;
    for (let i = 0; i < 49; i++) c.cells[i] = [3, 0, 9];
    c.cells[hr * 7 + hc] = [3, 0, 8]; c.headRow = hr; c.headCol = hc;
    ed.msg = 'КАРТА ОЧИЩЕНА'; beep(400, 0.06); return;
  }
  if (UI.inRect(x, y, ED_EXIT_BTN)) { edSave(); screen = 'menu'; beep(440, 0.05); return; }
}

// ============================== BATTLE ==============================
// plan3.png battle panel: 5 buttons at x=490, y=114+25*i (126x22)
const BTN_RECTS = [0, 1, 2, 3, 4].map(i => [490, 114 + 25 * i, 126, 22]);
const BTN_HINTS = [
  'НАЧАТЬ БОЙ (ПРОБЕЛ)',
  'МЕДЛЕННЫЙ РЕЖИМ: ШАГ ЗА ШАГОМ (ПРОБЕЛ / КЛИК)',
  'СТОП: ЗАВЕРШИТЬ БОЙ И ПОДСЧИТАТЬ РЕЙТИНГ',
  'ЗВУК ВКЛЮЧИТЬ / ВЫКЛЮЧИТЬ (S)',
  'КОНЕЦ БОЯ / ВЫХОД В МЕНЮ (ESC)',
];
let bt = null;
let fieldBg = null;

function getFieldBg() {
  if (fieldBg) return fieldBg;
  const c = document.createElement('canvas'); c.width = 400; c.height = 275;
  const g = c.getContext('2d'); g.imageSmoothingEnabled = false;
  if (IMG['plan3']) g.drawImage(IMG['plan3'], 32, 24, 400, 275, 0, 0, 400, 275);
  fieldBg = c; return c;
}

function startBattle(slotIds) {
  const snakes = slotIds.map(id => id ? app.snakes[id] : null);
  const E = new Battle(snakes, Math.random);
  bt = {
    E, phase: 'intro', t: 0, slowMode: false, acc: 0, speed: 110,
    before: snakes.map(s => s ? s.rating : 0), final: null, flashes: [], cardSlot: null,
  };
  screen = 'battle';
  beep(440, 0.08); beep(660, 0.08);
}

function toggleSound() { app.soundOn = !app.soundOn; saveState(); beep(700, 0.05); }

function updateBattle(dt) {
  if (!bt) return;
  if (bt.flashes.length) {
    for (const f of bt.flashes) f.t -= dt;
    bt.flashes = bt.flashes.filter(f => f.t > 0);
  }
  if (bt.phase === 'intro') { bt.t += dt; if (bt.t >= 850) bt.phase = 'ready'; return; }
  if (bt.phase === 'run' && !bt.slowMode && !bt.E.roundOver) {
    bt.acc += dt; let guard = 0;
    while (bt.acc >= bt.speed && !bt.E.roundOver && guard++ < 6) { bt.acc -= bt.speed; battleStep(); }
  }
}

function battleStep() {
  if (!bt || bt.phase !== 'run' || bt.E.roundOver) return;
  const res = bt.E.doStep();
  for (const r of res) {
    if (!r.event) continue;
    if (r.event.bite) {
      const S = bt.E.snakes[r.event.slot];
      if (S) { const hc = S.ring[S.headpos]; bt.flashes.push({ r: hc.r, c: hc.c, t: 170 }); }
      beep(180, 0.06, 'square', 0.05);
    }
    if (r.event.killed) beep(90, 0.22, 'sawtooth', 0.06);
    if (r.decision && r.decision.cardIndex >= 0) bt.cardSlot = r.event.slot;
  }
  if (bt.E.lastDecision && bt.E.lastDecision.cardIndex >= 0) bt.cardSlot = bt.E.lastDecision.slot;
  if (bt.E.roundOver) finishBattle();
}

function finishBattle() {
  if (!bt || bt.phase === 'over') return;
  bt.final = bt.E.finalizeRound();
  bt.phase = 'over';
  for (const s of bt.E.activeSlots) { const d = bt.E.snakes[s].data; syncSnake(d); }
  saveState();
  beep(660, 0.1); setTimeout(() => beep(880, 0.16), 110);
}

function exitBattle() {
  bt = null; screen = 'menu'; beep(440, 0.05);
}

function onBattleClick(x, y) {
  if (!bt) return;
  if (bt.phase === 'over') { exitBattle(); return; }
  if (bt.phase === 'intro') { bt.phase = 'ready'; return; }
  for (let i = 0; i < 5; i++) {
    if (!UI.inRect(x, y, BTN_RECTS[i])) continue;
    if (i === 0) { // start
      if (bt.phase === 'ready') { bt.phase = 'run'; bt.acc = 0; beep(660, 0.07); }
      else if (bt.phase === 'run' && bt.slowMode) battleStep();
    } else if (i === 1) {
      if (bt.phase === 'ready' || bt.phase === 'run') { bt.slowMode = !bt.slowMode; beep(bt.slowMode ? 520 : 640, 0.06); }
    } else if (i === 2) {
      if (bt.phase === 'run' && !bt.E.roundOver) { bt.E.stop(); finishBattle(); }
    } else if (i === 3) { toggleSound(); }
    else if (i === 4) {
      if (bt.phase === 'run' && !bt.E.roundOver) { bt.E.stop(); finishBattle(); } else exitBattle();
    }
    return;
  }
  // click on field in slow mode => one step
  if (bt.phase === 'run' && bt.slowMode && UI.inRect(x, y, [32, 24, 400, 275])) battleStep();
}

function drawPassportCard(x, y, slot, w = 184, h = 64) {
  const S = bt.E.snakes[slot]; if (!S) return;
  UI.rect(ctx, x, y, w, h, '#000060', '#ffff55', 2);
  UI.rect(ctx, x + 3, y + 3, w - 6, h - 6, null, '#00aaaa', 1);
  GFX.drawSnakePreview(ctx, S.data.color, x + 8, y + 11, 3, 2);
  UI.drawImg(ctx, ['novice', 'advanced', 'expert'][S.data.level] || 'novice', x + w - 22, y + 5);
  GFX.text(ctx, S.data.name.slice(0, 8), x + 60, y + 7, { font: 1, color: '#ffffff' });
  GFX.text(ctx, `РЕЙТИНГ ${S.data.rating}`, x + 60, y + 19, { font: 1, color: '#55ffff', shadow: null, maxChars: 14 });
  GFX.text(ctx, `КАРТ: ${S.data.cards.length}`, x + 60, y + 31, { font: 1, color: '#ffff55', shadow: null, maxChars: 14 });
  GFX.text(ctx, S.alive ? `ДЛИНА ${S.score}` : 'ВЫБЫЛА', x + 60, y + 43, { font: 1, color: S.alive ? '#55ff55' : '#ff5555' });
}

// Draw one snake from the engine ring with original BODYALL tiles and the original state rules:
//   head = state 0, straight = 1, tail = 2, left turn = 3, right turn = 4.
function drawSnakeFromRing(S) {
  const L = S.length; if (L <= 0) return;
  const color = S.data.color;
  for (let i = 0; i < L; i++) {
    const c = S.ring[(S.headpos + i) % RING];
    let state, dir = c.dir;
    if (L === 1) { state = 2; }
    else if (i === 0) { state = 0; }
    else if (i === L - 1) { state = 2; }
    else {
      const dn = S.ring[(S.headpos + i - 1) % RING].dir;
      if (dn === dir) state = 1;
      else if (dn === ((dir + 3) & 3)) state = 4;
      else state = 3;
    }
    const x = 32 + (c.c - 6) * 16 + 1;
    const y = 24 + (c.r - 6) * 11;
    GFX.drawTile(ctx, color, state, dir, x, y);
  }
}

function drawCardPanel() {
  const E = bt.E;
  let slot = bt.cardSlot;
  if (slot == null || !E.snakes[slot] || !E.snakes[slot].alive) slot = E.activeSlots[0];
  const S = E.snakes[slot]; if (!S) return;
  const dec = E.lastDecision;
  let card = null, label;
  if (dec && dec.slot === slot && dec.cardIndex >= 0 && S.data.cards[dec.cardIndex]) {
    const ori = cardOrientations(S.data.cards[dec.cardIndex]);
    card = dec.variant ? ori.flip[dec.dir] : ori.ori[dec.dir];
    label = `КАРТА ${dec.cardIndex + 1} - ХОД ${DIR_NAME[dec.dir].toUpperCase()}`;
  } else {
    const ori = cardOrientations(S.data.cards[0]);
    card = ori.ori[0];
    label = 'КАРТА 1';
  }
  // 7x7 grid of plan3: cells at (491+18c, 256+12r), 17x11 interior, icon 16x12
  for (let r = 0; r < 7; r++) for (let c = 0; c < 7; c++) {
    const cell = card.cells[r * 7 + c];
    const x = 491 + c * 18, y = 256 + r * 11;
    if (cell[2] !== 9) {
      drawPict15(EXPECTED_ICON[cell[2]], x, y);
      const info = ELEM_INFO[cell[0]] || ELEM_INFO[3];
      ctx.fillStyle = info.color;
      if (info.kind === 'OR') { ctx.beginPath(); ctx.arc(x + 13, y + 8, 2.4, 0, Math.PI * 2); ctx.fill(); }
      else ctx.fillRect(x + 10, y + 6, 4, 4);
    }
    if (cell[1] & 1) {
      ctx.strokeStyle = '#ff5555'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(x + 1, y + 1); ctx.lineTo(x + 14, y + 9); ctx.moveTo(x + 14, y + 1); ctx.lineTo(x + 1, y + 9); ctx.stroke();
    }
    if (r === card.headRow && c === card.headCol) { ctx.strokeStyle = '#ffff55'; ctx.lineWidth = 1; ctx.strokeRect(x + 0.5, y + 0.5, 15, 9); }
  }
  UI.rect(ctx, 488, 340, 148, 10, '#000060', '#00aaaa', 1);
  GFX.text(ctx, label, 562, 341, { font: 1, color: '#ffff55', shadow: null, align: 'center', maxChars: 18 });
}

function drawBattle() {
  if (!bt) return;
  const E = bt.E;
  UI.drawImg(ctx, 'plan3', 0, 0);
  // field background (cropped from PLAN3) + original snake tiles
  ctx.drawImage(getFieldBg(), 32, 24);
  for (const s of E.activeSlots) {
    const S = E.snakes[s];
    if (S && S.alive) drawSnakeFromRing(S);
  }
  // bite flashes: BODYALL row 0 star tiles over the bitten cell
  for (const f of bt.flashes) {
    const idx = (Math.floor(f.t / 55) % 2 === 0) ? 1 : 2;
    GFX.drawSpecial(ctx, idx, 32 + (f.c - 6) * 16, 24 + (f.r - 6) * 11);
  }
  // timer: erase elapsed segments of the PLAN3 bar (22 segments, x=474+7i, y=94, 6x11)
  const segs = Math.min(E.segments, 22);
  ctx.fillStyle = '#000000';
  for (let i = 0; i < segs; i++) ctx.fillRect(474 + 7 * i, 94, 6, 11);

  // info rows: [black colour box][cyan name box][black score box] of PLAN3
  for (let s = 0; s < 4; s++) {
    const S = E.snakes[s]; if (!S) continue;
    const y = 7 + 21 * s;
    GFX.drawTile(ctx, S.data.color, 0, 2, 481, y + 1); // colour preview head
    GFX.text(ctx, S.data.name.slice(0, 9), 555, y + 3, { font: 1, color: S.alive ? '#0000aa' : '#aa0000', shadow: null, align: 'center', maxChars: 9 });
    GFX.text(ctx, String(S.score), 636, y + 4, { font: 1, color: S.alive ? '#ffff55' : '#ff5555', align: 'right', maxChars: 4 });
  }
  // button labels on the five PLAN3 buttons (next to the original icons)
  const btnEnabled = [
    bt.phase === 'ready' || (bt.phase === 'run' && bt.slowMode),
    bt.phase === 'ready' || bt.phase === 'run',
    bt.phase === 'run',
    true,
    true,
  ];
  const btnLabels = ['НАЧАТЬ', 'МЕДЛЕННО', 'СТОП', app.soundOn ? 'ЗВУК ВКЛ' : 'ЗВУК ВЫКЛ', 'КОНЕЦ БОЯ'];
  for (let i = 0; i < 5; i++) {
    const r = BTN_RECTS[i];
    GFX.text(ctx, btnLabels[i], r[0] + 32, r[1] + 8, { font: 1, color: btnEnabled[i] ? '#0000aa' : '#666666', shadow: null, maxChars: 10 });
  }
  // hovered button highlight + status bar hint (PLAN3 status bar at y=311..321)
  let hint = '';
  let hovered = -1;
  for (let i = 0; i < 5; i++) {
    if (UI.inRect(mouse.x, mouse.y, BTN_RECTS[i])) { hovered = i; break; }
  }
  if (hovered >= 0) {
    const r = BTN_RECTS[hovered];
    ctx.strokeStyle = '#ffff55'; ctx.lineWidth = 2; ctx.strokeRect(r[0] + 1, r[1] + 1, r[2] - 2, r[3] - 2);
    hint = BTN_HINTS[hovered];
  } else if (bt.phase === 'intro') hint = 'ПРОБЕЛ / КЛИК - ПРОПУСТИТЬ ЗАСТАВКУ';
  else if (bt.phase === 'ready') hint = 'НАЖМИТЕ НАЧАТЬ ИЛИ ПРОБЕЛ';
  else if (bt.phase === 'run') hint = bt.slowMode ? 'МЕДЛЕННО: ПРОБЕЛ / КЛИК ПО ПОЛЮ - ОДИН ШАГ' : 'БОЙ ИДЁТ...';
  else hint = 'РАУНД ОКОНЧЕН - ПРОБЕЛ / КЛИК - В МЕНЮ';
  // slow-mode indicator on the МЕДЛЕННО button
  if (bt.slowMode) {
    const r = BTN_RECTS[1];
    ctx.strokeStyle = '#55ff55'; ctx.lineWidth = 2; ctx.strokeRect(r[0] + 1, r[1] + 1, r[2] - 2, r[3] - 2);
  }
  // bottom-right panel: current card of the active snake on the 7x7 grid
  drawCardPanel();

  // status bar message (PLAN3 light bar at y=311..321) on a dark strip
  UI.rect(ctx, 42, 311, 396, 11, '#000060', '#00aaaa', 1);
  GFX.text(ctx, hint, 240, 313, { font: 1, color: '#ffff55', shadow: null, align: 'center', maxChars: 48 });

  // passports (intro / ready)
  if (bt.phase === 'intro' || bt.phase === 'ready') {
    const slots = E.activeSlots;
    const tt = bt.phase === 'intro' ? Math.min(1, bt.t / 850) : 1;
    const ease = 1 - Math.pow(1 - tt, 3);
    slots.forEach((s, i) => {
      const tx = 36 + (i % 2) * 200, ty = 76 + Math.floor(i / 2) * 82;
      const sx = 660 + i * 12;
      const x = sx + (tx - sx) * ease;
      drawPassportCard(x, ty, s);
    });
  }
  // round over overlay
  if (bt.phase === 'over' && bt.final) {
    UI.rect(ctx, 0, 0, W, H, 'rgba(0,0,40,0.6)', null);
    UI.rect(ctx, 146, 74, 348, 206, '#000060', '#ffff55', 3);
    UI.rect(ctx, 151, 79, 338, 196, null, '#00aaaa', 1);
    const f = bt.final; const winner = f.winner;
    GFX.text(ctx, winner < 0 ? 'НИЧЬЯ' : 'ПОБЕДИТЕЛЬ', 320, 88, { font: 1, color: '#ffff55', scale: 2, align: 'center' });
    if (winner >= 0) {
      const S = E.snakes[winner]; const d = S.data;
      GFX.drawSnakePreview(ctx, d.color, 320 - 4 * 15 / 2, 118, 4, 2);
      GFX.text(ctx, d.name, 320, 133, { font: 1, color: '#ffffff', align: 'center' });
      GFX.text(ctx, `ДЛИНА ${S.score}   РЕЙТИНГ: ${bt.before[winner]} -> ${d.rating}`, 320, 146, { font: 1, color: '#55ffff', shadow: null, align: 'center', maxChars: 40 });
    } else {
      GFX.text(ctx, `ЛУЧШАЯ ДЛИНА: ${f.bestScore}`, 320, 130, { font: 1, color: '#55ffff', shadow: null, align: 'center' });
    }
    let yy = 166;
    for (const s of E.activeSlots) {
      const S = E.snakes[s]; const d = S.data;
      GFX.text(ctx, `${d.name.slice(0, 8)}: ${S.score} (${bt.before[s]}->${d.rating})`, 320, yy, { font: 1, color: winner === s ? '#ffff55' : '#ffffff', align: 'center', maxChars: 38 });
      yy += 12;
    }
    GFX.text(ctx, bt.E.endReason === 'time' ? 'ВРЕМЯ БОЯ ВЫШЛО' : (bt.E.endReason === 'elimination' ? 'ОСТАЛАСЬ ОДНА ЗМЕЯ' : 'БОЙ ОСТАНОВЛЕН'), 320, 240, { font: 1, color: '#aaaaaa', shadow: null, align: 'center' });
    GFX.text(ctx, 'ENTER / КЛИК - В ОСНОВНОЕ МЕНЮ', 320, 256, { font: 1, color: '#55ff55', align: 'center' });
  }
}

// ============================== HELP ==============================
let helpState = { idx: 0, chunks: [] };
function openHelp() {
  helpState.chunks = [];
  for (let pi = 0; pi < helpData.ru.length; pi++) {
    const lines = GFX.wrapText(helpData.ru[pi], 588, 1);
    for (let i = 0; i < lines.length; i += 24) {
      helpState.chunks.push({ page: pi + 1, lines: lines.slice(i, i + 24) });
    }
  }
  helpState.idx = 0; screen = 'help'; beep(600, 0.06);
}
function helpNav(d) {
  const n = helpState.chunks.length; if (!n) return;
  const ni = Math.max(0, Math.min(n - 1, helpState.idx + d));
  if (ni !== helpState.idx) { helpState.idx = ni; beep(520, 0.04); }
}
const HELP_PREV = [30, 316, 120, 26], HELP_NEXT = [490, 316, 120, 26], HELP_MENU = [260, 316, 120, 26];
function drawHelp() {
  ctx.fillStyle = '#000060'; ctx.fillRect(0, 0, W, H);
  UI.rect(ctx, 3, 3, W - 6, H - 6, null, '#000000', 4);
  UI.rect(ctx, 6, 6, W - 12, H - 12, null, '#00aaaa', 2);
  UI.rect(ctx, 9, 9, W - 18, H - 18, null, '#55ffff', 1);
  GFX.text(ctx, 'ПОМОЩЬ / РУКОВОДСТВО', 320, 15, { font: 1, color: '#ffff55', scale: 2, align: 'center' });
  const ch = helpState.chunks[helpState.idx];
  if (ch) {
    ch.lines.forEach((l, i) => GFX.text(ctx, l, 25, 38 + i * 10.6, { font: 1, color: '#ffffff', shadow: null, maxChars: 74 }));
  } else GFX.text(ctx, 'ТЕКСТ РУКОВОДСТВА НЕ НАЙДЕН.', 320, 160, { font: 1, color: '#aaaaaa', align: 'center' });
  GFX.text(ctx, `СТР. ${helpState.idx + 1} / ${helpState.chunks.length}`, 320, 300, { font: 1, color: '#55ffff', shadow: null, align: 'center' });
  for (const [r, label, dis] of [[HELP_PREV, '< НАЗАД', helpState.idx <= 0], [HELP_MENU, 'МЕНЮ', false], [HELP_NEXT, 'ВПЕРЁД >', helpState.idx >= helpState.chunks.length - 1]]) {
    drawButton(r[0], r[1], r[2], r[3], label, { hover: UI.inRect(mouse.x, mouse.y, r), disabled: dis });
  }
}
function onHelpClick(x, y) {
  if (UI.inRect(x, y, HELP_PREV)) helpNav(-1);
  else if (UI.inRect(x, y, HELP_NEXT)) helpNav(1);
  else if (UI.inRect(x, y, HELP_MENU)) { screen = 'menu'; beep(440, 0.05); }
  else if (y > 36 && y < 296) helpNav(1);
}

// ============================== TITLES / EXIT ==============================
const TITLES_LINES = [
  ['ЗМЕИНЫЙ БОЙ', '#ffff55', 2],
  ['SNAKE BATTLE', '#55ffff', 1],
  ['', '#fff', 1],
  ['ОРИГИНАЛЬНАЯ ИГРА: GAMOS, 1992-1995 (ВЕРСИЯ 2.2)', '#ffffff', 1],
  ['ИДЕЯ И ПРОГРАММИРОВАНИЕ: А. ВЛАСОВ (GAMOS)', '#ffffff', 1],
  ['ГРАФИКА: GAMOS - ДРАЙВЕР SPEGAVGA.DRV: АНДРЕЙ ВЛАСОВ, 1990', '#aaaaaa', 1],
  ['ОБЗОР: ГЕОРГИЙ ЕВСЕЕВ, СЕРГЕЙ СИМОНОВИЧ, 1994', '#aaaaaa', 1],
  ['', '#fff', 1],
  ['HTML5-ПОРТ ПО ДЕКОМПИЛИРОВАННОМУ SNAKE.EXE:', '#55ff55', 1],
  ['- ФОРМАТ .SNK/.REC, ШИФР XOR-ЦЕПОЧКОЙ И GPF/LZSS-РАСПАКОВКА', '#ffffff', 1],
  ['- АЛГОРИТМ СРАВНЕНИЯ КАРТ 7X7 (8 ОРИЕНТАЦИЙ, ИЛИ/И/КРОМЕ)', '#ffffff', 1],
  ['- БОЙ 25X25, ОТКУСЫВАНИЕ ХВОСТОВ, РЕЙТИНГ И ТАЙМЕР', '#ffffff', 1],
  ['- ОРИГИНАЛЬНЫЕ СПРАЙТЫ, ШРИФТЫ И 15 ЗМЕЙ ИЗ КОМПЛЕКТА', '#ffffff', 1],
  ['', '#fff', 1],
  ['СПАСИБО ЗА ИГРУ!  (КЛИК / ESC - В МЕНЮ)', '#ffff55', 1],
];
function drawTitles() {
  ctx.fillStyle = '#000060'; ctx.fillRect(0, 0, W, H);
  UI.rect(ctx, 3, 3, W - 6, H - 6, null, '#000000', 4);
  UI.rect(ctx, 6, 6, W - 12, H - 12, null, '#00aaaa', 2);
  UI.rect(ctx, 9, 9, W - 18, H - 18, null, '#55ffff', 1);
  let y = 22;
  for (const [s, col, sc] of TITLES_LINES) {
    if (s) GFX.text(ctx, s, 320, y, { font: 1, color: col, scale: sc, align: 'center' });
    y += (sc === 2 ? 18 : 9) + 6;
  }
  // decorative sample snakes
  GFX.drawSnakePreview(ctx, 0, 470, 300, 4, 2);
  GFX.drawSnakePreview(ctx, 5, 500, 314, 4, 2);
  GFX.drawSnakePreview(ctx, 12, 470, 328, 4, 2);
  GFX.drawSnakePreview(ctx, 16, 500, 342 - 8, 4, 2);
}
function drawExit() {
  ctx.fillStyle = '#000000'; ctx.fillRect(0, 0, W, H);
  UI.rect(ctx, 3, 3, W - 6, H - 6, null, '#000000', 4);
  GFX.text(ctx, 'ВЫХОД...', 320, 130, { font: 1, color: '#ffff55', scale: 2, align: 'center' });
  GFX.text(ctx, 'В ОРИГИНАЛЕ ЗДЕСЬ БЫЛ ВОЗВРАТ В DOS.', 320, 176, { font: 1, color: '#aaaaaa', shadow: null, align: 'center' });
  GFX.text(ctx, 'НАЖМИТЕ ЛЮБУЮ КЛАВИШУ ИЛИ КЛИКНИТЕ, ЧТОБЫ ВЕРНУТЬСЯ В МЕНЮ.', 320, 196, { font: 1, color: '#55ffff', align: 'center', maxChars: 66 });
}

main().catch(err => { console.error(err); document.body.innerHTML = '<pre style="color:#f55;padding:20px">Ошибка загрузки: ' + err + '</pre>'; });
