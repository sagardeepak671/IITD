import { architecture } from './architecture.ts'
import type { Area, Building, Path } from '../data.ts'

export const palette = (night: boolean) => night ? {
  land: '#191e28', campus: '#303b3d', boundary: '#5d756d', grid: '#353943',
  water: '#376481', sports: '#405b4d', green: '#3d5046', woods: '#354a3d',
  road: '#687075', roadEdge: '#484f55', path: '#909088', stroke: '#6f6774',
  route: '#ff8a6b', routeEdge: '#271e29', gps: '#65b0ff', tree: '#476953',
} : {
  land: '#c5d1b1', campus: '#a4c47f', boundary: '#95aa83', grid: '#d8d9cb',
  water: '#a2c7c7', sports: '#a6bd7b', green: '#91b76c', woods: '#71975e',
  road: '#777b77', roadEdge: '#9c9279', path: '#d9c9a8', stroke: '#9b887e',
  route: '#ae422b', routeEdge: '#fff8ec', gps: '#3272bb', tree: '#79945c',
}

export function facade(building: Building, night: boolean) {
  const appearance = building.appearance
  if (night) return appearance === 'lhc' ? '#6d6068' : ['academic', 'student'].includes(building.category) ? '#69565a' : '#555764'
  return architecture(building).wall ?? '#c5b7a2'
}

export function roof(building: Building, night: boolean) {
  if (night) return building.appearance ? '#9f7c78' : '#7e7581'
  return architecture(building).cap ?? '#c1b9a9'
}

export const footPath = (path: Path) => ['footway', 'path', 'pedestrian', 'steps', 'cycleway'].includes(path.highway)

export function pathWidth(path: Path) {
  if (footPath(path)) return 2.7
  if (path.highway === 'service') return 6.5
  return 10
}

export const areaColor = (area: Area, night: boolean) => palette(night)[area.kind]
