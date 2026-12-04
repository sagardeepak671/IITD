import type { GroundHeight } from '../terrain/heightfield.ts'
import { lectureHallSections, terraceFraction } from './landmark-volume.ts'
import { FacadeBatches } from './facades.ts'
import { footPath, pathWidth } from './palette.ts'
import { architecture } from './architecture.ts'
import * as T from 'three'
import { polygons, type Campus, type Point } from '../data.ts'
import { bounds, polygonContains, projection, lerp, nearestOnSegment } from '../geo.ts'

/** Illustrative facade bays and park planting. Mapped geometry anchors every layer. */
export function addCampusDetail(scene: T.Scene, campus: Campus, vertical: number, material: (day: string, night: string) => T.Material, anisotropy: number, ground: GroundHeight = ()=>0, bases: ReadonlyMap<string,number> = new Map(), knownTrees: Point[] = []) {
  const atlas = new FacadeBatches(anisotropy)
  const local = projection(campus.origin).toLocal
  let buildingBase: number | undefined
  const groups = new Map<string, { geometry: T.BufferGeometry; material: T.Material; matrices: T.Matrix4[] }>()
  function batch(name: string, geometry: T.BufferGeometry, day: string, night: string) {
    const matrices: T.Matrix4[] = []
    groups.set(name, {geometry, material: material(day, night), matrices})
    const transform = new T.Object3D()
    return (x: number, y: number, z: number, w: number, h: number, d: number, angle = 0) => {
      transform.position.set(x,y+(buildingBase ?? ground([x,z])),z)
      transform.scale.set(w,h,d)
      transform.rotation.y = angle
      transform.updateMatrix()
      matrices.push(transform.matrix.clone())
    }
  }
  const box = () => new T.BoxGeometry(1,1,1)
  const glass = batch('glazing',box(),'#51666b','#384959')
  const trim = batch('sills and cornices',box(),'#e7cfb3','#938273')
  const fins = batch('sunshades',box(),'#c69b76','#736762')
  const loggia = batch('balcony structure',box(),'#c1b099','#6f675f')
  const rail = batch('balcony railing',box(),'#727b78','#4d535a')
  const upperWing = batch('roof wings',box(),'#bdb39f','#6b6871')
  const coping = batch('coping',box(),'#e0d4bd','#88818a')
  const roofs = batch('roof structures',box(),'#979589','#555a63')
  for (const building of campus.buildings) {
    buildingBase = bases.get(building.id) ?? 0
    const height = building.heightM * vertical
    const profile = architecture(building)
    const sections = lectureHallSections(building)
    if(sections) {
      const [a,b]=sections.front.map(local)
      const span=Math.hypot(b[0]-a[0],b[1]-a[1])
      const axis:Point=[(b[0]-a[0])/span,(b[1]-a[1])/span]
      const side:Point=[-axis[1],axis[0]]
      const middle=lerp(a,b,.5)
      const rings=sections.upper.map(r=>r.map(local))
      if(polygonContains([middle[0]+side[0],middle[1]+side[1]],rings)) {
        side[0]*=-1
        side[1]*=-1
      }
      const bays=Math.ceil(span/4)
      const angle=-Math.atan2(axis[1],axis[0])
      for (const elevation of [height*.56,height*.77,height*.91]) {
        for(let bay=0;bay<bays;bay++){
          const center=lerp(a,b,(bay+.5)/bays)
          atlas.add({center,axis,side,elevation:elevation+buildingBase,width:span/bays*.83,height:height*.113,
            kind:'institutional',lit:bay%4===1})
        }
        trim(middle[0],elevation-height*.06,middle[1],span,.29,.55,angle)
      }
    }
    const seed = Number(building.id.split('/')[1]) || 0
    for (const polygon of polygons(building.geometry)) {
      const localRings = polygon.map(ring => ring.map(local))
      const roof = bounds(localRings[0])
      if (profile.steppedRoof) {
        const outer = localRings[0]
        const edges = outer.slice(1).map((b,i)=>({a:outer[i],b,length:Math.hypot(b[0]-outer[i][0],b[1]-outer[i][1])}))
        const longest = edges.sort((a,b)=>b.length-a.length)[0]
        if (longest?.length > 14) {
          const {a,b,length} = longest
          const x = (b[0]-a[0])/length, z = (b[1]-a[1])/length
          const rotation = -Math.atan2(z,x)
          const wingLength = Math.min(16,length*.24), wingDepth = 6
          for (const along of [.21,.5,.79]) {
            const edge = lerp(a,b,along)
            for (const direction of [-1,1]) {
              const [cx,cz] = [edge[0]-z*direction*7,edge[1]+x*direction*7]
              const fits = [-1,0,1].every(u=>[-1,0,1].every(v=>polygonContains([
                cx+x*wingLength/2*u-z*wingDepth/2*v, cz+z*wingLength/2*u+x*wingDepth/2*v,
              ],localRings)))
              if (!fits) continue
              upperWing(cx,height+1.63,cz,wingLength,2.3,wingDepth,rotation)
              coping(cx,height+2.86,cz,wingLength+.46,.25,wingDepth+.46,rotation)
              break
            }
          }
        }
      }
      if (profile.roofService && !profile.steppedRoof && !profile.roofPitch && roof.width > 9 && roof.depth > 9 && building.heightM > 5) {
        const size = Math.min(5, roof.width * .18, roof.depth * .18)
        const [x,z] = roof.center
        const fits = [-1,1].every(dx => [-1,1].every(dz =>
          polygonContains([x + dx*size,z + dz*size],localRings)))
        if (fits) roofs(x,height+1.17,z,size*1.5,1.38,size)
      }
      for (const ring of polygon) {
      const outline = ring.map(local)
      for (let i=1;i<outline.length;i++) {
        const a=outline[i-1], b=outline[i]
        const dx=b[0]-a[0], dz=b[1]-a[1], length=Math.hypot(dx,dz)
        if (length<2) continue
        const angle=-Math.atan2(dz,dx)
        const middle=lerp(a,b,.5)

        const floors=Math.max(1,Math.round(building.heightM/profile.floorHeight))
        const axis:Point = [dx/length,dz/length]
        const normal:Point = [-axis[1],axis[0]]
        const interior = polygonContains([middle[0]+normal[0]*.25,middle[1]+normal[1]*.25],localRings)
        const side:Point = interior ? [-normal[0],-normal[1]] : normal
        const bays=Math.floor(length/profile.bay)
        // The mapped southern arc corresponds to the curved glazed frontage in the campus tour.
        const frontArc = building.appearance==='lhc' && ring===polygon[0] &&
          [13,14,15,16,17,18,19].includes(i) && outline.length===26
        const lowered = Boolean(sections && ring===polygon[0] && i>=14 && i<=19)
        const wallHeight = lowered ? height*terraceFraction : height
        if (!profile.roofPitch) trim(middle[0],wallHeight+.45,middle[1],length,.36,.52,angle)
        if (frontArc) {
          glass(middle[0],height*.27,middle[1],length,height*.19,.43,angle)
          trim(middle[0],height*.37,middle[1],length,.4,1.28,angle)
          trim(middle[0],height*.17,middle[1],length,.36,1.08,angle)
        }
        if (profile.piers && bays >= 2) {
          for (let bay=1;bay<bays;bay++) {
            const [x,z]=lerp(a,b,bay/bays)
            trim(x,wallHeight/2+.48,z,.29,wallHeight,.64,angle)
          }
        }
        for (let floor=0;floor<floors;floor++) {
          const y=.48+height*(floor+.56)/floors
          if ((frontArc && y < height*.38) || (lowered && y > wallHeight-.65)) continue
          if (profile.ribbonWindows && length > 8) {
            const ribbonLength = length - 1.4
            for (let bay=0;bay<bays;bay++) {
              atlas.add({center:lerp(a,b,(bay+.5)/bays),axis,side,elevation:y+buildingBase,
                width:ribbonLength/bays-.21,height:1.37,kind:profile.look,lit:(seed+i+bay+floor*3)%7<2})
            }
            trim(middle[0], y+.81, middle[1], ribbonLength+.24, .18, .59, angle)
            continue
          }
          const depth = profile.galleryDepth
          if (depth && floor > 0 && bays >= 2) {
            const slabY = .48+height*floor/floors
            const outward:Point = [-dz/length, dx/length]
            const side = polygonContains([middle[0]+outward[0]*.5,middle[1]+outward[1]*.5],localRings) ? -1 : 1
            const x = middle[0]+outward[0]*side*depth*.42
            const z = middle[1]+outward[1]*side*depth*.42
            loggia(x,slabY,z,length,.29,depth,angle)
            if (depth > 1) {
              const frontX = middle[0]+outward[0]*side*depth*.86
              const frontZ = middle[1]+outward[1]*side*depth*.86
              rail(frontX,slabY+.82,frontZ,length,.10,.08,angle)
              for (let post=0;post<=bays;post++) {
                const offset = (post/bays-.5)*length
                rail(frontX+dx/length*offset,slabY+.46,frontZ+dz/length*offset,.075,.81,.075,angle)
              }
            }
          }
          if (profile.ledge && floor > 0) trim(middle[0],.48+height*floor/floors,middle[1],length,.20,.67,angle)
          for (let bay=0;bay<bays;bay++) {
            const [x,z]=lerp(a,b,(bay+.5)/bays)
            const width=length/bays*profile.glazing
            const h=Math.min(2.1,height/floors*.49)
            atlas.add({center:[x,z],axis,side,elevation:y+buildingBase,width:width+profile.frame,
              height:h+.13,kind:profile.look,lit:(seed+i*7+bay*13+floor*3)%11<3})
            if (profile.shade >= .4) {
              fins(x+side[0]*.12,y+h/2+.11,z+side[1]*.12,width+.25,.15,profile.shade,angle)
            }
          }
        }
      }
    }
  }

  }

  buildingBase = undefined
  const bark=batch('trunks',new T.CylinderGeometry(.13,.21,1,6),'#82694d','#55483d')
  const canopy=batch('canopy',new T.IcosahedronGeometry(1,1),'#698553','#465944')
  const upright=batch('upright foliage',new T.IcosahedronGeometry(1,1),'#52734b','#364d40')
  const ornamental=batch('ornamental foliage',new T.DodecahedronGeometry(1,0),'#668b4c','#405d48')
  const leaves=batch('upper foliage',new T.IcosahedronGeometry(1,1),'#849957','#536247')
  const paint=batch('court markings',box(),'#fff9dc','#cfcebf')
  const sportLine=(a:Point,b:Point,width:number)=>{
    const dx=b[0]-a[0],dz=b[1]-a[1],length=Math.hypot(dx,dz),n=Math.max(1,Math.ceil(length/.85))
    const angle=-Math.atan2(dz,dx)
    for(let i=0;i<n;i++) {
      const [x,z]=lerp(a,b,(i+.5)/n)
      paint(x,.098,z,length/n+.009,.03,width,angle)
    }
  }
  const clay=batch('court surfaces',box(),'#ba7e61','#725951')
  const hard=batch('tennis surfaces',box(),'#719b91','#536d69')
  const net=batch('net',box(),'#6d7870','#68726e')
  const roads=campus.paths.flatMap(path=>path.points.slice(1).map((p,i)=>({
    a:local(path.points[i]), b:local(p), width:pathWidth(path), pedestrian:footPath(path),
  })))
  const buildings=campus.buildings.flatMap(b=>polygons(b.geometry).map(poly=>poly.map(r=>r.map(local))))
  const plantable = (point: Point, margin: number) => !buildings.some(poly =>
    polygonContains(point,poly) || poly[0].some((a,i,ring)=>i>0 && nearestOnSegment(point,ring[i-1],a).gap<margin))
    && !roads.some(({a,b,width})=>nearestOnSegment(point,a,b).gap < width/2+margin)
  const shrub=batch('shrubs',new T.IcosahedronGeometry(1,0),'#657746','#45553d')
  const pole=batch('lamp poles',new T.CylinderGeometry(.06,.09,1,6),'#58625d','#525965')
  const lantern=batch('lamp heads',box(),'#bbbbae','#ffce89')
  const centerline=batch('lane markings',box(),'#dcd8ba','#a6a087')
  const boundary = polygons(campus.campusBoundary).map(poly=>poly.map(ring=>ring.map(local)))
  const excludedPlanting = campus.areas.filter(area=>area.kind==='sports'||area.kind==='water')
    .flatMap(area=>polygons(area.geometry).map(poly=>poly.map(ring=>ring.map(local))))
  const landscapeTrees: Point[]=[]
  const roadsideTrees: Point[]=landscapeTrees.slice()
  const lamps: Point[]=[]
  for (const {a,b,width,pedestrian} of roads) {
    const length=Math.hypot(b[0]-a[0],b[1]-a[1])
    if (pedestrian || length < 14) continue
    const angle=-Math.atan2(b[1]-a[1],b[0]-a[0])
    if (width>=10) for(let offset=6;offset<length-3;offset+=11){
      const [x,z]=lerp(a,b,offset/length)
      centerline(x,.102,z,2,.015,.12,angle)
    }
    for(let offset=10;offset<length-4;offset+=32){
      const [x,z]=lerp(a,b,offset/length), setback=width/2+1.8
      const point:Point=[x+Math.sin(angle)*setback,z+Math.cos(angle)*setback]
      if(!plantable(point,1) || lamps.some(p=>Math.hypot(p[0]-point[0],p[1]-point[1])<24)) continue
      lamps.push(point)
      pole(point[0],2.25,point[1],1,4.5,1)
      lantern(point[0],4.5,point[1],.57,.16,.29,angle)
    }
    for(let offset=13;offset<length-5;offset+=23){
      const [x,z]=lerp(a,b,offset/length)
      for (const side of [-1,1]) {
        const setback=(width/2+5)*side
        const point:Point=[x+Math.sin(angle)*setback,z+Math.cos(angle)*setback]
        if (!boundary.some(poly=>polygonContains(point,poly)) ||
            excludedPlanting.some(poly=>polygonContains(point,poly)) ||
            !plantable(point,3.6) ||
            roadsideTrees.some(p=>Math.hypot(p[0]-point[0],p[1]-point[1])<15)) continue
        roadsideTrees.push(point)
        if (knownTrees.some(t=>Math.hypot(t[0]-point[0],t[1]-point[1])<4)) continue
        landscapeTrees.push(point)
        const size=2.3+Math.abs(Math.sin(point[0]*.19))*1.35
        bark(point[0],1.8,point[1],1,3.6,1)
        if (Math.sin(point[0] + point[1]) > .7) {
          upright(point[0],size*1.45+1.25,point[1],size*.62,size*1.37,size*.65,angle)
        } else {
          canopy(point[0],size+1.25,point[1],size,size*.9,size*.95,angle)
          leaves(point[0]+.32,size*1.38+1.25,point[1],size*.76,size*.75,size*.78,angle)
        }
      }
    }
  }
  for (const area of campus.areas) for (const poly of polygons(area.geometry)) {
    const rings=poly.map(r=>r.map(local)), outline=rings[0], extent=bounds(outline)
    if (area.kind==='green' || area.kind==='woods') {
      let seed=Number(area.id.split('/')[1])>>>0
      const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296}
      for(let x=extent.minX+5;x<extent.maxX;x+=10) for(let z=extent.minZ+5;z<extent.maxZ;z+=10) {
        const p:Point=[x+random()*6,z+random()*6]
        if (random()<.26 || !polygonContains(p,rings) || excludedPlanting.some(poly=>polygonContains(p,poly)) ||
            !plantable(p,3.7) || roadsideTrees.some(tree=>Math.hypot(tree[0]-p[0],tree[1]-p[1])<7)) continue
        if(random()<.24) {
          shrub(p[0],.5,p[1],1.75,.8,1.2)
          continue
        }
        const size=2.7+random()*1.8
        if (knownTrees.some(t=>Math.hypot(t[0]-p[0],t[1]-p[1])<4)) continue
        landscapeTrees.push(p)
        if (random()<.22) {
          bark(p[0],1.1,p[1],.67,2.2,.67)
          ornamental(p[0],2.65,p[1],size*.66,1.55,size*.65,random()*3)
          continue
        }
        bark(p[0],2,p[1],1,4,1)
        canopy(p[0],size+1.4,p[1],size,size*.87,size*.94,random()*3)
        leaves(p[0]+size*.24,size*1.48+1.4,p[1]-.4,size*.81,size*.68,size*.8,random()*3)
      }
    }
    if (area.leisure==='track') {
      const center=extent.center
      for(const inset of [.035,.062,.089,.116]) {
        for(let i=1;i<outline.length;i++) {
          const a=lerp(outline[i-1],center,inset),b=lerp(outline[i],center,inset)
          if (!polygonContains(lerp(a,b,.5),rings)) continue
          sportLine(a,b,.12)
        }
      }
    }
    if (!area.sport || outline.length<4) continue
    let angle=0, longest=0
    for(let i=1;i<outline.length;i++){
      const dx=outline[i][0]-outline[i-1][0], dz=outline[i][1]-outline[i-1][1]
      if(Math.hypot(dx,dz)>longest){longest=Math.hypot(dx,dz);angle=Math.atan2(dz,dx)}
    }
    const c=Math.cos(angle), s=Math.sin(angle)
    const span=bounds(outline.map(([x,z])=>[x*c+z*s,-x*s+z*c]))
    const at=(u:number,v:number):Point=>{
      const x=span.minX+u*span.width,z=span.minZ+v*span.depth
      return [x*c-z*s,x*s+z*c]
    }
    const corners=[at(.09,.09),at(.91,.09),at(.91,.91),at(.09,.91)]
    if(!corners.every(p=>polygonContains(p,rings))) continue
    const [cx,cz]=at(.5,.5)
    const court=['tennis','volleyball','basketball'].includes(area.sport)
    if(court) (area.sport==='tennis'?hard:clay)(cx,.068,cz,span.width*.82,.04,span.depth*.82,-angle)
    const line=(u:number,v:number,endU:number,endV:number)=>{
      sportLine(at(u,v),at(endU,endV),.15)
    }
    if(area.sport==='cricket'){clay(cx,.071,cz,Math.min(20,span.width*.4),.05,3,-angle);continue}
    for(const t of [.12,.88]){line(t,.12,t,.88);line(.12,t,.88,t)}
    line(.5,.12,.5,.88)
    if(area.sport==='tennis'){
      for(const t of [.21,.79]) line(.12,t,.88,t)
      for(const t of [.28,.72]) line(t,.21,t,.79)
      line(.28,.5,.72,.5)
    }
    if(area.sport==='tennis'||area.sport==='volleyball') net(cx,area.sport==='tennis'?.75:2,cz,.07,.78,span.depth*.78,-angle)
    if(area.sport==='basketball'||area.sport==='soccer'){
      for(const end of [.12,.88]){
        const edge=end<.5?.28:.72
        line(end,.32,edge,.32);line(edge,.32,edge,.68);line(edge,.68,end,.68)
      }
      for(let i=0;i<32;i++){
        const a=i*Math.PI/16,b=(i+1)*Math.PI/16
        line(.5+Math.cos(a)*.12*span.depth/span.width,.5+Math.sin(a)*.12,.5+Math.cos(b)*.12*span.depth/span.width,.5+Math.sin(b)*.12)
      }
    }
  }
  // A shared, transparent radial falloff keeps every lamp pool in one draw call.
  const poolGeometry = new T.CircleGeometry(1, 20).rotateX(-Math.PI/2)
  const poolMaterial = new T.MeshBasicMaterial({
    color:'#ffd28a', transparent:true, opacity:.5, depthWrite:false, blending:T.AdditiveBlending,
  })
  poolMaterial.onBeforeCompile = shader => {
    shader.vertexShader = 'varying vec2 poolUv;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>', '#include <begin_vertex>\npoolUv = uv;')
    shader.fragmentShader = 'varying vec2 poolUv;\n' + shader.fragmentShader.replace('#include <color_fragment>', `
      #include <color_fragment>
      float radius = length(poolUv - vec2(.5)) * 2.0;
      diffuseColor.a *= pow(max(0.0, 1.0 - radius), 1.8);
    `)
  }
  const pools = new T.InstancedMesh(poolGeometry,poolMaterial,lamps.length)
  const lampTransform = new T.Object3D()
  lamps.forEach(([x,z], i) => {
    lampTransform.position.set(x,ground([x,z])+.109,z)
    lampTransform.scale.set(7.5,1,7.5)
    lampTransform.updateMatrix()
    pools.setMatrixAt(i,lampTransform.matrix)
  })
  pools.computeBoundingSphere()
  pools.visible=false
  scene.add(pools)

  const fineDetails: T.InstancedMesh[] = []
  const decorative = new T.Group(), vegetation = new T.Group()
  decorative.add(vegetation,pools)
  scene.add(decorative)
  for(const [name,{geometry,material,matrices}] of groups){
    const cells = new Map<string,T.Matrix4[]>()
    for (const matrix of matrices) {
      const cell = [Math.floor(matrix.elements[12]/180),Math.floor(matrix.elements[14]/180)].join(',')
      const items = cells.get(cell) ?? []
      items.push(matrix)
      cells.set(cell,items)
    }
    for(const items of cells.values()) {
    const mesh=new T.InstancedMesh(geometry,material,items.length)
    items.forEach((matrix,i)=>mesh.setMatrixAt(i,matrix))
    mesh.name = name === 'canopy' || name === 'upper foliage' || name === 'upright foliage' || name === 'ornamental foliage' ? 'foliage' : name
    mesh.castShadow = mesh.name === 'foliage' || name === 'roof wings'
    mesh.receiveShadow = true
    mesh.computeBoundingSphere()
    ;(mesh.name === 'foliage' || name === 'trunks' || name === 'shrubs' ? vegetation : decorative).add(mesh)
    if (['glazing','sunshades','sills and cornices','frames','interior lights','lamp heads','balcony railing','balcony structure'].includes(name)) fineDetails.push(mesh)
    }
  }
  atlas.build(decorative)
  return { fineDetails, pools, atlas, landscapeTrees, decorative, vegetation }
}
