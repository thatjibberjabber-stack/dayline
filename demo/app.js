// Dayline demo: one day in Dubai on an open map. Everything runs in the
// browser with the Dayline engine (../src), open map tiles (OpenFreeMap,
// OpenStreetMap data) and open road routing (OSRM). Messages and rebooking
// are simulated and labelled as such.
import { leaveBy, findClashes, proposeFixes, straightLine, osrm, cached } from '../src/index.js';

/* global maplibregl */
const OSRM = 'https://router.project-osrm.org';
const road = osrm({ baseUrl: OSRM });
const estimate = straightLine();
const travel = cached(async (a, b, at) => (await road(a, b, at)) ?? estimate(a, b, at));

const DATE = '2027-03-04'; // a Thursday
const T = (hhmm) => `${DATE}T${hhmm}:00+04:00`;
const hm = (iso) => iso.slice(11, 16);
const MIN = 60_000;

const HOME = { lat: 25.0763, lng: 55.1336, name: 'Home, Dubai Marina' };
const START_DAY = [
  { id: 'gym', title: 'Gym', start: T('08:00'), end: T('09:00'), place: { lat: 25.0805, lng: 55.1403, name: 'Marina gym' } },
  { id: 'meeting', title: 'Client meeting', start: T('10:00'), end: T('11:00'), place: { lat: 25.2048, lng: 55.2708, name: 'Downtown office' } },
  {
    id: 'coffee', title: 'Coffee with Sara', with: 'Sara', start: T('11:10'), end: T('12:00'),
    place: { lat: 25.1124, lng: 55.1390, name: 'Small Café, Palm Jumeirah' },
    flex: { earliest: T('11:00'), latest: T('13:00') },
    booking: { venue: 'https://small-cafe.example/.well-known/dayline.json', id: 'bk_123', venueName: 'Small Café' },
  },
  { id: 'pickup', title: 'School pickup', start: T('14:00'), end: T('14:30'), place: { lat: 25.1180, lng: 55.2000, name: 'School, Al Barsha' } },
];

// A food truck with no building: its location is a schedule (spec §2.1).
const TRUCK = {
  name: 'Taco truck',
  presence: {
    kind: 'schedule',
    stops: [{ place: { lat: 25.1880, lng: 55.2440, name: 'Safa Park, gate 2' }, start: '2027-03-02T11:00:00+04:00', end: '2027-03-02T15:00:00+04:00', rrule: 'FREQ=WEEKLY;BYDAY=TU,TH' }],
  },
};
const VISIT_MIN = 20;
const BUFFER_MIN = 5;

/** Where a `schedule` business is on a given date (weekly BYDAY rules and one-off dates). */
function stopsOn(presence, date) {
  const DAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
  const [y, m, d] = date.split('-').map(Number);
  const weekday = DAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
  const out = [];
  for (const s of presence.stops) {
    const sameDay = s.start.slice(0, 10) === date;
    const byday = /BYDAY=([A-Z,]+)/.exec(s.rrule ?? '')?.[1]?.split(',') ?? [];
    const repeats = /FREQ=WEEKLY/.test(s.rrule ?? '') && byday.includes(weekday) && s.start.slice(0, 10) <= date;
    if (sameDay || repeats) out.push({ place: s.place, start: date + s.start.slice(10), end: date + s.end.slice(10) });
  }
  return out;
}

const byStart = (a, b) => +new Date(a.start) - +new Date(b.start);
const apply = (day, p) => day.map((x) => {
  const c = p.changes.find((ch) => ch.id === x.id);
  return c ? { ...x, start: c.start, end: c.end } : x;
}).sort(byStart);

/** Find a gap where the truck fits between two plans, with travel there and on. */
async function truckFit(day) {
  const plans = [...day].sort(byStart);
  for (const stop of stopsOn(TRUCK.presence, DATE)) {
    for (let i = 0; i < plans.length - 1; i++) {
      const a = plans[i], b = plans[i + 1];
      if (!a.place || !b.place) continue;
      const toTruck = (await travel(a.place, stop.place)).minutes;
      const onward = (await travel(stop.place, b.place)).minutes;
      const direct = (await travel(a.place, b.place)).minutes;
      const arrive = new Date(Math.ceil(Math.max(+new Date(a.end) + (toTruck + BUFFER_MIN) * MIN, +new Date(stop.start)) / (5 * MIN)) * 5 * MIN);
      const leave = new Date(+arrive + VISIT_MIN * MIN);
      if (+leave <= +new Date(stop.end) && +leave + (onward + BUFFER_MIN) * MIN <= +new Date(b.start)) {
        return { stop, after: a, before: b, arrive, leave, extraMin: toTruck + onward - direct };
      }
    }
  }
  return null;
}

const localHm = (date) => new Date(+date + 4 * 60 * MIN).toISOString().slice(11, 16); // demo day is +04:00
const isoLocal = (date) => new Date(+date + 4 * 60 * MIN).toISOString().slice(0, 19) + '+04:00';

