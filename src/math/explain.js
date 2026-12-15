/**
 * Plain-language "how do higher dimensions work" content for the Math panel.
 *
 *   explainShape({ type, dim, sides, projection }) -> {
 *     title    : string,
 *     subtitle : string,
 *     sections : Array<{ heading:string, blocks:Block[] }>,
 *   }
 *
 *   Block =
 *     { kind:'p',      text }              // prose; $...$ inline TeX, **bold**, *italic*
 *     { kind:'eqread', tex, reading, stack? }  // equation + its plain-English reading
 *     { kind:'eqlist', items:[tex] }       // a short stack of equations, no readings
 *     { kind:'diagram', diagram, caption } // a small picture; `diagram` is a spec
 *                                          // for src/ui/mathDiagrams.js (with `alt`)
 *     { kind:'note',   text }              // smaller aside; $...$ allowed
 *     { kind:'counts', rows:[{ label, tex, why }] }
 *     { kind:'seq',    label, items:[{ dim, value }], current }
 *     { kind:'glossary', items:[{ tex, text }] }
 *
 * The result is plain data (no DOM, no KaTeX), so tests can check it against
 * the real geometry. Numbers in the prose (counts, perspective sizes) are
 * computed from buildShape() and the shared curved-shape constants, so they
 * match what is drawn.
 * The equations are the canonical math ones (a hypercube corner is +-1); the
 * app shrinks every shape so its farthest point is 1 from the center, and the
 * "Reading the picture" section says so and uses the on-screen values.
 */
import { buildShape, MOBIUS, shapeLimits, TORUS } from '../geometry/shapes.js'
import { axisHex } from '../render/colors.js'
import { HIDDEN_DEPTH_PULSE } from './motion.js'
import { makeAutoRotations, PROJECT_DISTANCE } from './ndmath.js'

/**
 * The Math drawer content for one shape: a title, a subtitle, and the sections
 * described above. Unknown shape types are explained as a hypercube.
 */
export function explainShape({ type, dim, sides, projection }) {
  const n = dim
  const build = BUILDERS[type] || hypercube
  const limits = shapeLimits(type)
  const s = limits.usesSides ? sides : limits.sidesMin
  const content = build(n, s)
  const spec = { type: BUILDERS[type] ? type : 'hypercube', sides: s }
  // The Möbius strip exists only in 3D, so it has no hidden-axis turning.
  const turns = n >= 4 && spec.type !== 'mobius'
  const symbols = [...content.symbols]
  if (n >= 4 && projection !== 'orthographic') symbols.push('size')
  if (turns) symbols.push('trig')
  const sections = [
    { heading: `Climbing to ${n}D`, blocks: content.climb },
    { heading: 'The shape as an equation', blocks: content.rule },
    readingSection(n, spec, projection),
  ]
  if (turns) sections.push(turningSection(n, spec))
  sections.push(
    { heading: content.patternHeading, blocks: content.pattern },
    {
      heading: 'Symbols',
      blocks: [glossary([...new Set(symbols)])],
    },
  )
  return { title: content.title, subtitle: content.subtitle, sections }
}

// ---------------------------------------------------------------------------
// TeX helpers
// ---------------------------------------------------------------------------

/** x_k, colored like its edges when it is a hidden axis (k >= 4). */
function x(k) {
  return k >= 4 ? `\\textcolor{${axisHex(k - 1)}}{x_{${k}}}` : `x_{${k}}`
}

/** The TeX names of the first n axes: x_1, ..., x_n. */
function axes(n) {
  return Array.from({ length: n }, (_, i) => x(i + 1))
}

/** TeX for a point's address in n dimensions: (x_1, ..., x_n). */
function point(n) {
  return `(${axes(n).join(', ')})`
}

/** The integers lo..hi inclusive (empty when hi < lo). */
function range(lo, hi) {
  return Array.from({ length: Math.max(0, hi - lo + 1) }, (_, i) => lo + i)
}

/** Round for display; returns the TeX relation to use (= or ≈) as well. */
function approx(value, digits = 2) {
  const rounded = Number(value.toFixed(digits))
  const exact = Math.abs(rounded - value) < 1e-9
  return { text: String(rounded), rel: exact ? '=' : '\\approx' }
}

/** A coordinate label for a diagram: 2 decimals at most, real minus sign. */
function num(v) {
  const r = Number(v.toFixed(2))
  return (r < 0 ? '−' : '') + Math.abs(r)
}

/** A diagram label for the coordinate pair (a, b). */
function pair(a, b) {
  return `(${num(a)}, ${num(b)})`
}

/** The binomial coefficient "n choose k". */
function binom(n, k) {
  if (k < 0 || k > n) return 0
  let r = 1
  for (let i = 1; i <= k; i++) r = (r * (n - k + i)) / i
  return Math.round(r)
}

/** Polygon names by side count. */
const POLYGON_NAMES = {
  3: 'triangle',
  4: 'square',
  5: 'pentagon',
  6: 'hexagon',
  7: 'heptagon',
  8: 'octagon',
  9: 'nonagon',
  10: 'decagon',
  11: 'hendecagon',
  12: 'dodecagon',
}

/** A `seq` block: the value at each dimension from fromDim to toDim. */
function sequence(label, fromDim, toDim, current, valueAt) {
  const items = range(fromDim, toDim).map((d) => ({
    dim: d,
    value: valueAt(d),
  }))
  return { kind: 'seq', label, items, current }
}

