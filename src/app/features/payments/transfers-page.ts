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
import { ListToolbar } from './list-toolbar';
import { PAYMENT_STYLES, periodText } from './payments.labels';
import { Account, Transfer, TransferDetailDialog, TransferDialog } from './transfer-dialogs';

/** Virements entre comptes : la liste ; la saisie s'ouvre depuis le bouton « Ajouter un nouveau virement entre comptes ». */
@Component({
  selector: 'app-transfers-page',
  imports: [DatePipe, MoneyPipe, ReactiveFormsModule, RouterLink, MatButtonModule, MatFormFieldModule, MatInputModule, MatSelectModule, MatPaginatorModule, Icon, PageHeader, EmptyState, Skeleton, ListToolbar],
  template: `<div class="page"><app-page-header title="Virement entre comptes" subtitle="Dépôts, retraits et virements internes : ni recette ni dépense, trésorerie globale inchangée">
      @if (auth.has('treasury:create')) {<button mat-flat-button color="primary" type="button" (click)="create()"><app-icon name="add" />Ajouter un nouveau virement entre comptes</button>}</app-page-header>
    <app-list-toolbar [search]="q" placeholder="n°, référence, description" />
    <div class="total" role="status" aria-label="Total des virements">
      <div class="main"><span>Total des virements</span><strong>{{ totals()?.amountMinor ?? 0 | money }}</strong></div>
      @if (totals(); as t) {<div class="detail"><span>{{ t.count }} virement(s) effectué(s) {{ periodText() }}</span>@if (t.excludedCount) {<span>hors total : {{ t.excludedCount }} annulé(s)</span>}<span>ni recette ni dépense</span></div>}
    </div>
    <div class="card">
      <div class="filters">
        <mat-form-field appearance="outline" subscriptSizing="dynamic"><mat-label>Du</mat-label><input matInput type="date" [formControl]="from" /></mat-form-field>
        <mat-form-field appearance="outline" subscriptSizing="dynamic"><mat-label>Au</mat-label><input matInput type="date" [formControl]="to" /></mat-form-field>
        <mat-form-field appearance="outline" subscriptSizing="dynamic"><mat-label>Compte source</mat-label><mat-select [value]="source()" (selectionChange)="source.set($event.value); reload()"><mat-option value="">Tous</mat-option>@for (a of accounts(); track a.id) {<mat-option [value]="a.id">{{ a.name }}</mat-option>}</mat-select></mat-form-field>
        <mat-form-field appearance="outline" subscriptSizing="dynamic"><mat-label>Compte destination</mat-label><mat-select [value]="target()" (selectionChange)="target.set($event.value); reload()"><mat-option value="">Tous</mat-option>@for (a of accounts(); track a.id) {<mat-option [value]="a.id">{{ a.name }}</mat-option>}</mat-select></mat-form-field>
        <mat-form-field appearance="outline" subscriptSizing="dynamic"><mat-label>Statut</mat-label><mat-select [value]="status()" (selectionChange)="status.set($event.value); reload()"><mat-option value="">Tous</mat-option><mat-option value="active">Effectués</mat-option><mat-option value="cancelled">Annulés</mat-option></mat-select></mat-form-field>
        <button mat-button type="button" class="reset" (click)="reset()">Réinitialiser</button>
      </div>
      @if (loading() && !items().length) {<app-skeleton />} @else if (!items().length) {<app-empty-state icon="sync_alt" message="Aucun virement sur la période et les filtres choisis." />} @else {
      <div class="table-wrap"><table class="t"><thead><tr><th>Référence</th><th>Date</th><th>Compte source</th><th>Compte destination</th><th class="r">Montant</th><th>Statut</th><th class="stick">Actions</th></tr></thead><tbody>
        @for (t of items(); track t.id) {<tr [class.current]="t.id === highlight()"><td class="nw"><strong>{{ t.number }}</strong>@if (t.reference) {<br><small class="muted">{{ t.reference }}</small>}</td><td class="nw">{{ t.date | date: 'dd/MM/yyyy' : 'UTC' }}</td>
          <td><a [routerLink]="['/payments/accounts', t.fromAccountId]">{{ name(t.fromAccountId) }}</a></td><td><a [routerLink]="['/payments/accounts', t.toAccountId]">{{ name(t.toAccountId) }}</a></td>
          <td class="r" [class.cancelled]="t.status !== 'active'">{{ t.amountMinor | money }}</td>
          <td><span class="chip" [class.ok]="t.status === 'active'" [class.off]="t.status !== 'active'" [attr.title]="t.cancelReason">{{ t.status === 'active' ? 'Effectué' : 'Annulé' }}</span></td>
          <td class="stick nw"><button mat-icon-button type="button" (click)="detail(t)" [attr.aria-label]="'Consulter ' + t.number" title="Consulter"><app-icon name="visibility" /></button>
            @if (t.status === 'active' && auth.has('treasury:validate')) {<button mat-icon-button type="button" (click)="cancel(t)" [attr.aria-label]="'Annuler ' + t.number" title="Annuler le virement"><app-icon name="cancel" /></button>}</td></tr>}</tbody></table></div>}
      <mat-paginator [length]="total()" [pageSize]="20" [pageIndex]="page()" (page)="onPage($event)" hidePageSize /></div></div>`,
  styles: `${PAYMENT_STYLES}.t{width:100%}.t th,.nw{white-space:nowrap}tr.current td{background:var(--accent-50)}small{font-size:11px}`,
})
export class TransfersPage {
  private api = inject(Api); private toast = inject(ToastService); private dialog = inject(MatDialog); private route = inject(ActivatedRoute); private destroy = inject(DestroyRef); auth = inject(AuthService); ref = inject(ReferenceDataService);
  private period = defaultPeriod();
  q = new FormControl('', { nonNullable: true }); from = new FormControl(this.period.from, { nonNullable: true }); to = new FormControl(this.period.to, { nonNullable: true });
  source = signal(''); target = signal(''); status = signal(''); highlight = signal('');
  accounts = signal<Account[]>([]); items = signal<Transfer[]>([]); total = signal(0); page = signal(0); loading = signal(true);
  totals = signal<{ count: number; amountMinor: number; excludedCount: number } | null>(null); private request = 0;
  name = (id: string) => this.accounts().find((a) => a.id === id)?.name ?? '—';
  periodText = () => periodText(this.from.value, this.to.value);
  ngOnInit() {
    this.ref.load$().subscribe();
    const id = this.route.snapshot.queryParamMap.get('id') ?? ''; this.highlight.set(id);
    this.api.get('/payments/options').subscribe({ next: (o) => { this.accounts.set(o.accounts); if (id) this.openById(id); }, error: (e) => this.toast.error(errorMessage(e)) });
    this.q.valueChanges.pipe(debounceTime(300), distinctUntilChanged(), takeUntilDestroyed(this.destroy)).subscribe(() => this.reload());
    merge(this.from.valueChanges, this.to.valueChanges).pipe(takeUntilDestroyed(this.destroy)).subscribe(() => this.reload());
    this.load();
  }
  reload() { this.page.set(0); this.load(); }
  load() {
    const n = ++this.request; this.loading.set(true);
    this.api.get('/treasury/transfers', { page: this.page() + 1, limit: 20, q: this.q.value.trim(), from: this.from.value, to: this.to.value, fromAccountId: this.source(), toAccountId: this.target(), status: this.status() })
      .subscribe({ next: (r) => { if (n !== this.request) return; this.items.set(r.items); this.total.set(r.total); this.totals.set(r.totals); this.loading.set(false); }, error: (e) => { this.toast.error(errorMessage(e)); this.loading.set(false); } });
  }
  reset() { const p = defaultPeriod(); const quiet = { emitEvent: false }; this.from.setValue(p.from, quiet); this.to.setValue(p.to, quiet); this.q.setValue('', quiet); this.source.set(''); this.target.set(''); this.status.set(''); this.reload(); }
  onPage(e: PageEvent) { this.page.set(e.pageIndex); this.load(); }
  create() { this.dialog.open(TransferDialog, { maxWidth: '96vw', autoFocus: 'dialog' }).afterClosed().subscribe((r) => { if (!r) return; this.reload(); this.api.get('/payments/options').subscribe((o) => this.accounts.set(o.accounts)); }); }
  detail(t: Transfer) { this.dialog.open(TransferDetailDialog, { data: { transfer: t, from: this.name(t.fromAccountId), to: this.name(t.toAccountId) }, maxWidth: '96vw', autoFocus: 'dialog' }); }
  /** Lien depuis un mouvement ou l'historique : le virement s'ouvre même hors de la période affichée. */
  private openById(id: string) { this.api.get<Transfer>(`/treasury/transfers/${id}`).subscribe({ next: (t) => this.detail(t), error: (e) => this.toast.error(errorMessage(e)) }); }
  cancel(t: Transfer) { prompt(this.dialog, { title: `Annuler le virement ${t.number}`, label: 'Motif de l’annulation', confirmLabel: 'Annuler le virement' }).subscribe((reason) => reason && this.api.post(`/treasury/transfers/${t.id}/cancel`, { reason }).subscribe({ next: () => { this.toast.success('Virement annulé (mouvements inverses créés)'); this.load(); }, error: (e) => this.toast.error(errorMessage(e)) })); }
}
