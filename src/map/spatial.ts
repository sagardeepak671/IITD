import { terrainReview, type ReviewLayers } from '../terrain/review.ts'
import { addLandscape } from '../terrain/scenery.ts'
import { landscapeTrees, type Feature } from '../terrain/landscape.ts'
import { drape, terrainGeometry } from '../terrain/geometry.ts'
import type { Heightfield } from '../terrain/heightfield.ts'
import { PlaySession } from '../game/session.ts'
import { lectureHallSections, terraceFraction } from './landmark-volume.ts'
import { solarDirection } from './solar.ts'
import { addContactShading } from './contact.ts'
import { architecture } from './architecture.ts'
import { campusPedestrians } from './life.ts'
import { CampusMaterials, type SurfaceFinish } from './materials.ts'
import type { Environment } from './types.ts'
import { addCampusDetail } from './detail.ts'
import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { polygons, type Building, type Campus, type Point, type Shape } from '../data.ts'
import { distance, lerp, nearestOnSegment, projection } from '../geo.ts'
import { areaColor, facade, footPath, palette, pathWidth, roof } from './palette.ts'
import type { Overlay, Quality, Surface, ViewCallbacks } from './types.ts'

const heightScale = 1
const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches
const vec = (p: Point, y = 0) => new THREE.Vector3(p[0], y, p[1])

interface SurfaceMaterial { material: THREE.Material & { color: THREE.Color }; color: (night: boolean) => string }
type Flight = { start: number; from: THREE.Vector3; to: THREE.Vector3; fromZoom: number; toZoom: number }

