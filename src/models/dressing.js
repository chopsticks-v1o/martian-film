import * as THREE from 'three'

let sharedMaps = null
let materialCache = null
let hiriseTex = null

function hash2(x, y, seed = 0) {
  const s = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453123
  return s - Math.floor(s)
}

function hash3(x, y, z) {
  const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453123
  return s - Math.floor(s)
}

function smoothstep(t) {
  return t * t * (3 - 2 * t)
}

function tileNoise(u, v, freq, seed) {
  const x = u * freq
  const y = v * freq
  const ix = Math.floor(x)
  const iy = Math.floor(y)
  const fx = smoothstep(x - ix)
  const fy = smoothstep(y - iy)
  const x0 = ((ix % freq) + freq) % freq
  const x1 = (x0 + 1) % freq
  const y0 = ((iy % freq) + freq) % freq
  const y1 = (y0 + 1) % freq
  const a = hash2(x0, y0, seed)
  const b = hash2(x1, y0, seed)
  const c = hash2(x0, y1, seed)
  const d = hash2(x1, y1, seed)
  const ab = a + (b - a) * fx
  const cd = c + (d - c) * fx
  return ab + (cd - ab) * fy
}

function tileFbm(u, v, baseFreq, octaves, seed) {
  let sum = 0
  let amp = 0.5
  let freq = baseFreq
  let norm = 0
  for (let i = 0; i < octaves; i++) {
    sum += amp * tileNoise(u, v, freq, seed + i * 19)
    norm += amp
    amp *= 0.5
    freq *= 2
  }
  return sum / norm
}

