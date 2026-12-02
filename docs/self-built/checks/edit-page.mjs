// Check: edit_page (lib/hands.js) changes a written page by exact pieces of its text. Each edit's old text must appear
// exactly once in the page as it is by then; the edits apply in order; when one does not fit, nothing changes and the
// world is not told; "$&" and "$1" in the new text stay as written; a page that would hold a script is refused like
// write_page refuses it; a value without a page is refused. write_page and edit_page say which data-include names
// hold no page yet.
import assert from "node:assert/strict";

const { HANDS, handsFor } = await import("../../lib/hands.js");
const ed = HANDS.find((h) => h.name === "edit_page");
const wp = HANDS.find((h) => h.name === "write_page");
assert.ok(ed, "edit_page is a hand");
assert.deepEqual(ed.roles, wp.roles, "edit_page has write_page's roles");
assert.ok(handsFor("chat").includes(ed), "the designer has edit_page");

const PAGE = '<style>.a{color:red}</style><p class="a">old one</p><p>old two</p>';
const world = (values = { p: PAGE }) => ({ data: { values: { ...values }, collections: { items: [] } }, told: 0, changed() { this.told++; } });
const said = (r) => r.content[0].text;

// Two edits, in order, the second over the text the first left; "$&" and "$1" are kept as written.
let w = world();
let r = ed.run({ world: w }, { value: "p", edits: [{ old: "color:red", new: "color:blue" }, { old: "<p>old two</p>", new: "<p>new two $& $1</p>" }] });
assert.ok(!r.isError, said(r));
assert.equal(said(r), "page edited (2 edits)");
assert.equal(w.data.values.p, '<style>.a{color:blue}</style><p class="a">old one</p><p>new two $& $1</p>');
assert.equal(w.told, 1, "the world is told once");

// An edit that relies on an earlier one in the same call.
w = world();
r = ed.run({ world: w }, { value: "p", edits: [{ old: "old one", new: "first" }, { old: "first", new: "second" }] });
assert.ok(!r.isError, said(r));
assert.equal(w.data.values.p, '<style>.a{color:red}</style><p class="a">second</p><p>old two</p>');

// Old text that appears twice: nothing changes, even the edit before it.
w = world();
r = ed.run({ world: w }, { value: "p", edits: [{ old: "color:red", new: "color:blue" }, { old: "old", new: "x" }] });
assert.ok(r.isError);
assert.equal(said(r), 'edit 2: the old text appears 2 times in "p", not once; give a longer piece of the page; nothing was changed');
assert.equal(w.data.values.p, PAGE);
assert.equal(w.told, 0);

// Old text that does not appear.
w = world();
r = ed.run({ world: w }, { value: "p", edits: [{ old: "nowhere", new: "x" }] });
assert.ok(r.isError);
assert.equal(said(r), 'edit 1: the old text appears 0 times in "p", not once; give a longer piece of the page; nothing was changed');
assert.equal(w.data.values.p, PAGE);

// Empty old text.
w = world();
r = ed.run({ world: w }, { value: "p", edits: [{ old: "", new: "x" }] });
assert.ok(r.isError);
assert.equal(said(r), "edit 1: old is empty; nothing was changed");
assert.equal(w.data.values.p, PAGE);

// A script.
w = world();
r = ed.run({ world: w }, { value: "p", edits: [{ old: "old one", new: "<script>alert(1)</script>" }] });
assert.ok(r.isError);
assert.equal(said(r), "not saved: a page cannot hold scripts; what happens is yours to do when an intent reaches you");
assert.equal(w.data.values.p, PAGE);
assert.equal(w.told, 0);

// No page in that value.
for (const values of [{}, { p: 3 }]) {
  w = world(values);
  r = ed.run({ world: w }, { value: "p", edits: [{ old: "a", new: "b" }] });
  assert.ok(r.isError);
  assert.equal(said(r), '"p" holds no page; write it with write_page first');
}

// data-include names that hold no page yet, once each, in the order they appear.
w = world({ shared: "<style>p{color:red}</style>" });
r = wp.run({ world: w }, { value: "q", html: '<div data-include="shared"></div><div data-include="bar"></div><p>x</p><div data-include="bar"></div><i data-include = "foot"></i>' });
assert.ok(!r.isError, said(r));
assert.equal(said(r), "page written; data-include names no page yet: bar, foot");
r = wp.run({ world: w }, { value: "q2", html: '<div data-include="shared"></div><p>x</p>' });
assert.equal(said(r), "page written");
r = ed.run({ world: w }, { value: "q2", edits: [{ old: "<p>x</p>", new: '<p>y</p><div data-include="later"></div>' }] });
assert.equal(said(r), "page edited (1 edits); data-include names no page yet: later");
assert.equal(w.data.values.q2, '<div data-include="shared"></div><p>y</p><div data-include="later"></div>');
console.log("edit-page: ok");
