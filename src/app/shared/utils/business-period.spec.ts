import { businessToday, defaultPeriod } from './business-period';

describe('période métier par défaut', () => {
  it('va du 1er janvier de l’année en cours à aujourd’hui, dans le fuseau de l’entreprise', () => {
    expect(defaultPeriod(new Date('2026-12-04T10:00:00Z'))).toEqual({ from: '2026-01-01', to: '2026-12-04' });
    // 23 h 30 UTC le 31 décembre : il est déjà le 1er janvier à Tunis
    expect(defaultPeriod(new Date('2026-12-31T23:30:00Z'))).toEqual({ from: '2027-01-01', to: '2027-01-01' });
    expect(businessToday(new Date('2027-03-15T00:00:00Z'))).toBe('2027-03-15');
  });
});
