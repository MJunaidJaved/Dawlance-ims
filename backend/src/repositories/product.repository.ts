import type { DbDriver } from '../db/driver.js';
import { AsyncBaseRepository } from './asyncBase.repository.js';
import type { ProductRow, ProductWithStockRow, CatalogDetail } from '../models/product.model.js';
import { localImageUrl } from '../services/catalog-images.js';

export interface ProductPageOpts {
  branchId: string;
  page: number;
  limit: number;
  categoryId?: string | undefined;
  search?: string | undefined;
}

export interface ProductPage {
  rows: ProductWithStockRow[];
  total: number;
}

interface CatalogRow {
  id: string;
  family: string;
  colour: string | null;
  model_code: string | null;
  list_price: number | null;
  original_price: number | null;
  attrs: string | null;
  specs: string | null;
  warranty: string | null;
  thumbnail_url: string | null;
  thumbnail_local: string | null;
  source_url: string | null;
}

function parseJson<T>(s: string | null | undefined, fallback: T): T {
  if (!s) return fallback;
  try { return JSON.parse(s) as T; } catch { return fallback; }
}

type Joined = ProductRow & { thumbnail_local?: string | null };

/** Prefer the bundled photo; fall back to the Cloudinary link. */
function withImage<T extends Joined>(r: T): T {
  const { thumbnail_local, ...rest } = r;
  return {
    ...rest,
    thumbnail_url: localImageUrl(thumbnail_local) ?? r.thumbnail_url ?? null,
  } as unknown as T;
}

const WITH_STOCK = `SELECT p.*, COALESCE(s.qty_on_hand, 0) AS qty_on_hand,
              cp.thumbnail_url AS thumbnail_url, cp.thumbnail_local AS thumbnail_local
       FROM products p
       LEFT JOIN v_stock_on_hand s ON s.product_id = p.id AND s.branch_id = ?
       LEFT JOIN catalog_products cp ON cp.id = p.catalog_product_id`;

export class ProductRepository extends AsyncBaseRepository<ProductRow> {
  protected readonly table = 'products';

  async findAll(driver: DbDriver = this.driver): Promise<ProductRow[]> {
    const rows = await driver.all<Joined>(
      `SELECT p.*, cp.thumbnail_url AS thumbnail_url, cp.thumbnail_local AS thumbnail_local
       FROM products p
       LEFT JOIN catalog_products cp ON cp.id = p.catalog_product_id
       WHERE p.deleted_at IS NULL ORDER BY p.name`,
    );
    return rows.map(withImage);
  }

  async findAllWithStock(branchId: string, driver: DbDriver = this.driver): Promise<ProductWithStockRow[]> {
    const rows = await driver.all<ProductWithStockRow & Joined>(
      `${WITH_STOCK}
       WHERE p.deleted_at IS NULL AND p.is_active = 1
       ORDER BY p.name`,
      [branchId],
    );
    return rows.map(withImage);
  }

  async findPagedWithStock(opts: ProductPageOpts, driver: DbDriver = this.driver): Promise<ProductPage> {
    const { branchId, page, limit, categoryId, search } = opts;
    const offset = (page - 1) * limit;
    const like = search ? `%${search}%` : null;

    // ensure indexes exist (idempotent DDL, portable on both engines)
    await driver.run('CREATE INDEX IF NOT EXISTS idx_products_category_id ON products(category_id)');
    await driver.run('CREATE INDEX IF NOT EXISTS idx_products_is_active ON products(is_active)');
    await driver.run('CREATE INDEX IF NOT EXISTS idx_products_name ON products(name)');
    await driver.run('CREATE INDEX IF NOT EXISTS idx_products_model_code ON products(model_code)');

    // a parent category includes everything inside its sub-categories
    const catClause = categoryId
      ? 'AND (p.category_id = ? OR p.category_id IN (SELECT id FROM categories WHERE parent_id = ?))'
      : '';
    const srchClause = like ? 'AND (p.name LIKE ? OR p.model_code LIKE ?)' : '';

    const baseArgs: unknown[] = [branchId];
    const filterArgs: unknown[] = [];
    if (categoryId) filterArgs.push(categoryId, categoryId);
    if (like) filterArgs.push(like, like);

    const rawRows = await driver.all<ProductWithStockRow & Joined>(
      `${WITH_STOCK}
       WHERE p.deleted_at IS NULL AND p.is_active = 1
       ${catClause} ${srchClause}
       ORDER BY p.name
       LIMIT ? OFFSET ?`,
      [...baseArgs, ...filterArgs, limit, offset],
    );
    const rows = rawRows.map(withImage);

    const totalRow = await driver.get<{ c: number }>(
      `SELECT COUNT(*) AS c FROM products p
       WHERE p.deleted_at IS NULL AND p.is_active = 1
       ${catClause} ${srchClause}`,
      filterArgs,
    );
    const total = Number(totalRow?.c ?? 0);

    return { rows, total };
  }

