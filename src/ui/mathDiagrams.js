/**
 * Small SVG diagrams for the Math drawer.
 *
 *   layoutDiagram(spec) -> { width, height, label, items }
 *     Pure: turns a diagram spec (see the `diagram` block in
 *     src/math/explain.js) into a flat list of drawing primitives. No DOM, so
 *     it can be tested against every shape.
 *
 *   renderDiagram(spec) -> SVGElement
 *     Draws those primitives with createElementNS (no innerHTML).
 *
 * Top-level specs (`type` selects the layout; every one also carries `alt`,
 * the aria-label):
 *   ladder   { items:[{ label, sub?, diagram }], current }
 *            a row of cells, one per step, with the `current` cell outlined
 *   strip    { shape, plane:[i,j], angles:[degrees], projection? }
 *            frames of a real turn in the (i, j) plane; `projection` defaults
 *            to perspective
 *   split    { shape, callouts:[{ axis, sign, title, sub }], dashAxis? }
 *            the shape beside labels that point at the corner group with
 *            coordinate `sign` on `axis`; edges along `dashAxis` are dashed
 *   paper    { shape, projection, rightLabel }
 *            a cube drawn on paper next to the shape drawn on screen
 *   flat     { points:[{x,y,label?}], edges, highlight?, circle?, spokes?,
 *              height? }
 *            a labeled 2D figure; `highlight` lists edges to emphasize,
 *            `circle` draws the unit circle, `spokes` lists points joined to
 *            the center
 *   slices, circles2, flip
 *            small hand-built pictures that take no parameters
 *
 * Ladder-cell specs (the `diagram` of a ladder item, laid out by layoutIn):
 *   thumb    { shape:{type,dim,sides}, projection?, rotation?, dashAxis? }
 *            the real shape, built with buildShape, optionally turned, then
 *            projected with the app's own perspective and drawn from a fixed
 *            oblique camera. Edges use the app's axis colors; edges along
 *            `dashAxis` are dashed. A `shape.dim` of 0 is a single point.
 *   ring     a flat ring
 *   band     a flat strip
 */
import { buildShape } from '../geometry/shapes.js'
import { PROJECT_DISTANCE, projectTo3D, rotatePoints } from '../math/ndmath.js'
import { axisHex, dominantAxis } from '../render/colors.js'

const DIAGRAM_WIDTH = 400
// MUTED and ACCENT mirror --panel-fg-dim and --accent in src/style.css.
const MUTED = '#9aa0ad'
const WHITE = '#ffffff'
const ACCENT = '#5ad1ff'
// Most edges drawn for one shape; denser shapes are thinned to fit.
export const MAX_LINES = 1500
// Oblique camera: each unit of depth (z) shifts a point by this much in both
// screen x and screen y, so the 3D shape reads as a cube drawn on paper.
const OBLIQUE = 0.45
// Edge counts above which the strokes get thinner and fainter.
const DENSE_EDGES = 800
const MEDIUM_EDGES = 300

// --- primitives -----------------------------------------------------------
// Each factory returns a plain drawing-primitive object; `o` holds options.

const line = (x1, y1, x2, y2, o = {}) => ({
  t: 'line',
  x1,
  y1,
  x2,
  y2,
  stroke: o.stroke || axisHex(0),
  width: o.width || 1.6,
  dash: o.dash,
  opacity: o.opacity,
})
const circle = (cx, cy, r, o = {}) => ({
  t: 'circle',
  cx,
  cy,
  r,
  fill: o.fill || 'none',
  stroke: o.stroke,
  width: o.width || 1.6,
})
const ellipse = (cx, cy, rx, ry, o = {}) => ({
  t: 'ellipse',
  cx,
  cy,
  rx,
  ry,
  stroke: o.stroke || axisHex(0),
  width: o.width || 1.4,
  opacity: o.opacity,
})
const text = (x, y, s, o = {}) => ({
  t: 'text',
  x,
  y,
  s,
  fill: o.fill || MUTED,
  size: o.size || 11,
  anchor: o.anchor || 'middle',
})
const rect = (x, y, w, h, o = {}) => ({
  t: 'rect',
  x,
  y,
  w,
  h,
  rx: o.rx || 0,
  stroke: o.stroke || ACCENT,
})
const path = (d, o = {}) => ({
  t: 'path',
  d,
  stroke: o.stroke || axisHex(0),
  fill: o.fill || 'none',
  width: o.width || 1.8,
})
// A filled polygon; `points` is an SVG points string.
const poly = (points, o = {}) => ({ t: 'poly', points, fill: o.fill })

