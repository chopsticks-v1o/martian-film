import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { ASCENT_PAD } from '../places.js'
import { heightAt } from '../world/terrain.js'

function prepGeo(geo, matrix) {
  const g = geo.index ? geo.toNonIndexed() : geo.clone()
  if (matrix) g.applyMatrix4(matrix)
  g.deleteAttribute('uv2')
  if (!g.attributes.uv) {
    const count = g.attributes.position.count
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2))
  }
  return g
}

function addPart(bucket, geo, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
  const m = new THREE.Matrix4()
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz))
  m.compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(sx, sy, sz))
  bucket.push(prepGeo(geo, m))
}

function addStrut(bucket, p1, p2, r) {
  const dir = new THREE.Vector3().subVectors(p2, p1)
  const len = dir.length()
  if (len < 1e-4) return
  const mid = new THREE.Vector3().addVectors(p1, p2).multiplyScalar(0.5)
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize())
  const m = new THREE.Matrix4().compose(mid, q, new THREE.Vector3(1, 1, 1))
  bucket.push(prepGeo(new THREE.CylinderGeometry(r, r, len, 8), m))
}

function paintDust(geo, baseHex = 0xeceae4, dustHex = 0xd9b48f) {
  const pos = geo.attributes.position
  const norm = geo.attributes.normal
  const colors = new Float32Array(pos.count * 3)
  const cBase = new THREE.Color(baseHex)
  const cDust = new THREE.Color(dustHex)
  const tmp = new THREE.Color()
  for (let i = 0; i < pos.count; i++) {
    const ny = Math.max(0, norm.getY(i))
    const py = pos.getY(i)
    const f = Math.min(1, ny * 0.45 + Math.max(0, 1 - py / 4.5) * 0.35)
    tmp.copy(cBase).lerp(cDust, f)
    colors[i * 3] = tmp.r
    colors[i * 3 + 1] = tmp.g
    colors[i * 3 + 2] = tmp.b
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3))
  return geo
}

function buildMesh(geos, mat, dusty = false) {
  if (!geos.length) return null
  const merged = mergeGeometries(geos, false)
  if (dusty) paintDust(merged)
  const mesh = new THREE.Mesh(merged, mat)
  mesh.castShadow = true
  mesh.receiveShadow = true
  return mesh
}

let sharedMats = null
function getCraftMaterials() {
  if (sharedMats) return sharedMats
  const foilCanvas = document.createElement('canvas')
  foilCanvas.width = 64
  foilCanvas.height = 64
  const ctx = foilCanvas.getContext('2d')
  for (let y = 0; y < 64; y++) {
    for (let x = 0; x < 64; x++) {
      const v = Math.floor(115 + 130 * Math.abs(Math.sin(x * 0.8 + y * 0.5) * Math.cos(x * 0.4 - y * 0.7)))
      ctx.fillStyle = `rgb(${v},${v},${v})`
      ctx.fillRect(x, y, 1, 1)
    }
  }
  const foilTex = new THREE.CanvasTexture(foilCanvas)
  foilTex.wrapS = foilTex.wrapT = THREE.RepeatWrapping
  foilTex.repeat.set(5, 5)

  sharedMats = {
    white: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.52, metalness: 0.06, vertexColors: true }),
    cleanWhite: new THREE.MeshStandardMaterial({ color: 0xeae8e2, roughness: 0.5, metalness: 0.06 }),
    alu: new THREE.MeshStandardMaterial({ color: 0xc4c9cf, roughness: 0.34, metalness: 1.0 }),
    darkMetal: new THREE.MeshStandardMaterial({ color: 0x2c3035, roughness: 0.45, metalness: 0.88 }),
    heatShield: new THREE.MeshStandardMaterial({ color: 0x18181a, roughness: 0.86, metalness: 0.08 }),
    gold: new THREE.MeshStandardMaterial({ color: 0xc9a14a, roughness: 0.28, metalness: 1.0, bumpMap: foilTex, bumpScale: 0.025 }),
    orange: new THREE.MeshStandardMaterial({ color: 0xd85c1e, roughness: 0.48, metalness: 0.1 }),
    windowDark: new THREE.MeshPhysicalMaterial({ color: 0x0b1017, roughness: 0.12, metalness: 0.2, clearcoat: 1.0 }),
    navRed: new THREE.MeshStandardMaterial({ color: 0xff2211, emissive: 0xff1900, emissiveIntensity: 4.5, roughness: 0.2 }),
    navGreen: new THREE.MeshStandardMaterial({ color: 0x22ff55, emissive: 0x11ff44, emissiveIntensity: 4.5, roughness: 0.2 })
  }
  return sharedMats
}

