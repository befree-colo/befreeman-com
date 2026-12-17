export const SITEVERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';

/** Check a Turnstile token with Siteverify. Any failure, including the call itself, means "not verified". */
export async function verifyTurnstile(
  token: unknown,
  secret: string | undefined,
  remoteip: string | null,
): Promise<boolean> {
  if (typeof token !== 'string' || !token || token.length > 2048 || !secret) return false;
  const body = new FormData();
  body.append('secret', secret);
  body.append('response', token);
  if (remoteip) body.append('remoteip', remoteip);
  try {
    const res = await fetch(SITEVERIFY_URL, { method: 'POST', body });
    if (!res.ok) return false;
    const outcome = (await res.json()) as { success?: boolean };
    return outcome.success === true;
  } catch {
    return false;
  }
}
