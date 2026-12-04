import * as T from 'three'

export const avatars = [
  { name:'Indigo', skin:'#aa7252', shirt:'#405878', pants:'#434645', hair:'#2b2426', bag:'#ab7447' },
  { name:'Olive', skin:'#764832', shirt:'#738068', pants:'#333c46', hair:'#201d20', bag:'#bc9056' },
  { name:'Terracotta', skin:'#cb9878', shirt:'#9d594d', pants:'#485859', hair:'#46322b', bag:'#465466' },
]

export class AvatarKit {
  private box = new T.BoxGeometry()
  private round = new T.SphereGeometry(.5, 9, 6)
  private materials = new Map<string,T.MeshLambertMaterial>()
  private shade = new T.MeshBasicMaterial({color:'#2b3025',transparent:true,opacity:.26,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-1})
  private disc = new T.CircleGeometry(1,16)
  part(parent: T.Object3D, color: string, size: number[], at: number[], rounded = false) {
    let material = this.materials.get(color)
    if (!material) {
      material = new T.MeshLambertMaterial({color})
      this.materials.set(color,material)
    }
    const mesh = new T.Mesh(rounded ? this.round : this.box,material)
    mesh.scale.set(size[0],size[1],size[2])
    mesh.position.set(at[0],at[1],at[2])
    parent.add(mesh)
    return mesh
  }
  create(index: number) {
    const a = avatars[index] ?? avatars[0]
    const root = new T.Group(), body = new T.Group()
    root.add(body)
    const shade = new T.Mesh(this.disc,this.shade)
    shade.rotation.x = -Math.PI/2
    shade.scale.set(.40,.29,1)
    shade.position.y = .012
    root.add(shade)
    const part = (parent: T.Object3D,color: string,size: number[],at: number[],round = false) => this.part(parent,color,size,at,round)
    part(body,a.shirt,[.43,.54,.28],[0,1.11,0],true)
    part(body,a.pants,[.32,.19,.22],[0,.88,0],true)
    part(body,a.skin,[.12,.15,.12],[0,1.38,0],true)
    const head = new T.Group()
    head.position.set(0,1.55,0)
    body.add(head)
    part(head,a.skin,[.24,.29,.24],[0,0,0],true)
    part(head,a.hair,[.256,.19,.25],[0,.075,.016],true)
    part(head,a.hair,[.225,index === 1 ? .11 : .22,.14],[0,.004,.067],true)
    for (const side of [-1,1]) {
      part(head,a.skin,[.047,.066,.047],[side*.113,-.013,.007],true)
      part(head,'#292226',[.021,.022,.012],[side*.042,.008,-.111],true)
      part(body,a.bag,[.035,.32,.024],[side*.10,1.17,-.106])
    }
    part(body,a.bag,[.32,.40,.19],[0,1.12,.173],true)
    part(body,'#484239',[.22,.09,.052],[0,1.018,.259],true)
    const makeLimb = (x: number,y: number) => {
      const joint = new T.Group()
      joint.position.set(x,y,0)
      body.add(joint)
      return joint
    }
    const legs = [-1,1].map(side => {
      const hip = makeLimb(side*.095,.85), shin = new T.Group()
      shin.position.y = -.36
      hip.add(shin)
      part(hip,a.pants,[.151,.43,.16],[0,-.16,0],true)
      part(shin,a.pants,[.123,.43,.13],[0,-.18,.008],true)
      part(shin,'#353633',[.126,.106,.245],[0,-.434,-.051],true)
      return { hip, shin }
    })
    const arms = [-1,1].map(side => {
      const joint = makeLimb(side*.197,1.30)
      part(joint,a.shirt,[.149,.255,.162],[side*.028,-.089,0],true)
      part(joint,a.skin,[.099,.24,.101],[side*.044,-.263,-.014],true)
      part(joint,a.skin,[.102,.108,.096],[side*.044,-.391,-.024],true)
      return joint
    })
    return {
      root, body,
      pose(distance: number,speed: number,air: boolean,vertical: number,land: number,time: number,seated = false,wave = false) {
        const phase = distance*Math.PI*1.65
        const amount = Math.min(.86,speed*.26)
        body.position.y = seated ? -.35 : air ? 0 : Math.abs(Math.sin(phase)) * amount*.045 - land*.28
        body.rotation.x = seated ? -.08 : -Math.min(.16,speed*.028)
        legs.forEach(({hip,shin},i) => {
          const stride = Math.sin(phase+i*Math.PI)
          hip.rotation.x = seated ? 1.45 : air ? -.32+i*.39 : stride*amount
          shin.rotation.x = seated ? -1.5 : air ? vertical > 0 ? .82 : .27 : Math.max(0,-stride)*amount*.78
          arms[i].rotation.x = seated ? .66 : air ? .65 : -stride*amount*.75
          arms[i].rotation.z = (i ? 1 : -1) * (air ? .29 : .09)
        })
        if (wave) {
          arms[1].rotation.z = 2.6+Math.sin(time*12)*.23
          arms[1].rotation.x = -.35
        }
        head.rotation.y = amount < .03 ? Math.sin(time*1.2)*.075 : 0
      },
    }
  }
  dispose() {
    this.box.dispose()
    this.round.dispose()
    this.disc.dispose()
    this.shade.dispose()
    this.materials.forEach(m => m.dispose())
  }
}
