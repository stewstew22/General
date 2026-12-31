-- Juntos: database for two people.
-- Paste this whole file into the Supabase SQL editor and press Run.
-- Running it again is safe: it keeps everything and refreshes the functions.
--
-- Love notes do not pile up. A note's words are erased the moment it is read.
--
-- How access works: the tables sit in a private schema that the web API cannot
-- see. The only way in is the functions at the bottom, and each one needs a
-- person's secret token. Only a hash of the token is stored.

create schema if not exists together;
revoke all on schema together from public;

create table if not exists together.couple (
  id         smallint primary key default 1 check (id = 1),
  start_date date not null,
  visit_date date,
  visit_note text check (char_length(visit_note) <= 80)
);

create table if not exists together.person (
  slot       smallint primary key check (slot in (1, 2)),
  name       text not null check (char_length(name) between 1 and 40),
  home       text not null check (home in ('PE', 'US')),
  token_hash bytea not null unique,
  miles      boolean not null default true,
  place      text check (char_length(place) <= 80),
  -- Two decimals is about 1 km. A finer position is never stored.
  lat        numeric(4, 2) check (lat between -90 and 90),
  lon        numeric(5, 2) check (lon between -180 and 180),
  place_kind text check (place_kind in ('city', 'shared')),
  place_at   timestamptz,
  heart_at   timestamptz
);

create table if not exists together.note (
  id         bigint generated always as identity primary key,
  slot       smallint not null references together.person (slot),
  body       text check (char_length(body) between 1 and 240),
  created_at timestamptz not null default now(),
  opened_at  timestamptz,
  -- Unread notes have words. Read ones never do.
  check ((body is null) = (opened_at is not null))
);

alter table together.couple enable row level security;
alter table together.person enable row level security;
alter table together.note   enable row level security;


-- Private helpers ------------------------------------------------------------

create or replace function together.new_token() returns text
language sql volatile set search_path = '' as $$
  select replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '')
$$;

create or replace function together.hash(p_token text) returns bytea
language sql immutable set search_path = '' as $$
  select sha256(convert_to(p_token, 'UTF8'))
$$;

-- Which of the two people holds this token. Stops everyone else.
create or replace function together.who(p_token text) returns smallint
language plpgsql stable set search_path = '' as $$
declare v_slot smallint;
begin
  select slot into v_slot from together.person
   where token_hash = together.hash(coalesce(p_token, ''));
  if v_slot is null then
    raise sqlstate 'PT401' using message = 'This link is not valid';
  end if;
  return v_slot;
end $$;

create or replace function together.ms(p_at timestamptz) returns bigint
language sql immutable set search_path = '' as $$
  select floor(extract(epoch from p_at) * 1000)::bigint
$$;

create or replace function together.person_json(p_slot smallint) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'slot', slot, 'name', name, 'home', home, 'miles', miles, 'place', place,
    'lat', lat, 'lon', lon, 'kind', place_kind, 'at', together.ms(place_at),
    'heart_at', together.ms(heart_at))
  from together.person where slot = p_slot
$$;

-- Notes from one person that are still unread, oldest first. Never the words.
create or replace function together.unread(p_slot smallint) returns jsonb
language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'at', together.ms(created_at)) order by id), '[]'::jsonb)
  from together.note where slot = p_slot and opened_at is null
$$;


-- Functions the app calls ------------------------------------------------------

