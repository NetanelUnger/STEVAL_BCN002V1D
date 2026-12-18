// ST BlueTile BLE_SensorDemo. Sensor packets begin with a 16-bit board tick.
// The last two bytes of the 12-byte environmental packet are unused.
export const SERVICE = '00000000-0001-11e1-9ab4-0002a5d5c51b'
const ids = {
  environment: '001c0000', motion: '00e00000', distance: '02000000',
  battery: '00020000', rotation: '00000100', compass: '00000040',
  audio: '08000000', sync: '40000000', led: '20000000',
} as const
const suffix = '-7602-4c48-9b4d-407a63ef1101'
export const LAB_SERVICE = '53b10000' + suffix
// [UUID index, exact packet length] matches firmware/protocol.h
export const layout = {
  acceleration: [1,11], gyroscope: [2,17], magnetic: [3,17], distance: [4,7],
  temperature: [5,7], humidity: [6,7], pressure: [7,9], sound: [8,9],
  voltage: [9,7], heading: [10,7], rotation: [11,13],
} as const
export type Signal = keyof typeof layout
export type LabChannel = `lab:${Signal}`
export type Channel = keyof typeof ids | LabChannel
export const lab = (signal: Signal): LabChannel => `lab:${signal}`
export const signalOf = (key: LabChannel) => key.slice(4) as Signal
export const isLab = (key: string): key is LabChannel =>
  key.startsWith('lab:') && Object.hasOwn(layout, key.slice(4))
export const channels = Object.keys(ids) as (keyof typeof ids)[]
export const labChannels = (Object.keys(layout) as Signal[]).map(lab)
export const allChannels: Channel[] = [...channels, ...labChannels]
export const uuid = (key: Channel) => isLab(key)
  ? '53b100' + layout[signalOf(key)][0].toString(16).padStart(2,'0') + suffix
  : ids[key] + '-0001-11e1-ac36-0002a5d5c51b'

export type Axes = { x: number; y: number; z: number }
export type Sensors = {
  acceleration: Axes  // g, includes gravity
  gyroscope: Axes     // °/s
  magnetic: Axes      // µT
  temperature: number // °C
  humidity: number    // %RH
  pressure: number    // hPa
  distance: number | null // mm, null when out of range
  sound: number       // RMS dBFS
  peak: number        // peak dBFS
  voltage: number     // V
  charge: number      // firmware estimate in percent
  heading: number     // degrees
  rotation: Axes & { w: number }
}
export type Sample = Partial<Sensors>

export type Quality = 'ok' | 'starting' | 'fault' | 'range' | 'off'
export type Packet = { signal: Signal; tick: number; quality: Quality; data?: Sample }
export function readLab(key: LabChannel, view: DataView): Packet | undefined {
  const signal = signalOf(key)
  if (view.byteLength !== layout[signal][1]) return
  const tick = view.getUint32(0,true)
  const quality = (['ok','starting','fault','range','off'] as const)[view.getUint8(4)]
  if (!quality || (quality === 'range' && signal !== 'distance') || (quality === 'off' && signal !== 'sound')) return
  if (quality !== 'ok') return {signal, tick, quality, data: quality === 'range' ? {distance:null} : undefined}
  const i16 = (offset = 5) => view.getInt16(offset,true)
  const u16 = () => view.getUint16(5,true)
  const vector = (divisor: number) => ({
    x: view.getInt32(5,true)/divisor, y: view.getInt32(9,true)/divisor, z: view.getInt32(13,true)/divisor,
  })
  let data: Sample
  switch (signal) {
    case 'acceleration': data = {acceleration:{x:i16()/1000, y:i16(7)/1000, z:i16(9)/1000}}; break
    case 'gyroscope': data = {gyroscope:vector(1000)}; break
    case 'magnetic': data = {magnetic:vector(10)}; break
    case 'distance': data = {distance:u16()}; break
    case 'temperature': data = {temperature:i16()/10}; break
    case 'humidity': data = {humidity:u16()/10}; break
    case 'pressure': data = {pressure:view.getUint32(5,true)/100}; break
    case 'sound': data = {sound:i16()/100, peak:i16(7)/100}; break
    case 'voltage': data = {voltage:u16()/1000}; break
    case 'heading': data = {heading:u16()/100}; break
    case 'rotation': data = {rotation:{x:i16()/10000, y:i16(7)/10000, z:i16(9)/10000, w:i16(11)/10000}}; break
  }
  return {signal, tick, quality, data}
}

