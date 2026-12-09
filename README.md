# PocketNest — Family Finance Space

A family-oriented finance app built with React 18, TypeScript, Vite, Supabase, Chart.js, and custom CSS. The public landing page uses the forest-and-light-ribbons video direction requested for PocketNest; the authenticated workspace keeps a readable family dashboard with the same forest palette.

## What's included

- Cinematic PocketNest landing page with full-screen forest video, glass-style navigation, and responsive mobile menu.
- Email/password registration, sign-in, email confirmation support, and password-reset email requests through Supabase Auth.
- Family workspace menu and clickable profile menu; the old “Demo household” label is removed.
- Preview mode with sample transactions, sample family members, sample savings goals, and browser-local persistence.
- Daily Advice in English, Russian, Spanish, and German. The tip is selected by the local calendar day and can be saved for that day.
- Expense creation, editing, deletion, search, and category filtering.
- Date-range filtering (this month, last 30 days, this year, all time, or a custom range).
- Family budget, spending analytics, category doughnut, six-month trend, and month comparison charts.
- Family members and invitations. The app creates a single-use invitation link for the specified email; the link can be copied and shared manually.
- Savings goals with target amount, current progress, target date, and contribution tracking.
- Eight display currencies: BYN, RUB, USD, EUR, PLN, KZT, GBP, and JPY.
- Reference currency conversion using the open.er-api.com USD rates feed. Rate data is cached locally for up to six hours; the original amount/currency and entry-time conversion are stored with each expense.
- Supabase Row Level Security policies for family-scoped records.

## Run locally

Requirements: Node.js 18+ and npm.

```bash
npm install
npm run dev
```

Open the local URL printed by Vite (usually `http://localhost:5173`).

Without Supabase credentials, the landing page and **Explore preview** work. Preview data is saved in the current browser's local storage and is not shared with other devices. The registration form is shown, but secure account creation requires Supabase to be connected.

## Connect Supabase for real accounts and shared family data

1. Create a Supabase project.
2. Open the Supabase SQL Editor and run the complete `supabase/schema.sql` script from this project. It creates the family, profile, invitation, savings, and contribution tables; adds family/currency columns to the existing expense/budget tables; and enables RLS policies.
3. Copy `.env.example` to `.env` in the project root.
4. Set your project URL and **anon/public** key:

```env
VITE_SUPABASE_URL=https://YOUR_PROJECT.supabase.co
VITE_SUPABASE_ANON_KEY=YOUR_SUPABASE_ANON_KEY
```

5. In Supabase Authentication settings, configure the Site URL and allowed redirect URLs for your local app and deployed domain. Enable email confirmations if you want users to verify their addresses.
6. Restart the Vite dev server and create an account from PocketNest.

Never put a Supabase `service_role` key in the frontend.

## Important setup and limitations

- Family invitations currently create a secure, email-bound, seven-day invitation link and copy it to the clipboard. The user must share that link manually. Automatic outbound invitation email delivery requires a Supabase Edge Function or another trusted email service; a service-role key must not be exposed in the browser.
- FX rates are reference/latest rates, not historical market quotes. Expense records retain the original amount, currency, and entry-time conversion rate. If the family changes its base currency later, saved base amounts are translated into the new display currency using the available reference rate.
- The FX feed requires an internet connection. If it is unavailable, entering a transaction in the family's selected currency still works; cross-currency entry and base-currency changes need a valid rate response.
- A user can belong to a family via an invitation. This starter shows the first family membership selected for the current account; a multi-family workspace switcher is not included.
- The provided forest video is remote and needs an internet connection. The app remains usable if the video cannot load, but the cinematic background will not appear.
