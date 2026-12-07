import { DatePipe } from '@angular/common';
import { Component, computed, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MAT_DIALOG_DATA, MatDialog, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { Api } from '../../../../core/services/api.service';
import { AuthService } from '../../../../core/authentication/auth.service';
import { errorMessage } from '../../../../core/services/api';
import { ReferenceDataService } from '../../../../core/services/reference-data.service';
import { ToastService } from '../../../../core/services/toast.service';
import { confirm } from '../../../../shared/components/confirm-dialog';
import { EmptyState } from '../../../../shared/components/empty-state';
import { Icon } from '../../../../shared/components/icon';
import { DecimalInput } from '../../../../shared/directives/decimal-input.directive';
import { AmountPipe, MoneyPipe, RatePipe } from '../../../../shared/pipes/money.pipe';
import { DOSSIER_STYLES, FEE_TYPES, METHODS, TREATMENTS, TREATMENT_REQUIRED } from './dossier.shared';

const FORM = `.stack{display:flex;flex-direction:column;gap:4px;min-width:min(560px,86vw);padding-top:8px}.two{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:0 12px}.err{color:var(--danger)}.muted{margin:0 0 8px;font-size:13px}table.t td input{width:130px;font:inherit;border:1px solid var(--border-strong);border-radius:6px;padding:6px;text-align:right}`;

/** Ajout, modification ou correction d'un frais. Le serveur convertit, contrôle la source et répartit. */
@Component({
  selector: 'app-fee-dialog',
  imports: [AmountPipe, MoneyPipe, DecimalInput, FormsModule, MatDialogModule, MatButtonModule, MatFormFieldModule, MatInputModule, MatSelectModule],
  template: `<h2 mat-dialog-title>{{ correction ? 'Corriger un frais finalisé' : data.fee ? 'Modifier le frais' : 'Ajouter un frais d’importation' }}</h2>
    <mat-dialog-content><div class="stack">
      @if (error()) {<div class="err" role="alert">{{ error() }}</div>}
      @if (correction) {<p class="muted">Frais d’origine : {{ data.fee.typeLabel }} — {{ data.fee.amountBaseMinor | money }}. La correction diminue ce montant, avec la même répartition, puis se prend en compte par une régularisation.</p>
        <div class="two"><mat-form-field appearance="outline"><mat-label>Montant à déduire ({{ ref.baseCurrency() }})</mat-label><input matInput appDecimal [(ngModel)]="amount" name="amount" /></mat-form-field></div>
        <mat-form-field appearance="outline"><mat-label>Motif de la correction</mat-label><input matInput [(ngModel)]="justification" name="justification" maxlength="500" /></mat-form-field>}
      @else {
        <div class="two">
          <mat-form-field appearance="outline"><mat-label>Nature du frais</mat-label><mat-select [(ngModel)]="type" name="type">@for (t of types; track t.value) {<mat-option [value]="t.value">{{ t.label }}</mat-option>}</mat-select></mat-form-field>
          <mat-form-field appearance="outline"><mat-label>Description</mat-label><input matInput [(ngModel)]="label" name="label" maxlength="200" /></mat-form-field>
          <mat-form-field appearance="outline"><mat-label>Origine du montant</mat-label><mat-select [(ngModel)]="origin" name="origin" (selectionChange)="originChanged()">
            <mat-option value="manual">Saisie avec justificatif</mat-option>@if (canInvoices) {<mat-option value="purchase_invoice">Facture d’achat existante</mat-option>}@if (canExpenses) {<mat-option value="expense">Dépense validée</mat-option>}</mat-select></mat-form-field>
          @if (origin !== 'manual') {<mat-form-field appearance="outline"><mat-label>{{ origin === 'expense' ? 'Dépense' : 'Ligne de facture' }}</mat-label><mat-select [(ngModel)]="sourceKey" name="source" (selectionChange)="sourceChanged()">
            @for (s of options(); track s.key) {<mat-option [value]="s.key">{{ s.text }}</mat-option>}</mat-select>@if (!options().length) {<mat-hint>Aucun montant disponible</mat-hint>}</mat-form-field>}
          @if (origin === 'manual') {<mat-form-field appearance="outline"><mat-label>Devise</mat-label><mat-select [(ngModel)]="currency" name="currency">@for (c of ref.currencyCodes(); track c) {<mat-option [value]="c">{{ c }}</mat-option>}</mat-select></mat-form-field>}
          <mat-form-field appearance="outline"><mat-label>Montant ({{ shownCurrency() }})</mat-label><input matInput appDecimal [(ngModel)]="amount" name="amount" />@if (origin !== 'manual' && chosen(); as c) {<mat-hint>Disponible : {{ c.available | amount: ref.baseCurrency() }}</mat-hint>}</mat-form-field>
          @if (origin === 'manual' && ref.isForeign(currency)) {<mat-form-field appearance="outline"><mat-label>Taux de change (vide = taux du jour)</mat-label><input matInput appDecimal [(ngModel)]="rate" name="rate" /></mat-form-field>}
          <mat-form-field appearance="outline"><mat-label>Date du frais</mat-label><input matInput type="date" [(ngModel)]="date" name="date" /></mat-form-field>
          <mat-form-field appearance="outline"><mat-label>Traitement</mat-label><mat-select [(ngModel)]="treatment" name="treatment"><mat-option value="">{{ required() ? 'À préciser' : 'Incorporé (par défaut)' }}</mat-option>@for (t of treatments; track t.value) {<mat-option [value]="t.value">{{ t.label }}</mat-option>}</mat-select>
            @if (required()) {<mat-hint>Récupérable ou non : à préciser, rien n’est déduit automatiquement</mat-hint>}</mat-form-field>
          <mat-form-field appearance="outline"><mat-label>Répartition</mat-label><mat-select [(ngModel)]="allocation" name="allocation">@for (m of methods; track m.value) {<mat-option [value]="m.value">{{ m.label }}</mat-option>}</mat-select></mat-form-field>
          @if (allocation === 'direct') {<mat-form-field appearance="outline"><mat-label>Article ou machine</mat-label><mat-select [(ngModel)]="target" name="target">
            @for (p of products(); track p.productId) {<mat-option [value]="'p:' + p.productId">{{ p.reference }} — {{ p.designation }}</mat-option>}
            @for (s of serials(); track s.serial) {<mat-option [value]="'s:' + s.serial">Machine {{ s.serial }} ({{ s.reference }})</mat-option>}</mat-select></mat-form-field>}
        </div>
        @if (allocation === 'manual') {<div class="two"><mat-form-field appearance="outline" subscriptSizing="dynamic"><mat-label>Saisie par</mat-label><mat-select [(ngModel)]="manualBy" name="manualBy"><mat-option value="pct">Pourcentages</mat-option><mat-option value="amount" [disabled]="ref.isForeign(shownCurrency())">Montants ({{ ref.baseCurrency() }})</mat-option></mat-select></mat-form-field></div>
          <div class="table-wrap"><table class="t"><thead><tr><th>Article</th><th class="r">{{ manualBy === 'pct' ? '%' : 'Montant' }}</th></tr></thead><tbody>@for (p of products(); track p.productId) {<tr><td>{{ p.reference }} — {{ p.designation }}</td><td class="r"><input appDecimal [(ngModel)]="parts[p.productId]" [name]="'part' + p.productId" [attr.aria-label]="'Part ' + p.reference" /></td></tr>}</tbody></table></div>
          <p class="muted" aria-live="polite">Total saisi : {{ manualTotal() }} {{ manualBy === 'pct' ? '% (100 % attendus)' : '(montant du frais attendu)' }}</p>}
        <mat-form-field appearance="outline"><mat-label>Justificatif (référence, quittance…)</mat-label><input matInput [(ngModel)]="justification" name="justification" maxlength="500" /></mat-form-field>
      }
    </div></mat-dialog-content>
    <mat-dialog-actions align="end"><button mat-button type="button" mat-dialog-close>Annuler</button><button mat-flat-button color="primary" type="button" (click)="save()" [disabled]="saving()">Enregistrer</button></mat-dialog-actions>`,
  styles: FORM,
})
export class FeeDialog {
  data = inject<{ fileId: string; currency: string; fee?: any; correction?: boolean; lines: any[] }>(MAT_DIALOG_DATA); private dialogRef = inject(MatDialogRef<FeeDialog>); private api = inject(Api); ref = inject(ReferenceDataService); private auth = inject(AuthService);
  types = FEE_TYPES; methods = METHODS; treatments = TREATMENTS; correction = !!this.data.correction;
  canInvoices = this.auth.has('purchases:view'); canExpenses = this.auth.has('expenses:view');
  private f = this.correction ? null : this.data.fee;
  type: string = this.f?.type ?? 'freight'; label: string = this.f?.label ?? ''; origin: string = this.f?.source?.kind ?? 'manual'; sourceKey = '';
  currency: string = this.f?.currency ?? this.ref.baseCurrency();
  amount: string = this.f ? String(this.ref.fromMinor(this.f.amountMinor, this.ref.decimalsOf(this.f.currency))) : '';
  rate: string = this.f && this.f.exchangeRate !== 1 ? String(this.f.exchangeRate) : ''; date: string = this.f?.date?.slice(0, 10) ?? new Date().toISOString().slice(0, 10);
  treatment: string = this.f?.treatment ?? ''; allocation: string = this.f?.allocation ?? 'value'; justification: string = this.f?.justification ?? '';
  target: string = this.f?.direct?.serial ? `s:${this.f.direct.serial}` : this.f?.direct?.productId ? `p:${this.f.direct.productId}` : '';
  manualBy: 'pct' | 'amount' = this.f?.manual?.length ? 'amount' : 'pct';
  parts: Record<string, string> = Object.fromEntries((this.f?.manual ?? []).map((m: any) => [m.productId, String(this.ref.fromMinor(m.amountMinor, this.ref.decimalsOf(this.ref.baseCurrency())))]));
  sources = signal<any[]>([]); error = signal(''); saving = signal(false); private key = crypto.randomUUID();
  products = () => [...new Map(this.data.lines.map((l) => [l.productId, l])).values()];
  serials = () => this.data.lines.flatMap((l) => (l.serials ?? []).map((serial: string) => ({ serial, reference: l.reference })));
  shownCurrency = () => (this.origin === 'manual' ? this.currency : this.ref.baseCurrency());
  required = () => TREATMENT_REQUIRED.includes(this.type);
  constructor() { if (!this.correction && (this.canInvoices)) this.api.get<{ items: any[] }>('/imports/fee-sources').subscribe({ next: (r) => { this.sources.set(r.items); this.restoreSource(); }, error: () => undefined }); }
  private keyOf = (s: any, part: string) => (s.kind === 'expense' ? `e:${s.expenseId}` : `i:${s.invoiceId}:${s.lineId}:${part}`);
  options = () => {
    const out = this.sources().filter((s) => s.kind === this.origin).flatMap((s) => {
      const base = `${s.number} · ${s.party} · ${s.designation}`; const rows = [];
      if (s.availableHtMinor > 0) rows.push({ key: this.keyOf(s, 'ht'), source: s, part: 'ht', available: s.availableHtMinor, text: `${base}${s.kind === 'expense' ? '' : ' (HT)'}` });
      if (s.availableVatMinor > 0) rows.push({ key: this.keyOf(s, 'vat'), source: s, part: 'vat', available: s.availableVatMinor, text: `${base} (TVA)` });
      return rows;
    });
    // En modification, la source actuelle reste proposée même entièrement réservée
    const cur = this.f?.source;
    if (cur && cur.kind === this.origin && !out.some((o) => o.key === this.keyOf(cur, cur.part ?? 'ht'))) out.unshift({ key: this.keyOf(cur, cur.part ?? 'ht'), source: cur, part: cur.part ?? 'ht', available: this.f.amountBaseMinor, text: `${cur.number} · ${cur.label} (source actuelle)` });
    return out;
  };
  private restoreSource() { if (this.f?.source) this.sourceKey = this.keyOf(this.f.source, this.f.source.part ?? 'ht'); }
  chosen = () => this.options().find((o) => o.key === this.sourceKey);
  originChanged() { this.sourceKey = ''; this.amount = ''; }
  sourceChanged() { const c = this.chosen(); if (c) { this.amount = String(this.ref.fromMinor(c.available, this.ref.decimalsOf(this.ref.baseCurrency()))); if (c.part === 'vat' && !this.f) this.type = 'vat'; } }
  manualTotal = () => String(Math.round(this.products().reduce((s, p) => s + (Number(this.parts[p.productId]) || 0), 0) * 10000) / 10000).replace('.', ',');
  save() {
    this.error.set(''); const value = Number(this.amount);
    if (!(value > 0)) { this.error.set('Montant positif requis.'); return; }
    const base = this.ref.baseCurrency(); let body: Record<string, unknown>;
    if (this.correction) {
      if (this.justification.trim().length < 3) { this.error.set('Motif de la correction obligatoire.'); return; }
      body = { type: this.data.fee.type, amountMinor: -this.ref.toMinor(value, this.ref.decimalsOf(base)), correctsId: this.data.fee.id, justification: this.justification.trim() };
    } else {
      const source = this.origin === 'manual' ? null : this.chosen();
      if (this.origin !== 'manual' && !source) { this.error.set('Choisissez la source du montant.'); return; }
      const currency = this.shownCurrency();
      body = { type: this.type, ...(this.label.trim() && { label: this.label.trim() }), amountMinor: this.ref.toMinor(value, this.ref.decimalsOf(currency)), currency, date: this.date || undefined, allocation: this.allocation,
        ...(this.treatment && { treatment: this.treatment }), ...(this.justification.trim() && { justification: this.justification.trim() }), ...(this.origin === 'manual' && this.ref.isForeign(currency) && this.rate && { exchangeRate: Number(this.rate) }),
        ...(source && { source: source.source.kind === 'expense' ? { kind: 'expense', expenseId: source.source.expenseId } : { kind: 'purchase_invoice', invoiceId: source.source.invoiceId, lineId: source.source.lineId, part: source.part } }) };
      if (this.allocation === 'direct') { if (!this.target) { this.error.set('Choisissez l’article ou la machine.'); return; } const [k, v] = [this.target.slice(0, 1), this.target.slice(2)]; body['direct'] = k === 's' ? { serial: v } : { productId: v }; }
      if (this.allocation === 'manual') body['manual'] = this.products().filter((p) => Number(this.parts[p.productId]) > 0).map((p) => ({ productId: p.productId, ...(this.manualBy === 'pct' ? { pct: Number(this.parts[p.productId]) } : { amountMinor: this.ref.toMinor(Number(this.parts[p.productId]), this.ref.decimalsOf(base)) }) }));
    }
    this.saving.set(true);
    const url = `/imports/${this.data.fileId}/charges`;
    (this.f ? this.api.put(`${url}/${this.f.id}`, body) : this.api.postOnce(url, body, this.key)).subscribe({ next: () => this.dialogRef.close(true), error: (e) => { this.error.set(errorMessage(e)); this.saving.set(false); this.key = crypto.randomUUID(); } });
  }
}

/** Confirmation de la finalisation ou d'une régularisation : anomalies bloquantes, anomalies à accepter une par une. */
@Component({
  selector: 'app-finalize-dialog',
  imports: [MoneyPipe, FormsModule, MatDialogModule, MatButtonModule, MatCheckboxModule, MatFormFieldModule, MatInputModule],
  template: `<h2 mat-dialog-title>{{ data.adjust ? 'Régulariser le coût de revient' : 'Finaliser le coût de revient' }}</h2>
    <mat-dialog-content><div class="stack">
      @if (error()) {<div class="err" role="alert">{{ error() }}</div>}
      @if (data.adjust) {<p class="muted">Les frais ajoutés depuis la dernière version sont répartis. La part des unités encore en stock augmente la valeur du stock ; la part des unités déjà sorties est un écart, ajouté au coût et à la marge des machines vendues. Aucune facture de vente n’est modifiée.</p>}
      @else {<p class="muted">Un instantané du calcul est conservé. La valeur du stock est corrigée (aucune entrée physique, aucune écriture comptable) ; les frais saisis sont figés.</p>}
      <p>Coût de revient : <strong>{{ data.totalMinor | money }}</strong></p>
      @if (data.blockers.length) {<div class="card warn" role="alert"><strong>Finalisation impossible :</strong><ul>@for (b of data.blockers; track b.code + b.message) {<li>{{ b.message }}</li>}</ul></div>}
      @else {
        @if (data.warnings.length) {<strong>Anomalies à confirmer</strong>@for (w of data.warnings; track w.code) {<mat-checkbox [(ngModel)]="accepted[w.code]" [name]="w.code">{{ w.message }}</mat-checkbox>}}
        <mat-form-field appearance="outline" subscriptSizing="dynamic"><mat-label>Observation (facultative)</mat-label><input matInput [(ngModel)]="note" name="note" maxlength="1000" /></mat-form-field>}
    </div></mat-dialog-content>
    <mat-dialog-actions align="end"><button mat-button type="button" mat-dialog-close>Annuler</button>
      <button mat-flat-button color="primary" type="button" (click)="save()" [disabled]="saving() || data.blockers.length > 0 || !allAccepted()">{{ data.adjust ? 'Régulariser' : 'Finaliser' }}</button></mat-dialog-actions>`,
  styles: `${FORM}ul{margin:8px 0 0;padding-left:18px}mat-checkbox{display:block}`,
})
export class FinalizeDialog {
  data = inject<{ fileId: string; adjust: boolean; totalMinor: number; blockers: { code: string; message: string }[]; warnings: { code: string; message: string }[] }>(MAT_DIALOG_DATA);
  private dialogRef = inject(MatDialogRef<FinalizeDialog>); private api = inject(Api);
  accepted: Record<string, boolean> = {}; note = ''; error = signal(''); saving = signal(false); private key = crypto.randomUUID();
  allAccepted = () => this.data.warnings.every((w) => this.accepted[w.code]);
  save() {
    this.saving.set(true); this.error.set('');
    this.api.postOnce(`/imports/${this.data.fileId}/${this.data.adjust ? 'adjust' : 'finalize'}`, { acknowledge: this.data.warnings.map((w) => w.code), ...(this.note.trim() && { note: this.note.trim() }) }, this.key)
      .subscribe({ next: (r) => this.dialogRef.close(r), error: (e) => { this.error.set(errorMessage(e)); this.saving.set(false); this.key = crypto.randomUUID(); } });
  }
}

/** Onglet « Frais et coût de revient ». */
@Component({
  selector: 'app-dossier-fees',
  imports: [AmountPipe, MoneyPipe, RatePipe, DatePipe, RouterLink, MatButtonModule, Icon, EmptyState],
  template: `
    <div class="kpis">
      <div class="card k"><span class="muted">Valeur d’achat convertie</span><strong>{{ v().summary.purchaseMinor | money }}</strong></div>
      <div class="card k"><span class="muted">Frais incorporés (dont droits et taxes {{ v().summary.dutiesMinor | money }})</span><strong>{{ v().summary.feesMinor | money }}</strong></div>
      <div class="card k main"><span class="muted">Coût de revient</span><strong>{{ v().summary.totalMinor | money }}</strong></div>
      <div class="card k"><span class="muted">TVA / taxes récupérables (hors coût)</span><strong>{{ v().summary.recoverableMinor | money }}</strong></div>
      @if (v().summary.excludedMinor) {<div class="card k"><span class="muted">Non admissibles (hors coût)</span><strong>{{ v().summary.excludedMinor | money }}</strong></div>}
    </div>
    <p class="muted small">Coût = achat converti au taux comptable + frais directs + quote-part des frais communs + droits et taxes admissibles. Les paiements, frais bancaires et écarts de change n’y entrent pas.</p>
    <div class="card sec"><div class="head"><h3>Frais d’importation</h3><span class="spacer"></span>
        @if (canEdit()) {<button mat-flat-button color="primary" type="button" (click)="add()"><app-icon name="add" />Ajouter un frais</button>}</div>
      @if (!v().fees.length) {<app-empty-state icon="receipt_long" message="Aucun frais saisi." />}
      @else {<div class="table-wrap"><table class="t"><thead><tr><th>Nature</th><th>Origine</th><th class="r">Montant</th><th class="r">En {{ ref.baseCurrency() }}</th><th>Répartition</th><th>Traitement</th><th>Version</th><th></th></tr></thead>
        <tbody>@for (c of v().fees; track c.id) {<tr>
          <td>{{ c.typeLabel }}@if (c.correctsId) { <span class="chip warn">Correction</span>}<small>{{ c.label }}@if (c.date) { · {{ c.date | date: 'dd/MM/yyyy' : 'UTC' }}}</small></td>
          <td>@if (c.source?.kind === 'customs_calc') {Calcul de dédouanement<small>{{ c.source.number }}</small>} @else if (c.source) {@if (c.source.invoiceId) {<a [routerLink]="['/purchase-invoices', c.source.invoiceId]">{{ c.source.number }}</a>} @else {<a [routerLink]="['/expenses', c.source.expenseId]">{{ c.source.number }}</a>}<small>{{ c.source.label }}{{ c.source.part === 'vat' ? ' (TVA)' : '' }}</small>} @else {Saisie}<small>{{ c.justification }}</small></td>
          <td class="r">{{ c.amountMinor | amount: c.currency }}@if (c.exchangeRate !== 1) {<small>taux {{ c.exchangeRate | rate }}</small>}</td>
          <td class="r"><strong>{{ c.amountBaseMinor | money }}</strong></td><td>{{ c.allocationLabel }}@if (c.direct?.serial) {<small>{{ c.direct.serial }}</small>}</td>
          <td><span class="chip" [class.ok]="c.treatment === 'capitalized'" [class.off]="c.treatment !== 'capitalized'">{{ c.treatmentLabel }}</span></td>
          <td>@if (c.version) {v{{ c.version }}} @else {<span class="chip warn">{{ v().version ? 'À régulariser' : 'En cours' }}</span>}</td>
          <td class="r">@if (canEdit() && !c.locked && c.source?.kind !== 'customs_calc') {<button mat-icon-button type="button" (click)="edit(c)" [attr.aria-label]="'Modifier ' + c.typeLabel"><app-icon name="edit" /></button><button mat-icon-button type="button" (click)="remove(c)" [attr.aria-label]="'Supprimer ' + c.typeLabel"><app-icon name="delete" /></button>}
            @if (canEdit() && c.locked && c.amountBaseMinor > 0) {<button mat-button type="button" (click)="correct(c)">Corriger</button>}</td></tr>}</tbody></table></div>}</div>
    @if (v().issues.length) {<div class="card warn sec" role="alert">@for (i of v().issues; track i.code + i.message) {<div>{{ i.message }}</div>}</div>}`,
  styles: DOSSIER_STYLES,
})
export class DossierFees {
  fileId = input.required<string>(); view = input.required<any>(); file = input.required<any>(); changed = output<void>();
  v = computed(() => this.view()); ref = inject(ReferenceDataService); private api = inject(Api); private dialog = inject(MatDialog); private toast = inject(ToastService); private auth = inject(AuthService);
  canEdit = () => this.auth.has('imports:update') && this.file().status !== 'cancelled';
  private open(extra: object, message: string) {
    this.dialog.open(FeeDialog, { data: { fileId: this.fileId(), currency: this.file().currency, lines: this.v().lines, ...extra }, maxWidth: '95vw' }).afterClosed().subscribe((ok) => { if (ok) { this.toast.success(message); this.changed.emit(); } });
  }
  add() { this.open({}, 'Frais enregistré : coût de revient recalculé'); }
  edit(fee: unknown) { this.open({ fee }, 'Frais modifié'); }
  correct(fee: unknown) { this.open({ fee, correction: true }, 'Correction enregistrée : régularisez le coût de revient'); }
  remove(c: { id: string; typeLabel: string }) { confirm(this.dialog, { title: 'Supprimer le frais', message: `Supprimer « ${c.typeLabel} » ? Le coût de revient sera recalculé.`, confirmLabel: 'Supprimer', danger: true }).subscribe((ok) => ok && this.api.delete<unknown>(`/imports/${this.fileId()}/charges/${c.id}`).subscribe({ next: () => { this.toast.success('Frais supprimé'); this.changed.emit(); }, error: (e) => this.toast.error(errorMessage(e)) })); }
}
