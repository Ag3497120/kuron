# Task: kernels — {{title}}

Read `GUIDE.md` in this directory first. It defines the file format, the shared aspects and the checker.

Write `families.json` (packet `{{id}}`): **kernels** for this mechanism.

**Scope**: {{scope}}

**Plug-in axes these kernels expose**: {{plugins}}

## What a kernel is

A kernel is the generic skeleton of a mechanism that many fields of programming share. Its varying step is a
**plug-in axis**: every option of that axis is a small function with one fixed signature, and the body calls it,
for example `${update}(state, grad, rate)`, `${score}(item, query)` or `${pick}(candidates, context)`. The axis
`title` (at most 60 characters, like every axis title) names the signature and what the function decides, such
as `score(item, query) => 数値：関連の強さ`. A part for a new field, or for a task nobody has seen
yet, is then made by adding **one option** to a plug-in axis, without touching the body. That is the point of this
batch: someone who reads only the options' `is` and the axis `title` must be able to write the next option
correctly.

- Every kernel has at least one plug-in axis: its own options, each `{"js": "((a, b) => ...)", "is": "..."}`, all
  with the same parameters and called in the body as `${name}(...)`; or a `"use"` of an aspect defined in this file
  under `"aspects"`. Define an aspect when several of your kernels share the same plug-in (a distance, a merge
  rule, an update rule): one definition, tested once, extended once for all of them.
- **Wrap every function fragment in one more pair of parentheses**: `"((a, b) => a + b)"`, never
  `"(a, b) => a + b"`. A fragment is pasted as text where `${name}` stands. Unwrapped, `${pick}(xs, ctx)` becomes
  `(a, b) => { ... }(xs, ctx)`, which does not compile, and `xs.map((x) => ${f}(x))` returns functions instead of
  values. Call a plug-in only as `${name}(...)`; to hand it to `map` or `sort`, write `xs.map((x) => ${name}(x))`.
- An aspect of this file has the shape of the shared ones in the guide: `{"id", "title", "sig", "options",
  "tests"}`. The `id` is its own and starts with {{prefix}}; `title` is written like an axis title (at most 60
  characters); `sig` looks like `(item:any, query:any)->number` and has at most 120 characters, so call a record
  parameter `record` instead of listing its properties; the fragments are wrapped as above; and every option has at
  least one test, `{"option": "<option name>", "args": [<arguments>], "expected": <result>}`.
- Give each plug-in axis the standard choices practitioners actually use (3 to 8), each a short, readable function.
- Beside the plug-in axes, keep the policy axes a careful specification must state: empty or malformed input,
  ties, bounds, rounding, the failure value. Everything the guide says about axes applies.
- The skeleton is general: no constants of one field, no product names. Sizes, weights, rates and the names of
  record properties arrive as parameters.
- Each kernel names in `fields` at least three of the fields below, from at least two domains (the first number of
  a field id): the fields whose practitioners would use it. Every field below must be named by at least one kernel.

Requirements
- At least {{minFamilies}} kernels; more is welcome while each one is a different mechanism from the scope.
- Ids start with {{prefix}}, e.g. `{{example}}`.
- Depth: across the file, kernels must average at least {{minAverageParts}} concrete parts that the checker can
  tell apart (the limit is {{limit}} per family). That comes from the choices of the plug-in axes combined with
  the real policy decisions, with cases that expose each of them, not from padding.

Fields this area serves:

{{fields}}

Families that already exist. Do not write these again; a kernel may generalise one of them, and then its
`summary` says which:

{{existing}}
