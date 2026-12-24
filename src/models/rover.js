import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { heightAt } from '../world/terrain.js'

const cWhite = new THREE.Color(0xf4f3ef)
const cDust = new THREE.Color(0xd9b48f)
const cTmp = new THREE.Color()

function prepGeo(geo, dustBias = 0) {
  const g = geo.index ? geo.toNonIndexed() : geo.clone()
  g.computeVertexNormals()
  if (g.attributes.uv) g.deleteAttribute('uv')
  const pos = g.attributes.position
  const nrm = g.attributes.normal
  const cols = new Float32Array(pos.count * 3)
  for (let i = 0; i < pos.count; i++) {
    const ny = nrm.getY(i)
    const py = pos.getY(i)
    const d = THREE.MathUtils.clamp(ny * 0.48 + (1.0 - THREE.MathUtils.clamp(py / 2.6, 0, 1)) * 0.42 + dustBias, 0, 0.88)
    cTmp.copy(cWhite).lerp(cDust, d)
    cols[i * 3] = cTmp.r
    cols[i * 3 + 1] = cTmp.g
    cols[i * 3 + 2] = cTmp.b
  }
  g.setAttribute('color', new THREE.BufferAttribute(cols, 3))
  return g
}

function makeBox(w, h, d, x, y, z, rx = 0, ry = 0, rz = 0, dust = 0) {
  const g = new THREE.BoxGeometry(w, h, d)
  if (rx) g.rotateX(rx)
  if (ry) g.rotateY(ry)
  if (rz) g.rotateZ(rz)
  g.translate(x, y, z)
  return prepGeo(g, dust)
}

function makeCyl(rt, rb, h, seg, x, y, z, rx = 0, ry = 0, rz = 0, dust = 0) {
  const g = new THREE.CylinderGeometry(rt, rb, h, seg)
  if (rx) g.rotateX(rx)
  if (ry) g.rotateY(ry)
  if (rz) g.rotateZ(rz)
  g.translate(x, y, z)
  return prepGeo(g, dust)
}

function createMaterials() {
  return {
    white: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.55, metalness: 0.05, vertexColors: true }),
    alu: new THREE.MeshStandardMaterial({ color: 0xc8ccd0, roughness: 0.35, metalness: 1.0 }),
    mli: new THREE.MeshStandardMaterial({ color: 0xc9a14a, roughness: 0.3, metalness: 1.0 }),
    rubber: new THREE.MeshStandardMaterial({ color: 0x1c1b1a, roughness: 0.86, metalness: 0.04 }),
    hazard: new THREE.MeshStandardMaterial({ color: 0xd9581e, roughness: 0.45, metalness: 0.1 }),
    glass: new THREE.MeshPhysicalMaterial({
      color: 0x091017,
      roughness: 0.08,
      metalness: 0.15,
      clearcoat: 1.0,
      clearcoatRoughness: 0.06,
      reflectivity: 0.95,
      envMapIntensity: 1.6
    }),
    solar: new THREE.MeshPhysicalMaterial({
      color: 0x101826,
      roughness: 0.18,
      metalness: 0.35,
      clearcoat: 1.0,
      clearcoatRoughness: 0.1
    }),
    headLens: new THREE.MeshStandardMaterial({
      color: 0xfffaed,
      emissive: 0xffe8b8,
      emissiveIntensity: 0,
      roughness: 0.15
    }),
    tailLens: new THREE.MeshStandardMaterial({
      color: 0x550808,
      emissive: 0xff1e0a,
      emissiveIntensity: 1.2,
      roughness: 0.25
    })
  }
}

