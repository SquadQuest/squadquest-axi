import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AxiError } from "axi-sdk-js";
import { formatError } from "../src/cli.js";
import { eventsCommand } from "../src/commands/events.js";
import { homeCommand } from "../src/commands/home.js";
import { topicsCommand } from "../src/commands/topics.js";
import { writeSession } from "../src/config.js";
import { resetAnonKeyCache } from "../src/squadquest/keys.js";

// Invented people, events and ids only (specs/principles.md § 4).
type Row = Record<string, unknown>;

const id = (kind: number, n: number) =>
  `${String(kind).repeat(8)}-0000-4000-8000-${String(n).padStart(12, "0")}`;
const ME = id(1, 1);
const FRIEND = id(1, 2);
const STRANGER = id(1, 3);
const KAYAK = id(2, 1);
const CONCERT = id(2, 2);
const NOW = "2026-10-10T16:00:00.000Z"; // noon EDT

let db: Record<string, Row[]>;
let requests: Array<{ method: string; url: string }>;
/** Rows the server will return at most, like PostgREST's db-max-rows. */
let maxRows: number;
let omitTotal: boolean;
const scratch: string[] = [];

function event(n: number, extra: Row = {}): Row {
  return {
    id: id(3, n),
    status: "live",
    visibility: "public",
    title: `Sample Event ${n}`,
    topic: KAYAK,
    start_time_min: "2026-10-11T22:00:00+00:00",
    start_time_max: "2026-10-11T22:45:00+00:00",
    end_time: "2026-10-12T01:00:00+00:00",
    location_description: "Example Pier",
    created_by: STRANGER,
    ...extra,
  };
}

function rsvp(n: number, instance: number, member: string, status: string): Row {
  return { id: id(4, n), instance: id(3, instance), member, status };
}

function test(value: unknown, expr: string): boolean {
  const dot = expr.indexOf(".");
  const [op, arg] = [expr.slice(0, dot), expr.slice(dot + 1)];
  if (op === "eq") return String(value) === arg;
  if (op === "in") return arg.slice(1, -1).split(",").includes(String(value));
  if (op === "gte") return value != null && Date.parse(String(value)) >= Date.parse(arg);
  if (op === "lt") return value != null && Date.parse(String(value)) < Date.parse(arg);
  throw new Error(`unsupported filter ${expr}`);
}

function matches(table: string, row: Row, params: URLSearchParams): boolean {
  for (const [key, expr] of params) {
    if (["select", "order", "limit", "offset"].includes(key)) continue;
    if (key === "or") {
      const over =
        /^\(end_time\.gte\.(.+?),and\(end_time\.is\.null,start_time_max\.gte\.(.+?)\)\)$/.exec(expr);
      if (!over) throw new Error(`unsupported or=${expr}`);
      const open = row.end_time
        ? test(row.end_time, `gte.${over[1]}`)
        : test(row.start_time_max, `gte.${over[2]}`);
      if (!open) return false;
    } else if (key.startsWith("instance_members.")) {
      continue; // the inner join, handled below
    } else if (!test(row[key], expr)) return false;
  }
  if (table === "instances" && params.get("select")!.includes("instance_members!inner")) {
    return db.instance_members!.some(
      (m) =>
        m.instance === row.id &&
        [...params]
          .filter(([key]) => key.startsWith("instance_members."))
          .every(([key, expr]) => test(m[key.slice("instance_members.".length)], expr)),
    );
  }
  return true;
}

