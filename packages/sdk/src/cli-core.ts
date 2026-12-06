import { MadeGlow, SANDBOX_BASE_URL, type FetchLike } from './client.js';
import { isMadeGlowError } from './errors.js';
import { formatDuration, formatPrice } from './format.js';
import type {
  AvailabilityResult,
  GetProResult,
  HealthResult,
  ProCard,
  SearchProsResult,
  StartBookingResult,
} from './types.js';
import { VERSION } from './version.js';

export const EXIT_OK = 0;
export const EXIT_ERROR = 1;
export const EXIT_USAGE = 2;

export class UsageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UsageError';
  }
}

export type Command = 'search' | 'pro' | 'availability' | 'book' | 'health' | 'help';

export interface ParsedArgs {
  command: Command | undefined;
  positionals: string[];
  json: boolean;
  sandbox: boolean;
  help: boolean;
  version: boolean;
  baseUrl?: string;
  location?: string;
  max?: number;
  service?: string;
}

const COMMANDS: readonly Command[] = ['search', 'pro', 'availability', 'book', 'health', 'help'];

/** Flags that take a value, and the commands that accept them. */
const VALUE_FLAGS: Record<string, readonly Command[] | 'global'> = {
  location: ['search'],
  max: ['search'],
  service: ['book'],
  'base-url': 'global',
};
const BOOLEAN_FLAGS = new Set(['json', 'sandbox', 'help', 'version']);
const SHORT_FLAGS: Record<string, string> = { h: 'help', v: 'version' };

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export const HELP_TEXT = `madeglow ${VERSION} - find independent beauty pros in Florida from the terminal.

Usage:
  madeglow search <query...> [--location <place>] [--max <1-10>] [--json]
  madeglow pro <proId> [--json]
  madeglow availability <proId> <YYYY-MM-DD> [--json]
  madeglow book <proId> [--service <serviceId>] [--json]
  madeglow health [--json]

Global options:
  --sandbox          Use https://api-staging.madeglow.com (staging data, Stripe test mode)
  --base-url <url>   Use another API origin (e.g. a local worker)
  --json             Print the server's exact JSON instead of formatted text
  -h, --help         Show this help
  -v, --version      Show the version

Read-only: nothing here books, charges or tips. "book" prints a link that opens
the Made Glow app, where the person signs in to confirm and pay.

Exit codes: 0 ok, 1 error, 2 usage.
Docs: https://madeglow.com/api-docs  -  MCP: https://api.madeglow.com/mcp/consumer
`;