function buildHullGeo() {
  const shape = new THREE.Shape()
  shape.moveTo(-2.95, 0.82)
  shape.lineTo(1.95, 0.82)
  shape.lineTo(2.95, 1.12)
  shape.lineTo(3.15, 1.56)
  shape.lineTo(2.45, 2.38)
  shape.lineTo(1.55, 2.58)
  shape.lineTo(-2.55, 2.58)
  shape.lineTo(-3.05, 2.28)
  shape.lineTo(-3.05, 1.02)
  shape.closePath()

  const hull = new THREE.ExtrudeGeometry(shape, {
    depth: 1.96,
    bevelEnabled: true,
    bevelThickness: 0.16,
    bevelSize: 0.14,
    bevelSegments: 3,
    curveSegments: 4
  })
  hull.translate(0, 0, -0.98)
  hull.rotateY(-Math.PI / 2)

  const parts = [prepGeo(hull, 0.05)]

  for (const s of [-1, 1]) {
    parts.push(makeBox(0.14, 0.42, 4.4, s * 1.12, 1.45, -0.25, 0, 0, 0, 0.12))
    parts.push(makeBox(0.28, 0.22, 1.25, s * 1.14, 1.05, 2.05, 0, 0, 0, 0.28))
    parts.push(makeBox(0.28, 0.22, 1.25, s * 1.14, 1.05, -0.25, 0, 0, 0, 0.28))
    parts.push(makeBox(0.28, 0.22, 1.25, s * 1.14, 1.05, -2.25, 0, 0, 0, 0.28))
    parts.push(makeCyl(0.46, 0.46, 0.26, 20, s * 0.56, 1.72, -3.14, Math.PI / 2, 0, 0, 0.1))
    parts.push(makeBox(0.76, 1.18, 0.24, s * 0.56, 1.72, -3.18, 0, 0, 0, 0.08))
  }

  for (let z = -2.1; z <= 1.5; z += 0.9) {
    parts.push(makeBox(2.26, 0.05, 0.06, 0, 2.73, z, 0, 0, 0, -0.05))
    for (const s of [-1, 1]) {
      parts.push(makeBox(0.05, 1.45, 0.06, s * 1.15, 1.82, z, 0, 0, 0, 0.05))
    }
  }

  parts.push(makeBox(1.88, 0.28, 1.45, 0, 2.82, -1.55, 0, 0, 0, 0.02))
  parts.push(makeBox(2.15, 0.24, 0.42, 0, 1.04, 3.12, -0.2, 0, 0, 0.35))

  return mergeGeometries(parts, false)
}

function buildAluGeo() {
  const parts = []
  parts.push(makeBox(1.9, 0.22, 5.6, 0, 0.72, -0.1, 0, 0, 0))
  parts.push(makeCyl(0.045, 0.045, 2.25, 12, 0, 1.12, 3.26, 0, 0, Math.PI / 2))
  parts.push(makeCyl(0.035, 0.035, 2.05, 12, 0, 1.32, 3.22, 0, 0, Math.PI / 2))
  parts.push(makeBox(2.1, 0.14, 0.22, 0, 0.92, -3.18))

  for (let i = 0; i < 11; i++) {
    const z = 0.05 + i * 0.14
    parts.push(makeBox(1.74, 0.04, 0.08, 0, 2.77, z, 0.08, 0, 0))
  }
  parts.push(makeBox(1.82, 0.06, 1.62, 0, 2.74, 0.75))

  for (const s of [-1, 1]) {
    parts.push(makeCyl(0.024, 0.024, 3.8, 8, s * 1.02, 2.82, -0.45, Math.PI / 2, 0, 0))
    for (const rz of [-2.2, -0.9, 0.4, 1.35]) {
      parts.push(makeCyl(0.022, 0.022, 0.14, 8, s * 1.02, 2.76, rz))
    }
    parts.push(makeCyl(0.5, 0.5, 0.08, 22, s * 0.56, 1.72, -3.26, Math.PI / 2, 0, 0))
    for (let b = 0; b < 8; b++) {
      const a = (b / 8) * Math.PI * 2
      parts.push(makeCyl(0.018, 0.018, 0.06, 6, s * 0.56 + Math.cos(a) * 0.46, 1.72 + Math.sin(a) * 0.46, -3.3, Math.PI / 2, 0, 0))
    }
    const hosePts = [
      new THREE.Vector3(s * 1.15, 2.35, -1.2),
      new THREE.Vector3(s * 1.24, 2.15, -1.65),
      new THREE.Vector3(s * 1.22, 1.75, -2.25),
      new THREE.Vector3(s * 1.12, 1.55, -2.75)
    ]
    const hose = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(hosePts), 14, 0.028, 8, false)
    parts.push(prepGeo(hose))

    parts.push(makeCyl(0.11, 0.13, 0.18, 14, s * 0.78, 1.34, 3.12, Math.PI / 2, 0, 0))
  }

  parts.push(makeCyl(0.03, 0.04, 1.15, 10, -0.88, 3.32, -2.35))
  parts.push(makeCyl(0.24, 0.05, 0.14, 16, -0.88, 3.9, -2.35, 0.4, 0.3, 0))
  parts.push(makeBox(0.26, 0.24, 0.28, 0.78, 3.05, 1.55))
  parts.push(makeCyl(0.06, 0.06, 0.08, 14, 0.78, 3.06, 1.7, Math.PI / 2, 0, 0))

  for (let i = 0; i < 5; i++) {
    parts.push(makeCyl(0.018, 0.018, 0.38, 8, 0, 1.05 + i * 0.28, -3.32, 0, 0, Math.PI / 2))
  }

  return mergeGeometries(parts, false)
}

