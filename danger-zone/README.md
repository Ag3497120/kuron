# Danger zone

You do not need anything here to use kuron. This folder holds the factory that builds the parts catalog at scale. Anyone can run it, but it is kept apart because:

- **It spends your subscription's credits:** thousands of Codex or Gemini credits per wave (the author spent about 20,000 in two waves on 2026-12-01/02), and it uses up the 5-hour and weekly limits.
- **It runs for hours** with the Mac kept awake.
- **Terms:** it drives your subscription's models automatically for a long time; check each service's terms and limits yourself. Using the generated parts to train a model may fall under clauses that forbid using outputs to develop competing models.
- **It rewrites the catalog:** only parts that pass the checks enter `lib/modules/catalog`, but the catalog gets large (about 260 MB now). Do not push huge changes to GitHub at once.
- **It checks behaviour, not meaning:** every concrete part is run and its laws, examples and distinctness are checked; whether it does what its description says is not. `audit.mjs` prints numbers for a person to look at.

Day to day, kuron grows differently: while you use it, the designer adds one option to a nearby part (`parts_extend`), on a cheap plan with a local model, and the additions collect in your own library (`~/.kuron/library`). The factory builds the general parts and recipes that this rests on.

## Running it (start small)

```bash
node danger-zone/factory/factory.mjs packets
```

```bash
node danger-zone/factory/factory.mjs run --limit 2 --jobs 1 --credit-cap 20
```

```bash
danger-zone/factory/run-until-floor.sh 3000 --jobs 4 --attempts 2
```

Writers: Codex CLI (`KURON_CODEX`, else the ChatGPT app's Codex, else `codex` on PATH) or agy for Gemini (`KURON_AGY`, else `~/.gemini/bin/agy`, else `agy` on PATH; add `--author agy --model gemini-4-neon-high`). Work folder: `KURON_FACTORY_DIR` (default `~/.kuron/factory`). `probe` and `--credit-cap` read the Codex balance; with agy, limit the number of packets with `--limit`. Ctrl-C stops it; unfinished packets are retried on the next run, accepted parts stay.

To share what you made, open small pull requests with the accepted family files and the ledger; whoever receives them re-checks with `npm test`, which includes the whole-catalog check. Details (in Japanese): [README.ja.md](README.ja.md), [docs/PARTS.ja.md](../docs/PARTS.ja.md).
