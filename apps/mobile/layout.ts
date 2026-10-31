const DAY = 86400000;

export function activityMonth(value: number, today: number) {
  const date = new Date(value);
  const start = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1);
  const end = Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1);
  const days = Array.from({ length: (end - start) / DAY }, (_, index) =>
    new Date(start + index * DAY).toISOString().slice(0, 10),
  );
  const leading = new Date(start).getUTCDay();
  const cells: (string | null)[] = [
    ...Array<null>(leading).fill(null),
    ...days,
    ...Array<null>((7 - ((leading + days.length) % 7)) % 7).fill(null),
  ];
  return { start, end, days, cells, to: Math.min(end, today + DAY) };
}

export function moveActivityMonth(value: number, delta: number) {
  const date = new Date(value);
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + delta, 1);
}

export function focusedScrollOffset(
  offset: number,
  inputTop: number,
  inputHeight: number,
  viewportTop: number,
  viewportHeight: number,
  keyboardTop: number,
) {
  const top = viewportTop + 16;
  const bottom = Math.min(viewportTop + viewportHeight, keyboardTop) - 24;
  if (inputTop < top) return Math.max(0, offset + inputTop - top);
  return Math.max(0, offset + Math.max(0, inputTop + inputHeight - bottom));
}
