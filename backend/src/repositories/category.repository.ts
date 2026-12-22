import type { DbDriver } from '../db/driver.js';
import { AsyncBaseRepository } from './asyncBase.repository.js';
import type { CategoryRow } from '../models/category.model.js';

export class CategoryRepository extends AsyncBaseRepository<CategoryRow> {
  protected readonly table = 'categories';

  findAll(driver: DbDriver = this.driver): Promise<CategoryRow[]> {
    return driver.all<CategoryRow>(
      'SELECT * FROM categories WHERE deleted_at IS NULL ORDER BY name',
    );
  }

  findByName(name: string, driver: DbDriver = this.driver): Promise<CategoryRow | undefined> {
    return driver.get<CategoryRow>(
      'SELECT * FROM categories WHERE name = ? AND deleted_at IS NULL',
      [name],
    );
  }

  async insert(row: CategoryRow, driver: DbDriver = this.driver): Promise<void> {
    await driver.run(
      `INSERT INTO categories (id, name, parent_id, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?)`,
      [row.id, row.name, row.parent_id, row.created_at, row.updated_at],
    );
  }

  async update(row: CategoryRow, driver: DbDriver = this.driver): Promise<void> {
    await driver.run(
      `UPDATE categories SET name = ?, parent_id = ?, updated_at = ? WHERE id = ?`,
      [row.name, row.parent_id, row.updated_at, row.id],
    );
  }

  async softDelete(id: string, deletedAt: string, driver: DbDriver = this.driver): Promise<void> {
    await driver.run(
      'UPDATE categories SET deleted_at = ?, updated_at = ? WHERE id = ?',
      [deletedAt, deletedAt, id],
    );
  }
}
