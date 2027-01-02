import { html } from '../shared/html.js';
import { i18n } from '../shared/i18n.js';

Chart.defaults.color = '#6b7077';
Chart.defaults.borderColor = '#d4d6d9';
Chart.defaults.font.family = 'system-ui, sans-serif';
Chart.defaults.font.size = 11;
Chart.defaults.plugins.legend.labels.usePointStyle = true;
Chart.defaults.plugins.legend.labels.pointStyleWidth = 8;
Chart.defaults.plugins.legend.labels.padding = 12;

export const COLORS = {
  green: '#2d8a4e', red: '#c0392b', orange: '#c27d2a',
  yellow: '#eab308', blue: '#2563eb', purple: '#6c3bbd', cyan: '#0e7490',
  gray: '#999', grayLine: '#9ca3af', untagged: '#bbb', absent: '#ddd',
};

export const PED_TYPES = ['footway', 'pedestrian', 'path', 'living_street', 'steps', 'elevator', 'track', 'bridleway', 'platform', 'corridor'];

export const CROSSING_STATUSES = [
  { value: 'complete', labelKey: 'layer.crossingStatus.complete', color: COLORS.green },
  { value: 'legacy',   labelKey: 'layer.crossingStatus.legacy',   color: COLORS.purple },
  { value: 'partial',  labelKey: 'layer.crossingStatus.partial',  color: COLORS.orange },
  { value: 'missing',  labelKey: 'layer.crossingStatus.missing',  color: COLORS.absent },
];

const drawn = new Map();

export function removeChart(id) {
  drawn.get(id)?.destroy();
  drawn.delete(id);
}

export function drawChart(id, config) {
  const canvas = document.getElementById(id);
  if (!canvas) return;
  removeChart(id);
  drawn.set(id, new Chart(canvas, config));
}

const tooltip = (label, value) => i18n.t('common.chart.tooltip', { label, value });

export function chartOptions({ legend, format, tooltipCallbacks, ...options }) {
  const callbacks = {
    ...(format && { label: item => tooltip(item.dataset.label ?? item.label, format(item.parsed.y ?? item.raw)) }),
    ...tooltipCallbacks,
  };
  return {
    responsive: true,
    maintainAspectRatio: false,
    plugins: {
      legend: legend ? { position: legend } : { display: false },
      ...(Object.keys(callbacks).length > 0 && { tooltip: { callbacks } }),
    },
    ...options,
  };
}

export const categoryAxis = options => ({ grid: { display: false }, ...options });

export const valueAxis = (title, options) => ({
  grid: { color: '#eee' },
  title: title ? { display: true, text: title, font: { size: 10 } } : undefined,
  ...options,
});

export function drawDoughnut(id, slices, format) {
  drawChart(id, {
    type: 'doughnut',
    data: {
      labels: slices.map(({ label }) => label),
      datasets: [{
        data: slices.map(({ value }) => value || 0),
        backgroundColor: slices.map(({ color }) => color),
        borderWidth: 0,
      }],
    },
    options: chartOptions({ legend: 'right', format }),
  });
}

export const chartCard = ({ id, title, subtitle, withNote }) => html`
  <div class="chart-card">
    <h3 id="${id}-title">${title}</h3>
    ${subtitle && html`<div class="subtitle">${subtitle}</div>`}
    <div class="chart-wrap" id="${id}-wrap"><canvas id="${id}"></canvas></div>
    ${withNote && html`<p class="chart-note" id="${id}-note" hidden></p>`}
  </div>`;

export const chartPicker = ({ id, label, views }) => html`
  <div class="chart-card">
    <label class="chart-picker">${label} <select id="${id}-view">${views.map(({ value, titleKey }) => html`<option value="${value}">${i18n.t(titleKey)}</option>`)}</select></label>
    <div class="subtitle" id="${id}-subtitle"></div>
    <div class="chart-wrap" id="${id}-wrap"><canvas id="${id}"></canvas></div>
    <p class="chart-note" id="${id}-note" hidden></p>
  </div>`;

export const detailsSection = (title, body) => html`
  <details class="section">
    <summary class="section-title">${title}</summary>
    ${body}
  </details>`;

export function replaceChartWithNote(id, text) {
  removeChart(id);
  document.getElementById(`${id}-wrap`).hidden = true;
  const note = document.getElementById(`${id}-note`);
  note.hidden = false;
  note.textContent = text;
}

export function restoreChart(id) {
  document.getElementById(`${id}-wrap`).hidden = false;
  document.getElementById(`${id}-note`).hidden = true;
}
