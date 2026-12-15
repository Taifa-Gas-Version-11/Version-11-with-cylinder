-- DREAMS TAIFA GAS SYSTEM operations backend.
-- Opening stock is intentionally empty; load verified balances before recording sales.

create type public.app_role as enum (
  'md',
  'coo',
  'regional_manager',
  'branch_manager',
  'storekeeper',
  'sales_officer',
  'route_sales',
  'truck_sales',
  'accountant'
);

create unique index reports_ops_once_per_post_day
  on public.reports (kind, post_id, report_date)
  where post_id is not null;
create unique index reports_finance_once_per_day
  on public.reports (kind, report_date)
  where post_id is null;

create type public.movement_type as enum ('receipt', 'sale', 'issue', 'transfer');

create table public.posts (
  id text primary key,
  name text not null unique,
  jurisdiction text not null
);

insert into public.posts (id, name, jurisdiction)
values ('nzega', 'Nzega', 'Nzega'), ('tabora', 'Tabora', 'Tabora');

create table public.products (
  size text primary key,
  refill_price numeric(12, 2) not null check (refill_price >= 0),
  active boolean not null default true
);

insert into public.products (size, refill_price)
values ('6kg', 24500), ('15kg', 55000), ('38kg', 125000);

create table public.product_costs (
  size text primary key references public.products (size) on delete restrict,
  unit_cost numeric(12, 2) not null check (unit_cost >= 0),
  updated_at timestamptz not null default now()
);

insert into public.product_costs (size, unit_cost)
values ('6kg', 22000), ('15kg', 50500), ('38kg', 110000);

create table public.user_profiles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  email text unique,
  full_name text,
  active_role public.app_role,
  jurisdiction text,
  post_id text references public.posts (id) on delete restrict,
  is_active boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.user_roles (
  user_id uuid not null references public.user_profiles (user_id) on delete cascade,
  role public.app_role not null,
  jurisdiction text,
  post_id text references public.posts (id) on delete restrict,
  created_at timestamptz not null default now(),
  primary key (user_id, role),
  constraint user_roles_scope_check check (
    (role = 'regional_manager' and jurisdiction is not null and post_id is null)
    or (role in ('branch_manager', 'storekeeper', 'sales_officer', 'route_sales', 'truck_sales')
      and jurisdiction is null and post_id is not null)
    or (role in ('md', 'coo', 'accountant') and jurisdiction is null and post_id is null)
  )
);

create index user_roles_scope_idx
  on public.user_roles (role, jurisdiction, post_id);

create table public.opening_stock (
  post_id text not null references public.posts (id) on delete restrict,
  product text not null references public.products (size) on delete restrict,
  quantity integer not null check (quantity >= 0),
  recorded_by uuid references auth.users (id) on delete set null,
  recorded_at timestamptz not null default now(),
  primary key (post_id, product)
);

create table public.movements (
  id bigint generated always as identity primary key,
  post_id text not null references public.posts (id) on delete restrict,
  product text not null references public.products (size) on delete restrict,
  movement_type public.movement_type not null,
  quantity integer not null check (quantity > 0),
  party text,
  movement_date date not null default current_date,
  channel text not null default 'depot'
    check (channel in ('depot', 'route', 'truck')),
  created_by uuid not null default auth.uid()
    references auth.users (id) on delete restrict,
  created_at timestamptz not null default now(),
  constraint movements_recipient_check check (
    movement_type in ('receipt', 'sale') or nullif(trim(party), '') is not null
  ),
  constraint movements_channel_check check (
    (channel = 'depot' and movement_type in ('receipt', 'sale', 'issue', 'transfer'))
    or (channel in ('route', 'truck') and movement_type = 'sale')
  )
);

create index movements_post_product_date_idx
  on public.movements (post_id, product, movement_date);
create index movements_creator_idx on public.movements (created_by, movement_date);

create table public.stock_counts (
  id bigint generated always as identity primary key,
  post_id text not null references public.posts (id) on delete restrict,
  product text not null references public.products (size) on delete restrict,
  count_date date not null default current_date,
  quantity integer not null check (quantity >= 0),
  counted_by uuid not null default auth.uid()
    references auth.users (id) on delete restrict,
  created_at timestamptz not null default now()
);

create index stock_counts_latest_idx
  on public.stock_counts (post_id, product, count_date desc, id desc);

create table public.audit_log (
  id bigint generated always as identity primary key,
  occurred_at timestamptz not null default now(),
  user_id uuid references auth.users (id) on delete set null,
  table_name text not null,
  action text not null,
  row_data jsonb not null
);

