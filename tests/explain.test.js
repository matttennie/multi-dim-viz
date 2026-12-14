import katex from 'katex'
import { describe, expect, it } from 'vitest'

import {
  buildShape,
  GEOMETRY_LIMITS,
  SHAPES,
  shapeLimits,
} from '../src/geometry/shapes.js'
import {
  coilTerm,
  explainShape,
  MOBIUS,
  SPHERE,
  TORUS,
} from '../src/math/explain.js'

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
      if (block.kind === 'eq') add(block.tex, where)
      else if (block.kind === 'p' || block.kind === 'note')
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

const TRIG = { sin: Math.sin, cos: Math.cos }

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

  it.each(cases)('$type $dim D, $sides sides', ({ type, dim, sides }) => {
    const shape = buildShape(type, dim, sides)
    const rows = countsRows(
      explainShape({ type, dim, sides, projection: 'perspective' }),
    )
    const byLabel = (label) => rows.find((r) => r.label === label)

    expect(lastNumber(byLabel('Corners').tex), 'corners').toBe(
      shape.vertices.length,
    )
    expect(lastNumber(byLabel('Edges').tex), 'edges').toBe(shape.edges.length)

    if (type !== 'prism') {
      const faceRows = rows.filter(
        (r) => r.label === 'Faces' || r.label.endsWith('faces'),
      )
      if (faceRows.length === 0) {
        expect(shape.faces.length, 'faces with no faces row').toBe(0)
      }
      for (const row of faceRows) {
        expect(lastNumber(row.tex), row.label).toBe(shape.faces.length)
      }
    }
  })
})

describe('curved-shape equations match the drawn geometry', () => {
  const segments = GEOMETRY_LIMITS.surfaceSegments

  it('torus: raw points + coilTerm reproduce buildShape', () => {
    const nu = segments * 2
    const nv = segments
    const { R, r, coilAmp } = TORUS
    for (const dim of range(3, 8)) {
      const raw = []
      for (let i = 0; i < nu; i++) {
        const u = (2 * Math.PI * i) / nu
        for (let j = 0; j < nv; j++) {
          const v = (2 * Math.PI * j) / nv
          const p = new Array(dim).fill(0)
          p[0] = (R + r * Math.cos(v)) * Math.cos(u)
          p[1] = (R + r * Math.cos(v)) * Math.sin(u)
          p[2] = r * Math.sin(v)
          for (let k = 4; k <= dim; k++) {
            const { amp, fn, a, b } = coilTerm(k, coilAmp)
            // shapes.js: odd 0-based axis -> sin(freq*u + v), even -> cos(freq*v - u)
            const d = k - 1
            const freq = d - 2 + 1
            const arg = d % 2 === 1 ? freq * u + v : freq * v - u
            expect(a * u + b * v, `torus k=${k} argument`).toBeCloseTo(arg, 12)
            p[d] = amp * TRIG[fn](a * u + b * v)
          }
          raw.push(p)
        }
      }
      expectSamePoints(
        buildShape('torus', dim, 2).vertices,
        normalize(raw),
        `torus ${dim}D`,
      )
    }
  })

  it('sphere: raw points + coilTerm reproduce buildShape', () => {
    const { coilAmp } = SPHERE
    for (const dim of range(3, 8)) {
      const raw = []
      const pole = (z) => {
        const p = new Array(dim).fill(0)
        p[2] = z
        return p
      }
      raw.push(pole(1))
      for (let i = 1; i <= segments - 1; i++) {
        const phi = (Math.PI * i) / segments
        for (let j = 0; j < segments; j++) {
          const theta = (2 * Math.PI * j) / segments
          const p = new Array(dim).fill(0)
          p[0] = Math.sin(phi) * Math.cos(theta)
          p[1] = Math.sin(phi) * Math.sin(theta)
          p[2] = Math.cos(phi)
          for (let k = 4; k <= dim; k++) {
            const { amp, fn, a, b } = coilTerm(k, coilAmp)
            // first = theta, second = phi
            const d = k - 1
            const freq = d - 2 + 1
            const arg = d % 2 === 1 ? freq * theta + phi : freq * phi - theta
            expect(a * theta + b * phi, `sphere k=${k} argument`).toBeCloseTo(
              arg,
              12,
            )
            p[d] = amp * Math.sin(phi) * TRIG[fn](a * theta + b * phi)
          }
          raw.push(p)
        }
      }
      raw.push(pole(-1))
      expectSamePoints(
        buildShape('sphere', dim, 2).vertices,
        normalize(raw),
        `sphere ${dim}D`,
      )
    }
  })

  // The coil lines shown to the learner, parsed back out of the TeX: each one
  // must name the same amplitude, function and frequencies as coilTerm.
  it.each([
    {
      type: 'torus',
      base: TORUS.coilAmp,
      line: /x_\{(\d)\}\} &(?:=|\\approx) ([\d.]+)\\,\\(sin|cos)\((?:(\d)u \+ v|(\d)v - u)\)/g,
    },
    {
      type: 'sphere',
      base: SPHERE.coilAmp,
      line: /x_\{(\d)\}\} &(?:=|\\approx) ([\d.]+)\\,\\sin\\varphi\\,\\(sin|cos)\((?:(\d)\\theta \+ \\varphi|(\d)\\varphi - \\theta)\)/g,
    },
  ])(
    '$type: displayed coil equations match coilTerm',
    ({ type, base, line }) => {
      for (const dim of range(4, 8)) {
        const content = explainShape({
          type,
          dim,
          sides: 2,
          projection: 'perspective',
        })
        const eqs = content.sections
          .flatMap((s) => s.blocks)
          .filter((b) => b.kind === 'eq' && b.tex.includes('aligned'))
          .map((b) => b.tex)
          .filter((tex) => tex.includes('\\sin(') || tex.includes('\\cos('))
        expect(eqs.length, `${type} ${dim}D coil block`).toBe(1)
        const lines = [...eqs[0].matchAll(line)]
        expect(lines.length, `${type} ${dim}D coil lines`).toBe(dim - 3)
        for (const m of lines) {
          const k = Number(m[1])
          const t = coilTerm(k, base)
          expect(Number(m[2]), `${type} k=${k} amp`).toBeCloseTo(t.amp, 3)
          expect(m[3], `${type} k=${k} fn`).toBe(t.fn)
          expect(Number(m[4] ?? m[5]), `${type} k=${k} freq`).toBe(
            t.fn === 'sin' ? t.a : t.b,
          )
        }
      }
    },
  )

  it('mobius: constants match buildMobius', () => {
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
