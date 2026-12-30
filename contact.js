(() => {
/* ---------- contact form: no receipt, no success ---------- */
const contact = document.querySelector('#contact-form');
if (!contact) return;
const button = contact.querySelector('button[type=submit]');
const status = contact.querySelector('#contact-status');
const controls = [...contact.querySelectorAll('input,textarea,button[type=submit]')];
let pending = false;
const configured = () => Boolean(contact.dataset.endpoint?.trim());
const online = () => navigator.onLine !== false;
const message = () => !configured() ? '尚未設定傳送服務，請勿輸入個人資料。內容不會送出。'
    : !online() ? '目前離線，無法送出。現有內容不會清除。'
    : '表單可嘗試送出；收到有效回執後才算確認收件。';
function setText(selector, text) {
  const element = document.querySelector(selector);
  if (element) element.textContent = text;
}
function syncAvailability(updateStatus = true) {
  const available = configured() && online();
  controls.forEach(el => el.disabled = !available || pending);
  const state = !configured() ? '未設定傳送服務' : !online() ? '離線' : '等待有效回執';
  setText('#contact-form-state', state);
  setText('#contact-channel', '● ' + state);
  setText('#contact-summary', !configured() ? '聯絡表單目前尚未開放。請勿輸入個人資料。'
    : !online() ? '目前離線，聯絡表單暫停使用。' : '表單已設定傳送服務，不保證收件或回覆時間。');
  if (updateStatus && !pending) status.textContent = message();
}
window.submitForm = async function(f) {
  if (f !== contact || pending) return;
  if (!configured() || !online()) { syncAvailability(); return; }
  if (button.disabled) return;
  const endpoint = contact.dataset.endpoint.trim();
  const payload = JSON.stringify(Object.fromEntries(new FormData(f)));
  pending = true;
  syncAvailability(false);
  f.setAttribute('aria-busy','true');
  status.textContent = '等待傳送確認…';
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(),10000);
  try {
    const response = await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:payload,signal:controller.signal,redirect:'error',credentials:'omit'});
    if (!response.ok) throw Error('HTTP');
    const receipt = await response.json();
    if (receipt.accepted!==true || typeof receipt.receiptId!=='string' || !receipt.receiptId.trim()) throw Error('invalid receipt');
    status.textContent = '傳送服務已確認收件。';
    f.reset();
  } catch(e) {
    status.textContent = '未取得收件確認，內容已保留。請確認後再試。';
  } finally {
    clearTimeout(timer);
    pending = false;
    f.removeAttribute('aria-busy');
    syncAvailability(false);
  }
};
window.addEventListener('online', () => syncAvailability());
window.addEventListener('offline', () => syncAvailability());
syncAvailability();
})();
