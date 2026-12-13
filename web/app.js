'use strict';
const $ = s => document.querySelector(s);
const PAL = ['#8cc84b','#4fb3ff','#ff7b72','#d2a8ff','#ffa657','#56d4dd','#f2cc60','#ff9bce','#7ee787','#a5d6ff','#e3b341','#b392f0'];
const LABEL_PAL = {'Meme':'#ff7b72','AI':'#d2a8ff','DeFi':'#4fb3ff','DePIN':'#ffa657','Gaming':'#f2cc60','Infrastructure / L1':'#56d4dd','Tokenized stock':'#7ee787','Gold / commodity':'#e3b341','Other':'#8b949e'};
const LONER = '#6e7681';
// Public on-chain wallets (see README: found from CoinGecko top-holder data, not labelled as any person or entity)
const SAMPLES = [
  {n: 'Wallet A · ~$335k · almost all in one token', a: 'Gsfh2R4mptnWf3vVbg8svAsMWZVktRcxn32ieWGhbQ9d'},
  {n: 'Wallet B · ~$276k', a: '38huEsaP3Jwamcc3rarpTE9WfcQWT2i5rffLUz4JV3Qc'},
  {n: 'Large wallet · ~$340M · 14 tokens (owner unknown)', a: '51yZyDSnec4xnUv7XLRVYcDyV4x3wUtzrDcRaYbmQU5j'},
];
let D, WIN = 90, mode = 'herd', last = null, selected = null;
const CACHE = {};
const esc = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const herdColor = h => h < 0 ? LONER : PAL[h % PAL.length];
const herdName = h => h === -1 ? 'Loners' : h === -2 ? 'a herd that dissolved' : (D.herds[h] ? D.herds[h].name : 'Herd ' + (h + 1));
const fmt$ = v => v >= 1e9 ? '$' + (v/1e9).toFixed(2) + 'B' : v >= 1e6 ? '$' + (v/1e6).toFixed(1) + 'M' : v >= 1e3 ? '$' + (v/1e3).toFixed(1) + 'k' : '$' + v.toFixed(2);

async function load(w) {
  if (!CACHE[w]) CACHE[w] = await (await fetch('data/herd-' + w + '.json?v=' + Math.floor(Date.now() / 3.6e6))).json();
  D = CACHE[w]; WIN = w; selected = null;
  document.querySelectorAll('#win button').forEach(b => b.classList.toggle('on', +b.dataset.w === w));
  render();
}
document.querySelectorAll('#win button').forEach(b => b.onclick = () => load(+b.dataset.w).catch(e => $('#meta').textContent = 'Could not load data: ' + e));
load(90).then(initOnce).catch(e => { $('#meta').textContent = 'Could not load data: ' + e; });

function render() {
  const upd = new Date(D.generated_at * 1000), m = D.method;
  $('#meta').innerHTML = esc(m.n_universe) + ' Solana tokens · ' + D.window + '-day daily returns ' + esc(D.start) + ' → ' + esc(D.end) + ' · ' + m.n_herds + ' herds · updated ' + esc(upd.toUTCString().slice(5, 22)) + ' UTC' +
    (m.dropped_short_history ? ' · ' + m.dropped_short_history + ' tokens too new for this window' : '') + ' · data by <a href="https://www.coingecko.com/en/api" target="_blank" rel="noopener">CoinGecko</a>';
  drawSankey(); drawMap(); drawHerds(); drawCards(); drawWeekly(); drawMethod();
  if (last) renderReport();
}
let inited = false;
function initOnce() {
  if (inited) return; inited = true;
  $('#byHerd').onclick = () => { mode = 'herd'; $('#byHerd').classList.add('on'); $('#byLabel').classList.remove('on'); drawMap(); };
  $('#byLabel').onclick = () => { mode = 'label'; $('#byLabel').classList.add('on'); $('#byHerd').classList.remove('on'); drawMap(); };
  $('#skSave').onclick = () => shareCanvas(sankeyExport(), 'herd-labels-vs-herds.png', skText());
  $('#skX').onclick = () => openX(skText());
  initWallet();
  window.addEventListener('resize', () => { clearTimeout(window._rt); window._rt = setTimeout(drawSankey, 150); });
}

