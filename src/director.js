import { heightAt } from './world/terrain.js'
import { HAB, ASCENT_PAD, MESA, CRATER, PICKUP, routePoint } from './places.js'

export const DURATION = 600

export const ACTS = [
  { title: 'Arrival', start: 0, end: 70 },
  { title: 'The Storm', start: 70, end: 160 },
  { title: 'Alone', start: 160, end: 235 },
  { title: 'Making It Work', start: 235, end: 330 },
  { title: 'Signal', start: 330, end: 400 },
  { title: 'The Drive', start: 400, end: 505 },
  { title: 'Pickup', start: 505, end: 572 },
  { title: 'Home', start: 572, end: 600 }
]

const RAD2DEG = 180 / Math.PI
const clamp = (v, min, max) => Math.max(min, Math.min(max, v))
const saturate = (v) => clamp(v, 0, 1)
const lerp = (a, b, u) => a + (b - a) * u
const lerp3 = (a, b, u) => [lerp(a[0], b[0], u), lerp(a[1], b[1], u), lerp(a[2], b[2], u)]
const smoothstep = (e0, e1, x) => {
  if (e1 === e0) return x >= e1 ? 1 : 0
  const u = saturate((x - e0) / (e1 - e0))
  return u * u * (3 - 2 * u)
}
const smootherstep = (e0, e1, x) => {
  if (e1 === e0) return x >= e1 ? 1 : 0
  const u = saturate((x - e0) / (e1 - e0))
  return u * u * u * (u * (u * 6 - 15) + 10)
}
const dist3 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
const angleOf = (dx, dz) => Math.atan2(dx, dz)
const wrapAngle = (a) => {
  let r = a % (Math.PI * 2)
  if (r > Math.PI) r -= Math.PI * 2
  if (r < -Math.PI) r += Math.PI * 2
  return r
}
const lerpAngle = (a, b, u) => a + wrapAngle(b - a) * u
const groundY = (x, z, off = 0) => heightAt(x, z) + off
const forwardOffset = (x, z, heading, fwd, right = 0) => {
  const s = Math.sin(heading)
  const c = Math.cos(heading)
  return [x + s * fwd + c * right, z + c * fwd - s * right]
}

const lensFov = (mm) => 2 * Math.atan(12.5 / mm) * RAD2DEG

const fStop = (mm, N) => {
  const entrancePupil = (mm * 0.001) / N
  return clamp((entrancePupil - 0.0015) * 1.15, 0.0008, 0.038)
}

function dollyEase(u, ramp = 0.22) {
  const r = clamp(ramp, 0.05, 0.48)
  const denom = 1 - r
  if (u < r) return (u * u) / (2 * r * denom)
  if (u > 1 - r) {
    const v = 1 - u
    return 1 - (v * v) / (2 * r * denom)
  }
  return (u - r * 0.5) / denom
}

function steadicamFloat(t, ampY = 0.035, ampX = 0.025) {
  const y = Math.sin(t * 1.45) * ampY + Math.sin(t * 2.35 + 1.1) * ampY * 0.4
  const x = Math.cos(t * 1.12 + 0.4) * ampX
  return [x, y]
}

function frameThirds(camPos, subjPos, thirdX = 0, headroom = 0.06, fovDeg = 30) {
  const dx = subjPos[0] - camPos[0]
  const dy = subjPos[1] - camPos[1]
  const dz = subjPos[2] - camPos[2]
  const d = Math.max(0.5, Math.hypot(dx, dy, dz))
  const halfH = d * Math.tan((fovDeg * 0.5) / RAD2DEG)
  const halfW = halfH * 1.7778
  const hdLen = Math.max(0.001, Math.hypot(dx, dz))
  const rx = -dz / hdLen
  const rz = dx / hdLen
  const panShift = -thirdX * halfW * 0.333
  const tiltShift = headroom * halfH
  return [
    subjPos[0] + rx * panShift,
    subjPos[1] + tiltShift,
    subjPos[2] + rz * panShift
  ]
}

const PARKED_ROVER = {
  x: PICKUP.x - 35,
  z: PICKUP.z - 22,
  heading: angleOf(28, 18)
}

function evalPath(waypoints, t, stride = 1.35) {
  if (t <= waypoints[0].t) {
    const w = waypoints[0]
    return { x: w.x, z: w.z, heading: w.heading ?? 0, pose: w.pose ?? 'stand', phase: 0, speed: 0 }
  }
  let distAcc = 0
  for (let i = 0; i < waypoints.length - 1; i++) {
    const a = waypoints[i]
    const b = waypoints[i + 1]
    const segDist = Math.hypot(b.x - a.x, b.z - a.z)
    if (t <= b.t) {
      const dt = Math.max(0.0001, b.t - a.t)
      const u = saturate((t - a.t) / dt)
      const eu = a.ease ? smootherstep(0, 1, u) : u
      const x = lerp(a.x, b.x, eu)
      const z = lerp(a.z, b.z, eu)
      const moveHeading = segDist > 0.02 ? angleOf(b.x - a.x, b.z - a.z) : (a.heading ?? 0)
      const heading = a.lockHeading !== undefined ? a.lockHeading : moveHeading
      const speed = segDist / dt
      const pose = a.pose ?? (speed > 2.1 ? 'run' : speed > 0.2 ? 'walk' : 'stand')
      const curDist = distAcc + segDist * eu
      const phase = speed > 0.15 ? curDist / stride : t * 0.6
      return { x, z, heading, pose, phase, speed }
    }
    distAcc += segDist
  }
  const last = waypoints[waypoints.length - 1]
  const prev = waypoints[Math.max(0, waypoints.length - 2)]
  const fallbackH = Math.hypot(last.x - prev.x, last.z - prev.z) > 0.02
    ? angleOf(last.x - prev.x, last.z - prev.z)
    : (last.heading ?? 0)
  return {
    x: last.x,
    z: last.z,
    heading: last.heading ?? fallbackH,
    pose: last.pose ?? 'stand',
    phase: distAcc / stride + (t - last.t) * 0.5,
    speed: 0
  }
}

function routeSample(u) {
  const uc = saturate(u)
  const p = routePoint(uc)
  const eps = 0.002
  const p0 = routePoint(saturate(uc - eps))
  const p1 = routePoint(saturate(uc + eps))
  const dx = p1.x - p0.x
  const dz = p1.z - p0.z
  const heading = Math.atan2(dx, dz)
  const p2 = routePoint(saturate(uc + eps * 3))
  const h2 = Math.atan2(p2.x - p1.x, p2.z - p1.z)
  const wheelTurn = clamp(wrapAngle(h2 - heading) * 14, -0.45, 0.45)
  return { x: p.x, z: p.z, heading, wheelTurn }
}

const DRIVE_SEGMENTS = [
  { t0: 400, t1: 410, u0: 0.0, u1: 0.055 },
  { t0: 410, t1: 422, u0: 0.09, u1: 0.18 },
  { t0: 422, t1: 433, u0: 0.22, u1: 0.30 },
  { t0: 433, t1: 445, u0: 0.36, u1: 0.45 },
  { t0: 445, t1: 457, u0: 0.50, u1: 0.59 },
  { t0: 457, t1: 470, u0: 0.64, u1: 0.73 },
  { t0: 470, t1: 482, u0: 0.77, u1: 0.85 },
  { t0: 482, t1: 493, u0: 0.89, u1: 0.95 },
  { t0: 493, t1: 505, u0: 0.955, u1: 0.985 }
]

function evalRover(t) {
  if (t < 380) {
    return {
      visible: true,
      x: 24,
      z: -8,
      heading: angleOf(236, -152),
      speed: 0,
      wheelTurn: 0,
      headlights: (t >= 284 && t < 306) ? 0.25 : 0,
      cargo: 0
    }
  }
  if (t < 400) {
    const cargo = smoothstep(382, 396, t)
    return {
      visible: true,
      x: 24,
      z: -8,
      heading: angleOf(236, -152),
      speed: 0,
      wheelTurn: 0,
      headlights: smoothstep(392, 399, t) * 0.45,
      cargo
    }
  }
  if (t <= 505) {
    let seg = DRIVE_SEGMENTS[DRIVE_SEGMENTS.length - 1]
    for (let i = 0; i < DRIVE_SEGMENTS.length; i++) {
      if (t <= DRIVE_SEGMENTS[i].t1) {
        seg = DRIVE_SEGMENTS[i]
        break
      }
    }
    const localU = saturate((t - seg.t0) / (seg.t1 - seg.t0))
    const easedU = seg.t1 === 505 ? 1 - Math.pow(1 - localU, 2.2) : (seg.t0 === 400 ? smoothstep(0, 1, localU) : localU)
    const u = lerp(seg.u0, seg.u1, easedU)
    const s = routeSample(u)
    const approxTotalDist = 3150
    const duDt = (seg.u1 - seg.u0) / (seg.t1 - seg.t0)
    const speedFactor = seg.t1 === 505 ? 2.2 * (1 - localU) : (seg.t0 === 400 ? 6 * localU * (1 - localU) * 0.7 + 0.3 : 1)
    const speed = clamp(duDt * approxTotalDist * speedFactor, 0, 10.5)
    const isNight = (t >= 457 && t < 482) ? 1.0 : (t >= 482 && t < 493 ? 0.65 : 0.25)

    let rx = s.x
    let rz = s.z
    let rHeading = s.heading
    if (seg.t1 === 505) {
      const pullOff = smootherstep(0.15, 1.0, localU)
      rx = lerp(s.x, PARKED_ROVER.x, pullOff)
      rz = lerp(s.z, PARKED_ROVER.z, pullOff)
      rHeading = lerpAngle(s.heading, PARKED_ROVER.heading, pullOff)
    }

    return {
      visible: true,
      x: rx,
      z: rz,
      heading: rHeading,
      speed,
      wheelTurn: u * approxTotalDist / 0.55,
      headlights: isNight,
      cargo: 1
    }
  }
  return {
    visible: true,
    x: PARKED_ROVER.x,
    z: PARKED_ROVER.z,
    heading: PARKED_ROVER.heading,
    speed: 0,
    wheelTurn: 0.08,
    headlights: t < 556 ? 0.55 : 0.25,
    cargo: 1
  }
}

function evalAscent(t) {
  if (t < 138) {
    const preIgnite = smoothstep(135.5, 138, t) * 0.35
    return { visible: true, altitude: 0, flame: preIgnite }
  }
  if (t <= 162) {
    const dt = t - 138
    const u = dt / 22
    const altitude = 2000 * Math.pow(Math.max(0, u), 2.35)
    const flame = t < 160.5 ? saturate(0.85 + 0.15 * Math.sin(t * 27)) : smoothstep(162, 160.5, t)
    return { visible: true, altitude, flame }
  }
  return { visible: false, altitude: 2600, flame: 0 }
}

function evalLander(t) {
  const lx = PICKUP.x
  const lz = PICKUP.z
  if (t < 524) {
    return { visible: false, x: lx, z: lz, altitude: 680, flame: 0, legs: 0, hatch: 0 }
  }
  if (t < 528) {
    const u = (t - 524) / 4
    return { visible: true, x: lx, z: lz, altitude: lerp(620, 440, u), flame: smoothstep(524, 527, t) * 0.85, legs: 0, hatch: 0 }
  }
  if (t <= 552) {
    const u = saturate((t - 528) / 24)
    const altitude = 440 * Math.pow(1 - u, 2.25)
    const nearGround = smoothstep(220, 10, altitude)
    const shutdown = smoothstep(552, 550.8, t)
    const flame = saturate((0.65 + 0.35 * nearGround) * shutdown)
    const legs = smoothstep(539, 543.5, t)
    return { visible: true, x: lx, z: lz, altitude, flame, legs, hatch: 0 }
  }
  if (t < 573) {
    const hatchOpen = smoothstep(556, 559.5, t) * (1 - smoothstep(570.0, 572.2, t))
    const preBurn = smoothstep(571.5, 573, t) * 0.55
    return { visible: true, x: lx, z: lz, altitude: 0, flame: preBurn, legs: 1, hatch: hatchOpen }
  }
  const dt = t - 573
  const altitude = 920 * Math.pow(dt / 22, 2.15)
  const legs = 1 - smoothstep(575, 579, t)
  const flame = t < 595 ? 1 : smoothstep(599, 595, t)
  return { visible: t < 599, x: lx, z: lz, altitude, flame, legs, hatch: 0 }
}

