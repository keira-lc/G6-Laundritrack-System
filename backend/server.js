const express = require('express');
const cors = require('cors');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const mysql = require('mysql2/promise');
require('dotenv').config();
const payments = require('./payments');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
let webpush = null;
try { webpush = require('web-push'); } catch { console.warn('web-push is not installed. Run "npm install" in backend/ to enable push notifications.'); }

const app = express();
app.use(cors());
app.use(express.json({ verify: (req, res, buf) => { req.rawBody = buf.toString('utf8'); } }));

const PORT = process.env.PORT || 5000;
const JWT_SECRET = process.env.JWT_SECRET || 'dev-only-change-me';
const pool = mysql.createPool({
  host: process.env.DB_HOST || '127.0.0.1',
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || 'laundritrack',
  waitForConnections: true,
  connectionLimit: 10
});

// Delivery pin (Geolocation Web API). Adds the columns automatically if the migration was not run yet,
// so checkout never breaks on an older database.
async function ensureLocationColumns() {
  const wanted = [['delivery_lat', 'DECIMAL(9,6) NULL'], ['delivery_lng', 'DECIMAL(9,6) NULL'], ['location_accuracy_m', 'INT UNSIGNED NULL']];
  const [have] = await pool.query("SELECT COLUMN_NAME name FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='orders'");
  const names = new Set(have.map(r => r.name));
  for (const [name, def] of wanted) if (!names.has(name)) await pool.query(`ALTER TABLE orders ADD COLUMN ${name} ${def}`);
}

