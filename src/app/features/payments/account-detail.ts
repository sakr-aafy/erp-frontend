import { DatePipe } from '@angular/common';
import { Component, inject, input, signal } from '@angular/core';
import { FormsModule, FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialog, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatPaginatorModule, PageEvent } from '@angular/material/paginator';
import { MatSelectModule } from '@angular/material/select';
import { Api } from '../../core/services/api.service';
import { AuthService } from '../../core/authentication/auth.service';
import { errorMessage } from '../../core/services/api';
import { ReferenceDataService } from '../../core/services/reference-data.service';
import { ToastService } from '../../core/services/toast.service';
import { EmptyState } from '../../shared/components/empty-state';
import { ExportMenu } from '../../shared/components/export-menu';
import { Icon } from '../../shared/components/icon';
import { PageHeader } from '../../shared/components/page-header';
import { prompt } from '../../shared/components/prompt-dialog';
import { Skeleton } from '../../shared/components/skeleton';
import { DecimalInput } from '../../shared/directives/decimal-input.directive';
import { MoneyPipe } from '../../shared/pipes/money.pipe';
import { AccountDialog } from '../finance/finance-dialogs';
import { MOVEMENT_KIND, PAYMENT_STYLES, sourceLink, today } from './payments.labels';

/** Ajustement motivé : seule correction possible d'un solde ; il s'annule par un mouvement inverse. */
@Component({
  selector: 'app-adjustment-dialog',
  imports: [ReactiveFormsModule, MatDialogModule, MatButtonModule, MatFormFieldModule, MatInputModule, MatSelectModule, DecimalInput, MoneyPipe],
  template: `<h2 mat-dialog-title>Ajuster le solde — {{ data.name }}</h2>
    <form [formGroup]="form"><mat-dialog-content><div class="body">
      @if (error()) {<p class="err" role="alert">{{ error() }}</p>}
      <p class="muted">Solde actuel : <strong>{{ data.balanceMinor | money }}</strong>. L’ajustement crée un mouvement tracé et une écriture sur le compte « écarts de trésorerie ».</p>
      <mat-form-field appearance="outline"><mat-label>Sens</mat-label><mat-select formControlName="direction"><mat-option value="in">Ajouter au solde</mat-option><mat-option value="out">Retirer du solde</mat-option></mat-select></mat-form-field>
      <mat-form-field appearance="outline"><mat-label>Montant ({{ ref.symbol() }})</mat-label><input matInput appDecimal formControlName="amount" /></mat-form-field>
      <mat-form-field appearance="outline"><mat-label>Date</mat-label><input matInput type="date" formControlName="date" [max]="today" /></mat-form-field>
      <mat-form-field appearance="outline"><mat-label>Motif</mat-label><input matInput formControlName="reason" maxlength="300" /></mat-form-field>
    </div></mat-dialog-content>
    <mat-dialog-actions align="end"><button mat-button type="button" mat-dialog-close>Annuler</button><button mat-flat-button color="primary" type="button" [disabled]="busy()" (click)="save()">Enregistrer l’ajustement</button></mat-dialog-actions></form>`,
  styles: `.body{display:flex;flex-direction:column;min-width:min(420px,84vw)}.err{color:var(--danger)}`,
})
export class AdjustmentDialog {
  data = inject<{ id: string; name: string; balanceMinor: number }>(MAT_DIALOG_DATA); private dlg = inject(MatDialogRef<AdjustmentDialog>); private api = inject(Api); ref = inject(ReferenceDataService);
  today = today(); error = signal(''); busy = signal(false); private key = crypto.randomUUID();
  form = inject(FormBuilder).nonNullable.group({ direction: ['out'], amount: [null as number | null, [Validators.required, Validators.min(0.001)]], date: [this.today, Validators.required], reason: ['', [Validators.required, Validators.minLength(3)]] });
  save() {
    if (this.form.invalid) { this.form.markAllAsTouched(); this.error.set('Saisissez un montant positif et un motif (3 caractères minimum).'); return; }
    const v = this.form.getRawValue(); this.busy.set(true);
    this.api.postOnce('/treasury/adjustments', { accountId: this.data.id, direction: v.direction, amountMinor: this.ref.toMinor(v.amount), date: v.date, reason: v.reason.trim() }, this.key)
      .subscribe({ next: (r) => this.dlg.close(r), error: (e) => { this.error.set(errorMessage(e)); this.busy.set(false); this.key = crypto.randomUUID(); } });
  }
}

