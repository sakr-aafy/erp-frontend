import { DatePipe } from '@angular/common';
import { Component, computed, inject, input, output, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatPaginatorModule, PageEvent } from '@angular/material/paginator';
import { MatTableModule } from '@angular/material/table';
import { AuthService } from '../../../core/authentication/auth.service';
import { errorMessage } from '../../../core/services/api';
import { ToastService } from '../../../core/services/toast.service';
import { EmptyState } from '../../../shared/components/empty-state';
import { ExportMenu } from '../../../shared/components/export-menu';
import { Icon } from '../../../shared/components/icon';
import { Skeleton } from '../../../shared/components/skeleton';
import { Customer2 } from '../../../shared/models/api.models';
import { MoneyPipe } from '../../../shared/pipes/money.pipe';
import { openInvoiceAllocation } from '../../payments/invoice-allocation-dialog';
import { FinancialSituation } from './financial-situation';
import { METHOD_LABEL } from '../customer.labels';
import { CustomerService } from '../customer.service';
import { Api } from '../../../core/services/api.service';
import { openAllocation } from '../../payments/allocate-dialog';
import { ReceiptDialog } from '../../payments/receipt-dialog';
import { PaymentsView, UnpaidInvoice } from '../customer.types';

/** Onglet Paiements : situation financière, historique, factures impayées. L'encaissement passe par le service existant (jamais de modification directe du solde). */
@Component({
  selector: 'app-tab-payments',
  imports: [DatePipe, RouterLink, MatButtonModule, FinancialSituation, MatTableModule, MatPaginatorModule, Icon, EmptyState, ExportMenu, Skeleton, MoneyPipe],
  template: `
    @if (!v()) {<div class="card"><app-skeleton /></div>} @else {
      <div class="top"><h2>Situation financière</h2>
        <div class="acts">
          @if (canStatement()) {<app-export-menu [path]="'/customers/' + c().id + '/statement'" [params]="{}" />}
          @if (canPay()) {<button mat-flat-button color="primary" type="button" (click)="receive()"><app-icon name="add" />Nouvel encaissement</button>}
          @if (canPay() && (s()?.availableMinor ?? 0) > 0 && v()!.unpaidInvoices.length) {<button mat-stroked-button type="button" (click)="allocate()"><app-icon name="playlist_add" />Affecter un encaissement</button>}
        </div>
      </div>
      <app-financial-situation [s]="v()!.situation" />
      <p class="muted extra">Factures échues <strong [class.neg]="v()!.finance.overdueMinor > 0">{{ v()!.finance.overdueMinor | money }}</strong>@if (v()!.finance.overdueInvoices) { ({{ v()!.finance.overdueInvoices }} facture(s))} ·
        Crédit disponible <strong>{{ v()!.finance.availableCreditMinor === null ? 'Illimité' : (v()!.finance.availableCreditMinor | money) }}</strong>@if (v()!.finance.creditExceeded) { <span class="chip danger">Plafond dépassé</span>}</p>
      @if (s(); as sum) {<p class="muted counts">{{ sum.paidInvoices }} facture(s) réglée(s) · {{ sum.partialInvoices }} partiellement réglée(s) · {{ sum.unpaidInvoices }} non réglée(s)</p>}
      @if (!v()!.finance.consistent) {<p class="warn"><app-icon name="warning" />Écart entre le solde enregistré et les opérations : consultez les contrôles de cohérence (Comptabilité).</p>}

      <h3>Factures impayées</h3>
      <div class="card" style="margin-bottom:16px">
        @if (!v()!.unpaidInvoices.length) {<app-empty-state icon="check_circle" message="Aucune facture impayée." />} @else {
          <div class="table-wrap"><table mat-table class="responsive" [dataSource]="v()!.unpaidInvoices">
            <ng-container matColumnDef="n"><th mat-header-cell *matHeaderCellDef>Facture</th><td mat-cell *matCellDef="let i" data-label="Facture"><a [routerLink]="['/invoices', i.id]"><strong>{{ i.number }}</strong></a></td></ng-container>
            <ng-container matColumnDef="d"><th mat-header-cell *matHeaderCellDef>Date</th><td mat-cell *matCellDef="let i" data-label="Date">{{ i.issueDate | date: 'dd/MM/yyyy' : 'UTC' }}</td></ng-container>
            <ng-container matColumnDef="due"><th mat-header-cell *matHeaderCellDef>Prochaine échéance</th><td mat-cell *matCellDef="let i" data-label="Échéance">{{ i.nextDueDate ? (i.nextDueDate | date: 'dd/MM/yyyy' : 'UTC') : '—' }}@if (i.overdue) { <span class="chip danger">Échue</span>}</td></ng-container>
            <ng-container matColumnDef="t"><th mat-header-cell *matHeaderCellDef class="r">Total</th><td mat-cell *matCellDef="let i" class="r" data-label="Total">{{ i.totalMinor | money }}</td></ng-container>
            <ng-container matColumnDef="r"><th mat-header-cell *matHeaderCellDef class="r">Reste dû</th><td mat-cell *matCellDef="let i" class="r" data-label="Reste dû"><strong>{{ i.remainingMinor | money }}</strong></td></ng-container>
            <ng-container matColumnDef="a"><th mat-header-cell *matHeaderCellDef class="r"></th><td mat-cell *matCellDef="let i" class="r">@if (canPay()) {<button mat-stroked-button type="button" (click)="allocateTo(i)" [attr.aria-label]="'Affecter un encaissement à ' + i.number">Affecter un encaissement</button>}</td></ng-container>
            <tr mat-header-row *matHeaderRowDef="uCols"></tr><tr mat-row *matRowDef="let r; columns: uCols"></tr></table></div>}
      </div>

      <h3>Historique des paiements</h3>
      <div class="card">
        @if (!v()!.items.length) {<app-empty-state icon="payments" message="Aucun paiement enregistré." />} @else {
          <div class="table-wrap"><table mat-table class="responsive" [dataSource]="v()!.items">
            <ng-container matColumnDef="d"><th mat-header-cell *matHeaderCellDef>Date</th><td mat-cell *matCellDef="let p" data-label="Date">{{ p.paidAt | date: 'dd/MM/yyyy' : 'UTC' }}</td></ng-container>
            <ng-container matColumnDef="ref"><th mat-header-cell *matHeaderCellDef>Référence</th><td mat-cell *matCellDef="let p" data-label="Référence"><a [routerLink]="['/payments/customers', p.id]">{{ p.number ?? 'Voir' }}</a>@if (p.reference) {<br><span class="muted">{{ p.reference }}</span>}</td></ng-container>
            <ng-container matColumnDef="inv"><th mat-header-cell *matHeaderCellDef>Factures</th><td mat-cell *matCellDef="let p" data-label="Factures">@for (i of p.invoices; track $index; let last = $last) {<a [routerLink]="['/invoices', i.id]">{{ i.number }}</a>@if (!last) {, }} @empty {<span class="muted">—</span>}</td></ng-container>
            <ng-container matColumnDef="m"><th mat-header-cell *matHeaderCellDef class="r">Montant</th><td mat-cell *matCellDef="let p" class="r" data-label="Montant"><strong [class.cancelled]="p.status !== 'active'">{{ p.amountMinor | money }}</strong></td></ng-container>
            <ng-container matColumnDef="u"><th mat-header-cell *matHeaderCellDef class="r">Disponible</th><td mat-cell *matCellDef="let p" class="r" data-label="Disponible">{{ p.availableMinor ? (p.availableMinor | money) : '—' }}</td></ng-container>
            <ng-container matColumnDef="mode"><th mat-header-cell *matHeaderCellDef>Mode</th><td mat-cell *matCellDef="let p" data-label="Mode">{{ method[p.method] ?? p.method }}</td></ng-container>
            @if (v()!.canSeeAccounts) {<ng-container matColumnDef="acc"><th mat-header-cell *matHeaderCellDef>Compte</th><td mat-cell *matCellDef="let p" data-label="Compte">{{ p.account ?? '—' }}</td></ng-container>}
            <ng-container matColumnDef="s"><th mat-header-cell *matHeaderCellDef>Statut</th><td mat-cell *matCellDef="let p" data-label="Statut"><span class="chip" [class.ok]="p.status === 'active' && !pending(p)" [class.warn]="pending(p)" [class.off]="p.status !== 'active'">{{ p.status === 'rejected' ? 'Rejeté' : p.status !== 'active' ? 'Annulé' : pending(p) ? 'Chèque ' + p.chequeStatus.toLowerCase() : 'Encaissé' }}</span></td></ng-container>
            <tr mat-header-row *matHeaderRowDef="pCols()"></tr><tr mat-row *matRowDef="let r; columns: pCols()"></tr></table></div>}
        <mat-paginator [length]="v()!.total" [pageSize]="v()!.limit" [pageIndex]="v()!.page - 1" [pageSizeOptions]="[10, 20, 50]" (page)="onPage($event)" />
      </div>

      <h3>Historique des affectations</h3>
      <div class="card allocations">
        @if (!history().length) {<app-empty-state icon="playlist_add" message="Aucune affectation." />} @else {
          <div class="table-wrap"><table class="t"><thead><tr><th>Date</th><th>Encaissement</th><th>Facture</th><th class="r">Montant</th><th>État</th></tr></thead><tbody>
            @for (a of history(); track a.id) {<tr><td>{{ a.date | date: 'dd/MM/yyyy' : 'UTC' }}</td><td><a [routerLink]="['/payments/customers', a.receiptId]">{{ a.receiptNumber ?? 'Voir' }}</a></td><td><a [routerLink]="['/invoices', a.invoiceId]">{{ a.invoiceNumber }}</a></td><td class="r" [class.cancelled]="a.status !== 'active'">{{ a.amountMinor | money }}</td>
              <td><span class="chip" [class.ok]="a.status === 'active'" [class.off]="a.status !== 'active'">{{ a.status === 'active' ? 'Affectée' : 'Annulée' }}</span>@if (a.cancelReason) { <span class="muted">{{ a.cancelReason }}</span>}</td></tr>}</tbody></table></div>
          @if (historyTotal() > history().length) {<button mat-button type="button" (click)="moreHistory()">Voir plus ({{ history().length }} sur {{ historyTotal() }})</button>}}
      </div>
    }`,
  styles: `.top{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-bottom:14px}h2{margin:0;font-size:16px;font-weight:600}h3{margin:20px 0 10px;font-size:15px;font-weight:600}.acts{display:flex;gap:8px;flex-wrap:wrap}
    .neg{color:var(--danger)}.extra{margin:12px 0 0;font-size:13px}.extra strong{color:var(--text)}.extra strong.neg{color:var(--danger)}.counts{margin:4px 0 0;font-size:13px}.t td,.t th{white-space:nowrap}.cancelled{text-decoration:line-through;color:var(--muted)}.warn{display:flex;gap:8px;align-items:center;margin:12px 0 0;padding:8px 12px;background:var(--accent-50);border:1px solid var(--accent-300);border-radius:var(--r-md)}`,
})
export class TabPayments {
  c = input.required<Customer2>(); changed = output<void>();
  private svc = inject(CustomerService); private api = inject(Api); private dialog = inject(MatDialog); private toast = inject(ToastService); private auth = inject(AuthService);
  v = signal<PaymentsView | null>(null); method = METHOD_LABEL; uCols = ['n', 'd', 'due', 't', 'r', 'a'];
  canPay = computed(() => this.auth.has('invoices:update'));
  canStatement = computed(() => this.auth.has('accounting:view'));
  pCols = computed(() => ['d', 'ref', 'inv', 'm', 'u', 'mode', ...(this.v()?.canSeeAccounts ? ['acc'] : []), 's']);
  s = signal<any>(null); history = signal<any[]>([]); historyTotal = signal(0); private historyPage = 1;
  pending = (p: { status: string; chequeStatus: string | null }) => p.status === 'active' && !!p.chequeStatus && p.chequeStatus !== 'Encaissé';
  ngOnInit() { this.load(); }
  load(page = 1, limit = this.v()?.limit ?? 20) {
    const failed = (e: unknown) => this.toast.error(errorMessage(e));
    this.svc.payments(this.c().id, page, limit).subscribe({ next: (r) => this.v.set(r), error: failed });
    this.api.get('/customer-receipts/summary', { customerId: this.c().id }).subscribe({ next: (r) => this.s.set(r), error: failed });
    this.historyPage = 1; this.api.get('/customer-receipts/allocations', { customerId: this.c().id, page: 1, limit: 10 }).subscribe({ next: (r) => { this.history.set(r.items); this.historyTotal.set(r.total); }, error: failed });
  }
  moreHistory() { this.api.get('/customer-receipts/allocations', { customerId: this.c().id, page: ++this.historyPage, limit: 10 }).subscribe({ next: (r) => this.history.update((h) => [...h, ...r.items]), error: (e) => this.toast.error(errorMessage(e)) }); }
  /** Client préselectionné. */
  receive() { this.dialog.open(ReceiptDialog, { data: { customerId: this.c().id, customerName: this.c().name }, maxWidth: '96vw' }).afterClosed().subscribe((r) => { if (r) { this.toast.success(`Encaissement ${r.number} enregistré`); this.load(1); this.changed.emit(); } }); }
  allocate() { openAllocation(this.dialog, { kind: 'customer', partyId: this.c().id, partyName: this.c().name }).subscribe((r) => { if (r) { this.toast.success('Affectation enregistrée'); this.load(1); this.changed.emit(); } }); }
  onPage(e: PageEvent) { this.load(e.pageIndex + 1, e.pageSize); }
  /** Utilise de l'argent déjà reçu : aucun nouvel encaissement n'est créé. */
  allocateTo(i: UnpaidInvoice) {
    openInvoiceAllocation(this.dialog, i.id).subscribe((r) => { if (!r) return; if (r.invoice) this.toast.success('Affectation enregistrée'); this.load(1); this.changed.emit(); });
  }
}