/** A prose block. */
const p = (text) => ({ kind: 'p', text })
/** A smaller aside block. */
const note = (text) => ({ kind: 'note', text })
/** An equation block with its plain-English reading; `stack` puts the reading below. */
const eqread = (tex, reading, stack = false) => ({
  kind: 'eqread',
  tex,
  reading,
  stack,
})
/** A picture block; `spec` is laid out by src/ui/mathDiagrams.js. */
const diagram = (spec, caption) => ({ kind: 'diagram', diagram: spec, caption })

// ---------------------------------------------------------------------------
// Section 1: climbing
// ---------------------------------------------------------------------------

/** Ladder of the shape from `lo`D up to nD (only the last 5 steps). */
function ladderBlock({ type, sides, n, lo, names = {}, dashFrom, caption }) {
  const dims = range(lo, n).slice(-5)
  const items = dims.map((d) => ({
    label: `${d}D`,
    sub: names[d],
    diagram: {
      shape: { type, dim: d, sides },
      dashAxis: dashFrom && d >= dashFrom ? d - 1 : undefined,
    },
  }))
  const first = dims[0]
  const alt = `The shape drawn from ${first}D up to ${n}D, one picture per step. The ${n}D step is outlined.`
  return diagram(
    { type: 'ladder', items, current: items.length - 1, alt },
    caption,
  )
}

/** The "write the address down" part, shared by every shape. */
function addressBlocks(n, fromDim = Math.max(1, n - 2)) {
  const blocks = [
    p(
      "In numbers, a new direction is just **one more number** in every point's address:",
    ),
    {
      kind: 'eqlist',
      items: range(fromDim, n).map((d) => `\\text{${d}D:}\\ ${point(d)}`),
    },
  ]
  if (n === 4) {
    blocks.push(
      note(
        "You can't point in the 4th direction, but you can write it down. The math doesn't care whether you can picture it.",
      ),
    )
  } else if (n > 4) {
    blocks.push(
      note(
        `You can't point in the hidden directions $${x(4)}$ to $${x(n)}$, but you can write them down. They're colored to match the edges that run along them. The math doesn't care whether you can picture it.`,
      ),
    )
  } else {
    blocks.push(note('Every direction here is one you can see.'))
  }
  return blocks
}

/**
 * The standard "climb" section body: the move, the ladder, then the address.
 * Options:
 *   move    the sentence completing "Every step up uses the same move: ..."
 *   between blocks placed between the ladder and the address
 *   lead    replaces the opening sentence built from `move`
 *   minDim  the lowest dimension the address list may start at
 */
function climbBlocks(n, ladder, { move, between = [], lead, minDim = 1 } = {}) {
  return [
    p(lead ?? `Every step up uses the same move: **${move}**`),
    ladder,
    ...between,
    ...addressBlocks(n, Math.max(1, minDim, n - 2)),
  ]
}

// ---------------------------------------------------------------------------
// Section 3: reading the picture
// ---------------------------------------------------------------------------

function readingSection(n, spec, projection) {
  const heading = 'Reading the picture'
  const d = PROJECT_DISTANCE
  if (n <= 3) {
    return {
      heading,
      blocks: [
        p(
          n === 3
            ? 'Nothing is hidden here. All three numbers are directions you can see, so the screen shows the shape itself, with no flattening trick needed.'
            : `The missing numbers are set to $0$, so the ${n}D shape lies flat inside ordinary 3D space and is drawn as it is.`,
        ),
      ],
    }
  }

  const blocks = [
    p(
      "A cube drawn on paper looks like a small square inside a big one. The small square isn't smaller, it's the back face, farther away.",
    ),
    diagram(
      {
        type: 'paper',
        shape: { type: spec.type, dim: n, sides: spec.sides },
        projection:
          projection === 'orthographic' ? 'orthographic' : 'perspective',
        rightLabel: `${n}D shape on screen`,
        alt: `A cube flattened onto paper, shown as a small square inside a big square, next to the ${n}D shape flattened onto the screen.`,
      },
      `a 3D cube flattened to 2D  →  a ${n}D shape flattened to 3D`,
    ),
  ]

  if (projection === 'orthographic') {
    blocks.push(
      p(
        `This view is **orthographic**. It skips the sizing and simply drops the hidden numbers, so near and far copies land on top of each other${spec.type === 'hypercube' ? ', and the hypercube looks like a plain cube' : ''}:`,
      ),
      eqread(
        `${point(n)} \\;\\longrightarrow\\; (x_1, x_2, x_3)`,
        'just forget the hidden numbers: no sizing at all',
        true,
      ),
      note('Switch to perspective to see the hidden numbers turned into size.'),
    )
    return { heading, blocks }
  }

  // Perspective: real numbers from the normalized geometry.
  const verts = buildShape(spec.type, n, spec.sides).vertices
  const hi = Math.max(...verts.map((v) => v[n - 1]))
  const lo = Math.min(...verts.map((v) => v[n - 1]))
  const fHi = d / (d - hi)
  const fLo = d / (d - lo)
  const hiR = approx(hi)
  const loR = approx(Math.abs(lo))
  const fHiR = approx(fHi)
  const fLoR = approx(fLo)
  const bigger = Math.round((fHi / fLo - 1) * 100)
  const xn = x(n)

  blocks.push(
    p(
      `The screen does the same one level up. ${n === 4 ? 'The 4th number decides' : 'Each hidden number decides'} how big each point is drawn:`,
    ),
    eqread(
      `f = \\frac{d}{d - x_k}, \\qquad d = ${d}`,
      'bigger $x_k$ means closer, so drawn bigger',
      true,
    ),
  )
  if (n >= 5) {
    blocks.push(
      p(
        `With ${n - 3} hidden numbers, the same sizing is repeated for each of them, from $${xn}$ down to $${x(4)}$. Here is the first one, $${xn}$.`,
      ),
    )
  }
  const shrink =
    spec.type === 'hypercube'
      ? `First, a plain fact about the app: it shrinks every shape so its farthest corner is 1 from the center. So this hypercube's corners sit at $\\pm ${hiR.text}$ on screen, not $\\pm 1$.`
      : `First, a plain fact about the app: it shrinks every shape so its farthest point is 1 from the center. So here $${xn}$ only runs from $-${loR.text}$ to $${hiR.text}$, not through the numbers in the equation above.`
  blocks.push(
    p(shrink),
    p('Now the real numbers:'),
    eqread(
      `${xn} ${hiR.rel} ${hiR.text} \\;\\Rightarrow\\; f = \\frac{${d}}{${d} - ${hiR.text}} ${fHiR.rel} ${fHiR.text}`,
      spec.type === 'hypercube'
        ? 'the big outer cube'
        : 'closer, so drawn bigger',
      true,
    ),
    eqread(
      `${xn} ${loR.rel} -${loR.text} \\;\\Rightarrow\\; f = \\frac{${d}}{${d} + ${loR.text}} ${fLoR.rel} ${fLoR.text}`,
      spec.type === 'hypercube'
        ? 'the small inner cube'
        : 'farther, so drawn smaller',
      true,
    ),
    p(
      spec.type === 'hypercube'
        ? `One looks about ${bigger}% bigger than the other, even though they're the same cube.`
        : `That's a ${bigger}% difference in size from the near end to the far end.`,
    ),
  )
  return { heading, blocks }
}

