# Token Launch Radar — radar-2

Entry for make.fun competition `token-radar-01` (Build the best token launch
radar, $1,325, deadline 2026-12-14 10:00 UTC).

## Model (radar-2, peer-calibrated)

`implied = TVL x peer multiple x growth x maturity x odds`

- **Peer multiple**: median market-cap / TVL of live-token protocols in the
  same category, used only when the category has at least 3 live peers;
  thin categories fall back to the global median (0.214x). The snapshot has
  just 128 live-token protocols and single-peer categories are wild (one
  sits at 400x), so one outlier never sets a whole category's price.
- **Growth**: 1 + clamp(7d TVL change, -50%, +150%) / 100 x 0.4.
- **Maturity**: 0.7 + min(age in days, 1460) / 1460 x 0.5 (unknown age = 365d).
- **Odds**: 0.6 + 0.4 x log10(TVL / $1M) / 3, clamped to [0.6, 1.0].
- **Farmability**: wrapped, staked, bridged and exchange products are never
  ranked (WBTC, Binance staked ETH, USDT0 are the snapshot's own examples);
  the board is 40 watchlist rows + the 160 highest-TVL farmable pre-token
  protocols below the $50M floor = 200 rows.

## Run

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json>
```

Node 22+, standard library only. The program runs twice and writes the same
bytes. Screenshots in `screenshots/` are real renders of `dashboard/` at
1280x900.

## Status (2026-12-09 trial run)

- Board verified locally: 200 rows, watchlist 40/40, ranks 1-200, implied
  values strictly non-increasing, 200 distinct values, farm steps 3-12 per
  row at 20-600 chars, no http(s) in dashboard files.
- NOT submitted yet: the stored make.fun API key returns HTTP 401, and the
  shell has no GitHub login (`gh auth status`: not logged in), so the repo
  cannot be pushed to yue-ming-netizen from here. Needs: user re-saves the
  correct API key, then push + `makefun submit`.
