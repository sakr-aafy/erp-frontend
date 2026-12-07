import { DatePipe } from '@angular/common';
import { Component, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialog, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSelectModule } from '@angular/material/select';
import { Api } from '../../../../core/services/api.service';
import { AuthService } from '../../../../core/authentication/auth.service';
import { errorMessage } from '../../../../core/services/api';
import { ToastService } from '../../../../core/services/toast.service';
import { confirm } from '../../../../shared/components/confirm-dialog';
import { Icon } from '../../../../shared/components/icon';
import { AmountPipe, MoneyPipe, RatePipe } from '../../../../shared/pipes/money.pipe';
import { PAYMENT_STATUS, STATUS_LABELS, methodLabel } from '../../../purchases/purchase.labels';
import { PaymentDetailDialog } from '../../../purchases/payment-detail-dialog';
import { PaySupplierDialog } from '../../../purchases/supplier-payment-dialog';
import { DOC_PATHS, DOSSIER_STYLES, LINK_TYPES } from './dossier.shared';

/** Rattachement ultérieur d'un document existant du même fournisseur. */
@Component({
  selector: 'app-attach-dialog',
  imports: [AmountPipe, DatePipe, FormsModule, MatDialogModule, MatButtonModule, MatFormFieldModule, MatSelectModule],
  template: `<h2 mat-dialog-title>Rattacher un document existant</h2>
    <mat-dialog-content style="display:flex;flex-direction:column;min-width:min(520px,86vw)">
      <p class="muted">Seuls les documents du fournisseur du dossier, non rattachés ailleurs, sont proposés. Les frais d’un prestataire se rattachent dans « Frais et coût de revient ».</p>
      @if (error()) {<div style="color:var(--danger)" role="alert">{{ error() }}</div>}
      <mat-form-field appearance="outline"><mat-label>Type de document</mat-label><mat-select [(ngModel)]="type" (selectionChange)="load()">@for (t of data.types; track t) {<mat-option [value]="t">{{ labels[t] }}</mat-option>}</mat-select></mat-form-field>
      <mat-form-field appearance="outline"><mat-label>Document</mat-label><mat-select [(ngModel)]="documentId">@for (d of items(); track d.id) {<mat-option [value]="d.id">{{ d.number }}@if (d.externalRef) { · {{ d.externalRef }}} · {{ d.date | date: 'dd/MM/yyyy' : 'UTC' }}@if (type !== 'receipt') { · {{ d.amountMinor | amount: d.currency }}} @else { · {{ d.quantity }} reçu(s)}</mat-option>}</mat-select>
        @if (loaded() && !items().length) {<mat-hint>Aucun document disponible</mat-hint>}</mat-form-field>
    </mat-dialog-content>
    <mat-dialog-actions align="end"><button mat-button type="button" mat-dialog-close>Annuler</button><button mat-flat-button color="primary" type="button" (click)="save()" [disabled]="!documentId || saving()">Rattacher</button></mat-dialog-actions>`,
})
export class AttachDialog {
  data = inject<{ fileId: string; types: string[] }>(MAT_DIALOG_DATA); private dialogRef = inject(MatDialogRef<AttachDialog>); private api = inject(Api); labels = LINK_TYPES;
  type = this.data.types[0]!; documentId = ''; items = signal<any[]>([]); loaded = signal(false); error = signal(''); saving = signal(false);
  constructor() { this.load(); }
  load() { this.documentId = ''; this.loaded.set(false); this.api.get<{ items: any[] }>(`/imports/${this.data.fileId}/link-candidates`, { type: this.type }).subscribe({ next: (r) => { this.items.set(r.items); this.loaded.set(true); }, error: (e) => this.error.set(errorMessage(e)) }); }
  save() { this.saving.set(true); this.api.post(`/imports/${this.data.fileId}/links`, { type: this.type, documentId: this.documentId }).subscribe({ next: () => this.dialogRef.close(true), error: (e) => { this.error.set(errorMessage(e)); this.saving.set(false); } }); }
}

