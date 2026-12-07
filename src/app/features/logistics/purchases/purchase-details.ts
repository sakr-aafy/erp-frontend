import { DatePipe, formatDate } from '@angular/common';
import { Component, inject, input, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { PURCHASE_TYPE } from '../../purchases/classification-fields';
import { OrderTracking } from '../../purchases/order-tracking';
import { PurchaseTotals } from '../../purchases/purchase-totals';
import { PdfButtons } from '../../../shared/components/pdf-buttons';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { Icon } from '../../../shared/components/icon';
import { Api } from '../../../core/services/api.service';
import { AuthService } from '../../../core/authentication/auth.service';
import { errorMessage } from '../../../core/services/api';
import { ReferenceDataService } from '../../../core/services/reference-data.service';
import { ToastService } from '../../../core/services/toast.service';
import { confirm } from '../../../shared/components/confirm-dialog';
import { DocumentCards, DocumentHeader, PartyLink } from '../../../shared/components/documents';
import { purchaseCards } from '../../purchases/purchase-cards';
import { prompt } from '../../../shared/components/prompt-dialog';
import { Skeleton } from '../../../shared/components/skeleton';
import { AmountPipe, MoneyPipe, RatePipe } from '../../../shared/pipes/money.pipe';
import { QtyPipe } from '../../../shared/pipes/quantity.pipe';
import { LinkDialog } from '../../purchases/link-dialog';
import { PaymentDetailDialog } from '../../purchases/payment-detail-dialog';
import { BASIS_LABELS, PAYMENT_STATUS, PURCHASE_STYLES, STATUS_LABELS, methodLabel } from '../../purchases/purchase.labels';
import { PurchaseRelated } from '../../purchases/purchase-related';
import { PaySupplierDialog } from '../../purchases/supplier-payment-dialog';

const statusIcon = (s: string) => (s === 'draft' ? 'edit' : s === 'cancelled' ? 'block' : s === 'partially_received' ? 'history' : 'verified');
const good = (s: string) => ['confirmed', 'received', 'validated'].includes(s); const bad = (s: string) => s === 'cancelled';
const common = `.links-row{display:flex;gap:16px;flex-wrap:wrap;margin-bottom:12px}.links-row:empty{display:none}.links-row a{color:var(--brand)}` + PURCHASE_STYLES;

/** Fiche de commande d'achat, présentée comme une facture proforma : avancements, quantités, documents liés, totaux. */
@Component({
  selector: 'app-order-detail',
  imports: [PdfButtons, OrderTracking, PurchaseTotals, QtyPipe, DocumentHeader, DocumentCards, PartyLink, DatePipe, RouterLink, MatButtonModule, Icon, Skeleton, AmountPipe, PurchaseRelated],
  template: `
    <div class="page">@if (!d()) {<div class="card"><app-skeleton /></div>} @else {
      <app-document-header icon="shopping_cart" [heading]="'Commande fournisseur ' + d().number" backLink="/purchase-orders" backLabel="Retour aux commandes">
        <div docChips class="status-row"><span class="chip admin status-chip" [class.ok]="good(d().status)" [class.off]="bad(d().status)" [class.warn]="d().status === 'draft'"><app-icon [name]="statusIcon(d().status)" />{{ label[d().status] }}</span>@if (d().purchaseType) {<span class="chip info">{{ typeLabel[d().purchaseType] }}</span>}</div>
        <div docSub><app-party-link kind="suppliers" [id]="d().supplierId" [name]="d().supplier?.name" [available]="d().party?.available !== false" /><span>Créée le {{ d().orderDate | date: 'dd/MM/yyyy' : 'UTC' }}</span></div>
        <div docAmount class="amount"><span class="muted">Montant TTC</span><strong>{{ d().totals.totalTtcMinor | amount: d().currency }}</strong></div>
        <div docActions class="acts">
          <app-pdf-buttons [path]="'/purchase-orders/' + d().id + '/pdf'" [name]="d().number + '.pdf'" />
          @if (d().editable && auth.has('purchases:update')) {<a mat-stroked-button routerLink="edit"><app-icon name="edit" />Modifier</a>}
          @if (d().editable && auth.has('purchases:delete')) {<button mat-stroked-button class="danger" (click)="remove()"><app-icon name="delete" />Supprimer</button>}
          @if (d().status === 'confirmed' && auth.has('purchases:validate')) {<button mat-stroked-button class="danger" (click)="cancel()"><app-icon name="cancel" />Annuler</button>}
          @if (receivable() && auth.has('purchases:create')) {<a mat-flat-button color="primary" routerLink="/goods-receipts/new" [queryParams]="{ orderId: d().id }"><app-icon name="move_to_inbox" />Créer une réception</a>}
          @if (d().status === 'draft' && auth.has('purchases:validate')) {<button mat-flat-button color="primary" (click)="confirm()"><app-icon name="verified" />Confirmer la commande</button>}
        </div>
      </app-document-header>
      @if (d().importDossierId && auth.has('imports:view')) {<div class="links-row"><a [routerLink]="['/imports', d().importDossierId]">Dossier d’importation</a></div>}
      @if (d().cancelReason) {<div class="card info">Annulée : {{ d().cancelReason }}</div>}
      <app-document-cards [cards]="cards()" />
      <app-order-tracking [id]="d().id" [refresh]="reloads()" />
      <div class="card"><div class="table-wrap"><table class="lines amounts"><thead><tr><th>Pos.</th><th>Référence</th><th>Désignation</th><th class="r">Quantité</th><th class="r">P.U. achat HT</th>@if (discounted()) {<th class="r">Rem. %</th>}<th>TVA</th><th class="r">Total HT</th><th class="r">Total TTC</th></tr></thead>
        <tbody>@for (l of d().lines; track l.id; let i = $index) {<tr><td class="muted">{{ (i + 1) * 10 }}</td><td class="nw">{{ l.reference || '—' }}</td><td>{{ l.designation }}</td><td class="r nw">{{ l.quantity | qty }} {{ l.unit }}</td><td class="r nw">{{ l.unitPriceMinor | amount: d().currency }}</td>
          @if (discounted()) {<td class="r">{{ l.discountPct ? (l.discountPct | qty) : '' }}</td>}<td class="nw">{{ vatText(l.vat) }}</td><td class="r nw">{{ l.netHtMinor | amount: d().currency }}</td><td class="r nw">{{ l.ttcMinor | amount: d().currency }}</td></tr>}</tbody></table></div></div>
      <div class="bottom"><div class="card" style="flex:1;min-width:280px"><h3>Notes</h3><p>{{ d().notes || '—' }}</p></div>
        <app-purchase-totals [totals]="d().totals" [currency]="d().currency" /></div>
      <app-purchase-related type="order" [id]="d().id" />
      @if (rec()?.hasVariance) {<div class="card" style="margin-top:16px"><h3>Écarts entre commande, réceptions et factures</h3><div class="table-wrap"><table class="lines"><thead><tr><th>Ligne</th><th class="r">Commandé</th><th class="r">Reçu</th><th class="r">Facturé</th><th class="r">Facturé non reçu</th><th class="r">Écart de prix</th><th>Alertes</th></tr></thead>
        <tbody>@for (l of rec().lines; track l.lineId) {<tr><td>{{ l.designation }}</td><td class="r">{{ l.ordered | qty }}</td><td class="r">{{ l.received | qty }}</td><td class="r">{{ l.invoiced | qty }}</td><td class="r">{{ l.invoicedNotReceived | qty }}</td><td class="r nw">{{ l.priceDiffMinor | amount: d().currency }}</td><td>@for (f of l.flags; track f) {<span class="chip off" style="margin-right:4px">{{ f }}</span>} @empty {<span class="chip ok">Conforme</span>}</td></tr>}</tbody></table></div></div>}
    }</div>`,
  styles: common + `.amounts{min-width:820px}`,
})
export class OrderDetail {
  typeLabel = PURCHASE_TYPE;
  id = input.required<string>(); d = signal<any>(null); rec = signal<any>(null); reloads = signal(0);
  private api = inject(Api); private toast = inject(ToastService); private dialog = inject(MatDialog); private router = inject(Router); auth = inject(AuthService); ref = inject(ReferenceDataService);
  label = STATUS_LABELS; good = good; bad = bad; statusIcon = statusIcon;
  cards = () => { const d = this.d(); return purchaseCards(d, { canOpenSupplier: this.auth.has('suppliers:view'), foreign: this.ref.isForeign(d.currency), baseCurrency: this.ref.baseCurrency(), terms: true, rateLabel: 'Taux indicatif',
    delivery: d.expectedDate ? formatDate(d.expectedDate, 'dd/MM/yyyy', 'en-US', 'UTC') : '' }); };
  vatText = (v: { regime: string; ratePct?: number; code?: string } | null) => (!v ? '—' : v.regime === 'taxable' ? `${v.ratePct} %` : ({ zero: '0 %', exempt: 'Exonéré', suspended: 'Suspension' } as Record<string, string>)[v.regime] ?? v.code);
  discounted = () => this.d().lines.some((l: { discountPct: number }) => l.discountPct > 0);
  receivable = () => ['confirmed', 'partially_received'].includes(this.d().status) && this.d().lines.some((l: { stockable: boolean; remainingQty: number }) => l.stockable && l.remainingQty > 0);
  ngOnInit() { this.ref.load$().subscribe(); this.load(); }
  load() { this.api.get(`/purchase-orders/${this.id()}`).subscribe({ next: (o) => { this.d.set(o); this.reloads.update((v) => v + 1); if (o.status !== 'draft') this.api.get(`/purchase-orders/${this.id()}/reconciliation`).subscribe((r) => this.rec.set(r)); }, error: (e) => { this.toast.error(errorMessage(e)); this.router.navigate(['/purchase-orders']); } }); }
  private run(o: import('rxjs').Observable<unknown>, ok: string) { o.subscribe({ next: () => { this.toast.success(ok); this.load(); }, error: (e) => this.toast.error(errorMessage(e)) }); }
  confirm() { confirm(this.dialog, { title: 'Confirmer la commande', message: 'La commande sera validée (contrôle du blocage fournisseur). Elle ne crée ni dette, ni stock, ni paiement.', confirmLabel: 'Confirmer' }).subscribe((ok) => ok && this.run(this.api.post(`/purchase-orders/${this.id()}/confirm`), 'Commande confirmée')); }
  cancel() { prompt(this.dialog, { title: 'Annuler la commande', label: 'Motif (obligatoire)', confirmLabel: 'Annuler la commande' }).subscribe((r) => r && this.run(this.api.post(`/purchase-orders/${this.id()}/cancel`, { reason: r }), 'Commande annulée')); }
  remove() { confirm(this.dialog, { title: 'Supprimer la commande', message: 'Supprimer ce brouillon ?', confirmLabel: 'Supprimer', danger: true }).subscribe((ok) => ok && this.api.delete(`/purchase-orders/${this.id()}`).subscribe({ next: () => { this.toast.success('Supprimée'); this.router.navigate(['/purchase-orders']); }, error: (e) => this.toast.error(errorMessage(e)) })); }
}

/** Retrait d'un rapprochement (sans régularisation de stock), avec motif. */
function removeLink(host: { api: Api; dialog: MatDialog; toast: ToastService }, id: string, then: () => void) {
  prompt(host.dialog, { title: 'Retirer le rapprochement', label: 'Motif (obligatoire)', confirmLabel: 'Retirer' }).subscribe((reason) => reason && host.api.post(`/purchase-links/${id}/remove`, { reason }).subscribe({ next: () => { host.toast.success('Rapprochement retiré'); then(); }, error: (e) => host.toast.error(errorMessage(e)) }));
}

/** Fiche de réception : contrôle qualité, valorisation du stock, factures rapprochées. */
@Component({
  selector: 'app-receipt-detail',
  imports: [PdfButtons, RatePipe, QtyPipe, DocumentHeader, DocumentCards, PartyLink, DatePipe, RouterLink, MatButtonModule, Icon, Skeleton, MoneyPipe, AmountPipe, PurchaseRelated],
  template: `
    <div class="page">@if (!d()) {<div class="card"><app-skeleton /></div>} @else {
      <app-document-header icon="move_to_inbox" [heading]="'Bon de réception ' + d().number" backLink="/goods-receipts" backLabel="Retour aux réceptions">
        <div docChips class="status-row"><span class="chip admin status-chip" [class.ok]="d().status === 'validated'" [class.warn]="d().status === 'draft'"><app-icon [name]="statusIcon(d().status)" />{{ label[d().status] }}</span>@if (d().billing; as b) {<span class="chip billing-state" [class.ok]="b.state === 'full'" [class.warn]="b.state === 'partial'">{{ b.label }}</span>}@if (d().purchaseType) {<span class="chip info">{{ typeLabel[d().purchaseType] }}</span>}</div>
        <div docSub><app-party-link kind="suppliers" [id]="d().supplierId" [name]="d().supplier?.name" [available]="d().party?.available !== false" /><span>Réception du {{ d().receiptDate | date: 'dd/MM/yyyy' : 'UTC' }}</span></div>
        <div docActions class="acts">
          <app-pdf-buttons [path]="'/goods-receipts/' + d().id + '/pdf'" [name]="d().number + '.pdf'" />
          @if (d().editable && auth.has('purchases:update')) {<a mat-stroked-button routerLink="edit"><app-icon name="edit" />Modifier</a>}
          @if (d().status === 'draft' && !d().importFileId && auth.has('purchases:delete')) {<button mat-stroked-button class="danger" (click)="remove()"><app-icon name="delete" />Supprimer</button>}
          @if (d().status === 'validated' && !d().importFileId && auth.has('purchases:validate')) {<button mat-stroked-button (click)="reconcile()"><app-icon name="link" />Rapprocher</button>}
          @if (toInvoice() && auth.has('purchases:create')) {<a mat-flat-button color="primary" routerLink="/purchase-invoices/from-receipts" [queryParams]="{ receiptId: d().id }"><app-icon name="receipt" />Facturer</a>}
          @if (d().status === 'draft' && auth.has('purchases:validate')) {<button mat-flat-button color="primary" (click)="validate()"><app-icon name="verified" />Valider la réception</button>}
        </div>
      </app-document-header>
      <div class="links-row">
        @if (d().purchaseOrderId) {<a [routerLink]="['/purchase-orders', d().purchaseOrderId]">Commande {{ d().orderNumber ?? 'source' }}</a>} @if (d().purchaseInvoiceId) {<a [routerLink]="['/purchase-invoices', d().purchaseInvoiceId]">Facture source</a>} @if (d().importFileId) {<a [routerLink]="['/imports', d().importFileId]">Dossier d’importation</a>} @else if (d().importDossierId && auth.has('imports:view')) {<a [routerLink]="['/imports', d().importDossierId]">Dossier d’importation</a>}</div>
      <app-document-cards [cards]="cards()" />
      @for (w of d().warnings; track w) {<div class="card warn" role="status"><app-icon name="warning" /> {{ w }}</div>}
      @if (d().status === 'validated') {<div class="card info"><app-icon name="inventory" /> Réception validée : les quantités acceptées sont en stock (mouvements dans Stock › Mouvements). Aucune dette n’est créée par une réception.</div>}
      <div class="card"><div class="table-wrap"><table class="lines quality"><thead><tr><th>Désignation</th><th class="r">Attendu</th><th class="r">Reçu</th><th class="r">Accepté</th><th class="r">Refusé</th><th class="r">Endommagé</th><th class="r">Manquant</th><th class="r">Facturé</th><th class="r">Valeur d’entrée</th></tr></thead>
        <tbody>@for (l of d().lines; track l.id) {<tr><td>{{ l.designation }}@if (l.reason) {<small class="muted">{{ l.reason }}</small>}@if (l.serials.length) {<small>N° de série : {{ l.serials.join(', ') }}</small>}</td>
          <td class="r">{{ l.expectedQty === null ? '—' : (l.expectedQty | qty) }}</td><td class="r">{{ l.receivedQty | qty }}</td><td class="r"><strong>{{ l.acceptedQty | qty }}</strong></td><td class="r">{{ l.rejectedQty | qty }}</td><td class="r">{{ l.damagedQty | qty }}</td><td class="r">{{ l.missingQty | qty }}</td><td class="r">{{ l.invoicedQty | qty }}</td>
          <td class="r nw">{{ l.valueMinor | money }}@if (l.valuation; as v) {<small><span class="chip" [class.ok]="v.status === 'final'" [class.warn]="v.status === 'provisional'">{{ v.status === 'final' ? 'Définitive' : 'Provisoire' }}</span></small><small class="muted">{{ basis[v.basis] }} : {{ v.unitPriceMinor | amount: v.currency }}@if (ref.isForeign(v.currency)) { au taux {{ v.rate | rate }}}</small>}@if (l.extraUnitCostMinor) {<small class="muted">dont frais {{ l.extraUnitCostMinor | money }} / unité</small>}</td></tr>}</tbody></table></div></div>
      <div class="card slip-info" style="margin-top:16px"><span class="muted">Commande associée :</span> {{ d().orderNumber ?? 'Aucune' }}<br><span class="muted">BL fournisseur :</span> {{ d().deliveryNoteRef || '—' }}<br><span class="muted">Devise de valorisation :</span> {{ d().currency || ref.baseCurrency() }}@if (d().validatedAt) {<br><span class="muted">Validé le</span> {{ d().validatedAt | date: 'dd/MM/yyyy HH:mm' }}}</div>
      @if (d().invoiceLinks.length) {<div class="card links" style="margin-top:16px"><h3>Factures rapprochées et régularisations</h3><div class="table-wrap"><table class="lines"><thead><tr><th>Facture</th><th class="r">Quantité</th><th class="r">Valeur provisoire</th><th class="r">Valeur facture</th><th class="r">Corrigé en stock</th><th class="r">Écart signalé (déjà sorti)</th><th></th></tr></thead>
        <tbody>@for (x of d().invoiceLinks; track x.id) {<tr [class.removed]="x.status !== 'active'"><td><a [routerLink]="['/purchase-invoices', x.invoiceId]">{{ x.invoiceNumber ?? x.supplierInvoiceNumber }}</a>@if (x.migrated) {<small class="muted">reconstitué à la migration</small>}@if (x.status !== 'active') {<small class="muted">retiré : {{ x.removeReason }}</small>}</td><td class="r">{{ x.quantity | qty }}</td><td class="r">{{ x.provisionalMinor | money }}</td><td class="r">{{ x.finalMinor | money }}</td><td class="r">{{ x.appliedMinor | money }}</td><td class="r">{{ x.varianceMinor | money }}</td>
          <td>@if (x.status === 'active' && !x.appliedMinor && !x.varianceMinor && !x.migrated && auth.has('purchases:validate')) {<button mat-button type="button" (click)="unlink(x.id)">Retirer</button>}</td></tr>}</tbody></table></div></div>}
      @if (d().notes) {<div class="card" style="margin-top:16px"><h3>Observations</h3><p>{{ d().notes }}</p></div>}
      <app-purchase-related type="receipt" [id]="d().id" [refresh]="reloads()" />
    }</div>`,
  styles: common + `.removed td{opacity:.55}.quality{min-width:880px}.slip-info{line-height:1.9;overflow-wrap:anywhere}`,
})
export class ReceiptDetail {
  typeLabel = PURCHASE_TYPE;
  id = input.required<string>(); d = signal<any>(null); reloads = signal(0); label = STATUS_LABELS; basis = BASIS_LABELS; statusIcon = statusIcon;
  cards = () => { const d = this.d(); const value = d.lines.reduce((n: number, l: { valueMinor?: number }) => n + (l.valueMinor ?? 0), 0);
    return purchaseCards(d, { canOpenSupplier: this.auth.has('suppliers:view'), foreign: this.ref.isForeign(d.currency), baseCurrency: this.ref.baseCurrency(), rateLabel: 'Taux de réception',
      counterValue: d.status === 'validated' && value ? `Valeur d’entrée en stock : ${this.ref.formatIn(value, this.ref.baseCurrency())}` : null }); };
  api = inject(Api); toast = inject(ToastService); dialog = inject(MatDialog); private router = inject(Router); auth = inject(AuthService); ref = inject(ReferenceDataService);
  toInvoice = () => this.d().lines.some((l: { toInvoiceQty: number }) => l.toInvoiceQty > 0);
  ngOnInit() { this.ref.load$().subscribe(); this.load(); }
  load() { this.api.get(`/goods-receipts/${this.id()}`).subscribe({ next: (r) => { this.d.set(r); this.reloads.update((v) => v + 1); }, error: (e) => { this.toast.error(errorMessage(e)); this.router.navigate(['/goods-receipts']); } }); }
  validate() { confirm(this.dialog, { title: 'Valider la réception', message: 'Les quantités acceptées entrent en stock et le coût de revient est recalculé. Aucune dette n’est créée. Cette action est définitive.', confirmLabel: 'Valider' }).subscribe((ok) => ok && this.api.post(`/goods-receipts/${this.id()}/validate`).subscribe({ next: () => { this.toast.success('Réception validée : stock mis à jour'); this.load(); }, error: (e) => this.toast.error(errorMessage(e)) })); }
  reconcile() { this.dialog.open(LinkDialog, { data: { type: 'receipt', id: this.id() }, maxWidth: '95vw', autoFocus: 'dialog' }).afterClosed().subscribe(() => this.load()); }
  unlink(id: string) { removeLink(this, id, () => this.load()); }
  remove() { confirm(this.dialog, { title: 'Supprimer la réception', message: 'Supprimer ce brouillon ?', confirmLabel: 'Supprimer', danger: true }).subscribe((ok) => ok && this.api.delete(`/goods-receipts/${this.id()}`).subscribe({ next: () => { this.toast.success('Supprimée'); this.router.navigate(['/goods-receipts']); }, error: (e) => this.toast.error(errorMessage(e)) })); }
}

/** Fiche de facture fournisseur : dette, taux comptable, réceptions, échéances, paiements et avances. */
@Component({
  selector: 'app-purchase-invoice-detail',
  imports: [RatePipe, QtyPipe, DatePipe, RouterLink, MatButtonModule, Icon, DocumentHeader, DocumentCards, PartyLink, Skeleton, MoneyPipe, AmountPipe, PurchaseRelated],
  template: `
    <div class="page">@if (!d()) {<div class="card"><app-skeleton /></div>} @else {
      <app-document-header icon="receipt_long" [heading]="'Facture d’achat ' + (d().number ?? '(brouillon)')" backLink="/purchase-invoices" backLabel="Retour aux factures d’achat">
        <div docChips class="status-row"><span class="chip status-chip" [class.ok]="d().status === 'validated'" [class.warn]="d().status === 'draft'"><app-icon [name]="statusIcon(d().status)" />{{ label[d().status] }}</span>@if (d().status === 'validated') {<span class="chip" [class.ok]="d().paymentStatus === 'paid'" [class.warn]="d().paymentStatus === 'partial'">{{ paymentLabel[d().paymentStatus] }}</span>}@if (d().purchaseType) {<span class="chip info">{{ typeLabel[d().purchaseType] }}</span>}</div>
        <div docSub><app-party-link kind="suppliers" [id]="d().supplierId" [name]="d().supplier?.name" [available]="d().party?.available !== false" /><span>Facture fournisseur n° {{ d().supplierInvoiceNumber }}</span><span>Facture du {{ d().invoiceDate | date: 'dd/MM/yyyy' : 'UTC' }}</span>@if (d().dueDate) {<span>Échéance {{ d().dueDate | date: 'dd/MM/yyyy' : 'UTC' }}</span>}</div>
        <div docAmount class="amount"><span class="muted">Montant TTC</span><strong>{{ d().totals.totalTtcMinor | amount: d().currency }}</strong></div>
        <div docActions class="acts">
          @if (d().editable && auth.has('purchases:update')) {<a mat-stroked-button routerLink="edit"><app-icon name="edit" />Modifier</a>}
          @if (d().editable && auth.has('purchases:delete')) {<button mat-stroked-button class="danger" (click)="remove()"><app-icon name="delete" />Supprimer</button>}
          @if (d().status === 'validated' && auth.has('purchases:validate')) {<button mat-stroked-button (click)="reconcile()"><app-icon name="link" />Rapprocher</button>}
          @if (d().status === 'validated' && d().receiving.remainingQty > 0 && auth.has('purchases:create')) {<a mat-stroked-button routerLink="/goods-receipts/new" [queryParams]="{ invoiceId: d().id }"><app-icon name="move_to_inbox" />Réceptionner</a>}
          @if (d().editable && auth.has('purchases:validate')) {<button mat-flat-button color="primary" (click)="validate()"><app-icon name="verified" />Valider la facture</button>}
          @if (d().status === 'validated' && d().balanceDueMinor > 0 && auth.has('treasury:create')) {<button mat-flat-button color="primary" (click)="pay()"><app-icon name="payments" />Régler</button>}
        </div>
      </app-document-header>
      @if (d().purchaseOrderId || (d().importDossierId && auth.has('imports:view'))) {<div class="links-row">@if (d().purchaseOrderId) {<a [routerLink]="['/purchase-orders', d().purchaseOrderId]">Commande source</a>}@if (d().importDossierId && auth.has('imports:view')) {<a [routerLink]="['/imports', d().importDossierId]">Dossier d’importation</a>}</div>}
      <app-document-cards [cards]="cards()" />
      @for (w of d().warnings; track w) {<div class="card warn" role="status"><app-icon name="warning" /> {{ w }}</div>}
      @if (d().receiving.closed) {<div class="card warn" role="status"><app-icon name="warning" /> Facture antérieure à la refonte : l’entrée en stock de ses articles est à vérifier ; aucune réception ne peut y être rattachée.</div>}
      @if (d().variances.length) {<div class="card warn"><strong>Écarts constatés à la validation</strong>@for (v of d().variances; track $index) {<div>{{ v.message }} : commandé {{ v.orderPriceMinor | amount: d().currency }} / facturé {{ v.invoicePriceMinor | amount: d().currency }}</div>}</div>}
      @if (d().status === 'validated') {<div class="kpis">
        <div class="card kpi money-due"><span class="muted">Montant TTC</span><strong>{{ d().totals.totalTtcMinor | amount: d().currency }}</strong>@if (ref.isForeign(d().currency)) {<small class="muted">{{ d().base.totalTtcMinor | money }} au taux comptable {{ d().exchangeRate | rate }}</small>}</div>
        <div class="card kpi"><span class="muted">Payé</span><strong>{{ d().paidMinor | amount: d().currency }}</strong></div>
        <div class="card kpi due"><span class="muted">Reste dû</span><strong>{{ d().balanceDueMinor | amount: d().currency }}</strong>@if (ref.isForeign(d().currency)) {<small class="muted">{{ d().balanceDueBaseMinor | money }}</small>}</div>
        @if (d().receiving.pct !== null && d().receiving.tracked) {<div class="card kpi receiving"><span class="muted">Réception</span><strong>{{ d().receiving.receivedQty | qty }} / {{ d().receiving.invoicedQty | qty }}</strong><div class="progress" role="progressbar" [attr.aria-valuenow]="d().receiving.pct" aria-valuemin="0" aria-valuemax="100" aria-label="Progression des réceptions"><span [style.width.%]="d().receiving.pct"></span></div><small class="muted">{{ d().receiving.remainingQty | qty }} à recevoir</small></div>}
      </div>}
      <div class="card"><div class="table-wrap"><table class="lines"><thead><tr><th>Désignation</th><th class="r">Facturé</th>@if (d().status === 'validated') {<th class="r">Reçu</th><th class="r">À recevoir</th>}<th class="r">P.U. HT</th><th class="r">Rem. %</th><th>TVA</th><th class="r">Total HT</th></tr></thead>
        <tbody>@for (l of d().lines; track l.id) {<tr><td>{{ l.designation }}@if (l.stockable === false) {<small class="muted">non stockable</small>}</td><td class="r">{{ l.quantity | qty }} {{ l.unit }}</td>@if (d().status === 'validated') {<td class="r">{{ l.stockable ? (l.receivedQty | qty) : '—' }}</td><td class="r">{{ l.stockable && d().receiving.tracked ? (l.remainingToReceiveQty | qty) : '—' }}</td>}<td class="r nw">{{ l.unitPriceMinor | amount: d().currency }}</td><td class="r">{{ l.discountPct ? (l.discountPct | qty) : '' }}</td><td>{{ l.vat?.code }}</td><td class="r nw">{{ l.netHtMinor | amount: d().currency }}</td></tr>}</tbody></table></div></div>
      @if (d().receiptLinks.length) {<div class="card links" style="margin-top:16px"><h3>Bons de réception associés</h3><div class="table-wrap"><table class="lines"><thead><tr><th>Réception</th><th>Date</th><th class="r">Quantité</th><th class="r">Régularisation du stock</th><th></th></tr></thead>
        <tbody>@for (x of d().receiptLinks; track x.id) {<tr [class.removed]="x.status !== 'active'"><td><a [routerLink]="['/goods-receipts', x.receiptId]">{{ x.receiptNumber }}</a>@if (x.migrated) {<small class="muted">reconstitué à la migration</small>}@if (x.status !== 'active') {<small class="muted">retiré : {{ x.removeReason }}</small>}</td><td>{{ x.receiptDate | date: 'dd/MM/yyyy' : 'UTC' }}</td><td class="r">{{ x.quantity | qty }}</td><td class="r">{{ x.appliedMinor ? (x.appliedMinor | money) : '—' }}@if (x.varianceMinor) {<small class="muted">écart signalé {{ x.varianceMinor | money }}</small>}</td>
          <td>@if (x.status === 'active' && !x.appliedMinor && !x.varianceMinor && !x.migrated && auth.has('purchases:validate')) {<button mat-button type="button" (click)="unlink(x.id)">Retirer</button>}</td></tr>}</tbody></table></div></div>}
      <div class="bottom">
        @if (d().status === 'validated') {<div class="card schedule" style="flex:1;min-width:280px"><h3>Échéances</h3>@for (s of d().schedule; track $index) {<div class="inst"><span>{{ s.dueDate | date: 'dd/MM/yyyy' : 'UTC' }}</span><span>{{ s.amountMinor | amount: d().currency }}</span><span class="muted">reste {{ s.openMinor | amount: d().currency }}</span></div>}</div>}
        <div class="card" style="flex:1;min-width:260px"><h3>Notes</h3><p>{{ d().notes || '—' }}</p></div>
        <div class="card totals" style="width:360px;max-width:100%"><h3>Totaux</h3><div><span>Total HT</span><span>{{ d().totals.totalHtMinor | amount: d().currency }}</span></div><div><span>TVA déductible</span><span>{{ d().totals.totalVatMinor | amount: d().currency }}</span></div><div class="b"><span>Total TTC</span><span>{{ d().totals.totalTtcMinor | amount: d().currency }}</span></div></div></div>
      @if (d().status === 'validated' && auth.has('treasury:view')) {
        <div class="card payments" style="margin-top:16px"><h3>Paiements et avances imputées</h3>
          @for (p of payments(); track $index) {<div class="inst" [class.removed]="p.status !== 'active'"><button type="button" class="link" (click)="openPayment(p.paymentId)">{{ p.number }}</button><span>{{ p.kind === 'advance' ? 'Avance imputée' : method(p.method) }} · {{ p.date | date: 'dd/MM/yyyy' : 'UTC' }}@if (ref.isForeign(p.currency)) { · taux {{ p.exchangeRate | rate }}}</span><strong>{{ p.amountMinor | amount: p.currency }}</strong>@if (p.fxMinor) {<span class="muted">change {{ p.fxMinor | money }}</span>}@if (p.status !== 'active') {<span class="chip off">Annulé</span>}</div>} @empty {<p class="muted">Aucun paiement.</p>}
          @if (advances().length && d().balanceDueMinor > 0) {<div class="advances"><strong>Avances disponibles</strong>@for (a of advances(); track a.id) {<div class="inst"><span>{{ a.number }} · {{ a.paidAt | date: 'dd/MM/yyyy' : 'UTC' }}</span><span>{{ a.availableMinor | amount: a.currency }}</span>@if (auth.has('treasury:create')) {<button mat-stroked-button type="button" (click)="applyAdvance(a)">Imputer {{ minOf(a) | amount: a.currency }}</button>}</div>}</div>}</div>}
      <app-purchase-related type="invoice" [id]="d().id" [refresh]="reloads()" />
    }</div>`,
  styles: common + `.removed{opacity:.6}.inst{display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;padding:6px 0;border-bottom:1px solid var(--erp-border);align-items:center}.link{border:0;background:none;padding:0;font:inherit;font-weight:600;color:var(--brand);cursor:pointer}.advances{margin-top:12px;padding:10px 12px;border:1px solid var(--accent-300);border-radius:var(--r-md);background:var(--accent-50)}.due strong{color:var(--brand)}`,
})
export class PurchaseInvoiceDetail {
  typeLabel = PURCHASE_TYPE;
  id = input.required<string>(); d = signal<any>(null); payments = signal<any[]>([]); advances = signal<any[]>([]); reloads = signal(0);
  label = STATUS_LABELS; paymentLabel = PAYMENT_STATUS; method = methodLabel; statusIcon = statusIcon;
  cards = () => { const d = this.d(); return purchaseCards(d, { canOpenSupplier: this.auth.has('suppliers:view'), foreign: this.ref.isForeign(d.currency), baseCurrency: this.ref.baseCurrency(), terms: true, rateLabel: d.status === 'validated' ? 'Taux comptable' : 'Taux saisi',
    counterValue: d.base ? `Contre-valeur TTC : ${this.ref.formatIn(d.base.totalTtcMinor, this.ref.baseCurrency())}` : null }); };
  api = inject(Api); toast = inject(ToastService); dialog = inject(MatDialog); private router = inject(Router); auth = inject(AuthService); ref = inject(ReferenceDataService);
  ngOnInit() { this.ref.load$().subscribe(); this.load(); }
  load() {
    this.api.get(`/purchase-invoices/${this.id()}`).subscribe({ next: (r) => { this.d.set(r); this.reloads.update((v) => v + 1);
      if (r.status !== 'validated' || !this.auth.has('treasury:view')) return;
      this.api.get<{ items: any[] }>(`/purchase-invoices/${r.id}/payments`).subscribe((p) => this.payments.set(p.items));
      this.api.get<{ items: any[] }>('/supplier-payments', { supplierId: r.supplierId, advances: true, currency: r.currency, limit: 50 }).subscribe((a) => this.advances.set(a.items));
    }, error: (e) => { this.toast.error(errorMessage(e)); this.router.navigate(['/purchase-invoices']); } });
  }
  minOf = (a: { availableMinor: number }) => Math.min(a.availableMinor, this.d().balanceDueMinor);
  pay() { this.dialog.open(PaySupplierDialog, { data: { supplierId: this.d().supplierId, supplierName: this.d().supplier?.name, invoice: this.d() }, maxWidth: '95vw' }).afterClosed().subscribe((r) => { if (r) { this.toast.success(`Règlement ${r.number} enregistré`); this.load(); } }); }
  openPayment(id: string) { this.dialog.open(PaymentDetailDialog, { data: { id }, maxWidth: '95vw', autoFocus: 'dialog' }).afterClosed().subscribe(() => this.load()); }
  applyAdvance(a: { id: string; number: string; currency: string; availableMinor: number }) {
    const amountMinor = this.minOf(a);
    confirm(this.dialog, { title: 'Imputer l’avance', message: `Imputer ${this.ref.formatIn(amountMinor, a.currency)} de l’avance ${a.number} sur cette facture ?`, confirmLabel: 'Imputer' })
      .subscribe((ok) => ok && this.api.postOnce(`/supplier-payments/${a.id}/applications`, { purchaseInvoiceId: this.id(), amountMinor }, crypto.randomUUID()).subscribe({ next: () => { this.toast.success('Avance imputée'); this.load(); }, error: (e) => this.toast.error(errorMessage(e)) }));
  }
  reconcile() { this.dialog.open(LinkDialog, { data: { type: 'invoice', id: this.id() }, maxWidth: '95vw', autoFocus: 'dialog' }).afterClosed().subscribe(() => this.load()); }
  unlink(id: string) { removeLink(this, id, () => this.load()); }
  validate() {
    const d = this.d();
    confirm(this.dialog, { title: 'Valider la facture d’achat', message: `La dette fournisseur est créée (${this.ref.formatIn(d.totals.totalTtcMinor, d.currency)}${this.ref.isForeign(d.currency) ? (d.exchangeRate ? ` au taux comptable ${String(d.exchangeRate).replace('.', ',')}` : ' au dernier taux de la page « Taux de change »') : ''}) avec un numéro interne. Le stock n’augmente pas : il faut une réception. Le document ne sera plus modifiable.`, confirmLabel: 'Valider' })
      .subscribe((ok) => ok && this.api.post(`/purchase-invoices/${this.id()}/validate`).subscribe({ next: () => { this.toast.success('Facture validée'); this.load(); }, error: (e) => this.toast.error(errorMessage(e)) }));
  }
  remove() { confirm(this.dialog, { title: 'Supprimer', message: 'Supprimer ce brouillon ?', confirmLabel: 'Supprimer', danger: true }).subscribe((ok) => ok && this.api.delete(`/purchase-invoices/${this.id()}`).subscribe({ next: () => { this.toast.success('Supprimée'); this.router.navigate(['/purchase-invoices']); }, error: (e) => this.toast.error(errorMessage(e)) })); }
}
