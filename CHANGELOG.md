# Changelog

Every change to Scrollshot, newest first. Entries are grouped as **Added**, **Changed**, **Removed** and **Fixed**.
This file is also shown in the "What's new" section of the extension's settings page.

## [0.1.0] - 2026-12-18

First version.

### Added
- **Whole-page screenshots.** Click the Scrollshot button (or press `Alt+Shift+S`, or right-click the page) and the page is scrolled through and captured as one long picture. Scrollbars are hidden, animations are paused, fixed headers and footers appear once, and sticky bars stay where they belong. Pages that scroll inside a box (web apps, chat and mail pages) are captured whole too. Your scroll position is put back afterwards.
- **Visible part and area capture.** Right-click the page, press `Alt+Shift+A`, or turn on *Ask what to capture* for a small chooser with *Whole page*, *Visible part* and *Select an area*.
- **Progress pill** with a *Cancel* button while a page is captured. It is never in the picture.
- **No extra permissions.** Scrollshot only sees a page when you capture it. Downloading into a folder and batch capture ask for their permission when you first use them, and the settings page lets you take it back.
- **Very tall pages** are split into parts (up to 120,000 pixels in all), because browsers can't make one picture that tall. PDFs put the parts on consecutive pages.
- **Result tab:** preview at fitting or actual size, *Save* as PNG, JPEG or PDF, *Copy*, *Edit* and *Delete*.
- **PDF export,** made inside the extension: one long page or US Letter, US Legal or A4; *Smart page splitting* ends pages at gaps between lines; *Clickable links*; *Searchable text* (Latin letters only in this version); *Stamp the address and date* on the first page.
- **Editor:** crop, rectangle, ellipse, arrow, line, pen, highlighter, text, numbered steps and blur, in 8 colours plus any other and 3 thicknesses. Undo and redo, keyboard shortcuts for every tool, and *Shift* for straight lines, squares and circles. Blurred words are removed from the PDF's searchable text as well. The capture as first taken is kept, so *Original* brings it back.
- **Your captures:** every screenshot is kept on this computer, with search, favourites and delete.
- **Batch capture:** up to 200 addresses, *Add open tabs*, *Clear*, *Start* and *Stop*. Pages are opened in a separate window in front and captured one after the other; each shows its progress, and failures say why.
- **Evidence mode:** saved files get a band with the page's address, the date, time and time zone, and a SHA-256 checksum of the pixels. The same details are written into the file (PNG text and PDF document details), files are always lossless, and *Check a saved file* on the result page tells you whether a PNG was changed.
- **Settings:** file type, JPEG quality, pause between scrolls, wait for pictures to load, folder inside Downloads, ask where to save, download right away, and shrinking copies over 25 megapixels so they paste into Google Docs.
- **Files are named date first** (`2026-12-17_23-10-05_Page title.png`), so they sort in the order they were taken.
- **Works in Chromium browsers (121 and newer) and in Firefox and Zen (140 and newer)** from the same folder.