export function parseArgs(argv: readonly string[]): ParsedArgs {
  const out: ParsedArgs = {
    command: undefined,
    positionals: [],
    json: false,
    sandbox: false,
    help: false,
    version: false,
  };
  const valueFlagsSeen: string[] = [];
  let endOfFlags = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i] as string;

    if (!endOfFlags && arg === '--') {
      endOfFlags = true;
      continue;
    }

    if (!endOfFlags && arg.startsWith('-') && arg !== '-') {
      let name: string;
      let inlineValue: string | undefined;
      if (arg.startsWith('--')) {
        const eq = arg.indexOf('=');
        name = eq === -1 ? arg.slice(2) : arg.slice(2, eq);
        inlineValue = eq === -1 ? undefined : arg.slice(eq + 1);
      } else {
        const short = arg.slice(1);
        const mapped = SHORT_FLAGS[short];
        if (!mapped) throw new UsageError(`Unknown option: ${arg}`);
        name = mapped;
      }

      if (BOOLEAN_FLAGS.has(name)) {
        if (inlineValue !== undefined) throw new UsageError(`--${name} does not take a value`);
        (out as unknown as Record<string, boolean>)[name] = true;
        continue;
      }

      if (name in VALUE_FLAGS) {
        let value = inlineValue;
        if (value === undefined) {
          const next = argv[i + 1];
          if (next === undefined || next.startsWith('--')) {
            throw new UsageError(`--${name} needs a value`);
          }
          value = next;
          i++;
        }
        if (value.trim() === '') throw new UsageError(`--${name} needs a non-empty value`);
        valueFlagsSeen.push(name);
        if (name === 'location') out.location = value;
        else if (name === 'service') out.service = value;
        else if (name === 'base-url') out.baseUrl = value;
        else if (name === 'max') {
          if (!/^\d+$/.test(value)) throw new UsageError('--max must be a whole number from 1 to 10');
          const n = parseInt(value, 10);
          if (n < 1 || n > 10) throw new UsageError('--max must be a whole number from 1 to 10');
          out.max = n;
        }
        continue;
      }

      throw new UsageError(`Unknown option: --${name}`);
    }

    if (out.command === undefined) {
      if (!(COMMANDS as readonly string[]).includes(arg)) {
        throw new UsageError(`Unknown command: ${arg}`);
      }
      out.command = arg as Command;
    } else {
      out.positionals.push(arg);
    }
  }

  if (out.help || out.version) return out;

  for (const name of valueFlagsSeen) {
    const allowed = VALUE_FLAGS[name];
    if (allowed !== 'global' && allowed && (!out.command || !allowed.includes(out.command))) {
      throw new UsageError(`--${name} is only valid with: ${allowed.join(', ')}`);
    }
  }
  if (out.sandbox && out.baseUrl) {
    throw new UsageError('Use either --sandbox or --base-url, not both');
  }

  switch (out.command) {
    case undefined:
    case 'help':
      break;
    case 'search':
      if (out.positionals.join(' ').trim() === '') throw new UsageError('search needs a query, e.g. madeglow search "gel manicure"');
      break;
    case 'pro':
      if (out.positionals.length !== 1) throw new UsageError('pro needs exactly one proId');
      break;
    case 'availability':
      if (out.positionals.length !== 2) throw new UsageError('availability needs a proId and a date (YYYY-MM-DD)');
      if (!DATE_RE.test(out.positionals[1] as string)) throw new UsageError('date must be YYYY-MM-DD');
      break;
    case 'book':
      if (out.positionals.length !== 1) throw new UsageError('book needs exactly one proId');
      break;
    case 'health':
      if (out.positionals.length !== 0) throw new UsageError('health takes no arguments');
      break;
  }
  return out;
}

// ─── Output formatting ─────────────────────────────────────────────────────

function place(city: unknown, state: unknown): string {
  const c = typeof city === 'string' && city ? city : '';
  const s = typeof state === 'string' && state ? state : '';
  return c && s ? `${c}, ${s}` : c || s;
}

function serviceLine(s: { id?: unknown; name?: unknown; category?: unknown; priceCents?: unknown; durationMinutes?: unknown }): string {
  const parts = [String(s.name ?? 'Unnamed service')];
  if (typeof s.category === 'string' && s.category) parts[0] += ` (${s.category})`;
  const detail = [formatPrice(s.priceCents), formatDuration(s.durationMinutes)].filter(Boolean).join(' · ');
  return `${parts[0]} - ${detail}  [service id: ${String(s.id ?? '?')}]`;
}

export function formatSearch(data: SearchProsResult, text: string): string {
  const lines: string[] = [];
  if (text.trim()) lines.push(text.trim(), '');
  if (data.supplyStatus) {
    lines.push(`Supply status: ${data.supplyStatus}`);
    if (typeof data.applyUrl === 'string') lines.push(`Pros can apply: ${data.applyUrl}`);
    if (typeof data.waitlistUrl === 'string') lines.push(`Get the app: ${data.waitlistUrl}`);
    lines.push('');
  }
  const pros: ProCard[] = Array.isArray(data.pros) ? data.pros : [];
  pros.forEach((p, i) => {
    const badges = [p.isVerified ? 'licence verified' : null, p.isPremium ? 'premium' : null, p.mobileServiceAvailable ? 'mobile service' : null]
      .filter(Boolean)
      .join(', ');
    const where = place(p.city, p.state);
    lines.push(`${i + 1}. ${p.name ?? 'Unnamed pro'}${where ? ` - ${where}` : ''}${badges ? `  [${badges}]` : ''}`);
    lines.push(`   pro id: ${p.id}`);
    if (p.reason) lines.push(`   Why: ${p.reason}`);
    for (const s of Array.isArray(p.services) ? p.services : []) lines.push(`   - ${serviceLine(s)}`);
    lines.push(`   Profile: ${p.profileUrl}`, '');
  });
  if (Array.isArray(data.suggestions) && data.suggestions.length > 0) {
    lines.push('Suggestions:', ...data.suggestions.map((s) => `  - ${s}`), '');
  }
  if (pros.length > 0) {
    lines.push('Prices are set by each pro. Use "madeglow pro <id>" for the full menu, "madeglow book <id>" for a booking link.');
  }
  return lines.join('\n').trimEnd() + '\n';
}

