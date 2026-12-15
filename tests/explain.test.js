import katex from 'katex'
import { describe, expect, it } from 'vitest'

import {
  buildShape,
  GEOMETRY_LIMITS,
  MOBIUS,
  SHAPES,
  shapeLimits,
  TORUS,
} from '../src/geometry/shapes.js'
import { explainShape } from '../src/math/explain.js'
import { makeAutoRotations, PROJECT_DISTANCE } from '../src/math/ndmath.js'
import { layoutDiagram, MAX_LINES } from '../src/ui/mathDiagrams.js'

const PROJECTIONS = ['perspective', 'orthographic']

function range(lo, hi) {
  return Array.from({ length: hi - lo + 1 }, (_, i) => lo + i)
}

/** Every (type, dim, sides, projection) worth explaining. */
function allStates() {
  const states = []
  for (const meta of SHAPES) {
    const lim = shapeLimits(meta.value)
    const sidesValues = [...new Set([lim.sidesMin, lim.sidesMax])]
    for (const dim of range(lim.dimMin, lim.dimMax)) {
      for (const sides of sidesValues) {
        for (const projection of PROJECTIONS) {
          states.push({ type: meta.value, dim, sides, projection })
        }
      }
    }
  }
  return states
}

/** The $...$ segments of a prose string (odd pieces after splitting on $). */
function inlineTex(text) {
  const parts = text.split('$')
  expect(parts.length % 2, `unbalanced $ in: ${text}`).toBe(1)
  return parts.filter((_, i) => i % 2 === 1)
}

/** Every TeX string in an explanation, with a label for failure messages. */
function collectTex(content) {
  const found = []
  const add = (tex, where) => found.push({ tex, where })
  const prose = (text, where) =>
    inlineTex(text).forEach((tex) => add(tex, `${where}: $${tex}$`))

  for (const section of content.sections) {
    for (const block of section.blocks) {
      const where = `${section.heading} / ${block.kind}`
      if (block.kind === 'eqread') {
        add(block.tex, where)
        prose(block.reading, `${where} reading`)
      } else if (block.kind === 'eqlist') {
        block.items.forEach((tex) => add(tex, where))
      } else if (block.kind === 'p' || block.kind === 'note')
        prose(block.text, where)
      else if (block.kind === 'counts') {
        for (const row of block.rows) {
          add(row.tex, `${where} ${row.label}`)
          prose(row.why, `${where} ${row.label} why`)
        }
      } else if (block.kind === 'glossary') {
        for (const item of block.items) {
          add(item.tex, `${where} term`)
          prose(item.text, `${where} text`)
        }
      }
    }
  }
  return found
}

function countsRows(content) {
  return content.sections
    .flatMap((s) => s.blocks)
    .filter((b) => b.kind === 'counts')
    .flatMap((b) => b.rows)
}

/** The number after the last "=" (or the whole string when there is none). */
function lastNumber(tex) {
  const tail = tex.slice(tex.lastIndexOf('=') + 1).trim()
  expect(tail, `not a plain number: ${tex}`).toMatch(/^\d+$/)
  return Number(tail)
}

// Same centering + uniform scaling as finalize() in src/geometry/shapes.js.
function normalize(points) {
  const dim = points[0].length
  const c = new Array(dim).fill(0)
  for (const p of points) for (let i = 0; i < dim; i++) c[i] += p[i]
  for (let i = 0; i < dim; i++) c[i] /= points.length
  let maxSq = 0
  const centered = points.map((p) => {
    const q = p.map((value, i) => value - c[i])
    maxSq = Math.max(
      maxSq,
      q.reduce((s, value) => s + value * value, 0),
    )
    return q
  })
  const inv = 1 / Math.sqrt(maxSq)
  return centered.map((q) => q.map((value) => value * inv))
}

function expectSamePoints(actual, expected, label) {
  expect(actual.length, `${label} vertex count`).toBe(expected.length)
  for (let v = 0; v < expected.length; v++) {
    for (let k = 0; k < expected[v].length; k++) {
      const diff = Math.abs(actual[v][k] - expected[v][k])
      if (diff > 1e-9) {
        throw new Error(`${label}: vertex ${v} axis ${k} differs by ${diff}`)
      }
    }
  }
}

