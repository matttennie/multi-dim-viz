import * as THREE from 'three'
import { describe, expect, it } from 'vitest'

import {
  axisHex,
  colorForAxis,
  dominantAxis,
  dominantAxisOfFace,
} from '../src/render/colors.js'

describe('axis colors', () => {
  it('gives axes 0 to 2 one shared color', () => {
    expect(axisHex(1)).toBe(axisHex(0))
    expect(axisHex(2)).toBe(axisHex(0))
  })

  it('gives axes 3 to 7 five distinct colors, all different from the base', () => {
    const higher = [3, 4, 5, 6, 7].map(axisHex)
    expect(new Set(higher).size).toBe(5)
    expect(higher).not.toContain(axisHex(0))
  })

  it('returns a fresh THREE.Color on every call', () => {
    const first = colorForAxis(3)
    const second = colorForAxis(3)
    expect(first).toBeInstanceOf(THREE.Color)
    expect(first).not.toBe(second)
    expect(first.equals(second)).toBe(true)

    first.set('#000000')
    expect(colorForAxis(3).equals(second)).toBe(true)
  })
})

describe('dominantAxis', () => {
  it('picks the axis with the largest absolute difference', () => {
    expect(dominantAxis([0, 0, 0, 0], [0.2, -0.5, 0.1, 0.3])).toBe(1)
    expect(dominantAxis([1, 1, 1, 1], [1, 1, 1, -1])).toBe(3)
  })
})

describe('dominantAxisOfFace', () => {
  it('picks the axis with the largest spread across the face', () => {
    const wide = [
      [0, 0, 0, 0],
      [1, 0, 0, 0],
      [3, 0, 0, 0.5],
    ]
    expect(dominantAxisOfFace(wide, [0, 1, 2])).toBe(0)
  })

  it('resolves ties to the higher axis', () => {
    // A unit square in plane (1, 3) spreads equally along both axes.
    const square = [
      [0, 0, 0, 0],
      [0, 1, 0, 0],
      [0, 1, 0, 1],
      [0, 0, 0, 1],
    ]
    expect(dominantAxisOfFace(square, [0, 1, 2, 3])).toBe(3)
  })

  it('returns axis 0 for an empty face', () => {
    expect(dominantAxisOfFace([], [])).toBe(0)
  })
})
