import type { InstallmentRepository } from '../repositories/installment.repository.js';
import { NotFoundError } from '../utils/AppError.js';

export class InstallmentService {
  constructor(
    private readonly installmentRepo: InstallmentRepository,
  ) {}

  findPlanById(id: string) {
    const row = this.installmentRepo.findById(id);
    if (!row) throw new NotFoundError('InstallmentPlan', id);
    const schedule = this.installmentRepo.findScheduleByPlan(id);
    return { ...row, schedule };
  }

  findPlansBySale(saleId: string) {
    return this.installmentRepo.findBySale(saleId);
  }

  listPlans(branchId: string) {
    return this.installmentRepo.listPlans(branchId);
  }

  listTemplates() {
    return this.installmentRepo.listTemplates();
  }
}