// --- real geometry --------------------------------------------------------

const shapeCache = new Map()

function getShape({ type, dim, sides }) {
  const key = `${type}|${dim}|${sides}`
  let shape = shapeCache.get(key)
  if (!shape) {
    if (shapeCache.size > 64) shapeCache.clear()
    shape = buildShape(type, dim, sides)
    shapeCache.set(key, shape)
  }
  return shape
}

/** Fixed oblique camera: 3D point -> 2D (y flipped for the screen). */
function camera([x, y, z]) {
  return [x + OBLIQUE * z, -(y + OBLIQUE * z)]
}

/** The shape (optionally turned), projected with the app's math, in 2D. */
function project2D(spec) {
  const shape = getShape(spec.shape)
  const turned = spec.rotation
    ? rotatePoints(shape.vertices, spec.rotation)
    : shape.vertices
  const p3 = projectTo3D(
    turned,
    spec.projection || 'perspective',
    PROJECT_DISTANCE,
  )
  return { shape, pts: p3.map(camera) }
}

/**
 * A scale + center that fits every list of points in `box`. `centered` keeps
 * the model origin at the box center (so frames of one animation line up).
 */
function fitFor(lists, box, centered) {
  let minX = Infinity
  let maxX = -Infinity
  let minY = Infinity
  let maxY = -Infinity
  for (const pts of lists) {
    for (const [x, y] of pts) {
      if (x < minX) minX = x
      if (x > maxX) maxX = x
      if (y < minY) minY = y
      if (y > maxY) maxY = y
    }
  }
  if (!Number.isFinite(minX)) return { scale: 1, cx: 0, cy: 0 }
  const cx = centered ? 0 : (minX + maxX) / 2
  const cy = centered ? 0 : (minY + maxY) / 2
  const halfW = Math.max(maxX - cx, cx - minX, 1e-6)
  const halfH = Math.max(maxY - cy, cy - minY, 1e-6)
  const pad = 4
  const scale = Math.min(
    (box.w / 2 - pad) / halfW,
    (box.h / 2 - pad) / halfH,
    box.w * 0.45,
  )
  return { scale, cx, cy }
}

/**
 * Draws projected points as colored edges (and dots for small shapes) inside
 * `box`. Shapes with more than MAX_LINES edges are thinned by skipping edges.
 * Returns the primitives and `at`, which maps a projected point to screen
 * coordinates.
 */
function drawShape(shape, pts, fit, box, spec = {}) {
  const out = []
  const ox = box.x + box.w / 2
  const oy = box.y + box.h / 2
  const at = ([x, y]) => [
    ox + (x - fit.cx) * fit.scale,
    oy + (y - fit.cy) * fit.scale,
  ]
  const { vertices, edges } = shape
  const step = Math.max(1, Math.ceil(edges.length / MAX_LINES))
  const drawn = Math.ceil(edges.length / step)
  const width = drawn > DENSE_EDGES ? 0.6 : drawn > MEDIUM_EDGES ? 0.8 : 1.5
  const opacity = drawn > DENSE_EDGES ? 0.6 : drawn > MEDIUM_EDGES ? 0.75 : 1
  for (let e = 0; e < edges.length; e += step) {
    const [a, b] = edges[e]
    const axis = dominantAxis(vertices[a], vertices[b])
    const [x1, y1] = at(pts[a])
    const [x2, y2] = at(pts[b])
    out.push(
      line(x1, y1, x2, y2, {
        stroke: axisHex(axis),
        width,
        opacity,
        dash: spec.dashAxis === axis ? '3 3' : undefined,
      }),
    )
  }
  if (vertices.length <= 40) {
    for (const p of pts) {
      const [x, y] = at(p)
      out.push(circle(x, y, 1.8, { fill: WHITE }))
    }
  }
  return { prims: out, at }
}

