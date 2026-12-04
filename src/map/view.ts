import type { ReviewLayers } from '../terrain/review.ts'
import type { Feature } from '../terrain/landscape.ts'
import type { Heightfield } from '../terrain/heightfield.ts'
import type { Environment } from './types.ts'
import { categories, categoryColors, polygons, type Amenity, type Campus, type Category, type Place, type Point } from '../data.ts'
import { bounds, projection } from '../geo.ts'
import { FlatSurface } from './flat.ts'
import { SpatialSurface } from './spatial.ts'
import type { MapMode, Overlay, Quality, ScreenPoint, Surface, Theme } from './types.ts'

interface ViewEvents {
  pick: (point: Point, building?: string) => void
  select: (place: Place) => void
  fallback: () => void
  look: (dx: number, dy: number) => void
  motion: () => void
  walkSelect: (place: Place) => void
}

interface StreetMarker { element: HTMLElement; point: Point; width: number; building?: string; priority: number }
interface Marker { element: HTMLElement; text?: HTMLElement; point: Point; height?: number; width: number }
const cleanMin = (amount: number) => {
  const power = 10 ** Math.floor(Math.log10(amount))
  return [5, 2, 1].find(step => step * power <= amount)! * power
}
export const delhiHour = (at = new Date()) => {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(at)
  return Number(parts.find(p => p.type === 'hour')?.value) + Number(parts.find(p => p.type === 'minute')?.value) / 60
}

export class CampusView {
  private flat: FlatSurface
  private spatial?: SpatialSurface
  private surface: Surface
  private width = 1
  private height = 1
  private project: ReturnType<typeof projection>
  private places: Map<string, Place>
  private buildingHeights: Map<string, number>
  private markers = new Map<string, Marker>()
  private start = document.createElement('span')
  private end = document.createElement('span')
  private gps = document.createElement('span')
  private walker = document.createElement('span')
  private streetMarkers: StreetMarker[] = []
  private streetFrame = 0
  private roadLabels: { point: Point; label: HTMLElement; width: number }[] = []
  private mark: Point[] = []
  private marks: HTMLElement[] = []
  private markLines: HTMLElement[] = []
  private markersLayer: HTMLElement
  private viewport: HTMLElement
  private scale: HTMLElement
  private compass: HTMLElement
  private observer: ResizeObserver
  private job = 0
  private state: Overlay = {}
  private filters: ReadonlySet<Category> = new Set()
  private amenity?: Amenity
  private eye = false
  private mode: MapMode = '3d'
  private theme: Theme = 'day'
  private environment: Environment = {hour:15, weather:'clear', season:'summer', motion:true}
  private quality: Quality = 'standard'
  private themeTimer: ReturnType<typeof setInterval>
  private flatCanvas: HTMLCanvasElement
  private spatialCanvas: HTMLCanvasElement
  private data: Campus

