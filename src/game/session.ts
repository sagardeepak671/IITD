import * as T from 'three'
import { CampusActivities } from './activities.ts'
import type { WalkingGraph } from '../routing.ts'
import type { Campus, Point } from '../data.ts'
import { projection } from '../geo.ts'
import { AvatarKit } from './avatar.ts'
import { PlayNature } from './nature.ts'
import { PlayerMotor } from './motor.ts'
import type { Heightfield } from '../terrain/heightfield.ts'
import { PlayWorld } from './world.ts'

export class PlaySession {
  readonly world: PlayWorld
  readonly root = new T.Group()
  readonly project: ReturnType<typeof projection>
  private kit = new AvatarKit()
  private avatar?: ReturnType<AvatarKit['create']>
  activities?: CampusActivities
  private nature?: PlayNature
  wildlife = true
  naturalMotion = !matchMedia('(prefers-reduced-motion: reduce)').matches
  atmosphere = {night:false,rain:false,cloudy:false,low:false,hour:15}
  report?: (now: number) => void
  private reported = 0
  private index = -1
  private distance = 4.5
  private shoulder = 0
  get cameraDistance() { return this.distance }
  private previous = 0
  private jumped = false
  private elapsed = 0
  motor?: PlayerMotor
  heading = 0
  pitch = -.28
  zoom = 4.5
  first = false
  paused = false
  speed = 1.8
  sensitivity = 1
  invert = false
  stick: Point = [0,0]
  constructor(data: Campus, trees: Point[], terrain?: Heightfield) {
    this.world = new PlayWorld(data,trees,terrain)
    this.project = projection(data.origin)
  }
  populate(data: Campus, graph: WalkingGraph) {
    if (this.activities) return
    this.activities = new CampusActivities(this,this.kit,data,graph)
    this.nature = new PlayNature(this,this.kit,data)
  }
  spawn(p: Point, heading: number, literal = false) {
    const safe = literal && this.world.valid(p) ? p : this.world.safe(p)
    if (!safe) return false
    let point = safe, direction = heading
    if (!literal) {
      let best = -Infinity
      for (let i = 0; i < 16; i++) {
        const option = heading+i*Math.PI/8
        const dx = Math.sin(option), dz = -Math.cos(option)
        const along = (meters: number): Point => [safe[0]+dx*meters,safe[1]+dz*meters]
        for (let shifted = 0; shifted <= 9; shifted += 1.5) {
          const candidate = along(shifted)
          if (!this.world.valid(candidate,.45)) break
          if (shifted && !this.world.valid(along(shifted-.75),.45)) break
          const y = this.world.ground(candidate) ?? 0
          const behind = this.cameraRoom(candidate,y,option,-.28)
          let ahead = 0
          while (ahead < 14 && this.world.valid(along(shifted+ahead+.5),.45)) ahead += .5
          const score = behind*1.8 + ahead*.55 - shifted*.17 + Math.cos(i*Math.PI/8)*.35
          if (score > best) { best = score; direction = option; point = candidate }
        }
      }
    }
    this.nature?.resetFlight()
    this.motor = new PlayerMotor(this.world,point,direction)
    this.heading = direction
    this.distance = this.zoom
    this.shoulder = 0
    this.previous = 0
    return true
  }
  appearance(index: number) {
    if (this.index === index) return
    this.index = index
    if (this.avatar) this.root.remove(this.avatar.root)
    this.avatar = this.kit.create(index)
    this.root.add(this.avatar.root)
  }
  look(dx: number, dy: number) {
    if (this.paused) return
    this.heading += dx * .005 * this.sensitivity
    this.pitch = Math.max(-1.05,Math.min(this.first ? .85 : .43,this.pitch-dy*.004*this.sensitivity*(this.invert ? -1 : 1)))
  }
  recenter() {
    if (this.motor) this.heading = this.motor.facing
    this.pitch = this.first ? -.08 : -.28
  }
  jump() { if (!this.paused) this.jumped = true }
  clear() {
    this.stick = [0,0]
    this.jumped = false
    this.motor?.stop()
    this.previous = 0
  }
  private cameraRoom([x,z]: Point, y: number, heading: number, pitch: number) {
    const sx = Math.sin(heading)*Math.cos(pitch), sz = -Math.cos(heading)*Math.cos(pitch)
    for (let distance = .18; distance <= this.zoom; distance += .15) {
      const cy = y+1.4-distance*Math.sin(pitch)
      // A wide camera clearance starts away from the avatar, so standing by a wall
      // does not retract a camera that is looking back from the clear side.
      const clearance = Math.min(.54,.12+distance*.30)
      if (this.world.solid([x-sx*distance,z-sz*distance],clearance,cy)) return Math.max(.10,distance-.22)
    }
    return this.zoom
  }
  update(now: number, camera: T.PerspectiveCamera) {
    const motor = this.motor
    if (!motor || !this.avatar) return
    const delta = this.previous && !this.paused && !document.hidden ? Math.min((now-this.previous)/1000,.1) : 0
    this.previous = now
    this.elapsed += delta
    const seated = this.activities?.seated
    const {x,y,z} = motor.advance(delta,seated ? [0,0] : this.stick,this.heading,this.speed,() => {
      const jumped = this.jumped
      this.jumped = false
      return jumped && !seated
    }, dt => this.activities?.update(dt,this.atmosphere))
    if (now-this.reported > 175) {
      this.reported = now
      this.report?.(now)
    }
    const f = this.avatar
    const p: Point = seated?.point ?? [x,z]
    f.root.position.set(p[0],this.world.ground(p) ?? y,p[1])
    f.root.rotation.y = -(seated?.heading ?? motor.facing)
    f.body.position.y = 0
    f.pose(motor.distance,motor.speed,!motor.grounded,motor.vertical,motor.land,this.elapsed,Boolean(seated))
    if (!seated) f.body.position.y += y-f.root.position.y

    const sx = Math.sin(this.heading), sz = -Math.cos(this.heading)
    if (this.first) {
      const eyeY = y + (seated ? 1.22 : 1.57)
      camera.position.set(p[0],eyeY,p[1])
      camera.lookAt(p[0]+sx*Math.cos(this.pitch),eyeY+Math.sin(this.pitch),p[1]+sz*Math.cos(this.pitch))
      f.root.visible = false
      this.nature?.update(delta,this.elapsed,camera)
      return
    }
    const targetY = y + (seated ? 1.12 : 1.4)
    const playerY = targetY-1.4
    let allowed = this.cameraRoom(p,playerY,this.heading,this.pitch)
    let chosen = 0
    if (allowed < 2.0) {
      for (const angle of [this.shoulder,-.55,.55,-1.1,1.1,-1.75,1.75]) {
        if (!angle) continue
        const room = this.cameraRoom(p,playerY,this.heading+angle,this.pitch)
        if (room > allowed+.22) { allowed = room; chosen = angle }
      }
    }
    this.shoulder = chosen
    this.distance = Math.min(allowed,this.distance + delta*12)
    const d = this.distance
    const heading = this.heading+chosen
    const forwardX = Math.sin(heading), forwardZ = -Math.cos(heading)
    const horizontal = Math.cos(this.pitch), vertical = -Math.sin(this.pitch)
    const lateral = d > 2.3 && !this.world.solid([p[0]-forwardX*d*horizontal+Math.cos(heading)*.56,p[1]-forwardZ*d*horizontal+Math.sin(heading)*.56],.42,targetY+d*vertical) ? .56 : 0
    camera.position.set(p[0]-forwardX*d*horizontal+Math.cos(heading)*lateral,targetY+d*vertical,p[1]-forwardZ*d*horizontal+Math.sin(heading)*lateral)
    camera.lookAt(p[0]+forwardX*.65+Math.cos(heading)*lateral,targetY-.30,p[1]+forwardZ*.65+Math.sin(heading)*lateral)
    f.root.visible = d > .70
    this.nature?.update(delta,this.elapsed,camera)
  }
  dispose() { this.nature?.dispose(); this.kit.dispose() }
}
