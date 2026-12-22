import type { Request, Response } from 'express';
import type { CustomerService } from '../services/customer.service.js';
import type { CustomerRepository } from '../repositories/customer.repository.js';
import type { SaleRepository } from '../repositories/sale.repository.js';
import type { PaymentRepository } from '../repositories/payment.repository.js';
import type { InstallmentRepository } from '../repositories/installment.repository.js';

export class CustomerController {
  constructor(
    private readonly service: CustomerService,
    private readonly customerRepo: CustomerRepository,
    private readonly saleRepo: SaleRepository,
    private readonly paymentRepo: PaymentRepository,
    private readonly installmentRepo: InstallmentRepository,
  ) {}

  create = (req: Request, res: Response): void => {
    const result = this.service.create(req.body, req.actor!);
    res.status(201).json({ data: result });
  };

  findById = (req: Request, res: Response): void => {
    const customer = this.customerRepo.findByIdFull(req.params['id']!);
    if (!customer) { res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Customer not found' } }); return; }
    res.status(200).json({ data: customer });
  };

  search = (req: Request, res: Response): void => {
    const q = String(req.query['q'] ?? '');
    if (q.trim().length > 0) {
      const results = this.service.search(q);
      res.status(200).json({ data: results });
      return;
    }
    // Full list with computed stats for the customer list page
    const filter = String(req.query['filter'] ?? '');
    let rows = this.customerRepo.listAll();
    if (filter === 'credit') rows = rows.filter(c => c.balance > 0);
    else if (filter === 'installment') rows = rows.filter(c => c.active_installments > 0);
    else if (filter === 'overdue') rows = rows.filter(c => c.has_overdue === 1);
    res.status(200).json({ data: rows });
  };

  getSales = (req: Request, res: Response): void => {
    const rows = this.saleRepo.findByCustomer(req.params['id']!);
    res.status(200).json({ data: rows });
  };

  getPayments = (req: Request, res: Response): void => {
    const rows = this.paymentRepo.findByCustomer(req.params['id']!);
    res.status(200).json({ data: rows });
  };

  getLedger = (req: Request, res: Response): void => {
    const rows = this.customerRepo.ledger(req.params['id']!);
    res.status(200).json({ data: rows });
  };

  getInstallments = (req: Request, res: Response): void => {
    const plans = this.installmentRepo.findByCustomer(req.params['id']!);
    const withSchedules = plans.map(plan => ({
      ...plan,
      schedule: this.installmentRepo.findScheduleByPlan(plan.id),
    }));
    res.status(200).json({ data: withSchedules });
  };
}
