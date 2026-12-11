# How wide is kuron? 12 fields, one request each (2026-12-11)

kuron is meant for any kind of system or thing, not one theme. This run asks it one request in each of 12 fields,
from a 3D street to double-entry bookkeeping, a bowl of ramen and a birdhouse. Each request was typed once, as a person
would, with no follow-up.

**Result: 47 of 52 points shown, each request finished in 1.3 to 3.7 minutes.**

| Field | Request | Points shown | First shape | Finished | Designer cost |
|---|---|---|---|---|---|
| Large design (3D place) | A shopping street by a station, to walk through at dusk ([picture](stages/street-redesign-fixed.jpg)) | 3/5 (first run 0/5, see below) | 55 s | 75 s | $0.21 |
| Large design (product) | A hotel chain's systems: guest app, front desk, housekeeping tablet, manager dashboard ([picture](stages/hotel-suite.jpg)) | 4/5 | 82 s | 201 s | $0.84 |
| Large design (website) | A furniture brand's six-page site with filters and booking ([picture](stages/brand-site.jpg)) | 4/4 | 103 s | 194 s | $0.74 |
| Exact system | Warehouse stock: receiving, picking, automatic reorders, an audit log that always adds up ([picture](stages/warehouse.jpg)) | 5/5 | 61 s | 84 s | $0.36 |
| Exact system | Three lifts in a ten-storey building ([picture](stages/elevator.jpg)) | 4/4 | 85 s | 108 s | $0.36 |
| Exact system | Double-entry bookkeeping with live statements ([picture](stages/ledger.jpg)) | 4/4 | 92 s | 111 s | $0.44 |
| Cooking | Shoyu ramen from ingredients to the bowl; boiling time and soup strength change the result ([picture](stages/ramen.jpg)) | 4/4 | 153 s | 220 s | $0.82 |
| Cooking | A loaf of bread: the dough rises with the room's warmth, the oven decides the crust ([picture](stages/bread.jpg)) | 4/4 | 135 s | 203 s | $0.79 |
| Crafts | A birdhouse from one board: cutting plan, parts, assembly order, a 3D view ([picture](stages/birdhouse.jpg)) | 5/5 | 130 s | 152 s | $0.52 |
| Crafts | A knitted scarf: colours and stripes, rows and stitches, progress ([picture](stages/scarf.jpg)) | 3/4 | 105 s | 186 s | $0.68 |
| Game simulation | A village of 20 people with jobs and routines who change plans in the rain ([picture](stages/village-npc.jpg)) | 3/4 | 95 s | 112 s | $0.41 |
| Planning over time | A vegetable plot through the seasons ([picture](stages/garden.jpg)) | 4/4 | 131 s | 150 s | $0.56 |

The exact requests and their points are in [ideas.json](ideas.json); every point's verdict and the reason are in
[results.json](results.json).

## How it was measured

- kuron for Mac's own host, with the designer on Claude Opus 5.5 (effort medium) and presses played by Claude Haiku 5.5.
  Each request ran in an empty folder of its own.
- When the designer's turn ended, the stage was photographed in Chrome. A separate reader (Claude Sonnet 5.5, a fresh
  session) looked at the picture and at what the stage holds (screens, pages, data, rules, timers, 3D scenes) and
  marked each point: shown, partly, or not.
- "First shape" is when the first screen appeared; "Finished" is when the designer's turn ended. "Designer cost" is the
  designer's model use at list prices (with a Claude subscription it is part of the plan).
- To run it again: `node docs/breadth/2026-12-11/survey.mjs` (needs a logged-in Claude Code and Chrome). Set
  `KURON_METER` to a wrapper around `claude` that logs each call if you want the costs.

## What to keep in mind

- **One run per request, and nobody pressed anything.** The reader judged from the picture and the stage's contents. A
  point counted as shown when the stage holds what does it (for example a rule that lowers the stock on picking), not
  after trying it by hand.
- **The 3D street failed first because of a bug in kuron, not the model.** The designer declared the new crowds and
  many buildings, and kuron's hand refused them as unknown fields, so it fell back to 64 simple shapes (0/5). After the
  fix, a second run used the designer's name for the scene for a toggle as well and overwrote the scene; kuron now
  refuses that too. The third run is the one in the table (3/5: the lamps and trees were outside the picture).
- **What fell short:** the manager's numbers left one placeholder; the scarf's stripes did not show in the picture; the
  village's talk replies could not be told apart from templates in a still picture.
