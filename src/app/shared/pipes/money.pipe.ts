import { Pipe, PipeTransform, inject } from '@angular/core';
import { ReferenceDataService } from '../../core/services/reference-data.service';

/** {{ montantMinor | money }} — formate un entier (plus petite unité) selon la devise de base. */
@Pipe({ name: 'money', pure: false })
export class MoneyPipe implements PipeTransform {
  private ref = inject(ReferenceDataService);
  transform(minor: number | null | undefined): string { this.ref.data(); return this.ref.format(minor); }
}

/** {{ montantMinor | moneyValue }} — montant en devise de base, sans symbole. */
@Pipe({ name: 'moneyValue', pure: false })
export class MoneyValuePipe implements PipeTransform {
  private ref = inject(ReferenceDataService);
  transform(minor: number | null | undefined): string { this.ref.data(); return this.ref.formatValue(minor); }
}

/** {{ montantMinor | amount: 'EUR' }} — montant dans SA devise (devise de base si absente). */
@Pipe({ name: 'amount', pure: false })
export class AmountPipe implements PipeTransform {
  private ref = inject(ReferenceDataService);
  transform(minor: number | null | undefined, currency?: string | null): string { this.ref.data(); return this.ref.formatIn(minor, currency); }
}

/** Taux de change à la française, jusqu'à 6 décimales. */
@Pipe({ name: 'rate' })
export class RatePipe implements PipeTransform {
  transform(rate: number | null | undefined): string { return rate == null ? '—' : rate.toLocaleString('fr-FR', { maximumFractionDigits: 6 }); }
}
