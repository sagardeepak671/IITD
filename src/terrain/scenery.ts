import * as T from 'three'
import type { Point, Campus } from '../data.ts'
import { distance, lerp, nearestOnSegment, projection } from '../geo.ts'
import { barrierDimensions, type Feature, type TreeAnchor } from './landscape.ts'
import type { GroundHeight } from './heightfield.ts'

export type LandscapeCollider = {id:string; point:Point; end?:Point; radius:number; height:number}
export function addLandscape(scene:T.Scene,campus:Campus,features:Feature[],trees:TreeAnchor[],ground:GroundHeight,material:(day:string,night:string)=>T.Material) {
  const local=projection(campus.origin).toLocal
  const paths=campus.paths.filter(p=>!p.tunnel && !Number(p.layer)).map(p=>p.points.map(local))
  const colliders: LandscapeCollider[] = []
  const box=new T.BoxGeometry(), trunk=new T.CylinderGeometry(.58,1,1,7), leaves=new T.IcosahedronGeometry(1,1)
  const colors: Record<string,[string,string]> = {
    bark:['#786443','#494638'], leaf:['#658149','#344b35'], paleLeaf:['#82964f','#45553b'], stone:['#999288','#635e63'],
    brick:['#9f7462','#67504c'], steel:['#56675e','#434d52'], wood:['#a28766','#69594f'],
    paint:['#ece3c9','#a7a6a0'], sign:['#2e5d53','#36534a'], glass:['#6e9fa5','#4d6a79'],
  }
  const batches=new Map<string,{geo:T.BufferGeometry; color:string; matrices:T.Matrix4[]; layer:T.Object3D}>()
  const transform=new T.Object3D()
  const inferred = new T.Group(), barriers = new T.Group()
  scene.add(inferred,barriers)
  let layer: T.Object3D = scene
  const part=(p:Point,y:number,w:number,h:number,d:number,color:string,angle=0,geometry:T.BufferGeometry=box)=>{
    const key=geometry.uuid+color+layer.uuid
    let batch=batches.get(key)
    if (!batch) { batch={geo:geometry,color,matrices:[],layer}; batches.set(key,batch) }
    transform.position.set(p[0],y,p[1])
    transform.scale.set(w,h,d)
    transform.rotation.set(0,angle,0)
    transform.updateMatrix()
    batch.matrices.push(transform.matrix.clone())
  }
  const placed:Record<string,number>={}
  const counted=(kind:string)=>{placed[kind]=(placed[kind] ?? 0)+1}
  const beam=(a:Point,b:Point,w:number,h:number,y:number,color:string)=>{
    const m=lerp(a,b,.5)
    part(m,ground(m)+y,w,h,distance(a,b)+.025,color,Math.atan2(b[0]-a[0],b[1]-a[1]))
  }
  for(const t of trees) {
    layer = t.confidence==='mapped' ? scene : inferred
    const y=ground(t.point), h=t.height, r=h*.36
    part(t.point,y+h*.30,t.radius,h*.60,t.radius,'bark',0,trunk)
    part(t.point,y+h*.73,r,r*.76,r*.88,'leaf',h,leaves)
    part([t.point[0]+.33,t.point[1]-.21],y+h*.88,r*.65,r*.66,r*.68,'paleLeaf',h*.3,leaves)
    if (t.confidence==='mapped') colliders.push({id:t.id,point:t.point,radius:t.radius,height:h*.60})
    counted(t.confidence==='mapped' ? 'mapped_tree' : 'inferred_tree')
  }
  for(const f of features) {
    const points=f.coordinates.map(local)
    const p=points[0], y=ground(p)
    layer = scene
    if (['wall','fence','hedge','retaining_wall'].includes(f.kind)) {
      layer = barriers
      const {radius,height}=barrierDimensions(f)
      for(let i=1;i<points.length;i++) {
        const a=points[i-1], b=points[i], length=distance(a,b)
        if (length<.025) continue
        const n=Math.ceil(length/(f.kind==='fence' ? 1.85 : 1))
        for(let j=0;j<n;j++) {
          const from=lerp(a,b,j/n),to=lerp(a,b,(j+1)/n)
          if (f.kind==='fence') {
            part(from,ground(from)+height/2,radius*2,height,radius*2,'steel')
            for(const h of [.22,.54,.90]) beam(from,to,.035,.045,height*h,'steel')
            const middle=lerp(from,to,.5)
            for(const t of [.18,.36,.64,.82]) part(lerp(from,to,t),ground(middle)+height*.53,.024,height*.79,.024,'steel')
          } else beam(from,to,radius*2,height+.10,height/2-.05,f.kind==='hedge' ? 'leaf' : f.tags.material==='brick' ? 'brick' : 'stone')
        }
        if (f.kind==='fence') part(b,ground(b)+height/2,radius*2,height,radius*2,'steel')
        colliders.push({id:f.id,point:a,end:b,radius,height})
      }
      counted(f.kind)
      continue
    }
    if (f.kind==='crossing') {
      let best={gap:Infinity,angle:0}
      for(const path of paths) for(let i=1;i<path.length;i++) {
        const a=path[i-1],b=path[i], gap=nearestOnSegment(p,a,b).gap
        if (gap<best.gap) best={gap,angle:Math.atan2(b[0]-a[0],b[1]-a[1])}
      }
      if(best.gap>7) continue
      for (let i=-3;i<=3;i++) {
        const a=best.angle+Math.PI/2
        const stripe:Point=[p[0]+Math.sin(a)*i*.58,p[1]+Math.cos(a)*i*.58]
        part(stripe,ground(stripe)+.095,.32,.017,1.65,'paint',best.angle)
      }
    } else if (f.kind==='bench') {
      for (const dx of [-.57,.57]) part([p[0]+dx,p[1]],y+.22,.052,.44,.32,'steel')
      for(const z of [-.15,0,.15]) part([p[0],p[1]+z],y+.46,1.51,.08,.12,'wood')
      for (const h of [.62,.76]) part([p[0],p[1]+.20],y+h,1.51,.10,.05,'wood')
      for(const dx of [-.55,0,.55]) colliders.push({id:f.id,point:[p[0]+dx,p[1]],radius:.21,height:.8})
    } else if (f.kind==='waste_basket') {
      part(p,y+.36,.35,.61,.37,'sign')
      part(p,y+.68,.39,.10,.40,'steel')
      colliders.push({id:f.id,point:p,radius:.19,height:.74})
    } else if (f.kind==='bicycle_parking') {
      for(const dx of [-.52,0,.52]) {
        for (const dz of [-.28,.28]) part([p[0]+dx,p[1]+dz],y+.29,.043,.59,.043,'steel')
        part([p[0]+dx,p[1]],y+.57,.044,.048,.60,'steel')
        colliders.push({id:f.id,point:[p[0]+dx,p[1]],radius:.16,height:.59})
      }
    } else if (f.kind==='fountain') {
      part(p,y+.20,1.16,.42,1.16,'stone',0,trunk)
      part(p,y+.415,.99,.025,.99,'glass',0,trunk)
      part(p,y+.54,.15,.25,.15,'steel')
      colliders.push({id:f.id,point:p,radius:1.16,height:.43})
    } else if (f.kind==='street_lamp' || f.kind==='bus_stop' || f.kind==='bollard') {
      const height = f.kind==='street_lamp' ? 4.8 : f.kind==='bus_stop' ? 2.05 : .88
      part(p,y+height/2,.07,height,.07,'steel',0,trunk)
      if (f.kind!=='bollard') part(p,y+height,f.kind==='bus_stop' ? .38 : .58,.23,.13,f.kind==='bus_stop'?'sign':'paint')
      colliders.push({id:f.id,point:p,radius:.07,height:height+.12})
    } else continue
    counted(f.kind)
  }
  for (const {geo,color,matrices,layer} of batches.values()) {
    // Each mesh owns one geometry for the existing renderer cleanup.
    const mesh=new T.InstancedMesh(geo.clone(),material(...colors[color]),matrices.length)
    matrices.forEach((m,i)=>mesh.setMatrixAt(i,m))
    mesh.receiveShadow=true
    mesh.computeBoundingSphere()
    layer.add(mesh)
  }
  for(const geo of [box,trunk,leaves])geo.dispose()
  return {colliders,placed,inferred,barriers}
}
