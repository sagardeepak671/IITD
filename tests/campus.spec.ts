import { expect, test, type Page } from '@playwright/test'

const baseURL = 'http://127.0.0.1:4173/iitd-3d-campus-kit/'
const gate = { latitude: 28.5456942, longitude: 77.1964867, accuracy: 17 }

async function open(page: Page, query = '') {
  const response = await page.goto(baseURL + query)
  expect(response?.status()).toBe(200)
  await expect(page.locator('#load-layer')).toBeHidden()
  await expect(page.locator('.map-label:visible').first()).toBeAttached()
}

async function endpoint(page: Page, side: 'start' | 'end', name: string) {
  await page.locator('#route-' + side).fill(name)
  await page.locator('#' + side + '-results .place-row').first().click()
}
async function mainRoute(page: Page) {
  await page.getByRole('button', { name: 'Directions', exact: true }).click()
  await endpoint(page, 'start', 'Main Gate')
  await endpoint(page, 'end', 'LHC')
  await expect(page.locator('#route-output')).toContainText('509 m walk')
}

test('3D overview, keyboard search, facade details, history and real place link', async ({page}, info) => {
  const errors: string[] = []
  page.on('pageerror', e => errors.push(e.message))
  await open(page)
  await expect(page.locator('#map')).toHaveAttribute('data-view', '3d')
  expect(await page.locator('.map-label:visible').count()).toBeGreaterThanOrEqual(4)
  await page.screenshot({path: info.outputPath('overview.png')})
  await page.keyboard.press('/')
  const search = page.getByRole('searchbox', { name: 'Search places and faculty' })
  await expect(search).toBeFocused()
  await search.fill('LHC')
  await search.press('ArrowDown')
  await search.press('Enter')
  await expect(page.getByRole('heading',{name:'Lecture Hall Complex'})).toBeVisible()
  await expect(page.getByText('Nearby mapped path',{exact:true})).toBeVisible()
  await expect(page).toHaveURL(/place=relation%2F19120455/)
  await page.waitForTimeout(620)
  await page.screenshot({path:info.outputPath('landmark.png')})
  await page.reload()
  await expect(page.getByRole('heading',{name:'Lecture Hall Complex'})).toBeVisible()
  await page.getByRole('button',{name:'Close place details'}).click()
  await page.goBack()
  await expect(page.getByRole('heading',{name:'Lecture Hall Complex'})).toBeVisible()
  await page.goForward()
  await expect(page.getByRole('heading',{name:'Explore campus'})).toBeVisible()
  expect(errors).toEqual([])
})

test('category filters, empty results, faculty room and sources', async ({page}) => {
  await open(page)
  await page.getByRole('button',{name:'Hostels',exact:true}).click()
  await expect(page.locator('#results-count')).toHaveText('16 matches')
  await expect(page.locator('#results')).toContainText('Kailash Hostel')
  await expect(page.locator('#results')).not.toContainText('Lecture Hall Complex')
  await page.getByRole('button',{name:'All',exact:true}).click()
  await page.getByRole('button',{name:'Services',exact:true}).click()
  await page.getByRole('button',{name:'ATMs',exact:true}).click()
  await expect(page.locator('#results')).toContainText('IndiCash ATM')
  await expect(page.locator('#results')).not.toContainText('Cycle Repair Shop')
  await expect(page).toHaveURL(/amenity=atm/)
  await page.getByRole('button',{name:'All',exact:true}).click()
  await page.getByRole('button',{name:'More',exact:true}).click()
  await page.getByRole('button',{name:'Gates',exact:true}).click()
  await expect(page.locator('#results-count')).toHaveText('4 matches')
  await page.getByRole('button',{name:'All',exact:true}).click()
  const input = page.getByRole('searchbox',{name:'Search places and faculty'})
  await input.fill('zzzzuxpq')
  await expect(page.getByText('No matches.',{exact:false})).toBeVisible()
  await input.fill('Rijurekha')
  await input.press('Enter')
  await expect(page.getByRole('heading',{name:'Rijurekha Sen'})).toBeVisible()
  await expect(page.getByText('Room 514',{exact:true})).toBeVisible()
  await expect(page.getByRole('link',{name:'IIT Delhi faculty source'})).toHaveAttribute('href', /cse\.iitd\.ac\.in/)
  await page.getByRole('button',{name:'Data and sources'}).click()
  await expect(page.getByRole('dialog')).toContainText('309 buildings')
  await expect(page.getByRole('link',{name:'Download map database'})).toHaveAttribute('href', /campus\.json$/)
})

