import type { Campus, Point } from '../data.ts'
import { projection } from '../geo.ts'
import type { Route } from '../routing.ts'

export class PlayMinimap {
  private ctx: CanvasRenderingContext2D | null
  private paths: Point[][]
  private local: ReturnType<typeof projection>['toLocal']
  constructor(private canvas: HTMLCanvasElement, data: Campus) {
    this.ctx = canvas.getContext('2d')
    this.local = projection(data.origin).toLocal
    this.paths = data.paths.filter(p => p.walkable).map(p => p.points.map(this.local))
  }
  draw(point: Point, heading: number, route?: Route, gps?: Point) {
    const ctx = this.ctx
    if (!ctx) return
    const {width:w,height:h} = this.canvas
    const screen = ([x,z]: Point): Point => [w/2+(x-point[0]),h/2+(z-point[1])]
    const line = (points: Point[]) => {
      ctx.beginPath()
      points.forEach((p,i) => { const [x,y] = screen(p); if (i) ctx.lineTo(x,y); else ctx.moveTo(x,y) })
      ctx.stroke()
    }
    ctx.fillStyle = '#26372d'
    ctx.fillRect(0,0,w,h)
    ctx.strokeStyle = '#778775'
    ctx.lineWidth = 2
    for (const list of this.paths) {
      if (list.some(([x,z])=>Math.abs(x-point[0])<150 && Math.abs(z-point[1])<150)) line(list)
    }
    if (route) {
      ctx.strokeStyle = '#f0bf76'
      ctx.lineWidth = 3
      line(route.points.map(this.local))
    }
    if (gps) {
      const [x,y] = screen(this.local(gps))
      ctx.beginPath()
      ctx.arc(x,y,4,0,2*Math.PI)
      ctx.fillStyle = '#8ddaf6'
      ctx.fill()
    }
    ctx.save()
    ctx.translate(w/2,h/2)
    ctx.rotate(heading)
    ctx.beginPath()
    ctx.moveTo(0,-8)
    ctx.lineTo(-5,5)
    ctx.lineTo(0,2.5)
    ctx.lineTo(5,5)
    ctx.closePath()
    ctx.fillStyle = '#fcf8e8'
    ctx.fill()
    ctx.restore()
    ctx.font = 'bold 11px system-ui'
    ctx.fillStyle = '#fcf8e8'
    ctx.fillText('N',8,15)
  }
}
