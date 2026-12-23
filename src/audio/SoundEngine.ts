import type { Physics, Cue } from '../player/Physics'
export class SoundEngine {
  private ctx?: AudioContext
  private out!: GainNode
  private noise!: AudioBuffer
  private rolls: { gain: GainNode; f: BiquadFilterNode; src: AudioBufferSourceNode }[] = []
  private engine?: { tone: OscillatorNode; gain: GainNode }
  private nextCrowd = 0
  mute = false
  unlock() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume().catch(() => {})
      return
    }
    if (!window.AudioContext) return
    try {
      const c = (this.ctx = new AudioContext()),
        g = (this.out = c.createGain())
      g.gain.value = this.mute ? 0 : 0.25
      g.connect(c.destination)
      const n = (this.noise = c.createBuffer(1, c.sampleRate * 2, c.sampleRate)),
        d = n.getChannelData(0)
      for (let i = 0; i < d.length; i++) d[i] = 2 * Math.random() - 1
      for (const hz of [600, 2600, 1150]) {
        const src = c.createBufferSource(),
          f = c.createBiquadFilter(),
          gain = c.createGain()
        src.buffer = n
        src.loop = true
        f.type = 'bandpass'
        f.frequency.value = hz
        f.Q.value = hz === 1150 ? 10 : 1.25
        gain.gain.value = 0
        src.connect(f).connect(gain).connect(g)
        src.start()
        this.rolls.push({ gain, src, f })
      }
    } catch {
      this.ctx = undefined
    }
  }
  toggle() {
    this.mute = !this.mute
    if (this.ctx) this.out.gain.setTargetAtTime(this.mute ? 0 : 0.25, this.ctx.currentTime, 0.03)
  }
  drive(p: Physics, running: boolean, driving = false) {
    if (!this.ctx) return
    const t = this.ctx.currentTime,
      s = Math.min(1, p.speed / (driving ? 27 : 16))
    // Only create the low, filtered engine voice once a car is actually used.
    if (driving && !this.engine) {
      const tone = this.ctx.createOscillator(),
        gain = this.ctx.createGain()
      tone.type = 'triangle'
      gain.gain.value = 0
      tone.connect(gain).connect(this.out)
      tone.start()
      this.engine = { tone, gain }
    }
    if (this.engine) {
      this.engine.tone.frequency.setTargetAtTime(46 + 51 * s, t, 0.12)
      this.engine.gain.gain.setTargetAtTime(driving && running ? 0.1 + 0.1 * s : 0, t, 0.07)
    }
    for (let i = 0; i < this.rolls.length; i++) {
      const r = this.rolls[i],
        v = running
          ? i === 0 && p.ground
            ? (driving ? 0.16 : 0.35) * s
            : i === 1 && p.rail
              ? 0.36
              : i === 2 && p.skid
                ? 0.52
                : 0
          : 0
      r.gain.gain.setTargetAtTime(v, t, 0.035)
      r.src.playbackRate.setTargetAtTime(0.55 + 1.25 * s, t, 0.04)
      r.f.frequency.setTargetAtTime(
        i === 0 ? (driving ? 170 + 450 * s : 320 + 1350 * s) : i === 2 ? 1050 + s * 300 : 2400 + 800 * s,
        t,
        0.04,
      )
    }
  }
  private transient(frequency: number, end: number, lowpass: number, amp: number, duration: number) {
    const c = this.ctx
    if (!c || this.mute || c.state !== 'running') return
    const t = c.currentTime
    const noise = c.createBufferSource(),
      f = c.createBiquadFilter(),
      tone = c.createOscillator(),
      gain = c.createGain()
    noise.buffer = this.noise
    f.type = 'lowpass'
    f.frequency.value = lowpass
    tone.type = 'triangle'
    tone.frequency.setValueAtTime(frequency, t)
    tone.frequency.exponentialRampToValueAtTime(end, t + duration)
    gain.gain.setValueAtTime(0.001, t)
    gain.gain.exponentialRampToValueAtTime(amp, t + 0.006)
    gain.gain.exponentialRampToValueAtTime(0.001, t + duration)
    noise.connect(f).connect(gain)
    tone.connect(gain)
    gain.connect(this.out)
    noise.start(t)
    tone.start(t)
    noise.stop(t + duration + 0.01)
    tone.stop(t + duration + 0.01)
  }
  crowdImpact(strength: number, car: boolean) {
    const c = this.ctx
    if (!c || this.mute || c.currentTime < this.nextCrowd) return
    this.nextCrowd = c.currentTime + 0.16
    this.transient(
      car ? 112 : 310,
      car ? 52 : 130,
      car ? 530 : 1850,
      0.16 + strength * (car ? 0.4 : 0.34),
      car ? 0.145 : 0.095,
    )
  }
  door() {
    this.transient(390, 164, 2160, 0.29, 0.084)
  }
  cue(k: Cue) {
    if (!this.ctx || this.mute) return
    const c = this.ctx
    const blip = (f: number, to: number, d: number, v: number, delay = 0, type: OscillatorType = 'sine') => {
      const b = c.createOscillator(),
        e = c.createGain(),
        t = c.currentTime + delay
      b.type = type
      b.frequency.setValueAtTime(f, t)
      b.frequency.exponentialRampToValueAtTime(to, t + d)
      e.gain.setValueAtTime(0.001, t)
      e.gain.exponentialRampToValueAtTime(v, t + 0.004)
      e.gain.exponentialRampToValueAtTime(0.0001, t + d)
      b.connect(e).connect(this.out)
      b.start(t)
      b.stop(t + d + 0.02)
    }
    if (['pop', 'land', 'fall', 'rail', 'flip', 'shove'].includes(k)) {
      const pop = k === 'pop',
        f = c.createBiquadFilter(),
        src = c.createBufferSource(),
        g = c.createGain(),
        t = c.currentTime
      src.buffer = this.noise
      f.type = 'lowpass'
      f.frequency.value = pop ? 5800 : k === 'rail' ? 6500 : 1400
      g.gain.setValueAtTime(0.64, t)
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.11)
      src.connect(f).connect(g).connect(this.out)
      src.start(t)
      src.stop(t + 0.14)
      blip(pop ? 690 : k === 'rail' ? 1250 : 186, pop ? 175 : 62, 0.135, 0.49, 0, 'triangle')
    } else if (k !== 'skid') {
      const scale =
        k === 'win'
          ? [392, 494, 587, 740, 988]
          : k === 'bell'
            ? [740, 988]
            : k === 'bank'
              ? [494, 659]
              : [293, 440]
      scale.forEach((v, i) => blip(v, v, 0.39, 0.24, i * 0.079))
    }
  }
}
