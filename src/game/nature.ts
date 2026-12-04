import * as T from 'three'
import type { Campus, Point } from '../data.ts'
import type { AvatarKit } from './avatar.ts'
import type { PlaySession } from './session.ts'

const skyMaterial = () => new T.ShaderMaterial({
  side:T.BackSide, depthWrite:false, fog:false,
  uniforms:{clock:{value:0},night:{value:0},cloud:{value:.3}},
  vertexShader:`
    varying vec3 direction;
    void main() {
      direction = position;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.);
    }
  `,
  fragmentShader:`
    varying vec3 direction;
    uniform float clock, night, cloud;
    float hash(vec2 p) { return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
    float noise(vec2 p) {
      vec2 i=floor(p), f=fract(p);
      vec2 u=f*f*(3.-2.*f);
      return mix(mix(hash(i),hash(i+vec2(1.,0.)),u.x),mix(hash(i+vec2(0.,1.)),hash(i+vec2(1.)),u.x),u.y);
    }
    void main() {
      vec3 d=normalize(direction);
      float h=max(0.,d.y);
      vec3 base=mix(vec3(.70,.80,.85),vec3(.24,.49,.69),smoothstep(0.,.85,h));
      vec3 dark=mix(vec3(.16,.20,.29),vec3(.025,.045,.11),smoothstep(0.,.85,h));
      vec2 p=d.xz/(h+.20)*3.9+vec2(clock*.012,clock*.003);
      float shape=noise(p)*.60+noise(p*2.05)*.26+noise(p*4.4)*.14;
      float cover=smoothstep(.70-cloud*.27,.86-cloud*.22,shape)*smoothstep(.025,.24,h);
      vec3 day=mix(base, mix(vec3(.78,.81,.79),vec3(.92,.94,.93),shape),cover);
      vec2 az=vec2(atan(d.z,d.x),asin(d.y));
      vec2 cell=az*110.;
      float stars=step(.994,hash(floor(cell)))*(1.-smoothstep(.04,.16,length(fract(cell)-.5)))*smoothstep(.14,.5,h)*(1.-cover);
      float moon=smoothstep(.99920,.99954,dot(d,normalize(vec3(.45,.46,-.75))));
      vec3 nocturnal=mix(dark,vec3(.17,.22,.32),cover*.6)+stars*.58+moon*vec3(.66,.65,.52);
      gl_FragColor=vec4(mix(day,nocturnal,night),1.);
      #include <colorspace_fragment>
    }
  `,
})

