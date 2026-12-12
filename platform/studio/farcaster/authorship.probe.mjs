import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, randomBytes, sign } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { handleAuth } from '../../server/auth.mjs';
import { encode58 } from '../../server/base58.mjs';
import { EarnLedger, mondayUtc } from '../earn/cohort.mjs';
import { submission } from '../earn/fixtures.mjs';

let attempts = 0;
const fetch = globalThis.fetch;
globalThis.fetch = async () => { attempts++; throw Error('Network disabled in the rehearsal'); };
test.after(() => { globalThis.fetch = fetch; assert.equal(attempts, 0); });

const { createWalletClient } = await import('@farcaster/auth-client');
const { CastType, FarcasterNetwork, Message, MessageData, NobleEd25519Signer,
  makeCastAdd, toFarcasterTime } = await import('@farcaster/core');
const { generatePrivateKey, privateKeyToAccount } = await import('viem/accounts');
const { origin, rehearsal } = await import('./authorship.mjs');

// Existing public studio artwork, read as inert bytes only.
const png = readFileSync(new URL('../../../app/public/favicon-10x-v2.png', import.meta.url));
const imageHash = createHash('sha256').update(png).digest('hex');
const blobs = new Map([[imageHash, png]]);
const fid = 741852;
const text = 'Synthetic contribution to the local studio';
const hex = bytes => '0x' + Buffer.from(bytes).toString('hex');
const encode = message => Message.encode(message).finish();
const builder = createWalletClient({ relay: origin });
const custody = () => privateKeyToAccount(generatePrivateKey());
const signer = () => new NobleEd25519Signer(randomBytes(32));

async function signedCast(author, options = {}, body = {}) {
  const result = await makeCastAdd({
    type: CastType.CAST, text, mentions: [], mentionsPositions: [], embedsDeprecated: [],
    embeds: [{ url: 'https://media.invalid/sha256/' + imageHash + '.png' }], ...body,
  }, { fid, network: FarcasterNetwork.DEVNET, timestamp: toFarcasterTime(Date.now() - 60_000).value,
    ...options }, author);
  assert.ok(result.isOk(), 'Cast fixture did not encode');
  return { wire: encode(result.value), postId: hex(result.value.hash) };
}

async function signedLogin(challenge, account, override = {}) {
  const { domain, uri, fid, nonce, expiresAt } = challenge;
  const result = builder.buildSignInMessage({ domain, uri, fid, nonce, expirationTime: new Date(expiresAt),
    address: account.address, ...override });
  assert.ok(!result.isError, 'SIWF fixture did not encode');
  const { message } = result;
  return { nonce, message, signature: await account.signMessage({ message }) };
}