// ---------- Sankey: label -> herd
function sankeyData() {
  const T = D.tokens, ids = Object.keys(T), n = ids.length;
  const labels = {}, herds = {}, links = {};
  for (const id of ids) {
    const t = T[id]; labels[t.label] = (labels[t.label] || 0) + 1; herds[t.herd] = (herds[t.herd] || 0) + 1;
    const k = t.label + '|' + t.herd; links[k] = (links[k] || 0) + 1;
  }
  const L = Object.entries(labels).sort((a, b) => b[1] - a[1]).map(([k, v]) => ({k, v}));
  const H = Object.entries(herds).map(([k, v]) => ({k: +k, v})).sort((a, b) => (a.k < 0) - (b.k < 0) || a.k - b.k);
  return {L, H, links, n};
}
function skText() {
  const T = D.tokens, ids = Object.keys(T);
  const ai = ids.filter(i => T[i].label === 'AI'), spread = new Set(ai.map(i => T[i].herd)).size;
  return 'Labels vs real herds: ' + D.method.n_universe + ' Solana tokens, ' + D.window + '-day window. Label ARI vs herds = ' + D.agreement.ari.toFixed(2) + ' (0 = random). Data by @coingecko ' + '🐃 @coingecko_api @superteam';
}
function drawSankeyOn(ctx, W, H, fs, exp) {
  const {L, H: HH, links, n} = sankeyData();
  ctx.clearRect(0, 0, W, H);
  if (exp) { const g = ctx.createLinearGradient(0, 0, W, H); g.addColorStop(0, '#16231a'); g.addColorStop(1, '#0d1117'); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H); }
  const top = exp ? fs * 5.2 : fs * 2.2, bot = exp ? fs * 2.6 : fs * 1.2;
  const lw = W * (exp ? 0.17 : 0.25), rw = W * (exp ? 0.30 : 0.36), barW = fs * 0.9, gap = fs * 0.5;
  const avail = H - top - bot;
  const unit = Math.min((avail - gap * (Math.max(L.length, HH.length) - 1)) / n, 1e9);
  const xl = lw, xr = W - rw - barW;
  const lpos = {}, hpos = {};
  let y = top; for (const l of L) { lpos[l.k] = {y, h: l.v * unit, off: 0}; y += l.v * unit + gap; }
  let y2 = top; for (const h of HH) { hpos[h.k] = {y: y2, h: h.v * unit, off: 0}; y2 += h.v * unit + gap; }
  const keys = Object.keys(links).map(k => { const [lab, h] = k.split('|'); return {lab, h: +h, v: links[k]}; });
  keys.sort((a, b) => (L.findIndex(x => x.k === a.lab) - L.findIndex(x => x.k === b.lab)) || (a.h - b.h));
  for (const k of keys.slice().sort((a, b) => a.h - b.h)) {   // assign slots on the herd side in label order
    const hp = hpos[k.h]; k.hy = hp.y + hp.off; hp.off += k.v * unit;
  }
  for (const k of keys) { const lp = lpos[k.lab]; k.ly = lp.y + lp.off; lp.off += k.v * unit; }
  for (const k of keys) {
    const hgt = k.v * unit, x1 = xl + barW, x2 = xr, mx = (x1 + x2) / 2;
    ctx.beginPath(); ctx.moveTo(x1, k.ly); ctx.bezierCurveTo(mx, k.ly, mx, k.hy, x2, k.hy);
    ctx.lineTo(x2, k.hy + hgt); ctx.bezierCurveTo(mx, k.hy + hgt, mx, k.ly + hgt, x1, k.ly + hgt); ctx.closePath();
    ctx.fillStyle = herdColor(k.h) + '8c'; ctx.fill();
  }
  ctx.textBaseline = 'middle';
  for (const l of L) {
    const p = lpos[l.k]; ctx.fillStyle = LABEL_PAL[l.k] || '#8b949e'; ctx.fillRect(xl, p.y, barW, Math.max(p.h, 2));
    ctx.fillStyle = '#e6edf3'; ctx.textAlign = 'right'; ctx.font = '600 ' + fs + 'px system-ui,sans-serif';
    ctx.fillText(l.k.replace('Infrastructure', 'Infra').replace(' / commodity', ''), xl - fs * 0.5, p.y + p.h / 2 - (p.h > fs * 2 ? fs * 0.55 : 0));
    if (p.h > fs * 2) { ctx.fillStyle = '#8b949e'; ctx.font = (fs * 0.85) + 'px system-ui,sans-serif'; ctx.fillText(l.v + ' tokens', xl - fs * 0.5, p.y + p.h / 2 + fs * 0.65); }
  }
  for (const h of HH) {
    const p = hpos[h.k]; ctx.fillStyle = herdColor(h.k); ctx.fillRect(xr, p.y, barW, Math.max(p.h, 2));
    const nm = h.k < 0 ? 'Loners' : D.herds[h.k].name, short = nm.replace(/ \(.*\)/, '').replace(' herd', '').replace('Tokenized stock', 'Stocks'), sub = h.k < 0 ? 'no strong partner' : D.herds[h.k].top;
    ctx.textAlign = 'left'; ctx.fillStyle = '#e6edf3'; ctx.font = '600 ' + fs + 'px system-ui,sans-serif';
    const two = p.h > fs * 2.1;
    ctx.fillText(short + ' · ' + h.v, xr + barW + fs * 0.5, p.y + p.h / 2 - (two ? fs * 0.55 : 0));
    if (two) { ctx.fillStyle = '#8b949e'; ctx.font = (fs * 0.85) + 'px system-ui,sans-serif'; ctx.fillText(sub, xr + barW + fs * 0.5, p.y + p.h / 2 + fs * 0.65); }
  }
  ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#8b949e'; ctx.font = '600 ' + (fs * 0.8) + 'px system-ui,sans-serif';
  ctx.textAlign = 'right'; ctx.fillText('CoinGecko label', xl + barW, top - fs * 0.8); ctx.textAlign = 'left'; ctx.fillText('Real herd (how it moves)', xr, top - fs * 0.8);
  if (exp) {
    ctx.fillStyle = '#8cc84b'; ctx.font = '800 ' + (fs * 1.5) + 'px system-ui,sans-serif'; ctx.fillText('🐃 Herd: labels vs how tokens really move', fs * 2, fs * 2.4);
    ctx.fillStyle = '#c9d1d9'; ctx.font = (fs * 1.0) + 'px system-ui,sans-serif';
    ctx.fillText(D.method.n_universe + ' Solana tokens · ' + D.window + '-day window · adjusted Rand index ' + D.agreement.ari.toFixed(2) + ' (0 = labels are random)', fs * 2, fs * 3.9);
    ctx.fillStyle = '#8b949e'; ctx.font = (fs * 0.85) + 'px system-ui,sans-serif';
    ctx.fillText('Data: CoinGecko · ' + D.start + ' to ' + D.end + ' · market move removed before clustering', fs * 2, H - fs * 0.9);
  }
}
function drawSankey() {
  const c = $('#sankey'), w = c.clientWidth || 380, dpr = Math.min(window.devicePixelRatio || 1, 3), n = Object.keys(D.tokens).length;
  const h = Math.round(Math.max(420, Math.min(760, n * 3.4 + 120)));
  c.width = w * dpr; c.height = h * dpr; c.style.height = h + 'px';
  const x = c.getContext('2d'); x.setTransform(dpr, 0, 0, dpr, 0, 0);
  drawSankeyOn(x, w, h, w < 500 ? 11.5 : 13, false);
}
function sankeyExport() { const c = document.createElement('canvas'); c.width = 1200; c.height = 675; drawSankeyOn(c.getContext('2d'), 1200, 675, 17, true); return c; }

