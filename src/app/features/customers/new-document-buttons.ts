import { Component, computed, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { AuthService } from '../../core/authentication/auth.service';
import { Icon } from '../../shared/components/icon';
import { Customer2 } from '../../shared/models/api.models';

/** Raccourcis de la fiche client : nouvelle proforma et nouveau devis, client présélectionné. Absents sans droit ou si le client ne peut pas acheter. */
@Component({
  selector: 'app-new-document-buttons',
  imports: [RouterLink, MatButtonModule, Icon],
  template: `
    @if (canProforma()) {<a mat-stroked-button color="primary" [routerLink]="['/proformas', 'new']" [queryParams]="{ customerId: customer().id }"><app-icon name="add" />Nouvelle proforma</a>}
    @if (canQuote()) {<a mat-flat-button color="primary" [routerLink]="['/quotations', 'new']" [queryParams]="{ customerId: customer().id }"><app-icon name="add" />Nouveau devis</a>}`,
  styles: `:host{display:flex;gap:8px;flex-wrap:wrap}`,
})
export class NewDocumentButtons {
  customer = input.required<Customer2>();
  private auth = inject(AuthService);
  canProforma = computed(() => this.auth.has('proformas:create') && this.customer().canSell);
  canQuote = computed(() => this.auth.has('quotations:create') && this.customer().canSell);
}
