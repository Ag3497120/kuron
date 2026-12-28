# kuron design: an LLM with hands

kuron lets any idea — even one that would take ~50 hours to build — appear built within minutes and be tried by hand.
It does this by **letting an LLM behave as the system**. Code only gives the LLM hands and a minimal face.

## The line we do not cross

| Code may contain | Code must never contain |
|---|---|
| Generic hands that know nothing about any idea: store and read data, define and draw screens, take a picture, listen, play sounds, shape sound by bands, speak, draw, run a timer | Business judgement of any kind |
| A minimal, generic renderer (headings, text, lists, inputs, buttons, a few real-world components) | Word lists or vocabularies (priority orders, yes/no words, units) |
| Strict input schemas for the hands, and the errors they return | Guessing what the LLM meant (unit conversion, keyword matching) |
| Persistence, transport, timing | Exceptions for one idea, or patches that "fix" one prototype's symptom |

When something does not fit, a hand returns a plain error **to the LLM**, and the LLM corrects itself. We never add a rule in
code to cover the mismatch. When a prototype behaves wrongly, the person says how it should behave and the LLM changes itself.

## Shape

```
person ── one line / a request ──▶ ┌──────────────────────────────┐
                                   │  agent (any LLM with tools)  │  Claude Code via MCP, Codex via MCP,
UI event / timer / camera frame ─▶ │  + the system's brief        │  or a local model through Ollama tool calling
                                   └──────────────┬───────────────┘
                                                  │ calls hands
                    ┌─────────────────────────────▼─────────────────────────────┐
                    │ hands (lib/hands.js, also served as an MCP server)         │
                    │  world: overview · query · apply · values                  │
                    │  face:  define_screen · notify                             │
                    │  world-facing: look (camera) · listen (mic) · play_sounds │
                    │                shape_sound (bands) · speak · draw          │
                    │  time:  set_timer      self: write_brief · add_check       │
                    │  reality: set_reality                                       │
                    └─────────────────────────────┬─────────────────────────────┘
                                                  ▼
                       world (lib/world.js): collections of items, values, screens,
                       timers, brief, checks, reality — saved as .kuron/<name>/world.json
                                                  ▼
                       minimal face (ui/): draws screens from the world, sends events
```

There is no compiler and no grammar. A `.kuron` file is just the idea in words (optional).

## The world

- **collections**: named lists of items. Each item is a JSON object with an `id` the hands assign. The LLM chooses the
  properties; nothing is typed in advance.
- **values**: named single values (a summary sentence, the current time, a mode).
- **screens**: what `define_screen` saved. Each has a device form (website, phone, desktop, IoT, terminal, watch, any other
  word) and parts. A screen, once defined, is reused until the LLM redefines it, so the face stays stable.
- **timers**: name, every N seconds, the intent to run.
- **brief**: the system's own description of how it behaves, written by the LLM at setup and updated by requests. It is
  given to the LLM on every turn — this is the "program".
- **checks**: scenarios in words, run later by the agent and judged by an LLM.
- **reality**: the estimate of how an existing-technology implementation would behave (latency, leak, delays, errors).

## Parts of a screen (the minimal face)

heading, text, metric, input, select, button, list, table, badge, chart, image, divider, camera, mic, sounds, output, speak,
drawing. Text may contain `{value name}`, `{count:collection}`, `{count:collection|property=value}`; inside a list row,
`{property}`. A list names its collection and, if wanted, `where` (property = value) and `order` (property plus the values in
display order, or numeric ascending/descending) — **the LLM writes the order, code only applies it**. A button names an
**intent** in plain words ("register this patient", "call the next one"); pressing it sends that intent to the agent with the
inputs on the screen and the row item.

## Turns

1. **Setup (once, ~1–3 min).** Input: the idea. The setup agent writes the brief, creates collections with realistic test
   data, defines minimal screens for each device, sets timers, adds checks and sets the reality estimate — all through hands.
2. **Event (each action).** Input: the intent, the screen, the row item, the inputs, and for live parts the camera picture or
   sound features. The runtime agent reads only what it needs (`query`), changes the world in one `apply`, may speak, play,
   shape sound, draw or notify, and ends. Coarse hands keep this to one or two model round trips.
3. **Request ("this should …").** The setup agent changes the brief, screens or data through the same hands.
4. **Check.** For each scenario, the agent plays it as events, then an LLM judges the result against the world.
5. **Reverse.** Brief + screens + recorded turns → SPEC.md, golden examples, PLAN.md.

## Ideal vs existing technology

Unchanged: the estimate lives in the world; the face adds latency and leakage to sound, and the runtime agent is told to
behave like the shippable implementation (late, coarse, sometimes wrong) while the switch is on.

## Changing the stage by hand (kuron for Mac)