test('real route, step instructions, preview controls, swap, clear and shared reload', async ({page},info) => {
  await open(page)
  await mainRoute(page)
  await page.getByText('Walking steps',{exact:true}).click()
  await expect(page.locator('.route-steps li').first()).toContainText(/Follow IIT Delhi Main Road/i)
  await page.getByText('Walking steps',{exact:true}).click()
  await page.waitForTimeout(600)
  await page.screenshot({path:info.outputPath('route.png')})
  await page.getByRole('button',{name:'Preview route'}).click()
  await expect(page.locator('#preview-bar')).toBeVisible()
  await page.getByRole('combobox',{name:'Preview speed'}).selectOption('20')
  await expect.poll(() => page.locator('#remaining').textContent()).not.toBe('509 m remaining')
  await page.getByRole('button',{name:'Pause preview'}).click()
  const held = await page.locator('#remaining').textContent()
  await page.waitForTimeout(230)
  await expect(page.locator('#remaining')).toHaveText(held!)
  await page.getByRole('button',{name:'Restart preview'}).click()
  await expect(page.locator('#remaining')).toHaveText('509 m remaining')
  await page.getByRole('button',{name:'Play preview'}).click()
  await page.keyboard.press('Escape')
  await expect(page.locator('#preview-bar')).toBeHidden()
  await page.getByRole('button',{name:'Swap start and destination'}).click()
  await expect(page.locator('#route-start')).toHaveValue('Lecture Hall Complex')
  await expect(page.locator('#route-output')).toContainText('509 m walk')
  await page.reload()
  await expect(page.locator('#route-start')).toHaveValue('Lecture Hall Complex')
  await expect(page.locator('#route-output')).toContainText('509 m walk')
  await page.getByRole('button',{name:'Clear',exact:true}).click()
  await expect(page.locator('#route-output')).toBeEmpty()
  await expect(page.locator('#route-start')).toHaveValue('')
})

test('map point selection, restricted route, and switching scenes', async ({page}) => {
  await open(page)
  await mainRoute(page)
  await page.getByRole('button',{name:'2D',exact:true}).click()
  await expect(page.locator('#map')).toHaveAttribute('data-view','2d')
  await expect(page.locator('#route-output')).toContainText('509 m walk')
  await page.getByRole('button',{name:'Choose destination on map'}).click()
  await expect(page.locator('#route-report')).toContainText('Select a point')
  await page.locator('#map').click({position:{x:1205,y:100}})
  await expect(page.locator('#route-end')).toHaveValue('Selected map point')
  await endpoint(page,'end','Mehrauli Gate')
  await expect(page.locator('#route-report')).toContainText('access restrictions')
  await expect(page.getByRole('button',{name:'Preview route'})).toHaveCount(0)
  await page.getByRole('button',{name:'3D',exact:true}).click()
  await expect(page.locator('#map')).toHaveAttribute('data-view','3d')
})

test('night lighting, high quality, compass, street-level walk and reset', async ({page},info) => {
  await open(page)
  await page.getByRole('button',{name:'Map settings'}).click()
  await page.getByLabel('Lighting').selectOption('night')
  await page.getByLabel('Rendering quality').selectOption('high')
  await page.getByLabel('Lock camera angle').check()
  await page.getByRole('button',{name:'Close map settings'}).click()
  await expect(page.locator('html')).toHaveAttribute('data-theme','night')
  await page.getByRole('button',{name:'Reset north'}).click()
  await expect(page.locator('#compass-needle')).toHaveAttribute('style',/rotate\(0(?:\.0+)?deg\)/)
  await page.screenshot({path:info.outputPath('night.png')})
  await page.getByRole('button',{name:'Explore on foot'}).click()
  await expect(page.locator('#walk-bar')).toBeVisible()
  await page.getByRole('button',{name:'Resume exploration'}).click()
  await page.keyboard.down('w')
  await page.waitForTimeout(240)
  await page.keyboard.up('w')
  await page.screenshot({path:info.outputPath('street.png')})
  await page.keyboard.press('Escape')
  await expect(page.locator('#walk-bar')).toBeHidden()
  await page.getByRole('button',{name:'Fit campus'}).click()
  await expect(page.getByRole('button',{name:'Explore on foot'})).toBeVisible()
})

