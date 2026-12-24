import * as THREE from 'three'
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js'
import { BokehPass } from 'three/addons/postprocessing/BokehPass.js'
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js'
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js'
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js'
import { FXAAShader } from 'three/addons/shaders/FXAAShader.js'

function mulberry32(seed) {
  let a = seed >>> 0
  return function () {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function createDirtTexture() {
  const w = 512
  const h = 288
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const g = canvas.getContext('2d')
  const rng = mulberry32(918273)

  g.fillStyle = '#040302'
  g.fillRect(0, 0, w, h)

  for (let i = 0; i < 85; i++) {
    const x = rng() * w
    const y = rng() * h
    const r = 8 + Math.pow(rng(), 2) * 58
    const alpha = 0.018 + rng() * 0.055
    const grad = g.createRadialGradient(x, y, r * 0.08, x, y, r)
    grad.addColorStop(0, `rgba(255, 232, 200, ${alpha})`)
    grad.addColorStop(0.55, `rgba(235, 205, 170, ${alpha * 0.55})`)
    grad.addColorStop(1, 'rgba(0, 0, 0, 0)')
    g.fillStyle = grad
    g.beginPath()
    g.arc(x, y, r, 0, Math.PI * 2)
    g.fill()
  }

  for (let i = 0; i < 32; i++) {
    const x = rng() * w
    const y = rng() * h
    const rx = 14 + rng() * 44
    const ry = 4 + rng() * 14
    const rot = rng() * Math.PI
    const alpha = 0.015 + rng() * 0.035
    g.save()
    g.translate(x, y)
    g.rotate(rot)
    g.scale(1, ry / rx)
    const grad = g.createRadialGradient(0, 0, 1, 0, 0, rx)
    grad.addColorStop(0, `rgba(245, 224, 195, ${alpha})`)
    grad.addColorStop(1, 'rgba(0, 0, 0, 0)')
    g.fillStyle = grad
    g.beginPath()
    g.arc(0, 0, rx, 0, Math.PI * 2)
    g.fill()
    g.restore()
  }

  for (let i = 0; i < 22; i++) {
    const x0 = rng() * w
    const y0 = rng() * h
    const len = 12 + rng() * 46
    const ang = rng() * Math.PI * 2
    const cx = x0 + Math.cos(ang + 0.35) * len * 0.5
    const cy = y0 + Math.sin(ang + 0.35) * len * 0.5
    const x1 = x0 + Math.cos(ang) * len
    const y1 = y0 + Math.sin(ang) * len
    g.strokeStyle = `rgba(255, 238, 214, ${0.03 + rng() * 0.055})`
    g.lineWidth = 0.6 + rng() * 0.9
    g.beginPath()
    g.moveTo(x0, y0)
    g.quadraticCurveTo(cx, cy, x1, y1)
    g.stroke()
  }

  const tex = new THREE.CanvasTexture(canvas)
  tex.wrapS = THREE.ClampToEdgeWrapping
  tex.wrapT = THREE.ClampToEdgeWrapping
  tex.minFilter = THREE.LinearFilter
  tex.magFilter = THREE.LinearFilter
  tex.needsUpdate = true
  return tex
}

const LensShader = {
  uniforms: {
    tDiffuse: { value: null },
    tDirt: { value: null },
    uTime: { value: 0 },
    uAspect: { value: 16 / 9 },
    uInvRes: { value: new THREE.Vector2(1 / 1920, 1 / 1080) },
    uSunPos: { value: new THREE.Vector2(0.5, 0.5) },
    uSunVis: { value: 0 },
    uNight: { value: 0 },
    uFade: { value: 0 }
  },
  vertexShader: `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: `
    uniform sampler2D tDiffuse;
    uniform sampler2D tDirt;
    uniform float uTime;
    uniform float uAspect;
    uniform vec2 uInvRes;
    uniform vec2 uSunPos;
    uniform float uSunVis;
    uniform float uNight;
    uniform float uFade;
    varying vec2 vUv;

    float hash12(vec2 p) {
      vec3 p3 = fract(vec3(p.xyx) * 0.1031);
      p3 += dot(p3, p3.yzx + 33.33);
      return fract((p3.x + p3.y) * p3.z);
    }

    float extractHighlight(vec3 c) {
      float lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
      return min(3.5, max(0.0, lum - 1.15));
    }

    float sampleHalation9(vec2 uv, float centerLum) {
      vec2 s1 = uInvRes * 3.0;
      vec2 s2 = uInvRes * 6.5;
      float acc = max(0.0, min(3.5, centerLum - 1.15)) * 0.5;
      acc += extractHighlight(texture2D(tDiffuse, clamp(uv + vec2(s1.x, 0.0), 0.001, 0.999)).rgb);
      acc += extractHighlight(texture2D(tDiffuse, clamp(uv - vec2(s1.x, 0.0), 0.001, 0.999)).rgb);
      acc += extractHighlight(texture2D(tDiffuse, clamp(uv + vec2(0.0, s1.y), 0.001, 0.999)).rgb);
      acc += extractHighlight(texture2D(tDiffuse, clamp(uv - vec2(0.0, s1.y), 0.001, 0.999)).rgb);
      acc += extractHighlight(texture2D(tDiffuse, clamp(uv + vec2(s2.x, s2.y) * 0.7071, 0.001, 0.999)).rgb) * 0.7;
      acc += extractHighlight(texture2D(tDiffuse, clamp(uv + vec2(-s2.x, s2.y) * 0.7071, 0.001, 0.999)).rgb) * 0.7;
      acc += extractHighlight(texture2D(tDiffuse, clamp(uv + vec2(s2.x, -s2.y) * 0.7071, 0.001, 0.999)).rgb) * 0.7;
      acc += extractHighlight(texture2D(tDiffuse, clamp(uv + vec2(-s2.x, -s2.y) * 0.7071, 0.001, 0.999)).rgb) * 0.7;
      return acc / 7.3;
    }

    void main() {
      float targetAspect = 2.39;
      if (uAspect < targetAspect) {
        float activeH = uAspect / targetAspect;
        float bar = (1.0 - activeH) * 0.5;
        if (vUv.y < bar || vUv.y > 1.0 - bar) {
          gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0);
          return;
        }
      }

      vec2 centered = vUv - 0.5;
      vec2 aspectPos = vec2(centered.x * uAspect, centered.y);
      float r2 = dot(aspectPos, aspectPos);
      float r = sqrt(r2);

      float k = 0.015;
      vec2 distCentered = centered * (1.0 + k * r2) / (1.0 + k * 0.32);
      vec2 uv = clamp(distCentered + 0.5, vec2(0.001), vec2(0.999));

      float edgeMask = smoothstep(0.28, 0.95, r);
      vec2 caOffset = distCentered * (0.0018 * edgeMask * r);

      float cr = texture2D(tDiffuse, clamp(uv + caOffset, 0.001, 0.999)).r;
      float cg = texture2D(tDiffuse, uv).g;
      float cb = texture2D(tDiffuse, clamp(uv - caOffset, 0.001, 0.999)).b;
      vec3 col = max(vec3(0.0), vec3(cr, cg, cb));

      float baseLum = dot(col, vec3(0.2126, 0.7152, 0.0722));
      float hal = sampleHalation9(uv, baseLum);
      float halEdge = clamp(1.1 - smoothstep(0.85, 2.4, baseLum), 0.25, 1.0);
      col += vec3(1.0, 0.30, 0.08) * (hal * 0.095 * halEdge);

      if (uSunVis > 0.001) {
        vec2 ds = uv - uSunPos;
        vec2 dsAspect = vec2(ds.x * uAspect, ds.y);
        float sunDist = length(dsAspect);
        float radial = exp(-sunDist * 2.6);
        float glow = exp(-sunDist * 6.5);

        float streakY = exp(-abs(ds.y) * 95.0) * exp(-abs(ds.x) * 2.8);
        vec3 streakCol = vec3(1.0, 0.72, 0.44) * (streakY * 0.20 + glow * 0.075) * uSunVis;

        vec3 dirtSample = texture2D(tDirt, uv).rgb;
        vec3 sunSample = texture2D(tDiffuse, clamp(uSunPos, 0.01, 0.99)).rgb;
        float sunLum = min(4.0, dot(sunSample, vec3(0.2126, 0.7152, 0.0722)));
        float dirtMask = (0.28 + 0.72 * radial) * uSunVis * (0.35 + 0.35 * sunLum);

        vec3 veil = vec3(1.0, 0.84, 0.66) * (0.014 + 0.028 * exp(-sunDist * 1.5)) * uSunVis * clamp(0.35 + 0.22 * sunLum, 0.3, 1.1);

        col += veil;
        col += dirtSample * vec3(1.05, 0.84, 0.64) * dirtMask * 0.85;
        col += streakCol;
      }

      float theta = atan(r * 0.46);
      float cosT = cos(theta);
      float cos4 = cosT * cosT * cosT * cosT;
      col *= mix(1.0, cos4, 0.78);

      float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      float midMask = smoothstep(0.025, 0.22, luma) * (1.0 - smoothstep(0.55, 1.5, luma));
      vec3 warmMids = vec3(1.022, 1.003, 0.974);
      col *= mix(vec3(1.0), warmMids, midMask * (1.0 - uNight * 0.55));

      float shadowMask = 1.0 - smoothstep(0.0, 0.14, luma);
      float darkScene = clamp(uNight * 0.75 + (1.0 - smoothstep(0.0, 0.18, luma)) * 0.25, 0.0, 1.0);
      col += vec3(-0.0005, 0.0008, 0.0022) * shadowMask * darkScene;
      col = max(col, vec3(0.0));

      float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
      float grainSeed = fract(floor(uTime * 24.0) * 0.0416667);
      float n1 = hash12(uv * vec2(1280.0, 720.0) + vec2(grainSeed * 97.1, grainSeed * 53.7));
      float n2 = hash12(uv * vec2(640.0, 360.0) - vec2(grainSeed * 41.3, grainSeed * 89.2));
      float grain = (n1 * 0.65 + n2 * 0.35) - 0.5;
      float grainWeight = 0.022 * (1.0 - smoothstep(0.02, 1.4, lum) * 0.68);
      col += grain * grainWeight * max(vec3(0.07), sqrt(max(col, vec3(0.0))));

      col = max(col, vec3(0.0));
      col *= clamp(1.0 - uFade, 0.0, 1.0);

      gl_FragColor = vec4(col, 1.0);
    }
  `
}

export function createPost(renderer, scene, camera, { quality = 'high', onQualityChange } = {}) {
  let currentQuality = quality === 'low' ? 'low' : 'high'
  const bufSize = new THREE.Vector2()
  renderer.getDrawingBufferSize(bufSize)
  const initW = Math.max(1, bufSize.x)
  const initH = Math.max(1, bufSize.y)

  const renderTarget = new THREE.WebGLRenderTarget(initW, initH, {
    type: THREE.HalfFloatType,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter
  })

  const composer = new EffectComposer(renderer, renderTarget)

  const renderPass = new RenderPass(scene, camera)
  composer.addPass(renderPass)

  const bokehPass = new BokehPass(scene, camera, {
    focus: 20.0,
    aperture: 0.00004,
    maxblur: 0.006
  })
  bokehPass.enabled = currentQuality === 'high'
  composer.addPass(bokehPass)

  const bloomPass = new UnrealBloomPass(
    new THREE.Vector2(initW, initH),
    0.35,
    0.6,
    0.82
  )
  composer.addPass(bloomPass)

  const lensPass = new ShaderPass(LensShader)
  lensPass.uniforms.tDirt.value = createDirtTexture()
  composer.addPass(lensPass)

  const fxaaPass = new ShaderPass(FXAAShader)
  composer.addPass(fxaaPass)

  const outputPass = new OutputPass()
  composer.addPass(outputPass)

  function applyPixelDimensions(pw, ph) {
    const w = Math.max(1, pw)
    const h = Math.max(1, ph)
    composer.setSize(w, h)
    bloomPass.setSize(w, h)
    fxaaPass.material.uniforms.resolution.value.set(1 / w, 1 / h)
    lensPass.uniforms.uAspect.value = w / h
    lensPass.uniforms.uInvRes.value.set(1 / w, 1 / h)
  }

  function updatePixelDimensions() {
    renderer.getDrawingBufferSize(bufSize)
    applyPixelDimensions(bufSize.x, bufSize.y)
  }

  updatePixelDimensions()

  function setSize(w, h) {
    const pr = renderer.getPixelRatio()
    const pw = Math.max(1, Math.floor(w * pr))
    const ph = Math.max(1, Math.floor(h * pr))
    applyPixelDimensions(pw, ph)
  }

  function setQuality(q) {
    currentQuality = q === 'low' ? 'low' : 'high'
    bokehPass.enabled = currentQuality === 'high'
    if (onQualityChange) onQualityChange(currentQuality)
    updatePixelDimensions()
  }

  function render(ctx, shot) {
    if (bokehPass.enabled && bokehPass.uniforms) {
      const focus = shot && Number.isFinite(shot.focus) ? Math.max(0.5, shot.focus) : 25.0
      const rawAperture = shot && Number.isFinite(shot.aperture) ? shot.aperture : 0.0
      const wideFactor = focus > 45 ? 0.08 : 1.0
      const scaledAperture = Math.min(0.00035, Math.max(0.000001, rawAperture * 0.00018 * wideFactor))
      bokehPass.uniforms.focus.value = focus
      bokehPass.uniforms.aperture.value = scaledAperture
      bokehPass.uniforms.maxblur.value = rawAperture > 0.001 && focus < 45 ? 0.0065 : 0.0008
    }

    const sunScreen = (shot && shot.sunScreen) || { x: 0.5, y: 0.5, visible: 0 }
    const sunVis = typeof sunScreen.visible === 'number'
      ? Math.max(0, Math.min(1, sunScreen.visible))
      : sunScreen.visible ? 1 : 0

    const hasFlare = ctx.env && ctx.env.flare ? 1 : 0
    const hasBlast = ctx.env && ctx.env.blast ? Math.min(1, ctx.env.blast.strength || 0) : 0
    bloomPass.strength = 0.28 + sunVis * 0.16 + hasFlare * 0.12 + hasBlast * 0.08
    bloomPass.radius = 0.6
    bloomPass.threshold = 0.82

    const nightVal = ctx.env && Number.isFinite(ctx.env.night)
      ? THREE.MathUtils.clamp(ctx.env.night, 0, 1)
      : 0

    lensPass.uniforms.uTime.value = ctx.t
    lensPass.uniforms.uSunPos.value.set(sunScreen.x, sunScreen.y)
    lensPass.uniforms.uSunVis.value = sunVis
    lensPass.uniforms.uNight.value = nightVal
    lensPass.uniforms.uFade.value = shot && Number.isFinite(shot.fade) ? shot.fade : 0

    composer.render(ctx.dt)
  }

  return { render, setSize, setQuality, depthTexture: null }
}
