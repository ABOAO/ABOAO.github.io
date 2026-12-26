const assert = require("node:assert/strict");
const vm = require("node:vm");
const {createHash,webcrypto} = require("node:crypto");
const fs = require("node:fs");
const worker = process.env.TEST_WORKER || fs.readFileSync(require("node:path").resolve(__dirname, "../service-worker.js"), "utf8");
const origin = "https://aboao.github.io";
const blob = text => createHash("sha1").update("blob " + Buffer.byteLength(text) + "\0").update(text).digest("hex");
const paths = Object.keys(JSON.parse(worker.match(/const ASSETS = (\{[\s\S]*?\});/)[1]));
const stores = new Map();
const key = u => typeof u === "string" ? u : u.url;
const caches = {
  async open(name) {
    if (!stores.has(name)) stores.set(name,new Map());
    const store = stores.get(name);
    return {
      put: async (u,r) => store.set(key(u),r.clone()),
      match: async u => store.get(key(u))?.clone()
    };
  },
  async keys(){ return [...stores.keys()]; },
  async delete(name){ return stores.delete(name); }
};
function release(version, failPath = null, stalePath = null) {
  const contents = Object.fromEntries(paths.map(p=>[p,version+":"+p]));
  const assets = Object.fromEntries(paths.map(p=>[p,blob(contents[p])]));
  const name = "aboao-site-v6-"+(version==="old"?"a":"b").repeat(16);
  const script = worker.replace(/const ASSETS = \{[\s\S]*?\};/,"const ASSETS = "+JSON.stringify(assets)+";").replace(/const CACHE_NAME = "[^"]+";/,'const CACHE_NAME = "'+name+'";');
  const events = {};
  let online = true, network = 0, claim = 0;
  vm.runInNewContext(script,{
    self:{location:{origin},addEventListener:(n,f)=>events[n]=f,clients:{claim:async()=>{claim++}},skipWaiting(){throw Error("must wait for old clients")}},
    URL, Response, TextEncoder, Uint8Array,crypto:webcrypto,caches,
    fetch:async u=>{
      network++;
      if(!online || new URL(u).pathname===failPath) throw Error("interrupted");
      const p=new URL(u).pathname;
      const r=new Response(p===stalePath?"stale":contents[p]);
      Object.defineProperty(r,"url",{value:u});
      return r;
    }
  });
  const lifecycle = async n => {let promise;events[n]({waitUntil:p=>promise=p});await promise;};
  const request = async (url,mode="navigate",method="GET")=> {
    let promise;events.fetch({request:{url:new URL(url,origin).href,mode,method},respondWith:p=>promise=p});
    return promise ? (await promise).text() : "BYPASS";
  };
  return {name,lifecycle,request,off:()=>online=false,calls:()=>network,claims:()=>claim};
}
(async()=>{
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
  // Missing local resource must not be hydrated from a different release.
  stores.get(next.name).delete(origin+"/index.html");
  assert.equal(await next.request("/"),"new:/offline.html");
  stores.get(next.name).delete(origin+"/cyber-fx.js");
  assert.equal(await next.request("/cyber-fx.js","cors"),"");
  assert.equal(next.calls(),paths.length);
  console.log("PASS: verified install, interrupted/stale update, old/new offline isolation, unrelated cache, fetch scope and eviction");
})().catch(e=>{console.error(e);process.exitCode=1});
