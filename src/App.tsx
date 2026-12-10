import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import {
  ArrowUpRight, Baby, Check, ChevronDown, Copy, CreditCard, Coins, Heart, Home, Leaf, Lightbulb, LogOut, Menu,
  Pencil, Plus, Search, Settings, ShieldCheck, Sparkles, Trash2, TrendingUp, User, UserPlus,
  Users, Wallet, X, Mail, Lock, Play, Globe2, Sun, CalendarDays, Target, MoreHorizontal,
} from 'lucide-react';
import { Bar, Doughnut, Line } from 'react-chartjs-2';
import {
  ArcElement, BarElement, CategoryScale, Chart as ChartJS, Filler, Legend,
  LinearScale, LineElement, PointElement, Tooltip,
} from 'chart.js';
import { isSupabaseConfigured, supabase } from './lib/supabase';
import { categoryMeta, categoryTotals, dateLabel, getMonthKey, money, sumAmounts, toLocalISO, transactionAmountIn } from './lib/finance';
import { CURRENCIES, convertCurrency, loadUsdRates, type CurrencyCode, type Rates } from './lib/currency';
import { DAILY_TIPS, LOCALES, categoryLabel, t, type Locale } from './i18n';
import { CATEGORIES, type CategoryName, type Family, type FamilyInvite, type FamilyMember, type Page, type SavingsGoal, type Screen, type Transaction } from './types';

ChartJS.register(ArcElement, BarElement, CategoryScale, LinearScale, PointElement, LineElement, Tooltip, Legend, Filler);

const LINKFLOW_VIDEO = 'https://d8j0ntlcm91z4.cloudfront.net/user_38xzZboKViGWJOttwIXH07lWA1P/hf_20260511_131941_d136af49-e243-493a-be14-6ff3f24e09e6.mp4';
const STORAGE = {
  transactions: 'pocketnest-transactions', budget: 'pocketnest-budget', settings: 'pocketnest-settings',
  goals: 'pocketnest-goals', family: 'pocketnest-family', members: 'pocketnest-members', invites: 'pocketnest-invites',
};
const todayISO = () => toLocalISO(new Date());
const monthStart = () => `${todayISO().slice(0, 7)}-01`;
const defaultRange = () => ({ from: monthStart(), to: todayISO(), preset: 'thisMonth' });
type DateRange = { from: string; to: string; preset: string };
type SettingsData = { locale: Locale; currency: CurrencyCode; familyName: string; fullName: string };
type AuthMode = 'signup' | 'signin' | 'reset' | 'newPassword';
type GoalDraft = { title: string; emoji: string; target_amount: string; saved_amount: string; target_date: string };

const DEFAULT_SETTINGS: SettingsData = { locale: 'en', currency: 'USD', familyName: 'Our happy home', fullName: 'Family member' };
const INITIAL_MEMBERS: FamilyMember[] = [
  { user_id: 'local-1', full_name: 'Family member', role: 'owner', avatar_color: '#e8c9ae' },
  { user_id: 'local-2', full_name: 'Partner', role: 'member', avatar_color: '#c7d8c0' },
  { user_id: 'local-3', full_name: 'Little one', role: 'member', avatar_color: '#d9c5e6' },
];
const readStorage = <T,>(key: string, fallback: T): T => {
  try { const raw = localStorage.getItem(key); return raw ? JSON.parse(raw) as T : fallback; } catch { return fallback; }
};
const makeDemoTransactions = (): Transaction[] => {
  const now = new Date();
  const date = (day: number, offset = 0) => { const d = new Date(now.getFullYear(), now.getMonth() + offset, day); return toLocalISO(d); };
  const rows: [string, number, CategoryName, number, string][] = [
    ['Weekly market shop', 86, 'Groceries', 2, 'Mum'], ['School art supplies', 34, 'Kids', 4, 'Dad'],
    ['Family movie night', 48, 'Fun & outings', 6, 'Mum'], ['Electricity bill', 112, 'Home', 8, 'Dad'],
    ['Bus and train cards', 52, 'Getting around', 10, 'Mum'], ['New storybooks', 29, 'Learning', 12, 'Dad'],
    ['Pharmacy essentials', 24, 'Health', 13, 'Mum'], ['Fresh fruit and bread', 43, 'Groceries', 15, 'Dad'],
    ['Sunday lunch out', 64, 'Fun & outings', 18, 'Mum'], ['Garden bits and pieces', 31, 'Home', 20, 'Dad'],
    ['Swimming lesson', 40, 'Kids', 22, 'Mum'], ['Weekly market shop', 78, 'Groceries', 24, 'Dad'],
    ['Family day trip', 95, 'Fun & outings', 3, 'Mum'], ['Monthly home supplies', 72, 'Home', 11, 'Dad'],
    ['Groceries', 225, 'Groceries', 18, 'Mum'], ['Kids’ museum tickets', 56, 'Kids', 5, 'Dad'],
    ['Home internet', 59, 'Home', 16, 'Mum'],
  ];
  return rows.map(([description, amount, category, day, paid_by], i) => ({
    id: `sample-${i + 1}`, description, amount, original_amount: amount, original_currency: 'USD', base_currency: 'USD',
    category, transaction_date: date(Number(day), i < 12 ? 0 : i < 15 ? -1 : -2), paid_by,
  }));
};
const initialGoalYear = new Date().getMonth() >= 7 ? new Date().getFullYear() + 1 : new Date().getFullYear();
const initialGoals: SavingsGoal[] = [
  { id: 'goal-1', title: 'Family summer trip', emoji: '🏕️', target_amount: 2500, saved_amount: 980, target_date: `${initialGoalYear}-08-01` },
  { id: 'goal-2', title: 'A little rainy-day fund', emoji: '🌦️', target_amount: 4000, saved_amount: 1520, target_date: `${initialGoalYear}-12-31` },
];
const initials = (name: string) => name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase()).join('') || 'F';
const localeTag = (locale: Locale) => ({ en: 'en-US', ru: 'ru-RU', es: 'es-ES', de: 'de-DE' })[locale];

