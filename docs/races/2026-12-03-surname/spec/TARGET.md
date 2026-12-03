# "My Surname" Finished-App Specification

## 1. Concept and overall structure

A small, browser-only, single-page web app for "keeping, comparing and sharing how your own surname, the writing you do most in life, gets optimized in your own way as you grow older."

### Technical premises and scale
- Exactly 3 files: `index.html`, `style.css`, `app.js`. Keep the whole thing to 500-800 lines.
- No server, no external libraries, no external fonts, no external communication of any kind.
- Works on iPad Safari (Apple Pencil Pointer Events and pressure `pressure`) and with a mouse on a computer.
- Data is stored only in the browser's `localStorage`. Sharing is done through a URL hash (`#share=...`) and PNG image saving.

### Unified rules for color and type
Unify everything in a calm palette inspired by washi paper, ink, and the restrained vermilion of a hanko seal.
- Page background (unbleached paper): `#F6F3EC`
- Cards, writing box, preview background (white): `#FFFFFF`
- Secondary surfaces (tab base, secondary buttons, badge background; pale unbleached): `#ECE7DC`
- Photo-picker area background: `#FAF8F3`
- Ink (main text, strokes, black-style buttons): `#1E1D1B`
- Secondary text (explanations, dates, badge text): `#6B665E`
- Borders and dividers: `#DDD6C8`
- Faint grid guide lines of the writing box: `#E6E0D4`
- Accent (vermilion; main actions such as keep and copy share link): `#B8432E` (on hover and press `#9B3624`)
- Error and delete text: `#A92B22`
- Error band background: `#FCECE9` (border `#E8C5BF`)
- Modal backdrop: `#1E1D1B` at 55% opacity (`rgba(30, 29, 27, 0.55)`)

Use only fonts that come with the device. All on-screen text is in English.
- Headings, app name, and the age display on the shared screen (a calm, bookish serif, in place of the Japanese Mincho face): `"Iowan Old Style", "Palatino", "Georgia", serif`
- Body text, buttons, input fields (a clean, plain sans-serif, in place of the Japanese Gothic face): `-apple-system, BlinkMacSystemFont, "Helvetica Neue", "Segoe UI", sans-serif`
- The intent is calm, paper-like and handwritten in spirit: the serif is used only for the title and age labels, and everything else stays quiet and plain.

### Overall layout and spacing
- A single centered column. Maximum width `840px`, left and right margins `20px` (`16px` for widths under `600px`), top margin `24px`, bottom margin `48px`.
- Switching screens is done by showing and hiding within one page; the current screen is shown directly beneath the common header.

---

## 2. Common header

### What goes in it and how it is arranged
Laid out side by side (stacked in 2 rows below `640px` width), with a `20px` margin beneath.
- Left side:
  - Title: `My Surname` (`24px`, serif, bold 600, color `#1E1D1B`)
  - Subtitle (directly under the title, `4px` gap): `The writing you do most in life, kept as it is and compared over time` (`13px`, color `#6B665E`)
- Right side:
  - A switcher bar holding 3 tabs (background `#ECE7DC`, inner padding `4px`, corner radius `10px`, `4px` between buttons).
  - Tab wording (in order from the left):
    1. `Write` (selected initially on a normal start)
    2. `Import from paper`
    3. `Side by side (N)` (`N` is the number of saved items; initially `Side by side (0)`)
  - Selected tab: background `#FFFFFF`, text `#1E1D1B`, bold 600, corner radius `8px`, faint shadow `0 1px 2px rgba(30, 29, 27, 0.08)`.
  - Unselected tab: transparent background, text `#6B665E`, padding `8px 14px`, `14px`.

---

## 3. Screen 1: the "Write" screen

### What goes in it and how it is arranged
Inside a white card (background `#FFFFFF`, border `1px solid #DDD6C8`, corner radius `14px`, inner padding `20px`), arrange 3 rows from the top.

