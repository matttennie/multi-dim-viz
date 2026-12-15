import { describe, it, expect } from 'vitest'
import {
  createAdaptiveResolution,
  RESOLUTION_LEVELS,
} from '../src/render/adaptiveResolution.js'

const FAST = 16.7
const SLOW = 33.3
const FRAME_MS = 1000 / 62 // the app's throttle, as in main.js

// Feeds `ms` of steady frames; returns how many frames returned true.
function feed(ctl, intervalMs, ms) {
  let changes = 0
  for (let t = 0; t < ms; t += intervalMs) if (ctl.frame(intervalMs)) changes++
  return changes
}

// Rendered-frame intervals produced by the app's 60 fps throttle on a display
// refreshing at `hz` (same arithmetic as loop() in main.js).
function throttled(hz) {
  let now = 0
  let lastFrame = 0
  let lastRender = 0
  return () => {
    for (;;) {
      now += 1000 / hz
      const elapsed = now - lastFrame
      if (elapsed < FRAME_MS) continue
      lastFrame = now - (elapsed % FRAME_MS)
      const interval = now - lastRender
      lastRender = now
      return interval
    }
  }
}

function feedThrottled(ctl, next, ms) {
  for (let t = 0; t < ms;) {
    const i = next()
    t += i
    ctl.frame(i)
  }
}

// Deterministic pseudo-noise in [-1, 1].
function noise() {
  let s = 12345
  return () => {
    s = (s * 1103515245 + 12345) % 2147483648
    return (s / 2147483648) * 2 - 1
  }
}

