import { AxiError } from "axi-sdk-js";
import { EVENTS_FLAGS, bool, limitOf, parseSubcommand, str } from "../flags.js";
import {
  getEvent,
  getTrail,
  guestList,
  hasTrail,
  listEvents,
  parseWkt,
  topicNames,
  type EventWithContext,
} from "../squadquest/events.js";
import { shortPersonName } from "../squadquest/friends.js";
import { parseLineString, trailMiles } from "../squadquest/gpx.js";
import { writeGpx } from "../squadquest/gpx-out.js";
import { formatFull, formatTime, formatWindow, resolveTimezone } from "../time/wallclock.js";
import {
  compact,
  computed,
  joinBlocks,
  renderHelp,
  renderList,
  renderListResponse,
  renderObject,
} from "../output/index.js";
import { cancelCommand, createCommand, editCommand, uncancelCommand } from "./events-write.js";
import { discoverCommand } from "./events-discover.js";
import { draftCommand } from "./events-draft.js";

const NOTES_LIMIT = 500;

export async function eventsCommand(args: string[]): Promise<string> {
  const { sub, parsed } = parseSubcommand("events", args, EVENTS_FLAGS, "list");
  const zone = resolveTimezone(str(parsed, "--timezone"));

  switch (sub) {
    case "discover":
      return discoverCommand(parsed, zone);
    case "view":
      return view(parsed.positional[0], bool(parsed, "--full"), zone, parsed.flags["--gpx-out"]);
    case "create":
      return createCommand(parsed, zone);
    case "edit":
      return editCommand(parsed, zone, parsed.positional[0]);
    case "uncancel":
      return uncancelCommand(parsed.positional[0]);
    case "cancel":
      return cancelCommand(parsed.positional[0]);
    case "draft":
      return draftCommand(parsed, zone);
    default:
      return list(
        {
          past: bool(parsed, "--past"),
          hostingOnly: bool(parsed, "--hosting"),
          topic: str(parsed, "--topic"),
          limit: limitOf(parsed, 20),
        },
        zone,
      );
  }
}

export function eventRow(item: EventWithContext, zone: string): Record<string, unknown> {
  const { event } = item;
  return {
    id: event.id,
    title: event.title,
    when: formatWindow(
      Date.parse(event.start_time_min),
      Date.parse(event.start_time_max),
      zone,
    ),
    visibility: event.visibility,
    rsvp: item.rsvp ?? (item.hosting ? "hosting" : "—"),
    going: item.going,
  };
}

async function list(
  options: { past: boolean; hostingOnly: boolean; topic?: string; limit: number },
  zone: string,
): Promise<string> {
  const topics = options.topic ? await topicNames() : undefined;
  const { items, total, more } = await listEvents(options);

  let shown = items;
  if (options.topic && topics) {
    const wanted = [...topics.entries()].find(([, name]) => name === options.topic)?.[0];
    shown = items.filter((i) => i.event.topic === wanted);
  }

  const suggestions: string[] = [];
  if (shown.length > 0) {
    suggestions.push("Run `squadquest-axi events view <id>` for details and the guest list");
  }
  if (!options.past) {
    suggestions.push("Run `squadquest-axi events list --past` for events that already happened");
    suggestions.push("Run `squadquest-axi events discover` for public and friends' events you may not know about");
  }
  if (more) {
    suggestions.push(
      `Run \`squadquest-axi events --limit ${options.limit * 4}\` to see more than ${options.limit}`,
    );
  }

  return renderListResponse({
    // `more` means the page was capped, so the total is a floor, not a count.
    summary: { count: more ? `${shown.length} of ${total - 1}+` : `${shown.length} of ${total}` },
    name: "events",
    items: shown.map((i) => eventRow(i, zone)),
    schema: [
      computed("id", (i) => i.id),
      computed("title", (i) => i.title),
      computed("when", (i) => i.when),
      computed("visibility", (i) => i.visibility),
      computed("rsvp", (i) => i.rsvp),
      computed("going", (i) => i.going),
    ],
    emptyMessage: options.past
      ? "no past events you were part of"
      : "no upcoming events you're part of",
    suggestions,
  });
}

