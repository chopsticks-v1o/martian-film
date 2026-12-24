import * as THREE from 'three'
import * as directorMod from './director.js'
import { createTerrain, heightAt } from './world/terrain.js'
import { createSky } from './world/sky.js'
import { createDust } from './world/dust.js'
import { createHabitat } from './models/habitat.js'
import { dressHabitat, dressVehicle } from './models/dressing.js'
import { createRover } from './models/rover.js'
import { createAstronaut } from './models/astronaut.js'
import { createAscentCraft, createLander } from './models/craft.js'
import { createPost } from './post.js'
import { createUI } from './ui.js'
import { createScore } from './audio.js'

const { DURATION, ACTS, direct } = directorMod
const shotAtFn = typeof directorMod.shotAt === 'function' ? directorMod.shotAt : null

const params = new URLSearchParams(window.location.search)
const captureMode = params.get('capture') === '1'
const startParam = parseFloat(params.get('t'))
let quality = params.get('q') === 'low' ? 'low' : 'high'
let t = Number.isFinite(startParam) ? Math.max(0, Math.min(DURATION, startParam)) : 0
let playing = false

const canvas = document.getElementById('viewport')

function pixelRatioFor(q) {
  return q === 'low' ? 0.85 : Math.min(window.devicePixelRatio || 1, 1.5)
}

const renderer = new THREE.WebGLRenderer({
  canvas,
  antialias: false,
  powerPreference: 'high-performance',
  logarithmicDepthBuffer: true
})
renderer.setPixelRatio(pixelRatioFor(quality))
renderer.setSize(window.innerWidth, window.innerHeight)
renderer.shadowMap.enabled = true
renderer.shadowMap.type = THREE.PCFSoftShadowMap
renderer.toneMapping = THREE.ACESFilmicToneMapping
renderer.outputColorSpace = THREE.SRGBColorSpace

const scene = new THREE.Scene()
const camera = new THREE.PerspectiveCamera(45, window.innerWidth / window.innerHeight, 0.1, 20000)
scene.add(camera)

const sky = createSky({ quality, renderer, scene })
scene.add(sky.group)

const terrain = createTerrain({ quality })
scene.add(terrain.group)

const dust = createDust({ quality })
scene.add(dust.group)

const habitat = createHabitat()
dressHabitat(habitat.group)
scene.add(habitat.group)

const rover = createRover()
dressVehicle(rover.group)
scene.add(rover.group)

const hero = createAstronaut({ stripe: 0xe39a2b })
const crewA = createAstronaut({ stripe: 0x3d74c9 })
const crewB = createAstronaut({ stripe: 0x4c9a52 })
scene.add(hero.group)
scene.add(crewA.group)
scene.add(crewB.group)

const ascent = createAscentCraft()
dressVehicle(ascent.group)
scene.add(ascent.group)

const lander = createLander()
dressVehicle(lander.group)
scene.add(lander.group)

function applyShadowQuality(q) {
  if (!sky.light || !sky.light.shadow) return
  const mapSize = q === 'low' ? 1024 : 2048
  if (sky.light.shadow.mapSize.x !== mapSize) {
    sky.light.shadow.mapSize.set(mapSize, mapSize)
    if (sky.light.shadow.map) {
      sky.light.shadow.map.dispose()
      sky.light.shadow.map = null
    }
  }
}

applyShadowQuality(quality)

const post = createPost(renderer, scene, camera, {
  quality,
  onQualityChange: (q) => {
    renderer.setPixelRatio(pixelRatioFor(q))
    renderer.setSize(window.innerWidth, window.innerHeight)
    applyShadowQuality(q)
  }
})

const score = createScore({ muted: captureMode })

function setQuality(q) {
  quality = q === 'low' ? 'low' : 'high'
  post.setQuality(quality)
  post.setSize(window.innerWidth, window.innerHeight)
  ui.setQualityValue(quality)
  if (!playing) {
    renderAtCurrentTime(0)
  }
}

