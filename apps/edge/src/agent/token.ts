/** A session token's payload: the session id and when it expires (seconds since the epoch). */
export interface SessionClaims {
  sid: string;
  exp: number;
}

export const SESSION_TTL_S = 2 * 60 * 60;

const encoder = new TextEncoder();

function b64url(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromB64url(s: string): Uint8Array | null {
  try {
    const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/'));
    return Uint8Array.from(bin, (c) => c.charCodeAt(0));
  } catch {
    return null;
  }
}

async function key(secret: string, usage: 'sign' | 'verify'): Promise<CryptoKey> {
  return crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, [
    usage,
  ]);
}

/** `<payload>.<signature>`, both base64url; the payload is `{ sid, exp }` as JSON. */
export async function signSession(claims: SessionClaims, secret: string): Promise<string> {
  const payload = b64url(encoder.encode(JSON.stringify(claims)));
  const sig = new Uint8Array(
    await crypto.subtle.sign('HMAC', await key(secret, 'sign'), encoder.encode(payload)),
  );
  return `${payload}.${b64url(sig)}`;
}

export type SessionCheck = { ok: true; claims: SessionClaims } | { ok: false; reason: 'invalid' | 'expired' };

/** Check a token's signature (in constant time, through WebCrypto) and expiry. */
export async function verifySession(
  token: unknown,
  secret: string,
  nowS = Math.floor(Date.now() / 1000),
): Promise<SessionCheck> {
  if (typeof token !== 'string' || token.length > 512) return { ok: false, reason: 'invalid' };
  const [payload, sig, extra] = token.split('.');
  const sigBytes = sig ? fromB64url(sig) : null;
  if (!payload || !sigBytes || extra !== undefined) return { ok: false, reason: 'invalid' };
  const valid = await crypto.subtle.verify(
    'HMAC',
    await key(secret, 'verify'),
    sigBytes,
    encoder.encode(payload),
  );
  if (!valid) return { ok: false, reason: 'invalid' };
  let claims: SessionClaims;
  try {
    claims = JSON.parse(new TextDecoder().decode(fromB64url(payload) ?? new Uint8Array())) as SessionClaims;
  } catch {
    return { ok: false, reason: 'invalid' };
  }
  if (typeof claims.sid !== 'string' || typeof claims.exp !== 'number')
    return { ok: false, reason: 'invalid' };
  if (claims.exp <= nowS) return { ok: false, reason: 'expired' };
  return { ok: true, claims };
}

/** Compare two secrets without leaking where they differ. */
export async function sameSecret(a: string, b: string): Promise<boolean> {
  const [da, db] = await Promise.all([
    crypto.subtle.digest('SHA-256', encoder.encode(a)),
    crypto.subtle.digest('SHA-256', encoder.encode(b)),
  ]);
  const x = new Uint8Array(da);
  const y = new Uint8Array(db);
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}
