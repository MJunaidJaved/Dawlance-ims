import type { PgPool } from '../db/pool.js';
import type { ConflictRepository, ConflictInput } from '../repositories/conflict.repository.js';
import type { ConflictDetector } from './detectors/index.js';
import {
  UnitSoldTwiceDetector,
  DuplicateTransactionRefDetector,
  DuplicateCustomerCnicDetector,
  OverpaymentDetector,
  CreditLimitExceededDetector,
  NegativeStockDetector,
  ClockSkewDetector,
  MasterDataEditDetector,
} from './detectors/index.js';

export class ConflictService {
  private readonly detectors: ConflictDetector[];

  constructor(
    pool: PgPool,
    private readonly conflictRepo: ConflictRepository,
  ) {
    this.detectors = [
      new UnitSoldTwiceDetector(pool),
      new DuplicateTransactionRefDetector(pool),
      new DuplicateCustomerCnicDetector(pool),
      new OverpaymentDetector(pool),
      new CreditLimitExceededDetector(pool),
      new NegativeStockDetector(pool),
      new ClockSkewDetector(pool),
      new MasterDataEditDetector(pool),
    ];
  }

  async runAll(tableName: string, recordId: string, deviceId: string): Promise<ConflictInput[]> {
    const found: ConflictInput[] = [];

    for (const detector of this.detectors) {
      try {
        const conflict = await detector.detect(tableName, recordId, deviceId);
        if (conflict) {
          const exists = await this.conflictRepo.findByTypeAndRecords(
            conflict.conflictType,
            conflict.recordIds,
          );
          if (!exists) {
            await this.conflictRepo.insert(conflict);
            found.push(conflict);
          }
        }
      } catch {
        // detector failure must not block sync
      }
    }

    return found;
  }
}
