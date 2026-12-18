import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { setImmediate as next } from 'node:timers/promises'
import { connectBlueTile } from '../src/bluetile.ts'
import { LAB_SERVICE, labChannels, allChannels, uuid, readLab, decode,
  type LabChannel, type Channel, type Sample } from '../src/protocol.ts'
import type { Receive } from '../src/transport.ts'

// Produced by firmware/emulate.py executing the release ARM ELF with simulated I/O.
const frames = JSON.parse(readFileSync(new URL('./tilelab1.json',import.meta.url),'utf8'))
function view(hex: string) {
  const bytes = Buffer.from(hex,'hex')
  return new DataView(bytes.buffer,bytes.byteOffset,bytes.length)
}
const frame = (key: LabChannel) => view(frames.chars[uuid(key)])
test('TileLab1 ARM packets decode independently with matching service, UUIDs, units and signs', () => {
  assert.equal(frames.service, LAB_SERVICE)
  assert.equal(new Set(allChannels.map(key => uuid(key).slice(0,8))).size, allChannels.length)
  assert.deepEqual(Object.keys(frames.chars).sort(), labChannels.map(uuid).sort())
  const samples: Sample[] = [
    { acceleration:{x:-0.61,y:0.305,z:1} }, { gyroscope:{x:1400,y:-1330,z:0.14} },
    { magnetic:{x:-45,y:30,z:4500} }, {distance:432}, {temperature:-12.5}, {humidity:63.2},
    {pressure:1013.25}, {sound:-18.33,peak:-18.26}, {voltage:3.25}, {heading:127.25},
    {rotation:{x:0,y:0,z:-.6,w:.8}},
  ]
  for (const [i,key] of labChannels.entries()) {
    assert.deepEqual(decode(key,frame(key)),samples[i])
    const bytes = frames.chars[uuid(key)]
    assert.equal(readLab(key,view(bytes.slice(2))),undefined)
    assert.equal(readLab(key,view(bytes+'00')),undefined)
  }
  assert.equal(readLab('lab:acceleration',frame('lab:acceleration'))?.tick,50)
})
test('Invalid and disabled channels never emit zero measurements', () => {
  assert.deepEqual(readLab('lab:distance',view('ffffffff030000')),
    {quality:'range',tick:4294967295,signal:'distance',data:{distance:null}})
  assert.equal(readLab('lab:temperature',view('00000000030000')),undefined)
  assert.equal(readLab('lab:temperature',view('00000000020000'))?.quality,'fault')
  assert.equal(readLab('lab:sound',view('000000000400000000'))?.quality,'off')
  assert.equal(decode('lab:pressure',view('000000000100000000')),undefined)
  assert.equal(readLab('lab:distance',view('00000000ff0000')),undefined)
})
test('Each CCCD works in isolation, microphone is opt-in, concurrent mode keeps all other subscriptions', async () => {
  const active = new Set<Channel>(), calls: string[] = [], samples: Sample[] = []
  let rx!: Receive, inFlight = false
  const board = await connectBlueTile({onData: s => samples.push(s), onDisconnect: assert.fail},async receive => {
    rx = receive
    return {name:'TileLab1', available:new Set(labChannels), close:() => active.clear(),
      async change(key,on) {
        assert.equal(inFlight,false)
        inFlight = true
        await Promise.resolve()
        if (on) active.add(key)
        else active.delete(key)
        calls.push((on?'+':'-')+key)
        inFlight = false
      }}
  })
  await next()
  assert.equal(board.split,true)
  assert.equal(active.size,10)
  assert.ok(!active.has('lab:sound'))
  board.setMode('sound')
  await next()
  assert.equal(active.size,11)
  assert.equal(calls.length,11)
  board.setMode('overview')
  await next()
  assert.equal(calls.at(-1),'-lab:sound')
  for (const target of labChannels) {
    board.setMode(target)
    await next()
    assert.deepEqual([...active],[target])
    samples.length = 0
    for (const key of labChannels) rx(key,frame(key))
    assert.deepEqual(samples,[decode(target,frame(target))])
  }
  board.disconnect()
  rx('lab:rotation',frame('lab:rotation'))
  assert.equal(samples.length,1)
  assert.equal(active.size,0)
})
test('Reject an incomplete split service before starting notifications', async () => {
  let closed = false
  await assert.rejects(connectBlueTile({onData:assert.fail,onDisconnect:assert.fail}, async () => ({
    name:'TileLab1', available:new Set(labChannels.filter(k=>k!=='lab:humidity')),
    change:assert.fail, close(){closed=true},
  })),/חסרים/)
  assert.ok(closed)
})
