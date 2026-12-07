import { DatePipe } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { Api } from '../../core/services/api.service';
import { errorMessage } from '../../core/services/api';
import { ToastService } from '../../core/services/toast.service';
import { EmptyState } from '../../shared/components/empty-state';
import { Icon } from '../../shared/components/icon';
import { PageHeader } from '../../shared/components/page-header';
import { Skeleton } from '../../shared/components/skeleton';
import { QtyPipe } from '../../shared/pipes/quantity.pipe';
import { PartyPicker } from '../logistics/lines-editor';
import { PURCHASE_STYLES } from './purchase.labels';

interface OrderLine { lineId: string; reference: string | null; designation: string; unit: string | null; ordered: number; received: number; remaining: number }
interface ReceivableOrder { id: string; number: string; supplierId: string; supplierName: string; orderDate: string; purchaseType: string | null; currency: string | null; importDossierId: string | null; orderedQty: number; receivedQty: number; remainingQty: number; receptionLabel: string; lines: OrderLine[] }
interface Warehouse { id: string; name: string; isDefault: boolean; isActive: boolean }
const TYPE: Record<string, string> = { local: 'Local', import: 'Import' };
const profile = (o: ReceivableOrder) => [o.supplierId, o.currency ?? '', o.purchaseType ?? '', o.importDossierId ?? ''].join('|');