export class PlayNature {
  private sky = new T.Mesh(new T.SphereGeometry(790,28,16),skyMaterial())
  private birds: {root:T.Group;wings:T.Group[]}[] = []
  private animals: {root:T.Group; legs:T.Group[]; tail:T.Mesh; head:T.Group; point:Point; home:Point; heading:number}[] = []
  constructor(private play: PlaySession, kit: AvatarKit, campus: Campus) {
    this.sky.frustumCulled = false
    this.sky.renderOrder = -30
    play.root.add(this.sky)
    const makePart = (parent: T.Object3D,color: string,size: number[],p: number[],smooth=true) => kit.part(parent,color,size,p,smooth)
    for (let i=0;i<6;i++) {
      const root = new T.Group()
      makePart(root,'#343d3e',[.39,.19,.57],[0,0,0])
      makePart(root,'#474f4b',[.19,.20,.21],[0,.026,-.28])
      const wings = [-1,1].map(side => {
        const g = new T.Group()
        root.add(g)
        makePart(g,'#3c4545',[.70,.08,.31],[side*.29,0,.04]).rotation.y = side*.25
        makePart(g,'#303737',[.36,.058,.19],[side*.73,0,.21]).rotation.y = side*.48
        return g
      })
      makePart(root,'#343d3e',[.24,.07,.28],[0,0,.35],false)
      play.root.add(root)
      this.birds.push({root,wings})
    }
    const garden = play.activities?.spawns.get('way/1232285506')
    const cafe = play.activities?.spawns.get('node/3636402007')
    for (const [i,spot] of [garden,cafe].entries()) {
      if (!spot) continue
      const near: Point = [spot.point[0]+1.7,spot.point[1]+2.7]
      const safe = play.world.safe(near,3)
      if (!safe) continue
      const size = i ? .58 : 1, fur = i ? '#77766e' : '#ac8157', markings = i ? '#c5baac' : '#d4ad82'
      const root = new T.Group()
      root.scale.setScalar(size)
      makePart(root,fur,[.30,.38,.62],[0,.39,0])
      makePart(root,markings,[.27,.31,.31],[0,.39,-.23])
      const head = new T.Group()
      head.position.set(0,.53,-.28)
      root.add(head)
      makePart(head,fur,[.245,.245,.275],[0,.041,-.027])
      makePart(head,markings,[.17,.11,i ? .11 : .21],[0,-.005,-.145])
      makePart(head,'#3b3630',[.094,.057,.072],[0,.012,i ? -.195 : -.242])
      for (const side of [-1,1]) {
        const ear = makePart(head,fur,i ? [.065,.13,.055] : [.082,.21,.085],[side*.104,i ? .153 : .064,-.015],!i)
        ear.rotation.z = side*(i ? -.20 : .32)
      }
      const legs = [-1,1].flatMap(side => [-1,1].map(end => {
        const hinge = new T.Group()
        hinge.position.set(side*.103,.30,end*.21)
        root.add(hinge)
        makePart(hinge,fur,[.095,.29,.088],[0,-.117,0])
        makePart(hinge,markings,[.102,.07,.136],[0,-.259,-.027])
        return hinge
      }))
      const tail = makePart(root,fur,[.095,.10,i ? .45 : .34],[0,.48,.37])
      play.root.add(root)
      this.animals.push({root,head,legs,tail,point:safe,home:safe,heading:0})
    }
    this.flightHeight = Math.max(45,...campus.buildings.map(b=>b.heightM*1.28+17))
  }
  private flightHeight: number
  private flightAnchor?: Point
  update(dt:number,time:number,camera:T.PerspectiveCamera) {
    this.sky.position.copy(camera.position)
    this.sky.material.uniforms.clock.value = this.play.naturalMotion ? time : 0
    const state = this.play.atmosphere
    this.sky.material.uniforms.night.value = state.night ? 1 : 0
    this.sky.material.uniforms.cloud.value = state.rain ? .94 : state.cloudy ? .70 : .31
    const player = this.play.motor!
    const enabled = this.play.wildlife && this.play.naturalMotion
    for (const [i,bird] of this.birds.entries()) {
      bird.root.visible = enabled && !state.rain && !state.night && (!state.low || i<3)
      if (!bird.root.visible) continue
      this.flightAnchor ??= player.point
      const a = time*.077-i*.11
      const x = this.flightAnchor[0]+Math.sin(a)*94+i*2
      const z = this.flightAnchor[1]-Math.cos(a)*94-i*3
      bird.root.position.set(x,this.flightHeight+Math.sin(a*1.3+i)*4,z)
      bird.root.rotation.y = -Math.atan2(Math.cos(a),-Math.sin(a))
      bird.wings.forEach((wing,j) => { wing.rotation.z = (j ? 1 : -1)*(Math.sin(time*13-i*.65)*.6+.12) })
    }
    for (const [i,a] of this.animals.entries()) {
      const gap = Math.hypot(a.point[0]-player.point[0],a.point[1]-player.point[1])
      a.root.visible = enabled && gap<70
      if (!a.root.visible) continue
      const roaming = !state.rain && Math.sin(time*.40-i*1.6)>-.22
      const angle = time*.20+i
      const target: Point = gap < 2
        ? [a.point[0]+(a.point[0]-player.point[0])*1.5,a.point[1]+(a.point[1]-player.point[1])*1.5]
        : [a.home[0]+Math.cos(angle)*3,a.home[1]+Math.sin(angle)*3]
      const dx = target[0]-a.point[0], dz = target[1]-a.point[1]
      const len = Math.hypot(dx,dz)
      let stride = 0
      if ((roaming || gap<2) && len>.2 && dt>0) {
        const scale = Math.min(1,dt*.83/len)
        const next = this.play.world.slide(a.point,dx*scale,dz*scale,.18)
        stride = Math.hypot(next[0]-a.point[0],next[1]-a.point[1])/dt
        if (stride>.05) a.heading = Math.atan2(next[0]-a.point[0],a.point[1]-next[1])
        a.point = next
      }
      a.root.position.set(a.point[0],this.play.world.ground(a.point) ?? .12,a.point[1])
      a.root.rotation.y = -a.heading
      a.legs.forEach((leg,j) => { leg.rotation.x = Math.sin(time*9+(j===0||j===3 ? 0 : Math.PI))*.5*stride })
      a.tail.rotation.y = Math.sin(time*(i ? 1.2 : 3.4))*.31
      a.head.rotation.x = stride>.05 ? .15 : .24+Math.sin(time*1.2+i)*.22
    }
  }
  resetFlight() { this.flightAnchor = undefined }
  dispose() { this.sky.geometry.dispose(); this.sky.material.dispose() }
}
