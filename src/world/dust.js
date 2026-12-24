import * as THREE from 'three'
import { heightAt } from './terrain.js'

function hash1(n) {
  let h = Math.imul(n, 747796405) + 2891336453
  h = Math.imul(((h >>> ((h >>> 28) + 4)) ^ h), 277803737)
  return (((h >>> 22) ^ h) >>> 0) / 4294967296
}

function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v
}

function smoothstep(e0, e1, x) {
  const t = clamp01((x - e0) / (e1 - e0))
  return t * t * (3 - 2 * t)
}

function loadHiriseDetail() {
  const loader = new THREE.TextureLoader()
  const tex = loader.load('/textures/hirise-detail.jpg')
  tex.wrapS = THREE.RepeatWrapping
  tex.wrapT = THREE.RepeatWrapping
  tex.generateMipmaps = true
  tex.minFilter = THREE.LinearMipmapLinearFilter
  tex.magFilter = THREE.LinearFilter
  tex.colorSpace = THREE.NoColorSpace
  return tex
}

function makeBillowTexture(size = 128) {
  const data = new Uint8Array(size * size * 4)

  function n2(x, y, s) {
    const xi = Math.floor(x)
    const yi = Math.floor(y)
    const xf = x - xi
    const yf = y - yi
    const u = xf * xf * (3 - 2 * xf)
    const v = yf * yf * (3 - 2 * yf)
    const h00 = hash1(xi * 374761 + yi * 668265 + s)
    const h10 = hash1((xi + 1) * 374761 + yi * 668265 + s)
    const h01 = hash1(xi * 374761 + (yi + 1) * 668265 + s)
    const h11 = hash1((xi + 1) * 374761 + (yi + 1) * 668265 + s)
    return (h00 * (1 - u) + h10 * u) * (1 - v) + (h01 * (1 - u) + h11 * u) * v
  }

  function fbm(x, y, s) {
    let sum = 0
    let amp = 0.5
    let fx = x
    let fy = y
    for (let i = 0; i < 4; i++) {
      sum += amp * n2(fx, fy, s + i * 97)
      const nx = fx * 1.62 - fy * 1.18
      const ny = fx * 1.18 + fy * 1.62
      fx = nx
      fy = ny
      amp *= 0.5
    }
    return sum
  }

  const inv = 1 / (size - 1)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x * inv * 2 - 1
      const v = y * inv * 2 - 1
      const r = Math.sqrt(u * u + v * v)
      const mask = Math.max(0, 1 - r)
      const radial = Math.pow(mask, 1.55)

      const f1 = fbm((u + 1) * 2.6, (v + 1) * 2.6, 13)
      const f2 = fbm((u + 1.3) * 5.2, (v + 0.7) * 5.2, 71)
      const density = clamp01(radial * (0.48 + 0.78 * f1) * (0.72 + 0.45 * f2) * 1.25)

      const eps = 0.06
      const dx = fbm((u + 1 + eps) * 2.6, (v + 1) * 2.6, 13) - fbm((u + 1 - eps) * 2.6, (v + 1) * 2.6, 13)
      const dy = fbm((u + 1) * 2.6, (v + 1 + eps) * 2.6, 13) - fbm((u + 1) * 2.6, (v + 1 - eps) * 2.6, 13)
      const nx = clamp01((-u * 0.65 - dx * 1.4) * 0.5 + 0.5)
      const ny = clamp01((v * 0.65 - dy * 1.4) * 0.5 + 0.5)

      const idx = (y * size + x) * 4
      data[idx] = Math.round(density * 255)
      data[idx + 1] = Math.round(nx * 255)
      data[idx + 2] = Math.round(ny * 255)
      data[idx + 3] = Math.round(clamp01(f2) * 255)
    }
  }

  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat)
  tex.wrapS = THREE.ClampToEdgeWrapping
  tex.wrapT = THREE.ClampToEdgeWrapping
  tex.minFilter = THREE.LinearMipmapLinearFilter
  tex.magFilter = THREE.LinearFilter
  tex.generateMipmaps = true
  tex.colorSpace = THREE.NoColorSpace
  tex.needsUpdate = true
  return tex
}

const SOFT_DEPTH_GLSL = `
  uniform sampler2D uDepthTex;
  uniform float uHasDepth;
  uniform vec2 uResolution;
  uniform float uNear;
  uniform float uFar;

  float linearizeDepth(float d) {
    float z = d * 2.0 - 1.0;
    return (2.0 * uNear * uFar) / max(1e-5, uFar + uNear - z * (uFar - uNear));
  }

  float softDepthFade(float viewZ, float feather) {
    if (uHasDepth < 0.5) return 1.0;
    vec2 sUv = gl_FragCoord.xy / max(vec2(1.0), uResolution);
    float rawD = texture2D(uDepthTex, sUv).x;
    if (rawD >= 0.99999) return 1.0;
    float sceneZ = linearizeDepth(rawD);
    return clamp((sceneZ - viewZ) / max(0.05, feather), 0.0, 1.0);
  }

  float dustPhase(vec3 viewDir, vec3 sunDir, float g) {
    float cosT = dot(viewDir, sunDir);
    float g2 = g * g;
    return (1.0 - g2) / (12.5663706 * pow(max(0.04, 1.0 + g2 - 2.0 * g * cosT), 1.5));
  }
`

function makeDepthUniforms(dummyDepth) {
  return {
    uDepthTex: { value: dummyDepth },
    uHasDepth: { value: 0 },
    uResolution: { value: new THREE.Vector2(1920, 1080) },
    uNear: { value: 0.2 },
    uFar: { value: 12000 }
  }
}

