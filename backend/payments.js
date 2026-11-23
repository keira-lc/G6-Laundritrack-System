// Online payments for the Philippines (PHP only).
//
// LIVE mode  : set PAYMONGO_SECRET_KEY in backend/.env. Checkout is hosted by PayMongo, so
//              card numbers and e-wallet logins never touch this server.
// SANDBOX    : with no key, the storefront shows a clearly-labelled test payment screen so the
//              whole flow can be demonstrated without real money.
const crypto = require('crypto');

const SECRET = process.env.PAYMONGO_SECRET_KEY || '';
const WEBHOOK_SECRET = process.env.PAYMONGO_WEBHOOK_SECRET || '';
const MODE = SECRET ? 'live' : 'sandbox';

// id            -> what the storefront sends
// paymongoType  -> PayMongo payment_method_types value (null = not an online method)
const METHODS = [
  { id: 'gcash',   label: 'GCash',            group: 'E-wallet',      paymongoType: 'gcash' },
  { id: 'maya',    label: 'Maya',             group: 'E-wallet',      paymongoType: 'paymaya' },
  { id: 'grabpay', label: 'GrabPay',          group: 'E-wallet',      paymongoType: 'grab_pay' },
  { id: 'card',    label: 'Credit / Debit card (Visa, Mastercard)', group: 'Card', paymongoType: 'card' },
  { id: 'cod',     label: 'Cash on delivery / pay at pickup',       group: 'Cash', paymongoType: null }
];

const byId = id => METHODS.find(m => m.id === id);
const isOnline = id => !!byId(id)?.paymongoType;

// Philippine mobile numbers: 09XXXXXXXXX, +639XXXXXXXXX or 639XXXXXXXXX
function normalizePhPhone(input) {
  const digits = String(input || '').replace(/[\s\-()]/g, '');
  const m = digits.match(/^(?:\+?63|0)(9\d{9})$/);
  return m ? '0' + m[1] : null;
}

const authHeader = () => 'Basic ' + Buffer.from(SECRET + ':').toString('base64');

async function paymongo(path, options = {}) {
  const res = await fetch('https://api.paymongo.com/v1' + path, {
    ...options,
    headers: { 'Content-Type': 'application/json', Accept: 'application/json', Authorization: authHeader(), ...(options.headers || {}) }
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const detail = body?.errors?.[0]?.detail || `PayMongo returned HTTP ${res.status}.`;
    const err = new Error(detail); err.status = 502; throw err;
  }
  return body;
}

// Creates a hosted checkout page for one order. Returns { checkoutUrl, sessionId }.
async function createCheckout({ order, lines, customer, method, storeUrl }) {
  const type = byId(method)?.paymongoType;
  if (!type) throw new Error('That payment method is not an online method.');
  const cents = n => Math.round(Number(n) * 100);
  // PayMongo line-item quantities must be whole numbers, so per-kilo lines are sent as one line
  // whose name carries the weight and whose amount is already the full line subtotal.
  const line_items = lines.map(l => ({
    currency: 'PHP',
    amount: cents(l.subtotal),
    quantity: 1,
    name: `${l.productName}${l.variant ? ' (' + l.variant + ')' : ''} - ${l.quantity} ${l.unit} x PHP ${Number(l.unitPrice).toFixed(2)}`.slice(0, 250)
  }));
  const body = {
    data: { attributes: {
      billing: { name: customer.fullName, email: customer.email, phone: customer.phone },
      line_items,
      payment_method_types: [type],
      description: `GARDEN Laundry Hub order ${order.orderNumber}`,
      reference_number: order.orderNumber,
      send_email_receipt: false,
      show_description: true,
      show_line_items: true,
      success_url: `${storeUrl}/?payment=success&order=${encodeURIComponent(order.orderNumber)}`,
      cancel_url: `${storeUrl}/?payment=cancelled&order=${encodeURIComponent(order.orderNumber)}`,
      metadata: { order_number: order.orderNumber }
    } }
  };
  const out = await paymongo('/checkout_sessions', { method: 'POST', body: JSON.stringify(body) });
  return { checkoutUrl: out.data.attributes.checkout_url, sessionId: out.data.id };
}

// Asks PayMongo whether a checkout session has been paid.
async function isSessionPaid(sessionId) {
  const out = await paymongo('/checkout_sessions/' + encodeURIComponent(sessionId));
  const a = out.data.attributes || {};
  const payments = Array.isArray(a.payments) ? a.payments : [];
  const paidPayment = payments.find(p => p.attributes?.status === 'paid');
  const intentOk = a.payment_intent?.attributes?.status === 'succeeded';
  return { paid: !!paidPayment || intentOk, paymentId: paidPayment?.id || null };
}

// PayMongo-Signature header looks like: t=1700000000,te=<hmac>,li=<hmac>
function verifyWebhook(rawBody, header) {
  if (!WEBHOOK_SECRET || !header) return false;
  const parts = Object.fromEntries(String(header).split(',').map(p => p.split('=')));
  const expected = crypto.createHmac('sha256', WEBHOOK_SECRET).update(`${parts.t}.${rawBody}`).digest('hex');
  const given = parts.li || parts.te || '';
  const a = Buffer.from(expected), b = Buffer.from(given);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

module.exports = { MODE, METHODS, byId, isOnline, normalizePhPhone, createCheckout, isSessionPaid, verifyWebhook };
