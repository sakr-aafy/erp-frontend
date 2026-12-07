import { Component, computed, effect, inject, input, output, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormArray, FormBuilder, FormControl, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatAutocompleteModule } from '@angular/material/autocomplete';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { Icon } from '../../shared/components/icon';
import { MatInputModule } from '@angular/material/input';
import { debounceTime, of, switchMap } from 'rxjs';
import { Api } from '../../core/services/api.service';
import { ReferenceDataService } from '../../core/services/reference-data.service';
import { DecimalInput } from '../../shared/directives/decimal-input.directive';
import { purchasePrice, purchasePriceNotice, type CatalogArticle } from '../../shared/utils/article-pricing';
import { MAX_DECIMALS, quantityError, quantityValidator } from '../../shared/utils/quantity';

export interface LineOpts { price?: boolean; discount?: boolean; vat?: boolean; serials?: boolean; priceDecimals?: number; priceLabel?: string; forbidFree?: boolean; /** Remise proposée sur une nouvelle ligne (remise habituelle du fournisseur). */ defaultDiscount?: number;
  /** Devise étrangère des prix : seul un prix d'achat de la fiche dans cette devise est proposé. */ currency?: string; /** Bouton « Ligne libre » (service, frais). */ freeLine?: boolean; /** Précision affichée sous la désignation. */ note?: (g: LineGroup) => string | null;
  /** Présentation des documents d'achat : position et référence en colonnes. */ positions?: boolean; /** Montants calculés par le serveur pour la saisie en cours. */ amounts?: (g: LineGroup) => { ht: string; ttc: string } | null; /** Motif empêchant l'ajout de lignes. */ locked?: string | null }
export const lineGroup = (fb: FormBuilder, l: Partial<{ productId: string; reference: string; designation: string; quantity: number; unitPrice: number; discountPct: number; vatCode: string; orderLineId: string; serials: string; precision: number }> = {}) => {
  const g = fb.nonNullable.group({ productId: [l.productId ?? ''], reference: [l.reference ?? ''], designation: [l.designation ?? '', Validators.required], quantity: [(l.quantity ?? 1) as number | null],
    /** Précision de l'unité de l'article choisi (inconnue : le serveur contrôle). */ precision: [l.precision ?? MAX_DECIMALS],
    unitPrice: [l.unitPrice ?? 0, [Validators.required, Validators.min(0)]], discountPct: [l.discountPct ?? 0, [Validators.min(0), Validators.max(100)]], vatCode: [l.vatCode ?? ''], orderLineId: [l.orderLineId ?? ''], serials: [l.serials ?? ''] });
  g.controls.quantity.addValidators(quantityValidator(() => g.controls.precision.value)); g.controls.quantity.updateValueAndValidity({ emitEvent: false });
  return g;
};
export type LineGroup = ReturnType<typeof lineGroup>;

