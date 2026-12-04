/** Dates « métier » : le jour courant est celui du fuseau de l'entreprise (même règle que le serveur). */
export const BUSINESS_TIMEZONE = 'Africa/Tunis';
/** AAAA-MM-JJ dans le fuseau métier. */
export const businessToday = (now = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: BUSINESS_TIMEZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
/** Période proposée par défaut dans les listes : du 1er janvier de l'année en cours à aujourd'hui. */
export const defaultPeriod = (now = new Date()) => { const to = businessToday(now); return { from: `${to.slice(0, 4)}-01-01`, to }; };
