import * as THREE from 'three'

const PLANET_R = 3389.5
const ATM_H = 88.0
const ATM_R = PLANET_R + ATM_H
const SCALE_H = 11.0

const RAYLEIGH_BETA = [0.00018, 0.00042, 0.00095]
const DUST_EXT_RATIO = [0.86, 0.94, 1.14]
const DUST_SSA = [0.935, 0.805, 0.635]
const SOLAR_E = [4.25, 4.15, 4.05]

const SKY_STATE = {
  sunDir: new THREE.Vector3(0, 0.5, 0.866),
  sunElev: 0.4,
  storm: 0,
  haze: 0.15,
  night: 0
}

function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v
}

function smoothstep(e0, e1, x) {
  const t = clamp01((x - e0) / (e1 - e0))
  return t * t * (3 - 2 * t)
}

function sphereExitDist(px, py, pz, dx, dy, dz, r) {
  const b = px * dx + py * dy + pz * dz
  const c = px * px + py * py + pz * pz - r * r
  const disc = b * b - c
  if (disc < 0) return -1
  return -b + Math.sqrt(disc)
}

function sphereEnterDist(px, py, pz, dx, dy, dz, r) {
  const b = px * dx + py * dy + pz * dz
  const c = px * px + py * py + pz * pz - r * r
  const disc = b * b - c
  if (disc < 0) return -1
  const t0 = -b - Math.sqrt(disc)
  return t0 > 0 ? t0 : -1
}

function chapmanAirMass(cosZenith) {
  const x = PLANET_R / SCALE_H
  if (cosZenith >= 0) {
    return Math.sqrt(x * x * cosZenith * cosZenith + 2 * x + 1) - x * cosZenith
  }
  const sinZ = Math.sqrt(Math.max(0, 1 - cosZenith * cosZenith))
  const rTan = PLANET_R * sinZ
  if (rTan < PLANET_R - 3.5) return 90.0
  const yTan = Math.max(0, rTan - PLANET_R)
  return 2 * Math.sqrt(Math.PI * 0.5 * x) * Math.exp(-yTan / SCALE_H)
}

function evalSunTransmittance(sunElev, haze, storm, out) {
  const tauVert = 0.4 + 0.5 * haze + 4.4 * Math.pow(storm, 1.25)
  const dustBeta0 = tauVert / SCALE_H
  const m = chapmanAirMass(Math.sin(sunElev))
  const effH = SCALE_H * m
  for (let c = 0; c < 3; c++) {
    const ext = RAYLEIGH_BETA[c] + dustBeta0 * DUST_EXT_RATIO[c]
    out[c] = Math.exp(-ext * effH)
  }
  const horizonBlock = smoothstep(-0.045, 0.008, sunElev)
  out[0] *= horizonBlock
  out[1] *= horizonBlock
  out[2] *= horizonBlock
  return out
}

const TMP_DIR = new THREE.Vector3()
const TMP_NIGHT = new THREE.Color()
const TMP_HORIZ = new THREE.Color()
const TMP_GROUND = new THREE.Color()
const TRANS_BUF = [1, 1, 1]

