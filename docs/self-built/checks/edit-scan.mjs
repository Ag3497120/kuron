// Check (edit mode): web/edit-scan.js finds where each element of a page begins and ends in its HTML text, and the
// person's hand edits (move, remove, duplicate, words, attributes, style, insert) change only the edited element:
// everything else stays exactly as written. Plain node, no browser, no model.
import assert from "node:assert/strict";
import "../../web/edit-scan.js";

const X = globalThis.KuronEditScan;
assert.ok(X, "web/edit-scan.js sets globalThis.KuronEditScan");

// a page with what trips a naive reader: a style with ">" and a tag in a comment, a comment with tags, a quoted ">",
// a template written once per item, self-closing SVG, a void input
const page = `<style>.a > b { color: red } /* <div> */</style>
<!-- <p>not an element</p> -->
<div class="top" title="a > b">
  <h1>見出し {title}</h1>
  <ul>
    <template data-each="items" data-where='{"done":false}'>
      <li data-intent="開く"><b>{name}</b> <span>{count}</span></li>
    </template>
  </ul>
  <svg viewBox="0 0 10 10"><path d="M0 0L10 10"/><circle r="2"/></svg>
  <input name="note" placeholder="メモ">
  <button data-intent="送る">送る</button>
</div>
<p>おわり</p>`;
const list = X.elements(page);
assert.deepEqual(list.map((e) => e.name), ["style", "div", "h1", "ul", "template", "li", "b", "span", "svg", "path", "circle", "input", "button", "p"]);
const at = (snip) => { const i = page.indexOf(snip); assert.ok(i >= 0, snip); return i };
assert.equal(X.outer(page, at("<li ")), `<li data-intent="開く"><b>{name}</b> <span>{count}</span></li>`);
assert.equal(X.outer(page, at("<path")), `<path d="M0 0L10 10"/>`);
assert.equal(X.outer(page, at("<input")), `<input name="note" placeholder="メモ">`);
assert.ok(X.outer(page, at("<div class")).endsWith("</button>\n</div>"), "the div ends at its own end tag");
assert.equal(X.outer(page, at("<style")), `<style>.a > b { color: red } /* <div> */</style>`);
assert.equal(list[list.findIndex((e) => e.name === "li")].parent, list.findIndex((e) => e.name === "template"));

// marks: one per start tag, and taking them away gives back the page as written
const marked = X.mark(page, "pg");
assert.equal((marked.match(/ data-kuron-at="pg@\d+"/g) || []).length, 14);
assert.equal(marked.replace(/ data-kuron-at="pg@\d+"/g, ""), page);
assert.ok(marked.includes(`<button data-kuron-at="pg@${at("<button")}" data-intent="送る">`));
assert.deepEqual(X.parseAt("a@b@12"), { name: "a@b", start: 12 });

// a row's element cannot leave the row
assert.throws(() => X.move(page, at("<b>"), at("<button"), "before"), /一覧の行/);

const S = `<div id="a"><h1>T {x}</h1><p class="p">one</p><button data-intent="go">Go</button></div><p>tail</p>`;
const p = (snip) => S.indexOf(snip);
const h1 = p("<h1>"), pp = p('<p class="p">'), btn = p("<button"), div = p("<div"), tail = p("<p>tail");
assert.deepEqual(X.move(S, btn, h1, "before"), { html: `<div id="a"><button data-intent="go">Go</button><h1>T {x}</h1><p class="p">one</p></div><p>tail</p>`, at: h1 });
assert.equal(X.move(S, h1, pp, "after").html, `<div id="a"><p class="p">one</p><h1>T {x}</h1><button data-intent="go">Go</button></div><p>tail</p>`);
assert.equal(X.move(S, pp, div, "inside").html, `<div id="a"><h1>T {x}</h1><button data-intent="go">Go</button><p class="p">one</p></div><p>tail</p>`);
assert.equal(X.move(S, tail, div, "before").html, `<p>tail</p><div id="a"><h1>T {x}</h1><p class="p">one</p><button data-intent="go">Go</button></div>`);
const moved = X.move(S, h1, pp, "after");
assert.equal(moved.html.slice(moved.at, moved.at + 4), "<h1>", "the moved element's new start");
assert.throws(() => X.move(S, div, h1, "inside"), /それ自身/);
assert.equal(X.remove(S, pp).html, `<div id="a"><h1>T {x}</h1><button data-intent="go">Go</button></div><p>tail</p>`);
assert.equal(X.duplicate(S, btn).html, `<div id="a"><h1>T {x}</h1><p class="p">one</p><button data-intent="go">Go</button><button data-intent="go">Go</button></div><p>tail</p>`);
assert.equal(X.textOf(S, h1), "T {x}");
assert.equal(X.textOf(S, div), null, "an element with elements inside has no words of its own");
assert.equal(X.setText(S, h1, "見出し {x} & <b>").html, `<div id="a"><h1>見出し {x} &amp; &lt;b&gt;</h1><p class="p">one</p><button data-intent="go">Go</button></div><p>tail</p>`);
assert.throws(() => X.setText(S, div, "x"), /別の要素/);
assert.equal(X.setText(`<p>\n  Hello {n}\n</p>`, 0, "Bye").html, `<p>\n  Bye\n</p>`, "the spaces around the words stay");
assert.equal(X.attr(S, btn, "data-intent"), "go");
assert.equal(X.setAttr(S, btn, "data-intent", "送信する").html, S.replace(`data-intent="go"`, `data-intent="送信する"`));
assert.equal(X.setAttr(S, pp, "class", null).html, S.replace(`<p class="p">`, `<p>`));
assert.equal(X.setAttr(S, h1, "title", `a"b`).html, S.replace("<h1>", `<h1 title="a&quot;b">`));
let st = X.setStyle(S, div, { width: "320px" }).html;
assert.ok(st.startsWith(`<div style="width:320px" id="a">`), st.slice(0, 40));
st = X.setStyle(st, div, { height: "40px" }).html;
assert.ok(st.startsWith(`<div style="width:320px;height:40px" id="a">`), st.slice(0, 50));
st = X.setStyle(st, div, { width: null }).html;
assert.ok(st.startsWith(`<div style="height:40px" id="a">`), st.slice(0, 40));
assert.equal(X.insert(S, btn, "after", "<hr>").html, S.replace("Go</button>", "Go</button><hr>"));
assert.equal(X.insert(S, null, "after", "<p>x</p>").html, S + "<p>x</p>");
assert.throws(() => X.insert(S, p("<p>tail") + 1, "after", "<hr>"), /置く場所/);
assert.throws(() => X.remove(S, 3), /もうありません/);
assert.equal(X.short("a\n   b " + "x".repeat(300), 10), "a b xxxxx…");
console.log("edit-scan: ok");
