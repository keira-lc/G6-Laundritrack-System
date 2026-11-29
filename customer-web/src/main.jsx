import React, { useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './styles.css';
import ProductArt from './ProductArt.jsx';
import Icon from './Icon.jsx';
import { pushState, enablePush, disablePush, syncPush, registerWorker, sendTestPush } from './push.js';

const API = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';
const TOKEN_KEY = 'gardenCustomerToken';
const peso = n => '₱' + Number(n || 0).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const PENDING_KEY = 'gardenPendingPayment';
const unitWord = u => (u === 'kg' ? 'kg' : u === 'pack' ? 'pack' : 'pc');
const stepOf = u => (u === 'kg' ? 0.5 : 1);
const fmtNum = q => (Number(q) % 1 === 0 ? String(Number(q)) : Number(q).toFixed(1));
const qtyLabel = (q, u) => `${fmtNum(q)} ${unitWord(u)}`;
const priceLabel = (price, u) => `${peso(price)} / ${unitWord(u)}`;
const PAY_ICON = { gcash: 'wallet', maya: 'wallet', grabpay: 'wallet', card: 'card', cod: 'cash' };
const PAY_NAME = { gcash: 'GCash', maya: 'Maya', grabpay: 'GrabPay', card: 'Credit / debit card', cod: 'Pay at the store' };
const SHOP = { phone: '09123456789', address: 'Diversion Road, Ubaliw, Polangui, Albay' };
const MAX_BOOKING_DAYS = 60;
const r2 = n => Math.round(Number(n) * 100) / 100;
const isoToday = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); };
const addDaysIso = (iso, n) => { const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const fmtDate = iso => iso ? new Date(iso + 'T00:00:00').toLocaleDateString('en-PH', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }) : '';
const fmtShort = iso => new Date(iso + 'T00:00:00').toLocaleDateString('en-PH', { month: 'short', day: 'numeric' });
const fmtRange = (a, b) => a === b ? fmtShort(a) : `${fmtShort(a)} – ${fmtShort(b)}`;
const fmtPct = n => `${Number(n) % 1 === 0 ? Number(n) : Number(n).toFixed(1)}%`;
// Same rule as the server: the biggest promo whose dates include the visit date applies to per-kilo services.
const bestPromo = (promos, iso) => (iso ? promos.filter(p => iso >= p.startDate && iso <= p.endDate).sort((a, b) => b.pct - a.pct)[0] : null) || null;
const lineTotals = (item, promos) => {
  const gross = r2(item.price * item.quantity);
  const promo = item.unit === 'kg' ? bestPromo(promos, item.bookingDate) : null;
  return { gross, promo, net: r2(gross * (1 - (promo ? promo.pct : 0) / 100)) };
};
// Geolocation Web API messages. Each failure has its own text so the customer always knows what to do next.
const GEO_HELP = {
  denied: ['Location access is blocked', 'No problem: you can still order by typing your address below. To use your location, tap the lock icon next to the web address, set Location to Allow, then press the button again.'],
  timeout: ['Could not find you in time', 'Your device took too long to answer. Move near a window or turn on GPS, then try again, or type your address below.'],
  unavailable: ['Location is not available', 'Your device could not work out where you are. Turn on location services or type your address below.'],
  insecure: ['Location needs a secure page', 'Browsers only share location on HTTPS or localhost pages. Type your address below instead.'],
  unsupported: ['This browser cannot share location', 'Type your address below to continue.']
};
const osmLink = (lat, lng) => `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lng}#map=18/${lat}/${lng}`;
const phPhoneOk = v => /^(?:\+?63|0)9\d{9}$/.test(String(v || '').replace(/[\s\-()]/g, ''));

// Password box with a show/hide eye button.
function PasswordInput({ className = '', ...props }) {
  const [show, setShow] = useState(false);
  return <span className={`pw-field ${className}`}>
    <input {...props} type={show ? 'text' : 'password'}/>
    <button type="button" className="pw-toggle" onClick={() => setShow(v => !v)} aria-label={show ? 'Hide password' : 'Show password'} aria-pressed={show} title={show ? 'Hide password' : 'Show password'}><Icon name={show ? 'eyeoff' : 'eye'} size={19}/></button>
  </span>;
}

const PUSH_HELP = {
  insecure: ['Notifications need a secure page', 'Browsers only allow notifications on HTTPS or localhost pages.'],
  unsupported: ['This browser cannot show notifications', 'Try a recent version of Chrome, Edge, Firefox or Safari (on iPhone, add the site to your Home Screen first).'],
  denied: ['Notifications are blocked', 'Tap the lock icon next to the web address, set Notifications to Allow, then reload this page.']
};
const BOOKING_NOTE = {
  Pending: 'Bring your laundry to the shop on your visit date. We weigh it and you pay in cash there.',
  Processing: 'Your laundry is being washed, dried and folded.',
  'Picked-up': 'Your laundry was picked up. Thank you for choosing GARDEN Laundry Hub!',
  Delivered: 'Your laundry was delivered. Thank you!',
  Refunded: 'This appointment was refunded.'
};

// Turn web push notifications on or off for this browser. Each failure explains what to do next.
function NotifyCard({ status, busy, message, onEnable, onDisable, onTest, compact = false }) {
  const help = PUSH_HELP[status];
  return <section className={compact ? 'notify-card compact' : 'security-card notify-card'} aria-live="polite">
    <div className="security-icon" aria-hidden="true"><Icon name="bell" size={22}/></div>
    <div>
      <h2>{status === 'on' ? 'Order notifications are on' : 'Get notified about your laundry'}</h2>
      <p>{status === 'on' ? 'We will notify this device when your appointment or order is processing, picked up, delivered or refunded.' : 'Allow notifications and we will tell you the moment your laundry or order moves to the next step, even when this page is closed.'}</p>
      {help && <div className="geo-help" role="status"><Icon name="alert" size={16}/><div><b>{help[0]}</b><small>{help[1]}</small></div></div>}
      {message && <p className="form-error" role="alert">{message}</p>}
      <div className="notify-actions">
        {(status === 'off') && <button className="button primary" disabled={busy} onClick={onEnable}>{busy ? 'Please wait…' : 'Turn on notifications'}</button>}
        {status === 'on' && <><button className="button secondary" disabled={busy} onClick={onTest}>Send a test</button><button className="text-button" disabled={busy} onClick={onDisable}>Turn off</button></>}
      </div>
    </div>
  </section>;
}

