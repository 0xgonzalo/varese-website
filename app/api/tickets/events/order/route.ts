import { NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import { isAdmin } from '@/lib/ticketsServer';
import { isStoreConfigured, mutateItems } from '@/lib/ticketsStore';
import { orderItems, withPositions } from '@/lib/tickets';

export const runtime = 'nodejs';

const MAX_IDS = 500;

// Saves the display order: the listed ids go first, in that order; anything not listed (past
// dates, or a link added from another tab) keeps its relative order after them.
export async function PUT(req: Request) {
  if (!(await isAdmin())) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  if (!isStoreConfigured()) return NextResponse.json({ error: 'Server not configured' }, { status: 500 });

  const body = await req.json().catch(() => null);
  const ids: unknown = body?.ids;
  if (!Array.isArray(ids) || ids.length > MAX_IDS || !ids.every((id) => typeof id === 'string')) {
    return NextResponse.json({ error: 'Datos inválidos' }, { status: 400 });
  }
  const rank = new Map((ids as string[]).map((id, i) => [id, i]));

  try {
    await mutateItems((items) => {
      const current = orderItems(items);
      const listed = current
        .filter((item) => rank.has(item.id))
        .sort((a, b) => (rank.get(a.id) ?? 0) - (rank.get(b.id) ?? 0));
      const rest = current.filter((item) => !rank.has(item.id));
      return { items: withPositions([...listed, ...rest]), result: null };
    });
  } catch (err) {
    console.error('tickets reorder failed', err);
    return NextResponse.json({ error: 'No se pudo guardar el orden' }, { status: 500 });
  }

  revalidatePath('/tickets');
  revalidatePath('/');
  return NextResponse.json({ ok: true });
}
