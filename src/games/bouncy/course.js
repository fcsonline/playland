import { pick } from '../../lib/random.js'

/**
 * Bouncy's rules, with no drawing in them: the course of trampolines, and the
 * ball that hops along it. One hop always takes `hopTime` and always covers
 * exactly one gap, so the bounce keeps a steady beat and the player only ever
 * has to think about left and right.
 */

// World units. The ball stays at z = 0 and the course slides towards it.
export const GAP = 3.4 // distance between two trampolines
export const BALL_R = 0.42
export const X_LIMIT = 2.6 // how far the ball can go to either side
export const HOP_H = 2.1 // height of a bounce
const EDGE_GRACE = 0.24 // a landing this far past the rim still counts
const FALL_TIME = 0.75
const RESCUE_TIME = 1.3
const FALL_DEPTH = 5
const MAX_VX = 14
const FOLLOW = 16 // how eagerly the ball chases the finger

/** Everything that gets harder, gently, level by level. */
export function levelSpec(level) {
  const n = level - 1
  return {
    count: Math.min(30, 12 + n * 3), // trampolines to hit, the finish included
    hopTime: Math.max(0.64, 0.98 - n * 0.05),
    half: Math.max(0.68, 1.02 - n * 0.05), // trampoline radius
    step: Math.min(3, 1.5 + n * 0.25), // furthest sideways jump
    slide: n < 2 ? 0 : Math.min(0.5, 0.12 + n * 0.06), // share that slides about
  }
}

export function makeCourse(level) {
  const spec = levelSpec(level)
  const pads = [{ x: 0, half: 1.25, amp: 0, phase: 0, star: false, finish: false }]
  for (let i = 1; i <= spec.count; i++) {
    const finish = i === spec.count
    const prev = pads[i - 1].x
    const size = spec.step * (0.55 + Math.random() * 0.45)
    // Go whichever way there is room; with room on both sides, surprise them.
    const ways = [prev - size, prev + size].filter((x) => Math.abs(x) <= X_LIMIT - 0.3)
    const x = ways.length ? pick(ways) : prev > 0 ? prev - size : prev + size
    const slides = !finish && Math.random() < spec.slide
    pads.push({
      x: finish ? x * 0.5 : x,
      half: finish ? 1.5 : spec.half,
      amp: slides ? 0.6 : 0,
      phase: Math.random() * Math.PI * 2,
      star: !finish && i % 4 === 2,
      finish,
    })
  }
  return { ...spec, pads }
}

/**
 * Where a trampoline is when the course has travelled `dist`. Sliding depends
 * on distance rather than time, so it waits politely while a ball is rescued.
 */
export function padX(pad, dist) {
  if (!pad.amp) return pad.x
  const x = pad.x + Math.sin(dist * 0.75 + pad.phase) * pad.amp
  return Math.max(-X_LIMIT, Math.min(X_LIMIT, x))
}

export function makeWorld(level) {
  return {
    level,
    course: makeCourse(level),
    mode: 'idle', // idle | hop | fall | rescue | drop | done
    started: false,
    at: 0, // the trampoline last bounced on
    p: 0, // progress through the current hop, 0..1
    t: 0, // time spent in a fall / rescue
    dist: 0,
    x: 0,
    y: 0,
    vx: 0,
    targetX: 0,
    fromX: 0,
    streak: 0,
    falls: 0,
  }
}

const arc = (p) => 4 * HOP_H * p * (1 - p)
const smooth = (k) => k * k * (3 - 2 * k)

/** Star rating for a finished level: everyone gets at least one. */
export const rating = (falls) => (falls <= 1 ? 3 : falls <= 3 ? 2 : 1)

function steer(w, dt, min, max) {
  const target = Math.max(min, Math.min(max, w.targetX))
  const want = (target - w.x) * (1 - Math.exp(-FOLLOW * dt))
  const dx = Math.max(-MAX_VX * dt, Math.min(MAX_VX * dt, want))
  w.x += dx
  w.vx = dt > 0 ? dx / dt : 0
}

