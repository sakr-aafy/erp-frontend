import { Component, computed, inject, input } from '@angular/core';
import { ReferenceDataService } from '../../../core/services/reference-data.service';
import { MoneyPipe } from '../../../shared/pipes/money.pipe';
import { Situation } from '../customer.types';

const NATURE = { debtor: 'Client débiteur', creditor: 'Client créditeur', settled: 'Compte soldé' };

/** « Situation financière » : cinq montants calculés par le serveur ; aucun calcul comptable ici. */
@Component({
  selector: 'app-financial-situation',
  imports: [MoneyPipe],
  template: `<div class="cards">
    <section class="card k received" aria-label="Total reçu"><h4>Total reçu</h4><strong class="total">{{ s().received.totalMinor | money }}</strong>
      <p><b>{{ s().received.allocatedMinor | money }}</b> (affecté)</p>
      <p class="free available"><b>{{ s().received.availableMinor | money }}</b> (non affecté)</p>
      @if (s().received.pendingChequesMinor) {<small>dont {{ s().received.pendingChequesMinor | money }} en chèques à encaisser</small>}</section>
    <section class="card k billed" aria-label="Total facturé"><h4>Total facturé</h4><strong class="total">{{ s().billed.totalMinor | money }}</strong>
      <p><b>{{ s().billed.allocatedMinor | money }}</b> (affecté)</p>
      <p><b>{{ s().billed.unallocatedMinor | money }}</b> (non affecté)</p>
      @if (s().billed.creditImputedMinor || s().billed.withholdingMinor) {<small>dont reste dû {{ s().billed.openMinor | money }}@if (s().billed.creditImputedMinor) { · couvert par avoirs {{ s().billed.creditImputedMinor | money }}}@if (s().billed.withholdingMinor) { · retenues {{ s().billed.withholdingMinor | money }}}</small>}</section>
    <section class="card k balance {{ s().nature }}" aria-label="Solde restant"><h4>Solde restant</h4><strong class="total">{{ signed() }}</strong>
      <p class="nature">{{ nature() }}</p><small>Reçu − facturé + avoirs + retenues</small></section>
    <section class="card k notes" aria-label="Total des avoirs"><h4>Total des avoirs</h4><strong class="total">{{ s().creditNotes.totalMinor | money }}</strong>
      <p>{{ s().creditNotes.count }} avoir(s) validé(s)</p>@if (s().creditNotes.unimputedMinor) {<small>dont non imputé sur une facture {{ s().creditNotes.unimputedMinor | money }}</small>}</section>
    <section class="card k withheld" aria-label="Total des retenues"><h4>Total des retenues</h4><strong class="total">{{ s().withholding.totalMinor | money }}</strong>
      <p>Retenues à la source</p>@if (s().withholding.creditNotesMinor) {<small>factures {{ s().withholding.invoicesMinor | money }} − reprises sur avoirs {{ s().withholding.creditNotesMinor | money }}</small>}</section>
  </div>`,
  styles: `:host{display:block;container-type:inline-size}.cards{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:10px}
    .k{display:flex;flex-direction:column;gap:4px;padding:14px;min-width:0;margin:0}h4{margin:0;font-size:12px;font-weight:600;text-transform:uppercase;letter-spacing:.04em;color:var(--muted)}
    .total{font-size:19px;font-weight:600;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}p{margin:0;font-size:13px;color:var(--muted)}p b{color:var(--text);font-weight:600;font-variant-numeric:tabular-nums}
    .free{margin-top:2px;padding:4px 8px;border-radius:var(--r-md);background:var(--brand-50);color:var(--brand)}.free b{color:var(--brand)}small{font-size:11px;color:var(--muted);line-height:1.4}
    .balance{border-color:var(--border-strong);border-top:3px solid var(--border-strong)}.balance.debtor{border-top-color:var(--danger)}.balance.debtor .total,.balance.debtor .nature{color:var(--danger)}
    .balance.creditor{border-top-color:var(--brand)}.balance.creditor .total,.balance.creditor .nature{color:var(--brand)}.nature{font-weight:600}
    @container (max-width:900px){.cards{grid-template-columns:repeat(6,minmax(0,1fr))}.k{grid-column:span 2}.k.notes,.k.withheld{grid-column:span 3}}
    @container (max-width:520px){.cards{grid-template-columns:1fr 1fr;gap:8px}.k,.k.notes,.k.withheld{grid-column:span 1}.k.balance{grid-column:1/-1}.total{font-size:16px}}`,
})
export class FinancialSituation {
  s = input.required<Situation>(); private ref = inject(ReferenceDataService);
  nature = computed(() => NATURE[this.s().nature]);
  /** Signe toujours affiché : « − » le client doit, « + » avance en sa faveur. */
  signed() { const v = this.s().balanceMinor; return `${v > 0 ? '+ ' : v < 0 ? '− ' : ''}${this.ref.format(Math.abs(v))}`; }
}
