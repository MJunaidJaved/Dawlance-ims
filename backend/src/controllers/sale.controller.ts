import type { Request, Response } from 'express';
import type { SaleService } from '../services/sale.service.js';
import { createSaleSchema, validateBody } from '../validators/schemas.js';

export class SaleController {
  constructor(private readonly service: SaleService) {}

  create = (req: Request, res: Response): void => {
    const b = req.body;
    const raw = {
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
      paymentMethod: b.paymentMethod ?? b.payment_method ?? undefined,
      amountTendered: b.amountTendered ?? b.amount_tendered ?? undefined,
      transactionRef: b.transactionRef ?? b.transaction_ref ?? undefined,
      items: (b.items ?? []).map((it: Record<string, unknown>) => ({
        productId: it.productId ?? it.product_id,
        stockUnitId: it.stockUnitId ?? it.stock_unit_id ?? undefined,
        quantity: Number(it.quantity),
        unitCashPrice: Number(it.unitCashPrice ?? it.unit_cash_price ?? it.unit_sale_price ?? it.unitSalePrice ?? 0),
        unitSalePrice: Number(it.unitSalePrice ?? it.unit_sale_price ?? 0),
        unitCost: Number(it.unitCost ?? it.unit_cost ?? 0),
        lineDiscount: Number(it.lineDiscount ?? it.line_discount ?? 0),
      })),
    };
    const input = validateBody(createSaleSchema, raw);
    const { paymentMethod, amountTendered, transactionRef, ...sale } = input;
    const result = this.service.create({
      ...sale,
      ...(paymentMethod ? { payment: { method: paymentMethod, tenderedAmount: amountTendered, transactionRef } } : amountTendered !== undefined ? { payment: { method: 'cash' as const, tenderedAmount: amountTendered } } : {}),
    }, req.actor!);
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
