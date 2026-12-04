import { polygons, type Campus, type Point, type Shape } from '../data.ts'
import { contains, projection } from '../geo.ts'
import { areaColor, footPath, palette, pathWidth, roof } from './palette.ts'
import type { Frame, Overlay, Quality, Surface, ViewCallbacks } from './types.ts'

export class FlatSurface implements Surface {
  private ctx: CanvasRenderingContext2D
  private width = 1
  private height = 1
  private ratio = 1
  private high = false
  private scale = 1
  private target: Point = [0, 0]
  private night = false
  private state: Overlay = {}
  private cleanup = new AbortController()
  private active = new Map<number, [number, number]>()
  private moved = false
  private p: ReturnType<typeof projection>
  private staticLayer = document.createElement('canvas')
  private dirty = true
  private data: Campus
  private canvas: HTMLCanvasElement
  private events: ViewCallbacks

  constructor(canvas: HTMLCanvasElement, data: Campus, events: ViewCallbacks) {
    this.canvas = canvas
    this.data = data
    this.events = events
    this.p = projection(data.origin)
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('Canvas rendering unavailable')
    this.ctx = ctx
    const signal = this.cleanup.signal
    canvas.addEventListener('pointerdown', e => {
      if (e.button !== 0) return
      if (!this.active.size) this.moved = false
      this.moved ||= this.active.size > 0
      this.active.set(e.pointerId, [e.clientX, e.clientY])
      canvas.setPointerCapture(e.pointerId)
    }, { signal })
    canvas.addEventListener('pointermove', e => {
      const previous = this.active.get(e.pointerId)
      if (!previous) return
      const next: [number, number] = [e.clientX, e.clientY]
      const other = [...this.active].find(([id]) => id !== e.pointerId)?.[1]
      if (other) {
        const length = Math.hypot(previous[0] - other[0], previous[1] - other[1])
        const changed = Math.hypot(next[0] - other[0], next[1] - other[1])
        const rect = canvas.getBoundingClientRect()
        if (changed > 4) this.zoom(length / changed, { x: (next[0] + other[0]) / 2 - rect.left, y: (next[1] + other[1]) / 2 - rect.top })
      } else {
        const dx = next[0] - previous[0], dy = next[1] - previous[1]
        this.moved ||= Math.abs(dx) + Math.abs(dy) > 2
        this.target = [this.target[0] - dx * this.scale, this.target[1] - dy * this.scale]
      }
      this.active.set(e.pointerId, next)
      this.changed()
    }, { signal })
    canvas.addEventListener('pointerup', e => {
      if (!this.active.delete(e.pointerId) || this.moved) return
      const rect = canvas.getBoundingClientRect()
      const x = e.clientX - rect.left, y = e.clientY - rect.top
      events.pick(this.unproject(x, y), this.pick(x, y))
    }, { signal })
    canvas.addEventListener('pointercancel', e => this.active.delete(e.pointerId), { signal })
    canvas.addEventListener('wheel', e => {
      e.preventDefault()
      const rect = canvas.getBoundingClientRect()
      this.zoom(Math.exp(Math.max(-100, Math.min(100, e.deltaY)) * .003), { x: e.clientX - rect.left, y: e.clientY - rect.top })
    }, { signal, passive: false })
    canvas.addEventListener('dblclick', e => {
      const rect = canvas.getBoundingClientRect()
      this.zoom(.64, { x: e.clientX - rect.left, y: e.clientY - rect.top })
    }, { signal })
  }

  private changed() { this.dirty = true; this.events.draw() }

  resize(width: number, height: number) {
    this.width = width
    this.height = height
    this.ratio = Math.min(devicePixelRatio || 1, this.high ? 2 : 1.5)
    this.canvas.width = this.staticLayer.width = Math.round(width * this.ratio)
    this.canvas.height = this.staticLayer.height = Math.round(height * this.ratio)
    this.changed()
  }

  focus(point: Point, span: number) { this.target = this.p.toLocal(point); this.scale = span / this.width; this.changed() }
  zoom(factor: number, anchor = { x: this.width / 2, y: this.height / 2 }) {
    const at = this.p.toLocal(this.unproject(anchor.x, anchor.y))
    this.scale = Math.min(14, Math.max(.07, this.scale * factor))
    this.target = [at[0] - (anchor.x - this.width / 2) * this.scale, at[1] - (anchor.y - this.height / 2) * this.scale]
    this.changed()
  }
  center(): Frame { return { center: this.p.toGeo(this.target), metersPerPixel: this.scale } }
  resetNorth() {}
  north() { return 0 }
  setAngleLock() {}
  style(night: boolean, _hour: number, quality: Quality) {
    this.night = night
    const high = quality === 'high'
    if (high !== this.high) {
      this.high = high
      this.resize(this.width, this.height)
    } else this.changed()
  }
  overlay(state: Overlay) { this.state = state; this.events.draw() }
  destroy() { this.cleanup.abort() }

