/**
 * Lines mode renderer: draws the shape's edges as a THREE.LineSegments with
 * per-vertex colors.
 *
 * - build(shape) allocates the position and color buffers. Each edge gets the
 *   color of its dominant axis, taken from the un-rotated vertices so colors
 *   stay put while the shape turns.
 * - update(projected3D) rewrites the edge endpoint positions in place, with no
 *   per-frame allocation. `projected3D` is indexed like shape.vertices.
 * - object3D is the object to add to the scene.
 */
import * as THREE from 'three'
import { colorForAxis, dominantAxis } from './colors.js'

export class LinesRenderer {
  constructor() {
    this._geometry = new THREE.BufferGeometry()
    this._material = new THREE.LineBasicMaterial({ vertexColors: true })
    this._lineSegments = new THREE.LineSegments(this._geometry, this._material)

    this._edges = []
    this._positions = null // Float32Array, reused between frames

    // Positions change every frame, so three's cached bounding sphere would be
    // stale. The shape is always in view, so skip frustum culling.
    this._lineSegments.frustumCulled = false
  }

  get object3D() {
    return this._lineSegments
  }

  build(shape) {
    const edges = shape.edges || []
    const vertices = shape.vertices || []
    this._edges = edges

    const vertexCount = edges.length * 2
    const floatCount = vertexCount * 3

    // Reallocate the position buffer only when the edge count changes.
    if (!this._positions || this._positions.length !== floatCount) {
      this._positions = new Float32Array(floatCount)
      this._geometry.setAttribute(
        'position',
        new THREE.BufferAttribute(this._positions, 3),
      )
    }

    // Both endpoints of an edge share the color of its dominant axis.
    const colors = new Float32Array(floatCount)
    for (let i = 0; i < edges.length; i++) {
      const [a, b] = edges[i]
      const color = colorForAxis(dominantAxis(vertices[a], vertices[b]))
      const o = i * 6
      colors[o] = color.r
      colors[o + 1] = color.g
      colors[o + 2] = color.b
      colors[o + 3] = color.r
      colors[o + 4] = color.g
      colors[o + 5] = color.b
    }
    this._geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3))
  }

  update(projected3D) {
    const positions = this._positions
    if (!positions) return
    const edges = this._edges

    for (let i = 0; i < edges.length; i++) {
      const [a, b] = edges[i]
      const pa = projected3D[a]
      const pb = projected3D[b]
      const o = i * 6
      positions[o] = pa[0]
      positions[o + 1] = pa[1]
      positions[o + 2] = pa[2]
      positions[o + 3] = pb[0]
      positions[o + 4] = pb[1]
      positions[o + 5] = pb[2]
    }

    this._geometry.attributes.position.needsUpdate = true
  }
}
