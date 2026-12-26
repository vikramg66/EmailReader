import { ConfidentialClientApplication, CryptoProvider } from '@azure/msal-node';

const SCOPES = ['Mail.Read'];

// Sign-in for work, school and personal Microsoft accounts.
// Each person's token cache lives only in their own server-side session.
export function createAuth({ clientId, clientSecret, baseUrl }) {
  const redirectUri = `${baseUrl}/auth/callback`;
  const crypto = new CryptoProvider();

  const client = (cache) => {
    const app = new ConfidentialClientApplication({
      auth: {
        clientId,
        clientSecret,
        authority: 'https://login.microsoftonline.com/common',
      },
    });
    if (cache) app.getTokenCache().deserialize(cache);
    return app;
  };

  return {
    async begin() {
      const { verifier, challenge } = await crypto.generatePkceCodes();
      const state = crypto.createNewGuid();
      const url = await client().getAuthCodeUrl({
        scopes: SCOPES,
        redirectUri,
        state,
        codeChallenge: challenge,
        codeChallengeMethod: 'S256',
        prompt: 'select_account',
      });
      return { url, pending: { state, verifier } };
    },

    async finish(code, verifier) {
      const app = client();
      const result = await app.acquireTokenByCode({
        code,
        scopes: SCOPES,
        redirectUri,
        codeVerifier: verifier,
      });
      return {
        id: result.account.homeAccountId,
        email: result.account.username,
        name: result.account.name || result.account.username,
        cache: app.getTokenCache().serialize(),
      };
    },

    // Returns a valid access token, refreshing it when needed.
    async token(user) {
      const app = client(user.cache);
      const account = await app.getTokenCache().getAccountByHomeId(user.id);
      if (!account) throw new Error('No cached account');
      const result = await app.acquireTokenSilent({ account, scopes: SCOPES });
      user.cache = app.getTokenCache().serialize();
      return result.accessToken;
    },
  };
}
