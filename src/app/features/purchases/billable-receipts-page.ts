import { DatePipe } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { Api } from '../../core/services/api.service';
import { errorMessage } from '../../core/services/api';
import { ReferenceDataService } from '../../core/services/reference-data.service';
import { ToastService } from '../../core/services/toast.service';
import { EmptyState } from '../../shared/components/empty-state';
import { Icon } from '../../shared/components/icon';
import { PageHeader } from '../../shared/components/page-header';
import { Skeleton } from '../../shared/components/skeleton';
import { AmountPipe } from '../../shared/pipes/money.pipe';
import { QtyPipe } from '../../shared/pipes/quantity.pipe';
import { PartyPicker } from '../logistics/lines-editor';
import { PURCHASE_STYLES } from './purchase.labels';

interface Billable { receiptId: string; receiptLineId: string; receiptNumber: string; receiptDate: string; supplierId: string; supplierName: string; reference: string | null; designation: string; receivedQty: number; invoicedQty: number; availableQty: number; currency: string | null; unitPriceMinor: number | null; orderNumber: string | null }
const key = (l: Billable) => `${l.receiptId}:${l.receiptLineId}`;

/** Facturation groupée : choix de lignes de plusieurs réceptions d'un même fournisseur, en tout ou partie. */
@Component({
  selector: 'app-billable-receipts-page',
  imports: [AmountPipe, QtyPipe, DatePipe, RouterLink, MatButtonModule, Icon, PageHeader, EmptyState, Skeleton, PartyPicker],
  template: `<div class="page"><app-page-header title="Facturer des réceptions" subtitle="Une facture peut couvrir plusieurs réceptions d’un même fournisseur, en totalité ou en partie ; le stock ne change pas">
      <a mat-stroked-button routerLink="/goods-receipts"><app-icon name="arrow_back" />Réceptions</a></app-page-header>
    <div class="card sec"><div class="form-grid"><app-party-picker label="Filtrer par fournisseur" [extra]="{ status: 'all' }" (picked)="supplierId.set($event); load()" /></div></div>
    @if (error()) {<div class="card err" role="alert">{{ error() }}</div>}
    <div class="card">
      @if (loading()) {<app-skeleton />}
      @else if (!lines().length) {<app-empty-state icon="move_to_inbox" message="Aucune quantité reçue n’attend de facture." />}
      @else {<div class="table-wrap"><table class="lines"><thead><tr><th><span class="sr">Choisir</span></th><th>Réception</th><th>Fournisseur</th><th>Article</th><th class="r">Reçu</th><th class="r">Déjà facturé</th><th class="r">Disponible</th><th class="r">Prix connu</th><th class="r">À facturer</th></tr></thead>
        <tbody>@for (l of lines(); track keyOf(l)) {<tr [class.off]="locked(l)">
          <td><input type="checkbox" [checked]="picked().has(keyOf(l))" [disabled]="locked(l)" (change)="toggle(l, $any($event.target).checked)" [attr.aria-label]="'Choisir ' + l.receiptNumber + ' — ' + l.designation" /></td>
          <td class="nw"><a [routerLink]="['/goods-receipts', l.receiptId]">{{ l.receiptNumber }}</a><small class="muted">{{ l.receiptDate | date: 'dd/MM/yyyy' : 'UTC' }}@if (l.orderNumber) { · {{ l.orderNumber }}}</small></td>
          <td>{{ l.supplierName }}</td><td>{{ l.designation }}<small class="muted">{{ l.reference }}</small></td>
          <td class="r">{{ l.receivedQty | qty }}</td><td class="r">{{ l.invoicedQty | qty }}</td><td class="r"><strong>{{ l.availableQty | qty }}</strong></td><td class="r nw">{{ l.unitPriceMinor === null ? '—' : (l.unitPriceMinor | amount: l.currency) }}<small class="muted">{{ l.currency }}</small></td>
          <td class="r"><input class="q" type="text" inputmode="decimal" [disabled]="!picked().has(keyOf(l))" [value]="shown(l)" (input)="setQty(l, $any($event.target).value)" [attr.aria-label]="'Quantité à facturer de ' + l.receiptNumber" /></td></tr>}</tbody></table></div>
        <div class="foot"><span class="muted" role="status">{{ picked().size }} ligne(s) choisie(s)@if (picked().size) { — {{ supplierName() }}}</span><button mat-flat-button color="primary" type="button" [disabled]="!picked().size || busy()" (click)="create()"><app-icon name="receipt" />Préparer la facture</button></div>}
    </div></div>`,
  styles: PURCHASE_STYLES + `.foot{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;margin-top:12px}tr.off td{opacity:.5}.sr{position:absolute;width:1px;height:1px;overflow:hidden}`,
})
export class BillableReceiptsPage {
  private api = inject(Api); private router = inject(Router); private route = inject(ActivatedRoute); private toast = inject(ToastService); ref = inject(ReferenceDataService);
  lines = signal<Billable[]>([]); picked = signal(new Map<string, number>()); supplierId = signal(''); loading = signal(true); busy = signal(false); error = signal('');
  keyOf = key;
  private first = computed(() => this.lines().find((l) => this.picked().has(key(l))) ?? null);
  supplierName = () => this.first()?.supplierName ?? '';
  /** Une facture ne mêle ni fournisseurs ni devises. */
  locked = (l: Billable) => { const f = this.first(); return !!f && !this.picked().has(key(l)) && (f.supplierId !== l.supplierId || f.currency !== l.currency); };
  shown = (l: Billable) => String(this.picked().get(key(l)) ?? l.availableQty).replace('.', ',');
  ngOnInit() { this.ref.load$().subscribe(); this.load(this.route.snapshot.queryParamMap.get('receiptId')); }
  load(preselect?: string | null) {
    this.loading.set(true); this.picked.set(new Map());
    this.api.get<{ items: Billable[] }>('/purchase-invoices/billable-receipts', { supplierId: this.supplierId(), orderId: this.route.snapshot.queryParamMap.get('orderId') ?? '' }).subscribe({
      next: (r) => { this.lines.set(r.items); this.loading.set(false); if (preselect) for (const l of r.items.filter((x) => x.receiptId === preselect)) if (!this.locked(l)) this.toggle(l, true); },
      error: (e) => { this.toast.error(errorMessage(e)); this.loading.set(false); } });
  }
  toggle(l: Billable, on: boolean) { const m = new Map(this.picked()); if (on) m.set(key(l), l.availableQty); else m.delete(key(l)); this.picked.set(m); }
  setQty(l: Billable, raw: string) { const m = new Map(this.picked()); m.set(key(l), Number(raw.replace(',', '.'))); this.picked.set(m); }
  create() {
    const chosen = this.lines().filter((l) => this.picked().has(key(l)));
    const bad = chosen.find((l) => { const q = this.picked().get(key(l))!; return !(q > 0) || q > l.availableQty; });
    if (bad) { this.error.set(`« ${bad.designation} » (${bad.receiptNumber}) : quantité entre 0 et ${bad.availableQty}.`); return; }
    this.busy.set(true); this.error.set('');
    this.api.post('/purchase-invoices/draft-from-receipts', { lines: chosen.map((l) => ({ receiptId: l.receiptId, receiptLineId: l.receiptLineId, quantity: this.picked().get(key(l)) })) }).subscribe({
      next: (draft) => this.router.navigate(['/purchase-invoices/new'], { state: { draft, receipts: chosen.map((l) => ({ id: l.receiptId, number: l.receiptNumber })), supplierName: chosen[0]!.supplierName } }),
      error: (e) => { this.error.set(errorMessage(e)); this.busy.set(false); } });
  }
}