/** Éditeur de lignes (articles) réutilisé par les achats, transferts, importations. */
@Component({
  selector: 'app-lines-editor',
  imports: [DecimalInput, ReactiveFormsModule, MatFormFieldModule, MatInputModule, MatButtonModule, Icon, MatAutocompleteModule],
  template: `
    <div class="table-wrap"><table class="lines"><thead><tr>@if (opts().positions) {<th>Pos.</th><th>Référence</th><th>Désignation</th>} @else {<th>Article</th>}<th class="r">Qté</th>@if (opts().price) {<th class="r">{{ opts().priceLabel ?? 'Prix unitaire' }}</th>}@if (opts().discount) {<th class="r">Rem. %</th>}@if (opts().vat) {<th>TVA</th>}@if (opts().serials) {<th>N° de série</th>}@if (opts().amounts) {<th class="r">Total HT</th><th class="r">Total TTC</th>}<th></th></tr></thead>
      <tbody>@if (!array().length) {<tr><td colspan="10" class="muted">{{ opts().locked ?? 'Aucune ligne : ajoutez un article ci-dessous.' }}</td></tr>}
        @for (g of array().controls; track $index; let i = $index) {<tr [formGroup]="g">
          @if (opts().positions) {<td class="pos">{{ (i + 1) * 10 }}</td><td class="ref">{{ g.controls.reference.value || '—' }}</td>}
          <td><input class="w" formControlName="designation" aria-label="Désignation" [readonly]="!!g.controls.productId.value" />@if (!opts().positions && g.controls.reference.value) {<small class="muted">{{ g.controls.reference.value }}</small>}@if (opts().note?.(g); as n) {<small class="from">{{ n }}</small>}</td>
          <td class="r"><input appDecimal class="q" formControlName="quantity" aria-label="Quantité" [class.bad]="g.controls.quantity.invalid" />@if (meta().get(g)?.unit; as u) {<small class="muted">{{ u }}</small>}@if (g.controls.quantity.invalid) {<small class="need" role="alert">{{ qtyError(g.controls.quantity) }}</small>}</td>
          @if (opts().price) {<td class="r"><input class="p" type="number" min="0" [step]="1 / 10 ** dec()" formControlName="unitPrice" aria-label="Prix unitaire" />
            @if (meta().get(g)?.notice; as n) {<small class="need" role="status">{{ n }}</small>}</td>}
          @if (opts().discount) {<td class="r"><input class="d" type="number" min="0" max="100" step="0.01" formControlName="discountPct" aria-label="Remise %" /></td>}
          @if (opts().vat) {<td><select formControlName="vatCode" aria-label="Code TVA"><option value="">{{ vatLabel(g) }}</option>@for (v of ref.vatRates(); track v.code) {<option [value]="v.code">{{ v.code }}</option>}</select></td>}
          @if (opts().serials) {<td><textarea rows="1" formControlName="serials" placeholder="un par ligne (si article suivi par série)" aria-label="Numéros de série"></textarea></td>}
          @if (opts().amounts; as amounts) {<td class="r nw line-ht">{{ amounts(g)?.ht ?? '—' }}</td><td class="r nw line-ttc">{{ amounts(g)?.ttc ?? '—' }}</td>}
          <td><button mat-icon-button type="button" (click)="array().removeAt(i)" aria-label="Retirer la ligne"><app-icon name="delete" /></button></td></tr>}</tbody></table></div>
    <mat-form-field appearance="outline" subscriptSizing="dynamic" style="width:100%;max-width:520px;margin-top:12px"><mat-label>Ajouter un article du catalogue</mat-label><app-icon matPrefix name="search" />
      <input matInput [formControl]="search" [matAutocomplete]="pa" placeholder="Référence ou désignation" (focus)="search.updateValueAndValidity()" (click)="search.updateValueAndValidity()" />
      <mat-autocomplete #pa="matAutocomplete" (optionSelected)="add($event.option.value)">@for (p of options(); track p.id) {<mat-option [value]="p">{{ p.reference }} — {{ p.name }}</mat-option>}</mat-autocomplete></mat-form-field>
    @if (opts().freeLine && !opts().locked) {<button mat-stroked-button type="button" class="free" (click)="addFree()"><app-icon name="add" />Ligne libre (service, frais)</button>}`,
  styles: `.lines{width:100%;border-collapse:collapse;min-width:640px}.lines th,.lines td{padding:6px 8px;border-bottom:1px solid var(--erp-border);text-align:left;vertical-align:middle}.lines th{color:var(--muted);font-weight:500;font-size:13px}.r{text-align:right!important}
    .lines input,.lines select,.lines textarea{font:inherit;border:1px solid var(--border-strong);border-radius:6px;padding:6px 8px;background:#fff}.w{width:100%;min-width:200px}.from{display:block;font-size:11px;color:var(--brand)}.free{margin:12px 0 0 12px}.need{display:block;margin-top:4px;font-size:11px;color:var(--accent-ink)}.q{width:80px;text-align:right}.nw{white-space:nowrap;font-variant-numeric:tabular-nums}.pos{color:var(--muted)}.ref{color:var(--brand);font-weight:600;overflow-wrap:anywhere}.p{width:120px;text-align:right}.d{width:70px;text-align:right}.bad{border-color:var(--danger)!important}`,
})
export class LinesEditor {
  array = input.required<FormArray<LineGroup>>(); opts = input<LineOpts>({});
  private api = inject(Api); ref = inject(ReferenceDataService); private fb = inject(FormBuilder);
  qtyError = quantityError;
  dec = computed(() => this.opts().priceDecimals ?? this.ref.decimals());
  search = new FormControl('', { nonNullable: true }); options = signal<CatalogArticle[]>([]);
  /** Informations de la fiche article affichées sur la ligne : unité, TVA de l'article, avertissement de prix. */
  meta = signal(new Map<LineGroup, { unit?: string; vat?: string; notice?: string }>());
  vatLabel = (g: LineGroup) => { const v = this.meta().get(g)?.vat; return v ? `(article : ${v})` : '(article)'; };
  private setMeta(g: LineGroup, m: { unit?: string; vat?: string; notice?: string | null }) { const next = new Map(this.meta()); const cur = { ...next.get(g), ...m } as { unit?: string; vat?: string; notice?: string }; if (!cur.notice) delete cur.notice; next.set(g, cur); this.meta.set(next); }
  private lock = effect(() => { if (this.opts().locked) this.search.disable({ emitEvent: false }); else this.search.enable({ emitEvent: false }); });
  constructor() { this.search.valueChanges.pipe(debounceTime(250), switchMap((v) => this.api.get('/products', { ...(v.length && { q: v }), limit: v.length ? 10 : 50, active: 'true' })), takeUntilDestroyed()).subscribe((r) => { if (r) this.options.set(r.items); }); }
  addFree() { this.array().push(lineGroup(this.fb, { discountPct: this.opts().defaultDiscount ?? 0 })); }
  /** Sélection d'un article : référence, désignation, unité, quantité 1, prix d'achat de la fiche dans la devise du document, TVA de l'article. */
  add(p: CatalogArticle) {
    const o = this.opts(); const base = this.ref.baseCurrency(); const doc = o.currency || base;
    const price = o.price ? purchasePrice(p, doc, base) : null;
    const group = lineGroup(this.fb, { productId: p.id, reference: p.reference, designation: p.name, unitPrice: (price?.minor ? this.ref.fromMinor(price.minor, this.dec()) : price ? (null as unknown as number) : 0), discountPct: o.defaultDiscount ?? 0, vatCode: '', ...(p.quantityDecimals !== undefined && { precision: p.quantityDecimals }) });
    if (price && !price.minor) group.controls.unitPrice.setValue(null as unknown as number); // aucun prix proposé : champ vide (jamais 0 par défaut), à saisir
    this.setMeta(group, { ...(p.unitCode && { unit: p.unitCode }), ...(p.vatRateCode && { vat: p.vatRateCode }), notice: price ? purchasePriceNotice(price) : null });
    if (price?.state === 'rate') {
      // Le taux estimatif de la fiche n'est jamais proposé : prix au taux RÉEL du jour, sinon à saisir
      this.api.get<{ unitPriceMinor: number | null }>(`/products/${p.id}/real-purchase-price`).subscribe({
        next: (r) => { if (r.unitPriceMinor === null) return; if (group.controls.unitPrice.value === null) group.controls.unitPrice.setValue(this.ref.fromMinor(r.unitPriceMinor, this.dec())); this.setMeta(group, { notice: null }); },
        error: () => undefined,
      });
    }
    this.array().push(group);
    this.search.setValue('');
  }
}

