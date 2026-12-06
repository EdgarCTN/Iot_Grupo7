/* global Chart */
import { fmtDate } from './store.js';

const css = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
const statusColor = (s) => css(s === 'Alerta temprana' ? '--bad' : s === 'En ascenso' ? '--warn' : '--ok');

function tick(v, span) {
  const d = new Date(v);
  return span > 36 * 3600e3
    ? d.toLocaleString('es-PE', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false })
    : d.toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit', hour12: false });
}

function baseOptions() {
  const muted = css('--muted');
  return {
    responsive: true, maintainAspectRatio: false, animation: false, parsing: false, normalized: true,
    interaction: { mode: 'nearest', axis: 'x', intersect: false },
    plugins: {
      legend: { labels: { color: muted, usePointStyle: true, boxWidth: 8 } },
      tooltip: { callbacks: { title: (items) => fmtDate(items[0].parsed.x, true) } },
    },
    scales: {
      x: {
        type: 'linear', bounds: 'data', grid: { color: css('--border') },
        ticks: { color: muted, maxTicksLimit: 7, maxRotation: 0, callback: (v, i, t) => tick(v, t.at(-1).value - t[0].value) },
      },
    },
  };
}

const yScale = (title, extra = {}) => ({ grid: { color: css('--border') }, ticks: { color: css('--muted') }, title: { display: true, text: title, color: css('--muted') }, ...extra });

function retheme(chart, colors) {
  const muted = css('--muted');
  const o = chart.options;
  o.plugins.legend.labels.color = muted;
  for (const s of Object.values(o.scales)) {
    s.ticks.color = muted;
    if (s.title) s.title.color = muted;
    if (s.grid?.drawOnChartArea !== false) s.grid.color = css('--border');
  }
  colors.forEach(([ds, v]) => { chart.data.datasets[ds].borderColor = css(v); });
  chart.update('none');
}

const trim = (arr, minX) => { while (arr.length && arr[0].x < minX) arr.shift(); };

export function makeCo2Chart(canvas) {
  const opts = baseOptions();
  opts.scales.y = yScale('ppm', { suggestedMin: 400 });
  const co2 = [];
  const chart = new Chart(canvas, {
    type: 'line',
    data: {
      datasets: [
        {
          label: 'CO₂ (ppm)', data: co2, borderWidth: 2, pointRadius: 0, tension: 0.25, borderColor: css('--accent'),
          segment: {
            borderColor: (c) => statusColor(co2[c.p1DataIndex]?.s),
            borderDash: (c) => co2[c.p1DataIndex]?.gap ? [4, 5] : undefined,
          },
        },
        { label: 'Umbral', data: [], borderWidth: 1.5, borderDash: [6, 4], pointRadius: 0, borderColor: css('--bad') },
      ],
    },
    options: opts,
  });
  const setThreshold = (thr) => {
    chart.data.datasets[1].data = co2.length ? [{ x: co2[0].x, y: thr }, { x: co2.at(-1).x, y: thr }] : [];
    chart.options.scales.y.suggestedMax = thr * 1.15;
  };
  return {
    setData(points, thr) { co2.length = 0; co2.push(...points); setThreshold(thr); chart.update('none'); },
    push(p, thr, minX) { co2.push(p); trim(co2, minX); setThreshold(thr); chart.update('none'); },
    setThreshold(thr) { setThreshold(thr); chart.update('none'); },
    applyTheme: () => retheme(chart, [[0, '--accent'], [1, '--bad']]),
    destroy: () => chart.destroy(),
  };
}

export function makeEnvChart(canvas) {
  const opts = baseOptions();
  opts.scales.y = yScale('°C', { position: 'left' });
  opts.scales.y1 = yScale('% HR', { position: 'right', grid: { drawOnChartArea: false } });
  const chart = new Chart(canvas, {
    type: 'line',
    data: {
      datasets: [
        { label: 'Temperatura (°C)', data: [], yAxisID: 'y', borderWidth: 2, pointRadius: 0, tension: 0.25, borderColor: css('--c-temp') },
        { label: 'Humedad (%)', data: [], yAxisID: 'y1', borderWidth: 2, pointRadius: 0, tension: 0.25, borderColor: css('--c-hum') },
      ],
    },
    options: opts,
  });
  const [t, h] = chart.data.datasets.map((d) => d.data);
  return {
    setData(points) {
      t.length = 0; h.length = 0;
      for (const p of points) { t.push({ x: p.x, y: p.t }); h.push({ x: p.x, y: p.h }); }
      chart.update('none');
    },
    push(p, minX) { t.push({ x: p.x, y: p.t }); h.push({ x: p.x, y: p.h }); trim(t, minX); trim(h, minX); chart.update('none'); },
    applyTheme: () => retheme(chart, [[0, '--c-temp'], [1, '--c-hum']]),
    destroy: () => chart.destroy(),
  };
}
