import { DatePipe } from '@angular/common';
import { Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatPaginatorModule, PageEvent } from '@angular/material/paginator';
import { MatSelectModule } from '@angular/material/select';
import { MatSortModule, Sort } from '@angular/material/sort';
import { MatTableModule } from '@angular/material/table';
import { debounceTime, distinctUntilChanged, merge } from 'rxjs';
import { Api } from '../../core/services/api.service';
import { AuthService } from '../../core/authentication/auth.service';
import { errorMessage } from '../../core/services/api';
import { ReferenceDataService } from '../../core/services/reference-data.service';
import { ToastService } from '../../core/services/toast.service';
import { EmptyState } from '../../shared/components/empty-state';
import { Icon } from '../../shared/components/icon';
import { PageHeader } from '../../shared/components/page-header';
import { Skeleton } from '../../shared/components/skeleton';
import { SupplierPicker, SupplierRef } from '../../shared/components/supplier-picker';
import { AmountPipe } from '../../shared/pipes/money.pipe';
import { STATUS_LABELS } from './purchase.labels';

interface Progress { state: 'none' | 'partial' | 'full'; pct: number; label: string; applicable?: boolean }
interface Row { id: string; number: string; status: string; supplier: { name: string }; orderDate: string; expectedDate: string | null; currency: string | null; totals: { totalTtcMinor: number }; reception: Progress; billing: Progress }

