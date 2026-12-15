/**
 * Dev-only performance probe. Load it in a dev-server page, never from the app:
 *
 *   await import('/scripts/perf-probe.js')
 *
 * Exposes window.__perf (needs the dev-only window.__mdv hook from src/main.js):
 *   gpu(n = 20)            -> 'median/p90ms' GPU time per app frame, or 'no-data'
 *   cadence(ms = 2000)     -> real rAF rate, base interval, % of late frames
 *   headroom()             -> cadence while drawing the scene k extra times per
 *                             frame, until more than 25% of frames are late
 *   setShape(name, dim, sides) -> drives the real Shape / Dimensions / Sides controls
 *   mode('Lines'|'Planes') -> clicks the real mode button
 *   env()                  -> GPU renderer, MSAA samples, buffer size, resolution scale
 *
 * Numbers only mean something in a visible Chrome tab on real hardware.
 */

const mdv = window.__mdv
const gl = mdv.renderer.getContext()
const timerExt = gl.getExtension('EXT_disjoint_timer_query_webgl2')
const rawRaf = window.requestAnimationFrame.bind(window)

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

function percentile(sorted, p) {
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))]
}

function medianAndP90(values) {
  const sorted = [...values].sort((a, b) => a - b)
  return `${percentile(sorted, 0.5).toFixed(1)}/${percentile(sorted, 0.9).toFixed(1)}`
}

// Wrap requestAnimationFrame once: every app frame is bracketed by a GPU timer
// query, and optionally followed by extra renders to measure headroom.
let timing = false
let extraRenders = 0
const gpuMs = []
const pendingQueries = []

function collectFinishedQueries() {
  for (let i = pendingQueries.length - 1; i >= 0; i--) {
    const query = pendingQueries[i]
    if (!gl.getQueryParameter(query, gl.QUERY_RESULT_AVAILABLE)) continue
    const disjoint = gl.getParameter(timerExt.GPU_DISJOINT_EXT)
    if (!disjoint)
      gpuMs.push(gl.getQueryParameter(query, gl.QUERY_RESULT) / 1e6)
    gl.deleteQuery(query)
    pendingQueries.splice(i, 1)
  }
}

window.requestAnimationFrame = (callback) =>
  rawRaf((time) => {
    if (timerExt) collectFinishedQueries()
    let query = null
    if (timerExt && timing && pendingQueries.length < 8) {
      query = gl.createQuery()
      gl.beginQuery(timerExt.TIME_ELAPSED_EXT, query)
    }
    callback(time)
    for (let i = 0; i < extraRenders; i++)
      mdv.renderer.render(mdv.scene, mdv.camera)
    if (query) {
      gl.endQuery(timerExt.TIME_ELAPSED_EXT)
      pendingQueries.push(query)
    }
  })

async function gpu(n = 20) {
  if (!timerExt) return 'no-data'
  gpuMs.length = 0
  timing = true
  const start = performance.now()
  while (gpuMs.length < n + 4 && performance.now() - start < 6000)
    await sleep(40)
  timing = false
  // The first few results include warm-up, so drop them.
  return gpuMs.length > 4 ? `${medianAndP90(gpuMs.slice(4))}ms` : 'no-data'
}

function cadence(ms = 2000) {
  return new Promise((resolve) => {
    const gaps = []
    const start = performance.now()
    let last = 0
    function onFrame(time) {
      if (last) gaps.push(time - last)
      last = time
      if (performance.now() - start < ms) return void rawRaf(onFrame)
      const sorted = [...gaps].sort((a, b) => a - b)
      const base = percentile(sorted, 0.1)
      const late = gaps.filter((g) => g > base * 1.4).length
      resolve({
        fps: Math.round((gaps.length * 1000) / (performance.now() - start)),
        baseMs: +base.toFixed(1),
        latePct: Math.round((late / gaps.length) * 100),
      })
    }
    rawRaf(onFrame)
  })
}

async function headroom() {
  const out = []
  for (const k of [1, 2, 3, 4, 6, 8]) {
    extraRenders = k - 1
    await sleep(300)
    const c = await cadence(1200)
    out.push(`x${k} ${c.fps}fps base ${c.baseMs}ms late ${c.latePct}%`)
    if (c.latePct > 25) break
  }
  extraRenders = 0
  return out.join(' | ')
}

function byLabel(selector, label) {
  return [...document.querySelectorAll(selector)].find(
    (el) => el.getAttribute('aria-label') === label,
  )
}

async function setShape(name, dim, sides) {
  byLabel('[role="combobox"]', 'Shape').click()
  await sleep(150)
  const option = [...document.querySelectorAll('[role="option"]')].find(
    (o) => o.textContent.trim() === name,
  )
  option.click()
  await sleep(250)
  for (const [label, value] of [
    ['Dimensions', dim],
    ['Sides', sides],
  ]) {
    const input = byLabel('input', label)
    if (!input || input.disabled) continue
    input.focus()
    input.value = String(value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
    input.dispatchEvent(new Event('change', { bubbles: true }))
    input.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }),
    )
    input.blur()
    await sleep(250)
  }
  return `${mdv.state.type} ${mdv.state.dim}D sides=${mdv.state.sides}`
}

async function mode(label) {
  const button = [...document.querySelectorAll('button')].find(
    (b) => b.textContent.trim() === label,
  )
  button.click()
  await sleep(400)
}

function env() {
  const info = gl.getExtension('WEBGL_debug_renderer_info')
  return {
    gpu: info
      ? gl
          .getParameter(info.UNMASKED_RENDERER_WEBGL)
          .replace(/ANGLE \(|, Unspecified Version\)/g, '')
      : 'unknown',
    msaa: gl.getParameter(gl.SAMPLES),
    buffer: `${gl.drawingBufferWidth}x${gl.drawingBufferHeight}`,
    resolutionScale: mdv.resolution?.scale,
  }
}

window.__perf = { gpu, cadence, headroom, setShape, mode, env }
