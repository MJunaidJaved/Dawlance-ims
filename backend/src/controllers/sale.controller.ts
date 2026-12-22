import type { Request, Response } from 'express';
import type { SaleService } from '../services/sale.service.js';

export class SaleController {
  constructor(private readonly service: SaleService) {}

  create = (req: Request, res: Response): void => {
    const b = req.body;
    const input = {
      id: b.id ?? undefined,
      customerId: b.customerId ?? b.customer_id ?? undefined,
      saleType: b.saleType ?? b.sale_type,
      saleDate: b.saleDate ?? b.sale_date,
      planTemplateId: b.planTemplateId ?? b.plan_template_id ?? undefined,
      advanceAmount: b.advanceAmount ?? b.advance_paisa ?? undefined,
      guarantorIds: b.guarantorIds ?? b.guarantor_ids ?? undefined,
      notes: b.notes ?? undefined,
      discountAmount: b.discountAmount ?? b.discount_amount ?? undefined,
      discountApprovedBy: b.discountApprovedBy ?? b.discount_approved_by ?? undefined,
      items: (b.items ?? []).map((it: Record<string, unknown>) => ({
        productId: it.productId ?? it.product_id,
        stockUnitId: it.stockUnitId ?? it.stock_unit_id ?? undefined,
        quantity: it.quantity,
        unitCashPrice: it.unitCashPrice ?? it.unit_cash_price ?? it.unit_sale_price ?? it.unitSalePrice ?? 0,
        unitSalePrice: it.unitSalePrice ?? it.unit_sale_price ?? 0,
        unitCost: it.unitCost ?? it.unit_cost ?? 0,
        lineDiscount: it.lineDiscount ?? it.line_discount ?? 0,
      })),
    };
    const result = this.service.create(input, req.actor!);
    res.status(201).json({ data: result });
  };

  findById = (req: Request, res: Response): void => {
    const sale = this.service.findById(req.params['id']!);
    res.status(200).json({ data: sale });
  };

  list = (req: Request, res: Response): void => {
    const rows = this.service.list(req.actor!.branchId, req.query as Record<string, string>);
    res.status(200).json({ data: rows });
  };
}
