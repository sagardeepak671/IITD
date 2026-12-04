import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import * as THREE from 'three'
import { validateCampus, type Point } from '../src/data.ts'
import { projection } from '../src/geo.ts'
import { drape, terrainGeometry } from '../src/terrain/geometry.ts'
import { groundReading, Heightfield, loadHeightfield } from '../src/terrain/heightfield.ts'
import { landscapeTrees, loadLandscape } from '../src/terrain/landscape.ts'
import { PlayWorld } from '../src/game/world.ts'
import { PlayerMotor, step } from '../src/game/motor.ts'
import { fixture, geo, origin } from './fixtures/grid.ts'

const read = (name:string)=>JSON.parse(readFileSync('public/data/'+name+'.json','utf8'))
const campus=validateCampus(read('campus'))
const samples=read('terrain')
const outline = loadHeightfield(samples,campus)
const close=(a:number,b:number,limit=.003)=>assert.ok(Math.abs(a-b)<limit,`${a} ≈ ${b}`)

test('source grid covers campus and uses intact centimeter heights tied to the campus origin',()=>{
  assert.deepEqual(outline.data.origin,campus.origin)
  assert.deepEqual(outline.data.source.nativeMeters,[27.13,30.89])
  assert.equal(samples.source.nativeNodataCampus,0)
  assert.ok(samples.source.nativeCampusSamples>1400)
  assert.ok(samples.source.estimatedCampusRange[1]-samples.source.estimatedCampusRange[0]>15)
  assert.throws(()=>loadHeightfield({...samples,origin:[0,0]},campus),/Invalid terrain/)
  assert.throws(()=>loadHeightfield({...samples,centimeters:[0]},campus),/Invalid terrain/)
})
test('terrain render triangles and player support share exact sampler across grid cells and seams',()=>{
  const mesh=new THREE.Mesh(terrainGeometry(outline),new THREE.MeshBasicMaterial())
  const world=new PlayWorld(campus,[],outline)
  const ray=new THREE.Raycaster()
  for (const anchor of [[263,-46],[-464,-486],[532,-33],[134,1],[-209,8],[-16,-17]] as Point[]) {
    for(const delta of [[0,0],[1.73,4.38],[8,8],[7.999,8.001]] as Point[]) {
      const point:Point=[anchor[0]+delta[0],anchor[1]+delta[1]]
      ray.set(new THREE.Vector3(point[0],60,point[1]),new THREE.Vector3(0,-1,0))
      const y=ray.intersectObject(mesh)[0]?.point.y
      assert.ok(y!==undefined)
      close(y,outline.at(point))
      close(world.ground(point)!,y)
      const geo=projection(campus.origin)
      const round=geo.toLocal(geo.toGeo(point))
      close(round[0],point[0],1e-6);close(round[1],point[1],1e-6)
    }
  }
  mesh.geometry.dispose()
  mesh.material.dispose()
})
test('road and area overlay interiors retain an exact terrain offset over interrupted slopes',()=>{
  const geometry=new THREE.BufferGeometry().setAttribute('position',new THREE.Float32BufferAttribute([
    260,.08,-55, 260,.08,-33, 278,.08,-55, 278,.08,-55, 260,.08,-33, 278,.08,-33,
  ],3))
  const mesh=new THREE.Mesh(drape(geometry,outline),new THREE.MeshBasicMaterial())
  const ray=new THREE.Raycaster()
  for(let i=0;i<16;i++) {
    const p:Point=[260.5+i, -53+i]
    ray.set(new THREE.Vector3(p[0],60,p[1]),new THREE.Vector3(0,-1,0))
    close(ray.intersectObject(mesh)[0].point.y,outline.at(p)+.08,.002)
  }
  mesh.geometry.dispose()
  mesh.material.dispose()
})

test('classified map polygons provide no movement constraints, while absent route geometry changes no physics',()=>{
  const campus = fixture([])
  const world=new PlayWorld(campus)
  const point:Point=[0,0]
  const motor = new PlayerMotor(world,point,0)
  for(let i=0;i<240;i++) motor.advance(step,[1,1],0,3.4,()=>i===33)
  assert.ok(motor.point[0]>8 && motor.point[1]<-8 && motor.grounded)
  assert.equal(world.ground([-114,-116]),0)
  assert.equal(world.valid([-114,-116]),true, 'courtyard hole is open')
  assert.equal(world.valid([-126,-116]),false, 'building exterior is solid')
})
test('walkable slope, steep bank, downward landing, and segmented barrier retain physical scale',()=>{
  const d=fixture([])
  const terrain=new Heightfield({...samples,origin,west:-20,north:-20,spacing:10,columns:6,rows:5,
    centimeters:Array(5).fill([0,100,200,300,2700,2800]).flat()})
  const world=new PlayWorld(d,[],terrain)
  const motor=new PlayerMotor(world,[-13,0],0)
  for(let i=0;i<120;i++) motor.advance(step,[1,0],0,3.4,()=>false)
  assert.ok(motor.y>1 && motor.grounded)
  assert.equal(world.blocked([11,0],[11.08,0]),'steep terrain')
  world.addBarrier([[-2,1],[-2,5]],.04,1.05,'way/1')
  assert.equal(world.contact([-2,2],.28),'way/1')
  assert.equal(world.contact([-2,0],.28),undefined)
  assert.equal(world.contact([-2,5.8],.28),undefined)
  assert.equal(world.ground([40,0]),undefined)
})
test('landscape cache preserves source IDs and deterministically separates inferred trees from mapped anchors',()=>{
  const features=loadLandscape(read('landscape'),campus)
  assert.ok(features.some(f=>f.kind==='fence'))
  assert.ok(features.some(f=>f.kind==='bench'))
  assert.ok(!features.some(f=>f.id===campus.boundaryId))
  const inferred=landscapeTrees(campus,features)
  assert.ok(inferred.some(t=>t.confidence==='inferred'))
  assert.deepEqual(inferred,landscapeTrees(campus,features))
  const map=projection(campus.origin).toLocal
  for(const t of inferred.filter(t=>t.confidence==='mapped')) {
    const coordinate=features.find(f=>f.id===t.id)?.coordinates[0]??campus.trees.find(a=>a.id===t.id)?.point
    assert.deepEqual(t.point,map(coordinate!))
  }
})

test('one-to-one decoded altitude is unavailable outside coverage or without a dataset',()=>{
  const local:Point=[0,0]
  const result=groundReading(outline,local)!
  close(result.absolute,result.relative+233.8)
  assert.equal(groundReading(outline,[outline.east+1,0]),undefined)
  assert.equal(groundReading(undefined,local),undefined)
  assert.throws(()=>loadHeightfield({...samples,verticalScale:1.28},campus),/Invalid terrain/)
  assert.throws(()=>loadHeightfield({...samples,source:{...samples.source,verticalDatum:'unknown'}},campus),/Invalid terrain/)
})
