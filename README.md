# Solitaire(ish) Save Editor

A browser-based editor for Solitaire(ish) `.ld` save files (e.g. `Profile1_solitaireish.ld`).
Everything runs locally in the page, so your save is never uploaded.

**Use it:** enable GitHub Pages for this repo (Settings → Pages → Deploy from branch → `main` / root),
open the published URL, drop in your `.ld` file, edit, and click **Download edited save**.
You can also just open `index.html` locally.

## What you can edit
- **Overview:** XP, rank, lifetime stats and records, current-run cash/draws/score, settings, profile metadata
- **Run cards:** every card in the saved run: suit, rank, points, level, flags; copy or remove cards
- **Collection:** status and "new" flag of every collection entry, with a bulk setter
- **Decks:** unlock flags, progress, per-deck records
- **Achievements:** count / completed flags
- **All fields:** a tree of every value in the file

Limits: collection, deck and achievement lists can't grow or shrink; run cards can be copied or removed.

## How it works
The `.ld` files are .NET `BinaryFormatter` streams (MS-NRBF). `nrbf.js` parses them into an ordered record list
and writes them back, so an unedited file re-encodes byte-for-byte (the page checks this on load).
Check any file with `node test/roundtrip.js save.ld`.

Score-style numbers are a `LargeNumber` (coefficient × 1000^magnitude, inferred from sample data).
Enum meanings (deck ids, unlock status, etc.) aren't documented, so they show as raw numbers.

## Safety
Back up your save first. If you play on iOS with cloud sync, the game may overwrite edited saves on sync.
This is an unofficial fan tool, unaffiliated with the game's developers.
