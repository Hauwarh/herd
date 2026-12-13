'use strict';
const $ = s => document.querySelector(s);
const PAL = ['#8cc84b','#4fb3ff','#ff7b72','#d2a8ff','#ffa657','#56d4dd','#f2cc60','#ff9bce','#7ee787','#a5d6ff'];
const LABEL_PAL = {'Meme':'#ff7b72','AI':'#d2a8ff','DeFi':'#4fb3ff','DePIN':'#ffa657','Gaming':'#f2cc60','Infrastructure / L1':'#56d4dd','Tokenized stock':'#7ee787','Gold / commodity':'#e3b341','Other':'#8b949e'};
const LONER = '#6e7681';
const SAMPLES = [
  ['Mid-size holder (11 tracked tokens)','51yZyDSnec4xnUv7XLRVYcDyV4x3wUtzrDcRaYbmQU5j'],
  ['Small holder (7 tracked tokens)','CMivUnnbDHxLq9ChV1bSuiQE5ycZf6JVvFFDePMHhHYK'],
  ['Large exchange hot wallet','9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM'],
];
let D, mode = 'herd';
const esc = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const herdColor = h => h < 0 ? LONER : PAL[h % PAL.length];
const herdName = h => h === -1 ? 'Loners' : h === -2 ? 'a herd that dissolved' : (D.herds[h] ? D.herds[h].name : 'Herd ' + (h + 1));
const fmt$ = v => v >= 1e9 ? '$' + (v/1e9).toFixed(2) + 'B' : v >= 1e6 ? '$' + (v/1e6).toFixed(1) + 'M' : v >= 1e3 ? '$' + (v/1e3).toFixed(1) + 'k' : '$' + v.toFixed(2);

fetch('data/herd.json?v=' + Math.floor(Date.now() / 3.6e6)).then(r => r.json()).then(d => { D = d; init(); })
  .catch(e => { $('#meta').textContent = 'Could not load data: ' + e; });

function init() {
  const upd = new Date(D.generated_at * 1000);
  $('#meta').innerHTML = esc(D.method.n_universe) + ' Solana tokens · daily returns ' + esc(D.start) + ' → ' + esc(D.end) + ' · updated ' + esc(upd.toUTCString().slice(5, 22)) + ' UTC · data by <a href="https://www.coingecko.com/en/api" target="_blank" rel="noopener">CoinGecko</a>';
  drawMap(); drawHerds(); drawCards(); drawWeekly(); drawMethod(); initWallet();
  $('#byHerd').onclick = () => { mode = 'herd'; $('#byHerd').classList.add('on'); $('#byLabel').classList.remove('on'); drawMap(); };
  $('#byLabel').onclick = () => { mode = 'label'; $('#byLabel').classList.add('on'); $('#byHerd').classList.remove('on'); drawMap(); };
}