/** A shape thumbnail fitted into `box`; dim 0 is a single dot. */
function thumb(spec, box) {
  if (spec.shape.dim === 0) {
    return [circle(box.x + box.w / 2, box.y + box.h / 2, 3, { fill: WHITE })]
  }
  const { shape, pts } = project2D(spec)
  return drawShape(shape, pts, fitFor([pts], box, false), box, spec).prims
}

// --- diagram types --------------------------------------------------------

/**
 * A row of equal cells, one per step: a thumbnail above its label (and optional
 * sub-label), with the current step outlined.
 */
function ladder(spec) {
  const n = spec.items.length
  const cell = DIAGRAM_WIDTH / n
  const height = 122
  const items = []
  spec.items.forEach((item, i) => {
    const box = { x: i * cell + 4, y: 8, w: cell - 8, h: 78 }
    items.push(...layoutIn(item.diagram, box))
    const isCurrent = i === spec.current
    const cx = i * cell + cell / 2
    items.push(
      text(cx, 100, item.label, {
        fill: isCurrent ? WHITE : MUTED,
        size: isCurrent ? 12 : 11,
      }),
    )
    if (item.sub) items.push(text(cx, 114, item.sub, { size: 10 }))
  })
  const cx = spec.current * cell
  items.push(rect(cx + 2, 2, cell - 4, height - 4, { rx: 8 }))
  return { width: DIAGRAM_WIDTH, height, items }
}

/**
 * Frames of a real turn side by side, each labeled with its angle. All frames
 * share one scale, centered on the origin, so they line up.
 */
function strip(spec) {
  const n = spec.angles.length
  const cell = DIAGRAM_WIDTH / n
  const [i, j] = spec.plane
  const frames = spec.angles.map((deg) =>
    project2D({
      shape: spec.shape,
      projection: spec.projection,
      rotation: [{ i, j, angle: (deg * Math.PI) / 180 }],
    }),
  )
  const probe = { x: 0, y: 0, w: cell - 10, h: 84 }
  const fit = fitFor(
    frames.map((f) => f.pts),
    probe,
    true,
  )
  const items = []
  frames.forEach((frame, k) => {
    const box = { x: k * cell + 5, y: 6, w: cell - 10, h: 84 }
    items.push(...drawShape(frame.shape, frame.pts, fit, box).prims)
    items.push(text(k * cell + cell / 2, 106, `θ = ${spec.angles[k]}°`))
  })
  return { width: DIAGRAM_WIDTH, height: 116, items }
}

/**
 * The shape on the left; on the right, one callout per corner group whose
 * pointer line ends at that group's right-most corner. Assumes every callout
 * matches at least one vertex (true for the specs built in explain.js).
 */
function split(spec) {
  const height = 170
  const box = { x: 0, y: 4, w: 250, h: height - 8 }
  const { shape, pts } = project2D({
    shape: spec.shape,
    projection: 'perspective',
  })
  const fit = fitFor([pts], box, false)
  const drawn = drawShape(shape, pts, fit, box, { dashAxis: spec.dashAxis })
  const items = [...drawn.prims]
  const last = spec.shape.dim - 1
  spec.callouts.forEach((c, k) => {
    // The group's right-most corner is where the pointer line lands.
    let best = -1
    let bestX = -Infinity
    shape.vertices.forEach((v, idx) => {
      if (v[last] * c.sign > 0 && pts[idx][0] > bestX) {
        bestX = pts[idx][0]
        best = idx
      }
    })
    const ty = 44 + k * 66
    const [px, py] = drawn.at(pts[best])
    items.push(
      text(262, ty, c.title, { fill: axisHex(0), size: 12, anchor: 'start' }),
      text(262, ty + 16, c.sub, { fill: WHITE, size: 12, anchor: 'start' }),
      line(256, ty + 6, px + 3, py, { stroke: MUTED, width: 1 }),
    )
  })
  return { width: DIAGRAM_WIDTH, height, items }
}

