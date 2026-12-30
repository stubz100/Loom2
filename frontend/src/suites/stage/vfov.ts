/** Vertical field of view (degrees) for a focal length on a sensor whose width is `sensorMm`, at the frame aspect `w / h`. */
export const vfovFor = (focalMm: number, sensorMm: number, aspect: number): number => (2 * Math.atan((sensorMm / aspect) / (2 * focalMm)) * 180) / Math.PI
