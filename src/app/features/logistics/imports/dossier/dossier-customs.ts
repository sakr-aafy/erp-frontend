import { DatePipe } from '@angular/common';
import { Component, computed, effect, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { Api } from '../../../../core/services/api.service';
import { AuthService } from '../../../../core/authentication/auth.service';
import { errorMessage } from '../../../../core/services/api';
import { ReferenceDataService } from '../../../../core/services/reference-data.service';
import { ToastService } from '../../../../core/services/toast.service';
import { Icon } from '../../../../shared/components/icon';
import { DecimalInput } from '../../../../shared/directives/decimal-input.directive';
import { MoneyPipe, MoneyValuePipe } from '../../../../shared/pipes/money.pipe';
import { CUSTOMS_STATUS, DOSSIER_STYLES } from './dossier.shared';

type Num = number | null;
const RATES = [{ key: 'ddPct', label: 'DD (%)' }, { key: 'fodecPct', label: 'FODEC (%)' }, { key: 'tvaPct', label: 'TVA (%)' }, { key: 'rpdPct', label: 'RPD (%)' }] as const;
const FIELD = `input.n,select.n,input.s{font:inherit;border:1px solid var(--border-strong);border-radius:6px;padding:6px;background:var(--surface)}input.n{width:74px;text-align:right}input.n.wide{width:104px}input:disabled{background:var(--surface-2);color:var(--text-2)}input.missing{border-color:var(--accent);background:var(--accent-50)}`;

/** « Logistique et douane » : classement et taux du dossier, la même donnée que l'onglet « Calcul de dédouanement ». */
@Component({
  selector: 'app-dossier-tariff',
  imports: [DecimalInput, FormsModule, MatButtonModule, Icon],
  template: `
    <div class="card sec"><div class="head"><h3>Classement tarifaire des articles</h3><span class="spacer"></span>
      @if (editable() && data()) {<button mat-flat-button color="primary" type="button" (click)="save()" [disabled]="saving() || !dirty()"><app-icon name="check" />Enregistrer les taux</button>}</div>
      <p class="muted small">Taux repris de la fiche article, modifiables pour ce dossier seulement. Champ vide : non renseigné (saisir 0 pour une exonération). Les mêmes taux servent au « Calcul de dédouanement ».</p>
      @if (data(); as d) {<div class="table-wrap"><table class="t tariff"><thead><tr><th>Article</th><th>Code SH fournisseur</th><th>Code tunisien / NGP</th><th>Origine</th>@for (r of rates; track r.key) {<th class="r">{{ r.label }}</th>}</tr></thead>
        <tbody>@for (l of d.lines; track l.lineId) {<tr><td>{{ l.reference }}<small>{{ l.designation }}</small></td><td>{{ l.supplierHsCode || '—' }}</td><td>{{ l.tnHsCode || '—' }}</td><td>{{ l.originCountry || '—' }}</td>
          @for (r of rates; track r.key) {<td class="r"><input class="n" appDecimal [(ngModel)]="draft[l.lineId][r.key]" (ngModelChange)="dirty.set(true)" [disabled]="!editable()" [class.missing]="draft[l.lineId][r.key] === null" [attr.aria-label]="r.label + ' ' + l.reference" /></td>}</tr>}</tbody></table></div>}
    </div>`,
  styles: `${DOSSIER_STYLES}${FIELD}.t.tariff{min-width:860px}`,
})
export class DossierTariff {
  fileId = input.required<string>(); file = input.required<any>(); changed = output<void>();
  private api = inject(Api); private toast = inject(ToastService); private auth = inject(AuthService);
  rates = RATES; data = signal<any>(null); draft: Record<string, Record<string, Num>> = {}; dirty = signal(false); saving = signal(false);
  editable = computed(() => this.auth.has('imports:update') && !['finalized', 'cancelled'].includes(this.file().status));
  constructor() { effect(() => { this.file(); this.api.get<any>(`/imports/${this.fileId()}/customs`).subscribe({ next: (d) => this.show(d), error: (e) => this.toast.error(errorMessage(e)) }); }); }
  private show(d: any) { this.draft = Object.fromEntries(d.lines.map((l: any) => [l.lineId, Object.fromEntries(RATES.map((r) => [r.key, l[r.key]]))])); this.data.set(d); this.dirty.set(false); }
  save() {
    this.saving.set(true);
    const lines = Object.entries(this.draft).map(([lineId, v]) => ({ lineId, ...v }));
    this.api.put(`/imports/${this.fileId()}/customs`, { revision: this.data().revision, lines }).subscribe({ next: (d) => { this.saving.set(false); this.show(d); this.toast.success('Taux du dossier enregistrés'); this.changed.emit(); }, error: (e) => { this.saving.set(false); this.toast.error(errorMessage(e)); } });
  }
}

/** Onglet « Calcul de dédouanement » : le serveur calcule, y compris pendant la saisie (aperçu sans enregistrement). */
@Component({
  selector: 'app-dossier-customs',
  imports: [DatePipe, DecimalInput, FormsModule, RouterLink, MatButtonModule, MatCheckboxModule, Icon, MoneyPipe, MoneyValuePipe],
  template: `
    @if (data(); as d) {
      <div class="card sec"><div class="head"><h3>Déclaration en douane</h3><span [class]="'chip ' + status()!.chip" data-customs-status>{{ status()!.label }}</span></div>
        <dl class="facts">
          <div><dt>Dossier</dt><dd>{{ d.header.number }}</dd></div>
          <div><dt>Facture d’achat source</dt><dd>@if (d.header.invoiceId) {<a [routerLink]="['/purchase-invoices', d.header.invoiceId]">{{ d.header.invoiceNumber }}</a>} @else {—}</dd></div>
          <div><dt>Facture fournisseur</dt><dd>{{ d.header.supplierInvoiceNumber || '—' }}</dd></div>
          <div><dt>Date de la facture</dt><dd>{{ d.header.invoiceDate ? (d.header.invoiceDate | date: 'dd/MM/yyyy' : 'UTC') : '—' }}</dd></div>
          <div><dt>Fournisseur étranger</dt><dd>{{ d.header.supplier }}</dd></div>
          <div><dt>Devise</dt><dd>{{ d.header.currency }}</dd></div>
          <div><dt>Montant HT de la facture</dt><dd>{{ d.header.invoiceHtMinor === null ? '—' : foreign(d.header.invoiceHtMinor) + ' ' + d.header.currency }}</dd></div>
          <div><dt>Nombre de lignes douanières</dt><dd>{{ d.header.positions }}</dd></div>
        </dl>
        <div class="entries">
          <label>N° de déclaration<input class="s" [(ngModel)]="draft.number" (ngModelChange)="changedInput()" [disabled]="!editable()" maxlength="80" /></label>
          <label>Date de déclaration<input class="s" type="date" [(ngModel)]="draft.date" (ngModelChange)="changedInput()" [disabled]="!editable()" /></label>
          <label>Valeur en douane totale ({{ base() }})<input class="s" appDecimal [(ngModel)]="draft.value" (ngModelChange)="changedInput()" [disabled]="!editable()" [class.missing]="draft.value === null" /><small>À reprendre de la déclaration officielle</small></label>
          <label>Total net facturé ({{ d.header.currency }})<input class="s" appDecimal [(ngModel)]="draft.total" (ngModelChange)="changedInput()" [disabled]="!editable()" [placeholder]="foreign(d.linesForeignMinor)" /><small>Vide : somme des lignes ({{ foreign(d.linesForeignMinor) }})</small></label>
          <label>Cours douanier<input class="s" appDecimal [(ngModel)]="draft.rate" (ngModelChange)="changedInput()" [disabled]="!editable()" /><small>Pour mémoire — taux comptable du dossier : {{ d.header.accountingRate }}</small></label>
          <label>Minimum RPD ({{ base() }})<input class="s" appDecimal [(ngModel)]="draft.rpdMin" (ngModelChange)="changedInput()" [disabled]="!editable()" /><small>Par ligne douanière — à confirmer avec le transitaire</small></label>
        </div>
      </div>

      <div class="kpis customs">
        <div class="card k"><span class="muted">Valeur en douane</span><strong>{{ d.inputs.totalValueMinor | money }}</strong></div>
        <div class="card k"><span class="muted">DD</span><strong>{{ d.totals.dd | money }}</strong></div>
        <div class="card k"><span class="muted">FODEC</span><strong>{{ d.totals.fodec | money }}</strong></div>
        <div class="card k"><span class="muted">TVA</span><strong>{{ d.totals.tva | money }}</strong></div>
        <div class="card k"><span class="muted">RPD</span><strong>{{ d.totals.rpd | money }}</strong></div>
        <div class="card k main"><span class="muted">Total droits et taxes</span><strong>{{ d.totals.total | money }}</strong></div>
        <div class="card k"><span class="muted">Total hors TVA</span><strong>{{ d.totals.totalExclVat | money }}</strong></div>
      </div>
      @if (d.issues.length) {<div class="card warn sec" role="status">@for (i of d.issues; track i.code) {<div>{{ i.message }}</div>}</div>}

      <div class="card sec"><div class="head"><h3>Détail par article</h3><span class="spacer"></span><span class="muted small">Montants en {{ base() }}, sauf les colonnes en {{ d.header.currency }}</span></div>
        <p class="muted small">Même numéro de position : une seule ligne douanière (un seul minimum RPD). « Montant retenu » vide : net de la facture ; à saisir pour un article gratuit ou un emballage réparti.</p>
        <div class="table-wrap"><table class="t calc"><thead><tr><th class="r">Position</th><th>Réf.</th><th>Désignation</th><th>Code NGP</th><th class="r">Quantité</th><th class="r">P.U. net ({{ d.header.currency }})</th><th class="r">Montant retenu ({{ d.header.currency }})</th><th class="r">Base douanière</th>
          <th class="r">DD %</th><th class="r">DD</th><th class="r">FODEC %</th><th class="r">FODEC</th><th class="r">TVA %</th><th class="r">TVA</th><th class="r">RPD %</th><th class="r">RPD</th><th class="r">Total droits et taxes</th></tr></thead>
          <tbody>@for (l of d.lines; track l.lineId) {<tr>
            <td class="r"><input class="n pos" appDecimal [(ngModel)]="draft.lines[l.lineId].position" (ngModelChange)="changedInput()" [disabled]="!editable()" [attr.aria-label]="'Position ' + l.reference" /></td>
            <td class="ref">{{ l.reference }}</td><td class="des">{{ l.designation }}</td><td>{{ l.tnHsCode || '—' }}</td><td class="r">{{ l.quantity }}</td><td class="r">{{ foreign(l.unitNetMinor) }}</td>
            <td class="r"><input class="n wide" appDecimal [(ngModel)]="draft.lines[l.lineId].amount" (ngModelChange)="changedInput()" [disabled]="!editable()" [placeholder]="foreign(l.netMinor)" [attr.aria-label]="'Montant retenu ' + l.reference" /></td>
            <td class="r">{{ l.baseMinor | moneyValue }}</td>
            @for (r of rates; track r.key) {<td class="r"><input class="n" appDecimal [(ngModel)]="draft.lines[l.lineId][r.key]" (ngModelChange)="changedInput()" [disabled]="!editable()" [class.missing]="draft.lines[l.lineId][r.key] === null" [attr.aria-label]="r.label + ' ' + l.reference" /></td>
              <td class="r">{{ l[amounts[r.key]] | moneyValue }}</td>}
            <td class="r"><strong>{{ l.totalMinor | moneyValue }}</strong></td></tr>}</tbody>
          <tfoot><tr><th colspan="6">Totaux</th><th class="r">{{ foreign(d.linesForeignMinor) }}</th><th class="r">{{ d.totals.baseMinor | moneyValue }}</th><th></th><th class="r">{{ d.totals.dd | moneyValue }}</th><th></th><th class="r">{{ d.totals.fodec | moneyValue }}</th><th></th><th class="r">{{ d.totals.tva | moneyValue }}</th><th></th><th class="r">{{ d.totals.rpd | moneyValue }}</th><th class="r">{{ d.totals.total | moneyValue }}</th></tr></tfoot></table></div>
        @if (d.unallocatedBaseMinor) {<p class="muted small">Valeur en douane non portée par un article : {{ d.unallocatedBaseMinor | money }}</p>}
      </div>

      <div class="card sec"><h3>Comparaison avec la déclaration ou la quittance</h3>
        <p class="muted small">Laisser vide quand le montant réel est celui calculé.</p>
        <div class="table-wrap"><table class="t compare"><thead><tr><th>Droit ou taxe</th><th class="r">Calculé</th><th class="r">Réel ({{ base() }})</th><th class="r">Écart</th></tr></thead>
          <tbody>@for (c of d.comparison; track c.key) {<tr><td>{{ c.label }}</td><td class="r">{{ c.calculatedMinor | moneyValue }}</td><td class="r"><input class="n wide" appDecimal [(ngModel)]="draft.declared[c.key]" (ngModelChange)="changedInput()" [disabled]="!editable()" [attr.aria-label]="'Montant réel ' + c.label" /></td>
            <td class="r">@if (c.gapMinor) {<span class="chip warn">{{ c.gapMinor | moneyValue }}</span>} @else {—}</td></tr>}</tbody></table></div>
        <label class="reason">Motif de la correction<input class="s" [(ngModel)]="draft.reason" (ngModelChange)="changedInput()" [disabled]="!editable()" maxlength="500" /></label>
      </div>

      <div class="card sec"><h3>Simulation comparative (méthode du tableur)</h3>
        <p class="muted small">Base douanière + droits + quote-parts « Magasinage » et « Transitaire » des frais du dossier. Indicative : le stock est valorisé à la valeur comptable d’achat (voir « Frais et coût de revient »).</p>
        <div class="table-wrap"><table class="t sim"><thead><tr><th>Réf.</th><th class="r">Base douanière</th><th class="r">Magasinage</th><th class="r">Transitaire</th><th class="r">Coût hors TVA</th><th class="r">Coût avec TVA</th></tr></thead>
          <tbody>@for (s of d.simulation.lines; track s.lineId) {<tr><td>{{ s.reference }}</td><td class="r">{{ s.baseMinor | moneyValue }}</td><td class="r">{{ s.storageMinor | moneyValue }}</td><td class="r">{{ s.forwarderMinor | moneyValue }}</td><td class="r">{{ s.costExclVatMinor | moneyValue }}</td><td class="r">{{ s.costInclVatMinor | moneyValue }}</td></tr>}</tbody>
          <tfoot><tr><th>Totaux</th><th class="r">{{ d.totals.baseMinor | moneyValue }}</th><th class="r">{{ d.simulation.totals.storageMinor | moneyValue }}</th><th class="r">{{ d.simulation.totals.forwarderMinor | moneyValue }}</th><th class="r">{{ d.simulation.totals.costExclVatMinor | moneyValue }}</th><th class="r">{{ d.simulation.totals.costInclVatMinor | moneyValue }}</th></tr></tfoot></table></div>
      </div>

      @if (d.confirmation; as c) {<div class="card sec"><h3>Dernière confirmation</h3><p>{{ c.at | date: 'dd/MM/yyyy HH:mm' }} par {{ c.userName }} — TVA {{ c.vatTreatment === 'capitalized' ? 'incorporée au coût' : 'récupérable' }}.
        Confirmé : DD {{ c.amounts.dd | money }}, FODEC {{ c.amounts.fodec | money }}, TVA {{ c.amounts.tva | money }}, RPD {{ c.amounts.rpd | money }}.
        @if (c.reason) {<br />Calculé : DD {{ c.calculated.dd | money }}, FODEC {{ c.calculated.fodec | money }}, TVA {{ c.calculated.tva | money }}, RPD {{ c.calculated.rpd | money }} — motif : « {{ c.reason }} »}</p></div>}

      @if (editable()) {<div class="card sec actions">
        @if (canConfirm()) {
          <label>TVA à l’importation<select class="n" [(ngModel)]="vatTreatment" aria-label="Traitement de la TVA"><option value="">À préciser</option><option value="recoverable">Récupérable (hors coût)</option><option value="capitalized">Non récupérable (incorporée au coût)</option></select></label>
          @if (toCheck().length) {<div class="check">@for (w of toCheck(); track w.code) {<div class="muted small">• {{ w.message }}</div>}<mat-checkbox [(ngModel)]="checked">J’ai vérifié ces points</mat-checkbox></div>}}
        <span class="spacer"></span>
        <button mat-stroked-button type="button" (click)="save()" [disabled]="busy()"><app-icon name="check" />Enregistrer le calcul</button>
        @if (canConfirm()) {<button mat-flat-button color="primary" type="button" (click)="confirm()" [disabled]="busy() || !d.complete"><app-icon name="verified" />Confirmer les montants douaniers</button>}
      </div>}
    }`,
  styles: `${DOSSIER_STYLES}${FIELD}.facts{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:12px;margin:0 0 16px}.facts dt{font-size:12px;color:var(--muted)}.facts dd{margin:0;font-weight:500}
    .entries{display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:12px}label{display:flex;flex-direction:column;gap:4px;font-size:12px;color:var(--text-2)}label input.s{font-size:14px}label small{color:var(--muted)}.kpis.customs{grid-template-columns:repeat(auto-fit,minmax(136px,1fr))}.kpis.customs .k strong{font-size:16px}
    .t.calc{min-width:1560px}.t.calc td,.t.calc th{padding-left:6px;padding-right:6px}.des{min-width:160px}.ref{white-space:nowrap}input.n.pos{width:48px}input.n.wide{width:104px}.t.calc input.n{width:64px}.t.calc input.n.wide{width:96px}.t.calc input.n.pos{width:44px}.t.compare{min-width:480px}.t.sim{min-width:700px}tfoot th{text-align:left;padding:10px 12px}tfoot th.r{text-align:right;white-space:nowrap}.reason{margin-top:12px;max-width:520px}
    .actions{display:flex;gap:12px;flex-wrap:wrap;align-items:flex-end}.actions .spacer{flex:1}.check{display:flex;flex-direction:column;gap:2px;max-width:480px}`,
})
export class DossierCustoms {
  fileId = input.required<string>(); file = input.required<any>(); changed = output<void>();
  private api = inject(Api); private toast = inject(ToastService); private auth = inject(AuthService); private ref = inject(ReferenceDataService);
  rates = RATES; amounts = { ddPct: 'ddMinor', fodecPct: 'fodecMinor', tvaPct: 'tvaMinor', rpdPct: 'rpdMinor' } as const;
  data = signal<any>(null); draft: any = null; busy = signal(false); vatTreatment = ''; checked = false; private timer: ReturnType<typeof setTimeout> | null = null; private revision = 0; private edit = 0;
  base = this.ref.baseCurrency;
  editable = computed(() => !!this.data() && !this.data().frozen && this.auth.has('imports:update'));
  canConfirm = () => this.auth.has('imports:validate');
  status = computed(() => (this.data() ? CUSTOMS_STATUS[this.data().status]! : null));
  toCheck = computed(() => { const d = this.data(); return [...d.issues.filter((i: any) => !['NO_VALUE', 'STALE'].includes(i.code)), ...(d.existingFees.length ? [{ code: 'EXISTING_DUTY_FEES', message: `Droits ou taxes déjà saisis dans les frais (${d.existingFees.map((x: any) => x.label).join(', ')}) : vérifiez l’absence de double emploi` }] : [])]; });
  constructor() {
    effect(() => { this.file(); this.api.get<any>(`/imports/${this.fileId()}/customs`).subscribe({ next: (d) => this.show(d), error: (e) => this.toast.error(errorMessage(e)) }); });
  }
  private decimals() { return this.ref.decimalsOf(this.data()?.header.currency ?? ''); }
  foreign(minor: number | null) { const d = this.decimals(); return minor === null ? '—' : this.ref.fromMinor(minor, d).toLocaleString('fr-FR', { minimumFractionDigits: d, maximumFractionDigits: d }); }
  /** Données reçues du serveur : le formulaire repart de ce qui est enregistré. */
  private show(d: any) {
    this.data.set(d); this.revision = d.revision; this.checked = false; this.vatTreatment = d.confirmation?.vatTreatment ?? this.vatTreatment;
    const base = (v: Num) => (v === null || v === undefined ? null : this.ref.fromMinor(v)); const own = (v: Num) => (v === null ? null : this.ref.fromMinor(v, this.decimals()));
    this.draft = { number: d.header.declarationNumber ?? '', date: d.header.declarationDate?.slice(0, 10) ?? '', value: base(d.inputs.totalValueMinor), total: own(d.inputs.totalForeignMinor), rate: d.inputs.customsRate, rpdMin: base(d.inputs.rpdMinimumMinor), reason: d.inputs.reason ?? '',
      declared: Object.fromEntries(d.comparison.map((c: any) => [c.key, base(c.declaredMinor)])),
      lines: Object.fromEntries(d.lines.map((l: any) => [l.lineId, { position: l.position, amount: own(l.amountOverrideMinor), ddPct: l.ddPct, fodecPct: l.fodecPct, tvaPct: l.tvaPct, rpdPct: l.rpdPct }])) };
  }
  private body() {
    const f = this.draft; const base = (v: Num) => (v === null ? null : this.ref.toMinor(v)); const own = (v: Num) => (v === null ? null : this.ref.toMinor(v, this.decimals()));
    return { declarationNumber: f.number.trim(), declarationDate: f.date || null, totalValueMinor: base(f.value), totalForeignMinor: own(f.total), customsRate: f.rate || null, rpdMinimumMinor: base(f.rpdMin), reason: f.reason.trim(),
      declared: Object.fromEntries(Object.entries(f.declared).map(([k, v]) => [k, base(v as Num)])),
      lines: Object.entries<any>(f.lines).map(([lineId, l]) => ({ lineId, position: l.position || null, amountMinor: own(l.amount), ddPct: l.ddPct, fodecPct: l.fodecPct, tvaPct: l.tvaPct, rpdPct: l.rpdPct })) };
  }
  /** Aperçu recalculé par le serveur ; la saisie en cours n'est pas réécrite. */
  changedInput() {
    if (this.timer) clearTimeout(this.timer);
    const edit = ++this.edit;
    this.timer = setTimeout(() => this.api.post<any>(`/imports/${this.fileId()}/customs/preview`, this.body()).subscribe({ next: (d) => { if (edit === this.edit) this.data.set(d); }, error: (e) => this.toast.error(errorMessage(e)) }), 350);
  }
  private done(message: string) { return { next: (d: any) => { this.busy.set(false); this.show(d); this.toast.success(message); this.changed.emit(); }, error: (e: unknown) => { this.busy.set(false); this.toast.error(errorMessage(e)); } }; }
  private stop() { if (this.timer) clearTimeout(this.timer); this.edit++; this.busy.set(true); }
  save() { this.stop(); this.api.put<any>(`/imports/${this.fileId()}/customs`, { revision: this.revision, ...this.body() }).subscribe(this.done('Calcul de dédouanement enregistré')); }
  confirm() {
    this.stop();
    this.api.post<any>(`/imports/${this.fileId()}/customs/confirm`, { revision: this.revision, ...this.body(), ...(this.vatTreatment && { vatTreatment: this.vatTreatment }), acknowledge: this.checked ? this.toCheck().map((w: any) => w.code) : [] })
      .subscribe(this.done('Montants douaniers confirmés : frais mis à jour'));
  }
}
