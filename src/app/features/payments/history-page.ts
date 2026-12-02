import { DatePipe } from '@angular/common';
import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatPaginatorModule, PageEvent } from '@angular/material/paginator';
import { MatSelectModule } from '@angular/material/select';
import { debounceTime, distinctUntilChanged } from 'rxjs';
import { Api } from '../../core/services/api.service';
import { AuthService } from '../../core/authentication/auth.service';
import { errorMessage } from '../../core/services/api';
import { ReferenceDataService } from '../../core/services/reference-data.service';
import { ToastService } from '../../core/services/toast.service';
import { EmptyState } from '../../shared/components/empty-state';
import { ExportMenu } from '../../shared/components/export-menu';
import { Icon } from '../../shared/components/icon';
import { PageHeader } from '../../shared/components/page-header';
import { Skeleton } from '../../shared/components/skeleton';
import { SupplierPicker, SupplierRef } from '../../shared/components/supplier-picker';
import { AmountPipe, MoneyPipe } from '../../shared/pipes/money.pipe';
import { CustomerSearch } from '../customers/customer-search';
import { OPERATION_METHODS, OPERATION_TYPES, PAYMENT_STYLES, operationLabel, operationMethodLabel, sourceLink } from './payments.labels';

interface Total { type: string; currency: string; count: number; amountMinor: number; baseMinor: number; pendingMinor: number; availableMinor: number }