-- Everything needed to draw the app or the widget.
create or replace function public.together_state(p_token text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_me   smallint := together.who(p_token);
  v_them smallint := 3 - v_me;
begin
  return (
    select jsonb_build_object(
      'me',         together.person_json(v_me),
      'them',       together.person_json(v_them),
      'start_date', c.start_date,
      'visit_date', c.visit_date,
      'visit_note', c.visit_note,
      'waiting',    together.unread(v_them),
      'sent',       together.unread(v_me),
      'opened_at',  (select together.ms(max(opened_at)) from together.note where slot = v_me))
    from together.couple c where c.id = 1);
end $$;

-- First run. Works once, then never again. One of you is from Peru, the other
-- from the USA, so p_home (yours) settles both.
create or replace function public.together_setup(
  p_name text, p_their_name text, p_home text, p_start_date date,
  p_miles boolean default true
) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_mine   text := together.new_token();
  v_theirs text := together.new_token();
begin
  insert into together.couple (id, start_date) values (1, p_start_date)
    on conflict (id) do nothing;
  if not found then
    raise sqlstate 'PT409' using message = 'Already set up';
  end if;
  insert into together.person (slot, name, home, token_hash, miles) values
    (1, trim(p_name), p_home, together.hash(v_mine), p_miles),
    (2, trim(p_their_name), case p_home when 'PE' then 'US' else 'PE' end,
     together.hash(v_theirs), p_miles);
  return jsonb_build_object('mine', v_mine, 'theirs', v_theirs);
end $$;

create or replace function public.together_send(p_token text, p_body text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare v_me smallint := together.who(p_token);
begin
  insert into together.note (slot, body) values (v_me, trim(p_body));
  return public.together_state(p_token);
end $$;

-- The words of one unread note, for the person it was sent to.
create or replace function public.together_read(p_token text, p_id bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_me smallint := together.who(p_token);
begin
  return (select jsonb_build_object('body', max(body)) from together.note
           where id = p_id and slot = 3 - v_me and opened_at is null);
end $$;

-- Erases a note once it has been read. Only the time it was opened stays, and
-- only for the latest one, so the sender can see that it arrived.
create or replace function public.together_fade(p_token text, p_id bigint) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare v_me smallint := together.who(p_token);
begin
  update together.note set body = null, opened_at = now()
   where id = p_id and slot = 3 - v_me and opened_at is null;
  if found then
    delete from together.note where slot = 3 - v_me and opened_at is not null and id <> p_id;
  end if;
  return public.together_state(p_token);
end $$;

-- Takes back your own note, if it has not been read yet.
create or replace function public.together_take_back(p_token text, p_id bigint) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare v_me smallint := together.who(p_token);
begin
  delete from together.note where id = p_id and slot = v_me and opened_at is null;
  return public.together_state(p_token);
end $$;

-- "Thinking of you". Only the time of the latest heart is kept.
create or replace function public.together_heart(p_token text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare v_me smallint := together.who(p_token);
begin
  update together.person set heart_at = now() where slot = v_me;
  return public.together_state(p_token);
end $$;

create or replace function public.together_settings(
  p_token text, p_name text, p_home text, p_miles boolean, p_start_date date,
  p_visit_date date default null, p_visit_note text default null
) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare v_me smallint := together.who(p_token);
begin
  update together.person set name = trim(p_name), home = p_home, miles = p_miles where slot = v_me;
  -- One of you from each country, always.
  update together.person set home = case p_home when 'PE' then 'US' else 'PE' end where slot <> v_me;
  update together.couple
     set start_date = p_start_date,
         visit_date = p_visit_date,
         visit_note = nullif(trim(p_visit_note), '')
   where id = 1;
  return public.together_state(p_token);
end $$;

create or replace function public.together_place(
  p_token text, p_place text, p_lat double precision, p_lon double precision, p_kind text
) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare v_me smallint := together.who(p_token);
begin
  update together.person
     set place = trim(p_place), lat = p_lat, lon = p_lon,
         place_kind = p_kind, place_at = now()
   where slot = v_me;
  return public.together_state(p_token);
end $$;

-- Makes a fresh link for the other person. Their old link stops working.
create or replace function public.together_new_link(p_token text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_me     smallint := together.who(p_token);
  v_theirs text := together.new_token();
begin
  update together.person set token_hash = together.hash(v_theirs) where slot = 3 - v_me;
  return jsonb_build_object('theirs', v_theirs);
end $$;


-- Permissions ------------------------------------------------------------------

revoke execute on all functions in schema together from public;

do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p
            where p.pronamespace = 'public'::regnamespace
              and p.proname in ('together_state', 'together_setup', 'together_send',
                                'together_read', 'together_fade', 'together_take_back',
                                'together_heart', 'together_settings',
                                'together_place', 'together_new_link')
  loop
    execute format('revoke execute on function %s from public', f);
    execute format('grant execute on function %s to anon', f);
  end loop;
end $$;

-- Tell the web API about the new functions right away.
notify pgrst, 'reload schema';
