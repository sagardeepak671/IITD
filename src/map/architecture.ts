import type { FacadeType } from './facades.ts'
import type { Building } from '../data.ts'

interface Architecture {
  look: FacadeType; floorHeight: number; roofService?: boolean; bay: number; glazing: number; frame: number; shade: number
  ledge: boolean; piers: boolean; roofPitch?: number; ribbonWindows?: boolean; galleryDepth?: number; steppedRoof?: boolean; finish?: 'concrete' | 'brick'; wall?: string; cap?: string
}

const base: Architecture = { look:'utility', floorHeight:3.2, bay: 4.4, glazing: .46, frame: .12, shade: .48, ledge: false, piers: false }
// These footprint-specific treatments are visual approximations, in addition to the sourced landmarks below.
const campusProfiles: Record<string, Partial<Architecture>> = {
  'way/272259457': {look:'institutional', roofService:true, bay: 5.4, glazing: .77, shade: .86, ledge: true, ribbonWindows: true, wall: '#b39183', cap: '#bcb1a3'},
  'way/272261119': {look:'institutional', bay:4.2, glazing:.64, ledge:true, piers:true, galleryDepth:1.44, steppedRoof:true, finish:'concrete', wall:'#c4af92', cap:'#bbb09d'},
  'way/358870961': {bay:3.2, glazing:.43, shade:.78, ledge:true, wall:'#c2a184', cap:'#a99c8a'},
  'way/358870962': {bay:3.2, glazing:.46, shade:.8, ledge:true, wall:'#c6a288', cap:'#a9a093'},
  'way/358870963': {bay:3.6, glazing:.56, shade:.68, ledge:true, wall:'#d1b18e', cap:'#b4ab99'},
  'way/358768033': {look:'workshop', bay:6, glazing:.66, floorHeight:4, wall:'#b6a895', cap:'#aeb1a9'},
  'way/1088204564': {look:'research', bay:4.6, glazing:.68, ledge:true, wall:'#bfaa94'},
  'way/1088204565': {look:'research', bay:4.6, glazing:.65, ledge:true, wall:'#bba995'},
  'way/543282135': {bay:3.2, glazing:.44, shade:.75, ledge:true, wall:'#c5aa91', cap:'#a89c90'},
}
const types: Record<string, Partial<Architecture>> = {
  academic: {look:'academic', floorHeight:3.5, bay: 4.3, glazing: .65, piers: true, wall: '#ae7861', cap: '#b7aa97'},
  hostel: {look:'hostel', bay: 3.55, galleryDepth: .9, glazing: .45, ledge: true, wall: '#d3ad91', cap: '#b9a38a'},
  health: {look:'institutional', bay: 4.2, glazing: .7, ledge: true, wall: '#e3dac8', cap: '#c4c1b3'},
  food: {look:'storefront', floorHeight:3.8, bay: 3.5, glazing: .8, shade: .9, wall: '#c6a482'},
  sports: {look:'hall', floorHeight:4.1, bay: 7, glazing: .55, piers: true, wall: '#b8bcb4', cap: '#979d98'},
}
export const landmarks: Record<string, Partial<Architecture> & {source: string}> = {
  lhc: {look:'hall', floorHeight:4.1, bay: 5.2, glazing: .82, steppedRoof:true, finish:'concrete', shade: .92, piers: true, ledge: true, wall: '#d7c7b1', cap: '#c2b9aa',
    source: 'https://rti.iitd.ac.in/sites/default/files/inst_manuals/annual%20report%202015-16.pdf'},
  main: {look:'academic', roofService:true, bay: 2.25, glazing: .7, galleryDepth:.86, piers: true, ledge: true, wall: '#bb7958', cap: '#bdb4a5',
    source: 'https://commons.wikimedia.org/wiki/File:IIT_Delhi_main_building.jpg'},
  dogra: {look:'hall', floorHeight:4.5, bay: 8, glazing: .26, shade: .64, piers: true, ledge:true, roofPitch:.18, wall: '#a99c8a', cap: '#a9a396',
    source: 'https://commons.wikimedia.org/wiki/File:Dogra_Hall_and_Main_Building_of_IIT_Delhi.jpg'},
}

export function architecture(building: Building): Architecture {
  const residential = (building.heightM <= 8 && building.category === 'other')
  const variant = (Number(building.id.split('/')[1]) || 0)%4
  const fallback: Partial<Architecture> = residential
    ? {look:'residential', bay:2.8, glazing:.42, floorHeight:3.15, shade:.24,
      wall:['#cfba9a','#c7b19a','#c2bdb0','#b9a491'][variant],
      cap:['#aaa79b','#b3a594','#aaa49d','#9f9f96'][variant]}
    : {}
  return { ...base, ...fallback, ...types[building.category], ...campusProfiles[building.id], ...landmarks[building.appearance ?? ''] }
}