function drawMap() {
  const svg = $('#svg'), T = D.tokens, P = 60, S = 1000 - 2 * P;
  const X = t => P + t.x * S, Y = t => P + t.y * S;
  let h = '';
  for (const [a, b] of D.edges) if (T[a] && T[b]) h += '<line x1="' + X(T[a]) + '" y1="' + Y(T[a]) + '" x2="' + X(T[b]) + '" y2="' + Y(T[b]) + '"/>';
  const ids = Object.keys(T).sort((a, b) => (T[a].mcap || 0) - (T[b].mcap || 0));
  const maxm = Math.max(...ids.map(i => T[i].mcap || 1));
  for (const id of ids) {
    const t = T[id], r = 9 + 18 * Math.sqrt((t.mcap || 1) / maxm);
    const col = mode === 'herd' ? herdColor(t.herd) : (LABEL_PAL[t.label] || '#8b949e');
    h += '<g data-id="' + esc(id) + '"><circle cx="' + X(t) + '" cy="' + Y(t) + '" r="' + r.toFixed(1) + '" fill="' + col + '" fill-opacity=".85" stroke="#0d1117" stroke-width="2"/>' +
         '<text x="' + X(t) + '" y="' + (Y(t) - r - 4) + '" text-anchor="middle">' + esc(t.symbol) + '</text></g>';
  }
  svg.innerHTML = h;
  svg.querySelectorAll('g').forEach(g => g.onclick = () => showTip(g.dataset.id));
  const lg = $('#legend');
  if (mode === 'herd') lg.innerHTML = D.herds.map(x => '<span><i style="background:' + herdColor(x.id) + '"></i>' + esc(x.name) + '</span>').join('') + '<span><i style="background:' + LONER + '"></i>Loners</span>';
  else { const used = new Set(Object.values(T).map(t => t.label)); lg.innerHTML = Object.keys(LABEL_PAL).filter(k => used.has(k)).map(k => '<span><i style="background:' + LABEL_PAL[k] + '"></i>' + esc(k) + '</span>').join(''); }
}
function showTip(id) {
  const t = D.tokens[id], tip = $('#tip'); tip.hidden = false;
  tip.innerHTML = '<b>' + esc(t.name) + ' (' + esc(t.symbol) + ')</b><br>Real herd: <b style="color:' + herdColor(t.herd) + '">' + esc(herdName(t.herd)) + '</b><br>CoinGecko label: ' + esc(t.label) +
    (t.cats.length ? ' <span style="color:#8b949e">(' + esc(t.cats.slice(0, 3).join(', ')) + ')</span>' : '') + '<br>Moves ' + t.beta.toFixed(2) + '× SOL · ' + (t.price != null ? '$' + (+t.price).toPrecision(4) : '') + (t.chg7d != null ? ' · 7d ' + t.chg7d.toFixed(1) + '%' : '') + ' · mcap ' + fmt$(t.mcap || 0);
}
function drawHerds() {
  $('#herdlist').innerHTML = D.herds.map(h => '<div class="herd"><b style="color:' + herdColor(h.id) + '">' + esc(h.name) + '</b> · ' + h.size + ' tokens · avg residual corr ' + h.within_corr +
    '<br><span style="color:#8b949e">Labels inside: ' + Object.entries(h.label_mix).map(([k, v]) => esc(k) + ' ' + v).join(', ') + '</span><div class="chips">' +
    h.members.map(m => '<span class="chip">' + esc(D.tokens[m].symbol) + '</span>').join('') + '</div></div>').join('') +
    (D.loners.length ? '<div class="herd"><b style="color:' + LONER + '">Loners</b> · move on their own: ' + D.loners.map(m => esc(D.tokens[m].symbol)).join(', ') + '</div>' : '');
}

// ---------- shareable cards
function drawCards() {
  const order = ['label_vs_meme', 'labels_overall', 'selloff', 'label_split', 'label_holds', 'weekly', 'sol_beta'];
  const F = D.findings.slice().sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind));
  $('#cards').innerHTML = F.map((f, i) => '<div class="card"><div class="stat">' + esc(f.stat) + '</div><h3>' + esc(f.title) + '</h3><p>' + esc(f.body) + '</p>' +
    '<div class="cardbtns"><button data-i="' + i + '" data-a="png">Save image</button><button data-i="' + i + '" data-a="x">Post on X</button></div></div>').join('');
  $('#cards').querySelectorAll('button').forEach(b => b.onclick = () => shareCard(F[+b.dataset.i], b.dataset.a));
}
function wrap(ctx, text, x, y, maxW, lh) {
  const words = text.split(' '); let line = '';
  for (const w of words) { const t = line ? line + ' ' + w : w; if (ctx.measureText(t).width > maxW && line) { ctx.fillText(line, x, y); y += lh; line = w; } else line = t; }
  ctx.fillText(line, x, y); return y + lh;
}
function cardCanvas(f) {
  const c = document.createElement('canvas'); c.width = 1200; c.height = 675; const x = c.getContext('2d');
  const g = x.createLinearGradient(0, 0, 1200, 675); g.addColorStop(0, '#1b2a1a'); g.addColorStop(1, '#0d1117'); x.fillStyle = g; x.fillRect(0, 0, 1200, 675);
  x.fillStyle = '#8cc84b'; x.font = '800 34px system-ui,sans-serif'; x.fillText('🐃 Herd', 60, 80);
  x.font = '800 110px system-ui,sans-serif'; x.fillText(f.stat, 60, 230);
  x.fillStyle = '#e6edf3'; x.font = '700 46px system-ui,sans-serif'; let y = wrap(x, f.title, 60, 310, 1080, 56);
  x.fillStyle = '#c9d1d9'; x.font = '28px system-ui,sans-serif'; wrap(x, f.body, 60, y + 10, 1080, 38);
  x.fillStyle = '#8b949e'; x.font = '22px system-ui,sans-serif';
  x.fillText('Data: CoinGecko · ' + D.method.n_universe + ' Solana tokens · ' + D.start + ' to ' + D.end, 60, 635);
  return c;
}
function shareCard(f, how) {
  const text = f.title + ' (' + D.start + ' to ' + D.end + ', data by @coingecko). Check how your Solana bag really moves with Herd 🐃 @coingecko_api @superteam';
  if (how === 'x') { window.open('https://x.com/intent/post?text=' + encodeURIComponent(text) + '&url=' + encodeURIComponent(location.href.split('#')[0]), '_blank'); return; }
  cardCanvas(f).toBlob(async blob => {
    const file = new File([blob], 'herd-finding.png', {type: 'image/png'});
    if (navigator.canShare && navigator.canShare({files: [file]})) { try { await navigator.share({files: [file], text}); return; } catch (e) { if (e.name === 'AbortError') return; } }
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'herd-finding.png'; a.click();
  });
}

