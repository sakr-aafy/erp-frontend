/**
 * Valeurs proposées à la sélection d'un article du catalogue : une seule logique pour les ventes, les achats et les réceptions.
 * Ce sont des valeurs par défaut modifiables ; le serveur reste la source de vérité des calculs et des contrôles.
 */
export interface CatalogArticle {
  id: string; reference: string; name: string; kind?: string | null; unitCode?: string | null; quantityDecimals?: number; hasSerial?: boolean;
  salePriceMinor?: number | null; vatRateCode?: string | null; minSalePriceMinor?: number | null; maxDiscountPct?: number | null;
  /** Absents (null) pour qui n'a pas le droit de voir les prix d'achat, ou tant qu'aucun taux réel n'a converti un prix en devise. */
  purchasePriceMinor?: number | null; purchaseCurrency?: string | null; purchasePriceForeignMinor?: number | null;
}

/** `ok` : prix proposé ; `rate` : prix en devise sans taux réel (à demander au serveur) ; `currency` : prix de la fiche dans une autre devise ; `none` : aucun prix d'achat. */
export type PurchasePriceState = 'ok' | 'rate' | 'currency' | 'none';
export interface PurchasePrice { state: PurchasePriceState; minor: number | null; /** Devise du prix proposé (celle du document). */ currency: string; /** Devise du prix de la fiche, si différente du document. */ articleCurrency: string | null }

/**
 * Prix d'achat à proposer dans un document de devise `docCurrency` : celui de la fiche s'il est dans cette devise,
 * jamais un montant recopié d'une autre devise, jamais le prix de vente, le CMP ou un taux estimatif.
 */
export function purchasePrice(p: CatalogArticle, docCurrency: string | null | undefined, base: string): PurchasePrice {
  const doc = docCurrency || base; const own = p.purchaseCurrency || null;
  if (doc === base) {
    if (!own || own === base) { const m = p.purchasePriceMinor ?? null; return { state: m ? 'ok' : 'none', minor: m || null, currency: doc, articleCurrency: null }; }
    if (p.purchasePriceMinor) return { state: 'ok', minor: p.purchasePriceMinor, currency: doc, articleCurrency: own }; // contre-valeur réelle déjà enregistrée
    return { state: p.purchasePriceForeignMinor ? 'rate' : 'none', minor: null, currency: doc, articleCurrency: own };
  }
  if (own === doc && p.purchasePriceForeignMinor) return { state: 'ok', minor: p.purchasePriceForeignMinor, currency: doc, articleCurrency: own };
  return { state: own || p.purchasePriceMinor ? 'currency' : 'none', minor: null, currency: doc, articleCurrency: own ?? base };
}

/** Message affiché quand aucun prix n'est proposé (le prix se saisit alors à la main, selon les règles existantes). */
export function purchasePriceNotice(r: PurchasePrice): string | null {
  switch (r.state) {
    case 'ok': return null;
    case 'rate': return `Prix de la fiche en ${r.articleCurrency} : aucun taux réel pour le convertir, saisissez le prix en ${r.currency}`;
    case 'currency': return `Prix de la fiche en ${r.articleCurrency} : saisissez le prix en ${r.currency} (aucune conversion automatique)`;
    default: return 'Aucun prix d’achat sur la fiche article : à saisir';
  }
}

/** Prix de vente de la fiche (jamais le prix d'achat) ; `null` si aucun prix n'est renseigné. */
export const salePrice = (p: Partial<CatalogArticle>): number | null => (p.salePriceMinor && p.salePriceMinor > 0 ? p.salePriceMinor : null);

/** Avertissements non bloquants d'une ligne de vente, selon les seuils de la fiche article. */
export function saleWarnings(p: Pick<CatalogArticle, 'minSalePriceMinor' | 'maxDiscountPct' | 'salePriceMinor'>, unitPriceMinor: number, discountPct: number): string[] {
  const w: string[] = [];
  if (p.minSalePriceMinor && unitPriceMinor * (1 - discountPct / 100) < p.minSalePriceMinor) w.push('Prix net inférieur au prix minimum de vente de l’article');
  if (p.maxDiscountPct != null && discountPct > p.maxDiscountPct) w.push(`Remise supérieure à la remise maximale de l’article (${p.maxDiscountPct} %)`);
  return w;
}
