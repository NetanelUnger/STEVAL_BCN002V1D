import test from 'node:test'
import assert from 'node:assert/strict'
import { AudioMeter, channels, decode, uuid, type Channel, type Sample } from '../src/protocol.ts'
import { connectBlueTile, type Phase } from '../src/bluetile.ts'
import type { Receive } from '../src/transport.ts'

function frame(hex: string) {
  const b = Buffer.from(hex, 'hex')
  return new DataView(b.buffer, b.byteOffset, b.byteLength)
}

test('Captured BCN-002 environmental, supply and range records', () => {
  assert.deepEqual(decode('environment', frame('fc0789860100a902dd000000')),
    { pressure: 999.77, humidity: 68.1, temperature: 22.1 })
  assert.equal(decode('environment', frame('00000000000000009cff'))?.temperature, -10)
  assert.deepEqual(decode('battery', frame('e12be803cf0c008001')), { charge: 100, voltage: 3.279 })
  assert.equal(decode('distance', frame('f0088487'))?.distance, 1924)
  assert.equal(decode('distance', frame('0000ffff'))?.distance, null)
})

test('Captured motion packet, little-endian signed axes and SI conversions', () => {
  const sample = decode('motion', frame('fd078aff1001c6030700d6ff07009bfed7025400'))
  assert.deepEqual(sample, {
    acceleration: { x: -0.118, y: 0.272, z: 0.966 },
    gyroscope: { x: 0.07, y: -0.42, z: 0.07 },
    magnetic: { x: -35.7, y: 72.7, z: 8.4 },
  })
  assert.equal(decode('compass', frame('72176a5f'))?.heading, 244.26)
  const q = decode('rotation', frame('721731ff09fa7e20'))!.rotation!
  assert.ok(Math.abs(Math.hypot(q.x, q.y, q.z, q.w) - 1) < 1e-6)
  assert.equal(q.x, -0.0207)
})

test('Ignore truncated data without inventing zeroes', () => {
  for (const ch of channels) assert.equal(decode(ch, frame('0000')), undefined)
  assert.equal(new Set(channels.map(uuid)).size, channels.length)
})

test('BlueVoice 50 ms windows, DC rejection, state resync and bounded levels', () => {
  const meter = new AudioMeter()
  meter.sync(frame('000064000000'))
  const quiet = frame('00'.repeat(20))
  for (let n = 0; n < 9; n++) assert.equal(meter.push(quiet), undefined)
  assert.deepEqual(meter.push(quiet), { sound: -96, peak: -96 })
  meter.sync(frame('0f00a8f3ffff'))
  let level
  for (let n = 0; n < 10; n++) level = meter.push(frame('f7'.repeat(20)))
  assert.ok(level && level.sound > -10 && level.sound <= 0 && level.peak >= level.sound)
})

test('SensorDemo notification priority, sound exit timer restart, and safe disconnect', async () => {
  const calls: string[] = []
  const phases: Phase[] = []
  const samples: Sample[] = []
  let rx!: Receive
  const session = await connectBlueTile({
    mode: 'motion', onData: s => samples.push(s), onDisconnect: assert.fail,
    onPhase: p => phases.push(p),
  }, async receive => {
    rx = receive
    return {
      name: 'BCN-002', available: new Set(channels),
      change: async (key: Channel, on: boolean) => { calls.push((on ? '+' : '-') + key) },
      close: () => calls.push('closed'),
    }
  })
  const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))
  try {
    await wait(5)
    assert.deepEqual(calls, ['+motion', '+rotation', '+compass', '+distance'])
    rx('distance', frame('f0088487'))
    session.setMode('sound')
    await wait(5)
    assert.deepEqual(calls.slice(-2), ['+sync', '+audio'])
    session.setMode('environment')
    await wait(230)
    assert.deepEqual(calls.slice(-5), ['-audio', '-sync', '+led', '-led', '+environment'])
    assert.deepEqual(phases, ['motion', 'sound', 'resuming', 'environment'])
  } finally { session.disconnect() }
  rx('distance', frame('f0088487'))
  assert.deepEqual(samples, [{distance: 1924}])
  assert.equal(calls.at(-1), 'closed')
})