// ---------- force-style network map
function drawMap() {
  const svg = $('#svg'), T = D.tokens, ids = Object.keys(T), VW = 1000, VH = 1050, pad = 50;
  const maxm = Math.max(...ids.map(i => T[i].mcap || 1));
  const N = ids.map(id => ({id, x: pad + T[id].x * (VW - 2 * pad), y: pad + T[id].y * (VH - 2 * pad), r: 5 + 26 * Math.pow((T[id].mcap || 1) / maxm, 0.38)}));
  for (let it = 0; it < 160; it++) {   // collision relaxation so bubbles never overlap
    for (let i = 0; i < N.length; i++) for (let j = i + 1; j < N.length; j++) {
      const a = N[i], b = N[j]; let dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 0.01, m = a.r + b.r + 2;
      if (d < m) { const s = (m - d) / 2 / d; a.x -= dx * s; a.y -= dy * s; b.x += dx * s; b.y += dy * s; }
    }
    for (const a of N) { a.x = Math.min(VW - a.r - 4, Math.max(a.r + 4, a.x)); a.y = Math.min(VH - a.r - 4, Math.max(a.r + 4, a.y)); }
  }
  const P = Object.fromEntries(N.map(n => [n.id, n])); window._N = N;
  let h = '';
  for (const [a, b, w] of D.edges) if (P[a] && P[b]) h += '<line x1="' + P[a].x.toFixed(1) + '" y1="' + P[a].y.toFixed(1) + '" x2="' + P[b].x.toFixed(1) + '" y2="' + P[b].y.toFixed(1) + '" stroke-width="' + (0.6 + w * 3).toFixed(1) + '"/>';
  const col = id => mode === 'herd' ? herdColor(T[id].herd) : (LABEL_PAL[T[id].label] || '#8b949e');
  for (const n of N.slice().sort((a, b) => b.r - a.r)) h += '<circle data-id="' + esc(n.id) + '" cx="' + n.x.toFixed(1) + '" cy="' + n.y.toFixed(1) + '" r="' + n.r.toFixed(1) + '" fill="' + col(n.id) + '" fill-opacity=".88" stroke="#0d1117" stroke-width="2"' + (n.id === selected ? ' class="sel"' : '') + '/>';
  // labels only for the biggest bubbles, skipping any that would collide with an earlier label
  const placed = [];
  for (const n of N.slice().sort((a, b) => b.r - a.r).slice(0, 26)) {
    const s = T[n.id].symbol, w = s.length * 14 + 6, bx = n.x - w / 2, by = n.y - 11;
    if (placed.some(p => bx < p.x + p.w && bx + w > p.x && by < p.y + 22 && by + 22 > p.y)) continue;
    placed.push({x: bx, y: by, w}); h += '<text x="' + n.x.toFixed(1) + '" y="' + (n.y + 7).toFixed(1) + '" text-anchor="middle">' + esc(s) + '</text>';
  }
  svg.innerHTML = h;
  svg.onclick = e => {
    const r = svg.getBoundingClientRect(), k = VW / r.width, x = (e.clientX - r.left) * k, y = (e.clientY - r.top) * k;
    let best = null, bd = 1e9; for (const n of N) { const d = Math.hypot(n.x - x, n.y - y) - n.r; if (d < bd) { bd = d; best = n; } }
    if (best && bd < 22) { selected = best.id; showTip(best.id); drawMap(); }
  };
  const lg = $('#legend');
  if (mode === 'herd') lg.innerHTML = D.herds.map(x => '<span><i style="background:' + herdColor(x.id) + '"></i>' + esc(x.name) + '</span>').join('') + '<span><i style="background:' + LONER + '"></i>Loners</span>';
  else { const used = new Set(Object.values(T).map(t => t.label)); lg.innerHTML = Object.keys(LABEL_PAL).filter(k => used.has(k)).map(k => '<span><i style="background:' + LABEL_PAL[k] + '"></i>' + esc(k) + '</span>').join(''); }
  if (selected && T[selected]) showTip(selected); else $('#tip').hidden = true;
}
function showTip(id) {
  const t = D.tokens[id], tip = $('#tip'); tip.hidden = false;
  tip.innerHTML = '<b>' + esc(t.name) + ' (' + esc(t.symbol) + ')</b><br>Real herd: <b style="color:' + herdColor(t.herd) + '">' + esc(herdName(t.herd)) + '</b><br>CoinGecko label: ' + esc(t.label) +
    (t.cats.length ? ' <span style="color:#8b949e">(' + esc(t.cats.slice(0, 3).join(', ')) + ')</span>' : '') + '<br>Moves most like: ' + esc(t.peers.join(', ')) + '<br>' + t.beta.toFixed(2) + '× SOL · ' + (t.price != null ? '$' + (+t.price).toPrecision(4) : '') + (t.chg7d != null ? ' · 7d ' + t.chg7d.toFixed(1) + '%' : '') + ' · mcap ' + fmt$(t.mcap || 0);
}
function drawHerds() {
  $('#herdlist').innerHTML = D.herds.map(h => '<div class="herd"><b style="color:' + herdColor(h.id) + '">' + esc(h.name) + '</b> · ' + h.size + ' tokens · avg residual corr ' + h.within_corr +
    '<br><span style="color:#8b949e">Labels inside: ' + Object.entries(h.label_mix).map(([k, v]) => esc(k) + ' ' + v).join(', ') + '</span><div class="chips">' +
    h.members.map(m => '<span class="chip">' + esc(D.tokens[m].symbol) + '</span>').join('') + '</div></div>').join('') +
    (D.loners.length ? '<div class="herd"><b style="color:' + LONER + '">Loners</b> · no strong co-movement partner: ' + D.loners.map(m => esc(D.tokens[m].symbol)).join(', ') + '</div>' : '');
}