// Appointment form: Wash & Fold is booked by date. There is no cart, no checkout and no payment.
function BookingSheet({ booking, user, busy, error, onClose, onConfirm }) {
  const [phone, setPhone] = useState(user?.phone || '');
  const { product, variant, date } = booking;
  const promo = booking.promo;
  return <div className="sheet-backdrop" role="presentation" onClick={onClose}>
    <form className="sheet" role="dialog" aria-modal="true" aria-labelledby="sheet-title" onClick={e => e.stopPropagation()} onSubmit={e => { e.preventDefault(); onConfirm(phone); }}>
      <span className="eyebrow">APPOINTMENT</span>
      <h2 id="sheet-title">Confirm your booking</h2>
      <div className="sheet-summary">
        <div><small>Service</small><b>{product.name.replace('Wash & Fold', 'Wash & Dry')}{extraVariant(product.name, variant)}</b></div>
        <div><small>Visit date</small><b>{fmtDate(date)}</b></div>
        <div><small>Rate</small><b>{priceLabel(product.price, product.unit)}</b></div>
        {promo && <div><small>Promo</small><b>{promo.title} · {fmtPct(promo.pct)} off</b></div>}
      </div>
      <p className="sheet-note"><Icon name="check" size={15}/> No payment now. Bring your laundry on your visit date; we weigh it and you pay in cash at the shop.</p>
      <label>Mobile number (Philippines)<input type="tel" inputMode="tel" autoComplete="tel" value={phone} onChange={e => setPhone(e.target.value)} required placeholder="09XX XXX XXXX"/></label>
      {error && <p className="form-error" role="alert">{error}</p>}
      <button className="button primary full btn-icon" disabled={busy}><Icon name="calendar" size={17}/>{busy ? 'Booking…' : 'Confirm appointment'}</button>
      <button type="button" className="button secondary full" onClick={onClose} disabled={busy}>Cancel</button>
    </form>
  </div>;
}

// The Wash & Fold variants are named like the service itself (Regular / Express), so only show a variant that adds information.
const extraVariant = (name, variant) => variant && !String(name).toLowerCase().includes(String(variant).toLowerCase()) ? ` · ${variant}` : '';

function BookingCard({ o }) {
  const line = o.lines[0] || {};
  const cash = o.paymentStatus === 'Paid';
  return <article className="order-card booking-card">
    <div className="order-card-head"><div><small>APPOINTMENT</small><b>{o.orderNumber}</b></div><span className={`status-chip status-${String(o.status).toLowerCase()}`}>{o.status}</span></div>
    <div className="order-lines">
      <div><span>{String(line.name || 'Wash & Dry').replace('Wash & Fold', 'Wash & Dry')}{extraVariant(line.name, line.variant)}{line.bookingDate ? <em className="line-note"><Icon name="calendar" size={12}/> Visit {fmtDate(line.bookingDate)}</em> : null}{line.discountPct > 0 ? <em className="line-note promo-note"><Icon name="tag" size={12}/> {line.promoTitle || 'Promo'} · {fmtPct(line.discountPct)} off</em> : null}</span><b>{peso(line.unitPrice)} / kg</b></div>
      <small className="weigh-note">{BOOKING_NOTE[o.status] || BOOKING_NOTE.Pending}</small>
    </div>
    <div className="order-pay"><span className={`pay-chip pay-status-${cash ? 'paid' : String(o.paymentStatus).toLowerCase()}`}>{cash ? 'Cash received' : o.paymentStatus === 'Refunded' ? 'Refunded' : 'Pay at the shop'}</span></div>
    <div className="order-card-foot"><span>Booked {new Date(o.createdAt).toLocaleDateString('en-PH', { year: 'numeric', month: 'short', day: 'numeric' })}</span><b className="no-total">{cash ? 'Paid in cash' : 'No payment yet'}</b></div>
  </article>;
}