test('mock GPS grant, poor signal, off campus, route sharing privacy and cleanup', async ({page, context}) => {
  await context.grantPermissions(['geolocation'])
  await context.setGeolocation(gate)
  await open(page)
  await page.getByRole('button',{name:'Show my location'}).click()
  await expect(page.locator('#gps-message')).toContainText('Live location')
  await context.setGeolocation({...gate,accuracy:90})
  await expect(page.locator('#gps-message')).toContainText('Low location accuracy')
  await context.setGeolocation({latitude:28.63,longitude:77.21,accuracy:15})
  await expect(page.locator('#gps-message')).toContainText('Outside the mapped campus')
  await page.getByRole('button',{name:'Stop location'}).click()
  await expect(page.locator('#gps-status')).toBeHidden()
  await context.setGeolocation(gate)
  await page.getByRole('button',{name:'Directions',exact:true}).click()
  await endpoint(page,'end','LHC')
  await page.getByRole('button',{name:'Use my location'}).click()
  await expect(page.locator('#route-start')).toHaveValue('My location')
  await expect(page.locator('#route-output')).toContainText('509 m walk')
  expect(page.url()).not.toMatch(/28\.545|77\.196|[?&]from=/)
  await page.getByRole('button',{name:'Explore',exact:true}).click()
  await expect(page.locator('#gps-status')).toBeHidden()
})

test('mock GPS denial and timeout stay recoverable', async ({page}) => {
  await page.addInitScript(() => {
    let attempt = 0
    Object.defineProperty(navigator,'geolocation',{value:{
      watchPosition(_ok: unknown, error: (e: {code:number}) => void) { setTimeout(() => error({code: ++attempt === 1 ? 1 : 3}), 20); return attempt },
      clearWatch() {},
    }})
  })
  await open(page)
  await page.getByRole('button',{name:'Show my location'}).click()
  await expect(page.locator('#gps-message')).toContainText('permission denied')
  await page.getByRole('button',{name:'Stop location'}).click()
  await page.getByRole('button',{name:'Show my location'}).click()
  await expect(page.locator('#gps-message')).toContainText('timed out')
  await page.getByRole('button',{name:'Stop location'}).click()
  await mainRoute(page)
})

test('functional 2D fallback with WebGL unavailable', async ({page}) => {
  await page.addInitScript(() => {
    const orig = HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext = function(this: HTMLCanvasElement, name: string, ...args: unknown[]) {
      if (name.startsWith('webgl')) return null
      return Reflect.apply(orig, this, [name, ...args])
    } as typeof orig
  })
  await open(page)
  await expect(page.locator('#map')).toHaveAttribute('data-view','2d')
  await expect(page.getByRole('button',{name:'3D',exact:true})).toBeDisabled()
  await mainRoute(page)
  await page.getByRole('button',{name:'Preview route'}).click()
  await expect(page.locator('#preview-bar')).toBeVisible()
  await expect(page.locator('.map-point.walker')).toBeVisible()
})

test('missing, corrupt and empty snapshots show recovery with retry', async ({page}) => {
  let attempt = 0
  await page.route('**/data/campus.json', async route => {
    attempt++
    if (attempt === 1) await route.fulfill({status:404,body:'missing'})
    else if (attempt === 2) await route.fulfill({status:200,body:'{broken'})
    else if (attempt === 3) {
      const response = await route.fetch()
      const json = await response.json()
      json.buildings = []
      await route.fulfill({json})
    } else await route.continue()
  })
  await page.goto(baseURL)
  await expect(page.getByText('Campus map unavailable',{exact:true})).toBeVisible()
  await page.getByRole('button',{name:'Retry'}).click()
  await expect(page.getByText('Campus map unavailable',{exact:true})).toBeVisible()
  await page.getByRole('button',{name:'Retry'}).click()
  await expect(page.getByText('The campus snapshot has no usable map data.')).toBeVisible()
  await page.getByRole('button',{name:'Retry'}).click()
  await expect(page.locator('#load-layer')).toBeHidden()
  await expect(page.locator('#results')).toContainText('Lecture Hall Complex')
})