// ---------------------------------------------------------------------------
// Section 4: when it turns
// ---------------------------------------------------------------------------

function turningSection(n, spec) {
  const planes = makeAutoRotations(n).map(
    (r) => `(${x(r.i + 1)}, ${x(r.j + 1)})`,
  )
  const lamp =
    'Spin a cube in front of a lamp and its shadow stretches and swaps faces, even though the cube never changes.'
  const blocks = [
    p(
      n === 4
        ? `${lamp} Shape Change turns the shape in the plane of depth and the 4th number:`
        : `${lamp} Shape Change turns the shape in a chain of planes, $${planes.join(',\\ ')}$, and each one works the same way. Here is the first:`,
    ),
    eqread(
      `\\begin{aligned} x_3' &= x_3\\cos\\theta - ${x(4)}\\sin\\theta \\\\ ${x(4)}' &= x_3\\sin\\theta + ${x(4)}\\cos\\theta \\end{aligned}`,
      `depth ($x_3$) and $${x(4)}$ trade places as $\\theta$ grows. $x_1$ and $x_2$ don't change, so the shape telescopes in and out instead of spinning left–right`,
      true,
    ),
    diagram(
      {
        type: 'strip',
        shape: { type: spec.type, dim: n, sides: spec.sides },
        plane: [2, 3],
        angles: [0, 30, 60, 90],
        alt: `Four real frames of the ${n}D shape turning in the x3, x4 plane, at 0, 30, 60 and 90 degrees, drawn with the app's perspective.`,
      },
      'four real frames of the turn, projected the way the app does',
    ),
  ]
  if (n >= 5) {
    blocks.push(
      note(
        `At ${n}D the other planes in the chain, ${planes
          .slice(1)
          .map((s) => `$${s}$`)
          .join(
            ', ',
          )}, turn the same way, each pair of numbers trading places.`,
      ),
    )
  }
  blocks.push(
    note(
      `Shape Change also gently stretches each hidden number in and out, by up to ${Math.round(HIDDEN_DEPTH_PULSE * 100)}%.`,
    ),
  )
  return { heading: 'When it turns', blocks }
}

// ---------------------------------------------------------------------------
// Glossary
// ---------------------------------------------------------------------------

const GLOSSARY = {
  pm: { tex: '\\pm 1', text: '"plus or minus 1": either $+1$ or $-1$.' },
  pow: {
    tex: '2^n',
    text: '2 multiplied by itself $n$ times: $2^3 = 2 \\cdot 2 \\cdot 2 = 8$.',
  },
  binom: {
    tex: '\\binom{n}{k}',
    text: '"$n$ choose $k$": the number of ways to pick $k$ things out of $n$, ignoring order. $\\binom{4}{2} = 6$.',
  },
  abs: {
    tex: '|x|',
    text: 'absolute value: the number without its sign. $|-3| = 3$.',
  },
  sq: {
    tex: 'x^2',
    text: '$x$ times itself: $3^2 = 9$.',
  },
  sqrt: {
    tex: '\\sqrt{x}',
    text: 'square root: the number that times itself gives $x$. $\\sqrt{9} = 3$.',
  },
  floor: {
    tex: '\\lfloor n/2 \\rfloor',
    text: '$n$ halved, then rounded down: $\\lfloor 7/2 \\rfloor = 3$.',
  },
  trig: {
    tex: '\\cos\\theta, \\sin\\theta',
    text: 'walk an angle $\\theta$ around a circle of radius 1, and you are at $(\\cos\\theta, \\sin\\theta)$.',
  },
  pi: {
    tex: '2\\pi',
    text: 'one full turn, measured in radians (the same as 360°). $\\pi$ is half a turn.',
  },
  times: {
    tex: 'A \\times B',
    text: 'a "product" shape: every combination of one point from $A$ and one from $B$.',
  },
  size: {
    tex: 'f,\\ d',
    text: '$f$ is how big a point is drawn. $d$ is the viewing distance the app uses.',
  },
}

