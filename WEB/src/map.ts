import { sensors, signals, type Sensor } from './sensors.ts'
import { icon } from './icons.ts'
import { graph, type History, type Source } from './history.ts'
import type { Signal } from './protocol.ts'

export const el = <T extends HTMLElement = HTMLElement>(id:string) => document.getElementById(id) as T
const stage = document.querySelector<HTMLElement>('.stage')!
const center = stage.querySelector<HTMLElement>('.center')!
const board = el('board')
const lines = document.querySelector<SVGSVGElement>('#lines')!
const detail = el<HTMLDialogElement>('detail')
const mobile = matchMedia('(max-width: 860px)')
let chosen: Sensor | undefined
let tab:Signal
let lastPaint: Parameters<typeof paint> | undefined

function select(s:Sensor, key:Signal) {
  chosen=s
  tab=key
  detail.style.setProperty('--accent',s.color)
  detail.querySelector('.badge')!.innerHTML=icon(s.id)
  el('detail-title').textContent=s.name
  el('chip').textContent=s.chip
  el('description').textContent=s.description
  detail.querySelector('.try span')!.textContent=s.experiment
  el<HTMLAnchorElement>('spec').href='wiki.html#'+key
  const tabs=el('tabs')
  tabs.replaceChildren()
  if (s.keys.length>1) for (const k of s.keys) {
    const btn=document.createElement('button')
    btn.textContent=signals[k][0]
    btn.setAttribute('aria-pressed',String(k===key))
    btn.onclick=()=>select(s,k)
    tabs.append(btn)
  }
  if (!detail.open) detail.showModal()
  if (lastPaint) paint(...lastPaint)
}
el('close').onclick=()=>detail.close()
detail.addEventListener('click',e=>{
  const b=detail.getBoundingClientRect()
  if (e.target===detail && (e.clientX<b.left||e.clientX>b.right||e.clientY<b.top||e.clientY>b.bottom)) detail.close()
})
function clearDetail() {
  el('readout').replaceChildren()
  el('plot-info').replaceChildren()
  const plot=el<HTMLCanvasElement>('plot')
  plot.getContext('2d')?.clearRect(0,0,plot.width,plot.height)
}
detail.onclose=()=>{ chosen=undefined; clearDetail(); focusPin() }

function focusPin(id?: string) {
  for (const g of lines.children) g.classList.toggle('hot',g.id === 'wire-'+id)
}

const cards = sensors.map((s,index)=>{
  const btn=document.createElement('button')
  const label=document.createElement('button')
  btn.className='sensor '+s.id
  label.className='mini'
  for (const item of [btn,label]) {
    item.style.setProperty('--accent',s.color)
    item.style.setProperty('--side',index<3?'1':'3')
    item.style.setProperty('--row',String(index%3+1))
    item.dir='rtl'
    item.onclick=()=>select(s,s.keys[0])
    item.onmouseenter=item.onfocus=()=>focusPin(s.id)
    item.onmouseleave=item.onblur=()=>focusPin()
    item.setAttribute('aria-label','פרטים על '+s.name+' '+s.chip)
  }
  btn.innerHTML='<span class="card-head"><span class="badge">'+icon(s.id)+'</span><span><strong>'+s.name+
    '</strong><code>'+s.chip+'</code></span><i class="expand">'+icon('expand')+'</i></span>'+
    '<span class="value" dir="ltr"></span><canvas aria-hidden="true"></canvas>'
  label.innerHTML=s.short+'<bdi></bdi>'
  stage.append(btn)
  el('mobile-map').append(label)
  return {s,btn,label,value:btn.querySelector<HTMLElement>('.value')!,mini:label.querySelector('bdi')!, chart:btn.querySelector('canvas')!}
})

// All coordinates come from the rendered sizes. The arrowheads point outwards.
function wire() {
  const c=center.getBoundingClientRect(), b=board.getBoundingClientRect()
  const small=mobile.matches
  lines.setAttribute('viewBox','0 0 '+c.width+' '+c.height)
  lines.innerHTML=cards.map(({s,btn,label},i)=>{
    const target=(small?label:btn).getBoundingClientRect()
    const side=i<3?-1:1
    const x=b.left-c.left+b.width*s.point[0]/600, y=b.top-c.top+b.height*s.point[1]/600
    const toX=(side<0?target.right:target.left)-c.left-side*5
    const toY=target.top-c.top+target.height*.5
    const r=small?3.8:6.2
    const shift=side*(small?8:18)
    const midX = toX - side * (small?9:Math.min(49,c.width*.074))
    const bendX = x+shift
    const d = s.id==='range'
      ? 'M'+x+' '+y+' V'+(toY-18)+' l18 18 H'+toX
      : 'M'+x+' '+y+' H'+bendX+' L'+midX+' '+toY+' H'+toX
    const arrow = 'M'+(toX-side*7)+' '+(toY-4)+' L'+toX+' '+toY+' l'+(-side*7)+' 4'
    return '<g id="wire-'+s.id+'" style="color:'+s.color+'">'+
      '<path class="under" d="'+d+'"/><path d="'+d+'"/><path class="arrow" d="'+arrow+'"/>'+
      '<circle class="bloom" cx="'+x+'" cy="'+y+'" r="'+(r*2.3)+'"/>'+
      '<circle class="pin" cx="'+x+'" cy="'+y+'" r="'+r+'"/></g>'
  }).join('')
}
const resize = new ResizeObserver(wire)
resize.observe(center)
resize.observe(board)
for (const {btn} of cards) resize.observe(btn)
wire()

