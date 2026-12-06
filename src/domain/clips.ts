// 盲听试听位的录音库。
// 现场没有随仓库附带音频文件，这里用 OfflineAudioContext 合成三组成对的
// 演示录音（同一动机、不同编码/均衡/压缩处理），渲染成 WAV Blob 后交给
// <audio> 播放；老师也可以上传本地录音替换甲/乙槽位。

export type SlotId = 'A' | 'B'
export const SLOT_LABEL: Record<SlotId, string> = { A: '甲', B: '乙' }

export interface LibraryClip {
  id: string
  name: string
  pair: string
  treatment: string
  duration: number
  summary: string
  build: (ctx: OfflineAudioContext, out: AudioNode) => void
}

export type ClipRef =
  | { kind: 'library'; id: string; name: string }
  | { kind: 'file'; token: string; name: string }

export interface ResolvedClip {
  url: string
  duration: number
  name: string
}

const SAMPLE_RATE = 44100
const CLIP_DURATION = 3.2

type Note = { at: number; freq: number; dur: number }

// 前半段是上行线索动机，后半段是下行回应，保证整段连贯可听。
const MOTIF_HIGH: Note[] = [
  { at: 0.05, freq: 440.0, dur: 0.55 },
  { at: 0.62, freq: 554.37, dur: 0.5 },
  { at: 1.12, freq: 659.25, dur: 0.46 },
  { at: 1.66, freq: 659.25, dur: 0.44 },
  { at: 2.16, freq: 554.37, dur: 0.5 },
  { at: 2.66, freq: 440.0, dur: 0.48 },
]

const MOTIF_LOW: Note[] = [
  { at: 0.05, freq: 220.0, dur: 0.55 },
  { at: 0.62, freq: 277.18, dur: 0.5 },
  { at: 1.12, freq: 329.63, dur: 0.46 },
  { at: 1.66, freq: 329.63, dur: 0.44 },
  { at: 2.16, freq: 277.18, dur: 0.5 },
  { at: 2.66, freq: 220.0, dur: 0.48 },
]

function scheduleTone(
  ctx: OfflineAudioContext,
  out: AudioNode,
  note: Note,
  partials: Array<{ ratio: number; gain: number; type?: OscillatorType }>,
  peak = 0.22,
) {
  const env = ctx.createGain()
  const start = note.at
  const end = Math.min(CLIP_DURATION, start + note.dur)
  env.gain.setValueAtTime(0.0001, start)
  env.gain.exponentialRampToValueAtTime(peak, start + 0.035)
  env.gain.exponentialRampToValueAtTime(peak * 0.62, start + note.dur * 0.55)
  env.gain.exponentialRampToValueAtTime(0.0001, end)
  env.connect(out)
  for (const partial of partials) {
    const osc = ctx.createOscillator()
    osc.type = partial.type ?? 'sine'
    osc.frequency.value = note.freq * partial.ratio
    const gain = ctx.createGain()
    gain.gain.value = partial.gain
    osc.connect(gain)
    gain.connect(env)
    osc.start(start)
    osc.stop(end + 0.03)
  }
}

function scheduleMotif(ctx: OfflineAudioContext, out: AudioNode, notes: Note[], partials: Array<{ ratio: number; gain: number; type?: OscillatorType }>, peak?: number) {
  for (const note of notes) scheduleTone(ctx, out, note, partials, peak)
}

function makeNoiseBuffer(ctx: OfflineAudioContext, seconds: number, pink = false): AudioBuffer {
  const length = Math.ceil(seconds * ctx.sampleRate)
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate)
  const data = buffer.getChannelData(0)
  let last = 0
  for (let i = 0; i < length; i++) {
    const white = Math.random() * 2 - 1
    if (pink) {
      last = (last + 0.02 * white) / 1.02
      data[i] = last * 3.2
    } else {
      data[i] = white
    }
  }
  return buffer
}

function noiseSource(ctx: OfflineAudioContext, buffer: AudioBuffer, loop = true): AudioBufferSourceNode {
  const source = ctx.createBufferSource()
  source.buffer = buffer
  source.loop = loop
  return source
}

function masterFade(ctx: OfflineAudioContext): GainNode {
  const master = ctx.createGain()
  master.gain.setValueAtTime(0.0001, 0)
  master.gain.exponentialRampToValueAtTime(0.9, 0.06)
  master.gain.setValueAtTime(0.9, CLIP_DURATION - 0.09)
  master.gain.exponentialRampToValueAtTime(0.0001, CLIP_DURATION)
  master.connect(ctx.destination)
  return master
}

