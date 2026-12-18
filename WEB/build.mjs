import { copyFileSync, cpSync, readFileSync } from 'node:fs'
import { labChannels, uuid, layout, signalOf } from './dist/protocol.js'

cpSync('public', 'dist', {recursive: true})
const rubik = 'node_modules/@fontsource-variable/rubik'
for (const language of ['hebrew', 'latin']) {
  copyFileSync(rubik + '/files/rubik-' + language + '-wght-normal.woff2', 'dist/' + language + '.woff2')
}
copyFileSync(rubik + '/LICENSE', 'dist/Rubik-LICENSE.txt')

// The Wiki is plain HTML, including its GATT table, for readers without JS.
const wiki = readFileSync('dist/wiki.html','utf8')
const spec = JSON.parse(readFileSync('dist/ble.json','utf8'))
for (const key of labChannels) {
  const id = uuid(key)
  const signal = signalOf(key)
  const record = spec.characteristics[signal]
  if (record.uuid !== id || record.bytes !== layout[signal][1] || !wiki.includes(id))
    throw new Error('Check the Wiki and ble.json for ' + signal)
}
console.log('Built the dashboard, BLE modules and Wiki in WEB/dist')
