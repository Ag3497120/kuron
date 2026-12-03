# kuron's local jobs

The designer (Opus 5.5) wrote these 13 jobs and the local model (inkling-2-mini on Ollama, on a MacBook Pro
with an M1 Max and 64 GB) wrote the code, one job at a time. A change was kept only when the job's check passed.
11 passed and 2 stopped. The local model read 110,927 tokens and wrote 49,177.

Times are from the moment both sides got the request. Under each job: what happened to it, and its ticket as the
designer wrote it.

| # | Created | Job | Check | Result | Local tokens (read / written) |
|---|---|---|---|---|---|
| 1 | 11:46 | Create js/store.js (keeps storage, SVG from pen strokes, share links) and js/clean.js (clean a paper photo to pure white with dark ink) for the "My Surname" app: classic browser scripts that also load with require() in Node. | own | passed, attempt 2 | 15,732 / 10,773 |
| 2 | 12:04 | Create js/pen.js: the Apple Pencil writing box for "My Surname" — a canvas that records strokes with pointer events, with weight, undo and clear. Classic browser script that can also be required in Node without a DOM. | own | passed, attempt 1 | 2,061 / 2,342 |
| 3 | 12:35 | Create index.html and styles.css for "My Surname": the static markup and look of all tabs (Write, Import from paper, Side by side), the large view, the shared-link view and the toast, matching the approved stage pages. No logic yet. | own | passed, attempt 1 | 11,111 / 6,099 |
| 4 | 12:58 | Create js/ui.js: shared helpers for "My Surname" (state and storage, toast, writing art, copy share link, save as image, tab switching) as globalThis.MyUI, and load it from index.html before js/app.js. The rest of app.js comes in later jobs. | page | passed, attempt 2 | 36,410 / 15,707 |
| 5 | 39:06 | Create js/app.js for "My Surname": tabs, the Write tab (pen, weights, grid, undo, start over, keep) and the Import from paper tab (choose photo, clean, darkness slider, original/cleaned, keep), using MyStore, MyClean, MyPen and MyUI. | page | passed, attempt 1 | 18,144 / 3,375 |
| 6 | 39:16 | Create js/side.js for "My Surname": the Side by side list (cards, newest/oldest, empty state), the large view (copy share link, save as image, delete), and the shared-link view; load it from index.html after js/app.js. | page | stopped, attempt 1 | 0 / 0 |
| 7 | 53:40 | Polish "My Surname": the write "Kept" notice names Side by side, ink-dark grid switch, deeper hanko vermilion, a calm dashed photo-pick box, and plain "Undo" text. | page | passed, attempt 1 | 4,983 / 2,763 |
| 8 | 53:41 | "My Surname": the "Kept" notice after keeping a photo names Side by side. | page | stopped, attempt 1 | 0 / 0 |
| 9 | 58:20 | Create js/side.js for "My Surname" (the Side by side cards are missing: nothing renders them): cards, newest/oldest, empty state, large view (copy share link, save as image, delete) and the shared-link view; load it after js/app.js. | page | passed, attempt 1 | 14,228 / 3,264 |
| 10 | 58:22 | "My Surname": make the writing box, the Age and Note boxes, the cards and the large view pure white instead of yellowish cream, so the ink stands out. | page | passed, attempt 1 | 2,427 / 1,825 |
| 11 | 58:49 | "My Surname": make Thin clearly finer and Thick clearly bolder than Medium. | own | passed, attempt 1 | 1,849 / 586 |
| 12 | 1:07:37 | "My Surname": a writing kept without an age shows the month and year, like "December 2026". | own | passed, attempt 1 | 1,093 / 259 |
| 13 | 1:07:41 | "My Surname": chosen tab/segment buttons pure white, the card age in the plain sans font and closer to the Share button, and cards that clearly look tappable. | page | passed, attempt 1 | 2,889 / 2,184 |

## 1. Create js/store.js (keeps storage, SVG from pen strokes, share links) and js/clean.js (clean a paper photo to pure white with dark ink) for the "My Surname" app: classic browser scripts that also load with require() in Node.

- 11:46 created
- 11:46 writing, attempt 1
- 16:36 checking, attempt 1
- 16:36 check-failed, attempt 1
- 16:36 writing, attempt 2
- 20:30 checking, attempt 2
- 20:30 passed

<details><summary>Ticket</summary>

- Writes: js/store.js, js/clean.js
- Tests: tests/store.test.js, tests/clean.test.js
- Check: own

Revision 1: Create js/store.js (keeps storage, SVG from pen strokes, share links) and js/clean.js (clean a paper photo to pure white with dark ink) for the "My Surname" app: classic browser scripts that also load with require() in Node.