function buildMliGeo() {
  const parts = [
    makeBox(1.68, 0.34, 1.25, 0, 2.86, -1.55),
    makeBox(1.42, 0.32, 0.65, 0, 0.88, -2.85),
    makeCyl(0.18, 0.18, 0.92, 14, -0.95, 1.95, -1.55, Math.PI / 2, 0, 0),
    makeCyl(0.18, 0.18, 0.92, 14, 0.95, 1.95, -1.55, Math.PI / 2, 0, 0)
  ]
  return mergeGeometries(parts, false)
}

function buildHazardGeo() {
  const parts = [
    makeBox(0.46, 0.09, 0.06, -0.78, 1.08, 3.24),
    makeBox(0.46, 0.09, 0.06, 0.78, 1.08, 3.24),
    makeBox(0.42, 0.08, 0.06, -0.78, 0.96, -3.28),
    makeBox(0.42, 0.08, 0.06, 0.78, 0.96, -3.28),
    makeBox(0.03, 0.11, 1.65, -1.16, 1.78, 0.2),
    makeBox(0.03, 0.11, 1.65, 1.16, 1.78, 0.2),
    makeBox(0.03, 0.24, 0.08, -1.16, 2.1, 1.25),
    makeBox(0.03, 0.24, 0.08, 1.16, 2.1, 1.25)
  ]
  return mergeGeometries(parts, false)
}

function buildGlassGeo() {
  const tilt = -Math.atan2(0.7, 0.82)
  const parts = [
    makeBox(0.86, 0.88, 0.06, -0.49, 2.02, 2.78, tilt, -0.06, 0),
    makeBox(0.86, 0.88, 0.06, 0.49, 2.02, 2.78, tilt, 0.06, 0),
    makeBox(0.06, 0.66, 0.74, -1.11, 2.04, 2.12, 0, 0, 0.12),
    makeBox(0.06, 0.66, 0.74, 1.11, 2.04, 2.12, 0, 0, -0.12),
    makeCyl(0.14, 0.14, 0.05, 16, -0.56, 2.04, -3.3, Math.PI / 2, 0, 0),
    makeCyl(0.14, 0.14, 0.05, 16, 0.56, 2.04, -3.3, Math.PI / 2, 0, 0)
  ]
  return mergeGeometries(parts, false)
}

