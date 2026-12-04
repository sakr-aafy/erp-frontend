import { Component, ElementRef, computed, inject, signal, viewChild } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { Api } from '../../core/services/api.service';
import { errorMessage } from '../../core/services/api';
import { ReferenceDataService } from '../../core/services/reference-data.service';
import { ToastService } from '../../core/services/toast.service';
import { confirm } from '../../shared/components/confirm-dialog';
import { Icon } from '../../shared/components/icon';
import { DecimalInput } from '../../shared/directives/decimal-input.directive';
import { MoneyPipe } from '../../shared/pipes/money.pipe';
import { openCategories } from '../finance/category-manager';
import { METHODS, today } from './payments.labels';

interface Account { id: string; code: string; name: string; isActive: boolean; balanceMinor?: number }

/** Nouvelle dépense directe : saisie et payée en une fois depuis une caisse ou une banque ; ni fournisseur, ni facture, ni dette. */
@Component({
  selector: 'app-direct-expense-dialog',
  imports: [MoneyPipe, DecimalInput, ReactiveFormsModule, MatDialogModule, MatButtonModule, MatFormFieldModule, MatInputModule, MatSelectModule, Icon],
  template: `<h2 mat-dialog-title>Nouvelle dépense directe</h2>
    <mat-dialog-content><form [formGroup]="form" class="body">
      <p class="muted intro">La dépense est créée et payée immédiatement : le compte est débité une seule fois, sans règlement ni dette fournisseur.</p>
      @if (error()) {<p class="err" role="alert">{{ error() }}</p>}
      <div class="grid">
        <div class="cat"><mat-form-field appearance="outline"><mat-label>Catégorie</mat-label><mat-select formControlName="categoryId">@for (c of categories(); track c.id) {<mat-option [value]="c.id">{{ c.name }}</mat-option>} @empty {<mat-option disabled>Aucune catégorie active</mat-option>}</mat-select><mat-error>Catégorie requise</mat-error></mat-form-field>
          <button mat-button type="button" (click)="manage()"><app-icon name="category" />Gérer les catégories</button></div>
        <mat-form-field appearance="outline"><mat-label>Date</mat-label><input matInput type="date" formControlName="date" [max]="today" /></mat-form-field>
        <mat-form-field appearance="outline"><mat-label>Montant ({{ ref.symbol() }})</mat-label><input matInput appDecimal formControlName="amount" /><mat-error>Montant positif requis</mat-error></mat-form-field>
        <mat-form-field appearance="outline"><mat-label>Mode de paiement</mat-label><mat-select formControlName="method">@for (m of methods; track m.key) {<mat-option [value]="m.key">{{ m.label }}</mat-option>}</mat-select></mat-form-field>
        <mat-form-field appearance="outline"><mat-label>Compte financier</mat-label><mat-select formControlName="account">@for (a of accounts(); track a.id) {<mat-option [value]="a.id">{{ a.code }} — {{ a.name }}@if (a.balanceMinor !== undefined) { ({{ a.balanceMinor | money }})}</mat-option>}</mat-select><mat-error>Compte requis</mat-error></mat-form-field>
        <mat-form-field appearance="outline"><mat-label>Bénéficiaire (facultatif)</mat-label><input matInput formControlName="beneficiary" /></mat-form-field>
        <mat-form-field appearance="outline"><mat-label>Référence (facultatif)</mat-label><input matInput formControlName="reference" /></mat-form-field>
        <mat-form-field appearance="outline" class="full"><mat-label>Description</mat-label><textarea matInput rows="2" formControlName="description"></textarea></mat-form-field>
        <div class="full file"><label>Justificatif (facultatif — PDF, PNG ou JPG, 5 Mo max)<input #file type="file" accept=".pdf,.png,.jpg,.jpeg" /></label></div>
      </div>
      @if (balanceAfter() !== null) {<p class="muted" role="status">Solde du compte après la dépense : <strong [class.neg]="balanceAfter()! < 0">{{ balanceAfter() | money }}</strong></p>}
    </form></mat-dialog-content>
    <mat-dialog-actions align="end"><button mat-button type="button" mat-dialog-close>Annuler</button><button mat-flat-button color="primary" type="button" [disabled]="busy()" (click)="save()"><app-icon name="save" />Enregistrer la dépense</button></mat-dialog-actions>`,
  styles: `.body{width:680px;max-width:100%;box-sizing:border-box;display:block}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(260px,100%),1fr));gap:4px 12px;align-items:start}.full{grid-column:1/-1}.cat{display:flex;flex-direction:column;align-items:flex-start;margin-bottom:6px}.cat mat-form-field{width:100%}
    .intro{margin:0 0 12px;font-size:13px}.err,.neg{color:var(--danger)}.file label{display:flex;flex-direction:column;gap:6px;font-size:13px}`,
})
export class DirectExpenseDialog {
  private api = inject(Api); private toast = inject(ToastService); private dialog = inject(MatDialog); private dlg = inject(MatDialogRef<DirectExpenseDialog>); ref = inject(ReferenceDataService);
  methods = METHODS; today = today(); private key = crypto.randomUUID(); private file = viewChild<ElementRef<HTMLInputElement>>('file');
  categories = signal<{ id: string; name: string }[]>([]); accounts = signal<Account[]>([]); busy = signal(false); error = signal('');
  form = inject(FormBuilder).nonNullable.group({ categoryId: ['', Validators.required], date: [this.today, Validators.required], amount: [null as number | null, [Validators.required, Validators.min(0.001)]], method: ['cash'], account: ['', Validators.required], beneficiary: ['', Validators.minLength(2)], reference: [''], description: [''] });
  private value = toSignal(this.form.valueChanges, { initialValue: this.form.value });
  balanceAfter = computed(() => { this.value(); const v = this.form.getRawValue(); const a = this.accounts().find((x) => x.id === v.account); return a?.balanceMinor === undefined || !v.amount ? null : a.balanceMinor - this.ref.toMinor(v.amount); });
  ngOnInit() {
    this.ref.load$().subscribe(); this.loadCategories();
    this.form.valueChanges.subscribe(() => (this.key = crypto.randomUUID()));
    this.api.get('/payments/options').subscribe({ next: (o) => this.accounts.set(o.accounts.filter((a: Account) => a.isActive)), error: (e) => this.error.set(errorMessage(e)) });
  }
  private loadCategories() {
    this.api.get('/expense-categories').subscribe({ next: (c) => { this.categories.set(c.filter((x: { isActive: boolean }) => x.isActive)); const chosen = this.form.controls.categoryId.value; if (chosen && !this.categories().some((x) => x.id === chosen)) this.form.controls.categoryId.setValue(''); }, error: (e) => this.error.set(errorMessage(e)) });
  }
  manage() { openCategories(this.dialog).subscribe(() => this.loadCategories()); }
  save() {
    if (this.form.invalid) { this.form.markAllAsTouched(); this.error.set('Complétez la catégorie, le montant et le compte financier.'); return; }
    const v = this.form.getRawValue(); const account = this.accounts().find((a) => a.id === v.account)!;
    confirm(this.dialog, { title: 'Enregistrer la dépense directe', message: `${this.ref.format(this.ref.toMinor(v.amount))} seront débités immédiatement de « ${account.name} ».`, confirmLabel: 'Confirmer la dépense' }).subscribe((ok) => ok && this.send());
  }
  private send() {
    const v = this.form.getRawValue(); const attachment = this.file()?.nativeElement.files?.[0];
    const body = { categoryId: v.categoryId, amountMinor: this.ref.toMinor(v.amount), date: v.date, method: v.method, treasuryAccountId: v.account, ...(v.beneficiary.trim() && { beneficiary: v.beneficiary.trim() }), ...(v.reference.trim() && { reference: v.reference.trim() }), ...(v.description.trim() && { description: v.description.trim() }) };
    this.busy.set(true); this.error.set('');
    this.api.postOnce('/expenses/direct', body, this.key).subscribe({
      next: (e) => {
        if (!attachment) { this.toast.success(`Dépense ${e.number} enregistrée`); this.dlg.close(e); return; }
        // La dépense est déjà payée : un échec du justificatif ne la remet pas en cause, il se rejoint depuis sa fiche
        this.api.upload(`/expenses/${e.id}/attachments`, attachment).subscribe({ next: () => { this.toast.success(`Dépense ${e.number} enregistrée avec son justificatif`); this.dlg.close(e); }, error: (err) => { this.toast.error(`Dépense ${e.number} enregistrée, mais justificatif refusé : ${errorMessage(err)}`); this.dlg.close(e); } });
      },
      error: (e) => { this.error.set(errorMessage(e)); this.busy.set(false); this.key = crypto.randomUUID(); } });
  }
}
