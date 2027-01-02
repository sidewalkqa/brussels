import { i18n } from '../shared/i18n.js';

export const ONE_DECIMAL = { minimumFractionDigits: 1, maximumFractionDigits: 1 };
export const TWO_DECIMALS = { minimumFractionDigits: 2, maximumFractionDigits: 2 };

export const formatNumber = (value, options) => value != null ? i18n.number(value, options) : '—';
export const formatKm = value => formatNumber(value, { maximumFractionDigits: 1 });
export const formatPercent = value => value != null ? i18n.percent(value, ONE_DECIMAL) : '—';
export const formatShare = (part, total) => `${formatNumber(part)} (${formatPercent(total > 0 ? part / total * 100 : 0)})`;
export const formatChange = value => i18n.number(value, { maximumFractionDigits: 1, signDisplay: 'exceptZero' });
export const formatPoints = value => i18n.number(value, { ...ONE_DECIMAL, signDisplay: 'exceptZero' });

const midnight = iso => `${iso}T00:00:00Z`;
export const formatDay = iso => i18n.date(midnight(iso), { dateStyle: 'medium', timeZone: 'UTC' });
export const formatMonth = iso => i18n.date(midnight(iso), { month: 'long', year: 'numeric', timeZone: 'UTC' });
export const formatSnapshot = ({ date, type }) => type === 'daily'
  ? `${i18n.date(midnight(date), { day: 'numeric', month: 'short', year: '2-digit', timeZone: 'UTC' })} *`
  : i18n.date(midnight(date), { month: 'short', year: '2-digit', timeZone: 'UTC' });
