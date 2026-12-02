import { DatePipe } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialog, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSelectModule } from '@angular/material/select';
import { Observable } from 'rxjs';
import { Api } from '../../core/services/api.service';
import { errorMessage } from '../../core/services/api';
import { ReferenceDataService } from '../../core/services/reference-data.service';
import { EmptyState } from '../../shared/components/empty-state';
import { Skeleton } from '../../shared/components/skeleton';
import { parseDecimal } from '../../shared/directives/decimal-input.directive';
import { AmountPipe } from '../../shared/pipes/money.pipe';

export interface AllocateData { kind: 'supplier' | 'customer'; partyId: string; partyName?: string | null; /** Paiement imposé ; sinon choisi parmi ceux qui ont du disponible. */ paymentId?: string }
interface Available { id: string; number: string | null; amountMinor: number; availableMinor: number; currency: string | null; paidAt: string }
interface OpenInvoice { id: string; number: string; date: string; dueDate: string; totalMinor: number; openMinor: number; currency: string | null }

/**
 * Affectation du disponible d'un paiement (fournisseur) ou d'un encaissement (client) à une ou plusieurs factures :
 * montant initial, déjà affecté, disponible, factures ouvertes, montant à affecter et reste par facture. Aucun mouvement d'argent.
 */
@Component({
  selector: 'app-allocate-dialog',
  imports: [DatePipe, AmountPipe, MatDialogModule, MatButtonModule, MatFormFieldModule, MatSelectModule, EmptyState, Skeleton],
  template: `<h2 mat-dialog-title>Affecter {{ supplier ? 'un paiement' : 'un encaissement' }}{{ data.partyName ? ' — ' + data.partyName : '' }}</h2>
    <mat-dialog-content><div class="body">
      @if (error()) {<p class="err" role="alert">{{ error() }}</p>}
      @if (loading()) {<app-skeleton />}
      @else if (!payments().length) {<app-empty-state icon="payments" [message]="supplier ? 'Aucun paiement avec un montant disponible pour ce fournisseur.' : 'Aucun encaissement avec un montant disponible pour ce client.'" />}
      @else {
        @if (!data.paymentId) {<mat-form-field appearance="outline" class="w" subscriptSizing="dynamic"><mat-label>{{ supplier ? 'Paiement disponible' : 'Encaissement disponible' }}</mat-label>
          <mat-select [value]="selected()?.id" (selectionChange)="choose($event.value)">@for (p of payments(); track p.id) {<mat-option [value]="p.id">{{ p.number ?? 'Sans numéro' }} · {{ p.paidAt | date: 'dd/MM/yyyy' : 'UTC' }} — disponible {{ p.availableMinor | amount: p.currency }}</mat-option>}</mat-select></mat-form-field>}
        @if (selected(); as p) {
          <div class="summary" role="status">
            <div><span>Montant initial</span><strong>{{ p.amountMinor | amount: p.currency }}</strong></div>
            <div><span>Déjà affecté</span><strong>{{ p.amountMinor - p.availableMinor | amount: p.currency }}</strong></div>
            <div><span>Disponible</span><strong class="pos">{{ p.availableMinor | amount: p.currency }}</strong></div>
            <div><span>À affecter</span><strong class="to-allocate">{{ total() | amount: p.currency }}</strong></div>
            <div><span>Disponible après</span><strong class="after" [class.err]="p.availableMinor - total() < 0">{{ p.availableMinor - total() | amount: p.currency }}</strong></div>
          </div>
          @if (!invoices().length) {<app-empty-state icon="check_circle" [message]="'Aucune facture ouverte' + (supplier && p.currency ? ' en ' + p.currency : '') + '.'" />}
          @else {
            <div class="top"><strong>Factures ouvertes</strong><button mat-button type="button" (click)="spread()">Répartir automatiquement</button></div>
            <div class="table-wrap"><table class="t"><thead><tr><th>Facture</th><th>Échéance</th><th class="r">Reste dû</th><th class="r">À affecter</th><th class="r">Reste après</th></tr></thead><tbody>
              @for (i of invoices(); track i.id) {<tr><td><strong>{{ i.number }}</strong></td><td>{{ i.dueDate | date: 'dd/MM/yyyy' : 'UTC' }}</td><td class="r">{{ i.openMinor | amount: i.currency }}</td>
                <td class="r"><input type="text" inputmode="decimal" autocomplete="off" [value]="text()[i.id] ?? ''" [class.bad]="invalid(i)" [attr.aria-label]="'Montant à affecter à ' + i.number" (input)="type(i.id, $any($event.target).value)" /></td>
                <td class="r rest" [class.err]="i.openMinor - amount(i.id) < 0">{{ i.openMinor - amount(i.id) | amount: i.currency }}</td></tr>}
            </tbody></table></div>
            <p class="muted small">L’affectation règle les factures sans aucun mouvement de caisse ou de banque.</p>}
        }
      }
    </div></mat-dialog-content>
    <mat-dialog-actions align="end"><button mat-button type="button" mat-dialog-close>Annuler</button><button mat-flat-button color="primary" type="button" [disabled]="busy() || total() <= 0" (click)="save()">Affecter</button></mat-dialog-actions>`,
  styles: `.body{width:720px;max-width:100%;box-sizing:border-box}.w{width:100%;margin-bottom:12px}.err{color:var(--danger)}.pos{color:var(--brand)}.small{font-size:12px}.top{display:flex;justify-content:space-between;align-items:center;gap:8px;margin:14px 0 6px}
    .summary{display:grid;grid-template-columns:repeat(auto-fit,minmax(120px,1fr));gap:8px;background:var(--brand-50);border:1px solid var(--brand-200);border-radius:var(--r-md);padding:12px}.summary span{display:block;font-size:12px;color:var(--muted)}.summary strong{font-variant-numeric:tabular-nums}
    input{width:130px;font:inherit;text-align:right;border:1px solid var(--border-strong);border-radius:6px;padding:6px 8px;box-sizing:border-box}input:focus-visible{outline:none;box-shadow:var(--ring);border-color:var(--brand)}.bad{border-color:var(--danger)}.t td,.t th{white-space:nowrap}`,
})
export class AllocateDialog {
  data = inject<AllocateData>(MAT_DIALOG_DATA); private dlg = inject(MatDialogRef<AllocateDialog>); private api = inject(Api); ref = inject(ReferenceDataService);
  supplier = this.data.kind === 'supplier';
  private key = crypto.randomUUID();
  payments = signal<Available[]>([]); selected = signal<Available | null>(null); invoices = signal<OpenInvoice[]>([]); text = signal<Record<string, string>>({});
  loading = signal(true); busy = signal(false); error = signal('');
  private dec = computed(() => this.ref.decimalsOf(this.selected()?.currency ?? this.ref.baseCurrency()));
  amount = (id: string) => { const v = parseDecimal(this.text()[id] ?? ''); return v && v > 0 ? this.ref.toMinor(v, this.dec()) : 0; };
  total = computed(() => this.invoices().reduce((s, i) => s + this.amount(i.id), 0));
  invalid = (i: OpenInvoice) => { const raw = this.text()[i.id]; if (!raw) return false; const v = parseDecimal(raw); return v === null || Number.isNaN(v) || v < 0 || this.amount(i.id) > i.openMinor; };
  private toAvailable = (p: any): Available => ({ id: p.id, number: p.number, amountMinor: this.supplier ? p.foreignAmountMinor : p.amountMinor, availableMinor: p.availableMinor, currency: this.supplier ? p.currency : null, paidAt: p.paidAt });
  ngOnInit() {
    this.ref.load$().subscribe();
    const failed = (e: unknown) => { this.error.set(errorMessage(e)); this.loading.set(false); };
    if (this.data.paymentId) this.api.get(`${this.supplier ? '/supplier-payments' : '/customer-receipts'}/${this.data.paymentId}`).subscribe({ next: (p) => { const a = this.toAvailable(p); this.payments.set(a.availableMinor > 0 ? [a] : []); this.start(); }, error: failed });
    else (this.supplier ? this.api.get('/supplier-payments', { supplierId: this.data.partyId, advances: true, limit: 100 }) : this.api.get('/customer-receipts', { customerId: this.data.partyId, available: true, limit: 100 }))
      .subscribe({ next: (r) => { this.payments.set(r.items.map(this.toAvailable).reverse()); this.start(); }, error: failed });
  }
  private start() { this.loading.set(false); const first = this.payments()[0]; if (first) this.choose(first.id); }
  choose(id: string) {
    const p = this.payments().find((x) => x.id === id) ?? null; this.selected.set(p); this.text.set({}); this.invoices.set([]); this.error.set(''); this.key = crypto.randomUUID(); if (!p) return;
    const source: Observable<{ items: any[] }> = this.supplier ? this.api.get('/supplier-payments/open-invoices', { supplierId: this.data.partyId, currency: p.currency }) : this.api.get('/customer-receipts/open-invoices', { customerId: this.data.partyId });
    source.subscribe({ next: (r) => this.invoices.set(r.items.map((i) => ({ id: i.id, number: i.number ?? i.supplierInvoiceNumber, date: i.invoiceDate ?? i.issueDate, dueDate: i.dueDate, totalMinor: i.totalMinor, openMinor: i.openMinor, currency: this.supplier ? i.currency : null }))), error: (e) => this.error.set(errorMessage(e)) });
  }
  type(id: string, value: string) { this.text.update((t) => ({ ...t, [id]: value })); this.key = crypto.randomUUID(); }
  /** Disponible réparti sur les factures, de la plus ancienne échéance à la plus récente. */
  spread() {
    let left = this.selected()!.availableMinor; const next: Record<string, string> = {};
    for (const i of [...this.invoices()].sort((a, b) => a.dueDate.localeCompare(b.dueDate))) { const part = Math.min(left, i.openMinor); if (part > 0) next[i.id] = String(this.ref.fromMinor(part, this.dec())).replace('.', ','); left -= part; }
    this.text.set(next); this.key = crypto.randomUUID();
  }
  save() {
    const p = this.selected(); if (!p) return;
    if (this.invoices().some((i) => this.invalid(i))) { this.error.set('Chaque montant doit être positif et ne pas dépasser le reste dû de la facture.'); return; }
    if (this.total() > p.availableMinor) { this.error.set('Le total à affecter dépasse le montant disponible.'); return; }
    const lines = this.invoices().filter((i) => this.amount(i.id) > 0);
    const allocations = lines.map((i) => (this.supplier ? { purchaseInvoiceId: i.id, amountMinor: this.amount(i.id) } : { invoiceId: i.id, amountMinor: this.amount(i.id) }));
    this.busy.set(true); this.error.set('');
    this.api.postOnce(`${this.supplier ? '/supplier-payments' : '/customer-receipts'}/${p.id}/allocations`, { allocations }, this.key).subscribe({
      next: (r) => this.dlg.close(r), error: (e) => { this.error.set(errorMessage(e)); this.busy.set(false); this.key = crypto.randomUUID(); } });
  }
}
export const openAllocation = (dialog: MatDialog, data: AllocateData) => dialog.open(AllocateDialog, { data, maxWidth: '96vw', autoFocus: 'dialog' }).afterClosed();
