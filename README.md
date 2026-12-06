<div align="center">

<img src="docs/images/kuron-icon.png" alt="kuron" width="128" height="128">

# kuron

**Try your idea as a working system first, then build it.**<br>
You describe an idea; the AI sets it up on a *stage* you can use by hand, and plays every press. Change it in words or by
touching it. When you say "implement", a model writes the code and kuron keeps only the changes that pass your checks.

[![GitHub stars](https://img.shields.io/github/stars/Ag3497120/kuron?style=for-the-badge)](https://github.com/Ag3497120/kuron/stargazers)
[![MIT License](https://img.shields.io/badge/license-MIT-blue?style=for-the-badge)](LICENSE)

**English** · [日本語](README.ja.md) · [中文](README.zh.md)

### [⬇ Download kuron for Mac](https://github.com/Ag3497120/kuron/releases/latest) · [▶ Try it in your browser](https://ag3497120.github.io/kuron/try/) · [✦ Shared stages](https://ag3497120.github.io/kuron/share/)

Free and open source. The Mac app is signed and notarized by Apple.

![Four phones in an offline mesh chat. The chat app does not exist: Claude decides what every tap does.](docs/images/mesh.gif)

*Four phones, no signal. Nobody programmed this chat: it was described in one paragraph, and the model plays every tap.*

</div>

---

## See it

**Talk, and a stage appears.** Write what you want on the left; the designer builds it on the stage in the middle. Every
button you press there is played by the AI, so the screen changes the way the real system would.

![kuron for Mac: the conversation on the left, the stage with a phone in the middle](docs/images/stage.png)

**Change it by touching it.** Press **Edit** (編集) above the stage, choose an element and drag it, pull its corner to make
it wider, fix its words, or draw a box around something and ask for a change. What you changed by hand waits in the
conversation and reaches the designer only when you press **Send these edits**.

![Edit mode: an element chosen and pulled wider, with the design panel on the right](docs/images/edit.gif)

**Look inside with the microscope.** In edit mode, the microscope lifts the screen's layers out into 3D. Turn it (Alt or
⌥ + drag), choose how the layers stand (stacked, as stairs, spread), lock the level you want to touch, and the layers are
drawn back into the screen when you close it.

![The microscope: a phone's layers rising out of the screen in 3D and being turned](docs/images/microscope.gif)

**Real device sizes.** Each device can be a real model (iPhone, Pixel, iPad, a laptop in Chrome or Edge, a watch), drawn at
its CSS size and scaled to fit the stage.

<img src="docs/images/devices.png" alt="A phone at iPhone 16 size and a reception PC in Windows Chrome on the same stage" width="480">

**Home: every idea you shaped.** The 空 logo opens 机上の空論 (armchair theory), a card for every idea. Hover a card to
**write it to a file** or **share it**.

![Home: cards for each idea, with Write and Share on the hovered card](docs/images/home.png)

**Share a stage, keep whose idea it is.** A stage can be written as a kuron file (`.kuron.json`) and put on the
[sharing site](https://ag3497120.github.io/kuron/share/). The maker's name stays with it: share someone's stage again and
you are added as someone who changed it; the original owner is never removed. A stage someone else made opens apart from
your folders, nothing in it is taken as an instruction to the AI, and it is implemented only after you take it in.

![A shared stage opened apart, with whose idea it is and a button to take it in](docs/images/shared.png)

[Six ideas pasted at once, each running as a whole system (2-minute video)](https://kuron.pages.dev/demo-en.mp4) ·
[a recorded run with every tool call](https://kuron.pages.dev/#replay)

## Why

I'm a student and a solo developer. AI already makes prototypes many times faster to build, but picturing ideas and market
needs only in your head or in a plan is hard for one person. A mockup doesn't help much: the screens are the easy part, and
what decides whether an idea is useful is the behaviour behind them.

So kuron reverses the order. **Try the idea first, with something that really works, then build it.** The name comes from
the Japanese word 空論 (kūron), "armchair theory".

Building it should not cost more than trying it. In kuron the cloud model decides and does not write the code: a local
model on your Mac writes it, from verified parts where they fit, and Kuron checks every change.

## How it works

1. **Ask roughly.** Open a folder in kuron for Mac and say what you want, in any language.
2. **Use it on the stage.** As kuron always has, the designer (Claude Code, Opus) sets your idea up as a system you can
   use by hand right away: a screen for each device or role (ordinary parts, pages in its own HTML and CSS, or a pen pad you write on),
   realistic data and timers. Every press is played by Claude through kuron's tools, so the screens change the way the
   system would. Things that are not apps (flows, timelines, state machines, number fields, circuits and more) get the
   views that fit. At any point in the conversation, you see how the finished app will behave.
3. **Change it in words.** "The list should stay on the left" — each round is one short designer turn. Pages share their
   styles and top bars, and a small change edits only the piece that changes, so a round stays small.
4. **Say "implement".** Kuron writes the stage you approved into `.kuron/stage/` (each page as HTML, the screens, the data).
   Only now does the designer list the decisions the stage leaves open and look for catalog parts. It splits the work
   into jobs (one file, about 300 lines each) that carry the stage pages they implement, the catalog parts they use,
   what each press did and every other rule one line at a time, and tests for what the parts do not cover.
5. **The local model builds it.** It writes each job; Kuron runs the checks you allowed for the folder, hands failures
   back to the local model (three attempts) and then to the designer (three revisions), and keeps a change only when its
   check passes. In JavaScript, Kuron adds each part's verified code to the job as a function, and the local model only
   calls it.

```
rough request ─▶ designer (cloud) ─▶ stage: screens · data · behaviour, played live
                     │   parts catalog            ▲   you press, look and say "this should…"
                     ▼                            │
                "implement" ─▶ jobs ─▶ local model writes ─▶ checks you allowed ─▶ kept, or handed back
```

## What we measured

Each comparison is a single run, so read the numbers as directions, not guarantees. Costs are the cloud model's usage at
list prices; the local model was inkling-2-mini on Ollama.

| Work | Opus 5.5 alone | kuron |
|---|---|---|
| A rough request refined round by round (a stand-in model holds a hidden target and names up to 3 differences a round): a room planner, kuron with all the fixes below | 10 rounds, $13.12, never satisfied; a blind judge found 12 of 24 checks met | 8 mock rounds, implementation and 3 fixes: $4.37 (33%); 21 of 24 met |
| The same kind of run, filmed, with one AI client (Sonnet 5.5) driving both sides: an iPad app for your handwritten surname ([record](docs/races/2026-12-03-surname/README.md)) | 6 rounds, 19 min 14 s, $4.19, client satisfied; the blind judge found 11 of 24 checks met and 4 not met (the share feature was left out) | 5 mock versions in 9 min ($1.25), then implementation and 3 fixes: 1 h 11 min 55 s, $3.51 (84%), client not satisfied; 5 of 24 met, 2 not met |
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

Details (Japanese): [the designer and the measurements](docs/DESIGNER.ja.md), [delegating to the local model](docs/DELEGATE.ja.md).

## kuron for Mac

Three columns: the conversation, the stage, and the work as kuron checks it (each job's state, the diff, undo), with a pill
that shows what the conversation cost. The app's own text is in English or Japanese (Settings › Language / 言語; until you
choose, the system's language), and the designer answers in the language you write in.

**Install:** download `kuron-mac-*.zip` from [the latest release](https://github.com/Ag3497120/kuron/releases/latest), unzip
it and move `kuron.app` to Applications. It is signed and notarized, so it opens like any app. You need macOS 13+,
[Node.js](https://nodejs.org) 20+, and a logged-in [Claude Code](https://claude.com/claude-code) (Pro, Max or Team) or
[Ollama](https://ollama.com) with a model. Settings › つなぐ shows what is connected.

- **Any model in any role.** The designer and the implementer can each be a Claude model or a model on your Mac. A local
  designer runs in the same Claude Code harness pointed at Ollama, at no cost; a Claude implementer (Opus, Sonnet, Haiku)
  writes the jobs instead of the local model.
- **Web search per role** (off by default): Claude models use Claude Code's own search; models on your Mac use kuron's web
  tools, which never read pages on your Mac or your local network.
- **Reverse mode:** make a stage from an existing folder's code. kuron maps the folder, the designer reads it and writes
  checks taken from the program's own tests, and kuron plays them on the stage and counts how many hold.
- **Fast mode** (off by default): Liquid AI's d1-3B on your Mac judges simple presses from a playbook the playing model
  writes once.

From the source instead: `./desktop/mac/build.sh && open dist/kuron.app`, or in a browser `node bin/kuron.js app --folder <folder>`.
Details (Japanese): [docs/DESKTOP.ja.md](docs/DESKTOP.ja.md), and [how kuron works now](docs/OVERVIEW.ja.md).

**In your browser:** [ag3497120.github.io/kuron/try/](https://ag3497120.github.io/kuron/try/) runs the same page with the
designer and the playing model both on Claude Haiku 5.5, after a GitHub sign-in, within daily limits per person. Your
conversations stay in your browser. Implementing, folders and local models are in the Mac app only.

## The parts catalog

Verified parts indexed by all 1,305 fields of programming. A *family* is a general part with named decision points, written
as a pure JavaScript function; choosing an option for each gives a concrete part, addressed as `family{axis=option,...}@version`.
Only parts that were actually run and told apart by their behaviour are counted, in a ledger: today **25,544 families** and
**56,558,825 concrete parts** told apart.

- Served as agent tools over MCP to any MCP client (`kuron modules mcp`): `parts_search`, `parts_describe`, `parts_try`,
  `parts_extend` and more.
- When the nearest family lacks only one choice, the designer writes its meaning and a few examples, the local model writes
  just that option, and Kuron runs every concrete part and registers the next version in your own library. In a 20-task
  test, two 30B-class local models got 18 and 19 such additions right, against 6 and 4 when writing the part from scratch.

Details (Japanese): [docs/PARTS.ja.md](docs/PARTS.ja.md). The factory that grew the catalog in bulk (parallel Codex or
Gemini sessions) is in [danger-zone/](danger-zone/README.md), with its costs and risks; normal use never needs it.

## Delegating from any coding agent

The same MCP server gives a cloud model the `delegate_*` tools, so Claude Code (or another agent) can hand an
implementation in a real repository to the local model without kuron for Mac.

- Kuron runs only the checks a person allowed for that repository (`.kuron/checks.json`); a check can run exactly the tests
  the job brings (`{tests}`).
- Jobs of one repository run one at a time, in the order they were started. A job that waits for the designer holds the
  jobs started before it failed, so a later job never runs ahead of the file it builds on.
- A revision stops the local model mid-way and restarts the work; it may add files and tests.
- The cloud model gets a short status, never the code.

From the command line: `node bin/kuron.js delegate start job.json`. Details (Japanese): [docs/DELEGATE.ja.md](docs/DELEGATE.ja.md).

**kuron builds itself this way.** Since 2026-11-30, kuron's own code changes have been written by the local model
through these tools: Claude writes each ticket and its tests, and a change stays only when its check passes. So far that
is 129 jobs, 110 passed; every ticket, test and failure is in [docs/self-built](docs/self-built/README.md).

## The stage on its own

The first version of kuron, still here: Claude acts as the whole system, with no build step.

- **Many devices, one world.** A reception tablet, a doctor's PC, a patient's phone and a waiting-room board show the same data.
- **Existing tech switch.** For each action Claude estimates what a version you could ship today would use, how often it
  would be wrong and how slow it would be, and the prototype then behaves that way.
- **Checks** played on a copy of the system, and **Reverse**: a spec with what the system actually did as golden examples,
  a schedule, and prompts for a coding agent.
- **Faces beyond forms:** ordinary parts, pages in the model's own HTML and CSS, drawings that can be touched, and a stage
  of bodies and reflexes run every frame on your device.

```bash
npx github:Ag3497120/kuron try
```

This copies the examples into `./kuron-examples` and opens http://127.0.0.1:4870/. You need Node.js 20+ and one of: a
logged-in Claude Code, an API key from a provider below, or Ollama.

| Model name | Runs on | Needs |
|---|---|---|
| `claude-…` (default) | Claude Code (`claude -p`, tools as an MCP server) | a logged-in Claude Code |
| `codex:<model>` | The Codex CLI (`codex exec`, tools as an MCP server) | a logged-in Codex CLI |
| `anthropic:<model>` | Anthropic API | `ANTHROPIC_API_KEY` |
| `openai:<model>` | OpenAI, or any compatible server via `KURON_OPENAI_BASE_URL` | `OPENAI_API_KEY` |
| `gemini:` · `openrouter:` · `groq:<model>` | that provider's OpenAI-compatible API | `GEMINI_API_KEY` · `OPENROUTER_API_KEY` · `GROQ_API_KEY` |
| `lmstudio:<model>` | LM Studio on this machine | nothing |
| anything else | Ollama on this machine | Ollama |

```bash
kuron dev .                    # every .kuron idea in a folder; "+ New" from one line
kuron new "a clinic that …"    # write an idea and set it up
kuron check idea.kuron         # play the system's checks
kuron hands --url <host>       # the tools as an MCP server, for any MCP client
```

**Not a good fit for the stage:** production use (a press takes several seconds and a few cents, and results vary
slightly), pixel-level design, anything real-time, bulk exact data processing.

## The line

| Code contains | Code never contains |
|---|---|
| Generic tools (data, screens, pages and the pieces they share, partial page edits, a pen pad, notifications, sound, speech, drawings, stages, timers, checks, estimates, parts, jobs), a shape check on every tool call that answers in words, a renderer that shows what the model wrote | Business judgement, word lists, guessing what the model meant, exceptions for one idea |

When something does not fit, a tool tells the model what is wrong and the model corrects itself. When a prototype behaves
wrongly, you tell it how it should behave. See [docs/DESIGN.md](docs/DESIGN.md).

## Share a stage or an idea

- **A stage:** in kuron, hover its card on Home and press **Share**: the `.kuron.json` is written with your name as its
  maker, and [how to share](https://ag3497120.github.io/kuron/share/submit.html) opens (you add the file through GitHub,
  under your own account). Stages made by an older or a newer kuron still open.
- **An idea to test kuron on**, especially one that breaks it: add it as `examples/<name>.kuron` in a pull request, or open
  an issue with what worked and what broke. See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

MIT
