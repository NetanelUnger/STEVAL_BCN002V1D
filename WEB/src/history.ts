import type { Quality, Sample, Signal } from './protocol.ts'

export type Point = { time:number, tick?:number, data:Sample, signal?:Signal, quality?:Quality }
export type Source = 'demo' | 'live' | 'offline' | 'connecting'
export type Row = { time:number, sample:number[] }
const limit = 60000
export class History {
  data: Sample = {}
  points: Point[] = []
  series = new Map<Signal, Row[]>()
  quality = new Map<Signal, Quality>()
  last = new Map<Signal, number>()
  push(point:Point) {
    const {time, data, signal, quality} = point
    if (signal && quality && quality !== 'ok') {
      this.quality.set(signal,quality)
      this.last.set(signal,time)
      delete this.data[signal]
      if (signal==='sound') delete this.data.peak
      this.series.get(signal)?.push({time,sample:[]})
    }
    Object.assign(this.data,data)
    for (const key of Object.keys(data) as (keyof Sample)[]) {
      if (key === 'peak' || key === 'charge') continue
      const v = data[key]
      this.quality.set(key,v === null ? 'range' : 'ok')
      this.last.set(key,time)
      const sample = v == null ? [] : typeof v === 'object' ? Object.values(v) : [v]
      if (!this.series.has(key)) this.series.set(key,[])
      if (v !== null || !signal) this.series.get(key)!.push({time,sample})
    }
    this.points.push(point)
    if (time - this.points[0].time > limit + 1000) {
      this.points = this.points.filter(p=>time-p.time<=limit)
      for (const [key,rows] of this.series) this.series.set(key,rows.filter(r=>time-r.time<=limit))
    }
  }
  clearSound() {
    delete this.data.sound
    delete this.data.peak
    this.quality.delete('sound')
    this.last.delete('sound')
    this.series.delete('sound')
  }
}

const columns = ['acceleration.x','acceleration.y','acceleration.z','gyroscope.x','gyroscope.y','gyroscope.z',
  'magnetic.x','magnetic.y','magnetic.z','pressure','distance','temperature','humidity','sound','peak',
  'voltage','heading','rotation.x','rotation.y','rotation.z','rotation.w','charge']
export function csv(points: Point[], source:Source) {
  const header = ['utc','source','tick_ms','signal','quality',...columns].join(',')
  const lines = points.map(p=>{
    const fields = columns.map(c=>{
      const [key,axis] = c.split('.')
      const v = p.data[key as keyof Sample]
      return v && typeof v === 'object' ? v[axis as keyof typeof v] : v
    })
    return [new Date(p.time).toISOString(),source,p.tick,p.signal,p.quality,...fields].join(',')
  })
  return [header,...lines].join('\r\n')
}

// Each chart shows the last ten seconds using browser receipt time.
export function graph(canvas:HTMLCanvasElement, points:Row[], now:number, color:string, large=false) {
  const dpr = Math.min(2,window.devicePixelRatio)
  const width = Math.round(canvas.clientWidth*dpr), h = Math.round(canvas.clientHeight*dpr)
  if (!width || !h) return
  if (canvas.width!==width || canvas.height!==h) { canvas.width=width; canvas.height=h }
  const ctx = canvas.getContext('2d')!
  ctx.clearRect(0,0,width,h)
  const start = now-10000
  let i = points.length
  while (i>0 && points[i-1].time>=start) --i
  const rows = points.slice(i)
  const valid = rows.flatMap(p=>p.sample)
  if (!valid.length) return
  const max = Math.max(...valid), min = Math.min(...valid)
  const pad = 4*dpr
  const y = (v:number) => max===min ? h/2 : pad+(h-2*pad)*(max-v)/(max-min)
  const series = Math.max(...rows.map(p=>p.sample.length))
  const palette = [color,'#70dfff','#ffb574']
  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'
  ctx.lineWidth = (large ? 2.2 : 1.8)*dpr
  for (let axis=0;axis<series;axis++) {
    ctx.strokeStyle=palette[axis]
    let drawing=false, x0=0, x=0, last=0
    function end() {
      if (!drawing) return
      ctx.stroke()
      if (series===1) {
        const grad = ctx.createLinearGradient(0,0,0,h)
        grad.addColorStop(0,color+'50')
        grad.addColorStop(1,color+'00')
        ctx.lineTo(x,h); ctx.lineTo(x0,h)
        ctx.fillStyle=grad; ctx.fill()
      }
      drawing=false
    }
    for (const p of rows) {
      const value = p.sample[axis]
      if (value==null || p.time-last>1300) end()
      if (value==null) continue
      last=p.time
      x = (p.time-start)/10000*width
      if (!drawing) { x0=x; ctx.beginPath(); ctx.moveTo(x,y(value)); drawing=true }
      ctx.lineTo(x,y(value))
    }
    end()
  }
}