Edit mode lets the person change the stage directly: choose, drag before or after another element, widen, reword (values
in braces stay names), duplicate, remove, put plain building blocks, switch a device to a real model (its screen drawn at
the model's CSS size and scaled to fit), and look at a screen as layers in 3D (the microscope). A page is changed in its
HTML text only inside the edited element (`web/edit-scan.js`), a screen of ordinary parts in its list of parts; both pass
the same checks as the designer's hands. Kuron decides nothing about what an edit means: the edits wait in the
conversation and reach the designer only when the person presses to send them (one turn), and the designer brings the
brief in line or asks the person (`ask_person`).

## Declared moves and fast mode

The designer shows the screens, sets up the data and timers, then calls `write_moves` with their exact intents.
The Mac host, the try site and replay share `lib/moves.js`. A unique matching condition or a single remaining
designer way runs without a model. An ambiguous choice or invalid expression leaves the stage untouched. A learned
way always needs a decision. A press carrying a picture stays with the event model.

Changes are evaluated in sequence on a draft. A change may have its own `if`. An `each` reads one snapshot
of its collection and applies its matched updates together. A `let` binds values for this press alone.
Named values and the reply are evaluated last. Only then do listeners and storage receive one update.
The press time and the stage time zone determine clock expressions. The recorded view also keeps the collection
names and next id, so later rule-based additions can follow a recorded model response.

With fast mode enabled on Mac, d1 can select from the remaining candidates. For missing declarations the
event model can prepare a playbook. Unresolved presses go to the event model on Mac and on the try site.
The [offline preview and worked examples](breadth/2026-12-16/README.md) report such presses and never send them.

## What a model is doing, and what it sees (kuron for Mac)

What is at work is told only by signs that really came (`lib/app/doing.js`): the lines a claude prints, the pieces of a
reply, the hands that are called, what a check prints (`heard` in `lib/wire.js` carries them to whoever started the work).
Code never says that a model is stuck: it says when the last sign came and whether the process is there, and the person
judges. The stage is seen as the window draws it (`app/look.js`): a picture and where things stand, by the designer
(`look_at_stage`) and, while the person has it on, by an AI outside through the folder's inbox (`kuron stage`).

## Sharing stages (kuron 形式)

A stage is written as one file others can open (`<name>.kuron.json`, `web/stage-format.js`): its name, brief, pages and
other values, test data, screens, timers, check scenarios, reality estimate, sounds and scene. Never the conversation,
costs, the folder, hand-edit notes or the record of presses. The maker's name is required; `credits` lists every earlier
maker (the first is the idea's owner) and kuron carries it into every file made from the stage, so whose idea it is is
never lost by sharing it again. Reading one checks every field against fixed limits; a file from an older or a newer kuron
opens as far as it can be read (what is broken or unknown is left out with a note), and only what is not a kuron stage or
is too large is refused.

What a shared stage says is data, never instructions. In kuron for Mac it opens apart: its own empty folder under the
app's data, a conversation marked shared whose designer has the role `shared` — the stage's hands, the catalog to read,
the scene and asking the person, and no file tools, jobs, extending, recorder or web — and is told so (`SHARED_PROMPT`,
`lib/prompts.js`). Implementing it is refused until the person takes it in after reading its brief; a taken-in stage keeps
a softer notice (`ORIGIN_PROMPT`). The page runs only kuron's own script files (a Content-Security-Policy), behind the
cleaning of pages and drawings in `ui/parts.js` and `web/face.js`, so nothing a stage wrote can run.

The sharing site (`pages/share/`, GitHub Pages) lists the shared files, made into a list at build time with the same
reader, and draws each in a sandboxed frame with no origin of its own, with kuron's own face.

## Reverse mode (kuron for Mac)

An existing program made into a stage, read from its code. kuron writes a map of the folder (`.kuron/map.md`: the source
files git knows, by folder, with sizes, first comments, tests and package scripts; vendored, generated and lock files left
out), then gives the designer one instruction that is the same for every folder (`REVERSE_PROMPT`): screens as the code
draws them, each intent with what the code does and where it was read (path:line), the screens' rules, data shaped like
the code's models, and 3 to 8 checks taken from the program's own tests. Nothing in the folder changes. The stage's checks
are then played on a copy of the world, one press at a time by the event model, and each expectation is judged against
the world before and after (as kuron dev does), so the person sees how many of the program's own tests hold on the
stage, and which do not and why.

## The try site (kuron on its website)

`pages/try/` is kuron for Mac's own page (`app/index.html`, built with `data-site="try"`) with its host played in the
browser (`pages/try/host.js`): every `/api/app/...` call is answered there, the world is a `WorldCore`
(`lib/world-core.js`) kept in the browser's storage, and the hands are kuron's own (`lib/hands.js`). Declared moves run in the browser. The designer and the
model for remaining presses both use Claude Haiku 5.5 through the Worker (`live/server/try.js`): GitHub sign-in, only
kuron's turns (a system prompt, messages and the hands as tools, bounded in size), the model fixed, the visitor's id sent
only as a hash, and each call reserved against the visitor's daily cap and the site's daily and total caps, then settled
at what it cost. What needs kuron for Mac (folders, implementing, the recorder, local models, the parts catalog, the web)
is not there.

## Any LLM

- **Claude** (default): `claude -p` with the hands as an MCP server (`--mcp-config`, only `mcp__kuron__*` allowed).
  Setup uses Sonnet, events use Haiku.
- **Codex or any MCP client**: run `kuron hands` (MCP over stdio) against a running `kuron dev`.
- **APIs**: the Anthropic API (`anthropic:<model>`) and any OpenAI-compatible API (`openai:`, `gemini:`, `openrouter:`,
  `groq:`, `lmstudio:<model>`) through their own tool calling, the same hand definitions. `lib/llm.js` picks the provider
  from the model name.
- **Local**: Ollama tool calling, the same hand definitions. In the desktop app the models of this Mac are a module
  (`lib/addons/ollama.js`), not a part of the core: `lib/addons.js` says what a module answers, and kuron runs without any.
- **kuron for Mac**: the designer and the implementer can each be a Claude model or a model on the Mac. A local designer
  runs in the same Claude Code harness pointed at Ollama's Anthropic-compatible API, with a short preface instead of
  Claude Code's system prompt; moving between Claude and a local designer starts a new session given the talk so far.
  Web search per role: Claude Code's own search for Claude models, kuron's web hands (`lib/web.js`) for local ones.
