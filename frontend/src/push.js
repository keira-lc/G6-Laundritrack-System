// Web Push helper (shared by the customer site and the admin site).
// The browser asks the person for permission, the service worker (public/sw.js) shows notifications,
// and the API stores the subscription so it can push order updates even when the site is closed.

export function pushSupport() {
  if (typeof window === 'undefined') return 'unsupported';
  if (!window.isSecureContext) return 'insecure';
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return 'unsupported';
  return 'ok';
}

const toKey = b64 => {
  const pad = '='.repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from([...raw].map(c => c.charCodeAt(0)));
};

export async function registerWorker() {
  if (pushSupport() === 'unsupported' || !('serviceWorker' in navigator) || !window.isSecureContext) return null;
  try { return await navigator.serviceWorker.register('/sw.js'); } catch { return null; }
}

// 'unsupported' | 'insecure' | 'denied' | 'off' (can be turned on) | 'on'
export async function pushState() {
  const support = pushSupport();
  if (support !== 'ok') return support;
  if (Notification.permission === 'denied') return 'denied';
  if (Notification.permission !== 'granted') return 'off';
  try {
    const reg = await navigator.serviceWorker.getRegistration('/sw.js') || await registerWorker();
    const sub = reg && await reg.pushManager.getSubscription();
    return sub ? 'on' : 'off';
  } catch { return 'off'; }
}

async function post(url, token, body) {
  const response = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify(body) });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.message || 'Something went wrong.');
  return data;
}

// base: '/store/push' (customer) or '/push' (admin). Throws an Error with a message that can be shown to the person.
export async function enablePush(api, base, token) {
  const support = pushSupport();
  if (support === 'insecure') throw new Error('Browsers only allow notifications on HTTPS or localhost pages.');
  if (support === 'unsupported') throw new Error('This browser does not support push notifications.');
  const cfg = await fetch(`${api}/push/public-key`).then(r => r.json()).catch(() => null);
  if (!cfg || !cfg.enabled) throw new Error('Push notifications are not set up on the server yet. Run "npm install" in the backend folder and restart it.');
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') throw new Error(permission === 'denied' ? 'Notifications are blocked for this site. Tap the lock icon next to the web address, set Notifications to Allow, then try again.' : 'Notifications were not turned on.');
  const reg = await registerWorker();
  if (!reg) throw new Error('Could not start the notification service on this browser.');
  await navigator.serviceWorker.ready;
  const sub = await reg.pushManager.getSubscription() || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: toKey(cfg.publicKey) });
  await post(`${api}${base}/subscribe`, token, { subscription: sub.toJSON() });
  return 'on';
}

export async function disablePush(api, base, token) {
  const reg = await navigator.serviceWorker.getRegistration('/sw.js');
  const sub = reg && await reg.pushManager.getSubscription();
  if (sub) { await post(`${api}${base}/unsubscribe`, token, { endpoint: sub.endpoint }).catch(() => {}); await sub.unsubscribe(); }
  return 'off';
}

// If notifications are already allowed in this browser, make sure the signed-in account owns the subscription.
export async function syncPush(api, base, token) {
  if (pushSupport() !== 'ok' || Notification.permission !== 'granted') return;
  try {
    const reg = await navigator.serviceWorker.getRegistration('/sw.js');
    const sub = reg && await reg.pushManager.getSubscription();
    if (sub) await post(`${api}${base}/subscribe`, token, { subscription: sub.toJSON() });
  } catch { /* push is optional */ }
}

export const sendTestPush = (api, base, token) => post(`${api}${base}/test`, token, {});
