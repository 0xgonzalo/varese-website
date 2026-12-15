import { NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import { isAdmin } from '@/lib/ticketsServer';
import { deleteFlyer, isStoreConfigured, mutateItems } from '@/lib/ticketsStore';
import { parseItemForm } from '@/lib/ticketsAdmin';
import { isContent, itemImage, type LinkItem } from '@/lib/tickets';

export const runtime = 'nodejs';

type Ctx = { params: Promise<{ id: string }> };

const notFound = () => NextResponse.json({ error: 'No encontrado' }, { status: 404 });

export async function PATCH(req: Request, { params }: Ctx) {
  if (!(await isAdmin())) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  if (!isStoreConfigured()) return NextResponse.json({ error: 'Server not configured' }, { status: 500 });

  const { id } = await params;
  const form = await req.formData().catch(() => null);
  if (!form) return NextResponse.json({ error: 'Datos inválidos' }, { status: 400 });

  const input = await parseItemForm(form);
  if ('error' in input) return NextResponse.json(input, { status: 400 });
  const removeImage = form.get('remove_flyer') === '1';

  let result: { item: LinkItem; oldImage: string | null } | null;
  try {
    result = await mutateItems((items) => {
      const current = items.find((i) => i.id === id);
      // The form's kind has to match the stored item
      if (!current || isContent(current) !== (input.kind === 'content')) return { items, result: null };
      const image = input.image ?? (removeImage ? null : itemImage(current));
      const item: LinkItem =
        isContent(current) && input.kind === 'content'
          ? { ...current, ...input.fields, image_url: image }
          : !isContent(current) && input.kind === 'event'
            ? { ...current, ...input.fields, flyer_url: image }
            : current;
      return { items: items.map((i) => (i.id === id ? item : i)), result: { item, oldImage: itemImage(current) } };
    });
  } catch (err) {
    console.error('tickets update failed', err);
    await deleteFlyer(input.image);
    return NextResponse.json({ error: 'No se pudo guardar' }, { status: 500 });
  }

  if (!result) {
    await deleteFlyer(input.image);
    return notFound();
  }
  if (result.oldImage !== itemImage(result.item)) await deleteFlyer(result.oldImage);

  revalidatePath('/tickets');
  revalidatePath('/');
  return NextResponse.json({ item: result.item });
}

export async function DELETE(_req: Request, { params }: Ctx) {
  if (!(await isAdmin())) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  if (!isStoreConfigured()) return NextResponse.json({ error: 'Server not configured' }, { status: 500 });

  const { id } = await params;

  let removed: LinkItem | null;
  try {
    removed = await mutateItems((items) => ({
      items: items.filter((i) => i.id !== id),
      result: items.find((i) => i.id === id) ?? null,
    }));
  } catch (err) {
    console.error('tickets delete failed', err);
    return NextResponse.json({ error: 'No se pudo eliminar' }, { status: 500 });
  }

  if (!removed) return notFound();
  await deleteFlyer(itemImage(removed));

  revalidatePath('/tickets');
  revalidatePath('/');
  return NextResponse.json({ ok: true });
}
