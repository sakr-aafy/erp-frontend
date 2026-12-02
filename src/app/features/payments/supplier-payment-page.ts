import { Component, inject, input, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { AuthService } from '../../core/authentication/auth.service';
import { Icon } from '../../shared/components/icon';
import { PageHeader } from '../../shared/components/page-header';
import { SupplierPaymentView } from '../purchases/payment-detail-dialog';

/** Fiche détaillée d'un paiement fournisseur (même composant que la consultation rapide depuis les listes). */
@Component({
  selector: 'app-supplier-payment-page',
  imports: [RouterLink, MatButtonModule, Icon, PageHeader, SupplierPaymentView],
  template: `<div class="page"><app-page-header [title]="'Paiement ' + (view()?.p()?.number ?? '')" [subtitle]="view()?.p()?.supplierName ?? ''">
      <a mat-stroked-button routerLink="/payments/suppliers"><app-icon name="arrow_back" />Liste</a>
      @if (view()?.p(); as p) {<a mat-stroked-button [routerLink]="['/suppliers', p.supplierId]" [queryParams]="{ tab: 'payments' }"><app-icon name="local_shipping" />Fiche fournisseur</a>
        @if (p.status === 'active' && !p.cheque && auth.has('treasury:validate')) {<button mat-stroked-button color="warn" type="button" (click)="view()!.cancel()"><app-icon name="undo" />Annuler le règlement</button>}}</app-page-header>
    <div class="card"><app-supplier-payment-view [paymentId]="id()" /></div></div>`,
})
export class SupplierPaymentPage { id = input.required<string>(); view = viewChild(SupplierPaymentView); auth = inject(AuthService); }
