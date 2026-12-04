import { polygons, type Building, type Polygon, type Point } from '../data.ts'
import { lerp, polygonContains } from '../geo.ts'

export const terraceFraction = .43

/** Drawn from the photographed low curved frontage. The setback is an estimate. */
export function lectureHallSections(building: Building): {lower:Polygon; upper:Polygon;front:[Point,Point]} | undefined {
  if (building.appearance !== 'lhc') return
  const [lower] = polygons(building.geometry)
  const outline = lower[0]
  if (outline.length !== 26) return
  const front:[Point,Point] = [outline[13],outline[19]]
  for(let i=1;i<20;i++) {
    if (!polygonContains(lerp(front[0],front[1],i/20),lower)) return
  }
  const upper = [outline.slice(0,14).concat(outline.slice(19)),...lower.slice(1)]
  if (upper.slice(1).some(hole=>hole.some(p=>!polygonContains(p,[upper[0]])))) return
  return {lower,upper,front}
}