// Appointments (Wash & Fold), the Picked-up status and push subscriptions. Added automatically on older databases.
async function ensureBookingSchema() {
  const [cols] = await pool.query("SELECT COLUMN_NAME name, COLUMN_TYPE type FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='orders'");
  const byName = Object.fromEntries(cols.map(c => [c.name, c.type]));
  if (!byName.order_type) {
    await pool.query("ALTER TABLE orders ADD COLUMN order_type ENUM('order','booking') NOT NULL DEFAULT 'order' AFTER order_number");
    // Earlier versions stored Wash & Fold bookings as normal orders: mark the ones that contain a per-kilo line.
    await pool.query("UPDATE orders SET order_type='booking' WHERE id IN (SELECT DISTINCT order_id FROM order_items WHERE unit='kg')");
  }
  if (!String(byName.status || '').includes('Picked-up'))
    await pool.query("ALTER TABLE orders MODIFY status ENUM('Pending','Processing','Shipped','Picked-up','Delivered','Refunded') NOT NULL DEFAULT 'Pending'");
  await pool.query(`CREATE TABLE IF NOT EXISTS push_subscriptions (
    id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    role ENUM('admin','customer') NOT NULL,
    user_id INT UNSIGNED NOT NULL,
    endpoint_hash CHAR(64) NOT NULL,
    endpoint TEXT NOT NULL,
    p256dh VARCHAR(255) NOT NULL,
    auth_key VARCHAR(255) NOT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uq_endpoint (endpoint_hash),
    KEY idx_role_user (role, user_id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
}

async function ensureAdmin() {
  const [rows] = await pool.query('SELECT id FROM admin_users WHERE email=? LIMIT 1', ['admin@laundritrack.local']);
  if (!rows.length) {
    const hash = await bcrypt.hash('Admin@12345', 12);
    await pool.query('INSERT INTO admin_users(full_name,email,password_hash,role,mfa_enabled) VALUES (?,?,?,?,?)', ['LaundriTrack Admin','admin@laundritrack.local',hash,'admin',1]);
  }
}

function auth(req,res,next){
  const h=req.headers.authorization||'';
  const token=h.startsWith('Bearer ')?h.slice(7):null;
  if(!token) return res.status(401).json({message:'Authentication required.'});
  try { req.user=jwt.verify(token,JWT_SECRET); next(); }
  catch { return res.status(401).json({message:'Invalid or expired token.'}); }
}
function adminOnly(req,res,next){
  if(req.user?.role!=='admin') return res.status(403).json({message:'Admin role required.'});
  next();
}
function customerOnly(req,res,next){
  if(req.user?.role!=='customer') return res.status(403).json({message:'Customer account required.'});
  next();
}

app.get('/api/health', async (req,res)=>{
  try { await pool.query('SELECT 1'); res.json({ok:true,service:'GARDEN Laundry Hub API',database:'MySQL/XAMPP',payments:payments.MODE,push:pushEnabled}); }
  catch(e){ res.status(503).json({ok:false,message:'Database connection failed.',error:e.message}); }
});

app.post('/api/auth/login', async (req,res)=>{
  try {
    const {email,password}=req.body;
    const [rows]=await pool.query('SELECT * FROM admin_users WHERE email=? LIMIT 1',[email]);
    const user=rows[0];
    if(!user || !(await bcrypt.compare(password,user.password_hash))) return res.status(401).json({message:'Invalid email or password.'});
    const challenge=jwt.sign({sub:user.id,type:'mfa'},JWT_SECRET,{expiresIn:'5m'});
    res.json({mfaRequired:true,challenge});
  } catch(e){ res.status(500).json({message:'Login failed.',error:e.message}); }
});

app.post('/api/auth/mfa', async (req,res)=>{
  try {
    const {challenge,code}=req.body;
    const c=jwt.verify(challenge,JWT_SECRET);
    if(c.type!=='mfa'||code!=='123456') throw new Error('Invalid MFA');
    const [rows]=await pool.query('SELECT id,full_name,email,role,mfa_enabled FROM admin_users WHERE id=? LIMIT 1',[c.sub]);
    const user=rows[0];
    if(!user) throw new Error('User not found');
    const token=jwt.sign({sub:user.id,email:user.email,role:user.role},JWT_SECRET,{expiresIn:'4h'});
    res.json({token,user:{id:user.id,name:user.full_name,email:user.email,role:user.role,mfaEnabled:!!user.mfa_enabled}});
  } catch { res.status(401).json({message:'Invalid MFA code or expired challenge.'}); }
});

// Customer account API for the storefront. Passwords are stored as bcrypt hashes.
app.post('/api/store/auth/signup', async (req,res)=>{
  const fullName=String(req.body.fullName||'').trim();
  const email=String(req.body.email||'').trim().toLowerCase();
  const password=String(req.body.password||'');
  if(!fullName || !email || !password) return res.status(400).json({message:'Name, email, and password are required.'});
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({message:'Enter a valid email address.'});
  if(password.length<8) return res.status(400).json({message:'Password must be at least 8 characters.'});
  try {
    const [existing]=await pool.query('SELECT id,password_hash,full_name,phone,address FROM customers WHERE LOWER(email)=? LIMIT 1',[email]);
    const passwordHash=await bcrypt.hash(password,12);
    let customerId, phone='', address='';
    if(existing.length) {
      if(existing[0].password_hash) return res.status(409).json({message:'An account with this email already exists. Please sign in.'});
      customerId=existing[0].id; phone=existing[0].phone||''; address=existing[0].address||'';
      await pool.query('UPDATE customers SET full_name=?,password_hash=? WHERE id=?',[fullName,passwordHash,customerId]);
    } else {
      const [created]=await pool.query('INSERT INTO customers(full_name,email,password_hash) VALUES (?,?,?)',[fullName,email,passwordHash]);
      customerId=created.insertId;
    }
    const token=jwt.sign({sub:customerId,email,role:'customer'},JWT_SECRET,{expiresIn:'7d'});
    res.status(201).json({token,user:{id:customerId,fullName,email,phone,address}});
  } catch(e){ res.status(500).json({message:'Could not create your account. Check the database migration and try again.'}); }
});

app.post('/api/store/auth/login', async (req,res)=>{
  const email=String(req.body.email||'').trim().toLowerCase();
  const password=String(req.body.password||'');
  try {
    const [rows]=await pool.query('SELECT id,full_name,email,phone,address,password_hash FROM customers WHERE LOWER(email)=? LIMIT 1',[email]);
    const user=rows[0];
    if(!user || !user.password_hash || !(await bcrypt.compare(password,user.password_hash))) return res.status(401).json({message:'Invalid email or password.'});
    const token=jwt.sign({sub:user.id,email:user.email,role:'customer'},JWT_SECRET,{expiresIn:'7d'});
    res.json({token,user:{id:user.id,fullName:user.full_name,email:user.email,phone:user.phone||'',address:user.address||''}});
  } catch(e){ res.status(500).json({message:'Sign-in failed. Please try again.'}); }
});

app.get('/api/store/auth/me',auth,customerOnly,async(req,res)=>{
  try {
    const [rows]=await pool.query('SELECT id,full_name fullName,email,phone,address,created_at createdAt FROM customers WHERE id=? LIMIT 1',[req.user.sub]);
    if(!rows.length) return res.status(404).json({message:'Customer account not found.'});
    res.json(rows[0]);
  } catch(e){res.status(500).json({message:'Could not load your profile.'});}
});

app.put('/api/store/auth/profile',auth,customerOnly,async(req,res)=>{
  const fullName=String(req.body.fullName||'').trim();
  const phone=String(req.body.phone||'').trim();
  const address=String(req.body.address||'').trim();
  if(!fullName) return res.status(400).json({message:'Full name is required.'});
  try {
    await pool.query('UPDATE customers SET full_name=?,phone=?,address=? WHERE id=?',[fullName,phone||null,address||null,req.user.sub]);
    const [rows]=await pool.query('SELECT id,full_name fullName,email,phone,address,created_at createdAt FROM customers WHERE id=?',[req.user.sub]);
    res.json(rows[0]);
  } catch(e){res.status(500).json({message:'Could not save your profile.'});}
});


// ---------------------------------------------------------------------------
// Web push notifications (VAPID). Keys come from .env, or are generated once and kept in backend/vapid-keys.json.
// ---------------------------------------------------------------------------
function loadVapid() {
  if (!webpush) return null;
  let keys = process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY ? { publicKey: process.env.VAPID_PUBLIC_KEY, privateKey: process.env.VAPID_PRIVATE_KEY } : null;
  const file = path.join(__dirname, 'vapid-keys.json');
  if (!keys) { try { keys = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { keys = null; } }
  if (!keys) { keys = webpush.generateVAPIDKeys(); try { fs.writeFileSync(file, JSON.stringify(keys, null, 2)); } catch { /* keys stay in memory only */ } }
  webpush.setVapidDetails(process.env.VAPID_SUBJECT || 'mailto:admin@laundritrack.local', keys.publicKey, keys.privateKey);
  return keys;
}
const vapid = loadVapid();
const pushEnabled = !!vapid;

function validSubscription(sub) {
  return sub && typeof sub.endpoint === 'string' && /^https:\/\//.test(sub.endpoint) && sub.endpoint.length < 2000
    && sub.keys && typeof sub.keys.p256dh === 'string' && typeof sub.keys.auth === 'string';
}
async function saveSubscription(role, userId, sub) {
  const hash = crypto.createHash('sha256').update(sub.endpoint).digest('hex');
  await pool.query('INSERT INTO push_subscriptions(role,user_id,endpoint_hash,endpoint,p256dh,auth_key) VALUES (?,?,?,?,?,?) ON DUPLICATE KEY UPDATE role=VALUES(role), user_id=VALUES(user_id), p256dh=VALUES(p256dh), auth_key=VALUES(auth_key)', [role, Number(userId), hash, sub.endpoint, sub.keys.p256dh, sub.keys.auth]);
}
async function removeSubscription(role, userId, endpoint) {
  const hash = crypto.createHash('sha256').update(String(endpoint || '')).digest('hex');
  await pool.query('DELETE FROM push_subscriptions WHERE endpoint_hash=? AND role=? AND user_id=?', [hash, role, Number(userId)]);
}
// Sends to every device of one customer, or to every admin when userId is null. Never throws: a failed push must not break an order.
async function sendPush(role, userId, payload) {
  if (!pushEnabled) return;
  try {
    const [subs] = userId == null ? await pool.query('SELECT * FROM push_subscriptions WHERE role=?', [role]) : await pool.query('SELECT * FROM push_subscriptions WHERE role=? AND user_id=?', [role, Number(userId)]);
    const body = JSON.stringify({ icon: '/logo.png', badge: '/favicon.png', ...payload });
    await Promise.all(subs.map(async s => {
      try { await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth_key } }, body, { TTL: 60 * 60 * 24 }); }
      catch (e) { if (e.statusCode === 404 || e.statusCode === 410) await pool.query('DELETE FROM push_subscriptions WHERE id=?', [s.id]); }
    }));
  } catch (e) { console.warn('Push failed:', e.message); }
}
// What the customer reads for each status change.
const STATUS_PUSH = {
  Processing: (n, b) => [b ? 'We are washing your laundry' : 'Your order is being prepared', `${n} is now Processing.`],
  Shipped: n => ['Your order is on its way', `${n} has been shipped.`],
  'Picked-up': (n, b) => [b ? 'Laundry picked up' : 'Order picked up', `${n} was picked up. Thank you for choosing GARDEN Laundry Hub!`],
  Delivered: n => ['Order delivered', `${n} was delivered. Thank you!`],
  Refunded: n => ['Refund processed', `${n} has been refunded.`]
};
async function notifyCustomerOfOrder(orderNumber, kind, extra = {}) {
  try {
    const [[o]] = await pool.query('SELECT customer_id, order_type FROM orders WHERE order_number=?', [orderNumber]);
    if (!o || !o.customer_id) return;
    const booking = o.order_type === 'booking';
    let title, text;
    if (kind === 'paid') { title = 'Payment received'; text = `We received your payment for ${orderNumber}. Thank you!`; }
    else if (STATUS_PUSH[kind]) [title, text] = STATUS_PUSH[kind](orderNumber, booking);
    else return;
    await sendPush('customer', o.customer_id, { title, body: text, tag: 'order-' + orderNumber, data: { page: 'Orders', orderNumber }, ...extra });
  } catch (e) { console.warn('Customer push failed:', e.message); }
}

app.get('/api/push/public-key', (req, res) => res.json({ enabled: pushEnabled, publicKey: vapid ? vapid.publicKey : null }));
for (const [role, base, guards] of [['customer', '/api/store/push', [auth, customerOnly]], ['admin', '/api/push', [auth, adminOnly]]]) {
  app.post(base + '/subscribe', ...guards, async (req, res) => {
    if (!pushEnabled) return res.status(503).json({ message: 'Push notifications are not set up on the server. Run npm install in backend/ and restart.' });
    if (!validSubscription(req.body.subscription)) return res.status(400).json({ message: 'That notification subscription is not valid.' });
    try { await saveSubscription(role, req.user.sub, req.body.subscription); res.status(201).json({ ok: true }); }
    catch (e) { res.status(500).json({ message: 'Could not save the notification subscription.' }); }
  });
  app.post(base + '/unsubscribe', ...guards, async (req, res) => {
    try { await removeSubscription(role, req.user.sub, req.body.endpoint); res.json({ ok: true }); }
    catch (e) { res.status(500).json({ message: 'Could not turn notifications off.' }); }
  });
  app.post(base + '/test', ...guards, async (req, res) => {
    if (!pushEnabled) return res.status(503).json({ message: 'Push notifications are not set up on the server.' });
    await sendPush(role, req.user.sub, { title: 'GARDEN Laundry Hub', body: 'Notifications are working on this device.', tag: 'test', data: { page: 'Orders' } });
    res.json({ ok: true });
  });
}

// ---------------------------------------------------------------------------
// Customer storefront: orders, catalog, payments
// ---------------------------------------------------------------------------
const STORE_URL = (process.env.STORE_URL || 'http://localhost:5173').replace(/\/$/, '');
const r2 = n => Math.round(Number(n) * 100) / 100;
const peso = n => '₱' + Number(n).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// Wash & Fold services are booked by visit date (Philippine time), up to 60 days ahead.
const MAX_BOOKING_DAYS = 60;
const manilaToday = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Manila' });
const addDays = (iso, n) => { const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
function validBookingDate(v) {
  const iso = String(v || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return false;
  const d = new Date(iso + 'T00:00:00Z');
  if (isNaN(d) || d.toISOString().slice(0, 10) !== iso) return false;
  const today = manilaToday();
  return iso >= today && iso <= addDays(today, MAX_BOOKING_DAYS);
}

// Per-kilo items are sold in 0.5 kg steps (minimum set per product); pieces/packs are whole numbers.
function checkQuantity(product, quantity) {
  const unit = product.unit || 'pc';
  const min = Number(product.min_qty || 1);
  if (!Number.isFinite(quantity)) return `Enter a valid quantity for ${product.name}.`;
  if (unit === 'kg') {
    if ((quantity * 2) % 1 !== 0) return `${product.name} is sold in 0.5 kg steps.`;
    if (quantity < min) return `${product.name} has a minimum of ${min} kg.`;
    if (quantity > 50) return `${product.name} is limited to 50 kg per order. Please split larger loads.`;
  } else {
    if (!Number.isInteger(quantity) || quantity < 1) return `${product.name} must be a whole number.`;
    if (quantity > 99) return `${product.name} is limited to 99 per order.`;
  }
  return null;
}

// The shared location from the browser's Geolocation API. It is optional; a bad value is rejected with a clear message.
const PH_BOUNDS = { latMin: 4.5, latMax: 21.5, lngMin: 116, lngMax: 127 };
function parseLocation(v) {
  if (!v || v.lat === undefined || v.lat === null || v.lat === '') return null;
  const lat = Number(v.lat), lng = Number(v.lng), acc = Number(v.accuracy);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180)
    return { error: 'The shared location is not valid. Please try again or type your address.' };
  if (lat < PH_BOUNDS.latMin || lat > PH_BOUNDS.latMax || lng < PH_BOUNDS.lngMin || lng > PH_BOUNDS.lngMax)
    return { error: 'Your shared location is outside the Philippines. We deliver in the Philippines only, so please type your delivery address instead.' };
  return { lat: Math.round(lat * 1e6) / 1e6, lng: Math.round(lng * 1e6) / 1e6, accuracy: Number.isFinite(acc) && acc >= 0 ? Math.min(Math.round(acc), 100000) : null };
}

// Turns coordinates into a readable address using OpenStreetMap Nominatim (free, no key).
// It is only a convenience: if it is offline or busy the customer simply types the address.
let lastGeocode = 0;
app.get('/api/store/geocode/reverse', auth, customerOnly, async (req, res) => {
  const lat = Number(req.query.lat), lng = Number(req.query.lng);
  const loc = parseLocation({ lat, lng });
  if (!loc) return res.status(400).json({ message: 'Latitude and longitude are required.' });
  if (loc.error) return res.status(400).json({ message: loc.error });
  if (Date.now() - lastGeocode < 1100) return res.json({ available: false, address: '' }); // Nominatim allows 1 request per second
  lastGeocode = Date.now();
  const abort = new AbortController(); const timer = setTimeout(() => abort.abort(), 4000);
  try {
    const r = await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=18&lat=${loc.lat}&lon=${loc.lng}`, {
      signal: abort.signal, headers: { 'User-Agent': 'GardenLaundryHub-student-project/1.0', 'Accept-Language': 'en' }
    });
    if (!r.ok) throw new Error('geocoder ' + r.status);
    const d = await r.json();
    res.json({ available: !!d.display_name, address: String(d.display_name || '').slice(0, 255) });
  } catch (e) { res.json({ available: false, address: '' }); }
  finally { clearTimeout(timer); }
});