/**
 * Left: a cube drawn on paper (a small square inside a big one, corners
 * joined by dashed lines). Right: the shape as drawn on screen.
 */
function paper(spec) {
  const items = []
  const cx = 95
  const cy = 56
  const outerHalf = 40 // half-side of the big square
  const innerHalf = 18 // half-side of the small square
  const outer = [
    [-outerHalf, -outerHalf],
    [outerHalf, -outerHalf],
    [outerHalf, outerHalf],
    [-outerHalf, outerHalf],
  ]
  const inner = outer.map(([x, y]) => [
    (x * innerHalf) / outerHalf,
    (y * innerHalf) / outerHalf,
  ])
  const outline = (pts) =>
    pts
      .map(([x, y], k) => `${k ? 'L' : 'M'}${cx + x} ${cy + y}`)
      .join(' ')
      .concat(' Z')
  items.push(path(outline(outer)), path(outline(inner)))
  outer.forEach(([x, y], k) =>
    items.push(
      line(cx + x, cy + y, cx + inner[k][0], cy + inner[k][1], {
        dash: '3 3',
      }),
    ),
  )
  items.push(text(cx, 116, 'cube on paper'))
  items.push(text(200, 60, '→', { size: 18 }))
  items.push(
    ...thumb(
      { shape: spec.shape, projection: spec.projection },
      { x: 225, y: 8, w: 150, h: 96 },
    ),
  )
  items.push(text(300, 116, spec.rightLabel))
  return { width: DIAGRAM_WIDTH, height: 126, items }
}

/**
 * A labeled 2D figure centered in the diagram. Labels sit just outside each
 * point, pushed away from the figure's center.
 */
function flat(spec) {
  const height = spec.height || 150
  const pts = spec.points
  const extent = Math.max(
    spec.circle ? 1 : 0,
    ...pts.map((p) => Math.max(Math.abs(p.x), Math.abs(p.y))),
  )
  const scale = Math.min(52, (height - 56) / (2 * extent))
  const cx = DIAGRAM_WIDTH / 2
  const cy = height / 2
  const toScreen = (p) => [cx + p.x * scale, cy - p.y * scale]
  // The figure's center, which labels are pushed away from.
  const mx = spec.circle ? 0 : pts.reduce((s, p) => s + p.x, 0) / pts.length
  const my = spec.circle ? 0 : pts.reduce((s, p) => s + p.y, 0) / pts.length
  const items = []
  if (spec.circle) {
    items.push(circle(cx, cy, scale, { stroke: axisHex(0) }))
  }
  const highlighted = new Set(
    (spec.highlight || []).map(([a, b]) => `${a}-${b}`),
  )
  for (const [a, b] of spec.edges) {
    const [x1, y1] = toScreen(pts[a])
    const [x2, y2] = toScreen(pts[b])
    const on = highlighted.has(`${a}-${b}`) || highlighted.has(`${b}-${a}`)
    items.push(
      line(x1, y1, x2, y2, {
        stroke: on ? WHITE : axisHex(0),
        width: on ? 3.2 : 1.6,
      }),
    )
  }
  for (const k of spec.spokes || []) {
    const [x, y] = toScreen(pts[k])
    items.push(line(cx, cy, x, y, { stroke: MUTED, width: 1.2, dash: '3 3' }))
  }
  pts.forEach((p) => {
    const [x, y] = toScreen(p)
    items.push(circle(x, y, 3.4, { fill: WHITE }))
    if (!p.label) return
    const dx = x - (cx + mx * scale)
    const dy = y - (cy - my * scale)
    const len = Math.hypot(dx, dy) || 1
    const ux = dx / len
    const uy = dy / len
    const anchor = Math.abs(ux) < 0.35 ? 'middle' : ux > 0 ? 'start' : 'end'
    items.push(
      text(x + ux * 10, y + uy * 12 + (uy > 0.35 ? 5 : 0), p.label, {
        fill: WHITE,
        size: 12,
        anchor,
      }),
    )
  })
  return { width: DIAGRAM_WIDTH, height, items }
}

