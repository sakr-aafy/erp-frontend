import { DatePipe } from '@angular/common';
import { Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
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

/** Machines suivies par numéro de série : recherche, état, localisation, coût individuel et marge. */
@Component({
  selector: 'app-machine-list',
  imports: [MoneyPipe, DatePipe, ReactiveFormsModule, RouterLink, MatTableModule, MatPaginatorModule, MatButtonModule, MatFormFieldModule, MatInputModule, MatSelectModule, Icon, PageHeader, EmptyState, Skeleton],
  template: `<div class="page"><app-page-header title="Machines" subtitle="Une fiche par numéro de série : origine, coût individuel, localisation et traçabilité">
      @if (auth.has('reports:view') && auth.has('costCalculation:view')) {<a mat-stroked-button routerLink="/reports/machines"><app-icon name="bar_chart" />Rapport</a>}</app-page-header>
    <div class="card">
      <div class="toolbar-row">
        <mat-form-field appearance="outline" subscriptSizing="dynamic"><mat-label>Rechercher</mat-label><app-icon matPrefix name="search" /><input matInput [formControl]="q" placeholder="N° de série, référence, marque, modèle" /></mat-form-field>
        <mat-form-field appearance="outline" subscriptSizing="dynamic"><mat-label>État du stock</mat-label><mat-select [value]="status()" (selectionChange)="status.set($event.value); reload()"><mat-option value="">Tous</mat-option><mat-option value="available">En stock</mat-option><mat-option value="sold">Sortie (livrée)</mat-option><mat-option value="returned">Retournée</mat-option><mat-option value="scrapped">Rebut / sortie</mat-option></mat-select></mat-form-field>
        @if (auth.has('costCalculation:view')) {<mat-form-field appearance="outline" subscriptSizing="dynamic"><mat-label>Coût</mat-label><mat-select [value]="costStatus()" (selectionChange)="costStatus.set($event.value); reload()"><mat-option value="">Tous</mat-option><mat-option value="provisional">Provisoire</mat-option><mat-option value="final">Définitif</mat-option><mat-option value="unknown">Inconnu</mat-option></mat-select></mat-form-field>}
        @if (filtered()) {<span class="chip info">Liste filtrée <button type="button" class="x" (click)="clear()" aria-label="Retirer le filtre">✕</button></span>}
      </div>
      @if (loading() && !items().length) {<app-skeleton />}
      @else if (!items().length) {<app-empty-state icon="precision_manufacturing" message="Aucune machine. Les numéros de série apparaissent à la réception des articles suivis par série." />}
      @else {<div class="table-wrap"><table mat-table class="responsive compact" [dataSource]="items()">
        <ng-container matColumnDef="sn"><th mat-header-cell *matHeaderCellDef>N° de série</th><td mat-cell *matCellDef="let m" data-label="N° de série"><a [routerLink]="['/machines', m.id]">{{ m.serialNumber }}</a>@if (m.brand || m.model) {<br><small class="muted">{{ m.brand }} {{ m.model }}</small>}</td></ng-container>
        <ng-container matColumnDef="art"><th mat-header-cell *matHeaderCellDef>Article</th><td mat-cell *matCellDef="let m" data-label="Article">{{ m.reference }}<br><small class="muted">{{ m.productName }}</small></td></ng-container>
        <ng-container matColumnDef="state"><th mat-header-cell *matHeaderCellDef>État</th><td mat-cell *matCellDef="let m" data-label="État"><span class="chip" [class.ok]="m.status === 'available'" [class.off]="m.status !== 'available'">{{ m.statusLabel }}</span>@if (m.warehouse) {<br><small class="muted">{{ m.warehouse.code }}</small>}</td></ng-container>
        <ng-container matColumnDef="origin"><th mat-header-cell *matHeaderCellDef>Origine</th><td mat-cell *matCellDef="let m" data-label="Origine">{{ m.supplier?.name ?? '—' }}<br><small class="muted">{{ m.importFile?.number }}@if (m.receivedAt) { reçu le {{ m.receivedAt | date: 'dd/MM/yyyy' : 'UTC' }}}</small></td></ng-container>
        <ng-container matColumnDef="cost"><th mat-header-cell *matHeaderCellDef class="r">Coût individuel</th><td mat-cell *matCellDef="let m" class="r" data-label="Coût individuel">@if (m.cost) {<strong>{{ m.cost.totalMinor | money }}</strong><br><span class="chip" [class.accent]="m.cost.status !== 'final'" [class.solid]="m.cost.status === 'final'">{{ m.cost.status === 'final' ? 'Définitif' : 'Provisoire' }}</span>} @else {<span class="muted">—</span>}</td></ng-container>
        <ng-container matColumnDef="margin"><th mat-header-cell *matHeaderCellDef class="r">Marge brute</th><td mat-cell *matCellDef="let m" class="r" data-label="Marge brute">@if (m.margin && m.margin.marginMinor !== null) {<strong [class.neg]="m.margin.marginMinor < 0">{{ m.margin.marginMinor | money }}</strong><br><small class="muted">{{ pct(m.margin.rateOnCostPct) }} sur coût{{ m.margin.provisional ? ' (provisoire)' : '' }}</small>} @else {<span class="muted">{{ m.margin && m.margin.state !== 'in_stock' ? m.margin.stateLabel : '—' }}</span>}</td></ng-container>
        <tr mat-header-row *matHeaderRowDef="cols"></tr><tr mat-row *matRowDef="let r; columns: cols"></tr></table></div>}
      <mat-paginator [length]="total()" [pageSize]="20" [pageIndex]="page()" (page)="onPage($event)" hidePageSize /></div></div>`,
  styles: `.r{text-align:right!important}small{font-size:11px}.neg{color:var(--danger)}.x{border:0;background:none;color:inherit;cursor:pointer;font:inherit;padding:0 0 0 4px}table.compact td{padding-top:6px!important;padding-bottom:6px!important}`,
})
export class MachineList {
  private api = inject(Api); private toast = inject(ToastService); private route = inject(ActivatedRoute); private router = inject(Router); private destroy = inject(DestroyRef); auth = inject(AuthService); private ref = inject(ReferenceDataService);
  q = new FormControl('', { nonNullable: true }); status = signal(''); costStatus = signal(''); items = signal<any[]>([]); total = signal(0); page = signal(0); loading = signal(true);
  private preset: Record<string, string> = {}; filtered = signal(false);
  cols = ['sn', 'art', 'state', 'origin', ...(this.auth.has('costCalculation:view') ? ['cost', ...(this.auth.has('invoices:view') ? ['margin'] : [])] : [])];
  pct = (n: number | null) => (n === null ? '—' : `${String(n).replace('.', ',')} %`);
  ngOnInit() {
    this.ref.load$().subscribe();
    const p = this.route.snapshot.queryParamMap; for (const k of ['productId', 'supplierId', 'importFileId', 'warehouseId']) if (p.get(k)) this.preset[k] = p.get(k)!;
    this.filtered.set(!!Object.keys(this.preset).length);
    this.q.valueChanges.pipe(debounceTime(300), distinctUntilChanged(), takeUntilDestroyed(this.destroy)).subscribe(() => this.reload()); this.load();
  }
  clear() { this.preset = {}; this.filtered.set(false); void this.router.navigate(['/machines']); this.reload(); }
  reload() { this.page.set(0); this.load(); }
  load() { this.loading.set(true); this.api.get('/machines', { page: this.page() + 1, limit: 20, q: this.q.value, status: this.status(), costStatus: this.costStatus(), ...this.preset }).subscribe({ next: (r) => { this.items.set(r.items); this.total.set(r.total); this.loading.set(false); }, error: (e) => { this.toast.error(errorMessage(e)); this.loading.set(false); } }); }
  onPage(e: PageEvent) { this.page.set(e.pageIndex); this.load(); }
}
