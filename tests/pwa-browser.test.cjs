"use strict";
// Isolated, local-origin Chromium smoke. No Pages deployment and no real user data.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const http = require("node:http");
const {execFileSync} = require("node:child_process");
const {createHash} = require("node:crypto");
const {chromium} = require("playwright");
const root = path.resolve(__dirname, "..");
const current = fs.readFileSync(path.join(root, "service-worker.js"));
const legacy = fs.readFileSync(path.join(root, "tests/fixtures/service-worker-v5.js"));
const oldIndex = execFileSync("git", ["show", "5c7c857d4f27e46a454657f9cf9c3bb652a9f473:index.html"], {cwd:root});
const blob = b=>createHash("sha1").update("blob "+b.length+"\0").update(b).digest("hex");
assert.equal(blob(legacy),"5941a90eba2e5c969c0fbcc03c3ee3d9c4b7147b");
assert.equal(blob(oldIndex),"08728a0e80420e3aff854c48bf06c15ff24735a9");
const assets = JSON.parse(current.toString().match(/const ASSETS = (\{[\s\S]*?\});/)[1]);
const version = current.toString().match(/const CACHE_NAME = "([^"]+)";/)[1];
const bytes = new Map(Object.entries(assets).map(([url,hash])=>{
  const content = fs.readFileSync(path.join(root,decodeURIComponent(url)));
  assert.equal(blob(content),hash,url);
  return [url,content];
}));
const types = {".html":"text/html; charset=utf-8",".js":"application/javascript; charset=utf-8",".css":"text/css; charset=utf-8",".json":"application/json",".svg":"image/svg+xml",".png":"image/png",".jpg":"image/jpeg",".ico":"image/x-icon"};
let phase="old", staleHits=0;
const server=http.createServer((request,response)=>{
  const pathname=new URL(request.url,"http://local.invalid").pathname;
  const key=pathname==="/" ? "/index.html" : pathname;
  if(request.method!=="GET") {response.writeHead(405).end();return;}
  let body;
  if(key==="/service-worker.js") body=phase==="old"?legacy:current;
  else if(key==="/index.html"&&phase==="old") body=oldIndex;
  else if(key==="/cyber-fx.js"&&phase==="stale") {body=Buffer.from("/* deliberately stale fixture bytes */"); staleHits++;}
  else body=bytes.get(key);
  if(!body){response.writeHead(404).end();return;}
  response.writeHead(200,{"Content-Type":types[path.extname(key)]||"application/octet-stream","Cache-Control":"no-store"});
  response.end(body);
});
async function settleUpdate(page) {
  return page.evaluate(async()=>{
    const registration=await navigator.serviceWorker.ready;
    let timeout;
    const result=new Promise((resolve,reject)=>{
      timeout=setTimeout(()=>reject(Error("No terminal update state")),30000);
      registration.addEventListener("updatefound",()=>{
        const worker=registration.installing;
        if(!worker){reject(Error("Missing installing worker"));return;}
        const check=()=>{if(["installed","activated","redundant"].includes(worker.state))resolve(worker.state);};
        worker.addEventListener("statechange",check);
        check();
      },{once:true});
    });
    // Some implementations reject update() when the install fails; require
    // independent observation of the worker's terminal state in either case.
    registration.update().catch(()=>{});
    try{return await result;}finally{clearTimeout(timeout);}
  });
}
async function state(page) {
  return page.evaluate(async()=>{
    const registration=await navigator.serviceWorker.ready;
    return {keys:await caches.keys(), waiting:registration.waiting?.state||null, controlled:!!navigator.serviceWorker.controller};
  });
}
async function seed(page) {
  await page.evaluate(async()=>{
    const cache=await caches.open("unrelated-game-cache");
    await cache.put("/dummy-game",new Response("dummy-game-bytes"));
    localStorage.setItem("dummy-save","local-save");
    await new Promise((resolve,reject)=>{
      const req=indexedDB.open("pwa-test-save",1);
      req.onupgradeneeded=()=>req.result.createObjectStore("save");
      req.onerror=()=>reject(req.error);
      req.onsuccess=()=>{
        const db=req.result, tx=db.transaction("save","readwrite");
        tx.objectStore("save").put("indexed-save","slot1");
        tx.oncomplete=()=>{db.close();resolve();};
        tx.onerror=()=>reject(tx.error);
      };
    });
  });
}
async function verifySave(page) {
  assert.deepEqual(await page.evaluate(async()=>{
    const cache=(await caches.keys()).includes("unrelated-game-cache") ? await caches.open("unrelated-game-cache") : null;
    const idb=await new Promise((resolve,reject)=>{
      const req=indexedDB.open("pwa-test-save");
      req.onerror=()=>reject(req.error);
      req.onupgradeneeded=()=>{req.transaction.abort();reject(Error("Dummy database was deleted"));};
      req.onsuccess=()=>{
        const db=req.result, tx=db.transaction("save","readonly"), get=tx.objectStore("save").get("slot1");
        get.onsuccess=()=>resolve(get.result); get.onerror=()=>reject(get.error); tx.oncomplete=()=>db.close();
      };
    });
    return {cache:await (await cache?.match("/dummy-game"))?.text(),local:localStorage.getItem("dummy-save"),idb};
  }),{cache:"dummy-game-bytes",local:"local-save",idb:"indexed-save"});
}
(async()=>{
  let browser;
  await new Promise((resolve,reject)=>{server.once("error",reject);server.listen(0,"127.0.0.1",resolve);});
  const origin="http://127.0.0.1:"+server.address().port;
  try {
    // Block all external DNS and page-owned requests. The worker's real
    // release requests load from our actual loopback server, not route stubs.
    browser=await chromium.launch({headless:true,args:["--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1","--disable-background-networking"]});
    const ctx=await browser.newContext({serviceWorkers:"allow"});
    await ctx.route("**/*",route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
    const a=await ctx.newPage(), b=await ctx.newPage();
    await a.goto(origin+"/",{waitUntil:"domcontentloaded"});
    await a.waitForFunction(()=>!!navigator.serviceWorker.controller,{},{timeout:30000});
    assert((await state(a)).keys.includes("aboao-site-v5"));
    await b.goto(origin+"/",{waitUntil:"domcontentloaded"});
    await b.waitForFunction(()=>!!navigator.serviceWorker.controller,{},{timeout:30000});
    await seed(a);
    await verifySave(b);
    phase="stale";
    assert.equal(await settleUpdate(a),"redundant");
    assert(staleHits>0,"stale asset served from loopback");
    let s=await state(a);
    assert(s.controlled&&s.keys.includes("aboao-site-v5")&&!s.keys.includes(version)&&!s.waiting);
    await verifySave(a);
    console.log("PASS: failed exact-v5 to candidate install retained old cache and dummy saves");
    phase="new";
    assert.equal(await settleUpdate(a),"installed");
    await a.waitForFunction(async()=> (await navigator.serviceWorker.ready).waiting?.state==="installed");
    assert((await state(a)).keys.includes("aboao-site-v5"));
    assert((await state(b)).keys.includes("aboao-site-v5"));
    assert((await state(a)).keys.includes(version));
    await verifySave(a);
    // Natural lifecycle only: closing both controlled tabs, not skipWaiting.
    await a.close(); await b.close();
    // Give the waiting worker a bounded chance to activate before another
    // controlled document can prolong the old worker's lifetime.
    let activated=false;
    const deadline=Date.now()+30000;
    while(Date.now()<deadline&&!activated){
      for(const worker of ctx.serviceWorkers()) {
        try {activated=await worker.evaluate(async()=>self.registration.active?.state==="activated" && !(await caches.keys()).includes("aboao-site-v5"));} catch {}
        if(activated) break;
      }
      if(!activated) await new Promise(resolve=>setTimeout(resolve,100));
    }
    assert(activated,"candidate did not naturally activate after both tabs closed");
    const c=await ctx.newPage();
    await c.goto(origin+"/",{waitUntil:"domcontentloaded"});
    await c.waitForFunction(async()=>!!navigator.serviceWorker.controller && (await caches.keys()).some(k=>k.startsWith("aboao-site-v6-")) && !(await caches.keys()).includes("aboao-site-v5"),{},{timeout:30000});
    await verifySave(c);
    await ctx.setOffline(true);
    await c.reload({waitUntil:"domcontentloaded"});
    const link=c.locator('a.note[href="/articles/puzzle-love.html"]');
    assert.equal(await link.getAttribute("href"),"/articles/puzzle-love.html");
    await link.click();
    await c.waitForURL(origin+"/articles/puzzle-love.html");
    assert.match(await c.locator("article h1").textContent(),/為什麼我喜歡解謎/);
    assert.match(await c.locator("article").textContent(),/產品經理/);
    await verifySave(c);
    await c.locator('a[href="../index.html"]').click();
    await c.waitForURL(origin+"/index.html");
    await verifySave(c);
    console.log("PASS: natural two-tab update, offline real home→article→home navigation and restored dummy state");
    await ctx.close();
  } finally {
    if(browser) await browser.close();
    await new Promise(resolve=>server.close(resolve));
  }
})().catch(e=>{console.error(e);process.exitCode=1;});
