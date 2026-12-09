-- ════════════════════════════════════════════════════════════════════════════════════════════
--  Keg Lords: Supabase schema for a private crew.
--
--  How to run: Supabase dashboard → SQL Editor → New query → paste this whole file → Run.
--  It is safe to run again (it drops and recreates the game's functions and policies).
--
--  Identity: every device signs in with Supabase *anonymous sign-ins* (Authentication →
--  Sign In / Providers → "Allow anonymous sign-ins"). captains.device_token = auth.uid(), and
--  Row Level Security only ever shows a device the rows of its own guild.
--
--  Shared money is never written directly by clients: sales, hideout upgrades, wreck salvage,
--  crew assists and Savior's Cuts all go through the SECURITY DEFINER functions at the bottom,
--  which run atomically on the server.
-- ════════════════════════════════════════════════════════════════════════════════════════════

create extension if not exists pgcrypto;

-- ───────────────────────────── Tables ─────────────────────────────

create table if not exists public.guilds (
  id               uuid primary key default gen_random_uuid(),
  name             text not null check (char_length(name) between 1 and 40),
  invite_code      text not null unique check (invite_code ~ '^[A-Z2-9]{6}$'),
  home_outpost_id  text not null default 'guild_arena_k11',
  treasury_gold    bigint not null default 0 check (treasury_gold >= 0),
  hideout_upgrades jsonb not null default '{"tavern":1,"drydock":1,"beacon":1,"armory":1,"menagerie":0}'::jsonb,
  created_at       timestamptz not null default now()
);

create table if not exists public.captains (
  id               uuid primary key default gen_random_uuid(),
  guild_id         uuid references public.guilds(id) on delete set null,
  device_token     text not null unique default (auth.uid())::text,
  name             text not null default 'Captain' check (char_length(name) between 1 and 24),
  gold             bigint not null default 0,
  reputation       jsonb not null default '{}'::jsonb,
  active_ship_type text not null default 'sloop',
  ship_name        text not null default 'Unnamed Sloop',
  ship_cosmetics   jsonb not null default '{}'::jsonb,
  lantern_flame    text not null default 'amber',
  emissary_flag    jsonb,                          -- company id as a JSON string, or null
  pet              text,
  x                double precision not null default 0,
  z                double precision not null default 0,
  heading          double precision not null default 0,
  sail_pace        text,
  hull_hp          integer,
  distress_state   jsonb,                          -- {"status":"distressed","grace_until":<ms>} or null
  docked_at        text,
  is_online        boolean not null default false,
  last_seen_at     timestamptz not null default now()
);
create index if not exists captains_guild_idx on public.captains (guild_id);

create table if not exists public.active_voyages (
  id            uuid primary key default gen_random_uuid(),
  captain_id    uuid not null unique references public.captains(id) on delete cascade,
  guild_id      uuid not null references public.guilds(id) on delete cascade,
  waypoints     jsonb not null default '[]'::jsonb,
  departed_at   timestamptz not null default now(),
  eta_at        timestamptz,
  loot_on_board jsonb not null default '[]'::jsonb,
  kegs_on_board jsonb not null default '[]'::jsonb,
  assisted_by   jsonb not null default '[]'::jsonb,   -- captain ids (max 3) who helped on this voyage
  status        text not null default 'sailing',
  pace          text,
  plan          jsonb,                                -- timestamped checkpoints → crewmates interpolate exactly
  updated_at    timestamptz not null default now()
);
create index if not exists active_voyages_guild_idx on public.active_voyages (guild_id);

create table if not exists public.floating_wrecks (
  id              uuid primary key default gen_random_uuid(),
  guild_id        uuid not null references public.guilds(id) on delete cascade,
  dropped_by_name text not null,
  x               double precision not null,
  z               double precision not null,
  loot            jsonb not null default '[]'::jsonb,
  expires_at      timestamptz not null default (now() + interval '2 hours'),
  created_at      timestamptz not null default now()
);
create index if not exists floating_wrecks_guild_idx on public.floating_wrecks (guild_id, expires_at);

create table if not exists public.guild_logs (
  id           uuid primary key default gen_random_uuid(),
  guild_id     uuid not null references public.guilds(id) on delete cascade,
  captain_name text not null,
  event_type   text not null,
  message      text not null check (char_length(message) <= 400),
  gold_delta   integer not null default 0,
  created_at   timestamptz not null default now()
);
create index if not exists guild_logs_guild_idx on public.guild_logs (guild_id, created_at desc);

-- Crewmate → captain effects (assists while boarded, Savior's Cuts). The target device applies
-- and deletes them, so help still lands if the target's phone was closed at the time.
create table if not exists public.crew_actions (
  id                uuid primary key default gen_random_uuid(),
  guild_id          uuid not null references public.guilds(id) on delete cascade,
  target_captain_id uuid not null references public.captains(id) on delete cascade,
  actor_captain_id  uuid references public.captains(id) on delete set null,
  actor_name        text not null,
  kind              text not null check (kind in ('steer','trim','plank','bail','feed','cannon','keg_drop','savior_cut')),
  payload           jsonb not null default '{}'::jsonb,
  created_at        timestamptz not null default now()
);
create index if not exists crew_actions_target_idx on public.crew_actions (target_captain_id, created_at);

-- ───────────────────────────── Helpers ─────────────────────────────

create or replace function public.my_captain_id() returns uuid
language sql stable security definer set search_path = public as $$
  select id from public.captains where device_token = (auth.uid())::text
$$;

create or replace function public.my_guild_id() returns uuid
language sql stable security definer set search_path = public as $$
  select guild_id from public.captains where device_token = (auth.uid())::text
$$;

create or replace function public.new_invite_code() returns text
language plpgsql volatile set search_path = public as $$
declare
  alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';   -- no 0/O/1/I confusion
  code text;
begin
  loop
    code := '';
    for i in 1..6 loop
      code := code || substr(alphabet, 1 + floor(random() * length(alphabet))::int, 1);
    end loop;
    exit when not exists (select 1 from public.guilds where invite_code = code);
  end loop;
  return code;
end $$;

-- ───────────────────────────── Row Level Security ─────────────────────────────

alter table public.guilds          enable row level security;
alter table public.captains        enable row level security;
alter table public.active_voyages  enable row level security;
alter table public.floating_wrecks enable row level security;
alter table public.guild_logs      enable row level security;
alter table public.crew_actions    enable row level security;

drop policy if exists guilds_read on public.guilds;
create policy guilds_read on public.guilds for select to authenticated
  using (id = public.my_guild_id());
-- no insert/update/delete policies: guilds change only through the functions below

drop policy if exists captains_read on public.captains;
create policy captains_read on public.captains for select to authenticated
  using (device_token = (auth.uid())::text or (guild_id is not null and guild_id = public.my_guild_id()));
drop policy if exists captains_insert_self on public.captains;
create policy captains_insert_self on public.captains for insert to authenticated
  with check (device_token = (auth.uid())::text and guild_id is null);
drop policy if exists captains_update_self on public.captains;
create policy captains_update_self on public.captains for update to authenticated
  using (device_token = (auth.uid())::text)
  with check (device_token = (auth.uid())::text and guild_id is not distinct from public.my_guild_id());

drop policy if exists voyages_read on public.active_voyages;
create policy voyages_read on public.active_voyages for select to authenticated
  using (guild_id = public.my_guild_id());
drop policy if exists voyages_write_own on public.active_voyages;
create policy voyages_write_own on public.active_voyages for all to authenticated
  using (captain_id = public.my_captain_id())
  with check (captain_id = public.my_captain_id() and guild_id = public.my_guild_id());

drop policy if exists wrecks_read on public.floating_wrecks;
create policy wrecks_read on public.floating_wrecks for select to authenticated
  using (guild_id = public.my_guild_id());
drop policy if exists wrecks_insert on public.floating_wrecks;
create policy wrecks_insert on public.floating_wrecks for insert to authenticated
  with check (guild_id = public.my_guild_id());

drop policy if exists logs_read on public.guild_logs;
create policy logs_read on public.guild_logs for select to authenticated
  using (guild_id = public.my_guild_id());
drop policy if exists logs_insert on public.guild_logs;
create policy logs_insert on public.guild_logs for insert to authenticated
  with check (guild_id = public.my_guild_id());

drop policy if exists actions_read_mine on public.crew_actions;
create policy actions_read_mine on public.crew_actions for select to authenticated
  using (target_captain_id = public.my_captain_id());
drop policy if exists actions_delete_mine on public.crew_actions;
create policy actions_delete_mine on public.crew_actions for delete to authenticated
  using (target_captain_id = public.my_captain_id());

-- ───────────────────────────── Game functions (atomic) ─────────────────────────────

create or replace function public.log_event(p_guild uuid, p_name text, p_type text, p_message text, p_gold integer default 0)
returns void language sql security definer set search_path = public as $$
  insert into public.guild_logs (guild_id, captain_name, event_type, message, gold_delta)
  values (p_guild, coalesce(p_name, 'Captain'), p_type, left(p_message, 400), coalesce(p_gold, 0));
$$;
revoke all on function public.log_event(uuid, text, text, text, integer) from public, anon, authenticated;

-- Make sure this device has a captain row (no guild yet). Returns it.
create or replace function public.ensure_captain(p_name text default 'Captain')
returns public.captains language plpgsql security definer set search_path = public as $$
declare c public.captains;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  insert into public.captains (device_token, name)
  values ((auth.uid())::text, coalesce(nullif(trim(p_name), ''), 'Captain'))
  on conflict (device_token) do nothing;
  select * into c from public.captains where device_token = (auth.uid())::text;
  return c;
end $$;

-- Found a guild. The founder's solo treasury and hideout carry over into it.
create or replace function public.create_guild(p_name text, p_captain_name text, p_treasury bigint default 0, p_upgrades jsonb default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare g public.guilds; c public.captains;
begin
  c := public.ensure_captain(p_captain_name);
  insert into public.guilds (name, invite_code, treasury_gold, hideout_upgrades)
  values (left(coalesce(nullif(trim(p_name), ''), 'Keg Lords'), 40), public.new_invite_code(),
          greatest(0, coalesce(p_treasury, 0)),
          coalesce(p_upgrades, '{"tavern":1,"drydock":1,"beacon":1,"armory":1,"menagerie":0}'::jsonb))
  returning * into g;
  update public.captains set guild_id = g.id, name = coalesce(nullif(trim(p_captain_name), ''), name), is_online = true, last_seen_at = now()
  where id = c.id returning * into c;
  perform public.log_event(g.id, c.name, 'guild', c.name || ' founded ' || g.name || '. Invite code: ' || g.invite_code);
  return jsonb_build_object('guild', to_jsonb(g), 'captain', to_jsonb(c));
end $$;

-- Join with a 6-character invite code (case-insensitive). A guild holds at most 4 captains.
create or replace function public.join_guild(p_code text, p_captain_name text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare g public.guilds; c public.captains; members int;
begin
  c := public.ensure_captain(p_captain_name);
  select * into g from public.guilds where invite_code = upper(trim(p_code)) for update;
  if not found then raise exception 'No guild has that invite code'; end if;
  select count(*) into members from public.captains where guild_id = g.id and id <> c.id;
  if members >= 4 then raise exception 'That crew is full (4 captains)'; end if;
  update public.captains set guild_id = g.id, name = coalesce(nullif(trim(p_captain_name), ''), name), is_online = true, last_seen_at = now()
  where id = c.id returning * into c;
  delete from public.active_voyages where captain_id = c.id;
  perform public.log_event(g.id, c.name, 'guild', c.name || ' signed the articles and joined the crew!');
  return jsonb_build_object('guild', to_jsonb(g), 'captain', to_jsonb(c));
end $$;

create or replace function public.leave_guild()
returns void language plpgsql security definer set search_path = public as $$
declare c public.captains;
begin
  select * into c from public.captains where device_token = (auth.uid())::text;
  if c.guild_id is null then return; end if;
  perform public.log_event(c.guild_id, c.name, 'guild', c.name || ' left the crew.');
  delete from public.active_voyages where captain_id = c.id;
  update public.captains set guild_id = null, is_online = false where id = c.id;
end $$;

-- A port sale: adds the guild's 30% to the shared treasury atomically, logs it, and mints each
-- helper's Savior's Cut as a crew_action for their device to bank.
-- p_saviors: [{"captain_id": "<uuid>", "amount": 123}, ...]
create or replace function public.record_sale(p_total integer, p_personal integer, p_guild_cut integer, p_message text, p_saviors jsonb default '[]'::jsonb)
returns public.guilds language plpgsql security definer set search_path = public as $$
declare c public.captains; g public.guilds; s jsonb;
begin
  select * into c from public.captains where device_token = (auth.uid())::text;
  if c.guild_id is null then raise exception 'not in a guild'; end if;
  if p_guild_cut < 0 or p_guild_cut > 1000000 then raise exception 'bad amount'; end if;
  update public.guilds set treasury_gold = treasury_gold + p_guild_cut where id = c.guild_id returning * into g;
  perform public.log_event(g.id, c.name, 'sale', p_message, p_guild_cut);
  for s in select * from jsonb_array_elements(coalesce(p_saviors, '[]'::jsonb)) loop
    if exists (select 1 from public.captains where id = (s->>'captain_id')::uuid and guild_id = g.id and id <> c.id) then
      insert into public.crew_actions (guild_id, target_captain_id, actor_captain_id, actor_name, kind, payload)
      values (g.id, (s->>'captain_id')::uuid, c.id, c.name, 'savior_cut',
              jsonb_build_object('amount', least(greatest((s->>'amount')::int, 0), 200000), 'total', p_total));
    end if;
  end loop;
  update public.active_voyages set assisted_by = '[]'::jsonb where captain_id = c.id;
  return g;
end $$;

-- Hideout upgrade paid from the shared treasury. p_expected_level guards against two crewmates
-- buying the same level at once; the treasury can never go negative.
create or replace function public.upgrade_hideout(p_wing text, p_expected_level integer, p_cost bigint, p_max_level integer)
returns public.guilds language plpgsql security definer set search_path = public as $$
declare c public.captains; g public.guilds; lvl int;
begin
  select * into c from public.captains where device_token = (auth.uid())::text;
  if c.guild_id is null then raise exception 'not in a guild'; end if;
  if p_wing not in ('tavern','drydock','beacon','armory','menagerie') then raise exception 'unknown wing'; end if;
  select * into g from public.guilds where id = c.guild_id for update;
  lvl := coalesce((g.hideout_upgrades->>p_wing)::int, 0);
  if lvl <> p_expected_level then raise exception 'A crewmate already upgraded that wing'; end if;
  if lvl >= p_max_level then raise exception 'Already at max level'; end if;
  if g.treasury_gold < p_cost or p_cost <= 0 then raise exception 'The treasury cannot afford it'; end if;
  update public.guilds
     set treasury_gold = treasury_gold - p_cost,
         hideout_upgrades = jsonb_set(hideout_upgrades, array[p_wing], to_jsonb(lvl + 1))
   where id = g.id returning * into g;
  perform public.log_event(g.id, c.name, 'upgrade', c.name || ' upgraded the ' || p_wing || ' to level ' || (lvl + 1) || '.', -p_cost::int);
  return g;
end $$;

-- Help a boarded crewmate: queue the effect for their device and stamp the helper onto their
-- voyage's assisted_by (distinct, max 3) for the Savior's Multiplier.
create or replace function public.crew_assist(p_target uuid, p_kind text, p_payload jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare me public.captains; t public.captains; helpers jsonb;
begin
  select * into me from public.captains where device_token = (auth.uid())::text;
  select * into t from public.captains where id = p_target;
  if me.guild_id is null or t.guild_id is distinct from me.guild_id or t.id = me.id then raise exception 'not a crewmate'; end if;
  if p_kind not in ('steer','trim','plank','bail','feed','cannon','keg_drop') then raise exception 'unknown assist'; end if;
  insert into public.crew_actions (guild_id, target_captain_id, actor_captain_id, actor_name, kind, payload)
  values (me.guild_id, t.id, me.id, me.name, p_kind, coalesce(p_payload, '{}'::jsonb));
  update public.active_voyages
     set assisted_by = case
           when assisted_by @> jsonb_build_array(me.id::text) or jsonb_array_length(assisted_by) >= 3 then assisted_by
           else assisted_by || jsonb_build_array(me.id::text) end,
         updated_at = now()
   where captain_id = t.id
   returning assisted_by into helpers;
  return jsonb_build_object('ok', true, 'assisted_by', coalesce(helpers, '[]'::jsonb));
end $$;

-- Salvage a crewmate's wreck: first harpoon wins, the wreck is gone for everyone.
create or replace function public.claim_wreck(p_wreck uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare me public.captains; w public.floating_wrecks;
begin
  select * into me from public.captains where device_token = (auth.uid())::text;
  delete from public.floating_wrecks
   where id = p_wreck and guild_id = me.guild_id and expires_at > now()
  returning * into w;
  if not found then raise exception 'That wreck has already sunk or been salvaged'; end if;
  perform public.log_event(w.guild_id, me.name, 'salvage', me.name || ' salvaged ' || jsonb_array_length(w.loot) || ' item(s) from ' || w.dropped_by_name || '''s wreck!');
  return w.loot;
end $$;

-- Housekeeping, called by clients now and then: wrecks sink for good after 2 hours.
create or replace function public.sweep_wrecks()
returns void language sql security definer set search_path = public as $$
  delete from public.floating_wrecks where expires_at <= now() and guild_id = public.my_guild_id();
$$;

grant execute on function public.my_captain_id(), public.my_guild_id(), public.ensure_captain(text),
  public.create_guild(text, text, bigint, jsonb), public.join_guild(text, text), public.leave_guild(),
  public.record_sale(integer, integer, integer, text, jsonb), public.upgrade_hideout(text, integer, bigint, integer),
  public.crew_assist(uuid, text, jsonb), public.claim_wreck(uuid), public.sweep_wrecks()
  to authenticated;
revoke execute on function public.new_invite_code() from public, anon;
-- Supabase grants new functions to the signed-out "anon" role by default; the game never needs that.
revoke execute on function public.my_captain_id(), public.my_guild_id(), public.ensure_captain(text),
  public.create_guild(text, text, bigint, jsonb), public.join_guild(text, text), public.leave_guild(),
  public.record_sale(integer, integer, integer, text, jsonb), public.upgrade_hideout(text, integer, bigint, integer),
  public.crew_assist(uuid, text, jsonb), public.claim_wreck(uuid), public.sweep_wrecks()
  from public, anon;

grant select, insert, update on public.captains to authenticated;
grant select on public.guilds to authenticated;
grant select, insert, update, delete on public.active_voyages to authenticated;
grant select, insert on public.floating_wrecks to authenticated;
grant select, insert on public.guild_logs to authenticated;
grant select, delete on public.crew_actions to authenticated;
-- Supabase also grants new tables to the signed-out "anon" role by default; take that away.
revoke all on public.guilds, public.captains, public.active_voyages, public.floating_wrecks, public.guild_logs, public.crew_actions from anon;

-- ───────────────────────────── Realtime ─────────────────────────────

alter table public.active_voyages  replica identity full;
alter table public.floating_wrecks replica identity full;
alter table public.crew_actions    replica identity full;

do $$
declare t text;
begin
  foreach t in array array['guilds','captains','active_voyages','floating_wrecks','guild_logs','crew_actions'] loop
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;
