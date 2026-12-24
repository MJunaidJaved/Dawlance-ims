import { z } from 'zod';

const uuid = z.string().min(1);
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Must be YYYY-MM-DD');
const posInt = z.number().int().positive();
const nonNegInt = z.number().int().nonnegative();

export const createSaleSchema = z.object({
  id: uuid.optional(),
  customerId: uuid.optional().nullable(),
  saleType: z.enum(['cash', 'credit', 'installment', 'bank_installment']),
  saleDate: isoDate,
  planTemplateId: uuid.optional().nullable(),
  advanceAmount: nonNegInt.optional(),
  guarantorIds: z.array(uuid).optional(),
  notes: z.string().max(2000).optional().nullable(),
  discountAmount: nonNegInt.optional(),
  discountApprovedBy: uuid.optional().nullable(),
  items: z.array(z.object({
    productId: uuid,
    stockUnitId: uuid.optional().nullable(),
    quantity: posInt,
    unitCashPrice: nonNegInt,
    unitSalePrice: nonNegInt,
    unitCost: nonNegInt,
    lineDiscount: nonNegInt.optional().default(0),
  })).min(1, 'Sale must have at least one item'),
});

export const createPaymentSchema = z.object({
  id: uuid.optional(),
  customerId: uuid.optional().nullable(),
  saleId: uuid.optional().nullable(),
  planId: uuid.optional().nullable(),
  purpose: z.enum(['cash_sale', 'advance', 'installment', 'credit', 'late_fee', 'early_settlement', 'bank_installment_settlement']),
  method: z.enum(['cash', 'bank', 'jazzcash', 'easypaisa', 'bank_card']),
  amount: posInt,
  paymentAccountId: uuid.optional().nullable(),
  transactionRef: z.string().min(1).max(100).optional().nullable(),
  payerName: z.string().max(200).optional().nullable(),
  payerNumber: z.string().max(20).optional().nullable(),
  notes: z.string().max(2000).optional().nullable(),
}).superRefine((val, ctx) => {
  if (val.method !== 'cash' && !val.transactionRef) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'Transaction reference required for non-cash payments',
      path: ['transactionRef'],
    });
  }
});

export const createPurchaseSchema = z.object({
  id: uuid.optional(),
  supplierId: uuid,
  purchaseDate: isoDate,
  supplierInvoiceNo: z.string().max(100).optional().nullable(),
  notes: z.string().max(2000).optional().nullable(),
  items: z.array(z.object({
    productId: uuid,
    quantity: posInt,
    unitCost: posInt,
    serialNos: z.array(z.string().min(1).max(100)).optional(),
  })).min(1, 'Purchase must have at least one item'),
});

export const createCustomerSchema = z.object({
  id: uuid.optional(),
  fullName: z.string().min(1, 'Name is required').max(200),
  fatherOrHusband: z.string().max(200).optional().nullable(),
  cnic: z.string().regex(/^\d{13}$/, 'CNIC must be 13 digits').optional().nullable(),
  phone: z.string().min(1, 'Phone is required').max(20),
  phoneAlt: z.string().max(20).optional().nullable(),
  address: z.string().max(500).optional().nullable(),
  workAddress: z.string().max(500).optional().nullable(),
  occupation: z.string().max(100).optional().nullable(),
  monthlyIncome: nonNegInt.optional().nullable(),
  creditLimit: nonNegInt.optional().nullable(),
  notes: z.string().max(2000).optional().nullable(),
});

export const sendTransferSchema = z.object({
  id: uuid.optional(),
  toBranchId: uuid,
  notes: z.string().max(2000).optional().nullable(),
  items: z.array(z.object({
    productId: uuid,
    stockUnitId: uuid.optional().nullable(),
    quantity: posInt,
  })).min(1, 'Transfer must have at least one item'),
});

export function validateBody<T>(schema: z.ZodSchema<T>, body: unknown): T {
  const result = schema.safeParse(body);
  if (!result.success) {
    const msg = result.error.issues.map(i => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new ValidationError('VALIDATION_ERROR', msg);
  }
  return result.data;
}

import { ValidationError } from '../utils/AppError.js';
