// Low-level browser helpers: assets, canvas, pixel-art drawing, text, DOM dialogs
export const W = 640, H = 350;

export const EGA = [
  '#000000', '#0000aa', '#00aa00', '#00aaaa', '#aa0000', '#aa00aa', '#aa5500', '#aaaaaa',
  '#555555', '#5555ff', '#55ff55', '#55ffff', '#ff5555', '#ff55ff', '#ffff55', '#ffffff'
];

// 16 snake colour schemes (sampled from BODYALL.BLO rows): [main, secondary, dark]
export const SNAKE_COLORS = [
  ['#ff5555', '#ffffff', '#aa0000'],
  ['#55ffff', '#55ff55', '#00aaaa'],
  ['#aaaaaa', '#555555', '#ffffff'],
  ['#aa00aa', '#aa0000', '#aaaaaa'],
  ['#00aaaa', '#00aa00', '#55ffff'],
  ['#5555ff', '#00aaaa', '#ffffff'],
  ['#aa00aa', '#aa0000', '#5555ff'],
  ['#555555', '#5555ff', '#aaaaaa'],
  ['#aa00aa', '#5555ff', '#55ffff'],
  ['#55ffff', '#55ff55', '#ffffff'],
  ['#ff55ff', '#ffff55', '#ff5555'],
  ['#aa5500', '#5555ff', '#ffff55'],
  ['#00aaaa', '#aaaaaa', '#00aa00'],
  ['#55ff55', '#555555', '#00aaaa'],
  ['#00aa00', '#55ff55', '#aa5500'],
  ['#aa0000', '#00aaaa', '#00aa00'],
];
export const BORDER_COLORS = ['#ffff55', '#ff55ff', '#55ffff', '#55ff55', '#ff5555'];
export const LEVEL_NAMES = ['НОВИЧОК', 'ЛЮБИТЕЛЬ', 'ПРОФЕССИОНАЛ'];
export const COLOR_NAMES = ['красный', 'циан', 'серый', 'пурпурный', 'бирюзовый', 'синий', 'фиолетовый', 'сине-серый', 'лиловый', 'аква', 'розовый', 'коричневый', 'морской', 'салатовый', 'зелёный', 'тёмно-красный'];

export function snakeColors(color) {
  return SNAKE_COLORS[((color | 0) % 16 + 16) % 16];
}

const IMG_LIST = [
  '1-9', '15-pict', '2-exit', '2-slow', '2-sound', '2-start', '2-stop', 'advanced', 'bodyall',
  'card', 'clscard', 'col-up', 'coldown', 'color', 'expert', 'kasseta1', 'kasseta2', 'kasseta3',
  'kasseta4', 'kasseta5', 'kasseta6', 'kassets', 'keydown', 'keyup', 'kursor', 'letter',
  'mkbattle', 'mkbrain', 'mkcolor', 'mkpass', 'mundown', 'munup', 'novice', 'opncard', 'panel1',
  'pickup', 'pict-c', 'plan1', 'plan2', 'plan3', 'r_mkpass', 'rclscard', 'rpasopen', 'rplan2',
  'time', 'vorota1', 'vorota2', 'vorota3', 'vorota4', 'zah_kass', 'zahvat1', 'shrift_1', 'rshrif_1',
  'rshrif_2', 'shrift_2'
];

export const IMG = {};

export async function loadAssets(base = 'assets/') {
  const jobs = IMG_LIST.map(name => new Promise((resolve) => {
    const im = new Image();
    im.onload = () => { IMG[name] = im; resolve(); };
    im.onerror = () => { console.warn('image failed', name); resolve(); };
    im.src = `${base}img/${name}.png`;
  }));
  await Promise.all(jobs);
}

export function setupCanvas(canvas, scale = 2) {
  canvas.width = W * scale;
  canvas.height = H * scale;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  return ctx;
}

export function drawImg(ctx, name, x, y, w, h) {
  const im = IMG[name];
  if (!im) return;
  if (w === undefined) ctx.drawImage(im, Math.round(x), Math.round(y));
  else ctx.drawImage(im, Math.round(x), Math.round(y), Math.round(w), Math.round(h));
}

export function txt(ctx, s, x, y, color = '#ffffff', size = 10, align = 'left', outline = true) {
  ctx.save();
  ctx.font = `bold ${size}px "Courier New", Consolas, "Lucida Console", monospace`;
  ctx.textAlign = align;
  ctx.textBaseline = 'top';
  if (outline) {
    ctx.fillStyle = '#000000';
    ctx.fillText(s, x + 1, y + 1);
  }
  ctx.fillStyle = color;
  ctx.fillText(s, x, y);
  ctx.restore();
}

export function wrapText(ctx, s, maxWidth, size = 10) {
  ctx.save();
  ctx.font = `bold ${size}px "Courier New", Consolas, monospace`;
  const out = [];
  for (const para of String(s).split('\n')) {
    if (!para.trim()) { out.push(''); continue; }
    const words = para.split(/\s+/);
    let line = '';
    for (const w of words) {
      const t = line ? line + ' ' + w : w;
      if (ctx.measureText(t).width > maxWidth && line) { out.push(line); line = w; }
      else line = t;
    }
    if (line) out.push(line);
  }
  ctx.restore();
  return out;
}

