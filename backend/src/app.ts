import express, { type Express, type Request, type Response } from 'express';
import type { Db } from './db/connection.js';
import type { DbDriver } from './db/driver.js';
import { SqliteDriver } from './db/sqliteDriver.js';
import { AsyncUnitOfWork } from './db/asyncTransaction.js';
import { UnitOfWork } from './db/transaction.js';
import { loadConfig } from './config/index.js';
import { UuidV7Generator, type IdGenerator } from './utils/id.js';
import { SystemClock, type Clock } from './utils/dates.js';
import { JsonLogger, type Logger } from './utils/logger.js';
import { Pbkdf2Hasher, type PasswordHasher } from './utils/password.js';
import { buildErrorHandler } from './middlewares/errorHandler.js';
import { buildAuthMiddleware } from './middlewares/auth.js';
import { PermissionGuard } from './middlewares/permission.js';
import { RoleRepository } from './repositories/role.repository.js';
import { UserRepository } from './repositories/user.repository.js';
import { BranchRepository } from './repositories/branch.repository.js';
import { DeviceRepository } from './repositories/device.repository.js';
import { SettingRepository } from './repositories/setting.repository.js';
import { AuditRepository } from './repositories/audit.repository.js';
import { AsyncAuditRepository } from './repositories/asyncAudit.repository.js';
import { AsyncAuditWriter } from './services/asyncAudit.writer.js';
import { AuthUserRepository, AuthRoleRepository, AuthDeviceRepository } from './repositories/authLookup.repository.js';
import { CategoryRepository } from './repositories/category.repository.js';
import { ProductRepository } from './repositories/product.repository.js';
import { SupplierRepository } from './repositories/supplier.repository.js';
import { DocSequenceRepository } from './repositories/docSequence.repository.js';
import { PurchaseRepository } from './repositories/purchase.repository.js';
import { InventoryRepository } from './repositories/inventory.repository.js';
import { TransferRepository } from './repositories/transfer.repository.js';
import { CustomerRepository } from './repositories/customer.repository.js';
import { GuarantorRepository } from './repositories/guarantor.repository.js';
import { PlanTemplateRepository } from './repositories/planTemplate.repository.js';
import { SaleRepository } from './repositories/sale.repository.js';
import { InstallmentRepository } from './repositories/installment.repository.js';
import { PaymentRepository } from './repositories/payment.repository.js';
import { VerificationRepository } from './repositories/verification.repository.js';
import { ReversalRepository } from './repositories/reversal.repository.js';
import { AdjustmentRepository } from './repositories/adjustment.repository.js';
import { SaleReturnRepository } from './repositories/saleReturn.repository.js';
import { RepossessionRepository } from './repositories/repossession.repository.js';
import { ClosingRepository } from './repositories/closing.repository.js';
import { DataImportRepository } from './repositories/dataImport.repository.js';
import { AttachmentRepository } from './repositories/attachment.repository.js';
import { ReportRepository } from './repositories/report.repository.js';
import { AnalyticsRepository } from './repositories/analytics.repository.js';
import { AnalyticsService } from './services/analytics.service.js';
import { AnalyticsController } from './controllers/analytics.controller.js';
import { ExpenseRepository } from './repositories/expense.repository.js';
import { ExpenseService } from './services/expense.service.js';
import { ExpenseController } from './controllers/expense.controller.js';
import { BackupController } from './controllers/backup.controller.js';
import { SyncController } from './controllers/sync.controller.js';
import { SyncService } from './services/sync.service.js';
import { SyncRepository } from './repositories/sync.repository.js';
import { SyncRuntime, SyncCredentialsStore } from './sync/runtime.js';
import { SyncSetupService } from './services/syncSetup.service.js';
import { SyncSetupController } from './controllers/syncSetup.controller.js';
import type { BackupService } from './backup/backup.service.js';
import { AuthService } from './services/auth.service.js';
import { RoleService } from './services/role.service.js';
import { UserService } from './services/user.service.js';
import { BranchService } from './services/branch.service.js';
import { DeviceService } from './services/device.service.js';
import { SettingService } from './services/setting.service.js';
import { SettingsResolver } from './services/settings.resolver.js';
import { AuditWriter } from './services/audit.writer.js';
import { CategoryService } from './services/category.service.js';
import { ProductService } from './services/product.service.js';
import { SupplierService } from './services/supplier.service.js';
import { PurchaseService } from './services/purchase.service.js';
import { InventoryService } from './services/inventory.service.js';
import { TransferService } from './services/transfer.service.js';
import { CustomerService } from './services/customer.service.js';
import { GuarantorService } from './services/guarantor.service.js';
import { PlanTemplateService } from './services/planTemplate.service.js';
import { SaleService } from './services/sale.service.js';
import { InstallmentService } from './services/installment.service.js';
import { PaymentService } from './services/payment.service.js';
import { VerificationService } from './services/verification.service.js';
import { ReversalService } from './services/reversal.service.js';
import { AdjustmentService } from './services/adjustment.service.js';
import { SaleReturnService } from './services/saleReturn.service.js';
import { RepossessionService } from './services/repossession.service.js';
import { ClosingService } from './services/closing.service.js';
import { DataImportService } from './services/dataImport.service.js';
import { AttachmentService } from './services/attachment.service.js';
import { ReportService } from './services/report.service.js';
import { AuthController } from './controllers/auth.controller.js';
import { RoleController } from './controllers/role.controller.js';
import { UserController } from './controllers/user.controller.js';
import { BranchController } from './controllers/branch.controller.js';
import { DeviceController } from './controllers/device.controller.js';
import { SettingController } from './controllers/setting.controller.js';
import { CategoryController } from './controllers/category.controller.js';
import { ProductController } from './controllers/product.controller.js';
import { SupplierController } from './controllers/supplier.controller.js';
import { PurchaseController } from './controllers/purchase.controller.js';
import { InventoryController } from './controllers/inventory.controller.js';
import { TransferController } from './controllers/transfer.controller.js';
import { CustomerController } from './controllers/customer.controller.js';
import { GuarantorController } from './controllers/guarantor.controller.js';
import { PlanTemplateController } from './controllers/planTemplate.controller.js';
import { SaleController } from './controllers/sale.controller.js';
import { InstallmentController } from './controllers/installment.controller.js';
import { PaymentController } from './controllers/payment.controller.js';
import { VerificationController } from './controllers/verification.controller.js';
import { ReversalController } from './controllers/reversal.controller.js';
import { AdjustmentController } from './controllers/adjustment.controller.js';
import { SaleReturnController } from './controllers/saleReturn.controller.js';
import { RepossessionController } from './controllers/repossession.controller.js';
import { ClosingController } from './controllers/closing.controller.js';
import { DataImportController } from './controllers/dataImport.controller.js';
import { AttachmentController } from './controllers/attachment.controller.js';
import { ReportController } from './controllers/report.controller.js';
import { buildRoutes } from './routes/index.js';
import { seedCatalog } from './data/seed-catalog.js';
import { mountCatalogImages } from './services/catalog-images.js';

