import {mkdir,writeFile} from 'node:fs/promises'
import {arch,cpus,platform,release} from 'node:os'
import {chromium} from 'playwright'

const root=process.env.CAMPUS_CAPTURE_URL ?? 'http://127.0.0.1:4197/iitd-3d-campus-kit/'
const output='artifacts/accuracy'
const scenes=['academic-overview','academic-topdown','hostel-close','sports-overview','street-level','night-close','campus-topdown']
await mkdir(output,{recursive:true})
const browser=await chromium.launch({channel:'chrome'})
const errors=[]
try {
  const page=await browser.newPage({viewport:{width:1440,height:900},deviceScaleFactor:2})
  page.on('pageerror',error=>errors.push(error.message))
  const navigate=async params=>{
    const result=await page.goto(root+'?'+params)
    if (!result?.ok()) throw new Error('Preview server unavailable')
    await page.locator('#load-layer').waitFor({state:'hidden'})
    await page.evaluate(()=>document.fonts.ready)
  }
  for(const name of scenes) {
    await navigate('visual='+name+'&clean=1')
    await page.waitForTimeout(450)
    await page.screenshot({path:`${output}/after-${name}.jpg`,quality:87})
  }
  await navigate('visual=academic-topdown')
  await page.getByRole('button',{name:'Data and sources'}).click()
  await page.getByLabel('2D hillshade and 5 m contours').check()
  await page.locator('#data-dialog').waitFor({state:'hidden'})
  await page.getByRole('button',{name:'Data and sources'}).click()
  await page.getByRole('button',{name:'Read map center'}).click()
  await page.screenshot({path:output+'/accuracy-panel.jpg',quality:87})
  await page.getByRole('button',{name:'Close data and sources'}).click()
  await page.screenshot({path:output+'/after-relief.jpg',quality:87})
  await navigate('visual=academic-overview')
  await page.locator('#spatial-map[data-render-counts]').waitFor()
  const runtime=await page.evaluate(async()=>{
    const c=document.querySelector('#spatial-map')
    const gl=c.getContext('webgl2')
    const debug=gl.getExtension('WEBGL_debug_renderer_info')
    const frames=[]
    let prev
    for(let i=0;i<105;i++){
      const now=await new Promise(requestAnimationFrame)
      if(prev!==undefined&&i>5)frames.push(now-prev)
      prev=now
      c.dispatchEvent(new WheelEvent('wheel',{deltaY:i%2?-9:9,clientX:710,clientY:460,bubbles:true,cancelable:true}))
    }
    frames.sort((a,b)=>a-b)
    const percentile=q=>+frames[Math.floor((frames.length-1)*q)].toFixed(2)
    return {gpu:debug?gl.getParameter(debug.UNMASKED_RENDERER_WEBGL):null,viewport:[innerWidth,innerHeight],
      buffer:[gl.drawingBufferWidth,gl.drawingBufferHeight],frames:frames.length,p50:percentile(.5),p95:percentile(.95),
      max:percentile(1),...JSON.parse(c.dataset.renderCounts)}
  })
  const summary={chrome:browser.version(),device:[platform(),release(),arch(),cpus()[0]?.model],runtime,errors,scenes}
  await writeFile(output+'/browser-review.json',JSON.stringify(summary,null,2)+'\n')
  console.log(JSON.stringify(summary))
  if(errors.length)process.exitCode=1
} finally {await browser.close()}
