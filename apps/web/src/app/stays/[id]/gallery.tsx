'use client';

/**
 * Photo gallery.
 *
 * Phone: a full-bleed horizontal snap rail with a counter — swiping is the
 * gesture people already use for photos, and it costs no vertical space.
 * Tablet and up: the familiar hero-plus-grid mosaic.
 * Either opens the same full-screen viewer.
 */

import { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Photo, X } from '@/components/icons';

type Shot = { id: string; url: string; caption: string | null; room: string | null };

export function Gallery({ photos, title }: { photos: Shot[]; title: string }) {
  const [index, setIndex] = useState(0);
  const [viewer, setViewer] = useState<number | null>(null);

  const shots = photos.length > 0 ? photos : [];

  useEffect(() => {
    if (viewer === null) return;

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setViewer(null);
      if (e.key === 'ArrowRight') setViewer((v) => (v === null ? null : Math.min(shots.length - 1, v + 1)));
      if (e.key === 'ArrowLeft') setViewer((v) => (v === null ? null : Math.max(0, v - 1)));
    };
    document.addEventListener('keydown', onKey);
    document.body.classList.add('no-scroll');
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.classList.remove('no-scroll');
    };
  }, [viewer, shots.length]);

  if (shots.length === 0) {
    return (
      <div className="listing-media" style={{ aspectRatio: '16 / 9', display: 'grid', placeItems: 'center' }}>
        <Photo size={40} />
      </div>
    );
  }

  return (
    <>
      {/* Phone */}
      <div className="gallery-mobile">
        <div
          className="rail"
          onScroll={(e) => {
            const el = e.currentTarget;
            setIndex(Math.round(el.scrollLeft / Math.max(1, el.clientWidth)));
          }}
        >
          {shots.map((shot, i) => (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              key={shot.id}
              src={shot.url}
              alt={shot.caption ?? `${title} — photo ${i + 1}`}
              loading={i === 0 ? 'eager' : 'lazy'}
              onClick={() => setViewer(i)}
            />
          ))}
        </div>
        <span className="gallery-counter">
          {index + 1} / {shots.length}
        </span>
      </div>

      {/* Tablet and up */}
      <div className="gallery-desktop">
        {shots.slice(0, 5).map((shot, i) => (
          <button key={shot.id} onClick={() => setViewer(i)} style={{ position: 'relative', display: 'block' }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={shot.url} alt={shot.caption ?? `${title} — photo ${i + 1}`} />
            {i === 4 && shots.length > 5 && (
              <span
                className="btn btn-secondary btn-sm"
                style={{ position: 'absolute', right: 12, bottom: 12 }}
              >
                <Photo size={16} /> Show all {shots.length}
              </span>
            )}
          </button>
        ))}
      </div>

      {/* Full-screen viewer */}
      {viewer !== null && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 80,
            background: 'rgba(10,14,19,.97)',
            display: 'flex',
            flexDirection: 'column',
          }}
          role="dialog"
          aria-modal="true"
          aria-label={`${title} photos`}
        >
          <div className="row-between" style={{ padding: 'var(--sp-4)', color: '#fff' }}>
            <span className="t-sm">
              {viewer + 1} / {shots.length}
            </span>
            <button className="icon-btn" style={{ color: '#fff' }} onClick={() => setViewer(null)} aria-label="Close">
              <X size={22} />
            </button>
          </div>

          <div
            className="grow"
            style={{ display: 'grid', placeItems: 'center', padding: 'var(--sp-4)', minHeight: 0 }}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={shots[viewer].url}
              alt={shots[viewer].caption ?? ''}
              style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain', borderRadius: 'var(--r-md)' }}
            />
          </div>

          <div className="row-between" style={{ padding: 'var(--sp-4)', color: '#fff' }}>
            <button
              className="icon-btn"
              style={{ color: '#fff' }}
              onClick={() => setViewer(Math.max(0, viewer - 1))}
              disabled={viewer === 0}
              aria-label="Previous photo"
            >
              <ChevronLeft size={24} />
            </button>
            <span className="t-sm" style={{ opacity: 0.8 }}>
              {shots[viewer].caption ?? shots[viewer].room ?? ''}
            </span>
            <button
              className="icon-btn"
              style={{ color: '#fff' }}
              onClick={() => setViewer(Math.min(shots.length - 1, viewer + 1))}
              disabled={viewer === shots.length - 1}
              aria-label="Next photo"
            >
              <ChevronRight size={24} />
            </button>
          </div>
        </div>
      )}
    </>
  );
}
