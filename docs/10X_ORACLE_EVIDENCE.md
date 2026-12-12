# SOL/USD opening evidence · 13 December 2026 Sydney

**Offline signature verification passed. Live opening remains disabled.** The lab authenticated an official Pyth Solana test vector and correctly rejected it for SOL/USD. It then verified narrowly specified synthetic SOL/USD messages against separately pinned synthetic signer registries. An authentic signature alone cannot establish that the supplied registry is current or authoritative, that the feed is appropriate or that an opening may proceed.

No mainnet or devnet RPC, price request, stream, paid service, API key or production configuration was used. The only Pyth API lookup was public symbol metadata. No new package is needed for signature verification.

## Identity and trust

The [public symbol catalog](https://pyth.dourolabs.app/v1/symbols?query=Crypto.SOL%2FUSD) returned one exact `Crypto.SOL/USD` spot match in USD, with Pro numeric ID **6**, exponent **−8**, stable state and a minimum of three publishers. The [symbol API](https://docs.pyth.network/api-reference/price-feeds/symbols) distinguishes this ID from the Core/Hermes identifier `ef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d`. ID 901 in earlier tests remains a synthetic placeholder. Resolve the exact instrument and recheck official metadata and deployments independently before considering any integration.

The [registry reader](../platform/studio/oracle/registry.mjs) pins Pyth Pro program `pytd2yyk641x7ak7mkaasSJVXh6YYZnC7wTmtgAyxPt` and Storage PDA `3rdJbqfnagQ4yx9HXJViD4zc4xpiSqmFsKpPuSCQVyQL`. It validates the 381-byte account layout and discriminator, checks the initialized Ed25519 signer count and requires a unique matching signer with expiry strictly after the review second. A separately supplied SHA-256 digest covers the offline domain, owner, address, slot, observation second and complete account bytes. The registry cut must match the review second in this lab.

The trust root must come from outside the proposed price evidence. Generating and approving a digest from the same untrusted response would accept a fabricated registry. The same program address across Solana clusters cannot identify a cluster. Verified network identity, finalized state, authorization, signer rotation and clock provenance are outstanding production gates. On Solana, evaluate the [native verification flow](https://docs.pyth.network/pro/use-prices-on-blockchain/solana) using the built-in Ed25519 instruction and Pyth contract, with transaction-level binding to the exact data consumed.

## Signed payload and economic policy

The verifier uses the existing [strict key and signature encodings](../platform/security/ed25519.mjs) and [Node Ed25519 provider](../platform/security/node-crypto.mjs). It copies the provided bytes before the asynchronous boundary, enforces the little-endian envelope magic and exact length, and verifies the raw payload against the signer named in the checked registry. No caller-supplied parsed JSON or verification flag enters the price calculation.

The [opening reviewer](../platform/studio/oracle/opening.mjs) accepts only a 162-byte Solana envelope containing a 60-byte standard payload, one feed and exactly seven distinct properties. It reconstructs the [existing price decoder](../platform/studio/earn/prices.mjs) input from signed fields. Zero binary confidence means an absent optional value and fails the check. The price, positive confidence, publisher count, exponent, market session, feed update timestamp and update market session are all required.

| Check | Offline decision |
| --- | --- |
| Timestamp selection | Use fixed-rate 200 ms channel 3 and exactly the scheduled whole opening second in microseconds. A different timestamp fails even when inside the age limit. This choice removes discretionary sampling in the fixture. |
| Freshness | Require feed observation ≤ signed update time ≤ review time. Maximum age from the feed clock is 30 seconds, measured in microseconds. Future, stale or missing observations fail. |
| Quality | Both sessions must be regular. Require at least five publishers and confidence ≤50 basis points of the positive price. These local limits mirror earlier fixtures and exceed the observed catalog minimum. |
| Evidence | Retain the signer, registry digest and slot, signed-envelope digest, source mantissa, exponent, confidence, publication and review times, terms and rounding differences. A successful report sets `signatureVerified: true`, `chainVerified: false` and `executable: false`. |

These limits and the opening sampling convention are local test choices pending review. The [signed-update API](https://docs.pyth.network/api-reference/on-chain-updates/signed-price) can return no update for an exact timestamp. [Pyth guidance](https://docs.pyth.network/pro/best-practices) requires application-level age checks. Missing, stale, unverified or wrong-market data must defer this path. The lab has no cached-price fallback or alternate vendor.

**Local precision convention.** [Opening terms](../platform/studio/presale.mjs) now retain the signed mantissa for all four bounds and preserve the half-up microdollar figure for display. The report measures the error that using that rounded price would have introduced. At exactly USD 100 per SOL the two methods agree. At USD 100.00000050 the display rate is 100.000001. The table gives the rounded calculation minus the exact calculation.

| Threshold | Preview minus full precision in lamports |
| --- | ---: |
| USD 10 minimum commitment | 0 |
| USD 10,000 maximum commitment | −500 |
| USD 4,000 minimum raise | −200 |
| USD 40,000 maximum raise | −2,000 |

The comparison uses upward rounding for minima and downward rounding for maxima. Approve a precision convention and bind one immutable reference, sampling rule, snapshot and sale identity before funding. The rehearsal preserves the approved USD thresholds. It enforces no custody or one-shot sale opening. Use the v2 [independent review format](10X_SETTLEMENT_OPTIONS.md) for this exact eight-decimal profile.

## Access and cost options

- **Pyth Pro signed update.** The signed fields support the lab's publisher and market-session checks. The [API requires authentication](https://docs.pyth.network/pro/acquire-api-key). [Pyth Terminal](https://docs.pyth.network/pro/pyth-terminal) offers a trial. No ongoing free entitlement was established.
- **Hermes pull.** The [August 2026 Core upgrade](https://docs.pyth.network/pro/pyth-core-upgrade) requires an API key for Hermes and describes paid ongoing use. No assumption of anonymous free historical or latest prices. Pull verification also requires the relevant on-chain verification and cost assessment.
- **Sponsored Core feed account.** The [sponsored Solana feeds](https://docs.pyth.network/pro/sponsored-feeds) list SOL/USD on shard zero, with a one-minute heartbeat. Reading an existing sponsored account is the lowest-dependency Pyth option identified. It avoids a direct price subscription, while RPC and chain costs still require review. A heartbeat can exceed the lab's 30-second limit. The [Core price message](https://github.com/pyth-network/pyth-crosschain/blob/2c820b6c9a666fb628d802be9ec9d7fca539cd44/pythnet/pythnet_sdk/src/messages.rs#L91-L113) omits the Pro publisher count and both session fields. No automatic substitution. Require an approved quality policy, a pinned cluster, owner, PDA and feed ID, finalized state, [full verification](https://github.com/pyth-network/pyth-crosschain/blob/2c820b6c9a666fb628d802be9ec9d7fca539cd44/target_chains/solana/pyth_solana_receiver_sdk/src/price_update.rs), confidence and explicit future-time and stale checks. A byte array claiming full verification cannot authenticate its origin.

The [address probe](../platform/studio/oracle/addresses.probe.mjs) reproduced both shard-zero addresses using the official [program IDs](https://github.com/pyth-network/pyth-crosschain/blob/2c820b6c9a666fb628d802be9ec9d7fca539cd44/target_chains/solana/sdk/js/pyth_solana_receiver/src/address.ts) and [PDA seeds](https://github.com/pyth-network/pyth-crosschain/blob/2c820b6c9a666fb628d802be9ec9d7fca539cd44/target_chains/solana/sdk/js/pyth_solana_receiver/src/PythSolanaReceiver.ts#L751-L772). Independent local solders 0.29.0 derivation matched them and the Pro Storage address. No live account contents were read.

| Receiver | Shard-zero SOL/USD account | Expected program owner |
| --- | --- | --- |
| Core | `7UVimffxr9ow1uXYxsr4LHAcV58mLzhmwaeKvJ1pjLiE` | `rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ` |
| Core Compatible | `7AviUf9nL62mcxNbQGKm4nKDQnPjswo6c5MX4D57HmyE` | `rec2HHDDnjLfj4kE7VyEtFA1HPGQLK33259532cRyHp` |

## Reproduce and inspect

Run from the checkout root with Node 22.22.3. The [offline tests](../platform/studio/oracle/opening.test.mjs) passed 8/8, plus 3/3 existing price decoder checks. The optional address probe passed 1/1 using the existing isolated web3.js 1.99.0 install described in the [Meteora guide](10X_METEORA_EVIDENCE.md).

```powershell
node --test platform/studio/oracle/opening.test.mjs platform/studio/earn/prices.test.mjs
node --no-addons --test platform/studio/oracle/addresses.probe.mjs
```

The official [test_basic vector](https://github.com/pyth-network/pyth-lazer-public/blob/ff92794ec66214aeffa460e58f30066f0ce9eb0b/contracts/solana/programs/pyth-lazer-solana-contract/tests/test1.rs#L270-L286) proves compatibility with a signed feed-2 example. All SOL/USD signing keys exist only in memory for synthetic tests. Checks include signature and framing errors, unsupported channels, feed and exponent mismatches, registry rotation and expiry, reordered or duplicate properties, mutable inputs, quality bounds and microsecond edges.

Source pin `ff92794ec66214aeffa460e58f30066f0ce9eb0b` covers Pyth Lazer [protocol 0.51.0 envelope](https://github.com/pyth-network/pyth-lazer-public/blob/ff92794ec66214aeffa460e58f30066f0ce9eb0b/sdk/rust/protocol/src/message.rs#L111-L149), [standard payload](https://github.com/pyth-network/pyth-lazer-public/blob/ff92794ec66214aeffa460e58f30066f0ce9eb0b/sdk/rust/protocol/src/payload/standard.rs), [channel and property IDs](https://github.com/pyth-network/pyth-lazer-public/blob/ff92794ec66214aeffa460e58f30066f0ce9eb0b/sdk/rust/protocol/src/lib.rs#L96-L125), [Solana contract 0.11.0 Storage](https://github.com/pyth-network/pyth-lazer-public/blob/ff92794ec66214aeffa460e58f30066f0ce9eb0b/contracts/solana/programs/pyth-lazer-solana-contract/src/lib.rs#L20-L113) and [Solana SDK 0.2.2 IDL](https://github.com/pyth-network/pyth-lazer-public/blob/ff92794ec66214aeffa460e58f30066f0ce9eb0b/sdk/js-solana/src/idl/pyth-lazer-solana-contract.json). Source review cannot establish deployment equivalence.
