import { useCallback, useEffect, useRef, useState } from 'react'
import { useGame } from '../../state/game.jsx'
import { useT } from '../../lib/i18n.js'
import { noiseBurst, sfx, tone } from '../../lib/audio.js'
import { useGameLoop } from '../../lib/useGameLoop.js'
import Countdown from '../../components/Countdown.jsx'
import { X_LIMIT, makeWorld, rating, step } from './course.js'
import { createScene } from './scene.js'
import './bouncy.css'

/**
 * Bouncy — a ball hops along a line of trampolines floating towards you, and
 * the player slides it left and right to land on each one.
 *
 * No-fail: a missed trampoline drops the ball into the clouds, and a bubble
 * carries it back up onto the one it missed. Missing only ends the streak.
 */

const STR = {
  en: {
    hint: 'Slide left and right to land on every trampoline!',
    level: 'Level {n}',
    doneTitle: 'You made it!',
    streak: 'Bounces in a row: {n}',
    best: 'Best: {n}',
    next: 'Next level ▶',
    again: 'Again 🔄',
  },
  es: {
    hint: '¡Muévete a izquierda y derecha para caer en cada cama elástica!',
    level: 'Nivel {n}',
    doneTitle: '¡Lo lograste!',
    streak: 'Botes seguidos: {n}',
    best: 'Récord: {n}',
    next: 'Siguiente nivel ▶',
    again: 'Otra vez 🔄',
  },
  ca: {
    hint: "Mou-te a esquerra i dreta per caure a cada llit elàstic!",
    level: 'Nivell {n}',
    doneTitle: 'Ho has aconseguit!',
    streak: 'Bots seguits: {n}',
    best: 'Rècord: {n}',
    next: 'Nivell següent ▶',
    again: 'Una altra vegada 🔄',
  },
  fr: {
    hint: 'Glisse à gauche et à droite pour atterrir sur chaque trampoline !',
    level: 'Niveau {n}',
    doneTitle: 'Tu as réussi !',
    streak: 'Rebonds de suite : {n}',
    best: 'Record : {n}',
    next: 'Niveau suivant ▶',
    again: 'Encore 🔄',
  },
}

const BEST_KEY = 'playland.bouncy.best'
const KEY_SPEED = 7 // world units per second while an arrow key is held
// Each bounce in a row climbs this cheerful (pentatonic) scale.
const SCALE = [262, 294, 330, 392, 440, 523, 587, 659, 784, 880]
const DIRS = { ArrowLeft: -1, a: -1, A: -1, ArrowRight: 1, d: 1, D: 1 }

function readBest() {
  try {
    return Number(localStorage.getItem(BEST_KEY)) || 0
  } catch {
    return 0
  }
}