function App() {
  const initialSettings = readStorage(STORAGE.settings, DEFAULT_SETTINGS);
  const [screen, setScreen] = useState<Screen>('landing');
  const [page, setPage] = useState<Page>('home');
  const [session, setSession] = useState<any>(null);
  const [preview, setPreview] = useState(false);
  const [authMode, setAuthMode] = useState<AuthMode>('signup');
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState('');
  const [authMessage, setAuthMessage] = useState('');
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(false);
  const [locale, setLocale] = useState<Locale>(initialSettings.locale);
  const [currency, setCurrency] = useState<CurrencyCode>(initialSettings.currency);
  const [familyName, setFamilyName] = useState(initialSettings.familyName);
  const [fullName, setFullName] = useState(initialSettings.fullName);
  const [family, setFamily] = useState<Family>({ id: 'local-family', name: initialSettings.familyName });
  const [members, setMembers] = useState<FamilyMember[]>(() => readStorage(STORAGE.members, INITIAL_MEMBERS));
  const [invites, setInvites] = useState<FamilyInvite[]>(() => readStorage(STORAGE.invites, []));
  const [transactions, setTransactions] = useState<Transaction[]>(() => readStorage(STORAGE.transactions, makeDemoTransactions()));
  const [budgetAmount, setBudgetAmount] = useState<number>(() => Number(localStorage.getItem(STORAGE.budget)) || 1800);
  const [goals, setGoals] = useState<SavingsGoal[]>(() => readStorage(STORAGE.goals, initialGoals));
  const [rates, setRates] = useState<Rates | null>(null);
  const [ratesError, setRatesError] = useState('');
  const [range, setRange] = useState<DateRange>(defaultRange);
  const [rangeOpen, setRangeOpen] = useState(false);
  const [familyMenuOpen, setFamilyMenuOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [showExpenseForm, setShowExpenseForm] = useState(false);
  const [editingTransaction, setEditingTransaction] = useState<Transaction | null>(null);
  const [showGoalForm, setShowGoalForm] = useState(false);
  const [contributionGoal, setContributionGoal] = useState<SavingsGoal | null>(null);
  const [contributionDraft, setContributionDraft] = useState('');
  const [showInviteForm, setShowInviteForm] = useState(false);
  const [, setInfoModal] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('All categories');
  const [budgetDraft, setBudgetDraft] = useState('1800');
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteLink, setInviteLink] = useState('');
  const [goalDraft, setGoalDraft] = useState<GoalDraft>({ title: '', emoji: '🌴', target_amount: '', saved_amount: '0', target_date: '' });
  const [familyNameDraft, setFamilyNameDraft] = useState(initialSettings.familyName);
  const [profileNameDraft, setProfileNameDraft] = useState(initialSettings.fullName);
  const [dailyTipSaved, setDailyTipSaved] = useState(() => localStorage.getItem('pocketnest-tip-saved') === todayISO());

  const demoMode = !isSupabaseConfigured || preview;
  const userEmail = session?.user?.email ?? '';
  const tr = (key: string) => t(locale, key);
  const dailyTips = DAILY_TIPS[locale];
  const dayNumber = Math.floor(new Date().setHours(0, 0, 0, 0) / 86400000);
  const dailyTip = dailyTips[((dayNumber % dailyTips.length) + dailyTips.length) % dailyTips.length];

  useEffect(() => {
    if (!supabase) return;
    supabase.auth.getSession().then(({ data }) => {
      if (data.session) { setSession(data.session); setScreen('app'); }
    });
    const { data: authListener } = supabase.auth.onAuthStateChange((event, nextSession) => {
      setSession(nextSession);
      if (event === 'PASSWORD_RECOVERY') {
        setAuthMode('newPassword');
        setAuthError('');
        setAuthMessage('');
        setScreen('auth');
      } else if (nextSession) setScreen('app');
      else if (!preview) setScreen('landing');
    });
    return () => authListener.subscription.unsubscribe();
  }, [preview]);

  useEffect(() => {
    const stored = { locale, currency, familyName, fullName };
    localStorage.setItem(STORAGE.settings, JSON.stringify(stored));
  }, [locale, currency, familyName, fullName]);
  useEffect(() => { if (demoMode) localStorage.setItem(STORAGE.transactions, JSON.stringify(transactions)); }, [demoMode, transactions]);
  useEffect(() => { if (demoMode) localStorage.setItem(STORAGE.budget, String(budgetAmount)); }, [demoMode, budgetAmount]);
  useEffect(() => { if (demoMode) localStorage.setItem(STORAGE.goals, JSON.stringify(goals)); }, [demoMode, goals]);
  useEffect(() => { if (demoMode) localStorage.setItem(STORAGE.family, JSON.stringify(family)); }, [demoMode, family]);
  useEffect(() => { if (demoMode) localStorage.setItem(STORAGE.members, JSON.stringify(members)); }, [demoMode, members]);
  useEffect(() => { if (demoMode) localStorage.setItem(STORAGE.invites, JSON.stringify(invites)); }, [demoMode, invites]);
  useEffect(() => {
    if (!notice) return;
    const timeout = window.setTimeout(() => setNotice(''), 5000);
    return () => window.clearTimeout(timeout);
  }, [notice]);
  useEffect(() => {
    let cancelled = false;
    loadUsdRates().then((value) => { if (!cancelled) { setRates(value); setRatesError(''); } })
      .catch((error: Error) => { if (!cancelled) setRatesError(error.message); });
    return () => { cancelled = true; };
  }, []);

  const ensureFamily = useCallback(async (activeSession: any) => {
    if (!supabase || !activeSession?.user?.id) return;
    const uid = activeSession.user.id;
    const membership = await supabase.from('family_members').select('family_id, role').eq('user_id', uid).order('created_at', { ascending: true }).limit(1).maybeSingle();
    let familyId = membership.data?.family_id as string | undefined;
    if (!familyId) {
      const create = await supabase.from('families').insert({ name: `${activeSession.user.user_metadata?.full_name || 'Our'}'s family`, created_by: uid }).select().single();
      if (create.error) throw create.error;
      familyId = create.data.id;
      const addOwner = await supabase.from('family_members').insert({ family_id: familyId, user_id: uid, role: 'owner' });
      if (addOwner.error) throw addOwner.error;
    }
    const familyResult = await supabase.from('families').select('*').eq('id', familyId).single();
    if (familyResult.error) throw familyResult.error;
    setFamily(familyResult.data as Family);
    setFamilyName(familyResult.data.name);
    setFamilyNameDraft(familyResult.data.name);
    const oldTx = await supabase.from('transactions').update({ family_id: familyId }).eq('user_id', uid).is('family_id', null);
    if (oldTx.error) console.warn('Could not migrate older expense records:', oldTx.error.message);
    // Keep each existing personal budget unless this family does not yet have
    // a shared budget for that month; this avoids collisions when relatives join.
    const oldBudgets = await supabase.from('budgets').select('id, month, year').eq('user_id', uid).is('family_id', null);
    if (oldBudgets.error) console.warn('Could not read older budget records:', oldBudgets.error.message);
    for (const oldBudget of oldBudgets.data ?? []) {
      const existingFamilyBudget = await supabase.from('budgets').select('id').eq('family_id', familyId).eq('month', oldBudget.month).eq('year', oldBudget.year).maybeSingle();
      if (!existingFamilyBudget.data) {
        const adopted = await supabase.from('budgets').update({ family_id: familyId }).eq('id', oldBudget.id);
        if (adopted.error) console.warn('Could not adopt an older family budget:', adopted.error.message);
      }
    }
  }, []);

  const loadWorkspace = useCallback(async () => {
    if (demoMode) {
      setTransactions(readStorage(STORAGE.transactions, makeDemoTransactions()));
      setBudgetAmount(Number(localStorage.getItem(STORAGE.budget)) || 1800);
      setGoals(readStorage(STORAGE.goals, initialGoals));
      setFamily(readStorage(STORAGE.family, { id: 'local-family', name: DEFAULT_SETTINGS.familyName }));
      setMembers(readStorage(STORAGE.members, INITIAL_MEMBERS));
      setInvites(readStorage(STORAGE.invites, []));
      setBudgetDraft(String(Number(localStorage.getItem(STORAGE.budget)) || 1800));
      setLoading(false);
      return;
    }
    if (!supabase || !session?.user?.id) return;
    setLoading(true);
    try {
      const inviteToken = new URLSearchParams(window.location.search).get('invite');
      let invitedFamilyId: string | null = null;
      if (inviteToken) {
        const accepted = await supabase.rpc('accept_family_invite', { p_token: inviteToken });
        if (accepted.error) throw new Error(`Invitation could not be accepted: ${accepted.error.message}`);
        if (!accepted.data) throw new Error('The invitation did not return a family space. Ask the family owner to create a new link.');
        invitedFamilyId = accepted.data as string;
        setNotice('You joined the family space!');
        window.history.replaceState({}, '', window.location.pathname);
      } else {
        await ensureFamily(session);
      }
      const membership = invitedFamilyId ? { data: { family_id: invitedFamilyId } } : await supabase.from('family_members').select('family_id').eq('user_id', session.user.id).limit(1).single();
      const activeFamilyId = membership.data?.family_id;
      if (!activeFamilyId) throw new Error('No family space is available for this account.');
      const familyData = await supabase.from('families').select('id, name, base_currency, locale').eq('id', activeFamilyId).single();
      if (familyData.error) throw familyData.error;
      setFamily(familyData.data as Family); setFamilyName(familyData.data.name); setFamilyNameDraft(familyData.data.name);
      if (familyData.data.base_currency && CURRENCIES.some((c) => c.code === familyData.data.base_currency)) setCurrency(familyData.data.base_currency as CurrencyCode);
      if (familyData.data.locale && LOCALES.some((l) => l.value === familyData.data.locale)) setLocale(familyData.data.locale as Locale);
      const now = new Date();
      const [txResult, budgetResult, goalResult, memberResult, inviteResult, profileResult] = await Promise.all([
        supabase.from('transactions').select('*').eq('family_id', activeFamilyId).order('transaction_date', { ascending: false }).limit(500),
        supabase.from('budgets').select('*').eq('family_id', activeFamilyId).eq('month', now.getMonth() + 1).eq('year', now.getFullYear()).maybeSingle(),
        supabase.from('savings_goals').select('*').eq('family_id', activeFamilyId).order('created_at', { ascending: false }),
        supabase.from('family_members').select('user_id, role').eq('family_id', activeFamilyId),
        supabase.from('family_invites').select('*').eq('family_id', activeFamilyId).eq('status', 'pending').order('created_at', { ascending: false }),
        supabase.from('profiles').select('full_name').eq('id', session.user.id).maybeSingle(),
      ]);
      if (txResult.error) throw txResult.error;
      setTransactions((txResult.data ?? []) as Transaction[]);
      if (budgetResult.error) throw budgetResult.error;
      const budget = Number(budgetResult.data?.monthly_limit ?? 1800);
      setBudgetAmount(budget); setBudgetDraft(String(budget));
      if (goalResult.error) throw goalResult.error;
      setGoals((goalResult.data ?? []) as SavingsGoal[]);
      if (!memberResult.error && memberResult.data) {
        const memberIds = memberResult.data.map((item: any) => item.user_id);
        const profiles = memberIds.length ? await supabase.from('profiles').select('id, full_name, email').in('id', memberIds) : { data: [] as any[] };
        const profileById = new Map<string, { full_name?: string; email?: string }>();
        for (const profile of profiles.data ?? []) profileById.set(profile.id, profile as { full_name?: string; email?: string });
        setMembers(memberResult.data.map((item: any) => {
          const profile = profileById.get(item.user_id);
          return { user_id: item.user_id, role: item.role, full_name: profile?.full_name || t(locale, 'member'), email: profile?.email || '' };
        }) as FamilyMember[]);
      }
      if (!inviteResult.error && inviteResult.data) setInvites(inviteResult.data.map((item: any) => ({ id: item.id, email: item.invited_email, token: item.invite_token, role: item.role })) as FamilyInvite[]);
      if (!profileResult.error && profileResult.data?.full_name) { setFullName(profileResult.data.full_name); setProfileNameDraft(profileResult.data.full_name); }
    } catch (error) {
      setNotice(`Could not load family workspace: ${(error as Error).message}`);
    } finally { setLoading(false); }
  }, [demoMode, ensureFamily, session]);

  useEffect(() => { if (screen === 'app') void loadWorkspace(); }, [screen, loadWorkspace]);

  const openAuth = (mode: AuthMode) => { setAuthMode(mode); setAuthError(''); setAuthMessage(''); setScreen('auth'); };
  const enterPreview = () => { setPreview(true); setScreen('app'); setPage('home'); };
  const submitAuth = async (data: { name: string; email: string; password: string }) => {
    if (!supabase) { setAuthError(tr('secureNotice')); return; }
    setAuthBusy(true); setAuthError(''); setAuthMessage('');
    try {
      if (authMode === 'signup') {
        const result = await supabase.auth.signUp({ email: data.email, password: data.password, options: { data: { full_name: data.name }, emailRedirectTo: window.location.href } });
        if (result.error) throw result.error;
        if (result.data.session) { setFullName(data.name); setProfileNameDraft(data.name); setAuthMessage('Your family space is ready.'); setScreen('app'); }
        else setAuthMessage(tr('confirmEmail'));
      } else if (authMode === 'signin') {
        const result = await supabase.auth.signInWithPassword({ email: data.email, password: data.password });
        if (result.error) throw result.error;
        setScreen('app');
      } else if (authMode === 'newPassword') {
        const result = await supabase.auth.updateUser({ password: data.password });
        if (result.error) throw result.error;
        setAuthMessage('Your password has been updated.');
        setScreen('app');
      }
    } catch (error) { setAuthError((error as Error).message); }
    finally { setAuthBusy(false); }
  };
  const resetPassword = async (email: string) => {
    if (!supabase) { setAuthError(tr('secureNotice')); return; }
    setAuthBusy(true); setAuthError(''); setAuthMessage('');
    const result = await supabase.auth.resetPasswordForEmail(email, { redirectTo: window.location.origin });
    if (result.error) setAuthError(result.error.message); else setAuthMessage('Password reset link sent. Check your inbox.');
    setAuthBusy(false);
  };
  const signOut = async () => {
    if (preview) { setPreview(false); setScreen('landing'); setNotice(''); return; }
    await supabase?.auth.signOut(); setSession(null); setScreen('landing'); setPage('home');
  };
  const copyInviteLink = async (token: string) => {
    const link = `${window.location.origin}/?invite=${token}`;
    try { await navigator.clipboard.writeText(link); setNotice(tr('copied')); }
    catch { setNotice(link); }
  };

  const ensureRates = async () => {
    if (rates) return rates;
    const loaded = await loadUsdRates(); setRates(loaded); setRatesError(''); return loaded;
  };
  const displayedTransactions = useMemo(() => transactions.filter((item) => item.transaction_date >= range.from && item.transaction_date <= range.to), [transactions, range]);
  const currentMonthTransactions = useMemo(() => transactions.filter((item) => item.transaction_date.slice(0, 7) === getMonthKey(new Date())), [transactions]);
  const periodSpent = useMemo(() => sumAmounts(displayedTransactions, currency, rates), [displayedTransactions, currency, rates]);
  const monthlySpent = useMemo(() => sumAmounts(currentMonthTransactions, currency, rates), [currentMonthTransactions, currency, rates]);
  const remaining = budgetAmount - monthlySpent;
  const budgetUsed = budgetAmount > 0 ? Math.min((monthlySpent / budgetAmount) * 100, 100) : 0;
  const categoryBreakdown = useMemo(() => categoryTotals(displayedTransactions, currency, rates), [displayedTransactions, currency, rates]);
  const filteredTransactions = useMemo(() => displayedTransactions.filter((item) => {
    const matchesSearch = `${item.description} ${item.paid_by}`.toLowerCase().includes(searchTerm.toLowerCase());
    const matchesCategory = categoryFilter === 'All categories' || item.category === categoryFilter;
    return matchesSearch && matchesCategory;
  }), [displayedTransactions, searchTerm, categoryFilter]);

  const saveTransaction = async (draft: Omit<Transaction, 'id'>, id?: string) => {
    if (demoMode) {
      setTransactions((prev) => id ? prev.map((item) => item.id === id ? { ...item, ...draft } : item) : [{ ...draft, id: crypto.randomUUID() }, ...prev]);
      setNotice(t(locale, id ? 'expenseUpdated' : 'expenseAdded')); setShowExpenseForm(false); setEditingTransaction(null); return true;
    }
    if (!supabase || !session?.user?.id || !family.id) return false;
    const payload = { ...draft, user_id: session.user.id, family_id: family.id };
    const result = id
      ? await supabase.from('transactions').update(payload).eq('id', id).select().single()
      : await supabase.from('transactions').insert(payload).select().single();
    if (result.error) { setNotice(`Could not save expense: ${result.error.message}`); return false; }
    setTransactions((prev) => id ? prev.map((item) => item.id === id ? result.data as Transaction : item) : [result.data as Transaction, ...prev]);
    setNotice(t(locale, id ? 'expenseUpdated' : 'expenseAdded')); setShowExpenseForm(false); setEditingTransaction(null); return true;
  };
  const deleteTransaction = async (id: string) => {
    if (!window.confirm(tr('confirmDeleteExpense'))) return;
    if (!demoMode && supabase) { const { error } = await supabase.from('transactions').delete().eq('id', id); if (error) { setNotice(error.message); return; } }
    setTransactions((prev) => prev.filter((item) => item.id !== id)); setNotice(tr('expenseRemoved'));
  };
  const saveBudget = async (event: FormEvent) => {
    event.preventDefault(); const amount = Number(budgetDraft);
    if (!Number.isFinite(amount) || amount <= 0) { setNotice(t(locale, 'positiveAmount')); return; }
    const now = new Date();
    
  const changeCurrency = async (nextCurrency: CurrencyCode) => {
    if (nextCurrency === currency) return;

    try {
      const currentRates = rates ?? await ensureRates();

      const convertedBudget = convertCurrency(
        budgetAmount,
        currency,
        nextCurrency,
        currentRates
      );

      if (convertedBudget === null) {
        throw new Error('The exchange-rate service does not support this currency right now.');
      }

      const convertedGoals = goals.map((goal) => ({
        ...goal,
        target_amount:
          convertCurrency(goal.target_amount, currency, nextCurrency, currentRates) ?? goal.target_amount,
        saved_amount:
          convertCurrency(goal.saved_amount, currency, nextCurrency, currentRates) ?? goal.saved_amount,
      }));

      // Only sync when a real Supabase family UUID exists.
      if (
        !demoMode &&
        supabase &&
        session?.user?.id &&
        family.id &&
        family.id !== 'local-family'
      ) {
        const now = new Date();

        const budgetUpdate = await supabase.from('budgets').upsert(
          {
            user_id: session.user.id,
            family_id: family.id,
            monthly_limit: convertedBudget,
            month: now.getMonth() + 1,
            year: now.getFullYear(),
          },
          { onConflict: 'family_id,month,year' }
        );

        if (budgetUpdate.error) throw budgetUpdate.error;

        for (const goal of convertedGoals) {
          const result = await supabase
            .from('savings_goals')
            .update({
              target_amount: goal.target_amount,
              saved_amount: goal.saved_amount,
            })
            .eq('id', goal.id);

          if (result.error) throw result.error;
        }

        const familyUpdate = await supabase
          .from('families')
          .update({ base_currency: nextCurrency })
          .eq('id', family.id);

        if (familyUpdate.error) throw familyUpdate.error;
      }

      setBudgetAmount(convertedBudget);
      setBudgetDraft(convertedBudget.toFixed(2));
      setGoals(convertedGoals);
      setCurrency(nextCurrency);
      setFamily((prev) => ({ ...prev, base_currency: nextCurrency }));
      setNotice(`${tr('currencyUpdated')} ${nextCurrency}.`);
    } catch (error) {
      setNotice(`Currency could not be changed: ${(error as Error).message}`);
    }
  };

      if (convertedBudget === null) throw new Error('The exchange-rate service does not support this currency right now.');
      const convertedGoals = goals.map((goal) => ({ ...goal, target_amount: convertCurrency(goal.target_amount, currency, nextCurrency, currentRates) ?? goal.target_amount, saved_amount: convertCurrency(goal.saved_amount, currency, nextCurrency, currentRates) ?? goal.saved_amount }));
      if (!demoMode && supabase && family.id) {
        const now = new Date();
        const budgetUpdate = await supabase.from('budgets').upsert({ user_id: session.user.id, family_id: family.id, monthly_limit: convertedBudget, month: now.getMonth() + 1, year: now.getFullYear() }, { onConflict: 'family_id,month,year' });
        if (budgetUpdate.error) throw budgetUpdate.error;
        for (const goal of convertedGoals) { const result = await supabase.from('savings_goals').update({ target_amount: goal.target_amount, saved_amount: goal.saved_amount }).eq('id', goal.id); if (result.error) throw result.error; }
        const familyUpdate = await supabase.from('families').update({ base_currency: nextCurrency }).eq('id', family.id);
        if (familyUpdate.error) throw familyUpdate.error;
      }
      setBudgetAmount(convertedBudget); setBudgetDraft(convertedBudget.toFixed(2)); setGoals(convertedGoals); setCurrency(nextCurrency);
      setFamily((prev) => ({ ...prev, base_currency: nextCurrency }));
      setNotice(`${tr('currencyUpdated')} ${nextCurrency}.`);
    } catch (error) { setNotice(`Currency could not be changed: ${(error as Error).message}`); }
  };
  const saveFamily = async () => {
    const name = familyNameDraft.trim(); if (!name) { setNotice(tr('familyNameRequired')); return; }
    if (!demoMode && supabase && family.id) {
      const { error } = await supabase.from('families').update({ name }).eq('id', family.id);
      if (error) { setNotice(error.message); return; }
    }
    setFamily({ ...family, name }); setFamilyName(name); setNotice(tr('familyNameUpdated'));
  };
  const saveProfile = async () => {
    const name = profileNameDraft.trim(); if (!name) { setNotice(tr('profileNameRequired')); return; }
    if (!demoMode && supabase && session?.user?.id) {
      const { error } = await supabase.from('profiles').upsert({ id: session.user.id, full_name: name, email: userEmail });
      if (error) { setNotice(error.message); return; }
      await supabase.auth.updateUser({ data: { full_name: name } });
    }
    setFullName(name); setMembers((prev) => prev.map((member, i) => i === 0 ? { ...member, full_name: name } : member)); setNotice(tr('profileUpdated'));
  };
  const createInvite = async (event: FormEvent) => {
    event.preventDefault(); const email = inviteEmail.trim().toLowerCase();
    if (!email || !email.includes('@')) { setNotice(tr('invalidEmail')); return; }
    const token = crypto.randomUUID();
    let inviteId = crypto.randomUUID();
    if (!demoMode && supabase && family.id && session?.user?.id) {
      const { data, error } = await supabase.from('family_invites').insert({ family_id: family.id, invited_email: email, role: 'member', invited_by: session.user.id, invite_token: token }).select().single();
      if (error) { setNotice(`Could not create invitation: ${error.message}`); return; }
      inviteId = data.id;
    }
    const link = `${window.location.origin}/?invite=${token}`;
    const newInvite: FamilyInvite = { id: inviteId, email, token, role: 'member' };
    setInvites((prev) => [newInvite, ...prev]); setInviteLink(link); setInviteEmail('');
    try { await navigator.clipboard.writeText(link); setNotice(`${tr('copied')}. Share it with ${email}.`); }
    catch { setNotice(`Invitation created for ${email}. Copy the link shown below.`); }
  };
  const addGoal = async (event: FormEvent) => {
    event.preventDefault();
    const target = Number(goalDraft.target_amount); const saved = Number(goalDraft.saved_amount || 0);
    if (!goalDraft.title.trim() || target <= 0 || saved < 0 || saved > target) { setNotice(tr('goalValidation')); return; }
    const row = { title: goalDraft.title.trim(), emoji: goalDraft.emoji, target_amount: target, saved_amount: saved, target_date: goalDraft.target_date || undefined, family_id: family.id };
    if (!demoMode && supabase) {
      const { data, error } = await supabase.from('savings_goals').insert(row).select().single();
      if (error) { setNotice(error.message); return; }
      setGoals((prev) => [data as SavingsGoal, ...prev]);
    } else setGoals((prev) => [{ ...row, id: crypto.randomUUID() }, ...prev]);
    setGoalDraft({ title: '', emoji: '🌴', target_amount: '', saved_amount: '0', target_date: '' }); setShowGoalForm(false); setNotice(tr('goalCreated'));
  };
  const addContribution = (goal: SavingsGoal) => {
    setContributionGoal(goal);
    setContributionDraft('');
  };
  const saveContribution = async (event: FormEvent) => {
    event.preventDefault();
    if (!contributionGoal) return;
    const amount = Number(contributionDraft);
    if (!Number.isFinite(amount) || amount <= 0) { setNotice(tr('contributionInvalid')); return; }
    const saved = Math.min(contributionGoal.target_amount, contributionGoal.saved_amount + amount);
    const appliedAmount = saved - contributionGoal.saved_amount;
    if (appliedAmount <= 0) { setNotice(tr('goalAlreadyComplete')); setContributionGoal(null); return; }
    if (!demoMode && supabase) {
      const { error } = await supabase.from('savings_goals').update({ saved_amount: saved }).eq('id', contributionGoal.id);
      if (error) { setNotice(error.message); return; }
      const contribution = await supabase.from('savings_contributions').insert({ goal_id: contributionGoal.id, family_id: family.id, user_id: session?.user?.id, amount: appliedAmount, currency });
      if (contribution.error) setNotice(`Goal updated, but contribution history could not be saved: ${contribution.error.message}`);
    }
    setGoals((prev) => prev.map((item) => item.id === contributionGoal.id ? { ...item, saved_amount: saved } : item));
    setContributionGoal(null);
    setContributionDraft('');
    setNotice(saved >= contributionGoal.target_amount ? tr('goalReached') : tr('savingsAdded'));
  };

  const applyPreset = (preset: string) => {
    const today = new Date(); let from = todayISO(); let to = todayISO();
    if (preset === 'thisMonth') from = monthStart();
    if (preset === 'last30') { const d = new Date(); d.setDate(d.getDate() - 29); from = toLocalISO(d); }
    if (preset === 'thisYear') from = `${today.getFullYear()}-01-01`;
    if (preset === 'allTime') from = transactions.length ? transactions.map((x) => x.transaction_date).sort()[0] : monthStart();
    setRange({ from, to, preset }); setRangeOpen(false);
  };



  if (screen === 'landing') return <LandingPage locale={locale} onLanguage={setLocale} onSignUp={() => openAuth('signup')} onSignIn={() => openAuth('signin')} onPreview={enterPreview} onInfo={setInfoModal} />;
  if (screen === 'auth') return <AuthScreen mode={authMode} setMode={setAuthMode} onSubmit={submitAuth} onReset={resetPassword} busy={authBusy} error={authError} message={authMessage} locale={locale} onPreview={enterPreview} />;

  return (
    <div className="app-shell forest-app">
      <video className="app-background-video" src={LINKFLOW_VIDEO} autoPlay muted loop playsInline preload="metadata" />
      <div className="app-background-wash" />
      <aside className={`sidebar ${mobileNavOpen ? 'sidebar-open' : ''}`}>
        <div className="brand-lockup" role="button" tabIndex={0} onClick={() => { setPage('home'); setMobileNavOpen(false); }} onKeyDown={(e) => { if (e.key === 'Enter') setPage('home'); }}>
          <div className="brand-mark"><Home size={20} strokeWidth={2.4} /></div>
          <div><div className="brand-name">pocketnest</div><div className="brand-tagline">{tr('appTagline')}</div></div>
          <button className="icon-button mobile-close" aria-label="Close menu" onClick={(e) => { e.stopPropagation(); setMobileNavOpen(false); }}><X size={19} /></button>
        </div>
        <div className="family-menu-wrap">
          <button className={`family-switcher ${familyMenuOpen ? 'open' : ''}`} onClick={() => { setFamilyMenuOpen((v) => !v); setProfileMenuOpen(false); }} aria-expanded={familyMenuOpen}>
            <div className="family-avatar"><Leaf size={19} /></div>
            <div className="family-switcher-text"><strong>{family.name || tr('family')}</strong><span>{tr('familySpace')}</span></div>
            <ChevronDown size={16} className="muted-icon" />
          </button>
          {familyMenuOpen && <div className="side-popover family-popover">
            <button onClick={() => { setPage('family'); setFamilyMenuOpen(false); }}><Users size={16} /> {tr('members')}</button>
            <button onClick={() => { setPage('settings'); setFamilyMenuOpen(false); }}><Settings size={16} /> {tr('settings')}</button>
            <button onClick={() => { setShowInviteForm(true); setFamilyMenuOpen(false); }}><UserPlus size={16} /> {tr('invite')}</button>
          </div>}
        </div>
        <div className="nav-label">{tr('yourSpace')}</div>
        <nav className="side-nav" aria-label="Main navigation">
          <NavButton active={page === 'home'} onClick={() => { setPage('home'); setMobileNavOpen(false); }} icon={<Home size={18} />}>{tr('overview')}</NavButton>
          <NavButton active={page === 'transactions'} onClick={() => { setPage('transactions'); setMobileNavOpen(false); }} icon={<CreditCard size={18} />}>{tr('expenses')}</NavButton>
          <NavButton active={page === 'goals'} onClick={() => { setPage('goals'); setMobileNavOpen(false); }} icon={<Target size={18} />}>{tr('goals')}</NavButton>
          <NavButton active={page === 'insights'} onClick={() => { setPage('insights'); setMobileNavOpen(false); }} icon={<Lightbulb size={18} />}>{tr('insights')}</NavButton>
          <NavButton active={page === 'family'} onClick={() => { setPage('family'); setMobileNavOpen(false); }} icon={<Users size={18} />}>{tr('members')}</NavButton>
          <NavButton active={page === 'settings'} onClick={() => { setPage('settings'); setMobileNavOpen(false); }} icon={<Settings size={18} />}>{tr('settings')}</NavButton>
        </nav>
        <div className="sidebar-spacer" />
        <DailyAdviceCard locale={locale} tip={dailyTip} saved={dailyTipSaved} onToggleSave={() => { const next = !dailyTipSaved; setDailyTipSaved(next); localStorage.setItem('pocketnest-tip-saved', next ? todayISO() : ''); }} />
        <div className="sidebar-footer-wrap">
          {profileMenuOpen && <div className="side-popover profile-popover">
            <div className="profile-popover-head"><strong>{fullName}</strong><span>{userEmail || tr('familyPreview')}</span></div>
            <button onClick={() => { setPage('settings'); setProfileMenuOpen(false); }}><User size={16} /> {tr('profile')}</button>
            <button onClick={() => { setPage('family'); setProfileMenuOpen(false); }}><Users size={16} /> {tr('family')}</button>
            <button onClick={() => void signOut()}><LogOut size={16} /> {tr('logOut')}</button>
          </div>}
          <button className="sidebar-footer" onClick={() => { setProfileMenuOpen((v) => !v); setFamilyMenuOpen(false); }} aria-expanded={profileMenuOpen}>
            <div className="profile-avatar">{initials(fullName)}</div>
            <div className="profile-copy"><strong>{fullName}</strong><span>{userEmail || tr('familySpace')}</span></div>
            <MoreHorizontal size={17} className="profile-more" />
          </button>
        </div>
      </aside>
      {mobileNavOpen && <button className="scrim" aria-label="Close navigation" onClick={() => setMobileNavOpen(false)} />}
      <main className="main-content">
        <header className="topbar">
          <button className="icon-button mobile-menu" aria-label="Open menu" onClick={() => setMobileNavOpen(true)}><Menu size={21} /></button>
          <div className="breadcrumb">{family.name} <span>/</span> <strong>{tr(page === 'home' ? 'overview' : page === 'family' ? 'members' : page)}</strong></div>
          <div className="topbar-right">
            <div className="range-wrap">
              <button className={`today-chip ${rangeOpen ? 'selected' : ''}`} onClick={() => setRangeOpen((v) => !v)} aria-expanded={rangeOpen}><CalendarDays size={15} /> {range.preset === 'thisMonth' ? tr('thisMonth') : range.preset === 'last30' ? tr('last30') : range.preset === 'thisYear' ? tr('thisYear') : range.preset === 'allTime' ? tr('allTime') : `${dateLabel(range.from, localeTag(locale))} – ${dateLabel(range.to, localeTag(locale))}`} <ChevronDown size={13} /></button>
              {rangeOpen && <DateRangePicker range={range} locale={locale} onPreset={applyPreset} onApply={(next) => { setRange({ ...next, preset: 'custom' }); setRangeOpen(false); }} onClose={() => setRangeOpen(false)} />}
            </div>
            <div className="topbar-language"><Globe2 size={14}/><select value={locale} onChange={(e) => { void changeLocale(e.target.value as Locale); }} aria-label={tr('language')}>{LOCALES.map((item) => <option value={item.value} key={item.value}>{item.flag} {item.label}</option>)}</select></div>
          </div>
        </header>
        {demoMode && <div className="preview-banner"><Sparkles size={15} /> {tr('previewNotice')} <button onClick={() => openAuth('signup')}>{tr('createAccount')} →</button></div>}
        {notice && <div className="toast" role="status"><Check size={16} /> {notice}<button onClick={() => setNotice('')} aria-label="Dismiss"><X size={15} /></button></div>}
        {loading ? <div className="loading-state"><div className="loading-bubble">🌱</div><strong>{tr('loadingData')}</strong></div> : <>
          {page === 'home' && <HomePage locale={locale} familyName={family.name} transactions={displayedTransactions} budget={budgetAmount} spent={periodSpent} budgetSpent={monthlySpent} isMonthView={range.preset === 'thisMonth'} remaining={remaining} budgetUsed={budgetUsed} breakdown={categoryBreakdown} currency={currency} rates={rates} onAdd={() => { setEditingTransaction(null); setShowExpenseForm(true); }} onNavigate={setPage} onEdit={(item) => { setEditingTransaction(item); setShowExpenseForm(true); }} />}
          {page === 'transactions' && <TransactionsPage locale={locale} currency={currency} transactions={filteredTransactions} rates={rates} searchTerm={searchTerm} setSearchTerm={setSearchTerm} categoryFilter={categoryFilter} setCategoryFilter={setCategoryFilter} onAdd={() => { setEditingTransaction(null); setShowExpenseForm(true); }} onEdit={(item) => { setEditingTransaction(item); setShowExpenseForm(true); }} onDelete={deleteTransaction} />}
          {page === 'insights' && <InsightsPage locale={locale} currency={currency} transactions={displayedTransactions} currentMonth={displayedTransactions} breakdown={categoryBreakdown} rates={rates} isMonthView={range.preset === 'thisMonth'} />}
          {page === 'goals' && <GoalsPage locale={locale} currency={currency} goals={goals} onCreate={() => setShowGoalForm(true)} onContribute={addContribution} />}
          {page === 'family' && <FamilyPage locale={locale} family={family} familyNameDraft={familyNameDraft} setFamilyNameDraft={setFamilyNameDraft} onSaveFamily={saveFamily} members={members} invites={invites} onInvite={() => setShowInviteForm(true)} onCopyInvite={(token) => void copyInviteLink(token)} />}
          {page === 'settings' && <SettingsPage locale={locale} currency={currency} setCurrency={changeCurrency} setLocale={changeLocale} budgetDraft={budgetDraft} setBudgetDraft={setBudgetDraft} onSaveBudget={saveBudget} budget={budgetAmount} profileNameDraft={profileNameDraft} setProfileNameDraft={setProfileNameDraft} onSaveProfile={saveProfile} email={userEmail} ratesError={ratesError} />}
        </>}
        <footer className="page-footer">{tr('footerCare')} <span>♥</span></footer>
      </main>
      {showExpenseForm && <ExpenseModal locale={locale} currency={currency} transaction={editingTransaction} onLoadRates={ensureRates} onClose={() => { setShowExpenseForm(false); setEditingTransaction(null); }} onSave={saveTransaction} />}
      {showGoalForm && <GoalModal locale={locale} currency={currency} draft={goalDraft} setDraft={setGoalDraft} onClose={() => setShowGoalForm(false)} onSave={addGoal} />}
      {contributionGoal && <ContributionModal locale={locale} currency={currency} goal={contributionGoal} amount={contributionDraft} setAmount={setContributionDraft} onClose={() => setContributionGoal(null)} onSave={saveContribution} />}
      {showInviteForm && <InviteModal locale={locale} email={inviteEmail} setEmail={setInviteEmail} link={inviteLink} onClose={() => setShowInviteForm(false)} onSubmit={createInvite} />}
    </div>
  );
}