function heightToNormalCanvas(heights, size, strength) {
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')
  const img = ctx.createImageData(size, size)
  const data = img.data
  for (let y = 0; y < size; y++) {
    const ym = (y - 1 + size) % size
    const yp = (y + 1) % size
    for (let x = 0; x < size; x++) {
      const xm = (x - 1 + size) % size
      const xp = (x + 1) % size
      const dx = (heights[y * size + xp] - heights[y * size + xm]) * strength
      const dy = (heights[yp * size + x] - heights[ym * size + x]) * strength
      let nx = -dx
      let ny = dy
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
  ctx.putImageData(img, 0, 0)
  const tex = new THREE.CanvasTexture(canvas)
  tex.wrapS = THREE.RepeatWrapping
  tex.wrapT = THREE.RepeatWrapping
  tex.colorSpace = THREE.NoColorSpace
  tex.anisotropy = 8
  return tex
}

function makeScalarCanvasTex(values, size, colorSpace = THREE.NoColorSpace, repeat = 1) {
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')
  const img = ctx.createImageData(size, size)
  const data = img.data
  for (let i = 0; i < size * size; i++) {
    const v = Math.max(0, Math.min(255, Math.round(values[i] * 255)))
    const idx = i * 4
    data[idx] = v
    data[idx + 1] = v
    data[idx + 2] = v
    data[idx + 3] = 255
  }
  ctx.putImageData(img, 0, 0)
  const tex = new THREE.CanvasTexture(canvas)
  tex.wrapS = THREE.RepeatWrapping
  tex.wrapT = THREE.RepeatWrapping
  tex.colorSpace = colorSpace
  tex.anisotropy = 8
  if (repeat !== 1) tex.repeat.set(repeat, repeat)
  return tex
}

function loadHiriseDetail() {
  if (hiriseTex) return hiriseTex
  const loader = new THREE.TextureLoader()
  hiriseTex = loader.load('/textures/hirise-detail.jpg')
  hiriseTex.wrapS = THREE.RepeatWrapping
  hiriseTex.wrapT = THREE.RepeatWrapping
  hiriseTex.generateMipmaps = true
  hiriseTex.minFilter = THREE.LinearMipmapLinearFilter
  hiriseTex.magFilter = THREE.LinearFilter
  hiriseTex.anisotropy = 8
  hiriseTex.colorSpace = THREE.NoColorSpace
  hiriseTex.repeat.set(0.35, 0.35)
  return hiriseTex
}

function getSharedMaps() {
  if (sharedMaps) return sharedMaps
  const size = 512

  const grimeVals = new Float32Array(size * size)
  const scuffVals = new Float32Array(size * size)
  const panelHeights = new Float32Array(size * size)
  const mliHeights = new Float32Array(size * size)

  for (let y = 0; y < size; y++) {
    const v = y / size
    for (let x = 0; x < size; x++) {
      const u = x / size
      const idx = y * size + x

      const nLow = tileFbm(u, v, 4, 4, 11)
      const nMid = tileFbm(u, v, 16, 3, 37)
      const streak = tileFbm(u * 2.0, v * 0.5, 8, 3, 71)
      const vertGrad = 0.5 + 0.5 * Math.cos(v * Math.PI * 2)
      const grime = 0.36 + 0.34 * nLow + 0.16 * nMid + 0.14 * streak * vertGrad
      grimeVals[idx] = Math.max(0.12, Math.min(0.98, grime))

      const gx = (u * 4) % 1
      const gy = (v * 4) % 1
      const edgeDist = Math.min(Math.min(gx, 1 - gx), Math.min(gy, 1 - gy))
      const edgeMask = Math.max(0, 1 - edgeDist * 14)
      const scratchA = Math.pow(Math.max(0, 1 - Math.abs(tileNoise(u * 3, v * 0.6, 24, 93) - 0.5) * 10), 3)
      const scratchB = Math.pow(Math.max(0, 1 - Math.abs(tileNoise(u * 0.7, v * 3, 24, 131) - 0.5) * 10), 3)
      const wear = 0.78 + 0.14 * (nMid - 0.5) + 0.18 * edgeMask * nLow - 0.22 * (scratchA + scratchB)
      scuffVals[idx] = Math.max(0.25, Math.min(1.0, wear))

      const cellX = Math.floor(u * 4)
      const cellY = Math.floor(v * 4)
      const seamW = 0.018
      let seam = 0
      if (gx < seamW || gx > 1 - seamW || gy < seamW || gy > 1 - seamW) {
        seam = -0.55
      }
      const subSeam = cellX % 2 === 0 && Math.abs(gy - 0.5) < 0.01 ? -0.35 : 0
      let rivet = 0
      const rx = ((gx - 0.055) * 8 + 8) % 1 - 0.5
      const ry = ((gy - 0.055) * 8 + 8) % 1 - 0.5
      const onBorder = gx < 0.09 || gx > 0.91 || gy < 0.09 || gy > 0.91
      if (onBorder) {
        const rd = Math.hypot(rx, ry)
        if (rd < 0.2) rivet = (1 - rd / 0.2) * 0.35
      }
      const oilCan = Math.sin(gx * Math.PI) * Math.sin(gy * Math.PI) * 0.14 * (hash2(cellX, cellY, 5) - 0.3)
      const micro = (tileNoise(u, v, 64, 211) - 0.5) * 0.05
      panelHeights[idx] = 0.5 + seam + subSeam + rivet + oilCan + micro

      const qx = (u * 6) % 1
      const qy = (v * 6) % 1
      const pillow = Math.pow(Math.max(0, Math.sin(qx * Math.PI) * Math.sin(qy * Math.PI)), 0.55)
      const wU = u * Math.PI * 2
      const wV = v * Math.PI * 2
      const crinkle1 = Math.abs(Math.sin(wU * 7 + wV * 5 + tileFbm(u, v, 8, 3, 151) * 5.5))
      const crinkle2 = Math.abs(Math.cos(wU * 11 - wV * 9 + tileFbm(u, v, 12, 3, 181) * 4.5))
      const facets = Math.abs(tileFbm(u, v, 24, 3, 223) - 0.5) * 1.4
      const stitch = qx < 0.025 || qx > 0.975 || qy < 0.025 || qy > 0.975 ? -0.35 : 0
      mliHeights[idx] = pillow * 0.45 + crinkle1 * 0.22 + crinkle2 * 0.18 + facets * 0.25 + stitch
    }
  }

  const grimeRoughness = makeScalarCanvasTex(grimeVals, size, THREE.NoColorSpace, 1)
  const scuffMap = makeScalarCanvasTex(scuffVals, size, THREE.SRGBColorSpace, 1)
  const scuffRoughness = makeScalarCanvasTex(scuffVals, size, THREE.NoColorSpace, 1)
  const panelNormal = heightToNormalCanvas(panelHeights, size, 3.2)
  const mliNormal = heightToNormalCanvas(mliHeights, size, 4.4)

  const solarCanvas = document.createElement('canvas')
  solarCanvas.width = size
  solarCanvas.height = size
  const sCtx = solarCanvas.getContext('2d')
  sCtx.fillStyle = '#1b2433'
  sCtx.fillRect(0, 0, size, size)

  const cols = 8
  const rows = 8
  const cw = size / cols
  const ch = size / rows
  const solarHeights = new Float32Array(size * size)
  solarHeights.fill(0.2)

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const x0 = c * cw + 3
      const y0 = r * ch + 3
      const w = cw - 6
      const h = ch - 6
      const vShift = Math.floor((hash2(c, r, 41) - 0.5) * 10)
      const cr = Math.max(8, 15 + vShift)
      const cg = Math.max(14, 27 + vShift)
      const cb = Math.max(30, 56 + vShift * 2)

      const grad = sCtx.createLinearGradient(x0, y0, x0 + w, y0 + h)
      grad.addColorStop(0, `rgb(${cr + 6},${cg + 8},${cb + 14})`)
      grad.addColorStop(0.5, `rgb(${cr},${cg},${cb})`)
      grad.addColorStop(1, `rgb(${Math.max(4, cr - 4)},${Math.max(8, cg - 4)},${Math.max(20, cb - 8)})`)
      sCtx.fillStyle = grad
      sCtx.fillRect(x0, y0, w, h)

      sCtx.fillStyle = '#0f1622'
      const bev = 5
      for (const [bx, by] of [
        [x0, y0],
        [x0 + w - bev, y0],
        [x0, y0 + h - bev],
        [x0 + w - bev, y0 + h - bev]
      ]) {
        sCtx.fillRect(bx, by, bev, bev)
      }

      sCtx.fillStyle = 'rgba(130, 158, 196, 0.26)'
      for (let fy = y0 + 4; fy < y0 + h - 2; fy += 4) {
        sCtx.fillRect(x0 + 1, fy, w - 2, 1)
      }

      sCtx.fillStyle = '#8fa6c4'
      sCtx.fillRect(x0 + Math.floor(w * 0.28), y0, 2, h)
      sCtx.fillRect(x0 + Math.floor(w * 0.72), y0, 2, h)

      sCtx.fillStyle = '#b8c9de'
      sCtx.fillRect(x0 + Math.floor(w * 0.28) - 1, y0 - 2, 4, 3)
      sCtx.fillRect(x0 + Math.floor(w * 0.72) - 1, y0 - 2, 4, 3)

      for (let py = Math.floor(y0); py < Math.floor(y0 + h); py++) {
        for (let px = Math.floor(x0); px < Math.floor(x0 + w); px++) {
          solarHeights[py * size + px] = 0.65
        }
      }
    }
  }

  const solarMap = new THREE.CanvasTexture(solarCanvas)
  solarMap.wrapS = THREE.RepeatWrapping
  solarMap.wrapT = THREE.RepeatWrapping
  solarMap.colorSpace = THREE.SRGBColorSpace
  solarMap.anisotropy = 8

  const solarNormal = heightToNormalCanvas(solarHeights, size, 2.4)
  const hirise = loadHiriseDetail()

  sharedMaps = {
    grimeRoughness,
    scuffMap,
    scuffRoughness,
    panelNormal,
    mliNormal,
    solarMap,
    solarNormal,
    hirise
  }
  return sharedMaps
}

