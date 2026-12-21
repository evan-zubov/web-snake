// Snake Battle — HTML5 port. UI / screens / input.
import * as UI from './ui.js';
import {
  Battle, makeRng, makeEmptyCard, cloneCard, cardOrientations, matchCard, buildView,
  T3, ELEM_INFO, EXPECTED_INFO, DR, DC, DIR_NAME, FIELD_W, FIELD_H, RING
} from './engine.js';
import { decodeSnakeFile, encodeSnakeFile } from './snk.js';

const { W, H, IMG, EGA, SNAKE_COLORS, BORDER_COLORS, LEVEL_NAMES, COLOR_NAMES, snakeColors } = UI;
const canvas = document.getElementById('screen');
const ctx = UI.setupCanvas(canvas, 2);
const dialogRoot = document.getElementById('dialog');
const overlayEl = document.getElementById('overlay');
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

// icon of 15-PICT for each expected value 0..8
const EXPECTED_ICON = [10, 6, 1, 4, 5, 2, 0, 3, 11];

function workSnake() { const id = app.slots[app.workSlot]; return id ? app.snakes[id] : null; }
function workId() { return app.slots[app.workSlot]; }

function beep(f, d, t = 'square', v = 0.035) { if (app.soundOn) UI.beep(f, d, t, v); }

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
    // keep any saved order but ensure all snakes are present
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

  canvas.addEventListener('pointermove', (e) => { const p = toLogical(e); mouse.x = p.x; mouse.y = p.y; });
  canvas.addEventListener('pointerdown', (e) => { e.preventDefault(); const p = toLogical(e); mouse.x = p.x; mouse.y = p.y; onPointerDown(p.x, p.y); });
  canvas.addEventListener('pointerleave', () => { mouse.x = -100; mouse.y = -100; });
  window.addEventListener('keydown', onKeyDown);
  screen = 'title';
  requestAnimationFrame(frame);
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
      else if (bt.phase === 'ready') { bt.phase = 'run'; beep(660, 0.07); }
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
    if (k === 'ArrowUp' || k === 'ArrowLeft') { colorState.sel = (colorState.sel + 15) % 16; beep(520, 0.04); }
    else if (k === 'ArrowDown' || k === 'ArrowRight') { colorState.sel = (colorState.sel + 1) % 16; beep(600, 0.04); }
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
  if (screen === 'titles' || screen === 'exit') { screen = 'menu'; return; }
  if (screen === 'menu' && (k === 'Escape')) { /* nothing */ }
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
    case 'titles': drawTitles(); break;
    case 'exit': drawExit(); break;
    default: ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H);
  }
}

// ============================== TITLE ==============================
function drawTitle() {
  UI.drawImg(ctx, 'plan1', 0, 0);
  const blink = Math.floor(nowMs / 450) % 2 === 0;
  UI.rect(ctx, 186, 300, 268, 22, '#000060', '#ffff55', 2);
  if (blink) UI.txt(ctx, 'НАЖМИТЕ ЛЮБУЮ КЛАВИШУ', 320, 306, '#ffff55', 12, 'center');
}

// ============================== MENU ==============================
const MENU_RECTS = {
  passport: [28, 22, 204, 128],
  battle: [238, 22, 204, 128],
  color: [28, 154, 204, 128],
  brain: [238, 154, 204, 128],
};
const MENU_CAPTIONS = { passport: 'ПАСПОРТ', battle: 'БОЙ', color: 'ЦВЕТ', brain: 'ИНТЕЛЛЕКТ' };
const SLOT_RECTS = [0, 1, 2, 3].map(i => [490, 23 + i * 28, 146, 25]);
const BANK_Y0 = 168, BANK_DY = 24, BANK_ROWS = 6;
const BANK_RECTS = Array.from({ length: BANK_ROWS }, (_, i) => [490, BANK_Y0 + i * BANK_DY, 146, 22]);
const ARROW_RECT = [540, 316, 52, 22];
const BAR_RECTS = [
  [28, 308, 98, 24], [130, 308, 98, 24], [232, 308, 108, 24], [344, 308, 96, 24],
];
const BAR_LABELS = ['ТИТРЫ', 'ПОМОЩЬ', 'ПАРОЛЬ', 'ВЫХОД'];

function drawSnakeRow(r, snake, active, selected) {
  const [x, y, w, h] = r;
  UI.rect(ctx, x, y, w, h, selected ? '#0000aa' : '#000060', active ? '#ffff55' : (selected ? '#55ffff' : '#00aaaa'), active ? 2 : 1);
  const cols = snakeColors(snake.color);
  ctx.fillStyle = cols[0]; ctx.fillRect(x + 4, y + 5, 10, h - 10);
  ctx.fillStyle = cols[1]; ctx.fillRect(x + 6, y + 7, 6, 3);
  UI.txt(ctx, snake.name.slice(0, 8), x + 19, y + Math.floor((h - 10) / 2) + 1, '#ffffff', 10);
  UI.txt(ctx, String(snake.rating), x + w - 4, y + Math.floor((h - 10) / 2) + 1, '#ffff55', 10, 'right');
}

function drawMenu() {
  UI.drawImg(ctx, 'rplan2', 0, 0);
  // hover frames on the four big pictures
  for (const key in MENU_RECTS) {
    const r = MENU_RECTS[key];
    if (UI.inRect(mouse.x, mouse.y, r)) {
      UI.rect(ctx, r[0], r[1], r[2], r[3], 'rgba(255,255,0,0.08)', '#ffff55', 2);
      UI.rect(ctx, r[0] + 14, r[1] + r[3] - 24, r[2] - 28, 18, '#000060', '#ffff55', 1);
      UI.txt(ctx, MENU_CAPTIONS[key], r[0] + r[2] / 2, r[1] + r[3] - 21, '#ffff55', 11, 'center');
    }
  }
  // working stack
  for (let i = 0; i < 4; i++) {
    const id = app.slots[i]; const snake = id ? app.snakes[id] : null;
    const r = SLOT_RECTS[i];
    if (snake) drawSnakeRow(r, snake, i === app.workSlot, false);
    else {
      UI.rect(ctx, r[0], r[1], r[2], r[3], i === app.workSlot ? '#000040' : '#000020', i === app.workSlot ? '#ffff55' : '#005555', i === app.workSlot ? 2 : 1);
      UI.txt(ctx, i === app.workSlot ? 'РАБОЧАЯ ЯЧЕЙКА' : 'пусто', r[0] + r[2] / 2, r[1] + 8, i === app.workSlot ? '#55ffff' : '#007777', 9, 'center');
    }
  }
  // bank
  const list = bankList();
  const maxScroll = Math.max(0, list.length - BANK_ROWS);
  if (app.bankScroll > maxScroll) app.bankScroll = maxScroll;
  for (let row = 0; row < BANK_ROWS; row++) {
    const idx = app.bankScroll + row; const id = list[idx]; const snake = id ? app.snakes[id] : null;
    const r = BANK_RECTS[row];
    if (snake) drawSnakeRow(r, snake, false, app.selBank === id);
    else UI.rect(ctx, r[0], r[1], r[2], r[3], '#000030', '#005555', 1);
  }
  // scroll arrow
  const ar = ARROW_RECT; const hov = UI.inRect(mouse.x, mouse.y, ar);
  UI.rect(ctx, ar[0], ar[1], ar[2], ar[3], hov ? '#aa0000' : '#550000', '#ff5555', 1);
  UI.txt(ctx, '▼ ЕЩЁ', ar[0] + ar[2] / 2, ar[1] + 6, '#ffffff', 10, 'center');

  // bottom bar
  for (let i = 0; i < 4; i++) {
    const r = BAR_RECTS[i]; const hov = UI.inRect(mouse.x, mouse.y, r);
    UI.rect(ctx, r[0], r[1], r[2], r[3], hov ? '#0000aa' : '#000060', hov ? '#ffffff' : '#00aaaa', 1);
    UI.txt(ctx, BAR_LABELS[i], r[0] + r[2] / 2, r[1] + 7, hov ? '#ffffff' : '#ffff55', 10, 'center');
  }
  // selection hint
  if (app.selBank) {
    const s = app.snakes[app.selBank];
    UI.txt(ctx, `Выбрана: ${s.name}. Укажите ячейку (1–4)`, 320, 3, '#55ff55', 10, 'center');
  } else if (workSnake()) {
    const s = workSnake();
    UI.txt(ctx, `Рабочая змея: ${s.name} · рейтинг ${s.rating} · ${LEVEL_NAMES[s.level]}`, 320, 3, '#55ffff', 10, 'center');
  } else {
    UI.txt(ctx, 'Выберите змею из банка или создайте новую (ячейка 1)', 320, 3, '#ffff55', 10, 'center');
  }
}

