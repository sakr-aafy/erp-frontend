import { Component, DestroyRef, computed, effect, inject, input, signal, untracked, viewChild } from '@angular/core';
import { PurchasePreview } from '../../purchases/purchase-preview';
import { PurchaseTotals } from '../../purchases/purchase-totals';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { MatAutocompleteModule } from '@angular/material/autocomplete';
import { debounceTime, of, switchMap } from 'rxjs';
import { Icon } from '../../../shared/components/icon';
import { FormArray, FormBuilder, FormControl, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { Api } from '../../../core/services/api.service';
import { errorMessage } from '../../../core/services/api';
import { ReferenceDataService } from '../../../core/services/reference-data.service';
import { ToastService } from '../../../core/services/toast.service';
import { AddressSelect } from '../../../shared/components/address-select';
import { PageHeader } from '../../../shared/components/page-header';
import { AddressSnapshot, SupplierDto } from '../../../shared/models/api.models';
import { Skeleton } from '../../../shared/components/skeleton';
import { ClassificationFields, PurchaseType } from '../../purchases/classification-fields';
import { LineGroup, LineOpts, LinesEditor, PartyPicker, lineGroup } from '../lines-editor';
import { DecimalInput } from '../../../shared/directives/decimal-input.directive';
import { purchasePrice, purchasePriceNotice, type CatalogArticle } from '../../../shared/utils/article-pricing';
import { quantityError, quantityValidator } from '../../../shared/utils/quantity';
import { UnitsService } from '../../../core/services/units.service';
import { QtyPipe } from '../../../shared/pipes/quantity.pipe';

interface Warehouse { id: string; code: string; name: string; address?: string | null; isDefault: boolean; isActive: boolean }
interface ReceivingAddress { warehouseId: string | null; name: string; address?: string | null }
const ADDRESS_STYLES = `.addr-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(320px,100%),1fr));gap:20px;align-items:start}h4{margin:0 0 8px;font-size:13px;font-weight:600;color:var(--text-2)}.full{width:100%}
  .ours{display:flex;flex-direction:column;gap:2px;margin-top:8px;padding:12px 14px;border:1px solid var(--border);border-left:3px solid var(--accent);border-radius:var(--r-md);background:var(--accent-50);font-size:14px;overflow-wrap:anywhere}`;
const iso = (d?: string | null) => (d ? new Date(d).toISOString().slice(0, 10) : '');
const today = () => new Date().toISOString().slice(0, 10);

/** Commande d'achat : fournisseur local, lignes avec prix d'achat, remise, TVA. Montants calculés par le serveur à l'enregistrement. */
@Component({
  selector: 'app-order-form',
  imports: [PurchaseTotals, ClassificationFields, ReactiveFormsModule, RouterLink, MatFormFieldModule, MatInputModule, MatSelectModule, MatButtonModule, PageHeader, Skeleton, LinesEditor, PartyPicker, AddressSelect],
  template: `
    <div class="page"><app-page-header [title]="id() ? 'Modifier la commande d’achat' : 'Nouvelle commande d’achat'" subtitle="La commande est facultative : elle ne crée ni dette, ni entrée en stock, ni paiement." />
      @if (loading()) {<div class="card"><app-skeleton /></div>} @else {
      <form [formGroup]="form" (ngSubmit)="save()">
        @if (error()) {<div class="card err" role="alert">{{ error() }}</div>}
        <div class="card sec"><div class="form-grid">
          <app-party-picker label="Fournisseur" endpoint="/suppliers" [initial]="supplierInit()" (picked)="pickSupplier($event)" />
          <app-classification [showType]="false" [supplierId]="supplierId()" [(type)]="purchaseType" [(dossier)]="dossierId" />
          <mat-form-field appearance="outline"><mat-label>Date de commande</mat-label><input matInput type="date" formControlName="orderDate" /></mat-form-field>
          <mat-form-field appearance="outline"><mat-label>Livraison prévue</mat-label><input matInput type="date" formControlName="expectedDate" /></mat-form-field>
          <mat-form-field appearance="outline" class="currency-field"><mat-label>Devise</mat-label><input matInput readonly [value]="currency() || '—'" /><mat-hint>Selon la fiche fournisseur</mat-hint></mat-form-field></div>
          @if (supplier(); as s) {
            @if (!currency()) {<p class="blocked" role="alert">Aucune devise de paiement sur la fiche de ce fournisseur. <a [routerLink]="['/suppliers', s.id, 'edit']">Compléter la fiche</a></p>}
            @if (!id() && s.isForeign) {<p class="muted terms-info">Fournisseur étranger : pour suivre les frais et la douane, un <a [routerLink]="['/imports', 'new']" [queryParams]="{ supplierId: s.id }">dossier d’importation</a> reste disponible.</p>}
            @if (!id() && s.status !== 'active') {<p class="blocked" role="alert">Fournisseur {{ s.statusLabel.toLowerCase() }} : aucune nouvelle commande n’est possible.</p>}
            @else if (s.ordersBlocked) {<p class="blocked" role="alert">Seuil d’impayés dépassé : la commande ne pourra pas être confirmée tant que le solde dépasse le seuil.</p>}
            <p class="muted terms-info">@if (s.leadTimeDays !== null) {Délai de livraison habituel : {{ s.leadTimeDays }} jour(s). }</p>
          }
          <mat-form-field appearance="outline" class="full"><mat-label>Conditions de paiement</mat-label><textarea matInput rows="1" maxlength="500" formControlName="paymentTerms"></textarea><mat-hint>Reprises de la fiche fournisseur, modifiables pour cette commande</mat-hint></mat-form-field></div>
        <div class="card sec"><h3>Adresses</h3><div class="addr-grid">
          <section><h4>Adresse du fournisseur</h4>
            @if (supplierId()) {<app-address-select label="Adresse du fournisseur" noneLabel="Aucune (adresse principale)" [addresses]="supplier()?.deliveryAddresses ?? []" [current]="currentAddress()" [(value)]="addressId" />}
            @else {<p class="muted">Sélectionnez un fournisseur.</p>}</section>
          <section><h4>Adresse de réception (notre entreprise)</h4>
            <mat-form-field appearance="outline" subscriptSizing="dynamic" class="full"><mat-label>Magasin de réception</mat-label>
              <mat-select [value]="warehouseId()" (selectionChange)="pickWarehouse($event.value)"><mat-option value="">Non précisé</mat-option>@for (w of warehouses(); track w.id) {<mat-option [value]="w.id">{{ w.code }} — {{ w.name }}</mat-option>}</mat-select></mat-form-field>
            @if (receiving(); as r) {<div class="ours"><strong>{{ r.name }}</strong><span>{{ r.address || 'Adresse non renseignée (Stock › Magasins)' }}</span></div>}</section>
        </div></div>
        <div class="card sec"><h3>Lignes</h3><app-lines-editor [array]="lines" [opts]="lineOpts()" />@if (preview.error()) {<p class="blocked" role="alert">{{ preview.error() }}</p>}</div>
        <div class="bottom sec"><div class="card notes"><mat-form-field appearance="outline" style="width:100%"><mat-label>Notes</mat-label><textarea matInput rows="3" formControlName="notes"></textarea></mat-form-field></div>
          @if (preview.totals(); as t) {<app-purchase-totals [totals]="t" [currency]="currency()" />}</div>
        <div class="toolbar-row"><span class="spacer"></span><a mat-button [routerLink]="id() ? ['/purchase-orders', id()] : ['/purchase-orders']">Annuler</a><button mat-flat-button color="primary" [disabled]="saving() || blocked() || (!!supplier() && !currency())">Enregistrer</button></div>
      </form>}</div>`,
  styles: `.bottom{display:flex;gap:16px;flex-wrap:wrap;align-items:flex-start}.notes{flex:1;min-width:260px}.sec{margin-bottom:16px}h3{margin:0 0 12px;font-size:16px}.err{color:var(--danger);margin-bottom:16px}.blocked{margin:0 0 12px;padding:8px 12px;border-radius:var(--r-md);background:var(--danger-50);border:1px solid var(--danger-200);color:var(--danger)}.terms-info{margin:0 0 12px;font-size:13px}.terms-info:empty{display:none}${ADDRESS_STYLES}`,
})
export class OrderForm {
  id = input<string>();
  private api = inject(Api); private fb = inject(FormBuilder); private router = inject(Router); private toast = inject(ToastService); ref = inject(ReferenceDataService);
  supplierId = signal(''); supplierInit = signal<{ id: string; name: string } | null>(null); lines: FormArray<LineGroup> = this.fb.array<LineGroup>([]);
  form = this.fb.nonNullable.group({ orderDate: [today()], expectedDate: [''], notes: [''], paymentTerms: ['', Validators.maxLength(500)], lines: this.lines });
  /** Devise : celle de la commande enregistrée (même fournisseur), sinon celle de la fiche ; jamais saisie. */
  private saved = signal<{ supplierId: string; currency: string } | null>(null);
  currency = computed(() => { const s = this.saved(); return s && s.supplierId === this.supplierId() ? s.currency : this.supplier()?.currency ?? ''; }); foreign = computed(() => this.ref.isForeign(this.currency()));
  preview = new PurchasePreview(this.api, this.ref, this.lines, () => this.currency(), inject(DestroyRef));
  private note = (g: LineGroup) => (Number(g.controls.discountPct.value) > 0 ? `Remise enregistrée de ${String(g.controls.discountPct.value).replace('.', ',')} % (conservée)` : null);
  lineOpts = computed<LineOpts>(() => ({ price: true, vat: true, positions: true, amounts: this.preview.amounts, note: this.note, locked: this.currency() ? null : 'Choisissez d’abord un fournisseur : sa devise s’applique aux prix.', priceLabel: `P.U. achat HT${this.currency() ? ` (${this.currency()})` : ''}`, ...(this.foreign() && { currency: this.currency(), priceDecimals: this.ref.decimalsOf(this.currency()) }) }));
  private priced = '';
  /** Changement de fournisseur vers une autre devise : les prix saisis ne sont jamais réinterprétés. */
  private currencyChange = effect(() => { const c = this.currency(); if (!c) return; untracked(() => {
    if (this.priced && this.priced !== c && this.lines.length) { this.lines.controls.forEach((g) => g.controls.unitPrice.setValue(null as unknown as number)); this.toast.error(`La devise devient ${c} : saisissez à nouveau les prix d’achat.`); }
    this.priced = c; this.preview.refresh(); }); });
  private route = inject(ActivatedRoute);
  classification = viewChild(ClassificationFields); purchaseType = signal<PurchaseType>(''); dossierId = signal('');
  /** Une nouvelle commande est impossible pour un fournisseur non actif (le serveur l'impose aussi). */
  blocked = () => { const s = this.supplier(); return !this.id() && !!s && s.status !== 'active'; };
  loading = signal(false); saving = signal(false); error = signal('');
  // Adresses : celle du fournisseur (copiée sur la commande) et le magasin qui réceptionne
  supplier = signal<SupplierDto | null>(null); addressId = signal(''); currentAddress = signal<AddressSnapshot | null>(null);
  warehouses = signal<Warehouse[]>([]); warehouseId = signal(''); currentReceiving = signal<ReceivingAddress | null>(null);
  private keptAddress: string | undefined; private addressReady = false; private keptWarehouse: string | undefined; private warehouseTouched = false;
  receiving = computed(() => { const id = this.warehouseId(); if (!id) return null; const c = this.currentReceiving(); return c?.warehouseId === id ? c : this.warehouses().find((w) => w.id === id) ?? null; });
  pickWarehouse(v: string) { this.warehouseId.set(v); this.warehouseTouched = true; }
  pickSupplier(id: string) {
    this.supplierId.set(id); this.supplier.set(null); this.currentAddress.set(null); this.addressId.set(''); this.keptAddress = undefined; this.addressReady = false;
    if (id) this.loadSupplier(id, true);
  }
  private loadSupplier(id: string, useDefault: boolean) {
    this.api.get<SupplierDto>(`/suppliers/${id}`).subscribe({ next: (s) => {
      if (this.supplierId() !== id) return; this.supplier.set(s);
      if (useDefault) { this.addressId.set(s.deliveryAddresses.find((a) => a.isDefault && !a.archived)?.id ?? ''); this.addressReady = true; this.applyTerms(s); }
    }, error: () => undefined }); // sans « fournisseurs : consulter », le serveur applique l'adresse par défaut
  }
  /** Paramètres commerciaux de la fiche : conditions de paiement et date de livraison prévue (délai habituel). */
  private applyTerms(s: SupplierDto) {
    this.supplierInit.set({ id: s.id, name: s.name });
    this.form.controls.paymentTerms.setValue(s.paymentTerms ?? '');
    const date = this.form.controls.orderDate.value;
    if (s.leadTimeDays !== null && date && !this.form.controls.expectedDate.dirty) this.form.controls.expectedDate.setValue(iso(new Date(Date.parse(date) + s.leadTimeDays * 86_400_000).toISOString()));
  }
  ngOnInit() {
    this.ref.load$().subscribe(() => this.preview.refresh()); const id = this.id();
    this.api.get<Warehouse[]>('/warehouses').subscribe((w) => {
      this.warehouses.set(w.filter((x) => x.isActive));
      if (!this.id() && !this.warehouseTouched) this.warehouseId.set(w.find((x) => x.isActive && x.isDefault)?.id ?? '');
    });
    const preselected = this.route.snapshot.queryParamMap.get('supplierId'); // depuis la fiche fournisseur ou un dossier
    if (!id) this.dossierId.set(this.route.snapshot.queryParamMap.get('importDossierId') ?? '');
    if (!id && preselected) this.pickSupplier(preselected);
    if (!id) return; this.loading.set(true);
    this.api.get(`/purchase-orders/${id}`).subscribe({ next: (o) => {
      if (!o.editable) { this.toast.error('Seule une commande en brouillon est modifiable'); this.router.navigate(['/purchase-orders', id]); return; }
      this.currentAddress.set(o.supplierAddress); this.addressId.set(o.supplierAddress?.addressId ?? ''); this.keptAddress = o.supplierAddress?.addressId ?? ''; this.addressReady = true;
      this.currentReceiving.set(o.receivingAddress); this.warehouseId.set(o.receivingAddress?.warehouseId ?? ''); this.keptWarehouse = o.receivingAddress?.warehouseId ?? '';
      this.purchaseType.set(o.purchaseType ?? ''); this.dossierId.set(o.importDossierId ?? '');
      this.saved.set({ supplierId: o.supplierId, currency: o.currency ?? this.ref.baseCurrency() }); this.priced = o.currency ?? ''; this.supplierId.set(o.supplierId); this.loadSupplier(o.supplierId, false); this.supplierInit.set({ id: o.supplierId, name: o.supplier?.name }); this.form.patchValue({ orderDate: iso(o.orderDate), expectedDate: iso(o.expectedDate), notes: o.notes ?? '', paymentTerms: o.paymentTerms ?? '' });
      o.lines.forEach((l: any) => this.lines.push(lineGroup(this.fb, { productId: l.productId ?? '', reference: l.reference ?? '', designation: l.designation, quantity: l.quantity, unitPrice: this.ref.fromMinor(l.unitPriceMinor, this.ref.decimalsOf(o.currency ?? '')), discountPct: l.discountPct, vatCode: l.vat?.code })));  
      this.loading.set(false); }, error: (e) => { this.toast.error(errorMessage(e)); this.router.navigate(['/purchase-orders']); } });
  }
  save() {
    this.error.set(''); if (!this.supplierId()) { this.error.set('Sélectionnez un fournisseur.'); return; }
    if (!this.currency()) { this.error.set('Devise inconnue : la fiche du fournisseur doit être consultable et porter une devise de paiement.'); return; }
    if (!this.lines.length || this.lines.invalid) { this.error.set('Ajoutez au moins une ligne valide, avec son prix d’achat.'); return; }
    const v = this.form.getRawValue(); this.saving.set(true);
    const addresses = {
      ...(this.addressReady && this.addressId() !== this.keptAddress && { supplierAddressId: this.addressId() || null }),
      // Nouvelle commande sans choix explicite : le serveur retient le magasin par défaut
      ...((this.id() ? this.warehouseId() !== this.keptWarehouse : this.warehouseTouched || !!this.warehouseId()) && { receivingWarehouseId: this.warehouseId() || null }),
    };
    const body = { ...addresses, ...this.classification()?.body(), supplierId: this.supplierId(), orderDate: v.orderDate || undefined, expectedDate: v.expectedDate || undefined, notes: v.notes || undefined,
      // Champ intact et vide (fiche fournisseur non consultable) : le serveur reprend les conditions de la fiche
      ...((this.form.controls.paymentTerms.dirty || v.paymentTerms.trim()) && { paymentTerms: v.paymentTerms.trim() }),
      currency: this.currency(),
      lines: this.lines.getRawValue().map((l) => ({ ...(l.productId && { productId: l.productId }), designation: l.designation, quantity: Number(l.quantity), unitPriceMinor: this.ref.toMinor(Number(l.unitPrice), this.ref.decimalsOf(this.currency())), discountPct: Number(l.discountPct) || 0, ...(l.vatCode && { vatCode: l.vatCode }) })) };
    const id = this.id(); (id ? this.api.put(`/purchase-orders/${id}`, body) : this.api.post('/purchase-orders', body)).subscribe({ next: (o) => { this.toast.success('Commande enregistrée'); this.router.navigate(['/purchase-orders', o.id]); }, error: (e) => { this.error.set(errorMessage(e)); this.saving.set(false); } });
  }
}

interface SourceLine { orderLineId?: string; invoiceLineId?: string; productId: string; designation: string; reference?: string | null; unit: string | null; ordered: number | null; received: number; remaining: number | null; hasSerial?: boolean }

/**
 * Réception de marchandises : depuis une commande, depuis une facture, ou directe. Seules les quantités acceptées entrent en
 * stock (à l'enregistrement définitif) ; aucune facture ni dette n'est créée.
 */
@Component({
  selector: 'app-receipt-form',
  imports: [ClassificationFields, QtyPipe, DecimalInput, ReactiveFormsModule, RouterLink, MatFormFieldModule, MatInputModule, MatSelectModule, MatButtonModule, MatAutocompleteModule, PageHeader, Skeleton, AddressSelect, PartyPicker, Icon],
  template: `
    <div class="page"><app-page-header [title]="id() ? 'Modifier la réception' : 'Nouvelle réception'" [subtitle]="subtitle()" />
      @if (loading()) {<div class="card"><app-skeleton /></div>} @else {
      <form [formGroup]="form" (ngSubmit)="save()">
        @if (error()) {<div class="card err" role="alert">{{ error() }}</div>}
        <div class="card sec"><div class="form-grid">
          @if (mode() === 'direct') {<app-party-picker label="Fournisseur" [extra]="{ status: 'all' }" [initial]="supplierInit()" [readonly]="!!id()" (picked)="pickSupplier($event)" />}
          @else {<mat-form-field appearance="outline"><mat-label>Fournisseur</mat-label><input matInput [value]="supplier()?.name ?? ''" readonly /></mat-form-field>}
          <mat-form-field appearance="outline"><mat-label>Magasin de réception</mat-label><mat-select formControlName="warehouseId">@for (w of warehouses(); track w.id) {<mat-option [value]="w.id">{{ w.code }} — {{ w.name }}</mat-option>}</mat-select>
            @if (form.controls.warehouseId.invalid && form.controls.warehouseId.touched) {<mat-error>Magasin requis (créez-en dans Stock › Magasins)</mat-error>}</mat-form-field>
          <mat-form-field appearance="outline"><mat-label>Date de réception</mat-label><input matInput type="date" formControlName="receiptDate" /></mat-form-field>
          <mat-form-field appearance="outline"><mat-label>N° du bon de livraison fournisseur</mat-label><input matInput formControlName="deliveryNoteRef" /></mat-form-field>
          <app-classification [supplierId]="supplierId()" [(type)]="purchaseType" [(dossier)]="dossierId" />
          @if (mode() !== 'direct') {<mat-form-field appearance="outline" class="currency-field"><mat-label>Devise</mat-label><input matInput readonly [value]="currency()" /><mat-hint>Celle du document source</mat-hint></mat-form-field>}
          @if (mode() === 'direct') {<mat-form-field appearance="outline"><mat-label>Devise des prix provisoires</mat-label><mat-select formControlName="currency">@for (c of ref.currencyCodes(); track c) {<mat-option [value]="c">{{ c }}</mat-option>}</mat-select></mat-form-field>}</div>
          <p class="muted small">@if (mode() === 'invoice') {La valeur d’entrée en stock est celle de la facture.} @else if (mode() === 'order') {Valeur provisoire au prix de la commande, régularisée à la facture.} @else {Sans commande ni facture, le prix saisi valorise provisoirement le stock ; la facture le régularisera.}@if (mode() !== 'invoice' && foreign()) { Conversion automatique au dernier taux de la page <a routerLink="/imports/rates">Taux de change</a> ; le taux réel se saisit au paiement.}</p></div>
        <div class="card sec"><h3>Adresses</h3><div class="addr-grid">
          <section><h4>Adresse du fournisseur</h4>@if (supplier()) {<app-address-select label="Adresse du fournisseur" noneLabel="Aucune (adresse principale)" [addresses]="supplier()?.deliveryAddresses ?? []" [current]="currentAddress()" [(value)]="addressId" />} @else {<p class="muted">Sélectionnez un fournisseur.</p>}</section>
          <section><h4>Adresse de réception (notre entreprise)</h4>
            @if (receiving(); as r) {<div class="ours"><strong>{{ r.name }}</strong><span>{{ r.address || 'Adresse non renseignée (Stock › Magasins)' }}</span></div>}
            @else {<p class="muted">Choisissez le magasin de réception ci-dessus.</p>}</section>
        </div></div>
        <div class="card sec"><h3>Contrôle de réception</h3>
          @if (!rows.length) {<p class="muted">{{ mode() === 'direct' ? 'Ajoutez les articles reçus ci-dessous.' : 'Aucune quantité ne reste à recevoir sur ce document.' }}</p>}
          @else {<div class="table-wrap"><table class="lines rec"><thead><tr>@if (mode() !== 'direct') {<th>Reçu</th>}<th>Article</th>@if (mode() !== 'direct') {<th class="r">Reste</th>}<th class="r">Attendu</th><th class="r">Accepté</th><th class="r">Refusé</th><th class="r">Endommagé</th><th class="r">Manquant</th><th>Motif / observation</th>@if (mode() === 'direct') {<th class="r">P.U. HT ({{ currency() }})</th>}<th>N° de série acceptés</th><th></th></tr></thead>
            <tbody formArrayName="rows">@for (g of rows.controls; track g; let i = $index) {<tr [formGroupName]="i" [class.skipped]="!g.controls.include.value">
              @if (mode() !== 'direct') {<td><input type="checkbox" formControlName="include" [attr.aria-label]="'Ligne reçue : ' + info.get(g)?.designation" /></td>}
              <td class="what">{{ info.get(g)?.designation }}<small class="muted">{{ info.get(g)?.reference }}@if (info.get(g)?.unit) { · {{ info.get(g)?.unit }}}</small></td>
              @if (mode() !== 'direct') {<td class="r">{{ info.get(g)?.remaining | qty }}<small class="muted">sur {{ info.get(g)?.ordered | qty }}</small></td>}
              <td class="r"><input appDecimal class="q" formControlName="expected" aria-label="Quantité attendue" /></td>
              <td class="r"><input appDecimal class="q" formControlName="quantity" aria-label="Quantité acceptée" [class.bad]="g.controls.quantity.invalid" />@if (g.controls.quantity.invalid) {<small class="err" role="alert">{{ qtyError(g.controls.quantity) }}</small>}</td>
              <td class="r"><input appDecimal class="q" formControlName="rejected" aria-label="Quantité refusée" /></td>
              <td class="r"><input appDecimal class="q" formControlName="damaged" aria-label="Quantité endommagée" /></td>
              <td class="r"><input appDecimal class="q" formControlName="missing" aria-label="Quantité manquante" /></td>
              <td><input class="why" formControlName="reason" aria-label="Motif" maxlength="300" /></td>
              @if (mode() === 'direct') {<td class="r"><input appDecimal class="q" formControlName="price" aria-label="Prix unitaire provisoire" />@if (notices().get(g); as n) {<small class="warn" role="status">{{ n }}</small>}</td>}
              <td><textarea rows="1" formControlName="serials" aria-label="Numéros de série" placeholder="un par ligne"></textarea>@if (info.get(g)?.hasSerial) {<small class="muted">Article suivi par numéro de série : à saisir, un par unité acceptée</small>}</td>
              <td><button mat-icon-button type="button" (click)="rows.removeAt(i)" aria-label="Retirer la ligne"><app-icon name="delete" /></button></td></tr>}</tbody></table></div>}
          @if (mode() === 'direct') {<mat-form-field appearance="outline" subscriptSizing="dynamic" class="picker"><mat-label>Ajouter un article du catalogue</mat-label><app-icon matPrefix name="search" />
            <input matInput [formControl]="search" [matAutocomplete]="pa" placeholder="Référence ou désignation" (focus)="search.updateValueAndValidity()" (click)="search.updateValueAndValidity()" />
            <mat-autocomplete #pa="matAutocomplete" (optionSelected)="addProduct($event.option.value)">@for (p of options(); track p.id) {<mat-option [value]="p">{{ p.reference }} — {{ p.name }}</mat-option>}</mat-autocomplete></mat-form-field>}
          <p class="muted small">Reçu physiquement = accepté + refusé + endommagé. Seul l’accepté entre en stock ; le reste demeure à recevoir. L’entrée a lieu à la validation.</p></div>
        <div class="card sec"><mat-form-field appearance="outline" style="width:100%" subscriptSizing="dynamic"><mat-label>Observations</mat-label><textarea matInput rows="2" formControlName="notes"></textarea></mat-form-field></div>
        <div class="toolbar-row"><span class="spacer"></span><a mat-button routerLink="/goods-receipts">Annuler</a><button mat-flat-button color="primary" [disabled]="saving()">Enregistrer</button></div>
      </form>}</div>`,
  styles: `.warn{display:block;font-size:11px;color:var(--accent-ink);margin-top:4px;max-width:150px;text-align:left}.sec{margin-bottom:16px}h3{margin:0 0 12px;font-size:16px}.err{color:var(--danger);margin-bottom:16px}.small{font-size:12px}.lines{width:100%;border-collapse:collapse}.rec{min-width:980px}.lines th,.lines td{padding:6px 5px;border-bottom:1px solid var(--erp-border);text-align:left;vertical-align:top}.lines th{font-size:12px;color:var(--muted);font-weight:500}.r{text-align:right!important}small{display:block;font-size:11px}.what{min-width:150px}
    .lines input,.lines textarea{font:inherit;border:1px solid var(--border-strong);border-radius:6px;padding:6px;box-sizing:border-box}.q{width:68px;text-align:right}.why{width:140px}textarea{width:130px}.bad{border-color:var(--danger)!important}.skipped td:not(:first-child){opacity:.45}.picker{width:100%;max-width:520px;margin-top:12px}${ADDRESS_STYLES}`,
})
export class ReceiptForm {
  id = input<string>(); orderId = input<string | undefined>(undefined, { alias: 'orderId' }); invoiceId = input<string | undefined>(undefined, { alias: 'invoiceId' });
  private api = inject(Api); private fb = inject(FormBuilder); private router = inject(Router); private toast = inject(ToastService); ref = inject(ReferenceDataService); private units = inject(UnitsService);
  rows = this.fb.array([] as ReturnType<ReceiptForm['row']>[]); info = new Map<unknown, SourceLine>(); warehouses = signal<Warehouse[]>([]);
  mode = signal<'order' | 'invoice' | 'direct'>('direct'); sourceId = ''; sourceNumber = signal('');
  classification = viewChild(ClassificationFields); purchaseType = signal<PurchaseType>(''); dossierId = signal(''); private query = inject(ActivatedRoute).snapshot.queryParamMap;
  supplier = signal<SupplierDto | null>(null); supplierId = signal(''); supplierInit = signal<{ id: string; name: string } | null>(null); addressId = signal(''); currentAddress = signal<AddressSnapshot | null>(null); private keptAddress: string | undefined; private addressReady = false;
  private selectedWarehouse = signal('');
  receiving = computed(() => this.warehouses().find((w) => w.id === this.selectedWarehouse()) ?? null);
  form = this.fb.nonNullable.group({ warehouseId: ['', Validators.required], receiptDate: [today()], deliveryNoteRef: [''], currency: [''], notes: [''], rows: this.rows });
  private currencyValue = toSignal(this.form.controls.currency.valueChanges, { initialValue: '' });
  currency = computed(() => this.currencyValue() || this.ref.baseCurrency()); foreign = computed(() => this.ref.isForeign(this.currency()));
  loading = signal(true); saving = signal(false); error = signal(''); qtyError = quantityError; private key = crypto.randomUUID();
  search = new FormControl('', { nonNullable: true }); options = signal<CatalogArticle[]>([]);
  subtitle = () => (this.mode() === 'order' ? `Depuis la commande ${this.sourceNumber()}` : this.mode() === 'invoice' ? `Depuis la facture ${this.sourceNumber()}` : 'Réception directe, sans commande ni facture');
  private destroy = inject(DestroyRef);
  private initAddress(snapshot: AddressSnapshot | null) { this.currentAddress.set(snapshot); this.addressId.set(snapshot?.addressId ?? ''); this.keptAddress = snapshot?.addressId ?? ''; this.addressReady = true; }
  row(v: { quantity?: number | null; expected?: number | null; rejected?: number | null; damaged?: number | null; missing?: number | null; reason?: string; serials?: string; price?: number | null } = {}, line?: SourceLine) {
    const g = this.fb.nonNullable.group({ include: [true], quantity: [v.quantity ?? (null as number | null)], expected: [v.expected ?? (null as number | null)], rejected: [v.rejected ?? (null as number | null)], damaged: [v.damaged ?? (null as number | null)], missing: [v.missing ?? (null as number | null)], reason: [v.reason ?? ''], serials: [v.serials ?? ''], price: [v.price ?? (null as number | null)] });
    g.controls.quantity.addValidators(quantityValidator(() => this.units.decimalsOf(line?.unit), { allowZero: true, optional: true, carried: () => (line && v.quantity === line.remaining ? v.quantity : undefined) }));
    if (line) this.info.set(g, line);
    return g;
  }
  pickSupplier(id: string, keep = false) {
    this.supplierId.set(id); this.supplier.set(null); if (!id) return;
    this.api.get<SupplierDto>(`/suppliers/${id}`).subscribe({ next: (s) => { this.supplier.set(s); if (keep) return; this.addressId.set(s.deliveryAddresses.find((a) => a.isDefault && !a.archived)?.id ?? ''); this.addressReady = true; if (this.mode() === 'direct') this.form.controls.currency.setValue(s.currency || this.ref.baseCurrency()); }, error: () => undefined });
  }
  addProduct(p: ReturnType<ReceiptForm['options']>[number]) {
    this.search.setValue('');
    if (p.kind === 'service') { this.toast.error(`« ${p.name} » est un service : aucune réception.`); return; }
    // Valeurs proposées (modifiables) : quantités 1 / 0, prix d'achat de la fiche dans la devise du document ; aucun numéro de série inventé
    const c = this.currency(); const price = purchasePrice(p, c, this.ref.baseCurrency());
    const group = this.row({ quantity: 1, expected: 1, rejected: 0, damaged: 0, missing: 0, price: price.minor ? this.ref.fromMinor(price.minor, this.ref.decimalsOf(c)) : null }, { productId: p.id, designation: p.name, reference: p.reference, unit: p.unitCode ?? null, ordered: null, received: 0, remaining: null, hasSerial: p.hasSerial });
    this.setNotice(group, purchasePriceNotice(price)); this.rows.push(group);
    if (price.state === 'rate') this.api.get<{ unitPriceMinor: number | null }>(`/products/${p.id}/real-purchase-price`).subscribe({ next: (r) => { if (r.unitPriceMinor === null) return; if (group.controls.price.value === null) group.controls.price.setValue(this.ref.fromMinor(r.unitPriceMinor, this.ref.decimalsOf(c))); this.setNotice(group, null); }, error: () => undefined });
  }
  notices = signal(new Map<unknown, string>());
  private setNotice(g: unknown, n: string | null) { const m = new Map(this.notices()); if (n) m.set(g, n); else m.delete(g); this.notices.set(m); }
  ngOnInit() {
    this.ref.load$().subscribe(() => { if (!this.form.controls.currency.value) this.form.controls.currency.setValue(this.ref.baseCurrency()); });
    this.form.controls.warehouseId.valueChanges.pipe(takeUntilDestroyed(this.destroy)).subscribe((v) => this.selectedWarehouse.set(v));
    this.search.valueChanges.pipe(debounceTime(250), switchMap((v) => this.api.get('/products', { ...(v.length && { q: v }), limit: v.length ? 10 : 50, active: 'true' })), takeUntilDestroyed(this.destroy)).subscribe((r) => { if (r) this.options.set(r.items); });
    this.api.get('/warehouses').subscribe((w) => { this.warehouses.set(w.filter((x: { isActive: boolean }) => x.isActive)); const d = w.find((x: { isDefault: boolean }) => x.isDefault); if (d && !this.form.controls.warehouseId.value) this.form.controls.warehouseId.setValue(d.id); else this.selectedWarehouse.set(this.form.controls.warehouseId.value); });
    this.units.load(() => this.rows.controls.forEach((g) => g.controls.quantity.updateValueAndValidity()));
    const id = this.id();
    if (!id) {
      this.dossierId.set(this.query.get('importDossierId') ?? '');
      const supplier = this.query.get('supplierId');
      if (this.invoiceId()) this.fromSource('invoice', this.invoiceId()!); else if (this.orderId()) this.fromSource('order', this.orderId()!);
      else { if (supplier) { this.pickSupplier(supplier); this.api.get(`/suppliers/${supplier}`).subscribe({ next: (s) => this.supplierInit.set({ id: s.id, name: s.name }), error: () => undefined }); } this.loading.set(false); }
      return;
    }
    this.api.get(`/goods-receipts/${id}`).subscribe({ next: (r) => {
      if (!r.editable) { this.router.navigate(['/goods-receipts', id]); return; }
      this.purchaseType.set(r.purchaseType ?? ''); this.dossierId.set(r.importDossierId ?? '');
      this.initAddress(r.supplierAddress); this.form.patchValue({ warehouseId: r.warehouseId, receiptDate: iso(r.receiptDate), deliveryNoteRef: r.deliveryNoteRef ?? '', currency: r.currency ?? '', notes: r.notes ?? '' });
      const values = (l: any) => ({ quantity: l.acceptedQty, expected: l.expectedQty, rejected: l.rejectedQty || null, damaged: l.damagedQty || null, missing: l.missingQty || null, reason: l.reason ?? '', serials: l.serials.join('\n'), price: l.unitPriceMinor ? this.ref.fromMinor(l.unitPriceMinor, this.ref.decimalsOf(r.currency ?? '')) : null });
      if (r.purchaseInvoiceId) this.fromSource('invoice', r.purchaseInvoiceId, r.lines.map((l: any) => ({ key: l.invoiceLineId, v: values(l) })));
      else if (r.purchaseOrderId) this.fromSource('order', r.purchaseOrderId, r.lines.map((l: any) => ({ key: l.orderLineId, v: values(l) })));
      else { this.pickSupplier(r.supplierId, true); this.supplierInit.set({ id: r.supplierId, name: r.supplier?.name }); for (const l of r.lines) this.rows.push(this.row(values(l), { productId: l.productId, designation: l.designation, unit: null, ordered: null, received: 0, remaining: null })); this.loading.set(false); }
    }, error: (e) => { this.toast.error(errorMessage(e)); this.router.navigate(['/goods-receipts']); } });
  }
  private fromSource(kind: 'order' | 'invoice', sourceId: string, current?: { key: string; v: ReturnType<typeof Object> }[]) {
    this.mode.set(kind); this.sourceId = sourceId;
    this.api.get(kind === 'order' ? `/purchase-orders/${sourceId}` : `/purchase-invoices/${sourceId}`).subscribe({ next: (d) => {
      this.sourceNumber.set(d.number ?? d.supplierInvoiceNumber); this.supplierId.set(d.supplierId);
      if (!this.id()) { this.initAddress(d.supplierAddress ?? null); if (!d.supplierAddress) this.addressReady = false; if (d.receivingAddress?.warehouseId) this.form.controls.warehouseId.setValue(d.receivingAddress.warehouseId); if (d.currency) this.form.controls.currency.setValue(d.currency); }
      this.pickSupplier(d.supplierId, true);
      if (!this.id()) { this.purchaseType.set(d.purchaseType ?? ''); this.dossierId.set(d.importDossierId ?? ''); }
      for (const l of d.lines) {
        const remaining = kind === 'order' ? l.remainingQty : l.remainingToReceiveQty;
        const cur = current?.find((c) => c.key === l.id);
        const chosen = !current ? (history.state as { quantities?: Record<string, number> } | null)?.quantities?.[l.id] : undefined; // quantités choisies dans « Réception depuis des commandes »
        if (kind === 'order' && !current && history.state?.quantities && chosen === undefined) continue;
        if (!l.productId || l.stockable === false || (!cur && !(remaining > 0))) continue;
        const source: SourceLine = { ...(kind === 'order' ? { orderLineId: l.id } : { invoiceLineId: l.id }), productId: l.productId, designation: l.designation, reference: l.reference, unit: l.unit, ordered: l.quantity, received: l.receivedQty, remaining };
        this.rows.push(this.row((cur?.v as object) ?? { quantity: chosen ?? remaining, expected: remaining }, source));
      }
      this.loading.set(false);
    }, error: (e) => { this.toast.error(errorMessage(e)); this.router.navigate(['/goods-receipts']); } });
  }
  save() {
    this.error.set(''); if (!this.supplierId()) { this.error.set('Sélectionnez un fournisseur.'); return; }
    if (this.form.controls.warehouseId.invalid) { this.form.markAllAsTouched(); return; }
    if (this.rows.invalid) { this.error.set('Corrigez les quantités reçues (nombre de décimales de l’unité).'); return; }
    const dec = this.ref.decimalsOf(this.currency()); const n = (v: number | null) => Number(v) || 0;
    const lines = this.rows.controls.map((g) => { const v = g.getRawValue(); const s = this.info.get(g)!; const defects = n(v.rejected) + n(v.damaged) + n(v.missing);
      const serials = v.serials.split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
      return { total: v.include ? n(v.quantity) + defects : 0, body: { ...(s.orderLineId && { orderLineId: s.orderLineId }), ...(s.invoiceLineId && { invoiceLineId: s.invoiceLineId }), ...(this.mode() === 'direct' && { productId: s.productId }), quantity: n(v.quantity),
        ...(v.expected !== null && (defects > 0 || g.controls.expected.dirty) && { expectedQty: n(v.expected) }), ...(v.rejected && { rejectedQty: n(v.rejected) }), ...(v.damaged && { damagedQty: n(v.damaged) }), ...(v.missing && { missingQty: n(v.missing) }), ...(v.reason.trim() && { reason: v.reason.trim() }), ...(serials.length && { serials }), ...(this.mode() === 'direct' && v.price && { unitPriceMinor: this.ref.toMinor(v.price, dec) }) } };
    }).filter((l) => l.total > 0).map((l) => l.body);
    if (!lines.length) { this.error.set('Indiquez au moins une quantité (acceptée, refusée, endommagée ou manquante).'); return; }
    const v = this.form.getRawValue(); const id = this.id();
    const body = { ...this.classification()?.body(), ...(this.addressReady && this.addressId() !== this.keptAddress && { supplierAddressId: this.addressId() || null }), ...(this.mode() === 'order' && { purchaseOrderId: this.sourceId }), ...(this.mode() === 'invoice' && { purchaseInvoiceId: this.sourceId }), ...(this.mode() === 'direct' && { supplierId: this.supplierId(), currency: this.currency() }),
      warehouseId: v.warehouseId, receiptDate: v.receiptDate, deliveryNoteRef: v.deliveryNoteRef.trim() || undefined, notes: v.notes.trim() || undefined, lines };
    this.saving.set(true);
    (id ? this.api.put(`/goods-receipts/${id}`, body) : this.api.postOnce('/goods-receipts', body, this.key)).subscribe({ next: (r) => { this.toast.success('Réception enregistrée'); this.router.navigate(['/goods-receipts', r.id]); }, error: (e) => { this.error.set(errorMessage(e)); this.saving.set(false); this.key = crypto.randomUUID(); } });
  }
}

type Source = { receiptId: string; receiptLineId: string; quantity: number };
/** Facture fournisseur : directe, depuis une commande ou depuis des réceptions. L'enregistrer crée la dette, jamais de stock. */
@Component({
  selector: 'app-purchase-invoice-form',
  imports: [PurchaseTotals, ClassificationFields, DecimalInput, ReactiveFormsModule, RouterLink, MatFormFieldModule, MatInputModule, MatSelectModule, MatButtonModule, PageHeader, Skeleton, LinesEditor, PartyPicker, Icon],
  template: `
    <div class="page"><app-page-header [title]="title()" subtitle="La facture crée la dette à son enregistrement définitif ; le stock n’augmente qu’à la réception." />
      @if (!id() && !fixedSupplier()) {<nav class="modes" aria-label="Mode de création"><a mat-stroked-button routerLink="/purchase-invoices/from-receipts"><app-icon name="move_to_inbox" />Depuis des bons de réception</a><span class="mode on" aria-current="page"><app-icon name="receipt" />Facture directe (services, transport, maintenance…)</span></nav>}
      @if (loading()) {<div class="card"><app-skeleton /></div>} @else {
      <form [formGroup]="form" (ngSubmit)="save()">
        @if (error()) {<div class="card err" role="alert">{{ error() }}</div>}
        <div class="card sec"><div class="form-grid">
          <app-party-picker label="Fournisseur" endpoint="/suppliers" [extra]="{ status: 'all' }" [readonly]="fixedSupplier()" [initial]="supplierInit()" (picked)="pickSupplier($event)" />
          <mat-form-field appearance="outline"><mat-label>N° de la facture fournisseur</mat-label><input matInput formControlName="supplierInvoiceNumber" />@if (form.controls.supplierInvoiceNumber.invalid && form.controls.supplierInvoiceNumber.touched) {<mat-error>Requis</mat-error>}</mat-form-field>
          <mat-form-field appearance="outline"><mat-label>Date de facture</mat-label><input matInput type="date" formControlName="invoiceDate" /></mat-form-field>
          <mat-form-field appearance="outline"><mat-label>Échéance</mat-label><input matInput type="date" formControlName="dueDate" /><mat-hint>Vide : délai du fournisseur</mat-hint></mat-form-field>
          <app-classification [supplierId]="supplierId()" [(type)]="purchaseType" [(dossier)]="dossierId" />
          <mat-form-field appearance="outline" class="currency-field"><mat-label>Devise</mat-label><input matInput readonly [value]="currency() || '—'" /><mat-hint>{{ fromSources() ? 'Celle des documents sources' : 'Selon la fiche fournisseur' }}</mat-hint></mat-form-field></div>
          @if (foreign()) {<p class="muted" style="margin:0 0 12px;font-size:13px">Aucun taux à saisir : à la validation, le dernier taux de la page <a routerLink="/imports/rates">Taux de change</a> s’applique ; le taux réel se saisit au paiement.</p>}
          @if (supplier() && !currency()) {<p class="err" role="alert">Aucune devise de paiement sur la fiche de ce fournisseur. <a [routerLink]="['/suppliers', supplierId(), 'edit']">Compléter la fiche</a></p>}
          <mat-form-field appearance="outline" style="width:100%"><mat-label>Conditions de paiement</mat-label><textarea matInput rows="1" maxlength="500" formControlName="paymentTerms"></textarea><mat-hint>Copiées sur la facture ; les échéances se saisissent ci-dessous</mat-hint></mat-form-field></div>
        <div class="card sec"><h3>Lignes</h3><app-lines-editor [array]="lines" [opts]="lineOpts()" />@if (preview.error()) {<p class="err" role="alert">{{ preview.error() }}</p>}</div>
        @if (preview.totals(); as t) {<div class="sum sec"><app-purchase-totals [totals]="t" [currency]="currency()" /></div>}
        <div class="card sec"><h3>Échéances multiples <small class="muted">(facultatif)</small></h3>
          <div formArrayName="schedule">@for (s of schedule.controls; track s; let i = $index) {<div class="row" [formGroupName]="i"><mat-form-field appearance="outline" subscriptSizing="dynamic"><mat-label>Date d’échéance</mat-label><input matInput type="date" formControlName="dueDate" /></mat-form-field>
            <mat-form-field appearance="outline" subscriptSizing="dynamic"><mat-label>% du total</mat-label><input matInput appDecimal formControlName="percent" /></mat-form-field><button mat-icon-button type="button" (click)="schedule.removeAt(i)" aria-label="Retirer l’échéance"><app-icon name="delete" /></button></div>}</div>
          <button mat-stroked-button type="button" (click)="addInstallment()"><app-icon name="add" />Ajouter une échéance</button></div>
        <div class="card sec"><mat-form-field appearance="outline" style="width:100%"><mat-label>Notes</mat-label><textarea matInput rows="2" formControlName="notes"></textarea></mat-form-field></div>
        <div class="toolbar-row"><span class="spacer"></span><a mat-button routerLink="/purchase-invoices">Annuler</a><button mat-flat-button color="primary" [disabled]="saving()">Enregistrer</button></div>
      </form>}</div>`,
  styles: `.sec{margin-bottom:16px}h3{margin:0 0 12px;font-size:16px}.err{color:var(--danger);margin-bottom:16px}.row{display:flex;gap:12px;flex-wrap:wrap;align-items:center;margin-bottom:8px}.modes{display:flex;gap:12px;flex-wrap:wrap;margin-bottom:16px}.mode.on{display:inline-flex;align-items:center;gap:8px;padding:0 16px;min-height:40px;border-radius:999px;background:var(--brand);color:#fff;font-weight:500}.sum{display:flex;justify-content:flex-end}`,
})
export class PurchaseInvoiceForm {
  id = input<string>(); orderId = input<string | undefined>(undefined, { alias: 'orderId' });
  private api = inject(Api); private fb = inject(FormBuilder); private router = inject(Router); private toast = inject(ToastService); ref = inject(ReferenceDataService);
  supplierId = signal(''); supplierInit = signal<{ id: string; name: string } | null>(null); lines: FormArray<LineGroup> = this.fb.array<LineGroup>([]); poId = ''; fixedSupplier = signal(false);
  classification = viewChild(ClassificationFields); purchaseType = signal<PurchaseType>(''); dossierId = signal(''); private query = inject(ActivatedRoute).snapshot.queryParamMap;
  schedule = this.fb.array<ReturnType<PurchaseInvoiceForm['installment']>>([]);
  form = this.fb.nonNullable.group({ supplierInvoiceNumber: ['', Validators.required], invoiceDate: [today()], dueDate: [''], paymentTerms: ['', Validators.maxLength(500)], notes: [''], lines: this.lines, schedule: this.schedule });
  supplier = signal<SupplierDto | null>(null);
  /** Devise : celle de la facture enregistrée ou des documents sources, sinon celle de la fiche ; jamais saisie. */
  private saved = signal<{ supplierId: string; currency: string; sources: boolean } | null>(null);
  currency = computed(() => { const s = this.saved(); return s && s.supplierId === this.supplierId() ? s.currency : this.supplier()?.currency ?? ''; }); foreign = computed(() => this.ref.isForeign(this.currency()));
  fromSources = computed(() => { const s = this.saved(); return !!s && s.sources && s.supplierId === this.supplierId(); });
  preview = new PurchasePreview(this.api, this.ref, this.lines, () => this.currency(), inject(DestroyRef));
  private priced = '';
  private currencyChange = effect(() => { const c = this.currency(); if (!c) return; untracked(() => {
    if (this.priced && this.priced !== c && this.lines.length) { this.lines.controls.forEach((g) => g.controls.unitPrice.setValue(null as unknown as number)); this.toast.error(`La devise devient ${c} : saisissez à nouveau les prix.`); }
    this.priced = c; this.preview.refresh(); }); });
  title = () => (this.id() ? 'Modifier la facture d’achat' : history.state?.draft ? 'Facture depuis des bons de réception' : this.orderId() ? 'Facture depuis la commande' : 'Facture fournisseur directe');
  /** Réceptions couvertes par chaque ligne : la liaison suit la ligne même si on la déplace. */
  private sources = new Map<LineGroup, Source[]>(); private numbers = new Map<string, string>();
  private note = (g: LineGroup) => { const s = this.sources.get(g); return s?.length ? `Réceptions : ${s.map((x) => `${this.numbers.get(x.receiptId) ?? 'REC'} × ${String(x.quantity).replace('.', ',')}`).join(', ')}` : null; };
  lineOpts = computed<LineOpts>(() => ({ price: true, discount: true, vat: true, freeLine: true, amounts: this.preview.amounts, note: this.note, locked: this.currency() ? null : 'Choisissez d’abord un fournisseur : sa devise s’applique aux prix.', priceLabel: `Prix facturé HT${this.currency() ? ` (${this.currency()})` : ''}`, ...(this.foreign() && { currency: this.currency(), priceDecimals: this.ref.decimalsOf(this.currency()) }) }));
  loading = signal(false); saving = signal(false); error = signal(''); private key = crypto.randomUUID();
  installment(s?: { dueDate?: string; percent?: number | null }) { return this.fb.nonNullable.group({ dueDate: [iso(s?.dueDate) || '', Validators.required], percent: [s?.percent ?? (null as number | null), Validators.required] }); }
  addInstallment() { this.schedule.push(this.installment()); }
  pickSupplier(id: string) {
    this.supplierId.set(id); this.supplier.set(null); if (id) this.loadSupplier(id, !this.id());
  }
  private loadSupplier(id: string, terms: boolean) {
    this.api.get<SupplierDto>(`/suppliers/${id}`).subscribe({ next: (s) => { if (this.supplierId() !== id) return; this.supplier.set(s);
      if (terms && !this.form.controls.paymentTerms.dirty && !(this.fromSources() && this.form.controls.paymentTerms.value)) this.form.controls.paymentTerms.setValue(s.paymentTerms ?? ''); }, error: () => undefined });
  }
  ngOnInit() {
    const id = this.id(); const oid = this.orderId(); const state = history.state as { draft?: any; receipts?: { id: string; number: string }[]; supplierName?: string };
    this.ref.load$().subscribe(() => {
      const fill = (d: any, name?: string) => {
        this.supplierId.set(d.supplierId); if (name) this.supplierInit.set({ id: d.supplierId, name }); this.poId = d.purchaseOrderId ?? '';
        if (d.purchaseType) this.purchaseType.set(d.purchaseType); if (d.importDossierId) this.dossierId.set(d.importDossierId);
        const currency = d.currency ?? this.ref.baseCurrency(); this.saved.set({ supplierId: d.supplierId, currency, sources: !!d.purchaseOrderId || d.lines.some((l: any) => l.receipts?.length) }); this.priced = currency;
        if (d.paymentTerms) this.form.controls.paymentTerms.setValue(d.paymentTerms);
        this.loadSupplier(d.supplierId, !this.id() && !d.paymentTerms && !d.purchaseOrderId);
        for (const l of d.lines) {
          const g = lineGroup(this.fb, { productId: l.productId ?? '', reference: l.reference ?? '', designation: l.designation, quantity: l.quantity, unitPrice: l.unitPriceMinor == null ? (null as unknown as number) : this.ref.fromMinor(l.unitPriceMinor, this.ref.decimalsOf(currency)), discountPct: l.discountPct ?? 0, vatCode: l.vatCode ?? l.vat?.code, orderLineId: l.orderLineId ?? '' });
          if (l.receipts?.length) this.sources.set(g, l.receipts);
          this.lines.push(g);
        }
        this.loading.set(false);
      };
      if (id) { this.loading.set(true); this.api.get(`/purchase-invoices/${id}`).subscribe({ next: (i) => {
        if (!i.editable) { this.router.navigate(['/purchase-invoices', id]); return; }
        this.form.patchValue({ supplierInvoiceNumber: i.supplierInvoiceNumber, invoiceDate: iso(i.invoiceDate), dueDate: iso(i.dueDate), notes: i.notes ?? '', paymentTerms: i.paymentTerms ?? '' });
        const total = i.totals.totalTtcMinor; if (i.schedule?.length > 1 && total) for (const s of i.schedule) this.schedule.push(this.installment({ dueDate: s.dueDate, percent: Math.round((s.amountMinor / total) * 10000) / 100 }));
        for (const r of i.lines.flatMap((l: any) => l.receipts)) this.api.get(`/goods-receipts/${r.receiptId}`).subscribe((x) => this.numbers.set(r.receiptId, x.number));
        fill(i, i.supplier?.name); }, error: (e) => { this.toast.error(errorMessage(e)); this.router.navigate(['/purchase-invoices']); } }); }
      else if (state.draft) { this.fixedSupplier.set(true); for (const r of state.receipts ?? []) this.numbers.set(r.id, r.number); fill(state.draft, state.supplierName); }
      else if (oid) { this.loading.set(true); this.fixedSupplier.set(true); this.api.get(`/purchase-invoices/from-order/${oid}`).subscribe({ next: (d) => {
        if (!d.lines.length) { this.toast.error('Rien à facturer : toutes les quantités commandées sont facturées.'); this.router.navigate(['/purchase-orders', oid]); return; }
        this.api.get(`/suppliers/${d.supplierId}`).subscribe((sp) => this.supplierInit.set({ id: sp.id, name: sp.name }));
        for (const r of d.lines.flatMap((l: any) => l.receipts ?? [])) this.api.get(`/goods-receipts/${r.receiptId}`).subscribe((x) => this.numbers.set(r.receiptId, x.number));
        fill(d); }, error: (e) => { this.toast.error(errorMessage(e)); this.router.navigate(['/purchase-orders']); } }); }
      else {
        this.dossierId.set(this.query.get('importDossierId') ?? ''); const supplier = this.query.get('supplierId');
        if (supplier) { this.pickSupplier(supplier); this.api.get(`/suppliers/${supplier}`).subscribe({ next: (s) => this.supplierInit.set({ id: s.id, name: s.name }), error: () => undefined }); }
      }
    });
  }
  save() {
    this.error.set(''); if (!this.supplierId()) { this.error.set('Sélectionnez un fournisseur.'); return; } if (!this.currency()) { this.error.set('Devise inconnue : la fiche du fournisseur doit être consultable et porter une devise de paiement.'); return; } if (this.form.controls.supplierInvoiceNumber.invalid) { this.form.markAllAsTouched(); return; } if (!this.lines.length || this.lines.invalid) { this.error.set('Ajoutez au moins une ligne valide.'); return; }
    if (this.schedule.length && (this.schedule.invalid || Math.abs(this.schedule.controls.reduce((t, g) => t + Number(g.controls.percent.value), 0) - 100) > 0.001)) { this.error.set('Échéances : dates requises et total de 100 %.'); return; }
    const v = this.form.getRawValue(); this.saving.set(true); const dec = this.ref.decimalsOf(this.currency());
    const body = { ...this.classification()?.body(), supplierId: this.supplierId(), ...(this.poId && { purchaseOrderId: this.poId }), supplierInvoiceNumber: v.supplierInvoiceNumber, invoiceDate: v.invoiceDate || undefined, dueDate: v.dueDate || undefined, notes: v.notes || undefined, ...((this.form.controls.paymentTerms.dirty || v.paymentTerms.trim()) && { paymentTerms: v.paymentTerms.trim() }), currency: this.currency(), 
      ...(this.schedule.length && { schedule: this.schedule.getRawValue().map((s) => ({ dueDate: s.dueDate, percent: Number(s.percent) })) }),
      lines: this.lines.controls.map((g) => { const l = g.getRawValue(); let left = Number(l.quantity);
        // Quantité réduite : les réceptions couvertes sont réduites d'autant, dans l'ordre
        const receipts = (this.sources.get(g) ?? []).flatMap((s) => { const q = Math.min(s.quantity, left); left = Math.round((left - q) * 1000) / 1000; return q > 0 ? [{ ...s, quantity: q }] : []; });
        return { ...(l.productId && { productId: l.productId }), ...(l.orderLineId && this.poId && { orderLineId: l.orderLineId }), designation: l.designation, quantity: Number(l.quantity), unitPriceMinor: this.ref.toMinor(Number(l.unitPrice), dec), discountPct: Number(l.discountPct) || 0, ...(l.vatCode && { vatCode: l.vatCode }), ...(receipts.length && { receipts }) }; }) };
    const id = this.id(); (id ? this.api.put(`/purchase-invoices/${id}`, body) : this.api.postOnce('/purchase-invoices', body, this.key)).subscribe({ next: (i) => { this.toast.success('Facture d’achat enregistrée'); this.router.navigate(['/purchase-invoices', i.id]); }, error: (e) => { this.error.set(errorMessage(e)); this.saving.set(false); this.key = crypto.randomUUID(); } });
  }
}
