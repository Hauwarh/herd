// Takes mobile screenshots of the running site via Chrome DevTools Protocol (no deps).
// usage: node scripts/screenshots.mjs http://127.0.0.1:PORT
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
const base = process.argv[2];
const port = 9300 + Math.floor(Math.random() * 500);
const chrome = spawn('google-chrome', ['--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--remote-debugging-port=' + port, '--user-data-dir=/tmp/herd-chrome-' + port, 'about:blank'], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms));
let ws;
for (let i = 0; i < 40; i++) { try { const t = await (await fetch('http://127.0.0.1:' + port + '/json')).json(); const p = t.find(x => x.type === 'page'); if (p) { ws = new WebSocket(p.webSocketDebuggerUrl); break; } } catch {} await sleep(250); }
await new Promise(r => ws.onopen = r);
let id = 0; const pend = {};
ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && pend[m.id]) { pend[m.id](m); delete pend[m.id]; } };
const send = (method, params = {}) => new Promise(r => { const i = ++id; pend[i] = r; ws.send(JSON.stringify({ id: i, method, params })); });
const evalJs = async expr => (await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true })).result?.result?.value;
await send('Emulation.setDeviceMetricsOverride', { width: 412, height: 915, deviceScaleFactor: 2, mobile: true });
async function shot(name, clipSel) {
  const rect = await evalJs('(()=>{const r=document.querySelector(' + JSON.stringify(clipSel) + ').getBoundingClientRect();return {x:0,y:r.top+scrollY,width:412,height:Math.min(r.height,2400)}})()');
  const res = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip: { ...rect, scale: 1 } });
  writeFileSync('docs/' + name + '.png', Buffer.from(res.result.data, 'base64')); console.log('saved docs/' + name + '.png', rect.height);
}
await send('Page.navigate', { url: base + '/' }); await sleep(5000);
console.log('meta:', await evalJs('document.querySelector("#meta").textContent'));
await shot('01-flow-labels-vs-herds', '#flow');
await shot('02-map-by-herd', '#map');
await evalJs('document.querySelector("#byLabel").click()'); await sleep(500); await shot('03-map-by-label', '.mapwrap');
await shot('04-findings', '#findings');
await evalJs('document.querySelector("#samples button").click()');
for (let i = 0; i < 30; i++) { await sleep(1000); const t = await evalJs('document.querySelector("#wout").textContent'); if (t && !t.startsWith('Reading')) { console.log('wallet:', t.slice(0, 200)); break; } }
await shot('05-wallet-scorecard', '#wallet');
await evalJs('document.querySelector("#win button[data-w=\\"30\\"]").click()'); await sleep(2500); console.log('30d meta:', await evalJs('document.querySelector("#meta").textContent'));
await shot('06-flow-30d', '#flow');
chrome.kill(); process.exit(0);
