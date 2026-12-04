import type { Point } from '../data.ts'
import type { PlayWorld } from './world.ts'

export const step = 1/60
export const approach = (from: number, to: number, amount: number) => from + Math.max(-amount,Math.min(amount,to-from))
export const turn = (from: number, to: number, amount: number) =>
  from + approach(0, Math.atan2(Math.sin(to-from), Math.cos(to-from)), amount)

export class PlayerMotor {
  point: Point
  prior: Point
  velocity: Point = [0,0]
  y = 0
  priorY = 0
  vertical = 0
  speed = 0
  distance = 0
  facing: number
  grounded = true
  land = 0
  private remainder = 0
  desired: Point = [0,0]
  blocked?: string
  private lastSafe: Point
  private world: PlayWorld
  constructor(world: PlayWorld, point: Point, heading: number) {
    this.world = world
    this.point = this.prior = this.lastSafe = point
    this.y = this.priorY = world.ground(point) ?? 0
    this.facing = heading
  }
  stop() {
    this.velocity = [0,0]
    this.speed = 0
    this.remainder = 0
    this.prior = this.point
    this.priorY = this.y
  }
  advance(delta: number, stick: Point, heading: number, speed: number, jump: () => boolean, simulate?: (dt: number) => void) {
    this.remainder += Math.max(0,Math.min(delta,step*6))
    const [x,z] = stick
    const scale = speed / Math.max(1,Math.hypot(x,z))
    const tx = (x*Math.cos(heading)+z*Math.sin(heading))*scale
    const tz = (x*Math.sin(heading)-z*Math.cos(heading))*scale
    while (this.remainder+1e-8 >= step) {
      this.remainder -= step
      this.prior = this.point
      this.priorY = this.y
      const dx = tx-this.velocity[0], dz = tz-this.velocity[1]
      const blend = Math.min(1,(speed && (x || z) ? 10 : 14)*step/Math.max(.001,Math.hypot(dx,dz)))
      const vx = this.velocity[0]+dx*blend, vz = this.velocity[1]+dz*blend
      this.desired = [vx*step,vz*step]
      this.point = this.world.slide(this.point,...this.desired)
      this.blocked = Math.hypot(this.point[0]-this.prior[0]-this.desired[0],this.point[1]-this.prior[1]-this.desired[1])>.002
        ? this.world.blocked(this.prior,[this.prior[0]+this.desired[0],this.prior[1]+this.desired[1]]) : undefined
      this.velocity = [(this.point[0]-this.prior[0])/step,(this.point[1]-this.prior[1])/step]
      this.speed = Math.hypot(...this.velocity)
      this.distance += this.speed*step
      if (this.speed > .1) this.facing = turn(this.facing,Math.atan2(this.velocity[0],-this.velocity[1]),step*11)
      this.land = Math.max(0,this.land-step)
      const floor = this.world.ground(this.point) ?? this.y
      if (jump() && this.grounded) {
        this.vertical = 3.45
        this.grounded = false
      }
      if (this.grounded && this.y-floor>.28) this.grounded = false
      if (this.grounded) this.y = floor
      else {
        this.vertical -= 10.2*step
        this.y += this.vertical*step
        if (this.y <= floor) {
          this.y = floor
          this.vertical = 0
          this.grounded = true
          this.land = .18
        }
      }
      if (!this.world.valid(this.point) || !Number.isFinite(this.y) || this.y<floor-1) {
        this.point = this.prior = this.lastSafe
        this.y = this.priorY = this.world.ground(this.point) ?? 0
        this.vertical = 0
        this.grounded = true
        this.velocity = [0,0]
      }
      if (this.grounded) this.lastSafe = this.point
      simulate?.(step)
    }
    const t = Math.max(0,this.remainder/step)
    return {
      x: this.prior[0] + (this.point[0]-this.prior[0])*t,
      z: this.prior[1] + (this.point[1]-this.prior[1])*t,
      y: this.priorY + (this.y-this.priorY)*t,
    }
  }
}
