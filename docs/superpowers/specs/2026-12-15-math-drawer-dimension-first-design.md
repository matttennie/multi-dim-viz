# Math drawer: dimension-first explainer

## Why

The project exists so its author can build an intuition for how higher
dimensions work, using shapes, because they think visually. The current Math
drawer explains how the app draws things (rotation matrices, projection
formulas, why the torus is "coiled"). It should instead explain how dimensions
work, using the shape on screen as the worked example, in a friendly voice
that is easier to digest than a textbook.

## Goals

- Lead with the dimension idea: how you climb from one dimension to the next,
  and how to read the "shadow" on screen.
- Keep the equations visible. Each sits right next to its picture and is
  followed by a plain-English reading.
- Small diagrams in the drawer, drawn in the app's axis colours.

## Non-goals and anti-goals

- No "try this" prompts that drive the canvas (option 3, not chosen).
- Not a textbook: no derivations or proofs, no notation without a reading.
- Not an implementation tour. Rendering details appear only where the reader
  would otherwise be misled, such as the coiled sphere and torus at 4D+.

## Approaches considered

1. Text only, with the existing blocks: cheapest, but all words.
2. **Text plus small diagrams in the drawer (chosen).** It fits how the
   author thinks. The cost is the diagram work.
3. Text plus "try this" prompts on the live canvas: cheap, but the user chose
   pictures in the drawer.

## Design (approved via mockup)

Mockup: `2026-12-15-math-drawer-mockup.html` in this folder (4D hypercube).

Each shape's drawer has these sections, in order:

1. **Climbing to nD:** a picture ladder of the shape at lower dimensions
   leading up to the current one (current step highlighted), the one move that
   takes each step, and coordinate "addresses" gaining one number per step.
2. **The shape as an equation:** the shape's defining rule as equation plus
   reading, a small 2D diagram with corners labelled by their numbers, and
   where to find the rule's pieces on screen (e.g. outer cube = x₄ = +1).
3. **Reading the picture:** the paper-cube trick (a small square inside a big
   one is the far face), then the perspective size formula with real numbers.
   Ortho gets its own wording. At 3D and below this is a short note.
4. **When it turns** (4D+ only): the rotation formula for the depth planes the
   app actually turns, read as "these two numbers trade places, the rest stay
   put", with a frame strip.
5. **The pattern keeps going:** count formula plus the 1D–8D chips.
6. **Symbols:** a short glossary.

## Builder's calls

- Diagram rendering approach and module layout.
- Exact wording for shapes other than the hypercube, following the mockup's
  voice.
- Numbers shown must match what the app really draws (shapes are normalised
  to radius 1, so a 4D hypercube's corners are ±0.5 on screen).