async function markPaid(orderNumber, ref) {
  const [r] = await pool.query("UPDATE orders SET payment_status='Paid', paid_at=NOW(), payment_ref=COALESCE(?,payment_ref) WHERE order_number=? AND payment_status IN ('Pending','Failed')", [ref || null, orderNumber]);
  if (r.affectedRows > 0) sendPush('admin', null, { title: 'Online payment received', body: `${orderNumber} was paid online.`, tag: 'order-' + orderNumber, data: { page: 'Orders' } });
  return r.affectedRows > 0;
}

async function loadOwnOrder(orderNumber, customerId) {
  const [rows] = await pool.query('SELECT o.*, c.full_name fullName, c.email, c.phone FROM orders o JOIN customers c ON c.id=o.customer_id WHERE o.order_number=? AND o.customer_id=? LIMIT 1', [orderNumber, customerId]);
  return rows[0] || null;
}

async function loadLines(orderId) {
  const [items] = await pool.query("SELECT id, product_name productName, variant_name variant, quantity, unit, unit_price unitPrice, DATE_FORMAT(booking_date,'%Y-%m-%d') bookingDate, discount_pct discountPct, promo_title promoTitle, subtotal FROM order_items WHERE order_id=? ORDER BY id", [orderId]);
  return items.map(i => ({ ...i, quantity: Number(i.quantity), unitPrice: Number(i.unitPrice), discountPct: Number(i.discountPct || 0), subtotal: Number(i.subtotal) }));
}

