const test=require('node:test'),assert=require('node:assert/strict');
const vm=require('node:vm'),fs=require('node:fs');
const source=fs.readFileSync('contact.js','utf8');
function fixture(endpoint,fetch,online=true){
  let resets=0;
  const controls=Array.from({length:6},()=>({disabled:true})),button=controls[5],status={textContent:''};
  const form={dataset:{endpoint},querySelector:s=>s.includes('button')?button:status,querySelectorAll:()=>controls,setAttribute(){},removeAttribute(){},reset(){resets++}};
  const handlers={},navigator={onLine:online};
  const c={window:{addEventListener:(name,fn)=>handlers[name]=fn},navigator,document:{querySelector:s=>s==='#contact-form'?form:null},fetch,AbortController,FormData:class{*[Symbol.iterator](){yield ['message','synthetic'];}},setTimeout,clearTimeout};
  vm.runInNewContext(source,c);
  return {submit:()=>c.window.submitForm(form),button,controls,status,resets:()=>resets,network:v=>{navigator.onLine=v;handlers[v?'online':'offline']();}};
}
test('unconfigured disabled before entry, no request or reset',async()=>{const f=fixture('',()=>assert.fail('network'));assert.ok(f.controls.every(c=>c.disabled));await f.submit();assert.match(f.status.textContent,/請勿輸入/);assert.equal(f.resets(),0);f.network(false);f.network(true);assert.ok(f.controls.every(c=>c.disabled));});
test('configured offline is disabled, online restores input without reset',async()=>{const f=fixture('/synthetic',()=>assert.fail('network'),false);assert.ok(f.controls.every(c=>c.disabled));await f.submit();assert.equal(f.resets(),0);f.network(true);assert.ok(f.controls.every(c=>!c.disabled));});
test('throw and invalid receipt preserve fields',async()=>{for(const fetch of [async()=>{throw Error('offline')},async()=>({ok:false}),async()=>({ok:true,json:async()=>({accepted:true})}),async()=>({ok:true,json:async()=>({accepted:true,receiptId:' '})})]){const f=fixture('/synthetic',fetch);await f.submit();assert.match(f.status.textContent,/內容已保留/);assert.equal(f.resets(),0);assert.ok(f.controls.every(c=>!c.disabled))}});
test('double submit uses one request and resets only after accepted receipt',async()=>{let requests=0,resolve;const f=fixture('/synthetic',()=>{requests++;return new Promise(r=>resolve=r)});const pending=f.submit();assert.ok(f.controls.every(c=>c.disabled));await f.submit();assert.equal(requests,1);assert.equal(f.resets(),0);resolve({ok:true,json:async()=>({accepted:true,receiptId:'test-only'})});await pending;assert.equal(f.resets(),1);assert.match(f.status.textContent,/確認收件/);assert.ok(f.controls.every(c=>!c.disabled))});
test('static HTML fails safely before script and cache keys match',()=>{const html=fs.readFileSync('index.html','utf8'),worker=fs.readFileSync('service-worker.js','utf8');const section=html.split('<!-- CONTACT -->')[1].split('</section>')[0];assert.match(section,/聯絡表單目前尚未開放/);assert.doesNotMatch(section,/acknowledged within 72h|channel secured|e2ee|>online</);const controls=section.match(/<(?:input|textarea|button)\b[^>]*>/g);assert.equal(controls.length,6);assert.ok(controls.every(s=>/\bdisabled\b/.test(s)));const script=html.match(/<script src="(contact\.js[^"]*)"/)[1];assert.ok(worker.includes('"/'+script+'"'));});
