---
name: squadquest-axi
description: See what your friends are up to, post events, and rally a squad — SquadQuest from the terminal. Use when asked what's coming up socially, what public events are on, to post or cancel an event, invite friends, RSVP, or check who's going. Triggers: "what am I doing this weekend", "invite <name>", "post an event", "am I going to", "who's coming", "SquadQuest".
---

# squadquest-axi

See what your friends are up to, post events, and rally a squad — SquadQuest from the terminal.

Every command prints TOON and suggests the next step, so the surface is
discoverable by using it. Run any command with `--help` for its flags.

## Setup

```sh
npx -y squadquest-axi auth login --phone +12155550123
npx -y squadquest-axi auth verify <code>   # the code arrives by SMS
```

`--timezone <iana>` works on every command and sets the zone for times in
and out.

## Events

### `events [list|discover|view|create|edit|draft|cancel|uncancel] [<id>] [flags]`

Your events and guest lists, and events open to you — post, edit in place, or cancel to tell guests it's off

```
--past             events that already happened (list)
--hosting          only events you host (list)
--topic <name>     filter by topic (list, discover) / set it (create, REQUIRED; edit)
--limit <n>        max rows (list; default 20. discover; default 50); 0 = no cap
--from <when>      not over by then (discover; default now)
--to <when>        starts before then; a bare date covers that day (discover)
--not-responded    only where you are invited or have no status (discover)
--uninvited        only where you have no status at all (discover)
--unsubscribed-topics  only topics you don't follow, so you were never notified (discover)
--full             show complete notes (view)
--gpx-out[=path]   also write the route to a GPX file (view); bare = temp dir
--title <text>     required — the event title (create; optional on edit)
--start <when>     when people can start showing up (create, required; edit)
--start-max <when> latest people should show up (create/edit; default = --start)
--end <when>       when the event wraps up — NOT the arrival window (create/edit)
--location <text>  required — the human-readable place (create; edit)
--rally-point <lat,lon>  map pin, latitude first (create/edit)
--visibility <v>   private | friends | public (create; default friends; edit); public | friends (discover; default both)
--link <url>       an external link (create/edit)
--notes <text>     freeform body (create/edit)
--banner <path|url>  banner image, re-hosted by SquadQuest (create/edit)
--trail <file.gpx>   route from a GPX track (create/edit)
--clear-trail        remove the route (edit)
--url <url>        draft an event from a web page (draft)
--flyer <path>     draft an event from a photo of a flyer (draft)
```

```sh
npx -y squadquest-axi events
npx -y squadquest-axi events discover
npx -y squadquest-axi events discover --visibility public --not-responded --to 2026-10-31
npx -y squadquest-axi events discover --unsubscribed-topics
npx -y squadquest-axi events view <id>
npx -y squadquest-axi events view <id> --gpx-out
npx -y squadquest-axi events view <id> --gpx-out=./route.gpx
npx -y squadquest-axi events create --title "Wednesday ride" --start 2026-10-21T19:00 --location "Lloyd Hall" --topic bike.group-ride
npx -y squadquest-axi events draft --url <url>
npx -y squadquest-axi events edit <id> --notes "..." --start-max 2026-10-21T20:00
npx -y squadquest-axi events cancel <id>     # tells guests it is OFF
npx -y squadquest-axi events uncancel <id>
```

### `invite "<name|id>" ["<name|id>" ...] --event <id>`

Invite friends to an event — resolves names, notifies everyone at once

```
--event <id>   required — the event to invite to
```

```sh
npx -y squadquest-axi invite "Dana" --event <id>
npx -y squadquest-axi invite "Dana" "Sam T" --event <id>
```

### `chat [list|post] ["<message>"] --event <id> [--pin]`

Read an event's chat, or post to it — a post notifies everyone going

```
--event <id>   required — which event's chat
--limit <n>    max messages (list; default 20)
--pin          post as the standing announcement (host only)
```

```sh
npx -y squadquest-axi chat --event <id>
npx -y squadquest-axi chat post "running 15 late" --event <id>
npx -y squadquest-axi chat post "Doors at 6, we are in the back room" --event <id> --pin
```

