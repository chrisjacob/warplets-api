# Trading fees

The standard targets an opening swap fee of **{{openingFeePercent}}%**, falling linearly to **{{normalFeePercent}}%** over **{{protectionSeconds}} seconds**. The ordinary rate then stays at {{normalFeePercent}}% in the official pool.

At the opening rate, a 1 SOL swap could pay 0.9 SOL in pool fees alone. The remaining 0.1 SOL would enter the trade before market impact. Waiting for the ordinary rate is the default choice in the preview.

## Where fees go

The intended split of gross pool fees is 20% for the protocol, 40% compounded into liquidity and 40% for 10X. The 10X share assumes it holds the sole fee-earning position. Additional liquidity, referral rules and rounding may change actual receipts. No specific receipt is verified here.

Network costs are separate and can apply even if a transaction fails. Check the fee amount, price impact and minimum output on a fresh [launch quote](/memes/protection/).
