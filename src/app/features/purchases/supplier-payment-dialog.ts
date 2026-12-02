import { Component, computed, inject, signal } from '@angular/core';
import { FormBuilder, FormControl, ReactiveFormsModule, Validators } from '@angular/forms';
import { toSignal } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { Api } from '../../core/services/api.service';
import { errorMessage } from '../../core/services/api';
import { ReferenceDataService } from '../../core/services/reference-data.service';
import { DecimalInput } from '../../shared/directives/decimal-input.directive';
import { AmountPipe, RatePipe } from '../../shared/pipes/money.pipe';
import { METHODS, today } from './purchase.labels';
import { SupplierPicker, SupplierRef } from '../../shared/components/supplier-picker';

export interface SupplierPaymentData { supplierId?: string; supplierName?: string; invoice?: { id: string }; method?: string | null; /** Saisie d'une avance : aucune facture à choisir. */ advance?: boolean }
interface OpenInvoice { id: string; number: string; supplierInvoiceNumber: string; currency: string; exchangeRate: number; openMinor: number; dueDate: string }

/** Règlement fournisseur : factures d'une même devise, taux réellement appliqué, frais, chèque ; l'excédent est une avance. */
@Component({
  selector: 'app-supplier-payment-dialog',
  imports: [RatePipe, AmountPipe, DecimalInput, SupplierPicker, ReactiveFormsModule, MatDialogModule, MatButtonModule, MatFormFieldModule, MatInputModule, MatSelectModule],
  template: `<h2 mat-dialog-title>{{ data.advance ? 'Avance au fournisseur' : 'Règlement fournisseur' }}{{ data.supplierName ? ' — ' + data.supplierName : '' }}</h2>
    <form [formGroup]="form"><mat-dialog-content class="body">
      @if (error()) {<p class="err" role="alert">{{ error() }}</p>}
      @if (!data.supplierId) {<app-supplier-picker label="Fournisseur" [control]="supplierControl" [includeArchived]="true" />}
      <div class="grid">
        <mat-form-field appearance="outline"><mat-label>Type</mat-label><input matInput [value]="data.advance ? 'Paiement sans facture (affectation ultérieure)' : 'Paiement fournisseur'" readonly /></mat-form-field>
        <mat-form-field appearance="outline"><mat-label>Compte financier</mat-label><mat-select formControlName="account">@for (a of accounts(); track a.id) {<mat-option [value]="a.id">{{ a.code }} — {{ a.name }} ({{ a.balanceMinor | amount }})</mat-option>}</mat-select></mat-form-field>
        <mat-form-field appearance="outline"><mat-label>Mode de règlement</mat-label><mat-select formControlName="method">@for (m of methods; track m.key) {<mat-option [value]="m.key">{{ m.label }}</mat-option>}</mat-select></mat-form-field>
        <mat-form-field appearance="outline"><mat-label>Date</mat-label><input matInput type="date" formControlName="paidAt" [max]="today" /></mat-form-field>
        <mat-form-field appearance="outline"><mat-label>Devise du règlement</mat-label><mat-select formControlName="currency" (selectionChange)="changeCurrency()">@for (c of currencies(); track c) {<mat-option [value]="c">{{ c }}</mat-option>}</mat-select></mat-form-field>
        @if (method() === 'check') {
          <mat-form-field appearance="outline"><mat-label>N° du chèque</mat-label><input matInput formControlName="chequeNumber" /></mat-form-field>
          <mat-form-field appearance="outline"><mat-label>Banque</mat-label><input matInput formControlName="chequeBank" placeholder="Banque du compte" /></mat-form-field>
          <mat-form-field appearance="outline"><mat-label>Échéance du chèque</mat-label><input matInput type="date" formControlName="chequeDue" /></mat-form-field>
        } @else {<mat-form-field appearance="outline"><mat-label>Référence</mat-label><input matInput formControlName="reference" /></mat-form-field>}
        <mat-form-field appearance="outline" class="full"><mat-label>Description</mat-label><input matInput formControlName="note" maxlength="300" /></mat-form-field>
      </div>

      @if (!data.advance) {
        <strong>Affectation aux factures ({{ currency() }})</strong>
        @if (!visible().length) {<p class="muted">Aucune facture validée restant due dans cette devise : le montant saisi sera une avance.</p>}
        @for (i of visible(); track i.id) {<div class="inv"><div class="who"><strong>{{ i.number }}</strong> <span class="muted">({{ i.supplierInvoiceNumber }})</span><br><span class="muted">Reste dû {{ i.openMinor | amount: i.currency }}@if (ref.isForeign(i.currency)) { · taux de la facture {{ i.exchangeRate | rate }}}@if (amounts()[i.id]) { · reste après {{ i.openMinor - amounts()[i.id]! | amount: i.currency }}}</span></div>
          <mat-form-field appearance="outline" class="amt" subscriptSizing="dynamic"><mat-label>Montant</mat-label><input matInput type="number" min="0" [step]="1 / 10 ** dec()" [attr.value]="prefill(i)" [attr.aria-label]="'Montant à régler pour ' + i.number" (input)="setAmount(i, $any($event.target).value)" /></mat-form-field></div>}
      }
      <div class="grid">
        <mat-form-field appearance="outline"><mat-label>Montant total du règlement ({{ currency() }})</mat-label><input matInput appDecimal formControlName="total" [placeholder]="data.advance ? '' : 'Somme des affectations'" /><mat-hint>L’excédent devient une avance</mat-hint></mat-form-field>
        @if (foreign()) {
          <mat-form-field appearance="outline"><mat-label>Taux réellement appliqué</mat-label><input matInput appDecimal formControlName="rate" /><mat-hint>1 {{ currency() }} = … {{ ref.baseCurrency() }}</mat-hint></mat-form-field>
          <mat-form-field appearance="outline"><mat-label>Montant réellement débité ({{ ref.symbol() }})</mat-label><input matInput appDecimal formControlName="debited" [placeholder]="computedBase()" /><mat-hint>Hors frais ; vide = conversion au taux</mat-hint></mat-form-field>}
        @if (method() !== 'check') {<mat-form-field appearance="outline"><mat-label>Frais bancaires ({{ ref.symbol() }})</mat-label><input matInput appDecimal formControlName="fees" /></mat-form-field>}
      </div>
      <p class="sum" role="status">Total : <strong>{{ totalMinor() | amount: currency() }}</strong> · affecté {{ allocated() | amount: currency() }}@if (unallocated() > 0) { · <span class="adv">avance {{ unallocated() | amount: currency() }}</span>}</p>
      @if (method() === 'check') {<p class="muted small">La dette est réglée à la remise du chèque ; la banque n’est débitée qu’à son encaissement.</p>}
    </mat-dialog-content>
    <mat-dialog-actions align="end"><button mat-button type="button" mat-dialog-close>Annuler</button><button mat-flat-button color="primary" type="button" [disabled]="loading() || totalMinor() <= 0" (click)="save()">{{ data.advance ? 'Enregistrer l’avance' : 'Enregistrer le règlement' }}</button></mat-dialog-actions></form>`,
  styles: `.body{width:680px;max-width:100%;box-sizing:border-box;display:flex;flex-direction:column}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(240px,100%),1fr));gap:4px 12px}.inv{display:flex;gap:10px;align-items:center;margin-top:8px;flex-wrap:wrap}.who{flex:1;min-width:180px}.amt{width:160px}.err{color:var(--danger)}.full{grid-column:1/-1}app-supplier-picker{display:block;margin-bottom:12px}.sum{margin:10px 0 0}.adv{color:var(--accent-ink);font-weight:600}.small{font-size:12px}`,
})
export class PaySupplierDialog {
  data = inject<SupplierPaymentData>(MAT_DIALOG_DATA); private dlg = inject(MatDialogRef<PaySupplierDialog>); private api = inject(Api); ref = inject(ReferenceDataService); methods = METHODS;
  private key = crypto.randomUUID();
  error = signal(''); loading = signal(false); today = today(); accounts = signal<{ id: string; code: string; name: string; balanceMinor: number }[]>([]);
  invoices = signal<OpenInvoice[]>([]); amounts = signal<Record<string, number>>({}); private supplierCurrency = signal('');
  form = inject(FormBuilder).nonNullable.group({ supplier: [this.data.supplierId ?? ''], account: ['', Validators.required], method: [this.data.method || 'transfer'], paidAt: [this.today, Validators.required], reference: [''], currency: [''], chequeNumber: [''], chequeBank: [''], chequeDue: [''], note: [''],
    total: [null as number | null], rate: [null as number | null], debited: [null as number | null], fees: [null as number | null] });
  private value = toSignal(this.form.valueChanges, { initialValue: this.form.value });
  method = computed(() => { this.value(); return this.form.controls.method.value; });
  currency = computed(() => { this.value(); return this.form.controls.currency.value || this.ref.baseCurrency(); });
  dec = computed(() => this.ref.decimalsOf(this.currency()));
  foreign = computed(() => this.ref.isForeign(this.currency()));
  currencies = computed(() => [...new Set([...this.invoices().map((i) => i.currency), this.supplierCurrency(), ...this.ref.currencyCodes()].filter(Boolean))]);
  visible = computed(() => this.invoices().filter((i) => i.currency === this.currency()));
  allocated = computed(() => Object.values(this.amounts()).reduce((s, v) => s + v, 0));
  totalMinor = computed(() => { this.value(); const t = this.form.controls.total.value; return t ? this.ref.toMinor(t, this.dec()) : this.allocated(); });
  unallocated = computed(() => Math.max(0, this.totalMinor() - this.allocated()));
  computedBase = () => { const rate = this.form.controls.rate.value; return rate && this.foreign() ? String(this.ref.fromMinor(this.ref.toMinor(this.ref.fromMinor(this.totalMinor(), this.dec()) * rate))).replace('.', ',') : ''; };
  /** Valeur initiale d'un champ (unités principales) ; ensuite la saisie de l'utilisateur n'est jamais réécrite. */
  prefill = (i: OpenInvoice) => { const a = this.amounts()[i.id]; return this.data.invoice?.id === i.id && a !== undefined ? this.ref.fromMinor(a, this.dec()) : null; };
  supplierControl = new FormControl<SupplierRef | null>(null);
  ngOnInit() {
    this.supplierControl.valueChanges.subscribe((s) => { this.form.controls.supplier.setValue(s?.id ?? ''); if (s) this.pickSupplier(s.id); else { this.invoices.set([]); this.amounts.set({}); } });
    this.ref.load$().subscribe(() => { if (!this.form.controls.currency.value) this.form.controls.currency.setValue(this.ref.baseCurrency()); if (this.data.supplierId) this.pickSupplier(this.data.supplierId); });
    this.api.get('/treasury/accounts', { active: true }).subscribe((a) => { this.accounts.set(a); if (a.length === 1) this.form.controls.account.setValue(a[0].id); });
  }
  pickSupplier(id: string) {
    this.amounts.set({}); this.invoices.set([]);
    this.api.get(`/suppliers/${id}`).subscribe({ next: (s) => { this.supplierCurrency.set(s.currency ?? ''); if (this.data.advance && s.isForeign && s.currency) this.form.controls.currency.setValue(s.currency); }, error: () => undefined });
    this.api.get<{ items: OpenInvoice[] }>('/supplier-payments/open-invoices', { supplierId: id }).subscribe((r) => {
      this.invoices.set(r.items);
      const chosen = r.items.find((i) => i.id === this.data.invoice?.id) ?? (this.data.advance ? undefined : r.items[0]);
      if (chosen) this.form.controls.currency.setValue(chosen.currency);
      if (this.data.invoice && chosen) this.amounts.set({ [chosen.id]: chosen.openMinor });
    });
  }
  changeCurrency() { this.amounts.set({}); this.form.patchValue({ rate: null, debited: null }); }
  setAmount(i: { id: string }, raw: string) { const m = this.ref.toMinor(Number(raw), this.dec()); this.amounts.update((a) => { const n = { ...a }; if (m > 0) n[i.id] = m; else delete n[i.id]; return n; }); }
  save() {
    const v = this.form.getRawValue(); const supplierId = this.data.supplierId ?? v.supplier;
    if (!supplierId) { this.error.set('Choisissez le fournisseur.'); return; }
    if (this.form.invalid) { this.form.markAllAsTouched(); this.error.set('Choisissez le compte de trésorerie et la date.'); return; }
    if (v.method === 'check' && (!v.chequeNumber.trim() || !v.chequeDue)) { this.error.set('Chèque : saisissez son numéro et sa date d’échéance.'); return; }
    if (this.foreign() && !(v.rate! > 0)) { this.error.set(`Saisissez le taux réellement appliqué (${this.currency()}).`); return; }
    if (this.allocated() > this.totalMinor()) { this.error.set('Les affectations dépassent le montant du règlement.'); return; }
    const body = { supplierId, treasuryAccountId: v.account, method: v.method, paidAt: v.paidAt, ...(v.note.trim() && { note: v.note.trim() }), currency: this.currency(), allocations: Object.entries(this.amounts()).map(([purchaseInvoiceId, amountMinor]) => ({ purchaseInvoiceId, amountMinor })),
      ...(v.total && { amountMinor: this.totalMinor() }), ...(this.foreign() && { exchangeRate: v.rate, ...(v.debited && { debitedMinor: this.ref.toMinor(v.debited) }) }), ...(v.method !== 'check' && v.fees && { bankFeesMinor: this.ref.toMinor(v.fees) }),
      ...(v.method === 'check' ? { cheque: { number: v.chequeNumber.trim(), dueDate: v.chequeDue, ...(v.chequeBank.trim() && { bank: v.chequeBank.trim() }) } } : v.reference && { reference: v.reference }) };
    this.loading.set(true); this.error.set('');
    this.api.postOnce('/supplier-payments', body, this.key).subscribe({ next: (r) => this.dlg.close(r), error: (e) => { this.error.set(errorMessage(e)); this.loading.set(false); this.key = crypto.randomUUID(); } });
  }
}
