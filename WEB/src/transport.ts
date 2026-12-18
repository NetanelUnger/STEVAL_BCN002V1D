import { channels, labChannels, LAB_SERVICE, SERVICE, uuid, type Channel } from './protocol.ts'

export interface Link {
  name: string
  available: Set<Channel>
  change: (channel: Channel, enabled: boolean) => Promise<void>
  close: () => void
}
export type Receive = (channel: Channel, data: DataView) => void

export async function webBluetooth(receive: Receive, onLost: () => void): Promise<Link> {
  if (!navigator.bluetooth || !window.isSecureContext) {
    throw new Error('לחיבור Bluetooth פתחו את האתר ב־Chrome או Edge במחשב עם Bluetooth, דרך HTTPS או localhost.')
  }
  const device = await navigator.bluetooth.requestDevice({
    filters: [{ namePrefix: 'TileLab1' }, { namePrefix: 'BCN-002' }, { namePrefix: 'BlueTile' },
      { services: [LAB_SERVICE] }, { services: [SERVICE] }],
    optionalServices: [SERVICE, LAB_SERVICE],
  })
  const gatt = device.gatt
  if (!gatt) throw new Error('לא ניתן לגשת לשירותי Bluetooth של הלוח.')
  const found = new Map<Channel, BluetoothRemoteGATTCharacteristic>()
  const listeners = new Map<Channel, () => void>()
  const lost = () => { close(); onLost() }
  function close() {
    device.removeEventListener('gattserverdisconnected', lost)
    for (const [key, fn] of listeners) found.get(key)?.removeEventListener('characteristicvaluechanged', fn)
    listeners.clear()
    if (gatt?.connected) gatt.disconnect()
  }
  device.addEventListener('gattserverdisconnected', lost)
  try {
    const server = await gatt.connect()
    const primary = device.name === 'BCN-002' ? SERVICE : LAB_SERVICE
    const fallback = primary === SERVICE ? LAB_SERVICE : SERVICE
    let split = primary === LAB_SERVICE
    const service = await server.getPrimaryService(primary).catch(error => {
      if (error.name !== 'NotFoundError') throw error
      split = !split
      return server.getPrimaryService(fallback)
    })
    const all = await service.getCharacteristics()
    for (const key of (split ? labChannels : channels)) {
      const ch = all.find(c => c.uuid === uuid(key) && c.properties.notify)
      if (!ch) continue
      found.set(key, ch)
      const handler = () => { if (ch.value) receive(key, ch.value) }
      listeners.set(key, handler)
      ch.addEventListener('characteristicvaluechanged', handler)
    }
    return {
      name: split ? 'TileLab1' : device.name || 'BlueTile',
      available: new Set(found.keys()),
      async change(key, enabled) {
        const ch = found.get(key)
        if (!ch) throw new Error('ערוץ המדידה המבוקש חסר בלוח.')
        if (enabled) await ch.startNotifications()
        else await ch.stopNotifications()
      },
      close,
    }
  } catch (error) { close(); throw error }
}
