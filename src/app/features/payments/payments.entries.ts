/** Les six entrées du module, avec le droit de consultation de chacune. */
export const PAYMENT_ENTRIES: { path: string; label: string; icon: string; permission?: string; anyPermission?: string[] }[] = [
  { path: 'suppliers', label: 'Paiement fournisseur', icon: 'payments', permission: 'treasury:view' },
  { path: 'customers', label: 'Encaissement client', icon: 'arrow_down', permission: 'invoices:view' },
  { path: 'expense', label: 'Dépense directe', icon: 'receipt', permission: 'expenses:view' },
  { path: 'transfers', label: 'Virement entre comptes', icon: 'sync_alt', permission: 'treasury:view' },
  { path: 'accounts', label: 'Comptes financiers', icon: 'account_balance', permission: 'treasury:view' },
  { path: 'history', label: 'Historique et rapports', icon: 'history', anyPermission: ['treasury:view', 'invoices:view', 'expenses:view'] },
];
