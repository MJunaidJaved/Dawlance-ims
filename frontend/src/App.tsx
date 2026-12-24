import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { QueryClientProvider } from '@tanstack/react-query';
import { queryClient } from '@/lib/queryClient.js';
import { AuthProvider } from '@/contexts/AuthContext.js';
import { AppProvider } from '@/contexts/AppContext.js';
import { ToastProvider } from '@/contexts/ToastContext.js';
import { AppShell } from '@/components/shell/AppShell.js';
import { LoginPage } from '@/pages/login/LoginPage.js';
import { DashboardPage } from '@/pages/dashboard/DashboardPage.js';
import { ProductListPage } from '@/pages/products/ProductListPage.js';
import { ProductDetailPage } from '@/pages/products/ProductDetailPage.js';
import { ProductFormPage } from '@/pages/products/ProductFormPage.js';
import { CategoryListPage } from '@/pages/categories/CategoryListPage.js';
import { SupplierListPage } from '@/pages/suppliers/SupplierListPage.js';
import { PurchaseListPage } from '@/pages/purchases/PurchaseListPage.js';
import { PurchaseFormPage } from '@/pages/purchases/PurchaseFormPage.js';
import { StockOverviewPage } from '@/pages/stock/StockOverviewPage.js';
import { TransferListPage } from '@/pages/transfers/TransferListPage.js';
import { CustomerListPage } from '@/pages/customers/CustomerListPage.js';
import { CustomerDetailPage } from '@/pages/customers/CustomerDetailPage.js';
import { CustomerFormPage } from '@/pages/customers/CustomerFormPage.js';
import { SalesPage } from '@/pages/sales/SalesPage.js';
import { SaleListPage } from '@/pages/sales/SaleListPage.js';
import { SaleDetailPage } from '@/pages/sales/SaleDetailPage.js';
import { SaleWizardPage } from '@/pages/sales/SaleWizardPage.js';
import { SaleReturnsPage } from '@/pages/sales/SaleReturnsPage.js';
import { ExpensesPage } from '@/pages/expenses/ExpensesPage.js';
import { StockHistoryPage } from '@/pages/stock/StockHistoryPage.js';
import { PaymentListPage } from '@/pages/payments/PaymentListPage.js';
import { PlanListPage } from '@/pages/plans/PlanListPage.js';
import { PlanDetailPage } from '@/pages/plans/PlanDetailPage.js';
import { DayClosingPage } from '@/pages/day-closing/DayClosingPage.js';
import { ReportsPage } from '@/pages/reports/ReportsPage.js';
import { DataImportPage } from '@/pages/import/DataImportPage.js';
import { SyncStatusPage } from '@/pages/sync/SyncStatusPage.js';
import { SettingsPage } from '@/pages/settings/SettingsPage.js';
import { ROUTES } from '@/utils/constants.js';

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
    <BrowserRouter>
      <AppProvider>
        <AuthProvider>
          <ToastProvider>
            <Routes>
              <Route path={ROUTES.LOGIN} element={<LoginPage />} />
              <Route element={<AppShell />}>
                <Route index element={<SalesPage />} />
                <Route path="/dashboard" element={<DashboardPage />} />

                {/* Products */}
                <Route path={ROUTES.PRODUCTS} element={<ProductListPage />} />
                <Route path="/products/new" element={<ProductFormPage />} />
                <Route path="/products/:id" element={<ProductDetailPage />} />
                <Route path="/products/:id/edit" element={<ProductFormPage />} />

                {/* Categories */}
                <Route path={ROUTES.CATEGORIES} element={<CategoryListPage />} />

                {/* Suppliers */}
                <Route path={ROUTES.SUPPLIERS} element={<SupplierListPage />} />

                {/* Purchases */}
                <Route path={ROUTES.PURCHASES} element={<PurchaseListPage />} />
                <Route path="/purchases/new" element={<PurchaseFormPage />} />

                {/* Inventory */}
                <Route path={ROUTES.STOCK} element={<StockOverviewPage />} />
                <Route path="/stock/history" element={<StockHistoryPage />} />
                <Route path="/expenses" element={<ExpensesPage />} />
                <Route path={ROUTES.TRANSFERS} element={<TransferListPage />} />

                {/* Customers */}
                <Route path={ROUTES.CUSTOMERS} element={<CustomerListPage />} />
                <Route path="/customers/new" element={<CustomerFormPage />} />
                <Route path="/customers/:id" element={<CustomerDetailPage />} />
                <Route path="/customers/:id/edit" element={<CustomerFormPage />} />

                {/* Sales */}
                <Route path="/sales/history" element={<SaleListPage />} />
                <Route path="/sales/new" element={<SaleWizardPage />} />
                <Route path="/sales/returns" element={<SaleReturnsPage />} />
                <Route path="/sales/:id" element={<SaleDetailPage />} />

                {/* Payments & Plans */}
                <Route path={ROUTES.PAYMENTS} element={<PaymentListPage />} />
                <Route path={ROUTES.PLANS} element={<PlanListPage />} />
                <Route path="/plans/:id" element={<PlanDetailPage />} />

                {/* Operations */}
                <Route path={ROUTES.DAY_CLOSING} element={<DayClosingPage />} />
                <Route path={ROUTES.REPORTS} element={<ReportsPage />} />
                <Route path={ROUTES.IMPORT} element={<DataImportPage />} />
                <Route path={ROUTES.SYNC} element={<SyncStatusPage />} />
                <Route path={ROUTES.SETTINGS} element={<SettingsPage />} />
              </Route>
              <Route path="*" element={<Navigate to={ROUTES.SALES_POS} replace />} />
            </Routes>
          </ToastProvider>
        </AuthProvider>
      </AppProvider>
    </BrowserRouter>
    </QueryClientProvider>
  );
}