export class SpatialSurface implements Surface {
  private contactShade?: ReturnType<typeof addContactShading>
  private ambientBuildingShade?: THREE.Material
  private finishes: CampusMaterials
  private topDown = false
  private angleLocked = false
  private orbitOffset = new THREE.Vector3(670, 1160, 1450)
  private adaptive = true
  private renderer: THREE.WebGLRenderer
  private scene = new THREE.Scene()
  private map = new THREE.OrthographicCamera(-1, 1, 1, -1, .5, 11500)
  private overhead = new THREE.OrthographicCamera(-1, 1, 1, -1, .5, 11500)
  private streetRay = new THREE.Raycaster()
  private streetEdges = new Map<string,[Point,Point][]>()
  private orbit = new THREE.PerspectiveCamera(40, 1, 1.5, 6500)
  private eye = new THREE.PerspectiveCamera(57, 1, .10, 6500)
  private camera: THREE.OrthographicCamera | THREE.PerspectiveCamera = this.map
  private controls: OrbitControls
  private p: ReturnType<typeof projection>
  private sun = new THREE.DirectionalLight('#ffead3', 2.3)
  private sky = new THREE.HemisphereLight('#fff6e9', '#958d79', 2.0)
  private cleanup = new AbortController()
  private materials: SurfaceMaterial[] = []
  private buildingMeshes = new Map<string, THREE.Mesh>()
  private pickingMaterial = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })
  private overlays = new THREE.Group()
  private highlight?: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>
  private width = 1
  private height = 1
  private night = false
  private sceneDetail?: ReturnType<typeof addCampusDetail>
  private pedestrians?: ReturnType<typeof campusPedestrians>
  private animateLife = false
  private resolution = 1
  private pixelLimit = 1
  private lastDraw = 0
  private slowDraws = 0
  private fastDraws = 0
  private high = false
  private play?: PlaySession
  private playing = false
  private playAtmosphere = {night:false,rain:false,cloudy:false,low:false,hour:15}
  private shadowKey = ''
  private sunOffset = new THREE.Vector3()
  private weather: Environment['weather'] = 'clear'
  private flight?: Flight
  private ray = new THREE.Raycaster()
  private terrain?: Heightfield
  private landscape: Feature[]
  private landscapeDetail?: ReturnType<typeof addLandscape>
  private terrainMesh?: THREE.Mesh
  private gradedPlan?: THREE.Group
  private reviewMesh?: THREE.Group
  private review: ReviewLayers = {mapped:false,vegetation:true,barriers:true,relief:false}
  private bases = new Map<string,number>()
  private floor = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0)
  private lookAt = new THREE.Vector3()
  private pointer?: { id: number; x: number; y: number; moved: boolean }
  private pressed = 0
  private state: Overlay = {}
  private data: Campus
  private events: ViewCallbacks

  constructor(canvas: HTMLCanvasElement, data: Campus, events: ViewCallbacks, terrain?: Heightfield, landscape: Feature[] = []) {
    this.terrain = terrain
    this.landscape = landscape
    this.data = data
    this.events = events
    this.p = projection(data.origin)
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', alpha: false })
    this.finishes = new CampusMaterials(Math.min(12,this.renderer.capabilities.getMaxAnisotropy()))
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap
    this.renderer.shadowMap.autoUpdate = false
    this.sun.castShadow = true
    const shadow = this.sun.shadow
    shadow.mapSize.set(2048, 2048)
    Object.assign(shadow.camera, {left:-1500, right:1500, top:1500, bottom:-1500, near:10, far:4100})
    shadow.camera.updateProjectionMatrix()
    shadow.normalBias = .48
    this.renderer.outputColorSpace = THREE.SRGBColorSpace
    this.renderer.toneMapping = THREE.NeutralToneMapping
    this.renderer.toneMappingExposure = 1.16
    this.renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 1.5))
    this.overhead.up.set(0,0,-1)
    this.map.position.copy(this.orbitOffset)
    this.controls = new OrbitControls(this.map, canvas)
    this.controls.mouseButtons = { LEFT: THREE.MOUSE.PAN, RIGHT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY }
    this.controls.touches = { ONE: THREE.TOUCH.PAN, TWO: THREE.TOUCH.DOLLY_ROTATE }
    this.controls.enableDamping = !reducedMotion()
    this.controls.dampingFactor = .15
    this.controls.minZoom = .14
    this.controls.maxZoom = 31
    this.controls.minPolarAngle = .12
    this.controls.maxPolarAngle = Math.PI / 2.6
    this.controls.zoomToCursor = true
    this.controls.addEventListener('change', events.draw)
    this.controls.addEventListener('start', () => { this.flight = undefined; events.motion() })
    this.scene.add(this.sky, this.sun, this.sun.target, this.overlays)
    this.build()

    const signal = this.cleanup.signal
    canvas.addEventListener('webglcontextlost', event => { event.preventDefault(); events.lost() }, { signal })
    canvas.addEventListener('pointerdown', event => {
      this.pressed++
      if (this.pressed > 1 && this.pointer) this.pointer.moved = true
      if (event.button !== 0 || this.pressed !== 1) return
      this.pointer = { id: event.pointerId, x: event.clientX, y: event.clientY, moved: false }
      if (this.camera === this.eye) canvas.setPointerCapture(event.pointerId)
    }, { signal })
    canvas.addEventListener('pointermove', event => {
      const p = this.pointer
      if (!p || p.id !== event.pointerId) return
      if (Math.abs(p.x - event.clientX) + Math.abs(p.y - event.clientY) > 4) p.moved = true
      if (this.camera === this.eye && p.moved) {
        events.look(event.clientX - p.x, event.clientY - p.y)
        p.x = event.clientX
        p.y = event.clientY
      }
    }, { signal })
    canvas.addEventListener('pointerup', event => {
      this.pressed = Math.max(0, this.pressed - 1)
      const p = this.pointer
      if (!p || p.id !== event.pointerId) return
      this.pointer = undefined
      if (p.moved || this.camera === this.eye) return
      const rect = canvas.getBoundingClientRect()
      const x = event.clientX - rect.left, y = event.clientY - rect.top
      this.cast(x,y)
      const building = this.buildingHit(), ground = this.groundHit()
      if (building && (!ground || building.distance <= this.ray.ray.origin.distanceTo(ground))) events.pick(this.p.toGeo([building.point.x,building.point.z]),building.object.userData.id as string)
      else if (ground) events.pick(this.p.toGeo([ground.x,ground.z]))
    }, { signal })
    canvas.addEventListener('pointercancel', () => { this.pressed = 0; this.pointer = undefined }, { signal })
    canvas.addEventListener('dblclick', event => {
      if (this.camera === this.eye) return
      const rect = canvas.getBoundingClientRect()
      this.zoom(.64, { x: event.clientX - rect.left, y: event.clientY - rect.top })
    }, { signal })
  }

  private color(getColor: SurfaceMaterial['color'], lit = false) {
    const material = lit ? new THREE.MeshLambertMaterial() : new THREE.MeshBasicMaterial()
    material.color.set(getColor(this.night))
    this.materials.push({ material, color: getColor })
    return material
  }

  private shapes(shape: Shape) {
    return polygons(shape).map(polygon => {
      const ring = (points: Point[]) => points.slice(0, -1).map(p => {
        const [x, z] = this.p.toLocal(p)
        return new THREE.Vector2(x, -z)
      })
      const s = new THREE.Shape(ring(polygon[0]))
      s.holes = polygon.slice(1).map(r => new THREE.Path(ring(r)))
      return s
    })
  }

  private groundHeight = (p: Point) => this.terrain?.at(p) ?? 0
  private drape(source: THREE.BufferGeometry) { return this.terrain ? drape(source,this.terrain) : source }

  private ground(shape: Shape, y: number, color: SurfaceMaterial['color'], finish: SurfaceFinish = 'grass', parent:THREE.Object3D=this.scene) {
    let geometry: THREE.BufferGeometry = new THREE.ShapeGeometry(this.shapes(shape))
    geometry.rotateX(-Math.PI / 2)
    geometry.translate(0, y, 0)
    geometry = this.drape(geometry)
    if (!geometry.hasAttribute('normal')) geometry.computeVertexNormals()
    const material = this.pbr(color, geometry, finish)
    const mesh = new THREE.Mesh(geometry, material)
    mesh.receiveShadow = true
    parent.add(mesh)
    return mesh
  }

  private strips(points: Point[], width: number, height: number, join = false) {
    const positions: number[] = []
    for (let i = 1; i < points.length; i++) {
      const [ax, az] = points[i - 1], [bx, bz] = points[i]
      const len = Math.hypot(bx - ax, bz - az)
      if (!len) continue
      const dx = (bz - az) / len * width / 2
      const dz = (ax - bx) / len * width / 2
      const a = [ax - dx, height, az - dz], b = [ax + dx, height, az + dz]
      const c = [bx - dx, height, bz - dz], d = [bx + dx, height, bz + dz]
      positions.push(...a, ...b, ...c, ...b, ...d, ...c)
    }
    if (join) {
      const radius = width / 2
      for (const [x, z] of points) {
        for (let face = 0; face < 8; face++) {
          const a = face * Math.PI / 4, b = (face + 1) * Math.PI / 4
          positions.push(x, height, z, x + Math.cos(a) * radius, height, z + Math.sin(a) * radius,
            x + Math.cos(b) * radius, height, z + Math.sin(b) * radius)
        }
      }
    }
    const geom = new THREE.BufferGeometry()
    geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
    return this.drape(geom)
  }

  private buildBuildings() {
    const groups = new Map<string, { sample: Building; caps: THREE.BufferGeometry[]; walls: THREE.BufferGeometry[] }>()
    const outlines: THREE.BufferGeometry[] = []
    const shadows: THREE.BufferGeometry[] = []
    for (const b of this.data.buildings) {
      const shapes = this.shapes(b.geometry)
      const height = b.heightM*heightScale
      const sections = lectureHallSections(b)
      const base = this.terrain?.foundation(b.geometry,this.p.toLocal) ?? 0
      this.bases.set(b.id,base)
      if (this.terrain) {
        const positions:number[] = []
        const put = (p:Point,y:number)=>positions.push(p[0],y,p[1])
        for (const rings of polygons(b.geometry)) for (const ring of rings) {
          for (let i=1;i<ring.length;i++) {
            const a=this.p.toLocal(ring[i-1]), b=this.p.toLocal(ring[i])
            const n=Math.max(1,Math.ceil(distance(a,b)/4))
            for (let j=0;j<n;j++) {
              const c=lerp(a,b,j/n),d=lerp(a,b,(j+1)/n)
              const top=base+.48, cy=Math.min(top,this.groundHeight(c)-.12), dy=Math.min(top,this.groundHeight(d)-.12)
              put(c,top); put(d,top); put(c,cy)
              put(d,top); put(d,dy); put(c,cy)
            }
          }
        }
        const skirt = new THREE.BufferGeometry().setAttribute('position',new THREE.Float32BufferAttribute(positions,3))
        skirt.computeVertexNormals()
        this.addFoundation(skirt,b)
      }
      const extrude = (outline: THREE.Shape[], bottom:number, depth:number) => {
        const part = new THREE.ExtrudeGeometry(outline,{depth,bevelEnabled:false,curveSegments:1})
        part.rotateX(-Math.PI/2)
        part.translate(0,bottom+.48,0)
        return part
      }
      let geometry: THREE.BufferGeometry
      if (sections) {
        const terrace = height*terraceFraction
        const lower = extrude(shapes,0,terrace)
        const upper = extrude(this.shapes({type:'Polygon',coordinates:sections.upper}),terrace,height-terrace)
        geometry = mergeGeometries([lower,upper])
        for(const group of lower.groups) geometry.addGroup(group.start,group.count,group.materialIndex)
        for(const group of upper.groups) geometry.addGroup(group.start+lower.getAttribute('position').count,group.count,group.materialIndex)
        lower.dispose()
        upper.dispose()
      } else geometry=extrude(shapes,0,height)
      const pitch = architecture(b).roofPitch
      if (pitch) {
        const ring = polygons(b.geometry)[0][0].map(this.p.toLocal)
        let direction = new THREE.Vector2(1,0), longest = 0
        for (let i=1;i<ring.length;i++) {
          const delta = new THREE.Vector2(ring[i][0]-ring[i-1][0], ring[i][1]-ring[i-1][1])
          if (delta.length() > longest) { longest=delta.length(); direction=delta.normalize() }
        }
        const positions = geometry.getAttribute('position')
        const low = Math.min(...ring.map(([x,z])=>x*direction.x+z*direction.y))
        for(let i=0;i<positions.count;i++) {
          if (positions.getY(i)<1) continue
          const along=positions.getX(i)*direction.x+positions.getZ(i)*direction.y-low
          positions.setY(i,positions.getY(i)+along*pitch)
        }
        geometry.computeVertexNormals()
      }
      geometry.translate(0,base,0)
      const picking = new THREE.Mesh(geometry, this.pickingMaterial)
      picking.userData.id = b.id
      this.buildingMeshes.set(b.id, picking)
      const key = [b.category, facade(b,false), roof(b,false), facade(b,true), roof(b,true)].join('/')
      const bucket = groups.get(key) ?? { sample: b, caps: [], walls: [] }
      groups.set(key, bucket)
      for (const { start, count, materialIndex } of geometry.groups) {
        const portion = new THREE.BufferGeometry()
        for (const attribute of ['position','normal']) {
          const values = geometry.getAttribute(attribute).array.slice(start * 3, (start + count) * 3)
          portion.setAttribute(attribute, new THREE.BufferAttribute(values, 3))
        }
        ;(materialIndex === 0 ? bucket.caps : bucket.walls).push(portion)
      }
      outlines.push(new THREE.EdgesGeometry(geometry, 26))
      const shadow = new THREE.ShapeGeometry(shapes)
      shadow.rotateX(-Math.PI / 2)
      shadow.translate(b.heightM * .32, .104, b.heightM * .25)
      shadows.push(shadow)
    }
    for (const { sample, caps, walls } of groups.values()) {
      this.addMerged(caps, night => roof(sample, night), 1, true, 'roof')
      const masonry = ['academic','hostel','student'].includes(sample.category) && sample.appearance !== 'lhc'
      this.addMerged(walls, night => facade(sample, night), 1, true, architecture(sample).finish ?? (masonry ? 'brick' : 'concrete'), true)
    }
    const edges = mergeGeometries(outlines)
    outlines.forEach(geometry => geometry.dispose())
    this.scene.add(new THREE.LineSegments(edges, new THREE.LineBasicMaterial({ color:'#706050', transparent:true, opacity:.32 })))
    this.ambientBuildingShade = this.addMerged(this.terrain ? shadows.map(shadow=>this.drape(shadow)) : shadows, () => '#626e49', .32)
  }

  private foundationBatches: {geometry:THREE.BufferGeometry; building:Building}[] = []
  private addFoundation(geometry: THREE.BufferGeometry, building: Building) { this.foundationBatches.push({geometry,building}) }

  private build() {
    const earth = new THREE.Mesh(new THREE.PlaneGeometry(16000, 16000), this.color(n => palette(n).land, true))
    earth.rotation.x = -Math.PI / 2
    earth.position.y = this.terrain ? Math.min(...this.terrain.data.centimeters)*.01-.6 : -.13
    earth.receiveShadow = true
    this.scene.add(earth)
    if (this.terrain) {
      const geometry = terrainGeometry(this.terrain)
      this.terrainMesh = new THREE.Mesh(geometry,this.pbr(n=>palette(n).land,geometry,'grass'))
      this.terrainMesh.receiveShadow = true
      this.scene.add(this.terrainMesh)
    }
    this.ground(this.data.campusBoundary, this.terrain ? .012 : 0, n => palette(n).campus)
    const boundary = polygons(this.data.campusBoundary).map(p => this.strips(p[0].map(this.p.toLocal), 2.2, .055))
    this.addMerged(boundary, n => palette(n).boundary)
    const planLayer = new THREE.Group()
    this.scene.add(planLayer)
    this.gradedPlan = planLayer
    for (const area of this.data.areas) {
      if (area.kind !== 'water') {
        this.ground(area.geometry, area.kind === 'sports' ? .048 : .035, n => areaColor(area,n),area.kind === 'sports' ? 'court' : 'grass')
        continue
      }
      // The footprint is mapped. A basin, deck and flat water elevation require separate level evidence.
      this.ground(area.geometry,.083,n=>areaColor(area,n),'water',planLayer)
      const outline=polygons(area.geometry).flatMap(rings=>rings.map(ring=>this.strips(ring.map(this.p.toLocal),.40,.104,true)))
      this.addMerged(outline,n=>n ? '#7893a4' : '#4c7282',1,true)
    }

    const roadEdges: THREE.BufferGeometry[] = [], roads: THREE.BufferGeometry[] = [], foot: THREE.BufferGeometry[] = [], elevated: THREE.BufferGeometry[] = []
    for (const path of this.data.paths) {
      const points = path.points.map(this.p.toLocal)
      const width = pathWidth(path)
      const walking = footPath(path)
      if (Number(path.layer) || (path.bridge && path.bridge !== 'no') || (path.tunnel && path.tunnel !== 'no')) {
        elevated.push(this.strips(points,Math.min(1.7,width),.095,true))
        continue
      }
      roadEdges.push(this.strips(points, width + (walking ? .6 : 1.5), .058, true))
      ;(walking ? foot : roads).push(this.strips(points, width, walking ? .073 : .08, true))
    }
    this.addMerged(roadEdges, n => palette(n).roadEdge)
    this.addMerged(roads, n => palette(n).road, 1, true, 'asphalt')
    this.addMerged(foot, n => palette(n).path, 1, true, 'paving')
    this.addMerged(elevated,n=>n ? '#bda1be':'#71566d',.64,false,undefined,false,planLayer)
    planLayer.visible = false
    this.buildBuildings()
    const foundations = new Map<string,THREE.BufferGeometry[]>()
    for (const {geometry,building} of this.foundationBatches) {
      const color = facade(building,false)
      const entries = foundations.get(color) ?? []
      entries.push(geometry)
      foundations.set(color,entries)
    }
    for (const [color,parts] of foundations) this.addMerged(parts,n=>n ? '#50505a' : color,1,true,'concrete',true)
    this.foundationBatches.length = 0
    const terrainTrees = landscapeTrees(this.data,this.landscape)
    const material = (day:string,night:string)=>this.color(n=>n ? night : day,true)
    this.sceneDetail = addCampusDetail(this.scene,this.data,heightScale,material,Math.min(12,this.renderer.capabilities.getMaxAnisotropy()),
      this.groundHeight,this.bases,terrainTrees.map(t=>t.point))
    this.contactShade = addContactShading(this.scene,this.data,[...this.sceneDetail.landscapeTrees,...terrainTrees.map(t=>t.point)],
      this.terrain)
    this.landscapeDetail = addLandscape(this.scene,this.data,this.landscape,terrainTrees,this.groundHeight,material)
    const parent = this.renderer.domElement.parentElement
    if (parent?.dataset.visualPreset || new URLSearchParams(location.search).has('playDebug')) {
      this.renderer.domElement.dataset.landscape = JSON.stringify({...this.landscapeDetail.placed,illustrative_tree:this.sceneDetail.landscapeTrees.length})
    }
  }

  private pbr(color: SurfaceMaterial['color'], geometry: THREE.BufferGeometry, finish: SurfaceFinish, vertical = false) {
    const light = { color:color(this.night) }
    const material = finish === 'water' || finish === 'asphalt'
      ? new THREE.MeshStandardMaterial(light)
      : new THREE.MeshLambertMaterial(light)
    this.finishes.apply(material,geometry,finish,vertical)
    this.materials.push({ material, color })
    return material
  }

  private addMerged(items: THREE.BufferGeometry[], color: SurfaceMaterial['color'], opacity = 1, lit = false, finish?: SurfaceFinish, vertical = false, parent:THREE.Object3D=this.scene) {
    if (!items.length) return
    const geometry = mergeGeometries(items)
    for (const item of items) item.dispose()
    if (lit && !geometry.hasAttribute('normal')) geometry.computeVertexNormals()
    const material = finish ? this.pbr(color,geometry,finish,vertical) : this.color(color,lit)
    material.side = THREE.DoubleSide
    if (opacity < 1) { material.transparent = true; material.opacity = opacity; material.depthWrite = false }
    const mesh = new THREE.Mesh(geometry, material)
    mesh.castShadow = finish === 'brick' || finish === 'concrete' || finish === 'roof'
    mesh.receiveShadow = true
    parent.add(mesh)
    return material
  }

  private clearOverlay() {
    for (const child of [...this.overlays.children]) {
      if (child instanceof THREE.Mesh) { child.geometry.dispose(); child.material.dispose() }
      this.overlays.remove(child)
    }
    if (this.highlight) {
      this.highlight.parent?.remove(this.highlight)
      this.highlight.material.dispose()
      this.highlight = undefined
    }
  }

  overlay(state: Overlay) {
    this.state = state
    this.clearOverlay()
    const p = palette(this.night)
    const selected = state.selected ? this.buildingMeshes.get(state.selected) : undefined
    if (!state.playing && selected instanceof THREE.Mesh) {
      this.highlight = new THREE.Mesh(selected.geometry, new THREE.MeshBasicMaterial({ color: p.route, transparent: true, opacity: .31, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }))
      this.scene.add(this.highlight)
    }
    if (state.route && state.playing && this.play) {
      const points = state.route.points.map(this.p.toLocal)
      const dots = new THREE.InstancedMesh(new THREE.CircleGeometry(.16,8).rotateX(-Math.PI/2),
        new THREE.MeshBasicMaterial({color:this.night ? '#ffd0a0' : '#efc172'}),Math.ceil(state.route.length/2)+1)
      const transform = new THREE.Matrix4()
      let toNext = 0, index = 0
      const world = this.play.world
      for (let i=1;i<points.length;i++) {
        const length = distance(points[i-1],points[i])
        if (!length) continue
        while (toNext < length) {
          const point = lerp(points[i-1],points[i],toNext/length)
          const floor = world.ground(point)
          if (floor !== undefined && !world.solid(point,.17)) {
            dots.setMatrixAt(index++,transform.makeTranslation(point[0],floor+.105,point[1]))
          }
          toNext += 2.3
        }
        toNext -= length
      }
      dots.count = index
      this.overlays.add(dots)
    } else if (state.route) {
      const points = state.route.points.map(this.p.toLocal)
      const radius = Math.max(2, Math.min(6.5, this.center().metersPerPixel * 2.7))
      const create = (r: number, y: number, color: string) => {
        const meshes = [this.strips(points, r * 2, y)]
        for (const [x, z] of points) {
          const disc = new THREE.CircleGeometry(r, 9).toNonIndexed()
          disc.rotateX(-Math.PI / 2)
          disc.translate(x, y, z)
          const geometry = new THREE.BufferGeometry().setAttribute('position', disc.getAttribute('position').clone())
          disc.dispose()
          meshes.push(this.drape(geometry))
        }
        const merged = mergeGeometries(meshes)
        meshes.forEach(g => g.dispose())
        const material = new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide })
        this.overlays.add(new THREE.Mesh(merged, material))
      }
      create(radius + 1.3, .64, p.routeEdge)
      create(radius, .70, p.route)
    }
    if (state.fix && !state.playing) {
      const circle = new THREE.CircleGeometry(state.fix.accuracy, 28)
      circle.rotateX(-Math.PI / 2)
      const [x, z] = this.p.toLocal(state.fix.point)
      circle.translate(x, .75, z)
      this.overlays.add(new THREE.Mesh(this.drape(circle), new THREE.MeshBasicMaterial({
        color: p.gps, transparent: true, opacity: .21, depthWrite: false,
      })))
    }
    this.events.draw()
  }

  style(night: boolean, hour: number, quality: Quality, environment?: Environment) {
    this.animateLife = Boolean(environment?.motion) && quality !== 'low' && !reducedMotion()
    if (this.animateLife && !this.pedestrians) {
      this.pedestrians = campusPedestrians(this.data)
      this.scene.add(this.pedestrians.body, this.pedestrians.head)
    }
    this.weather = environment?.weather ?? 'clear'
    this.night = night
    this.playAtmosphere = {night,rain:this.weather === 'rain',cloudy:this.weather === 'cloudy' || this.weather === 'fog',low:quality === 'low',hour}
    if (this.play) this.play.atmosphere = this.playAtmosphere
    if (this.sceneDetail) this.sceneDetail.pools.visible = night && quality !== 'low'
    this.high = quality === 'high'
    this.atmosphere()
    const time = environment?.fixedDate ? new Date(environment.fixedDate) : new Date()
    const sun = solarDirection(this.data.origin,hour,time)
    const daylight = THREE.MathUtils.smoothstep(sun.up,-.14,.15)
    this.sceneDetail?.atlas.light(1-daylight)
    if(this.contactShade) this.contactShade.material.opacity = .25 + daylight*.56
    const nightColor = new THREE.Color()
    for (const { material, color } of this.materials) {
      material.color.set(color(false)).lerp(nightColor.set(color(true)), 1-daylight)
    }
    for (const mesh of this.sceneDetail?.fineDetails ?? []) {
      if ((mesh.name === 'interior lights' || mesh.name === 'lamp heads') && mesh.material instanceof THREE.MeshLambertMaterial) {
        mesh.material.emissive.set('#d9984c')
        mesh.material.emissiveIntensity = (1-daylight)*.66
      }
    }
    const vegetation = new THREE.Color(({summer:'#c1cba1',monsoon:'#97d18b',autumn:'#e4b376',winter:'#c0c8ce'})[environment?.season ?? 'summer'])
    const foliage = new Set<THREE.MeshLambertMaterial>()
    this.scene.traverse(mesh => {
      if (mesh instanceof THREE.InstancedMesh && mesh.name === 'foliage' && mesh.material instanceof THREE.MeshLambertMaterial) foliage.add(mesh.material)
    })
    for (const material of foliage) material.color.multiply(vegetation)
    const elevation = Math.max(.035,sun.up)
    this.sunOffset.set(sun.east,elevation,sun.south).normalize().multiplyScalar(2150)
    this.shadowKey = ''
    this.fitShadows()
    this.renderer.shadowMap.enabled = quality !== 'low' && !night
    if (this.ambientBuildingShade) this.ambientBuildingShade.visible = quality === 'low' && !night
    const shadowSize = this.high ? 3072 : 2048
    if (this.sun.shadow.mapSize.x !== shadowSize) {
      this.sun.shadow.map?.dispose()
      this.sun.shadow.map = null
      this.sun.shadow.mapSize.set(shadowSize,shadowSize)
    }
    this.renderer.shadowMap.needsUpdate = true
    this.sun.color.set(night ? '#899ac5' : elevation < .5 ? '#ffb77a' : '#fff0d6')
    this.sun.intensity = (night ? .24 : .62 + elevation * 1.52) * (this.weather === 'clear' ? 1 : .48)
    this.sky.color.set(night ? '#a8bbec' : '#edf6ff')
    this.sky.groundColor.set(night ? '#706a88' : '#abb394')
    this.sky.intensity = night ? 1.05 : 1.32
    this.adaptive = quality === 'auto'
    this.pixelLimit = Math.min(devicePixelRatio || 1, quality === 'low' ? .85 : quality === 'standard' ? 1.5 : 2)
    this.resolution = this.pixelLimit
    this.lastDraw = this.slowDraws = this.fastDraws = 0
    this.renderer.setPixelRatio(this.resolution)
    this.overlay(this.state)
  }

  resize(width: number, height: number) {
    this.width = width
    this.height = height
    this.renderer.setSize(width, height, false)
    this.map.left = -width / 2
    this.map.right = width / 2
    this.map.top = height / 2
    this.map.bottom = -height / 2
    this.map.updateProjectionMatrix()
    this.orbit.aspect = width / height
    this.orbit.updateProjectionMatrix()
    this.eye.aspect = width / height
    this.eye.updateProjectionMatrix()
    this.events.draw()
  }

  focus(point: Point, span: number, animate = false) {
    const target = vec(this.p.toLocal(point))
    const zoom = THREE.MathUtils.clamp(this.width / span, this.controls.minZoom, this.controls.maxZoom)
    if (animate && !reducedMotion() && this.camera === this.map) {
      this.flight = { start: performance.now(), from: this.controls.target.clone(), to: target, fromZoom: this.map.zoom, toZoom: zoom }
    } else {
      this.map.position.add(target.clone().sub(this.controls.target))
      this.controls.target.copy(target)
      this.map.zoom = zoom
      this.map.updateProjectionMatrix()
      this.controls.update()
      this.map.updateMatrixWorld()
    }
    this.events.draw()
  }

  center() { return { center: this.p.toGeo([this.controls.target.x, this.controls.target.z]), metersPerPixel: 1 / this.map.zoom } }
  north() {
    const cam = this.renderCamera()
    const p = this.camera === this.map ? this.controls.target : this.eye.position
    const a = p.clone().project(cam), b = p.clone().add(new THREE.Vector3(0, 0, -30)).project(cam)
    if (this.camera === this.eye) return this.eye.rotation.y * 180 / Math.PI
    return Math.atan2((b.x - a.x) * this.width, (b.y - a.y) * this.height) * 180 / Math.PI
  }

  zoom(factor: number, anchor?: { x: number; y: number }) {
    if (this.camera === this.eye) return
    const old = anchor && this.unproject(anchor.x, anchor.y)
    this.flight = undefined
    this.map.zoom = THREE.MathUtils.clamp(this.map.zoom / factor, this.controls.minZoom, this.controls.maxZoom)
    this.map.updateProjectionMatrix()
    const next = anchor && this.unproject(anchor.x, anchor.y)
    if (old && next) {
      const delta = vec(this.p.toLocal(old)).sub(vec(this.p.toLocal(next)))
      this.map.position.add(delta)
      this.controls.target.add(delta)
    }
    this.controls.update()
    this.events.draw()
  }

  resetNorth() {
    const delta = this.map.position.clone().sub(this.controls.target)
    this.map.position.copy(this.controls.target).add(new THREE.Vector3(0, delta.y, Math.hypot(delta.x, delta.z)))
    this.controls.update()
    this.events.draw()
  }
  setAngleLock(locked: boolean) {
    this.angleLocked = locked
    this.controls.enableRotate = !locked && !this.topDown
  }

  setTopDown(enabled: boolean) {
    if (enabled === this.topDown) return
    this.flight = undefined
    if (enabled) this.orbitOffset.copy(this.map.position).sub(this.controls.target)
    this.topDown = enabled
    this.updateReview()
    this.controls.minPolarAngle = enabled ? .00001 : .12
    const offset = enabled ? new THREE.Vector3(0, 2200, .022) : this.orbitOffset
    this.map.position.copy(this.controls.target).add(offset)
    this.setAngleLock(this.angleLocked)
    this.controls.update()
    this.map.updateMatrixWorld()
  }

  private atmosphere() {
    const eye = this.camera === this.eye
    const sky = this.night ? '#222b42' : this.weather === 'clear' ? '#c4dbea' : '#afb9bd'
    this.scene.background = new THREE.Color(eye ? sky : palette(this.night).land)
    this.scene.fog = this.weather === 'fog' ? new THREE.FogExp2(sky, .0026) : eye ? new THREE.Fog(sky, 180, 950) : null
  }

  accuracyInventory():Record<string,number> {
    return {...this.landscapeDetail?.placed,illustrative_tree:this.sceneDetail?.landscapeTrees.length ?? 0}
  }
  setReview(layers: ReviewLayers) {
    this.review = layers
    this.updateReview()
    this.events.draw()
  }
  private updateReview() {
    const mapped = this.review.mapped && this.camera !== this.eye
    if (this.sceneDetail) {
      this.sceneDetail.decorative.visible = !mapped
      this.sceneDetail.vegetation.visible = this.review.vegetation
    }
    if (this.landscapeDetail) {
      this.landscapeDetail.inferred.visible = this.review.vegetation && !mapped
      this.landscapeDetail.barriers.visible = this.review.barriers || this.camera === this.eye
    }
    if (this.gradedPlan) this.gradedPlan.visible = this.topDown && this.camera !== this.eye && (this.review.mapped || this.review.relief)
    const show = this.review.relief && this.topDown && this.camera !== this.eye
    if (show && !this.reviewMesh && this.terrain) {
      this.reviewMesh = terrainReview(this.terrain)
      this.scene.add(this.reviewMesh)
    }
    if (this.reviewMesh) this.reviewMesh.visible = show
  }
  releasePlayPointer() {
    if (!this.playing) return
    const canvas = this.renderer.domElement
    if (this.pointer && canvas.hasPointerCapture(this.pointer.id)) canvas.releasePointerCapture(this.pointer.id)
    this.pointer = undefined
    this.pressed = 0
  }
  playSession() {
    if (!this.play) {
      this.play = new PlaySession(this.data,[],this.terrain)
      for (const piece of this.landscapeDetail?.colliders ?? []) {
        if (piece.end) this.play.world.addBarrier([piece.point,piece.end],piece.radius,piece.height,piece.id)
        else this.play.world.addCylinder(piece.point,piece.radius,piece.height,piece.id)
      }
      this.play.atmosphere = this.playAtmosphere
      this.scene.add(this.play.root)
      this.play.root.visible = false
    }
    return this.play
  }
  enterPlay() {
    const play = this.playSession()
    play.root.visible = true
    this.playing = true
    this.camera = this.eye
    this.updateReview()
    this.controls.enabled = false
    this.atmosphere()
    this.events.draw()
  }
  setEye(point: Point, heading: number, pitch = -.08, y = 1.7) {
    if (this.camera !== this.eye) { this.camera = this.eye; this.atmosphere() }
    this.controls.enabled = false
    const p = this.p.toLocal(point)
    this.eye.position.copy(vec(p, this.groundHeight(p)+y+.32))
    this.lookAt.set(Math.sin(heading) * Math.cos(pitch), Math.sin(pitch), -Math.cos(heading) * Math.cos(pitch)).add(this.eye.position)
    this.eye.lookAt(this.lookAt)
    this.eye.updateMatrixWorld()
    this.events.draw()
  }
  exitEye() {
    this.playing = false
    if (this.play) this.play.root.visible = false
    this.camera = this.map; this.updateReview(); this.controls.enabled = true; this.atmosphere(); this.events.draw() }

  perspectiveFit(points: Point[], availableWidth: number, availableHeight: number, padding: number) {
    const projected = points.map(this.p.toLocal)
    const xs = projected.map(([x])=>x), zs = projected.map(([,z])=>z)
    const center:Point = [(Math.min(...xs)+Math.max(...xs))/2,(Math.min(...zs)+Math.max(...zs))/2]
    const towardCamera = this.map.position.clone().sub(this.controls.target).normalize()
    const right = new THREE.Vector3(0,1,0).cross(towardCamera).normalize()
    const up = towardCamera.clone().cross(right)
    const tangent = Math.tan(THREE.MathUtils.degToRad(this.orbit.fov/2))
    const horizontal = tangent*availableWidth/this.height/padding
    const vertical = tangent*availableHeight/this.height/padding
    let distance = 0
    for (const [x,z] of projected) {
      const relative = new THREE.Vector3(x-center[0],0,z-center[1])
      distance = Math.max(distance, relative.dot(towardCamera) + Math.max(
        Math.abs(relative.dot(right))/horizontal, Math.abs(relative.dot(up))/vertical,
      ))
    }
    return { center:this.p.toGeo(center), metersPerPixel:distance*2*tangent/this.height }
  }

  private orbitKey = ''
  private renderCamera() {
    if (this.camera === this.eye) return this.eye
    if (this.topDown) {
      const target = this.controls.target
      // OrbitControls keeps its near-vertical pan rig; the scene itself is projected straight down.
      this.overhead.position.set(target.x,target.y+2200,target.z)
      this.overhead.lookAt(target)
      this.overhead.projectionMatrix.copy(this.map.projectionMatrix)
      this.overhead.projectionMatrixInverse.copy(this.map.projectionMatrixInverse)
      this.overhead.updateMatrixWorld()
      return this.overhead
    }
    const target = this.controls.target
    const key = [target.x,target.y,target.z,this.map.position.x,this.map.position.y,this.map.position.z,this.map.zoom,this.height].join('/')
    if (this.orbitKey === key) return this.orbit
    this.orbitKey = key
    const distance = this.height / (2 * this.map.zoom * Math.tan(THREE.MathUtils.degToRad(this.orbit.fov/2)))
    this.orbit.position.copy(this.map.position).sub(target).normalize().multiplyScalar(distance).add(target)
    this.orbit.lookAt(target)
    this.orbit.updateMatrixWorld()
    return this.orbit
  }

  get streetPosition(): Point { return [this.eye.position.x,this.eye.position.z] }

  streetLabel(point: Point, buildingId?: string) {
    const eye = this.streetPosition
    let anchor = point
    if (buildingId) {
      let edges = this.streetEdges.get(buildingId)
      if (!edges) {
        const building = this.data.buildings.find(b => b.id === buildingId)
        edges = building ? polygons(building.geometry).flatMap(rings => rings.flatMap(ring =>
          ring.slice(1).map((end,i):[Point,Point] => [this.p.toLocal(ring[i]),this.p.toLocal(end)]))) : []
        this.streetEdges.set(buildingId,edges)
      }
      let nearest = Infinity
      for (const [a,b] of edges) {
        const match = nearestOnSegment(eye,a,b)
        // Move the street sign slightly toward the viewer to clear the facade trim.
        const p = lerp(match.point,eye,Math.min(1,.7/Math.max(match.gap,.01)))
        const at = this.projectLocal(p,2.7)
        if (at.visible && match.gap < nearest) {
          anchor = p
          nearest = match.gap
        }
      }
      if (nearest === Infinity) return undefined
    }
    const height = buildingId ? 2.7 : 1.65
    const at = this.projectLocal(anchor,height)
    if (!at.visible) return undefined
    const target = vec(anchor,this.groundHeight(anchor)+height)
    const direction = target.sub(this.eye.position)
    const length = direction.length()
    if (length < 2) return undefined
    this.streetRay.set(this.eye.position,direction.normalize())
    this.streetRay.far = Math.max(0,length-.35)
    const obscured = this.streetRay.intersectObjects([...this.buildingMeshes.values()],false).some(hit => hit.object.userData.id !== buildingId)
    if (!obscured) return at
  }

  private projectLocal(p:Point,height:number,buildingId?:string) {
    const v = vec(p, (buildingId ? this.bases.get(buildingId) ?? this.groundHeight(p) : this.groundHeight(p)) + height * heightScale).project(this.renderCamera())
    return { x: (v.x + 1) * this.width / 2, y: (1 - v.y) * this.height / 2, visible: v.z >= -1 && v.z <= 1 && Math.abs(v.x) < 1.04 && Math.abs(v.y) < 1.04 }
  }

  project(point:Point,height=0,buildingId?:string) { return this.projectLocal(this.p.toLocal(point),height,buildingId) }

  private cast(x: number, y: number) { this.ray.setFromCamera(new THREE.Vector2(x / this.width * 2 - 1, 1 - y / this.height * 2), this.renderCamera()) }
  unproject(x: number, y: number) {
    this.cast(x, y)
    const hit = this.groundHit()
    if (hit) return this.p.toGeo([hit.x, hit.z])
  }
  private groundHit() {
    return this.terrainMesh ? this.ray.intersectObject(this.terrainMesh)[0]?.point : this.ray.ray.intersectPlane(this.floor, new THREE.Vector3())
  }
  private buildingHit() { return this.ray.intersectObjects([...this.buildingMeshes.values()],false)[0] }
  pick(x: number, y: number) {
    this.cast(x,y)
    return this.buildingHit()?.object.userData.id as string | undefined
  }

  private fitShadows() {
    const target = this.controls.target
    const width = Math.max(this.width,this.height)/this.map.zoom
    const halfSpan = this.camera === this.eye ? 520 : Math.max(420,Math.min(1900,Math.ceil(width*.76/200)*200))
    const subject = this.camera === this.eye ? this.eye.position : target
    const snap = halfSpan/8
    const x = Math.round(subject.x/snap)*snap, z = Math.round(subject.z/snap)*snap
    const key = [x,z,halfSpan].join('/')
    if (this.shadowKey === key) return
    this.shadowKey = key
    this.sun.target.position.set(x,0,z)
    this.sun.position.copy(this.sun.target.position).add(this.sunOffset)
    Object.assign(this.sun.shadow.camera,{left:-halfSpan,right:halfSpan,top:halfSpan,bottom:-halfSpan})
    this.sun.shadow.camera.updateProjectionMatrix()
    this.renderer.shadowMap.needsUpdate = true
  }

  render() {
    const now = performance.now()
    const elapsed = now - this.lastDraw
    this.lastDraw = now
    this.slowDraws = elapsed > 38 && elapsed < 550 ? this.slowDraws + 1 : 0
    this.fastDraws = elapsed < 22 ? this.fastDraws + 1 : 0
    const minResolution = Math.min(.66,this.pixelLimit)
    if (this.adaptive && this.slowDraws >= 10 && this.resolution > minResolution) {
      this.resolution = Math.max(minResolution,this.resolution-.18)
      this.renderer.setPixelRatio(this.resolution)
      this.slowDraws = 0
    } else if (this.adaptive && this.fastDraws >= 100 && this.resolution < this.pixelLimit) {
      this.resolution = Math.min(this.pixelLimit,this.resolution+.12)
      this.renderer.setPixelRatio(this.resolution)
      this.fastDraws = 0
    }
    if (this.flight && this.camera === this.map) {
      const { start, from, to, fromZoom, toZoom } = this.flight
      const t = Math.min(1, (performance.now() - start) / 500)
      const smooth = 1 - (1 - t) ** 3
      const position = from.clone().lerp(to, smooth)
      this.map.position.add(position.clone().sub(this.controls.target))
      this.controls.target.copy(position)
      this.map.zoom = THREE.MathUtils.lerp(fromZoom, toZoom, smooth)
      this.map.updateProjectionMatrix()
      if (t === 1) this.flight = undefined
      else this.events.draw()
    }
    if (this.camera === this.map) this.controls.update()
    if (this.playing) {
      this.play?.update(now,this.eye)
      if (!this.play?.paused && !document.hidden) this.events.draw()
    }
    this.camera.updateMatrixWorld()
    const showFacades = this.camera === this.eye || this.map.zoom > .67
    for (const mesh of this.sceneDetail?.fineDetails ?? []) {
      mesh.visible = showFacades
    }
    if (this.pedestrians) {
      this.pedestrians.body.visible = this.pedestrians.head.visible = this.animateLife && showFacades && !this.playing && !this.review.mapped
      if (this.pedestrians.body.visible) {
        this.pedestrians.update(performance.now()/1000,this.groundHeight)
        this.events.draw()
      }
    }
    if(this.renderer.shadowMap.enabled) this.fitShadows()
    this.renderer.render(this.scene, this.renderCamera())
    if (this.renderer.domElement.parentElement?.dataset.visualPreset || (this.playing && this.renderer.domElement.parentElement?.dataset.player)) {
      const {calls,triangles} = this.renderer.info.render
      this.renderer.domElement.dataset.renderCounts = JSON.stringify({calls,triangles})
      this.renderer.domElement.dataset.sceneCamera = this.camera === this.eye ? 'street' : this.topDown ? 'overhead' : 'perspective'
    }
  }

  destroy() {
    this.cleanup.abort()
    this.controls.dispose()
    this.play?.root.removeFromParent()
    this.play?.dispose()
    this.clearOverlay()
    this.scene.traverse(node => {
      if (node instanceof THREE.Mesh || node instanceof THREE.LineSegments || node instanceof THREE.Points) {
        node.geometry.dispose()
        const materials = Array.isArray(node.material) ? node.material : [node.material]
        for (const material of materials) material.dispose()
      }
    })
    for (const building of this.buildingMeshes.values()) building.geometry.dispose()
    this.buildingMeshes.clear()
    this.pickingMaterial.dispose()
    this.contactShade?.dispose()
    this.sceneDetail?.atlas.dispose()
    this.finishes.dispose()
    this.sun.shadow.dispose()
    this.renderer.dispose()
  }
}