function LandingPage({ locale, onLanguage, onSignUp, onSignIn, onPreview, onInfo }: { locale: Locale; onLanguage: (v: Locale) => void; onSignUp: () => void; onSignIn: () => void; onPreview: () => void; onInfo: (v: string) => void }) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [localInfo, setLocalInfo] = useState<string | null>(null);
  const tr = (key: string) => t(locale, key);
  const showInfo = (topic: string) => { onInfo(topic); setLocalInfo(topic); setMenuOpen(false); };
  const links = [{ key: 'approach', label: tr('approach') }, { key: 'how', label: tr('howItWorks') }, { key: 'goals', label: tr('familyGoals') }];
  useEffect(() => { document.body.style.overflow = menuOpen ? 'hidden' : ''; return () => { document.body.style.overflow = ''; }; }, [menuOpen]);
  return <div className="landing-page">
    <video className="landing-video" src={LINKFLOW_VIDEO} autoPlay muted loop playsInline preload="metadata" />
    <div className="landing-video-wash" />
    <header className="landing-header">
      <button className="landing-brand" onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}><span className="landing-brand-mark"><Home size={24}/><Leaf size={12}/></span><span>PocketNest</span></button>
      <nav className={`landing-nav ${menuOpen ? 'landing-nav-open' : ''}`}>
        {links.map((link) => <button key={link.key} onClick={() => showInfo(link.key)}>{link.label}</button>)}
        <button className="landing-nav-cta" onClick={() => { onSignUp(); setMenuOpen(false); }}>{tr('getStarted')}</button>
      </nav>
      <div className="landing-actions">
        <select value={locale} onChange={(e) => onLanguage(e.target.value as Locale)} aria-label={tr('language')} className="landing-language">{LOCALES.map((l) => <option value={l.value} key={l.value}>{l.flag} {l.label}</option>)}</select>
        <button className="landing-link" onClick={onSignUp}><UserPlus size={16}/>{tr('signUp')}</button>
        <button className="landing-link" onClick={onSignIn}><User size={16}/>{tr('signIn')}</button>
        <button className="landing-burger" aria-label="Toggle menu" aria-expanded={menuOpen} onClick={() => setMenuOpen((v) => !v)}>{menuOpen ? <X/> : <Menu/>}</button>
      </div>
    </header>
    {menuOpen && <button className="landing-scrim" aria-label="Close menu" onClick={() => setMenuOpen(false)} />}
    <main className="landing-hero">
      <div className="landing-hero-copy">
        <div className="landing-kicker"><Sparkles size={16}/> {tr('landingKicker')}</div>
        <h1>{locale === 'ru' ? <>Счастливый дом<br/><em>начинается вместе.</em></> : locale === 'es' ? <>Un hogar feliz<br/><em>crece en familia.</em></> : locale === 'de' ? <>Ein glückliches Zuhause<br/><em>beginnt gemeinsam.</em></> : <>A happier home<br/><em>starts together.</em></>}</h1>
        <p>{locale === 'ru' ? 'Семейный бюджет, повседневные расходы и общие мечты — в одном спокойном и дружелюбном пространстве.' : locale === 'es' ? 'El presupuesto familiar, los gastos diarios y los sueños compartidos en un espacio tranquilo y cercano.' : locale === 'de' ? 'Familienbudget, tägliche Ausgaben und gemeinsame Träume an einem ruhigen, freundlichen Ort.' : 'Bring your family budget, everyday spending, and shared dreams into one calm, friendly space.'}</p>
      </div>
    </main>
    <div className="landing-bottom-left">
      <div className="landing-bottom-kicker"><Sparkles size={17}/> {locale === 'ru' ? 'СЕМЕЙНОЕ ПРОСТРАНСТВО POCKETNEST' : locale === 'es' ? 'ESPACIO FAMILIAR POCKETNEST' : locale === 'de' ? 'POCKETNEST FAMILIENBEREICH' : 'POCKETNEST FAMILY SPACE'}</div>
      <p>{locale === 'ru' ? 'Более тёплый способ планировать вместе, понимать расходы и находить место для важного.' : locale === 'es' ? 'Una forma más cercana de planificar, entender los gastos y hacer sitio para lo importante.' : locale === 'de' ? 'Ein freundlicher Weg, gemeinsam zu planen, Ausgaben zu verstehen und Platz für Wichtiges zu schaffen.' : 'A gentler way to plan together, understand your spending and make room for what matters.'}</p>
      <div className="landing-cta-row"><button className="forest-cta" onClick={onSignUp}>{tr('getStarted')} <ArrowUpRight size={17}/></button><button className="landing-quiet-cta" onClick={() => showInfo('how')}>{tr('exploreHow')}</button></div>
      <button className="preview-entry" onClick={onPreview}>{tr('tryPreview')} <ArrowUpRight size={13}/></button>
    </div>
    <button className="landing-video-link" onClick={() => showInfo('how')}><span className="play-circle"><Play size={15}/></span><span>{tr('howSee')}</span><small>1:20</small></button>
    <div className="landing-language-foot"><Globe2 size={13}/><span>{LOCALES.find((x) => x.value === locale)?.label}</span></div>
    {localInfo && <LandingInfoModal topic={localInfo} locale={locale} onClose={() => setLocalInfo(null)} onSignUp={onSignUp}/>}
  </div>;
}