function evalHabitat(t) {
  const mastFall = smoothstep(118, 121, t)
  let panelDust = 0.08
  if (t >= 70 && t < 160) panelDust = lerp(0.08, 0.95, smoothstep(82, 155, t))
  else if (t >= 160 && t < 235) panelDust = 0.95
  else if (t >= 235 && t < 263) panelDust = lerp(0.95, 0.14, smoothstep(244, 261, t))
  else if (t >= 263) panelDust = 0.14

  const drill = (t >= 260 && t < 285) ? smoothstep(260, 263, t) * (1 - smoothstep(282, 285, t)) : (t >= 285 ? 0.2 : 0)

  let domeGlow = 0.18
  if (t >= 115 && t < 205) domeGlow = 0.08
  else if (t >= 205 && t < 275) domeGlow = 0.35
  else if (t >= 275 && t < 312) domeGlow = 1.0
  else if (t >= 312 && t < 405) domeGlow = 0.45
  else if (t >= 405) domeGlow = 0.3

  let dishYaw = 0.4
  let dishPitch = 0.35
  if (t >= 118 && t < 306) {
    dishYaw = 0.4
    dishPitch = -0.15
  } else if (t >= 306 && t < 330) {
    const u = smoothstep(308, 327, t)
    dishYaw = lerp(0.4, 0.95, u)
    dishPitch = lerp(-0.15, 0.55, u)
  } else if (t >= 330 && t < 365) {
    const scan = smoothstep(330, 344, t)
    dishYaw = lerp(0.95, 1.58, scan)
    dishPitch = lerp(0.55, 0.78, scan)
  } else if (t >= 365) {
    dishYaw = 1.58
    dishPitch = 0.78
  }

  let dishBlink = 0
  if (t >= 334 && t < 400) {
    const pulse = Math.sin((t - 334) * Math.PI * 2 * 1.25)
    dishBlink = pulse > 0.2 ? 1 : 0.08
  } else if (t >= 400) {
    dishBlink = Math.sin(t * 3.0) > 0.5 ? 0.6 : 0.05
  }

  return { mastFall, dishYaw, dishPitch, dishBlink, domeGlow, panelDust, drill }
}

const HERO_ACT1 = [
  { t: 0, x: -92, z: 76, pose: 'walk' },
  { t: 70, x: -34, z: 28, pose: 'walk' }
]
const CREWA_ACT1 = [
  { t: 0, x: -96, z: 80, pose: 'walk' },
  { t: 70, x: -38, z: 32, pose: 'walk' }
]
const CREWB_ACT1 = [
  { t: 0, x: -89, z: 81, pose: 'walk' },
  { t: 70, x: -31, z: 33, pose: 'walk' }
]

const HERO_STORM = [
  { t: 70, x: -34, z: 28, pose: 'walk' },
  { t: 82, x: -22, z: 18, pose: 'stand', lockHeading: angleOf(-120, 95) },
  { t: 95, x: -20, z: 16, pose: 'run' },
  { t: 120, x: 13.5, z: 6.2, pose: 'run' }
]
const CREWA_STORM = [
  { t: 70, x: -38, z: 32, pose: 'walk' },
  { t: 82, x: -25, z: 21, pose: 'stand', lockHeading: angleOf(-120, 95) },
  { t: 94, x: -22, z: 19, pose: 'run' },
  { t: 123, x: 64, z: -38, pose: 'run' },
  { t: 135, x: ASCENT_PAD.x - 4, z: ASCENT_PAD.z + 3, pose: 'climb' }
]
const CREWB_STORM = [
  { t: 70, x: -31, z: 33, pose: 'walk' },
  { t: 82, x: -19, z: 22, pose: 'stand', lockHeading: angleOf(-120, 95) },
  { t: 94, x: -16, z: 19, pose: 'run' },
  { t: 122, x: 70, z: -42, pose: 'run' },
  { t: 134, x: ASCENT_PAD.x - 3, z: ASCENT_PAD.z + 2, pose: 'climb' }
]

function evalHeroPose(t) {
  if (t < 70) {
    const h = evalPath(HERO_ACT1, t, 1.35)
    return { visible: true, x: h.x, z: h.z, heading: h.heading, pose: h.pose, phase: h.phase, lamp: 0, buried: 0 }
  }
  if (t < 160) {
    const lampLvl = smoothstep(92, 108, t)
    if (t < 120) {
      const h = evalPath(HERO_STORM, t, 1.8)
      return { visible: true, x: h.x, z: h.z, heading: h.heading, pose: h.pose, phase: h.phase, lamp: lampLvl, buried: 0 }
    }
    if (t < 122.4) {
      const u = (t - 120) / 2.4
      return {
        visible: true,
        x: lerp(13.5, 16.2, u),
        z: lerp(6.2, 4.8, u),
        heading: angleOf(ASCENT_PAD.x - 14, ASCENT_PAD.z - 6),
        pose: 'fall',
        phase: u * 1.6,
        lamp: lampLvl * (1 - u * 0.6),
        buried: u * 0.25
      }
    }
    const bur = lerp(0.25, 0.72, smoothstep(122.4, 158, t))
    return {
      visible: true,
      x: 16.2,
      z: 4.8,
      heading: angleOf(ASCENT_PAD.x - 14, ASCENT_PAD.z - 6),
      pose: 'lie',
      phase: 0,
      lamp: 0.14,
      buried: bur
    }
  }
  if (t < 235) {
    if (t < 168) {
      return { visible: true, x: 16.2, z: 4.8, heading: 1.9, pose: 'lie', phase: 0, lamp: 0.12, buried: 0.72 }
    }
    if (t < 180) {
      const u = smoothstep(168, 180, t)
      return {
        visible: true,
        x: lerp(16.2, 16.6, u),
        z: lerp(4.8, 4.4, u),
        heading: lerpAngle(1.9, angleOf(-16.6, -4.4), u),
        pose: u < 0.6 ? 'crawl' : 'kneel',
        phase: (t - 168) * 0.7,
        lamp: 0.35,
        buried: lerp(0.72, 0.08, u)
      }
    }
    if (t < 192) {
      const u = smoothstep(180, 188, t)
      return {
        visible: true,
        x: 16.6,
        z: 4.4,
        heading: lerpAngle(angleOf(-16.6, -4.4), angleOf(ASCENT_PAD.x - 16.6, ASCENT_PAD.z - 4.4), smoothstep(184, 191, t)),
        pose: u < 0.45 ? 'kneel' : 'stand',
        phase: t * 0.4,
        lamp: 0.25,
        buried: lerp(0.08, 0, u)
      }
    }
    if (t < 209) {
      const walkBack = [
        { t: 192, x: 18.0, z: 3.5, pose: 'walk' },
        { t: 208.5, x: 15.2, z: 1.2, pose: 'walk' }
      ]
      const h = evalPath(walkBack, t, 1.15)
      return { visible: true, x: h.x, z: h.z, heading: h.heading, pose: h.pose, phase: h.phase, lamp: 0.2, buried: 0 }
    }
    return {
      visible: true,
      x: 22,
      z: -18,
      heading: angleOf(ASCENT_PAD.x - 22, ASCENT_PAD.z + 18),
      pose: 'stand',
      phase: t * 0.3,
      lamp: 0,
      buried: 0
    }
  }
  if (t < 330) {
    if (t < 244) {
      return { visible: true, x: 28, z: 4, heading: 1.5, pose: 'walk', phase: (t - 235) * 0.9, lamp: 0, buried: 0 }
    }
    if (t < 263) {
      const u = (t - 244) / 19
      return {
        visible: true,
        x: lerp(30, 48, u),
        z: lerp(3, -2, Math.sin(u * Math.PI)),
        heading: 0.25,
        pose: 'work',
        phase: t * 1.35,
        lamp: 0,
        buried: 0
      }
    }
    if (t < 284) {
      return {
        visible: true,
        x: 27.6,
        z: -24.0,
        heading: angleOf(2.4, -2.0),
        pose: t < 276 ? 'work' : 'kneel',
        phase: t * 1.1,
        lamp: 0.15,
        buried: 0
      }
    }
    if (t < 306) {
      return {
        visible: true,
        x: -10,
        z: -12.5,
        heading: Math.PI,
        pose: 'stand',
        phase: t * 0.35,
        lamp: 0.45,
        buried: 0
      }
    }
    return {
      visible: true,
      x: -18.2,
      z: 11.4,
      heading: angleOf(2.2, -1.4),
      pose: 'work',
      phase: t * 1.5,
      lamp: 0.6,
      buried: 0
    }
  }
  if (t < 400) {
    if (t < 355) {
      return {
        visible: true,
        x: -18.0,
        z: 11.6,
        heading: angleOf(2.0, -1.6),
        pose: t < 343 ? 'stand' : 'work',
        phase: t * 0.45,
        lamp: 0,
        buried: 0
      }
    }
    if (t < 369) {
      return {
        visible: true,
        x: -18.4,
        z: 11.8,
        heading: 1.55,
        pose: 'stand',
        phase: t * 0.3,
        lamp: 0,
        buried: 0
      }
    }
    if (t < 394) {
      const loadPath = [
        { t: 369, x: 31, z: -15, pose: 'walk' },
        { t: 378, x: 25.8, z: -9.8, pose: 'work', lockHeading: angleOf(-1.8, 1.8) },
        { t: 394, x: 25.8, z: -9.8, pose: 'work', lockHeading: angleOf(-1.8, 1.8) }
      ]
      const h = evalPath(loadPath, t, 1.3)
      return { visible: true, x: h.x, z: h.z, heading: h.heading, pose: h.pose, phase: t * 1.1, lamp: 0, buried: 0 }
    }
    return {
      visible: t < 398.5,
      x: 23.2,
      z: -6.8,
      heading: Math.PI,
      pose: 'climb',
      phase: (t - 394) * 0.9,
      lamp: 0,
      buried: 0
    }
  }
  if (t <= 505) {
    const r = evalRover(t)
    return { visible: false, x: r.x, z: r.z, heading: r.heading, pose: 'stand', phase: 0, lamp: 0, buried: 0 }
  }
  if (t < 572) {
    if (t < 516) {
      const walkOut = [
        { t: 505, x: PARKED_ROVER.x + 5, z: PARKED_ROVER.z + 6, pose: 'walk' },
        { t: 515.5, x: PICKUP.x - 16, z: PICKUP.z + 12, pose: 'stand' }
      ]
      const h = evalPath(walkOut, t, 1.25)
      return { visible: true, x: h.x, z: h.z, heading: angleOf(PICKUP.x - h.x, PICKUP.z - h.z), pose: h.pose, phase: h.phase, lamp: 0.2, buried: 0 }
    }
    if (t < 528) {
      return {
        visible: true,
        x: PICKUP.x - 16,
        z: PICKUP.z + 12,
        heading: angleOf(16, -12),
        pose: t < 520 ? 'kneel' : 'wave',
        phase: t * 0.9,
        lamp: 0.25,
        buried: 0
      }
    }
    if (t < 558) {
      const backStep = smoothstep(538, 547, t)
      return {
        visible: true,
        x: lerp(PICKUP.x - 16, PICKUP.x - 21, backStep),
        z: lerp(PICKUP.z + 12, PICKUP.z + 15.5, backStep),
        heading: angleOf(21, -15.5),
        pose: t < 533 ? 'wave' : 'stand',
        phase: t * 0.5,
        lamp: 0.3,
        buried: 0
      }
    }
    if (t < 569) {
      const boardPath = [
        { t: 558, x: PICKUP.x - 21, z: PICKUP.z + 15.5, pose: 'walk' },
        { t: 566.5, x: PICKUP.x - 3.2, z: PICKUP.z + 2.4, pose: 'walk' },
        { t: 569, x: PICKUP.x - 1.2, z: PICKUP.z + 0.9, pose: 'climb' }
      ]
      const h = evalPath(boardPath, t, 1.2)
      return {
        visible: true,
        x: h.x,
        z: h.z,
        heading: angleOf(PICKUP.x - h.x, PICKUP.z - h.z),
        pose: t > 566.5 ? 'climb' : 'walk',
        phase: h.phase,
        lamp: 0.35,
        buried: 0
      }
    }
    return { visible: false, x: PICKUP.x, z: PICKUP.z, heading: 0, pose: 'stand', phase: 0, lamp: 0, buried: 0 }
  }
  return { visible: false, x: PICKUP.x, z: PICKUP.z, heading: 0, pose: 'stand', phase: 0, lamp: 0, buried: 0 }
}