const plumeVert = `
varying vec2 vUv;
varying vec3 vNormalDir;
varying vec3 vViewDir;
void main() {
  vUv = uv;
  vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
  vNormalDir = normalize(normalMatrix * normal);
  vViewDir = normalize(-mvPos.xyz);
  gl_Position = projectionMatrix * mvPos;
}
`

const plumeFrag = `
uniform float uTime;
uniform float uStrength;
uniform float uCore;
varying vec2 vUv;
varying vec3 vNormalDir;
varying vec3 vViewDir;

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
    mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x),
    f.y
  );
}

void main() {
  float axial = vUv.y;
  float fres = pow(abs(dot(normalize(vNormalDir), normalize(vViewDir))), 1.35);
  float n1 = noise(vec2(vUv.x * 9.0, axial * 7.0 + uTime * 34.0));
  float n2 = noise(vec2(vUv.x * 19.0 - 3.1, axial * 15.0 + uTime * 52.0));
  float n = n1 * 0.65 + n2 * 0.35;

  float shock = 0.78 + 0.22 * sin((1.0 - axial) * 26.0 - uTime * 14.0);
  float fade = pow(axial, 1.45) * smoothstep(0.0, 0.14, axial);
  float shape = fade * fres * (0.72 + 0.48 * n) * shock;

  vec3 hotCore = vec3(5.5, 6.8, 9.5);
  vec3 midGold = vec3(5.0, 2.3, 0.55);
  vec3 outerOrange = vec3(2.8, 0.58, 0.08);

  vec3 col = mix(outerOrange, midGold, clamp(axial * 1.15 + fres * 0.35, 0.0, 1.0));
  col = mix(col, hotCore, uCore * pow(axial, 1.8) * fres);

  float alpha = clamp(shape * uStrength, 0.0, 1.0);
  gl_FragColor = vec4(col * alpha, alpha);
}
`

function createPlume(radius, length) {
  const group = new THREE.Group()
  const outerGeo = new THREE.ConeGeometry(radius, length, 24, 16, true)
  outerGeo.translate(0, -length * 0.5, 0)
  const innerGeo = new THREE.ConeGeometry(radius * 0.52, length * 0.66, 20, 12, true)
  innerGeo.translate(0, -length * 0.33, 0)

  const makeMat = (coreFactor) =>
    new THREE.ShaderMaterial({
      vertexShader: plumeVert,
      fragmentShader: plumeFrag,
      uniforms: {
        uTime: { value: 0 },
        uStrength: { value: 0 },
        uCore: { value: coreFactor }
      },
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide
    })

  const outerMat = makeMat(0.35)
  const innerMat = makeMat(1.0)
  const outerMesh = new THREE.Mesh(outerGeo, outerMat)
  const innerMesh = new THREE.Mesh(innerGeo, innerMat)
  group.add(outerMesh, innerMesh)

  return {
    group,
    set(t, flame) {
      const f = THREE.MathUtils.clamp(flame, 0, 1.5)
      group.visible = f > 0.005
      if (!group.visible) return
      const flicker = 0.92 + 0.08 * Math.sin(t * 63.0) * Math.cos(t * 41.0)
      outerMat.uniforms.uTime.value = t
      innerMat.uniforms.uTime.value = t + 4.7
      outerMat.uniforms.uStrength.value = f * 1.15 * flicker
      innerMat.uniforms.uStrength.value = f * 1.55 * flicker
      const sy = (0.55 + 0.55 * f) * flicker
      const sxz = 0.78 + 0.25 * f
      group.scale.set(sxz, sy, sxz)
    }
  }
}

function addRCSQuad(aluBucket, darkBucket, x, y, z, rotY) {
  const qGroup = []
  addPart(qGroup, new THREE.BoxGeometry(0.28, 0.32, 0.22), 0, 0, 0.08)
  const bell = new THREE.ConeGeometry(0.065, 0.16, 10, 1, true)
  addPart(darkBucket, bell, 0, 0.2, 0.12, Math.PI, 0, 0)
  addPart(darkBucket, bell, 0, -0.2, 0.12, 0, 0, 0)
  addPart(darkBucket, bell, 0.18, 0, 0.12, 0, 0, Math.PI * 0.5)
  addPart(darkBucket, bell, -0.18, 0, 0.12, 0, 0, -Math.PI * 0.5)

  const m = new THREE.Matrix4().compose(
    new THREE.Vector3(x, y, z),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(0, rotY, 0)),
    new THREE.Vector3(1, 1, 1)
  )
  for (const g of qGroup) aluBucket.push(prepGeo(g, m))
}