function ensureBoxUVs(geo, scale = 0.38, force = false) {
  const pos = geo.attributes.position
  if (!pos) return
  let needs = force || !geo.attributes.uv
  if (!needs) {
    const uv = geo.attributes.uv
    let nonZero = false
    const checkCount = Math.min(uv.count, 48)
    for (let i = 0; i < checkCount; i++) {
      if (Math.abs(uv.getX(i)) > 1e-5 || Math.abs(uv.getY(i)) > 1e-5) {
        nonZero = true
        break
      }
    }
    if (!nonZero) needs = true
  }
  if (!needs) return

  if (!geo.attributes.normal) geo.computeVertexNormals()
  const norm = geo.attributes.normal
  const uvs = new Float32Array(pos.count * 2)
  for (let i = 0; i < pos.count; i++) {
    const px = pos.getX(i)
    const py = pos.getY(i)
    const pz = pos.getZ(i)
    const nx = Math.abs(norm.getX(i))
    const ny = Math.abs(norm.getY(i))
    const nz = Math.abs(norm.getZ(i))
    let u = 0
    let v = 0
    if (ny >= nx && ny >= nz) {
      u = px * scale
      v = pz * scale
    } else if (nx >= ny && nx >= nz) {
      u = pz * scale
      v = py * scale
    } else {
      u = px * scale
      v = py * scale
    }
    uvs[i * 2] = u
    uvs[i * 2 + 1] = v
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2))
}

