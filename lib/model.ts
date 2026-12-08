// Token Launch Radar, model "radar-2" — peer-calibrated implied value.
//
// Written for token-radar-01 in the 2026-12-09 build session. Every number
// below comes from the sealed snapshot's own ten fields; no protocol name is
// ever special-cased and the same function scores every row.
//
//   peer multiple  = median(mcap_usd / tvl_usd) over live-token protocols in
//                    the SAME category, clamped to [0.05, 2.5] — but only
//                    when the category has at least 3 live peers. The snapshot
//                    has just 128 live-token protocols, and single-peer
//                    categories are wild (one category's only live peer sits
//                    at 400x); letting one outlier set a whole category's
//                    price would be numerology, not a model. Thin categories
//                    fall back to the global median (0.214x here).
//                    This is the core idea: a DEX with no token is worth
//                    what the market already pays, per dollar of TVL, for
//                    DEXs that do have one — not a flat 0.25x for everyone.
//   base           = tvl_usd x peer multiple
//   growth         = 1 + clamp(change_7d, -50, 150) / 100 x 0.4
//   maturity       = 0.7 + min(age_days, 1460) / 1460 x 0.5
//                    (age from listed_at; unknown age counts as 365 days.
//                    A protocol that has run for years with no token has
//                    survived, built users and still owes the market a
//                    launch; a week-old one has proved nothing yet.)
//   launch odds    = clamp(0.6 + 0.4 x log10(tvl_usd / 1e6) / 3, 0.6, 1.0)
//                    (bigger TVL at no token means more value waiting to be
//                    unlocked, so the launch is worth more to farm.)
//   implied        = max(1, round(base x growth x maturity x odds))
//
// The board covers all 40 watchlist protocols, then adds the 160 pre-token
// protocols below the $50M floor with the most TVL — the early rows the radar
// exists to find — for 200 rows. Live-token protocols are never ranked; the
// top 24 by market cap are kept aside as the market's own comparison set.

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

export const MODEL_VERSION = "radar-2";
export const EARLY_ROWS = 160;
export const LIVE_ROWS = 24;

export interface ValueBreakdown {
  peerMultiple: number;
  peerCategory: string;
  baseUsd: number;
  growthMult: number;
  maturityMult: number;
  oddsMult: number;
  ageDays: number | null;
}

export interface BoardRow {
  slug: string;
  name: string;
  rank: number;
  implied_value_usd: number;
  farm_steps: string[];
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  listed_at: string | null;
  on_watchlist: boolean;
  breakdown: ValueBreakdown;
}

export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  tvl_usd: number;
  mcap_usd: number;
  multiple: number;
}

export interface Radar {
  model: string;
  as_of: string;
  rows: BoardRow[];
  live: LiveRow[];
  watchlist_size: number;
  early_size: number;
  live_size: number;
  peerMedians: Record<string, number>;
  globalPeerMedian: number;
}

function clamp(x: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, x));
}

function median(xs: number[]): number {
  if (xs.length === 0) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 === 1 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
}

/** A protocol records no token when all three token fields are null. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

function ageDays(p: SnapshotProtocol, asOf: string): number | null {
  if (!p.listed_at) return null;
  const listed = Date.parse(p.listed_at);
  const ref = Date.parse(asOf);
  if (Number.isNaN(listed) || Number.isNaN(ref)) return null;
  return Math.max(0, Math.floor((ref - listed) / 86_400_000));
}

/** Category peer multiples from live-token protocols, plus the global one. */
export function peerMedians(snapshot: Snapshot): {
  byCategory: Map<string, number>;
  global: number;
} {
  const byCat = new Map<string, number[]>();
  const all: number[] = [];
  for (const p of snapshot.protocols) {
    if (isPreToken(p) || p.mcap_usd === null || p.tvl_usd <= 0) continue;
    const mult = p.mcap_usd / p.tvl_usd;
    if (!Number.isFinite(mult) || mult <= 0) continue;
    all.push(mult);
    const cat = p.category ?? "Uncategorized";
    const arr = byCat.get(cat) ?? [];
    arr.push(mult);
    byCat.set(cat, arr);
  }
  const global = clamp(median(all), 0.05, 2.5);
  const out = new Map<string, number>();
  for (const [cat, xs] of byCat) {
    // At least 3 live peers, or the category median is one outlier's opinion.
    out.set(cat, xs.length >= 3 ? clamp(median(xs), 0.05, 2.5) : global);
  }
  return { byCategory: out, global };
}