function nextActTime(cur) {
  for (let i = 0; i < ACTS.length; i++) {
    if (ACTS[i].start > cur + 0.25) {
      return ACTS[i].start
    }
  }
  return DURATION
}

const ui = createUI({
  duration: DURATION,
  acts: ACTS,
  initialQuality: quality,
  hidden: captureMode,
  onPlayToggle: () => {
    if (playing) {
      pause()
    } else {
      play()
    }
  },
  onSeek: (nextT) => {
    seek(nextT)
  },
  onSkip: () => {
    seek(nextActTime(t))
  },
  onQuality: (q) => {
    setQuality(q)
  }
})

function hash1(n) {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453123
  return s - Math.floor(s)
}

function valueNoise1D(x, seed) {
  const xi = Math.floor(x)
  const xf = x - xi
  const u = xf * xf * (3 - 2 * xf)
  const a = hash1(xi + seed * 57.0)
  const b = hash1(xi + 1 + seed * 57.0)
  return (a + (b - a) * u) * 2 - 1
}

function fbm1D(x, seed) {
  let sum = 0
  let amp = 0.52
  let freq = 1.0
  let norm = 0
  for (let i = 0; i < 4; i++) {
    sum += valueNoise1D(x * freq, seed + i * 19.3) * amp
    norm += amp
    amp *= 0.5
    freq *= 2.03
  }
  return sum / norm
}

const shotStartCache = new Map()

function resolveShotKey(s) {
  if (s === null || s === undefined) return null
  if (typeof s === 'number' || typeof s === 'string') return s
  if (typeof s === 'object') {
    if ('index' in s) return s.index
    if ('id' in s) return s.id
    if ('start' in s) return `s_${s.start}`
    return s
  }
  return null
}

function getShotInfo(filmTime) {
  if (!shotAtFn) {
    return { start: 0, seed: 1 }
  }
  const cur = shotAtFn(filmTime)
  const key = resolveShotKey(cur)
  if (key === null) {
    return { start: 0, seed: 1 }
  }
  if (typeof cur === 'object' && cur !== null && Number.isFinite(cur.start)) {
    const numSeed = typeof key === 'number' ? key + 1 : Math.floor(cur.start * 10) + 1
    return { start: cur.start, seed: numSeed }
  }
  if (shotStartCache.has(key)) {
    const start = shotStartCache.get(key)
    const numSeed = typeof key === 'number' ? key + 1 : Math.floor(start * 10) + 1
    return { start, seed: numSeed }
  }
  let probe = filmTime
  const minT = Math.max(0, filmTime - 15.0)
  while (probe > minT) {
    const nextProbe = Math.max(0, probe - 0.1)
    const prevKey = resolveShotKey(shotAtFn(nextProbe))
    if (prevKey !== key) {
      break
    }
    probe = nextProbe
  }
  const start = Math.round(probe * 10) * 0.1
  shotStartCache.set(key, start)
  const numSeed = typeof key === 'number' ? key + 1 : Math.floor(start * 10) + 1
  return { start, seed: numSeed }
}

const camPos = new THREE.Vector3()
const camTarget = new THREE.Vector3()
const forwardVec = new THREE.Vector3()
const sunWorldPos = new THREE.Vector3()
const sunProj = new THREE.Vector3()
const sunState = {
  dir: new THREE.Vector3(0, 1, 0),
  color: new THREE.Color(1, 1, 1),
  intensity: 1
}

