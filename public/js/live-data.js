export function mergeLive(device, rangeMinutes, ...sources) {
  const readings = new Map();
  for (const source of sources) {
    for (const row of source) {
      if (row.device_id === device && (row.disposition ?? 'live') === 'live') {
        readings.set(Date.parse(row.ts), row);
      }
    }
  }
  const ordered = [...readings].sort(([a], [b]) => a - b);
  const from = ordered.at(-1)?.[0] - rangeMinutes * 60000;
  return ordered.filter(([t]) => t >= from).slice(-5000).map(([, row]) => row);
}
