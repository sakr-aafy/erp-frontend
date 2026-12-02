import { DatePipe } from '@angular/common';
import { Component, computed, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { DomSanitizer, SafeResourceUrl } from '@angular/platform-browser';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialog, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { Api } from '../../../../core/services/api.service';
import { AuthService } from '../../../../core/authentication/auth.service';
import { errorMessage } from '../../../../core/services/api';
import { DownloadService } from '../../../../core/services/download.service';
import { ToastService } from '../../../../core/services/toast.service';
import { confirm } from '../../../../shared/components/confirm-dialog';
import { EmptyState } from '../../../../shared/components/empty-state';
import { Icon } from '../../../../shared/components/icon';
import { DOCUMENT_KINDS, DOSSIER_STYLES, LINK_TYPES } from './dossier.shared';

/** Aperçu d'un PDF ou d'une image, chargé avec le jeton de session (jamais par une adresse publique). */
@Component({
  selector: 'app-preview-dialog',
  imports: [MatDialogModule, MatButtonModule],
  template: `<h2 mat-dialog-title>{{ data.name }}</h2><mat-dialog-content>@if (data.image) {<img [src]="data.url" [alt]="data.name" />} @else {<iframe [src]="frame" [title]="data.name"></iframe>}</mat-dialog-content>
    <mat-dialog-actions align="end"><button mat-button mat-dialog-close type="button">Fermer</button></mat-dialog-actions>`,
  styles: `mat-dialog-content{width:min(860px,90vw)}img{max-width:100%;max-height:70vh;display:block;margin:auto}iframe{width:100%;height:70vh;border:0}`,
})
export class PreviewDialog {
  data = inject<{ name: string; url: string; image: boolean }>(MAT_DIALOG_DATA);
  // Adresse « blob: » créée par l'application à partir du fichier téléchargé
  frame: SafeResourceUrl = inject(DomSanitizer).bypassSecurityTrustResourceUrl(this.data.url);
}

@Component({
  selector: 'app-dossier-document-dialog',
  imports: [FormsModule, MatDialogModule, MatButtonModule, MatFormFieldModule, MatInputModule, MatSelectModule],
  template: `<h2 mat-dialog-title>Ajouter un document</h2>
    <mat-dialog-content style="display:flex;flex-direction:column;min-width:min(460px,86vw)">
      @if (error()) {<div style="color:var(--danger)" role="alert">{{ error() }}</div>}
      <mat-form-field appearance="outline"><mat-label>Type de document</mat-label><mat-select [(ngModel)]="kind" (selectionChange)="named()">@for (k of kinds; track k[0]) {<mat-option [value]="k[0]">{{ k[1] }}</mat-option>}</mat-select></mat-form-field>
      <mat-form-field appearance="outline"><mat-label>Intitulé</mat-label><input matInput [(ngModel)]="name" maxlength="120" /></mat-form-field>
      <mat-form-field appearance="outline"><mat-label>Document métier associé (facultatif)</mat-label><mat-select [(ngModel)]="linked"><mat-option value="">Le dossier</mat-option>@for (o of data.targets; track o.value) {<mat-option [value]="o.value">{{ o.label }}</mat-option>}</mat-select></mat-form-field>
      <label class="file">Fichier (PDF, image, Excel, Word — 10 Mo)<input type="file" accept=".pdf,.png,.jpg,.jpeg,.xlsx,.csv,.docx" (change)="pick($event)" /></label>
    </mat-dialog-content>
    <mat-dialog-actions align="end"><button mat-button type="button" mat-dialog-close>Annuler</button><button mat-flat-button color="primary" type="button" (click)="save()" [disabled]="!name.trim() || saving()">Ajouter</button></mat-dialog-actions>`,
  styles: `.file{display:flex;flex-direction:column;gap:6px;font-size:13px;color:var(--muted)}`,
})
export class DossierDocumentDialog {
  data = inject<{ fileId: string; targets: { value: string; label: string }[] }>(MAT_DIALOG_DATA); private dialogRef = inject(MatDialogRef<DossierDocumentDialog>); private api = inject(Api);
  kinds = Object.entries(DOCUMENT_KINDS); kind = 'invoice'; name = DOCUMENT_KINDS['invoice']!; linked = ''; file: File | null = null; error = signal(''); saving = signal(false); private created = '';
  named() { if (Object.values(DOCUMENT_KINDS).includes(this.name) || !this.name.trim()) this.name = DOCUMENT_KINDS[this.kind]!; }
  pick(e: Event) { this.file = (e.target as HTMLInputElement).files?.[0] ?? null; }
  save() {
    this.saving.set(true); this.error.set('');
    const fail = (e: unknown) => { this.error.set(errorMessage(e)); this.saving.set(false); };
    const upload = (id: string) => (this.file ? this.api.upload(`/imports/${this.data.fileId}/documents/${id}/file`, this.file).subscribe({ next: () => this.dialogRef.close(true), error: fail }) : this.dialogRef.close(true));
    if (this.created) { upload(this.created); return; }
    const [type, id] = this.linked.split(':');
    this.api.post(`/imports/${this.data.fileId}/documents`, { name: this.name.trim(), kind: this.kind, ...(this.linked && { linked: { type, id } }) }).subscribe({ next: (f) => { this.created = f.documents.at(-1).id; upload(this.created); }, error: fail });
  }
}

/** Onglet « Documents » : justificatifs du dossier, consultation, aperçu et téléchargement protégés. */
@Component({
  selector: 'app-dossier-documents',
  imports: [DatePipe, MatButtonModule, Icon, EmptyState],
  template: `<div class="card sec"><div class="head"><h3>Documents du dossier</h3><span class="spacer"></span>@if (canEdit()) {<button mat-flat-button color="primary" type="button" (click)="add()"><app-icon name="note_add" />Ajouter un document</button>}</div>
    @if (!file().documents.length) {<app-empty-state icon="description" message="Aucun document : facture commerciale, liste de colisage, transport, déclaration douanière, quittances, SWIFT…" />}
    @else {<div class="table-wrap"><table class="t"><thead><tr><th>Nom</th><th>Type</th><th>Document associé</th><th class="r">Taille</th><th>Ajouté le</th><th>Auteur</th><th></th></tr></thead>
      <tbody>@for (d of file().documents; track d.id) {<tr><td><strong>{{ d.name }}</strong><small>{{ d.fileName ?? 'Fichier en attente' }}</small></td><td>{{ kind(d.kind) }}</td><td>{{ d.linked ? links[d.linked.type] ?? 'Frais' : 'Dossier' }}<small>{{ d.linked?.number }}</small></td>
        <td class="r">{{ d.hasFile ? size(d.size) : '—' }}</td><td>{{ d.uploadedAt ? (d.uploadedAt | date: 'dd/MM/yyyy HH:mm') : '—' }}</td><td>{{ d.author ?? '—' }}</td>
        <td class="r">@if (d.hasFile) {@if (previewable(d)) {<button mat-icon-button type="button" (click)="preview(d)" [attr.aria-label]="'Aperçu ' + d.name" title="Aperçu"><app-icon name="visibility" /></button>}<button mat-icon-button type="button" (click)="download(d)" [attr.aria-label]="'Télécharger ' + d.name" title="Télécharger"><app-icon name="download" /></button>}
          @if (canEdit() && (!d.hasFile || file().status !== 'finalized')) {<input #f type="file" hidden accept=".pdf,.png,.jpg,.jpeg,.xlsx,.csv,.docx" (change)="upload(d, f)" /><button mat-button type="button" (click)="f.click()">{{ d.hasFile ? 'Remplacer' : 'Joindre' }}</button>}
          @if (canEdit() && file().status !== 'finalized') {<button mat-icon-button type="button" (click)="remove(d)" [attr.aria-label]="'Supprimer ' + d.name"><app-icon name="delete" /></button>}</td></tr>}</tbody></table></div>}</div>`,
  styles: DOSSIER_STYLES,
})
export class DossierDocuments {
  fileId = input.required<string>(); file = input.required<any>(); view = input.required<any>(); changed = output<void>();
  private api = inject(Api); private dialog = inject(MatDialog); private toast = inject(ToastService); private dl = inject(DownloadService); private auth = inject(AuthService);
  links = LINK_TYPES; kind = (k: string) => DOCUMENT_KINDS[k] ?? k;
  canEdit = computed(() => this.auth.has('imports:update') && this.file().status !== 'cancelled');
  size = (n: number) => (n >= 1_048_576 ? `${(n / 1_048_576).toFixed(1).replace('.', ',')} Mo` : `${Math.max(1, Math.round(n / 1024))} Ko`);
  previewable = (d: { fileName: string }) => /\.(pdf|png|jpe?g)$/i.test(d.fileName ?? '');
  private url = (d: { id: string }) => `/imports/${this.fileId()}/documents/${d.id}/file`;
  add() {
    const docs = this.view().documents; const targets = [...(['orders', 'invoices', 'receipts'] as const).flatMap((k) => (docs?.[k] ?? []).map((x: any) => ({ value: `${k.slice(0, -1)}:${x.id}`, label: `${LINK_TYPES[k.slice(0, -1)]} ${x.number ?? x.externalRef}` }))),
      ...(this.view().payments ?? []).map((p: any) => ({ value: `payment:${p.id}`, label: `Paiement ${p.number}` })), ...this.view().fees.map((c: any) => ({ value: `fee:${c.id}`, label: `Frais — ${c.label || c.typeLabel}` }))];
    this.dialog.open(DossierDocumentDialog, { data: { fileId: this.fileId(), targets }, maxWidth: '95vw' }).afterClosed().subscribe(() => this.changed.emit());
  }
  upload(d: { id: string }, input: HTMLInputElement) { const f = input.files?.[0]; if (!f) return; this.api.upload(this.url(d), f).subscribe({ next: () => { this.toast.success('Fichier enregistré'); this.changed.emit(); }, error: (e) => { this.toast.error(errorMessage(e)); input.value = ''; } }); }
  download(d: { id: string; fileName: string }) { this.dl.save(this.url(d), {}, d.fileName).subscribe({ error: (e) => this.toast.error(errorMessage(e)) }); }
  preview(d: { id: string; fileName: string; name: string }) {
    this.dl.blobUrl(this.url(d)).subscribe({ next: (url) => {
      const image = !/\.pdf$/i.test(d.fileName);
      const open = (u: string) => this.dialog.open(PreviewDialog, { data: { name: d.name, url: u, image }, maxWidth: '95vw' }).afterClosed().subscribe(() => URL.revokeObjectURL(u));
      if (image) { open(url); return; }
      // Le type du blob est rétabli pour que le navigateur affiche le PDF
      void fetch(url).then((r) => r.blob()).then((b) => { URL.revokeObjectURL(url); open(URL.createObjectURL(new Blob([b], { type: 'application/pdf' }))); });
    }, error: (e) => this.toast.error(errorMessage(e)) });
  }
  remove(d: { id: string; name: string }) { confirm(this.dialog, { title: 'Supprimer le document', message: `Supprimer « ${d.name} » et son fichier ?`, confirmLabel: 'Supprimer', danger: true }).subscribe((ok) => ok && this.api.delete<unknown>(`/imports/${this.fileId()}/documents/${d.id}`).subscribe({ next: () => { this.toast.success('Document supprimé'); this.changed.emit(); }, error: (e) => this.toast.error(errorMessage(e)) })); }
}
