const ACT_SCALES = [
  [220.0, 261.63, 293.66, 329.63, 392.0, 440.0, 523.25],
  [196.0, 233.08, 261.63, 293.66, 311.13, 392.0],
  [174.61, 220.0, 261.63, 293.66, 349.23, 440.0],
  [220.0, 246.94, 293.66, 329.63, 392.0, 440.0, 493.88],
  [261.63, 293.66, 329.63, 392.0, 440.0, 523.25, 587.33],
  [196.0, 246.94, 293.66, 329.63, 392.0, 493.88],
  [220.0, 261.63, 329.63, 392.0, 440.0, 523.25],
  [261.63, 329.63, 392.0, 493.88, 523.25, 659.25]
]

const THEME_PATTERN = [0, -1, 2, -1, 4, 3, -1, 1, -1, 5, -1, 2, -1, -1, 4, -1]

function createNoiseBuffer(ac, seconds, brown = false) {
  const length = Math.floor(ac.sampleRate * seconds)
  const buffer = ac.createBuffer(1, length, ac.sampleRate)
  const data = buffer.getChannelData(0)
  let s = 48271
  let last = 0
  for (let i = 0; i < length; i++) {
    s = (s * 16807) % 2147483647
    const white = (s / 1073741823.5) - 1.0
    if (brown) {
      last = (last + 0.025 * white) / 1.025
      data[i] = last * 3.2
    } else {
      data[i] = white
    }
  }
  return buffer
}

