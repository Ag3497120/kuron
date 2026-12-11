<div align="center">

<img src="docs/images/kuron-icon.png" alt="kuron" width="112" height="112">

# kuron

**Use your idea before anyone writes code for it.**

Describe a system in plain words. kuron puts it on screen as something you can press, type into and fly through,
and an AI plays how it behaves. No code is written for your idea. Keep what works, then build only the ones you choose,
or share them as a file anyone can open.

[![GitHub stars](https://img.shields.io/github/stars/Ag3497120/kuron?style=for-the-badge)](https://github.com/Ag3497120/kuron/stargazers)
[![MIT License](https://img.shields.io/badge/license-MIT-blue?style=for-the-badge)](LICENSE)

**English** · [日本語](README.ja.md) · [中文](README.zh.md)

### [⬇ Download for Mac](https://github.com/Ag3497120/kuron/releases/latest) · [▶ Try it in your browser](https://ag3497120.github.io/kuron/try/) · [✦ Shared ideas](https://ag3497120.github.io/kuron/share/)

![Four phones in an offline mesh chat. The chat app does not exist: the AI decides what every tap does.](docs/images/mesh.gif)

*Four phones, no signal. Nobody programmed this chat: it was described in one paragraph.*

</div>

## What it is

Tools like v0, Bolt and Lovable turn a prompt into code. kuron does not write code for your idea at all:

- **The AI plays the behaviour.** Every press goes to the AI, which changes the system the way the real one would:
  data, other devices, timers, what each person sees. A reception tablet, a doctor's PC and a patient's phone stay in one world.
- **It is declared, not programmed.** The AI only writes declarations (screens, pages, data, rules, a 3D scene, and the
  moves a small local model can play on its own). kuron's generic engine runs them.
- **Changing direction is cheap.** "The list should stay on the left" is one short turn (about $0.2–0.3), not a rebuild.

![An underwater scene in kuron: kelp, light from the surface and bubbles, drawn on the GPU from a declaration](docs/images/scene.jpg)

*A 3D world on the GPU, from a declaration only. Fly with WASD; drag to look around.*

## How wide it is

One request in each of 12 fields (a 3D street, a hotel's systems, warehouse stock, bookkeeping, ramen, bread, a birdhouse, a scarf, a village of AI people...): **47 of 52 points shown, each finished in 1.3–3.7 minutes**, with no follow-up. [The run, the requests and every verdict](docs/breadth/2026-12-11/README.md).

When you pick one to build, **Spec** writes the stage out as a document (SPEC.md with every screen, action, rule and data shape, plus the pages as HTML) for Claude Code, Codex, Lovable or a person.

## Why it pays off

| Where | Opus alone | kuron |
|---|---|---|
| A rough idea refined round by round until it is right | 10 rounds, $13.12, 12 of 24 checks met | **$4.37 (33%)**, 21 of 24 met |
| 570 recorded presses of a prototype | each press: the cloud model, 7.0 s | **556 played by a local model on your Mac (fast mode), 0.7 s each** |

Each comparison is a single run. Where kuron loses (a complete spec written up front costs 1.47×, implementing takes
2–4× longer) is in [the full measurements](docs/MEASURED.md).

## Try it

- **In your browser:** [ag3497120.github.io/kuron/try](https://ag3497120.github.io/kuron/try/) (sign in with GitHub, free within daily limits).
- **On a Mac:** download `kuron-mac-*.zip` from [the latest release](https://github.com/Ag3497120/kuron/releases/latest),
  move `kuron.app` to Applications (signed and notarized). You need macOS 13+, [Node.js](https://nodejs.org) 20+, and
  either a logged-in [Claude Code](https://claude.com/claude-code) or [Ollama](https://ollama.com) with a model.

Then say what you want, press things, and say what should change.

## More

[How it works, the Mac app, the parts catalog, delegating to a local model, the command line](docs/MORE.md) ·
[What we measured](docs/MEASURED.md) · [The design rules](docs/DESIGN.md) · [Contributing](CONTRIBUTING.md)

I'm a student and a solo developer. The name comes from 空論 (kūron), Japanese for "armchair theory": trying an idea for
real before building it is the opposite of that. Ideas that break kuron are the most useful issues.

## License

MIT