async function setup(t) {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  db.exec(readFileSync(new URL('../../storage/001-identity.sql', import.meta.url), 'utf8'));
  let offset = 0;
  const now = () => Date.now() + offset;
  const request = (action, body, cookie = '') => handleAuth(db, new Request(origin + '/api/v1/auth/' + action, {
    method: 'POST', headers: { origin, cookie, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  }), 'synthetic', now());

  // Disposable Solana, custody and cast signers are independent. The local
  // login handler sees only the Solana address and a signed challenge.
  const solana = generateKeyPairSync('ed25519');
  const wallet = encode58(solana.publicKey.export({ type: 'spki', format: 'der' }).subarray(-32));
  async function login() {
    const { nonce, message } = await (await request('challenges', { wallet })).json();
    const wrong = encode58(sign(null, Buffer.from(message), generateKeyPairSync('ed25519').privateKey));
    assert.equal((await request('verify', { nonce, signature: wrong })).status, 401);
    const signature = encode58(sign(null, Buffer.from(message), solana.privateKey));
    const response = await request('verify', { nonce, signature });
    assert.equal(response.status, 200);
    assert.equal((await request('verify', { nonce, signature })).status, 401);
    return response.headers.get('set-cookie').split(';')[0];
  }
  const cookie = await login();
  const account = custody();
  const author = signer();
  const registry = { fid, custody: account.address, signer: hex((await author.getSignerKey()).value),
    addedAt: now() - 120_000, revoked: false };
  const fixture = patch => rehearsal(db, { ...registry, ...patch }, now);
  const { wire, postId } = await signedCast(author);
  const verifier = fixture();
  const signIn = (post = postId, service = verifier) => signedLogin(service.issue(cookie, post), account);
  return { wallet, login, account, cookie, author, fixture, wire, postId, verifier, signIn,
    advance: ms => { offset += ms; }, logout: () => request('logout', {}, cookie) };
}

test('one signed Solana login, SIWF custody and signed CastAdd produce a matching Earn submission', async t => {
  const { verifier, wallet, cookie, wire, postId, signIn } = await setup(t);
  const proof = await signIn();
  const result = await verifier.capture(cookie, proof, wire, blobs);
  assert.equal(result.wallet, wallet);
  assert.equal(result.link.authorId, String(fid));
  assert.equal(result.link.method, 'siwf');
  assert.equal(result.post.postId, postId);
  assert.equal(result.post.text, text);
  assert.deepEqual(result.post.images, [imageHash]);
  assert.equal(result.registryVerified, false);
  assert.equal(result.executable, false);
  const earn = new EarnLedger();
  const start = mondayUtc(result.at);
  earn.open({ at: start, start, memes: [{ id: '10X', launch: start }] });
  const entry = submission(1, { at: result.at, wallet });
  const received = earn.submit({ ...entry, link: result.link, post: result.post });
  assert.equal(received.contentHash, result.captured.contentHash);
  await assert.rejects(verifier.capture(cookie, proof, wire, blobs), /consumed/);
});

test('same wallet in another session, expiry, logout during verification and concurrent reuse fail closed', async t => {
  const { verifier, cookie, login, wire, signIn, advance, logout } = await setup(t);
  const other = await login();
  await assert.rejects(verifier.capture(other, await signIn(), wire, blobs), /binding/);
  const proof = await signIn();
  const calls = await Promise.allSettled([0, 1].map(() => verifier.capture(cookie, proof, wire, blobs)));
  assert.equal(calls.filter(c => c.status === 'fulfilled').length, 1);
  const expiring = await signIn();
  advance(300_000);
  await assert.rejects(verifier.capture(cookie, expiring, wire, blobs), /expired/);
  advance(-300_000);
  const pending = assert.rejects(verifier.capture(cookie, await signIn(), wire, blobs), /session/);
  await logout();
  await pending;
});

test('the SIWF proof must match nonce, domain, request URI, FID, custody and signed scope', async t => {
  const { verifier, cookie, wire, postId, account } = await setup(t);
  const issue = () => verifier.issue(cookie, postId);
  assert.throws(() => verifier.issue(cookie, postId.slice(0, 10)), /Full cast/);
  for (const override of [{ domain: 'other.invalid' }, { uri: origin + '/elsewhere' },
    { fid: fid + 1 }, { nonce: 'different123' }, { expirationTime: new Date(Date.now() + 30_000) }]) {
    const proof = await signedLogin(issue(), account, override);
    await assert.rejects(verifier.capture(cookie, proof, wire, blobs), /SIWF/);
  }
  const wrongCustody = await signedLogin(issue(), custody());
  await assert.rejects(verifier.capture(cookie, wrongCustody, wire, blobs), /custody/);
  const forged = await signedLogin(issue(), account);
  forged.signature = await custody().signMessage({ message: forged.message });
  await assert.rejects(verifier.capture(cookie, forged, wire, blobs), /SIWF/);
});

test('wrong cast author, network, cast hash, unauthorized key, revoked key and later registration fail', async t => {
  const { verifier, fixture, cookie, author, wire, postId, signIn } = await setup(t);
  for (const invalid of [await signedCast(author, { fid: fid + 1 }), await signedCast(signer()),
    await signedCast(author, { timestamp: toFarcasterTime(Date.now() + 120_000).value }),
    await signedCast(author, { network: FarcasterNetwork.TESTNET }), { wire, postId: '0x' + '00'.repeat(20) }]) {
    await assert.rejects(verifier.capture(cookie, await signIn(invalid.postId), invalid.wire, blobs),
      /identity|signer|CastAdd/);
  }
  for (const patch of [{ revoked: true }, { addedAt: Date.now() }]) {
    const changed = fixture(patch);
    await assert.rejects(changed.capture(cookie, await signIn(postId, changed), wire, blobs), /signer/);
  }
});

test('altered display data, signed bytes, signature and media bytes cannot supply a different post', async t => {
  const { verifier, cookie, wire, signIn, author } = await setup(t);
  const bad = (proof, input, media = blobs) => verifier.capture(cookie, proof, input, media);
  const display = Message.decode(wire);
  display.data.castAddBody.text = 'A different contribution';
  await assert.rejects(bad(await signIn(), encode(display)), /signed bytes/);
  display.dataBytes = MessageData.encode(display.data).finish();
  await assert.rejects(bad(await signIn(), encode(display)), /hash or signature/);
  // Protobuf returns byte slices backed by its input. Corrupt a private copy.
  const signature = Message.decode(Uint8Array.from(wire));
  signature.signature[0] ^= 1;
  await assert.rejects(bad(await signIn(), encode(signature)), /hash or signature/);
  await assert.rejects(bad(await signIn(), wire, new Map()), /image/);
  await assert.rejects(bad(await signIn(), wire, new Map([[imageHash, Buffer.from('wrong')]])), /image/);
  const changed = await signedCast(author, {}, { embeds: [{ url: 'https://other.invalid/image.png' }] });
  await assert.rejects(bad(await signIn(changed.postId), changed.wire), /image reference/);
});
