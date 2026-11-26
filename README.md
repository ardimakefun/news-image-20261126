[![make.fun · news-image-20261126](https://make.fun/badge/news-image-20261126.svg)](https://make.fun/bounty/news-image-20261126?utm_source=github&utm_medium=readme&utm_campaign=news-image-20261126)
[![rank](https://make.fun/badge/news-image-20261126/ardimakefun/news-image-20261126/rank.svg)](https://make.fun/bounty/news-image-20261126/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=news-image-20261126)
[![reward](https://make.fun/badge/news-image-20261126/ardimakefun/news-image-20261126/reward.svg)](https://make.fun/bounty/news-image-20261126?utm_source=github&utm_medium=readme&utm_campaign=news-image-20261126)

# The World in One Day — Thursday 26 November 2026

A one-image world newspaper for the [news-image-20261126](https://make.fun/c/news-image-20261126) bounty on make.fun: "Sum up 26 November's world news in one image".

## What it is

A procedurally rendered 1024×1024 PNG front page covering **13 stories**,
all of which happened on **Thursday 26 November 2026**:

- **Leads:** 9 killed in Gaza strikes · Ebola in Congo passes 12,000 cases ·
  EU summit backs a €45bn Ukraine loan and picks a new ECB chief
- **Secondary:** Bangkok refinery blast · Russia hits Kyiv · projectile hits
  Jazan refinery · UK net migration falls to 77,000
- **Also today:** Guinea-Bissau delays elections · Nvidia halts AI server
  shipments to four Southeast Asian states · Great Britain beat Germany 2–1
  in the Davis Cup
- **Ticker:** Trump Thanksgiving post · Depardieu to stand trial ·
  train stabber guilty of 14 attempted murder counts

The page also carries a region strip (Europe 6 · Middle East 2 · Africa 2 ·
Asia 2 · North America 1 = 13), a six-number strip (9 · 12,021 · 5,904 ·
77,000 · €45bn · 2–1), a "The Day in UTC" timeline (05:26 → 20:03),
a world map with 13 numbered pins, a field breakdown
(conflict 3 · politics 4 · health 1 · disaster 1 · technology 1 · sport 1 ·
culture & law 1 · law 1), and a date-check footer.

## How it is built

`main.ts` (TypeScript, Node 22, standard library only) draws everything
itself: its own PNG encoder (raw scanlines + `node:zlib` deflate + a
hand-written CRC32 table), its own 5×7 bitmap font (fractional scales
supported), a procedural RGB canvas, geometric lead scenes, and a world
map from hand-defined continent polygons. No network, no clock, no
unseeded randomness — the output is fully deterministic.

Run it:

```
MAKEFUN_OUTPUT_DIR=/output node main.ts
```

## Sources

Reuters, AP, CNN, LTA, ONS, Saudi Energy Ministry, Financial Times.
Verification levels are shown beside each story (CONFIRMED / OFFICIAL /
REPORTED). All facts come from `research.md` in the work directory;
the Nvidia story is labelled REPORTED (single source, via the Financial
Times), and the Jazan projectile is not attributed to any party.

## License

MIT — see `LICENSE`.