1. **Top row: tool bar** (side by side, spread to both ends, `12px` bottom margin, wraps on narrow widths)
   - Left group (`8px` gap):
     - 3 line-width buttons: `Thin` / `Medium` / `Thick` (each button `padding: 6px 12px`, corner radius `8px`, `13px`). `Medium` is selected initially. Selected has background `#1E1D1B` and text `#FFFFFF`; unselected has background `#ECE7DC` and text `#1E1D1B`.
     - `Grid` toggle button (initially ON. When ON: background `#ECE7DC`, border `1px solid #1E1D1B`, text `#1E1D1B`; when OFF: background `#FFFFFF`, border `1px solid #DDD6C8`, text `#6B665E`).
   - Right group (`8px` gap):
     - `Undo` button (background `#ECE7DC`, text `#1E1D1B`, corner radius `8px`, `padding: 6px 12px`, `13px`)
     - `Start over` button (same style)
     - While no stroke has been written, both are `disabled` (opacity 0.45).

2. **Middle row: writing box (Canvas)**
   - Wide `2:1` ratio (internal resolution `1200 x 600`, display width `100%`, height automatic by ratio, maximum height `380px`). Background `#FFFFFF`, border `1px solid #DDD6C8`, corner radius `8px`.
   - To prevent page scrolling or selection while writing with Apple Pencil on iPad Safari, set `touch-action: none` and `-webkit-user-select: none`.
   - While `Grid` is ON, show on the Canvas background layer (or as a CSS overlay) dashed `#E6E0D4` lines: a center cross and a guide frame inset `12%` from the outer edge. This grid is for display only and is not included in the saved writing image.
   - While no stroke has been written, show the prompt `Write your surname here` in the center of the writing box (`15px`, color `#6B665E`, opacity 0.55, pointer events pass through).

3. **Bottom row: record form** (`16px` top margin, side by side, `12px` gap, stacked vertically below `640px` width)
   - `Age or time` input: a small label above reading `Age or time` (`12px`, `#6B665E`), width `180px`, height `42px`, border `1px solid #DDD6C8`, corner radius `8px`, placeholder `e.g. Age 34`, maximum 20 characters.
   - `Note` input: label `Note (optional)` (`12px`, `#6B665E`), takes all remaining width, height `42px`, border `1px solid #DDD6C8`, corner radius `8px`, placeholder `e.g. I tend to make the second stroke a bit long`, maximum 60 characters.
   - Save button: `Keep this writing` (background `#B8432E`, text `#FFFFFF`, bold 600, height `42px`, left and right padding `20px`, corner radius `8px`).

### How it behaves when operated
- **Drawing (Pointer Events)**: use `pointerdown` / `pointermove` / `pointerup` / `pointercancel`, and follow the pointer with `setPointerCapture` while drawing. Lines are ink color `#1E1D1B`, `lineCap = "round"`, `lineJoin = "round"`.
- **Thickness and pressure**: base widths are `Thin = 3px`, `Medium = 6px`, `Thick = 10px` (drawn after scaling display coordinates to the internal resolution `1200 x 600`). When `e.pointerType === "pen"`, use `e.pressure` (treat `0` as `0.5`) and give each segment a width of `base width x (0.35 + pressure x 1.15)` to create strength and weakness. With a mouse or finger, draw smoothly at a constant `base width`. Even a tap that just places a dot draws a small circle.
- **History management**: hold strokes in an array (the list of points, widths and pressures for each stroke). Starting the first stroke removes the center prompt and the error band. `Undo` removes the last 1 stroke and redraws, and `Start over` removes all strokes and shows the prompt again.
- **Saving**: pressing `Keep this writing` generates a `600 x 300` PNG Data URL with the ink `#1E1D1B` writing on a white `#FFFFFF` background, and saves it at the front of `localStorage` as `source: "draw"`. If `Age or time` is empty, automatically fill in the current month and year (for example `December 2026`). After saving, clear the writing box and `Note`, update the count in the header's `Side by side (N)`, and show for 3 seconds a toast at the bottom center reading `Kept in "Side by side"` (background `#1E1D1B`, text `#F6F3EC`, corner radius `999px`, padding `10px 18px`, `13px`).
- **Error**: if `Keep this writing` is pressed with no strokes, do not save, and directly under the record form show an error band (background `#FCECE9`, border `1px solid #E8C5BF`, text `#A92B22`, corner radius `8px`, padding `10px 14px`, `13px`) reading `Nothing is written yet. Write inside the box, then keep it.`