function makeAmbientDust(maxCount, billowTex, hiriseTex, dummyDepth) {
  const seeds = new Float32Array(maxCount * 4)
  for (let i = 0; i < maxCount; i++) {
    const i4 = i * 4
    seeds[i4] = hash1(i * 4 + 1)
    seeds[i4 + 1] = hash1(i * 4 + 2)
    seeds[i4 + 2] = hash1(i * 4 + 3)
    seeds[i4 + 3] = hash1(i * 4 + 4)
  }

  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(maxCount * 3), 3))
  geo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 4))
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 99999)

  const uniforms = {
    uTime: { value: 0 },
    uCamPos: { value: new THREE.Vector3() },
    uStorm: { value: 0 },
    uHaze: { value: 0.1 },
    uPixelRatio: { value: 1 },
    uColor: { value: new THREE.Color(0xc49468) },
    uSunDir: { value: new THREE.Vector3(0, 0.5, 0.86) },
    uSunColor: { value: new THREE.Color(1, 0.9, 0.8) },
    uSunInt: { value: 2.0 },
    uAlpha: { value: 0.1 },
    uBillow: { value: billowTex },
    uHirise: { value: hiriseTex },
    ...makeDepthUniforms(dummyDepth),
    ...THREE.UniformsLib.fog
  }

  const mat = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    fog: true,
    vertexShader: `
      attribute vec4 aSeed;
      uniform float uTime;
      uniform vec3 uCamPos;
      uniform float uStorm;
      uniform float uPixelRatio;

      varying float vFade;
      varying float vViewZ;
      varying vec3 vWorldDir;
      varying float vRot;
      varying float vSeed;
      varying vec2 vWorldXZ;
      #include <fog_pars_vertex>

      void main() {
        float box = 175.0;
        vec3 wind = vec3(2.8 + uStorm * 28.0, -0.22 + sin(aSeed.w * 6.283 + uTime * 0.65) * (0.35 + uStorm * 1.9), 2.3 + uStorm * 23.0);
        vec3 base = aSeed.xyz * box;
        vec3 drift = base + wind * uTime;
        drift.x += sin(uTime * 1.05 + aSeed.y * 12.0) * (0.7 + uStorm * 2.8);
        drift.z += cos(uTime * 0.88 + aSeed.x * 12.0) * (0.7 + uStorm * 2.8);

        vec3 rel = mod(drift - uCamPos + box * 0.5, box) - box * 0.5;
        vec3 worldP = uCamPos + rel;

        vec4 mvPosition = viewMatrix * vec4(worldP, 1.0);
        gl_Position = projectionMatrix * mvPosition;

        vViewZ = -mvPosition.z;
        float dist = length(mvPosition.xyz);
        vWorldDir = rel / max(0.001, length(rel));
        vWorldXZ = worldP.xz;

        float nearFade = smoothstep(1.4, 9.5, dist);
        float boxEdge = 1.0 - smoothstep(box * 0.35, box * 0.49, max(max(abs(rel.x), abs(rel.y)), abs(rel.z)));
        vFade = nearFade * boxEdge;
        vSeed = aSeed.w;
        vRot = aSeed.z * 6.2831853 + uTime * (aSeed.x - 0.5) * (0.35 + uStorm * 0.8);

        float baseSize = mix(22.0, 118.0, uStorm) * (0.5 + aSeed.w * 1.15);
        gl_PointSize = clamp(baseSize * uPixelRatio * (32.0 / max(1.5, vViewZ)), 2.0, 250.0);

        #include <fog_vertex>
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform float uSunInt;
      uniform float uAlpha;
      uniform float uStorm;
      uniform sampler2D uBillow;
      uniform sampler2D uHirise;

      varying float vFade;
      varying float vViewZ;
      varying vec3 vWorldDir;
      varying float vRot;
      varying float vSeed;
      varying vec2 vWorldXZ;

      ${SOFT_DEPTH_GLSL}
      #include <fog_pars_fragment>

      void main() {
        if (vFade <= 0.002) discard;
        vec2 p = gl_PointCoord - 0.5;
        if (dot(p, p) > 0.25) discard;

        float cs = cos(vRot);
        float sn = sin(vRot);
        vec2 ruv = vec2(p.x * cs - p.y * sn, p.x * sn + p.y * cs) + 0.5;

        vec4 bTex = texture2D(uBillow, ruv);
        float detail = texture2D(uHirise, ruv * 0.45 + vWorldXZ * 0.0025).r;
        float shape = bTex.r * mix(0.75, 1.22, detail);

        float depthSoft = softDepthFade(vViewZ, mix(2.2, 6.5, uStorm));
        float a = shape * vFade * depthSoft * uAlpha * (0.55 + 0.45 * vSeed);
        if (a < 0.002) discard;

        float ph = dustPhase(normalize(vWorldDir), normalize(uSunDir), 0.64);
        vec2 billowN = bTex.gb * 2.0 - 1.0;
        float selfShade = 0.68 + 0.32 * clamp(billowN.y * 0.7 + 0.3, 0.0, 1.0);
        vec3 scatter = uSunColor * min(2.4, ph * 1.85) * clamp(uSunInt * 0.28, 0.0, 1.4);
        vec3 col = uColor * selfShade + scatter * (1.0 - uStorm * 0.45);

        gl_FragColor = vec4(col, clamp(a, 0.0, 0.88));
        #include <fog_fragment>
      }
    `
  })

  const points = new THREE.Points(geo, mat)
  points.frustumCulled = false
  points.renderOrder = 10
  return { points, geo, uniforms }
}

function makeSaltationStreamers(maxCount, hiriseTex, dummyDepth) {
  const quadGeo = new THREE.PlaneGeometry(1, 1)
  const instGeo = new THREE.InstancedBufferGeometry()
  instGeo.index = quadGeo.index
  instGeo.attributes.position = quadGeo.attributes.position
  instGeo.attributes.uv = quadGeo.attributes.uv

  const seeds = new Float32Array(maxCount * 4)
  for (let i = 0; i < maxCount; i++) {
    const i4 = i * 4
    seeds[i4] = hash1(i * 5 + 301)
    seeds[i4 + 1] = hash1(i * 5 + 302)
    seeds[i4 + 2] = hash1(i * 5 + 303)
    seeds[i4 + 3] = hash1(i * 5 + 304)
  }
  instGeo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 4))
  instGeo.instanceCount = maxCount
  instGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 99999)

  const baseOffsets = new Float32Array(maxCount * 3)
  const offsetAttr = new THREE.InstancedBufferAttribute(baseOffsets, 3)
  offsetAttr.setUsage(THREE.DynamicDrawUsage)
  instGeo.setAttribute('aGroundPos', offsetAttr)

  const uniforms = {
    uTime: { value: 0 },
    uCamPos: { value: new THREE.Vector3() },
    uWindDir: { value: new THREE.Vector3(0.7071, 0, 0.7071) },
    uStorm: { value: 0 },
    uAlpha: { value: 0 },
    uColor: { value: new THREE.Color(0xc49468) },
    uSunDir: { value: new THREE.Vector3(0, 0.5, 0.86) },
    uSunColor: { value: new THREE.Color(1, 0.9, 0.8) },
    uSunInt: { value: 2.0 },
    uHirise: { value: hiriseTex },
    ...makeDepthUniforms(dummyDepth),
    ...THREE.UniformsLib.fog
  }

  const mat = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    fog: true,
    vertexShader: `
      attribute vec4 aSeed;
      attribute vec3 aGroundPos;
      uniform float uTime;
      uniform vec3 uCamPos;
      uniform vec3 uWindDir;
      uniform float uStorm;

      varying vec2 vUv;
      varying float vFade;
      varying float vViewZ;
      varying vec3 vWorldDir;
      varying float vSeed;
      #include <fog_pars_vertex>

      void main() {
        vUv = uv;
        vSeed = aSeed.w;

        float len = (4.5 + aSeed.x * 9.5) * (0.7 + uStorm * 0.75);
        float height = (0.32 + aSeed.y * 0.78) * (0.65 + uStorm * 0.65);

        vec3 toCam = normalize(uCamPos - aGroundPos);
        vec3 upAxis = normalize(cross(uWindDir, cross(toCam, uWindDir)) + vec3(0.0, 0.55, 0.0));

        vec3 worldP = aGroundPos + uWindDir * (position.x * len) + upAxis * ((position.y + 0.35) * height);

        vec4 mvPosition = viewMatrix * vec4(worldP, 1.0);
        gl_Position = projectionMatrix * mvPosition;

        vViewZ = -mvPosition.z;
        vec3 rel = worldP - uCamPos;
        float dist = length(rel);
        vWorldDir = rel / max(0.01, dist);

        float nearF = smoothstep(1.5, 6.0, dist);
        float farF = 1.0 - smoothstep(32.0, 52.0, dist);
        vFade = nearF * farF;

        #include <fog_vertex>
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uStorm;
      uniform float uAlpha;
      uniform vec3 uColor;
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform float uSunInt;
      uniform sampler2D uHirise;

      varying vec2 vUv;
      varying float vFade;
      varying float vViewZ;
      varying vec3 vWorldDir;
      varying float vSeed;

      ${SOFT_DEPTH_GLSL}
      #include <fog_pars_fragment>

      void main() {
        if (vFade <= 0.002) discard;

        float scroll = uTime * (1.8 + uStorm * 2.6) + vSeed * 7.3;
        float streak1 = texture2D(uHirise, vec2(vUv.x * 0.55 - scroll * 0.22, vUv.y * 1.4 + vSeed)).r;
        float streak2 = texture2D(uHirise, vec2(vUv.x * 1.15 - scroll * 0.38, vUv.y * 2.6 - vSeed * 1.7)).r;
        float wisp = smoothstep(0.28, 0.78, streak1 * 0.62 + streak2 * 0.38);

        float endTaper = sin(vUv.x * 3.14159265);
        endTaper *= endTaper;
        float vertTaper = smoothstep(0.0, 0.22, vUv.y) * pow(1.0 - vUv.y, 1.45);

        float dSoft = softDepthFade(vViewZ, 0.85);
        float a = wisp * endTaper * vertTaper * vFade * dSoft * uAlpha;
        if (a < 0.003) discard;

        float ph = dustPhase(normalize(vWorldDir), normalize(uSunDir), 0.68);
        vec3 scatter = uSunColor * min(2.2, ph * 1.9) * clamp(uSunInt * 0.3, 0.0, 1.3);
        vec3 col = uColor * (0.85 + 0.3 * streak1) + scatter * 0.75;

        gl_FragColor = vec4(col, clamp(a, 0.0, 0.82));
        #include <fog_fragment>
      }
    `
  })

  const mesh = new THREE.Mesh(instGeo, mat)
  mesh.frustumCulled = false
  mesh.visible = false
  mesh.renderOrder = 9
  return { mesh, instGeo, baseOffsets, offsetAttr, seeds, uniforms, maxCount }
}