```text
Both files: plain ES2019, no imports. Each file builds one object and does `globalThis.MyStore = api` (store.js) / `globalThis.MyClean = api` (clean.js) and `if (typeof module !== 'undefined' && module.exports) module.exports = api`.
store.js API:
weightWidth(name): 'thin'->3, 'medium'->6, 'thick'->10; anything else ->6.
strokesToPath(pts): pts is [[x,y],...]. 1 point -> `M x y L x+0.01 y` (do not round that one value). 2 points -> `M x0 y0 L x1 y1`. More -> M first point, then a quadratic Q through each middle point to the midpoint of it and the next point, ending with L to the last point. Other numbers rounded to 1 decimal, printed without trailing zeros.
strokesToSvg(strokes): strokes is [{w, pts}]. Returns `<svg xmlns="http://www.w3.org/2000/svg" viewBox="X Y W H">` with one `<path d=".." fill="none" stroke="#1b1b1b" stroke-width="w" stroke-linecap="round" stroke-linejoin="round"/>` per stroke, then `</svg>`. viewBox is the bounding box of all points padded by pad = 24 + the largest w on every side (X=minX-pad, Y=minY-pad, W=maxX-minX+2*pad, H=maxY-minY+2*pad), rounded to 1 decimal. Empty strokes -> viewBox "0 0 300 120" and no paths.
KEY = 'mySurname.keeps'. loadKeeps(storage) returns the parsed array; missing, invalid JSON or non-array -> []. saveKeeps(storage, keeps) writes JSON. storage defaults to globalThis.localStorage when omitted.
A keep is {id, kind:'pen'|'paper', strokes?:[{w,pts}], image?:dataURL string, age:string, note:string, label:'Handwritten'|'From paper', createdAt:number ms}.
newId(): unique string (time base36 + random).
sortKeeps(keeps, order): returns a new array; 'oldest' -> createdAt ascending, else createdAt descending; ties by id ascending. Never mutate the input.
formatDate(ms): toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric'}) e.g. "Dec 3, 2026".
displayAge(keep): trimmed keep.age, or formatDate(keep.createdAt) when empty.
encodeShare(keep): JSON {v:1,k:kind,s:strokes with every coordinate rounded to 1 decimal (omit when no strokes),i:image (omit when none),a:age,n:note,l:label,t:createdAt} -> UTF-8 bytes (TextEncoder) -> base64url (btoa, '+'->'-', '/'->'_', strip '=').
decodeShare(str): inverse, returning {id:'shared', kind, strokes, image, age, note, label, createdAt}; any failure (empty, bad base64, bad JSON, v !== 1, neither strokes nor image) -> null. Never throws.
shareUrl(href, keep): href without its '#...' part + '#s=' + encodeShare(keep).
readShareFromHash(hash): if hash starts with '#s=' return decodeShare of the rest, else null.
clean.js API:
cleanImage(data, width, height, level): data is RGBA Uint8ClampedArray; level 0..100 (clamp). Returns {data: new Uint8ClampedArray RGBA, width, height, inkCount, bbox:{x0,y0,x1,y1}|null}.
lum = 0.299r+0.587g+0.114b. Background: blocks of 32x32 (last ones may be smaller), each block's maximum lum; bg at a pixel = bilinear interpolation between block centres (clamped at the borders). darkness d = clamp(1 - lum / max(bg,1), 0, 1).
thr = 0.40 - 0.30*(level/100); span = 0.25*(1 - level/100) + 0.05. If d < thr the output is pure white 255,255,255; else alpha = min(1,(d-thr)/span) and grey = round(255 - alpha*(255-27)) in r,g,b. Output alpha channel always 255.
inkCount = number of non-white output pixels; bbox = their inclusive bounding box, null when none.
cropRect(bbox, width, height, marginFrac=0.04): bbox grown by round(marginFrac*max(width,height)) on each side, clamped to the image -> {x, y, w, h} (w = x1-x+1).
```

</details>

## 2. Create js/pen.js: the Apple Pencil writing box for "My Surname" — a canvas that records strokes with pointer events, with weight, undo and clear. Classic browser script that can also be required in Node without a DOM.

- 12:04 created
- 20:31 writing, attempt 1
- 22:26 checking, attempt 1
- 22:26 passed

<details><summary>Ticket</summary>

- Writes: js/pen.js
- Tests: tests/pen.test.js
- Check: own

Revision 1: Create js/pen.js: the Apple Pencil writing box for "My Surname" — a canvas that records strokes with pointer events, with weight, undo and clear. Classic browser script that can also be required in Node without a DOM.

```text
Plain ES2019, no imports. Sets `globalThis.MyPen = { createPen }` and `if (typeof module !== 'undefined' && module.exports) module.exports = { createPen }`. Loading the file must not touch document or window.
createPen(canvas, opts): opts = {onChange(strokes), widthFor(weightName)}; widthFor defaults to thin 3, medium 6, thick 10. Returns {setWeight(name), getWeight(), undo(), clear(), getStrokes(), isEmpty(), resize()}.
A stroke is {w, pts:[[x,y],...]} with x,y in CSS pixels relative to the canvas's top-left (from getBoundingClientRect), rounded to 1 decimal; w is the width of the weight chosen when the stroke started. Default weight 'medium'.
Set canvas.style.touchAction = 'none'. Listen to pointerdown / pointermove / pointerup / pointercancel / pointerleave on the canvas. pointerdown: preventDefault, setPointerCapture (wrapped in try), start a stroke. pointermove only while that pointer's stroke is active; use getCoalescedEvents() when available; skip a point closer than 0.75px to the previous one. pointerup / cancel / leave end the stroke and call onChange(getStrokes()).
Palm rejection: once a pointer with pointerType 'pen' has been seen, ignore pointers of type 'touch'. Mouse always works.
Drawing: canvas backing size = CSS size * devicePixelRatio (resize() does this and redraws; call it at creation and on window resize). Redraw every stroke with lineCap/lineJoin round, colour #1b1b1b, width w, smoothing with quadraticCurveTo through midpoints; a 1-point stroke draws a dot of diameter w. While drawing, extend the current stroke incrementally (redrawing everything each move is also fine).
undo() removes the last stroke, redraws, calls onChange. clear() removes all, redraws, calls onChange. getStrokes() returns a deep copy. isEmpty() true when no strokes.
```

