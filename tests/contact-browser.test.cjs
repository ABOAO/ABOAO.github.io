// Requires Playwright + Chromium. Uses disposable loopback and synthetic receipts only.
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),http=require('node:http');
const {execFileSync}=require('node:child_process');
const {chromium}=require('playwright');
const prev='20d77ab201f4265e5f16dee0aaa5d3cf9a7d217c';
test('fresh, offline and returning updated form; synthetic receipt and failure',async()=>{
  let old=false,configured=false,receipt=false,posts=0,payload;
  const types={'.html':'text/html','.js':'application/javascript','.css':'text/css','.json':'application/json','.svg':'image/svg+xml'};
  const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_EXECUTABLE_PATH || undefined,args:['--no-sandbox']});
  const server=http.createServer(async(req,res)=>{
    const url=new URL(req.url,'http://localhost');
    if(req.method==='POST'){
      if(url.pathname!=='/synthetic'){res.writeHead(404).end();return;}
      posts++;let body='';for await (const chunk of req) body+=chunk;payload=JSON.parse(body);
      res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify(receipt?{accepted:true,receiptId:'synthetic'}:{accepted:true}));return;
    }
    let file=decodeURIComponent(url.pathname).replace(/^\//,'')||'index.html';
    if(file.includes('..')){res.writeHead(400).end();return;}
    try{
      let body=old&&['index.html','contact.js','service-worker.js'].includes(file)?execFileSync('git',['show',prev+':'+file]):fs.readFileSync(file);
      if(configured&&file==='index.html')body=body.toString().replace('id="contact-form"','id="contact-form" data-endpoint="/synthetic"');
      res.writeHead(200,{'Content-Type':types[path.extname(file)]||'application/octet-stream','Cache-Control':'no-store'}).end(body);
    }catch{res.writeHead(404).end();}
  });
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const base='http://127.0.0.1:'+server.address().port;
  const contexts=[];
  try{
    async function page(){const context=await browser.newContext();contexts.push(context);await context.route(/^https:\/\//,route=>route.abort());return [context,await context.newPage()];}
    async function disabled(p){await p.waitForFunction(()=>[...document.querySelectorAll('#contact-form input,#contact-form textarea,#contact-form button')].every(el=>el.disabled));assert.match(await p.locator('#contact-summary').textContent(),/尚未開放/);assert.doesNotMatch(await p.locator('#contact').innerText(),/72h|channel secured|e2ee/);}
    async function controlled(p,cache){await p.waitForFunction(async cache=>!!navigator.serviceWorker.controller&&(await caches.keys()).includes(cache),cache);}
    let [ctx,p]=await page();await p.goto(base);await disabled(p);await controlled(p,'aboao-site-v7');
    await ctx.setOffline(true);const offlinePage=await ctx.newPage();await offlinePage.goto(base+'/');await disabled(offlinePage);assert.equal(posts,0);
    await ctx.close();
    old=true;[ctx,p]=await page();await p.goto(base);await controlled(p,'aboao-site-v6');assert.equal(await p.locator('#contact-name').isEnabled(),true);
    old=false;await p.reload();await disabled(p);await p.evaluate(async()=>{const r=await navigator.serviceWorker.getRegistration();await r.update();});await controlled(p,'aboao-site-v7');
    await ctx.setOffline(true);const returningOffline=await ctx.newPage();await returningOffline.goto(base+'/');await disabled(returningOffline);assert.equal(posts,0);await ctx.close();
    configured=true;[ctx,p]=await page();await p.goto(base);await p.locator('#contact-message').fill('synthetic content only');
    await p.locator('#contact-form button').click();await p.waitForFunction(()=>document.querySelector('#contact-status').textContent.includes('內容已保留'));assert.equal(await p.locator('#contact-message').inputValue(),'synthetic content only');
    await ctx.setOffline(true);await p.waitForFunction(()=>document.querySelector('#contact-message').disabled);assert.equal(await p.locator('#contact-message').inputValue(),'synthetic content only');await ctx.setOffline(false);
    receipt=true;await p.locator('#contact-form button').click();await p.waitForFunction(()=>document.querySelector('#contact-status').textContent.includes('確認收件'));
    assert.equal(await p.locator('#contact-message').inputValue(),'');assert.equal(posts,2);assert.equal(payload.message,'synthetic content only');
  }finally{await browser.close();await new Promise(r=>server.close(r));}
});
