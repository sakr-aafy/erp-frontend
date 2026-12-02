import { HttpClient, HttpErrorResponse, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, catchError, from, map, switchMap, throwError } from 'rxjs';
import { environment } from '../../../environments/environment';

@Injectable({ providedIn: 'root' })
export class DownloadService {
  private http = inject(HttpClient);

  /** Télécharge un fichier protégé (Bearer) et le propose à l'enregistrement. */
  save(path: string, params: Record<string, string | number | boolean | undefined> = {}, fallbackName = 'export'): Observable<void> {
    return this.fetch(path, params).pipe(map(({ blob, filename }) => {
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a'); a.href = url; a.download = filename ?? fallbackName; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    }));
  }
  /** Ouvre un PDF dans un nouvel onglet (impression). */
  openPdf(path: string): Observable<void> {
    return this.fetch(path, {}).pipe(map(({ blob }) => {
      const url = URL.createObjectURL(blob);
      if (!window.open(url, '_blank')) { const a = document.createElement('a'); a.href = url; a.download = 'document.pdf'; a.click(); }
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    }));
  }
  private printFrame: HTMLIFrameElement | null = null;
  /** Lance l'impression d'un PDF (même fichier que le téléchargement) ; à défaut, il est ouvert dans un nouvel onglet. */
  print(path: string): Observable<void> {
    return this.fetch(path, {}).pipe(map(({ blob }) => {
      const url = URL.createObjectURL(blob); const frame = document.createElement('iframe');
      this.printFrame?.remove(); this.printFrame = frame; // le cadre précédent reste en place tant que sa boîte d'impression peut être ouverte
      frame.className = 'print-frame'; frame.setAttribute('aria-hidden', 'true'); frame.tabIndex = -1;
      frame.style.cssText = 'position:fixed;right:0;bottom:0;width:1px;height:1px;border:0;opacity:0';
      frame.onload = () => { try { frame.contentWindow!.focus(); frame.contentWindow!.print(); } catch { window.open(url, '_blank'); } };
      frame.src = url; document.body.appendChild(frame);
      setTimeout(() => URL.revokeObjectURL(url), 300_000);
    }));
  }
  /** URL d'objet (blob) d'un fichier protégé, pour l'afficher dans la page (miniatures, aperçus). */
  blobUrl(path: string, params: Record<string, string | number | boolean | undefined> = {}): Observable<string> {
    return this.fetch(path, params).pipe(map(({ blob }) => URL.createObjectURL(blob)));
  }
  /** Ouvre un fichier protégé (PDF, image) dans un nouvel onglet, avec des paramètres (ex. disposition=inline). */
  open(path: string, params: Record<string, string | number | boolean | undefined> = {}): Observable<void> {
    return this.fetch(path, params).pipe(map(({ blob }) => {
      const url = URL.createObjectURL(blob);
      if (!window.open(url, '_blank', 'noopener')) { const a = document.createElement('a'); a.href = url; a.download = 'document'; a.click(); }
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    }));
  }
  private fetch(path: string, params: Record<string, string | number | boolean | undefined>) {
    let p = new HttpParams();
    for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== '') p = p.set(k, String(v));
    return this.http.get(`${environment.apiUrl}${path}`, { params: p, observe: 'response', responseType: 'blob' }).pipe(
      map((r) => ({ blob: r.body as Blob, filename: /filename="([^"]+)"/.exec(r.headers.get('Content-Disposition') ?? '')?.[1] })),
      // Les erreurs d'un téléchargement arrivent sous forme de Blob JSON : on en extrait le message de l'API
      catchError((err: unknown) => {
        if (err instanceof HttpErrorResponse && err.error instanceof Blob) {
          return from(err.error.text()).pipe(switchMap((t) => {
            let msg = 'Téléchargement impossible';
            try { msg = JSON.parse(t)?.error?.message ?? msg; } catch { /* corps non JSON */ }
            return throwError(() => new Error(msg));
          }));
        }
        return throwError(() => err);
      }),
    );
  }
}
