const shapes = {
  bt: 'm6 7 11 10-5 5V2l5 5L6 17',
  book:'M12 6Q6 2 2 5v15q4-3 10 1 6-4 10-1V5q-4-3-10 1v15',
  download:'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5',
  play:'M6 4v16l13-8z', pause:'M8 5v14m8-14v14', close:'M6 6l12 12M6 18 18 6',
  mic:'M9 5a3 3 0 0 1 6 0v7a3 3 0 0 1-6 0zm-4 6v1a7 7 0 1 0 14 0v-1m-7 8v3',
  sound:'M2 10v4m4-8v12m4-16v20m4-16v12m4-10v8m4-6v4',
  cube:'m12 2 9 5v10l-9 5-9-5V7zm0 10 9-5m-9 5-9-5m9 5v10',
  compass:'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0Zm-5-5-3 7-7 3 3-7z',
  bolt:'M13 2 4 14h7l-1 8 10-13h-8z',
  pressure:'M4 18a10 10 0 1 1 16 0zm8-5 5-6M5 11l1 .4m3-6 .5 1.4M19 11l-1 .4M13.5 13a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0',
  imu:'M5 3v14l14 4M5 17l15-9M2 6l3-3 3 3m8 1 4 1-1 4m-2 5 2 4-4 1',
  magnet:'M3 13V3h5v10a4 4 0 1 0 8 0V3h5v10a9 9 0 0 1-18 0ZM3 8h5m8 0h5',
  range:'M2 4v16M22 4v16M5 12h14M8 8l-3 4 3 4m8-8 3 4-3 4',
  climate:'M6 14V5a3 3 0 0 1 6 0v9a5 5 0 1 1-6 0ZM9 10v7m9-13c0 2-3 4-3 6a3 3 0 0 0 6 0c0-2-3-4-3-6Z',
  expand:'M14 4h6v6m-6 0 6-6M4 14v6h6m0-6-6 6',
  back:'M20 12H4m7-7-7 7 7 7',
  info:'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M12 11v6m0-10v.4',
}
export type Icon = keyof typeof shapes
export const icon = (name: Icon) =>
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+shapes[name]+'"/></svg>'
export function drawIcons() {
  for (const i of document.querySelectorAll<HTMLElement>('[data-icon]')) i.innerHTML = icon(i.dataset.icon as Icon)
}
