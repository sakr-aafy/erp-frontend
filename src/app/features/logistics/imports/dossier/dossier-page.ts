import { DatePipe } from '@angular/common';
import { Component, computed, effect, inject, input, output, signal } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { Api } from '../../../../core/services/api.service';
import { AuthService } from '../../../../core/authentication/auth.service';
import { errorMessage } from '../../../../core/services/api';
import { ReferenceDataService } from '../../../../core/services/reference-data.service';
import { ToastService } from '../../../../core/services/toast.service';
import { confirm } from '../../../../shared/components/confirm-dialog';
import { EmptyState } from '../../../../shared/components/empty-state';
import { Icon } from '../../../../shared/components/icon';
import { PageHeader } from '../../../../shared/components/page-header';
import { PartyLink } from '../../../../shared/components/documents';
import { prompt } from '../../../../shared/components/prompt-dialog';
import { Skeleton } from '../../../../shared/components/skeleton';
import { AmountPipe, MoneyPipe } from '../../../../shared/pipes/money.pipe';
import { QtyPipe } from '../../../../shared/pipes/quantity.pipe';
import { DossierInfo, DossierItems } from './dossier-data';
import { DossierCustoms } from './dossier-customs';
import { DossierDocuments } from './dossier-documents';
import { DossierFees, FinalizeDialog } from './dossier-fees';
import { DossierFinance } from './dossier-finance';
import { ACTIONS, COST_BASIS, DOSSIER_STYLES, IMPORT_STATUS, NEXT_STATUS } from './dossier.shared';

const TABS = [{ key: 'summary', label: 'Résumé', icon: 'summarize' }, { key: 'info', label: 'Informations', icon: 'info' }, { key: 'items', label: 'Articles et machines', icon: 'precision_manufacturing' }, { key: 'logistics', label: 'Logistique et douane', icon: 'local_shipping' }, { key: 'customs', label: 'Calcul de dédouanement', icon: 'account_balance' },
  { key: 'finance', label: 'Factures et paiements', icon: 'receipt_long' }, { key: 'fees', label: 'Frais et coût de revient', icon: 'calculate' }, { key: 'documents', label: 'Documents', icon: 'description' }, { key: 'activities', label: 'Activités', icon: 'history' }];