// ---------- shareable cards
function openX(text) { window.open('https://x.com/intent/post?text=' + encodeURIComponent(text) + '&url=' + encodeURIComponent(location.href.split('#')[0].split('?')[0]), '_blank'); }
function shareCanvas(canvas, name, text) {
  canvas.toBlob(async blob => {
    const file = new File([blob], name, {type: 'image/png'});
    if (navigator.canShare && navigator.canShare({files: [file]})) { try { await navigator.share({files: [file], text}); return; } catch (e) { if (e.name === 'AbortError') return; } }
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click();
  });
}
function drawCards() {
  const order = ['label_vs_meme', 'labels_overall', 'selloff', 'label_split', 'label_holds', 'weekly', 'sol_beta'];
  const F = D.findings.slice().sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind));
  $('#cards').innerHTML = F.map((f, i) => '<div class="card"><div class="stat">' + esc(f.stat) + '</div><h3>' + esc(f.title) + '</h3><p>' + esc(f.body) + '</p>' +
    '<div class="cardbtns"><button data-i="' + i + '" data-a="png">Save image</button><button data-i="' + i + '" data-a="x">Post on X</button></div></div>').join('');
  $('#cards').querySelectorAll('button').forEach(b => b.onclick = () => {
    const f = F[+b.dataset.i], text = f.title + ' (' + D.window + '-day window, data by @coingecko). Is your Solana bag really one bet? Herd 🐃 @coingecko_api @superteam';
    if (b.dataset.a === 'x') openX(text); else shareCanvas(cardCanvas(f), 'herd-finding.png', text);
  });
}
function wrap(ctx, text, x, y, maxW, lh) {
  const words = text.split(' '); let line = '';
  for (const w of words) { const t = line ? line + ' ' + w : w; if (ctx.measureText(t).width > maxW && line) { ctx.fillText(line, x, y); y += lh; line = w; } else line = t; }
  ctx.fillText(line, x, y); return y + lh;
}
function baseCanvas() {
  const c = document.createElement('canvas'); c.width = 1200; c.height = 675; const x = c.getContext('2d');
  const g = x.createLinearGradient(0, 0, 1200, 675); g.addColorStop(0, '#1b2a1a'); g.addColorStop(1, '#0d1117'); x.fillStyle = g; x.fillRect(0, 0, 1200, 675);
  x.fillStyle = '#8cc84b'; x.font = '800 34px system-ui,sans-serif'; x.fillText('🐃 Herd', 60, 80);
  x.fillStyle = '#8b949e'; x.font = '22px system-ui,sans-serif';
  x.fillText('Data: CoinGecko · ' + D.method.n_universe + ' Solana tokens · ' + D.window + '-day window ' + D.start + ' to ' + D.end, 60, 635);
  return [c, x];
}
function cardCanvas(f) {
  const [c, x] = baseCanvas();
  x.fillStyle = '#8cc84b'; x.font = '800 110px system-ui,sans-serif'; x.fillText(f.stat, 60, 230);
  x.fillStyle = '#e6edf3'; x.font = '700 46px system-ui,sans-serif'; let y = wrap(x, f.title, 60, 310, 1080, 56);
  x.fillStyle = '#c9d1d9'; x.font = '28px system-ui,sans-serif'; wrap(x, f.body, 60, y + 10, 1080, 38);
  return c;
}

