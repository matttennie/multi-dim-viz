---
name: verify
description: Build/launch/drive recipe for verifying multi-dim-viz changes end-to-end in a browser
---

# Verifying multi-dim-viz

Vite single-page app, no backend. Surface = the rendered WebGL canvas + the
top-right control panel + the Math drawer on the left.

## Launch

```bash
npm run dev -- --port 5199 --strictPort   # run in background
# app at http://localhost:5199
```

## Drive (Playwright MCP)

- `browser_navigate` to the URL, then `browser_snapshot` — the panel is fully
  accessible (roles/labels): `switch "Rotate"`, `switch "Shape Change"`,
  `spinbutton "Dimensions"`, `combobox "Shape"`, `button "Persp"/"Ortho"`
  (group "Projection"), `button "Lines"/"Planes"` (group "View mode"),
  `button "Show the math"` (reads "Hide the math" while the drawer is open).
- The scene is WebGL, so evidence = screenshots. Motion evidence: two
  screenshots ~1.5–2.5s apart (use `browser_evaluate` with a setTimeout
  promise to wait). Dev builds expose `window.__mdv = { THREE, renderer,
  scene, camera, controls, state, resolution }` for inspection.
- Two identical frames will still hash differently — the FPS counter
  repaints. Compare geometry visually, not by checksum.
- Screenshots land in the repo root (cwd) — move them to the scratchpad
  afterward so they don't pollute the repo. `.playwright-mcp/` is gitignored.

## Flows worth driving

- Boot: 3D hypercube, Rotate ON spins on two axes; Shape Change row is
  dimmed/disabled at dim ≤ 3.
- Dimensions → 4+: Shape Change enables; with Rotate OFF the shape should
  still morph (depth-like rotation planes z↔hidden / hidden↔hidden + depth
  pulse) but must NOT appear to turn about the vertical or horizontal axis —
  all screen motion should be radial (nesting/telescoping). Apparent turning
  means a plane touching x or y leaked into shape change.
- Toggle Shape Change OFF mid-morph: shape relaxes instantly to undeformed
  and stays static; a Persp→Ortho→Persp round-trip must reproduce the same
  frame (no stale deformation).
- Shape switch to Möbius (fixed 3D) re-disables Shape Change without
  clearing its checked state.
- Math drawer: "Show the math" opens it on the left, and the two credits
  links at the bottom-left slide to the drawer's right edge so they stay
  visible. Escape or the x closes it and returns focus to the button. With
  the Shape dropdown open, the first Escape closes only the dropdown.
- Shape dropdown keyboard: arrow keys move, Home/End select first/last; Tab or
  Escape closes it.
- Resolution scaling: in Planes mode zoomed right in, `__mdv.resolution.scale`
  may drop to 0.75 or 0.5, and returns to 1 a few seconds after zooming out.

## Gotchas

- Unit tests (`npx vitest run`) cover geometry budgets, the pure motion logic
  in `src/math/motion.js`, color mapping, the Math drawer content and the
  adaptive-resolution controller — they are not a substitute for driving the
  canvas. In a checkout with worktrees under `.claude/worktrees/`, use
  `npx vitest run --dir tests` so the worktrees' test copies are not picked up.
- Dragging the canvas intentionally switches Rotate off (documented UX);
  don't mistake it for a regression while driving with a mouse.

## Performance

Worst case to hold 60 fps: N-gon Prism, 8 dimensions, 12 sides, Planes mode.
Also test it zoomed all the way in, and with the Math drawer open.

Load the probe in a dev page (Vite dev server running):

```js
await import('/scripts/perf-probe.js')
await __perf.setShape('N-gon Prism', 8, 12); await __perf.mode('Planes')
await __perf.cadence(3000)   // { fps, baseMs, latePct }
await __perf.headroom()      // cadence with the scene drawn x1, x2, x3 ... per frame
await __perf.gpu()           // GPU ms per frame, "median/p90"
__perf.env()                 // GPU, MSAA, buffer size, adaptive resolution scale
```

Good looks like: 0% late frames at x1 and headroom of at least x2. If
`env().resolutionScale` is below 1 the adaptive resolution is already
compensating, so a clean cadence there is not a pass.

Measure only in a real, visible Chrome tab on real hardware. Headless or
software-GL numbers are meaningless, and a hidden tab throttles rAF. The fps
meter tops out at the display's refresh rate (and the app's 60 fps cap), so it
cannot show spare capacity; use `headroom()` and `gpu()` for that.
