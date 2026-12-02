import { DatePipe } from '@angular/common';
import { Component, ElementRef, computed, inject, signal, viewChild } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormBuilder, FormGroupDirective, ReactiveFormsModule, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatPaginatorModule, PageEvent } from '@angular/material/paginator';
import { MatSelectModule } from '@angular/material/select';
import { Api } from '../../core/services/api.service';
import { AuthService } from '../../core/authentication/auth.service';
import { errorMessage } from '../../core/services/api';
import { ReferenceDataService } from '../../core/services/reference-data.service';
import { ToastService } from '../../core/services/toast.service';
import { confirm } from '../../shared/components/confirm-dialog';
import { EmptyState } from '../../shared/components/empty-state';
import { Icon } from '../../shared/components/icon';
import { PageHeader } from '../../shared/components/page-header';
import { Skeleton } from '../../shared/components/skeleton';
import { DecimalInput } from '../../shared/directives/decimal-input.directive';
import { MoneyPipe } from '../../shared/pipes/money.pipe';
import { METHODS, PAYMENT_STYLES, methodLabel, today } from './payments.labels';

interface Account { id: string; code: string; name: string; isActive: boolean; balanceMinor?: number }

/** Dépense directe : saisie et payée en une fois depuis une caisse ou une banque ; ni fournisseur, ni facture, ni dette. */
@Component({
  selector: 'app-direct-expense-page',
  imports: [DatePipe, MoneyPipe, DecimalInput, ReactiveFormsModule, RouterLink, MatButtonModule, MatFormFieldModule, MatInputModule, MatSelectModule, MatPaginatorModule, Icon, PageHeader, EmptyState, Skeleton],
  template: `<div class="page"><app-page-header title="Dépense directe" subtitle="La dépense est créée et payée immédiatement : le compte est débité une seule fois, sans règlement ni dette fournisseur">
      @if (auth.has('expenses:view')) {<a mat-stroked-button routerLink="/expenses"><app-icon name="list_alt" />Toutes les dépenses</a>}</app-page-header>
    @if (!canRecord) {<div class="card info"><app-icon name="lock" /> L’enregistrement d’une dépense directe demande les droits de saisie et de validation des dépenses. Sans ces deux droits, passez par le circuit habituel (saisie puis validation) dans le module Dépenses.</div>}
    @else {<form [formGroup]="form" #ngf="ngForm" class="card form-grid">
      @if (error()) {<p class="err full" role="alert">{{ error() }}</p>}
      <mat-form-field appearance="outline"><mat-label>Type</mat-label><input matInput value="Dépense directe" readonly /></mat-form-field>
      <mat-form-field appearance="outline"><mat-label>Catégorie</mat-label><mat-select formControlName="categoryId">@for (c of categories(); track c.id) {<mat-option [value]="c.id">{{ c.name }}</mat-option>} @empty {<mat-option disabled>Aucune catégorie : créez-en une dans Dépenses</mat-option>}</mat-select><mat-error>Catégorie requise</mat-error></mat-form-field>
      <mat-form-field appearance="outline"><mat-label>Date</mat-label><input matInput type="date" formControlName="date" [max]="today" /></mat-form-field>
      <mat-form-field appearance="outline"><mat-label>Montant ({{ ref.symbol() }})</mat-label><input matInput appDecimal formControlName="amount" /><mat-error>Montant positif requis</mat-error></mat-form-field>
      <mat-form-field appearance="outline"><mat-label>Mode de paiement</mat-label><mat-select formControlName="method">@for (m of methods; track m.key) {<mat-option [value]="m.key">{{ m.label }}</mat-option>}</mat-select></mat-form-field>
      <mat-form-field appearance="outline"><mat-label>Compte financier</mat-label><mat-select formControlName="account">@for (a of accounts(); track a.id) {<mat-option [value]="a.id">{{ a.code }} — {{ a.name }}@if (a.balanceMinor !== undefined) { ({{ a.balanceMinor | money }})}</mat-option>}</mat-select><mat-error>Compte requis</mat-error></mat-form-field>
      <mat-form-field appearance="outline"><mat-label>Bénéficiaire (facultatif)</mat-label><input matInput formControlName="beneficiary" /></mat-form-field>
      <mat-form-field appearance="outline"><mat-label>Référence (facultatif)</mat-label><input matInput formControlName="reference" /></mat-form-field>
      <mat-form-field appearance="outline" class="full"><mat-label>Description</mat-label><textarea matInput rows="2" formControlName="description"></textarea></mat-form-field>
      <div class="full file"><label>Justificatif (facultatif — PDF, PNG ou JPG, 5 Mo max)<input #file type="file" accept=".pdf,.png,.jpg,.jpeg" /></label></div>
      <div class="full actions"><button mat-flat-button color="primary" type="button" [disabled]="busy()" (click)="save(ngf)"><app-icon name="save" />Enregistrer la dépense</button>
        @if (balanceAfter() !== null) {<span class="muted" role="status">Solde du compte après la dépense : <strong [class.neg]="balanceAfter()! < 0">{{ balanceAfter() | money }}</strong></span>}</div></form>}

    <h3>Dernières dépenses directes</h3>
    <div class="card">@if (loading()) {<app-skeleton />} @else if (!items().length) {<app-empty-state icon="receipt" message="Aucune dépense directe." />} @else {
      <div class="table-wrap"><table class="t"><thead><tr><th>N°</th><th>Date</th><th>Catégorie</th><th>Bénéficiaire</th><th>Compte</th><th>Mode</th><th class="r">Montant</th><th>État</th></tr></thead><tbody>
        @for (e of items(); track e.id) {<tr><td><a [routerLink]="['/expenses', e.id]">{{ e.number }}</a></td><td>{{ e.date | date: 'dd/MM/yyyy' : 'UTC' }}</td><td>{{ e.label }}</td><td>{{ e.partyName || '—' }}</td><td>{{ e.accountName }}</td><td>{{ method(e.method) }}</td><td class="r" [class.cancelled]="e.status !== 'active'">{{ e.amountMinor | money }}</td>
          <td><span class="chip" [class.ok]="e.status === 'active'" [class.off]="e.status !== 'active'">{{ e.status === 'active' ? 'Payée' : 'Annulée' }}</span></td></tr>}</tbody></table></div>
      <mat-paginator [length]="total()" [pageSize]="10" [pageIndex]="page()" (page)="onPage($event)" hidePageSize />}</div></div>`,
  styles: `${PAYMENT_STYLES}.full{grid-column:1/-1}.actions{display:flex;gap:16px;flex-wrap:wrap;align-items:center}.file label{display:flex;flex-direction:column;gap:6px;font-size:13px;margin-bottom:16px}.t td,.t th{white-space:nowrap}`,
})
export class DirectExpensePage {
  private api = inject(Api); private toast = inject(ToastService); private dialog = inject(MatDialog); auth = inject(AuthService); ref = inject(ReferenceDataService);
  canRecord = this.auth.has('expenses:create') && this.auth.has('expenses:validate');
  methods = METHODS; method = (m: string) => (m ? methodLabel(m) : '—'); today = today(); private key = crypto.randomUUID(); private file = viewChild<ElementRef<HTMLInputElement>>('file');
  categories = signal<{ id: string; name: string }[]>([]); accounts = signal<Account[]>([]); items = signal<any[]>([]); total = signal(0); page = signal(0); loading = signal(true); busy = signal(false); error = signal('');
  private defaults = { categoryId: '', date: this.today, amount: null as number | null, method: 'cash', account: '', beneficiary: '', reference: '', description: '' };
  form = inject(FormBuilder).nonNullable.group({ categoryId: ['', Validators.required], date: [this.today, Validators.required], amount: [null as number | null, [Validators.required, Validators.min(0.001)]], method: ['cash'], account: ['', Validators.required], beneficiary: ['', Validators.minLength(2)], reference: [''], description: [''] });
  private value = toSignal(this.form.valueChanges, { initialValue: this.form.value });
  balanceAfter = computed(() => { this.value(); const v = this.form.getRawValue(); const a = this.accounts().find((x) => x.id === v.account); return a?.balanceMinor === undefined || !v.amount ? null : a.balanceMinor - this.ref.toMinor(v.amount); });
  ngOnInit() {
    this.ref.load$().subscribe(); this.load();
    if (!this.canRecord) return;
    this.form.valueChanges.subscribe(() => (this.key = crypto.randomUUID()));
    this.api.get('/expense-categories').subscribe({ next: (c) => this.categories.set(c.filter((x: { isActive: boolean }) => x.isActive)), error: (e) => this.error.set(errorMessage(e)) });
    this.loadAccounts();
  }
  private loadAccounts() { this.api.get('/payments/options').subscribe({ next: (o) => this.accounts.set(o.accounts.filter((a: Account) => a.isActive)), error: (e) => this.error.set(errorMessage(e)) }); }
  load() { this.api.get('/payments/operations', { type: 'direct_expense', page: this.page() + 1, limit: 10 }).subscribe({ next: (r) => { this.items.set(r.items); this.total.set(r.total); this.loading.set(false); }, error: (e) => { this.toast.error(errorMessage(e)); this.loading.set(false); } }); }
  onPage(e: PageEvent) { this.page.set(e.pageIndex); this.load(); }
  save(ngf: FormGroupDirective | unknown) {
    if (this.form.invalid) { this.form.markAllAsTouched(); this.error.set('Complétez la catégorie, le montant et le compte financier.'); return; }
    const v = this.form.getRawValue(); const account = this.accounts().find((a) => a.id === v.account)!;
    confirm(this.dialog, { title: 'Enregistrer la dépense directe', message: `${this.ref.format(this.ref.toMinor(v.amount))} seront débités immédiatement de « ${account.name} ».`, confirmLabel: 'Confirmer la dépense' }).subscribe((ok) => ok && this.send(ngf as { resetForm: (v: object) => void }));
  }
  private send(ngf: { resetForm: (v: object) => void }) {
    const v = this.form.getRawValue(); const attachment = this.file()?.nativeElement.files?.[0];
    const body = { categoryId: v.categoryId, amountMinor: this.ref.toMinor(v.amount), date: v.date, method: v.method, treasuryAccountId: v.account, ...(v.beneficiary.trim() && { beneficiary: v.beneficiary.trim() }), ...(v.reference.trim() && { reference: v.reference.trim() }), ...(v.description.trim() && { description: v.description.trim() }) };
    this.busy.set(true); this.error.set('');
    this.api.postOnce('/expenses/direct', body, this.key).subscribe({
      next: (e) => {
        const finish = () => { this.busy.set(false); ngf.resetForm(this.defaults); if (this.file()) this.file()!.nativeElement.value = ''; this.key = crypto.randomUUID(); this.page.set(0); this.load(); this.loadAccounts(); };
        if (!attachment) { this.toast.success(`Dépense ${e.number} enregistrée`); finish(); return; }
        // La dépense est déjà payée : un échec du justificatif ne la remet pas en cause, il se rejoint depuis sa fiche
        this.api.upload(`/expenses/${e.id}/attachments`, attachment).subscribe({ next: () => { this.toast.success(`Dépense ${e.number} enregistrée avec son justificatif`); finish(); }, error: (err) => { this.toast.error(`Dépense ${e.number} enregistrée, mais justificatif refusé : ${errorMessage(err)}`); finish(); } });
      },
      error: (e) => { this.error.set(errorMessage(e)); this.busy.set(false); this.key = crypto.randomUUID(); } });
  }
}
