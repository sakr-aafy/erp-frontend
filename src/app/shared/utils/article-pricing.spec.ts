import { describe, expect, it } from 'vitest';
import { purchasePrice, purchasePriceNotice, salePrice, saleWarnings, type CatalogArticle } from './article-pricing';

const base: CatalogArticle = { id: '1', reference: 'R', name: 'N' };
describe('prix proposés à la sélection d’un article', () => {
  it('vente : le prix de vente de la fiche, jamais le prix d’achat ; absent → null', () => {
    expect(salePrice({ ...base, salePriceMinor: 400_000, purchasePriceMinor: 150_000 })).toBe(400_000);
    expect(salePrice({ ...base, salePriceMinor: 0, purchasePriceMinor: 150_000 })).toBeNull();
  });
  it('achat en TND : prix d’achat TND de la fiche ; aucun prix → state none', () => {
    expect(purchasePrice({ ...base, purchasePriceMinor: 150_000, salePriceMinor: 400_000 }, 'TND', 'TND')).toMatchObject({ state: 'ok', minor: 150_000 });
    expect(purchasePrice({ ...base, purchasePriceMinor: 0 }, undefined, 'TND')).toMatchObject({ state: 'none', minor: null });
  });
  it('achat en TND d’un article acheté en EUR : contrevaleur réelle si connue, sinon taux réel à demander ; jamais le taux estimatif', () => {
    expect(purchasePrice({ ...base, purchaseCurrency: 'EUR', purchasePriceForeignMinor: 10_000, purchasePriceMinor: 340_000 }, 'TND', 'TND')).toMatchObject({ state: 'ok', minor: 340_000 });
    expect(purchasePrice({ ...base, purchaseCurrency: 'EUR', purchasePriceForeignMinor: 10_000, purchasePriceMinor: null }, 'TND', 'TND')).toMatchObject({ state: 'rate', minor: null });
  });
  it('document en EUR : prix EUR de la fiche ; jamais un montant TND recopié', () => {
    expect(purchasePrice({ ...base, purchaseCurrency: 'EUR', purchasePriceForeignMinor: 10_000 }, 'EUR', 'TND')).toMatchObject({ state: 'ok', minor: 10_000, currency: 'EUR' });
    const tnd = purchasePrice({ ...base, purchasePriceMinor: 150_000 }, 'EUR', 'TND'); expect(tnd).toMatchObject({ state: 'currency', minor: null }); expect(purchasePriceNotice(tnd)).toContain('saisissez le prix en EUR');
    expect(purchasePrice({ ...base }, 'EUR', 'TND').state).toBe('none');
  });
  it('avertissements de vente : prix minimum et remise maximale, non bloquants', () => {
    const p = { minSalePriceMinor: 350_000, maxDiscountPct: 10, salePriceMinor: 400_000 };
    expect(saleWarnings(p, 400_000, 0)).toEqual([]);
    expect(saleWarnings(p, 400_000, 25)).toHaveLength(2);
    expect(saleWarnings({}, 1, 50)).toEqual([]);
  });
});
