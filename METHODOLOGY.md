# Token Radar (radar-3): methodology

## The question

If a protocol that records no token launched one at its current record, what
would it be worth, how wide is the honest range around that number, and is
farming it worth a reader's gas, time and capital? The board does not predict
whether or when a token launches.

## Coverage: 758 accounted for

Every protocol in the snapshot gets one status and the rule that produced it:

- **198 ranked** — records no token (no market cap, CoinGecko id or symbol),
  category is not Bridge / Canonical Bridge / Liquid Staking / Liquid
  Restaking / Restaked BTC / CEX, name has no version marker and no
  wrapped/staked/staking word, and does not begin with an exchange name. This
  is the house watchlist rule with the $50M floor removed, so all 40 watchlist
  protocols are ranked. Twenty ranked protocols sit above the floor without
  being on the watchlist; the snapshot does not carry the parent-product
  record that kept them off it, so they are ranked on their own record and
  flagged "above floor, verify parent" rather than silently dropped or
  silently trusted.
- **416 live** — a token is recorded. 128 carry a market cap and form the
  comparables/backtest universe; 288 record a symbol or CoinGecko id but no
  market cap.
- **144 excluded** — 42 CEX, 38 Liquid Staking, 28 Bridge, 15 Canonical
  Bridge, 11 version-marker pools, 5 wrapped/staked names, 3 Liquid Restaking,
  2 Restaked BTC.

The full ledger is in `board.json` (`accounted`) and the dashboard's Coverage
tab. "Records no token" is DefiLlama's record, not proof none exists.

## Pricing and ranges

    comps   = category median mcap/TVL among live-token protocols, each ratio
              winsorised at 2.0, shrunk toward the global median (0.214x,
              prior weight 5), clamped to [0.05, 1.00]
    implied = TVL x comps x (1 + clamp(change_7d,-50,150)/100 x 0.30)
              x (0.80 + min(age_days,1095)/1095 x 0.20)
              x (1 + 0.025 x min(chains-1,4))

Rank is by implied value descending. P10/P90 replace comps with the
category's P10/P90 multiple, shrunk toward the global P10/P90 the same way;
the range does not affect rank and is not capped at 1.0x TVL, because live
comparables often trade above TVL (capping it dropped holdout coverage from
68% to 54%). Adjustment weights are half of radar-2's: a holdout ablation
showed the full weights hurt out-of-sample rank correlation.

Top of the board: Steakhouse Financial $1.38B [$934.8M–$5.41B], Sentora
Curator $1.34B [$901.8M–$5.22B] (flagged above-floor), Gauntlet $811.7M
[$548.2M–$3.17B], Veda $239.9M [$19.1M–$2.20B]. Risk Curators prices off a
single live comparable, which is exactly why its range is wide.

## Backtest (holdout, computed at run time)

Universe: the 128 protocols with a recorded market cap > $0 (22 at or above
$100M). Five folds, category comps rebuilt from training folds only, under two
assignments (slug order; market-cap stratified):

| scheme | AUC ≥$100M | AUC ≥$10M | Spearman | median \|log10 err\| | within 3x | median pred/actual | P10–P90 coverage |
|---|---|---|---|---|---|---|---|
| slug-order | 0.732 | 0.728 | 0.407 | 0.69 | 36% | 1.10x | 68% |
| stratified | 0.750 | 0.741 | 0.434 | 0.64 | 35% | 1.08x | 65% |

TVL alone scores AUC 0.767 on the ≥$100M task: size does most of the work and
the model does not beat it on that one number, though it adds category,
growth, age and breadth structure the ranking needs. Calibration by predicted
quintile (slug folds): median predicted vs actual runs $1.3M/$5.0M,
$2.5M/$9.0M, $7.2M/$10.9M, $20.2M/$12.3M, $209.8M/$46.3M — the model
under-prices the bottom and over-prices the top. Read implied value as scale.

**Limitation, stated plainly:** this is a cross-sectional holdout. The
snapshot is one date and records no launch dates, so a genuine
predict-the-launch validation is impossible from this input; what is
validated is whether the pricing function, denied a protocol's own market
cap, recovers its scale and rank. Only 128 of 416 live-token protocols carry
a market cap, and they skew large.

## Farm economics

Each plan: capital by TVL tier ($50–$250), cheapest named chain for gas,
one qualifying action a week over a 30–60 day hold, active minutes valued at
$15/h, capital at 5% APR, 0.3% slippage. Gross EV is conditional on a launch
at implied value, assuming 5% of value reaches early users spread over 2.5%
of TVL farming for it, with a 40% eligibility factor:

    gross = capital x (implied/TVL) x (0.05/0.025) x 0.40
    net   = gross - (gas + time + capital cost + slippage)

Verdict: DO when net > 0 and net/active-hour ≥ $10, MARGINAL when net > 0,
DON'T otherwise. Result: 12 DO, 22 MARGINAL, 164 DON'T; 34 of 198 plans are
net-positive under these assumptions. Best net/hour: Gauntlet $52.32/h,
Steakhouse Financial $50.73/h, Sentora Curator $48.28/h. The assumptions are
printed wherever a verdict appears, because changing them moves the verdict.

## Reproducing

`node main.ts --input <snapshot.json>` with `MAKEFUN_OUTPUT_DIR` set. No
clock, randomness or network in the scoring path; two runs are byte-identical,
including `dossier.json` built by the vendored `buildDossier`.
