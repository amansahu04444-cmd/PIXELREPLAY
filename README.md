# PixelReplay – 16×16 Pixel Art Studio

Vanilla HTML/CSS/JS pixel art editor with drag painting, undo/redo, bucket fill, PNG export and a time-lapse replay. Neo-brutalism UI.

**Live site:** `https://<your-username>.github.io/<repo-name>/`

## Screenshots
Add a screenshot or screen recording here (`![PixelReplay](screenshot.png)`).

## Features
- 16×16 CSS Grid built in JS; one set of pointer listeners on the grid (event delegation)
- Click and drag painting, palette, custom color picker, eraser, bucket (flood fill)
- Undo / Redo (buttons + Ctrl+Z / Ctrl+Y), redo cleared on any new edit
- Replay at 1x / 2x / 4x, editing disabled while it plays
- Auto-save to localStorage, Clear Board, Export PNG

## Data structures
```js
grid      = Array(256)                       // hex string or null
undoStack = [ { cells: [ { i, prev, next } ] } ]   // one entry per stroke
redoStack = same shape
```

## Question 01
**What is pushed to `undoStack` when I drag across 5 cells?**
One object, pushed in `endStroke()`: `{ cells: [{i, prev, next}, ...5 items] }`. Not five entries, so a single Undo reverts the whole drag.

**What if the pointer passes over the same cell twice?**
`touchCell(i)` checks `stroke.seen` (a `Set`). The first visit records `prev = grid[i]`; later visits return immediately, so the original color is never overwritten. Cells where `prev === next` are skipped.

## Question 02
**Replay reads from `undoStack` or a separate log?**
`startReplay()` flattens a snapshot of `undoStack` into `replayOps` (`{i, c}` per cell). Undone strokes (in `redoStack`) are not replayed, so the replay always ends on the current artwork. Replay draws into a temporary `replayView`, the real `grid` is untouched.

**Change speed during replay?**
`speed` is a variable read on every `tick()` (`setTimeout(tick, BASE_DELAY / speed)`), so the new speed applies from the next pixel.

**Clear Board during replay?**
`clearBoard()` first calls `stopReplay()` (`clearTimeout`, `replaying = false`, ops dropped), then wipes `grid`, both stacks and storage. No stale timer can fire afterwards, because `tick()` also exits when `replaying` is false.

## Pointer safety
`pointerup`, `pointercancel` and `blur` are listened on `window`, so releasing the mouse outside the grid ends the stroke. `touch-action: none` and `elementFromPoint` make touch dragging work.

## Deploy (GitHub Pages)
Repo Settings → Pages → Deploy from branch → `main` / root.