  project(point: Point) {
    const [x, z] = this.p.toLocal(point)
    const px = this.width / 2 + (x - this.target[0]) / this.scale
    const py = this.height / 2 + (z - this.target[1]) / this.scale
    return { x: px, y: py, visible: px >= 0 && px <= this.width && py >= 0 && py <= this.height }
  }

  unproject(x: number, y: number) {
    return this.p.toGeo([this.target[0] + (x - this.width / 2) * this.scale, this.target[1] + (y - this.height / 2) * this.scale])
  }

  pick(x: number, y: number) {
    const point = this.unproject(x, y)
    return this.data.buildings.find(b => contains(b.geometry, point))?.id
  }

  private shape(ctx: CanvasRenderingContext2D, shape: Shape, fill: string, stroke?: string, offset = 0) {
    ctx.beginPath()
    for (const poly of polygons(shape)) {
      for (const ring of poly) {
        ring.forEach((point, i) => {
          const { x, y } = this.project(point)
          if (i) ctx.lineTo(x + offset, y + offset)
          else ctx.moveTo(x + offset, y + offset)
        })
        ctx.closePath()
      }
    }
    ctx.fillStyle = fill
    ctx.fill('evenodd')
    if (stroke) { ctx.strokeStyle = stroke; ctx.stroke() }
  }

  private line(ctx: CanvasRenderingContext2D, points: Point[], color: string, width: number) {
    ctx.beginPath()
    points.forEach((point, i) => {
      const { x, y } = this.project(point)
      if (i) ctx.lineTo(x, y)
      else ctx.moveTo(x, y)
    })
    ctx.strokeStyle = color
    ctx.lineWidth = width
    ctx.lineJoin = ctx.lineCap = 'round'
    ctx.stroke()
  }

  private paintBase() {
    const ctx = this.staticLayer.getContext('2d')!
    const p = palette(this.night)
    ctx.setTransform(this.ratio, 0, 0, this.ratio, 0, 0)
    ctx.fillStyle = p.land
    ctx.fillRect(0, 0, this.width, this.height)
    ctx.lineWidth = 1
    this.shape(ctx, this.data.campusBoundary, p.campus, p.boundary)
    const gridSize = this.scale < 1 ? 30 : 80
    const d = gridSize / this.scale
    const start = this.project(this.data.origin)
    ctx.fillStyle = p.grid
    for (let x = start.x % d; x < this.width; x += d) {
      for (let y = start.y % d; y < this.height; y += d) ctx.fillRect(x, y, 1.2, 1.2)
    }
    for (const a of this.data.areas) this.shape(ctx, a.geometry, areaColor(a, this.night))
    for (const path of this.data.paths) {
      const wide = Math.max(.65, pathWidth(path) / this.scale)
      this.line(ctx, path.points, p.roadEdge, wide + (footPath(path) ? .35 : 1.1))
      this.line(ctx, path.points, footPath(path) ? p.path : p.road, wide)
    }
    ctx.lineWidth = .6
    for (const building of this.data.buildings) {
      this.shape(ctx, building.geometry, this.night ? '#242531' : '#b7b6a1', undefined, 1.3)
      this.shape(ctx, building.geometry, roof(building, this.night), p.stroke)
    }
    for (const tree of this.data.trees) {
      const { x, y } = this.project(tree.point)
      if (!this.project(tree.point).visible) continue
      ctx.fillStyle = p.tree
      ctx.beginPath()
      ctx.arc(x, y, Math.max(1.2, 2.8 / this.scale), 0, Math.PI * 2)
      ctx.fill()
    }
  }

  render() {
    if (this.dirty) { this.paintBase(); this.dirty = false }
    const ctx = this.ctx
    const p = palette(this.night)
    ctx.setTransform(this.ratio, 0, 0, this.ratio, 0, 0)
    ctx.drawImage(this.staticLayer, 0, 0, this.width, this.height)
    const building = this.data.buildings.find(b => b.id === this.state.selected)
    if (building) { ctx.lineWidth = 2; this.shape(ctx, building.geometry, '#b7533580', p.route) }
    if (this.state.route) {
      this.line(ctx, this.state.route.points, p.routeEdge, 9)
      this.line(ctx, this.state.route.points, p.route, 5)
    }
    if (this.state.fix) {
      const { x, y } = this.project(this.state.fix.point)
      ctx.beginPath()
      ctx.arc(x, y, this.state.fix.accuracy / this.scale, 0, Math.PI * 2)
      ctx.fillStyle = '#4280c72b'
      ctx.fill()
    }
  }
}
