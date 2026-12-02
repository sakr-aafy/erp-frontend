import { Component, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { Api } from '../../core/services/api.service';
import { errorMessage } from '../../core/services/api';
import { ReferenceDataService } from '../../core/services/reference-data.service';
import { PAYMENT_METHOD_LABELS } from '../sales/sales.models';

const COL = 'display:flex;flex-direction:column;min-width:min(440px,84vw)';
export const METHODS = Object.entries(PAYMENT_METHOD_LABELS).map(([key, label]) => ({ key, label }));

/** Compte de trésorerie : création / modification. */
@Component({
  selector: 'app-account-dialog',
  imports: [ReactiveFormsModule, MatDialogModule, MatButtonModule, MatFormFieldModule, MatInputModule, MatSelectModule, MatSlideToggleModule],
  template: `<h2 mat-dialog-title>{{ data ? 'Modifier le compte' : 'Nouveau compte de trésorerie' }}</h2>
    <form [formGroup]="form"><mat-dialog-content [style]="col">
      @if (error()) {<div style="color:var(--danger)" role="alert">{{ error() }}</div>}
      <mat-form-field appearance="outline"><mat-label>Type</mat-label><mat-select formControlName="type"><mat-option value="bank">Banque</mat-option><mat-option value="cash">Caisse</mat-option></mat-select></mat-form-field>
      <mat-form-field appearance="outline"><mat-label>Code</mat-label><input matInput formControlName="code" />@if (form.controls.code.invalid && form.controls.code.touched) {<mat-error>Requis (lettres, chiffres, . _ -)</mat-error>}</mat-form-field>
      <mat-form-field appearance="outline"><mat-label>Libellé</mat-label><input matInput formControlName="name" /></mat-form-field>
      @if (form.controls.type.value === 'bank') {<mat-form-field appearance="outline"><mat-label>Banque</mat-label><input matInput formControlName="bankName" /></mat-form-field>
        <mat-form-field appearance="outline"><mat-label>RIB</mat-label><input matInput formControlName="rib" maxlength="40" />@if (form.controls.rib.invalid) {<mat-error>Chiffres et espaces uniquement</mat-error>}</mat-form-field>
        <mat-form-field appearance="outline"><mat-label>IBAN</mat-label><input matInput formControlName="iban" maxlength="40" /></mat-form-field>
        <mat-form-field appearance="outline"><mat-label>Code BIC / SWIFT</mat-label><input matInput formControlName="bic" maxlength="11" />@if (form.controls.bic.invalid) {<mat-error>8 ou 11 caractères</mat-error>}</mat-form-field>}
      <mat-form-field appearance="outline"><mat-label>Code comptable (facultatif)</mat-label><input matInput formControlName="accountCode" /><mat-hint>Saisi par votre comptable : aucun code n’est imposé</mat-hint></mat-form-field>
      <mat-form-field appearance="outline" style="margin-top:8px"><mat-label>Solde d’ouverture ({{ ref.symbol() }})</mat-label><input matInput type="number" [step]="1 / 10 ** ref.decimals()" formControlName="opening" />
        @if (data) {<mat-hint>Modifiable tant que le compte n’a aucun mouvement</mat-hint>}</mat-form-field>
      <mat-slide-toggle formControlName="allowNegative" style="margin-top:12px">Autoriser le découvert (solde négatif)</mat-slide-toggle></mat-dialog-content>
      <mat-dialog-actions align="end"><button mat-button type="button" mat-dialog-close>Annuler</button><button mat-flat-button color="primary" type="button" (click)="save()">Enregistrer</button></mat-dialog-actions></form>`,
})
export class AccountDialog {
  data = inject<any | null>(MAT_DIALOG_DATA); private dlg = inject(MatDialogRef<AccountDialog>); private api = inject(Api); ref = inject(ReferenceDataService); col = COL; error = signal('');  
  form = new FormBuilder().nonNullable.group({ type: [this.data?.type ?? 'bank'], code: [this.data?.code ?? '', [Validators.required, Validators.pattern(/^[A-Za-z0-9_.-]+$/)]], name: [this.data?.name ?? '', [Validators.required, Validators.minLength(2)]],
    bankName: [this.data?.bankName ?? ''], iban: [this.data?.iban ?? ''], rib: [this.data?.rib ?? '', Validators.pattern(/^[\d ]*$/)], bic: [this.data?.bic ?? '', Validators.pattern(/^([A-Za-z]{6}[A-Za-z0-9]{2}([A-Za-z0-9]{3})?)?$/)], accountCode: [this.data?.accountCode ?? ''], opening: [this.ref.fromMinor(this.data?.openingBalanceMinor ?? 0)], allowNegative: [this.data?.allowNegative ?? false] });
  constructor() { if (this.data) this.form.controls.type.disable(); }
  save() {
    if (this.form.invalid) { this.form.markAllAsTouched(); return; } const v = this.form.getRawValue();
    const body = { code: v.code, name: v.name, bankName: v.type === 'bank' && v.bankName ? v.bankName : undefined, // En modification, un champ vidé est effacé
      iban: v.type === 'bank' && (v.iban || this.data) ? v.iban : undefined, rib: v.type === 'bank' && (v.rib || this.data) ? v.rib : undefined, bic: v.type === 'bank' && (v.bic || this.data) ? v.bic : undefined, accountCode: v.accountCode || undefined, openingBalanceMinor: this.ref.toMinor(Number(v.opening)), allowNegative: v.allowNegative };
    (this.data ? this.api.put(`/treasury/accounts/${this.data.id}`, body) : this.api.post('/treasury/accounts', { ...body, type: v.type })).subscribe({ next: (r) => this.dlg.close(r), error: (e) => this.error.set(errorMessage(e)) });
  }
}

/** Virement interne entre deux comptes (banque ↔ caisse…). */
@Component({
  selector: 'app-transfer-dialog',
  imports: [ReactiveFormsModule, MatDialogModule, MatButtonModule, MatFormFieldModule, MatInputModule, MatSelectModule],
  template: `<h2 mat-dialog-title>Virement interne</h2>
    <form [formGroup]="form"><mat-dialog-content [style]="col">
      @if (error()) {<div style="color:var(--danger)" role="alert">{{ error() }}</div>}
      <mat-form-field appearance="outline"><mat-label>Compte source</mat-label><mat-select formControlName="from">@for (a of data.accounts; track a.id) {<mat-option [value]="a.id">{{ a.name }} ({{ ref.format(a.balanceMinor) }})</mat-option>}</mat-select></mat-form-field>
      <mat-form-field appearance="outline"><mat-label>Compte destination</mat-label><mat-select formControlName="to">@for (a of data.accounts; track a.id) {<mat-option [value]="a.id" [disabled]="a.id === form.controls.from.value">{{ a.name }}</mat-option>}</mat-select></mat-form-field>
      <mat-form-field appearance="outline"><mat-label>Montant ({{ ref.symbol() }})</mat-label><input matInput type="number" min="0" [step]="1 / 10 ** ref.decimals()" formControlName="amount" /></mat-form-field>
      <mat-form-field appearance="outline"><mat-label>Date</mat-label><input matInput type="date" formControlName="date" [max]="today" /></mat-form-field>
      <mat-form-field appearance="outline"><mat-label>Note</mat-label><input matInput formControlName="note" /></mat-form-field></mat-dialog-content>
      <mat-dialog-actions align="end"><button mat-button type="button" mat-dialog-close>Annuler</button><button mat-flat-button color="primary" type="button" [disabled]="loading()" (click)="save()">Effectuer le virement</button></mat-dialog-actions></form>`,
})
export class TransferDialog {
  data = inject<{ accounts: any[] }>(MAT_DIALOG_DATA); private dlg = inject(MatDialogRef<TransferDialog>); private api = inject(Api); ref = inject(ReferenceDataService); col = COL; error = signal(''); loading = signal(false); today = new Date().toISOString().slice(0, 10);  
  form = new FormBuilder().nonNullable.group({ from: ['', Validators.required], to: ['', Validators.required], amount: [0, [Validators.required, Validators.min(1 / 10 ** this.ref.decimals())]], date: [this.today, Validators.required], note: [''] });
  private key = crypto.randomUUID();
  save() {
    if (this.form.invalid) { this.form.markAllAsTouched(); return; } const v = this.form.getRawValue(); this.loading.set(true);
    this.api.postOnce('/treasury/transfers', { fromAccountId: v.from, toAccountId: v.to, amountMinor: this.ref.toMinor(Number(v.amount)), date: v.date, ...(v.note && { note: v.note }) }, this.key).subscribe({ next: (r) => this.dlg.close(r), error: (e) => { this.error.set(errorMessage(e)); this.loading.set(false); this.key = crypto.randomUUID(); } });
  }
}
