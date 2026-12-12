// Offline, synthetic inputs only. The supplied custody and key records are
// assumptions. No RPC fallback, relay, social API, signer or persistent link.
import { createHash, randomBytes } from 'node:crypto';
import { createAppClient } from '@farcaster/auth-client';
import { CastType, FarcasterNetwork, HashScheme, Message, MessageData, MessageType,
  SignatureScheme, fromFarcasterTime, validations } from '@farcaster/core';
import { createPublicClient, custom, isAddressEqual, verifyHash } from 'viem';
import { optimism } from 'viem/chains';
import { createSiweMessage } from 'viem/siwe';
import { currentSession } from '../../server/auth.mjs';
import { digest, integer, requireInput as check } from '../access/validation.mjs';
import { capturePost } from '../earn/eligibility.mjs';

export const origin = 'https://studio.invalid';
const domain = new URL(origin).host;
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const hex = bytes => '0x' + Buffer.from(bytes).toString('hex');
const deny = async () => { throw Error('No external verifier or RPC in this fixture'); };

// SIWF uses chain ID 10 in the signed text. Restrict viem to EOA recovery
// locally. No call for contract wallets, delegated auth or real registry state.
function verifier(registry) {
  const publicClient = createPublicClient({
    chain: { ...optimism, verifyHash: (_, params) => verifyHash(params) },
    transport: custom({ request: deny }, { retryCount: 0 }),
  });
  return createAppClient({ relay: origin, ethereum: {
    publicClient, isValidAuthAddress: deny,
    getFid: async address => isAddressEqual(address, registry.custody) ? BigInt(registry.fid) : 0n,
  } });
}

async function verifyCast(wire, postId, registry, blobs, now) {
  check(wire instanceof Uint8Array && wire.length <= 8192, 'Invalid cast packet');
  const bytes = Buffer.from(wire);
  const message = Message.decode(bytes);
  check(Buffer.from(Message.encode(message).finish()).equals(bytes), 'Noncanonical cast packet');
  // Limit this experiment to the exact twin representation made by makeCastAdd.
  // The signature covers the encoded bytes. No field may come from an
  // independently supplied display object, cast page, handle or caption.
  check(message.data && message.dataBytes?.length &&
    Buffer.from(MessageData.encode(message.data).finish()).equals(message.dataBytes),
  'Cast data differs from signed bytes');
  const data = MessageData.decode(message.dataBytes);
  const body = data.castAddBody;
  check(data.type === MessageType.CAST_ADD && body?.type === CastType.CAST &&
    data.network === FarcasterNetwork.DEVNET && message.hashScheme === HashScheme.BLAKE3 &&
    message.signatureScheme === SignatureScheme.ED25519, 'Expected a local short CastAdd');
  check(message.hash.length === 20 && hex(message.hash) === postId && data.fid === registry.fid,
    'Cast identity mismatch');
  const castAt = fromFarcasterTime(data.timestamp).value;
  check(registry.revoked === false && hex(message.signer) === registry.signer &&
    integer(registry.addedAt, 1) <= castAt && castAt <= now, 'Missing or inactive cast signer');
  check(!body.mentions.length && !body.mentionsPositions.length && !body.embedsDeprecated.length &&
    !body.parentCastId && !body.parentUrl && body.embeds.length <= 2, 'Unsupported cast context');
  check((await validations.validateMessage(message)).isOk(), 'Invalid cast hash or signature');

  // Farcaster signs the embed URL. Our synthetic URL additionally commits
  // to a SHA-256 digest of the exact in-memory bytes. Never fetch a URL.
  const images = body.embeds.map(embed => {
    const match = /^https:\/\/media\.invalid\/sha256\/([a-f0-9]{64})\.png$/.exec(embed.url);
    check(match && !embed.castId, 'Unsupported image reference');
    const bytes = blobs.get(match[1]);
    check(bytes instanceof Uint8Array && bytes.length > 0 && bytes.length <= 1_048_576 &&
      sha(bytes) === match[1], 'Missing or altered image bytes');
    return match[1];
  });
  return { text: body.text, images, castAt };
}

// One isolated in-memory SQLite login store, one trusted synthetic FID record.
// The test invokes the existing Solana handler with in-process Request objects.
export function rehearsal(db, fixture, now = Date.now) {
  const registry = structuredClone(fixture);
  integer(registry.fid, 1);
  const client = verifier(registry);
  const pending = new Map();

  function session(cookie) {
    const user = currentSession(db, new Request(origin, { headers: { cookie } }), now());
    check(user, 'Active Solana session required');
    return { ...user, binding: sha(cookie) };
  }

  function issue(cookie, postId) {
    check(typeof postId === 'string' && /^0x[a-f0-9]{40}$/.test(postId), 'Full cast hash required');
    const { wallet, binding, expires_at } = session(cookie);
    const issuedAt = now();
    const expiresAt = Math.min(issuedAt + 300_000, expires_at);
    const { fid } = registry;
    const uri = origin + '/earn/' + postId;
    const nonce = digest(['studio.siwf.v1', randomBytes(32).toString('hex'), binding, wallet, fid, uri, expiresAt]);
    pending.set(nonce, { issuedAt, expiresAt, binding, wallet, uri, postId });
    return { nonce, domain, uri, fid, expiresAt };
  }

  async function capture(cookie, { nonce, message, signature }, wire, blobs = new Map()) {
    const row = pending.get(nonce);
    check(row, 'Unknown or consumed SIWF nonce');
    pending.delete(nonce); // One attempt only, including concurrent failures.
    function active() {
      const user = session(cookie);
      check(user.wallet === row.wallet && user.binding === row.binding && now() >= row.issuedAt &&
        now() < row.expiresAt, 'Changed or expired login binding');
    }
    active();
    check(typeof message === 'string' && message.length <= 4096 && typeof signature === 'string' &&
      /^0x[a-fA-F0-9]{130}$/.test(signature), 'Unsupported SIWF proof');
    const verified = await client.verifySignInMessage({
      domain, nonce, message, signature, acceptAuthAddress: false,
    });
    check(verified.success === true && verified.authMethod === 'custody' && verified.fid === registry.fid,
      'SIWF signature or custody mismatch');
    const { issuedAt, address } = verified.data;
    check(issuedAt?.getTime() >= row.issuedAt && issuedAt.getTime() <= now() &&
      message === createSiweMessage({
        domain, address, uri: row.uri, statement: 'Farcaster Auth', version: '1', chainId: 10,
        nonce, issuedAt, expirationTime: new Date(row.expiresAt), resources: ['farcaster://fid/' + registry.fid],
      }), 'SIWF message does not match the issued scope');
    const { postId, wallet } = row;
    const { text, images, castAt } = await verifyCast(wire, postId, registry, blobs, now());
    active(); // The Solana session must still exist after asynchronous checks.
    const at = Math.floor(now() / 1000);
    const authorId = String(verified.fid);
    const evidence = digest(['studio.cast.v1', nonce, address, wallet, authorId, postId, registry.signer, castAt, images]);
    const link = { wallet, platform: 'farcaster', authorId, method: 'siwf', verified: true, at, evidence };
    const post = { url: 'https://farcaster.xyz/fixture/' + postId, postId, authorId,
      text, images, observedAt: at, complete: true };
    return { wallet, at, post, link, captured: capturePost(post, link, wallet, at),
      simulation: true, executable: false, registryVerified: false };
  }
  return { issue, capture };
}
