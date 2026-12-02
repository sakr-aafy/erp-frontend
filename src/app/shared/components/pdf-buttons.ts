import { Component, inject, input } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { errorMessage } from '../../core/services/api';
import { DownloadService } from '../../core/services/download.service';
import { ToastService } from '../../core/services/toast.service';
import { Icon } from './icon';

/** Prévisualiser, télécharger, imprimer : les trois actions utilisent le même PDF produit par le serveur. */
@Component({
  selector: 'app-pdf-buttons',
  imports: [MatButtonModule, Icon],
  template: `<button mat-stroked-button type="button" (click)="run('openPdf')"><app-icon name="visibility" />Prévisualiser</button>
    <button mat-stroked-button type="button" (click)="download()"><app-icon name="download" />Télécharger PDF</button>
    <button mat-stroked-button type="button" (click)="run('print')"><app-icon name="print" />Imprimer</button>`,
  styles: `:host{display:contents}`,
})
export class PdfButtons {
  private dl = inject(DownloadService); private toast = inject(ToastService);
  path = input.required<string>();
  /** Nom proposé si le serveur n'en fournit pas. */
  name = input('document.pdf');
  private fail = { error: (e: unknown) => this.toast.error(errorMessage(e)) };
  run(action: 'openPdf' | 'print') { this.dl[action](this.path()).subscribe(this.fail); }
  download() { this.dl.save(this.path(), {}, this.name()).subscribe(this.fail); }
}
