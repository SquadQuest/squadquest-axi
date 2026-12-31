import { AxiError } from "axi-sdk-js";

export interface FlagSpec {
  /**
   * How many positional arguments this command accepts. Anything beyond it is
   * rejected.
   *
   * Without this, `events create <id> --title x` silently DROPPED the id and
   * created a duplicate event while reporting success — the agent believed it
   * had edited in place. AXI §6: a dropped argument is worse than an error,
   * because the caller proceeds confidently on a wrong result.
   *
   * `undefined` means unlimited (e.g. `invite`, which takes a list of people).
   */
  positionals?: number;
  /** Flags that take a value, e.g. `--limit 10`. */
  value?: string[];
  /** Flags that are standalone switches, e.g. `--available`. */
  boolean?: string[];
  /** Repeatable value flags — every occurrence accumulates into a `string[]`. */
  multi?: string[];
  /**
   * Flags whose value is optional: bare is `true`, `--flag=path` is the string.
   *
   * Only the `=` form supplies a value — a following bare word is a
   * positional, not the value, so `--gpx-out ride.gpx` would be a usage error
   * rather than a silent surprise (the side-channel export convention).
   */
  optionalValue?: string[];
  /** Renamed or removed flags mapped to a targeted hint. */
  deprecated?: Record<string, string>;
}

export interface Parsed {
  positional: string[];
  flags: Record<string, string | true>;
  /** Values collected from `multi`-declared flags, in the order given. */
  multi: Record<string, string[]>;
}

/** `--help` is universal and never reported as unknown (AXI §6). */
const ALWAYS_ALLOWED = new Set(["--help", "-h"]);

/**
 * A negative number is a value, not a flag.
 *
 * Without this, `--rally-point -75.172,39.9012` is rejected as "requires a
 * value" — which breaks every longitude in the Western hemisphere, and every
 * latitude south of the equator.
 */
function isValueLike(arg: string | undefined): boolean {
  if (arg === undefined) return false;
  if (!arg.startsWith("-")) return true;
  return /^-[.\d]/.test(arg);
}

/**
 * Value flags accepted on every command without per-command declaration.
 * `--timezone` resolves wall-clock input and output
 * (specs/behaviors/time-and-place.md) and, like `--help`, is never reported
 * as unknown.
 */
const GLOBAL_VALUE_FLAGS = new Set(["--timezone"]);

/**
 * Parse argv for one command, rejecting anything not declared.
 *
 * A silently-dropped flag is worse than an error: the agent gets output it
 * believes is filtered and proceeds on wrong data. So an unrecognized flag
 * fails with exit code 2 and lists the valid flags inline, which collapses
 * the agent's correction from two turns into one.
 */