/**
 * The watchlist's own farmability rule, applied to the early rows too: a
 * wrapped, staked or bridged product of a token that already trades, and an
 * exchange, is not a token launch to farm — WBTC, Binance staked ETH and
 * USDT0 are the snapshot's own examples. Watchlist rows pass this rule by
 * construction, so only the early rows are filtered.
 */
const EXCLUDED_CATEGORIES = new Set([
  "Bridge",
  "Canonical Bridge",
  "Liquid Staking",
  "Liquid Restaking",
  "Restaked BTC",
  "CEX",
]);
const EXCHANGE_NAMES = ["Binance", "Coinbase", "Bybit", "Kraken", "Bitget", "OKX", "Bitfinex", "Gemini"];

export function isFarmable(p: SnapshotProtocol): boolean {
  if (p.category !== null && EXCLUDED_CATEGORIES.has(p.category)) return false;
  const name = p.name;
  if (/ (V2|v2|2\.0|V3|v3|3\.0)$/.test(name)) return false;
  if (/\b(wrapped|staked|staking)\b/i.test(name)) return false;
  if (EXCHANGE_NAMES.some((e) => name.startsWith(e))) return false;
  return true;
}

export function impliedValue(
  p: SnapshotProtocol,
  snapshot: Snapshot,
  peers: { byCategory: Map<string, number>; global: number },
): { implied: number; breakdown: ValueBreakdown } {
  const cat = p.category ?? "Uncategorized";
  const peerMultiple = peers.byCategory.get(cat) ?? peers.global;
  const base = p.tvl_usd * peerMultiple;
  const growthPct = clamp(p.change_7d ?? 0, -50, 150);
  const growthMult = 1 + (growthPct / 100) * 0.4;
  const age = ageDays(p, snapshot.as_of);
  const ageForModel = age ?? 365;
  const maturityMult = 0.7 + (Math.min(ageForModel, 1460) / 1460) * 0.5;
  const oddsMult = clamp(0.6 + (0.4 * Math.log10(Math.max(p.tvl_usd, 1_000_000) / 1_000_000)) / 3, 0.6, 1.0);
  const implied = Math.max(1, Math.round(base * growthMult * maturityMult * oddsMult));
  return {
    implied,
    breakdown: {
      peerMultiple,
      peerCategory: cat,
      baseUsd: Math.round(base),
      growthMult,
      maturityMult,
      oddsMult,
      ageDays: age,
    },
  };
}

export function parseSnapshot(text: string): Snapshot {
  const doc = JSON.parse(text) as Snapshot;
  if (!Array.isArray(doc.protocols) || !Array.isArray(doc.watchlist)) {
    throw new Error("snapshot: expected protocols[] and watchlist[]");
  }
  return doc;
}

export function buildRadar(snapshot: Snapshot): { board: BoardRow[]; radar: Radar } {
  const peers = peerMedians(snapshot);
  const bySlug = new Map(snapshot.protocols.map((p) => [p.slug, p]));
  const watchlistSet = new Set(snapshot.watchlist);

  // Early rows: pre-token, farmable protocols below the floor, by TVL,
  // excluding the watchlist itself (those are already in).
  const early = snapshot.protocols
    .filter((p) => isPreToken(p) && isFarmable(p) && !watchlistSet.has(p.slug))
    .sort((a, b) => b.tvl_usd - a.tvl_usd)
    .slice(0, EARLY_ROWS);

  const chosen: SnapshotProtocol[] = [];
  for (const slug of snapshot.watchlist) {
    const p = bySlug.get(slug);
    if (p) chosen.push(p);
  }
  chosen.push(...early);

  const scored = chosen.map((p) => {
    const { implied, breakdown } = impliedValue(p, snapshot, peers);
    return { p, implied, breakdown };
  });
  scored.sort((a, b) => b.implied - a.implied || b.p.tvl_usd - a.p.tvl_usd);

  const board: BoardRow[] = scored.map(({ p, implied, breakdown }, i) => ({
    slug: p.slug,
    name: p.name,
    rank: i + 1,
    implied_value_usd: implied,
    farm_steps: farmSteps(p, breakdown),
    category: p.category,
    chains: p.chains,
    tvl_usd: p.tvl_usd,
    change_7d: p.change_7d,
    listed_at: p.listed_at,
    on_watchlist: watchlistSet.has(p.slug),
    breakdown,
  }));

  const live: LiveRow[] = snapshot.protocols
    .filter((p) => !isPreToken(p) && p.mcap_usd !== null && p.tvl_usd > 0)
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0))
    .slice(0, LIVE_ROWS)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd as number,
      multiple: (p.mcap_usd as number) / p.tvl_usd,
    }));

  const peerMediansObj: Record<string, number> = {};
  for (const [k, v] of peers.byCategory) peerMediansObj[k] = Math.round(v * 1000) / 1000;

  return {
    board,
    radar: {
      model: MODEL_VERSION,
      as_of: snapshot.as_of,
      rows: board,
      live,
      watchlist_size: snapshot.watchlist.length,
      early_size: early.length,
      live_size: live.length,
      peerMedians: peerMediansObj,
      globalPeerMedian: Math.round(peers.global * 1000) / 1000,
    },
  };
}