  constructor(viewport: HTMLElement, data: Campus, events: ViewEvents, terrain?: Heightfield, landscape: Feature[] = []) {
    this.data = data
    this.viewport = viewport
    this.project = projection(data.origin)
    this.places = new Map(data.places.map(p => [p.id, p]))
    this.buildingHeights = new Map(data.buildings.map(b => [b.id, b.heightM]))
    this.flatCanvas = viewport.querySelector<HTMLCanvasElement>('#flat-map')!
    this.spatialCanvas = viewport.querySelector<HTMLCanvasElement>('#spatial-map')!
    this.markersLayer = viewport.querySelector<HTMLElement>('#map-labels')!
    this.scale = viewport.querySelector<HTMLElement>('#map-scale')!
    this.compass = viewport.querySelector<HTMLElement>('#compass-needle')!
    const options = {
      ...events, draw: () => this.requestDraw(),
      lost: () => {
        const prior = this.surface.center()
        this.spatial?.destroy()
        this.spatial = undefined
        this.surface = this.flat
        this.mode = '2d'
        this.eye = false
        delete this.viewport.dataset.camera
        this.toggleCanvases()
        this.flat.focus(prior.center, prior.metersPerPixel * this.width)
        this.flat.overlay(this.state)
        events.fallback()
      },
    }
    this.flat = new FlatSurface(this.flatCanvas, data, options)
    try { this.spatial = new SpatialSurface(this.spatialCanvas, data, options, terrain, landscape) } catch { this.mode = '2d' }
    this.surface = this.spatial ?? this.flat
    this.toggleCanvases()
    const namedRoads = new Map<string,{point:Point; length:number}>()
    for (const path of data.paths) {
      if (!path.name || !['primary','secondary','tertiary','residential','service','living_street'].includes(path.highway)) continue
      for (let i=1;i<path.points.length;i++) {
        const [a,b] = [path.points[i-1],path.points[i]]
        const start = this.project.toLocal(a), end = this.project.toLocal(b)
        const length = Math.hypot(end[0]-start[0],end[1]-start[1])
        if (length < 20 || length <= (namedRoads.get(path.name)?.length ?? 0)) continue
        namedRoads.set(path.name,{length,point:[(a[0]+b[0])/2,(a[1]+b[1])/2]})
      }
    }
    for (const [name,{point}] of namedRoads) {
      const label = document.createElement('span')
      label.className = 'map-road-label'
      label.textContent = name
      label.hidden = true
      this.markersLayer.append(label)
      this.roadLabels.push({point,label,width:Math.min(180,name.length*6+18)})
    }
    const order = [...data.places].sort((a, b) => Number(b.featured) - Number(a.featured) || a.name.localeCompare(b.name))
    for (const place of order) {
      const marker = document.createElement('button')
      marker.type = 'button'
      marker.className = 'map-label'
      marker.setAttribute('aria-label', place.name + ', ' + categories[place.category])
      marker.style.setProperty('--pin', categoryColors[place.category])
      const pin = document.createElement('span')
      pin.className = 'map-pin'
      const text = document.createElement('span')
      text.className = 'map-label-text'
      text.textContent = place.name
      marker.append(pin, text)
      marker.addEventListener('click', e => { e.stopPropagation(); events.select(place) })
      marker.hidden = true
      this.markersLayer.append(marker)
      this.markers.set(place.id, { element: marker, text, point: place.point, height: place.buildingId ? this.buildingHeights.get(place.buildingId) : 0,
        width: Math.min(165, place.name.length * 6.4 + 26) })
    }
    const streetNames = new Set<string>()
    const addStreet = (name:string,point:Point,priority:number,building?:string,place?:Place)=>{
      const key = building ?? name.toLocaleLowerCase('en-IN')
      if (streetNames.has(key)) return
      streetNames.add(key)
      const label = document.createElement(place ? 'button' : 'span')
      label.className = 'walk-place-label'
      label.textContent = name
      label.hidden = true
      if (place && label instanceof HTMLButtonElement) {
        label.type = 'button'
        label.setAttribute('aria-label','Walk to '+name)
        label.title = 'Walk to '+name
        label.addEventListener('click',e=>{ e.stopPropagation(); events.walkSelect(place) })
      }
      this.markersLayer.append(label)
      this.streetMarkers.push({element:label,point:this.project.toLocal(point),width:Math.min(184,name.length*6.4+25),building,priority})
    }
    // Prefer the building's catalog record over aliases and tenants sharing its footprint.
    const names = new Map(data.buildings.map(b=>[b.id,b.name]))
    const relevant = [...order].sort((a,b)=>Number(names.get(b.buildingId ?? '')===b.name)-Number(names.get(a.buildingId ?? '')===a.name))
    for (const place of relevant) {
      if (place.restricted) continue
      addStreet(place.name,place.point,place.featured ? 12 : 3,place.buildingId ?? undefined,place)
    }
    for (const building of data.buildings) {
      if (building.name) addStreet(building.name,polygons(building.geometry)[0][0][0],1,building.id)
    }
    for (const [name,{point}] of namedRoads) addStreet(name,point,-12)
    for (const [element, cls, label] of [
      [this.start, 'start', 'A'], [this.end, 'end', 'B'], [this.gps, 'gps', ''], [this.walker, 'walker', ''],
    ] as const) {
      element.className = 'map-point ' + cls
      element.textContent = label
      element.hidden = true
      this.markersLayer.append(element)
    }
    this.observer = new ResizeObserver(() => this.resize())
    this.observer.observe(viewport)
    this.resize()
    this.overview()
    this.themeTimer = setInterval(() => { if (this.theme === 'auto') this.style(this.theme, this.quality) }, 60000)
  }

  get currentMode() { return this.mode }
  get has3D() { return Boolean(this.spatial) }
  get isEye() { return this.eye }

  private resize() {
    const w = Math.max(1, this.viewport.clientWidth), h = Math.max(1, this.viewport.clientHeight)
    if (w === this.width && h === this.height) return
    const prior = this.surface.center()
    this.width = w
    this.height = h
    this.flat.resize(w, h)
    this.spatial?.resize(w, h)
    if (prior.metersPerPixel > 0 && !this.eye) this.surface.focus(prior.center, prior.metersPerPixel * w)
    this.requestDraw()
  }
  private toggleCanvases() {
    this.flatCanvas.hidden = Boolean(this.spatial)
    this.spatialCanvas.hidden = !this.spatial
    this.viewport.dataset.view = this.mode
  }

