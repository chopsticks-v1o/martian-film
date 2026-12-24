import * as THREE from 'three'
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { heightAt } from '../world/terrain.js'

const cHard = new THREE.Color(0xf2f0ea)
const cFabric = new THREE.Color(0xeae6de)
const cDust = new THREE.Color(0xc48655)
const cDarkDust = new THREE.Color(0x8e5630)
const cTmp = new THREE.Color()
const cDustTmp = new THREE.Color()

let sharedWeaveMap = null
let sharedCompositeMap = null

function getWeaveNormalMap() {
  if (sharedWeaveMap) return sharedWeaveMap
  const size = 256
  const h = new Float32Array(size * size)
  const cells = 16
  const cellPx = size / cells
  const tau = Math.PI * 2

  for (let y = 0; y < size; y++) {
    const cy = Math.floor(y / cellPx)
    const fy = (y % cellPx) / cellPx
    for (let x = 0; x < size; x++) {
      const cx = Math.floor(x / cellPx)
      const fx = (x % cellPx) / cellPx
      const warpOver = ((cx + cy) & 1) === 0
      const warpProfile = Math.sin(fx * Math.PI)
      const weftProfile = Math.sin(fy * Math.PI)
      const warpWave = Math.cos((fy + (warpOver ? 0 : 1)) * Math.PI * 0.5)
      const weftWave = Math.cos((fx + (warpOver ? 1 : 0)) * Math.PI * 0.5)
      const microWarp = Math.sin(fx * tau * 4) * 0.04
      const microWeft = Math.sin(fy * tau * 4) * 0.04

      let v
      if (warpOver) {
        const over = warpProfile * (0.72 + 0.28 * warpWave) + microWarp
        const under = weftProfile * 0.35 * weftWave + microWeft
        v = Math.max(over, under)
      } else {
        const over = weftProfile * (0.72 + 0.28 * weftWave) + microWeft
        const under = warpProfile * 0.35 * warpWave + microWarp
        v = Math.max(over, under)
      }
      const jitter = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453
      h[y * size + x] = v + ((jitter - Math.floor(jitter)) - 0.5) * 0.03
    }
  }

  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx2d = canvas.getContext('2d')
  const img = ctx2d.createImageData(size, size)
  const data = img.data
  const strength = 2.6

  for (let y = 0; y < size; y++) {
    const ym = (y - 1 + size) % size
    const yp = (y + 1) % size
    for (let x = 0; x < size; x++) {
      const xm = (x - 1 + size) % size
      const xp = (x + 1) % size
      const dx = (h[y * size + xp] - h[y * size + xm]) * strength
      const dy = (h[yp * size + x] - h[ym * size + x]) * strength
      let nx = -dx
      let ny = -dy
      let nz = 1.0
      const inv = 1.0 / Math.hypot(nx, ny, nz)
      nx *= inv
      ny *= inv
      nz *= inv
      const idx = (y * size + x) * 4
      data[idx] = Math.round((nx * 0.5 + 0.5) * 255)
      data[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255)
      data[idx + 2] = Math.round((nz * 0.5 + 0.5) * 255)
      data[idx + 3] = 255
    }
  }
  ctx2d.putImageData(img, 0, 0)

  const tex = new THREE.CanvasTexture(canvas)
  tex.wrapS = THREE.RepeatWrapping
  tex.wrapT = THREE.RepeatWrapping
  tex.colorSpace = THREE.NoColorSpace
  tex.anisotropy = 8
  tex.needsUpdate = true
  sharedWeaveMap = tex
  return tex
}

function getCompositeRoughnessMap() {
  if (sharedCompositeMap) return sharedCompositeMap
  const size = 128
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx2d = canvas.getContext('2d')
  const img = ctx2d.createImageData(size, size)
  const d = img.data
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const s1 = Math.sin(x * 19.1 + y * 47.3) * 43758.5453
      const s2 = Math.sin(x * 3.7 - y * 5.1) * 15731.743
      const n1 = s1 - Math.floor(s1)
      const n2 = s2 - Math.floor(s2)
      const v = Math.round(215 + (n1 - 0.5) * 28 + (n2 - 0.5) * 22)
      const idx = (y * size + x) * 4
      d[idx] = v
      d[idx + 1] = v
      d[idx + 2] = v
      d[idx + 3] = 255
    }
  }
  ctx2d.putImageData(img, 0, 0)
  const tex = new THREE.CanvasTexture(canvas)
  tex.wrapS = THREE.RepeatWrapping
  tex.wrapT = THREE.RepeatWrapping
  tex.colorSpace = THREE.NoColorSpace
  tex.repeat.set(3, 3)
  tex.needsUpdate = true
  sharedCompositeMap = tex
  return tex
}

function hash3(ix, iy, iz) {
  const s = Math.sin(ix * 127.1 + iy * 311.7 + iz * 74.7) * 43758.5453123
  return s - Math.floor(s)
}

function valueNoise3(x, y, z) {
  const ix = Math.floor(x)
  const iy = Math.floor(y)
  const iz = Math.floor(z)
  const fx = x - ix
  const fy = y - iy
  const fz = z - iz
  const ux = fx * fx * (3 - 2 * fx)
  const uy = fy * fy * (3 - 2 * fy)
  const uz = fz * fz * (3 - 2 * fz)

  const c000 = hash3(ix, iy, iz)
  const c100 = hash3(ix + 1, iy, iz)
  const c010 = hash3(ix, iy + 1, iz)
  const c110 = hash3(ix + 1, iy + 1, iz)
  const c001 = hash3(ix, iy, iz + 1)
  const c101 = hash3(ix + 1, iy, iz + 1)
  const c011 = hash3(ix, iy + 1, iz + 1)
  const c111 = hash3(ix + 1, iy + 1, iz + 1)

  const x00 = c000 + (c100 - c000) * ux
  const x10 = c010 + (c110 - c010) * ux
  const x01 = c001 + (c101 - c001) * ux
  const x11 = c011 + (c111 - c011) * ux
  const y0 = x00 + (x10 - x00) * uy
  const y1 = x01 + (x11 - x01) * uy
  return y0 + (y1 - y0) * uz
}

function fbm3(x, y, z) {
  return (
    valueNoise3(x, y, z) * 0.55 +
    valueNoise3(x * 2.13 + 3.1, y * 2.13 + 1.7, z * 2.13 + 5.3) * 0.3 +
    valueNoise3(x * 4.41 + 7.9, y * 4.41 + 2.3, z * 4.41 + 9.1) * 0.15
  )
}

function applyFabricUVs(geo, mode = 'cylY', scale = 42, cx = 0, cy = 0, cz = 0) {
  const pos = geo.attributes.position
  const nrm = geo.attributes.normal
  const uvs = new Float32Array(pos.count * 2)
  const invTau = 1 / (Math.PI * 2)

  if (mode === 'cylY' || mode === 'cylX' || mode === 'cylZ') {
    let sumR = 0
    for (let i = 0; i < pos.count; i++) {
      const dx = pos.getX(i) - cx
      const dy = pos.getY(i) - cy
      const dz = pos.getZ(i) - cz
      const r = mode === 'cylY' ? Math.hypot(dx, dz) : mode === 'cylX' ? Math.hypot(dy, dz) : Math.hypot(dx, dy)
      sumR += r
    }
    const meanCirc = Math.max(0.18, (sumR / Math.max(1, pos.count)) * Math.PI * 2)

    let prevAng = 0
    for (let i = 0; i < pos.count; i++) {
      const dx = pos.getX(i) - cx
      const dy = pos.getY(i) - cy
      const dz = pos.getZ(i) - cz
      let ang, axial
      if (mode === 'cylY') {
        ang = Math.atan2(dx, dz)
        axial = dy
      } else if (mode === 'cylX') {
        ang = Math.atan2(dz, dy)
        axial = dx
      } else {
        ang = Math.atan2(dx, dy)
        axial = dz
      }
      if (i % 3 === 0) {
        prevAng = ang
      } else {
        if (ang - prevAng > Math.PI) ang -= Math.PI * 2
        else if (prevAng - ang > Math.PI) ang += Math.PI * 2
      }
      uvs[i * 2] = (ang * invTau + 0.5) * meanCirc * scale
      uvs[i * 2 + 1] = axial * scale
    }
  } else {
    for (let i = 0; i < pos.count; i++) {
      const px = pos.getX(i)
      const py = pos.getY(i)
      const pz = pos.getZ(i)
      const ax = Math.abs(nrm.getX(i))
      const ay = Math.abs(nrm.getY(i))
      const az = Math.abs(nrm.getZ(i))
      if (ax >= ay && ax >= az) {
        uvs[i * 2] = pz * scale
        uvs[i * 2 + 1] = py * scale
      } else if (az >= ax && az >= ay) {
        uvs[i * 2] = px * scale
        uvs[i * 2 + 1] = py * scale
      } else {
        uvs[i * 2] = px * scale
        uvs[i * 2 + 1] = pz * scale
      }
    }
  }

  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2))
}

