import { upstream } from './relay.mjs';
// Sign-in adapted from Dycool/CoralWeb (see LICENSE-CoralWeb).
import { CLIENT } from './oauth.mjs';

const ACCOUNT = 'https://accounts.nintendo.com/connect/1.0.0/api/';
const NX = 'https://nxapi-znca-api.fancy.org.uk/api/znca/';
const CORAL = 'https://api-lp1.znc.srv.nintendo.net/v4/';
const SERVICE_ID = 5935781783175168;
const json = 'application/json';
const mobile = 'Dalvik/2.1.0 (Linux; U; Android 10; Build/QP1A.190711.020)';

export class ServiceError extends Error {
  constructor(stage, status = 502) {
    super(stage + (status === 429 ? ' is rate limited. Try again later.' : ' failed (HTTP ' + status + ').'));
    this.status = status;
  }
}

// Never propagate upstream error bodies, cookies or credentials to the UI.
async function request(stage, url, headers, body) {
  const response = await upstream(url, {
    method: body ? 'POST' : 'GET', headers, body, redirect: 'error',
    signal: AbortSignal.timeout(25000)
  });
  if (!response.ok) throw new ServiceError(stage, response.status);
  return response;
}
async function data(...args) {
  return (await request(...args)).json();
}
function required(value, stage) {
  if (!value) throw new ServiceError(stage);
  return value;
}
function decode(s) {
  return Uint8Array.from(atob(s.replaceAll('-', '+').replaceAll('_', '/')), c => c.charCodeAt(0));
}
function encode(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(s);
}

async function makeNxapi() {
  const client = await data('nxapi authorization', 'https://nxapi-auth.fancy.org.uk/api/oauth/token',
    { 'User-Agent': 'nso-ootsav/1.0 (+https://github.com/Dycool/nso-ootsav)' },
    new URLSearchParams({ client_id: 'JGN1is1KSmRMOL-g4qmgZA', grant_type: 'client_credentials', scope: 'ca:gf ca:er ca:dr' }));
  const headers = {
    Authorization: 'Bearer ' + required(client.access_token, 'nxapi authorization'),
    'X-znca-Client-Version': 'd8fAZDPzwimzQ7c6', 'X-znca-Platform': 'Android',
    Accept: json, 'User-Agent': 'nso-ootsav/1.0 (+https://github.com/Dycool/nso-ootsav)'
  };
  const { nso_version: version } = await data('nxapi configuration', NX + 'config', headers);
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw new ServiceError('Switch app version lookup');
  const nx = (path, body) => data('nxapi ' + path, NX + path, {
    ...headers, 'X-znca-Version': version, 'Content-Type': json,
    Accept: path === 'decrypt-response' ? 'text/plain' : json
  }, JSON.stringify(body));
  async function coral(path, parameter, token, na_id, coralId) {
    const url = CORAL + path;
    const attestation = await nx('f', {
      hash_method: coralId ? '2' : '1', token, na_id, coral_user_id: coralId
    });
    const timestamp = Number(attestation.timestamp);
    if (!Number.isFinite(timestamp)) throw new ServiceError('nxapi timestamp');
    const encrypted = await nx('encrypt-request', {
      url, token:coralId ? token : null,
      data:JSON.stringify({parameter:{...parameter,
        f:required(attestation.f,'nxapi attestation'),timestamp,
        requestId:required(attestation.request_id,'nxapi request ID')
      }})
    });
    const response = await request('Nintendo ' + path, url, {
      'X-ProductVersion': version, 'X-Platform': 'Android',
      'User-Agent': 'com.nintendo.znca/' + version + '(Android/12)',
      'Content-Type': 'application/octet-stream', Accept: 'application/octet-stream,application/json',
      'Accept-Language': parameter.language || 'en-GB', ...(coralId && { Authorization: 'Bearer ' + token })
    }, decode(required(encrypted.data,'nxapi Coral request')));
    const bytes = new Uint8Array(await response.arrayBuffer());
    const text = new TextDecoder().decode(bytes).trimStart();
    const reply = text.startsWith('{') ? JSON.parse(text) : await nx('decrypt-response', { data: encode(bytes) });
    if (reply.status !== 0 || !reply.result) throw new ServiceError('Nintendo ' + path, 401);
    return reply.result;
  }
  return { coral, version };
}

async function remembered(action,body={}) {
  if(globalThis.location?.origin!=='https://dycool.github.io') throw new ServiceError('Remembered sign-in',400);
  const response=await fetch('https://nso-worker-backend.diogoenes0.workers.dev/api/nso/remember/'+action,{
    method:'POST',credentials:'include',cache:'no-store',redirect:'error',signal:AbortSignal.timeout(25000),
    headers:{'Content-Type':json},body:JSON.stringify(body)
  });
  if(!response.ok) throw new ServiceError('Remembered sign-in',response.status);
  return response.json();
}
export const forget=()=>remembered('forget');

async function exchange({ code, verifier }) {
  if (typeof code !== 'string' || !code || code.length > 2048 || typeof verifier !== 'string' ||
      !/^[\w.~-]{43,128}$/.test(verifier)) throw new ServiceError('Sign-in link validation', 400);
  const session = await data('Nintendo sign-in link', ACCOUNT + 'session_token', { 'User-Agent': mobile, 'Content-Type':'application/x-www-form-urlencoded' },
    new URLSearchParams({ client_id: CLIENT, session_token_code: code, session_token_code_verifier: verifier }));
  const account = await data('Nintendo Account', ACCOUNT + 'token',
    { 'User-Agent': mobile, 'Content-Type': json }, JSON.stringify({
      client_id: CLIENT, session_token: required(session.session_token, 'Nintendo session'),
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer-session-token'
    }));
  return {account,session};
}

export async function login({code,verifier,remember,resume}) {
  let account,session;
  if(resume) {
    const saved=await remembered('resume');
    account={access_token:saved.accessToken,id_token:saved.idToken};
  } else ({account,session}=await exchange({code,verifier}));
  const profile = await data('Nintendo profile', 'https://api.accounts.nintendo.com/2.0.0/users/me', {
    Authorization: 'Bearer ' + required(account.access_token, 'Nintendo Account'),
    'User-Agent': 'NASDKAPI; Android', Accept: json, 'Accept-Language': 'en-GB'
  });
  const { id, language, country, birthday } = profile;
  if (!id || !language || !country || !birthday) throw new ServiceError('Nintendo profile');
  const { coral, version } = await makeNxapi();
  const idToken = required(account.id_token, 'Nintendo Account');
  const result = await coral('Account/Login', {
    naIdToken: idToken, language, naCountry: country, naBirthday: birthday
  }, idToken, id);
  const access = required(result.webApiServerCredential?.accessToken, 'Coral login');
  const service = await coral('Game/GetWebServiceToken', {
    id: SERVICE_ID, registrationToken: ''
  }, access, id, String(required(result.user?.id, 'Coral user')));
  // Only short-lived, game-specific access leaves this request.
  const accessInfo={token:required(service.accessToken,'Zelda Notes'),country,language,version};
  if (remember && session) {
    try {
      const saved=await remembered('save',{sessionToken:session.session_token});
      if(saved.success&&Number.isFinite(saved.expiresAt)) accessInfo.expiresAt=saved.expiresAt;
    } catch { /* A blocked cookie must not interrupt this session. */ }
  }
  return accessInfo;
}
