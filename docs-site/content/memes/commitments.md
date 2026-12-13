# Commitments and refunds

A commitment is the SOL a wallet puts into a presale. The **accepted amount** is the part that actually buys tokens. The difference belongs to the buyer as a refund.

## Regular limits

- Target commitment per wallet is ${{commitmentUsd.0}} to ${{commitmentUsd.1}}.
- The accepted total must be between ${{raiseUsd.0}} and ${{raiseUsd.1}} with at least {{minWallets}} funded eligible wallets.
- Limits convert to fixed SOL amounts at opening. Their dollar equivalents can drift.
- Withdrawals are planned until closing. Check the published closing and early-close rules before funding.

## Why acceptance can be lower

The largest feasible total must respect the **{{capPercent}}% of supply** cap per wallet. Commitments scale proportionally, subject to this cap. If exactly {{minWallets}} wallets fund the sale, each must receive the same token amount to fill it. Small commitments can therefore limit the whole sale.

Current funded demand can fall after withdrawals. Peak demand records the past high. An oversubscribed sale can still fail if too few wallets qualify.

## Refunds

Excess commitments are refundable. Failure calls for full refunds with no automatic rollover. Exact claim timing and withdrawal support must be verified before a sale. A refund estimate becomes spendable only after recovery to your wallet.

[See the launch checklist](/standard/risks/)
