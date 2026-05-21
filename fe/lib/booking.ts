export const bookingSlots = [
  ['06:00', '07:30'],
  ['07:30', '09:00'],
  ['09:00', '10:30'],
  ['15:00', '16:30'],
  ['16:30', '18:00'],
  ['18:00', '19:30'],
  ['19:30', '21:00'],
  ['21:00', '22:30'],
] as const;

export function todayISO() {
  return new Date().toISOString().slice(0, 10);
}

export function slotKey(slot: readonly string[]) {
  return `${slot[0]}-${slot[1]}`;
}

export function parseSlotKey(key: string) {
  const [start, end] = key.split('-');
  return [start, end] as const;
}

export function formatMoney(value: string | number) {
  return Number(value).toLocaleString('vi-VN');
}

export function calculateSlotPrice(baseSlotPrice: string | number, startTime: string) {
  const [hour, minute] = startTime.split(':').map(Number);
  const startMinutes = hour * 60 + minute;
  const fixedPricesByStartMinute = new Map<number, number>([
    [16 * 60 + 30, 350000],
    [18 * 60, 400000],
    [19 * 60 + 30, 450000],
    [21 * 60, 300000],
  ]);

  return fixedPricesByStartMinute.get(startMinutes) ?? Number(baseSlotPrice);
}
