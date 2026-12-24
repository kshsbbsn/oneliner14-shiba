# Shiba Barista Latte Art Sprint

[![make.fun bounty](https://make.fun/badge/u-anhtan7d123-shiba-barista-latte-art-sprint-ef81c17f.svg)](https://make.fun/bounty/u-anhtan7d123-shiba-barista-latte-art-sprint-ef81c17f) [![rank](https://make.fun/badge/u-anhtan7d123-shiba-barista-latte-art-sprint-ef81c17f/kshsbbsn/oneliner14-shiba/rank.svg)](https://make.fun/bounty/u-anhtan7d123-shiba-barista-latte-art-sprint-ef81c17f/leaderboard) [![reward](https://make.fun/badge/u-anhtan7d123-shiba-barista-latte-art-sprint-ef81c17f/kshsbbsn/oneliner14-shiba/reward.svg)](https://make.fun/bounty/u-anhtan7d123-shiba-barista-latte-art-sprint-ef81c17f)

An original flat illustration, rendered entirely by code: a Shiba Inu barista in a teal apron and red bowtie, tongue out in concentration, pouring steamed milk from a steel pitcher into a ceramic cup to finish a rosetta latte art — warm cafe, pendant lamps, shelves of coffee jars, croissant and scattered beans on the counter. No text.

`main.ts` uses only the Node.js standard library: a hand-written supersampling (3x) rasterizer draws every shape, and a hand-written PNG encoder (CRC32 + `node:zlib` deflate) writes the final 1024x1024 image.

## Run

```sh
node main.ts
```

Writes `/output/entry.png`, falling back to `./entry.png` when `/output` is not writable. The rendered `entry.png` is included in this repo.

## License

MIT
