import { mkdir, writeFile } from 'node:fs/promises'
import { arch, cpus, platform, release } from 'node:os'
import { chromium } from 'playwright'

const base = process.env.CAMPUS_CAPTURE_URL ?? 'http://127.0.0.1:4173/iitd-3d-campus-kit/'
const output = 'artifacts/gameplay'
const browser = await chromium.launch({channel:'chrome'})
const route = '&from=node%2F301037272&to=relation%2F19120455&tab=routes'
const errors = []
const files = []
async function visit(page) {
  page.on('pageerror',e=>errors.push(e.message))
  page.on('console',e=>{if (e.type()==='error') errors.push(e.text())})
  await page.goto(base+'?playDebug'+route)
  await page.locator('#load-layer').waitFor({state:'hidden'})
}
async function capture(page,name) {
  await page.screenshot({path:output+'/'+name+'.jpg',quality:89})
  files.push(name+'.jpg')
}
async function enter(page) {
  await page.getByRole('button',{name:'Explore on foot'}).click()
  await page.getByRole('button',{name:'Resume exploration'}).click()
  await page.locator('#map[data-player]').waitFor()
}
async function spawn(page,id) {
  await page.locator('#play-pause').click()
  await page.locator('#play-spawn').selectOption(id)
  page.once('dialog',d=>d.accept())
  await page.locator('#play-reset').click()
  await page.waitForTimeout(440)
}
try {
  await mkdir(output,{recursive:true})
  const desktop = await browser.newPage({viewport:{width:1440,height:900},deviceScaleFactor:2})
  await visit(desktop)
  await capture(desktop,'map-before')
  await enter(desktop)
  await desktop.waitForTimeout(360)
  await capture(desktop,'player-day')
  const initial = await desktop.locator('#map').getAttribute('data-player')
  await desktop.keyboard.down('w')
  await desktop.keyboard.down('Shift')
  await desktop.waitForTimeout(540)
  await desktop.keyboard.up('Shift')
  await desktop.keyboard.up('w')
  await desktop.keyboard.press('Space')
  await desktop.waitForTimeout(220)
  await capture(desktop,'jump')
  await desktop.keyboard.press('v')
  await desktop.waitForTimeout(320)
  await capture(desktop,'first-person')
  await desktop.keyboard.press('v')
  await spawn(desktop,'node/3636402007')
  await capture(desktop,'cafe')
  const statsPromise = desktop.evaluate(async()=>{
    const canvas = document.querySelector('#spatial-map')
    const gl = canvas.getContext('webgl2'), ext = gl.getExtension('WEBGL_debug_renderer_info')
    const times = []
    let prev = 0
    for (let i=0;i<151;i++) {
      const now = await new Promise(requestAnimationFrame)
      if (i>0) times.push(now-prev)
      prev = now
    }
    const sorted = [...times].sort((a,b)=>a-b)
    const p = n=>Number(sorted[Math.floor((sorted.length-1)*n)].toFixed(2))
    return { renderer:ext && gl.getParameter(ext.UNMASKED_RENDERER_WEBGL),
      viewport:[innerWidth,innerHeight], dpr:devicePixelRatio, buffer:[gl.drawingBufferWidth,gl.drawingBufferHeight],
      msaa:gl.getParameter(gl.SAMPLES), n:times.length, p50:p(.5),p90:p(.9),p95:p(.95),
      maxMs:p(1), framesOver50ms:times.filter(x=>x>50).length,
      ...JSON.parse(canvas.dataset.renderCounts), player:JSON.parse(document.querySelector('#map').dataset.player) }
  })
  await desktop.keyboard.down('w')
  const perf = await statsPromise
  await desktop.keyboard.up('w')
  await spawn(desktop,'way/1232285506')
  const bench = await desktop.evaluate(()=>{
    const s = JSON.parse(document.querySelector('#map').dataset.player)
    const p = s.seats.sort((a,b)=>Math.hypot(a[0]-s.x,a[1]-s.z)-Math.hypot(b[0]-s.x,b[1]-s.z))[0]
    const a = Math.atan2(p[0]-s.x,s.z-p[1])-s.heading
    return Math.atan2(Math.sin(a),Math.cos(a))/.005
  })
  await desktop.mouse.move(720,430)
  await desktop.mouse.down()
  await desktop.mouse.move(720+bench,430,{steps:4})
  await desktop.mouse.up()
  await desktop.keyboard.down('w')
  await desktop.waitForTimeout(470)
  await desktop.keyboard.up('w')
  const seat = desktop.getByRole('button',{name:'Sit on bench'})
  if (await seat.isVisible()) {
    await seat.click()
    await desktop.getByRole('button',{name:'Stand up'}).waitFor()
  }
  await capture(desktop,'garden')
  await spawn(desktop,'soccer')
  await desktop.keyboard.down('w')
  await desktop.waitForTimeout(530)
  await desktop.keyboard.up('w')
  await desktop.getByRole('button',{name:'Kick football'}).waitFor()
  await capture(desktop,'football')
  await desktop.keyboard.press('e')
  await desktop.locator('#play-feedback').getByText('Goal!',{exact:false}).waitFor()
  await capture(desktop,'football-goal')
  await desktop.locator('#play-pause').click()
  await desktop.locator('#play-environment').click()
  await desktop.getByLabel('Lighting').selectOption('night')
  await desktop.getByLabel('Weather').selectOption('rain')
  await desktop.getByRole('button',{name:'Close map settings'}).click()
  await desktop.getByRole('button',{name:'Resume exploration'}).click()
  await capture(desktop,'night-rain')
  await desktop.keyboard.press('m')
  await capture(desktop,'map-return')
  const mobile = await browser.newPage({viewport:{width:390,height:844},deviceScaleFactor:2,isMobile:true,hasTouch:true})
  await visit(mobile)
  await enter(mobile)
  await spawn(mobile,'soccer')
  await capture(mobile,'mobile')
  await writeFile(output+'/measurements.json',JSON.stringify({
    chrome:browser.version(),machine:[platform(),release(),arch(),cpus()[0]?.model],quality:'Auto',
    sample:'Held W while walking from the café spawn in production Chrome',initial:JSON.parse(initial),perf,files,errors,
  },null,2)+'\n')
  console.log(JSON.stringify({perf,files,errors}))
  if(errors.length) process.exitCode=1
} finally { await browser.close() }
