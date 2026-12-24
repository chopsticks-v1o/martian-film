import * as THREE from 'three'
import { WORLD_SIZE, HAB, ASCENT_PAD, MESA, CRATER, PICKUP, routePoint } from '../places.js'

const NEAR_SIZE = 700
const NEAR_HALF = NEAR_SIZE * 0.5
const FADE_WIDTH = 22
const PEBBLE_RADIUS = 40

function hash2(ix, iz) {
  let h = Math.imul(ix, 374761393) + Math.imul(iz, 668265263)
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}

function hash3(ix, iy, iz) {
  let h = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(iz, 2147483647)
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}

function vnoise(x, z) {
  const ix = Math.floor(x)
  const iz = Math.floor(z)
  const fx = x - ix
  const fz = z - iz
  const ux = fx * fx * (3 - 2 * fx)
  const uz = fz * fz * (3 - 2 * fz)
  const a = hash2(ix, iz)
  const b = hash2(ix + 1, iz)
  const c = hash2(ix, iz + 1)
  const d = hash2(ix + 1, iz + 1)
  const ab = a + (b - a) * ux
  const cd = c + (d - c) * ux
  return ab + (cd - ab) * uz
}

function vnoise3(x, y, z) {
  const ix = Math.floor(x)
  const iy = Math.floor(y)
  const iz = Math.floor(z)
  const fx = x - ix
  const fy = y - iy
  const fz = z - iz
  const ux = fx * fx * (3 - 2 * fx)
  const uy = fy * fy * (3 - 2 * fy)
  const uz = fz * fz * (3 - 2 * fz)
  const n000 = hash3(ix, iy, iz)
  const n100 = hash3(ix + 1, iy, iz)
  const n010 = hash3(ix, iy + 1, iz)
  const n110 = hash3(ix + 1, iy + 1, iz)
  const n001 = hash3(ix, iy, iz + 1)
  const n101 = hash3(ix + 1, iy, iz + 1)
  const n011 = hash3(ix, iy + 1, iz + 1)
  const n111 = hash3(ix + 1, iy + 1, iz + 1)
  const nx00 = n000 + (n100 - n000) * ux
  const nx10 = n010 + (n110 - n010) * ux
  const nx01 = n001 + (n101 - n001) * ux
  const nx11 = n011 + (n111 - n011) * ux
  const nxy0 = nx00 + (nx10 - nx00) * uy
  const nxy1 = nx01 + (nx11 - nx01) * uy
  return nxy0 + (nxy1 - nxy0) * uz
}

function fbm(x, z, octaves) {
  let sum = 0
  let amp = 0.5
  let freq = 1
  for (let i = 0; i < octaves; i++) {
    const n = vnoise(x * freq, z * freq) * 2 - 1
    sum += n * amp
    const rx = x * 0.8 - z * 0.6
    const rz = x * 0.6 + z * 0.8
    x = rx
    z = rz
    freq *= 2.03
    amp *= 0.5
  }
  return sum
}

function ridged(x, z, octaves) {
  let sum = 0
  let amp = 0.5
  let freq = 1
  for (let i = 0; i < octaves; i++) {
    const n = 1 - Math.abs(vnoise(x * freq, z * freq) * 2 - 1)
    sum += n * n * amp
    freq *= 2.11
    amp *= 0.5
  }
  return sum
}

function ridged3(x, y, z, octaves) {
  let sum = 0
  let amp = 0.5
  let freq = 1
  for (let i = 0; i < octaves; i++) {
    const n = 1 - Math.abs(vnoise3(x * freq, y * freq, z * freq) * 2 - 1)
    sum += n * n * amp
    const rx = x * 0.8 - z * 0.6
    const rz = x * 0.6 + z * 0.8
    x = rx
    z = rz
    y = y * 0.96 + 1.7
    freq *= 2.07
    amp *= 0.5
  }
  return sum
}

function smoothstep(e0, e1, x) {
  const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)))
  return t * t * (3 - 2 * t)
}

const SMALL_CRATERS = []
for (let i = 0; i < 48; i++) {
  const rx = (hash2(i * 17 + 3, 91) * 2 - 1) * (WORLD_SIZE * 0.45)
  const rz = (hash2(i * 31 + 7, 47) * 2 - 1) * (WORLD_SIZE * 0.45)
  const r = 12 + Math.pow(hash2(i * 53 + 11, 19), 2.1) * 86
  const dHab = Math.hypot(rx - HAB.x, rz - HAB.z)
  const dPad = Math.hypot(rx - ASCENT_PAD.x, rz - ASCENT_PAD.z)
  const dPick = Math.hypot(rx - PICKUP.x, rz - PICKUP.z)
  const dMesa = Math.hypot(rx - MESA.x, rz - MESA.z)
  if (dHab < HAB.flat + r + 52 || dPad < ASCENT_PAD.flat + r + 42 || dPick < PICKUP.flat + r + 52 || dMesa < MESA.r + r + 115) continue
  SMALL_CRATERS.push({
    x: rx,
    z: rz,
    r,
    r2Max: (r * 2.4) * (r * 2.4),
    depth: r * 0.155,
    rim: r * 0.056
  })
}

const DUNE_A = routePoint(0.3)
const DUNE_B = routePoint(0.8)
const DUNE_AX = Array.isArray(DUNE_A) ? DUNE_A[0] : DUNE_A.x
const DUNE_AZ = Array.isArray(DUNE_A) ? DUNE_A[1] : (DUNE_A.z !== undefined ? DUNE_A.z : DUNE_A.y)
const DUNE_BX = Array.isArray(DUNE_B) ? DUNE_B[0] : DUNE_B.x
const DUNE_BZ = Array.isArray(DUNE_B) ? DUNE_B[1] : (DUNE_B.z !== undefined ? DUNE_B.z : DUNE_B.y)
const DUNE_DX = DUNE_BX - DUNE_AX
const DUNE_DZ = DUNE_BZ - DUNE_AZ
const DUNE_LEN2 = DUNE_DX * DUNE_DX + DUNE_DZ * DUNE_DZ

function craterProfile(dist, r, depth, rim) {
  const u = dist / r
  if (u >= 2.4) return 0
  if (u < 1.0) {
    const bowl = (u * u - 1) * depth
    const innerRim = smoothstep(0.65, 1.0, u) * rim
    return bowl + innerRim
  }
  const ejecta = Math.exp(-(u - 1.0) * 2.6) * (1 - smoothstep(1.6, 2.4, u))
  return rim * ejecta
}