/* ---------- map ---------- */
const map = new maplibregl.Map({
  container: 'map',
  style: 'https://tiles.openfreemap.org/styles/liberty',
  center: [55.2, 25.14],
  zoom: 11,
  attributionControl: { compact: true },
});
map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
const loaded = new Promise((r) => map.on('load', r));

const geoms = new Map();
function routeLine(a, b) {
  const k = `${a.lat},${a.lng}>${b.lat},${b.lng}`;
  if (!geoms.has(k)) {
    geoms.set(k, (async () => {
      try {
        const r = await fetch(`${OSRM}/route/v1/driving/${a.lng},${a.lat};${b.lng},${b.lat}?overview=full&geometries=geojson`);
        const j = await r.json();
        return j.routes[0].geometry.coordinates;
      } catch {
        return [[a.lng, a.lat], [b.lng, b.lat]];
      }
    })());
  }
  return geoms.get(k);
}

let markers = [];
function pinEl(label, cls) {
  const el = document.createElement('div');
  el.className = `pin ${cls}`;
  el.innerHTML = label;
  return el;
}
const TRUCK_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 6h11v9H2zM13 9h4l3 3v3h-7z"/><circle cx="6" cy="17" r="2" fill="#fff"/><circle cx="17" cy="17" r="2" fill="#fff"/></svg>';
const HOME_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="#1A0440" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M3 11l9-7 9 7v9H3z"/></svg>';

