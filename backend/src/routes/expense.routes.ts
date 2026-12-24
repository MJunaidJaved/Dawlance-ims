import { Router } from 'express';
import { z } from 'zod';
import type { ExpenseController } from '../controllers/expense.controller.js';
import type { PermissionGuard } from '../middlewares/permission.js';
import { asyncRoute } from '../middlewares/asyncRoute.js';
import { validate } from '../middlewares/validate.js';
import { isIsoDate } from '../utils/dateRange.js';

const createExpenseSchema = z.object({
  expenseDate: z.string().refine(isIsoDate, 'Must be a real date (YYYY-MM-DD)'),
  category: z.string().trim().min(1).max(60),
  description: z.string().trim().max(300).nullish(),
  amount: z.number().int().positive().max(2_000_000_000),
  paidFromCash: z.boolean(),
});

const voidExpenseSchema = z.object({ reason: z.string().trim().min(3).max(300) });

export function expenseRoutes(ctrl: ExpenseController, guard: PermissionGuard): Router {
  const r = Router();
  r.get('/', guard.require('report.read'), asyncRoute(ctrl.report));
  r.post('/', guard.require('closing.create'), validate(createExpenseSchema), asyncRoute(ctrl.create));
  // voiding is a correction: owner-only, same as other reversals
  r.post('/:id/void', guard.require('reversal.create'), validate(voidExpenseSchema), asyncRoute(ctrl.void));
  return r;
}