export function formatPro(p: GetProResult): string {
  const lines: string[] = [];
  const where = place(p.city, p.state);
  lines.push(`${p.displayName ?? 'Unnamed pro'}${p.businessName ? ` (${p.businessName})` : ''}${where ? ` - ${where}` : ''}`);
  lines.push(`pro id: ${p.id}`);
  lines.push(`Licence verified: ${p.isVerified ? 'yes' : 'no'}`);
  if (typeof p.backgroundChecked === 'boolean') lines.push(`Background check cleared: ${p.backgroundChecked ? 'yes' : 'no'}`);
  lines.push(`Mobile ("come to you") service: ${p.mobileServiceAvailable ? 'yes' : 'no'}`);
  if (typeof p.reviewCount === 'number') {
    lines.push(
      p.reviewCount > 0 && typeof p.avgRating === 'number'
        ? `Rating: ${p.avgRating} from ${p.reviewCount} review${p.reviewCount === 1 ? '' : 's'}`
        : 'Rating: no reviews yet'
    );
  }
  if (p.bio) lines.push('', p.bio);
  const services = Array.isArray(p.services) ? p.services : [];
  lines.push('', `Services (${services.length}):`);
  for (const s of services) {
    lines.push(`  - ${serviceLine(s)}`);
    if (s.description) lines.push(`      ${s.description}`);
  }
  lines.push('', `Profile / book: ${p.bookUrl ?? p.profileUrl}`);
  return lines.join('\n') + '\n';
}

export function formatAvailability(a: AvailabilityResult, text: string): string {
  const lines: string[] = [];
  if (text.trim()) lines.push(text.trim(), '');
  lines.push(`${a.date} (${a.weekday})${a.timezone ? ` - times in ${a.timezone}` : ''}`);
  if (a.open && Array.isArray(a.openWindows) && a.openWindows.length > 0) {
    for (const w of a.openWindows) lines.push(`  ${w.start}-${w.end}`);
  } else if (a.timeOff) {
    lines.push('  Time off on this date.');
  } else if (!a.hasPublishedHours) {
    lines.push('  No published weekly hours.');
  } else {
    lines.push('  Not a usual working day.');
  }
  lines.push('', 'This is the published schedule, not a live slot list. The Made Glow app confirms the exact time at checkout.');
  lines.push(`Book: ${a.bookUrl}`);
  return lines.join('\n') + '\n';
}

export function formatBooking(b: StartBookingResult, text: string): string {
  const lines: string[] = [];
  if (b.service) {
    lines.push(
      `Service: ${b.service.name} - ${[formatPrice(b.service.priceCents), formatDuration(b.service.durationMinutes)].filter(Boolean).join(' · ')}`
    );
  }
  lines.push(`Booking link: ${b.checkoutUrl}`);
  if (b.appLink) lines.push(`App link:     ${b.appLink}`);
  lines.push('');
  if (b.createsBooking === false && b.willCharge === false) {
    lines.push('Nothing has been booked and nothing has been charged.');
    lines.push('Open the link to sign in to the Made Glow app and finish booking and payment there.');
  } else if (text.trim()) {
    lines.push(text.trim());
  }
  return lines.join('\n') + '\n';
}

export function formatHealth(h: HealthResult, baseUrl: string): string {
  const lines: string[] = [];
  // health() only resolves on 2xx; the server answers 503 when a core dependency is down.
  const state = h.ok === false ? 'unhealthy' : 'healthy';
  const meta = [h.service, h.version ? `v${h.version}` : undefined].filter(Boolean).join(' ');
  lines.push(`${baseUrl}: ${state}${meta ? ` (${meta})` : ''}${h.timestamp ? ` at ${h.timestamp}` : ''}`);
  if (h.checks && typeof h.checks === 'object') {
    for (const [k, v] of Object.entries(h.checks)) lines.push(`  ${k}: ${String(v)}`);
  }
  return lines.join('\n') + '\n';
}

// ─── Runner ────────────────────────────────────────────────────────────────

export interface CliIO {
  stdout: (chunk: string) => void;
  stderr: (chunk: string) => void;
  /** Injected for tests; defaults to the global fetch. */
  fetch?: FetchLike;
}

