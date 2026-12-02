import { DatePipe } from '@angular/common';
import { Component, DestroyRef, effect, inject, input, signal, untracked } from '@angular/core';
import { FormBuilder, ReactiveFormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { Api } from '../../core/services/api.service';
import { AuthService } from '../../core/authentication/auth.service';
import { errorMessage } from '../../core/services/api';
import { DownloadService } from '../../core/services/download.service';
import { ReferenceDataService } from '../../core/services/reference-data.service';
import { ToastService } from '../../core/services/toast.service';
import { confirm } from '../../shared/components/confirm-dialog';
import { EmptyState } from '../../shared/components/empty-state';
import { Icon } from '../../shared/components/icon';
import { PageHeader } from '../../shared/components/page-header';
import { Skeleton } from '../../shared/components/skeleton';
import { AmountPipe, MoneyPipe, RatePipe } from '../../shared/pipes/money.pipe';

const TABS = [{ key: 'summary', label: 'Résumé', icon: 'summarize' }, { key: 'identity', label: 'Identification', icon: 'badge' }, { key: 'purchase', label: 'Achat et importation', icon: 'flight_land' }, { key: 'cost', label: 'Coût de revient', icon: 'calculate' },
  { key: 'stock', label: 'Stock et localisation', icon: 'inventory' }, { key: 'warranty', label: 'Garantie', icon: 'verified' }, { key: 'documents', label: 'Documents et photos', icon: 'photo_library' }, { key: 'activities', label: 'Activités', icon: 'history' }];
const CONDITIONS: [string, string][] = [['new', 'Neuve'], ['good', 'Bon état'], ['used', 'Occasion'], ['refurbished', 'Reconditionnée'], ['damaged', 'Endommagée'], ['in_repair', 'En réparation']];
const DOC_TYPES: Record<string, string> = { photo: 'Photo', datasheet: 'Fiche technique', manual: 'Manuel', certificate: 'Certificat', warranty: 'Garantie', invoice: 'Facture', other: 'Autre' };
const REASONS: Record<string, string> = { receipt: 'Réception', import: 'Importation', delivery: 'Livraison au client', delivery_cancel: 'Annulation de livraison', transfer_out: 'Transfert (sortie)', transfer_in: 'Transfert (entrée)', inventory_in: 'Inventaire (+)', inventory_out: 'Inventaire (−)', manual_in: 'Entrée manuelle', manual_out: 'Sortie manuelle', customer_return: 'Retour client' };
const COST_REASONS: Record<string, string> = { receipt: 'Réception', invoice: 'Facture rapprochée', import_final: 'Finalisation du dossier', import_adjustment: 'Régularisation du dossier', migration: 'Reprise des données' };
const SOURCE_PATHS: Record<string, string> = { goodsReceipt: '/goods-receipts', importFile: '/imports', deliveryNote: '/delivery-notes' };
const ACTIONS: Record<string, string> = { update: 'Fiche modifiée', 'upload-document': 'Document ajouté', 'remove-document': 'Document supprimé' };

/** Fiche d'une machine (une unité identifiée par son numéro de série), distincte de la fiche Article. */
@Component({
  selector: 'app-machine-detail',
  imports: [AmountPipe, MoneyPipe, RatePipe, DatePipe, ReactiveFormsModule, RouterLink, MatButtonModule, MatFormFieldModule, MatInputModule, MatSelectModule, Icon, PageHeader, Skeleton, EmptyState],
  template: `
    <div class="page">@if (!m()) {<div class="card"><app-skeleton /></div>} @else {
      <app-page-header [title]="'Machine ' + m().serialNumber" [subtitle]="m().reference + ' — ' + m().productName"><a mat-stroked-button routerLink="/machines"><app-icon name="arrow_back" />Machines</a><a mat-stroked-button [routerLink]="['/products', m().productId]"><app-icon name="inventory_2" />Fiche article</a></app-page-header>
      <p class="status"><span class="chip" [class.ok]="m().status === 'available'" [class.off]="m().status !== 'available'">{{ m().statusLabel }}</span>@if (m().conditionLabel) {<span class="chip info">{{ m().conditionLabel }}</span>}@if (m().cost) {<span class="chip" [class.accent]="m().cost.status !== 'final'" [class.solid]="m().cost.status === 'final'">Coût {{ m().cost.status === 'final' ? 'définitif' : 'provisoire' }}</span>}</p>
      <nav class="tabs" role="tablist" aria-label="Sections de la fiche machine">@for (t of tabs; track t.key) {<button type="button" role="tab" class="tab" [class.on]="tab() === t.key" [attr.aria-selected]="tab() === t.key" (click)="go(t.key)"><app-icon [name]="t.icon" />{{ t.label }}</button>}</nav>
      @switch (tab()) {
        @case ('identity') {<form class="card" [formGroup]="identity" (ngSubmit)="saveIdentity()"><h3>Identification de l’unité</h3><div class="form-grid">
          <mat-form-field appearance="outline"><mat-label>Numéro de série</mat-label><input matInput [value]="m().serialNumber" readonly /></mat-form-field>
          <mat-form-field appearance="outline"><mat-label>Marque</mat-label><input matInput formControlName="brand" maxlength="80" /></mat-form-field><mat-form-field appearance="outline"><mat-label>Modèle</mat-label><input matInput formControlName="model" maxlength="80" /></mat-form-field>
          <mat-form-field appearance="outline"><mat-label>État de la machine</mat-label><mat-select formControlName="condition"><mat-option value="">Non précisé</mat-option>@for (c of conditions; track c[0]) {<mat-option [value]="c[0]">{{ c[1] }}</mat-option>}</mat-select></mat-form-field></div>
          <mat-form-field appearance="outline" class="full"><mat-label>Notes</mat-label><textarea matInput rows="2" formControlName="note" maxlength="1000"></textarea></mat-form-field>
          <p class="muted small">Marque et modèle propres à cette unité : la fiche Article n’est pas modifiée.</p>
          @if (canEdit) {<div class="actions"><button mat-flat-button color="primary" [disabled]="identity.pristine">Enregistrer</button></div>}</form>}
        @case ('purchase') {<div class="card"><h3>Achat et importation</h3><dl class="facts">
          <div><dt>Fournisseur</dt><dd>@if (m().supplier) {<a [routerLink]="['/suppliers', m().supplier.id]">{{ m().supplier.name }}</a>} @else {—}</dd></div>
          <div><dt>Dossier d’importation</dt><dd>@if (m().importFile) {<a [routerLink]="['/imports', m().importFile.id]">{{ m().importFile.number }}</a>} @else {—}</dd></div>
          <div><dt>Facture d’achat</dt><dd>@if (m().purchaseInvoice) {<a [routerLink]="['/purchase-invoices', m().purchaseInvoice.id]">{{ m().purchaseInvoice.number }}</a><small>{{ m().purchaseInvoice.supplierInvoiceNumber }}</small>} @else {—}</dd></div>
          <div><dt>Date d’achat</dt><dd>{{ m().purchaseDate ? (m().purchaseDate | date: 'dd/MM/yyyy' : 'UTC') : '—' }}</dd></div>
          <div><dt>Bon de réception</dt><dd>@if (m().receipt) {<a [routerLink]="['/goods-receipts', m().receipt.id]">{{ m().receipt.number }}</a>} @else {—}</dd></div>
          <div><dt>Date de réception</dt><dd>{{ m().receivedAt ? (m().receivedAt | date: 'dd/MM/yyyy' : 'UTC') : '—' }}</dd></div>
          <div><dt>Prix d’origine</dt><dd>@if (m().origin && m().origin.unitPriceMinor !== null) {{{ m().origin.unitPriceMinor | amount: m().origin.currency }}@if (m().origin.rate && m().origin.rate !== 1) {<small>taux {{ m().origin.rate | rate }}</small>}} @else {—}</dd></div></dl>
          @if (!m().receipt) {<p class="muted small">Aucune réception enregistrée pour ce numéro : origine inconnue (saisie manuelle ou stock antérieur).</p>}</div>}
        @case ('cost') {
          @if (!canSeeCost) {<div class="card"><p class="muted">Le coût de revient nécessite la permission « Coût de revient — consulter ».</p></div>} @else {
          <div class="kpis"><div class="card k"><span class="muted">Valeur d’achat</span><strong>{{ m().cost ? (m().cost.purchaseMinor | money) : '—' }}</strong></div><div class="card k"><span class="muted">Frais incorporés</span><strong>{{ m().cost ? (m().cost.feesMinor | money) : '—' }}</strong></div><div class="card k main"><span class="muted">Coût de revient individuel</span><strong>{{ m().cost ? (m().cost.totalMinor | money) : 'Inconnu' }}</strong></div></div>
          <p class="muted small">Coût de cette unité, distinct du coût moyen (CMP) de l’article. Il est conservé après la vente.</p>
          <div class="card sec"><h3>Historique du coût</h3>@if (!m().costHistory?.length) {<p class="muted">Aucun coût enregistré.</p>} @else {<div class="table-wrap"><table class="t"><thead><tr><th>Date</th><th>Origine</th><th class="r">Achat</th><th class="r">Frais</th><th class="r">Coût</th><th>Caractère</th><th>Par</th></tr></thead>
            <tbody>@for (h of m().costHistory; track $index) {<tr><td>{{ h.at | date: 'dd/MM/yyyy HH:mm' }}</td><td>{{ costReason(h.reason) }}@if (h.source && paths[h.source.type]) {<small><a [routerLink]="[paths[h.source.type], h.source.id]">{{ h.source.number }}</a></small>}</td><td class="r">{{ h.purchaseMinor | money }}</td><td class="r">{{ h.feesMinor | money }}</td><td class="r"><strong>{{ h.totalMinor | money }}</strong></td><td>{{ h.status === 'final' ? 'Définitif' : 'Provisoire' }}</td><td>{{ h.user ?? '—' }}</td></tr>}</tbody></table></div>}</div>}}
        @case ('stock') {<div class="card sec"><h3>Localisation actuelle</h3><p>@if (m().warehouse) {Magasin <strong>{{ m().warehouse.code }}</strong> — {{ m().warehouse.name }}} @else {{{ m().statusLabel }} : la machine n’est dans aucun magasin.}</p></div>
          <div class="card sec"><h3>Mouvements de stock et transferts</h3>@if (!m().movements.length) {<p class="muted">Aucun mouvement.</p>} @else {<div class="table-wrap"><table class="t moves"><thead><tr><th>Date</th><th>Mouvement</th><th>Magasin</th><th>Document</th></tr></thead><tbody>@for (v of m().movements; track v.id) {<tr><td>{{ v.at | date: 'dd/MM/yyyy HH:mm' }}</td><td>{{ reason(v.reason) }}</td><td>{{ v.warehouse }}</td><td>@if (v.source && paths[v.source.type]) {<a [routerLink]="[paths[v.source.type], v.source.id]">{{ v.source.number }}</a>} @else {{{ v.source?.number ?? '—' }}}</td></tr>}</tbody></table></div>}</div>}
        @case ('warranty') {<form class="card" [formGroup]="warranty" (ngSubmit)="saveWarranty()"><h3>Garantie</h3><div class="form-grid">
          <mat-form-field appearance="outline"><mat-label>Début de garantie</mat-label><input matInput type="date" formControlName="startDate" /></mat-form-field><mat-form-field appearance="outline"><mat-label>Fin de garantie</mat-label><input matInput type="date" formControlName="endDate" /></mat-form-field>
          <mat-form-field appearance="outline"><mat-label>Durée (mois)</mat-label><input matInput type="number" min="0" max="600" formControlName="months" /></mat-form-field><mat-form-field appearance="outline"><mat-label>Garant</mat-label><input matInput formControlName="provider" maxlength="120" /></mat-form-field></div>
          <mat-form-field appearance="outline" class="full"><mat-label>Conditions</mat-label><textarea matInput rows="2" formControlName="terms" maxlength="1000"></textarea></mat-form-field>
          @if (canEdit) {<div class="actions"><button mat-flat-button color="primary" [disabled]="warranty.pristine || warranty.invalid">Enregistrer</button></div>}</form>}
        @case ('documents') {<div class="card"><div class="head"><h3>Documents techniques et photos</h3><span class="spacer"></span>
            @if (canEdit) {<mat-form-field appearance="outline" subscriptSizing="dynamic" class="type"><mat-label>Type du fichier</mat-label><mat-select [value]="docType()" (selectionChange)="docType.set($event.value)">@for (t of docTypes; track t[0]) {<mat-option [value]="t[0]">{{ t[1] }}</mat-option>}</mat-select></mat-form-field>
              <input #file type="file" hidden [accept]="docType() === 'photo' ? 'image/png,image/jpeg,image/webp' : '.pdf,.png,.jpg,.jpeg,.webp,.docx,.xlsx'" (change)="upload(file)" /><button mat-flat-button color="primary" type="button" (click)="file.click()"><app-icon name="upload_file" />Ajouter un fichier</button>}</div>
          @if (!m().documents.length) {<app-empty-state icon="photo_library" message="Aucun document ni photo." />}
          @else {@if (photos().length) {<div class="photos">@for (p of photos(); track p.id) {<figure><img [src]="p.url" [alt]="p.name" /><figcaption>{{ p.name }}</figcaption></figure>}</div>}
            <div class="table-wrap"><table class="t"><thead><tr><th>Nom</th><th>Type</th><th>Ajouté le</th><th>Auteur</th><th></th></tr></thead><tbody>@for (d of m().documents; track d.id) {<tr><td>{{ d.name }}<small>{{ d.description }}</small></td><td>{{ docLabel(d.type) }}</td><td>{{ d.addedAt | date: 'dd/MM/yyyy' }}</td><td>{{ d.author ?? '—' }}</td>
              <td class="r"><button mat-icon-button type="button" (click)="download(d)" [attr.aria-label]="'Télécharger ' + d.name"><app-icon name="download" /></button>@if (canEdit) {<button mat-icon-button type="button" (click)="removeDoc(d)" [attr.aria-label]="'Supprimer ' + d.name"><app-icon name="delete" /></button>}</td></tr>}</tbody></table></div>}</div>}
        @case ('activities') {<div class="card"><h3>Activités</h3>@if (!m().activities.length) {<p class="muted">Aucune modification manuelle. Les opérations de stock figurent dans « Stock et localisation ».</p>} @else {<ul class="log">@for (a of m().activities; track $index) {<li><span>{{ a.at | date: 'dd/MM/yyyy HH:mm' }}</span><strong>{{ action(a.action) }}</strong><span class="muted">{{ a.user }}</span></li>}</ul>}</div>}
        @default {
          <div class="kpis">
            <div class="card k"><span class="muted">Localisation</span><strong>{{ m().warehouse?.code ?? m().statusLabel }}</strong></div>
            <div class="card k"><span class="muted">Fournisseur</span><strong class="name">{{ m().supplier?.name ?? '—' }}</strong></div>
            <div class="card k"><span class="muted">Dossier d’importation</span><strong class="name">@if (m().importFile) {<a [routerLink]="['/imports', m().importFile.id]">{{ m().importFile.number }}</a>} @else {—}</strong></div>
            @if (canSeeCost) {<div class="card k main"><span class="muted">Coût de revient individuel</span><strong>{{ m().cost ? (m().cost.totalMinor | money) : 'Inconnu' }}</strong>@if (m().cost) {<span class="muted">{{ m().cost.status === 'final' ? 'Définitif' : 'Provisoire' }}</span>}</div>}
          </div>
          @if (m().margin; as g) {<div class="card sec margin"><div class="head"><h3>Marge brute</h3>@if (g.sale) {<span class="chip" [class.accent]="g.provisional" [class.solid]="!g.provisional">{{ g.provisional ? 'Marge provisoire' : 'Marge définitive' }}</span>} @else {<span class="chip off">{{ g.stateLabel }}</span>}</div>
            @if (g.sale) {<dl class="facts"><div><dt>Prix de vente HT</dt><dd>{{ g.sale.grossMinor | money }}</dd></div><div><dt>Remises</dt><dd>{{ g.sale.discountMinor | money }}</dd></div>@if (g.sale.creditedMinor) {<div><dt>Avoirs</dt><dd>{{ g.sale.creditedMinor | money }}</dd></div>}<div><dt>Prix de vente net HT</dt><dd>{{ g.sale.netMinor | money }}</dd></div>
              <div><dt>Coût de revient</dt><dd>{{ m().cost ? (m().cost.totalMinor | money) : '—' }}</dd></div><div class="main"><dt>Marge brute</dt><dd [class.neg]="g.marginMinor < 0">{{ g.marginMinor === null ? g.stateLabel : (g.marginMinor | money) }}</dd></div><div><dt>Taux de marge sur coût</dt><dd>{{ pct(g.rateOnCostPct) }}</dd></div><div><dt>Taux sur prix de vente</dt><dd>{{ pct(g.rateOnPricePct) }}</dd></div>
              <div><dt>Facture de vente</dt><dd><a [routerLink]="['/invoices', g.sale.invoiceId]">{{ g.sale.invoiceNumber }}</a></dd></div>@if (g.sale.customerName) {<div><dt>Client</dt><dd><a [routerLink]="['/customers', g.sale.customerId]">{{ g.sale.customerName }}</a></dd></div>}</dl>}
            @else {<p class="muted">Aucune vente facturée à ce jour.</p>}</div>}
          <div class="card sec"><h3>Traçabilité</h3><ol class="trace">
            @if (m().supplier) {<li><span>Fournisseur</span>{{ m().supplier.name }}</li>}
            @if (m().purchaseInvoice) {<li><span>Facture d’achat</span><a [routerLink]="['/purchase-invoices', m().purchaseInvoice.id]">{{ m().purchaseInvoice.number }}</a></li>}
            @if (m().importFile) {<li><span>Dossier d’importation</span><a [routerLink]="['/imports', m().importFile.id]">{{ m().importFile.number }}</a></li>}
            @if (m().receipt) {<li><span>Réception</span><a [routerLink]="['/goods-receipts', m().receipt.id]">{{ m().receipt.number }}</a></li>}
            @for (n of m().deliveries; track n.id) {<li><span>Bon de livraison</span><a [routerLink]="['/delivery-notes', n.id]">{{ n.number }}</a>@if (n.customer) { — {{ n.customer }}}@if (n.status !== 'validated') { ({{ n.status === 'draft' ? 'brouillon' : 'annulé' }})}</li>}
            @for (i of m().invoices; track i.id) {<li><span>{{ i.type === 'credit_note' ? 'Avoir' : 'Facture de vente' }}</span><a [routerLink]="['/invoices', i.id]">{{ i.number ?? 'Brouillon' }}</a>@if (i.customer) { — {{ i.customer }}}</li>}
            @for (r of m().returns; track $index) {<li><span>Retour</span><a [routerLink]="['/delivery-notes', r.noteId]">{{ r.noteNumber }}</a> le {{ r.date | date: 'dd/MM/yyyy' }} — {{ r.reason }}</li>}
            @if (m().warranty?.endDate) {<li><span>Garantie</span>jusqu’au {{ m().warranty.endDate | date: 'dd/MM/yyyy' : 'UTC' }}</li>}
          </ol></div>
        }
      }
    }</div>`,
  styles: `h3{margin:0 0 12px;font-size:16px}.status{display:flex;gap:8px;flex-wrap:wrap}.sec{margin-bottom:16px}.small{font-size:12px}.neg{color:var(--danger)}.full{width:100%}.actions{display:flex;justify-content:flex-end}
    .tabs{display:flex;gap:4px;overflow-x:auto;border-bottom:1px solid var(--border);margin-bottom:16px}.tab{display:flex;align-items:center;gap:6px;border:0;background:none;padding:10px 14px;font:inherit;font-size:13px;font-weight:500;color:var(--text-2);border-bottom:3px solid transparent;cursor:pointer;white-space:nowrap}.tab.on{color:var(--brand);border-bottom-color:var(--accent)}.tab:focus-visible{outline:none;box-shadow:var(--ring)}
    .kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:12px;margin-bottom:16px}.k{display:flex;flex-direction:column;gap:6px}.k strong{font-size:20px;font-variant-numeric:tabular-nums}.k strong.name{font-size:16px}.k.main{border-color:var(--brand);box-shadow:0 0 0 1px var(--brand) inset}
    .facts{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:12px;margin:0}.facts dt{font-size:12px;color:var(--muted)}.facts dd{margin:0;font-weight:500;font-variant-numeric:tabular-nums}.facts .main dd{font-size:20px;color:var(--brand)}.facts .main dd.neg{color:var(--danger)}dd small,td small{display:block;color:var(--muted);font-weight:400}
    .head{display:flex;gap:12px;align-items:center;flex-wrap:wrap;margin-bottom:12px}.head h3{margin:0}.head .spacer{flex:1}.type{width:200px}.photos{display:flex;gap:12px;flex-wrap:wrap;margin-bottom:12px}figure{margin:0;width:180px}figure img{width:180px;height:130px;object-fit:cover;border-radius:var(--r-md);border:1px solid var(--border)}figcaption{font-size:12px;color:var(--muted);overflow-wrap:anywhere}
    .trace,.log{list-style:none;margin:0;padding:0}.trace li,.log li{display:flex;gap:14px;flex-wrap:wrap;padding:8px 0;border-bottom:1px solid var(--border)}.trace li span{width:170px;color:var(--muted);font-size:13px}.t.moves{min-width:520px}.margin{border-left:3px solid var(--accent)}@media (max-width:600px){.kpis{grid-template-columns:1fr 1fr;gap:8px}.k strong{font-size:16px}}`,
})
export class MachineDetail {
  id = input.required<string>(); m = signal<any>(null);
  private api = inject(Api); private toast = inject(ToastService); private router = inject(Router); private route = inject(ActivatedRoute); private dialog = inject(MatDialog); private dl = inject(DownloadService); private ref = inject(ReferenceDataService); private destroy = inject(DestroyRef); private auth = inject(AuthService);
  tabs = TABS; conditions = CONDITIONS; docTypes = Object.entries(DOC_TYPES); paths = SOURCE_PATHS; tab = signal(this.route.snapshot.queryParamMap.get('tab') ?? 'summary'); docType = signal('photo'); photos = signal<{ id: string; name: string; url: string }[]>([]);
  canEdit = this.auth.has('inventory:update'); canSeeCost = this.auth.has('costCalculation:view');
  private fb = inject(FormBuilder).nonNullable;
  identity = this.fb.group({ brand: [''], model: [''], condition: [''], note: [''] });
  warranty = this.fb.group({ startDate: [''], endDate: [''], months: [null as number | null], provider: [''], terms: [''] });
  reason = (r: string) => REASONS[r] ?? r; costReason = (r: string) => COST_REASONS[r] ?? r; docLabel = (t: string) => DOC_TYPES[t] ?? t; action = (a: string) => ACTIONS[a] ?? a;
  pct = (n: number | null) => (n === null || n === undefined ? '—' : `${String(n).replace('.', ',')} %`);
  constructor() {
    this.ref.load$().subscribe(); this.destroy.onDestroy(() => this.revoke());
    effect(() => { const id = this.id(); untracked(() => { this.m.set(null); this.api.get(`/machines/${id}`).subscribe({ next: (m) => this.apply(m), error: (e) => { this.toast.error(errorMessage(e)); void this.router.navigate(['/machines']); } }); }); });
  }
  private revoke() { for (const p of this.photos()) URL.revokeObjectURL(p.url); this.photos.set([]); }
  private apply(m: any) {
    this.m.set(m); this.identity.reset({ brand: m.brand ?? '', model: m.model ?? '', condition: m.condition ?? '', note: m.note ?? '' });
    const w = m.warranty ?? {}; this.warranty.reset({ startDate: w.startDate?.slice(0, 10) ?? '', endDate: w.endDate?.slice(0, 10) ?? '', months: w.months ?? null, provider: w.provider ?? '', terms: w.terms ?? '' });
    if (!this.canEdit) { this.identity.disable(); this.warranty.disable(); }
    this.revoke();
    for (const d of (m.documents as any[]).filter((x) => x.type === 'photo').slice(0, 12)) this.dl.blobUrl(`/machines/${m.id}/documents/${d.id}`).subscribe({ next: (url) => this.photos.update((l) => [...l, { id: d.id, name: d.name, url }]), error: () => undefined });
  }
  go(tab: string) { this.tab.set(tab); void this.router.navigate([], { relativeTo: this.route, queryParams: { tab }, replaceUrl: true }); }
  private patch(body: object) { this.api.patch(`/machines/${this.id()}`, body).subscribe({ next: (m) => { this.apply(m); this.toast.success('Fiche enregistrée'); }, error: (e) => this.toast.error(errorMessage(e)) }); }
  saveIdentity() { const v = this.identity.getRawValue(); this.patch({ brand: v.brand.trim() || null, model: v.model.trim() || null, condition: v.condition || null, note: v.note.trim() || null }); }
  saveWarranty() { const v = this.warranty.getRawValue(); const empty = !v.startDate && !v.endDate && v.months === null && !v.provider && !v.terms;
    this.patch({ warranty: empty ? null : { startDate: v.startDate || null, endDate: v.endDate || null, months: v.months === null ? null : Number(v.months), provider: v.provider.trim() || null, terms: v.terms.trim() || null } }); }
  upload(input: HTMLInputElement) {
    const file = input.files?.[0]; if (!file) return; const form = new FormData(); form.append('type', this.docType()); form.append('file', file);
    this.api.post(`/machines/${this.id()}/documents`, form).subscribe({ next: (m) => { this.apply(m); this.toast.success('Fichier ajouté'); input.value = ''; }, error: (e) => { this.toast.error(errorMessage(e)); input.value = ''; } });
  }
  download(d: { id: string; name: string }) { this.dl.save(`/machines/${this.id()}/documents/${d.id}`, {}, d.name).subscribe({ error: (e) => this.toast.error(errorMessage(e)) }); }
  removeDoc(d: { id: string; name: string }) { confirm(this.dialog, { title: 'Supprimer le fichier', message: `Supprimer « ${d.name} » ?`, confirmLabel: 'Supprimer', danger: true }).subscribe((ok) => ok && this.api.delete<unknown>(`/machines/${this.id()}/documents/${d.id}`).subscribe({ next: (m) => { this.apply(m); this.toast.success('Fichier supprimé'); }, error: (e) => this.toast.error(errorMessage(e)) })); }
}
