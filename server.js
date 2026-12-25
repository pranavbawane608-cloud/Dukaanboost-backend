// DukaanBoost AI Global — backend server (zero dependencies, Node 18+)
// Matches the Android app contract in ApiClient.kt exactly.
// Secrets come ONLY from environment variables. No fake AI: if
// GEMINI_API_KEY is unset, AI endpoints return a clear 503 error.
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = process.env.PORT || 3000;
const GEMINI_API_KEY = process.env.GEMINI_API_KEY || '';
const GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-2.0-flash';
const JWT_SECRET = process.env.JWT_SECRET || crypto.randomBytes(32).toString('hex');
const ADMIN_EMAIL = (process.env.ADMIN_EMAIL || '').toLowerCase();
const DATA_FILE = process.env.DATA_FILE || path.join(__dirname, 'data.json');

const PLANS = { free: 10, starter: 100, pro: 500, business: 2000 };
const TOOLS = {
  caption: { title: 'AI Caption Generator', prompt: f =>
    `Write 5 scroll-stopping social media captions (Instagram/Facebook/WhatsApp) for a small Indian shop.\nBusiness: ${f.businessName||''}\nProduct/offer: ${f.product||''}\nTone: ${f.tone||'friendly'}\nLanguage: ${f.language||'mix of Hindi/Marathi and English as suitable'}\nInclude emojis and hashtags. Number each caption. Keep them ready to copy-paste.` },
  poster: { title: 'AI Poster Generator', prompt: f =>
    `Create complete poster copy + a layout brief a print shop/designer can follow.\nBusiness: ${f.businessName||''}\nMain offer: ${f.headline||''}\nStyle: ${f.style||'bold'}\nInclude: headline, sub-headline, offer details, call-to-action, colour palette, font suggestions, layout description.` },
  advertisement: { title: 'AI Advertisement Generator', prompt: f =>
    `Write ad copy for Google/Meta/local promotion for a small Indian business.\nBusiness: ${f.businessName||''}\nAdvertising: ${f.product||''}\nTarget audience: ${f.audience||''}\nGive 3 variants: short, medium, and WhatsApp broadcast style. Include strong call-to-action.` },
  'product-description': { title: 'AI Product Description', prompt: f =>
    `Write a selling product description for a catalogue/online store.\nProduct: ${f.product||''}\nFeatures: ${f.features||''}\nPrice: ${f.price||'not given'}\nInclude a catchy title, benefit-focused description, bullet features, and a closing call-to-action.` },
  campaign: { title: 'AI Marketing Campaign', prompt: f =>
    `Create a day-by-day marketing campaign plan for a small Indian shop.\nBusiness: ${f.businessName||''}\nGoal: ${f.goal||''}\nDuration: ${f.duration||'7 days'}\nFor each day: theme, post idea, caption hook, WhatsApp message, offer idea. Keep it practical and low-budget.` },
  'logo-concept': { title: 'AI Logo Concept', prompt: f =>
    `Give 3 distinct logo concepts a designer can execute.\nBusiness: ${f.businessName||''}\nBusiness type: ${f.industry||''}\nStyle: ${f.style||'modern'}\nFor each: concept idea, symbol description, colour palette with hex codes, typography direction, tagline suggestion.` },
};