export function parseFlags(command: string, argv: string[], spec: FlagSpec): Parsed {
  const valueFlags = new Set(spec.value ?? []);
  const optionalValueFlags = new Set(spec.optionalValue ?? []);
  const boolFlags = new Set(spec.boolean ?? []);
  const multiFlags = new Set(spec.multi ?? []);
  const deprecated = spec.deprecated ?? {};
  const known = [...valueFlags, ...boolFlags, ...multiFlags, ...optionalValueFlags].sort();

  const positional: string[] = [];
  const flags: Record<string, string | true> = {};
  const multi: Record<string, string[]> = {};

  const unknown = (name: string): never => {
    const hint = deprecated[name];
    throw new AxiError(
      `unknown flag ${name} for \`${command}\``,
      "UNKNOWN_FLAG",
      hint
        ? [hint]
        : [
            known.length > 0
              ? `valid flags for \`${command}\`: ${known.join(", ")} (--help and --timezone always allowed)`
              : `\`${command}\` takes no flags (--help and --timezone always allowed)`,
          ],
    );
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;

    if (arg === "--") {
      positional.push(...argv.slice(i + 1));
      break;
    }

    if (!arg.startsWith("-") || arg === "-") {
      positional.push(arg);
      continue;
    }

    if (ALWAYS_ALLOWED.has(arg)) {
      flags["--help"] = true;
      continue;
    }

    // Support both `--limit=10` and `--limit 10`.
    const eq = arg.indexOf("=");
    const name = eq === -1 ? arg : arg.slice(0, eq);
    const inlineValue = eq === -1 ? undefined : arg.slice(eq + 1);

    if (optionalValueFlags.has(name)) {
      flags[name] = inlineValue !== undefined ? inlineValue : true;
      continue;
    }

    if (boolFlags.has(name)) {
      if (inlineValue !== undefined) {
        throw new AxiError(`${name} is a switch and takes no value`, "USAGE", [
          `Run \`squadquest-axi ${command} ${name}\` without a value`,
        ]);
      }
      flags[name] = true;
      continue;
    }

    if (valueFlags.has(name) || GLOBAL_VALUE_FLAGS.has(name)) {
      if (inlineValue !== undefined) {
        flags[name] = inlineValue;
        continue;
      }
      const next = argv[i + 1];
      if (!isValueLike(next)) {
        throw new AxiError(`${name} requires a value`, "USAGE", [
          `Run \`squadquest-axi ${command} ${name} <value>\``,
        ]);
      }
      flags[name] = next!;
      i++;
      continue;
    }

    if (multiFlags.has(name)) {
      let value: string;
      if (inlineValue !== undefined) {
        value = inlineValue;
      } else {
        const next = argv[i + 1];
        if (!isValueLike(next)) {
          throw new AxiError(`${name} requires a value`, "USAGE", [
            `Run \`squadquest-axi ${command} ${name} <value>\``,
          ]);
        }
        value = next!;
        i++;
      }
      (multi[name] ??= []).push(value);
      continue;
    }

    unknown(name);
  }

  const allowed = spec.positionals;
  if (allowed !== undefined && positional.length > allowed) {
    throw new AxiError(
      allowed === 0
        ? `\`${command}\` takes no positional arguments, but got "${positional[0]}"`
        : `\`${command}\` takes ${allowed} positional argument${allowed === 1 ? "" : "s"}, but got ${positional.length}`,
      "USAGE",
      [
        allowed === 0
          ? `Everything for \`${command}\` is passed as a flag — run \`squadquest-axi ${command} --help\``
          : `Run \`squadquest-axi ${command} --help\` for the expected form`,
      ],
    );
  }

  return { positional, flags, multi };
}

/** Read a value flag as a string, or fall back to a default. */
export function str(parsed: Parsed, name: string, fallback: string): string;
export function str(parsed: Parsed, name: string): string | undefined;
export function str(parsed: Parsed, name: string, fallback?: string): string | undefined {
  const raw = parsed.flags[name];
  return typeof raw === "string" ? raw : fallback;
}

/** Read `--limit`: a whole number, where 0 means no cap. */
export function limitOf(parsed: Parsed, fallback: number): number {
  const raw = str(parsed, "--limit");
  if (raw === undefined) return fallback;
  if (!/^\d+$/.test(raw)) {
    throw new AxiError(`--limit must be a whole number, not "${raw}"`, "VALIDATION_ERROR", [
      "Pass --limit 50, or --limit 0 for no cap",
    ]);
  }
  return Number(raw) === 0 ? Infinity : Number(raw);
}

/** True when a boolean (or value, if simply present) flag was supplied. */
export function bool(parsed: Parsed, name: string): boolean {
  return parsed.flags[name] !== undefined;
}

/** Read all values collected for a `multi`-declared flag (empty array if absent). */
export function multiStr(parsed: Parsed, name: string): string[] {
  return parsed.multi[name] ?? [];
}

/** Require the Nth positional argument, or fail with usage. */
export function requirePositional(parsed: Parsed, index: number, label: string, usage: string): string {
  const value = parsed.positional[index];
  if (value === undefined || value.length === 0) {
    throw new AxiError(`${label} is required`, "USAGE", [usage]);
  }
  return value;
}

/**
 * Resolve a command's subcommand (`auth login`, `rooms slots`, ...) and parse
 * the remaining argv against that subcommand's declared flag set. When the
 * first token is missing or looks like a flag, `defaultSub` (if given) is
 * used and the full argv is treated as the subcommand's own args — this is
 * what makes `squadquest-axi rooms` equivalent to `squadquest-axi rooms list`.
 */
export function parseSubcommand(
  command: string,
  args: string[],
  specs: Record<string, FlagSpec>,
  defaultSub?: string,
): { sub: string; parsed: Parsed } {
  const first = args[0];
  const usesDefault = first === undefined || first.startsWith("-");
  const sub = usesDefault ? defaultSub : first;

  if (sub === undefined || !(sub in specs)) {
    throw new AxiError(
      sub === undefined
        ? `\`${command}\` requires a subcommand`
        : `unknown ${command} subcommand "${sub}"`,
      "VALIDATION_ERROR",
      [`valid subcommands: ${Object.keys(specs).join(", ")}`],
    );
  }

  const rest = usesDefault ? args : args.slice(1);
  const parsed = parseFlags(`${command} ${sub}`, rest, specs[sub]!);
  return { sub, parsed };
}