function LandingInfoModal({ topic, locale, onClose, onSignUp }: { topic: string; locale: Locale; onClose: () => void; onSignUp: () => void }) {
  const content = topic === 'goals'
    ? { title: locale === 'ru' ? 'Общие мечты становятся ближе.' : 'Make room for family dreams.', body: locale === 'ru' ? 'Создавайте цели накоплений, следите за прогрессом и вместе приближайте важные планы: поездку, образование или финансовую подушку.' : 'Create shared savings goals, track every contribution, and bring meaningful plans closer — from a family trip to education or a rainy-day fund.', points: ['Shared savings goals', 'Progress everyone can see', 'Small contributions that add up'] }
    : topic === 'approach'
      ? { title: locale === 'ru' ? 'Финансы — это семейный разговор.' : 'Money is a family conversation.', body: locale === 'ru' ? 'PocketNest помогает спокойно обсуждать расходы, планировать бюджет и замечать маленькие победы без чувства вины и давления.' : 'PocketNest helps families talk about spending, plan a budget, and notice little wins without pressure or judgement.', points: ['A calmer view of everyday spending', 'Simple shared budgets', 'A kinder way to build money habits'] }
      : { title: locale === 'ru' ? 'Всё важное — в одном пространстве.' : 'Everything important, together.', body: locale === 'ru' ? 'Добавляйте расходы, устанавливайте бюджет, приглашайте близких и следите за общими накоплениями в одном удобном пространстве.' : 'Add expenses, set a monthly budget, invite the people you trust, and follow shared savings goals in one welcoming space.', points: ['Track expenses and monthly budgets', 'Invite family members', 'Understand spending with friendly insights'] };
  return <div className="info-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}><div className="info-card" role="dialog" aria-modal="true"><button className="icon-button info-close" onClick={onClose} aria-label="Close"><X size={18}/></button><span className="info-leaf">🌿</span><div className="eyebrow">POCKETNEST · FAMILY FINANCES, GENTLY</div><h2>{content.title}</h2><p>{content.body}</p><ul>{content.points.map((point) => <li key={point}><Check size={15}/>{point}</li>)}</ul><button className="forest-cta" onClick={() => { onClose(); onSignUp(); }}>{t(locale, 'getStarted')} <ArrowUpRight size={16}/></button></div></div>;
}

