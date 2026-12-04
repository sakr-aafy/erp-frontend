import { DatePipe } from '@angular/common';
import { Component, DestroyRef, computed, inject, input, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { debounceTime, distinctUntilChanged } from 'rxjs';
import { Api } from '../../../core/services/api.service';
import { errorMessage } from '../../../core/services/api';
import { DownloadService } from '../../../core/services/download.service';
import { ReferenceDataService } from '../../../core/services/reference-data.service';
import { ToastService } from '../../../core/services/toast.service';
import { EmptyState } from '../../../shared/components/empty-state';
import { Icon } from '../../../shared/components/icon';
import { Skeleton } from '../../../shared/components/skeleton';
import { Customer2 } from '../../../shared/models/api.models';
import { defaultPeriod } from '../../../shared/utils/business-period';

type Nature = 'debtor' | 'creditor' | 'settled';
interface Line { id: string; date: string; type: string; label: string; detail: string | null; debitMinor: number; creditMinor: number; balanceMinor: number; sourceKind: 'invoice' | 'receipt'; sourceId: string }
interface Totals { debitMinor: number; creditMinor: number }
interface Ledger { customer: { name: string; code: string | null }; currency: string; from: string; to: string; openingMinor: number; openingNature: Nature; showOpening: boolean; lines: Line[]; totals: Totals; shownTotals: Totals; lineCount: number; filtered: boolean; closingMinor: number; nature: Nature }

export const LEDGER_TYPES = [{ value: 'opening', label: 'Solde initial' }, { value: 'invoice', label: 'Facture de vente' }, { value: 'receipt', label: 'Encaissement client' }, { value: 'withholding', label: 'Retenue à la source' }, { value: 'credit_note', label: 'Avoir client' }, { value: 'reversal', label: 'Annulation / contrepassation' }];
const NATURE: Record<Nature, string> = { debtor: 'Débiteur', creditor: 'Créditeur', settled: 'Soldé' };

/** « Grand livre client » : relevé du compte construit par le serveur ; balance positive = le client doit. */
@Component({
  selector: 'app-tab-ledger',
  imports: [DatePipe, ReactiveFormsModule, RouterLink, MatButtonModule, MatFormFieldModule, MatInputModule, MatSelectModule, Icon, EmptyState, Skeleton],
  template: `
    <div class="top"><div><h2>Grand livre client</h2>
        <p class="muted who"><strong>{{ c().name }}</strong> · code {{ c().code ?? '—' }}@if (data(); as l) { · du {{ l.from | date: 'dd/MM/yyyy' }} au {{ l.to | date: 'dd/MM/yyyy' }} · devise {{ l.currency }}}</p></div>
      <div class="acts">
        <button mat-stroked-button type="button" [disabled]="!data() || busy()" (click)="export('pdf')"><app-icon name="picture_as_pdf" />Export PDF</button>
        <button mat-stroked-button type="button" [disabled]="!data() || busy()" (click)="export('xlsx')"><app-icon name="table_view" />Export Excel</button>
        <button mat-stroked-button type="button" [disabled]="!data() || busy()" (click)="print()"><app-icon name="print" />Imprimer</button>
      </div></div>
    <div class="card">
      <div class="filters">
        <mat-form-field appearance="outline" subscriptSizing="dynamic"><mat-label>Date de début</mat-label><input matInput type="date" [formControl]="from" /></mat-form-field>
        <mat-form-field appearance="outline" subscriptSizing="dynamic"><mat-label>Date de fin</mat-label><input matInput type="date" [formControl]="to" /></mat-form-field>
        <mat-form-field appearance="outline" subscriptSizing="dynamic"><mat-label>Type de document</mat-label><mat-select [value]="type()" (selectionChange)="type.set($event.value); load()"><mat-option value="">Tous</mat-option>@for (t of types; track t.value) {<mat-option [value]="t.value">{{ t.label }}</mat-option>}</mat-select></mat-form-field>
        <mat-form-field appearance="outline" subscriptSizing="dynamic"><mat-label>Référence</mat-label><app-icon matPrefix name="search" /><input matInput [formControl]="q" placeholder="N° de document, référence" /></mat-form-field>
        <button mat-button type="button" class="reset" (click)="reset()">Réinitialiser</button>
      </div>
      @if (error()) {<p class="err" role="alert">{{ error() }}</p>}
      @if (!data()) {@if (!error()) {<app-skeleton />}}
      @else {
        @if (data()!.filtered) {<p class="muted note" role="status">{{ data()!.lines.length }} ligne(s) affichée(s) sur {{ data()!.lineCount }} ; la balance reste celle du compte à chaque date.</p>}
        @if (!data()!.showOpening && !data()!.lines.length) {<app-empty-state icon="menu_book" message="Aucune écriture ne correspond à ces filtres." />}
        @else {<div class="table-wrap"><table class="t ledger"><thead><tr><th>Date</th><th>Document</th><th class="r">Débit ({{ symbol() }})</th><th class="r">Crédit ({{ symbol() }})</th><th class="r">Balance ({{ symbol() }})</th></tr></thead><tbody>
          @if (data()!.showOpening) {<tr class="opening"><td>{{ data()!.from | date: 'dd/MM/yyyy' }}</td><td><strong>Solde initial</strong></td><td class="r">—</td><td class="r">—</td><td class="r bal" [class.cr]="data()!.openingMinor < 0">{{ value(data()!.openingMinor) }}</td></tr>}
          @for (e of data()!.lines; track e.id) {<tr><td class="nw">{{ e.date | date: 'dd/MM/yyyy' }}</td><td><a [routerLink]="link(e)">{{ e.label }}</a>@if (e.detail) {<br><small class="muted">{{ e.detail }}</small>}</td>
            <td class="r">{{ e.debitMinor ? value(e.debitMinor) : '—' }}</td><td class="r">{{ e.creditMinor ? value(e.creditMinor) : '—' }}</td><td class="r bal" [class.cr]="e.balanceMinor < 0">{{ value(e.balanceMinor) }}</td></tr>}
          @empty {@if (!data()!.filtered) {<tr><td colspan="5" class="muted">Aucune écriture sur la période.</td></tr>}}
        </tbody></table></div>}
        <dl class="foot" aria-label="Totaux du grand livre">
          <div><dt>Solde initial</dt><dd>{{ money(data()!.openingMinor) }}</dd></div>
          <div><dt>Total débit</dt><dd>{{ money(data()!.totals.debitMinor) }}</dd></div>
          <div><dt>Total crédit</dt><dd>{{ money(data()!.totals.creditMinor) }}</dd></div>
          <div class="final {{ data()!.nature }}"><dt>Solde final</dt><dd>{{ money(abs(data()!.closingMinor)) }}</dd></div>
          <div class="final {{ data()!.nature }}"><dt>Nature</dt><dd>{{ nature[data()!.nature] }}</dd></div>
        </dl>
        @if (data()!.filtered) {<p class="muted note">Lignes affichées : débit {{ money(data()!.shownTotals.debitMinor) }}, crédit {{ money(data()!.shownTotals.creditMinor) }}.</p>}
        <p class="muted note">Balance = balance précédente + débit − crédit. Positive : le client doit ; négative : avance en sa faveur. Affecter un encaissement déjà reçu n’ajoute aucune ligne.</p>
      }
    </div>`,
  styles: `.top{display:flex;align-items:flex-start;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-bottom:14px}h2{margin:0;font-size:16px;font-weight:600}.who{margin:4px 0 0;font-size:13px}.who strong{color:var(--text)}.acts{display:flex;gap:8px;flex-wrap:wrap}
    .filters{display:flex;flex-wrap:wrap;gap:12px;align-items:center;margin-bottom:12px}.filters mat-form-field{flex:1 1 180px;max-width:280px;min-width:0}.err{color:var(--danger)}.note{font-size:12px;margin:8px 0 0}
    .ledger{width:100%}.ledger td,.ledger th{vertical-align:top}.r{text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums}.nw{white-space:nowrap}.bal{font-weight:600}.cr{color:var(--brand)}.opening td{background:var(--surface-2)}small{font-size:11px}
    .foot{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:8px;margin:14px 0 0;padding:12px;background:var(--brand-50);border:1px solid var(--brand-200);border-radius:var(--r-md)}.foot dt{font-size:12px;color:var(--muted)}.foot dd{margin:2px 0 0;font-weight:600;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
    .final.debtor dd{color:var(--danger)}.final.creditor dd{color:var(--brand)}
    @media (max-width:800px){.foot{grid-template-columns:1fr 1fr}}
    @media (max-width:600px){.filters mat-form-field{max-width:none;flex-basis:calc(50% - 6px)}.ledger{font-size:12px}}`,
})
export class TabLedger {
  c = input.required<Customer2>();
  private api = inject(Api); private dl = inject(DownloadService); private toast = inject(ToastService); private destroy = inject(DestroyRef); ref = inject(ReferenceDataService);
  types = LEDGER_TYPES; nature = NATURE; abs = Math.abs;
  private period = defaultPeriod();
  from = new FormControl(this.period.from, { nonNullable: true }); to = new FormControl(this.period.to, { nonNullable: true }); q = new FormControl('', { nonNullable: true }); type = signal('');
  data = signal<Ledger | null>(null); error = signal(''); busy = signal(false); private request = 0;
  symbol = computed(() => this.ref.symbol() || this.data()?.currency);
  value = (minor: number) => this.ref.formatValue(minor);
  money = (minor: number) => this.ref.format(minor);
  link = (e: Line) => (e.sourceKind === 'invoice' ? ['/invoices', e.sourceId] : ['/payments/customers', e.sourceId]);
  ngOnInit() {
    this.ref.load$().subscribe();
    for (const c of [this.from, this.to]) c.valueChanges.pipe(takeUntilDestroyed(this.destroy)).subscribe(() => this.load());
    this.q.valueChanges.pipe(debounceTime(300), distinctUntilChanged(), takeUntilDestroyed(this.destroy)).subscribe(() => this.load());
    this.load();
  }
  private params() { return { from: this.from.value, to: this.to.value, type: this.type(), q: this.q.value.trim() }; }
  load() {
    const n = ++this.request; this.error.set('');
    this.api.get<Ledger>(`/customers/${this.c().id}/ledger`, this.params()).subscribe({
      next: (l) => { if (n === this.request) this.data.set(l); },
      error: (e) => { if (n !== this.request) return; this.data.set(null); this.error.set(errorMessage(e)); } });
  }
  reset() { const p = defaultPeriod(); this.from.setValue(p.from, { emitEvent: false }); this.to.setValue(p.to, { emitEvent: false }); this.q.setValue('', { emitEvent: false }); this.type.set(''); this.load(); }
  private path = () => `/customers/${this.c().id}/ledger/export`;
  export(format: 'pdf' | 'xlsx') { this.run(this.dl.save(this.path(), { ...this.params(), format })); }
  print() { const query = new URLSearchParams(Object.entries({ ...this.params(), format: 'pdf' }).filter(([, v]) => v)).toString(); this.run(this.dl.print(`${this.path()}?${query}`)); }
  private run(action: import('rxjs').Observable<void>) { this.busy.set(true); action.subscribe({ next: () => this.busy.set(false), error: (e) => { this.toast.error(errorMessage(e)); this.busy.set(false); } }); }
}