/** Historique unifié et indicateurs : les totaux portent sur toutes les opérations filtrées ; les devises restent séparées. */
@Component({
  selector: 'app-history-page',
  imports: [DatePipe, MoneyPipe, AmountPipe, ReactiveFormsModule, RouterLink, MatButtonModule, MatFormFieldModule, MatInputModule, MatSelectModule, MatPaginatorModule, Icon, PageHeader, EmptyState, ExportMenu, Skeleton, SupplierPicker, CustomerSearch],
  template: `<div class="page"><app-page-header title="Historique et rapports" subtitle="Toutes les opérations financières ; les virements et ajustements ne sont ni des recettes ni des dépenses ; une affectation ne déplace aucun argent">
      <a mat-stroked-button routerLink="/reports" [hidden]="!auth.has('reports:view')"><app-icon name="table_view" />Autres rapports</a>
      @if (auth.has('reports:view')) {<app-export-menu path="/payments/operations/export" [params]="exportParams()" />}</app-page-header>
    <div class="card"><div class="filters">
      <mat-form-field appearance="outline" subscriptSizing="dynamic" class="wide"><mat-label>Référence, numéro, tiers</mat-label><app-icon matPrefix name="search" /><input matInput [formControl]="q" /></mat-form-field>
      <mat-form-field appearance="outline" subscriptSizing="dynamic"><mat-label>Type d’opération</mat-label><mat-select [formControl]="type"><mat-option value="">Toutes</mat-option>@for (t of types(); track t.value) {<mat-option [value]="t.value">{{ t.label }}</mat-option>}</mat-select></mat-form-field>
      <mat-form-field appearance="outline" subscriptSizing="dynamic"><mat-label>Du</mat-label><input matInput type="date" [formControl]="from" /></mat-form-field>
      <mat-form-field appearance="outline" subscriptSizing="dynamic"><mat-label>Au</mat-label><input matInput type="date" [formControl]="to" /></mat-form-field>
      @if (auth.has('treasury:view') && auth.has('suppliers:view')) {<app-supplier-picker class="wide" label="Fournisseur" [control]="supplier" [includeArchived]="true" />}
      @if (auth.has('invoices:view') && auth.has('customers:view')) {<app-customer-search class="wide" label="Client" [pickOnly]="true" [filters]="{ status: 'all' }" (changed)="customer.setValue($event.customer?.id ?? '')" />}
      <mat-form-field appearance="outline" subscriptSizing="dynamic"><mat-label>Compte</mat-label><mat-select [formControl]="account"><mat-option value="">Tous</mat-option>@for (a of accounts(); track a.id) {<mat-option [value]="a.id">{{ a.name }}</mat-option>}</mat-select></mat-form-field>
      <mat-form-field appearance="outline" subscriptSizing="dynamic"><mat-label>Mode</mat-label><mat-select [formControl]="method"><mat-option value="">Tous</mat-option>@for (m of methods; track m.key) {<mat-option [value]="m.key">{{ m.label }}</mat-option>}</mat-select></mat-form-field>
      <mat-form-field appearance="outline" subscriptSizing="dynamic"><mat-label>Statut</mat-label><mat-select [formControl]="status"><mat-option value="">Tous</mat-option><mat-option value="active">Enregistrées</mat-option><mat-option value="cancelled">Annulées</mat-option><mat-option value="rejected">Rejetées</mat-option></mat-select></mat-form-field>
    </div></div>

    <h3>Totaux de la sélection</h3>
    @if (!totals().length) {<p class="muted">Aucune opération enregistrée pour ces critères (les annulations ne sont pas totalisées).</p>}
    <div class="kpis totals">@for (t of totals(); track t.type + t.currency) {<div class="card kpi" [attr.data-total]="t.type + ':' + t.currency"><span class="l">{{ label(t.type) }}{{ ref.isForeign(t.currency) ? ' (' + t.currency + ')' : '' }}</span><strong>{{ t.amountMinor | amount: t.currency }}</strong>
      <span class="muted small">{{ t.count }} opération(s)@if (ref.isForeign(t.currency)) { · {{ t.baseMinor | money }} au taux de chaque opération}@if (t.pendingMinor) { · dont {{ t.pendingMinor | amount: t.currency }} en chèques en attente}</span></div>}</div>

    <div class="card">@if (loading() && !items().length) {<app-skeleton />} @else if (!items().length) {<app-empty-state icon="history" message="Aucune opération." />} @else {
      <div class="table-wrap"><table class="t operations"><thead><tr><th>Date</th><th>Opération / N°</th><th>Tiers / objet</th><th class="r">Montant</th><th class="r">Disponible</th><th>Compte / mode</th><th>État</th></tr></thead><tbody>
        @for (o of items(); track o.type + o.id) {<tr><td class="nw">{{ o.date | date: 'dd/MM/yyyy' : 'UTC' }}</td><td>{{ label(o.type) }}<br>@if (link(o.type, o.id); as l) {<a class="nw" [routerLink]="l.link" [queryParams]="l.query">{{ o.number ?? 'Voir' }}</a>} @else {<a class="nw" [routerLink]="['/payments/accounts', o.accountId]">{{ o.number }}</a>}@if (o.reference) {<br><span class="muted small">Réf. {{ o.reference }}</span>}</td>
          <td class="party">@if (o.partyType === 'supplier') {<a [routerLink]="['/suppliers', o.partyId]" [queryParams]="{ tab: 'payments' }">{{ o.partyName }}</a>} @else if (o.partyType === 'customer') {<a [routerLink]="['/customers', o.partyId]" [queryParams]="{ tab: 'payments' }">{{ o.partyName }}</a>} @else {{{ o.partyName || o.label || '—' }}}</td>
          <td class="r" [class.cancelled]="o.status !== 'active'">{{ o.direction === 'out' ? '−' : o.direction === 'in' ? '+' : '' }} {{ o.amountMinor | amount: o.currency }}</td><td class="r">{{ o.availableMinor ? (o.availableMinor | amount: o.currency) : '—' }}</td>
          <td>{{ o.accountName ?? '—' }}@if (o.toAccountName) { → {{ o.toAccountName }}}@if (o.method) {<br><span class="muted small">{{ methodName(o.method) }}</span>}</td>
          <td><span class="chip" [class.ok]="o.status === 'active' && !o.pending" [class.warn]="o.pending" [class.off]="o.status !== 'active'">{{ o.status !== 'active' ? (o.status === 'rejected' ? 'Rejeté' : 'Annulé') : o.pending ? 'Chèque en attente' : 'Enregistré' }}</span></td></tr>}</tbody></table></div>}
      <mat-paginator [length]="total()" [pageSize]="pageSize()" [pageIndex]="page()" [pageSizeOptions]="[20, 50, 100]" (page)="onPage($event)" /></div>

    @if (overview(); as o) {
      <h2 class="section">Situation actuelle <span class="muted small">(indépendante de la période)</span></h2>
      <div class="kpis">
        @if (o.salesInvoices; as s) {<div class="card kpi invoices-sales"><span class="l">Factures de vente</span><strong>{{ s.paid }} réglées</strong><span class="muted small">{{ s.partial }} partiellement · {{ s.unpaid }} non réglées</span></div>}
        @if (o.purchaseInvoices; as s) {<div class="card kpi invoices-purchases"><span class="l">Factures d’achat</span><strong>{{ s.paid }} réglées</strong><span class="muted small">{{ s.partial }} partiellement · {{ s.unpaid }} non réglées</span></div>}
      </div>
      <div class="grid">
        @if (o.accounts) {<div class="card balances"><h3>Soldes des caisses et banques</h3><div class="table-wrap"><table class="t"><thead><tr><th>Compte</th><th class="r">Solde</th><th class="r">Chèques en attente</th></tr></thead><tbody>
          @for (a of o.accounts; track a.id) {<tr><td><a [routerLink]="['/payments/accounts', a.id]">{{ a.name }}</a> <span class="muted small">{{ a.type === 'bank' ? 'Banque' : 'Caisse' }}</span></td><td class="r" [class.neg]="a.balanceMinor < 0">{{ a.balanceMinor | money }}</td><td class="r small">@if (a.pendingInMinor) {+{{ a.pendingInMinor | money }} }@if (a.pendingOutMinor) {−{{ a.pendingOutMinor | money }}}@if (!a.pendingInMinor && !a.pendingOutMinor) {—}</td></tr>}</tbody></table></div></div>}
        @if (o.customerBalances) {<div class="card customer-balances"><h3>Disponibles des clients (non affectés)</h3>@if (!o.customerBalances.length) {<p class="muted">Aucun montant disponible.</p>} @else {<ul>@for (c of o.customerBalances.slice(0, 15); track c.id) {<li><a [routerLink]="['/customers', c.id]" [queryParams]="{ tab: 'payments' }">{{ c.name }}</a><strong>{{ c.availableMinor | money }}</strong></li>}</ul>
          <p class="sum">Total : <strong>{{ sum(o.customerBalances) | money }}</strong>@if (o.customerBalances.length > 15) { <span class="muted">({{ o.customerBalances.length }} clients)</span>}</p>}</div>}
        @if (o.supplierBalances) {<div class="card supplier-balances"><h3>Disponibles chez les fournisseurs (non affectés)</h3>@if (!o.supplierBalances.length) {<p class="muted">Aucun montant disponible.</p>} @else {<ul>@for (s of o.supplierBalances.slice(0, 15); track s.id + s.currency) {<li><a [routerLink]="['/suppliers', s.id]" [queryParams]="{ tab: 'payments' }">{{ s.name }}</a><strong>{{ s.availableMinor | amount: s.currency }}</strong></li>}</ul>
          <p class="sum">Contre-valeur totale au taux de chaque paiement : <strong>{{ sumBase(o.supplierBalances) | money }}</strong></p>}</div>}
      </div>}
  </div>`,
  styles: `${PAYMENT_STYLES}.t th,.nw{white-space:nowrap}.t td.party{min-width:140px}.section{margin:24px 0 12px}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(340px,100%),1fr));gap:16px;align-items:start}.grid h3{margin-top:0}
    ul{list-style:none;margin:0;padding:0}li{display:flex;justify-content:space-between;gap:12px;padding:6px 0;border-bottom:1px solid var(--border)}li strong{font-variant-numeric:tabular-nums;white-space:nowrap}.sum{margin:10px 0 0}.totals{grid-template-columns:repeat(auto-fit,minmax(220px,1fr))}`,
})
export class HistoryPage {
  private api = inject(Api); private toast = inject(ToastService); private destroy = inject(DestroyRef); auth = inject(AuthService); ref = inject(ReferenceDataService);
  methods = OPERATION_METHODS; label = operationLabel; methodName = operationMethodLabel; link = sourceLink;
  q = new FormControl('', { nonNullable: true }); type = new FormControl('', { nonNullable: true }); from = new FormControl('', { nonNullable: true }); to = new FormControl('', { nonNullable: true });
  supplier = new FormControl<SupplierRef | null>(null); customer = new FormControl('', { nonNullable: true }); account = new FormControl('', { nonNullable: true }); method = new FormControl('', { nonNullable: true }); status = new FormControl('', { nonNullable: true });
  items = signal<any[]>([]); totals = signal<Total[]>([]); total = signal(0); page = signal(0); pageSize = signal(20); loading = signal(true); accounts = signal<{ id: string; name: string }[]>([]); overview = signal<any>(null);
  private allowed = signal<string[]>([]);
  types = computed(() => OPERATION_TYPES.filter((t) => this.allowed().includes(t.value)));
  exportParams = signal<Record<string, string>>({});
  sum = (list: { availableMinor: number }[]) => list.reduce((s, x) => s + x.availableMinor, 0);
  sumBase = (list: { availableBaseMinor: number }[]) => list.reduce((s, x) => s + x.availableBaseMinor, 0);
  ngOnInit() {
    this.ref.load$().subscribe();
    this.api.get('/payments/options').subscribe({ next: (o) => this.accounts.set(o.accounts), error: () => undefined });
    if (['treasury:view', 'invoices:view', 'purchases:view'].some((p) => this.auth.has(p))) this.api.get('/payments/overview').subscribe({ next: (o) => this.overview.set(o), error: (e) => this.toast.error(errorMessage(e)) });
    this.q.valueChanges.pipe(debounceTime(300), distinctUntilChanged(), takeUntilDestroyed(this.destroy)).subscribe(() => this.reload());
    for (const c of [this.type, this.from, this.to, this.supplier, this.customer, this.account, this.method, this.status] as FormControl<unknown>[]) c.valueChanges.pipe(distinctUntilChanged(), takeUntilDestroyed(this.destroy)).subscribe(() => this.reload());
    this.load();
  }
  private filters(): Record<string, string> {
    const all = { q: this.q.value, type: this.type.value, from: this.from.value, to: this.to.value, supplierId: this.supplier.value?.id ?? '', customerId: this.customer.value, accountId: this.account.value, method: this.method.value, status: this.status.value };
    return Object.fromEntries(Object.entries(all).filter(([, v]) => v));
  }
  reload() { this.page.set(0); this.load(); }
  load() {
    const filters = this.filters(); this.exportParams.set(filters); this.loading.set(true);
    this.api.get('/payments/operations', { ...filters, page: this.page() + 1, limit: this.pageSize() }).subscribe({
      next: (r) => { this.items.set(r.items); this.totals.set(r.totals); this.total.set(r.total); this.allowed.set(r.allowedTypes); this.loading.set(false); },
      error: (e) => { this.toast.error(errorMessage(e)); this.loading.set(false); } });
  }
  onPage(e: PageEvent) { this.page.set(e.pageIndex); this.pageSize.set(e.pageSize); this.load(); }
}
