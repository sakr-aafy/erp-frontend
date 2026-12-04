import { DatePipe } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialog, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { RouterLink } from '@angular/router';
import { Api } from '../../core/services/api.service';
import { errorMessage } from '../../core/services/api';
import { ReferenceDataService } from '../../core/services/reference-data.service';
import { ToastService } from '../../core/services/toast.service';
import { confirm } from '../../shared/components/confirm-dialog';
import { Icon } from '../../shared/components/icon';
import { DecimalInput } from '../../shared/directives/decimal-input.directive';
import { MoneyPipe } from '../../shared/pipes/money.pipe';
import { TRANSFER_METHODS, today } from './payments.labels';

export interface Account { id: string; code: string; name: string; isActive: boolean; balanceMinor?: number }
export interface Transfer { id: string; number: string; fromAccountId: string; toAccountId: string; amountMinor: number; date: string; note: string | null; method: string | null; reference: string | null; status: string; cancelReason: string | null; cancelledAt: string | null }
export const transferMethod = (m: string | null) => TRANSFER_METHODS.find((x) => x.key === m)?.label ?? '—';

/** Nouveau virement entre deux comptes de la société : une sortie et une entrée liées, sans recette ni dépense. */
@Component({
  selector: 'app-transfer-dialog',
  imports: [MoneyPipe, DecimalInput, ReactiveFormsModule, MatDialogModule, MatButtonModule, MatFormFieldModule, MatInputModule, MatSelectModule, Icon],
  template: `<h2 mat-dialog-title>Nouveau virement entre comptes</h2>
    <mat-dialog-content><form [formGroup]="form" class="body">
      <p class="muted intro">Dépôt d’espèces, retrait ou virement interne : sans effet sur le résultat ni sur la trésorerie globale.</p>
      @if (error()) {<p class="err" role="alert">{{ error() }}</p>}
      <div class="grid">
        <mat-form-field appearance="outline"><mat-label>Compte source</mat-label><mat-select formControlName="from">@for (a of active(); track a.id) {<mat-option [value]="a.id">{{ a.name }} ({{ a.balanceMinor | money }})</mat-option>}</mat-select><mat-error>Compte requis</mat-error></mat-form-field>
        <mat-form-field appearance="outline"><mat-label>Compte destination</mat-label><mat-select formControlName="to">@for (a of active(); track a.id) {<mat-option [value]="a.id" [disabled]="a.id === form.controls.from.value">{{ a.name }}</mat-option>}</mat-select><mat-error>Compte requis</mat-error></mat-form-field>
        <mat-form-field appearance="outline"><mat-label>Date</mat-label><input matInput type="date" formControlName="date" [max]="today" /></mat-form-field>
        <mat-form-field appearance="outline"><mat-label>Montant ({{ ref.symbol() }})</mat-label><input matInput appDecimal formControlName="amount" /><mat-error>Montant positif requis</mat-error></mat-form-field>
        <mat-form-field appearance="outline"><mat-label>Mode</mat-label><mat-select formControlName="method">@for (m of methods; track m.key) {<mat-option [value]="m.key">{{ m.label }}</mat-option>}</mat-select></mat-form-field>
        <mat-form-field appearance="outline"><mat-label>Référence</mat-label><input matInput formControlName="reference" /></mat-form-field>
        <mat-form-field appearance="outline" class="full"><mat-label>Description</mat-label><input matInput formControlName="note" /></mat-form-field>
      </div>
      @if (preview(); as v) {<p class="muted" role="status">{{ v.from.name }} : <strong [class.err]="v.fromAfter < 0">{{ v.fromAfter | money }}</strong> · {{ v.to.name }} : <strong>{{ v.toAfter | money }}</strong></p>}
    </form></mat-dialog-content>
    <mat-dialog-actions align="end"><button mat-button type="button" mat-dialog-close>Annuler</button><button mat-flat-button color="primary" type="button" [disabled]="busy()" (click)="save()"><app-icon name="sync_alt" />Effectuer le virement</button></mat-dialog-actions>`,
  styles: `.body{width:640px;max-width:100%;box-sizing:border-box;display:block}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(250px,100%),1fr));gap:4px 12px}.full{grid-column:1/-1}.intro{margin:0 0 12px;font-size:13px}.err{color:var(--danger)}`,
})
export class TransferDialog {
  private api = inject(Api); private toast = inject(ToastService); private dialog = inject(MatDialog); private dlg = inject(MatDialogRef<TransferDialog>); ref = inject(ReferenceDataService);
  methods = TRANSFER_METHODS; today = today(); private key = crypto.randomUUID();
  accounts = signal<Account[]>([]); busy = signal(false); error = signal('');
  active = computed(() => this.accounts().filter((a) => a.isActive));
  form = inject(FormBuilder).nonNullable.group({ from: ['', Validators.required], to: ['', Validators.required], date: [this.today, Validators.required], amount: [null as number | null, [Validators.required, Validators.min(0.001)]], method: ['transfer'], reference: [''], note: [''] });
  private value = toSignal(this.form.valueChanges, { initialValue: this.form.value });
  preview = computed(() => { this.value(); const v = this.form.getRawValue(); const from = this.accounts().find((a) => a.id === v.from); const to = this.accounts().find((a) => a.id === v.to); if (!from || !to || !v.amount || from.balanceMinor === undefined) return null; const m = this.ref.toMinor(v.amount); return { from, to, fromAfter: from.balanceMinor - m, toAfter: (to.balanceMinor ?? 0) + m }; });
  ngOnInit() {
    this.ref.load$().subscribe();
    this.api.get('/payments/options').subscribe({ next: (o) => this.accounts.set(o.accounts), error: (e) => this.error.set(errorMessage(e)) });
    this.form.valueChanges.subscribe(() => (this.key = crypto.randomUUID()));
    this.form.controls.from.valueChanges.subscribe((from) => { if (from && this.form.controls.to.value === from) this.form.controls.to.setValue(''); });
  }
  private name = (id: string) => this.accounts().find((a) => a.id === id)?.name ?? '—';
  save() {
    if (this.form.invalid) { this.form.markAllAsTouched(); this.error.set('Choisissez les deux comptes et un montant positif.'); return; }
    const v = this.form.getRawValue(); if (v.from === v.to) { this.error.set('Les comptes source et destination doivent être différents.'); return; }
    confirm(this.dialog, { title: 'Confirmer le virement', message: `${this.ref.format(this.ref.toMinor(v.amount))} de « ${this.name(v.from)} » vers « ${this.name(v.to)} ».`, confirmLabel: 'Confirmer' }).subscribe((ok) => ok && this.send());
  }
  private send() {
    const v = this.form.getRawValue(); this.busy.set(true); this.error.set('');
    this.api.postOnce('/treasury/transfers', { fromAccountId: v.from, toAccountId: v.to, amountMinor: this.ref.toMinor(v.amount), date: v.date, method: v.method, ...(v.reference.trim() && { reference: v.reference.trim() }), ...(v.note.trim() && { note: v.note.trim() }) }, this.key)
      .subscribe({ next: (t) => { this.toast.success(`Virement ${t.number} effectué`); this.dlg.close(t); }, error: (e) => { this.error.set(errorMessage(e)); this.busy.set(false); this.key = crypto.randomUUID(); } });
  }
}

