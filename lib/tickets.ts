export interface TicketEvent {
  id: string;
  title: string;
  event_date: string; // YYYY-MM-DD
  venue: string;
  flyer_url: string | null;
  ticket_url: string;
  position?: number; // manual order set from the admin
}

const DAYS = ['DOM', 'LUN', 'MAR', 'MIE', 'JUE', 'VIE', 'SAB'];
const MONTHS = ['ENE', 'FEB', 'MAR', 'ABR', 'MAY', 'JUN', 'JUL', 'AGO', 'SEP', 'OCT', 'NOV', 'DIC'];

export function formatEventDate(isoDate: string) {
  const d = new Date(`${isoDate}T00:00:00Z`);
  return {
    date: String(d.getUTCDate()).padStart(2, '0'),
    month: MONTHS[d.getUTCMonth()],
    day: DAYS[d.getUTCDay()],
  };
}

// Today in Buenos Aires as YYYY-MM-DD, so a show stays listed until its day ends
export function todayInBuenosAires() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' }).format(new Date());
}

// Linktree content (videos, releases, etc). Unlike dates it never expires.
export interface ContentItem {
  id: string;
  kind: 'content';
  title: string;
  url: string;
  tag: string; // short optional label, e.g. "VIDEO"
  image_url: string | null;
  created_at: string; // ISO timestamp
  position?: number;
}

// Dates saved before content existed have no `kind`
export type LinkItem = (TicketEvent & { kind?: 'event' }) | ContentItem;

export function isContent(item: LinkItem): item is ContentItem {
  return item.kind === 'content';
}

export function itemImage(item: LinkItem): string | null {
  return isContent(item) ? item.image_url : item.flyer_url;
}

// Display order. Once the admin has ordered the links every item carries a position; data saved
// before that falls back to the old rule (dates soonest first, then content newest first).
export function orderItems(items: LinkItem[]): LinkItem[] {
  if (items.every((i) => typeof i.position === 'number')) {
    return [...items].sort((a, b) => (a.position ?? 0) - (b.position ?? 0));
  }
  const events = items.filter((i) => !isContent(i)) as TicketEvent[];
  const content = items.filter(isContent);
  events.sort((a, b) => a.event_date.localeCompare(b.event_date));
  content.sort((a, b) => b.created_at.localeCompare(a.created_at));
  return [...events, ...content];
}

export function withPositions(items: LinkItem[]): LinkItem[] {
  return items.map((item, position) => ({ ...item, position }));
}

// Past dates drop out of the public pages on their own
export function isVisible(item: LinkItem, today: string) {
  return isContent(item) || item.event_date >= today;
}
