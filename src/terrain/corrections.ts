import { isPoint, type Point } from '../data.ts'
import { safeUrl } from '../data.ts'

export const correctionKinds = ['tree','barrier','path','building','elevation','step'] as const
export type CorrectionKind = typeof correctionKinds[number]
export type Correction = {
  type:'Feature'; id:string
  geometry: {type:'Point';coordinates:Point} | {type:'LineString';coordinates:Point[]}
  properties: {kind:CorrectionKind; featureId?:string; date:string; evidence:string; method:string; accuracyM:number;
    notes:string; confidence:'observed'|'surveyed'|'official'; elevationM?:number; datum?:'EPSG:3855'|'relative'}
}
export type CorrectionFile = {type:'FeatureCollection';version:1;features:Correction[]}

export function validateCorrections(raw: unknown, inCampus: (point:Point)=>boolean): CorrectionFile {
  const file=raw as Partial<CorrectionFile> | null
  if (file?.type!=='FeatureCollection' || file.version!==1 || !Array.isArray(file.features) || file.features.length>500) throw new Error('Expected a version 1 correction collection with at most 500 records.')
  const ids = new Set<string>()
  for (const record of file.features) {
    const p=record?.properties, g=record?.geometry
    if (record?.type!=='Feature' || typeof record.id!=='string' || !/^observation-[a-z0-9-]{4,60}$/.test(record.id)||ids.has(record.id)) throw new Error('Missing or duplicate correction ID.')
    ids.add(record.id)
    if (!p || !correctionKinds.includes(p.kind) ||
      (p.featureId!==undefined && (typeof p.featureId!=='string' || !/^(node|way|relation)\/\d+(?::\d+)?$/.test(p.featureId))) ||
      typeof p.date!=='string' || !/^\d{4}-\d{2}-\d{2}$/.test(p.date) || !Number.isFinite(Date.parse(p.date)) ||
      typeof p.evidence!=='string' || !safeUrl(p.evidence) || !p.evidence.startsWith('https://') ||
      typeof p.method!=='string' || p.method.trim().length<2 || p.method.length>160 ||
      typeof p.notes!=='string' || p.notes.length>1000 ||
      !Number.isFinite(p.accuracyM) || !(p.accuracyM>0 && p.accuracyM<=100) ||
      !['observed','surveyed','official'].includes(p.confidence)) throw new Error('Add a date, HTTPS evidence, method and estimated accuracy in metres.')
    if (!g || (g.type==='Point' ? !isPoint(g.coordinates) || !inCampus(g.coordinates)
      : g.type!=='LineString' || !Array.isArray(g.coordinates) || g.coordinates.length<2 || g.coordinates.length>100 ||
      g.coordinates.some(q=>!isPoint(q) || !inCampus(q)))) throw new Error('Use lon,lat coordinates inside the reviewed campus boundary.')
    if (p.kind==='elevation' && (g.type!=='Point' || !Number.isFinite(p.elevationM) || p.datum!=='EPSG:3855' || p.elevationM!<100 || p.elevationM!>500)) throw new Error('Ground controls require one point and EGM2008 orthometric metres.')
    if (p.kind==='step' && (g.type!=='Point' || !Number.isFinite(p.elevationM) || p.datum!=='relative' || Math.abs(p.elevationM!)>25)) throw new Error('Step measurements require one point and a relative height in metres.')
    if (p.kind!=='elevation' && p.kind!=='step' && (p.elevationM!==undefined || p.datum!==undefined)) throw new Error('Only ground and step records carry elevation.')
  }
  return file as CorrectionFile
}

export function correctionCoordinates(value:string) {
  return value.trim().split(/\r?\n/).map(line=>{
    const fields=line.split(',').map(v=>v.trim())
    return fields.length===2 && fields.every(Boolean) ? fields.map(Number) : []
  }) as Point[]
}