/** Liste des commandes d'achat, présentée comme la liste des factures proforma : avancements de réception et de facturation. */
@Component({
  selector: 'app-order-list',
  imports: [DatePipe, ReactiveFormsModule, RouterLink, MatTableModule, MatSortModule, MatPaginatorModule, MatButtonModule, Icon, MatFormFieldModule, MatInputModule, MatSelectModule, PageHeader, EmptyState, Skeleton, SupplierPicker, AmountPipe],
  template: `
    <div class="page">
      <app-page-header title="Commandes d’achat" subtitle="Suivi des réceptions et de la facturation ; la commande ne crée ni dette ni stock">
        @if (auth.has('purchases:create')) {<a mat-flat-button color="primary" routerLink="/purchase-orders/new"><app-icon name="add" />Nouvelle commande</a>}
      </app-page-header>
      <div class="card">
        <div class="toolbar-row">
          <mat-form-field appearance="outline" subscriptSizing="dynamic"><mat-label>Rechercher</mat-label><app-icon matPrefix name="search" /><input matInput [formControl]="search" placeholder="N° ou fournisseur" /></mat-form-field>
          <app-supplier-picker class="supplier" label="Fournisseur" [control]="supplier" [includeArchived]="true" />
          <mat-form-field appearance="outline" subscriptSizing="dynamic"><mat-label>Statut</mat-label>
            <mat-select [value]="status()" (selectionChange)="status.set($event.value); reload()"><mat-option value="">Tous</mat-option>@for (s of statuses; track s) {<mat-option [value]="s">{{ label[s] }}</mat-option>}</mat-select></mat-form-field>
          <mat-form-field appearance="outline" subscriptSizing="dynamic"><mat-label>Type d’achat</mat-label>
            <mat-select [value]="type()" (selectionChange)="type.set($event.value); reload()"><mat-option value="">Tous</mat-option><mat-option value="local">Local — Tunisie</mat-option><mat-option value="import">Import — Étranger</mat-option></mat-select></mat-form-field>
          <mat-form-field appearance="outline" subscriptSizing="dynamic" class="date"><mat-label>Du</mat-label><input matInput type="date" [formControl]="from" /></mat-form-field>
          <mat-form-field appearance="outline" subscriptSizing="dynamic" class="date"><mat-label>Au</mat-label><input matInput type="date" [formControl]="to" /></mat-form-field>
        </div>
        @if (loading() && !items().length) {<app-skeleton />}
        @else if (!items().length) {<app-empty-state icon="shopping_cart" message="Aucune commande ne correspond aux critères." />}
        @else {
          <div class="table-wrap"><table mat-table matSort (matSortChange)="onSort($event)" class="responsive orders" [dataSource]="items()">
            <ng-container matColumnDef="number"><th mat-header-cell *matHeaderCellDef mat-sort-header="number">Numéro</th><td mat-cell *matCellDef="let d" class="nw" data-label="Numéro"><a [routerLink]="[d.id]" class="lnk" (click)="$event.stopPropagation()"><strong>{{ d.number }}</strong></a></td></ng-container>
            <ng-container matColumnDef="supplier"><th mat-header-cell *matHeaderCellDef>Fournisseur</th><td mat-cell *matCellDef="let d" data-label="Fournisseur">{{ d.supplier?.name }}</td></ng-container>
            <ng-container matColumnDef="date"><th mat-header-cell *matHeaderCellDef mat-sort-header="orderDate">Date</th><td mat-cell *matCellDef="let d" data-label="Date">{{ d.orderDate | date: 'dd/MM/yyyy' : 'UTC' }}</td></ng-container>
            <ng-container matColumnDef="expected"><th mat-header-cell *matHeaderCellDef>Livraison prévue</th><td mat-cell *matCellDef="let d" data-label="Livraison prévue">{{ d.expectedDate ? (d.expectedDate | date: 'dd/MM/yyyy' : 'UTC') : '—' }}</td></ng-container>
            <ng-container matColumnDef="total"><th mat-header-cell *matHeaderCellDef class="r">Total TTC</th><td mat-cell *matCellDef="let d" class="r nw" data-label="Total TTC"><strong>{{ d.totals.totalTtcMinor | amount: d.currency }}</strong></td></ng-container>
            <ng-container matColumnDef="reception"><th mat-header-cell *matHeaderCellDef>Réception</th><td mat-cell *matCellDef="let d" data-label="Réception">
              @if (d.status === 'cancelled') {<span class="muted">Annulée</span>} @else if (d.status === 'draft') {<span class="muted">Brouillon à confirmer</span>} @else if (!d.reception.applicable) {<span class="muted">{{ d.reception.label }}</span>}
              @else {<div class="mini" [attr.title]="d.reception.label + ' — ' + d.reception.pct + ' %'"><span class="bar"><span [style.width.%]="d.reception.pct"></span></span><small>{{ d.reception.label }}</small></div>}</td></ng-container>
            <ng-container matColumnDef="billing"><th mat-header-cell *matHeaderCellDef>Facturation</th><td mat-cell *matCellDef="let d" data-label="Facturation">
              @if (d.status === 'cancelled' || d.status === 'draft') {<span class="muted">—</span>} @else {<div class="mini bill" [attr.title]="d.billing.label + ' — ' + d.billing.pct + ' %'"><span class="bar"><span [style.width.%]="d.billing.pct"></span></span><small>{{ d.billing.label }}</small></div>}</td></ng-container>
            <tr mat-header-row *matHeaderRowDef="cols"></tr><tr mat-row *matRowDef="let r; columns: cols" class="row" (click)="open(r)"></tr>
          </table></div>
        }
        <mat-paginator [length]="total()" [pageSize]="pageSize()" [pageIndex]="page()" [pageSizeOptions]="[10, 20, 50]" (page)="onPage($event)" />
      </div>
    </div>`,
  styles: `.nw{white-space:nowrap}.r{text-align:right!important}.supplier{min-width:220px;flex:1;max-width:320px}.date{max-width:160px}.mini{display:flex;flex-direction:column;gap:3px;min-width:110px}.mini .bar{height:6px;border-radius:999px;background:var(--brand-100);overflow:hidden}.mini .bar span{display:block;height:100%;background:var(--brand)}.mini.bill .bar{background:var(--accent-100)}.mini.bill .bar span{background:var(--accent)}.mini small{font-size:11px;color:var(--muted);line-height:1.3}.lnk{color:inherit;text-decoration:none}.row{cursor:pointer}.row:hover{background:var(--brand-50)}`,
})
export class OrderList {
  private api = inject(Api); private toast = inject(ToastService); private router = inject(Router); private destroy = inject(DestroyRef); auth = inject(AuthService); private ref = inject(ReferenceDataService);
  cols = ['number', 'supplier', 'date', 'expected', 'total', 'reception', 'billing'];
  statuses = ['draft', 'confirmed', 'partially_received', 'received', 'cancelled']; label = STATUS_LABELS;
  items = signal<Row[]>([]); total = signal(0); loading = signal(true); page = signal(0); pageSize = signal(20); status = signal(''); type = signal(''); sort = signal('');
  search = new FormControl('', { nonNullable: true }); from = new FormControl('', { nonNullable: true }); to = new FormControl('', { nonNullable: true }); supplier = new FormControl<SupplierRef | null>(null);
  ngOnInit() {
    this.ref.load$().subscribe();
    this.search.valueChanges.pipe(debounceTime(300), distinctUntilChanged(), takeUntilDestroyed(this.destroy)).subscribe(() => this.reload());
    merge(this.from.valueChanges, this.to.valueChanges, this.supplier.valueChanges).pipe(takeUntilDestroyed(this.destroy)).subscribe(() => this.reload());
    this.load();
  }
  reload() { this.page.set(0); this.load(); }
  load() {
    this.loading.set(true);
    this.api.get<{ items: Row[]; total: number }>('/purchase-orders', { page: this.page() + 1, limit: this.pageSize(), q: this.search.value, status: this.status(), purchaseType: this.type(), supplierId: this.supplier.value?.id ?? '', from: this.from.value, to: this.to.value, sort: this.sort() }).subscribe({
      next: (r) => { this.items.set(r.items); this.total.set(r.total); this.loading.set(false); }, error: (e) => { this.toast.error(errorMessage(e)); this.loading.set(false); } });
  }
  onSort(e: Sort) { this.sort.set(e.direction ? (e.direction === 'desc' ? '-' : '') + e.active : ''); this.reload(); }
  onPage(e: PageEvent) { this.page.set(e.pageIndex); this.pageSize.set(e.pageSize); this.load(); }
  open(d: Row) { this.router.navigate(['/purchase-orders', d.id]); }
}
