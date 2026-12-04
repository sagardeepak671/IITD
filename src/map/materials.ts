import * as THREE from 'three'

export type SurfaceFinish = 'brick' | 'concrete' | 'roof' | 'asphalt' | 'paving' | 'grass' | 'court' | 'water'
const repeatSize: Record<SurfaceFinish, number> = {
  brick: 8, concrete: 12, roof: 14, asphalt: 13, paving: 8, grass: 18, court: 16, water: 20,
}
const roughness: Record<SurfaceFinish, number> = {
  brick: .89, concrete: .82, roof: .86, asphalt: .94, paving: .86, grass: 1, court: .78, water: .32,
}

export class CampusMaterials {
  private textures = new Map<SurfaceFinish, THREE.CanvasTexture>()
  constructor(private anisotropy: number) {}

  apply(material: THREE.MeshStandardMaterial | THREE.MeshLambertMaterial, geometry: THREE.BufferGeometry, finish: SurfaceFinish, vertical = false) {
    const position = geometry.getAttribute('position')
    const normal = geometry.getAttribute('normal')
    const uv = new Float32Array(position.count * 2)
    const tile = repeatSize[finish]
    for (let i = 0; i < position.count; i++) {
      const x = position.getX(i), z = position.getZ(i)
      uv[i*2] = (vertical ? x * normal.getZ(i) - z * normal.getX(i) : x) / tile
      uv[i*2+1] = (vertical ? position.getY(i) : -z) / tile
    }
    geometry.setAttribute('uv',new THREE.BufferAttribute(uv,2))
    material.map = this.texture(finish)
    if (material instanceof THREE.MeshStandardMaterial) material.roughness = roughness[finish]
  }

  private texture(finish: SurfaceFinish) {
    const cached = this.textures.get(finish)
    if (cached) return cached
    const canvas = document.createElement('canvas')
    const size = canvas.width = canvas.height = 1024
    const ctx = canvas.getContext('2d')!
    let state = 26911 + finish.length * 131
    const sample = () => {
      state = (Math.imul(state,1664525)+1013904223)>>>0
      return state/4294967296
    }
    ctx.fillStyle = '#ebebeb'
    ctx.fillRect(0,0,size,size)
    if (finish === 'brick' || finish === 'paving' || finish === 'roof') {
      const rows = finish === 'brick' ? 36 : finish === 'paving' ? 14 : 8
      const columns = finish === 'brick' ? 16 : finish === 'paving' ? 12 : 8
      const width = size/columns, height = size/rows
      ctx.fillStyle = finish === 'roof' ? '#dcdcdc' : '#bdbdbd'
      ctx.fillRect(0,0,size,size)
      for (let row=0;row<rows;row++) for (let col=-1;col<columns;col++) {
        const x = (col + (finish === 'brick' && row%2 ? .5 : 0))*width
        const y = row*height, value = Math.floor(finish === 'roof' ? 231 + sample()*12 : 211 + sample()*37)
        ctx.fillStyle = `rgb(${value} ${value} ${value})`
        ctx.fillRect(x+1.5,y+1.5,width-3,height-3)
        ctx.fillStyle = '#ffffff2a'
        ctx.fillRect(x+1.5,y+1.5,width-3,1.5)
      }
    }
    const grain = finish === 'water' ? 2500 : finish === 'roof' ? 8500 : 19000
    for (let i=0;i<grain;i++) {
      const x=sample()*size, y=sample()*size
      const light=sample()>.53
      ctx.fillStyle=light ? '#ffffff27' : '#3a3a3a1d'
      ctx.fillRect(x,y,1+sample()*3,finish==='grass' ? 4 : 1+sample()*2)
    }
    const texture = new THREE.CanvasTexture(canvas)
    texture.colorSpace = THREE.SRGBColorSpace
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping
    texture.minFilter = THREE.LinearMipmapLinearFilter
    texture.magFilter = THREE.LinearFilter
    texture.anisotropy = this.anisotropy
    this.textures.set(finish,texture)
    return texture
  }

  dispose() { for (const texture of this.textures.values()) texture.dispose() }
}