for (const [width,height] of [[375,667],[390,844],[820,1180]]) {
  test(`responsive explore sheet and touch directions at ${width}×${height}`, async ({browser},info) => {
    const context = await browser.newContext({viewport:{width,height},isMobile:true,hasTouch:true})
    try {
      const page = await context.newPage()
      await open(page)
      const size = await page.evaluate(() => ({viewport:innerWidth, body:document.documentElement.scrollWidth}))
      expect(size.body).toEqual(size.viewport)
      await expect(page.getByRole('button',{name:'Expand explorer'})).toBeVisible()
      await page.screenshot({path:info.outputPath('mobile.png')})
      await page.getByRole('button',{name:'Expand explorer'}).tap()
      await expect(page.locator('#category-filters')).toBeVisible()
      await page.getByRole('searchbox',{name:'Search places and faculty'}).fill('LHC')
      await page.locator('#results .place-row').first().tap()
      await expect(page.getByRole('heading',{name:'Lecture Hall Complex'})).toBeVisible()
      await page.locator('#place-directions').tap()
      await endpoint(page,'start','Main Gate')
      await expect(page.locator('#route-output')).toContainText('509 m walk')
    } finally { await context.close() }
  })
}

test('production subpath and offline map and route after initial cache', async ({browser}) => {
  const context = await browser.newContext({serviceWorkers:'allow'})
  try {
    const page = await context.newPage()
    await open(page)
    await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller))
    const caches = await page.evaluate(() => window.caches.keys())
    expect(caches.some(key => key.includes('iitd-atlas-'))).toBeTruthy()
    await context.setOffline(true)
    await page.goto(baseURL + '?tab=routes&from=node%2F301037272&to=relation%2F19120455&view=2d')
    await expect(page.locator('#load-layer')).toBeHidden()
    await expect(page.locator('#route-output')).toContainText('509 m walk')
    await expect(page.locator('#map')).toHaveAttribute('data-view','2d')
    await page.getByRole('button',{name:'Explore on foot'}).click()
    await page.getByRole('button',{name:'Resume exploration'}).click()
    await expect(page.locator('#play-guide')).toContainText('Lecture Hall Complex')
    await page.keyboard.press('m')
    await expect(page.locator('#walk-bar')).toBeHidden()
  } finally { await context.close() }
})

test('context loss keeps the walking route available in 2D', async ({page}) => {
  await open(page)
  await mainRoute(page)
  const contextLost = await page.locator('#spatial-map').evaluate((canvas: HTMLCanvasElement) => {
    const gl = canvas.getContext('webgl2')
    const extension = gl?.getExtension('WEBGL_lose_context')
    if (!extension) return false
    extension.loseContext()
    return true
  })
  expect(contextLost).toBe(true)
  await expect(page.locator('#map')).toHaveAttribute('data-view','2d')
  await expect(page.locator('#route-output')).toContainText('509 m walk')
  await expect(page.locator('.map-point.start')).toBeVisible()
  await expect(page.locator('.map-point.end')).toBeVisible()
})

test('reduced motion starts route preview paused and can resume manually', async ({page}) => {
  await page.emulateMedia({reducedMotion:'reduce'})
  await open(page)
  await mainRoute(page)
  await page.getByRole('button',{name:'Preview route'}).click()
  await expect(page.locator('#preview-title')).toHaveText('Route preview paused')
  await expect(page.locator('.map-point.walker')).toBeVisible()
  await page.getByRole('combobox',{name:'Preview speed'}).selectOption('20')
  await page.getByRole('button',{name:'Play preview'}).click()
  await expect.poll(() => page.locator('#remaining').textContent()).not.toBe('509 m remaining')
})

test('place share uses a stable link and recovers when clipboard is blocked', async ({page}) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator,'clipboard',{value:{writeText:() => Promise.reject(new Error('clipboard blocked'))}})
  })
  await open(page)
  await page.locator('#results .place-row').first().click()
  await page.getByRole('button',{name:'Copy place link'}).click()
  const link = page.getByRole('textbox',{name:'Copy this link'})
  await expect(link).toHaveValue(/place=relation%2F19120455/)
  await page.getByRole('button',{name:'Close share dialog'}).click()
  await expect(page.getByRole('heading',{name:'Lecture Hall Complex'})).toBeVisible()
})

