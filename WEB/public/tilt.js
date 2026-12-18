import { connectBlueTile } from './bluetile.js'

const start = document.querySelector('#start')
const player = document.querySelector('#player')
const status = document.querySelector('#state')
let board, neutral, x = 0, last = 0

function stop() {
  board?.disconnect()
  board = undefined
  start.textContent = 'חיבור למשחק'
  status.textContent = 'מנותק'
  player.style.left = '50%'
}

start.onclick = async () => {
  if (board) return stop()
  start.disabled = true
  neutral = undefined
  x = last = 0
  status.textContent = 'בוחרים לוח…'
  try {
    board = await connectBlueTile({
      mode: 'motion',
      onData({ acceleration: a }) {
        if (!a) return
        neutral ??= a.x
        const tilt = a.x - neutral
        const target = Math.abs(tilt) < 0.04 ? 0 : tilt * 2
        x += 0.28 * (Math.max(-1, Math.min(1, target)) - x)
        last = performance.now()
      },
      onDisconnect: stop,
    })
    start.textContent = 'ניתוק'
  } catch (error) {
    stop()
    status.textContent = error.name === 'NotFoundError'
      ? 'הבחירה בוטלה' : 'בדקו חיבור ותמיכה ב־Bluetooth'
  } finally {
    start.disabled = false
  }
}

function frame() {
  if (board) {
    const fresh = last > 0 && performance.now() - last < 300
    player.style.left = (50 + (fresh ? 44 * x : 0)) + '%'
    const message = fresh ? 'הטו את הלוח' : 'ממתין לתאוצה'
    if (status.textContent !== message) status.textContent = message
  }
  requestAnimationFrame(frame)
}
frame()
window.addEventListener('pagehide', stop)
