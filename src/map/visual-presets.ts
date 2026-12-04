import type { MapMode } from './types.ts'

interface VisualPreset {
  place?: string
  span?: number
  clock: number
  mode?: MapMode
  fit?: boolean
  walk?: boolean
}

export const visualPresets: Record<string,VisualPreset> = {
  'academic-overview': {place:'way/44408525',span:880,clock:990},
  'academic-close': {place:'way/44408525',span:330,clock:600},
  'academic-topdown': {place:'way/44408525',span:440,clock:600,mode:'2d'},
  'lhc-close': {place:'relation/19120455',span:310,clock:600},
  'bharti-close': {place:'way/272261119',span:280,clock:600},
  'library-close': {place:'way/272259457',span:280,clock:600},
  'hostel-overview': {place:'way/358870961',span:610,clock:990},
  'hostel-close': {place:'way/358870961',span:290,clock:990},
  'residential-close': {place:'node/301037272',span:510,clock:600},
  'sports-overview': {place:'way/358765528',span:490,clock:990},
  'day-overview': {clock:990,fit:true},
  'night-overview': {clock:1200,fit:true},
  'night-close': {place:'relation/19120455',span:420,clock:1200},
  'campus-topdown': {clock:600,mode:'2d',fit:true},
  'street-level': {place:'relation/19120455',clock:600,walk:true},
  'street-night': {place:'relation/19120455',clock:1200,walk:true},
  'route-day': {clock:990},
  'route-topdown': {clock:990,mode:'2d'},
}

export function readVisualPreset(parameters:URLSearchParams) {
  const name = parameters.get('visual') ?? ''
  if(!Object.hasOwn(visualPresets,name)) return undefined
  return { ...visualPresets[name], name, clean:parameters.get('clean') === '1', showCard:parameters.get('card') === '1' }
}
