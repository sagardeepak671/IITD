import { AccuracyControls } from './accuracy.ts'
import { loadLandscape, type Feature } from './terrain/landscape.ts'
import { loadHeightfield, type Heightfield } from './terrain/heightfield.ts'
import { PlayMinimap } from './game/minimap.ts'
import type { PlaySession } from './game/session.ts'
import { readVisualPreset } from './map/visual-presets.ts'
import { amenities, categories, validateCampus, validateSources, type Amenity, type Campus, type Category, type Coverage, type Place, type Point, type Source } from './data.ts'
import { contains, haversine, nearestOnSegment, projection } from './geo.ts'
import { icon } from './icons.ts'
import { trackLocation, usableAccuracy, type Fix } from './location.ts'
import { CampusView } from './map/view.ts'
import type { Environment, MapMode, Quality, Theme } from './map/types.ts'
import { routePosition, walkingSpeed, WalkingGraph, type Endpoint, type Route } from './routing.ts'
import { indexCampus, search, type Result } from './search.ts'
import { anchor, categoryIcon, distanceLabel, element, get, keyboardResults, on, placeRow, shell, show, text, timeLabel } from './ui.ts'
import { readState, writeState, type SharedState, type Tab } from './url.ts'
import './style.css'

shell()

const dataRoot = import.meta.env.BASE_URL + 'data/'
const searchBox = get<HTMLInputElement>('search')
const resultBox = get('results')
const sheet = get('sheet')
const viewport = get('map')
const themeInput = get<HTMLSelectElement>('theme')
const visualPreset = readVisualPreset(new URL(location.href).searchParams)
const timeInput = get<HTMLInputElement>('scene-time')
const weatherInput = get<HTMLSelectElement>('scene-weather')
const seasonInput = get<HTMLSelectElement>('scene-season')
const motionInput = get<HTMLInputElement>('scene-motion')
const qualityInput = get<HTMLSelectElement>('quality')
const angle = get<HTMLInputElement>('angle-lock')
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)')
const endpointInput = { start: get<HTMLInputElement>('route-start'), end: get<HTMLInputElement>('route-end') }
const endpointResults = { start: get('start-results'), end: get('end-results') }
type Side = keyof typeof endpointInput
type Selection = { endpoint: Endpoint; label: string; shared?: string; gps?: boolean }

type Preview = { traveled: number; running: boolean; previous: number; heading?: number; firstPerson: boolean }

let terrain: Heightfield | undefined
let landscape: Feature[] = []
let campus: Campus
let view: CampusView | undefined
let graph: WalkingGraph
let index: Result[] = []
let sources: Source[] = []
let coverage: Coverage | undefined
let tab: Tab = 'explore'
let selected: Result | undefined
let mapBuilding: string | undefined
let selectedCategory = new Set<Category>()
let selectedAmenity: Amenity | undefined
let browseAll = false
let browseOrigin: Place | undefined
let showCategories = false
let start: Selection | undefined
let end: Selection | undefined
let route: Route | undefined
let picking: Side | undefined
let fix: Fix | undefined
let stopWatch: (() => void) | undefined
let gpsForRoute = false
let offRouteAt = 0
let rerouteAt = 0
let gpsWasCentered = false
let walk: PlaySession | undefined
let lastPlayer: Point | undefined
let lastSpawn: string | undefined
let playLocation = ''
const playSpawn = get<HTMLSelectElement>('play-spawn')
const playWildlife = get<HTMLInputElement>('play-wildlife')
const playNaturalMotion = get<HTMLInputElement>('play-natural-motion')
const playCrowds = get<HTMLInputElement>('play-crowds')
let playMap: PlayMinimap | undefined
let playRoute: Route | undefined
let playDestination: Endpoint | undefined
let nextCheck = 0
let arrived = false
let routeError = ''
let playNotice: ReturnType<typeof setTimeout> | undefined
const playDebug = new URLSearchParams(location.search).has('playDebug')
const playLayout = get<HTMLSelectElement>('play-key-layout')
const playAvatar = get<HTMLSelectElement>('play-avatar')
const playSensitivity = get<HTMLInputElement>('play-sensitivity')
const playInvert = get<HTMLInputElement>('play-invert')
let touch: Point = [0,0]
let jog = false
let preview: Preview | undefined
let motionFrame = 0
let noticeTimer: ReturnType<typeof setTimeout> | undefined
let loadAbort: AbortController | undefined
const movement = new Set<string>()

function emitNotice(message: string, timeout = 4200) {
  clearTimeout(noticeTimer)
  text('map-notice', message)
  show('map-notice', Boolean(message))
  if (message && timeout) noticeTimer = setTimeout(() => show('map-notice', false), timeout)
}

function dialog(id: string, closeId: string, openId?: string) {
  const modal = get<HTMLDialogElement>(id)
  on(closeId, () => modal.close())
  if (openId) on(openId, () => modal.showModal())
  modal.addEventListener('click', e => {
    if (e.target !== modal) return
    const rect = modal.getBoundingClientRect()
    if (e.clientX < rect.left || e.clientX > rect.right || e.clientY < rect.top || e.clientY > rect.bottom) modal.close()
  })
  return modal
}
dialog('settings','close-settings','open-settings')
dialog('data-dialog','close-data','open-data')
const accuracy = new AccuracyControls()
const playDialog = dialog('play-dialog','play-resume')
const settingsDialog = get<HTMLDialogElement>('settings')
const copyDialog = dialog('copy-dialog','close-copy')

function store(key: string, value: string) {
  try { localStorage.setItem('iitd-atlas:' + key, value) } catch { /* Storage is optional. */ }
}
function restore(key: string) {
  try { return localStorage.getItem('iitd-atlas:' + key) } catch { return null }
}

function applySettings() {
  const theme = themeInput.value as Theme
  const quality = qualityInput.value as Quality
  const minutes = Number(timeInput.value)
  const timeLabel = [Math.floor(minutes / 60), minutes % 60].map(n => String(n).padStart(2,'0')).join(':')
  get('scene-time-label').textContent = timeLabel
  get('time-setting').hidden = theme !== 'custom'
  view?.style(theme, quality, {hour:minutes/60, weather:weatherInput.value as Environment['weather'],
    season:seasonInput.value as Environment['season'], motion:motionInput.checked,
    fixedDate: visualPreset ? '2026-11-26T12:00:00+05:30' : undefined})
  view?.setAngleLock(angle.checked)
  const button = get('open-settings')
  button.innerHTML = icon(theme === 'night' ? 'moon' : 'sun')
  if (!visualPreset) {
    store('theme', theme)
    store('quality', quality)
    store('angle', String(angle.checked))
  }
}
timeInput.addEventListener('input', applySettings)
const previousTheme = restore('theme')
const previousQuality = restore('quality')
if (['auto', 'day', 'night', 'custom'].includes(previousTheme ?? '')) themeInput.value = previousTheme!
if (['auto', 'low', 'standard', 'high'].includes(previousQuality ?? '')) qualityInput.value = previousQuality!
angle.checked = restore('angle') === 'true'
for (const control of [themeInput, qualityInput, angle, weatherInput, seasonInput, motionInput]) control.addEventListener('change', applySettings)

