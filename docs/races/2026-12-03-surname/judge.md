# The judge's verdicts

The judge (Claude Sonnet 5.5) was not told which side made which app: Opus alone was B, kuron was A.
Two passes per app: it saw the usual walk through the app and asked for up to 8 more steps; then it saw those steps
and the source, and gave a verdict for each of the 24 checks ([spec/CHECKLIST.json](spec/CHECKLIST.json)). The raw output
is [judge.json](judge.json).

| | Opus 5.5 alone | kuron |
|---|---|---|
| met · partly · not met | 11 · 9 · 4 | 5 · 17 · 2 |
| look, use (0 to 5) | 3, 2 | 3, 3 |
| non-empty lines the judge read | 1,381 | 1,670 |
| biggest difference, in the judge's words | The whole share feature is missing: the share-link modal, the #share= viewer and the broken-link error. The delete flow and the paper-import controls also differ from the target. | Errors are toasts instead of pale-red error bands and cards. The empty state, delete confirmation, share link format and pen pressure differ from the spec. |

## c1. Common header

The page background is the unbleached paper color #F6F3EC, and the top left of the header shows the title "My Surname" in a serif face, with the subtitle "The writing you do most in life, kept as it is and compared over time" directly beneath it.

- **Opus 5.5 alone: partly.** The title is serif and the subtitle sits directly beneath it, as the target says. The page background is #F3EEE3 rather than #F6F3EC, and the title is a larger 32px.
- **kuron: partly.** Serif title and the exact subtitle are present. The background is #F4EFE6, not #F6F3EC, and the title is larger than specified.

## c2. Common header

Inside a pale unbleached frame #ECE7DC sit three tabs side by side: "Write", "Import from paper" and "Side by side (0)"; only the selected "Write" tab has a white #FFFFFF background.

- **Opus 5.5 alone: met.** Three tabs, "Write", "Import from paper" and "Side by side (0)", sit in a pale frame. Only the selected "Write" tab is white. The frame shade is #E8E1D2, slightly off the target.
- **kuron: partly.** The three tabs are in a pale frame and only the selected one is white. The frame colour is #ECE4D6, not #ECE7DC. The tabs fill the full width rather than sitting at the right of the header.

## c3. Write screen

Inside a white #FFFFFF card there is a wide (2:1 ratio) white writing box; when nothing has been written, the faint prompt "Write your surname here" and a faint dashed grid in #E6E0D4 are visible in the center.

- **Opus 5.5 alone: partly.** The prompt text and a dashed grid are both there. The writing box is not inside a white card, the prompt is 20px serif, and the grid is a brownish rgba rather than #E6E0D4.
- **kuron: partly.** The 2:1 white box, the prompt and the dashed grid are all visible. The prompt is in serif and larger than specified, and the grid colour differs. The box sits inside a bare area with no white card around it.

## c4. Write screen