export default function Bouncy() {
  const t = useT(STR)
  const { earn, award } = useGame()

  const wrapRef = useRef(null)
  const three = useRef(null)
  const world = useRef(null)
  if (!world.current) world.current = makeWorld(1)
  const keys = useRef(new Set())
  const clock = useRef(0)
  const timer = useRef(null)
  const runBest = useRef(0) // longest streak in this level

  const [phase, setPhase] = useState('count') // count | play | done
  const [level, setLevel] = useState(1)
  const [round, setRound] = useState(0) // bumps to restart the countdown
  const [hud, setHud] = useState({ at: 0, streak: 0 })
  const [best, setBest] = useState(readBest)

  useEffect(() => () => clearTimeout(timer.current), [])

  // The 3D scene lives as long as the game is open.
  useEffect(() => {
    // A fresh canvas per mount: a canvas never gets a second WebGL context.
    const canvas = document.createElement('canvas')
    canvas.className = 'bouncy__canvas'
    wrapRef.current.prepend(canvas)
    try {
      three.current = createScene(canvas)
      three.current.reset(world.current.level)
    } catch {
      three.current = null // no WebGL: nothing to draw
    }
    return () => {
      three.current?.dispose()
      three.current = null
      canvas.remove()
    }
  }, [])

  // ---- Steering: the ball goes wherever the finger (or mouse) is -------------
  const aim = useCallback((e) => {
    const rect = wrapRef.current?.getBoundingClientRect()
    if (!rect || !three.current) return
    world.current.targetX = three.current.worldX(e.clientX - rect.left)
  }, [])

  useEffect(() => {
    const held = keys.current
    const down = (e) => {
      if (!DIRS[e.key] || e.ctrlKey || e.metaKey || e.altKey) return
      held.add(e.key)
      e.preventDefault()
    }
    const up = (e) => held.delete(e.key)
    const clear = () => held.clear()
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    window.addEventListener('blur', clear)
    return () => {
      window.removeEventListener('keydown', down)
      window.removeEventListener('keyup', up)
      window.removeEventListener('blur', clear)
    }
  }, [])

  // ---- Levels ----------------------------------------------------------------
  function startLevel(n) {
    clearTimeout(timer.current)
    world.current = makeWorld(n)
    runBest.current = 0
    three.current?.reset(n)
    setLevel(n)
    setHud({ at: 0, streak: 0 })
    setRound((r) => r + 1)
    setPhase('count')
  }

  function go() {
    world.current.started = true // sets off on the next bounce
    setPhase('play')
  }

  function pointOnScreen(w) {
    const rect = wrapRef.current?.getBoundingClientRect()
    if (!rect || !three.current) return undefined
    const [x, y] = three.current.toScreen(w.x, 0.8, 0)
    return { x: rect.left + x, y: rect.top + y }
  }

  function saveBest(streak) {
    if (streak <= readBest()) return
    try {
      localStorage.setItem(BEST_KEY, String(streak))
    } catch {
      /* best streak just isn't remembered */
    }
    setBest(streak)
  }

  function handle(ev, w) {
    const sc = three.current
    const pad = w.course.pads[ev.index]
    if (ev.type === 'bounce') {
      sc?.bounce(ev.index, pad.half)
      if (w.mode !== 'done') tone(220, { duration: 0.12, gain: 0.08 })
      return
    }
    if (ev.type === 'land' || ev.type === 'finish') {
      sc?.bounce(ev.index, pad.half)
      const note = SCALE[Math.min(SCALE.length - 1, Math.max(0, w.streak - 1))]
      tone(note, { duration: 0.22, type: 'triangle', gain: 0.17 })
      tone(note / 2, { duration: 0.12, gain: 0.12 })
      runBest.current = Math.max(runBest.current, w.streak)
      setHud({ at: ev.index, streak: w.streak })
      if (pad.star) {
        sc?.burst(w.x, 0.8, 0, 0xffd23f)
        sfx.good()
        earn(1, pointOnScreen(w))
      }
    }
    if (ev.type === 'finish') {
      sc?.burst(w.x, 0.4, 0, null, 30)
      sfx.win()
      saveBest(runBest.current)
      award(rating(w.falls), { count: 24 })
      timer.current = setTimeout(() => setPhase('done'), 1500)
    } else if (ev.type === 'miss') {
      // A slide-whistle "wheee", never a buzzer.
      ;[520, 440, 360, 290].forEach((f, i) => tone(f, { duration: 0.14, gain: 0.1, when: i * 0.09 }))
      saveBest(runBest.current)
      setHud({ at: ev.index, streak: 0 })
    } else if (ev.type === 'splash') {
      noiseBurst({ duration: 0.3, gain: 0.12, type: 'lowpass', freq: 700 })
    } else if (ev.type === 'saved') {
      sc?.burst(w.x, w.y + 0.4, 0, 0xbdeaff)
      sfx.pop()
    }
  }

  useGameLoop((dt) => {
    const w = world.current
    clock.current += dt
    let dir = 0
    for (const k of keys.current) dir += DIRS[k]
    if (dir) {
      const from = Math.max(-X_LIMIT, Math.min(X_LIMIT, w.targetX))
      w.targetX = from + Math.sign(dir) * KEY_SPEED * dt
    }
    for (const ev of step(w, dt)) handle(ev, w)

    const sc = three.current
    const wrap = wrapRef.current
    if (sc && wrap && sc.fit(wrap.clientWidth, wrap.clientHeight)) sc.update(w, dt, clock.current)
  })

  const total = world.current.course.count

  return (
    <div className="bouncy">
      <div className="bouncy__stage play-surface" ref={wrapRef} onPointerDown={aim} onPointerMove={aim}>
        <div className="bouncy__hud" aria-live="off">
          <span className="chip">{t('level', { n: level })}</span>
          <div className="bouncy__bar">
            <div className="bouncy__fill" style={{ width: `${(hud.at / total) * 100}%` }} />
            <span className="bouncy__flag" aria-hidden="true">🏁</span>
          </div>
          <span className="chip">🔥 {hud.streak}</span>
        </div>

        {phase === 'count' && (
          <>
            <Countdown key={round} onDone={go} />
            <div className="bouncy__hint">{t('hint')}</div>
          </>
        )}

        {phase === 'done' && (
          <div className="bouncy__overlay">
            <div className="bouncy__title">{t('doneTitle')}</div>
            <div className="bouncy__sub">
              {t('streak', { n: runBest.current })} · {t('best', { n: best })}
            </div>
            <div className="bouncy__actions">
              <button className="btn btn--good" onClick={() => startLevel(level + 1)}>
                {t('next')}
              </button>
              <button className="btn btn--ghost" onClick={() => startLevel(level)}>
                {t('again')}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
