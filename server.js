const path = require('path');
const crypto = require('crypto');
const express = require('express');
const session = require('express-session');
const { query, one, init, hashPassword, secret } = require('./db');
const lib = require('./lib');

const app = express();
let API_KEY;
const INVALID = 'Enter a valid Sri Lanka mobile number, e.g. 0771234567';

app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));
if (process.env.TRUST_PROXY) app.set('trust proxy', 1);
app.use(express.static(path.join(__dirname, 'public')));
app.use(express.urlencoded({ extended: false, limit: '200kb' }));
app.use(express.json({ limit: '200kb' }));

const same = (a, b) => {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};

/* ---------- Public API (X-API-Key header) ---------- */
const api = express.Router();
api.use((req, res, next) => same(req.get('x-api-key') || '', API_KEY)
  ? next() : res.status(401).json({ success: false, error: 'Invalid or missing API key' }));

async function apiCheck(req, res) {
  const msisdn = lib.normalize(req.body?.msisdn ?? req.query.msisdn);
  if (!msisdn) return res.status(400).json({ success: false, error: INVALID });
  res.json({ success: true, ...await lib.checkNumber(msisdn, 'api') });
}
api.get('/check', apiCheck);
api.post('/check', apiCheck);
api.post('/numbers', async (req, res) => {
  const msisdn = lib.normalize(req.body?.msisdn);
  if (!msisdn) return res.status(400).json({ success: false, error: INVALID });
  res.json({ success: true, ...await lib.addBad(msisdn, req.body.reason || '') });
});
api.get('/stats/daily', async (req, res) => res.json({ success: true, days: await lib.dailyStats(90) }));
app.use('/api/v1', api);

/* ---------- Web panel ---------- */
let sessions;
app.use((req, res, next) => sessions(req, res, next));

app.use((req, res, next) => {
  res.locals.user = req.session.user || null;
  res.locals.isAdmin = req.session.role === 'admin';
  res.locals.csrf = req.session.csrf || '';
  res.locals.path = req.path;
  res.locals.flash = req.session.flash || null;
  delete req.session.flash;
  next();
});

// Simple login throttle: 5 failures per IP, then wait 5 minutes
const fails = new Map();

app.get('/login', (req, res) => req.session.user ? res.redirect('/') : res.render('login', { error: null }));
app.post('/login', async (req, res) => {
  const f = fails.get(req.ip);
  if (f && f.count >= 5 && Date.now() - f.at < 5 * 60e3)
    return res.status(429).render('login', { error: 'Too many attempts. Try again in 5 minutes.' });

  const { username = '', password = '' } = req.body || {};
  const u = await one('SELECT * FROM users WHERE username=?', [String(username)]);
  if (!u || !same(hashPassword(String(password), u.salt), u.hash)) {
    fails.set(req.ip, { count: f && Date.now() - f.at < 5 * 60e3 ? f.count + 1 : 1, at: Date.now() });
    return res.status(401).render('login', { error: 'Wrong username or password' });
  }
  fails.delete(req.ip);
  req.session.regenerate(() => {
    req.session.user = u.username;
    req.session.role = u.role;
    req.session.csrf = crypto.randomBytes(24).toString('hex');
    res.redirect('/');
  });
});

// Everything below needs login; every POST needs the CSRF token
app.use((req, res, next) => {
  if (!req.session.user) return res.redirect('/login');
  if (req.method === 'POST' && !same(req.body?._csrf || req.get('x-csrf-token') || '', req.session.csrf))
    return res.status(403).send('Session expired. Reload the page and try again.');
  next();
});

const adminOnly = (req, res, next) =>
  req.session.role === 'admin' ? next() : res.status(403).send('Only the admin can do this.');

app.post('/logout', (req, res) => req.session.destroy(() => res.redirect('/login')));

// From/To filter; defaults to the current month so far
function dateRange(query) {
  const valid = (d) => /^\d{4}-\d{2}-\d{2}$/.test(d || '');
  let to = valid(query.to) ? query.to : lib.today();
  let from = valid(query.from) ? query.from : to.slice(0, 8) + '01';
  if (from > to) [from, to] = [to, from];
  return { from, to };
}

