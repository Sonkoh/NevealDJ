/** is `a` a published version (1.2.3) later than `b`? */
export function newer(a: unknown, b: string): a is string {
  if (typeof a !== "string" || !/^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(a)) return false;
  const x = a.split(".").map(Number), y = b.split(".").map(Number), i = x.findIndex((n, k) => n !== y[k]);
  return i >= 0 && x[i] > y[i];
}
