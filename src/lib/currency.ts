export const CURRENCIES = [
  { code: 'BYN', name: 'Belarusian ruble', local: 'Белорусский рубль', symbol: 'Br', flag: '🇧🇾' },
  { code: 'RUB', name: 'Russian ruble', local: 'Российский рубль', symbol: '₽', flag: '🇷🇺' },
  { code: 'USD', name: 'US dollar', local: 'Доллар США', symbol: '$', flag: '🇺🇸' },
  { code: 'EUR', name: 'Euro', local: 'Евро', symbol: '€', flag: '🇪🇺' },
  { code: 'PLN', name: 'Polish zloty', local: 'Польский злотый', symbol: 'zł', flag: '🇵🇱' },
  { code: 'KZT', name: 'Kazakhstani tenge', local: 'Казахстанский тенге', symbol: '₸', flag: '🇰🇿' },
  { code: 'GBP', name: 'British pound', local: 'Британский фунт', symbol: '£', flag: '🇬🇧' },
  { code: 'JPY', name: 'Japanese yen', local: 'Японская иена', symbol: '¥', flag: '🇯🇵' },
] as const;
export type CurrencyCode = typeof CURRENCIES[number]['code'];

export type Rates = Record<string, number>;

export async function loadUsdRates(): Promise<Rates> {
  const cacheKey = 'pocketnest-usd-rates-v1';
  try {
    const cached = localStorage.getItem(cacheKey);
    if (cached) {
      const parsed = JSON.parse(cached) as { savedAt: number; rates: Rates };
      if (Date.now() - parsed.savedAt < 6 * 60 * 60 * 1000) return parsed.rates;
    }
  } catch { /* ignore malformed cache */ }
  const response = await fetch('https://open.er-api.com/v6/latest/USD');
  if (!response.ok) throw new Error('Exchange rate service is unavailable.');
  const data = await response.json() as { result?: string; rates?: Rates };
  if (data.result !== 'success' || !data.rates) throw new Error('Exchange rate data is unavailable.');
  localStorage.setItem(cacheKey, JSON.stringify({ savedAt: Date.now(), rates: data.rates }));
  return data.rates;
}

export function convertCurrency(amount: number, from: string, to: string, usdRates: Rates | null): number | null {
  if (from === to) return amount;
  if (!usdRates || !usdRates[from] || !usdRates[to]) return null;
  return amount / usdRates[from] * usdRates[to];
}

export function formatMoney(amount: number, currency: string, locale: string): string {
  try {
    return new Intl.NumberFormat(locale, { style: 'currency', currency, maximumFractionDigits: currency === 'JPY' ? 0 : 2 }).format(amount);
  } catch {
    return `${amount.toFixed(2)} ${currency}`;
  }
}
