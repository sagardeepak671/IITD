import { mkdir } from 'node:fs/promises'
import { chromium } from 'playwright'

const url = process.env.CAMPUS_CAPTURE_URL ?? 'http://127.0.0.1:5173/'
const output = 'docs/visual-hd'
await mkdir(output,{recursive:true})
const browser = await chromium.launch({channel:'chrome'})
const page = await browser.newPage({viewport:{width:1440,height:900},deviceScaleFactor:2})
const errors = []
page.on('pageerror', error => errors.push(error.message))
page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()) })
const go = async (query = '') => {
  await page.goto(url+query)
  await page.locator('#load-layer').waitFor({state:'hidden'})
}
const shot = async name => {
  await page.waitForTimeout(780)
  await page.screenshot({path:`${output}/${name}.jpg`,quality:92})
}
const setLighting = async lighting => {
  await page.getByRole('button',{name:'Map settings'}).click()
  await page.getByLabel('Lighting').selectOption(lighting)
  await page.keyboard.press('Escape')
}
const measurements = () => page.evaluate(() => {
  const canvas = document.querySelector('#spatial-map')
  const gl = canvas.getContext('webgl2')
  const debug = gl.getExtension('WEBGL_debug_renderer_info')
  return {css:[canvas.clientWidth,canvas.clientHeight], buffer:[gl.drawingBufferWidth,gl.drawingBufferHeight],
    dpr:devicePixelRatio, renderer:debug ? gl.getParameter(debug.UNMASKED_RENDERER_WEBGL) : null,
    samples:gl.getParameter(gl.SAMPLES)}
})
try {
  await go()
  await page.getByRole('button',{name:'Map settings'}).click()
  await page.getByLabel('Rendering quality').selectOption('high')
  await page.keyboard.press('Escape')
  console.log('High',await measurements())
  await shot('02-academic')
  await page.getByRole('button',{name:'Fit campus'}).click()
  await shot('01-day-overview')
  await go('?place=relation%2F19120455')
  await shot('03-lecture-hall')
  await go('?place=way%2F44408525')
  await shot('04-main-building')
  await go('?place=way%2F358870961')
  await shot('05-hostel')
  await go('?place=way%2F272261119')
  await shot('12-bharti')
  await go('?place=way%2F272259457')
  await shot('13-library')
  await page.getByRole('button',{name:'Close place details'}).click()
  await page.mouse.move(650,520)
  await page.mouse.wheel(0,-240)
  await shot('06-sports')
  await go()
  await setLighting('night')
  await page.getByRole('button',{name:'Fit campus'}).click()
  await shot('07-night-overview')
  await go('?place=relation%2F19120455')
  await shot('08-night-detail')
  await setLighting('day')
  await go('?view=2d')
  await shot('09-top-down')
  await go('?place=relation%2F19120455&view=2d')
  await shot('10-top-down-detail')
  await go('?place=relation%2F19120455')
  await page.getByRole('button',{name:'Street level'}).click()
  await shot('11-street')
  await go('?place=relation%2F19120455')
  const result = await page.evaluate(async () => {
    const canvas = document.querySelector('#spatial-map')
    const frames = []
    let last = 0
    for(let i=0;i<49;i++) {
      const time=await new Promise(requestAnimationFrame)
      if(i>3) frames.push(time-last)
      last=time
      canvas.dispatchEvent(new WheelEvent('wheel',{deltaY:i%2?8:-8,clientX:890,clientY:440,bubbles:true,cancelable:true}))
    }
    frames.sort((a,b)=>a-b)
    return {frameCount:frames.length,median:frames[22],p90:frames[40]}
  })
  console.log('Zoom',result, 'browser errors',errors)
  if (errors.length) process.exitCode=1
} finally { await browser.close() }
