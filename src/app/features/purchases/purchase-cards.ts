import { DocumentCard, PartyRef } from '../../shared/components/documents';
import { AddressSnapshot } from '../../shared/models/api.models';

/** Champs figés d'un document d'achat utilisés par les cartes. */
export interface PurchaseCardSource {
  supplierId: string; supplier?: { name?: string | null; taxId?: string | null } | null; party?: PartyRef;
  supplierAddress?: AddressSnapshot | null; receivingAddress?: { code?: string | null; name: string; address?: string | null } | null;
  currency?: string | null; exchangeRate?: number | null; paymentTerms?: string | null;
}
export interface PurchaseCardContext {
  canOpenSupplier: boolean; foreign: boolean; baseCurrency: string;
  /** Commande : date de livraison prévue déjà formatée ('' si absente) ; absente pour les autres documents. */
  delivery?: string; terms?: boolean;
  /** Libellé du taux enregistré et contre-valeur déjà calculée par le serveur (jamais recalculée avec un autre taux). */
  rateLabel?: string; counterValue?: string | null;
}

/** Cartes d'un document d'achat, uniquement à partir des informations enregistrées sur ce document. */
export function purchaseCards(d: PurchaseCardSource, x: PurchaseCardContext): DocumentCard[] {
  const a = d.supplierAddress; const r = d.receivingAddress;
  const cards: DocumentCard[] = [
    { cls: 'supplier-card', title: 'Fournisseur', strong: d.supplier?.name, code: d.party?.code, lines: [d.supplier?.taxId && `${x.foreign ? 'Identifiant fiscal' : 'MF'} : ${d.supplier.taxId}`], empty: 'Non renseigné',
      link: x.canOpenSupplier && d.party?.available !== false ? { commands: ['/suppliers', d.supplierId], label: 'Voir la fiche' } : null },
    { cls: 'supplier-address', title: 'Adresse du fournisseur', strong: a?.label, address: a, empty: 'Non précisée' },
    { cls: 'receiving-address', title: 'Adresse de réception (notre entreprise)', strong: r?.name, code: r?.code, lines: r ? [r.address || 'Adresse non renseignée'] : [], empty: 'Non précisée' },
  ];
  if (x.delivery !== undefined) cards.push({ cls: 'delay', title: 'Délai de livraison', text: x.delivery ? `Livraison prévue le ${x.delivery}` : null, empty: 'Non précisé' });
  if (x.terms) cards.push({ cls: 'pay', title: 'Conditions de paiement', text: d.paymentTerms, empty: 'Non précisées' });
  if (x.foreign) cards.push({ cls: 'fx', title: 'Devise et taux de change', strong: d.currency,
    lines: [d.exchangeRate ? `${x.rateLabel ?? 'Taux'} : 1 ${d.currency} = ${d.exchangeRate.toLocaleString('fr-FR', { maximumFractionDigits: 6 })} ${x.baseCurrency}` : 'Taux non enregistré', x.counterValue] });
  return cards;
}
