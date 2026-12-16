import { NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import { isAdmin } from '@/lib/ticketsServer';
import { deleteFlyer, isStoreConfigured, mutateItems } from '@/lib/ticketsStore';
import { parseItemForm } from '@/lib/ticketsAdmin';
import { orderItems, withPositions, type LinkItem } from '@/lib/tickets';

export const runtime = 'nodejs';

// Creates a date or, with kind=content, a content item
export async function POST(req: Request) {
  if (!(await isAdmin())) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  if (!isStoreConfigured()) return NextResponse.json({ error: 'Server not configured' }, { status: 500 });

  const form = await req.formData().catch(() => null);
  if (!form) return NextResponse.json({ error: 'Datos inválidos' }, { status: 400 });

  const input = await parseItemForm(form);
  if ('error' in input) return NextResponse.json(input, { status: 400 });

  const id = crypto.randomUUID();
  const item: LinkItem =
    input.kind === 'content'
      ? { id, kind: 'content', ...input.fields, image_url: input.image, created_at: new Date().toISOString() }
      : { id, ...input.fields, flyer_url: input.image };
  try {
    // New links go to the top; the admin can drag them elsewhere
    await mutateItems((items) => ({ items: withPositions([item, ...orderItems(items)]), result: null }));
  } catch (err) {
    console.error('tickets create failed', err);
    await deleteFlyer(input.image);
    return NextResponse.json({ error: 'No se pudo guardar' }, { status: 500 });
  }

  revalidatePath('/tickets');
  revalidatePath('/');
  return NextResponse.json({ item });
}
