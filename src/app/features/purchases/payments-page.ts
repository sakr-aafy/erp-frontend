import { DatePipe } from '@angular/common';
import { Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatPaginatorModule, PageEvent } from '@angular/material/paginator';
import { MatSelectModule } from '@angular/material/select';
import { MatTableModule } from '@angular/material/table';
import { debounceTime, distinctUntilChanged } from 'rxjs';
import { Api } from '../../core/services/api.service';
import { AuthService } from '../../core/authentication/auth.service';
import { errorMessage } from '../../core/services/api';
import { ReferenceDataService } from '../../core/services/reference-data.service';
import { ToastService } from '../../core/services/toast.service';
import { EmptyState } from '../../shared/components/empty-state';
import { Icon } from '../../shared/components/icon';
import { PageHeader } from '../../shared/components/page-header';
import { Skeleton } from '../../shared/components/skeleton';
import { AmountPipe, RatePipe } from '../../shared/pipes/money.pipe';
import { PaymentDetailDialog } from './payment-detail-dialog';
import { CHEQUE_STATUS, METHODS, methodLabel, paymentState } from './purchase.labels';
import { PaySupplierDialog } from './supplier-payment-dialog';
import { SupplierPicker, SupplierRef } from '../../shared/components/supplier-picker';
import { openAllocation } from '../payments/allocate-dialog';
import { PAYMENT_STYLES, periodText } from '../payments/payments.labels';
import { ListToolbar } from '../payments/list-toolbar';
import { defaultPeriod } from '../../shared/utils/business-period';

interface Line { purchaseInvoiceId: string; number: string; status: string }