/** Fiche d'un dossier d'importation (nouveau suivi). */
@Component({
  selector: 'app-dossier-page',
  imports: [AmountPipe, MoneyPipe, QtyPipe, DatePipe, RouterLink, MatButtonModule, Icon, PageHeader, PartyLink, Skeleton, EmptyState, DossierInfo, DossierItems, DossierFinance, DossierFees, DossierDocuments, DossierCustoms],
  template: `
    <div class="page">
      <app-page-header [title]="'Dossier d’importation ' + file().number">
        <p headerSub class="muted head-sub"><app-party-link kind="suppliers" [id]="file().supplierId" [name]="file().supplier?.name" /> — {{ file().currency }}</p>
        @if (file().editableLines && auth.has('imports:update')) {<a mat-stroked-button routerLink="edit"><app-icon name="edit" />Modifier</a>}
        @if (file().status === 'draft' && auth.has('imports:delete')) {<button mat-stroked-button color="warn" type="button" (click)="remove()"><app-icon name="delete" />Supprimer</button>}
        @if (!['finalized', 'cancelled'].includes(file().status) && auth.has('imports:update')) {<button mat-stroked-button color="warn" type="button" (click)="cancel()"><app-icon name="cancel" />Annuler le dossier</button>}
        @if (next() && auth.has('imports:update')) {<button mat-stroked-button type="button" (click)="advance()"><app-icon name="arrow_forward" />Passer à « {{ statusLabel[next()!] }} »</button>}
        @if (view(); as v) {
          @if (canFinalize() && !['finalized', 'cancelled'].includes(file().status)) {<button mat-flat-button color="primary" type="button" (click)="finalize(false)"><app-icon name="lock" />Finaliser le coût de revient</button>}
          @if (canFinalize() && v.pendingFees) {<button mat-flat-button color="primary" type="button" (click)="finalize(true)"><app-icon name="sync_alt" />Régulariser ({{ v.pendingFees }} frais)</button>}}
      </app-page-header>
      <p class="status-row"><span class="chip" [class.ok]="file().status === 'finalized'" [class.off]="file().status === 'cancelled'">{{ statusLabel[file().status] }}</span>
        @if (view(); as v) {<span [class]="'chip ' + basis()!.chip">{{ basis()!.label }}</span>@if (v.version) {<span class="muted">version {{ v.version }} du {{ v.finalizedAt | date: 'dd/MM/yyyy' }}</span>}}
        <span class="muted">commande du {{ file().orderDate | date: 'dd/MM/yyyy' : 'UTC' }}</span></p>
      @if (view()?.pendingFees) {<div class="card warn sec" role="status">{{ view().pendingFees }} frais saisi(s) après la finalisation : le coût affiché les inclut, le stock et les machines ne changeront qu’à la régularisation.</div>}
      <nav class="tabs" role="tablist" aria-label="Sections du dossier">@for (t of tabs; track t.key) {<button type="button" role="tab" class="tab" [class.on]="tab() === t.key" [attr.aria-selected]="tab() === t.key" (click)="go(t.key)"><app-icon [name]="t.icon" />{{ t.label }}</button>}</nav>

      @if (!view()) {<div class="card"><app-skeleton /></div>} @else {
        @switch (tab()) {
          @case ('info') {<app-dossier-info section="general" [fileId]="file().id" [file]="file()" [view]="view()" (changed)="reload()" />}
          @case ('logistics') {<app-dossier-info section="logistics" [fileId]="file().id" [file]="file()" [view]="view()" (changed)="reload()" />}
          @case ('customs') {<app-dossier-customs [fileId]="file().id" [file]="file()" (changed)="reload()" />}
          @case ('items') {<app-dossier-items [fileId]="file().id" [file]="file()" [view]="view()" (changed)="reload()" />}
          @case ('finance') {<app-dossier-finance [fileId]="file().id" [file]="file()" [view]="view()" [baseCurrency]="ref.baseCurrency()" (changed)="reload()" />}
          @case ('fees') {<app-dossier-fees [fileId]="file().id" [file]="file()" [view]="view()" (changed)="reload()" />}
          @case ('documents') {<app-dossier-documents [fileId]="file().id" [file]="file()" [view]="view()" (changed)="reload()" />}
          @case ('activities') {<div class="card sec"><h3>Activités</h3>@if (!activities().length) {<app-empty-state icon="history" message="Aucune activité enregistrée." />}
            @else {<ul class="log">@for (a of activities(); track $index) {<li><span>{{ a.at | date: 'dd/MM/yyyy HH:mm' }}</span><strong>{{ actions[a.action] ?? a.action }}</strong><span class="muted">{{ a.user }}@if (a.meta?.document) { · {{ a.meta.document }}}@if (a.meta?.invoice) { · facture {{ a.meta.invoice }}}@if (a.meta?.receipts) { · réceptions {{ a.meta.receipts }}}@if (a.meta?.orders) { · commandes {{ a.meta.orders }}}@if (a.meta?.version) { · version {{ a.meta.version }}}</span></li>}</ul>}</div>}
          @default {
            @if (view().summary; as s) {
              <div class="kpis">
                <div class="card k"><span class="muted">Fournisseur principal</span><strong class="name"><a [routerLink]="['/suppliers', s.supplierId]">{{ s.supplier }}</a></strong><span class="muted">Devise {{ s.currency }}</span></div>
                <div class="card k"><span class="muted">Montant d’achat facturé</span>@for (c of s.byCurrency; track c.currency) {<strong>{{ c.invoicedMinor | amount: c.currency }}</strong>} @empty {<strong>—</strong><span class="muted">Aucune facture validée rattachée</span>}</div>
                <div class="card k"><span class="muted">Réglé sur ces factures</span>@for (c of s.byCurrency; track c.currency) {<strong>{{ c.paidMinor | amount: c.currency }}</strong>} @empty {<strong>—</strong>}@if (s.paid) {<span class="muted">Contre-valeur réglée {{ s.paid.debitedMinor | money }}</span>}</div>
                <div class="card k"><span class="muted">Reste dû</span>@for (c of s.byCurrency; track c.currency) {<strong>{{ c.dueMinor | amount: c.currency }}</strong>} @empty {<strong>—</strong>}</div>
                <div class="card k"><span class="muted">Quantités reçues / attendues</span><strong>{{ s.receivedQty | qty }} / {{ s.expectedQty | qty }}</strong></div>
                <div class="card k"><span class="muted">Valeur d’achat convertie</span><strong>{{ s.purchaseMinor | money }}</strong></div>
                <div class="card k"><span class="muted">Frais d’importation incorporés</span><strong>{{ s.feesMinor | money }}</strong></div>
                <div class="card k main"><span class="muted">Coût de revient calculé</span><strong>{{ s.totalMinor | money }}</strong><span [class]="'chip ' + basis()!.chip">{{ basis()!.label }}</span></div>
                @if (s.paid) {<div class="card k"><span class="muted">Change réalisé (+ perte) — hors coût</span><strong>{{ s.paid.fxMinor | money }}</strong></div><div class="card k"><span class="muted">Frais bancaires — hors coût</span><strong>{{ s.paid.bankFeesMinor | money }}</strong></div>
                  @if (s.paid.advancesAvailableMinor) {<div class="card k"><span class="muted">Avances non imputées</span><strong>{{ s.paid.advancesAvailableMinor | amount: s.currency }}</strong></div>}}
                @if (view().version) {<div class="card k"><span class="muted">Régularisations de stock cumulées</span><strong>{{ s.appliedMinor | money }}</strong><span class="muted">Écart sur unités sorties {{ s.varianceMinor | money }}</span></div>}
              </div>}
            <div class="card sec checks"><h3>État de finalisation</h3>
              @if (file().status === 'finalized') {<p><span class="chip solid">Finalisé</span> Le coût de revient est figé.</p>}
              @else if (!view().blockers.length && !view().warnings.length) {<p><span class="chip ok">Prêt</span> Aucune anomalie détectée.</p>}
              @if (view().blockers.length) {<p><strong>À corriger avant la finalisation</strong></p><ul class="blockers">@for (b of view().blockers; track b.code + b.message) {<li>{{ b.message }}</li>}</ul>}
              @if (view().warnings.length) {<p><strong>À confirmer lors de la finalisation</strong></p><ul>@for (w of view().warnings; track w.code) {<li>{{ w.message }}</li>}</ul>}</div>
            @if (view().finalizations.length) {<div class="card sec"><h3>Versions du coût de revient</h3><div class="table-wrap"><table class="t versions"><thead><tr><th>Version</th><th>Date</th><th>Auteur</th><th class="r">Coût total</th><th class="r">Ajouté au stock</th><th class="r">Écart (unités sorties)</th><th>Anomalies acceptées</th></tr></thead>
              <tbody>@for (x of view().finalizations; track x.version) {<tr><td>v{{ x.version }}<small>{{ x.kind === 'final' ? 'Finalisation' : 'Régularisation' }}</small></td><td>{{ x.at | date: 'dd/MM/yyyy HH:mm' }}</td><td>{{ x.userName }}</td><td class="r">{{ x.totals.totalMinor | money }}</td><td class="r">{{ x.appliedMinor | money }}</td><td class="r">{{ x.varianceMinor | money }}</td><td>@for (w of x.acknowledged; track w.code) {<small>{{ w.message }}</small>} @empty {—}@if (x.note) {<small>« {{ x.note }} »</small>}</td></tr>}</tbody></table></div></div>}
          }
        }
      }
    </div>`,
  styles: `${DOSSIER_STYLES}.status-row{display:flex;gap:10px;align-items:center;flex-wrap:wrap}.tabs{display:flex;gap:4px;overflow-x:auto;border-bottom:1px solid var(--border);margin-bottom:16px}.tab{display:flex;align-items:center;gap:6px;border:0;background:none;padding:10px 14px;font:inherit;font-size:13px;font-weight:500;color:var(--text-2);border-bottom:3px solid transparent;cursor:pointer;white-space:nowrap}@media (min-width:900px){.tabs{flex-wrap:wrap}}.tab.on{color:var(--brand);border-bottom-color:var(--accent)}.tab:focus-visible{outline:none;box-shadow:var(--ring)}
    .name{font-size:16px!important}.head-sub{margin:4px 0 0;font-size:14px}.checks p{margin:0 0 8px}.checks ul{margin:0 0 12px;padding-left:18px}.blockers{color:var(--danger)}.log{list-style:none;margin:0;padding:0}.log li{display:flex;gap:14px;flex-wrap:wrap;padding:8px 0;border-bottom:1px solid var(--border)}.versions{min-width:820px}`,
})
export class DossierPage {
  file = input.required<any>(); fileChanged = output<void>();
  private api = inject(Api); private router = inject(Router); private route = inject(ActivatedRoute); private dialog = inject(MatDialog); private toast = inject(ToastService); auth = inject(AuthService); ref = inject(ReferenceDataService);
  view = signal<any>(null); activities = signal<any[]>([]); tabs = TABS; statusLabel = IMPORT_STATUS; actions = ACTIONS;
  tab = signal(this.route.snapshot.queryParamMap.get('tab') ?? 'summary');
  next = computed(() => NEXT_STATUS[this.file().status] ?? null); basis = computed(() => (this.view() ? COST_BASIS[this.view().basis]! : null));
  canFinalize = () => this.auth.has('imports:validate') && this.auth.has('costCalculation:view');
  constructor() { this.ref.load$().subscribe(); effect(() => { this.file(); this.loadView(); }); }
  private loadView() {
    const id = this.file().id;
    this.api.get(`/imports/${id}/dossier`).subscribe({ next: (v) => this.view.set(v), error: (e) => this.toast.error(errorMessage(e)) });
    if (this.tab() === 'activities') this.loadActivities(id);
  }
  private loadActivities(id: string) { this.api.get<{ items: any[] }>(`/imports/${id}/activities`).subscribe({ next: (r) => this.activities.set(r.items), error: (e) => this.toast.error(errorMessage(e)) }); }
  go(tab: string) { this.tab.set(tab); if (tab === 'activities') this.loadActivities(this.file().id); void this.router.navigate([], { relativeTo: this.route, queryParams: { tab }, replaceUrl: true }); }
  /** Le dossier et son calcul sont relus après chaque action : rien n'est calculé dans le navigateur. */
  reload() { this.fileChanged.emit(); }
  private act(path: string, body: object, message: string) { this.api.post(`/imports/${this.file().id}${path}`, body).subscribe({ next: () => { this.toast.success(message); this.reload(); }, error: (e) => this.toast.error(errorMessage(e)) }); }
  advance() { this.act('/status', { status: this.next() }, 'Statut mis à jour'); }
  cancel() { prompt(this.dialog, { title: 'Annuler le dossier', label: 'Motif', confirmLabel: 'Annuler le dossier' }).subscribe((r) => r && this.act('/status', { status: 'cancelled', reason: r }, 'Dossier annulé')); }
  remove() { confirm(this.dialog, { title: 'Supprimer', message: 'Supprimer ce brouillon de dossier ?', confirmLabel: 'Supprimer', danger: true }).subscribe((ok) => ok && this.api.delete(`/imports/${this.file().id}`).subscribe({ next: () => { this.toast.success('Supprimé'); void this.router.navigate(['/imports']); }, error: (e) => this.toast.error(errorMessage(e)) })); }
  finalize(adjust: boolean) {
    const v = this.view();
    this.dialog.open(FinalizeDialog, { data: { fileId: this.file().id, adjust, totalMinor: v.summary.totalMinor, blockers: v.blockers, warnings: v.warnings }, maxWidth: '95vw' }).afterClosed()
      .subscribe((r) => { if (r) { this.toast.success(adjust ? `Régularisation enregistrée (version ${r.version})` : 'Coût de revient finalisé'); this.reload(); } });
  }
}