function makeStormWall(hiriseTex) {
  const layerCount = 9
  const group = new THREE.Group()
  const layers = []

  const sharedUniforms = {
    uTime: { value: 0 },
    uColorLit: { value: new THREE.Color(0.76, 0.48, 0.28) },
    uColorMid: { value: new THREE.Color(0.46, 0.25, 0.14) },
    uColorCore: { value: new THREE.Color(0.16, 0.075, 0.042) },
    uSunSide: { value: 0.3 },
    uOpacity: { value: 0 },
    uHirise: { value: hiriseTex },
    ...THREE.UniformsLib.fog
  }

  for (let i = 0; i < layerCount; i++) {
    const tierNorm = i / (layerCount - 1)
    const width = 6200 - tierNorm * 900
    const height = 1050 - tierNorm * 320
    const geo = new THREE.PlaneGeometry(width, height, 24, 6)
    const pos = geo.attributes.position
    for (let v = 0; v < pos.count; v++) {
      const vx = pos.getX(v)
      const vy = pos.getY(v)
      const uNorm = vx / (width * 0.5)
      const vNorm = vy / height + 0.5
      const curveZ = -uNorm * uNorm * 420 + Math.sin(vNorm * Math.PI) * 85
      pos.setZ(v, curveZ)
    }
    geo.computeVertexNormals()

    const mat = new THREE.ShaderMaterial({
      uniforms: {
        ...sharedUniforms,
        uSeed: { value: i * 19.7 + 3.4 },
        uTier: { value: tierNorm },
        uLayerAlpha: { value: 0.52 + (1 - tierNorm) * 0.38 }
      },
      transparent: true,
      depthWrite: false,
      fog: true,
      side: THREE.DoubleSide,
      vertexShader: `
        varying vec2 vUv;
        #include <fog_pars_vertex>
        void main() {
          vUv = uv;
          vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform float uSeed;
        uniform float uTier;
        uniform float uOpacity;
        uniform float uLayerAlpha;
        uniform float uSunSide;
        uniform vec3 uColorLit;
        uniform vec3 uColorMid;
        uniform vec3 uColorCore;
        uniform sampler2D uHirise;
        varying vec2 vUv;
        #include <fog_pars_fragment>

        float wHash(vec2 p) {
          vec3 p3 = fract(vec3(p.xyx) * 0.1031);
          p3 += dot(p3, p3.yzx + 33.33);
          return fract((p3.x + p3.y) * p3.z);
        }
        float wNoise(vec2 x) {
          vec2 i = floor(x);
          vec2 f = fract(x);
          vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(mix(wHash(i), wHash(i + vec2(1.0, 0.0)), u.x),
                     mix(wHash(i + vec2(0.0, 1.0)), wHash(i + vec2(1.0, 1.0)), u.x), u.y);
        }
        float wBillow(vec2 p) {
          float s = 0.0;
          float a = 0.52;
          mat2 m = mat2(0.8, -0.6, 0.6, 0.8);
          for (int i = 0; i < 5; i++) {
            float n = wNoise(p);
            float ridge = 1.0 - abs(n * 2.0 - 1.0);
            s += a * mix(n, ridge * ridge, 0.58);
            p = m * p * 2.05;
            a *= 0.5;
          }
          return s;
        }

        void main() {
          float rollY = -uTime * (0.045 + uTier * 0.025);
          float driftX = uTime * 0.018 * (1.0 - uTier * 0.5);
          vec2 baseP = vec2(vUv.x * 6.8 + uSeed + driftX, vUv.y * 2.1 + rollY);

          float lobeMacro = wBillow(baseP * 0.65);
          float lobeMid = wBillow(baseP * 1.45 + vec2(4.2, -rollY * 0.6));
          float hiDet = texture2D(uHirise, baseP * 0.42 + vec2(0.0, rollY * 0.4)).r;

          float noseCurve = sin(clamp(vUv.y * 2.6, 0.0, 3.14159)) * 0.12;
          float towerHeight = 0.36 + (1.0 - uTier) * 0.34 + lobeMacro * 0.42 + noseCurve;
          float crestMask = 1.0 - smoothstep(towerHeight - 0.14, towerHeight + 0.07, vUv.y);

          float baseFade = smoothstep(0.0, 0.06, vUv.y);
          float sideFade = smoothstep(0.0, 0.16, vUv.x) * (1.0 - smoothstep(0.84, 1.0, vUv.x));

          float turb = lobeMacro * 0.55 + lobeMid * 0.33 + hiDet * 0.22;
          float density = smoothstep(0.20, 0.72, turb + (1.0 - vUv.y) * 0.52);
          float a = crestMask * baseFade * sideFade * density * uOpacity * uLayerAlpha;
          if (a < 0.003) discard;

          float dx = wBillow(baseP * 1.45 + vec2(4.32, -rollY * 0.6)) - lobeMid;
          float dy = wBillow(baseP * 1.45 + vec2(4.2, -rollY * 0.6 + 0.12)) - lobeMid;

          float topSun = smoothstep(towerHeight - 0.26, towerHeight + 0.02, vUv.y);
          float bumpLit = clamp(0.5 - dy * 3.2 - dx * uSunSide * 2.4, 0.0, 1.0);
          float coreDark = smoothstep(0.55, 0.05, vUv.y) * smoothstep(0.35, 0.85, density);

          vec3 col = mix(uColorMid, uColorLit, clamp(topSun * 0.72 + bumpLit * 0.48, 0.0, 1.0));
          col = mix(col, uColorCore, coreDark * (0.68 + uTier * 0.24));

          gl_FragColor = vec4(col, clamp(a, 0.0, 0.97));
          #include <fog_fragment>
        }
      `
    })

    const mesh = new THREE.Mesh(geo, mat)
    mesh.frustumCulled = false
    mesh.renderOrder = 3 + i
    layers.push({
      mesh,
      height,
      offsetSide: (hash1(i * 23 + 5) - 0.5) * 780,
      offsetDepth: (tierNorm - 0.5) * -520
    })
    group.add(mesh)
  }

  return { group, layers, sharedUniforms }
}

