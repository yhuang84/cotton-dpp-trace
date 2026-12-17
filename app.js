/* Interface of the Cotton Chain Trace tool. The model is in model.js, the networks in data/networks.js. */
(() => {
'use strict';
const M = TraceModel, $ = id => document.getElementById(id), query = new URLSearchParams(location.search);
const rnd = query.has('seed') ? M.seeded(+query.get('seed')) : Math.random;
const LAYER = ['Cotton states', 'Mill areas', 'Fabric plants'], NOUN = ['state', 'mill area'], NOUNS = ['States', 'Mill areas'];
const cfg = { defect: 'cotton', view: 'tier', depth: 'tier', cov: 0.3, rate: 0.3, lot: 4, kd: 3, speed: 1, net: 0 };
const SEG = 0.7, SPREAD = 10;                            // animation: seconds per step, seconds over which rolls leave

/* ---------- one incident ---------- */
let net, sim, runNo = 0, keepSource = false;             // keepSource: the user picked the source
const st = () => M.suspectTier(cfg.defect), nSus = () => net.counts[st()], gid = i => net.off[st()] + i;
const traced = c => c.u < cfg.cov, tierOf = id => M.tierOf(net, id);
function summary(post, c) {
  return { post, maxPost: Math.max(...post), set: M.suspectSet(post).length, rank: M.audits(post, sim.source),
    hold: M.hold(net, post, sim.source, c, cfg.lot), cleared: post.filter(p => p === 0).length };
}
function recompute() {
  const none = { defect: cfg.defect, depth: 'tier', cov: 0 };
  const a = M.beliefPath(net, sim.claims, none).map(p => summary(p, none)), b = M.beliefPath(net, sim.claims, cfg).map(p => summary(p, cfg));
  sim.history = a.map((no, k) => ({ k, no, dp: b[k] })); sim.now = sim.history[sim.history.length - 1];
}
function newSim(source) { sim = { source, rolls: [], claims: [], t: 0, running: false, done: true, decided: false }; recompute(); }
function setNetwork(i) {
  const n = NETWORKS.nets.length;
  cfg.net = Math.min(n - 1, Math.max(0, Math.round(i) || 0)); net = M.buildNetwork(NETWORKS, cfg.net); placeNodes();
  $('nNet').value = cfg.net + 1; $('oNet').textContent = cfg.net + 1;
  newSim(M.drawSource(net, cfg.defect, rnd)); refresh();
}
function clearRun() { newSim(sim.source); refresh(); }
const arrival = g => g.born + SEG * (2 - g.start);
// claims are read in the order in which the rolls arrive; the run pauses at the decision point
function processArrivals() {
  let added = false;
  for (const g of sim.rolls) {                           // sorted by arrival time
    if (g.done) continue;
    if (arrival(g) > sim.t) break;
    g.done = true;
    if (!g.complain) continue;
    sim.claims.push(g); added = true;
    if (sim.claims.length === cfg.kd && !sim.decided) { sim.decided = true; sim.running = false; sim.t = arrival(g); break; }
  }
  if (added) recompute();
  if (sim.rolls.every(g => g.done)) { sim.done = true; sim.running = false; }
}
function release() {
  if (!sim.done) { sim.running = !sim.running; if (sim.running) loop(); updateButtons(); return; }
  newSim(sim.rolls.length && !keepSource ? M.drawSource(net, cfg.defect, rnd) : sim.source);
  sim.rolls = M.simulateLot(net, cfg.defect, sim.source, cfg.lot, cfg.rate, rnd).map(r => ({ ...r, start: st(), born: rnd() * SPREAD, done: false }));
  sim.rolls.sort((a, b) => arrival(a) - arrival(b));
  sim.done = false; sim.running = true; runNo++; loop(); refresh();
}
function fastForward() { if (sim.done) return; sim.t = 1e9; processArrivals(); refresh(); }
let last = null, looping = false, seen = -1;
function loop() {
  if (looping) return; looping = true; last = null;
  const step = ts => {
    if (last !== null && sim.running) { sim.t += Math.min(0.1, (ts - last) / 1000) * cfg.speed; processArrivals(); }
    last = ts; draw();
    if (sim.claims.length !== seen) { seen = sim.claims.length; updatePanel(); }
    updateButtons();
    if (sim.running) requestAnimationFrame(step); else { looping = false; refresh(); }
  };
  requestAnimationFrame(step);
}

/* ---------- drawing ---------- */
const cv = $('cv'), ctx = cv.getContext('2d'), zoomBox = $('zoomBox'); let geo = null, hover = -1, tokens = {};
const mapZ = { k: 1, x: 0, y: 0 };                       // map zoom factor and pan offset (px)
function readTokens() {
  const cs = getComputedStyle(document.documentElement);
  for (const k of ['surface', 'ink', 'muted', 'line', 'soft', 'node', 'land', 'defect', 'nodpp', 'tier', 'full']) tokens[k] = cs.getPropertyValue('--' + k).trim();
  tokens.dpp = cfg.depth === 'full' ? tokens.full : tokens.tier;
  document.documentElement.style.setProperty('--dpp', `var(--${cfg.depth === 'full' ? 'full' : 'tier'})`);
}
const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
const mix = (a, b, t) => { const x = hex(a), y = hex(b); return `rgb(${x.map((v, i) => Math.round(v + (y[i] - v) * t)).join(',')})`; };
const alpha = (h, a) => `rgba(${hex(h).join(',')},${a})`;
const FONT = '500 11px system-ui, sans-serif', SMALL = '400 10px system-ui, sans-serif';

// Lambert conformal conic projection (parallels 20 and 38 N, origin 25 N 86 W), km; y grows downward
const project = (() => {
  const r = Math.PI / 180, f = p => Math.tan(Math.PI / 4 + p * r / 2), n = Math.log(Math.cos(20 * r) / Math.cos(38 * r)) / Math.log(f(38) / f(20));
  const F = Math.cos(20 * r) * Math.pow(f(20), n) / n, rho = p => 6371 * F / Math.pow(f(p), n), r0 = rho(25);
  return (lon, lat) => { const q = rho(lat), th = n * (lon + 86) * r; return [q * Math.sin(th), q * Math.cos(th) - r0]; };
})();
function placeNodes() { net.xy = net.nodes.map(d => project(d.lon, d.lat)); }
const outline = rings => {
  const p = new Path2D();
  for (const ring of rings) { ring.forEach(([a, b], k) => { const [x, y] = project(a, b); if (k) p.lineTo(x, y); else p.moveTo(x, y); }); p.closePath(); }
  return p;
};
const basemap = { land: outline(BASEMAP.land), states: outline(BASEMAP.states) };

function layout() {
  const w = cv.clientWidth, h = cv.clientHeight, dpr = Math.min(2, devicePixelRatio || 1);
  if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const c = net.counts, off = net.off, gut = w < 520 ? 46 : 92, top = 112, bottom = 78;
  const colW = t => (w - gut - 8) / c[t], gap = (h - top - bottom) / 2, r = t => Math.max(2.2, Math.min(8, colW(t) * 0.26));
  const xy = id => { const t = tierOf(id); return [gut + (id - off[t] + 0.5) * colW(t), top + t * gap]; };
  geo = { w, h, gut, top, bottom, gap, colW, stripY: [22, 46], stripH: 13, tierXY: xy, pos: xy, r };
  if (cfg.view !== 'map') return;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of net.xy) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  const R = { x: 0, y: 22, w, h: h - 22 }, m = 26, sc0 = Math.min((R.w - 2 * m) / (x1 - x0), (R.h - 2 * m) / (y1 - y0));
  const tx0 = R.x + (R.w - (x1 - x0) * sc0) / 2 - x0 * sc0, ty0 = R.y + (R.h - (y1 - y0) * sc0) / 2 - y0 * sc0;
  const k = mapZ.k, v = { ...R, sc: sc0 * k, tx: tx0 * k + mapZ.x, ty: ty0 * k + mapZ.y };
  v.pos = id => { const [x, y] = net.xy[id]; return [x * v.sc + v.tx, y * v.sc + v.ty]; };
  geo.view = v; geo.pos = v.pos; geo.r = t => [5, 4.2, 3.8][t] + Math.min(2, (k - 1) * 0.4);
}
function shape(t, x, y, r) {
  ctx.beginPath();
  if (t === 0) ctx.arc(x, y, r, 0, 7);
  else if (t === 1) { ctx.moveTo(x, y - r * 1.2); ctx.lineTo(x + r * 1.2, y); ctx.lineTo(x, y + r * 1.2); ctx.lineTo(x - r * 1.2, y); ctx.closePath(); }
  else ctx.rect(x - r, y - r, r * 2, r * 2);
}
function line(a, b) { ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke(); }
function draw() {
  if (!net) return;
  layout();
  ctx.clearRect(0, 0, geo.w, geo.h);
  const isMap = cfg.view === 'map';
  zoomBox.hidden = !isMap; cv.style.cursor = isMap ? 'grab' : 'crosshair'; cv.style.touchAction = isMap ? 'none' : 'auto';
  if (!isMap) { drawNet(false); drawTierExtras(); return; }
  const v = geo.view;
  ctx.save(); ctx.beginPath(); ctx.rect(v.x, v.y, v.w, v.h); ctx.clip();
  ctx.save(); ctx.translate(v.tx, v.ty); ctx.scale(v.sc, v.sc); ctx.lineWidth = 0.8 / v.sc;
  ctx.fillStyle = tokens.land; ctx.fill(basemap.land); ctx.strokeStyle = tokens.node; ctx.stroke(basemap.states); ctx.stroke(basemap.land);
  ctx.restore();
  drawNet(true);
  ctx.restore();
  ctx.strokeStyle = tokens.line; ctx.lineWidth = 1; ctx.strokeRect(v.x + .5, v.y + .5, v.w - 1, v.h - 1);
  ctx.fillStyle = tokens.muted; ctx.font = SMALL; ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
  ctx.fillText(geo.w < 520 ? 'Pinch to zoom, drag to pan' : `Scroll to zoom, drag to pan${mapZ.k > 1 ? ` (${mapZ.k.toFixed(1)}x)` : ''}. Rings show belief: amber without passports, colored with.`, 0, 9);
}
// links, routes revealed by passports, rolls in transit and nodes
function drawNet(isMap) {
  const { pos, r } = geo, off = net.off, hl = new Set();
  if (hover >= 0) for (const e of net.edges) if (e.i === hover || e.j === hover) hl.add(e);
  for (const e of net.edges) {
    ctx.strokeStyle = hl.has(e) ? tokens.ink : alpha(tokens.muted, hl.size ? 0.07 : 0.2); ctx.lineWidth = 0.4 + 2.6 * e.p; line(pos(e.i), pos(e.j));
  }
  const routes = new Map(), named = new Set();
  for (const c of sim.claims) {
    if (!traced(c)) continue;
    for (let k = cfg.depth === 'full' ? 0 : 1; k < 2; k++) { const key = c.path[k] + '>' + c.path[k + 1]; routes.set(key, (routes.get(key) || 0) + 1); named.add(c.path[k]); }
  }
  ctx.strokeStyle = alpha(tokens.dpp, 0.6); ctx.lineCap = 'round';
  for (const [key, cnt] of routes) { const [i, j] = key.split('>').map(Number); ctx.lineWidth = Math.min(7, 1.4 + Math.sqrt(cnt)); line(pos(i), pos(j)); }
  ctx.lineCap = 'butt'; ctx.globalAlpha = 0.85;
  for (const g of sim.rolls) {
    const age = sim.t - g.born; if (g.done || age < 0) continue;
    const s = g.start + Math.floor(age / SEG), f = age / SEG - Math.floor(age / SEG); if (s >= 2) continue;
    const [x1, y1] = pos(g.path[s]), [x2, y2] = pos(g.path[s + 1]);
    ctx.fillStyle = traced(g) ? tokens.dpp : tokens.defect; ctx.beginPath(); ctx.arc(x1 + (x2 - x1) * f, y1 + (y2 - y1) * f, 2.5, 0, 7); ctx.fill();
  }
  ctx.globalAlpha = 1;
  const counts = new Int32Array(net.counts[2]); for (const c of sim.claims) counts[c.path[2] - off[2]]++;
  const maxC = Math.max(1, ...counts), src = gid(sim.source);
  for (let id = 0; id < net.n; id++) {
    const [x, y] = pos(id), t = tierOf(id), nr = r(t), c = t === 2 ? counts[id - off[2]] : 0, d = net.nodes[id];
    ctx.fillStyle = c ? tokens.defect : tokens.node; shape(t, x, y, nr); ctx.fill();
    if (c) { const bh = c / maxC * 26; ctx.fillStyle = alpha(tokens.defect, 0.6); if (isMap) ctx.fillRect(x + nr + 3, y + nr - bh, 3.5, bh); else ctx.fillRect(x - 1.75, y + nr + 3, 3.5, bh); }
    if (named.has(id)) { ctx.strokeStyle = tokens.dpp; ctx.lineWidth = 2; shape(t, x, y, nr + 2.5); ctx.stroke(); }
    if (isMap && t === st() && sim.claims.length) for (const [s, col, k] of [[sim.now.no, tokens.nodpp, 0], [sim.now.dp, tokens.dpp, 1]]) {
      const p = s.post[id - off[t]]; if (p <= 0.005) continue;
      ctx.strokeStyle = alpha(col, 0.85); ctx.lineWidth = k ? 2.4 : 1.6; ctx.beginPath(); ctx.arc(x, y, nr + 4 + (k ? 0 : 3) + 14 * Math.sqrt(p), 0, 7); ctx.stroke();
    }
    if (id === hover) { ctx.strokeStyle = tokens.ink; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(x, y, nr + 6, 0, 7); ctx.stroke(); }
    if (t > 0 && (geo.w < 520 || !(isMap ? mapZ.k >= 3.5 : named.has(id) || id === src || c))) continue;
    ctx.font = SMALL; ctx.textBaseline = 'middle'; ctx.textAlign = isMap ? 'left' : 'center';
    const lx = isMap ? x + nr + (c ? 9 : 4) : x, ly = isMap ? y - nr - 4 : t === 1 ? y + nr + 11 : y - nr - 10;
    if (!isMap && t > 0) { ctx.fillStyle = tokens.surface; const tw = ctx.measureText(d.s).width; ctx.fillRect(lx - tw / 2 - 1, ly - 6, tw + 2, 12); }
    ctx.fillStyle = t ? tokens.ink : tokens.muted; ctx.fillText(d.s, lx, ly); ctx.textAlign = 'left';
  }
  const [x, y] = pos(src); ctx.strokeStyle = tokens.ink; ctx.lineWidth = 2.2; shape(st(), x, y, r(st()) + 3.4); ctx.stroke();
}
// tier view only: belief strips above the suspect tier, tier names, plant groups
function drawTierExtras() {
  const t0 = st(), cw = Math.max(3, Math.min(geo.colW(t0) * 0.72, 34)), narrow = geo.gut < 70;
  ctx.font = FONT; ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
  [[sim.now.no, tokens.nodpp, 'No passport'], [sim.now.dp, tokens.dpp, 'Passport']].forEach(([s, col, name], k) => {
    const y = geo.stripY[k];
    for (let i = 0; i < nSus(); i++) {
      const [x] = geo.tierXY(gid(i)), p = s.post[i];
      ctx.fillStyle = p === 0 ? tokens.surface : mix(tokens.soft, col, Math.pow(p / s.maxPost, 0.7)); ctx.fillRect(x - cw / 2, y, cw, geo.stripH);
      if (p === 0) { ctx.strokeStyle = tokens.line; ctx.lineWidth = 1; ctx.strokeRect(x - cw / 2 + .5, y + .5, cw - 1, geo.stripH - 1); }
    }
    ctx.fillStyle = col; ctx.fillText(narrow ? ['None', 'Pass.'][k] : name, 0, y + geo.stripH / 2);
  });
  const [x] = geo.tierXY(gid(sim.source)); ctx.strokeStyle = tokens.ink; ctx.lineWidth = 1.5;
  ctx.strokeRect(x - cw / 2 - 1.5, geo.stripY[0] - 1.5, cw + 3, geo.stripY[1] - geo.stripY[0] + geo.stripH + 3);
  ctx.fillStyle = tokens.muted; ctx.font = SMALL; ctx.fillText(`Belief that each ${NOUN[t0]} is the source`, 0, 9);
  ctx.font = FONT;
  for (let t = 0; t < 3; t++) { ctx.fillStyle = t === t0 ? tokens.ink : tokens.muted; ctx.fillText(narrow ? ['Cotton', 'Mills', 'Plants'][t] : LAYER[t], 0, geo.top + t * geo.gap); }
  ctx.font = SMALL; ctx.fillStyle = tokens.muted; ctx.strokeStyle = tokens.node; ctx.lineWidth = 1; ctx.textAlign = 'center';
  const yb = geo.h - 26, col = geo.colW(2);
  for (const [a, b, name] of [[0, net.nUS, 'United States'], [net.nUS, net.counts[2], 'Central America']]) {
    const xa = geo.gut + a * col + 3, xb = geo.gut + b * col - 3;
    ctx.beginPath(); ctx.moveTo(xa, yb - 5); ctx.lineTo(xa, yb); ctx.lineTo(xb, yb); ctx.lineTo(xb, yb - 5); ctx.stroke(); ctx.fillText(name, (xa + xb) / 2, yb + 12);
  }
  ctx.textAlign = 'left';
}

/* ---------- panel ---------- */
const lab = id => { const d = net.nodes[id]; return d.t === 0 ? d.n : d.s; };
const fmtRank = r => Number.isInteger(r) ? String(r) : r.toFixed(1);
const pct = p => p >= 0.995 ? '100%' : p <= 0 ? '0%' : p < 0.001 ? '<0.1%' : (p * 100).toFixed(p < 0.1 ? 1 : 0) + '%';
const fmtB = x => x >= 1e6 ? (x / 1e6).toFixed(1) + 'M' : x >= 1e3 ? (x / 1e3).toFixed(1) + 'k' : String(Math.round(x));
function updatePanel() {
  const { no, dp, k } = sim.now, t = st(), nR = sim.rolls.length || cfg.lot * M.ROLLS_PER_BALE, show = (id, v) => { $(id).textContent = k ? v : '–'; };
  $('hDp').textContent = cfg.depth === 'full' ? 'Full chain' : 'One step';
  $('mSet').textContent = `${NOUNS[t]} under suspicion`; $('mOut').textContent = `${NOUNS[t]} ruled out`;
  $('eSet').textContent = `${NOUNS[t]} under suspicion (95% set)`; $('hFirm').textContent = t === 0 ? 'State' : 'Mill area';
  $('mLot').textContent = `of ${nR} in the lot${sim.rolls.length ? '' : ' (expected)'}`;
  $('tDp').textContent = sim.rolls.length ? sim.rolls.filter(traced).length : Math.round(cfg.cov * nR);
  show('pNo', pct(no.post[sim.source])); show('pDp', pct(dp.post[sim.source]));
  show('aNo', no.set); show('aDp', dp.set); show('xNo', no.cleared); show('xDp', dp.cleared);
  show('wNo', fmtB(no.hold)); show('wDp', fmtB(dp.hold)); show('rNo', fmtRank(no.rank)); show('rDp', fmtRank(dp.rank));
  const sv = no.hold - dp.hold;
  $('sav').textContent = !k ? '–' : `${sv < -0.5 ? '−' : ''}${fmtB(Math.abs(sv))} bales`;
  $('savSub').textContent = !k ? 'waiting for claims' : sv > 0.5 ? `${pct(sv / no.hold)} less than without passports, about ${fmtB(sv * M.TEE_PER_BALE)} T-shirts of good cotton`
    : sv < -0.5 ? 'In this incident the passports widen the hold' : 'no difference yet';
  $('sObs').textContent = k; $('sTr').textContent = sim.claims.filter(traced).length; $('sSrc').textContent = lab(gid(sim.source));
  const ids = Array.from({ length: nSus() }, (_, i) => i).sort((x, y) => (dp.post[y] + no.post[y]) - (dp.post[x] + no.post[x])).slice(0, 6);
  const bar = (c, p) => `<span class="pb ${c}"><span class="bar"><i style="width:${(p * 100).toFixed(1)}%"></i></span><span>${pct(p)}</span></span>`;
  $('sus').innerHTML = ids.map(s => `<div class="srow"><span class="id">${lab(gid(s))}${s === sim.source ? '<span class="chip">source</span>' : ''}</span>${bar('no', no.post[s])}${bar('dp', dp.post[s])}</div>`).join('');
  $('hint').textContent = `Click a ${NOUN[t]} to make it the source. ` + (cfg.view === 'map' ? 'Points are areas, not firms.' : 'Coverage and record depth update the belief at once; lot size and detection rate apply to the next lot.');
  drawSet();
}
function drawSet() {
  const W = 330, H = 196, ml = 44, mr = 12, mt = 18, mb = 44, h = sim.history, xmax = Math.max(12, h.length - 1), ymax = Math.max(2, ...h.map(p => Math.max(p.no.set, p.dp.set)));
  const X = k => ml + k / xmax * (W - ml - mr), Y = v => mt + (1 - (v - 1) / (ymax - 1)) * (H - mt - mb);
  let s = '';
  for (const v of [...new Set([1, Math.round(ymax / 3), Math.round(2 * ymax / 3), ymax])].filter(v => v > 0)) s += `<line class="gr" x1="${ml}" x2="${W - mr}" y1="${Y(v)}" y2="${Y(v)}"/><text x="${ml - 6}" y="${Y(v) + 3.5}" text-anchor="end">${v}</text>`;
  const step = xmax <= 15 ? 3 : xmax <= 40 ? 10 : xmax <= 100 ? 20 : 50;
  for (let k = 0; k <= xmax; k += step) s += `<text x="${X(k)}" y="${H - mb + 15}" text-anchor="middle">${k}</text>`;
  s += `<line class="kd" x1="${X(cfg.kd)}" x2="${X(cfg.kd)}" y1="${mt}" y2="${H - mb}"/><text x="${X(cfg.kd)}" y="${mt - 6}" text-anchor="middle">decision</text>`;
  s += `<line class="ax" x1="${ml}" x2="${W - mr}" y1="${H - mb}" y2="${H - mb}"/><text class="axt" x="${(ml + W - mr) / 2}" y="${H - 6}" text-anchor="middle">Claims received</text>`;
  s += `<text class="axt" transform="translate(11 ${(mt + H - mb) / 2}) rotate(-90)" text-anchor="middle">${NOUNS[st()]}</text>`;
  if (h.length > 1) for (const c of ['no', 'dp']) {
    s += `<polyline class="l-${c}" points="${h.map(p => `${X(p.k).toFixed(1)},${Y(p[c].set).toFixed(1)}`).join(' ')}"/><circle class="d-${c}" cx="${X(h.length - 1)}" cy="${Y(h[h.length - 1][c].set)}" r="3"/>`;
  } else s += `<text x="${(W + ml) / 2}" y="${H / 2 - 4}" text-anchor="middle">waiting for claims</text>`;
  $('setChart').innerHTML = s;
}
function updateButtons() {
  const started = sim.rolls.length > 0, atDecision = !sim.done && !sim.running && sim.claims.length === cfg.kd;
  $('bGo').textContent = !sim.done ? (sim.running ? 'Pause' : 'Continue') : started ? 'Release another lot' : 'Release bad lot';
  $('bFF').disabled = sim.done;
  $('sState').textContent = !started ? 'not released' : sim.done ? 'all rolls inspected' : atDecision ? `decision point, ${cfg.kd} claim${cfg.kd > 1 ? 's' : ''}` : `${sim.running ? 'shipping' : 'paused'}, ${sim.rolls.filter(u => u.done).length} of ${sim.rolls.length} rolls at plants`;
}
function refresh() { seen = sim.claims.length; draw(); updatePanel(); updateButtons(); }

/* ---------- hover and click ---------- */
function hit(ev) {
  const b = cv.getBoundingClientRect(), x = ev.clientX - b.left, y = ev.clientY - b.top;
  if (cfg.view === 'tier' && y < geo.top - 28) { const i = Math.floor((x - geo.gut) / geo.colW(st())); return i >= 0 && i < nSus() ? { id: gid(i), x, y } : null; }
  if (cfg.view === 'map' && y < geo.view.y) return null;
  let best = -1, bd = Infinity;
  for (let id = 0; id < net.n; id++) { const [nx, ny] = geo.pos(id), d = Math.hypot(nx - x, ny - y); if (d < bd) { bd = d; best = id; } }
  return bd <= geo.r(tierOf(best)) * 1.3 + 5 ? { id: best, x, y } : null;
}
cv.addEventListener('mousemove', ev => {
  const hh = hit(ev), tip = $('tip'), id = hh ? hh.id : -1;
  if (id !== hover) { hover = id; if (!sim.running) draw(); }
  if (!hh) { tip.hidden = true; return; }
  const t = tierOf(id), d = net.nodes[id];
  let html = `<b>${d.n}</b><br>${fmtB(net.vol[id])} bales a week`;
  if (t === 0) html += `<br>2024 upland crop ${(d.w / 1000).toFixed(2)}M bales`;
  if (t === st()) { const i = id - net.off[t]; html += `<br>Belief ${pct(sim.now.no.post[i])} without passports, ${pct(sim.now.dp.post[i])} with`; html += i === sim.source ? '<br>True source of the bad lot' : '<br>Click to make this the source'; }
  if (t < 2) html += `<br>Ships to ${net.out[id].length} ${t === 0 ? 'mill areas' : 'fabric plants'}`;
  if (t === 2) { const cs = sim.claims.filter(c => c.path[2] === id); html += `<br>Claims ${cs.length}, with passport ${cs.filter(traced).length}`; }
  tip.innerHTML = html; tip.hidden = false;
  const box = cv.parentElement.getBoundingClientRect(), cb = cv.getBoundingClientRect();
  let left = cb.left - box.left + hh.x + 14; if (left + 260 > box.width) left = Math.max(8, left - 280);
  tip.style.left = left + 'px'; tip.style.top = (cb.top - box.top + hh.y + 12) + 'px';
});
cv.addEventListener('mouseleave', () => { hover = -1; $('tip').hidden = true; if (!sim.running) draw(); });
cv.addEventListener('click', ev => {
  if (dragged) { dragged = false; return; }
  const hh = hit(ev); if (!hh || tierOf(hh.id) !== st()) return;
  keepSource = true; newSim(hh.id - net.off[st()]); refresh();
});

/* ---------- map zoom and pan ---------- */
function zoomAt(f, mx, my) {
  const k = Math.max(1, Math.min(16, mapZ.k * f)); f = k / mapZ.k;
  mapZ.x = mx - (mx - mapZ.x) * f; mapZ.y = my - (my - mapZ.y) * f; mapZ.k = k;
  if (k === 1) { mapZ.x = 0; mapZ.y = 0; }
  if (!sim.running) draw();
}
const local = (cx, cy) => { const b = cv.getBoundingClientRect(); return [cx - b.left, cy - b.top]; };
cv.addEventListener('wheel', ev => { if (cfg.view !== 'map') return; ev.preventDefault(); zoomAt(Math.exp(-ev.deltaY * 0.0015), ...local(ev.clientX, ev.clientY)); }, { passive: false });
const ptrs = new Map(); let dragged = false, moved = 0, pinch = 0;
cv.addEventListener('pointerdown', ev => {
  if (cfg.view !== 'map') return;
  ptrs.set(ev.pointerId, [ev.clientX, ev.clientY]); moved = 0; dragged = false;
  if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; pinch = Math.hypot(a[0] - b[0], a[1] - b[1]); }
});
cv.addEventListener('pointermove', ev => {
  const prev = ptrs.get(ev.pointerId); if (!prev) return;
  const cur = [ev.clientX, ev.clientY]; ptrs.set(ev.pointerId, cur);
  if (ptrs.size === 1) {
    const dx = cur[0] - prev[0], dy = cur[1] - prev[1]; moved += Math.abs(dx) + Math.abs(dy);
    if (moved > 4) { if (!dragged) { dragged = true; cv.setPointerCapture(ev.pointerId); } mapZ.x += dx; mapZ.y += dy; if (!sim.running) draw(); }
  } else if (ptrs.size === 2) {
    const [a, b] = [...ptrs.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]);
    if (pinch > 0) zoomAt(d / pinch, ...local((a[0] + b[0]) / 2, (a[1] + b[1]) / 2));
    pinch = d; dragged = true;
  }
});
const endPtr = ev => { ptrs.delete(ev.pointerId); if (ptrs.size < 2) pinch = 0; };
cv.addEventListener('pointerup', endPtr); cv.addEventListener('pointercancel', endPtr);
const zoomCenter = f => zoomAt(f, geo.view.x + geo.view.w / 2, geo.view.y + geo.view.h / 2);
$('zIn').onclick = () => zoomCenter(1.6); $('zOut').onclick = () => zoomCenter(1 / 1.6);
$('zFit').onclick = () => { mapZ.k = 1; mapZ.x = 0; mapZ.y = 0; if (!sim.running) draw(); };

