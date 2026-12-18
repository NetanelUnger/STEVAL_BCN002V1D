import { AudioMeter, decode, isLab, lab, labChannels, readLab, type LabChannel,
  type Channel, type Sample, type Packet } from './protocol.ts'
import { webBluetooth, type Link, type Receive } from './transport.ts'

export type Mode = 'overview' | 'motion' | 'environment' | 'sound' | LabChannel
export const hasSound = (mode: Mode) => mode === 'sound' || mode === 'lab:sound'
export function subscriptions(mode: Mode): LabChannel[] {
  if (isLab(mode)) return [mode]
  if (mode === 'motion') return ['lab:acceleration','lab:gyroscope','lab:magnetic','lab:distance','lab:rotation','lab:heading']
  if (mode === 'environment') return ['lab:temperature','lab:humidity','lab:pressure']
  return mode === 'sound' ? labChannels : labChannels.filter(k => k !== lab('sound'))
}
export type Phase = Mode | 'battery' | 'resuming'
type Options = {
  onData: (value: Sample, packet?: Packet) => void
  onQuality?: (packet: Packet) => void
  onDisconnect: (error?: unknown) => void
  onPhase?: (phase: Phase) => void
  mode?: Mode
}

export async function connectBlueTile(options: Options, open = webBluetooth) {
  let meter = new AudioMeter()
  let closed = false
  let mode = options.mode ?? 'overview'
  let interrupt: (() => void) | undefined
  let link: Link | undefined
  const active = new Set<Channel>()

  const receive: Receive = (key, data) => {
    if (closed || !active.has(key)) return
    if (isLab(key)) {
      const packet = readLab(key, data)
      if (!packet) return
      options.onQuality?.(packet)
      if (packet.data) options.onData(packet.data, packet)
      return
    }
    if (key === 'sync') return meter.sync(data)
    const sample = key === 'audio' ? meter.push(data) : decode(key, data)
    if (sample) options.onData(sample)
  }

  function disconnect() {
    if (closed) return
    closed = true
    interrupt?.()
    link?.close()
  }
  function lost(error?: unknown) {
    if (closed) return
    disconnect()
    options.onDisconnect(error)
  }

  const board = await open(receive, lost)
  link = board
  const split = labChannels.some(key => board.available.has(key))
  const unsupported = split
    ? labChannels.slice(0,8).some(key => !board.available.has(key))
    : !board.available.has('motion') || !board.available.has('environment')
  if (closed || unsupported || (!split && isLab(mode))) {
    board.close()
    throw new Error('חסרים ערוצי מדידה. בדקו את קושחת הלוח וחברו את TileLab1 או את BCN-002.')
  }

  // GATT operations are serialized. Enabling motion/rotation resets proximity
  // in SensorDemo, so distance must be subscribed last.
  async function select(next: Channel[]) {
    for (const key of [...active].reverse()) {
      if (closed) return
      if (!next.includes(key)) {
        await board.change(key, false)
        active.delete(key)
      }
    }
    for (const key of next) {
      if (closed) return
      if (board.available.has(key) && !active.has(key)) {
        active.add(key)
        await board.change(key, true)
      }
    }
  }

  function delay(ms: number, canInterrupt = true) {
    return new Promise<void>(resolve => {
      const done = () => { clearTimeout(timer); interrupt = undefined; resolve() }
      const timer = setTimeout(done, ms)
      if (canInterrupt) interrupt = done
    })
  }

  const motion: Channel[] = ['motion', 'rotation', 'compass', 'distance']
  const canListen = split ? board.available.has('lab:sound') :
    board.available.has('audio') && board.available.has('sync') && board.available.has('led')
  let nextBattery = 0
  let nextEnvironment = 0
  async function run() {
    while (!closed) {
      const target: Mode = mode
      if (split) {
        await select(subscriptions(target))
        if (closed || target !== mode) continue
        options.onPhase?.(target)
        await new Promise<void>(resolve => { interrupt = resolve })
        interrupt = undefined
        continue
      }
      if (target === 'sound' && !canListen) throw new Error('ערוצי המיקרופון אינם זמינים בלוח.')
      if (active.has('audio') && target !== 'sound') {
        // BlueVoice stops the sensor timer. A temporary LED subscription
        // restarts it without changing the LED value or writing any command.
        options.onPhase?.('resuming')
        await select(['led'])
        await delay(180, false)
        nextEnvironment = 0
        continue
      }
      const now = Date.now()
      let phase: Phase = target
      let dwell = 60000
      if (target === 'overview') {
        if (now >= nextBattery && board.available.has('battery')) {
          phase = 'battery'
          nextBattery = now + 60000
          nextEnvironment = 0
          dwell = 350
        } else if (now >= nextEnvironment) {
          phase = 'environment'
          // Battery uses a 1 s timer. Other sensors use 40–100 ms timers.
          dwell = active.has('battery') ? 1170 : 320
          nextEnvironment = now + dwell + 4500
        } else {
          phase = 'motion'
          dwell = nextEnvironment - now
        }
      }
      if (phase === 'sound' && !active.has('audio')) meter = new AudioMeter()
      const group: Channel[] = phase === 'sound' ? ['sync', 'audio'] :
        phase === 'motion' ? motion : phase === 'battery' ? ['battery'] : ['environment']
      await select(group)
      if (closed || target !== mode) continue
      options.onPhase?.(phase)
      await delay(dwell)
    }
  }
  void run().catch(lost)
  return {
    name: board.name,
    channels: board.available,
    split,
    canListen,
    disconnect,
    setMode(next: Mode) {
      if (closed || next === mode || (!split && isLab(next))) return
      mode = next
      nextEnvironment = 0
      interrupt?.()
    },
  }
}
export type Connection = Awaited<ReturnType<typeof connectBlueTile>>