export function createScore({ muted = false } = {}) {
  let ac = null
  let master = null
  let windGain = null
  let windFilter = null
  let droneGain = null
  let themeBus = null
  let roverGain = null
  let roverFilter = null
  let engineGain = null

  let prevFilmTime = -999
  let lastThemeStep = -1
  let lastBeatIndex = -1
  let lastAlarmIndex = -1

  function buildGraph() {
    const Ctx = window.AudioContext || window.webkitAudioContext
    if (!Ctx) return
    ac = new Ctx()

    const comp = ac.createDynamicsCompressor()
    comp.threshold.value = -16
    comp.knee.value = 18
    comp.ratio.value = 3.2
    comp.attack.value = 0.015
    comp.release.value = 0.25

    master = ac.createGain()
    master.gain.value = 0
    master.connect(comp)
    comp.connect(ac.destination)

    const whiteBuf = createNoiseBuffer(ac, 4.0, false)
    const brownBuf = createNoiseBuffer(ac, 4.0, true)

    const windSrc = ac.createBufferSource()
    windSrc.buffer = whiteBuf
    windSrc.loop = true
    windFilter = ac.createBiquadFilter()
    windFilter.type = 'bandpass'
    windFilter.frequency.value = 360
    windFilter.Q.value = 1.4

    const windLfo = ac.createOscillator()
    windLfo.type = 'sine'
    windLfo.frequency.value = 0.13
    const windLfoGain = ac.createGain()
    windLfoGain.gain.value = 180
    windLfo.connect(windLfoGain)
    windLfoGain.connect(windFilter.frequency)

    windGain = ac.createGain()
    windGain.gain.value = 0
    windSrc.connect(windFilter)
    windFilter.connect(windGain)
    windGain.connect(master)
    windSrc.start()
    windLfo.start()

    droneGain = ac.createGain()
    droneGain.gain.value = 0
    const droneLp = ac.createBiquadFilter()
    droneLp.type = 'lowpass'
    droneLp.frequency.value = 260
    droneLp.connect(droneGain)
    droneGain.connect(master)

    const d1 = ac.createOscillator()
    d1.type = 'sine'
    d1.frequency.value = 55.0
    d1.detune.value = -6
    const d2 = ac.createOscillator()
    d2.type = 'triangle'
    d2.frequency.value = 55.0
    d2.detune.value = 6
    const d3 = ac.createOscillator()
    d3.type = 'sine'
    d3.frequency.value = 82.41

    const dSubGain = ac.createGain()
    dSubGain.gain.value = 0.35
    const dFifthGain = ac.createGain()
    dFifthGain.gain.value = 0.16
    d1.connect(dSubGain)
    d2.connect(dSubGain)
    d3.connect(dFifthGain)
    dSubGain.connect(droneLp)
    dFifthGain.connect(droneLp)
    d1.start()
    d2.start()
    d3.start()

    themeBus = ac.createGain()
    themeBus.gain.value = 0.85
    const delay = ac.createDelay(1.0)
    delay.delayTime.value = 0.38
    const fb = ac.createGain()
    fb.gain.value = 0.28
    const delayLp = ac.createBiquadFilter()
    delayLp.type = 'lowpass'
    delayLp.frequency.value = 1600
    themeBus.connect(master)
    themeBus.connect(delay)
    delay.connect(delayLp)
    delayLp.connect(fb)
    fb.connect(delay)
    delayLp.connect(master)

    roverGain = ac.createGain()
    roverGain.gain.value = 0
    roverFilter = ac.createBiquadFilter()
    roverFilter.type = 'lowpass'
    roverFilter.frequency.value = 165
    roverFilter.Q.value = 2.2
    const roverOscA = ac.createOscillator()
    roverOscA.type = 'sawtooth'
    roverOscA.frequency.value = 46
    const roverOscB = ac.createOscillator()
    roverOscB.type = 'sawtooth'
    roverOscB.frequency.value = 92.4
    const rMix = ac.createGain()
    rMix.gain.value = 0.28
    roverOscA.connect(rMix)
    roverOscB.connect(rMix)
    rMix.connect(roverFilter)
    roverFilter.connect(roverGain)
    roverGain.connect(master)
    roverOscA.start()
    roverOscB.start()

    engineGain = ac.createGain()
    engineGain.gain.value = 0
    const engineLp = ac.createBiquadFilter()
    engineLp.type = 'lowpass'
    engineLp.frequency.value = 190
    const engineNoise = ac.createBufferSource()
    engineNoise.buffer = brownBuf
    engineNoise.loop = true
    const engineOsc = ac.createOscillator()
    engineOsc.type = 'sawtooth'
    engineOsc.frequency.value = 36
    const engineOscGain = ac.createGain()
    engineOscGain.gain.value = 0.32
    engineNoise.connect(engineLp)
    engineOsc.connect(engineOscGain)
    engineOscGain.connect(engineLp)
    engineLp.connect(engineGain)
    engineGain.connect(master)
    engineNoise.start()
    engineOsc.start()
  }

  function triggerPianoNote(freq, level, when) {
    if (!ac || !themeBus || level <= 0.005) return
    const partials = [
      [1.0, 0.55, 2.6],
      [2.0, 0.22, 1.7],
      [3.0, 0.09, 1.1],
      [4.02, 0.04, 0.65]
    ]
    const noteGain = ac.createGain()
    noteGain.gain.setValueAtTime(0.0001, when)
    noteGain.gain.linearRampToValueAtTime(level * 0.22, when + 0.014)
    noteGain.gain.exponentialRampToValueAtTime(0.0001, when + 2.8)
    noteGain.connect(themeBus)

    for (let i = 0; i < partials.length; i++) {
      const [mult, amp, dur] = partials[i]
      const osc = ac.createOscillator()
      const g = ac.createGain()
      osc.type = 'sine'
      osc.frequency.setValueAtTime(freq * mult, when)
      g.gain.setValueAtTime(amp, when)
      g.gain.exponentialRampToValueAtTime(0.001, when + dur)
      osc.connect(g)
      g.connect(noteGain)
      osc.start(when)
      osc.stop(when + dur + 0.05)
    }
  }

  function triggerHeartbeat(level, when) {
    if (!ac || !master || level <= 0.01) return
    const offsets = [0, 0.24]
    const peaks = [1.0, 0.68]
    for (let i = 0; i < 2; i++) {
      const t0 = when + offsets[i]
      const osc = ac.createOscillator()
      const g = ac.createGain()
      osc.type = 'sine'
      osc.frequency.setValueAtTime(74, t0)
      osc.frequency.exponentialRampToValueAtTime(34, t0 + 0.16)
      g.gain.setValueAtTime(0.0001, t0)
      g.gain.linearRampToValueAtTime(level * 0.42 * peaks[i], t0 + 0.018)
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.2)
      osc.connect(g)
      g.connect(master)
      osc.start(t0)
      osc.stop(t0 + 0.23)
    }
  }

  function triggerAlarmBeep(level, highTone, when) {
    if (!ac || !master || level <= 0.01) return
    const osc = ac.createOscillator()
    const g = ac.createGain()
    osc.type = 'sine'
    osc.frequency.setValueAtTime(highTone ? 1046.5 : 783.99, when)
    g.gain.setValueAtTime(0.0001, when)
    g.gain.linearRampToValueAtTime(level * 0.11, when + 0.008)
    g.gain.exponentialRampToValueAtTime(0.0001, when + 0.13)
    osc.connect(g)
    g.connect(master)
    osc.start(when)
    osc.stop(when + 0.15)
  }

  function resume() {
    if (muted) return
    if (!ac) buildGraph()
    if (ac && ac.state === 'suspended') {
      ac.resume()
    }
  }

  function update(t, audio, playing) {
    if (muted || !ac || !master) return
    const now = ac.currentTime

    if (!playing || !audio) {
      master.gain.setTargetAtTime(0, now, 0.08)
      prevFilmTime = t
      return
    }

    master.gain.setTargetAtTime(0.85, now, 0.12)

    const jumped = Math.abs(t - prevFilmTime) > 0.5
    prevFilmTime = t

    const windLvl = Math.max(0, Math.min(1, audio.wind || 0))
    const droneLvl = Math.max(0, Math.min(1, audio.drone || 0))
    const themeLvl = Math.max(0, Math.min(1, audio.theme || 0))
    const heartLvl = Math.max(0, Math.min(1, audio.heartbeat || 0))
    const alarmLvl = Math.max(0, Math.min(1, audio.alarm || 0))
    const roverLvl = Math.max(0, Math.min(1, audio.rover || 0))
    const engineLvl = Math.max(0, Math.min(1, audio.engine || 0))
    const actIdx = Math.max(0, Math.min(ACT_SCALES.length - 1, Math.floor(audio.act || 0)))

    windGain.gain.setTargetAtTime(windLvl * 0.34, now, 0.15)
    windFilter.frequency.setTargetAtTime(240 + windLvl * 560, now, 0.2)
    droneGain.gain.setTargetAtTime(droneLvl * 0.3, now, 0.25)
    roverGain.gain.setTargetAtTime(roverLvl * 0.18, now, 0.15)
    roverFilter.frequency.setTargetAtTime(120 + roverLvl * 140, now, 0.2)
    engineGain.gain.setTargetAtTime(engineLvl * 0.48, now, 0.12)

    const stepDur = 0.85
    const step = Math.floor(t / stepDur)
    if (jumped) {
      lastThemeStep = step
      lastBeatIndex = Math.floor(t / 1.05)
      lastAlarmIndex = Math.floor(t / 0.42)
      return
    }

    if (step !== lastThemeStep) {
      lastThemeStep = step
      if (themeLvl > 0.02) {
        const patIdx = ((step % THEME_PATTERN.length) + THEME_PATTERN.length) % THEME_PATTERN.length
        const deg = THEME_PATTERN[patIdx]
        if (deg >= 0) {
          const scale = ACT_SCALES[actIdx]
          const shift = (Math.floor(step / THEME_PATTERN.length) % 3)
          const freq = scale[(deg + shift) % scale.length]
          triggerPianoNote(freq, themeLvl, now + 0.01)
        }
      }
    }

    const beatIndex = Math.floor(t / 1.05)
    if (beatIndex !== lastBeatIndex) {
      lastBeatIndex = beatIndex
      if (heartLvl > 0.02) {
        triggerHeartbeat(heartLvl, now + 0.01)
      }
    }

    const alarmIndex = Math.floor(t / 0.42)
    if (alarmIndex !== lastAlarmIndex) {
      lastAlarmIndex = alarmIndex
      if (alarmLvl > 0.02) {
        triggerAlarmBeep(alarmLvl, alarmIndex % 2 === 0, now + 0.005)
      }
    }
  }

  return { resume, update }
}