function evalCrewAPose(t) {
  if (t < 70) {
    const a = evalPath(CREWA_ACT1, t, 1.38)
    return { visible: true, x: a.x, z: a.z, heading: a.heading, pose: a.pose, phase: a.phase + 0.35, lamp: 0, buried: 0 }
  }
  if (t < 160) {
    const a = evalPath(CREWA_STORM, t, 1.85)
    const lampLvl = smoothstep(92, 108, t)
    return {
      visible: t < 135.5,
      x: a.x,
      z: a.z,
      heading: a.heading,
      pose: t > 132 ? 'climb' : a.pose,
      phase: a.phase,
      lamp: lampLvl,
      buried: 0
    }
  }
  return { visible: false, x: 0, z: 0, heading: 0, pose: 'stand', phase: 0, lamp: 0, buried: 0 }
}

function evalCrewBPose(t) {
  if (t < 70) {
    const b = evalPath(CREWB_ACT1, t, 1.32)
    return { visible: true, x: b.x, z: b.z, heading: b.heading, pose: b.pose, phase: b.phase + 0.7, lamp: 0, buried: 0 }
  }
  if (t < 160) {
    const b = evalPath(CREWB_STORM, t, 1.85)
    const lampLvl = smoothstep(92, 108, t)
    return {
      visible: t < 134.8,
      x: b.x,
      z: b.z,
      heading: b.heading,
      pose: t > 131 ? 'climb' : b.pose,
      phase: b.phase + 0.4,
      lamp: lampLvl,
      buried: 0
    }
  }
  return { visible: false, x: 0, z: 0, heading: 0, pose: 'stand', phase: 0, lamp: 0, buried: 0 }
}

function evalActors(t) {
  return {
    hero: evalHeroPose(t),
    crewA: evalCrewAPose(t),
    crewB: evalCrewBPose(t),
    habitat: evalHabitat(t),
    rover: evalRover(t),
    ascent: evalAscent(t),
    lander: evalLander(t)
  }
}

function dampedHero(t, shotStart, tau = 0.36) {
  const t0 = clamp(t, shotStart, DURATION)
  const t1 = clamp(t - tau * 0.55, shotStart, DURATION)
  const t2 = clamp(t - tau * 1.35, shotStart, DURATION)
  const h0 = evalHeroPose(t0)
  const h1 = evalHeroPose(t1)
  const h2 = evalHeroPose(t2)
  const x = h0.x * 0.46 + h1.x * 0.36 + h2.x * 0.18
  const z = h0.z * 0.46 + h1.z * 0.36 + h2.z * 0.18
  const hd = lerpAngle(lerpAngle(h2.heading, h1.heading, 0.67), h0.heading, 0.46)
  return { x, z, heading: hd, pose: h0.pose, buried: h0.buried }
}

function dampedRover(t, shotStart, tau = 0.48) {
  const t0 = clamp(t, shotStart, DURATION)
  const t1 = clamp(t - tau * 0.55, shotStart, DURATION)
  const t2 = clamp(t - tau * 1.35, shotStart, DURATION)
  const r0 = evalRover(t0)
  const r1 = evalRover(t1)
  const r2 = evalRover(t2)
  const x = r0.x * 0.46 + r1.x * 0.36 + r2.x * 0.18
  const z = r0.z * 0.46 + r1.z * 0.36 + r2.z * 0.18
  const hd = lerpAngle(lerpAngle(r2.heading, r1.heading, 0.67), r0.heading, 0.46)
  return { x, z, heading: hd, speed: r0.speed }
}

function suitEyeHeight(pose, buried = 0) {
  let h = 1.63
  if (pose === 'run') h = 1.56
  else if (pose === 'work') h = 1.46
  else if (pose === 'kneel') h = 1.08
  else if (pose === 'crawl') h = 0.62
  else if (pose === 'fall') h = 0.95
  else if (pose === 'lie') h = 0.34
  return Math.max(0.22, h - buried * 0.48)
}

function evalEnv(t, actors, shotExposure) {
  let sunElev = 0.35
  let sunAzim = 1.15
  let storm = 0.04
  let haze = 0.16
  let night = 0
  let exposure = 1.0
  let stormWall = 0
  let devils = []

  if (t < 70) {
    const u = t / 70
    sunElev = lerp(0.30, 0.37, u)
    sunAzim = lerp(1.08, 1.18, u)
    storm = 0.03
    haze = 0.15
    exposure = 0.98
  } else if (t < 160) {
    const u = (t - 70) / 90
    sunElev = lerp(0.37, 0.26, u)
    sunAzim = lerp(1.18, 1.32, u)
    stormWall = smoothstep(70, 108, t)
    storm = smoothstep(76, 126, t)
    haze = lerp(0.18, 0.96, smoothstep(72, 130, t))
    exposure = lerp(0.96, 0.56, smoothstep(76, 145, t))
  } else if (t < 235) {
    if (t < 180) {
      const u = (t - 160) / 20
      sunElev = lerp(0.25, 0.18, u)
      sunAzim = 4.45
      storm = lerp(0.72, 0.34, u)
      stormWall = lerp(0.38, 0.08, u)
      haze = lerp(0.75, 0.40, u)
      exposure = lerp(0.70, 0.90, u)
    } else if (t < 209) {
      const u = (t - 180) / 29
      sunElev = lerp(0.18, 0.08, u)
      sunAzim = lerp(4.45, 4.62, u)
      storm = lerp(0.34, 0.10, u)
      haze = lerp(0.40, 0.24, u)
      exposure = 0.94
    } else {
      const u = (t - 209) / 26
      sunElev = lerp(0.06, -0.035, u)
      sunAzim = lerp(4.64, 4.74, u)
      storm = 0.05
      haze = 0.20
      night = smoothstep(225, 235, t) * 0.35
      exposure = lerp(0.98, 1.08, u)
    }
  } else if (t < 330) {
    if (t < 244) {
      const u = (t - 235) / 9
      const arc = u * Math.PI * 2.2
      sunElev = 0.22 + Math.sin(arc) * 0.55
      sunAzim = 1.2 + u * 5.2
      night = smoothstep(0.02, -0.14, sunElev)
      haze = 0.18
      storm = 0.04
      exposure = lerp(0.92, 1.52, night)
    } else if (t < 263) {
      const u = (t - 244) / 19
      sunElev = lerp(0.52, 0.64, u)
      sunAzim = lerp(1.5, 1.8, u)
      haze = 0.16
      exposure = 0.93
    } else if (t < 284) {
      const u = (t - 263) / 21
      sunElev = lerp(0.34, 0.14, u)
      sunAzim = lerp(3.9, 4.3, u)
      haze = 0.20
      exposure = 0.96
    } else if (t < 306) {
      const u = (t - 284) / 22
      sunElev = lerp(-0.24, -0.34, u)
      sunAzim = lerp(5.1, 5.5, u)
      night = 0.88
      haze = 0.06
      storm = 0.01
      exposure = 1.68
    } else {
      const u = (t - 306) / 24
      sunElev = lerp(0.28, 0.44, u)
      sunAzim = lerp(1.25, 1.55, u)
      night = 0
      haze = 0.17
      exposure = 0.96
    }
  } else if (t < 400) {
    const u = (t - 330) / 70
    sunElev = lerp(1.06, 0.92, u)
    sunAzim = lerp(2.5, 3.1, u)
    storm = 0.04
    haze = 0.18
    exposure = 0.88
  } else if (t < 505) {
    if (t < 433) {
      const u = (t - 400) / 33
      sunElev = lerp(0.98, 0.78, u)
      sunAzim = lerp(2.8, 3.4, u)
      haze = 0.22
      storm = 0.07
      exposure = 0.87
    } else if (t < 457) {
      const u = (t - 433) / 24
      sunElev = lerp(0.62, 0.34, u)
      sunAzim = lerp(3.7, 4.2, u)
      haze = 0.27
      storm = 0.12
      exposure = 0.92
      const d1x = lerp(1180, 1460, u)
      const d1z = lerp(-980, -760, u)
      const d2x = lerp(1520, 1690, u)
      const d2z = lerp(-1050, -1240, u)
      devils = [
        { x: d1x, z: d1z, radius: 18, height: 185, strength: 0.92 },
        { x: d2x, z: d2z, radius: 12, height: 130, strength: 0.65 }
      ]
    } else if (t < 482) {
      const u = (t - 457) / 25
      sunElev = lerp(-0.22, -0.30, u)
      sunAzim = lerp(5.2, 5.6, u)
      night = 0.86
      haze = 0.07
      storm = 0.02
      exposure = 1.72
    } else {
      const u = (t - 482) / 23
      sunElev = lerp(0.01, 0.16, u)
      sunAzim = lerp(0.95, 1.12, u)
      night = lerp(0.28, 0.0, smoothstep(482, 492, t))
      haze = 0.18
      storm = 0.04
      exposure = lerp(1.10, 0.96, smoothstep(482, 493, t))
    }
  } else if (t < 572) {
    const u = (t - 505) / 67
    sunElev = lerp(0.24, 0.12, u)
    sunAzim = lerp(1.18, 2.38, u)
    storm = 0.04
    haze = lerp(0.16, 0.23, smoothstep(535, 555, t))
    exposure = 0.98
  } else {
    const u = (t - 572) / 28
    sunElev = lerp(0.05, -0.035, u)
    sunAzim = lerp(2.42, 2.52, u)
    storm = 0.03
    haze = 0.15
    night = smoothstep(584, 598, t) * 0.35
    exposure = lerp(1.02, 1.12, u)
  }

  exposure *= shotExposure

  let blast = null
  if (actors.ascent.visible && t >= 137 && actors.ascent.altitude < 65) {
    const bStr = (1 - actors.ascent.altitude / 65) * actors.ascent.flame
    if (bStr > 0.02) {
      blast = {
        x: ASCENT_PAD.x,
        y: groundY(ASCENT_PAD.x, ASCENT_PAD.z),
        z: ASCENT_PAD.z,
        strength: saturate(bStr)
      }
    }
  } else if (actors.lander.visible && actors.lander.altitude < 60 && actors.lander.flame > 0.02) {
    const bStr = (1 - actors.lander.altitude / 60) * actors.lander.flame
    blast = {
      x: actors.lander.x,
      y: groundY(actors.lander.x, actors.lander.z),
      z: actors.lander.z,
      strength: saturate(bStr * 1.15)
    }
  }

  let flare = null
  if (t >= 520 && t < 566) {
    const held = t < 533.5
    const fx = held ? actors.hero.x + Math.sin(actors.hero.heading) * 0.55 : PICKUP.x - 14.8
    const fz = held ? actors.hero.z + Math.cos(actors.hero.heading) * 0.55 : PICKUP.z + 11.2
    const fy = held ? groundY(fx, fz, 1.85) : groundY(fx, fz, 0.24)
    flare = { x: fx, y: fy, z: fz }
  }

  return { sunElev, sunAzim, storm, haze, night, exposure, stormWall, devils, blast, flare }
}