/**
 * Move the world on by `dt` seconds. Returns what happened, for sounds and
 * stars: { type: 'bounce' | 'land' | 'miss' | 'splash' | 'saved' | 'finish' }.
 */
export function step(w, dt) {
  const events = []
  const { pads, hopTime } = w.course

  if (w.mode === 'idle' || w.mode === 'done') {
    // Bouncing on the spot, held inside the trampoline so nobody can fall yet.
    const pad = pads[w.at]
    const room = pad.half * 0.6
    steer(w, dt, pad.x - room, pad.x + room)
    w.p += dt / hopTime
    if (w.p >= 1) {
      w.p -= 1
      events.push({ type: 'bounce', index: w.at })
      if (w.mode === 'idle' && w.started) w.mode = 'hop'
    }
    w.y = arc(w.p)
  } else if (w.mode === 'hop') {
    steer(w, dt, -X_LIMIT, X_LIMIT)
    w.p += dt / hopTime
    if (w.p >= 1) {
      w.at += 1
      const pad = pads[w.at]
      w.dist = w.at * GAP
      const off = w.x - padX(pad, w.dist)
      if (Math.abs(off) <= pad.half + EDGE_GRACE) {
        w.p -= 1
        w.streak += 1
        land(w, pad, events)
      } else {
        w.mode = 'fall'
        w.t = 0
        w.y = 0
        w.streak = 0
        w.falls += 1
        // Slip clear of the rim instead of dropping through it.
        w.vx = Math.sign(off) * Math.max(0, pad.half + BALL_R + 0.15 - Math.abs(off)) * 6
        events.push({ type: 'miss', index: w.at })
      }
    }
    if (w.mode === 'hop') {
      w.y = arc(w.p)
      w.dist = (w.at + w.p) * GAP
    } else if (w.mode === 'done') w.y = arc(w.p)
  } else if (w.mode === 'fall') {
    // Same speed and gravity as the bounce, so the fall carries on smoothly.
    const g = (8 * HOP_H) / hopTime ** 2
    const before = w.t
    w.t += dt
    w.x += w.vx * Math.max(0, Math.min(w.t, 1 / 6) - before)
    w.y = Math.max(-FALL_DEPTH, (-4 * HOP_H * w.t) / hopTime - (g * w.t * w.t) / 2)
    if (w.t >= FALL_TIME) {
      w.mode = 'rescue'
      w.t = 0
      w.y = -FALL_DEPTH
      w.fromX = w.x
      events.push({ type: 'splash', index: w.at })
    }
  } else if (w.mode === 'rescue') {
    // A bubble floats the ball up beside the trampoline, then over it.
    w.t += dt
    const k = Math.min(1, w.t / RESCUE_TIME)
    const goal = padX(pads[w.at], w.dist)
    w.y = -FALL_DEPTH + (FALL_DEPTH + HOP_H) * smooth(Math.min(1, k / 0.8))
    w.x = w.fromX + (goal - w.fromX) * smooth(Math.max(0, (k - 0.6) / 0.4))
    if (k >= 1) {
      w.mode = 'drop'
      w.p = 0.5
      w.x = goal
      w.targetX = goal
      events.push({ type: 'saved', index: w.at })
    }
  } else if (w.mode === 'drop') {
    w.p += dt / hopTime
    w.targetX = w.x
    if (w.p >= 1) {
      w.p -= 1
      w.mode = 'hop'
      land(w, pads[w.at], events)
      if (w.mode === 'hop') w.dist = (w.at + w.p) * GAP
    }
    w.y = arc(w.p)
  }
  return events
}

function land(w, pad, events) {
  if (pad.finish) w.mode = 'done'
  events.push({ type: pad.finish ? 'finish' : 'land', index: w.at, streak: w.streak })
}