describe('explainShape content', () => {
  it('returns a title and sections for every control setting', () => {
    for (const state of allStates()) {
      const content = explainShape(state)
      const label = JSON.stringify(state)
      expect(content.title, label).toBeTruthy()
      expect(content.subtitle, label).toBeTruthy()
      expect(content.sections.length, label).toBeGreaterThan(0)
      for (const section of content.sections) {
        expect(section.heading, label).toBeTruthy()
        expect(section.blocks.length, label).toBeGreaterThan(0)
      }
    }
  })

  it('renders every TeX string with KaTeX in strict mode', () => {
    for (const state of allStates()) {
      const label = JSON.stringify(state)
      for (const { tex, where } of collectTex(explainShape(state))) {
        expect(
          () => katex.renderToString(tex, { throwOnError: true }),
          `${label} ${where}`,
        ).not.toThrow()
      }
    }
  })
})

describe('shown counts match the real geometry', () => {
  const cases = []
  for (const type of ['hypercube', 'simplex', 'crossPolytope']) {
    for (const dim of range(1, 8)) cases.push({ type, dim, sides: 0 })
  }
  for (const dim of range(2, 8)) {
    for (const sides of range(3, 12)) cases.push({ type: 'prism', dim, sides })
  }

  it.each(cases)('$type, $dim dims, $sides sides', ({ type, dim, sides }) => {
    const shape = buildShape(type, dim, sides)
    const rows = countsRows(
      explainShape({ type, dim, sides, projection: 'perspective' }),
    )
    const corners = rows.find((r) => r.label === 'Corners')
    const edges = rows.find((r) => r.label === 'Edges')
    expect(corners, 'a Corners row').toBeDefined()
    expect(edges, 'an Edges row').toBeDefined()

    expect(lastNumber(corners.tex), 'corners').toBe(shape.vertices.length)
    expect(lastNumber(edges.tex), 'edges').toBe(shape.edges.length)
  })
})

describe('curved-shape equations match the drawn geometry', () => {
  const segments = GEOMETRY_LIMITS.surfaceSegments

  it('torus 3D: the donut equation reproduces buildShape', () => {
    const nu = segments * 2
    const nv = segments
    const { R, r } = TORUS
    const raw = []
    for (let i = 0; i < nu; i++) {
      const u = (2 * Math.PI * i) / nu
      for (let j = 0; j < nv; j++) {
        const v = (2 * Math.PI * j) / nv
        raw.push([
          (R + r * Math.cos(v)) * Math.cos(u),
          (R + r * Math.cos(v)) * Math.sin(u),
          r * Math.sin(v),
        ])
      }
    }
    expectSamePoints(
      buildShape('torus', 3, 2).vertices,
      normalize(raw),
      'torus 3D',
    )
  })

  it('mobius: the band equation reproduces buildShape', () => {
    const nu = segments * 4
    const nv = 6
    const dim = 3
    const raw = []
    for (let i = 0; i < nu; i++) {
      const t = (2 * Math.PI * i) / nu
      for (let j = 0; j <= nv; j++) {
        const s = (j / nv - 0.5) * 2 * MOBIUS.halfWidth
        const rad = MOBIUS.R + s * Math.cos(t / 2)
        raw.push([rad * Math.cos(t), rad * Math.sin(t), s * Math.sin(t / 2)])
      }
    }
    expectSamePoints(
      buildShape('mobius', dim, 1).vertices,
      normalize(raw),
      'mobius',
    )
  })
})

describe('section structure', () => {
  it('has the dimension-first sections in order', () => {
    for (const state of allStates()) {
      const label = JSON.stringify(state)
      const headings = explainShape(state).sections.map((s) => s.heading)
      expect(headings[0], label).toBe(`Climbing to ${state.dim}D`)
      expect(headings[1], label).toBe('The shape as an equation')
      expect(headings[2], label).toBe('Reading the picture')
      expect(headings.at(-1), label).toBe('Symbols')
      const turns = state.dim >= 4 && state.type !== 'mobius'
      expect(headings.includes('When it turns'), label).toBe(turns)
    }
  })

  it('turns the plane the app really turns first: (x3, x4)', () => {
    for (const dim of range(4, 8)) {
      const first = makeAutoRotations(dim)[0]
      expect([first.i, first.j]).toEqual([2, 3])
      const content = explainShape({
        type: 'hypercube',
        dim,
        sides: 0,
        projection: 'perspective',
      })
      const turn = content.sections.find((s) => s.heading === 'When it turns')
      const strip = turn.blocks.find((b) => b.kind === 'diagram').diagram
      expect(strip.plane).toEqual([first.i, first.j])
    }
  })
})

