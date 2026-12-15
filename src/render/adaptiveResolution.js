/**
 * Picks the render resolution so the app holds its frame rate.
 *
 * createAdaptiveResolution() -> {
 *   scale,             // getter: current multiplier of the max pixel ratio
 *                      // (starts at 1)
 *   frame(intervalMs), // call once per rendered frame with the ms since the
 *                      // previous rendered frame; returns true when `scale`
 *                      // changed
 *   reset(),           // the workload changed (shape, mode, resize, zoom
 *                      // out): forget recent history, keep the current level
 * }
 *
 * No DOM, no three, no clock: every duration comes from the intervals passed
 * in, so the behavior is deterministic and unit-testable.
 *
 * Why it works this way, in plain words:
 * - Under vsync a GPU with spare capacity and a GPU that is just keeping up both
 *   deliver one frame per refresh, so frame intervals cannot show how much room
 *   is left. We can only see overload. So we step the resolution down when
 *   frames run slow, and every so often probe one level back up; if the probe
 *   makes frames slow again we go back exactly one level and wait twice as long
 *   before the next probe.
 * - The display's rate is learned from the lowest average interval over a run of
 *   30 frames. An average over a run can never be shorter than the display's
 *   refresh interval, so it cannot undershoot it the way a single fast frame or
 *   a low percentile can. The 60 fps throttle makes frames on fast displays
 *   alternate short and long (about 16.1 ms on average), which the 60 fps floor
 *   absorbs. A 30 Hz or 48 Hz screen is thus not mistaken for a slow GPU.
 * - After a step down the GPU is still draining frames queued during the
 *   overload, so the next 40 frames are ignored. Every level change is itself a
 *   small hitch, so there are only three levels.
 * - A climb is a probe. If frames turn slow again within a few seconds (at
 *   least as long as the wait before the climb) the probe failed: go back one
 *   level and wait twice as long before the next one.
 * - If it is already at the lowest resolution and frames are still slow, the
 *   resolution is not the cause (a frame-rate cap, or a very weak GPU). The
 *   current pace is then accepted as expected, so it can climb back from there.
 * - Decisions use the average interval of recent frames relative to that
 *   expected interval ("slowdown"), not a count of late frames. A single stall
 *   counts as at most two frames, so one hitch is not a trend.
 */

// Render scale levels, as multipliers of the maximum pixel ratio. Index 0 is
// full resolution; stepping down moves toward the end of the list.
export const RESOLUTION_LEVELS = Object.freeze([1, 0.75, 0.5])

// --- Learning the display rate ---
// Floor on the expected frame interval: never expect better than 60 fps.
const MIN_EXPECTED_MS = 1000 / 60
// Frame intervals averaged to learn the display rate.
const RATE_FRAMES = 30
// A longer interval means the tab was paused; it is ignored.
const PAUSE_MS = 1000

// --- Judging slowdown ---
// Recent frame intervals that are judged together.
const WINDOW_FRAMES = 30
// One interval counts as at most this many expected intervals, so a single
// stall is not a trend.
const STALL_CAP = 2
// Slowdown (mean interval / expected interval) above which frames count as
// slow: about one frame in eight missed.
const SLOW = 1.12
// Slowdown at or below which frames count as calm.
const CALM = 1.05

// --- Stepping down ---
// Intervals needed in the window before a step down is allowed.
const MIN_FRAMES_TO_STEP_DOWN = 20
// Intervals ignored after a step down, while already-queued frames drain.
const SETTLE_DOWN_FRAMES = 40

// --- Climbing back ---
// Intervals ignored after a step up or a reset, while the canvas hitches.
const SETTLE_FRAMES = 6
// Calm time needed before probing one level up.
const CLIMB_AFTER_MS = 2000
// Cap on that wait, which doubles after each failed probe.
const CLIMB_AFTER_MAX_MS = 60000
// Shortest time after a step up during which a step down counts as a failed
// probe.
const PROBATION_MS = 4000

const mean = (values) => values.reduce((a, b) => a + b, 0) / values.length

export function createAdaptiveResolution() {
  let level = 0
  let fastest = Infinity // lowest rate-window average seen so far
  let rateWindow = [] // raw intervals, survives level changes and reset()
  let recent = [] // capped intervals the decisions are based on
  let settle = 0
  let calmMs = 0
  let climbAfterMs = CLIMB_AFTER_MS
  let probationMs = 0 // time left in which a step down counts as a failed probe

  function clearHistory() {
    recent = []
    calmMs = 0
  }

  function changeLevel(next, settleFrames) {
    level = next
    clearHistory()
    settle = settleFrames
    return true
  }

  function decide(intervalMs, inProbation) {
    if (fastest === Infinity) return false
    if (settle > 0) {
      settle--
      return false
    }

    const expected = Math.max(MIN_EXPECTED_MS, fastest)
    recent.push(Math.min(intervalMs, STALL_CAP * expected))
    if (recent.length > WINDOW_FRAMES) recent.shift()
    const slowdown = mean(recent) / expected

    if (recent.length >= MIN_FRAMES_TO_STEP_DOWN && slowdown > SLOW) {
      const last = RESOLUTION_LEVELS.length - 1
      if (level >= last) {
        // Already at the lowest resolution and still slow: resolution is not
        // the cause (a fps cap, or a very weak GPU). Accept this pace as the
        // expected one so the normal rules can climb back from here.
        if (
          recent.length >= WINDOW_FRAMES &&
          rateWindow.length === RATE_FRAMES
        ) {
          fastest = mean(rateWindow) // the one place `fastest` may go up
          clearHistory()
        }
        return false
      }
      if (inProbation) {
        // A failed probe: wait longer before trying again.
        climbAfterMs = Math.min(climbAfterMs * 2, CLIMB_AFTER_MAX_MS)
      }
      probationMs = 0
      return changeLevel(level + 1, SETTLE_DOWN_FRAMES)
    }

    if (level > 0 && recent.length >= WINDOW_FRAMES && slowdown <= CALM) {
      calmMs += intervalMs
      if (calmMs >= climbAfterMs) {
        // Probation lasts at least as long as the wait that preceded the climb.
        probationMs = Math.max(PROBATION_MS, climbAfterMs)
        return changeLevel(level - 1, SETTLE_FRAMES)
      }
    } else {
      calmMs = 0
    }
    return false
  }

  return {
    get scale() {
      return RESOLUTION_LEVELS[level]
    },

    frame(intervalMs) {
      if (intervalMs > PAUSE_MS) {
        rateWindow = []
        clearHistory()
        return false
      }

      rateWindow.push(intervalMs)
      if (rateWindow.length > RATE_FRAMES) rateWindow.shift()
      if (rateWindow.length === RATE_FRAMES) {
        fastest = Math.min(fastest, mean(rateWindow))
      }

      const inProbation = probationMs > 0
      if (inProbation) probationMs -= intervalMs
      const changed = decide(intervalMs, inProbation)
      if (inProbation && probationMs <= 0 && !changed) {
        climbAfterMs = CLIMB_AFTER_MS // the probe held
      }
      return changed
    },

    reset() {
      clearHistory()
      settle = SETTLE_FRAMES
      climbAfterMs = CLIMB_AFTER_MS
      probationMs = 0
    },
  }
}
