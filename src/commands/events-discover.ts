import { AxiError } from "axi-sdk-js";
import { DetailedError } from "../errors.js";
import { bool, limitOf, str, type Parsed } from "../flags.js";
import { computed, field, renderListResponse, shellQuote, truncated } from "../output/index.js";
import { discoverEvents, type DiscoveredEvent } from "../squadquest/discover.js";
import { listTopics, nearMisses, type Topic } from "../squadquest/topics.js";
import { formatEnd, formatFull, formatWindow, nextDay, parseInstant, toWireTime } from "../time/wallclock.js";

/** `events discover` — specs/commands/events.md. Strictly read-only. */

const DEFAULT_LIMIT = 50;
const PLACE_LIMIT = 60;
const FILTER_SWITCHES = ["--not-responded", "--uninvited", "--unsubscribed-topics"];

export async function discoverCommand(parsed: Parsed, zone: string): Promise<string> {
  // Everything the caller typed is checked before any request.
  const visibility = visibilityOf(parsed);
  const limit = limitOf(parsed, DEFAULT_LIMIT);
  const fromFlag = str(parsed, "--from");
  const toFlag = str(parsed, "--to");
  const from = fromFlag === undefined ? Date.now() : parseInstant(fromFlag, zone, "--from");
  // A bare date means that whole day, so the window closes when the next begins.
  const to =
    toFlag === undefined ? undefined : parseInstant(nextDay(toFlag) ?? toFlag, zone, "--to");
  if (to !== undefined && to <= from) {
    throw new AxiError("--to must be after --from", "VALIDATION_ERROR", [
      fromFlag === undefined
        ? "--from defaults to now; pass --from too for an earlier window"
        : "Swap them, or widen the window",
    ]);
  }

  const topics = await listTopics();
  const topicName = str(parsed, "--topic");
  const { items, total } = await discoverEvents(
    {
      visibility,
      from: toWireTime(from),
      to: to === undefined ? undefined : toWireTime(to),
      topicId: topicName === undefined ? undefined : resolveTopic(topicName, topics),
      notResponded: bool(parsed, "--not-responded"),
      uninvited: bool(parsed, "--uninvited"),
      unsubscribedTopics: bool(parsed, "--unsubscribed-topics"),
      limit,
    },
    topics,
  );

  const suggestions: string[] = [];
  if (items.length < total) {
    suggestions.push(`Run \`${sameCommand(parsed)} --limit 0\` to see all ${total}`);
  }
  if (items.length > 0) {
    suggestions.push("Run `squadquest-axi events view <id>` for details and the guest list");
  } else {
    suggestions.push("Run `squadquest-axi events discover` with fewer filters or a wider --from/--to");
  }

  const until = to === undefined ? "open-ended" : formatFull(to, to, zone);
  return renderListResponse({
    header: { window: `${formatFull(from, from, zone)} → ${until}` },
    summary: { count: `${items.length} of ${total}` },
    name: "events",
    items: items.map((item) => discoveredRow(item, zone)),
    schema: [
      field("id"),
      field("title"),
      field("when"),
      field("ends"),
      truncated("place", PLACE_LIMIT),
      field("topic"),
      computed("subscribed", (i) => (i.subscribed ? "yes" : "no")),
      field("host"),
      field("visibility"),
      field("going"),
      field("maybe"),
      field("you"),
    ],
    emptyMessage: `no ${visibility ?? "public or friends"} events match in this window`,
    suggestions,
  });
}

function discoveredRow(item: DiscoveredEvent, zone: string): Record<string, unknown> {
  const { event, ...rest } = item;
  const start = Date.parse(event.start_time_min);
  return {
    ...rest,
    id: event.id,
    title: event.title,
    when: formatWindow(start, Date.parse(event.start_time_max ?? event.start_time_min), zone),
    ends: event.end_time ? formatEnd(start, Date.parse(event.end_time), zone) : undefined,
    place: event.location_description?.replace(/\s+/g, " ").trim(),
    visibility: event.visibility,
  };
}

function visibilityOf(parsed: Parsed): "public" | "friends" | undefined {
  const value = str(parsed, "--visibility");
  if (value === undefined || value === "public" || value === "friends") return value;
  throw new AxiError(`--visibility must be public or friends, not "${value}"`, "VALIDATION_ERROR", [
    value === "private"
      ? "Private events are only visible once you're on the list — run `squadquest-axi events` for yours"
      : "Leave --visibility off for both",
  ]);
}

function resolveTopic(name: string, topics: Topic[]): string {
  const match = topics.find((t) => t.name === name);
  if (match) return match.id;
  const near = nearMisses(name, topics);
  throw new DetailedError(
    `no topic named "${name}"`,
    "NO_MATCH",
    near.length > 0 ? { candidates: near.map((t) => ({ name: t.name })) } : {},
    ["Run `squadquest-axi topics --search <text>` to find one"],
  );
}

/** The caller's command without its --limit, so a hint keeps every filter. */
function sameCommand(parsed: Parsed): string {
  const words = ["squadquest-axi events discover"];
  for (const flag of ["--visibility", "--from", "--to", "--topic", "--timezone"]) {
    const value = str(parsed, flag);
    if (value !== undefined) words.push(flag, shellQuote(value));
  }
  words.push(...FILTER_SWITCHES.filter((flag) => bool(parsed, flag)));
  return words.join(" ");
}
