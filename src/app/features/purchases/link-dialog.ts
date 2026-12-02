import { Component, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule } from '@angular/material/dialog';
import { Api } from '../../core/services/api.service';
import { errorMessage } from '../../core/services/api';
import { Skeleton } from '../../shared/components/skeleton';
import { QtyPipe } from '../../shared/pipes/quantity.pipe';

interface Candidate { kind: string; line: string; other: string; maxQty: number; unit: string | null; [k: string]: unknown }
const KIND: Record<string, string> = { invoice_receipt: 'Facture ↔ réception', order_invoice: 'Commande ↔ facture', order_receipt: 'Commande ↔ réception' };

/** Rapprochement de documents existants : seules les lignes compatibles (même fournisseur, article, quantités disponibles) sont proposées. */
@Component({
  selector: 'app-link-dialog',
  imports: [QtyPipe, MatDialogModule, MatButtonModule, Skeleton],
  template: `<h2 mat-dialog-title>Rapprocher des documents</h2>
    <mat-dialog-content><div class="body">
      @if (error()) {<p class="err" role="alert">{{ error() }}</p>}
      @if (done()) {<p class="ok" role="status">{{ done() }}</p>}
      @if (!items()) {<app-skeleton />}
      @else if (!items()!.length) {<p class="muted">Aucun rapprochement possible : il faut un document du même fournisseur, avec le même article et une quantité encore disponible.</p>}
      @else {<p class="muted small">Une facture qui couvre une réception provisoire régularise la valeur de la part encore en stock.</p>
        @for (c of items(); track $index) {<div class="row"><div class="what"><strong>{{ c.line }}</strong><span class="muted">{{ kind[c.kind] }} — {{ c.other }} · disponible {{ c.maxQty | qty }} {{ c.unit }}</span></div>
          <input #q type="text" inputmode="decimal" [value]="('' + c.maxQty).replace('.', ',')" [attr.aria-label]="'Quantité à rapprocher avec ' + c.other" />
          <button mat-stroked-button type="button" [disabled]="busy()" (click)="link(c, q.value)">Rapprocher</button></div>}}
    </div></mat-dialog-content>
    <mat-dialog-actions align="end"><button mat-button type="button" [mat-dialog-close]="changed()">Fermer</button></mat-dialog-actions>`,
  styles: `.body{width:620px;max-width:100%;box-sizing:border-box}.row{display:flex;gap:10px;align-items:center;flex-wrap:wrap;padding:10px 0;border-bottom:1px solid var(--border)}.what{display:flex;flex-direction:column;flex:1;min-width:200px}.what span{font-size:12px}input{width:90px;text-align:right;font:inherit;border:1px solid var(--border-strong);border-radius:6px;padding:6px 8px}.err{color:var(--danger)}.ok{color:var(--brand);font-weight:600}.small{font-size:12px}`,
})
export class LinkDialog {
  data = inject<{ type: 'invoice' | 'receipt'; id: string }>(MAT_DIALOG_DATA); private api = inject(Api); kind = KIND;
  items = signal<Candidate[] | null>(null); error = signal(''); done = signal(''); busy = signal(false); changed = signal(false);
  constructor() { this.load(); }
  load() { this.api.get<{ items: Candidate[] }>('/purchase-links/candidates', { type: this.data.type, id: this.data.id }).subscribe({ next: (r) => this.items.set(r.items), error: (e) => { this.items.set([]); this.error.set(errorMessage(e)); } }); }
  link(c: Candidate, raw: string) {
    const quantity = Number(raw.replace(',', '.')); this.error.set(''); this.done.set('');
    if (!(quantity > 0) || quantity > c.maxQty) { this.error.set(`Quantité entre 0 et ${c.maxQty}.`); return; }
    const { line, other, maxQty: _max, unit: _unit, ...ids } = c; this.busy.set(true);
    this.api.postOnce('/purchase-links', { ...ids, quantity }, crypto.randomUUID()).subscribe({ next: () => { this.busy.set(false); this.changed.set(true); this.done.set(`Rapproché : ${line} — ${other}`); this.load(); }, error: (e) => { this.busy.set(false); this.error.set(errorMessage(e)); this.load(); } });
  }
}
