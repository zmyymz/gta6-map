// Local end-to-end smoke test with headless Chrome, CDP and a throwaway profile.
// Requires Node 22+, Python 3, and CHROME_BIN (or a standard Chrome installation).
import assert from 'node:assert/strict';
import {mkdtempSync, existsSync, readFileSync, rmSync} from 'node:fs';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import net from 'node:net';
const tmp=mkdtempSync(join(tmpdir(),'gta6-map-smoke-'));
const chrome=process.env.CHROME_BIN || ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome','/usr/bin/google-chrome','/usr/bin/chromium'].find(existsSync);
const free=net.createServer();free.listen(0,'127.0.0.1');await once(free,'listening');const port=free.address().port;await new Promise(r=>free.close(r));
const url=`http://127.0.0.1:${port}/`, srv=spawn('python3',['-m','http.server',String(port),'--bind','127.0.0.1','--directory','docs'],{stdio:'ignore'});
const browser=spawn(chrome,['--headless','--enable-unsafe-swiftshader','--remote-debugging-port=0','--user-data-dir='+tmp,'about:blank'],{stdio:'ignore'});
const sleep=n=>new Promise(r=>setTimeout(r,n));
async function until(fn,what){for(let i=0;i<240;i++){if(await fn())return;await sleep(125)}throw Error('timeout: '+what)}
let ws;
try {
  await until(()=>existsSync(join(tmp,'DevToolsActivePort')),'Chrome startup');
  const cp=readFileSync(join(tmp,'DevToolsActivePort'),'utf8').split('\n')[0];
  const tabs=await(await fetch(`http://127.0.0.1:${cp}/json`)).json();ws=new WebSocket(tabs.find(t=>t.type==='page').webSocketDebuggerUrl);await once(ws,'open');
  let id=0;const errors=[];ws.addEventListener('message',e=>{const m=JSON.parse(e.data);if(m.method==='Runtime.exceptionThrown')errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text)});
  const call=(method,params={})=>new Promise((res,rej)=>{const seq=++id;const fn=e=>{const m=JSON.parse(e.data);if(m.id!==seq)return;ws.removeEventListener('message',fn);m.error?rej(Error(m.error.message)):res(m.result)};ws.addEventListener('message',fn);ws.send(JSON.stringify({id:seq,method,params}))});
  const ev=async expression=>{const r=await call('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});if(r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);return r.result.value};
  const wait=expr=>until(()=>ev(expr),expr);
  const data=JSON.parse(readFileSync('docs/data/map.json')), migration=JSON.parse(readFileSync('docs/data/key-migration.json'));
  const old=Object.keys(migration).find(k=>k.startsWith('native_card_')), current=migration[old];assert(current);
  await call('Runtime.enable');await call('Page.addScriptToEvaluateOnNewDocument',{source:`if(location.origin===${JSON.stringify(url.slice(0,-1))} && !localStorage.getItem('gta6map.state.v1'))localStorage.setItem('gta6map.state.v1',JSON.stringify({collected:{${JSON.stringify(old)}:1}}))`});
  await call('Page.navigate',{url:url+'#loc='+old});await wait('!!document.querySelector(".pop h3")');
  assert.match(await ev(`document.querySelector('[data-act=collect]').textContent`),/已收集/);
  await ev(`document.querySelector('[data-act=next]').click()`);await wait('!!document.querySelector(".pop h3")');
  await ev(`document.querySelector('[data-act=near]').click()`);await ev(`document.querySelector('[data-act=route]').click()`);assert.equal(await ev(`document.querySelector('#clear-trip').hidden`),false);
  await ev(`document.querySelector('#clear-trip').click();document.querySelector('[data-act=collect]').click();document.querySelector('#undo-last').click()`);
  const vehicleGroups = data.sections.find(s=>s.title==='特殊载具').groups;
  const merged = ['native_vehicle_cars_super','native_vehicle_cars_hyper'].flatMap(key=>vehicleGroups.find(g=>g.key===key).cats);
  const menu = await ev(`(()=>{const groups=[...document.querySelectorAll('.group')], find=name=>groups.find(g=>g.querySelector('.group-head .name').textContent===name);const g=find('汽车 - 超级跑车'), cb=g.querySelector('input');cb.click();const allOn=[...g.querySelectorAll('.cat input')].every(e=>e.checked);cb.click();return {hyper:!!find('汽车 - 超跑'),sport:!!find('汽车 - 跑车'),names:[...g.querySelectorAll('.cat .name')].map(n=>n.textContent),allOn,allOff:[...g.querySelectorAll('.cat input')].every(e=>!e.checked)}})()`);
  assert.deepEqual(menu,{hyper:false,sport:true,names:merged.map(i=>data.cats[i].name),allOn:true,allOff:true});
  assert.equal(await ev(`document.querySelector('#sections .cat .name').textContent`),'九幺九卡');
  await wait(`!!document.querySelector('#offline-tier').onchange`);
  await ev(`document.querySelector('#offline-tier').value='base';document.querySelector('#offline-tier').onchange()`);
  await ev(`document.querySelector('#offline-btn').click()`);await wait(`document.querySelector('#offline-status').textContent.includes('已全部下载')`);
  await wait('!!navigator.serviceWorker.controller');await call('Network.enable');await call('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0});
  const oldPage=await ev('performance.timeOrigin');
  await call('Page.reload');await wait(`performance.timeOrigin !== ${oldPage} && !!document.querySelector('.pop h3')`);
  const pack=JSON.parse(readFileSync('docs/data/offline-pack.json'));const tile=pack.bundles.find(b=>b.tier==='base').entries[0][0];assert(await ev(`fetch(${JSON.stringify(tile)}).then(r=>r.ok)`));
  assert.equal(await ev(`document.querySelectorAll('#sections .cat').length`),data.cats.length);assert.deepEqual(errors,[]);console.log('PASS: legacy progress + link, card navigation, route, undo, offline reload and tile');
} finally {ws?.close();const ended=once(browser,'exit');browser.kill();srv.kill();await ended;rmSync(tmp,{recursive:true,force:true,maxRetries:3});}