// Starts a payment for an existing order. Returns what the storefront needs to continue.
async function startPayment(order, lines, customer, method) {
  if (!payments.isOnline(method)) return { method, online: false };
  if (payments.MODE === 'sandbox') return { method, online: true, sandbox: true };
  const { checkoutUrl, sessionId } = await payments.createCheckout({
    order: { orderNumber: order.orderNumber || order.order_number }, lines, customer, method, storeUrl: STORE_URL
  });
  await pool.query('UPDATE orders SET payment_method=?, payment_ref=? WHERE order_number=?', [method, sessionId, order.orderNumber || order.order_number]);
  return { method, online: true, sandbox: false, checkoutUrl };
}

app.get('/api/store/payment-config', (req, res) => {
  res.json({
    mode: payments.MODE, currency: 'PHP', country: 'PH',
    methods: payments.METHODS.map(m => ({ id: m.id, label: m.label, group: m.group, online: !!m.paymongoType }))
  });
});

app.get('/api/store/orders/mine', auth, customerOnly, async (req, res) => {
  try {
    const [orders] = await pool.query('SELECT id,order_number orderNumber,order_type orderType,items_count items,total,status,payment_method paymentMethod,payment_status paymentStatus,tracking_number trackingNumber,address,created_at createdAt FROM orders WHERE customer_id=? ORDER BY id DESC', [req.user.sub]);
    for (const order of orders) {
      order.total = Number(order.total); order.items = Number(order.items);
      order.lines = (await loadLines(order.id)).map(l => ({ name: l.productName, variant: l.variant, quantity: l.quantity, unit: l.unit, unitPrice: l.unitPrice, bookingDate: l.bookingDate, discountPct: l.discountPct, promoTitle: l.promoTitle, subtotal: l.subtotal }));
    }
    res.json(orders);
  } catch (e) { res.status(500).json({ message: 'Could not load your order history.' }); }
});

app.get('/api/store/products', async (req, res) => {
  try {
    const [products] = await pool.query("SELECT id,name,sku,category,price,unit,min_qty,stock,image_key,alt_text FROM products WHERE unit='kg' OR stock > 0 ORDER BY category,name");
    const [variants] = await pool.query('SELECT product_id, variant_name FROM product_variants ORDER BY id');
    res.json(products.map(p => ({
      id: Number(p.id), name: p.name, sku: p.sku, category: p.category, price: Number(p.price),
      unit: p.unit, minQty: Number(p.min_qty), stock: Number(p.stock), imageKey: p.image_key, alt_text: p.alt_text,
      variants: variants.filter(v => Number(v.product_id) === Number(p.id)).map(v => v.variant_name)
    })));
  } catch (e) { res.status(500).json({ message: 'Unable to load the product catalog.' }); }
});

// Promos shown on the storefront: switched on and not yet over. They apply automatically by visit date.
app.get('/api/store/promos', async (req, res) => {
  try {
    const [rows] = await pool.query("SELECT id,title,description,discount_percent pct,DATE_FORMAT(start_date,'%Y-%m-%d') startDate,DATE_FORMAT(end_date,'%Y-%m-%d') endDate FROM promos WHERE active=1 AND end_date>=? ORDER BY start_date", [manilaToday()]);
    res.json(rows.map(r => ({ ...r, description: r.description || '', pct: Number(r.pct) })));
  } catch (e) { res.status(500).json({ message: 'Unable to load promos.' }); }
});

app.get('/api/store/categories', async (req, res) => {
  try { const [rows] = await pool.query("SELECT DISTINCT category FROM products WHERE unit='kg' OR stock > 0 ORDER BY category"); res.json(rows.map(r => r.category)); }
  catch (e) { res.status(500).json({ message: 'Unable to load categories.' }); }
});

app.post('/api/store/orders', auth, customerOnly, async (req, res) => {
  const items = Array.isArray(req.body.items) ? req.body.items : [];
  const method = String(req.body.paymentMethod || 'cod');
  if (!payments.byId(method)) return res.status(400).json({ message: 'Choose a valid payment method.' });
  let customer = {};
  try {
    const [profileRows] = await pool.query('SELECT id,full_name fullName,email,phone,address FROM customers WHERE id=? LIMIT 1', [req.user.sub]);
    if (!profileRows.length) return res.status(401).json({ message: 'Please sign in again before checking out.' });
    customer = { ...profileRows[0], phone: String(req.body.phone || profileRows[0].phone || '').trim(), address: String(req.body.address || profileRows[0].address || '').trim() };
  } catch (e) { return res.status(500).json({ message: 'Could not load your customer profile.' }); }
  if (!customer.fullName?.trim() || !customer.email?.trim() || !customer.phone?.trim())
    return res.status(400).json({ message: 'Full name, email, and phone are required.' });
  const phone = payments.normalizePhPhone(customer.phone);
  if (!phone) return res.status(400).json({ message: 'Enter a valid Philippine mobile number, for example 09171234567 or +639171234567.' });
  customer.phone = phone;
  const loc = parseLocation(req.body.location);
  if (loc && loc.error) return res.status(400).json({ message: loc.error });
  if (!items.length) return res.status(400).json({ message: 'Your cart is empty.' });

  const conn = await pool.getConnection();
  let orderNumber, checked = [], total = 0;
  try {
    await conn.beginTransaction();
    for (const item of items) {
      const productId = Number(item.productId);
      if (!Number.isInteger(productId)) throw Object.assign(new Error('Each item must have a valid product.'), { status: 400 });
      const [rows] = await conn.query('SELECT id,name,price,unit,min_qty,stock FROM products WHERE id=? FOR UPDATE', [productId]);
      const product = rows[0];
      if (!product) throw Object.assign(new Error('A product in your cart is no longer available.'), { status: 409 });
      // Wash & Fold is an appointment, not a purchase: it is booked at /api/store/bookings and never goes through checkout.
      if (product.unit === 'kg') throw Object.assign(new Error(`${product.name} is booked as an appointment. Remove it from your cart and use Book appointment on the shop page.`), { status: 400 });
      const quantity = Number(item.quantity);
      const qtyError = checkQuantity(product, quantity);
      if (qtyError) throw Object.assign(new Error(qtyError), { status: 400 });
      if (Number(product.stock) < quantity) throw Object.assign(new Error(`Not enough stock for ${product.name}. Please update your cart.`), { status: 409 });
      const variant = String(item.variant || '').trim();
      if (variant) {
        const [v] = await conn.query('SELECT id FROM product_variants WHERE product_id=? AND variant_name=? LIMIT 1', [productId, variant]);
        if (!v.length) throw Object.assign(new Error(`The selected variant for ${product.name} is no longer available.`), { status: 409 });
      }
      const unitPrice = Number(product.price), subtotal = r2(unitPrice * quantity);
      total = r2(total + subtotal);
      checked.push({ productId, productName: product.name, quantity, unit: product.unit, unitPrice, subtotal, variant });
    }
    if (method !== 'cod' && !customer.address.trim()) throw Object.assign(new Error('A delivery address is required, unless you choose to pay and pick up at the store.'), { status: 400 });
    if (method !== 'cod' && total < 20) throw Object.assign(new Error('Online payments have a minimum of ₱20.00. Add more to your cart or choose cash payment.'), { status: 400 });
    await conn.query("UPDATE customers SET full_name=?,phone=?,address=COALESCE(NULLIF(?,''),address) WHERE id=?", [customer.fullName.trim(), customer.phone, customer.address.trim(), Number(req.user.sub)]);
    orderNumber = 'LT-' + Date.now().toString().slice(-8) + Math.floor(10 + Math.random() * 90);
    const [order] = await conn.query("INSERT INTO orders(order_number,customer_id,items_count,total,payment_method,status,payment_status,address,delivery_lat,delivery_lng,location_accuracy_m) VALUES (?,?,?,?,?,'Pending','Pending',?,?,?,?)", [orderNumber, Number(req.user.sub), checked.length, total, method, customer.address.trim() || null, loc ? loc.lat : null, loc ? loc.lng : null, loc ? loc.accuracy : null]);
    for (const item of checked) {
      await conn.query('INSERT INTO order_items(order_id,product_id,product_name,variant_name,quantity,unit,unit_price,subtotal) VALUES (?,?,?,?,?,?,?,?)', [order.insertId, item.productId, item.productName, item.variant, item.quantity, item.unit, item.unitPrice, item.subtotal]);
      const [updated] = await conn.query('UPDATE products SET stock=stock-? WHERE id=? AND stock>=?', [item.quantity, item.productId, item.quantity]);
      if (!updated.affectedRows) throw Object.assign(new Error(`Stock changed while placing your order for ${item.productName}. Please try again.`), { status: 409 });
    }
    await conn.commit();
  } catch (e) {
    await conn.rollback();
    conn.release();
    return res.status(e.status || 500).json({ message: e.status ? e.message : 'We could not place your order. Please try again.' });
  }
  conn.release();

  const result = { ok: true, orderNumber, status: 'Pending', items: checked.length, total, paymentMethod: method, paymentStatus: 'Pending', message: 'Your order was placed successfully.' };
  sendPush('admin', null, { title: 'New order ' + orderNumber, body: `${customer.fullName} ordered ${checked.length} item${checked.length === 1 ? '' : 's'} · ${peso(total)} · ${method === 'cod' ? 'pays at the store' : 'online payment'}`, tag: 'order-' + orderNumber, data: { page: 'Orders' } });
  try {
    const pay = await startPayment({ orderNumber }, checked, customer, method);
    Object.assign(result, { online: pay.online, sandbox: !!pay.sandbox, checkoutUrl: pay.checkoutUrl || null });
  } catch (e) {
    // The order is saved either way; the customer can retry from Orders > Pay now.
    Object.assign(result, { online: true, paymentError: 'We saved your order but could not open the payment page. Open Orders and tap "Pay now" to try again.' });
  }
  res.status(201).json(result);
});

