import { DatePipe } from '@angular/common';
import { Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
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
import { MoneyPipe } from '../../shared/pipes/money.pipe';
import { CustomerSearch } from '../customers/customer-search';
import { openAllocation } from './allocate-dialog';
import { METHODS, PAYMENT_STYLES, RECEIPT_CHEQUE, methodLabel, receiptState } from './payments.labels';
import { ReceiptDialog } from './receipt-dialog';

/** Encaissements clients : saisis avec ou sans facture, affectation immédiate ou ultérieure, chèques à suivre. */
@Component({
  selector: 'app-receipts-page',
  imports: [DatePipe, MoneyPipe, ReactiveFormsModule, RouterLink, MatTableModule, MatPaginatorModule, MatButtonModule, MatFormFieldModule, MatInputModule, MatSelectModule, Icon, PageHeader, EmptyState, Skeleton, CustomerSearch],
  template: `<div class="page"><app-page-header title="Encaissement client" subtitle="Avec ou sans facture ; le disponible s’affecte plus tard ; un chèque n’est crédité en banque qu’à son encaissement">
      @if (auth.has('invoices:update')) {<button mat-flat-button color="primary" type="button" (click)="create()"><app-icon name="add" />Nouvel encaissement</button>}</app-page-header>
    <div class="views" role="tablist" aria-label="Vues des encaissements">@for (v of views; track v.value) {<button type="button" role="tab" class="v" [class.on]="view() === v.value" [attr.aria-selected]="view() === v.value" (click)="setView(v.value)">{{ v.label }}</button>}</div>
    <div class="card">
      <div class="filters">
        <mat-form-field appearance="outline" subscriptSizing="dynamic" class="wide"><mat-label>Rechercher</mat-label><app-icon matPrefix name="search" /><input matInput [formControl]="q" placeholder="N°, client, référence, chèque" /></mat-form-field>
        <app-customer-search class="wide" label="Client" [pickOnly]="true" [filters]="{ status: 'all' }" (changed)="customer.set($event.customer?.id ?? ''); reload()" />
        @if (view() === 'cheques') {<mat-form-field appearance="outline" subscriptSizing="dynamic"><mat-label>Statut du chèque</mat-label><mat-select [value]="chequeStatus()" (selectionChange)="chequeStatus.set($event.value); reload()"><mat-option value="">Tous</mat-option>@for (s of chequeStatuses; track s[0]) {<mat-option [value]="s[0]">{{ s[1] }}</mat-option>}</mat-select></mat-form-field>}
        @else {<mat-form-field appearance="outline" subscriptSizing="dynamic"><mat-label>Mode</mat-label><mat-select [value]="method()" (selectionChange)="method.set($event.value); reload()"><mat-option value="">Tous</mat-option>@for (m of methods; track m.key) {<mat-option [value]="m.key">{{ m.label }}</mat-option>}</mat-select></mat-form-field>}
        <mat-form-field appearance="outline" subscriptSizing="dynamic"><mat-label>Compte</mat-label><mat-select [value]="account()" (selectionChange)="account.set($event.value); reload()"><mat-option value="">Tous</mat-option>@for (a of accounts(); track a.id) {<mat-option [value]="a.id">{{ a.name }}</mat-option>}</mat-select></mat-form-field>
        <mat-form-field appearance="outline" subscriptSizing="dynamic"><mat-label>Statut</mat-label><mat-select [value]="status()" (selectionChange)="status.set($event.value); reload()"><mat-option value="">Tous</mat-option><mat-option value="active">Valides</mat-option><mat-option value="cancelled">Annulés</mat-option><mat-option value="rejected">Rejetés</mat-option></mat-select></mat-form-field>
        <mat-form-field appearance="outline" subscriptSizing="dynamic"><mat-label>Du</mat-label><input matInput type="date" [formControl]="from" /></mat-form-field>
        <mat-form-field appearance="outline" subscriptSizing="dynamic"><mat-label>Au</mat-label><input matInput type="date" [formControl]="to" /></mat-form-field>
      </div>
      @if (loading() && !items().length) {<app-skeleton />}
      @else if (!items().length) {<app-empty-state icon="payments" [message]="view() === 'available' ? 'Aucun montant disponible à affecter.' : view() === 'cheques' ? 'Aucun chèque.' : 'Aucun encaissement.'" />}
      @else {<div class="table-wrap"><table mat-table class="responsive compact" [dataSource]="items()">
        <ng-container matColumnDef="n"><th mat-header-cell *matHeaderCellDef>Référence</th><td mat-cell *matCellDef="let p" data-label="Référence"><a [routerLink]="['/payments/customers', p.id]">{{ p.number ?? 'Sans numéro' }}</a>@if (p.cheque) {<br><small class="muted">Chèque {{ p.cheque.number }} · éch. {{ p.cheque.dueDate | date: 'dd/MM/yyyy' : 'UTC' }}</small>} @else if (p.reference) {<br><small class="muted">{{ p.reference }}</small>}</td></ng-container>
        <ng-container matColumnDef="d"><th mat-header-cell *matHeaderCellDef>Date</th><td mat-cell *matCellDef="let p" data-label="Date">{{ p.paidAt | date: 'dd/MM/yyyy' : 'UTC' }}</td></ng-container>
        <ng-container matColumnDef="c"><th mat-header-cell *matHeaderCellDef>Client</th><td mat-cell *matCellDef="let p" data-label="Client"><a [routerLink]="['/customers', p.customerId]">{{ p.customerName }}</a></td></ng-container>
        <ng-container matColumnDef="a"><th mat-header-cell *matHeaderCellDef class="r">Montant</th><td mat-cell *matCellDef="let p" class="r" data-label="Montant"><strong [class.cancelled]="p.status !== 'active'">{{ p.amountMinor | money }}</strong></td></ng-container>
        <ng-container matColumnDef="m"><th mat-header-cell *matHeaderCellDef>Mode</th><td mat-cell *matCellDef="let p" data-label="Mode">{{ label(p.method) }}</td></ng-container>
        <ng-container matColumnDef="acc"><th mat-header-cell *matHeaderCellDef>Compte</th><td mat-cell *matCellDef="let p" data-label="Compte">{{ p.accountName ?? '—' }}</td></ng-container>
        <ng-container matColumnDef="al"><th mat-header-cell *matHeaderCellDef class="r">Affecté</th><td mat-cell *matCellDef="let p" class="r" data-label="Affecté">{{ p.allocatedMinor | money }}</td></ng-container>
        <ng-container matColumnDef="u"><th mat-header-cell *matHeaderCellDef class="r">Disponible</th><td mat-cell *matCellDef="let p" class="r" data-label="Disponible">{{ p.availableMinor ? (p.availableMinor | money) : '—' }}</td></ng-container>
        <ng-container matColumnDef="s"><th mat-header-cell *matHeaderCellDef>Statut</th><td mat-cell *matCellDef="let p" data-label="Statut"><span class="chip" [class.ok]="state(p).chip === 'ok'" [class.off]="state(p).chip === 'off'" [class.warn]="state(p).chip === 'warn'" [class.info]="state(p).chip === 'info'">{{ state(p).label }}</span></td></ng-container>
        <ng-container matColumnDef="x"><th mat-header-cell *matHeaderCellDef><span class="cdk-visually-hidden">Actions</span></th><td mat-cell *matCellDef="let p" class="acts">
          <a mat-icon-button [routerLink]="['/payments/customers', p.id]" [attr.aria-label]="'Consulter ' + p.number" title="Consulter"><app-icon name="visibility" /></a>
          @if (p.availableMinor > 0 && auth.has('invoices:update')) {<button mat-icon-button type="button" (click)="allocate(p)" [attr.aria-label]="'Affecter ' + p.number" title="Affecter à des factures"><app-icon name="playlist_add" /></button>}</td></ng-container>
        <tr mat-header-row *matHeaderRowDef="cols"></tr><tr mat-row *matRowDef="let r; columns: cols"></tr></table></div>}
      <mat-paginator [length]="total()" [pageSize]="20" [pageIndex]="page()" (page)="onPage($event)" hidePageSize /></div></div>`,
  styles: `${PAYMENT_STYLES}.views{display:flex;gap:6px;flex-wrap:wrap;margin-bottom:12px}.v{padding:6px 16px;border:1px solid var(--border-strong);border-radius:999px;background:var(--surface);font:inherit;font-size:13px;font-weight:500;color:var(--text-2);cursor:pointer}.v.on{background:var(--brand);border-color:var(--brand);color:#fff}.v:focus-visible{outline:none;box-shadow:var(--ring)}
    small{font-size:11px}table.compact th,table.compact td{padding:0 5px!important;font-size:13px}table.compact th{font-size:11px;letter-spacing:0}table.compact .mat-column-x .mat-mdc-icon-button{--mat-icon-button-state-layer-size:30px;width:30px;height:30px;padding:3px}.acts{white-space:nowrap}td a{white-space:nowrap}`,
})
export class ReceiptsPage {
  private api = inject(Api); private dialog = inject(MatDialog); private toast = inject(ToastService); auth = inject(AuthService); ref = inject(ReferenceDataService); private route = inject(ActivatedRoute); private router = inject(Router); private destroy = inject(DestroyRef);
  cols = ['n', 'd', 'c', 'a', 'm', 'acc', 'al', 'u', 's', 'x']; methods = METHODS; label = methodLabel; state = receiptState; chequeStatuses = Object.entries(RECEIPT_CHEQUE);
  views = [{ value: '', label: 'Tous les encaissements' }, { value: 'available', label: 'Disponibles' }, { value: 'cheques', label: 'Chèques' }];
  view = signal(''); method = signal(''); chequeStatus = signal(''); status = signal(''); account = signal(''); customer = signal('');
  q = new FormControl('', { nonNullable: true }); from = new FormControl('', { nonNullable: true }); to = new FormControl('', { nonNullable: true });
  items = signal<any[]>([]); total = signal(0); page = signal(0); loading = signal(true); accounts = signal<{ id: string; name: string }[]>([]);
  ngOnInit() {
    this.ref.load$().subscribe(); this.view.set(this.route.snapshot.queryParamMap.get('view') ?? '');
    this.api.get('/payments/options').subscribe({ next: (o) => this.accounts.set(o.accounts), error: () => undefined });
    this.q.valueChanges.pipe(debounceTime(300), distinctUntilChanged(), takeUntilDestroyed(this.destroy)).subscribe(() => this.reload());
    for (const c of [this.from, this.to]) c.valueChanges.pipe(takeUntilDestroyed(this.destroy)).subscribe(() => this.reload());
    this.load();
  }
  setView(v: string) { this.view.set(v); this.reload(); }
  reload() { this.page.set(0); this.load(); }
  load() {
    this.loading.set(true);
    this.api.get('/customer-receipts', { page: this.page() + 1, limit: 20, q: this.q.value, customerId: this.customer(), accountId: this.account(), status: this.status(), from: this.from.value, to: this.to.value, available: this.view() === 'available', ...(this.view() === 'cheques' ? { method: 'check', chequeStatus: this.chequeStatus() } : { method: this.method() }) })
      .subscribe({ next: (r) => { this.items.set(r.items); this.total.set(r.total); this.loading.set(false); }, error: (e) => { this.toast.error(errorMessage(e)); this.loading.set(false); } });
  }
  onPage(e: PageEvent) { this.page.set(e.pageIndex); this.load(); }
  create() { this.dialog.open(ReceiptDialog, { data: {}, maxWidth: '96vw' }).afterClosed().subscribe((r) => { if (r) { this.toast.success(`Encaissement ${r.number} enregistré`); this.load(); } }); }
  allocate(p: { id: string; customerId: string; customerName: string }) { openAllocation(this.dialog, { kind: 'customer', partyId: p.customerId, partyName: p.customerName, paymentId: p.id }).subscribe((r) => { if (r) { this.toast.success('Affectation enregistrée'); this.load(); } }); }
}