function rawHeight(x, z) {
  let h = fbm(x * 0.00125, z * 0.00125, 3) * 7.8
  h += (ridged(x * 0.0042 - 3.4, z * 0.0042 + 6.8, 2) - 0.52) * 3.1
  h += fbm(x * 0.025 + 11.3, z * 0.025 - 7.1, 3) * 1.68
  h += (vnoise(x * 0.11 - 8.4, z * 0.11 + 4.9) * 2 - 1) * 0.34
  h += (vnoise(x * 0.28 + 3.7, z * 0.28 + 9.2) * 2 - 1) * 0.16

  const tSeg = Math.max(0, Math.min(1, ((x - DUNE_AX) * DUNE_DX + (z - DUNE_AZ) * DUNE_DZ) / DUNE_LEN2))
  const px = DUNE_AX + DUNE_DX * tSeg
  const pz = DUNE_AZ + DUNE_DZ * tSeg
  const dBand = Math.hypot(x - px, z - pz)
  const bandMask = (1 - smoothstep(140, 560, dBand)) * (0.25 + 0.75 * Math.sin(tSeg * Math.PI))
  const bgDune = smoothstep(0.15, 0.75, vnoise(x * 0.0018 + 31.1, z * 0.0018 - 14.7)) * 0.35
  const mesaFar = smoothstep(MESA.r * 1.15, MESA.r * 1.75, Math.hypot(x - MESA.x, z - MESA.z))
  const duneStrength = Math.max(bandMask, bgDune) * mesaFar
  if (duneStrength > 0.001) {
    const warp = fbm(x * 0.008, z * 0.008, 2) * 18.5
    const coord = (x * 0.70710678 + z * 0.70710678 + warp) / 46
    const ph = coord - Math.floor(coord)
    const asym = ph < 0.72 ? (ph / 0.72) : (1 - (ph - 0.72) / 0.28)
    const crest = Math.pow(Math.max(0, asym), 1.45)
    const megaripple = Math.sin((x * 0.70710678 + z * 0.70710678 + warp * 0.35) * 0.92) * 0.14
    const amp = 2.0 + 3.1 * vnoise(x * 0.004 - 5.2, z * 0.004 + 8.4)
    h += ((crest - 0.38) * amp + megaripple) * duneStrength
  }

  const mdx = x - MESA.x
  const mdz = z - MESA.z
  const mDist0 = Math.hypot(mdx, mdz)
  if (mDist0 < MESA.r * 2.55) {
    const ca = mDist0 > 1e-4 ? mdx / mDist0 : 1.0
    const sa = mDist0 > 1e-4 ? mdz / mDist0 : 0.0
    const lobeWarp = fbm(ca * 1.45 + 4.1, sa * 1.45 - 1.9, 3) * 115
    const angSpur = ridged(ca * 3.8 - 2.3, sa * 3.8 + 5.7, 3)
    const fineCrenel = ridged(ca * 9.2 + 8.4, sa * 9.2 - 3.1, 2)
    const gully = ridged(mdx * 0.0082 + ca * 0.55, mdz * 0.0082 + sa * 0.55, 3)
    const spurReach = (angSpur - 0.48) * 145 + (fineCrenel - 0.5) * 42
    const effR = Math.max(190, MESA.r + lobeWarp + spurReach - (1 - angSpur) * 38)
    const u = mDist0 / effR
    if (u < 2.05) {
      let mh = 0
      if (u < 0.74) {
        mh = MESA.h + fbm(x * 0.014, z * 0.014, 2) * 3.1 + ridged(x * 0.028, z * 0.028, 3) * 3.8 - smoothstep(0.52, 0.74, u) * 4.5
      } else if (u < 1.38) {
        const s = (u - 0.74) / 0.64
        const upperScarp = 1 - smoothstep(0.0, 0.24, s)
        const midBench = (1 - smoothstep(0.18, 0.56, s)) * 0.54
        const talusApron = Math.pow(Math.max(0, 1 - s), 1.85) * 0.44
        const buttressSpine = Math.pow(Math.max(0, angSpur), 1.65) * Math.sin(Math.min(1, s * 1.15) * Math.PI) * 38
        const chuteCarve = Math.pow(Math.max(0, 1 - gully), 1.6) * 28 * Math.sin(Math.min(1, s) * Math.PI)
        const benchStep = Math.sin(s * 19.0 + fbm(x * 0.01, z * 0.01, 2) * 2.4) * 2.2 * (1 - s)
        mh = MESA.h * Math.min(1.02, upperScarp * 0.44 + midBench + talusApron * 0.36) + buttressSpine - chuteCarve + benchStep
      } else {
        const s2 = 1 - smoothstep(1.38, 2.05, u)
        const outSpur = Math.pow(Math.max(0, angSpur), 2.0) * 22 + gully * 6.5
        mh = s2 * s2 * outSpur
      }
      h += Math.max(0, mh)
    }
  }

  const cdx = x - CRATER.x
  const cdz = z - CRATER.z
  const cDist = Math.hypot(cdx, cdz)
  if (cDist < CRATER.r * 2.5) {
    const cWarp = fbm(cdx * 0.006 + 2.1, cdz * 0.006 - 5.3, 2) * 18
    const cRough = ridged(cdx * 0.018, cdz * 0.018, 2) * 3.8 * smoothstep(CRATER.r * 0.6, CRATER.r * 1.15, cDist) * (1 - smoothstep(CRATER.r * 1.3, CRATER.r * 2.2, cDist))
    h += craterProfile(Math.max(0, cDist + cWarp), CRATER.r, CRATER.depth, CRATER.rim) + cRough
  }

  for (let i = 0; i < SMALL_CRATERS.length; i++) {
    const sc = SMALL_CRATERS[i]
    const dx = x - sc.x
    const dz = z - sc.z
    const d2 = dx * dx + dz * dz
    if (d2 < sc.r2Max) {
      h += craterProfile(Math.sqrt(d2), sc.r, sc.depth, sc.rim)
    }
  }

  return h
}

const RAW_HAB = rawHeight(HAB.x, HAB.z)
const BASE_PAD = rawHeight(ASCENT_PAD.x, ASCENT_PAD.z) - RAW_HAB
const BASE_PICKUP = rawHeight(PICKUP.x, PICKUP.z) - RAW_HAB

function flattenSite(h, x, z, site, targetH) {
  const d = Math.hypot(x - site.x, z - site.z)
  const outer = site.flat * 2.25
  if (d >= outer) return h
  if (d <= site.flat) return targetH
  const w = 1 - smoothstep(site.flat, outer, d)
  return h + (targetH - h) * w
}

export function heightAt(x, z) {
  let h = rawHeight(x, z) - RAW_HAB
  h = flattenSite(h, x, z, HAB, 0)
  h = flattenSite(h, x, z, ASCENT_PAD, BASE_PAD)
  h = flattenSite(h, x, z, PICKUP, BASE_PICKUP)
  return h
}

function fillTerrainGeometry(geo, centerX, centerZ, size, segs) {
  const pos = geo.attributes.position
  const norm = geo.attributes.normal
  const curv = geo.attributes.aCurv
  const pArr = pos.array
  const nArr = norm.array
  const cArr = curv.array
  const cols = segs + 1
  const step = size / segs
  const half = size * 0.5

  for (let iz = 0; iz <= segs; iz++) {
    const wz = centerZ - half + iz * step
    const row = iz * cols
    for (let ix = 0; ix <= segs; ix++) {
      const wx = centerX - half + ix * step
      const idx = (row + ix) * 3
      pArr[idx] = wx - centerX
      pArr[idx + 1] = heightAt(wx, wz)
      pArr[idx + 2] = wz - centerZ
    }
  }

  const twoStep = step * 2
  const curvScale = 1.8 / Math.max(1.2, step * 0.65)
  for (let iz = 0; iz <= segs; iz++) {
    const iz0 = iz > 0 ? iz - 1 : 0
    const iz1 = iz < segs ? iz + 1 : segs
    const dzSpan = (iz1 - iz0) * step
    for (let ix = 0; ix <= segs; ix++) {
      const ix0 = ix > 0 ? ix - 1 : 0
      const ix1 = ix < segs ? ix + 1 : segs
      const dxSpan = (ix1 - ix0) * step
      const vIdx = iz * cols + ix
      const hC = pArr[vIdx * 3 + 1]
      const hL = pArr[(iz * cols + ix0) * 3 + 1]
      const hR = pArr[(iz * cols + ix1) * 3 + 1]
      const hD = pArr[(iz0 * cols + ix) * 3 + 1]
      const hU = pArr[(iz1 * cols + ix) * 3 + 1]
      const nx = (hL - hR) / (dxSpan || twoStep)
      const ny = 1.0
      const nz = (hD - hU) / (dzSpan || twoStep)
      const inv = 1 / Math.hypot(nx, ny, nz)
      const idx = vIdx * 3
      nArr[idx] = nx * inv
      nArr[idx + 1] = ny * inv
      nArr[idx + 2] = nz * inv

      const avgNbr = (hL + hR + hD + hU) * 0.25
      const concavity = Math.max(0, (avgNbr - hC) * curvScale)
      cArr[vIdx] = Math.min(1, concavity)
    }
  }

  pos.needsUpdate = true
  norm.needsUpdate = true
  curv.needsUpdate = true
  geo.computeBoundingSphere()
}

function makeGridGeometry(segs) {
  const geo = new THREE.PlaneGeometry(1, 1, segs, segs)
  geo.rotateX(-Math.PI * 0.5)
  geo.deleteAttribute('uv')
  const vertCount = (segs + 1) * (segs + 1)
  geo.setAttribute('aCurv', new THREE.BufferAttribute(new Float32Array(vertCount), 1))
  return geo
}

