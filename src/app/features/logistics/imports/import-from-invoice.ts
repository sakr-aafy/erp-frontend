import { DatePipe } from '@angular/common';
import { Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormBuilder, FormControl, ReactiveFormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { MatAutocompleteModule } from '@angular/material/autocomplete';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { debounceTime, switchMap } from 'rxjs';
import { Api } from '../../../core/services/api.service';
import { errorMessage } from '../../../core/services/api';
import { ReferenceDataService } from '../../../core/services/reference-data.service';
import { ToastService } from '../../../core/services/toast.service';
import { Icon } from '../../../shared/components/icon';
import { PageHeader } from '../../../shared/components/page-header';
import { Skeleton } from '../../../shared/components/skeleton';
import { AmountPipe, RatePipe } from '../../../shared/pipes/money.pipe';
import { QtyPipe } from '../../../shared/pipes/quantity.pipe';

interface Candidate { id: string; number: string | null; supplierInvoiceNumber: string; supplierName: string; invoiceDate: string; currency: string | null; totalTtcMinor: number }
interface Source {
  invoice: { id: string; number: string | null; supplierInvoiceNumber: string; supplierName: string; currency: string; invoiceDate: string; exchangeRate: number | null; totalHtMinor: number; goodsHtMinor: number };
  orders: { id: string; number: string; orderDate: string }[]; orderDate: string | null; reference: string | null;
  receipts: { id: string; number: string; receiptDate: string; status: string; warehouse: string; orderNumber: string | null; acceptedQty: number; pendingQty: number }[];
  lines: { sourceInvoiceLineId: string; reference: string; designation: string; unit: string | null; quantity: number; receivedQty: number; remainingQty: number; unitPriceMinor: number; discountPct: number; netHtMinor: number; serials: string[]; customs: { tnHsCode: string | null; originCountry: string | null } }[];
  blockers: { message: string }[]; warnings: { message: string }[];
}

/** Nouveau dossier d'importation : tout part d'une facture d'achat importée ; seules les informations absentes se saisissent. */
@Component({
  selector: 'app-import-from-invoice',
  imports: [ReactiveFormsModule, RouterLink, DatePipe, AmountPipe, RatePipe, QtyPipe, MatAutocompleteModule, MatButtonModule, MatFormFieldModule, MatInputModule, Icon, PageHeader, Skeleton],
  template: `
    <div class="page"><app-page-header title="Nouveau dossier d’importation" subtitle="Choisissez la facture d’achat : fournisseur, devise, articles et réceptions sont repris automatiquement. Aucune dette ni entrée en stock n’est créée." />
      @if (error()) {<div class="card err" role="alert">{{ error() }}</div>}

      <section class="card sec" data-section="invoice"><h3>1. Facture d’achat source</h3>
        <mat-form-field appearance="outline" class="pick"><mat-label>Facture d’achat</mat-label><app-icon matPrefix name="search" />
          <input matInput required [formControl]="search" [matAutocomplete]="auto" placeholder="N° interne, référence fournisseur, fournisseur ou date" (focus)="search.updateValueAndValidity()" (click)="search.updateValueAndValidity()" />
          <mat-autocomplete #auto="matAutocomplete" [displayWith]="show" panelWidth="min(560px, calc(100vw - 48px))" (optionSelected)="pick($event.option.value)">
            @for (c of options(); track c.id) {<mat-option [value]="c"><span class="opt"><span><strong>{{ c.number }}</strong> · {{ c.supplierInvoiceNumber }}<small>{{ c.supplierName }} — {{ c.invoiceDate | date: 'dd/MM/yyyy' : 'UTC' }}</small></span><span class="amount">{{ c.totalTtcMinor | amount: c.currency }}</span></span></mat-option>}
            @if (searched() && !options().length) {<mat-option disabled>Aucune facture d’importation disponible</mat-option>}
          </mat-autocomplete>
          <mat-hint>Factures importées, validées et sans dossier</mat-hint></mat-form-field>
        @if (source(); as s) {
          <dl class="facts">
            <div><dt>N° facture fournisseur</dt><dd>{{ s.invoice.supplierInvoiceNumber }} <small>({{ s.invoice.number }})</small></dd></div>
            <div><dt>Fournisseur</dt><dd>{{ s.invoice.supplierName }}</dd></div>
            <div><dt>Devise</dt><dd>{{ s.invoice.currency }}</dd></div>
            <div><dt>Date de facture</dt><dd>{{ s.invoice.invoiceDate | date: 'dd/MM/yyyy' : 'UTC' }}</dd></div>
            <div><dt>Commande associée</dt><dd>@for (o of s.orders; track o.id) {<a [routerLink]="['/purchase-orders', o.id]" target="_blank">{{ o.number }}</a> <small>du {{ o.orderDate | date: 'dd/MM/yyyy' : 'UTC' }}</small> } @empty {Aucune}</dd></div>
            <div><dt>Taux de change</dt><dd>{{ s.invoice.exchangeRate ? '1 ' + s.invoice.currency + ' = ' + (s.invoice.exchangeRate | rate) + ' ' + ref.baseCurrency() : 'Absent de la facture' }}</dd></div>
            <div><dt>Montant d’achat HT</dt><dd>{{ s.invoice.totalHtMinor | amount: s.invoice.currency }}</dd></div>
          </dl>}
        @if (loading()) {<app-skeleton />}
      </section>

      @if (source(); as s) {
        @for (b of s.blockers; track $index) {<div class="card err" role="alert">{{ b.message }}</div>}
        @if (s.warnings.length) {<div class="card warn sec">@for (w of s.warnings; track $index) {<p>{{ w.message }}</p>}</div>}

        <section class="card sec" data-section="receipts"><h3>2. Réceptions associées</h3>
          @if (!s.receipts.length) {<p class="muted">Aucune réception associée pour le moment.</p>}
          @else {<div class="table-wrap"><table class="t"><thead><tr><th>N° réception</th><th>Date</th><th>Commande</th><th>Entrepôt</th><th class="r">Quantité acceptée</th><th>État</th></tr></thead>
            <tbody>@for (r of s.receipts; track r.id) {<tr><td><a [routerLink]="['/goods-receipts', r.id]" target="_blank">{{ r.number }}</a></td><td>{{ r.receiptDate | date: 'dd/MM/yyyy' : 'UTC' }}</td><td>{{ r.orderNumber ?? '—' }}</td><td>{{ r.warehouse }}</td>
              <td class="r">{{ r.acceptedQty | qty }}@if (r.pendingQty) {<small>{{ r.pendingQty | qty }} en attente</small>}</td><td><span class="chip" [class.ok]="r.status === 'validated'" [class.off]="r.status !== 'validated'">{{ r.status === 'validated' ? 'Validée' : 'Brouillon' }}</span></td></tr>}</tbody></table></div>}
        </section>

        <section class="card sec" data-section="lines"><h3>3. Articles importés</h3>
          <div class="table-wrap"><table class="t"><thead><tr><th>Article</th><th>Unité</th><th class="r">Facturée</th><th class="r">Reçue</th><th class="r">Restante</th><th class="r">P.U. HT ({{ s.invoice.currency }})</th><th class="r">Rem. %</th><th class="r">Net HT</th><th>N° de série reçus</th><th>Douane</th></tr></thead>
            <tbody>@for (l of s.lines; track l.sourceInvoiceLineId) {<tr><td><strong>{{ l.reference }}</strong><small>{{ l.designation }}</small></td><td>{{ l.unit ?? '—' }}</td><td class="r">{{ l.quantity | qty }}</td><td class="r">{{ l.receivedQty | qty }}</td><td class="r">{{ l.remainingQty | qty }}</td>
              <td class="r">{{ l.unitPriceMinor | amount: s.invoice.currency }}</td><td class="r">{{ l.discountPct }}</td><td class="r">{{ l.netHtMinor | amount: s.invoice.currency }}</td><td>{{ l.serials.join(', ') || '—' }}</td><td>{{ l.customs.tnHsCode ?? '—' }}@if (l.customs.originCountry) {<small>{{ l.customs.originCountry }}</small>}</td></tr>}</tbody></table></div>
        </section>

        <form [formGroup]="form" (ngSubmit)="save()">
          <section class="card sec" data-section="info"><h3>4. Informations complémentaires</h3><div class="form-grid">
            @if (!s.orderDate) {<mat-form-field appearance="outline"><mat-label>Date de commande</mat-label><input matInput type="date" required formControlName="orderDate" /><mat-hint>Aucune commande liée : à saisir</mat-hint></mat-form-field>}
            @if (!s.invoice.exchangeRate) {<mat-form-field appearance="outline"><mat-label>Taux de change réel</mat-label><input matInput type="number" min="0" step="0.000001" required formControlName="rate" /></mat-form-field>}
            <mat-form-field appearance="outline"><mat-label>Référence (commande, proforma…)</mat-label><input matInput formControlName="reference" maxlength="80" /></mat-form-field>
            <mat-form-field appearance="outline"><mat-label>Pays d’origine</mat-label><input matInput formControlName="originCountry" maxlength="60" /></mat-form-field>
            <mat-form-field appearance="outline"><mat-label>Pays d’expédition</mat-label><input matInput formControlName="shippingCountry" maxlength="60" /></mat-form-field>
            <mat-form-field appearance="outline"><mat-label>Arrivée prévue</mat-label><input matInput type="date" formControlName="arrivalDate" /></mat-form-field></div>
            <mat-form-field appearance="outline" class="wide"><mat-label>Notes</mat-label><textarea matInput rows="2" formControlName="notes"></textarea></mat-form-field></section>
          <div class="toolbar-row"><span class="spacer"></span><a mat-button routerLink="/imports">Annuler</a><button mat-flat-button color="primary" [disabled]="saving() || !!s.blockers.length">Créer le dossier d’importation</button></div>
        </form>
      } @else {<div class="toolbar-row"><span class="spacer"></span><a mat-button routerLink="/imports">Annuler</a><button mat-flat-button color="primary" type="button" disabled>Créer le dossier d’importation</button></div>}
    </div>`,
  styles: `.sec{margin-bottom:16px}.pick,.wide{width:100%}.pick{max-width:640px}.err{color:var(--danger);margin-bottom:16px}.warn p{margin:0}.warn p+p{margin-top:6px}
    .opt{display:flex;justify-content:space-between;gap:16px;align-items:center;width:100%}.opt small{display:block;color:var(--muted)}.amount{white-space:nowrap;font-variant-numeric:tabular-nums}
    .facts{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:14px 20px;margin:20px 0 0}.facts dt{font-size:12px;color:var(--muted)}.facts dd{margin:2px 0 0;font-weight:600}.facts small{font-weight:400;color:var(--muted)}
    table.t{width:100%;min-width:720px;border-collapse:collapse}.t th,.t td{padding:8px;border-bottom:1px solid var(--border);text-align:left;vertical-align:top}.t th{font-size:12px;color:var(--muted);text-transform:uppercase}.t .r{text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums}td small{display:block;color:var(--muted)}`,
})
export class ImportFromInvoice {
  private api = inject(Api); private router = inject(Router); private toast = inject(ToastService); private destroy = inject(DestroyRef); ref = inject(ReferenceDataService);
  /** Depuis la fiche d'un fournisseur étranger : la recherche est limitée à ses factures. */
  private supplierId = inject(ActivatedRoute).snapshot.queryParamMap.get('supplierId');
  search = new FormControl<string | Candidate>('', { nonNullable: true }); options = signal<Candidate[]>([]); searched = signal(false);
  source = signal<Source | null>(null); loading = signal(false); saving = signal(false); error = signal('');
  form = inject(FormBuilder).nonNullable.group({ orderDate: [''], rate: [null as number | null], reference: [''], originCountry: [''], shippingCountry: [''], arrivalDate: [''], notes: [''] });
  show = (c: Candidate | string | null) => (typeof c === 'string' ? c : c ? `${c.number} — ${c.supplierName}` : '');

  constructor() {
    this.ref.load$().subscribe();
    this.search.valueChanges.pipe(debounceTime(200), switchMap((v) => this.api.get<{ items: Candidate[] }>('/imports/invoice-candidates', { ...(typeof v === 'string' && v.trim() && { q: v.trim() }), ...(this.supplierId && { supplierId: this.supplierId }) })), takeUntilDestroyed(this.destroy))
      .subscribe({ next: (r) => { this.options.set(r.items); this.searched.set(true); }, error: (e) => this.error.set(errorMessage(e)) });
  }
  pick(c: Candidate) {
    this.error.set(''); this.source.set(null); this.loading.set(true);
    this.api.get<Source>(`/imports/invoice-source/${c.id}`).subscribe({ next: (s) => { this.loading.set(false); this.source.set(s); this.form.reset(); this.form.controls.reference.setValue(s.reference ?? ''); }, error: (e) => { this.loading.set(false); this.error.set(errorMessage(e)); } });
  }
  save() {
    const s = this.source(); if (!s || s.blockers.length) return; this.error.set(''); const v = this.form.getRawValue();
    if (!s.orderDate && !v.orderDate) { this.error.set('Saisissez la date de commande.'); return; }
    if (!s.invoice.exchangeRate && !v.rate) { this.error.set('Saisissez le taux de change réel.'); return; }
    this.saving.set(true);
    const body = { purchaseInvoiceId: s.invoice.id, ...(!s.orderDate && { orderDate: v.orderDate }), ...(!s.invoice.exchangeRate && { exchangeRate: Number(v.rate) }), reference: v.reference || undefined, originCountry: v.originCountry || undefined, shippingCountry: v.shippingCountry || undefined, arrivalDate: v.arrivalDate || undefined, notes: v.notes || undefined };
    this.api.post<{ id: string }>('/imports/from-invoice', body).subscribe({ next: (f) => { this.toast.success('Dossier créé'); this.router.navigate(['/imports', f.id]); }, error: (e) => { this.error.set(errorMessage(e)); this.saving.set(false); } });
  }
}
