export const DESCRIPTION =
  "See what your friends are up to, post events, and rally a squad — SquadQuest from the terminal";

export interface CommandDoc {
  usage: string;
  summary: string;
  flags?: string[];
  examples?: string[];
}

export interface CommandGroup {
  group: string;
  commands: CommandDoc[];
}

/**
 * The one place the v1 command surface is described. The home view's help
 * lines, every `--help` block, and the generated SKILL.md all derive from
 * this, so documentation cannot drift from the implementation.
 *
 * `--timezone <iana>` is accepted on every command (it resolves wall-clock
 * input and output) and deliberately not repeated in each flags block.
 */
export const COMMAND_GROUPS: CommandGroup[] = [
  {
    group: "Events",
    commands: [
      {
        usage: "events [list|discover|view|create|edit|draft|cancel|uncancel] [<id>] [flags]",
        summary:
          "Your events and guest lists, and events open to you — post, edit in place, or cancel to tell guests it's off",
        flags: [
          "--past             events that already happened (list)",
          "--hosting          only events you host (list)",
          "--topic <name>     filter by topic (list, discover) / set it (create, REQUIRED; edit)",
          "--limit <n>        max rows (list; default 20. discover; default 50); 0 = no cap",
          "--from <when>      not over by then (discover; default now)",
          "--to <when>        starts before then; a bare date covers that day (discover)",
          "--not-responded    only where you are invited or have no status (discover)",
          "--uninvited        only where you have no status at all (discover)",
          "--unsubscribed-topics  only topics you don't follow, so you were never notified (discover)",
          "--full             show complete notes (view)",
          "--gpx-out[=path]   also write the route to a GPX file (view); bare = temp dir",
          "--title <text>     required — the event title (create; optional on edit)",
          "--start <when>     when people can start showing up (create, required; edit)",
          "--start-max <when> latest people should show up (create/edit; default = --start)",
          "--end <when>       when the event wraps up — NOT the arrival window (create/edit)",
          "--location <text>  required — the human-readable place (create; edit)",
          "--rally-point <lat,lon>  map pin, latitude first (create/edit)",
          "--visibility <v>   private | friends | public (create; default friends; edit); public | friends (discover; default both)",
          "--link <url>       an external link (create/edit)",
          "--notes <text>     freeform body (create/edit)",
          "--banner <path|url>  banner image, re-hosted by SquadQuest (create/edit)",
          "--trail <file.gpx>   route from a GPX track (create/edit)",
          "--clear-trail        remove the route (edit)",
          "--url <url>        draft an event from a web page (draft)",
          "--flyer <path>     draft an event from a photo of a flyer (draft)",
        ],
        examples: [
          "squadquest-axi events",
          "squadquest-axi events discover",
          "squadquest-axi events discover --visibility public --not-responded --to 2026-10-31",
          "squadquest-axi events discover --unsubscribed-topics",
          "squadquest-axi events view <id>",
          "squadquest-axi events view <id> --gpx-out",
          "squadquest-axi events view <id> --gpx-out=./route.gpx",
          'squadquest-axi events create --title "Wednesday ride" --start 2026-10-21T19:00 --location "Lloyd Hall" --topic bike.group-ride',
          "squadquest-axi events draft --url <url>",
          'squadquest-axi events edit <id> --notes "..." --start-max 2026-10-21T20:00',
          "squadquest-axi events cancel <id>     # tells guests it is OFF",
          "squadquest-axi events uncancel <id>",
        ],
      },
      {
        usage: 'invite "<name|id>" ["<name|id>" ...] --event <id>',
        summary: "Invite friends to an event — resolves names, notifies everyone at once",
        flags: ["--event <id>   required — the event to invite to"],
        examples: [
          'squadquest-axi invite "Dana" --event <id>',
          'squadquest-axi invite "Dana" "Sam T" --event <id>',
        ],
      },
      {
        usage: 'chat [list|post] ["<message>"] --event <id> [--pin]',
        summary: "Read an event's chat, or post to it — a post notifies everyone going",
        flags: [
          "--event <id>   required — which event's chat",
          "--limit <n>    max messages (list; default 20)",
          "--pin          post as the standing announcement (host only)",
        ],
        examples: [
          "squadquest-axi chat --event <id>",
          'squadquest-axi chat post "running 15 late" --event <id>',
          'squadquest-axi chat post "Doors at 6, we are in the back room" --event <id> --pin',
        ],
      },
      {
        usage: "rsvp <yes|maybe|no|omw|none> --event <id> [--note <text>]",
        summary: "Set your own status — omw starts sharing your location with the event",
        flags: [
          "--event <id>   required — the event to respond to",
          "--note <text>  a note alongside your RSVP",
        ],
        examples: [
          "squadquest-axi rsvp yes --event <id>",
          "squadquest-axi rsvp omw --event <id>",
        ],
      },
    ],
  },
  {
    group: "People and topics",
    commands: [
      {
        usage: "guests [list|add|links|remove|open-link] [<guest>] [flags]",
        summary:
          "Guests who have not registered: add them to your events, hand out private RSVP links, see answers, notes and plus-ones",
        flags: [
          "--event <id>         filter (list, links) / target (add, remove: repeatable; open-link)",
          "--name <text>        required — the guest's name (add)",
          "--phone <e164>       the guest's phone, e.g. +15555550100 (add)",
          "--base-url <url>     required — the RSVP page's address (links, open-link)",
          "--json-out[=path]    also write {rows:[{id,name,phone,link}]} to a file (links)",
          "--discard-answer     remove from an event even if they answered (remove --event)",
          '--confirm "<name>"   delete the guest and their link entirely (remove)',
          "--confirm            make an open link on a non-public event (open-link)",
          "--close              close the event's open link (open-link)",
        ],
        examples: [
          "squadquest-axi guests",
          "squadquest-axi guests --event <id>",
          'squadquest-axi guests add --event <id> --event <id2> --name "Sam Example" --phone +15555550100',
          "squadquest-axi guests links --base-url https://example.com/party/",
          "squadquest-axi guests links --base-url https://example.com/party/ --json-out",
          "squadquest-axi guests remove <guest-id> --event <id>",
          'squadquest-axi guests remove <guest-id> --confirm "Sam Example"',
          "squadquest-axi guests open-link --event <id> --base-url https://example.com/party/",
          "squadquest-axi guests open-link --event <id> --close",
        ],
      },
      {
        usage: "friends [list|request|accept|decline] [<id>] [flags]",
        summary: "Your friend graph — who you can invite, and pending requests",
        flags: [
          "--search <text>      narrow by name (list)",
          "--pending            incoming and outgoing requests instead (list)",
          "--limit <n>          max rows (list; default 100)",
          "--phone <e164>       required — who to reach (request)",
          "--first-name <text>  used only when texting a non-member (request)",
          "--last-name <text>   used only when texting a non-member (request)",
        ],
        examples: [
          "squadquest-axi friends",
          "squadquest-axi friends --search dana",
          "squadquest-axi friends --pending",
          "squadquest-axi friends request --phone +12155550123",
        ],
      },
      {
        usage: "topics [list|create] [<name>] [flags]",
        summary: "The shared tag vocabulary that drives notification matching",
        flags: [
          "--mine           only the topics you are subscribed to (list)",
          "--search <text>  narrow by name (list)",
          "--limit <n>      max rows (list; default 200); 0 = no cap",
          "--force          create despite a near-miss warning (create)",
        ],
        examples: [
          "squadquest-axi topics",
          "squadquest-axi topics --search bike",
          "squadquest-axi topics --mine",
          "squadquest-axi topics create sports.hockey",
        ],
      },
    ],
  },
  {
    group: "Account",
    commands: [
      {
        usage: "auth [login|verify|status|logout] [<code>] [flags]",
        summary: "Sign in by phone — login sends a code, verify completes it",
        flags: ["--phone <number>  required — your phone number (login)"],
        examples: [
          "squadquest-axi auth login --phone +12155550123",
          "squadquest-axi auth verify 123456",
          "squadquest-axi auth status",
        ],
      },
      {
        usage: "doctor",
        summary: "Check credentials, permissions, connectivity, and which API key works",
        examples: ["squadquest-axi doctor"],
      },
      {
        usage: "setup [--agent <name>] [--scope <s>] [--status] [--uninstall]",
        summary: "Show your upcoming events at the start of every agent session",
        flags: [
          "--agent <name>   claude-code | codex | opencode (default: all detected)",
          "--scope <scope>  project | global (default: global)",
          "--status         report what's installed",
          "--uninstall      remove hooks this tool installed",
        ],
        examples: ["squadquest-axi setup", "squadquest-axi setup --status"],
      },
    ],
  },
];

