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
await shot('01-hero-wallet-box', 'header');
await shot('02-flow-labels-vs-herds', '#flow');
await shot('03-map-by-herd', '.mapwrap');
await evalJs('document.querySelector("#byLabel").click()'); await sleep(500); await shot('04-map-by-label', '.mapwrap');
await shot('05-findings', '#findings');
// pretend wallet of five AI tokens, then check a look-alike token
await evalJs('document.querySelector("#pAI").click()'); await sleep(800);
const aiHerdMate = await evalJs('(()=>{const P=window._P;const hs=new Set(P.ids.map(keyOf));return Object.keys(D.tokens).find(i=>!P.pos[i]&&hs.has(keyOf(i))&&D.tokens[i].label!=="AI")||Object.keys(D.tokens).find(i=>!P.pos[i]&&hs.has(keyOf(i)))})()');
await evalJs('(()=>{document.querySelector("#ctok").value=D.tokens[' + JSON.stringify(aiHerdMate) + '].symbol;document.querySelector("#cform").requestSubmit()})()');
await sleep(500);
console.log('AI-preset report:', await evalJs('document.querySelector(".sc .big").textContent + " | " + document.querySelector(".sc .verdict").textContent'));
console.log('check lookalike:', await evalJs('document.querySelector("#cout").textContent'));
console.log('suggestions:', await evalJs('document.querySelector("#sugg").innerText'));
await shot('06-wallet-report-ai-preset', '#wout');
await evalJs('document.querySelector("#pMix").click()'); await sleep(800);
console.log('mixed report:', await evalJs('document.querySelector(".sc .big").textContent + " | " + document.querySelector(".sc .sub").textContent'));
await evalJs('(()=>{const s=document.querySelector("#sugg .herd b").textContent;document.querySelector("#ctok").value=s;document.querySelector("#cform").requestSubmit()})()'); await sleep(500);
console.log('check top suggestion:', await evalJs('document.querySelector("#cout").textContent'));
await evalJs('document.querySelector("#samples button").click()');
for (let i = 0; i < 30; i++) { await sleep(1000); const t = await evalJs('document.querySelector("#wout").textContent'); if (t && !t.startsWith('Reading')) break; }
console.log('sample wallet A:', await evalJs('document.querySelector(".sc .big").textContent + " | " + document.querySelector(".sc .sub").textContent'));
await shot('07-wallet-report-real', '#wout');
chrome.kill(); process.exit(0);
