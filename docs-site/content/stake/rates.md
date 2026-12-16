# APR and APY

Read the reward end date and remaining budget before comparing annual rates. A short reward period can produce a large annualised number.

## APR

Estimated annual percentage rate extends the current reward pace over 365 days with no reinvestment. For example, an illustrative 12% APR with one month left implies roughly 1% over that month if the pace and total stake stay unchanged.

The **estimated rate to end** divides remaining staking rewards by total stake at the snapshot. It assumes an unchanged pool through the actual end date. Neither rate predicts future deposits or withdrawals.

When a snapshot goes stale, 10X hides estimated rates. Reloading reads the latest available snapshot. It does not collect fresh data. Check the observation time before comparing rates.

## APY

Estimated annual percentage yield models reinvesting rewards at a stated frequency. Compare it only when you know the interval, fees and assumptions. [Compounding](/stake/compounding/) is a personal choice. It is never automatic.

## Why a feed weight is different

A [discovery weight](/social/discovery/) applies only to recommendations. Your pool share depends on your staked token quantity and the pool total. A stronger feed weight does not change that calculation.

## What the estimate omits

Neither figure extends emissions beyond their actual end. Changes in stake, token price and transaction costs can change the outcome. Token rewards do not imply gains in SOL or dollars. An unavailable rate means there is insufficient verified information to estimate one.