const SHOTS = [
  {
    start: 0, end: 13, mm: 24, fNumber: 11, shake: 0.015, roll: 0.012, exp: 0.98,
    eval(u, t) {
      const e = dollyEase(u, 0.25)
      const pos = lerp3([MESA.x + 640, 345, MESA.z + 525], [MESA.x + 385, 290, MESA.z + 305], e)
      const lagE = dollyEase(saturate(u - 0.04), 0.25)
      const target = lerp3([MESA.x - 55, 178, MESA.z - 15], [MESA.x + 25, 160, MESA.z - 95], lagE)
      const roll = Math.sin(u * Math.PI) * 0.018
      return { position: pos, target, focus: 540, roll }
    }
  },
  {
    start: 13, end: 25, mm: 28, fNumber: 9, shake: 0.02, roll: -0.01, exp: 1.0,
    eval(u) {
      const e = dollyEase(u, 0.24)
      const pos = lerp3([-255, 114, 205], [-98, 46, 84], e)
      const lagE = dollyEase(saturate(u - 0.05), 0.24)
      const habSubj = lerp3([12, 4.5, -4], [18, 3.8, -6], lagE)
      const target = frameThirds(pos, habSubj, 0.35, -0.08, lensFov(28))
      return { position: pos, target, focus: dist3(pos, habSubj), roll: -Math.sin(u * Math.PI) * 0.014 }
    }
  },
  {
    start: 25, end: 36, mm: 180, fNumber: 5.6, shake: 0.0, roll: 0, exp: 0.96,
    eval(u, t, actors) {
      const pos = [34, groundY(34, -22, 2.65), -22]
      const dh = dampedHero(t, 25, 0.55)
      const lead = forwardOffset(dh.x, dh.z, dh.heading, 1.4, 0)
      const subj = [lead[0], groundY(dh.x, dh.z, 1.55), lead[1]]
      const target = frameThirds(pos, subj, -0.45, 0.05, lensFov(180))
      const eyeDist = dist3(pos, [actors.hero.x, groundY(actors.hero.x, actors.hero.z, 1.63), actors.hero.z])
      return { position: pos, target, focus: eyeDist }
    }
  },
  {
    start: 36, end: 47, mm: 32, fNumber: 5.6, shake: 0.09, roll: 0, exp: 1.0,
    eval(u, t, actors) {
      const lagCam = dampedHero(t, 36, 0.65)
      const fl = steadicamFloat(t, 0.032, 0.024)
      const behind = forwardOffset(lagCam.x, lagCam.z, lagCam.heading, -5.8, 1.35 + fl[0])
      const pos = [behind[0], groundY(behind[0], behind[1], 1.46 + fl[1]), behind[1]]
      const dh = dampedHero(t, 36, 0.35)
      const subj = [dh.x, groundY(dh.x, dh.z, 1.52), dh.z]
      const target = frameThirds(pos, subj, -0.35, 0.04, lensFov(32))
      const heroEye = [actors.hero.x, groundY(actors.hero.x, actors.hero.z, 1.63), actors.hero.z]
      return { position: pos, target, focus: dist3(pos, heroEye) }
    }
  },
  {
    start: 47, end: 58, mm: 50, fNumber: 4.0, shake: 0.05, roll: 0, exp: 1.0,
    eval(u, t, actors) {
      const e = dollyEase(u, 0.22)
      const lagCam = dampedHero(t, 47, 0.45)
      const side = forwardOffset(lagCam.x, lagCam.z, lagCam.heading, lerp(4.8, 3.3, e), lerp(-3.8, -2.5, e))
      const pos = [side[0], groundY(side[0], side[1], 1.58), side[1]]
      const dh = dampedHero(t, 47, 0.30)
      const subj = [dh.x, groundY(dh.x, dh.z, 1.60), dh.z]
      const target = frameThirds(pos, subj, 0.55, 0.07, lensFov(50))
      const heroEye = [actors.hero.x, groundY(actors.hero.x, actors.hero.z, 1.63), actors.hero.z]
      return { position: pos, target, focus: dist3(pos, heroEye) }
    }
  },
  {
    start: 58, end: 70, mm: 85, fNumber: 2.2, shake: 0.04, roll: 0, exp: 0.96,
    eval(u, t, actors) {
      const e = dollyEase(u, 0.26)
      const lagCam = dampedHero(t, 58, 0.38)
      const front = forwardOffset(lagCam.x, lagCam.z, lagCam.heading, lerp(3.4, 2.35, e), 0.55 - e * 0.25)
      const pos = [front[0], groundY(front[0], front[1], 1.66), front[1]]
      const dh = dampedHero(t, 58, 0.24)
      const eyeY = groundY(dh.x, dh.z, 1.64)
      const target = frameThirds(pos, [dh.x, eyeY, dh.z], -0.42, 0.05, lensFov(85))
      const visorDist = dist3(pos, [actors.hero.x, groundY(actors.hero.x, actors.hero.z, 1.64), actors.hero.z])
      const focus = lerp(visorDist + 2.8, visorDist, smootherstep(0.10, 0.48, u))
      return { position: pos, target, focus }
    }
  },

  {
    start: 70, end: 81, mm: 200, fNumber: 8.0, shake: 0.0, roll: 0, exp: 0.94,
    eval(u) {
      const e = dollyEase(u, 0.3)
      const pos = [76, groundY(76, -56, 8.5), -56]
      const target = lerp3([-300, 34, 235], [-355, 48, 278], e)
      return { position: pos, target, focus: 260 }
    }
  },
  {
    start: 81, end: 90, mm: 65, fNumber: 2.8, shake: 0.14, roll: 0.008, exp: 0.95,
    eval(u, t, actors) {
      const e = dollyEase(u, 0.22)
      const dh = dampedHero(t, 81, 0.32)
      const camXZ = forwardOffset(dh.x, dh.z, dh.heading, lerp(4.4, 3.2, e), 1.55)
      const pos = [camXZ[0], groundY(camXZ[0], camXZ[1], 1.58), camXZ[1]]
      const eye = [dh.x, groundY(dh.x, dh.z, 1.62), dh.z]
      const target = frameThirds(pos, eye, -0.5, 0.06, lensFov(65))
      const exactEye = [actors.hero.x, groundY(actors.hero.x, actors.hero.z, 1.62), actors.hero.z]
      return { position: pos, target, focus: dist3(pos, exactEye) }
    }
  },
  {
    start: 90, end: 99, mm: 135, fNumber: 8.0, shake: 0.06, roll: -0.01, exp: 0.90,
    eval(u) {
      const e = dollyEase(u, 0.25)
      const pos = [-44, groundY(-44, 35, 3.2), 35]
      const target = lerp3([185, 58, 138], [235, 76, 172], e)
      return { position: pos, target, focus: 180 }
    }
  },
  {
    start: 99, end: 110, mm: 28, fNumber: 4.0, shake: 0.78, roll: 0.032, exp: 0.92,
    eval(u, t, actors) {
      const lagCam = dampedHero(t, 99, 0.42)
      const chase = forwardOffset(lagCam.x, lagCam.z, lagCam.heading, -5.2, -1.55)
      const pos = [chase[0], groundY(chase[0], chase[1], 1.52), chase[1]]
      const dh = dampedHero(t, 99, 0.28)
      const subj = [dh.x, groundY(dh.x, dh.z, 1.50), dh.z]
      const target = frameThirds(pos, subj, 0.35, 0.04, lensFov(28))
      const exactEye = [actors.hero.x, groundY(actors.hero.x, actors.hero.z, 1.56), actors.hero.z]
      return { position: pos, target, focus: dist3(pos, exactEye) }
    }
  },
  {
    start: 110, end: 117.5, mm: 35, fNumber: 4.0, shake: 0.85, roll: -0.036, exp: 0.90,
    eval(u, t, actors) {
      const a0 = evalCrewAPose(t)
      const aLag = evalCrewAPose(Math.max(110, t - 0.32))
      const lead = forwardOffset(aLag.x, aLag.z, aLag.heading, 6.2, 2.2)
      const pos = [lead[0], groundY(lead[0], lead[1], 1.54), lead[1]]
      const subj = [aLag.x, groundY(aLag.x, aLag.z, 1.52), aLag.z]
      const target = frameThirds(pos, subj, -0.4, 0.05, lensFov(35))
      const eye = [a0.x, groundY(a0.x, a0.z, 1.56), a0.z]
      return { position: pos, target, focus: dist3(pos, eye) }
    }
  },
  {
    start: 117.5, end: 124.5, mm: 32, fNumber: 4.0, shake: 0.96, roll: 0.052, exp: 0.88,
    eval(u, t, actors) {
      const e = dollyEase(u, 0.18)
      const pos = lerp3([26.5, groundY(26.5, 18.5, 2.1), 18.5], [22.8, groundY(22.8, 13.8, 1.65), 13.8], e)
      const dh = dampedHero(t, 117.5, 0.22)
      const mastPt = [14, groundY(14, 8, 6.5), 8]
      const heroPt = [dh.x, groundY(dh.x, dh.z, suitEyeHeight(dh.pose, dh.buried)), dh.z]
      const whip = smootherstep(0.16, 0.58, u)
      const rawSubj = lerp3(mastPt, heroPt, whip)
      const target = frameThirds(pos, rawSubj, 0.25, 0.04, lensFov(32))
      const exactHero = [actors.hero.x, groundY(actors.hero.x, actors.hero.z, suitEyeHeight(actors.hero.pose, actors.hero.buried)), actors.hero.z]
      return { position: pos, target, focus: lerp(dist3(pos, mastPt), dist3(pos, exactHero), whip) }
    }
  },
  {
    start: 124.5, end: 132, mm: 50, fNumber: 2.4, shake: 0.72, roll: -0.065, exp: 0.86,
    eval(u, t, actors) {
      const e = dollyEase(u, 0.24)
      const pos = lerp3([20.0, groundY(20.0, 7.8, 1.48), 7.8], [21.3, groundY(21.3, 8.8, 1.52), 8.8], e)
      const dh = dampedHero(t, 124.5, 0.28)
      const subj = [dh.x, groundY(dh.x, dh.z, 0.42), dh.z]
      const target = frameThirds(pos, subj, -0.35, 0.02, lensFov(50))
      return { position: pos, target, focus: dist3(pos, [actors.hero.x, groundY(actors.hero.x, actors.hero.z, 0.38), actors.hero.z]) }
    }
  },
  {
    start: 132, end: 141, mm: 35, fNumber: 5.6, shake: 0.74, roll: 0.022, exp: 0.92,
    eval(u, t, actors) {
      const e = dollyEase(u, 0.2)
      const pos = lerp3([ASCENT_PAD.x - 46, groundY(ASCENT_PAD.x - 46, ASCENT_PAD.z + 31, 2.8), ASCENT_PAD.z + 31], [ASCENT_PAD.x - 52, groundY(ASCENT_PAD.x - 52, ASCENT_PAD.z + 35, 3.2), ASCENT_PAD.z + 35], e)
      const lagAlt = evalAscent(Math.max(132, t - 0.35)).altitude
      const craftSubj = [ASCENT_PAD.x, groundY(ASCENT_PAD.x, ASCENT_PAD.z, 6.5 + lagAlt * 0.82), ASCENT_PAD.z]
      const target = frameThirds(pos, craftSubj, 0.3, -0.05, lensFov(35))
      return { position: pos, target, focus: dist3(pos, [ASCENT_PAD.x, groundY(ASCENT_PAD.x, ASCENT_PAD.z, 6.5 + actors.ascent.altitude), ASCENT_PAD.z]) }
    }
  },
  {
    start: 141, end: 152, mm: 135, fNumber: 5.6, shake: 0.68, roll: -0.018, exp: 0.90,
    eval(u, t, actors) {
      const pos = [68, groundY(68, -40, 2.4), -40]
      const lagAlt = evalAscent(Math.max(141, t - 0.45)).altitude
      const subj = [ASCENT_PAD.x, groundY(ASCENT_PAD.x, ASCENT_PAD.z, 12 + Math.min(lagAlt, 440)), ASCENT_PAD.z]
      const target = frameThirds(pos, subj, -0.25, -0.08, lensFov(135))
      return { position: pos, target, focus: dist3(pos, [ASCENT_PAD.x, groundY(ASCENT_PAD.x, ASCENT_PAD.z, 12 + Math.min(actors.ascent.altitude, 440)), ASCENT_PAD.z]) }
    }
  },
  {
    start: 152, end: 160, mm: 50, fNumber: 2.8, shake: 0.45, roll: -0.045, exp: 0.82,
    eval(u, t, actors) {
      const e = dollyEase(u, 0.25)
      const pos = lerp3([21.0, groundY(21.0, 8.2, 1.52), 8.2], [25.2, groundY(25.2, 11.6, 2.45), 11.6], e)
      const dh = dampedHero(t, 152, 0.35)
      const subj = [dh.x, groundY(dh.x, dh.z, 0.34), dh.z]
      const target = frameThirds(pos, subj, -0.35, 0.02, lensFov(50))
      return { position: pos, target, focus: dist3(pos, [actors.hero.x, groundY(actors.hero.x, actors.hero.z, 0.34), actors.hero.z]) }
    }
  },

  {
    start: 160, end: 168, mm: 65, fNumber: 2.0, shake: 0.04, roll: -0.032, exp: 0.88,
    eval(u, t, actors) {
      const e = dollyEase(u, 0.28)
      const pos = lerp3([19.6, groundY(19.6, 7.0, 1.48), 7.0], [19.2, groundY(19.2, 6.7, 1.48), 6.7], e)
      const dh = dampedHero(t, 160, 0.3)
      const subj = [dh.x, groundY(dh.x, dh.z, 0.32), dh.z]
      const target = frameThirds(pos, subj, 0.35, 0.02, lensFov(65))
      const d = dist3(pos, [actors.hero.x, groundY(actors.hero.x, actors.hero.z, 0.32), actors.hero.z])
      const focus = lerp(1.5, d, smootherstep(0.22, 0.78, u))
      return { position: pos, target, focus }
    }
  },
  {
    start: 168, end: 180, mm: 50, fNumber: 2.4, shake: 0.14, roll: -0.015, exp: 0.94,
    eval(u, t, actors) {
      const e = dollyEase(u, 0.24)
      const pos = lerp3([19.4, groundY(19.4, 7.0, 1.48), 7.0], [20.9, groundY(20.9, 8.5, 1.66), 8.5], e)
      const dh = dampedHero(t, 168, 0.38)
      const eyeH = suitEyeHeight(dh.pose, dh.buried)
      const subj = [dh.x, groundY(dh.x, dh.z, eyeH), dh.z]
      const target = frameThirds(pos, subj, 0.42, 0.06, lensFov(50))
      const exactEye = [actors.hero.x, groundY(actors.hero.x, actors.hero.z, suitEyeHeight(actors.hero.pose, actors.hero.buried)), actors.hero.z]
      return { position: pos, target, focus: dist3(pos, exactEye) }
    }
  },
  {
    start: 180, end: 192, mm: 35, fNumber: 4.0, shake: 0.08, roll: 0, exp: 0.98,
    eval(u, t, actors) {
      const e = dollyEase(u, 0.25)
      const dh = dampedHero(t, 180, 0.42)
      const fl = steadicamFloat(t, 0.028, 0.02)
      const ang = lerp(-0.35, 0.62, e)
      const r = lerp(4.8, 7.0, e)
      const px = dh.x + Math.sin(ang) * r + fl[0]
      const pz = dh.z + Math.cos(ang) * r
      const pos = [px, groundY(px, pz, 1.56 + fl[1]), pz]
      const subj = [dh.x, groundY(dh.x, dh.z, suitEyeHeight(dh.pose, dh.buried)), dh.z]
      const target = frameThirds(pos, subj, -0.45, 0.06, lensFov(35))
      const exactEye = [actors.hero.x, groundY(actors.hero.x, actors.hero.z, suitEyeHeight(actors.hero.pose, actors.hero.buried)), actors.hero.z]
      return { position: pos, target, focus: dist3(pos, exactEye) }
    }
  },
  {
    start: 192, end: 209, mm: 28, fNumber: 8.0, shake: 0.04, roll: 0, exp: 1.0,
    eval(u, t, actors) {
      const e = dollyEase(u, 0.26)
      const pos = lerp3([36, groundY(36, 17, 2.8), 17], [30, groundY(30, 21, 5.4), 21], e)
      const dh = dampedHero(t, 192, 0.5)
      const subj = [lerp(dh.x, 11, 0.28), groundY(dh.x, dh.z, 1.75), lerp(dh.z, 0, 0.28)]
      const target = frameThirds(pos, subj, 0.4, 0.04, lensFov(28))
      const exactEye = [actors.hero.x, groundY(actors.hero.x, actors.hero.z, 1.63), actors.hero.z]
      return { position: pos, target, focus: dist3(pos, exactEye) }
    }
  },
  {
    start: 209, end: 235, mm: 40, fNumber: 8.0, shake: 0.0, roll: 0, exp: 1.02,
    eval(u, t, actors) {
      const e = dollyEase(u, 0.32)
      const pos = lerp3([17.2, groundY(17.2, -14.2, 1.68), -14.2], [18.4, groundY(18.4, -15.0, 1.72), -15.0], e)
      const dh = dampedHero(t, 209, 0.4)
      const heroSubj = [dh.x, groundY(dh.x, dh.z, 1.58), dh.z]
      const target = frameThirds(pos, heroSubj, -0.62, 0.05, lensFov(40))
      const heroDist = dist3(pos, [actors.hero.x, groundY(actors.hero.x, actors.hero.z, 1.63), actors.hero.z])
      const padDist = dist3(pos, [ASCENT_PAD.x, groundY(ASCENT_PAD.x, ASCENT_PAD.z, 2.0), ASCENT_PAD.z])
      const focus = lerp(heroDist, padDist, smootherstep(0.62, 0.88, u))
      return { position: pos, target, focus }
    }
  },

  {
    start: 235, end: 244, mm: 24, fNumber: 11, shake: 0.0, roll: 0, exp: 0.96,
    eval(u) {
      const e = dollyEase(u, 0.25)
      const pos = lerp3([-58, groundY(-58, 48, 32), 48], [-44, groundY(-44, 52, 14), 52], e)
      const subj = [10, 4.5, -2]
      const target = frameThirds(pos, subj, 0.25, -0.06, lensFov(24))
      return { position: pos, target, focus: dist3(pos, subj) }
    }
  },
  {
    start: 244, end: 254, mm: 35, fNumber: 5.6, shake: 0.04, roll: 0, exp: 0.94,
    eval(u, t, actors) {
      const e = dollyEase(u, 0.22)
      const pos = lerp3([26, groundY(26, 16.5, 2.05), 16.5], [41, groundY(41, 16.0, 2.0), 16.0], e)
      const dh = dampedHero(t, 244, 0.45)
      const subj = [dh.x, groundY(dh.x, dh.z, 1.46), dh.z]
      const target = frameThirds(pos, subj, -0.45, 0.06, lensFov(35))
      const exactEye = [actors.hero.x, groundY(actors.hero.x, actors.hero.z, 1.48), actors.hero.z]
      return { position: pos, target, focus: dist3(pos, exactEye) }
    }
  },
  {
    start: 254, end: 263, mm: 75, fNumber: 2.8, shake: 0.05, roll: 0, exp: 0.94,
    eval(u, t, actors) {
      const e = dollyEase(u, 0.24)
      const dh = dampedHero(t, 254, 0.36)
      const pos = [dh.x + lerp(5.6, 4.2, e), groundY(dh.x + 4.8, 15.4, 1.72), 15.4]
      const subj = [dh.x, groundY(dh.x, dh.z, 1.44), dh.z]
      const target = frameThirds(pos, subj, 0.45, 0.06, lensFov(75))
      const exactEye = [actors.hero.x, groundY(actors.hero.x, actors.hero.z, 1.46), actors.hero.z]
      return { position: pos, target, focus: dist3(pos, exactEye) }
    }
  },
  {
    start: 263, end: 274, mm: 35, fNumber: 5.6, shake: 0.03, roll: 0, exp: 0.98,
    eval(u, t, actors) {
      const e = dollyEase(u, 0.25)
      const pos = lerp3([39.5, groundY(39.5, -18.5, 2.15), -18.5], [36.8, groundY(36.8, -32.5, 1.95), -32.5], e)
      const dh = dampedHero(t, 263, 0.4)
      const subj = [lerp(dh.x, 30, 0.45), groundY(30, -26, 1.65), lerp(dh.z, -26, 0.45)]
      const target = frameThirds(pos, subj, -0.35, 0.04, lensFov(35))
      const exactEye = [actors.hero.x, groundY(actors.hero.x, actors.hero.z, 1.46), actors.hero.z]
      return { position: pos, target, focus: dist3(pos, exactEye) }
    }
  },
  {
    start: 274, end: 284, mm: 85, fNumber: 2.4, shake: 0.04, roll: 0, exp: 0.98,
    eval(u, t, actors) {
      const e = dollyEase(u, 0.25)
      const pos = lerp3([35.2, groundY(35.2, -20.8, 1.56), -20.8], [33.8, groundY(33.8, -21.8, 1.52), -21.8], e)
      const dh = dampedHero(t, 274, 0.35)
      const eyeH = suitEyeHeight(dh.pose, 0)
      const drillSubj = [30.0, groundY(30, -26, 1.05), -26.0]
      const heroSubj = [dh.x, groundY(dh.x, dh.z, eyeH), dh.z]
      const mid = lerp3(drillSubj, heroSubj, 0.45)
      const target = frameThirds(pos, mid, 0.3, 0.04, lensFov(85))
      const focus = lerp(dist3(pos, drillSubj), dist3(pos, [actors.hero.x, groundY(actors.hero.x, actors.hero.z, eyeH), actors.hero.z]), smootherstep(0.25, 0.7, u))
      return { position: pos, target, focus }
    }
  },
  {
    start: 284, end: 296, mm: 24, fNumber: 2.8, shake: 0.0, roll: 0, exp: 1.02,
    eval(u) {
      const e = dollyEase(u, 0.28)
      const pos = lerp3([-33, groundY(-33, -41, 1.65), -41], [-27, groundY(-27, -42.5, 1.62), -42.5], e)
      const domeSubj = [-10, groundY(-10, -20, 4.2), -20]
      const target = frameThirds(pos, domeSubj, 0.38, -0.22, lensFov(24))
      return { position: pos, target, focus: dist3(pos, [-10, groundY(-10, -20, 2.5), -20]) }
    }
  },
  {
    start: 296, end: 306, mm: 50, fNumber: 2.2, shake: 0.02, roll: 0, exp: 1.04,
    eval(u, t, actors) {
      const e = dollyEase(u, 0.26)
      const pos = lerp3([-19.5, groundY(-19.5, -7.2, 1.68), -7.2], [-17.4, groundY(-17.4, -8.8, 1.64), -8.8], e)
      const dh = dampedHero(t, 296, 0.35)
      const subj = [lerp(dh.x, -10, 0.35), groundY(dh.x, dh.z, 1.65), lerp(dh.z, -20, 0.35)]
      const target = frameThirds(pos, subj, -0.42, 0.05, lensFov(50))
      const exactEye = [actors.hero.x, groundY(actors.hero.x, actors.hero.z, 1.63), actors.hero.z]
      return { position: pos, target, focus: dist3(pos, exactEye) }
    }
  },
  {
    start: 306, end: 318, mm: 35, fNumber: 5.6, shake: 0.05, roll: 0, exp: 0.96,
    eval(u, t, actors) {
      const e = dollyEase(u, 0.24)
      const pos = lerp3([-26.5, groundY(-26.5, 18.2, 2.05), 18.2], [-23.2, groundY(-23.2, 15.8, 1.85), 15.8], e)
      const dh = dampedHero(t, 306, 0.38)
      const subj = [lerp(dh.x, -16, 0.5), groundY(-16, 10, 1.85), lerp(dh.z, 10, 0.5)]
      const target = frameThirds(pos, subj, -0.35, 0.05, lensFov(35))
      const exactEye = [actors.hero.x, groundY(actors.hero.x, actors.hero.z, 1.48), actors.hero.z]
      return { position: pos, target, focus: dist3(pos, exactEye) }
    }
  },
  {
    start: 318, end: 330, mm: 65, fNumber: 2.8, shake: 0.05, roll: 0, exp: 0.96,
    eval(u, t, actors) {
      const e = dollyEase(u, 0.25)
      const pos = lerp3([-14.2, groundY(-14.2, 17.6, 1.72), 17.6], [-15.0, groundY(-15.0, 16.0, 1.68), 16.0], e)
      const dh = dampedHero(t, 318, 0.34)
      const subj = [lerp(dh.x, -16, 0.45), groundY(-16, 10, 1.95), lerp(dh.z, 10, 0.45)]
      const target = frameThirds(pos, subj, 0.42, 0.06, lensFov(65))
      const exactEye = [actors.hero.x, groundY(actors.hero.x, actors.hero.z, 1.48), actors.hero.z]
      return { position: pos, target, focus: dist3(pos, exactEye) }
    }
  },

  {
    start: 330, end: 343, mm: 40, fNumber: 5.6, shake: 0.0, roll: 0, exp: 0.94,
    eval(u, t, actors) {
      const e = dollyEase(u, 0.26)
      const pos = lerp3([-25.5, groundY(-25.5, 17.2, 1.78), 17.2], [-22.8, groundY(-22.8, 15.6, 1.72), 15.6], e)
      const dh = dampedHero(t, 330, 0.38)
      const dishSubj = [lerp(dh.x, -16, 0.62), groundY(-16, 10, 2.55), lerp(dh.z, 10, 0.62)]
      const target = frameThirds(pos, dishSubj, -0.35, 0.04, lensFov(40))
      const dishDist = dist3(pos, [-16, groundY(-16, 10, 2.8), 10])
      const heroDist = dist3(pos, [actors.hero.x, groundY(actors.hero.x, actors.hero.z, 1.63), actors.hero.z])
      return { position: pos, target, focus: lerp(heroDist, dishDist, smootherstep(0.2, 0.7, u)) }
    }
  },
  {
    start: 343, end: 354, mm: 75, fNumber: 2.2, shake: 0.04, roll: 0, exp: 0.95,
    eval(u, t, actors) {
      const e = dollyEase(u, 0.25)
      const pos = lerp3([-22.4, groundY(-22.4, 14.5, 1.62), 14.5], [-21.0, groundY(-21.0, 13.6, 1.58), 13.6], e)
      const dh = dampedHero(t, 343, 0.32)
      const handPt = [lerp(dh.x, -16.2, 0.42), groundY(-16, 10, 1.62), lerp(dh.z, 10.2, 0.42)]
      const target = frameThirds(pos, handPt, -0.38, 0.04, lensFov(75))
      const heroEyeDist = dist3(pos, [actors.hero.x, groundY(actors.hero.x, actors.hero.z, 1.52), actors.hero.z])
      const handDist = dist3(pos, handPt)
      return { position: pos, target, focus: lerp(handDist, heroEyeDist, smootherstep(0.45, 0.85, u)) }
    }
  },
  {
    start: 354, end: 368, mm: 85, fNumber: 2.0, shake: 0.03, roll: 0, exp: 0.95,
    eval(u, t, actors) {
      const e = dollyEase(u, 0.26)
      const dh = dampedHero(t, 354, 0.32)
      const front = forwardOffset(dh.x, dh.z, dh.heading, lerp(3.5, 2.5, e), -0.45 + e * 0.25)
      const pos = [front[0], groundY(front[0], front[1], 1.62), front[1]]
      const eye = [dh.x, groundY(dh.x, dh.z, 1.62), dh.z]
      const target = frameThirds(pos, eye, 0.45, 0.06, lensFov(85))
      const exactEye = [actors.hero.x, groundY(actors.hero.x, actors.hero.z, 1.63), actors.hero.z]
      return { position: pos, target, focus: dist3(pos, exactEye) }
    }
  },
  {
    start: 368, end: 384, mm: 32, fNumber: 5.6, shake: 0.06, roll: 0, exp: 0.94,
    eval(u, t, actors) {
      const e = dollyEase(u, 0.24)
      const fl = steadicamFloat(t, 0.025, 0.018)
      const pos = lerp3([35.5, groundY(35.5, -19.5, 1.95 + fl[1]), -19.5], [31.2, groundY(31.2, -16.8, 1.82 + fl[1]), -16.8], e)
      const dh = dampedHero(t, 368, 0.42)
      const r = actors.rover
      const subj = [lerp(dh.x, r.x, 0.55), groundY(r.x, r.z, 1.65), lerp(dh.z, r.z, 0.55)]
      const target = frameThirds(pos, subj, -0.35, 0.04, lensFov(32))
      const exactEye = [actors.hero.x, groundY(actors.hero.x, actors.hero.z, 1.55), actors.hero.z]
      return { position: pos, target, focus: dist3(pos, exactEye) }
    }
  },
  {
    start: 384, end: 400, mm: 35, fNumber: 8.0, shake: 0.02, roll: 0, exp: 0.96,
    eval(u, t, actors) {
      const e = dollyEase(u, 0.26)
      const pos = lerp3([37, groundY(37, -21, 2.2), -21], [46, groundY(46, -29, 6.4), -29], e)
      const r = actors.rover
      const subj = [r.x, groundY(r.x, r.z, 1.85), r.z]
      const target = frameThirds(pos, subj, -0.35, 0.02, lensFov(35))
      return { position: pos, target, focus: dist3(pos, subj) }
    }
  },

  {
    start: 400, end: 410, mm: 35, fNumber: 8.0, shake: 0.08, roll: 0.01, exp: 0.94,
    eval(u, t, actors) {
      const lagCam = dampedRover(t, 400, 0.72)
      const chase = forwardOffset(lagCam.x, lagCam.z, lagCam.heading, -14.5, 5.6)
      const pos = [chase[0], groundY(chase[0], chase[1], 3.1), chase[1]]
      const dr = dampedRover(t, 400, 0.36)
      const subj = [dr.x, groundY(dr.x, dr.z, 1.85), dr.z]
      const target = frameThirds(pos, subj, -0.38, 0.03, lensFov(35))
      return { position: pos, target, focus: dist3(pos, [actors.rover.x, groundY(actors.rover.x, actors.rover.z, 1.85), actors.rover.z]) }
    }
  },
  {
    start: 410, end: 422, mm: 24, fNumber: 11, shake: 0.02, roll: -0.024, exp: 0.92,
    eval(u, t, actors) {
      const e = dollyEase(u, 0.22)
      const lagCam = dampedRover(t, 410, 0.85)
      const cam = forwardOffset(lagCam.x, lagCam.z, lagCam.heading, lerp(-30, -8, e), lerp(-34, -26, e))
      const pos = [cam[0], groundY(cam[0], cam[1], lerp(38, 32, e)), cam[1]]
      const dr = dampedRover(t, 410, 0.45)
      const ahead = forwardOffset(dr.x, dr.z, dr.heading, 8, 0)
      const subj = [ahead[0], groundY(dr.x, dr.z, 1.9), ahead[1]]
      const target = frameThirds(pos, subj, 0.35, -0.08, lensFov(24))
      const roll = -0.028 * Math.sin(u * Math.PI)
      return { position: pos, target, focus: dist3(pos, [actors.rover.x, groundY(actors.rover.x, actors.rover.z, 1.8), actors.rover.z]), roll }
    }
  },
  {
    start: 422, end: 433, mm: 28, fNumber: 5.6, shake: 0.32, roll: 0.016, exp: 0.94,
    eval(u, t, actors) {
      const lagCam = dampedRover(t, 422, 0.38)
      const low = forwardOffset(lagCam.x, lagCam.z, lagCam.heading, 7.2, 4.4)
      const pos = [low[0], groundY(low[0], low[1], 1.48), low[1]]
      const dr = dampedRover(t, 422, 0.22)
      const subj = [dr.x, groundY(dr.x, dr.z, 1.45), dr.z]
      const target = frameThirds(pos, subj, 0.42, 0.02, lensFov(28))
      return { position: pos, target, focus: dist3(pos, [actors.rover.x, groundY(actors.rover.x, actors.rover.z, 1.45), actors.rover.z]) }
    }
  },
  {
    start: 433, end: 445, mm: 200, fNumber: 9.0, shake: 0.0, roll: 0, exp: 0.90,
    eval(u, t, actors) {
      const pos = [1048, groundY(1048, -556, 24), -556]
      const dr = dampedRover(t, 433, 0.6)
      const lead = forwardOffset(dr.x, dr.z, dr.heading, 4.5, 0)
      const subj = [lead[0], groundY(dr.x, dr.z, 2.2), lead[1]]
      const target = frameThirds(pos, subj, -0.45, -0.04, lensFov(200))
      return { position: pos, target, focus: dist3(pos, [actors.rover.x, groundY(actors.rover.x, actors.rover.z, 2.0), actors.rover.z]) }
    }
  },
  {
    start: 445, end: 457, mm: 40, fNumber: 8.0, shake: 0.14, roll: 0.01, exp: 0.95,
    eval(u, t, actors) {
      const lagCam = dampedRover(t, 445, 0.65)
      const chase = forwardOffset(lagCam.x, lagCam.z, lagCam.heading, -15.5, -5.8)
      const pos = [chase[0], groundY(chase[0], chase[1], 3.3), chase[1]]
      const dr = dampedRover(t, 445, 0.38)
      const look = forwardOffset(dr.x, dr.z, dr.heading, 24, 9)
      const subj = [look[0], groundY(look[0], look[1], 9.5), look[1]]
      const target = frameThirds(pos, subj, -0.25, -0.04, lensFov(40))
      const roverDist = dist3(pos, [actors.rover.x, groundY(actors.rover.x, actors.rover.z, 1.9), actors.rover.z])
      return { position: pos, target, focus: roverDist }
    }
  },
  {
    start: 457, end: 470, mm: 35, fNumber: 2.8, shake: 0.10, roll: 0, exp: 1.0,
    eval(u, t, actors) {
      const e = dollyEase(u, 0.22)
      const lagCam = dampedRover(t, 457, 0.55)
      const front = forwardOffset(lagCam.x, lagCam.z, lagCam.heading, lerp(23, 15.5, e), -6.8)
      const pos = [front[0], groundY(front[0], front[1], 1.85), front[1]]
      const dr = dampedRover(t, 457, 0.32)
      const subj = [dr.x, groundY(dr.x, dr.z, 2.2), dr.z]
      const target = frameThirds(pos, subj, 0.42, -0.06, lensFov(35))
      return { position: pos, target, focus: dist3(pos, [actors.rover.x, groundY(actors.rover.x, actors.rover.z, 1.8), actors.rover.z]) }
    }
  },
  {
    start: 470, end: 482, mm: 28, fNumber: 2.8, shake: 0.14, roll: -0.01, exp: 1.0,
    eval(u, t, actors) {
      const lagCam = dampedRover(t, 470, 0.55)
      const side = forwardOffset(lagCam.x, lagCam.z, lagCam.heading, -9.5, 8.2)
      const pos = [side[0], groundY(side[0], side[1], 2.05), side[1]]
      const dr = dampedRover(t, 470, 0.32)
      const ahead = forwardOffset(dr.x, dr.z, dr.heading, 10, 0)
      const subj = [ahead[0], groundY(dr.x, dr.z, 2.1), ahead[1]]
      const target = frameThirds(pos, subj, -0.35, -0.04, lensFov(28))
      return { position: pos, target, focus: dist3(pos, [actors.rover.x, groundY(actors.rover.x, actors.rover.z, 1.8), actors.rover.z]) }
    }
  },
  {
    start: 482, end: 493, mm: 28, fNumber: 9.0, shake: 0.02, roll: 0.012, exp: 0.98,
    eval(u, t, actors) {
      const e = dollyEase(u, 0.25)
      const pos = lerp3([1882, groundY(1882, -1582, 38), -1582], [1942, groundY(1942, -1652, 32), -1652], e)
      const dr = dampedRover(t, 482, 0.5)
      const subj = lerp3([dr.x, groundY(dr.x, dr.z, 2.5), dr.z], [CRATER.x - 120, groundY(CRATER.x - 120, CRATER.z + 120, 16), CRATER.z + 120], 0.52)
      const target = frameThirds(pos, subj, -0.3, -0.06, lensFov(28))
      return { position: pos, target, focus: dist3(pos, [actors.rover.x, groundY(actors.rover.x, actors.rover.z, 2.0), actors.rover.z]) }
    }
  },
  {
    start: 493, end: 505, mm: 40, fNumber: 8.0, shake: 0.02, roll: 0, exp: 0.98,
    eval(u, t, actors) {
      const e = dollyEase(u, 0.26)
      const pos = lerp3([PICKUP.x - 62, groundY(PICKUP.x - 62, PICKUP.z + 18, 3.4), PICKUP.z + 18], [PICKUP.x - 49, groundY(PICKUP.x - 49, PICKUP.z + 9, 2.4), PICKUP.z + 9], e)
      const dr = dampedRover(t, 493, 0.45)
      const subj = [dr.x, groundY(dr.x, dr.z, 1.85), dr.z]
      const target = frameThirds(pos, subj, 0.35, 0.02, lensFov(40))
      return { position: pos, target, focus: dist3(pos, [actors.rover.x, groundY(actors.rover.x, actors.rover.z, 1.85), actors.rover.z]) }
    }
  },

  {
    start: 505, end: 516, mm: 35, fNumber: 5.6, shake: 0.05, roll: 0, exp: 0.98,
    eval(u, t, actors) {
      const e = dollyEase(u, 0.24)
      const fl = steadicamFloat(t, 0.026, 0.02)
      const pos = lerp3([PICKUP.x - 31, groundY(PICKUP.x - 31, PICKUP.z + 23.5, 1.95 + fl[1]), PICKUP.z + 23.5], [PICKUP.x - 23.5, groundY(PICKUP.x - 23.5, PICKUP.z + 18.5, 1.78 + fl[1]), PICKUP.z + 18.5], e)
      const dh = dampedHero(t, 505, 0.42)
      const subj = [lerp(dh.x, PICKUP.x, 0.28), groundY(PICKUP.x, PICKUP.z, 1.62), lerp(dh.z, PICKUP.z, 0.28)]
      const target = frameThirds(pos, subj, -0.42, 0.05, lensFov(35))
      const exactEye = [actors.hero.x, groundY(actors.hero.x, actors.hero.z, 1.63), actors.hero.z]
      return { position: pos, target, focus: dist3(pos, exactEye) }
    }
  },
  {
    start: 516, end: 525, mm: 75, fNumber: 2.2, shake: 0.06, roll: 0, exp: 0.96,
    eval(u, t, actors) {
      const e = dollyEase(u, 0.25)
      const dh = dampedHero(t, 516, 0.34)
      const front = forwardOffset(dh.x, dh.z, dh.heading, lerp(3.8, 2.9, e), -1.35)
      const pos = [front[0], groundY(front[0], front[1], 1.54), front[1]]
      const eyeH = suitEyeHeight(dh.pose, 0)
      const subj = [dh.x, groundY(dh.x, dh.z, eyeH), dh.z]
      const target = frameThirds(pos, subj, 0.42, 0.06, lensFov(75))
      const exactEye = [actors.hero.x, groundY(actors.hero.x, actors.hero.z, suitEyeHeight(actors.hero.pose, 0)), actors.hero.z]
      return { position: pos, target, focus: dist3(pos, exactEye) }
    }
  },
  {
    start: 525, end: 534, mm: 28, fNumber: 5.6, shake: 0.08, roll: 0, exp: 0.98,
    eval(u, t, actors) {
      const e = dollyEase(u, 0.25)
      const dh = dampedHero(t, 525, 0.38)
      const behind = forwardOffset(dh.x, dh.z, dh.heading, -4.6, 1.45)
      const pos = [behind[0], groundY(behind[0], behind[1], 1.48), behind[1]]
      const look = forwardOffset(dh.x, dh.z, dh.heading, 6.2, -0.3)
      const pitchLift = lerp(3.0, 5.2, e)
      const subj = [look[0], groundY(dh.x, dh.z, pitchLift), look[1]]
      const target = frameThirds(pos, subj, -0.35, -0.04, lensFov(28))
      const heroDist = dist3(pos, [actors.hero.x, groundY(actors.hero.x, actors.hero.z, 1.63), actors.hero.z])
      const skyDist = dist3(pos, [PICKUP.x, groundY(PICKUP.x, PICKUP.z, 320), PICKUP.z])
      const focus = lerp(heroDist, skyDist, smootherstep(0.55, 0.9, u))
      return { position: pos, target, focus }
    }
  },
  {
    start: 534, end: 544, mm: 32, fNumber: 8.0, shake: 0.32, roll: 0.012, exp: 0.96,
    eval(u, t, actors) {
      const pos = [PICKUP.x - 46, groundY(PICKUP.x - 46, PICKUP.z + 34, 2.05), PICKUP.z + 34]
      const lagLander = evalLander(Math.max(534, t - 0.35))
      const lookY = Math.min(lagLander.altitude + 4.2, 42)
      const subj = [lagLander.x, groundY(lagLander.x, lagLander.z, Math.max(4.0, lookY)), lagLander.z]
      const target = frameThirds(pos, subj, 0.32, -0.05, lensFov(32))
      const l = actors.lander
      return { position: pos, target, focus: dist3(pos, [l.x, groundY(l.x, l.z, Math.max(4, Math.min(l.altitude + 4, 48))), l.z]) }
    }
  },
  {
    start: 544, end: 554, mm: 28, fNumber: 8.0, shake: 0.76, roll: -0.022, exp: 0.94,
    eval(u, t, actors) {
      const e = dollyEase(u, 0.2)
      const pos = lerp3([PICKUP.x - 33, groundY(PICKUP.x - 33, PICKUP.z + 24.5, 1.75), PICKUP.z + 24.5], [PICKUP.x - 36, groundY(PICKUP.x - 36, PICKUP.z + 26.8, 1.68), PICKUP.z + 26.8], e)
      const lagLander = evalLander(Math.max(544, t - 0.3))
      const subj = [lagLander.x - 2.5, groundY(lagLander.x, lagLander.z, Math.max(3.6, lagLander.altitude + 3.6)), lagLander.z - 1.5]
      const target = frameThirds(pos, subj, 0.35, -0.02, lensFov(28))
      const l = actors.lander
      return { position: pos, target, focus: dist3(pos, [l.x, groundY(l.x, l.z, Math.max(3.2, l.altitude + 3.2)), l.z]) }
    }
  },
  {
    start: 554, end: 562, mm: 40, fNumber: 4.0, shake: 0.06, roll: 0, exp: 1.0,
    eval(u, t, actors) {
      const e = dollyEase(u, 0.26)
      const pos = lerp3([PICKUP.x - 27, groundY(PICKUP.x - 27, PICKUP.z + 21.5, 1.72), PICKUP.z + 21.5], [PICKUP.x - 20.5, groundY(PICKUP.x - 20.5, PICKUP.z + 16.5, 1.66), PICKUP.z + 16.5], e)
      const dh = dampedHero(t, 554, 0.38)
      const hatchPt = [PICKUP.x - 2.0, groundY(PICKUP.x, PICKUP.z, 2.5), PICKUP.z + 1.4]
      const target = frameThirds(pos, hatchPt, 0.32, 0.02, lensFov(40))
      const heroDist = dist3(pos, [dh.x, groundY(dh.x, dh.z, 1.63), dh.z])
      const hatchDist = dist3(pos, hatchPt)
      const focus = lerp(hatchDist, heroDist, smootherstep(0.42, 0.78, u))
      return { position: pos, target, focus }
    }
  },
  {
    start: 562, end: 572, mm: 50, fNumber: 2.8, shake: 0.05, roll: 0, exp: 1.0,
    eval(u, t, actors) {
      const e = dollyEase(u, 0.25)
      const pos = lerp3([PICKUP.x - 15.5, groundY(PICKUP.x - 15.5, PICKUP.z + 13.5, 1.66), PICKUP.z + 13.5], [PICKUP.x - 11.8, groundY(PICKUP.x - 11.8, PICKUP.z + 10.8, 1.76), PICKUP.z + 10.8], e)
      const dh = dampedHero(t, 562, 0.35)
      const tx = actors.hero.visible ? lerp(dh.x, PICKUP.x - 1.5, 0.45) : PICKUP.x - 1.5
      const tz = actors.hero.visible ? lerp(dh.z, PICKUP.z + 1.0, 0.45) : PICKUP.z + 1.0
      const subj = [tx, groundY(PICKUP.x, PICKUP.z, 2.35), tz]
      const target = frameThirds(pos, subj, 0.28, 0.04, lensFov(50))
      const focusPt = actors.hero.visible
        ? [actors.hero.x, groundY(actors.hero.x, actors.hero.z, 1.6), actors.hero.z]
        : [PICKUP.x - 1.5, groundY(PICKUP.x, PICKUP.z, 2.4), PICKUP.z + 1.0]
      return { position: pos, target, focus: dist3(pos, focusPt) }
    }
  },

  {
    start: 572, end: 583, mm: 24, fNumber: 8.0, shake: 0.36, roll: 0, exp: 1.0,
    eval(u, t, actors) {
      const e = dollyEase(u, 0.24)
      const pos = lerp3([PICKUP.x - 66, groundY(PICKUP.x - 66, PICKUP.z + 44, 2.2), PICKUP.z + 44], [PICKUP.x - 84, groundY(PICKUP.x - 84, PICKUP.z + 56, 3.0), PICKUP.z + 56], e)
      const lagAlt = evalLander(Math.max(572, t - 0.38)).altitude
      const lookY = Math.min(4.2 + lagAlt * 0.62, 36)
      const subj = [PICKUP.x - 6, groundY(PICKUP.x, PICKUP.z, lookY), PICKUP.z - 4]
      const target = frameThirds(pos, subj, 0.28, -0.06, lensFov(24))
      const l = actors.lander
      return { position: pos, target, focus: dist3(pos, [l.x, groundY(l.x, l.z, Math.min(l.altitude + 4, 60)), l.z]) }
    }
  },
  {
    start: 583, end: 589, mm: 28, fNumber: 11, shake: 0.015, roll: 0.01, exp: 1.02,
    eval(u) {
      const e = dollyEase(u, 0.26)
      const pos = lerp3([152, 222, -122], [232, 342, -186], e)
      const lagE = dollyEase(saturate(u - 0.06), 0.26)
      const subj = lerp3([HAB.x + 14, 4, HAB.z - 8], [HAB.x + 26, 10, HAB.z - 16], lagE)
      const target = frameThirds(pos, subj, -0.25, -0.05, lensFov(28))
      return { position: pos, target, focus: dist3(pos, subj) }
    }
  },
  {
    start: 589, end: 600, mm: 32, fNumber: 11, shake: 0.0, roll: 0, exp: 1.04,
    eval() {
      const pos = [240, 360, -195]
      const subj = [HAB.x + 20, 8, HAB.z - 12]
      const target = frameThirds(pos, subj, -0.25, -0.05, lensFov(32))
      return { position: pos, target, focus: 360 }
    }
  }
]