export function rect(ctx, x, y, w, h, fill, stroke, lw = 1) {
  if (fill) { ctx.fillStyle = fill; ctx.fillRect(x, y, w, h); }
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lw; ctx.strokeRect(x + lw / 2, y + lw / 2, w - lw, h - lw); }
}

export function inRect(x, y, r) {
  return x >= r[0] && y >= r[1] && x < r[0] + r[2] && y < r[1] + r[3];
}

export function roundRect(ctx, x, y, w, h, r, fill, stroke) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = 1; ctx.stroke(); }
}

// ---------- DOM dialogs ----------
let dlgRoot = null;
export function initDialogs(root) { dlgRoot = root; }

export function isDialogOpen() { return dlgRoot && dlgRoot.classList.contains('open'); }

function openDialog(build) {
  return new Promise((resolve) => {
    const root = dlgRoot;
    root.innerHTML = '';
    root.classList.add('open');
    const box = document.createElement('div');
    box.className = 'dlg-box';
    root.appendChild(box);
    const close = (val) => { root.classList.remove('open'); root.innerHTML = ''; resolve(val); };
    build(box, close);
  });
}

export function dialogInfo(title, text, button = 'OK') {
  return openDialog((box, close) => {
    box.innerHTML = `<div class="dlg-title">${escapeHtml(title)}</div><div class="dlg-text">${escapeHtml(text).replace(/\n/g, '<br>')}</div>`;
    const btn = document.createElement('button');
    btn.className = 'dlg-btn'; btn.textContent = button;
    btn.onclick = () => close(true);
    box.appendChild(btn);
    btn.focus();
  });
}

export function dialogConfirm(title, text, okText = 'ДА', cancelText = 'НЕТ') {
  return openDialog((box, close) => {
    box.innerHTML = `<div class="dlg-title">${escapeHtml(title)}</div><div class="dlg-text">${escapeHtml(text).replace(/\n/g, '<br>')}</div>`;
    const row = document.createElement('div'); row.className = 'dlg-row';
    const ok = document.createElement('button'); ok.className = 'dlg-btn'; ok.textContent = okText; ok.onclick = () => close(true);
    const no = document.createElement('button'); no.className = 'dlg-btn'; no.textContent = cancelText; no.onclick = () => close(false);
    row.append(ok, no); box.appendChild(row); ok.focus();
  });
}

// fields: [{name,label,value,maxlength,type,placeholder}]
export function dialogForm(title, text, fields, buttons = [{id: 'ok', label: 'OK'}], extraHtml = '') {
  return openDialog((box, close) => {
    box.innerHTML = `<div class="dlg-title">${escapeHtml(title)}</div>` + (text ? `<div class="dlg-text">${escapeHtml(text).replace(/\n/g, '<br>')}</div>` : '');
    const form = document.createElement('div');
    const inputs = {};
    for (const f of fields) {
      const row = document.createElement('label'); row.className = 'dlg-field';
      const span = document.createElement('span'); span.textContent = f.label;
      const inp = document.createElement('input');
      inp.type = f.type || 'text';
      inp.value = f.value || '';
      if (f.maxlength) inp.maxLength = f.maxlength;
      if (f.placeholder) inp.placeholder = f.placeholder;
      inp.autocomplete = 'off';
      row.append(span, inp); form.appendChild(row); inputs[f.name] = inp;
    }
    box.appendChild(form);
    if (extraHtml) { const d = document.createElement('div'); d.innerHTML = extraHtml; box.appendChild(d); }
    const row = document.createElement('div'); row.className = 'dlg-row';
    let first = null;
    for (const b of buttons) {
      const btn = document.createElement('button');
      btn.className = 'dlg-btn' + (b.primary ? ' primary' : '');
      btn.textContent = b.label;
      btn.onclick = () => {
        const values = {};
        for (const k in inputs) values[k] = inputs[k].value;
        close({ button: b.id, values });
      };
      row.appendChild(btn); if (!first) first = btn;
    }
    box.appendChild(row);
    if (first) first.focus();
    box.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        const prim = box.querySelector('.dlg-btn.primary') || first;
        if (prim) prim.click();
      }
    });
  });
}

export function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// ---------- Sound ----------
let audioCtx = null;
export function beep(freq = 440, dur = 0.07, type = 'square', vol = 0.04) {
  try {
    if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    const o = audioCtx.createOscillator();
    const g = audioCtx.createGain();
    o.type = type; o.frequency.value = freq;
    g.gain.value = vol;
    g.gain.exponentialRampToValueAtTime(0.0001, audioCtx.currentTime + dur);
    o.connect(g); g.connect(audioCtx.destination);
    o.start(); o.stop(audioCtx.currentTime + dur);
  } catch (e) { /* ignore */ }
}
