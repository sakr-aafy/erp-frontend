import { inject } from '@angular/core';
import { Router, Routes } from '@angular/router';
import { AuthService } from '../../core/authentication/auth.service';
import { permissionGuard } from '../../core/guards/auth.guards';
import { PAYMENT_ENTRIES } from './payments.entries';

const guard = (permission: string) => ({ canActivate: [permissionGuard], data: { permission } });
export const PAYMENT_ROUTES: Routes = [
  // /payments : première entrée autorisée
  { path: '', pathMatch: 'full', redirectTo: () => { const auth = inject(AuthService); const first = PAYMENT_ENTRIES.find((e) => (e.anyPermission ?? [e.permission!]).some((p) => auth.has(p))); return first ? `/payments/${first.path}` : '/dashboard'; } },
  { path: 'suppliers', ...guard('treasury:view'), loadComponent: () => import('../purchases/payments-page').then((m) => m.PaymentsPage) },
  { path: 'suppliers/:id', ...guard('treasury:view'), loadComponent: () => import('./supplier-payment-page').then((m) => m.SupplierPaymentPage) },
  { path: 'customers', ...guard('invoices:view'), loadComponent: () => import('./receipts-page').then((m) => m.ReceiptsPage) },
  { path: 'customers/:id', ...guard('invoices:view'), loadComponent: () => import('./receipt-detail').then((m) => m.ReceiptDetail) },
  { path: 'expense', ...guard('expenses:view'), loadComponent: () => import('./direct-expense-page').then((m) => m.DirectExpensePage) },
  { path: 'transfers', ...guard('treasury:view'), loadComponent: () => import('./transfers-page').then((m) => m.TransfersPage) },
  { path: 'accounts', ...guard('treasury:view'), loadComponent: () => import('./accounts-page').then((m) => m.AccountsPage) },
  { path: 'accounts/:id', ...guard('treasury:view'), loadComponent: () => import('./account-detail').then((m) => m.AccountDetail) },
  { path: 'history', canActivate: [() => { const auth = inject(AuthService); return PAYMENT_ENTRIES.at(-1)!.anyPermission!.some((p) => auth.has(p)) || inject(Router).createUrlTree(['/forbidden']); }], loadComponent: () => import('./history-page').then((m) => m.HistoryPage) },
];