export interface AppDeps {
  readonly db: Db;
  readonly logger?: Logger | undefined;
  readonly clock?: Clock | undefined;
  readonly ids?: IdGenerator | undefined;
  readonly passwordHasher?: PasswordHasher | undefined;
  /**
   * Dual-driver pilot only (auth, categories, products). Omit for the
   * desktop/test path — defaults to a SqliteDriver wrapping `db`. The
   * website deploy (backend/api/index.ts) passes a PostgresDriver here so
   * those three verticals talk to Supabase directly instead of the SQLite
   * file; every other repository below still binds to `db` unchanged.
   */
  readonly driver?: DbDriver | undefined;
  readonly jwtSecret?: string | undefined;
  /** Branch-PC (SQLite) only. Omitted on the web deploy, where the cloud database is backed up by its host. */
  readonly backupService?: BackupService | undefined;
  /** Runs the sync loop; it has a scheduler only once this PC is connected to the website (or CLOUD_URL is set). */
  readonly syncRuntime?: SyncRuntime | undefined;
}

export interface AppContext {
  readonly db: Db;
  readonly uow: UnitOfWork;
  readonly clock: Clock;
  readonly ids: IdGenerator;
  readonly logger: Logger;
  readonly authService: AuthService;
  readonly settingsResolver: SettingsResolver;
  readonly guard: PermissionGuard;
  readonly auditWriter: AuditWriter;
}