function applyCamera(camSpec, filmTime) {
  const rawShake = Number.isFinite(camSpec.shake) ? Math.max(0, camSpec.shake) : 0
  const { start: shotStart, seed: shotSeed } = getShotInfo(filmTime)
  const dtShot = Math.max(0, filmTime - shotStart)

  const handheldWeight = THREE.MathUtils.smoothstep(rawShake, 0.03, 0.28)
  const tripodDrift = 1.0 - handheldWeight * 0.85

  let ox = fbm1D(filmTime * 0.18, 1.1) * 0.008 * tripodDrift
  let oy = fbm1D(filmTime * 0.15, 2.3) * 0.006 * tripodDrift
  let oz = fbm1D(filmTime * 0.16, 3.7) * 0.008 * tripodDrift

  let pitchOff = fbm1D(filmTime * 0.14, 4.9) * 0.0009 * tripodDrift
  let yawOff = fbm1D(filmTime * 0.12, 6.1) * 0.0011 * tripodDrift
  let rollOff = fbm1D(filmTime * 0.11, 7.5) * 0.0005 * tripodDrift

  if (rawShake > 0.001) {
    const posAmp = 0.038 * rawShake
    const rotAmp = 0.011 * rawShake

    ox += fbm1D(filmTime * 1.35, 11.2) * posAmp
    oy += fbm1D(filmTime * 1.55, 17.8) * posAmp * 0.9
    oz += fbm1D(filmTime * 1.25, 23.4) * posAmp

    const breathPhase = filmTime * Math.PI * 2 * 0.25 + shotSeed * 0.7
    const breathWave = Math.sin(breathPhase) + 0.22 * Math.sin(breathPhase * 2.0 - 0.6)
    const breathScale = Math.min(1.0, rawShake * 1.6)
    oy += breathWave * 0.011 * breathScale
    pitchOff += breathWave * 0.0022 * breathScale

    pitchOff += fbm1D(filmTime * 1.75, 31.1) * rotAmp
    yawOff += fbm1D(filmTime * 1.45, 37.9) * rotAmp * 1.05
    rollOff += fbm1D(filmTime * 1.15, 43.3) * rotAmp * 0.65

    if (rawShake > 0.6) {
      const stepWeight = THREE.MathUtils.clamp((rawShake - 0.6) / 0.5, 0, 1.4)
      const stepFreq = 2.15 + Math.min(0.85, (rawShake - 0.6) * 0.9)
      const sp = filmTime * stepFreq * Math.PI * 2
      const impact = -Math.pow(Math.abs(Math.sin(sp * 0.5)), 2.8) + 0.36
      const sway = Math.sin(sp * 0.5)
      oy += impact * 0.034 * stepWeight
      ox += sway * 0.018 * stepWeight
      pitchOff += impact * 0.0075 * stepWeight
      rollOff += sway * 0.0055 * stepWeight
    }

    const settleEnv = Math.exp(-dtShot * 3.1) * Math.sin(dtShot * 6.8 + 0.35)
    const settleAmp = 0.0065 * Math.min(1.2, 0.25 + rawShake)
    const dirSignX = hash1(shotSeed * 13.7) > 0.5 ? 1 : -1
    const dirSignY = hash1(shotSeed * 29.3) > 0.5 ? 1 : -1
    yawOff += settleEnv * settleAmp * dirSignX
    pitchOff += settleEnv * settleAmp * 0.68 * dirSignY
  }

  const px = camSpec.position[0] + ox
  const pz = camSpec.position[2] + oz
  const groundY = heightAt(px, pz)
  const py = Math.max(groundY + 1.2, camSpec.position[1] + oy)

  camPos.set(px, py, pz)
  camTarget.set(camSpec.target[0], camSpec.target[1], camSpec.target[2])

  const baseFov = Number.isFinite(camSpec.fov) ? camSpec.fov : 45
  const focusDist = Number.isFinite(camSpec.focus) ? Math.max(0.6, camSpec.focus) : 25.0
  const apertureAmt = Number.isFinite(camSpec.aperture) ? Math.max(0, camSpec.aperture) : 0
  const focalMm = 12.0 / Math.max(0.08, Math.tan(THREE.MathUtils.degToRad(baseFov) * 0.5))
  const focusShift = (focalMm * 0.001) / (focusDist + 0.35)
  const breathPulse = apertureAmt > 0.02 ? fbm1D(filmTime * 0.65, shotSeed + 51.4) * 0.0022 : 0
  const effectiveFov = baseFov * (1.0 - focusShift * 0.32 + breathPulse)

  if (Math.abs(camera.fov - effectiveFov) > 1e-4) {
    camera.fov = effectiveFov
    camera.updateProjectionMatrix()
  }

  camera.up.set(0, 1, 0)
  camera.position.copy(camPos)
  camera.lookAt(camTarget)

  const baseRoll = Number.isFinite(camSpec.roll) ? camSpec.roll : 0
  camera.rotateX(pitchOff)
  camera.rotateY(yawOff)
  camera.rotateZ(baseRoll + rollOff)
  camera.updateMatrixWorld(true)
}

