import { Component, effect, inject, input, signal, untracked } from '@angular/core';
import { Router } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { Api } from '../../../core/services/api.service';
import { AuthService } from '../../../core/authentication/auth.service';
import { errorMessage } from '../../../core/services/api';
import { ToastService } from '../../../core/services/toast.service';
import { confirm } from '../../../shared/components/confirm-dialog';
import { Icon } from '../../../shared/components/icon';
import { Skeleton } from '../../../shared/components/skeleton';
import { DossierPage } from './dossier/dossier-page';
import { ImportDetail } from './import-detail';

/** Dossier d'importation : nouveau suivi, ou ancien dossier conservé tel quel (intégration au coût rendu). */
@Component({
  selector: 'app-import-page',
  imports: [DossierPage, ImportDetail, MatButtonModule, Icon, Skeleton],
  template: `@if (!file()) {<div class="page"><div class="card"><app-skeleton /></div></div>}
    @else if (file().flow === 2) {<app-dossier-page [file]="file()" (fileChanged)="load()" />}
    @else {
      @if (upgradable()) {<div class="page upgrade"><div class="card info"><span>Dossier créé avant le nouveau suivi : il garde son fonctionnement (clôture puis intégration au stock). Vous pouvez le convertir pour y rattacher factures et réceptions indépendantes ; ses frais sont conservés et aucun mouvement n’est créé.</span><button mat-stroked-button type="button" (click)="upgrade()"><app-icon name="sync_alt" />Convertir au nouveau suivi</button></div></div>}
      <app-import-detail [id]="id()" />}`,
  styles: `.upgrade{padding-bottom:0}.upgrade .card{display:flex;gap:16px;align-items:center;justify-content:space-between;flex-wrap:wrap}.upgrade span{flex:1;min-width:260px}`,
})
export class ImportPage {
  id = input.required<string>(); file = signal<any>(null);
  private api = inject(Api); private toast = inject(ToastService); private router = inject(Router); private dialog = inject(MatDialog); private auth = inject(AuthService);
  constructor() { effect(() => { this.id(); untracked(() => { this.file.set(null); this.load(); }); }); }
  load() { this.api.get(`/imports/${this.id()}`).subscribe({ next: (f) => this.file.set(f), error: (e) => { this.toast.error(errorMessage(e)); void this.router.navigate(['/imports']); } }); }
  upgradable = () => this.auth.has('imports:validate') && !['integrated', 'cancelled'].includes(this.file().status);
  upgrade() {
    confirm(this.dialog, { title: 'Convertir le dossier', message: 'Le dossier ne s’intégrera plus directement au stock : les marchandises entreront par des bons de réception. Si elles ont déjà été réceptionnées, rattachez ces réceptions. Continuer ?', confirmLabel: 'Convertir' })
      .subscribe((ok) => ok && this.api.post(`/imports/${this.id()}/upgrade`).subscribe({ next: (f) => { this.toast.success('Dossier converti'); this.file.set(f); }, error: (e) => this.toast.error(errorMessage(e)) }));
  }
}