function drawWeekly() {
  const w = D.weekly;
  if (w.stay_share == null) { $('#weeklybody').innerHTML = '<p class="hint">Not enough history for a week-on-week comparison in this window.</p>'; return; }
  $('#weeklybody').innerHTML = '<p>Herds re-computed on the ' + D.window + ' days to ' + esc(D.end) + ' vs the window ending ' + esc(w.prev_end) + ': <b>' + Math.round(w.stay_share * 100) + '%</b> of ' + w.n_common + ' tokens kept their herd; <b>' + w.moved.length + '</b> switched.</p>' +
    '<table><tr><th>Token</th><th>Was in</th><th>Now in</th></tr>' + w.moved.slice(0, 40).map(m => '<tr><td>' + esc(m.symbol) + '</td><td style="color:' + herdColor(m.from_herd) + '">' + esc(herdName(m.from_herd)) + '</td><td style="color:' + herdColor(m.to_herd) + '">' + esc(herdName(m.to_herd)) + '</td></tr>').join('') + '</table>' +
    (w.moved.length > 40 ? '<p class="hint">Showing 40 of ' + w.moved.length + '.</p>' : '');
}
function drawMethod() {
  const m = D.method, a = D.agreement, s = D.selloff, f = m.filters;
  $('#methodbody').innerHTML = '<ol>' +
    '<li><b>Data.</b> Solana-ecosystem and Solana-meme tokens from CoinGecko <code>/coins/markets</code> (market cap ≥ ' + fmt$(f.min_mcap) + ' and 24h volume ≥ ' + fmt$(f.min_volume) + '); categories and Solana mint addresses from <code>/coins/{id}</code>; daily prices from <code>/coins/{id}/market_chart</code>. Only tokens with a Solana mint are kept. Stablecoins, liquid-staked SOL, wrapped/bridged copies, yield/RWA funds and near-pegged assets (&lt; ' + (f.min_daily_std * 100).toFixed(1) + '%/day) are excluded. A token needs ≥ ' + Math.round(f.min_coverage * 100) + '% of the window\'s days of history, so newer tokens drop out of longer windows. Result: ' + m.n_universe + ' tokens in the ' + D.window + '-day view.</li>' +
    '<li><b>Remove the market.</b> Daily log returns; each token is regressed on SOL and on the equal-weighted average of all tokens. Herds are found on the residuals, so they show what is specific to a group, not "crypto went up".</li>' +
    '<li><b>Herds.</b> Louvain community detection on the graph of residual correlations ≥ ' + m.louvain_threshold + ' (top 10% of pairs, never below 2 standard errors). Modularity ' + m.modularity + ', resolution ' + m.louvain_resolution + ' (raised from 1 until no herd holds over 25% of tokens). Groups smaller than 3 are "loners".</li>' +
    '<li><b>Robustness.</b> Ward hierarchical clustering with k chosen by silhouette (k = ' + m.k + ', silhouette ' + m.silhouette + '); agreement with the Louvain herds ARI ' + m.ari_hier_vs_louvain + '. Low silhouettes are normal for daily crypto returns: herds are tendencies, not walls.</li>' +
    '<li><b>Labels vs herds.</b> Each token gets one label from its CoinGecko categories. Agreement: adjusted Rand index ' + a.ari + ', NMI ' + a.nmi + '; shuffled-label test p = ' + a.p_shuffled + '.</li>' +
    '<li><b>Sell-offs.</b> Average pairwise correlation of raw returns in rolling ' + m.rolling_days + '-day windows: ' + s.avg_corr_selloff + ' in the third of windows where SOL fell most vs ' + s.avg_corr_rally + ' where it rose most.</li>' +
    '<li><b>Wallet score.</b> Holdings valued at CoinGecko prices. "Independent bets" = (Σ wᵢσᵢ / √(wᵀΣw))², the squared diversification ratio from raw-return covariance. "Effective herds" = 1 / Σ(herd weight²).</li>' +
    '</ol><p class="hint">Refreshed daily by a GitHub Action. Findings are generated from these numbers; nothing is hand-written. Not financial advice.</p>';
}

// ---------- wallet check (read-only) + pretend wallet + "would this token diversify me?"
const TOKEN_PROGRAMS = ['TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA', 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb'];
const RPCS = ['https://api.mainnet-beta.solana.com'];
const SOLM = 'So11111111111111111111111111111111111111112';
const LIQ_FLOOR = 250000;
let pretend = [], lastCheck = null;
async function rpc(url, method, params) {
  const r = await fetch(url, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({jsonrpc: '2.0', id: 1, method, params})});
  const j = await r.json(); if (j.error) throw new Error(j.error.message); return j.result;
}
async function balancesViaRpc(addr) {
  for (const url of RPCS) {
    try {
      const out = {}; const lam = await rpc(url, 'getBalance', [addr]); out[SOLM] = lam.value / 1e9;
      for (const pid of TOKEN_PROGRAMS) {
        const res = await rpc(url, 'getParsedTokenAccountsByOwner', [addr, {programId: pid}, {encoding: 'jsonParsed'}]);
        for (const acc of res.value) { const info = acc.account.data.parsed.info; const amt = +info.tokenAmount.uiAmount || 0; if (amt > 0) out[info.mint] = (out[info.mint] || 0) + amt; }
      }
      return {bal: out, src: 'Solana RPC'};
    } catch (e) { console.warn('rpc failed', url, e); }
  }
  throw new Error('rpc');
}
async function balancesViaJupiter(addr) {
  const r = await fetch('https://lite-api.jup.ag/ultra/v1/balances/' + addr); if (!r.ok) throw new Error('jup ' + r.status);
  const j = await r.json(), out = {};
  for (const [k, v] of Object.entries(j)) { const key = k === 'SOL' ? SOLM : k; if (v.uiAmount > 0) out[key] = (out[key] || 0) + v.uiAmount; }
  return {bal: out, src: 'Jupiter balances API (Solana chain data)'};
}
const symOf = id => id === 'solana' ? 'SOL' : D.tokens[id].symbol;
const labOf = id => id === 'solana' ? 'Layer 1' : D.tokens[id].label;
const keyOf = id => id === 'solana' ? 'SOL' : (D.tokens[id].herd >= 0 ? 'h' + D.tokens[id].herd : 'loner:' + id);
const keyName = k => k === 'SOL' ? 'SOL (the market itself)' : k[0] === 'h' ? herdName(+k.slice(1)) : 'On its own: ' + symOf(k.slice(6));
const keyCol = k => k === 'SOL' ? '#ffffff' : k[0] === 'h' ? herdColor(+k.slice(1)) : LONER;