</details>

## 3. Create index.html and styles.css for "My Surname": the static markup and look of all tabs (Write, Import from paper, Side by side), the large view, the shared-link view and the toast, matching the approved stage pages. No logic yet.

- 12:35 created
- 22:26 writing, attempt 1
- 28:27 checking, attempt 1
- 28:27 passed

<details><summary>Ticket</summary>

- Writes: index.html, styles.css
- Reads: .kuron/stage/page-head.html, .kuron/stage/page-writeTools.html, .kuron/stage/page-writeForm.html, .kuron/stage/page-importView.html, .kuron/stage/page-sideBySide.html, .kuron/stage/page-sharedView.html
- Tests: tests/index.test.js
- Check: own

Revision 1: Create index.html and styles.css for "My Surname": the static markup and look of all tabs (Write, Import from paper, Side by side), the large view, the shared-link view and the toast, matching the approved stage pages. No logic yet.

```text
No external anything: no CDN, fonts, http(s) URLs. index.html: <!doctype html>, lang en, meta charset utf-8, meta viewport width=device-width,initial-scale=1,viewport-fit=cover, title "My Surname", <link rel="stylesheet" href="styles.css">, then at the end of body classic scripts in this order: js/store.js, js/clean.js, js/pen.js, js/app.js (no type=module, no defer needed).
Look: copy colours, fonts, radii and shadows from the stage pages (cream #f4efe6 page, #fffdf8 paper cards, text #2a2622, serif "Hiragino Mincho ProN",Georgia,serif for title and ages, vermilion #d0452f for .keep). Layout for iPad portrait: content max-width 820px centred, padding 26px 28px.
Exact DOM contract (app.js depends on these ids/classes):
header.top: h1 "My Surname"; p.sub "The writing you do most in life, kept as it is and compared over time".
nav.tabs#tabs: one pale cream rounded strip (background #ece4d6, radius 14px, padding 4px, three equal flex buttons). button.tab[data-tab="write"] "Write", [data-tab="import"] "Import from paper", [data-tab="side"] "Side by side (<span id="count">0</span>)". The selected tab has class "active": white (#fffdf8) background, font-weight 600, small shadow; others transparent, colour #5e554b.
main#main contains three section.panel: #tab-write, #tab-import (hidden attr), #tab-side (hidden attr).
#tab-write: div.toolbar with div.seg#weights (three button[data-weight="thin|medium|thick"] "Thin","Medium","Thick"; "medium" has class active; look of the stage .seg: pale strip, chosen one white and bolder), a divider, button#grid-toggle.gridbtn aria-pressed="true" containing "Grid" and span.sw>i (dashed border button with a little on/off switch, switch green-grey #8a9a6a and knob right when aria-pressed=true), a flex spacer, button#undo.chip "↶ Undo", button#start-over.chip "Start over".
Then div#pad.pad.grid-on: wide white writing box, width 100%, height 340px, background #fffdf8, border 1px solid #e5dccd, radius 16px, position relative, overflow hidden. Inside: div#pad-guide.guide (absolute inset 18px; dashed 1.5px border rgba(160,140,110,.35), radius 10px; a dashed horizontal centre line and a dashed vertical centre line via ::before/::after; pointer-events none; shown only when #pad has class grid-on); div#pad-prompt.prompt "Write your surname here" (absolute centre, font-size 26px, colour rgba(120,105,90,.35), serif, pointer-events none; hidden when #pad has class has-ink); canvas#pad-canvas (absolute inset 0, width 100%, height 100%, touch-action none). No Clear button anywhere.
Then label "Age or time" + input#write-age placeholder "e.g. Age 34"; label "Note (optional)" + input#write-note placeholder "e.g. I tend to make the second stroke a bit long"; button#keep-write.keep "Keep this writing".
#tab-import: div#pick.paper.pick (centred, padding 28px): button#choose-photo.dark "Choose a photo" (dark #2a2622, cream text, radius 12px), p.hint "Pick a photo of your surname written on paper." + "The paper turns pure white and only your ink stays.", input#file type=file accept="image/*" hidden. Then div#import-result hidden: div.seg with button#show-cleaned.active "Cleaned" and button#show-original "Original photo"; div#preview.paper.preview (white background, height 300px, display flex centre) holding canvas#preview-canvas (max-width/max-height 100%); label "Ink darkness · <span id="ink-value">55</span>"; input#ink type=range min 0 max 100 value 55 (accent vermilion); row with "Lighter" left and "Darker" right (12px, #988c7e); label "Age or time" + input#import-age placeholder "e.g. Age 34"; label "Note (optional)" + input#import-note placeholder "e.g. I tend to make the second stroke a bit long"; button#keep-import.keep "Keep this writing".
#tab-side: div#side-head (flex, space-between): span#total "0 in total"; div.seg with button#order-newest.active "Newest first" and button#order-oldest "Oldest first". div#cards.cards (2-column grid gap 16px). CSS for cards app.js will render: .card (paper, padding 12px, pointer); .card .art (height 130px, #fffdf8, border 1px #efe6d6, radius 10px; svg and img inside fill it with object-fit contain); .row1 (flex space-between, margin-top 8px); .age (serif 22px); .tag (11px, #8a6a45 on #f1e6d3, radius 6px, padding 3px 8px); .note (13px #6b6157, min-height 18px); .share (small bordered button). div#empty.paper.empty hidden (centred, padding 40px 24px): serif 22px "Nothing kept yet", text "Write your surname the way you always do, or bring in one you wrote on paper. It will wait here to be compared, years from now.", button#empty-write.dark "Try writing", button#empty-import.light "Import from paper".
div#detail.modal hidden (fixed overlay rgba(42,38,34,.45), padding 60px 28px): div.sheet (cream, radius 18px, padding 22px, max-width 760px centred): row with span#detail-label.tag and button#detail-close.chip "Close"; div#detail-art.big (height 340px, #fffdf8); div#detail-age.age (28px); div#detail-note.note (15px); div#detail-when (12px #988c7e); div.acts with button#detail-copy.dark "Copy share link", button#detail-save.light "Save as image", button#detail-delete.light.del "Delete this writing" (colour #b0533c).
section#shared hidden: cream page, a white (#ffffff) card radius 18px padding 28px centred text: div.kicker "Shared surname writing" (vermilion #d0452f, 15px, 600, letter-spacing .06em); div#shared-art (height 360px); row: span#shared-age (serif 32px) + span#shared-label.tag; div#shared-note (16px #6b6157); div.acts with button#shared-write.keep "Write my own surname" and button#shared-save.light "Save as image" side by side (flex 1 each). Under the card: p "The writing you do most in life, kept as it is and compared over time" (14px #988c7e, centred).
div#toast.toast (fixed bottom centre, dark pill, hidden until class show).
[hidden]{display:none !important}. All buttons: font inherit, no default grey look, min height 44px for touch.
```