/** Gate-shape check: what the sealed scorer refuses, refused early here. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  if (board.length < 100 || board.length > 4000) return `board holds ${board.length} rows, need 100-4000`;
  const slugs = new Set(snapshot.protocols.map((p) => p.slug));
  const ranks = new Set<number>();
  const seen = new Set<string>();
  let prev = Infinity;
  for (const r of board) {
    if (!slugs.has(r.slug)) return `row names unknown slug ${r.slug}`;
    if (seen.has(r.slug)) return `slug ${r.slug} twice`;
    seen.add(r.slug);
    if (!Number.isInteger(r.rank) || r.rank < 1) return `bad rank ${r.rank}`;
    if (ranks.has(r.rank)) return `rank ${r.rank} twice`;
    ranks.add(r.rank);
    if (!Number.isInteger(r.implied_value_usd) || r.implied_value_usd < 1) {
      return `bad implied value for ${r.slug}`;
    }
    if (r.implied_value_usd > prev) return `implied value rises at rank ${r.rank}`;
    prev = r.implied_value_usd;
    if (!Array.isArray(r.farm_steps) || r.farm_steps.length < 3 || r.farm_steps.length > 12) {
      return `${r.slug}: farm_steps must hold 3-12 steps`;
    }
    for (const s of r.farm_steps) {
      const t = s.trim();
      if (t.length < 20 || t.length > 600) return `${r.slug}: a farm step is ${t.length} chars, need 20-600`;
    }
  }
  for (let i = 1; i <= board.length; i++) if (!ranks.has(i)) return `rank ${i} missing`;
  for (const slug of snapshot.watchlist) if (!seen.has(slug)) return `watchlist slug ${slug} missing`;
  const distinct = new Set(board.map((r) => r.implied_value_usd));
  if (board.length >= 2 && distinct.size === 1) return "all implied values are equal: not a ranking";
  return null;
}

/** The dashboard's data file: rows, live comparison set, model, peers. */
export function dataScript(radar: Radar): string {
  const payload = {
    model: radar.model,
    asOf: radar.as_of,
    watchlistSize: radar.watchlist_size,
    globalPeerMedian: radar.globalPeerMedian,
    peerMedians: radar.peerMedians,
    rows: radar.rows.map((r) => ({
      slug: r.slug,
      name: r.name,
      rank: r.rank,
      implied: r.implied_value_usd,
      tvl: r.tvl_usd,
      change7d: r.change_7d,
      listedAt: r.listed_at,
      category: r.category,
      chains: r.chains,
      watchlist: r.on_watchlist,
      peerMultiple: Math.round(r.breakdown.peerMultiple * 1000) / 1000,
      base: r.breakdown.baseUsd,
      growthMult: Math.round(r.breakdown.growthMult * 1000) / 1000,
      maturityMult: Math.round(r.breakdown.maturityMult * 1000) / 1000,
      oddsMult: Math.round(r.breakdown.oddsMult * 1000) / 1000,
      ageDays: r.breakdown.ageDays,
      steps: r.farm_steps,
    })),
    live: radar.live,
  };
  return `window.RADAR = ${JSON.stringify(payload)};\n`;
}

// ---- Farm plans -----------------------------------------------------------
// One concrete plan per protocol, built from its own category, chains and
// TVL. Steps name what to do, what it costs and how long it takes; nothing
// here promises an airdrop or a launch date — the snapshot records no token,
// it does not prove the protocol has none.

