import { Router } from 'express';
import type { PaymentController } from '../controllers/payment.controller.js';
import type { VerificationController } from '../controllers/verification.controller.js';
import type { PermissionGuard } from '../middlewares/permission.js';
import { validate } from '../middlewares/validate.js';
import { verifyPaymentSchema } from '../validators/schemas.js';

export function paymentRoutes(
  paymentCtrl: PaymentController,
  verificationCtrl: VerificationController,
  guard: PermissionGuard,
): Router {
  const r = Router();
  r.get('/', guard.require('payment.read'), paymentCtrl.list);
  r.post('/', guard.require('payment.create'), paymentCtrl.create);
  r.get('/:id', guard.require('payment.read'), paymentCtrl.findById);
  r.post('/:id/verify', guard.require('payment.verify'), validate(verifyPaymentSchema), verificationCtrl.verify);
  return r;
}