/** Onglet « Factures et paiements » : documents d'achat réels rattachés au dossier (aucun n'est obligatoire). */
@Component({
  selector: 'app-dossier-finance',
  imports: [AmountPipe, MoneyPipe, RatePipe, DatePipe, RouterLink, MatButtonModule, Icon],
  template: `
    <div class="head">
      @if (auth.has('imports:update') && file().status !== 'cancelled' && types().length) {<button mat-stroked-button type="button" (click)="attach()"><app-icon name="link" />Rattacher un document</button>}
      <span class="spacer"></span>
      @if (open() && auth.has('purchases:create')) {
        <a mat-stroked-button routerLink="/purchase-orders/new" [queryParams]="query()"><app-icon name="add" />Commande</a>
        <a mat-stroked-button routerLink="/purchase-invoices/new" [queryParams]="query()"><app-icon name="add" />Facture</a>
        <a mat-flat-button color="primary" routerLink="/goods-receipts/new" [queryParams]="query()"><app-icon name="add" />Réception</a>}
      @if (file().status !== 'cancelled' && auth.has('treasury:create')) {<button mat-stroked-button type="button" (click)="advance()"><app-icon name="payments" />Avance</button>}
    </div>
    @if (view().documents; as docs) {
      @for (group of groups; track group.key) {<div class="card sec" [attr.data-group]="group.key"><h3>{{ group.title }}</h3>
        @if (!docs[group.key].length) {<p class="muted">Aucun document rattaché.</p>}
        @else {<div class="table-wrap"><table class="t"><thead><tr><th>N°</th><th>Date</th><th>État</th><th class="r">{{ group.type === 'receipt' ? 'Quantité acceptée' : 'Montant' }}</th>@if (group.type === 'invoice') {<th class="r">Taux comptable</th><th class="r">Réglé</th>}<th></th></tr></thead>
          <tbody>@for (d of docs[group.key]; track d.id) {<tr><td><a [routerLink]="[paths[group.type], d.id]">{{ d.number ?? d.externalRef }}</a><small>{{ d.number ? d.externalRef : '' }}</small></td><td>{{ d.date | date: 'dd/MM/yyyy' : 'UTC' }}</td><td><span class="chip" [class.ok]="['validated', 'received', 'confirmed'].includes(d.status)">{{ status[d.status] ?? d.status }}</span></td>
            <td class="r">@if (group.type === 'receipt') {{{ d.quantity }}} @else {{{ d.amountMinor | amount: d.currency }}}@if (d.baseMinor !== null && d.currency !== baseCurrency()) {<small>{{ d.baseMinor | money }}</small>}</td>
            @if (group.type === 'invoice') {<td class="r">{{ d.exchangeRate ? (d.exchangeRate | rate) : '—' }}</td><td class="r">{{ d.paidMinor | amount: d.currency }}</td>}
            <td class="r">@if (d.id === file().sourceInvoiceId) {<span class="chip info">Facture source</span>} @else if (open() && auth.has('imports:update')) {<button mat-button type="button" (click)="detach(group.type, d)">Retirer</button>}</td></tr>}</tbody></table></div>}</div>}
    } @else {<p class="muted">Les documents d’achat nécessitent la permission « Achats — consulter ».</p>}
    <div class="card sec" data-group="payments"><h3>Paiements et avances</h3>
      @if (view().payments === null) {<p class="muted">Les paiements nécessitent la permission « Trésorerie — consulter ».</p>}
      @else if (!view().payments.length) {<p class="muted">Aucun paiement lié aux factures du dossier, ni avance rattachée.</p>}
      @else {<div class="table-wrap"><table class="t"><thead><tr><th>N°</th><th>Date</th><th>Mode</th><th class="r">Montant</th><th class="r">Taux réel</th><th class="r">Contre-valeur</th><th class="r">Frais bancaires</th><th class="r">Change (+ perte)</th><th></th></tr></thead>
        <tbody>@for (p of view().payments; track p.id) {<tr><td><button type="button" class="link" (click)="openPayment(p.id)">{{ p.number }}</button>@if (p.advance) {<small>Avance{{ p.availableMinor ? ' — disponible ' + (p.availableMinor | amount: p.currency) : '' }}</small>}@if (p.status !== 'active') {<small>Annulé</small>}</td>
          <td>{{ p.date | date: 'dd/MM/yyyy' : 'UTC' }}</td><td>{{ method(p.method) }}</td><td class="r">{{ p.amountMinor | amount: p.currency }}</td><td class="r">{{ p.exchangeRate ? (p.exchangeRate | rate) : '—' }}</td><td class="r">{{ p.debitedMinor | money }}</td><td class="r">{{ p.bankFeesMinor | money }}</td><td class="r">{{ p.fxMinor | money }}</td>
          <td class="r">@if (p.attached && auth.has('imports:update')) {<button mat-button type="button" (click)="detach('payment', p)">Retirer</button>}</td></tr>}</tbody></table></div>}</div>`,
  styles: DOSSIER_STYLES,
})
export class DossierFinance {
  fileId = input.required<string>(); view = input.required<any>(); file = input.required<any>(); baseCurrency = input.required<string>(); changed = output<void>();
  auth = inject(AuthService); private api = inject(Api); private dialog = inject(MatDialog); private toast = inject(ToastService);
  groups = [{ key: 'orders', type: 'order', title: 'Commandes fournisseur' }, { key: 'invoices', type: 'invoice', title: 'Factures commerciales' }, { key: 'receipts', type: 'receipt', title: 'Bons de réception' }];
  paths = DOC_PATHS; status: Record<string, string> = { ...STATUS_LABELS, ...PAYMENT_STATUS }; method = methodLabel;
  open = () => !['finalized', 'cancelled'].includes(this.file().status);
  query = () => ({ supplierId: this.file().supplierId, importDossierId: this.fileId() });
  types = () => [...(this.open() && this.auth.has('purchases:view') ? ['receipt', 'invoice', 'order'] : []), ...(this.auth.has('treasury:view') ? ['payment'] : [])];
  attach() { this.dialog.open(AttachDialog, { data: { fileId: this.fileId(), types: this.types() }, maxWidth: '95vw' }).afterClosed().subscribe((ok) => { if (ok) { this.toast.success('Document rattaché au dossier'); this.changed.emit(); } }); }
  detach(type: string, d: { id: string; number: string | null }) {
    confirm(this.dialog, { title: 'Retirer le document', message: `Retirer ${d.number ?? 'ce document'} du dossier ? Le document lui-même n’est pas modifié.`, confirmLabel: 'Retirer' }).subscribe((ok) => ok && this.api.post(`/imports/${this.fileId()}/links/remove`, { type, documentId: d.id }).subscribe({ next: () => { this.toast.success('Document retiré'); this.changed.emit(); }, error: (e) => this.toast.error(errorMessage(e)) }));
  }
  openPayment(id: string) { this.dialog.open(PaymentDetailDialog, { data: { id }, maxWidth: '95vw', autoFocus: 'dialog' }).afterClosed().subscribe(() => this.changed.emit()); }
  /** Avance au fournisseur, rattachée au dossier dès son enregistrement. */
  advance() {
    this.dialog.open(PaySupplierDialog, { data: { advance: true, supplierId: this.file().supplierId, supplierName: this.file().supplier?.name }, maxWidth: '95vw' }).afterClosed().subscribe((r) => {
      if (!r) return;
      this.api.post(`/imports/${this.fileId()}/links`, { type: 'payment', documentId: r.id }).subscribe({ next: () => { this.toast.success(`Avance ${r.number} enregistrée et rattachée`); this.changed.emit(); }, error: (e) => { this.toast.error(`Avance ${r.number} enregistrée, non rattachée : ${errorMessage(e)}`); this.changed.emit(); } });
    });
  }
}
