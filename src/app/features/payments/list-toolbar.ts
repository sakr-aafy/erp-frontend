import { Component, input, output } from '@angular/core';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { Icon } from '../../shared/components/icon';

/** Première ligne d'une liste : onglets de vue à gauche, recherche à droite (sous les onglets sur petit écran). */
@Component({
  selector: 'app-list-toolbar',
  imports: [ReactiveFormsModule, Icon],
  template: `<div class="topline">
    @if (views().length) {<div class="views" role="tablist" [attr.aria-label]="label()">@for (v of views(); track v.value) {<button type="button" role="tab" class="v" [class.on]="view() === v.value" [attr.aria-selected]="view() === v.value" (click)="viewChange.emit(v.value)">{{ v.label }}</button>}</div>}
    <label class="search"><app-icon name="search" /><span class="cdk-visually-hidden">Rechercher</span><input type="search" [formControl]="search()" [placeholder]="'Rechercher : ' + placeholder()" aria-label="Rechercher" autocomplete="off" /></label>
  </div>`,
  styles: `.topline{display:flex;gap:12px;flex-wrap:wrap;align-items:center;margin-bottom:12px}.views{display:flex;gap:6px;flex-wrap:wrap}
    .v{padding:7px 16px;border:1px solid var(--border-strong);border-radius:999px;background:var(--surface);font:inherit;font-size:13px;font-weight:500;color:var(--text-2);cursor:pointer}.v.on{background:var(--brand);border-color:var(--brand);color:#fff}.v:focus-visible{outline:none;box-shadow:var(--ring)}
    .search{display:flex;align-items:center;gap:8px;margin-left:auto;flex:0 1 360px;min-width:220px;padding:0 14px;height:40px;border:1px solid var(--border-strong);border-radius:999px;background:var(--surface);color:var(--muted);--icon-size:1.1rem}
    .search:focus-within{border-color:var(--brand);box-shadow:var(--ring)}input{flex:1;min-width:0;border:0;outline:0;background:transparent;font:inherit;font-size:14px;color:inherit}input{color:var(--text)}
    @media (max-width:600px){.search{flex-basis:100%;margin-left:0}}`,
})
export class ListToolbar {
  views = input<{ value: string; label: string }[]>([]); view = input(''); label = input('Vues'); search = input.required<FormControl<string>>(); placeholder = input('');
  viewChange = output<string>();
}
