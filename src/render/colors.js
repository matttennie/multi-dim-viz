/**
 * Maps dimensions to colors. Both render modes and the Math drawer share it,
 * so a given axis looks the same everywhere.
 *
 * - colorForAxis(axis) returns a THREE.Color and axisHex(axis) the same color
 *   as a hex string. Axes 0, 1 and 2 (the spatial axes) share one color; each
 *   of axes 3 to 7 has its own.
 * - dominantAxis(a, b) is the axis an edge runs along most.
 * - dominantAxisOfFace(vertices, face) is the same idea for a polygon.
 *
 * Renderers compute dominant axes from the un-rotated geometry, so colors stay
 * put while the shape turns.
 */
import * as THREE from 'three'

// Shared base color for the first three (spatial) axes: a clean bright cyan
// that reads crisply on pure black.
const BASE_AXIS_COLOR = '#7fe7ff'

// One hue per higher axis (3 to 7), each distinct from the others and from the
// base cyan, and bright enough to read against a black background.
const HIGHER_AXIS_COLORS = {
  3: '#ff5d8f', // vivid pink / magenta
  4: '#54e36a', // vivid green
  5: '#ffa726', // vivid orange
  6: '#b06bff', // vivid violet
  7: '#ffe14d', // vivid yellow
}

/**
 * Returns the color for an axis index: the shared base color for axes 0 to 2
 * (and anything outside 3 to 7), otherwise that axis's own hue. Each call
 * returns a new THREE.Color, so callers can modify it freely.
 */
export function colorForAxis(axisIndex) {
  return new THREE.Color(axisHex(axisIndex))
}

/** The palette entry for an axis, as a hex string. */
export function axisHex(axisIndex) {
  return axisIndex >= 3 && axisIndex <= 7
    ? HIGHER_AXIS_COLORS[axisIndex]
    : BASE_AXIS_COLOR
}

/** Returns the index of the axis along which the two vertices differ most. */
export function dominantAxis(vertexA, vertexB) {
  let best = 0
  let bestDiff = -Infinity
  const n = Math.min(vertexA.length, vertexB.length)
  for (let i = 0; i < n; i++) {
    const diff = Math.abs(vertexA[i] - vertexB[i])
    if (diff > bestDiff) {
      bestDiff = diff
      best = i
    }
  }
  return best
}

/**
 * Returns the dominant axis of a face: the dimension with the largest spread
 * (max - min) across the face's vertices. This extends dominantAxis() from an
 * edge to a polygon, and lets Planes mode color faces the way Lines mode
 * colors edges.
 *
 *   vertices    : number[][]  the base N-D vertices
 *   faceIndices : number[]    indices into `vertices` forming the face
 */
export function dominantAxisOfFace(vertices, faceIndices) {
  if (!faceIndices || faceIndices.length === 0) return 0
  const dim = vertices[faceIndices[0]].length
  let best = 0
  let bestSpread = -Infinity
  for (let a = 0; a < dim; a++) {
    let min = Infinity
    let max = -Infinity
    for (let k = 0; k < faceIndices.length; k++) {
      const x = vertices[faceIndices[k]][a]
      if (x < min) min = x
      if (x > max) max = x
    }
    const spread = max - min
    // On a tie the higher axis wins (>=). An axis-aligned face, such as a
    // hypercube square in plane (i, j), spreads equally along both axes;
    // preferring the higher one shows the highest dimension the face spans,
    // which gives Planes mode the same color variety as Lines mode.
    if (spread >= bestSpread) {
      bestSpread = spread
      best = a
    }
  }
  return best
}
