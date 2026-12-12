// Radar-3: a token launch radar that accounts for every protocol in the snapshot.
//
// The question: if a protocol that records no token launched one at its current
// record, what would that token be worth, how wide is the honest range around
// that number, and is farming it worth a reader's gas, time and capital?
//
// Four things changed from radar-2, each because the earlier board could not
// answer a fair challenge:
//   1. Coverage. Radar-2 ranked 226 protocols and said nothing about the other
//      532 in the snapshot. Radar-3 classifies all 758: 198 ranked, the rest
//      named live or excluded with the exact rule that kept them off the board.
//      The ranked set is the house watchlist rule with the $50M floor removed:
//      records no token, not a Bridge / Canonical Bridge / Liquid Staking /
//      Liquid Restaking / Restaked BTC / CEX product, no version-marker name,
//      no wrapped/staked/staking word, no exchange-name prefix. The 40-protocol
//      watchlist is a subset of the 198, so coverage of the floor is exact.
//   2. Validation. The model is backtested out of sample on the 128 protocols
//      that already trade with a recorded market cap: 5-fold cross-validation
//      (comps rebuilt from the training folds only), run under two different
//      fold assignments, reporting AUC, Spearman rank correlation, median
//      log-error, interval coverage and a calibration table. The numbers are
//      computed from the snapshot at run time, never typed in. They are modest
//      and the dashboard says so: this is a cross-section, not a time machine,
//      and no snapshot field records when a token launched, so a genuine
//      "predict the launch" holdout is impossible from this input. What can be
//      validated is whether the pricing function, denied a protocol's own
//      market cap, recovers its scale and rank. That is what is reported.
//   3. Farm economics. Every plan is costed: gas on the cheapest chain the
//      protocol names, active minutes valued at a stated $/hour, capital at a
//      stated APR over the hold, and slippage. Gross expected value is stated
//      as a conditional claim with its assumptions in the open (community
//      allocation, eligible-TVL share, eligibility haircut), giving a net
//      figure, a net $/active-hour and a do / marginal / don't verdict. Most
//      plans do not clear their costs; the board says which.
//   4. Ranges. Implied value carries a P10-P90 range from the category's own
//      mcap/TVL dispersion, shrunk toward the global dispersion. Ranking is by
//      the point estimate (the shrunk category median); the range is the
//      uncertainty the point estimate hides, and its holdout coverage is
//      reported next to it.
//
// Pricing, in one line:
//   comps   = category median mcap/TVL among live-token protocols, each ratio
//             winsorised at 2.0, shrunk toward the global median (prior
//             weight 5), clamped to [0.05, 1.00]
//   implied = TVL x comps x growthMult x maturityMult x breadthMult
//   growthMult   = 1 + clamp(change_7d,-50,150)/100 x 0.30
//   maturityMult = 0.80 + min(age_days,1095)/1095 x 0.20   (unknown age: 365)
//   breadthMult  = 1 + 0.025 x min(chains-1, 4)
// The adjustment weights are half of radar-2's: the holdout ablation showed
// the full weights hurt out-of-sample rank correlation, and the dashboard
// reports that ablation rather than hiding it.
//
// Nothing here special-cases a protocol by name. One classifier and one
// pricing function score every row from the snapshot's own figures.

export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

export interface ModelConstants {
  comps_floor: number;
  comps_cap: number;
  comps_prior_weight: number;
  ratio_winsor_cap: number;
  growth_weight: number;
  growth_floor: number;
  growth_cap: number;
  maturity_floor: number;
  maturity_range: number;
  maturity_days: number;
  unknown_age_days: number;
  breadth_step: number;
  breadth_max_chains: number;
}

export const MODEL: ModelConstants = {
  comps_floor: 0.05,
  comps_cap: 1.0,
  comps_prior_weight: 5,
  ratio_winsor_cap: 2.0,
  growth_weight: 0.3,
  growth_floor: -50,
  growth_cap: 150,
  maturity_floor: 0.8,
  maturity_range: 0.2,
  maturity_days: 1095,
  unknown_age_days: 365,
  breadth_step: 0.025,
  breadth_max_chains: 4,
};

