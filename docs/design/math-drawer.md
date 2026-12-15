# Math drawer

## Purpose

The Math drawer explains how dimensions work, using the shape on screen as the
worked example. It is deliberately not a tour of the rendering code and not a
textbook: no derivations or proofs, and no notation without a plain reading.

## Principles

- Lead with the dimension idea: how you climb from one dimension to the next,
  and how to read the "shadow" on screen.
- Every equation sits next to a picture and is followed by a plain-English
  reading.
- Small diagrams are drawn in the app's axis colors.
- Numbers shown must match what the app really draws. Shapes are normalized
  to radius 1, so a 4D hypercube's corners are at ±0.5 on screen.
- Rendering details appear only where the reader would otherwise be misled,
  such as the coiled sphere and torus at 4D and up.

## Sections

Each shape's drawer has these sections, in order:

1. **Climbing to nD:** a picture ladder of the shape at lower dimensions
   leading up to the current one (current step highlighted), the one move that
   takes each step, and coordinate "addresses" gaining one number per step.
2. **The shape as an equation:** the shape's defining rule as an equation plus
   a reading, a small 2D diagram with corners labeled by their numbers, and
   where to find the rule's pieces on screen (for example, the outer cube is
   x₄ = +1).
3. **Reading the picture:** the paper-cube trick (a small square inside a big
   one is the far face), then the perspective size formula with real numbers.
   Orthographic projection gets its own wording. At 3D and below this is a
   short note.
4. **When it turns** (4D and up only): the rotation formula for the depth
   planes the app actually turns, read as "these two numbers trade places, the
   rest stay put", with a frame strip.
5. **The pattern keeps going:** the count formula plus the 1D to 8D chips.
6. **Symbols:** a short glossary.

## Where it lives

- `src/math/explain.js` builds the content as pure data.
- `src/ui/mathPanel.js` renders it with KaTeX.
- `src/ui/mathDiagrams.js` lays out the SVG diagrams.
- `tests/explain.test.js` checks the numbers against the real geometry.

`math-drawer-mockup.html` in this folder is an early static mockup of the
drawer for the 4D hypercube.