function sharedState(): SharedState {
  return { place: selected?.id, start: start?.shared, end: end?.shared, mode: view?.currentMode ?? '3d', filters: selectedCategory, amenity: selectedAmenity, tab }
}

function updateUrl(replace = false) {
  const next = writeState(new URL(location.href), sharedState())
  if (next.href !== location.href) {
    if (replace) history.replaceState(null, '', next)
    else history.pushState(null, '', next)
  }
}

async function copyLink() {
  const link = writeState(new URL(location.href), sharedState()).href
  try {
    await navigator.clipboard.writeText(link)
    emitNotice('Link copied to clipboard.')
  } catch {
    const input = get<HTMLInputElement>('copy-url')
    input.value = link
    copyDialog.showModal()
    input.focus()
    input.select()
  }
}

function expand(expanded: boolean) {
  sheet.dataset.expanded = String(expanded)
  const button = get('sheet-toggle')
  button.setAttribute('aria-expanded', String(expanded))
  button.setAttribute('aria-label', expanded ? 'Collapse explorer' : 'Expand explorer')
}
on('sheet-toggle', () => expand(sheet.dataset.expanded !== 'true'))
if (matchMedia('(max-width: 820px), (pointer: coarse) and (max-height: 500px)').matches) expand(false)

function tabTo(next: Tab, push = true) {
  if (walk) exitWalk()
  if (tab !== next && next === 'explore') {
    stopPreview()
    if (gpsForRoute) stopGPS()
  }
  tab = next
  picking = undefined
  viewport.classList.remove('picking')
  renderPanels()
  if (push) updateUrl()
}

function renderPanels() {
  const isExplore = tab === 'explore'
  const details = isExplore && Boolean(selected || mapBuilding)
  show('explore-panel', isExplore && !details)
  show('details-panel', details)
  show('routes-panel', !isExplore)
  get('explore-tab').setAttribute('aria-pressed', String(isExplore))
  get('routes-tab').setAttribute('aria-pressed', String(!isExplore))
  if (details) renderDetails()
}

function setMapMode(mode: MapMode, push = true) {
  if (!view) return
  stopPreview()
  exitWalk()
  view.setMode(mode)
  syncViewButtons()
  if (push) updateUrl()
}

function syncViewButtons() {
  if (!view) return
  get('map-3d').setAttribute('aria-pressed', String(view.currentMode === '3d'))
  get('map-2d').setAttribute('aria-pressed', String(view.currentMode === '2d'))
  get<HTMLButtonElement>('map-3d').disabled = !view.has3D
  get<HTMLButtonElement>('walk').disabled = !view.has3D
  get<HTMLButtonElement>('reset-north').disabled = view.currentMode === '2d'
}

function routeEndpoint(side: Side) { return side === 'start' ? start : end }
function setEndpoint(side: Side, value: Selection | undefined, push = true) {
  if (side === 'start') {
    if (!value?.gps && gpsForRoute) stopGPS(false)
    start = value
  } else end = value
  endpointInput[side].value = value?.label ?? ''
  endpointResults[side].hidden = true
  endpointInput[side].setAttribute('aria-expanded', 'false')
  picking = undefined
  viewport.classList.remove('picking')
  reportRoute()
  if (push) updateUrl()
}

function selectionOf(item: Result): Selection {
  return { endpoint: { type: 'place', place: item.place }, label: item.place.name, shared: item.id }
}

function select(item: Result, fly = true, push = true) {
  selected = item
  browseOrigin = item.place
  mapBuilding = item.place.buildingId ?? undefined
  tabTo('explore', false)
  expand(true)
  syncOverlay()
  if (fly) view?.focus(item.place.point)
  get('details-content').querySelector<HTMLElement>('h1')?.focus({ preventScroll: true })
  text('announcement', item.name + ' selected.')
  if (push) updateUrl()
}

function selectPlace(place: Place) {
  const item = index.find(r => r.id === place.id)
  if (item) select(item)
}

function closeDetail() {
  selected = undefined
  mapBuilding = undefined
  renderPanels()
  renderSearch()
  syncOverlay()
  updateUrl()
  searchBox.focus({ preventScroll: true })
}

function renderDetails() {
  const root = get('details-content')
  root.replaceChildren()
  const building = campus.buildings.find(b => b.id === mapBuilding)
  const place = selected?.place
  const category = selected?.category ?? building?.category ?? 'other'
  const title = element('h1', selected?.name ?? building?.name ?? 'Mapped building')
  title.tabIndex = -1
  root.append(categoryIcon(category), element('div', selected?.person ? 'Faculty office' : categories[category], 'detail-kicker'), title)
  if (selected?.person) {
    const p = selected.person
    root.append(element('p', p.department, 'detail-description'))
    const rows = element('dl', undefined, 'facts')
    for (const [key, value] of [['Building', place!.name], ['Office', p.publishedOfficeRoom ? 'Room ' + p.publishedOfficeRoom : 'Room unspecified']]) {
      rows.append(element('dt', key), element('dd', value))
    }
    root.append(rows, anchor('IIT Delhi faculty source', p.directoryUrl))
  } else {
    if (place?.description) root.append(element('p', place.description, 'detail-description'))
    if (place?.aliases.length) root.append(element('p', 'Also known as ' + place.aliases.join(', '), 'detail-description'))
    const rows = element('dl', undefined, 'facts')
    if (building) {
      rows.append(element('dt', '3D height'), element('dd', (building.heightStatus === 'estimated' ? 'Approx. ' : '') + building.heightM + ' m'))
      rows.append(element('dt', 'Height source'), element('dd', building.heightEvidence))
    }
    rows.append(element('dt', 'Route endpoint'), element('dd', place?.restricted ? 'Restricted access' : place?.entranceId || category === 'gate' ? 'Mapped access point' : 'Nearby mapped path'))
    root.append(rows)
    const id = place?.id ?? building?.id
    if (id) root.append(anchor('View on OpenStreetMap', 'https://www.openstreetmap.org/' + id.split(':')[0]))
    const links = new Set([...(place?.sourceIds ?? []), ...(building?.appearanceSourceIds ?? [])])
    links.delete('osm')
    for (const key of links) {
      const s = sources.find(row => row.id === key)
      if (s) root.append(anchor(s.id === 'commons-dogra' ? 'Wikimedia visual reference' : s.id === 'iitd-lhc' ? 'IIT Delhi campus tour' : 'IIT Delhi reference', s.url))
    }
  }
  get<HTMLButtonElement>('share-place').disabled = !selected
}

