import { DatePipe } from '@angular/common';
import { Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatPaginatorModule, PageEvent } from '@angular/material/paginator';
import { MatSelectModule } from '@angular/material/select';
import { debounceTime, distinctUntilChanged, merge } from 'rxjs';
import { Api } from '../../core/services/api.service';
import { AuthService } from '../../core/authentication/auth.service';
import { errorMessage } from '../../core/services/api';
import { ReferenceDataService } from '../../core/services/reference-data.service';
import { ToastService } from '../../core/services/toast.service';
import { EmptyState } from '../../shared/components/empty-state';
import { Icon } from '../../shared/components/icon';
import { PageHeader } from '../../shared/components/page-header';
import { prompt } from '../../shared/components/prompt-dialog';
import { Skeleton } from '../../shared/components/skeleton';
import { MoneyPipe } from '../../shared/pipes/money.pipe';
import { defaultPeriod } from '../../shared/utils/business-period';
import { Category, openCategories } from '../finance/category-manager';
import { DirectExpenseDialog } from './direct-expense-dialog';
import { ListToolbar } from './list-toolbar';
import { METHODS, PAYMENT_STYLES, methodLabel, periodText } from './payments.labels';

interface Row { id: string; number: string; date: string; categoryName: string | null; description: string | null; beneficiary: string | null; amountMinor: number; method: string; treasuryAccountId: string | null; status: string; cancelReason: string | null }