export function decode(channel: Channel, data: DataView): Sample | undefined {
  if (isLab(channel)) return readLab(channel, data)?.data
  const length = data.byteLength
  const u16 = (i: number) => data.getUint16(i, true)
  const i16 = (i: number) => data.getInt16(i, true)
  const xyz = (i: number, scale: number) => ({
    x: i16(i) / scale, y: i16(i + 2) / scale, z: i16(i + 4) / scale,
  })
  switch (channel) {
    case 'environment':
      if (length >= 10) return {
        pressure: data.getInt32(2, true) / 100, humidity: u16(6) / 10, temperature: i16(8) / 10,
      }
      break
    case 'motion':
      if (length >= 20) return { acceleration: xyz(2, 1000), gyroscope: xyz(8, 100), magnetic: xyz(14, 10) }
      break
    case 'distance':
      if (length >= 4) {
        const mm = u16(2) & 0x7fff
        return { distance: mm > 0 && mm <= 4000 ? mm : null }
      }
      break
    case 'battery':
      if (length >= 9) return { voltage: u16(4) / 1000, charge: u16(2) / 10 }
      break
    case 'compass':
      if (length >= 4) return { heading: (u16(2) / 100) % 360 }
      break
    case 'rotation':
      if (length >= 8) {
        const { x, y, z } = xyz(2, 10000)
        const w = Math.sqrt(Math.max(0, 1 - x*x - y*y - z*z))
        return { rotation: { x, y, z, w } }
      }
  }
}

// IMA ADPCM, 8 kHz. BlueVoice sends the low nibble first and a separate
// 6-byte state update. Reduce each 50 ms window to numbers, never save PCM.
const steps = [
  7,8,9,10,11,12,13,14,16,17,19,21,23,25,28,31,34,37,41,45,50,55,60,66,73,80,
  88,97,107,118,130,143,157,173,190,209,230,253,279,307,337,371,408,449,494,
  544,598,658,724,796,876,963,1060,1166,1282,1411,1552,1707,1878,2066,2272,
  2499,2749,3024,3327,3660,4026,4428,4871,5358,5894,6484,7132,7845,8630,9493,
  10442,11487,12635,13899,15289,16818,18500,20350,22385,24623,27086,29794,32767,
]
const changes = [-1, -1, -1, -1, 2, 4, 6, 8]
const db = (value: number) => Math.max(-96, 20 * Math.log10(value / 32768))
export class AudioMeter {
  private index = 0
  private predictor = 0
  private count = 0
  private sum = 0
  private squares = 0
  private min = 32767
  private max = -32768

  sync(data: DataView) {
    if (data.byteLength !== 6 || data.getUint16(0,true) > 88) return
    this.index = data.getUint16(0,true)
    this.predictor = data.getInt32(2,true)
  }

  private add(code: number) {
    const step = steps[this.index]
    const delta = (step >> 3) + (code & 4 ? step : 0) +
      (code & 2 ? step >> 1 : 0) + (code & 1 ? step >> 2 : 0)
    const pcm = Math.max(-32768, Math.min(32767, this.predictor + (code & 8 ? -delta : delta)))
    this.predictor = pcm
    this.index = Math.max(0, Math.min(88, this.index + changes[code & 7]))
    this.sum += pcm
    this.squares += pcm * pcm
    this.min = Math.min(this.min, pcm)
    this.max = Math.max(this.max, pcm)
    this.count++
  }

  push(data: DataView) {
    if (data.byteLength !== 20) return
    for (let i = 0; i < data.byteLength; i++) {
      const byte = data.getUint8(i)
      this.add(byte & 15)
      this.add(byte >> 4)
    }
    if (this.count < 400) return
    const mean = this.sum / this.count
    const sound = db(Math.sqrt(Math.max(0, this.squares / this.count - mean * mean)))
    const peak = db(Math.min(32768, Math.max(this.max - mean, mean - this.min)))
    this.count = this.sum = this.squares = 0
    this.min = 32767
    this.max = -32768
    return { sound, peak }
  }
}
