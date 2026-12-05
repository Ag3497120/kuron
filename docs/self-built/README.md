# kuron builds itself

Since 2026-11-30, the code changes to kuron itself have been written by a local model on the author's Mac
(inkling-2-mini on Ollama) through kuron's own delegate tools. Claude (Claude Code, Opus) wrote each ticket: the goal,
the rules one line at a time, the lines to rewrite, the files to read, and the name of the check to run. kuron kept a
change only when that check passed. When it failed, the check's output went back to the local model (up to three
attempts), and then to Claude, which revised the ticket.

This folder holds those records, so the claim can be checked.

| File | What it is |
|---|---|
| [jobs.jsonl](jobs.jsonl) | Every such job, oldest first: the ticket as written, its earlier revisions, the result (state, attempts, the first error of each failed check), the local model's tokens and the events. Home paths are written as `~`. |
| [summary.md](summary.md) | One line per job. |
| [checks/](checks/) and [checks.json](checks.json) | The checks the author allowed, as they are now (they live in `.kuron/`, which is per person and not in git). Some older jobs ran older versions of a check: for example, `hands.mjs` changes whenever the hands change. |

Counts on 2026-12-02: 129 jobs; 110 passed, 13 were left waiting for the designer after a new ticket replaced them, and
6 were stopped. The local model read 408,764 tokens and wrote 105,387.

Some jobs say "a copy of the tree": while an experiment was using the real tree, the jobs ran on a copy, and their files
were copied into the tree after every check had passed again there.

Not everything in git came this way. The documents (this file included), the READMEs and the experiment harnesses were
written by Claude directly, and most of the parts catalog was generated in bulk by the factory in
[danger-zone/](../../danger-zone/README.md).

2026-12-05: seven more jobs went through delegate with qwen4:35b-a3b, each passing on its first attempt (kuron for
Mac's stage: presses on written pages, timers and one press at a time, drawing in place, the stage's look, the cover on
page presses, the playing model's picker, the record of every press). The same day, other changes were written by
Claude directly, not through delegate, because they were new modules whose tickets would have been as long as the code:
edit mode (`web/edit.js`, `web/edit-scan.js`) and its microscope, the device list (`web/devices.js`), hand edits sent by
a press, Implement in the top bar, the fast mode (`lib/app/fast.js`, `tools/d1/server.py`), the stale-host mark and the
new look. The jobs of 2026-12-03 and 2026-12-04 are not in this record yet.

2026-12-05 evening: these were written by Claude directly as well, as new modules: any model in any role and the web per
role (`lib/web.js`), sharing stages (`web/stage-format.js`, the shared role and its notices in `lib/prompts.js`), the
site for GitHub Pages (`pages/`), the try site's host in the browser (`pages/try/host.js`, with `lib/world-core.js` split
out of `lib/world.js`) and its Worker endpoint (`live/server/try.js`), and the release build of kuron for Mac. Their checks
are mac-models, mac-share and try-site here, and live/test/try.test.mjs.