/* ---------- controls ---------- */
const press = (id, on) => $(id).setAttribute('aria-pressed', on);
const seg = (a, b, key, va, vb, after) => { const set = v => { cfg[key] = v; press(a, v === va); press(b, v === vb); after(); }; $(a).onclick = () => set(va); $(b).onclick = () => set(vb); };
seg('dTier', 'dFull', 'depth', 'tier', 'full', () => { readTokens(); recompute(); refresh(); });
seg('vTier', 'vMap', 'view', 'tier', 'map', () => { hover = -1; refresh(); });
const CONTROLS = [                                       // slider, output, setting, label, scale, effect
  ['nCov', 'oCov', 'cov', v => Math.round(v * 100) + '%', 100, () => { recompute(); refresh(); }],
  ['nKd', 'oKd', 'kd', String, 1, () => { if (sim.claims.length < cfg.kd) sim.decided = false; drawSet(); updateButtons(); }],
  ['nRate', 'oRate', 'rate', v => v.toFixed(2), 1, () => {}],
  ['nLot', 'oLot', 'lot', String, 1, clearRun],
  ['nSp', 'oSp', 'speed', v => v + 'x', 1, () => {}]];
for (const [id, out, key, fmt, div, after] of CONTROLS) $(id).addEventListener('input', () => { cfg[key] = +$(id).value / div; $(out).textContent = fmt(cfg[key]); after(); });
function sync() {
  press('dTier', cfg.depth === 'tier'); press('dFull', cfg.depth === 'full'); press('vTier', cfg.view === 'tier'); press('vMap', cfg.view === 'map'); $('sDef').value = cfg.defect;
  for (const [id, out, key, fmt, div] of CONTROLS) { $(id).value = Math.round(cfg[key] * div * 100) / 100; $(out).textContent = fmt(cfg[key]); }
}
$('sDef').onchange = ev => { cfg.defect = ev.target.value; cfg.lot = M.NOMINAL_LOT[cfg.defect]; keepSource = false; sync(); newSim(M.drawSource(net, cfg.defect, rnd)); refresh(); };
$('nNet').addEventListener('input', () => { keepSource = false; setNetwork(+$('nNet').value - 1); });
$('bReset').onclick = clearRun; $('bFF').onclick = fastForward; $('bGo').onclick = release;

