const $ = (id) => document.getElementById(id);

const ERRORS = {
  setup: 'Sign-in is not set up yet. The site owner needs to add the keys described in the README.',
  denied: 'You did not allow access, or your organization requires an administrator to approve this app first.',
  signin: 'Sign-in did not finish. Please try again. If it is a work account, your administrator may need to approve this app.',
  daily_limit: 'You have reached today\'s limit. It resets at midnight UTC.',
  busy: 'A summary is already running for your account. Give it a moment.',
  mail: 'Outlook could not be read right now. Please try again in a few minutes.',
  ai: 'Your mail was read, but the summary failed. Please try again.',
  server: 'Something went wrong. Please try again.',
};

const hoursAgo = (h) => new Date(Date.now() - h * 3600000).toISOString();
const SAMPLE = {
  read: 34,
  overview: 'Two people are waiting on you today: Dana needs the signed lease, and Marcus needs a yes or no on Thursday\'s demo.',
  items: [
    { group: 'act', from: 'Dana Whitfield', subject: 'Lease renewal, signature needed', received: hoursAgo(2), summary: 'The renewal keeps your rent at $1,850 for 12 months. The offer lapses if the signed copy is not back in time.', action: 'Sign and return the lease', due: 'Today, 5 PM' },
    { group: 'act', from: 'Marcus Oyelaran', subject: 'Can you present on Thursday?', received: hoursAgo(5), summary: 'The client moved the demo up a week. Marcus wants you to run the 15-minute product section.', action: 'Tell Marcus yes or no', due: 'Tomorrow morning' },
    { group: 'know', from: 'Lakeside Elementary', subject: 'Early dismissal on Friday', received: hoursAgo(9), summary: 'School ends at 12:30 on Friday for teacher training. Buses run on the early schedule.', action: null, due: null },
  ],
};

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text; // Email and AI text is never treated as HTML.
  return node;
}

function notice(code) {
  $('notice').hidden = !code;
  $('notice').textContent = code ? ERRORS[code] || ERRORS.server : '';
}

function card(item) {
  const article = el('article');
  const from = el('div', 'from', item.from);
  const time = el('time', '', new Date(item.received).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' }));
  time.dateTime = item.received;
  from.append(time);
  const body = el('div');
  body.append(el('h3', '', item.subject), el('p', '', item.summary));
  if (item.action || item.due) {
    const line = el('p', 'action', item.action || '');
    if (item.due) line.append(item.action ? ' · ' : '', el('span', 'due', `Due: ${item.due}`));
    body.append(line);
  }
  if (item.link?.startsWith('https://')) {
    const a = el('a', '', 'Open in Outlook');
    a.href = item.link;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    body.append(a);
  }
  article.append(from, body);
  return article;
}

function render(brief, sample) {
  const main = $('brief');
  main.replaceChildren();
  if (!brief.read) {
    main.append(el('p', 'overview', 'No emails match. Try looking back further.'));
    return;
  }
  const count = `${brief.items.length} important of ${brief.read} emails read`;
  main.append(el('p', 'meta', sample ? `Sample briefing: ${count}` : count + (brief.capped ? '. Only the 50 newest were read.' : '')));
  main.append(el('p', 'overview', brief.overview || 'Here is what stood out.'));
  for (const [group, title] of [['act', 'Needs you'], ['know', 'Good to know']]) {
    const items = brief.items.filter((i) => i.group === group);
    if (!items.length) continue;
    const section = el('section', 'group');
    section.append(el('h2', '', title), ...items.map(card));
    main.append(section);
  }
}

function showSignedOut() {
  $('welcome').hidden = $('how').hidden = false;
  $('controls').hidden = $('account').hidden = true;
  render(SAMPLE, true);
}

function post(url, body) {
  return fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'inbox-brief' },
    body: JSON.stringify(body ?? {}),
  });
}

$('form').addEventListener('submit', async (e) => {
  e.preventDefault();
  notice();
  const priorities = $('priorities').value.trim();
  try { localStorage.setItem('priorities', priorities); } catch {}
  const run = $('run');
  run.disabled = true;
  run.textContent = 'Reading your inbox…';
  $('brief').replaceChildren(el('p', 'overview', 'Reading and sorting your mail. This can take up to a minute.'));
  try {
    const res = await post('/api/brief', {
      days: Number(new FormData(e.target).get('days')),
      unreadOnly: $('unread').checked,
      priorities,
    });
    const data = await res.json();
    if (res.ok) render(data, false);
    else if (res.status === 401) { showSignedOut(); notice('signin'); }
    else { $('brief').replaceChildren(); notice(data.error); }
  } catch {
    $('brief').replaceChildren();
    notice('server');
  } finally {
    run.disabled = false;
    run.textContent = 'Summarize my inbox';
  }
});

$('logout').addEventListener('click', async () => {
  try {
    const res = await post('/auth/logout');
    if (!res.ok) throw new Error();
    try { localStorage.removeItem('priorities'); } catch {}
    location.href = '/';
  } catch { notice('server'); }
});

(async () => {
  const error = new URLSearchParams(location.search).get('error');
  if (error) { notice(error); history.replaceState(null, '', '/'); }
  try { $('priorities').value = localStorage.getItem('priorities') || ''; } catch {}
  let user = null;
  try { user = (await (await fetch('/api/me')).json()).user; } catch {}
  if (!user) return showSignedOut();
  $('controls').hidden = $('account').hidden = false;
  $('email').textContent = user.email;
  $('hello').textContent = `Hello, ${user.name.split(' ')[0]}`;
  $('brief').append(el('p', 'overview', 'Choose how far back to look, then press Summarize.'));
})();