function buildWheelGeometries() {
  const r = 0.54
  const w = 0.44
  const rubberParts = []
  const aluParts = []

  const tirePts = [
    new THREE.Vector2(r - 0.12, -w * 0.46),
    new THREE.Vector2(r - 0.03, -w * 0.5),
    new THREE.Vector2(r, -w * 0.4),
    new THREE.Vector2(r, w * 0.4),
    new THREE.Vector2(r - 0.03, w * 0.5),
    new THREE.Vector2(r - 0.12, w * 0.46)
  ]
  const tire = new THREE.LatheGeometry(tirePts, 28)
  tire.rotateZ(Math.PI / 2)
  rubberParts.push(prepGeo(tire))

  const treads = 18
  for (let i = 0; i < treads; i++) {
    const a = (i / treads) * Math.PI * 2
    for (const side of [-1, 1]) {
      const lug = new THREE.BoxGeometry(w * 0.44, 0.036, 0.055)
      lug.rotateY(side * 0.46)
      lug.translate(side * w * 0.21, r + 0.01, 0)
      lug.rotateX(a)
      rubberParts.push(prepGeo(lug))
    }
  }

  aluParts.push(makeCyl(r - 0.11, r - 0.11, w * 0.78, 22, 0, 0, 0, 0, 0, Math.PI / 2))
  aluParts.push(makeCyl(0.15, 0.15, w * 0.92, 16, 0, 0, 0, 0, 0, Math.PI / 2))
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2
    const sp = new THREE.BoxGeometry(w * 0.84, 0.055, 0.28)
    sp.translate(0, 0, 0.22)
    sp.rotateX(a)
    aluParts.push(prepGeo(sp))
  }

  return {
    rubber: mergeGeometries(rubberParts, false),
    alu: mergeGeometries(aluParts, false),
    radius: r
  }
}

function buildCargoGroup(mats) {
  const group = new THREE.Group()
  const frameParts = []
  const cellParts = []
  const strapParts = []

  for (let i = 0; i < 3; i++) {
    const y = 3.06 + i * 0.09
    frameParts.push(makeBox(1.86, 0.055, 1.48, 0, y, -1.55))
    cellParts.push(makeBox(1.74, 0.062, 1.36, 0, y + 0.004, -1.55))
  }
  for (const sz of [-2.05, -1.05]) {
    strapParts.push(makeBox(1.94, 0.34, 0.055, 0, 3.16, sz))
  }

  const fMesh = new THREE.Mesh(mergeGeometries(frameParts, false), mats.alu)
  const cMesh = new THREE.Mesh(mergeGeometries(cellParts, false), mats.solar)
  const sMesh = new THREE.Mesh(mergeGeometries(strapParts, false), mats.hazard)
  fMesh.castShadow = fMesh.receiveShadow = true
  cMesh.castShadow = cMesh.receiveShadow = true
  sMesh.castShadow = sMesh.receiveShadow = true
  group.add(fMesh, cMesh, sMesh)
  return group
}

function makeStrut(mat) {
  const g = new THREE.CylinderGeometry(0.052, 0.052, 1, 10)
  g.rotateX(Math.PI / 2)
  const m = new THREE.Mesh(g, mat)
  m.castShadow = true
  m.receiveShadow = true
  return m
}

function placeStrut(mesh, ax, ay, az, bx, by, bz) {
  const dx = bx - ax
  const dy = by - ay
  const dz = bz - az
  const len = Math.hypot(dx, dy, dz) || 0.001
  mesh.position.set((ax + bx) * 0.5, (ay + by) * 0.5, (az + bz) * 0.5)
  mesh.scale.set(1, 1, len)
  mesh.lookAt(bx, by, bz)
}