/** Réception depuis des commandes : choix de commandes confirmées d'un même fournisseur et des quantités à réceptionner. */
@Component({
  selector: 'app-receivable-orders-page',
  imports: [QtyPipe, DatePipe, FormsModule, RouterLink, MatButtonModule, Icon, PageHeader, EmptyState, Skeleton, PartyPicker],
  template: `<div class="page"><app-page-header title="Réception depuis des commandes" subtitle="Réceptionnez en tout ou partie des commandes confirmées d’un même fournisseur ; le stock n’augmente qu’à la validation de la réception">
      <a mat-stroked-button routerLink="/goods-receipts"><app-icon name="arrow_back" />Réceptions</a></app-page-header>
    <div class="card sec"><div class="filters">
      <app-party-picker label="Fournisseur" [extra]="{ status: 'all' }" (picked)="supplierId.set($event); load()" />
      <label class="search"><span class="muted">Numéro de commande</span><input type="search" [ngModel]="q()" (ngModelChange)="q.set($event); load()" placeholder="Rechercher une commande" aria-label="Rechercher une commande par numéro" /></label>
    </div></div>
    @if (error()) {<div class="card err" role="alert">{{ error() }}</div>}
    <div class="card">
      @if (loading()) {<app-skeleton />}
      @else if (!orders().length) {<app-empty-state icon="inventory_2" message="Aucune commande confirmée n’attend de réception." />}
      @else {<div class="table-wrap"><table class="lines"><thead><tr><th><span class="sr">Choisir</span></th><th>Commande</th><th>Fournisseur</th><th>Date</th><th>Type</th><th class="r">Commandé</th><th class="r">Réceptionné</th><th class="r">Restant</th><th>Réception</th></tr></thead>
        <tbody>@for (o of orders(); track o.id) {<tr [class.off]="locked(o)" [class.on]="picked().has(o.id)">
          <td><input type="checkbox" [checked]="picked().has(o.id)" [disabled]="locked(o)" (change)="toggle(o, $any($event.target).checked)" [attr.aria-label]="'Choisir la commande ' + o.number" /></td>
          <td class="nw"><a [routerLink]="['/purchase-orders', o.id]">{{ o.number }}</a></td><td>{{ o.supplierName }}</td><td class="nw">{{ o.orderDate | date: 'dd/MM/yyyy' : 'UTC' }}</td>
          <td><span class="chip" [class.ok]="o.purchaseType === 'import'">{{ type(o) }}</span></td>
          <td class="r">{{ o.orderedQty | qty }}</td><td class="r">{{ o.receivedQty | qty }}</td><td class="r"><strong>{{ o.remainingQty | qty }}</strong></td><td>{{ o.receptionLabel }}</td></tr>
          @if (picked().has(o.id)) {<tr class="detail"><td></td><td colspan="8"><table class="inner"><thead><tr><th>Article</th><th class="r">Commandé</th><th class="r">Déjà réceptionné</th><th class="r">Restant</th><th class="r">À réceptionner</th></tr></thead><tbody>
            @for (l of o.lines; track l.lineId) {<tr><td>{{ l.designation }}<small class="muted">{{ l.reference }}</small></td><td class="r">{{ l.ordered | qty }}</td><td class="r">{{ l.received | qty }}</td><td class="r">{{ l.remaining | qty }}</td>
              <td class="r"><input class="q" type="text" inputmode="decimal" [class.bad]="invalid(l)" [value]="shown(l)" (input)="setQty(l, $any($event.target).value)" [attr.aria-label]="'Quantité à réceptionner de ' + l.designation + ' (' + o.number + ')'" /></td></tr>}</tbody></table></td></tr>}}</tbody></table></div>
        @if (many()) {<div class="warehouse"><label><span class="muted">Magasin de réception</span><select [ngModel]="warehouseId()" (ngModelChange)="warehouseId.set($event)" aria-label="Magasin de réception">@for (w of warehouses(); track w.id) {<option [value]="w.id">{{ w.name }}</option>}</select></label>
          <p class="muted">Une réception brouillon sera créée par commande ; chacune reste liée à sa commande et se valide séparément.</p></div>}
        <div class="foot"><span class="muted" role="status">{{ picked().size }} commande(s) choisie(s)@if (picked().size) { — {{ supplierName() }}}</span>
          <button mat-flat-button color="primary" type="button" [disabled]="!picked().size || busy()" (click)="create()"><app-icon name="move_to_inbox" />{{ many() ? 'Créer les réceptions' : 'Préparer la réception' }}</button></div>}
    </div></div>`,
  styles: PURCHASE_STYLES + `.filters{display:flex;gap:16px;flex-wrap:wrap;align-items:flex-end}.filters app-party-picker{flex:1 1 280px}.search{display:flex;flex-direction:column;gap:4px;flex:1 1 240px}.search input,.warehouse select{font:inherit;border:1px solid var(--border-strong);border-radius:6px;padding:9px 10px;background:#fff;box-sizing:border-box;width:100%}
    .foot{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;margin-top:12px}.warehouse{margin-top:12px;max-width:420px}.warehouse p{font-size:12px;margin:6px 0 0}tr.off td{opacity:.5}tr.on>td{background:var(--surface-2)}.detail>td{padding:0 8px 10px}.inner{width:100%;border-collapse:collapse}.inner th,.inner td{padding:6px 8px;border-bottom:1px solid var(--erp-border);text-align:left}.inner th{color:var(--muted);font-weight:500;font-size:12px}.sr{position:absolute;width:1px;height:1px;overflow:hidden}.err{color:var(--danger);margin-bottom:16px}`,
})
export class ReceivableOrdersPage {
  private api = inject(Api); private router = inject(Router); private toast = inject(ToastService);
  orders = signal<ReceivableOrder[]>([]); picked = signal(new Map<string, Map<string, number>>()); supplierId = signal(''); q = signal(''); loading = signal(true); busy = signal(false); error = signal('');
  warehouses = signal<Warehouse[]>([]); warehouseId = signal('');
  private first = computed(() => this.orders().find((o) => this.picked().has(o.id)) ?? null);
  many = computed(() => this.picked().size > 1);
  supplierName = () => this.first()?.supplierName ?? '';
  type = (o: ReceivableOrder) => TYPE[o.purchaseType ?? ''] ?? '—';
  /** Les commandes d'une même réception groupée ont même fournisseur, devise, type d'achat et dossier d'importation. */
  locked = (o: ReceivableOrder) => { const f = this.first(); return !!f && !this.picked().has(o.id) && profile(f) !== profile(o); };
  shown = (l: OrderLine) => { for (const m of this.picked().values()) if (m.has(l.lineId)) return String(m.get(l.lineId)).replace('.', ','); return ''; };
  private qtyOf = (l: OrderLine) => { for (const m of this.picked().values()) if (m.has(l.lineId)) return m.get(l.lineId)!; return NaN; };
  invalid = (l: OrderLine) => { const v = this.qtyOf(l); return !(v >= 0) || v > l.remaining + 1e-9; };
  ngOnInit() {
    this.load();
    this.api.get<Warehouse[]>('/warehouses').subscribe({ next: (w) => { const active = w.filter((x) => x.isActive); this.warehouses.set(active); this.warehouseId.set(active.find((x) => x.isDefault)?.id ?? active[0]?.id ?? ''); }, error: () => undefined });
  }
  load() {
    this.loading.set(true); this.picked.set(new Map());
    this.api.get<{ items: ReceivableOrder[] }>('/purchase-orders/receivable', { supplierId: this.supplierId(), q: this.q() }).subscribe({ next: (r) => { this.orders.set(r.items); this.loading.set(false); }, error: (e) => { this.toast.error(errorMessage(e)); this.loading.set(false); } });
  }
  toggle(o: ReceivableOrder, on: boolean) { const m = new Map(this.picked()); if (on) m.set(o.id, new Map(o.lines.map((l) => [l.lineId, l.remaining]))); else m.delete(o.id); this.picked.set(m); }
  setQty(l: OrderLine, raw: string) {
    const m = new Map(this.picked());
    for (const [id, lines] of m) if (lines.has(l.lineId)) { const n = new Map(lines); n.set(l.lineId, raw.trim() === '' ? 0 : Number(raw.replace(',', '.'))); m.set(id, n); }
    this.picked.set(m);
  }
  create() {
    const chosen = this.orders().filter((o) => this.picked().has(o.id));
    const payload = chosen.map((o) => ({ orderId: o.id, lines: o.lines.map((l) => ({ orderLineId: l.lineId, quantity: this.picked().get(o.id)!.get(l.lineId)!, line: l })).filter((x) => x.quantity > 0) }));
    const bad = payload.flatMap((p) => p.lines).find((x) => this.invalid(x.line));
    if (bad) { this.error.set(`« ${bad.line.designation} » : quantité entre 0 et ${bad.line.remaining} (reste à réceptionner).`); return; }
    if (payload.some((p) => !p.lines.length)) { this.error.set('Indiquez au moins une quantité à réceptionner pour chaque commande choisie.'); return; }
    this.error.set('');
    if (chosen.length === 1) {
      const quantities = Object.fromEntries(payload[0]!.lines.map((x) => [x.orderLineId, x.quantity]));
      this.router.navigate(['/goods-receipts/new'], { queryParams: { orderId: chosen[0]!.id }, state: { quantities } }); return;
    }
    if (!this.warehouseId()) { this.error.set('Choisissez le magasin de réception.'); return; }
    this.busy.set(true);
    this.api.post<{ items: { number: string }[] }>('/goods-receipts/from-orders', { warehouseId: this.warehouseId(), orders: payload.map((p) => ({ orderId: p.orderId, lines: p.lines.map((x) => ({ orderLineId: x.orderLineId, quantity: x.quantity })) })) }).subscribe({
      next: (r) => { this.toast.success(`${r.items.length} réceptions brouillon créées : ${r.items.map((i) => i.number).join(', ')}`); this.router.navigate(['/goods-receipts']); },
      error: (e) => { this.error.set(errorMessage(e)); this.busy.set(false); } });
  }
}
