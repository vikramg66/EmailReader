import { randomBytes } from 'node:crypto';
import { createApp } from './lib/app.js';
import { createAuth } from './lib/auth.js';
import { createAI } from './lib/ai.js';
import { fetchMail } from './lib/mail.js';

const env = process.env;
const port = Number(env.PORT) || 3000;
const baseUrl = (env.BASE_URL || `http://localhost:${port}`).replace(/\/$/, '');
const secure = baseUrl.startsWith('https://');
const configured = Boolean(env.MS_CLIENT_ID && env.MS_CLIENT_SECRET && env.ANTHROPIC_API_KEY);

if (secure && !env.SESSION_SECRET) {
  console.error('Set SESSION_SECRET before running on a public address.');
  process.exit(1);
}
if (!configured) console.warn('Keys missing: only the sample briefing will work. See README.md.');

const app = createApp({
  auth: configured
    ? createAuth({ clientId: env.MS_CLIENT_ID, clientSecret: env.MS_CLIENT_SECRET, baseUrl })
    : null,
  summarize: configured
    ? createAI({ apiKey: env.ANTHROPIC_API_KEY, model: env.ANTHROPIC_MODEL || 'claude-sonnet-5-6' })
    : null,
  fetchMail,
  secret: env.SESSION_SECRET || randomBytes(32).toString('hex'),
  secure,
  dailyLimit: Number(env.DAILY_LIMIT) || 20,
});

app.listen(port, () => console.log(`Inbox Brief is running at ${baseUrl}`));
