const assert = require("node:assert/strict");
const vm = require("node:vm");
const {createHash,webcrypto} = require("node:crypto");
const fs = require("node:fs");
const worker = process.env.TEST_WORKER || fs.readFileSync(require("node:path").resolve(__dirname, "../service-worker.js"), "utf8");
const legacy = process.env.TEST_LEGACY_WORKER || fs.readFileSync(require("node:path").resolve(__dirname, "./fixtures/service-worker-v5.js"), "utf8");
const origin = "https://aboao.github.io";
const blob = text => createHash("sha1").update("blob " + Buffer.byteLength(text) + "\0").update(text).digest("hex");
assert.equal(blob(legacy), "5941a90eba2e5c969c0fbcc03c3ee3d9c4b7147b", "legacy fixture must match pinned main v5 blob");
const paths = Object.keys(JSON.parse(worker.match(/const ASSETS = (\{[\s\S]*?\});/)[1]));
const stores = new Map();
const key = u => new URL(typeof u === "string" ? u : u.url, origin).href;
const caches = {
  async open(name) {
    if (!stores.has(name)) stores.set(name,new Map());
    const store = stores.get(name);
    return {
      put: async (u,r) => store.set(key(u),r.clone()),
      match: async u => store.get(key(u))?.clone(),
      addAll: async urls => { for (const u of urls) store.set(key(u),new Response("legacy:"+new URL(u,origin).pathname)); }
    };
  },
  async keys(){ return [...stores.keys()]; },
  async match(u){ for(const store of stores.values()){const response=store.get(key(u));if(response)return response.clone()} },
  async delete(name){ return stores.delete(name); }
};
function release(version, failPath = null, stalePath = null, cacheName = null) {
  const contents = Object.fromEntries(paths.map(p=>[p,version+":"+p]));
  const assets = Object.fromEntries(paths.map(p=>[p,blob(contents[p])]));
  const name = cacheName || "aboao-site-v6-"+(version==="old"?"a":"b").repeat(16);
  const script = worker.replace(/const ASSETS = \{[\s\S]*?\};/,"const ASSETS = "+JSON.stringify(assets)+";").replace(/const CACHE_NAME = "[^"]+";/,'const CACHE_NAME = "'+name+'";');
  const events = {};
  let online = true, network = 0, claim = 0, wrongUrl = null, wrongStatus = null;
  vm.runInNewContext(script,{
    self:{location:{origin},addEventListener:(n,f)=>events[n]=f,clients:{claim:async()=>{claim++}},skipWaiting(){throw Error("must wait for old clients")}},
    URL, Response, TextEncoder, Uint8Array,crypto:webcrypto,caches,
    fetch:async (u,options)=>{
      network++;
      if(!online || new URL(u).pathname===failPath) throw Error("interrupted");
      const p=new URL(u).pathname;
      assert.deepEqual(options?.cache,"reload");
      assert.deepEqual(options?.redirect,"error");
      const r=new Response(p===stalePath?"stale":contents[p],{status:p===wrongStatus?503:200});
      Object.defineProperty(r,"url",{value:p===wrongUrl?origin+"/other-project/":u});
      return r;
    }
  });
  const lifecycle = async n => {let promise;events[n]({waitUntil:p=>promise=p});await promise;};
  const request = async (url,mode="navigate",method="GET")=> {
    let promise;events.fetch({request:{url:new URL(url,origin).href,mode,method},respondWith:p=>promise=p});
    return promise ? (await promise).text() : "BYPASS";
  };
  return {name,lifecycle,request,off:()=>online=false,on:()=>online=true,stale:path=>stalePath=path,wrongUrl:path=>wrongUrl=path,wrongStatus:path=>wrongStatus=path,calls:()=>network,claims:()=>claim};
}
function legacyRelease() {
  const events={};
  let skipped=false,claimed=false;
  vm.runInNewContext(legacy,{
    self:{addEventListener:(n,f)=>events[n]=f,skipWaiting:async()=>{skipped=true},clients:{claim:async()=>{claimed=true}}},
    URL,Response,caches,fetch:async()=>{throw Error("offline")}
  });
  const lifecycle=async n=>{let promise;events[n]({waitUntil:p=>promise=p});await promise};
  const request=async (url, mode="navigate")=>{let promise;events.fetch({request:{url:key(url),method:"GET",mode},respondWith:p=>promise=p});return (await promise).text()};
  return {lifecycle,request,skipped:()=>skipped,claimed:()=>claimed};
}
(async()=>{
  // Exact v5 fixture from pinned main: it requests skipWaiting and broadly
  // deletes caches on its activation. Seed unrelated data AFTER v5 activation.
  const v5=legacyRelease();
  await v5.lifecycle("install");await v5.lifecycle("activate");
  assert(v5.skipped()&&v5.claimed());
  const migrationUnrelated=await caches.open("unrelated-game-cache");
  await migrationUnrelated.put(origin+"/game",new Response("dummy game state"));
  const oldSnapshot=await v5.request("/");
  assert.equal(oldSnapshot,"legacy:/");
  const failedMigration=release("new","/cyber-fx.js");
  await assert.rejects(failedMigration.lifecycle("install"));
  assert(stores.has("aboao-site-v5")&&!stores.has(failedMigration.name));
  assert.equal(await v5.request("/"),oldSnapshot);
  assert.equal(await (await migrationUnrelated.match(origin+"/game")).text(),"dummy game state");
  const migrated=release("new");
  await migrated.lifecycle("install");
  assert(stores.has("aboao-site-v5"));assert.equal(migrated.claims(),0);
  await migrated.lifecycle("activate");migrated.off();
  assert(!stores.has("aboao-site-v5"));assert.equal(await migrated.request("/"),"new:/index.html");
  assert.equal(await (await migrationUnrelated.match(origin+"/game")).text(),"dummy game state");
  console.log("PASS: exact v5 fixture migration (VM lifecycle calls, not browser waiting or v5 online coherence)");
  stores.clear();

  const unrelated=await caches.open("unrelated-game-cache");
  await unrelated.put(origin+"/index.html",new Response("unrelated"));
  const old=release("old");
  await old.lifecycle("install");await old.lifecycle("activate");old.off();
  assert.equal(await old.request("/"),"old:/index.html");
  assert.equal(await old.request("/cyber-fx.js","cors"),"old:/cyber-fx.js");
  const broken=release("new","/cyber-fx.js");
  await assert.rejects(broken.lifecycle("install"));
  assert(!stores.has(broken.name));assert(stores.has(old.name));
  assert.equal(await old.request("/"),"old:/index.html");
  const stale=release("new",null,"/cyber-fx.js");
  await assert.rejects(stale.lifecycle("install"),/inconsistent/);
  assert(!stores.has(stale.name));assert(stores.has(old.name));
  const next=release("new");
  await next.lifecycle("install");
  assert(stores.has(old.name));assert.equal(next.claims(),0);
  assert.equal(await old.request("/?utm_source=test"),"old:/index.html");
  assert.equal(await old.request("/cyber-fx.js","cors"),"old:/cyber-fx.js");
  await next.lifecycle("activate");next.off();
  assert(!stores.has(old.name));assert(stores.has("unrelated-game-cache"));
  assert.equal(await (await unrelated.match(origin+"/index.html")).text(),"unrelated");
  assert.equal(await next.request("/"),"new:/index.html");
  assert.equal(await next.request("/articles/puzzle-love.html"),"new:/articles/puzzle-love.html");
  assert.equal(await next.request("/cyber-fx.js","cors"),"new:/cyber-fx.js");
  assert.equal(await next.request("/other-project/"),"BYPASS");
  assert.equal(await next.request("https://example.test/script.js","cors"),"BYPASS");
  assert.equal(await next.request("/index.html","navigate","POST"),"BYPASS");
  assert.equal(next.calls(),paths.length);
  // Same release name reinstall must not delete or overwrite active bytes.
  const reinstall=release("new","/cyber-fx.js",null,next.name);
  await reinstall.lifecycle("install");
  assert.equal(reinstall.calls(),0);
  assert.equal(await next.request("/cyber-fx.js","cors"),"new:/cyber-fx.js");
  const conflicting=release("old",null,null,next.name);
  await assert.rejects(conflicting.lifecycle("install"),/Existing release cache/);
  assert(stores.has(next.name));
  assert.equal(await next.request("/cyber-fx.js","cors"),"new:/cyber-fx.js");
  stores.get(next.name).delete(origin+"/cyber-fx.js");
  await assert.rejects(reinstall.lifecycle("install"),/Existing release cache/);
  assert(stores.has(next.name));
  assert.equal(await next.request("/offline.html","cors"),"new:/offline.html");

  // Missing local entries recover only exact current release bytes.
  stores.get(next.name).delete(origin+"/index.html");
  assert.equal(await next.request("/"),"new:/offline.html");
  stores.get(next.name).delete(origin+"/cyber-fx.js");
  assert.equal(await next.request("/cyber-fx.js","cors"),"");
  assert.equal(next.calls(),paths.length+2);
  next.on();
  next.stale("/index.html");
  assert.equal(await next.request("/"),"new:/offline.html");
  assert(!stores.get(next.name).has(origin+"/index.html"));
  next.stale("/cyber-fx.js");
  assert.equal(await next.request("/cyber-fx.js","cors"),"");
  assert(!stores.get(next.name).has(origin+"/cyber-fx.js"));
  next.stale(null);
  next.wrongUrl("/cyber-fx.js");
  assert.equal(await next.request("/cyber-fx.js","cors"),"");
  assert(!stores.get(next.name).has(origin+"/cyber-fx.js"));
  next.wrongUrl(null);
  next.wrongStatus("/cyber-fx.js");
  assert.equal(await next.request("/cyber-fx.js","cors"),"");
  assert(!stores.get(next.name).has(origin+"/cyber-fx.js"));
  next.wrongStatus(null);
  assert.equal(await next.request("/cyber-fx.js","cors"),"new:/cyber-fx.js");
  assert.equal(await next.request("/"),"new:/index.html");
  next.off();
  assert.equal(await next.request("/cyber-fx.js","cors"),"new:/cyber-fx.js");
  assert.equal(await next.request("/"),"new:/index.html");
  assert.equal(await (await unrelated.match(origin+"/index.html")).text(),"unrelated");
  console.log("PASS: verified install, interrupted/stale update, v6/v6 offline isolation, unrelated cache, fetch scope, reinstall guard, exact-byte eviction recovery and wrong-byte/origin/status rejection");
})().catch(e=>{console.error(e);process.exitCode=1});
