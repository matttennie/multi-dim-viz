/**
 * Plain-language math for the Math panel.
 *
 *   explainShape({ type, dim, sides, projection }) -> {
 *     title    : string,
 *     subtitle : string,
 *     sections : Array<{ heading:string, blocks:Block[] }>,
 *   }
 *
 *   Block =
 *     { kind:'h',      text }              // small sub-heading
 *     { kind:'p',      text }              // prose; $...$ inline TeX, **bold**, *italic*
 *     { kind:'eq',     tex }               // a display equation
 *     { kind:'note',   text }              // smaller aside; $...$ allowed
 *     { kind:'counts', rows:[{ label, tex, why }] }
 *     { kind:'seq',    label, items:[{ dim, value }], current }
 *     { kind:'glossary', items:[{ tex, text }] }
 *
 * Pure data (no DOM, no KaTeX) so it can be tested against the real geometry.
 * The constants below mirror src/geometry/shapes.js and are checked against it
 * in tests/explain.test.js, so the equations shown are the ones being drawn.
 */
import { axisHex } from '../render/colors.js'
import { HIDDEN_DEPTH_PULSE } from './motion.js'
import { makeAutoRotations, PROJECT_DISTANCE } from './ndmath.js'

export const TORUS = Object.freeze({ R: 0.6, r: 0.3, coilAmp: 0.4 })
export const SPHERE = Object.freeze({ coilAmp: 0.35 })
export const MOBIUS = Object.freeze({ R: 0.7, halfWidth: 0.32 })

/**
 * The extra "coil" coordinate x_k (1-based, k >= 4) of the torus or sphere:
 * x_k = amp * fn(a*first + b*second), where (first, second) = (u, v) for the
 * torus and (theta, phi) for the sphere. The sphere also multiplies by sin(phi).
 */
export function coilTerm(k, baseAmp) {
  const h = k - 3 // 1, 2, 3, ...
  const amp = baseAmp / Math.sqrt(h)
  const freq = h + 1
  // shapes.js uses 0-based axis d = k - 1: odd d -> sin(freq*first + second),
  // even d -> cos(freq*second - first).
  return (k - 1) % 2 === 1
    ? { amp, fn: 'sin', a: freq, b: 1 }
    : { amp, fn: 'cos', a: -1, b: freq }
}

export function explainShape({ type, dim, sides, projection }) {
  const n = dim
  let shape
  switch (type) {
    case 'simplex':
      shape = simplex(n)
      break
    case 'crossPolytope':
      shape = crossPolytope(n)
      break
    case 'torus':
      shape = torus(n)
      break
    case 'mobius':
      shape = mobius()
      break
    case 'prism':
      shape = prism(n, sides)
      break
    case 'sphere':
      shape = sphere(n)
      break
    default:
      shape = hypercube(n)
  }
  return {
    title: shape.title,
    subtitle: shape.subtitle,
    sections: [
      coordinatesSection(n),
      ...shape.sections,
      viewSection(n, projection),
      { heading: 'Reading the symbols', blocks: [glossary(shape.symbols)] },
    ],
  }
}

// ---------------------------------------------------------------------------
// TeX helpers
// ---------------------------------------------------------------------------

/** x_k, colored like its edges when it is a hidden axis (k >= 4). */
function x(k) {
  return k >= 4 ? `\\textcolor{${axisHex(k - 1)}}{x_{${k}}}` : `x_{${k}}`
}

function axes(n) {
  return Array.from({ length: n }, (_, i) => x(i + 1))
}

function point(n) {
  return `(${axes(n).join(', ')})`
}

/** "x_4" or "x_4, x_5 and x_6" for prose. */
function hiddenList(n) {
  const hidden = []
  for (let k = 4; k <= n; k++) hidden.push(`$${x(k)}$`)
  if (hidden.length <= 1) return hidden.join('')
  return `${hidden.slice(0, -1).join(', ')} and ${hidden[hidden.length - 1]}`
}

export function binom(n, k) {
  if (k < 0 || k > n) return 0
  let r = 1
  for (let i = 1; i <= k; i++) r = (r * (n - k + i)) / i
  return Math.round(r)
}