function renderFilters() {
  const wrap = get('category-filters')
  const enabled = new Set(index.filter(item => !item.person).map(r => r.category))
  const all = (Object.keys(categories) as Category[]).filter(cat => enabled.has(cat))
  const featured: Category[] = ['academic', 'hostel', 'food', 'service', 'sports']
  const display = showCategories ? all : featured.filter(x => enabled.has(x))
  wrap.replaceChildren()
  const chip = (label: string, symbol: keyof typeof categories | 'grid' | 'down' | 'up', pressed: boolean, act: () => void, expanded = false) => {
    const button = element('button', undefined, 'chip')
    button.type = 'button'
    button.innerHTML = icon(symbol,15)
    button.append(document.createTextNode(label))
    button.setAttribute(expanded ? 'aria-expanded' : 'aria-pressed', String(pressed))
    button.addEventListener('click', act)
    wrap.append(button)
    return button
  }
  const change = (after: 'all' | Category) => {
    selectedAmenity = undefined
    if (after === 'all') selectedCategory.clear()
    else if (selectedCategory.has(after)) selectedCategory.delete(after)
    else selectedCategory.add(after)
    browseAll = false
    renderFilters()
    const active = Array.from(wrap.querySelectorAll('button')).find(b => b.dataset.category === after)
    active?.focus({ preventScroll: true })
    renderSearch()
    view?.setFilters(selectedCategory, selectedAmenity)
    updateUrl()
  }
  chip('All', 'grid', !selectedCategory.size, () => change('all')).dataset.category = 'all'
  for (const cat of display) chip(categories[cat], cat, selectedCategory.has(cat), () => change(cat)).dataset.category = cat
  if (featured.length < all.length) chip(showCategories ? 'Fewer' : 'More', showCategories ? 'up' : 'down', showCategories, () => {
    showCategories = !showCategories
    if (!showCategories) {
      for (const cat of selectedCategory) if (!featured.includes(cat)) selectedCategory.delete(cat)
      selectedAmenity = undefined
    }
    renderFilters()
    wrap.lastElementChild instanceof HTMLElement && wrap.lastElementChild.focus({ preventScroll: true })
    renderSearch()
    view?.setFilters(selectedCategory, selectedAmenity)
    updateUrl()
  }, true)
  const amenityRow = get('amenity-filters')
  const available = new Set(index.filter(r => !r.person && selectedCategory.has(r.category) && r.place.amenity)
    .map(r => r.place.amenity!))
  amenityRow.replaceChildren()
  for (const key of Object.keys(amenities) as Amenity[]) {
    if (!available.has(key)) continue
    const button = element('button', amenities[key], 'chip')
    button.type = 'button'
    button.dataset.amenity = key
    button.setAttribute('aria-pressed', String(key === selectedAmenity))
    button.addEventListener('click', () => {
      selectedAmenity = key === selectedAmenity ? undefined : key
      renderFilters()
      amenityRow.querySelector<HTMLElement>('[data-amenity="' + key + '"]')?.focus({preventScroll:true})
      renderSearch()
      view?.setFilters(selectedCategory, selectedAmenity)
      updateUrl()
    })
    amenityRow.append(button)
  }
  if (selectedAmenity && !available.has(selectedAmenity)) selectedAmenity = undefined
  show('amenity-filters', available.size > 0)
}

function renderSearch() {
  get('explore-panel').toggleAttribute('data-results-active', Boolean(searchBox.value.trim() || selectedCategory.size || browseAll))
  const query = searchBox.value
  const feature = !query.trim() && !selectedCategory.size && !browseAll
  const matches = feature ? index.filter(r => !r.person && r.place.featuredOrder)
    .sort((a, b) => a.place.featuredOrder! - b.place.featuredOrder!) :
    search(index, query, selectedCategory).filter(r => !selectedAmenity || (!r.person && r.place.amenity === selectedAmenity))
  const live = fix && fix.accuracy <= usableAccuracy && contains(campus.campusBoundary, fix.point)
  const origin = selectedCategory.size ? live ? fix!.point : browseOrigin?.point : undefined
  const distances = origin ? new Map(matches.map(item => [item.id, haversine(origin, item.place.point)])) : undefined
  if (distances && !query.trim()) matches.sort((a, b) => distances.get(a.id)! - distances.get(b.id)!)
  const visible = feature ? matches.slice(0, 4) : matches
  text('result-origin', origin ? 'Straight-line distances from ' + (live ? 'your location' : browseOrigin!.name) : '')
  show('result-origin', Boolean(origin))
  text('results-heading', feature ? 'Campus landmarks' : query.trim() ? 'Search results' : 'Places on campus')
  text('results-count', feature ? '' : matches.length + (matches.length === 1 ? ' match' : ' matches'))
  resultBox.replaceChildren()
  for (const result of visible) resultBox.append(placeRow(result, () => select(result), false, distances?.get(result.id)))
  if (!visible.length) resultBox.append(element('p', 'No matches. Try a shorter name or clear the filters.', 'empty-message'))
  show('more-wrap', feature)
}

function showEndpoints(side: Side) {
  if (!view) return
  const field = endpointInput[side]
  const list = endpointResults[side]
  const matches = search(index, field.value).slice(0, 6)
  list.replaceChildren()
  for (const item of matches) {
    const option = placeRow(item, () => {
      setEndpoint(side, selectionOf(item))
      if (side === 'start' && !end) endpointInput.end.focus()
      else field.blur()
    }, true)
    option.setAttribute('role', 'option')
    option.setAttribute('aria-selected', 'false')
    list.append(option)
  }
  if (!matches.length) list.append(element('p', 'No matches', 'empty-message'))
  list.hidden = false
  field.setAttribute('aria-expanded', 'true')
}

function reportRoute(focus = true) {
  if (!view) return
  stopPreview()
  route = undefined
  const out = get('route-output')
  out.replaceChildren()
  show('share-route-wrap', false)
  text('route-report', picking ? 'Select a point on the map for ' + (picking === 'start' ? 'the start.' : 'the destination.') : '')
  if (start && end) {
    const result = graph.route(start.endpoint, end.endpoint)
    if ('error' in result) text('route-report', result.error)
    else {
      route = result.route
      const summary = element('div', undefined, 'route-summary')
      summary.append(element('strong', timeLabel(route.seconds)), element('span', distanceLabel(route.length) + ' walk'))
      out.append(summary)
      if (route.approximate || route.stairs) out.append(element('p', [route.approximate ? 'The route uses a nearby mapped path where an entrance is missing.' : '', route.stairs ? 'Includes mapped steps.' : ''].filter(Boolean).join(' '), 'route-note'))
      if (route.length >= 2) {
        const btn = element('button', undefined, 'primary preview-button')
        btn.id = 'start-preview'
        btn.innerHTML = icon('play',17) + ' Preview route'
        btn.addEventListener('click', beginPreview)
        out.append(btn)
      }
      const steps = element('details', undefined, 'route-steps')
      const title = element('summary', 'Walking steps')
      steps.append(title)
      const ol = element('ol')
      for (const step of route.instructions) {
        const li = element('li', step.text)
        if (step.distance > .5) li.append(element('small', distanceLabel(step.distance)))
        ol.append(li)
      }
      steps.append(ol)
      out.append(steps)
      show('share-route-wrap', Boolean(start.shared && end.shared))
      if (focus && route.length > 0) view.showRoute(route.points)
      text('announcement', timeLabel(route.seconds) + ', ' + distanceLabel(route.length) + ' walking route.')
    }
  }
  syncOverlay()
}

function syncOverlay() {
  const shown = walk ? playRoute : route
  view?.setOverlay({ selected: mapBuilding ?? selected?.place.id, route:shown, fix, playing:Boolean(walk),
    endpointA: shown?.points[0], endpointB: shown?.points.at(-1), walker:lastPlayer })
}

