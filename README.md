# Dayline

**Your day, on a map.** Dayline shows your plans as places on a map, joined by the routes between them. Your agent gets you ready for each plan, tells you when to leave, spots the plans you can't reach in time, and fixes the day right there on the map. It keeps the people you're meeting in the loop and moves a café booking directly with the café, with no platform in the middle.

Maps apps know where you're going. Dayline also knows why, who's waiting for you, and what happens to the rest of your day if you're late.

Dayline isn't another app. It's an open building block: a map view and engine that any calendar or to-do app can build in, an MCP server that any AI assistant can use, and screens for the car.

> **Status: early draft (0.1).** APIs and the protocol will change. Feedback and issues are welcome.

## The experience

This is where Dayline is heading. The engine behind steps 3–5 works today, and the [map demo](#map-demo) shows it on an open map. The open map view, prep briefs, messages to the people you meet, the MCP server, the booking server and open listings for businesses without a building are on the [roadmap](#roadmap).

1. **Open the map and see your day.** Each plan is a pin, numbered in order, and a line follows the route from one to the next with real travel times.
2. **Get ready for what's next.** Before each plan, your agent gives you a short brief: who you're meeting, what it's about, notes from last time, what to bring and where to park. For a presentation or an exam it can block prep time earlier in the day and bring up the slides or documents you need. Briefs are built from your own calendar, notes and files, on your side.
3. **Know when to leave.** "Leave by 9:20, 25 min to Downtown." The time follows the traffic.
4. **See trouble before it happens.** When two plans are too far apart for the gap between them, the route between them turns red: "short by 18 min".
5. **Fix it on the map.** Your agent proposes a fix, such as having coffee 40 minutes later, or doing the café before the gym because they're next door. You see the new route before you accept.
6. **Keep the people you're meeting in the loop.** Your agent tells them, or their agents: "Running 15 min late", or "Can we make it 11:30?" with a time that works for everyone, travel included. A shared plan only moves when everyone agrees. It shares only what's needed, such as a new time, never your calendar, and sends nothing without your OK or rules you've set.
7. **The booking moves with it.** Once everyone agrees, the agent moves your table with the café itself, under the café's own rules. No booking platform takes a cut or keeps your details.

## Where it lives

- **Inside the calendar and to-do apps of the future.** The map view and engine drop into any calendar or to-do app as a feature, a "your day on the map" view. To-dos that have a place, such as picking up a parcel or buying a gift, slot into gaps along your route ("it's on the way, 4 min from your 3pm").
- **Inside any AI assistant, through MCP.** As an MCP server, Dayline gives any assistant that supports the Model Context Protocol the same powers: "Can I fit the gym in before my 6pm?", "When do I need to leave?", "Move my coffee with Sara to after the meeting." Answers come from real places and travel times, not guesses.
- **In the car (CarPlay, Android Auto).** The car is where a map that knows your plans matters most. Dayline shows your next stop and when to leave, warns you on the way if you'll be late for the plan after this one, and lets you tell the people waiting with one tap or by voice, so you don't have to touch your phone. Designed to be glanced at and used hands-free.
- **For developers.** The engine is a small JavaScript library with no dependencies, and the protocol is plain HTTPS that any server can implement in any language.

The app, the assistant and the venue can each come from a different maker and still work together. No one company has to own your day.

## For businesses without a building

Food trucks, pop-ups, market stalls, mobile barbers, dog groomers, home bakers and moving companies are often badly served by today's maps, which are built around fixed addresses. With Dayline, a business can say where it is in three ways (a fixed place, an area it travels to, or a schedule of places) and still be found, put on someone's day and booked.

- **On your map at the right place and time.** "The taco truck is at the park until 3pm, 6 min from your next plan." Your agent can fit it into a gap in your day.
- **Services that come to you.** A mobile barber or a moving company is booked for your address, and the same engine plans their day between customers: travel times, leave-by, and "running 10 min late" messages to the customer.
- **Registering is just publishing.** A business publishes one small file, hosted on its own site or by anyone it trusts. Anyone can run an open index of these files, and listings are labelled as claimed by the owner or suggested by customers. See [spec §2.1 and §7](spec/booking-protocol.md#21-where-a-business-is-presence).

## Why

Personal AI agents are about to plan our days and book things for us. Today the map, the route, the calendar, the messages and the booking each live with a different large platform, and they decide who gets found, who gets booked and who pays a cut. Dayline is an open alternative with two parts:

1. **A map-first, route-aware scheduling engine** ([`src/`](src/)). It sees a day as places and the routes between them. It works out when you need to leave, which plans you can't reach in time, and how to fix the day by moving or reordering the plans that can move. It works with any travel-time source: an offline estimate, or real road routing on OpenStreetMap through [OSRM](https://project-osrm.org/). No API keys, no dependencies, no vendor lock-in.
2. **An open protocol** ([`spec/booking-protocol.md`](spec/booking-protocol.md)). It lets a café, studio, barber or small organiser publish availability and take bookings from any agent, through plain HTTPS endpoints they control. It also covers how agents tell the other people in a plan about a change and agree on a new time, building on the open iCalendar scheduling standard.

**How they connect:** when a fix moves a plan, the engine lists it under `changes`, and plans with bookings also under `rebook`. The agent asks the people in the plan, and once everyone agrees it moves the booking with the venue directly.

## Map demo

A one-day demo on an open map (Dubai, Thursday 4 March): your plans as numbered pins joined by real road routes, a leave-by time, a clash shown in red, fixes you preview on the map before accepting, what your agent would send to Sara and the café, and a food truck with no building that fits into a gap in your day.

```sh
node demo/serve.js   # then open http://localhost:8080/demo/
```

Built only from open pieces: the Dayline engine, [MapLibre GL JS](https://maplibre.org/), [OpenFreeMap](https://openfreemap.org/) tiles (© OpenStreetMap contributors) and [OSRM](https://project-osrm.org/) routing. No API keys. Messages and rebooking are simulated in the demo.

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

- [ ] MCP server for the engine and the protocol, usable from any AI assistant that supports MCP
- [ ] To-dos with a place fitted into gaps along the day's route
- [ ] Presence for businesses without a building in the engine: schedule stops (with recurrence) and service areas on the map
- [ ] Reference open index: register by publishing a manifest, claimed vs suggested labels, public ranking rules
- [ ] In-car reference screens (CarPlay, Android Auto): next stop, leave-by, "you'll be late for your 3pm" and one-tap running-late messages
- [ ] Messages to the people in a plan: "running late" notices and new-time proposals they, or their agents, accept or decline (iCalendar scheduling, iTIP)
- [ ] Prep briefs before each plan (who, what, notes, what to bring, documents), plus prep time for presentations, built on the person's own device and data
- [ ] Self-hostable venue widget (availability + bookings from a simple sheet)
- [ ] Valhalla adapter; walking, cycling and transit
- [ ] Move plans earlier as well as later; multi-person days (find a time that works for everyone, including travel)
- [ ] **Open map view** as an embeddable UI component (first version: [`demo/`](demo/)) any calendar or to-do app can drop in (MapLibre + OpenStreetMap, web first): your day as numbered pins joined by the route, clashes in red, fixes previewed on the map before you accept

## Licence

Copyright 2026 Jibber Jabber FZCO. Code: [Apache License 2.0](LICENSE) (see also [NOTICE](NOTICE)). Protocol text (`spec/`): [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).

Started by the team behind [Jibber Jabber](https://jibberjabber.live).
