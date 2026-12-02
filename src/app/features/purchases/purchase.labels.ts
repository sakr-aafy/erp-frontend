export const STATUS_LABELS: Record<string, string> = { draft: 'Brouillon', confirmed: 'Confirmée', partially_received: 'Partiellement reçue', received: 'Reçue', cancelled: 'Annulée', validated: 'Validée' };
export const PAYMENT_STATUS: Record<string, string> = { unpaid: 'Non réglée', partial: 'Partiellement réglée', paid: 'Réglée' };
export const METHODS: { key: string; label: string }[] = [{ key: 'transfer', label: 'Virement' }, { key: 'check', label: 'Chèque' }, { key: 'cash', label: 'Espèces' }, { key: 'card', label: 'Carte' }, { key: 'draft', label: 'Traite' }, { key: 'other', label: 'Autre' }];
export const methodLabel = (k: string) => METHODS.find((m) => m.key === k)?.label ?? k;
export const CHEQUE_STATUS: Record<string, string> = { issued: 'Émis', deposited: 'Déposé', cashed: 'Encaissé', rejected: 'Rejeté', cancelled: 'Annulé' };
export const BASIS_LABELS: Record<string, string> = { invoice: 'facture', order: 'commande', manual: 'prix saisi', import: 'dossier d’importation' };
export const today = () => new Date().toISOString().slice(0, 10);
export const iso = (d?: string | null) => (d ? new Date(d).toISOString().slice(0, 10) : '');
/** État affiché d'un règlement : un chèque n'est « encaissé » qu'à son débit effectif. */
export function paymentState(p: { status: string; cheque?: { status: string } | null }): { label: string; chip: 'ok' | 'off' | 'warn' | 'info' } {
  if (p.cheque) return { label: `Chèque ${(CHEQUE_STATUS[p.cheque.status] ?? p.cheque.status).toLowerCase()}`, chip: p.cheque.status === 'cashed' ? 'ok' : ['rejected', 'cancelled'].includes(p.cheque.status) ? 'off' : 'warn' };
  return p.status === 'active' ? { label: 'Réglé', chip: 'ok' } : { label: p.status === 'rejected' ? 'Rejeté' : 'Annulé', chip: 'off' };
}
/** Styles communs des écrans d'achat. */
export const PURCHASE_STYLES = `.status-row{display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-bottom:12px}h3{margin:0 0 12px;font-size:16px}.sec{margin-bottom:16px}
  .lines{width:100%;border-collapse:collapse;min-width:640px}.lines th,.lines td{padding:7px 8px;border-bottom:1px solid var(--erp-border);text-align:left;vertical-align:middle}.lines th{color:var(--muted);font-weight:500;font-size:13px}.r{text-align:right!important}.nw{white-space:nowrap}
  .lines input,.lines select{font:inherit;border:1px solid var(--border-strong);border-radius:6px;padding:6px 8px;background:#fff;box-sizing:border-box}.q{width:84px;text-align:right}.bad{border-color:var(--danger)!important}small{display:block;font-size:11px}
  .totals div{display:flex;justify-content:space-between;gap:12px;padding:3px 0}.totals .b{font-weight:600;border-top:1px solid var(--erp-border);margin-top:4px;padding-top:6px}.totals .s{font-size:13px;color:var(--muted)}
  .bottom{display:flex;gap:16px;flex-wrap:wrap;margin-top:16px;align-items:flex-start}.info{background:var(--brand-50);border-color:var(--brand-200);margin-bottom:12px}.warn{background:var(--accent-50);border-color:var(--accent-300);color:var(--accent-ink);margin-bottom:12px}.err{color:var(--danger);margin-bottom:12px}
  .progress{height:8px;border-radius:999px;background:var(--surface-2);overflow:hidden;min-width:120px}.progress span{display:block;height:100%;background:var(--brand)}.kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:12px;margin-bottom:16px}.kpi{display:flex;flex-direction:column;gap:4px}.kpi strong{font-size:18px;font-variant-numeric:tabular-nums}`;
