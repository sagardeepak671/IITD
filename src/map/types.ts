import type { Point } from '../data.ts'
import type { Fix } from '../location.ts'
import type { Route } from '../routing.ts'

export type MapMode = '3d' | '2d'
export type Theme = 'auto' | 'day' | 'night' | 'custom'
export type Quality = 'auto' | 'low' | 'standard' | 'high'
export interface Environment {
  fixedDate?: string
  hour: number
  weather: 'clear' | 'cloudy' | 'fog' | 'rain'
  season: 'summer' | 'monsoon' | 'autumn' | 'winter'
  motion: boolean
}
export interface Overlay {
  selected?: string; route?: Route; fix?: Fix; endpointA?: Point; endpointB?: Point; walker?: Point; playing?: boolean
}
export interface ScreenPoint { x: number; y: number; visible: boolean }
export interface Frame { center: Point; metersPerPixel: number }
export interface Surface {
  render(): void
  resize(width: number, height: number): void
  focus(point: Point, span: number, animate?: boolean): void
  zoom(factor: number, anchor?: { x: number; y: number }): void
  center(): Frame
  resetNorth(): void
  north(): number
  setAngleLock(locked: boolean): void
  project(point: Point, height?: number, buildingId?: string): ScreenPoint
  unproject(x: number, y: number): Point | undefined
  pick(x: number, y: number): string | undefined
  style(night: boolean, hour: number, quality: Quality): void
  overlay(state: Overlay): void
  destroy(): void
}
export interface ViewCallbacks {
  draw: () => void
  pick: (point: Point, building?: string) => void
  lost: () => void
  look: (delta: number, vertical: number) => void
  motion: () => void
}
