# The filmed race: a surname app, Opus 5.5 alone vs kuron (2026-12-03)

One AI client drove both sides on the same request while the screens of both Macs were recorded. This folder holds what
the numbers in the [main README](../../../README.md#what-we-measured) and the video come from. It is a single run: read it
as a direction, not a guarantee.

## How it was run

| | Opus 5.5 alone | kuron |
|---|---|---|
| Machine | MacBook Air, 24 GB. It only runs Claude Code; Opus runs in the cloud. | MacBook Pro, M1 Max, 64 GB (2021) |
| Cloud model | Opus 5.5 in interactive Claude Code, effort medium, permission mode dontAsk, tools Read, Edit, Write, Glob, Grep and Bash (node, ls) | Opus 5.5 through Claude Code (`claude -p`), effort medium, as the designer and reviewer |
| Who writes the code | Opus | inkling-2-mini (Inkling 2 Mini, 26.4B, Apache 2.0) on Ollama, one job at a time; a change is kept only if its check passes |
| Rounds allowed | up to 10 | up to 8 on the mock, then the implementation and up to 3 fix rounds on the real app |

- **The request.** Both sides got the same first message: [spec/request.txt](spec/request.txt).
- **The client.** Claude Sonnet 5.5 playing a person ([spec/PERSONA.md](spec/PERSONA.md)) who has a finished app in mind
  ([spec/TARGET.md](spec/TARGET.md)) and never shows it. After each version it tries the app in a browser and answers in
  one short paragraph, naming at most 3 differences that stand out, with no technical words. It never sees code. It says
  it is satisfied when no difference that bothers it is left, or what is left is very small. Every answer is in
  [rounds.md](rounds.md).
- **The judge.** Claude Sonnet 5.5, not told which side made which app. For each app it saw a walk through the app, asked
  for up to 8 more steps, then saw those steps and the source, and gave a verdict for each of the 24 checks
  ([spec/CHECKLIST.json](spec/CHECKLIST.json)): met, partly or not met. See [judge.md](judge.md).
- **Costs.** Each reply's tokens at the Opus 5.5 list prices per million tokens (input $4, output $20, cache read $0.20,
  cache write $8): from Claude Code's transcript for Opus alone, from kuron's conversation for kuron. These prices
  matched Claude Code's own figure to the cent in earlier runs. The client's cost (Opus alone's rounds $1.04, kuron's
  $1.67) and the judge's ($0.42 and $0.45) are in neither total.
- **Times** are from the moment both sides got the request.

## Result

| | Opus 5.5 alone | kuron |
|---|---|---|
| Time to finish | 19 min 14 s | 1 h 11 min 55 s |
| Cloud cost | $4.19 | $3.51 (84%) |
| Client | satisfied after 6 rounds | satisfied with the mock after 5 versions (8 min 58 s, $1.25); first tried the real app at 52 min; not satisfied after 3 fix rounds |
| Judge: met · partly · not met | 11 · 9 · 4 | 5 · 17 · 2 |
| Judge: look, use (0 to 5) | 3, 2 | 3, 3 |
| The biggest difference, as the judge saw it | the whole share feature missing (the share-link window, the shared-link view and the broken-link error); the delete flow and the paper-import controls differ | errors shown as toasts instead of pale red bands and cards; the empty state, the delete confirmation, the share link's format and pen pressure differ |
| Local model | none | 13 jobs (11 passed, 2 stopped), 110,927 tokens read and 49,177 written: [jobs.md](jobs.md) |

## What happened

- **Opus alone** went straight to the real app. The client's first answer came at 7 min 51 s, and Opus fixed what it named,
  round after round, until the client was satisfied at round 6.
- **kuron's** designer put a clickable mock on the stage (no code yet) and changed it from the client's notes. The client
  was satisfied with the fifth version at 8 min 58 s, for $1.25.
- Then the designer wrote tickets and the local model wrote the code. One job, the whole of `js/app.js`, reached the local
  model's output limit at 38 min; kuron handed it back and the designer split it (jobs 4 to 6 in [jobs.md](jobs.md)). Two
  jobs stopped because a file they owned was changed outside them first; kuron wrote nothing over it.
- The client first tried the real app at 52 min. Its notes became new local jobs three times, and after the third the fix
  rounds were used up, with the client not satisfied.

## What to take from it, and what not

- The mock rounds were the cheap part ($1.25 for 5 versions). The slow part was the local model, one job at a time.
- Where kuron lost points, the real app had drifted from the approved mock in details the tickets did not spell out (how
  errors show, the empty-state wording, pen pressure). The main README lists this drift as a known weakness.
- The client was satisfied with Opus alone's app although the share feature was missing: it names only what stands out,
  so it can be satisfied before it has tried everything. The judge also reads the source, which is how it found the gap.
- One run. The judge is noisy: in an earlier run it read the same Opus app twice and found 5, then 13 of 24 checks met.
  Earlier runs of the same kind went both ways (main README).

## Files

| File | What it is |
|---|---|
| [rounds.md](rounds.md) | Every round of both sides: the time, the cloud cost so far, the client's own count of checks met, and the client's answer in full |
| [judge.md](judge.md), [judge.json](judge.json) | The judge's verdict and reason for each check, for both apps |
| [jobs.md](jobs.md) | kuron's 13 local jobs: what happened to each, and the ticket the designer wrote |
| [spec/](spec/) | The first message (request.txt), the app the client had in mind (TARGET.md), the 24 checks (CHECKLIST.json) and the client's guide (PERSONA.md) |
| [apps/opus-alone/](apps/opus-alone/), [apps/kuron/](apps/kuron/) | The two finished apps, exactly the files the judge read. Open index.html in a browser. kuron's folder also has the tests its jobs added. |

Not here: the screen recordings (they are the video), and the raw transcripts, which hold local paths and account
details. The subject is the surname app of the earlier runs in the main README, translated into English for this run.