// Wash & Fold appointment: no cart, no checkout and no payment. The customer picks a visit date; the shop weighs the laundry and takes cash there.
app.post('/api/store/bookings', auth, customerOnly, async (req, res) => {
  const productId = Number(req.body.productId);
  const bookingDate = String(req.body.bookingDate || '');
  const variant = String(req.body.variant || '').trim();
  if (!Number.isInteger(productId)) return res.status(400).json({ message: 'Choose a service to book.' });
  let customer;
  try {
    const [rows] = await pool.query('SELECT id,full_name fullName,email,phone,address FROM customers WHERE id=? LIMIT 1', [req.user.sub]);
    if (!rows.length) return res.status(401).json({ message: 'Please sign in again before booking.' });
    customer = rows[0];
  } catch (e) { return res.status(500).json({ message: 'Could not load your customer profile.' }); }
  const phone = payments.normalizePhPhone(req.body.phone || customer.phone);
  if (!phone) return res.status(400).json({ message: 'Enter a valid Philippine mobile number, for example 09171234567, so the shop can reach you.' });
  const conn = await pool.getConnection();
  let orderNumber, product, promoTitle = null, pct = 0;
  try {
    await conn.beginTransaction();
    const [rows] = await conn.query("SELECT id,name,price,unit,min_qty FROM products WHERE id=? AND unit='kg'", [productId]);
    product = rows[0];
    if (!product) throw Object.assign(new Error('That service is no longer available.'), { status: 404 });
    if (!validBookingDate(bookingDate)) throw Object.assign(new Error(`Choose a visit date for ${product.name} (today up to ${MAX_BOOKING_DAYS} days ahead).`), { status: 400 });
    if (variant) {
      const [v] = await conn.query('SELECT id FROM product_variants WHERE product_id=? AND variant_name=? LIMIT 1', [productId, variant]);
      if (!v.length) throw Object.assign(new Error(`The selected option for ${product.name} is no longer available.`), { status: 409 });
    }
    const [dupe] = await conn.query("SELECT o.order_number FROM orders o JOIN order_items i ON i.order_id=o.id WHERE o.customer_id=? AND o.order_type='booking' AND o.status<>'Refunded' AND i.product_id=? AND i.booking_date=? LIMIT 1", [Number(req.user.sub), productId, bookingDate]);
    if (dupe.length) throw Object.assign(new Error(`You already have a ${product.name} appointment on that date (${dupe[0].order_number}). Pick another date.`), { status: 409 });
    const [promo] = await conn.query('SELECT title,discount_percent FROM promos WHERE active=1 AND ? BETWEEN start_date AND end_date ORDER BY discount_percent DESC LIMIT 1', [bookingDate]);
    if (promo.length) { pct = Number(promo[0].discount_percent); promoTitle = promo[0].title; }
    await conn.query('UPDATE customers SET phone=? WHERE id=?', [phone, Number(req.user.sub)]);
    orderNumber = 'LT-' + Date.now().toString().slice(-8) + Math.floor(10 + Math.random() * 90);
    // No total: the shop weighs the laundry on the visit date and the customer pays cash there.
    const [order] = await conn.query("INSERT INTO orders(order_number,order_type,customer_id,items_count,total,payment_method,status,payment_status,address) VALUES (?, 'booking', ?, 1, 0, 'cod', 'Pending', 'Pending', ?)", [orderNumber, Number(req.user.sub), customer.address || null]);
    await conn.query('INSERT INTO order_items(order_id,product_id,product_name,variant_name,quantity,unit,unit_price,booking_date,discount_pct,promo_title,subtotal) VALUES (?,?,?,?,?,?,?,?,?,?,0)', [order.insertId, product.id, product.name, variant, Number(product.min_qty || 1), 'kg', Number(product.price), bookingDate, pct, promoTitle]);
    await conn.commit();
  } catch (e) {
    await conn.rollback(); conn.release();
    return res.status(e.status || 500).json({ message: e.status ? e.message : 'We could not save your appointment. Please try again.' });
  }
  conn.release();
  sendPush('admin', null, { title: 'New appointment ' + orderNumber, body: `${customer.fullName} booked ${product.name} for ${bookingDate}.`, tag: 'order-' + orderNumber, data: { page: 'Orders' } });
  res.status(201).json({ ok: true, isBooking: true, orderNumber, status: 'Pending', serviceName: product.name, bookingDate, promoTitle, discountPct: pct, message: 'Your appointment is booked. No payment is needed now.' });
});

