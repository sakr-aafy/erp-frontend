import { DatePipe } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormBuilder, FormGroupDirective, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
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
import { prompt } from '../../shared/components/prompt-dialog';
import { Skeleton } from '../../shared/components/skeleton';
import { DecimalInput } from '../../shared/directives/decimal-input.directive';
import { MoneyPipe } from '../../shared/pipes/money.pipe';
import { PAYMENT_STYLES, TRANSFER_METHODS, today } from './payments.labels';

interface Account { id: string; code: string; name: string; isActive: boolean; balanceMinor?: number }
interface Transfer { id: string; number: string; fromAccountId: string; toAccountId: string; amountMinor: number; date: string; note: string | null; method: string | null; reference: string | null; status: string; cancelReason: string | null }

/** Virement entre comptes de la société : une sortie et une entrée liées ; ni recette ni dépense ; trésorerie globale inchangée. */
@Component({
  selector: 'app-transfers-page',
  imports: [DatePipe, MoneyPipe, DecimalInput, ReactiveFormsModule, RouterLink, MatButtonModule, MatFormFieldModule, MatInputModule, MatSelectModule, MatPaginatorModule, Icon, PageHeader, EmptyState, Skeleton],
  template: `<div class="page"><app-page-header title="Virement entre comptes" subtitle="Dépôt d’espèces, retrait ou virement interne : sans effet sur le résultat ni sur la trésorerie globale" />
    @if (auth.has('treasury:create')) {<form [formGroup]="form" #ngf="ngForm" class="card form-grid">
      @if (error()) {<p class="err full" role="alert">{{ error() }}</p>}
      <mat-form-field appearance="outline"><mat-label>Compte source</mat-label><mat-select formControlName="from">@for (a of active(); track a.id) {<mat-option [value]="a.id">{{ a.name }} ({{ a.balanceMinor | money }})</mat-option>}</mat-select><mat-error>Compte requis</mat-error></mat-form-field>
      <mat-form-field appearance="outline"><mat-label>Compte destination</mat-label><mat-select formControlName="to">@for (a of active(); track a.id) {<mat-option [value]="a.id" [disabled]="a.id === form.controls.from.value">{{ a.name }}</mat-option>}</mat-select><mat-error>Compte requis</mat-error></mat-form-field>
      <mat-form-field appearance="outline"><mat-label>Date</mat-label><input matInput type="date" formControlName="date" [max]="today" /></mat-form-field>
      <mat-form-field appearance="outline"><mat-label>Montant ({{ ref.symbol() }})</mat-label><input matInput appDecimal formControlName="amount" /><mat-error>Montant positif requis</mat-error></mat-form-field>
      <mat-form-field appearance="outline"><mat-label>Mode</mat-label><mat-select formControlName="method">@for (m of methods; track m.key) {<mat-option [value]="m.key">{{ m.label }}</mat-option>}</mat-select></mat-form-field>
      <mat-form-field appearance="outline"><mat-label>Référence</mat-label><input matInput formControlName="reference" /></mat-form-field>
      <mat-form-field appearance="outline" class="full"><mat-label>Description</mat-label><input matInput formControlName="note" /></mat-form-field>
      <div class="full actions"><button mat-flat-button color="primary" type="button" [disabled]="busy()" (click)="save(ngf)"><app-icon name="sync_alt" />Effectuer le virement</button>
        @if (preview(); as v) {<span class="muted" role="status">{{ v.from.name }} : <strong [class.neg]="v.fromAfter < 0">{{ v.fromAfter | money }}</strong> · {{ v.to.name }} : <strong>{{ v.toAfter | money }}</strong></span>}</div></form>}

    <h3>Virements</h3>
    <div class="card">@if (loading()) {<app-skeleton />} @else if (!items().length) {<app-empty-state icon="sync_alt" message="Aucun virement." />} @else {
      <div class="table-wrap"><table class="t"><thead><tr><th>N°</th><th>Date</th><th>De → vers</th><th class="r">Montant</th><th>Mode / référence</th><th>Description</th><th>État</th><th class="stick"></th></tr></thead><tbody>
        @for (t of items(); track t.id) {<tr [class.current]="t.id === highlight()"><td class="nw"><strong>{{ t.number }}</strong></td><td class="nw">{{ t.date | date: 'dd/MM/yyyy' : 'UTC' }}</td><td><a [routerLink]="['/payments/accounts', t.fromAccountId]">{{ name(t.fromAccountId) }}</a> → <a [routerLink]="['/payments/accounts', t.toAccountId]">{{ name(t.toAccountId) }}</a></td>
          <td class="r" [class.cancelled]="t.status !== 'active'">{{ t.amountMinor | money }}</td><td>{{ methodName(t.method) }}@if (t.reference) {<br><span class="muted small">{{ t.reference }}</span>}</td><td class="note">{{ t.note || '—' }}</td>
          <td><span class="chip" [class.ok]="t.status === 'active'" [class.off]="t.status !== 'active'" [attr.title]="t.cancelReason">{{ t.status === 'active' ? 'Effectué' : 'Annulé' }}</span></td>
          <td class="stick">@if (t.status === 'active' && auth.has('treasury:validate')) {<button mat-button color="warn" type="button" (click)="cancel(t)">Annuler</button>}</td></tr>}</tbody></table></div>
      <mat-paginator [length]="total()" [pageSize]="20" [pageIndex]="page()" (page)="onPage($event)" hidePageSize />}</div></div>`,
  styles: `${PAYMENT_STYLES}.full{grid-column:1/-1}.actions{display:flex;gap:16px;flex-wrap:wrap;align-items:center}.t th,.nw{white-space:nowrap}.t td.note{min-width:120px}tr.current td{background:var(--accent-50)}`,
})
export class TransfersPage {
  private api = inject(Api); private toast = inject(ToastService); private dialog = inject(MatDialog); private route = inject(ActivatedRoute); auth = inject(AuthService); ref = inject(ReferenceDataService);
  methods = TRANSFER_METHODS; today = today(); private key = crypto.randomUUID();
  accounts = signal<Account[]>([]); items = signal<Transfer[]>([]); total = signal(0); page = signal(0); loading = signal(true); busy = signal(false); error = signal(''); highlight = signal('');
  active = computed(() => this.accounts().filter((a) => a.isActive));
  private defaults = { from: '', to: '', date: this.today, amount: null as number | null, method: 'transfer', reference: '', note: '' };
  form = inject(FormBuilder).nonNullable.group({ from: ['', Validators.required], to: ['', Validators.required], date: [this.today, Validators.required], amount: [null as number | null, [Validators.required, Validators.min(0.001)]], method: ['transfer'], reference: [''], note: [''] });
  private value = toSignal(this.form.valueChanges, { initialValue: this.form.value });
  preview = computed(() => { this.value(); const v = this.form.getRawValue(); const from = this.accounts().find((a) => a.id === v.from); const to = this.accounts().find((a) => a.id === v.to); if (!from || !to || !v.amount || from.balanceMinor === undefined) return null; const m = this.ref.toMinor(v.amount); return { from, to, fromAfter: from.balanceMinor - m, toAfter: (to.balanceMinor ?? 0) + m }; });
  name = (id: string) => this.accounts().find((a) => a.id === id)?.name ?? '—';
  methodName = (m: string | null) => this.methods.find((x) => x.key === m)?.label ?? '—';
  ngOnInit() {
    this.ref.load$().subscribe(); this.highlight.set(this.route.snapshot.queryParamMap.get('id') ?? ''); this.loadAccounts(); this.load();
    this.form.valueChanges.subscribe(() => (this.key = crypto.randomUUID()));
    this.form.controls.from.valueChanges.subscribe((from) => { if (from && this.form.controls.to.value === from) this.form.controls.to.setValue(''); });
  }
  private loadAccounts() { this.api.get('/payments/options').subscribe({ next: (o) => this.accounts.set(o.accounts), error: (e) => this.error.set(errorMessage(e)) }); }
  load() { this.api.get('/treasury/transfers', { page: this.page() + 1, limit: 20 }).subscribe({ next: (r) => { this.items.set(r.items); this.total.set(r.total); this.loading.set(false); }, error: (e) => { this.toast.error(errorMessage(e)); this.loading.set(false); } }); }
  onPage(e: PageEvent) { this.page.set(e.pageIndex); this.load(); }
  save(ngf: FormGroupDirective | unknown) {
    if (this.form.invalid) { this.form.markAllAsTouched(); this.error.set('Choisissez les deux comptes et un montant positif.'); return; }
    const v = this.form.getRawValue(); if (v.from === v.to) { this.error.set('Les comptes source et destination doivent être différents.'); return; }
    confirm(this.dialog, { title: 'Confirmer le virement', message: `${this.ref.format(this.ref.toMinor(v.amount))} de « ${this.name(v.from)} » vers « ${this.name(v.to)} ».`, confirmLabel: 'Confirmer' }).subscribe((ok) => ok && this.send(ngf as { resetForm: (v: object) => void }));
  }
  private send(ngf: { resetForm: (v: object) => void }) {
    const v = this.form.getRawValue(); this.busy.set(true); this.error.set('');
    this.api.postOnce('/treasury/transfers', { fromAccountId: v.from, toAccountId: v.to, amountMinor: this.ref.toMinor(v.amount), date: v.date, method: v.method, ...(v.reference.trim() && { reference: v.reference.trim() }), ...(v.note.trim() && { note: v.note.trim() }) }, this.key)
      .subscribe({ next: (t) => { this.toast.success(`Virement ${t.number} effectué`); this.busy.set(false); ngf.resetForm(this.defaults); this.key = crypto.randomUUID(); this.page.set(0); this.load(); this.loadAccounts(); }, error: (e) => { this.error.set(errorMessage(e)); this.busy.set(false); this.key = crypto.randomUUID(); } });
  }
  cancel(t: Transfer) { prompt(this.dialog, { title: `Annuler le virement ${t.number}`, label: 'Motif de l’annulation', confirmLabel: 'Annuler le virement' }).subscribe((reason) => reason && this.api.post(`/treasury/transfers/${t.id}/cancel`, { reason }).subscribe({ next: () => { this.toast.success('Virement annulé (mouvements inverses créés)'); this.load(); this.loadAccounts(); }, error: (e) => this.toast.error(errorMessage(e)) })); }
}