function computeSunScreen(ctx) {
  sunWorldPos.copy(camera.position).addScaledVector(ctx.sun.dir, 5000)
  sunProj.copy(sunWorldPos).project(camera)

  camera.getWorldDirection(forwardVec)
  const facing = forwardVec.dot(ctx.sun.dir)
  const horizonFade = THREE.MathUtils.smoothstep(ctx.sun.dir.y, -0.04, 0.08)
  const stormAtten = 1.0 - Math.min(0.92, (ctx.env.storm || 0) * 0.88)
  const inFront = THREE.MathUtils.smoothstep(facing, 0.05, 0.35)
  const sx = sunProj.x * 0.5 + 0.5
  const sy = sunProj.y * 0.5 + 0.5
  const edgeX = 1.0 - THREE.MathUtils.smoothstep(Math.abs(sunProj.x), 0.85, 1.35)
  const edgeY = 1.0 - THREE.MathUtils.smoothstep(Math.abs(sunProj.y), 0.85, 1.35)
  const visible = inFront * horizonFade * stormAtten * edgeX * edgeY

  return { x: sx, y: sy, visible }
}

function computeAdaptedExposure(filmTime, baseExposure, sunVis, env) {
  const expPrev = direct(Math.max(0, filmTime - 0.45)).env.exposure
  const expPrev2 = direct(Math.max(0, filmTime - 0.95)).env.exposure
  const p0 = Number.isFinite(baseExposure) ? baseExposure : 1.0
  const p1 = Number.isFinite(expPrev) ? expPrev : p0
  const p2 = Number.isFinite(expPrev2) ? expPrev2 : p1
  const smoothed = p0 * 0.58 + p1 * 0.28 + p2 * 0.14

  const nightBoost = 1.0 + THREE.MathUtils.clamp(env.night || 0, 0, 1) * 0.05
  const glareStopDown = 1.0 / (1.0 + sunVis * 0.15)
  return smoothed * glareStopDown * nightBoost
}

const frameCtx = {
  t: 0,
  dt: 0,
  camera,
  scene,
  renderer,
  quality,
  env: null,
  sun: sunState,
  depthTexture: null
}

const shotState = {
  position: [0, 0, 0],
  target: [0, 0, 0],
  fov: 45,
  focus: 25,
  aperture: 0,
  shake: 0,
  roll: 0,
  sunScreen: { x: 0.5, y: 0.5, visible: 0 },
  fade: 0
}