  setMode(mode: MapMode) {
    if (this.mode === mode || (mode === '3d' && !this.spatial)) return
    const frame = this.surface.center()
    this.exitEye()
    this.mode = mode
    this.spatial?.setTopDown(mode === '2d')
    this.surface = this.spatial ?? this.flat
    this.toggleCanvases()
    this.surface.focus(frame.center, frame.metersPerPixel * this.width)
    this.surface.overlay(this.state)
    this.requestDraw()
  }

  style(theme: Theme, quality: Quality, environment = this.environment) {
    this.environment = environment
    this.theme = theme
    this.quality = quality
    const hour = delhiHour()
    const sceneHour = theme === 'auto' ? hour : theme === 'custom' ? environment.hour : theme === 'night' ? 22 : 14
    const night = sceneHour < 6 || sceneHour >= 18.5
    this.viewport.classList.toggle('simulated-rain', environment.weather === 'rain' && environment.motion && quality !== 'low')
    document.documentElement.dataset.theme = night ? 'night' : 'day'
    this.flat.style(night, hour, quality)
    this.spatial?.style(night, sceneHour, quality, environment)
  }

  private contentArea() {
    const desktop = !matchMedia('(max-width: 820px), (pointer: coarse) and (max-height: 500px)').matches
    const left = desktop && this.viewport.querySelector('#explore-panel[hidden]') ? 350 : 12
    const right = this.width - (desktop ? 66 : 60)
    const top = desktop ? 32 : 66
    const bottom = desktop ? this.height - 62 : this.height * .68
    return { width: Math.max(1, right - left), height: Math.max(1, bottom - top),
      center: [(left + right) / 2, (top + bottom) / 2] as Point }
  }

  private centerVisible(point: Point, mpp: number, animate: boolean) {
    const area = this.contentArea()
    const current = this.surface.center()
    const destination = this.surface.unproject(area.center[0], area.center[1])
    const midpoint = this.surface.unproject(this.width / 2, this.height / 2)
    if (!destination || !midpoint) { this.surface.focus(point, mpp * this.width, animate); return }
    const at = this.project.toLocal(point)
    const a = this.project.toLocal(destination), b = this.project.toLocal(midpoint)
    const ratio = mpp / current.metersPerPixel
    const center: Point = [at[0] - (a[0] - b[0]) * ratio, at[1] - (a[1] - b[1]) * ratio]
    this.surface.focus(this.project.toGeo(center), mpp * this.width, animate)
  }

  private fit(points: Point[], factor: number, animate: boolean) {
    const area = this.contentArea()
    if (this.mode === '3d' && this.spatial && !this.eye) {
      const frame = this.spatial.perspectiveFit(points,area.width,area.height,factor)
      this.centerVisible(frame.center,Math.max(70/this.width,frame.metersPerPixel),animate)
      return
    }
    const screen = bounds(points.map(point => {
      const p = this.surface.project(point)
      return [p.x, p.y]
    }))
    const current = this.surface.center()
    const scale = Math.max(70 / this.width, screen.width * current.metersPerPixel * factor / area.width,
      screen.depth * current.metersPerPixel * factor / area.height)
    const center = this.surface.unproject(screen.center[0], screen.center[1])
    this.centerVisible(center ?? current.center, scale, animate)
  }

  overview(animate = false) {
    this.fit(polygons(this.data.campusBoundary).flatMap(p => p[0]), 1.12, animate)
  }
  focus(point: Point, span = 460, animate = true) {
    this.centerVisible(point, span / Math.max(250, this.contentArea().width), animate)
  }
  showRoute(points: Point[], animate = true) { this.fit(points, 1.55, animate) }
  zoom(factor: number) { this.surface.zoom(factor) }
  resetNorth() { this.surface.resetNorth() }
  setAngleLock(locked: boolean) { this.spatial?.setAngleLock(locked) }
  center() { return this.surface.center().center }

  pan(east: number, south: number) {
    const center = this.surface.center()
    const [x, z] = this.project.toLocal(center.center)
    const step = center.metersPerPixel * 54
    this.surface.focus(this.project.toGeo([x + east * step, z + south * step]), center.metersPerPixel * this.width)
  }

