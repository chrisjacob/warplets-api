# Commitments and refunds

A commitment is SOL set aside for a presale. Subtract withdrawals to find your **remaining commitment**. On a successful launch, the **accepted amount** buys tokens. You can recover any excess.

## Regular limits

- The planned commitment per wallet is ${{commitmentUsd.0}} to ${{commitmentUsd.1}}.
- The accepted total must be between ${{raiseUsd.0}} and ${{raiseUsd.1}} with at least {{minWallets}} funded eligible wallets.
- Limits convert to fixed SOL amounts at opening. Their dollar equivalents can drift.
- A regular presale lasts {{presaleHours}} hours. You can withdraw until close, even if you lose [Card eligibility](/memes/eligibility/).

## Founding schedule

The plan sets a **{{presale.targetHours}}-hour target**. An early close requires all funding conditions and at least {{presale.noticeHours}} hours’ notice. It must happen at the announced instant. Missing that instant, even by one second, or rescheduling requires fresh notice of at least {{presale.noticeHours}} hours for another early close.

If the target passes without a valid close, funding can continue until the hard deadline {{presale.backstopYears}} year after it opens. The deadline cannot move later. No opening date is confirmed.

## Why acceptance can be lower

The sale uses the largest feasible total that respects the **{{capPercent}}% of supply** cap per wallet. Commitments scale proportionally, subject to this cap. If exactly {{minWallets}} wallets qualify with funds at close, each must receive the same token amount for the sale to succeed.

For example, suppose 39 eligible wallets each offer the opening equivalent of $1,000 and the fortieth offers $50. Each could contribute at most $50 toward an equal allocation. The feasible total is $2,000, below the minimum, so the sale fails despite the high total offered.

The allocation uses two rounding steps. First divide the accepted SOL in whole lamports, respecting the cap. Then divide the presale tokens in their smallest units using those accepted amounts. At each step, round down first. Give leftover units to the largest fractional remainders, breaking ties by wallet address in ascending ASCII order.

Current demand can fall after withdrawals. An oversubscribed sale can still fail if too few wallets qualify.

## What happens at close?

A wallet confirmed ineligible at close receives no tokens. Its remaining commitment is refundable even if other eligible wallets go on to launch. Withdrawals and earlier refunds are deducted once.

For a regular sale, funding stops at the original cutoff. If eligibility at that time cannot be verified, the sale is cancelled. A later ownership check cannot replace the missing evidence. There is no extension or rollover.

A successful sale requires a verified public opening within {{presale.recoveryMinutes}} minutes of close. Trading may start at close and must start **before** the full {{presale.recoveryMinutes}} minutes have elapsed. The window runs from the valid close or hard cutoff. A late check cannot extend it. Once non-opening and the recovery of funds are confirmed, your full remaining commitment becomes refundable, after subtracting withdrawals and prior refunds.

For example, if the sale closes at 12:00 UTC, an opening at 12:59:59 is in time. An opening at 13:00:00 is late. Evidence arriving later can still establish that trading opened in time.

**If opening is uncertain, funds stay frozen while the records are checked.** Refunds for a cancelled or failed sale require confirmation that no opening occurred. The refund covers every buyer’s remaining principal, deducting prior withdrawals and refunds.

For example, after committing 5 SOL and withdrawing 2 SOL, you have 3 SOL left. Once it is confirmed that the sale failed to open, those 3 SOL are refundable. A successful sale accepting 2.5 SOL leaves 0.5 SOL in excess.

No live funding or refund service is available here. [Review the launch checklist](/standard/risks/).
