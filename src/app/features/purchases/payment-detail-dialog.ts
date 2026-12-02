import { DatePipe } from '@angular/common';
import { Component, computed, inject, input, output, signal, viewChild } from '@angular/core';
import { FormBuilder, ReactiveFormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialog, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { Api } from '../../core/services/api.service';
import { AuthService } from '../../core/authentication/auth.service';
import { errorMessage } from '../../core/services/api';
import { DownloadService } from '../../core/services/download.service';
import { ReferenceDataService } from '../../core/services/reference-data.service';
import { Icon } from '../../shared/components/icon';
import { prompt } from '../../shared/components/prompt-dialog';
import { Skeleton } from '../../shared/components/skeleton';
import { DecimalInput } from '../../shared/directives/decimal-input.directive';
import { AmountPipe, MoneyPipe, RatePipe } from '../../shared/pipes/money.pipe';
import { CHEQUE_STATUS, methodLabel, paymentState, today } from './purchase.labels';
import { openAllocation } from '../payments/allocate-dialog';

const NEXT: Record<string, { status: string; label: string; icon: string }[]> = {
  issued: [{ status: 'deposited', label: 'Déposé', icon: 'move_to_inbox' }, { status: 'cashed', label: 'Encaisser', icon: 'verified' }, { status: 'rejected', label: 'Rejeté', icon: 'block' }, { status: 'cancelled', label: 'Annuler le chèque', icon: 'cancel' }],
  deposited: [{ status: 'cashed', label: 'Encaisser', icon: 'verified' }, { status: 'rejected', label: 'Rejeté', icon: 'block' }, { status: 'cancelled', label: 'Annuler le chèque', icon: 'cancel' }],
  cashed: [{ status: 'rejected', label: 'Rejet bancaire', icon: 'block' }],
};

/** Fiche d'un règlement : affectations, avance et imputations, suivi du chèque, justificatifs. */
@Component({
  selector: 'app-supplier-payment-view',
  imports: [RatePipe, AmountPipe, MoneyPipe, DatePipe, RouterLink, DecimalInput, ReactiveFormsModule, MatButtonModule, MatFormFieldModule, MatInputModule, MatSelectModule, Icon, Skeleton],
  template: `<div class="body">
      @if (error()) {<p class="err" role="alert">{{ error() }}</p>}
      @if (!p()) {<app-skeleton />} @else {
        <p class="head"><span class="chip" [class.ok]="state().chip === 'ok'" [class.off]="state().chip === 'off'" [class.warn]="state().chip === 'warn'">{{ state().label }}</span> <strong>{{ p().supplierName }}</strong> · {{ p().paidAt | date: 'dd/MM/yyyy' : 'UTC' }} · {{ method(p().method) }}@if (p().reference) { · réf. {{ p().reference }}}</p>
        <dl>
          <dt>Montant</dt><dd>{{ p().foreignAmountMinor | amount: p().currency }}</dd>
          @if (ref.isForeign(p().currency)) {<dt>Taux appliqué</dt><dd>{{ p().exchangeRate | rate }}</dd><dt>Contre-valeur hors frais</dt><dd>{{ p().amountMinor | money }}</dd><dt>Change réalisé</dt><dd [class.loss]="p().fxMinor > 0">{{ p().fxMinor === 0 ? 'Aucun' : (p().fxMinor > 0 ? 'Perte ' + ref.format(p().fxMinor) : 'Gain ' + ref.format(-p().fxMinor)) }}</dd>}
          <dt>Frais bancaires</dt><dd>{{ p().bankFeesMinor | money }}</dd>
          <dt>{{ p().cheque && p().cheque.status !== 'cashed' ? 'À débiter à l’encaissement' : 'Montant débité' }}</dt><dd>{{ p().debitMinor | money }}</dd>
          <dt>Affecté à des factures</dt><dd>{{ p().allocatedMinor + p().appliedMinor | amount: p().currency }}</dd>
          <dt>Non affecté (avance disponible)</dt><dd><strong class="available">{{ p().availableMinor | amount: p().currency }}</strong></dd>
          @if (p().note) {<dt>Description</dt><dd>{{ p().note }}</dd>}
        </dl>
        @if (p().availableMinor > 0 && canAllocate()) {<p><button mat-flat-button color="primary" type="button" (click)="allocate()"><app-icon name="playlist_add" />Affecter à des factures</button></p>}
        @if (p().cancelReason) {<p class="note">Motif : {{ p().cancelReason }}</p>}

        @if (p().allocations.length) {<h3>Factures réglées</h3><ul>@for (a of p().allocations; track a.purchaseInvoiceId) {<li class="initial"><span [class.cancelled]="a.status !== 'active'"><a [routerLink]="['/purchase-invoices', a.purchaseInvoiceId]" (click)="left.emit()">{{ a.number }}</a> — {{ a.amountMinor | amount: p().currency }}@if (a.fxMinor) { <span class="muted">(change {{ a.fxMinor | money }})</span>}</span>
          @if (a.status !== 'active') { <span class="muted">annulée : {{ a.cancelReason }}</span>} @else if (can('treasury:validate')) {<button mat-button type="button" (click)="unallocate(a)">Annuler l’affectation</button>}</li>}</ul>}

        @if (p().isAdvance) {<h3>Imputations de l’avance</h3>
          <ul>@for (a of p().applications; track a.id) {<li [class.cancelled]="a.status !== 'active'"><a [routerLink]="['/purchase-invoices', a.purchaseInvoiceId]" (click)="left.emit()">{{ a.number }}</a> — {{ a.amountMinor | amount: p().currency }} <span class="muted">le {{ a.date | date: 'dd/MM/yyyy' : 'UTC' }} · {{ a.userName }}@if (a.fxMinor) { · change {{ a.fxMinor | money }}}@if (a.status !== 'active') { · annulée : {{ a.cancelReason }}}</span>
            @if (a.status === 'active' && can('treasury:validate')) {<button mat-button type="button" (click)="unapply(a)">Annuler l’imputation</button>}</li>} @empty {<li class="muted">Aucune imputation.</li>}</ul>
          @if (p().availableMinor > 0 && canAllocate()) {
            <form [formGroup]="applyForm" class="row"><mat-form-field appearance="outline" subscriptSizing="dynamic" class="grow"><mat-label>Facture à imputer</mat-label><mat-select formControlName="invoice" (selectionChange)="pickInvoice($event.value)">@for (i of open(); track i.id) {<mat-option [value]="i.id">{{ i.number }} — reste {{ i.openMinor | amount: i.currency }}</mat-option>} @empty {<mat-option disabled>Aucune facture ouverte en {{ p().currency }}</mat-option>}</mat-select></mat-form-field>
              <mat-form-field appearance="outline" subscriptSizing="dynamic"><mat-label>Montant imputé</mat-label><input matInput appDecimal formControlName="amount" /></mat-form-field>
              <button mat-flat-button color="primary" type="button" [disabled]="busy()" (click)="apply()">Imputer</button></form>}}

        @if (p().cheque; as ch) {<h3>Chèque n° {{ ch.number }} — {{ ch.bank }}</h3>
          <p class="muted">Émis le {{ ch.issueDate | date: 'dd/MM/yyyy' : 'UTC' }} · échéance {{ ch.dueDate | date: 'dd/MM/yyyy' : 'UTC' }}@if (ch.cashedAt) { · débité le {{ ch.cashedAt | date: 'dd/MM/yyyy' : 'UTC' }}}</p>
          <ul>@for (h of ch.history; track $index) {<li>{{ h.label }} — {{ h.date | date: 'dd/MM/yyyy' : 'UTC' }} <span class="muted">· {{ h.userName }}@if (h.note) { · {{ h.note }}}</span></li>}</ul>
          @if (actions().length) {
            <form [formGroup]="chequeForm" class="row">
              <mat-form-field appearance="outline" subscriptSizing="dynamic"><mat-label>Date de l’opération</mat-label><input matInput type="date" formControlName="date" [max]="today" /></mat-form-field>
              <mat-form-field appearance="outline" subscriptSizing="dynamic" class="grow"><mat-label>Motif / observation</mat-label><input matInput formControlName="note" /></mat-form-field>
              @if (canCash()) {@if (ref.isForeign(p().currency)) {<mat-form-field appearance="outline" subscriptSizing="dynamic"><mat-label>Taux à l’encaissement</mat-label><input matInput appDecimal formControlName="rate" [placeholder]="p().exchangeRate | rate" /></mat-form-field>}
              <mat-form-field appearance="outline" subscriptSizing="dynamic"><mat-label>Frais à l’encaissement</mat-label><input matInput appDecimal formControlName="fees" /></mat-form-field>}</form>
            <div class="row">@for (a of actions(); track a.status) {<button mat-stroked-button type="button" [disabled]="busy()" (click)="cheque(a.status)"><app-icon [name]="a.icon" />{{ a.label }}</button>}</div>}}

        <h3>Justificatifs</h3>
        <ul>@for (f of p().attachments; track f.id) {<li><button mat-button type="button" (click)="download(f)"><app-icon name="picture_as_pdf" />{{ f.name }}</button></li>} @empty {<li class="muted">Aucun justificatif.</li>}</ul>
        @if (can('treasury:update')) {<label class="file">Joindre un justificatif (PDF, PNG, JPG)<input type="file" accept=".pdf,.png,.jpg,.jpeg" (change)="upload($any($event.target))" /></label>}
      }
    </div>`,
  styles: `.body{max-width:100%;box-sizing:border-box}.available{color:var(--brand)}.head{display:flex;gap:8px;align-items:center;flex-wrap:wrap}dl{display:grid;grid-template-columns:1fr auto;gap:4px 16px;margin:0}dt{color:var(--muted)}dd{margin:0;text-align:right;font-variant-numeric:tabular-nums}.loss{color:var(--danger)}h3{margin:16px 0 8px;font-size:15px}ul{margin:0;padding-left:18px}li{margin-bottom:4px;overflow-wrap:anywhere}.cancelled{text-decoration:line-through;opacity:.7}li.initial button{margin-left:8px}.row{display:flex;gap:10px;flex-wrap:wrap;align-items:center;margin-top:8px}.grow{flex:1 1 220px}.err{color:var(--danger)}.note{margin:8px 0 0}.file{display:flex;flex-direction:column;gap:4px;font-size:13px;margin-top:6px}`,
})
export class SupplierPaymentView {
  paymentId = input.required<string>(); changed = output<void>(); /** Un lien quitte la fiche. */ left = output<void>();
  private api = inject(Api); ref = inject(ReferenceDataService); private auth = inject(AuthService); private dialog = inject(MatDialog); private dl = inject(DownloadService);
  p = signal<any>(null); open = signal<any[]>([]); error = signal(''); busy = signal(false); today = today(); method = methodLabel; chequeLabel = CHEQUE_STATUS;
  private fb = inject(FormBuilder); private key = crypto.randomUUID();
  applyForm = this.fb.nonNullable.group({ invoice: [''], amount: [null as number | null] });
  chequeForm = this.fb.nonNullable.group({ date: [today()], note: [''], rate: [null as number | null], fees: [null as number | null] });
  state = computed(() => paymentState(this.p()));
  actions = computed(() => { const p = this.p(); if (!p?.cheque || p.status !== 'active') return []; return (NEXT[p.cheque.status] ?? []).filter((a) => this.auth.has(a.status === 'deposited' ? 'treasury:update' : 'treasury:validate') && this.auth.has('treasury:update')); });
  canCash = () => this.actions().some((a) => a.status === 'cashed');
  can = (perm: string) => this.auth.has(perm);
  canAllocate = () => this.auth.has('treasury:create') || this.auth.has('treasury:update');
  ngOnInit() { this.load(); }
  load() {
    this.api.get(`/supplier-payments/${this.paymentId()}`).subscribe({ next: (p) => { this.p.set(p); if (p.isAdvance && p.availableMinor > 0 && this.can('treasury:view')) this.api.get('/supplier-payments/open-invoices', { supplierId: p.supplierId, currency: p.currency }).subscribe((r) => this.open.set(r.items)); }, error: (e) => this.error.set(errorMessage(e)) });
  }
  private done(next: unknown) { this.p.set(next); this.changed.emit(); this.busy.set(false); this.error.set(''); this.key = crypto.randomUUID(); this.load(); }
  allocate() { openAllocation(this.dialog, { kind: 'supplier', partyId: this.p().supplierId, partyName: this.p().supplierName, paymentId: this.paymentId() }).subscribe((r) => r && this.done(r)); }
  unallocate(a: { purchaseInvoiceId: string; number: string }) { prompt(this.dialog, { title: `Annuler l’affectation à ${a.number}`, label: 'Motif', confirmLabel: 'Confirmer' }).subscribe((reason) => reason && this.api.post(`/supplier-payments/${this.paymentId()}/allocations/${a.purchaseInvoiceId}/cancel`, { reason }).subscribe({ next: (r) => this.done(r), error: this.failed })); }
  private failed = (e: unknown) => { this.error.set(errorMessage(e)); this.busy.set(false); this.key = crypto.randomUUID(); };
  pickInvoice(id: string) { const i = this.open().find((x) => x.id === id); if (i) this.applyForm.controls.amount.setValue(this.ref.fromMinor(Math.min(i.openMinor, this.p().availableMinor), this.ref.decimalsOf(i.currency))); }
  apply() {
    const v = this.applyForm.getRawValue(); if (!v.invoice || !(v.amount! > 0)) { this.error.set('Choisissez la facture et le montant à imputer.'); return; }
    this.busy.set(true);
    this.api.postOnce(`/supplier-payments/${this.paymentId()}/applications`, { purchaseInvoiceId: v.invoice, amountMinor: this.ref.toMinor(v.amount, this.ref.decimalsOf(this.p().currency)) }, this.key).subscribe({ next: (r) => { this.applyForm.reset(); this.done(r); }, error: this.failed });
  }
  unapply(a: { id: string; number: string }) { prompt(this.dialog, { title: `Annuler l’imputation sur ${a.number}`, label: 'Motif', confirmLabel: 'Confirmer' }).subscribe((reason) => reason && this.api.post(`/supplier-payments/${this.paymentId()}/applications/${a.id}/cancel`, { reason }).subscribe({ next: (r) => this.done(r), error: this.failed })); }
  cheque(status: string) {
    const v = this.chequeForm.getRawValue();
    if (['rejected', 'cancelled'].includes(status) && v.note.trim().length < 3) { this.error.set('Indiquez le motif (3 caractères minimum).'); return; }
    this.busy.set(true);
    this.api.postOnce(`/supplier-payments/${this.paymentId()}/cheque`, { status, date: v.date, ...(v.note.trim() && { note: v.note.trim() }), ...(status === 'cashed' && v.rate && { exchangeRate: v.rate }), ...(status === 'cashed' && v.fees && { bankFeesMinor: this.ref.toMinor(v.fees) }) }, this.key)
      .subscribe({ next: (r) => { this.chequeForm.patchValue({ note: '' }); this.done(r); }, error: this.failed });
  }
  cancel() { prompt(this.dialog, { title: `Annuler le règlement ${this.p().number}`, label: 'Motif de l’annulation', confirmLabel: 'Annuler le règlement' }).subscribe((reason) => reason && this.api.post(`/supplier-payments/${this.paymentId()}/cancel`, { reason }).subscribe({ next: (r) => this.done(r), error: this.failed })); }
  upload(input: HTMLInputElement) { const f = input.files?.[0]; if (!f) return; this.api.upload(`/supplier-payments/${this.paymentId()}/attachments`, f).subscribe({ next: (r) => { input.value = ''; this.done(r); }, error: this.failed }); }
  download(f: { id: string; name: string }) { this.dl.save(`/supplier-payments/${this.paymentId()}/attachments/${f.id}`, {}, f.name).subscribe({ error: this.failed }); }
}

/** La même fiche dans une boîte de dialogue (listes et fiches). */
@Component({
  selector: 'app-payment-detail-dialog',
  imports: [MatDialogModule, MatButtonModule, SupplierPaymentView],
  template: `<h2 mat-dialog-title>Règlement {{ view()?.p()?.number }}</h2>
    <mat-dialog-content><app-supplier-payment-view [paymentId]="data.id" (changed)="changed.set(true)" (left)="self.close(changed())" /></mat-dialog-content>
    <mat-dialog-actions align="end">@if (cancellable()) {<button mat-button color="warn" type="button" (click)="view()!.cancel()">Annuler le règlement</button>}<button mat-button type="button" [mat-dialog-close]="changed()">Fermer</button></mat-dialog-actions>`,
  styles: `app-supplier-payment-view{display:block;width:660px;max-width:100%}`,
})
export class PaymentDetailDialog {
  data = inject<{ id: string }>(MAT_DIALOG_DATA); private auth = inject(AuthService); self = inject(MatDialogRef<PaymentDetailDialog>);
  view = viewChild(SupplierPaymentView); changed = signal(false);
  cancellable = () => { const p = this.view()?.p(); return p?.status === 'active' && !p.cheque && this.auth.has('treasury:validate'); };
  constructor() { this.self.disableClose = false; }
}