function chooseOnMap(side: Side) {
  if (!view) return
  picking = picking === side ? undefined : side
  viewport.classList.toggle('picking', Boolean(picking))
  text('route-report', picking ? 'Select a point on the map for ' + (picking === 'start' ? 'the start.' : 'the destination.') : '')
  if (picking) {
    expand(false)
    emitNotice(picking === 'start' ? 'Tap the map to set the start. Press Esc to cancel.' : 'Tap the map to set the destination. Press Esc to cancel.')
  }
}

function mapPicked(point: Point, buildingId?: string) {
  const matched = buildingId && index.find(p => p.id === buildingId && !p.person)
  if (picking) {
    const side = picking
    const location = matched ? selectionOf(matched) : { endpoint: { type: 'point' as const, point }, label: 'Selected map point' }
    setEndpoint(side, location)
    emitNotice('')
    expand(true)
    return
  }
  if (preview || walk) return
  if (accuracy.inspecting) { accuracy.read(point,true); return }
  if (matched) select(matched, false)
  else if (buildingId) {
    selected = undefined
    mapBuilding = buildingId
    tabTo('explore', false)
    syncOverlay()
    updateUrl()
    expand(true)
  }
}

function openPlaceRoute() {
  if (!view) return
  const item = selected
  const building = campus.buildings.find(b => b.id === mapBuilding)
  if (!item && building) {
    const point = building.geometry.type === 'Polygon' ? building.geometry.coordinates[0][0] : building.geometry.coordinates[0][0][0]
    setEndpoint('end', { endpoint: { type: 'point', point }, label: building.name ?? 'Mapped building' }, false)
  } else if (item) setEndpoint('end', selectionOf(item), false)
  tabTo('routes')
  endpointInput.start.focus({ preventScroll: true })
}

function stopGPS(refresh = true) {
  stopWatch?.()
  stopWatch = undefined
  gpsForRoute = false
  show('gps-status', false)
  get('locate').setAttribute('aria-pressed','false')
  fix = undefined
  if (selectedCategory.size) renderSearch()
  if (start?.gps) {
    start = undefined
    endpointInput.start.value = ''
    if (refresh) reportRoute(false)
  }
  syncOverlay()
}

function startGPS(forRoute: boolean) {
  if (!view) return
  if (stopWatch && !forRoute) { stopGPS(); return }
  stopGPS()
  gpsForRoute = forRoute
  gpsWasCentered = false
  offRouteAt = rerouteAt = 0
  show('gps-status', true)
  get('locate').setAttribute('aria-pressed','true')
  stopWatch = trackLocation(navigator.geolocation, updateFix, message => {
    text('gps-message', message)
    fix = undefined
    if (start?.gps) {
      start = undefined
      endpointInput.start.value = ''
      reportRoute(false)
    }
    syncOverlay()
  })
}

function updateFix(next: Fix) {
  fix = next
  const inside = contains(campus.campusBoundary, next.point)
  const when = new Date(next.time).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  const accuracy = '±' + Math.round(next.accuracy) + ' m · ' + when
  if (!inside) text('gps-message', 'Outside the mapped campus · ' + accuracy)
  else if (next.accuracy > usableAccuracy) text('gps-message', 'Low location accuracy · ' + accuracy)
  else text('gps-message', 'Live location · ' + accuracy)
  if (inside && !gpsWasCentered && !gpsForRoute && next.accuracy <= usableAccuracy) {
    gpsWasCentered = true
    view?.focus(next.point, 500)
  }
  if (gpsForRoute && inside && next.accuracy <= usableAccuracy) {
    const entry: Selection = { endpoint: { type: 'point', point: next.point, maxGap: Math.max(27, next.accuracy + 14) }, label: 'My location', gps: true }
    if (!start?.gps) setEndpoint('start', entry, false)
    else if (route && !preview) {
      const project = projection(campus.origin)
      const p = project.toLocal(next.point)
      const lines = route.points.map(project.toLocal)
      const gap = Math.min(...lines.slice(1).map((point, i) => nearestOnSegment(p, lines[i], point).gap))
      if (gap > Math.max(33, next.accuracy * 1.6) && next.time > rerouteAt + 12000) {
        if (!offRouteAt) offRouteAt = next.time
        else if (next.time - offRouteAt > 3600) {
          rerouteAt = next.time
          offRouteAt = 0
          setEndpoint('start', entry, false)
          emitNotice('Route updated from your location.')
        }
      } else offRouteAt = 0
    }
  } else offRouteAt = 0
  if (tab === 'explore' && selectedCategory.size) renderSearch()
  syncOverlay()
}

function drawPreview() {
  if (!preview || !route || !view) return
  const frame = routePosition(route.points, preview.traveled, campus.origin)
  view.setWalker(frame.point)
  if (preview.firstPerson) {
    const current = preview.heading ?? frame.heading
    const difference = Math.atan2(Math.sin(frame.heading - current), Math.cos(frame.heading - current))
    preview.heading = current + difference * .18
    view.setEye(frame.point, preview.heading, -.11)
  }
  text('remaining', distanceLabel(Math.max(0, route.length - preview.traveled)) + ' remaining')
}
function beginPreview() {
  if (!view || !route || route.length < 2) return
  exitWalk()
  preview = { traveled: 0, running: !reduceMotion.matches, previous: 0, firstPerson: view.currentMode === '3d' && !reduceMotion.matches }
  viewport.classList.add('immersive')
  show('preview-bar', true)
  updatePreviewControls()
  drawPreview()
  if (preview.running) scheduleMotion()
}
function stopPreview(focus = false) {
  if (!preview) return
  preview = undefined
  view?.exitEye()
  view?.setWalker()
  show('preview-bar', false)
  viewport.classList.remove('immersive')
  if (focus) get('start-preview')?.focus({ preventScroll: true })
}
function updatePreviewControls() {
  if (!preview) return
  const btn = get('pause-preview')
  const label = preview.running ? 'Pause preview' : 'Play preview'
  btn.innerHTML = icon(preview.running ? 'pause' : 'play')
  btn.setAttribute('aria-label', label)
  btn.title = label
  text('preview-title', 'Route preview' + (preview.running ? '' : preview.traveled >= (route?.length ?? 0) ? ' complete' : ' paused'))
}

function applyPlaySettings() {
  if (!walk) return
  walk.appearance(Number(playAvatar.value))
  walk.sensitivity = Number(playSensitivity.value)
  walk.invert = playInvert.checked
  walk.wildlife = playWildlife.checked
  walk.naturalMotion = playNaturalMotion.checked
  if (walk.activities) walk.activities.crowds = playCrowds.checked
  text('play-keys',playLayout.value.toUpperCase().split('').join(' '))
  store('play-settings', JSON.stringify({avatar:playAvatar.value,layout:playLayout.value,sensitivity:playSensitivity.value,invert:playInvert.checked,crowds:playCrowds.checked,wildlife:playWildlife.checked,naturalMotion:playNaturalMotion.checked}))
}

function savedPlay() {
  try {
    const value = JSON.parse(restore('play-v1') || 'null')
    if (value?.dataset === campus.osmTimestamp && Array.isArray(value.point) && value.point.length === 2 &&
      value.point.every(Number.isFinite) && Number.isFinite(value.heading) && typeof value.area === 'string' &&
      (value.spawn === undefined || typeof value.spawn === 'string')) return value as {point:Point;heading:number;area:string;spawn?:string}
  } catch { /* Ignore invalid local saves. */ }
}
function savePlay() {
  if (!walk?.motor || !walk.world.valid(walk.motor.point)) return
  store('play-v1',JSON.stringify({ dataset:campus.osmTimestamp, point:walk.motor.point, heading:walk.heading, area:playLocation, spawn:lastSpawn }))
}