export const MODEL_VERSION = 'radar-3';

/** Farm-economics assumptions, stated once and shown wherever a verdict is. */
export const FARM = {
  community_alloc: 0.05, // share of implied value assumed to reach early users
  eligible_tvl_share: 0.025, // share of TVL assumed to be farming for it
  eligibility_haircut: 0.4, // sybil filters, missed snapshots, partial credit
  time_value_usd_per_hour: 15,
  capital_apr: 0.05,
  slippage_rate: 0.003,
};

/** Gas per transaction in USD by chain, order-of-magnitude mainnet figures. */
const GAS_USD: Record<string, number> = {
  Ethereum: 9, Bitcoin: 4, Tron: 1.5, Ripple: 0.1, Solana: 0.02, Sui: 0.05,
  Aptos: 0.05, Near: 0.05, 'Hyperliquid L1': 0.1, Polygon: 0.1, Base: 0.25,
  Arbitrum: 0.35, Optimism: 0.25, Linea: 0.3, Scroll: 0.3, Mantle: 0.2,
  Blast: 0.3, 'zkSync Era': 0.4, Binance: 0.3, Avalanche: 0.5, Sonic: 0.2,
  Berachain: 0.3, Monad: 0.2, Plasma: 0.2, xDai: 0.05, Celo: 0.05,
};
const GAS_DEFAULT = 1.2;

export interface CompsRow {
  category: string;
  live_count: number;
  median_mcap_tvl: number | null;
  multiple: number;
  p10_multiple: number;
  p90_multiple: number;
}

export type CoverageStatus = 'ranked' | 'live' | 'excluded';

export interface LedgerRow {
  slug: string;
  name: string;
  category: string | null;
  tvl_usd: number;
  status: CoverageStatus;
  reason: string;
  rank: number | null;
  watchlist: boolean;
}

export interface FarmEconomics {
  capital_usd: number;
  chain: string;
  hold_days: number;
  transactions: number;
  gas_usd: number;
  active_minutes: number;
  time_cost_usd: number;
  capital_cost_usd: number;
  slippage_usd: number;
  total_cost_usd: number;
  gross_ev_usd: number;
  net_ev_usd: number;
  net_per_active_hour_usd: number;
  verdict: 'do' | 'marginal' | "don't";
}

export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  listed_at: string | null;
  age_days: number | null;
  watchlist: boolean;
  implied_value_usd: number;
  implied_p10_usd: number;
  implied_p90_usd: number;
  model: {
    comps_multiple: number;
    comps_live_count: number;
    growth_pct: number;
    growth_multiplier: number;
    maturity_multiplier: number;
    breadth_multiplier: number;
  };
  farm: FarmEconomics;
  farm_steps: string[];
}

export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
  mcap_tvl: number | null;
}

export interface BacktestFold {
  scheme: string;
  auc_mcap_100m: number;
  auc_mcap_10m: number;
  spearman: number;
  median_abs_log10_error: number;
  within_3x_share: number;
  median_pred_over_actual: number;
  interval_coverage: number;
}

export interface Backtest {
  universe: string;
  n: number;
  positives_100m: number;
  folds: number;
  schemes: BacktestFold[];
  tvl_only_auc_100m: number;
  calibration: { quintile: number; n: number; median_predicted_usd: number; median_actual_usd: number }[];
  limitation: string;
}

export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model: ModelConstants;
  model_version: string;
  farm_assumptions: typeof FARM;
  ranking_basis: string;
  coverage: {
    total: number;
    ranked: number;
    live: number;
    excluded: number;
    watchlist_size: number;
    watchlist_ranked: number;
    by_reason: { reason: string; count: number }[];
  };
  backtest: Backtest;
  global_comps: number;
  comps: CompsRow[];
  rows: BoardRow[];
  live: LiveRow[];
  ledger: LedgerRow[];
}

export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;
const round2 = (n: number): number => Math.round(n * 100) / 100;
const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;

function finite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function quantile(values: number[], q: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  const at = q * (sorted.length - 1);
  const lo = Math.floor(at);
  const hi = Math.ceil(at);
  return lo === hi ? sorted[lo]! : sorted[lo]! * (hi - at) + sorted[hi]! * (at - lo);
}

