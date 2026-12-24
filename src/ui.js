function formatTime(sec) {
  const clamped = Math.max(0, Math.floor(sec))
  const m = Math.floor(clamped / 60)
  const s = clamped % 60
  return `${m}:${s < 10 ? '0' : ''}${s}`
}

export function createUI({
  duration,
  acts,
  initialQuality = 'high',
  hidden = false,
  onPlayToggle,
  onSeek,
  onSkip,
  onQuality
}) {
  const root = document.getElementById('ui-root')
  if (hidden) {
    root.classList.add('is-hidden')
  }

  const captionLayer = document.createElement('div')
  captionLayer.className = 'caption-layer'
  captionLayer.style.opacity = '0'

  const captionText = document.createElement('div')
  captionText.className = 'caption-text'
  captionLayer.appendChild(captionText)
  root.appendChild(captionLayer)

  const bar = document.createElement('div')
  bar.className = 'control-bar'

  const playBtn = document.createElement('button')
  playBtn.type = 'button'
  playBtn.className = 'ui-btn ui-play'
  playBtn.textContent = 'Play'

  const timeLabel = document.createElement('div')
  timeLabel.className = 'ui-time'
  timeLabel.textContent = `0:00 / ${formatTime(duration)}`

  const scrubber = document.createElement('input')
  scrubber.type = 'range'
  scrubber.className = 'ui-scrubber'
  scrubber.min = '0'
  scrubber.max = String(duration)
  scrubber.step = '0.1'
  scrubber.value = '0'

  const actLabel = document.createElement('div')
  actLabel.className = 'ui-act'
  actLabel.textContent = acts && acts.length ? acts[0].title : ''

  const skipBtn = document.createElement('button')
  skipBtn.type = 'button'
  skipBtn.className = 'ui-btn'
  skipBtn.textContent = 'Skip \u203a'

  const qualitySelect = document.createElement('select')
  qualitySelect.className = 'ui-select'
  const optHigh = document.createElement('option')
  optHigh.value = 'high'
  optHigh.textContent = 'High'
  const optLow = document.createElement('option')
  optLow.value = 'low'
  optLow.textContent = 'Low'
  qualitySelect.appendChild(optHigh)
  qualitySelect.appendChild(optLow)
  qualitySelect.value = initialQuality === 'low' ? 'low' : 'high'

  bar.appendChild(playBtn)
  bar.appendChild(timeLabel)
  bar.appendChild(scrubber)
  bar.appendChild(actLabel)
  bar.appendChild(skipBtn)
  bar.appendChild(qualitySelect)
  root.appendChild(bar)

  let dragging = false
  let lastPointerTime = performance.now()
  let lastKind = ''
  let lastText = ''

  function markActivity() {
    lastPointerTime = performance.now()
    bar.classList.remove('bar-faded')
  }

  window.addEventListener('pointermove', markActivity, { passive: true })
  window.addEventListener('pointerdown', markActivity, { passive: true })
  window.addEventListener('keydown', markActivity, { passive: true })

  playBtn.addEventListener('click', () => {
    markActivity()
    if (onPlayToggle) onPlayToggle()
  })

  scrubber.addEventListener('pointerdown', () => {
    dragging = true
    markActivity()
  })

  window.addEventListener('pointerup', () => {
    dragging = false
  })

  scrubber.addEventListener('input', () => {
    markActivity()
    const val = parseFloat(scrubber.value)
    if (onSeek && Number.isFinite(val)) onSeek(val)
  })

  skipBtn.addEventListener('click', () => {
    markActivity()
    if (onSkip) onSkip()
  })

  qualitySelect.addEventListener('change', () => {
    markActivity()
    if (onQuality) onQuality(qualitySelect.value)
  })

  function findActTitle(t) {
    if (!acts || !acts.length) return ''
    for (let i = 0; i < acts.length; i++) {
      const a = acts[i]
      if (t >= a.start && t < a.end) return a.title
    }
    return acts[acts.length - 1].title
  }

  function update(t, playing, caption) {
    playBtn.textContent = playing ? 'Pause' : 'Play'
    timeLabel.textContent = `${formatTime(t)} / ${formatTime(duration)}`
    if (!dragging) {
      scrubber.value = String(Math.max(0, Math.min(duration, t)))
    }
    actLabel.textContent = findActTitle(t)

    if (playing && !dragging && performance.now() - lastPointerTime > 2500) {
      bar.classList.add('bar-faded')
    } else {
      bar.classList.remove('bar-faded')
    }

    if (caption && caption.text && caption.opacity > 0.001) {
      const kind = caption.kind || 'line'
      if (kind !== lastKind) {
        captionText.className = `caption-text caption-${kind}`
        lastKind = kind
      }
      if (caption.text !== lastText) {
        captionText.textContent = caption.text
        lastText = caption.text
      }
      captionLayer.style.opacity = String(Math.max(0, Math.min(1, caption.opacity)))
    } else {
      captionLayer.style.opacity = '0'
    }
  }

  function showStart(onStart) {
    if (hidden) return
    const overlay = document.createElement('div')
    overlay.className = 'start-overlay'

    const title = document.createElement('h1')
    title.className = 'start-title'
    title.textContent = 'Dust and Distance'

    const sub = document.createElement('p')
    sub.className = 'start-sub'
    sub.textContent = 'A ten-minute real-time film. Best with sound and headphones.'

    const btn = document.createElement('button')
    btn.type = 'button'
    btn.className = 'ui-btn start-btn'
    btn.textContent = 'Play'

    overlay.appendChild(title)
    overlay.appendChild(sub)
    overlay.appendChild(btn)
    root.appendChild(overlay)

    btn.addEventListener('click', () => {
      overlay.remove()
      markActivity()
      if (onStart) onStart()
    })
  }

  function setQualityValue(q) {
    qualitySelect.value = q === 'low' ? 'low' : 'high'
  }

  return { update, showStart, setQualityValue }
}