</details>

## 4. Create js/ui.js: shared helpers for "My Surname" (state and storage, toast, writing art, copy share link, save as image, tab switching) as globalThis.MyUI, and load it from index.html before js/app.js. The rest of app.js comes in later jobs.

- 12:58 created
- 28:28 writing, attempt 1
- 38:15 needs-cloud: the local model's reply reached its output limit (8192 tokens) before it was complete; split the job into smaller ones (one file and about 300 lines of new code each) or give smaller regions
- 38:52 revised: Split: this job now only makes js/ui.js. app.js (write + import) and js/side.js come in new jobs.
- 38:52 writing, attempt 1
- 42:36 unusable, attempt 1: no content was given for index.html
- 42:36 writing, attempt 2
- 46:00 checking, attempt 2
- 46:47 passed

<details><summary>Ticket</summary>

- Writes: js/ui.js, index.html
- Reads: js/store.js, index.html
- Tests: tests/ui.test.js
- Check: page

Revision 1 (replaced): Create js/app.js: wire the "My Surname" page (index.html) to MyStore, MyClean and MyPen: tabs, writing and keeping, importing and cleaning a paper photo, Side by side with large view, share links, save as image, delete, and the shared-link view.

```text
Classic script, wrapped in an IIFE, runs at the end of body; uses globals MyStore, MyClean, MyPen (from js/store.js, js/clean.js, js/pen.js — read them) and the ids in index.html (read it). Must never throw on load, including when localStorage is unavailable (wrap storage access in try; fall back to an in-memory object with getItem/setItem).
State: keeps = MyStore.loadKeeps(storage); order from localStorage 'mySurname.order' ('newest' default); save both on every change. #count and #total show keeps.length ("N in total").
Tabs: clicking .tab[data-tab] shows #tab-<name>, hides the other panels, sets class active on that tab only. After showing write, call pen.resize(). #empty-write / #empty-import switch to write / import.
Write: pen = MyPen.createPen(#pad-canvas, {widthFor: MyStore.weightWidth, onChange}). onChange toggles class has-ink on #pad when strokes exist. #weights buttons call pen.setWeight(data-weight) and move class active. #grid-toggle flips class grid-on on #pad and its aria-pressed. #undo -> pen.undo(); #start-over -> pen.clear().
#keep-write: if pen.isEmpty() toast "Write your surname first" and stop. Else push {id:newId(), kind:'pen', strokes:pen.getStrokes(), age:#write-age.value.trim(), note:#write-note.value.trim(), label:'Handwritten', createdAt:Date.now()}, save, pen.clear(), empty both fields, re-render, toast "Kept". Stay on Write.
Import: #choose-photo clicks #file. On change: read the file with FileReader as data URL, load into an Image; on error toast "Couldn't open that photo". Draw it into an offscreen canvas scaled so the long side is at most 1600px; keep its ImageData as the original. Then run MyClean.cleanImage(original.data, w, h, inkLevel) and put the result into #preview-canvas (canvas width/height = image size). Show #import-result, show-cleaned active. If inkCount is 0 toast "Couldn't find writing — try a closer photo in even light" (still show the result). Reset #file.value so the same photo can be chosen again.
#ink input event: update #ink-value text and re-run the cleaning (coalesce with requestAnimationFrame). #show-original draws the original ImageData into #preview-canvas; #show-cleaned draws the cleaned one; move class active.
#keep-import: if no cleaned result or inkCount 0, toast "Choose a photo with your writing first". Else crop the cleaned image with MyClean.cropRect(bbox,w,h), scale it so its width is at most 1000px, export as PNG data URL, push {kind:'paper', image, age:#import-age, note:#import-note, label:'From paper', createdAt:Date.now(), id}, save, hide #import-result, clear fields and the result, re-render, toast "Kept".
Side by side render: MyStore.sortKeeps(keeps, order); #empty shown and #side-head and #cards hidden when there are no keeps. Each card (build with createElement / textContent, never innerHTML with user text): div.card.paper > div.art (pen: innerHTML = MyStore.strokesToSvg(strokes), which is safe; paper: img src=image alt="") , div.row1 > span.age (MyStore.displayAge) + span.tag (label), div.note (note), button.share "Share". Clicking the card opens the large view; clicking Share copies the share link for that keep without opening (stopPropagation).
#order-newest / #order-oldest set order, move class active, re-render.
Large view: fill #detail-label, #detail-art (same art as a card), #detail-age, #detail-note, #detail-when ("Kept " + MyStore.formatDate(createdAt)), unhide #detail. #detail-close and a click on the dark backdrop (the #detail element itself) close it. Reset the delete button each time it opens.
#detail-delete: first press changes its text to "Tap again to delete"; a second press within 4 seconds removes the keep, saves, closes the view, re-renders, toast "Deleted". Otherwise it goes back to "Delete this writing". Never use confirm/alert/prompt.
Copy share link: url = MyStore.shareUrl(location.href, keep). Try navigator.clipboard.writeText; on failure fall back to a temporary textarea + document.execCommand('copy'); toast "Share link copied" on success, else toast "Couldn't copy — here is the link" and put the url in a readonly input inside the toast for 8 s.
Save as image(keep): canvas 1200x900, fill #f4efe6; white rounded card from (60,60) to (1140,840); draw the writing contained in the box (110,110)-(1090,560) keeping aspect ratio: pen keeps via an Image whose src is 'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg), paper keeps via their image. Below: age centred in 64px serif ("Hiragino Mincho ProN", Georgia, serif) #2a2622 at y 660; label 24px #8a6a45 at y 715; note 28px #6b6157 at y 770 (cut to fit with "…"). Then canvas.toBlob png -> File named "my-surname-<age or date, spaces to ->.png". If navigator.canShare && navigator.canShare({files:[file]}) use navigator.share({files:[file]}) (ignore AbortError); else download via a temporary <a download> with an object URL, toast "Image saved".
Shared view: at load and on hashchange, k = MyStore.readShareFromHash(location.hash). If k: hide header.top, #tabs, #main and #detail, unhide #shared, fill #shared-art (same art), #shared-age (displayAge), #shared-label, #shared-note. #shared-save saves that image. #shared-write: history.replaceState removing the hash (fallback location.hash=''), hide #shared, show the app on the Write tab. A bad '#s=' link: show the normal app and toast "This link couldn't be opened".
Toast: #toast text, add class show, remove after 2.2 s.
```