const VOICE_PARTIALS = [
  { ratio: 1, gain: 1, type: 'triangle' as OscillatorType },
  { ratio: 2, gain: 0.5 },
  { ratio: 3, gain: 0.34 },
  { ratio: 4, gain: 0.22 },
  { ratio: 5, gain: 0.14 },
  { ratio: 6, gain: 0.09 },
  { ratio: 8, gain: 0.05 },
]

export const LIBRARY_CLIPS: LibraryClip[] = [
  {
    id: 'voice-low',
    name: '甲段 · 人声码率 96k 样段',
    pair: '人声码率',
    treatment: '低码率 / 带宽受限',
    duration: CLIP_DURATION,
    summary: '同一人声动机经 3.2kHz 低通与量化压缩，前半段发闷、带颗粒感。',
    build(ctx, out) {
      const master = masterFade(ctx)
      const shaper = ctx.createWaveShaper()
      const steps = 8
      const curve = new Float32Array(1025)
      for (let i = 0; i < curve.length; i++) {
        const x = (i / (curve.length - 1)) * 2 - 1
        curve[i] = Math.round(x * steps) / steps
      }
      shaper.curve = curve
      const lowpass = ctx.createBiquadFilter()
      lowpass.type = 'lowpass'
      lowpass.frequency.value = 3200
      lowpass.Q.value = 0.4
      shaper.connect(lowpass)
      lowpass.connect(master)
      scheduleMotif(ctx, shaper, MOTIF_HIGH, VOICE_PARTIALS, 0.2)
      const noise = noiseSource(ctx, makeNoiseBuffer(ctx, CLIP_DURATION + 0.2))
      const noiseFilter = ctx.createBiquadFilter()
      noiseFilter.type = 'lowpass'
      noiseFilter.frequency.value = 2600
      const noiseGain = ctx.createGain()
      noiseGain.gain.value = 0.02
      noise.connect(noiseFilter)
      noiseFilter.connect(noiseGain)
      noiseGain.connect(master)
      noise.start(0)
      noise.stop(CLIP_DURATION + 0.05)
      void out
    },
  },
  {
    id: 'voice-high',
    name: '乙段 · 人声码率 192k 样段',
    pair: '人声码率',
    treatment: '高码率 / 全带宽',
    duration: CLIP_DURATION,
    summary: '同一人声动机保留到 11kHz 带宽与高次泛音，前半段明亮、细节清楚。',
    build(ctx, out) {
      const master = masterFade(ctx)
      const lowpass = ctx.createBiquadFilter()
      lowpass.type = 'lowpass'
      lowpass.frequency.value = 11000
      lowpass.connect(master)
      scheduleMotif(ctx, lowpass, MOTIF_HIGH, VOICE_PARTIALS, 0.22)
      const air = noiseSource(ctx, makeNoiseBuffer(ctx, CLIP_DURATION + 0.2, true))
      const airFilter = ctx.createBiquadFilter()
      airFilter.type = 'highpass'
      airFilter.frequency.value = 6000
      const airGain = ctx.createGain()
      airGain.gain.value = 0.006
      air.connect(airFilter)
      airFilter.connect(airGain)
      airGain.connect(master)
      air.start(0)
      air.stop(CLIP_DURATION + 0.05)
      void out
    },
  },
  {
    id: 'bass-thick',
    name: '甲段 · 低频均衡加厚样段',
    pair: '低频均衡',
    treatment: '低频提升 +12dB',
    duration: CLIP_DURATION,
    summary: '同一低八度动机叠加 65Hz 低频床并做低频架式提升，前半段胸腔感明显。',
    build(ctx, out) {
      const master = masterFade(ctx)
      const shelf = ctx.createBiquadFilter()
      shelf.type = 'lowshelf'
      shelf.frequency.value = 180
      shelf.gain.value = 12
      shelf.connect(master)
      const mix = ctx.createGain()
      mix.gain.value = 1
      mix.connect(shelf)
      scheduleMotif(ctx, mix, MOTIF_LOW, VOICE_PARTIALS.map(p => ({ ...p, gain: p.gain * 0.8 })), 0.2)
      for (const freq of [65.41, 98.0]) {
        const osc = ctx.createOscillator()
        osc.type = 'sine'
        osc.frequency.value = freq
        const bed = ctx.createGain()
        bed.gain.setValueAtTime(0.0001, 0)
        bed.gain.exponentialRampToValueAtTime(freq === 65.41 ? 0.2 : 0.08, 0.18)
        bed.gain.setValueAtTime(freq === 65.41 ? 0.2 : 0.08, CLIP_DURATION - 0.2)
        bed.gain.exponentialRampToValueAtTime(0.0001, CLIP_DURATION)
        osc.connect(bed)
        bed.connect(mix)
        osc.start(0)
        osc.stop(CLIP_DURATION + 0.03)
      }
      void out
    },
  },
  {
    id: 'bass-flat',
    name: '乙段 · 低频均衡平直样段',
    pair: '低频均衡',
    treatment: '平直均衡',
    duration: CLIP_DURATION,
    summary: '同一低八度动机不加低频床，频段平直，前半段重心在中低频旋律。',
    build(ctx, out) {
      const master = masterFade(ctx)
      const mix = ctx.createGain()
      mix.connect(master)
      scheduleMotif(ctx, mix, MOTIF_LOW, VOICE_PARTIALS.map(p => ({ ...p, gain: p.gain * 0.8 })), 0.2)
      const osc = ctx.createOscillator()
      osc.type = 'sine'
      osc.frequency.value = 65.41
      const bed = ctx.createGain()
      bed.gain.setValueAtTime(0.0001, 0)
      bed.gain.exponentialRampToValueAtTime(0.028, 0.2)
      bed.gain.setValueAtTime(0.028, CLIP_DURATION - 0.2)
      bed.gain.exponentialRampToValueAtTime(0.0001, CLIP_DURATION)
      osc.connect(bed)
      bed.connect(mix)
      osc.start(0)
      osc.stop(CLIP_DURATION + 0.03)
      void out
    },
  },
  {
    id: 'ambient-pump',
    name: '甲段 · 环境声强压缩样段',
    pair: '环境声压缩',
    treatment: '强压缩 / 泵感',
    duration: CLIP_DURATION,
    summary: '同一环境噪声经 2Hz 增益泵动与带通，前半段起伏抽蓄明显。',
    build(ctx, out) {
      const master = masterFade(ctx)
      const band = ctx.createBiquadFilter()
      band.type = 'bandpass'
      band.frequency.value = 1400
      band.Q.value = 0.7
      const pump = ctx.createGain()
      pump.gain.value = 0.5
      band.connect(pump)
      pump.connect(master)
      const noise = noiseSource(ctx, makeNoiseBuffer(ctx, 2.0))
      noise.connect(band)
      noise.start(0)
      noise.stop(CLIP_DURATION + 0.05)
      const lfo = ctx.createOscillator()
      lfo.type = 'sine'
      lfo.frequency.value = 2.0
      const depth = ctx.createGain()
      depth.gain.value = 0.42
      lfo.connect(depth)
      depth.connect(pump.gain)
      lfo.start(0)
      lfo.stop(CLIP_DURATION + 0.03)
      const rumble = noiseSource(ctx, makeNoiseBuffer(ctx, 2.0, true))
      const rumbleFilter = ctx.createBiquadFilter()
      rumbleFilter.type = 'lowpass'
      rumbleFilter.frequency.value = 480
      const rumbleGain = ctx.createGain()
      rumbleGain.gain.value = 0.22
      rumble.connect(rumbleFilter)
      rumbleFilter.connect(rumbleGain)
      rumbleGain.connect(master)
      rumble.start(0)
      rumble.stop(CLIP_DURATION + 0.05)
      schedulePings(ctx, master)
      void out
    },
  },
  {
    id: 'ambient-natural',
    name: '乙段 · 环境声原底样段',
    pair: '环境声压缩',
    treatment: '未压缩 / 自然底',
    duration: CLIP_DURATION,
    summary: '同一环境噪声仅做带通与缓慢起伏，前半段平稳、纹理自然。',
    build(ctx, out) {
      const master = masterFade(ctx)
      const band = ctx.createBiquadFilter()
      band.type = 'bandpass'
      band.frequency.value = 1400
      band.Q.value = 0.7
      const steady = ctx.createGain()
      steady.gain.value = 0.62
      band.connect(steady)
      steady.connect(master)
      const noise = noiseSource(ctx, makeNoiseBuffer(ctx, 2.0))
      noise.connect(band)
      noise.start(0)
      noise.stop(CLIP_DURATION + 0.05)
      const lfo = ctx.createOscillator()
      lfo.type = 'sine'
      lfo.frequency.value = 0.32
      const depth = ctx.createGain()
      depth.gain.value = 0.08
      lfo.connect(depth)
      depth.connect(steady.gain)
      lfo.start(0)
      lfo.stop(CLIP_DURATION + 0.03)
      const rumble = noiseSource(ctx, makeNoiseBuffer(ctx, 2.0, true))
      const rumbleFilter = ctx.createBiquadFilter()
      rumbleFilter.type = 'lowpass'
      rumbleFilter.frequency.value = 480
      const rumbleGain = ctx.createGain()
      rumbleGain.gain.value = 0.16
      rumble.connect(rumbleFilter)
      rumbleFilter.connect(rumbleGain)
      rumbleGain.connect(master)
      rumble.start(0)
      rumble.stop(CLIP_DURATION + 0.05)
      schedulePings(ctx, master)
      void out
    },
  },
]