create table public.reports (
  id bigint generated always as identity primary key,
  kind text not null check (kind in ('ops', 'finance')),
  post_id text references public.posts (id) on delete restrict,
  report_date date not null,
  payload jsonb not null,
  created_at timestamptz not null default now(),
  constraint reports_scope_check check (
    (kind = 'ops' and post_id is not null)
    or (kind = 'finance' and post_id is null)
  )
);

create function public.has_active_role(target_role public.app_role)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.user_profiles p
    join public.user_roles r on r.user_id = p.user_id
    where p.user_id = (select auth.uid())
      and p.is_active
      and p.active_role = target_role
      and r.role = target_role
      and (r.post_id is null or r.post_id = p.post_id)
      and (r.jurisdiction is null or r.jurisdiction = p.jurisdiction)
  );
$$;

create function public.is_active_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.has_active_role('md') or public.has_active_role('coo');
$$;

create function public.can_access_post(target_post_id text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.is_active_admin()
    or exists (
      select 1
      from public.user_profiles p
      join public.user_roles r on r.user_id = p.user_id
      join public.posts target on target.id = target_post_id
      where p.user_id = (select auth.uid())
        and p.is_active
        and r.role = p.active_role
        and (
          (r.post_id is not null and r.post_id = target.id and p.post_id = target.id)
          or (
            r.jurisdiction is not null
            and r.jurisdiction = target.jurisdiction
            and p.jurisdiction = target.jurisdiction
          )
        )
    );
$$;

create function public.block_negative_stock()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  on_hand bigint;
begin
  if new.movement_type <> 'receipt' then
    perform pg_advisory_xact_lock(hashtext(new.post_id || ':' || new.product));

    select
      coalesce((
        select os.quantity
        from public.opening_stock os
        where os.post_id = new.post_id and os.product = new.product
      ), 0)
      + coalesce((
        select sum(
          case when m.movement_type = 'receipt' then m.quantity else -m.quantity end
        )
        from public.movements m
        where m.post_id = new.post_id and m.product = new.product
      ), 0)
    into on_hand;

    if on_hand < new.quantity then
      raise exception 'Only % x % on hand at %, % requested. Record the missing receipt first.',
        on_hand, new.product, new.post_id, new.quantity;
    end if;
  end if;
  return new;
end;
$$;

create trigger movements_block_negative_stock
before insert on public.movements
for each row execute function public.block_negative_stock();

create function public.movements_immutable()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'Movements cannot be edited or deleted. Post a corrective entry.';
end;
$$;

create trigger movements_no_change
before update or delete on public.movements
for each row execute function public.movements_immutable();

create function public.write_audit_log()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    insert into public.audit_log (user_id, table_name, action, row_data)
    values ((select auth.uid()), tg_table_name, tg_op, to_jsonb(old));
    return old;
  end if;

  insert into public.audit_log (user_id, table_name, action, row_data)
  values (
    (select auth.uid()),
    tg_table_name,
    tg_op,
    to_jsonb(new)
  );
  return new;
end;
$$;

create trigger movements_audit
after insert on public.movements
for each row execute function public.write_audit_log();

create trigger stock_counts_audit
after insert on public.stock_counts
for each row execute function public.write_audit_log();

create trigger user_roles_audit
after insert or update or delete on public.user_roles
for each row execute function public.write_audit_log();

create trigger product_costs_audit
after insert or update on public.product_costs
for each row execute function public.write_audit_log();

create trigger opening_stock_audit
after insert or update or delete on public.opening_stock
for each row execute function public.write_audit_log();

create trigger products_audit
after insert or update or delete on public.products
for each row execute function public.write_audit_log();

create function public.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  assigned_role public.app_role;
  assigned_jurisdiction text;
  assigned_post text;
begin
  insert into public.user_profiles (user_id, email, full_name)
  values (
    new.id,
    lower(new.email),
    coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name')
  )
  on conflict (user_id) do update
    set email = excluded.email, full_name = coalesce(excluded.full_name, public.user_profiles.full_name);

  if new.email_confirmed_at is null then
    return new;
  end if;

  assigned_role := case lower(new.email)
    when 'yelyuta@gmail.com' then 'md'::public.app_role
    when 'cooibradreams@gmail.com' then 'coo'::public.app_role
    when 'luhwago92@gmail.com' then 'regional_manager'::public.app_role
    when 'emangistu@gmail.com' then 'regional_manager'::public.app_role
    when 'mwangazaconsultants@gmail.com' then 'sales_officer'::public.app_role
    else null
  end;
  assigned_jurisdiction := case lower(new.email)
    when 'luhwago92@gmail.com' then 'Tabora'
    when 'emangistu@gmail.com' then 'Nzega'
    else null
  end;
  assigned_post := case lower(new.email)
    when 'mwangazaconsultants@gmail.com' then 'nzega'
    else null
  end;

  if assigned_role is not null then
    insert into public.user_roles (user_id, role, jurisdiction, post_id)
    values (new.id, assigned_role, assigned_jurisdiction, assigned_post)
    on conflict (user_id, role) do nothing;

    update public.user_profiles p
    set active_role = coalesce(p.active_role, assigned_role),
        jurisdiction = coalesce(p.jurisdiction, assigned_jurisdiction),
        post_id = coalesce(p.post_id, assigned_post),
        is_active = true
    where p.user_id = new.id
      and p.active_role is null;
  end if;

  return new;
end;
$$;

create trigger auth_user_profile_setup
after insert or update of email, email_confirmed_at on auth.users
for each row execute function public.handle_new_auth_user();

-- Existing accounts are enrolled exactly once. Email-based assignments only
-- activate after Supabase confirms the email address.
insert into public.user_profiles (user_id, email, full_name)
select
  u.id,
  lower(u.email),
  coalesce(u.raw_user_meta_data ->> 'full_name', u.raw_user_meta_data ->> 'name')
from auth.users u
where u.email is not null
on conflict (user_id) do nothing;

do $$
declare
  account record;
  initial_role public.app_role;
  initial_jurisdiction text;
  initial_post text;
begin
  for account in
    select id, lower(email) as email
    from auth.users
    where email_confirmed_at is not null
      and lower(email) in (
        'yelyuta@gmail.com',
        'cooibradreams@gmail.com',
        'luhwago92@gmail.com',
        'emangistu@gmail.com',
        'mwangazaconsultants@gmail.com'
      )
  loop
    initial_role := case account.email
      when 'yelyuta@gmail.com' then 'md'::public.app_role
      when 'cooibradreams@gmail.com' then 'coo'::public.app_role
      when 'luhwago92@gmail.com' then 'regional_manager'::public.app_role
      when 'emangistu@gmail.com' then 'regional_manager'::public.app_role
      else 'sales_officer'::public.app_role
    end;
    initial_jurisdiction := case account.email
      when 'luhwago92@gmail.com' then 'Tabora'
      when 'emangistu@gmail.com' then 'Nzega'
      else null
    end;
    initial_post := case
      when account.email = 'mwangazaconsultants@gmail.com' then 'nzega'
      else null
    end;

    insert into public.user_roles (user_id, role, jurisdiction, post_id)
    values (account.id, initial_role, initial_jurisdiction, initial_post)
    on conflict (user_id, role) do nothing;

    update public.user_profiles p
    set active_role = coalesce(p.active_role, initial_role),
        jurisdiction = coalesce(p.jurisdiction, initial_jurisdiction),
        post_id = coalesce(p.post_id, initial_post),
        is_active = true
    where p.user_id = account.id
      and p.active_role is null;
  end loop;
end;
$$;

create function public.assign_role(
  target_user_id uuid,
  target_role public.app_role,
  target_jurisdiction text default null,
  target_post_id text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_active_admin() then
    raise exception 'Only an active MD or COO can assign roles';
  end if;

  if (target_role = 'regional_manager' and (target_jurisdiction is null or target_post_id is not null))
    or (target_role in ('branch_manager', 'storekeeper', 'sales_officer', 'route_sales', 'truck_sales')
      and (target_post_id is null or target_jurisdiction is not null))
    or (target_role in ('md', 'coo', 'accountant')
      and (target_jurisdiction is not null or target_post_id is not null)) then
    raise exception 'The role scope is invalid';
  end if;

  if target_post_id is not null and not exists (
    select 1 from public.posts where id = target_post_id
  ) then
    raise exception 'The selected post does not exist';
  end if;

  if target_jurisdiction is not null and not exists (
    select 1 from public.posts where jurisdiction = target_jurisdiction
  ) then
    raise exception 'The selected jurisdiction does not exist';
  end if;

  insert into public.user_roles (user_id, role, jurisdiction, post_id)
  values (target_user_id, target_role, target_jurisdiction, target_post_id)
  on conflict (user_id, role) do update
    set jurisdiction = excluded.jurisdiction, post_id = excluded.post_id;

  update public.user_profiles p
  set active_role = coalesce(p.active_role, target_role),
      jurisdiction = case
        when p.active_role is null or p.active_role = target_role then target_jurisdiction
        else p.jurisdiction
      end,
      post_id = case
        when p.active_role is null or p.active_role = target_role then target_post_id
        else p.post_id
      end,
      is_active = true
  where p.user_id = target_user_id;

  if not found then
    raise exception 'The target user does not exist';
  end if;
end;
$$;

create function public.switch_role(target_role public.app_role)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  assigned public.user_roles%rowtype;
begin
  select r.* into assigned
  from public.user_roles r
  join public.user_profiles p on p.user_id = r.user_id
  where r.user_id = (select auth.uid())
    and r.role = target_role
    and p.is_active;

  if not found then
    raise exception 'You do not hold the % role', target_role;
  end if;

  update public.user_profiles
  set active_role = assigned.role,
      jurisdiction = assigned.jurisdiction,
      post_id = assigned.post_id
  where user_id = (select auth.uid());
end;
$$;

create function public.guard_last_active_admin()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  remaining_admins integer;
begin
  if old.is_active and exists (
    select 1
    from public.user_roles r
    where r.user_id = old.user_id
      and r.role in ('md', 'coo')
  ) then
    if tg_op = 'UPDATE' and new.is_active then
      return new;
    end if;

    perform pg_advisory_xact_lock(854221, 1);
    select count(*) into remaining_admins
    from public.user_profiles p
    where p.user_id <> old.user_id
      and p.is_active
      and exists (
        select 1
        from public.user_roles r
        where r.user_id = p.user_id
          and r.role in ('md', 'coo')
      );

    if remaining_admins = 0 then
      raise exception 'At least one active MD or COO account must remain';
    end if;
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

create trigger profiles_guard_last_admin
before update or delete on public.user_profiles
for each row execute function public.guard_last_active_admin();

create trigger profiles_audit
after update on public.user_profiles
for each row execute function public.write_audit_log();

create view public.v_stock
with (security_invoker = true)
as
select
  p.id as post_id,
  p.name as post_name,
  pr.size as product,
  coalesce(os.quantity, 0)
    + coalesce(sum(case when m.movement_type = 'receipt' then m.quantity else -m.quantity end), 0)
      as book_quantity
from public.posts p
cross join public.products pr
left join public.opening_stock os on os.post_id = p.id and os.product = pr.size
left join public.movements m on m.post_id = p.id and m.product = pr.size
where pr.active
group by p.id, p.name, pr.size, os.quantity;

create view public.v_sales_daily
with (security_invoker = true)
as
select
  m.post_id,
  m.movement_date,
  sum(m.quantity) as units,
  sum(m.quantity * p.refill_price) as revenue
from public.movements m
join public.products p on p.size = m.product
where m.movement_type = 'sale'
group by m.post_id, m.movement_date;

create view public.v_margin_daily
with (security_invoker = true)
as
select
  m.post_id,
  m.movement_date,
  sum(m.quantity * (p.refill_price - c.unit_cost)) as gross_margin
from public.movements m
join public.products p on p.size = m.product
join public.product_costs c on c.size = m.product
where m.movement_type = 'sale'
group by m.post_id, m.movement_date;

create view public.v_reconciliation
with (security_invoker = true)
as
select
  s.post_id,
  s.post_name,
  s.product,
  s.book_quantity,
  latest.quantity as physical_quantity,
  latest.quantity - s.book_quantity as difference,
  (latest.quantity - s.book_quantity) * c.unit_cost as value_at_cost
from public.v_stock s
left join lateral (
  select sc.quantity
  from public.stock_counts sc
  where sc.post_id = s.post_id and sc.product = s.product
  order by sc.count_date desc, sc.id desc
  limit 1
) latest on true
left join public.product_costs c on c.size = s.product;

create function public.get_sales_report(
  p_from date default null,
  p_to date default null
)
returns table (
  movement_date date,
  post_id text,
  post_name text,
  product text,
  units bigint,
  revenue numeric
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  current_role public.app_role;
  current_jurisdiction text;
begin
  select p.active_role, p.jurisdiction
  into current_role, current_jurisdiction
  from public.user_profiles p
  where p.user_id = (select auth.uid())
    and p.is_active;

  if current_role is null or current_role not in (
    'md', 'coo', 'regional_manager', 'accountant'
  ) then
    raise exception 'Not authorized to view sales reports';
  end if;

  if p_from is not null and p_to is not null and p_from > p_to then
    raise exception 'The report start date must not be after the end date';
  end if;

  return query
  select
    m.movement_date,
    m.post_id,
    p.name,
    m.product,
    sum(m.quantity)::bigint,
    sum(m.quantity * pr.refill_price)
  from public.movements m
  join public.posts p on p.id = m.post_id
  join public.products pr on pr.size = m.product
  where m.movement_type = 'sale'
    and (current_role in ('md', 'coo', 'accountant') or p.jurisdiction = current_jurisdiction)
    and (p_from is null or m.movement_date >= p_from)
    and (p_to is null or m.movement_date <= p_to)
  group by m.movement_date, m.post_id, p.name, m.product
  order by m.movement_date desc, p.name, m.product;
end;
$$;

create function public.build_daily_reports()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.reports (kind, post_id, report_date, payload)
  select
    'ops',
    p.id,
    current_date,
    jsonb_build_object(
      'stock', coalesce((
        select jsonb_agg(to_jsonb(s))
        from public.v_stock s where s.post_id = p.id
      ), '[]'::jsonb),
      'sales', coalesce((
        select jsonb_agg(to_jsonb(d))
        from public.v_sales_daily d
        where d.post_id = p.id and d.movement_date = current_date
      ), '[]'::jsonb),
      'reconciliation', coalesce((
        select jsonb_agg(to_jsonb(r))
        from public.v_reconciliation r where r.post_id = p.id
      ), '[]'::jsonb)
    )
  from public.posts p
  on conflict (kind, post_id, report_date) where post_id is not null
  do update set payload = excluded.payload, created_at = now();

  insert into public.reports (kind, post_id, report_date, payload)
  select
    'finance',
    null,
    current_date,
    jsonb_build_object(
      'margin', coalesce(jsonb_agg(to_jsonb(m)), '[]'::jsonb)
    )
  from public.v_margin_daily m
    where m.movement_date = current_date
    on conflict (kind, report_date) where post_id is null
    do update set payload = excluded.payload, created_at = now();
end;
$$;

alter table public.posts enable row level security;
alter table public.products enable row level security;
alter table public.product_costs enable row level security;
alter table public.user_profiles enable row level security;
alter table public.user_roles enable row level security;
alter table public.opening_stock enable row level security;
alter table public.movements enable row level security;
alter table public.stock_counts enable row level security;
alter table public.audit_log enable row level security;
alter table public.reports enable row level security;

create policy "Active users can read assigned posts"
on public.posts for select to authenticated
using (
  public.is_active_admin()
  or public.has_active_role('accountant')
  or public.can_access_post(id)
);

create policy "Admins can manage posts"
on public.posts for all to authenticated
using (public.is_active_admin())
with check (public.is_active_admin());

create policy "Active users can read product prices"
on public.products for select to authenticated
using (active and exists (
  select 1 from public.user_profiles p
  where p.user_id = (select auth.uid()) and p.is_active
));

create policy "Admins can manage product prices"
on public.products for all to authenticated
using (public.is_active_admin())
with check (public.is_active_admin());

create policy "Only MD and COO can read costs"
on public.product_costs for select to authenticated
using (public.is_active_admin());

create policy "Only MD and COO can manage costs"
on public.product_costs for all to authenticated
using (public.is_active_admin())
with check (public.is_active_admin());

create policy "Users can read own profile and admins can read all"
on public.user_profiles for select to authenticated
using (user_id = (select auth.uid()) or public.is_active_admin());

create policy "Users can read own role assignments and admins can read all"
on public.user_roles for select to authenticated
using (user_id = (select auth.uid()) or public.is_active_admin());

create policy "Authorized users can read opening stock"
on public.opening_stock for select to authenticated
using (
  public.is_active_admin()
  or public.has_active_role('accountant')
  or (
    public.can_access_post(post_id)
    and (
      public.has_active_role('branch_manager')
      or public.has_active_role('storekeeper')
    )
  )
);

create policy "Authorized users can read movements"
on public.movements for select to authenticated
using (
  public.is_active_admin()
  or public.has_active_role('accountant')
  or (
    public.can_access_post(post_id)
    and (public.has_active_role('branch_manager') or public.has_active_role('storekeeper'))
  )
  or (
    public.can_access_post(post_id)
    and public.has_active_role('sales_officer')
    and movement_type = 'sale'
  )
  or (
    created_by = (select auth.uid())
    and (public.has_active_role('route_sales') or public.has_active_role('truck_sales'))
  )
);

create policy "Operational staff can post valid movements"
on public.movements for insert to authenticated
with check (
  created_by = (select auth.uid())
  and (
    (
      public.has_active_role('storekeeper')
      and public.can_access_post(post_id)
      and movement_type in ('receipt', 'issue', 'transfer')
      and channel = 'depot'
    )
    or (
      public.has_active_role('sales_officer')
      and public.can_access_post(post_id)
      and movement_type = 'sale'
      and channel = 'depot'
    )
    or (
      public.has_active_role('route_sales')
      and public.can_access_post(post_id)
      and movement_type = 'sale'
      and channel = 'route'
    )
    or (
      public.has_active_role('truck_sales')
      and public.can_access_post(post_id)
      and movement_type = 'sale'
      and channel = 'truck'
    )
  )
);

create policy "Authorized users can read stock counts"
on public.stock_counts for select to authenticated
using (
  public.is_active_admin()
  or public.has_active_role('accountant')
  or (
    public.can_access_post(post_id)
    and (public.has_active_role('branch_manager') or public.has_active_role('storekeeper'))
  )
);

create policy "Branch managers and storekeepers can record counts"
on public.stock_counts for insert to authenticated
with check (
  counted_by = (select auth.uid())
  and public.can_access_post(post_id)
  and (public.has_active_role('branch_manager') or public.has_active_role('storekeeper'))
);

create policy "Only active admins can read audit log"
on public.audit_log for select to authenticated
using (public.is_active_admin());

create policy "Users can read authorized reports"
on public.reports for select to authenticated
using (
  (
    kind = 'ops'
    and (
      public.is_active_admin()
      or public.has_active_role('accountant')
      or (
        public.can_access_post(post_id)
        and (
          public.has_active_role('regional_manager')
          or public.has_active_role('branch_manager')
          or public.has_active_role('storekeeper')
        )
      )
    )
  )
  or (kind = 'finance' and public.is_active_admin())
);

revoke all on public.posts, public.products, public.product_costs,
  public.user_profiles, public.user_roles, public.opening_stock, public.movements,
  public.stock_counts, public.audit_log, public.reports
from anon, authenticated;

grant select on public.posts, public.products, public.user_profiles, public.user_roles,
  public.product_costs, public.opening_stock, public.movements, public.stock_counts,
  public.audit_log, public.reports, public.v_stock, public.v_sales_daily,
  public.v_margin_daily, public.v_reconciliation to authenticated;
grant insert (post_id, product, movement_type, quantity, party, movement_date, channel)
  on public.movements to authenticated;
grant insert (post_id, product, count_date, quantity)
  on public.stock_counts to authenticated;
grant insert, update, delete on public.posts, public.products, public.product_costs
  to authenticated;
grant all on public.posts, public.products, public.product_costs, public.user_profiles,
  public.user_roles, public.opening_stock, public.movements, public.stock_counts,
  public.audit_log, public.reports to service_role;
grant usage, select on all sequences in schema public to service_role;
grant usage on type public.app_role, public.movement_type to authenticated, service_role;

revoke all on function public.has_active_role(public.app_role) from public, anon;
revoke all on function public.is_active_admin() from public, anon;
revoke all on function public.can_access_post(text) from public, anon;
revoke all on function public.block_negative_stock() from public, anon, authenticated;
revoke all on function public.movements_immutable() from public, anon, authenticated;
revoke all on function public.write_audit_log() from public, anon, authenticated;
revoke all on function public.handle_new_auth_user() from public, anon, authenticated;
revoke all on function public.guard_last_active_admin() from public, anon, authenticated;
revoke all on function public.build_daily_reports() from public, anon, authenticated;
revoke all on function public.get_sales_report(date, date) from public, anon;

grant execute on function public.has_active_role(public.app_role) to authenticated;
grant execute on function public.is_active_admin() to authenticated;
grant execute on function public.can_access_post(text) to authenticated;
grant execute on function public.assign_role(uuid, public.app_role, text, text) to authenticated;
grant execute on function public.switch_role(public.app_role) to authenticated;
grant execute on function public.build_daily_reports() to service_role;
grant execute on function public.get_sales_report(date, date) to authenticated;

revoke all on function public.assign_role(uuid, public.app_role, text, text) from public, anon;
revoke all on function public.switch_role(public.app_role) from public, anon;
