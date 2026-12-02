# Task: flows across two subdomains — {{sideA}} × {{sideB}}

Read `GUIDE.md` in this directory first. It defines the file format, recipes, the shared aspects and the checker.

Write `families.json` (packet `{{id}}`): **recipes**, families built from existing families, for flows that
practitioners build where these two subdomains meet.

**Theme**: {{theme}}

Fields. Each one needs at least one recipe that names it in `fields`:

{{fields}}

Requirements
- At least {{minFamilies}} recipes. Every family in this file is a recipe with at least two stages.
- Each recipe crosses the two subdomains: at least one stage from a family marked [A] and one from a family marked
  [B] in the list below (families marked [kernel] or [core] may be further stages), and its `fields` name at least
  one field of each side.
- Ids start with {{prefix}}, e.g. `{{example}}`.
- A recipe is a flow that is actually built: the stages in the order practice uses them, with the glue between
  them in the body (what is passed on, what happens when a stage yields nothing, how results are combined).
  Realistic parameters, and a result a caller would want.
- Take over the stage decisions that still change the final result, and add axes for the decisions of the glue.
  A recipe has **at most 10 axes in all**, the stage decisions it takes over and its own glue axes together: take
  over the ones that change the final result most and `fix` the rest. Every axis title has at most 60 characters.
- Depth: across the file, recipes must average at least {{minAverageParts}} concrete parts that the checker can
  tell apart (the limit is {{limit}} per recipe). That comes from taking over every stage decision that still
  matters at the end of the flow, with cases that expose each of them, not from padding. Use `only` or `fix` where
  a recipe would exceed the limit.
- The checker runs every combination, so checking this file can take a few minutes. {{lookup}}

Families you can build from, `[side] id@version(params)->result {axis:option|option; ...}`:

{{candidates}}