function renderAtCurrentTime(dt) {
  const d = direct(t)
  frameCtx.t = t
  frameCtx.dt = dt
  frameCtx.quality = quality
  frameCtx.env = d.env
  frameCtx.depthTexture = post.depthTexture || null

  applyCamera(d.camera, t)

  sky.update(frameCtx)
  terrain.update(frameCtx)
  dust.update(frameCtx, d.actors)

  habitat.update(frameCtx, d.actors.habitat)

  rover.group.visible = Boolean(d.actors.rover && d.actors.rover.visible)
  rover.update(frameCtx, d.actors.rover)

  hero.group.visible = Boolean(d.actors.hero && d.actors.hero.visible)
  hero.update(frameCtx, d.actors.hero)

  crewA.group.visible = Boolean(d.actors.crewA && d.actors.crewA.visible)
  crewA.update(frameCtx, d.actors.crewA)

  crewB.group.visible = Boolean(d.actors.crewB && d.actors.crewB.visible)
  crewB.update(frameCtx, d.actors.crewB)

  ascent.group.visible = Boolean(d.actors.ascent && d.actors.ascent.visible)
  ascent.update(frameCtx, d.actors.ascent)

  lander.group.visible = Boolean(d.actors.lander && d.actors.lander.visible)
  lander.update(frameCtx, d.actors.lander)

  const sunScreen = computeSunScreen(frameCtx)
  renderer.toneMappingExposure = computeAdaptedExposure(t, d.env.exposure, sunScreen.visible, d.env)

  shotState.position = d.camera.position
  shotState.target = d.camera.target
  shotState.fov = d.camera.fov
  shotState.focus = d.camera.focus
  shotState.aperture = d.camera.aperture
  shotState.shake = d.camera.shake
  shotState.roll = d.camera.roll
  shotState.sunScreen = sunScreen
  shotState.fade = d.fade

  post.render(frameCtx, shotState)
  ui.update(t, playing, d.caption)
  score.update(t, d.audio, playing)
}

function play() {
  if (t >= DURATION) {
    t = 0
  }
  playing = true
  score.resume()
}

function pause() {
  playing = false
  const d = direct(t)
  ui.update(t, playing, d.caption)
  score.update(t, d.audio, false)
}

function seek(nextT) {
  t = Math.max(0, Math.min(DURATION, Number.isFinite(nextT) ? nextT : 0))
  renderAtCurrentTime(0)
}

window.addEventListener('resize', () => {
  const w = window.innerWidth
  const h = window.innerHeight
  camera.aspect = w / Math.max(1, h)
  camera.updateProjectionMatrix()
  renderer.setPixelRatio(pixelRatioFor(quality))
  renderer.setSize(w, h)
  post.setSize(w, h)
  if (!playing) {
    renderAtCurrentTime(0)
  }
})

window.addEventListener('keydown', (e) => {
  if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT')) {
    if (e.code !== 'Space') return
  }
  if (e.code === 'Space') {
    e.preventDefault()
    if (playing) pause()
    else play()
  } else if (e.code === 'ArrowRight') {
    e.preventDefault()
    seek(t + 10)
  } else if (e.code === 'ArrowLeft') {
    e.preventDefault()
    seek(t - 10)
  } else if (e.code === 'KeyF') {
    e.preventDefault()
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen().catch(() => {})
    } else {
      document.exitFullscreen().catch(() => {})
    }
  } else if (e.code === 'KeyQ') {
    e.preventDefault()
    setQuality(quality === 'high' ? 'low' : 'high')
  }
})

const filmApi = {
  duration: DURATION,
  ready: false,
  seek(nextT) {
    seek(nextT)
  },
  play() {
    play()
  },
  pause() {
    pause()
  },
  time() {
    return t
  },
  playing() {
    return playing
  },
  renderFrame() {
    renderAtCurrentTime(0)
  }
}

window.__film = filmApi

renderAtCurrentTime(0)
filmApi.ready = true

if (!captureMode) {
  ui.showStart(() => {
    play()
  })
}

let lastNow = performance.now()

function loop(now) {
  requestAnimationFrame(loop)
  const rawDt = (now - lastNow) * 0.001
  lastNow = now
  const dt = Math.min(0.1, Math.max(0, rawDt))

  if (playing) {
    t += dt
    if (t >= DURATION) {
      t = DURATION
      playing = false
    }
    renderAtCurrentTime(dt)
  }
}

requestAnimationFrame(loop)
