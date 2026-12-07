import { Component, computed, effect, inject, input, output, signal } from '@angular/core';
import { FormBuilder, FormsModule, ReactiveFormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { Api } from '../../../../core/services/api.service';
import { AuthService } from '../../../../core/authentication/auth.service';
import { errorMessage } from '../../../../core/services/api';
import { ToastService } from '../../../../core/services/toast.service';
import { Icon } from '../../../../shared/components/icon';
import { DecimalInput } from '../../../../shared/directives/decimal-input.directive';
import { AmountPipe, MoneyPipe } from '../../../../shared/pipes/money.pipe';
import { QtyPipe } from '../../../../shared/pipes/quantity.pipe';
import { DossierTariff } from './dossier-customs';
import { COST_BASIS, DOSSIER_STYLES } from './dossier.shared';

interface Field { key: string; label: string; type?: 'date' }
const GENERAL: Field[] = [{ key: 'originCountry', label: 'Pays d’origine' }, { key: 'shippingCountry', label: 'Pays d’expédition' }, { key: 'supplierProformaRef', label: 'Facture proforma fournisseur (référence)' }, { key: 'commercialRef', label: 'Référence commerciale' },
  { key: 'shipmentDate', label: 'Date d’expédition', type: 'date' }, { key: 'arrivalDate', label: 'Date d’arrivée', type: 'date' }, { key: 'warehouseDate', label: 'Réception en entrepôt', type: 'date' }];
const LOGISTICS: Field[] = [{ key: 'carrier', label: 'Transporteur' }, { key: 'insurer', label: 'Assurance (compagnie)' }, { key: 'insurancePolicy', label: 'N° de police d’assurance' }, { key: 'departurePort', label: 'Port de départ' }, { key: 'arrivalPort', label: 'Port d’arrivée' }, { key: 'transit', label: 'Transit' }, { key: 'forwarder', label: 'Transitaire' }, { key: 'localCarrier', label: 'Transport local' }];
const CUSTOMS: Field[] = [{ key: 'declarationNumber', label: 'N° de déclaration douanière' }, { key: 'declarationDate', label: 'Date de la déclaration', type: 'date' }, { key: 'receiptRefs', label: 'Quittances' }, { key: 'tariffNotes', label: 'Classement tarifaire / références douanières' }];

/** Onglets « Informations » et « Logistique et douane » : saisie libre ; le calcul douanier a son propre onglet. */
@Component({
  selector: 'app-dossier-info',
  imports: [ReactiveFormsModule, RouterLink, MatFormFieldModule, MatInputModule, MatButtonModule, Icon, MoneyPipe, DossierTariff],
  template: `
    @if (section() === 'general') {<div class="card sec"><h3>Informations générales</h3><dl class="facts">
      <div><dt>Numéro</dt><dd>{{ file().number }}</dd></div><div><dt>Fournisseur</dt><dd><a [routerLink]="['/suppliers', file().supplierId]">{{ file().supplier?.name }}</a></dd></div><div><dt>Devise</dt><dd>{{ file().currency }}</dd></div>
      <div><dt>Taux indicatif</dt><dd>{{ file().exchangeRate }}</dd></div><div><dt>Référence</dt><dd>{{ file().reference || '—' }}</dd></div></dl></div>}
    <form [formGroup]="form" (ngSubmit)="save()">
      @for (g of groups(); track g.title) {<div class="card sec"><h3>{{ g.title }}</h3><div class="form-grid" [formGroupName]="g.name">@for (f of g.fields; track f.key) {<mat-form-field appearance="outline" subscriptSizing="dynamic"><mat-label>{{ f.label }}</mat-label><input matInput [type]="f.type ?? 'text'" [formControlName]="f.key" /></mat-form-field>}</div></div>}
      @if (editable()) {<div class="head"><span class="spacer"></span><button mat-flat-button color="primary" [disabled]="saving() || form.pristine"><app-icon name="check" />Enregistrer les informations</button></div>}
    </form>
    @if (section() === 'logistics') {<app-dossier-tariff [fileId]="fileId()" [file]="file()" (changed)="changed.emit()" />
      <div class="card sec"><h3>Droits et taxes saisis</h3>
      @if (!duties().length) {<p class="muted">Aucun droit ni taxe : confirmez le « Calcul de dédouanement » ou saisissez les montants réels dans « Frais et coût de revient ».</p>}
      @else {<div class="table-wrap"><table class="t"><thead><tr><th>Nature</th><th>Description</th><th>Traitement</th><th class="r">Montant</th></tr></thead><tbody>@for (c of duties(); track c.id) {<tr><td>{{ c.typeLabel }}</td><td>{{ c.label || c.justification }}</td><td>{{ c.treatmentLabel }}</td><td class="r">{{ c.amountBaseMinor | money }}</td></tr>}</tbody></table></div>}</div>}`,
  styles: `${DOSSIER_STYLES}.facts{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:12px;margin:0}.facts dt{font-size:12px;color:var(--muted)}.facts dd{margin:0;font-weight:500}.form-grid{gap:12px 20px}`,
})
export class DossierInfo {
  section = input.required<'general' | 'logistics'>(); fileId = input.required<string>(); file = input.required<any>(); view = input.required<any>(); changed = output<void>();
  private api = inject(Api); private toast = inject(ToastService); private auth = inject(AuthService); saving = signal(false);
  private fb = inject(FormBuilder).nonNullable;
  private group = (fields: Field[]) => this.fb.group(Object.fromEntries(fields.map((f) => [f.key, ''])) as Record<string, string>);
  form = this.fb.group({ general: this.group(GENERAL), logistics: this.group(LOGISTICS), customsInfo: this.group(CUSTOMS) });
  groups = computed(() => (this.section() === 'general' ? [{ title: 'Origine, références et dates', name: 'general', fields: GENERAL }] : [{ title: 'Logistique', name: 'logistics', fields: LOGISTICS }, { title: 'Douane', name: 'customsInfo', fields: CUSTOMS }]));
  editable = computed(() => this.auth.has('imports:update') && this.file().status !== 'cancelled');
  duties = computed(() => (this.view().fees as any[]).filter((c) => ['customs_duty', 'customs_fees', 'tax', 'vat'].includes(c.type)));
  constructor() {
    effect(() => {
      const f = this.file(); const values = (fields: Field[], source: any) => Object.fromEntries(fields.map((x) => [x.key, x.type === 'date' ? source?.[x.key]?.slice(0, 10) ?? '' : source?.[x.key] ?? '']));
      this.form.reset({ general: values(GENERAL, f), logistics: values(LOGISTICS, f.logistics), customsInfo: values(CUSTOMS, f.customsInfo) });
      if (this.editable()) this.form.enable(); else this.form.disable();
    });
  }
  save() {
    const v = this.form.getRawValue(); const clean = (o: Record<string, string>, fields: Field[]) => Object.fromEntries(fields.map((f) => [f.key, f.type === 'date' ? o[f.key] || null : o[f.key]!.trim()]));
    const body = this.section() === 'general' ? clean(v.general, GENERAL) : { logistics: clean(v.logistics, LOGISTICS), customsInfo: clean(v.customsInfo, CUSTOMS) };
    this.saving.set(true);
    this.api.put(`/imports/${this.fileId()}/info`, body).subscribe({ next: () => { this.saving.set(false); this.toast.success('Informations enregistrées'); this.changed.emit(); }, error: (e) => { this.saving.set(false); this.toast.error(errorMessage(e)); } });
  }
}

/** Onglet « Articles et machines » : coût par ligne reçue (ou attendue), coût par numéro de série, poids et volumes réels. */
@Component({
  selector: 'app-dossier-items',
  imports: [AmountPipe, MoneyPipe, QtyPipe, DecimalInput, FormsModule, RouterLink, MatButtonModule, Icon],
  template: `
    <div class="card sec"><div class="head"><h3>Quantités</h3></div><div class="table-wrap"><table class="t qty"><thead><tr><th>Article</th><th class="r">Attendu</th><th class="r">Reçu</th><th class="r">Écart</th></tr></thead>
      <tbody>@for (q of view().quantities; track q.productId) {<tr><td><a [routerLink]="['/products', q.productId]">{{ q.reference }}</a><small>{{ q.designation }}</small></td><td class="r">{{ q.expected | qty }}</td><td class="r">{{ q.received | qty }}</td><td class="r">@if (q.received !== q.expected) {<span class="chip warn">{{ q.received - q.expected | qty }}</span>} @else {—}</td></tr>}</tbody></table></div></div>
    <div class="card sec"><div class="head"><h3>Coût de revient par article et machine</h3><span class="chip" [class]="'chip ' + basis().chip">{{ basis().label }}</span></div>
      <p class="muted small">{{ basis().help }}</p>
      <div class="table-wrap"><table class="t costs"><thead><tr><th>Article</th><th class="r">Qté</th><th class="r">Prix d’origine</th><th class="r">Achat converti</th><th class="r">Frais directs</th><th class="r">Quote-part</th><th class="r">Droits et taxes</th><th class="r">Coût total</th><th class="r">Coût unitaire</th><th class="r" title="Coût moyen pondéré actuel de l’article, tous stocks confondus">CMP actuel</th></tr></thead>
        <tbody>@for (l of view().lines; track l.key) {<tr><td><strong>{{ l.reference }}</strong><small>{{ l.designation }}@if (l.receiptId) { · <a [routerLink]="['/goods-receipts', l.receiptId]">{{ l.receiptNumber }}</a>} @else { · attendu}</small></td><td class="r">{{ l.quantity | qty }}</td>
          <td class="r">@if (l.originUnitPriceMinor !== null) {{{ l.originUnitPriceMinor | amount: l.originCurrency }}} @else {—}</td><td class="r">{{ l.purchaseMinor | money }}</td><td class="r">{{ l.directMinor | money }}</td><td class="r">{{ l.sharedMinor | money }}</td><td class="r">{{ l.dutiesMinor | money }}</td><td class="r"><strong>{{ l.totalMinor | money }}</strong></td><td class="r">{{ l.unitMinor | money }}</td><td class="r muted">{{ l.cmpMinor === null ? '—' : (l.cmpMinor | money) }}</td></tr>
          @for (s of l.serialCosts; track s.serial) {<tr class="serial"><td colspan="3"><button type="button" class="link" (click)="openMachine(l.productId, s.serial)">Machine {{ s.serial }}</button></td><td class="r">{{ s.purchaseMinor | money }}</td><td class="r" colspan="3">frais {{ s.feesMinor | money }}</td><td class="r">{{ s.totalMinor | money }}</td><td colspan="2"></td></tr>}}</tbody>
        <tfoot><tr><th colspan="3">Total</th><th class="r">{{ view().summary.purchaseMinor | money }}</th><th class="r" colspan="3">frais {{ view().summary.feesMinor | money }}</th><th class="r">{{ view().summary.totalMinor | money }}</th><th colspan="2"></th></tr></tfoot></table></div></div>
    <div class="card sec"><div class="head"><h3>Poids et volumes de l’expédition</h3><span class="spacer"></span>@if (editable()) {<button mat-stroked-button type="button" (click)="save()"><app-icon name="check" />Enregistrer</button>}</div>
      <p class="muted small">Valeurs par unité reprises de la fiche article, modifiables pour ce dossier seulement ; les totaux tiennent compte de la quantité. Servent à la répartition par poids ou volume.</p>
      <div class="table-wrap"><table class="t weights"><thead><tr><th>Article</th><th class="r">Quantité</th><th class="r">Poids net unitaire (kg)</th><th class="r">Poids brut unitaire (kg)</th><th class="r">Volume unitaire (m³)</th><th class="r">Poids net total (kg)</th><th class="r">Poids brut total (kg)</th><th class="r">Volume total (m³)</th></tr></thead>
        <tbody>@for (r of rows(); track r.productId) {<tr><td class="ref">{{ r.reference }}@if (r.net === null || r.gross === null || r.volume === null) {<small title="Absent de la fiche article">À compléter</small>}</td><td class="r">{{ r.quantity | qty }}</td>
          <td class="r"><input appDecimal [(ngModel)]="r.net" [disabled]="!editable()" [attr.aria-label]="'Poids net ' + r.reference" /></td><td class="r"><input appDecimal [(ngModel)]="r.gross" [disabled]="!editable()" [attr.aria-label]="'Poids brut ' + r.reference" /></td><td class="r"><input appDecimal [(ngModel)]="r.volume" [disabled]="!editable()" [attr.aria-label]="'Volume ' + r.reference" /></td>
          <td class="r">{{ total(r.net, r.quantity) }}</td><td class="r">{{ total(r.gross, r.quantity) }}</td><td class="r">{{ total(r.volume, r.quantity) }}</td></tr>}</tbody></table></div></div>`,
  styles: `${DOSSIER_STYLES}.t.qty{min-width:420px}.t.weights{min-width:900px}.t.weights .ref{white-space:nowrap}.t.costs{min-width:1080px}.serial td{background:var(--surface-2);font-size:13px}tfoot th{text-align:left;padding:10px 12px}tfoot th.r{text-align:right}.weights input{width:110px;font:inherit;border:1px solid var(--border-strong);border-radius:6px;padding:6px;text-align:right}`,
})
export class DossierItems {
  fileId = input.required<string>(); file = input.required<any>(); view = input.required<any>(); changed = output<void>();
  private api = inject(Api); private toast = inject(ToastService); private auth = inject(AuthService); private router = inject(Router);
  basis = computed(() => COST_BASIS[this.view().basis]!);
  editable = computed(() => this.auth.has('imports:update') && !['finalized', 'cancelled'].includes(this.file().status));
  rows = signal<{ productId: string; reference: string; quantity: number; net: number | null; gross: number | null; volume: number | null }[]>([]);
  constructor() {
    effect(() => { this.rows.set((this.view().shipment as any[]).map((r) => ({ productId: r.productId, reference: r.reference, quantity: r.quantity, net: r.unitNetWeightKg, gross: r.unitGrossWeightKg, volume: r.unitVolumeM3 }))); });
  }
  total(unit: number | null, quantity: number) { return unit && unit > 0 ? (Math.round(unit * quantity * 1e6) / 1e6).toLocaleString('fr-FR', { maximumFractionDigits: 6 }) : '—'; }
  openMachine(productId: string, serial: string) {
    this.api.get<{ items: { id: string; productId: string }[] }>('/machines/by-serial', { serial }).subscribe({ next: (r) => { const m = r.items.find((x) => x.productId === productId); if (m) void this.router.navigate(['/machines', m.id]); else this.toast.error('Fiche introuvable : la réception n’est pas encore validée.'); }, error: (e) => this.toast.error(errorMessage(e)) });
  }
  save() {
    const n = (v: number | null) => (v && v > 0 ? v : null);
    const items = this.rows().filter((r) => n(r.net) || n(r.gross) || n(r.volume)).map((r) => ({ productId: r.productId, unitNetWeightKg: n(r.net), unitGrossWeightKg: n(r.gross), unitVolumeM3: n(r.volume) }));
    this.api.put(`/imports/${this.fileId()}/shipment`, { items }).subscribe({ next: () => { this.toast.success('Poids et volumes enregistrés'); this.changed.emit(); }, error: (e) => this.toast.error(errorMessage(e)) });
  }
}
