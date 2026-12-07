import { addressText, DocumentCard } from '../../shared/components/documents';
import { AddressSnapshot } from '../../shared/models/api.models';
import { SalesDoc } from './sales.models';

/** Adresse de livraison figée sur le document (les documents antérieurs aux adresses multiples portent l'ancien champ du client). */
export function deliveryOf(d: SalesDoc): AddressSnapshot | null {
  if (d.deliveryAddress) return d.deliveryAddress;
  const s = d.customer.shippingAddress;
  return s && (s.street || s.city) ? { addressId: null, label: 'Adresse de livraison', street: s.street ?? '', city: s.city ?? null, postalCode: s.postalCode ?? null, country: s.country ?? null, contactName: null, contactPhone: null, contactPhoneInfo: null, mapsUrl: null, instructions: null } : null;
}

/** Cartes d'un document de vente, uniquement à partir des informations enregistrées sur ce document. */
export function salesCards(d: SalesDoc, kind: 'quotations' | 'proformas' | 'invoices' | 'delivery-notes', canOpenCustomer: boolean): DocumentCard[] {
  const credit = d.type === 'credit_note';
  const corrected = kind === 'invoices' ? d.printedCustomer : null;
  const delivery = deliveryOf(d);
  const cards: DocumentCard[] = [
    { cls: 'client-card', title: 'Client', strong: d.customer.name, code: d.customer.code || d.party?.code, lines: [d.customer.taxId && `MF : ${d.customer.taxId}`],
      link: canOpenCustomer && d.party?.available !== false ? { commands: ['/customers', d.customerId], label: 'Voir la fiche' } : null },
    { cls: 'billing', title: 'Adresse de facturation', text: addressText(corrected ? corrected.address : d.customer.address), empty: 'Non renseignée', note: corrected ? 'Coordonnées corrigées, imprimées sur la facture' : null },
    { cls: 'delivery', title: 'Adresse de livraison', strong: delivery?.label, address: delivery, empty: 'Aucune' },
  ];
  if (kind === 'quotations' || kind === 'proformas' || d.deliveryTime) cards.push({ cls: 'delay', title: 'Délai de livraison', text: d.deliveryTime, empty: 'Non précisé' });
  if (kind === 'quotations' || kind === 'proformas' || (kind === 'invoices' && !credit) || d.paymentTerms) cards.push({ cls: 'pay', title: 'Conditions de paiement', text: d.paymentTerms, empty: 'Non précisées',
    note: d.paymentTerms && d.paymentTermsCustom ? (kind === 'quotations' ? 'Conditions personnalisées' : 'Conditions personnalisées : les échéances sont celles saisies dans l’échéancier.') : null });
  return cards;
}