/** Fiche d'un compte : soldes, entrées et sorties réalisées, chèques en attente, mouvements liés à leur source. */
@Component({
  selector: 'app-account-detail',
  imports: [DatePipe, MoneyPipe, FormsModule, RouterLink, MatButtonModule, MatFormFieldModule, MatInputModule, MatPaginatorModule, MatSelectModule, Icon, PageHeader, EmptyState, ExportMenu, Skeleton],
  template: `<div class="page">@if (error()) {<div class="card"><app-empty-state icon="error" [message]="error()"><a mat-stroked-button routerLink="/payments/accounts">Retour aux comptes</a></app-empty-state></div>}
    @else if (!d()) {<div class="card"><app-skeleton /></div>} @else {
    <app-page-header [title]="d().account.name" [subtitle]="(d().account.type === 'bank' ? 'Banque' : 'Caisse') + ' · ' + d().account.code">
      <a mat-stroked-button routerLink="/payments/accounts"><app-icon name="arrow_back" />Comptes</a>
      <app-export-menu [path]="'/treasury/accounts/' + id() + '/statement'" [params]="{ from: f.from, to: f.to }" />
      @if (auth.has('treasury:update')) {<button mat-stroked-button type="button" (click)="edit()"><app-icon name="edit" />Modifier</button>}
      @if (auth.has('treasury:validate') && d().account.isActive) {<button mat-stroked-button type="button" (click)="adjust()"><app-icon name="calculate" />Ajuster le solde</button>}</app-page-header>
    <div class="kpis"><div class="card kpi"><span class="l">Solde initial</span><strong>{{ d().account.openingBalanceMinor | money }}</strong></div><div class="card kpi"><span class="l">Total des entrées</span><strong class="pos in">{{ d().totalInMinor | money }}</strong></div>
      <div class="card kpi"><span class="l">Total des sorties</span><strong class="out">{{ d().totalOutMinor | money }}</strong></div><div class="card kpi accent"><span class="l">Solde actuel (réalisé)</span><strong class="balance" [class.neg]="d().account.balanceMinor < 0">{{ d().account.balanceMinor | money }}</strong></div></div>
    <div class="card"><dl><div><dt>État</dt><dd><span class="chip" [class.ok]="d().account.isActive" [class.off]="!d().account.isActive">{{ d().account.isActive ? 'Actif' : 'Inactif' }}</span></dd></div><div><dt>Compte comptable</dt><dd>{{ d().account.accountCode || '—' }}</dd></div>
      @if (d().account.type === 'bank') {<div><dt>Banque</dt><dd>{{ d().account.bankName || '—' }}</dd></div><div><dt>RIB</dt><dd>{{ d().account.rib || '—' }}</dd></div><div><dt>IBAN</dt><dd>{{ d().account.iban || '—' }}</dd></div><div><dt>Code BIC / SWIFT</dt><dd>{{ d().account.bic || '—' }}</dd></div><div><dt>Rapproché jusqu’au</dt><dd>{{ d().account.lastReconciledDate ? (d().account.lastReconciledDate | date: 'dd/MM/yyyy' : 'UTC') : '—' }}</dd></div>}
      <div><dt>Découvert</dt><dd>{{ d().account.allowNegative ? 'Autorisé' : 'Non autorisé' }}</dd></div><div><dt>Mouvements</dt><dd>{{ d().movementCount }}</dd></div></dl></div>

    @if (d().pending.incoming.length || d().pending.outgoing.length) {<h3>Chèques en attente (non réalisés)</h3><div class="card pending">
      <p class="muted">À encaisser {{ d().pending.incomingMinor | money }} · à débiter {{ d().pending.outgoingMinor | money }} · solde prévisionnel <strong>{{ d().pending.projectedMinor | money }}</strong></p>
      <div class="table-wrap"><table class="t"><thead><tr><th>Chèque</th><th>Échéance</th><th>Tiers</th><th>Opération</th><th class="r">À encaisser</th><th class="r">À débiter</th></tr></thead><tbody>
        @for (c of pendingRows(); track c.id) {<tr><td>{{ c.chequeNumber }}</td><td>{{ c.dueDate | date: 'dd/MM/yyyy' : 'UTC' }}</td><td>{{ c.party }}</td><td><a [routerLink]="link(c.type, c.id)!.link">{{ c.number ?? 'Voir' }}</a></td><td class="r">{{ c.type === 'customer_receipt' ? (c.amountMinor | money) : '' }}</td><td class="r">{{ c.type === 'supplier_payment' ? (c.amountMinor | money) : '' }}</td></tr>}</tbody></table></div></div>}

    <h3>Mouvements réalisés</h3>
    <div class="card"><div class="filters"><mat-form-field appearance="outline" subscriptSizing="dynamic"><mat-label>Nature</mat-label><mat-select [(ngModel)]="f.kind" (selectionChange)="reload()"><mat-option value="">Toutes</mat-option>@for (k of kinds; track k[0]) {<mat-option [value]="k[0]">{{ k[1] }}</mat-option>}</mat-select></mat-form-field>
        <mat-form-field appearance="outline" subscriptSizing="dynamic"><mat-label>Du</mat-label><input matInput type="date" [(ngModel)]="f.from" (change)="reload()" /></mat-form-field><mat-form-field appearance="outline" subscriptSizing="dynamic"><mat-label>Au</mat-label><input matInput type="date" [(ngModel)]="f.to" (change)="reload()" /></mat-form-field></div>
      @if (!items().length) {<app-empty-state icon="swap_vert" message="Aucun mouvement." />} @else {<div class="table-wrap"><table class="t movements"><thead><tr><th>Date</th><th>Nature</th><th>Libellé</th><th>Source</th><th class="r">Entrée</th><th class="r">Sortie</th><th class="r">Solde après</th><th class="stick"></th></tr></thead><tbody>
        @for (m of items(); track m.id) {<tr><td>{{ m.date | date: 'dd/MM/yyyy' : 'UTC' }}</td><td>{{ kind(m.kind) }}@if (m.reversed) { <span class="chip off">Annulé</span>}</td><td class="label">{{ m.label }}</td>
          <td>@if (m.source && link(m.source.type, m.source.id); as l) {<a [routerLink]="l.link" [queryParams]="l.query">{{ m.source.number ?? 'Voir' }}</a>} @else {{{ m.source?.number ?? '—' }}}</td>
          <td class="r">{{ m.direction === 'in' ? (m.amountMinor | money) : '' }}</td><td class="r">{{ m.direction === 'out' ? (m.amountMinor | money) : '' }}</td><td class="r muted">{{ m.balanceAfterMinor | money }}</td>
          <td class="stick">@if (m.kind === 'adjustment' && !m.reversed && auth.has('treasury:validate')) {<button mat-button color="warn" type="button" (click)="cancelAdjustment(m)">Annuler</button>}</td></tr>}</tbody></table></div>}
      <mat-paginator [length]="total()" [pageSize]="20" [pageIndex]="page()" (page)="onPage($event)" hidePageSize /></div>
  }</div>`,
  styles: `${PAYMENT_STYLES}.t td,.t th{white-space:nowrap}.t td.label{white-space:normal;min-width:220px}`,
})
export class AccountDetail {
  id = input.required<string>(); private api = inject(Api); private dialog = inject(MatDialog); private toast = inject(ToastService); auth = inject(AuthService); ref = inject(ReferenceDataService);
  d = signal<any>(null); items = signal<any[]>([]); total = signal(0); page = signal(0); error = signal(''); f = { kind: '', from: '', to: '' };
  kinds = Object.entries(MOVEMENT_KIND); kind = (k: string) => MOVEMENT_KIND[k] ?? k; link = sourceLink;
  pendingRows = () => [...this.d().pending.incoming, ...this.d().pending.outgoing];
  ngOnInit() { this.ref.load$().subscribe(); this.load(); }
  load() { this.api.get(`/treasury/accounts/${this.id()}`).subscribe({ next: (r) => this.d.set(r), error: (e) => this.error.set(errorMessage(e)) }); this.movements(); }
  private movements() { this.api.get('/treasury/movements', { accountId: this.id(), page: this.page() + 1, limit: 20, ...this.f }).subscribe({ next: (r) => { this.items.set(r.items); this.total.set(r.total); }, error: (e) => this.toast.error(errorMessage(e)) }); }
  reload() { this.page.set(0); this.movements(); }
  onPage(e: PageEvent) { this.page.set(e.pageIndex); this.movements(); }
  edit() { this.dialog.open(AccountDialog, { data: this.d().account }).afterClosed().subscribe((r) => { if (r) { this.toast.success('Compte enregistré'); this.load(); } }); }
  adjust() { this.dialog.open(AdjustmentDialog, { data: this.d().account }).afterClosed().subscribe((r) => { if (r) { this.toast.success(`Ajustement ${r.number} enregistré`); this.load(); } }); }
  cancelAdjustment(m: { source: { id: string; number: string } }) { prompt(this.dialog, { title: `Annuler l’ajustement ${m.source.number}`, label: 'Motif', confirmLabel: 'Confirmer' }).subscribe((reason) => reason && this.api.post(`/treasury/adjustments/${m.source.id}/cancel`, { reason }).subscribe({ next: () => { this.toast.success('Ajustement annulé (mouvement inverse créé)'); this.load(); }, error: (e) => this.toast.error(errorMessage(e)) })); }
}
