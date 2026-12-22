import { z } from 'zod';

export const uuidSchema = z.string().uuid();
export const isoDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'YYYY-MM-DD');
export const isoTimestampSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/, 'ISO-8601 UTC with Z');
export const paisaSchema = z.number().int().nonnegative();
export const signedPaisaSchema = z.number().int();
export const bpsSchema = z.number().int().nonnegative();

export const recordPaymentSchema = z
  .object({
    id: uuidSchema,
    planId: uuidSchema,
    amountPaisa: paisaSchema.positive(),
    method: z.enum(['cash', 'bank', 'cheque', 'card', 'other']),
    transactionRef: z.string().min(1).max(64).nullable().optional(),
  })
  .superRefine((val, ctx) => {
    if (val.method !== 'cash' && (val.transactionRef === null || val.transactionRef === undefined)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'transactionRef is required for non-cash methods',
        path: ['transactionRef'],
      });
    }
  });

export type RecordPaymentInput = z.infer<typeof recordPaymentSchema>;
