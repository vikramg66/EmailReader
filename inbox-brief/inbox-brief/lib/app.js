import express from 'express';
import session from 'express-session';
import createMemoryStore from 'memorystore';
import { fileURLToPath } from 'node:url';

const MemoryStore = createMemoryStore(session);
const HOURS_8 = 8 * 60 * 60 * 1000;

// auth, fetchMail and summarize are passed in so tests can replace them.
// auth is null until the Microsoft and Anthropic keys are set.
export function createApp({ auth, fetchMail, summarize, secret, secure, dailyLimit }) {
  const app = express();
  const usage = new Map(); // account id -> { day, count }
  const running = new Set();

  app.disable('x-powered-by');
  if (secure) app.set('trust proxy', 1);

  app.use((req, res, next) => {
    res.set({
      'Content-Security-Policy':
        "default-src 'self'; style-src 'self' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
    });
    if (secure) res.set('Strict-Transport-Security', 'max-age=31536000');
    next();
  });
  app.use(express.static(fileURLToPath(new URL('../public', import.meta.url))));
  app.use(express.json({ limit: '10kb' }));
  app.use(session({
    name: 'brief.sid',
    secret,
    resave: false,
    saveUninitialized: false,
    store: new MemoryStore({ checkPeriod: HOURS_8 }),
    cookie: { httpOnly: true, sameSite: 'lax', secure, maxAge: HOURS_8 },
  }));

  // Browsers cannot add this header across sites, so it blocks forged requests.
  const sameSite = (req, res, next) =>
    req.get('X-Requested-With') === 'inbox-brief' ? next() : res.status(403).json({ error: 'forbidden' });

  app.get('/auth/login', async (req, res) => {
    if (!auth) return res.redirect('/?error=setup');
    const { url, pending } = await auth.begin();
    req.session.pending = pending;
    req.session.save((err) => (err ? res.redirect('/?error=signin') : res.redirect(url)));
  });

  app.get('/auth/callback', async (req, res) => {
    const pending = req.session.pending;
    delete req.session.pending;
    const { code, state, error } = req.query;
    if (error) return res.redirect(error === 'access_denied' ? '/?error=denied' : '/?error=signin');
    if (!auth || !pending || typeof code !== 'string' || state !== pending.state) {
      return res.redirect('/?error=signin');
    }
    try {
      const user = await auth.finish(code, pending.verifier);
      // New session id after sign-in prevents session fixation.
      req.session.regenerate((err) => {
        if (err) return res.redirect('/?error=signin');
        req.session.user = user;
        req.session.save(() => res.redirect('/'));
      });
    } catch (err) {
      console.error('Sign-in failed:', err.errorCode || err.name);
      res.redirect('/?error=signin');
    }
  });

  app.post('/auth/logout', sameSite, (req, res) => {
    req.session.destroy(() => res.clearCookie('brief.sid').json({ ok: true }));
  });

  app.get('/api/me', (req, res) => {
    const user = req.session.user;
    res.set('Cache-Control', 'no-store');
    res.json({ user: user ? { name: user.name, email: user.email } : null });
  });

  app.post('/api/brief', sameSite, async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const user = req.session.user;
    if (!auth || !user) return res.status(401).json({ error: 'signed_out' });

    const days = [1, 3, 7].includes(req.body?.days) ? req.body.days : 1;
    const unreadOnly = req.body?.unreadOnly === true;
    const priorities = String(req.body?.priorities ?? '').slice(0, 500);

    const day = new Date().toISOString().slice(0, 10);
    for (const [id, u] of usage) if (u.day !== day) usage.delete(id);
    const used = usage.get(user.id) ?? { day, count: 0 };
    if (used.count >= dailyLimit) return res.status(429).json({ error: 'daily_limit' });
    if (running.has(user.id)) return res.status(429).json({ error: 'busy' });
    running.add(user.id);

    try {
      let token;
      try {
        token = await auth.token(user);
      } catch {
        delete req.session.user;
        return res.status(401).json({ error: 'signed_out' });
      }

      let mail;
      try {
        mail = await fetchMail(token, { days, unreadOnly });
      } catch (err) {
        console.error('Mail read failed:', err.status || err.name);
        return res.status(502).json({ error: 'mail' });
      }
      const { messages, capped } = mail;
      if (!messages.length) return res.json({ overview: '', items: [], read: 0, capped: false });

      usage.set(user.id, { day, count: used.count + 1 });
      try {
        const brief = await summarize(messages, priorities);
        res.json({ ...brief, read: messages.length, capped });
      } catch (err) {
        // Log the kind of failure only, never email content.
        console.error('Summary failed:', err.status || err.name);
        res.status(502).json({ error: 'ai' });
      }
    } finally {
      running.delete(user.id);
    }
  });

  app.use((err, req, res, next) => {
    console.error('Request failed:', err.name);
    if (res.headersSent) return next(err);
    res.status(err.status || 500).json({ error: 'server' });
  });

  return app;
}