function applyDustVertexColors(geo, isBerm, forceCreate) {
  const pos = geo.attributes.position
  if (!pos) return false
  if (!geo.attributes.normal) geo.computeVertexNormals()
  const norm = geo.attributes.normal

  const hasColor = !!geo.attributes.color
  if (!hasColor && !forceCreate && !isBerm) return false

  const dustCol = new THREE.Color(0xc89a70)
  const terrainCol = new THREE.Color().setRGB(0.30, 0.17, 0.09)
  const white = new THREE.Color(0xffffff)
  const cur = new THREE.Color()

  const existing = hasColor ? geo.attributes.color : null
  const out = new Float32Array(pos.count * 3)

  for (let i = 0; i < pos.count; i++) {
    const px = pos.getX(i)
    const py = pos.getY(i)
    const pz = pos.getZ(i)
    const ny = norm.getY(i)

    if (existing) {
      cur.setRGB(existing.getX(i), existing.getY(i), existing.getZ(i))
    } else {
      cur.copy(white)
    }

    const n = 0.65 + 0.7 * hash3(Math.round(px * 6), Math.round(py * 6), Math.round(pz * 6))
    if (!existing) {
      const upAmt = Math.min(0.85, Math.pow(Math.max(0, ny), 1.35) * 0.56 * n)
      cur.lerp(dustCol, upAmt)
    }

    if (isBerm) {
      const hBlend = Math.pow(Math.max(0, 1 - Math.max(0, py + 0.08) / 1.15), 1.45)
      const nBerm = 0.82 + 0.36 * hash2(Math.round(px * 4), Math.round(pz * 4), 17)
      cur.lerp(terrainCol, Math.min(0.95, hBlend * 0.9 * nBerm))
    }

    out[i * 3] = cur.r
    out[i * 3 + 1] = cur.g
    out[i * 3 + 2] = cur.b
  }

  geo.setAttribute('color', new THREE.BufferAttribute(out, 3))
  return true
}

function sampleGeoLuminance(geo) {
  const col = geo?.attributes?.color
  if (!col || col.count === 0) return null
  let r = 0
  let g = 0
  let b = 0
  const step = Math.max(1, Math.floor(col.count / 64))
  let samples = 0
  for (let i = 0; i < col.count; i += step) {
    r += col.getX(i)
    g += col.getY(i)
    b += col.getZ(i)
    samples++
  }
  r /= samples
  g /= samples
  b /= samples
  return { r, g, b, lum: 0.2126 * r + 0.7152 * g + 0.0722 * b }
}

function classifyMaterial(mat, geo) {
  if (!mat) return 'skip'
  const emLum = mat.emissive ? mat.emissive.r + mat.emissive.g + mat.emissive.b : 0
  if (mat.transparent || (mat.transmission && mat.transmission > 0.01)) {
    if (mat.clearcoat > 0.5 || mat.opacity < 0.6) return 'domeGlass'
    return 'skip'
  }
  if (emLum > 0.05) return 'emissive'

  const c = mat.color || new THREE.Color(1, 1, 1)
  const hsl = { h: 0, s: 0, l: 1 }
  c.getHSL(hsl)
  const metal = mat.metalness ?? 0
  const rough = mat.roughness ?? 0.5

  if (mat.clearcoat > 0.4 && hsl.l < 0.2 && hsl.h > 0.5 && hsl.h < 0.72) {
    return 'solar'
  }
  if (mat.map && hsl.l < 0.22 && metal < 0.4) {
    return 'solar'
  }

  if (hsl.s > 0.22 && hsl.h > 0.2 && hsl.h < 0.45) {
    return 'plant'
  }
  if (!mat.vertexColors && rough > 0.9 && metal < 0.05 && hsl.l < 0.25 && hsl.h < 0.14) {
    return 'soil'
  }

  const vSample = mat.vertexColors ? sampleGeoLuminance(geo) : null
  const effR = vSample ? c.r * vSample.r : c.r
  const effG = vSample ? c.g * vSample.g : c.g
  const effB = vSample ? c.b * vSample.b : c.b
  const effColor = new THREE.Color(effR, effG, effB)
  const effHsl = { h: 0, s: 0, l: 0.5 }
  effColor.getHSL(effHsl)

  if (metal >= 0.88 && (rough <= 0.32 || (effHsl.h > 0.07 && effHsl.h < 0.16 && effHsl.s > 0.25))) {
    return 'gold'
  }

  if (metal >= 0.65) {
    if (rough > 0.46 || effHsl.l < 0.36) return 'darkMetal'
    return 'aluminium'
  }

  if (rough >= 0.88 && metal <= 0.05) {
    if (mat.bumpMap || (effHsl.h > 0.04 && effHsl.h < 0.12 && effHsl.s > 0.2 && effHsl.l > 0.22)) {
      return 'berm'
    }
    if (effHsl.l < 0.28) return 'rubber'
  }

  if (effHsl.l < 0.24 && metal < 0.35) {
    return 'rubber'
  }

  if (effHsl.s > 0.42 && effHsl.h >= 0.02 && effHsl.h <= 0.13 && metal < 0.4) {
    return 'accent'
  }

  if (effHsl.s > 0.35 && effHsl.h > 0.52 && effHsl.h < 0.68 && metal < 0.4) {
    return 'accent'
  }

  if (mat.bumpMap && metal < 0.2 && rough < 0.6) {
    return 'mliWhite'
  }

  return 'composite'
}

