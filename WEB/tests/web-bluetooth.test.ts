import test from 'node:test'
import assert from 'node:assert/strict'
import { webBluetooth } from '../src/transport.ts'
import { channels, SERVICE, uuid } from '../src/protocol.ts'

// Test the browser contract without fake live measurements in the application.
class Characteristic extends EventTarget {
  value = new DataView(new ArrayBuffer(20))
  properties = { notify: true }
  uuid = uuid('motion')
  notifying = false
  async startNotifications() { this.notifying = true; return this }
  async stopNotifications() { this.notifying = false; return this }
}

test('Web Bluetooth requests the sensor service and removes stale listeners on a dropped link', async () => {
  const readings: string[] = []
  const notify = channels.map(key => Object.assign(new Characteristic(), { uuid: uuid(key) }))
  const gatt = {
    connected: false,
    async connect() { this.connected = true; return this },
    disconnect() { this.connected = false },
    async getPrimaryService(id: string) {
      assert.equal(id, SERVICE)
      return { getCharacteristics: async () => notify }
    },
  }
  const device = Object.assign(new EventTarget(), { name: 'BCN-002', gatt })
  const previousNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
  const bluetooth = {
    async requestDevice(opts: {filters: { namePrefix: string }[]; optionalServices: string[]}) {
      assert.ok(opts.filters.some(f => f.namePrefix === device.name))
      assert.ok(opts.optionalServices.includes(SERVICE))
      return device
    },
  }
  Object.defineProperty(globalThis, 'navigator', {value: { bluetooth }, configurable: true})
  Object.defineProperty(globalThis, 'window', {value: { isSecureContext: true }, configurable: true})
  try {
    let dropped = 0
    const link = await webBluetooth((key, view) => readings.push(key + view.byteLength), () => dropped++)
    assert.deepEqual([...link.available], channels)
    const motion = notify.find(c => c.uuid === uuid('motion'))!
    await link.change('motion', true)
    assert.ok(motion.notifying)
    motion.dispatchEvent(new Event('characteristicvaluechanged'))
    await link.change('motion', false)
    assert.ok(!motion.notifying)
    device.dispatchEvent(new Event('gattserverdisconnected'))
    device.dispatchEvent(new Event('gattserverdisconnected'))
    motion.dispatchEvent(new Event('characteristicvaluechanged'))
    assert.equal(dropped, 1)
    assert.equal(gatt.connected, false)
    assert.deepEqual(readings, ['motion20'])
  } finally {
    Reflect.deleteProperty(globalThis,'window')
    Reflect.deleteProperty(globalThis,'navigator')
    if (previousNavigator) Object.defineProperty(globalThis,'navigator',previousNavigator)
  }
})