function beginWalk(restart = false, chosen = '') {
  if (!view?.has3D || walk) return
  stopPreview()
  const play = view.playSession()!
  play.populate(campus,graph)
  for (const [id,item] of play.activities!.spawns) {
    if ([...playSpawn.options].some(o=>o.value===id)) continue
    const option = document.createElement('option')
    option.value = id
    option.textContent = item.label
    playSpawn.append(option)
  }
  playMap ??= new PlayMinimap(get<HTMLCanvasElement>('play-minimap'),campus)
  const mainBuilding = campus.buildings.find(b => b.appearance === 'main')
  const home = campus.places.find(p => p.buildingId === mainBuilding?.id)
  const gate = campus.places.find(p => p.category === 'gate' && !p.restricted)
  const anchor = selected?.place
  const saved = savedPlay()
  const available = anchor ?? home
  let spawned = false
  if (!restart && !visualPreset) {
    if (play.motor && play.world.valid(play.motor.point)) spawned = true
    else if (saved && play.world.valid(saved.point) && play.spawn(saved.point,saved.heading%(2*Math.PI),true)) {
      playLocation = saved.area
      lastSpawn = saved.spawn
      spawned = true
    }
  }
  if (!spawned && chosen) {
    const spot = play.activities?.spawns.get(chosen)
    if (spot && play.spawn(spot.point,spot.heading,chosen==='soccer')) {
      playLocation = spot.label
      lastSpawn = undefined
      spawned = true
    }
  }
  if (!spawned) {
    for (const place of [available,home,gate]) {
      if (!place) continue
      if (place.restricted) continue
      const outdoor = !place.buildingId && play.world.valid(play.project.toLocal(place.point),.45)
      const point = outdoor ? place.point : graph.walkStart({type:'place',place})
      if (!point || !play.spawn(play.project.toLocal(point),graph.streetHeading(point,place.point))) continue
      playLocation = 'Near ' + place.name
      lastSpawn = anchor?.id
      spawned = true
      break
    }
  }
  if (!spawned) { emitNotice('No safe outdoor spawn is available nearby.'); return }
  if (view.currentMode === '2d') view.setMode('3d')
  walk = play
  walk.clear()
  syncPlayInput()
  walk.report = updatePlayHud
  playDestination = end?.endpoint ?? (anchor && anchor.id !== lastSpawn ? {type:'place',place:anchor} : undefined)
  playRoute = undefined
  routeError = ''
  nextCheck = 0
  arrived = false
  updatePlayGuide()
  if (!playDestination) syncOverlay()
  applyPlaySettings()
  view.enterPlay()
  picking = undefined
  viewport.classList.remove('picking')
  viewport.classList.add('immersive')
  text('play-area',playLocation)
  show('play-feedback',false)
  show('play-interact',false)
  show('walk-bar',true)
  updatePlayCamera()
  syncViewButtons()
  updateUrl()
  viewport.focus({preventScroll:true})
  if (!visualPreset && !restore('play-tutorial')) {
    store('play-tutorial','1')
    pausePlay()
  }
}
function clearPlayInput() {
  movement.clear()
  touch = [0,0]
  if (touchPointer !== undefined && get('play-stick').hasPointerCapture(touchPointer)) get('play-stick').releasePointerCapture(touchPointer)
  touchPointer = undefined
  view?.releasePlayPointer()
  get('play-stick').style.removeProperty('--stick-x')
  get('play-stick').style.removeProperty('--stick-y')
  walk?.clear()
}
function exitWalk() {
  if (!walk) return
  const point = walk.motor && walk.project.toGeo(walk.motor.point)
  savePlay()
  clearPlayInput()
  if (playDialog.open) playDialog.close()
  walk.activities?.cancel()
  walk.paused = false
  walk.report = undefined
  walk = undefined
  playRoute = undefined
  syncOverlay()
  view?.exitEye()
  show('walk-bar', false)
  viewport.classList.remove('immersive')
  delete viewport.dataset.player
  if (point) accuracy.street([0,0],false)
  if (point) {
    lastPlayer = point
    view?.setWalker(point)
    if (view?.has3D) view.focus(point,210,false)
  }
  if (view?.has3D) get('walk').focus({ preventScroll:true })
}
function playFeedback(message: string) {
  if (!message) return
  clearTimeout(playNotice)
  text('play-feedback',message)
  show('play-feedback',true)
  playNotice = setTimeout(()=>show('play-feedback',false),3800)
}
function updatePlayGuide() {
  if (!walk?.motor || !playDestination) return
  const from = walk.project.toGeo(walk.motor.point)
  const result = graph.route({type:'point',point:from,maxGap:32},playDestination)
  playRoute = 'route' in result ? result.route : undefined
  routeError = 'error' in result ? result.error : ''
  syncOverlay()
}
function updatePlayHud(now: number) {
  if (!walk?.motor) return
  const player = walk.motor.point
  const a = walk.atmosphere
  const atmosphere = String(Math.floor(a.hour)).padStart(2,'0') + ':' + String(Math.floor(a.hour%1*60+.001)).padStart(2,'0') + ' Delhi · ' + (a.rain ? 'Simulated rain' : a.night ? 'Night' : 'Daylight')
  if (get('play-weather').textContent !== atmosphere) text('play-weather',atmosphere)
  const interact = walk.activities?.target()
  if (get('play-interact').textContent !== interact?.label) text('play-interact',interact?.label ?? '')
  show('play-interact',Boolean(interact))
  if (walk.activities?.scoreMessage) {
    playFeedback(walk.activities.scoreMessage)
    walk.activities.scoreMessage = ''
  }
  if (walk.activities?.destination) {
    playDestination = {type:'place',place:walk.activities.destination}
    walk.activities.destination = undefined
    arrived = false
    updatePlayGuide()
  }
  let message = routeError
  if (playRoute) {
    const local = playRoute.points.map(walk.project.toLocal)
    const end = local.at(-1)!
    const remainingGap = Math.hypot(player[0]-end[0],player[1]-end[1])
    const name = playDestination?.type === 'place' ? playDestination.place.name : 'Destination'
    if (remainingGap < 5) {
      message = 'Arrived · '+name
      if (!arrived) playFeedback(message)
      arrived = true
    } else {
      let gap = Infinity, length = 0, traveled = 0
      for (let i=1;i<local.length;i++) {
        const seg = nearestOnSegment(player,local[i-1],local[i])
        const meters = Math.hypot(local[i][0]-local[i-1][0],local[i][1]-local[i-1][1])
        if (seg.gap < gap) { gap = seg.gap; traveled = length + seg.t*meters }
        length += meters
      }
      message = name+' · '+distanceLabel(Math.max(remainingGap,length-traveled))
      if (gap > 9 && now > nextCheck) { nextCheck = now+2300; updatePlayGuide() }
    }
  } else if (playDestination && now > nextCheck) { nextCheck = now+3000; updatePlayGuide() }
  if (walk.world.atWorldEdge(player)) message = 'Edge of modeled terrain' 
  if (get('play-guide').textContent !== message) text('play-guide',message)
  playMap?.draw(player,walk.heading,playRoute,fix?.point)
  accuracy.street(player,true)
  if (playDebug) viewport.dataset.player = JSON.stringify({
    x:player[0],z:player[1],y:walk.motor.y,speed:walk.motor.speed,grounded:walk.motor.grounded,
    desired:walk.motor.desired, blocked:walk.motor.blocked, ground:walk.world.ground(player), mode:'walking',
    first:walk.first, heading:walk.heading, camera:walk.cameraDistance, seated:Boolean(walk.activities?.seated),
    ...walk.activities?.debug(),
  })
}
function pausePlay() {
  if (!walk || playDialog.open) return
  clearPlayInput()
  walk.paused = true
  view?.invalidate()
  playDialog.showModal()
}
function updatePlayCamera() {
  if (!walk) return
  const button = get('play-camera')
  button.textContent = walk.first ? 'Third person' : 'First person'
  button.setAttribute('aria-pressed',String(walk.first))
}
function togglePlayCamera() {
  if (!walk) return
  walk.first = !walk.first
  walk.recenter()
  updatePlayCamera()
}
function syncPlayInput() {
  if (!walk) return
  walk.stick = [touch[0]+Number(movement.has('right'))-Number(movement.has('left')),
    touch[1]+Number(movement.has('forward'))-Number(movement.has('back'))]
  walk.speed = movement.has('sprint') ? 5.45 : movement.has('jog') || jog ? 3.4 : 1.8
}

