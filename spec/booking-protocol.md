# Dayline Booking Protocol — Draft 0.1

**Status:** early draft for discussion. Everything here can change. Licensed CC BY 4.0.

## 1. What this is for

AI agents are starting to plan and book things for people. Today an agent that wants to book a table, a class or a ticket usually has to go through a large platform that sits in the middle, takes a fee, and keeps the customer relationship.

This protocol lets **any business, with or without a building** (a café, a studio, a barber, a food truck, a weekend pop-up, a market stall, a mobile car wash, a moving company, a small event organiser) say where it is, publish its availability and take bookings **directly from any agent**, with a few plain HTTPS endpoints it can host itself or through any provider it chooses.

Design goals:

1. **No platform in the middle.** A venue is found and booked through its own URL.
2. **The person stays in charge.** An agent never books, changes or pays without the person's confirmation, and the venue can see that the person confirmed.
3. **Small enough for a two-person business.** A static manifest plus five endpoints. A hosted widget or a spreadsheet-backed server should be enough.
4. **Works with what exists.** Times are ISO 8601 with UTC offsets, bookings come back as iCalendar (RFC 5545), and the vocabulary follows schema.org's `Reservation` and `ReserveAction` where it can.
5. **Rescheduling is a first-class action**, because plans move. An agent that replans someone's day (see the Dayline scheduling engine) must be able to move a booking, not only cancel it and book again.

Out of scope for 0.1: payments beyond a deposit link, ratings and reviews, loyalty programmes.

## 2. Discovery: the manifest

A venue publishes a JSON manifest at:

```
https://<venue-domain>/.well-known/dayline.json
```

A venue without its own domain can host the manifest anywhere and link it from its website, map listing or social profile. The manifest URL is the venue's identity in this protocol.

```json
{
  "dayline": "0.1",
  "name": "Small Café",
  "timeZone": "Asia/Dubai",
  "presence": [{ "kind": "fixed", "place": { "lat": 25.1124, "lng": 55.1390, "address": "Al Sufouh, Dubai" } }],
  "api": "https://cafe.example/dayline/v0",
  "services": [
    { "id": "table-2", "name": "Table for up to 2", "durationMin": 60, "partySize": { "min": 1, "max": 2 } },
    { "id": "table-6", "name": "Table for up to 6", "durationMin": 90, "partySize": { "min": 3, "max": 6 } }
  ],
  "terms": {
    "cancellation": "Free until 2 hours before",
    "deposit": null,
    "agentsWelcome": true,
    "humanConfirmationRequired": true,
    "noResale": true
  },
  "contact": { "email": "hello@cafe.example" }
}
```

`terms` is how a venue sets its own rules for agents. An agent MUST show the terms to the person before booking.

### 2.1 Where a business is: presence

Big map platforms are built around fixed addresses. A food truck, a weekend pop-up or a mobile mechanic often ends up with no listing, a wrong pin, or a listing that says "closed" when it's open around the corner. In this protocol, where a business is can be any of three kinds, and a business can combine them (a café that also caters at your home):

**`fixed`**: a place with an address, as above.

**`area`**: the business comes to you (moving company, mobile barber, dog groomer, home cleaning). It says where it travels to, and availability is checked for the customer's own location.

```json
{ "kind": "area", "base": { "lat": 25.20, "lng": 55.27 }, "radiusKm": 25, "travelsToCustomer": true }
```

**`schedule`**: the business moves around (food truck, pop-up, market stall, touring class). Its location is a calendar of places: regular spots use an iCalendar recurrence rule (RFC 5545 `RRULE`), one-off pop-ups use dates.

```json
{
  "kind": "schedule",
  "stops": [
    { "place": { "lat": 25.18, "lng": 55.25, "name": "Safa Park, gate 2" }, "start": "2027-03-02T11:00:00+04:00", "end": "2027-03-02T15:00:00+04:00", "rrule": "FREQ=WEEKLY;BYDAY=TU,TH" },
    { "place": { "lat": 25.08, "lng": 55.14, "name": "Marina weekend market" }, "start": "2027-03-06T16:00:00+04:00", "end": "2027-03-06T22:00:00+04:00" }
  ],
  "live": true
}
```

With `"live": true` the business also answers `GET /presence?from=…&to=…` with where it actually is, so plans can change on the day ("moved to gate 3", "sold out, closing at 1pm"). Presence is what the business chooses to publish during its own hours. It is not tracking: a business never has to share where its people are outside those hours.

## 3. Endpoints

All endpoints are under `api`. Requests and responses are JSON. All times MUST carry a UTC offset (for example `2027-03-04T11:10:00+04:00`); times without one are rejected.

| Action | Method and path |
|---|---|
| Where we are | `GET /presence?from=…&to=…` (only for `schedule` with `live`) |
| Check availability | `GET /availability?service=table-2&from=…&to=…&party=2` (add `&at=lat,lng` for businesses that come to you) |
| Hold a slot | `POST /holds` |
| Book (from a hold) | `POST /bookings` |
| Move a booking | `PATCH /bookings/{id}` |
| Cancel | `DELETE /bookings/{id}` |

### 3.1 Availability

```json
{
  "service": "table-2",
  "slots": [
    { "start": "2027-03-04T11:30:00+04:00", "end": "2027-03-04T12:30:00+04:00" },
    { "start": "2027-03-04T12:00:00+04:00", "end": "2027-03-04T13:00:00+04:00" }
  ]
}
```

### 3.2 Holds

A hold reserves a slot for a short time (suggested: 5 minutes) while the agent asks the person to confirm. This stops two agents booking the same table at once.