function AuthScreen({ mode, setMode, onSubmit, onReset, busy, error, message, locale, onPreview }: { mode: AuthMode; setMode: (v: AuthMode) => void; onSubmit: (data: { name: string; email: string; password: string }) => Promise<void>; onReset: (email: string) => Promise<void>; busy: boolean; error: string; message: string; locale: Locale; onPreview: () => void }) {
  const [name, setName] = useState(''); const [email, setEmail] = useState(''); const [password, setPassword] = useState('');
  const tr = (key: string) => t(locale, key);
  const submit = (event: FormEvent) => { event.preventDefault(); if (mode === 'reset') void onReset(email); else void onSubmit({ name, email, password }); };
  return <div className="auth-page">
    <video className="auth-video" src={LINKFLOW_VIDEO} autoPlay muted loop playsInline preload="metadata"/><div className="auth-video-wash"/>
    <button className="auth-brand" onClick={() => window.location.reload()}><span className="landing-brand-mark"><Home size={23}/><Leaf size={12}/></span><span>PocketNest</span></button>
    <div className="auth-layout">
      <div className="auth-pitch"><span className="landing-kicker"><Sparkles size={15}/> {t(locale, 'authEyebrow')}</span><h1>{t(locale, 'authPitchTitle')}</h1><p>{t(locale, 'authPitchCopy')}</p><div className="auth-trust"><ShieldCheck size={17}/> {t(locale, 'authTrust')}</div></div>
      <div className="auth-card">
        <div className="auth-card-top"><span className="auth-sprig">🌿</span><span className="auth-eyebrow">{t(locale, mode === 'signin' ? 'authWelcomeLabel' : mode === 'reset' ? 'authRecoveryLabel' : mode === 'newPassword' ? 'authNewPasswordLabel' : 'authSignupLabel')}</span></div>
        <h2>{mode === 'signin' ? tr('welcomeBack') : mode === 'reset' ? tr('resetPassword') : mode === 'newPassword' ? tr('newPasswordHeading') : tr('signupHeading')}</h2>
        <p className="auth-card-intro">{mode === 'signin' ? tr('signinIntro') : mode === 'reset' ? tr('resetIntro') : mode === 'newPassword' ? tr('newPasswordIntro') : tr('signupIntro')}</p>
        <form className="auth-form" onSubmit={submit}>
          {mode === 'signup' && <><label htmlFor="signup-name">{tr('fullName')}</label><div className="auth-input"><User size={16}/><input id="signup-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Alex Morgan" required/></div></>}
          {mode !== 'newPassword' && <><label htmlFor="auth-email">{tr('email')}</label><div className="auth-input"><Mail size={16}/><input id="auth-email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" required/></div></>}
          {mode !== 'reset' && <><label htmlFor="auth-password">{tr('password')}</label><div className="auth-input"><Lock size={16}/><input id="auth-password" type="password" minLength={6} autoComplete={mode === 'signin' ? 'current-password' : 'new-password'} value={password} onChange={(e) => setPassword(e.target.value)} placeholder={tr('passwordHint')} required/></div></>}
          {mode === 'signin' && <button type="button" className="auth-forgot" onClick={() => setMode('reset')}>{tr('forgotPassword')}</button>}
          {error && <div className="form-error">{error}</div>}{message && <div className="form-success">{message}</div>}
          <button className="forest-cta auth-submit" disabled={busy}>{busy ? tr('authWait') : mode === 'signin' ? tr('signIn') : mode === 'reset' ? tr('resetPassword') : mode === 'newPassword' ? tr('updatePassword') : tr('createAccount')} <ArrowUpRight size={17}/></button>
        </form>
        {mode !== 'newPassword' && <div className="auth-switch">{mode === 'signin' ? tr('noAccount') : tr('alreadyAccount')} <button onClick={() => setMode(mode === 'signin' ? 'signup' : 'signin')}>{mode === 'signin' ? tr('signUp') : tr('signIn')}</button></div>}
        <div className="auth-secure"><ShieldCheck size={14}/> {tr('authSecure')}</div>
        <button className="auth-preview" onClick={onPreview}>{tr('tryPreview')} · {tr('noAccountNeeded')}</button>
      </div>
    </div>
  </div>;
}

function NavButton({ active, onClick, icon, children }: { active: boolean; onClick: () => void; icon: ReactNode; children: ReactNode }) {
  return <button className={`nav-button ${active ? 'active' : ''}`} onClick={onClick}>{icon}<span>{children}</span>{active && <span className="nav-active-dot"/>}</button>;
}

function DailyAdviceCard({ locale, tip, saved, onToggleSave }: { locale: Locale; tip: { title: string; text: string }; saved: boolean; onToggleSave: () => void }) {
  return <div className="daily-advice-card"><div className="daily-advice-top"><span><Sun size={16}/> {t(locale, 'dailyAdvice')}</span><button onClick={onToggleSave} title={saved ? t(locale, 'dailyTipSaved') : t(locale, 'dailyTipSave')} aria-label={saved ? t(locale, 'dailyTipSaved') : t(locale, 'dailyTipSave')}><Heart size={15} fill={saved ? 'currentColor' : 'none'}/></button></div><div className="daily-advice-title">{tip.title}</div><p>{tip.text}</p><div className="daily-advice-bottom"><span>✦ {t(locale, 'pocketnestNotes')}</span><span>{new Date().toLocaleDateString(localeTag(locale), { day: 'numeric', month: 'short' })}</span></div></div>;
}