export function createAscentCraft() {
  const group = new THREE.Group()
  const baseGroundY = heightAt(ASCENT_PAD.x, ASCENT_PAD.z)
  group.position.set(ASCENT_PAD.x, baseGroundY, ASCENT_PAD.z)

  const mats = getCraftMaterials()

  const padDark = []
  const padAlu = []
  const padOrange = []
  addPart(padDark, new THREE.CylinderGeometry(4.4, 4.9, 0.42, 8), 0, 0.21, 0)
  addPart(padDark, new THREE.ConeGeometry(2.1, 0.95, 16), 0, 0.65, 0)
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25
    const sx = Math.sin(a) * 3.55
    const sz = Math.cos(a) * 3.55
    addPart(padAlu, new THREE.BoxGeometry(0.65, 1.35, 0.65), sx, 0.85, sz, 0, a, 0)
    addPart(padOrange, new THREE.BoxGeometry(0.7, 0.18, 0.7), sx, 1.42, sz, 0, a, 0)
  }
  addStrut(padAlu, new THREE.Vector3(3.9, 0.4, 0), new THREE.Vector3(4.15, 11.2, 0), 0.16)
  addStrut(padAlu, new THREE.Vector3(3.9, 0.4, 0.55), new THREE.Vector3(4.15, 11.2, 0.35), 0.1)
  addPart(padOrange, new THREE.BoxGeometry(1.45, 0.22, 0.45), 3.35, 9.6, 0)
  addPart(padOrange, new THREE.BoxGeometry(1.15, 0.18, 0.35), 3.5, 5.4, 0)

  const padGroup = new THREE.Group()
  for (const [b, m] of [
    [padDark, mats.darkMetal],
    [padAlu, mats.alu],
    [padOrange, mats.orange]
  ]) {
    const mesh = buildMesh(b, m)
    if (mesh) padGroup.add(mesh)
  }
  group.add(padGroup)

  const ship = new THREE.Group()
  group.add(ship)

  const sWhite = []
  const sAlu = []
  const sDark = []
  const sHeat = []
  const sGold = []
  const sOrange = []
  const sWin = []

  const hullPts = [
    new THREE.Vector2(0.0, 17.0),
    new THREE.Vector2(0.42, 16.82),
    new THREE.Vector2(0.95, 15.8),
    new THREE.Vector2(1.55, 13.7),
    new THREE.Vector2(2.05, 11.1),
    new THREE.Vector2(2.05, 8.75),
    new THREE.Vector2(2.38, 7.65),
    new THREE.Vector2(2.38, 2.35),
    new THREE.Vector2(2.12, 1.95),
    new THREE.Vector2(0.0, 1.95)
  ]
  addPart(sWhite, new THREE.LatheGeometry(hullPts, 40), 0, 0, 0)

  addPart(sGold, new THREE.CylinderGeometry(2.41, 2.41, 2.35, 36), 0, 4.35, 0)
  addPart(sHeat, new THREE.TorusGeometry(2.37, 0.14, 12, 40), 0, 2.35, 0, Math.PI * 0.5, 0, 0)
  addPart(sHeat, new THREE.CylinderGeometry(2.08, 2.38, 0.42, 36), 0, 8.55, 0)
  addPart(sHeat, new THREE.SphereGeometry(0.46, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.45), 0, 16.58, 0)
  addPart(sOrange, new THREE.CylinderGeometry(2.07, 2.07, 0.28, 36), 0, 10.65, 0)
  addPart(sOrange, new THREE.BoxGeometry(0.28, 3.8, 0.08), 0, 5.4, 2.38)

  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2
    addPart(sAlu, new THREE.BoxGeometry(0.08, 1.05, 0.08), Math.sin(a) * 2.23, 8.15, Math.cos(a) * 2.23, 0, a, -0.28)
  }

  for (const side of [-1, 1]) {
    addPart(sWhite, new THREE.CapsuleGeometry(0.18, 4.2, 6, 12), side * 2.42, 5.1, 0)
  }

  for (const a of [-0.32, 0.32]) {
    const wx = Math.sin(a) * 1.44
    const wz = Math.cos(a) * 1.44
    addPart(sDark, new THREE.BoxGeometry(0.52, 0.38, 0.14), wx, 14.05, wz, -0.38, a, 0)
    addPart(sWin, new THREE.BoxGeometry(0.42, 0.28, 0.16), wx, 14.05, wz + 0.01, -0.38, a, 0)
  }

  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25
    const rcsR = 2.06
    const qDark = []
    addRCSQuad(sAlu, qDark, Math.sin(a) * rcsR, 10.1, Math.cos(a) * rcsR, a)
    const m = new THREE.Matrix4().compose(
      new THREE.Vector3(Math.sin(a) * rcsR, 10.1, Math.cos(a) * rcsR),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(0, a, 0)),
      new THREE.Vector3(1, 1, 1)
    )
    for (const g of qDark) sDark.push(prepGeo(g, m))

    const bellPts = [
      new THREE.Vector2(0.24, 2.05),
      new THREE.Vector2(0.48, 1.45),
      new THREE.Vector2(0.68, 0.72)
    ]
    const bx = Math.sin(a) * 0.92
    const bz = Math.cos(a) * 0.92
    addPart(sDark, new THREE.LatheGeometry(bellPts, 20), bx, 0, bz)
  }

  for (const [b, m, dusty] of [
    [sWhite, mats.white, true],
    [sAlu, mats.alu, false],
    [sDark, mats.darkMetal, false],
    [sHeat, mats.heatShield, false],
    [sGold, mats.gold, false],
    [sOrange, mats.orange, false],
    [sWin, mats.windowDark, false]
  ]) {
    const mesh = buildMesh(b, m, dusty)
    if (mesh) ship.add(mesh)
  }

  const legPivots = []
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25
    const holder = new THREE.Group()
    holder.rotation.y = a
    ship.add(holder)

    const pivot = new THREE.Group()
    pivot.position.set(0, 2.75, 2.28)
    holder.add(pivot)

    const lAlu = []
    const lDark = []
    addStrut(lAlu, new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, -2.55, 1.32), 0.095)
    addStrut(lAlu, new THREE.Vector3(-0.38, 0.55, -0.15), new THREE.Vector3(0, -1.55, 0.8), 0.055)
    addStrut(lAlu, new THREE.Vector3(0.38, 0.55, -0.15), new THREE.Vector3(0, -1.55, 0.8), 0.055)
    addPart(lDark, new THREE.CylinderGeometry(0.42, 0.5, 0.14, 14), 0, -2.62, 1.34)
    pivot.add(buildMesh(lAlu, mats.alu))
    pivot.add(buildMesh(lDark, mats.darkMetal))
    legPivots.push(pivot)
  }

  const mainPlume = createPlume(1.75, 14.5)
  mainPlume.group.position.set(0, 0.78, 0)
  ship.add(mainPlume.group)

  const engineLight = new THREE.PointLight(0xff9b42, 0, 75, 1.6)
  engineLight.position.set(0, -0.8, 0)
  ship.add(engineLight)

  function update(ctx, state) {
    if (!state) return
    const vis = state.visible !== false
    ship.visible = vis
    if (!vis) {
      engineLight.intensity = 0
      return
    }
    const alt = Math.max(0, state.altitude ?? 0)
    ship.position.y = 0.85 + alt

    const fold = THREE.MathUtils.smoothstep(alt, 5, 14)
    for (const p of legPivots) {
      p.rotation.x = fold * 1.18
    }

    const flame = state.flame ?? 0
    mainPlume.set(ctx.t, flame)
    const flick = 0.9 + 0.1 * Math.sin(ctx.t * 47.0)
    engineLight.intensity = flame * 85.0 * flick
  }

  return { group, update }
}