// Retry / switch the payment method of an unpaid order.
app.post('/api/store/orders/:orderNumber/pay', auth, customerOnly, async (req, res) => {
  try {
    const order = await loadOwnOrder(req.params.orderNumber, req.user.sub);
    if (!order) return res.status(404).json({ message: 'Order not found.' });
    if (order.order_type === 'booking') return res.status(409).json({ message: 'Appointments are paid in cash at the shop.' });
    if (!['Pending', 'Failed'].includes(order.payment_status) || order.status === 'Refunded') return res.status(409).json({ message: 'This order does not need a payment.' });
    const method = String(req.body.paymentMethod || order.payment_method);
    if (!payments.byId(method)) return res.status(400).json({ message: 'Choose a valid payment method.' });
    if (method === 'cod') { await pool.query("UPDATE orders SET payment_method='cod', payment_status='Pending' WHERE order_number=?", [order.order_number]); return res.json({ ok: true, online: false, paymentMethod: 'cod' }); }
    const lines = await loadLines(order.id);
    const customer = { fullName: order.fullName, email: order.email, phone: payments.normalizePhPhone(order.phone) || order.phone };
    const pay = await startPayment({ orderNumber: order.order_number }, lines, customer, method);
    await pool.query("UPDATE orders SET payment_method=?, payment_status='Pending' WHERE order_number=?", [method, order.order_number]);
    res.json({ ok: true, orderNumber: order.order_number, total: Number(order.total), paymentMethod: method, online: true, sandbox: !!pay.sandbox, checkoutUrl: pay.checkoutUrl || null });
  } catch (e) { res.status(e.status || 500).json({ message: e.status ? e.message : 'Could not start the payment. Please try again.' }); }
});

// Called when the customer returns from the payment page, to confirm the result with the provider.
app.get('/api/store/orders/:orderNumber/payment-status', auth, customerOnly, async (req, res) => {
  try {
    const order = await loadOwnOrder(req.params.orderNumber, req.user.sub);
    if (!order) return res.status(404).json({ message: 'Order not found.' });
    let status = order.payment_status;
    if (status !== 'Paid' && payments.MODE === 'live' && order.payment_ref && order.payment_ref.startsWith('cs_')) {
      const check = await payments.isSessionPaid(order.payment_ref);
      if (check.paid) { await markPaid(order.order_number, check.paymentId); status = 'Paid'; }
    }
    res.json({ orderNumber: order.order_number, total: Number(order.total), paymentMethod: order.payment_method, paymentStatus: status });
  } catch (e) { res.status(500).json({ message: 'Could not check the payment status.' }); }
});

// SANDBOX ONLY: lets you demo the e-wallet/card flow without a PayMongo account. Disabled in live mode.
app.post('/api/store/orders/:orderNumber/sandbox-pay', auth, customerOnly, async (req, res) => {
  if (payments.MODE !== 'sandbox') return res.status(403).json({ message: 'Sandbox payments are disabled because live payments are configured.' });
  try {
    const order = await loadOwnOrder(req.params.orderNumber, req.user.sub);
    if (!order) return res.status(404).json({ message: 'Order not found.' });
    if (req.body.result === 'success') { await markPaid(order.order_number, 'SANDBOX-' + Date.now().toString(36).toUpperCase()); return res.json({ paymentStatus: 'Paid' }); }
    await pool.query("UPDATE orders SET payment_status='Failed' WHERE order_number=? AND payment_status='Pending'", [order.order_number]);
    res.json({ paymentStatus: 'Failed' });
  } catch (e) { res.status(500).json({ message: 'Sandbox payment failed.' }); }
});

// PayMongo webhook (configure it in the PayMongo dashboard: POST /api/webhooks/paymongo, event checkout_session.payment.paid)
app.post('/api/webhooks/paymongo', async (req, res) => {
  if (!payments.verifyWebhook(req.rawBody || '', req.headers['paymongo-signature'])) return res.status(400).json({ message: 'Invalid signature.' });
  try {
    const event = req.body?.data?.attributes;
    if (event?.type === 'checkout_session.payment.paid') {
      const session = event.data?.attributes || {};
      const orderNumber = session.reference_number || session.metadata?.order_number;
      if (orderNumber) await markPaid(orderNumber, session.payments?.[0]?.id);
    }
    res.json({ received: true });
  } catch (e) { res.status(500).json({ message: 'Webhook handling failed.' }); }
});

// ---------------------------------------------------------------------------
// Admin API
// ---------------------------------------------------------------------------
const UNITS = ['kg', 'pc', 'pack'];
const productOut = (p, variants) => ({
  id: Number(p.id), name: p.name, sku: p.sku, category: p.category, price: Number(p.price),
  unit: p.unit, minQty: Number(p.min_qty), stock: Number(p.stock), safetyStock: Number(p.safety_stock),
  imageKey: p.image_key, altText: p.alt_text || '', variants
});

app.get('/api/dashboard', auth, adminOnly, async (req, res) => {
  try {
    const [[rev]] = await pool.query("SELECT COALESCE(SUM(total),0) revenue FROM orders WHERE payment_status='Paid'");
    const [[counts]] = await pool.query("SELECT COUNT(*) orders, SUM(status='Pending') pending, SUM(return_status<>'None') returns, SUM(payment_status='Pending' AND status<>'Refunded' AND order_type='order') unpaid, SUM(order_type='booking') bookings, SUM(order_type='booking' AND status='Pending') pendingBookings FROM orders");
    const [[low]] = await pool.query("SELECT COUNT(*) lowStock FROM products WHERE unit<>'kg' AND stock<=safety_stock");
    const [byMethod] = await pool.query("SELECT payment_method method, COUNT(*) orders, COALESCE(SUM(total),0) amount FROM orders WHERE payment_status='Paid' GROUP BY payment_method ORDER BY amount DESC");
    res.json({
      revenue: Number(rev.revenue), orders: Number(counts.orders), pending: Number(counts.pending || 0),
      unpaid: Number(counts.unpaid || 0), bookings: Number(counts.bookings || 0), pendingBookings: Number(counts.pendingBookings || 0), lowStock: Number(low.lowStock), returns: Number(counts.returns || 0),
      byMethod: byMethod.map(m => ({ method: m.method, orders: Number(m.orders), amount: Number(m.amount) })),
      paymentMode: payments.MODE,
      methods: payments.METHODS.map(m => ({ id: m.id, label: m.label }))
    });
  } catch (e) { res.status(500).json({ message: e.message }); }
});

app.get('/api/products', auth, adminOnly, async (req, res) => {
  try {
    const [products] = await pool.query('SELECT * FROM products ORDER BY id DESC');
    const [variants] = await pool.query('SELECT product_id, variant_name FROM product_variants ORDER BY id');
    res.json(products.map(p => productOut(p, variants.filter(v => Number(v.product_id) === Number(p.id)).map(v => v.variant_name))));
  } catch (e) { res.status(500).json({ message: e.message }); }
});

