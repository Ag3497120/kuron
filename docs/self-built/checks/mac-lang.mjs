// Check: kuron for Mac's own words (menus, messages, dialogs) follow the page's language. desktop/mac/main.swift
// type-checks; AppDelegate has L(ja, en), which picks by the language kept in the defaults as "lang" (the page sends it
// with setLang) or else the system's; the setLang message keeps it and rebuilds the menus; the window gives the kept
// language back to the page before it runs (the page's own storage does not outlive the app); and in the part named by
// the argument, every Japanese text is the first argument of an L(…) whose second argument is English.
//   node mac-lang.mjs helper | setlang | keep | menus | all   (each part includes the ones before it)
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { arch } from "node:os";
import { fileURLToPath } from "node:url";

const file = fileURLToPath(new URL("../../desktop/mac/main.swift", import.meta.url));
const src = readFileSync(file, "utf8");
const PARTS = ["helper", "setlang", "keep", "menus", "all"];
const upTo = PARTS.indexOf(process.argv[2] || "all");
assert.ok(upTo >= 0, "part: " + PARTS.join(" | "));
const has = (part) => PARTS.indexOf(part) <= upTo;
try {
  execFileSync("swiftc", ["-typecheck", "-target", (arch() === "arm64" ? "arm64" : "x86_64") + "-apple-macos13", file], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
} catch (e) {
  assert.fail("main.swift does not type-check:\n" + String(e.stderr || e.message).split("\n").slice(0, 30).join("\n"));
}
assert.ok(/func L\(_ ja: String, _ en: String\) -> String \{/.test(src), "AppDelegate has func L(_ ja: String, _ en: String) -> String");
assert.ok(/defaults\.string\(forKey: "lang"\)/.test(src), 'L reads the language kept in the defaults as "lang"');
assert.ok(/Locale\.preferredLanguages/.test(src), "without a kept language, L follows the system's");

if (has("setlang")) {
  const at = src.indexOf('case "setLang":');
  assert.ok(at > 0, 'the page\'s messages include case "setLang":');
  const rest = src.slice(at + 'case "setLang":'.length);
  const body = rest.slice(0, rest.search(/\n\s*(case |default:)/));
  for (const s of ['body["lang"]', 'forKey: "lang"', "buildMenu()", "reply(id"]) assert.ok(body.includes(s), "setLang uses " + s + ", but it reads:" + body);
}

if (has("keep")) {
  const at = src.indexOf("func buildWindow()");
  const win = src.slice(at, src.indexOf("\n    }\n", at));
  for (const s of ["addUserScript(WKUserScript(", "injectionTime: .atDocumentStart", "localStorage.setItem('kuron.lang'", 'defaults.string(forKey: "lang")']) assert.ok(win.includes(s), "buildWindow gives the kept language back to the page (" + s + ")");
}

if (has("menus")) {
  // The menus are built again when the language changes, and AppKit throws (the app quits) when a menu that is still
  // another menu's submenu is set as a submenu: the recent-folders menu lets go of its old parent first.
  const build = src.slice(src.indexOf("func buildMenu()"), src.indexOf("NSApp.mainMenu = main"));
  const detach = build.indexOf("recentMenu.supermenu?.items.first(where: { $0.submenu === recentMenu })?.submenu = nil");
  const attach = build.indexOf("recent.submenu = recentMenu");
  assert.ok(attach > 0, "buildMenu sets recent.submenu = recentMenu");
  assert.ok(detach > 0 && detach < attach, "before recent.submenu = recentMenu, buildMenu takes recentMenu off its old parent (recentMenu.supermenu?.items.first(where: { $0.submenu === recentMenu })?.submenu = nil)");
  const japanese = /[぀-ヿ㐀-鿿]/;
  const all = PARTS[upTo] === "all";
  const region = all ? src : src.slice(src.indexOf("func buildMenu()"), src.indexOf("NSApp.mainMenu = main"));
  assert.ok(region.length > 100, "the menus are found (func buildMenu() … NSApp.mainMenu = main)");
  const wrapped = new Map();
  for (const m of region.matchAll(/L\("((?:[^"\\]|\\.)*)", "((?:[^"\\]|\\.)*)"\)/g)) wrapped.set(m.index + 2, m[2]);
  const bare = [];
  for (const m of region.matchAll(/"((?:[^"\\]|\\.)*)"/g)) {
    if (!japanese.test(m[1])) continue;
    const en = wrapped.get(m.index);
    if (en === undefined) bare.push(m[0]);
    else if (!en.trim() || japanese.test(en)) bare.push(m[0] + " (its English: " + JSON.stringify(en) + ")");
  }
  assert.ok(bare.length === 0, "every Japanese text in " + (all ? "main.swift" : "the menus") + ' is L("…", "English"); not yet: ' + bare.join(", "));
}
console.log("mac-lang " + PARTS[upTo] + ": ok");
