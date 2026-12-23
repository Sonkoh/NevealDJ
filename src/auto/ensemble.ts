/**
 * Small rigs. With four lights there are no masses to move: each light is a musician. Three resources make up for the
 * number: each light has several places to look at and takes a new one while it is off, nobody waits aside for long,
 * and the optics (prism, zoom) turn one beam into many for the big moments.
 */
const hash = (n: number): number => { let t = Math.imul((n | 0) ^ 0x9e3779b9, 0x85ebca6b); t ^= t >>> 13; t = Math.imul(t, 0xc2b2ae35); return ((t ^ (t >>> 16)) >>> 0) / 4294967296; };

/** 1 = a handful of lights, 0 = enough of them to work in groups */
export const compactness = (lights: number): number => (lights <= 0 ? 0 : Math.max(0, Math.min(1, (13 - lights) / 6)));

/** where a light points, relative to the target: across (-1..1), height (0 = heads of the audience, 1 = high), depth (0 = near, 1 = back of the room) */
export type Place = readonly [number, number, number];

/** pictures that read well with very few beams. `x` = place in the row, -1..1 */
export const PICTURES: readonly ((x: number) => Place)[] = [
  (x) => [x * 1.4, 0.5, 0.5], // open fan
  (x) => [-x * 1.3, 0.35, 0.6], // cross
  (x) => [x * 0.45, 1, 0.3], // columns to the sky
  () => [0, 0.05, 0.45], // all in one point of the floor
  () => [1.2, 0.4, 0.6], // everybody to one side
  () => [-1.2, 0.4, 0.6], // and to the other
  (x) => [x * 0.6, 0.15, 1], // straight over the audience
  (x) => [x * 1.6, 0, 0.15], // to the floor, very open
  () => [0, 1, 0.7], // all in one point of the air
];

/** four different pictures that make a sentence; they come back with it */
export function pictures(seed: number): number[] {
  const all = PICTURES.map((_, i) => i).sort((a, b) => hash(seed + a * 131) - hash(seed + b * 131));
  return all.slice(0, 4);
}