/* ---------- save and load an incident ---------- */
const KIND = 'cotton-chain-trace', VERSION = 3;
$('bExp').onclick = () => {
  const rolls = sim.rolls.map(({ path, bale, u, complain, born }) => ({ path, bale, u, complain, born }));
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify({ kind: KIND, version: VERSION, cfg, source: sim.source, rolls })], { type: 'application/json' }));
  a.download = `cotton_chain_trace_network${cfg.net + 1}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};
$('bImp').onclick = () => $('fImp').click();
function load(d) {
  if (d.kind !== KIND || d.version !== VERSION) throw new Error('it is not an incident saved by this version');
  const c = d.cfg || {}, num = (v, lo, hi) => { if (!(typeof v === 'number' && v >= lo && v <= hi)) throw new Error('a value is missing or out of range'); return v; };
  if (!(c.defect in M.NOMINAL_LOT) || !Array.isArray(d.rolls)) throw new Error('it is incomplete');
  const next = { defect: c.defect, view: c.view === 'map' ? 'map' : 'tier', depth: c.depth === 'full' ? 'full' : 'tier', cov: num(c.cov, 0, 1), rate: num(c.rate, 0, 1), lot: num(c.lot, 1, 80), kd: num(c.kd, 1, 10), speed: num(c.speed, 0.25, 4) };
  const i = num(c.net, 0, NETWORKS.nets.length - 1), t = M.suspectTier(c.defect), source = num(d.source, 0, net.counts[t] - 1);
  const rolls = d.rolls.map(r => ({ path: [0, 1, 2].map(k => num(r.path[k], net.off[k], net.off[k + 1] - 1)), bale: num(r.bale, 0, 80), u: num(r.u, 0, 1), complain: !!r.complain, start: t, born: num(r.born, 0, SPREAD), done: false }));
  Object.assign(cfg, next); setNetwork(i); newSim(source); keepSource = true;
  sim.rolls = rolls.sort((a, b) => arrival(a) - arrival(b)); sim.done = !rolls.length;
  sync(); readTokens(); fastForward(); refresh();
}
$('fImp').onchange = async ev => {
  const f = ev.target.files[0]; ev.target.value = ''; if (!f) return;
  try { load(JSON.parse(await f.text())); } catch (e) { alert('Could not load the file: ' + e.message); }
};

/* ---------- start; a link such as ?network=1&seed=7&depth=full repeats one incident ---------- */
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { readTokens(); draw(); });
if (query.get('view') === 'map') cfg.view = 'map';
if (query.get('depth') === 'full') cfg.depth = 'full';
$('nNet').max = NETWORKS.nets.length; sync(); readTokens();
setNetwork((+query.get('network') || 1) - 1);
new ResizeObserver(() => draw()).observe(cv);
release();
if (query.has('seed')) fastForward();
})();
