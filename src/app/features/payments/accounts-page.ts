import { Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { Api } from '../../core/services/api.service';
import { AuthService } from '../../core/authentication/auth.service';
import { errorMessage } from '../../core/services/api';
import { ReferenceDataService } from '../../core/services/reference-data.service';
import { ToastService } from '../../core/services/toast.service';
import { confirm } from '../../shared/components/confirm-dialog';
import { EmptyState } from '../../shared/components/empty-state';
import { Icon } from '../../shared/components/icon';
import { PageHeader } from '../../shared/components/page-header';
import { RowAction, RowActions } from '../../shared/components/row-actions';
import { Skeleton } from '../../shared/components/skeleton';
import { MoneyPipe } from '../../shared/pipes/money.pipe';
import { AccountDialog } from '../finance/finance-dialogs';
import { PAYMENT_STYLES } from './payments.labels';

/** Comptes financiers (caisses et banques) : soldes issus des mouvements ; jamais saisis ni supprimés. */
@Component({
  selector: 'app-accounts-page',
  imports: [MoneyPipe, RouterLink, MatButtonModule, Icon, PageHeader, EmptyState, RowActions, Skeleton],
  template: `<div class="page"><app-page-header title="Comptes financiers" subtitle="Caisses et banques : le solde découle des mouvements ; un écart se corrige par un ajustement motivé depuis la fiche du compte">
      @if (auth.has('treasury:create')) {<button mat-flat-button color="primary" type="button" (click)="edit()"><app-icon name="add" />Nouveau compte</button>}</app-page-header>
    <div class="kpis"><div class="card kpi"><span class="l">Banques</span><strong>{{ position()?.bankMinor | money }}</strong></div><div class="card kpi"><span class="l">Caisses</span><strong>{{ position()?.cashMinor | money }}</strong></div><div class="card kpi accent"><span class="l">Trésorerie totale</span><strong class="grand">{{ position()?.totalMinor | money }}</strong></div></div>
    <div class="card">@if (!position()) {<app-skeleton />} @else if (!accounts().length) {<app-empty-state icon="account_balance" message="Aucun compte financier. Créez une caisse ou une banque pour enregistrer les paiements." />} @else {
      <div class="table-wrap"><table class="t accounts"><thead><tr><th>Compte</th><th>Type</th><th>Compte comptable</th><th class="r">Solde initial</th><th class="r">Solde actuel</th><th>État</th><th class="stick"></th></tr></thead><tbody>
        @for (a of accounts(); track a.id) {<tr><td><a [routerLink]="['/payments/accounts', a.id]"><strong>{{ a.name }}</strong></a><br><span class="muted small">{{ a.code }}@if (a.bankName) { · {{ a.bankName }}}@if (a.iban) { · {{ a.iban }}}</span></td><td>{{ a.type === 'bank' ? 'Banque' : 'Caisse' }}</td><td>{{ a.accountCode || '—' }}</td>
          <td class="r">{{ a.openingBalanceMinor | money }}</td><td class="r" [class.neg]="a.balanceMinor < 0"><strong>{{ a.balanceMinor | money }}</strong></td>
          <td><span class="chip" [class.ok]="a.isActive" [class.off]="!a.isActive">{{ a.isActive ? 'Actif' : 'Inactif' }}</span>@if (a.allowNegative) { <span class="chip warn">Découvert autorisé</span>}</td><td class="r stick"><app-row-actions [actions]="actions(a)" /></td></tr>}</tbody></table></div>}</div></div>`,
  styles: `${PAYMENT_STYLES}.t td,.t th{white-space:nowrap}`,
})
export class AccountsPage {
  private api = inject(Api); private dialog = inject(MatDialog); private toast = inject(ToastService); auth = inject(AuthService); ref = inject(ReferenceDataService);
  position = signal<any>(null); accounts = computed<any[]>(() => this.position()?.accounts ?? []);
  ngOnInit() { this.ref.load$().subscribe(); this.load(); }
  load() { this.api.get('/treasury/position').subscribe({ next: (p) => this.position.set(p), error: (e) => this.toast.error(errorMessage(e)) }); }
  actions = (a: { id: string; name: string; isActive: boolean }): RowAction[] => [{ label: 'Consulter le compte', icon: 'visibility', link: ['/payments/accounts', a.id] }, { label: 'Modifier', icon: 'edit', run: () => this.edit(a), hidden: !this.auth.has('treasury:update') },
    { label: a.isActive ? 'Désactiver' : 'Activer', icon: a.isActive ? 'block' : 'check_circle', run: () => this.toggle(a), hidden: !this.auth.has('treasury:update') }];
  edit(a?: unknown) { this.dialog.open(AccountDialog, { data: a ?? null }).afterClosed().subscribe((r) => { if (r) { this.toast.success('Compte enregistré'); this.load(); } }); }
  toggle(a: { id: string; name: string; isActive: boolean }) {
    const apply = () => this.api.patch(`/treasury/accounts/${a.id}/active`, { isActive: !a.isActive }).subscribe({ next: () => { this.toast.success('Statut mis à jour'); this.load(); }, error: (e) => this.toast.error(errorMessage(e)) });
    if (!a.isActive) { apply(); return; }
    confirm(this.dialog, { title: `Désactiver ${a.name}`, message: 'Le compte n’acceptera plus de mouvements ; son historique reste consultable.', confirmLabel: 'Désactiver' }).subscribe((ok) => ok && apply());
  }
}
