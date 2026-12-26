# Inbox Brief

A website where anyone can sign in with their Microsoft account and get an AI summary of the important emails in their Outlook inbox.

## Try it now

Needs Node.js 20.6 or newer.

```
npm install
npm start
```

Open http://localhost:3000. Without keys you see the sample briefing only.

## Turn on real accounts

1. **Microsoft.** In the Microsoft Entra admin center, create an app registration.
   - Supported accounts: any organizational directory and personal Microsoft accounts.
   - Redirect URI (type Web): `http://localhost:3000/auth/callback`
   - API permissions: Microsoft Graph, delegated, `Mail.Read`.
   - Certificates & secrets: create a client secret and copy its value.
2. **Anthropic.** Create an API key in the Claude Console and set a spending limit.
3. Copy `.env.example` to `.env` and fill it in.
4. Run `npm run dev`.

Never commit `.env`.

## Put it online

Use any host that runs Node (one instance) behind HTTPS.

- Set the same variables in the host's settings, with `BASE_URL` as your https address.
- Add `https://your-site/auth/callback` as a second redirect URI in the app registration.
- Start command: `npm start`.

## Before you open it to the public

- **Work accounts.** Many organizations block unverified apps or require an administrator to approve them. Complete Microsoft's publisher verification to reduce this.
- **Privacy policy and terms.** You are handling other people's email. Publish both and link them from the page and the app registration.
- **Cost.** You pay for every summary. `DAILY_LIMIT` caps runs per person, not total spend, so keep a limit on the API key.
- **Scaling.** Sessions and daily counts are held in memory. A restart signs everyone out and resets counts. To run several instances, move both to Redis.

## What it stores

Email text is held in memory only while a summary is being made and is sent to Anthropic for that purpose. Nothing is written to disk. Sign-in tokens stay in the server's memory for up to 8 hours or until sign-out. Logs hold error types, never email content.

## Limits

It reads the 50 newest inbox messages in the chosen period, the first 3,000 characters of each, and no attachments.

## Files

- `server.js`: settings and startup
- `lib/app.js`: routes, sessions, limits
- `lib/auth.js`: Microsoft sign-in
- `lib/mail.js`: reading Outlook
- `lib/ai.js`: the AI instructions, including what counts as important
- `public/`: the page
- `npm test`: automated tests