function initWallet() {
  $('#samples').innerHTML = SAMPLES.map(s => '<button data-a="' + s.a + '">' + esc(s.n) + '</button>').join('');
  $('#samplenote').textContent = SAMPLES.length ? 'Samples are public on-chain addresses picked from CoinGecko top-holder data. They are not endorsements and not linked to anyone we know.' : '';
  $('#samples').querySelectorAll('button').forEach(b => b.onclick = () => { $('#addr').value = b.dataset.a; checkWallet(b.dataset.a); });
  $('#wform').onsubmit = e => { e.preventDefault(); checkWallet($('#addr').value.trim()); };
  // pretend wallet
  const opts = Object.entries(D.tokens).sort((a, b) => (b[1].mcap || 0) - (a[1].mcap || 0)).map(([, t]) => '<option value="' + esc(t.symbol) + ' · ' + esc(t.name) + '">').join('') + '<option value="SOL · Solana">';
  $('#tokopts').innerHTML = opts;
  $('#pAdd').onclick = addPretend; $('#ptok').onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); addPretend(); } };
  $('#pGo').onclick = () => { if (pretend.length) { last = {pretend: pretend.slice()}; renderReport(); $('#wout').scrollIntoView({behavior: 'smooth'}); } };
  $('#pAI').onclick = () => preset(['AI', 'AI', 'AI', 'AI', 'AI'], false);
  $('#pMix').onclick = () => preset(['Meme', 'DeFi', 'Tokenized stock', 'Gold / commodity', 'AI'], true);
  const q = new URLSearchParams(location.search).get('wallet'); if (q) { $('#addr').value = q; checkWallet(q); }
}
function resolve(q) {
  q = (q || '').trim().toLowerCase(); if (!q) return null;
  const sym = q.split(' · ')[0];
  if (sym === 'sol' || q === 'solana') return 'solana';
  const ids = Object.keys(D.tokens);
  return ids.find(i => D.tokens[i].symbol.toLowerCase() === sym) || ids.find(i => D.tokens[i].name.toLowerCase() === q) || ids.find(i => D.tokens[i].name.toLowerCase().startsWith(q)) || null;
}
function addPretend() {
  const id = resolve($('#ptok').value); if (!id) { $('#pmsg').textContent = 'Pick a token from the list (name or symbol).'; return; }
  if (!pretend.includes(id)) pretend.push(id); $('#ptok').value = ''; $('#pmsg').textContent = ''; drawPretend();
}
function drawPretend() {
  $('#pchips').innerHTML = pretend.map((id, i) => '<span class="chip x" data-i="' + i + '">' + esc(symOf(id)) + ' ✕</span>').join('');
  $('#pchips').querySelectorAll('.chip').forEach(c => c.onclick = () => { pretend.splice(+c.dataset.i, 1); drawPretend(); });
}
function preset(labels, withSol) {
  const used = new Set(), ids = [];
  if (withSol) { ids.push('solana'); used.add('solana'); }
  for (const L of labels) {
    const c = Object.keys(D.tokens).filter(i => D.tokens[i].label === L && !used.has(i)).sort((a, b) => (D.tokens[b].mcap || 0) - (D.tokens[a].mcap || 0))[0];
    if (c) { ids.push(c); used.add(c); }
  }
  pretend = ids; drawPretend(); last = {pretend: ids.slice()}; renderReport(); $('#wout').scrollIntoView({behavior: 'smooth'});
}
async function checkWallet(addr) {
  const out = $('#wout');
  if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(addr)) { out.innerHTML = '<p>That doesn\'t look like a Solana address.</p>'; return; }
  out.innerHTML = '<p>Reading public balances…</p>';
  let got;
  try { got = await balancesViaRpc(addr); } catch (e) { try { got = await balancesViaJupiter(addr); } catch (e2) { out.innerHTML = '<p>Couldn\'t read this wallet right now (public RPC busy). Try again in a minute, or build a pretend wallet below.</p>'; return; } }
  last = {bal: got.bal, src: got.src}; lastCheck = null; renderReport();
}
function currentPos() {
  const W = D.wallet, pos = {}; let unknown = 0, dropped = 0;
  if (last.pretend) { for (const id of last.pretend) { if (W.ids.includes(id)) pos[id] = 1000; else dropped++; } return {pos, unknown, dropped}; }
  for (const [mint, amt] of Object.entries(last.bal)) {
    let id = W.mints[mint]; if (!id) { unknown++; continue; }
    id = W.alias[id] || id; if (!W.ids.includes(id)) { unknown++; continue; }
    const v = amt * (W.prices[id] || 0); if (v < 1) continue; pos[id] = (pos[id] || 0) + v;
  }
  return {pos, unknown, dropped};
}
function betsOf(pos) {
  const W = D.wallet, ids = Object.keys(pos); if (!ids.length) return 0;
  const tot = ids.reduce((s, i) => s + pos[i], 0), ix = ids.map(i => W.ids.indexOf(i)), w = ids.map(i => pos[i] / tot);
  let num = 0, den = 0;
  ix.forEach((a, p) => { num += w[p] * W.vol[a]; ix.forEach((b, q) => { den += w[p] * w[q] * W.vol[a] * W.vol[b] * (a === b ? 1 : W.corr[a][b]); }); });
  return den > 0 ? Math.pow(num / Math.sqrt(den), 2) : 1;
}
function portfolio(pos) {
  const ids = Object.keys(pos), tot = ids.reduce((s, i) => s + pos[i], 0), w = ids.map(i => pos[i] / tot), hw = {}, members = {};
  ids.forEach((id, k) => { const key = keyOf(id); hw[key] = (hw[key] || 0) + w[k]; (members[key] = members[key] || []).push(id); });
  const mat = ids.filter((i, k) => w[k] >= 0.01), labels = new Set(mat.map(labOf));
  return {ids, pos, tot, w, hw, members, mat, labels, bets: betsOf(pos), effHerds: 1 / Object.values(hw).reduce((s, x) => s + x * x, 0)};
}
const fmtBets = x => (Math.abs(x) < 0.05 ? '0.0' : x.toFixed(1));
function verdict(b, n) { return b < 2 ? 'essentially one bet: these tokens rise and fall together' : b < Math.max(2.5, n / 2) ? 'fewer real bets than it looks: several holdings move as a pack' : 'reasonably spread: the holdings don\'t all move together'; }