export function shotAt(t) {
  const tc = clamp(t, 0, DURATION)
  for (let i = 0; i < SHOTS.length; i++) {
    if (tc < SHOTS[i].end || i === SHOTS.length - 1) return i
  }
  return SHOTS.length - 1
}

const HAB_STRUCTURES = [
  { x: HAB.x, z: HAB.z, r: 15.6, h: 14.5 },
  { x: HAB.x + 11, z: HAB.z, r: 6.2, h: 7.5 },
  { x: HAB.x + 14, z: HAB.z + 8, r: 3.4, h: 18.5 },
  { x: HAB.x - 16, z: HAB.z + 10, r: 4.0, h: 8.5 },
  { x: HAB.x - 10, z: HAB.z - 20, r: 8.2, h: 8.5 },
  { x: HAB.x + 30, z: HAB.z - 26, r: 3.8, h: 8.5 }
]

function keepClearOfObstacles(pos, t, actors) {
  if (t < 400 || t >= 583) {
    for (let i = 0; i < HAB_STRUCTURES.length; i++) {
      const s = HAB_STRUCTURES[i]
      const dx = pos[0] - s.x
      const dz = pos[2] - s.z
      const d = Math.hypot(dx, dz)
      if (d < s.r && pos[1] < groundY(s.x, s.z, s.h)) {
        const pushAngle = d > 0.001 ? Math.atan2(dx, dz) : 0.7
        pos[0] = s.x + Math.sin(pushAngle) * s.r
        pos[2] = s.z + Math.cos(pushAngle) * s.r
      }
    }
    if (pos[0] > 21.0 && pos[0] < 63.0 && pos[2] > -15.0 && pos[2] < 15.0 && pos[1] < groundY(pos[0], pos[2], 4.8)) {
      pos[2] = pos[2] >= 0 ? 15.2 : -15.2
    }
  }

  if (actors.ascent && actors.ascent.visible && actors.ascent.altitude < 30) {
    const dx = pos[0] - ASCENT_PAD.x
    const dz = pos[2] - ASCENT_PAD.z
    const d = Math.hypot(dx, dz)
    if (d < 9.5 && pos[1] < groundY(ASCENT_PAD.x, ASCENT_PAD.z, 22)) {
      const ang = d > 0.001 ? Math.atan2(dx, dz) : -0.8
      pos[0] = ASCENT_PAD.x + Math.sin(ang) * 9.5
      pos[2] = ASCENT_PAD.z + Math.cos(ang) * 9.5
    }
  }

  if (actors.lander && actors.lander.visible && actors.lander.altitude < 25) {
    const dx = pos[0] - actors.lander.x
    const dz = pos[2] - actors.lander.z
    const d = Math.hypot(dx, dz)
    if (d < 8.5 && pos[1] < groundY(actors.lander.x, actors.lander.z, 16)) {
      const ang = d > 0.001 ? Math.atan2(dx, dz) : -0.7
      pos[0] = actors.lander.x + Math.sin(ang) * 8.5
      pos[2] = actors.lander.z + Math.cos(ang) * 8.5
    }
  }

  const suits = [actors.hero, actors.crewA, actors.crewB]
  for (let i = 0; i < suits.length; i++) {
    const a = suits[i]
    if (!a || !a.visible) continue
    const dx = pos[0] - a.x
    const dz = pos[2] - a.z
    const d = Math.hypot(dx, dz)
    if (d < 1.85 && pos[1] < groundY(a.x, a.z, 3.0)) {
      const ang = d > 0.001 ? Math.atan2(dx, dz) : a.heading
      pos[0] = a.x + Math.sin(ang) * 1.85
      pos[2] = a.z + Math.cos(ang) * 1.85
    }
  }

  if (actors.rover && actors.rover.visible) {
    const dx = pos[0] - actors.rover.x
    const dz = pos[2] - actors.rover.z
    const d = Math.hypot(dx, dz)
    if (d < 4.8 && pos[1] < groundY(actors.rover.x, actors.rover.z, 4.4)) {
      const ang = d > 0.001 ? Math.atan2(dx, dz) : actors.rover.heading + 1.5
      pos[0] = actors.rover.x + Math.sin(ang) * 4.8
      pos[2] = actors.rover.z + Math.cos(ang) * 4.8
    }
  }

  return pos
}