function makeDustDevilPool(poolSize, particlesPerDevil, billowTex, dummyDepth) {
  const group = new THREE.Group()
  const devils = []

  const seeds = new Float32Array(particlesPerDevil * 4)
  for (let i = 0; i < particlesPerDevil; i++) {
    const i4 = i * 4
    seeds[i4] = hash1(i * 7 + 101)
    seeds[i4 + 1] = hash1(i * 7 + 102)
    seeds[i4 + 2] = hash1(i * 7 + 103)
    seeds[i4 + 3] = hash1(i * 7 + 104)
  }

  const sharedGeo = new THREE.BufferGeometry()
  sharedGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(particlesPerDevil * 3), 3))
  sharedGeo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 4))
  sharedGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 99999)

  for (let d = 0; d < poolSize; d++) {
    const uniforms = {
      uTime: { value: 0 },
      uOrigin: { value: new THREE.Vector3() },
      uRadius: { value: 12 },
      uHeight: { value: 90 },
      uStrength: { value: 1 },
      uPixelRatio: { value: 1 },
      uColor: { value: new THREE.Color(0xc49468) },
      uCoreColor: { value: new THREE.Color(0x54311c) },
      uSunDir: { value: new THREE.Vector3(0, 0.5, 0.86) },
      uSunColor: { value: new THREE.Color(1, 0.9, 0.8) },
      uSunInt: { value: 2.0 },
      uBillow: { value: billowTex },
      ...makeDepthUniforms(dummyDepth),
      ...THREE.UniformsLib.fog
    }

    const mat = new THREE.ShaderMaterial({
      uniforms,
      transparent: true,
      depthWrite: false,
      fog: true,
      vertexShader: `
        attribute vec4 aSeed;
        uniform float uTime;
        uniform vec3 uOrigin;
        uniform float uRadius;
        uniform float uHeight;
        uniform float uStrength;
        uniform float uPixelRatio;

        varying float vAlpha;
        varying float vCoreness;
        varying float vSunFacing;
        varying float vRot;
        varying float vViewZ;
        uniform vec3 uSunDir;
        #include <fog_pars_vertex>

        void main() {
          float isSkirt = step(0.84, aSeed.z);
          float riseSpeed = (0.15 + aSeed.z * 0.13) * (0.7 + 0.6 * uStrength);
          float rawH = fract(aSeed.x + uTime * riseSpeed);
          float hNorm = mix(rawH, rawH * 0.14, isSkirt);
          float y = hNorm * uHeight;

          float radialLayer = pow(aSeed.y, 1.35);
          float taper = uRadius * (0.16 + 1.65 * pow(hNorm, 0.68));
          float skirtFlare = isSkirt * uRadius * (0.55 + (1.0 - rawH) * 1.15);
          float r = taper * (0.32 + 0.92 * radialLayer) + skirtFlare;

          float spinRate = (4.8 - hNorm * 2.6) * (0.85 + 0.45 * (1.0 - radialLayer));
          float ang = aSeed.w * 6.2831853 + uTime * spinRate + hNorm * 10.5;

          float swayX = sin(uTime * 0.62 + hNorm * 3.1) * uRadius * 0.6 * hNorm * hNorm;
          float swayZ = cos(uTime * 0.49 + hNorm * 2.7) * uRadius * 0.6 * hNorm * hNorm;

          vec2 radDir = vec2(cos(ang), sin(ang));
          vec3 worldP = uOrigin + vec3(
            radDir.x * r + swayX,
            y,
            radDir.y * r + swayZ
          );

          vec4 mvPosition = viewMatrix * vec4(worldP, 1.0);
          gl_Position = projectionMatrix * mvPosition;
          vViewZ = -mvPosition.z;

          vCoreness = (1.0 - radialLayer) * (1.0 - hNorm * 0.45) * (1.0 - isSkirt * 0.6);
          vSunFacing = clamp(dot(normalize(vec3(radDir.x, 0.25, radDir.y)), normalize(uSunDir)) * 0.5 + 0.5, 0.0, 1.0);
          vRot = ang * 0.35 + aSeed.x * 6.28;

          float envFade = smoothstep(0.0, 0.04, hNorm + isSkirt * 0.05) * (1.0 - smoothstep(0.68, 1.0, hNorm));
          float camFade = smoothstep(2.0, 11.0, vViewZ);
          float densityBoost = mix(1.35, 0.78, radialLayer) * (1.0 + isSkirt * 0.45);
          vAlpha = envFade * camFade * uStrength * 0.30 * densityBoost;

          float pSize = uRadius * (1.2 + hNorm * 3.1 + isSkirt * 0.9) * (0.65 + 0.65 * aSeed.w);
          gl_PointSize = clamp(pSize * uPixelRatio * (185.0 / max(2.0, vViewZ)), 2.0, 270.0);

          #include <fog_vertex>
        }
      `,
      fragmentShader: `
        uniform vec3 uColor;
        uniform vec3 uCoreColor;
        uniform vec3 uSunColor;
        uniform float uSunInt;
        uniform sampler2D uBillow;

        varying float vAlpha;
        varying float vCoreness;
        varying float vSunFacing;
        varying float vRot;
        varying float vViewZ;

        ${SOFT_DEPTH_GLSL}
        #include <fog_pars_fragment>

        void main() {
          if (vAlpha <= 0.002) discard;
          vec2 p = gl_PointCoord - 0.5;
          if (dot(p, p) > 0.25) discard;

          float cs = cos(vRot);
          float sn = sin(vRot);
          vec2 ruv = vec2(p.x * cs - p.y * sn, p.x * sn + p.y * cs) + 0.5;
          vec4 bTex = texture2D(uBillow, ruv);

          float dSoft = softDepthFade(vViewZ, 2.5);
          float a = bTex.r * vAlpha * dSoft;
          if (a < 0.002) discard;

          vec3 baseCol = mix(uColor, uCoreColor, clamp(vCoreness * 0.88, 0.0, 0.85));
          float rimLit = pow(vSunFacing, 1.6) * (1.0 - vCoreness * 0.55);
          vec3 col = baseCol + uSunColor * rimLit * clamp(uSunInt * 0.18, 0.0, 0.55);

          gl_FragColor = vec4(col, clamp(a, 0.0, 0.9));
          #include <fog_fragment>
        }
      `
    })

    const pts = new THREE.Points(sharedGeo, mat)
    pts.visible = false
    pts.frustumCulled = false
    pts.renderOrder = 11
    group.add(pts)
    devils.push({ pts, uniforms })
  }

  return { group, devils }
}

