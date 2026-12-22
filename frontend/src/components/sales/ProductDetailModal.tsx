import { useState, useEffect, useCallback } from 'react';
import { getProductImagePath } from '@/utils/getAssetPath.js';
import { useQuery } from '@/hooks/useQuery.js';
import { ProductGallery } from '@/components/sales/ProductGallery.js';
import { attrChips, galleryImages, parseSpecs, type CatalogInfo } from '@/utils/catalog.js';
import styles from './ProductDetailModal.module.css';

export interface ProductForModal {
  id: string;
  model_code: string;
  name: string;
  category_name?: string;
  subcategory_name?: string;
  cash_price: number;
  qty_on_hand: number;
  image_filename: string | null;
  thumbnail_url?: string | null;
  specs?: Record<string, string> | string | null;
}

interface ProductDetail {
  catalog?: CatalogInfo | null;
}

interface Props {
  product: ProductForModal | null;
  onClose: () => void;
  onAdd: (product: ProductForModal, quantity: number) => void;
}

const sectionTitle: React.CSSProperties = {
  fontSize: 11, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em',
  color: 'var(--color-gray-500)', margin: '10px 0 4px',
};

export function ProductDetailModal({ product, onClose, onAdd }: Props) {
  const [qty, setQty] = useState(1);
  const { data: detail } = useQuery<ProductDetail>(
    product ? `/api/products/${product.id}?include_stock=1` : null,
  );

  useEffect(() => {
    if (product) setQty(1);
  }, [product]);

  const handleKey = useCallback((e: KeyboardEvent) => {
    if (e.key === 'Escape') onClose();
  }, [onClose]);

  useEffect(() => {
    document.addEventListener('keydown', handleKey);
    return () => document.removeEventListener('keydown', handleKey);
  }, [handleKey]);

  if (!product) return null;

  const stock = product.qty_on_hand;
  const priceRs = Math.round(product.cash_price / 100);
  const catalog = detail?.catalog ?? null;
  const images = galleryImages(product.thumbnail_url, catalog);
  const chips = catalog ? [...(catalog.colour ? [catalog.colour] : []), ...attrChips(catalog.attrs)] : [];
  const flatSpecs = parseSpecs(product.specs);

  function changeQty(delta: number) {
    setQty(q => Math.min(stock, Math.max(1, q + delta)));
  }

  function handleQtyInput(val: string) {
    const n = parseInt(val, 10);
    if (!isNaN(n)) setQty(Math.min(stock, Math.max(1, n)));
  }

  function handleAdd() {
    onAdd(product!, qty);
    onClose();
  }

  return (
    <div className={styles.backdrop} onClick={onClose}>
      <div className={styles.modal} onClick={e => e.stopPropagation()} role="dialog" aria-modal="true">
        <button className={styles.closeBtn} onClick={onClose} aria-label="Close">×</button>

        <div className={styles.body}>
          {/* Left: photos */}
          <div className={styles.imagePanel}>
            <div style={{ width: '100%', height: 380 }}>
              <ProductGallery
                images={images}
                placeholder={getProductImagePath(product.image_filename ?? null)}
                alt={product.name}
              />
            </div>
          </div>

          {/* Right: details */}
          <div className={styles.infoPanel}>
            {(product.category_name || product.subcategory_name) && (
              <div className={styles.breadcrumb}>
                {product.category_name}
                {product.subcategory_name && product.subcategory_name !== product.category_name && (
                  <> › {product.subcategory_name}</>
                )}
              </div>
            )}

            <h2 className={styles.name}>{product.name}</h2>
            <div className={styles.code}>{product.model_code}</div>

            {chips.length > 0 && (
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', margin: '8px 0' }}>
                {chips.map(c => (
                  <span
                    key={c}
                    style={{
                      fontSize: 11, padding: '2px 8px',
                      border: '1px solid var(--color-gray-300)', background: 'var(--color-gray-50)',
                    }}
                  >{c}</span>
                ))}
              </div>
            )}

            <div className={styles.price}>Rs {priceRs.toLocaleString('en-PK')}</div>

            <div className={styles.stockRow}>
              {stock > 0
                ? <><span className={styles.dotGreen} />Available: {stock} unit{stock !== 1 ? 's' : ''}</>
                : <><span className={styles.dotRed} />Out of Stock</>
              }
            </div>

            {/* Specs: grouped when we have the catalog, flat list otherwise */}
            {catalog && catalog.specs.length > 0 ? (
              <div className={styles.specsWrap}>
                {catalog.specs.map(sec => (
                  <div key={sec.section}>
                    <div style={sectionTitle}>{sec.section}</div>
                    <table className={styles.specsTable}>
                      <tbody>
                        {sec.items.map((it, i) => (
                          <tr key={it.label} className={i % 2 === 0 ? styles.rowEven : styles.rowOdd}>
                            <td className={styles.specKey}>{it.label}</td>
                            <td className={styles.specVal}>{it.value}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ))}
              </div>
            ) : flatSpecs.length > 0 && (
              <div className={styles.specsWrap}>
                <table className={styles.specsTable}>
                  <tbody>
                    {flatSpecs.map(([k, v], i) => (
                      <tr key={k} className={i % 2 === 0 ? styles.rowEven : styles.rowOdd}>
                        <td className={styles.specKey}>{k}</td>
                        <td className={styles.specVal}>{v}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {/* Actions */}
            <div className={styles.actions}>
              <div className={styles.qtyRow}>
                <button className={styles.qtyBtn} onClick={() => changeQty(-1)} disabled={qty <= 1}>−</button>
                <input
                  className={styles.qtyInput}
                  type="number"
                  value={qty}
                  min={1}
                  max={stock}
                  onChange={e => handleQtyInput(e.target.value)}
                  onBlur={e => handleQtyInput(e.target.value)}
                />
                <button className={styles.qtyBtn} onClick={() => changeQty(1)} disabled={qty >= stock}>+</button>
              </div>

              <button className={styles.addBtn} onClick={handleAdd} disabled={stock === 0}>
                Add to Invoice
              </button>
              <button className={styles.cancelLink} onClick={onClose}>Cancel</button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