describe('adaptiveResolution', () => {
  it('stays at full resolution on a steady 60 Hz stream', () => {
    const c = createAdaptiveResolution()
    expect(feed(c, FAST, 10000)).toBe(0)
    expect(c.scale).toBe(1)
  })

  it('does not mistake a 48 Hz display for a slow GPU', () => {
    const c = createAdaptiveResolution()
    expect(feed(c, 20.8, 10000)).toBe(0)
    expect(c.scale).toBe(1)
  })

  it('does not mistake a 30 Hz display for a slow GPU', () => {
    const c = createAdaptiveResolution()
    expect(feed(c, SLOW, 10000)).toBe(0)
    expect(c.scale).toBe(1)
  })

  it('steps down when frames turn late, down to the floor', () => {
    const c = createAdaptiveResolution()
    feed(c, FAST, 2000)
    let frames = 0
    while (c.scale === 1 && frames < 100) {
      c.frame(SLOW)
      frames++
    }
    expect(c.scale).toBeLessThan(1)
    expect(frames).toBeLessThanOrEqual(40)
    // Keeps stepping down while frames stay late, reaching the floor but never
    // going below it. (Once at the floor the slow pace is accepted as normal.)
    let lowest = c.scale
    for (let t = 0; t < 15000; t += SLOW) {
      c.frame(SLOW)
      lowest = Math.min(lowest, c.scale)
    }
    expect(lowest).toBe(RESOLUTION_LEVELS.at(-1))
  })

  it('climbs back up one level after about 2 s of calm', () => {
    const c = createAdaptiveResolution()
    feed(c, FAST, 2000)
    while (c.scale === 1) c.frame(SLOW)
    const lowered = c.scale
    let ms = 0
    while (c.scale === lowered && ms < 10000) {
      c.frame(FAST)
      ms += FAST
    }
    expect(c.scale).toBeGreaterThan(lowered)
    expect(ms).toBeGreaterThanOrEqual(2000)
    expect(ms).toBeLessThan(4000)
    feed(c, FAST, 20000)
    expect(c.scale).toBe(1)
  })

  it('backs off after failed probes, returning exactly one level each time', () => {
    const c = createAdaptiveResolution()
    feed(c, FAST, 2000)
    let t = 0
    let lateMs = 0
    let settled = false
    const attempts = []
    for (; t < 90000;) {
      const before = c.scale
      const interval = c.scale <= 0.75 ? FAST : SLOW
      if (interval > 25) lateMs += interval
      t += interval
      if (c.frame(interval) && c.scale > before) attempts.push(t)
      if (c.scale === 0.75) settled = true
      if (settled) expect(c.scale).toBeGreaterThanOrEqual(0.75)
    }
    expect(c.scale).toBeGreaterThanOrEqual(0.75)
    expect(attempts.length).toBeGreaterThanOrEqual(4)
    const gaps = attempts.slice(1).map((a, i) => a - attempts[i])
    for (let i = 1; i < gaps.length; i++) {
      expect(gaps[i]).toBeGreaterThan(gaps[i - 1])
    }
    expect(lateMs / t).toBeLessThan(0.1)
  })

  it('ignores isolated late frames', () => {
    const c = createAdaptiveResolution()
    feed(c, FAST, 2000)
    for (let i = 0; i < 600; i++) c.frame(i % 20 === 0 ? SLOW : FAST)
    expect(c.scale).toBe(1)
  })

  it('ignores two isolated 200 ms stalls', () => {
    const c = createAdaptiveResolution()
    feed(c, FAST, 2000)
    for (let i = 0; i < 300; i++) c.frame(i === 100 || i === 105 ? 200 : FAST)
    expect(c.scale).toBe(1)
  })

  it('ignores a pause in the stream', () => {
    const c = createAdaptiveResolution()
    feed(c, FAST, 2000)
    expect(c.frame(5000)).toBe(false)
    expect(feed(c, FAST, 3000)).toBe(0)
    expect(c.scale).toBe(1)
  })

  it('reset keeps the level but restarts the climb wait at 2 s', () => {
    const c = createAdaptiveResolution()
    feed(c, FAST, 2000)
    // Fail a few probes so the wait has grown well past 2 s.
    let failures = 0
    let last = c.scale
    for (let i = 0; i < 100000 && failures < 4; i++) {
      c.frame(c.scale <= 0.75 ? FAST : SLOW)
      if (last === 1 && c.scale === 0.75) failures++
      last = c.scale
    }
    expect(failures).toBe(4)
    c.reset()
    expect(c.scale).toBe(0.75)
    let ms = 0
    while (c.scale === 0.75 && ms < 20000) {
      c.frame(FAST)
      ms += FAST
    }
    expect(c.scale).toBe(1)
    expect(ms).toBeGreaterThanOrEqual(2000)
    expect(ms).toBeLessThan(4000)
  })

  for (const hz of [75, 144]) {
    it(`holds full resolution on a ${hz} Hz display behind the throttle`, () => {
      const c = createAdaptiveResolution()
      const next = throttled(hz)
      feedThrottled(c, next, 10000)
      expect(c.scale).toBe(1)
    })
  }

  it('climbs back on a 75 Hz display after a forced step down', () => {
    const c = createAdaptiveResolution()
    const next = throttled(75)
    feedThrottled(c, next, 3000)
    for (let i = 0; i < 100 && c.scale === 1; i++) c.frame(40)
    expect(c.scale).toBeLessThan(1)
    feedThrottled(c, next, 30000)
    expect(c.scale).toBe(1)
  })

  it('steps down for a mildly overloaded GPU on a 120 Hz display', () => {
    const c = createAdaptiveResolution()
    feed(c, FAST, 2000)
    feed(c, 25, 2000)
    expect(c.scale).toBeLessThan(1)
  })

  it('reaches the floor within 100 frames under heavy overload', () => {
    const c = createAdaptiveResolution()
    feed(c, FAST, 2000)
    for (let i = 0; i < 100; i++) c.frame(50)
    expect(c.scale).toBe(0.5)
  })

  it('tolerates timing jitter and still climbs back', () => {
    const c = createAdaptiveResolution()
    const n = noise()
    const jittered = () => FAST + 1.5 * n()
    for (let t = 0; t < 20000;) {
      const i = jittered()
      t += i
      c.frame(i)
    }
    expect(c.scale).toBe(1)
    for (let i = 0; i < 100 && c.scale === 1; i++) c.frame(40)
    expect(c.scale).toBeLessThan(1)
    for (let t = 0; t < 30000;) {
      const i = jittered()
      t += i
      c.frame(i)
    }
    expect(c.scale).toBe(1)
  })
  it('recovers when the frame rate is capped by something other than the GPU', () => {
    const c = createAdaptiveResolution()
    feed(c, FAST, 2000)
    let sawDrop = false
    let lateDrops = 0
    let last = c.scale
    let t = 0
    while (t < 40000) {
      c.frame(SLOW)
      t += SLOW
      if (c.scale < last) {
        sawDrop = true
        if (t > 30000) lateDrops++
      }
      last = c.scale
    }
    expect(sawDrop).toBe(true)
    expect(c.scale).toBe(1)
    expect(lateDrops).toBe(0)

    // The cap lifts: the fast rate is relearned, so a real overload is judged
    // against it and settles at the sustainable level.
    feed(c, FAST, 3000)
    for (let n = 0; n < 6000; n++) c.frame(c.scale > 0.75 ? SLOW : FAST)
    expect(c.scale).toBe(0.75)
  })

  it('stays at the floor when the GPU is too weak even there, probing rarely', () => {
    const c = createAdaptiveResolution()
    feed(c, FAST, 2000)
    let t = 0
    const attempts = []
    while (t < 60000) {
      const before = c.scale
      const interval = c.scale === 0.5 ? 25 : 40
      t += interval
      if (c.frame(interval) && c.scale > before) attempts.push(t)
    }
    expect(c.scale).toBe(0.5)
    expect(attempts.length).toBeGreaterThanOrEqual(3)
    const gaps = attempts.slice(1).map((a, i) => a - attempts[i])
    for (let i = 1; i < gaps.length; i++) {
      expect(gaps[i]).toBeGreaterThan(gaps[i - 1])
    }
  })
  it('backs off when a probe only turns slow after a second or so', () => {
    const c = createAdaptiveResolution()
    feed(c, FAST, 2000)
    // Force the first step down.
    while (c.scale === 1) c.frame(SLOW)
    let t = 0
    let sinceClimb = 0
    const attempts = []
    while (t < 60000) {
      const before = c.scale
      const interval = c.scale === 1 ? (sinceClimb < 1500 ? FAST : 22) : FAST
      t += interval
      sinceClimb += interval
      if (c.frame(interval) && c.scale > before) {
        attempts.push(t)
        sinceClimb = 0
      }
    }
    expect(attempts.length).toBeGreaterThanOrEqual(3)
    const gaps = attempts.slice(1).map((a, i) => a - attempts[i])
    for (let i = 1; i < gaps.length; i++) {
      expect(gaps[i]).toBeGreaterThan(gaps[i - 1])
    }
  })

  it('does not drop a second level for frames still draining after a step down', () => {
    const c = createAdaptiveResolution()
    feed(c, FAST, 2000)
    let stepped = false
    let after = 0
    let lowest = 1
    for (let n = 0; n < 3000; n++) {
      let interval = c.scale === 1 ? SLOW : FAST
      if (stepped && after < 35 && after % 9 === 4) interval = SLOW
      if (stepped) after++
      if (c.frame(interval) && !stepped) stepped = true
      lowest = Math.min(lowest, c.scale)
    }
    expect(stepped).toBe(true)
    expect(lowest).toBe(0.75)
    expect(c.scale).toBe(0.75)
  })
})
