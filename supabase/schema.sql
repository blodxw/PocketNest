-- PocketNest family workspace schema
-- Run this complete script in the Supabase SQL Editor.
-- Existing user-owned transaction/budget rows are preserved; family_id is added as a nullable migration column.

create extension if not exists pgcrypto;

-- Profiles are created automatically when a Supabase Auth user signs up.
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null default 'Family member',
  email text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, full_name, email)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'full_name', 'Family member'),
    coalesce(new.email, '')
  )
  on conflict (id) do update set
    email = excluded.email,
    full_name = case when public.profiles.full_name = 'Family member' then excluded.full_name else public.profiles.full_name end,
    updated_at = now();
  return new;
end;
$$;

drop trigger if exists on_auth_user_created_pocketnest on auth.users;
create trigger on_auth_user_created_pocketnest
after insert on auth.users
for each row execute procedure public.handle_new_user();

create table if not exists public.families (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 48),
  created_by uuid not null references auth.users(id) on delete cascade,
  base_currency text not null default 'USD',
  locale text not null default 'en' check (locale in ('en','ru','es','de')),
  created_at timestamptz not null default now()
);
alter table public.families add column if not exists base_currency text not null default 'USD';
alter table public.families add column if not exists locale text not null default 'en';

create table if not exists public.family_members (
  id uuid primary key default gen_random_uuid(),
  family_id uuid not null references public.families(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null default 'member' check (role in ('owner', 'admin', 'member')),
  created_at timestamptz not null default now(),
  unique (family_id, user_id)
);
create index if not exists family_members_user_idx on public.family_members(user_id);
create index if not exists family_members_family_idx on public.family_members(family_id);

create table if not exists public.family_invites (
  id uuid primary key default gen_random_uuid(),
  family_id uuid not null references public.families(id) on delete cascade,
  invited_email text not null,
  role text not null default 'member' check (role in ('admin', 'member')),
  invited_by uuid not null references auth.users(id) on delete cascade,
  invite_token text not null unique,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'revoked')),
  expires_at timestamptz not null default (now() + interval '7 days'),
  accepted_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists family_invites_family_idx on public.family_invites(family_id, status);

create table if not exists public.transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  family_id uuid references public.families(id) on delete cascade,
  description text not null check (char_length(description) between 1 and 100),
  amount numeric(14, 2) not null check (amount > 0),
  original_amount numeric(14, 2),
  original_currency text,
  exchange_rate numeric(18, 8),
  base_currency text,
  category text not null check (category in (
    'Groceries', 'Home', 'Getting around', 'Kids', 'Fun & outings',
    'Health', 'Learning', 'Other'
  )),
  transaction_date date not null default current_date,
  paid_by text not null default 'Family' check (char_length(paid_by) <= 40),
  created_at timestamptz not null default now()
);

alter table public.transactions add column if not exists family_id uuid references public.families(id) on delete cascade;
alter table public.transactions add column if not exists original_amount numeric(14, 2);
alter table public.transactions add column if not exists original_currency text;
alter table public.transactions add column if not exists exchange_rate numeric(18, 8);
alter table public.transactions add column if not exists base_currency text;
create index if not exists transactions_user_date_idx on public.transactions (user_id, transaction_date desc);
create index if not exists transactions_family_date_idx on public.transactions (family_id, transaction_date desc);

create table if not exists public.budgets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  family_id uuid references public.families(id) on delete cascade,
  monthly_limit numeric(14, 2) not null check (monthly_limit > 0),
  month int not null check (month between 1 and 12),
  year int not null check (year between 2000 and 2200),
  created_at timestamptz not null default now(),
  unique (user_id, month, year)
);
alter table public.budgets add column if not exists family_id uuid references public.families(id) on delete cascade;
drop index if exists public.budgets_family_month_year_uidx;
create unique index budgets_family_month_year_uidx on public.budgets(family_id, month, year);

create table if not exists public.savings_goals (
  id uuid primary key default gen_random_uuid(),
  family_id uuid not null references public.families(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 70),
  emoji text not null default '🌱',
  target_amount numeric(14, 2) not null check (target_amount > 0),
  saved_amount numeric(14, 2) not null default 0 check (saved_amount >= 0 and saved_amount <= target_amount),
  target_date date,
  created_at timestamptz not null default now()
);
create index if not exists savings_goals_family_idx on public.savings_goals(family_id, created_at desc);

