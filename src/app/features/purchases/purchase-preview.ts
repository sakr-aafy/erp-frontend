import { DestroyRef, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormArray } from '@angular/forms';
import { Subject, catchError, debounceTime, map, merge, of, switchMap } from 'rxjs';
import { Api } from '../../core/services/api.service';
import { errorMessage } from '../../core/services/api';
import { ReferenceDataService } from '../../core/services/reference-data.service';
import type { LineGroup } from '../logistics/lines-editor';

export interface PreviewTotals { totalHtMinor: number; totalVatMinor: number; totalTtcMinor: number; vatGroups: { vatCode: string; regime: string; ratePct: number; baseMinor: number; vatMinor: number }[] }
interface Preview { currency: string; lines: { netHtMinor: number; ttcMinor: number }[]; totals: PreviewTotals }

/** Montants d'une saisie d'achat, calculés par le serveur avec le service de calcul unique : aucun calcul fiscal dans l'écran. */
export class PurchasePreview {
  totals = signal<PreviewTotals | null>(null); error = signal(''); private byLine = signal(new Map<LineGroup, { netHtMinor: number; ttcMinor: number }>());
  private again = new Subject<void>();
  constructor(api: Api, private ref: ReferenceDataService, lines: FormArray<LineGroup>, private currency: () => string, destroy: DestroyRef) {
    merge(lines.valueChanges, this.again).pipe(debounceTime(300), switchMap(() => {
      const code = this.currency(); const dec = this.ref.decimalsOf(code);
      const groups = lines.controls.filter((g) => { const v = g.getRawValue(); return !!v.designation && Number(v.quantity) > 0 && v.unitPrice !== null && (v.unitPrice as unknown) !== ''; });
      if (!code || !groups.length) return of({ groups, preview: null, error: '' });
      const body = { currency: code, lines: groups.map((g) => { const l = g.getRawValue(); return { ...(l.productId && { productId: l.productId }), designation: l.designation, quantity: Number(l.quantity), unitPriceMinor: this.ref.toMinor(Number(l.unitPrice), dec), discountPct: Number(l.discountPct) || 0, ...(l.vatCode && { vatCode: l.vatCode }) }; }) };
      return api.post<Preview>('/purchase-orders/preview', body).pipe(map((preview) => ({ groups, preview, error: '' })), catchError((e) => of({ groups, preview: null, error: errorMessage(e) })));
    }), takeUntilDestroyed(destroy)).subscribe(({ groups, preview, error }) => {
      this.totals.set(preview?.totals ?? null); this.error.set(error);
      this.byLine.set(new Map(preview ? groups.map((g, i) => [g, preview.lines[i]!]) : []));
    });
  }
  refresh() { this.again.next(); }
  amounts = (g: LineGroup) => { const a = this.byLine().get(g); const c = this.currency(); return a ? { ht: this.ref.formatIn(a.netHtMinor, c), ttc: this.ref.formatIn(a.ttcMinor, c) } : null; };
}