/** Round for display; returns the TeX relation to use (= or ≈) as well. */
function approx(value, digits = 2) {
  const rounded = Number(value.toFixed(digits))
  const exact = Math.abs(rounded - value) < 1e-9
  return { text: String(rounded), rel: exact ? '=' : '\\approx' }
}

const ORDINAL_NAMES = {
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

function sequence(label, fromDim, toDim, current, valueAt) {
  const items = []
  for (let d = fromDim; d <= toDim; d++)
    items.push({ dim: d, value: valueAt(d) })
  return { kind: 'seq', label, items, current }
}

// ---------------------------------------------------------------------------
// Shared sections
// ---------------------------------------------------------------------------

function coordinatesSection(n) {
  const blocks = [
    {
      kind: 'p',
      text:
        n === 1
          ? 'A point in 1D is just one number:'
          : `A point in ${n}D is a list of ${n} numbers, one for each direction:`,
    },
    { kind: 'eq', tex: point(n) },
  ]
  if (n >= 4) {
    blocks.push({
      kind: 'p',
      text: `$x_1, x_2, x_3$ are the usual left–right, up–down and near–far. ${hiddenList(n)} ${n === 4 ? 'is a direction' : 'are directions'} at right angles to all of those, which we can't point to. ${n === 4 ? 'It is' : 'They are'} colored to match the edges and faces that run along ${n === 4 ? 'it' : 'them'}.`,
    })
  } else {
    blocks.push({
      kind: 'p',
      text: `Every direction here is one you can see, so nothing is hidden.`,
    })
  }
  return { heading: `Points in ${n}D`, blocks }
}

function viewSection(n, projection) {
  const d = PROJECT_DISTANCE
  if (n <= 3) {
    return {
      heading: 'Getting it onto your screen',
      blocks: [
        {
          kind: 'p',
          text:
            n === 3
              ? 'A 3D shape needs no extra math: the 3D renderer draws it the same way any 3D game would.'
              : `Missing coordinates are set to $0$, so the ${n}D shape sits flat inside ordinary 3D space and is drawn as is.`,
        },
      ],
    }
  }

  const planes = makeAutoRotations(n).map(
    (r) => `(${x(r.i + 1)}, ${x(r.j + 1)})`,
  )
  const near = d / (d - 0.5)
  const far = d / (d + 0.5)
  const blocks = [
    {
      kind: 'p',
      text: 'Two steps turn the hidden coordinates into something you can see: a rotation, then a projection.',
    },
    { kind: 'h', text: '1. Rotate (Shape Change)' },
    {
      kind: 'p',
      text: 'In higher dimensions you turn a shape *in a plane* (a pair of axes), not around an axis. Turning by an angle $\\theta$ in the $(x_i, x_j)$ plane changes just those two coordinates:',
    },
    {
      kind: 'eq',
      tex: "\\begin{aligned} x_i' &= x_i\\cos\\theta - x_j\\sin\\theta \\\\ x_j' &= x_i\\sin\\theta + x_j\\cos\\theta \\end{aligned}",
    },
    {
      kind: 'p',
      text: `${n}D has $\\binom{${n}}{2} = ${binom(n, 2)}$ such planes. Shape Change turns only the ${planes.length === 1 ? 'plane' : 'planes'} built from the depth axis $x_3$ and the hidden axes, $${planes.join(',\\ ')}$, so hidden coordinates slide into depth instead of spinning the picture. It also gently stretches each hidden coordinate in and out by up to ${Math.round(HIDDEN_DEPTH_PULSE * 100)}%.`,
    },
    { kind: 'h', text: '2. Project down to 3D' },
  ]

  if (projection === 'orthographic') {
    blocks.push(
      {
        kind: 'p',
        text: 'Orthographic (current): simply drop the hidden coordinates.',
      },
      { kind: 'eq', tex: `${point(n)} \\;\\longrightarrow\\; (x_1, x_2, x_3)` },
      {
        kind: 'p',
        text: "It's like a shadow cast by a light infinitely far away. Points that differ only in hidden coordinates land on top of each other.",
      },
      {
        kind: 'note',
        text: 'Perspective mode instead shrinks or grows each point depending on its hidden coordinates.',
      },
    )
  } else {
    blocks.push(
      {
        kind: 'p',
        text: `Perspective (current): hidden coordinates become *size*, the way far-away things look smaller. For each hidden axis, from $${x(n)}$ down to $${x(4)}$, every remaining coordinate is multiplied by`,
      },
      {
        kind: 'eq',
        tex: `f = \\frac{d}{d - x_k}, \\qquad d = ${d}`,
      },
      {
        kind: 'p',
        text: `and then $x_k$ is dropped. A point with $${x(4)} = 0.5$ gets $f = \\frac{${d}}{${d} - 0.5} = ${near.toFixed(1)}$ (bigger, closer). One with $${x(4)} = -0.5$ gets $f = \\frac{${d}}{${d} + 0.5} \\approx ${far.toFixed(2)}$ (smaller, farther). That is why a 4D hypercube looks like a small cube inside a big one.`,
      },
      {
        kind: 'note',
        text: 'Orthographic mode instead just drops the hidden coordinates, with no change in size.',
      },
    )
  }
  return { heading: 'Getting it onto your screen', blocks }
}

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
  sqrt: {
    tex: '\\sqrt{x}',
    text: 'square root: the number that times itself gives $x$. $\\sqrt{9} = 3$.',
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
}

function glossary(keys) {
  return {
    kind: 'glossary',
    items: [
      {
        tex: 'x_k',
        text: 'the $k$-th coordinate of a point.',
      },
      ...keys.map((k) => GLOSSARY[k]),
    ],
  }
}

// ---------------------------------------------------------------------------
// Polytopes
// ---------------------------------------------------------------------------

function hypercube(n) {
  const names = {
    1: 'a line segment',
    2: 'a square',
    3: 'a cube',
    4: 'a tesseract',
  }
  const corner = Array.from({ length: n }, (_, i) =>
    i % 2 === 0 ? '+1' : '-1',
  ).join(', ')
  const counts = [
    {
      label: 'Corners',
      tex: `2^n = 2^{${n}} = ${2 ** n}`,
      why: `Each of the ${n} coordinates has 2 choices, $-1$ or $+1$.`,
    },
    {
      label: 'Edges',
      tex: `n \\cdot 2^{n-1} = ${n} \\cdot 2^{${n - 1}} = ${n * 2 ** (n - 1)}`,
      why: `Every corner has ${n} edge${n === 1 ? '' : 's'} (one per axis), and each edge touches 2 corners, so halve $${n} \\cdot 2^{${n}}$.`,
    },
  ]
  if (n >= 2) {
    counts.push({
      label: 'Square faces',
      tex: `\\binom{n}{2} \\cdot 2^{n-2} = ${binom(n, 2)} \\cdot ${2 ** (n - 2)} = ${binom(n, 2) * 2 ** (n - 2)}`,
      why:
        n === 2
          ? 'The square itself.'
          : `Pick the 2 axes the square lies in; ${n === 3 ? 'the remaining coordinate is' : `each of the other ${n - 2} coordinates is`} fixed at $\\pm 1$.`,
    })
  }
  return {
    title: `${n}D Hypercube`,
    subtitle: names[n]
      ? `also called ${names[n]}`
      : `also called the ${n}-cube`,
    symbols: ['pm', 'pow', 'binom', 'abs'],
    sections: [
      {
        heading: 'How it is built',
        blocks: [
          {
            kind: 'p',
            text: 'The square-and-cube family in any number of dimensions: every edge the same length, every corner a right angle. A corner has each coordinate at $-1$ or $+1$:',
          },
          { kind: 'eq', tex: `x_k = \\pm 1 \\quad \\text{for every } k` },
          {
            kind: 'p',
            text: `For example, $(${corner})$ is one corner. Two corners share an edge when they differ in exactly **one** coordinate.`,
          },
          {
            kind: 'p',
            text: `The solid shape, inside included, is every point with $|x_k| \\le 1$ on every axis.`,
          },
          {
            kind: 'note',
            text: `Going up a dimension: make two copies, one at $x_{${n + 1}} = -1$ and one at $+1$, then join matching corners. That's why the corner count doubles every time.`,
          },
        ],
      },
      {
        heading: 'Counting the parts',
        blocks: [
          { kind: 'counts', rows: counts },
          sequence('Corners, 1D to 8D', 1, 8, n, (d) => 2 ** d),
        ],
      },
    ],
  }
}

function simplex(n) {
  const names = {
    1: 'a line segment',
    2: 'a triangle',
    3: 'a tetrahedron',
    4: 'a 5-cell',
  }
  const c = (1 - Math.sqrt(n + 1)) / n
  const e1 = Array.from({ length: n }, (_, i) => (i === 0 ? 1 : 0)).join(', ')
  const counts = [
    {
      label: 'Corners',
      tex: `n + 1 = ${n + 1}`,
      why: `The ${n} axis points plus the one diagonal point.`,
    },
    {
      label: 'Edges',
      tex: `\\binom{n+1}{2} = \\binom{${n + 1}}{2} = ${binom(n + 1, 2)}`,
      why: 'Every pair of corners is joined.',
    },
  ]
  if (n >= 2) {
    counts.push({
      label: 'Triangle faces',
      tex: `\\binom{n+1}{3} = \\binom{${n + 1}}{3} = ${binom(n + 1, 3)}`,
      why:
        n === 2
          ? 'The triangle itself.'
          : 'Every trio of corners is a triangle.',
    })
  }
  return {
    title: `${n}D Simplex`,
    subtitle: names[n]
      ? `also called ${names[n]}`
      : `also called the ${n}-simplex`,
    symbols: ['binom', 'sqrt'],
    sections: [
      {
        heading: 'How it is built',
        blocks: [
          {
            kind: 'p',
            text: `The simplest shape that fills ${n}D: ${n + 1} corners, each joined to every other, with every edge the same length.`,
          },
          {
            kind: 'p',
            text: `Start with the ${n} point${n === 1 ? '' : 's'} sitting 1 unit along each axis, like $e_1 = (${e1})$. Any two of them are $\\sqrt{2}$ apart.`,
          },
          {
            kind: 'p',
            text: 'Add one more corner on the diagonal, $(c, c, \\dots, c)$, choosing $c$ so it is also $\\sqrt{2}$ from all the others:',
          },
          {
            kind: 'eq',
            tex: `c = \\frac{1 - \\sqrt{n+1}}{n} = \\frac{1 - \\sqrt{${n + 1}}}{${n}} \\approx ${c.toFixed(3)}`,
          },
          {
            kind: 'note',
            text: 'Going up a dimension: add one new corner off in the new direction and join it to every old corner.',
          },
        ],
      },
      {
        heading: 'Counting the parts',
        blocks: [
          { kind: 'counts', rows: counts },
          sequence('Corners, 1D to 8D', 1, 8, n, (d) => d + 1),
        ],
      },
    ],
  }
}

function crossPolytope(n) {
  const names = {
    1: 'a line segment',
    2: 'a square (turned like a diamond)',
    3: 'an octahedron',
    4: 'a 16-cell',
  }
  const absSum = axes(n)
    .map((a) => `|${a}|`)
    .join(' + ')
  const counts = [
    {
      label: 'Corners',
      tex: `2n = 2 \\cdot ${n} = ${2 * n}`,
      why: 'One at $+1$ and one at $-1$ on each axis.',
    },
    n === 1
      ? {
          label: 'Edges',
          tex: '1',
          why: 'The segment itself.',
        }
      : {
          label: 'Edges',
          tex: `2n(n-1) = 2 \\cdot ${n} \\cdot ${n - 1} = ${2 * n * (n - 1)}`,
          why: `Each of the ${2 * n} corners joins every other corner except its opposite, that is $${2 * n} - 2 = ${2 * n - 2}$ others, and each edge has 2 ends.`,
        },
  ]
  if (n === 2) {
    counts.push({ label: 'Faces', tex: '1', why: 'The diamond itself.' })
  } else if (n >= 3) {
    counts.push({
      label: 'Triangle faces',
      tex: `2^3 \\binom{n}{3} = 8 \\cdot ${binom(n, 3)} = ${8 * binom(n, 3)}`,
      why: 'Pick 3 different axes, then $+$ or $-$ on each ($2 \\cdot 2 \\cdot 2 = 8$ ways).',
    })
  }
  return {
    title: `${n}D Cross-Polytope`,
    subtitle: names[n]
      ? `also called ${names[n]}`
      : `also called the ${n}-orthoplex`,
    symbols: ['pm', 'abs', 'binom', 'pow'],
    sections: [
      {
        heading: 'How it is built',
        blocks: [
          {
            kind: 'p',
            text: 'Put one corner at $+1$ and one at $-1$ on each axis, with every other coordinate $0$, like the tips of crossed sticks:',
          },
          {
            kind: 'eq',
            tex: `\\pm e_k = (0, \\dots, 0, \\pm 1, 0, \\dots, 0)`,
          },
          {
            kind: 'p',
            text: 'Every pair of corners is joined by an edge, except opposite pairs like $+e_1$ and $-e_1$.',
          },
          {
            kind: 'p',
            text: 'The solid shape is every point whose distances along the axes add up to at most 1:',
          },
          { kind: 'eq', tex: `${absSum} \\le 1` },
          {
            kind: 'note',
            text: `Compare: the hypercube is $|x_k| \\le 1$ on every axis, and the sphere is $x_1^2 + \\dots + x_n^2 = 1$. Same idea of "within 1 of the center", three different ways of measuring distance.`,
          },
        ],
      },
      {
        heading: 'Counting the parts',
        blocks: [
          { kind: 'counts', rows: counts },
          sequence('Corners, 1D to 8D', 1, 8, n, (d) => 2 * d),
        ],
      },
    ],
  }
}

function prism(n, s) {
  const poly = ORDINAL_NAMES[s] || `${s}-gon`
  const Poly = poly[0].toUpperCase() + poly.slice(1)
  const m = n - 2 // dimension of the cube the polygon is stretched along
  const cube =
    m === 1 ? 'segment' : m === 2 ? 'square' : m === 3 ? 'cube' : `${m}D cube`
  const built = [
    {
      kind: 'p',
      text: `The ${s} corners of a regular ${poly} sit evenly around a circle in the $(x_1, x_2)$ plane:`,
    },
    {
      kind: 'eq',
      tex: `(x_1, x_2) = \\left(\\cos\\frac{2\\pi k}{${s}},\\ \\sin\\frac{2\\pi k}{${s}}\\right), \\quad k = 0, 1, \\dots, ${s - 1}`,
    },
  ]
  if (n >= 3) {
    const rest = axes(n).slice(2).join(', ')
    built.push(
      {
        kind: 'p',
        text: `Each other coordinate, $${rest}$, is $\\pm 1$. So the ${poly} is copied to every corner of a ${cube}, and matching corners of neighboring copies are joined:`,
      },
      {
        kind: 'eq',
        tex: `\\text{prism} = \\text{${poly}} \\times \\text{${cube}}`,
      },
    )
  }
  const counts = [
    {
      label: 'Corners',
      tex:
        n === 2
          ? `s = ${s}`
          : `s \\cdot 2^{n-2} = ${s} \\cdot ${2 ** m} = ${s * 2 ** m}`,
      why:
        n === 2
          ? 'The corners of the polygon.'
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
          ? 'The sides of the polygon.'
          : m === 1
            ? `The ${poly}'s ${s} sides on both copies, plus ${s} edges joining matching corners.`
            : `The ${poly}'s ${s} sides in every copy, plus ${s} joining edges for each of the ${m * 2 ** (m - 1)} edges of the ${cube}.`,
    },
  ]
  return {
    title: n === 2 ? `Regular ${Poly}` : `${n}D ${Poly} Prism`,
    subtitle:
      n === 2
        ? `a ${s}-sided polygon`
        : `a ${s}-sided polygon stretched through ${m} more dimension${m === 1 ? '' : 's'}`,
    symbols: ['pm', 'pow', 'trig', 'pi', 'times'],
    sections: [
      { heading: 'How it is built', blocks: built },
      {
        heading: 'Counting the parts',
        blocks: [
          { kind: 'counts', rows: counts },
          sequence('Corners, 2D to 8D', 2, 8, n, (d) => s * 2 ** (d - 2)),
        ],
      },
    ],
  }
}

// ---------------------------------------------------------------------------
// Curved surfaces
// ---------------------------------------------------------------------------

function circleSection(what) {
  return {
    heading: 'How it is built',
    blocks: [
      {
        kind: 'p',
        text: `In 2D there is no room for ${what}, so it is just the circle: every point exactly 1 from the center.`,
      },
      { kind: 'eq', tex: 'x_1^2 + x_2^2 = 1' },
      {
        kind: 'p',
        text: 'Walking around it by an angle $u$ from $0$ to $2\\pi$ gives the points',
      },
      { kind: 'eq', tex: '(x_1, x_2) = (\\cos u, \\sin u)' },
    ],
  }
}

/** One display line per extra coil coordinate, x_4 .. x_n. */
function coilLines(n, baseAmp, first, second, factor) {
  const lines = []
  for (let k = 4; k <= n; k++) {
    const t = coilTerm(k, baseAmp)
    const { text, rel } = approx(t.amp, 3)
    const arg =
      t.fn === 'sin'
        ? `${t.a}${first} + ${second}`
        : `${t.b}${second} - ${first}`
    lines.push(`${x(k)} &${rel} ${text}\\,${factor}\\${t.fn}(${arg})`)
  }
  return `\\begin{aligned} ${lines.join(' \\\\ ')} \\end{aligned}`
}

function torus(n) {
  const { R, r, coilAmp } = TORUS
  if (n === 2) {
    return {
      title: '2D Torus',
      subtitle: 'just a ring',
      symbols: ['trig', 'pi'],
      sections: [circleSection('the tube')],
    }
  }
  const blocks = [
    {
      kind: 'p',
      text: 'A donut surface. Two angles, each from $0$ to $2\\pi$, pick a point on it: $u$ goes around the big ring and $v$ goes around the tube.',
    },
    {
      kind: 'eq',
      tex: '\\begin{aligned} x_1 &= (R + r\\cos v)\\cos u \\\\ x_2 &= (R + r\\cos v)\\sin u \\\\ x_3 &= r\\sin v \\end{aligned}',
    },
    {
      kind: 'p',
      text: `Here $R = ${R}$ is the distance from the center of the hole to the middle of the tube, and $r = ${r}$ is the tube's radius. The same surface as one equation: every point is exactly $r$ from the ring's center circle.`,
    },
    {
      kind: 'eq',
      tex: '\\left(\\sqrt{x_1^2 + x_2^2} - R\\right)^2 + x_3^2 = r^2',
    },
  ]
  if (n >= 4) {
    blocks.push(
      {
        kind: 'p',
        text: `In ${n}D the same donut gets a wave in each extra direction, so the surface coils through the hidden dimensions:`,
      },
      { kind: 'eq', tex: coilLines(n, coilAmp, 'u', 'v', '') },
      {
        kind: 'p',
        text: 'Each wave mixes $u$ and $v$, and going once around in either angle brings every wave back to where it started, so the surface still closes up.',
      },
      {
        kind: 'note',
        text: 'This is a coiled donut, not the "true" higher-dimensional torus. The true 4D one (the Clifford torus) is $(\\cos u, \\sin u, \\cos v, \\sin v)$: perfectly flat, with every point the same distance from the center. The coiled version is used because it stays light enough to draw at every dimension.',
      },
    )
  }
  return {
    title: `${n}D Torus`,
    subtitle:
      n === 3 ? 'a donut surface' : 'a donut coiled through hidden dimensions',
    symbols: ['trig', 'pi', 'sqrt'],
    sections: [{ heading: 'How it is built', blocks }],
  }
}

function sphere(n) {
  const { coilAmp } = SPHERE
  if (n === 2) {
    return {
      title: '2D Sphere',
      subtitle: 'a circle',
      symbols: ['trig', 'pi'],
      sections: [circleSection('a ball')],
    }
  }
  const blocks = [
    {
      kind: 'p',
      text: 'Every point exactly 1 from the center:',
    },
    { kind: 'eq', tex: 'x_1^2 + x_2^2 + x_3^2 = 1' },
    {
      kind: 'p',
      text: 'Like latitude and longitude: $\\varphi$ goes from the north pole ($0$) to the south pole ($\\pi$), and $\\theta$ goes around ($0$ to $2\\pi$).',
    },
    {
      kind: 'eq',
      tex: '(x_1, x_2, x_3) = (\\sin\\varphi\\cos\\theta,\\ \\sin\\varphi\\sin\\theta,\\ \\cos\\varphi)',
    },
    {
      kind: 'p',
      text: 'Why it works: $\\sin^2\\varphi\\,(\\cos^2\\theta + \\sin^2\\theta) + \\cos^2\\varphi = \\sin^2\\varphi + \\cos^2\\varphi = 1$.',
    },
  ]
  if (n >= 4) {
    blocks.push(
      {
        kind: 'p',
        text: `In ${n}D the same sphere gets a wave in each extra direction, so it coils through the hidden dimensions:`,
      },
      {
        kind: 'eq',
        tex: coilLines(n, coilAmp, '\\theta', '\\varphi', '\\sin\\varphi\\,'),
      },
      {
        kind: 'p',
        text: 'The $\\sin\\varphi$ factor shrinks each wave to $0$ at the poles, so the surface stays closed there.',
      },
      {
        kind: 'note',
        text: `This is a coiled sphere, not the "true" ${n}D sphere. That would be $x_1^2 + \\dots + x_{${n}}^2 = 1$, every point exactly 1 from the center, but drawing it in high dimensions takes far too many points. Because of the waves, the coiled version is not the same distance from the center everywhere.`,
      },
    )
  }
  return {
    title: `${n}D Sphere`,
    subtitle:
      n === 3
        ? 'the surface of a ball'
        : 'a sphere coiled through hidden dimensions',
    symbols: ['trig', 'pi'],
    sections: [{ heading: 'How it is built', blocks }],
  }
}

function mobius() {
  const { R, halfWidth } = MOBIUS
  return {
    title: 'Möbius Strip',
    subtitle: 'a band with one side and one edge',
    symbols: ['trig', 'pi'],
    sections: [
      {
        heading: 'How it is built',
        blocks: [
          {
            kind: 'p',
            text: `$t$ goes once around the loop ($0$ to $2\\pi$) and $s$ moves across the band's width ($-${halfWidth}$ to $${halfWidth}$). The loop's radius is $R = ${R}$.`,
          },
          {
            kind: 'eq',
            tex: '\\begin{aligned} x_1 &= \\left(R + s\\cos\\tfrac{t}{2}\\right)\\cos t \\\\ x_2 &= \\left(R + s\\cos\\tfrac{t}{2}\\right)\\sin t \\\\ x_3 &= s\\sin\\tfrac{t}{2} \\end{aligned}',
          },
          {
            kind: 'p',
            text: 'The key is $\\tfrac{t}{2}$. While you go all the way around ($t$: $0 \\to 2\\pi$), the band only turns half a turn ($\\tfrac{t}{2}$: $0 \\to \\pi$). So when you arrive back at the start, the band is upside down: the point at $s$ meets the point at $-s$.',
          },
          {
            kind: 'p',
            text: 'That half-twist is why it has only one side and one edge. Trace the edge with a finger and you\'ll cover both "edges" before returning.',
          },
          {
            kind: 'note',
            text: 'The twist needs a third direction to happen in, which is why this shape is fixed at 3D.',
          },
        ],
      },
    ],
  }
}