### `rsvp <yes|maybe|no|omw|none> --event <id> [--note <text>]`

Set your own status — omw starts sharing your location with the event

```
--event <id>   required — the event to respond to
--note <text>  a note alongside your RSVP
```

```sh
npx -y squadquest-axi rsvp yes --event <id>
npx -y squadquest-axi rsvp omw --event <id>
```

## People and topics

### `guests [list|add|links|remove|open-link] [<guest>] [flags]`

Guests who have not registered: add them to your events, hand out private RSVP links, see answers, notes and plus-ones

```
--event <id>         filter (list, links) / target (add, remove: repeatable; open-link)
--name <text>        required — the guest's name (add)
--phone <e164>       the guest's phone, e.g. +15555550100 (add)
--base-url <url>     required — the RSVP page's address (links, open-link)
--json-out[=path]    also write {rows:[{id,name,phone,link}]} to a file (links)
--discard-answer     remove from an event even if they answered (remove --event)
--confirm "<name>"   delete the guest and their link entirely (remove)
--confirm            make an open link on a non-public event (open-link)
--close              close the event's open link (open-link)
```

```sh
npx -y squadquest-axi guests
npx -y squadquest-axi guests --event <id>
npx -y squadquest-axi guests add --event <id> --event <id2> --name "Sam Example" --phone +15555550100
npx -y squadquest-axi guests links --base-url https://example.com/party/
npx -y squadquest-axi guests links --base-url https://example.com/party/ --json-out
npx -y squadquest-axi guests remove <guest-id> --event <id>
npx -y squadquest-axi guests remove <guest-id> --confirm "Sam Example"
npx -y squadquest-axi guests open-link --event <id> --base-url https://example.com/party/
npx -y squadquest-axi guests open-link --event <id> --close
```

### `friends [list|request|accept|decline] [<id>] [flags]`

Your friend graph — who you can invite, and pending requests

```
--search <text>      narrow by name (list)
--pending            incoming and outgoing requests instead (list)
--limit <n>          max rows (list; default 100)
--phone <e164>       required — who to reach (request)
--first-name <text>  used only when texting a non-member (request)
--last-name <text>   used only when texting a non-member (request)
```

```sh
npx -y squadquest-axi friends
npx -y squadquest-axi friends --search dana
npx -y squadquest-axi friends --pending
npx -y squadquest-axi friends request --phone +12155550123
```

### `topics [list|create] [<name>] [flags]`

The shared tag vocabulary that drives notification matching

```
--mine           only the topics you are subscribed to (list)
--search <text>  narrow by name (list)
--limit <n>      max rows (list; default 200); 0 = no cap
--force          create despite a near-miss warning (create)
```

```sh
npx -y squadquest-axi topics
npx -y squadquest-axi topics --search bike
npx -y squadquest-axi topics --mine
npx -y squadquest-axi topics create sports.hockey
```

## Account

### `auth [login|verify|status|logout] [<code>] [flags]`

Sign in by phone — login sends a code, verify completes it

```
--phone <number>  required — your phone number (login)
```

```sh
npx -y squadquest-axi auth login --phone +12155550123
npx -y squadquest-axi auth verify 123456
npx -y squadquest-axi auth status
```

### `doctor`

Check credentials, permissions, connectivity, and which API key works

```sh
npx -y squadquest-axi doctor
```

### `setup [--agent <name>] [--scope <s>] [--status] [--uninstall]`

Show your upcoming events at the start of every agent session

```
--agent <name>   claude-code | codex | opencode (default: all detected)
--scope <scope>  project | global (default: global)
--status         report what's installed
--uninstall      remove hooks this tool installed
```

```sh
npx -y squadquest-axi setup
npx -y squadquest-axi setup --status
```

## Notes

- `invite` resolves names against your accepted friends. An ambiguous name
  fails with every candidate and its id rather than guessing — re-run with an id.
- Inviting several people is one command and one notification batch.
- Cancelling an event sets its status; it never deletes, so attendees are told.
- `friends request` takes a phone number, never a name: it can text someone
  who is not on SquadQuest.
