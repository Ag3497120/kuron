// The new wording for the tools and the guide (data for the checks below; the local model writes the code).
export const DELEGATE_START =
  'Hand one implementation to the local model through Kuron instead of writing it yourself. Give the goal; the catalog parts the job uses (parts: id{axis=option}@version, up to 6; in JavaScript, Kuron adds their verified code to the first JavaScript file of the job as functions that the local model calls, and in another language the local model translates it, so name each part and say how its result is used instead of restating its rules); a specification in English (every other rule this job must satisfy, one line each, never only "as the spec says"; the decisions that the tests and the code do not already show; never restate code); the files that may change — each {path, lines?: "120-160", the lines to rewrite as Read numbers them (preferred), replace?: the exact existing text of the region, create?: true for a new file}; read-only context ("path" or "path:10-80", such as the test that checks it); and the name of a check from delegate_checks. Optional tests: [{path, content}], short test files you write for the rules the existing tests do not check; Kuron writes them as given, the local model reads them and never changes them, and a check whose command holds {tests} runs exactly these files. Give the smallest ranges that must change. When one check covers the whole change and it fits in one reply of the local model (about 300 lines), make it one job with all its files and ranges. Split larger work into jobs of one file each, in the order they build on each other: jobs in one repository run one at a time, in the order they were started, and a job whose check needs an unfinished job cannot pass, so give each job a check that covers only what is finished by then (such as its own tests). Jobs that build on no unfinished job and write files of their own can run at the same time instead: give each of them parallel: true and start them all before you wait; each runs beside the other parallel jobs whose files it does not share. model picks who writes: a local Ollama model (default inkling-2-mini), or a Claude model such as claude-haiku-5-5, which writes through Claude Code with the Claude login of this computer; the status gives what its replies cost (local.cost, in dollars). Kuron runs the local model, applies the change, runs the check, hands failures back (up to attempts, default 3) and keeps the change only when the check passes. Returns at once with a job id; then call delegate_wait. You get a short status, not the code.';

export const DELEGATE_UPDATE =
  "Change a job's specification, goal, context, regions, parts or tests (a new revision); a revision may also add files and tests. A running job notices within a second: the local model and the check are stopped where they are, the files go back as they were, and the work starts again on the new revision. Also the way to answer a job that needs-cloud. Kuron takes three revisions of a job at most; after that, stop the job and say what still fails.";

export const HAND_PARTS_SEARCH =
  'Find catalog part families by words (any language), optionally in a field number. Put the person\'s own words and the field\'s names for the mechanism together in one query (e.g. "残高が足りないときの引き落とし overdraft insufficient funds"): either alone misses the right family about one time in three. Lines: id@version(params)->result {axis:option|...} — title.';

export const HAND_DELEGATE_START =
  'Only after the person said to implement: hand one unit of implementation in the open folder to the local model. goal; parts (the catalog parts this job uses, id{axis=option}@version, up to 6: in JavaScript, Kuron adds their verified code to the first JavaScript file of the job as functions that the local model calls, and in another language the local model translates it, so name each part and say how its result is used instead of restating its rules); spec (in English: every other rule this job must satisfy, one line each, never only "as the spec says", and the decisions that the tests and the code do not already show — never restate code, the local model is given the regions and the context); files [{path, lines?: "120-160" the lines to rewrite as Read numbers them (preferred over copying text), replace?: exact existing text, create?: true}]; context (read-only, "path" or "path:10-80", such as the test that checks it, or the pages in .kuron/stage/ the job implements); tests (optional [{path, content}]: short test files you write for the rules the existing tests and the parts do not check; Kuron writes them as given and the local model never changes them; a check whose command holds {tests} runs exactly these files); check (a name from delegate_checks). One reply of the local model holds about 300 lines: when one check covers the whole change and it fits, make it one job with all its files and ranges; split larger work into jobs of one file each, started in the order they build on each other (jobs run one at a time in that order). A job whose check needs an unfinished job cannot pass, so give each job a check that covers only what is finished by then. Kuron runs the local model, applies the change, runs the check and hands failures back; you are told when a job needs you. Returns the job id.';

export const HAND_DELEGATE_UPDATE = "A new revision of a job's spec, goal, context, regions, parts or tests (a revision may also add files and tests) — also how to answer a job that needs you. A running job stops where it is and starts again on it. Kuron takes three revisions of a job at most; then stop it with delegate_stop and tell the person what still fails.";

export const TOOL_PARTS_SEARCH =
  "Find part families by words (any language), optionally inside a field number. Put the request's own words and the field's names for the mechanism together in one query: either alone misses the right family about one time in three. Each line is id@version(params)->result {axis:option|option; ...} — title. A concrete part is written id{axis=option,...}@version; axes left out take their first option.";

// 12-02 evening, the mock's cost: the designer wrote every page again for each small change, and each page carried
// its own copy of the styles. Pages now share through data-include, and a page changes by pieces (edit_page).
export const WRITE_PAGE_MORE =
  ' What several pages share (styles, a top bar) can be written once into a value of its own: an empty element with data-include="that value" is replaced by that value\'s HTML. To change part of a written page, use edit_page instead of writing it again.';
export const EDIT_PAGE =
  "Change part of a page you wrote with write_page without writing it again: each edit replaces one exact piece of the page's text (old, which must appear exactly once) with new text, in order. When an edit does not fit, nothing changes. Use it for small changes; write the page again only when most of it changes.";
export const EDIT_PAGE_INPUT = {
  type: "object",
  properties: { value: { type: "string" }, edits: { type: "array", items: { type: "object", properties: { old: { type: "string" }, new: { type: "string" } }, required: ["old", "new"] } } },
  required: ["value", "edits"],
};

// 12-02 night, kuron#1: a data-where with two keys used only the first, silently. Every pair must match now, and the
// page hands refuse a data-where that is not a JSON object.
// Quote-free on purpose: the description strings are full of \" escapes, which the local model drops when it writes a
// whole line back (12-02 21:17, three attempts), so a job replaces only this short piece.
export const WHERE_OLD = ` is written once per item.`;
export const WHERE_NEW = ` is written once per item; with several pairs in data-where, every pair must match.`;
export const WHERE_FAIL = `not saved: data-where must be a JSON object of property: value pairs, all of which must match (for example data-where='{"status":"new","project":"Work"}'); this one is not: `;

// 12-02 night: a pen pad on the stage (the person writes by hand; the strokes go to the system as SVG with a press),
// an image part and data-svg in pages that show such an SVG, and a list part's where that takes every pair.
export const PEN_NAME_DESC = "input/select/pen: the name its value is sent under; a pen sends what was drawn on it, as SVG, with any press on the same screen, then clears";
export const PEN_TEXT_DESC = "visible text; insert a value by its name in braces, e.g. {clock}; counts as {count:collection} or {count:collection|property=value}; inside a row {property}; for an image, an SVG in braces, e.g. {writing}, shows as a picture";
export const SVG_MORE = " An element whose data-svg attribute names a value in braces shows the SVG that value holds, such as what a pen part sent.";
export const WHERE_LIST_OLD = "show only items whose property equals the value, e.g.";
export const WHERE_LIST_NEW = "show only items whose properties equal the values (every pair must match), e.g.";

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