function onMenuClick(x, y) {
  if (UI.inRect(x, y, MENU_RECTS.passport)) { actPassport(); return; }
  if (UI.inRect(x, y, MENU_RECTS.battle)) { actBattle(); return; }
  if (UI.inRect(x, y, MENU_RECTS.color)) { actColor(); return; }
  if (UI.inRect(x, y, MENU_RECTS.brain)) { actBrain(); return; }
  for (let i = 0; i < 4; i++) {
    if (UI.inRect(x, y, SLOT_RECTS[i])) {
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
    if (UI.inRect(x, y, BANK_RECTS[row])) {
      const id = list[app.bankScroll + row];
      if (id) { app.selBank = (app.selBank === id) ? null : id; beep(620, 0.05); }
      return;
    }
  }
  if (UI.inRect(x, y, ARROW_RECT)) {
    if (list.length > BANK_ROWS) app.bankScroll = (app.bankScroll + BANK_ROWS) % list.length;
    beep(480, 0.05); return;
  }
  if (UI.inRect(x, y, BAR_RECTS[0])) { screen = 'titles'; beep(600, 0.06); return; }
  if (UI.inRect(x, y, BAR_RECTS[1])) { openHelp(); return; }
  if (UI.inRect(x, y, BAR_RECTS[2])) { actNewPassword(); return; }
  if (UI.inRect(x, y, BAR_RECTS[3])) { screen = 'exit'; beep(300, 0.15, 'sawtooth'); return; }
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
  const date = `${String(today.getDate()).padStart(2, '0')}.${String(today.getMonth() + 1).padStart(2, '0')}.${today.getFullYear()}`;
  let id = name, n = 2;
  while (app.snakes[id]) id = name + '_' + (n++);
  const snake = {
    id, name, date, author: '', motto: '', comment: '', level: 0, rounds: 0, rating: 1000,
    password: res.values.pass || '', color: Math.floor(Math.random() * 16),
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

// ============================== PASSPORT ==============================
function openPassport(snake) {
  const cols = snakeColors(snake.color);
  const esc = UI.escapeHtml;
  overlayEl.classList.add('open');
  overlayEl.innerHTML = `<div class="pp-panel">
    <div class="pp-head">
      <img class="pp-art" src="assets/img/rpasopen.png" alt="passport">
      <div class="pp-stats">
        <div><b>Имя:</b> <span class="val">${esc(snake.name)}</span></div>
        <div><b>Рейтинг:</b> <span class="val">${snake.rating}</span> &nbsp; <b>Боёв:</b> <span class="val">${snake.rounds}</span></div>
        <div><b>Карт:</b> <span class="val">${snake.cards.length}</span> &nbsp; <b>Уровень:</b> <span class="val">${LEVEL_NAMES[snake.level] || '—'}</span></div>
        <div><b>Цвет:</b> <span style="display:inline-block;width:16px;height:10px;vertical-align:middle;background:${cols[0]};border:1px solid #fff"></span> <span class="val">${COLOR_NAMES[snake.color % 16]}</span></div>
        <div><b>Пароль:</b> <span class="val">${snake.password ? 'установлен' : 'нет'}</span> &nbsp; <b>Дата:</b> <span class="val">${esc(snake.date || '—')}</span></div>
        <div class="dlg-note">Рейтинг растёт как (длина − 10) / число боёв; старт — 1000.</div>
      </div>
    </div>
    <div class="pp-grid">
      <label>Автор</label><input id="pp-author" maxlength="17" value="${esc(snake.author || '')}">
      <label>Девиз</label><input id="pp-motto" maxlength="21" value="${esc(snake.motto || '')}">
      <label>Досье</label><input id="pp-comment" maxlength="20" value="${esc(snake.comment || '')}">
    </div>
    <div class="pp-row">
      <button class="dlg-btn primary" id="pp-save">СОХРАНИТЬ</button>
      <button class="dlg-btn" id="pp-export">СКАЧАТЬ .SNK</button>
      <button class="dlg-btn" id="pp-import">ЗАГРУЗИТЬ .SNK</button>
      <button class="dlg-btn" id="pp-close">ЗАКРЫТЬ</button>
    </div>
    <input type="file" id="pp-file" accept=".snk,.SNK" style="display:none">
  </div>`;
  document.getElementById('pp-export').onclick = () => {
    const bytes = encodeSnakeFile(snake);
    const blob = new Blob([bytes], { type: 'application/octet-stream' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = (snake.name || 'snake') + '.snk';
    document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
    beep(880, 0.08);
  };
  document.getElementById('pp-import').onclick = () => document.getElementById('pp-file').click();
  document.getElementById('pp-file').onchange = async (ev) => {
    const file = ev.target.files && ev.target.files[0]; if (!file) return;
    try {
      const buf = await file.arrayBuffer();
      const d = decodeSnakeFile(new Uint8Array(buf));
      for (const k of ['name', 'date', 'author', 'motto', 'comment', 'level', 'rounds', 'rating', 'password', 'color', 'cards', 'ncards']) snake[k] = d[k];
      snake.cards.forEach(normalizeCard); syncSnake(snake); saveState(); beep(880, 0.1);
      overlayEl.classList.remove('open'); overlayEl.innerHTML = '';
      openPassport(snake);
    } catch (err) {
      await UI.dialogInfo('Ошибка импорта', 'Не удалось прочитать файл .SNK: ' + err.message);
    }
  };
  document.getElementById('pp-save').onclick = () => {
    snake.author = document.getElementById('pp-author').value.slice(0, 17);
    snake.motto = document.getElementById('pp-motto').value.slice(0, 21);
    snake.comment = document.getElementById('pp-comment').value.slice(0, 20);
    saveState(); beep(880, 0.07);
    overlayEl.classList.remove('open'); overlayEl.innerHTML = '';
  };
  document.getElementById('pp-close').onclick = () => { overlayEl.classList.remove('open'); overlayEl.innerHTML = ''; beep(440, 0.05); };
}

// ============================== COLOR SCREEN ==============================
let colorState = null;
function openColor(snake) { colorState = { snake, sel: ((snake.color | 0) % 16 + 16) % 16 }; screen = 'color'; }
function colorSave() { colorState.snake.color = colorState.sel; saveState(); beep(880, 0.08); screen = 'menu'; }
const COLOR_SW = Array.from({ length: 16 }, (_, i) => [312 + (i % 4) * 68, 74 + Math.floor(i / 4) * 52, 62, 44]);
const COLOR_UP = [596, 60, 34, 34], COLOR_DOWN = [596, 250, 34, 34], COLOR_SAVE = [200, 308, 120, 28], COLOR_BACK = [334, 308, 110, 28];
function drawColor() {
  ctx.fillStyle = '#000060'; ctx.fillRect(0, 0, W, H);
  UI.rect(ctx, 0, 0, W, H, null, '#00aaaa', 2);
  UI.txt(ctx, `ВЫБОР ЦВЕТА ЗМЕИ «${colorState.snake.name}»`, 320, 12, '#ffff55', 14, 'center');
  // preview
  UI.rect(ctx, 34, 54, 260, 236, '#000030', '#00aaaa', 2);
  const cell = 20, ox = 54, oy = 84;
  for (let r = 0; r < 9; r++) for (let c = 0; c < 11; c++) UI.rect(ctx, ox + c * cell, oy + r * cell, cell, cell, '#000050', '#000090', 1);
  // mini snake
  const cols = SNAKE_COLORS[colorState.sel];
  const segs = [[2, 1, 2], [2, 2, 2], [2, 3, 2], [2, 4, 2], [3, 4, 1], [4, 4, 1], [4, 5, 1], [4, 6, 2], [4, 7, 2], [3, 7, 3], [2, 7, 3], [1, 7, 3], [1, 8, 3]];
  for (let i = 0; i < segs.length; i++) {
    const [r, c, d] = segs[i]; const x = ox + c * cell, y = oy + r * cell;
    if (i === 0) drawSnakeHead(x, y, cell, cell, d, cols, false);
    else if (i === segs.length - 1) drawSnakeTail(x, y, cell, cell, d, cols, false);
    else drawSnakeBody(x, y, cell, cell, d, cols, false);
  }
  UI.txt(ctx, 'Образец змеи на поле', 164, 266, '#55ffff', 10, 'center');
  // swatches
  for (let i = 0; i < 16; i++) {
    const [x, y, w, h] = COLOR_SW[i]; const cs = SNAKE_COLORS[i]; const sel = colorState.sel === i;
    UI.rect(ctx, x, y, w, h, cs[2], sel ? '#ffff55' : '#00aaaa', sel ? 3 : 1);
    UI.rect(ctx, x + 6, y + 6, w - 12, 14, cs[0], '#000', 1);
    UI.rect(ctx, x + 6, y + 22, w - 12, 6, cs[1], '#000', 1);
    if (sel) UI.txt(ctx, '✓', x + w - 10, y + 2, '#ffff55', 12, 'center');
    UI.txt(ctx, COLOR_NAMES[i], x + w / 2, y + h - 11, sel ? '#ffff55' : '#aaaaaa', 8, 'center');
  }
  // arrows
  for (const [r, s] of [[COLOR_UP, '▲'], [COLOR_DOWN, '▼']]) {
    const hov = UI.inRect(mouse.x, mouse.y, r);
    UI.rect(ctx, r[0], r[1], r[2], r[3], hov ? '#00aaaa' : '#000080', '#ffff55', 2);
    UI.txt(ctx, s, r[0] + r[2] / 2, r[1] + 7, '#ffff55', 16, 'center');
  }
  UI.txt(ctx, 'ВПРАВО / ВЛЕВО — выбор цвета', 320, 290, '#aaaaaa', 9, 'center');
  for (const [r, label, prim] of [[COLOR_SAVE, 'СОХРАНИТЬ', true], [COLOR_BACK, 'НАЗАД', false]]) {
    const hov = UI.inRect(mouse.x, mouse.y, r);
    UI.rect(ctx, r[0], r[1], r[2], r[3], prim ? (hov ? '#ffffaa' : '#ffff55') : (hov ? '#00aaaa' : '#000080'), '#ffffff', 2);
    UI.txt(ctx, label, r[0] + r[2] / 2, r[1] + 8, prim ? '#000060' : '#ffffff', 11, 'center', false);
  }
}
function onColorClick(x, y) {
  for (let i = 0; i < 16; i++) if (UI.inRect(x, y, COLOR_SW[i])) { colorState.sel = i; beep(620, 0.05); return; }
  if (UI.inRect(x, y, COLOR_UP)) { colorState.sel = (colorState.sel + 15) % 16; beep(520, 0.05); return; }
  if (UI.inRect(x, y, COLOR_DOWN)) { colorState.sel = (colorState.sel + 1) % 16; beep(600, 0.05); return; }
  if (UI.inRect(x, y, COLOR_SAVE)) { colorSave(); return; }
  if (UI.inRect(x, y, COLOR_BACK)) { screen = 'menu'; beep(440, 0.05); return; }
}

// snake segment drawing (x,y,w,h in logical px)
function drawSnakeBody(x, y, w, h, dir, cols, dead) {
  const [main, sec, dark] = dead ? ['#666666', '#999999', '#333333'] : cols;
  const p = 1;
  UI.roundRect(ctx, x + p, y + p, w - 2 * p, h - 2 * p, Math.min(3, h / 4), main, dark);
  ctx.fillStyle = sec;
  const horizontal = (dir === 0 || dir === 2);
  if (horizontal) { ctx.fillRect(x + w * 0.28, y + h * 0.24, w * 0.44, Math.max(1, h * 0.14)); ctx.fillRect(x + w * 0.28, y + h * 0.62, w * 0.44, Math.max(1, h * 0.14)); }
  else { ctx.fillRect(x + w * 0.24, y + h * 0.28, Math.max(1, w * 0.14), h * 0.44); ctx.fillRect(x + w * 0.62, y + h * 0.28, Math.max(1, w * 0.14), h * 0.44); }
}
function drawSnakeTail(x, y, w, h, dir, cols, dead) {
  const [main, sec, dark] = dead ? ['#666666', '#999999', '#333333'] : cols;
  const p = Math.max(2, w * 0.18);
  UI.roundRect(ctx, x + p, y + p, w - 2 * p, h - 2 * p, Math.min(3, h / 4), sec, dark);
  ctx.fillStyle = main; ctx.fillRect(x + w * 0.42, y + h * 0.36, w * 0.16, h * 0.28);
}
function drawSnakeHead(x, y, w, h, dir, cols, dead) {
  const [main, sec, dark] = dead ? ['#666666', '#999999', '#333333'] : cols;
  UI.roundRect(ctx, x, y, w, h, Math.min(4, h / 3), main, '#ffffff');
  // eyes by direction (0 left, 1 down, 2 right, 3 up)
  let e1, e2;
  const ew = Math.max(2, Math.round(w * 0.18)), eh = Math.max(2, Math.round(h * 0.22));
  if (dir === 0) { e1 = [x + w * 0.16, y + h * 0.2]; e2 = [x + w * 0.16, y + h * 0.62]; }
  else if (dir === 2) { e1 = [x + w * 0.66, y + h * 0.2]; e2 = [x + w * 0.66, y + h * 0.62]; }
  else if (dir === 1) { e1 = [x + w * 0.2, y + h * 0.62]; e2 = [x + w * 0.62, y + h * 0.62]; }
  else { e1 = [x + w * 0.2, y + h * 0.16]; e2 = [x + w * 0.62, y + h * 0.16]; }
  for (const [ex, ey] of [e1, e2]) {
    ctx.fillStyle = '#ffffff'; ctx.fillRect(Math.round(ex), Math.round(ey), ew, eh);
    ctx.fillStyle = '#000000'; ctx.fillRect(Math.round(ex + ew * 0.25), Math.round(ey + eh * 0.25), Math.max(1, ew * 0.5), Math.max(1, eh * 0.5));
  }
  ctx.fillStyle = sec; ctx.fillRect(x + w * 0.42, y + h * 0.4, w * 0.16, h * 0.2);
}

// ============================== EDITOR ==============================
const CARD_RECTS = [
  [29, 22, 126, 84], [169, 22, 126, 84], [309, 22, 126, 84],
  [29, 120, 126, 84], [169, 120, 126, 84], [309, 120, 126, 84],
  [29, 218, 126, 84], [169, 218, 126, 84], [309, 218, 126, 84],
];
const SYMBOL_BTN = [];
for (let i = 0; i < 9; i++) SYMBOL_BTN.push([476 + (i % 3) * 54, 54 + Math.floor(i / 3) * 34, 52, 32]);
const COLOR_BTN = [0, 1, 2, 3, 4].map(i => [476 + i * 32, 168, 30, 28]);
const EXCEPT_BTN = [476, 200, 76, 20];
const BORDER_BTN = [0, 1, 2, 3, 4].map(i => [556 + i * 16, 200, 15, 20]);
const MODE_BTN = [[476, 224, 52, 20], [530, 224, 52, 20], [584, 224, 52, 20]];
const ED_SAVE_BTN = [476, 250, 160, 22];
const ED_EXIT_BTN = [476, 276, 160, 22];
const ED_CLEAR_BTN = [476, 300, 160, 20];
const ED_MODES = ['edit', 'insert', 'delete'];
const ED_MODE_LABELS = ['РЕДАКТ.', 'ВСТАВИТЬ', 'УДАЛИТЬ'];
let ed = null;

function openEditor(snake) {
  ed = {
    snake, level: snake.level | 0, cards: snake.cards.map(cloneCard), sel: 0, mode: 'edit',
    brush: { e: snake.level === 0 ? 3 : 3, f: 0, x: 9 }, msg: '', savedMsg: '',
  };
  if (!ed.cards.length) ed.cards.push(makeEmptyCard(0));
  if (ed.level < 2) ed.cards.forEach(c => { c.border = ed.level === 0 ? 0 : c.border; });
  screen = 'editor';
}
function edSave() {
  if (!ed) return;
  const s = ed.snake;
  s.cards = ed.cards.map(cloneCard); s.level = ed.level; syncSnake(s); saveState();
  ed.msg = 'Сохранено в банк';
}
function edCycleMode() { ed.mode = ED_MODES[(ED_MODES.indexOf(ed.mode) + 1) % 3]; ed.msg = ''; beep(520, 0.05); }

function drawMiniIcon(expected, x, y, w, h) {
  if (expected === 9) return;
  const icon = EXPECTED_ICON[expected];
  const im = IMG['15-pict'];
  if (im) ctx.drawImage(im, icon * 16, 0, 16, 12, x, y, w, h);
}
function drawCardCell(cell, x, y, cw, ch, isHead, isSelectedCard) {
  UI.rect(ctx, x, y, cw, ch, isHead ? '#0000aa' : '#000040', '#000090', 1);
  if (cell[2] !== 9) {
    drawMiniIcon(cell[2], x + 1, y, cw - 2, ch);
    if (isHead) UI.rect(ctx, x, y, cw, ch, null, '#ffff55', 1);
  }
  // element colour marker
  const info = ELEM_INFO[cell[0]] || ELEM_INFO[3];
  if (cell[2] !== 9) {
    ctx.fillStyle = info.color;
    if (info.kind === 'OR') { ctx.beginPath(); ctx.arc(x + cw - 4, y + ch - 4, 2.4, 0, Math.PI * 2); ctx.fill(); }
    else ctx.fillRect(x + cw - 7, y + ch - 7, 5, 5);
  }
  if (cell[1] & 1) {
    ctx.strokeStyle = '#ff5555'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(x + 2, y + 1); ctx.lineTo(x + cw - 2, y + ch - 1); ctx.moveTo(x + cw - 2, y + 1); ctx.lineTo(x + 2, y + ch - 1); ctx.stroke();
  }
}
function drawEditor() {
  UI.drawImg(ctx, 'plan3', 0, 0);
  // card slots
  for (let i = 0; i < 9; i++) {
    const [rx, ry, rw, rh] = CARD_RECTS[i]; const card = ed.cards[i];
    if (card) {
      const isSel = i === ed.sel;
      UI.rect(ctx, rx - 2, ry - 2, rw + 4, rh + 4, '#000030', isSel ? '#ffff55' : BORDER_COLORS[card.border], isSel ? 3 : 2);
      for (let r = 0; r < 7; r++) for (let c = 0; c < 7; c++) {
        const isHead = (r === card.headRow && c === card.headCol);
        drawCardCell(card.cells[r * 7 + c], rx + c * 18, ry + r * 12, 18, 12, isHead, isSel);
      }
      UI.txt(ctx, `КАРТА ${i + 1}`, rx + rw - 2, ry - 11, isSel ? '#ffff55' : '#55ffff', 9, 'right');
      if (ed.mode === 'delete' && UI.inRect(mouse.x, mouse.y, [rx, ry, rw, rh])) {
        UI.rect(ctx, rx, ry, rw, rh, 'rgba(255,0,0,0.25)', '#ff5555', 3);
      }
    } else {
      UI.rect(ctx, rx, ry, rw, rh, 'rgba(0,0,32,0.55)', '#005555', 1);
      if (ed.mode === 'insert' && UI.inRect(mouse.x, mouse.y, [rx, ry, rw, rh])) {
        UI.rect(ctx, rx, ry, rw, rh, 'rgba(0,255,0,0.12)', '#55ff55', 2);
        UI.txt(ctx, '+', rx + rw / 2, ry + rh / 2 - 10, '#55ff55', 22, 'center');
      }
    }
  }
  // right panel
  UI.rect(ctx, 470, 4, 166, 342, '#000060', '#00aaaa', 2);
  UI.txt(ctx, ed.snake.name, 477, 8, '#ffff55', 11);
  UI.txt(ctx, `Уровень: ${LEVEL_NAMES[ed.level]}`, 477, 21, '#55ffff', 9);
  UI.txt(ctx, `Карт: ${ed.cards.length}/9   Режим: ${ED_MODE_LABELS[ED_MODES.indexOf(ed.mode)]}`, 477, 32, '#ffffff', 8);
  // symbols
  UI.txt(ctx, 'СИМВОЛ (что ищем на поле):', 477, 44, '#ffff55', 8);
  for (let x = 0; x <= 8; x++) {
    const r = SYMBOL_BTN[x]; const hov = UI.inRect(mouse.x, mouse.y, r); const act = ed.brush.x === x;
    const disabled = (x === 8 && ed.level < 2);
    UI.rect(ctx, r[0], r[1], r[2], r[3], act ? '#0000aa' : (hov && !disabled ? '#000080' : '#000040'), act ? '#ffff55' : '#00aaaa', act ? 2 : 1);
    drawMiniIcon(x, r[0] + 2, r[1] + 2, 16, 12);
    UI.txt(ctx, EXPECTED_INFO[x].short, r[0] + r[2] / 2, r[1] + 17, disabled ? '#555555' : (act ? '#ffff55' : '#ffffff'), 7, 'center');
  }
  // colours
  UI.txt(ctx, 'ЦВЕТ ЭЛЕМЕНТА:', 477, 157, '#ffff55', 8);
  const elemAllowed = (e) => ed.level === 2 || (ed.level === 1 ? (e === 2 || e === 3) : e === 3);
  for (let e = 0; e < 5; e++) {
    const r = COLOR_BTN[e]; const hov = UI.inRect(mouse.x, mouse.y, r); const act = ed.brush.e === e; const ok = elemAllowed(e);
    UI.rect(ctx, r[0], r[1], r[2], r[3], act ? '#0000aa' : (hov && ok ? '#000080' : '#000040'), act ? '#ffff55' : '#00aaaa', act ? 2 : 1);
    const info = ELEM_INFO[e];
    ctx.fillStyle = ok ? info.color : '#444444';
    if (info.kind === 'OR') { ctx.beginPath(); ctx.arc(r[0] + 15, r[1] + 9, 6, 0, Math.PI * 2); ctx.fill(); }
    else ctx.fillRect(r[0] + 8, r[1] + 3, 14, 12);
    UI.txt(ctx, ['И1', 'ОР1', 'ОР2', 'ОБ', 'И2'][e], r[0] + 15, r[1] + 17, ok ? '#ffffff' : '#555555', 7, 'center');
  }
  // except
  {
    const r = EXCEPT_BTN; const hov = UI.inRect(mouse.x, mouse.y, r); const ok = ed.level >= 1; const act = ed.brush.f === 1;
    UI.rect(ctx, r[0], r[1], r[2], r[3], act ? '#550000' : (hov && ok ? '#000080' : '#000040'), act ? '#ff5555' : '#00aaaa', act ? 2 : 1);
    UI.txt(ctx, 'КРОМЕ (не)', r[0] + r[2] / 2, r[1] + 5, ok ? (act ? '#ff5555' : '#ffffff') : '#555555', 8, 'center');
  }
  // border colours (expert)
  for (let b = 0; b < 5; b++) {
    const r = BORDER_BTN[b]; const ok = ed.level === 2; const card = ed.cards[ed.sel]; const act = card && card.border === b;
    UI.rect(ctx, r[0], r[1], r[2], r[3], ok ? BORDER_COLORS[b] : '#333333', act ? '#ffffff' : '#00aaaa', act ? 2 : 1);
  }
  UI.txt(ctx, 'рамка', 556, 221, '#aaaaaa', 7);
  // mode buttons
  for (let m = 0; m < 3; m++) {
    const r = MODE_BTN[m]; const hov = UI.inRect(mouse.x, mouse.y, r); const act = ed.mode === ED_MODES[m];
    UI.rect(ctx, r[0], r[1], r[2], r[3], act ? '#00aaaa' : (hov ? '#000080' : '#000040'), act ? '#ffff55' : '#00aaaa', act ? 2 : 1);
    UI.txt(ctx, ED_MODE_LABELS[m], r[0] + r[2] / 2, r[1] + 5, act ? '#000030' : '#ffffff', 8, 'center', !act);
  }
  // save / exit / clear
  for (const [r, label, prim] of [[ED_SAVE_BTN, 'СОХРАНИТЬ', true], [ED_EXIT_BTN, 'ОСНОВНОЕ МЕНЮ', false], [ED_CLEAR_BTN, 'ОЧИСТИТЬ КАРТУ', false]]) {
    const hov = UI.inRect(mouse.x, mouse.y, r);
    UI.rect(ctx, r[0], r[1], r[2], r[3], prim ? (hov ? '#ffffaa' : '#ffff55') : (hov ? '#00aaaa' : '#000080'), '#ffffff', 1);
    UI.txt(ctx, label, r[0] + r[2] / 2, r[1] + 6, prim ? '#000060' : '#ffffff', 10, 'center', !prim);
  }
  // messages / help (wrapped to panel width)
  const helpText = ed.msg ? ed.msg : (ed.mode === 'edit'
    ? 'Клик по клетке ставит выбранный символ. Повторный клик очищает клетку. Квадрат = И-цвет (все клетки), круг = ИЛИ-цвет (любая).'
    : (ed.mode === 'insert' ? 'Клик по карте вставит копию перед ней (до 9 карт).' : 'Клик по карте удалит её (минимум 1 карта).'));
  const lines = UI.wrapText(ctx, helpText, 152, 6.5).slice(0, 3);
  lines.forEach((l, i) => UI.txt(ctx, l, 477, 323 + i * 7, ed.msg ? '#55ff55' : '#aaaaaa', 6.5));
}

function elemAllowedInEditor(e) { return ed.level === 2 || (ed.level === 1 ? (e === 2 || e === 3) : e === 3); }

function applyBrush(card, r, c) {
  const idx = r * 7 + c; const cell = card.cells[idx];
  const isHead = (card.headRow === r && card.headCol === c);
  if (ed.brush.x === 8) {
    if (ed.level < 2) { ed.msg = 'Сдвиг головы — только ПРОФЕССИОНАЛ'; beep(200, 0.08); return; }
    if (isHead) { ed.msg = 'Голова уже здесь'; return; }
    const old = card.cells[card.headRow * 7 + card.headCol];
    old[0] = 3; old[1] = 0; old[2] = 9;
    cell[0] = 3; cell[1] = 0; cell[2] = 8;
    card.headRow = r; card.headCol = c; ed.msg = 'Голова перенесена'; beep(760, 0.05); return;
  }
  if (isHead) { ed.msg = 'Это клетка головы: двигайте её символом «своя голова»'; beep(200, 0.08); return; }
  if (ed.brush.x === 9 || (cell[0] === ed.brush.e && cell[1] === ed.brush.f && cell[2] === ed.brush.x)) {
    cell[0] = 3; cell[1] = 0; cell[2] = 9;
  } else {
    cell[0] = ed.brush.e; cell[1] = ed.brush.f; cell[2] = ed.brush.x;
  }
  ed.msg = ''; beep(620, 0.03);
}

function onEditorClick(x, y) {
  if (x >= 470) { onEditorPanel(x, y); return; }
  // card slots / cells
  for (let i = 0; i < 9; i++) {
    const [rx, ry, rw, rh] = CARD_RECTS[i];
    if (!UI.inRect(x, y, [rx, ry, rw, rh])) continue;
    if (ed.mode === 'insert') {
      if (ed.cards.length >= 9) { ed.msg = 'Уже 9 карт — больше нельзя'; beep(200, 0.08); return; }
      const at = Math.min(i, ed.cards.length);
      const src = ed.cards[Math.min(ed.sel, ed.cards.length - 1)] || makeEmptyCard(0);
      ed.cards.splice(at, 0, cloneCard(src)); ed.sel = at; ed.mode = 'edit'; ed.msg = `Карта вставлена (позиция ${at + 1})`; beep(760, 0.06); return;
    }
    if (ed.mode === 'delete') {
      if (ed.cards.length <= 1) { ed.msg = 'Нельзя удалить единственную карту'; beep(200, 0.08); return; }
      if (i >= ed.cards.length) return;
      ed.cards.splice(i, 1); ed.sel = Math.min(ed.sel, ed.cards.length - 1); ed.msg = 'Карта удалена'; beep(300, 0.07); return;
    }
    if (i >= ed.cards.length) return;
    ed.sel = i; ed.msg = '';
    const r = Math.floor((y - ry) / 12), c = Math.floor((x - rx) / 18);
    if (r >= 0 && r < 7 && c >= 0 && c < 7) applyBrush(ed.cards[i], r, c);
    return;
  }
}

function onEditorPanel(x, y) {
  for (let i = 0; i <= 8; i++) if (UI.inRect(x, y, SYMBOL_BTN[i])) {
    if (i === 8 && ed.level < 2) { ed.msg = 'Своя голова (сдвиг) — только ПРОФЕССИОНАЛ'; beep(200, 0.08); return; }
    ed.brush.x = i; ed.msg = ''; beep(600, 0.04); return;
  }
  for (let e = 0; e < 5; e++) if (UI.inRect(x, y, COLOR_BTN[e])) {
    if (!elemAllowedInEditor(e)) { ed.msg = 'Этот цвет недоступен на вашем уровне'; beep(200, 0.08); return; }
    ed.brush.e = e; ed.msg = ''; beep(600, 0.04); return;
  }
  if (UI.inRect(x, y, EXCEPT_BTN)) {
    if (ed.level < 1) { ed.msg = 'КРОМЕ доступно с уровня ЛЮБИТЕЛЬ'; beep(200, 0.08); return; }
    ed.brush.f ^= 1; ed.msg = ''; beep(500, 0.04); return;
  }
  for (let b = 0; b < 5; b++) if (UI.inRect(x, y, BORDER_BTN[b])) {
    if (ed.level < 2) { ed.msg = 'Цвет рамки — только ПРОФЕССИОНАЛ'; beep(200, 0.08); return; }
    ed.cards[ed.sel].border = b; ed.msg = 'Цвет рамки изменён'; beep(600, 0.04); return;
  }
  for (let m = 0; m < 3; m++) if (UI.inRect(x, y, MODE_BTN[m])) { ed.mode = ED_MODES[m]; ed.msg = ''; beep(520, 0.05); return; }
  if (UI.inRect(x, y, ED_SAVE_BTN)) { edSave(); beep(880, 0.08); return; }
  if (UI.inRect(x, y, ED_CLEAR_BTN)) {
    const c = ed.cards[ed.sel]; const hr = c.headRow, hc = c.headCol;
    for (let i = 0; i < 49; i++) c.cells[i] = [3, 0, 9];
    c.cells[hr * 7 + hc] = [3, 0, 8]; c.headRow = hr; c.headCol = hc;
    ed.msg = 'Карта очищена'; beep(400, 0.06); return;
  }
  if (UI.inRect(x, y, ED_EXIT_BTN)) { edSave(); screen = 'menu'; beep(440, 0.05); return; }
}

// ============================== BATTLE ==============================
const BTN_RECTS = [
  [492, 115, 122, 22], [492, 140, 122, 22], [492, 165, 122, 22], [492, 190, 122, 22], [492, 215, 122, 22],
];
const BTN_LABELS = ['НАЧАТЬ', 'МЕДЛЕННО', 'СТОП', 'ЗВУК', 'КОНЕЦ БОЯ'];
const BTN_ICONS = ['2-start', '2-slow', '2-stop', '2-sound', '2-exit'];
let bt = null;

function startBattle(slotIds) {
  const snakes = slotIds.map(id => id ? app.snakes[id] : null);
  const E = new Battle(snakes, Math.random);
  bt = {
    E, phase: 'intro', t: 0, introT: 0, slowMode: false, acc: 0, speed: 110,
    before: snakes.map(s => s ? s.rating : 0), final: null, events: [], flash: 0,
  };
  screen = 'battle';
  beep(440, 0.08); beep(660, 0.08);
}

function toggleSound() { app.soundOn = !app.soundOn; saveState(); beep(700, 0.05); }

function updateBattle(dt) {
  if (!bt) return;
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
    bt.events.push(r.event);
    if (r.event.bite) { bt.flash = 1; beep(180, 0.06, 'square', 0.05); }
    if (r.event.killed) { beep(90, 0.22, 'sawtooth', 0.06); }
  }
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
      if (bt.phase === 'intro') bt.phase = 'ready';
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
  if (bt.phase === 'run' && bt.slowMode && UI.inRect(x, y, [32, 24, 400, 300])) battleStep();
}

function drawPassportCard(x, y, slot, w = 180, h = 62) {
  const S = bt.E.snakes[slot]; if (!S) return;
  const cols = snakeColors(S.data.color);
  UI.rect(ctx, x, y, w, h, '#000060', '#ffff55', 2);
  UI.rect(ctx, x + 5, y + 6, 12, h - 12, cols[0], '#ffffff', 1);
  UI.rect(ctx, x + 7, y + 9, 8, 4, cols[1]);
  UI.txt(ctx, S.data.name.slice(0, 8), x + 22, y + 5, '#ffffff', 11);
  UI.txt(ctx, `рейтинг ${S.data.rating}`, x + 22, y + 19, '#55ffff', 9);
  UI.txt(ctx, `${S.data.cards.length} карт · ${LEVEL_NAMES[S.data.level] || '—'}`, x + 22, y + 31, '#ffff55', 8);
  UI.txt(ctx, S.alive ? `длина ${S.score}` : 'выбыла', x + 22, y + 43, S.alive ? '#55ff55' : '#ff5555', 9);
}

function drawBattle() {
  if (!bt) return;
  const E = bt.E;
  UI.drawImg(ctx, 'plan3', 0, 0);
  // field background
  UI.rect(ctx, 32, 24, 400, 300, '#000018', '#00aaaa', 1);
  ctx.strokeStyle = '#000040'; ctx.lineWidth = 1;
  for (let c = 0; c <= 25; c++) { ctx.beginPath(); ctx.moveTo(32 + c * 16 + 0.5, 24); ctx.lineTo(32 + c * 16 + 0.5, 324); ctx.stroke(); }
  for (let r = 0; r <= 25; r++) { ctx.beginPath(); ctx.moveTo(32, 24 + r * 12 + 0.5); ctx.lineTo(432, 24 + r * 12 + 0.5); ctx.stroke(); }
  // build head dir lookup
  const headDir = new Map();
  for (const s of E.activeSlots) {
    const S = E.snakes[s]; if (!S.alive || S.length <= 0) continue;
    const hc = S.ring[S.headpos]; headDir.set(hc.r * FIELD_W + hc.c, hc.dir);
  }
  for (let r = 6; r <= 30; r++) for (let c = 6; c <= 30; c++) {
    const cell = E.field[r * FIELD_W + c]; if (cell.el === 0) continue;
    const x = 32 + (c - 6) * 16, y = 24 + (r - 6) * 12;
    const S = E.snakes[cell.owner];
    const dead = !S || !S.alive;
    const cols = S ? snakeColors(S.data.color) : ['#666', '#999', '#333'];
    if (cell.el === 8) {
      const dir = headDir.has(r * FIELD_W + c) ? headDir.get(r * FIELD_W + c) : 0;
      drawSnakeHead(x, y, 16, 12, dir, cols, dead);
    } else if (cell.el === 4) drawSnakeTail(x, y, 16, 12, 0, cols, dead);
    else if (cell.el === 6) drawSnakeBody(x, y, 16, 12, 0, cols, dead);
  }
  // info rows
  for (let s = 0; s < 4; s++) {
    const y = 6 + s * 13; const S = E.snakes[s];
    UI.rect(ctx, 490, y, 144, 12, s === E.turnSlot && bt.phase === 'run' ? '#0000aa' : '#000060', '#00aaaa', 1);
    if (S) {
      const cols = snakeColors(S.data.color);
      ctx.fillStyle = cols[0]; ctx.fillRect(493, y + 1, 9, 10);
      ctx.fillStyle = cols[1]; ctx.fillRect(495, y + 4, 5, 3);
      UI.txt(ctx, S.data.name.slice(0, 8), 505, y + 1, S.alive ? '#ffffff' : '#777777', 9);
      UI.txt(ctx, S.alive ? String(S.score) : '×', 630, y + 1, S.alive ? '#ffff55' : '#ff5555', 9, 'right');
    } else UI.txt(ctx, '—', 505, y + 1, '#555555', 9);
  }
  // timer
  const prog = Math.max(0, Math.min(1, 1 - (E.segments + (25 - E.ticksLeft) / 25) / 22));
  UI.drawImg(ctx, 'time', 492, 66);
  ctx.fillStyle = '#000060'; ctx.fillRect(492 + 155 * prog, 66, 155 * (1 - prog) + 1, 11);
  UI.rect(ctx, 492, 66, 155, 11, null, '#ffffff', 1);
  // buttons
  for (let i = 0; i < 5; i++) {
    const r = BTN_RECTS[i]; const hov = UI.inRect(mouse.x, mouse.y, r);
    let active = false;
    if (i === 0) active = (bt.phase === 'ready' || bt.phase === 'run');
    if (i === 1) active = bt.slowMode;
    if (i === 3) active = app.soundOn;
    UI.rect(ctx, r[0], r[1], r[2], r[3], active ? '#006060' : (hov ? '#0000aa' : '#000060'), hov ? '#ffffff' : (active ? '#55ff55' : '#ffff55'), 2);
    const im = IMG[BTN_ICONS[i]];
    if (im) ctx.drawImage(im, 0, 0, 28, 23, r[0] + 4, r[1] + 1, 26, 20);
    UI.txt(ctx, BTN_LABELS[i], r[0] + 36, r[1] + 6, active ? '#55ff55' : '#ffff55', 10);
  }
  // debug card panel in slow mode
  if (bt.slowMode) {
    UI.rect(ctx, 490, 242, 144, 100, '#000040', '#00aaaa', 2);
    UI.txt(ctx, 'КАРТА ЗМЕИ 1', 495, 245, '#ffff55', 8);
    const dec = E.lastDecision;
    const S0 = E.snakes[0];
    if (dec && dec.slot === 0 && dec.cardIndex >= 0 && S0) {
      const ori = cardOrientations(S0.data.cards[dec.cardIndex]);
      const card = dec.variant ? ori.flip[dec.dir] : ori.ori[dec.dir];
      const ox = 496, oy = 258;
      UI.rect(ctx, ox - 2, oy - 2, 7 * 16 + 4, 7 * 11 + 4, '#000020', BORDER_COLORS[card.border], 2);
      for (let r = 0; r < 7; r++) for (let c = 0; c < 7; c++) {
        const cell = card.cells[r * 7 + c]; const x = ox + c * 16, y = oy + r * 11;
        drawMiniIcon(cell[2], x, y, 15, 10);
        if (cell[1] & 1) { ctx.strokeStyle = '#ff5555'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(x + 1, y + 1); ctx.lineTo(x + 14, y + 9); ctx.moveTo(x + 14, y + 1); ctx.lineTo(x + 1, y + 9); ctx.stroke(); }
      }
      UI.txt(ctx, `карта ${dec.cardIndex + 1}, ход: ${DIR_NAME[dec.dir]}`, 495, 333, '#55ffff', 7);
    } else {
      UI.txt(ctx, 'карта не совпала —', 500, 275, '#aaaaaa', 9);
      UI.txt(ctx, 'ход случайный', 500, 287, '#aaaaaa', 9);
    }
  }
  // passports (intro / ready)
  if (bt.phase === 'intro' || bt.phase === 'ready') {
    const slots = E.activeSlots;
    const tt = bt.phase === 'intro' ? Math.min(1, bt.t / 850) : 1;
    const ease = 1 - Math.pow(1 - tt, 3);
    slots.forEach((s, i) => {
      const tx = 44 + (i % 2) * 190, ty = 66 + Math.floor(i / 2) * 78;
      const sx = 660 + i * 12;
      const x = sx + (tx - sx) * ease, y = ty;
      drawPassportCard(x, y, s);
    });
    if (bt.phase === 'ready') {
      UI.rect(ctx, 110, 232, 244, 30, '#000060', '#ffff55', 2);
      UI.txt(ctx, 'Нажмите «НАЧАТЬ» или ПРОБЕЛ', 232, 241, '#ffff55', 10, 'center');
    }
  }
  // slow mode hint
  if (bt.phase === 'run' && bt.slowMode) {
    UI.rect(ctx, 96, 332 - 4, 272, 16, '#000060', '#00aaaa', 1);
    UI.txt(ctx, 'МЕДЛЕННО: ПРОБЕЛ / клик по полю — один шаг', 232, 334, '#55ffff', 8, 'center');
  }
  // round over overlay
  if (bt.phase === 'over' && bt.final) {
    UI.rect(ctx, 0, 0, W, H, 'rgba(0,0,40,0.55)', null);
    UI.rect(ctx, 150, 84, 340, 190, '#000060', '#ffff55', 3);
    const f = bt.final; const winner = f.winner;
    const title = winner < 0 ? 'НИЧЬЯ' : 'ПОБЕДИТЕЛЬ';
    UI.txt(ctx, title, 320, 94, '#ffff55', 16, 'center');
    if (winner >= 0) {
      const S = E.snakes[winner]; const d = S.data;
      UI.txt(ctx, `${d.name}`, 320, 118, '#ffffff', 14, 'center');
      UI.txt(ctx, `длина ${S.score}`, 320, 136, '#55ff55', 11, 'center');
      UI.txt(ctx, `рейтинг: ${bt.before[winner]} → ${d.rating}`, 320, 152, '#55ffff', 11, 'center');
    } else {
      UI.txt(ctx, `лучшая длина: ${f.bestScore}`, 320, 122, '#55ffff', 11, 'center');
    }
    // table
    let yy = 174;
    for (const s of E.activeSlots) {
      const S = E.snakes[s]; const d = S.data;
      UI.txt(ctx, `${d.name.slice(0, 8)}: ${S.score} (${bt.before[s]}→${d.rating})`, 320, yy, winner === s ? '#ffff55' : '#ffffff', 9, 'center');
      yy += 11;
    }
    UI.txt(ctx, bt.E.endReason === 'time' ? 'Время боя вышло' : (bt.E.endReason === 'elimination' ? 'Осталась одна змея' : 'Бой остановлен'), 320, 238, '#aaaaaa', 9, 'center');
    UI.txt(ctx, 'ENTER / клик — в основное меню', 320, 254, '#55ff55', 10, 'center');
  }
  // intro skip / over click handled in onBattleClick
  if (bt.phase === 'intro') UI.txt(ctx, 'клик — пропустить', 432, 328, '#555555', 7, 'right');
}

// ============================== HELP ==============================
let helpState = { idx: 0, chunks: [] };
function openHelp() {
  helpState.chunks = [];
  for (let pi = 0; pi < helpData.ru.length; pi++) {
    const lines = UI.wrapText(ctx, helpData.ru[pi], 590, 10);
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
const HELP_PREV = [30, 316, 110, 26], HELP_NEXT = [500, 316, 110, 26], HELP_MENU = [265, 316, 110, 26];
function drawHelp() {
  ctx.fillStyle = '#000060'; ctx.fillRect(0, 0, W, H);
  UI.rect(ctx, 0, 0, W, H, null, '#00aaaa', 2);
  UI.txt(ctx, 'ПОМОЩЬ / РУКОВОДСТВО', 320, 8, '#ffff55', 14, 'center');
  const ch = helpState.chunks[helpState.idx];
  if (ch) {
    ch.lines.forEach((l, i) => UI.txt(ctx, l, 25, 32 + i * 10.5, '#ffffff', 10, 'left', false));
  } else UI.txt(ctx, 'Текст руководства не найден.', 320, 160, '#aaaaaa', 12, 'center');
  UI.txt(ctx, `стр. ${helpState.idx + 1} / ${helpState.chunks.length}`, 320, 300, '#55ffff', 10, 'center');
  for (const [r, label, dis] of [[HELP_PREV, '◄ НАЗАД', helpState.idx <= 0], [HELP_MENU, 'МЕНЮ', false], [HELP_NEXT, 'ВПЕРЁД ►', helpState.idx >= helpState.chunks.length - 1]]) {
    const hov = UI.inRect(mouse.x, mouse.y, r) && !dis;
    UI.rect(ctx, r[0], r[1], r[2], r[3], hov ? '#0000aa' : '#000080', hov ? '#ffffff' : '#00aaaa', 2);
    UI.txt(ctx, label, r[0] + r[2] / 2, r[1] + 7, dis ? '#555555' : '#ffff55', 10, 'center');
  }
}
function onHelpClick(x, y) {
  if (UI.inRect(x, y, HELP_PREV)) helpNav(-1);
  else if (UI.inRect(x, y, HELP_NEXT)) helpNav(1);
  else if (UI.inRect(x, y, HELP_MENU)) { screen = 'menu'; beep(440, 0.05); }
  else if (y > 30 && y < 300) helpNav(1);
}

// ============================== TITLES / EXIT ==============================
const TITLES_LINES = [
  ['ЗМЕИНЫЙ БОЙ', '#ffff55', 22],
  ['SNAKE BATTLE', '#55ffff', 16],
  ['', '#fff', 8],
  ['Оригинальная игра: GAMOS, 1992–1995 (версия 2.2)', '#ffffff', 12],
  ['Идея и программирование: А. Власов (GAMOS)', '#ffffff', 11],
  ['Графика: GAMOS · Драйвер SPEGAVGA.DRV: Андрей Власов, 1990', '#aaaaaa', 10],
  ['Обзор в журнале «Инфорком-Пресс»: Георгий Евсеев, Сергей Симонович, 1994', '#aaaaaa', 10],
  ['', '#fff', 8],
  ['HTML5-порт по декомпилированному SNAKE.EXE:', '#55ff55', 12],
  ['— формат .SNK/.REC, шифр XOR-цепочкой и GPF/LZSS-распаковка', '#ffffff', 10],
  ['— алгоритм сравнения карт 7×7 (8 ориентаций, ИЛИ/И/КРОМЕ)', '#ffffff', 10],
  ['— бой 25×25, откусывание хвостов, рейтинг и таймер', '#ffffff', 10],
  ['— оригинальные спрайты, шрифты и 15 змей из комплекта игры', '#ffffff', 10],
  ['', '#fff', 8],
  ['СПАСИБО ЗА ИГРУ!  (клик / Esc — в меню)', '#ffff55', 11],
];
function drawTitles() {
  ctx.fillStyle = '#000060'; ctx.fillRect(0, 0, W, H);
  UI.rect(ctx, 0, 0, W, H, null, '#00aaaa', 2);
  let y = 24;
  for (const [s, col, size] of TITLES_LINES) { if (s) UI.txt(ctx, s, 320, y, col, size, 'center'); y += size + 8; }
}
function drawExit() {
  ctx.fillStyle = '#000000'; ctx.fillRect(0, 0, W, H);
  UI.txt(ctx, 'ВЫХОД...', 320, 140, '#ffff55', 22, 'center');
  UI.txt(ctx, 'В оригинале здесь был возврат в DOS.', 320, 180, '#aaaaaa', 11, 'center');
  UI.txt(ctx, 'Нажмите любую клавишу или кликните, чтобы вернуться в меню.', 320, 204, '#55ffff', 10, 'center');
}

main().catch(err => { console.error(err); document.body.innerHTML = '<pre style="color:#f55;padding:20px">Ошибка загрузки: ' + err + '</pre>'; });
