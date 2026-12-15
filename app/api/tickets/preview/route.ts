import { NextResponse } from 'next/server';
import { isAdmin } from '@/lib/ticketsServer';
import { fetchLinkPreview, parsePublicUrl } from '@/lib/linkPreview';

export const runtime = 'nodejs';

// Admin only: reads the Open Graph card (title + image) of a link
export async function POST(req: Request) {
  if (!(await isAdmin())) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });

  const body = await req.json().catch(() => null);
  const url = parsePublicUrl(String(body?.url ?? ''));
  if (!url) return NextResponse.json({ error: 'Link inválido' }, { status: 400 });

  try {
    return NextResponse.json(await fetchLinkPreview(url));
  } catch (err) {
    console.error('link preview failed', url.hostname, err);
    return NextResponse.json({ title: null, image: null });
  }
}
