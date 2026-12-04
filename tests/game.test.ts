import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Point } from '../src/data.ts'
import { PlayerMotor, step } from '../src/game/motor.ts'
import { PlayWorld } from '../src/game/world.ts'
import { fixture, geo, path } from './fixtures/grid.ts'

const close = (a:number,b:number,tol=.003) => assert.ok(Math.abs(a-b)<tol,`${a} ≈ ${b}`)
const square = (x:number,z:number,w:number,h:number) =>
  ([[x,z],[x+w,z],[x+w,z+h],[x,z+h],[x,z]] as Point[]).map(geo)
function outdoorWorld() {
  const data = fixture()
  data.areas.push({id:'way/80',kind:'sports',geometry:{type:'Polygon',coordinates:[square(0,-22,110,45)]},sourceIds:['osm']})
  return { data, world:new PlayWorld(data) }
}
function travel(hz:number, stick:Point, speed=1.8, seconds=4) {
  const motor = new PlayerMotor(outdoorWorld().world,[3,3],0)
  for(let frame=0;frame<hz*seconds;frame++) motor.advance(1/hz,stick,0,speed,()=>false)
  return motor
}

test('fixed ticks preserve walking, jogging and sprint distance independently of drawing rate and diagonal input',()=>{
  for (const speed of [1.8,3.4,5.45]) {
    const a = travel(30,[1,0],speed), b = travel(144,[1,0],speed), c = travel(60,[1,1],speed)
    close(a.distance,b.distance)
    close(a.distance,c.distance)
    close(a.speed,speed)
    close(a.facing,Math.PI/2)
    assert.ok(a.distance < 4*speed && a.distance > 3.6*speed)
  }
})
test('movement accelerates, decelerates and caps elapsed time after a long interruption',()=>{
  const motor = new PlayerMotor(outdoorWorld().world,[3,3],0)
  motor.advance(step,[1,0],0,5.45,()=>false)
  assert.ok(motor.speed>.1 && motor.speed<.2)
  motor.advance(55,[1,0],0,5.45,()=>false)
  assert.ok(motor.distance<.1)
  for(let i=0;i<60;i++) motor.advance(step,[1,0],0,5.45,()=>false)
  close(motor.speed,5.45)
  motor.advance(step,[0,0],0,1.8,()=>false)
  assert.ok(motor.speed>4.9)
  for(let i=0;i<30;i++) motor.advance(step,[0,0],0,1.8,()=>false)
  close(motor.speed,0)
})
test('jump lands from the 0.55 m apex and a second airborne request is discarded',()=>{
  const motor = new PlayerMotor(outdoorWorld().world,[3,3],0)
  const floor = motor.y
  let peak = floor
  for(let i=0;i<50;i++) {
    motor.advance(step,[0,0],0,1.8,()=>i===0||i===13)
    peak = Math.max(motor.y,peak)
    if (i===14) assert.equal(motor.grounded,false)
  }
  assert.ok(peak-floor>.50 && peak-floor<.60)
  assert.ok(motor.grounded)
  close(motor.y,floor)
})
test('a sprint cannot tunnel through a thin wall and diagonal input slides along it',()=>{
  const {data} = outdoorWorld()
  data.buildings[0].geometry = {type:'Polygon',coordinates:[square(8,-10,.17,26)]}
  const motor = new PlayerMotor(new PlayWorld(data),[3,3],0)
  for(let i=0;i<100;i++) motor.advance(step,[1,0],0,5.45,()=>i===55)
  assert.ok(motor.point[0]>7.6 && motor.point[0]<7.73)
  const z = motor.point[1]
  for(let i=0;i<55;i++) motor.advance(step,[1,1],0,5.45,()=>false)
  assert.ok(motor.point[1]<z-2)
  assert.ok(motor.point[0]<7.73)
})
test('water and trunks exclude movement and safe spawning, raised and private path tags do not affect ground',()=>{
  const {data} = outdoorWorld()
  data.areas.push({id:'way/81',kind:'water',geometry:{type:'Polygon',coordinates:[square(20,5,15,5)]},sourceIds:['osm']})
  data.paths.push(path('91',[[1,60],[100,60]],['5','6'],{bridge:'yes'}),
    path('92',[[1,70],[100,70]],['7','8'],{access:'private',walkable:false}))
  const world = new PlayWorld(data,[[14,5]])
  assert.equal(world.valid([24,7]),false)
  assert.equal(world.safe([26,7],1),undefined)
  assert.ok(world.safe([20,7],2))
  assert.equal(world.valid([14,5]),false)
  assert.equal(world.sight([10,5],[18,5],1),false)
  assert.equal(world.sight([10,5],[18,5],3),true)
  assert.equal(world.ground([11,60]),0)
  assert.equal(world.ground([11,70]),0)
  assert.equal(world.ground([11,0]),world.ground([11,5]))
})