function getUpgradedMaterial(kind, origMat, useVertexColors) {
  if (!materialCache) materialCache = new Map()
  const maps = getSharedMaps()
  const side = origMat.side ?? THREE.FrontSide
  const baseHex = useVertexColors ? 0xffffff : origMat.color ? origMat.color.getHex() : 0xffffff
  const key = `${kind}|${useVertexColors ? 1 : 0}|${side}|${baseHex.toString(16)}`

  if (materialCache.has(key)) return materialCache.get(key)

  let mat = null
  if (kind === 'composite') {
    mat = new THREE.MeshStandardMaterial({
      color: baseHex,
      map: maps.scuffMap,
      roughness: 0.72,
      metalness: 0.06,
      roughnessMap: maps.grimeRoughness,
      normalMap: maps.panelNormal,
      normalScale: new THREE.Vector2(0.32, 0.32),
      vertexColors: useVertexColors,
      side
    })
  } else if (kind === 'mliWhite') {
    mat = new THREE.MeshStandardMaterial({
      color: baseHex,
      map: maps.scuffMap,
      roughness: 0.56,
      metalness: 0.1,
      roughnessMap: maps.grimeRoughness,
      normalMap: maps.mliNormal,
      normalScale: new THREE.Vector2(0.55, 0.55),
      vertexColors: useVertexColors,
      side
    })
  } else if (kind === 'gold') {
    mat = new THREE.MeshPhysicalMaterial({
      color: baseHex,
      roughness: 0.34,
      metalness: 0.94,
      roughnessMap: maps.scuffRoughness,
      normalMap: maps.mliNormal,
      normalScale: new THREE.Vector2(0.68, 0.68),
      clearcoat: 0.28,
      clearcoatRoughness: 0.24,
      vertexColors: useVertexColors,
      side
    })
  } else if (kind === 'aluminium') {
    mat = new THREE.MeshStandardMaterial({
      color: baseHex,
      map: maps.scuffMap,
      roughness: 0.44,
      metalness: 0.86,
      roughnessMap: maps.scuffRoughness,
      normalMap: maps.panelNormal,
      normalScale: new THREE.Vector2(0.24, 0.24),
      vertexColors: useVertexColors,
      side
    })
  } else if (kind === 'darkMetal') {
    mat = new THREE.MeshStandardMaterial({
      color: baseHex,
      map: maps.scuffMap,
      roughness: 0.62,
      metalness: 0.76,
      roughnessMap: maps.grimeRoughness,
      normalMap: maps.panelNormal,
      normalScale: new THREE.Vector2(0.28, 0.28),
      vertexColors: useVertexColors,
      side
    })
  } else if (kind === 'rubber') {
    mat = new THREE.MeshStandardMaterial({
      color: baseHex,
      roughness: 0.92,
      metalness: 0.04,
      roughnessMap: maps.grimeRoughness,
      normalMap: maps.panelNormal,
      normalScale: new THREE.Vector2(0.18, 0.18),
      vertexColors: useVertexColors,
      side
    })
  } else if (kind === 'accent') {
    mat = new THREE.MeshStandardMaterial({
      color: baseHex,
      map: maps.scuffMap,
      roughness: 0.56,
      metalness: 0.14,
      roughnessMap: maps.scuffRoughness,
      normalMap: maps.panelNormal,
      normalScale: new THREE.Vector2(0.2, 0.2),
      vertexColors: useVertexColors,
      side
    })
  } else if (kind === 'berm') {
    mat = new THREE.MeshStandardMaterial({
      color: baseHex,
      roughness: 0.98,
      metalness: 0.0,
      roughnessMap: maps.hirise,
      bumpMap: maps.hirise,
      bumpScale: 0.06,
      vertexColors: useVertexColors,
      side
    })
  } else if (kind === 'plant') {
    mat = new THREE.MeshStandardMaterial({
      color: origMat.color.getHex(),
      roughness: 0.78,
      metalness: 0.0,
      roughnessMap: maps.grimeRoughness,
      side
    })
  } else if (kind === 'soil') {
    mat = new THREE.MeshStandardMaterial({
      color: origMat.color.getHex(),
      roughness: 0.97,
      metalness: 0.0,
      bumpMap: maps.hirise,
      bumpScale: 0.03,
      side
    })
  }

  if (mat) materialCache.set(key, mat)
  return mat
}