// 两组环境声共用的轻柔标记音，保证比较的是同一录音底。
function schedulePings(ctx: OfflineAudioContext, out: AudioNode) {
  for (const at of [0.25, 1.05, 1.85, 2.65]) {
    scheduleTone(ctx, out, { at, freq: 880, dur: 0.18 }, [{ ratio: 1, gain: 1 }], 0.05)
  }
}

const urlCache = new Map<string, string>()
const fileUrlCache = new Map<string, string>()

function writeAscii(view: DataView, offset: number, text: string) {
  for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i))
}

function audioBufferToWavUrl(buffer: AudioBuffer): string {
  const channels = buffer.numberOfChannels
  const frameCount = buffer.length
  const dataSize = frameCount * channels * 2
  const arrayBuffer = new ArrayBuffer(44 + dataSize)
  const view = new DataView(arrayBuffer)
  writeAscii(view, 0, 'RIFF')
  view.setUint32(4, 36 + dataSize, true)
  writeAscii(view, 8, 'WAVE')
  writeAscii(view, 12, 'fmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, channels, true)
  view.setUint32(24, buffer.sampleRate, true)
  view.setUint32(28, buffer.sampleRate * channels * 2, true)
  view.setUint16(32, channels * 2, true)
  view.setUint16(34, 16, true)
  writeAscii(view, 36, 'data')
  view.setUint32(40, dataSize, true)
  const channelsData = Array.from({ length: channels }, (_, c) => buffer.getChannelData(c))
  let offset = 44
  for (let frame = 0; frame < frameCount; frame++) {
    for (let channel = 0; channel < channels; channel++) {
      const sample = Math.max(-1, Math.min(1, channelsData[channel][frame]))
      view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true)
      offset += 2
    }
  }
  return URL.createObjectURL(new Blob([arrayBuffer], { type: 'audio/wav' }))
}

