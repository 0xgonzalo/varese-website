'use client';

import { useEffect, useRef, useState, FormEvent } from 'react';
import { HiX, HiPhotograph } from 'react-icons/hi';
import type { ContentItem } from '@/lib/tickets';
import { compressImage, inputClass, labelClass } from '@/components/tickets/adminShared';

function isHttpUrl(raw: string) {
  try {
    return /^https?:$/.test(new URL(raw).protocol);
  } catch {
    return false;
  }
}

export default function ContentForm({
  item,
  onClose,
  onSaved,
}: {
  item: ContentItem | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [url, setUrl] = useState(item?.url ?? '');
  const [title, setTitle] = useState(item?.title ?? '');
  const [tag, setTag] = useState(item?.tag ?? '');
  const [imageFile, setImageFile] = useState<File | null>(null);
  // Image shown from the link's preview card; on save the server reads the preview again itself
  const [ogImage, setOgImage] = useState<string | null>(null);
  const [preview, setPreview] = useState<string | null>(item?.image_url ?? null);
  const [removeImage, setRemoveImage] = useState(false);
  const [previewStatus, setPreviewStatus] = useState<'idle' | 'loading' | 'empty'>('idle');
  const [status, setStatus] = useState<'idle' | 'submitting' | 'error'>('idle');
  const [errorMsg, setErrorMsg] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  // Last link whose preview was requested (the saved one when editing, so it isn't refetched)
  const previewedUrl = useRef(item?.url ?? '');
  // Whether the name is still ours to fill in (empty or filled by a previous preview)
  const titleIsAuto = useRef(!item);
  const imageIsManual = useRef(false);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  // Revoke object URLs created for local previews
  useEffect(() => {
    return () => {
      if (preview?.startsWith('blob:')) URL.revokeObjectURL(preview);
    };
  }, [preview]);

  // Read the link's preview card shortly after the link changes
  useEffect(() => {
    const target = url.trim();
    if (target === previewedUrl.current || !isHttpUrl(target)) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      previewedUrl.current = target;
      setPreviewStatus('loading');
      try {
        const res = await fetch('/api/tickets/preview', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url: target }),
          signal: controller.signal,
        });
        const json: { title?: string | null; image?: string | null } = await res.json().catch(() => ({}));
        if (json.title && titleIsAuto.current) setTitle(json.title);
        if (json.image && !imageIsManual.current) {
          setOgImage(json.image);
          setPreview(json.image);
          setRemoveImage(false);
        }
        setPreviewStatus(json.title || json.image ? 'idle' : 'empty');
      } catch {
        if (!controller.signal.aborted) setPreviewStatus('empty');
      }
    }, 500);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [url]);

  function pickImage(file: File | undefined) {
    if (!file) return;
    imageIsManual.current = true;
    setImageFile(file);
    setOgImage(null);
    setPreview(URL.createObjectURL(file));
    setRemoveImage(false);
  }

  function clearImage() {
    imageIsManual.current = true;
    setImageFile(null);
    setOgImage(null);
    setPreview(null);
    setRemoveImage(true);
    if (fileRef.current) fileRef.current.value = '';
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setStatus('submitting');
    setErrorMsg('');
    try {
      const form = new FormData();
      form.set('kind', 'content');
      form.set('url', url);
      form.set('title', title);
      form.set('tag', tag);
      if (imageFile) {
        const blob = await compressImage(imageFile).catch(() => imageFile);
        form.set('flyer', blob, `image.${blob.type.split('/')[1]}`);
      } else if (ogImage) {
        form.set('use_preview_image', '1');
      } else if (removeImage) {
        form.set('remove_flyer', '1');
      }

      const res = await fetch(item ? `/api/tickets/events/${item.id}` : '/api/tickets/events', {
        method: item ? 'PATCH' : 'POST',
        body: form,
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'No se pudo guardar');
      onSaved();
    } catch (err) {
      setStatus('error');
      setErrorMsg(err instanceof Error ? err.message : 'No se pudo guardar');
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/80 px-4 py-8 backdrop-blur-sm md:items-center"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="content-form-title"
    >
      <form
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        className="relative w-full max-w-lg border-2 border-white bg-black p-6 md:p-8"
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Cerrar"
          className="absolute right-3 top-3 cursor-pointer p-1.5 text-white/60 transition-colors hover:text-white"
        >
          <HiX size={20} />
        </button>
        <h2 id="content-form-title" className="mb-6 text-2xl font-bold italic uppercase tracking-wider text-white">
          {item ? 'Editar contenido' : 'Nuevo contenido'}
        </h2>

        <div className="flex flex-col gap-4">
          <div>
            <label htmlFor="ct-url" className={labelClass}>Link</label>
            <input
              id="ct-url"
              type="url"
              required
              autoFocus={!item}
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="https://youtube.com/watch?v=..."
              className={inputClass}
            />
            <p className="mt-1.5 min-h-4 text-[11px] tracking-wide text-white/50" aria-live="polite">
              {previewStatus === 'loading' && 'Buscando la preview del link...'}
              {previewStatus === 'empty' && 'Este link no trae preview. Completá el nombre y subí una imagen.'}
            </p>
          </div>
          <div>
            <label htmlFor="ct-title" className={labelClass}>Nombre</label>
            <input
              id="ct-title"
              required
              maxLength={200}
              value={title}
              onChange={(e) => {
                setTitle(e.target.value);
                titleIsAuto.current = e.target.value === '';
              }}
              placeholder="Varese - Live Session"
              className={inputClass}
            />
          </div>
          <div>
            <label htmlFor="ct-tag" className={labelClass}>Etiqueta (opcional)</label>
            <input
              id="ct-tag"
              maxLength={30}
              value={tag}
              onChange={(e) => setTag(e.target.value)}
              placeholder="VIDEO"
              className={inputClass}
            />
          </div>

          <div>
            <span className={labelClass}>Imagen</span>
            <div className="flex items-center gap-4">
              <div className="relative w-36 flex-shrink-0 aspect-video overflow-hidden border border-white/20 bg-white/5">
                {preview ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={preview}
                    alt="Preview de la imagen"
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <HiPhotograph className="absolute inset-0 m-auto text-white/30" size={24} />
                )}
              </div>
              <div className="flex flex-col items-start gap-2">
                <input
                  ref={fileRef}
                  id="ct-image"
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={(e) => pickImage(e.target.files?.[0])}
                  className="sr-only"
                />
                <label
                  htmlFor="ct-image"
                  className="cursor-pointer border border-white/40 px-4 py-2 text-[11px] font-semibold tracking-widest text-white transition-colors hover:border-white"
                >
                  {preview ? 'CAMBIAR IMAGEN' : 'SUBIR IMAGEN'}
                </label>
                {preview && (
                  <button
                    type="button"
                    onClick={clearImage}
                    className="cursor-pointer text-[11px] font-semibold tracking-widest text-white/50 transition-colors hover:text-red-400"
                  >
                    QUITAR
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>

        <button
          type="submit"
          disabled={status === 'submitting'}
          className="group relative mt-8 w-full cursor-pointer overflow-hidden border-2 border-white px-8 py-3.5 text-sm font-semibold tracking-widest text-white transition-all duration-300 hover:scale-[1.02] disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:scale-100"
        >
          <span className="relative z-10">{status === 'submitting' ? 'GUARDANDO...' : 'GUARDAR'}</span>
          <div className="absolute inset-0 bg-white opacity-0 transition-opacity duration-300 group-hover:opacity-10" />
        </button>
        {status === 'error' && <p className="mt-3 text-center text-sm text-red-400">{errorMsg}</p>}
      </form>
    </div>
  );
}