describe('perspective numbers match the drawn geometry', () => {
  it.each(range(4, 8))('hypercube %iD', (dim) => {
    const content = explainShape({
      type: 'hypercube',
      dim,
      sides: 0,
      projection: 'perspective',
    })
    const reading = content.sections.find(
      (s) => s.heading === 'Reading the picture',
    )
    const prose = reading.blocks
      .map((b) => (b.kind === 'p' ? b.text : (b.tex ?? '')))
      .join(' ')
    // On screen the corners are +-1/sqrt(n), not +-1.
    const corner = 1 / Math.sqrt(dim)
    const shown = prose.match(/corners sit at \$\\pm ([\d.]+)\$/)
    expect(shown).not.toBeNull()
    expect(Number(shown[1])).toBeCloseTo(corner, 2)
    const verts = buildShape('hypercube', dim, 0).vertices
    expect(Math.max(...verts.map((v) => v[dim - 1]))).toBeCloseTo(corner, 9)

    const fs = [
      ...prose.matchAll(
        /\\frac\{3\}\{3 ([-+]) ([\d.]+)\} (?:=|\\approx) ([\d.]+)/g,
      ),
    ]
    expect(fs.length).toBe(2)
    const d = PROJECT_DISTANCE
    const [near, far] = fs
    expect(near[1]).toBe('-')
    expect(Number(near[2])).toBeCloseTo(corner, 2)
    expect(Number(near[3])).toBeCloseTo(d / (d - corner), 2)
    expect(far[1]).toBe('+')
    expect(Number(far[3])).toBeCloseTo(d / (d + corner), 2)
  })

  it('4D hypercube uses the plain numbers 1.2 and 0.86', () => {
    const content = explainShape({
      type: 'hypercube',
      dim: 4,
      sides: 0,
      projection: 'perspective',
    })
    const text = JSON.stringify(content.sections)
    expect(text).toContain('= 1.2')
    expect(text).toContain('\\approx 0.86')
  })
})

describe('diagrams', () => {
  function diagramsOf(content) {
    return content.sections
      .flatMap((s) => s.blocks)
      .filter((b) => b.kind === 'diagram')
  }

  it(
    'every diagram spec lays out, with alt text and bounded lines',
    { timeout: 60000 },
    () => {
      for (const state of allStates()) {
        const label = JSON.stringify(state)
        for (const block of diagramsOf(explainShape(state))) {
          const out = layoutDiagram(block.diagram)
          expect(block.diagram.alt, label).toBeTruthy()
          expect(out.label, label).toBeTruthy()
          expect(out.items.length, label).toBeGreaterThan(0)
          const lines = out.items.filter((i) => i.t === 'line').length
          // A ladder lays out up to five shapes, each capped at MAX_LINES.
          expect(lines, label).toBeLessThanOrEqual(MAX_LINES * 5)
          const bad = out.items.some((item) =>
            Object.values(item).some(
              (v) => typeof v === 'number' && !Number.isFinite(v),
            ),
          )
          expect(bad, label).toBe(false)
        }
      }
    },
  )

  it('lays out the 8D cases without runaway work', () => {
    const t0 = performance.now()
    for (const type of ['hypercube', 'prism', 'torus', 'sphere']) {
      const content = explainShape({
        type,
        dim: 8,
        sides: 12,
        projection: 'perspective',
      })
      for (const block of diagramsOf(content)) layoutDiagram(block.diagram)
    }
    // The MAX_LINES cap above is the real bound; this generous limit only
    // catches layout work that grows without bound, not ordinary CI slowness.
    expect(performance.now() - t0).toBeLessThan(5000)
  })
})