const qualityLabels = {range:'מחוץ לטווח',fault:'שגיאת חיישן',off:'כבוי',starting:'מתאתחל',ok:''}
function field(h:History, k:Signal, now:number, mic:boolean, legacy:boolean) {
  if (k==='sound'&&!mic) return 'מד הקול כבוי'
  if (legacy && mic && k!=='sound') return 'מושהה בזמן קול'
  const at=h.last.get(k)
  if (at==null) return '—'
  const age=now-at
  if (age>(k==='voltage'?(legacy?70000:11000):legacy?8500:2500)) return 'אין עדכון'
  const q=h.quality.get(k)
  if (q && q!=='ok') return qualityLabels[q]
  const v=h.data[k]
  if (v==null) return '—'
  const [,unit,precision]=signals[k]
  const value=(n:number)=>n.toFixed(precision).replace(/^-0\.0+$/, (m)=>m.slice(1))
  if (typeof v==='number') return '<strong>'+value(v)+'</strong> <small>'+unit+'</small>'
  return '<span class="axes">'+Object.entries(v).map(([ax,n])=>'<span><em>'+ax.toUpperCase()+'</em> '+value(n)+'</span>').join('')+'</span><small>'+unit+'</small>'
}
function valueHTML(v:string) {
  return v.includes('<') ? v : '<span class="empty" dir="rtl">'+v+'</span>'
}

function idle(k:Signal) {
  const [name,unit]=signals[k]
  const label = k==='sound'?'עוצמה ושיא':k==='distance'?'זמן מעוף אופטי':k==='magnetic'?'שלושה צירים':k==='pressure'?'לחץ ברומטרי':name
  return '<span class="idle">'+label+'<bdi>'+unit+'</bdi></span>'
}

export function paint(h:History,now:number,source:Source, mic:boolean,legacy:boolean, frozen:boolean) {
  lastPaint=[h,now,source,mic,legacy,frozen]
  const waiting=source!=='live'
  stage.classList.toggle('waiting',waiting)
  if (waiting) clearDetail()
  el('readout').hidden=el('plot').hidden=waiting
  const render=(k:Signal)=>waiting?'—':valueHTML(field(h,k,now,mic,legacy))
  for (const {s,value,mini,chart} of cards) {
    if (waiting) {
      value.innerHTML=s.keys.map(idle).join('')
      mini.textContent=''
      chart.getContext('2d')?.clearRect(0,0,chart.width,chart.height)
      continue
    }
    const [k,k2]=s.keys
    let html=render(k)
    if (k==='acceleration') html='<span>'+html+'</span><span>'+render(k2)+'</span>'
    if (k==='temperature') html='<span>'+html+'</span><span>'+render(k2)+'</span>'
    if (k==='sound' && mic && html.includes('strong') && h.data.peak!=null)
      html='<span>'+html+'</span><span class="peak">שיא <bdi>'+h.data.peak.toFixed(1)+'</bdi></span>'
    if (value.innerHTML!==html) value.innerHTML=html
    const number=h.data[k]
    let m=number!=null && (html.includes('strong')||html.includes('axes'))?
      (number && typeof number==='object' ? 'X '+number.x.toFixed(2) : Number(number).toFixed(k==='pressure'?0:signals[k][2])+' '+signals[k][1]) : '—'
    if (k==='sound' && !mic) m='כבוי'
    mini.textContent=m
    graph(chart, h.series.get(k)??[], now,s.color)
  }
  for (const k of ['rotation','heading','voltage'] as const) el(k).innerHTML=render(k)
  if (!chosen) return
  el('readout').innerHTML=render(tab)
  const rows=waiting?[]:h.series.get(tab)??[]
  graph(el<HTMLCanvasElement>('plot'),rows,now,chosen.color,true)
  const label=source==='live'?'לוח מחובר':'אין חיבור'
  const range=rows.filter(r=>r.time>=now-10000).flatMap(p=>p.sample)
  const info=el('plot-info')
  info.textContent=waiting?'חברו את הלוח כדי לראות את המדידות.':label+(frozen?' · מושהה':'')+' · 10 שניות אחרונות'
  if (range.length) {
    const [,unit,digits]=signals[tab]
    const span=document.createElement('bdi')
    span.dir='ltr'
    span.textContent=Math.min(...range).toFixed(digits)+' … '+Math.max(...range).toFixed(digits)+' '+unit
    info.append(' · טווח ',span)
  }
}
