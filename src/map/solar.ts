import type { Point } from '../data.ts'

/** Approximate solar direction for a Delhi calendar date and IST decimal hour. */
export function solarDirection([longitude,latitude]:Point, hour:number, date:Date) {
  const fields = new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(date)
  const field = (name:string) => Number(fields.find(part=>part.type===name)?.value)
  const year=field('year'), month=field('month'), day=field('day')
  const dayOfYear = (Date.UTC(year,month-1,day)-Date.UTC(year,0,0))/86400000
  const rad = Math.PI/180
  const gamma = 2*Math.PI/365 * (dayOfYear-1+(hour-12)/24)
  const equationOfTime = 229.18*(.000075+.001868*Math.cos(gamma)-.032077*Math.sin(gamma)
    -.014615*Math.cos(2*gamma)-.040849*Math.sin(2*gamma))
  const declination=.006918-.399912*Math.cos(gamma)+.070257*Math.sin(gamma)
    -.006758*Math.cos(2*gamma)+.000907*Math.sin(2*gamma)-.002697*Math.cos(3*gamma)+.00148*Math.sin(3*gamma)
  const h = (hour*15+longitude-82.5+equationOfTime/4-180)*rad
  const phi = latitude*rad
  return {
    east: -Math.cos(declination)*Math.sin(h),
    up: Math.sin(phi)*Math.sin(declination)+Math.cos(phi)*Math.cos(declination)*Math.cos(h),
    south: Math.sin(phi)*Math.cos(declination)*Math.cos(h)-Math.cos(phi)*Math.sin(declination),
  }
}