Request: `{ "service": "table-2", "start": "…", "party": 2 }`
Response: `{ "hold": "h_8f2", "expires": "2027-03-04T09:05:00+04:00" }`

### 3.3 Booking

Request:

```json
{
  "hold": "h_8f2",
  "guest": { "name": "Sara", "contact": "+971…" },
  "confirmation": { "by": "person", "at": "2027-03-04T09:02:11+04:00", "method": "in-app tap" },
  "agent": { "name": "Example Assistant", "actingFor": "Sara" }
}
```

Response: the booking, with an iCalendar event so any calendar can add it.

```json
{
  "id": "bk_123",
  "status": "confirmed",
  "start": "2027-03-04T11:30:00+04:00",
  "end": "2027-03-04T12:30:00+04:00",
  "manage": "https://cafe.example/dayline/v0/bookings/bk_123",
  "ical": "BEGIN:VCALENDAR…END:VCALENDAR"
}
```

Guest details are the minimum the venue needs to honour the booking. Venues MUST NOT require more than their `terms` state.

### 3.4 Moving a booking

`PATCH /bookings/{id}` with `{ "start": "…", "confirmation": { … } }`. The venue answers with the updated booking, or `409` plus nearby free slots:

```json
{ "error": "slot_taken", "alternatives": [ { "start": "…", "end": "…" } ] }
```

This is what lets an agent that replans a day (for example after traffic makes someone late) move the café booking 40 minutes later in one step, with the venue's own rules applied.

### 3.5 Cancelling

`DELETE /bookings/{id}` with a confirmation object. The venue's cancellation terms apply.

## 4. Consent and trust

- **Confirmation travels with every write.** Holds can be automatic; bookings, moves and cancellations carry a `confirmation` object saying the person approved it, when, and how.
- **Agents identify themselves.** `agent.name` lets a venue see which assistants send bookings and refuse ones that misbehave. (Signed agent identity is an open question, see §9.)
- **Venues set the rules.** Terms in the manifest are the contract; agents must show them and follow them.
- **Data minimisation.** No tracking identifiers, no profiling data; only what is needed for the booking.

## 5. Mapping to agent tools (MCP)

A reference MCP server (planned) exposes the protocol as tools any MCP-capable assistant can use:

`dayline_find_venue(manifestUrl)` · `dayline_availability(…)` · `dayline_hold(…)` · `dayline_book(…)` · `dayline_move(…)` · `dayline_cancel(…)`

## 6. Plans with other people (planned for 0.2)

A plan often includes other people: the friend you're having coffee with, or the client you're presenting to. When a plan moves, the people in it should hear about it from your agent, and a shared plan should only move when everyone agrees.

Draft approach:

- **Build on iCalendar scheduling (iTIP, RFC 5546).** It already defines `REQUEST` (invite or update), `REPLY` (accept or decline), `COUNTER` (propose another time) and `CANCEL`. Dayline agents use these messages and don't invent new ones where an existing one fits.
- **Any transport.** The same messages can go by email (iMIP, RFC 6047), to an HTTPS endpoint run by the other person's agent, or inside a messaging app. A person without an agent still gets a normal calendar update.
- **Running late.** A short notice ("about 15 minutes late, new arrival 11:25") that changes nothing in anyone's calendar. iTIP has no message for this, so it's the one new message type the draft proposes.
- **Everyone agrees first.** A `COUNTER` can include a proposed time that already accounts for each person's travel. The plan, and any venue booking in it, only moves after the people in it accept.
- **Least sharing.** Agents exchange the proposed time and place, never anyone's wider calendar.
- **The person stays in charge.** Nothing is sent without the sender's confirmation or a rule they set up beforehand, such as "tell people automatically when I'm running more than 10 minutes late".

## 7. Being found: open listings

- **Registering is publishing.** A business registers by publishing its manifest. There's no sign-up, approval or fee in the protocol itself. A business without a website can have its manifest hosted by anyone it trusts (a calendar app, a co-op, a market organiser, a city) and move it at any time, because the manifest URL can redirect.
- **Open indexes, not one directory.** Anyone can run an index that collects manifest URLs and makes them searchable on a map. Indexes publish their lists as a plain open feed, so others can mirror them and no index owns the businesses in it. Agents can ask several.
- **Claimed or suggested, clearly labelled.** A listing is `claimed` when the business has shown it controls it (manifest on its own domain, or a confirmed phone number or social profile). A customer or neighbour can add a `suggested` listing for a business they love, and it's never shown as claimed. Owners can claim, correct or remove suggested listings, and disputes have a public process.
- **Fair ranking.** Indexes publish how they rank results. Paid placement, if any, is always labelled.

## 8. Relation to existing work

- **schema.org** `Reservation`, `FoodEstablishmentReservation`, `ReserveAction`: shared vocabulary; this protocol adds live availability, holds and moves.
- **iCalendar / iTIP** (RFC 5545 / RFC 5546): used for the calendar side of a booking.
- **Platform booking programs** (search-engine and marketplace booking integrations): work well, but route bookings through one company. This protocol aims to give the same experience with no required intermediary.

## 9. Open questions

1. Signed agent identity: how does a venue know which agent sent a request, without a central registry?
2. Proof of confirmation: is a statement enough, or should the person's device sign it?
3. Deposits and no-show fees without a payment platform in the middle.
4. Recurring bookings (weekly classes) and group bookings across several people's calendars.
5. Open indexes (§7): how they share lists, fight spam and fake listings, and stay fair without recreating a platform.
6. Abuse: rate limits and hold-spamming by bad agents.
7. How one person's agent finds another person's agent without a central directory.
8. Trust for businesses that move: how a customer knows a food truck is really where it says, without tracking anyone.

Feedback is welcome as issues on this repository.