---

## 4. Screen 2: the "Import from paper" screen

### What goes in it and how it is arranged
A white card (background `#FFFFFF`, border `1px solid #DDD6C8`, corner radius `14px`, inner padding `20px`). The contents switch between before and after a photo is chosen.

#### Initial state (before choosing a photo)
- A dashed-border area (width `100%`, height `240px`, background `#FAF8F3`, border `2px dashed #DDD6C8`, corner radius `10px`, centered).
- In the center, an ink-color button `Choose a photo` (background `#1E1D1B`, text `#FFFFFF`, bold 600, padding `12px 24px`, corner radius `8px`, `15px`). Pressing it opens a hidden `<input type="file" accept="image/*">`.
- Below the button (`12px` gap), the explanation: `Choose a photo of your surname written on paper. The background is cleaned to white and only the writing is brought in, in ink color.` (`13px`, color `#6B665E`, centered).

#### State after choosing a photo
1. **Preview box**: in a wide `2:1` box (background `#FFFFFF`, border `1px solid #DDD6C8`, corner radius `8px`), show the image with the background blown out to white and the writing left in ink color `#1E1D1B`.
2. **Adjustment bar** (`14px` top margin, side by side, `12px` gap, wraps on narrow widths):
   - `Ink darkness` slider: label `Ink darkness` (`13px`, `#1E1D1B`), `Lighter` at the left end (`12px`, `#6B665E`), `<input type="range" min="80" max="220" value="150">`, `Darker` at the right end (`12px`, `#6B665E`).
   - `View original photo` toggle button (background `#ECE7DC`, text `#1E1D1B`, corner radius `8px`, `padding: 8px 12px`, `13px`). Pressing it switches to showing the original photo, and the wording changes to `View cleaned writing`.
   - `Choose another photo` button (same style). Pressing it opens the file picker again.
3. **Record form** (`16px` top margin, same layout as the "Write" screen):
   - `Age or time` (placeholder `e.g. Age 20`)
   - `Note (optional)` (placeholder `e.g. From a copy of a New Year's card at my parents' home`)
   - `Keep this writing` (background `#B8432E`, text `#FFFFFF`)

### Image processing and behavior
- Load the chosen image and place it centered inside a `600 x 300` white `#FFFFFF` Canvas, keeping its aspect ratio so the whole image fits (`contain`, with a margin of about `12px` on all four sides).
- For each pixel compute the luminance `Y = 0.299 * R + 0.587 * G + 0.114 * B` and compare it with the threshold `T` (the slider value, initially `150`).
  - Pixels with `Y >= T` become pure white `#FFFFFF`.
  - For pixels with `Y < T`, compute `alpha = Math.min(1, (T - Y) / 60)` and composite the ink color `#1E1D1B` (`rgb(30, 29, 27)`) over white `#FFFFFF` at `alpha`, leaving it smooth.
- Moving the slider reprocesses immediately and updates the preview (if moved during `View original photo`, automatically return to showing the cleaned writing).
- Pressing `Keep this writing` saves the current result PNG Data URL to `localStorage` as `source: "paper"`, shows the toast `Kept in "Side by side"`, updates the tab count, and returns this screen to its initial state (before choosing a photo).
- **Error**: if a file that is not an image is chosen, or decoding fails, show inside the card an error band (background `#FCECE9`, border `#E8C5BF`, text `#A92B22`) reading `This file could not be read as an image. Please choose a photo (PNG, JPEG, etc.).`

---

## 5. Screen 3: the "Side by side" screen

### When empty (0 items)
Show a white card (background `#FFFFFF`, border `1px solid #DDD6C8`, corner radius `14px`, padding `48px 24px`, centered).
- Heading: `No surname writing kept yet` (`17px`, bold 600, color `#1E1D1B`)
- Explanation (`8px` top margin): `Try writing your surname as it is now, or import a photo of something you wrote on paper long ago.` (`14px`, color `#6B665E`)
- Button row (`20px` top margin, centered, `12px` gap):
  - `Try writing` (background `#B8432E`, text `#FFFFFF`, corner radius `8px`, `padding: 10px 18px`) -> moves to the "Write" tab
  - `Import from paper` (background `#ECE7DC`, text `#1E1D1B`, corner radius `8px`, `padding: 10px 18px`) -> moves to the "Import from paper" tab

