import { Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { Api } from '../../core/services/api.service';
import { errorMessage } from '../../core/services/api';
import { ReferenceDataService } from '../../core/services/reference-data.service';
import { DecimalInput, parseDecimal } from '../../shared/directives/decimal-input.directive';
import { AmountPipe, MoneyPipe } from '../../shared/pipes/money.pipe';
import { CustomerSearch } from '../customers/customer-search';
import { METHODS, today } from './payments.labels';

/** Ouverture depuis une facture : client et facture d'origine présélectionnés ; `availableMinor` = déjà reçu et non affecté chez ce client. */
export interface ReceiptData { customerId?: string; customerName?: string | null; invoiceId?: string; availableMinor?: number }
interface Account { id: string; code: string; name: string; type: 'bank' | 'cash'; isActive: boolean; balanceMinor?: number }
interface OpenInvoice { id: string; number: string; dueDate: string; openMinor: number }

/** Encaissement client, avec ou sans facture : le montant non affecté reste disponible pour une affectation ultérieure. */
@Component({
  selector: 'app-receipt-dialog',
  imports: [AmountPipe, MoneyPipe, DecimalInput, CustomerSearch, ReactiveFormsModule, MatDialogModule, MatButtonModule, MatFormFieldModule, MatInputModule, MatSelectModule],
  template: `<h2 mat-dialog-title>Encaissement client{{ data.customerName ? ' — ' + data.customerName : '' }}</h2>
    <form [formGroup]="form"><mat-dialog-content><div class="body">
      @if (error()) {<p class="err" role="alert">{{ error() }}</p>}
      @if (origin(); as o) {<p class="origin" role="group" aria-label="Facture d’origine">Facture <strong>{{ o.number }}</strong> — reste à payer <strong>{{ o.openMinor | money }}</strong></p>}
      @if (data.invoiceId && data.availableMinor) {<p class="hint" role="note">Ce client dispose déjà de <strong>{{ data.availableMinor | money }}</strong> non affectés. Pour les utiliser, fermez et choisissez « Affecter un encaissement » : enregistrer ici ajoute un <strong>nouvel</strong> argent reçu.</p>}
      @if (!data.customerId) {<app-customer-search label="Client" [pickOnly]="true" [required]="true" [filters]="{ status: 'all' }" (changed)="pickCustomer($event.customer?.id ?? '')" />}
      <div class="grid">
        <mat-form-field appearance="outline"><mat-label>Type</mat-label><input matInput value="Encaissement client" readonly /></mat-form-field>
        <mat-form-field appearance="outline"><mat-label>Date</mat-label><input matInput type="date" formControlName="paidAt" [max]="today" /></mat-form-field>
        <mat-form-field appearance="outline"><mat-label>Montant ({{ ref.symbol() }})</mat-label><input matInput appDecimal formControlName="amount" /><mat-hint>Devise : {{ ref.baseCurrency() }}</mat-hint></mat-form-field>
        <mat-form-field appearance="outline"><mat-label>Mode de règlement</mat-label><mat-select formControlName="method">@for (m of methods; track m.key) {<mat-option [value]="m.key">{{ m.label }}</mat-option>}</mat-select></mat-form-field>
        <mat-form-field appearance="outline"><mat-label>Compte financier</mat-label><mat-select formControlName="account">@for (a of usable(); track a.id) {<mat-option [value]="a.id">{{ a.code }} — {{ a.name }}@if (a.balanceMinor !== undefined) { ({{ a.balanceMinor | money }})}</mat-option>}</mat-select>
          @if (method() === 'check') {<mat-hint>Compte bancaire où le chèque sera déposé</mat-hint>}</mat-form-field>
        @if (method() === 'check') {
          <mat-form-field appearance="outline"><mat-label>N° du chèque</mat-label><input matInput formControlName="chequeNumber" /></mat-form-field>
          <mat-form-field appearance="outline"><mat-label>Banque du client</mat-label><input matInput formControlName="chequeBank" /></mat-form-field>
          <mat-form-field appearance="outline"><mat-label>Échéance du chèque</mat-label><input matInput type="date" formControlName="chequeDue" /></mat-form-field>
        } @else {<mat-form-field appearance="outline"><mat-label>Référence</mat-label><input matInput formControlName="reference" /></mat-form-field>}
        <mat-form-field appearance="outline" class="full"><mat-label>Description</mat-label><input matInput formControlName="note" /></mat-form-field>
      </div>
      @if (customer()) {
        <div class="top"><strong>Affectation aux factures (facultative)</strong>@if (invoices().length) {<button mat-button type="button" (click)="spread()">Répartir automatiquement</button>}</div>
        @if (!invoices().length) {<p class="muted">Aucune facture ouverte : le montant restera disponible.</p>}
        @else {<div class="table-wrap"><table class="t"><thead><tr><th>Facture</th><th class="r">Reste dû</th><th class="r">À affecter</th><th class="r">Reste après</th></tr></thead><tbody>
          @for (i of invoices(); track i.id) {<tr [class.origin-row]="i.id === data.invoiceId"><td><strong>{{ i.number }}</strong>@if (i.id === data.invoiceId) {<small class="muted"> facture d’origine</small>}</td><td class="r">{{ i.openMinor | amount }}</td>
            <td class="r"><input class="alloc" type="text" inputmode="decimal" autocomplete="off" [value]="text()[i.id] ?? ''" [class.bad]="invalid(i)" [attr.aria-label]="'Montant à affecter à ' + i.number" (input)="type(i.id, $any($event.target).value)" /></td>
            <td class="r">{{ i.openMinor - amountOf(i.id) | amount }}</td></tr>}</tbody></table></div>}}
      <p class="sum" role="status">Reçu <strong>{{ total() | money }}</strong> · affecté {{ allocated() | money }} · <span class="adv">disponible {{ total() - allocated() | money }}</span></p>
      @if (method() === 'check') {<p class="muted small">Les factures sont réglées à la réception du chèque ; la banque n’est créditée qu’à son encaissement.</p>}
    </div></mat-dialog-content>
    <mat-dialog-actions align="end"><button mat-button type="button" mat-dialog-close>Annuler</button><button mat-flat-button color="primary" type="button" [disabled]="busy() || total() <= 0" (click)="save()">Enregistrer l’encaissement</button></mat-dialog-actions></form>`,
  styles: `.body{width:680px;max-width:100%;box-sizing:border-box;display:flex;flex-direction:column}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(240px,100%),1fr));gap:4px 12px;margin-top:8px}.full{grid-column:1/-1}.err{color:var(--danger)}.sum{margin:10px 0 0}.adv{color:var(--accent-ink);font-weight:600}.small{font-size:12px}
    .top{display:flex;justify-content:space-between;align-items:center;gap:8px;margin:4px 0}.alloc{width:130px;font:inherit;text-align:right;border:1px solid var(--border-strong);border-radius:6px;padding:6px 8px;box-sizing:border-box}.alloc:focus-visible{outline:none;box-shadow:var(--ring);border-color:var(--brand)}.bad{border-color:var(--danger)!important}.t td,.t th{white-space:nowrap}.origin{margin:0 0 8px;padding:10px 12px;border-radius:var(--r-md);background:var(--brand-50);border:1px solid var(--brand-200)}.hint{margin:0 0 8px;padding:10px 12px;border-radius:var(--r-md);border:1px solid var(--accent-300);background:var(--accent-50);font-size:13px}tr.origin-row td{background:var(--brand-50)}`,
})
export class ReceiptDialog {
  data = inject<ReceiptData>(MAT_DIALOG_DATA); private dlg = inject(MatDialogRef<ReceiptDialog>); private api = inject(Api); ref = inject(ReferenceDataService); methods = METHODS; today = today();
  private key = crypto.randomUUID();
  accounts = signal<Account[]>([]); invoices = signal<OpenInvoice[]>([]); text = signal<Record<string, string>>({}); customer = signal(this.data.customerId ?? ''); /** Tant que l'utilisateur ne touche pas aux affectations, la facture d'origine reçoit le plus possible du montant saisi. */ private followOrigin = !!this.data.invoiceId; error = signal(''); busy = signal(false);
  form = inject(FormBuilder).nonNullable.group({ paidAt: [this.today, Validators.required], amount: [null as number | null], method: ['transfer'], account: ['', Validators.required], reference: [''], chequeNumber: [''], chequeBank: [''], chequeDue: [''], note: [''] });
  private value = toSignal(this.form.valueChanges, { initialValue: this.form.value });
  method = computed(() => { this.value(); return this.form.controls.method.value; });
  usable = computed(() => this.accounts().filter((a) => a.isActive && (this.method() !== 'check' || a.type === 'bank')));
  total = computed(() => { this.value(); const v = this.form.controls.amount.value; return v && v > 0 ? this.ref.toMinor(v) : 0; });
  origin = computed(() => this.invoices().find((i) => i.id === this.data.invoiceId) ?? null);
  amountOf = (id: string) => { const v = parseDecimal(this.text()[id] ?? ''); return v && v > 0 ? this.ref.toMinor(v) : 0; };
  allocated = computed(() => this.invoices().reduce((s, i) => s + this.amountOf(i.id), 0));
  invalid = (i: OpenInvoice) => { const raw = this.text()[i.id]; if (!raw) return false; const v = parseDecimal(raw); return v === null || Number.isNaN(v) || v < 0 || this.amountOf(i.id) > i.openMinor; };
  ngOnInit() {
    this.ref.load$().subscribe();
    this.api.get('/payments/options').subscribe({ next: (o) => { this.accounts.set(o.accounts); const a = this.usable(); if (a.length === 1) this.form.controls.account.setValue(a[0]!.id); }, error: (e) => this.error.set(errorMessage(e)) });
    this.form.controls.method.valueChanges.subscribe(() => { if (!this.usable().some((a) => a.id === this.form.controls.account.value)) this.form.controls.account.setValue(''); });
    this.form.valueChanges.subscribe(() => (this.key = crypto.randomUUID()));
    this.form.controls.amount.valueChanges.subscribe(() => this.followAmount());
    if (this.customer()) this.loadInvoices(this.customer());
  }
  private followAmount() {
    const o = this.origin(); if (!o || !this.followOrigin) return;
    const v = this.form.controls.amount.value; const part = Math.min(v && v > 0 ? this.ref.toMinor(v) : 0, o.openMinor);
    this.text.update((t) => ({ ...t, [o.id]: part > 0 ? String(this.ref.fromMinor(part)).replace('.', ',') : '' }));
  }
  pickCustomer(id: string) { this.customer.set(id); this.text.set({}); this.invoices.set([]); if (id) this.loadInvoices(id); }
  private loadInvoices(customerId: string) { this.api.get<{ items: OpenInvoice[] }>('/customer-receipts/open-invoices', { customerId }).subscribe({ next: (r) => {
      // La facture d'origine passe en premier ; son reste dû est proposé comme montant (modifiable, jamais plafonné : une avance reste possible)
      const first = r.items.find((i) => i.id === this.data.invoiceId); this.invoices.set(first ? [first, ...r.items.filter((i) => i !== first)] : r.items);
      if (first && this.followOrigin && !this.form.controls.amount.value) this.form.controls.amount.setValue(this.ref.fromMinor(first.openMinor));
    }, error: (e) => this.error.set(errorMessage(e)) }); }
  type(id: string, value: string) { this.followOrigin = false; this.text.update((t) => ({ ...t, [id]: value })); this.key = crypto.randomUUID(); }
  spread() {
    this.followOrigin = false; let left = this.total(); const next: Record<string, string> = {};
    for (const i of this.invoices()) { const part = Math.min(left, i.openMinor); if (part > 0) next[i.id] = String(this.ref.fromMinor(part)).replace('.', ','); left -= part; }
    this.text.set(next); this.key = crypto.randomUUID();
  }
  save() {
    const v = this.form.getRawValue();
    if (!this.customer()) { this.error.set('Choisissez le client.'); return; }
    if (this.form.invalid) { this.form.markAllAsTouched(); this.error.set('Choisissez le compte financier et la date.'); return; }
    if (v.method === 'check' && (!v.chequeNumber.trim() || !v.chequeDue)) { this.error.set('Chèque : saisissez son numéro et sa date d’échéance.'); return; }
    if (this.invoices().some((i) => this.invalid(i))) { this.error.set('Chaque montant affecté doit être positif et ne pas dépasser le reste dû.'); return; }
    if (this.allocated() > this.total()) { this.error.set('Les affectations dépassent le montant encaissé.'); return; }
    const allocations = this.invoices().filter((i) => this.amountOf(i.id) > 0).map((i) => ({ invoiceId: i.id, amountMinor: this.amountOf(i.id) }));
    const body = { customerId: this.customer(), treasuryAccountId: v.account, amountMinor: this.total(), method: v.method, paidAt: v.paidAt, allocations, ...(v.note.trim() && { note: v.note.trim() }),
      ...(v.method === 'check' ? { cheque: { number: v.chequeNumber.trim(), dueDate: v.chequeDue, ...(v.chequeBank.trim() && { bank: v.chequeBank.trim() }) } } : v.reference.trim() && { reference: v.reference.trim() }) };
    this.busy.set(true); this.error.set('');
    this.api.postOnce('/customer-receipts', body, this.key).subscribe({ next: (r) => this.dlg.close(r), error: (e) => { this.error.set(errorMessage(e)); this.busy.set(false); this.key = crypto.randomUUID(); } });
  }
}
