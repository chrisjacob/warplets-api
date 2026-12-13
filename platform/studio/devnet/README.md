# 10X.meme public Devnet evidence · 13 December 2026

**The cooperative control worked. Production remains on hold.** A single test sponsor funded 40 disposable buyers, opened a permanently locked DAMM v2 position and paid for one buyer's partial vested claim. Three separate test accounts received the reserves. A new test trader then bought and sold against that same pool. A different, below-minimum sale returned its buyer's full principal.

The [eight approved reference books](../meteora/eight/README.md) remain the acceptance test. Native outcomes differed on 300 of 379 wallet rows. Equal commitments deliberately avoid the hard allocation cases. A sponsor controlling 40 signing keys is one operator. The exercise establishes neither independent buyers nor unique humans.

## Check the evidence without a wallet

From the checkout root, use the [isolated solders 0.29.0 environment](../VM_CHECKS.md#local-inputs). The first two commands require only the repository and Python dependencies. They read public transactions without network access, private keys, a signing request or an SDK subprocess.

```powershell
$lab = '.\platform\studio\cards\probes\.local\lab\Scripts\python.exe'
& $lab -I -B platform/studio/devnet/evidence.py
& $lab -I -B platform/studio/devnet/test_evidence.py
```

- [proof.json](proof.json) indexes each signature, slot, message digest, fee, relevant lamport changes and the observed program pins. The four rejected simulations are client records only. They carry no finality and count toward no transaction total.
- [receipts.json](receipts.json) retains the complete signed bytes and selected [Solana transaction metadata](https://solana.com/docs/rpc/http/gettransaction). It omits logs, display floats and other fields unused by the verifier. The RPC provides execution results including inner instructions. A signature authenticates the message alone.
- [evidence.py](evidence.py) verifies the ordered transaction set, wallet balances between steps, signature commitments, role separation, fee math, token changes, native events and lock amount. It uses separate implementations of the expected instructions. [Mutation tests](test_evidence.py) challenge the verifier with changed signatures even after updating the stored digest, substituted destinations, changed payouts, missing steps, missing events and inconsistent ledgers.
- To verify public availability and finality, add `--refresh` to the first command. It checks Devnet genesis, finalized statuses, the same slots and the selected fields in every public receipt. It also reads current state for both markets and sales. It makes no writes. Devnet history may disappear. An unavailable receipt means fresh verification is incomplete.
- The [failed-sale](../meteora/devnet-refund/AUDIT.md), [standalone pool](../meteora/devnet-pool/AUDIT.md) and [40-position](../meteora/devnet-success/AUDIT.md) readers additionally check current on-chain state. Run them sequentially to respect public RPC limits. Current balances may change later, independently of the historical records.

## What landed

[One free 0.1 Devnet SOL transfer](https://explorer.solana.com/tx/3cCirZiHLfcFs4fXK56LR4Qj4TDg1mMcezQgj7C8F2VArghTnxwjkoTQwsig4yYx3TT2wPAmxcejbXgoEtCu7qE5?cluster=devnet) from [0tx](https://0tx.io/drip) funded a [new isolated identity](https://explorer.solana.com/address/AP2P5ypuCyxTVAY6JA5L6V9N8fX7UPhhpvgSAjj5Bre3?cluster=devnet). Only its public address went to the faucet. The standard [airdrop RPC](https://solana.com/docs/rpc/http/requestairdrop) had returned HTTP 410. No purchased tokens, user wallets, paid services, real funds, custom deployments or mainnet transactions were involved.

| Stage | Signed transaction evidence | Outcome |
| --- | --- | --- |
| Supply | [Issue](https://explorer.solana.com/tx/x87i3m17RQVCiqGr4HTk13mmmnT2q9jzqF2eE2y9pjFgS1K3noJb4tK4BjnCCiqWvyG9dmN5zSSsh9iQt4KoLDr?cluster=devnet) and [burn](https://explorer.solana.com/tx/4oxoGCcWAAEa5pSZTGSKFiwW8tq5Qw81mFAuoiEY2z24ppY8LL5cXYUw3fxvpv9kgbME1WJAiDKdzSJgKn6Jh4T5?cluster=devnet) | One billion test tokens at nine decimals. Revoked mint authority, no freeze authority, full checked burn and associated account closure. Remint and overburn failed in simulation. |
| Standalone liquidity | [Initialize and lock](https://explorer.solana.com/tx/3oFzmeYLSaLJyj3F6EZQwxquCbmcv9hKKXsTQahkmPNbfHnkfPcNHkk89EUMVy2LTbcrqrBiannF3yTR9hZ9kMJi?cluster=devnet) | First DAMM v2 market, round trip and fee claim. [Independent integer replay](../meteora/devnet-pool/AUDIT.md) separates rent and LP earnings. |
| Failed Presale | [Withdraw](https://explorer.solana.com/tx/5SVymtGebzKnov57r11oGc3BB3SWvoVCWKMbaWgQRHnU3QbCWDKHevcDu1wjjBi8FxTwZJEo65wmohsusj6jHz25?cluster=devnet) and [refund](https://explorer.solana.com/tx/4vLmTrymqATSSKiR7gzUeiXHPeUFEMaJ93nQpmMd4ja1JBBERS9um1zs1azc9m6krSD6QYjAe9X1oZj2mp56WK79?cluster=devnet) | Only the buyer signed the deposit and both recoveries. It recovered 50,000 before close and 200,000 after close in wrapped SOL lamports. Vault zero. Fees of 15,000 and account rent of 754,475 were separate. Early and duplicate refunds failed in simulation. |
| Equal commitments | [Initialize](https://explorer.solana.com/tx/3u6W9JHmhXWW58Xmjdk741jerNxiKETJMunGCeEAm4CkbkSRYAgUj8QS8vTDUAnUd3Hygr3qFp7P5WJxiWBycWXx?cluster=devnet) through [last deposit](https://explorer.solana.com/tx/31LFHauGvoAsCmRVCTYXEZDwBTeDemGMZRVkiyLYjwD1LSG5Nn8fvRrUn1EepnxmWoYGLhYtFsnkgetaVEz5GT9W?cluster=devnet) | One zero-fee registry, 780-second window, 40 × 250,000 lamports. Eight admission transactions each created and revoked the temporary operator. Fourteen deposit transactions required all 40 buyer signatures. |
| Successful Presale | [Withdraw, open and lock](https://explorer.solana.com/tx/2jnLUzZJpPsvT6YGa2ubLbBDDmSn2p5zJqPPdc3HFbyJZLrZMNR4ky7uEH7Z7SFwiV33ypghAuvXh8CpC1TZjyDg?cluster=devnet) | One 1,197-byte transaction moved 10,000,000 quote lamports and 400 million tokens into [the pool](https://explorer.solana.com/address/KtEhC7wkyCr2FK4pu5DQQPfrVkUyCLHZEzKTuJMZBVH?cluster=devnet). The creator's temporary wSOL account ended empty. The entire initial position was permanently locked. |
| Buyer delivery | [Claim](https://explorer.solana.com/tx/2aNsMwEvfBrNVRjoUK9e9WFhmVzWFdMh4aLNJnhCHAjy3MxwmzkGD73mnRMSodboBnWjq1aiMzrJEkewcWrpK7EQ?cluster=devnet) | One buyer and sponsor signed. The transfer delivered 108,024,691,358 base units of that buyer's 10-million-token allocation. The rest of the sale supply remained in the native vault. |
| Reserves | [Allocate](https://explorer.solana.com/tx/Yg7gvNcoFnbhW51NFPFVaAAgqaZL9scXCTySvhvZgh2erHLq6iytuAeD8Fc9oaCUVPQr9xtRf7yiSeHiaCS5GvN?cluster=devnet) | One transaction moved 100 million tokens for Cards, 50 million for Stake and 50 million for Earn. The issuer retained zero. All three test authorities are lab controlled. This demonstrates allocation only. |
| Same-mint trading | [Buy](https://explorer.solana.com/tx/Zjpe5hSXN16H2i7HAxzvCtkToWdGUsa9QrqP92LZo19gkNFJ6Y2EqjHbrjWwDuk6wT8H6quXWvgRansebP24oFY?cluster=devnet), [sell](https://explorer.solana.com/tx/3124RdeX2TQcojvVnTpBG3JD9PAqLy75Jc3YXQbLnouyXDfEymVGUTX3BT3y5oTEpuTNsPvG2ReK4tD8i9SYM3xZ?cluster=devnet) and [claim fees](https://explorer.solana.com/tx/5fNXQRV62g9czbin7GDd3y5SAYFp9aSBz9B8gamtWbGnLeYAhfBxUeoNyDBSZZTk2HMAmPJk23JLERPLtxgHwGJA?cluster=devnet) | 100,000 lamports bought 3,921,180,314,882,661 base units. Selling 100,000 whole tokens returned 2,523 lamports. The LP claimed 410 lamports. Account closure returned 754,475 lamports separately. The fee claim alone cost 5,000 lamports. |

A fresh read verified all 49 finalized records. The native account checks confirmed 250,000 wrapped lamports at the refunded buyer and zero in that sale vault at slot 532526965. All 40 successful-sale positions and zero unlocked units were observed at 532526985. Both new pool vaults matched the reconstructed post-claim amounts at 532526997.

The 49 transactions span slots 532517599 through 532526597, including the faucet receipt. Across 107 signatures, network fees totaled 535,000 lamports, including the faucet’s 5,000. The test sponsor paid 485,000 in fees and retained 5,487,795 native lamports. The 26-step sale through its first claim used 60,455,725 lamports, including 10,000,000 of pool capital. Account funding and pool capital are distinct from fees.

## The custody gap

The deadline was 06:01:15 UTC. The pool activated at 06:01:29 UTC, 14 seconds later. The claim implies a program time of 06:01:43 UTC at the on-chain vesting rate. Vesting from actual activation would have delivered 54,012,345,679 base units, a difference of 54,012,345,679. The calculation uses the encoded pool activation and the buyer’s exact payment. RPC block time is an estimate. The [native Presale interface](https://docs.meteora.ag/developer-guides/presale-vault/program/instructions) does not bind every withdrawal to this pool opening. The cooperative transaction shows what the signer chose. The [local controls](../meteora/devnet-success/README.md) cover a failed lock, delayed opening, 30-day release for all 40 wallets, and buyer-only refunds on a one-lamport shortfall. Those full-duration outcomes were simulated locally.

The [unapproved fee fixture](../meteora/schedule/README.md) trades only after the initial interval. No public Card mint, eligibility proof, price oracle settlement, beneficiary-controlled reserve distribution or long-term reward liability was tested with these funds. The [custom recovery experiment](../escrow/recovery/README.md) is separate and local. It has no release instruction. [Its arithmetic model](../escrow/recovery/ARITHMETIC.md) and [compiled tests](../escrow/recovery/PROPERTIES.md) cannot certify production security.

## Reproduction and isolation

The 40-position [controller](success.py) and [continuation](finish.py) have an offline [LiteSVM harness](dryrun.py). With [cached pinned programs](../meteora/replay/pins.json) and the Studio dependencies installed, run the following local commands.

```powershell
& $lab -I -B platform/studio/devnet/dryrun.py
& $lab -I -B platform/studio/devnet/test_reserves.py
& $lab -I -B platform/studio/meteora/devnet-success/controls.py
```

The live drivers are excluded from automatic tests and the application. [lab.py](lab.py) isolates disposable payer and test-role material with Windows current-user DPAPI outside this repository. Software running as that user can access it. Never reuse these roles for other funds. [proof.py](proof.py) checks the pinned genesis, public program images, upgrade authorities, signed simulation and spend bounds before each submission. It persists intent before sending. If interrupted, verify the same signature and resulting state. Never delete an intent to retry a payment. The lab is for a single controlled run. The clock, rent and program versions are specific to this evidence.

[SDK versions](../meteora/package.json) include Presale 0.1.1, cp-amm-sdk 1.5.1, SPL Token 0.4.15 and web3.js 1.99.0. Both Meteora programs are upgradeable. The recorded program authorities and bytecode observations have to be rechecked on any later deployment. No partnership or endorsement is implied.