function scheduleMotion() {
  if (motionFrame) return
  motionFrame = requestAnimationFrame(now => {
    motionFrame = 0
    if (preview?.running && route) {
      const speed = Number(get<HTMLSelectElement>('preview-speed').value) * walkingSpeed
      preview.traveled = Math.min(route.length, preview.traveled + (preview.previous ? Math.min((now - preview.previous) / 1000, .075) * speed : 0))
      preview.previous = now
      drawPreview()
      if (preview.traveled >= route.length) {
        preview.running = false
        updatePreviewControls()
      }
    }
    if (preview?.running) scheduleMotion()
  })
}

function configureDataDialog() {
  const root = get('data-content')
  root.replaceChildren()
  if (terrain) {
    const info = terrain.data.source
    root.append(element('p', `Ground elevation · ${info.product} · ${info.nativeMeters.join(' × ')} m native spacing · ${info.verticalDatum}. Modeled ground, rounded to metres in the inspector.`))
    root.append(element('p', `Acquired ${info.accessed} · Campus estimate ${info.estimatedCampusRange.map(Math.round).join('–')} m · ${info.uncertainty}`),
      element('p',info.notice),anchor('Terrain data license',info.license),document.createTextNode(' · '),anchor('Terrain publication',info.citationUrl))
  } else root.append(element('p','Terrain data unavailable. Local zero plane is shown. Absolute ground elevation is unavailable.'))
  if (landscape.length) root.append(element('p',landscape.length + ' OpenStreetMap landscape records. Object dimensions and individual trees inferred from mapped rows are approximate.'))
  if (view) root.append(element('p',view.accuracyInventory()))
  const date = new Intl.DateTimeFormat('en-GB', { dateStyle:'long', timeZone:'Asia/Kolkata' }).format(new Date(campus.osmTimestamp))
  root.append(element('p','OpenStreetMap snapshot from ' + date + '. Walking routes and locations reflect the mapped data. Campus access can change. In 2D accuracy views, purple lines show the plan of paths with unverified vertical grade. The swimming pool is shown by its mapped footprint. Facade details, rooftop equipment, planting, lane and court markings, and streetlights are illustrative.'),
    element('p', campus.buildings.length + ' buildings · ' + campus.places.length + ' named places' +
      (coverage ? ' · ' + coverage.routableKm + ' km of mapped walkable paths' : '') + '.'))
  if (coverage) {
    const gaps = coverage.landmarks.filter(p => p.status === 'unresolved').map(p => p.name)
    if (gaps.length) root.append(element('p', 'Unresolved locations include ' + gaps.join(', ') + '.'))
  }
  const links = element('div', undefined, 'data-links')
  links.append(anchor('OpenStreetMap attribution and ODbL', 'https://www.openstreetmap.org/copyright'),
    anchor('IIT Delhi campus reference', campus.boundaryReview.source))
  for (const [name, file] of [['Download map database','campus.json'],['Data sources and timestamps','sources.json'],['Coverage report','coverage.json'],['Terrain grid and source manifest','terrain.json'],['OSM landscape provenance','landscape.json']]) {
    const link = element('a', name)
    link.href = dataRoot + file
    link.target = '_blank'
    link.rel = 'noopener'
    links.append(link)
  }
  root.append(links)
}

function stateFromUrl(first = false) {
  const state = readState(new URL(location.href), index)
  if (!first) stopGPS(false)
  selectedCategory = state.filters
  selectedAmenity = state.amenity
  if (selectedCategory.size) showCategories = true
  renderFilters()
  view?.setFilters(selectedCategory, selectedAmenity)
  renderSearch()
  setMapMode(state.mode, false)
  tab = state.tab
  const byId = (id?: string) => index.find(p => p.id === id)
  selected = byId(state.place)
  if (selected) browseOrigin = selected.place
  mapBuilding = selected?.place.buildingId ?? undefined
  const a = byId(state.start), b = byId(state.end)
  start = a && selectionOf(a)
  end = b && selectionOf(b)
  endpointInput.start.value = start?.label ?? ''
  endpointInput.end.value = end?.label ?? ''
  renderPanels()
  reportRoute(tab === 'routes')
  if (selected && tab === 'explore') view?.focus(selected.place.point, 460, false)
  if (!selected && !route) {
    const academic = first && state.mode === '3d' && !state.filters.size && tab === 'explore'
      ? byId('way/44408525') : undefined
    if (academic) view?.focus(academic.place.point, matchMedia('(max-width: 820px), (pointer: coarse) and (max-height: 500px)').matches ? 930 : 1120, false)
    else view?.overview()
  }
}

function applyVisualPreset() {
  if (!visualPreset || !view) return
  const preset = visualPreset
  document.documentElement.toggleAttribute('data-visual-clean',preset.clean)
  viewport.dataset.visualPreset = preset.name
  themeInput.value='custom'
  timeInput.value=String(preset.clock)
  weatherInput.value='clear'
  qualityInput.value='high'
  seasonInput.value='summer'
  motionInput.checked=false
  applySettings()
  setMapMode(preset.mode ?? '3d', false)
  if (preset.fit) view.overview(false)
  const place = preset.place && index.find(item=>item.id===preset.place)
  if (place) {
    if (preset.showCard || preset.walk) selectPlace(place.place)
    if (preset.span) view.focus(place.place.point,preset.span,false)
    if (preset.walk) beginWalk()
  }
  if (route) reportRoute(tab === 'routes')
}
async function readLocal(file: string, signal: AbortSignal) {
  const response = await fetch(dataRoot + file, { signal })
  if (!response.ok) throw new Error('Cannot read ' + file + ' (HTTP ' + response.status + ')')
  return response.json() as Promise<unknown>
}

