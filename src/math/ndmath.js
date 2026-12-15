/**
 * Rotation and projection for N-dimensional points.
 *
 * Points are plain arrays of coordinates. Nothing here mutates its input.
 *
 * - makeAutoRotations(dim) returns the rotations that drive Shape Change: the
 *   depth planes (2,3), (3,4), ..., (dim-2, dim-1). A plane that touches the
 *   screen's x or y axis is never returned, because turning x or y through a
 *   hidden axis reads as an ordinary spin, which belongs to the rigid 3D
 *   rotation in main.js. For dim <= 3 nothing is hidden, so it returns [].
 *   Each rotation is { i, j, angle, speed } with `angle` in radians (starting
 *   at 0) and `speed` in radians per second.
 * - advanceRotations(rotations, dtSeconds) adds speed * dt to each angle. It is
 *   used by scripts/bench-geometry.js; main.js advances the angles itself so it
 *   can pause them with the Shape Change toggle.
 * - rotatePoints(vertices, rotations) returns new points with each rotation
 *   applied in order. A rotation in plane (i, j) by angle a maps
 *     x_i' = x_i cos(a) - x_j sin(a)
 *     x_j' = x_i sin(a) + x_j cos(a)
 *   and is skipped for points that lack axis i or j.
 * - projectTo3D(vertices, mode, distance) reduces each point to [x, y, z].
 *   Orthographic mode drops every coordinate after the third. Perspective mode
 *   collapses one axis at a time, from the highest down to the fourth. For
 *   axis k it scales the remaining coordinates by
 *   f = distance / (distance - x_k), with x_k capped at 95% of the distance so
 *   the denominator stays positive.
 *   Points with fewer than three coordinates are padded with zeros.
 */

// Camera distance used for each perspective collapse in projectTo3D.
export const PROJECT_DISTANCE = 3

// Base angular rate of the morph planes, in radians per second.
const BASE_SPEED = 0.235

// One factor per depth plane, (2,3) through (6,7), in plane order. The factors
// are irrational-looking and unrelated to one another (built from sqrt(2),
// sqrt(3), sqrt(5) and pi), so no two planes share a rational speed ratio and
// the combined morph does not visibly repeat. They give speeds from about
// 0.097 to 0.185 rad/s.
const SPEED_FACTORS = [
  0.7854, //  pi / 4
  0.70711, // 1 / sqrt(2)
  0.61803, // (sqrt(5) - 1) / 2
  0.5236, //  pi / 6
  0.41421, // sqrt(2) - 1
]

export function makeAutoRotations(dim) {
  const rotations = []
  for (let i = 2; i + 1 < dim; i++) {
    rotations.push({
      i,
      j: i + 1,
      angle: 0,
      speed: BASE_SPEED * SPEED_FACTORS[(i - 2) % SPEED_FACTORS.length],
    })
  }
  return rotations
}

export function advanceRotations(rotations, dtSeconds) {
  for (let k = 0; k < rotations.length; k++) {
    rotations[k].angle += rotations[k].speed * dtSeconds
  }
}

export function rotatePoints(vertices, rotations) {
  const n = rotations.length

  // Compute sin/cos once per rotation rather than once per vertex.
  const cos = new Array(n)
  const sin = new Array(n)
  const ii = new Array(n)
  const jj = new Array(n)
  for (let k = 0; k < n; k++) {
    const r = rotations[k]
    cos[k] = Math.cos(r.angle)
    sin[k] = Math.sin(r.angle)
    ii[k] = r.i
    jj[k] = r.j
  }

  const out = new Array(vertices.length)
  for (let v = 0; v < vertices.length; v++) {
    const src = vertices[v]
    const len = src.length
    // Work on a copy so the input is never mutated.
    const p = src.slice()
    for (let k = 0; k < n; k++) {
      const i = ii[k]
      const j = jj[k]
      // Skip rotations that reference an axis this vertex does not have.
      if (i >= len || j >= len) continue
      const c = cos[k]
      const s = sin[k]
      const xi = p[i]
      const xj = p[j]
      p[i] = xi * c - xj * s
      p[j] = xi * s + xj * c
    }
    out[v] = p
  }
  return out
}

export function projectTo3D(vertices, mode, distance) {
  const out = new Array(vertices.length)

  for (let v = 0; v < vertices.length; v++) {
    const src = vertices[v]
    const len = src.length

    if (mode === 'perspective' && len > 3) {
      const coords = src.slice()
      const limit = distance * 0.95
      // Collapse one axis at a time, from the highest index down to 3.
      for (let k = len - 1; k >= 3; k--) {
        // Capping x_k keeps the denominator positive, so a point near or past
        // the viewing distance cannot blow up or flip sign.
        const xk = Math.min(coords[k], limit)
        const f = distance / (distance - xk)
        // Scale the axes that are still present; axis k is dropped.
        for (let m = 0; m < k; m++) {
          coords[m] *= f
        }
      }
      out[v] = [coords[0], coords[1], coords[2]]
    } else {
      // Orthographic mode, or a point with at most three coordinates: keep the
      // first three and pad with zeros.
      out[v] = [
        len > 0 ? src[0] : 0,
        len > 1 ? src[1] : 0,
        len > 2 ? src[2] : 0,
      ]
    }
  }
  return out
}
