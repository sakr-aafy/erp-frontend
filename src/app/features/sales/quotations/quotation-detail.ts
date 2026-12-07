import { DatePipe } from '@angular/common';
import { PdfButtons } from '../../../shared/components/pdf-buttons';
import { Component, computed, effect, inject, input, signal } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { AuthService } from '../../../core/authentication/auth.service';
import { errorMessage } from '../../../core/services/api';
import { ToastService } from '../../../core/services/toast.service';
import { DocumentCards, DocumentHeader, PartyLink } from '../../../shared/components/documents';
import { Icon } from '../../../shared/components/icon';
import { Skeleton } from '../../../shared/components/skeleton';
import { salesCards } from '../sales-cards';
import { MoneyPipe } from '../../../shared/pipes/money.pipe';
import { DocLine, QUOTATION_STATUS_STYLE, SalesDoc, STATUS_LABELS } from '../sales.models';
import { SalesService } from '../sales.service';
import { QuotationActions } from './quotation-actions.service';
import { QuotationActivityTab } from './quotation-activity';
import { QuotationCommentsTab } from './quotation-comments';
import { QuotationDocumentsTab } from './quotation-documents';
import { QuotationVersionsTab } from './quotation-versions';
import { QtyPipe } from '../../../shared/pipes/quantity.pipe';
import { RelatedDocuments } from '../cycle/related-documents';

type Tab = 'details' | 'versions' | 'documents' | 'comments' | 'activity';
const TABS: { id: Tab; label: string; icon: string }[] = [
  { id: 'details', label: 'Détails', icon: 'description' }, { id: 'versions', label: 'Versions', icon: 'layers' }, { id: 'documents', label: 'Documents', icon: 'folder' },
  { id: 'comments', label: 'Commentaires', icon: 'chat' }, { id: 'activity', label: 'Activités', icon: 'history' },
];

