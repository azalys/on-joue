import { h, btn } from './ui.js';

const W = 800;
const H = 600;
const COLORS = ['#2b2633', '#e5364a', '#ff9f1c', '#ffd23c', '#17a865', '#3b6cff', '#a64dff', '#8a5a3b'];
const SIZES = [4, 10, 22];

/**
 * Zone de dessin tactile. `state` est conservé par l'écran appelant
 * (traits + outil), ce qui permet de redessiner après un rafraîchissement.
 */
export function drawingPad(state) {
  state.strokes ??= [];
  state.color ??= COLORS[0];
  state.size ??= SIZES[1];
  state.eraser ??= false;

  const canvas = h('canvas.pad-canvas', { width: W, height: H, 'aria-label': 'Zone de dessin' });
  const ctx = canvas.getContext('2d');
  let current = null;

  function drawStroke(s) {
    ctx.strokeStyle = s.c;
    ctx.fillStyle = s.c;
    ctx.lineWidth = s.w;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    if (s.p.length === 1) {
      ctx.beginPath();
      ctx.arc(s.p[0][0], s.p[0][1], s.w / 2, 0, Math.PI * 2);
      ctx.fill();
      return;
    }
    ctx.beginPath();
    ctx.moveTo(s.p[0][0], s.p[0][1]);
    for (let i = 1; i < s.p.length; i++) ctx.lineTo(s.p[i][0], s.p[i][1]);
    ctx.stroke();
  }

  function redraw() {
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, W, H);
    for (const s of state.strokes) drawStroke(s);
    undoBtn.disabled = !state.strokes.length;
    clearBtn.disabled = !state.strokes.length;
  }

  function point(e) {
    const r = canvas.getBoundingClientRect();
    return [Math.round(((e.clientX - r.left) / r.width) * W), Math.round(((e.clientY - r.top) / r.height) * H)];
  }

  canvas.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    canvas.setPointerCapture(e.pointerId);
    current = { c: state.eraser ? '#ffffff' : state.color, w: state.eraser ? state.size * 2.5 : state.size, p: [point(e)] };
    state.strokes.push(current);
    drawStroke(current);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!current) return;
    e.preventDefault();
    const events = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
    for (const ev of events.length ? events : [e]) {
      const p = point(ev);
      const last = current.p.at(-1);
      ctx.strokeStyle = current.c;
      ctx.lineWidth = current.w;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(last[0], last[1]);
      ctx.lineTo(p[0], p[1]);
      ctx.stroke();
      current.p.push(p);
    }
  });
  const end = () => {
    if (!current) return;
    current = null;
    undoBtn.disabled = false;
    clearBtn.disabled = false;
  };
  canvas.addEventListener('pointerup', end);
  canvas.addEventListener('pointercancel', end);

  const swatches = h('div.swatches', null,
    COLORS.map((c) =>
      h('button.swatch', {
        type: 'button',
        'aria-label': `Couleur ${c}`,
        style: { background: c },
        class: !state.eraser && state.color === c ? 'on' : '',
        onclick: () => {
          state.color = c;
          state.eraser = false;
          refreshTools();
        },
      }),
    ),
  );
  const sizeBtns = SIZES.map((s, i) =>
    btn(h('span.size-dot', { style: { width: `${6 + i * 8}px`, height: `${6 + i * 8}px` } }), () => {
      state.size = s;
      refreshTools();
    }, 'small icon', { 'aria-label': ['Trait fin', 'Trait moyen', 'Trait épais'][i] }),
  );
  const penBtn = btn('✏️ Crayon', () => {
    state.eraser = false;
    refreshTools();
  }, 'small');
  const eraserBtn = btn('🧽 Gomme', () => {
    state.eraser = true;
    refreshTools();
  }, 'small');
  const undoBtn = btn('↩️ Annuler', () => {
    state.strokes.pop();
    redraw();
  }, 'small');
  const clearBtn = btn('🗑️ Tout effacer', () => {
    state.strokes.length = 0;
    redraw();
  }, 'small');

  function refreshTools() {
    [...swatches.children].forEach((el, i) => el.classList.toggle('on', !state.eraser && COLORS[i] === state.color));
    sizeBtns.forEach((b, i) => b.classList.toggle('selected', SIZES[i] === state.size));
    penBtn.classList.toggle('selected', !state.eraser);
    eraserBtn.classList.toggle('selected', state.eraser);
  }

  const node = h('div.draw-layout', null,
    canvas,
    h('div.pad-tools', null,
      h('div.row.center', null, penBtn, eraserBtn),
      swatches,
      h('div.row.center', null, sizeBtns),
      h('div.row.center', null, undoBtn, clearBtn),
    ),
  );
  redraw();
  refreshTools();

  return {
    node,
    isEmpty: () => state.strokes.length === 0,
    toDataURL() {
      const png = canvas.toDataURL('image/png');
      return png.length < 700_000 ? png : canvas.toDataURL('image/jpeg', 0.8);
    },
  };
}
