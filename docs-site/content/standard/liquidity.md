# Permanent initial liquidity

A liquidity pool holds tokens and SOL so traders can exchange them. The standard pairs **all accepted SOL** with **{{allocation.liquidity}}% of the original token supply**.

The intended permanent lock prevents the initial position owner from taking that liquidity back. It does not fix the ratio of tokens to SOL. Trades change both balances. Later positions and other pools can follow different rules.

## How to read an opening valuation

For a standard release, {{allocation.presale}}% of supply sells at the presale price. At the same opening price, the implied value of the whole supply is {{fdvMultiple}} times the accepted SOL. This is the opening fully diluted valuation (FDV).

For example, accepting 100 SOL implies 250 SOL of opening FDV. The initial pool contains 100 SOL and tokens initially priced at another 100 SOL. Only 100 SOL is held on the SOL side. This example excludes rounding and price movement.

[Check the pool and lock record](/resources/contracts/) before relying on any liquidity claim.