/** Menu unifié des paiements fournisseurs : règlements, avances disponibles et chèques à suivre. */
@Component({
  selector: 'app-payments-page',
  imports: [RatePipe, AmountPipe, DatePipe, ReactiveFormsModule, RouterLink, MatTableModule, MatPaginatorModule, MatButtonModule, MatFormFieldModule, MatInputModule, MatSelectModule, Icon, PageHeader, EmptyState, Skeleton, SupplierPicker, ListToolbar],
  template: `<div class="page"><app-page-header title="Paiement fournisseur" subtitle="Espèces, virements et chèques ; avances imputables ; un chèque n’est débité qu’à son encaissement">
      @if (auth.has('treasury:create')) {<button mat-stroked-button type="button" (click)="create(true)"><app-icon name="add" />Nouvelle avance</button><button mat-flat-button color="primary" type="button" (click)="create(false)"><app-icon name="add" />Nouveau règlement</button>}</app-page-header>
    <app-list-toolbar label="Vues des paiements" [views]="views" [view]="view()" (viewChange)="setView($event)" [search]="q" placeholder="n°, fournisseur, référence, chèque" />
    <div class="total" role="status" aria-label="Total des paiements">
      <div class="main"><span>Total des paiements</span>@for (c of totals()?.byCurrency ?? []; track c.currency) {<strong>{{ c.amountMinor | amount: c.currency }}</strong>} @empty {<strong>{{ 0 | amount }}</strong>}</div>
      @if (totals(); as t) {<div class="detail"><span>{{ periodText() }}</span>@for (c of t.byCurrency; track c.currency) {<span>{{ c.currency }} : {{ c.count }} paiement(s), réellement décaissé <b>{{ c.cashedMinor | amount: c.currency }}</b>@if (c.pendingChequesMinor) {, chèques à débiter <b>{{ c.pendingChequesMinor | amount: c.currency }}</b>}</span>}@if (t.byCurrency.length > 1) {<span>Les devises ne sont pas additionnées.</span>}@if (t.excludedCount) {<span>hors total : {{ t.excludedCount }} annulé(s) ou rejeté(s)</span>}</div>}
    </div>
    <div class="card">
      <div class="filters">
        @if (view() === 'cheques') {<mat-form-field appearance="outline" subscriptSizing="dynamic"><mat-label>Statut du chèque</mat-label><mat-select [value]="chequeStatus()" (selectionChange)="chequeStatus.set($event.value); reload()"><mat-option value="">À suivre et clos</mat-option>@for (s of chequeStatuses; track s[0]) {<mat-option [value]="s[0]">{{ s[1] }}</mat-option>}</mat-select></mat-form-field>}
        @else {<mat-form-field appearance="outline" subscriptSizing="dynamic"><mat-label>Mode</mat-label><mat-select [value]="method()" (selectionChange)="method.set($event.value); reload()"><mat-option value="">Tous</mat-option>@for (m of methods; track m.key) {<mat-option [value]="m.key">{{ m.label }}</mat-option>}</mat-select></mat-form-field>}
        <app-supplier-picker class="wide" label="Fournisseur" [control]="supplier" [includeArchived]="true" />
        <mat-form-field appearance="outline" subscriptSizing="dynamic"><mat-label>Compte</mat-label><mat-select [value]="account()" (selectionChange)="account.set($event.value); reload()"><mat-option value="">Tous</mat-option>@for (a of accounts(); track a.id) {<mat-option [value]="a.id">{{ a.name }}</mat-option>}</mat-select></mat-form-field>
        <mat-form-field appearance="outline" subscriptSizing="dynamic"><mat-label>Statut</mat-label><mat-select [value]="status()" (selectionChange)="status.set($event.value); reload()"><mat-option value="">Tous</mat-option><mat-option value="active">Valides</mat-option><mat-option value="cancelled">Annulés</mat-option><mat-option value="rejected">Rejetés</mat-option></mat-select></mat-form-field>
        <mat-form-field appearance="outline" subscriptSizing="dynamic"><mat-label>Du</mat-label><input matInput type="date" [formControl]="from" /></mat-form-field>
        <mat-form-field appearance="outline" subscriptSizing="dynamic"><mat-label>Au</mat-label><input matInput type="date" [formControl]="to" /></mat-form-field>
        <button mat-button type="button" class="reset" (click)="resetPeriod()" title="Du 1er janvier à aujourd’hui">Année en cours</button><button mat-button type="button" class="reset" (click)="allDates()">Toutes les dates</button>
      </div>
      @if (loading() && !items().length) {<app-skeleton />}
      @else if (!items().length) {<app-empty-state icon="payments" [message]="(view() === 'advances' ? 'Aucune avance disponible' : view() === 'cheques' ? 'Aucun chèque' : 'Aucun règlement fournisseur') + (from.value || to.value ? ' sur la période et les filtres choisis.' : '.')" />}
      @else {<div class="table-wrap"><table mat-table class="responsive compact" [dataSource]="items()">
        <ng-container matColumnDef="n"><th mat-header-cell *matHeaderCellDef>Référence</th><td mat-cell *matCellDef="let p" data-label="Référence"><a class="ref" [routerLink]="['/payments/suppliers', p.id]">{{ p.number }}</a>@if (p.cheque) {<br><small class="muted">Chèque {{ p.cheque.number }} · éch. {{ p.cheque.dueDate | date: 'dd/MM/yyyy' : 'UTC' }}</small>} @else if (p.reference) {<br><small class="muted">{{ p.reference }}</small>}</td></ng-container>
        <ng-container matColumnDef="d"><th mat-header-cell *matHeaderCellDef>Date</th><td mat-cell *matCellDef="let p" data-label="Date">{{ p.paidAt | date: 'dd/MM/yyyy' : 'UTC' }}</td></ng-container>
        <ng-container matColumnDef="s"><th mat-header-cell *matHeaderCellDef>Fournisseur</th><td mat-cell *matCellDef="let p" data-label="Fournisseur"><a [routerLink]="['/suppliers', p.supplierId]">{{ p.supplierName }}</a></td></ng-container>
        <ng-container matColumnDef="m"><th mat-header-cell *matHeaderCellDef>Mode</th><td mat-cell *matCellDef="let p" data-label="Mode">{{ label(p.method) }}</td></ng-container>
        <ng-container matColumnDef="a"><th mat-header-cell *matHeaderCellDef class="r">Montant</th><td mat-cell *matCellDef="let p" class="r" data-label="Montant"><strong>{{ p.foreignAmountMinor | amount: p.currency }}</strong>@if (ref.isForeign(p.currency)) {<br><small class="muted">au taux {{ p.exchangeRate | rate }}</small>}</td></ng-container>
        <ng-container matColumnDef="c"><th mat-header-cell *matHeaderCellDef>Devise</th><td mat-cell *matCellDef="let p" data-label="Devise">{{ p.currency ?? ref.baseCurrency() }}</td></ng-container>
        <ng-container matColumnDef="acc"><th mat-header-cell *matHeaderCellDef>Compte</th><td mat-cell *matCellDef="let p" data-label="Compte">{{ accountName(p.treasuryAccountId) }}</td></ng-container>
        <ng-container matColumnDef="al"><th mat-header-cell *matHeaderCellDef class="r">Affecté</th><td mat-cell *matCellDef="let p" class="r" data-label="Affecté"><div>{{ p.allocatedMinor + p.appliedMinor | amount: p.currency }}</div>@for (a of invoices(p); track $index) {<small><a [routerLink]="['/purchase-invoices', a.purchaseInvoiceId]">{{ a.number }}</a> </small>}</td></ng-container>
        <ng-container matColumnDef="u"><th mat-header-cell *matHeaderCellDef class="r">Non affecté</th><td mat-cell *matCellDef="let p" class="r" data-label="Non affecté">{{ p.availableMinor ? (p.availableMinor | amount: p.currency) : '—' }}</td></ng-container>
        <ng-container matColumnDef="t"><th mat-header-cell *matHeaderCellDef>Statut</th><td mat-cell *matCellDef="let p" data-label="Statut"><span class="chip" [class.ok]="state(p).chip === 'ok'" [class.off]="state(p).chip === 'off'" [class.warn]="state(p).chip === 'warn'">{{ state(p).label }}</span></td></ng-container>
        <ng-container matColumnDef="x"><th mat-header-cell *matHeaderCellDef></th><td mat-cell *matCellDef="let p" class="nowrap"><button mat-icon-button type="button" (click)="openDetail(p.id)" [attr.aria-label]="'Consulter ' + p.number" title="Consulter"><app-icon name="visibility" /></button>
          @if (p.availableMinor > 0 && canAllocate()) {<button mat-icon-button type="button" (click)="allocate(p)" [attr.aria-label]="'Affecter ' + p.number" title="Affecter à des factures"><app-icon name="playlist_add" /></button>}</td></ng-container>
        <tr mat-header-row *matHeaderRowDef="cols"></tr><tr mat-row *matRowDef="let r; columns: cols"></tr></table></div>}
      <mat-paginator [length]="total()" [pageSize]="20" [pageIndex]="page()" (page)="onPage($event)" hidePageSize /></div></div>`,
  styles: `${PAYMENT_STYLES}.nowrap{white-space:nowrap}.ref{white-space:nowrap}td small a{white-space:nowrap}.link:focus-visible{outline:none;box-shadow:var(--ring)}.total .main strong+strong{padding-left:14px;border-left:1px solid var(--brand-200)}
    .link{border:0;background:none;padding:0;font:inherit;font-weight:600;color:var(--brand);cursor:pointer}.r{text-align:right!important}small{font-size:11px}table.compact th,table.compact td{padding:0 4px!important;font-size:13px}table.compact th{font-size:11px;letter-spacing:0}table.compact .mat-column-x .mat-mdc-icon-button{--mat-icon-button-state-layer-size:30px;width:30px;height:30px;padding:3px}.chip{padding:2px 8px}`,
})
export class PaymentsPage {
  private api = inject(Api); private dialog = inject(MatDialog); private toast = inject(ToastService); auth = inject(AuthService); ref = inject(ReferenceDataService); private route = inject(ActivatedRoute); private destroy = inject(DestroyRef);
  cols = ['n', 'd', 's', 'a', 'c', 'm', 'acc', 'al', 'u', 't', 'x']; methods = METHODS; label = methodLabel; state = paymentState; chequeStatuses = Object.entries(CHEQUE_STATUS);
  views = [{ value: '', label: 'Tous les paiements' }, { value: 'advances', label: 'Avances disponibles' }, { value: 'cheques', label: 'Chèques' }];
  view = signal(''); method = signal(''); chequeStatus = signal(''); status = signal(''); account = signal(''); q = new FormControl('', { nonNullable: true });
  supplier = new FormControl<SupplierRef | null>(null); private period = defaultPeriod(); from = new FormControl(this.period.from, { nonNullable: true }); to = new FormControl(this.period.to, { nonNullable: true });
  totals = signal<{ baseCurrency: string; excludedCount: number; byCurrency: { currency: string; count: number; amountMinor: number; pendingChequesMinor: number; cashedMinor: number }[] } | null>(null);
  accounts = signal<{ id: string; name: string }[]>([]); accountName = (id: string) => this.accounts().find((a) => a.id === id)?.name ?? '—';
  canAllocate = () => this.auth.has('treasury:create') || this.auth.has('treasury:update');
  allocate(p: { id: string; supplierId: string; supplierName: string }) { openAllocation(this.dialog, { kind: 'supplier', partyId: p.supplierId, partyName: p.supplierName, paymentId: p.id }).subscribe((r) => { if (r) { this.toast.success('Affectation enregistrée'); this.load(); } }); }
  items = signal<any[]>([]); total = signal(0); page = signal(0); loading = signal(true);
  invoices = (p: { allocations: Line[]; applications: Line[] }) => [...p.allocations, ...p.applications].filter((a) => a.status === 'active');
  ngOnInit() {
    this.api.get('/payments/options').subscribe({ next: (o) => this.accounts.set(o.accounts), error: () => undefined });
    for (const c of [this.supplier, this.from, this.to] as FormControl<unknown>[]) c.valueChanges.pipe(takeUntilDestroyed(this.destroy)).subscribe(() => this.reload());
    this.ref.load$().subscribe(); this.view.set(this.route.snapshot.queryParamMap.get('view') ?? '');
    this.q.valueChanges.pipe(debounceTime(300), distinctUntilChanged(), takeUntilDestroyed(this.destroy)).subscribe(() => this.reload()); this.load();
    const id = this.route.snapshot.queryParamMap.get('id'); if (id) this.openDetail(id);
  }
  setView(v: string) { this.view.set(v); this.reload(); }
  resetPeriod() { const p = defaultPeriod(); this.setPeriod(p.from, p.to); }
  allDates() { this.setPeriod('', ''); }
  private setPeriod(from: string, to: string) { this.from.setValue(from, { emitEvent: false }); this.to.setValue(to, { emitEvent: false }); this.reload(); }
  periodText = () => periodText(this.from.value, this.to.value);
  reload() { this.page.set(0); this.load(); }
  load() {
    this.loading.set(true);
    this.api.get('/supplier-payments', { page: this.page() + 1, limit: 20, q: this.q.value, supplierId: this.supplier.value?.id, accountId: this.account(), status: this.status(), from: this.from.value, to: this.to.value, advances: this.view() === 'advances', ...(this.view() === 'cheques' ? { method: 'check', chequeStatus: this.chequeStatus() } : { method: this.method() }) })
      .subscribe({ next: (r) => { this.items.set(r.items); this.total.set(r.total); this.totals.set(r.totals); this.loading.set(false); }, error: (e) => { this.toast.error(errorMessage(e)); this.loading.set(false); } });
  }
  onPage(e: PageEvent) { this.page.set(e.pageIndex); this.load(); }
  create(advance: boolean) { this.dialog.open(PaySupplierDialog, { data: { advance }, maxWidth: '95vw' }).afterClosed().subscribe((r) => { if (r) { this.toast.success(`${advance ? 'Avance' : 'Règlement'} ${r.number} enregistré${advance ? 'e' : ''}`); this.load(); } }); }
  openDetail(id: string) { this.dialog.open(PaymentDetailDialog, { data: { id }, maxWidth: '95vw', autoFocus: 'dialog' }).afterClosed().subscribe(() => this.load()); }
}
