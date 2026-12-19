(() => {
  'use strict';

  const SIZE = 16, TOTAL = SIZE * SIZE, KEY = 'pixelreplay.v1', BASE_DELAY = 70;
  const COLORS = ['#000000','#ffffff','#ff5c5c','#ff9f1c','#ffd23f','#72efdd','#2ec4b6','#4cc9f0',
                  '#4361ee','#7b2cbf','#ff4fa3','#8d5524','#c68642','#adb5bd','#495057','#2b9348'];
  const HEX = /^#[0-9a-f]{6}$/i;

  // ---- State ----
  let grid = Array(TOTAL).fill(null);      // current artwork (hex or null)
  let undoStack = [];                      // [{cells:[{i, prev, next}]}] one entry per stroke
  let redoStack = [];
  let color = COLORS[10], tool = 'brush', speed = 1;
  let stroke = null;                       // active stroke: {cells:[], seen:Set}
  let replaying = false, replayTimer = null, replayView = null, replayOps = [], replayPos = 0;

  // ---- DOM ----
  const $ = (s) => document.querySelector(s);
  const gridEl = $('#grid'), statusEl = $('#status'), paletteEl = $('#palette');
  const undoBtn = $('#undo-btn'), redoBtn = $('#redo-btn'), replayBtn = $('#replay-btn');
  const clearBtn = $('#clear-btn'), exportBtn = $('#export-btn'), customEl = $('#custom-color');
  const cells = [];

  function buildGrid() {
    const frag = document.createDocumentFragment();
    for (let i = 0; i < TOTAL; i++) {
      const d = document.createElement('div');
      d.className = 'cell'; d.dataset.i = i;
      cells.push(d); frag.appendChild(d);
    }
    gridEl.appendChild(frag);
  }
  function buildPalette() {
    COLORS.forEach((c) => {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'swatch'; b.style.background = c;
      b.dataset.color = c; b.setAttribute('aria-label', 'Color ' + c);
      paletteEl.appendChild(b);
    });
  }

  // ---- Rendering ----
  function paintEl(i, c) {
    cells[i].style.backgroundColor = c || '';
    cells[i].classList.toggle('filled', !!c);
  }
  function renderAll(data) { for (let i = 0; i < TOTAL; i++) paintEl(i, data[i]); }
  function setStatus(t) { statusEl.textContent = t; }
  function updateUI() {
    undoBtn.disabled = replaying || !undoStack.length;
    redoBtn.disabled = replaying || !redoStack.length;
    exportBtn.disabled = replaying;
    replayBtn.textContent = replaying ? 'Stop Replay' : 'Replay';
    replayBtn.disabled = !replaying && !undoStack.length;
    document.body.classList.toggle('replaying', replaying);
    document.body.classList.toggle('tool-eraser', tool === 'eraser');
    $('#count').textContent = undoStack.length + ' stroke' + (undoStack.length === 1 ? '' : 's') + ' saved';
    document.querySelectorAll('.tool').forEach((b) => {
      const on = b.dataset.tool === tool; b.classList.toggle('is-active', on); b.setAttribute('aria-pressed', on);
    });
    document.querySelectorAll('.speed').forEach((b) => {
      const on = Number(b.dataset.speed) === speed; b.classList.toggle('is-active', on); b.setAttribute('aria-pressed', on);
    });
    document.querySelectorAll('.swatch').forEach((b) => {
      b.classList.toggle('is-active', tool !== 'eraser' && b.dataset.color === color);
    });
  }

  // ---- Persistence ----
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify({ grid, undoStack, redoStack, color, tool, speed })); }
    catch (e) { /* storage full or blocked: app keeps working */ }
  }
  const okColor = (c) => c === null || (typeof c === 'string' && HEX.test(c));
  const okStroke = (s) => s && Array.isArray(s.cells) && s.cells.every((c) =>
    Number.isInteger(c.i) && c.i >= 0 && c.i < TOTAL && okColor(c.prev) && okColor(c.next));
  function load() {
    try {
      const d = JSON.parse(localStorage.getItem(KEY));
      if (!d || !Array.isArray(d.grid) || d.grid.length !== TOTAL || !d.grid.every(okColor)) return;
      if (!Array.isArray(d.undoStack) || !Array.isArray(d.redoStack)) return;
      if (!d.undoStack.every(okStroke) || !d.redoStack.every(okStroke)) return;
      grid = d.grid; undoStack = d.undoStack; redoStack = d.redoStack;
      if (HEX.test(d.color)) color = d.color;
      if (['brush', 'eraser', 'bucket'].includes(d.tool)) tool = d.tool;
      if ([1, 2, 4].includes(d.speed)) speed = d.speed;
    } catch (e) { /* ignore corrupt data */ }
  }

  // ---- Painting (Q1: one stroke = one undoStack entry, first touch of a cell wins) ----
  function touchCell(i) {
    if (!stroke || stroke.seen.has(i)) return;     // already touched in this drag: keep original prev
    stroke.seen.add(i);
    const next = tool === 'eraser' ? null : color;
    const prev = grid[i];
    if (prev === next) return;
    grid[i] = next; paintEl(i, next);
    stroke.cells.push({ i, prev, next });
  }
  function floodFill(start) {
    const target = grid[start], next = color;
    if (target === next) return;
    const q = [start], seen = new Set([start]);
    while (q.length) {
      const i = q.shift();
      stroke.seen.add(i);
      grid[i] = next; paintEl(i, next);
      stroke.cells.push({ i, prev: target, next });
      const x = i % SIZE, y = (i / SIZE) | 0;
      [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]].forEach(([nx, ny]) => {
        if (nx < 0 || ny < 0 || nx >= SIZE || ny >= SIZE) return;
        const n = ny * SIZE + nx;
        if (!seen.has(n) && grid[n] === target) { seen.add(n); q.push(n); }
      });
    }
  }
  function cellFromPoint(x, y) {
    const el = document.elementFromPoint(x, y);
    return el && el.classList.contains('cell') && gridEl.contains(el) ? Number(el.dataset.i) : -1;
  }
  function endStroke() {
    if (!stroke) return;
    const s = stroke; stroke = null;
    if (s.cells.length) {
      undoStack.push({ cells: s.cells });
      redoStack = [];                               // new edit clears the redo branch
      save(); setStatus(s.cells.length + ' pixel' + (s.cells.length === 1 ? '' : 's') + ' painted.');
    }
    updateUI();
  }

  gridEl.addEventListener('pointerdown', (e) => {
    if (replaying || e.button > 0) return;
    const i = cellFromPoint(e.clientX, e.clientY);
    if (i < 0) return;
    e.preventDefault();
    stroke = { cells: [], seen: new Set() };
    if (tool === 'bucket') { floodFill(i); endStroke(); } else touchCell(i);
  });
  gridEl.addEventListener('pointermove', (e) => {
    if (!stroke || replaying || tool === 'bucket') return;
    const i = cellFromPoint(e.clientX, e.clientY);
    if (i >= 0) touchCell(i);
  });
  // Listen on window so releasing outside the grid still ends the stroke cleanly
  window.addEventListener('pointerup', endStroke);
  window.addEventListener('pointercancel', endStroke);
  window.addEventListener('blur', endStroke);
  gridEl.addEventListener('contextmenu', (e) => e.preventDefault());

  // ---- Undo / Redo ----
  function undo() {
    if (replaying || stroke || !undoStack.length) return;
    const s = undoStack.pop();
    for (let k = s.cells.length - 1; k >= 0; k--) { const c = s.cells[k]; grid[c.i] = c.prev; paintEl(c.i, c.prev); }
    redoStack.push(s); save(); updateUI(); setStatus('Undid a stroke.');
  }
  function redo() {
    if (replaying || stroke || !redoStack.length) return;
    const s = redoStack.pop();
    s.cells.forEach((c) => { grid[c.i] = c.next; paintEl(c.i, c.next); });
    undoStack.push(s); save(); updateUI(); setStatus('Redid a stroke.');
  }

  // ---- Replay (Q2: reads a snapshot of undoStack taken at start) ----
  function startReplay() {
    if (replaying || !undoStack.length) return;
    replayOps = undoStack.flatMap((s) => s.cells.map((c) => ({ i: c.i, c: c.next })));
    replayView = Array(TOTAL).fill(null);
    replayPos = 0; replaying = true;
    renderAll(replayView); updateUI(); setStatus('Replaying…');
    tick();
  }
  function tick() {
    if (!replaying) return;
    if (replayPos >= replayOps.length) { stopReplay('Replay finished.'); return; }
    const op = replayOps[replayPos++];
    replayView[op.i] = op.c; paintEl(op.i, op.c);
    setStatus('Replaying… ' + replayPos + '/' + replayOps.length);
    replayTimer = setTimeout(tick, BASE_DELAY / speed);   // speed is read fresh every tick
  }
  function stopReplay(msg) {
    clearTimeout(replayTimer); replayTimer = null;
    replaying = false; replayView = null; replayOps = [];
    renderAll(grid);                                       // restore the real artwork
    updateUI(); if (msg) setStatus(msg);
  }

  // ---- Clear / Export ----
  function clearBoard() {
    if (replaying) stopReplay();                           // cancel timer first, then wipe
    endStroke();
    grid = Array(TOTAL).fill(null); undoStack = []; redoStack = [];
    renderAll(grid); save(); updateUI(); setStatus('Board cleared.');
  }
  function exportPng() {
    const px = 20, c = document.createElement('canvas');
    c.width = c.height = SIZE * px;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, c.width, c.height);
    grid.forEach((col, i) => { if (col) { ctx.fillStyle = col; ctx.fillRect((i % SIZE) * px, ((i / SIZE) | 0) * px, px, px); } });
    c.toBlob((b) => {
      if (!b) return;
      const a = document.createElement('a'), url = URL.createObjectURL(b);
      a.href = url; a.download = 'pixelreplay.png'; a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setStatus('PNG exported.');
    });
  }

  // ---- Controls ----
  paletteEl.addEventListener('click', (e) => {
    const b = e.target.closest('.swatch'); if (!b || replaying) return;
    color = b.dataset.color; if (tool === 'eraser') tool = 'brush';
    customEl.value = color; save(); updateUI();
  });
  customEl.addEventListener('input', () => {
    if (replaying) return;
    color = customEl.value; if (tool === 'eraser') tool = 'brush'; save(); updateUI();
  });
  document.querySelector('.tools').addEventListener('click', (e) => {
    const b = e.target.closest('.tool'); if (!b || replaying) return;
    tool = b.dataset.tool; save(); updateUI();
  });
  document.querySelector('.actions').addEventListener('click', (e) => {
    const b = e.target.closest('.speed'); if (!b) return;
    speed = Number(b.dataset.speed); save(); updateUI();   // allowed mid-replay
  });
  undoBtn.addEventListener('click', undo);
  redoBtn.addEventListener('click', redo);
  replayBtn.addEventListener('click', () => (replaying ? stopReplay('Replay stopped.') : startReplay()));
  clearBtn.addEventListener('click', clearBoard);
  exportBtn.addEventListener('click', exportPng);

  document.addEventListener('keydown', (e) => {
    if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
    const k = e.key.toLowerCase();
    if (k === 'z' && !e.shiftKey) { e.preventDefault(); undo(); }
    else if (k === 'y' || (k === 'z' && e.shiftKey)) { e.preventDefault(); redo(); }
  });

  // ---- Init ----
  buildGrid(); buildPalette(); load();
  customEl.value = color; renderAll(grid); updateUI();
})();