function prepPart(geo, baseCol, dustBias = 0, dustGrad = null, uvMode = 'box', uvScale = 42, uvCenter = null) {
  let g = geo.isBufferGeometry ? geo.clone() : geo
  if (g.index) g = g.toNonIndexed()
  for (const name of Object.keys(g.attributes)) {
    if (name !== 'position') g.deleteAttribute(name)
  }
  g = mergeVertices(g, 1e-4)
  g.computeVertexNormals()
  g = g.toNonIndexed()

  const cx = uvCenter ? uvCenter[0] : 0
  const cy = uvCenter ? uvCenter[1] : 0
  const cz = uvCenter ? uvCenter[2] : 0
  applyFabricUVs(g, uvMode, uvScale, cx, cy, cz)

  const pos = g.attributes.position
  const nrm = g.attributes.normal
  const cols = new Float32Array(pos.count * 3)

  for (let i = 0; i < pos.count; i++) {
    const px = pos.getX(i)
    const py = pos.getY(i)
    const pz = pos.getZ(i)
    const ny = nrm.getY(i)
    const nz = nrm.getZ(i)

    const nCoarse = fbm3(px * 7.5 + 1.3, py * 7.5 + 4.2, pz * 7.5 + 2.8) - 0.5
    const nFine = valueNoise3(px * 26.0, py * 26.0, pz * 26.0) - 0.5
    const mottled = nCoarse * 0.34 + nFine * 0.14

    let extra = 0
    if (dustGrad) {
      const t = THREE.MathUtils.clamp((py - dustGrad.y0) / (dustGrad.y1 - dustGrad.y0), 0, 1)
      const ts = t * t * (3 - 2 * t)
      extra = ts * dustGrad.amt
      if (dustGrad.front) {
        extra += Math.max(0, nz) * ts * dustGrad.front
      }
      if (dustGrad.hotspotY !== undefined) {
        const dy = (py - dustGrad.hotspotY) / (dustGrad.hotspotR || 0.08)
        const spot = Math.exp(-dy * dy) * Math.max(0.15, nz * 0.85 + 0.25)
        extra += spot * (dustGrad.hotspotAmt || 0.35)
      }
    }

    const crease = Math.max(0, -ny) * 0.07 + Math.max(0, ny) * 0.13
    const raw = dustBias + extra + crease + mottled * (0.22 + (dustBias + extra) * 0.65)
    const d = THREE.MathUtils.clamp(raw, 0, 0.94)
    cDustTmp.copy(cDust).lerp(cDarkDust, THREE.MathUtils.clamp(d * 0.78 + nCoarse * 0.25, 0, 1))
    cTmp.copy(baseCol).lerp(cDustTmp, d)

    const ao = 1.0 - Math.max(0, -ny) * 0.055
    cols[i * 3] = cTmp.r * ao
    cols[i * 3 + 1] = cTmp.g * ao
    cols[i * 3 + 2] = cTmp.b * ao
  }

  g.setAttribute('color', new THREE.BufferAttribute(cols, 3))
  return g
}

function xform(g, x, y, z, rx, ry, rz) {
  if (rx) g.rotateX(rx)
  if (ry) g.rotateY(ry)
  if (rz) g.rotateZ(rz)
  if (x || y || z) g.translate(x, y, z)
  return g
}

function rBox(w, h, d, r, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, col = cHard, dust = 0, grad = null, uvMode = 'box', uvScale = 42) {
  const g = new RoundedBoxGeometry(w, h, d, 5, r)
  return prepPart(xform(g, x, y, z, rx, ry, rz), col, dust, grad, uvMode, uvScale, [x, y, z])
}

function cyl(rt, rb, h, seg, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, col = cHard, dust = 0, grad = null, uvMode = 'cylY', uvScale = 42) {
  const g = new THREE.CylinderGeometry(rt, rb, h, seg, 1)
  return prepPart(xform(g, x, y, z, rx, ry, rz), col, dust, grad, uvMode, uvScale, [x, y, z])
}

function cap(r, len, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, col = cFabric, dust = 0, grad = null, uvMode = 'cylY', uvScale = 44) {
  const g = new THREE.CapsuleGeometry(r, len, 14, 32)
  return prepPart(xform(g, x, y, z, rx, ry, rz), col, dust, grad, uvMode, uvScale, [x, y, z])
}

function torus(r, tube, x = 0, y = 0, z = 0, rx = Math.PI / 2, ry = 0, rz = 0, col = cHard, dust = 0, grad = null, uvMode = 'cylY', uvScale = 44) {
  const g = new THREE.TorusGeometry(r, tube, 16, 36)
  return prepPart(xform(g, x, y, z, rx, ry, rz), col, dust, grad, uvMode, uvScale, [x, y, z])
}

function wrinkleLimb(rTop, rBot, len, rings, yTop, seed, dust = 0, grad = null) {
  const pts = []
  const steps = rings * 8
  pts.push(new THREE.Vector2(0.001, 0))
  for (let i = 0; i <= steps; i++) {
    const t = i / steps
    const baseR = THREE.MathUtils.lerp(rBot, rTop, t)
    const k = Math.floor(t * rings)
    const j1 = Math.sin(k * 12.7 + seed * 5.3) * 0.0038
    const j2 = Math.cos(t * Math.PI * 5 + seed) * 0.0022
    const wave = Math.sin(t * rings * Math.PI * 2) * (0.0042 + Math.abs(j1) * 0.6)
    const endFade = Math.sin(t * Math.PI)
    const r = Math.max(0.01, baseR + (wave + j1 + j2) * (0.35 + 0.65 * endFade))
    pts.push(new THREE.Vector2(r, t * len))
  }
  pts.push(new THREE.Vector2(0.001, len))
  const g = new THREE.LatheGeometry(pts, 36)
  g.translate(0, yTop - len, 0)
  return prepPart(g, cFabric, dust, grad, 'cylY', 46, [0, yTop - len * 0.5, 0])
}

function wrinkleBandStack(r, tube, count, spacing, yStart, seed, col = cFabric, dust = 0, grad = null) {
  const out = []
  for (let i = 0; i < count; i++) {
    const jit = 1 + Math.sin(i * 9.1 + seed * 3.7) * 0.045
    const tiltX = Math.PI / 2 + Math.cos(i * 5.3 + seed) * 0.035
    const tiltZ = Math.sin(i * 7.7 + seed * 2.1) * 0.035
    const yy = yStart - i * spacing
    const g = new THREE.TorusGeometry(r * jit, tube * (0.92 + (i % 2) * 0.14), 14, 34)
    xform(g, 0, yy, 0, tiltX, 0, tiltZ)
    out.push(prepPart(g, col, dust, grad, 'cylY', 46, [0, yy, 0]))
  }
  return out
}

function hoseGeo(points, radius, dust = 0.08) {
  const curve = new THREE.CatmullRomCurve3(points.map(p => new THREE.Vector3(p[0], p[1], p[2])))
  const g = new THREE.TubeGeometry(curve, 28, radius, 16, false)
  return prepPart(g, cHard, dust, null, 'box', 30)
}

function hoseRibs(points, radius, count) {
  const curve = new THREE.CatmullRomCurve3(points.map(p => new THREE.Vector3(p[0], p[1], p[2])))
  const frames = curve.computeFrenetFrames(count + 2, false)
  const out = []
  const q = new THREE.Quaternion()
  const m = new THREE.Matrix4()
  const up = new THREE.Vector3(0, 0, 1)
  for (let i = 1; i <= count; i++) {
    const u = i / (count + 1)
    const pt = curve.getPointAt(u)
    const tan = frames.tangents[i]
    q.setFromUnitVectors(up, tan)
    m.makeRotationFromQuaternion(q)
    m.setPosition(pt)
    const g = new THREE.TorusGeometry(radius * 1.12, radius * 0.24, 10, 20)
    g.applyMatrix4(m)
    out.push(prepPart(g, cHard, 0.1, null, 'box', 30))
  }
  return out
}

function addMesh(parent, geos, mat) {
  const list = Array.isArray(geos) ? geos : [geos]
  const merged = list.length === 1 ? list[0] : mergeGeometries(list, false)
  const m = new THREE.Mesh(merged, mat)
  m.castShadow = true
  m.receiveShadow = true
  parent.add(m)
  return m
}

