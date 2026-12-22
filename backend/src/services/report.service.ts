import type { ReportRepository } from '../repositories/report.repository.js';

export class ReportService {
  constructor(private readonly reportRepo: ReportRepository) {}

  customerBalances() {
    return this.reportRepo.customerBalances();
  }

  salesReport(branchId: string, from: string, to: string) {
    return this.reportRepo.salesReport(branchId, from, to);
  }

  stockOnHand(branchId: string) {
    return this.reportRepo.stockOnHand(branchId);
  }
}
