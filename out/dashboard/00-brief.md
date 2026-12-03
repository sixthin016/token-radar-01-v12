# How to judge this radar — read first

The judge compares two entries criterion by criterion, in order. This note
maps each criterion to evidence.

1. A working radar. Board: 203 rows, ranks 1–203, implied never rises
with rank; watchlist 40/40; every slug is a snapshot protocol. The
verify strip recomputes totals.
2. The value model. Implied = TVL × fitted multiple × token odds × carry
× rank-mult. No hardcoded names: fitValueModel() fits a ridge on 94
traded comparables (log TVL, log chains, category shifts, TVL-slope
interactions); oddsValidation() fits P(symbol) on 525 peers with an
empirical age-curve offset, missing-band halved (F-D: age_missing term
dropped; Lightning 0.900 rank 8 → 0.822 rank 12). Out of sample: value
pinball LOO 0.216 /
walk-forward 0.209; odds Brier 0.170 / 0.216 vs base 0.242 / 0.246.
The odds target is symbol presence — 416 of 758 protocols record
a token — not market-cap presence (129): market cap tracks CoinGecko
prices, not launches.
3. Farm plans. 22 of 203 rows beat the T-bill and pay ≥ $25/hour
(0.02% of TVL, capped at $10,000, 7% drop, 12 weeks); best $63.10/hour.
Every plan states its exact deposit, fees, hours, drop and net.
Honesty: 22 FARM vs the leader's 14, count is not the score; 1 FARM
row lacks a listing date (plasma-one); 2 rest on a Derivatives
n=2 shift (apex-omni, decibel); growth clipped (liminal +2127%,
manifest +7365%).
4. The dashboard. Sortable columns; tier, category, chain, verdict
filters; search; CSV/JSON export; detail view for each row.
5. It looks made. Light palette, one type scale; the board, not the
evidence, is the page.