Revision 2: Create js/ui.js: shared helpers for "My Surname" (state and storage, toast, writing art, copy share link, save as image, tab switching) as globalThis.MyUI, and load it from index.html before js/app.js. The rest of app.js comes in later jobs.

```text
Classic script in an IIFE, no imports. Uses globalThis.MyStore (js/store.js, loaded before). Exposes globalThis.MyUI = api and `if (typeof module !== 'undefined' && module.exports) module.exports = api`. Loading must not touch document or window (Node test loads it with no DOM); only functions touch the DOM.
storage: globalThis.localStorage if getItem/setItem work (test inside try, also catch getters that throw); otherwise an in-memory object {getItem,setItem}. Expose as api.storage.
api.state = {keeps: MyStore.loadKeeps(storage), order: storage 'mySurname.order' === 'oldest' ? 'oldest' : 'newest'}.
api.save(): MyStore.saveKeeps(storage, state.keeps) and store order (try/catch; on a quota error toast "Couldn't save — storage is full").
api.onChange(fn) registers listeners; api.changed(): save(), then if document exists set #count and #total ("N in total") text, then call every listener.
api.toast(text, url?): #toast textContent = text; if url given, append a readonly input with that value (select it on focus) and keep it 8 s; else 2.2 s; class show added then removed.
api.showTab(name) ('write'|'import'|'side'): unhide #tab-<name>, hide the other two section.panel, class active only on .tab[data-tab=name]; then document.dispatchEvent(new CustomEvent('ms:tab',{detail:name})).
api.artFor(keep): returns a new div.art-inner; pen keeps: innerHTML = MyStore.strokesToSvg(keep.strokes); paper keeps: an img with src = keep.image, alt "".
api.copyShareLink(keep): url = MyStore.shareUrl(location.href, keep). Try navigator.clipboard.writeText(url); on rejection or absence use a temporary textarea + document.execCommand('copy'). Success -> toast "Share link copied"; failure -> toast("Couldn't copy — here is the link", url). Returns a Promise; never rejects.
api.saveImage(keep): canvas 1200x900 filled #f4efe6; white rounded card (radius 28) from (60,60) to (1140,840); draw the writing contained in box (110,110)-(1090,560) keeping aspect ratio, centred: pen keeps via an Image with src 'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg) (give the svg width/height attributes from its viewBox so it draws at a size), paper keeps via keep.image. Text centred: displayAge in 64px "Hiragino Mincho ProN", Georgia, serif #2a2622 at y 660; label 24px sans #8a6a45 at y 715; note 28px sans #6b6157 at y 770, shortened with "…" to fit 980px. canvas.toBlob png -> File "my-surname-" + displayAge with spaces/slashes -> '-' + ".png". If navigator.canShare && navigator.canShare({files:[file]}) -> navigator.share({files:[file]}) (ignore AbortError, no toast); else download with a temporary <a download> and object URL, toast "Image saved". Image load error -> toast "Couldn't make the image". Returns a Promise; never rejects.
index.html: add `<script src="js/ui.js"></script>` right before the js/app.js script tag; change nothing else.
```

</details>

## 5. Create js/app.js for "My Surname": tabs, the Write tab (pen, weights, grid, undo, start over, keep) and the Import from paper tab (choose photo, clean, darkness slider, original/cleaned, keep), using MyStore, MyClean, MyPen and MyUI.

