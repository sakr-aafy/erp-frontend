import { DatePipe } from '@angular/common';
import { Component, effect, inject, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Api } from '../../core/services/api.service';
import { methodLabel, PAYMENT_STATUS, paymentState, STATUS_LABELS } from './purchase.labels';

/** Documents réellement liés à un document d'achat, filtrés par les permissions du lecteur. */
@Component({
  selector: 'app-purchase-related',
  imports: [DatePipe, RouterLink],
  template: `@if (v(); as r) {<div class="card related"><h3>Documents associés</h3>
      @if (!r.orders.length && !r.invoices.length && !r.receipts.length && !r.payments.length) {<p class="muted">Aucun document lié.</p>}
      <ul>
        @for (o of r.orders; track o.id) {<li><span>Commande</span><a [routerLink]="['/purchase-orders', o.id]">{{ o.number }}</a><small>{{ o.date | date: 'dd/MM/yyyy' : 'UTC' }} · {{ status[o.status] ?? o.status }}</small></li>}
        @for (i of r.invoices; track i.id) {<li><span>Facture</span><a [routerLink]="['/purchase-invoices', i.id]">{{ i.number }}</a><small>{{ i.date | date: 'dd/MM/yyyy' : 'UTC' }} · {{ i.status === 'validated' ? pay[i.paymentStatus] : status[i.status] }}</small></li>}
        @for (x of r.receipts; track x.id) {<li><span>Réception</span><a [routerLink]="['/goods-receipts', x.id]">{{ x.number }}</a><small>{{ x.date | date: 'dd/MM/yyyy' : 'UTC' }} · {{ status[x.status] ?? x.status }}</small></li>}
        @for (p of r.payments; track p.id) {<li><span>Paiement</span><a [routerLink]="['/payments/suppliers', p.id]">{{ p.number }}</a><small>{{ p.date | date: 'dd/MM/yyyy' : 'UTC' }} · {{ method(p.method) }} · {{ state(p) }}</small></li>}
        @if (r.movements) {<li><span>Stock</span><a routerLink="/stock/movements" [queryParams]="{ sourceId: id() }">{{ r.movements }} mouvement(s)</a></li>}
      </ul>
      @if (r.restricted.includes('payments')) {<p class="muted small">Les paiements nécessitent la permission « Trésorerie — consulter ».</p>}
    </div>}`,
  styles: `.related{margin-top:16px}h3{margin:0 0 8px;font-size:16px}ul{list-style:none;margin:0;padding:0}li{display:flex;gap:12px;align-items:baseline;flex-wrap:wrap;padding:6px 0;border-bottom:1px solid var(--border)}li:last-child{border-bottom:0}li span{width:90px;color:var(--muted);font-size:13px}li a{font-weight:600;color:var(--brand)}small{color:var(--muted)}.small{font-size:12px}`,
})
export class PurchaseRelated {
  type = input.required<'order' | 'invoice' | 'receipt'>(); id = input.required<string>(); refresh = input(0);
  private api = inject(Api); v = signal<any>(null); status = STATUS_LABELS; pay = PAYMENT_STATUS; method = methodLabel;
  state = (p: { status: string; chequeStatus: string | null }) => paymentState({ status: p.status, cheque: p.chequeStatus ? { status: p.chequeStatus } : null }).label;
  constructor() { effect(() => { this.refresh(); this.api.get('/purchase-links/related', { type: this.type(), id: this.id() }).subscribe({ next: (r) => this.v.set(r), error: () => this.v.set(null) }); }); }
}
