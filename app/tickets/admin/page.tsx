import type { Metadata } from 'next';
import { orderItems, type LinkItem } from '@/lib/tickets';
import { isAdmin } from '@/lib/ticketsServer';
import { isStoreConfigured, readItems } from '@/lib/ticketsStore';
import AdminLogin from '@/components/tickets/AdminLogin';
import AdminPanel from '@/components/tickets/AdminPanel';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Tickets Admin',
  robots: { index: false, follow: false },
};

export default async function TicketsAdminPage() {
  if (!(await isAdmin())) return <AdminLogin />;

  let items: LinkItem[] = [];
  let loadError = !isStoreConfigured();
  if (!loadError) {
    try {
      items = orderItems(await readItems());
    } catch (err) {
      console.error('tickets admin read failed', err);
      loadError = true;
    }
  }

  return <AdminPanel items={items} loadError={loadError} />;
}
