import { getApiBase } from '@/utils/constants.js';

export interface SpecSection {
  section: string;
  items: { label: string; value: string }[];
}

export interface CatalogInfo {
  id: string;
  family: string;
  colour: string | null;
  model_code: string | null;
  list_price: number | null;
  original_price: number | null;
  attrs: Record<string, string | number | boolean>;
  specs: SpecSection[];
  warranty: Record<string, string> | null;
  thumbnail_url: string | null;
  gallery: string[];
  source_url: string | null;
}

/** Bundled catalog photos come back as "/catalog-images/..." — relative to the backend, not this page. */
export function absolutizeImage(url: string): string {
  return url.startsWith('/') ? `${getApiBase()}${url}` : url;
}

/** Ask Cloudinary for a smaller version (never upscales); resolves local catalog photos against the backend. */
export function resizeCloud(url: string, width: number): string {
  if (url.includes('/image/upload/')) {
    return url.replace('/image/upload/', `/image/upload/f_auto,q_auto,c_limit,w_${width}/`);
  }
  return absolutizeImage(url);
}

/** Gallery if we have it, otherwise just the thumbnail. */
export function galleryImages(
  thumb: string | null | undefined,
  c: CatalogInfo | null | undefined,
): string[] {
  if (c?.gallery?.length) return c.gallery;
  const t = thumb ?? c?.thumbnail_url ?? null;
  return t ? [t] : [];
}

/** Accepts a JSON string or an object; returns [label, value] pairs. */
export function parseSpecs(v: unknown): [string, string][] {
  let obj: unknown = v;
  if (typeof v === 'string') {
    try { obj = JSON.parse(v); } catch { return []; }
  }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return [];
  return Object.entries(obj as Record<string, unknown>).map(([k, val]) => [k, String(val)] as [string, string]);
}

/** Short badges shown under the product name. */
export function attrChips(a: CatalogInfo['attrs']): string[] {
  const out: string[] = [];
  const s = (k: string) => (typeof a[k] === 'string' ? (a[k] as string) : null);
  const n = (k: string) => (typeof a[k] === 'number' ? (a[k] as number) : null);
  if (a['inverter'] === true) out.push('Inverter');
  else if (a['inverter'] === false) out.push('Non-Inverter');
  for (const k of ['coolingTech', 'doorType', 'washerType', 'displayTech', 'resolution', 'os']) {
    const v = s(k);
    if (v) out.push(v);
  }
  const inch = n('screenInches'); if (inch) out.push(`${inch}"`);
  const kg = n('capacityKg'); if (kg) out.push(`${kg} kg`);
  const btu = n('capacityBtu'); if (btu) out.push(`${btu.toLocaleString('en-PK')} BTU`);
  const l = n('capacityL'); if (l) out.push(`${l} L`);
  return out;
}