  findByIdWithStock(id: string, branchId: string, driver: DbDriver = this.driver): Promise<ProductWithStockRow | undefined> {
    return driver
      .get<ProductWithStockRow & Joined>(
        `${WITH_STOCK}
         WHERE p.id = ? AND p.deleted_at IS NULL`,
        [branchId, id],
      )
      .then((row) => (row ? withImage(row) : undefined));
  }

  /** Catalog info (attributes, grouped specs, gallery) for a linked product. */
  async findCatalogDetail(catalogId: string | null | undefined, driver: DbDriver = this.driver): Promise<CatalogDetail | null> {
    if (!catalogId) return null;
    const c = await driver.get<CatalogRow>(
      `SELECT id, family, colour, model_code, list_price, original_price,
              attrs, specs, warranty, thumbnail_url, thumbnail_local, source_url
       FROM catalog_products WHERE id = ?`,
      [catalogId],
    );
    if (!c) return null;

    const images = await driver.all<{ cloud_url: string | null; local_path: string | null }>(
      `SELECT cloud_url, local_path FROM catalog_images
       WHERE catalog_product_id = ? AND kind = 'gallery'
       ORDER BY position`,
      [catalogId],
    );
    const gallery = images
      .map(r => localImageUrl(r.local_path) ?? r.cloud_url)
      .filter((u): u is string => !!u);

    return {
      id: c.id,
      family: c.family,
      colour: c.colour,
      model_code: c.model_code,
      list_price: c.list_price,
      original_price: c.original_price,
      attrs: parseJson(c.attrs, {}),
      specs: parseJson(c.specs, []),
      warranty: parseJson(c.warranty, null),
      thumbnail_url: localImageUrl(c.thumbnail_local) ?? c.thumbnail_url,
      gallery,
      source_url: c.source_url,
    };
  }

  findByCategory(categoryId: string, driver: DbDriver = this.driver): Promise<ProductRow[]> {
    return driver.all<ProductRow>(
      'SELECT * FROM products WHERE category_id = ? AND deleted_at IS NULL ORDER BY name',
      [categoryId],
    );
  }

  findByModelCode(modelCode: string, driver: DbDriver = this.driver): Promise<ProductRow | undefined> {
    return driver.get<ProductRow>(
      'SELECT * FROM products WHERE model_code = ? AND deleted_at IS NULL',
      [modelCode],
    );
  }

  async insert(row: ProductRow, driver: DbDriver = this.driver): Promise<void> {
    await driver.run(
      `INSERT INTO products (id, category_id, brand, model_code, name, is_serialized,
       cost_price, cash_price, min_cash_price, reorder_level, is_active, image_filename,
       created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        row.id, row.category_id, row.brand, row.model_code, row.name,
        row.is_serialized, row.cost_price, row.cash_price, row.min_cash_price,
        row.reorder_level, row.is_active, row.image_filename ?? null,
        row.created_at, row.updated_at,
      ],
    );
  }

  async update(row: ProductRow, driver: DbDriver = this.driver): Promise<void> {
    await driver.run(
      `UPDATE products SET category_id = ?, brand = ?, model_code = ?, name = ?,
       is_serialized = ?, cost_price = ?, cash_price = ?, min_cash_price = ?,
       reorder_level = ?, is_active = ?, image_filename = ?, updated_at = ?
       WHERE id = ?`,
      [
        row.category_id, row.brand, row.model_code, row.name,
        row.is_serialized, row.cost_price, row.cash_price, row.min_cash_price,
        row.reorder_level, row.is_active, row.image_filename ?? null,
        row.updated_at, row.id,
      ],
    );
  }

  async softDelete(id: string, deletedAt: string, driver: DbDriver = this.driver): Promise<void> {
    await driver.run(
      'UPDATE products SET deleted_at = ?, is_active = 0, updated_at = ? WHERE id = ?',
      [deletedAt, deletedAt, id],
    );
  }
}