function loadHiriseTexture() {
  const fallbackData = new Uint8Array([128, 128, 128, 255])
  const tex = new THREE.DataTexture(fallbackData, 1, 1, THREE.RGBAFormat)
  tex.wrapS = THREE.RepeatWrapping
  tex.wrapT = THREE.RepeatWrapping
  tex.colorSpace = THREE.NoColorSpace
  tex.generateMipmaps = true
  tex.minFilter = THREE.LinearMipmapLinearFilter
  tex.magFilter = THREE.LinearFilter
  tex.needsUpdate = true

  const loader = new THREE.TextureLoader()
  loader.load('/textures/hirise-detail.jpg', (loaded) => {
    loaded.wrapS = THREE.RepeatWrapping
    loaded.wrapT = THREE.RepeatWrapping
    loaded.colorSpace = THREE.NoColorSpace
    loaded.generateMipmaps = true
    loaded.minFilter = THREE.LinearMipmapLinearFilter
    loaded.magFilter = THREE.LinearFilter
    tex.image = loaded.image
    tex.needsUpdate = true
  })

  return tex
}

const TERRAIN_GLSL_COMMON = `
uniform sampler2D uHirise;
varying vec3 vWorldPos;
varying vec3 vWorldNorm;
varying float vCurv;

const mat2 ROT_MACRO = mat2(0.9238795, -0.3826834, 0.3826834, 0.9238795);
const mat2 ROT_MESO  = mat2(0.5403023, 0.8414710, -0.8414710, 0.5403023);
const mat2 ROT_MICRO = mat2(-0.2955202, 0.9553365, -0.9553365, -0.2955202);

vec2 hiriseUV900(vec2 xz) {
  return (ROT_MACRO * xz) * (1.0 / 900.0) + vec2(0.173, 0.619);
}

vec2 hiriseUV70(vec2 xz) {
  return (ROT_MESO * xz) * (1.0 / 70.0) + vec2(0.431, 0.287);
}

vec2 hiriseUV6(vec2 xz) {
  return (ROT_MICRO * xz) * (1.0 / 6.0) + vec2(0.739, 0.113);
}

float sampleHirise(vec2 uv) {
  return texture2D(uHirise, uv).r - 0.5;
}

vec3 sampleHiriseGradAndCurv(vec2 xz, mat2 rot, float invScale, vec2 offset, float epsMeters) {
  vec2 uvC = (rot * xz) * invScale + offset;
  vec2 dUx = (rot * vec2(epsMeters, 0.0)) * invScale;
  vec2 dUz = (rot * vec2(0.0, epsMeters)) * invScale;
  float hC = texture2D(uHirise, uvC).r;
  float hPx = texture2D(uHirise, uvC + dUx).r;
  float hMx = texture2D(uHirise, uvC - dUx).r;
  float hPz = texture2D(uHirise, uvC + dUz).r;
  float hMz = texture2D(uHirise, uvC - dUz).r;
  vec2 grad = vec2(hPx - hMx, hPz - hMz) / (2.0 * epsMeters);
  float lap = (hPx + hMx + hPz + hMz) * 0.25 - hC;
  return vec3(grad, lap);
}

float tHash2(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

vec3 tNoiseD(vec2 x) {
  vec2 i = floor(x);
  vec2 f = fract(x);
  vec2 u = f * f * (3.0 - 2.0 * f);
  vec2 du = 6.0 * f * (1.0 - f);
  float a = tHash2(i);
  float b = tHash2(i + vec2(1.0, 0.0));
  float c = tHash2(i + vec2(0.0, 1.0));
  float d = tHash2(i + vec2(1.0, 1.0));
  float k0 = a;
  float k1 = b - a;
  float k2 = c - a;
  float k3 = a - b - c + d;
  return vec3(
    k0 + k1 * u.x + k2 * u.y + k3 * u.x * u.y,
    du * (vec2(k1, k2) + k3 * u.yx)
  );
}

float tFbm(vec2 p) {
  float s = 0.0;
  float a = 0.5;
  mat2 m = mat2(0.8, -0.6, 0.6, 0.8);
  for (int i = 0; i < 4; i++) {
    s += a * tNoiseD(p).x;
    p = m * p * 2.03;
    a *= 0.5;
  }
  return s;
}

float triFbm(vec3 wp, vec3 wn, float scale) {
  vec3 bw = pow(abs(wn), vec3(4.0));
  bw /= max(bw.x + bw.y + bw.z, 1e-4);
  float xy = tFbm(wp.xy * scale);
  float xz = tFbm(wp.xz * scale);
  float yz = tFbm(wp.yz * scale);
  return xy * bw.z + xz * bw.y + yz * bw.x;
}

vec3 strataPalette(float yCoord, float warp, float micro) {
  float sy = yCoord * 0.21 + warp * 4.6;
  float b1 = sin(sy * 3.14159) * 0.5 + 0.5;
  float b2 = sin(sy * 9.7 + 1.4) * 0.5 + 0.5;
  float b3 = sin(sy * 23.0 + micro * 3.5) * 0.5 + 0.5;
  float thinLedge = smoothstep(0.78, 0.96, b2) * smoothstep(0.45, 0.85, b3);
  float paleBed = smoothstep(0.62, 0.88, b1) * (1.0 - thinLedge);
  float darkSilt = smoothstep(0.18, 0.48, 1.0 - b1);

  vec3 tanSiltstone = vec3(0.315, 0.185, 0.102);
  vec3 buffSandstone = vec3(0.405, 0.258, 0.150);
  vec3 oliveMudstone = vec3(0.228, 0.158, 0.108);
  vec3 greySulfate = vec3(0.268, 0.225, 0.186);
  vec3 basalticLedge = vec3(0.118, 0.098, 0.088);

  vec3 col = mix(tanSiltstone, buffSandstone, paleBed * 0.82);
  col = mix(col, oliveMudstone, darkSilt * 0.62);
  col = mix(col, greySulfate, smoothstep(0.58, 0.82, b3) * 0.36);
  col = mix(col, basalticLedge, thinLedge * 0.76);
  return col;
}
`

