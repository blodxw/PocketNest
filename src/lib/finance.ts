import { CATEGORIES, type Transaction } from '../types';
import { convertCurrency, formatMoney, type Rates } from './currency';

export const money = (amount: number, currency = 'USD', locale = 'en-US') => formatMoney(amount, currency, locale);

export const dateLabel = (value: string, locale = 'en-US') =>
  new Date(`${value}T12:00:00`).toLocaleDateString(locale, { month: 'short', day: 'numeric' });

export const categoryMeta = (name: string) =>
  CATEGORIES.find((category) => category.name === name) ?? CATEGORIES[CATEGORIES.length - 1];

export const getMonthKey = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;

export const currentMonthTransactions = (transactions: Transaction[], date = new Date()) => {
  const key = getMonthKey(date);
  return transactions.filter((item) => item.transaction_date.slice(0, 7) === key);
};

export const transactionAmountIn = (item: Transaction, currency: string, rates: Rates | null) => {
  // `amount` is locked in the family currency that was active when the expense was entered.
  // If the family later changes its base currency, translate that saved base amount rather
  // than repricing the original purchase as though it happened today.
  if (item.base_currency === currency) return Number(item.amount || 0);
  const savedBase = item.base_currency ?? item.original_currency ?? currency;
  return convertCurrency(Number(item.amount || 0), savedBase, currency, rates) ?? Number(item.amount || 0);
};

export const sumAmounts = (transactions: Transaction[], currency = 'USD', rates: Rates | null = null) =>
  transactions.reduce((sum, item) => sum + transactionAmountIn(item, currency, rates), 0);

export const categoryTotals = (transactions: Transaction[], currency = 'USD', rates: Rates | null = null) =>
  CATEGORIES.map((category) => ({
    ...category,
    total: transactions
      .filter((item) => item.category === category.name)
      .reduce((sum, item) => sum + transactionAmountIn(item, currency, rates), 0),
  })).filter((item) => item.total > 0);

export const toLocalISO = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