async function drawMap(day, changedIds, clashes, truck) {
  await loaded;
  markers.forEach((m) => m.remove());
  markers = [];
  const plans = day.filter((p) => p.place);
  const feats = [];
  const homeLeg = await routeLine(HOME, plans[0].place);
  feats.push({ type: 'Feature', properties: { kind: 'home' }, geometry: { type: 'LineString', coordinates: homeLeg } });
  for (let i = 1; i < plans.length; i++) {
    const coords = await routeLine(plans[i - 1].place, plans[i].place);
    const clash = clashes.some((c) => c.to === plans[i].id);
    feats.push({ type: 'Feature', properties: { kind: clash ? 'clash' : 'leg' }, geometry: { type: 'LineString', coordinates: coords } });
  }
  const data = { type: 'FeatureCollection', features: feats };
  if (map.getSource('legs')) map.getSource('legs').setData(data);
  else {
    map.addSource('legs', { type: 'geojson', data });
    map.addLayer({ id: 'legs-casing', type: 'line', source: 'legs', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#fff', 'line-width': 9 } });
    map.addLayer({ id: 'legs-home', type: 'line', source: 'legs', filter: ['==', ['get', 'kind'], 'home'], layout: { 'line-cap': 'round' }, paint: { 'line-color': '#8A80A8', 'line-width': 4, 'line-dasharray': [1, 2] } });
    map.addLayer({ id: 'legs-main', type: 'line', source: 'legs', filter: ['!=', ['get', 'kind'], 'home'], layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': ['case', ['==', ['get', 'kind'], 'clash'], '#E5484D', '#13C4D0'], 'line-width': 5 } });
  }

  const add = (el, p) => markers.push(new maplibregl.Marker({ element: el }).setLngLat([p.lng, p.lat]).addTo(map));
  add(pinEl(HOME_SVG, 'home'), HOME);
  plans.forEach((p, i) => add(pinEl(p.id === 'truck' ? TRUCK_SVG : String(i + 1), `${p.id === 'truck' ? 'truck' : ''} ${changedIds.includes(p.id) ? 'changed' : ''}`), p.place));
  if (truck) add(pinEl(TRUCK_SVG, 'truck suggested'), truck.stop.place);

  if (!drawMap.framed) {
    const b = new maplibregl.LngLatBounds();
    [HOME, ...plans.map((p) => p.place), TRUCK.presence.stops[0].place].forEach((p) => b.extend([p.lng, p.lat]));
    const wide = window.innerWidth > 720;
    map.fitBounds(b, { padding: wide ? { left: 420, right: 60, top: 60, bottom: 60 } : { top: 40, left: 30, right: 30, bottom: window.innerHeight * 0.55 }, duration: 0 });
    drawMap.framed = true;
  }
}

/* ---------- panel ---------- */
const panel = document.getElementById('panel');
const state = { day: START_DAY, proposals: null, preview: null, agentSteps: null, truckAdded: false };

async function render() {
  const showing = state.preview ? apply(state.day, state.preview) : [...state.day].sort(byStart);
  const changedIds = state.preview ? state.preview.changes.map((c) => c.id) : [];
  const clashes = await findClashes(showing, travel);
  const first = showing.find((p) => p.place);
  const lb = await leaveBy(first, HOME, travel);
  const truck = !state.preview && !clashes.length && !state.truckAdded ? await truckFit(showing) : null;

  let html = `<h1>Your day, on a map</h1>
    <p class="sub">Thursday 4 March · Dubai · <span class="demo-label">Dayline demo</span></p>`;
  if (lb) html += `<div class="leave">Leave home by <b>${hm(lb.leaveAt)}</b> · ${lb.minutes} min to ${first.place.name}</div>`;

  html += '<ol class="day">';
  for (let i = 0; i < showing.length; i++) {
    const p = showing[i];
    const changed = changedIds.includes(p.id);
    html += `<li class="plan ${changed ? 'changed' : ''} ${p.id === 'truck' ? 'truck' : ''}"><div class="num">${i + 1}</div><div>
      <div class="time">${hm(p.start)}–${hm(p.end)}${changed ? ' · moved' : ''}</div>
      <div class="title">${p.title}${p.flex ? '<span class="tag">flexible</span>' : ''}${p.booking ? '<span class="tag">booked</span>' : ''}</div>
      <div class="place">${p.place?.name ?? ''}</div></div></li>`;
    const next = showing[i + 1];
    if (next?.place && p.place) {
      const trip = await travel(p.place, next.place);
      const c = clashes.find((x) => x.to === next.id);
      html += c
        ? `<div class="leg clash">${trip.minutes} min drive · short by ${c.shortByMin} min</div>`
        : `<div class="leg">${trip.minutes} min drive</div>`;
    }
  }
  html += '</ol>';

  if (state.preview) {
    html += `<div class="row"><button class="ghost" data-act="back">Back</button><button class="primary" style="margin:0" data-act="accept">Accept this fix</button></div>`;
  } else if (state.proposals) {
    html += state.proposals.length ? '<p class="sub" style="margin:16px 0 0">Pick a fix to preview it on the map:</p>' : '<p class="sub">No fix fits the flexible plans’ windows.</p>';
    state.proposals.forEach((p, i) => {
      const moves = p.changes.map((c) => `${state.day.find((x) => x.id === c.id).title} → ${hm(c.start)}`).join(', ');
      html += `<button class="card" data-act="preview" data-i="${i}"><h3>${p.kind === 'shift' ? 'Move later' : 'Change the order'}</h3>
        <p>${moves}</p><p>${p.travelMinutes} min driving · ${p.clashesLeft ? `${p.clashesLeft} clash left` : 'no clashes'}${p.rebook.length ? ' · moves a booking' : ''}</p></button>`;
    });
  } else if (clashes.length) {
    html += `<button class="primary" data-act="fix">Fix my day</button>`;
  }

  if (state.agentSteps) {
    html += `<div class="note"><h3>What your agent does next</h3><ol>${state.agentSteps.map((s) => `<li>${s}</li>`).join('')}</ol>
      <p class="demo-label">Simulated in this demo. Nothing is sent without your OK.</p></div>`;
  }

  if (truck) {
    html += `<div class="truck-card"><h3>${TRUCK.name} is at ${truck.stop.place.name} until ${hm(truck.stop.end)}</h3>
      It fits between ${truck.after.title} and ${truck.before.title}: there ${localHm(truck.arrive)}–${localHm(truck.leave)}, ${truck.extraMin > 0 ? `+${truck.extraMin} min of driving` : 'on the way'}.
      <p class="demo-label">A business with no building: its location is a schedule (spec §2.1).</p>
      <button class="primary" data-act="truck" style="background:var(--ok)">Add to my day</button></div>`;
  }

  html += `<p class="foot"><button class="reset" data-act="reset">Start again</button><br>
    Engine: <a href="https://github.com/thatjibberjabber-stack/dayline">Dayline</a> (open source). Map: OpenFreeMap, © OpenStreetMap contributors. Routes: OSRM.</p>`;
  panel.innerHTML = html;
  drawMap(showing, changedIds, clashes, truck);
  panel._truck = truck;
}

panel.addEventListener('click', async (e) => {
  const btn = e.target.closest('[data-act]');
  if (!btn) return;
  const act = btn.dataset.act;
  if (act === 'fix') {
    btn.textContent = 'Working it out…';
    state.proposals = await proposeFixes(state.day, travel);
  } else if (act === 'preview') {
    state.preview = state.proposals[Number(btn.dataset.i)];
  } else if (act === 'back') {
    state.preview = null;
  } else if (act === 'accept') {
    const p = state.preview;
    const steps = [];
    for (const c of p.changes) {
      const plan = state.day.find((x) => x.id === c.id);
      if (plan.with) steps.push(`Message ${plan.with}: “Can we make it ${hm(c.start)} instead of ${hm(plan.start)}? Traffic from my meeting.”`);
      if (plan.booking) steps.push(`Once ${plan.with ?? 'everyone'} agrees, move your table at ${plan.booking.venueName} to ${hm(c.start)} directly with the café (Dayline protocol, spec §3.4).`);
    }
    state.day = apply(state.day, p);
    state.preview = null;
    state.proposals = null;
    state.agentSteps = steps;
  } else if (act === 'truck') {
    const t = panel._truck;
    state.day = [...state.day, { id: 'truck', title: `Tacos at the ${TRUCK.name.toLowerCase()}`, start: isoLocal(t.arrive), end: isoLocal(t.leave), place: t.stop.place }].sort(byStart);
    state.truckAdded = true;
  } else if (act === 'reset') {
    Object.assign(state, { day: START_DAY, proposals: null, preview: null, agentSteps: null, truckAdded: false });
  }
  render();
});

render();