/** Two rows of three circles: a 3D ball's slices, then a 4D ball's. */
function slices() {
  const items = [text(8, 14, '2D view of a 3D ball', { anchor: 'start' })]
  const xs = [90, 200, 310]
  const radii = [10, 30, 10]
  xs.forEach((x, k) => {
    items.push(circle(x, 56, radii[k], { stroke: axisHex(0) }))
  })
  items.push(text(145, 60, '→', { size: 16 }), text(255, 60, '→', { size: 16 }))
  items.push(text(8, 112, '3D view of a 4D ball', { anchor: 'start' }))
  xs.forEach((x, k) => {
    const r = radii[k]
    items.push(
      circle(x, 156, r, { stroke: axisHex(3) }),
      ellipse(x, 156, r, r * 0.35, { stroke: axisHex(3), opacity: 0.7 }),
    )
  })
  items.push(
    text(145, 160, '→', { size: 16 }),
    text(255, 160, '→', { size: 16 }),
  )
  return { width: DIAGRAM_WIDTH, height: 200, items }
}

/** Two separate circles, each with a point at its own angle (u and v). */
function circles2() {
  const items = []
  const cy = 62
  const r = 38
  const left = 105
  const right = 295
  const angleU = 0.9 // radians
  const angleV = 2.2
  items.push(
    circle(left, cy, r, { stroke: axisHex(0) }),
    circle(right, cy, r, { stroke: axisHex(3) }),
    line(left, cy, left + r * Math.cos(angleU), cy - r * Math.sin(angleU), {
      stroke: MUTED,
      width: 1.2,
      dash: '3 3',
    }),
    line(right, cy, right + r * Math.cos(angleV), cy - r * Math.sin(angleV), {
      stroke: MUTED,
      width: 1.2,
      dash: '3 3',
    }),
    circle(left + r * Math.cos(angleU), cy - r * Math.sin(angleU), 3.4, {
      fill: WHITE,
    }),
    circle(right + r * Math.cos(angleV), cy - r * Math.sin(angleV), 3.4, {
      fill: WHITE,
    }),
    text(left + 14, cy - 6, 'u', { fill: WHITE, size: 12, anchor: 'start' }),
    text(right - 22, cy - 6, 'v', { fill: WHITE, size: 12, anchor: 'end' }),
    text(200, cy + 4, '+', { size: 20 }),
    text(left, 118, 'a circle in (x₁, x₂)'),
    text(right, 118, 'a circle in (x₃, x₄)'),
  )
  return { width: DIAGRAM_WIDTH, height: 130, items }
}

/** A flat ring: two concentric circles filling `box`. */
function ring(box) {
  const cx = box.x + box.w / 2
  const cy = box.y + box.h / 2
  const r = Math.min(box.w, box.h) / 2 - 4
  return [
    circle(cx, cy, r, { stroke: axisHex(0) }),
    circle(cx, cy, r * 0.62, { stroke: axisHex(0) }),
  ]
}

/** A flat strip: a wide, short rectangle centered in `box`. */
function band(box) {
  const w = box.w - 12
  const h = Math.max(10, box.h * 0.26)
  const x = box.x + (box.w - w) / 2
  const y = box.y + (box.h - h) / 2
  return [
    path(`M${x} ${y} H${x + w} V${y + h} H${x} Z`, {
      stroke: axisHex(0),
      width: 1.4,
    }),
  ]
}

