# token-radar-01

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/shangenb666/token-radar-01/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/shangenb666/token-radar-01/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

A token launch radar that accounts for **all 758 protocols** in the sealed snapshot: **198 ranked** (records no token, passes the watchlist product rules with the $50M floor removed; the 40-protocol watchlist is a subset), **416 already trade**, **144 excluded** with the exact rule named per protocol in a coverage ledger.

Each ranked protocol is priced by comparable multiples — TVL × the shrunk category-median mcap/TVL of live-token protocols × growth × maturity × breadth — and shown with a **P10–P90 range** from the category's own multiple dispersion. The pricing function is **backtested out of sample** on the 128 protocols that already trade with a recorded market cap (5-fold, two fold schemes: AUC 0.732/0.750 for market cap ≥ $100M, interval coverage 68%/65% against a nominal 80%). Every farm plan is **costed** — gas on the cheapest named chain, active time at $15/h, capital and slippage — to a net EV, a net $/active-hour and a do/marginal/don't verdict (34 of 198 net-positive; 12 clear the DO bar).

Ranking basis: `implied_value_usd` descending. The P10–P90 range does not affect rank. Implied value is a model estimate of scale, not a price or a launch prediction.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json>
```

Node 22, standard library only, no network. Two runs on the same snapshot write byte-identical `board.json`, `data.js` and `dossier.json`.

---

Entered on [make.fun](https://make.fun/?ref=xt6z1twn&utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards
