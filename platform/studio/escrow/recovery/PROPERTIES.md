# Recovery accounting checks in LiteSVM

Run `node --no-addons platform/studio/escrow/recovery/verify.mjs` from the checkout root with the [local prerequisites](README.md#reproduce-on-windows-x64). [properties.py](properties.py) loads the [signed VM harness](check.py) through `run_path`. Both check the same pinned 27,208-byte image. The schedules use seed `0x102024`. Disposable signer addresses vary. No credentials, RPC calls or external funds are needed.

## What the test checks

The Python ledger derives individual balances, sequence numbers, funded count and coverage from intended actions. After each successful balance change it checks the affected position and buyer, sale account and vault, sponsorship fees and rent. It checks every buyer again at the cutoff and after recovery. A rejected transaction must preserve writable accounts apart from its fee. The minimum decision counts full 1 SOL shares and asks whether smaller deposits can cover the remaining shares at the fixture price.

Each of 19 synthetic books runs twice with reversed admission and refund orders, different funding histories and opposite fee payers. Each run includes full exit and reentry. Books range from a zero balance to 400 minimum commitments. Tests cover the threshold and one lamport on either side, the second before early close, the annual deadline, the final second of the waiting period, expiry, delayed claims and repeated requests. The admission signer is unavailable during recovery.

## Measured locally on 13 December 2026

- All 1,117 funded positions received exact principal once with the buyer paying and once with a sponsor paying. Nine books closed early in one run and at the deadline in the other. Ten books failed the minimum in both runs.
- Across 38 runs there were 4,198 deposits, 2,191 withdrawals, 11,022 successful transactions and 2,484 expected rejections. Only the sale's rent remained in the vault.
- All 216 ordered triples of zero, 0.1 SOL, 1 SOL minus one lamport, 1 SOL, 1 SOL plus one lamport and 100 SOL were checked on one reusable position. Repeated balances require no transaction. Including resets, 720 changes executed.
- A separate buyer spent its last lamports on principal and the fee. Its empty account disappeared. Without a buyer or admission signature, a sponsor restored 999,995,000 lamports to that same address.
- Including both additional tests, 11,748 transactions succeeded and 2,485 were rejected as expected. Fees totaled 71,165,000 simulated lamports. These figures exclude setup airdrops and the separate eight-book replay.

These are bounded tests of an expired, recovery-only program. They share the original VM, account decoder and transaction helpers. They cannot establish security of a live deployment, Card eligibility, successful settlement, price feeds, a sponsored service or liveness under network failures. Independent review remains necessary.
