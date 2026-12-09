export const CATEGORIES = [
  { name: 'Groceries', icon: '🥑', color: '#83a887' },
  { name: 'Home', icon: '🏡', color: '#d6a16e' },
  { name: 'Getting around', icon: '🚲', color: '#82a9bd' },
  { name: 'Kids', icon: '🧸', color: '#c79bb4' },
  { name: 'Fun & outings', icon: '🎨', color: '#e59a79' },
  { name: 'Health', icon: '🌼', color: '#b8a2ce' },
  { name: 'Learning', icon: '📚', color: '#d5b85f' },
  { name: 'Other', icon: '✨', color: '#a5aaa4' },
] as const;

export type CategoryName = (typeof CATEGORIES)[number]['name'];

export interface Transaction {
  id: string;
  user_id?: string;
  family_id?: string;
  description: string;
  /** Amount saved in the family's base currency at the time of entry. */
  amount: number;
  original_amount?: number;
  original_currency?: string;
  exchange_rate?: number;
  base_currency?: string;
  category: CategoryName;
  transaction_date: string;
  paid_by: string;
  created_at?: string;
}

export interface Budget {
  id?: string;
  user_id?: string;
  family_id?: string;
  monthly_limit: number;
  month: number;
  year: number;
}

export interface Family {
  id: string;
  name: string;
  created_by?: string;
  base_currency?: string;
  locale?: string;
}

export interface FamilyMember {
  id?: string;
  user_id?: string;
  full_name: string;
  email?: string;
  role: 'owner' | 'admin' | 'member';
  avatar_color?: string;
}

export interface FamilyInvite {
  id: string;
  email: string;
  token: string;
  role: 'admin' | 'member';
  created_at?: string;
}

export interface SavingsGoal {
  id: string;
  family_id?: string;
  title: string;
  emoji: string;
  target_amount: number;
  saved_amount: number;
  target_date?: string;
  created_at?: string;
}

export type Page = 'home' | 'transactions' | 'insights' | 'goals' | 'family' | 'settings';
export type Screen = 'landing' | 'auth' | 'app';