function validateProduct(p) {
  if (!p.name || !p.sku || !(Number(p.price) > 0)) return 'Name, unique SKU, and a positive price are required.';
  if (!UNITS.includes(p.unit)) return 'Choose how this product is sold: per kilo, per piece, or per pack.';
  if (!(Number(p.minQty) > 0)) return 'Minimum order must be greater than zero.';
  if (Number(p.stock || 0) < 0 || Number(p.safetyStock || 0) < 0) return 'Stock values cannot be negative.';
  if (!Number.isInteger(Number(p.stock || 0)) || !Number.isInteger(Number(p.safetyStock || 0))) return 'Stock must be a whole number (no decimals).';
  return null;
}
const productValues = p => [p.name, p.sku, p.category || 'Uncategorized', Number(p.price), p.unit, Number(p.minQty || 1), Math.round(Number(p.stock || 0)), Math.round(Number(p.safetyStock || 0)), String(p.imageKey || 'basket').slice(0, 40), p.altText || ''];

app.post('/api/products', auth, adminOnly, async (req, res) => {
  const p = req.body; const bad = validateProduct(p);
  if (bad) return res.status(400).json({ message: bad });
  try {
    const [r] = await pool.query('INSERT INTO products(name,sku,category,price,unit,min_qty,stock,safety_stock,image_key,alt_text) VALUES (?,?,?,?,?,?,?,?,?,?)', productValues(p));
    for (const variant of (p.variants || [])) await pool.query('INSERT INTO product_variants(product_id,variant_name) VALUES (?,?)', [r.insertId, variant]);
    res.status(201).json({ ...p, id: r.insertId });
  } catch (e) { if (e.code === 'ER_DUP_ENTRY') return res.status(409).json({ message: 'SKU must be unique.' }); res.status(500).json({ message: e.message }); }
});

app.put('/api/products/:id', auth, adminOnly, async (req, res) => {
  const p = req.body; const bad = validateProduct(p);
  if (bad) return res.status(400).json({ message: bad });
  try {
    const [r] = await pool.query('UPDATE products SET name=?,sku=?,category=?,price=?,unit=?,min_qty=?,stock=?,safety_stock=?,image_key=?,alt_text=? WHERE id=?', [...productValues(p), req.params.id]);
    if (!r.affectedRows) return res.status(404).json({ message: 'Product not found.' });
    await pool.query('DELETE FROM product_variants WHERE product_id=?', [req.params.id]);
    for (const variant of (p.variants || [])) await pool.query('INSERT INTO product_variants(product_id,variant_name) VALUES (?,?)', [req.params.id, variant]);
    const [rows] = await pool.query('SELECT * FROM products WHERE id=?', [req.params.id]);
    const [v] = await pool.query('SELECT variant_name FROM product_variants WHERE product_id=? ORDER BY id', [req.params.id]);
    res.json(productOut(rows[0], v.map(x => x.variant_name)));
  } catch (e) { if (e.code === 'ER_DUP_ENTRY') return res.status(409).json({ message: 'SKU must be unique.' }); res.status(500).json({ message: e.message }); }
});

app.delete('/api/products/:id', auth, adminOnly, async (req, res) => { try { const [r] = await pool.query('DELETE FROM products WHERE id=?', [req.params.id]); if (!r.affectedRows) return res.status(404).json({ message: 'Product not found.' }); res.json({ ok: true }); } catch (e) { res.status(500).json({ message: e.message }); } });

app.get('/api/orders', auth, adminOnly, async (req, res) => {
  try {
    const [rows] = await pool.query("SELECT o.*, COALESCE(c.full_name,'Walk-in Customer') customer, c.phone customerPhone FROM orders o LEFT JOIN customers c ON c.id=o.customer_id ORDER BY o.id DESC");
    const [items] = rows.length ? await pool.query("SELECT id, order_id, product_name name, variant_name variant, quantity, unit, unit_price unitPrice, DATE_FORMAT(booking_date,'%Y-%m-%d') bookingDate, discount_pct discountPct, promo_title promoTitle, subtotal FROM order_items WHERE order_id IN (?) ORDER BY id", [rows.map(o => o.id)]) : [[]];
    res.json(rows.map(o => ({
      ...o, id: o.order_number, orderType: o.order_type, items: o.items_count, payment: o.payment_status, paymentMethod: o.payment_method,
      tracking: o.tracking_number, total: Number(o.total), address: o.address,
      location: o.delivery_lat != null && o.delivery_lng != null ? { lat: Number(o.delivery_lat), lng: Number(o.delivery_lng), accuracy: o.location_accuracy_m != null ? Number(o.location_accuracy_m) : null } : null,
      lines: items.filter(i => i.order_id === o.id).map(i => ({ id: i.id, name: i.name, variant: i.variant, quantity: Number(i.quantity), unit: i.unit, unitPrice: Number(i.unitPrice), bookingDate: i.bookingDate, discountPct: Number(i.discountPct || 0), promoTitle: i.promoTitle, subtotal: Number(i.subtotal) }))
    })));
  } catch (e) { res.status(500).json({ message: e.message }); }
});

// Admin confirms money was received (e.g. cash on delivery) or corrects a payment status.
app.patch('/api/orders/:id/payment', auth, adminOnly, async (req, res) => {
  const status = req.body.status;
  if (!['Pending', 'Paid', 'Failed'].includes(status)) return res.status(400).json({ message: 'Invalid payment status.' });
  try {
    const [r] = await pool.query("UPDATE orders SET payment_status=?, paid_at=IF(?='Paid', COALESCE(paid_at,NOW()), NULL) WHERE order_number=? AND payment_status<>'Refunded'", [status, status, String(req.params.id)]);
    if (!r.affectedRows) return res.status(404).json({ message: 'Order not found, or it was already refunded.' });
    const [rows] = await pool.query('SELECT * FROM orders WHERE order_number=?', [String(req.params.id)]);
    if (status === 'Paid') notifyCustomerOfOrder(String(req.params.id), 'paid');
    res.json(rows[0]);
  } catch (e) { res.status(500).json({ message: e.message }); }
});

// Quick edit of a service rate (for example 1 kg = 250). Customers see the new rate straight away.
app.patch('/api/products/:id/price', auth, adminOnly, async (req, res) => {
  const price = Number(req.body.price);
  if (!(price > 0) || price > 100000) return res.status(400).json({ message: 'Enter a price greater than zero.' });
  try {
    const [r] = await pool.query('UPDATE products SET price=? WHERE id=?', [r2(price), req.params.id]);
    if (!r.affectedRows) return res.status(404).json({ message: 'Product not found.' });
    res.json({ ok: true, price: r2(price) });
  } catch (e) { res.status(500).json({ message: e.message }); }
});