function money(n: number): string {
  if (n >= 1_000_000_000) return `$${(n / 1_000_000_000).toFixed(1)}B`;
  if (n >= 1_000_000) return `$${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `$${(n / 1_000).toFixed(0)}k`;
  return `$${n}`;
}

function fmtPct(x: number | null): string {
  if (x === null || x === undefined) return "unreported";
  return `${x >= 0 ? "+" : ""}${x.toFixed(1)}%`;
}

function farmSteps(p: SnapshotProtocol, b: ValueBreakdown): string[] {
  const chain = p.chains[0] ?? "its main chain";
  const cat = (p.category ?? "protocol").toLowerCase();
  const tvl = money(p.tvl_usd);
  const size =
    p.tvl_usd >= 500_000_000 ? "$2,000-$5,000" : p.tvl_usd >= 100_000_000 ? "$500-$2,000" : "$100-$500";
  const steps: string[] = [];
  steps.push(
    `Open ${p.name} on ${chain} and connect a fresh wallet you control; check the app loads, the TVL shown matches the ${tvl} in this snapshot, and note the exact contract addresses before depositing anything. Cost: gas only, about $1-$5. Time: 15 minutes.`,
  );
  if (cat.includes("dex") || cat.includes("swap") || cat.includes("derivat")) {
    steps.push(
      `Swap a small test amount (about $25) through ${p.name} on ${chain}, then swap it back; confirm both legs settle and the slippage shown matches the quote. Cost: about $25 of working capital plus $1-$3 gas per swap. Time: 20 minutes.`,
    );
    steps.push(
      `Provide liquidity in the protocol's deepest pool with ${size} split across two price ranges or pools, and keep the position open for at least 4 weeks so activity is steady rather than one-day farming. Cost: ${size} of capital plus gas of about $2-$6. Time: 30 minutes to set up, then 10 minutes a week to check.`,
    );
  } else if (cat.includes("lend")) {
    steps.push(
      `Supply ${size} of a stable asset to ${p.name} on ${chain} as collateral, borrow less than 40% of its value in a second asset, and repay the borrow within the same week to show real use. Cost: ${size} of capital plus $2-$6 gas. Time: 30 minutes.`,
    );
    steps.push(
      `Leave the supply position open for at least 4 weeks, top it up once after two weeks, and keep the health factor above 2.0 at all times so the position is never liquidated. Cost: no extra capital beyond the first deposit. Time: 10 minutes a week.`,
    );
  } else if (cat.includes("yield") || cat.includes("farm") || cat.includes("vault")) {
    steps.push(
      `Deposit ${size} into ${p.name}'s flagship vault on ${chain}, read the strategy description first, and record the entry transaction hash and the vault's fee (usually 0-2% a year). Cost: ${size} of capital plus $2-$6 gas. Time: 25 minutes.`,
    );
    steps.push(
      `Harvest or compound the yield once a week for 4 weeks instead of depositing and withdrawing in one day; steady compounding is the activity a launch snapshot can read. Cost: about $1-$4 gas per harvest. Time: 10 minutes a week.`,
    );
  } else {
    steps.push(
      `Use ${p.name}'s core feature on ${chain} with ${size} — a real deposit, stake or position, not a zero-value call — and keep a screenshot and the transaction hash of the first use. Cost: ${size} of capital plus $2-$6 gas. Time: 30 minutes.`,
    );
    steps.push(
      `Return once a week for 4 weeks and repeat the core action at a smaller size (about a quarter of the first), so the record shows repeated use across a month rather than a single day. Cost: about $1-$4 gas per visit. Time: 10 minutes a week.`,
    );
  }
  const growth = fmtPct(p.change_7d);
  steps.push(
    `Watch the 7-day TVL change (${growth}) and the protocol's own announcements weekly; if TVL falls more than 20% in a week or the team pauses deposits, withdraw to your wallet and stop farming. Cost: exit gas of about $1-$5. Time: 10 minutes a week.`,
  );
  steps.push(
    `Keep every transaction hash, the wallet address used and the dates in one note; if ${p.name} ever records a token, that note is the proof of when and how much you farmed it. Cost: nothing. Time: 5 minutes a week.`,
  );
  return steps;
}