export function findLibraryClip(id: string): LibraryClip | undefined {
  return LIBRARY_CLIPS.find(clip => clip.id === id)
}

export async function renderLibraryClip(clip: LibraryClip): Promise<string> {
  const cached = urlCache.get(clip.id)
  if (cached) return cached
  const context = new OfflineAudioContext(1, Math.ceil(clip.duration * SAMPLE_RATE), SAMPLE_RATE)
  clip.build(context, context.destination)
  const rendered = await context.startRendering()
  const url = audioBufferToWavUrl(rendered)
  urlCache.set(clip.id, url)
  return url
}

export function registerFileClip(file: File): ClipRef {
  const token = 'file-' + crypto.randomUUID()
  fileUrlCache.set(token, URL.createObjectURL(file))
  return { kind: 'file', token, name: file.name }
}

function probeDuration(url: string): Promise<number> {
  return new Promise(resolve => {
    const audio = new Audio()
    const timer = window.setTimeout(() => {
      audio.removeAttribute('src')
      resolve(0)
    }, 4000)
    audio.onloadedmetadata = () => {
      window.clearTimeout(timer)
      resolve(Number.isFinite(audio.duration) ? audio.duration : 0)
    }
    audio.onerror = () => {
      window.clearTimeout(timer)
      resolve(0)
    }
    audio.src = url
  })
}

export async function resolveClip(ref: ClipRef): Promise<ResolvedClip> {
  if (ref.kind === 'library') {
    const clip = findLibraryClip(ref.id)
    if (!clip) throw new Error('内置录音样段已不存在，请重新选择甲乙录音。')
    const url = await renderLibraryClip(clip)
    return { url, duration: clip.duration, name: clip.name }
  }
  const url = fileUrlCache.get(ref.token)
  if (!url) throw new Error('上传的本地录音仅在选择它的窗口中可用，请改用内置样段或在本窗口完成答卷。')
  const duration = await probeDuration(url)
  return { url, duration, name: ref.name }
}

export const CLIP_PAIRS: Array<{ comparison: string; aId: string; bId: string }> = [
  { comparison: '人声码率', aId: 'voice-low', bId: 'voice-high' },
  { comparison: '低频均衡', aId: 'bass-thick', bId: 'bass-flat' },
  { comparison: '环境声压缩', aId: 'ambient-pump', bId: 'ambient-natural' },
]

export function defaultSlots(comparison: string): Record<SlotId, ClipRef> {
  const pair = CLIP_PAIRS.find(item => item.comparison === comparison) ?? CLIP_PAIRS[0]
  const a = findLibraryClip(pair.aId) ?? LIBRARY_CLIPS[0]
  const b = findLibraryClip(pair.bId) ?? LIBRARY_CLIPS[1]
  return {
    A: { kind: 'library', id: a.id, name: a.name },
    B: { kind: 'library', id: b.id, name: b.name },
  }
}