const CAPTIONS = [
  { start: 3, end: 11, kind: 'title', text: 'DUST AND DISTANCE', ramp: 1.6 },
  { start: 14.5, end: 21.5, kind: 'card', text: 'KESTREL 4 · ARCADIA PLANITIA · SOL 31', ramp: 1.1 },
  { start: 102, end: 108, kind: 'line', text: 'WIND 41 M/S · ABORT TO ASCENT VEHICLE', ramp: 0.6 },
  { start: 171, end: 178, kind: 'line', text: 'O2 34%   SUIT BREACH SEALED', ramp: 0.7 },
  { start: 224, end: 233, kind: 'card', text: 'SOL 6', ramp: 1.2 },
  { start: 254, end: 261, kind: 'card', text: 'SOL 19', ramp: 1.0 },
  { start: 307, end: 314, kind: 'card', text: 'SOL 54', ramp: 1.0 },
  { start: 355, end: 366, kind: 'line', text: 'KESTREL 4 ORBITER: WE SEE YOU. PICKUP AT CRATER 9. 3.1 KM.', ramp: 0.8 },
  { start: 390, end: 398, kind: 'card', text: 'SOL 97', ramp: 1.0 },
  { start: 580.5, end: 586.0, kind: 'card', text: 'SOL 412. ALL FOUR HOME.', ramp: 0.9 },
  {
    start: 588.0,
    end: 600.0,
    kind: 'credits',
    text: [
      'DUST AND DISTANCE',
      'Built with three.js (MIT)',
      'Terrain style informed by public-domain NASA/JPL/USGS Mars imagery',
      'Surface detail: HiRISE ESP_028011_2055, NASA/JPL-Caltech/UArizona (public domain)'
    ].join('\n'),
    ramp: 1.2
  }
]