function HomePage({ locale, familyName, transactions, budget, spent, budgetSpent, isMonthView, remaining, budgetUsed, breakdown, currency, rates, onAdd, onNavigate, onEdit }: {
  locale: Locale; familyName: string; transactions: Transaction[]; budget: number; spent: number; budgetSpent: number; isMonthView: boolean; remaining: number; budgetUsed: number;
  breakdown: ReturnType<typeof categoryTotals>; currency: CurrencyCode; rates: Rates | null; onAdd: () => void; onNavigate: (page: Page) => void; onEdit: (item: Transaction) => void;
}) {
  const tr = (key: string) => t(locale, key); const fmt = (v: number) => money(v, currency, localeTag(locale));
  const recent = [...transactions].sort((a, b) => b.transaction_date.localeCompare(a.transaction_date)).slice(0, 5);
  const overBudget = remaining < 0; const maxCategory = [...breakdown].sort((a, b) => b.total - a.total)[0];
  const labelMonth = new Date().toLocaleDateString(localeTag(locale), { month: 'long' });
  return <div className="page-wrap">
    <section className="welcome-row"><div><div className="eyebrow">{tr('clarity')}</div><h1>{locale === 'ru' ? <>Всё важное —<em> вместе.</em></> : locale === 'es' ? <>Las cosas buenas crecen <em>juntas.</em></> : locale === 'de' ? <>Gute Dinge wachsen <em>gemeinsam.</em></> : <>Good things grow <em>together.</em></>}</h1><p className="welcome-subtitle">{locale === 'ru' ? `Рады видеть вас дома, ${familyName}. Вот как идут семейные финансы.` : locale === 'es' ? `Así se siente vuestra economía familiar este mes, ${familyName}.` : locale === 'de' ? `So sieht es diesen Monat bei euch aus, ${familyName}.` : `Here's how ${familyName} is feeling about money this month.`}</p></div><button className="primary-button" onClick={onAdd}><Plus size={18}/>{tr('addExpense')}</button></section>
    <section className="hero-budget-card"><div className="hero-budget-text"><div className="hero-label"><span className="sun-icon">☀</span>{isMonthView ? tr('monthBudget') : tr('periodSpending')}</div><div className="hero-amount">{fmt(isMonthView ? budgetSpent : spent)} <span>{tr('spent')}</span></div><div className="hero-support">{isMonthView ? (locale === 'ru' ? `из ${fmt(budget)} запланированных на ${labelMonth}` : locale === 'es' ? `de ${fmt(budget)} previstos para ${labelMonth}` : locale === 'de' ? `von ${fmt(budget)} für ${labelMonth} geplant` : `out of ${fmt(budget)} planned for ${labelMonth}`) : tr('selectedPeriodOnly')}</div>{isMonthView && <><div className="budget-progress-track"><div className={`budget-progress-fill ${overBudget ? 'over' : ''}`} style={{ width: `${Math.max(2, budgetUsed)}%` }}/></div><div className="budget-progress-labels"><span>{Math.round(budgetUsed)}% {locale === 'ru' ? 'использовано' : locale === 'es' ? 'utilizado' : locale === 'de' ? 'genutzt' : 'used'}</span><span>{overBudget ? `${fmt(Math.abs(remaining))} ${tr('over')}` : `${fmt(remaining)} ${tr('left')}`}</span></div></>}</div><div className="hero-illustration" aria-hidden="true"><div className="sun-disc"/><div className="plant-pot"><div className="plant-leaf leaf-one"/><div className="plant-leaf leaf-two"/><div className="plant-leaf leaf-three"/><div className="pot-body"/></div><div className="hero-doodle">✳</div><div className="tiny-home">⌂</div></div><div className="hero-bottom-note"><Sparkles size={15}/>{isMonthView ? (overBudget ? tr('overBudgetNote') : tr('underBudgetNote')) : tr('selectedPeriodOnly')}</div></section>
    <section className="stats-grid"><StatCard icon={<Wallet size={19}/>} tint="sage" label={tr('leftBudget')} value={fmt(remaining)} foot={overBudget ? tr('overBudgetNote') : tr('roomForThings')}/><StatCard icon={<Coins size={19}/>} tint="peach" label={tr('familyExpenses')} value={String(transactions.length)} foot={tr('littleBits')}/><StatCard icon={<Baby size={19}/>} tint="lavender" label={tr('topCategory')} value={maxCategory ? categoryLabel(locale, maxCategory.name) : tr('notYet')} foot={maxCategory ? `${fmt(maxCategory.total)} · ${tr('thisPeriod')}` : tr('firstExpenseWaiting')}/></section>
    <section className="content-grid"><div className="panel category-panel"><div className="panel-heading"><div><div className="eyebrow">{tr('whereItGoes')}</div><h2>{tr('spendingMix')}</h2></div><button className="text-button" onClick={() => onNavigate('insights')}>{tr('seeInsights')} <ArrowUpRight size={15}/></button></div>
      {breakdown.length ? <div className="category-chart-wrap"><div className="doughnut-holder"><Doughnut data={{ labels: breakdown.map((x) => categoryLabel(locale, x.name)), datasets: [{ data: breakdown.map((x) => x.total), backgroundColor: breakdown.map((x) => x.color), borderWidth: 4, borderColor: '#fffdf8', hoverOffset: 7 }] }} options={{ responsive: true, maintainAspectRatio: false, cutout: '72%', plugins: { legend: { display: false }, tooltip: { callbacks: { label: (ctx) => ` ${fmt(Number(ctx.raw))}` } } } }}/><div className="doughnut-center"><span>{tr('thisPeriod')}</span><strong>{fmt(spent)}</strong></div></div><div className="category-legend">{breakdown.slice(0, 5).map((item) => <div className="legend-row" key={item.name}><span className="legend-dot" style={{ background: item.color }}/><span className="legend-name">{item.icon} {categoryLabel(locale, item.name)}</span><strong>{fmt(item.total)}</strong></div>)}</div></div> : <EmptyState icon="🌷" title={tr('storyStarts')} text={tr('addExpenseToChart')}/>}</div>
      <div className="panel recent-panel"><div className="panel-heading"><div><div className="eyebrow">{tr('latestThings')}</div><h2>{tr('recentExpenses')}</h2></div><button className="text-button" onClick={() => onNavigate('transactions')}>{tr('viewAll')} <ArrowUpRight size={15}/></button></div>{recent.length ? <div className="recent-list">{recent.map((item) => <TransactionRow key={item.id} item={item} locale={locale} currency={currency} onEdit={() => onEdit(item)} compact rates={rates}/>)}</div> : <EmptyState icon="🧺" title={tr('nothingYet')} text={tr('familyExpensesShow')}/>}</div></section>
    <section className="kind-note"><div className="kind-note-icon">💛</div><div><strong>{tr('moneyConversation')}</strong><p>{tr('moneyConversationBody')}</p></div></section>
  </div>;
}
function StatCard({ icon, tint, label, value, foot }: { icon: ReactNode; tint: string; label: string; value: string; foot: string }) {
  return <div className="stat-card"><div className={`stat-icon ${tint}`}>{icon}</div><div className="stat-label">{label}</div><div className="stat-value">{value}</div><div className="stat-foot">{foot}</div></div>;
}
function TransactionsPage({ locale, currency, transactions, rates, searchTerm, setSearchTerm, categoryFilter, setCategoryFilter, onAdd, onEdit, onDelete }: {
  locale: Locale; currency: CurrencyCode; transactions: Transaction[]; rates: Rates | null; searchTerm: string; setSearchTerm: (v: string) => void; categoryFilter: string; setCategoryFilter: (v: string) => void; onAdd: () => void; onEdit: (item: Transaction) => void; onDelete: (id: string) => void;
}) {
  const tr = (key: string) => t(locale, key); const fmt = (v: number) => money(v, currency, localeTag(locale)); const total = sumAmounts(transactions, currency, rates);
  return <div className="page-wrap"><section className="welcome-row"><div><div className="eyebrow">{tr('familyLedger')}</div><h1>{locale === 'ru' ? <>Каждая трата <em>важна.</em></> : locale === 'es' ? <>Cada pequeño <em>gasto cuenta.</em></> : locale === 'de' ? <>Jede Kleinigkeit <em>zählt.</em></> : <>Every little <em>thing.</em></>}</h1><p className="welcome-subtitle">{tr('homeHeader')}</p></div><button className="primary-button" onClick={onAdd}><Plus size={18}/>{tr('addExpense')}</button></section>
    <div className="list-summary"><div><span>{tr('showing')}</span><strong>{transactions.length}</strong></div><div><span>{tr('visibleTotal')}</span><strong>{fmt(total)}</strong></div><div className="list-summary-illustration">🧾</div></div>
    <section className="panel transactions-panel"><div className="filters-row"><div className="search-box"><Search size={17}/><input value={searchTerm} onChange={(e) => setSearchTerm(e.target.value)} placeholder={tr('searchExpense')} aria-label={tr('searchExpense')}/></div><select value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)} aria-label={tr('allCategories')}><option value="All categories">{tr('allCategories')}</option>{CATEGORIES.map((item) => <option key={item.name} value={item.name}>{categoryLabel(locale, item.name)}</option>)}</select></div>
      {transactions.length ? <div className="transaction-table"><div className="table-head"><span>{tr('whatWasIt')}</span><span>{tr('whoPaidLabel')}</span><span>{tr('dateLabel')}</span><span>{tr('amountLabel')}</span><span/></div>{[...transactions].sort((a, b) => b.transaction_date.localeCompare(a.transaction_date)).map((item) => <TransactionRow key={item.id} item={item} locale={locale} currency={currency} onEdit={() => onEdit(item)} onDelete={() => onDelete(item.id)} rates={rates}/>)}</div> : <EmptyState icon="🔎" title={tr('noExpenses')} text={tr('searchOrAdd')}/>}</section></div>;
}
function TransactionRow({ item, onEdit, onDelete, compact = false, locale, currency, rates }: { item: Transaction; onEdit: () => void; onDelete?: () => void; compact?: boolean; locale: Locale; currency: CurrencyCode; rates: Rates | null }) {
  const meta = categoryMeta(item.category); const originalAmount = Number(item.original_amount ?? item.amount); const converted = transactionAmountIn(item, currency, rates);
  return <div className={`transaction-row ${compact ? 'compact' : ''}`}><div className="transaction-main"><div className="category-avatar" style={{ background: `${meta.color}24` }}>{meta.icon}</div><div className="transaction-description"><strong>{item.description}</strong><span>{categoryLabel(locale, meta.name)}</span></div></div>{!compact && <div className="paid-by"><span className="paid-avatar">{item.paid_by?.slice(0, 1).toUpperCase() || 'F'}</span>{item.paid_by || 'Family'}</div>}<div className="transaction-date">{dateLabel(item.transaction_date, localeTag(locale))}</div><div className="transaction-amount">{money(converted, currency, localeTag(locale))}{item.original_currency && item.original_currency !== currency && <small title={`${originalAmount} ${item.original_currency}`}> · {originalAmount} {item.original_currency}</small>}</div><div className="row-actions"><button className="icon-button" onClick={onEdit} title={t(locale, 'edit')} aria-label={t(locale, 'edit')}><Pencil size={15}/></button>{onDelete && <button className="icon-button delete-action" onClick={onDelete} title={t(locale, 'delete')} aria-label={t(locale, 'delete')}><Trash2 size={15}/></button>}</div></div>;
}
function InsightsPage({ locale, currency, transactions, currentMonth, breakdown, rates, isMonthView }: { locale: Locale; currency: CurrencyCode; transactions: Transaction[]; currentMonth: Transaction[]; breakdown: ReturnType<typeof categoryTotals>; rates: Rates | null; isMonthView: boolean }) {
  const fmt = (v: number) => money(v, currency, localeTag(locale)); const currentTotal = sumAmounts(currentMonth, currency, rates);
  const monthData = Array.from({ length: 6 }, (_, index) => { const date = new Date(); date.setDate(1); date.setMonth(date.getMonth() - (5 - index)); const key = getMonthKey(date); const monthItems = transactions.filter((item) => item.transaction_date.slice(0, 7) === key); return { label: date.toLocaleDateString(localeTag(locale), { month: 'short' }), total: sumAmounts(monthItems, currency, rates) }; });
  const previous = monthData[monthData.length - 2]?.total ?? 0; const difference = previous > 0 ? Math.round(((currentTotal - previous) / previous) * 100) : 0; const highest = [...breakdown].sort((a, b) => b.total - a.total)[0];
  return <div className="page-wrap"><section className="welcome-row"><div><div className="eyebrow">{t(locale, 'insightsEyebrow')}</div><h1>{t(locale, 'insightsHeading')}</h1><p className="welcome-subtitle">{t(locale, 'insightsIntro')}</p></div><div className="insight-sticker">🌱 {t(locale, 'growingTogether')}</div></section>
    <section className="insight-highlight"><div className="highlight-art">💡</div><div><div className="eyebrow">{t(locale, 'smallThing')}</div><h2>{highest ? `${categoryLabel(locale, highest.name)} ${t(locale, 'biggestCategory')}` : t(locale, 'firstInsight')}</h2><p>{highest ? `${t(locale, 'spentOnCategory')} ${fmt(highest.total)} ${t(locale, 'onCategory')} ${categoryLabel(locale, highest.name).toLowerCase()} ${t(locale, 'soFar')}` : t(locale, 'insightEmpty')}</p></div></section>
    <section className="insights-grid"><div className="panel trend-panel"><div className="panel-heading"><div><div className="eyebrow">{t(locale, 'bigPicture')}</div><h2>{t(locale, 'spendingOverTime')}</h2></div><span className="soft-chip">{t(locale, 'lastSixMonths')}</span></div><div className="chart-area"><Line data={{ labels: monthData.map((item) => item.label), datasets: [{ label: t(locale, 'familySpending'), data: monthData.map((item) => item.total), fill: true, backgroundColor: 'rgba(131, 168, 135, .14)', borderColor: '#83a887', borderWidth: 3, tension: .38, pointRadius: 4, pointBackgroundColor: '#fffdf8', pointBorderColor: '#83a887', pointBorderWidth: 2 }] }} options={{ responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false }, tooltip: { callbacks: { label: (ctx) => ` ${fmt(Number(ctx.raw))}` } } }, scales: { y: { beginAtZero: true, grid: { color: '#f0ece3' }, ticks: { callback: (value) => `${value}` } }, x: { grid: { display: false } } } }}/></div><div className="trend-foot"><span className="trend-dot"/>{!isMonthView ? <span>{t(locale, 'selectedPeriodInsight')}</span> : previous > 0 ? <span>{difference > 0 ? `${difference}% ${t(locale, 'moreThanLastMonth')}` : `${Math.abs(difference)}% ${t(locale, 'lessThanLastMonth')}`}</span> : <span>{t(locale, 'addExpensesForTrend')}</span>}</div></div>
      <div className="panel insight-category-panel"><div className="panel-heading"><div><div className="eyebrow">{t(locale, 'littleDetails')}</div><h2>{t(locale, 'byCategory')}</h2></div></div>{breakdown.length ? <div className="insight-category-list">{[...breakdown].sort((a, b) => b.total - a.total).map((item) => <div className="insight-category-row" key={item.name}><div className="insight-category-top"><span>{item.icon} {categoryLabel(locale, item.name)}</span><strong>{fmt(item.total)}</strong></div><div className="mini-track"><span style={{ width: `${currentTotal ? (item.total / currentTotal) * 100 : 0}%`, background: item.color }}/></div></div>)}</div> : <EmptyState icon="🌼" title={t(locale, 'freshPage')} text={t(locale, 'categoryBreakdownEmpty')}/>}</div></section>
    <section className="panel monthly-bars-panel"><div className="panel-heading"><div><div className="eyebrow">{t(locale, 'monthCompare')}</div><h2>{t(locale, 'monthCompare')}</h2></div><span className="soft-chip">{t(locale, 'lastSixMonths')}</span></div><div className="bar-chart-area"><Bar data={{ labels: monthData.map((item) => item.label), datasets: [{ label: t(locale, 'familySpending'), data: monthData.map((item) => item.total), backgroundColor: '#d9e5d3', hoverBackgroundColor: '#83a887', borderRadius: 8, borderSkipped: false, maxBarThickness: 42 }] }} options={{ responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false }, tooltip: { callbacks: { label: (ctx) => ` ${fmt(Number(ctx.raw))}` } } }, scales: { y: { beginAtZero: true, grid: { color: '#f0ece3' } }, x: { grid: { display: false } } } }}/></div></section>
    <div className="kind-note"><div className="kind-note-icon">🫶</div><div><strong>{t(locale, 'rememberBudget')}</strong><p>{t(locale, 'rememberBudgetCopy')}</p></div></div></div>;
}
function GoalsPage({ locale, currency, goals, onCreate, onContribute }: { locale: Locale; currency: CurrencyCode; goals: SavingsGoal[]; onCreate: () => void; onContribute: (goal: SavingsGoal) => void }) {
  const fmt = (v: number) => money(v, currency, localeTag(locale));
  return <div className="page-wrap"><section className="welcome-row"><div><div className="eyebrow">{t(locale, 'dreamsEyebrow')}</div><h1>{t(locale, 'dreamsTitle')}</h1><p className="welcome-subtitle">{t(locale, 'dreamIntro')}</p></div><button className="primary-button" onClick={onCreate}><Plus size={18}/>{t(locale, 'createGoal')}</button></section>
    <div className="goals-intro"><div className="goals-intro-copy"><span>{t(locale, 'sharedPromise')}</span><h2>{t(locale, 'goalIntro')}</h2><p>{t(locale, 'chooseFamilyDream')}</p></div><div className="goals-intro-art">🌳<span>✨</span></div></div>
    {goals.length ? <div className="goals-grid">{goals.map((goal) => { const progress = Math.min(100, goal.target_amount ? goal.saved_amount / goal.target_amount * 100 : 0); return <div className="goal-card" key={goal.id}><div className="goal-card-head"><span className="goal-emoji">{goal.emoji}</span><span className="goal-chip">{Math.round(progress)}{t(locale, 'goalProgress')}</span></div><h3>{goal.title}</h3><div className="goal-amount-row"><strong>{fmt(goal.saved_amount)}</strong><span>{t(locale, 'of')} {fmt(goal.target_amount)}</span></div><div className="goal-track"><span style={{ width: `${progress}%` }}/></div><div className="goal-foot"><span>{goal.target_date ? `${t(locale, 'targetPrefix')} · ${new Date(`${goal.target_date}T12:00:00`).toLocaleDateString(localeTag(locale), { month: 'short', year: 'numeric' })}` : t(locale, 'familyGoal')}</span><button onClick={() => onContribute(goal)}><Plus size={14}/>{t(locale, 'addContribution')}</button></div></div>; })}</div> : <EmptyState icon="🌈" title={t(locale, 'emptyGoals')} text={t(locale, 'createGoalEmpty')}/>}
  </div>;
}
function FamilyPage({ locale, family, familyNameDraft, setFamilyNameDraft, onSaveFamily, members, invites, onInvite, onCopyInvite }: { locale: Locale; family: Family; familyNameDraft: string; setFamilyNameDraft: (v: string) => void; onSaveFamily: () => void; members: FamilyMember[]; invites: FamilyInvite[]; onInvite: () => void; onCopyInvite: (token: string) => void }) {
  const tr = (key: string) => t(locale, key);
  return <div className="page-wrap"><section className="welcome-row"><div><div className="eyebrow">{t(locale, 'familyEyebrow')}</div><h1>{t(locale, 'familyIntroTitle')}</h1><p className="welcome-subtitle">{tr('familyIntro')}</p></div><button className="primary-button" onClick={onInvite}><UserPlus size={17}/>{tr('invite')}</button></section>
    <section className="family-cover"><div className="family-cover-icon">🏡</div><div className="family-cover-copy"><span>{t(locale, 'familySpace').toUpperCase()}</span><h2>{family.name}</h2><p>{t(locale, 'familySpaceCopy')}</p></div><div className="family-cover-deco">🌿</div></section>
    <section className="panel family-settings-panel"><div className="panel-heading"><div><div className="eyebrow">{t(locale, 'makeItYours')}</div><h2>{tr('familyName')}</h2></div></div><div className="family-name-edit"><input value={familyNameDraft} onChange={(e) => setFamilyNameDraft(e.target.value)} maxLength={48}/><button className="primary-button" onClick={onSaveFamily}><Check size={16}/>{tr('save')}</button></div></section>
    <section className="panel family-members-panel"><div className="panel-heading"><div><div className="eyebrow">{t(locale, 'familyPeople')}</div><h2>{tr('members')} <span className="member-count">{members.length}</span></h2></div><button className="text-button" onClick={onInvite}><Plus size={15}/>{tr('invite')}</button></div><div className="member-list">{members.map((member, i) => <div className="member-row" key={member.user_id || i}><div className="member-avatar" style={{ background: member.avatar_color || ['#e8c9ae','#c7d8c0','#d9c5e6','#f0d99a'][i % 4] }}>{initials(member.full_name)}</div><div className="member-copy"><strong>{member.full_name}</strong><span>{member.email || (i === 0 ? t(locale, 'familyMemberLabel') : t(locale, 'member'))}</span></div><span className={`role-pill role-${member.role}`}>{tr(member.role === 'owner' ? 'owner' : member.role === 'admin' ? 'administrator' : 'member')}</span></div>)}</div></section>
    {invites.length > 0 && <section className="panel pending-invites"><div className="eyebrow">{t(locale, 'waitingJoin')}</div><h2>{locale === 'ru' ? 'Ожидающие приглашения' : locale === 'es' ? 'Invitaciones pendientes' : locale === 'de' ? 'Ausstehende Einladungen' : t(locale, 'pendingInvitations')}</h2>{invites.map((invite) => <div className="invite-row" key={invite.id}><Mail size={16}/><span>{invite.email}</span><button className="text-button" onClick={() => onCopyInvite(invite.token)}><Copy size={14}/>{tr('copyInvite')}</button></div>)}</section>}
  </div>;
}
function SettingsPage({ locale, currency, setCurrency, setLocale, budgetDraft, setBudgetDraft, onSaveBudget, budget, profileNameDraft, setProfileNameDraft, onSaveProfile, email, ratesError }: { locale: Locale; currency: CurrencyCode; setCurrency: (v: CurrencyCode) => void; setLocale: (v: Locale) => void; budgetDraft: string; setBudgetDraft: (v: string) => void; onSaveBudget: (e: FormEvent) => void; budget: number; profileNameDraft: string; setProfileNameDraft: (v: string) => void; onSaveProfile: () => void; email: string; ratesError: string }) {
  const tr = (key: string) => t(locale, key); const fmt = (v: number) => money(v, currency, localeTag(locale));
  return <div className="page-wrap"><section className="welcome-row"><div><div className="eyebrow">{t(locale, 'settingsEyebrow')}</div><h1>{t(locale, 'settingsHeading')}</h1><p className="welcome-subtitle">{t(locale, 'settingsIntro')}</p></div><div className="settings-plant">🪴</div></section>
    <section className="settings-grid"><div className="panel settings-panel"><div className="settings-panel-icon">🌐</div><div className="eyebrow">{t(locale, 'preferences')}</div><h2>{tr('language')} & {tr('currency').toLowerCase()}</h2><p>{t(locale, 'preferencesIntro')}</p><div className="settings-field"><label>{tr('language')}</label><select value={locale} onChange={(e) => setLocale(e.target.value as Locale)}>{LOCALES.map((item) => <option key={item.value} value={item.value}>{item.flag} {item.label}</option>)}</select></div><div className="settings-field"><label>{tr('currency')}</label><select value={currency} onChange={(e) => setCurrency(e.target.value as CurrencyCode)}>{CURRENCIES.map((item) => <option key={item.code} value={item.code}>{item.flag} {item.local} ({item.code})</option>)}</select></div><div className="exchange-note"><TrendingUp size={16}/><span>{ratesError ? tr('rateUnavailable') : tr('rateInfo')}</span></div></div>
      <div className="panel settings-panel"><div className="settings-panel-icon">💰</div><div className="eyebrow">{t(locale, 'monthBudget')}</div><h2>{t(locale, 'monthlyTitle')}</h2><p>{t(locale, 'budgetIntro')}</p><form onSubmit={onSaveBudget} className="budget-form"><label htmlFor="monthly-budget">{tr('monthlyBudgetLabel')} ({currency})</label><div className="budget-input-wrap"><span>{CURRENCIES.find((x) => x.code === currency)?.symbol}</span><input id="monthly-budget" type="number" min="1" step="0.01" value={budgetDraft} onChange={(e) => setBudgetDraft(e.target.value)} required/></div><button type="submit" className="primary-button"><Check size={17}/>{tr('save')}</button></form><div className="current-budget-note">{tr('currentMonthlyBudget')}: <strong>{fmt(budget)}</strong></div></div>
      <div className="panel settings-panel profile-settings"><div className="settings-panel-icon">👤</div><div className="eyebrow">{tr('profileEyebrow')}</div><h2>{tr('profile')}</h2><p>{tr('profileIntro')}</p><div className="settings-field"><label>{tr('fullName')}</label><input value={profileNameDraft} onChange={(e) => setProfileNameDraft(e.target.value)} maxLength={60}/></div><button className="primary-button" onClick={onSaveProfile}><Check size={16}/>{tr('save')}</button><div className="current-budget-note">{tr('email')}: <strong>{email || tr('previewAccount')}</strong></div></div>
      <div className="panel settings-about"><div className="settings-panel-icon">🏡</div><div className="eyebrow">{tr('familySpace').toUpperCase()}</div><h2>{tr('aboutFamilyTitle')}</h2><p>{tr('aboutFamilyCopy')}</p><div className="about-points"><div><span>🌿</span><div><strong>{tr('privateDesign')}</strong><small>{tr('privateDesignCopy')}</small></div></div><div><span>🧺</span><div><strong>{tr('realLife')}</strong><small>{tr('realLifeCopy')}</small></div></div><div><span>💛</span><div><strong>{tr('noJudgement')}</strong><small>{tr('noJudgementCopy')}</small></div></div></div></div></section>
  </div>;
}
function DateRangePicker({ range, locale, onPreset, onApply, onClose }: { range: DateRange; locale: Locale; onPreset: (v: string) => void; onApply: (v: DateRange) => void; onClose: () => void }) {
  const [from, setFrom] = useState(range.from); const [to, setTo] = useState(range.to);
  const tr = (key: string) => t(locale, key);
  return <div className="date-popover"><div className="date-popover-top"><strong>{tr('calendar')}</strong><button className="icon-button" onClick={onClose}><X size={15}/></button></div><div className="date-presets"><button onClick={() => onPreset('thisMonth')}>{tr('thisMonth')}</button><button onClick={() => onPreset('last30')}>{tr('last30')}</button><button onClick={() => onPreset('thisYear')}>{tr('thisYear')}</button><button onClick={() => onPreset('allTime')}>{tr('allTime')}</button></div><div className="date-custom"><label>{tr('from')}<input type="date" value={from} onChange={(e) => setFrom(e.target.value)}/></label><label>{tr('to')}<input type="date" value={to} onChange={(e) => setTo(e.target.value)}/></label></div><button className="primary-button date-apply" disabled={!from || !to || from > to} onClick={() => onApply({ from, to, preset: 'custom' })}>{tr('apply')}</button></div>;
}
function EmptyState({ icon, title, text }: { icon: string; title: string; text: string }) {
  return <div className="empty-state"><div className="empty-illustration">{icon}</div><strong>{title}</strong><p>{text}</p></div>;
}

