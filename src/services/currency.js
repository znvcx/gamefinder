// Conversion et formatage des prix (USD, EUR, CHF) via Frankfurter (données BCE, sans clé).
// Mis en cache 24 h (réglable) ; en cas de panne, garde le dernier taux connu, sinon taux de secours.
import { config } from '../config.js';
import { getSetting } from './settings.js';
import { cached } from '../lib/cached.js';
import { jsonParse } from '../lib/util.js';

export const CURRENCIES = ['EUR', 'CHF', 'USD'];
const FALLBACK_RATES = { USD: 1, EUR: 0.92, CHF: 0.88 };
let lastKnown = null;

export const isCurrency = (v) => CURRENCIES.includes(String(v || '').toUpperCase());

/** Devise par défaut d'après la langue du compte (ex. fr-CH → CHF, fr-FR → EUR, en-US → USD). */
export function currencyForLanguage(lang) {
  const l = String(lang || '').toLowerCase();
  if (l.endsWith('-ch')) return 'CHF';
  if (l.startsWith('fr') || l.startsWith('es') || l.startsWith('de') || l.startsWith('it') || l.startsWith('pt')) return 'EUR';
  return 'USD';
}

/** Devise choisie par la personne, sinon celle de l'instance, sinon celle de la langue. */
export function userCurrency(user) {
  const prefs = typeof user?.prefs === 'string' ? jsonParse(user.prefs, {}) : user?.prefs || {};
  if (isCurrency(prefs?.currency)) return String(prefs.currency).toUpperCase();
  const inst = getSetting('prices.currency');
  if (isCurrency(inst)) return String(inst).toUpperCase();
  return currencyForLanguage(user?.language);
}

const fxCacheTtl = () => Math.max(300, Math.min(604_800, Number(getSetting('prices.fxCacheTtl')) || 86_400));

/** Taux de change depuis USD ({ USD: 1, EUR: x, CHF: y, fallback?: true }). */
export async function getRates() {
  const base = (config.fxBase || 'https://api.frankfurter.app').replace(/\/+$/, '');
  try {
    const data = await cached('fx:usd:eur,chf', fxCacheTtl(), async () => {
      const res = await fetch(`${base}/latest?from=USD&to=EUR,CHF`, {
        headers: { accept: 'application/json', 'user-agent': config.userAgent },
        signal: AbortSignal.timeout(8_000),
        redirect: 'error',
      });
      if (!res.ok) {
        res.body?.cancel?.().catch(() => {});
        throw new Error(`FX ${res.status}`);
      }
      const json = await res.json();
      const eur = Number(json?.rates?.EUR);
      const chf = Number(json?.rates?.CHF);
      if (!Number.isFinite(eur) || eur <= 0 || !Number.isFinite(chf) || chf <= 0) {
        throw new Error('Taux invalides');
      }
      return { USD: 1, EUR: eur, CHF: chf, updatedAt: json.date || new Date().toISOString().slice(0, 10) };
    });
    if (data && Number.isFinite(data.EUR) && Number.isFinite(data.CHF)) {
      lastKnown = data;
      return data;
    }
  } catch {
    // Panne réseau ou service indisponible : on retombe sur le dernier taux connu, sinon le taux de secours.
  }
  return lastKnown ? { ...lastKnown, stale: true } : { ...FALLBACK_RATES, fallback: true };
}

/** Convertit un montant d'une devise vers une autre. */
export function convert(amount, from = 'USD', to = 'USD', rates = FALLBACK_RATES) {
  const n = Number(amount);
  if (!Number.isFinite(n)) return null;
  const f = String(from || 'USD').toUpperCase();
  const t = String(to || 'USD').toUpperCase();
  if (f === t) return Math.round(n * 100) / 100;
  const rFrom = f === 'USD' ? 1 : Number(rates?.[f]) || FALLBACK_RATES[f];
  const rTo = t === 'USD' ? 1 : Number(rates?.[t]) || FALLBACK_RATES[t];
  if (!rFrom || !rTo) return Math.round(n * 100) / 100;
  return Math.round(((n / rFrom) * rTo) * 100) / 100;
}

/** Formate un montant dans la devise demandée (« 9,20 € », « 8,80 CHF », « 10,00 $ »). */
export function money(amount, currency = 'EUR', { approx = false } = {}) {
  const n = Number(amount);
  if (!Number.isFinite(n)) return '';
  if (n === 0) return 'Gratuit';
  const c = isCurrency(currency) ? String(currency).toUpperCase() : 'USD';
  const num = n.toFixed(2).replace('.', ',');
  const suffix = c === 'EUR' ? '€' : c === 'CHF' ? 'CHF' : '$';
  return `${approx ? '≈\u00a0' : ''}${num}\u00a0${suffix}`;
}

/** Convertit un objet prix retourné par pricesFor / topDeals vers la devise cible. */
export function convertPriceObj(p, targetCurrency, rates) {
  if (!p || !Number.isFinite(Number(p.price))) return p;
  const src = isCurrency(p.currency) ? String(p.currency).toUpperCase() : 'USD';
  const dst = isCurrency(targetCurrency) ? String(targetCurrency).toUpperCase() : src;
  const converted = src !== dst;
  const conv = (v) => (v === null || v === undefined ? v : convert(v, src, dst, rates));
  return {
    ...p,
    price: conv(p.price),
    retail: p.retail !== undefined ? conv(p.retail) : p.retail,
    low: p.low !== undefined && p.low !== null ? conv(p.low) : p.low,
    currency: dst,
    sourceCurrency: src,
    converted,
    deals: Array.isArray(p.deals)
      ? p.deals.map((d) => ({ ...d, price: conv(d.price), retail: d.retail !== undefined ? conv(d.retail) : d.retail, currency: dst, converted }))
      : p.deals,
  };
}
