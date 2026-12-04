import { METHODS, methodLabel, today } from '../purchases/purchase.labels';

export { METHODS, methodLabel, today };
export const RECEIPT_CHEQUE: Record<string, string> = { received: 'Reçu', deposited: 'Déposé', cashed: 'Encaissé', rejected: 'Rejeté', cancelled: 'Annulé' };
export const OPERATION_TYPES: { value: string; label: string; icon: string }[] = [
  { value: 'supplier_payment', label: 'Paiement fournisseur', icon: 'payments' }, { value: 'customer_receipt', label: 'Encaissement client', icon: 'arrow_down' },
  { value: 'direct_expense', label: 'Dépense directe', icon: 'receipt' }, { value: 'expense', label: 'Dépense validée', icon: 'receipt_long' },
  { value: 'transfer', label: 'Virement entre comptes', icon: 'sync_alt' }, { value: 'adjustment', label: 'Ajustement de solde', icon: 'calculate' }];
export const operationLabel = (t: string) => OPERATION_TYPES.find((x) => x.value === t)?.label ?? t;
export const MOVEMENT_KIND: Record<string, string> = { customer_receipt: 'Encaissement client', supplier_payment: 'Paiement fournisseur', expense: 'Dépense', transfer: 'Virement', adjustment: 'Ajustement', reversal: 'Annulation' };
export const TRANSFER_METHODS = [{ key: 'deposit', label: 'Dépôt bancaire' }, { key: 'transfer', label: 'Virement bancaire' }, { key: 'cash', label: 'Espèces' }, { key: 'check', label: 'Chèque' }, { key: 'other', label: 'Autre' }];
/** Modes proposés dans l'historique : ceux des règlements et le dépôt bancaire des virements. */
export const OPERATION_METHODS = [...METHODS, { key: 'deposit', label: 'Dépôt bancaire' }];
export const operationMethodLabel = (k: string) => OPERATION_METHODS.find((m) => m.key === k)?.label ?? k;

const frDate = (d: string) => d.split('-').reverse().join('/');
/** Période d'un total, en clair. */
export const periodText = (from: string, to: string) => (from && to ? `du ${frDate(from)} au ${frDate(to)}` : from ? `depuis le ${frDate(from)}` : to ? `jusqu’au ${frDate(to)}` : 'toutes dates');

export type Chip = 'ok' | 'off' | 'warn' | 'info';
export interface ReceiptState { status: string; availableMinor: number; allocatedMinor: number; cheque?: { status: string } | null }
/** État d'un encaissement : un chèque n'est acquis qu'à son encaissement ; sinon, degré d'affectation. */
export function receiptState(p: ReceiptState): { label: string; chip: Chip } {
  if (p.status !== 'active') return { label: p.status === 'rejected' ? 'Rejeté' : 'Annulé', chip: 'off' };
  if (p.cheque && p.cheque.status !== 'cashed') return { label: `Chèque ${(RECEIPT_CHEQUE[p.cheque.status] ?? p.cheque.status).toLowerCase()}`, chip: 'warn' };
  if (!p.availableMinor) return { label: 'Affecté', chip: 'ok' };
  return p.allocatedMinor ? { label: 'Partiellement affecté', chip: 'info' } : { label: 'Disponible', chip: 'info' };
}
/** Lien vers la source d'une opération ou d'un mouvement de trésorerie. */
export function sourceLink(type: string, id: string): { link: unknown[]; query?: Record<string, string> } | null {
  switch (type) {
    case 'supplier_payment': case 'supplierPayment': return { link: ['/payments/suppliers', id] };
    case 'customer_receipt': case 'payment': return { link: ['/payments/customers', id] };
    case 'direct_expense': case 'expense': return { link: ['/expenses', id] };
    case 'transfer': case 'treasuryTransfer': return { link: ['/payments/transfers'], query: { id } };
    default: return null;
  }
}
/** Styles communs des écrans Paiement. */
export const PAYMENT_STYLES = `@media (min-width:601px){table.compact .mat-column-x,table .stick{position:sticky;right:0;z-index:1;background:var(--surface);box-shadow:-8px 0 8px -8px rgba(16,24,40,.22)}table.compact th.mat-column-x,table th.stick{background:var(--surface-2)}}.r{text-align:right!important}table td.r{white-space:nowrap}.neg{color:var(--danger)}.pos{color:var(--brand)}.small{font-size:12px}.err{color:var(--danger);margin:0 0 12px}.cancelled{text-decoration:line-through;color:var(--muted)}
  h3{margin:20px 0 10px;font-size:15px;font-weight:600}.top{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;margin:20px 0 10px}.top h3,.top h2{margin:0}h2{font-size:16px;font-weight:600}
  .kpis strong{display:block;font-size:20px;font-weight:600;font-variant-numeric:tabular-nums;margin-top:6px}.link{border:0;background:none;padding:0;font:inherit;font-weight:600;color:var(--brand);cursor:pointer;text-align:left}
  dl{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:12px 24px;margin:0}dl div{min-width:0}dt{color:var(--muted);font-size:12px;text-transform:uppercase;letter-spacing:.04em}dd{margin:2px 0 0;overflow-wrap:anywhere;font-variant-numeric:tabular-nums}
  .filters{display:flex;flex-wrap:wrap;gap:12px;align-items:center;margin-bottom:12px}.filters>*{flex:1 1 180px;max-width:260px;min-width:0}.filters mat-form-field{width:100%}.filters .wide{flex-basis:240px;max-width:340px}
  .total{display:flex;flex-wrap:wrap;gap:6px 24px;align-items:baseline;margin-bottom:12px;padding:12px 16px;background:var(--brand-50);border:1px solid var(--brand-200);border-radius:var(--r-md)}
  .total .main{display:flex;align-items:baseline;gap:10px;flex-wrap:wrap}.total .main strong{font-size:22px;font-weight:600;color:var(--brand);font-variant-numeric:tabular-nums}.total .detail{display:flex;gap:6px 18px;flex-wrap:wrap;font-size:13px;color:var(--muted)}.total .detail b{color:var(--text);font-weight:600;font-variant-numeric:tabular-nums}
  .filters .reset{flex:0 0 auto}
  @media (max-width:600px){.filters>*{max-width:none;flex:1 1 calc(50% - 6px)}.filters>.wide{flex-basis:100%}.kpis{grid-template-columns:1fr 1fr!important;gap:8px}.kpis strong{font-size:16px}}`;
