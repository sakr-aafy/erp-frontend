import { Component, computed, effect, inject, input, model, signal, untracked } from '@angular/core';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSelectModule } from '@angular/material/select';
import { Api } from '../../core/services/api.service';
import { AuthService } from '../../core/authentication/auth.service';

export type PurchaseType = '' | 'local' | 'import';
export const PURCHASE_TYPE: Record<string, string> = { local: 'Achat local — Tunisie', import: 'Achat import — Étranger' };
interface Option { id: string; number: string; flow: number; status: string }

/**
 * Classification d'un document d'achat (jamais déduite de la devise) et rattachement facultatif à un dossier d'importation
 * ouvert du fournisseur. Sans choix, le serveur reprend les documents sources, sinon la fiche fournisseur.
 */
@Component({
  selector: 'app-classification',
  imports: [MatFormFieldModule, MatSelectModule],
  template: `@if (showType()) {<mat-form-field appearance="outline"><mat-label>Type d’achat</mat-label><mat-select [value]="type()" (selectionChange)="pickType($event.value)">
      <mat-option value="">{{ foreign() === null ? 'Selon le fournisseur' : 'Selon le fournisseur (' + (foreign() ? 'import' : 'local') + ')' }}</mat-option>
      <mat-option value="local">{{ labels['local'] }}</mat-option><mat-option value="import">{{ labels['import'] }}</mat-option></mat-select></mat-form-field>}
    @if (canSee && effective() === 'import' && (dossiers().length || dossier())) {<mat-form-field appearance="outline"><mat-label>Dossier d’importation</mat-label>
      <mat-select [value]="dossier()" (selectionChange)="pickDossier($event.value)"><mat-option value="">Aucun</mat-option>@for (d of dossiers(); track d.id) {<mat-option [value]="d.id">{{ d.number }}</mat-option>}</mat-select>
      <mat-hint>Le document entre dans le suivi et le coût de revient du dossier</mat-hint></mat-form-field>}`,
  styles: `:host{display:contents}`,
})
export class ClassificationFields {
  supplierId = input('');
  /** Faux : le type d'achat n'est pas saisi ; le serveur le reprend de la fiche fournisseur ou des documents. */
  showType = input(true);
  type = model<PurchaseType>(''); dossier = model('');
  labels = PURCHASE_TYPE;
  private api = inject(Api); canSee = inject(AuthService).has('imports:view');
  foreign = signal<boolean | null>(null); dossiers = signal<Option[]>([]); private cleared = false;
  effective = computed(() => this.type() || (this.dossier() ? 'import' : this.foreign() ? 'import' : 'local'));
  constructor() {
    effect(() => {
      const id = this.supplierId(); this.foreign.set(null); this.dossiers.set([]); if (!id) return;
      this.api.get<{ isForeign: boolean }>(`/suppliers/${id}`).subscribe({ next: (s) => this.foreign.set(s.isForeign), error: () => undefined });
      if (this.canSee) this.api.get<{ items: Option[] }>('/imports', { supplierId: id, limit: 100 }).subscribe({ next: (r) => {
        const current = untracked(this.dossier);
        this.dossiers.set(r.items.filter((d) => d.flow === 2 && (d.id === current || !['finalized', 'cancelled'].includes(d.status))));
      }, error: () => undefined });
    });
  }
  pickType(v: PurchaseType) { this.type.set(v); if (v === 'local' && this.dossier()) this.pickDossier(''); }
  pickDossier(v: string) { this.cleared = !v; this.dossier.set(v); if (v) this.type.set('import'); }
  /** Champs envoyés : un dossier retiré volontairement est envoyé à null, sinon le serveur hérite des documents sources. */
  body(): { purchaseType?: 'local' | 'import'; importDossierId?: string | null } {
    const type = this.type();
    return { ...(type && { purchaseType: type }), ...(this.dossier() ? { importDossierId: this.dossier() } : this.cleared ? { importDossierId: null } : {}) };
  }
}
