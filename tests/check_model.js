// node tests/check_model.js : compares model.js with the paper's Python simulator.
const fs = require('fs'), path = require('path');
const M = require('../model.js'), D = require('../data/networks.js');
const cases = JSON.parse(fs.readFileSync(path.join(__dirname, 'cases.json'), 'utf8'));
const nets = D.nets.map((_, i) => M.buildNetwork(D, i));

// 1. same claims, same answer
let dp = 0, dh = 0, bad = 0;
for (const c of cases) {
  const net = nets[c.net], cfg = { defect: c.tier, depth: c.depth, cov: c.cov };
  const claims = c.o.map((o, k) => ({ path: [c.tier === 'cotton' ? c.source : 0, net.off[1] + c.y[k], net.off[2] + o], bale: c.bale[k], u: c.u[k] }));
  const post = M.beliefPath(net, claims, cfg);
  c.post.forEach((p, s) => { dp = Math.max(dp, Math.abs(p - post[claims.length][s])); });
  const b = post[c.k];
  dh = Math.max(dh, Math.abs(M.hold(net, b, c.source, cfg, c.n) - c.hold));
  if (M.audits(b, c.source) !== c.audits || M.suspectSet(b).length !== c.n95) bad++;
}
console.log(`${cases.length} incidents: largest belief difference ${dp.toExponential(1)}, largest hold difference ${dh.toFixed(3)} bales, audit or set mismatches ${bad}`);

// 2. new incidents drawn in JavaScript against the published means (cotton, after three claims)
const rnd = M.seeded(1), per = 250;
const settings = { 'no passport': ['tier', 0], 'one step back, all rolls': ['tier', 1], 'full chain, 30% of rolls': ['full', 0.3] };
const sum = Object.fromEntries(Object.keys(settings).map(k => [k, [0, 0, 0]]));
for (const net of nets) for (let i = 0; i < per; i++) {
  let claims, src;
  do { src = M.drawSource(net, 'cotton', rnd); claims = M.simulateLot(net, 'cotton', src, 4, 0.3, rnd).filter(r => r.complain); } while (!claims.length);
  claims = claims.map(c => [rnd(), c]).sort((a, b) => a[0] - b[0]).map(x => x[1]).slice(0, 3);
  for (const [k, [depth, cov]] of Object.entries(settings)) {
    const cfg = { defect: 'cotton', depth, cov }, b = M.beliefPath(net, claims, cfg).pop();
    sum[k][0] += M.hold(net, b, src, cfg, 4); sum[k][1] += M.audits(b, src); sum[k][2]++;
  }
}
const published = { 'no passport': [17.6, 1.96], 'one step back, all rolls': [9.8, 1.31], 'full chain, 30% of rolls': [6.8, 1.31] };
for (const [k, [h, a, n]] of Object.entries(sum))
  console.log(`${k.padEnd(26)} hold ${(h / n / 1000).toFixed(1)}k bales (paper ${published[k][0]}k), audits ${(a / n).toFixed(2)} (paper ${published[k][1]})`);
if (dp > 1e-5 || dh > 0.5 || bad) { console.error('FAILED'); process.exit(1); }
console.log('OK');
