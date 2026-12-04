import { mkdir, writeFile } from 'node:fs/promises'
import { chromium } from 'playwright'

const base = process.env.CAMPUS_CAPTURE_URL ?? 'http://127.0.0.1:4173/iitd-3d-campus-kit/'
const output = 'artifacts/visual-review/after'
const route = '&from=node%2F301037272&to=relation%2F19120455&tab=routes'
const scenes = [
  ['A-academic-overview','academic-overview'],
  ['B-main-building','academic-close','&card=1'],
  ['B-main-clean','academic-close','&clean=1'],
  ['C-lhc','lhc-close','&card=1'],
  ['C-lhc-clean','lhc-close','&clean=1'],
  ['D-bharti','bharti-close','&card=1'],
  ['D-library','library-close','&card=1'],
  ['E-hostel-overview','hostel-overview'],
  ['E-hostel-close','hostel-close','&card=1'],
  ['F-residential','residential-close','&clean=1'],
  ['G-athletics','sports-overview'],
  ['H-campus-day','day-overview'],
  ['I-academic-night','night-close'],
  ['J-campus-night','night-overview'],
  ['J-street-night','street-night'],
  ['K-campus-2d','campus-topdown'],
  ['L-academic-2d','academic-topdown'],
  ['M-route-3d','route-day',route],
  ['M-route-2d','route-topdown',route],
  ['N-street-day','street-level'],
  ['P-controls-day','academic-overview','',true],
  ['P-controls-night','night-close','',true],
]
await mkdir(output,{recursive:true})
const browser = await chromium.launch({channel:'chrome'})
const desktop = await browser.newPage({viewport:{width:1440,height:900},deviceScaleFactor:2})
const errors = []
const captures = []
for (const type of ['pageerror','requestfailed']) desktop.on(type,event => {
  if (type === 'pageerror' || event.url().startsWith(base)) errors.push(String(event))
})
desktop.on('console', m=>{if(m.type()==='error') errors.push(m.text())})
async function capture(page,name,preset,extra='',dialog=false) {
  await page.goto(`${base}?visual=${preset}${extra}`,{waitUntil:'networkidle'})
  await page.locator('#load-layer').waitFor({state:'hidden'})
  await page.evaluate(()=>document.fonts.ready)
  await page.locator('#spatial-map[data-render-counts]').waitFor({state:'visible'})
  await page.waitForTimeout(700)
  if(dialog) await page.getByRole('button',{name:'Map settings'}).click()
  await page.screenshot({path:`${output}/${name}.jpg`,quality:88})
  captures.push({name,url:page.url(), ...await page.locator('#spatial-map').evaluate(canvas=>{
    const gl=canvas.getContext('webgl2')
    return { viewport:[innerWidth,innerHeight], buffer:[gl.drawingBufferWidth,gl.drawingBufferHeight],
      samples:gl.getParameter(gl.SAMPLES),...JSON.parse(canvas.dataset.renderCounts)}
  })})
}
try {
  for(const row of scenes) await capture(desktop,...row)
  for(const [width,height,name] of [[390,844,'portrait'],[844,390,'landscape']]) {
    const page = await browser.newPage({viewport:{width,height},deviceScaleFactor:2,isMobile:true,hasTouch:true})
    await capture(page,'O-mobile-'+name,'academic-overview')
    await page.close()
  }
  await desktop.goto(base+'?visual=academic-overview',{waitUntil:'networkidle'})
  await desktop.locator('#spatial-map[data-render-counts]').waitFor()
  const performance=await desktop.evaluate(async()=>{
    const canvas=document.querySelector('#spatial-map')
    const gl=canvas.getContext('webgl2'), ext=gl.getExtension('WEBGL_debug_renderer_info')
    const frames=[]
    let last=0
    for(let i=0;i<95;i++){
      const t=await new Promise(requestAnimationFrame)
      if(i>4) frames.push(t-last)
      last=t
      canvas.dispatchEvent(new WheelEvent('wheel',{deltaY:i%2 ? 7 : -7,clientX:750,clientY:440,bubbles:true,cancelable:true}))
    }
    frames.sort((a,b)=>a-b)
    return { renderer:ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):null, n:frames.length,
      medianMs:frames[45], p90Ms:frames[81], ...JSON.parse(canvas.dataset.renderCounts) }
  })
  const evidence={chrome:browser.version(),performance,captures,errors}
  await writeFile(output+'/measurements.json',JSON.stringify(evidence,null,2))
  console.log(JSON.stringify({performance,captureCount:captures.length,errors}))
  if(errors.length) process.exitCode=1
} finally { await browser.close() }
