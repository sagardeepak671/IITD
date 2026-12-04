import * as T from 'three'
import { polygons, type Campus, type Place, type Point } from '../data.ts'
import { bounds, distance, lerp, polygonContains } from '../geo.ts'
import type { WalkingGraph } from '../routing.ts'
import { AvatarKit } from './avatar.ts'
import { turn } from './motor.ts'
import type { PlaySession } from './session.ts'

type Target = { id: string; point: Point; label: string; action: () => string; radius: number }
type Walker = { point: Point; traveled: number; angles: number; path: Point[]; next: number; phase: number; speed: number; wait: number; stuck: number; avatar: ReturnType<AvatarKit['create']> }
const directions = Array.from({length:16},(_,i) => i*Math.PI/8)
const offset = ([x,z]: Point, radians: number, meters: number): Point => [x+Math.sin(radians)*meters,z-Math.cos(radians)*meters]
const dialogue = [
  '“I like walking past the Lecture Hall Complex in the afternoon.”',
  '“The paths are quieter after the sun goes down.”',
  '“There’s a simulated football practice area by the athletics grounds.”',
]

export class CampusActivities {
  private targets: Target[] = []
  private walkers: Walker[] = []
  private scenery = new T.Group()
  private clock = 0
  private cafeGuests: {point:Point;avatar:ReturnType<AvatarKit['create']>}[] = []
  private readyAt = 0
  private ball?: { mesh: T.Mesh; goal: Point; axis: number; start: Point; point: Point; velocity: Point; score: number; radius: number }
  seated?: { point: Point; heading: number }
  readonly spawns = new Map<string,{point:Point; heading:number; label:string}>()
  crowds = true
  scoreMessage = ''
  destination?: Place
  private landmark?: Place
  constructor(private session: PlaySession, private kit: AvatarKit, campus: Campus, graph: WalkingGraph) {
    session.root.add(this.scenery)
    this.landmark = campus.places.find(p=>p.id==='relation/19120455' && !p.restricted)
    const places = ['way/44408525','node/3636402007','way/1232285506']
      .map(id => campus.places.find(p => p.id === id))
    for (const [i,place] of places.entries()) {
      if (!place || place.restricted) continue
      const raw = place.category==='greenery' && session.world.valid(session.project.toLocal(place.point),.45) ? place.point : graph.walkStart({type:'place',place})
      if (!raw) continue
      const heading = graph.streetHeading(raw,place.point)
      const spawn = session.world.safe(session.project.toLocal(raw))
      if (!spawn) continue
      this.spawns.set(place.id,{point:spawn,heading,label:place.name})
      this.buildStop(place,spawn,heading,i)
      this.addWalkers(graph,spawn,heading,i)
    }
    const crowdHubs = ['relation/19120455','way/272259457','way/272261119','way/351840871',
      'way/358870961','way/543282135','relation/5275220','way/358765528','node/301037272']
    for (const [i,id] of crowdHubs.entries()) {
      const place = campus.places.find(p=>p.id===id && !p.restricted)
      if (!place) continue
      const near = graph.walkStart({type:'place',place})
      if (!near) continue
      this.addWalkers(graph,session.project.toLocal(near),graph.streetHeading(near,place.point),i+3,3,true)
    }
    this.addWaterPoint(campus,graph)
    const pitch = campus.areas.find(a => a.sport === 'soccer')
    if (pitch) {
      const rings = polygons(pitch.geometry)[0].map(r => r.map(session.project.toLocal))
      const box = bounds(rings[0]), axis = box.width >= box.depth ? Math.PI/2 : 0
      const start = box.center, goal = offset(start,axis,8)
      if (this.fits(start,axis,0,2,1) && this.fits(goal,axis,0,3.5,1) && polygonContains(goal,rings) && polygonContains(start,rings)) {
        const group = this.set(goal,axis)
        const side = axis+Math.PI/2
        session.world.addBarrier([offset(goal,side,-1.45),offset(goal,side,1.45)],.055,1.55,'football-practice-net')
        for (const x of [-1.45,1.45]) this.kit.part(group,'#e9e6d9',[.09,1.5,.09],[x,.75,0])
        this.kit.part(group,'#e9e6d9',[2.98,.09,.09],[0,1.5,0])
        for (let i = -7; i <= 7; i++) this.kit.part(group,'#aaa799',[.015,1.51,.014],[i*.2,.75,-.028])
        for (let i = 1; i < 7; i++) this.kit.part(group,'#aaa799',[2.9,.014,.012],[0,i*.22,-.032])
        const mesh = this.kit.part(this.scenery,'#eee8d5',[.44,.44,.44],[start[0],(session.world.ground(start) ?? 0)+.22,start[1]],true)
        for (let i=0;i<4;i++) this.kit.part(mesh,'#384844',[.38,.18,.35],[Math.sin(i*1.57)*.40,.24,Math.cos(i*1.57)*.4],true)
        this.ball = {mesh,start,goal,axis,point:start,velocity:[0,0],score:0,radius:10}
        const arrival = offset(start,axis+Math.PI,2.1)
        if (session.world.valid(arrival)) this.spawns.set('soccer',{point:arrival,heading:axis,label:'Football practice'})
      }
    }
  }
  private set(point: Point, heading: number) {
    const group = new T.Group()
    group.position.set(point[0],this.session.world.ground(point) ?? .12,point[1])
    group.rotation.y = -heading
    this.scenery.add(group)
    return group
  }
  private fits(point: Point, heading: number, forward: number, width: number, depth: number) {
    const world = this.session.world
    const p = offset(point,heading,forward)
    for (const side of [-1,0,1]) for (const end of [-1,0,1]) {
      if (!world.valid(offset(offset(p,heading,end*depth/2),heading+Math.PI/2,side*width/2),.23)) return false
    }
    return true
  }
  private buildStop(place: Place, spawn: Point, heading: number, kind: number) {
    let point: Point | undefined, angle = heading
    for (const d of [3.3,4.5,5.5,7]) {
      for (const direction of directions) {
        const p = offset(spawn,heading+direction,d)
        const facing = Math.atan2(spawn[0]-p[0],p[1]-spawn[1])
        if (!this.fits(p,facing,0,2,.8) || !this.fits(p,facing,.8,1.1,.7)) continue
        point = p
        angle = facing
        break
      }
      if (point) break
    }
    if (!point) return
    const p = point, bench = this.set(p,angle)
    const wood = '#a67f54', metal = '#444e48'
    for (const x of [-.69,.69]) {
      this.kit.part(bench,metal,[.075,.47,.42],[x,.22,.02])
      this.kit.part(bench,metal,[.064,.8,.075],[x,.43,.19])
    }
    for (const z of [-.17,-.04,.09,.21]) this.kit.part(bench,wood,[1.75,.06,.105],[0,.45,z])
    for (const y of [.62,.75,.88]) this.kit.part(bench,wood,[1.75,.082,.055],[0,y,.22])
    for (const x of [-.57,0,.57]) this.session.world.addCylinder(offset(p,angle+Math.PI/2,x),.25,.92)
    const front = offset(p,angle,.55)
    const sitPoint = offset(p,angle,.12)
    this.targets.push({id:place.id+'/seat',point:front,radius:2.5,label:'Sit on bench',action:() => {
      this.seated = {point:sitPoint,heading:angle}
      this.session.motor?.stop()
      return 'Seated. Use Interact to stand.'
    }})
    if (kind === 1) this.addCafe(p,angle)
    if (kind === 2) this.addPlanter(p,angle)
    const signPoint = offset(p,angle+Math.PI/2,1.6)
    if (!this.session.world.valid(signPoint,.50)) return
    const sign = this.set(signPoint,angle)
    this.kit.part(sign,metal,[.085,1.35,.085],[0,.675,0])
    this.kit.part(sign,kind === 1 ? '#803e34' : '#506857',[.58,.32,.07],[0,1.29,0])
    for (const y of [1.24,1.31,1.38]) this.kit.part(sign,'#d6cdad',[.35,.018,.012],[-.02,y,-.04])
    this.session.world.addCylinder(signPoint,.16,1.49)
    this.targets.push({id:place.id+'/sign',point:offset(signPoint,angle,.26),radius:2.7,
      label:kind === 1 ? 'Order simulated chai' : this.landmark ? 'Sign · Route to Lecture Hall Complex' : 'Inspect campus sign',
      action:() => {
        if (kind === 1) return 'Simulated café menu · chai, coffee and lime soda. You picked a chai.'
        if (!this.landmark) return place.name+' · Mapped campus landmark.'
        this.destination = this.landmark
        return 'Destination set · '+this.landmark.name
      }})
  }
  private addCafe(near: Point, angle: number) {
    const options = directions.map(direction => offset(near,angle+direction,4.7))
    const point = options.find(p => this.fits(p,angle,0,3.1,2.9))
      ?? options.find(p=>this.fits(p,angle,0,3.4,3.2))
    if (!point) return
    const g = this.set(point,angle)
    const wood = '#a88461', steel = '#535e56'
    this.kit.part(g,steel,[.10,.75,.10],[0,.38,0])
    this.kit.part(g,wood,[1.15,.09,.81],[0,.76,0])
    this.kit.part(g,steel,[.62,.045,.53],[0,.045,0])
    this.kit.part(g,steel,[.025,1.53,.025],[0,1.47,0])
    this.kit.part(g,'#b37553',[2.26,.19,1.85],[0,2.22,0],true)
    for (const side of [-1,1]) {
      this.kit.part(g,wood,[.46,.055,.45],[side*.92,.44,0])
      this.kit.part(g,wood,[.055,.41,.43],[side*1.14,.65,0])
      for (const z of [-.16,.16]) for (const x of [.76,1.07]) this.kit.part(g,steel,[.032,.42,.032],[side*x,.22,z])
      this.session.world.addCylinder(offset(point,angle+Math.PI/2,side*.94),.31,.91)
      const avatar = this.kit.create(side<0 ? 2 : 1)
      avatar.root.position.set(side*.94,0,0)
      avatar.root.rotation.y = side*Math.PI/2
      g.add(avatar.root)
      this.cafeGuests.push({point,avatar})
    }
    this.session.world.addCylinder(point,.48,2.33)
  }
  private addPlanter(near: Point, heading: number) {
    const point = directions.map(a=>offset(near,heading+a,2.8)).find(p =>
      this.fits(p,heading,0,1.2,1))
    if (!point) return
    const root = this.set(point,heading)
    this.kit.part(root,'#9e785d',[1.14,.40,.82],[0,.22,0])
    this.kit.part(root,'#574f35',[1.02,.07,.73],[0,.43,0])
    for (let i=0;i<4;i++) {
      this.kit.part(root,i%2 ? '#6b7b47' : '#7d8b55',[.39,.34,.68],[i*.23-.35,.58,0],true)
      this.kit.part(root,i%2 ? '#d3a391' : '#cf8b78',[.095,.065,.11],[i*.23-.35,.75,.07],true)
    }
    this.session.world.addCylinder(point,.54,.7)
  }
  private addWaterPoint(campus: Campus, graph: WalkingGraph) {
    const place = campus.places.find(p => p.amenity==='drinking_water' && !p.buildingId && !p.restricted && this.session.world.valid(this.session.project.toLocal(p.point),.7))
    if (!place) return
    const point = this.session.project.toLocal(place.point)
    const heading = graph.streetHeading(place.point,campus.origin)
    const root = this.set(point,heading)
    this.kit.part(root,'#626e65',[.44,.89,.32],[0,.45,0])
    this.kit.part(root,'#b8c4c0',[.46,.09,.40],[0,.91,-.03])
    this.kit.part(root,'#8c9d97',[.045,.17,.05],[.14,.99,.03])
    this.session.world.addCylinder(point,.27,1.1)
    this.targets.push({id:place.id+'/water',point:offset(point,heading,.35),label:'Drink water',radius:2.4,action:()=> 'Drank water in the simulation.'})
  }
  private addWalkers(graph: WalkingGraph, spawn: Point, heading: number, seed: number, limit=4, nearHub=false) {
    const geo = this.session.project.toGeo
    const local = this.session.project.toLocal
    const candidates: Point[] = []
    for (const d of [16,26,40,55]) for (const a of directions.filter((_,i)=>i%2===0)) {
      if (candidates.length >= limit) break
      const snap = graph.walkStart({type:'point',point:geo(offset(spawn,heading+a,d)),maxGap:8})
      if (!snap) continue
      const p = local(snap)
      if (distance(p,spawn) < 12 || candidates.some(other => distance(p,other)<8)) continue
      const result = graph.route({type:'point',point:geo(spawn),maxGap:6},{type:'point',point:snap,maxGap:4})
      if (!('route' in result) || result.route.length < 12 || result.route.length > 85) continue
      const path = result.route.points.map(local)
      if (path.length < 2) continue
      candidates.push(p)
      const phase = candidates.length-1
      let nextIndex = 1
      let anchor = path.at(-1)!
      if (nearHub) {
        let remaining = 5+phase*4
        for (let i=1;i<path.length;i++) {
          const length = distance(path[i-1],path[i])
          if (length > 0 && (remaining < length || i===path.length-1)) {
            anchor = lerp(path[i-1],path[i],Math.min(.9,remaining/length))
            nextIndex = i
            break
          }
          remaining -= length
        }
      } else path.reverse()
      if (this.walkers.some(w=>distance(w.point,anchor)<2.5)) continue
      const start = this.session.world.safe(anchor,2)
      if (!start) continue
      const avatar = this.kit.create((seed+phase+1)%3)
      this.scenery.add(avatar.root)
      avatar.root.visible = false
      const walker = { point:start,traveled:0,angles:heading,path,next:nextIndex,phase:phase+seed*4,speed:1.1+phase*.16,wait:phase*.4,stuck:0,avatar }
      this.walkers.push(walker)
      const target: Target = {id:'student/'+walker.phase,get point() { return walker.point },radius:3,label:'Greet student',action:() => {
        const player = this.session.motor!
        walker.wait = 3.5
        walker.angles = Math.atan2(player.point[0]-walker.point[0],walker.point[1]-player.point[1])
        return dialogue[walker.phase%dialogue.length]
      }}
      this.targets.push(target)
    }
  }
  debug() {
    return {
      seats:this.targets.filter(t=>t.id.endsWith('/seat')).map(t=>t.point),
      students:this.walkers.filter(w=>w.avatar.root.visible).map(w=>({point:w.point,id:w.phase})),
      ball:this.ball && {point:this.ball.point,score:this.ball.score},
    }
  }
  public target() {
    const player = this.session.motor
    if (!player) return undefined
    if (this.seated) return {label:'Stand up',action:() => {
      this.seated = undefined
      return 'Standing.'
    }}
    const ball = this.ball
    if (ball && distance(player.point,ball.point)<1.9 && this.session.world.sight(player.point,ball.point,.47)) {
      return {label:'Kick football',action:() => {
        const angle = this.session.heading
        ball.velocity = [Math.sin(angle)*9,-Math.cos(angle)*9]
        return 'Football practice · Aim with the camera.'
      }}
    }
    let closest: Target | undefined, gap = Infinity
    for (const item of this.targets) {
      if (item.id.startsWith('student/')) {
        const student = this.walkers.find(w => 'student/'+w.phase === item.id)
        if (!student?.avatar.root.visible) continue
      }
      const d = distance(player.point,item.point)
      if (d >= gap || d > item.radius || !this.session.world.sight(player.point,item.point,1.18)) continue
      const facing = Math.atan2(item.point[0]-player.point[0],player.point[1]-item.point[1])
      if (d > .7 && Math.cos(facing-this.session.heading) < -.15) continue
      gap = d
      closest = item
    }
    return closest
  }
  interact() {
    if (this.clock < this.readyAt) return ''
    const target = this.target()
    if (!target) return ''
    this.readyAt = this.clock+.4
    return target.action()
  }
  cancel() { this.seated = undefined; this.destination = undefined }
  update(dt: number, atmosphere: {night:boolean; rain:boolean; low:boolean; hour:number}) {
    this.clock += dt
    const player = this.session.motor!
    const afternoon = atmosphere.hour>=11 && atmosphere.hour<18
    const budget = !this.crowds ? 0 : atmosphere.night || atmosphere.rain || atmosphere.low ? 4 : afternoon ? 12 : 8
    const neighbors = new Map<string,Walker[]>()
    const active = this.walkers.filter(w=>distance(w.point,player.point)<105)
      .sort((a,b)=>distance(a.point,player.point)-distance(b.point,player.point)).slice(0,budget)
    const activeSet = new Set(active)
    for (const w of this.walkers) w.avatar.root.visible = activeSet.has(w)
    for (const w of active) {
      const key = Math.floor(w.point[0]/3)+','+Math.floor(w.point[1]/3)
      const list = neighbors.get(key) ?? []
      list.push(w)
      neighbors.set(key,list)
    }
    for (const w of active) {
      let speed = 0
      if (w.wait > 0) w.wait -= dt
      else {
        const target = w.path[w.next]
        const d = distance(w.point,target)
        if (d < .48 || w.stuck > 3) {
          w.stuck = 0
          if (w.next === w.path.length-1) {
            w.path.reverse()
            w.next = 1
            w.wait = 1.4+(w.phase%4)*.18
          } else w.next++
        } else {
          let dx = (target[0]-w.point[0])/d, dz = (target[1]-w.point[1])/d
          const gx = Math.floor(w.point[0]/3), gz = Math.floor(w.point[1]/3)
          const avoid = (p: Point) => {
            const gap = distance(p,w.point)
            if (gap > .02 && gap < 1.5) {
              dx += (w.point[0]-p[0])/gap*(1.5-gap)
              dz += (w.point[1]-p[1])/gap*(1.5-gap)
            }
          }
          avoid(player.point)
          for (let x=gx-1;x<=gx+1;x++) for (let z=gz-1;z<=gz+1;z++) {
            for (const other of neighbors.get(x+','+z) ?? []) if (other !== w) avoid(other.point)
          }
          const scale = w.speed*dt/Math.max(1,Math.hypot(dx,dz))
          const next = this.session.world.slide(w.point,dx*scale,dz*scale)
          const traveled = distance(next,w.point)
          w.traveled += traveled
          speed = traveled/dt
          if (speed > .08) w.angles = turn(w.angles,Math.atan2(next[0]-w.point[0],w.point[1]-next[1]),dt*8)
          w.stuck = speed < .08 ? w.stuck+dt : 0
          w.point = next
        }
      }
      w.avatar.root.position.set(w.point[0],this.session.world.ground(w.point) ?? 0,w.point[1])
      w.avatar.root.rotation.y = -w.angles
      w.avatar.pose(w.traveled+w.phase,speed,false,0,0,this.clock,false,w.wait > 2.5)
    }
    for (const [i,guest] of this.cafeGuests.entries()) {
      guest.avatar.root.visible = budget>4 && distance(guest.point,player.point)<65
      if (guest.avatar.root.visible) guest.avatar.pose(0,0,false,0,0,this.clock+i,true,Math.sin(this.clock*(.6+i*.13)+i)> .89)
    }
    this.updateBall(dt)
  }
  private updateBall(dt: number) {
    const ball = this.ball
    if (!ball || Math.hypot(...ball.velocity) < .03) return
    const next: Point = [ball.point[0]+ball.velocity[0]*dt,ball.point[1]+ball.velocity[1]*dt]
    const depth = (p: Point) => (p[0]-ball.goal[0])*Math.sin(ball.axis)-(p[1]-ball.goal[1])*Math.cos(ball.axis)
    const sideways = Math.abs((next[0]-ball.goal[0])*Math.cos(ball.axis)+(next[1]-ball.goal[1])*Math.sin(ball.axis))
    if (depth(ball.point)<-.30 && depth(next)>=-.30 && sideways<1.2) {
      ball.score++
      this.scoreMessage = 'Goal! Football practice score: '+ball.score
      ball.point = ball.start
      ball.velocity = [0,0]
    } else if (distance(next,ball.start)>ball.radius || !this.session.world.valid(next,.22)) {
      ball.point = ball.start
      ball.velocity = [0,0]
      this.scoreMessage = 'Ball reset to the practice mark.'
    } else {
      const damping = Math.exp(-dt*.25)
      ball.point = next
      ball.velocity = [ball.velocity[0]*damping,ball.velocity[1]*damping]
      ball.mesh.rotation.x += Math.hypot(...ball.velocity)*dt*3
    }
    ball.mesh.position.set(ball.point[0],(this.session.world.ground(ball.point) ?? .17)+.22,ball.point[1])
  }
}