/** Fiche détaillée d'un devis : en-tête (client, dates, version, statut, montant TTC, actions) et cinq onglets. */
@Component({
  selector: 'app-quotation-detail',
  imports: [PdfButtons, RelatedDocuments, QtyPipe, DatePipe, RouterLink, MatButtonModule, Icon, Skeleton, MoneyPipe, DocumentHeader, DocumentCards, PartyLink, QuotationActivityTab, QuotationVersionsTab, QuotationDocumentsTab, QuotationCommentsTab],
  template: `
    <div class="page">
      @if (!d()) {<div class="card"><app-skeleton /></div>} @else {
        <app-document-header icon="request_quote" [heading]="'Devis ' + d()!.number" backLink="/quotations" backLabel="Retour aux devis">
          <div docChips><span class="chip status-chip {{ style().chip }}"><app-icon [name]="style().icon" />{{ label(d()!.status) }}</span><span class="chip off version">Version {{ d()!.version }}</span></div>
          <div docSub><app-party-link kind="customers" [id]="d()!.customerId" [name]="d()!.customer.name" [available]="d()!.party?.available !== false" />
            <span>Créé le {{ d()!.issueDate | date: 'dd/MM/yyyy' : 'UTC' }}</span><span>Valable jusqu’au {{ d()!.validUntil | date: 'dd/MM/yyyy' : 'UTC' }}</span></div>
          <div docAmount class="amount"><span class="muted">Montant TTC</span><strong>{{ d()!.totals.totalTtcMinor | money }}</strong></div>
          <div docActions class="acts">
            <app-pdf-buttons [path]="'/quotations/' + d()!.id + '/pdf'" [name]="d()!.number + '.pdf'" />
            @for (a of list(); track a.key) {
              @if (a.key === 'edit') {<a mat-stroked-button [routerLink]="['edit']"><app-icon name="edit" />Modifier</a>}
              @else if (a.primary) {<button mat-flat-button color="primary" type="button" (click)="a.run()"><app-icon [name]="a.icon" />{{ a.label }}</button>}
              @else {<button mat-stroked-button type="button" [class.danger]="a.danger" (click)="a.run()"><app-icon [name]="a.icon" />{{ a.label }}</button>}
            }
          </div>
        </app-document-header>

        @if (note(); as n) {<p class="banner {{ d()!.status }}" role="status"><app-icon [name]="style().icon" /><span>{{ n }}</span></p>}
        @if (links().length) {<div class="links">@for (l of links(); track l.label) {<a [routerLink]="l.link"><app-icon name="open_in_new" />{{ l.label }}</a>}</div>}

        <nav class="tabs" role="tablist" aria-label="Sections du devis">
          @for (t of tabs; track t.id) {<button type="button" role="tab" class="tab" [class.on]="tab() === t.id" [attr.aria-selected]="tab() === t.id" (click)="go(t.id)"><app-icon [name]="t.icon" />{{ t.label }}</button>}
        </nav>

        <div class="panel" role="tabpanel">
          @if (tab() === 'activity') {@for (v of [reloads()]; track v) {<app-quotation-activity [id]="d()!.id" />}}
          @else if (tab() === 'versions') {@for (v of [reloads()]; track v) {<app-quotation-versions [id]="d()!.id" [number]="d()!.number!" />}}
          @else if (tab() === 'documents') {@for (v of [reloads()]; track v) {<app-quotation-documents [id]="d()!.id" [version]="d()!.version ?? 1" />}}
          @else if (tab() === 'comments') {<app-quotation-comments [id]="d()!.id" />}
          @else {
            <app-document-cards [cards]="cards()" />

            <section class="card articles"><div class="table-wrap"><table class="lines">
              <thead><tr><th>Pos.</th><th>Référence</th><th>Désignation</th><th class="r">Qté</th><th class="r">P.U. HT</th><th class="r">Rem.%</th><th class="r">TVA</th><th class="r">Total HT</th></tr></thead>
              <tbody>@for (l of d()!.lines; track l.id) {<tr><td class="pos" data-label="Pos.">{{ l.position }}</td><td class="ref" data-label="Référence">{{ l.reference || '—' }}</td><td class="des" data-label="Désignation">{{ l.designation }}@if (l.description) {<br><small class="muted">{{ l.description }}</small>}</td>
                <td class="r" data-label="Qté">{{ l.quantity | qty }} {{ l.unit }}</td><td class="r" data-label="P.U. HT">{{ l.unitPriceMinor | money }}</td><td class="r" data-label="Rem.%">{{ l.discountPct ? (l.discountPct | qty) + ' %' : '—' }}</td><td class="r" data-label="TVA">{{ vatText(l.vat) }}</td>
                <td class="r" data-label="Total HT"><strong>{{ l.netHtMinor | money }}</strong>@if (delivered(l)) {<br><small class="muted">livré {{ l.deliveredQty | qty }}</small>}</td></tr>}</tbody></table></div></section>

            <div class="bottom">
              @if (d()!.notes || d()!.terms) {<section class="card notes"><h3>Notes et conditions commerciales</h3>@if (d()!.notes) {<p class="pre">{{ d()!.notes }}</p>}@if (d()!.terms) {<p class="muted pre">Conditions : {{ d()!.terms }}</p>}</section>}
              <section class="card totals"><h3>Récapitulatif</h3>
                @if (d()!.totals.lineDiscountsMinor + d()!.totals.globalDiscountMinor > 0) {<div><span>Total brut</span><span>{{ d()!.totals.grossMinor | money }}</span></div>}
                @if (d()!.totals.lineDiscountsMinor) {<div><span>Remises sur les lignes</span><span>- {{ d()!.totals.lineDiscountsMinor | money }}</span></div>}
                @if (d()!.syncDiscountPct) {<div class="s"><span>Remise globale de {{ d()!.syncDiscountPct | qty }} % appliquée à chaque article (comprise ci-dessus)</span></div>}
                @if (d()!.totals.globalDiscountMinor) {<div><span>{{ d()!.globalDiscountPct ? 'Remise globale (' + (d()!.globalDiscountPct | qty) + ' %, ancienne règle)' : 'Remise supplémentaire' }}</span><span>- {{ d()!.totals.globalDiscountMinor | money }}</span></div>}
                <div class="b"><span>Total HT</span><span>{{ d()!.totals.totalHtMinor | money }}</span></div>
                @for (g of d()!.totals.vatGroups; track g.vatCode) {<div class="s"><span>{{ g.regime === 'taxable' ? 'TVA ' + g.ratePct + ' %' : g.vatCode + ' (' + vatText(g) + ')' }} — base {{ g.baseMinor | money }}</span><span>{{ g.vatMinor | money }}</span></div>}
                <div><span>Total TVA</span><span>{{ d()!.totals.totalVatMinor | money }}</span></div>
                <div class="b ttc"><span>Total TTC</span><span>{{ d()!.totals.totalTtcMinor | money }}</span></div>
                @if (d()!.stamp) {<div><span>Timbre fiscal</span><span>{{ d()!.totals.stampMinor | money }}</span></div>}
                @if (d()!.withholding) {<div><span>Retenue à la source ({{ d()!.withholding!.ratePct }} %)</span><span>- {{ d()!.totals.withholdingMinor | money }}</span></div>}
                @if (d()!.stamp || d()!.withholding) {<div class="b"><span>Net à payer</span><span>{{ d()!.totals.totalPayableMinor | money }}</span></div>}
              </section>
            </div>
            <app-related-documents type="quotation" [id]="d()!.id" [history]="false" [refresh]="reloads()" />
          }
        </div>
      }
    </div>`,
  styles: `.banner{display:flex;gap:10px;align-items:flex-start;margin:12px 0 0;padding:10px 14px;border-radius:var(--r-md);border:1px solid var(--brand-200);background:var(--brand-50)}.banner.expired,.banner.draft{border-color:var(--accent-300);background:var(--accent-50)}.banner.refused{border-color:var(--danger-200);background:var(--danger-50)}
    .links{display:flex;gap:16px;flex-wrap:wrap;margin-top:12px}.links a{display:inline-flex;gap:6px;align-items:center;color:var(--brand)}
    .tabs{display:flex;gap:6px;flex-wrap:wrap;margin:16px 0}.tab{display:inline-flex;align-items:center;gap:8px;padding:8px 16px;border:1px solid var(--border-strong);border-radius:999px;background:var(--surface);color:var(--text-2);font:inherit;font-size:14px;font-weight:500;cursor:pointer;transition:all var(--t-fast) var(--ease)}
    .tab:hover{border-color:var(--brand);color:var(--brand)}.tab:focus-visible{outline:none;box-shadow:var(--ring)}.tab.on{background:var(--brand);border-color:var(--brand);color:#fff}.tab app-icon{--icon-size:1rem}
    h3{margin:0 0 8px;font-size:14px;font-weight:600}.pre{margin:0;white-space:pre-wrap}
    .lines{width:100%;border-collapse:collapse;min-width:760px}.lines th,.lines td{padding:10px 8px;border-bottom:1px solid var(--border);text-align:left;vertical-align:top}.lines th{color:var(--muted);font-weight:600;font-size:12px;white-space:nowrap}.r{text-align:right!important;font-variant-numeric:tabular-nums}.pos{font-weight:600}.ref{color:var(--brand);overflow-wrap:anywhere}.des{min-width:200px;overflow-wrap:anywhere}td.r{white-space:nowrap}
    .bottom{display:flex;gap:16px;flex-wrap:wrap;margin-top:16px;align-items:flex-start;justify-content:flex-end}.notes{flex:1;min-width:260px}.totals{width:420px;max-width:100%}.totals div{display:flex;justify-content:space-between;gap:12px;padding:3px 0}.totals .b{font-weight:600;border-top:1px solid var(--border);margin-top:4px;padding-top:6px}.totals .s{font-size:13px;color:var(--muted)}.ttc{font-size:16px;color:var(--brand)}
    @media (max-width:720px){.lines{min-width:0}.lines thead{display:none}.lines,.lines tbody,.lines tr{display:block}.lines tr{border:1px solid var(--border);border-radius:var(--r-md);margin-bottom:10px;padding:6px 0}.lines td{display:flex;justify-content:space-between;gap:16px;border:0;padding:3px 14px;text-align:right!important;min-width:0;white-space:normal}.lines td::before{content:attr(data-label);color:var(--muted);font-size:12px;font-weight:600;flex:none;text-align:left}}`,
})
export class QuotationDetail {
  id = input.required<string>();
  private svc = inject(SalesService); private toast = inject(ToastService); private router = inject(Router); private route = inject(ActivatedRoute); private auth = inject(AuthService);
  actions = inject(QuotationActions);
  d = signal<SalesDoc | null>(null); tab = signal<Tab>('details'); tabs = TABS;
  /** Recharge les onglets après une action. */
  reloads = signal(0);
  label = (s: string) => STATUS_LABELS[s] ?? s; style = () => QUOTATION_STATUS_STYLE[this.d()!.status]!;
  list = computed(() => { const d = this.d(); return d ? this.actions.list(d, () => this.load()) : []; });
  vatText = (v: { regime: string; ratePct?: number }) => (v.regime === 'taxable' ? `${v.ratePct} %` : ({ zero: '0 %', exempt: 'exonéré', suspended: 'suspension' } as Record<string, string>)[v.regime]);
  delivered = (l: DocLine) => (l.deliveredQty ?? 0) > 0 && l.kind !== 'service';
  cards = computed(() => { const d = this.d(); return d ? salesCards(d, 'quotations', this.auth.has('customers:view')) : []; });
  /** Résumé de la dernière étape : envoi, décision ou expiration. */
  note = computed(() => {
    const d = this.d(); if (!d) return '';
    const on = (x?: string | null) => (x ? new Date(x).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' }) : '');
    const by = (u?: string | null) => (u ? ` par ${u}` : '');
    switch (d.status) {
      case 'draft': return (d.version ?? 1) > 1 ? `Brouillon de la version ${d.version}. Les versions précédentes sont conservées ; elles ne peuvent plus être acceptées tant que ce brouillon existe.` : '';
      case 'sent': return `Version ${d.version} envoyée le ${on(d.sentAt)}${by(d.sentBy)}${d.sentMethodLabel ? ` — ${d.sentMethodLabel}` : ''}${d.sentTo ? ` à ${d.sentTo}` : ''}. Pour la réviser, créez une nouvelle version.`;
      case 'accepted': return `Version ${d.acceptedVersion ?? d.version} acceptée le ${on(d.acceptedAt)}${by(d.acceptedBy)}${d.acceptanceNote ? ` — ${d.acceptanceNote}` : ''}. Elle est figée ; pour une modification, dupliquez le devis (nouveau numéro).`;
      case 'refused': return `Refusé le ${on(d.refusedAt)}${by(d.refusedBy)}${d.refusalReason ? ` — ${d.refusalReason}` : ''}.`;
      case 'expired': return 'La date de validité est dépassée sans décision du client. Créez une nouvelle version pour la proposer à nouveau.';
      case 'cancelled': return `Annulé${d.cancelledAt ? ` le ${on(d.cancelledAt)}` : ''}${d.cancelReason ? ` — ${d.cancelReason}` : ''}. Vous pouvez le dupliquer.`;
      default: return '';
    }
  });
  links = computed(() => {
    const d = this.d(); if (!d) return [] as { label: string; link: string[] }[];
    return [d.proformaId && { label: 'Proforma générée', link: ['/proformas', d.proformaId] }, d.invoiceId && { label: 'Facture liée', link: ['/invoices', d.invoiceId] }, d.duplicatedFromId && { label: 'Devis d’origine', link: ['/quotations', d.duplicatedFromId] }]
      .filter((x): x is { label: string; link: string[] } => !!x);
  });

  constructor() {
    this.route.queryParamMap.subscribe((q) => this.tab.set(TABS.find((t) => t.id === q.get('tab'))?.id ?? 'details'));
    effect(() => { this.id(); this.d.set(null); this.load(); });
  }
  load() {
    this.svc.get('quotations', this.id()).subscribe({ next: (d) => { this.d.set(d); this.reloads.update((v) => v + 1); }, error: (e) => { this.toast.error(errorMessage(e)); this.router.navigateByUrl('/quotations'); } });
  }
  go(t: Tab) { this.router.navigate([], { relativeTo: this.route, queryParams: { tab: t === 'details' ? null : t }, queryParamsHandling: 'merge', replaceUrl: true }); }
}
