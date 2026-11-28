// A day in Dubai with a clash. Run: node examples/day.js
// Add --osrm to use real OpenStreetMap road times (public demo server, testing only).
import { leaveBy, findClashes, proposeFixes, straightLine, osrm } from '../src/index.js';

const travel = process.argv.includes('--osrm') ? osrm() : straightLine();
const home = { lat: 25.0763, lng: 55.1336, name: 'Home, Marina' };
const t = (hhmm) => `2027-03-04T${hhmm}:00+04:00`;

const day = [
  { id: 'gym', title: 'Gym', start: t('08:00'), end: t('09:00'), place: { lat: 25.0805, lng: 55.1403, name: 'Marina gym' } },
  { id: 'meeting', title: 'Client meeting', start: t('10:00'), end: t('11:00'), place: { lat: 25.2048, lng: 55.2708, name: 'Downtown office' } },
  {
    id: 'coffee', title: 'Coffee with Sara', start: t('11:10'), end: t('12:00'),
    place: { lat: 25.1124, lng: 55.1390, name: 'Small café, Al Sufouh' },
    flex: { earliest: t('11:00'), latest: t('13:00') },
    booking: { venue: 'https://cafe.example/.well-known/dayline.json', id: 'bk_123' },
  },
  { id: 'pickup', title: 'School pickup', start: t('14:00'), end: t('14:30'), place: { lat: 25.1180, lng: 55.2000, name: 'School, Barsha' } },
];

const first = await leaveBy(day[0], home, travel);
console.log(`Leave by ${first?.leaveAt.slice(11, 16)} for ${day[0].title} (${first?.minutes} min)\n`);

console.log('Clashes:');
for (const c of await findClashes(day, travel)) console.log(`  ${c.from} → ${c.to}: ${c.gapMin} min gap, need ${c.needMin} (short by ${c.shortByMin})`);

console.log('\nProposals (best first):');
for (const p of await proposeFixes(day, travel)) {
  console.log(`  ${p.kind}: ${p.order.join(' → ')} · ${p.travelMinutes} min travel · ${p.clashesLeft} clashes left`);
  for (const c of p.changes) console.log(`    move ${c.id} to ${c.start.slice(11, 16)}–${c.end.slice(11, 16)}`);
  if (p.rebook.length) console.log(`    rebook with the venue directly: ${p.rebook.join(', ')}`);
}
