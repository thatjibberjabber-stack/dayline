# Dayline

**Your day, on a map.** Dayline shows your plans as places on a map, joined by the routes between them. It tells you when to leave, spots the plans you can't reach in time, and fixes the day right there on the map, moving a café booking directly with the café, with no platform in the middle.

> **Status: early draft (0.1).** APIs and the protocol will change. Feedback and issues are welcome.

## The experience

This is where Dayline is heading. The engine behind steps 2–4 works today (see [Try it](#try-it)); the open map view and the booking server are next on the [roadmap](#roadmap).

1. **Open the map and see your day.** Each plan is a pin, numbered in order, and a line follows the route from one to the next with real travel times.
2. **Know when to leave.** "Leave by 9:20, 25 min to Downtown." The time follows the traffic.
3. **See trouble before it happens.** When two plans are too far apart for the gap between them, the route between them turns red: "short by 18 min".
4. **Fix it on the map.** Your agent proposes a fix, such as having coffee 40 minutes later, or doing the café before the gym because they're next door. You see the new route before you accept.
5. **The booking moves with it.** One tap and the agent moves your table with the café itself, under the café's own rules. No booking platform takes a cut or keeps your details.

## Why

Personal AI agents are about to plan our days and book things for us. Today the map, the route, the calendar and the booking each live with a different large platform, and they decide who gets found, who gets booked and who pays a cut. Dayline is an open alternative with two parts:

1. **A map-first, route-aware scheduling engine** ([`src/`](src/)). It sees a day as places and the routes between them. It works out when you need to leave, which plans you can't reach in time, and how to fix the day by moving or reordering the plans that can move. It works with any travel-time source: an offline estimate, or real road routing on OpenStreetMap through [OSRM](https://project-osrm.org/). No API keys, no dependencies, no vendor lock-in.
2. **An open booking protocol** ([`spec/booking-protocol.md`](spec/booking-protocol.md)). It lets a café, studio, barber or small organiser publish availability and take bookings from any agent, through plain HTTPS endpoints they control.

**How they connect:** when a fix moves a plan that has a booking, the engine lists it under `rebook`. An agent then uses the protocol to move that booking with the venue directly, after the person confirms.

## Try it

Needs Node.js 18 or newer. There is nothing to install.

```sh
node examples/day.js          # offline estimate
node examples/day.js --osrm   # real road times (public OSRM demo server, testing only)
npm test
```

```
Leave by 07:47 for Gym (3 min)

Clashes:
  meeting → coffee: 10 min gap, need 49 (short by 39)

Proposals (best first):
  shift: gym → meeting → coffee → pickup · 111 min travel · 0 clashes left
    move coffee to 11:50–12:40
    rebook with the venue directly: coffee
```

## Engine API

```js
import { leaveBy, findClashes, proposeFixes, straightLine, osrm } from './src/index.js';

const travel = osrm({ baseUrl: 'https://your-osrm-server' }); // or straightLine()

await leaveBy(plan, here, travel);   // { leaveAt, minutes, km }
await findClashes(plans, travel);    // [{ from, to, gapMin, needMin, shortByMin }]
await proposeFixes(plans, travel);   // [{ kind: 'shift'|'reorder', order, changes, rebook, clashesLeft, travelMinutes }]
```

A **plan** is `{ id, start, end, place?, flex?, booking? }`:

- `start` and `end` are ISO 8601 **with a UTC offset** (`2027-03-04T09:00:00+04:00`). Times without an offset are rejected, so plans never shift by accident when someone travels or the clocks change.
- `place` is `{ lat, lng, name? }`.
- `flex: { earliest, latest }` is the window the plan's start may move within. Plans without `flex` are fixed.
- `booking: { venue, id }` links the plan to a booking made through the protocol.

A **travel-time provider** is any `async (from, to, departAt) => ({ minutes, km }) | null`, so you can plug in walking, transit, cycling or your own router.

## Roadmap

- [ ] Reference MCP server for the booking protocol
- [ ] Self-hostable venue widget (availability + bookings from a simple sheet)
- [ ] Valhalla adapter; walking, cycling and transit
- [ ] Move plans earlier as well as later; multi-person days (find a time that works for everyone, including travel)
- [ ] **Open map view** (MapLibre + OpenStreetMap): your day as numbered pins joined by the route, clashes in red, fixes previewed on the map before you accept

## Licence

Code: [Apache License 2.0](LICENSE). Protocol text (`spec/`): [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).

Started by the team behind [Jibber Jabber](https://jibberjabber.live).