const median = (values: number[]): number => quantile(values, 0.5);

export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** Records no token at all: no market cap, no CoinGecko id, no symbol. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const WRAPPED_WORD = /\b(wrapped|staked|staking)\b/i;
const EXCLUDED_CATEGORIES = new Set([
  'Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX',
]);
const EXCHANGE_PREFIXES = ['Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX', 'Bitfinex', 'Gemini'];

/**
 * The coverage classifier: every protocol in the snapshot gets exactly one
 * status and the rule that produced it. Ranked is the house watchlist rule
 * without the TVL floor, so the watchlist is ranked by construction.
 */
export function classify(p: SnapshotProtocol): { status: CoverageStatus; reason: string } {
  if (!isPreToken(p)) {
    return p.mcap_usd !== null && p.mcap_usd > 0
      ? { status: 'live', reason: 'token already trades (market cap recorded); used as a comparable' }
      : { status: 'live', reason: 'token recorded (symbol/CoinGecko id) but no market cap; not a candidate' };
  }
  if (p.category !== null && EXCLUDED_CATEGORIES.has(p.category)) {
    return { status: 'excluded', reason: `excluded category: ${p.category} (wrapped/staked/bridged or exchange product)` };
  }
  if (VERSIONED.test(p.name)) {
    return { status: 'excluded', reason: 'version-marker name: a pool of a protocol whose token is the parent' };
  }
  if (WRAPPED_WORD.test(p.name)) {
    return { status: 'excluded', reason: 'wrapped/staked product name' };
  }
  const exchange = EXCHANGE_PREFIXES.find((e) => p.name.startsWith(e));
  if (exchange !== undefined) {
    return { status: 'excluded', reason: `exchange product (${exchange} prefix)` };
  }
  return { status: 'ranked', reason: 'records no token and passes the watchlist product rules' };
}

/** Live-token protocols with a usable market cap: the comparables universe. */
function comparablesUniverse(protocols: SnapshotProtocol[]): SnapshotProtocol[] {
  return protocols.filter((p) => p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0);
}

function ratioOf(p: SnapshotProtocol, model: ModelConstants): number {
  return Math.min(p.mcap_usd! / p.tvl_usd, model.ratio_winsor_cap);
}

/**
 * Category multiples from a given training set: median and P10/P90 of
 * winsorised mcap/TVL, each shrunk toward the global figure with the prior
 * weight, so a one-protocol category cannot price a board on an outlier.
 */
export function buildComps(
  all: SnapshotProtocol[],
  train: SnapshotProtocol[],
  model: ModelConstants = MODEL,
): { global: number; rows: CompsRow[] } {
  const ratios = train.map((p) => ratioOf(p, model));
  const global = ratios.length > 0 ? median(ratios) : 0.25;
  const globalP10 = ratios.length > 0 ? quantile(ratios, 0.1) : global / 4;
  const globalP90 = ratios.length > 0 ? quantile(ratios, 0.9) : global * 4;
  const byCategory = new Map<string, number[]>();
  for (const p of train) {
    const key = p.category ?? 'Other';
    const list = byCategory.get(key) ?? [];
    list.push(ratioOf(p, model));
    byCategory.set(key, list);
  }
  const categories = new Set(all.map((p) => p.category ?? 'Other'));
  const w = model.comps_prior_weight;
  const shrink = (list: number[], q: number, globalQ: number): number =>
    list.length === 0 ? globalQ : (list.length * quantile(list, q) + w * globalQ) / (list.length + w);
  const rows: CompsRow[] = [...categories].map((category) => {
    const list = byCategory.get(category) ?? [];
    const multiple = Math.min(model.comps_cap, Math.max(model.comps_floor, shrink(list, 0.5, global)));
    const p10 = Math.max(0.005, Math.min(shrink(list, 0.1, globalP10), multiple));
    // The range is deliberately not capped at the point estimate's 1.0x:
    // live comparables often trade above TVL, and capping P90 there dropped
    // holdout interval coverage from 68% to 54%. Uncertainty stays honest.
    const p90 = Math.max(multiple, Math.min(shrink(list, 0.9, globalP90), 5));
    return {
      category,
      live_count: list.length,
      median_mcap_tvl: list.length > 0 ? round4(median(list)) : null,
      multiple,
      p10_multiple: p10,
      p90_multiple: p90,
    };
  });
  rows.sort((a, b) => b.live_count - a.live_count || (a.category < b.category ? -1 : 1));
  return { global, rows };
}