export interface TransferDetailData { transfer: Transfer; from: string; to: string }
@Component({
  selector: 'app-transfer-detail-dialog',
  imports: [DatePipe, MoneyPipe, RouterLink, MatDialogModule, MatButtonModule],
  template: `<h2 mat-dialog-title>Virement {{ t.number }}</h2>
    <mat-dialog-content><dl class="body">
      <div><dt>Date</dt><dd>{{ t.date | date: 'dd/MM/yyyy' : 'UTC' }}</dd></div>
      <div><dt>Montant</dt><dd>{{ t.amountMinor | money }}</dd></div>
      <div><dt>Compte source (débité)</dt><dd><a [routerLink]="['/payments/accounts', t.fromAccountId]" mat-dialog-close>{{ data.from }}</a></dd></div>
      <div><dt>Compte destination (crédité)</dt><dd><a [routerLink]="['/payments/accounts', t.toAccountId]" mat-dialog-close>{{ data.to }}</a></dd></div>
      <div><dt>Mode</dt><dd>{{ method(t.method) }}</dd></div>
      <div><dt>Référence</dt><dd>{{ t.reference || '—' }}</dd></div>
      <div><dt>Description</dt><dd>{{ t.note || '—' }}</dd></div>
      <div><dt>Statut</dt><dd>{{ t.status === 'active' ? 'Effectué' : 'Annulé' }}@if (t.cancelledAt) { le {{ t.cancelledAt | date: 'dd/MM/yyyy' }}}@if (t.cancelReason) { — {{ t.cancelReason }}}</dd></div>
    </dl></mat-dialog-content>
    <mat-dialog-actions align="end"><button mat-flat-button color="primary" type="button" mat-dialog-close>Fermer</button></mat-dialog-actions>`,
  styles: `.body{width:520px;max-width:100%;display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:12px 24px;margin:0}dt{color:var(--muted);font-size:12px;text-transform:uppercase;letter-spacing:.04em}dd{margin:2px 0 0;overflow-wrap:anywhere}`,
})
export class TransferDetailDialog { data = inject<TransferDetailData>(MAT_DIALOG_DATA); t = this.data.transfer; method = transferMethod; }