// ---------- storage (JSON file; see README about Render free-tier limits) ----------
let db = { users: [], history: [] };
try { db = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8')); } catch (e) { /* fresh */ }
function save() { try { fs.writeFileSync(DATA_FILE, JSON.stringify(db, null, 2)); } catch (e) { console.error('save failed', e.message); } }

// ---------- auth helpers ----------
function hashPassword(pw) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(pw, salt, 64).toString('hex');
  return salt + ':' + hash;
}
function verifyPassword(pw, stored) {
  const [salt, hash] = (stored || '').split(':');
  if (!salt || !hash) return false;
  return crypto.timingSafeEqual(Buffer.from(hash, 'hex'), crypto.scryptSync(pw, salt, 64));
}
const b64url = buf => Buffer.from(buf).toString('base64url');
function signToken(user) {
  const header = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload = b64url(JSON.stringify({ sub: user.id, email: user.email, exp: Math.floor(Date.now()/1000) + 30*24*3600 }));
  const sig = crypto.createHmac('sha256', JWT_SECRET).update(header + '.' + payload).digest('base64url');
  return header + '.' + payload + '.' + sig;
}
function verifyToken(token) {
  try {
    const [h, p, sig] = token.split('.');
    const expect = crypto.createHmac('sha256', JWT_SECRET).update(h + '.' + p).digest('base64url');
    if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expect))) return null;
    const payload = JSON.parse(Buffer.from(p, 'base64url').toString());
    if (payload.exp < Date.now()/1000) return null;
    return db.users.find(u => u.id === payload.sub) || null;
  } catch (e) { return null; }
}
function publicUser(u) {
  return { id: u.id, name: u.name, email: u.email, plan: u.plan || 'free',
           role: (ADMIN_EMAIL && u.email === ADMIN_EMAIL) ? 'admin' : 'user' };
}
function monthKey() { const d = new Date(); return d.getUTCFullYear() + '-' + String(d.getUTCMonth()+1).padStart(2,'0'); }
function usageThisMonth(userId) {
  const mk = monthKey();
  return db.history.filter(h => h.userId === userId && h.month === mk).length;
}

