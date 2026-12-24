import { z } from 'zod';

const uuid = z.string().min(1);
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Must be YYYY-MM-DD');
const posInt = z.number().int().positive();
const nonNegInt = z.number().int().nonnegative();

const nullToUndef = (v: string | null | undefined): string | undefined => v ?? undefined;
const nullToUndefNum = (v: number | null | undefined): number | undefined => v ?? undefined;

export const createSaleSchema = z.object({
  id: uuid.optional(),
  customerId: uuid.nullish().transform(nullToUndef),
  saleType: z.enum(['cash', 'credit', 'installment', 'bank_installment']),
  saleDate: isoDate,
  planTemplateId: uuid.nullish().transform(nullToUndef),
  advanceAmount: nonNegInt.optional(),
  guarantorIds: z.array(uuid).optional(),
  notes: z.string().max(2000).nullish().transform(nullToUndef),
  discountAmount: nonNegInt.optional(),
  discountApprovedBy: uuid.nullish().transform(nullToUndef),
  paymentMethod: z.enum(['cash', 'bank', 'jazzcash', 'easypaisa', 'bank_card']).optional(),
  amountTendered: nonNegInt.optional(),
  transactionRef: z.string().min(1).max(100).nullish().transform(nullToUndef),
  items: z.array(z.object({
    productId: uuid,
    stockUnitId: uuid.nullish().transform(nullToUndef),
    quantity: posInt,
    unitCashPrice: nonNegInt,
    unitSalePrice: nonNegInt,
    unitCost: nonNegInt,
    lineDiscount: nonNegInt.optional().default(0),
  })).min(1, 'Sale must have at least one item'),
});

export const createPaymentSchema = z.object({
  id: uuid.optional(),
  customerId: uuid.nullish().transform(nullToUndef),
  saleId: uuid.nullish().transform(nullToUndef),
  planId: uuid.nullish().transform(nullToUndef),
  purpose: z.enum(['cash_sale', 'advance', 'installment', 'credit', 'late_fee', 'early_settlement', 'bank_installment_settlement']),
  method: z.enum(['cash', 'bank', 'jazzcash', 'easypaisa', 'bank_card']),
  amount: posInt,
  paymentAccountId: uuid.nullish().transform(nullToUndef),
  transactionRef: z.string().min(1).max(100).nullish().transform(nullToUndef),
  payerName: z.string().max(200).nullish().transform(nullToUndef),
  payerNumber: z.string().max(20).nullish().transform(nullToUndef),
  notes: z.string().max(2000).nullish().transform(nullToUndef),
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
  supplierInvoiceNo: z.string().max(100).nullish().transform(nullToUndef),
  notes: z.string().max(2000).nullish().transform(nullToUndef),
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
  fatherOrHusband: z.string().max(200).nullish().transform(nullToUndef),
  cnic: z.string().regex(/^\d{13}$/, 'CNIC must be 13 digits').nullish().transform(nullToUndef),
  phone: z.string().min(1, 'Phone is required').max(20),
  phoneAlt: z.string().max(20).nullish().transform(nullToUndef),
  address: z.string().max(500).nullish().transform(nullToUndef),
  workAddress: z.string().max(500).nullish().transform(nullToUndef),
  occupation: z.string().max(100).nullish().transform(nullToUndef),
  monthlyIncome: nonNegInt.nullish().transform(nullToUndefNum),
  creditLimit: nonNegInt.nullish().transform(nullToUndefNum),
  notes: z.string().max(2000).nullish().transform(nullToUndef),
});

export const sendTransferSchema = z.object({
  id: uuid.optional(),
  toBranchId: uuid,
  notes: z.string().max(2000).nullish().transform(nullToUndef),
  items: z.array(z.object({
    productId: uuid,
    stockUnitId: uuid.nullish().transform(nullToUndef),
    quantity: posInt,
  })).min(1, 'Transfer must have at least one item'),
});

export function validateBody<O, D extends z.ZodTypeDef, I>(schema: z.ZodType<O, D, I>, body: unknown): O {
  const result = schema.safeParse(body);
  if (!result.success) {
    const msg = result.error.issues.map(i => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new ValidationError('VALIDATION_ERROR', msg);
  }
  return result.data;
}

import { ValidationError } from '../utils/AppError.js';

export const createSaleReturnSchema = z.object({
  saleId: uuid,
  returnDate: isoDate,
  reason: z.string().trim().min(3, 'Give a reason').max(500),
  refundAmount: nonNegInt,
  refundMethod: z.enum(['cash', 'bank', 'jazzcash', 'easypaisa', 'adjust_balance']).optional(),
  items: z.array(z.object({
    saleItemId: uuid,
    quantity: posInt,
    condition: z.enum(['good', 'damaged']),
  })).min(1, 'Select at least one item to return'),
});

export const createClosingSchema = z.object({
  businessDate: isoDate,
  openingCash: nonNegInt,
  countedCash: nonNegInt,
  explanation: z.string().trim().max(500).optional(),
});

export const verifyPaymentSchema = z.object({
  decision: z.enum(['verified', 'rejected']),
  reason: z.string().max(500).nullish().transform(nullToUndef),
});

/** A product's selling price and cost price are always above zero: reports and profit are meaningless otherwise. */
const productPrice = z.number().int().positive().max(2_000_000_000);

export const createProductSchema = z.object({
  categoryId: uuid,
  brand: z.string().trim().min(1).max(100).optional(),
  modelCode: z.string().trim().min(1).max(100),
  name: z.string().trim().min(1).max(300),
  isSerialized: z.boolean().optional(),
  costPrice: productPrice,
  cashPrice: productPrice,
  minCashPrice: nonNegInt.nullish(),
  reorderLevel: nonNegInt.optional(),
  imageFilename: z.string().max(300).nullish(),
});

export const updateProductSchema = z.object({
  categoryId: uuid.optional(),
  brand: z.string().trim().min(1).max(100).optional(),
  modelCode: z.string().trim().min(1).max(100).optional(),
  name: z.string().trim().min(1).max(300).optional(),
  isSerialized: z.boolean().optional(),
  costPrice: productPrice.optional(),
  cashPrice: productPrice.optional(),
  minCashPrice: nonNegInt.nullish(),
  reorderLevel: nonNegInt.optional(),
  isActive: z.boolean().optional(),
  imageFilename: z.string().max(300).nullish(),
});
