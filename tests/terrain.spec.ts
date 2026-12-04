import { readFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import { validateCampus, type Point } from '../src/data.ts'
import { nearestOnSegment, projection } from '../src/geo.ts'
import { loadHeightfield } from '../src/terrain/heightfield.ts'
import { pathWidth } from '../src/map/palette.ts'

const campus=validateCampus(JSON.parse(readFileSync('public/data/campus.json','utf8')))
const project=projection(campus.origin)
const segments=campus.paths.filter(p=>!Number(p.layer) && !p.tunnel && !p.bridge).flatMap(p=>
  p.points.slice(1).map((pt,i)=>({a:project.toLocal(p.points[i]),b:project.toLocal(pt),width:pathWidth(p)})))
const edgeGap=(point:Point)=>Math.min(...segments.map(({a,b,width})=>nearestOnSegment(point,a,b).gap-width/2))
const rows = JSON.parse(readFileSync('artifacts/terrain/baseline.json','utf8')) as {name:string;before:{x:number;z:number};held:{heading:number};label:string}[]

test('the route stays active while crossing its path edge onto open ground, moving diagonally and reloading off-road',async ({page})=>{
  const row=rows.find(r=>r.name==='academic')!
  const pose={dataset:campus.osmTimestamp,point:[row.before.x,row.before.z],heading:row.held.heading,area:row.label}
  await page.addInitScript(pose=>{
    if(!localStorage.getItem('iitd-atlas:play-v1')) localStorage.setItem('iitd-atlas:play-v1',JSON.stringify(pose))
    localStorage.setItem('iitd-atlas:play-tutorial','1')
  },pose)
  const url='?playDebug&to=relation%2F19120455&tab=routes'
  await page.goto(url)
  const enter=async()=>{
    await page.locator('#walk').click()
    await page.locator('#map[data-player]').waitFor()
  }
  const state=async()=>{
    await page.locator('#map[data-player]').waitFor()
    const {x,z,y,ground,grounded}=JSON.parse((await page.locator('#map').getAttribute('data-player'))!)
    return {point:[x,z] as Point,y,ground,grounded}
  }
  await enter()
  const start=await state()
  expect(edgeGap(start.point)).toBeLessThan(0)
  await expect(page.locator('#play-guide')).toContainText('Lecture Hall Complex')
  await page.keyboard.down('w')
  await expect.poll(async()=>edgeGap((await state()).point)).toBeGreaterThan(2.5)
  await page.keyboard.up('w')
  const off=await state()
  expect(off.grounded).toBe(true)
  expect(Math.abs(off.y-off.ground)).toBeLessThan(.02)
  const terrain=loadHeightfield(JSON.parse(readFileSync('public/data/terrain.json','utf8')),campus)
  expect(Math.abs(off.y-terrain.at(off.point))).toBeLessThan(.02)
  expect(Math.abs(start.y-terrain.at(start.point))).toBeLessThan(.02)
  await page.keyboard.down('w')
  await page.keyboard.down('d')
  await expect.poll(async()=>{const p=(await state()).point; return p[0]-off.point[0]>.5 && off.point[1]-p[1]>.5}).toBe(true)
  await page.keyboard.up('d')
  await page.keyboard.up('w')
  await expect(page.locator('#play-guide')).toContainText('Lecture Hall Complex')
  const moving=await state()
  await page.keyboard.press('m')
  await page.reload()
  await enter()
  const restored=await state()
  expect(edgeGap(restored.point)).toBeGreaterThan(2)
  expect(Math.hypot(restored.point[0]-moving.point[0],restored.point[1]-moving.point[1])).toBeLessThan(.6)
  expect(Math.abs(restored.y-restored.ground)).toBeLessThan(.02)
})

test('a straight walk near Rose Garden leaves one roadway and returns to another without snapping',async ({page})=>{
  const row=rows.find(r=>r.name==='park')!
  await page.addInitScript(({stamp,x,z,heading,label})=>{
    localStorage.setItem('iitd-atlas:play-v1',JSON.stringify({dataset:stamp,point:[x,z],heading,area:label}))
    localStorage.setItem('iitd-atlas:play-tutorial','1')
  },{stamp:campus.osmTimestamp,x:row.before.x,z:row.before.z,heading:row.held.heading,label:row.label})
  await page.goto('?playDebug')
  await page.locator('#walk').click()
  const map=page.locator('#map[data-player]')
  await map.waitFor()
  const getPoint=async()=>{
    const {x,z}=JSON.parse((await map.getAttribute('data-player'))!)
    return [x,z] as Point
  }
  const start=await getPoint()
  expect(edgeGap(start)).toBeLessThan(-1)
  await page.keyboard.down('w')
  await expect.poll(async()=>edgeGap(await getPoint()),{intervals:[80,120,160]}).toBeGreaterThan(.7)
  await expect.poll(async()=>edgeGap(await getPoint()),{intervals:[80,120,160]}).toBeLessThan(-1)
  await page.keyboard.up('w')
  const end=await getPoint()
  expect(start[1]-end[1]).toBeGreaterThan(8)
  expect(Math.abs(start[0]-end[0])).toBeLessThan(.3)
})