### When there is 1 item or more
1. **Top bar** (side by side, spread to both ends, `14px` bottom margin):
   - Left: `N in total` (`14px`, color `#6B665E`)
   - Right: 2 sort buttons (`6px` gap): `Newest first` (selected initially) / `Oldest first`. Selected has background `#1E1D1B` and text `#FFFFFF`; unselected has background `#ECE7DC` and text `#1E1D1B`; corner radius `8px`, `padding: 6px 12px`, `13px`.
2. **Card list (grid)**:
   - 2-column grid (`grid-template-columns: repeat(2, 1fr)`, `16px` gap). 1 column below `600px` width.
   - Each card: background `#FFFFFF`, border `1px solid #DDD6C8` (`#B8432E` on hover), corner radius `12px`, inner padding `16px`, pointer cursor.
     - Top: the `2:1` image of the writing (background `#FFFFFF`, `object-fit: contain`, with a `1px solid #ECE7DC` divider beneath it and `12px` spacing).
     - Middle row (`12px` top margin, side by side, spread to both ends): on the left the `Age or time` (`15px`, bold 600, `#1E1D1B`), on the right the source badge (`Handwritten` or `From paper`, `11px`, background `#ECE7DC`, text `#6B665E`, corner radius `999px`, padding `2px 8px`).
     - The note (only when entered; `6px` top margin, `13px`, color `#6B665E`, up to 2 lines shown).
     - Bottom row (`12px` top margin, right-aligned): `Share` button (background `#ECE7DC`, text `#1E1D1B`, `13px`, corner radius `6px`, padding `6px 12px`).
- Pressing the whole card or `Share` opens the "Detail and share modal" for that writing.

---

## 6. Screen 4: the detail and share modal

### What goes in it and how it is arranged
Show a white dialog in the center of the screen (background `#FFFFFF`, maximum width `560px`, width `92%`, corner radius `14px`, inner padding `24px`, backdrop `rgba(30, 29, 27, 0.55)`).
- Top bar (spread to both ends):
  - Left: the `Age or time` (`18px`, bold 600, `#1E1D1B`) and the source badge (`Handwritten` or `From paper`)
  - Right: `Close` button (background `#ECE7DC`, text `#1E1D1B`, corner radius `8px`, `padding: 6px 12px`, `13px`)
- Enlarged writing (`16px` top margin): show the writing in a `2:1` white frame (border `1px solid #DDD6C8`, corner radius `8px`).
- Supplementary info (`12px` top margin): the note (`14px`, `#1E1D1B`, only when present) and the record date `Recorded YYYY/MM/DD` (`12px`, `#6B665E`).
- Share area (`16px` top margin, top border `1px solid #ECE7DC`, top inner padding `16px`):
  - Small heading: `Share this writing` (`14px`, bold 600, `#1E1D1B`)
  - Button row (`10px` top margin, side by side, `10px` gap, wraps on narrow widths):
    1. `Copy share link` (background `#B8432E`, text `#FFFFFF`, bold 600, corner radius `8px`, `padding: 10px 16px`, `14px`)
    2. `Save as image` (background `#ECE7DC`, text `#1E1D1B`, corner radius `8px`, `padding: 10px 16px`, `14px`)
  - Only after copying, directly beneath the button row, show the completion message `Link copied` (`13px`, `#B8432E`) and a read-only URL input field that can also be copied manually (background `#FAF8F3`, border `1px solid #DDD6C8`, `12px`, `#6B665E`).
- Delete area (`18px` top margin, right-aligned):
  - Normally: a `Delete this writing` text button (transparent background, text `#A92B22`, `13px`).
  - Confirmation state after one press: in the same row show `Really delete it?` (`13px`, `#A92B22`), a `Delete` button (background `#A92B22`, text `#FFFFFF`, corner radius `6px`, `padding: 6px 12px`), and a `Cancel` button (background `#ECE7DC`, text `#1E1D1B`, corner radius `6px`, `padding: 6px 12px`).