async function view(
  id: string | undefined,
  full: boolean,
  zone: string,
  gpxOut: string | true | undefined,
): Promise<string> {
  if (!id) {
    throw new AxiError("an event id is required", "USAGE", [
      "Run `squadquest-axi events` to list your events, then `events view <id>`",
    ]);
  }

  const event = await getEvent(id);
  if (!event) {
    // The backend cannot distinguish "missing" from "not visible to you", and
    // guessing would leak whether an event exists (specs/commands/rsvp.md).
    throw new AxiError("no event found for that id", "EVENT_NOT_FOUND", [
      "Run `squadquest-axi events` to list the events you can see",
    ]);
  }

  const [guests, topics] = await Promise.all([guestList(event.id), topicNames()]);
  const point = parseWkt(event.rally_point_text);

  // The route is 4-13KB of WKT and this view only ever summarises it, so the
  // geometry is fetched ONLY when an export was asked for. Otherwise a
  // filtered id-only probe answers "is there one?" for almost nothing.
  const trail = gpxOut !== undefined
    ? parseLineString(await getTrail(event.id))
    : [];
  const routeExists = gpxOut !== undefined ? trail.length > 0 : await hasTrail(event.id);

  const exported =
    gpxOut !== undefined && trail.length > 0
      ? writeGpx(gpxOut, event.id, event.title, event.link, trail)
      : undefined;
  const notes = event.notes ?? "";
  const truncated = !full && notes.length > NOTES_LIMIT;

  const start = Date.parse(event.start_time_min);
  const end = Date.parse(event.start_time_max);

  const suggestions: string[] = [];
  if (exported) {
    // Writing a file never changes the view above it — the export is purely
    // additive. These lines let an agent act on the file without opening it.
    suggestions.push(`Run \`head -20 ${exported.path}\` to inspect the exported route`);
    suggestions.push(
      `Run \`squadquest-axi events edit <id> --trail ${exported.path}\` to reuse this route`,
    );
  } else if (routeExists) {
    suggestions.push(
      `Run \`squadquest-axi events view ${event.id} --gpx-out\` to export the route as GPX`,
    );
  }
  if (truncated) {
    suggestions.push(`Run \`squadquest-axi events view ${event.id} --full\` for the complete notes`);
  }
  if (event.status === "canceled") {
    suggestions.push(`Run \`squadquest-axi events uncancel ${event.id}\` to put it back on`);
  } else {
    suggestions.push(`Run \`squadquest-axi rsvp <yes|maybe|no|omw> --event ${event.id}\` to respond`);
    suggestions.push(`Run \`squadquest-axi invite "<name>" --event ${event.id}\` to invite someone`);
    // Surfaced on every view so an agent needing to change something finds the
    // non-destructive verb before it reaches for cancel.
    suggestions.push(`Run \`squadquest-axi events edit ${event.id} --notes "..."\` to fix details in place`);
  }

  return joinBlocks(
    renderObject({
      event: compact({
        id: event.id,
        title: event.title,
        when:
          formatFull(start, end, zone) +
          (event.end_time ? ` (ends ${formatTime(Date.parse(event.end_time), zone)})` : ""),
        location: event.location_description ?? undefined,
        rally_point: point ? `${point.lat},${point.lon}` : undefined,
        trail: exported
          ? `${trail.length} points, ${trailMiles(trail).toFixed(1)} mi`
          : routeExists
            ? "yes"
            : undefined,
        topic: event.topic ? topics.get(event.topic) : undefined,
        visibility: event.visibility,
        status: event.status,
        link: event.link ?? undefined,
        notes: truncated
          ? `${notes.slice(0, NOTES_LIMIT)}\n    ... (truncated, ${notes.length} chars total)`
          : notes.length > 0
            ? notes
            : undefined,
      }),
    }),
    exported
      ? renderObject({
          wrote: `${exported.path} (${exported.points} points, ${exported.miles.toFixed(1)} mi)`,
          bounds: exported.bounds,
        })
      : "",
    guests.length > 0
      ? renderList(
          "guests",
          guests.map((g) => ({ name: shortPersonName(g.person), status: g.status })),
          [computed("name", (i) => i.name), computed("status", (i) => i.status)],
        )
      : renderObject({ guests: "nobody has been invited yet" }),
    renderHelp(suggestions),
  );
}
