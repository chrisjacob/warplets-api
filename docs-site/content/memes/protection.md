# Public launch protection

The first **{{protectionSeconds}} seconds** after public activation are designed to carry a high trading fee. It starts at {{openingFeePercent}}% and falls toward {{normalFeePercent}}%. The preview defaults to the normal fee period and cannot place a trade.

## Read a quote

- **Market FDV** uses the pool price multiplied by original supply.
- **Entry FDV** uses total swap spend divided by expected tokens, multiplied by original supply. This includes the estimated swap fee and price impact.
- **Price impact** is the movement caused by the size of the trade.
- **Minimum output** is the smallest token amount the trade should accept under its stated limits.

Compare the fee in SOL, expected tokens, minimum output, maximum spend, fee ceiling, network costs and quote expiry. A fee countdown cannot predict the final execution price.

> A protected purchase would require explicit high-fee acknowledgement before wallet approval. If the quote expires or terms change, review a fresh quote. Waiting carries no commitment to buy.

[Read the fee breakdown](/standard/fees/)
