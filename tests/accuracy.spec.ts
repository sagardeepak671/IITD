import { expect, test } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { projection } from '../src/geo.ts'
import { validateCampus } from '../src/data.ts'

const campus=validateCampus(JSON.parse(await readFile('public/data/campus.json','utf8')))
const place=campus.places.find(p=>p.name==='Bio-Tech Lawns')!
const point=projection(campus.origin).toLocal(place.point)

test('the same mapped garden has the same altitude through 3D, 2D, and street-level views', async ({page},info)=>{
  await page.addInitScript(({stamp,point})=>{
    localStorage.setItem('iitd-atlas:play-v1',JSON.stringify({dataset:stamp,point,heading:0,area:'Bio-Tech Lawns'}))
    localStorage.setItem('iitd-atlas:play-tutorial','1')
  },{stamp:campus.osmTimestamp,point})
  await page.goto('?place='+encodeURIComponent(place.id))
  await page.getByRole('button',{name:'Data and sources'}).click()
  await expect(page.locator('#data-content')).toContainText('GEDTM30 v1.2.0')
  await page.getByRole('button',{name:'Inspect elevation'}).click()
  const marker=page.getByRole('button',{name:/Bio-Tech Lawns, /})
  await marker.click()
  const reading=(await page.locator('#elevation-reading').textContent())!
  expect(reading).toMatch(/^≈ \d+ m · EGM2008/)
  await page.getByRole('button',{name:'2D',exact:true}).click()
  await marker.click()
  await expect(page.locator('#elevation-reading')).toHaveText(reading)
  await page.getByRole('button',{name:'Data and sources'}).click()
  await page.getByLabel('Mapped geometry only in map views').check()
  await page.getByLabel('2D hillshade and 5 m contours').check()
  await expect(page.locator('#data-dialog')).toBeHidden()
  await page.screenshot({path:info.outputPath('accuracy-2d.png')})
  await page.getByRole('button',{name:'Explore on foot'}).click()
  await expect(page.locator('#play-elevation')).toHaveText('Ground '+reading.split(' · relative')[0])
})

test('missing terrain retains functional map and leaves absolute altitude unavailable', async ({page})=>{
  await page.route('**/data/terrain.json', route=>route.fulfill({status:404,body:'missing'}))
  await page.goto('')
  await expect(page.locator('#load-layer')).toBeHidden()
  await page.getByRole('button',{name:'Data and sources'}).click()
  await expect(page.locator('#data-content')).toContainText('Local zero plane')
  await expect(page.getByLabel('2D hillshade and 5 m contours')).toBeDisabled()
  await page.getByRole('button',{name:'Read map center'}).click()
  await expect(page.locator('#accuracy-result')).toContainText('Absolute elevation unavailable')
})

test('local survey draft previews, exports and imports stable coordinate and datum metadata', async ({page})=>{
  await page.goto('')
  await expect(page.locator('#load-layer')).toBeHidden()
  await page.getByRole('button',{name:'Data and sources'}).click()
  await page.getByText('Local survey notes',{exact:true}).click()
  await page.getByRole('combobox',{name:'Type',exact:true}).selectOption('elevation')
  await page.getByLabel('Longitude, latitude').fill(place.point.join(','))
  await page.getByLabel('Observation date').fill('2026-11-27')
  await page.getByLabel('Evidence URL').fill('https://www.iitd.ac.in/')
  await page.getByRole('combobox',{name:'Confidence',exact:true}).selectOption('observed')
  await page.getByLabel('Measurement method').fill('Browser workflow fixture')
  await page.getByLabel('Estimated accuracy (m)').fill('1')
  await page.getByLabel('EGM2008 ground elevation (m)').fill('229')
  await page.getByRole('button',{name:'Preview on map'}).click()
  await expect(page.locator('#map-labels .accuracy-marker')).toBeVisible()
  await page.getByRole('button',{name:'Data and sources'}).click()
  await page.getByRole('button',{name:'Save local note'}).click()
  await expect(page.locator('#correction-status')).toContainText('1 local survey records')
  const downloaded=page.waitForEvent('download')
  await page.getByRole('button',{name:'Export GeoJSON'}).click()
  const data = await downloaded
  const serialized=JSON.parse(await readFile((await data.path())!,'utf8'))
  expect(serialized.features[0].geometry.coordinates).toEqual(place.point)
  expect(serialized.features[0].properties.datum).toBe('EPSG:3855')
  await page.locator('#correction-import').setInputFiles({name:'corrections.geojson',mimeType:'application/geo+json',buffer:Buffer.from(JSON.stringify(serialized))})
  await expect(page.locator('#correction-status')).toContainText('1 local survey records')
})