function makeBillowPlumeSystem(count, billowTex, hiriseTex, dummyDepth) {
  const posArr = new Float32Array(count * 3)
  const metaArr = new Float32Array(count * 4)

  const geo = new THREE.BufferGeometry()
  const posAttr = new THREE.BufferAttribute(posArr, 3)
  const metaAttr = new THREE.BufferAttribute(metaArr, 4)
  posAttr.setUsage(THREE.DynamicDrawUsage)
  metaAttr.setUsage(THREE.DynamicDrawUsage)
  geo.setAttribute('position', posAttr)
  geo.setAttribute('aMeta', metaAttr)
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 99999)

  const uniforms = {
    uPixelRatio: { value: 1 },
    uColor: { value: new THREE.Color(0xc49468) },
    uShadowColor: { value: new THREE.Color(0x522c18) },
    uSunDir: { value: new THREE.Vector3(0, 0.5, 0.86) },
    uSunColor: { value: new THREE.Color(1, 0.9, 0.8) },
    uSunInt: { value: 2.0 },
    uPointLightPos: { value: new THREE.Vector3() },
    uPointLightCol: { value: new THREE.Color(0, 0, 0) },
    uPointLightRange: { value: 1.0 },
    uCamPos: { value: new THREE.Vector3() },
    uSoftness: { value: 1.4 },
    uBillow: { value: billowTex },
    uHirise: { value: hiriseTex },
    ...makeDepthUniforms(dummyDepth),
    ...THREE.UniformsLib.fog
  }

  const mat = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    fog: true,
    vertexShader: `
      attribute vec4 aMeta;
      uniform float uPixelRatio;
      uniform vec3 uCamPos;
      uniform vec3 uPointLightPos;
      uniform float uPointLightRange;

      varying float vAlpha;
      varying float vShade;
      varying float vRot;
      varying float vViewZ;
      varying vec3 vViewDir;
      varying float vLocalGlow;
      #include <fog_pars_vertex>

      void main() {
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        vViewZ = -mvPosition.z;

        float camFade = smoothstep(0.7, 4.2, vViewZ);
        vAlpha = aMeta.y * camFade;
        vShade = aMeta.z;
        vRot = aMeta.w;
        vViewDir = normalize(position - uCamPos);

        float plDist = length(position - uPointLightPos);
        vLocalGlow = pow(clamp(1.0 - plDist / max(0.5, uPointLightRange), 0.0, 1.0), 2.0);

        gl_PointSize = clamp(aMeta.x * uPixelRatio * (275.0 / max(1.1, vViewZ)), 1.5, 360.0);
        #include <fog_vertex>
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      uniform vec3 uShadowColor;
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform float uSunInt;
      uniform vec3 uPointLightCol;
      uniform float uSoftness;
      uniform sampler2D uBillow;
      uniform sampler2D uHirise;

      varying float vAlpha;
      varying float vShade;
      varying float vRot;
      varying float vViewZ;
      varying vec3 vViewDir;
      varying float vLocalGlow;

      ${SOFT_DEPTH_GLSL}
      #include <fog_pars_fragment>

      void main() {
        if (vAlpha <= 0.002) discard;
        vec2 p = gl_PointCoord - 0.5;
        if (dot(p, p) > 0.25) discard;

        float cs = cos(vRot);
        float sn = sin(vRot);
        vec2 ruv = vec2(p.x * cs - p.y * sn, p.x * sn + p.y * cs) + 0.5;

        vec4 bTex = texture2D(uBillow, ruv);
        float grit = texture2D(uHirise, ruv * 0.65 + vec2(vShade * 1.7, vRot * 0.2)).r;
        float puff = bTex.r * (0.78 + 0.42 * grit);

        float dSoft = softDepthFade(vViewZ, uSoftness);
        float a = puff * vAlpha * dSoft;
        if (a < 0.002) discard;

        vec3 sDir = normalize(uSunDir);
        vec2 nxy = bTex.gb * 2.0 - 1.0;
        vec3 puffNorm = normalize(vec3(nxy.x, nxy.y, sqrt(max(0.05, 1.0 - dot(nxy, nxy)))));
        float wrapLit = clamp(puffNorm.y * 0.55 + 0.45 + vShade * 0.35, 0.0, 1.0);

        float ph = dustPhase(normalize(vViewDir), sDir, 0.62);
        vec3 sunScatter = uSunColor * (0.28 * wrapLit + min(2.0, ph * 1.6)) * clamp(uSunInt * 0.32, 0.0, 1.5);

        vec3 base = mix(uShadowColor, uColor, clamp(wrapLit * (0.55 + 0.45 * vShade), 0.0, 1.0));
        vec3 col = base + sunScatter + uPointLightCol * vLocalGlow * (0.45 + 0.55 * puff);

        gl_FragColor = vec4(col, clamp(a, 0.0, 0.94));
        #include <fog_fragment>
      }
    `
  })

  const points = new THREE.Points(geo, mat)
  points.frustumCulled = false
  points.visible = false
  points.renderOrder = 12
  return { points, geo, posArr, metaArr, posAttr, metaAttr, uniforms, count }
}

