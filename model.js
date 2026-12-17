/* Model core of the Cotton Chain Trace tool. Runs in the browser and in Node (tests/check_model.js).
   Same network, estimator (LACL) and measures as the Python simulator of the paper. */
var TraceModel = (() => {
  'use strict';
  const ROLLS_PER_BALE = 8, TEE_PER_BALE = 1217;
  const NOMINAL_LOT = { cotton: 4, yarn: 60 };          // bales: one cotton lot, one laydown

  // suspects are cotton states (tier 0) or mill areas (tier 1); nodes are numbered states, mills, plants
  function buildNetwork(data, i) {
    const raw = data.nets[i], nS = data.states.length, nY = data.mills.length, nO = data.plants.length;
    const off = [0, nS, nS + nY, nS + nY + nO], n = off[3];
    const nodes = [data.states, data.mills, data.plants].flatMap((a, t) => a.map((d, k) => ({ t, i: k, ...d })));
    const P = Array.from({ length: n }, () => new Map()), out = Array.from({ length: n }, () => []), edges = [];
    [raw.P1, raw.P2].forEach((M, t) => M.forEach((row, s) => {
      const id = off[t] + s; let cum = 0;
      for (const [j, p] of row) { const b = off[t + 1] + j; cum += p; P[id].set(b, p); out[id].push({ j: b, p, cum }); edges.push({ i: id, j: b, p }); }
    }));
    const A = new Array(n);                              // share of each suspect's output that reaches each plant
    for (let y = off[1]; y < off[2]; y++) { A[y] = new Float64Array(nO); for (const { j, p } of out[y]) A[y][j - off[2]] += p; }
    for (let s = 0; s < nS; s++) { A[s] = new Float64Array(nO); for (const { j, p } of out[s]) for (let o = 0; o < nO; o++) A[s][o] += p * A[j][o]; }
    const vol = new Float64Array(n);                     // bales per week through each node
    for (let s = 0; s < nS; s++) vol[s] = raw.v[s];
    for (let id = 0; id < off[2]; id++) for (const { j, p } of out[id]) vol[j] += vol[id] * p;
    return { index: i, counts: [nS, nY, nO], off, n, nodes, P, out, edges, A, vol, nUS: data.nUS };
  }
  const tierOf = (net, id) => id < net.off[1] ? 0 : id < net.off[2] ? 1 : 2;
  const suspectTier = defect => defect === 'cotton' ? 0 : 1;

  function pick(weights, rnd) {
    let tot = 0; for (const w of weights) tot += w;
    let u = rnd() * tot, k = 0;
    for (; k < weights.length - 1; k++) { u -= weights[k]; if (u <= 0) break; }
    return k;
  }
  const step = (net, id, rnd) => net.out[id][pick(net.out[id].map(e => e.p), rnd)].j;

  // the source is drawn in proportion to volume: every bale is equally likely to be the bad one
  const drawSource = (net, defect, rnd) => {
    const t = suspectTier(defect); return pick(Array.from(net.vol.slice(net.off[t], net.off[t + 1])), rnd);
  };
  // a bad lot: every bale goes to one mill and one plant, and its eight rolls travel together
  function simulateLot(net, defect, source, bales, detect, rnd) {
    const rolls = [], t = suspectTier(defect);
    for (let b = 0; b < bales; b++) {
      let s = source, y;
      if (t === 0) y = step(net, s, rnd);
      else { y = net.off[1] + source; s = pick(net.nodes.slice(0, net.off[1]).map((_, k) => net.vol[k] * (net.P[k].get(y) || 0)), rnd); }
      const path = [s, y, step(net, y, rnd)];
      for (let r = 0; r < ROLLS_PER_BALE; r++) rolls.push({ path, bale: b, u: rnd(), complain: rnd() < detect });
    }
    return rolls;
  }

  /* Belief after each claim. claims: [{path: [state, mill, plant], bale, u}]; cfg: {defect, depth: 'tier' | 'full', cov}
     A passport on a bale already seen adds nothing; a claim without passport at a plant already seen gets (1 - 1/L)^j,
     with j the earlier claims without passport and L the nominal lot size. Returns one belief vector per claim count. */
  function beliefPath(net, claims, cfg) {
    const t = suspectTier(cfg.defect), n0 = net.off[t], N = net.counts[t], L = NOMINAL_LOT[cfg.defect];
    const ll = new Float64Array(N), path = [];
    for (let s = 0; s < N; s++) ll[s] = Math.log(net.vol[n0 + s]);
    const bales = new Set(), plants = new Set(); let j = 0;
    path.push(normalize(ll));
    for (const c of claims) {
      const [, y, o] = c.path, passport = c.u < cfg.cov; let w = 1, like;
      if (passport) {
        if (bales.has(c.bale)) w = 0; bales.add(c.bale);
        like = cfg.depth === 'full' ? s => (n0 + s === c.path[t] ? 1 : 0)
          : t === 0 ? s => net.P[s].get(y) || 0 : s => (n0 + s === y ? 1 : 0);
      } else {
        if (plants.has(o)) w = Math.pow(1 - 1 / L, j); plants.add(o); j++;
        like = s => net.A[n0 + s][o - net.off[2]];
      }
      if (w > 0) for (let s = 0; s < N; s++) ll[s] += w * Math.log(like(s));
      path.push(normalize(ll));
    }
    return path;
  }
  function normalize(ll) {
    const N = ll.length, p = new Float64Array(N); let m = -Infinity, z = 0;
    for (const v of ll) if (v > m) m = v;
    for (let s = 0; s < N; s++) { p[s] = Math.exp(ll[s] - m); z += p[s]; }
    for (let s = 0; s < N; s++) p[s] /= z;
    return p;
  }
  // smallest set of suspects whose belief adds up to 0.95
  function suspectSet(post) {
    const ord = Array.from(post.keys()).sort((a, b) => post[b] - post[a]), set = []; let cum = 0;
    for (const s of ord) { set.push(s); cum += post[s]; if (cum >= 0.95 - 1e-12) break; }
    return set;
  }
  // audits until the source is found = rank of the true source; ties count half
  function audits(post, source) {
    let better = 0, ties = 0; const p = post[source];
    for (let s = 0; s < post.length; s++) {
      if (s === source) continue;
      if (Math.abs(post[s] - p) <= 1e-9 * Math.max(p, 1e-300)) ties++; else if (post[s] > p) better++;
    }
    return 1 + better + ties / 2;
  }
  // good bales on hold for one week; a passport that reaches the source tier clears its roll
  function hold(net, post, source, cfg, lotBales) {
    const t = suspectTier(cfg.defect), clear = cfg.depth === 'full' || t === 1 ? cfg.cov : 0; let h = 0;
    for (const s of suspectSet(post)) h += Math.max(net.vol[net.off[t] + s] - (s === source ? lotBales : 0), 0) * (1 - clear);
    return h;
  }
  // small seeded generator (mulberry32), so a link with ?seed= repeats the same incident
  const seeded = a => () => { a = a + 0x6D2B79F5 | 0; let x = Math.imul(a ^ a >>> 15, 1 | a); x = x + Math.imul(x ^ x >>> 7, 61 | x) ^ x; return ((x ^ x >>> 14) >>> 0) / 4294967296; };

  return { ROLLS_PER_BALE, TEE_PER_BALE, NOMINAL_LOT, buildNetwork, tierOf, suspectTier, drawSource, simulateLot, beliefPath, suspectSet, audits, hold, seeded };
})();
if (typeof module !== 'undefined') module.exports = TraceModel;