create table if not exists public.savings_contributions (
  id uuid primary key default gen_random_uuid(),
  goal_id uuid not null references public.savings_goals(id) on delete cascade,
  family_id uuid not null references public.families(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  amount numeric(14, 2) not null check (amount > 0),
  currency text not null default 'USD',
  created_at timestamptz not null default now()
);
create index if not exists savings_contributions_goal_idx on public.savings_contributions(goal_id, created_at desc);

-- Invitation acceptance is handled server-side. The invited email must match the signed-in account.
create or replace function public.accept_family_invite(p_token text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_invite public.family_invites%rowtype;
  v_user_id uuid := auth.uid();
  v_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
begin
  if v_user_id is null then
    raise exception 'You must be signed in to accept a family invitation.';
  end if;

  select * into v_invite
  from public.family_invites
  where invite_token = p_token
    and status = 'pending'
    and expires_at > now()
  limit 1;

  if not found then
    raise exception 'This invitation is invalid, expired, or already used.';
  end if;

  if lower(v_invite.invited_email) <> v_email then
    raise exception 'Sign in with the email address that received this invitation.';
  end if;

  insert into public.family_members (family_id, user_id, role)
  values (v_invite.family_id, v_user_id, v_invite.role)
  on conflict (family_id, user_id) do nothing;

  update public.family_invites
  set status = 'accepted', accepted_at = now()
  where id = v_invite.id;

  return v_invite.family_id;
end;
$$;
revoke all on function public.accept_family_invite(text) from public;
grant execute on function public.accept_family_invite(text) to authenticated;

-- Security-definer helpers prevent recursive row-level security checks on family_members.
create or replace function public.is_family_member(p_family_id uuid, p_user_id uuid default auth.uid())
returns boolean language sql stable security definer set search_path = public set row_security = off
as $$ select exists (select 1 from public.family_members fm where fm.family_id = p_family_id and fm.user_id = p_user_id); $$;
create or replace function public.has_family_role(p_family_id uuid, p_roles text[], p_user_id uuid default auth.uid())
returns boolean language sql stable security definer set search_path = public set row_security = off
as $$ select exists (select 1 from public.family_members fm where fm.family_id = p_family_id and fm.user_id = p_user_id and fm.role = any(p_roles)); $$;
create or replace function public.is_family_creator(p_family_id uuid, p_user_id uuid default auth.uid())
returns boolean language sql stable security definer set search_path = public set row_security = off
as $$ select exists (select 1 from public.families f where f.id = p_family_id and f.created_by = p_user_id); $$;
revoke all on function public.is_family_member(uuid,uuid) from public;
revoke all on function public.has_family_role(uuid,text[],uuid) from public;
revoke all on function public.is_family_creator(uuid,uuid) from public;
grant execute on function public.is_family_member(uuid,uuid) to authenticated;
grant execute on function public.has_family_role(uuid,text[],uuid) to authenticated;
grant execute on function public.is_family_creator(uuid,uuid) to authenticated;

-- Enable row-level security.
alter table public.profiles enable row level security;
alter table public.families enable row level security;
alter table public.family_members enable row level security;
alter table public.family_invites enable row level security;
alter table public.transactions enable row level security;
alter table public.budgets enable row level security;
alter table public.savings_goals enable row level security;
alter table public.savings_contributions enable row level security;

-- Profiles: own profile, plus profiles of people in the same family.
drop policy if exists "Profiles visible to self and family" on public.profiles;
create policy "Profiles visible to self and family" on public.profiles for select
using (
  id = auth.uid() or exists (select 1 from public.family_members mine where mine.user_id = auth.uid() and public.is_family_member(mine.family_id, profiles.id))
);
drop policy if exists "Users can update their own profile" on public.profiles;
create policy "Users can update their own profile" on public.profiles for update using (id = auth.uid()) with check (id = auth.uid());
drop policy if exists "Users can insert their own profile" on public.profiles;
create policy "Users can insert their own profile" on public.profiles for insert with check (id = auth.uid());

-- Families.
drop policy if exists "Members can view their family" on public.families;
create policy "Members can view their family" on public.families for select
using (public.is_family_member(families.id, auth.uid()));
drop policy if exists "Users can create a family" on public.families;
create policy "Users can create a family" on public.families for insert with check (created_by = auth.uid());
drop policy if exists "Owners and admins can update family" on public.families;
create policy "Owners and admins can update family" on public.families for update
using (public.has_family_role(families.id, array['owner','admin'], auth.uid()))
with check (public.has_family_role(families.id, array['owner','admin'], auth.uid()));

-- Membership records: users see their own memberships and their co-members.
drop policy if exists "Family members can view co-members" on public.family_members;
create policy "Family members can view co-members" on public.family_members for select
using (public.is_family_member(family_members.family_id, auth.uid()));
drop policy if exists "Family creator can add self as owner" on public.family_members;
create policy "Family creator can add self as owner" on public.family_members for insert
with check (user_id = auth.uid() and public.is_family_creator(family_members.family_id, auth.uid()));
drop policy if exists "Owners and admins can add family members" on public.family_members;
create policy "Owners and admins can add family members" on public.family_members for insert
with check (public.has_family_role(family_members.family_id, array['owner','admin'], auth.uid()));
drop policy if exists "Owners can remove family members" on public.family_members;
create policy "Owners can remove family members" on public.family_members for delete
using (public.has_family_role(family_members.family_id, array['owner'], auth.uid()));

-- Invitations: owners/admins can create and manage; family members can see pending invites.
drop policy if exists "Family members can view invitations" on public.family_invites;
create policy "Family members can view invitations" on public.family_invites for select
using (public.is_family_member(family_invites.family_id, auth.uid()));
drop policy if exists "Owners and admins can create invitations" on public.family_invites;
create policy "Owners and admins can create invitations" on public.family_invites for insert
with check (invited_by = auth.uid() and public.has_family_role(family_invites.family_id, array['owner','admin'], auth.uid()));
drop policy if exists "Owners and admins can revoke invitations" on public.family_invites;
create policy "Owners and admins can revoke invitations" on public.family_invites for update
using (public.has_family_role(family_invites.family_id, array['owner','admin'], auth.uid()))
with check (public.has_family_role(family_invites.family_id, array['owner','admin'], auth.uid()));

-- Transactions: shared within a family; legacy personal rows remain accessible to their creator.
drop policy if exists "Users can view their own transactions" on public.transactions;
drop policy if exists "Family can view transactions" on public.transactions;
create policy "Family can view transactions" on public.transactions for select
using (
  (family_id is not null and public.is_family_member(transactions.family_id, auth.uid()))
  or (family_id is null and user_id = auth.uid())
);
drop policy if exists "Users can add their own transactions" on public.transactions;
drop policy if exists "Family can add transactions" on public.transactions;
create policy "Family can add transactions" on public.transactions for insert
with check (
  user_id = auth.uid() and (
    (family_id is not null and public.is_family_member(transactions.family_id, auth.uid()))
    or family_id is null
  )
);
drop policy if exists "Users can update their own transactions" on public.transactions;
drop policy if exists "Family can update transactions" on public.transactions;
create policy "Family can update transactions" on public.transactions for update
using (
  (family_id is not null and public.is_family_member(transactions.family_id, auth.uid()))
  or (family_id is null and user_id = auth.uid())
)
with check (
  (family_id is not null and public.is_family_member(transactions.family_id, auth.uid()))
  or (family_id is null and user_id = auth.uid())
);
drop policy if exists "Users can delete their own transactions" on public.transactions;
drop policy if exists "Family can delete transactions" on public.transactions;
create policy "Family can delete transactions" on public.transactions for delete
using (
  (family_id is not null and public.is_family_member(transactions.family_id, auth.uid()))
  or (family_id is null and user_id = auth.uid())
);

-- Budgets: visible to all family members, with legacy owner-only fallback.
drop policy if exists "Users can view their own budgets" on public.budgets;
drop policy if exists "Family can view budgets" on public.budgets;
create policy "Family can view budgets" on public.budgets for select
using ((family_id is not null and public.is_family_member(budgets.family_id, auth.uid())) or (family_id is null and user_id = auth.uid()));
drop policy if exists "Users can add their own budgets" on public.budgets;
drop policy if exists "Family can add budgets" on public.budgets;
create policy "Family can add budgets" on public.budgets for insert
with check (user_id = auth.uid() and ((family_id is not null and public.is_family_member(budgets.family_id, auth.uid())) or family_id is null));
drop policy if exists "Users can update their own budgets" on public.budgets;
drop policy if exists "Family can update budgets" on public.budgets;
create policy "Family can update budgets" on public.budgets for update
using ((family_id is not null and public.is_family_member(budgets.family_id, auth.uid())) or (family_id is null and user_id = auth.uid()))
with check ((family_id is not null and public.is_family_member(budgets.family_id, auth.uid())) or (family_id is null and user_id = auth.uid()));
drop policy if exists "Users can delete their own budgets" on public.budgets;
drop policy if exists "Family can delete budgets" on public.budgets;
create policy "Family can delete budgets" on public.budgets for delete
using ((family_id is not null and public.is_family_member(budgets.family_id, auth.uid())) or (family_id is null and user_id = auth.uid()));

-- Savings goals and contributions are shared by family members.
drop policy if exists "Family can view savings goals" on public.savings_goals;
create policy "Family can view savings goals" on public.savings_goals for select using (public.is_family_member(savings_goals.family_id, auth.uid()));
drop policy if exists "Family can create savings goals" on public.savings_goals;
create policy "Family can create savings goals" on public.savings_goals for insert with check (public.is_family_member(savings_goals.family_id, auth.uid()));
drop policy if exists "Family can update savings goals" on public.savings_goals;
create policy "Family can update savings goals" on public.savings_goals for update using (public.is_family_member(savings_goals.family_id, auth.uid())) with check (public.is_family_member(savings_goals.family_id, auth.uid()));
drop policy if exists "Family can delete savings goals" on public.savings_goals;
create policy "Family can delete savings goals" on public.savings_goals for delete using (public.is_family_member(savings_goals.family_id, auth.uid()));
drop policy if exists "Family can view contributions" on public.savings_contributions;
create policy "Family can view contributions" on public.savings_contributions for select using (public.is_family_member(savings_contributions.family_id, auth.uid()));
drop policy if exists "Family can add contributions" on public.savings_contributions;
create policy "Family can add contributions" on public.savings_contributions for insert with check (user_id = auth.uid() and public.is_family_member(savings_contributions.family_id, auth.uid()));

-- Backfill original amount fields for existing transactions so previous entries remain legible.
update public.transactions
set original_amount = amount,
    original_currency = coalesce(original_currency, 'USD'),
    base_currency = coalesce(base_currency, 'USD'),
    exchange_rate = coalesce(exchange_rate, 1)
where original_amount is null or original_currency is null or base_currency is null or exchange_rate is null;
