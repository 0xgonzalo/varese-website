'use client';

import { useLanguage } from '@/contexts/LanguageContext';
import TicketCard from '@/components/tickets/TicketCard';
import ContentCard from '@/components/tickets/ContentCard';
import type { ContentItem, TicketEvent } from '@/lib/tickets';

export default function HomeTickets({ events, content }: { events: TicketEvent[]; content: ContentItem[] }) {
  const { language } = useLanguage();
  if (events.length === 0 && content.length === 0) return null;

  const es = language === 'es';
  const headingClass = 'mb-6 text-3xl md:mb-10 md:text-5xl font-bold italic tracking-wider text-white';

  return (
    <section id="tickets" className="relative flex w-full items-center overflow-hidden bg-black md:min-h-screen">
      {/* Background (same as /tickets) */}
      <div
        className="absolute inset-0 bg-cover bg-center bg-no-repeat"
        style={{ backgroundImage: "url('/bg-tour.jpg')" }}
      >
        <div className="absolute inset-0 bg-black/75" />
      </div>

      <div className="relative z-10 mx-auto flex w-full max-w-lg flex-col gap-12 px-5 py-12 md:max-w-6xl md:gap-16 md:px-8 md:py-16">
        {events.length > 0 && (
          <div>
            <h2 className={headingClass}>TICKETS</h2>
            <ul className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {events.map((event) => (
                <li key={event.id}>
                  <TicketCard event={event} cta={es ? 'ENTRADAS' : 'TICKETS'} />
                </li>
              ))}
            </ul>
          </div>
        )}
        {content.length > 0 && (
          <div>
            <h2 className={headingClass}>{es ? 'CONTENIDO' : 'CONTENT'}</h2>
            <ul className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {content.map((item) => (
                <li key={item.id}>
                  <ContentCard item={item} cta={es ? 'VER' : 'WATCH'} />
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </section>
  );
}
