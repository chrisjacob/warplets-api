# Public Devnet controls · 13 December 2026

The [public manifest](proof.json) records finalized Devnet transactions from the isolated faucet-funded test. These runs establish a cooperative launch and a separate buyer-only recovery. The [native economics](../meteora/eight/README.md) still differ from the approved terms across 300 of 379 rows. Keep real funding disabled.

- [Failed-sale refund verification](../meteora/devnet-refund/AUDIT.md)
- [Standalone DAMM v2 verification](../meteora/devnet-pool/AUDIT.md)
- [40 sponsored positions, pool lock and partial claim verification](../meteora/devnet-success/AUDIT.md)

Read public evidence using the [isolated Python environment](../VM_CHECKS.md#local-inputs). This command has no signing or wallet access.

```powershell
& .\platform\studio\cards\probes\.local\lab\Scripts\python.exe -I -B platform/studio/devnet/audit.py platform/studio/devnet/proof.json
```

Only the public message and address data belong in this repository. The disposable wallet is local. The next separate test uses the remaining tokens from the same rehearsal for synthetic reserve account funding, a buy, a sale and a fee claim. No custom program was deployed.
