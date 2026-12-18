import { chromium } from 'playwright-core'
import { mkdirSync, readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { serve } from '../serve.mjs'

const {server,url}=await serve()
const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'chrome'})
const frames=JSON.parse(readFileSync('tests/tilelab1.json','utf8'))
const errors=[]
mkdirSync('.local',{recursive:true})
try {
  const p=await browser.newPage()
  p.setDefaultTimeout(6000)
  p.on('pageerror',e=>errors.push(e.message))
  p.on('response',response=>{ if (response.status()>=400) errors.push(response.url()) })
  // Simulate only the GATT boundary. Bytes come from the compiled ARM application.
  await p.addInitScript(({service,chars})=>{
    const active=new Set()
    const all=Object.entries(chars).map(([uuid,hex])=>{
      const bytes=Uint8Array.from(hex.match(/../g),n=>parseInt(n,16))
      return Object.assign(new EventTarget(),{uuid,value:new DataView(bytes.buffer),properties:{notify:true,read:true},
        async startNotifications(){active.add(this);return this},
        async stopNotifications(){active.delete(this);return this}})
    })
    const gatt={connected:false,async connect(){this.connected=true;return this},
      disconnect(){this.connected=false;active.clear()},
      async getPrimaryService(id){
        if(id!==service)throw Error('Service mismatch')
        return {getCharacteristics:async()=>all}
      }}
    const device=Object.assign(new EventTarget(),{name:'TileLab1',gatt})
    Object.defineProperty(navigator,'bluetooth',{value:{async requestDevice(options){
      if(!options.optionalServices.includes(service))throw Error('Missing service')
      if(window.cancelChooser)throw new DOMException('Cancelled','NotFoundError')
      return device
    }}})
    window.active=()=>active.size
    window.drop=()=>{gatt.disconnect();device.dispatchEvent(new Event('gattserverdisconnected'))}
    window.setInterval(()=>{for (const c of active)c.dispatchEvent(new Event('characteristicvaluechanged'))},80)
  },frames)
  await p.goto(url)
  await p.waitForSelector('.sensor')
  assert.equal(await p.locator('.sensor').count(),6)
  assert.equal(await p.locator('#lines g').count(),6)
  async function assertEmpty() {
    assert.equal(await p.locator('#status').getAttribute('data-state'),'offline')
    assert.equal(await p.locator('.sensor canvas:visible').count(),0)
    assert.equal(await p.locator('.value strong, .axes').count(),0)
    assert.equal(await p.locator('#csv').isDisabled(),true)
    assert.equal(await p.locator('#pause').isDisabled(),true)
    assert.doesNotMatch(await p.locator('body').innerText(),/הדגמה|מדומים/)
    for (const v of await p.locator('.value,.mini bdi,.instruments bdi').allTextContents())
      assert.doesNotMatch(v,/\d/)
  }
  await assertEmpty()
  await p.evaluate(()=>{window.cancelChooser=true})
  await p.click('#connect')
  await assertEmpty()
  await p.evaluate(()=>{window.cancelChooser=false})
  for(const [width,height] of [[340,745],[390,844],[768,1024],[910,780],[1280,800],[1440,900]]){
    await p.setViewportSize({width,height})
    await p.waitForTimeout(200)
    assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
    assert.ok(await p.evaluate(()=>document.querySelector('#board').clientWidth>100))
    if (width===390) {
      await p.screenshot({path:'.local/offline-mobile.png',fullPage:true})
      await p.locator('.mini').first().click()
      await p.waitForSelector('dialog[open]')
      await p.keyboard.press('Escape')
    }
  }
  await p.screenshot({path:'.local/offline.png'})
  for(const card of await p.locator('.sensor').all()){
    await card.click()
    await p.waitForSelector('dialog[open]')
    assert.ok((await p.locator('#description').textContent()).length>20)
    await p.click('#close')
  }
  await p.click('#connect')
  await p.waitForFunction(()=>window.active()===10)
  await p.waitForFunction(()=>document.querySelector('.range .value').textContent.includes('432'))
  assert.ok((await p.locator('.sound .value').textContent()).includes('כבוי'))
  await p.click('#pause')
  const frozen=await p.locator('.range .value').textContent()
  await p.waitForTimeout(380)
  assert.equal(await p.locator('.range .value').textContent(),frozen)
  const download=p.waitForEvent('download')
  await p.click('#csv')
  const file=await download
  const data=readFileSync(await file.path(),'utf8')
  assert.ok(data.includes(',live,')&&!data.includes(',demo,'))
  await p.click('#pause')
  await p.click('#audio')
  await p.waitForFunction(()=>window.active()===11)
  await p.waitForFunction(()=>document.querySelector('.sound .value').textContent.includes('-18.3'))
  await p.click('.imu')
  await p.locator('#tabs button').last().click()
  assert.match(await p.locator('#readout').innerText(),/1400/)
  await p.screenshot({path:'.local/detail.png'})
  await p.click('#close')
  await p.click('#audio')
  await p.waitForFunction(()=>window.active()===10)
  await p.click('#pause')
  await p.click('.magnet')
  await p.waitForSelector('#readout .axes')
  await p.evaluate(()=>window.drop())
  await assertEmpty()
  assert.ok(await p.locator('#plot').isHidden())
  await p.click('#close')
  assert.doesNotMatch(await p.locator('.range .value').innerText(),/432/)
  await p.click('#connect')
  await p.waitForFunction(()=>window.active()===10)
  await p.click('#connect')
  await assertEmpty()
  await p.click('a.wiki')
  await p.waitForSelector('#game')
  assert.equal(await p.locator('tbody tr').count(),11)
  await p.screenshot({path:'.local/wiki.png'})
  await p.click('#start')
  await p.waitForFunction(()=>window.active()===6)
  await p.waitForFunction(()=>document.querySelector('#state').textContent.includes('הטו'))
  await p.click('#start')
  assert.equal(await p.evaluate(()=>window.active()),0)
  await p.setViewportSize({width:360,height:790})
  assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
  await p.screenshot({path:'.local/wiki-mobile.png'})
  assert.deepEqual(errors,[])
  console.log('Browser passed: six sizes, six sensors, pause, CSV, BLE transitions, loss, Wiki and tilt input')
} finally { await browser.close();server.close() }
