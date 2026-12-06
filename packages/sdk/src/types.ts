/**
 * Response shapes for the public Made Glow surfaces. They mirror what
 * https://api.madeglow.com returns today. Fields the server may add later are
 * allowed through (index signatures) rather than stripped.
 *
 * Money is always integer USD cents (`priceCents`). Durations are minutes.
 */

// ─── MCP: search_pros ──────────────────────────────────────────────────────

export interface SearchProsInput {
  /** Natural-language description of the look or service. The server requires at least 3 characters. */
  query: string;
  /** Optional city or neighborhood hint, e.g. "Miami", "Brickell". */
  location?: string;
  /** Optional precise latitude for geo-ranked results. */
  lat?: number;
  /** Optional precise longitude for geo-ranked results. */
  lng?: number;
  /** How many pros to return, 1 to 10 (server default 5). */
  maxResults?: number;
}

/** A service as listed on a search result card. */
export interface ServiceSummary {
  id: string;
  name: string;
  category: string;
  priceCents: number;
  durationMinutes: number;
}

/** One pro returned by `search_pros`. */
export interface ProCard {
  id: string;
  name: string | null;
  city: string | null;
  state: string | null;
  /** State licence verified. */
  isVerified: boolean;
  isPremium: boolean;
  /** True only when the pro is authorized for mobile ("come to you") service. */
  mobileServiceAvailable: boolean;
  /** Up to 8 of the pro's services. Call `getPro` for the full menu. */
  services: ServiceSummary[];
  matchScore?: number;
  reason?: string;
  profileUrl: string;
  bookUrl: string;
  [key: string]: unknown;
}

export interface SearchProsResult {
  pros: ProCard[];
  /** Conversational reply from the matcher, when it produced one. */
  reply?: string;
  suggestions?: string[];
  /**
   * Present when the catalog has no bookable pros yet (for example
   * `pre-launch-recruiting-pros`). `pros` is then empty; the explanatory
   * message is in the tool's text (see `MadeGlow.callTool`).
   */
  supplyStatus?: string;
  applyUrl?: string;
  waitlistUrl?: string;
  [key: string]: unknown;
}

// ─── MCP: get_pro / REST GET /pros/{id} ────────────────────────────────────

export interface ProService {
  id: string;
  category: string;
  name: string;
  description: string | null;
  durationMinutes: number;
  priceCents: number;
  photoUrl: string | null;
}

/** A pro's public profile. Fields the pro has not filled in are null. */
export interface ProProfile {
  id: string;
  displayName: string | null;
  businessName?: string | null;
  bio: string | null;
  photoUrl: string | null;
  coverPhotoUrl?: string | null;
  city: string | null;
  /** USPS state code, e.g. FL. */
  state: string | null;
  /** State licence verified. */
  isVerified: boolean;
  /** True only when the pro's background check has cleared. */
  backgroundChecked?: boolean;
  isPremium: boolean;
  /** True only when the pro is authorized for mobile ("come to you") service. */
  mobileServiceAvailable: boolean;
  serviceMode?: 'studio' | 'mobile' | 'both';
  reviewCount?: number;
  /** Average star rating, or null when there are no reviews yet. */
  avgRating?: number | null;
  services: ProService[];
  [key: string]: unknown;
}

/** `get_pro` result: the public profile plus handoff links. */
export interface GetProResult extends ProProfile {
  profileUrl: string;
  bookUrl: string;
}

// ─── MCP: get_availability ─────────────────────────────────────────────────

export interface TimeWindow {
  /** Local time, e.g. "09:00". */
  start: string;
  end: string;
}

/**
 * The pro's PUBLISHED weekly schedule for one date. Indicative only
 * (`authoritative` is always false): exact bookable times are confirmed in the
 * Made Glow app at checkout.
 */
export interface AvailabilityResult {
  proId: string;
  date: string;
  /** Lowercase weekday, e.g. "friday". */
  weekday: string;
  timezone: string | null;
  hasPublishedHours: boolean;
  open: boolean;
  openWindows: TimeWindow[];
  timeOff: boolean;
  authoritative: false;
  bookUrl: string;
  [key: string]: unknown;
}

// ─── MCP: start_booking ────────────────────────────────────────────────────

/**
 * A handoff link into the Made Glow app. Nothing is booked and nothing is
 * charged: the person signs in to the app to confirm and pay.
 */
export interface StartBookingResult {
  proId: string;
  service?: {
    id: string;
    name: string;
    priceCents: number;
    durationMinutes: number;
  };
  /** Universal link: opens the app when installed, the web app otherwise. */
  checkoutUrl: string;
  /** Custom-scheme link (madeglow://...). */
  appLink: string;
  requiresAuth: true;
  willCharge: false;
  createsBooking: false;
  [key: string]: unknown;
}

// ─── MCP: generic tool envelope ────────────────────────────────────────────

export interface ToolContentItem {
  type: string;
  text?: string;
  [key: string]: unknown;
}

/** A successful `tools/call` result (an `isError` result throws instead). */
export interface ToolResult<T = Record<string, unknown>> {
  content: ToolContentItem[];
  /** All text content items joined with newlines. */
  text: string;
  structuredContent: T | undefined;
}

export interface ToolDefinition {
  name: string;
  description?: string;
  inputSchema?: Record<string, unknown>;
  annotations?: Record<string, unknown>;
  [key: string]: unknown;
}

// ─── REST: POST /search/pros ───────────────────────────────────────────────

/** Request body for `POST /search/pros` (OpenAPI `SearchParams`). */
export interface SearchParams {
  query?: string;
  categoryId?: 'hair' | 'nails' | 'skincare' | 'makeup';
  serviceId?: string;
  consumerLocation?: { lat: number; lng: number };
  /** Epoch milliseconds. */
  requestedStartTime?: number;
  /** Epoch milliseconds. */
  requestedEndTime?: number;
  maxDistanceMiles?: number;
  /** USD cents. */
  priceMin?: number;
  /** USD cents. */
  priceMax?: number;
}

export interface SearchResultEntry {
  pro: { id: string; [key: string]: unknown };
  organicScore?: number;
  isSponsored?: boolean;
  [key: string]: unknown;
}

/** Response of `POST /search/pros`. Both lists are complete; there is no pagination cursor. */
export interface SearchResult {
  /** Up to 3 Premium pros, returned separately from organic results. */
  sponsoredResults?: SearchResultEntry[];
  organicResults?: SearchResultEntry[];
  /** Present when the catalog has no bookable pros yet. */
  supplyStatus?: string;
  message?: string;
  [key: string]: unknown;
}

// ─── REST: GET /health ─────────────────────────────────────────────────────

export interface HealthResult {
  ok?: boolean;
  status?: string;
  service?: string;
  version?: string;
  timestamp?: string;
  checks?: Record<string, string>;
  [key: string]: unknown;
}
