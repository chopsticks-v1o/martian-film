export const WORLD_SIZE = 7000

export const HAB = { x: 0, z: 0, flat: 70 }
export const ASCENT_PAD = { x: 150, z: -95, flat: 30 }
export const MESA = { x: -900, z: 700, r: 520, h: 210 }
export const CRATER = { x: 2520, z: -2330, r: 330, depth: 70, rim: 28 }
export const PICKUP = { x: 2140, z: -1930, flat: 45 }

export const ROUTE = [
  [24, -8],
  [260, -160],
  [620, -430],
  [980, -610],
  [1330, -930],
  [1620, -1280],
  [1900, -1640],
  [2140, -1930]
]

export function routePoint(u) {
  const n = ROUTE.length - 1
  const f = Math.min(Math.max(u, 0), 1) * n
  const i = Math.min(Math.floor(f), n - 1)
  const k = f - i
  const a = ROUTE[Math.max(i - 1, 0)]
  const b = ROUTE[i]
  const c = ROUTE[i + 1]
  const d = ROUTE[Math.min(i + 2, n)]
  const k2 = k * k
  const k3 = k2 * k
  const cr = (p0, p1, p2, p3) => 0.5 * (2 * p1 + (p2 - p0) * k + (2 * p0 - 5 * p1 + 4 * p2 - p3) * k2 + (3 * p1 - p0 - 3 * p2 + p3) * k3)
  return { x: cr(a[0], b[0], c[0], d[0]), z: cr(a[1], b[1], c[1], d[1]) }
}
