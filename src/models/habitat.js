import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { HAB } from '../places.js'
import { heightAt } from '../world/terrain.js'

function hash2(x, y) {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453
  return s - Math.floor(s)
}

function createTextures() {
  const foilCanvas = document.createElement('canvas')
  foilCanvas.width = 128
  foilCanvas.height = 128
  const fCtx = foilCanvas.getContext('2d')
  for (let y = 0; y < 128; y++) {
    for (let x = 0; x < 128; x++) {
      const w1 = Math.sin(x * 0.42 + y * 0.31 + Math.sin(x * 0.17 - y * 0.23) * 2.2)
      const w2 = Math.cos(x * 0.29 - y * 0.51 + Math.cos(y * 0.19) * 1.8)
      const crinkle = Math.abs(w1 * 0.6 + w2 * 0.4)
      const v = Math.floor(95 + 150 * crinkle)
      fCtx.fillStyle = `rgb(${v},${v},${v})`
      fCtx.fillRect(x, y, 1, 1)
    }
  }
  const foilTex = new THREE.CanvasTexture(foilCanvas)
  foilTex.wrapS = foilTex.wrapT = THREE.RepeatWrapping
  foilTex.repeat.set(4, 4)

  const quiltCanvas = document.createElement('canvas')
  quiltCanvas.width = 256
  quiltCanvas.height = 256
  const qCtx = quiltCanvas.getContext('2d')
  const cells = 4
  const step = 256 / cells
  for (let y = 0; y < 256; y++) {
    for (let x = 0; x < 256; x++) {
      const u = ((x % step) / step) * 2 - 1
      const v = ((y % step) / step) * 2 - 1
      const pillow = Math.max(0, 1 - (u * u * 0.85 + v * v * 0.85))
      const seam = Math.min(Math.abs(1 - Math.abs(u)), Math.abs(1 - Math.abs(v)))
      const stitch = seam < 0.06 ? 0.25 : 1.0
      const wrinkle = 0.88 + 0.12 * Math.sin(x * 0.35 + y * 0.22) * Math.cos(x * 0.18 - y * 0.41)
      const val = Math.floor(255 * Math.pow(pillow, 0.45) * stitch * wrinkle)
      qCtx.fillStyle = `rgb(${val},${val},${val})`
      qCtx.fillRect(x, y, 1, 1)
    }
  }
  const quiltBump = new THREE.CanvasTexture(quiltCanvas)
  quiltBump.wrapS = quiltBump.wrapT = THREE.RepeatWrapping
  quiltBump.repeat.set(3, 2)

  const cellCanvas = document.createElement('canvas')
  cellCanvas.width = 256
  cellCanvas.height = 256
  const cCtx = cellCanvas.getContext('2d')
  cCtx.fillStyle = '#0e1726'
  cCtx.fillRect(0, 0, 256, 256)
  for (let gy = 0; gy < 8; gy++) {
    for (let gx = 0; gx < 8; gx++) {
      const shade = 16 + Math.floor(hash2(gx, gy) * 10)
      cCtx.fillStyle = `rgb(${shade},${shade + 10},${shade + 26})`
      cCtx.fillRect(gx * 32 + 2, gy * 32 + 2, 28, 28)
      cCtx.fillStyle = '#556e8f'
      cCtx.fillRect(gx * 32 + 9, gy * 32 + 2, 1, 28)
      cCtx.fillRect(gx * 32 + 22, gy * 32 + 2, 1, 28)
    }
  }
  cCtx.strokeStyle = '#2d4261'
  cCtx.lineWidth = 2
  for (let i = 0; i <= 256; i += 32) {
    cCtx.beginPath()
    cCtx.moveTo(i, 0)
    cCtx.lineTo(i, 256)
    cCtx.stroke()
    cCtx.beginPath()
    cCtx.moveTo(0, i)
    cCtx.lineTo(256, i)
    cCtx.stroke()
  }
  const cellTex = new THREE.CanvasTexture(cellCanvas)
  cellTex.wrapS = cellTex.wrapT = THREE.RepeatWrapping
  cellTex.colorSpace = THREE.SRGBColorSpace

  const bagCanvas = document.createElement('canvas')
  bagCanvas.width = 128
  bagCanvas.height = 128
  const bCtx = bagCanvas.getContext('2d')
  for (let y = 0; y < 128; y++) {
    for (let x = 0; x < 128; x++) {
      const weave = ((x + y) % 4 < 2 ? 12 : -12) + ((x - y + 128) % 4 < 2 ? 8 : -8)
      const grain = Math.floor((hash2(x, y) - 0.5) * 34)
      const v = Math.max(0, Math.min(255, 138 + weave + grain))
      bCtx.fillStyle = `rgb(${v},${v},${v})`
      bCtx.fillRect(x, y, 1, 1)
    }
  }
  const bagBump = new THREE.CanvasTexture(bagCanvas)
  bagBump.wrapS = bagBump.wrapT = THREE.RepeatWrapping
  bagBump.repeat.set(3, 3)

  return { foilTex, quiltBump, cellTex, bagBump }
}

function createMaterials() {
  const { foilTex, quiltBump, cellTex, bagBump } = createTextures()
  return {
    shell: new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.66,
      metalness: 0.06,
      vertexColors: true
    }),
    mliWhite: new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.52,
      metalness: 0.08,
      bumpMap: quiltBump,
      bumpScale: 0.045,
      vertexColors: true
    }),
    alu: new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.36,
      metalness: 0.88,
      vertexColors: true
    }),
    darkMetal: new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.54,
      metalness: 0.78,
      vertexColors: true
    }),
    gold: new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.28,
      metalness: 0.94,
      bumpMap: foilTex,
      bumpScale: 0.03,
      vertexColors: true
    }),
    dishInner: new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.34,
      metalness: 0.32,
      side: THREE.DoubleSide,
      vertexColors: true
    }),
    solar: new THREE.MeshPhysicalMaterial({
      color: 0x101826,
      map: cellTex,
      roughness: 0.16,
      metalness: 0.18,
      clearcoat: 1.0,
      clearcoatRoughness: 0.1
    }),
    rubber: new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.88,
      metalness: 0.04,
      vertexColors: true
    }),
    orange: new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.48,
      metalness: 0.12,
      vertexColors: true
    }),
    regolith: new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.96,
      metalness: 0.0,
      bumpMap: bagBump,
      bumpScale: 0.035,
      vertexColors: true
    }),
    sandbag: new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.9,
      metalness: 0.02,
      bumpMap: bagBump,
      bumpScale: 0.025,
      vertexColors: true
    }),
    plant: new THREE.MeshStandardMaterial({ color: 0x3b6629, roughness: 0.78, metalness: 0.0 }),
    soil: new THREE.MeshStandardMaterial({ color: 0x342218, roughness: 0.96, metalness: 0.0 }),
    windowWarm: new THREE.MeshStandardMaterial({
      color: 0xffd7a3,
      emissive: 0xff9d42,
      emissiveIntensity: 2.4,
      roughness: 0.18,
      metalness: 0.05
    }),
    beacon: new THREE.MeshStandardMaterial({
      color: 0xff3b1f,
      emissive: 0xff2608,
      emissiveIntensity: 0,
      roughness: 0.24
    }),
    domeGlass: new THREE.MeshPhysicalMaterial({
      color: 0xd8e0e8,
      transparent: true,
      opacity: 0.38,
      roughness: 0.2,
      metalness: 0.05,
      clearcoat: 0.85,
      emissive: new THREE.Color(0xff9429),
      emissiveIntensity: 0,
      depthWrite: false,
      side: THREE.DoubleSide
    })
  }
}

function prepGeo(geo, matrix) {
  const g = geo.index ? geo.toNonIndexed() : geo.clone()
  if (matrix) g.applyMatrix4(matrix)
  g.deleteAttribute('uv2')
  if (!g.attributes.normal) g.computeVertexNormals()
  if (!g.attributes.uv) {
    const count = g.attributes.position.count
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2))
  }
  return g
}

