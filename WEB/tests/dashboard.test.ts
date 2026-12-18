import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { History,csv } from '../src/history.ts'
import { sensors } from '../src/sensors.ts'
import { labChannels,layout,signalOf,uuid,LAB_SERVICE } from '../src/protocol.ts'

const read=(file:string)=>readFileSync(new URL('../public/'+file,import.meta.url),'utf8')
test('Firmware channels, diagram and API reference agree',()=>{
  const spec=JSON.parse(read('ble.json'))
  assert.equal(spec.service,LAB_SERVICE)
  assert.equal(Object.keys(spec.characteristics).length,11)
  for (const ch of labChannels) {
    const k=signalOf(ch)
    const c=spec.characteristics[k]
    assert.equal(c.uuid,uuid(ch))
    assert.equal(c.bytes,layout[k][1])
    assert.equal(c.offsets.at(-1)+Number(c.type.slice(1))/8,c.bytes)
    assert.ok(read('wiki.html').includes('id="'+k+'"'))
    assert.ok(read('wiki.html').includes(uuid(ch)))
  }
  assert.equal(sensors.length,6)
  assert.equal(new Set(sensors.flatMap(s=>s.keys)).size,8)
  assert.ok(read('wiki.html').includes(read('tilt.js').trim().replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')))
})
test('Range and sensor errors replace old readings, CSV distinguishes missing and zero',()=>{
  const h=new History()
  h.push({time:20,data:{temperature:0,distance:10}})
  h.push({time:200,data:{distance:null},tick:0,signal:'distance',quality:'range'})
  h.push({time:300,data:{},signal:'temperature',quality:'fault'})
  assert.equal(h.data.distance,null)
  assert.equal(h.data.temperature,undefined)
  assert.deepEqual(h.series.get('distance')?.at(-1)?.sample,[])
  const rows=csv(h.points,'live').split('\r\n').map(line=>line.split(','))
  for (const row of rows) assert.equal(row.length,rows[0].length)
  assert.equal(rows[1][rows[0].indexOf('temperature')],'0')
  assert.equal(rows[2][rows[0].indexOf('distance')],'')
  assert.equal(rows[2][2],'0')
  assert.equal(rows[3][4],'fault')
})
test('History is bounded and can clear old microphone readings',()=>{
  const h=new History()
  for (let time=0;time<130000;time+=100) h.push({data:{pressure:1010,sound:-55,peak:-45},time})
  assert.ok(h.points.length<=611)
  assert.ok(h.series.get('pressure')!.length<=611)
  h.clearSound()
  assert.equal(h.data.sound,undefined)
  assert.equal(h.data.peak,undefined)
  assert.equal(h.last.has('sound'),false)
})
