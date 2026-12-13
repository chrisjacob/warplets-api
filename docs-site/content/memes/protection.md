# Public launch protection

The preview opens at **{{previewOpeningPercent}}%** ({{openingFeePercent}}% rounded). The fee drops every second for **{{protectionSeconds}} seconds**. During the last second of protection the scheduled rate is still {{previewPenultimatePercent}}%. It then reaches {{normalFeePercent}}%.

The default is to wait for the normal fee period. No live pool is verified and the preview cannot place a trade.

## Read a quote

- **Market FDV** uses the pool price multiplied by original supply.
- **Entry FDV** uses total swap spend divided by expected tokens, multiplied by original supply. This includes the estimated swap fee and price impact.
- **Price impact** is the movement caused by the size of the trade.
- **Minimum output** is the smallest token amount the trade should accept under its stated limits.

Compare the fee in SOL, expected tokens, minimum output, maximum spend, fee ceiling, network costs and quote expiry. A fee countdown cannot predict the final execution price.

> A protected purchase would require explicit high-fee acknowledgement before wallet approval. If the quote expires or terms change, review a fresh quote. Waiting carries no commitment to buy.

[Read the fee breakdown](/standard/fees/)