  invalidate() { this.requestDraw() }
  accuracyInventory() {
    const counts=this.spatial?.accuracyInventory()
    return counts
      ? `Tree anchors in this snapshot · ${counts.mapped_tree ?? 0} mapped, ${counts.inferred_tree ?? 0} row-derived, ${counts.illustrative_tree ?? 0} illustrative.`
      : 'Canvas fallback shows mapped outlines and labels.'
  }
  setAccuracyMark(points:Point[]) {
    this.mark = points
    for (const node of [...this.marks,...this.markLines]) node.remove()
    this.marks=points.map(()=>this.makeAccuracyMarker('accuracy-marker'))
    this.markLines=points.slice(1).map(()=>this.makeAccuracyMarker('accuracy-line'))
    this.requestDraw()
  }
  private makeAccuracyMarker(className:string) {
    const el=document.createElement('span')
    el.className=className
    el.ariaHidden='true'
    this.markersLayer.append(el)
    return el
  }
  private drawAccuracy() {
    if(!this.mark.length) return
    const projected=this.mark.map(p=>this.eye ? undefined : this.surface.project(p,.22))
    this.marks.forEach((m,i)=>this.placeMarker(m,projected[i]))
    this.markLines.forEach((line,i)=>{
      const a=projected[i],b=projected[i+1]
      line.hidden=!a?.visible || !b?.visible
      if (line.hidden || !a || !b) return
      line.style.width=Math.hypot(b.x-a.x,b.y-a.y)+'px'
      line.style.transform=`translate(${a.x}px,${a.y}px) rotate(${Math.atan2(b.y-a.y,b.x-a.x)}rad)`
    })
  }
  setReview(layers: ReviewLayers) { this.spatial?.setReview(layers) }
  releasePlayPointer() { this.spatial?.releasePlayPointer() }
  playSession() { return this.spatial?.playSession() }
  enterPlay() {
    if (!this.spatial) return
    this.eye = true
    this.viewport.dataset.camera = 'eye'
    this.spatial.enterPlay()
  }

  setEye(point: Point, heading: number, pitch?: number) {
    if (this.mode !== '3d' || !this.spatial) return
    this.eye = true
    this.viewport.dataset.camera = 'eye'
    this.spatial.setEye(point, heading, pitch)
  }
  exitEye() {
    if (!this.eye) return
    this.eye = false
    delete this.viewport.dataset.camera
    this.spatial?.exitEye()
    this.requestDraw()
  }

  setOverlay(overlay: Overlay) {
    this.state = overlay
    this.surface.overlay(overlay)
    this.requestDraw()
  }
  setWalker(point?: Point) { this.state = { ...this.state, walker: point }; this.requestDraw() }
  setFilters(filters: ReadonlySet<Category>, amenity?: Amenity) { this.filters = filters; this.amenity = amenity; this.requestDraw() }