function paintDustColors(geo, baseHex, dustHex = 0xc5926b, strength = 1.0, groundFade = 2.6) {
  const pos = geo.attributes.position
  const norm = geo.attributes.normal
  const colors = new Float32Array(pos.count * 3)
  const base = new THREE.Color(baseHex)
  const dust = new THREE.Color(dustHex)
  const crevice = new THREE.Color(baseHex).multiplyScalar(0.72)
  const tmp = new THREE.Color()
  for (let i = 0; i < pos.count; i++) {
    const px = pos.getX(i)
    const py = pos.getY(i)
    const pz = pos.getZ(i)
    const ny = norm.getY(i)
    const nVar = 0.85 + 0.3 * hash2(Math.round(px * 7), Math.round(pz * 7))
    const up = Math.pow(Math.max(0, ny), 1.35) * 0.58 * strength * nVar
    const low = groundFade > 0 ? Math.pow(Math.max(0, 1 - Math.max(0, py) / groundFade), 1.5) * 0.52 * strength : 0
    const under = Math.max(0, -ny) * 0.35
    tmp.copy(base).lerp(crevice, under)
    const f = Math.min(0.94, up + low)
    tmp.lerp(dust, f)
    colors[i * 3] = tmp.r
    colors[i * 3 + 1] = tmp.g
    colors[i * 3 + 2] = tmp.b
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3))
  return geo
}

function addPart(bucket, geo, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
  const m = new THREE.Matrix4()
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz))
  m.compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(sx, sy, sz))
  bucket.push(prepGeo(geo, m))
}

function addAligned(bucket, geo, pos, normal, upHint, sx = 1, sy = 1, sz = 1) {
  const zAxis = normal.clone().normalize()
  const xAxis = new THREE.Vector3().crossVectors(upHint, zAxis)
  if (xAxis.lengthSq() < 1e-5) xAxis.set(1, 0, 0)
  xAxis.normalize()
  const yAxis = new THREE.Vector3().crossVectors(zAxis, xAxis).normalize()
  const rot = new THREE.Matrix4().makeBasis(xAxis, yAxis, zAxis)
  const q = new THREE.Quaternion().setFromRotationMatrix(rot)
  const m = new THREE.Matrix4().compose(pos, q, new THREE.Vector3(sx, sy, sz))
  bucket.push(prepGeo(geo, m))
}

function addStrut(bucket, p1, p2, r, radialSegs = 6) {
  const dir = new THREE.Vector3().subVectors(p2, p1)
  const len = dir.length()
  if (len < 1e-4) return
  const mid = new THREE.Vector3().addVectors(p1, p2).multiplyScalar(0.5)
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize())
  const m = new THREE.Matrix4().compose(mid, q, new THREE.Vector3(1, 1, 1))
  bucket.push(prepGeo(new THREE.CylinderGeometry(r, r, len, radialSegs), m))
}

function makePillowGeo(w, h, depth = 0.055, segs = 6) {
  const g = new THREE.PlaneGeometry(w, h, segs, segs)
  const pos = g.attributes.position
  for (let i = 0; i < pos.count; i++) {
    const u = pos.getX(i) / (w * 0.5)
    const v = pos.getY(i) / (h * 0.5)
    const puff = Math.cos(u * Math.PI * 0.5) * Math.cos(v * Math.PI * 0.5)
    const crinkle = 0.008 * Math.sin(u * 5.1 + v * 3.7)
    pos.setZ(i, Math.max(0, puff) * depth + crinkle)
  }
  g.computeVertexNormals()
  return g
}

function makeDeformedMound(radius, height, rSegs = 28, hSegs = 10, openAngle = 0, openHalf = 0.42) {
  const g = new THREE.CylinderGeometry(radius * 0.54, radius, height, rSegs, hSegs, false)
  const pos = g.attributes.position
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i)
    let y = pos.getY(i) + height * 0.5
    let z = pos.getZ(i)
    const ang = Math.atan2(x, z)
    const r = Math.hypot(x, z)
    const hNorm = Math.max(0, Math.min(1, y / height))
    const lump = 1 + 0.09 * Math.sin(ang * 5 + hNorm * 3.1) + 0.05 * Math.cos(ang * 11 - hNorm * 4.2)
    let dAng = Math.abs(Math.atan2(Math.sin(ang - openAngle), Math.cos(ang - openAngle)))
    const gate = openHalf > 0 ? Math.min(1, Math.max(0, (dAng - openHalf * 0.68) / (openHalf * 0.55))) : 1
    y = y * (0.25 + 0.75 * gate) * (1 - 0.18 * Math.pow(hNorm, 2)) - 0.18
    if (r > 0.01) {
      x *= lump
      z *= lump
    }
    pos.setXYZ(i, x, y, z)
  }
  g.computeVertexNormals()
  return g
}

function buildMerged(geos, mat, baseHex = null, dustHex = 0xc5926b, strength = 1.0, groundFade = 2.6) {
  if (!geos.length) return null
  const merged = mergeGeometries(geos, false)
  if (baseHex !== null) paintDustColors(merged, baseHex, dustHex, strength, groundFade)
  const mesh = new THREE.Mesh(merged, mat)
  mesh.castShadow = true
  mesh.receiveShadow = true
  return mesh
}

function addHandrailPath(bucket, pts, height = 0.22, r = 0.022) {
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i]
    const top = p.clone().add(new THREE.Vector3(0, height, 0))
    addStrut(bucket, p, top, r * 0.9)
    if (i > 0) {
      const prevTop = pts[i - 1].clone().add(new THREE.Vector3(0, height, 0))
      addStrut(bucket, prevTop, top, r)
    }
  }
}

function addGroundAnchor(bMetal, bOrange, bCable, ax, ay, az, tx, ty, tz) {
  const dx = tx - ax
  const dz = tz - az
  const yaw = Math.atan2(dx, dz)
  addPart(bMetal, new THREE.CylinderGeometry(0.14, 0.18, 0.08, 8), ax, ay + 0.04, az)
  addPart(bMetal, new THREE.CylinderGeometry(0.035, 0.02, 0.42, 6), ax, ay + 0.16, az, -0.35, yaw, 0)
  addPart(bOrange, new THREE.TorusGeometry(0.06, 0.016, 6, 12), ax, ay + 0.24, az, 0, yaw, 0)
  addStrut(bCable, new THREE.Vector3(ax, ay + 0.22, az), new THREE.Vector3(tx, ty, tz), 0.012, 5)
}

