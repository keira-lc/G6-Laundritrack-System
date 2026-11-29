import React, { useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './styles.css';
import ProductArt, { ART_OPTIONS } from './ProductArt.jsx';
import Icon from './Icon.jsx';
import { pushState, enablePush, disablePush, syncPush, registerWorker, sendTestPush } from './push.js';

const API = 'http://localhost:5000/api';
const money = n => '₱' + Number(n || 0).toLocaleString('en-PH', { minimumFractionDigits: 2 });
const num = n => (Number(n) % 1 === 0 ? String(Number(n)) : Number(n).toFixed(1));
const UNIT_LABEL = { kg: 'kilo', pc: 'piece', pack: 'pack' };
const UNIT_SHORT = { kg: 'kg', pc: 'pc', pack: 'pack' };
const per = (price, unit) => `${money(price)} / ${UNIT_SHORT[unit] || 'pc'}`;
const METHOD_LABEL = { gcash: 'GCash', maya: 'Maya', grabpay: 'GrabPay', card: 'Card', cod: 'Cash (pay at store)' };
const METHOD_GROUP = { gcash: 'E-wallet', maya: 'E-wallet', grabpay: 'E-wallet', card: 'Card', cod: 'Cash' };
const CATEGORIES = ['Wash & Fold', 'Bedding & Linens', 'Supplies', 'Pickup & Delivery'];
const fmtDay = iso => iso ? new Date(iso + 'T00:00:00').toLocaleDateString('en-PH', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }) : '';
const ORDER_STATUSES = ['Pending', 'Processing', 'Shipped', 'Picked-up', 'Delivered', 'Refunded'];
const BOOKING_STATUSES = ['Pending', 'Processing', 'Picked-up', 'Delivered', 'Refunded'];
const isoToday = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); };