export function skyColorAt(dir, target = new THREE.Color()) {
  TMP_DIR.copy(dir).normalize()
  const sx = SKY_STATE.sunDir.x
  const sy = SKY_STATE.sunDir.y
  const sz = SKY_STATE.sunDir.z
  const storm = SKY_STATE.storm
  const haze = SKY_STATE.haze
  const night = SKY_STATE.night
  const elev = SKY_STATE.sunElev

  const tauVert = 0.4 + 0.5 * haze + 4.4 * Math.pow(storm, 1.25)
  const dustBeta0 = tauVert / SCALE_H

  const dx = TMP_DIR.x
  const dy = Math.max(0.002, TMP_DIR.y)
  const dz = TMP_DIR.z
  const invLen = 1 / Math.sqrt(dx * dx + dy * dy + dz * dz)
  const rdx = dx * invLen
  const rdy = dy * invLen
  const rdz = dz * invLen

  const py0 = PLANET_R + 0.004
  const tMax = Math.min(260, sphereExitDist(0, py0, 0, rdx, rdy, rdz, ATM_R))
  const steps = 5
  const ds = tMax / steps

  const cosT = TMP_DIR.x * sx + TMP_DIR.y * sy + TMP_DIR.z * sz
  const g1 = 0.65
  const g12 = g1 * g1
  const hgMain = (1 - g12) / (12.5663706 * Math.pow(Math.max(0.02, 1 + g12 - 2 * g1 * cosT), 1.5))
  const g2 = -0.22
  const g22 = g2 * g2
  const hgBack = (1 - g22) / (12.5663706 * Math.pow(1 + g22 - 2 * g2 * cosT, 1.5))
  const phaseDust = 0.88 * hgMain + 0.12 * hgBack
  const phaseRay = 0.0596831 * (1 + cosT * cosT)

  let tr0 = 1, tr1 = 1, tr2 = 1
  let sr0 = 0, sr1 = 0, sr2 = 0

  for (let i = 0; i < steps; i++) {
    const t = (i + 0.5) * ds
    const px = rdx * t
    const py = py0 + rdy * t
    const pz = rdz * t
    const r = Math.sqrt(px * px + py * py + pz * pz)
    const h = Math.max(0, r - PLANET_R)
    const rho = Math.exp(-h / SCALE_H)

    const cosZen = (px * sx + py * sy + pz * sz) / r
    const pHit = sphereEnterDist(px, py, pz, sx, sy, sz, PLANET_R - 1.5)
    let shadow = pHit > 0 ? 0 : 1
    if (shadow > 0) {
      const mSun = chapmanAirMass(cosZen) * rho * SCALE_H
      const ms = (1 + storm * 0.42) * Math.exp(-tauVert * 0.22) + storm * 0.14 * smoothstep(-0.14, 0.22, elev)

      for (let c = 0; c < 3; c++) {
        const sigR = RAYLEIGH_BETA[c] * rho
        const extD = dustBeta0 * DUST_EXT_RATIO[c] * rho
        const sigD = extD * DUST_SSA[c]
        const ext = sigR + extD
        const sunAtt = Math.exp(-(RAYLEIGH_BETA[c] + dustBeta0 * DUST_EXT_RATIO[c]) * mSun)
        const stepT = Math.exp(-ext * ds)
        const oneMinusT = 1 - stepT

        const singleS = SOLAR_E[c] * sunAtt * (sigR * phaseRay + sigD * phaseDust)
        const multiS = SOLAR_E[c] * ms * sigD * 0.079577 * DUST_SSA[c] * (0.45 + 0.55 * smoothstep(-0.14, 0.25, cosZen))
        const jOverExt = (singleS + multiS) / Math.max(1e-6, ext)

        if (c === 0) { sr0 += tr0 * jOverExt * oneMinusT; tr0 *= stepT }
        else if (c === 1) { sr1 += tr1 * jOverExt * oneMinusT; tr1 *= stepT }
        else { sr2 += tr2 * jOverExt * oneMinusT; tr2 *= stepT }
      }
    } else {
      const ms = 0.025 * smoothstep(-0.18, 0.08, elev)
      for (let c = 0; c < 3; c++) {
        const sigR = RAYLEIGH_BETA[c] * rho
        const extD = dustBeta0 * DUST_EXT_RATIO[c] * rho
        const sigD = extD * DUST_SSA[c]
        const ext = sigR + extD
        const stepT = Math.exp(-ext * ds)
        const jOverExt = (SOLAR_E[c] * ms * sigD * 0.079577 * DUST_SSA[c]) / Math.max(1e-6, ext)
        if (c === 0) { sr0 += tr0 * jOverExt * (1 - stepT); tr0 *= stepT }
        else if (c === 1) { sr1 += tr1 * jOverExt * (1 - stepT); tr1 *= stepT }
        else { sr2 += tr2 * jOverExt * (1 - stepT); tr2 *= stepT }
      }
    }
  }

  target.setRGB(sr0, sr1, sr2)
  target.multiplyScalar(1 - night * 0.94)

  const horizBand = Math.pow(1 - Math.max(0, TMP_DIR.y), 4.0)
  const nightFloor = smoothstep(0.02, -0.16, elev)
  const nightMix = clamp01(Math.max(night, nightFloor * 0.85))
  TMP_NIGHT.setRGB(0.008, 0.012, 0.021).lerp(TMP_HORIZ.setRGB(0.021, 0.019, 0.026), horizBand)
  target.r += TMP_NIGHT.r * nightMix
  target.g += TMP_NIGHT.g * nightMix
  target.b += TMP_NIGHT.b * nightMix

  if (TMP_DIR.y < 0) {
    const dayLum = smoothstep(-0.14, 0.22, elev) * (1 - night * 0.92)
    TMP_GROUND.setRGB(0.24, 0.115, 0.064).multiplyScalar(0.03 + 0.92 * dayLum * (1 - storm * 0.45))
    TMP_GROUND.r += 0.009 * nightMix
    TMP_GROUND.g += 0.011 * nightMix
    TMP_GROUND.b += 0.016 * nightMix
    target.lerp(TMP_GROUND, clamp01(-TMP_DIR.y * 5.5))
  }

  return target
}