function buildTerrainMaterial(isFar, nearCenterUniform, hiriseTex) {
  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.94,
    metalness: 0.0
  })

  mat.customProgramCacheKey = () => (isFar ? 'mars_terrain_far_v3' : 'mars_terrain_near_v3')

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uHirise = { value: hiriseTex }
    if (isFar) {
      shader.uniforms.uNearCenter = nearCenterUniform
    }

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute float aCurv;
        varying vec3 vWorldPos;
        varying vec3 vWorldNorm;
        varying float vCurv;`
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
        vec4 wp4 = modelMatrix * vec4(transformed, 1.0);
        vWorldPos = wp4.xyz;
        vWorldNorm = normalize(mat3(modelMatrix) * objectNormal);
        vCurv = aCurv;`
      )

    const farHeader = isFar
      ? `uniform vec2 uNearCenter;
         float bayerDither(vec2 p) {
           return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715))));
         }`
      : `float bayerDither(vec2 p) {
           return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715))));
         }`

    const farDiscard = isFar
      ? `vec2 dNear = abs(vWorldPos.xz - uNearCenter);
         float boxDist = max(dNear.x, dNear.y);
         float innerEdge = ${(NEAR_HALF - FADE_WIDTH).toFixed(1)};
         float outerEdge = ${NEAR_HALF.toFixed(1)};
         if (boxDist < innerEdge) discard;
         if (boxDist < outerEdge) {
           float keep = (boxDist - innerEdge) / ${FADE_WIDTH.toFixed(1)};
           if (keep < bayerDither(gl_FragCoord.xy)) discard;
         }`
      : ''

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        ${farHeader}
        ${TERRAIN_GLSL_COMMON}`
      )
      .replace(
        '#include <map_fragment>',
        `${farDiscard}
        vec3 wn = normalize(vWorldNorm);
        float slope = 1.0 - clamp(wn.y, 0.0, 1.0);
        float camDistA = length(vViewPosition);

        float hiMacro = sampleHirise(hiriseUV900(vWorldPos.xz));
        float hiMeso = sampleHirise(hiriseUV70(vWorldPos.xz));
        float hiMicro = sampleHirise(hiriseUV6(vWorldPos.xz));

        float wMeso = 1.0 - smoothstep(260.0, 1350.0, camDistA);
        float wMicro = 1.0 - smoothstep(28.0, 145.0, camDistA);

        float macro = clamp(0.5 + hiMacro * 1.15 + (triFbm(vWorldPos, wn, 0.009) - 0.5) * 0.42, 0.0, 1.0);
        float meso = clamp(0.5 + hiMeso * 1.25 * wMeso + (triFbm(vWorldPos + 37.2, wn, 0.085) - 0.5) * 0.55, 0.0, 1.0);
        float grain = clamp(0.5 + hiMicro * 1.15 * wMicro + (triFbm(vWorldPos - 13.7, wn, 0.82) - 0.5) * 0.45, 0.0, 1.0);

        float duneCoord = (vWorldPos.x * 0.7071 + vWorldPos.z * 0.7071 + (macro - 0.5) * 32.0) / 46.0;
        float dunePh = fract(duneCoord);
        float duneAsym = dunePh < 0.72 ? (dunePh / 0.72) : (1.0 - (dunePh - 0.72) / 0.28);
        float duneZone = 1.0 - smoothstep(22.0, 52.0, vWorldPos.y);
        float flatGround = 1.0 - smoothstep(0.08, 0.26, slope);
        float crestFactor = smoothstep(0.62, 0.96, duneAsym) * flatGround * duneZone;
        float troughFactor = (1.0 - smoothstep(0.0, 0.38, duneAsym)) * flatGround * duneZone;

        vec3 regolithBase = vec3(0.30, 0.17, 0.09);
        vec3 warmTanSoil = vec3(0.355, 0.208, 0.116);
        vec3 basaltSand = vec3(0.118, 0.098, 0.086);
        vec3 paleDust = vec3(0.465, 0.312, 0.196);
        vec3 basaltCap = vec3(0.105, 0.090, 0.082);
        vec3 talusScree = vec3(0.215, 0.140, 0.094);

        vec3 baseCol = mix(regolithBase, warmTanSoil, smoothstep(0.28, 0.72, macro));
        float sandPatch = troughFactor * 0.72 + smoothstep(0.12, 0.34, 0.5 - meso) * flatGround * 0.34;
        baseCol = mix(baseCol, basaltSand, clamp(sandPatch, 0.0, 0.80));

        float dustMottle = smoothstep(0.52, 0.82, macro * 0.65 + meso * 0.35) * flatGround * 0.32;
        baseCol = mix(baseCol, paleDust, clamp(crestFactor * 0.48 + dustMottle, 0.0, 0.62));

        vec2 windDir = normalize(vec2(0.80, -0.60));
        vec2 windPerp = vec2(-windDir.y, windDir.x);
        vec2 windUV = vec2(dot(vWorldPos.xz, windDir) * 0.011, dot(vWorldPos.xz, windPerp) * 0.095);
        float windBand = tFbm(windUV + vec2(macro * 1.4, 3.7));
        float microWake = tFbm(vec2(dot(vWorldPos.xz, windDir) * 0.075, dot(vWorldPos.xz, windPerp) * 0.52) + 11.2);
        float leeSlope = clamp(dot(wn.xz, windDir), 0.0, 1.0);
        vec2 dCrater = vWorldPos.xz - vec2(${CRATER.x.toFixed(1)}, ${CRATER.z.toFixed(1)});
        float cAlong = dot(dCrater, windDir);
        float cAcross = abs(dot(dCrater, windPerp));
        float craterTail = smoothstep(${(CRATER.r * 0.75).toFixed(1)}, ${(CRATER.r * 1.25).toFixed(1)}, cAlong)
          * (1.0 - smoothstep(${(CRATER.r * 1.4).toFixed(1)}, ${(CRATER.r * 4.2).toFixed(1)}, cAlong))
          * (1.0 - smoothstep(${(CRATER.r * 0.45).toFixed(1)}, ${(CRATER.r * 1.35).toFixed(1)}, cAcross));

        float brightStreak = smoothstep(0.58, 0.80, windBand) * flatGround * duneZone * 0.28;
        float darkWake = (smoothstep(0.62, 0.84, microWake) * 0.24 + leeSlope * 0.36 + craterTail * 0.50) * (1.0 - smoothstep(0.30, 0.55, slope));
        baseCol = mix(baseCol, paleDust * 0.96, clamp(brightStreak, 0.0, 0.34));
        baseCol = mix(baseCol, basaltSand * 0.94, clamp(darkWake, 0.0, 0.52));

        float strataWarp = (macro - 0.5) * 3.1 + (meso - 0.5) * 0.95;
        vec3 strataCol = strataPalette(vWorldPos.y, strataWarp, grain);

        float distMesa = length(vWorldPos.xz - vec2(${MESA.x.toFixed(1)}, ${MESA.z.toFixed(1)}));
        float mesaZone = 1.0 - smoothstep(${(MESA.r * 0.95).toFixed(1)}, ${(MESA.r * 2.35).toFixed(1)}, distMesa);
        float capRimZone = smoothstep(${(MESA.h * 0.74).toFixed(1)}, ${(MESA.h * 0.93).toFixed(1)}, vWorldPos.y) * mesaZone;
        float talusZone = smoothstep(6.0, 68.0, vWorldPos.y) * (1.0 - smoothstep(78.0, 145.0, vWorldPos.y))
          * smoothstep(0.11, 0.32, slope) * (1.0 - smoothstep(0.42, 0.65, slope));

        float steepMask = smoothstep(0.13, 0.40, slope + (meso - 0.5) * 0.14);
        vec3 cliffCol = strataCol;
        cliffCol = mix(cliffCol, basaltCap * (0.84 + 0.34 * grain), capRimZone * smoothstep(0.10, 0.34, slope) * 0.88);
        cliffCol *= 0.88 + 0.24 * tFbm(vec2(vWorldPos.x + vWorldPos.z, vWorldPos.y * 2.4) * 0.18);

        baseCol = mix(baseCol, cliffCol, steepMask);
        vec3 screeMix = mix(talusScree, basaltCap * 1.18, smoothstep(0.40, 0.72, grain));
        baseCol = mix(baseCol, screeMix, talusZone * 0.68);

        float capTopDust = capRimZone * (1.0 - smoothstep(0.05, 0.22, slope));
        baseCol = mix(baseCol, mix(basaltCap * 1.25, regolithBase, 0.54), capTopDust * 0.58);

        float hiriseTone = 1.0 + hiMacro * 0.22 + hiMeso * 0.26 * wMeso + hiMicro * 0.24 * wMicro;
        baseCol *= clamp(hiriseTone, 0.68, 1.34);

        float pebbleFade = (1.0 - smoothstep(14.0, 62.0, camDistA)) * (1.0 - smoothstep(0.18, 0.42, slope));
        float pebblePitAO = 0.0;
        if (pebbleFade > 0.002) {
          float p1 = tNoiseD(vWorldPos.xz * 8.5 + 3.1).x;
          float p2 = tNoiseD(vWorldPos.xz * 22.7 - 11.7).x;
          float p3 = tNoiseD(vWorldPos.xz * 47.0 + 5.9).x;
          float darkClast = smoothstep(0.70, 0.89, p1) * smoothstep(0.40, 0.84, p2);
          float greyGravel = smoothstep(0.66, 0.88, p2) * smoothstep(0.52, 0.86, p3) * (1.0 - darkClast);
          float paleClast = smoothstep(0.80, 0.94, p3) * (1.0 - darkClast);
          baseCol = mix(baseCol, vec3(0.088, 0.076, 0.068), darkClast * pebbleFade * 0.68);
          baseCol = mix(baseCol, vec3(0.175, 0.145, 0.122), greyGravel * pebbleFade * 0.45);
          baseCol = mix(baseCol, vec3(0.42, 0.285, 0.185), paleClast * pebbleFade * 0.30);
          baseCol *= 1.0 + (p1 - 0.5) * 0.14 * pebbleFade;
          pebblePitAO = smoothstep(0.62, 0.88, p1) * (1.0 - smoothstep(0.72, 0.90, p1)) * pebbleFade * 0.22;
        }

        float mesoLap = 0.0;
        if (wMeso > 0.01) {
          mesoLap = sampleHiriseGradAndCurv(vWorldPos.xz, ROT_MESO, 1.0 / 70.0, vec2(0.431, 0.287), 0.85).z * wMeso;
        }
        float microLap = 0.0;
        if (wMicro > 0.01) {
          microLap = sampleHiriseGradAndCurv(vWorldPos.xz, ROT_MICRO, 1.0 / 6.0, vec2(0.739, 0.113), 0.09).z * wMicro;
        }
        float texCrease = clamp((mesoLap * 4.2 + microLap * 5.5), 0.0, 0.42);
        float curvAO = clamp(1.0 - vCurv * 0.48 - texCrease - pebblePitAO, 0.42, 1.0);

        baseCol *= (0.90 + 0.20 * grain) * mix(1.0, curvAO, 0.62);
        diffuseColor.rgb *= baseCol;`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        float slpR = 1.0 - clamp(normalize(vWorldNorm).y, 0.0, 1.0);
        float hiMicR = sampleHirise(hiriseUV6(vWorldPos.xz));
        float wMicR = 1.0 - smoothstep(28.0, 145.0, length(vViewPosition));
        float capHard = smoothstep(145.0, 185.0, vWorldPos.y) * smoothstep(0.12, 0.38, slpR);
        float dustSoft = (1.0 - smoothstep(0.06, 0.24, slpR)) * 0.04;
        float rockExpose = smoothstep(0.14, 0.56, slpR) * 0.16 + capHard * 0.08;
        roughnessFactor = clamp(0.95 + dustSoft - rockExpose - hiMicR * 0.06 * wMicR, 0.72, 0.99);`
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        float camDist = length(vViewPosition);
        vec3 wnN = normalize(vWorldNorm);
        float slopeN = 1.0 - clamp(wnN.y, 0.0, 1.0);

        float wMacroN = 1.0 - smoothstep(900.0, 3200.0, camDist);
        float wMesoN = 1.0 - smoothstep(180.0, 950.0, camDist);
        float wMicroN = 1.0 - smoothstep(26.0, 135.0, camDist);
        float detailFadeHalf = 1.0 - smoothstep(24.0, 105.0, camDist);
        float pebbleNormFade = (1.0 - smoothstep(12.0, 52.0, camDist)) * (1.0 - smoothstep(0.18, 0.42, slopeN));

        vec2 dHdXZ = vec2(0.0);
        if (wMacroN > 0.002) {
          vec3 g900 = sampleHiriseGradAndCurv(vWorldPos.xz, ROT_MACRO, 1.0 / 900.0, vec2(0.173, 0.619), 5.5);
          dHdXZ += g900.xy * 11.0 * wMacroN;
        }
        if (wMesoN > 0.002) {
          vec3 g70 = sampleHiriseGradAndCurv(vWorldPos.xz, ROT_MESO, 1.0 / 70.0, vec2(0.431, 0.287), 0.48);
          dHdXZ += g70.xy * 1.55 * wMesoN;
        }
        if (wMicroN > 0.002) {
          vec3 g6 = sampleHiriseGradAndCurv(vWorldPos.xz, ROT_MICRO, 1.0 / 6.0, vec2(0.739, 0.113), 0.055);
          dHdXZ += g6.xy * 0.22 * wMicroN;
        }

        if (detailFadeHalf > 0.001) {
          vec3 nRip = tNoiseD(vec2(dot(vWorldPos.xz, vec2(0.7071, 0.7071)) * 3.6, dot(vWorldPos.xz, vec2(-0.7071, 0.7071)) * 0.58));
          vec2 ripGrad = vec2(0.7071 * nRip.y * 3.6 - 0.7071 * nRip.z * 0.58, 0.7071 * nRip.y * 3.6 + 0.7071 * nRip.z * 0.58);
          dHdXZ += ripGrad * 0.028 * detailFadeHalf * (1.0 - smoothstep(0.10, 0.28, slopeN));
        }

        if (pebbleNormFade > 0.001) {
          vec3 nPebA = tNoiseD(vWorldPos.xz * 8.5 + 3.1);
          vec3 nPebB = tNoiseD(vWorldPos.xz * 22.7 - 11.7);
          vec3 nPebC = tNoiseD(vWorldPos.xz * 47.0 + 5.9);
          float clastAmp = smoothstep(0.54, 0.86, nPebA.x);
          dHdXZ += (nPebA.yz * 0.16 * (0.35 + clastAmp) + nPebB.yz * 0.095 + nPebC.yz * 0.045) * pebbleNormFade;
        }

        float cliffBump = smoothstep(0.18, 0.48, slopeN) * wMesoN;
        float dStrataY = 0.0;
        if (cliffBump > 0.002) {
          vec3 n4a = tNoiseD(vWorldPos.xz * 0.25);
          float ledgeFreq = cos(vWorldPos.y * 1.95 + n4a.x * 3.5);
          float crag = tNoiseD(vec2((vWorldPos.x - vWorldPos.z) * 0.35, vWorldPos.y * 0.65)).y;
          dStrataY = (ledgeFreq * 0.24 + crag * 0.18) * cliffBump;
        }

        vec3 surfW = normalize(wnN + vec3(-dHdXZ.x, -dStrataY, -dHdXZ.y));
        normal = normalize((viewMatrix * vec4(surfW, 0.0)).xyz);`
      )
      .replace(
        '#include <aomap_fragment>',
        `#include <aomap_fragment>
        float camDistAO = length(vViewPosition);
        float wMesoAO = 1.0 - smoothstep(220.0, 1100.0, camDistAO);
        float wMicroAO = 1.0 - smoothstep(26.0, 135.0, camDistAO);
        float creaseAO = vCurv * 0.55;
        if (wMesoAO > 0.01) {
          creaseAO += max(0.0, sampleHiriseGradAndCurv(vWorldPos.xz, ROT_MESO, 1.0 / 70.0, vec2(0.431, 0.287), 0.9).z * 3.6) * wMesoAO;
        }
        if (wMicroAO > 0.01) {
          creaseAO += max(0.0, sampleHiriseGradAndCurv(vWorldPos.xz, ROT_MICRO, 1.0 / 6.0, vec2(0.739, 0.113), 0.09).z * 4.8) * wMicroAO;
        }
        float terrainAO = clamp(1.0 - creaseAO, 0.38, 1.0);
        reflectedLight.indirectDiffuse *= terrainAO;
        reflectedLight.directDiffuse *= mix(1.0, terrainAO, 0.35);`
      )
  }

  return mat
}

function makeRockVariantGeometry(seed, smoothedVariant = false) {
  const base = new THREE.SphereGeometry(1, smoothedVariant ? 18 : 15, smoothedVariant ? 13 : 11)
  const nonIdx = base.toNonIndexed()
  base.dispose()

  const pos = nonIdx.attributes.position
  const count = pos.count
  const vertMap = new Map()
  const uniquePos = []
  const vertIndices = new Int32Array(count)

  const sx = 0.78 + hash2(seed, 1) * 0.62
  const sy = 0.42 + hash2(seed, 2) * 0.42
  const sz = 0.74 + hash2(seed, 3) * 0.58
  const shearXY = (hash2(seed, 4) - 0.5) * 0.34
  const shearZY = (hash2(seed, 5) - 0.5) * 0.34

  const planes = []
  const planeCount = smoothedVariant ? 3 : 5
  for (let p = 0; p < planeCount; p++) {
    const theta = hash2(seed * 7 + p, 11) * Math.PI * 2
    const ny = (hash2(seed * 11 + p, 17) - 0.35) * 0.95
    const nr = Math.sqrt(Math.max(0.05, 1 - ny * ny))
    const nx = Math.cos(theta) * nr
    const nz = Math.sin(theta) * nr
    const dist = 0.56 + hash2(seed * 13 + p, 23) * 0.28
    planes.push({ nx, ny, nz, dist })
  }

  const keelAngle = hash2(seed, 29) * Math.PI * 2
  const keelX = Math.cos(keelAngle)
  const keelZ = Math.sin(keelAngle)

  for (let i = 0; i < count; i++) {
    const x = pos.getX(i)
    const y = pos.getY(i)
    const z = pos.getZ(i)
    const key = `${Math.round(x * 10000)}_${Math.round(y * 10000)}_${Math.round(z * 10000)}`
    let uid = vertMap.get(key)
    if (uid === undefined) {
      uid = uniquePos.length
      vertMap.set(key, uid)

      const r1 = ridged3(x * 1.45 + seed * 3.7, y * 1.45 - seed * 2.1, z * 1.45 + seed * 5.3, 3)
      const r2 = ridged3(x * 3.4 - seed * 1.9, y * 3.4 + seed * 4.3, z * 3.4 - seed * 2.7, 2)
      const fluting = ridged3((x * keelX + z * keelZ) * 4.5 + seed, y * 2.2, (-x * keelZ + z * keelX) * 1.4, 2)

      const ventifactKeel = 1.0 - Math.abs(x * (-keelZ) + z * keelX) * (smoothedVariant ? 0.14 : 0.28)
      const ridgeAmp = smoothedVariant ? 0.20 : 0.34
      let disp = 0.80 + r1 * ridgeAmp + r2 * (ridgeAmp * 0.36) + (fluting - 0.5) * 0.08
      disp *= Math.max(0.68, ventifactKeel)

      let px = x * disp
      let py = y * disp
      let pz = z * disp

      for (let p = 0; p < planes.length; p++) {
        const pl = planes[p]
        const dot = px * pl.nx + py * pl.ny + pz * pl.nz
        if (dot > pl.dist) {
          const excess = (dot - pl.dist) * (smoothedVariant ? 0.58 : 0.86)
          px -= pl.nx * excess
          py -= pl.ny * excess
          pz -= pl.nz * excess
        }
      }

      let dx = (px + py * shearXY) * sx
      let dy = py * sy
      let dz = (pz + py * shearZY) * sz
      if (dy < -0.34) dy = -0.34 + (dy + 0.34) * 0.20
      uniquePos.push(new THREE.Vector3(dx, dy, dz))
    }
    vertIndices[i] = uid
  }

  for (let i = 0; i < count; i++) {
    const p = uniquePos[vertIndices[i]]
    pos.setXYZ(i, p.x, p.y, p.z)
  }

  nonIdx.computeVertexNormals()
  const norm = nonIdx.attributes.normal
  const smoothAccum = uniquePos.map(() => new THREE.Vector3())

  for (let i = 0; i < count; i++) {
    smoothAccum[vertIndices[i]].add(new THREE.Vector3(norm.getX(i), norm.getY(i), norm.getZ(i)))
  }
  for (let i = 0; i < smoothAccum.length; i++) {
    smoothAccum[i].normalize()
  }

  const smoothBlend = smoothedVariant ? 0.92 : 0.24
  const colors = new Float32Array(count * 3)
  const tmp = new THREE.Vector3()
  for (let i = 0; i < count; i++) {
    const sN = smoothAccum[vertIndices[i]]
    tmp.set(norm.getX(i), norm.getY(i), norm.getZ(i))
    tmp.lerp(sN, smoothBlend).normalize()
    norm.setXYZ(i, tmp.x, tmp.y, tmp.z)

    const p = uniquePos[vertIndices[i]]
    const upDust = smoothstep(0.08, 0.78, tmp.y)
    const basalCrease = 1.0 - smoothstep(-0.36, 0.02, p.y)
    colors[i * 3] = upDust
    colors[i * 3 + 1] = basalCrease
    colors[i * 3 + 2] = 0.5 + 0.5 * (vnoise3(p.x * 4.2 + seed, p.y * 4.2, p.z * 4.2 - seed) * 2 - 1)
  }

  nonIdx.setAttribute('aRockAttr', new THREE.BufferAttribute(colors, 3))
  nonIdx.computeBoundingSphere()
  return nonIdx
}

function makePebbleGeometry() {
  const base = new THREE.IcosahedronGeometry(1, 1)
  const nonIdx = base.toNonIndexed()
  base.dispose()
  const pos = nonIdx.attributes.position
  const count = pos.count
  const vertMap = new Map()
  const uniquePos = []
  const vertIndices = new Int32Array(count)

  for (let i = 0; i < count; i++) {
    const x = pos.getX(i)
    const y = pos.getY(i)
    const z = pos.getZ(i)
    const key = `${Math.round(x * 1000)}_${Math.round(y * 1000)}_${Math.round(z * 1000)}`
    let uid = vertMap.get(key)
    if (uid === undefined) {
      uid = uniquePos.length
      vertMap.set(key, uid)
      const r = ridged3(x * 1.9 + 4.1, y * 1.9 - 2.3, z * 1.9 + 7.7, 2)
      const d = 0.76 + r * 0.36
      let dy = y * d * 0.58
      if (dy < -0.32) dy = -0.32 + (dy + 0.32) * 0.25
      uniquePos.push(new THREE.Vector3(x * d * 1.08, dy, z * d * 0.92))
    }
    vertIndices[i] = uid
  }

  for (let i = 0; i < count; i++) {
    const p = uniquePos[vertIndices[i]]
    pos.setXYZ(i, p.x, p.y, p.z)
  }
  nonIdx.computeVertexNormals()
  const norm = nonIdx.attributes.normal
  const attrs = new Float32Array(count * 3)
  for (let i = 0; i < count; i++) {
    const ny = norm.getY(i)
    const py = pos.getY(i)
    attrs[i * 3] = smoothstep(0.10, 0.82, ny)
    attrs[i * 3 + 1] = 1.0 - smoothstep(-0.34, 0.04, py)
    attrs[i * 3 + 2] = 0.5
  }
  nonIdx.setAttribute('aRockAttr', new THREE.BufferAttribute(attrs, 3))
  nonIdx.computeBoundingSphere()
  return nonIdx
}

function buildRockMaterial(hiriseTex) {
  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.88,
    metalness: 0.02
  })
  mat.customProgramCacheKey = () => 'mars_rock_inst_v3'
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uHirise = { value: hiriseTex }
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute vec3 aRockAttr;
        varying vec3 vRockWorldPos;
        varying vec3 vRockWorldNorm;
        varying vec3 vRockAttr;`
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
        vec4 rwp = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          rwp = instanceMatrix * rwp;
        #endif
        rwp = modelMatrix * rwp;
        vRockWorldPos = rwp.xyz;
        vec3 rwn = objectNormal;
        #ifdef USE_INSTANCING
          rwn = mat3(instanceMatrix) * rwn;
        #endif
        vRockWorldNorm = normalize(mat3(modelMatrix) * rwn);
        vRockAttr = aRockAttr;`
      )

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform sampler2D uHirise;
        varying vec3 vRockWorldPos;
        varying vec3 vRockWorldNorm;
        varying vec3 vRockAttr;
        float rHash(vec2 p) {
          vec3 p3 = fract(vec3(p.xyx) * 0.1031);
          p3 += dot(p3, p3.yzx + 33.33);
          return fract((p3.x + p3.y) * p3.z);
        }
        float rNoise(vec2 x) {
          vec2 i = floor(x);
          vec2 f = fract(x);
          vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(mix(rHash(i), rHash(i + vec2(1.0, 0.0)), u.x),
                     mix(rHash(i + vec2(0.0, 1.0)), rHash(i + vec2(1.0, 1.0)), u.x), u.y);
        }`
      )
      .replace(
        '#include <map_fragment>',
        `vec3 rwnN = normalize(vRockWorldNorm);
         float grain = rNoise(vRockWorldPos.xz * 9.5 + vRockWorldPos.y * 6.0);
         float vesicle = rNoise(vRockWorldPos.xz * 28.0 - vRockWorldPos.y * 18.0);
         float hiTex = texture2D(uHirise, vRockWorldPos.xz * 0.35 + vRockWorldPos.y * 0.17).r;
         float windward = clamp(dot(rwnN.xz, normalize(vec2(-0.80, 0.60))), 0.0, 1.0);
         float worldUpDust = smoothstep(0.18, 0.80, rwnN.y + windward * 0.18);
         float dustMask = clamp(mix(vRockAttr.x, worldUpDust, 0.68) * (0.75 + 0.45 * hiTex), 0.0, 1.0);

         vec3 darkBasalt = vec3(0.082, 0.072, 0.066) * (0.76 + 0.42 * grain) * (0.84 + 0.24 * vesicle);
         vec3 greyVarnish = vec3(0.128, 0.112, 0.100);
         vec3 basaltCol = mix(darkBasalt, greyVarnish, smoothstep(0.45, 0.85, vRockAttr.z) * 0.42);
         vec3 dustCoat = vec3(0.355, 0.218, 0.126) * (0.90 + 0.20 * hiTex);

         float baseColAO = 1.0 - vRockAttr.y * 0.46;
         diffuseColor.rgb *= mix(basaltCol, dustCoat, dustMask * 0.68) * baseColAO;`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
         vec3 rwnR = normalize(vRockWorldNorm);
         float polish = clamp(dot(rwnR.xz, normalize(vec2(-0.80, 0.60))), 0.0, 1.0) * (1.0 - smoothstep(0.25, 0.75, rwnR.y));
         float dustR = smoothstep(0.25, 0.80, rwnR.y);
         roughnessFactor = clamp(0.86 - polish * 0.18 + dustR * 0.10, 0.64, 0.98);`
      )
      .replace(
        '#include <aomap_fragment>',
        `#include <aomap_fragment>
         float rockBaseAO = clamp(1.0 - vRockAttr.y * 0.55, 0.36, 1.0);
         reflectedLight.indirectDiffuse *= rockBaseAO;
         reflectedLight.directDiffuse *= mix(1.0, rockBaseAO, 0.35);`
      )
  }
  return mat
}

function rockClusterBoost(wx, wz) {
  const dc = Math.hypot(wx - CRATER.x, wz - CRATER.z)
  const craterRimBand = Math.exp(-Math.pow((dc - CRATER.r * 1.06) / (CRATER.r * 0.34), 2))

  const dm = Math.hypot(wx - MESA.x, wz - MESA.z)
  const mesaTalusBand = Math.exp(-Math.pow((dm - MESA.r * 1.12) / (MESA.r * 0.36), 2))

  let smallRim = 0
  for (let i = 0; i < SMALL_CRATERS.length; i++) {
    const sc = SMALL_CRATERS[i]
    const dx = wx - sc.x
    const dz = wz - sc.z
    const d2 = dx * dx + dz * dz
    if (d2 < sc.r2Max) {
      const d = Math.sqrt(d2)
      smallRim = Math.max(smallRim, Math.exp(-Math.pow((d - sc.r * 1.05) / (sc.r * 0.42), 2)) * 0.65)
    }
  }

  const patchClump = smoothstep(0.58, 0.86, vnoise(wx * 0.028 + 5.1, wz * 0.028 - 9.3)) * 0.45
  return Math.min(1.8, craterRimBand * 1.35 + mesaTalusBand * 1.25 + smallRim + patchClump)
}

export function createTerrain({ quality = 'high' } = {}) {
  const group = new THREE.Group()
  const nearCenterUniform = { value: new THREE.Vector2(0, 0) }
  const hiriseTex = loadHiriseTexture()
  let anisoApplied = false

  const farMat = buildTerrainMaterial(true, nearCenterUniform, hiriseTex)
  const nearMat = buildTerrainMaterial(false, nearCenterUniform, hiriseTex)
  const rockMat = buildRockMaterial(hiriseTex)

  const farMesh = new THREE.Mesh(new THREE.BufferGeometry(), farMat)
  farMesh.receiveShadow = true
  farMesh.castShadow = false
  farMesh.frustumCulled = false
  group.add(farMesh)

  const nearMesh = new THREE.Mesh(new THREE.BufferGeometry(), nearMat)
  nearMesh.receiveShadow = true
  nearMesh.castShadow = false
  nearMesh.frustumCulled = false
  group.add(nearMesh)

  const VARIANT_COUNT = 8
  const rockMeshes = []
  const maxTotalHigh = 6800
  const maxPerVariantHigh = Math.ceil(maxTotalHigh / VARIANT_COUNT) + 120
  for (let v = 0; v < VARIANT_COUNT; v++) {
    const isSmoothed = v === 3 || v === 7
    const geo = makeRockVariantGeometry(v * 17 + 9, isSmoothed)
    const im = new THREE.InstancedMesh(geo, rockMat, maxPerVariantHigh)
    im.castShadow = true
    im.receiveShadow = true
    im.frustumCulled = false
    im.count = 0
    rockMeshes.push(im)
    group.add(im)
  }

  const maxPebblesHigh = 5200
  const pebbleGeo = makePebbleGeometry()
  const pebbleMesh = new THREE.InstancedMesh(pebbleGeo, rockMat, maxPebblesHigh)
  pebbleMesh.castShadow = false
  pebbleMesh.receiveShadow = true
  pebbleMesh.frustumCulled = false
  pebbleMesh.count = 0
  group.add(pebbleMesh)

  let builtQuality = null
  let patchCenterX = NaN
  let patchCenterZ = NaN
  let pebbleCenterX = NaN
  let pebbleCenterZ = NaN
  let nearGridStep = NEAR_SIZE / 320

  const dummyMatrix = new THREE.Matrix4()
  const dummyPos = new THREE.Vector3()
  const dummyQuat = new THREE.Quaternion()
  const dummyEuler = new THREE.Euler()
  const dummyScale = new THREE.Vector3()
  const tintColor = new THREE.Color()
  const variantCounts = new Int32Array(VARIANT_COUNT)

  function scatterRocks(cx, cz, q) {
    const totalBudget = q === 'high' ? maxTotalHigh : 2200
    const perVariantCap = Math.min(maxPerVariantHigh, Math.floor(totalBudget / VARIANT_COUNT) + 60)
    variantCounts.fill(0)

    const cellSize = q === 'high' ? 4.1 : 6.9
    const scatterRadius = 225
    const minIx = Math.floor((cx - scatterRadius) / cellSize)
    const maxIx = Math.ceil((cx + scatterRadius) / cellSize)
    const minIz = Math.floor((cz - scatterRadius) / cellSize)
    const maxIz = Math.ceil((cz + scatterRadius) / cellSize)
    const r2Limit = scatterRadius * scatterRadius

    for (let iz = minIz; iz <= maxIz; iz++) {
      for (let ix = minIx; ix <= maxIx; ix++) {
        const wx = (ix + hash2(ix + 11, iz + 23)) * cellSize
        const wz = (iz + hash2(ix + 41, iz + 59)) * cellSize
        const dx = wx - cx
        const dz = wz - cz
        if (dx * dx + dz * dz > r2Limit) continue

        const dHab = Math.hypot(wx - HAB.x, wz - HAB.z)
        if (dHab < 38) continue
        const dPad = Math.hypot(wx - ASCENT_PAD.x, wz - ASCENT_PAD.z)
        if (dPad < 22) continue
        const dPick = Math.hypot(wx - PICKUP.x, wz - PICKUP.z)
        if (dPick < 28) continue

        const boost = rockClusterBoost(wx, wz)
        const spawnThresh = Math.min(0.84, 0.27 + boost * 0.36)
        const hSpawn = hash2(ix * 3 + 1, iz * 7 + 2)
        if (hSpawn > spawnThresh) continue

        const variant = Math.floor(hash2(ix + 97, iz + 13) * VARIANT_COUNT) % VARIANT_COUNT
        if (variantCounts[variant] >= perVariantCap) continue

        const uLaw = Math.max(1e-4, 1.0 - hash2(ix * 19 + 5, iz * 29 + 9) * 0.996)
        const minR = 0.055
        const maxR = 1.15 + boost * 0.75
        let radius = minR * Math.pow(uLaw, -0.52)
        if (radius > maxR) {
          radius = maxR * (0.78 + 0.22 * hash2(ix + 53, iz + 79))
        }

        const gy = heightAt(wx, wz)
        const sink = radius * 0.32
        dummyPos.set(wx, gy + radius * 0.34 - sink, wz)
        dummyEuler.set(
          (hash2(ix + 3, iz + 71) - 0.5) * 0.52,
          hash2(ix + 61, iz + 17) * Math.PI * 2,
          (hash2(ix + 83, iz + 31) - 0.5) * 0.52
        )
        dummyQuat.setFromEuler(dummyEuler)
        const stretchX = 0.82 + hash2(ix + 7, iz + 3) * 0.42
        const stretchY = 0.78 + hash2(ix + 37, iz + 47) * 0.36
        const stretchZ = 0.82 + hash2(ix + 13, iz + 19) * 0.42
        dummyScale.set(radius * 2 * stretchX, radius * 2 * stretchY, radius * 2 * stretchZ)
        dummyMatrix.compose(dummyPos, dummyQuat, dummyScale)

        const slot = variantCounts[variant]++
        const mesh = rockMeshes[variant]
        mesh.setMatrixAt(slot, dummyMatrix)
        const shade = 0.76 + hash2(ix + 101, iz + 107) * 0.44
        const warmShift = hash2(ix + 131, iz + 149)
        tintColor.setRGB(
          shade * (0.96 + warmShift * 0.09),
          shade * (0.95 + warmShift * 0.05),
          shade * 0.93
        )
        mesh.setColorAt(slot, tintColor)
      }
    }

    for (let v = 0; v < VARIANT_COUNT; v++) {
      const mesh = rockMeshes[v]
      mesh.count = variantCounts[v]
      mesh.instanceMatrix.needsUpdate = true
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
    }
  }

  function scatterPebbles(cx, cz, q) {
    const budget = q === 'high' ? maxPebblesHigh : 1500
    const cell = q === 'high' ? 0.92 : 1.65
    const rLimit = PEBBLE_RADIUS
    const r2Limit = rLimit * rLimit
    const minIx = Math.floor((cx - rLimit) / cell)
    const maxIx = Math.ceil((cx + rLimit) / cell)
    const minIz = Math.floor((cz - rLimit) / cell)
    const maxIz = Math.ceil((cz + rLimit) / cell)

    let count = 0
    for (let iz = minIz; iz <= maxIz; iz++) {
      for (let ix = minIx; ix <= maxIx; ix++) {
        if (count >= budget) break
        const hSpawn = hash2(ix * 23 + 17, iz * 41 + 29)
        if (hSpawn > 0.56) continue

        const wx = (ix + hash2(ix + 5, iz + 19)) * cell
        const wz = (iz + hash2(ix + 31, iz + 43)) * cell
        const dx = wx - cx
        const dz = wz - cz
        const d2 = dx * dx + dz * dz
        if (d2 > r2Limit) continue

        const dHab = Math.hypot(wx - HAB.x, wz - HAB.z)
        if (dHab < 16) continue
        const dPad = Math.hypot(wx - ASCENT_PAD.x, wz - ASCENT_PAD.z)
        if (dPad < 14) continue

        const edgeTaper = 1.0 - smoothstep(rLimit * 0.72, rLimit, Math.sqrt(d2))
        if (hash2(ix + 73, iz + 89) > edgeTaper) continue

        const u = Math.max(1e-3, 1.0 - hash2(ix * 13 + 7, iz * 17 + 3) * 0.985)
        const radius = Math.min(0.068, 0.012 * Math.pow(u, -0.44))

        const gy = heightAt(wx, wz)
        dummyPos.set(wx, gy + radius * 0.18, wz)
        dummyEuler.set(
          (hash2(ix + 9, iz + 67) - 0.5) * 0.7,
          hash2(ix + 53, iz + 11) * Math.PI * 2,
          (hash2(ix + 27, iz + 97) - 0.5) * 0.7
        )
        dummyQuat.setFromEuler(dummyEuler)
        const sx = 0.8 + hash2(ix + 3, iz + 5) * 0.5
        const sy = 0.55 + hash2(ix + 7, iz + 11) * 0.45
        const sz = 0.8 + hash2(ix + 13, iz + 17) * 0.5
        dummyScale.set(radius * 2 * sx, radius * 2 * sy, radius * 2 * sz)
        dummyMatrix.compose(dummyPos, dummyQuat, dummyScale)

        pebbleMesh.setMatrixAt(count, dummyMatrix)
        const sh = 0.72 + hash2(ix + 113, iz + 127) * 0.52
        tintColor.setRGB(sh, sh * 0.96, sh * 0.92)
        pebbleMesh.setColorAt(count, tintColor)
        count++
      }
      if (count >= budget) break
    }

    pebbleMesh.count = count
    pebbleMesh.instanceMatrix.needsUpdate = true
    if (pebbleMesh.instanceColor) pebbleMesh.instanceColor.needsUpdate = true
  }

  function rebuildForQuality(q) {
    builtQuality = q
    const farSegs = q === 'high' ? 384 : 256
    const nearSegs = q === 'high' ? 320 : 192
    nearGridStep = NEAR_SIZE / nearSegs

    farMesh.geometry.dispose()
    const fg = makeGridGeometry(farSegs)
    fillTerrainGeometry(fg, 0, 0, WORLD_SIZE, farSegs)
    farMesh.geometry = fg

    nearMesh.geometry.dispose()
    nearMesh.geometry = makeGridGeometry(nearSegs)

    patchCenterX = NaN
    patchCenterZ = NaN
    pebbleCenterX = NaN
    pebbleCenterZ = NaN
  }

  rebuildForQuality(quality === 'low' ? 'low' : 'high')

  function update(ctx) {
    if (!anisoApplied && ctx.renderer && ctx.renderer.capabilities) {
      const maxAniso = ctx.renderer.capabilities.getMaxAnisotropy()
      if (maxAniso > 1) {
        hiriseTex.anisotropy = Math.min(16, maxAniso)
        hiriseTex.needsUpdate = true
      }
      anisoApplied = true
    }

    const q = ctx.quality === 'low' ? 'low' : 'high'
    if (q !== builtQuality) {
      rebuildForQuality(q)
    }

    const camX = ctx.camera.position.x
    const camZ = ctx.camera.position.z
    const dx = camX - patchCenterX
    const dz = camZ - patchCenterZ

    if (Number.isNaN(patchCenterX) || dx * dx + dz * dz > 60 * 60) {
      const snap = nearGridStep * 2
      patchCenterX = Math.round(camX / snap) * snap
      patchCenterZ = Math.round(camZ / snap) * snap
      const nearSegs = q === 'high' ? 320 : 192
      fillTerrainGeometry(nearMesh.geometry, patchCenterX, patchCenterZ, NEAR_SIZE, nearSegs)
      nearMesh.position.set(patchCenterX, 0, patchCenterZ)
      nearCenterUniform.value.set(patchCenterX, patchCenterZ)
      scatterRocks(patchCenterX, patchCenterZ, q)
    }

    const pdx = camX - pebbleCenterX
    const pdz = camZ - pebbleCenterZ
    if (Number.isNaN(pebbleCenterX) || pdx * pdx + pdz * pdz > 10 * 10) {
      pebbleCenterX = Math.round(camX * 0.5) * 2
      pebbleCenterZ = Math.round(camZ * 0.5) * 2
      scatterPebbles(pebbleCenterX, pebbleCenterZ, q)
    }
  }

  return { group, update }
}