function App() {
  const [products, setProducts] = useState([]);
  const [categories, setCategories] = useState(['All']);
  const [category, setCategory] = useState('All');
  const [cart, setCart] = useState([]);
  const [page, setPage] = useState('Home');
  const [promos, setPromos] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [checkoutBusy, setCheckoutBusy] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [profileBusy, setProfileBusy] = useState(false);
  const [orderResult, setOrderResult] = useState(null);
  const [orders, setOrders] = useState([]);
  const [authMode, setAuthMode] = useState('signin');
  const [returnAfterAuth, setReturnAfterAuth] = useState('Profile');
  const [token, setToken] = useState(() => localStorage.getItem(TOKEN_KEY) || '');
  const [user, setUser] = useState(null);
  const [authForm, setAuthForm] = useState({ fullName: '', email: '', password: '' });
  const [customer, setCustomer] = useState({ fullName: '', email: '', phone: '', address: '' });
  const [profileForm, setProfileForm] = useState({ fullName: '', email: '', phone: '', address: '' });
  const [payConfig, setPayConfig] = useState({ mode: 'sandbox', methods: [] });
  const [payMethod, setPayMethod] = useState('gcash');
  const [payingOrder, setPayingOrder] = useState(null);
  const [payBusy, setPayBusy] = useState(false);
  const [geo, setGeo] = useState({ status: 'idle' });
  const [booking, setBooking] = useState(null);
  const [bookingBusy, setBookingBusy] = useState(false);
  const [bookingError, setBookingError] = useState('');
  const [pushStatus, setPushStatus] = useState('off');
  const [pushBusy, setPushBusy] = useState(false);
  const [pushMessage, setPushMessage] = useState('');

  const request = (url, options = {}, activeToken = token) => fetch(url, {
    ...options,
    headers: { ...(options.body ? { 'Content-Type': 'application/json' } : {}), ...(activeToken ? { Authorization: `Bearer ${activeToken}` } : {}), ...(options.headers || {}) }
  });

  const loadCatalog = async (silent = false) => {
    if (!silent) setLoading(true);
    setError('');
    try {
      const [pr, cr] = await Promise.all([fetch(`${API}/store/products`), fetch(`${API}/store/categories`)]);
      const pd = await pr.json(); const cd = await cr.json();
      if (!pr.ok) throw new Error(pd.message || 'Could not load products.');
      if (!cr.ok) throw new Error(cd.message || 'Could not load categories.');
      setProducts(pd); setCategories(['All', ...cd]);
    } catch (e) { setError(`${e.message} Check that the XAMPP MySQL service and backend API are running.`); }
    finally { setLoading(false); }
  };
  const refreshLive = () => {
    loadCatalog(true);
    const t = localStorage.getItem(TOKEN_KEY);
    if (t) loadOrders(t).catch(() => {});
    fetch(`${API}/store/promos`).then(r => r.json()).then(d => Array.isArray(d) && setPromos(d)).catch(() => {});
  };

  const loadProfile = async activeToken => {
    const response = await request(`${API}/store/auth/me`, {}, activeToken);
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || 'Could not load customer profile.');
    setUser(data); setCustomer({ fullName: data.fullName || '', email: data.email || '', phone: data.phone || '', address: data.address || '' });
    setProfileForm({ fullName: data.fullName || '', email: data.email || '', phone: data.phone || '', address: data.address || '' });
    return data;
  };

  const loadOrders = async activeToken => {
    const response = await request(`${API}/store/orders/mine`, {}, activeToken);
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || 'Could not load your orders.');
    setOrders(data);
  };

  useEffect(() => {
    loadCatalog();
    fetch(`${API}/store/payment-config`).then(r => r.json()).then(setPayConfig).catch(() => {});
    fetch(`${API}/store/promos`).then(r => r.json()).then(d => Array.isArray(d) && setPromos(d)).catch(() => {});
    const params = new URLSearchParams(window.location.search);
    const returned = params.get('payment'); const returnedOrder = params.get('order');
    if (returned) window.history.replaceState({}, '', window.location.pathname);
    if (token) loadProfile(token).then(() => loadOrders(token)).then(async () => {
      if (returned && returnedOrder) await handlePaymentReturn(returned, returnedOrder, token);
    }).catch(() => {
      localStorage.removeItem(TOKEN_KEY); setToken(''); setUser(null);
    });
    else if (returned) { setError('Please sign in to see the result of your payment.'); setReturnAfterAuth('Orders'); setPage('SignIn'); }
  }, []);

  // The customer came back from the payment page: ask the server (which asks the provider) what happened.
  const handlePaymentReturn = async (result, orderNumber, activeToken) => {
    if (result === 'cancelled') { setPage('Orders'); toast('Payment was cancelled. You can finish it any time with "Pay now".'); return; }
    const response = await request(`${API}/store/orders/${encodeURIComponent(orderNumber)}/payment-status`, {}, activeToken);
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || 'Could not check your payment.');
    setOrderResult({ orderNumber: data.orderNumber, total: data.total, paymentMethod: data.paymentMethod, paymentStatus: data.paymentStatus });
    setPage('Confirmation'); await loadOrders(activeToken);
  };

  // Pick up admin edits (prices, stock, promos) without a manual reload: every 20 seconds and when the tab is shown again.
  useEffect(() => {
    const timer = setInterval(() => { if (!document.hidden) refreshLive(); }, 20000);
    const onVisible = () => { if (!document.hidden) refreshLive(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', onVisible); };
  }, []);

  // Service worker + notification state; tapping a notification opens the Orders page.
  useEffect(() => {
    registerWorker().then(() => pushState()).then(setPushStatus);
    const openOrders = () => {
      const t = localStorage.getItem(TOKEN_KEY);
      if (t) { setPage('Orders'); loadOrders(t).catch(() => {}); } else { setReturnAfterAuth('Orders'); setPage('SignIn'); }
    };
    const wanted = new URLSearchParams(window.location.search).get('page');
    if (wanted === 'Orders') { window.history.replaceState({}, '', window.location.pathname); openOrders(); }
    const onMessage = e => { if (e.data && e.data.type === 'open-page') openOrders(); };
    navigator.serviceWorker?.addEventListener('message', onMessage);
    return () => navigator.serviceWorker?.removeEventListener('message', onMessage);
  }, []);
  useEffect(() => { if (token) syncPush(API, '/store/push', token); }, [token]);

  const turnOnPush = async () => {
    setPushBusy(true); setPushMessage('');
    try { setPushStatus(await enablePush(API, '/store/push', token)); toast('Notifications are on.'); }
    catch (e) { setPushMessage(e.message); setPushStatus(await pushState()); }
    finally { setPushBusy(false); }
  };
  const turnOffPush = async () => { setPushBusy(true); setPushMessage(''); try { setPushStatus(await disablePush(API, '/store/push', token)); } finally { setPushBusy(false); } };
  const testPush = async () => { setPushBusy(true); setPushMessage(''); try { await sendTestPush(API, '/store/push', token); toast('Test notification sent.'); } catch (e) { setPushMessage(e.message); } finally { setPushBusy(false); } };
  const notifyProps = { status: pushStatus, busy: pushBusy, message: pushMessage, onEnable: turnOnPush, onDisable: turnOffPush, onTest: testPush };

  const visibleProducts = useMemo(() => category === 'All' ? products : products.filter(p => p.category === category), [products, category]);
  const cartCount = cart.length;
  const total = r2(cart.reduce((s, i) => s + lineTotals(i, promos).net, 0));
  const grossTotal = r2(cart.reduce((s, i) => s + lineTotals(i, promos).gross, 0));
  const discountTotal = r2(grossTotal - total);
  const effectiveMethod = payMethod;

  const toast = message => { setNotice(message); window.setTimeout(() => setNotice(''), 2500); };
  const openAccountPage = destination => {
    if (!token || !user) { setReturnAfterAuth(destination); setAuthMode('signin'); setError(''); setPage('SignIn'); return; }
    setError(''); setPage(destination);
    if (destination === 'Orders') loadOrders(token).catch(e => setError(e.message));
    if (destination === 'Profile') loadProfile(token).catch(e => setError(e.message));
  };

  // Supplies go to the cart. Wash & Fold never does: it is booked as an appointment (see startBooking).
  const addToCart = (product, variant, qty) => {
    const key = `${product.id}:${variant || ''}`;
    const amount = Number(qty) || product.minQty || 1;
    setCart(current => {
      const found = current.find(i => i.key === key);
      if (found) return current.map(i => i.key === key ? { ...i, quantity: Math.min(i.quantity + amount, Math.min(i.stock, 99)) } : i);
      return [...current, { key, productId: product.id, name: product.name, price: product.price, stock: product.stock, unit: product.unit, minQty: product.minQty, imageKey: product.imageKey, alt: product.alt_text || product.name, variant: variant || '', quantity: Math.min(amount, product.stock) }];
    });
    toast(`${product.name} (${qtyLabel(amount, product.unit)}) added to cart.`);
  };
  const startBooking = (product, variant, date) => {
    if (!date) { toast('Pick the date you will visit the shop first.'); return; }
    setBookingError('');
    setBooking({ product, variant, date, promo: bestPromo(promos, date) });
    if (!token || !user) { setReturnAfterAuth('Shop'); setAuthMode('signin'); setError(''); setPage('SignIn'); toast('Sign in to confirm your appointment.'); }
  };
  const confirmBooking = async phone => {
    setBookingBusy(true); setBookingError('');
    try {
      if (!phPhoneOk(phone)) throw new Error('Enter a valid Philippine mobile number, for example 09171234567.');
      const response = await request(`${API}/store/bookings`, { method: 'POST', body: JSON.stringify({ productId: booking.product.id, bookingDate: booking.date, variant: booking.variant || undefined, phone }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || 'Your appointment could not be saved.');
      setBooking(null); setUser(u => ({ ...u, phone })); await loadOrders(token);
      setOrderResult(data); setPage('Confirmation');
    } catch (e) { setBookingError(e.message); }
    finally { setBookingBusy(false); }
  };
  const changeQuantity = (key, delta) => setCart(current => current.map(i => {
    if (i.key !== key) return i;
    const max = Math.min(i.stock, i.unit === 'kg' ? 50 : 99);
    const next = Math.round((i.quantity + delta * stepOf(i.unit)) * 10) / 10;
    return { ...i, quantity: Math.max(i.minQty || 1, Math.min(max, next)) };
  }));
  // Geolocation Web API: asks the browser for the customer's position (the browser shows its own permission prompt).
  const locateMe = () => {
    if (!('geolocation' in navigator)) { setGeo({ status: 'unsupported' }); return; }
    if (!window.isSecureContext) { setGeo({ status: 'insecure' }); return; }
    setGeo({ status: 'locating' });
    navigator.geolocation.getCurrentPosition(async pos => {
      const { latitude: lat, longitude: lng, accuracy } = pos.coords;
      setGeo({ status: 'ok', lat, lng, accuracy: Math.round(accuracy), filled: false });
      try {
        const response = await request(`${API}/store/geocode/reverse?lat=${lat}&lng=${lng}`);
        const data = await response.json();
        if (response.ok && data.address) { setCustomer(cur => ({ ...cur, address: data.address })); setGeo(g => g.status === 'ok' ? { ...g, filled: true } : g); }
      } catch { /* the address can always be typed */ }
    }, err => setGeo({ status: err.code === 1 ? 'denied' : err.code === 3 ? 'timeout' : 'unavailable' }),
    { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 });
  };
  const clearLocation = () => setGeo({ status: 'idle' });
  const removeItem = key => setCart(current => current.filter(i => i.key !== key));
  const updateCustomer = e => setCustomer({ ...customer, [e.target.name]: e.target.value });
  const updateAuthForm = e => setAuthForm({ ...authForm, [e.target.name]: e.target.value });
  const updateProfileForm = e => setProfileForm({ ...profileForm, [e.target.name]: e.target.value });

  const submitAuth = async e => {
    e.preventDefault(); setAuthBusy(true); setError('');
    try {
      const endpoint = authMode === 'signup' ? 'signup' : 'login';
      const response = await fetch(`${API}/store/auth/${endpoint}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(authMode === 'signup' ? authForm : { email: authForm.email, password: authForm.password })
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || 'Could not authenticate.');
      localStorage.setItem(TOKEN_KEY, data.token); setToken(data.token); setUser(data.user);
      const loaded = await loadProfile(data.token);
      await loadOrders(data.token).catch(() => setOrders([]));
      setAuthForm({ fullName: '', email: '', password: '' });
      setCustomer({ fullName: loaded.fullName || '', email: loaded.email || '', phone: loaded.phone || '', address: loaded.address || '' });
      setPage(returnAfterAuth); toast(authMode === 'signup' ? 'Your customer account has been created.' : 'Welcome back!');
    } catch (e2) { setError(e2.message); }
    finally { setAuthBusy(false); }
  };

  const saveProfile = async e => {
    e.preventDefault(); setProfileBusy(true); setError('');
    try {
      const response = await request(`${API}/store/auth/profile`, { method: 'PUT', body: JSON.stringify(profileForm) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || 'Could not save your profile.');
      setUser(data); setCustomer({ fullName: data.fullName, email: data.email, phone: data.phone || '', address: data.address || '' });
      setProfileForm({ fullName: data.fullName, email: data.email, phone: data.phone || '', address: data.address || '' });
      toast('Profile saved successfully.');
    } catch (e) { setError(e.message); }
    finally { setProfileBusy(false); }
  };

  const signOut = () => {
    localStorage.removeItem(TOKEN_KEY); setToken(''); setUser(null); setOrders([]);
    setCustomer({ fullName: '', email: '', phone: '', address: '' }); setPage('Shop'); toast('You have signed out.');
  };

  const startCheckout = () => {
    setError('');
    if (!cart.length) { setPage('Cart'); return; }
    if (!token || !user) { setReturnAfterAuth('Checkout'); setAuthMode('signin'); setPage('SignIn'); return; }
    setCustomer({ fullName: user.fullName || '', email: user.email || '', phone: user.phone || '', address: user.address || '' });
    setPage('Checkout');
  };

  const placeOrder = async e => {
    e.preventDefault(); setCheckoutBusy(true); setError('');
    try {
      if (!phPhoneOk(customer.phone)) throw new Error('Enter a valid Philippine mobile number, for example 09171234567.');
      if (effectiveMethod !== 'cod' && !String(customer.address || '').trim()) throw new Error('Please enter a delivery address, or choose to pay and pick up at the store.');
      const response = await request(`${API}/store/orders`, {
        method: 'POST', body: JSON.stringify({ phone: customer.phone, address: customer.address, paymentMethod: effectiveMethod, location: effectiveMethod !== 'cod' && geo.status === 'ok' ? { lat: geo.lat, lng: geo.lng, accuracy: geo.accuracy } : undefined, items: cart.map(i => ({ productId: i.productId, quantity: i.quantity, variant: i.variant })) })
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || 'Order could not be placed.');
      setCart([]); setGeo({ status: 'idle' }); await Promise.all([loadCatalog(), loadOrders(token)]);
      continueToPayment(data);
    } catch (e2) { setError(e2.message); }
    finally { setCheckoutBusy(false); }
  };

  // After an order exists: go to the provider's hosted page, the sandbox screen, or the confirmation page.
  const continueToPayment = data => {
    setOrderResult(data);
    if (data.checkoutUrl) { window.location.href = data.checkoutUrl; return; }
    if (data.sandbox) { setPayingOrder({ orderNumber: data.orderNumber, total: data.total, method: data.paymentMethod }); setPage('SandboxPay'); return; }
    setPage('Confirmation');
  };

  const payNow = async (order, method) => {
    setPayBusy(true); setError('');
    try {
      const response = await request(`${API}/store/orders/${encodeURIComponent(order.orderNumber)}/pay`, { method: 'POST', body: JSON.stringify({ paymentMethod: method || order.paymentMethod }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || 'Could not start the payment.');
      if (!data.online) { await loadOrders(token); toast('Payment method changed to cash on delivery.'); return; }
      continueToPayment({ ...data, orderNumber: order.orderNumber, total: order.total, paymentMethod: data.paymentMethod });
    } catch (e) { setError(e.message); toast(e.message); }
    finally { setPayBusy(false); }
  };

  const finishSandbox = async result => {
    setPayBusy(true); setError('');
    try {
      const response = await request(`${API}/store/orders/${encodeURIComponent(payingOrder.orderNumber)}/sandbox-pay`, { method: 'POST', body: JSON.stringify({ result }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || 'Test payment failed.');
      setOrderResult({ orderNumber: payingOrder.orderNumber, total: payingOrder.total, paymentMethod: payingOrder.method, paymentStatus: data.paymentStatus });
      setPayingOrder(null); setPage('Confirmation'); await loadOrders(token);
    } catch (e) { setError(e.message); }
    finally { setPayBusy(false); }
  };

  const pageTitle = { Home: 'Home', Shop: 'Shop', Cart: 'Cart', Checkout: 'Checkout', Orders: 'Orders', Profile: 'Profile', SignIn: 'Sign in', SignUp: 'Create account' };
  const navigateAuth = mode => { setAuthMode(mode); setError(''); setPage(mode === 'signup' ? 'SignUp' : 'SignIn'); };

  return <div className="mobile-shell">
    <header className="topbar">
      <button className="brand brand-button" onClick={() => setPage('Home')} aria-label="GARDEN Laundry Hub home"><span className="brand-mark logo-mark" aria-hidden="true"><img src="/logo.png" alt="" width="44" height="44"/></span><span><b>GARDEN Laundry Hub</b><small>Wash....Dry....and Fold</small></span></button>
      <div className="top-actions"><button className="account-shortcut" onClick={() => openAccountPage('Profile')} aria-label={user ? 'Open profile' : 'Sign in'}><Icon name="user" size={18}/><span>{user ? 'My account' : 'Sign in'}</span></button><button className="refresh" onClick={() => loadCatalog()} aria-label="Refresh product catalog" title="Refresh catalog"><Icon name="refresh" size={19}/></button></div>
    </header>
    <main className="page-content">
      {page === 'Home' && <Landing products={products} promos={promos} onBook={() => setPage('Shop')}/>}

      {page === 'Shop' && <>
        <PromoBanner promos={promos} onBook={() => document.getElementById('catalog')?.scrollIntoView({ behavior: 'smooth' })}/>
        <div className="section-heading" id="catalog"><div><span className="eyebrow">OUR CATALOG</span><h2>Book an appointment or shop supplies</h2></div><span className="result-count">{visibleProducts.length} items</span></div>
        <div className="category-strip" role="group" aria-label="Filter by category">{categories.map(c => <button key={c} className={category === c ? 'category active' : 'category'} onClick={() => setCategory(c)}>{c}</button>)}</div>
        {loading ? <div className="state-card">Loading live catalog…</div> : error && !products.length ? <div className="state-card error-state" role="alert"><b>Catalog unavailable</b><p>{error}</p><button className="button secondary" onClick={() => loadCatalog()}>Try again</button></div> : visibleProducts.length === 0 ? <div className="state-card">No in-stock items in this category right now.</div> : <div className="product-grid">{visibleProducts.map(p => <ProductCard key={p.id} product={p} promos={promos} onAdd={addToCart} onBook={startBooking}/>)}</div>}
      </>}

      {page === 'Cart' && <>
        <div className="page-title"><span className="eyebrow">YOUR SELECTION</span><h1>Cart</h1><p>Supplies only. Wash &amp; Dry is booked as an appointment from the Book tab, with no payment needed.</p></div>
        {cart.length === 0 ? <div className="state-card"><div className="empty-icon" aria-hidden="true"><ProductArt name="basket" size="72"/></div><h2>Your cart is empty</h2><p>Add supplies to get started, or book a Wash &amp; Dry appointment.</p><button className="button primary" onClick={() => setPage('Shop')}>Browse catalog</button></div> : <>
          <div className="cart-list">{cart.map(i => <article className="cart-item" key={i.key}>
            <div className="mini-art"><ProductArt name={i.imageKey} label={i.alt}/></div>
            <div className="cart-info">
              <b>{i.name}</b>
              <small>{i.variant ? `${i.variant} · ` : ''}{priceLabel(i.price, i.unit)}</small>
              <div className="quantity" role="group" aria-label={`Quantity of ${i.name}`}>
                <button onClick={() => changeQuantity(i.key, -1)} disabled={i.quantity <= (i.minQty || 1)} aria-label={`Decrease ${i.name}`}><Icon name="minus" size={16}/></button>
                <span aria-live="polite">{qtyLabel(i.quantity, i.unit)}</span>
                <button onClick={() => changeQuantity(i.key, 1)} disabled={i.quantity >= Math.min(i.stock, 99)} aria-label={`Increase ${i.name}`}><Icon name="plus" size={16}/></button>
              </div>
            </div>
            <div className="cart-side"><strong>{peso(lineTotals(i, promos).net)}</strong><button className="remove" onClick={() => removeItem(i.key)} aria-label={`Remove ${i.name}`} title="Remove"><Icon name="trash" size={17}/></button></div>
          </article>)}</div>
          <div className="summary-card">
            <div><span>Subtotal</span><b>{peso(total)}</b></div>
            <small>Final total is calculated and validated by the server. Pay online (GCash, Maya, GrabPay, card) or pay at the store.</small>
            <button className="button primary full btn-icon" onClick={startCheckout}><Icon name="lock" size={17}/> Continue to checkout</button>
            <p className="fine-print">Sign in is required so your orders are saved to your account.</p>
          </div>
        </>}
      </>}

      {(page === 'SignIn' || page === 'SignUp') && <section className="auth-wrap">
        <button className="back-link" onClick={() => setPage('Shop')}><Icon name="back" size={15}/> Back to shop</button>
        <div className="page-title"><span className="eyebrow">GARDEN CUSTOMER ACCOUNT</span><h1>{authMode === 'signup' ? 'Create your account' : 'Welcome back'}</h1><p>{authMode === 'signup' ? 'Save your details, track orders, and check out faster.' : 'Sign in to view your profile and order history.'}</p></div>
        <form className="checkout-form auth-form" onSubmit={submitAuth}>
          {authMode === 'signup' && <label>Full name<input name="fullName" autoComplete="name" value={authForm.fullName} onChange={updateAuthForm} required placeholder="Your full name"/></label>}
          <label>Email address<input name="email" type="email" autoComplete="email" value={authForm.email} onChange={updateAuthForm} required placeholder="you@example.com"/></label>
          <label>Password<PasswordInput name="password" autoComplete={authMode === 'signup' ? 'new-password' : 'current-password'} value={authForm.password} onChange={updateAuthForm} required minLength={authMode === 'signup' ? 8 : undefined} placeholder={authMode === 'signup' ? 'At least 8 characters' : 'Enter your password'}/></label>
          {authMode === 'signup' && <p className="field-help">Use at least 8 characters. Your password is stored as a secure hash by the server.</p>}
          {error && <p className="form-error" role="alert">{error}</p>}
          <button className="button primary full" disabled={authBusy}>{authBusy ? 'Please wait…' : authMode === 'signup' ? 'Create account' : 'Sign in'}</button>
        </form>
        <p className="auth-switch">{authMode === 'signup' ? 'Already have an account?' : 'New to GARDEN Laundry Hub?'} <button onClick={() => navigateAuth(authMode === 'signup' ? 'signin' : 'signup')}>{authMode === 'signup' ? 'Sign in' : 'Create an account'}</button></p>
      </section>}

      {page === 'Checkout' && <>
        <button className="back-link" onClick={() => setPage('Cart')}><Icon name="back" size={15}/> Back to cart</button><div className="page-title"><span className="eyebrow">SECURE ORDER DETAILS</span><h1>Checkout</h1><p>Confirm your delivery address before placing your order.</p></div>
        <div className="checkout-customer"><span className="avatar">{(user?.fullName || 'C').slice(0,1).toUpperCase()}</span><div><b>{user?.fullName}</b><small>{user?.email} · {user?.phone || 'Add a phone number in your profile'}</small></div><button className="text-button" onClick={() => openAccountPage('Profile')}>Edit profile</button></div>
        <div className="checkout-total"><span>{cartCount} item{cartCount === 1 ? '' : 's'} · Order total</span><b>{peso(total)}</b></div>
        {payConfig.mode === 'sandbox' && <p className="sandbox-banner"><Icon name="alert" size={16}/> Test mode: online payments are simulated. </p>}
        <form className="checkout-form" onSubmit={placeOrder}>
          <label>Mobile number (Philippines)<input name="phone" type="tel" autoComplete="tel" value={customer.phone} onChange={updateCustomer} required placeholder="09XX XXX XXXX" inputMode="tel"/></label>
          {effectiveMethod !== 'cod' && <div className={`geo-box geo-${geo.status}`} aria-live="polite">
            <button type="button" className="button secondary full btn-icon geo-button" onClick={locateMe} disabled={geo.status === 'locating'}><Icon name="pin" size={17}/>{geo.status === 'locating' ? 'Finding your location…' : geo.status === 'ok' ? 'Update my location' : 'Use my current location'}</button>
            {geo.status === 'ok' && <div className="geo-result"><Icon name="check" size={16}/><div><b>Location pinned</b><small>Accuracy about {geo.accuracy} m · {geo.lat.toFixed(5)}, {geo.lng.toFixed(5)}</small>{geo.filled ? <small>Address filled in below. Please add your house number or landmark.</small> : <small>Please type your full address below.</small>}<span className="geo-links"><a href={osmLink(geo.lat, geo.lng)} target="_blank" rel="noopener noreferrer">Check on map</a><button type="button" className="text-button" onClick={clearLocation}>Remove pin</button></span></div></div>}
            {GEO_HELP[geo.status] && <div className="geo-help" role="status"><Icon name="alert" size={16}/><div><b>{GEO_HELP[geo.status][0]}</b><small>{GEO_HELP[geo.status][1]}</small></div></div>}
            {geo.status === 'idle' && <small className="field-help geo-note">Optional. Your browser will ask for permission first, and your location is only saved with this order.</small>}
          </div>}
          <label>{effectiveMethod === 'cod' ? 'Address (optional, you will pick up at the store)' : 'Delivery address'}<input name="address" autoComplete="street-address" value={customer.address} onChange={updateCustomer} required={effectiveMethod !== 'cod'} placeholder="House, street, barangay, town"/></label>
          <fieldset className="pay-fieldset">
            <legend>Payment method</legend>
            <p className="field-help">Philippines only · all payments are in Philippine pesos (PHP).</p>
            {[['E-wallet', ['gcash', 'maya', 'grabpay']], ['Card', ['card']], ['Pay at the store', ['cod']]].map(([group, ids]) => <div className="pay-group" key={group}>
              <span className="pay-group-title">{group}</span>
              {ids.map(id => <label key={id} className={payMethod === id ? 'pay-option selected' : 'pay-option'}>
                <input type="radio" name="paymentMethod" value={id} checked={payMethod === id} onChange={() => setPayMethod(id)}/>
                <span className={`pay-badge pay-${id}`}><Icon name={PAY_ICON[id]} size={18}/></span>
                <span className="pay-text"><b>{PAY_NAME[id]}</b><small>{id === 'card' ? 'Visa or Mastercard, credit or debit' : id === 'cod' ? 'Pick up your order and pay in cash at GARDEN Laundry Hub' : `Pay with your ${PAY_NAME[id]} account`}</small></span>
                <span className="pay-check" aria-hidden="true">{payMethod === id && <Icon name="check" size={15}/>}</span>
              </label>)}
            </div>)}
            {payMethod !== 'cod' && <p className="secure-note"><Icon name="shield" size={15}/> You will finish paying on a secure payment page. We never see or store your card or wallet details.</p>}
          </fieldset>
          {error && <p className="form-error" role="alert">{error}</p>}
          <button className="button primary full btn-icon" disabled={checkoutBusy || cart.length === 0}>{checkoutBusy ? 'Placing order…' : effectiveMethod === 'cod' ? `Place order · pay at store · ${peso(total)}` : `Place order & pay · ${peso(total)}`}</button>
          <p className="fine-print">Your order appears as Pending in the GARDEN Laundry Hub admin dashboard. Stock is checked by the server when the order is saved.</p>
        </form>
      </>}

      {page === 'SandboxPay' && payingOrder && <section className="confirmation sandbox-pay">
        <span className="eyebrow">TEST PAYMENT · NO REAL MONEY</span>
        <h1>{PAY_NAME[payingOrder.method]}</h1>
        <p>This is a simulated payment screen. Add a PayMongo key to the backend to switch to real GCash, Maya, GrabPay and card payments.</p>
        <div className="order-number"><small>PAY TO GARDEN LAUNDRY HUB</small><b>{peso(payingOrder.total)}</b><span className="pending-chip">Order {payingOrder.orderNumber}</span></div>
        {error && <p className="form-error" role="alert">{error}</p>}
        <button className="button primary full" disabled={payBusy} onClick={() => finishSandbox('success')}>Simulate successful payment</button>
        <button className="button secondary full continue-shop" disabled={payBusy} onClick={() => finishSandbox('fail')}>Simulate failed payment</button>
        <button className="text-button" onClick={() => { setPayingOrder(null); setPage('Orders'); }}>Pay later</button>
      </section>}

      {page === 'Confirmation' && (orderResult?.isBooking ? <section className="confirmation">
        <div className="success-icon" aria-hidden="true"><Icon name="calendar" size={30}/></div>
        <span className="eyebrow">APPOINTMENT BOOKED</span>
        <h1>See you soon!</h1>
        <p>Bring your laundry to the shop on your visit date. We weigh it and you pay in cash there. No payment is needed now.</p>
        <div className="order-number"><small>APPOINTMENT NUMBER</small><b>{orderResult.orderNumber}</b><span className="pending-chip">Pending</span></div>
        <div className="booking-summary"><div><small>Service</small><b>{String(orderResult.serviceName || '').replace('Wash & Fold', 'Wash & Dry')}</b></div><div><small>Visit date</small><b>{fmtDate(orderResult.bookingDate)}</b></div>{orderResult.promoTitle && <div><small>Promo</small><b>{orderResult.promoTitle} · {fmtPct(orderResult.discountPct)} off</b></div>}<div><small>Payment</small><b>Cash at the shop</b></div></div>
        {pushStatus !== 'on' && <NotifyCard {...notifyProps} compact/>}
        <button className="button primary full" onClick={() => openAccountPage('Orders')}>View my orders</button>
        <button className="button secondary full continue-shop" onClick={() => { setPage('Home'); setOrderResult(null); }}>Back to home</button>
      </section> : <section className="confirmation">
        {orderResult?.paymentStatus === 'Failed' ? <div className="success-icon failed" aria-hidden="true"><Icon name="alert" size={30}/></div> : <div className="success-icon" aria-hidden="true"><Icon name="check" size={30}/></div>}
        <span className="eyebrow">{orderResult?.paymentStatus === 'Paid' ? 'PAYMENT RECEIVED' : orderResult?.paymentStatus === 'Failed' ? 'PAYMENT NOT COMPLETED' : 'ORDER RECEIVED'}</span>
        <h1>{orderResult?.paymentStatus === 'Failed' ? 'Almost there' : 'Thank you!'}</h1>
        <p>{orderResult?.paymentStatus === 'Paid' ? 'Your payment was confirmed. The team will start processing your order.' : orderResult?.paymentStatus === 'Failed' ? 'Your order is saved but the payment did not go through. You can try again from your orders.' : orderResult?.paymentMethod && orderResult.paymentMethod !== 'cod' ? 'Your order is saved and is waiting for your payment to be confirmed.' : 'Your order was submitted successfully. Pick it up and pay in cash at the store.'}</p>
        {orderResult?.paymentError && <p className="form-error" role="alert">{orderResult.paymentError}</p>}
        <div className="order-number"><small>ORDER NUMBER</small><b>{orderResult?.orderNumber}</b><span className="pending-chip">Pending</span><span className={`pay-chip pay-status-${String(orderResult?.paymentStatus || 'Pending').toLowerCase()}`}>{PAY_NAME[orderResult?.paymentMethod] || 'Payment'} · {orderResult?.paymentStatus === 'Paid' ? 'Paid' : orderResult?.paymentStatus === 'Failed' ? 'Payment failed' : orderResult?.paymentMethod === 'cod' ? 'Pay at the store' : 'Awaiting payment'}</span></div>
        <div className="confirmation-total"><span>Order total</span><b>{peso(orderResult?.total)}</b></div>
        {pushStatus !== 'on' && <NotifyCard {...notifyProps} compact/>}
        <button className="button primary full" onClick={() => openAccountPage('Orders')}>View my orders</button>
        <button className="button secondary full continue-shop" onClick={() => { setPage('Home'); setOrderResult(null); }}>Back to home</button>
      </section>)}

      {page === 'Orders' && <>
        <div className="page-title"><span className="eyebrow">PURCHASES</span><h1>Order history</h1><p>Track the status of orders placed with your account.</p></div>
        {error && <p className="form-error" role="alert">{error}</p>}
        {orders.length === 0 ? <div className="state-card"><div className="empty-icon" aria-hidden="true"><Icon name="receipt" size={34}/></div><h2>No orders yet</h2><p>Your appointments and orders will appear here.</p><button className="button primary" onClick={() => setPage('Shop')}>Book or shop now</button></div> : <div className="orders-list">{orders.map(o => o.orderType === 'booking' ? <BookingCard key={o.id} o={o}/> : <article className="order-card" key={o.id}><div className="order-card-head"><div><small>ORDER NUMBER</small><b>{o.orderNumber}</b></div><span className={`status-chip status-${String(o.status).toLowerCase()}`}>{o.status}</span></div><div className="order-lines">{o.lines.map((line,idx)=><div key={`${o.id}-${idx}`}><span>{line.name}{line.variant ? ` · ${line.variant}` : ''} · {qtyLabel(line.quantity, line.unit)} × {peso(line.unitPrice)}</span><b>{peso(line.subtotal)}</b></div>)}</div><div className="order-pay"><span className={`pay-chip pay-status-${String(o.paymentStatus).toLowerCase()}`}>{PAY_NAME[o.paymentMethod] || 'Payment'} · {o.paymentStatus === 'Pending' && o.paymentMethod === 'cod' ? 'Pay at the store' : o.paymentStatus === 'Pending' ? 'Awaiting payment' : o.paymentStatus}</span>{['Pending', 'Failed'].includes(o.paymentStatus) && o.paymentMethod !== 'cod' && o.status !== 'Refunded' && <button className="button primary pay-now" disabled={payBusy} onClick={() => payNow(o)}>Pay now</button>}</div><div className="order-card-foot"><span>{new Date(o.createdAt).toLocaleDateString('en-PH',{year:'numeric',month:'short',day:'numeric'})}{o.trackingNumber ? ` · Tracking: ${o.trackingNumber}` : ''}</span><b>{peso(o.total)}</b></div></article>)}</div>}
      </>}

      {page === 'Profile' && <>
        <div className="page-title"><span className="eyebrow">YOUR ACCOUNT</span><h1>My profile</h1><p>Manage your contact information, delivery details, and sign-in security.</p></div>
        <div className="profile-identity"><span className="profile-avatar">{(user?.fullName || 'C').slice(0,1).toUpperCase()}</span><div><h2>{user?.fullName}</h2><p>{user?.email}</p><small>Customer account</small></div></div>
        <form className="checkout-form profile-form" onSubmit={saveProfile}>
          <h2 className="form-section-title">Personal information</h2>
          <label>Full name<input name="fullName" autoComplete="name" value={profileForm.fullName} onChange={updateProfileForm} required/></label>
          <label>Email address<input name="email" type="email" value={profileForm.email} readOnly aria-describedby="email-note"/></label><small id="email-note" className="field-help">For account security, contact the store administrator if your email needs to change.</small>
          <label>Phone number<input name="phone" type="tel" autoComplete="tel" value={profileForm.phone} onChange={updateProfileForm} placeholder="09XX XXX XXXX"/></label>
          <label>Default delivery address<input name="address" autoComplete="street-address" value={profileForm.address} onChange={updateProfileForm} placeholder="House, street, barangay, town"/></label>
          {error && <p className="form-error" role="alert">{error}</p>}
          <button className="button primary full" disabled={profileBusy}>{profileBusy ? 'Saving…' : 'Save profile'}</button>
        </form>
        <section className="security-card"><div className="security-icon" aria-hidden="true"><Icon name="shield" size={22}/></div><div><h2>Sign-in security</h2><p>Your password is verified by the server and stored as a bcrypt hash. Keep it private and use a unique password.</p><div className="security-status"><span className="status-dot"></span> Password sign-in enabled</div><div className="biometric-note"><b>Device biometrics / passkeys</b><p>{window.isSecureContext && window.PublicKeyCredential ? 'This browser supports passkey features, but passkey registration and server verification are not configured in this project yet.' : 'Passkeys usually require a supported browser and a secure context (HTTPS or localhost). Passkey registration and server verification are not configured in this project yet.'}</p></div></div></section>
        <NotifyCard {...notifyProps}/>
        <button className="button secondary full signout-button" onClick={signOut}>Sign out</button>
      </>}
    </main>
    <nav className="bottom-nav" aria-label="Customer navigation">
      <button className={page === 'Home' ? 'bottom-item selected' : 'bottom-item'} onClick={() => setPage('Home')}><span><Icon name="home" size={24}/></span><small>Home</small></button>
      <button className={page === 'Shop' ? 'bottom-item selected' : 'bottom-item'} onClick={() => setPage('Shop')}><span><Icon name="tag" size={24}/></span><small>Book</small></button>
      <button className={page === 'Cart' || page === 'Checkout' ? 'bottom-item selected' : 'bottom-item'} onClick={() => setPage('Cart')}><span className="cart-symbol"><Icon name="cart" size={24}/>{cartCount > 0 && <i>{cartCount}</i>}</span><small>Cart</small></button>
      <button className={page === 'Orders' || page === 'Confirmation' || page === 'SandboxPay' ? 'bottom-item selected' : 'bottom-item'} onClick={() => openAccountPage('Orders')}><span><Icon name="receipt" size={24}/></span><small>Orders</small></button>
      <button className={page === 'Profile' ? 'bottom-item selected' : 'bottom-item'} onClick={() => openAccountPage('Profile')}><span><Icon name="user" size={24}/></span><small>{user ? 'Profile' : 'Sign in'}</small></button>
    </nav>
    {booking && user && page === 'Shop' && <BookingSheet booking={booking} user={user} busy={bookingBusy} error={bookingError} onClose={() => setBooking(null)} onConfirm={confirmBooking}/>}
    {notice && <div className="toast" role="status">{notice}</div>}
  </div>;
}

function ProductCard({ product, promos, onAdd, onBook }) {
  const [variant, setVariant] = useState(product.variants?.[0] || '');
  const [date, setDate] = useState('');
  const min = product.minQty || 1;
  const isService = product.unit === 'kg';
  const promo = isService ? bestPromo(promos, date) : null;
  const today = isoToday();
  return <article className="product-card">
    <div className="product-art">
      <span className="product-category">{product.category}</span>
      <ProductArt name={product.imageKey} label={product.alt_text || product.name} className="product-picture"/>
      {isService ? <span className="stock-tag">Appointment</span> : <span className="stock-tag">{`${fmtNum(product.stock)} in stock`}</span>}
    </div>
    <div className="product-details">
      <h3>{product.name}</h3>
      <p className="sku">SKU {product.sku}</p>
      <p className="unit-price"><strong>{peso(product.price)}</strong><span> / {unitWord(product.unit)}</span></p>
      {isService && <p className="rate-note">Book a visit date. No payment now: we weigh your laundry at the shop and you pay there.</p>}
      {product.variants?.length > 0 && !isService && <label className="variant-label">Option<select value={variant} onChange={e => setVariant(e.target.value)} aria-label={`Choose variant for ${product.name}`}>{product.variants.map(v => <option key={v} value={v}>{v}</option>)}</select></label>}
      {isService && <label className="date-label"><span><Icon name="calendar" size={14}/> Choose your visit date</span><input type="date" value={date} min={today} max={addDaysIso(today, MAX_BOOKING_DAYS)} onChange={e => setDate(e.target.value)} aria-label={`Visit date for ${product.name}`}/></label>}
      {promo && <span className="promo-chip"><Icon name="tag" size={12}/> {promo.title} · {fmtPct(promo.pct)} off</span>}
      {isService
        ? <button className="add-button" onClick={() => onBook(product, product.variants?.[0] || '', date)} aria-label={`Book ${product.name} appointment`}><Icon name="calendar" size={16}/><span>{date ? 'Book appointment' : 'Pick a date to book'}</span></button>
        : <button className="add-button" onClick={() => onAdd(product, variant, 1)} disabled={product.stock < min} aria-label={`Add ${product.name} to cart`}><Icon name="cart" size={16}/><span>Add to cart</span></button>}
    </div>
  </article>;
}

// Promo banner (replaces the old header on the shop page): shows every promo that is running or coming up.
function PromoBanner({ promos, onBook }) {
  if (!promos.length) return null;
  const today = isoToday();
  return <section className="promo-banner" aria-label="Current promos">{promos.map((p, idx) => {
    const live = today >= p.startDate && today <= p.endDate;
    return <article key={p.id} className={`promo-card promo-${idx % 2}`}>
      <div className="promo-badge" aria-hidden="true"><b>{fmtPct(p.pct)}</b><span>OFF</span></div>
      <div className="promo-text">
        <span className="promo-eyebrow">{live ? 'HAPPENING NOW' : 'COMING UP'} · {fmtRange(p.startDate, p.endDate)}</span>
        <h2>{p.title}</h2>
        {p.description && <p>{p.description}</p>}
        <small>Applied automatically when your visit date falls on the promo dates (Wash &amp; Dry services).</small>
      </div>
      <button className="button primary promo-cta" onClick={onBook}>Book now</button>
    </article>;
  })}</section>;
}

// Landing page: logo, what the shop does, how booking works, and how to reach the shop.
function Landing({ products, promos, onBook }) {
  const services = products.filter(p => p.unit === 'kg');
  const steps = [['Book a date', 'Choose Regular or Express Wash & Dry and the day you will visit. No payment needed to book.'], ['Drop off', 'Bring your laundry to the shop on your booked date.'], ['We wash, dry & fold', 'Your clothes are weighed, cleaned, dried and neatly folded.'], ['Pay & pick up', 'Pay in cash by the kilo at the shop when you collect.']];
  return <div className="landing">
    <section className="landing-hero">
      <img className="landing-logo" src="/garden-logo.png" alt="GARDEN Laundry Hub logo: wash, dry, fold" width="615" height="281"/>
      <p className="landing-tagline">Fresh laundry, made simple. Book your visit online, drop off your clothes, and we handle the wash, dry and fold.</p>
      <div className="landing-cta"><button className="button primary" onClick={onBook}><Icon name="calendar" size={17}/> Book a service</button><a className="button secondary" href={`tel:${SHOP.phone}`}><Icon name="phone" size={17}/> Call {SHOP.phone}</a></div>
    </section>
    <PromoBanner promos={promos} onBook={onBook}/>
    <section className="landing-section" aria-labelledby="services-title">
      <span className="eyebrow">OUR SERVICES</span><h2 id="services-title">Wash | Dry | Fold</h2>
      <div className="service-grid">
        {(services.length ? services : [{ id: 'r', name: 'Wash & Fold - Regular', price: 250 }, { id: 'e', name: 'Wash & Fold - Express', price: 350 }]).map(p => <article className="service-card" key={p.id}><b>{p.name.replace('Wash & Fold', 'Wash & Dry')}</b><p className="service-price">{peso(p.price)}<small> / kg</small></p><p>{/express/i.test(p.name) ? 'Faster turnaround for when you need your clothes sooner.' : 'Our everyday wash, dry and fold service.'}</p></article>)}
      </div>
    </section>
    <section className="landing-section" aria-labelledby="how-title">
      <span className="eyebrow">HOW IT WORKS</span><h2 id="how-title">Four easy steps</h2>
      <ol className="steps">{steps.map(([t, d], i) => <li key={t}><span className="step-no">{i + 1}</span><div><b>{t}</b><p>{d}</p></div></li>)}</ol>
    </section>
    <section className="landing-section contact-card" aria-labelledby="contact-title">
      <span className="eyebrow">VISIT US</span><h2 id="contact-title">GARDEN Laundry Hub</h2>
      <div className="contact-row"><span className="contact-icon"><Icon name="phone" size={20}/></span><div><small>Contact number</small><a href={`tel:${SHOP.phone}`}>{SHOP.phone}</a></div></div>
      <div className="contact-row"><span className="contact-icon"><Icon name="pin" size={20}/></span><div><small>Address</small><b>{SHOP.address}</b></div></div>
    </section>
  </div>;
}

createRoot(document.getElementById('root')).render(<App/>);