function glossary(keys) {
  return {
    kind: 'glossary',
    items: [
      { tex: 'x_k', text: "the $k$-th number in a point's address." },
      ...keys.map((k) => GLOSSARY[k]),
    ],
  }
}

// ---------------------------------------------------------------------------
// Polytopes
// ---------------------------------------------------------------------------

const COPY_MOVE =
  'slide a copy of the shape in a brand-new direction, then join each corner to its copy.'

function hypercube(n, sides) {
  const names = {
    0: 'point',
    1: 'line',
    2: 'square',
    3: 'cube',
    4: 'tesseract',
  }
  const alias = {
    1: 'a line segment',
    2: 'a square',
    3: 'a cube',
    4: 'a tesseract',
  }
  const ladder = ladderBlock({
    type: 'hypercube',
    sides,
    n,
    lo: 0,
    names,
    dashFrom: 1,
    caption: 'dashed = the edges each new direction adds',
  })

  const rule = [
    p('The whole hypercube fits in one short rule:'),
    eqread(
      'x_k = \\pm 1',
      "every number in a corner's address is either $+1$ or $-1$",
    ),
  ]
  if (n >= 2) {
    rule.push(
      p(
        `Here it is on a square. Two numbers, each $\\pm 1$, give 4 corners. Corners joined by an edge **differ in exactly one number**:`,
      ),
      diagram(
        {
          type: 'flat',
          points: [
            { x: -1, y: -1, label: '(−1, −1)' },
            { x: 1, y: -1, label: '(+1, −1)' },
            { x: 1, y: 1, label: '(+1, +1)' },
            { x: -1, y: 1, label: '(−1, +1)' },
          ],
          edges: [
            [0, 1],
            [1, 2],
            [2, 3],
            [3, 0],
          ],
          highlight: [[0, 1]],
          alt: 'A square with each corner labeled by its two numbers, each plus or minus 1. The bottom edge is highlighted: only the first number changes.',
        },
        'highlighted edge: only the 1st number changes (−1 → +1)',
      ),
    )
  }
  if (n >= 4) {
    const cubeName = n === 4 ? 'cube' : `${n - 1}-cube`
    rule.push(
      p(
        n === 4
          ? 'Add a 4th number and the rule splits the tesseract into two cubes you can find on screen:'
          : `The last number, $${x(n)}$, splits the ${n}D hypercube into two ${cubeName}s you can find on screen:`,
      ),
      diagram(
        {
          type: 'split',
          shape: { type: 'hypercube', dim: n, sides },
          dashAxis: n - 1,
          callouts: [
            {
              axis: n - 1,
              sign: 1,
              title: `outer ${cubeName}`,
              sub: `all corners: x${sub(n)} = +1`,
            },
            {
              axis: n - 1,
              sign: -1,
              title: `inner ${cubeName}`,
              sub: `all corners: x${sub(n)} = −1`,
            },
          ],
          alt: `The ${n}D hypercube as drawn on screen, with the outer ${cubeName} marked as all corners with x${n} = +1 and the inner one as all corners with x${n} = -1.`,
        },
        `same ${cubeName} twice; the dashed edges are where only x${sub(n)} changes`,
      ),
    )
  }
  rule.push(
    eqread(
      '|x_k| \\le 1',
      'every number between $-1$ and $+1$: the solid block, inside filled in',
    ),
  )

  const pattern = [
    p(
      "The same rule works in every dimension, so counting is how you learn about shapes you can't picture.",
    ),
    {
      kind: 'counts',
      rows: [
        {
          label: 'Corners',
          tex: `2^n = 2^{${n}} = ${2 ** n}`,
          why: `2 choices ($+1$ or $-1$) for each of the ${n} numbers: ${Array(n).fill(2).join(' × ')} = ${2 ** n}.`,
        },
        {
          label: 'Edges',
          tex: `n \\cdot 2^{n-1} = ${n} \\cdot 2^{${n - 1}} = ${n * 2 ** (n - 1)}`,
          why:
            n === 1
              ? 'The one segment.'
              : `the old edges twice (once per copy), plus one new edge for every old corner.`,
        },
      ],
    },
    sequence('Corners, 1D to 8D', 1, 8, n, (d) => 2 ** d),
    p(
      "You don't need to picture 8D to know it has 256 corners. The pattern tells you.",
    ),
  ]

  return {
    title: `${n}D Hypercube`,
    subtitle: alias[n]
      ? `also called ${alias[n]}`
      : `also called the ${n}-cube`,
    symbols: ['pm', 'abs', 'pow'],
    climb: climbBlocks(n, ladder, { move: COPY_MOVE }),
    rule,
    patternHeading: 'The pattern keeps going',
    pattern,
  }
}

const SUBSCRIPTS = '₀₁₂₃₄₅₆₇₈₉'

/** A unicode subscript for a small number (for diagram text). */
function sub(k) {
  return String(k)
    .split('')
    .map((c) => SUBSCRIPTS[Number(c)])
    .join('')
}