beforeEach(() => {
  vi.useFakeTimers({ now: new Date(NOW), toFake: ["Date"] });
  const dir = mkdtempSync(join(tmpdir(), "sq-axi-discover-"));
  scratch.push(dir);
  process.env.SQUADQUEST_AXI_CONFIG_DIR = dir;
  process.env.SQUADQUEST_AXI_ANON_KEY = "testkey";
  process.env.SQUADQUEST_AXI_TIMEZONE = "America/New_York";
  resetAnonKeyCache();
  requests = [];
  maxRows = Infinity;
  omitTotal = false;
  writeSession({
    access_token: "t",
    refresh_token: "r",
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    self: { id: ME, first_name: "Me", last_name: "Myself", phone: "+15555550100", cached_at: "" },
  });
  db = {
    topics: [
      { id: KAYAK, name: "boat.kayak" },
      { id: CONCERT, name: "music.concert" },
    ],
    topic_members: [{ topic: CONCERT, member: ME }],
    instances: [],
    instance_members: [],
    friends_network: [{ id: FRIEND, first_name: "Grace", last_name: "Hopper" }],
    profiles_anonymous: [
      { id: FRIEND, first_name: "Grace" },
      { id: STRANGER, first_name: "Ada" },
    ],
  };

  vi.stubGlobal("fetch", async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    requests.push({ method: init?.method ?? "GET", url: url.toString() });
    if (url.toString().length > 8000) return new Response("URI too long", { status: 414 });

    const table = url.pathname.replace("/rest/v1/", "");
    const rows = db[table];
    if (!rows) throw new Error(`unexpected ${url}`);
    const params = url.searchParams;
    const hit = rows.filter((row) => matches(table, row, params));
    const order = params.get("order");
    if (order?.startsWith("start_time_min")) {
      const sign = order.startsWith("start_time_min.desc") ? -1 : 1;
      hit.sort(
        (a, b) =>
          sign * String(a.start_time_min).localeCompare(String(b.start_time_min)) ||
          String(a.id).localeCompare(String(b.id)),
      );
    }
    const offset = Number(params.get("offset") ?? 0);
    const page = hit.slice(offset, offset + Math.min(maxRows, Number(params.get("limit") ?? Infinity)));
    return new Response(JSON.stringify(page), {
      status: 200,
      headers: { "Content-Range": omitTotal ? "0-0/*" : `*/${hit.length}` },
    });
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  delete process.env.SQUADQUEST_AXI_CONFIG_DIR;
  delete process.env.SQUADQUEST_AXI_ANON_KEY;
  delete process.env.SQUADQUEST_AXI_TIMEZONE;
  delete process.env.SQUADQUEST_AXI_TOKEN;
  for (const dir of scratch.splice(0)) rmSync(dir, { recursive: true, force: true });
  resetAnonKeyCache();
});

const discover = (...args: string[]) => eventsCommand(["discover", ...args]);
const shown = (out: string) =>
  [...out.matchAll(/^ {2}"?3{8}-0000-4000-8000-0*(\d+)/gm)].map((m) => Number(m[1]));

async function failure(promise: Promise<unknown>): Promise<AxiError> {
  try {
    await promise;
  } catch (error) {
    return error as AxiError;
  }
  throw new Error("expected a failure");
}

describe("events discover", () => {
  it("lists a public event you have nothing to do with, every column filled", async () => {
    db.instances = [event(1)];
    db.instance_members = [
      rsvp(1, 1, STRANGER, "yes"),
      rsvp(2, 1, FRIEND, "omw"),
      rsvp(3, 1, id(1, 9), "maybe"),
      rsvp(4, 1, id(1, 8), "no"),
    ];
    const out = await discover();
    expect(out).toContain(
      "events[1]{id,title,when,ends,place,topic,subscribed,host,visibility,going,maybe,you}:",
    );
    const row = out.split("\n").find((l) => l.includes("Sample Event 1"))!;
    for (const cell of ["Sun, Oct 11 6:00 PM-6:45 PM EDT", "9:00 PM EDT", "Example Pier", "boat.kayak"]) {
      expect(row).toContain(cell);
    }
    expect(row).toMatch(/boat\.kayak,no,Ada,public,2,1,none$/);
    expect(out).toContain("count: 1 of 1");
    expect(out).toContain("2026");
  });

  it("marks friends events, and names a friend host in full", async () => {
    db.instances = [event(1, { visibility: "friends", created_by: FRIEND, topic: CONCERT })];
    expect(await discover()).toMatch(/music\.concert,yes,Grace Hopper,friends,0,0,none/);
  });

  it("filters by visibility", async () => {
    db.instances = [event(1), event(2, { visibility: "friends" })];
    expect(shown(await discover())).toEqual([1, 2]);
    expect(shown(await discover("--visibility", "public"))).toEqual([1]);
    expect(shown(await discover("--visibility", "friends"))).toEqual([2]);
  });

  it("never lists private, canceled or draft events", async () => {
    db.instances = [
      event(1, { visibility: "private" }),
      event(2, { status: "canceled" }),
      event(3, { status: "draft", created_by: ME }),
    ];
    const out = await discover();
    expect(out).toContain("count: 0 of 0");
    expect(out).toContain("no public or friends events match in this window");
  });

  it("filters on your own status", async () => {
    db.instances = [1, 2, 3, 4, 5].map((n) => event(n)).concat(event(6, { created_by: ME }));
    db.instance_members = [
      rsvp(1, 2, ME, "invited"),
      rsvp(2, 3, ME, "yes"),
      rsvp(3, 4, ME, "maybe"),
      rsvp(4, 5, ME, "no"),
      // someone else's answer is not yours
      rsvp(5, 1, FRIEND, "yes"),
    ];
    expect(shown(await discover("--not-responded"))).toEqual([1, 2]);
    expect(shown(await discover("--uninvited"))).toEqual([1]);
    expect(await discover()).toMatch(/Sample Event 6.*,hosting$/m);
  });

  it("finds events on topics you do not follow", async () => {
    db.instances = [event(1), event(2, { topic: CONCERT })];
    expect(shown(await discover("--unsubscribed-topics"))).toEqual([1]);
  });

  it("filters by topic, and refuses an unknown one with near-matches", async () => {
    db.instances = [event(1), event(2, { topic: CONCERT })];
    expect(shown(await discover("--topic", "music.concert"))).toEqual([2]);
    const error = await failure(discover("--topic", "music.concrt"));
    expect(error.code).toBe("NO_MATCH");
    expect(formatError(error)).toMatchObject({ exitCode: 2 });
    expect(formatError(error).output).toContain("music.concert");
  });

  it("keeps what is under way, drops what is over, and honours the window", async () => {
    const at = (start: string, max: string, end: string | null) => ({
      start_time_min: start,
      start_time_max: max,
      end_time: end,
    });
    db.instances = [
      event(1, at("2026-10-10T12:00:00Z", "2026-10-10T13:00:00Z", "2026-10-10T20:00:00Z")), // on now
      event(2, at("2026-10-10T12:00:00Z", "2026-10-10T18:00:00Z", "2026-10-10T15:00:00Z")), // ended early
      event(3, at("2026-10-10T12:00:00Z", "2026-10-10T13:00:00Z", null)), // over, no end time
      event(4, at("2026-10-13T03:30:00Z", "2026-10-13T03:30:00Z", null)), // Oct 12, 11:30 PM EDT
      event(5, at("2026-10-13T04:00:00Z", "2026-10-13T04:00:00Z", null)), // Oct 13, midnight EDT
    ];
    expect(shown(await discover())).toEqual([1, 4, 5]);
    // A bare --to covers that whole local day and nothing after it.
    expect(shown(await discover("--to", "2026-10-12"))).toEqual([1, 4]);
    expect(shown(await discover("--from", "2026-10-13"))).toEqual([5]);
  });

  it("dates an end that falls on another day, and leaves a missing end empty", async () => {
    db.instances = [event(1, { end_time: "2026-10-12T06:00:00+00:00" }), event(2, { end_time: null })];
    const out = await discover();
    expect(out).toContain("Mon, Oct 12 2:00 AM EDT");
    expect(out).toMatch(/Sample Event 2,"[^"]+","",Example Pier/);
  });

  it("says when more exist, with a command that keeps the filters", async () => {
    db.instances = Array.from({ length: 7 }, (_, i) => event(i + 1));
    const out = await discover("--limit", "3", "--uninvited", "--topic", "boat.kayak");
    expect(shown(out)).toEqual([1, 2, 3]);
    expect(out).toContain("count: 3 of 7");
    expect(out).toContain(
      "Run `squadquest-axi events discover --topic boat.kayak --uninvited --limit 0` to see all 7",
    );
    expect(shown(await discover("--limit", "0"))).toHaveLength(7);
  });

  it("reads past a server that caps its rows", async () => {
    maxRows = 4;
    db.instances = Array.from({ length: 11 }, (_, i) => event(i + 1));
    db.instance_members = Array.from({ length: 9 }, (_, i) => rsvp(i, 1, id(1, i + 10), "yes"));
    const out = await discover();
    expect(shown(out)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
    expect(out).toMatch(/Sample Event 1,.*,9,0,none/);
  });

  it("fails rather than guess when the server gives no total", async () => {
    omitTotal = true;
    db.instances = [event(1)];
    expect((await failure(discover())).code).toBe("UNEXPECTED_RESPONSE");
  });

  it("fails without a stored identity instead of reporting `none`", async () => {
    process.env.SQUADQUEST_AXI_TOKEN = "t";
    db.instances = [event(1)];
    expect((await failure(discover())).code).toBe("NO_SELF");
  });

  it.each([
    [["--visibility", "private"], "VALIDATION_ERROR"],
    [["--limit", "lots"], "VALIDATION_ERROR"],
    [["--to", "2026-10-01"], "VALIDATION_ERROR"],
    [["--from", "tomorrow"], "USAGE"],
    [["--hosting"], "UNKNOWN_FLAG"],
  ])("refuses %j before any request", async (args, code) => {
    expect((await failure(discover(...args))).code).toBe(code);
    expect(requests).toHaveLength(0);
  });
});

describe("topics --mine", () => {
  it("lists only the topics you follow", async () => {
    db.topic_members!.push({ topic: KAYAK, member: FRIEND });
    const out = await topicsCommand(["--mine"]);
    expect(out).toContain("count: 1 of 2");
    expect(out).toContain("music.concert");
    expect(out).not.toContain("boat.kayak");
  });

  it("states it when you follow none", async () => {
    db.topic_members = [];
    expect(await topicsCommand(["--mine"])).toContain("you are not subscribed to any topics");
  });

  it("says when --limit cut the list", async () => {
    const out = await topicsCommand(["--limit", "1"]);
    expect(out).toContain("count: 1 of 2");
    expect(out).toContain("topics --limit 0` to see all 2");
  });
});

describe("events list with a long history", () => {
  it("lists 450 past events in batches, with right counts", async () => {
    db.instances = Array.from({ length: 450 }, (_, i) =>
      event(i + 1, {
        start_time_min: new Date(Date.UTC(2026, 0, 1, i)).toISOString(),
        start_time_max: new Date(Date.UTC(2026, 0, 1, i)).toISOString(),
      }),
    );
    db.instance_members = db.instances.flatMap((_, i) => [
      rsvp(2 * i, i + 1, ME, "yes"),
      rsvp(2 * i + 1, i + 1, FRIEND, "omw"),
    ]);
    const out = await eventsCommand(["list", "--past", "--limit", "0"]);
    expect(out).toContain("count: 450 of 450");
    expect(out.match(/,yes,2$/gm)).toHaveLength(450);
    expect(Math.max(...requests.map((r) => r.url.length))).toBeLessThan(8000);
  });
});

describe("home invitations", () => {
  it("counts every invitation, not just those among the rows shown", async () => {
    const day = (n: number) => `2026-10-${n + 10}T22:00:00+00:00`;
    db.instances = Array.from({ length: 9 }, (_, i) =>
      event(i + 1, { start_time_min: day(i + 1), start_time_max: day(i + 1) }),
    ).concat(
      event(10, { status: "canceled" }),
      event(11, { start_time_min: "2026-10-01T22:00:00Z", start_time_max: "2026-10-01T22:00:00Z" }),
    );
    const invited = new Set([2, 7, 8, 9, 10, 11]);
    db.instance_members = db.instances.map((_, i) =>
      rsvp(i, i + 1, ME, invited.has(i + 1) ? "invited" : "yes"),
    );
    const out = await homeCommand([]);
    expect(out).toContain("upcoming[5]");
    // 2 is in view; 7, 8 and 9 are not. Canceled and past ones need no answer.
    expect(out).toContain("4 awaiting your RSVP");
    expect(out).toContain("events --limit 0` to see every event you're invited to");
  });
});

it("every read here sends only GET", async () => {
  db.instances = [event(1)];
  await discover();
  await topicsCommand(["--mine"]);
  await homeCommand([]);
  expect(requests.length).toBeGreaterThan(5);
  expect(new Set(requests.map((r) => r.method))).toEqual(new Set(["GET"]));
});
