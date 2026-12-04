import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { chromium } from 'playwright'
import { projection, nearestOnSegment } from '../src/geo.ts'
import { pathWidth } from '../src/map/palette.ts'

const url=process.env.CAMPUS_CAPTURE_URL ?? 'http://127.0.0.1:4197/iitd-3d-campus-kit/'
const out='artifacts/terrain'
const baseline=JSON.parse(await readFile(out+'/baseline.json','utf8'))
const campus=JSON.parse(await readFile('public/data/campus.json','utf8'))
const project=projection(campus.origin)
const roads=campus.paths.filter(p=>!Number(p.layer)&&!p.tunnel&&!p.bridge).flatMap(p=>
  p.points.slice(1).map((b,i)=>({a:project.toLocal(p.points[i]),b:project.toLocal(b),half:pathWidth(p)*.5})))
const roadEdge=point=>Math.min(...roads.map(({a,b,half})=>nearestOnSegment(point,a,b).gap-half))
const browser=await chromium.launch({channel:'chrome'})
const desktop={viewport:{width:1440,height:900},deviceScaleFactor:2}
const evidence=[]
const errors=[]
let landscape, performance
try {
  await mkdir(out,{recursive:true})
  for(const row of baseline) {
    const page=await browser.newPage(desktop)
    page.on('pageerror',error=>errors.push(error.message))
    await page.addInitScript(({data,x,z,heading,area})=>{
      localStorage.setItem('iitd-atlas:play-tutorial','1')
      localStorage.setItem('iitd-atlas:play-v1',JSON.stringify({dataset:data,point:[x,z],heading,area}))
    },{data:campus.osmTimestamp,x:row.before.x,z:row.before.z,heading:row.held.heading,area:row.label})
    await page.goto(url+'?playDebug'+(row.name==='academic'?'&to=relation%2F19120455&tab=routes':''))
    await page.locator('#walk').click()
    await page.locator('#map[data-player]').waitFor()
    const state=async()=>{
      const {x,y,z,heading,ground,grounded,speed,desired,blocked,mode}=JSON.parse(await page.locator('#map').getAttribute('data-player'))
      return {x,y,z,heading,ground,grounded,speed,desired,blocked,mode,geo:project.toGeo([x,z]),roadEdgeM:+roadEdge([x,z]).toFixed(2)}
    }
    const before=await state()
    if(row.name==='academic') {
      await page.screenshot({path:out+'/after-academic.jpg',quality:87})
      landscape=JSON.parse(await page.locator('#spatial-map').getAttribute('data-landscape'))
    }
    const sampled=[]
    await page.keyboard.down('w')
    let profiler
    if(row.name==='junction') profiler=page.evaluate(async()=>{
      const c=document.querySelector('#spatial-map'), gl=c.getContext('webgl2'), ext=gl.getExtension('WEBGL_debug_renderer_info')
      const ms=[]
      let last=await new Promise(requestAnimationFrame)
      for(let i=0;i<150;i++){const ts=await new Promise(requestAnimationFrame);ms.push(ts-last);last=ts}
      ms.sort((a,b)=>a-b)
      return {renderer:ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : null,viewport:[innerWidth,innerHeight],
        dpr:devicePixelRatio,buffer:[gl.drawingBufferWidth,gl.drawingBufferHeight],n:ms.length,p50:ms[74],p95:ms[142],max:ms.at(-1),
        ...JSON.parse(c.dataset.renderCounts)}
    })
    for(let i=0;i<6;i++){await page.waitForTimeout(1000);sampled.push(await state())}
    await page.keyboard.up('w')
    if(profiler) performance=await profiler
    const finish=sampled.at(-1)
    evidence.push({name:row.name,before,finish,sampled,key:'w',heldMs:6000,meters:Math.hypot(before.x-finish.x,before.z-finish.z),previousMeters:row.meters})
    await page.screenshot({path:out+'/'+row.name+'-walk.jpg',quality:87})
    if(row.name==='academic') {
      await page.keyboard.press('m')
      await page.locator('#map-2d').click()
      await page.waitForTimeout(420)
      await page.screenshot({path:out+'/terrain-2d.jpg',quality:87})
    }
    await page.close()
  }
  const report={browser:browser.version(),evidence,errors,landscape,performance}
  await writeFile(out+'/replay.json',JSON.stringify(report,null,2)+'\n')
  console.log(JSON.stringify({results:evidence.map(r=>[r.name,r.meters,r.finish.blocked,r.finish.roadEdgeM]),errors,landscape,performance}))
  if(errors.length) process.exitCode=1
} finally { await browser.close() }
