import { expect, test, type Page } from '@playwright/test'
import type { Point } from '../src/data.ts'

type Player = {x:number;z:number;y:number;speed:number;heading:number;camera:number;first:boolean;grounded:boolean;seated:boolean;
  ball?:{point:Point;score:number};seats:Point[];students:{point:Point;id:number}[]}
async function player(page: Page): Promise<Player> {
  const map = page.locator('#map[data-player]')
  await map.waitFor({state:'attached',timeout:5000})
  return JSON.parse((await map.getAttribute('data-player'))!)
}
const gap = (a:Player,b:Player) => Math.hypot(a.x-b.x,a.z-b.z)
async function play(page:Page, suffix = '') {
  const response = await page.goto('?playDebug'+suffix)
  expect(response?.ok()).toBeTruthy()
  await expect(page.locator('#load-layer')).toBeHidden()
  await page.getByRole('button',{name:'Explore on foot'}).click()
  await page.getByRole('button',{name:'Resume exploration'}).click()
  await expect.poll(async()=>Boolean((await player(page)).seats)).toBe(true)
}
async function spawn(page:Page,id:string) {
  await page.getByRole('button',{name:'Pause',exact:true}).click()
  await page.getByLabel('Outdoor spawn').selectOption(id)
  page.once('dialog',d=>d.accept())
  await page.getByRole('button',{name:'Go to outdoor spawn'}).click()
  await expect(page.locator('#play-dialog')).toBeHidden()
}
async function forward(page:Page,ms:number) {
  await page.keyboard.down('w')
  await page.waitForTimeout(ms)
  await page.keyboard.up('w')
}

test('play moves an independent player, jumps, pauses, switches cameras and restores position over map and reload', async ({page},info)=>{
  const errors:string[] = []
  page.on('pageerror',e=>errors.push(e.message))
  await play(page)
  await expect(page.locator('#play-area')).toContainText('Main Building')
  const original = await player(page)
  expect(original.camera).toBeGreaterThan(2)
  await forward(page,850)
  await expect.poll(async()=>gap(original,await player(page))).toBeGreaterThan(.65)
  await page.keyboard.press('Space')
  await expect.poll(async()=> (await player(page)).y, {intervals:[30,50,80]}).toBeGreaterThan(original.y+.22)
  await page.screenshot({path:info.outputPath('jump.png')})
  await expect.poll(async()=> (await player(page)).grounded).toBe(true)
  await page.keyboard.press('v')
  await expect(page.getByRole('button',{name:'Third person'})).toHaveAttribute('aria-pressed','true')
  await expect.poll(async()=> (await player(page)).first).toBe(true)
  await page.keyboard.press('v')
  await expect.poll(async()=> (await player(page)).first).toBe(false)
  await page.getByRole('button',{name:'Pause',exact:true}).click()
  await expect(page.locator('#play-dialog')).toBeVisible()
  const settled = await player(page)
  await forward(page,500)
  expect(gap(settled,await player(page))).toBeLessThan(.18)
  await page.getByRole('button',{name:'Resume exploration'}).click()
  await page.keyboard.press('m')
  await expect(page.locator('#walk-bar')).toBeHidden()
  await expect(page.locator('.walker')).toBeVisible()
  await page.getByRole('button',{name:'Explore on foot'}).click()
  await expect(page.locator('#play-dialog')).toBeHidden()
  expect(gap(settled,await player(page))).toBeLessThan(.22)
  await page.keyboard.press('m')
  await page.reload()
  await page.getByRole('button',{name:'Explore on foot'}).click()
  await expect.poll(async()=>gap(settled,await player(page))).toBeLessThan(.25)
  expect(errors).toEqual([])
})

test('football is reachable from outdoor spawn, scores through movement and resets to the practice mark', async ({page},info)=>{
  await play(page)
  await spawn(page,'soccer')
  await expect(page.locator('#play-area')).toHaveText('Football practice')
  await expect.poll(async()=>Boolean((await player(page)).ball)).toBe(true)
  await page.waitForTimeout(300)
  await expect(page.getByRole('button',{name:'Kick football'})).toBeHidden()
  const at = (await player(page)).ball!.point
  await forward(page,550)
  await expect(page.getByRole('button',{name:'Kick football'})).toBeVisible()
  await page.screenshot({path:info.outputPath('football-before.png')})
  await page.keyboard.press('e')
  await expect(page.locator('#play-feedback')).toContainText('Goal! Football practice score: 1')
  const ball = (await player(page)).ball!
  expect(ball.score).toEqual(1)
  expect(ball.point).toEqual(at)
  await page.screenshot({path:info.outputPath('football-goal.png')})
})

test('avatar route guidance uses the map destination without activating geolocation',async ({page})=>{
  await page.addInitScript(()=>{
    const never=()=>{ throw new Error('Exploration requested geolocation') }
    Object.defineProperty(navigator.geolocation,'watchPosition',{value:never})
    Object.defineProperty(navigator.geolocation,'getCurrentPosition',{value:never})
  })
  await play(page,'&from=node%2F301037272&to=way%2F358768033&tab=routes')
  await expect(page.locator('#play-guide')).toContainText(/Central Workshop · .*m/)
  await expect(page.locator('#gps-status')).toBeHidden()
})

