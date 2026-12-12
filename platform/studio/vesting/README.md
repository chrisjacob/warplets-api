# Offline presale vesting

The standalone 41-wallet exercise and a caller using an already-issued mint can use the same [distribution runner](distribution.py). Everything executes in memory on the existing solders 0.29.0 LiteSVM profile with signature verification enabled. There is no RPC client, wallet import, program download or live transaction. See the [original evidence and remaining release gates](../../../docs/10X_VESTING_EVIDENCE.md).

## Public plan

The input to [buildPlan](tree.mjs) is a complete [allocation snapshot](allocations.mjs) made immediately after successful activation. The snapshot's `start` is the actual launch in Unix seconds. `close` is the earlier or equal presale close. The end is exactly 2,592,000 seconds after launch. Use sorted unique wallets, integer base units and 9 decimals.

```js
import { allocations } from './allocations.mjs';
import { buildPlan } from './tree.mjs';

const plan = buildPlan(allocations(sale, wallets), close, 7);
```

The result is JSON-safe with fields `program`, `start`, `close`, `end`, `total` (decimal string), `root`, `leaves` and `depth`. Depth 7 fits 100 beneficiaries. This probe accepts depths 6 through 14 and refuses to truncate the cohort. The separate fixture CLI retains its original 41-wallet choices of 6 or 14. It now includes the depth in the returned plan. Reconciliation retains the original claim shape. Only the public plan and local claim observations may cross the Python and Node process boundary.

## Existing VM

With isolated Python imports, load the shared class relative to the calling script. For a caller in the sibling activation folder, use the following pattern.

```python
from pathlib import Path
from runpy import run_path

vesting = Path(__file__).resolve().parent.parent / "vesting"
Distribution = run_path(str(vesting / "distribution.py"))["Distribution"]
d = Distribution(vm, admin_keypair, mint_pubkey, beneficiary_keypairs, plan, 10**18)
d.create_accounts()
d.fund(int(plan["total"]))
d.attempt(beneficiary_keypairs[0].pubkey(), plan["end"], 0)
```

- Use disposable in-process signers. The caller provides the existing VM, fee and rent balances, mint, admin ATA and beneficiaries. The shared runner performs no airdrops or issuance. A separate mint with 400M tokens serves the original standalone exercise. A shared 1B mint with 600M in the admin ATA retains 200M there after distributing the 400M presale reserve. Supply arguments and payments are in base units.
- Construction verifies signature checks, the classic SPL image, mint supply, revoked authorities, the full beneficiary set, capped amounts, every leaf payload and reconstructed Keccak tree. It loads the [cached pinned Rewards image](../claims/pins.json) into the VM once. Use a VM without an existing Rewards deployment. No secret key is returned, printed or passed to Node.
- `create_accounts()` uses the admin to create beneficiary ATAs. Their starting balances must be zero. `fund(deposit, failure=None)` checks vault creation and admin balance changes, including rollback on an expected failure. `amount(wallet_pubkey)` reads an existing ATA and `snapshot(wallet_pubkey)` returns `(claimed, paid)` after funding. The latter matches the claim PDA and distribution counter to the wallet and vault. Keep beneficiary balances isolated from other movements throughout the experiment.
- `attempt(wallet_pubkey, at, requested, failure=None, **options)` advances the local clock without rewinding it. A request of zero claims all currently available units. The optional negative controls remain `signed`, `when`, `leaf_for`, `destination` and `rollback`. Expected failures are checked against the VM error and must leave the observed balances unchanged.
- `d.dist` is the distribution public key. Successful claims populate `d.claims`, `d.sizes` and `d.costs`. Exact signed transaction replays must fail. The caller still needs to reconcile claims against Sale and independently verify activation, mint, custody and beneficiary provenance. A Rewards proof alone cannot establish those facts.

## Regression checks

With the existing local VM, Noble hashes from the isolated Card lab and cached Rewards image, run from the repository root.

```powershell
node --test platform/studio/vesting/allocations.test.mjs
& './platform/studio/cards/probes/.local/lab/Scripts/python.exe' -I -u platform/studio/vesting/replay.py
& './platform/studio/cards/probes/.local/lab/Scripts/python.exe' -I -u platform/studio/vesting/replay.py --depth-14
```

The captured runs before and after extraction each reconciled 45 signed payments to 41 recipients for exactly 400,000,000,000,000,000 base units. Both rejected the same ten invalid operations and completed with zero vault balance. Costs vary with the disposable keys.

| Proof depth | Largest signed claim | Compute units before extraction | Compute units after extraction |
| ---: | ---: | ---: | ---: |
| 6 | 741 bytes | 270,249–280,757 | 271,600–285,253 |
| 14 | 997 bytes | 528,084–540,245 | 532,584–541,745 |

A separate in-memory compatibility check used 100 recipients at depth 7, a 1B supply and an unrelated 400M token balance. The runner rejected a clock rewind and underfunding, reconciled 100 full claims of 773 bytes each, preserved the unrelated balance and left 200M with the admin. That check did not create a pool or establish any live custody guarantee.
