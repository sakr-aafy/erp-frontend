import { DatePipe } from '@angular/common';
import { Component, computed, inject, input, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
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
import { openAllocation } from './allocate-dialog';
import { PAYMENT_STYLES, methodLabel, receiptState, today } from './payments.labels';

const NEXT: Record<string, { status: string; label: string; icon: string }[]> = {
  received: [{ status: 'deposited', label: 'Déposé', icon: 'move_to_inbox' }, { status: 'cashed', label: 'Encaisser', icon: 'verified' }, { status: 'rejected', label: 'Rejeté', icon: 'block' }, { status: 'cancelled', label: 'Annuler le chèque', icon: 'cancel' }],
  deposited: [{ status: 'cashed', label: 'Encaisser', icon: 'verified' }, { status: 'rejected', label: 'Rejeté', icon: 'block' }, { status: 'cancelled', label: 'Annuler le chèque', icon: 'cancel' }],
  cashed: [{ status: 'rejected', label: 'Rejet bancaire', icon: 'block' }],
};

/** Fiche d'un encaissement : montants, factures affectées, annulations tracées, suivi du chèque. */
@Component({
  selector: 'app-receipt-detail',
  imports: [DatePipe, MoneyPipe, RouterLink, ReactiveFormsModule, MatButtonModule, MatFormFieldModule, MatInputModule, MatSelectModule, Icon, PageHeader, Skeleton, EmptyState],
  template: `<div class="page">@if (error() && !p()) {<div class="card"><app-empty-state icon="error" [message]="error()"><a mat-stroked-button routerLink="/payments/customers">Retour aux encaissements</a></app-empty-state></div>}
    @else if (!p()) {<div class="card"><app-skeleton /></div>} @else {
    <app-page-header [title]="'Encaissement ' + (p().number ?? 'sans numéro')" [subtitle]="p().customerName">
      <a mat-stroked-button routerLink="/payments/customers"><app-icon name="arrow_back" />Liste</a>
      <a mat-stroked-button [routerLink]="['/customers', p().customerId]" [queryParams]="{ tab: 'payments' }"><app-icon name="person" />Fiche client</a>
      @if (p().status === 'active' && !p().cheque && auth.has('invoices:validate')) {<button mat-stroked-button color="warn" type="button" (click)="cancel()"><app-icon name="undo" />Annuler l’encaissement</button>}
      @if (p().availableMinor > 0 && auth.has('invoices:update')) {<button mat-flat-button color="primary" type="button" (click)="allocate()"><app-icon name="playlist_add" />Affecter à des factures</button>}</app-page-header>
    @if (error()) {<p class="err" role="alert">{{ error() }}</p>}
    <p><span class="chip" [class.ok]="state().chip === 'ok'" [class.off]="state().chip === 'off'" [class.warn]="state().chip === 'warn'" [class.info]="state().chip === 'info'">{{ state().label }}</span></p>
    @if (p().cancelReason) {<div class="card warn" style="margin-bottom:12px"><strong>{{ p().status === 'rejected' ? 'Rejeté' : 'Annulé' }} le {{ p().cancelledAt | date: 'dd/MM/yyyy' }} :</strong> {{ p().cancelReason }}</div>}
    <div class="kpis"><div class="card kpi"><span class="l">Montant reçu</span><strong class="received">{{ p().amountMinor | money }}</strong></div><div class="card kpi"><span class="l">Affecté à des factures</span><strong class="allocated">{{ p().allocatedMinor | money }}</strong></div>
      <div class="card kpi accent"><span class="l">Disponible</span><strong class="available">{{ p().availableMinor | money }}</strong>@if (p().pending && p().availableMinor) {<span class="muted small">chèque non encore encaissé</span>}</div></div>
    <div class="card"><dl><div><dt>Date</dt><dd>{{ p().paidAt | date: 'dd/MM/yyyy' : 'UTC' }}</dd></div><div><dt>Mode</dt><dd>{{ method(p().method) }}</dd></div><div><dt>Compte financier</dt><dd>@if (p().treasuryAccountId && auth.has('treasury:view')) {<a [routerLink]="['/payments/accounts', p().treasuryAccountId]">{{ p().accountName }}</a>} @else {{{ p().accountName ?? '—' }}}</dd></div>
      <div><dt>Référence</dt><dd>{{ p().reference || '—' }}</dd></div><div><dt>Description</dt><dd>{{ p().note || '—' }}</dd></div></dl></div>

    <h3>Factures affectées</h3>
    <div class="card">@if (!p().allocations.length) {<app-empty-state icon="receipt" message="Aucune affectation : le montant reste disponible." />} @else {
      <div class="table-wrap"><table class="t"><thead><tr><th>Facture</th><th>Date</th><th class="r">Montant</th><th>État</th><th></th></tr></thead><tbody>
        @for (a of p().allocations; track a.id) {<tr><td><a [routerLink]="['/invoices', a.invoiceId]">{{ a.number }}</a></td><td>{{ a.date | date: 'dd/MM/yyyy' : 'UTC' }}@if (a.userName) {<br><span class="muted small">{{ a.userName }}</span>}</td>
          <td class="r" [class.cancelled]="a.status !== 'active'">{{ a.amountMinor | money }}</td>
          <td>@if (a.status === 'active') {<span class="chip ok">{{ a.initial ? 'À la saisie' : 'Affectée' }}</span>} @else {<span class="chip off">Annulée</span>@if (a.cancelReason) {<br><span class="muted small">{{ a.cancelReason }}</span>}}</td>
          <td class="r">@if (a.status === 'active' && auth.has('invoices:validate')) {<button mat-button type="button" [disabled]="busy()" (click)="unallocate(a)">Annuler l’affectation</button>}</td></tr>}
      </tbody></table></div>}</div>

    @if (p().cheque; as ch) {<h3>Chèque n° {{ ch.number }}@if (ch.bank) { — {{ ch.bank }}}</h3><div class="card cheque">
      <p class="muted">Échéance {{ ch.dueDate | date: 'dd/MM/yyyy' : 'UTC' }}@if (ch.cashedAt) { · crédité le {{ ch.cashedAt | date: 'dd/MM/yyyy' : 'UTC' }}}</p>
      <ul>@for (h of ch.history; track $index) {<li>{{ h.label }} — {{ h.date | date: 'dd/MM/yyyy' : 'UTC' }} <span class="muted">· {{ h.userName }}@if (h.note) { · {{ h.note }}}</span></li>}</ul>
      @if (actions().length) {<form [formGroup]="chequeForm" class="filters">
          <mat-form-field appearance="outline" subscriptSizing="dynamic"><mat-label>Date de l’opération</mat-label><input matInput type="date" formControlName="date" [max]="today" /></mat-form-field>
          <mat-form-field appearance="outline" subscriptSizing="dynamic"><mat-label>Compte d’encaissement</mat-label><mat-select formControlName="account">@for (a of banks(); track a.id) {<mat-option [value]="a.id">{{ a.name }}</mat-option>}</mat-select></mat-form-field>
          <mat-form-field appearance="outline" subscriptSizing="dynamic" class="wide"><mat-label>Motif / observation</mat-label><input matInput formControlName="note" /></mat-form-field></form>
        <div class="buttons">@for (a of actions(); track a.status) {<button mat-stroked-button type="button" [disabled]="busy()" (click)="cheque(a.status)"><app-icon [name]="a.icon" />{{ a.label }}</button>}</div>}</div>}
  }</div>`,
  styles: `${PAYMENT_STYLES}ul{padding-left:18px}li{margin-bottom:4px}.buttons{display:flex;gap:8px;flex-wrap:wrap}`,
})
export class ReceiptDetail {
  id = input.required<string>(); private api = inject(Api); private dialog = inject(MatDialog); private toast = inject(ToastService); auth = inject(AuthService); ref = inject(ReferenceDataService);
  p = signal<any>(null); error = signal(''); busy = signal(false); banks = signal<{ id: string; name: string }[]>([]); today = today(); method = methodLabel; private key = crypto.randomUUID();
  chequeForm = inject(FormBuilder).nonNullable.group({ date: [today()], account: [''], note: [''] });
  state = computed(() => receiptState(this.p()));
  /** Le dépôt se saisit avec le droit de modification ; encaisser, rejeter ou annuler exige la validation. */
  actions = computed(() => { const p = this.p(); if (!p?.cheque || p.status !== 'active' || !this.auth.has('invoices:update')) return []; return (NEXT[p.cheque.status] ?? []).filter((a) => a.status === 'deposited' || this.auth.has('invoices:validate')); });
  ngOnInit() {
    this.ref.load$().subscribe(); this.load();
    this.api.get('/payments/options').subscribe({ next: (o) => this.banks.set(o.accounts.filter((a: { type: string; isActive: boolean }) => a.type === 'bank' && a.isActive)), error: () => undefined });
  }
  load() { this.api.get(`/customer-receipts/${this.id()}`).subscribe({ next: (p) => this.show(p), error: (e) => this.error.set(errorMessage(e)) }); }
  private show(p: any) { this.p.set(p); this.chequeForm.patchValue({ account: p.treasuryAccountId ?? '', note: '' }); }
  private done = (p: any, message: string) => { this.show(p); this.busy.set(false); this.error.set(''); this.key = crypto.randomUUID(); this.toast.success(message); };
  private failed = (e: unknown) => { this.error.set(errorMessage(e)); this.busy.set(false); this.key = crypto.randomUUID(); this.load(); };
  allocate() { openAllocation(this.dialog, { kind: 'customer', partyId: this.p().customerId, partyName: this.p().customerName, paymentId: this.id() }).subscribe((r) => { if (r) this.done(r, 'Affectation enregistrée'); }); }
  unallocate(a: { id: string; number: string }) { prompt(this.dialog, { title: `Annuler l’affectation à ${a.number}`, label: 'Motif', confirmLabel: 'Confirmer' }).subscribe((reason) => { if (!reason) return; this.busy.set(true); this.api.post(`/customer-receipts/${this.id()}/allocations/${a.id}/cancel`, { reason }).subscribe({ next: (r) => this.done(r, 'Affectation annulée : le montant est de nouveau disponible'), error: this.failed }); }); }
  cancel() { prompt(this.dialog, { title: `Annuler l’encaissement ${this.p().number ?? ''}`, label: 'Motif de l’annulation', confirmLabel: 'Annuler l’encaissement' }).subscribe((reason) => { if (!reason) return; this.busy.set(true); this.api.post(`/customer-receipts/${this.id()}/cancel`, { reason }).subscribe({ next: (r) => this.done(r, 'Encaissement annulé'), error: this.failed }); }); }
  cheque(status: string) {
    const v = this.chequeForm.getRawValue();
    if (['rejected', 'cancelled'].includes(status) && v.note.trim().length < 3) { this.error.set('Indiquez le motif (3 caractères minimum).'); return; }
    this.busy.set(true);
    this.api.postOnce(`/customer-receipts/${this.id()}/cheque`, { status, date: v.date, ...(v.note.trim() && { note: v.note.trim() }), ...(['deposited', 'cashed'].includes(status) && v.account && { treasuryAccountId: v.account }) }, this.key)
      .subscribe({ next: (r) => this.done(r, 'Chèque mis à jour'), error: this.failed });
  }
}
