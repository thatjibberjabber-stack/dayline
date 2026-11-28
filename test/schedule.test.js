import { test } from 'node:test';
import assert from 'node:assert/strict';
import { leaveBy, findClashes, proposeFixes, formatLike, straightLine, osrm } from '../src/index.js';

// Two places 40 minutes apart (fake router, so tests are exact and offline).
const X = { lat: 25.0805, lng: 55.1403, name: 'X' };
const Y = { lat: 25.1972, lng: 55.2744, name: 'Y' };
const fake = (minutes) => async (a, b) => (a.lat === b.lat ? { minutes: 0, km: 0 } : { minutes, km: 20 });
const t = (hhmm) => `2027-03-04T${hhmm}:00+04:00`;

test('formatLike keeps the original UTC offset', () => {
  assert.equal(formatLike(new Date('2027-03-04T05:25:00Z'), t('09:00')), t('09:25'));
  assert.equal(formatLike(new Date('2027-03-04T05:25:00Z'), '2027-03-04T09:00:00Z'), '2027-03-04T05:25:00Z');
});

test('times without a UTC offset are rejected', async () => {
  await assert.rejects(findClashes([{ id: 'a', start: '2027-03-04T09:00:00', end: '2027-03-04T10:00:00' }], fake(0)), /UTC offset/);
});

test('leaveBy: travel + buffer before the start, in local time', async () => {
  const r = await leaveBy({ id: 'a', start: t('10:00'), end: t('11:00'), place: Y }, X, fake(25));
  assert.deepEqual(r, { leaveAt: t('09:25'), minutes: 25, km: 20 });
});

test('findClashes: not enough time to travel between plans', async () => {
  const day = [
    { id: 'dentist', start: t('09:00'), end: t('10:00'), place: X },
    { id: 'coffee', start: t('10:10'), end: t('11:00'), place: Y },
  ];
  assert.deepEqual(await findClashes(day, fake(30)), [{ from: 'dentist', to: 'coffee', gapMin: 10, needMin: 35, shortByMin: 25 }]);
});

test('findClashes: overlaps, including a long plan over later ones', async () => {
  const day = [
    { id: 'work', start: t('09:00'), end: t('17:00') },
    { id: 'call', start: t('10:00'), end: t('11:00') },
    { id: 'lunch', start: t('12:00'), end: t('13:00') },
  ];
  const c = await findClashes(day, fake(0));
  assert.deepEqual(c.map((x) => `${x.from}>${x.to}`), ['work>call', 'work>lunch']);
});

test('proposeFixes: shift a flexible booked plan and flag it for rebooking', async () => {
  const day = [
    { id: 'dentist', start: t('09:00'), end: t('10:00'), place: X },
    { id: 'coffee', start: t('10:10'), end: t('11:00'), place: Y, flex: { earliest: t('10:00'), latest: t('12:00') }, booking: { venue: 'https://cafe.example/.well-known/dayline.json', id: 'b1' } },
  ];
  const [p] = await proposeFixes(day, fake(30));
  assert.equal(p.kind, 'shift');
  assert.deepEqual(p.changes, [{ id: 'coffee', start: t('10:35'), end: t('11:25') }]);
  assert.deepEqual(p.rebook, ['coffee']);
  assert.equal(p.clashesLeft, 0);
});

test('proposeFixes: reorder saves a trip and fixes what shifting cannot', async () => {
  const win = { earliest: t('10:00'), latest: t('14:00') };
  const day = [
    { id: 'A', start: t('09:00'), end: t('10:00'), place: X },
    { id: 'B', start: t('10:15'), end: t('11:00'), place: Y, flex: win },
    { id: 'C', start: t('11:15'), end: t('12:00'), place: X, flex: win },
    { id: 'D', start: t('13:00'), end: t('14:00'), place: Y },
  ];
  const [best, second] = await proposeFixes(day, fake(40));
  assert.equal(best.kind, 'reorder');
  assert.deepEqual(best.order, ['A', 'C', 'B', 'D']);
  assert.equal(best.clashesLeft, 0);
  assert.equal(best.travelMinutes, 40);
  assert.equal(second.kind, 'shift');
  assert.equal(second.clashesLeft, 1); // shifting alone still misses D
});

test('proposeFixes: never proposes an order that runs backwards in time', async () => {
  const day = [
    { id: 'meeting', start: t('09:30'), end: t('10:30'), place: X },
    { id: 'coffee', start: t('10:40'), end: t('11:30'), place: Y, flex: { earliest: t('10:30'), latest: t('13:00') } },
  ];
  const props = await proposeFixes(day, fake(40));
  assert.deepEqual(props.map((p) => p.kind), ['shift']); // coffee can't go before a 09:30 meeting
});

test('proposeFixes: nothing to fix gives no proposals', async () => {
  const day = [
    { id: 'a', start: t('09:00'), end: t('10:00'), place: X },
    { id: 'b', start: t('12:00'), end: t('13:00'), place: Y },
  ];
  assert.deepEqual(await proposeFixes(day, fake(30)), []);
});

test('straightLine estimates without a network', async () => {
  const r = await straightLine()(X, Y);
  assert.ok(r.km > 20 && r.km < 30, `km ${r.km}`);
  assert.ok(r.minutes > 30 && r.minutes < 70, `minutes ${r.minutes}`);
});

test('osrm reads duration and distance, and returns null on errors', async () => {
  const ok = osrm({ fetch: async () => ({ ok: true, json: async () => ({ routes: [{ duration: 1500, distance: 21340 }] }) }) });
  assert.deepEqual(await ok(X, Y), { minutes: 25, km: 21.3 });
  const bad = osrm({ fetch: async () => { throw new Error('offline'); } });
  assert.equal(await bad(X, Y), null);
});
