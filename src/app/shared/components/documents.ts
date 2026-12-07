import { Component, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AuthService } from '../../core/authentication/auth.service';
import { AddressSnapshot } from '../models/api.models';
import { AddressBody } from './address-card';
import { Icon } from './icon';

/** Briques communes des fiches de documents (devis, ventes, achats) : en-tête, lien vers la fiche liée et cartes d'informations. */

export type PartyKind = 'customers' | 'suppliers';
/** Renvoyé par le serveur avec la fiche : la fiche liée existe-t-elle toujours, et quel est son code. */
export interface PartyRef { available: boolean; code: string | null }

/** Nom du client ou du fournisseur : lien vers sa fiche si l'utilisateur peut l'ouvrir, simple texte sinon. */
@Component({
  selector: 'app-party-link',
  imports: [RouterLink],
  template: `@if (auth.has(kind() + ':view') && id() && available()) {<a class="party" [routerLink]="['/' + kind(), id()]">{{ name() }}</a>} @else {<span class="party off">{{ name() }}</span>}`,
  styles: `.party{color:var(--brand);font-weight:600;text-decoration:none;border-radius:2px;overflow-wrap:anywhere}a.party:hover{text-decoration:underline}a.party:focus-visible{outline:none;box-shadow:var(--ring)}.party.off{color:var(--text-2)}`,
})
export class PartyLink {
  auth = inject(AuthService);
  kind = input.required<PartyKind>(); id = input<string | null | undefined>(); name = input<string | null | undefined>(); available = input(true);
}

/** En-tête d'une fiche : icône, titre, statuts (`docChips`), ligne d'identité (`docSub`), montant (`docAmount`) et actions (`docActions`). */
@Component({
  selector: 'app-document-header',
  imports: [RouterLink, Icon],
  template: `
    <a class="back" [routerLink]="backLink()"><app-icon name="arrow_back" />{{ backLabel() }}</a>
    <section class="card head">
      <span class="logo"><app-icon [name]="icon()" /></span>
      <div class="id">
        <div class="nm"><h1>{{ heading() }}</h1><ng-content select="[docChips]" /></div>
        <ng-content select="[docSub]" />
      </div>
      <ng-content select="[docAmount]" />
      <ng-content select="[docActions]" />
    </section>`,
  styles: `:host{display:block;margin-bottom:16px}.back{display:inline-flex;align-items:center;gap:6px;color:var(--muted);text-decoration:none;margin-bottom:12px;font-size:14px}.back:hover{color:var(--brand)}
    .head{display:flex;align-items:center;gap:16px;flex-wrap:wrap;border-top:3px solid var(--accent)}.logo{display:grid;place-items:center;width:56px;height:56px;border-radius:var(--r-lg);background:var(--brand);color:#fff;flex:none;--icon-size:1.6rem}
    .id{flex:1;min-width:min(240px,100%)}.nm{display:flex;align-items:center;gap:12px;flex-wrap:wrap}h1{margin:0;font-size:22px;line-height:30px;font-weight:600;letter-spacing:-.01em;overflow-wrap:anywhere}
    :host ::ng-deep [docChips]{display:flex;gap:8px;flex-wrap:wrap;align-items:center}:host ::ng-deep [docChips] .chip{margin:0}:host ::ng-deep .status-chip::before,:host ::ng-deep .version::before{display:none}:host ::ng-deep .status-chip app-icon{--icon-size:.85rem}
    :host ::ng-deep [docSub]{display:flex;gap:8px;flex-wrap:wrap;color:var(--muted);font-size:14px;margin-top:4px;overflow-wrap:anywhere}:host ::ng-deep [docSub]>*+*:not(app-party-link)::before{content:'·';margin-right:8px}
    :host ::ng-deep [docAmount]{display:flex;flex-direction:column;align-items:flex-end;gap:2px}:host ::ng-deep [docAmount]:empty{display:none}:host ::ng-deep [docAmount] strong{font-size:22px;color:var(--brand);font-variant-numeric:tabular-nums;white-space:nowrap}
    :host ::ng-deep [docActions]{display:flex;gap:8px;flex-wrap:wrap;justify-content:flex-end;width:100%;border-top:1px solid var(--border);padding-top:12px}:host ::ng-deep [docActions]:empty{display:none}:host ::ng-deep [docActions] .danger{color:var(--danger)}
    @media (max-width:600px){:host ::ng-deep [docAmount]{align-items:flex-start;width:100%}.logo{width:44px;height:44px}h1{font-size:19px}:host ::ng-deep [docActions]{justify-content:flex-start}}`,
})
export class DocumentHeader {
  icon = input.required<string>(); heading = input.required<string>(); backLink = input.required<string>(); backLabel = input.required<string>();
}

export interface DocumentCard {
  /** Classe propre à la carte (repère stable). */
  cls: string; title: string; strong?: string | null | undefined; code?: string | null | undefined; lines?: (string | null | undefined | false)[]; text?: string | null | undefined;
  address?: AddressSnapshot | null | undefined; empty?: string; note?: string | null | undefined; link?: { commands: unknown[]; label: string } | null;
}

/** Cartes d'informations d'un document : les valeurs affichées sont celles figées sur le document, fournies par la fiche. */
@Component({
  selector: 'app-document-cards',
  imports: [AddressBody, RouterLink, Icon],
  host: { '[class.six]': 'cards().length === 6' },
  template: `@for (c of cards(); track c.cls) {<section class="card {{ c.cls }}"><h3>{{ c.title }}</h3>
    @if (c.strong) {<strong>{{ c.strong }}</strong>}@if (c.code) {<span class="code">{{ c.code }}</span>}
    @if (c.address) {<app-address-body [a]="c.address" />}@if (c.text) {<p class="pre">{{ c.text }}</p>}
    @for (l of c.lines ?? []; track $index) {@if (l) {<span class="muted">{{ l }}</span>}}
    @if (!c.strong && !c.address && !c.text && !hasLine(c)) {<p class="muted">{{ c.empty ?? 'Non renseigné' }}</p>}
    @if (c.note) {<span class="muted small">{{ c.note }}</span>}
    @if (c.link) {<a class="open" [routerLink]="c.link.commands">{{ c.link.label }}<app-icon name="chevron_right" /></a>}</section>}`,
  styles: `:host{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(200px,100%),1fr));gap:12px;margin-bottom:16px}section{display:flex;flex-direction:column;gap:4px;overflow-wrap:anywhere;min-width:0}h3{margin:0 0 8px;font-size:14px;font-weight:600}p{margin:0}
    .code{font-weight:600;color:var(--brand)}.pre{white-space:pre-wrap}.small{font-size:12px}.open{display:inline-flex;align-items:center;gap:2px;margin-top:auto;padding-top:8px;align-self:flex-start;color:var(--brand);font-size:13px;font-weight:600;text-decoration:none;--icon-size:1rem}.open:hover{text-decoration:underline}.open:focus-visible{outline:none;box-shadow:var(--ring)}
    @media (min-width:900px){:host(.six){grid-template-columns:repeat(3,minmax(0,1fr))}}`,
})
export class DocumentCards {
  cards = input.required<DocumentCard[]>();
  hasLine = (c: DocumentCard) => !!c.lines?.some(Boolean);
}

/** Adresse de facturation (champs simples) sur plusieurs lignes. */
export const addressText = (a?: { street?: string | null; city?: string | null; postalCode?: string | null; country?: string | null } | null) =>
  (a ? [a.street, [a.postalCode, a.city].filter(Boolean).join(' '), a.country].filter(Boolean).join('\n') : '');