function json(value: unknown): string {
  return JSON.stringify(value, null, 2) + '\n';
}

/** Run the CLI. Resolves with the process exit code; never calls process.exit. */
export async function run(argv: readonly string[], io: CliIO): Promise<number> {
  let args: ParsedArgs;
  try {
    args = parseArgs(argv);
  } catch (err) {
    if (err instanceof UsageError) {
      io.stderr(`madeglow: ${err.message}\nRun "madeglow --help" for usage.\n`);
      return EXIT_USAGE;
    }
    throw err;
  }

  if (args.version) {
    io.stdout(`${VERSION}\n`);
    return EXIT_OK;
  }
  if (args.help || args.command === 'help') {
    io.stdout(HELP_TEXT);
    return EXIT_OK;
  }
  if (args.command === undefined) {
    io.stderr(HELP_TEXT);
    return EXIT_USAGE;
  }

  let client: MadeGlow;
  try {
    client = new MadeGlow({
      ...(args.baseUrl ? { baseUrl: args.baseUrl } : args.sandbox ? { baseUrl: SANDBOX_BASE_URL } : {}),
      ...(io.fetch ? { fetch: io.fetch } : {}),
    });
  } catch (err) {
    io.stderr(`madeglow: ${err instanceof Error ? err.message : String(err)}\n`);
    return EXIT_USAGE;
  }

  try {
    switch (args.command) {
      case 'search': {
        const toolArgs: Record<string, unknown> = { query: args.positionals.join(' ').trim() };
        if (args.location) toolArgs.location = args.location;
        if (args.max !== undefined) toolArgs.maxResults = args.max;
        const res = await client.callTool<SearchProsResult>('search_pros', toolArgs);
        const data = res.structuredContent ?? { pros: [] };
        io.stdout(args.json ? json(res.structuredContent ?? null) : formatSearch(data, res.text));
        return EXIT_OK;
      }
      case 'pro': {
        const data = await client.getPro(args.positionals[0] as string);
        io.stdout(args.json ? json(data) : formatPro(data));
        return EXIT_OK;
      }
      case 'availability': {
        const res = await client.callTool<AvailabilityResult>('get_availability', {
          proId: args.positionals[0],
          date: args.positionals[1],
        });
        if (args.json) io.stdout(json(res.structuredContent ?? null));
        else if (res.structuredContent) io.stdout(formatAvailability(res.structuredContent, res.text));
        else io.stdout(`${res.text}\n`);
        return EXIT_OK;
      }
      case 'book': {
        const toolArgs: Record<string, unknown> = { proId: args.positionals[0] };
        if (args.service) toolArgs.serviceId = args.service;
        const res = await client.callTool<StartBookingResult>('start_booking', toolArgs);
        if (args.json) io.stdout(json(res.structuredContent ?? null));
        else if (res.structuredContent) io.stdout(formatBooking(res.structuredContent, res.text));
        else io.stdout(`${res.text}\n`);
        return EXIT_OK;
      }
      case 'health': {
        const data = await client.health();
        io.stdout(args.json ? json(data) : formatHealth(data, client.baseUrl));
        return EXIT_OK;
      }
    }
  } catch (err) {
    if (isMadeGlowError(err)) {
      if (args.json) {
        io.stderr(json({ error: err.toJSON() }));
      } else {
        let msg = `madeglow: ${err.message}`;
        if (err.kind === 'rate_limited' && err.retryAfter !== undefined) msg += ` (wait ${err.retryAfter}s)`;
        else if (err.kind === 'tool' || err.kind === 'http') msg += ` [${err.code}]`;
        if (args.command === 'health' && err.details && typeof err.details === 'object') {
          const checks = (err.details as { checks?: Record<string, unknown> }).checks;
          if (checks) for (const [k, v] of Object.entries(checks)) msg += `\n  ${k}: ${String(v)}`;
        }
        io.stderr(`${msg}\n`);
      }
      return EXIT_ERROR;
    }
    if (err instanceof TypeError) {
      io.stderr(`madeglow: ${err.message}\n`);
      return EXIT_USAGE;
    }
    io.stderr(`madeglow: unexpected error: ${err instanceof Error ? err.stack ?? err.message : String(err)}\n`);
    return EXIT_ERROR;
  }
  return EXIT_USAGE;
}
