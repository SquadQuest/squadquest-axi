---
status: done
depends: [events-read]
specs:
  - specs/api/conventions.md
  - specs/api/instances.md
  - specs/api/members.md
  - specs/api/topics.md
  - specs/commands/events.md
  - specs/commands/home.md
  - specs/commands/topics.md
pr: 12
---

# Plan: discover public and friends events, read topic subscriptions

## Scope

The app lists every public event; the CLI shows only events the person hosts or was invited
to. Add a read-only listing of events open to the person, and a way to read which topics
they follow. Fix two defects found alongside: long lists failing with "URI too long", and
the home view under-counting invitations.

Out of scope: subscribing to topics, RSVPs from the listing, and `events list --topic`,
which still filters after the page is fetched (noted in `events-read`).

## Implements

- `specs/commands/events.md` § events discover, and `--limit 0` on `list`
- `specs/commands/topics.md` § topics list: `--mine`
- `specs/commands/home.md`: the invitation count
- `specs/api/conventions.md` § Long id lists and complete reads
- `specs/api/instances.md`, `members.md`, `topics.md`: who can read what, host names,
  subscriptions

## Approach

1. `client.ts`: `selectAll()` pages with `offset` until it holds the total in
   `Content-Range`; `selectIn()` splits an id list into batches of 100; `countRows()`.
2. `events.ts`: `membersFor()` and `listEvents()` go through those.
3. `discover.ts`: events, topics and subscriptions in parallel, then your statuses, then
   filter, then counts and host names for the rows shown only.
4. Home: a count query for invitations, next to the page of five.

## Validation

- [x] Public events with no RSVP are listed, with every column in the spec
- [x] Friends events are listed and marked; `--uninvited` leaves out those with a row
- [x] Each filter and the date window work; a bad value fails before any request
- [x] A cut list says so, and its hint carries the filters
- [x] A server that caps rows still yields the complete list
- [x] `topics --mine` lists only followed topics
- [x] Listing more than 215 events sends no long request, and counts stay right
- [x] Home counts invitations beyond the five rows it shows
- [x] The new reads send only `GET`
- [x] Full test suite, `check`, `build` and `docs:check` pass
- [x] The read commands work against production

## Risks / unknowns

- **Offset paging can miss a row** if an event disappears between two pages. One page holds
  1000 rows, so this needs a very long window as well.

## Notes

- **The app has no friends tab.** Its Feed mixes friends events with the rest, so
  `discover` lists both kinds and marks them in `visibility`.
- **Reads that may be long now fail closed.** `selectAll()` refuses an answer without a
  total, so a test server must send `Content-Range` with its lists.
- **The two fixes were checked against the old code**: their tests fail there with the
  reported symptoms.
- **`profiles` can show more names than the app does**, so host names come from
  `friends_network` and `profiles_anonymous`, as the app's do.

## Follow-ups

- Tracked as: `events list --topic` filtering after the page is fetched is still open from
  [`events-read`](events-read.md); `discover --topic` filters on the server.