function evalCaption(t) {
  for (let i = 0; i < CAPTIONS.length; i++) {
    const c = CAPTIONS[i]
    if (t >= c.start && t <= c.end) {
      const fadeIn = smoothstep(c.start, c.start + c.ramp, t)
      const fadeOut = c.end >= 600 ? 1 : 1 - smoothstep(c.end - c.ramp, c.end, t)
      return { text: c.text, kind: c.kind, opacity: saturate(fadeIn * fadeOut) }
    }
  }
  return null
}

function dip(t, center, halfWidth, peak = 1) {
  if (Math.abs(t - center) >= halfWidth) return 0
  const u = 1 - Math.abs(t - center) / halfWidth
  return smoothstep(0, 1, u) * peak
}

function evalFade(t) {
  if (t <= 2.0) return 1.0
  if (t < 4.2) return 1 - smoothstep(2.0, 4.2, t)

  let f = 0
  if (t >= 156.5 && t <= 167.5) {
    const up = smoothstep(156.5, 159.0, t)
    const down = 1 - smoothstep(163.5, 167.5, t)
    f = Math.max(f, up * down)
  }
  f = Math.max(f, dip(t, 235, 1.3, 0.95))
  f = Math.max(f, dip(t, 330, 0.9, 0.75))
  f = Math.max(f, dip(t, 400, 1.0, 0.85))
  f = Math.max(f, dip(t, 505, 0.8, 0.65))

  if (t >= 585.0) {
    f = Math.max(f, smoothstep(585.0, 587.8, t))
  }
  return saturate(f)
}