function simplex(n, sides) {
  const alias = {
    1: 'a line segment',
    2: 'a triangle',
    3: 'a tetrahedron',
    4: 'a 5-cell',
  }
  const names = {
    0: 'point',
    1: 'line',
    2: 'triangle',
    3: 'tetrahedron',
    4: '5-cell',
  }
  const c = (1 - Math.sqrt(n + 1)) / n
  const c2 = (1 - Math.sqrt(3)) / 2
  const ladder = ladderBlock({
    type: 'simplex',
    sides,
    n,
    lo: 0,
    names,
    caption: 'each new corner is joined to every old one',
  })
  const cApprox = approx(c, 3)
  const rule = [
    p(
      `A simplex isn't one inequality, it's a recipe: **${n + 1} corners, every pair the same distance apart.** Take the points one step out along each axis, then add one more on the diagonal:`,
    ),
    eqread(
      `e_1, \\ e_2, \\ \\dots, \\ e_n, \\ (c, c, \\dots, c)`,
      'the $n$ points one step along each axis, plus one more on the diagonal',
      true,
    ),
    eqread(
      `c = \\frac{1 - \\sqrt{n+1}}{n} = \\frac{1 - \\sqrt{${n + 1}}}{${n}} ${cApprox.rel} ${cApprox.text}`,
      'the one value that puts the diagonal corner the same distance from all the others',
      true,
    ),
    p('Here is the 2D case, with the real numbers:'),
    diagram(
      {
        type: 'flat',
        points: [
          { x: 1, y: 0, label: '(1, 0)' },
          { x: 0, y: 1, label: '(0, 1)' },
          { x: c2, y: c2, label: pair(c2, c2) },
        ],
        edges: [
          [0, 1],
          [1, 2],
          [2, 0],
        ],
        alt: 'A triangle with corners labeled (1, 0), (0, 1) and about (-0.37, -0.37). Every pair of corners is the same distance apart.',
      },
      'three corners, every pair √2 apart: an equilateral triangle',
    ),
    p(
      `On screen, count ${n + 1} corners, each joined to every other one. Nothing else is needed.`,
    ),
  ]
  const pattern = [
    p("Counting is how you learn about shapes you can't picture."),
    {
      kind: 'counts',
      rows: [
        {
          label: 'Corners',
          tex: `n + 1 = ${n + 1}`,
          why: `each step up adds exactly one new corner.`,
        },
        {
          label: 'Edges',
          tex: `\\binom{n+1}{2} = \\binom{${n + 1}}{2} = ${binom(n + 1, 2)}`,
          why: 'every pair of corners is joined.',
        },
      ],
    },
    sequence('Corners, 1D to 8D', 1, 8, n, (d) => d + 1),
    p(
      'The 8D simplex has just 9 corners, and the pattern tells you every pair is joined.',
    ),
  ]
  return {
    title: `${n}D Simplex`,
    subtitle: alias[n]
      ? `also called ${alias[n]}`
      : `also called the ${n}-simplex`,
    symbols: ['sqrt', 'binom'],
    climb: climbBlocks(n, ladder, {
      move: 'add ONE new corner off in the new direction, and join it to every old corner.',
    }),
    rule,
    patternHeading: 'The pattern keeps going',
    pattern,
  }
}

function crossPolytope(n, sides) {
  const alias = {
    1: 'a line segment',
    2: 'a square (turned like a diamond)',
    3: 'an octahedron',
    4: 'a 16-cell',
  }
  const names = { 1: 'line', 2: 'diamond', 3: 'octahedron', 4: '16-cell' }
  const absSum =
    n <= 3
      ? axes(n)
          .map((a) => `|${a}|`)
          .join(' + ')
      : `|x_1| + |x_2| + \\dots + |${x(n)}|`
  const ladder = ladderBlock({
    type: 'crossPolytope',
    sides,
    n,
    lo: 1,
    names,
    caption: 'each new axis gets a pair of tips',
  })
  const rule = [
    p(
      'Put a pair of tips on every axis, one at $+1$ and one at $-1$, with every other number $0$, like the ends of crossed sticks:',
    ),
    eqread(
      '\\pm e_k = (0, \\dots, \\pm 1, \\dots, 0)',
      'a tip at $+1$ or $-1$ on one axis, and $0$ everywhere else',
      true,
    ),
    p(
      'Every pair of tips is joined by an edge, except opposite pairs like $+e_1$ and $-e_1$. In 2D that makes a diamond:',
    ),
    diagram(
      {
        type: 'flat',
        points: [
          { x: 1, y: 0, label: '(+1, 0)' },
          { x: 0, y: 1, label: '(0, +1)' },
          { x: -1, y: 0, label: '(−1, 0)' },
          { x: 0, y: -1, label: '(0, −1)' },
        ],
        edges: [
          [0, 1],
          [1, 2],
          [2, 3],
          [3, 0],
        ],
        alt: 'A diamond with tips labeled (+1, 0), (0, +1), (-1, 0) and (0, -1).',
      },
      'a tip on each side of the center, on each axis',
    ),
    p(
      'The solid shape is every point whose steps along the axes add up to at most 1:',
    ),
    eqread(
      `${absSum} \\le 1`,
      'within 1 of the center, if you can only walk along the axes',
      true,
    ),
    note(
      'Compare the three ways of being "within 1 of the center". Hypercube: $|x_k| \\le 1$ on each axis separately. Sphere: $x_1^2 + \\dots + x_n^2 = 1$, straight-line distance. Cross: $|x_1| + \\dots + |x_n| \\le 1$, walking along the axes.',
    ),
  ]
  const edgeRow =
    n === 1
      ? { label: 'Edges', tex: '1', why: 'The segment itself.' }
      : {
          label: 'Edges',
          tex: `2n(n-1) = 2 \\cdot ${n} \\cdot ${n - 1} = ${2 * n * (n - 1)}`,
          why: `each of the ${2 * n} tips joins every other tip except its opposite, so ${2 * n - 2} others, and each edge has 2 ends.`,
        }
  const pattern = [
    p("Counting is how you learn about shapes you can't picture."),
    {
      kind: 'counts',
      rows: [
        {
          label: 'Corners',
          tex: `2n = 2 \\cdot ${n} = ${2 * n}`,
          why: 'each step up adds a pair of tips, one at $+1$ and one at $-1$.',
        },
        edgeRow,
      ],
    },
    sequence('Corners, 1D to 8D', 1, 8, n, (d) => 2 * d),
    p(
      'The 8D version has only 16 corners, and the pattern tells you which ones are joined.',
    ),
  ]
  return {
    title: `${n}D Cross-Polytope`,
    subtitle: alias[n]
      ? `also called ${alias[n]}`
      : `also called the ${n}-orthoplex`,
    symbols: ['pm', 'abs', 'sq'],
    climb: climbBlocks(n, ladder, {
      move: 'add a new PAIR of tips on the new axis, one at +1 and one at \u22121, and join each tip to every old corner (not to each other).',
    }),
    rule,
    patternHeading: 'The pattern keeps going',
    pattern,
  }
}

