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
- `src/order.ts` — pure ordering rules (combat sequence rank, side order, ties, stepping). Keep it free of SDK imports so it stays testable.
- `src/obr.ts` — all Owlbear SDK reads/writes, context menu, `useCombat` hook
- `src/App.tsx` — the popover UI
- `public/manifest.json` — extension manifest

## Data model
- Token metadata `com.hyp3e-combat-tracker/combatant`: `{ side: "A" | "B", action }`
- Scene metadata `com.hyp3e-combat-tracker/state`: `{ round, init: { A, B }, activeId }`

## Rules encoded
- Within a side: melee, missile, magic, move, move+melee, move+missile, move+magic, other; undeclared last.
- Higher d6 acts first. A tie interleaves both sides phase by phase (no DX tracking).
- Declarations and initiative reset every round.
- Players see a read-only list; declarations stay hidden from them until both sides have rolled.

## Notes
- `hyp3e-vol-1_clean.txt` is the copyrighted rulebook: gitignored, never commit or publish it.
- The reference extension (Pretty Sordid) is GPL-3.0: use it for ideas only, do not copy code.
