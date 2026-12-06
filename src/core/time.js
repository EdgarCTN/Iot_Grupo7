const timestamp = /^(\d{4})-(\d\d)-(\d\d)T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,3})?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/;

export function measurementTime(text, received) {
  if (text === undefined) return { t: received, clock: 'receipt' };
  const fields = timestamp.exec(text);
  if (!fields) return null;
  const [, year, month, day] = fields.map(Number);
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  const t = Date.parse(text);
  if (date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day || !Number.isFinite(t)) return null;
  return { t, clock: 'measurement' };
}

export function temporalDisposition({ t, received, last, cadenceMs, simulated }) {
  if (!simulated && t > received + 60_000) return 'future';
  if (last != null && t <= last) return 'late';
  if (!simulated && received - t > cadenceMs * 2) return 'stale';
  return 'live';
}

export function advanceWindow(previous, point, cadenceMs, reset = false) {
  const last = previous.at(-1);
  const gap = !!last && point.t - last.t > cadenceMs * 1.5;
  return {
    points: gap || reset ? [point] : [...previous, point].slice(-50),
    quality: gap || reset ? 'gap' : last && point.t - last.t !== cadenceMs ? 'irregular' : 'regular',
  };
}