### Behavior
- Clicking the backdrop, the `Close` button, or the Escape key closes the modal.
- Pressing `Delete` removes the target data from `localStorage`, closes the modal, and updates the list and the tab count.

---

## 7. Screen 5: the shared writing view screen (`#share=...`)

When the page is opened with `#share=` on the URL, show this screen in the center in place of the 3-tab screens (the header stays, and pressing a tab returns to your own screens).

### When it loads correctly
A white card (background `#FFFFFF`, border `1px solid #DDD6C8`, corner radius `14px`, inner padding `24px`).
- Top label: `Shared surname writing` (`13px`, bold 600, color `#B8432E`)
- Writing display (`12px` top margin): shown large in a `2:1` white frame (border `1px solid #DDD6C8`, corner radius `8px`).
- Info row (`16px` top margin, side by side, spread to both ends): on the left the `Age or time` (`20px`, serif, bold 600, `#1E1D1B`), on the right the source badge (`Handwritten` or `From paper`).
- Note (only when present, `8px` top margin, `14px`, color `#6B665E`).
- Action buttons (`22px` top margin, side by side, `12px` gap):
  - `Save as image` (background `#ECE7DC`, text `#1E1D1B`, corner radius `8px`, `padding: 10px 18px`)
  - `Write my own surname` (background `#B8432E`, text `#FFFFFF`, bold 600, corner radius `8px`, `padding: 10px 18px`) -> removes the URL hash with `history.replaceState` and switches to the "Write" screen.

### When the share link is broken or unreadable
Show an error card (background `#FCECE9`, border `1px solid #E8C5BF`, corner radius `14px`, inner padding `24px`, centered).
- Wording: `Couldn't load the writing from this share link. The link may have been cut off.` (`14px`, color `#A92B22`)
- Button (`16px` top margin): `Back to start` (background `#1E1D1B`, text `#FFFFFF`, corner radius `8px`, `padding: 10px 18px`) -> removes the URL hash and switches to the "Write" screen.

---

## 8. How data is kept and how sharing works

### localStorage storage format
- Key name: `myoji_entries_v1`
- Value: a JSON array. The structure of each element is as follows.
```json
{
  "id": "1733100000000-k3m9",
  "imageDataUrl": "data:image/png;base64,...",
  "ageLabel": "Age 34",
  "memo": "I tend to make the second stroke a bit long",
  "source": "draw",
  "createdAt": 1733100000000
}
```
- `source` is `"draw"` (displayed as `Handwritten`) or `"paper"` (displayed as `From paper`).
- If writing fails when saving because of `QuotaExceededError` or similar, show in an error band `Couldn't keep it because this device's storage is full. Delete a few old ones and try again.`

### Share link (no server)
- For sharing, redraw the image scaled down to a `360 x 180` white-background PNG Data URL, convert the following JSON from UTF-8 to Base64URL (`+` -> `-`, `/` -> `_`, trailing `=` removed), and append it to the end of the current page URL as `#share=<string>`.
```json
{
  "v": 1,
  "img": "data:image/png;base64,...",
  "age": "Age 34",
  "memo": "I tend to make the second stroke a bit long",
  "src": "draw"
}
```
- Copy with `navigator.clipboard.writeText`; in environments where it is unavailable (such as running from a local file), fall back to a temporary `<textarea>` and `document.execCommand("copy")`.

### Save as image (PNG card)
- Draw the share card on a `900 x 540` Canvas that is never shown on screen, and download it as `myoji-YYYYMMDD.png`.
- Card composition: an outer mount `#F6F3EC`, with a white sheet inside (`#FFFFFF`, border `#DDD6C8`, left and right margins `48px`, top margin `40px`, height `360px`) holding the surname writing centered. In the space below, left-aligned, print the `Age or time` (`24px`, serif, `#1E1D1B`) and the `Note` (`16px`, `#6B665E`), and at the lower right, small, `My Surname` (`14px`, serif, `#6B665E`).