export function createRover() {
  const group = new THREE.Group()
  const chassis = new THREE.Group()
  group.add(chassis)

  const mats = createMaterials()

  const addStatic = (geo, mat) => {
    const m = new THREE.Mesh(geo, mat)
    m.castShadow = true
    m.receiveShadow = true
    chassis.add(m)
    return m
  }

  addStatic(buildHullGeo(), mats.white)
  addStatic(buildAluGeo(), mats.alu)
  addStatic(buildMliGeo(), mats.mli)
  addStatic(buildHazardGeo(), mats.hazard)
  addStatic(buildGlassGeo(), mats.glass)

  const headGeo = mergeGeometries([
    makeCyl(0.095, 0.095, 0.04, 14, -0.78, 1.34, 3.21, Math.PI / 2, 0, 0),
    makeCyl(0.095, 0.095, 0.04, 14, 0.78, 1.34, 3.21, Math.PI / 2, 0, 0)
  ], false)
  const headMesh = new THREE.Mesh(headGeo, mats.headLens)
  chassis.add(headMesh)

  const tailGeo = mergeGeometries([
    makeBox(0.24, 0.09, 0.04, -0.92, 1.24, -3.26),
    makeBox(0.24, 0.09, 0.04, 0.92, 1.24, -3.26)
  ], false)
  const tailMesh = new THREE.Mesh(tailGeo, mats.tailLens)
  chassis.add(tailMesh)

  const spotLights = []
  for (const s of [-1, 1]) {
    const light = new THREE.SpotLight(0xfff0d4, 0, 95, 0.54, 0.55, 1.5)
    light.position.set(s * 0.78, 1.34, 3.24)
    light.target.position.set(s * 0.65, 0.25, 22)
    light.castShadow = false
    chassis.add(light, light.target)
    spotLights.push(light)
  }

  const cargoGroup = buildCargoGroup(mats)
  chassis.add(cargoGroup)

  const wheelData = buildWheelGeometries()
  const wheelDefs = [
    { side: -1, x: -1.3, z: 2.2, idx: 0 },
    { side: -1, x: -1.3, z: -0.15, idx: 1 },
    { side: -1, x: -1.3, z: -2.2, idx: 2 },
    { side: 1, x: 1.3, z: 2.2, idx: 0 },
    { side: 1, x: 1.3, z: -0.15, idx: 1 },
    { side: 1, x: 1.3, z: -2.2, idx: 2 }
  ]

  const wheels = wheelDefs.map(def => {
    const carrier = new THREE.Group()
    carrier.position.set(def.x, wheelData.radius, def.z)

    const knuckle = new THREE.Mesh(makeBox(0.16, 0.26, 0.22, -def.side * 0.16, 0.14, 0), mats.alu)
    knuckle.castShadow = knuckle.receiveShadow = true
    carrier.add(knuckle)

    const spin = new THREE.Group()
    const tire = new THREE.Mesh(wheelData.rubber, mats.rubber)
    const rim = new THREE.Mesh(wheelData.alu, mats.alu)
    tire.castShadow = tire.receiveShadow = true
    rim.castShadow = rim.receiveShadow = true
    spin.add(tire, rim)
    carrier.add(spin)

    group.add(carrier)
    return { ...def, carrier, spin, y: wheelData.radius }
  })

  const suspSides = [-1, 1].map(side => {
    const mainJoint = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.22, 12).rotateZ(Math.PI / 2), mats.alu)
    const bogieJoint = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.085, 0.18, 12).rotateZ(Math.PI / 2), mats.alu)
    mainJoint.castShadow = bogieJoint.castShadow = true
    group.add(mainJoint, bogieJoint)
    const struts = [makeStrut(mats.alu), makeStrut(mats.alu), makeStrut(mats.alu), makeStrut(mats.alu), makeStrut(mats.alu)]
    struts.forEach(st => group.add(st))
    return { side, mainJoint, bogieJoint, struts }
  })

  const vWorld = new THREE.Vector3()
  const vLocalA = new THREE.Vector3()

  function update(ctx, state) {
    if (!state || !state.visible) {
      group.visible = false
      return
    }
    group.visible = true

    const x = state.x || 0
    const z = state.z || 0
    const heading = state.heading || 0
    const sh = Math.sin(heading)
    const ch = Math.cos(heading)

    const baseY = heightAt(x, z)
    group.position.set(x, baseY, z)
    group.rotation.set(0, heading, 0)

    const hw = 1.3
    const hl = 2.2
    const sampleCorner = (lx, lz) => heightAt(x + lx * ch + lz * sh, z - lx * sh + lz * ch)

    const hFL = sampleCorner(-hw, hl)
    const hFR = sampleCorner(hw, hl)
    const hRL = sampleCorner(-hw, -hl)
    const hRR = sampleCorner(hw, -hl)

    const frontH = (hFL + hFR) * 0.5
    const rearH = (hRL + hRR) * 0.5
    const leftH = (hFL + hRL) * 0.5
    const rightH = (hFR + hRR) * 0.5
    const avgCorner = (frontH + rearH) * 0.5

    const pitch = -Math.atan2(frontH - rearH, 4.4)
    const roll = Math.atan2(leftH - rightH, 2.6)

    chassis.rotation.order = 'YXZ'
    chassis.rotation.set(pitch, 0, roll)
    chassis.position.y = (avgCorner - baseY) * 0.85

    const turn = state.wheelTurn || 0
    for (const w of wheels) {
      const wx = x + w.x * ch + w.z * sh
      const wz = z - w.x * sh + w.z * ch
      const wy = heightAt(wx, wz)
      const localY = THREE.MathUtils.clamp(wy - baseY + wheelData.radius, wheelData.radius - 0.42, wheelData.radius + 0.48)
      w.y = localY
      w.carrier.position.set(w.x, localY, w.z)
      w.spin.rotation.x = turn
    }

    chassis.updateMatrix()
    for (const sideObj of suspSides) {
      const s = sideObj.side
      const wf = wheels.find(w => w.side === s && w.idx === 0)
      const wm = wheels.find(w => w.side === s && w.idx === 1)
      const wr = wheels.find(w => w.side === s && w.idx === 2)

      vLocalA.set(s * 1.12, 1.18, 0.55).applyMatrix4(chassis.matrix)
      sideObj.mainJoint.position.copy(vLocalA)

      const bx = s * 1.18
      const by = (wm.y + wr.y) * 0.5 + 0.34
      const bz = (wm.z + wr.z) * 0.5 + 0.08
      sideObj.bogieJoint.position.set(bx, by, bz)

      const elbowX = s * 1.18
      const elbowY = wf.y + 0.36
      const elbowZ = wf.z - 0.38

      placeStrut(sideObj.struts[0], vLocalA.x, vLocalA.y, vLocalA.z, elbowX, elbowY, elbowZ)
      placeStrut(sideObj.struts[1], elbowX, elbowY, elbowZ, s * 1.16, wf.y + 0.12, wf.z)
      placeStrut(sideObj.struts[2], vLocalA.x, vLocalA.y, vLocalA.z, bx, by, bz)
      placeStrut(sideObj.struts[3], bx, by, bz, s * 1.16, wm.y + 0.12, wm.z)
      placeStrut(sideObj.struts[4], bx, by, bz, s * 1.16, wr.y + 0.12, wr.z)
    }

    const cargo = state.cargo || 0
    cargoGroup.visible = cargo > 0.01
    if (cargoGroup.visible) {
      cargoGroup.scale.setScalar(THREE.MathUtils.clamp(cargo, 0.01, 1))
    }

    const hlVal = THREE.MathUtils.clamp(state.headlights || 0, 0, 1)
    mats.headLens.emissiveIntensity = hlVal * 8.0
    for (const light of spotLights) {
      light.visible = hlVal > 0.01
      light.intensity = hlVal * 110
    }
    vWorld.set(0, 0, 0)
  }

  return { group, update }
}