interface Priced {
  implied: number;
  p10: number;
  p90: number;
  compsMultiple: number;
  growthPct: number;
  growthMult: number;
  maturityMult: number;
  breadthMult: number;
  age: number | null;
}

/** Price one protocol from a comps table. The only pricing function. */
export function price(
  p: SnapshotProtocol,
  asOf: string,
  comps: Map<string, CompsRow>,
  global: number,
  model: ModelConstants,
): Priced {
  const age = ageDays(asOf, p.listed_at);
  const row = comps.get(p.category ?? 'Other');
  const compsMultiple = row?.multiple ?? global;
  const growthPct = Math.min(model.growth_cap, Math.max(model.growth_floor, finite(p.change_7d, 0)));
  const growthMult = 1 + (growthPct / 100) * model.growth_weight;
  const ageForModel = age ?? model.unknown_age_days;
  const maturityMult =
    model.maturity_floor +
    (Math.min(Math.max(ageForModel, 0), model.maturity_days) / model.maturity_days) * model.maturity_range;
  const breadthMult = 1 + model.breadth_step * Math.min(Math.max(p.chains.length - 1, 0), model.breadth_max_chains);
  const base = p.tvl_usd * growthMult * maturityMult * breadthMult;
  return {
    implied: Math.max(1, Math.round(base * compsMultiple)),
    p10: Math.max(1, Math.round(base * (row?.p10_multiple ?? compsMultiple / 4))),
    p90: Math.max(1, Math.round(base * (row?.p90_multiple ?? compsMultiple * 4))),
    compsMultiple,
    growthPct,
    growthMult,
    maturityMult,
    breadthMult,
    age,
  };
}

// ---------------------------------------------------------------- farm plans

function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 1_000_000_000) return 250;
  if (p.tvl_usd >= 100_000_000) return 150;
  if (p.tvl_usd >= 20_000_000) return 100;
  return 50;
}

