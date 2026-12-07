import { DatePipe } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialog, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { Api } from '../../core/services/api.service';
import { errorMessage } from '../../core/services/api';
import { ReferenceDataService } from '../../core/services/reference-data.service';
import { ToastService } from '../../core/services/toast.service';
import { Icon } from '../../shared/components/icon';
import { Skeleton } from '../../shared/components/skeleton';
import { parseDecimal } from '../../shared/directives/decimal-input.directive';
import { MoneyPipe } from '../../shared/pipes/money.pipe';
import { methodLabel } from './payments.labels';
import { ReceiptDialog } from './receipt-dialog';

export interface InvoiceAllocationData { invoiceId: string }
interface Source { id: string; number: string | null; paidAt: string; method: string; amountMinor: number; availableMinor: number; reference: string | null; cheque: { number: string; status: string } | null }
interface Target { invoice: { id: string; number: string | null; totalMinor: number; settledMinor: number; openMinor: number }; customerId: string; customerName: string | null; availableMinor: number; receipts: Source[] }

/**
 * « Affecter un encaissement » à UNE facture : on choisit un ou plusieurs encaissements déjà reçus du même client.
 * Aucun argent n'entre : ni caisse ni banque ne bougent, le solde net du client reste le même.
 */
@Component({
  selector: 'app-invoice-allocation-dialog',
  imports: [DatePipe, MoneyPipe, MatDialogModule, MatButtonModule, Icon, Skeleton],
  template: `<h2 mat-dialog-title>Affecter un encaissement{{ target()?.customerName ? ' — ' + target()!.customerName : '' }}</h2>
    <mat-dialog-content><div class="body">
      @if (error()) {<p class="err" role="alert">{{ error() }}</p>}
      @if (!target()) {@if (!error()) {<app-skeleton />}}
      @else {
        <div class="summary invoice" role="group" aria-label="Facture à régler">
          <div><span>Facture</span><strong>{{ target()!.invoice.number }}</strong></div>
          <div><span>Montant initial</span><strong>{{ target()!.invoice.totalMinor | money }}</strong></div>
          <div><span>Déjà réglé</span><strong>{{ target()!.invoice.settledMinor | money }}</strong></div>
          <div><span>Reste dû</span><strong class="due">{{ target()!.invoice.openMinor | money }}</strong></div>
        </div>
        @if (target()!.invoice.openMinor <= 0) {<p class="notice ok" role="status"><app-icon name="check_circle" />Cette facture est entièrement réglée.</p>}
        @else if (!target()!.receipts.length) {
          <div class="notice empty" role="status"><app-icon name="info" /><div><strong>Aucun encaissement disponible pour ce client.</strong>
            <p>Il n’y a aucun montant reçu et non affecté à utiliser. Enregistrez d’abord l’argent réellement reçu.</p>
            <button mat-flat-button color="primary" type="button" (click)="newReceipt()"><app-icon name="add" />Nouvel encaissement</button></div></div>
        } @else {
          <div class="top"><strong>Encaissements disponibles ({{ target()!.availableMinor | money }})</strong><button mat-button type="button" (click)="spread()">Répartir automatiquement</button></div>
          <div class="table-wrap"><table class="t"><thead><tr><th><span class="cdk-visually-hidden">Choisir</span></th><th>Encaissement</th><th>Date</th><th class="r">Reçu</th><th class="r">Disponible</th><th class="r">À affecter</th></tr></thead><tbody>
            @for (r of target()!.receipts; track r.id) {<tr>
              <td class="pick"><input type="checkbox" [checked]="!!text()[r.id]" [attr.aria-label]="'Utiliser ' + r.number" (change)="toggle(r, $any($event.target).checked)" /></td>
              <td class="doc"><strong>{{ r.number ?? 'Sans numéro' }}</strong><br><small class="muted">{{ method(r.method) }}@if (r.cheque && r.cheque.status !== 'cashed') { · chèque {{ r.cheque.number }} à encaisser} @else if (r.reference) { · {{ r.reference }}}</small></td>
              <td data-label="Date">{{ r.paidAt | date: 'dd/MM/yyyy' : 'UTC' }}</td><td class="r" data-label="Reçu">{{ r.amountMinor | money }}</td><td class="r" data-label="Disponible">{{ r.availableMinor | money }}</td>
              <td class="r" data-label="À affecter"><input class="amount" type="text" inputmode="decimal" autocomplete="off" [value]="text()[r.id] ?? ''" [class.bad]="invalid(r)" [attr.aria-label]="'Montant à prendre sur ' + r.number" (input)="type(r.id, $any($event.target).value)" /></td></tr>}
          </tbody></table></div>
          <div class="summary result" role="status">
            <div><span>À affecter</span><strong>{{ total() | money }}</strong></div>
            <div><span>Nouveau reste dû</span><strong class="after" [class.err]="target()!.invoice.openMinor - total() < 0">{{ target()!.invoice.openMinor - total() | money }}</strong></div>
            <div><span>Disponible après</span><strong class="pos">{{ target()!.availableMinor - total() | money }}</strong></div>
          </div>
          <p class="muted small">L’affectation utilise de l’argent déjà reçu : aucun mouvement de caisse ou de banque, le solde net du client ne change pas.</p>
        }
      }
    </div></mat-dialog-content>
    <mat-dialog-actions align="end"><button mat-button type="button" (click)="close()">{{ changed ? 'Fermer' : 'Annuler' }}</button>
      @if (target()?.receipts?.length && target()!.invoice.openMinor > 0) {<button mat-flat-button color="primary" type="button" [disabled]="busy() || total() <= 0" (click)="save()">Confirmer l’affectation</button>}</mat-dialog-actions>`,
  styles: `.body{width:760px;max-width:100%;box-sizing:border-box;container-type:inline-size}.err{color:var(--danger)}.pos{color:var(--brand)}.small{font-size:12px}.top{display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin:14px 0 6px}
    .summary{display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:8px;background:var(--brand-50);border:1px solid var(--brand-200);border-radius:var(--r-md);padding:12px}.summary span{display:block;font-size:12px;color:var(--muted)}.summary strong{font-variant-numeric:tabular-nums}.result{margin-top:12px}
    .due{color:var(--brand)}.notice{display:flex;gap:10px;align-items:flex-start;margin:14px 0 0;padding:12px 14px;border-radius:var(--r-md);border:1px solid var(--accent-300);background:var(--accent-50)}.notice p{margin:4px 0 12px;font-size:13px}
    .amount{width:120px;font:inherit;text-align:right;border:1px solid var(--border-strong);border-radius:6px;padding:6px 8px;box-sizing:border-box}.amount:focus-visible{outline:none;box-shadow:var(--ring);border-color:var(--brand)}.bad{border-color:var(--danger)!important}
    input[type=checkbox]{width:18px;height:18px;accent-color:var(--brand)}.t{width:100%}.t td,.t th{white-space:nowrap;padding-inline:8px}.t td.doc{white-space:normal}.doc strong{white-space:nowrap}.r{text-align:right}
    @container (max-width:560px){.t,.t tbody{display:block}.t thead{display:none}.t tr{display:grid;grid-template-columns:28px minmax(0,1fr);column-gap:8px;padding:10px 0;border-bottom:1px solid var(--border)}.t td{grid-column:2;display:flex;justify-content:space-between;align-items:center;gap:8px;border:0;padding:3px 0}.t td.pick{grid-column:1;grid-row:1;display:block}.t td.doc{display:block}.t td[data-label]::before{content:attr(data-label);color:var(--muted);font-size:12px}}`,
})
export class InvoiceAllocationDialog {
  data = inject<InvoiceAllocationData>(MAT_DIALOG_DATA); private dlg = inject(MatDialogRef<InvoiceAllocationDialog>); private dialog = inject(MatDialog); private api = inject(Api); private toast = inject(ToastService); ref = inject(ReferenceDataService);
  method = methodLabel;
  target = signal<Target | null>(null); text = signal<Record<string, string>>({}); error = signal(''); busy = signal(false);
  /** Un encaissement a été saisi depuis cette fenêtre : l'appelant doit se rafraîchir même sans affectation. */
  changed = false;
  private key = crypto.randomUUID();
  amount = (id: string) => { const v = parseDecimal(this.text()[id] ?? ''); return v && v > 0 ? this.ref.toMinor(v) : 0; };
  total = computed(() => (this.target()?.receipts ?? []).reduce((s, r) => s + this.amount(r.id), 0));
  invalid = (r: Source) => { const raw = this.text()[r.id]; if (!raw) return false; const v = parseDecimal(raw); return v === null || Number.isNaN(v) || v < 0 || this.amount(r.id) > r.availableMinor; };
  ngOnInit() { this.ref.load$().subscribe(); this.load(); }
  private load() { this.api.get<Target>('/customer-receipts/invoice-allocation', { invoiceId: this.data.invoiceId }).subscribe({ next: (t) => { this.target.set(t); this.text.set({}); this.key = crypto.randomUUID(); }, error: (e) => this.error.set(errorMessage(e)) }); }
  private input = (minor: number) => String(this.ref.fromMinor(minor)).replace('.', ',');
  type(id: string, value: string) { this.text.update((t) => ({ ...t, [id]: value })); this.error.set(''); this.key = crypto.randomUUID(); }
  /** Coche : prend sur cet encaissement ce qui manque encore à la facture. */
  toggle(r: Source, on: boolean) {
    const missing = this.target()!.invoice.openMinor - (this.total() - this.amount(r.id));
    const part = Math.min(r.availableMinor, Math.max(0, missing));
    this.type(r.id, on && part > 0 ? this.input(part) : '');
  }
  spread() {
    let left = this.target()!.invoice.openMinor; const next: Record<string, string> = {};
    for (const r of this.target()!.receipts) { const part = Math.min(left, r.availableMinor); if (part > 0) next[r.id] = this.input(part); left -= part; }
    this.text.set(next); this.error.set(''); this.key = crypto.randomUUID();
  }
  newReceipt() {
    const t = this.target()!;
    this.dialog.open(ReceiptDialog, { data: { customerId: t.customerId, customerName: t.customerName, invoiceId: t.invoice.id }, maxWidth: '96vw' }).afterClosed().subscribe((r) => { if (r) { this.changed = true; this.toast.success(`Encaissement ${r.number} enregistré`); this.load(); } });
  }
  close() { this.dlg.close(this.changed ? { changed: true } : undefined); }
  save() {
    const t = this.target()!;
    if (t.receipts.some((r) => this.invalid(r))) { this.error.set('Chaque montant doit être positif et ne pas dépasser le disponible de l’encaissement.'); return; }
    if (this.total() > t.invoice.openMinor) { this.error.set('Le total à affecter dépasse le reste dû de la facture.'); return; }
    const sources = t.receipts.filter((r) => this.amount(r.id) > 0).map((r) => ({ receiptId: r.id, amountMinor: this.amount(r.id) }));
    this.busy.set(true); this.error.set('');
    this.api.postOnce('/customer-receipts/invoice-allocation', { invoiceId: this.data.invoiceId, sources }, this.key).subscribe({
      next: (r) => this.dlg.close({ ...r, changed: true }),
      // Un autre utilisateur a pu consommer le disponible : on recharge les montants à jour
      error: (e) => { this.error.set(errorMessage(e)); this.busy.set(false); this.load(); } });
  }
}
export const openInvoiceAllocation = (dialog: MatDialog, invoiceId: string) => dialog.open(InvoiceAllocationDialog, { data: { invoiceId }, maxWidth: '96vw', autoFocus: 'dialog' }).afterClosed();
