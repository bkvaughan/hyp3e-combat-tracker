# Hyperborea Combat Tracker (Owlbear Rodeo extension)

Side-based combat order tracker for Hyperborea 3E. Scope is deliberately narrow:
add tokens to two opposing groups, declare actions with icons, roll d6 initiative
per side, step through combatants. No HP, conditions, morale or optional rules
unless asked.

## Commands
- `npm run dev` — dev server; add `http://localhost:5173/hyp3e-combat-tracker/manifest.json` as a custom extension in Owlbear Rodeo
- `npm run build` — typecheck + production build to `dist/`
- `npm test` — vitest (ordering logic)

## Hosting
- Pushing to `main` runs `.github/workflows/deploy.yml`, which tests, builds and publishes to GitHub Pages.
- Live manifest: `https://bkvaughan.github.io/hyp3e-combat-tracker/manifest.json`
- The `/hyp3e-combat-tracker/` base path is set in `vite.config.ts` and repeated in `public/manifest.json`; change both together.

## Layout
- `src/order.ts` — pure ordering rules (combat sequence rank, side order, ties, DX, delay, surprise, stepping). Keep it free of SDK imports so it stays testable.
- `src/obr.ts` — all Owlbear SDK reads/writes, context menu, player declaration messages, turn marker, `useCombat` hook
- `src/marker.ts` — the turn marker's shader and sizing constants
- `src/App.tsx` — the popover UI
- `src/background.ts` + `background.html` — always-loaded page (manifest `background_url`): context menu, GM-side handling of player declarations, turn marker
- `public/manifest.json` — extension manifest

## Data model
- Token metadata `com.hyp3e-combat-tracker/combatant`: `{ side: "A" | "B", action, delay, acted, lastStrike, dx, note, condition }`
- Scene metadata `com.hyp3e-combat-tracker/state`: `{ round, init: { A, B }, surprise: { A, B }, activeId, resumeId }`
- Turn marker: an animated ring (a STANDALONE `Effect` running the SKSL shader in `src/marker.ts`) attached to the active token, tagged `com.hyp3e-combat-tracker/turn-marker`. Owlbear rejects effects in `OBR.scene.items` (shared), so it is a local item (`OBR.scene.local`) that every client's background page draws for itself from the shared `activeId`.
- If the active combatant leaves the order (removed, token deleted, side surprised), the GM's background page (`watchActiveCombatant`) passes `activeId` to whoever was due next. When resetting state and removing combatants together, write state first so this watcher does not write over the reset.

## Rules encoded
- Within a side: melee, missile, magic, move, move+melee, move+missile, move+magic, other; undeclared last. DX (optional) orders combatants taking the same action.
- Higher d6 acts first. On a tie everyone goes in DX order regardless of sequence; combatants without DX follow, phase by phase.
- `delay` is declared with a stated `condition`. Delayers are held out of the normal order; the GM calls on one with "act now" at any point, which sets `acted`, makes them active and stores the interrupted combatant in `resumeId` so the next step returns there. Delayers never called on come up after the normal order, in initiative order.
- `lastStrike` (optional rule) is declared with move+melee or move+missile and acts after everyone else, delayers included, that subset in initiative order. The rules limit the missile form to fighters; the tracker does not check. A combatant is either delaying or striking last, not both.
- Two free-text fields: `note` for the action (the spell, or what "other" is; `takesNote`) and `condition` for what a delay waits for. A delayed spell shows both.
- Surprise is a round-1 toggle per side: the surprised side is skipped; mutual surprise cancels.
- Action, delay, acted, lastStrike, note, condition, initiative and surprise reset every round; side and DX persist.
- Display: until the GM presses Start (`activeId` set; Start needs both rolls, or a surprised side), each side lists by name and does not reorder as actions are declared; after that rows sort into acting order and the initiative inputs and dice are locked.

- Two GM resets, both behind a click-again confirmation: End combat (flag) removes Foes, clears the Party's declarations and returns to round 1 with the Party and their DX kept; Clear all (trash) removes everyone.

## Players
- Side A ("Party") is the players' side. Any player may declare for any visible Party combatant (the rulebook's "caller"); there is no per-token ownership.
- Players cannot reliably edit tokens, so their declarations are sent with `OBR.broadcast` and written by the GM's background page. The GM must be connected.
- Players never see Foes' declarations until both sides have rolled (or one side is surprised). Hidden tokens never show.

## Notes
- `hyp3e-vol-1_clean.txt` is the copyrighted rulebook: gitignored, never commit or publish it.
- The reference extension (Pretty Sordid) is GPL-3.0: use it for ideas only, do not copy code.
