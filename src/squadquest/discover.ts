import { requireSelf } from "../config.js";
import { selectAll, selectIn } from "./client.js";
import { membersFor, type RsvpStatus, type Visibility } from "./events.js";
import { fullName, type Person } from "./friends.js";
import { subscribedTopicIds, type Topic } from "./topics.js";

/**
 * Events open to you whether or not you are involved — specs/commands/events.md
 * § events discover. Read-only.
 *
 * The app has no endpoint for its tabs: it reads every row it is allowed to
 * see and filters on the device. This does the same within a time window.
 */

export type YourStatus = RsvpStatus | "none" | "hosting";

interface OpenEvent {
  id: string;
  visibility: Visibility;
  title: string;
  topic: string | null;
  start_time_min: string;
  start_time_max: string;
  end_time: string | null;
  location_description: string | null;
  created_by: string;
}

export interface DiscoveredEvent {
  event: OpenEvent;
  topic?: string;
  subscribed: boolean;
  host: string;
  going: number;
  maybe: number;
  you: YourStatus;
}

export interface DiscoverOptions {
  visibility?: "public" | "friends";
  /** Wire times. An event is in the window when not over by `from` and starting before `to`. */
  from: string;
  to?: string;
  topicId?: string;
  notResponded: boolean;
  uninvited: boolean;
  unsubscribedTopics: boolean;
  limit: number;
}

export async function discoverEvents(
  options: DiscoverOptions,
  topics: Topic[],
): Promise<{ items: DiscoveredEvent[]; total: number }> {
  const me = requireSelf();

  const filters = [
    "status=eq.live",
    options.visibility ? `visibility=eq.${options.visibility}` : "visibility=in.(public,friends)",
    // Over at its end time, or at its latest arrival when it has none.
    `or=(end_time.gte.${options.from},and(end_time.is.null,start_time_max.gte.${options.from}))`,
    ...(options.to ? [`start_time_min=lt.${options.to}`] : []),
    ...(options.topicId ? [`topic=eq.${options.topicId}`] : []),
  ];
  const [events, subscribed] = await Promise.all([
    selectAll<OpenEvent>(
      "instances?select=id,visibility,title,topic,start_time_min,start_time_max,end_time," +
        `location_description,created_by&${filters.join("&")}&order=start_time_min.asc,id.asc`,
      "loading events",
    ),
    subscribedTopicIds(),
  ]);

  const mine = await selectIn<{ instance: string; status: RsvpStatus }>(
    `instance_members?select=instance,status&member=eq.${me.id}`,
    "instance",
    events.map((e) => e.id),
    "loading your RSVPs",
  );
  const statuses = new Map(mine.map((m) => [m.instance, m.status]));
  const yourStatus = (event: OpenEvent): YourStatus =>
    statuses.get(event.id) ?? (event.created_by === me.id ? "hosting" : "none");
  const follows = (event: OpenEvent) => event.topic !== null && subscribed.has(event.topic);

  const matched = events.filter((event) => {
    const you = yourStatus(event);
    if (options.uninvited && you !== "none") return false;
    if (options.notResponded && you !== "none" && you !== "invited") return false;
    return !(options.unsubscribedTopics && follows(event));
  });
  const shown = matched.slice(0, options.limit);

  // Counts and names are per row shown, so they wait until the rows are known.
  const [members, hosts] = await Promise.all([
    membersFor(shown.map((e) => e.id)),
    hostNames(shown.map((e) => e.created_by)),
  ]);
  const count = (event: OpenEvent, ...wanted: RsvpStatus[]) =>
    members.filter((m) => m.instance === event.id && wanted.includes(m.status)).length;

  const topicNames = new Map(topics.map((t) => [t.id, t.name]));
  return {
    total: matched.length,
    items: shown.map((event) => ({
      event,
      topic: event.topic ? topicNames.get(event.topic) : undefined,
      subscribed: follows(event),
      host: hosts.get(event.created_by) ?? "?",
      going: count(event, "yes", "omw"),
      maybe: count(event, "maybe"),
      you: yourStatus(event),
    })),
  };
}

/**
 * Names as the app shows them (specs/api/instances.md § The host's name): from
 * the friends network, else the anonymous view, which has first names only.
 * Never from `profiles`, which could show more about a stranger than the app.
 */
async function hostNames(hostIds: string[]): Promise<Map<string, string>> {
  const me = requireSelf();
  const names = new Map([[me.id, fullName(me)]]);
  const wanted = () => [...new Set(hostIds)].filter((id) => !names.has(id));

  const network = await selectIn<Person>(
    "friends_network?select=id,first_name:profile->>first_name,last_name:profile->>last_name",
    "id",
    wanted(),
    "loading host names",
  );
  for (const person of network) names.set(person.id, fullName(person));

  const others = await selectIn<{ id: string; first_name: string }>(
    "profiles_anonymous?select=id,first_name",
    "id",
    wanted(),
    "loading host names",
  );
  for (const person of others) names.set(person.id, person.first_name);
  return names;
}