function prism(n, s) {
  const poly = POLYGON_NAMES[s] || `${s}-gon`
  const Poly = poly[0].toUpperCase() + poly.slice(1)
  const m = n - 2
  const cube =
    m === 1 ? 'segment' : m === 2 ? 'square' : m === 3 ? 'cube' : `${m}D cube`
  const names = { 2: poly }
  const ladder = ladderBlock({
    type: 'prism',
    sides: s,
    n,
    lo: 2,
    names,
    dashFrom: 3,
    caption: `starts as a flat ${poly}; dashed = the edges each new direction adds`,
  })
  const ring = Array.from({ length: s }, (_, k) => {
    const a = (2 * Math.PI * k) / s
    return {
      x: Math.cos(a),
      y: Math.sin(a),
      label: s <= 6 ? pair(Math.cos(a), Math.sin(a)) : `k=${k}`,
    }
  })
  const rule = [
    p(
      `A prism is a polygon times a cube. The ${s} corners of the ${poly} sit evenly around a circle in the $(x_1, x_2)$ plane:`,
    ),
    eqread(
      `(x_1, x_2) = \\left(\\cos\\frac{2\\pi k}{${s}},\\ \\sin\\frac{2\\pi k}{${s}}\\right), \\quad k = 0, \\dots, ${s - 1}`,
      'walk around a circle in equal steps, and drop a corner at each stop',
      true,
    ),
    diagram(
      {
        type: 'flat',
        points: ring,
        edges: ring.map((_, k) => [k, (k + 1) % s]),
        alt: `A regular ${poly}, with its corners labeled ${s <= 6 ? 'by their two numbers' : 'by the step number k'}.`,
        height: 160,
      },
      `the ${poly}: corner k is ${s <= 6 ? 'labeled by its (x₁, x₂)' : 'k steps around the circle'}`,
    ),
  ]
  if (n >= 3) {
    rule.push(
      eqread(
        n === 3 ? 'x_3 = \\pm 1' : `x_3, \\dots, x_{${n}} = \\pm 1`,
        'every other number is $+1$ or $-1$, just like the hypercube',
      ),
      p(
        `So the ${poly} is copied to every corner of a ${cube}, and matching corners of neighboring copies are joined:`,
      ),
      eqread(
        `\\text{prism} = \\text{${poly}} \\times \\text{${cube}}`,
        `every combination of one point on the ${poly} and one point on the ${cube}`,
        true,
      ),
    )
  }
  const pattern = [
    p("Counting is how you learn about shapes you can't picture."),
    {
      kind: 'counts',
      rows: [
        {
          label: 'Corners',
          tex:
            n === 2
              ? `s = ${s}`
              : `s \\cdot 2^{n-2} = ${s} \\cdot ${2 ** m} = ${s * 2 ** m}`,
          why:
            n === 2
              ? 'the corners of the polygon.'
              : `${s} polygon corners in each of the ${2 ** m} copies.`,
        },
        {
          label: 'Edges',
          tex:
            n === 2
              ? `s = ${s}`
              : `s \\cdot 2^{n-2} + s(n-2) \\cdot 2^{n-3} = ${s * 2 ** m} + ${s * m * 2 ** (m - 1)} = ${s * 2 ** m + s * m * 2 ** (m - 1)}`,
          why:
            n === 2
              ? 'the sides of the polygon.'
              : m === 1
                ? `the ${poly}'s ${s} sides on both copies, plus ${s} edges joining matching corners.`
                : `the ${poly}'s ${s} sides in every copy, plus ${s} joining edges for each of the ${m * 2 ** (m - 1)} edges of the ${cube}.`,
        },
      ],
    },
    sequence('Corners, 2D to 8D', 2, 8, n, (d) => s * 2 ** (d - 2)),
  ]
  return {
    title: n === 2 ? `Regular ${Poly}` : `${n}D ${Poly} Prism`,
    subtitle:
      n === 2
        ? `a ${s}-sided polygon`
        : `a ${s}-sided polygon stretched through ${m} more dimension${m === 1 ? '' : 's'}`,
    symbols: ['pm', 'pow', 'trig', 'pi', 'times'],
    climb: climbBlocks(n, ladder, { move: COPY_MOVE, minDim: 2 }),
    rule,
    patternHeading: 'The pattern keeps going',
    pattern,
  }
}

