export interface HorizonChartDay {
  fullDate: string;
  balance: number;
}

export function horizonChartStart(year: number, month: number, today: Date): Date {
  return new Date(year, month, year === today.getFullYear() && month === today.getMonth() ? today.getDate() : 1);
}

export function selectHorizonDays<T extends HorizonChartDay>(results: Record<string, T[]>, start: Date, count: number): T[] {
  const end = new Date(start);
  end.setDate(end.getDate() + count);
  return Object.values(results).flat()
    .filter(day => {
      const time = new Date(day.fullDate).getTime();
      return time >= start.getTime() && time < end.getTime();
    })
    .sort((a, b) => new Date(a.fullDate).getTime() - new Date(b.fullDate).getTime());
}