function createSuitMaterials(stripeColor) {
  const weaveMap = getWeaveNormalMap()
  const compMap = getCompositeRoughnessMap()

  return {
    hard: new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      roughness: 0.34,
      metalness: 0.02,
      roughnessMap: compMap,
      clearcoat: 0.42,
      clearcoatRoughness: 0.28,
      ior: 1.52,
      reflectivity: 0.55,
      vertexColors: true
    }),
    fabric: new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      roughness: 0.84,
      metalness: 0.0,
      normalMap: weaveMap,
      normalScale: new THREE.Vector2(0.58, 0.58),
      sheen: 1.0,
      sheenRoughness: 0.8,
      sheenColor: new THREE.Color(0xfff5e4),
      vertexColors: true
    }),
    stripe: new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(stripeColor || 0xd98a2b),
      roughness: 0.78,
      metalness: 0.0,
      normalMap: weaveMap,
      normalScale: new THREE.Vector2(0.5, 0.5),
      sheen: 0.85,
      sheenRoughness: 0.8,
      sheenColor: new THREE.Color(0xfff2dc),
      vertexColors: true
    }),
    alu: new THREE.MeshPhysicalMaterial({
      color: 0xb9bfc7,
      roughness: 0.33,
      metalness: 0.9,
      clearcoat: 0.38,
      clearcoatRoughness: 0.36,
      reflectivity: 0.9,
      vertexColors: true
    }),
    darkMetal: new THREE.MeshPhysicalMaterial({
      color: 0x383c42,
      roughness: 0.38,
      metalness: 0.88,
      clearcoat: 0.25,
      clearcoatRoughness: 0.4,
      vertexColors: true
    }),
    mli: new THREE.MeshPhysicalMaterial({
      color: 0xd4a43e,
      roughness: 0.28,
      metalness: 0.96,
      clearcoat: 0.3,
      clearcoatRoughness: 0.22,
      vertexColors: true
    }),
    rubber: new THREE.MeshStandardMaterial({
      color: 0x262321,
      roughness: 0.89,
      metalness: 0.03,
      vertexColors: true
    }),
    visor: new THREE.MeshPhysicalMaterial({
      color: 0xe6b34b,
      metalness: 1.0,
      roughness: 0.035,
      clearcoat: 1.0,
      clearcoatRoughness: 0.02,
      reflectivity: 1.0,
      envMapIntensity: 2.5
    }),
    bubble: new THREE.MeshPhysicalMaterial({
      color: 0xf4f8ff,
      metalness: 0.0,
      roughness: 0.04,
      transmission: 0.88,
      transparent: true,
      opacity: 0.3,
      ior: 1.49,
      thickness: 0.012,
      clearcoat: 1.0,
      clearcoatRoughness: 0.025,
      envMapIntensity: 1.6,
      depthWrite: false
    }),
    innerDark: new THREE.MeshStandardMaterial({
      color: 0x131417,
      roughness: 0.92,
      metalness: 0.04
    }),
    lamp: new THREE.MeshStandardMaterial({
      color: 0xfff8e8,
      emissive: 0xffebb8,
      emissiveIntensity: 0,
      roughness: 0.16
    }),
    led: new THREE.MeshStandardMaterial({
      color: 0x153322,
      emissive: 0x45d884,
      emissiveIntensity: 0.9,
      roughness: 0.28
    }),
    knobRed: new THREE.MeshPhysicalMaterial({
      color: 0xa63127,
      roughness: 0.34,
      metalness: 0.82,
      clearcoat: 0.35,
      clearcoatRoughness: 0.32,
      vertexColors: true
    }),
    knobBlue: new THREE.MeshPhysicalMaterial({
      color: 0x2b5a8a,
      roughness: 0.34,
      metalness: 0.82,
      clearcoat: 0.35,
      clearcoatRoughness: 0.32,
      vertexColors: true
    })
  }
}

const ZERO_POSE = {
  pelvisPos: [0, 0.97, 0],
  pelvisRot: [0, 0, 0],
  spine: [0, 0, 0],
  neck: [0, 0, 0],
  head: [0, 0, 0],
  shoulderL: [0, 0, 0.15],
  shoulderR: [0, 0, -0.15],
  elbowL: [-0.24, 0, 0],
  elbowR: [-0.24, 0, 0],
  hipL: [0, 0, 0.032],
  hipR: [0, 0, -0.032],
  kneeL: [0.08, 0, 0],
  kneeR: [0.08, 0, 0],
  ankleL: [0, 0, 0],
  ankleR: [0, 0, 0],
  groundLock: 1
}

function clonePose(p) {
  const out = {}
  for (const k in p) {
    out[k] = Array.isArray(p[k]) ? [p[k][0], p[k][1], p[k][2]] : p[k]
  }
  return out
}

function smootherstep01(x) {
  const t = THREE.MathUtils.clamp(x, 0, 1)
  return t * t * t * (t * (t * 6 - 15) + 10)
}

