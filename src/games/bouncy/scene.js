import * as THREE from 'three'
import { BALL_R, GAP, HOP_H, X_LIMIT, padX } from './course.js'

const FOV = 50
const TAN = Math.tan((FOV * Math.PI) / 360)
const ELEVATION = (27 * Math.PI) / 180 // how far above the ball the camera sits
const BALL_AT = 0.42 // the ball's rest height on screen, below the middle (0..1)
const HALF_VIEW = X_LIMIT + BALL_R + 0.25 // always visible either side of the ball
const PAD_TOP = 0 // trampolines are bounced on at y = 0
const VISIBLE = 11 // trampolines drawn ahead
const RIMS = [0xff5b6e, 0xff9f1c, 0x2ec4b6, 0x5a7bff, 0x9b5de5, 0xff70c0]

// One look per level, going round: morning, sunset, mint, starry evening.
const SKIES = [
  { top: '#3fa9f5', low: '#d8f3ff', cloud: 0xffffff },
  { top: '#ff7e8a', low: '#ffe3b0', cloud: 0xfff0e2 },
  { top: '#1fb7a6', low: '#dcfff0', cloud: 0xffffff },
  { top: '#3a2f8f', low: '#a58be8', cloud: 0xcfc4ff },
]

function canvasTexture(w, h, draw) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  draw(c.getContext('2d'))
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

const skyTexture = (sky) =>
  canvasTexture(4, 256, (g) => {
    const grad = g.createLinearGradient(0, 0, 0, 256)
    grad.addColorStop(0, sky.top)
    grad.addColorStop(0.55, sky.low)
    grad.addColorStop(1, sky.low)
    g.fillStyle = grad
    g.fillRect(0, 0, 4, 256)
  })

const ballTexture = () =>
  canvasTexture(256, 128, (g) => {
    ;['#ff4d6d', '#ffffff', '#ffd23f', '#ffffff', '#3f8efc', '#ffffff'].forEach((c, i) => {
      g.fillStyle = c
      g.fillRect((i * 256) / 6, 0, 256 / 6 + 1, 128)
    })
    g.fillStyle = '#ffffff'
    g.fillRect(0, 0, 256, 12)
    g.fillRect(0, 116, 256, 12)
  })

const checkerTexture = () =>
  canvasTexture(128, 128, (g) => {
    for (let i = 0; i < 64; i++) {
      g.fillStyle = (i + Math.floor(i / 8)) % 2 ? '#2d2f45' : '#ffffff'
      g.fillRect((i % 8) * 16, Math.floor(i / 8) * 16, 16, 16)
    }
  })

const shadowTexture = () =>
  canvasTexture(64, 64, (g) => {
    const grad = g.createRadialGradient(32, 32, 4, 32, 32, 32)
    grad.addColorStop(0, 'rgba(20,16,60,1)')
    grad.addColorStop(1, 'rgba(20,16,60,0)')
    g.fillStyle = grad
    g.fillRect(0, 0, 64, 64)
  })

function starGeometry() {
  const s = new THREE.Shape()
  for (let i = 0; i < 10; i++) {
    const r = i % 2 ? 0.17 : 0.36
    const a = (i / 10) * Math.PI * 2 + Math.PI / 2
    s[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r)
  }
  const geo = new THREE.ExtrudeGeometry(s, {
    depth: 0.1,
    bevelEnabled: true,
    bevelSize: 0.05,
    bevelThickness: 0.05,
    bevelSegments: 3,
  })
  geo.center()
  return geo
}