function commandDoc(name: string): CommandDoc | undefined {
  for (const group of COMMAND_GROUPS) {
    for (const doc of group.commands) {
      const first = doc.usage.split(" ")[0];
      if (first === name) return doc;
    }
  }
  return undefined;
}

/** Render the `--help` block for a single top-level command. */
export function renderCommandHelp(name: string): string | null {
  const doc = commandDoc(name);
  if (!doc) return null;

  const lines = [`usage: squadquest-axi ${doc.usage}`, "", doc.summary];

  if (doc.flags?.length) {
    lines.push("", "flags:");
    for (const flag of doc.flags) lines.push(`  ${flag}`);
  }

  if (doc.examples?.length) {
    lines.push("", "examples:");
    for (const example of doc.examples) lines.push(`  ${example}`);
  }

  if (name === "events") {
    lines.push(
      "",
      "edit vs cancel: `edit` fixes a record for an event that IS still happening.",
      "`cancel` is a message to your guests that it is NOT. Use edit for mistakes.",
    );
  }

  if (name === "guests") {
    lines.push(
      "",
      "Nothing here sends a message: `links` prints each guest's private link for you to send.",
      "A link is that guest's credential. Friends who have the app are `invite`'s job.",
    );
  }

  lines.push("", "`--timezone <iana>` sets the zone for times in and out on any command.");

  // The SDK writes this string verbatim, so the trailing newline is ours.
  return `${lines.join("\n")}\n`;
}

/** Render the top-level help listing every command by group. */
export function renderTopLevelHelp(): string {
  const lines = [
    `squadquest-axi — ${DESCRIPTION}`,
    "",
    "usage: squadquest-axi <command> [args] [flags]",
  ];

  for (const group of COMMAND_GROUPS) {
    lines.push("", `${group.group}:`);
    const width = Math.max(...group.commands.map((c) => c.usage.length));
    for (const doc of group.commands) {
      lines.push(`  ${doc.usage.padEnd(width)}  ${doc.summary}`);
    }
  }

  lines.push(
    "",
    "`--timezone <iana>` on any command sets the zone for times in and out.",
    "Run `squadquest-axi <command> --help` for usage on any command.",
    "Run `squadquest-axi` with no arguments to see what's coming up.",
  );

  return lines.join("\n");
}
