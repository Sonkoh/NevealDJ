export enum DMXGroup {
  A = "A",
  B = "B",
  C = "C",
  D = "D",
  E = "E",
  F = "F",
  G = "G",
  H = "H",
  I = "I",
  J = "J",
  K = "K",
  L = "L",
  M = "M",
  N = "N",
  O = "O",
  P = "P",
}

export const DMX_GROUP_VALUES = Object.values(DMXGroup);

export function isDMXGroup(value: unknown): value is DMXGroup {
  return typeof value === "string" && DMX_GROUP_VALUES.includes(value as DMXGroup);
}