- 39:06 created
- 46:47 writing, attempt 1
- 51:18 checking, attempt 1
- 52:06 passed

<details><summary>Ticket</summary>

- Writes: js/app.js
- Reads: index.html, js/store.js, js/clean.js, js/pen.js, js/ui.js, .kuron/stage/page-writeTools.html, .kuron/stage/page-importView.html
- Check: page

Revision 1: Create js/app.js for "My Surname": tabs, the Write tab (pen, weights, grid, undo, start over, keep) and the Import from paper tab (choose photo, clean, darkness slider, original/cleaned, keep), using MyStore, MyClean, MyPen and MyUI.

```text
Classic script in an IIFE; runs at the end of body after js/store.js, js/clean.js, js/pen.js, js/ui.js (read them; use MyUI.state, MyUI.changed, MyUI.toast, MyUI.showTab). Never throws on load.
Tabs: clicking any .tab[data-tab] calls MyUI.showTab(name). #empty-write -> showTab('write'), #empty-import -> showTab('import'). Listen to document 'ms:tab'; when detail is 'write' call pen.resize() (after a requestAnimationFrame).
On load call MyUI.changed() once so the count is right.
Write: pen = MyPen.createPen(#pad-canvas, {widthFor: MyStore.weightWidth, onChange: s => #pad.classList.toggle('has-ink', s.length > 0)}). #weights buttons: pen.setWeight(button.dataset.weight) and move class active to that button. #grid-toggle: toggle class grid-on on #pad and set aria-pressed to match. #undo -> pen.undo(); #start-over -> pen.clear().
#keep-write: if pen.isEmpty() -> MyUI.toast("Write your surname first") and stop. Else push to MyUI.state.keeps {id: MyStore.newId(), kind:'pen', strokes: pen.getStrokes(), age: #write-age.value.trim(), note: #write-note.value.trim(), label:'Handwritten', createdAt: Date.now()}, call MyUI.changed(), pen.clear(), empty both fields, MyUI.toast("Kept"). Stay on Write.
Import: #choose-photo clicks #file. On #file change: take files[0] (none -> stop), read with FileReader.readAsDataURL, load into an Image; any error -> toast "Couldn't open that photo". Draw into an offscreen canvas scaled so the long side is at most 1600px; keep original = getImageData. Then clean(): result = MyClean.cleanImage(original.data, w, h, Number(#ink.value)); keep result; draw the current view into #preview-canvas (set its width/height to w,h; putImageData of a new ImageData(result.data, w, h) or the original). Unhide #import-result, view = cleaned, class active on #show-cleaned. If result.inkCount is 0 toast "Couldn't find writing — try a closer photo in even light". Finally set #file.value = '' so the same photo can be chosen again.
#ink 'input': #ink-value text = value; re-run clean() at most once per animation frame (requestAnimationFrame flag). The view stays as chosen.
#show-original / #show-cleaned: set view, redraw #preview-canvas, move class active between them.
#keep-import: if there is no result or result.inkCount is 0 -> toast "Choose a photo with your writing first". Else r = MyClean.cropRect(result.bbox, w, h); copy that rect of the cleaned image to a canvas scaled so the width is at most 1000px (keep aspect, fill white first); image = toDataURL('image/png'); push {id: MyStore.newId(), kind:'paper', image, age: #import-age.value.trim(), note: #import-note.value.trim(), label:'From paper', createdAt: Date.now()}; MyUI.changed(); hide #import-result; clear both fields, original and result; toast "Kept".
Keep it under 200 lines; Side by side, the large view and shared links are another file (js/side.js), not this one.
```

</details>

## 6. Create js/side.js for "My Surname": the Side by side list (cards, newest/oldest, empty state), the large view (copy share link, save as image, delete), and the shared-link view; load it from index.html after js/app.js.

- 39:16 created
- 52:08 stopped: a file this job owns was changed outside the job; nothing was written over it

<details><summary>Ticket</summary>

- Writes: js/side.js, index.html
- Reads: index.html, js/store.js, js/ui.js, .kuron/stage/page-sideBySide.html, .kuron/stage/page-sharedView.html
- Check: page

Revision 1: Create js/side.js for "My Surname": the Side by side list (cards, newest/oldest, empty state), the large view (copy share link, save as image, delete), and the shared-link view; load it from index.html after js/app.js.

