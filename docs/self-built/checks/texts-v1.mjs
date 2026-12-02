// The new wording for the tools and the guide (data for the checks below; the local model writes the code).
export const DELEGATE_START =
  'Hand one implementation to the local model through Kuron instead of writing it yourself. Give the goal; a specification in English (every rule this job must satisfy, one line each, never only "as the spec says"; the decisions that the tests and the code do not already show; never restate code); the files that may change — each {path, lines?: "120-160", the lines to rewrite as Read numbers them (preferred), replace?: the exact existing text of the region, create?: true for a new file}; read-only context ("path" or "path:10-80", such as the test that checks it); and the name of a check from delegate_checks. Optional tests: [{path, content}], short test files you write for the rules the existing tests do not check; Kuron writes them as given, the local model reads them and never changes them, and a check whose command holds {tests} runs exactly these files. Give the smallest ranges that must change. When one check covers the whole change and it fits in one reply of the local model (about 300 lines), make it one job with all its files and ranges. Split larger work into jobs of one file each, in the order they build on each other: jobs in one repository run one at a time, in the order they were started, and a job whose check needs an unfinished job cannot pass, so give each job a check that covers only what is finished by then (such as its own tests). Optional parts: catalog part names whose verified JavaScript and answers the local model may translate. Kuron runs the local model, applies the change, runs the check, hands failures back (up to attempts, default 3) and keeps the change only when the check passes. Returns at once with a job id; then call delegate_wait. You get a short status, not the code.';

export const DELEGATE_UPDATE =
  "Change a job's specification, goal, context, regions or tests (a new revision). A running job notices within a second: the local model and the check are stopped where they are, the files go back as they were, and the work starts again on the new revision. Also the way to answer a job that needs-cloud.";

export const HAND_PARTS_SEARCH =
  'Find catalog part families by words (any language), optionally in a field number. Put the person\'s own words and the field\'s names for the mechanism together in one query (e.g. "残高が足りないときの引き落とし overdraft insufficient funds"): either alone misses the right family about one time in three. Lines: id@version(params)->result {axis:option|...} — title.';

export const HAND_DELEGATE_START =
  'Only after the person said to implement: hand one unit of implementation in the open folder to the local model. goal; spec (in English: every rule this job must satisfy, one line each, never only "as the spec says", and the decisions that the tests and the code do not already show — never restate code, the local model is given the regions and the context); files [{path, lines?: "120-160" the lines to rewrite as Read numbers them (preferred over copying text), replace?: exact existing text, create?: true}]; context (read-only, "path" or "path:10-80", such as the test that checks it); tests (optional [{path, content}]: short test files you write for the rules the existing tests do not check; Kuron writes them as given and the local model never changes them; a check whose command holds {tests} runs exactly these files); check (a name from delegate_checks); parts (optional catalog part refs whose verified JavaScript it may translate). One reply of the local model holds about 300 lines: when one check covers the whole change and it fits, make it one job with all its files and ranges; split larger work into jobs of one file each, started in the order they build on each other (jobs run one at a time in that order). A job whose check needs an unfinished job cannot pass, so give each job a check that covers only what is finished by then. Kuron runs the local model, applies the change, runs the check and hands failures back; you are told when a job needs you. Returns the job id.';

export const HAND_DELEGATE_UPDATE = "A new revision of a job's spec, goal, context, regions or tests — also how to answer a job that needs you. A running job stops where it is and starts again on it.";

export const TOOL_PARTS_SEARCH =
  "Find part families by words (any language), optionally inside a field number. Put the request's own words and the field's names for the mechanism together in one query: either alone misses the right family about one time in three. Each line is id@version(params)->result {axis:option|option; ...} — title. A concrete part is written id{axis=option,...}@version; axes left out take their first option.";

// The family guide: what a reader cannot guess from the words alone must be in them.
export const GUIDE = [
  [
    "| `gives` | one short **Japanese** sentence: what the result is (and what null or an error value means) |",
    "| `gives` | one or two **Japanese** sentences: what the result is, what null or an error value means, and what a reader could not guess from the words alone — the exact strings it may hold (state or label names), the order of a list, whether positions count from 0 or 1, the sign of a difference |",
  ],
  [
    "implement the choice correctly. A fragment is plain JS text pasted into the hole before compiling.",
    "implement the choice correctly, so name the exact strings, order, counting base (0 or 1) and signs it produces.\n  A fragment is plain JS text pasted into the hole before compiling.",
  ],
];