export function createLander() {
  const group = new THREE.Group()
  const mats = getCraftMaterials()

  const interiorMat = new THREE.MeshStandardMaterial({
    color: 0xffcf94,
    emissive: 0xff9436,
    emissiveIntensity: 0,
    roughness: 0.35
  })

  const lWhite = []
  const lAlu = []
  const lDark = []
  const lGold = []
  const lOrange = []
  const lWin = []

  addPart(lGold, new THREE.CylinderGeometry(2.85, 2.65, 1.35, 8), 0, 2.05, 0, 0, Math.PI / 8, 0)
  addPart(lDark, new THREE.CylinderGeometry(2.72, 2.45, 0.32, 8), 0, 1.25, 0, 0, Math.PI / 8, 0)
  addPart(lAlu, new THREE.CylinderGeometry(2.92, 2.92, 0.14, 8), 0, 2.75, 0, 0, Math.PI / 8, 0)

  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25
    addPart(lWhite, new THREE.SphereGeometry(0.76, 16, 12), Math.sin(a) * 2.28, 2.08, Math.cos(a) * 2.28, 0, a, 0, 1.1, 0.92, 1.1)
    addPart(lOrange, new THREE.BoxGeometry(0.88, 0.12, 0.88), Math.sin(a) * 2.28, 2.1, Math.cos(a) * 2.28, 0, a, 0)
  }

  addPart(lWhite, new THREE.CylinderGeometry(1.75, 2.25, 1.65, 16), 0, 3.62, -0.1)
  addPart(lWhite, new THREE.CylinderGeometry(1.15, 1.75, 0.55, 16), 0, 4.72, -0.1)
  addPart(lDark, new THREE.CylinderGeometry(0.75, 0.82, 0.22, 16), 0, 5.08, -0.1)
  addPart(lAlu, new THREE.CylinderGeometry(0.035, 0.045, 1.1, 8), -0.65, 5.5, -0.35)
  addPart(lWhite, new THREE.SphereGeometry(0.32, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.5), 0.65, 5.15, -0.35, -0.35, 0.3, 0)

  addPart(lWhite, new THREE.BoxGeometry(1.65, 1.55, 0.95), 0, 3.45, 1.85)
  addPart(lDark, new THREE.BoxGeometry(1.22, 1.32, 0.55), 0, 3.4, 2.06)

  for (const side of [-1, 1]) {
    addPart(lDark, new THREE.BoxGeometry(0.56, 0.34, 0.14), side * 0.72, 4.05, 1.68, -0.26, side * 0.35, 0)
    addPart(lWin, new THREE.BoxGeometry(0.46, 0.24, 0.16), side * 0.72, 4.05, 1.7, -0.26, side * 0.35, 0)
    addPart(lAlu, new THREE.BoxGeometry(0.08, 1.35, 1.65), side * 2.35, 3.55, -0.35, 0, side * 0.15, side * -0.18)
  }

  for (let s = 0; s < 6; s++) {
    const sy = 2.65 - s * 0.38
    const sz = 2.42 + s * 0.22
    addPart(lAlu, new THREE.BoxGeometry(0.78, 0.045, 0.14), 0, sy, sz)
  }
  for (const side of [-0.42, 0.42]) {
    addStrut(lAlu, new THREE.Vector3(side, 2.8, 2.35), new THREE.Vector3(side, 0.65, 3.58), 0.032)
  }

  const plumes = []
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2
    const ex = Math.sin(a) * 2.75
    const ez = Math.cos(a) * 2.75
    addPart(lAlu, new THREE.BoxGeometry(0.75, 0.55, 0.95), ex * 0.88, 1.95, ez * 0.88, 0, a, 0)
    const bellPts = [
      new THREE.Vector2(0.16, 1.65),
      new THREE.Vector2(0.32, 1.25),
      new THREE.Vector2(0.46, 0.78)
    ]
    addPart(lDark, new THREE.LatheGeometry(bellPts, 18), ex, 0, ez)

    const qDark = []
    addRCSQuad(lAlu, qDark, ex * 0.72, 3.85, ez * 0.72, a)
    const m = new THREE.Matrix4().compose(
      new THREE.Vector3(ex * 0.72, 3.85, ez * 0.72),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(0, a, 0)),
      new THREE.Vector3(1, 1, 1)
    )
    for (const g of qDark) lDark.push(prepGeo(g, m))

    const p = createPlume(0.68, 5.8)
    p.group.position.set(ex, 0.82, ez)
    group.add(p.group)
    plumes.push(p)
  }

  for (const [b, m, dusty] of [
    [lWhite, mats.white, true],
    [lAlu, mats.alu, false],
    [lDark, mats.darkMetal, false],
    [lGold, mats.gold, false],
    [lOrange, mats.orange, false],
    [lWin, mats.windowDark, false]
  ]) {
    const mesh = buildMesh(b, m, dusty)
    if (mesh) group.add(mesh)
  }

  const interiorWall = new THREE.Mesh(new THREE.PlaneGeometry(1.06, 1.18), interiorMat)
  interiorWall.position.set(0, 3.4, 2.24)
  group.add(interiorWall)

  const hatchDoor = new THREE.Group()
  const hWhite = []
  const hOrange = []
  addPart(hWhite, new THREE.BoxGeometry(1.14, 1.26, 0.1), 0, 0, 0)
  addPart(hOrange, new THREE.BoxGeometry(0.14, 0.36, 0.13), -0.36, 0, 0.02)
  hatchDoor.add(buildMesh(hWhite, mats.cleanWhite))
  hatchDoor.add(buildMesh(hOrange, mats.orange))
  hatchDoor.position.set(0, 3.4, 2.34)
  group.add(hatchDoor)

  const hatchLight = new THREE.PointLight(0xffa447, 0, 14, 1.8)
  hatchLight.position.set(0, 3.45, 2.75)
  group.add(hatchLight)

  const navPort = new THREE.Mesh(new THREE.SphereGeometry(0.075, 10, 8), mats.navRed)
  navPort.position.set(-2.95, 2.78, 0)
  const navStarboard = new THREE.Mesh(new THREE.SphereGeometry(0.075, 10, 8), mats.navGreen)
  navStarboard.position.set(2.95, 2.78, 0)
  group.add(navPort, navStarboard)

  const legPivots = []
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25
    const holder = new THREE.Group()
    holder.rotation.y = a
    group.add(holder)

    const pivot = new THREE.Group()
    pivot.position.set(0, 1.85, 2.52)
    holder.add(pivot)

    const legAlu = []
    const legDark = []
    const legGold = []
    addStrut(legAlu, new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, -1.76, 1.88), 0.085)
    addStrut(legGold, new THREE.Vector3(0, -0.35, 0.38), new THREE.Vector3(0, -1.45, 1.55), 0.105)
    addStrut(legAlu, new THREE.Vector3(-0.48, 0.42, -0.15), new THREE.Vector3(0, -1.1, 1.18), 0.05)
    addStrut(legAlu, new THREE.Vector3(0.48, 0.42, -0.15), new THREE.Vector3(0, -1.1, 1.18), 0.05)
    addPart(legDark, new THREE.CylinderGeometry(0.46, 0.56, 0.14, 16), 0, -1.78, 1.92)
    pivot.add(buildMesh(legAlu, mats.alu))
    pivot.add(buildMesh(legGold, mats.gold))
    pivot.add(buildMesh(legDark, mats.darkMetal))
    legPivots.push(pivot)
  }

  const engineLight = new THREE.PointLight(0xff9b42, 0, 55, 1.6)
  engineLight.position.set(0, 0.2, 0)
  group.add(engineLight)

  function update(ctx, state) {
    if (!state) return
    const vis = Boolean(state.visible)
    group.visible = vis
    if (!vis) {
      engineLight.intensity = 0
      hatchLight.intensity = 0
      return
    }

    const lx = state.x ?? 0
    const lz = state.z ?? 0
    const alt = state.altitude ?? 0
    group.position.set(lx, heightAt(lx, lz) + alt, lz)

    const deploy = THREE.MathUtils.clamp(state.legs ?? 1, 0, 1)
    const stowedAngle = 1.22
    for (const p of legPivots) {
      p.rotation.x = (1 - deploy) * stowedAngle
    }

    const hatch = THREE.MathUtils.clamp(state.hatch ?? 0, 0, 1)
    hatchDoor.position.x = hatch * 0.98
    hatchDoor.position.z = 2.34 - Math.sin(hatch * Math.PI) * 0.06
    interiorMat.emissiveIntensity = hatch * 3.8
    hatchLight.intensity = hatch * 16.0

    const flame = state.flame ?? 0
    for (let i = 0; i < plumes.length; i++) {
      plumes[i].set(ctx.t + i * 1.37, flame)
    }
    const flick = 0.9 + 0.1 * Math.sin(ctx.t * 53.0)
    engineLight.intensity = flame * 58.0 * flick

    const navPulse = 3.2 + 2.2 * Math.max(0, Math.sin(ctx.t * 3.6))
    mats.navRed.emissiveIntensity = navPulse
    mats.navGreen.emissiveIntensity = navPulse
  }

  return { group, update }
}