async function load() {
  loadAbort?.abort()
  loadAbort = new AbortController()
  const signal = loadAbort.signal
  const current = AbortSignal.any([signal, AbortSignal.timeout(12000)])
  show('load-layer', true)
  show('spinner', true)
  show('retry', false)
  text('load-title', 'Loading campus map')
  text('load-message', 'Reading the public map snapshot.')
  try {
    const [data, manifest, report, terrainResult, landscapeResult] = await Promise.allSettled(['campus.json','sources.json','coverage.json','terrain.json','landscape.json'].map(file => readLocal(file, current)))
    if (signal.aborted) return
    if (data.status !== 'fulfilled') throw data.reason
    campus = validateCampus(data.value)
    terrain = undefined
    if (terrainResult.status === 'fulfilled') {
      try { terrain = loadHeightfield(terrainResult.value,campus) } catch { /* The atlas has an explicit flat fallback. */ }
    }
    landscape = []
    if (landscapeResult.status === 'fulfilled') {
      try { landscape = loadLandscape(landscapeResult.value,campus) } catch { /* Invalid optional layer is excluded. */ }
    }
    if (manifest.status === 'fulfilled') {
      try { sources = validateSources(manifest.value, campus) } catch { sources = [] }
    }
    if (report.status === 'fulfilled') {
      const value = report.value as Partial<Coverage> | null
      if (value && typeof value.routableKm === 'number' && Array.isArray(value.landmarks) && value.landmarks.every(p =>
        p && typeof p.status === 'string' && typeof p.name === 'string')) coverage = value as Coverage
    }
    view?.destroy()
    playMap = undefined
    graph = new WalkingGraph(campus)
    index = indexCampus(campus)
    view = new CampusView(viewport, campus, { pick: mapPicked, select: place => {
      if (picking) {
        const result = index.find(i => i.id === place.id)
        if (result) { setEndpoint(picking, selectionOf(result)); expand(true); emitNotice('') }
      } else if (accuracy.inspecting) accuracy.read(place.point,true)
      else selectPlace(place)
    }, walkSelect: place => {
      if (!walk) return
      playDestination = {type:'place',place}
      arrived = false
      nextCheck = 0
      updatePlayGuide()
    }, fallback: () => {
      stopPreview()
      exitWalk()
      syncViewButtons()
      emitNotice('3D rendering was interrupted. The 2D map is available.', 0)
    }, look: (dx, dy) => walk?.look(dx,dy), motion: () => {} }, terrain, landscape)
    accuracy.load(view,campus,terrain)
    applySettings()
    stateFromUrl(true)
    applyVisualPreset()
    syncViewButtons()
    configureDataDialog()
    text('dataset-totals', campus.places.length + ' mapped places')
    show('load-layer', false)
    if (!view.has3D) emitNotice('3D rendering is unavailable. The 2D map is ready.')
    if (import.meta.env.PROD) registerOffline()
  } catch (error) {
    if (signal.aborted) return
    show('spinner', false)
    show('retry', true)
    text('load-title', 'Campus map unavailable')
    text('load-message', error instanceof Error && error.message.includes('empty')
      ? 'The campus snapshot has no usable map data.' : 'The campus snapshot could not be read. Check your connection and try again.')
    console.warn('Campus load:', error)
  }
}

function registerOffline() {
  if (!('serviceWorker' in navigator)) return
  const url = new URL(import.meta.env.BASE_URL + 'offline.js', document.baseURI)
  void navigator.serviceWorker.register(url).catch(() => {})
}

on('retry', () => void load())
on('home', () => {
  if (!view) return
  stopPreview()
  exitWalk()
  selected = undefined
  mapBuilding = undefined
  tabTo('explore', false)
  view.overview(true)
  syncOverlay()
  updateUrl()
})
on('explore-tab', () => { if (view) { tabTo('explore'); expand(true) } })
on('routes-tab', () => { if (view) { tabTo('routes'); expand(true); reportRoute(false) } })
on('back-details', closeDetail)
on('close-details', closeDetail)
on('place-directions', openPlaceRoute)
on('share-place', () => void copyLink())
on('share-route', () => void copyLink())
on('all-places', () => { browseAll = true; renderSearch(); searchBox.focus() })
on('map-3d', () => setMapMode('3d'))
on('map-2d', () => setMapMode('2d'))
on('zoom-in', () => view?.zoom(.72))
on('zoom-out', () => view?.zoom(1.38))
on('reset-north', () => view?.resetNorth())
on('fit', () => { stopPreview(); exitWalk(); view?.overview(true) })
on('locate', () => startGPS(false))
on('stop-gps', () => stopGPS())
on('gps-start', () => startGPS(true))
on('pick-start', () => chooseOnMap('start'))
on('pick-end', () => chooseOnMap('end'))
on('swap-route', () => {
  if (!view) return
  if (!start && !end) {
    text('route-report', 'Choose a start or destination first.')
    return
  }
  if (start?.gps) {
    const former = { ...start, label: 'Selected map point', gps: false }
    stopGPS(false)
    start = former
  }
  ;[start, end] = [end, start]
  endpointInput.start.value = start?.label ?? ''
  endpointInput.end.value = end?.label ?? ''
  reportRoute()
  updateUrl()
})
on('clear-route', () => {
  stopGPS(false)
  setEndpoint('start', undefined, false)
  setEndpoint('end', undefined)
  view?.overview(true)
})
on('walk', () => beginWalk())
on('play-camera',togglePlayCamera)
viewport.addEventListener('wheel',e => {
  if (!walk || walk.paused || walk.first || e.ctrlKey) return
  e.preventDefault()
  walk.zoom = Math.max(2.2,Math.min(8,walk.zoom+e.deltaY*.005))
},{passive:false})
on('play-pause',pausePlay)
on('play-defaults',() => {
  playAvatar.value = '0'
  playLayout.value = 'wasd'
  playSensitivity.value = '1'
  playInvert.checked = false
  playCrowds.checked = true
  playWildlife.checked = true
  playNaturalMotion.checked = !reduceMotion.matches
  applyPlaySettings()
})
on('play-jump',() => walk?.jump())
on('play-run',() => {
  jog = !jog
  get('play-run').setAttribute('aria-pressed',String(jog))
  syncPlayInput()
})
on('play-reset',() => {
  if (!walk || !confirm('Move the simulated player to this outdoor spawn?')) return
  const spot = playSpawn.value
  exitWalk()
  beginWalk(true,spot)
})
function doPlayInteraction() {
  if (!walk || walk.paused) return
  playFeedback(walk.activities?.interact() ?? '')
}
on('play-interact',doPlayInteraction)
on('play-environment',() => {
  playDialog.close()
  settingsDialog.showModal()
})
settingsDialog.addEventListener('close',() => {
  if (walk) pausePlay()
})
playDialog.addEventListener('close',() => {
  if (!walk || settingsDialog.open) return
  walk.paused = false
  view?.invalidate()
  viewport.focus({preventScroll:true})
})
try {
  const settings = JSON.parse(restore('play-settings') || 'null')
  if (settings?.layout === 'zqsd') playLayout.value = 'zqsd'
  if (['0','1','2'].includes(settings?.avatar)) playAvatar.value = settings.avatar
  if (Number(settings?.sensitivity) >= .5 && Number(settings?.sensitivity) <= 2) playSensitivity.value = settings.sensitivity
  playInvert.checked = settings?.invert === true
  playCrowds.checked = settings?.crowds !== false
  playWildlife.checked = settings?.wildlife !== false
  playNaturalMotion.checked = settings?.naturalMotion ?? !reduceMotion.matches
} catch { /* Ignore invalid local settings. */ }
for (const control of [playAvatar,playLayout,playSensitivity,playInvert,playCrowds,playWildlife,playNaturalMotion]) control.addEventListener('input',applyPlaySettings)
on('exit-walk', exitWalk)
on('stop-preview', () => stopPreview(true))
on('pause-preview', () => {
  if (!preview || !route) return
  if (!preview.running && preview.traveled >= route.length) preview.traveled = 0
  preview.running = !preview.running
  preview.previous = 0
  updatePreviewControls()
  if (preview.running) scheduleMotion()
})
on('restart-preview', () => {
  if (!preview) return
  preview.traveled = preview.previous = 0
  preview.heading = undefined
  drawPreview()
  updatePreviewControls()
})

