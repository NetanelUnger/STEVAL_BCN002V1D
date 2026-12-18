// Physical integration test, opt-in. Use only with a single TileLab1 in range.
// Uses real Web Bluetooth and an isolated Chromium profile. No browser mocks.
import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { serve } from '../serve.mjs'

mkdirSync('.local',{recursive:true})
const local=process.argv[2]?null:await serve()
const url=local?.url??process.argv[2]
const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'chrome'})
try {
  const page=await browser.newPage({viewport:{width:1360,height:850}})
  const client=await page.context().newCDPSession(page)
  await client.send('DeviceAccess.enable')
  const handled=new Set()
  client.on('DeviceAccess.deviceRequestPrompted',async({id,devices})=>{
    const tile=devices.find(d=>d.name==='TileLab1')
    if (!tile || handled.has(id)) return
    handled.add(id)
    console.log('Selecting TileLab1 in the Chrome Bluetooth chooser')
    await client.send('DeviceAccess.selectPrompt',{id,deviceId:tile.id})
  })
  page.on('pageerror',e=>console.error(e.message))
  await page.goto(url)
  await page.waitForSelector('.sensor')
  assert.equal(await page.locator('#status').getAttribute('data-state'),'offline')
  assert.equal(await page.locator('.value strong, .axes, .sensor canvas:visible').count(),0)
  assert.doesNotMatch(await page.locator('body').innerText(),/הדגמה|מדומים/)
  console.log('Web Bluetooth available',await page.evaluate(()=>!!navigator.bluetooth))
  await page.evaluate(()=>{
    window.samples={}
    window.addEventListener('bluetile',({detail:{signal,data,tick}})=>{
      const s=window.samples[signal]??={count:0}
      s.count++;s.data=data;s.tick=tick
    })
  })
  try {
    await page.click('#connect')
    await page.waitForSelector('#status[data-state="live"]',{timeout:25000})
    await page.click('#audio')
    await page.waitForFunction(()=>Object.values(window.samples).filter(s=>s.count>=2).length===11,null,{timeout:20000})
    const result=await page.evaluate(()=>window.samples)
    console.log(result)
    assert.equal(Object.keys(result).length,11)
    assert.ok(result.voltage.data.voltage>1.8)
    assert.ok(result.sound.data.sound<=result.sound.data.peak)
    assert.ok(result.humidity.data.humidity<=100)
    assert.ok(result.pressure.data.pressure>260)
    await page.waitForTimeout(4500)
    await page.screenshot({path:'.local/live.png',fullPage:true})
    await page.click('#audio')
    await page.waitForTimeout(600)
    const last=await page.evaluate(()=>window.samples.sound.count)
    await page.waitForTimeout(900)
    assert.equal(await page.evaluate(()=>window.samples.sound.count),last)
    await page.click('#connect')
    assert.equal(await page.locator('#status').getAttribute('data-state'),'offline')
    assert.equal(await page.locator('.value strong, .axes, .sensor canvas:visible').count(),0)
    console.log('Physical BLE dashboard passed, including microphone stop and disconnect')
    await page.waitForTimeout(1500)
    await page.goto(new URL('wiki.html#game',url).href)
    await page.click('#start')
    await page.waitForFunction(()=>document.querySelector('#state').textContent.includes('הטו'),null,{timeout:25000})
    await page.waitForTimeout(1200)
    assert.ok(await page.locator('#player').evaluate(p=>p.style.left.endsWith('%')))
    await page.click('#start')
    assert.equal(await page.locator('#state').innerText(),'מנותק')
    console.log('Reconnected from the Wiki and received real tilt input')
  } catch (e) {
    console.log(await page.evaluate(()=>[document.querySelector('#status,#state')?.textContent,document.querySelector('#notice')?.textContent,window.samples]))
    throw e
  }
} finally {
  await browser.close()
  local?.server.close()
}