test('records representative cold load and frame timings during zoom', async ({page, browser}, info) => {
  await open(page)
  await expect(page.locator('#map')).toHaveAttribute('data-view', '3d')
  const result = await page.evaluate(async () => {
    const readyMs = Math.round(performance.now())
    const canvas = document.querySelector('#spatial-map')!
    const deltas: number[] = []
    let last: number | undefined
    await new Promise<void>(resolve => {
      function frame(time: number) {
        if (last !== undefined) deltas.push(time - last)
        last = time
        canvas.dispatchEvent(new WheelEvent('wheel', {
          deltaY: (deltas.length % 20 < 10 ? 1 : -1) * 12,
          clientX: 920, clientY: 390, bubbles: true, cancelable: true,
        }))
        if (deltas.length < 45) requestAnimationFrame(frame)
        else resolve()
      }
      requestAnimationFrame(frame)
    })
    const sorted = deltas.toSorted((a, b) => a - b)
    return { readyMs, frames: sorted.length, medianMs: sorted[22].toFixed(1), p90Ms: sorted[40].toFixed(1) }
  })
  expect(result.frames).toBe(45)
  const sample = { browser: browser.version(), renderer: process.env.CAMPUS_HARDWARE_CHROME === '1' ? 'Chrome default GPU' : 'SwiftShader', viewport: '1440×900', ...result }
  console.log('Campus browser timing', JSON.stringify(sample))
  await info.attach('campus-browser-timing', {contentType: 'application/json', body: JSON.stringify(sample,null,2)})
})

test('manual time, simulated weather and battery saver update the scene controls', async ({page}) => {
  await open(page)
  await page.getByRole('button',{name:'Map settings'}).click()
  await page.getByLabel('Lighting').selectOption('custom')
  await page.locator('#scene-time').fill('1320')
  await expect(page.locator('#scene-time-label')).toHaveText('22:00')
  await expect(page.locator('html')).toHaveAttribute('data-theme','night')
  await page.getByLabel('Environmental motion').check()
  await page.getByLabel('Weather').selectOption('rain')
  await expect(page.locator('#map')).toHaveClass(/simulated-rain/)
  await page.getByLabel('Season').selectOption('monsoon')
  await page.getByLabel('Rendering quality').selectOption('low')
  await expect(page.locator('#map')).not.toHaveClass(/simulated-rain/)
})

test('High uses the native Retina drawing buffer in 3D and detailed top-down mode', async ({browser}) => {
  const context = await browser.newContext({viewport:{width:1440,height:900}, deviceScaleFactor:2})
  try {
    const page = await context.newPage()
    await open(page)
    await page.getByRole('button',{name:'Map settings'}).click()
    await page.getByLabel('Rendering quality').selectOption('high')
    await page.keyboard.press('Escape')
    const canvas = page.locator('#spatial-map')
    const buffer = () => canvas.evaluate((element: HTMLCanvasElement) => [element.width,element.height])
    await expect.poll(buffer).toEqual([2880,1800])
    await page.getByRole('button',{name:'2D',exact:true}).click()
    await expect(page.locator('#map')).toHaveAttribute('data-view','2d')
    await expect(canvas).toBeVisible()
    await expect.poll(buffer).toEqual([2880,1800])
    await page.setViewportSize({width:1200,height:800})
    await expect.poll(buffer).toEqual([2400,1600])
  } finally { await context.close() }
})

test('visual lab presets use the production renderer with fixed state and isolated preferences', async ({page}) => {
  await page.goto(baseURL+'?visual=academic-topdown&clean=1')
  await expect(page.locator('#load-layer')).toBeHidden()
  await expect(page.locator('#map')).toHaveAttribute('data-view','2d')
  await expect(page.locator('#map')).toHaveAttribute('data-visual-preset','academic-topdown')
  await expect(page.locator('#spatial-map')).toHaveAttribute('data-scene-camera','overhead')
  await expect(page.locator('html')).toHaveAttribute('data-visual-clean','')
  await expect(page.locator('#spatial-map')).toHaveAttribute('data-render-counts',/"triangles":\d+/)
  expect(await page.evaluate(()=>localStorage.getItem('iitd-atlas:quality'))).toBeNull()
})