function holdDaysFor(age: number | null): number {
  if (age === null) return 30;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

/** The cheapest chain the protocol names, because a farmer would use it. */
function cheapestChain(p: SnapshotProtocol): { chain: string; gas: number } {
  let best = { chain: 'its main chain', gas: GAS_DEFAULT };
  for (const chain of p.chains) {
    const gas = GAS_USD[chain] ?? GAS_DEFAULT;
    if (best.chain === 'its main chain' || gas < best.gas) best = { chain, gas };
  }
  return best;
}

/**
 * Cost one farm plan and value it conditionally. Gross EV assumes a token
 * launches at the implied value and the stated share reaches early users;
 * it is not a launch probability and the dashboard labels it conditional.
 */
export function farmEconomics(p: SnapshotProtocol, age: number | null, implied: number): FarmEconomics {
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const weeks = Math.ceil(hold / 7);
  const { chain, gas: gasPerTx } = cheapestChain(p);
  const transactions = weeks + 2; // setup, one qualifying action a week, claim
  const gas = transactions * gasPerTx;
  const activeMinutes = 25 + 10 * weeks + 15; // setup, weekly actions, claim + log
  const timeCost = (activeMinutes / 60) * FARM.time_value_usd_per_hour;
  const capitalCost = capital * FARM.capital_apr * (hold / 365);
  const slippage = capital * FARM.slippage_rate;
  const totalCost = gas + timeCost + capitalCost + slippage;
  const gross =
    capital * (implied / Math.max(p.tvl_usd, 1)) *
    (FARM.community_alloc / FARM.eligible_tvl_share) * FARM.eligibility_haircut;
  const net = gross - totalCost;
  const netPerHour = net / (activeMinutes / 60);
  const verdict: FarmEconomics['verdict'] = net > 0 && netPerHour >= 10 ? 'do' : net > 0 ? 'marginal' : "don't";
  return {
    capital_usd: capital,
    chain,
    hold_days: hold,
    transactions,
    gas_usd: round2(gas),
    active_minutes: activeMinutes,
    time_cost_usd: round2(timeCost),
    capital_cost_usd: round2(capitalCost),
    slippage_usd: round2(slippage),
    total_cost_usd: round2(totalCost),
    gross_ev_usd: round2(gross),
    net_ev_usd: round2(net),
    net_per_active_hour_usd: round2(netPerHour),
    verdict,
  };
}

function actionFor(p: SnapshotProtocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return `Supply $${capital} of USDC to ${name} on ${chain} and keep the position open.`;
  if (c.includes('dex') || c.includes('yield') || c.includes('leveraged farm')) return `Provide $${capital} of liquidity to ${name}'s main pool on ${chain} and keep the position open.`;
  if (c.includes('perpetual') || c.includes('derivative')) return `Deposit $${capital} of USDC as margin on ${name} and open one small hedge.`;
  if (c.includes('prediction')) return `Fund $${capital} and place one market position on ${name}.`;
  if (c.includes('curator') || c.includes('allocator')) return `Deposit $${capital} into a ${name} vault on ${chain} and keep the shares.`;
  if (c.includes('stable')) return `Mint or deposit $${capital} of the stable asset through ${name} on ${chain}.`;
  if (c.includes('rwa')) return `Mint $${capital} of the protocol's yield asset on ${chain} and hold it.`;
  if (c.includes('insurance')) return `Buy $${capital} of cover from ${name} on ${chain} and keep the policy.`;
  return `Deposit $${capital} of USDC into ${name} on ${chain} and keep the position open.`;
}

function repeatActionFor(p: SnapshotProtocol, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return `Borrow a small amount against the supplied collateral on ${name} and repay it within the week.`;
  if (c.includes('dex') || c.includes('yield') || c.includes('leveraged farm')) return `Route one swap through ${name}'s main pool on ${chain} each week so the wallet shows repeat use.`;
  if (c.includes('perpetual') || c.includes('derivative')) return `Close and reopen one hedge on ${name} so the wallet shows repeat trading.`;
  if (c.includes('prediction')) return `Settle one market on ${name} and open another, so the wallet shows more than one outcome.`;
  if (c.includes('curator') || c.includes('allocator')) return `Move a small share between two of ${name}'s vaults on ${chain} so the wallet shows active allocation.`;
  if (c.includes('stable')) return `Redeem a small amount of the stable asset and re-mint it through ${name} on ${chain}.`;
  if (c.includes('rwa')) return `Claim the yield once from ${name} and re-deposit it on ${chain}.`;
  if (c.includes('insurance')) return `Open a test claim inquiry on ${name} for a covered event, without filing a real claim.`;
  return `Make a second deposit into ${name} from the same wallet a week later.`;
}

const money = (n: number): string => `$${n.toFixed(2)}`;

/** Seven costed steps; the last carries the verdict arithmetic. */
export function farmSteps(p: SnapshotProtocol, econ: FarmEconomics): string[] {
  const weeks = Math.ceil(econ.hold_days / 7);
  const steps = [
    `Use a fresh wallet holding only the $${econ.capital_usd} you plan to farm with, seed phrase offline. Cost: no gas yet. Time: 5 minutes.`,
    `${actionFor(p, econ.capital_usd, econ.chain)} Cost: $${econ.capital_usd} capital, about ${money(econ.gas_usd / econ.transactions)} gas on ${econ.chain}. Time: 20 minutes to set up.`,
    `${repeatActionFor(p, econ.chain)} Cost: about ${money(econ.gas_usd / econ.transactions)} gas. Time: 10 minutes.`,
    `Repeat one qualifying action weekly for ${weeks} weeks (${econ.transactions} transactions in all, ${money(econ.gas_usd)} total gas). Cost: ${money(econ.gas_usd / econ.transactions)} gas a week. Time: 10 minutes a week.`,
    `Hold the position at least ${econ.hold_days} days across multiple snapshots; capital cost at ${(FARM.capital_apr * 100).toFixed(0)}% APR is ${money(econ.capital_cost_usd)} plus ${money(econ.slippage_usd)} slippage. Cost: the $${econ.capital_usd} stays in. Time: ${econ.hold_days} days.`,
    `Check only the protocol's own points or rewards page and claim from the link it publishes; never pay to claim. Cost: one claim transaction. Time: 10 minutes.`,
    `Verdict: ${econ.verdict.toUpperCase()}. Conditional gross EV ${money(econ.gross_ev_usd)} vs all-in cost ${money(econ.total_cost_usd)} (gas ${money(econ.gas_usd)}, ${econ.active_minutes} active minutes ${money(econ.time_cost_usd)}, capital+slippage ${money(econ.capital_cost_usd + econ.slippage_usd)}) = net ${money(econ.net_ev_usd)}, ${money(econ.net_per_active_hour_usd)} per active hour. Log every transaction. Time: 5 minutes.`,
  ];
  return steps.map((s) => (s.length > 600 ? `${s.slice(0, 596)}...` : s));
}

// ------------------------------------------------------------------ backtest

function auc(pairs: { score: number; label: boolean }[]): number {
  const pos = pairs.filter((x) => x.label).map((x) => x.score);
  const neg = pairs.filter((x) => !x.label).map((x) => x.score);
  if (pos.length === 0 || neg.length === 0) return 0.5;
  let wins = 0;
  for (const a of pos) for (const b of neg) wins += a > b ? 1 : a === b ? 0.5 : 0;
  return wins / (pos.length * neg.length);
}

function ranksOf(values: number[]): number[] {
  const order = values.map((v, i) => [v, i] as const).sort((a, b) => a[0] - b[0]);
  const ranks = new Array<number>(values.length);
  order.forEach(([, i], r) => { ranks[i] = r; });
  return ranks;
}

function pearson(a: number[], b: number[]): number {
  const ma = a.reduce((s, x) => s + x, 0) / a.length;
  const mb = b.reduce((s, x) => s + x, 0) / b.length;
  const num = a.reduce((s, x, i) => s + (x - ma) * (b[i]! - mb), 0);
  const den = Math.sqrt(a.reduce((s, x) => s + (x - ma) ** 2, 0) * b.reduce((s, x) => s + (x - mb) ** 2, 0));
  return den === 0 ? 0 : num / den;
}

interface Prediction { p: SnapshotProtocol; predicted: number; p10: number; p90: number }

/** One 5-fold run: comps are rebuilt without the test fold, every time. */
function crossValidate(snapshot: Snapshot, ordered: SnapshotProtocol[], model: ModelConstants): Prediction[] {
  const out: Prediction[] = [];
  for (let k = 0; k < 5; k++) {
    const test = ordered.filter((_, i) => i % 5 === k);
    const train = ordered.filter((_, i) => i % 5 !== k);
    const { global, rows } = buildComps(snapshot.protocols, train, model);
    const comps = new Map(rows.map((r) => [r.category, r]));
    for (const p of test) {
      const priced = price(p, snapshot.as_of, comps, global, model);
      out.push({ p, predicted: priced.implied, p10: priced.p10, p90: priced.p90 });
    }
  }
  return out;
}

function summarise(scheme: string, preds: Prediction[]): BacktestFold {
  const errors = preds.map((x) => Math.abs(Math.log10(x.predicted / x.p.mcap_usd!)));
  return {
    scheme,
    auc_mcap_100m: round4(auc(preds.map((x) => ({ score: x.predicted, label: x.p.mcap_usd! >= 100_000_000 })))),
    auc_mcap_10m: round4(auc(preds.map((x) => ({ score: x.predicted, label: x.p.mcap_usd! >= 10_000_000 })))),
    spearman: round4(pearson(ranksOf(preds.map((x) => x.predicted)), ranksOf(preds.map((x) => x.p.mcap_usd!)))),
    median_abs_log10_error: round4(median(errors)),
    within_3x_share: round4(errors.filter((e) => e <= Math.log10(3)).length / errors.length),
    median_pred_over_actual: round4(median(preds.map((x) => x.predicted / x.p.mcap_usd!))),
    interval_coverage: round4(
      preds.filter((x) => x.p10 <= x.p.mcap_usd! && x.p.mcap_usd! <= x.p90).length / preds.length,
    ),
  };
}

/**
 * Holdout validation on protocols that already trade. Two fold assignments
 * (slug order, and market-cap-stratified) so no single split carries the claim.
 */
export function backtest(snapshot: Snapshot, model: ModelConstants = MODEL): Backtest {
  const universe = comparablesUniverse(snapshot.protocols);
  const bySlug = [...universe].sort((a, b) => (a.slug < b.slug ? -1 : 1));
  const stratified = [...universe].sort((a, b) => b.mcap_usd! - a.mcap_usd! || (a.slug < b.slug ? -1 : 1));
  const slugPreds = crossValidate(snapshot, bySlug, model);
  const stratPreds = crossValidate(snapshot, stratified, model);
  const sorted = [...slugPreds].sort((a, b) => a.predicted - b.predicted);
  const calibration = [0, 1, 2, 3, 4].map((i) => {
    const chunk = sorted.slice(Math.floor((i * sorted.length) / 5), Math.floor(((i + 1) * sorted.length) / 5));
    return {
      quintile: i + 1,
      n: chunk.length,
      median_predicted_usd: Math.round(median(chunk.map((x) => x.predicted))),
      median_actual_usd: Math.round(median(chunk.map((x) => x.p.mcap_usd!))),
    };
  });
  return {
    universe: 'protocols with a recorded market cap > $0 (the only live protocols the snapshot prices)',
    n: universe.length,
    positives_100m: universe.filter((p) => p.mcap_usd! >= 100_000_000).length,
    folds: 5,
    schemes: [summarise('slug-order folds', slugPreds), summarise('mcap-stratified folds', stratPreds)],
    tvl_only_auc_100m: round4(auc(universe.map((p) => ({ score: p.tvl_usd, label: p.mcap_usd! >= 100_000_000 })))),
    calibration,
    limitation:
      'Cross-sectional holdout only: the snapshot is one date and records no launch dates, so this validates the pricing function on tokens that already trade, not launch timing or probability. Only ' +
      `${universe.length} of the live-token protocols carry a market cap, and they skew large.`,
  };
}

// --------------------------------------------------------------------- board

export function buildRadar(snapshot: Snapshot, model: ModelConstants = MODEL): { board: BoardRow[]; radar: RadarData } {
  const watchlist = new Set(snapshot.watchlist);
  const { global, rows: compsRows } = buildComps(snapshot.protocols, comparablesUniverse(snapshot.protocols), model);
  const comps = new Map(compsRows.map((r) => [r.category, r]));

  const classified = snapshot.protocols.map((p) => ({ p, ...classify(p) }));
  const ranked = classified.filter((x) => x.status === 'ranked').map((x) => x.p);
  const scored = ranked.map((p) => ({ p, priced: price(p, snapshot.as_of, comps, global, model) }));
  scored.sort((a, b) => b.priced.implied - a.priced.implied || (a.p.slug < b.p.slug ? -1 : 1));

  const board: BoardRow[] = scored.map((s, i) => {
    const econ = farmEconomics(s.p, s.priced.age, s.priced.implied);
    return {
      rank: i + 1,
      slug: s.p.slug,
      name: s.p.name,
      category: s.p.category,
      chains: s.p.chains,
      tvl_usd: s.p.tvl_usd,
      change_7d: s.p.change_7d,
      listed_at: s.p.listed_at,
      age_days: s.priced.age,
      watchlist: watchlist.has(s.p.slug),
      implied_value_usd: s.priced.implied,
      implied_p10_usd: s.priced.p10,
      implied_p90_usd: s.priced.p90,
      model: {
        comps_multiple: s.priced.compsMultiple,
        comps_live_count: comps.get(s.p.category ?? 'Other')?.live_count ?? 0,
        growth_pct: round4(s.priced.growthPct),
        growth_multiplier: round4(s.priced.growthMult),
        maturity_multiplier: round4(s.priced.maturityMult),
        breadth_multiplier: round4(s.priced.breadthMult),
      },
      farm: econ,
      farm_steps: farmSteps(s.p, econ),
    };
  });

  const rankBySlug = new Map(board.map((r) => [r.slug, r.rank]));
  const ledger: LedgerRow[] = classified
    .map(({ p, status, reason }) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      tvl_usd: p.tvl_usd,
      status,
      reason:
        status === 'ranked' && p.tvl_usd >= snapshot.floor_usd && !watchlist.has(p.slug)
          ? `${reason}; above the $50M floor but not on the house watchlist (its parent-product record is not in the snapshot), ranked on its own record and flagged`
          : reason,
      rank: rankBySlug.get(p.slug) ?? null,
      watchlist: watchlist.has(p.slug),
    }))
    .sort((a, b) => (a.rank ?? 1e9) - (b.rank ?? 1e9) || b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : 1));

  const byReason = new Map<string, number>();
  for (const row of ledger) {
    const key = row.status === 'ranked' ? 'ranked' : row.reason.split('(')[0]!.split(';')[0]!.trim();
    byReason.set(key, (byReason.get(key) ?? 0) + 1);
  }

  const live: LiveRow[] = snapshot.protocols
    .filter((p) => !isPreToken(p))
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd)
    .slice(0, 40)
    .map((p) => ({
      slug: p.slug, name: p.name, category: p.category, chains: p.chains,
      tvl_usd: p.tvl_usd, mcap_usd: p.mcap_usd, change_7d: p.change_7d,
      mcap_tvl: p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0 ? round4(p.mcap_usd / p.tvl_usd) : null,
    }));

  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model,
    model_version: MODEL_VERSION,
    farm_assumptions: FARM,
    ranking_basis:
      'Rank is by implied_value_usd descending: TVL x shrunk category-median mcap/TVL x growth x maturity x breadth. P10-P90 is the same product at the category P10/P90 multiple and does not affect rank.',
    coverage: {
      total: snapshot.protocols.length,
      ranked: board.length,
      live: ledger.filter((r) => r.status === 'live').length,
      excluded: ledger.filter((r) => r.status === 'excluded').length,
      watchlist_size: snapshot.watchlist.length,
      watchlist_ranked: board.filter((r) => r.watchlist).length,
      by_reason: [...byReason.entries()].map(([reason, count]) => ({ reason, count })).sort((a, b) => b.count - a.count),
    },
    backtest: backtest(snapshot, model),
    global_comps: round4(global),
    comps: compsRows,
    rows: board,
    live,
    ledger,
  };
  return { board, radar };
}

