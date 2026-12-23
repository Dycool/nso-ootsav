export const CLIENT = '71b963c1b7b6d119';
const redirect = 'npf' + CLIENT + '://auth';
const url64 = bytes => btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
const random = () => url64(crypto.getRandomValues(new Uint8Array(38)));

export async function begin() {
  const verifier = random(), state = random();
  const challenge = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  const params = new URLSearchParams({
    state, redirect_uri: redirect, client_id: CLIENT, scope: 'openid user user.birthday user.screenName',
    response_type: 'session_token_code', session_token_code_challenge: url64(new Uint8Array(challenge)),
    session_token_code_challenge_method: 'S256', theme: 'login_form'
  });
  return { url: 'https://accounts.nintendo.com/connect/1.0.0/authorize?' + params, state, verifier };
}

export function complete(link, pending) {
  const error = new Error('Copy the “Select this person” link from the latest Nintendo sign-in tab.');
  let url;
  try { url = new URL(link.trim()); } catch { throw error; }
  const params = new URLSearchParams(url.hash ? url.hash.slice(1) : url.search);
  const code = params.get('session_token_code');
  if (!pending || url.protocol + '//' + url.host !== redirect || !code ||
      params.get('state') !== pending.state) throw error;
  return { code, verifier: pending.verifier };
}