function drawWeekly() {
  const w = D.weekly;
  $('#weeklybody').innerHTML = '<p>Herds re-computed on the ' + D.window_days + ' days to ' + esc(D.end) + ' vs the window ending ' + esc(w.prev_end) + ': <b>' + Math.round(w.stay_share * 100) + '%</b> of ' + w.n_common + ' tokens kept their herd; <b>' + w.moved.length + '</b> switched.</p>' +
    '<table><tr><th>Token</th><th>Was in</th><th>Now in</th></tr>' + w.moved.slice(0, 40).map(m => '<tr><td>' + esc(m.symbol) + '</td><td style="color:' + herdColor(m.from_herd) + '">' + esc(herdName(m.from_herd)) + '</td><td style="color:' + herdColor(m.to_herd) + '">' + esc(herdName(m.to_herd)) + '</td></tr>').join('') + '</table>';
}
function drawMethod() {
  const m = D.method, a = D.agreement, s = D.selloff;
  $('#methodbody').innerHTML = '<ol>' +
    '<li><b>Data.</b> Top Solana-ecosystem tokens by market cap from CoinGecko <code>/coins/markets</code>; categories and Solana mint addresses from <code>/coins/{id}</code>; daily prices from <code>/coins/{id}/market_chart</code>. Only tokens with a Solana mint are kept. Stablecoins, liquid-staked SOL, wrapped/bridged copies and near-pegged assets are excluded (' + m.n_excluded + ' tokens), leaving ' + m.n_universe + '.</li>' +
    '<li><b>Returns.</b> Daily log returns over ' + D.window_days + ' days.</li>' +
    '<li><b>Remove the market.</b> Each token is regressed on SOL and on the equal-weighted average of all tokens; herds are found on the residuals, so they show what is specific to a group, not "crypto went up".</li>' +
    '<li><b>Herds.</b> Louvain community detection on the graph of residual correlations ≥ ' + m.louvain_threshold + ' (top 10% of pairs). Modularity ' + m.modularity + '. Groups smaller than 3 are "loners".</li>' +
    '<li><b>Robustness check.</b> Ward hierarchical clustering with k chosen by silhouette (best k = ' + m.k + ', silhouette ' + m.silhouette + '). Agreement with Louvain herds: ARI ' + m.ari_hier_vs_louvain + '. Low silhouettes are normal for daily crypto returns: herds are tendencies, not walls.</li>' +
    '<li><b>Labels vs herds.</b> Each token gets one label from its CoinGecko categories. Agreement: adjusted Rand index ' + a.ari + ', NMI ' + a.nmi + '; a shuffled-label test gives p = ' + a.p_shuffled + '.</li>' +
    '<li><b>Sell-offs.</b> Average pairwise correlation of raw returns in rolling 14-day windows: ' + s.avg_corr_selloff + ' in the third of windows where SOL fell most vs ' + s.avg_corr_rally + ' where it rose most.</li>' +
    '<li><b>Wallet score.</b> Holdings are valued at CoinGecko prices. "Effective herds" = 1 / Σ(herd weight²). "Independent bets" = (Σ wᵢσᵢ / √(wᵀΣw))², the squared diversification ratio, from the raw-return covariance (so the shared market move counts).</li>' +
    '</ol><p class="hint">Refreshed daily by a GitHub Action. All findings are generated from these numbers; nothing is hand-written.</p>';
}