function renderReport() {
  const out = $('#wout'), cp = currentPos(), P = portfolio(cp.pos);
  if (!P.ids.length) { out.innerHTML = '<p>No tracked tokens worth over $1 found. Herd tracks ' + D.method.n_universe + ' Solana tokens plus SOL in this window; newer tokens drop out of longer windows. Try the pretend wallet.</p>'; return; }
  window._P = P;
  const keys = Object.entries(P.hw).sort((a, b) => b[1] - a[1]);
  const grp = keys.map(([k, v]) => {
    const mem = P.members[k].sort((a, b) => P.pos[b] - P.pos[a]), many = mem.length > 1 && k !== 'SOL';
    return '<li><i style="background:' + keyCol(k) + '"></i><b>' + Math.round(v * 100) + '%</b> · ' + esc(keyName(k)) + ': ' + mem.map(m => esc(symOf(m)) + ' (' + labOf(m) + ')').join(', ') +
      (many ? '<br><span class="warn">' + mem.length + ' holdings that move together, so they count as roughly one bet.</span>' : '') + '</li>';
  }).join('');
  const src = last.pretend ? 'Pretend wallet: $1,000 in each token you picked.' : 'Read via ' + esc(last.src) + '. ' + cp.unknown + ' other balances aren\'t tracked (NFTs, small, new, stablecoin or filtered-out tokens).';
  out.innerHTML = '<div class="sc"><div class="sub">You hold <b>' + P.mat.length + ' token' + (P.mat.length > 1 ? 's' : '') + '</b> across <b>' + P.labels.size + ' label' + (P.labels.size > 1 ? 's' : '') + '</b>, but it\'s really</div>' +
    '<div class="big">' + P.bets.toFixed(1) + ' bet' + (P.bets >= 1.05 ? 's' : '') + '</div>' +
    '<div class="hb">' + keys.map(([k, v]) => '<i style="width:' + (v * 100).toFixed(1) + '%;background:' + keyCol(k) + '"></i>').join('') + '</div>' +
    '<div class="verdict">This wallet is ' + verdict(P.bets, P.mat.length) + '. Counting holdings of at least 1% of tracked value · tracked value ' + fmt$(P.tot) + ' · ' + D.window + '-day window.</div>' +
    '<div class="cardbtns"><button id="scSave">Save scorecard</button><button id="scX">Post on X</button></div></div>' +
    '<h3>Which holdings are the same bet?</h3><ul class="grp">' + grp + '</ul>' +
    '<h3>Would this token diversify me?</h3><div class="chk"><form id="cform"><input id="ctok" list="tokopts" placeholder="Token name or symbol" autocomplete="off"><input id="camt" inputmode="decimal" placeholder="$ amount (default: your average holding)"><button>Check</button></form><div id="cout"></div></div>' +
    '<h3>Tokens that would actually spread your risk</h3><div id="sugg"></div>' +
    '<p class="hint">' + src + (cp.dropped ? ' ' + cp.dropped + ' picked tokens are too new for this window.' : '') + ' Prices: CoinGecko.</p>' +
    '<table><tr><th>Token</th><th>Label</th><th>Real herd</th><th>Weight</th></tr>' + P.ids.slice().sort((a, b) => P.pos[b] - P.pos[a]).map(id => '<tr><td>' + esc(symOf(id)) + '</td><td>' + esc(labOf(id)) + '</td><td style="color:' + keyCol(keyOf(id)) + '">' + esc(keyName(keyOf(id))) + '</td><td>' + (100 * P.pos[id] / P.tot).toFixed(1) + '%</td></tr>').join('') + '</table>';
  const txt = 'I hold ' + P.mat.length + ' Solana tokens across ' + P.labels.size + ' labels, but Herd says it\'s really ' + P.bets.toFixed(1) + ' bets. Data by @coingecko 🐃 @coingecko_api @superteam';
  $('#scSave').onclick = () => shareCanvas(scoreCanvas(P, keys), 'herd-wallet-scorecard.png', txt);
  $('#scX').onclick = () => openX(txt);
  $('#cform').onsubmit = e => { e.preventDefault(); runCheck(resolve($('#ctok').value), parseFloat($('#camt').value)); };
  drawSuggestions(P);
  if (lastCheck) runCheck(lastCheck.id, lastCheck.amt, true);
}
function peersHeld(id, P) {
  const W = D.wallet, a = W.ids.indexOf(id);
  return P.ids.filter(h => h !== id).map(h => ({h, c: W.corr[a][W.ids.indexOf(h)]})).sort((x, y) => y.c - x.c);
}
function checkResult(id, amt, P) {
  const avg = P.tot / P.mat.length, a = amt > 0 ? amt : avg, pos2 = Object.assign({}, P.pos); pos2[id] = (pos2[id] || 0) + a;
  const after = betsOf(pos2), d = after - P.bets, near = peersHeld(id, P).filter(x => x.c >= 0.4).slice(0, 3), same = P.ids.filter(h => h !== id && keyOf(h) === keyOf(id) && keyOf(id) !== 'SOL');
  const names = (near.length ? near.map(x => x.h) : same).slice(0, 3).map(symOf).join(', ');
  let line;
  if (d < 0.15) line = 'Adds only ' + fmtBets(d) + ' bets: ' + (names ? 'it moves with ' + names + ', which you already hold.' : 'it behaves like what you already hold.');
  else if (d < 0.4) line = 'Adds ' + fmtBets(d) + ' bets: partly new.' + (names ? ' It still moves with ' + names + '.' : '');
  else line = 'Adds ' + fmtBets(d) + ' bets: genuinely different from your holdings.' + (names ? ' Closest to ' + names + '.' : '');
  return {d, before: P.bets, after, line, a, avg, held: !!P.pos[id]};
}
function runCheck(id, amt, quiet) {
  const out = $('#cout'), P = window._P;
  if (!id) { out.innerHTML = '<p class="hint">Pick a token from the list (name or symbol).</p>'; return; }
  lastCheck = {id, amt};
  const R = checkResult(id, amt, P), t = id === 'solana' ? {name: 'Solana', symbol: 'SOL', label: 'Layer 1'} : D.tokens[id];
  out.innerHTML = '<div class="sc"><div class="sub">Add <b>' + esc(t.symbol) + '</b> (' + esc(t.name) + ', ' + esc(t.label) + ')?</div><div class="big">+' + fmtBets(R.d) + ' bets</div>' +
    '<div class="verdict"><b>' + esc(R.line) + '</b><br>Your bets: ' + P.bets.toFixed(1) + ' → ' + R.after.toFixed(1) + ' · assuming ' + fmt$(R.a) + (amt > 0 ? '' : ' (your average holding)') + (R.held ? ' · you already hold some' : '') + '. Not financial advice: diversification analysis only.</div>' +
    '<div class="cardbtns"><button id="ckSave">Save image</button><button id="ckX">Post on X</button></div></div>';
  const txt = 'Before buying ' + t.symbol + ': Herd says it adds ' + fmtBets(R.d) + ' independent bets to my Solana wallet (' + P.bets.toFixed(1) + ' → ' + R.after.toFixed(1) + '). Data by @coingecko 🐃 @coingecko_api @superteam';
  $('#ckSave').onclick = () => shareCanvas(checkCanvas(t, R, P), 'herd-token-check.png', txt);
  $('#ckX').onclick = () => openX(txt);
}
function drawSuggestions(P) {
  const held = new Set(P.ids.map(keyOf)), avg = P.tot / P.mat.length, box = $('#sugg');
  const cands = Object.keys(D.tokens).filter(id => (D.tokens[id].liq || 0) >= LIQ_FLOOR && !P.pos[id] && !held.has(keyOf(id)));
  const sc = cands.map(id => { const p2 = Object.assign({}, P.pos); p2[id] = avg; return {id, d: betsOf(p2) - P.bets}; }).sort((a, b) => b.d - a.d);
  const seen = new Set(), top = []; for (const x of sc) { const k = keyOf(x.id); if (!seen.has(k)) { seen.add(k); top.push(x); } if (top.length === 5) break; }
  if (!top.length) { box.innerHTML = '<p class="hint">No liquid token from a herd you don\'t already hold in this window.</p>'; return; }
  box.innerHTML = '<p class="hint">From herds you don\'t hold yet, best one per herd, ranked by bets added at your average position size, and only tokens with at least ' + fmt$(LIQ_FLOOR) + ' of pool liquidity (CoinGecko onchain data). <b>Not financial advice: diversification analysis only.</b></p>' +
    top.map(x => { const t = D.tokens[x.id]; return '<div class="herd"><b>' + esc(t.symbol) + '</b> <span style="color:#8cc84b">+' + fmtBets(x.d) + ' bets</span> · ' + esc(t.label) + '<br><span style="color:#8b949e">' + esc(herdName(t.herd)) + ' · liquidity ' + fmt$(t.liq) + ' · moves most like ' + esc(t.peers.join(', ')) + '</span></div>'; }).join('');
}
function scoreCanvas(P, keys) {
  const [c, x] = baseCanvas();
  x.fillStyle = '#e6edf3'; x.font = '600 44px system-ui,sans-serif';
  x.fillText('You hold ' + P.mat.length + ' token' + (P.mat.length > 1 ? 's' : '') + ' across ' + P.labels.size + ' label' + (P.labels.size > 1 ? 's' : '') + ', but it\'s really', 60, 190);
  x.fillStyle = '#8cc84b'; x.font = '900 190px system-ui,sans-serif'; x.fillText(P.bets.toFixed(1) + ' bet' + (P.bets >= 1.05 ? 's' : ''), 60, 380);
  let px = 60; for (const [k, v] of keys) { const w = v * 1080; x.fillStyle = keyCol(k); x.fillRect(px, 420, Math.max(w - 2, 1), 26); px += w; }
  x.fillStyle = '#c9d1d9'; x.font = '30px system-ui,sans-serif'; wrap(x, 'This wallet is ' + verdict(P.bets, P.mat.length) + '. Effective herds: ' + P.effHerds.toFixed(1) + '.', 60, 500, 1080, 40);
  x.fillStyle = '#8b949e'; x.font = '22px system-ui,sans-serif'; x.fillText('Bar = share of the wallet in each real herd', 60, 600);
  return c;
}
function checkCanvas(t, R, P) {
  const [c, x] = baseCanvas();
  x.fillStyle = '#e6edf3'; x.font = '600 44px system-ui,sans-serif'; x.fillText('Should I add ' + t.symbol + ' to my Solana wallet?', 60, 190);
  x.fillStyle = '#8cc84b'; x.font = '900 170px system-ui,sans-serif'; x.fillText('+' + fmtBets(R.d) + ' bets', 60, 370);
  x.fillStyle = '#c9d1d9'; x.font = '32px system-ui,sans-serif'; let y = wrap(x, R.line, 60, 450, 1080, 42);
  x.fillStyle = '#8b949e'; x.font = '24px system-ui,sans-serif'; x.fillText('Independent bets: ' + P.bets.toFixed(1) + ' → ' + R.after.toFixed(1) + ' · Not financial advice: diversification analysis only', 60, 600);
  return c;
}
