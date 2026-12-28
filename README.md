<div align="center">

<img src="docs/images/kuron-icon.png" alt="kuron" width="112" height="112">

# kuron

**Try your idea as a working system first. Then hold an AI to what you approved until it is built.**

Describe a system in plain words. kuron puts it on a stage you can press and type into, and an AI plays how it behaves.
Press **Implement**, and the stage you approved becomes the reference: an AI builds it in small jobs, and only changes
that pass the checks you decided stay.

[![GitHub stars](https://img.shields.io/github/stars/Ag3497120/kuron?style=for-the-badge)](https://github.com/Ag3497120/kuron/stargazers)
[![MIT License](https://img.shields.io/badge/license-MIT-blue?style=for-the-badge)](LICENSE)

**English** · [日本語](README.ja.md) · [中文](README.zh.md)

### [⬇ Download for Mac](https://github.com/Ag3497120/kuron/releases/latest) · [▶ Try it in your browser](https://ag3497120.github.io/kuron/try/) · [✦ Shared ideas](https://ag3497120.github.io/kuron/share/)

![Four phones in an offline mesh chat. The chat app does not exist: an AI plays how it behaves.](docs/images/mesh.gif)

*Four phones, no signal. Nobody programmed this chat: it was described in one paragraph.*

</div>

## What it is

Hand an implementation to an AI and you may get something other than what you asked for, or something half finished.
kuron is a harness meant to reduce both: it holds the AI to a decision and keeps the work moving.

1. **Decide on something that moves.** Describe the idea and an AI sets it up on the stage. Press things, type, and say
   what is wrong to change it. Up to here, no code is written for your idea.
2. **Write the decision down and hand it over.** When you press **Implement**, the screens, actions, rules, data shapes
   with examples, and what you said become files.
3. **Have it fixed until the check passes.** A change that fails does not stay. When it cannot be fixed, the work stops
   with the reason.

## How the AI is held to the stage until the work is done

- **It does not rely on the memory of a chat.** kuron writes a specification (SPEC.md), the rules and the pages' HTML from
  the stage's own declarations, with no model in between. The AI that directs the work (the designer) is told to take the
  rules from these files, not from memory.
- **One job at a time.** A job names its goal, the rules to meet, the files it may change and its check. The designer can
  add tests for rules that nothing checks yet.
- **You decide the checks.** Only commands you allowed (such as `npm test`) are run. A job cannot add or change them.
- **Only what passes stays.** When a check fails, its output goes back to the AI that writes the code (the implementer) to
  fix. If it still fails, the files are put back, and the designer revises the job and hands it out again.
- **The whole is read again at the end.** When every job has ended, kuron asks the designer to go over the changes against
  the stage and your words. What is missing becomes the next jobs.
- **Nothing is passed over in silence.** A job that ran out of time, a file somebody else edited meanwhile, an answer from
  another model than the one asked for: each is stopped or marked, and you are told. Revisions have a limit too; past it,
  you hear what still fails.

**It does not hold everything.** Behaviour the stage never showed (how errors look, the wording of an empty state) can
still come out different in the real app, and nothing is guaranteed where your checks do not look. When apps built from a
stage were judged on 24 points, one run met 21 and another met only 5. Both were measured before kuron wrote out the rules
and your words for the implementation. The conditions and results are in [what we measured](docs/MEASURED.md).

## What you can do on the stage

- **An AI plays the behaviour.** Data, other devices, time and what each person sees change the way they would in the real
  system. A reception tablet, a doctor's PC and a patient's phone stay in one world.
- **An action with a declared rule gives the same result every time.** The AI only writes declarations (screens, data, rules,
  a 3D scene), and kuron's generic engine runs them. A press that a rule decides needs no model. Try
  [the warehouse, lift and bookkeeping examples](docs/breadth/2026-12-16/README.md) (in Japanese) on your own machine.
- **Other tools can build from it too.** **Spec** writes the stage out as SPEC.md and the pages' HTML, for Claude Code,
  Codex, Lovable or a person.

![An underwater scene in kuron: kelp, light from the surface and bubbles, drawn on the GPU from a declaration](docs/images/scene.jpg)

*A 3D world on the GPU, from a declaration only. Fly with WASD; drag to look around.*

We made one request in each of 12 fields (a 3D shopping street, a hotel's systems, warehouse stock, double-entry
bookkeeping, ramen, a birdhouse, a village of AI people and more). With no follow-up, **47 of 52 points were shown on the
stage, and every stage was ready in 1.3–3.7 minutes**. Another AI judged them from a picture and the stage's contents (one
run each; the street is the run after a bug in kuron was fixed). [Every request and verdict](docs/breadth/2026-12-11/README.md)

## Try it

**On a Mac (from the stage to the implementation)**

1. Download `kuron-mac-*.zip` from [the latest release](https://github.com/Ag3497120/kuron/releases/latest) and move
   `kuron.app` to Applications (signed and notarized). You need a Mac with Apple silicon, macOS 13+,
   [Node.js](https://nodejs.org) 20+, and a logged-in [Claude Code](https://claude.com/claude-code).
2. Open a folder and say what you want to make. Press things, and say what is wrong.
3. Before you implement, open **Settings**, choose a Claude model as the **Implementer**, and add your test command under
   **Checks**.
4. Press **Implement**.

**In your browser (the stage only)**

Open [ag3497120.github.io/kuron/try](https://ag3497120.github.io/kuron/try/). No sign-in is needed. It is for people
aged 18 or over, and is limited to certain periods, to certain countries and regions, and to a daily amount.

## More

[How it works, the Mac app, the parts catalog, handing the implementation over, the command line](docs/MORE.md) ·
[What we measured](docs/MEASURED.md) · [The design rules](docs/DESIGN.md) · [Contributing](CONTRIBUTING.md)

I'm a student and a solo developer. The name comes from 空論 (kūron), Japanese for "armchair theory": trying an idea for
real before building it is the opposite of that. Ideas that break kuron are the most useful issues.

## Issues are welcome, pull requests are not

I work on kuron alone, and pull requests take a lot of time to handle, so as a rule I don't accept them. Please send ideas,
results and bug reports as [issues](https://github.com/Ag3497120/kuron/issues) instead. The license is MIT, so you are free
to fork kuron and change it. [Details](CONTRIBUTING.md)

## License

MIT