const SKY_VERT = `
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mvPosition;
}
`

const SKY_FRAG = `
uniform vec3 uSunDir;
uniform float uSunElev;
uniform float uStorm;
uniform float uHaze;
uniform float uNight;
uniform float uTime;
uniform float uDrawSun;
uniform int uViewSamples;
uniform int uLightSamples;

varying vec3 vDir;

const float PLANET_R = 3389.5;
const float ATM_R = 3477.5;
const float SCALE_H = 11.0;
const vec3 BETA_R = vec3(0.00018, 0.00042, 0.00095);
const vec3 DUST_EXT = vec3(0.86, 0.94, 1.14);
const vec3 DUST_SSA = vec3(0.935, 0.805, 0.635);
const vec3 SOLAR_E = vec3(4.25, 4.15, 4.05);

float sHash(vec3 p) {
  p = fract(p * 0.3183099 + 0.1);
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}

float sNoise3(vec3 x) {
  vec3 i = floor(x);
  vec3 f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(sHash(i + vec3(0.0, 0.0, 0.0)), sHash(i + vec3(1.0, 0.0, 0.0)), f.x),
        mix(sHash(i + vec3(0.0, 1.0, 0.0)), sHash(i + vec3(1.0, 1.0, 0.0)), f.x), f.y),
    mix(mix(sHash(i + vec3(0.0, 0.0, 1.0)), sHash(i + vec3(1.0, 0.0, 1.0)), f.x),
        mix(sHash(i + vec3(0.0, 1.0, 1.0)), sHash(i + vec3(1.0, 1.0, 1.0)), f.x), f.y),
    f.z
  );
}

float sFbm3(vec3 p) {
  float s = 0.0;
  float a = 0.5;
  for (int i = 0; i < 4; i++) {
    s += a * sNoise3(p);
    p = p * 2.07 + vec3(13.1, 7.7, 5.3);
    a *= 0.5;
  }
  return s;
}

vec3 starLayer(vec3 d, float scale, float thresh, float gain) {
  vec3 grid = d * scale;
  vec3 cell = floor(grid);
  vec3 f = fract(grid) - 0.5;
  float h = sHash(cell);
  if (h < thresh) return vec3(0.0);
  vec3 jitter = vec3(sHash(cell + 11.3), sHash(cell + 27.1), sHash(cell + 43.7)) - 0.5;
  float dist = length(f - jitter * 0.56);
  float core = smoothstep(0.28, 0.015, dist);
  float mag = pow((h - thresh) / (1.0 - thresh), 1.85);
  vec3 tint = mix(vec3(1.0, 0.82, 0.68), vec3(0.76, 0.88, 1.0), sHash(cell + 7.9));
  return tint * core * (0.35 + mag * gain);
}

vec3 milkyWay(vec3 d) {
  vec3 galNormal = normalize(vec3(0.46, 0.52, -0.72));
  float galLat = dot(d, galNormal);
  float band = exp(-galLat * galLat * 18.0);
  float coreDir = clamp(dot(d, normalize(vec3(0.74, 0.22, 0.63))) * 0.5 + 0.5, 0.0, 1.0);
  float clouds = sFbm3(d * 6.5);
  float dustRift = smoothstep(0.42, 0.68, sFbm3(d * 13.0 + 4.2)) * exp(-galLat * galLat * 58.0);
  float glow = band * (0.45 + 0.85 * clouds) * (0.65 + 0.65 * pow(coreDir, 2.0)) * (1.0 - dustRift * 0.65);
  vec3 mwCol = mix(vec3(0.11, 0.13, 0.19), vec3(0.20, 0.17, 0.15), coreDir * 0.55);
  return mwCol * glow * 0.42;
}

float raySphereExit(vec3 p, vec3 dir, float rad) {
  float b = dot(p, dir);
  float c = dot(p, p) - rad * rad;
  float disc = b * b - c;
  if (disc < 0.0) return -1.0;
  return -b + sqrt(disc);
}

float raySphereHit(vec3 p, vec3 dir, float rad) {
  float b = dot(p, dir);
  float c = dot(p, p) - rad * rad;
  float disc = b * b - c;
  if (disc < 0.0) return -1.0;
  float t = -b - sqrt(disc);
  return t > 0.0 ? t : -1.0;
}

float hgPhase(float cosT, float g) {
  float g2 = g * g;
  return (1.0 - g2) / (12.5663706 * pow(max(0.012, 1.0 + g2 - 2.0 * g * cosT), 1.5));
}

void marchSky(vec3 rayDir, vec3 sDir, float tauVert, out vec3 radiance, out vec3 viewTrans) {
  float dustBeta0 = tauVert / SCALE_H;
  vec3 orig = vec3(0.0, PLANET_R + 0.004, 0.0);

  vec3 marchDir = normalize(vec3(rayDir.x, max(0.0015, rayDir.y), rayDir.z));
  float tAtm = min(260.0, raySphereExit(orig, marchDir, ATM_R));
  float ds = tAtm / float(uViewSamples);

  float cosT = dot(rayDir, sDir);
  float pDust = 0.88 * hgPhase(cosT, 0.65) + 0.12 * hgPhase(cosT, -0.22);
  float pTight = hgPhase(cosT, 0.925);
  float pRay = 0.0596831 * (1.0 + cosT * cosT);

  vec3 trans = vec3(1.0);
  vec3 accum = vec3(0.0);

  float msBase = (1.0 + uStorm * 0.42) * exp(-tauVert * 0.22) + uStorm * 0.14 * smoothstep(-0.14, 0.22, uSunElev);

  for (int i = 0; i < 8; i++) {
    if (i >= uViewSamples) break;
    float t = (float(i) + 0.5) * ds;
    vec3 pos = orig + marchDir * t;
    float r = length(pos);
    float h = max(0.0, r - PLANET_R);
    float rho = exp(-h / SCALE_H);

    vec3 sigR = BETA_R * rho;
    vec3 extD = DUST_EXT * (dustBeta0 * rho);
    vec3 sigD = extD * DUST_SSA;
    vec3 ext = sigR + extD;
    vec3 stepT = exp(-ext * ds);

    float planetHit = raySphereHit(pos, sDir, PLANET_R - 1.5);
    vec3 sunTrans = vec3(0.0);

    if (planetHit < 0.0) {
      float tSunAtm = min(220.0, raySphereExit(pos, sDir, ATM_R));
      float lds = tSunAtm / float(uLightSamples);
      float optH = 0.0;
      for (int j = 0; j < 4; j++) {
        if (j >= uLightSamples) break;
        vec3 lpos = pos + sDir * ((float(j) + 0.5) * lds);
        float lh = max(0.0, length(lpos) - PLANET_R);
        optH += exp(-lh / SCALE_H) * lds;
      }
      sunTrans = exp(-(BETA_R + DUST_EXT * dustBeta0) * optH);
    }

    float localSunCos = dot(pos / r, sDir);
    vec3 singleS = SOLAR_E * sunTrans * (sigR * pRay + sigD * pDust);
    vec3 aureoleS = SOLAR_E * sunTrans * sigD * pTight * 0.014 * (1.0 - uStorm * 0.85);
    vec3 multiS = SOLAR_E * msBase * sigD * 0.079577 * DUST_SSA * (0.45 + 0.55 * smoothstep(-0.14, 0.25, localSunCos));

    vec3 jOverExt = (singleS + aureoleS + multiS) / max(vec3(1e-6), ext);
    accum += trans * jOverExt * (vec3(1.0) - stepT);
    trans *= stepT;
  }

  radiance = accum * (1.0 - uNight * 0.94);
  viewTrans = trans;
}

void main() {
  vec3 d = normalize(vDir);
  vec3 sDir = normalize(uSunDir);
  float tauVert = 0.4 + 0.5 * uHaze + 4.4 * pow(uStorm, 1.25);

  vec3 col;
  vec3 viewTrans;
  marchSky(d, sDir, tauVert, col, viewTrans);

  float yClamped = max(0.0, d.y);
  float horizBand = pow(1.0 - yClamped, 4.0);
  float nightFloor = smoothstep(0.02, -0.16, uSunElev);
  float nightAmt = clamp(max(uNight, nightFloor), 0.0, 1.0);

  vec3 nightSky = mix(vec3(0.008, 0.012, 0.021), vec3(0.021, 0.019, 0.026), horizBand);
  col += nightSky * nightAmt;

  float transLum = dot(viewTrans, vec3(0.25, 0.45, 0.30));
  float starVis = nightAmt * smoothstep(0.01, 0.22, d.y) * transLum * (1.0 - uStorm * 0.95);
  if (starVis > 0.004 && uDrawSun > 0.5) {
    col += milkyWay(d) * starVis;
    col += starLayer(d, 210.0, 0.968, 4.2) * starVis;
    col += starLayer(d + vec3(0.17, -0.23, 0.31), 390.0, 0.978, 1.9) * starVis;

    float phAngle = mod(uTime * 0.026 - 2.1, 6.2831853) - 3.1415926;
    vec3 phDir = normalize(vec3(-sin(phAngle), cos(phAngle) * 0.78 + 0.12, 0.34));
    if (phDir.y > 0.02) {
      vec3 upRef = vec3(0.0, 1.0, 0.0);
      vec3 phRight = normalize(cross(upRef, phDir));
      vec3 phUp = cross(phDir, phRight);
      vec2 pLocal = vec2(dot(d - phDir, phRight), dot(d - phDir, phUp));
      vec2 ell = pLocal / vec2(0.0040, 0.0031);
      float r2 = dot(ell, ell);
      if (r2 < 1.15) {
        float mask = 1.0 - smoothstep(0.82, 1.08, sqrt(r2));
        float phaseLit = clamp(0.58 + 0.42 * dot(normalize(vec3(pLocal * 220.0, 0.6)), normalize(vec3(0.7, 0.3, 0.6))), 0.18, 1.0);
        float craterTex = 0.80 + 0.20 * sin(ell.x * 5.0 + 1.2) * cos(ell.y * 4.0);
        vec3 phCol = vec3(0.62, 0.57, 0.52) * phaseLit * craterTex * 1.65 * viewTrans;
        col = mix(col, col * 0.15 + phCol, mask * clamp(starVis * 1.4, 0.0, 1.0));
      }
    }
  }

  float cosT = dot(d, sDir);
  if (uDrawSun > 0.5 && cosT > 0.9999) {
    float angRad = acos(clamp(cosT, -1.0, 1.0));
    float sunRad = 0.00306;
    if (angRad < sunRad * 1.28 && d.y > -0.012) {
      float u = clamp(angRad / sunRad, 0.0, 1.0);
      float mu = sqrt(max(0.0, 1.0 - u * u));
      float limb = 0.36 + 0.64 * pow(mu, 0.55);
      float edgeMask = 1.0 - smoothstep(sunRad * 0.91, sunRad * 1.20, angRad);
      float horizonClip = smoothstep(-0.005, 0.004, d.y);
      vec3 discRad = SOLAR_E * 13.5 * viewTrans;
      col += discRad * limb * edgeMask * horizonClip * (1.0 - uNight * 0.95);
    }
  }

  if (d.y < 0.0) {
    float dayBounce = smoothstep(-0.14, 0.22, uSunElev) * (1.0 - uNight * 0.92);
    vec3 groundCol = vec3(0.24, 0.115, 0.064) * (0.03 + 0.92 * dayBounce * (1.0 - uStorm * 0.45));
    groundCol += vec3(0.009, 0.011, 0.016) * nightAmt;
    col = mix(col, groundCol, smoothstep(0.0, -0.16, d.y));
  }

  gl_FragColor = vec4(max(col, vec3(0.0)), 1.0);
}
`