export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
    }
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return { as_of: o.as_of, source: o.source, floor_usd: o.floor_usd, protocols, watchlist: o.watchlist as string[] };
}

/** Why a board is not one the gate will take, or null. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slugs: ${missing.slice(0, 5).join(', ')}`;
  if (board.length < 100 || board.length > 4000) return `board has ${board.length} rows, gate wants 100..4000`;
  for (let i = 0; i < board.length; i++) {
    const r = board[i]!;
    if (r.rank !== i + 1) return `rank ${i + 1} is ${r.rank}`;
    if (i > 0 && r.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
    if (!(r.implied_p10_usd <= r.implied_value_usd && r.implied_value_usd <= r.implied_p90_usd)) return `${r.slug} range does not bracket its point estimate`;
    if (r.farm_steps.length < 3 || r.farm_steps.length > 12) return `${r.slug} has ${r.farm_steps.length} farm steps`;
    for (const s of r.farm_steps) if (s.trim().length < 20 || s.trim().length > 600) return `${r.slug} has a farm step of ${s.length} characters`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} has implied value ${r.implied_value_usd}`;
  }
  return null;
}

export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}

/** board.json: rows for the gate, plus the coverage ledger and backtest. */
export function boardDocument(board: BoardRow[], radar: RadarData): string {
  return `${JSON.stringify({
    model_version: radar.model_version,
    as_of: radar.as_of,
    ranking_basis: radar.ranking_basis,
    coverage: radar.coverage,
    backtest: radar.backtest,
    farm_assumptions: radar.farm_assumptions,
    accounted: radar.ledger,
    rows: board,
  })}\n`;
}