// ---------------------------------------------------------------------------
// Curved surfaces
// ---------------------------------------------------------------------------

const COIL_NOTE =
  'The curved shapes at 4D and up are drawn as a 3D surface that is waved through the hidden directions. It is a stand-in, not the true shape: that would need far too many points to draw.'

function sphere(n, sides) {
  const names = { 2: 'circle', 3: 'sphere' }
  const ladder = ladderBlock({
    type: 'sphere',
    sides,
    n,
    lo: 2,
    names,
    caption: 'one new direction per step, always the same rule',
  })
  const sumSquares = (d) =>
    d <= 3
      ? `${range(1, d)
          .map((k) => `x_${k}^2`)
          .join(' + ')} = 1`
      : `x_1^2 + x_2^2 + \\dots + x_${d}^2 = 1`
  const climb = climbBlocks(n, ladder, {
    between: [
      p(
        'Run the climb backwards and you can see it. Cut a ball with a flat sheet and the cut is a circle. A flat creature living in that sheet would watch a ball pass through as a circle that grows, then shrinks. We would see a 4D ball pass through our space the same way: a ball that grows, then shrinks.',
      ),
      diagram(
        {
          type: 'slices',
          alt: 'Two rows of three pictures. Top: a circle that is small, then big, then small again, the slices of a 3D ball. Bottom: a sphere that is small, then big, then small again, the slices of a 4D ball.',
        },
        'a ball passing through: small, then big, then small again',
      ),
    ],
    lead: 'The sphere is easiest to understand going the other way. **Slice it: every slice of a sphere is a smaller sphere, one dimension down.**',
    minDim: 2,
  })
  const rule = [
    p(
      n === 2
        ? 'In 2D a sphere is just a circle. The whole shape fits in one short rule:'
        : 'The whole sphere fits in one short rule:',
    ),
    eqread(
      sumSquares(n),
      'every point is exactly 1 from the center. It is Pythagoras with one more square for each direction',
      true,
    ),
    diagram(
      {
        type: 'flat',
        circle: true,
        points: [{ x: 0.6, y: 0.8, label: '(0.6, 0.8)' }],
        edges: [],
        spokes: [0],
        alt: 'A circle with one point on it labeled (0.6, 0.8), joined to the center by a dashed line of length 1.',
        height: 160,
      },
      '0.6² + 0.8² = 0.36 + 0.64 = 1, so this point is on the circle',
    ),
  ]
  if (n >= 4) {
    rule.push(
      note(
        `What you see on screen is not the true ${n}D sphere. ${COIL_NOTE} So it is not quite the same distance from the center everywhere.`,
      ),
    )
  }
  const pattern = [
    p(
      'The rule just keeps adding one square per direction. So you can write the sphere down in dimensions nobody can draw:',
    ),
    {
      kind: 'eqlist',
      items: range(Math.max(2, n - 2), n).map(
        (d) => `\\text{${d}D:}\\ ${sumSquares(d)}`,
      ),
    },
    sequence('Squares in the rule, 2D to 8D', 2, 8, n, (d) => d),
  ]
  return {
    title: `${n}D Sphere`,
    subtitle:
      n === 2
        ? 'a circle'
        : n === 3
          ? 'the surface of a ball'
          : 'a sphere waved through hidden dimensions',
    symbols: ['sq'],
    climb,
    rule,
    patternHeading: 'The pattern keeps going',
    pattern,
  }
}

