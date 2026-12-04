import * as T from 'three'
import type { Point } from '../data.ts'

const designs = {
  academic: ['#b7ad9d', '#293f49', 2],
  institutional: ['#ddccb1', '#465e66', 1],
  research: ['#8b9e9f', '#315462', 3],
  hostel: ['#d5bd9d', '#3e5055', 2],
  residential: ['#baaa94', '#475456', 2],
  hall: ['#baa48b', '#37515b', 3],
  workshop: ['#b4b1a5', '#536469', 1],
  storefront: ['#dac4a7', '#496267', 3],
  utility: ['#aba69b', '#4b5658', 1],
} as const
export type FacadeType = keyof typeof designs
const types = Object.keys(designs) as FacadeType[]
const size = 512
const inset = 4

interface Bay {
  center: Point
  axis: Point
  side: Point
  elevation: number
  width: number
  height: number
  kind: FacadeType
  lit: boolean
}

export class FacadeBatches {
  private chunks = new Map<string,{vertices:number[];uvs:number[]}>()
  private color: T.CanvasTexture
  private emission: T.CanvasTexture
  private material: T.MeshLambertMaterial

  constructor(anisotropy: number) {
    const colors = this.paint(false, anisotropy)
    const emissions = this.paint(true, anisotropy)
    this.color = colors
    this.emission = emissions
    this.material = new T.MeshLambertMaterial({
      map: colors, emissiveMap: emissions, emissive:'#ffd19a', emissiveIntensity:0, side:T.DoubleSide,
    })
  }

  add(bay: Bay) {
    if (bay.width <= .2 || bay.height <= .2) return
    const [x,z] = bay.center
    const [dx,dz] = bay.axis
    const [nx,nz] = bay.side
    const chunkKey = [Math.floor(x/180),Math.floor(z/180)].join('/')
    const chunk = this.chunks.get(chunkKey) ?? { vertices:[],uvs:[] }
    this.chunks.set(chunkKey,chunk)
    const xx = x+nx*.12, zz = z+nz*.12
    const a = [xx-dx*bay.width/2,bay.elevation-bay.height/2,zz-dz*bay.width/2]
    const b = [xx+dx*bay.width/2,bay.elevation-bay.height/2,zz+dz*bay.width/2]
    const c = [xx+dx*bay.width/2,bay.elevation+bay.height/2,zz+dz*bay.width/2]
    const d = [xx-dx*bay.width/2,bay.elevation+bay.height/2,zz-dz*bay.width/2]
    const index = types.indexOf(bay.kind) + (bay.lit ? types.length : 0)
    const columns = 5
    // Each tile is isolated by a matching 4 px gutter and UVs land inside it.
    const cell = 102
    const u = (index%columns*cell+inset)/size, v = 1-(Math.floor(index/columns)*cell+inset)/size
    const span = (cell-inset*2)/size
    chunk.vertices.push(...a,...b,...c,...a,...c,...d)
    chunk.uvs.push(u,v-span,u+span,v-span,u+span,v,u,v-span,u+span,v,u,v)
  }

  build(scene: T.Object3D) {
    for (const chunk of this.chunks.values()) {
      const geometry = new T.BufferGeometry()
      geometry.setAttribute('position',new T.Float32BufferAttribute(chunk.vertices,3))
      geometry.setAttribute('uv',new T.Float32BufferAttribute(chunk.uvs,2))
      geometry.computeVertexNormals()
      const mesh = new T.Mesh(geometry,this.material)
      mesh.receiveShadow = true
      scene.add(mesh)
    }
    this.chunks.clear()
  }

  light(night: number) { this.material.emissiveIntensity = night*.95 }
  dispose() { this.color.dispose(); this.emission.dispose(); this.material.dispose() }

  private paint(emissive: boolean, anisotropy: number) {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = size
    const ctx = canvas.getContext('2d')!
    const cell = 102
    ctx.fillStyle = emissive ? '#000' : '#879095'
    ctx.fillRect(0,0,size,size)
    for(let index=0;index<types.length*2;index++) {
      const [frame,glass,panes] = designs[types[index%9]]
      const x=index%5*cell,y=Math.floor(index/5)*cell
      const lit=index>=9
      ctx.fillStyle=emissive ? '#000' : frame
      ctx.fillRect(x,y,cell,cell)
      if(!emissive) {
        ctx.fillStyle='#252c2b'
        ctx.fillRect(x+8,y+9,cell-16,cell-18)
      }
      const paneWidth=(cell-25)/panes
      for(let pane=0;pane<panes;pane++) {
        const left=x+12+pane*paneWidth
        ctx.fillStyle=emissive ? (lit && (pane !== 1 || panes===2) ? '#d4ad74':'#000') : glass
        ctx.fillRect(left,y+13,paneWidth-2.5,cell-25)
        if(!emissive) {
          ctx.fillStyle='#bad5dd52'
          ctx.fillRect(left,y+13,paneWidth-2.5,11)
          ctx.fillStyle='#172c343a'
          ctx.fillRect(left,y+cell-26,paneWidth-2.5,14)
        }
      }
      if(!emissive) {
        ctx.fillStyle='#ece3caaa'
        ctx.fillRect(x+5,y+cell-10,cell-10,3)
      }
    }
    const atlas = new T.CanvasTexture(canvas)
    atlas.colorSpace=T.SRGBColorSpace
    atlas.minFilter=T.LinearMipmapLinearFilter
    atlas.anisotropy=anisotropy
    return atlas
  }
}
