// @ts-check
// Travel-time providers. A provider is any async function
//   (from, to, departAt) => { minutes, km } | null
// so the engine never depends on one vendor. Two come built in:
//   straightLine(): offline estimate, no network, no key.
//   osrm():         real road routing on OpenStreetMap data (OSRM server).

/** @typedef {{ lat: number, lng: number, name?: string }} Place */
/** @typedef {{ minutes: number, km: number }} Trip */
/** @typedef {(from: Place, to: Place, departAt?: Date) => Promise<Trip | null>} TravelTime */

const R_KM = 6371;
const rad = (/** @type {number} */ d) => (d * Math.PI) / 180;

/** Great-circle distance in km. */
export function haversineKm(/** @type {Place} */ a, /** @type {Place} */ b) {
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R_KM * Math.asin(Math.sqrt(h));
}

/**
 * Offline estimate: straight-line distance x detour factor at an average speed.
 * Good enough for planning and tests; use a real router for "leave by" times.
 * @param {{ speedKmh?: number, detour?: number }} [opts]
 * @returns {TravelTime}
 */
export function straightLine({ speedKmh = 30, detour = 1.3 } = {}) {
  return async (from, to) => {
    const km = haversineKm(from, to) * detour;
    return { minutes: Math.ceil((km / speedKmh) * 60), km: Math.round(km * 10) / 10 };
  };
}

/**
 * Road routing with an OSRM server (open source, OpenStreetMap data).
 * The public demo server is for testing only; run your own for real use.
 * @param {{ baseUrl?: string, profile?: string, fetch?: typeof fetch }} [opts]
 * @returns {TravelTime}
 */
export function osrm({ baseUrl = 'https://router.project-osrm.org', profile = 'driving', fetch: f = globalThis.fetch } = {}) {
  return async (from, to) => {
    const url = `${baseUrl}/route/v1/${profile}/${from.lng},${from.lat};${to.lng},${to.lat}?overview=false`;
    try {
      const res = await f(url);
      if (!res.ok) return null;
      const body = await res.json();
      const route = body?.routes?.[0];
      if (!route) return null;
      return { minutes: Math.ceil(route.duration / 60), km: Math.round(route.distance / 100) / 10 };
    } catch {
      return null;
    }
  };
}

/**
 * Remember trips between the same two places, so planning a day asks the
 * provider once per pair. Ignores departure time (fine within one day).
 * @param {TravelTime} travel
 * @returns {TravelTime}
 */
export function cached(travel) {
  /** @type {Map<string, Promise<Trip | null>>} */
  const memo = new Map();
  const key = (/** @type {Place} */ p) => `${p.lat.toFixed(5)},${p.lng.toFixed(5)}`;
  return (from, to, departAt) => {
    const k = `${key(from)}>${key(to)}`;
    if (!memo.has(k)) memo.set(k, travel(from, to, departAt));
    return /** @type {Promise<Trip | null>} */ (memo.get(k));
  };
}