```text
Classic script in an IIFE; loaded after js/app.js; uses MyStore and MyUI (read js/ui.js, js/store.js). Never throws on load.
render(): list = MyStore.sortKeeps(MyUI.state.keeps, MyUI.state.order). Empty -> unhide #empty, hide #side-head and #cards; else the reverse. Rebuild #cards with createElement/textContent only (never innerHTML with user text): div.card.paper > div.art (append MyUI.artFor(keep)), div.row1 > span.age (MyStore.displayAge(keep)) + span.tag (keep.label), div.note (keep.note), button.share "Share". Click on the card -> openDetail(keep); click on Share -> stopPropagation and MyUI.copyShareLink(keep). Set class active on #order-newest or #order-oldest to match the order. Register with MyUI.onChange(render) and call render() once at load.
#order-newest / #order-oldest: set MyUI.state.order to 'newest' / 'oldest', then MyUI.changed().
openDetail(keep): remember it; #detail-label = label; #detail-art emptied then MyUI.artFor(keep) appended; #detail-age = displayAge; #detail-note = note; #detail-when = "Kept " + MyStore.formatDate(keep.createdAt); reset #detail-delete text to "Delete this writing" and its armed state; unhide #detail. close: hide #detail. #detail-close closes; a click whose target is #detail itself (the backdrop) closes.
#detail-copy -> MyUI.copyShareLink(open keep); #detail-save -> MyUI.saveImage(open keep).
#detail-delete: first press sets text "Tap again to delete" and arms for 4 s (then reverts text). Second press while armed: remove that keep (by id) from MyUI.state.keeps, close, MyUI.changed(), MyUI.toast("Deleted"). No confirm/alert/prompt.
Shared view: route() at load and on 'hashchange'. If location.hash starts with '#s=': k = MyStore.readShareFromHash(location.hash). If k: hide header.top, #tabs, #main, #detail; unhide #shared; fill #shared-art (emptied, then MyUI.artFor(k)), #shared-age (displayAge), #shared-label (label), #shared-note (note). If null: clear the hash (history.replaceState(null,'',location.pathname+location.search) in try, else location.hash='') and MyUI.toast("This link couldn't be opened"). Without a share hash: unhide header.top, #tabs, #main; hide #shared.
#shared-save -> MyUI.saveImage(shared keep). #shared-write: clear the hash as above, hide #shared, unhide header.top, #tabs, #main, MyUI.showTab('write').
index.html: add `<script src="js/side.js"></script>` right after the js/app.js script tag; change nothing else.
```

</details>

## 7. Polish "My Surname": the write "Kept" notice names Side by side, ink-dark grid switch, deeper hanko vermilion, a calm dashed photo-pick box, and plain "Undo" text.

- 53:40 created
- 53:40 writing, attempt 1
- 55:58 checking, attempt 1
- 56:44 passed

<details><summary>Ticket</summary>

- Writes: js/app.js, styles.css, index.html
- Reads: .kuron/stage/page-importView.html
- Check: page

Revision 1: Polish "My Surname": the write "Kept" notice names Side by side, ink-dark grid switch, deeper hanko vermilion, a calm dashed photo-pick box, and plain "Undo" text.

```text
js/app.js lines 83-86: only the toast changes, to MyUI.toast('Kept in "Side by side"'); keep the other lines as they are.
styles.css (lines 24-77 given; keep every other rule exactly as it is): line 24, the on-state switch background becomes ink #2a2622 (knob stays white). Every #d0452f becomes the deeper, quieter hanko vermilion #b8342a; the .keep shadow becomes rgba(184,52,42,.22).
.pick (line 42) becomes a calm pale box: background #f8f3ea, border 2px dashed #cdbfa9, border-radius 16px, box-shadow none, padding 48px 28px, min-height 260px, box-sizing border-box, display flex, flex-direction column, align-items center, justify-content center, text-align center. .pick .hint gets max-width 420px. The Choose a photo button sits in the middle with the hint under it.
index.html (lines 30-45 given; keep the rest exactly): the Undo button text becomes plain "Undo" with no arrow or icon; the #pick div keeps id="pick" and class "pick" but drops class "paper".
```

</details>

## 8. "My Surname": the "Kept" notice after keeping a photo names Side by side.

- 53:41 created
- 56:44 stopped: a file this job owns was changed outside the job; nothing was written over it

<details><summary>Ticket</summary>

- Writes: js/app.js
- Check: page

Revision 1: "My Surname": the "Kept" notice after keeping a photo names Side by side.

```text
js/app.js lines 242-244: only the toast changes, to MyUI.toast('Kept in "Side by side"'); keep the other lines as they are.
```

</details>

## 9. Create js/side.js for "My Surname" (the Side by side cards are missing: nothing renders them): cards, newest/oldest, empty state, large view (copy share link, save as image, delete) and the shared-link view; load it after js/app.js.

- 58:20 created
- 58:20 writing, attempt 1
- 1:02:13 checking, attempt 1
- 1:03:00 passed

<details><summary>Ticket</summary>

- Writes: js/side.js, index.html
- Reads: index.html, js/store.js, js/ui.js, .kuron/stage/page-sideBySide.html, .kuron/stage/page-sharedView.html
- Check: page

Revision 1: Create js/side.js for "My Surname" (the Side by side cards are missing: nothing renders them): cards, newest/oldest, empty state, large view (copy share link, save as image, delete) and the shared-link view; load it after js/app.js.

