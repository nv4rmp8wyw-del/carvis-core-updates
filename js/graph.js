// v1.6 (D-071): Wissensgraph des Gehirns auf einem Canvas – kräftebasiertes Layout ohne Bibliothek.
// Knoten ziehen, Ansicht verschieben (ziehen auf leerer Fläche), zoomen (Mausrad / zwei Finger), Klick öffnet die Notiz.
// Die Simulation stoppt von selbst, sobald das Layout ruht (kein Dauer-Rechnen im Leerlauf).
const css = (el, name, fb) => getComputedStyle(el).getPropertyValue(name).trim() || fb;

export function mountGraph(canvas, data, { onOpen = () => {}, focus = null, compact = false } = {}) {
  const ctx = canvas.getContext('2d');
  const nodes = data.nodes.map((n, i) => {
    const a = (i / Math.max(1, data.nodes.length)) * Math.PI * 2; const r = 40 + Math.sqrt(i) * 28;
    return { ...n, x: Math.cos(a) * r, y: Math.sin(a) * r, vx: 0, vy: 0, r: 4 + Math.min(10, Math.sqrt(n.deg || 0) * 2.4) };
  });
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const edges = data.edges.map(([a, b]) => [byId.get(a), byId.get(b)]).filter(([a, b]) => a && b);
  const nb = new Map(nodes.map((n) => [n.id, new Set()]));
  edges.forEach(([a, b]) => { nb.get(a.id).add(b.id); nb.get(b.id).add(a.id); });
  const f = focus && byId.get(focus); if (f) { f.x = 0; f.y = 0; }

  let W = 0, H = 0, dpr = 1, zoom = compact ? 0.9 : 1, ox = 0, oy = 0;
  let alpha = 1, raf = 0, hover = null, drag = null, pan = null, moved = false, dead = false;
  const pinch = new Map();
  let pal = {};
  const palette = () => {
    pal = { text: css(canvas, '--text', '#222'), muted: css(canvas, '--muted', '#888'), accent: css(canvas, '--accent', '#7a5cff'), node: css(canvas, '--link', '') || css(canvas, '--accent', '#7a5cff'), line: css(canvas, '--line', 'rgba(128,128,128,.35)'), line2: css(canvas, '--line-3', ''), bg: css(canvas, '--surface', 'transparent') };
  };
  function resize() {
    const r = canvas.getBoundingClientRect(); dpr = Math.min(2, window.devicePixelRatio || 1);
    W = Math.max(50, r.width); H = Math.max(50, r.height);
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    palette(); draw();
  }
  function step() {
    const k = compact ? 60 : 80; const n = nodes.length;
    for (let i = 0; i < n; i++) {
      const a = nodes[i];
      for (let j = i + 1; j < n; j++) {
        const b = nodes[j]; let dx = a.x - b.x, dy = a.y - b.y; let d2 = dx * dx + dy * dy || 0.01;
        if (d2 > 250000) continue;
        const F = (k * k) / d2 * 0.9; const d = Math.sqrt(d2); dx /= d; dy /= d;
        a.vx += dx * F * 0.05; a.vy += dy * F * 0.05; b.vx -= dx * F * 0.05; b.vy -= dy * F * 0.05;
      }
    }
    for (const [a, b] of edges) {
      const dx = b.x - a.x, dy = b.y - a.y; const d = Math.sqrt(dx * dx + dy * dy) || 0.01; const F = (d - k) * 0.02;
      a.vx += (dx / d) * F; a.vy += (dy / d) * F; b.vx -= (dx / d) * F; b.vy -= (dy / d) * F;
    }
    let e = 0;
    for (const a of nodes) {
      a.vx -= a.x * 0.004; a.vy -= a.y * 0.004; // Zentrum
      if (a === drag?.node) { a.vx = 0; a.vy = 0; continue; }
      a.vx *= 0.82; a.vy *= 0.82;
      const m = Math.min(12, Math.hypot(a.vx, a.vy)); const s = m ? m / Math.hypot(a.vx, a.vy) : 0;
      a.x += a.vx * s * alpha; a.y += a.vy * s * alpha; e += m;
    }
    alpha = Math.max(0.02, alpha * 0.985);
    return e / Math.max(1, nodes.length);
  }
  const toScreen = (n) => [W / 2 + (n.x + ox) * zoom, H / 2 + (n.y + oy) * zoom];
  const toWorld = (sx, sy) => [(sx - W / 2) / zoom - ox, (sy - H / 2) / zoom - oy];
  function draw() {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, H);
    const hi = hover ? nb.get(hover.id) : null;
    ctx.lineWidth = 1;
    for (const [a, b] of edges) {
      const on = hover && (a === hover || b === hover);
      ctx.strokeStyle = on ? pal.accent : pal.line2 || pal.line; ctx.globalAlpha = hover && !on ? 0.25 : on ? 0.95 : 0.7;
      const [x1, y1] = toScreen(a), [x2, y2] = toScreen(b);
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
    }
    ctx.globalAlpha = 1;
    const labels = zoom > 0.75 || nodes.length < 40;
    ctx.font = `${compact ? 11 : 12}px system-ui, -apple-system, "Segoe UI", sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'top';
    for (const n of nodes) {
      const [x, y] = toScreen(n); if (x < -40 || y < -40 || x > W + 40 || y > H + 40) continue;
      const dim = hover && n !== hover && !hi.has(n.id);
      const isF = n.id === focus;
      ctx.globalAlpha = dim ? 0.25 : 1;
      ctx.beginPath(); ctx.arc(x, y, n.r * Math.max(0.7, Math.min(1.4, zoom)), 0, Math.PI * 2);
      if (n.missing) { ctx.strokeStyle = pal.muted; ctx.setLineDash([3, 3]); ctx.stroke(); ctx.setLineDash([]); }
      else { ctx.fillStyle = isF || n === hover ? pal.accent : pal.node; ctx.fill(); if (isF) { ctx.strokeStyle = pal.accent; ctx.lineWidth = 3; ctx.globalAlpha = 0.3; ctx.beginPath(); ctx.arc(x, y, n.r + 6, 0, Math.PI * 2); ctx.stroke(); ctx.lineWidth = 1; ctx.globalAlpha = dim ? 0.25 : 1; } }
      if (labels || n === hover || isF || (hi && hi.has(n.id))) {
        ctx.fillStyle = n.missing ? pal.muted : pal.text;
        const t = n.title.length > 28 ? `${n.title.slice(0, 27)}…` : n.title;
        ctx.fillText(t, x, y + n.r + 4);
      }
    }
    ctx.globalAlpha = 1;
  }
  function loop() {
    if (dead) return;
    const e = step(); draw();
    raf = e > 0.05 || drag ? requestAnimationFrame(loop) : 0;
  }
  const kick = (a = 0.5) => { alpha = Math.max(alpha, a); if (!raf) raf = requestAnimationFrame(loop); };
  const pick = (sx, sy) => {
    const [wx, wy] = toWorld(sx, sy); let best = null; let bd = Infinity;
    for (const n of nodes) { const d = Math.hypot(n.x - wx, n.y - wy); const lim = (n.r + 6) / Math.min(1, zoom); if (d < lim && d < bd) { bd = d; best = n; } }
    return best;
  };
  const pos = (e) => { const r = canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  canvas.addEventListener('pointerdown', (e) => {
    canvas.setPointerCapture(e.pointerId); pinch.set(e.pointerId, pos(e)); moved = false;
    if (pinch.size > 1) { drag = null; pan = null; return; }
    const [sx, sy] = pos(e); const n = pick(sx, sy);
    if (n) { drag = { node: n }; kick(0.3); } else pan = { sx, sy, ox, oy };
  });
  canvas.addEventListener('pointermove', (e) => {
    const [sx, sy] = pos(e);
    if (pinch.size === 2 && pinch.has(e.pointerId)) {
      const [p1, p2] = [...pinch.values()]; const d0 = Math.hypot(p1[0] - p2[0], p1[1] - p2[1]);
      pinch.set(e.pointerId, [sx, sy]); const [q1, q2] = [...pinch.values()]; const d1 = Math.hypot(q1[0] - q2[0], q1[1] - q2[1]);
      if (d0 > 0) { zoom = Math.max(0.25, Math.min(3, zoom * (d1 / d0))); draw(); } moved = true; return;
    }
    if (pinch.has(e.pointerId)) pinch.set(e.pointerId, [sx, sy]);
    if (drag) { const [wx, wy] = toWorld(sx, sy); drag.node.x = wx; drag.node.y = wy; moved = true; kick(0.3); return; }
    if (pan) { ox = pan.ox + (sx - pan.sx) / zoom; oy = pan.oy + (sy - pan.sy) / zoom; moved = moved || Math.hypot(sx - pan.sx, sy - pan.sy) > 3; draw(); return; }
    const h = pick(sx, sy); if (h !== hover) { hover = h; canvas.style.cursor = h ? 'pointer' : 'grab'; canvas.title = h ? h.title : ''; draw(); }
  });
  const up = (e) => {
    pinch.delete(e.pointerId);
    const n = drag?.node; const wasMoved = moved;
    drag = null; pan = null;
    if (n && !wasMoved) onOpen(n);
  };
  canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up);
  canvas.addEventListener('pointerleave', () => { if (!drag && hover) { hover = null; draw(); } });
  canvas.addEventListener('wheel', (e) => { e.preventDefault(); zoom = Math.max(0.25, Math.min(3, zoom * (e.deltaY < 0 ? 1.12 : 0.89))); draw(); }, { passive: false });
  canvas.tabIndex = 0;
  canvas.addEventListener('keydown', (e) => { if (e.key === '+' || e.key === '=') { zoom = Math.min(3, zoom * 1.15); draw(); } if (e.key === '-') { zoom = Math.max(0.25, zoom / 1.15); draw(); } if (e.key === '0') { zoom = 1; ox = 0; oy = 0; draw(); } });

  const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => resize()) : null; ro?.observe(canvas);
  const mq = window.matchMedia?.('(prefers-color-scheme: dark)'); const onScheme = () => { palette(); draw(); }; mq?.addEventListener?.('change', onScheme);
  resize();
  // Vorlauf ohne Zeichnen, damit das erste Bild schon geordnet ist
  for (let i = 0; i < Math.min(220, 40 + nodes.length * 2); i++) step();
  alpha = 0.4; kick(0.4);
  return {
    destroy() { dead = true; cancelAnimationFrame(raf); ro?.disconnect(); mq?.removeEventListener?.('change', onScheme); },
    zoom(f) { zoom = Math.max(0.25, Math.min(3, zoom * f)); draw(); },
    reset() { zoom = compact ? 0.9 : 1; ox = 0; oy = 0; draw(); },
    repaint() { palette(); draw(); },
    get size() { return { nodes: nodes.length, edges: edges.length }; },
  };
}
