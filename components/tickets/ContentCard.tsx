import Image from 'next/image';
import { HiArrowRight } from 'react-icons/hi';
import type { ContentItem } from '@/lib/tickets';

export default function ContentCard({ item, cta = 'VER' }: { item: ContentItem; cta?: string }) {
  return (
    <a
      href={item.url}
      target="_blank"
      rel="noopener noreferrer"
      className="group flex h-full items-stretch gap-4 border-2 border-white/20 bg-gradient-to-b from-white/5 to-black/40 p-3 backdrop-blur-sm transition-all duration-300 hover:scale-[1.02] hover:border-white/60"
    >
      <div className="relative w-32 md:w-44 flex-shrink-0 self-start aspect-video overflow-hidden border border-white/10 bg-white/5">
        {item.image_url ? (
          <Image src={item.image_url} alt="" fill sizes="176px" className="object-cover" />
        ) : (
          <span className="absolute inset-0 flex items-center justify-center text-sm font-bold italic tracking-wider text-white/40">
            VARESE
          </span>
        )}
      </div>

      <div className="flex min-w-0 flex-1 flex-col justify-between py-1">
        <div>
          {item.tag && (
            <p className="mb-1 text-[11px] font-semibold uppercase tracking-widest text-white/60">{item.tag}</p>
          )}
          <h3 className="line-clamp-3 text-sm md:text-base font-bold uppercase leading-tight tracking-wider text-white break-words">
            {item.title}
          </h3>
        </div>
        <span className="mt-3 inline-flex items-center gap-2 self-start border-2 border-white px-4 py-1.5 text-[11px] md:text-xs font-semibold tracking-widest text-white transition-colors duration-300 group-hover:bg-white group-hover:text-black">
          {cta}
          <HiArrowRight size={14} />
        </span>
      </div>
    </a>
  );
}
