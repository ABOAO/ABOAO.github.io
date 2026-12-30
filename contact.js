(() => {
/* ---------- contact form: no receipt, no success ---------- */
window.submitForm=async function(f){
  var btn=f.querySelector('button[type=submit]');
  var status=f.querySelector('#contact-status');
  if(btn.disabled) return;
  var endpoint=f.dataset.endpoint;
  if(!endpoint){ status.textContent='尚未設定傳送服務，內容未送出。'; return; }
  btn.disabled=true;
  f.setAttribute('aria-busy','true');
  status.textContent='等待傳送確認…';
  var controller=new AbortController();
  var timer=setTimeout(function(){controller.abort();},10000);
  try{
    var response=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(Object.fromEntries(new FormData(f))),signal:controller.signal,redirect:'error',credentials:'omit'});
    if(!response.ok) throw Error('HTTP');
    var receipt=await response.json();
    if(receipt.accepted!==true || typeof receipt.receiptId!=='string' || !receipt.receiptId.trim()) throw Error('invalid receipt');
    status.textContent='傳送服務已確認收件。';
    f.reset();
  }catch(e){
    status.textContent='未取得收件確認，內容已保留。請確認後再試。';
  }finally{
    clearTimeout(timer);btn.disabled=false;f.removeAttribute('aria-busy');
  }
};
var contact=document.querySelector('#contact-form');
if(contact) contact.querySelectorAll('input,textarea,button[type=submit]').forEach(el=>el.disabled=false);

})();
