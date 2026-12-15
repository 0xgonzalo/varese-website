import { putFlyer } from '@/lib/ticketsStore';
import { fetchLinkPreview, fetchRemoteImage, parsePublicUrl } from '@/lib/linkPreview';

const MAX_FLYER_BYTES = 4 * 1024 * 1024;
const FLYER_TYPES: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

export interface EventFields {
  title: string;
  event_date: string;
  venue: string;
  ticket_url: string;
}

export interface ContentFields {
  title: string;
  url: string;
  tag: string;
}

function isHttpUrl(raw: string) {
  try {
    const u = new URL(raw);
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch {
    return false;
  }
}

const str = (form: FormData, k: string) => String(form.get(k) ?? '').trim();

export function parseEventFields(form: FormData): EventFields | string {
  const fields = {
    title: str(form, 'title'),
    event_date: str(form, 'event_date'),
    venue: str(form, 'venue'),
    ticket_url: str(form, 'ticket_url'),
  };

  if (!fields.title || fields.title.length > 200) return 'Título inválido';
  if (!fields.venue || fields.venue.length > 200) return 'Venue inválido';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fields.event_date) || isNaN(Date.parse(fields.event_date))) {
    return 'Fecha inválida';
  }
  if (!isHttpUrl(fields.ticket_url)) return 'Link de entradas inválido';
  return fields;
}

export function parseContentFields(form: FormData): ContentFields | string {
  const fields = { title: str(form, 'title'), url: str(form, 'url'), tag: str(form, 'tag') };
  if (!fields.title || fields.title.length > 200) return 'Nombre inválido';
  if (fields.tag.length > 30) return 'Etiqueta demasiado larga';
  if (!isHttpUrl(fields.url)) return 'Link inválido';
  return fields;
}

// Returns the public URL, null when no file was sent, or an error
export async function uploadFlyer(form: FormData): Promise<string | null | { error: string }> {
  const file = form.get('flyer');
  if (!(file instanceof File) || file.size === 0) return null;

  const ext = FLYER_TYPES[file.type];
  if (!ext) return { error: 'La imagen tiene que ser JPG, PNG o WEBP' };
  if (file.size > MAX_FLYER_BYTES) return { error: 'La imagen pesa más de 4MB' };

  try {
    return await putFlyer(file, ext);
  } catch (err) {
    console.error('flyer upload failed', err);
    return { error: 'No se pudo subir la imagen' };
  }
}

// Content image: an uploaded file wins; otherwise, when the admin kept the link's preview image,
// the server reads the preview of the submitted link again (the client never supplies an image
// URL) and copies that image into our storage so the card doesn't depend on the source site.
export async function uploadContentImage(form: FormData, link: string): Promise<string | null | { error: string }> {
  const uploaded = await uploadFlyer(form);
  if (uploaded) return uploaded;
  if (form.get('use_preview_image') !== '1') return null;

  const failed = { error: 'No se pudo traer la imagen del link. Subí una a mano o quitala.' };
  const url = parsePublicUrl(link);
  if (!url) return failed;
  const preview = await fetchLinkPreview(url).catch(() => null);
  const remote = preview?.image ? await fetchRemoteImage(preview.image) : null;
  if (!remote) return failed;
  try {
    return await putFlyer(remote.blob, remote.ext);
  } catch (err) {
    console.error('content image upload failed', err);
    return { error: 'No se pudo subir la imagen' };
  }
}

export type ItemInput =
  | { kind: 'event'; fields: EventFields; image: string | null }
  | { kind: 'content'; fields: ContentFields; image: string | null };

export async function parseItemForm(form: FormData): Promise<ItemInput | { error: string }> {
  if (form.get('kind') === 'content') {
    const fields = parseContentFields(form);
    if (typeof fields === 'string') return { error: fields };
    const image = await uploadContentImage(form, fields.url);
    if (image && typeof image === 'object') return image;
    return { kind: 'content', fields, image };
  }
  const fields = parseEventFields(form);
  if (typeof fields === 'string') return { error: fields };
  const image = await uploadFlyer(form);
  if (image && typeof image === 'object') return image;
  return { kind: 'event', fields, image };
}