app.get('/', async (req, res) => {
  const { from, to } = dateRange(req.query);
  const listed = (await one('SELECT COUNT(*) n FROM bad_numbers')).n;
  res.render('overview', { from, to, listed, ...await lib.rangeStats(from, to) });
});

app.get('/check', async (req, res) => {
  const recent = await query('SELECT * FROM checks ORDER BY id DESC LIMIT 8');
  res.render('check', { stats: await lib.todayStats(), recent });
});

app.post('/check', async (req, res) => {
  const msisdn = lib.normalize(req.body.msisdn);
  if (!msisdn) return res.status(400).json({ error: INVALID });
  res.json({ ...await lib.checkNumber(msisdn, 'web'), stats: await lib.todayStats() });
});

app.get('/numbers', async (req, res) => {
  const q = String(req.query.q || '').replace(/\D/g, '').replace(/^0/, '');
  const rows = (await query('SELECT * FROM bad_numbers WHERE msisdn LIKE ? ORDER BY complaints DESC, msisdn LIMIT 500',
    [`%${q}%`])).map(r => ({ ...r, status: lib.statusFor(r.complaints), operator: lib.operator(r.msisdn) }));
  res.render('numbers', { rows, q: String(req.query.q || ''), veryBadAt: lib.VERY_BAD_AT });
});

app.post('/numbers', async (req, res) => {
  const msisdn = lib.normalize(req.body.msisdn);
  if (!msisdn) req.session.flash = { type: 'error', text: INVALID };
  else {
    const r = await lib.addBad(msisdn, req.body.reason || '');
    req.session.flash = { type: 'ok', text: `${msisdn} saved. Complaints: ${r.complaints}` };
  }
  res.redirect('/numbers');
});

app.post('/numbers/bulk', async (req, res) => {
  const lines = String(req.body.list || '').split(/\r?\n/).filter(l => l.trim());
  let added = 0;
  const skipped = [];
  for (const line of lines) {
    const [number, ...reason] = line.split(',');
    const msisdn = lib.normalize(number);
    if (msisdn) { await lib.addBad(msisdn, reason.join(',')); added++; }
    else skipped.push(line.trim());
  }
  req.session.flash = {
    type: skipped.length ? 'error' : 'ok',
    text: `Added ${added}, skipped ${skipped.length}` + (skipped.length ? `: ${skipped.slice(0, 5).join(' | ')}` : '')
  };
  res.redirect('/numbers');
});

app.post('/numbers/delete', adminOnly, async (req, res) => {
  await query('DELETE FROM bad_numbers WHERE msisdn=?', [String(req.body.msisdn)]);
  req.session.flash = { type: 'ok', text: `${req.body.msisdn} removed` };
  res.redirect('/numbers');
});

app.get('/daily.csv', async (req, res) => {
  const { from, to } = dateRange(req.query);
  const rows = (await lib.rangeStats(from, to)).days.map(d => [d.day, d.total, d.good, d.bad, d.very_bad, d.api].join(','));
  res.attachment(`complain-box-${from}-to-${to}.csv`).send(['date,total,good,bad,very_bad,via_api', ...rows].join('\n'));
});

app.get('/api-docs', adminOnly, (req, res) =>
  res.render('api', { apiKey: API_KEY, base: `${req.protocol}://${req.get('host')}` }));

const PORT = process.env.PORT || 3000;

async function start() {
  await init();
  API_KEY = process.env.API_KEY || await secret('api_key');
  sessions = session({
    secret: process.env.SESSION_SECRET || await secret('session'),
    resave: false,
    saveUninitialized: false,
    cookie: { httpOnly: true, sameSite: 'lax', maxAge: 8 * 3600e3, secure: process.env.COOKIE_SECURE === '1' }
  });
  app.listen(PORT, () => console.log(`Portal running on http://localhost:${PORT}`));
}

start().catch(err => {
  console.error('Cannot connect to MySQL. Check that it is running and the DB_ lines in .env.');
  console.error(err.code || '', err.message);
  process.exit(1);
});