// Promos (admin): the storefront shows them and applies them automatically by visit date.
const PROMO_SQL = "SELECT id,title,description,discount_percent pct,DATE_FORMAT(start_date,'%Y-%m-%d') startDate,DATE_FORMAT(end_date,'%Y-%m-%d') endDate,active FROM promos";
const promoOut = r => ({ id: Number(r.id), title: r.title, description: r.description || '', pct: Number(r.pct), startDate: r.startDate, endDate: r.endDate, active: !!r.active });
function validatePromo(p) {
  if (!String(p.title || '').trim()) return 'Promo name is required.';
  const pct = Number(p.pct);
  if (!(pct > 0 && pct <= 90)) return 'Discount must be between 1% and 90%.';
  const iso = /^\d{4}-\d{2}-\d{2}$/;
  if (!iso.test(String(p.startDate || '')) || !iso.test(String(p.endDate || ''))) return 'Choose a start date and an end date.';
  if (p.endDate < p.startDate) return 'The end date cannot be before the start date.';
  return null;
}
const promoValues = p => [String(p.title).trim().slice(0, 80), String(p.description || '').trim().slice(0, 255) || null, Number(p.pct), p.startDate, p.endDate, p.active === false ? 0 : 1];

app.get('/api/promos', auth, adminOnly, async (req, res) => {
  try { const [rows] = await pool.query(PROMO_SQL + ' ORDER BY start_date DESC'); res.json(rows.map(promoOut)); }
  catch (e) { res.status(500).json({ message: e.message }); }
});
app.post('/api/promos', auth, adminOnly, async (req, res) => {
  const bad = validatePromo(req.body); if (bad) return res.status(400).json({ message: bad });
  try { const [r] = await pool.query('INSERT INTO promos(title,description,discount_percent,start_date,end_date,active) VALUES (?,?,?,?,?,?)', promoValues(req.body)); res.status(201).json({ ok: true, id: r.insertId }); }
  catch (e) { res.status(500).json({ message: e.message }); }
});
app.put('/api/promos/:id', auth, adminOnly, async (req, res) => {
  const bad = validatePromo(req.body); if (bad) return res.status(400).json({ message: bad });
  try {
    const [r] = await pool.query('UPDATE promos SET title=?,description=?,discount_percent=?,start_date=?,end_date=?,active=? WHERE id=?', [...promoValues(req.body), req.params.id]);
    if (!r.affectedRows) return res.status(404).json({ message: 'Promo not found.' });
    res.json({ ok: true });
  } catch (e) { res.status(500).json({ message: e.message }); }
});
app.delete('/api/promos/:id', auth, adminOnly, async (req, res) => {
  try { const [r] = await pool.query('DELETE FROM promos WHERE id=?', [req.params.id]); if (!r.affectedRows) return res.status(404).json({ message: 'Promo not found.' }); res.json({ ok: true }); }
  catch (e) { res.status(500).json({ message: e.message }); }
});

app.delete('/api/products/:id',auth,adminOnly,async(req,res)=>{try{const[r]=await pool.query('DELETE FROM products WHERE id=?',[req.params.id]);if(!r.affectedRows)return res.status(404).json({message:'Product not found.'});res.json({ok:true});}catch(e){res.status(500).json({message:e.message});}});
app.patch('/api/orders/:id/status',auth,adminOnly,async(req,res)=>{
  const allowed=['Pending','Processing','Shipped','Picked-up','Delivered','Refunded'];
  if(!allowed.includes(req.body.status))return res.status(400).json({message:'Invalid order status.'});
  const dbId=String(req.params.id);
  try{
    const[[found]]=await pool.query('SELECT order_type FROM orders WHERE order_number=?',[dbId]);
    if(!found)return res.status(404).json({message:'Order not found.'});
    if(found.order_type==='booking'&&req.body.status==='Shipped')return res.status(400).json({message:'Appointments use Pending, Processing, Picked-up, Delivered and Refunded.'});
    await pool.query("UPDATE orders SET status=?,payment_status=IF(?='Refunded','Refunded',payment_status),return_status=IF(?='Refunded','Refunded',return_status) WHERE order_number=?",[req.body.status,req.body.status,req.body.status,dbId]);
    const[rows]=await pool.query('SELECT * FROM orders WHERE order_number=?',[dbId]);
    notifyCustomerOfOrder(dbId,req.body.status);
    res.json(rows[0]);
  }catch(e){res.status(500).json({message:e.message});}
});

app.post('/api/orders/:id/shipping',auth,adminOnly,async(req,res)=>{
  const dbId=String(req.params.id); const tracking=req.body.tracking||('LTX-'+Math.floor(100000+Math.random()*899999));
  try{
    const[r]=await pool.query("UPDATE orders SET tracking_number=?,status=IF(status IN ('Pending','Processing'),'Shipped',status) WHERE order_number=? AND order_type='order'",[tracking,dbId]);
    if(!r.affectedRows)return res.status(404).json({message:'Order not found. Appointments do not use shipping.'});
    const[rows]=await pool.query('SELECT * FROM orders WHERE order_number=?',[dbId]);
    notifyCustomerOfOrder(dbId,'Shipped');
    res.json(rows[0]);
  }catch(e){res.status(500).json({message:e.message});}
});

app.post('/api/orders/:id/refund',auth,adminOnly,async(req,res)=>{
  const dbId=String(req.params.id);
  try{
    const[r]=await pool.query("UPDATE orders SET status='Refunded',payment_status='Refunded',return_status='Refunded' WHERE order_number=?",[dbId]);
    if(!r.affectedRows)return res.status(404).json({message:'Order not found.'});
    const[rows]=await pool.query('SELECT * FROM orders WHERE order_number=?',[dbId]);
    notifyCustomerOfOrder(dbId,'Refunded');
    res.json(rows[0]);
  }catch(e){res.status(500).json({message:e.message});}
});

app.get('/api/admin/users',auth,adminOnly,async(req,res)=>{try{const[rows]=await pool.query('SELECT id,full_name name,email,role,mfa_enabled mfaEnabled FROM admin_users ORDER BY id');res.json(rows);}catch(e){res.status(500).json({message:e.message});}});
app.post('/api/admin/customers',auth,adminOnly,async(req,res)=>{if(!req.body.fullName)return res.status(400).json({message:'Full Name is required.'});try{const[r]=await pool.query('INSERT INTO customers(full_name,title,gender,pronouns,email,phone,address) VALUES (?,?,?,?,?,?,?)',[req.body.fullName,req.body.title||null,req.body.gender||null,req.body.pronouns||null,req.body.email||null,req.body.phone||null,req.body.address||null]);res.status(201).json({ok:true,message:'Customer profile saved.',customer:{id:r.insertId,...req.body}});}catch(e){res.status(500).json({message:e.message});}});

async function start(){
  try { await pool.query('SELECT 1'); await ensureLocationColumns(); await ensureBookingSchema(); await ensureAdmin(); app.listen(PORT,()=>console.log(`GARDEN Laundry Hub API running on http://localhost:${PORT}`)); }
  catch(e){ console.error('MySQL connection failed:',e.message); console.error('Make sure XAMPP MySQL is running and laundritrack.sql has been imported.'); process.exit(1); }
}
start();