// ---------------------------------------------------------------- API helper
async function api(token, path, options = {}) {
  const response = await fetch(API + path, {
    ...options,
    headers: { ...(options.body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) }
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.message || 'Something went wrong.');
  return data;
}

// ---------------------------------------------------------------- Login (password + MFA)
// Password box with a show/hide eye button.
function PasswordInput({ className = '', ...props }) {
  const [show, setShow] = useState(false);
  return <span className={`pw-field ${className}`}>
    <input {...props} type={show ? 'text' : 'password'}/>
    <button type="button" className="pw-toggle" onClick={() => setShow(v => !v)} aria-label={show ? 'Hide password' : 'Show password'} aria-pressed={show} title={show ? 'Hide password' : 'Show password'}><Icon name={show ? 'eyeoff' : 'eye'} size={19}/></button>
  </span>;
}

function Login({ onLogin }) {
  const [step, setStep] = useState('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [challenge, setChallenge] = useState('');
  const [error, setError] = useState('');

  const submit = async e => {
    e.preventDefault(); setError('');
    try {
      const data = await api('', step === 'login' ? '/auth/login' : '/auth/mfa', { method: 'POST', body: JSON.stringify(step === 'login' ? { email, password } : { challenge, code }) });
      if (step === 'login') { setChallenge(data.challenge); setStep('mfa'); } else onLogin(data);
    } catch (x) { setError(x.message); }
  };

  return <main className="login-shell"><section className="login-card">
    <div className="brand-mark logo-mark login-logo"><img src="/logo.png" alt="GARDEN Laundry Hub logo" width="64" height="64"/></div>
    <p className="eyebrow">GARDEN LAUNDRY HUB</p><h1>Admin Portal</h1>
    <p className="muted">Manage GARDEN Laundry Hub operations and customer orders.</p>
    <form onSubmit={submit}>
      {step === 'login' ? <>
        <label>Email<input value={email} onChange={e => setEmail(e.target.value)} type="email" autoComplete="username" required/></label>
        <label>Password<PasswordInput value={password} onChange={e => setPassword(e.target.value)} autoComplete="current-password" required/></label>
      </> : <>
        <div className="mfa-box"><strong>Multi-Factor Authentication</strong><span>Enter the 6-digit verification code.</span></div>
        <label>MFA Code<input value={code} onChange={e => setCode(e.target.value)} inputMode="numeric" maxLength="6" required/></label>
      </>}
      {error && <p className="error" role="alert">{error}</p>}
      <button className="primary wide">{step === 'login' ? 'Continue to MFA' : 'Verify & Enter Admin Panel'}</button>
    </form>
  </section></main>;
}

// ---------------------------------------------------------------- Shell
const NAV = [['Dashboard', 'home'], ['Catalog', 'grid'], ['Orders', 'receipt'], ['Promos', 'tag'], ['Customers', 'user'], ['Administration', 'settings']];

function App() {
  const [auth, setAuth] = useState(null);
  const [page, setPage] = useState('Dashboard');
  if (!auth) return <Login onLogin={setAuth}/>;
  return <Shell auth={auth} page={page} setPage={setPage} onLogout={() => setAuth(null)}/>;
}

function Shell({ auth, page, setPage, onLogout }) {
  const token = auth.token;
  const [dash, setDash] = useState(null);
  const [products, setProducts] = useState([]);
  const [orders, setOrders] = useState([]);
  const [toast, setToast] = useState('');
  const [loadError, setLoadError] = useState('');
  const [pushStatus, setPushStatus] = useState('off');
  const [pushBusy, setPushBusy] = useState(false);

  const load = async () => {
    try {
      const [d, p, o] = await Promise.all([api(token, '/dashboard'), api(token, '/products'), api(token, '/orders')]);
      setDash(d); setProducts(p); setOrders(o); setLoadError('');
    } catch (e) { setLoadError(e.message); }
  };
  useEffect(() => { load(); const timer = setInterval(load, 5000); return () => clearInterval(timer); }, []);
  const notify = message => { setToast(message); setTimeout(() => setToast(''), 2400); };
  const pendingPay = dash?.pending || 0;

  // Web push: new orders and appointments notify this device even when the tab is in the background.
  useEffect(() => {
    registerWorker().then(() => pushState()).then(setPushStatus);
    syncPush(API, '/push', token);
    const onMessage = e => { if (e.data && e.data.type === 'open-page') setPage('Orders'); };
    navigator.serviceWorker?.addEventListener('message', onMessage);
    return () => navigator.serviceWorker?.removeEventListener('message', onMessage);
  }, []);
  const PUSH_NOTE = { insecure: 'Notifications need HTTPS or localhost.', unsupported: 'This browser does not support notifications.', denied: 'Notifications are blocked. Allow them from the lock icon next to the address.' };
  const togglePush = async () => {
    setPushBusy(true);
    try {
      if (pushStatus === 'on') { setPushStatus(await disablePush(API, '/push', token)); notify('Order notifications turned off'); }
      else if (pushStatus === 'off') { setPushStatus(await enablePush(API, '/push', token)); notify('Order notifications are on for this device'); }
      else notify(PUSH_NOTE[pushStatus] || 'Notifications are not available.');
    } catch (e) { notify(e.message); setPushStatus(await pushState()); }
    finally { setPushBusy(false); }
  };
  const testPush = async () => { try { await sendTestPush(API, '/push', token); notify('Test notification sent'); } catch (e) { notify(e.message); } };

  return <div className="app">
    <aside>
      <div className="side-brand"><span className="logo-mark"><img src="/logo.png" alt="GARDEN Laundry Hub logo" width="42" height="42"/></span><div><b>GARDEN Laundry Hub</b><small>Admin Operations</small></div></div>
      <nav aria-label="Main navigation">{NAV.map(([name, icon]) => <button key={name} className={page === name ? 'nav-active' : ''} onClick={() => setPage(name)} aria-current={page === name ? 'page' : undefined}><span className="nav-icon"><Icon name={icon} size={19}/></span><span>{name}</span>{name === 'Orders' && pendingPay > 0 && <em className="nav-badge" aria-label={`${pendingPay} pending`}>{pendingPay}</em>}</button>)}</nav>
      <div className="side-bottom"><div className="user-chip"><div className="avatar">LA</div><div><b>{auth.user.name}</b><small>Administrator</small></div></div><button className="logout" onClick={onLogout}>Sign out</button></div>
    </aside>
    <main className="content">
      <header>
        <div><p className="eyebrow">OPERATIONS / {page.toUpperCase()}</p><h2>{page}</h2></div>
        <div className="header-actions">
          {dash && (
  <span className={`mode-chip ${dash.paymentMode}`}>
    {dash.paymentMode === 'live' ? 'Payments: LIVE' : 'Payments: DEMO'}
  </span>
)}
          <button className={`bell-btn ${pushStatus}`} onClick={togglePush} disabled={pushBusy} aria-pressed={pushStatus === 'on'} title={pushStatus === 'on' ? 'Notifications on. Click to turn off' : PUSH_NOTE[pushStatus] || 'Turn on order notifications'}><Icon name="bell" size={16}/><span>{pushStatus === 'on' ? 'Notifications on' : pushStatus === 'denied' ? 'Notifications blocked' : 'Turn on notifications'}</span></button>
          {pushStatus === 'on' && <button className="icon-btn" onClick={testPush} title="Send a test notification" aria-label="Send a test notification"><Icon name="check" size={16}/></button>}
          <span className="live"><i/> {loadError ? 'API unreachable' : 'System operational'}</span>
          <button className="icon-btn" onClick={load} title="Refresh data" aria-label="Refresh data"><Icon name="refresh" size={18}/></button>
        </div>
      </header>
      {loadError && <p className="error" role="alert">{loadError}. Check that XAMPP MySQL and the backend are running, and that the latest database migration was imported.</p>}
      {page === 'Dashboard' && <Dashboard dash={dash} products={products} orders={orders} goto={setPage}/>}
      {page === 'Catalog' && <Catalog token={token} products={products} reload={load} notify={notify}/>}
      {page === 'Orders' && <Orders token={token} orders={orders} reload={load} notify={notify} paymentMode={dash?.paymentMode}/>}
      {page === 'Promos' && <Promos token={token} notify={notify}/>}
      {page === 'Customers' && <Customers token={token} notify={notify}/>}
      {page === 'Administration' && <Administration dash={dash}/>}
      {toast && <div className="toast" role="status">{toast}</div>}
    </main>
  </div>;
}

const Status = ({ s }) => <span className={'status ' + String(s).toLowerCase().replace(' ', '-')}>{s}</span>;
const PayStatus = ({ s }) => <span className={'status pay-' + String(s).toLowerCase()}>{s}</span>;
const stockText = p => `${num(p.stock)} ${p.unit === 'kg' ? 'kg' : ''}`.trim();

// ---------------------------------------------------------------- Dashboard
function Dashboard({ dash, products, orders, goto }) {
  if (!dash) return <div className="loading">Loading dashboard…</div>;
  const low = products.filter(p => p.unit !== 'kg' && p.stock <= p.safetyStock);
  const totalPaid = dash.byMethod.reduce((s, m) => s + m.amount, 0);
  return <>
    <section className="hero"><div><span className="tag">TODAY'S OVERVIEW</span><h3>Keep every laundry order moving.</h3><p>Monitor incoming orders, payments, inventory safety levels, and returns from one accessible workspace.</p></div><div className="hero-ring"><b>{dash.orders}</b><span>orders</span></div></section>
    <section className="stats">{[
      ['Revenue (paid)', money(dash.revenue), 'Confirmed payments only'],
      ['Total Orders', dash.orders, `${dash.pending} pending · ${dash.bookings || 0} appointments`],
      ['Awaiting payment', dash.unpaid, 'Supply orders only. Appointments pay at the shop'],
      ['Low Stock', dash.lowStock, 'At or below safety stock']
    ].map(a => <article className="stat" key={a[0]}><span>{a[0]}</span><strong>{a[1]}</strong><small>{a[2]}</small></article>)}</section>
    <section className="grid-2">
      <article className="panel"><div className="panel-head"><div><p className="eyebrow">PAYMENTS</p><h3>Paid revenue by method</h3></div></div>
        {dash.byMethod.length ? dash.byMethod.map(m => <div className="method-row" key={m.method}>
          <div className="method-top"><b>{METHOD_LABEL[m.method] || m.method}</b><span>{money(m.amount)} · {m.orders} order{m.orders === 1 ? '' : 's'}</span></div>
          <div className="bar" role="presentation"><i style={{ width: `${totalPaid ? Math.max(4, (m.amount / totalPaid) * 100) : 0}%` }}/></div>
          <small className="muted">{METHOD_GROUP[m.method] || 'Other'}</small>
        </div>) : <div className="empty">No paid orders yet.</div>}
      </article>
      <article className="panel"><div className="panel-head"><div><p className="eyebrow">INVENTORY</p><h3>Safety stock alerts</h3></div><span className="count">{low.length}</span></div>
        {low.length ? low.map(p => <div className="list-row" key={p.id}><div className="row-with-art"><span className="thumb"><ProductArt name={p.imageKey}/></span><div><b>{p.name}</b><small>{p.sku} · Safety stock {num(p.safetyStock)}{p.unit === 'kg' ? ' kg' : ''}</small></div></div><span className="status danger">Low stock · {stockText(p)}</span></div>) : <div className="empty">All catalog items are above safety stock.</div>}
      </article>
    </section>
    <section className="panel" style={{ marginTop: 18 }}><div className="panel-head"><div><p className="eyebrow">ORDER QUEUE</p><h3>Recent activity</h3></div><button className="link" onClick={() => goto('Orders')}>View all orders</button></div>
      {orders.slice(0, 5).map(o => <div className="list-row" key={o.id}><div><b>{o.id} · {o.customer}</b><small>{o.items} line(s) · {money(o.total)} · {METHOD_LABEL[o.paymentMethod] || o.paymentMethod}</small></div><div className="chips"><PayStatus s={o.payment}/><Status s={o.status}/></div></div>)}
      {!orders.length && <div className="empty">No orders yet.</div>}
    </section>
  </>;
}

// ---------------------------------------------------------------- Catalog
const blankProduct = { name: '', sku: '', category: 'Wash & Fold', price: '', unit: 'kg', minQty: '1', stock: '', safetyStock: '10', imageKey: 'basket', variants: '', altText: '' };

function Catalog({ token, products, reload, notify }) {
  const [form, setForm] = useState(blankProduct);
  const [editing, setEditing] = useState(null);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState('All');
  const set = (k, v) => setForm(f => ({ ...f, [k]: v }));
  const categories = useMemo(() => ['All', ...new Set([...CATEGORIES, ...products.map(p => p.category)])], [products]);
  const shown = filter === 'All' ? products : products.filter(p => p.category === filter);
  const showStock = shown.some(p => p.unit !== 'kg'); // Wash & Fold is booked by appointment, so it has no stock

  const submit = async e => {
    e.preventDefault(); setError('');
    const service = form.unit === 'kg';
    const body = { ...form, price: Number(form.price), minQty: Number(form.minQty), stock: service ? 0 : Number(form.stock), safetyStock: service ? 0 : Number(form.safetyStock), variants: form.variants.split(',').map(x => x.trim()).filter(Boolean) };
    try {
      await api(token, editing ? '/products/' + editing : '/products', { method: editing ? 'PUT' : 'POST', body: JSON.stringify(body) });
      setForm(blankProduct); setEditing(null); reload(); notify(editing ? 'Product updated' : 'Product added');
    } catch (x) { setError(x.message); }
  };
  const edit = p => { setEditing(p.id); setError(''); setForm({ ...p, price: String(p.price), minQty: String(p.minQty), stock: String(p.stock), safetyStock: String(p.safetyStock), variants: p.variants.join(', ') }); window.scrollTo({ top: 0, behavior: 'smooth' }); };
  const del = async p => {
    if (!confirm(`Delete "${p.name}"? Past orders keep their line items.`)) return;
    try { await api(token, '/products/' + p.id, { method: 'DELETE' }); reload(); notify('Product deleted'); } catch (x) { notify(x.message); }
  };
  const unitWord = UNIT_LABEL[form.unit];

  return <section>
    <div className="section-title"><div><p className="eyebrow">CATALOG & INVENTORY</p><h3>Products</h3></div><span className="helper">Wash & Dry services are booked by date and priced per kilo; supplies per piece or pack.</span></div>
    <RateEditor token={token} products={products} reload={reload} notify={notify}/>
    <div className="catalog-grid">
      <form className="panel form-panel" onSubmit={submit}>
        <h3>{editing ? 'Edit product' : 'Add product'}</h3>
        <div className="art-preview"><div className="art-box"><ProductArt name={form.imageKey} label={form.altText || form.name || 'Product picture preview'}/></div><div><b>{form.name || 'Product name'}</b><span className="price-preview">{form.price ? per(form.price, form.unit) : 'Set a price'}</span></div></div>
        <label>Product name<input value={form.name} onChange={e => set('name', e.target.value)} required/></label>
        <label>SKU<input value={form.sku} onChange={e => set('sku', e.target.value)} required/><small>Must be unique.</small></label>
        <div className="form-row">
          <label>Sold per<select value={form.unit} onChange={e => set('unit', e.target.value)}><option value="kg">Kilo (kg)</option><option value="pc">Piece</option><option value="pack">Pack / bottle</option></select></label>
          <label>Price per {unitWord} (₱)<input type="number" min="0.01" step="0.01" value={form.price} onChange={e => set('price', e.target.value)} required placeholder={form.unit === 'kg' ? 'e.g. 250' : ''}/></label>
        </div>
        {form.unit === 'kg' ? <p className="muted">Per-kilo services are booked as appointments (no checkout), so they have no stock count. Customers see the rate above and the shop enters the real kilos after weighing.</p> : <div className="form-row">
          <label>Stock<input type="number" min="0" step="1" value={form.stock} onChange={e => set('stock', e.target.value)} required/></label>
          <label>Safety stock<input type="number" min="0" step="1" value={form.safetyStock} onChange={e => set('safetyStock', e.target.value)}/></label>
        </div>}
        <div className="form-row">
          <label>Minimum order ({UNIT_SHORT[form.unit]})<input type="number" min="0.5" step={form.unit === 'kg' ? '0.5' : '1'} value={form.minQty} onChange={e => set('minQty', e.target.value)} required/></label>
          <label>Category<select value={form.category} onChange={e => set('category', e.target.value)}>{CATEGORIES.map(c => <option key={c}>{c}</option>)}</select></label>
        </div>
        <label>Product picture<select value={form.imageKey} onChange={e => set('imageKey', e.target.value)}>{ART_OPTIONS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
        <label>Variants <span className="muted">(comma-separated)</span><input value={form.variants} onChange={e => set('variants', e.target.value)} placeholder="Regular, Express"/></label>
        <label>Picture description (alt text)<textarea value={form.altText} onChange={e => set('altText', e.target.value)} required placeholder="Describe the product picture for screen readers"/></label>
        {error && <p className="error" role="alert">{error}</p>}
        <div className="actions"><button className="primary">{editing ? 'Save changes' : 'Add product'}</button>{editing && <button type="button" onClick={() => { setEditing(null); setForm(blankProduct); setError(''); }}>Cancel</button>}</div>
      </form>
      <div className="panel">
        <div className="panel-head"><div><h3>Inventory list</h3><p className="muted">Text labels make stock states understandable without color.</p></div>
          <select value={filter} onChange={e => setFilter(e.target.value)} aria-label="Filter by category">{categories.map(c => <option key={c}>{c}</option>)}</select></div>
        <div className="table-wrap"><table><thead><tr><th>Product</th><th>SKU</th><th>Price</th><th>Min. order</th>{showStock && <th>Stock</th>}<th>Status</th><th>Actions</th></tr></thead><tbody>{shown.map(p => <tr key={p.id}>
          <td><div className="row-with-art"><span className="thumb"><ProductArt name={p.imageKey} label={p.altText || p.name}/></span><div><b>{p.name}</b><small>{p.category}</small></div></div></td>
          <td>{p.sku}</td>
          <td><b>{money(p.price)}</b><small>per {UNIT_LABEL[p.unit]}</small></td>
          <td>{num(p.minQty)} {UNIT_SHORT[p.unit]}</td>
          {showStock && <td>{p.unit === 'kg' ? '' : num(p.stock)}</td>}
          <td>{p.unit === 'kg' ? <span className="status ok">Appointment only</span> : p.stock <= p.safetyStock ? <span className="status danger">Low stock</span> : <span className="status ok">In stock</span>}</td>
          <td><button className="link" onClick={() => edit(p)}>Edit</button><button className="link danger-text" onClick={() => del(p)}>Delete</button></td>
        </tr>)}</tbody></table>{!shown.length && <div className="empty">No products in this category.</div>}</div>
      </div>
    </div>
  </section>;
}

// ---------------------------------------------------------------- Orders
function Orders({ token, orders, reload, notify, paymentMode }) {
  const [open, setOpen] = useState(null);
  const [typeFilter, setTypeFilter] = useState('All');
  const [statusFilter, setStatusFilter] = useState('All');
  const [payFilter, setPayFilter] = useState('All');
  const [query, setQuery] = useState('');
  const isBooking = o => o.orderType === 'booking';

  const shown = orders.filter(o =>
    (typeFilter === 'All' || (typeFilter === 'Appointments' ? isBooking(o) : !isBooking(o))) &&
    (statusFilter === 'All' || o.status === statusFilter) &&
    (payFilter === 'All' || o.payment === payFilter) &&
    (!query || `${o.id} ${o.customer}`.toLowerCase().includes(query.toLowerCase())));

  const run = async (fn, message) => { try { await fn(); reload(); notify(message); } catch (x) { notify(x.message); } };
  const setStatus = (id, status) => run(() => api(token, `/orders/${id}/status`, { method: 'PATCH', body: JSON.stringify({ status }) }), 'Status updated · customer notified');
  const setPayment = (id, status) => run(() => api(token, `/orders/${id}/payment`, { method: 'PATCH', body: JSON.stringify({ status }) }), status === 'Paid' ? 'Cash received · customer notified' : 'Payment status updated');
  const ship = id => run(() => api(token, `/orders/${id}/shipping`, { method: 'POST', body: JSON.stringify({}) }), 'Shipping label + tracking simulated');
  const refund = o => {
    const online = !isBooking(o) && o.paymentMethod !== 'cod' && o.payment === 'Paid';
    if (!confirm(`Refund ${o.id}?` + (online ? '\n\nThis marks the order as refunded here. Online payments must also be refunded in your PayMongo dashboard.' : ''))) return;
    run(() => api(token, `/orders/${o.id}/refund`, { method: 'POST' }), 'Refund processed');
  };
  const weight = o => o.lines.filter(l => l.unit === 'kg').reduce((s, l) => s + l.quantity, 0);
  const visits = o => [...new Set(o.lines.map(l => l.bookingDate).filter(Boolean))].map(fmtDay).join(' · ');
  const canCollect = o => ['Pending', 'Failed'].includes(o.payment) && o.status !== 'Refunded';

  return <section>
    <div className="section-title"><div><p className="eyebrow">ORDER LIFECYCLE</p><h3>Orders &amp; appointments</h3></div><span className="helper">Appointments: Pending → Processing → Picked-up → Delivered · Refunded</span></div>
    {paymentMode === 'sandbox' && <p className="notice">GCash, Maya, GrabPay and card orders use the simulated payment screen.</p>}
    <div className="filters">
      <label>Search<input value={query} onChange={e => setQuery(e.target.value)} placeholder="Order number or customer"/></label>
      <label>Type<select value={typeFilter} onChange={e => setTypeFilter(e.target.value)}>{['All', 'Appointments', 'Supply orders'].map(s => <option key={s}>{s}</option>)}</select></label>
      <label>Order status<select value={statusFilter} onChange={e => setStatusFilter(e.target.value)}>{['All', ...ORDER_STATUSES].map(s => <option key={s}>{s}</option>)}</select></label>
      <label>Payment<select value={payFilter} onChange={e => setPayFilter(e.target.value)}>{['All', 'Pending', 'Paid', 'Failed', 'Refunded'].map(s => <option key={s}>{s}</option>)}</select></label>
    </div>
    <div className="panel table-panel"><div className="table-wrap"><table><thead><tr><th>Order</th><th>Customer</th><th>Total</th><th>Payment</th><th>Status</th><th>Tracking</th><th>Actions</th></tr></thead><tbody>{shown.map(o => <React.Fragment key={o.id}>
      <tr>
        <td><button className="link order-toggle" onClick={() => setOpen(open === o.id ? null : o.id)} aria-expanded={open === o.id}>{open === o.id ? '▾' : '▸'} {o.id}</button>{isBooking(o) ? <small><span className="type-tag">Appointment</span></small> : <small>{o.items} line(s)</small>}{visits(o) && <small className="visit-date">Visit: {visits(o)}</small>}</td>
        <td>{o.customer}<small>{o.customerPhone ? `${o.customerPhone} · ` : ''}{o.address}</small>{o.location && <small><a href={`https://www.openstreetmap.org/?mlat=${o.location.lat}&mlon=${o.location.lng}#map=18/${o.location.lat}/${o.location.lng}`} target="_blank" rel="noopener noreferrer">📍 Pinned location{o.location.accuracy != null ? ` (±${o.location.accuracy} m)` : ''}</a></small>}</td>
        <td>{isBooking(o) ? <span className="muted">No total</span> : <b>{money(o.total)}</b>}</td>
        <td>{isBooking(o) ? <><b>Pay at the shop</b>{o.payment === 'Paid' ? <span className="status pay-paid">Cash received</span> : <PayStatus s={o.payment}/>}</> : <><b>{METHOD_LABEL[o.paymentMethod] || o.paymentMethod}</b><PayStatus s={o.payment}/></>}</td>
        <td><select value={o.status} onChange={e => setStatus(o.id, e.target.value)} aria-label={'Status for ' + o.id}>{(isBooking(o) ? BOOKING_STATUSES : ORDER_STATUSES).map(s => <option key={s}>{s}</option>)}</select></td>
        <td>{isBooking(o) ? <span className="muted">—</span> : o.tracking || <span className="muted">Not assigned</span>}</td>
        <td><div className="row-actions">
          {canCollect(o) && <button className="small-btn good" onClick={() => setPayment(o.id, 'Paid')}>{o.paymentMethod === 'cod' ? 'Cash received' : 'Mark paid'}</button>}
          {isBooking(o)
            ? <button className="small-btn" onClick={() => setStatus(o.id, 'Picked-up')} disabled={['Picked-up', 'Delivered', 'Refunded'].includes(o.status)}>Picked-up</button>
            : <button className="small-btn" onClick={() => ship(o.id)} disabled={o.status === 'Refunded'}>Shipping label</button>}
          <button className="small-btn" onClick={() => refund(o)} disabled={o.status === 'Refunded'}>Refund</button>
        </div></td>
      </tr>
      {open === o.id && <tr className="detail-row"><td colSpan="7"><div className="order-detail">
        <b>{isBooking(o) ? 'Appointment' : 'Items'}</b>
        {o.lines.length ? o.lines.map((l, i) => isBooking(o)
          ? <div className="detail-line" key={i}><span>{l.name}{l.variant ? ` · ${l.variant}` : ''}{l.bookingDate && <small className="visit-date">Visit: {fmtDay(l.bookingDate)}</small>}{l.discountPct > 0 && <small className="promo-tag">{l.promoTitle || 'Promo'} · {num(l.discountPct)}% off at the shop</small>}</span><span>Rate {money(l.unitPrice)} / kg</span><span className="muted">Weighed at the shop</span></div>
          : <div className="detail-line" key={i}><span>{l.name}{l.variant ? ` · ${l.variant}` : ''}</span><span>{num(l.quantity)} {UNIT_SHORT[l.unit] || 'pc'} × {money(l.unitPrice)}</span><b>{money(l.subtotal)}</b></div>) : <span className="muted">No line items recorded.</span>}
        {isBooking(o) && <small className="muted">No payment is taken online. Mark <b>Cash received</b> once the customer pays at the shop.</small>}
        {o.location && <small className="muted">Delivery pin: {o.location.lat.toFixed(6)}, {o.location.lng.toFixed(6)}{o.location.accuracy != null ? ` · accuracy about ${o.location.accuracy} m` : ''} · <a href={`https://www.openstreetmap.org/?mlat=${o.location.lat}&mlon=${o.location.lng}#map=18/${o.location.lat}/${o.location.lng}`} target="_blank" rel="noopener noreferrer">Open on map</a></small>}
        {o.payment_ref && <small className="muted">Payment reference: {o.payment_ref}{o.paid_at ? ` · paid ${new Date(o.paid_at).toLocaleString('en-PH')}` : ''}</small>}
      </div></td></tr>}
    </React.Fragment>)}</tbody></table>{!shown.length && <div className="empty">No orders match these filters.</div>}</div></div>
  </section>;
}

// ---------------------------------------------------------------- Service rates + weights
// Quick editor for the per-kilo rates (for example 1 kg = 250). Customers see the new rate straight away.
function RateEditor({ token, products, reload, notify }) {
  const services = products.filter(p => p.unit === 'kg');
  const [draft, setDraft] = useState({});
  if (!services.length) return null;
  const save = async p => {
    const price = Number(draft[p.id] ?? p.price);
    try { await api(token, `/products/${p.id}/price`, { method: 'PATCH', body: JSON.stringify({ price }) }); setDraft(d => { const n = { ...d }; delete n[p.id]; return n; }); reload(); notify(`${p.name} is now ${money(price)} per kilo`); }
    catch (x) { notify(x.message); }
  };
  return <article className="panel rate-panel"><div className="panel-head"><div><p className="eyebrow">SERVICE RATES</p><h3>Price per kilo</h3></div><span className="helper">Customers book a visit date (no checkout); the shop weighs the laundry and bills by this rate in cash.</span></div>
    <div className="rate-grid">{services.map(p => <div className="rate-row" key={p.id}>
      <div className="row-with-art"><span className="thumb"><ProductArt name={p.imageKey} label={p.altText || p.name}/></span><div><b>{p.name}</b><small>1 kg = {money(draft[p.id] ?? p.price)}</small></div></div>
      <label className="rate-input"><span>₱ per kg</span><input type="number" min="1" step="1" value={draft[p.id] ?? p.price} onChange={e => setDraft(d => ({ ...d, [p.id]: e.target.value }))} aria-label={`Price per kilo for ${p.name}`}/></label>
      <button className="small-btn good" onClick={() => save(p)} disabled={draft[p.id] === undefined || Number(draft[p.id]) === p.price || !(Number(draft[p.id]) > 0)}>Save rate</button>
    </div>)}</div></article>;
}

// ---------------------------------------------------------------- Promos
const blankPromo = { title: '', description: '', pct: '', startDate: '', endDate: '', active: true };
function Promos({ token, notify }) {
  const [promos, setPromos] = useState([]);
  const [form, setForm] = useState(blankPromo);
  const [editing, setEditing] = useState(null);
  const [error, setError] = useState('');
  const set = (k, v) => setForm(f => ({ ...f, [k]: v }));
  const load = () => api(token, '/promos').then(setPromos).catch(x => setError(x.message));
  useEffect(() => { load(); }, []);
  const today = isoToday();
  const state = p => !p.active ? ['Off', 'pending'] : today > p.endDate ? ['Ended', 'danger'] : today >= p.startDate ? ['Running now', 'ok'] : ['Upcoming', 'pending'];
  const submit = async e => {
    e.preventDefault(); setError('');
    try {
      await api(token, editing ? '/promos/' + editing : '/promos', { method: editing ? 'PUT' : 'POST', body: JSON.stringify({ ...form, pct: Number(form.pct) }) });
      setForm(blankPromo); setEditing(null); load(); notify(editing ? 'Promo updated' : 'Promo added');
    } catch (x) { setError(x.message); }
  };
  const edit = p => { setEditing(p.id); setError(''); setForm({ ...p, pct: String(p.pct) }); window.scrollTo({ top: 0, behavior: 'smooth' }); };
  const del = async p => { if (!confirm(`Delete "${p.title}"?`)) return; try { await api(token, '/promos/' + p.id, { method: 'DELETE' }); load(); notify('Promo deleted'); } catch (x) { notify(x.message); } };
  const toggle = async p => { try { await api(token, '/promos/' + p.id, { method: 'PUT', body: JSON.stringify({ ...p, active: !p.active }) }); load(); notify(p.active ? 'Promo switched off' : 'Promo switched on'); } catch (x) { notify(x.message); } };
  return <section>
    <div className="section-title"><div><p className="eyebrow">PROMOTIONS</p><h3>Promos</h3></div><span className="helper">Shown on the customer site and noted on Wash & Dry appointments whose visit date falls inside the promo dates.</span></div>
    <div className="catalog-grid">
      <form className="panel form-panel" onSubmit={submit}>
        <h3>{editing ? 'Edit promo' : 'Add promo'}</h3>
        <label>Promo name<input value={form.title} onChange={e => set('title', e.target.value)} required maxLength="80" placeholder="e.g. Christmas Promo"/></label>
        <label>Short description<textarea value={form.description} onChange={e => set('description', e.target.value)} maxLength="255" placeholder="Shown under the promo name"/></label>
        <label>Discount (%)<input type="number" min="1" max="90" step="1" value={form.pct} onChange={e => set('pct', e.target.value)} required placeholder="e.g. 25"/></label>
        <div className="form-row">
          <label>Starts<input type="date" value={form.startDate} onChange={e => set('startDate', e.target.value)} required/></label>
          <label>Ends<input type="date" value={form.endDate} min={form.startDate} onChange={e => set('endDate', e.target.value)} required/></label>
        </div>
        <label className="check-row"><input type="checkbox" checked={form.active} onChange={e => set('active', e.target.checked)}/> Promo is switched on</label>
        {error && <p className="error" role="alert">{error}</p>}
        <div className="actions"><button className="primary">{editing ? 'Save changes' : 'Add promo'}</button>{editing && <button type="button" onClick={() => { setEditing(null); setForm(blankPromo); setError(''); }}>Cancel</button>}</div>
      </form>
      <div className="panel"><div className="panel-head"><div><h3>All promos</h3><p className="muted">Applies to Wash & Dry (per-kilo) services only. If two promos overlap, the bigger discount wins.</p></div></div>
        {promos.map(p => { const [label, cls] = state(p); return <div className="list-row" key={p.id}>
          <div><b>{p.title} · {num(p.pct)}% off</b><small>{fmtDay(p.startDate)} to {fmtDay(p.endDate)}</small>{p.description && <small>{p.description}</small>}</div>
          <div className="chips"><span className={'status ' + cls}>{label}</span><button className="link" onClick={() => toggle(p)}>{p.active ? 'Switch off' : 'Switch on'}</button><button className="link" onClick={() => edit(p)}>Edit</button><button className="link danger-text" onClick={() => del(p)}>Delete</button></div>
        </div>; })}
        {!promos.length && <div className="empty">No promos yet. Add one with the form.</div>}
      </div>
    </div>
  </section>;
}

// ---------------------------------------------------------------- Customers
function Customers({ token, notify }) {
  const [f, setF] = useState({ fullName: '', title: '', gender: 'Prefer not to say', pronouns: '', email: '', phone: '' });
  const save = async e => {
    e.preventDefault();
    try { await api(token, '/admin/customers', { method: 'POST', body: JSON.stringify(f) }); notify('Customer profile saved'); setF({ ...f, fullName: '' }); }
    catch (x) { alert(x.message); }
  };
  return <section><div className="section-title"><div><p className="eyebrow">INCLUSIVE DATA ENTRY</p><h3>Customer profiles</h3></div></div>
    <div className="profile-layout"><form className="panel form-panel" onSubmit={save}>
      <h3>New customer profile</h3><p className="muted">Use the fields customers are comfortable providing. No field assumes a binary gender or title.</p>
      <label>Full Name<input value={f.fullName} onChange={e => setF({ ...f, fullName: e.target.value })} required/></label>
      <div className="form-row">
        <label>Title <select value={f.title} onChange={e => setF({ ...f, title: e.target.value })}><option value="">No title</option><option>Mr.</option><option>Ms.</option><option>Mrs.</option><option>Mx.</option><option>Dr.</option><option>Other / self-describe</option></select></label>
        <label>Gender <select value={f.gender} onChange={e => setF({ ...f, gender: e.target.value })}><option>Prefer not to say</option><option>Woman</option><option>Man</option><option>Non-binary</option><option>Self-describe</option></select></label>
      </div>
      <label>Pronouns <input value={f.pronouns} onChange={e => setF({ ...f, pronouns: e.target.value })} placeholder="Optional"/></label>
      <label>Email<input type="email" value={f.email} onChange={e => setF({ ...f, email: e.target.value })}/></label>
      <label>Phone<input value={f.phone} onChange={e => setF({ ...f, phone: e.target.value })} placeholder="09XX XXX XXXX"/></label>
      <button className="primary">Save customer</button>
    </form>
    <div className="panel info-card"><div className="info-icon"><Icon name="check" size={20}/></div><h3>Accessible entry guidance</h3><ul>
      <li>Use one Full Name field rather than assuming first/last names.</li>
      <li>Title and gender are optional and include non-binary choices.</li>
      <li>Validation messages should identify the exact field and correction.</li>
      <li>Labels remain visible and controls are keyboard reachable.</li>
    </ul></div></div></section>;
}

// ---------------------------------------------------------------- Administration
function Administration({ dash }) {
  const live = dash?.paymentMode === 'live';
  return <section><div className="section-title"><div><p className="eyebrow">SYSTEM ADMINISTRATION</p><h3>Security, payments & access</h3></div></div>
    <div className="grid-2">
      <article className="panel"><div className="security-icon"><Icon name="wallet" size={20}/></div><h3>Online payments (Philippines · PHP)</h3>
        <div className="security-row"><b>Mode</b><span className={'status ' + (live ? 'ok' : 'pending')}>{live ? 'Live (PayMongo)' : 'Test / sandbox'}</span></div>
        <div className="security-row"><b>Methods offered</b><span>{(dash?.methods || []).map(m => m.label.split(' (')[0]).join(' · ')}</span></div>
        <p className="muted">{live ? 'Customers pay on PayMongo\'s hosted page. Card and wallet details never reach this system. Add the webhook below in the PayMongo dashboard so orders flip to Paid automatically.' : 'No PayMongo key is configured, so online payments use a simulated screen. To go live, put your PayMongo secret key in backend/.env (PAYMONGO_SECRET_KEY) and restart the API.'}</p>
        <p className="muted">Webhook URL (event <code>checkout_session.payment.paid</code>): <code>https://YOUR-DOMAIN/api/webhooks/paymongo</code>. It must be a public HTTPS address.</p>
      </article>
      <article className="panel"><div className="security-icon"><Icon name="shield" size={20}/></div><h3>Role-based access</h3>
        <p className="muted">Administrative routes require a valid JWT and an administrator role. Passwords are stored using bcrypt hashing in the prototype backend.</p>
        <div className="security-row"><b>Administrator</b><span className="status ok">MFA enabled</span></div>
        <div className="security-row"><b>Session</b><span>JWT · 4 hours</span></div>
      </article>
    </div>
    <article className="panel" style={{ marginTop: 18 }}><h3>Accessibility audit</h3>
      <div className="audit"><b>Perceivable</b><span>Alt text required; status badges include text.</span></div>
      <div className="audit"><b>Operable</b><span>Keyboard navigation and visible focus indicators.</span></div>
      <div className="audit"><b>Understandable</b><span>Specific validation and recovery messages.</span></div>
      <div className="audit"><b>Robust</b><span>Semantic nav, main, tables, buttons and labels.</span></div>
    </article></section>;
}

createRoot(document.getElementById('root')).render(<App/>);