// ---------- Gemini ----------
async function callGemini(prompt) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${GEMINI_API_KEY}`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data.error && data.error.message) || ('Gemini error ' + res.status));
  const text = data.candidates?.[0]?.content?.parts?.map(p => p.text || '').join('').trim();
  if (!text) throw new Error('AI returned an empty response. Please try again.');
  return text;
}

// ---------- HTTP ----------
function send(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization', 'Access-Control-Allow-Methods': 'GET,POST,DELETE,OPTIONS' });
  res.end(body);
}
function readBody(req) {
  return new Promise(resolve => {
    let data = '';
    req.on('data', c => { data += c; if (data.length > 1e6) req.destroy(); });
    req.on('end', () => { try { resolve(JSON.parse(data || '{}')); } catch (e) { resolve({}); } });
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const p = url.pathname.replace(/\/+$/, '') || '/';
  if (req.method === 'OPTIONS') return send(res, 200, {});

  try {
    if (p === '/' || p === '/health') {
      return send(res, 200, { ok: true, service: 'DukaanBoost AI Backend', aiConfigured: !!GEMINI_API_KEY, time: new Date().toISOString() });
    }

    if (p === '/api/auth/signup' && req.method === 'POST') {
      const { name, email, password } = await readBody(req);
      if (!name || !email || !password || password.length < 8)
        return send(res, 400, { error: 'Name, email and a password of at least 8 characters are required.' });
      const em = String(email).toLowerCase().trim();
      if (db.users.some(u => u.email === em)) return send(res, 409, { error: 'Account already exists. Please log in.' });
      const user = { id: crypto.randomUUID(), name: String(name), email: em,
                     passwordHash: hashPassword(password), plan: 'free', createdAt: Date.now() };
      db.users.push(user); save();
      return send(res, 200, { token: signToken(user), user: publicUser(user) });
    }

    if (p === '/api/auth/login' && req.method === 'POST') {
      const { email, password } = await readBody(req);
      const user = db.users.find(u => u.email === String(email || '').toLowerCase().trim());
      if (!user || !verifyPassword(password || '', user.passwordHash))
        return send(res, 401, { error: 'Wrong email or password.' });
      return send(res, 200, { token: signToken(user), user: publicUser(user) });
    }

    // everything below needs auth
    const authHeader = req.headers.authorization || '';
    const user = authHeader.startsWith('Bearer ') ? verifyToken(authHeader.slice(7)) : null;
    if (!user) return send(res, 401, { error: 'Session expired. Please log in again.' });

    if (p === '/api/auth/me' && req.method === 'GET') return send(res, 200, { user: publicUser(user) });

    const aiMatch = p.match(/^\/api\/ai\/([a-z-]+)$/);
    if (aiMatch && req.method === 'POST') {
      const toolId = aiMatch[1];
      const tool = TOOLS[toolId];
      if (!tool) return send(res, 404, { error: 'Unknown AI tool.' });
      if (!GEMINI_API_KEY)
        return send(res, 503, { error: 'AI is not configured on the server yet. The owner must set GEMINI_API_KEY in Render environment variables.' });
      const limit = PLANS[user.plan || 'free'] ?? PLANS.free;
      if (usageThisMonth(user.id) >= limit)
        return send(res, 429, { error: `Monthly limit reached for your ${user.plan || 'free'} plan (${limit}/month). Please upgrade your plan.` });
      const { fields } = await readBody(req);
      const f = fields || {};
      let output;
      try { output = await callGemini(tool.prompt(f)); }
      catch (e) { return send(res, 502, { error: 'AI service error: ' + e.message }); }
      const item = { id: crypto.randomUUID(), userId: user.id, toolId, title: tool.title,
        inputSummary: Object.values(f).find(v => String(v).trim()) || tool.title,
        output, createdAt: Date.now(), month: monthKey() };
      db.history.unshift(item); save();
      return send(res, 200, { id: item.id, output, createdAt: item.createdAt });
    }

    if (p === '/api/history' && req.method === 'GET') {
      const items = db.history.filter(h => h.userId === user.id)
        .map(({ id, toolId, title, inputSummary, output, createdAt }) => ({ id, toolId, title, inputSummary, output, createdAt }));
      return send(res, 200, { items });
    }
    const delMatch = p.match(/^\/api\/history\/(.+)$/);
    if (delMatch && req.method === 'DELETE') {
      db.history = db.history.filter(h => !(h.id === delMatch[1] && h.userId === user.id));
      save();
      return send(res, 200, {});
    }

    if (p === '/api/billing/checkout' && req.method === 'POST') {
      return send(res, 501, { error: 'Online payment is not connected yet. Please contact the owner to activate a plan.' });
    }

    // admin (owner only, via ADMIN_EMAIL)
    if (p.startsWith('/api/admin/')) {
      if (!ADMIN_EMAIL || user.email !== ADMIN_EMAIL) return send(res, 403, { error: 'Admin only.' });
      if (p === '/api/admin/users' && req.method === 'GET') {
        return send(res, 200, { users: db.users.map(u => ({ ...publicUser(u), usageThisMonth: usageThisMonth(u.id), createdAt: u.createdAt })) });
      }
      if (p === '/api/admin/stats' && req.method === 'GET') {
        return send(res, 200, { totalUsers: db.users.length, totalGenerations: db.history.length,
          generationsThisMonth: db.history.filter(h => h.month === monthKey()).length });
      }
      if (p === '/api/admin/set-plan' && req.method === 'POST') {
        const { email, plan } = await readBody(req);
        if (!PLANS.hasOwnProperty(plan)) return send(res, 400, { error: 'Plan must be free, starter, pro or business.' });
        const target = db.users.find(u => u.email === String(email || '').toLowerCase().trim());
        if (!target) return send(res, 404, { error: 'User not found.' });
        target.plan = plan; save();
        return send(res, 200, { user: publicUser(target) });
      }
    }

    return send(res, 404, { error: 'Not found.' });
  } catch (e) {
    console.error(e);
    return send(res, 500, { error: 'Server error. Please try again.' });
  }
});

server.listen(PORT, () => console.log(`DukaanBoost backend listening on port ${PORT} (AI configured: ${!!GEMINI_API_KEY})`));