function evalPeriodicSpline(keys, u) {
  const n = keys.length
  const w = (((u % 1) + 1) % 1) * n
  const i1 = Math.floor(w) % n
  const t = w - Math.floor(w)
  const i0 = (i1 - 1 + n) % n
  const i2 = (i1 + 1) % n
  const i3 = (i1 + 2) % n
  const p0 = keys[i0]
  const p1 = keys[i1]
  const p2 = keys[i2]
  const p3 = keys[i3]
  const t2 = t * t
  const t3 = t2 * t
  return 0.5 * (
    2 * p1 +
    (-p0 + p2) * t +
    (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
    (-p0 + 3 * p1 - 3 * p2 + p3) * t3
  )
}

function evalClampedSpline(keys, u) {
  const n = keys.length
  const s = THREE.MathUtils.clamp(u, 0, 1) * (n - 1)
  const i1 = Math.min(n - 2, Math.floor(s))
  const t = s - i1
  const i0 = Math.max(0, i1 - 1)
  const i2 = Math.min(n - 1, i1 + 1)
  const i3 = Math.min(n - 1, i1 + 2)
  const p0 = keys[i0]
  const p1 = keys[i1]
  const p2 = keys[i2]
  const p3 = keys[i3]
  const t2 = t * t
  const t3 = t2 * t
  return 0.5 * (
    2 * p1 +
    (-p0 + p2) * t +
    (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
    (-p0 + 3 * p1 - 3 * p2 + p3) * t3
  )
}

const WALK_HIP = [-0.40, -0.30, -0.04, 0.24, 0.34, 0.16, -0.16, -0.37]
const WALK_KNEE = [0.10, 0.26, 0.15, 0.11, 0.26, 0.68, 0.62, 0.24]
const WALK_ANKLE = [-0.15, 0.10, 0.08, 0.02, 0.26, -0.08, -0.17, -0.18]
const WALK_BOB = [-0.017, 0.004, 0.021, 0.005, -0.017, 0.004, 0.021, 0.005]
const WALK_SWAY = [-0.004, -0.022, -0.026, -0.010, 0.004, 0.022, 0.026, 0.010]
const WALK_YAW = [0.068, 0.044, -0.006, -0.052, -0.068, -0.044, 0.006, 0.052]
const WALK_LIST = [-0.012, 0.034, 0.026, 0.004, 0.012, -0.034, -0.026, -0.004]
const WALK_ARM = [0.17, 0.11, -0.02, -0.14, -0.19, -0.12, 0.01, 0.13]
const WALK_ELBOW = [-0.28, -0.26, -0.29, -0.36, -0.40, -0.35, -0.29, -0.27]

const RUN_HIP = [-0.56, -0.28, 0.28, 0.52, 0.30, -0.12, -0.52, -0.64]
const RUN_KNEE = [0.26, 0.38, 0.18, 0.34, 0.86, 1.04, 0.72, 0.34]
const RUN_ANKLE = [-0.08, 0.14, 0.34, 0.10, -0.14, -0.18, -0.16, -0.12]
const RUN_BOB = [-0.035, -0.018, 0.055, 0.095, -0.035, -0.018, 0.055, 0.095]
const RUN_SWAY = [-0.008, -0.024, -0.016, 0.0, 0.008, 0.024, 0.016, 0.0]
const RUN_YAW = [0.095, 0.055, -0.02, -0.075, -0.095, -0.055, 0.02, 0.075]
const RUN_LOCK = [0.92, 0.88, 0.28, 0.0, 0.92, 0.88, 0.28, 0.0]
const RUN_ARM = [0.34, 0.18, -0.12, -0.32, -0.36, -0.20, 0.10, 0.30]

const CRAWL_ARM = [-1.48, -1.34, -1.04, -0.96, -1.16, -1.38]
const CRAWL_ELBOW = [-0.36, -0.48, -0.52, -0.72, -0.62, -0.40]
const CRAWL_HIP = [-0.94, -1.18, -1.36, -1.24, -0.98, -0.88]
const CRAWL_KNEE = [1.34, 1.48, 1.56, 1.44, 1.32, 1.28]

const WORK_TORSO_P = [0.20, 0.26, 0.30, 0.25, 0.18, 0.22]
const WORK_TORSO_Y = [-0.15, -0.04, 0.14, 0.16, 0.02, -0.12]
const WORK_SH_L = [-0.66, -0.86, -1.02, -0.88, -0.68, -0.62]
const WORK_SH_R = [-1.00, -0.84, -0.70, -0.82, -1.04, -1.06]
const WORK_EL_L = [-0.72, -0.50, -0.38, -0.54, -0.74, -0.78]
const WORK_EL_R = [-0.44, -0.64, -0.82, -0.68, -0.46, -0.42]

const CLIMB_ARM = [-2.28, -2.02, -1.62, -1.52, -1.84, -2.18]
const CLIMB_ELBOW = [-0.44, -0.68, -0.86, -0.74, -0.48, -0.38]
const CLIMB_HIP = [-0.36, -0.72, -1.08, -0.96, -0.54, -0.28]
const CLIMB_KNEE = [0.64, 0.98, 1.28, 1.16, 0.78, 0.56]

const IDLE_BREATH = [0.0, 0.32, 0.86, 1.0, 0.62, 0.16]
const IDLE_SHIFT = [-1.0, -0.78, -0.12, 0.68, 1.0, 0.52, -0.24, -0.84]
const IDLE_LOOK = [0.0, 0.45, 0.82, 0.35, -0.38, -0.85, -0.52, -0.08]

const FALL_PELVIS_Y = [0.96, 0.91, 0.76, 0.52, 0.28, 0.20, 0.22, 0.21]
const FALL_PELVIS_Z = [0.0, 0.08, 0.22, 0.38, 0.50, 0.55, 0.56, 0.56]
const FALL_PELVIS_RX = [0.08, 0.28, 0.64, 1.06, 1.40, 1.53, 1.50, 1.52]
const FALL_SPINE_X = [0.06, 0.22, 0.34, 0.26, 0.04, -0.12, -0.03, -0.05]
const FALL_SH_L = [-0.12, -0.58, -1.18, -1.42, -1.12, -0.68, -0.52, -0.55]
const FALL_SH_R = [-0.12, -0.52, -1.08, -1.32, -1.02, -0.54, -0.34, -0.36]
const FALL_EL = [-0.28, -0.34, -0.26, -0.32, -0.68, -0.88, -0.74, -0.76]
const FALL_HIP_L = [-0.08, -0.34, -0.42, -0.26, -0.10, 0.02, 0.0, 0.0]
const FALL_KNEE_L = [0.12, 0.44, 0.62, 0.48, 0.30, 0.24, 0.28, 0.28]

function computePose(name, phase, out) {
  const p = out || clonePose(ZERO_POSE)
  for (const k in ZERO_POSE) {
    if (Array.isArray(ZERO_POSE[k])) {
      p[k][0] = ZERO_POSE[k][0]
      p[k][1] = ZERO_POSE[k][1]
      p[k][2] = ZERO_POSE[k][2]
    } else {
      p[k] = ZERO_POSE[k]
    }
  }

  const ph = phase || 0

  if (name === 'walk') {
    const uL = ((ph % 1) + 1) % 1
    const uR = (uL + 0.5) % 1
    const uArmL = (uL - 0.07 + 1) % 1
    const uArmR = (uR - 0.07 + 1) % 1
    const uSpine = (uL - 0.05 + 1) % 1

    const bob = evalPeriodicSpline(WALK_BOB, uL)
    const sway = evalPeriodicSpline(WALK_SWAY, uL)
    const yaw = evalPeriodicSpline(WALK_YAW, uL)
    const list = evalPeriodicSpline(WALK_LIST, uL)
    const doubleWave = evalPeriodicSpline(WALK_BOB, (uL + 0.12) % 1)

    p.pelvisPos[0] = sway
    p.pelvisPos[1] = 0.958 + bob
    p.pelvisRot[0] = 0.065 + doubleWave * 0.42
    p.pelvisRot[1] = yaw
    p.pelvisRot[2] = list

    p.spine[0] = 0.078 - doubleWave * 0.35
    p.spine[1] = -evalPeriodicSpline(WALK_YAW, uSpine) * 0.92
    p.spine[2] = -list * 0.68

    p.neck[0] = -0.03
    p.head[0] = -0.075 - doubleWave * 0.18
    p.head[1] = yaw * 0.32
    p.head[2] = -list * 0.22

    p.hipL[0] = evalPeriodicSpline(WALK_HIP, uL)
    p.hipR[0] = evalPeriodicSpline(WALK_HIP, uR)
    p.hipL[2] = 0.034 + Math.max(0, -sway) * 0.45
    p.hipR[2] = -0.034 - Math.max(0, sway) * 0.45

    p.kneeL[0] = Math.max(0.08, evalPeriodicSpline(WALK_KNEE, uL))
    p.kneeR[0] = Math.max(0.08, evalPeriodicSpline(WALK_KNEE, uR))

    p.ankleL[0] = evalPeriodicSpline(WALK_ANKLE, uL)
    p.ankleR[0] = evalPeriodicSpline(WALK_ANKLE, uR)

    p.shoulderL[0] = evalPeriodicSpline(WALK_ARM, uArmL) - 0.045
    p.shoulderR[0] = evalPeriodicSpline(WALK_ARM, uArmR) - 0.045
    p.shoulderL[2] = 0.185
    p.shoulderR[2] = -0.185
    p.elbowL[0] = evalPeriodicSpline(WALK_ELBOW, uArmL)
    p.elbowR[0] = evalPeriodicSpline(WALK_ELBOW, uArmR)

    p.groundLock = 0.96
  } else if (name === 'run') {
    const uL = (((ph * 1.12) % 1) + 1) % 1
    const uR = (uL + 0.5) % 1
    const uArmL = (uL - 0.06 + 1) % 1
    const uArmR = (uR - 0.06 + 1) % 1

    const bob = evalPeriodicSpline(RUN_BOB, uL)
    const sway = evalPeriodicSpline(RUN_SWAY, uL)
    const yaw = evalPeriodicSpline(RUN_YAW, uL)

    p.pelvisPos[0] = sway
    p.pelvisPos[1] = 0.945 + bob
    p.pelvisRot[0] = 0.165 - bob * 0.22
    p.pelvisRot[1] = yaw
    p.pelvisRot[2] = sway * 1.4

    p.spine[0] = 0.155 + bob * 0.28
    p.spine[1] = -yaw * 0.95
    p.spine[2] = -sway * 1.1

    p.neck[0] = -0.05
    p.head[0] = -0.165 - bob * 0.14
    p.head[1] = yaw * 0.25

    p.hipL[0] = evalPeriodicSpline(RUN_HIP, uL)
    p.hipR[0] = evalPeriodicSpline(RUN_HIP, uR)
    p.hipL[2] = 0.036
    p.hipR[2] = -0.036

    p.kneeL[0] = Math.max(0.14, evalPeriodicSpline(RUN_KNEE, uL))
    p.kneeR[0] = Math.max(0.14, evalPeriodicSpline(RUN_KNEE, uR))

    p.ankleL[0] = evalPeriodicSpline(RUN_ANKLE, uL)
    p.ankleR[0] = evalPeriodicSpline(RUN_ANKLE, uR)

    p.shoulderL[0] = evalPeriodicSpline(RUN_ARM, uArmL) - 0.08
    p.shoulderR[0] = evalPeriodicSpline(RUN_ARM, uArmR) - 0.08
    p.shoulderL[2] = 0.215
    p.shoulderR[2] = -0.215
    p.elbowL[0] = -0.62 - Math.max(0, p.shoulderL[0]) * 0.28
    p.elbowR[0] = -0.62 - Math.max(0, p.shoulderR[0]) * 0.28

    p.groundLock = THREE.MathUtils.clamp(evalPeriodicSpline(RUN_LOCK, uL), 0, 1)
  } else if (name === 'fall') {
    const u = smootherstep01(ph / 1.55)
    p.pelvisPos[1] = evalClampedSpline(FALL_PELVIS_Y, u)
    p.pelvisPos[2] = evalClampedSpline(FALL_PELVIS_Z, u)
    p.pelvisRot[0] = evalClampedSpline(FALL_PELVIS_RX, u)
    p.pelvisRot[1] = evalClampedSpline([0, -0.05, -0.1, -0.08, -0.04, -0.03, -0.03, -0.03], u)
    p.pelvisRot[2] = evalClampedSpline([0, 0.06, 0.14, 0.12, 0.09, 0.08, 0.08, 0.08], u)

    p.spine[0] = evalClampedSpline(FALL_SPINE_X, u)
    p.head[0] = evalClampedSpline([0, -0.08, -0.22, -0.34, -0.30, -0.24, -0.26, -0.26], u)
    p.head[1] = u * 0.4

    p.shoulderL[0] = evalClampedSpline(FALL_SH_L, u)
    p.shoulderR[0] = evalClampedSpline(FALL_SH_R, u)
    p.shoulderL[2] = THREE.MathUtils.lerp(0.18, 0.44, u)
    p.shoulderR[2] = THREE.MathUtils.lerp(-0.18, -0.4, u)
    p.elbowL[0] = evalClampedSpline(FALL_EL, u)
    p.elbowR[0] = evalClampedSpline(FALL_EL, Math.min(1, u * 1.04)) * 0.82

    p.hipL[0] = evalClampedSpline(FALL_HIP_L, u)
    p.hipR[0] = -evalClampedSpline(FALL_HIP_L, u) * 0.55
    p.hipL[2] = THREE.MathUtils.lerp(0.035, 0.11, u)
    p.hipR[2] = THREE.MathUtils.lerp(-0.035, -0.09, u)
    p.kneeL[0] = Math.max(0.08, evalClampedSpline(FALL_KNEE_L, u))
    p.kneeR[0] = Math.max(0.08, THREE.MathUtils.lerp(0.1, 0.18, u))
    p.ankleL[0] = u * 0.32
    p.ankleR[0] = u * 0.32
    p.groundLock = 1 - smootherstep01(u * 1.25)
  } else if (name === 'lie') {
    const br = evalPeriodicSpline(IDLE_BREATH, ph * 0.22) - 0.5
    p.pelvisPos[1] = 0.21
    p.pelvisPos[2] = 0.55
    p.pelvisRot[0] = Math.PI * 0.485
    p.pelvisRot[2] = 0.08
    p.spine[0] = -0.05 + br * 0.028
    p.head[0] = -0.26
    p.head[1] = 0.44
    p.shoulderL[0] = -0.55
    p.shoulderL[2] = 0.48
    p.elbowL[0] = -0.85
    p.shoulderR[0] = -0.32
    p.shoulderR[2] = -0.42
    p.elbowR[0] = -0.55
    p.hipL[2] = 0.12
    p.hipR[2] = -0.1
    p.kneeL[0] = 0.28
    p.kneeR[0] = 0.14
    p.ankleL[0] = 0.35
    p.ankleR[0] = 0.35
    p.groundLock = 0
  } else if (name === 'crawl') {
    const uL = (((ph * 0.72) % 1) + 1) % 1
    const uR = (uL + 0.5) % 1
    const sway = evalPeriodicSpline(WALK_SWAY, uL) * 2.2
    const bob = Math.abs(sway) * 0.45

    p.pelvisPos[0] = sway * 0.4
    p.pelvisPos[1] = 0.455 + bob
    p.pelvisRot[0] = 1.24
    p.pelvisRot[1] = sway * 1.1
    p.pelvisRot[2] = sway * 1.4
    p.spine[0] = 0.12
    p.spine[1] = -sway * 1.3
    p.head[0] = -0.72
    p.head[1] = sway * 1.8

    p.shoulderL[0] = evalPeriodicSpline(CRAWL_ARM, uL)
    p.shoulderR[0] = evalPeriodicSpline(CRAWL_ARM, uR)
    p.shoulderL[2] = 0.26
    p.shoulderR[2] = -0.26
    p.elbowL[0] = evalPeriodicSpline(CRAWL_ELBOW, uL)
    p.elbowR[0] = evalPeriodicSpline(CRAWL_ELBOW, uR)

    p.hipL[0] = evalPeriodicSpline(CRAWL_HIP, uR)
    p.hipR[0] = evalPeriodicSpline(CRAWL_HIP, uL)
    p.hipL[2] = 0.08
    p.hipR[2] = -0.08
    p.kneeL[0] = evalPeriodicSpline(CRAWL_KNEE, uR)
    p.kneeR[0] = evalPeriodicSpline(CRAWL_KNEE, uL)
    p.ankleL[0] = 0.4
    p.ankleR[0] = 0.4
    p.groundLock = 0
  } else if (name === 'kneel') {
    const br = evalPeriodicSpline(IDLE_BREATH, ph * 0.28) - 0.5
    const look = evalPeriodicSpline(IDLE_LOOK, ph * 0.12)
    p.pelvisPos[1] = 0.58
    p.pelvisRot[0] = 0.14
    p.spine[0] = 0.18 + br * 0.032
    p.head[0] = 0.14 + br * 0.02
    p.head[1] = look * 0.08
    p.hipL[0] = -1.32
    p.kneeL[0] = 1.42
    p.ankleL[0] = -0.1
    p.hipR[0] = 0.12
    p.kneeR[0] = 1.52
    p.ankleR[0] = 0.45
    p.shoulderL[0] = -0.58 + br * 0.03
    p.shoulderR[0] = -0.52 - br * 0.03
    p.shoulderL[2] = 0.17
    p.shoulderR[2] = -0.17
    p.elbowL[0] = -0.72
    p.elbowR[0] = -0.78
    p.groundLock = 0.85
  } else if (name === 'work') {
    const u = (((ph * 0.44) % 1) + 1) % 1
    const tp = evalPeriodicSpline(WORK_TORSO_P, u)
    const ty = evalPeriodicSpline(WORK_TORSO_Y, u)

    p.pelvisPos[0] = ty * 0.06
    p.pelvisPos[1] = 0.935 - (tp - 0.22) * 0.16
    p.pelvisRot[0] = 0.12
    p.pelvisRot[1] = ty * 0.65
    p.spine[0] = tp
    p.spine[1] = ty
    p.head[0] = 0.2 + (tp - 0.24) * 0.3
    p.head[1] = ty * 0.55

    p.hipL[0] = -0.22
    p.hipR[0] = -0.14
    p.hipL[2] = 0.075
    p.hipR[2] = -0.075
    p.kneeL[0] = 0.28 + (tp - 0.22) * 0.22
    p.kneeR[0] = 0.22 + (tp - 0.22) * 0.18

    p.shoulderL[0] = evalPeriodicSpline(WORK_SH_L, u)
    p.shoulderR[0] = evalPeriodicSpline(WORK_SH_R, u)
    p.shoulderL[1] = ty * 0.9
    p.shoulderR[1] = ty * 0.9
    p.shoulderL[2] = 0.13
    p.shoulderR[2] = -0.13
    p.elbowL[0] = evalPeriodicSpline(WORK_EL_L, u)
    p.elbowR[0] = evalPeriodicSpline(WORK_EL_R, u)
    p.groundLock = 1
  } else if (name === 'wave') {
    const u = (((ph * 0.72) % 1) + 1) % 1
    const wv = evalPeriodicSpline(IDLE_SHIFT, u)
    const br = evalPeriodicSpline(IDLE_BREATH, ph * 0.25) - 0.5
    p.pelvisPos[1] = 0.97 + br * 0.008
    p.spine[0] = 0.03 + br * 0.016
    p.spine[2] = 0.06
    p.head[0] = -0.14
    p.head[1] = evalPeriodicSpline(IDLE_LOOK, ph * 0.12) * 0.09
    p.shoulderR[0] = -2.48
    p.shoulderR[2] = -0.34 + wv * 0.28
    p.elbowR[0] = -0.4 + evalPeriodicSpline(IDLE_SHIFT, (u + 0.22) % 1) * 0.22
    p.shoulderL[0] = -0.1
    p.shoulderL[2] = 0.21
    p.elbowL[0] = -0.3
    p.hipL[2] = 0.048
    p.hipR[2] = -0.048
    p.kneeL[0] = 0.09
    p.kneeR[0] = 0.09
    p.groundLock = 1
  } else if (name === 'climb') {
    const uL = ((ph % 1) + 1) % 1
    const uR = (uL + 0.5) % 1
    p.pelvisPos[1] = 0.96 + smootherstep01(uL) * 0.02
    p.pelvisRot[0] = -0.06
    p.pelvisRot[2] = evalPeriodicSpline(WALK_SWAY, uL) * 1.4
    p.spine[0] = 0.1
    p.head[0] = -0.32
    p.shoulderL[0] = evalPeriodicSpline(CLIMB_ARM, uL)
    p.shoulderR[0] = evalPeriodicSpline(CLIMB_ARM, uR)
    p.shoulderL[2] = 0.13
    p.shoulderR[2] = -0.13
    p.elbowL[0] = evalPeriodicSpline(CLIMB_ELBOW, uL)
    p.elbowR[0] = evalPeriodicSpline(CLIMB_ELBOW, uR)
    p.hipL[0] = evalPeriodicSpline(CLIMB_HIP, uR)
    p.hipR[0] = evalPeriodicSpline(CLIMB_HIP, uL)
    p.kneeL[0] = evalPeriodicSpline(CLIMB_KNEE, uR)
    p.kneeR[0] = evalPeriodicSpline(CLIMB_KNEE, uL)
    p.ankleL[0] = -0.18
    p.ankleR[0] = -0.18
    p.groundLock = 0
  } else {
    const br = evalPeriodicSpline(IDLE_BREATH, ph * 0.24) - 0.5
    const shift = evalPeriodicSpline(IDLE_SHIFT, ph * 0.085)
    const look = evalPeriodicSpline(IDLE_LOOK, ph * 0.07)

    p.pelvisPos[0] = shift * 0.018
    p.pelvisPos[1] = 0.968 + br * 0.006 - Math.abs(shift) * 0.004
    p.pelvisRot[0] = 0.03
    p.pelvisRot[1] = shift * 0.028
    p.pelvisRot[2] = -shift * 0.024

    p.spine[0] = 0.035 + br * 0.018
    p.spine[1] = -shift * 0.02
    p.spine[2] = shift * 0.022

    p.head[0] = -0.02 - br * 0.012
    p.head[1] = look * 0.095
    p.head[2] = -shift * 0.012

    p.shoulderL[0] = -0.06 + br * 0.016
    p.shoulderR[0] = -0.06 + br * 0.016
    p.shoulderL[2] = 0.175 + br * 0.008
    p.shoulderR[2] = -0.175 - br * 0.008
    p.elbowL[0] = -0.28
    p.elbowR[0] = -0.28

    p.hipL[0] = -0.04 - Math.max(0, -shift) * 0.03
    p.hipR[0] = -0.04 - Math.max(0, shift) * 0.03
    p.hipL[2] = 0.04 - shift * 0.016
    p.hipR[2] = -0.04 - shift * 0.016
    p.kneeL[0] = 0.085 + Math.max(0, -shift) * 0.055
    p.kneeR[0] = 0.085 + Math.max(0, shift) * 0.055
    p.ankleL[0] = -0.02 - Math.max(0, -shift) * 0.025
    p.ankleR[0] = -0.02 - Math.max(0, shift) * 0.025
    p.groundLock = 1
  }

  return p
}

function blendPoses(a, b, t, out) {
  const k = smootherstep01(t)
  for (const key in ZERO_POSE) {
    if (Array.isArray(ZERO_POSE[key])) {
      out[key][0] = THREE.MathUtils.lerp(a[key][0], b[key][0], k)
      out[key][1] = THREE.MathUtils.lerp(a[key][1], b[key][1], k)
      out[key][2] = THREE.MathUtils.lerp(a[key][2], b[key][2], k)
    } else {
      out[key] = THREE.MathUtils.lerp(a[key], b[key], k)
    }
  }
  return out
}

export function createAstronaut({ stripe } = {}) {
  const group = new THREE.Group()
  const rig = new THREE.Group()
  group.add(rig)

  const mats = createSuitMaterials(stripe)

  const pelvis = new THREE.Group()
  pelvis.position.set(0, 0.97, 0)
  rig.add(pelvis)

  const briefPts = [
    new THREE.Vector2(0.001, -0.08),
    new THREE.Vector2(0.115, -0.075),
    new THREE.Vector2(0.155, -0.02),
    new THREE.Vector2(0.168, 0.055),
    new THREE.Vector2(0.162, 0.115),
    new THREE.Vector2(0.001, 0.12)
  ]
  const briefGeo = new THREE.LatheGeometry(briefPts, 38)
  briefGeo.scale(1.08, 1.0, 0.88)

  addMesh(pelvis, [
    prepPart(briefGeo, cFabric, 0.15, { y0: 0.11, y1: -0.08, amt: 0.1, front: 0.06 }, 'cylY', 44),
    cap(0.095, 0.12, 0, -0.025, 0, 0, 0, Math.PI / 2, cFabric, 0.18, null, 'cylX', 44),
    ...wrinkleBandStack(0.158, 0.013, 3, 0.022, 0.1, 1.4, cFabric, 0.13)
  ], mats.fabric)

  addMesh(pelvis, [
    torus(0.168, 0.016, 0, 0.118, 0, Math.PI / 2, 0, 0, cHard, 0.08),
    torus(0.108, 0.013, -0.106, -0.055, 0, Math.PI / 2 - 0.14, 0, 0.16, cHard, 0.14),
    torus(0.108, 0.013, 0.106, -0.055, 0, Math.PI / 2 - 0.14, 0, -0.16, cHard, 0.14),
    rBox(0.055, 0.042, 0.032, 0.008, 0, 0.115, 0.152, 0, 0, 0, cHard, 0.1)
  ], mats.alu)

  const spine = new THREE.Group()
  spine.position.set(0, 0.11, 0)
  pelvis.add(spine)

  const hutCurve = new THREE.SplineCurve([
    new THREE.Vector2(0.01, 0.0),
    new THREE.Vector2(0.158, 0.01),
    new THREE.Vector2(0.172, 0.08),
    new THREE.Vector2(0.198, 0.19),
    new THREE.Vector2(0.214, 0.31),
    new THREE.Vector2(0.198, 0.405),
    new THREE.Vector2(0.152, 0.458),
    new THREE.Vector2(0.132, 0.472),
    new THREE.Vector2(0.01, 0.474)
  ])
  const hutGeo = new THREE.LatheGeometry(hutCurve.getPoints(32), 44)
  hutGeo.scale(1.08, 1.0, 0.85)

  const shoulderBellL = new THREE.SphereGeometry(0.102, 32, 24)
  shoulderBellL.scale(1.05, 0.95, 0.96)
  shoulderBellL.translate(0.195, 0.355, 0)
  const shoulderBellR = shoulderBellL.clone()
  shoulderBellR.translate(-0.39, 0, 0)

  const plssMain = rBox(0.355, 0.51, 0.215, 0.042, 0, 0.245, -0.225, 0, 0, 0, cHard, 0.07)
  const plssTop = rBox(0.33, 0.095, 0.19, 0.034, 0, 0.495, -0.215, 0.06, 0, 0, cHard, 0.05)
  const dcuBody = rBox(0.205, 0.155, 0.088, 0.018, 0, 0.255, 0.192, -0.1, 0, 0, cHard, 0.05)
  const dcuGuard = rBox(0.215, 0.022, 0.096, 0.006, 0, 0.33, 0.198, -0.1, 0, 0, cHard, 0.05)

  const hosePtsL = [
    [-0.072, 0.215, 0.222],
    [-0.135, 0.175, 0.205],
    [-0.195, 0.145, 0.11],
    [-0.205, 0.155, -0.04],
    [-0.155, 0.175, -0.145]
  ]
  const hosePtsR = [
    [0.072, 0.215, 0.222],
    [0.135, 0.175, 0.205],
    [0.195, 0.145, 0.11],
    [0.205, 0.155, -0.04],
    [0.155, 0.175, -0.145]
  ]
  const hosePtsLow = [
    [0.035, 0.185, 0.215],
    [0.115, 0.11, 0.18],
    [0.175, 0.095, 0.04],
    [0.145, 0.115, -0.14]
  ]

  addMesh(spine, [
    prepPart(hutGeo, cHard, 0.06, null, 'cylY', 32),
    prepPart(shoulderBellL, cHard, 0.06, null, 'box', 32),
    prepPart(shoulderBellR, cHard, 0.06, null, 'box', 32),
    plssMain,
    plssTop,
    dcuBody,
    dcuGuard,
    hoseGeo(hosePtsL, 0.0155, 0.08),
    hoseGeo(hosePtsR, 0.0155, 0.08),
    ...hoseRibs(hosePtsL, 0.0155, 9),
    ...hoseRibs(hosePtsR, 0.0155, 9)
  ], mats.hard)

  addMesh(spine, [hoseGeo(hosePtsLow, 0.0105, 0.1)], mats.rubber)

  const spineAlu = [
    torus(0.144, 0.017, 0, 0.468, 0.005, Math.PI / 2 - 0.08, 0, 0, cHard, 0.04),
    torus(0.096, 0.014, -0.218, 0.355, 0, 0, Math.PI / 2, 0.28, cHard, 0.05),
    torus(0.096, 0.014, 0.218, 0.355, 0, 0, Math.PI / 2, -0.28, cHard, 0.05),
    cyl(0.021, 0.023, 0.028, 20, -0.072, 0.215, 0.228, Math.PI / 2 - 0.1, 0, 0, cHard, 0.05),
    cyl(0.021, 0.023, 0.028, 20, 0.072, 0.215, 0.228, Math.PI / 2 - 0.1, 0, 0, cHard, 0.05),
    cyl(0.015, 0.017, 0.024, 18, 0.035, 0.185, 0.224, Math.PI / 2 - 0.1, 0, 0, cHard, 0.05),
    cyl(0.016, 0.016, 0.022, 20, -0.058, 0.285, 0.236, Math.PI / 2 - 0.1, 0, 0, cHard, 0.04),
    cyl(0.013, 0.013, 0.022, 18, -0.012, 0.285, 0.236, Math.PI / 2 - 0.1, 0, 0, cHard, 0.04),
    rBox(0.014, 0.028, 0.018, 0.003, -0.072, 0.245, 0.236, -0.1, 0, 0, cHard, 0.04),
    rBox(0.014, 0.028, 0.018, 0.003, -0.044, 0.245, 0.236, -0.1, 0, 0, cHard, 0.04),
    rBox(0.28, 0.026, 0.036, 0.008, 0, 0.455, -0.332, 0, 0, 0, cHard, 0.06),
    cyl(0.007, 0.009, 0.16, 12, -0.145, 0.58, -0.26, 0, 0, 0, cHard, 0.04),
    cyl(0.028, 0.028, 0.018, 20, -0.105, 0.14, -0.335, Math.PI / 2, 0, 0, cHard, 0.08),
    cyl(0.028, 0.028, 0.018, 20, 0.105, 0.14, -0.335, Math.PI / 2, 0, 0, cHard, 0.08)
  ]
  for (let b = 0; b < 8; b++) {
    const a = (b / 8) * Math.PI * 2
    spineAlu.push(cyl(0.0045, 0.0045, 0.012, 8, Math.cos(a) * 0.144, 0.474, 0.005 + Math.sin(a) * 0.144, 0, 0, 0, cHard, 0.04))
  }
  for (let v = 0; v < 6; v++) {
    spineAlu.push(rBox(0.235, 0.011, 0.022, 0.003, 0, 0.22 + v * 0.028, -0.334, 0.28, 0, 0, cHard, 0.07))
  }
  addMesh(spine, spineAlu, mats.alu)

  addMesh(spine, [
    cyl(0.014, 0.015, 0.022, 18, -0.058, 0.285, 0.242, Math.PI / 2 - 0.1, 0, 0, cHard, 0.03)
  ], mats.knobRed)
  addMesh(spine, [
    cyl(0.012, 0.013, 0.022, 18, -0.012, 0.285, 0.242, Math.PI / 2 - 0.1, 0, 0, cHard, 0.03)
  ], mats.knobBlue)

  addMesh(spine, [
    rBox(0.295, 0.135, 0.175, 0.024, 0, 0.045, -0.222, 0, 0, 0, cHard, 0.1)
  ], mats.mli)

  addMesh(spine, [
    rBox(0.082, 0.04, 0.012, 0.004, 0.042, 0.292, 0.232, -0.1, 0, 0, cHard, 0)
  ], mats.led)

  addMesh(spine, [
    rBox(0.358, 0.046, 0.22, 0.043, 0, 0.365, -0.225, 0, 0, 0, cHard, 0.06, null, 'box', 44),
    rBox(0.11, 0.022, 0.02, 0.005, 0.085, 0.38, 0.165, -0.22, 0.22, -0.08, cHard, 0.05, null, 'box', 44)
  ], mats.stripe)

  const neck = new THREE.Group()
  neck.position.set(0, 0.468, 0.008)
  spine.add(neck)

  const head = new THREE.Group()
  head.position.set(0, 0.025, 0)
  neck.add(head)

  const shellGeo = new THREE.SphereGeometry(0.156, 40, 32, 0, Math.PI * 2, 0, Math.PI * 0.86)
  shellGeo.scale(0.96, 1.05, 1.05)
  shellGeo.translate(0, 0.128, -0.008)

  const sunShade = new THREE.SphereGeometry(0.163, 38, 22, -Math.PI * 0.56, Math.PI * 1.12, 0.05, Math.PI * 0.44)
  sunShade.rotateY(Math.PI * 0.5)
  sunShade.scale(0.96, 1.05, 1.05)
  sunShade.translate(0, 0.132, -0.004)

  addMesh(head, [
    prepPart(shellGeo, cHard, 0.03, null, 'box', 30),
    prepPart(sunShade, cHard, 0.03, null, 'box', 30),
    rBox(0.19, 0.042, 0.16, 0.016, 0, 0.282, 0.005, 0.06, 0, 0, cHard, 0.02),
    rBox(0.042, 0.058, 0.115, 0.012, 0.154, 0.145, 0.012, 0, 0, 0, cHard, 0.04),
    rBox(0.042, 0.058, 0.115, 0.012, -0.154, 0.145, 0.012, 0, 0, 0, cHard, 0.04)
  ], mats.hard)

  const innerHead = new THREE.SphereGeometry(0.125, 24, 18)
  innerHead.translate(0, 0.125, -0.01)
  addMesh(head, innerHead, mats.innerDark)

  const visorGeo = new THREE.SphereGeometry(0.149, 42, 32, -Math.PI * 0.41, Math.PI * 0.82, Math.PI * 0.2, Math.PI * 0.55)
  visorGeo.rotateY(Math.PI * 0.5)
  visorGeo.scale(0.95, 1.04, 1.06)
  visorGeo.translate(0, 0.126, 0.014)
  visorGeo.computeVertexNormals()
  addMesh(head, visorGeo, mats.visor)

  const bubbleGeo = new THREE.SphereGeometry(0.1545, 42, 32, -Math.PI * 0.44, Math.PI * 0.88, Math.PI * 0.17, Math.PI * 0.6)
  bubbleGeo.rotateY(Math.PI * 0.5)
  bubbleGeo.scale(0.955, 1.045, 1.065)
  bubbleGeo.translate(0, 0.126, 0.015)
  bubbleGeo.computeVertexNormals()
  const bubbleMesh = new THREE.Mesh(bubbleGeo, mats.bubble)
  bubbleMesh.renderOrder = 2
  head.add(bubbleMesh)

  const framePts = []
  for (let i = 0; i <= 28; i++) {
    const a = -0.95 + (i / 28) * 1.9
    const y = 0.198 - Math.cos(a) * 0.022
    const x = Math.sin(a) * 0.142
    const z = Math.cos(a) * 0.148 + 0.012
    framePts.push([x, y, z])
  }
  const lowFramePts = []
  for (let i = 0; i <= 28; i++) {
    const a = -0.95 + (i / 28) * 1.9
    const y = 0.056 + Math.cos(a) * 0.012
    const x = Math.sin(a) * 0.138
    const z = Math.cos(a) * 0.142 + 0.01
    lowFramePts.push([x, y, z])
  }

  addMesh(head, [
    hoseGeo(framePts, 0.0085, 0.03),
    hoseGeo(lowFramePts, 0.0075, 0.04),
    torus(0.138, 0.011, 0, 0.018, -0.004, Math.PI / 2, 0, 0, cHard, 0.04),
    cyl(0.022, 0.022, 0.018, 20, 0.15, 0.145, 0.02, 0, 0, Math.PI / 2, cHard, 0.04, null, 'cylX', 32),
    cyl(0.022, 0.022, 0.018, 20, -0.15, 0.145, 0.02, 0, 0, Math.PI / 2, cHard, 0.04, null, 'cylX', 32),
    cyl(0.021, 0.024, 0.056, 22, 0.162, 0.148, 0.072, Math.PI / 2, 0, 0, cHard, 0.04, null, 'cylZ', 32),
    cyl(0.021, 0.024, 0.056, 22, -0.162, 0.148, 0.072, Math.PI / 2, 0, 0, cHard, 0.04, null, 'cylZ', 32)
  ], mats.alu)

  const lampLens = addMesh(head, [
    cyl(0.017, 0.017, 0.01, 20, 0.162, 0.148, 0.102, Math.PI / 2, 0, 0, cHard, 0),
    cyl(0.017, 0.017, 0.01, 20, -0.162, 0.148, 0.102, Math.PI / 2, 0, 0, cHard, 0)
  ], mats.lamp)

  const headSpot = new THREE.SpotLight(0xfff1d6, 0, 28, 0.52, 0.6, 1.6)
  headSpot.position.set(0, 0.15, 0.12)
  headSpot.target.position.set(0, -0.35, 6.0)
  headSpot.castShadow = false
  head.add(headSpot, headSpot.target)

  function buildArm(side) {
    const seed = side > 0 ? 1.1 : 4.7
    const shoulder = new THREE.Group()
    shoulder.position.set(side * 0.225, 0.355, 0)
    spine.add(shoulder)

    addMesh(shoulder, [
      wrinkleLimb(0.082, 0.072, 0.22, 7, -0.015, seed, 0.08, { y0: -0.02, y1: -0.25, amt: 0.08 }),
      ...wrinkleBandStack(0.08, 0.011, 3, 0.019, -0.02, seed + 0.5, cFabric, 0.07),
      ...wrinkleBandStack(0.068, 0.012, 5, 0.017, -0.215, seed + 1.3, cFabric, 0.14)
    ], mats.fabric)

    addMesh(shoulder, [
      cyl(0.081, 0.079, 0.052, 32, 0, -0.115, 0, 0, 0, 0, cFabric, 0.08, null, 'cylY', 46)
    ], mats.stripe)

    addMesh(shoulder, [
      torus(0.072, 0.01, 0, -0.205, 0, Math.PI / 2, 0, 0, cHard, 0.1)
    ], mats.alu)

    const elbow = new THREE.Group()
    elbow.position.set(0, -0.27, 0)
    shoulder.add(elbow)

    const forearmGrad = { y0: -0.02, y1: -0.32, amt: 0.44, front: 0.16, hotspotY: -0.29, hotspotR: 0.07, hotspotAmt: 0.22 }
    const gauntlet = rBox(0.082, 0.065, 0.092, 0.02, 0, -0.235, 0.006, 0, 0, 0, cFabric, 0.34, forearmGrad, 'cylY', 46)
    const palm = rBox(0.076, 0.062, 0.086, 0.022, 0, -0.278, 0.012, 0.08, 0, 0, cFabric, 0.48, forearmGrad, 'cylY', 46)

    addMesh(elbow, [
      wrinkleLimb(0.07, 0.058, 0.195, 7, -0.015, seed + 2.2, 0.14, forearmGrad),
      ...wrinkleBandStack(0.058, 0.009, 3, 0.015, -0.195, seed + 3.1, cFabric, 0.28, forearmGrad),
      gauntlet,
      palm
    ], mats.fabric)

    addMesh(elbow, [
      torus(0.068, 0.01, 0, -0.015, 0, Math.PI / 2, 0, 0, cHard, 0.12),
      torus(0.058, 0.011, 0, -0.208, 0, Math.PI / 2, 0, 0, cHard, 0.24),
      rBox(0.052, 0.062, 0.016, 0.005, side * 0.058, -0.125, 0.018, 0, 0, 0, cHard, 0.14)
    ], mats.alu)

    addMesh(elbow, [
      rBox(0.042, 0.05, 0.006, 0.002, side * 0.064, -0.125, 0.018, 0, 0, 0, cHard, 0.05)
    ], mats.visor)

    const gloveGrad = { y0: -0.24, y1: -0.36, amt: 0.38, front: 0.22 }
    const gloveGrip = [
      rBox(0.068, 0.048, 0.018, 0.006, 0, -0.28, 0.05, 0.08, 0, 0, cHard, 0.52, gloveGrad),
      cap(0.014, 0.038, side * -0.032, -0.282, 0.048, 0.52, 0, side * -0.34, cHard, 0.54, gloveGrad)
    ]
    for (let f = 0; f < 4; f++) {
      const fx = -0.0255 + f * 0.017
      const len = f === 1 || f === 2 ? 0.036 : 0.031
      gloveGrip.push(cap(0.0115, len, fx, -0.318, 0.018, 0.22, 0, 0, cHard, 0.58, gloveGrad))
      gloveGrip.push(cap(0.0105, 0.022, fx, -0.346, 0.03, 0.48, 0, 0, cHard, 0.66, gloveGrad))
    }
    addMesh(elbow, gloveGrip, mats.rubber)

    return { shoulder, elbow }
  }

  function buildLeg(side) {
    const seed = side > 0 ? 2.3 : 6.9
    const hip = new THREE.Group()
    hip.position.set(side * 0.105, -0.05, 0)
    pelvis.add(hip)

    const thighGrad = { y0: -0.04, y1: -0.43, amt: 0.44, front: 0.26, hotspotY: -0.38, hotspotR: 0.085, hotspotAmt: 0.34 }
    addMesh(hip, [
      wrinkleLimb(0.108, 0.094, 0.32, 9, -0.02, seed, 0.14, thighGrad),
      ...wrinkleBandStack(0.104, 0.012, 3, 0.022, -0.03, seed + 0.4, cFabric, 0.14),
      ...wrinkleBandStack(0.088, 0.0135, 5, 0.019, -0.335, seed + 1.7, cFabric, 0.44, thighGrad)
    ], mats.fabric)

    addMesh(hip, [
      cyl(0.106, 0.101, 0.064, 34, 0, -0.185, 0, 0, 0, 0, cFabric, 0.22, null, 'cylY', 46)
    ], mats.stripe)

    addMesh(hip, [
      torus(0.094, 0.011, 0, -0.325, 0, Math.PI / 2, 0, 0, cHard, 0.36)
    ], mats.alu)

    addMesh(hip, [
      rBox(0.096, 0.092, 0.032, 0.012, 0, -0.375, 0.078, -0.06, 0, 0, cHard, 0.66, thighGrad)
    ], mats.rubber)

    const knee = new THREE.Group()
    knee.position.set(0, -0.41, 0)
    hip.add(knee)

    const shinGrad = { y0: 0.0, y1: -0.4, amt: 0.52, front: 0.2, hotspotY: -0.02, hotspotR: 0.08, hotspotAmt: 0.28 }
    addMesh(knee, [
      wrinkleLimb(0.092, 0.08, 0.35, 9, -0.02, seed + 3.3, 0.32, shinGrad),
      ...wrinkleBandStack(0.082, 0.011, 3, 0.018, -0.345, seed + 4.1, cFabric, 0.62, shinGrad)
    ], mats.fabric)

    addMesh(knee, [
      torus(0.09, 0.011, 0, -0.018, 0, Math.PI / 2, 0, 0, cHard, 0.46),
      torus(0.079, 0.012, 0, -0.375, 0, Math.PI / 2, 0, 0, cHard, 0.62)
    ], mats.alu)

    const ankle = new THREE.Group()
    ankle.position.set(0, -0.4, 0)
    knee.add(ankle)

    const bootGrad = { y0: 0.0, y1: -0.14, amt: 0.28, front: 0.18 }
    const bootUpper = rBox(0.122, 0.095, 0.215, 0.032, 0, -0.052, 0.035, 0, 0, 0, cFabric, 0.72, bootGrad, 'box', 46)
    const bootTongue = cap(0.052, 0.065, 0, -0.058, 0.125, 0, 0, Math.PI / 2, cFabric, 0.76, bootGrad, 'cylX', 46)
    const bootCollar = torus(0.074, 0.016, 0, -0.008, 0.005, Math.PI / 2, 0, 0, cFabric, 0.64, bootGrad, 'cylY', 46)
    addMesh(ankle, [bootUpper, bootTongue, bootCollar], mats.fabric)

    addMesh(ankle, [
      rBox(0.128, 0.02, 0.09, 0.006, 0, -0.042, 0.055, 0.18, 0, 0, cHard, 0.64),
      rBox(0.028, 0.024, 0.022, 0.004, side * 0.064, -0.042, 0.055, 0.18, 0, 0, cHard, 0.62)
    ], mats.alu)

    const soleParts = [
      rBox(0.132, 0.038, 0.258, 0.014, 0, -0.106, 0.045, 0, 0, 0, cHard, 0.82),
      rBox(0.128, 0.048, 0.075, 0.024, 0, -0.082, 0.145, 0.08, 0, 0, cHard, 0.84),
      rBox(0.128, 0.05, 0.07, 0.018, 0, -0.082, -0.052, 0, 0, 0, cHard, 0.8)
    ]
    for (let tr = 0; tr < 7; tr++) {
      const tz = -0.068 + tr * 0.036
      if (tr === 2) continue
      soleParts.push(rBox(0.134, 0.018, 0.02, 0.004, 0, -0.132, tz, 0, 0, 0, cHard, 0.9))
    }
    addMesh(ankle, soleParts, mats.rubber)

    const heelMarker = new THREE.Object3D()
    heelMarker.position.set(0, -0.141, -0.055)
    const toeMarker = new THREE.Object3D()
    toeMarker.position.set(0, -0.141, 0.145)
    ankle.add(heelMarker, toeMarker)

    return { hip, knee, ankle, heelMarker, toeMarker }
  }

  const armL = buildArm(1)
  const armR = buildArm(-1)
  const legL = buildLeg(1)
  const legR = buildLeg(-1)

  const poseA = clonePose(ZERO_POSE)
  const poseB = clonePose(ZERO_POSE)
  const poseFinal = clonePose(ZERO_POSE)
  const vHeelL = new THREE.Vector3()
  const vToeL = new THREE.Vector3()
  const vHeelR = new THREE.Vector3()
  const vToeR = new THREE.Vector3()
  const baseWhite = new THREE.Color(0xffffff)
  const baseSheen = new THREE.Color(0xfff5e4)
  const baseStripeColor = mats.stripe.color.clone()
  const baseAluColor = mats.alu.color.clone()
  let anisoApplied = false

  const applyRot = (obj, arr) => obj.rotation.set(arr[0], arr[1], arr[2])

  function update(ctx, state) {
    if (!state || !state.visible) {
      group.visible = false
      return
    }
    group.visible = true

    if (!anisoApplied && ctx && ctx.renderer && sharedWeaveMap) {
      const maxA = ctx.renderer.capabilities.getMaxAnisotropy()
      sharedWeaveMap.anisotropy = Math.min(8, maxA)
      if (sharedCompositeMap) sharedCompositeMap.anisotropy = Math.min(4, maxA)
      anisoApplied = true
    }

    const isLow = ctx && ctx.quality === 'low'
    const nScale = isLow ? 0.35 : 0.58
    mats.fabric.normalScale.set(nScale, nScale)
    mats.stripe.normalScale.set(nScale * 0.86, nScale * 0.86)

    const x = state.x || 0
    const z = state.z || 0
    const groundY = heightAt(x, z)
    const buried = THREE.MathUtils.clamp(state.buried || 0, 0, 1)

    group.position.set(x, groundY - buried * 1.4, z)
    group.rotation.set(0, state.heading || 0, 0)

    const poseName = state.pose || 'stand'
    const phase = state.phase || 0
    computePose(poseName, phase, poseB)

    let active = poseB
    if (state.blendFrom && state.blend !== undefined && state.blend < 1) {
      computePose(state.blendFrom, phase, poseA)
      active = blendPoses(poseA, poseB, THREE.MathUtils.clamp(state.blend, 0, 1), poseFinal)
    } else if (state.blendFrom && state.blend === undefined && phase >= 0 && phase < 0.4) {
      computePose(state.blendFrom, phase, poseA)
      active = blendPoses(poseA, poseB, phase / 0.4, poseFinal)
    }

    pelvis.position.set(active.pelvisPos[0], active.pelvisPos[1], active.pelvisPos[2])
    applyRot(pelvis, active.pelvisRot)
    applyRot(spine, active.spine)
    applyRot(neck, active.neck)
    applyRot(head, active.head)
    applyRot(armL.shoulder, active.shoulderL)
    applyRot(armR.shoulder, active.shoulderR)
    applyRot(armL.elbow, active.elbowL)
    applyRot(armR.elbow, active.elbowR)
    applyRot(legL.hip, active.hipL)
    applyRot(legR.hip, active.hipR)
    applyRot(legL.knee, active.kneeL)
    applyRot(legR.knee, active.kneeR)
    applyRot(legL.ankle, active.ankleL)
    applyRot(legR.ankle, active.ankleR)

    rig.position.y = 0
    group.updateMatrixWorld(true)
    vHeelL.setFromMatrixPosition(legL.heelMarker.matrixWorld)
    vToeL.setFromMatrixPosition(legL.toeMarker.matrixWorld)
    vHeelR.setFromMatrixPosition(legR.heelMarker.matrixWorld)
    vToeR.setFromMatrixPosition(legR.toeMarker.matrixWorld)

    const minFootLocalY = Math.min(vHeelL.y, vToeL.y, vHeelR.y, vToeR.y) - group.position.y
    if (active.groundLock > 0) {
      rig.position.y = -minFootLocalY * active.groundLock
    } else if (minFootLocalY < -0.015) {
      rig.position.y = -minFootLocalY
    }

    const stormDust = ctx && ctx.env ? (ctx.env.storm || 0) * 0.25 : 0
    const dustAmt = THREE.MathUtils.clamp(buried * 0.85 + stormDust, 0, 0.9)
    mats.hard.color.copy(baseWhite).lerp(cDust, dustAmt * 0.78)
    mats.fabric.color.copy(baseWhite).lerp(cDust, dustAmt)
    mats.fabric.sheenColor.copy(baseSheen).lerp(cDust, dustAmt * 0.65)
    mats.stripe.color.copy(baseStripeColor).lerp(cDust, dustAmt * 0.72)
    mats.alu.color.copy(baseAluColor).lerp(cDust, dustAmt * 0.5)
    mats.hard.roughness = 0.34 + dustAmt * 0.44
    mats.hard.clearcoat = 0.42 * (1 - dustAmt * 0.75)
    mats.fabric.roughness = Math.min(0.98, 0.84 + dustAmt * 0.14)

    const lampVal = THREE.MathUtils.clamp(state.lamp || 0, 0, 1)
    mats.lamp.emissiveIntensity = lampVal * 6.0
    headSpot.visible = lampVal > 0.01
    headSpot.intensity = lampVal * 28
    lampLens.visible = true
  }

  return { group, update }
}
