# Public Devnet verification of the scaled DAMM v2 pool

[The verifier](audit.py) is read-only. From the transition checkout root on Windows, use the isolated [solders 0.29.0 lab](../../VM_CHECKS.md#local-inputs).

```powershell
& .\platform\studio\cards\probes\.local\lab\Scripts\python.exe -I -B platform/studio/meteora/devnet-pool/audit.py
```

It needs the checked-in [public manifest](../../devnet/proof.json), [program pin](../replay/pins.json) and access to the official Solana Devnet RPC. It makes nine read requests and can retry a rate-limited history read twice. It has no wallet access, signing, SDK subprocess or transaction submission. It fails closed if the archived receipts are unavailable or the current program or original position lock no longer matches.

## Historical evidence

The script reuses [public signature and balance checks](../../devnet/audit.py), reconstructs every legacy message using [independent Python instruction encoding](adapter.py) and the transaction's own blockhash, and checks the resulting bytes against each signed message. This covers the fee payer, all derived accounts, signer and writable privileges, instruction order and arguments. It compares every pre/post SPL token record, relevant lamport changes and all six [Meteora event CPIs](https://docs.meteora.ag/developer-guides/damm-v2/program/events). An event must come directly from the expected parent instruction, with the expected program and event authority.

| Devnet transaction | Finalized slot | Verified outcome |
| --- | ---: | --- |
| [Issue supply](https://explorer.solana.com/tx/4DJCEcuiPhWCAbsrpJeoQwudj9wsxNnqdTE7JXtzGsz28H2JirTVL1jBJTJpBSUXd1BDkxkwNWoQ7bDQg1cVQnJg?cluster=devnet) | 532519109 | One billion nine-decimal test tokens, no remaining mint or freeze authority |
| [Create pool and lock](https://explorer.solana.com/tx/3oFzmeYLSaLJyj3F6EZQwxquCbmcv9hKKXsTQahkmPNbfHnkfPcNHkk89EUMVy2LTbcrqrBiannF3yTR9hZ9kMJi?cluster=devnet) | 532519152 | 400 million tokens plus 10 million Devnet lamports. Entire initial position permanently locked in the same transaction |
| [Buy](https://explorer.solana.com/tx/3T5GNXowyNzwLU3JnDqAm36eJKcdpwmsXAQDC3yWznHdBz1MMAhX5WiW9Nw5BbMMVGqyWUZfrfwJMHdQR8kqR7z?cluster=devnet) | 532519634 | 100,000 lamports in, 3,921,180,314,882,661 base units out |
| [Sell](https://explorer.solana.com/tx/2A3c9JBPzpRwSDG9LoDn7wbBoUfWF6Ae8rZYsr42P9FaxQS1NtEg93MAUyRbb8n13bb6sqo4wkR5HSuJjCZySTn3?cluster=devnet) | 532519691 | 100,000 tokens in, 2,523 lamports out |
| [Collect fees](https://explorer.solana.com/tx/23Rygj8G1LjintiWaE2MmWqHVvYiDyitSYRzQGNehE5fy93NfLBjN4czy53i8rqTXLyJtSVLUZKZjuGmvyJnqtVL?cluster=devnet) | 532519733 | 410 lamports collected, one lamport of rounding residue |

The five transaction fees sum to 35,000 Devnet lamports. The separate [trader funding transaction](https://explorer.solana.com/tx/2ptJrQGJiC5xnXDCi4iraq2RAUURT3RxgZpLbp1fJiRJxXmigPh5L3SykuggNoevDEvqVPsQmdvz5B3k8hWovpMS?cluster=devnet) transferred 6 million lamports and cost another 5,000. The trader and creator are both lab identities.

The buy and sell occurred 115 and 129 seconds after the recorded activation, respectively. Integer calculations using the final 1% rate reproduced the 1,000 and 26 lamport swap fees, including 205 total for the protocol, 410 compounded and 411 accrued for LPs. The fee collection also closed the creator's wrapped SOL account, returning 754,475 lamports of account funding. This explains the larger wallet delta. Neither swap tested the earlier protection interval. The [ten-step fee schedule](../schedule/README.md) is an unapproved test profile.

## Current verification

One finalized account read binds the loader, program, derived ProgramData, upgrade authority, deployment slot, full allocation digest, [pool](https://explorer.solana.com/address/9R9QGtjqMTDhDwhyx3xTTpqzw1t4rJsjD1eEeZPPb4gU?cluster=devnet), [original position](https://explorer.solana.com/address/7Vu5M5GjfhJ7RLv79HpPTHgL6beDZXy4dShPQjzVUnpd?cluster=devnet) and both vaults. At slot 532520641 the original position had 36,893,488,145,574,125,592,629,044,838,400 permanent units and zero vested or unlocked units. Both vaults still matched the post-claim amounts. Future swaps or liquidity additions may change balances. The script reports the comparison separately as `vaultsMatchAfterClaim` and requires the original lock to persist.

Transaction signatures authenticate signed messages. Execution, inner events, account data and finality rely on the public RPC. The deployment remains upgradeable. Client simulation records and historical upgrade-authority observations cannot be independently reconstructed from a finalized transaction. The verifier covers a scaled cooperative pool only. It offers no guarantee of presale enforcement, custom escrow safety, third-party liquidity, long-term fee terms or mainnet deployment.