export function createSky({ quality = 'high', renderer, scene }) {
  const group = new THREE.Group()

  const uniforms = {
    uSunDir: { value: new THREE.Vector3(0, 0.5, 0.866) },
    uSunElev: { value: 0.4 },
    uStorm: { value: 0 },
    uHaze: { value: 0.15 },
    uNight: { value: 0 },
    uTime: { value: 0 },
    uDrawSun: { value: 1.0 },
    uViewSamples: { value: quality === 'low' ? 4 : 8 },
    uLightSamples: { value: quality === 'low' ? 2 : 4 }
  }

  const skyGeo = new THREE.SphereGeometry(9000, 64, 40)
  const skyMat = new THREE.ShaderMaterial({
    vertexShader: SKY_VERT,
    fragmentShader: SKY_FRAG,
    uniforms,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false
  })

  const skyMesh = new THREE.Mesh(skyGeo, skyMat)
  skyMesh.frustumCulled = false
  skyMesh.renderOrder = -1000
  group.add(skyMesh)

  const envUniforms = {
    uSunDir: uniforms.uSunDir,
    uSunElev: uniforms.uSunElev,
    uStorm: uniforms.uStorm,
    uHaze: uniforms.uHaze,
    uNight: uniforms.uNight,
    uTime: uniforms.uTime,
    uDrawSun: { value: 0.0 },
    uViewSamples: { value: 4 },
    uLightSamples: { value: 2 }
  }
  const envScene = new THREE.Scene()
  const envSkyMesh = new THREE.Mesh(
    new THREE.SphereGeometry(50, 32, 20),
    new THREE.ShaderMaterial({
      vertexShader: SKY_VERT,
      fragmentShader: SKY_FRAG,
      uniforms: envUniforms,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false
    })
  )
  envScene.add(envSkyMesh)

  const pmrem = new THREE.PMREMGenerator(renderer)
  pmrem.compileEquirectangularShader()
  let envRT = null
  let lastEnvElev = NaN
  let lastEnvStorm = NaN
  let lastEnvHaze = NaN
  let lastEnvNight = NaN
  let lastEnvTime = NaN

  const light = new THREE.DirectionalLight(0xfff1e0, 3.0)
  light.castShadow = true
  let appliedQuality = null

  function configureShadowQuality(q) {
    if (appliedQuality === q) return
    appliedQuality = q
    const isHigh = q === 'high'
    uniforms.uViewSamples.value = isHigh ? 8 : 4
    uniforms.uLightSamples.value = isHigh ? 4 : 2
    const mapRes = isHigh ? 4096 : 1024
    const halfBox = isHigh ? 60 : 40
    light.shadow.mapSize.set(mapRes, mapRes)
    light.shadow.camera.left = -halfBox
    light.shadow.camera.right = halfBox
    light.shadow.camera.top = halfBox
    light.shadow.camera.bottom = -halfBox
    light.shadow.camera.near = 10
    light.shadow.camera.far = 420
    light.shadow.bias = isHigh ? -0.00035 : -0.0007
    light.shadow.normalBias = isHigh ? 0.025 : 0.045
    light.shadow.camera.updateProjectionMatrix()
    if (light.shadow.map) {
      light.shadow.map.dispose()
      light.shadow.map = null
    }
  }

  configureShadowQuality(quality === 'low' ? 'low' : 'high')
  group.add(light)
  group.add(light.target)

  const hemiLight = new THREE.HemisphereLight(0xd99b66, 0x592b18, 0.55)
  group.add(hemiLight)

  const nightAmbient = new THREE.AmbientLight(0x4a6282, 0.0)
  group.add(nightAmbient)

  if (!scene.fog || !scene.fog.isFogExp2) {
    scene.fog = new THREE.FogExp2(0xc49468, 0.00018)
  }

  const sunDir = new THREE.Vector3()
  const camFwd = new THREE.Vector3()
  const focusPos = new THREE.Vector3()
  const skySampleDir = new THREE.Vector3()
  const zenithSample = new THREE.Color()
  const midSkySample = new THREE.Color()
  const groundSample = new THREE.Color()
  const coolNightSky = new THREE.Color(0.32, 0.42, 0.58)
  const coolNightGround = new THREE.Color(0.14, 0.13, 0.16)
  const copperStormTint = new THREE.Color(0.92, 0.40, 0.16)

  function update(ctx) {
    const q = ctx.quality === 'low' ? 'low' : 'high'
    configureShadowQuality(q)

    const env = ctx.env || {}
    const sunElev = env.sunElev !== undefined ? env.sunElev : 0.4
    const sunAzim = env.sunAzim !== undefined ? env.sunAzim : 0.6
    const storm = clamp01(env.storm || 0)
    const haze = clamp01(env.haze || 0)
    const night = clamp01(env.night || 0)

    const cosEl = Math.cos(sunElev)
    sunDir.set(
      Math.sin(sunAzim) * cosEl,
      Math.sin(sunElev),
      Math.cos(sunAzim) * cosEl
    ).normalize()

    SKY_STATE.sunDir.copy(sunDir)
    SKY_STATE.sunElev = sunElev
    SKY_STATE.storm = storm
    SKY_STATE.haze = haze
    SKY_STATE.night = night

    uniforms.uSunDir.value.copy(sunDir)
    uniforms.uSunElev.value = sunElev
    uniforms.uStorm.value = storm
    uniforms.uHaze.value = haze
    uniforms.uNight.value = night
    uniforms.uTime.value = ctx.t

    skyMesh.position.copy(ctx.camera.position)

    evalSunTransmittance(sunElev, haze, storm, TRANS_BUF)
    const sr = SOLAR_E[0] * TRANS_BUF[0]
    const sg = SOLAR_E[1] * TRANS_BUF[1]
    const sb = SOLAR_E[2] * TRANS_BUF[2]
    const peakCh = Math.max(sr, sg, sb, 1e-5)
    light.color.setRGB(sr / peakCh, sg / peakCh, sb / peakCh)
    if (storm > 0.05) {
      light.color.lerp(copperStormTint, clamp01(storm * 0.55))
    }

    const rawLum = (0.299 * sr + 0.587 * sg + 0.114 * sb) / 4.18
    const sunIntensity = 3.55 * rawLum * (1 - night * 0.96)
    light.intensity = sunIntensity
    light.castShadow = sunIntensity > 0.03

    ctx.camera.getWorldDirection(camFwd)
    focusPos.copy(ctx.camera.position).addScaledVector(camFwd, q === 'high' ? 32 : 22)
    const texelWorld = (q === 'high' ? 120 : 80) / (q === 'high' ? 4096 : 1024)
    focusPos.x = Math.round(focusPos.x / (texelWorld * 4)) * (texelWorld * 4)
    focusPos.z = Math.round(focusPos.z / (texelWorld * 4)) * (texelWorld * 4)

    light.target.position.copy(focusPos)
    light.target.updateMatrixWorld()
    light.position.copy(focusPos).addScaledVector(sunDir, 210)

    const nightStrength = clamp01(Math.max(night, 1 - smoothstep(-0.14, 0.02, sunElev)))

    skySampleDir.set(0, 1, 0)
    skyColorAt(skySampleDir, zenithSample)
    skySampleDir.set(sunDir.x * 0.35, 0.65, sunDir.z * 0.35).normalize()
    skyColorAt(skySampleDir, midSkySample)
    zenithSample.lerp(midSkySample, 0.45)

    const zenithLum = Math.max(0.2126 * zenithSample.r + 0.7152 * zenithSample.g + 0.0722 * zenithSample.b, 1e-4)
    const normScale = 1 / Math.max(0.35, zenithLum)
    hemiLight.color.setRGB(
      Math.min(1.4, zenithSample.r * normScale),
      Math.min(1.4, zenithSample.g * normScale),
      Math.min(1.4, zenithSample.b * normScale)
    )
    hemiLight.color.lerp(coolNightSky, nightStrength)

    const totalDown = sunIntensity * Math.max(0, sunDir.y) + zenithLum * 1.4
    groundSample.setRGB(0.25, 0.125, 0.068).multiplyScalar(clamp01(0.18 + totalDown * 0.32))
    hemiLight.groundColor.copy(groundSample).lerp(coolNightGround, nightStrength)

    const dayHemiInt = clamp01(0.32 + zenithLum * 1.05 + storm * 0.24)
    const nightHemiInt = 0.30
    hemiLight.intensity = dayHemiInt + (nightHemiInt - dayHemiInt) * nightStrength
    nightAmbient.intensity = 0.065 * nightStrength

    skySampleDir.set(camFwd.x, 0.0, camFwd.z)
    if (skySampleDir.lengthSq() < 1e-4) skySampleDir.set(0, 0, 1)
    skySampleDir.normalize()
    skySampleDir.y = 0.012
    skySampleDir.normalize()
    skyColorAt(skySampleDir, scene.fog.color)

    const tauVert = 0.4 + 0.5 * haze + 4.4 * Math.pow(storm, 1.25)
    const camAltKm = Math.max(0, ctx.camera.position.y) * 0.001
    const nearGroundFalloff = Math.exp(-camAltKm / 0.16) * 0.58 + Math.exp(-camAltKm / SCALE_H) * 0.42
    const stormFogWall = Math.pow(storm, 2.05) * 0.0175
    scene.fog.density = (0.000145 * tauVert + stormFogWall) * nearGroundFalloff

    if (!ctx.sun) {
      ctx.sun = { dir: new THREE.Vector3(), color: new THREE.Color(), intensity: 0 }
    }
    ctx.sun.dir.copy(sunDir)
    ctx.sun.color.copy(light.color)
    ctx.sun.intensity = sunIntensity

    const needEnv =
      envRT === null ||
      Math.abs(sunElev - lastEnvElev) > 0.02 ||
      Math.abs(storm - lastEnvStorm) > 0.02 ||
      Math.abs(haze - lastEnvHaze) > 0.04 ||
      Math.abs(night - lastEnvNight) > 0.05 ||
      Math.abs(ctx.t - lastEnvTime) >= 2.0

    if (needEnv) {
      lastEnvElev = sunElev
      lastEnvStorm = storm
      lastEnvHaze = haze
      lastEnvNight = night
      lastEnvTime = ctx.t
      const nextRT = pmrem.fromScene(envScene, 0, 0.1, 100)
      if (envRT) envRT.dispose()
      envRT = nextRT
      scene.environment = envRT.texture
      scene.environmentIntensity = 0.76 + storm * 0.18 + nightStrength * 0.22
    }
  }

  return { group, light, update }
}