/** An L, an arc-and-arrowhead lifting it over, and its mirror image. */
function flip() {
  const items = []
  const letterL = (x, dir) => {
    const top = 28
    const bottom = 98
    return path(`M${x} ${top} L${x} ${bottom} L${x + dir * 38} ${bottom}`, {
      stroke: axisHex(0),
      width: 5,
    })
  }
  items.push(
    letterL(90, 1),
    letterL(310, -1),
    path('M130 40 Q200 -4 270 40', { stroke: axisHex(2), width: 1.6 }),
    poly('270,40 263.1,30.3 258.3,37.9', { fill: axisHex(2) }),
    text(200, 70, 'lift out through the 3rd direction', { size: 10.5 }),
    text(200, 84, 'and flip it over', { size: 10.5 }),
    text(90, 122, 'an L, facing right'),
    text(310, 122, 'its mirror image'),
  )
  return { width: DIAGRAM_WIDTH, height: 134, items }
}

// Top-level layouts by spec type.
const LAYOUTS = {
  ladder,
  strip,
  split,
  paper,
  flat,
  slices,
  circles2,
  flip,
}

/** Lays a ladder-cell spec (ring, band or thumb) out inside `box`. */
function layoutIn(spec, box) {
  if (spec.type === 'ring') return ring(box)
  if (spec.type === 'band') return band(box)
  return thumb(spec, box)
}

/** Lays out a diagram spec; throws on an unknown type. */
export function layoutDiagram(spec) {
  const make = LAYOUTS[spec.type]
  if (!make) throw new Error(`unknown diagram type: ${spec.type}`)
  return { ...make(spec), label: spec.alt }
}

// --- DOM ------------------------------------------------------------------

const SVG_NS = 'http://www.w3.org/2000/svg'

function svgEl(name, attrs, parent) {
  const node = document.createElementNS(SVG_NS, name)
  for (const key in attrs) {
    if (attrs[key] !== undefined) node.setAttribute(key, attrs[key])
  }
  parent.appendChild(node)
  return node
}

function drawPrimitive(p, svg) {
  const stroke = (extra) => ({
    stroke: p.stroke,
    'stroke-width': p.width,
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
    ...extra,
  })
  switch (p.t) {
    case 'line':
      svgEl(
        'line',
        stroke({
          x1: p.x1,
          y1: p.y1,
          x2: p.x2,
          y2: p.y2,
          'stroke-dasharray': p.dash,
          'stroke-opacity': p.opacity,
        }),
        svg,
      )
      break
    case 'circle':
      svgEl(
        'circle',
        stroke({
          cx: p.cx,
          cy: p.cy,
          r: p.r,
          fill: p.fill,
          stroke: p.stroke || 'none',
        }),
        svg,
      )
      break
    case 'ellipse':
      svgEl(
        'ellipse',
        stroke({
          cx: p.cx,
          cy: p.cy,
          rx: p.rx,
          ry: p.ry,
          fill: 'none',
          'stroke-opacity': p.opacity,
        }),
        svg,
      )
      break
    case 'rect':
      svgEl(
        'rect',
        {
          x: p.x,
          y: p.y,
          width: p.w,
          height: p.h,
          rx: p.rx,
          fill: 'none',
          stroke: p.stroke,
        },
        svg,
      )
      break
    case 'path':
      svgEl('path', stroke({ d: p.d, fill: p.fill }), svg)
      break
    case 'poly':
      svgEl('polygon', { points: p.points, fill: p.fill }, svg)
      break
    case 'text': {
      const node = svgEl(
        'text',
        {
          x: p.x,
          y: p.y,
          fill: p.fill,
          'font-size': p.size,
          'text-anchor': p.anchor,
          'font-family': 'system-ui, sans-serif',
        },
        svg,
      )
      node.textContent = p.s
      break
    }
  }
}

/** Builds the SVG element for a diagram spec. */
export function renderDiagram(spec) {
  const { width, height, items, label } = layoutDiagram(spec)
  const svg = document.createElementNS(SVG_NS, 'svg')
  svg.setAttribute('viewBox', `0 0 ${width} ${height}`)
  svg.setAttribute('role', 'img')
  svg.setAttribute('aria-label', label)
  svg.setAttribute('class', 'math-diagram')
  for (const p of items) drawPrimitive(p, svg)
  return svg
}
