# Trading fees

**{{openingFeePercent}}% is the rounded opening rate.** The preview uses **{{previewOpeningPercent}}%** at activation. It falls in equal steps every second to **{{normalFeePercent}}%** after **{{protectionSeconds}} seconds**. No live pool is verified here.

At the first step, a simulated 1 SOL purchase costs {{previewFeeSol}} SOL in trading fees. The remaining {{previewNetSol}} SOL enters the trade before market impact. The preview defaults to waiting for the ordinary rate.

Fees round up to whole lamports. On a very small purchase, this can put the effective rate above the fee ceiling. In that case the preview blocks the review.

## Where fees go

The intended split of gross pool fees is 20% for the protocol, 40% compounded into liquidity and 40% for 10X. The 10X share assumes it holds the sole fee-earning position. Additional liquidity, referral rules and rounding may change actual receipts. No specific receipt is verified here. A referral share would need separate evidence and must not be counted twice. Only verified, available net receipts can support operations.

Network costs are separate and can apply even if a transaction fails. Check the fee amount, price impact and minimum output on a fresh [launch quote](/memes/protection/).
