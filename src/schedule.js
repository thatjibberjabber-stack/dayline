// @ts-check
// Route-aware day planning: when to leave, which plans can't be reached in
// time, and proposals that fix it by moving or reordering flexible plans.
// Plans whose bookings would move are listed under `rebook`, so an agent can
// move them with the venue directly (see spec/booking-protocol.md).

import { cached } from './travel.js';

/** @typedef {import('./travel.js').Place} Place */
/** @typedef {import('./travel.js').TravelTime} TravelTime */

/**
 * A plan in someone's day. All times are ISO 8601 with a UTC offset,
 * e.g. "2027-03-04T09:00:00+04:00". Times without an offset are rejected.
 * @typedef {{
 *   id: string,
 *   title?: string,
 *   start: string,
 *   end: string,
 *   place?: Place,
 *   flex?: { earliest: string, latest: string },
 *   booking?: { venue: string, id: string },
 * }} Plan
 * `flex` bounds the START time a plan may move to. No `flex` = fixed.
 * `booking.venue` is the venue's manifest URL in the booking protocol.
 */

/**
 * @typedef {{ from: string, to: string, gapMin: number, needMin: number, shortByMin: number }} Clash
 * @typedef {{ id: string, start: string, end: string }} Change
 * @typedef {{
 *   kind: 'shift' | 'reorder',
 *   order: string[],
 *   changes: Change[],
 *   rebook: string[],
 *   clashesLeft: number,
 *   travelMinutes: number,
 * }} Proposal
 */

const MIN = 60_000;
const HAS_OFFSET = /(Z|[+-]\d{2}:?\d{2})$/i;

function toDate(/** @type {string} */ iso) {
  if (!HAS_OFFSET.test(iso)) throw new TypeError(`Time needs a UTC offset (e.g. +04:00 or Z): ${iso}`);
  const d = new Date(iso);
  if (Number.isNaN(+d)) throw new TypeError(`Not an ISO 8601 date-time: ${iso}`);
  return d;
}

/** Format `date` with the same UTC offset that `like` was written in. */
export function formatLike(/** @type {Date} */ date, /** @type {string} */ like) {
  const m = /([+-])(\d{2}):?(\d{2})$/.exec(like);
  if (!m) return date.toISOString().replace('.000Z', 'Z');
  const offMin = (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3]));
  return new Date(+date + offMin * MIN).toISOString().slice(0, 19) + `${m[1]}${m[2]}:${m[3]}`;
}

const ceil5 = (/** @type {Date} */ d) => new Date(Math.ceil(+d / (5 * MIN)) * 5 * MIN);

/** @param {Plan[]} plans */
function prep(plans) {
  return plans
    .map((plan) => {
      const start = toDate(plan.start);
      const end = toDate(plan.end);
      if (end < start) throw new RangeError(`Plan ${plan.id} ends before it starts`);
      return {
        plan,
        start,
        end,
        earliest: plan.flex ? toDate(plan.flex.earliest) : null,
        latest: plan.flex ? toDate(plan.flex.latest) : null,
      };
    })
    .sort((a, b) => +a.start - +b.start);
}

/** Minutes to get between two places; 0 if either is unknown or the trip can't be worked out. */
async function tripMinutes(/** @type {Place | undefined} */ from, /** @type {Place | undefined} */ to, /** @type {TravelTime} */ travel, /** @type {Date} */ at) {
  if (!from || !to || (from.lat === to.lat && from.lng === to.lng)) return 0;
  const trip = await travel(from, to, at);
  return trip ? trip.minutes : 0;
}

/**
 * When to leave `origin` to reach `plan` on time.
 * @param {Plan} plan
 * @param {Place} origin
 * @param {TravelTime} travel
 * @param {{ bufferMin?: number }} [opts] arrive this many minutes early (default 10)
 */
export async function leaveBy(plan, origin, travel, { bufferMin = 10 } = {}) {
  if (!plan.place) return null;
  const start = toDate(plan.start);
  const trip = await travel(origin, plan.place, start);
  if (!trip) return null;
  return { leaveAt: formatLike(new Date(+start - (trip.minutes + bufferMin) * MIN), plan.start), minutes: trip.minutes, km: trip.km };
}

/**
 * Plans that overlap, or that leave too little time to travel between them.
 * @param {Plan[]} plans
 * @param {TravelTime} travel
 * @param {{ bufferMin?: number }} [opts] spare minutes wanted on top of travel (default 5)
 * @returns {Promise<Clash[]>}
 */
export async function findClashes(plans, travel, { bufferMin = 5 } = {}) {
  const items = prep(plans);
  /** @type {Clash[]} */
  const out = [];
  let prev = items[0];
  for (const cur of items.slice(1)) {
    const gapMin = Math.round((+cur.start - +prev.end) / MIN);
    const trip = await tripMinutes(prev.plan.place, cur.plan.place, travel, prev.end);
    const needMin = trip ? trip + bufferMin : 0;
    if (gapMin < needMin) out.push({ from: prev.plan.id, to: cur.plan.id, gapMin, needMin, shortByMin: needMin - gapMin });
    if (cur.end > prev.end) prev = cur; // compare later plans with whatever ends last
  }
  return out;
}

