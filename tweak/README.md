# Solitaire(ish) live editor (dylib)

An injectable iOS dylib for **com.playstack.solitaire 1.1** (Unity / IL2CPP). It adds a floating ⚙︎ button; tap it for a
panel where you can read and edit the running game's values live. Single-player tinkering tool, unofficial.

## What it does
- **Quick**: cash, draws, plays, re-rolls, free re-rolls, bosses defeated, stack/match bonus multipliers, XP, rank, wins.
  Cash and draws go through the game's own setters so the UI updates.
- **Browse**: walk the live object graph (`ActiveGame.Instance.gameState`, the live `SaveSystem` data, `GameManager`)
  and edit any number, bool, enum or string. Arrays and lists open as rows. Struct values (like the score type) open in place.
- **Tools**: export a dump of every `Cards.*` class, field and method signature (used to add features such as giving perks).

It finds everything by **name** through Unity's IL2CPP API, so it doesn't depend on game offsets.

## Build
GitHub Actions builds `SolitaireishTweak.dylib` on a macOS runner (Actions tab → latest run → Artifacts).
The same workflow also runs the engine tests on Linux against a fake IL2CPP runtime (`test/test_model.cpp`).

## Install (Sideloadly)
1. Download the `.dylib` artifact and unzip it.
2. In Sideloadly choose the decrypted IPA, open **Advanced Options**, and under injection add the `.dylib`.
3. Install, launch the game, and look for the ⚙︎ button (drag it anywhere).

A **red** ⚙︎ means the dylib loaded but couldn't reach the game's IL2CPP API; the panel's Tools → Status row says why.

## Safety
- Back up your save first. A wrong value can crash the game or corrupt the run.
- Edits change memory immediately, and the game writes them into the save the next time it saves.
- The game uses Game Center achievements. Don't use this on anything you care about being "clean".

## Layout
`src/il2cpp_api.*` runtime binding · `src/model.*` reflection engine (tested) · `src/overlay.mm` UI · `src/entry.mm` startup.