export function createApp(deps: AppDeps): { app: Express; ctx: AppContext } {
  const logger = deps.logger ?? new JsonLogger();
  const clock = deps.clock ?? new SystemClock();
  const ids = deps.ids ?? new UuidV7Generator();
  const passwordHasher = deps.passwordHasher ?? new Pbkdf2Hasher();
  const jwtSecret = deps.jwtSecret ?? loadConfig().JWT_SECRET;
  const uow = new UnitOfWork(deps.db);

  // Dual-driver pilot slice (auth, categories, products) — see AppDeps.driver doc above.
  const driver: DbDriver = deps.driver ?? new SqliteDriver(deps.db);
  const asyncUow = new AsyncUnitOfWork(driver);
  const asyncAuditRepo = new AsyncAuditRepository(driver);
  const asyncAuditWriter = new AsyncAuditWriter(asyncAuditRepo, ids, clock);
  const authUserRepo = new AuthUserRepository(driver);
  const authRoleRepo = new AuthRoleRepository(driver);
  const syncCredentials = new SyncCredentialsStore(deps.db);
  const syncRuntime = deps.syncRuntime ?? new SyncRuntime(deps.db, logger, syncCredentials);
  const authDeviceRepo = new AuthDeviceRepository(driver, () => syncCredentials.get()?.deviceId);

  // Repositories
  const roleRepo = new RoleRepository(deps.db);
  const userRepo = new UserRepository(deps.db);
  const branchRepo = new BranchRepository(deps.db);
  const deviceRepo = new DeviceRepository(deps.db);
  const settingRepo = new SettingRepository(deps.db);
  const auditRepo = new AuditRepository(deps.db);
  const categoryRepo = new CategoryRepository(driver);
  const productRepo = new ProductRepository(driver);
  const supplierRepo = new SupplierRepository(deps.db);
  const docSeqRepo = new DocSequenceRepository(deps.db);
  const purchaseRepo = new PurchaseRepository(deps.db);
  const inventoryRepo = new InventoryRepository(deps.db);
  const transferRepo = new TransferRepository(deps.db);
  const customerRepo = new CustomerRepository(deps.db);
  const guarantorRepo = new GuarantorRepository(deps.db);
  const planTemplateRepo = new PlanTemplateRepository(deps.db);
  const saleRepo = new SaleRepository(deps.db);
  const installmentRepo = new InstallmentRepository(deps.db);
  const paymentRepo = new PaymentRepository(deps.db);
  const verificationRepo = new VerificationRepository(deps.db);
  const reversalRepo = new ReversalRepository(deps.db);
  const adjustmentRepo = new AdjustmentRepository(deps.db);
  const saleReturnRepo = new SaleReturnRepository(deps.db);
  const repossessionRepo = new RepossessionRepository(deps.db);
  const closingRepo = new ClosingRepository(deps.db);
  const dataImportRepo = new DataImportRepository(deps.db);
  const attachmentRepo = new AttachmentRepository(deps.db);
  const reportRepo = new ReportRepository(deps.db);
  const analyticsRepo = new AnalyticsRepository(driver);
  const expenseRepo = new ExpenseRepository(driver);

  // Cross-cutting
  const settingsResolver = new SettingsResolver(settingRepo);
  const guard = new PermissionGuard();
  const auditWriter = new AuditWriter(auditRepo, ids, clock);

  // Services
  const authService = new AuthService(authUserRepo, authRoleRepo, authDeviceRepo, passwordHasher, clock, jwtSecret);
  const roleService = new RoleService(roleRepo, ids, clock);
  const userService = new UserService(userRepo, roleRepo, passwordHasher, ids, clock);
  const branchService = new BranchService(branchRepo, ids, clock);
  const deviceService = new DeviceService(deviceRepo, branchRepo, ids, clock);
  const settingService = new SettingService(settingRepo, settingsResolver, ids, clock);
  const categoryService = new CategoryService(categoryRepo, asyncAuditWriter, asyncUow, ids, clock);
  const productService = new ProductService(productRepo, categoryRepo, asyncAuditWriter, asyncUow, ids, clock);
  const supplierService = new SupplierService(supplierRepo, auditWriter, uow, ids, clock);
  const purchaseService = new PurchaseService(purchaseRepo, inventoryRepo, docSeqRepo, deviceRepo, branchRepo, auditWriter, uow, ids, clock);
  const inventoryService = new InventoryService(inventoryRepo);
  const transferService = new TransferService(transferRepo, inventoryRepo, docSeqRepo, deviceRepo, branchRepo, auditWriter, uow, ids, clock);
  const customerService = new CustomerService(customerRepo, docSeqRepo, deviceRepo, branchRepo, auditWriter, uow, ids, clock);
  const guarantorService = new GuarantorService(guarantorRepo, auditWriter, uow, ids, clock);
  const planTemplateService = new PlanTemplateService(planTemplateRepo, auditWriter, uow, ids, clock);
  const saleService = new SaleService(saleRepo, installmentRepo, paymentRepo, inventoryRepo, planTemplateRepo, customerRepo /* reserved */, docSeqRepo, deviceRepo, branchRepo, auditWriter, uow, ids, clock);
  const installmentService = new InstallmentService(installmentRepo);
  const paymentService = new PaymentService(paymentRepo, saleRepo, docSeqRepo, deviceRepo, branchRepo, auditWriter, uow, ids, clock);
  const verificationService = new VerificationService(verificationRepo, paymentRepo, auditWriter, uow, ids, clock);
  const reversalService = new ReversalService(reversalRepo, auditWriter, uow, ids, clock);
  const adjustmentService = new AdjustmentService(adjustmentRepo, auditWriter, uow, ids, clock);
  const saleReturnService = new SaleReturnService(saleReturnRepo, saleRepo, inventoryRepo, docSeqRepo, deviceRepo, branchRepo, auditWriter, uow, ids, clock);
  const repossessionService = new RepossessionService(repossessionRepo, inventoryRepo, auditWriter, uow, ids, clock);
  const closingService = new ClosingService(closingRepo, docSeqRepo, deviceRepo, branchRepo, auditWriter, uow, ids, clock);
  const dataImportService = new DataImportService(dataImportRepo, auditWriter, uow, ids, clock);
  const attachmentService = new AttachmentService(attachmentRepo, auditWriter, uow, ids, clock);
  const reportService = new ReportService(reportRepo);

  // Controllers
  const authCtrl = new AuthController(authService);
  const roleCtrl = new RoleController(roleService);
  const userCtrl = new UserController(userService);
  const branchCtrl = new BranchController(branchService);
  const deviceCtrl = new DeviceController(deviceService);
  const settingCtrl = new SettingController(settingService);
  const categoryCtrl = new CategoryController(categoryService);
  const productCtrl = new ProductController(productService);
  const supplierCtrl = new SupplierController(supplierService);
  const purchaseCtrl = new PurchaseController(purchaseService);
  const inventoryCtrl = new InventoryController(inventoryService);
  const transferCtrl = new TransferController(transferService);
  const customerCtrl = new CustomerController(customerService, customerRepo, saleRepo, paymentRepo, installmentRepo);
  const guarantorCtrl = new GuarantorController(guarantorService);
  const planTemplateCtrl = new PlanTemplateController(planTemplateService);
  const saleCtrl = new SaleController(saleService);
  const installmentCtrl = new InstallmentController(installmentService);
  const paymentCtrl = new PaymentController(paymentService, paymentRepo);
  const verificationCtrl = new VerificationController(verificationService);
  const reversalCtrl = new ReversalController(reversalService);
  const adjustmentCtrl = new AdjustmentController(adjustmentService);
  const saleReturnCtrl = new SaleReturnController(saleReturnService);
  const repossessionCtrl = new RepossessionController(repossessionService);
  const analyticsService = new AnalyticsService(analyticsRepo, expenseRepo, clock);
  const closingCtrl = new ClosingController(closingService, analyticsService);
  const dataImportCtrl = new DataImportController(dataImportService);
  const attachmentCtrl = new AttachmentController(attachmentService);
  const reportCtrl = new ReportController(reportService);
  const expenseService = new ExpenseService(expenseRepo, asyncAuditWriter, asyncUow, ids, clock);
  const analyticsCtrl = new AnalyticsController(analyticsService);
  const expenseCtrl = new ExpenseController(expenseService, () => clock.today());

  const ctx: AppContext = { db: deps.db, uow, clock, ids, logger, authService, settingsResolver, guard, auditWriter };

  const app = express();

  mountCatalogImages(app);

  // CORS — dev: Vite on localhost; Vercel: CORS_ORIGINS env; Electron: file://
  const allowedOrigins = process.env.CORS_ORIGINS?.split(',') ?? [];
  const isVercel = !!process.env['VERCEL'];
  app.use((req, res, next) => {
    const origin = req.headers.origin ?? '';
    const allowed =
      origin === '' ||
      origin.startsWith('http://localhost') ||
      origin.startsWith('http://127.0.0.1') ||
      allowedOrigins.includes(origin) ||
      (isVercel && (origin === 'https://dawlance-ims-fin8.vercel.app' || origin === 'https://dawlance-ims.vercel.app'));
    if (allowed) {
      res.setHeader('Access-Control-Allow-Origin', origin || '*');
      res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization,x-device-id,x-branch-id');
      res.setHeader('Access-Control-Allow-Credentials', 'true');
    }
    if (req.method === 'OPTIONS') { res.sendStatus(204); return; }
    next();
  });

  app.use(express.json({ limit: '1mb' }));

  // Health (unauthenticated)
  app.get('/api/health', (_req: Request, res: Response) => {
    res.status(200).json({
      data: {
        status: 'ok',
        now: clock.nowIso(),
      },
    });
  });

  // Admin: seed catalog (force re-import) — requires auth + owner role
  const authMw = buildAuthMiddleware(authService);
  app.post('/api/admin/seed-catalog', authMw, (req: Request, res: Response) => {
    const force = (req.body as { force?: boolean })?.force === true;
    try {
      if (!force) {
        const count = (deps.db.prepare('SELECT COUNT(*) AS c FROM products').get() as { c: number }).c;
        if (count > 0) {
          res.status(200).json({ data: { message: 'Products already seeded', skipped: true } });
          return;
        }
      }
      const result = seedCatalog(deps.db);
      res.status(200).json({ data: result });
    } catch (err) {
      res.status(500).json({ error: { message: (err as Error).message } });
    }
  });

  // API routes
  const authMiddleware = buildAuthMiddleware(authService);
  const apiRoutes = buildRoutes({
    authCtrl,
    roleCtrl,
    userCtrl,
    branchCtrl,
    deviceCtrl,
    settingCtrl,
    categoryCtrl,
    productCtrl,
    supplierCtrl,
    purchaseCtrl,
    inventoryCtrl,
    transferCtrl,
    customerCtrl,
    guarantorCtrl,
    planTemplateCtrl,
    saleCtrl,
    installmentCtrl,
    paymentCtrl,
    verificationCtrl,
    reversalCtrl,
    adjustmentCtrl,
    saleReturnCtrl,
    repossessionCtrl,
    closingCtrl,
    dataImportCtrl,
    attachmentCtrl,
    reportCtrl,
    analyticsCtrl,
    expenseCtrl,
    backupCtrl: deps.backupService ? new BackupController(deps.backupService) : undefined,
    syncCtrl: new SyncController(new SyncService(new SyncRepository(deps.db), syncRuntime)),
    syncSetupCtrl: new SyncSetupController(new SyncSetupService(deps.db, logger, syncCredentials, syncRuntime, passwordHasher, deps.backupService ? () => { deps.backupService!.create('manual'); } : undefined)),
    guard,
    authMiddleware,
  });
  app.use('/api', apiRoutes);

  app.use(buildErrorHandler(logger));

  return { app, ctx };
}
