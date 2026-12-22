import { useEffect, useState } from 'react';
import { resizeCloud } from '@/utils/catalog.js';

interface Props {
  images: string[];
  placeholder: string;
  alt: string;
}

export function ProductGallery({ images, placeholder, alt }: Props) {
  const [active, setActive] = useState(0);
  const [failed, setFailed] = useState<Record<string, boolean>>({});
  const key = images.join('|');

  useEffect(() => {
    setActive(0);
    setFailed({});
  }, [key]);

  const current = images[active];
  const src = current && !failed[current] ? resizeCloud(current, 800) : placeholder;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8, width: '100%', height: '100%' }}>
      <div style={{ flex: 1, minHeight: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <img
          src={src}
          alt={alt}
          style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }}
          onError={() => { if (current) setFailed(f => ({ ...f, [current]: true })); }}
        />
      </div>
      {images.length > 1 && (
        <div style={{ display: 'flex', gap: 6, overflowX: 'auto', paddingBottom: 2 }}>
          {images.map((u, i) => (
            <button
              key={u}
              type="button"
              onClick={() => setActive(i)}
              style={{
                flex: '0 0 auto', width: 52, height: 52, padding: 2, cursor: 'pointer',
                background: 'var(--color-white)',
                border: i === active ? '2px solid var(--color-black)' : '1px solid var(--color-gray-300)',
              }}
            >
              <img
                src={resizeCloud(u, 120)}
                alt=""
                loading="lazy"
                style={{ width: '100%', height: '100%', objectFit: 'contain' }}
                onError={e => { (e.target as HTMLImageElement).style.visibility = 'hidden'; }}
              />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