function ExpenseModal({ locale, currency, transaction, onLoadRates, onClose, onSave }: { locale: Locale; currency: CurrencyCode; transaction: Transaction | null; onLoadRates: () => Promise<Rates>; onClose: () => void; onSave: (draft: Omit<Transaction, 'id'>, id?: string) => Promise<boolean> }) {
  const [description, setDescription] = useState(transaction?.description ?? '');
  const [amount, setAmount] = useState(String(transaction?.original_amount ?? transaction?.amount ?? ''));
  const [inputCurrency, setInputCurrency] = useState((transaction?.original_currency ?? currency) as CurrencyCode);
  const [category, setCategory] = useState<CategoryName>(transaction?.category ?? 'Groceries');
  const [date, setDate] = useState(transaction?.transaction_date ?? todayISO());
  const [paidBy, setPaidBy] = useState(transaction?.paid_by ?? 'Family');
  const [saving, setSaving] = useState(false); const [error, setError] = useState('');
  const submit = async (event: FormEvent) => {
    event.preventDefault(); const numericAmount = Number(amount);
    if (!description.trim()) { setError(t(locale, 'invalidDesc')); return; }
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) { setError(t(locale, 'positiveAmount')); return; }
    setSaving(true); setError('');
    try {
      const fx = inputCurrency === currency ? null : await onLoadRates();
      const converted = inputCurrency === currency ? numericAmount : convertCurrency(numericAmount, inputCurrency, currency, fx);
      if (converted === null) throw new Error(t(locale, 'unsupportedCurrency'));
      const rate = converted / numericAmount;
      const done = await onSave({ description: description.trim(), amount: converted, original_amount: numericAmount, original_currency: inputCurrency, base_currency: currency, exchange_rate: rate, category, transaction_date: date, paid_by: paidBy.trim() || 'Family' }, transaction?.id);
      if (!done) setError(t(locale, 'saveFailed'));
    } catch (err) { setError((err as Error).message); }
    finally { setSaving(false); }
  };
  return <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}><div className="expense-modal" role="dialog" aria-modal="true" aria-labelledby="expense-title"><div className="modal-top"><div><div className="eyebrow">{t(locale, 'expenseEyebrow')}</div><h2 id="expense-title">{transaction ? t(locale, 'editExpense') : t(locale, 'addExpense')}</h2><p>{t(locale, 'expenseModalIntro')}</p></div><button className="icon-button close-modal" onClick={onClose} aria-label="Close"><X size={19}/></button></div>
    <form onSubmit={submit} className="expense-form"><label htmlFor="expense-description">{t(locale, 'whatFor')}</label><input id="expense-description" autoFocus value={description} onChange={(e) => setDescription(e.target.value)} placeholder={t(locale, 'expenseDescPlaceholder')} maxLength={100} required/><div className="form-two-col"><div><label htmlFor="expense-amount">{t(locale, 'howMuch')}</label><div className="amount-input"><span>{CURRENCIES.find((x) => x.code === inputCurrency)?.symbol}</span><input id="expense-amount" type="number" min="0.01" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0.00" required/></div></div><div><label htmlFor="expense-currency">{t(locale, 'currencyLabel')}</label><select id="expense-currency" value={inputCurrency} onChange={(e) => setInputCurrency(e.target.value as CurrencyCode)}>{CURRENCIES.map((item) => <option key={item.code} value={item.code}>{item.code}</option>)}</select></div></div>
      <div className="form-two-col"><div><label htmlFor="expense-date">{t(locale, 'when')}</label><input id="expense-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} required/></div><div><label htmlFor="expense-paid-by">{t(locale, 'whoPaid')}</label><input id="expense-paid-by" value={paidBy} onChange={(e) => setPaidBy(e.target.value)} placeholder={t(locale, 'paidByPlaceholder')} maxLength={40}/></div></div>
      <label>{t(locale, 'chooseCategory')}</label><div className="category-picker">{CATEGORIES.map((item) => <button type="button" key={item.name} className={`category-choice ${category === item.name ? 'selected' : ''}`} onClick={() => setCategory(item.name)}><span>{item.icon}</span>{item.name}</button>)}</div>
      {inputCurrency !== currency && <div className="exchange-preview"><TrendingUp size={15}/> {t(locale, 'exchangeInfo')}</div>}{error && <div className="form-error">{error}</div>}
      <div className="modal-actions"><button type="button" className="secondary-button" onClick={onClose}>{t(locale, 'cancel')}</button><button type="submit" className="primary-button" disabled={saving}>{saving ? t(locale, 'saving') : <><Check size={17}/>{t(locale, 'save')}</>}</button></div></form></div></div>;
}
function GoalModal({ locale, currency, draft, setDraft, onClose, onSave }: { locale: Locale; currency: string; draft: GoalDraft; setDraft: (v: GoalDraft) => void; onClose: () => void; onSave: (e: FormEvent) => void }) {
  return <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}><div className="expense-modal"><div className="modal-top"><div><div className="eyebrow">{t(locale, 'goalEyebrow')}</div><h2>{t(locale, 'createGoal')}</h2></div><button className="icon-button close-modal" onClick={onClose}><X size={19}/></button></div><form className="expense-form" onSubmit={onSave}><label>{t(locale, 'goalName')}</label><input value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} placeholder={t(locale, 'goalPlaceholder')} required maxLength={70}/><label>{t(locale, 'chooseIllustration')}</label><div className="emoji-picker">{['🌴','🏡','🎓','🚲','🚗','🌈','🐚','🧸','🌍','🎨'].map((emoji) => <button type="button" className={draft.emoji === emoji ? 'selected' : ''} onClick={() => setDraft({ ...draft, emoji })} key={emoji}>{emoji}</button>)}</div><div className="form-two-col"><div><label>{t(locale, 'targetAmount')} ({currency})</label><input type="number" min="1" step="0.01" value={draft.target_amount} onChange={(e) => setDraft({ ...draft, target_amount: e.target.value })} required/></div><div><label>{t(locale, 'currentAmount')} ({currency})</label><input type="number" min="0" step="0.01" value={draft.saved_amount} onChange={(e) => setDraft({ ...draft, saved_amount: e.target.value })}/></div></div><label>{t(locale, 'deadline')}</label><input type="date" value={draft.target_date} onChange={(e) => setDraft({ ...draft, target_date: e.target.value })}/><div className="modal-actions"><button type="button" className="secondary-button" onClick={onClose}>{t(locale, 'cancel')}</button><button className="primary-button"><Check size={16}/>{t(locale, 'save')}</button></div></form></div></div>;
}
function ContributionModal({ locale, currency, goal, amount, setAmount, onClose, onSave }: { locale: Locale; currency: CurrencyCode; goal: SavingsGoal; amount: string; setAmount: (v: string) => void; onClose: () => void; onSave: (e: FormEvent) => void }) {
  const fmt = (v: number) => money(v, currency, localeTag(locale));
  return <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}><div className="expense-modal contribution-modal" role="dialog" aria-modal="true"><div className="modal-top"><div><div className="eyebrow">{t(locale, 'contributionEyebrow')}</div><h2>{t(locale, 'addContribution')}</h2><p>{goal.emoji} {goal.title} · {fmt(goal.saved_amount)} {t(locale, 'of')} {fmt(goal.target_amount)} saved</p></div><button className="icon-button close-modal" onClick={onClose} aria-label="Close"><X size={19}/></button></div><form className="expense-form" onSubmit={onSave}><label htmlFor="contribution-amount">{t(locale, 'contributionAmount')} ({currency})</label><div className="amount-input"><span>{CURRENCIES.find((x) => x.code === currency)?.symbol}</span><input id="contribution-amount" type="number" min="0.01" step="0.01" max={Math.max(0, goal.target_amount - goal.saved_amount)} value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0.00" required/></div><div className="exchange-preview"><Sparkles size={15}/> {t(locale, 'contributionNote')}</div><div className="modal-actions"><button type="button" className="secondary-button" onClick={onClose}>{t(locale, 'cancel')}</button><button className="primary-button"><Check size={16}/>{t(locale, 'addContribution')}</button></div></form></div></div>;
}

function InviteModal({ locale, email, setEmail, link, onClose, onSubmit }: { locale: Locale; email: string; setEmail: (v: string) => void; link: string; onClose: () => void; onSubmit: (e: FormEvent) => void }) {
  return <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}><div className="expense-modal"><div className="modal-top"><div><div className="eyebrow">{t(locale, 'inviteEyebrow')}</div><h2>{t(locale, 'invite')}</h2><p>{t(locale, 'inviteIntro')}</p></div><button className="icon-button close-modal" onClick={onClose}><X size={19}/></button></div><form className="expense-form" onSubmit={onSubmit}><label>{t(locale, 'inviteEmail')}</label><input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder={t(locale, 'invitePlaceholder')} required/><div className="invite-security-note"><ShieldCheck size={16}/> {t(locale, 'invitationInfo')}</div><button className="primary-button"><UserPlus size={16}/>{t(locale, 'sendInvite')}</button></form>{link && <div className="invite-link-result"><span>{link}</span><button onClick={() => void navigator.clipboard.writeText(link)}><Copy size={15}/></button></div>}</div></div>;
}

export default App;
