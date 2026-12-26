const MAX_MESSAGES = 50;
const MAX_BODY = 3000;

export class MailError extends Error {
  constructor(status) {
    super(`Microsoft Graph returned ${status}`);
    this.status = status;
  }
}

// Reads recent inbox mail. Read-only: nothing is marked read, moved or sent.
export async function fetchMail(token, { days, unreadOnly }, fetchFn = fetch) {
  const since = new Date(Date.now() - days * 86400000).toISOString();
  const filter = [`receivedDateTime ge ${since}`];
  if (unreadOnly) filter.push('isRead eq false');

  const query = new URLSearchParams({
    $filter: filter.join(' and '),
    $orderby: 'receivedDateTime desc',
    $top: String(MAX_MESSAGES),
    $select:
      'subject,from,receivedDateTime,importance,flag,isRead,webLink,body,bodyPreview',
  });
  const res = await fetchFn(
    `https://graph.microsoft.com/v1.0/me/mailFolders/inbox/messages?${query}`,
    {
      headers: {
        Authorization: `Bearer ${token}`,
        Prefer: 'outlook.body-content-type="text"',
      },
      signal: AbortSignal.timeout(30000),
    },
  );
  if (!res.ok) throw new MailError(res.status);
  const data = await res.json();

  return {
    messages: data.value.map((m) => ({
      subject: m.subject || '(no subject)',
      from: m.from?.emailAddress?.name || m.from?.emailAddress?.address || 'Unknown sender',
      address: m.from?.emailAddress?.address || '',
      received: m.receivedDateTime,
      highImportance: m.importance === 'high',
      flagged: m.flag?.flagStatus === 'flagged',
      unread: !m.isRead,
      link: m.webLink,
      body: (m.body?.content || m.bodyPreview || '').replace(/\s+/g, ' ').slice(0, MAX_BODY),
    })),
    // More mail matched than we read, so the page can say so.
    capped: Boolean(data['@odata.nextLink']),
  };
}