function torus(n, sides) {
  const { R, r } = TORUS
  const names = { 2: 'ring', 3: 'donut' }
  const ladder = ladderBlock({
    type: 'torus',
    sides,
    n,
    lo: 2,
    names,
    caption:
      'a ring, then a donut, then a donut waved through hidden directions',
  })
  const rule = []
  if (n === 2) {
    rule.push(
      p(
        'In 2D there is no room for a tube, so the torus is just the ring: a circle, every point at the same distance from the center.',
      ),
      eqread(
        '(x_1, x_2) = (\\cos u, \\sin u)',
        'walk an angle $u$ around the circle, from $0$ to $2\\pi$',
      ),
    )
  } else {
    rule.push(
      p(
        `A donut surface. Two angles pick a point on it: $u$ goes around the big ring and $v$ goes around the tube. $R = ${R}$ is the distance from the hole's center to the middle of the tube, and $r = ${r}$ is the tube's radius.`,
      ),
      eqread(
        '\\begin{aligned} x_1 &= (R + r\\cos v)\\cos u \\\\ x_2 &= (R + r\\cos v)\\sin u \\\\ x_3 &= r\\sin v \\end{aligned}',
        'carry a small circle ($v$) around a big circle ($u$)',
        true,
      ),
      eqread(
        '\\left(\\sqrt{x_1^2 + x_2^2} - R\\right)^2 + x_3^2 = r^2',
        "the same donut as one rule: every point is exactly $r$ from the ring's center circle",
        true,
      ),
    )
  }
  if (n >= 4) {
    rule.push(
      p(
        "Here is the big idea. In 4D the donut doesn't need to bend. With two more numbers you can use two separate circles, one in $(x_1, x_2)$ and one in $(x_3, x_4)$:",
      ),
      eqread(
        '(\\cos u,\\ \\sin u,\\ \\cos v,\\ \\sin v)',
        'a point is an angle on each circle. Every point is the same distance from the center, and nothing is stretched',
        true,
      ),
      diagram(
        {
          type: 'circles2',
          alt: 'Two separate circles side by side. The left is a circle in the x1, x2 plane with a point at angle u. The right is a circle in the x3, x4 plane with a point at angle v.',
        },
        'one angle on each circle picks one point of the 4D torus',
      ),
      note(`What you see on screen is not that flat torus. ${COIL_NOTE}`),
    )
  }
  const circles = (d) => Math.floor(d / 2)
  const pattern = [
    p(
      'Each extra pair of directions has room for one more separate circle. A point of the flat torus is just an angle on each circle, so the pattern tells you how it grows:',
    ),
    eqread(
      '\\text{circles} = \\lfloor n/2 \\rfloor',
      `${n} numbers make ${circles(n)} ${circles(n) === 1 ? 'circle' : 'circles'}, so a point is ${circles(n)} ${circles(n) === 1 ? 'angle' : 'angles'}`,
    ),
    sequence('Circles that fit, 2D to 8D', 2, 8, n, circles),
  ]
  return {
    title: `${n}D Torus`,
    subtitle:
      n === 2
        ? 'just a ring'
        : n === 3
          ? 'a donut surface'
          : 'a donut waved through hidden dimensions',
    symbols: ['trig', 'pi', 'sqrt', 'floor'],
    climb: climbBlocks(n, ladder, {
      move: 'take a circle and carry it around another circle.',
      minDim: 2,
    }),
    rule,
    patternHeading: 'The pattern keeps going',
    pattern,
  }
}

function mobius(n, sides) {
  const { R, halfWidth } = MOBIUS
  const ladder = diagram(
    {
      type: 'ladder',
      items: [
        { label: '2D', sub: 'a strip', diagram: { type: 'band' } },
        { label: '2D', sub: 'ends joined', diagram: { type: 'ring' } },
        {
          label: '3D',
          sub: 'half-twist',
          diagram: { shape: { type: 'mobius', dim: 3, sides } },
        },
      ],
      current: 2,
      alt: 'Three pictures: a flat strip, a flat ring made by joining its ends with no twist, and the Möbius strip, made with a half-twist. The Möbius strip is outlined.',
    },
    'a flat ring needs only 2 directions; the twist needs a 3rd',
  )
  return {
    title: 'Möbius Strip',
    subtitle: 'a band with one side and one edge',
    symbols: ['trig', 'pi'],
    climb: [
      p(
        'Some things need an extra dimension just to happen. The Möbius strip is one of them.',
      ),
      p(
        'The move is **take a strip, give it a half-twist, then join the ends.**',
      ),
      ladder,
      p(
        'In 2D the most you can do is join the ends with no twist, which gives a flat ring. The half-twist needs the 3rd direction.',
      ),
      // Keep the first two address blocks (the intro sentence and the list of
      // addresses) and drop the third, the closing note.
      ...addressBlocks(3, 1).slice(0, 2),
    ],
    rule: [
      p(
        `$t$ goes once around the loop ($0$ to $2\\pi$) and $s$ moves across the band's width ($-${halfWidth}$ to $${halfWidth}$). The loop's radius is $R = ${R}$.`,
      ),
      eqread(
        '\\begin{aligned} x_1 &= \\left(R + s\\cos\\tfrac{t}{2}\\right)\\cos t \\\\ x_2 &= \\left(R + s\\cos\\tfrac{t}{2}\\right)\\sin t \\\\ x_3 &= s\\sin\\tfrac{t}{2} \\end{aligned}',
        'a loop of radius $R$, with the width direction $s$ turning as you go',
        true,
      ),
      p(
        'The key is $\\tfrac{t}{2}$. While you go all the way around ($t$: $0 \\to 2\\pi$), the band only turns half a turn ($\\tfrac{t}{2}$: $0 \\to \\pi$). When you arrive back at the start, the band is upside down: the point at $s$ meets the point at $-s$. That is why it has one side and one edge.',
      ),
      note(
        'Without $x_3$ the $\\tfrac{t}{2}$ would have nowhere to turn. That is the third direction doing real work.',
      ),
    ],
    patternHeading: 'Needing a spare direction',
    pattern: [
      p(
        "Here's the same idea one level up. A flat creature can slide and spin an L as much as it likes, but it can never turn it into its mirror image. Lift it out through the 3rd direction, flip it over and set it back down, and it can.",
      ),
      diagram(
        {
          type: 'flip',
          alt: 'An L facing right, an arrow lifting it out of the flat page and over, and its mirror image, an L facing left.',
        },
        'stuck in 2D, easy with a 3rd direction',
      ),
      p(
        "We're in the same position. No amount of turning makes a left glove into a right glove in 3D. But with a 4th direction, you could lift it out, flip it over and set it back down as a right glove.",
      ),
    ],
  }
}

// Shape builders, keyed by shape type. Each takes (dim, sides) and returns the
// shape's content: { title, subtitle, symbols, climb, rule, patternHeading,
// pattern }, where `symbols` are the glossary keys the shape needs and the
// rest are the blocks of the matching sections.
const BUILDERS = {
  hypercube,
  simplex,
  crossPolytope,
  prism,
  sphere,
  torus,
  mobius,
}