export function createHabitat() {
  const group = new THREE.Group()
  const gy0 = heightAt(HAB.x, HAB.z)
  group.position.set(HAB.x, gy0, HAB.z)
  const localY = (lx, lz) => heightAt(HAB.x + lx, HAB.z + lz) - gy0

  const mats = createMaterials()
  const bShell = []
  const bMli = []
  const bAlu = []
  const bDark = []
  const bGold = []
  const bRubber = []
  const bOrange = []
  const bRegolith = []
  const bSandbag = []
  const bWindow = []

  const habR = 9.4
  const habWallH = 1.65
  const habDomeH = 3.25
  const pillowGeo = makePillowGeo(1.22, 0.72, 0.055, 5)
  const sandbagGeo = new THREE.SphereGeometry(0.46, 9, 7)
  const boltGeo = new THREE.CylinderGeometry(0.032, 0.032, 0.05, 6)

  const profilePts = [
    new THREE.Vector2(habR + 0.15, -0.55),
    new THREE.Vector2(habR + 0.06, 0.15),
    new THREE.Vector2(habR, habWallH)
  ]
  for (let i = 1; i <= 22; i++) {
    const u = i / 22
    const ang = u * Math.PI * 0.5
    const r = Math.cos(ang) * habR
    const y = habWallH + Math.sin(ang) * (habDomeH - habWallH)
    const seamPinch = 1 - 0.012 * Math.pow(Math.sin(u * Math.PI * 4), 2)
    profilePts.push(new THREE.Vector2(r * seamPinch, y))
  }
  addPart(bShell, new THREE.LatheGeometry(profilePts, 56), 0, 0, 0)

  addPart(bDark, new THREE.CylinderGeometry(habR + 0.18, habR + 0.34, 0.65, 48), 0, 0.32, 0)
  addPart(bAlu, new THREE.TorusGeometry(habR + 0.03, 0.075, 8, 56), 0, habWallH, 0, Math.PI * 0.5, 0, 0)
  addPart(bAlu, new THREE.TorusGeometry(habR * 0.68, 0.055, 8, 48), 0, habWallH + (habDomeH - habWallH) * 0.73, 0, Math.PI * 0.5, 0, 0)

  const cupolaY = habDomeH - 0.06
  addPart(bDark, new THREE.CylinderGeometry(2.35, 2.55, 0.34, 28), 0, cupolaY, 0)
  addPart(bGold, new THREE.CylinderGeometry(1.92, 2.05, 0.24, 24), 0, cupolaY + 0.26, 0)
  addPart(bAlu, new THREE.TorusGeometry(2.02, 0.055, 8, 28), 0, cupolaY + 0.36, 0, Math.PI * 0.5, 0, 0)
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2
    addPart(bAlu, boltGeo, Math.sin(a) * 2.22, cupolaY + 0.19, Math.cos(a) * 2.22)
  }

  const mliRows = [
    { u: 0.16, count: 38, w: 1.38, h: 0.66 },
    { u: 0.36, count: 32, w: 1.34, h: 0.64 },
    { u: 0.56, count: 24, w: 1.3, h: 0.62 },
    { u: 0.75, count: 16, w: 1.22, h: 0.56 }
  ]
  for (const row of mliRows) {
    const ang = row.u * Math.PI * 0.5
    const r = Math.cos(ang) * habR
    const y = habWallH + Math.sin(ang) * (habDomeH - habWallH)
    const nY = (Math.sin(ang) / (habDomeH - habWallH))
    const nR = (Math.cos(ang) / habR)
    for (let i = 0; i < row.count; i++) {
      const az = (i / row.count) * Math.PI * 2 + row.u * 0.3
      if (row.u < 0.26 && az > 0.32 && az < 1.24) continue
      if (row.u < 0.26 && (az < 0.22 || az > Math.PI * 2 - 0.22)) continue
      const pos = new THREE.Vector3(Math.sin(az) * (r + 0.015), y + 0.015, Math.cos(az) * (r + 0.015))
      const normal = new THREE.Vector3(Math.sin(az) * nR, nY, Math.cos(az) * nR).normalize()
      const bucket = (i + Math.round(row.u * 10)) % 9 === 0 ? bGold : bMli
      addAligned(bucket, pillowGeo, pos, normal, new THREE.Vector3(0, 1, 0), row.w / 1.22, row.h / 0.72, 1)
    }
  }

  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2
    if (Math.abs(Math.sin(a)) < 0.22 && Math.cos(a) > 0.85) continue
    if (a > 0.36 && a < 1.18) continue
    const ribPts = []
    for (let j = 0; j <= 8; j++) {
      const u = (j / 8) * Math.PI * 0.42
      const r = Math.cos(u) * (habR + 0.05)
      const y = habWallH + Math.sin(u) * (habDomeH - habWallH)
      ribPts.push(new THREE.Vector3(Math.sin(a) * r, y, Math.cos(a) * r))
    }
    addPart(bAlu, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(ribPts), 12, 0.042, 6, false))
  }

  const winCount = 7
  for (let i = 0; i < winCount; i++) {
    const a = 0.42 + (i / (winCount - 1)) * 0.72
    const wx = Math.sin(a) * (habR + 0.04)
    const wz = Math.cos(a) * (habR + 0.04)
    const wy = 1.62
    addPart(bDark, new THREE.BoxGeometry(0.76, 0.36, 0.18), wx, wy, wz, 0, a, 0)
    addPart(bAlu, new THREE.BoxGeometry(0.7, 0.3, 0.21), wx, wy, wz, 0, a, 0)
    addPart(bWindow, new THREE.BoxGeometry(0.58, 0.19, 0.23), wx, wy, wz, 0, a, 0)
  }
  const browPts = []
  for (let i = 0; i <= 10; i++) {
    const a = 0.37 + (i / 10) * 0.82
    browPts.push(new THREE.Vector3(Math.sin(a) * (habR + 0.22), 1.88, Math.cos(a) * (habR + 0.22)))
  }
  addPart(bAlu, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(browPts), 12, 0.045, 6, false))

  const railArcPts = []
  for (let i = 0; i <= 12; i++) {
    const a = -0.55 + (i / 12) * 1.9
    if (Math.abs(a) < 0.25) continue
    railArcPts.push(new THREE.Vector3(Math.sin(a) * (habR - 0.55), habWallH + 0.34, Math.cos(a) * (habR - 0.55)))
  }
  addHandrailPath(bOrange, railArcPts.slice(0, 5), 0.2, 0.02)
  addHandrailPath(bOrange, railArcPts.slice(5), 0.2, 0.02)
  for (let r = 0; r < 5; r++) {
    const ly = 1.35 + r * 0.34
    const lr = habR + 0.14 - Math.max(0, r - 1) * 0.12
    const la = -0.34
    addStrut(
      bOrange,
      new THREE.Vector3(Math.sin(la - 0.03) * lr, ly, Math.cos(la - 0.03) * lr),
      new THREE.Vector3(Math.sin(la + 0.03) * lr, ly, Math.cos(la + 0.03) * lr),
      0.018
    )
  }

  for (let i = 0; i < 4; i++) {
    const a = 2.15 + i * 0.42
    const rx = Math.sin(a) * (habR - 1.15)
    const rz = Math.cos(a) * (habR - 1.15)
    addPart(bDark, new THREE.BoxGeometry(0.1, 0.95, 1.85), rx, 2.55, rz, 0, a, -0.45)
    addPart(bAlu, new THREE.BoxGeometry(0.05, 0.86, 1.76), rx, 2.57, rz, 0, a, -0.45)
  }

  const ventX = -3.4
  const ventZ = -5.6
  addPart(bDark, new THREE.CylinderGeometry(0.42, 0.52, 0.5, 14), ventX, 2.65, ventZ)
  addPart(bAlu, new THREE.CylinderGeometry(0.18, 0.2, 2.35, 14), ventX, 3.95, ventZ)
  addPart(bAlu, new THREE.CylinderGeometry(0.09, 0.09, 2.05, 10), ventX + 0.3, 3.72, ventZ + 0.12)
  for (let k = 0; k < 4; k++) {
    addPart(bDark, new THREE.CylinderGeometry(0.28, 0.34, 0.09, 14), ventX, 4.55 + k * 0.16, ventZ)
  }
  addPart(bOrange, new THREE.CylinderGeometry(0.21, 0.21, 0.14, 14), ventX, 3.35, ventZ)
  for (let g = 0; g < 3; g++) {
    const ga = (g / 3) * Math.PI * 2 + 0.5
    addStrut(
      bAlu,
      new THREE.Vector3(ventX, 4.75, ventZ),
      new THREE.Vector3(ventX + Math.cos(ga) * 1.65, 2.55, ventZ + Math.sin(ga) * 1.65),
      0.012
    )
  }

  const moundGeo = makeDeformedMound(habR + 3.1, 1.72, 44, 8, 0, 0.44)
  addPart(bRegolith, moundGeo, 0, 0, 0)

  for (let tier = 0; tier < 3; tier++) {
    const count = 46 - tier * 4
    const rr = habR + 1.55 - tier * 0.48
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + tier * 0.07
      if (Math.cos(a) > 0.78 && Math.abs(Math.sin(a)) < 0.56) continue
      if (tier === 2 && a > 0.36 && a < 1.2) continue
      const jitter = (hash2(i, tier) - 0.5) * 0.22
      const bx = Math.sin(a) * (rr + jitter)
      const bz = Math.cos(a) * (rr + jitter)
      const by = localY(bx, bz) + 0.2 + tier * 0.36 + (hash2(tier, i) - 0.5) * 0.06
      const bagBucket = hash2(i * 3, tier + 5) > 0.58 ? bRegolith : bSandbag
      addPart(
        bagBucket,
        sandbagGeo,
        bx,
        by,
        bz,
        (hash2(i, 9) - 0.5) * 0.18,
        a + Math.PI * 0.5 + (hash2(i, 4) - 0.5) * 0.25,
        (hash2(i, 2) - 0.5) * 0.16,
        1.32,
        0.46,
        0.78
      )
    }
  }

  for (let i = 0; i < 10; i++) {
    const a = 0.55 + (i / 10) * (Math.PI * 2 - 1.1)
    const ax = Math.sin(a) * (habR + 3.25)
    const az = Math.cos(a) * (habR + 3.25)
    const ay = localY(ax, az)
    const tx = Math.sin(a) * (habR + 0.08)
    const tz = Math.cos(a) * (habR + 0.08)
    addGroundAnchor(bDark, bOrange, bAlu, ax, ay, az, tx, habWallH + 0.02, tz)
  }

  const airlockZ = 10.6
  addPart(bShell, new THREE.CylinderGeometry(1.88, 1.88, 4.6, 28), 0, 1.62, airlockZ, Math.PI * 0.5, 0, 0)
  addPart(bGold, new THREE.CylinderGeometry(1.94, 1.94, 1.35, 28), 0, 1.62, airlockZ - 1.25, Math.PI * 0.5, 0, 0)
  for (const rzOff of [-0.45, 0.85, 2.15]) {
    addPart(bAlu, new THREE.TorusGeometry(1.92, 0.075, 8, 28), 0, 1.62, airlockZ + rzOff, 0, 0, 0)
  }
  addPart(bDark, new THREE.BoxGeometry(3.5, 0.72, 4.5), 0, 0.22, airlockZ)
  addPart(bDark, new THREE.BoxGeometry(0.62, 1.15, 1.35), 2.05, 1.45, airlockZ + 0.4)
  addPart(bOrange, new THREE.BoxGeometry(0.12, 0.35, 0.45), 2.34, 1.55, airlockZ + 0.4)

  const hatchShape = new THREE.Shape()
  hatchShape.moveTo(-0.58, -0.88)
  hatchShape.lineTo(0.58, -0.88)
  hatchShape.lineTo(0.58, 0.62)
  hatchShape.absarc(0, 0.62, 0.58, 0, Math.PI, false)
  hatchShape.closePath()
  const hatchGeo = new THREE.ExtrudeGeometry(hatchShape, {
    depth: 0.14,
    bevelEnabled: true,
    bevelThickness: 0.03,
    bevelSize: 0.03,
    bevelSegments: 2
  })
  addPart(bShell, hatchGeo, 0, 1.48, airlockZ + 2.24)
  addPart(bDark, new THREE.BoxGeometry(0.16, 0.28, 0.14), -0.64, 1.85, airlockZ + 2.3)
  addPart(bDark, new THREE.BoxGeometry(0.16, 0.28, 0.14), -0.64, 1.05, airlockZ + 2.3)
  addPart(bOrange, new THREE.BoxGeometry(0.14, 0.46, 0.09), 0.42, 1.45, airlockZ + 2.41)
  addPart(bAlu, new THREE.TorusGeometry(0.24, 0.04, 8, 18), 0, 1.88, airlockZ + 2.39)
  addPart(bWindow, new THREE.CircleGeometry(0.2, 18), 0, 1.88, airlockZ + 2.41)
  addPart(bWindow, new THREE.BoxGeometry(0.52, 0.09, 0.12), 0, 2.72, airlockZ + 2.32)
  addPart(bDark, new THREE.BoxGeometry(0.66, 0.14, 0.24), 0, 2.78, airlockZ + 2.32)

  for (const side of [-1, 1]) {
    addHandrailPath(
      bOrange,
      [
        new THREE.Vector3(side * 0.78, 1.1, airlockZ + 2.32),
        new THREE.Vector3(side * 0.78, 1.95, airlockZ + 2.32)
      ],
      0.06,
      0.02
    )
  }

  const porchZ = airlockZ + 2.95
  const porchY = 0.62
  addPart(bDark, new THREE.BoxGeometry(2.15, 0.09, 1.25), 0, porchY, porchZ)
  for (let g = -0.9; g <= 0.91; g += 0.18) {
    addPart(bAlu, new THREE.BoxGeometry(0.05, 0.02, 1.16), g, porchY + 0.055, porchZ)
  }
  for (const sx of [-0.95, 0.95]) {
    for (const sz of [-0.52, 0.52]) {
      const py = localY(sx, porchZ + sz)
      addStrut(bDark, new THREE.Vector3(sx, py, porchZ + sz), new THREE.Vector3(sx, porchY, porchZ + sz), 0.045)
    }
  }
  const stepCount = 4
  for (let s = 0; s < stepCount; s++) {
    const sy = porchY - (s + 1) * 0.14
    const sz = porchZ + 0.76 + s * 0.28
    addPart(bAlu, new THREE.BoxGeometry(1.45, 0.045, 0.25), 0, sy, sz)
    addPart(bOrange, new THREE.BoxGeometry(1.46, 0.025, 0.035), 0, sy + 0.02, sz + 0.12)
  }
  const endZ = porchZ + 0.76 + stepCount * 0.28
  const endY = localY(0, endZ)
  for (const side of [-0.76, 0.76]) {
    addStrut(bDark, new THREE.Vector3(side, porchY - 0.04, porchZ + 0.58), new THREE.Vector3(side, endY + 0.04, endZ), 0.04)
    const p1 = new THREE.Vector3(side, porchY, porchZ - 0.52)
    const p2 = new THREE.Vector3(side, porchY, porchZ + 0.58)
    const p3 = new THREE.Vector3(side, endY + 0.06, endZ)
    addStrut(bAlu, p1, p1.clone().add(new THREE.Vector3(0, 0.92, 0)), 0.026)
    addStrut(bAlu, p2, p2.clone().add(new THREE.Vector3(0, 0.92, 0)), 0.026)
    addStrut(bAlu, p3, p3.clone().add(new THREE.Vector3(0, 0.92, 0)), 0.026)
    addStrut(bOrange, p1.clone().add(new THREE.Vector3(0, 0.92, 0)), p2.clone().add(new THREE.Vector3(0, 0.92, 0)), 0.028)
    addStrut(bOrange, p2.clone().add(new THREE.Vector3(0, 0.92, 0)), p3.clone().add(new THREE.Vector3(0, 0.92, 0)), 0.028)
    addStrut(bAlu, p1.clone().add(new THREE.Vector3(0, 0.48, 0)), p2.clone().add(new THREE.Vector3(0, 0.48, 0)), 0.02)
    addStrut(bAlu, p2.clone().add(new THREE.Vector3(0, 0.48, 0)), p3.clone().add(new THREE.Vector3(0, 0.48, 0)), 0.02)
  }

  const tankBaseX = -12.2
  const tankBaseZ = 2.6
  const tankBaseY = localY(tankBaseX, tankBaseZ)
  addPart(bDark, new THREE.BoxGeometry(4.4, 0.18, 3.6), tankBaseX, tankBaseY + 0.09, tankBaseZ, 0, 0.22, 0)
  for (const zOff of [-0.95, 0.95]) {
    const tx = tankBaseX - Math.sin(0.22) * zOff
    const tz = tankBaseZ + Math.cos(0.22) * zOff
    addPart(bShell, new THREE.CapsuleGeometry(0.78, 2.5, 10, 22), tx, tankBaseY + 1.18, tz, 0, 0.22, Math.PI * 0.5)
    addPart(bGold, new THREE.CylinderGeometry(0.81, 0.81, 0.95, 22), tx, tankBaseY + 1.18, tz, 0, 0.22, Math.PI * 0.5)
    addPart(bDark, new THREE.BoxGeometry(0.24, 0.85, 1.3), tx - 0.85, tankBaseY + 0.55, tz - 0.18, 0, 0.22, 0)
    addPart(bDark, new THREE.BoxGeometry(0.24, 0.85, 1.3), tx + 0.85, tankBaseY + 0.55, tz + 0.18, 0, 0.22, 0)
    addPart(bOrange, new THREE.CylinderGeometry(0.11, 0.11, 0.18, 10), tx + 1.55, tankBaseY + 1.18, tz + 0.34, 0, 0.22, Math.PI * 0.5)
  }
  for (let v = 0; v < 2; v++) {
    const vx = -10.8 + v * 0.95
    const vz = -1.8 - v * 0.55
    const vy = localY(vx, vz)
    addPart(bGold, new THREE.CylinderGeometry(0.42, 0.42, 1.65, 16), vx, vy + 1.05, vz)
    addPart(bShell, new THREE.SphereGeometry(0.42, 16, 10), vx, vy + 1.87, vz)
    addPart(bDark, new THREE.CylinderGeometry(0.46, 0.5, 0.28, 12), vx, vy + 0.14, vz)
  }
  for (let p = 0; p < 2; p++) {
    const pOff = p * 0.18
    const pipePts = [
      new THREE.Vector3(tankBaseX + 1.6, tankBaseY + 0.95 - pOff, tankBaseZ + 0.2 + pOff),
      new THREE.Vector3(-10.4, localY(-10.4, 1.9) + 0.26, 1.9 + pOff),
      new THREE.Vector3(-9.1, localY(-9.1, 1.4) + 0.32, 1.4 + pOff)
    ]
    addPart(bAlu, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pipePts), 14, 0.055, 8, false))
  }

  const trayStart = 9.3
  const trayEnd = 24.4
  for (let tx = trayStart; tx <= trayEnd; tx += 1.9) {
    const ty = localY(tx, -0.2)
    addPart(bDark, new THREE.BoxGeometry(0.1, 0.3, 0.62), tx, ty + 0.15, -0.2)
    addPart(bAlu, new THREE.BoxGeometry(1.94, 0.04, 0.54), tx + 0.95, ty + 0.29, -0.2)
    addPart(bAlu, new THREE.BoxGeometry(1.94, 0.08, 0.03), tx + 0.95, ty + 0.33, -0.46)
    addPart(bAlu, new THREE.BoxGeometry(1.94, 0.08, 0.03), tx + 0.95, ty + 0.33, 0.06)
  }
  for (const czOff of [-0.34, -0.2, -0.06]) {
    const cPts = []
    for (let s = 0; s <= 10; s++) {
      const cx = THREE.MathUtils.lerp(trayStart - 0.5, trayEnd + 0.6, s / 10)
      cPts.push(new THREE.Vector3(cx, localY(cx, czOff) + 0.33, czOff))
    }
    addPart(
      czOff === -0.2 ? bOrange : bRubber,
      new THREE.TubeGeometry(new THREE.CatmullRomCurve3(cPts), 22, 0.035, 6, false)
    )
  }

  function addConduitRun(points, r = 0.045, matBucket = bRubber, clampSpacing = 2) {
    const curve = new THREE.CatmullRomCurve3(points)
    addPart(matBucket, new THREE.TubeGeometry(curve, points.length * 5, r, 6, false))
    for (let i = 1; i < points.length - 1; i += clampSpacing) {
      const p = points[i]
      addPart(bDark, new THREE.BoxGeometry(0.16, 0.12, 0.16), p.x, p.y - r * 0.4, p.z)
    }
  }

  const dishRun = []
  for (let i = 0; i <= 7; i++) {
    const u = i / 7
    const cx = THREE.MathUtils.lerp(-9.1, -15.6, u)
    const cz = THREE.MathUtils.lerp(3.2, 9.7, u) + Math.sin(u * Math.PI) * 0.6
    dishRun.push(new THREE.Vector3(cx, localY(cx, cz) + 0.055, cz))
  }
  addConduitRun(dishRun, 0.042, bRubber, 2)

  const domeRun1 = []
  const domeRun2 = []
  for (let i = 0; i <= 8; i++) {
    const u = i / 8
    const cx = THREE.MathUtils.lerp(-5.2, -9.2, u)
    const cz = THREE.MathUtils.lerp(-8.2, -16.2, u)
    domeRun1.push(new THREE.Vector3(cx, localY(cx, cz) + 0.06, cz))
    domeRun2.push(new THREE.Vector3(cx + 0.18, localY(cx + 0.18, cz) + 0.055, cz))
  }
  addConduitRun(domeRun1, 0.052, bAlu, 2)
  addConduitRun(domeRun2, 0.038, bRubber, 3)

  const drillRun = []
  for (let i = 0; i <= 9; i++) {
    const u = i / 9
    const cx = THREE.MathUtils.lerp(24.0, 29.2, u)
    const cz = THREE.MathUtils.lerp(-2.5, -25.2, u)
    drillRun.push(new THREE.Vector3(cx, localY(cx, cz) + 0.045, cz))
  }
  addConduitRun(drillRun, 0.035, bOrange, 3)

  const mastRun = []
  for (let i = 0; i <= 6; i++) {
    const u = i / 6
    const cx = THREE.MathUtils.lerp(8.8, 13.7, u)
    const cz = THREE.MathUtils.lerp(3.8, 7.8, u)
    mastRun.push(new THREE.Vector3(cx, localY(cx, cz) + 0.045, cz))
  }
  addConduitRun(mastRun, 0.034, bRubber, 2)

  const solarGeos = []
  const rowZs = [-7.5, -2.5, 2.5, 7.5]
  for (let r = 0; r < rowZs.length; r++) {
    const rz = rowZs[r]
    const crossPts = [
      new THREE.Vector3(24.4, localY(24.4, -0.2) + 0.26, -0.2),
      new THREE.Vector3(24.4, localY(24.4, rz * 0.5) + 0.06, rz * 0.5),
      new THREE.Vector3(24.4, localY(24.4, rz) + 0.12, rz)
    ]
    addPart(bRubber, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(crossPts), 10, 0.04, 6, false))

    const jx = 24.4
    const jy = localY(jx, rz)
    addPart(bDark, new THREE.CylinderGeometry(0.06, 0.06, 0.55, 8), jx, jy + 0.27, rz)
    addPart(bOrange, new THREE.BoxGeometry(0.38, 0.46, 0.3), jx, jy + 0.52, rz)

    const railPts = []
    for (let px = 26.0; px <= 59.0; px += 3.3) {
      const py = localY(px, rz)
      railPts.push(new THREE.Vector3(px, py + 0.04, rz + 0.35))
      addPart(bDark, new THREE.BoxGeometry(0.42, 0.1, 0.42), px, py + 0.05, rz)
      addPart(bAlu, new THREE.CylinderGeometry(0.065, 0.085, 1.12, 8), px, py + 0.56, rz)
      addStrut(bAlu, new THREE.Vector3(px, py + 0.22, rz - 0.35), new THREE.Vector3(px, py + 0.95, rz - 0.55), 0.028)
      addPart(bAlu, new THREE.BoxGeometry(3.0, 0.065, 2.1), px, py + 1.14, rz, 0.42, 0, 0)
      addPart(bDark, new THREE.BoxGeometry(0.32, 0.1, 0.35), px, py + 1.07, rz, 0.42, 0, 0)
      addPart(solarGeos, new THREE.BoxGeometry(2.88, 0.03, 1.98), px, py + 1.17, rz, 0.42, 0, 0)
    }
    addPart(bRubber, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(railPts), 24, 0.03, 5, false))
  }
  const solarMesh = buildMerged(solarGeos, mats.solar, null)
  if (solarMesh) group.add(solarMesh)

  const wx = -6.5
  const wz = 14.8
  const wy = localY(wx, wz)
  const wApex = new THREE.Vector3(wx, wy + 2.35, wz)
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + 0.4
    const fx = wx + Math.cos(a) * 1.15
    const fz = wz + Math.sin(a) * 1.15
    const fy = localY(fx, fz)
    addPart(bDark, new THREE.CylinderGeometry(0.14, 0.16, 0.06, 8), fx, fy + 0.03, fz)
    addStrut(bAlu, new THREE.Vector3(fx, fy + 0.05, fz), wApex, 0.028)
    addStrut(
      bAlu,
      new THREE.Vector3(wx + Math.cos(a) * 0.55, wy + 1.15, wz + Math.sin(a) * 0.55),
      new THREE.Vector3(
        wx + Math.cos(a + (Math.PI * 2) / 3) * 0.55,
        wy + 1.15,
        wz + Math.sin(a + (Math.PI * 2) / 3) * 0.55
      ),
      0.018
    )
  }
  addPart(bAlu, new THREE.CylinderGeometry(0.026, 0.035, 1.45, 8), wx, wy + 3.02, wz)
  addPart(bShell, new THREE.BoxGeometry(0.34, 0.42, 0.24), wx + 0.16, wy + 1.85, wz, 0, 0.3, 0)
  addPart(bOrange, new THREE.BoxGeometry(0.36, 0.06, 0.26), wx + 0.16, wy + 1.98, wz, 0, 0.3, 0)
  for (let s = 0; s < 5; s++) {
    addPart(bShell, new THREE.CylinderGeometry(0.16, 0.19, 0.035, 12), wx - 0.28, wy + 2.45 + s * 0.055, wz + 0.1)
  }
  addPart(bAlu, new THREE.BoxGeometry(0.85, 0.03, 0.03), wx, wy + 3.55, wz, 0, 0.5, 0)
  for (let c = 0; c < 3; c++) {
    const ca = (c / 3) * Math.PI * 2
    const cx = wx + Math.cos(ca) * 0.24
    const cz = wz + Math.sin(ca) * 0.24
    addStrut(bAlu, new THREE.Vector3(wx, wy + 3.72, wz), new THREE.Vector3(cx, wy + 3.72, cz), 0.012)
    addPart(bOrange, new THREE.SphereGeometry(0.045, 8, 6), cx, wy + 3.72, cz)
  }
  addPart(bDark, new THREE.BoxGeometry(0.42, 0.03, 0.32), wx - 0.24, wy + 2.05, wz - 0.22, 0.5, -0.4, 0)

  const crateSpecs = [
    [6.4, 10.6, 1.25, 0.72, 0.85, 0.28],
    [7.85, 10.1, 0.92, 0.58, 0.88, -0.35],
    [6.95, 11.75, 0.78, 0.5, 0.74, 0.75],
    [6.5, 10.6, 0.72, 0.42, 0.58, 0.12, 0.72],
    [-4.9, 11.6, 1.35, 0.78, 0.92, -0.22],
    [-6.2, 11.1, 0.82, 0.54, 0.76, 0.48],
    [16.8, -1.8, 1.05, 0.62, 0.78, 0.15]
  ]
  for (const [cx, cz, w, h, d, rot, stackY = 0] of crateSpecs) {
    const cy = localY(cx, cz) + stackY
    addPart(bDark, new THREE.BoxGeometry(w + 0.04, 0.08, d + 0.04), cx, cy + 0.04, cz, 0, rot, 0)
    addPart(bShell, new THREE.BoxGeometry(w, h - 0.08, d), cx, cy + h * 0.5 + 0.02, cz, 0, rot, 0)
    addPart(bDark, new THREE.BoxGeometry(w + 0.03, 0.07, d + 0.03), cx, cy + h - 0.035, cz, 0, rot, 0)
    addPart(bOrange, new THREE.BoxGeometry(0.16, 0.12, d + 0.05), cx - w * 0.26, cy + h * 0.62, cz, 0, rot, 0)
    addPart(bOrange, new THREE.BoxGeometry(0.16, 0.12, d + 0.05), cx + w * 0.26, cy + h * 0.62, cz, 0, rot, 0)
  }

  const reelX = 8.7
  const reelZ = 11.4
  const reelY = localY(reelX, reelZ)
  addPart(bOrange, new THREE.CylinderGeometry(0.42, 0.42, 0.05, 16), reelX, reelY + 0.42, reelZ, 0, 0.4, Math.PI * 0.5)
  addPart(bOrange, new THREE.CylinderGeometry(0.42, 0.42, 0.05, 16), reelX + 0.34, reelY + 0.42, reelZ - 0.14, 0, 0.4, Math.PI * 0.5)
  addPart(bRubber, new THREE.CylinderGeometry(0.31, 0.31, 0.34, 16), reelX + 0.17, reelY + 0.42, reelZ - 0.07, 0, 0.4, Math.PI * 0.5)

  const toolX = 5.4
  const toolZ = 12.1
  const toolY = localY(toolX, toolZ)
  addStrut(bAlu, new THREE.Vector3(toolX, toolY + 0.04, toolZ), new THREE.Vector3(toolX + 0.22, toolY + 1.18, toolZ - 0.32), 0.018)
  addPart(bDark, new THREE.BoxGeometry(0.34, 0.08, 0.14), toolX, toolY + 0.06, toolZ, 0.3, 0.4, 0)
  addPart(bOrange, new THREE.BoxGeometry(0.48, 0.24, 0.24), 4.7, localY(4.7, 12.4) + 0.12, 12.4, 0, -0.5, 0)
  addPart(bAlu, new THREE.TorusGeometry(0.34, 0.035, 6, 18), -3.8, localY(-3.8, 12.2) + 0.04, 12.2, Math.PI * 0.5, 0, 0)

  const mx = 14
  const mz = 8
  const my = localY(mx, mz)
  addPart(bDark, new THREE.CylinderGeometry(0.82, 0.98, 0.34, 14), mx, my + 0.17, mz)
  addPart(bOrange, new THREE.BoxGeometry(0.46, 0.58, 0.38), mx + 0.68, my + 0.42, mz)

  const mastPivot = new THREE.Group()
  mastPivot.position.set(mx, my + 0.3, mz)
  group.add(mastPivot)

  const mAlu = []
  const mOrange = []
  const mShell = []
  const levels = 10
  for (let i = 0; i < levels; i++) {
    const y0 = i * 0.88
    const y1 = (i + 1) * 0.88
    const w0 = THREE.MathUtils.lerp(0.4, 0.15, i / levels)
    const w1 = THREE.MathUtils.lerp(0.4, 0.15, (i + 1) / levels)
    const c0 = [
      new THREE.Vector3(-w0, y0, -w0),
      new THREE.Vector3(w0, y0, -w0),
      new THREE.Vector3(w0, y0, w0),
      new THREE.Vector3(-w0, y0, w0)
    ]
    const c1 = [
      new THREE.Vector3(-w1, y1, -w1),
      new THREE.Vector3(w1, y1, -w1),
      new THREE.Vector3(w1, y1, w1),
      new THREE.Vector3(-w1, y1, w1)
    ]
    const legBucket = i >= 7 ? mOrange : mAlu
    for (let k = 0; k < 4; k++) {
      const kn = (k + 1) % 4
      addStrut(legBucket, c0[k], c1[k], 0.028)
      addStrut(mAlu, c1[k], c1[kn], 0.02)
      addStrut(mAlu, c0[k], c1[kn], 0.016)
    }
  }
  addPart(mAlu, new THREE.CylinderGeometry(0.028, 0.045, 1.4, 8), 0, 9.3, 0)
  addPart(mAlu, new THREE.BoxGeometry(1.25, 0.045, 0.045), 0, 8.75, 0)
  addPart(mShell, new THREE.CylinderGeometry(0.36, 0.07, 0.26, 16), 0.38, 7.65, 0, 0, 0, -Math.PI * 0.5)
  addPart(mOrange, new THREE.SphereGeometry(0.085, 10, 8), 0, 10.02, 0)

  mastPivot.add(buildMerged(mAlu, mats.alu, 0xc2c6cc, 0xc5926b, 0.45, 2.2))
  mastPivot.add(buildMerged(mOrange, mats.orange, 0xd85c1e, 0xc5926b, 0.45, 2.2))
  mastPivot.add(buildMerged(mShell, mats.shell, 0xeae6de, 0xc5926b, 0.5, 2.2))

  const dx = -16
  const dz = 10
  const dy = localY(dx, dz)
  addPart(bDark, new THREE.CylinderGeometry(1.15, 1.32, 0.28, 16), dx, dy + 0.14, dz)
  for (let g = 0; g < 3; g++) {
    const ga = (g / 3) * Math.PI * 2 + 0.2
    const ax = dx + Math.cos(ga) * 1.95
    const az = dz + Math.sin(ga) * 1.95
    addGroundAnchor(bDark, bOrange, bAlu, ax, localY(ax, az), az, dx + Math.cos(ga) * 0.42, dy + 1.55, dz + Math.sin(ga) * 0.42)
  }

  const towerLevels = 4
  const towerH = 2.05
  for (let i = 0; i < towerLevels; i++) {
    const y0 = dy + 0.26 + (i / towerLevels) * towerH
    const y1 = dy + 0.26 + ((i + 1) / towerLevels) * towerH
    const r0 = THREE.MathUtils.lerp(0.62, 0.34, i / towerLevels)
    const r1 = THREE.MathUtils.lerp(0.62, 0.34, (i + 1) / towerLevels)
    for (let k = 0; k < 3; k++) {
      const a0 = (k / 3) * Math.PI * 2
      const a1 = ((k + 1) / 3) * Math.PI * 2
      const p00 = new THREE.Vector3(dx + Math.cos(a0) * r0, y0, dz + Math.sin(a0) * r0)
      const p10 = new THREE.Vector3(dx + Math.cos(a0) * r1, y1, dz + Math.sin(a0) * r1)
      const p11 = new THREE.Vector3(dx + Math.cos(a1) * r1, y1, dz + Math.sin(a1) * r1)
      addStrut(bAlu, p00, p10, 0.036)
      addStrut(bAlu, p10, p11, 0.025)
      addStrut(bAlu, p00, p11, 0.02)
    }
  }
  addPart(bDark, new THREE.CylinderGeometry(0.42, 0.44, 0.18, 18), dx, dy + 2.36, dz)
  addPart(bOrange, new THREE.BoxGeometry(0.44, 0.52, 0.34), dx + 0.52, dy + 0.92, dz)

  const dishYawGroup = new THREE.Group()
  dishYawGroup.position.set(dx, dy + 2.45, dz)
  group.add(dishYawGroup)

  const yokeAlu = []
  const yokeDark = []
  addPart(yokeDark, new THREE.CylinderGeometry(0.38, 0.4, 0.14, 18), 0, 0.07, 0)
  addPart(yokeAlu, new THREE.BoxGeometry(1.18, 0.14, 0.42), 0, 0.18, 0)
  for (const side of [-0.52, 0.52]) {
    addStrut(yokeAlu, new THREE.Vector3(side, 0.18, -0.16), new THREE.Vector3(side, 0.95, 0), 0.042)
    addStrut(yokeAlu, new THREE.Vector3(side, 0.18, 0.16), new THREE.Vector3(side, 0.95, 0), 0.042)
    addStrut(yokeAlu, new THREE.Vector3(side, 0.52, -0.09), new THREE.Vector3(side, 0.52, 0.09), 0.026)
    addPart(yokeDark, new THREE.CylinderGeometry(0.11, 0.11, 0.14, 12), side, 0.95, 0, 0, 0, Math.PI * 0.5)
  }
  addPart(yokeDark, new THREE.BoxGeometry(0.34, 0.3, 0.36), 0, 0.36, -0.38)
  dishYawGroup.add(buildMerged(yokeAlu, mats.alu, 0xc2c6cc, 0xc5926b, 0.4, 0))
  dishYawGroup.add(buildMerged(yokeDark, mats.darkMetal, 0x3b4046, 0xc5926b, 0.4, 0))

  const dishPitchGroup = new THREE.Group()
  dishPitchGroup.position.set(0, 0.95, 0)
  dishYawGroup.add(dishPitchGroup)

  const dishR = 1.95
  const focal = 1.15
  const innerPts = []
  const outerPts = []
  for (let i = 0; i <= 20; i++) {
    const r = (i / 20) * dishR
    const zCurve = (r * r) / (4 * focal)
    innerPts.push(new THREE.Vector2(r, zCurve))
    outerPts.push(new THREE.Vector2(r, zCurve - 0.038))
  }
  const dishInnerGeo = new THREE.LatheGeometry(innerPts, 40)
  const dishOuterGeo = new THREE.LatheGeometry(outerPts, 40)

  const dInnerBucket = []
  const dOuterBucket = []
  const dAluBucket = []
  const dDarkBucket = []

  const dishZOff = 0.24
  addPart(dInnerBucket, dishInnerGeo, 0, 0, dishZOff, Math.PI * 0.5, 0, 0)
  addPart(dOuterBucket, dishOuterGeo, 0, 0, dishZOff - 0.02, Math.PI * 0.5, 0, 0)

  const rimZ = dishZOff + (dishR * dishR) / (4 * focal)
  addPart(dAluBucket, new THREE.TorusGeometry(dishR, 0.042, 10, 40), 0, 0, rimZ, 0, 0, 0)
  addPart(dDarkBucket, new THREE.TorusGeometry(0.55, 0.04, 8, 24), 0, 0, dishZOff - 0.14, 0, 0, 0)
  addPart(dDarkBucket, new THREE.CylinderGeometry(0.28, 0.36, 0.38, 16), 0, 0, 0.02, Math.PI * 0.5, 0, 0)
  addPart(dDarkBucket, new THREE.CylinderGeometry(0.18, 0.18, 0.26, 12), 0, -0.45, -0.48)

  const ribCount = 12
  for (let i = 0; i < ribCount; i++) {
    const a = (i / ribCount) * Math.PI * 2
    const ca = Math.cos(a)
    const sa = Math.sin(a)
    const pHub = new THREE.Vector3(ca * 0.32, sa * 0.32, dishZOff - 0.1)
    const pMid = new THREE.Vector3(ca * 1.15, sa * 1.15, dishZOff + (1.15 * 1.15) / (4 * focal) - 0.08)
    const pRim = new THREE.Vector3(ca * (dishR - 0.04), sa * (dishR - 0.04), rimZ - 0.04)
    addStrut(dAluBucket, pHub, pMid, 0.022)
    addStrut(dAluBucket, pMid, pRim, 0.018)
    addStrut(dAluBucket, new THREE.Vector3(ca * 0.55, sa * 0.55, dishZOff - 0.14), pMid, 0.016)
  }

  const feedZ = dishZOff + focal + 0.16
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25
    addStrut(
      dAluBucket,
      new THREE.Vector3(Math.cos(a) * (dishR - 0.16), Math.sin(a) * (dishR - 0.16), rimZ - 0.05),
      new THREE.Vector3(Math.cos(a) * 0.1, Math.sin(a) * 0.1, feedZ),
      0.022
    )
  }
  addPart(dAluBucket, new THREE.CylinderGeometry(0.18, 0.09, 0.28, 16), 0, 0, feedZ - 0.06, -Math.PI * 0.5, 0, 0)
  addPart(dDarkBucket, new THREE.CylinderGeometry(0.11, 0.11, 0.22, 14), 0, 0, feedZ + 0.14, Math.PI * 0.5, 0, 0)
  addStrut(dAluBucket, new THREE.Vector3(0, dishR, rimZ), new THREE.Vector3(0, dishR + 0.22, rimZ + 0.04), 0.02)

  dishPitchGroup.add(buildMerged(dInnerBucket, mats.dishInner, 0xf3f1ec, 0xc5926b, 0.22, 0))
  dishPitchGroup.add(buildMerged(dOuterBucket, mats.shell, 0xd8d4cb, 0xc5926b, 0.55, 0))
  dishPitchGroup.add(buildMerged(dAluBucket, mats.alu, 0xc2c6cc, 0xc5926b, 0.35, 0))
  dishPitchGroup.add(buildMerged(dDarkBucket, mats.darkMetal, 0x3b4046, 0xc5926b, 0.4, 0))

  const beaconMesh = new THREE.Mesh(new THREE.SphereGeometry(0.075, 12, 8), mats.beacon)
  beaconMesh.position.set(0, dishR + 0.24, rimZ + 0.04)
  dishPitchGroup.add(beaconMesh)

  const dishLight = new THREE.PointLight(0xff3818, 0, 10, 2)
  dishLight.position.set(0, dishR + 0.3, rimZ + 0.08)
  dishPitchGroup.add(dishLight)

  const gx = -10
  const gz = -20
  const gy = localY(gx, gz)
  addPart(bShell, new THREE.CylinderGeometry(4.12, 4.35, 0.62, 32), gx, gy + 0.26, gz)
  addPart(bDark, new THREE.BoxGeometry(1.18, 1.4, 1.38), gx + 2.85, gy + 0.68, gz + 2.65, 0, 0.72, 0)
  for (let i = 0; i < 20; i++) {
    const a = (i / 20) * Math.PI * 2
    if (a > 0.4 && a < 1.1) continue
    const bx = gx + Math.sin(a) * 4.45
    const bz = gz + Math.cos(a) * 4.45
    addPart(bSandbag, sandbagGeo, bx, localY(bx, bz) + 0.18, bz, 0, a + 1.57, 0, 1.2, 0.42, 0.72)
  }

  const domeDetail = new THREE.IcosahedronGeometry(3.96, 2)
  const dPos = domeDetail.attributes.position
  const edgeMap = new Map()
  const triCount = dPos.count / 3
  const vA = new THREE.Vector3()
  const vB = new THREE.Vector3()
  const vC = new THREE.Vector3()
  const keepTris = []
  for (let i = 0; i < triCount; i++) {
    vA.fromBufferAttribute(dPos, i * 3)
    vB.fromBufferAttribute(dPos, i * 3 + 1)
    vC.fromBufferAttribute(dPos, i * 3 + 2)
    if (vA.y >= -0.15 && vB.y >= -0.15 && vC.y >= -0.15) {
      keepTris.push(vA.clone(), vB.clone(), vC.clone())
      const verts = [vA, vB, vC]
      for (let e = 0; e < 3; e++) {
        const p1 = verts[e]
        const p2 = verts[(e + 1) % 3]
        const k1 = `${p1.x.toFixed(2)},${p1.y.toFixed(2)},${p1.z.toFixed(2)}`
        const k2 = `${p2.x.toFixed(2)},${p2.y.toFixed(2)},${p2.z.toFixed(2)}`
        const key = k1 < k2 ? `${k1}|${k2}` : `${k2}|${k1}`
        if (!edgeMap.has(key)) edgeMap.set(key, [p1.clone(), p2.clone()])
      }
    }
  }
  const glassGeo = new THREE.BufferGeometry().setFromPoints(keepTris)
  glassGeo.computeVertexNormals()
  const glassMesh = new THREE.Mesh(glassGeo, mats.domeGlass)
  glassMesh.position.set(gx, gy + 0.52, gz)
  group.add(glassMesh)

  for (const [p1, p2] of edgeMap.values()) {
    addStrut(
      bAlu,
      new THREE.Vector3(gx + p1.x, gy + 0.52 + p1.y, gz + p1.z),
      new THREE.Vector3(gx + p2.x, gy + 0.52 + p2.y, gz + p2.z),
      0.026
    )
  }

  const soilGeos = []
  const plantGeos = []
  for (const bxOff of [-1.75, 0, 1.75]) {
    addPart(bAlu, new THREE.BoxGeometry(1.1, 0.45, 4.2), gx + bxOff, gy + 0.68, gz)
    addPart(soilGeos, new THREE.BoxGeometry(0.98, 0.12, 4.08), gx + bxOff, gy + 0.88, gz)
    for (let pz = -1.6; pz <= 1.65; pz += 0.55) {
      addPart(plantGeos, new THREE.DodecahedronGeometry(0.21, 0), gx + bxOff + 0.14, gy + 1.04, gz + pz, 0.2, pz, 0, 1, 0.78, 1)
      addPart(plantGeos, new THREE.DodecahedronGeometry(0.18, 0), gx + bxOff - 0.16, gy + 1.02, gz + pz + 0.2, 0, -pz, 0.3, 1, 0.74, 1)
    }
  }
  group.add(buildMerged(soilGeos, mats.soil, null))
  group.add(buildMerged(plantGeos, mats.plant, null))

  const domeLight = new THREE.PointLight(0xff9e3b, 0, 22, 1.7)
  domeLight.position.set(gx, gy + 2.4, gz)
  group.add(domeLight)

  const rx = 30
  const rz = -26
  const ry = localY(rx, rz)
  const apex = new THREE.Vector3(rx, ry + 4.45, rz)
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + 0.3
    const fx = rx + Math.cos(a) * 1.98
    const fz = rz + Math.sin(a) * 1.98
    const fy = localY(fx, fz)
    addStrut(bAlu, new THREE.Vector3(fx, fy, fz), apex, 0.055)
    addStrut(
      bAlu,
      new THREE.Vector3(rx + Math.cos(a) * 1.05, ry + 2.1, rz + Math.sin(a) * 1.05),
      new THREE.Vector3(
        rx + Math.cos(a + (Math.PI * 2) / 3) * 1.05,
        ry + 2.1,
        rz + Math.sin(a + (Math.PI * 2) / 3) * 1.05
      ),
      0.032
    )
    addPart(bDark, new THREE.CylinderGeometry(0.24, 0.28, 0.1, 10), fx, fy + 0.05, fz)
  }
  addPart(bOrange, new THREE.CylinderGeometry(0.32, 0.36, 0.78, 14), rx, ry + 4.38, rz)
  addPart(bDark, new THREE.BoxGeometry(0.92, 0.72, 0.68), rx - 1.5, localY(rx - 1.5, rz + 0.55) + 0.36, rz + 0.55, 0, 0.4, 0)
  addPart(bShell, new THREE.CylinderGeometry(0.28, 0.28, 0.95, 14), rx + 1.4, localY(rx + 1.4, rz + 0.8) + 0.48, rz + 0.8)
  addPart(bRegolith, new THREE.ConeGeometry(0.92, 0.42, 16), rx, ry + 0.16, rz)

  const drillString = new THREE.Group()
  drillString.position.set(rx, ry, rz)
  group.add(drillString)

  const dStrAlu = []
  addPart(dStrAlu, new THREE.CylinderGeometry(0.065, 0.065, 4.45, 12), 0, 2.15, 0)
  const helixPts = []
  for (let i = 0; i <= 64; i++) {
    const u = i / 64
    const ang = u * Math.PI * 14
    helixPts.push(new THREE.Vector3(Math.cos(ang) * 0.13, u * 3.1 + 0.05, Math.sin(ang) * 0.13))
  }
  addPart(dStrAlu, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(helixPts), 80, 0.032, 6, false))
  drillString.add(buildMerged(dStrAlu, mats.alu, 0xc2c6cc, 0xb87e56, 0.5, 1.8))

  const staticBatches = [
    [bShell, mats.shell, 0xeae5dc, 0xc48f67, 1.0, 2.8],
    [bMli, mats.mliWhite, 0xf2efe9, 0xc7936c, 0.88, 3.0],
    [bAlu, mats.alu, 0xc4c8ce, 0xc48f67, 0.62, 2.2],
    [bDark, mats.darkMetal, 0x3b4046, 0xb8845e, 0.78, 2.2],
    [bGold, mats.gold, 0xd1a649, 0xc48f67, 0.55, 2.4],
    [bRubber, mats.rubber, 0x222225, 0xb8845e, 0.88, 1.4],
    [bOrange, mats.orange, 0xd85c1e, 0xc48f67, 0.62, 2.0],
    [bRegolith, mats.regolith, 0x946043, 0xc99a73, 0.95, 2.2],
    [bSandbag, mats.sandbag, 0xa88463, 0xc79770, 0.92, 2.0],
    [bWindow, mats.windowWarm, null]
  ]
  for (const [geos, mat, cBase, cDust, str, gFade] of staticBatches) {
    const mesh = buildMerged(geos, mat, cBase, cDust, str, gFade)
    if (mesh) group.add(mesh)
  }

  const cleanSolarColor = new THREE.Color(0x101826)
  const dustySolarColor = new THREE.Color(0xb88860)

  function update(ctx, state) {
    if (!state) return
    const fall = THREE.MathUtils.clamp(state.mastFall ?? 0, 0, 1)
    mastPivot.rotation.z = fall * fall * 1.515

    dishYawGroup.rotation.y = state.dishYaw ?? 0
    dishPitchGroup.rotation.x = -(state.dishPitch ?? 0.35)

    const blink = THREE.MathUtils.clamp(state.dishBlink ?? 0, 0, 1)
    mats.beacon.emissiveIntensity = blink * 6.5
    dishLight.intensity = blink * 3.5

    const glow = THREE.MathUtils.clamp(state.domeGlow ?? 0, 0, 1)
    mats.domeGlass.emissiveIntensity = glow * 1.45
    domeLight.intensity = glow * 18.0
    mats.windowWarm.emissiveIntensity = 1.6 + (ctx.env?.night ?? 0) * 3.0

    const pDust = THREE.MathUtils.clamp(state.panelDust ?? 0, 0, 1)
    mats.solar.color.copy(cleanSolarColor).lerp(dustySolarColor, pDust * 0.88)
    mats.solar.roughness = THREE.MathUtils.lerp(0.16, 0.8, pDust)
    mats.solar.clearcoat = THREE.MathUtils.lerp(1.0, 0.06, pDust)

    const drillAmt = state.drill ?? 0
    if (drillAmt > 0) {
      drillString.rotation.y = ctx.t * 9.0 * drillAmt
      drillString.position.y = ry + Math.sin(ctx.t * 36.0) * 0.012 * drillAmt
    } else {
      drillString.rotation.y = 0
      drillString.position.y = ry
    }
  }

  return { group, update }
}
