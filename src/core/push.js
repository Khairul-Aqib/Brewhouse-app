// Web push: how a notification reaches your phone, even with the page closed. It goes through the phone
// browser's push service (Google's, for Chrome), encrypted so that only your phone can read it.
// Follows RFC 8291 (encryption) and RFC 8292 (who is sending).
import { createCipheriv, createECDH, createPrivateKey, generateKeyPairSync, hkdfSync, randomBytes, sign } from 'node:crypto';

// A paired phone chooses the address messages go to, so only the browsers' own push services are accepted.
const SERVICES = /^(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|([a-z0-9-]+\.)*push\.apple\.com|([a-z0-9-]+\.)*notify\.windows\.com)$/;
const bytes = (text) => Buffer.from(String(text), 'base64url');

export function subscriptionOf(value) {
  let url;
  try { url = new URL(value?.endpoint); } catch { return null; }
  const { p256dh, auth } = value.keys ?? {};
  if (url.protocol !== 'https:' || url.port || url.username || !SERVICES.test(url.hostname) || url.href.length > 1000) return null;
  if (bytes(p256dh).length !== 65 || bytes(auth).length !== 16) return null;
  return { endpoint: url.href, keys: { p256dh, auth } };
}

// This PC's name tag with the push services, made once and kept with the paired phones.
export function pushKeys() {
  const jwk = generateKeyPairSync('ec', { namedCurve: 'prime256v1' }).privateKey.export({ format: 'jwk' });
  return { publicKey: Buffer.concat([Buffer.from([4]), bytes(jwk.x), bytes(jwk.y)]).toString('base64url'), jwk };
}

// "salt" and "sender" are only given by the test, to check against the example in the standard.
export function encrypt(keys, text, { salt = randomBytes(16), sender = null } = {}) {
  const ecdh = createECDH('prime256v1');
  if (sender) ecdh.setPrivateKey(bytes(sender));
  else ecdh.generateKeys();
  const mine = ecdh.getPublicKey();
  const theirs = bytes(keys.p256dh);
  const derive = (secret, with_, info, length) => Buffer.from(hkdfSync('sha256', secret, with_, info, length));
  const shared = derive(ecdh.computeSecret(theirs), bytes(keys.auth), Buffer.concat([Buffer.from('WebPush: info\0'), theirs, mine]), 32);
  const cipher = createCipheriv('aes-128-gcm', derive(shared, salt, 'Content-Encoding: aes128gcm\0', 16), derive(shared, salt, 'Content-Encoding: nonce\0', 12));
  const sealed = Buffer.concat([cipher.update(Buffer.concat([Buffer.from(text), Buffer.from([2])])), cipher.final(), cipher.getAuthTag()]);
  const size = Buffer.alloc(4);
  size.writeUInt32BE(4096);
  return Buffer.concat([salt, size, Buffer.from([mine.length]), mine, sealed]);
}

export function authorization(endpoint, { publicKey, jwk }, now = Date.now()) {
  const part = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const body = `${part({ typ: 'JWT', alg: 'ES256' })}.${part({ aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 12 * 3600, sub: 'mailto:notifications@example.com' })}`;
  const signature = sign('sha256', Buffer.from(body), { key: createPrivateKey({ key: jwk, format: 'jwk' }), dsaEncoding: 'ieee-p1363' });
  return `vapid t=${body}.${signature.toString('base64url')}, k=${publicKey}`;
}

// Resolves with the push service's status code, or 0 when it could not be reached.
export async function sendPush(subscription, keys, text, send = fetch) {
  try {
    const answer = await send(subscription.endpoint, {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(15000), body: encrypt(subscription.keys, text),
      headers: { Authorization: authorization(subscription.endpoint, keys), 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: '3600', Urgency: 'high' },
    });
    return answer.status;
  } catch { return 0; }
}