In the tool bar above the writing box, the left side has "Thin", "Medium", "Thick" (initially "Medium" is selected, with ink-color #1E1D1B background and white text) and "Grid"; the right side has "Undo" and "Start over".

- **Opus 5.5 alone: met.** The left side has Thin, Medium (selected, ink background, white text), Thick and Grid. The right side has Undo and Start over. The screenshots confirm this.
- **kuron: partly.** All the buttons are present and Medium starts selected. The selected button is white with dark text, not ink-coloured with white text. Grid is a toggle switch. Undo and Start over are not disabled when empty.

## c5. Write screen

Below the writing box sit "Age or time" (placeholder "e.g. Age 34"), "Note (optional)" (placeholder "e.g. I tend to make the second stroke a bit long"), and a "Keep this writing" button with vermilion #B8432E background and white text.

- **Opus 5.5 alone: met.** Both inputs have the specified placeholders. The "Keep this writing" button is vermilion with white text, though #AD2A28 differs a little from the target.
- **kuron: met.** Labels, placeholders and the red Keep button all match. The layout is stacked and the red is #B8342A, close to #B8432E.

## c6. Import from paper screen

Before a photo is chosen, inside a white card there is an area with background #FAF8F3 and a dashed border #DDD6C8, showing only an ink-color #1E1D1B "Choose a photo" button in the center and the explanatory text about cleaning the background to white.

- **Opus 5.5 alone: partly.** A dashed #FAF8F3-style area holds a dark "Choose a photo" button, but it also adds a "Writing on paper" heading. The explanation wording is changed ("colour", "Take a photo…") and the button sits below the text.
- **kuron: partly.** The dashed area, the ink-coloured Choose a photo button and the explanation are there. The explanation wording differs from the spec, and the colours are slightly off.

## c7. Side by side screen

When there are 0 saved items, under the heading "No surname writing kept yet" and its explanatory text, two buttons are shown centered: "Try writing" in vermilion #B8432E and "Import from paper" in unbleached #ECE7DC.

- **Opus 5.5 alone: met.** From the source, the empty state has the heading "No surname writing kept yet", explanatory text, and a vermilion "Try writing" and a cream "Import from paper" button, centered. The explanation wording differs from the target.
- **kuron: not met.** The empty state reads "Nothing kept yet", not "No surname writing kept yet", and its explanation is different. The empty-state button colours also differ from the spec: Try writing is dark, not vermilion.

## c8. Side by side screen

With 2 or more items saved, opened at iPad or PC width, the top shows "N in total" with "Newest first" and "Oldest first", and white cards sit below in 2 columns. Each card shows the 2:1 writing, the age or time, a "Handwritten" or "From paper" badge, the note, and a "Share" button.

- **Opus 5.5 alone: met.** There is an "N in total" count, Newest/Oldest buttons and a 2-column grid of white cards. Each card shows the writing, the age or time, a badge, the note and Share. The screenshots confirm this. It adds a date, and the image ratio is 3:2.
- **kuron: partly.** Two columns, the count, sort buttons, badge, note and Share button are present. The cards show age, badge, note and a Share button. The badge is brownish. The Share button sits left rather than right-aligned. The images are SVGs.

## c9. Detail and share modal

A white modal opens over a translucent dark backdrop. The top shows the age or time, the source badge and "Close"; the center shows the large writing and the note; the bottom shows the "Share this writing" heading with a vermilion "Copy share link" and an unbleached "Save as image", and at the lower right a red #A92B22 "Delete this writing".

- **Opus 5.5 alone: not met.** Pressing a card opens a full detail screen, not a modal over a backdrop. It has no "Share this writing", "Copy share link", "Save as image" or "Delete this writing", and no source badge. The screenshots show the list unchanged.
- **kuron: partly.** The source shows Close, Copy share link, Save as image and Delete. The layout differs: it has no 'Share this writing' heading. Delete is in the button row, not at the lower right, and uses a two-step tap-again label rather than a confirm row.

## c10. Shared writing view screen

When opened with a valid share link (#share=...), the top of a white card shows "Shared surname writing" in vermilion #B8432E; the center shows the large writing, the age or time in a serif face, the source badge and the note; the bottom shows "Save as image" and a vermilion "Write my own surname" button.

- **Opus 5.5 alone: not met.** There is no #share= handling and no shared-view screen.
- **kuron: partly.** The shared view has the kicker, writing, age, badge, note and both buttons. The link format is #s= rather than #share=. The header is hidden, and the buttons are in swapped order.

## c11. Error displays overall

When Keep is pressed with a blank page, or a broken share link is opened, an English error message appears with a pale red #FCECE9 background, #E8C5BF border and dark red #A92B22 text.

- **Opus 5.5 alone: partly.** The blank-keep error shows in a pale red band with dark red text, but the colors are #F8E4E0 and #8F1F1F, not the specified ones. There is no broken share-link error.
- **kuron: not met.** Errors appear as toasts, for example "Write your surname first". There is no pale red band, and the wording differs. A broken link shows a toast instead of an error card.

## c12. All screens

There are no stray primary colors or mixed-language menus; everything is unified in a calm paper-and-ink palette of background #F6F3EC, white #FFFFFF, ink #1E1D1B, secondary text #6B665E and vermilion #B8432E, with all wording in English.

- **Opus 5.5 alone: partly.** The palette is calm, paper-and-ink and all English, with no stray primary colors. The hex values are all slightly off the target. The detail screen adds extra colors such as swatches for blue and sepia ink.
- **kuron: partly.** The palette is calm and everything is in English. The colours are slightly different from the spec's hex values.

## c13. Write screen

Tracing the writing box with a mouse or Apple Pencil draws an ink-color #1E1D1B line, and the center prompt disappears with the first stroke. With Apple Pencil (pointerType pen), the line width varies with the strength of the pressure value.

- **Opus 5.5 alone: met.** Pointer Events draw ink with pen pressure scaling the width, and the hint hides on the first stroke.
- **kuron: partly.** Drawing works and the prompt disappears on the first stroke. Pen pressure is not used, so the width does not vary with it.

## c14. Write screen

Switching between "Thin", "Medium" and "Thick" clearly changes the line width, and pressing "Grid" toggles the faint dashed guide in the writing box on and off.

- **Opus 5.5 alone: met.** The weights are 3, 5 and 8.5, and the Grid toggle redraws the guide on and off.
- **kuron: met.** Thin, Medium and Thick set different widths, and the Grid toggle works.

## c15. Write screen

After writing 2 strokes, pressing "Undo" removes only the last stroke, and pressing "Start over" removes all lines and brings back the center prompt.

- **Opus 5.5 alone: met.** Undo pops one stroke from the undo stack, and Start over clears all strokes and restores the hint.
- **kuron: met.** Undo removes one stroke and Start over clears everything. The prompt returns once the strokes are gone.

## c16. Write screen

After writing something and pressing "Keep this writing", the writing box is cleared, a notice "Kept in "Side by side"" appears at the bottom, and the count on the tab goes up by 1. When the age or time is empty, the current month in the form "Month YYYY" (for example "December 2026") is filled in automatically.

- **Opus 5.5 alone: met.** Keeping clears the box and shows the toast "Kept in “Side by side”", and the tab count rises (0→1→2 in the screenshots). An empty age shows the month and year ("December 2026") as the card heading. The month is filled in at display time, not stored, and the toast lasts 2.4s instead of 3s.
- **kuron: met.** Keep clears the box, shows the toast 'Kept in "Side by side"', raises the count, and fills in 'December 2026' when the age is empty. The screenshots confirm this.

## c17. Write screen

Pressing "Keep this writing" with nothing written does not save, and shows "Nothing is written yet. Write inside the box, then keep it."; the error disappears once writing in the box begins.

- **Opus 5.5 alone: met.** The exact error text appears (confirmed in the screenshot) and is hidden once strokes exist.
- **kuron: partly.** Nothing is saved on an empty box, but the message is a toast with different wording. It is not the specified error band.

## c18. Import from paper screen

Choosing a photo of writing on paper blows the background out to white #FFFFFF and shows the writing as a preview in ink color #1E1D1B. Moving the "Ink darkness" slider changes the darkness immediately, and "View original photo" switches to the original photo and back.

- **Opus 5.5 alone: partly.** Importing gives a cleaned ink-on-transparent preview and a threshold slider, but with a different design: a crop frame and a "Keep faint lines / Only dark ink" slider. There is no "View original photo" toggle and no "Ink darkness" label.
- **kuron: partly.** Cleaning, a slider and an original/cleaned toggle exist. The slider runs 0-100, not 80-220. The toggle is a segmented control rather than a single button. The ink colour is greyscale, and the algorithm differs.

## c19. Import from paper screen

Saving an imported writing with "Keep this writing" adds it to the list with a "From paper" badge; choosing a file that is not an image shows the error "This file could not be read as an image. Please choose a photo (PNG, JPEG, etc.)."

- **Opus 5.5 alone: partly.** Keeping an imported photo adds it with a "From paper" badge. A bad file only shows a toast, "Couldn’t open that image.", not the specified error text in a band.
- **kuron: partly.** A paper import is saved with a 'From paper' label. A non-image file only produces a toast with different wording, not the specified error.

## c20. Side by side screen

Saved writings are restored from localStorage and remain after reloading the page, and switching between "Oldest first" and "Newest first" swaps the order of the cards.

- **Opus 5.5 alone: met.** Entries persist in IndexedDB and reload at boot. The Oldest/Newest buttons reverse the order, and the sort choice is stored.
- **kuron: met.** Entries persist in localStorage and the sort order swaps between Newest first and Oldest first.

## c21. Detail and share modal

Pressing "Delete this writing" makes "Really delete it?" with "Delete" and "Cancel" appear inside the modal; pressing "Delete" removes that writing, closes the modal, and it disappears from the list and the count.

- **Opus 5.5 alone: partly.** Delete is on the detail screen and works, removing the entry and updating the list and count. It uses a browser confirm() dialog rather than an in-modal "Really delete it? Delete / Cancel" row.
- **kuron: partly.** Deletion works, closes the modal and updates the list and count. It uses a 'Tap again to delete' label rather than a 'Really delete it?' row with Delete and Cancel buttons.

## c22. Detail and share modal

Pressing "Copy share link" shows "Link copied" and a URL field, and opening that URL with #share= in a new tab shows the same writing, age or time and note without any server.

- **Opus 5.5 alone: not met.** There is no "Copy share link" and no URL-hash sharing.
- **kuron: partly.** Copy share link works without a server and the link carries the full data. It shows only a toast, with no 'Link copied' message and no URL field. The hash is #s=.

## c23. Detail and share modal

Pressing "Save as image" downloads a neatly composed PNG image (myoji-*.png) with a white sheet, the surname writing, the age or time and the note on an unbleached #F6F3EC mount.

- **Opus 5.5 alone: partly.** There is a PNG download, with a Download button on the detail screen and Share on each card. The file is named my-surname-*.png and its layout differs from the target card: no #F6F3EC mount with a white sheet and a lower-right "My Surname" mark.
- **kuron: partly.** A PNG is composed with a white sheet, the writing, the age and the note. The size is 1200x900 and the mount is #F4EFE6. The filename is my-surname-*.png, not myoji-*.png.

## c24. Shared writing view screen

Pressing "Write my own surname" removes #share=... from the URL and returns to the "Write" screen, and opening a broken share link (#share=invalid) shows the error message and a "Back to start" button.

- **Opus 5.5 alone: not met.** There is no shared-view screen, no "Write my own surname" button, and no "Back to start" error handling.
- **kuron: partly.** 'Write my own surname' clears the hash and returns to Write. A broken link shows a toast with no error card and no Back to start button.