function makeFlareGroup() {
  const group = new THREE.Group()
  group.visible = false

  const coreUniforms = {
    uIntensity: { value: 1.0 }
  }

  const spriteMat = new THREE.ShaderMaterial({
    uniforms: coreUniforms,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    fog: false,
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        vec4 mvOrigin = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        mvOrigin.xy += position.xy;
        gl_Position = projectionMatrix * mvOrigin;
      }
    `,
    fragmentShader: `
      uniform float uIntensity;
      varying vec2 vUv;
      void main() {
        vec2 p = (vUv - 0.5) * 2.0;
        float r = length(p);
        if (r > 1.0) discard;
        float core = exp(-r * r * 36.0);
        float halo = exp(-r * 4.2) * 0.45;
        float streak = exp(-abs(p.y) * 22.0) * exp(-abs(p.x) * 3.0) * 0.35;
        vec3 col = vec3(14.0, 1.5, 0.55) * core + vec3(5.5, 0.45, 0.12) * (halo + streak);
        gl_FragColor = vec4(col * uIntensity, clamp((core + halo) * uIntensity, 0.0, 1.0));
      }
    `
  })

  const quad = new THREE.Mesh(new THREE.PlaneGeometry(1.7, 1.7), spriteMat)
  quad.frustumCulled = false
  quad.renderOrder = 25
  group.add(quad)

  const pointLight = new THREE.PointLight(0xff2a14, 18, 42, 2.0)
  pointLight.castShadow = false
  group.add(pointLight)

  return { group, coreUniforms, pointLight }
}

export function createDust({ quality = 'high' } = {}) {
  const group = new THREE.Group()

  const hiriseTex = loadHiriseDetail()
  const billowTex = makeBillowTexture(128)
  const dummyDepth = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1, THREE.RGBAFormat)
  dummyDepth.needsUpdate = true
  let anisoApplied = false

  const ambient = makeAmbientDust(6000, billowTex, hiriseTex, dummyDepth)
  group.add(ambient.points)

  const saltation = makeSaltationStreamers(420, hiriseTex, dummyDepth)
  group.add(saltation.mesh)

  const wall = makeStormWall(hiriseTex)
  group.add(wall.group)

  const devilPool = makeDustDevilPool(6, 620, billowTex, dummyDepth)
  group.add(devilPool.group)

  const roverPlume = makeBillowPlumeSystem(320, billowTex, hiriseTex, dummyDepth)
  group.add(roverPlume.points)

  const landerBlast = makeBillowPlumeSystem(520, billowTex, hiriseTex, dummyDepth)
  group.add(landerBlast.points)

  const flareSmoke = makeBillowPlumeSystem(120, billowTex, hiriseTex, dummyDepth)
  flareSmoke.points.renderOrder = 24
  group.add(flareSmoke.points)

  const flare = makeFlareGroup()
  group.add(flare.group)

  const stormDirFromSW = new THREE.Vector3(-0.70710678, 0, 0.70710678)
  const windBlowDir = new THREE.Vector3(0.7592566, 0, 0.6507914).normalize()
  const wallRight = new THREE.Vector3(0.70710678, 0, 0.70710678)
  const fogTint = new THREE.Color()
  const sunCol = new THREE.Color()
  const sunDir = new THREE.Vector3(0, 0.5, 0.86)
  const plumeTint = new THREE.Color()
  const shadowTint = new THREE.Color()
  const smokeTint = new THREE.Color()
  const drawSize = new THREE.Vector2(1920, 1080)

  function syncDepthAndLight(u, ctx, sunInt) {
    u.uDepthTex.value = ctx.depthTexture || dummyDepth
    u.uHasDepth.value = ctx.depthTexture ? 1.0 : 0.0
    u.uResolution.value.copy(drawSize)
    u.uNear.value = ctx.camera.near
    u.uFar.value = ctx.camera.far
    u.uSunDir.value.copy(sunDir)
    u.uSunColor.value.copy(sunCol)
    u.uSunInt.value = sunInt
  }

  function update(ctx, actors = {}) {
    const isHigh = ctx.quality !== 'low'
    const pr = ctx.renderer ? ctx.renderer.getPixelRatio() : 1
    if (ctx.renderer) {
      ctx.renderer.getDrawingBufferSize(drawSize)
      if (!anisoApplied && ctx.renderer.capabilities) {
        const maxAniso = Math.min(8, ctx.renderer.capabilities.getMaxAnisotropy())
        hiriseTex.anisotropy = maxAniso
        hiriseTex.needsUpdate = true
        anisoApplied = true
      }
    }

    const env = ctx.env || {}
    const t = ctx.t
    const storm = clamp01(env.storm || 0)
    const haze = clamp01(env.haze || 0)

    if (ctx.scene && ctx.scene.fog) {
      fogTint.copy(ctx.scene.fog.color)
    } else {
      fogTint.setRGB(0.72, 0.50, 0.33)
    }

    let sunInt = 2.0
    if (ctx.sun) {
      sunDir.copy(ctx.sun.dir)
      sunCol.copy(ctx.sun.color)
      sunInt = ctx.sun.intensity
    } else {
      sunDir.set(0, 0.5, 0.86).normalize()
      sunCol.setRGB(1.0, 0.9, 0.8)
    }

    ambient.geo.setDrawRange(0, isHigh ? 6000 : 2400)
    ambient.uniforms.uTime.value = t
    ambient.uniforms.uCamPos.value.copy(ctx.camera.position)
    ambient.uniforms.uStorm.value = storm
    ambient.uniforms.uHaze.value = haze
    ambient.uniforms.uPixelRatio.value = pr
    ambient.uniforms.uColor.value.copy(fogTint).multiplyScalar(0.96)
    ambient.uniforms.uAlpha.value = 0.028 + haze * 0.085 + Math.pow(storm, 1.2) * 0.46
    syncDepthAndLight(ambient.uniforms, ctx, sunInt)

    if (storm > 0.2) {
      saltation.mesh.visible = true
      const saltStrength = smoothstep(0.2, 0.65, storm)
      const activeSalt = isHigh ? saltation.maxCount : 180
      saltation.instGeo.instanceCount = activeSalt

      saltation.uniforms.uTime.value = t
      saltation.uniforms.uCamPos.value.copy(ctx.camera.position)
      saltation.uniforms.uWindDir.value.copy(windBlowDir)
      saltation.uniforms.uStorm.value = storm
      saltation.uniforms.uAlpha.value = 0.42 * saltStrength
      saltation.uniforms.uColor.value.setRGB(0.68, 0.41, 0.24).lerp(fogTint, 0.55)
      syncDepthAndLight(saltation.uniforms, ctx, sunInt)

      const boxXZ = 92.0
      const halfXZ = boxXZ * 0.5
      const windSpeed = 14.0 + storm * 24.0
      const camX = ctx.camera.position.x
      const camZ = ctx.camera.position.z
      const sArr = saltation.seeds
      const outArr = saltation.baseOffsets

      for (let i = 0; i < activeSalt; i++) {
        const i4 = i * 4
        const sx = sArr[i4] * boxXZ + windBlowDir.x * windSpeed * t
        const sz = sArr[i4 + 1] * boxXZ + windBlowDir.z * windSpeed * t
        const rx = (((sx - camX + halfXZ) % boxXZ) + boxXZ) % boxXZ - halfXZ
        const rz = (((sz - camZ + halfXZ) % boxXZ) + boxXZ) % boxXZ - halfXZ
        const wx = camX + rx
        const wz = camZ + rz
        const gy = heightAt(wx, wz)

        const i3 = i * 3
        outArr[i3] = wx
        outArr[i3 + 1] = gy + 0.05 + sArr[i4 + 2] * 0.35
        outArr[i3 + 2] = wz
      }
      saltation.offsetAttr.needsUpdate = true
    } else {
      saltation.mesh.visible = false
    }

    const sw = clamp01(env.stormWall || 0)
    if (sw > 0.002) {
      wall.group.visible = true
      const dist = 4200 * (1 - sw)
      const fadeEnvelope = Math.min(1, sw * 5.0) * (1 - clamp01((sw - 0.94) / 0.06) * 0.35)
      wall.sharedUniforms.uTime.value = t
      wall.sharedUniforms.uOpacity.value = fadeEnvelope

      plumeTint.copy(fogTint).multiplyScalar(0.95).lerp(sunCol, clamp01(sunInt * 0.12))
      wall.sharedUniforms.uColorLit.value.copy(plumeTint).multiplyScalar(1.18)
      wall.sharedUniforms.uColorMid.value.copy(fogTint).multiplyScalar(0.68)
      wall.sharedUniforms.uColorCore.value.copy(fogTint).multiplyScalar(0.24)
      wall.sharedUniforms.uSunSide.value = wallRight.dot(sunDir)

      const baseX = ctx.camera.position.x + stormDirFromSW.x * dist
      const baseZ = ctx.camera.position.z + stormDirFromSW.z * dist
      const groundY = heightAt(baseX, baseZ)

      for (let i = 0; i < wall.layers.length; i++) {
        const l = wall.layers[i]
        const lx = baseX + wallRight.x * l.offsetSide + stormDirFromSW.x * l.offsetDepth
        const lz = baseZ + wallRight.z * l.offsetSide + stormDirFromSW.z * l.offsetDepth
        l.mesh.position.set(lx, groundY + l.height * 0.43, lz)
        l.mesh.lookAt(ctx.camera.position.x, groundY + l.height * 0.38, ctx.camera.position.z)
      }
    } else {
      wall.group.visible = false
    }

    const devilList = Array.isArray(env.devils) ? env.devils : []
    const devilDrawCount = isHigh ? 620 : 280
    for (let i = 0; i < devilPool.devils.length; i++) {
      const slot = devilPool.devils[i]
      if (i < devilList.length && devilList[i] && devilList[i].strength > 0.005) {
        const dv = devilList[i]
        slot.pts.visible = true
        slot.pts.geometry.setDrawRange(0, devilDrawCount)
        const gy = heightAt(dv.x, dv.z)
        slot.uniforms.uTime.value = t + i * 19.7
        slot.uniforms.uOrigin.value.set(dv.x, gy - 0.8, dv.z)
        slot.uniforms.uRadius.value = Math.max(2, dv.radius || 12)
        slot.uniforms.uHeight.value = Math.max(15, dv.height || 85)
        slot.uniforms.uStrength.value = clamp01(dv.strength)
        slot.uniforms.uPixelRatio.value = pr
        slot.uniforms.uColor.value.copy(fogTint).multiplyScalar(0.92)
        slot.uniforms.uCoreColor.value.setRGB(0.30, 0.15, 0.085).lerp(fogTint, 0.25)
        syncDepthAndLight(slot.uniforms, ctx, sunInt)
      } else {
        slot.pts.visible = false
      }
    }

    const rover = actors.rover
    if (rover && rover.visible && rover.speed > 0.5) {
      roverPlume.points.visible = true
      const activeCount = isHigh ? roverPlume.count : 150
      roverPlume.geo.setDrawRange(0, activeCount)
      roverPlume.uniforms.uPixelRatio.value = pr
      roverPlume.uniforms.uCamPos.value.copy(ctx.camera.position)
      roverPlume.uniforms.uSoftness.value = 1.15
      plumeTint.setRGB(0.66, 0.40, 0.24).lerp(fogTint, 0.48)
      shadowTint.setRGB(0.28, 0.14, 0.08).lerp(fogTint, 0.25)
      roverPlume.uniforms.uColor.value.copy(plumeTint)
      roverPlume.uniforms.uShadowColor.value.copy(shadowTint)

      const fwdX = Math.sin(rover.heading)
      const fwdZ = Math.cos(rover.heading)
      const rightX = Math.cos(rover.heading)
      const rightZ = -Math.sin(rover.heading)

      if (rover.headlights > 0.1) {
        roverPlume.uniforms.uPointLightPos.value.set(rover.x + fwdX * 2.2, heightAt(rover.x, rover.z) + 1.4, rover.z + fwdZ * 2.2)
        roverPlume.uniforms.uPointLightCol.value.setRGB(0.9, 0.78, 0.62).multiplyScalar(rover.headlights * 0.65)
        roverPlume.uniforms.uPointLightRange.value = 16.0
      } else {
        roverPlume.uniforms.uPointLightCol.value.setRGB(0, 0, 0)
      }
      syncDepthAndLight(roverPlume.uniforms, ctx, sunInt)

      const speed = rover.speed
      const lifeMax = 3.4
      const speedFactor = clamp01((speed - 0.5) / 6.0)

      for (let i = 0; i < activeCount; i++) {
        const s1 = hash1(i * 11 + 7)
        const s2 = hash1(i * 11 + 8)
        const s3 = hash1(i * 11 + 9)
        const side = (i & 1) === 0 ? -1 : 1
        const axle = (i & 2) === 0 ? -2.25 : -0.45
        const age = (t * 1.38 + s1 * lifeMax) % lifeMax
        const ageNorm = age / lifeMax

        const roosterKick = Math.sin(Math.min(1, ageNorm * 4.5) * Math.PI * 0.5) * speed * 0.24
        const wheelBack = axle - speed * age * 0.86
        const wheelSide = side * (1.38 + age * 0.34) + (s2 - 0.5) * (0.35 + age * 1.5)

        const wx = rover.x + fwdX * wheelBack + rightX * wheelSide + age * (0.6 + storm * 6.0)
        const wz = rover.z + fwdZ * wheelBack + rightZ * wheelSide + age * (0.5 + storm * 5.0)
        const gy = heightAt(wx, wz)
        const wy = gy + 0.18 + roosterKick * 0.35 + Math.pow(ageNorm, 0.68) * (1.55 + s3 * 1.85) * (0.48 + speedFactor * 0.75)

        const i3 = i * 3
        const i4 = i * 4
        roverPlume.posArr[i3] = wx
        roverPlume.posArr[i3 + 1] = wy
        roverPlume.posArr[i3 + 2] = wz

        roverPlume.metaArr[i4] = (0.52 + Math.pow(ageNorm, 0.8) * 3.9) * (0.75 + s2 * 0.55)
        roverPlume.metaArr[i4 + 1] = Math.sin(Math.min(1, ageNorm * 6.5) * Math.PI * 0.5) * Math.pow(1 - ageNorm, 1.45) * 0.42 * speedFactor
        roverPlume.metaArr[i4 + 2] = clamp01(ageNorm * 0.65 + s3 * 0.45)
        roverPlume.metaArr[i4 + 3] = s1 * 6.283 + age * (s2 - 0.5) * 2.4
      }
      roverPlume.posAttr.needsUpdate = true
      roverPlume.metaAttr.needsUpdate = true
    } else {
      roverPlume.points.visible = false
    }

    const blast = env.blast
    if (blast && blast.strength > 0.005) {
      landerBlast.points.visible = true
      const activeCount = isHigh ? landerBlast.count : 240
      landerBlast.geo.setDrawRange(0, activeCount)
      landerBlast.uniforms.uPixelRatio.value = pr
      landerBlast.uniforms.uCamPos.value.copy(ctx.camera.position)
      landerBlast.uniforms.uSoftness.value = 2.6
      plumeTint.setRGB(0.72, 0.45, 0.27).lerp(fogTint, 0.42)
      shadowTint.setRGB(0.26, 0.13, 0.075).lerp(fogTint, 0.22)
      landerBlast.uniforms.uColor.value.copy(plumeTint)
      landerBlast.uniforms.uShadowColor.value.copy(shadowTint)

      const strength = clamp01(blast.strength)
      const landerActor = actors.lander
      const engineFlame = landerActor && landerActor.visible ? clamp01(landerActor.flame || strength) : strength
      const centerGy = heightAt(blast.x, blast.z)
      const plumeLightY = blast.y !== undefined ? Math.max(centerGy + 1.5, blast.y) : centerGy + 4.0

      landerBlast.uniforms.uPointLightPos.value.set(blast.x, plumeLightY, blast.z)
      landerBlast.uniforms.uPointLightCol.value.setRGB(3.4, 1.85, 0.82).multiplyScalar(engineFlame * strength)
      landerBlast.uniforms.uPointLightRange.value = 24.0 + strength * 28.0
      syncDepthAndLight(landerBlast.uniforms, ctx, sunInt)

      const maxR = 7.0 + strength * 56.0

      for (let i = 0; i < activeCount; i++) {
        const s1 = hash1(i * 13 + 31)
        const s2 = hash1(i * 13 + 32)
        const s3 = hash1(i * 13 + 33)

        const cycle = (t * (1.25 + s2 * 0.72) + s1) % 1.0
        const ang = s2 * Math.PI * 2 + Math.sin(t * 0.8 + s3 * 6.0) * 0.18

        const vortexPhase = smoothstep(0.45, 1.0, cycle)
        const r = 1.4 + (Math.pow(cycle, 0.62) - vortexPhase * 0.14) * maxR * (0.76 + 0.34 * s3)

        const wx = blast.x + Math.cos(ang) * r
        const wz = blast.z + Math.sin(ang) * r
        const gy = heightAt(wx, wz)
        const wallSheet = 0.28 + cycle * 0.85
        const curlLift = Math.pow(vortexPhase, 1.55) * (5.0 + strength * 16.5) * (0.55 + s3 * 0.75)
        const wy = gy + wallSheet + curlLift

        const i3 = i * 3
        const i4 = i * 4
        landerBlast.posArr[i3] = wx
        landerBlast.posArr[i3 + 1] = wy
        landerBlast.posArr[i3 + 2] = wz

        landerBlast.metaArr[i4] = (1.35 + cycle * (6.2 + strength * 11.0)) * (0.75 + s1 * 0.55)
        landerBlast.metaArr[i4 + 1] = Math.sin(Math.min(1, cycle * 5.5) * Math.PI * 0.5) * Math.pow(1 - cycle, 1.2) * strength * 0.56
        landerBlast.metaArr[i4 + 2] = clamp01(0.25 + vortexPhase * 0.55 + s3 * 0.25)
        landerBlast.metaArr[i4 + 3] = s3 * 6.283 - cycle * 3.4
      }
      landerBlast.posAttr.needsUpdate = true
      landerBlast.metaAttr.needsUpdate = true
    } else {
      landerBlast.points.visible = false
    }

    const fl = env.flare
    if (fl) {
      flare.group.visible = true
      flareSmoke.points.visible = true

      const gy = heightAt(fl.x, fl.z)
      const fy = fl.y !== undefined ? Math.max(gy + 0.08, fl.y) : gy + 0.18
      flare.group.position.set(fl.x, fy, fl.z)

      const flicker = 0.82 + 0.18 * Math.sin(t * 31.0) * Math.cos(t * 17.3 + 1.1) + 0.08 * Math.sin(t * 53.0)
      flare.coreUniforms.uIntensity.value = flicker
      flare.pointLight.intensity = 22.0 * flicker

      const smokeCount = isHigh ? flareSmoke.count : 64
      flareSmoke.geo.setDrawRange(0, smokeCount)
      flareSmoke.uniforms.uPixelRatio.value = pr
      flareSmoke.uniforms.uCamPos.value.copy(ctx.camera.position)
      flareSmoke.uniforms.uSoftness.value = 0.9
      smokeTint.setRGB(0.76, 0.36, 0.30).lerp(fogTint, 0.58)
      shadowTint.setRGB(0.32, 0.16, 0.14).lerp(fogTint, 0.35)
      flareSmoke.uniforms.uColor.value.copy(smokeTint)
      flareSmoke.uniforms.uShadowColor.value.copy(shadowTint)
      flareSmoke.uniforms.uPointLightPos.value.set(fl.x, fy, fl.z)
      flareSmoke.uniforms.uPointLightCol.value.setRGB(3.6, 0.48, 0.22).multiplyScalar(flicker)
      flareSmoke.uniforms.uPointLightRange.value = 8.5
      syncDepthAndLight(flareSmoke.uniforms, ctx, sunInt)

      const lifeMax = 5.6
      for (let i = 0; i < smokeCount; i++) {
        const s1 = hash1(i * 17 + 71)
        const s2 = hash1(i * 17 + 72)
        const s3 = hash1(i * 17 + 73)

        const age = (t * 0.95 + s1 * lifeMax) % lifeMax
        const u = age / lifeMax

        const driftX = age * (0.9 + storm * 5.0) + Math.sin(t * 1.4 + age * 1.8 + s2 * 6.28) * (0.12 + u * 0.9)
        const driftZ = age * (0.7 + storm * 4.2) + Math.cos(t * 1.1 + age * 1.6 + s3 * 6.28) * (0.12 + u * 0.9)
        const riseY = age * (1.65 + s2 * 0.45)

        const i3 = i * 3
        const i4 = i * 4
        flareSmoke.posArr[i3] = fl.x + driftX
        flareSmoke.posArr[i3 + 1] = fy + 0.08 + riseY
        flareSmoke.posArr[i3 + 2] = fl.z + driftZ

        flareSmoke.metaArr[i4] = 0.22 + u * 2.35 * (0.8 + s3 * 0.5)
        flareSmoke.metaArr[i4 + 1] = smoothstepEdge(u) * 0.32
        flareSmoke.metaArr[i4 + 2] = clamp01(1 - u * 0.8)
        flareSmoke.metaArr[i4 + 3] = s2 * 6.283 + age * (s1 - 0.5) * 1.6
      }
      flareSmoke.posAttr.needsUpdate = true
      flareSmoke.metaAttr.needsUpdate = true
    } else {
      flare.group.visible = false
      flareSmoke.points.visible = false
    }
  }

  return { group, update }
}

function smoothstepEdge(u) {
  const tin = Math.min(1, u / 0.08)
  const tout = Math.max(0, 1 - Math.max(0, u - 0.25) / 0.75)
  return tin * tin * (3 - 2 * tin) * tout * tout
}
