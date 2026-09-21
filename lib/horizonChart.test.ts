import { horizonChartStart, selectHorizonDays } from './horizonChart';

describe('Horizonte chart period', () => {
  const today = new Date(2026, 11, 21);
  it('starts today in the current month and on day one in other months', () => {
    expect(horizonChartStart(2026, 11, today)).toEqual(today);
    expect(horizonChartStart(2027, 0, today)).toEqual(new Date(2027, 0, 1));
    expect(horizonChartStart(2026, 10, today)).toEqual(new Date(2026, 10, 1));
  });
  it.each([30, 60, 90])('selects exactly %i consecutive days across the year boundary', count => {
    const results: Record<string, { fullDate: string; balance: number }[]> = {};
    for (let offset = -10; offset < 100; offset++) {
      const date = new Date(2026, 11, 21 + offset);
      const key = `${date.getFullYear()}-${date.getMonth()}`;
      (results[key] ??= []).push({ fullDate: date.toISOString(), balance: offset - 20 });
    }
    const days = selectHorizonDays(results, today, count);
    expect(days).toHaveLength(count);
    expect(days[0].balance).toBe(-20);
    expect(days[count - 1].balance).toBe(count - 21);
  });
  it('handles empty data', () => {
    expect(selectHorizonDays({}, today, 30)).toEqual([]);
  });
});
