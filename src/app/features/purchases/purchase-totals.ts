import { Component, input } from '@angular/core';
import { AmountPipe } from '../../shared/pipes/money.pipe';

interface Totals { totalHtMinor: number; totalVatMinor: number; totalTtcMinor: number; stampMinor?: number | null; vatGroups?: { vatCode?: string; regime?: string; ratePct?: number; baseMinor: number; vatMinor: number }[] | null }

/** Récapitulatif d'un document d'achat, dans sa devise : montants fournis par le serveur. */
@Component({
  selector: 'app-purchase-totals',
  imports: [AmountPipe],
  template: `<div class="card totals"><h3>Totaux</h3>
    <div class="b first"><span>Total HT</span><span>{{ totals().totalHtMinor | amount: currency() }}</span></div>
    @for (g of totals().vatGroups ?? []; track $index) {<div class="s"><span>{{ g.regime === 'taxable' ? 'TVA ' + g.ratePct + ' %' : g.vatCode + ' (sans TVA)' }} — base {{ g.baseMinor | amount: currency() }}</span><span>{{ g.vatMinor | amount: currency() }}</span></div>}
    <div><span>Total TVA</span><span>{{ totals().totalVatMinor | amount: currency() }}</span></div>
    @if (totals().stampMinor) {<div><span>Timbre fiscal</span><span>{{ totals().stampMinor | amount: currency() }}</span></div>}
    <div class="b ttc"><span>Total TTC</span><span>{{ totals().totalTtcMinor | amount: currency() }}</span></div></div>`,
  styles: `:host{display:block;width:400px;max-width:100%}h3{margin:0 0 12px;font-size:16px}.totals div{display:flex;justify-content:space-between;gap:12px;padding:3px 0;font-variant-numeric:tabular-nums}.totals .b{font-weight:600;border-top:1px solid var(--erp-border);margin-top:4px;padding-top:6px}.totals .first{border-top:0;margin-top:0}.totals .s{font-size:13px;color:var(--muted)}`,
})
export class PurchaseTotals { totals = input.required<Totals>(); currency = input<string | null | undefined>(null); }