  private requestDraw() {
    if (this.job) return
    this.job = requestAnimationFrame(() => { this.job = 0; this.draw() })
  }
  private placeMarker(el: HTMLElement, at: ScreenPoint | undefined) {
    const hidden = !at?.visible
    if (el.hidden !== hidden) el.hidden = hidden
    if (!hidden && at) el.style.transform = `translate3d(${Math.round(at.x)}px,${Math.round(at.y)}px,0)`
  }
  private drawStreetLabels() {
    const scene = this.spatial
    const now = performance.now()
    if (!scene || now-this.streetFrame < 75) return
    this.streetFrame = now
    const [x,z] = scene.streetPosition
    const nearby = this.streetMarkers.map(mark=>({mark,gap:Math.hypot(mark.point[0]-x,mark.point[1]-z)}))
      .filter(({mark,gap})=>gap < (mark.building ? 122 : 72))
      .sort((a,b)=>a.gap-a.mark.priority-(b.gap-b.mark.priority))
    const visible = new Set<StreetMarker>()
    const occupied: {x:number;y:number;width:number}[] = []
    const compact = this.width < 600
    const max = compact ? 3 : 5
    for (const {mark} of nearby.slice(0,24)) {
      if (visible.size===max) break
      const at = scene.streetLabel(mark.point,mark.building)
      if (!at || at.x < mark.width/2+8 || at.x > this.width-mark.width/2-8 ||
        at.y < (compact ? 145 : 90) || at.y > this.height-(compact ? 135 : 126) ||
        occupied.some(p=>Math.abs(p.y-at.y)<36 && Math.abs(p.x-at.x)<(p.width+mark.width)/2+12)) continue
      visible.add(mark)
      occupied.push({x:at.x,y:at.y,width:mark.width})
      this.placeMarker(mark.element,at)
    }
    for (const mark of this.streetMarkers) if (!visible.has(mark) && !mark.element.hidden) this.placeMarker(mark.element,undefined)
  }
  private draw() {
    this.surface.render()
    this.drawAccuracy()
    if (this.eye) {
      this.markersLayer.classList.add('street-labels')
      this.drawStreetLabels()
      const locate = (p?: Point) => p && this.surface.project(p,1)
      this.placeMarker(this.start,this.state.playing ? undefined : locate(this.state.endpointA))
      this.placeMarker(this.end,locate(this.state.endpointB))
      this.placeMarker(this.gps,locate(this.state.fix?.point))
      this.placeMarker(this.walker,undefined)
      return
    }
    if (this.markersLayer.classList.contains('street-labels')) {
      for (const mark of this.streetMarkers) this.placeMarker(mark.element,undefined)
      this.streetFrame = 0
      this.markersLayer.classList.remove('street-labels')
    }
    const mpp = this.surface.center().metersPerPixel
    const ordered = [...this.markers].sort(([a], [b]) => Number(b === this.state.selected) - Number(a === this.state.selected))
    const occupied: [number, number, number][] = []
    const selectedPlace = this.state.selected && (this.places.get(this.state.selected) ??
      this.data.places.find(p => p.buildingId === this.state.selected))
    const mapRect = this.viewport.getBoundingClientRect()
    const cover = this.viewport.querySelector('#sheet')?.getBoundingClientRect()
    const avoid = cover ? { left: cover.left - mapRect.left, top: cover.top - mapRect.top,
      right: cover.right - mapRect.left, bottom: cover.bottom - mapRect.top } : undefined
    const maximum = this.width <= 820 ? 9 : 19
    for (const [id, m] of ordered) {
      const p = this.places.get(id)!
      const selected = Boolean(selectedPlace && id === selectedPlace.id)
      const show = !this.eye && (selected || (!this.filters.size || this.filters.has(p.category)) && (!this.amenity || p.amenity === this.amenity) && (p.featured || mpp < 1.15 || this.filters.size > 0 || this.amenity))
      const at = show ? this.surface.project(m.point, m.height, p.buildingId ?? undefined) : undefined
      const alone = at?.visible && occupied.length < maximum &&
        at.x > m.width / 2 + 3 && at.x < this.width - m.width / 2 - 3 && at.y > 32 && at.y < this.height - 22 &&
        !(avoid && at.x + m.width / 2 > avoid.left && at.x - m.width / 2 < avoid.right &&
          at.y + 16 > avoid.top && at.y - 30 < avoid.bottom) &&
        !occupied.some(([x, y, width]) => Math.abs(at.y - y) < 29 && Math.abs(at.x - x) < (width + m.width) / 2 + 9)
      this.placeMarker(m.element, alone ? at : undefined)
      m.element.classList.toggle('is-selected', selected)
      if (at && alone) occupied.push([at.x, at.y, m.width])
    }
    for (const {point,label,width} of this.roadLabels) {
      const at = this.mode === '2d' && mpp < .8 ? this.surface.project(point) : undefined
      const fits = at?.visible && at.x > width/2 && at.x < this.width-width/2 && at.y > 90 && at.y < this.height-58 &&
        !(avoid && at.x+width/2 > avoid.left && at.x-width/2 < avoid.right && at.y+10 > avoid.top && at.y-10 < avoid.bottom) &&
        !occupied.some(([x,y,w])=>Math.abs(at.y-y)<26 && Math.abs(at.x-x)<(width+w)/2+8)
      this.placeMarker(label, fits ? at : undefined)
      if(fits && at) occupied.push([at.x,at.y,width])
    }
    const mapPoint = (p?: Point) => p && this.surface.project(p, 1)
    this.placeMarker(this.start, mapPoint(this.state.endpointA))
    this.placeMarker(this.end, mapPoint(this.state.endpointB))
    this.placeMarker(this.gps, mapPoint(this.state.fix?.point))
    this.placeMarker(this.walker, this.eye ? undefined : mapPoint(this.state.walker))
    const scale = cleanMin(mpp * 90)
    const width = scale / mpp
    const line = this.scale.querySelector<HTMLElement>('i')!
    const label = this.scale.querySelector<HTMLElement>('span')!
    line.style.width = width.toFixed(0) + 'px'
    label.textContent = scale >= 1000 ? (scale / 1000) + ' km' : scale + ' m'
    this.compass.style.transform = `rotate(${Math.round(this.surface.north()*10)/10}deg)`
  }
  destroy() {
    this.observer.disconnect()
    cancelAnimationFrame(this.job)
    clearInterval(this.themeTimer)
    this.flat.destroy()
    this.spatial?.destroy()
    this.markersLayer.replaceChildren()
  }
}