test('outdoor seating is reachable, locks movement while sitting, and releases on stand',async ({page},info)=>{
  await play(page)
  await spawn(page,'way/1232285506')
  await expect(page.locator('#play-area')).toHaveText('Rose Garden')
  await page.waitForTimeout(320)
  const start = await player(page)
  const nearest = start.seats.toSorted((a,b)=>Math.hypot(a[0]-start.x,a[1]-start.z)-Math.hypot(b[0]-start.x,b[1]-start.z))[0]
  expect(nearest).toBeTruthy()
  const aim = Math.atan2(nearest[0]-start.x,start.z-nearest[1])
  const angle = Math.atan2(Math.sin(aim-start.heading),Math.cos(aim-start.heading))
  const box = (await page.locator('#spatial-map').boundingBox())!
  await page.mouse.move(box.width/2,box.height/2)
  await page.mouse.down()
  await page.mouse.move(box.width/2+angle/.005,box.height/2,{steps:5})
  await page.mouse.up()
  for (let attempt=0;attempt<6 && !(await page.getByRole('button',{name:'Sit on bench'}).isVisible());attempt++) {
    await forward(page,300)
    await page.waitForTimeout(200)
  }
  await page.getByRole('button',{name:'Sit on bench'}).click()
  await expect(page.getByRole('button',{name:'Stand up'})).toBeVisible()
  const seated = await player(page)
  await forward(page,520)
  expect(gap(seated,await player(page))).toBeLessThan(.12)
  await page.screenshot({path:info.outputPath('garden-seated.png')})
  await page.getByRole('button',{name:'Stand up'}).click()
  await expect.poll(async()=> (await player(page)).seated).toBe(false)
})

test('street building names are anchored to the view and can start walking guidance',async ({page})=>{
  await page.goto('?visual=street-level&playDebug')
  await expect(page.locator('#walk-bar')).toBeVisible()
  const label=page.getByRole('button',{name:'Walk to Central Workshop',exact:true})
  await expect(label).toBeVisible()
  await label.click()
  await expect(page.locator('#play-guide')).toContainText('Central Workshop')
  await page.getByRole('button',{name:'Map',exact:true}).click()
  await expect(label).toBeHidden()
})

test('simulated pedestrians are active near a hostel as well as the central campus',async ({page})=>{
  await play(page,'&place=way%2F543282135')
  await expect(page.locator('#play-area')).toContainText('Kumaon Hostel')
  await expect.poll(async()=> (await player(page)).students.length).toBeGreaterThan(0)
  const initial=(await player(page)).students
  await expect.poll(async()=>{
    const current=(await player(page)).students
    return current.some(s=>{
      const start=initial.find(a=>a.id===s.id)
      return Boolean(start && Math.hypot(s.point[0]-start.point[0],s.point[1]-start.point[1])>.3)
    })
  }).toBe(true)
})

test('daytime students follow paths and the crowd setting stops their updates',async ({page})=>{
  await play(page)
  await spawn(page,'node/3636402007')
  await expect.poll(async()=> (await player(page)).students?.length ?? 0).toBeGreaterThanOrEqual(2)
  const a = (await player(page)).students
  await expect.poll(async()=>{
    const b = (await player(page)).students
    return b.some(student=>{
      const old = a.find(it=>it.id===student.id)
      return old && Math.hypot(student.point[0]-old.point[0],student.point[1]-old.point[1])>.45
    })
  }).toBe(true)
  await page.getByRole('button',{name:'Pause',exact:true}).click()
  await page.getByLabel('Simulated students').uncheck()
  await page.getByRole('button',{name:'Resume exploration'}).click()
  await expect.poll(async()=> (await player(page)).students.length).toBe(0)
  await page.getByRole('button',{name:'Pause',exact:true}).click()
  await page.getByLabel('Simulated students').check()
  await page.getByRole('button',{name:'Resume exploration'}).click()
  await expect.poll(async()=> (await player(page)).students.map(s=>s.id).sort()).toEqual(a.map(s=>s.id).sort())
})

test.describe('touch gameplay',()=>{
  test.use({viewport:{width:390,height:844},deviceScaleFactor:2,hasTouch:true,isMobile:true})
  test('joystick moves while another finger looks, and cancelling both releases movement',async ({page,context},info)=>{
    await play(page)
    await spawn(page,'soccer')
    await expect(page.locator('#play-stick')).toBeVisible()
    const session = await context.newCDPSession(page)
    const rect = (await page.locator('#play-stick').boundingBox())!
    const x = Math.round(rect.x+rect.width/2), y = Math.round(rect.y+rect.height*.12)
    const t1 = {x,y,id:1}, t2 = {x:275,y:475,id:2}
    const start = await player(page)
    await session.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[t1]})
    await session.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[t1,t2]})
    await session.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[t1,{...t2,x:t2.x+58}]})
    await expect.poll(async()=>gap(start,await player(page))).toBeGreaterThan(.35)
    await expect.poll(async()=>Math.abs(start.heading-(await player(page)).heading)).toBeGreaterThan(.15)
    await session.send('Input.dispatchTouchEvent',{type:'touchCancel',touchPoints:[]})
    await expect.poll(async()=> (await player(page)).speed).toBeLessThan(.1)
    await page.screenshot({path:info.outputPath('touch-football.png')})
    await page.getByRole('button',{name:'Map',exact:true}).tap()
    await expect(page.locator('#walk-bar')).toBeHidden()
  })
})