function evalAudio(t, env, actors) {
  let act = ACTS.length - 1
  for (let i = 0; i < ACTS.length; i++) {
    if (t < ACTS[i].end || i === ACTS.length - 1) {
      act = i
      break
    }
  }
  const wind = saturate(0.12 + env.storm * 0.82 + env.stormWall * 0.25 + (env.devils.length > 0 ? 0.16 : 0))

  let drone = 0.22
  if (act === 0) drone = 0.28
  else if (act === 1) drone = lerp(0.35, 0.85, smoothstep(72, 130, t))
  else if (act === 2) drone = 0.42
  else if (act === 3) drone = 0.30
  else if (act === 4) drone = 0.36
  else if (act === 5) drone = 0.44
  else if (act === 6) drone = 0.52
  else drone = lerp(0.55, 0.2, smoothstep(588, 600, t))

  let theme = 0
  if (t >= 8 && t < 66) theme = smoothstep(8, 18, t) * (1 - smoothstep(58, 66, t)) * 0.55
  else if (t >= 195 && t < 235) theme = smoothstep(195, 206, t) * (1 - smoothstep(230, 235, t)) * 0.78
  else if (t >= 280 && t < 326) theme = smoothstep(280, 290, t) * (1 - smoothstep(318, 326, t)) * 0.62
  else if (t >= 352 && t < 398) theme = smoothstep(352, 360, t) * (1 - smoothstep(392, 398, t)) * 0.72
  else if (t >= 480 && t < 516) theme = smoothstep(480, 488, t) * (1 - smoothstep(510, 516, t)) * 0.65
  else if (t >= 556 && t <= 600) theme = smoothstep(556, 566, t) * (1 - smoothstep(596, 600, t)) * 0.92

  let heartbeat = 0
  if (t >= 119 && t < 132) heartbeat = smoothstep(119, 121, t) * (1 - smoothstep(128, 132, t)) * 0.75
  else if (t >= 159 && t < 186) heartbeat = smoothstep(159, 162, t) * (1 - smoothstep(179, 186, t)) * 0.95

  let alarm = 0
  if (t >= 98 && t < 126) alarm = smoothstep(98, 102, t) * (1 - smoothstep(122, 126, t)) * 0.65
  else if (t >= 168 && t < 177) alarm = smoothstep(168, 170, t) * (1 - smoothstep(174, 177, t)) * 0.45

  const rover = actors.rover.visible ? saturate(actors.rover.speed / 8.5) * 0.85 : 0

  let engine = 0
  if (actors.ascent.visible && actors.ascent.flame > 0) {
    const distFade = 1 / (1 + actors.ascent.altitude * 0.0025)
    engine = Math.max(engine, actors.ascent.flame * distFade * 0.95)
  }
  if (actors.lander.visible && actors.lander.flame > 0) {
    const distFade = 1 / (1 + actors.lander.altitude * 0.0022)
    engine = Math.max(engine, actors.lander.flame * distFade * 1.0)
  }

  return {
    wind: saturate(wind),
    drone: saturate(drone),
    theme: saturate(theme),
    heartbeat: saturate(heartbeat),
    alarm: saturate(alarm),
    rover: saturate(rover),
    engine: saturate(engine),
    act
  }
}

export function direct(t) {
  const tc = clamp(t, 0, DURATION)
  const actors = evalActors(tc)

  const idx = shotAt(tc)
  const shot = SHOTS[idx]
  const u = saturate((tc - shot.start) / Math.max(0.0001, shot.end - shot.start))
  const rawCam = shot.eval(u, tc, actors)

  const env = evalEnv(tc, actors, shot.exp ?? 1.0)

  const pos = keepClearOfObstacles([...rawCam.position], tc, actors)
  const minCamY = heightAt(pos[0], pos[2]) + 1.45
  if (pos[1] < minCamY) pos[1] = minCamY

  const tgt = [...rawCam.target]
  const minTgtY = heightAt(tgt[0], tgt[2]) + 1.25
  if (tgt[1] < minTgtY) tgt[1] = minTgtY

  let shake = shot.shake ?? 0.04
  if (tc >= 137 && tc < 146) shake += 0.26 * (1 - (tc - 137) / 9)
  if (env.blast) shake += env.blast.strength * 0.34

  const mm = rawCam.mm ?? shot.mm ?? 35
  const fNum = rawCam.fNumber ?? shot.fNumber ?? 5.6
  const fov = rawCam.fov ?? lensFov(mm)
  const aperture = rawCam.aperture ?? fStop(mm, fNum)

  const camera = {
    position: pos,
    target: tgt,
    fov,
    focus: Math.max(0.8, rawCam.focus ?? dist3(pos, tgt)),
    aperture,
    shake,
    roll: rawCam.roll ?? shot.roll ?? 0
  }

  const caption = evalCaption(tc)
  const fade = evalFade(tc)
  const audio = evalAudio(tc, env, actors)

  return {
    camera,
    env,
    actors,
    caption,
    audio,
    fade
  }
}