```text
Classic script in an IIFE; loaded after js/app.js; uses MyStore and MyUI (read js/ui.js, js/store.js). Never throws on load.
render(): list = MyStore.sortKeeps(MyUI.state.keeps, MyUI.state.order). Empty -> unhide #empty, hide #side-head and #cards; else the reverse. Rebuild #cards with createElement/textContent only (never innerHTML with user text): div.card.paper > div.art (append MyUI.artFor(keep)), div.row1 > span.age (MyStore.displayAge(keep)) + span.tag (keep.label), div.note (keep.note), button.share "Share". Click on the card -> openDetail(keep); click on Share -> stopPropagation and MyUI.copyShareLink(keep). Set class active on #order-newest or #order-oldest to match the order. Register with MyUI.onChange(render), render again on document 'ms:tab' with detail 'side', and call render() once at load.
#order-newest / #order-oldest: set MyUI.state.order to 'newest' / 'oldest', then MyUI.changed().
openDetail(keep): remember it; #detail-label = label; #detail-art emptied then MyUI.artFor(keep) appended; #detail-age = displayAge; #detail-note = note; #detail-when = "Kept " + MyStore.formatDate(keep.createdAt); reset #detail-delete text to "Delete this writing" and its armed state; unhide #detail. close: hide #detail. #detail-close closes; a click whose target is #detail itself (the backdrop) closes.
#detail-copy -> MyUI.copyShareLink(open keep); #detail-save -> MyUI.saveImage(open keep).
#detail-delete: first press sets text "Tap again to delete" and arms for 4 s (then reverts text). Second press while armed: remove that keep (by id) from MyUI.state.keeps, close, MyUI.changed(), MyUI.toast("Deleted"). No confirm/alert/prompt.
Shared view: route() at load and on 'hashchange'. If location.hash starts with '#s=': k = MyStore.readShareFromHash(location.hash). If k: hide header.top, #tabs, #main, #detail; unhide #shared; fill #shared-art (emptied, then MyUI.artFor(k)), #shared-age (displayAge), #shared-label (label), #shared-note (note). If null: clear the hash (history.replaceState(null,'',location.pathname+location.search) in try, else location.hash='') and MyUI.toast("This link couldn't be opened"). Without a share hash: unhide header.top, #tabs, #main; hide #shared.
#shared-save -> MyUI.saveImage(shared keep). #shared-write: clear the hash as above, hide #shared, unhide header.top, #tabs, #main, MyUI.showTab('write').
index.html line 123: keep `<script src="js/app.js"></script>` and add `<script src="js/side.js"></script>` on the next line.
```

</details>

## 10. "My Surname": make the writing box, the Age and Note boxes, the cards and the large view pure white instead of yellowish cream, so the ink stands out.

- 58:22 created
- 1:03:01 writing, attempt 1
- 1:04:53 checking, attempt 1
- 1:05:39 passed

<details><summary>Ticket</summary>

- Writes: styles.css
- Check: page

Revision 1: "My Surname": make the writing box, the Age and Note boxes, the cards and the large view pure white instead of yellowish cream, so the ink stands out.

```text
styles.css lines 28-67 only. In .pad (line 28), input[type="text"] (line 38), .paper (line 41), .card .art (line 53) and .big (line 67), the background #fffdf8 becomes pure white #ffffff. Their borders become a neutral light grey #e6e1d9 (inputs keep a slightly stronger #d6cfc4). Keep the cream page background, the tabs, chips and the Share button as they are. Change nothing else.
```

</details>

## 11. "My Surname": make Thin clearly finer and Thick clearly bolder than Medium.

- 58:49 created
- 1:05:40 writing, attempt 1
- 1:06:20 checking, attempt 1
- 1:06:20 passed

<details><summary>Ticket</summary>

- Writes: js/store.js, js/pen.js, tests/store.test.js, tests/pen.test.js
- Tests: tests/weights.test.js
- Check: own

Revision 1: "My Surname": make Thin clearly finer and Thick clearly bolder than Medium.

```text
Stroke widths in CSS pixels become thin 2, medium 5, thick 12 (was 3, 6, 10). js/store.js lines 4-7 weightWidth: 'thin'->2, 'thick'->12, anything else ->5. js/pen.js line 4: DEFAULT_WIDTHS = { thin: 2, medium: 5, thick: 12 }. Update the old expectations to match: tests/store.test.js lines 8-10 expect 2, 5, 12; tests/pen.test.js line 35 expects 12 (thick) and line 48 expects 2 (thin). Change nothing else.
```

</details>

## 12. "My Surname": a writing kept without an age shows the month and year, like "December 2026".

- 1:07:37 created
- 1:07:37 writing, attempt 1
- 1:07:55 checking, attempt 1
- 1:07:55 passed

<details><summary>Ticket</summary>

- Writes: js/store.js, tests/store.test.js
- Tests: tests/age.test.js
- Check: own

Revision 1: "My Surname": a writing kept without an age shows the month and year, like "December 2026".

```text
js/store.js lines 116-126: keep formatDate as it is (the large view still says "Kept Dec 3, 2026"). displayAge(keep): trimmed age if any; otherwise new Date(createdAt).toLocaleDateString('en-US', {month:'long', year:'numeric'}) e.g. "December 2026"; '' when no createdAt. tests/store.test.js line 50: expect 'December 2026'. Change nothing else.
```

</details>

## 13. "My Surname": chosen tab/segment buttons pure white, the card age in the plain sans font and closer to the Share button, and cards that clearly look tappable.

- 1:07:41 created
- 1:07:57 writing, attempt 1
- 1:10:09 checking, attempt 1
- 1:10:56 passed

<details><summary>Ticket</summary>

- Writes: styles.css
- Check: page

Revision 1: "My Surname": chosen tab/segment buttons pure white, the card age in the plain sans font and closer to the Share button, and cards that clearly look tappable.

```text
styles.css lines 13-59 only; keep every other rule as it is.
Lines 13 and 19 (.tab.active and .seg button.active): background pure white #ffffff, shadow 0 1px 4px rgba(60,45,25,.18).
.age (line 56) on cards: the plain system sans (inherit, not serif), font-size 18px, font-weight 600, colour #2a2622. Add `#detail-age{font-family:"Hiragino Mincho ProN",Georgia,serif}` right after it so the large view keeps the serif age.
.note (line 58): margin 2px 0 6px, min-height 0 (an empty note takes no room), so Share sits close under the age. .share: min-height 36px, padding 6px 16px.
.card (line 52): add transition transform .12s, and `.card:active{transform:scale(.98)}` right after it so a tap visibly presses the card. Its Share button stays a separate button.
```

</details>
