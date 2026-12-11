# What we measured

**Breadth (2026-12-11):** one request in each of 12 fields, from a 3D street to bookkeeping, ramen and a birdhouse: 47 of 52 points shown, each finished in 1.3–3.7 minutes. [The run](breadth/2026-12-11/README.md).


Each comparison is a single run, so read the numbers as directions, not guarantees. Costs are the cloud model's usage at
list prices; the local model was inkling-2-mini on Ollama.

| Work | Opus 5.5 alone | kuron |
|---|---|---|
| A rough request refined round by round (a stand-in model holds a hidden target and names up to 3 differences a round): a room planner, kuron with all the fixes below | 10 rounds, $13.12, never satisfied; a blind judge found 12 of 24 checks met | 8 mock rounds, implementation and 3 fixes: $4.37 (33%); 21 of 24 met |
| The same kind of run, filmed, with one AI client (Sonnet 5.5) driving both sides: an iPad app for your handwritten surname ([record](races/2026-12-03-surname/README.md)) | 6 rounds, 19 min 14 s, $4.19, client satisfied; the blind judge found 11 of 24 checks met and 4 not met (the share feature was left out) | 5 mock versions in 9 min ($1.25), then implementation and 3 fixes: 1 h 11 min 55 s, $3.51 (84%), client not satisfied; 5 of 24 met, 2 not met |
| Six real fixes in a 78,000-line C runtime | 6 of 6 fixed, $3.21, 8 min | 6 of 6 fixed, $1.46 (45%), 30 min |
| Six small programs from a complete spec | 150 of 150 hidden tests, $2.39 | 150 of 150, $3.51 (1.47×) |

- kuron saves where a person looks and changes direction (a mock round costs about $0.2–0.3), and on small fixes in a large
  repository (the local model does the build-and-test loop). With a complete spec written up front, Opus writing the
  code itself is cheaper: the jobs cost about as much to write as the code.
- The time is longer: about 2–4× Opus alone, mostly the local model writing.
- The same kind of run on two other apps, before some of those fixes, came out mixed. A surname app: Opus alone $9.06,
  kuron $3.59 (an earlier version) and $7.93 (a later one); the judge favoured kuron 14 to 5 in one reading and Opus
  13 to 11 in another. A tea timer: Opus alone $7.21, kuron $10.06 (about $1.7 of it lost to a usage-limit pause: a
  turn cut off by the limit, and the whole context written to the cache again after it); the judge favoured Opus 18 to 11.
- The blind judge is noisy: it read the same Opus app twice and found 5, then 13 of 24 checks met. Take any single
  reading as rough.
- In the two mixed runs a mock round cost about $0.5–0.7, because every page carried its own styles and was rewritten
  whole. With shared parts and partial edits, the same eight rounds replayed cost $1.89 instead of $4.48.
- Where it still falls short: the real app can drift from the approved mock in behaviour the stage did not show (in the
  filmed run: how errors show, the empty-state wording, pen pressure), and the local model fails on large jobs (the
  designer splits them).

Details (Japanese): [the designer and the measurements](DESIGNER.ja.md), [delegating to the local model](DELEGATE.ja.md).

## Presses played by the local decision model (2026-12-11)

Two recorded conversations from kuron for Mac were replayed press by press. The designer (Opus 5.5) declared the moves
once (`write_moves`); the local decision model (d1-3B) then chose and computed each press, and the result was compared
with what the playing model (Haiku 5.5) had done in the recording.

| Recording | Presses | Played by d1-3B | Same result as Haiku | Time per press |
|---|---|---|---|---|
| A 3D fly-through with a timer | 570 | 556 (97.5%) | 527 | 0.7 s (Haiku: 7.0 s) |
| A clock and a message board | 87 | 82 (94%) | 15 (the declared clock step differs from how Haiku read the brief) | 0.9 s (Haiku: 7.5 s) |

Declaring the moves cost $0.66 and $0.10. Without declared moves (learning only) d1-3B played none of the clock presses.
How moves work (Japanese): [STAGE-REACH.ja.md](STAGE-REACH.ja.md).