/** Autocomplétion d'une partie (client / fournisseur) : renvoie l'identifiant choisi. */
@Component({
  selector: 'app-party-picker',
  imports: [ReactiveFormsModule, MatFormFieldModule, MatInputModule, MatAutocompleteModule],
  template: `<mat-form-field appearance="outline" style="width:100%"><mat-label>{{ label() }}</mat-label>
    <input matInput [formControl]="ctrl" [matAutocomplete]="a" [readonly]="readonly()" (focus)="openList()" (click)="openList()" />
    <mat-autocomplete #a="matAutocomplete" [displayWith]="show" (optionSelected)="picked.emit($event.option.value.id)">@for (o of options(); track o.id) {<mat-option [value]="o">{{ o.name }} <small class="muted">{{ o.taxId }}</small></mat-option>}</mat-autocomplete></mat-form-field>`,
})
export class PartyPicker {
  initial = input<{ id: string; name: string } | null>(null);
  label = input('Fournisseur'); endpoint = input('/suppliers'); extra = input<Record<string, string | boolean>>({}); readonly = input(false);
  picked = output<string>();
  private api = inject(Api); ctrl = new FormControl<string | { id: string; name: string }>('', { nonNullable: true }); options = signal<{ id: string; name: string; taxId: string | null }[]>([]);
  show = (o: { name: string } | string | null) => (typeof o === 'string' ? o : o?.name ?? '');
  constructor() { this.ctrl.valueChanges.pipe(debounceTime(250), switchMap((v) => (typeof v === 'string' ? this.api.get(this.endpoint(), { ...(v.length && { q: v }), limit: v.length ? 10 : 50, status: 'active', ...this.extra() }) : of(null))), takeUntilDestroyed()).subscribe((r) => { if (r) this.options.set(r.items); }); }
  /** Au clic dans le champ : la liste s'ouvre (50 premiers), sans attendre la saisie. */
  openList() { if (this.readonly() || this.options().length) return; this.api.get<{ items: { id: string; name: string; taxId: string | null }[] }>(this.endpoint(), { limit: 50, status: 'active', ...this.extra() }).subscribe((r) => this.options.set(r.items)); }
  constructor2 = effect(() => { const i = this.initial(); if (i) this.ctrl.setValue(i, { emitEvent: false }); });
}