// ---------- wallet check (read-only)
const TOKEN_PROGRAMS = ['TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA', 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb'];
const RPCS = ['https://api.mainnet-beta.solana.com'];
async function rpc(url, method, params) {
  const r = await fetch(url, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({jsonrpc: '2.0', id: 1, method, params})});
  const j = await r.json(); if (j.error) throw new Error(j.error.message); return j.result;
}
async function balancesViaRpc(addr) {
  for (const url of RPCS) {
    try {
      const out = {};
      const lam = await rpc(url, 'getBalance', [addr]); out['So11111111111111111111111111111111111111112'] = lam.value / 1e9;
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
  for (const [k, v] of Object.entries(j)) { const key = k === 'SOL' ? 'So11111111111111111111111111111111111111112' : k; if (v.uiAmount > 0) out[key] = (out[key] || 0) + v.uiAmount; }
  return {bal: out, src: 'Jupiter balances API (Solana chain data)'};
}
function initWallet() {
  $('#samples').innerHTML = SAMPLES.map(([n, a]) => '<button data-a="' + a + '">' + esc(n) + '</button>').join('');
  $('#samples').querySelectorAll('button').forEach(b => b.onclick = () => { $('#addr').value = b.dataset.a; checkWallet(b.dataset.a); });
  $('#wform').onsubmit = e => { e.preventDefault(); checkWallet($('#addr').value.trim()); };
  const q = new URLSearchParams(location.search).get('wallet'); if (q) { $('#addr').value = q; checkWallet(q); }
}
async function checkWallet(addr) {
  const out = $('#wout');
  if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(addr)) { out.innerHTML = '<p>That doesn\'t look like a Solana address.</p>'; return; }
  out.innerHTML = '<p>Reading public balances…</p>';
  let got;
  try { got = await balancesViaRpc(addr); } catch (e) { try { got = await balancesViaJupiter(addr); } catch (e2) { out.innerHTML = '<p>Couldn\'t read this wallet right now (public RPC busy). Try again in a minute.</p>'; return; } }
  const W = D.wallet, pos = {};
  let unknown = 0;
  for (const [mint, amt] of Object.entries(got.bal)) {
    let id = W.mints[mint]; if (!id) { unknown++; continue; }
    id = W.alias[id] || id;
    if (!W.ids.includes(id)) { unknown++; continue; }
    const v = amt * (W.prices[id] || 0); if (v < 1) continue;
    pos[id] = (pos[id] || 0) + v;
  }
  const ids = Object.keys(pos);
  if (!ids.length) { out.innerHTML = '<p>No tracked tokens worth over $1 found (' + Object.keys(got.bal).length + ' token balances read via ' + esc(got.src) + '). Herd tracks the top ' + D.method.n_universe + ' Solana tokens plus SOL.</p>'; return; }
  const tot = ids.reduce((s, i) => s + pos[i], 0), w = ids.map(i => pos[i] / tot);
  // effective herds
  const hw = {};
  ids.forEach((id, k) => { const t = D.tokens[id]; const key = id === 'solana' ? 'SOL' : (t.herd >= 0 ? 'h' + t.herd : 'loner:' + id); hw[key] = (hw[key] || 0) + w[k]; });
  const effHerds = 1 / Object.values(hw).reduce((s, x) => s + x * x, 0);
  // diversification ratio with raw covariance
  const ix = ids.map(i => W.ids.indexOf(i)); let num = 0, den = 0;
  ix.forEach((a, p) => { num += w[p] * W.vol[a]; ix.forEach((b, q) => { den += w[p] * w[q] * W.vol[a] * W.vol[b] * (a === b ? 1 : W.corr[a][b]); }); });
  const bets = Math.pow(num / Math.sqrt(den), 2);
  const labels = new Set(ids.map(i => i === 'solana' ? 'SOL' : D.tokens[i].label));
  const rows = ids.sort((a, b) => pos[b] - pos[a]).map(id => { const t = D.tokens[id]; const h = id === 'solana' ? 'SOL (the market itself)' : herdName(t.herd); const col = id === 'solana' ? '#ffffff' : herdColor(t.herd);
    return '<tr><td>' + esc(id === 'solana' ? 'SOL' : t.symbol) + '</td><td>' + esc(id === 'solana' ? 'Layer 1' : t.label) + '</td><td style="color:' + col + '">' + esc(h) + '</td><td>' + (100 * pos[id] / tot).toFixed(1) + '%</td></tr>'; }).join('');
  out.innerHTML = '<div class="herd"><div class="score">' + bets.toFixed(1) + '</div><b>independent bets</b> across ' + ids.length + ' tracked tokens (' + labels.size + ' labels).<br>' +
    'Effective herds: <b>' + effHerds.toFixed(1) + '</b> · tracked value ' + fmt$(tot) + '<br><span style="color:#8b949e">Read via ' + esc(got.src) + '. ' + unknown + ' other balances aren\'t tracked (NFTs, small or new tokens). Prices: CoinGecko.</span></div>' +
    '<p>' + (bets < 2 ? 'This wallet is essentially <b>one bet</b>: its tokens rise and fall together.' : bets < Math.max(2, ids.length / 2) ? 'Fewer real bets than it looks: several holdings move as a pack.' : 'Reasonably spread: the holdings don\'t all move together.') + '</p>' +
    '<table><tr><th>Token</th><th>Label</th><th>Real herd</th><th>Weight</th></tr>' + rows + '</table>';
}