/** Dépenses directes : la liste ; la saisie s'ouvre depuis le bouton « Ajouter une nouvelle dépense ». */
@Component({
  selector: 'app-direct-expense-page',
  imports: [DatePipe, MoneyPipe, ReactiveFormsModule, RouterLink, MatButtonModule, MatFormFieldModule, MatInputModule, MatSelectModule, MatPaginatorModule, Icon, PageHeader, EmptyState, Skeleton, ListToolbar],
  template: `<div class="page"><app-page-header title="Dépense directe" subtitle="Dépenses créées et payées immédiatement depuis une caisse ou une banque, sans dette fournisseur">
      @if (auth.has('expenses:view')) {<a mat-button routerLink="/expenses"><app-icon name="list_alt" />Toutes les dépenses</a>}
      <button mat-stroked-button type="button" (click)="categoriesDialog()"><app-icon name="category" />Gérer les catégories</button>
      @if (canRecord) {<button mat-flat-button color="primary" type="button" (click)="create()"><app-icon name="add" />Ajouter une nouvelle dépense</button>}</app-page-header>
    @if (!canRecord) {<div class="card info"><app-icon name="lock" /> L’enregistrement d’une dépense directe demande les droits de saisie et de validation des dépenses. Sans ces deux droits, passez par le circuit habituel (saisie puis validation) dans le module Dépenses.</div>}
    <app-list-toolbar [search]="q" placeholder="n°, catégorie, bénéficiaire, référence, description" />
    <div class="total" role="status" aria-label="Total des dépenses">
      <div class="main"><span>Total des dépenses</span><strong>{{ totals()?.amountMinor ?? 0 | money }}</strong></div>
      @if (totals(); as t) {<div class="detail"><span>{{ t.count }} dépense(s) payée(s) {{ periodText() }}</span>@if (t.excludedCount) {<span>hors total : {{ t.excludedCount }} annulée(s)</span>}</div>}
    </div>
    <div class="card">
      <div class="filters">
        <mat-form-field appearance="outline" subscriptSizing="dynamic"><mat-label>Catégorie</mat-label><mat-select [value]="category()" (selectionChange)="category.set($event.value); reload()"><mat-option value="">Toutes</mat-option>@for (c of categories(); track c.id) {<mat-option [value]="c.id">{{ c.name }}@if (c.archived) { (archivée)}</mat-option>}</mat-select></mat-form-field>
        <mat-form-field appearance="outline" subscriptSizing="dynamic"><mat-label>Du</mat-label><input matInput type="date" [formControl]="from" /></mat-form-field>
        <mat-form-field appearance="outline" subscriptSizing="dynamic"><mat-label>Au</mat-label><input matInput type="date" [formControl]="to" /></mat-form-field>
        <mat-form-field appearance="outline" subscriptSizing="dynamic"><mat-label>Mode</mat-label><mat-select [value]="method()" (selectionChange)="method.set($event.value); reload()"><mat-option value="">Tous</mat-option>@for (m of methods; track m.key) {<mat-option [value]="m.key">{{ m.label }}</mat-option>}</mat-select></mat-form-field>
        <mat-form-field appearance="outline" subscriptSizing="dynamic"><mat-label>Compte</mat-label><mat-select [value]="account()" (selectionChange)="account.set($event.value); reload()"><mat-option value="">Tous</mat-option>@for (a of accounts(); track a.id) {<mat-option [value]="a.id">{{ a.name }}</mat-option>}</mat-select></mat-form-field>
        <mat-form-field appearance="outline" subscriptSizing="dynamic"><mat-label>Bénéficiaire</mat-label><input matInput [formControl]="beneficiary" /></mat-form-field>
        <mat-form-field appearance="outline" subscriptSizing="dynamic"><mat-label>Statut</mat-label><mat-select [value]="status()" (selectionChange)="status.set($event.value); reload()"><mat-option value="">Tous</mat-option><mat-option value="validated">Payées</mat-option><mat-option value="cancelled">Annulées</mat-option></mat-select></mat-form-field>
        <button mat-button type="button" class="reset" (click)="reset()">Réinitialiser</button>
      </div>
      @if (loading() && !items().length) {<app-skeleton />} @else if (!items().length) {<app-empty-state icon="receipt" message="Aucune dépense directe sur la période et les filtres choisis." />} @else {
      <div class="table-wrap"><table class="t"><thead><tr><th>Référence</th><th>Date</th><th>Catégorie</th><th>Description</th><th>Bénéficiaire</th><th class="r">Montant</th><th>Mode</th><th>Compte</th><th class="stick">Actions</th></tr></thead><tbody>
        @for (e of items(); track e.id) {<tr><td class="nw"><a [routerLink]="['/expenses', e.id]">{{ e.number }}</a>@if (e.status !== 'validated') {<br><span class="chip off" [attr.title]="e.cancelReason">Annulée</span>}</td><td class="nw">{{ e.date | date: 'dd/MM/yyyy' : 'UTC' }}</td><td>{{ e.categoryName }}</td><td class="note">{{ e.description || '—' }}</td><td>{{ e.beneficiary || '—' }}</td>
          <td class="r" [class.cancelled]="e.status !== 'validated'">{{ e.amountMinor | money }}</td><td>{{ label(e.method) }}</td><td>{{ accountName(e.treasuryAccountId) }}</td>
          <td class="stick nw"><a mat-icon-button [routerLink]="['/expenses', e.id]" [attr.aria-label]="'Consulter ' + e.number" title="Consulter"><app-icon name="visibility" /></a>
            @if (e.status === 'validated' && auth.has('expenses:validate')) {<button mat-icon-button type="button" (click)="cancel(e)" [attr.aria-label]="'Annuler ' + e.number" title="Annuler la dépense"><app-icon name="cancel" /></button>}</td></tr>}</tbody></table></div>}
      <mat-paginator [length]="total()" [pageSize]="20" [pageIndex]="page()" (page)="onPage($event)" hidePageSize /></div></div>`,
  styles: `${PAYMENT_STYLES}.info{margin-bottom:12px}.t{width:100%}.t th,.nw{white-space:nowrap}.t td.note{min-width:140px;max-width:240px;overflow-wrap:anywhere}`,
})
export class DirectExpensePage {
  private api = inject(Api); private toast = inject(ToastService); private dialog = inject(MatDialog); private destroy = inject(DestroyRef); auth = inject(AuthService); ref = inject(ReferenceDataService);
  canRecord = this.auth.has('expenses:create') && this.auth.has('expenses:validate');
  methods = METHODS; label = (m: string) => (m ? methodLabel(m) : '—');
  private period = defaultPeriod();
  q = new FormControl('', { nonNullable: true }); beneficiary = new FormControl('', { nonNullable: true }); from = new FormControl(this.period.from, { nonNullable: true }); to = new FormControl(this.period.to, { nonNullable: true });
  category = signal(''); method = signal(''); account = signal(''); status = signal('');
  categories = signal<Category[]>([]); accounts = signal<{ id: string; name: string }[]>([]); items = signal<Row[]>([]); total = signal(0); page = signal(0); loading = signal(true);
  totals = signal<{ count: number; amountMinor: number; excludedCount: number } | null>(null); private request = 0;
  accountName = (id: string | null) => this.accounts().find((a) => a.id === id)?.name ?? '—';
  periodText = () => periodText(this.from.value, this.to.value);
  ngOnInit() {
    this.ref.load$().subscribe(); this.loadCategories();
    this.api.get('/payments/options').subscribe({ next: (o) => this.accounts.set(o.accounts), error: () => undefined });
    merge(this.q.valueChanges, this.beneficiary.valueChanges).pipe(debounceTime(300), takeUntilDestroyed(this.destroy)).subscribe(() => this.reload());
    merge(this.from.valueChanges, this.to.valueChanges).pipe(distinctUntilChanged(), takeUntilDestroyed(this.destroy)).subscribe(() => this.reload());
    this.load();
  }
  private loadCategories() { this.api.get<Category[]>('/expense-categories').subscribe({ next: (c) => this.categories.set(c), error: () => undefined }); }
  reload() { this.page.set(0); this.load(); }
  load() {
    const n = ++this.request; this.loading.set(true);
    this.api.get('/expenses', { direct: 'true', page: this.page() + 1, limit: 20, q: this.q.value.trim(), categoryId: this.category(), from: this.from.value, to: this.to.value, method: this.method(), accountId: this.account(), beneficiary: this.beneficiary.value.trim(), status: this.status() })
      .subscribe({ next: (r) => { if (n !== this.request) return; this.items.set(r.items); this.total.set(r.total); this.totals.set(r.totals); this.loading.set(false); }, error: (e) => { this.toast.error(errorMessage(e)); this.loading.set(false); } });
  }
  reset() {
    const p = defaultPeriod(); const quiet = { emitEvent: false };
    this.from.setValue(p.from, quiet); this.to.setValue(p.to, quiet); this.q.setValue('', quiet); this.beneficiary.setValue('', quiet);
    this.category.set(''); this.method.set(''); this.account.set(''); this.status.set(''); this.reload();
  }
  onPage(e: PageEvent) { this.page.set(e.pageIndex); this.load(); }
  create() { this.dialog.open(DirectExpenseDialog, { maxWidth: '96vw', autoFocus: 'dialog' }).afterClosed().subscribe((r) => { this.loadCategories(); if (r) this.reload(); }); }
  categoriesDialog() { openCategories(this.dialog).subscribe(() => { this.loadCategories(); this.load(); }); }
  cancel(e: Row) { prompt(this.dialog, { title: `Annuler la dépense ${e.number}`, label: 'Motif de l’annulation', confirmLabel: 'Annuler la dépense' }).subscribe((reason) => reason && this.api.post(`/expenses/${e.id}/cancel`, { reason }).subscribe({ next: () => { this.toast.success('Dépense annulée (mouvement inverse créé)'); this.load(); }, error: (err) => this.toast.error(errorMessage(err)) })); }
}
