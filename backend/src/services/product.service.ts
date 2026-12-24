import type { ProductRepository, ProductPageOpts } from '../repositories/product.repository.js';
import type { CategoryRepository } from '../repositories/category.repository.js';
import type { AsyncAuditWriter } from './asyncAudit.writer.js';
import type { AsyncUnitOfWork } from '../db/asyncTransaction.js';
import type { IdGenerator } from '../utils/id.js';
import type { Clock } from '../utils/dates.js';
import type { Actor } from '../types/express.js';
import { NotFoundError, ConflictError, ValidationError } from '../utils/AppError.js';

function requirePositivePrices(cost: number, cash: number): void {
  if (!(cost > 0) || !(cash > 0)) throw new ValidationError('PRICE_REQUIRED', 'Selling price and cost price must both be more than zero');
}

interface CreateProductInput {
  readonly categoryId: string;
  readonly brand?: string | undefined;
  readonly modelCode: string;
  readonly name: string;
  readonly isSerialized?: boolean | undefined;
  readonly costPrice: number;
  readonly cashPrice: number;
  readonly minCashPrice?: number | null | undefined;
  readonly reorderLevel?: number | undefined;
  readonly imageFilename?: string | null | undefined;
}

interface UpdateProductInput {
  readonly categoryId?: string | undefined;
  readonly brand?: string | undefined;
  readonly modelCode?: string | undefined;
  readonly name?: string | undefined;
  readonly isSerialized?: boolean | undefined;
  readonly costPrice?: number | undefined;
  readonly cashPrice?: number | undefined;
  readonly minCashPrice?: number | null | undefined;
  readonly reorderLevel?: number | undefined;
  readonly isActive?: boolean | undefined;
  readonly imageFilename?: string | null | undefined;
}

export class ProductService {
  constructor(
    private readonly repo: ProductRepository,
    private readonly categoryRepo: CategoryRepository,
    private readonly audit: AsyncAuditWriter,
    private readonly uow: AsyncUnitOfWork,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
  ) {}

  async create(input: CreateProductInput, actor: Actor): Promise<{ id: string }> {
    const cat = await this.categoryRepo.findById(input.categoryId);
    if (!cat || cat.deleted_at !== null) throw new NotFoundError('Category', input.categoryId);

    const dup = await this.repo.findByModelCode(input.modelCode);
    if (dup) throw new ConflictError('MODEL_CODE_TAKEN', `Model code "${input.modelCode}" already exists`);

    requirePositivePrices(input.costPrice, input.cashPrice);
    const now = this.clock.nowIso();
    const id = this.ids.next();
    const row = {
      id,
      category_id: input.categoryId,
      brand: input.brand ?? 'Dawlance',
      model_code: input.modelCode,
      name: input.name,
      is_serialized: input.isSerialized === false ? 0 : 1,
      cost_price: input.costPrice,
      cash_price: input.cashPrice,
      min_cash_price: input.minCashPrice ?? null,
      reorder_level: input.reorderLevel ?? 0,
      is_active: 1,
      image_filename: input.imageFilename ?? null,
      product_type: null,
      capacity: null,
      inverter_type: null,
      credit_price: null,
      original_price: null,
      warranty: null,
      card_discount: null,
      description: null,
      specs: null,
      url: null,
      created_at: now,
      updated_at: now,
      deleted_at: null,
    };

    await this.uow.run(async (tx) => {
      await this.repo.insert(row, tx);
      await this.audit.write({
        tableName: 'products',
        recordId: id,
        action: 'insert',
        newValues: row as unknown as Record<string, unknown>,
        userId: actor.userId,
        deviceId: actor.deviceId,
      }, tx);
    });

    return { id };
  }

  async update(id: string, input: UpdateProductInput, actor: Actor): Promise<void> {
    const existing = await this.repo.findById(id);
    if (!existing || existing.deleted_at !== null) throw new NotFoundError('Product', id);

    if (input.categoryId !== undefined) {
      const cat = await this.categoryRepo.findById(input.categoryId);
      if (!cat || cat.deleted_at !== null) throw new NotFoundError('Category', input.categoryId);
    }

    if (input.modelCode !== undefined && input.modelCode !== existing.model_code) {
      const dup = await this.repo.findByModelCode(input.modelCode);
      if (dup) throw new ConflictError('MODEL_CODE_TAKEN', `Model code "${input.modelCode}" already exists`);
    }

    requirePositivePrices(input.costPrice ?? existing.cost_price, input.cashPrice ?? existing.cash_price);
    const now = this.clock.nowIso();
    const updated = {
      ...existing,
      category_id: input.categoryId ?? existing.category_id,
      brand: input.brand ?? existing.brand,
      model_code: input.modelCode ?? existing.model_code,
      name: input.name ?? existing.name,
      is_serialized: input.isSerialized !== undefined ? (input.isSerialized ? 1 : 0) : existing.is_serialized,
      cost_price: input.costPrice ?? existing.cost_price,
      cash_price: input.cashPrice ?? existing.cash_price,
      min_cash_price: input.minCashPrice !== undefined ? input.minCashPrice : existing.min_cash_price,
      reorder_level: input.reorderLevel ?? existing.reorder_level,
      is_active: input.isActive !== undefined ? (input.isActive ? 1 : 0) : existing.is_active,
      image_filename: input.imageFilename !== undefined ? input.imageFilename : existing.image_filename,
      updated_at: now,
    };

    await this.uow.run(async (tx) => {
      await this.repo.update(updated, tx);
      await this.audit.write({
        tableName: 'products',
        recordId: id,
        action: 'update',
        oldValues: existing as unknown as Record<string, unknown>,
        newValues: updated as unknown as Record<string, unknown>,
        userId: actor.userId,
        deviceId: actor.deviceId,
      }, tx);
    });
  }

  async softDelete(id: string, actor: Actor): Promise<void> {
    const existing = await this.repo.findById(id);
    if (!existing || existing.deleted_at !== null) throw new NotFoundError('Product', id);

    const now = this.clock.nowIso();
    await this.uow.run(async (tx) => {
      await this.repo.softDelete(id, now, tx);
      await this.audit.write({
        tableName: 'products',
        recordId: id,
        action: 'soft_delete',
        oldValues: existing as unknown as Record<string, unknown>,
        userId: actor.userId,
        deviceId: actor.deviceId,
      }, tx);
    });
  }

  findAll() { return this.repo.findAll(); }

  findAllWithStock(branchId: string) {
    return this.repo.findAllWithStock(branchId);
  }

  async findPagedWithStock(opts: Omit<ProductPageOpts, 'branchId'> & { branchId: string }) {
    const limit = Math.min(opts.limit ?? 50, 100);
    const page = Math.max(opts.page ?? 1, 1);
    const { rows, total } = await this.repo.findPagedWithStock({ ...opts, page, limit });
    const totalPages = Math.ceil(total / limit);
    return {
      products: rows,
      pagination: { page, limit, total, totalPages, hasMore: page < totalPages },
    };
  }

  async findById(id: string) {
    const row = await this.repo.findById(id);
    if (!row || row.deleted_at !== null) throw new NotFoundError('Product', id);
    return row;
  }

  async findByIdWithStock(id: string, branchId: string) {
    const row = await this.repo.findByIdWithStock(id, branchId);
    if (!row || row.deleted_at !== null) throw new NotFoundError('Product', id);
    return { ...row, catalog: await this.repo.findCatalogDetail(row.catalog_product_id) };
  }

  findByCategory(categoryId: string) {
    return this.repo.findByCategory(categoryId);
  }
}