// ── Declared per-command flag sets ──────────────────────────────────
// One entry per command/subcommand pair. Keeping them all here (rather than
// scattered across command files) is what makes "unknown flag" rejection
// consistent — see specs/commands/*.md for the flags each surface declares.
// `--timezone` is global and never declared per-command.

export const AUTH_FLAGS: Record<string, FlagSpec> = {
  login: { value: ["--phone"], positionals: 0 },
  verify: { positionals: 1 },
  status: { positionals: 0 },
  logout: { positionals: 0 },
};

export const DOCTOR_FLAGS: FlagSpec = { positionals: 0 };

export const HOME_FLAGS: FlagSpec = { value: ["--limit"], positionals: 0 };

export const SETUP_FLAGS: FlagSpec = {
  value: ["--agent", "--scope"],
  boolean: ["--status", "--uninstall"],
  positionals: 0,
};

export const EVENTS_FLAGS: Record<string, FlagSpec> = {
  list: { value: ["--limit", "--topic"], boolean: ["--past", "--hosting"], positionals: 0 },
  discover: {
    value: ["--visibility", "--from", "--to", "--topic", "--limit"],
    boolean: ["--not-responded", "--uninvited", "--unsubscribed-topics"],
    positionals: 0,
  },
  view: { boolean: ["--full"], optionalValue: ["--gpx-out"], positionals: 1 },
  edit: {
    value: [
      "--title",
      "--start",
      "--start-max",
      "--end",
      "--location",
      "--rally-point",
      "--topic",
      "--visibility",
      "--link",
      "--notes",
      "--banner",
      "--trail",
    ],
    boolean: ["--clear-trail"],
    positionals: 1,
  },
  create: {
    positionals: 0,
    value: [
      "--title",
      "--start",
      "--start-max",
      "--end",
      "--location",
      "--rally-point",
      "--topic",
      "--visibility",
      "--link",
      "--notes",
      "--banner",
      "--trail",
    ],
  },
  draft: { value: ["--url", "--flyer"], positionals: 0 },
  cancel: { positionals: 1 },
  uncancel: { positionals: 1 },
};

// invite takes a variable-length list of people, so no arity cap.
export const INVITE_FLAGS: FlagSpec = { value: ["--event"] };

export const RSVP_FLAGS: FlagSpec = { value: ["--event", "--note"], positionals: 1 };

export const FRIENDS_FLAGS: Record<string, FlagSpec> = {
  list: { value: ["--search", "--limit"], boolean: ["--pending"], positionals: 0 },
  request: { value: ["--phone", "--first-name", "--last-name"], positionals: 0 },
  accept: { positionals: 1 },
  decline: { positionals: 1 },
};

export const CHAT_FLAGS: Record<string, FlagSpec> = {
  list: { value: ["--event", "--limit"], positionals: 0 },
  post: { value: ["--event"], boolean: ["--pin"], positionals: 1 },
};

export const TOPICS_FLAGS: Record<string, FlagSpec> = {
  list: { value: ["--search", "--limit"], boolean: ["--mine"], positionals: 0 },
  create: { boolean: ["--force"], positionals: 1 },
};

// Guests take repeatable --event on add/remove; `links` is the one command
// with a machine-readable export (specs/commands/guests.md).
const JSON_HINT = "There is no --json on stdout; pass --json-out[=path] to write the full result to a file";

export const GUESTS_FLAGS: Record<string, FlagSpec> = {
  list: { value: ["--event"], positionals: 0, deprecated: { "--json": JSON_HINT } },
  add: { value: ["--name", "--phone"], multi: ["--event"], positionals: 0 },
  links: {
    value: ["--base-url", "--event"],
    optionalValue: ["--json-out"],
    // no arity cap here: the command refuses positionals itself, so that
    // `--json-out path` (space form) gets a hint naming `--json-out=path`
    deprecated: { "--json": JSON_HINT },
  },
  remove: {
    value: ["--confirm"],
    multi: ["--event"],
    boolean: ["--discard-answer"],
    positionals: 1,
  },
  "open-link": {
    value: ["--event", "--base-url"],
    boolean: ["--close", "--confirm"],
    positionals: 0,
  },
};