/**
 * Lay out plans in the given order. Fixed plans keep their times; flexible
 * plans move later when needed (shift) or are packed right after the plan
 * before them (reorder), always inside their `flex` window.
 * @param {ReturnType<typeof prep>} order
 * @param {TravelTime} travel
 * @param {number} bufferMin
 * @param {boolean} pack
 */
async function layout(order, travel, bufferMin, pack) {
  /** @type {Date | null} */ let cursor = null;
  /** @type {Place | undefined} */ let here;
  let clashes = 0;
  let travelMinutes = 0;
  let feasible = true;
  const timed = [];
  for (const it of order) {
    const t = await tripMinutes(here, it.plan.place, travel, cursor ?? it.start);
    travelMinutes += t;
    const ready = cursor ? new Date(+cursor + (t ? t + bufferMin : 0) * MIN) : null;
    let start = it.start;
    if (it.earliest && it.latest) {
      if (ready && (pack || ready > start)) start = ceil5(ready);
      if (start < it.earliest) start = it.earliest;
      if (start > it.latest) feasible = false;
    } else if (cursor && cursor > start) {
      // A fixed plan starts before the plan laid out before it has ended.
      // In the day's own order that is a real overlap; in a proposed new
      // order it means the order runs backwards in time, so drop it.
      if (pack) feasible = false;
      else clashes++;
    } else if (ready && ready > start) {
      clashes++;
    }
    const end = new Date(+start + (+it.end - +it.start));
    timed.push({ it, start, end });
    if (!cursor || end > cursor) cursor = end;
    if (it.plan.place) here = it.plan.place;
  }
  return { timed, clashes, travelMinutes, feasible };
}

/** @returns {Proposal} */
function toProposal(/** @type {'shift' | 'reorder'} */ kind, /** @type {Awaited<ReturnType<typeof layout>>} */ r) {
  const moved = r.timed.filter((x) => +x.start !== +x.it.start);
  return {
    kind,
    order: r.timed.map((x) => x.it.plan.id),
    changes: moved.map((x) => ({ id: x.it.plan.id, start: formatLike(x.start, x.it.plan.start), end: formatLike(x.end, x.it.plan.end) })),
    rebook: moved.filter((x) => x.it.plan.booking).map((x) => x.it.plan.id),
    clashesLeft: r.clashes,
    travelMinutes: r.travelMinutes,
  };
}

/** Lower is better: clashes, then travel, then how many plans move. */
const score = (/** @type {Proposal} */ p) => [p.clashesLeft, p.travelMinutes, p.changes.length];
const better = (/** @type {Proposal} */ a, /** @type {Proposal} */ b) => {
  const [x, y] = [score(a), score(b)];
  for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return x[i] < y[i];
  return false;
};

/** All orders of `items` that keep fixed plans in time order. */
function* orders(/** @type {ReturnType<typeof prep>} */ items) {
  const fixedOk = (/** @type {ReturnType<typeof prep>} */ seq) => {
    const fixed = seq.filter((x) => !x.earliest);
    return fixed.every((x, i) => i === 0 || +fixed[i - 1].start <= +x.start);
  };
  /** @returns {Generator<ReturnType<typeof prep>>} */
  function* perm(/** @type {ReturnType<typeof prep>} */ rest, /** @type {ReturnType<typeof prep>} */ acc) {
    if (!rest.length) { if (fixedOk(acc)) yield acc; return; }
    for (let i = 0; i < rest.length; i++) yield* perm([...rest.slice(0, i), ...rest.slice(i + 1)], [...acc, rest[i]]);
  }
  yield* perm(items, []);
}

/**
 * Ways to fix a day that has clashes. Returns [] when there is nothing to fix
 * or no fix fits the flexible plans' windows. Best proposal first.
 * @param {Plan[]} plans
 * @param {TravelTime} travel
 * @param {{ bufferMin?: number, maxReorder?: number }} [opts]
 *   maxReorder: try reordering only for days with up to this many plans (default 7)
 * @returns {Promise<Proposal[]>}
 */
export async function proposeFixes(plans, travel, { bufferMin = 5, maxReorder = 7 } = {}) {
  const memo = cached(travel);
  if (!(await findClashes(plans, memo, { bufferMin })).length) return [];
  const items = prep(plans);
  /** @type {Proposal[]} */
  const out = [];

  const shift = await layout(items, memo, bufferMin, false);
  if (shift.feasible) out.push(toProposal('shift', shift));

  if (items.length <= maxReorder && items.some((x) => x.earliest)) {
    const current = items.map((x) => x.plan.id).join();
    /** @type {Proposal | null} */ let best = null;
    for (const seq of orders(items)) {
      if (seq.map((x) => x.plan.id).join() === current) continue;
      const r = await layout(seq, memo, bufferMin, true);
      if (!r.feasible) continue;
      const p = toProposal('reorder', r);
      if (!best || better(p, best)) best = p;
    }
    if (best && (!out[0] || better(best, out[0]))) out.push(best);
  }

  return out.filter((p) => p.changes.length).sort((a, b) => (better(a, b) ? -1 : better(b, a) ? 1 : 0));
}