searchBox.addEventListener('input', () => { expand(true); renderSearch() })
searchBox.addEventListener('focus', () => expand(true))
keyboardResults(searchBox, resultBox, item => item.click())
for (const side of ['start', 'end'] as const) {
  const input = endpointInput[side]
  const list = endpointResults[side]
  const hide = () => { list.hidden = true; input.setAttribute('aria-expanded', 'false') }
  input.setAttribute('role','combobox')
  input.setAttribute('aria-autocomplete','list')
  input.setAttribute('aria-expanded','false')
  input.setAttribute('aria-controls',list.id)
  list.setAttribute('role','listbox')
  list.setAttribute('aria-label', side === 'start' ? 'Starting places' : 'Destinations')
  input.addEventListener('input', () => {
    if (routeEndpoint(side)) {
      const value = input.value
      setEndpoint(side, undefined)
      input.value = value
    }
    showEndpoints(side)
  })
  input.addEventListener('focus', () => { if (!routeEndpoint(side)) showEndpoints(side) })
  input.addEventListener('keydown', e => { if (e.key === 'Escape' && !list.hidden) { hide(); e.stopPropagation() } })
  list.addEventListener('mousedown', e => e.preventDefault())
  input.closest('.route-field')?.addEventListener('focusout', e => {
    if (!(e.currentTarget as HTMLElement).contains((e as FocusEvent).relatedTarget as Node | null)) hide()
  })
  keyboardResults(input, list, item => item.click())
}

const moveKeys: Record<string, string> = { w: 'forward', ArrowUp: 'forward', a: 'left', ArrowLeft: 'left', s: 'back', ArrowDown: 'back', d: 'right', ArrowRight: 'right' }
const stickNode = get('play-stick')
let touchPointer: number | undefined
function moveStick(e: PointerEvent) {
  if (e.pointerId !== touchPointer) return
  const rect = stickNode.getBoundingClientRect()
  const x = (e.clientX-rect.left-rect.width/2)/(rect.width*.36)
  const y = (e.clientY-rect.top-rect.height/2)/(rect.height*.36)
  const magnitude = Math.hypot(x,y)
  touch = magnitude < .16 ? [0,0] : [x/Math.max(1,magnitude),-y/Math.max(1,magnitude)]
  stickNode.style.setProperty('--stick-x',touch[0]*31+'px')
  stickNode.style.setProperty('--stick-y',-touch[1]*31+'px')
  syncPlayInput()
}
stickNode.addEventListener('pointerdown',e => {
  if (touchPointer !== undefined || !walk || walk.paused) return
  touchPointer = e.pointerId
  stickNode.setPointerCapture(e.pointerId)
  moveStick(e)
})
stickNode.addEventListener('pointermove',moveStick)
for (const type of ['pointerup','pointercancel','lostpointercapture']) stickNode.addEventListener(type,event => {
  if ((event as PointerEvent).pointerId !== touchPointer) return
  touchPointer = undefined
  touch = [0,0]
  stickNode.style.removeProperty('--stick-x')
  stickNode.style.removeProperty('--stick-y')
  syncPlayInput()
})
const playKey = (key: string) => {
  const lower = key.toLowerCase()
  if (playLayout.value === 'zqsd') {
    if (lower === 'w' || lower === 'a') return undefined
    if (lower === 'z') return 'forward'
    if (lower === 'q') return 'left'
  }
  return moveKeys[key] ?? moveKeys[lower] ?? ({Shift:'sprint',j:'jog'} as Record<string,string>)[key === 'Shift' ? key : lower]
}
document.addEventListener('keydown', e => {
  const editing = e.target instanceof HTMLElement && Boolean(e.target.closest('input,select,textarea,[contenteditable="true"]'))
  if (document.querySelector('dialog[open]')) return
  if (e.key === 'Escape') {
    if (preview) stopPreview(true)
    else if (walk) exitWalk()
    else if (accuracy.escape()) return
    else if (picking) { picking = undefined; viewport.classList.remove('picking'); text('route-report',''); emitNotice('') }
    else if (tab === 'explore' && (selected || mapBuilding)) closeDetail()
    return
  }
  if (editing || !view) return
  if (walk && !e.metaKey && !e.altKey && !e.ctrlKey) {
    const motion = playKey(e.key)
    const key = e.key.toLowerCase()
    if (!motion && ![' ','v','r','m','e','p'].includes(key)) return
    if (key === ' ' && e.target instanceof HTMLButtonElement) return
    e.preventDefault()
    if (motion) { movement.add(motion); syncPlayInput(); return }
    if (e.repeat) return
    if (key === ' ') walk.jump()
    if (key === 'v') togglePlayCamera()
    if (key === 'r') walk.recenter()
    if (key === 'm') exitWalk()
    if (key === 'p') pausePlay()
    if (key === 'e') doPlayInteraction()
    return
  }
  if (e.key === '/' && !preview && !walk) {
    e.preventDefault()
    selected = undefined
    mapBuilding = undefined
    tabTo('explore')
    syncOverlay()
    searchBox.focus()
  } else if (e.key === '+' || e.key === '=') view.zoom(.72)
  else if (e.key === '-') view.zoom(1.38)
  else if (e.target === viewport && moveKeys[e.key] && !preview) {
    e.preventDefault()
    view.pan(e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0, e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0)
  }
})
viewport.tabIndex = 0
window.addEventListener('keyup',e => {
  const motion = playKey(e.key)
  if (motion) movement.delete(motion)
  syncPlayInput()
})
window.addEventListener('blur',clearPlayInput)
document.addEventListener('visibilitychange',() => {
  if (document.hidden) { savePlay(); clearPlayInput() }
  else if (walk) view?.invalidate()
})
window.addEventListener('popstate', () => { if (view) stateFromUrl() })
window.addEventListener('pagehide', event => {
  savePlay()
  stopGPS(false)
  if (event.persisted) return
  view?.destroy()
  cancelAnimationFrame(motionFrame)
  loadAbort?.abort()
})
void load()