function upgradeSolarInPlace(mat) {
  const maps = getSharedMaps()
  mat.map = maps.solarMap
  mat.normalMap = maps.solarNormal
  mat.normalScale = new THREE.Vector2(0.28, 0.28)
  mat.roughnessMap = maps.grimeRoughness
  if (mat.clearcoat !== undefined) {
    mat.clearcoatNormalMap = maps.panelNormal
    mat.clearcoatNormalScale = new THREE.Vector2(0.06, 0.06)
  }
  mat.needsUpdate = true
}

function upgradeDomeGlassInPlace(mat, geo) {
  const maps = getSharedMaps()
  ensureBoxUVs(geo, 0.22, false)
  mat.roughness = Math.max(mat.roughness ?? 0.2, 0.28)
  mat.roughnessMap = maps.grimeRoughness
  mat.color.lerp(new THREE.Color(0xc89a70), 0.18)
  if (mat.clearcoat !== undefined) {
    mat.clearcoatRoughness = 0.26
  }
  mat.needsUpdate = true
}

function dressGroupInternal(group, allowBerms) {
  if (!group || group.userData.__dressed) return
  group.userData.__dressed = true

  const processedGeos = new WeakSet()
  const upgradedSolar = new WeakSet()
  const upgradedGlass = new WeakSet()

  group.traverse((obj) => {
    if (!obj.isMesh || !obj.geometry || !obj.material) return
    if (Array.isArray(obj.material)) return

    const geo = obj.geometry
    const mat = obj.material
    let kind = classifyMaterial(mat, geo)
    if (!allowBerms && kind === 'berm') kind = 'rubber'

    if (kind === 'skip' || kind === 'emissive') return

    if (kind === 'domeGlass') {
      if (!upgradedGlass.has(mat)) {
        upgradeDomeGlassInPlace(mat, geo)
        upgradedGlass.add(mat)
      }
      return
    }

    if (kind === 'solar') {
      if (!processedGeos.has(geo)) {
        ensureBoxUVs(geo, 0.55, true)
        processedGeos.add(geo)
      }
      if (!upgradedSolar.has(mat)) {
        upgradeSolarInPlace(mat)
        upgradedSolar.add(mat)
      }
      return
    }

    const uvScale = kind === 'berm' ? 0.18 : kind === 'mliWhite' || kind === 'gold' ? 0.52 : 0.36
    let hasVColors = !!geo.attributes.color
    if (!processedGeos.has(geo)) {
      ensureBoxUVs(geo, uvScale, false)
      if (kind !== 'plant' && kind !== 'soil') {
        hasVColors = applyDustVertexColors(geo, kind === 'berm', true)
      }
      processedGeos.add(geo)
    }

    const nextMat = getUpgradedMaterial(kind, mat, hasVColors)
    if (nextMat) {
      obj.material = nextMat
    }
  })
}

export function dressHabitat(group) {
  dressGroupInternal(group, true)
}

export function dressVehicle(group) {
  dressGroupInternal(group, false)
}
