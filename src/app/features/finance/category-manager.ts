import { DatePipe } from '@angular/common';
import { Component, inject, output, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog, MatDialogModule } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { AuthService } from '../../core/authentication/auth.service';
import { errorMessage } from '../../core/services/api';
import { Api } from '../../core/services/api.service';
import { ToastService } from '../../core/services/toast.service';
import { confirm } from '../../shared/components/confirm-dialog';
import { EmptyState } from '../../shared/components/empty-state';
import { Icon } from '../../shared/components/icon';
import { prompt } from '../../shared/components/prompt-dialog';

export interface Category { id: string; name: string; accountCode: string | null; isActive: boolean; archived: boolean; usedCount: number; history: { action: string; detail: string | null; userName: string | null; at: string }[] }
const ACTION: Record<string, string> = { created: 'Créée', renamed: 'Renommée', account: 'Code comptable', activated: 'Activée', deactivated: 'Désactivée', archived: 'Archivée' };

/** Catégories de dépense : ajouter, renommer, activer / désactiver, archiver. Une catégorie utilisée n'est jamais supprimée. */
@Component({
  selector: 'app-category-manager',
  imports: [DatePipe, ReactiveFormsModule, MatButtonModule, MatFormFieldModule, MatInputModule, Icon, EmptyState],
  template: `
    @if (error()) {<p class="err" role="alert">{{ error() }}</p>}
    @if (auth.has('expenses:create')) {<form [formGroup]="form" class="add" (ngSubmit)="add()">
      <mat-form-field appearance="outline" subscriptSizing="dynamic"><mat-label>Nouvelle catégorie</mat-label><input matInput formControlName="name" maxlength="80" /></mat-form-field>
      <mat-form-field appearance="outline" subscriptSizing="dynamic"><mat-label>Code comptable (facultatif)</mat-label><input matInput formControlName="accountCode" /></mat-form-field>
      <button mat-flat-button color="primary" type="submit" [disabled]="busy()"><app-icon name="add" />Ajouter</button></form>}
    @if (!cats().length) {<app-empty-state icon="category" message="Aucune catégorie de dépense." />}
    @else {<div class="table-wrap"><table class="t cats"><thead><tr><th>Catégorie</th><th>Code comptable</th><th class="r">Dépenses</th><th>Statut</th><th class="r">Actions</th></tr></thead><tbody>
      @for (c of cats(); track c.id) {<tr [class.archived]="c.archived"><td class="name"><strong>{{ c.name }}</strong></td><td data-label="Code comptable">{{ c.accountCode || '—' }}</td><td class="r" data-label="Dépenses">{{ c.usedCount }}</td>
        <td data-label="Statut"><span class="chip" [class.ok]="c.isActive" [class.warn]="!c.isActive && !c.archived" [class.off]="c.archived">{{ c.archived ? 'Archivée' : c.isActive ? 'Active' : 'Inactive' }}</span></td>
        <td class="r acts">
          @if (auth.has('expenses:update')) {
            <button mat-icon-button type="button" (click)="rename(c)" [attr.aria-label]="'Renommer ' + c.name" title="Renommer"><app-icon name="edit" /></button>
            @if (c.archived) {<button mat-icon-button type="button" (click)="setActive(c, true, 'Catégorie réactivée')" [attr.aria-label]="'Réactiver ' + c.name" title="Réactiver"><app-icon name="unarchive" /></button>}
            @else {
              <button mat-icon-button type="button" (click)="setActive(c, !c.isActive, c.isActive ? 'Catégorie désactivée' : 'Catégorie activée')" [attr.aria-label]="(c.isActive ? 'Désactiver ' : 'Activer ') + c.name" [title]="c.isActive ? 'Désactiver' : 'Activer'"><app-icon [name]="c.isActive ? 'block' : 'check_circle'" /></button>
              <button mat-icon-button type="button" (click)="archive(c)" [attr.aria-label]="'Archiver ' + c.name" title="Archiver"><app-icon name="archive" /></button>
            }
          }
          @if (!c.usedCount && auth.has('expenses:delete')) {<button mat-icon-button type="button" (click)="remove(c)" [attr.aria-label]="'Supprimer ' + c.name" title="Supprimer (jamais utilisée)"><app-icon name="delete" /></button>}
          <button mat-icon-button type="button" (click)="open.set(open() === c.id ? '' : c.id)" [attr.aria-expanded]="open() === c.id" [attr.aria-label]="'Historique de ' + c.name" title="Historique"><app-icon name="history" /></button>
        </td></tr>
        @if (open() === c.id) {<tr class="history"><td colspan="5">@for (h of c.history; track $index) {<div>{{ h.at | date: 'dd/MM/yyyy HH:mm' }} — {{ action(h.action) }}@if (h.detail) { : {{ h.detail }}}@if (h.userName) { <span class="muted">par {{ h.userName }}</span>}</div>} @empty {<span class="muted">Aucune modification enregistrée.</span>}</td></tr>}}
    </tbody></table></div>}
    <p class="muted small">Une catégorie archivée n’est plus proposée pour une nouvelle dépense ; les dépenses passées la conservent. Un renommage ne réécrit pas les dépenses déjà enregistrées.</p>`,
  styles: `.add{display:flex;gap:12px;flex-wrap:wrap;align-items:center;margin:4px 0 14px}.add mat-form-field{flex:1 1 200px}.err{color:var(--danger)}.r{text-align:right}.cats{width:100%}.cats td{vertical-align:middle}.acts{white-space:nowrap}.acts .mat-mdc-icon-button{--mat-icon-button-state-layer-size:32px;width:32px;height:32px;padding:4px}.archived td:first-child strong{color:var(--muted)}.history td{background:var(--surface-2);font-size:12px}.small{font-size:12px;margin:10px 0 0}:host{display:block;container-type:inline-size}
    @container (max-width:560px){.cats,.cats tbody,.cats tr,.cats td{display:block}.cats thead{display:none}.cats tr{padding:10px 0;border-bottom:1px solid var(--border)}.cats td{border:0;padding:3px 0}.cats td[data-label]{display:flex;justify-content:space-between;align-items:center;gap:8px}.cats td[data-label]::before{content:attr(data-label);color:var(--muted);font-size:12px}.cats .acts{text-align:right;padding-right:8px}.cats .history td{padding:6px 8px}}`,
})
export class CategoryManager {
  private api = inject(Api); private toast = inject(ToastService); private dialog = inject(MatDialog); auth = inject(AuthService);
  changed = output<void>();
  cats = signal<Category[]>([]); error = signal(''); busy = signal(false); open = signal('');
  form = inject(FormBuilder).nonNullable.group({ name: ['', Validators.required], accountCode: [''] });
  action = (a: string) => ACTION[a] ?? a;
  ngOnInit() { this.load(); }
  load() { this.api.get<Category[]>('/expense-categories').subscribe({ next: (c) => this.cats.set(c), error: (e) => this.error.set(errorMessage(e)) }); }
  private done(message: string) { this.toast.success(message); this.error.set(''); this.busy.set(false); this.load(); this.changed.emit(); }
  private failed = (e: unknown) => { this.error.set(errorMessage(e)); this.busy.set(false); };
  add() {
    const v = this.form.getRawValue(); const name = v.name.replace(/\s+/g, ' ').trim();
    if (name.length < 2) { this.error.set('Nom de la catégorie requis (2 caractères minimum).'); return; }
    this.busy.set(true);
    this.api.post('/expense-categories', { name, ...(v.accountCode.trim() && { accountCode: v.accountCode.trim() }) }).subscribe({ next: () => { this.form.reset(); this.done('Catégorie ajoutée'); }, error: this.failed });
  }
  rename(c: Category) { prompt(this.dialog, { title: 'Renommer la catégorie', label: 'Nouveau nom', value: c.name, confirmLabel: 'Renommer' }).subscribe((name) => name && this.api.put(`/expense-categories/${c.id}`, { name }).subscribe({ next: () => this.done('Catégorie renommée'), error: this.failed })); }
  setActive(c: Category, isActive: boolean, message: string) { this.api.put(`/expense-categories/${c.id}`, { name: c.name, isActive }).subscribe({ next: () => this.done(message), error: this.failed }); }
  archive(c: Category) { confirm(this.dialog, { title: 'Archiver la catégorie', message: `« ${c.name} » ne sera plus proposée pour une nouvelle dépense. Les dépenses existantes la conservent.`, confirmLabel: 'Archiver' }).subscribe((ok) => ok && this.api.post(`/expense-categories/${c.id}/archive`).subscribe({ next: () => this.done('Catégorie archivée'), error: this.failed })); }
  remove(c: Category) { confirm(this.dialog, { title: 'Supprimer la catégorie', message: `Supprimer « ${c.name} », qui n’a jamais été utilisée ?`, confirmLabel: 'Supprimer', danger: true }).subscribe((ok) => ok && this.api.delete(`/expense-categories/${c.id}`).subscribe({ next: () => this.done('Catégorie supprimée'), error: this.failed })); }
}

@Component({
  selector: 'app-category-dialog',
  imports: [MatDialogModule, MatButtonModule, CategoryManager],
  template: `<h2 mat-dialog-title>Gérer les catégories</h2><mat-dialog-content><div class="body"><app-category-manager /></div></mat-dialog-content>
    <mat-dialog-actions align="end"><button mat-flat-button color="primary" type="button" mat-dialog-close>Fermer</button></mat-dialog-actions>`,
  styles: `.body{width:720px;max-width:100%;box-sizing:border-box;padding-top:4px}`,
})
export class CategoryDialog {}
export const openCategories = (dialog: MatDialog) => dialog.open(CategoryDialog, { maxWidth: '96vw', autoFocus: 'dialog' }).afterClosed();
