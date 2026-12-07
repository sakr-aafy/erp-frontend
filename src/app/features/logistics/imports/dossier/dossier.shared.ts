export const IMPORT_STATUS: Record<string, string> = { draft: 'Brouillon', ordered: 'Commandé', shipped: 'Expédié', customs: 'En douane', arrived: 'Arrivé', closed: 'Clôturé', integrated: 'Intégré au stock', finalized: 'Coût finalisé', cancelled: 'Annulé' };
/** Un dossier s'ouvre quand l'importation est faite : plus de passage manuel « Brouillon → Commandé » ; l'état logistique est distinct de la finalisation. */
export const NEXT_STATUS: Record<string, string> = { ordered: 'shipped', shipped: 'customs', customs: 'arrived' };
export const COST_BASIS: Record<string, { label: string; chip: string; help: string }> = {
  estimated: { label: 'Coût estimatif', chip: 'off', help: 'Aucune marchandise réceptionnée : calcul sur les articles attendus au taux indicatif.' },
  provisional: { label: 'Coût provisoire', chip: 'accent', help: 'Calculé sur les marchandises reçues ; il peut encore changer jusqu’à la finalisation.' },
  final: { label: 'Coût définitif', chip: 'solid', help: 'Coût finalisé ; des frais tardifs se traitent par une régularisation.' },
};
export const FEE_TYPES: { value: string; label: string }[] = [
  { value: 'freight', label: 'Fret international' }, { value: 'insurance', label: 'Assurance' }, { value: 'port', label: 'Frais portuaires' }, { value: 'handling', label: 'Manutention' }, { value: 'transit', label: 'Transit' },
  { value: 'customs_duty', label: 'Droits de douane' }, { value: 'customs_fees', label: 'Frais de douane' }, { value: 'tax', label: 'Autres taxes' }, { value: 'vat', label: 'TVA' }, { value: 'forwarder', label: 'Transitaire' }, { value: 'local_transport', label: 'Transport local' }, { value: 'storage', label: 'Magasinage' }, { value: 'other', label: 'Autres frais attribuables' },
];
export const METHODS: { value: string; label: string }[] = [
  { value: 'value', label: 'Au prorata de la valeur' }, { value: 'quantity', label: 'Au prorata des quantités' }, { value: 'weight_net', label: 'Au prorata du poids net' }, { value: 'weight_gross', label: 'Au prorata du poids brut' }, { value: 'volume', label: 'Au prorata du volume' }, { value: 'customs_value', label: 'Au prorata de la valeur douanière' }, { value: 'manual', label: 'Répartition manuelle' }, { value: 'direct', label: 'Affectation directe (article ou machine)' },
];
export const TREATMENTS: { value: string; label: string }[] = [{ value: 'capitalized', label: 'Incorporé au coût de revient' }, { value: 'recoverable', label: 'Récupérable (hors coût)' }, { value: 'excluded', label: 'Non admissible (hors coût)' }];
export const TREATMENT_REQUIRED = ['vat', 'tax'];
export const DOCUMENT_KINDS: Record<string, string> = { invoice: 'Facture commerciale', supplier_proforma: 'Facture proforma fournisseur', packing_list: 'Liste de colisage', bill_of_lading: 'Document de transport', insurance: 'Assurance', certificate: 'Certificat d’origine', customs_declaration: 'Déclaration douanière', customs_receipt: 'Quittance', forwarder_invoice: 'Facture du transitaire', local_transport_invoice: 'Facture de transport local', swift: 'Justificatif SWIFT', payment_proof: 'Justificatif de paiement', receipt_note: 'Bon de réception', other: 'Autre justificatif' };
export const LINK_TYPES: Record<string, string> = { order: 'Commande', invoice: 'Facture d’achat', receipt: 'Réception', payment: 'Paiement' };
export const DOC_PATHS: Record<string, string> = { order: '/purchase-orders', invoice: '/purchase-invoices', receipt: '/goods-receipts' };
export const ACTIONS: Record<string, string> = { create: 'Dossier créé', update: 'Dossier modifié', 'update-info': 'Informations mises à jour', 'update-shipment': 'Poids et volumes mis à jour', 'status-ordered': 'Passé à « Commandé »', 'status-shipped': 'Passé à « Expédié »', 'status-customs': 'Passé « En douane »', 'status-arrived': 'Passé à « Arrivé »', 'status-cancelled': 'Dossier annulé',
  'attach-document': 'Document rattaché', 'detach-document': 'Document retiré', 'add-charge': 'Frais ajouté', 'update-charge': 'Frais modifié', 'remove-charge': 'Frais supprimé', finalize: 'Coût de revient finalisé', adjust: 'Coût de revient régularisé', upgrade: 'Converti au nouveau suivi', 'add-document': 'Document ajouté au suivi', 'upload-document': 'Fichier joint', 'save-customs': 'Calcul de dédouanement enregistré', 'confirm-customs': 'Montants douaniers confirmés', 'remove-document': 'Document supprimé' };

export const CUSTOMS_STATUS: Record<string, { label: string; chip: string }> = { incomplete: { label: 'À compléter', chip: 'off' }, computed: { label: 'Calculé', chip: 'info' }, to_check: { label: 'À vérifier', chip: 'warn' }, confirmed: { label: 'Confirmé', chip: 'ok' } };

export const DOSSIER_STYLES = `h3{margin:0 0 12px;font-size:16px}.sec{margin-bottom:16px}.small{font-size:12px}
  .kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:12px;margin-bottom:16px}.k{display:flex;flex-direction:column;gap:6px}.k strong{font-size:20px;font-variant-numeric:tabular-nums}.k.main{border-color:var(--brand);box-shadow:0 0 0 1px var(--brand) inset}
  .head{display:flex;gap:12px;align-items:center;flex-wrap:wrap;margin-bottom:12px}.head h3{margin:0}.head .spacer{flex:1}.link{border:0;background:none;padding:0;font:inherit;font-weight:600;color:var(--brand);cursor:pointer}
  table.t{min-width:640px}table.t td.r{white-space:nowrap}td small{display:block;color:var(--muted)}@media (max-width:600px){.kpis{grid-template-columns:1fr 1fr;gap:8px}.k strong{font-size:16px}}`;
