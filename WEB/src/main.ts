import { connectBlueTile, type Connection } from './bluetile.ts'
import { uuid, lab, type Sample, type Packet } from './protocol.ts'
import { csv, History, type Source } from './history.ts'
import { example } from './sensors.ts'
import { drawIcons, icon } from './icons.ts'
import { paint, el } from './map.ts'

drawIcons()
const btn=(id:string)=>el<HTMLButtonElement>(id)
let connection:Connection | undefined
let history=new History()
let source:Source='offline'
let audio=false
let frozen: {history:History, time:number} | undefined
let demoStart=0, demoTime=0
let attempt=0

function updateControls() {
  const live=source==='live', demo=source==='demo', pending=source==='connecting'
  const status=el('status')
  status.dataset.state=source
  status.textContent=demo?'הדגמה · נתונים מדומים':pending?'ממתין לחיבור':live?
    'שידור חי · '+connection?.name:'הלוח מנותק'
  btn('connect').disabled=pending
  btn('connect').querySelector('span')!.textContent=live?'ניתוק הלוח':pending?'מתחבר…':'חיבור ללוח'
  btn('demo').hidden=demo||pending||live
  btn('audio').hidden=!live || !connection?.canListen
  btn('audio').querySelector('span')!.textContent=audio?'כיבוי מד קול':'הפעלת מד קול'
  btn('audio').setAttribute('aria-pressed',String(audio))
  btn('pause').disabled=btn('csv').disabled=!(live||demo)
  btn('pause').setAttribute('aria-pressed',String(!!frozen))
  btn('pause').querySelector('span')!.textContent=frozen?'המשך':'השהיה'
  btn('pause').querySelector('i')!.innerHTML=icon(frozen?'play':'pause')
  paintNow()
}
function notice(message='') {
  el('notice').hidden=!message
  el('notice').textContent=message
}
function reset(next:Source) {
  frozen=undefined
  history=new History()
  source=next
  audio=false
  notice()
  updateControls()
}
function disconnect(message='') {
  ++attempt
  connection?.disconnect()
  connection=undefined
  reset('offline')
  notice(message)
}
function demo() {
  reset('demo')
  demoStart=Date.now()
  demoTime=demoStart-10000
  refresh()
}
function paintNow() {
  paint(frozen?.history??history,frozen?.time??Date.now(),source,audio||source==='demo',connection?.split===false,!!frozen)
}
function refresh() {
  const now=Date.now()
  if (source==='demo') {
    demoTime=Math.max(demoTime,now-10000)
    while (demoTime<=now) {
      history.push({time:demoTime,data:example((demoTime-demoStart)/1000)})
      demoTime+=100
    }
  }
  if (!frozen) paintNow()
}
function setAudio(on:boolean) {
  if (!connection || source!=='live') return
  frozen=undefined
  audio=on
  history.clearSound()
  connection.setMode(on?'sound':'overview')
  if (on && !connection.split) notice('ב־BCN-002 שאר החיישנים מושהים בזמן מדידת הקול.')
  else notice()
  updateControls()
}

btn('connect').onclick=async()=>{
  if (connection) return disconnect()
  const token=++attempt
  const wasDemo=source==='demo'
  reset('connecting')
  try {
    const link=await connectBlueTile({
      onDisconnect:()=>{ if (token===attempt) disconnect('החיבור ללוח אבד. אפשר להתחבר מחדש.') },
      onQuality(packet) {
        if (token!==attempt || packet.data || (packet.signal==='sound'&&!audio)) return
        history.push({...packet,time:Date.now(),data:{}})
      },
      onData(data:Sample,packet?:Packet) {
        if (token!==attempt || (data.sound!==undefined && !audio)) return
        const time=Date.now()
        history.push({...packet,time,data})
        window.dispatchEvent(new CustomEvent('bluetile',{detail:{
          data,time,tick:packet?.tick,signal:packet?.signal,
          characteristic:packet ? uuid(lab(packet.signal)) : undefined,
        }}))
      },
    })
    if (token!==attempt) return link.disconnect()
    connection=link
    source='live'
    updateControls()
  } catch (error) {
    if (token!==attempt) return
    if (wasDemo) demo()
    else reset('offline')
    const e=error as Error
    if (e.name!=='NotFoundError') notice(e.name==='Error'?e.message:'החיבור נכשל. בדקו ש־Bluetooth פעיל וסגרו חיבורים אחרים ללוח.')
  }
}
btn('demo').onclick=demo
btn('audio').onclick=()=>setAudio(!audio)
btn('pause').onclick=()=>{
  frozen=frozen?undefined:{history:structuredClone(history),time:Date.now()}
  updateControls()
}
btn('csv').onclick=()=>{
  const points=(frozen?.history??history).points
  if (!points.length) { notice('טרם התקבלו מדידות.'); return }
  const a=document.createElement('a')
  a.href=URL.createObjectURL(new Blob([csv(points,source)],{type:'text/csv;charset=utf-8'}))
  a.download='BlueTile-'+source+'.csv'
  a.click()
  setTimeout(()=>URL.revokeObjectURL(a.href),2000)
}
document.addEventListener('visibilitychange',()=>{if (document.hidden && audio) setAudio(false)})
window.addEventListener('pagehide',()=>{ if (source!=='demo') disconnect() })
window.addEventListener('resize',paintNow)
demo()
setInterval(refresh,100)
