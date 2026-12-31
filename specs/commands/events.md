# Command: events

The noun surface for events. Creating is here; acting on *people* is
[invite](invite.md) and [rsvp](rsvp.md), which are their own verbs.

## events list

`squadquest-axi events [list] [--past] [--hosting] [--limit N] [--topic <name>]`

Default: upcoming events you're involved in, soonest first, limit 20.

```
count: 3 of 3
events[3]{id,title,when,visibility,rsvp,going}:
  b7e1a217,Flyers vs Colorado Avalanche,Mon Oct 19 6:00-6:45 PM EDT,private,yes,2
  ...
help[2]:
  Run `squadquest-axi events view <id>` for details and the guest list
  Run `squadquest-axi events list --past` for events that already happened
```

`--past` reverses the sort (most recent first). Totals are always the real total, not the
page size (AXI §4). `--limit 0` means no cap. A long list is read in batches, so its length
is never an error ([api/conventions](../api/conventions.md#long-id-lists-and-complete-reads)).

## events discover

```
squadquest-axi events discover [--visibility public|friends] [--from <when>] [--to <when>]
  [--topic <name>] [--not-responded] [--uninvited] [--unsubscribed-topics] [--limit N]
```

Every live event **open to you**, whether or not you have anything to do with it: all public
events, plus friends events you can see. Soonest first, limit 50. Strictly read-only.

It is its own verb, not `events list --public`, because it answers a different question.
`list` is "what am I part of", and each of its flags narrows that set. A flag that widened
it to events you have never touched would make `--hosting` and `--past` contradict it, and
would need a second row shape under one command.

```
window: "Sat, Oct 10 2026 12:00 PM EDT → open-ended"
count: 2 of 2
events[2]{id,title,when,ends,place,topic,subscribed,host,visibility,going,maybe,you}:
  b7e1a217-…,Lantern paddle,"Sat, Oct 10 6:00 PM-6:45 PM EDT","9:00 PM EDT",Example Pier,boat.kayak,no,Ada,public,7,3,none
  3f9c0e51-…,Porch concert,"Sun, Oct 11 2:00 PM EDT","5:00 PM EDT",12 Example St,music.concert,yes,Grace Hopper,friends,4,0,invited
```

| Column | Meaning |
| --- | --- |
| `when` | the arrival window: start, and latest arrival when it differs |
| `ends` | when it wraps, with the date when that is another day; empty when not set |
| `place` | the location description, one line, cut at 60 characters |
| `subscribed` | whether you follow the topic. `no` means you were not notified |
| `host` | the name the app shows ([api/instances](../api/instances.md#the-hosts-name)) |
| `visibility` | `public`, or `friends` for events open to the host's friends |
| `going`, `maybe` | counts; `going` is `yes` + `omw`, as in `list` |
| `you` | your status: `none`, `invited`, `yes`, `maybe`, `no`, `omw`, or `hosting` |

> Why twelve columns when four is the house cap: the reader is choosing among events they
> know nothing about. Without place, topic, host and turnout, every row costs an
> `events view`, and `view` does not name the host. One wide list replaces one call per
> event.

- **`--from` / `--to`** take a date or a time
  ([time-and-place](../behaviors/time-and-place.md)). The default is from now, open-ended.
  An event is in the window when it is not over by `--from` and starts before `--to`, so
  something already under way is still listed. It is over at its end time, or at its latest
  arrival when it has none. A date-only `--to` covers that whole day. `--to` at or before
  `--from` is an error. The resolved window is always printed.
- **`--topic`** takes one exact name. An unknown name fails with the near-matches, never an
  empty list.
- **`--not-responded`** keeps events where `you` is `none` or `invited`.
- **`--uninvited`** keeps events where `you` is `none`. With `--visibility friends` that is
  "friends' events nobody told me about".
- **`--unsubscribed-topics`** keeps events whose topic you don't follow: the ones you never
  get notified about.
- **Nothing is cut silently.** The whole window is read before filtering, so
  `count: N of M` has the real M. When N is less than M, a hint gives the same command with
  `--limit 0`, filters included.
- Canceled events and drafts are left out. A canceled event you had joined still shows in
  `list`.
- Private events cannot appear: you can read one only when you host it or are on its list,
  and then `list` has it.
- A failed read is an error. Missing subscriptions or statuses are never shown as `no` or
  `none`. Without a stored identity (an environment token) it fails with `NO_SELF`, because
  it could not tell your answers from anyone else's.

## events view

`squadquest-axi events view <id>`

Full detail plus the guest list, because "who's coming" is the question that follows
almost every view and a second call for it is the expensive kind (AXI §4).

```
event:
  id: b7e1a217-bf50-4a1d-8558-31af246255f9
  title: Flyers vs Colorado Avalanche
  host: Chris A.
  when: Mon Oct 19 2026, 6:00-6:45 PM EDT (ends 9:45 PM)
  location: Xfinity Mobile Arena, 3601 S Broad St
  rally_point: 39.9012,-75.172
  topic: sports.hockey
  visibility: private
  status: live
  link: https://...
  notes: 7:00pm puck drop, $1 Hot Dog Night...
    ... (truncated, 812 chars total)
  your_rsvp: yes
guests[2]{name,status}:
  Chris A.,yes
  Christine B.,invited
help[2]:
  Run `squadquest-axi events view <id> --full` to see the complete notes
  Run `squadquest-axi invite "<name>" --event <id>` to invite someone
```

Notes truncate at 500 chars with the total shown and `--full` offered only when actually
truncated (AXI §3).

### The route is summarised, never dumped

A real route is 4–13KB of WKT. `view` shows `trail: yes` and offers the export command;
it does **not** fetch the geometry, answering "is there one?" with a filtered id-only
probe instead. The list and home views don't select it at all — selecting the detail
column set there cost **66KB for five events versus 1.7KB**, for a field nothing renders,
on a view that runs every session.

### `--gpx-out[=path]`

Also writes the route to a GPX file. Follows the side-channel export convention
(JarvusInnovations/axi#32, as landed in metabase-axi):

- **The flag names the format.** No generic `--out`, no extension sniffing.
- **The value is optional.** Bare writes an owner-only (`0600`) file under the OS temp
  dir; `=path` writes where you point it and persists. Only the `=` form supplies a
  value — `--gpx-out ride.gpx` is a usage error, not a silent surprise.
- **stdout is unchanged by the export.** The file is purely additive; the view above it
  reads the same either way.
- **When a file is written**, output adds the path, point count, distance and bounding
  box, and the help lines become commands against *that* path — inspecting it, and
  reusing the route on another event — so an agent can act without opening the file.

SquadQuest stores WKT rather than GPX, so unlike metabase-axi's exports this is a
re-serialization, not the source's own output. Elevation and timestamps were never
stored, so the track carries coordinates only.

## events create

```
squadquest-axi events create --title "..." --start <when> --location "..."
  --topic <name> [--start-max <when>] [--end <when>] [--rally-point <lat,lon>]
  [--visibility private|friends|public] [--link <url>] [--notes "..."]
```

- `--visibility` defaults to **`friends`**, matching the app. `private` is invite-only.
- **`--start` / `--start-max` are the *arrival* window — when people should show up — and
  `--end` is when the thing wraps.** These answer different questions and callers conflate
  them: for a festival running 1 PM to 3 AM, the arrival window is something like
  1–8 PM and `--end` is 3 AM. Setting `--start-max` to the end time tells your squad to
  turn up any time in a ten-hour span, which coordinates nobody. The flag help must say
  "arrival window", not "rally window" — the domain term means nothing to a caller who
  hasn't read the spec.
- `--start-max` omitted equals `--start`, and the confirmation says so explicitly, because
  a zero-width window is a real choice and should be visible
  ([api/instances](../api/instances.md)).
- **`--topic` is required**, and takes a **name** resolved against existing topics. An
  unknown name fails with near-matches and the create command — never auto-created
  ([api/topics](../api/topics.md)).

  It is required because an event with a null topic **crashes the v1 clients**
  ([api/instances](../api/instances.md)). The column is nullable, so nothing upstream
  stops this tool from writing data that breaks the product for everyone who can see the
  event — which makes it the client's job to refuse. `edit` may change a topic but never
  clear one.

**Creates the event and RSVPs the host `yes` as one operation.** An event whose host has
no RSVP row shows nobody attending. If the RSVP call fails after the event is created,
report the event id *and* the failed RSVP with the command to fix it — never a bare
success, never an orphaned id the caller doesn't know about.

Echoes the created event in `events view` shape so no verification read is needed.

## events draft

`squadquest-axi events draft (--url <url> | --flyer <path>) [--timezone <iana>]`

Extracts an event from a web page or a **photo of a flyer**
([api/instances](../api/instances.md)). Returns a draft in create-flag shape — it saves
nothing:

```
draft:
  title: ...
  start: ...
  location: ...
source: https://...
help[1]:
  Run `squadquest-axi events create --title "..." --start ... --location "..."` to post it
```

Review before posting is the point. A scraper that silently posted would turn a bad parse
into a notification. The help line is the filled-in create command, so accepting a good
draft is one paste.

## events edit

```
squadquest-axi events edit <id> [--title "..."] [--start <when>] [--start-max <when>]
  [--end <when>] [--location "..."] [--rally-point <lat,lon>] [--topic <name>]
  [--visibility ...] [--link <url>] [--notes "..."] [--banner <path|url>]
  [--trail <file.gpx>] [--clear-trail]
```

Changes a posted event in place. Only the flags given are touched; everything else is
left alone.

**This command exists because its absence is dangerous.** Without it the only way to
change a posted event is cancel-and-recreate, which fires a cancellation notification at
every `yes`/`maybe`/`omw` attendee, discards their RSVPs, and leaves a dead event behind.
A caller who wants to fix a typo should not have to un-invite their friends to do it.

### edit vs cancel — the distinction the command surface must teach

These are not two ways to do the same thing, and an agent that confuses them tells
everyone a party is off in order to fix a spelling mistake.

| The event is… | Use | What guests see |
| --- | --- | --- |
| still happening; the *record* is wrong | **`edit`** | at most a change notice |
| not happening any more | **`cancel`** | "this is off" |

`cancel` is a **message to your guests**, not a record operation. `edit` is a record
operation that leaves the plan intact. Because the destructive one is the one an agent
reaches for when no alternative is visible, `edit` must be surfaced everywhere the
question comes up: in `events view`'s hints, after `create`, in `cancel`'s own output, and
in the top-level summary line.

- **Host only.** Checked client-side, same as cancel.
- **No flags → exit 2.** An edit that changes nothing is a caller mistake, not a no-op:
  it almost always means the flags were misspelled.
- Reports **what changed**, old → new, per field. A caller needs to see that they edited
  the field they meant to.
- Window and coordinate validation is identical to `create`, and runs before the write.
- `--clear-trail` removes a route. It writes `NULL` rather than an empty geometry, which
  is what the app does and what the column expects.
- May change a topic, but **never clear one** — a null topic crashes the v1 clients
  ([api/instances](../api/instances.md)).

Edits go through a plain `PATCH`; the notification fan-out is handled by database
webhooks ([api/instances](../api/instances.md)), so writing the row is the whole job.

## events cancel

`squadquest-axi events cancel <id>`

Sets `status = canceled`. **Never deletes** — the cancel notification is driven by the
status change, and a delete strands every attendee silently
([api/instances](../api/instances.md)).

Idempotent: cancelling a cancelled event is exit 0 with a no-op note (AXI §6). Only the
host may cancel; the client checks locally and says so rather than letting the write
appear to succeed.

**Cancel announces to guests that the event is off.** Use it only for that. If the event
is still happening and the record is simply wrong, that is [`edit`](#events-edit) — the
confirmation says so, because the moment a caller has just cancelled is the moment they
find out whether they picked the right verb.

The confirmation states how many attendees are being notified, since that is the
consequence the caller is actually authorizing.

## events uncancel

`squadquest-axi events uncancel <id>`

Restores a canceled event to `live`. Its own verb rather than a flag on `edit`, so that
the pair `cancel` / `uncancel` is visible in the command list and a caller who cancelled
the wrong thing finds the undo by reading rather than by guessing.

Idempotent: uncancelling a live event is exit 0 with a no-op note. Host only. Attendees
are notified of the change by the same webhook that announced the cancellation, so an
accidental cancel-then-uncancel sends two messages — the confirmation says so plainly
rather than implying the mistake went unseen.