export function createScene(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true })
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1))
  const scene = new THREE.Scene()
  scene.fog = new THREE.Fog(0xffffff, 20, 50)
  const camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 120)

  scene.add(new THREE.HemisphereLight(0xffffff, 0xc9d4ff, 2))
  const sun = new THREE.DirectionalLight(0xffffff, 2)
  sun.position.set(-4, 9, 6)
  scene.add(sun)

  const skies = SKIES.map(skyTexture)

  // ---- Trampolines: a small pool, reused as the course slides past -----------
  const geo = {
    rim: new THREE.TorusGeometry(1, 0.13, 14, 48).rotateX(Math.PI / 2),
    bed: new THREE.CircleGeometry(1, 48).rotateX(-Math.PI / 2),
    base: new THREE.CylinderGeometry(0.98, 0.6, 0.42, 40),
    ring: new THREE.RingGeometry(0.86, 1, 48).rotateX(-Math.PI / 2),
    dot: new THREE.CircleGeometry(0.34, 32).rotateX(-Math.PI / 2),
    star: starGeometry(),
    spark: new THREE.SphereGeometry(0.09, 8, 6),
    puff: new THREE.SphereGeometry(1, 16, 12),
    ball: new THREE.SphereGeometry(BALL_R, 32, 24),
    bubble: new THREE.SphereGeometry(BALL_R * 1.75, 32, 24),
    plane: new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
  }
  const rimMats = RIMS.map((color) => new THREE.MeshStandardMaterial({ color, roughness: 0.3 }))
  const goldMat = new THREE.MeshStandardMaterial({
    color: 0xffc928,
    roughness: 0.25,
    emissive: 0x8a5a00,
    emissiveIntensity: 0.5,
  })
  const bedMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6 })
  const checkMat = new THREE.MeshStandardMaterial({ map: checkerTexture(), roughness: 0.6 })

  const pool = Array.from({ length: VISIBLE + 2 }, () => {
    const group = new THREE.Group()
    const rim = new THREE.Mesh(geo.rim, rimMats[0])
    const bed = new THREE.Mesh(geo.bed, bedMat)
    const base = new THREE.Mesh(geo.base, rimMats[0])
    const dot = new THREE.Mesh(geo.dot, rimMats[0])
    base.position.y = -0.24
    dot.position.y = 0.012
    const star = new THREE.Mesh(geo.star, goldMat)
    group.add(rim, bed, base, dot)
    group.visible = false
    star.visible = false
    scene.add(group, star)
    return { group, rim, bed, base, dot, star }
  })

  // ---- The ball, its shadow, and the bubble that brings it back --------------
  // Two nested groups: the outer one squashes, the inner mesh rolls.
  const ball = new THREE.Group()
  const ballMesh = new THREE.Mesh(
    geo.ball,
    new THREE.MeshStandardMaterial({ map: ballTexture(), roughness: 0.28 }),
  )
  ballMesh.rotation.z = 0.35
  ball.add(ballMesh)
  scene.add(ball)

  const shadow = new THREE.Mesh(
    geo.plane,
    new THREE.MeshBasicMaterial({ map: shadowTexture(), transparent: true, depthWrite: false, fog: false }),
  )
  shadow.position.y = 0.03
  scene.add(shadow)

  const bubble = new THREE.Mesh(
    geo.bubble,
    new THREE.MeshPhysicalMaterial({
      color: 0xbdeaff,
      transparent: true,
      opacity: 0.4,
      roughness: 0.05,
      clearcoat: 1,
      depthWrite: false,
    }),
  )
  bubble.visible = false
  scene.add(bubble)

  // ---- Clouds drifting past below --------------------------------------------
  const cloudMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1 })
  const CLOUD_SPAN = 66
  const clouds = Array.from({ length: 16 }, (_, i) => {
    const g = new THREE.Group()
    for (let k = 0; k < 4; k++) {
      const m = new THREE.Mesh(geo.puff, cloudMat)
      const r = 0.9 + Math.random() * 0.9
      m.scale.set(r * 1.3, r * 0.75, r)
      m.position.set((k - 1.5) * 1.3, Math.random() * 0.5, Math.random() * 0.9)
      g.add(m)
    }
    const side = i % 2 ? 1 : -1
    g.position.set(side * (2.5 + Math.random() * 11), -5.5 - Math.random() * 2.5, 0)
    g.userData.z = (i / 16) * CLOUD_SPAN
    scene.add(g)
    return g
  })

  // ---- Little effects --------------------------------------------------------
  let sparks = []
  let rings = []

  function burst(x, y, z, color, n = 12) {
    for (let i = 0; i < n; i++) {
      const m = new THREE.Mesh(
        geo.spark,
        new THREE.MeshBasicMaterial({ color: color ?? RIMS[i % RIMS.length], transparent: true }),
      )
      m.position.set(x, y, z)
      scene.add(m)
      const a = Math.random() * Math.PI * 2
      const v = 1.5 + Math.random() * 2.5
      sparks.push({ m, life: 0.6, v: new THREE.Vector3(Math.cos(a) * v, 2 + Math.random() * 3, Math.sin(a) * v) })
    }
  }

  function ripple(index, half) {
    const m = new THREE.Mesh(
      geo.ring,
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, depthWrite: false }),
    )
    scene.add(m)
    rings.push({ m, index, half, life: 0.45 })
  }

  const dips = new Map() // trampoline index -> seconds since it was hit
  let squash = 0

  /** The ball has just bounced on trampoline `index`. */
  function bounce(index, half) {
    dips.set(index, 0)
    squash = 1
    ripple(index, half)
  }

  // ---- Framing ---------------------------------------------------------------
  let w = 0
  let h = 0
  let halfWorld = HALF_VIEW // world units from centre to edge, at the ball

  function fit(width, height) {
    if (!width || !height) return false
    if (width === w && height === h) return true
    w = width
    h = height
    renderer.setSize(w, h, false)
    camera.aspect = w / h
    // Tilt so the ball sits BALL_AT below the middle, then pull back until the
    // whole width it can roam fits — and its bounce does too, on wide screens.
    const drop = Math.atan(BALL_AT * TAN)
    const depth = Math.max(HALF_VIEW / (TAN * camera.aspect), 8.5)
    const dist = depth / Math.cos(drop)
    camera.position.set(0, Math.sin(ELEVATION) * dist, Math.cos(ELEVATION) * dist)
    camera.rotation.set(-(ELEVATION - drop), 0, 0)
    camera.updateProjectionMatrix()
    halfWorld = depth * TAN * camera.aspect
    scene.fog.near = dist + 12
    scene.fog.far = dist + (VISIBLE - 0.5) * GAP
    return true
  }

  /** World x under a horizontal position on the canvas, in CSS pixels. */
  const worldX = (px) => (w ? ((px / w) * 2 - 1) * halfWorld : 0)

  function toScreen(x, y, z) {
    const v = new THREE.Vector3(x, y, z).project(camera)
    return [((v.x + 1) / 2) * w, ((1 - v.y) / 2) * h]
  }

  function reset(level) {
    const i = (level - 1) % SKIES.length
    scene.background = skies[i]
    scene.fog.color.set(SKIES[i].low)
    cloudMat.color.set(SKIES[i].cloud)
    dips.clear()
    squash = 0
    for (const r of rings) dropMesh(r.m)
    rings = []
  }

  function dropMesh(m) {
    scene.remove(m)
    m.material.dispose()
  }

  // ---- Per-frame -------------------------------------------------------------
  function update(world, dt, time) {
    const { pads } = world.course
    const first = Math.max(0, Math.floor(world.dist / GAP) - 1)

    for (const [i, t] of dips) {
      if (t > 0.6) dips.delete(i)
      else dips.set(i, t + dt)
    }
    // A hit trampoline sinks and wobbles back.
    const dipOf = (i) => {
      const t = dips.get(i)
      return t == null ? 0 : -0.28 * Math.exp(-6 * t) * Math.cos(t * 22)
    }

    pool.forEach((rec, slot) => {
      const i = first + slot
      const pad = pads[i]
      rec.group.visible = !!pad
      rec.star.visible = !!pad?.star && i > world.at
      if (!pad) return
      const z = world.dist - i * GAP
      const x = padX(pad, world.dist)
      // Far trampolines float up into place as they come out of the haze.
      const far = Math.max(0, Math.min(1, (-z - (VISIBLE - 3) * GAP) / (3 * GAP)))
      const y = PAD_TOP + dipOf(i) - far * far * 4
      const mat = pad.finish ? goldMat : rimMats[i % rimMats.length]
      rec.group.position.set(x, y, z)
      rec.group.scale.set(pad.half, 1, pad.half)
      rec.rim.material = mat
      rec.base.material = mat
      rec.dot.material = mat
      rec.dot.visible = !pad.finish
      rec.bed.material = pad.finish ? checkMat : bedMat
      if (rec.star.visible) {
        rec.star.position.set(x, 0.85 + Math.sin(time * 3 + i) * 0.1 - far * far * 4, z)
        rec.star.rotation.y = time * 2.2
      }
    })

    // Squash on landing, stretch when moving fast up or down.
    squash = Math.max(0, squash - dt * 6)
    const flying = world.mode === 'hop' || world.mode === 'idle' || world.mode === 'done'
    const stretch = flying ? Math.abs(world.p - 0.5) * 0.24 : 0
    const sy = 1 + stretch - squash * 0.42
    const sxz = 1 / Math.sqrt(sy)
    ball.scale.set(sxz, sy, sxz)
    ball.position.set(world.x, world.y + BALL_R * sy + (flying ? dipOf(world.at) * squash : 0), 0)
    const still = world.mode === 'rescue' || world.mode === 'drop' || world.mode === 'fall'
    ballMesh.rotation.x -= dt * (still ? 1.5 : world.mode === 'hop' ? 7 : 2.5)

    // The shadow marks exactly where the ball will come down.
    const height = Math.max(0, Math.min(1, world.y / HOP_H))
    shadow.visible = world.y >= 0
    shadow.position.x = world.x
    shadow.scale.setScalar(BALL_R * (2.9 - height * 0.7))
    shadow.material.opacity = 0.6 - height * 0.2

    bubble.visible = world.mode === 'rescue'
    if (bubble.visible) {
      bubble.position.copy(ball.position)
      const s = 1 + Math.sin(time * 9) * 0.04
      bubble.scale.set(s, 2 - s, s)
    }

    for (const c of clouds) {
      const z = (c.userData.z + world.dist * 0.6 + time * 0.4) % CLOUD_SPAN
      c.position.z = z - CLOUD_SPAN + 10
    }

    sparks = sparks.filter((s) => {
      s.life -= dt
      if (s.life <= 0) {
        dropMesh(s.m)
        return false
      }
      s.v.y -= 9 * dt
      s.m.position.addScaledVector(s.v, dt)
      s.m.material.opacity = s.life / 0.6
      return true
    })
    rings = rings.filter((r) => {
      r.life -= dt
      if (r.life <= 0) {
        dropMesh(r.m)
        return false
      }
      const k = 1 - r.life / 0.45
      r.m.position.set(padX(pads[r.index], world.dist), 0.02, world.dist - r.index * GAP)
      r.m.scale.setScalar(r.half * (1 + k * 0.8))
      r.m.material.opacity = (1 - k) * 0.8
      return true
    })

    renderer.render(scene, camera)
  }

  function dispose() {
    for (const s of sparks) dropMesh(s.m)
    for (const r of rings) dropMesh(r.m)
    scene.traverse((o) => {
      if (!o.isMesh) return
      o.material.map?.dispose()
      o.material.dispose()
    })
    for (const m of [...rimMats, goldMat, bedMat, checkMat]) m.dispose()
    checkMat.map.dispose()
    for (const g of Object.values(geo)) g.dispose()
    for (const s of skies) s.dispose()
    renderer.dispose()
  }

  return { fit, update, reset, bounce, burst, worldX, toScreen, dispose }
}
