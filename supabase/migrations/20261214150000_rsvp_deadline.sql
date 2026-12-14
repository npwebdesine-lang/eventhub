-- מועד סגירת אישורי הגעה (events.rsvp_deadline).
--
-- NULL = אין הגבלה. כש-now() > rsvp_deadline, כל נתיב כתיבה ציבורי של אישור
-- הגעה נדחה עם 'RSVP_CLOSED':
--   rsvp_respond, rsvp_self_register, rsvp_add_companion, rsvp_remove_companion
--   ו-INSERT ישיר לטבלה הישנה rsvps (policy rsvps_insert_public).
--
-- עריכות המנהל לא עוברות ב-RPC האלה (כתיבה ישירה ל-event_guests תחת
-- owns_event), ולכן הנעילה לא חוסמת את בעלי האירוע.
--
-- גופי הפונקציות הועתקו מההגדרה החיה (pg_get_functiondef, 2026-12-14); השינוי
-- היחיד בכל אחת הוא בדיקת rsvp_is_open. create or replace שומר את ה-GRANTים.
--
-- תואם לאחור: הפרונט הקיים לא שולח את העמודה, ואירוע בלי מועד ממשיך כרגיל.
-- טלפון ליצירת קשר נשמר ב-design_config.contact_phone — בלי שינוי סכמה.

alter table public.events
  add column if not exists rsvp_deadline timestamptz;

comment on column public.events.rsvp_deadline is
  'Online RSVP closes when now() > rsvp_deadline. NULL = no limit.';

-- ---------------------------------------------------------------------------
-- עזר: האם אישורי ההגעה לאירוע עדיין פתוחים.
-- security invoker: events קריא לכולם (events_select_public), ו-anon צריך
-- EXECUTE בשביל ה-policy על rsvps. חושף רק מה שהעמודה עצמה כבר חושפת.
-- ---------------------------------------------------------------------------
create or replace function public.rsvp_is_open(p_event_id uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select not exists (
    select 1
      from public.events e
     where e.id = p_event_id
       and e.rsvp_deadline is not null
       and now() > e.rsvp_deadline
  );
$$;

grant execute on function public.rsvp_is_open(uuid) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- rsvp_respond
-- ---------------------------------------------------------------------------
create or replace function public.rsvp_respond(
  p_guest_id uuid,
  p_status text,
  p_guests_count integer default null::integer,
  p_notes text default null::text,
  p_dietary text default null::text,
  p_under_5_count integer default null::integer
)
returns table(guest_name text, status text, guests_count integer, under_5_count integer, notes text, dietary text, event_id uuid, event_name text, event_date date, design_config jsonb)
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_event_id uuid;
begin
  if p_status is null or p_status not in ('confirmed','canceled','pending') then
    raise exception 'invalid_status';
  end if;

  if p_guests_count is not null and (p_guests_count < 0 or p_guests_count > 20) then
    raise exception 'invalid_guests_count';
  end if;

  if p_under_5_count is not null and (p_under_5_count < 0 or p_under_5_count > 20) then
    raise exception 'invalid_under_5_count';
  end if;

  if p_notes is not null and char_length(p_notes) > 500 then
    raise exception 'invalid_notes';
  end if;

  if p_dietary is not null
     and p_dietary not in ('regular','vegetarian','vegan','gluten_free','kids','under_5') then
    raise exception 'invalid_dietary';
  end if;

  select g.event_id into v_event_id
    from public.event_guests g where g.id = p_guest_id;

  if v_event_id is null then
    raise exception 'guest_not_found';
  end if;

  if not public.rsvp_is_open(v_event_id) then
    raise exception 'RSVP_CLOSED';
  end if;

  update public.event_guests g
     set status        = p_status,
         guests_count  = coalesce(p_guests_count, g.guests_count),
         under_5_count = coalesce(p_under_5_count, g.under_5_count),
         notes         = coalesce(p_notes, g.notes),
         dietary       = coalesce(p_dietary, g.dietary),
         responded_at  = now()
   where g.id = p_guest_id;

  if not found then
    raise exception 'guest_not_found';
  end if;

  return query
    select g.guest_name, g.status, g.guests_count, g.under_5_count, g.notes,
           g.dietary, e.id, e.name, e.event_date, e.design_config
      from public.event_guests g
      join public.events e on e.id = g.event_id
     where g.id = p_guest_id;
end;
$function$;

-- ---------------------------------------------------------------------------
-- rsvp_self_register
-- ---------------------------------------------------------------------------
create or replace function public.rsvp_self_register(
  p_event_id uuid,
  p_phone text,
  p_guests jsonb,
  p_notes text default null::text,
  p_under_5_count integer default 0,
  p_status text default 'confirmed'::text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_primary_id uuid;
  v_id         uuid;
  v_count      integer;
  v_matched    integer;
  v_under_5    integer := coalesce(p_under_5_count, 0);
  v_status     text    := coalesce(p_status, 'confirmed');
  v_phone      text;
  v_phone_key  text;
  v_notes      text;
  v_guest      jsonb;
  v_name       text;
  v_dietary    text;
  v_index      integer := 0;
begin
  -- 'pending' is not a response, so a self-registration cannot write it.
  if v_status not in ('confirmed', 'canceled') then
    raise exception 'invalid_status';
  end if;

  if p_guests is null or jsonb_typeof(p_guests) <> 'array' then
    raise exception 'invalid_guests';
  end if;

  v_count := jsonb_array_length(p_guests);
  if v_count < 1 or v_count > 20 then
    raise exception 'invalid_guests_count';
  end if;
  -- A decline speaks for one person only.
  if v_status = 'canceled' and v_count <> 1 then
    raise exception 'invalid_guests_count';
  end if;

  if v_under_5 < 0 or v_under_5 > 20 then
    raise exception 'invalid_under_5_count';
  end if;

  if p_phone is not null and p_phone <> ''
     and p_phone !~ '^[0-9+\-\s]{7,15}$' then
    raise exception 'invalid_phone';
  end if;
  v_phone := nullif(trim(coalesce(p_phone, '')), '');
  v_phone_key := public.normalize_guest_phone(v_phone);

  if not exists (select 1 from public.events e where e.id = p_event_id) then
    raise exception 'event_not_found';
  end if;

  if not public.rsvp_is_open(p_event_id) then
    raise exception 'RSVP_CLOSED';
  end if;

  v_notes := nullif(trim(coalesce(p_notes, '')), '');
  if v_notes is not null and char_length(v_notes) > 500 then
    v_notes := left(v_notes, 500);
  end if;

  -- Decline of an existing guest: update in place (see header).
  if v_status = 'canceled' and v_phone_key is not null then
    v_name := trim(coalesce(p_guests -> 0 ->> 'name', ''));
    if char_length(v_name) < 1 or char_length(v_name) > 100 then
      raise exception 'invalid_guest_name';
    end if;

    -- Only rows still waiting for an answer ('pending'). A row that already
    -- holds a response is never overwritten from the public link: the decline
    -- falls through to a new row and the host sees both.
    with matched as (
      update public.event_guests g
         set status       = 'canceled',
             notes        = case
                              when v_notes is null then g.notes
                              when g.notes is null then v_notes
                              else left(g.notes || E'\n' || v_notes, 500)
                            end,
             responded_at = now()
       where g.event_id = p_event_id
         and g.status = 'pending'
         and public.normalize_guest_phone(g.phone) = v_phone_key
         and regexp_replace(lower(trim(g.guest_name)), '\s+', ' ', 'g')
           = regexp_replace(lower(v_name), '\s+', ' ', 'g')
      returning g.id
    )
    select count(*) into v_matched from matched;

    -- Deliberately returns NULL, not the matched id: a guest's id is the key
    -- inside their personal /r/ magic link, so returning it would hand that
    -- link to anyone who knows the guest's name and phone.
    if v_matched > 0 then
      return null;
    end if;
  end if;

  for v_guest in select * from jsonb_array_elements(p_guests)
  loop
    v_name := trim(coalesce(v_guest ->> 'name', ''));
    -- Nobody is eating, so a decline ignores any dietary value sent.
    v_dietary := case
      when v_status = 'canceled' then 'regular'
      else coalesce(nullif(v_guest ->> 'dietary', ''), 'regular')
    end;

    if char_length(v_name) < 1 or char_length(v_name) > 100 then
      raise exception 'invalid_guest_name';
    end if;
    if v_dietary not in ('regular','vegetarian','vegan','gluten_free','kids','under_5') then
      raise exception 'invalid_dietary';
    end if;
    if v_index = 0 and v_dietary = 'under_5' then
      raise exception 'invalid_dietary';
    end if;

    insert into public.event_guests
      (event_id, guest_name, phone, status, guests_count, under_5_count,
       notes, dietary, responded_at)
    values
      (p_event_id, v_name, v_phone, v_status, 1,
       case when v_index = 0 and v_status = 'confirmed' then v_under_5 else 0 end,
       case when v_index = 0 then v_notes else null end,
       v_dietary, now())
    returning id into v_id;

    if v_index = 0 then
      v_primary_id := v_id;
    end if;
    v_index := v_index + 1;
  end loop;

  -- A decline returns NULL on BOTH paths (update above, insert here), so a
  -- caller cannot use the return value to learn whether a name+phone belongs
  -- to a pending invitee. Confirmations still return their own new row's id.
  if v_status = 'canceled' then
    return null;
  end if;
  return v_primary_id;
end;
$function$;

-- ---------------------------------------------------------------------------
-- rsvp_add_companion
-- ---------------------------------------------------------------------------
create or replace function public.rsvp_add_companion(
  p_primary_guest_id uuid,
  p_guest_name text,
  p_dietary text default 'regular'::text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_event_id  uuid;
  v_phone     text;
  v_phone_key text;
  v_size      integer;
  v_id        uuid;
  v_name      text := trim(coalesce(p_guest_name, ''));
begin
  select g.event_id, g.phone, public.normalize_guest_phone(g.phone)
    into v_event_id, v_phone, v_phone_key
    from public.event_guests g where g.id = p_primary_guest_id;

  if v_event_id is null then
    raise exception 'guest_not_found';
  end if;

  if not public.rsvp_is_open(v_event_id) then
    raise exception 'RSVP_CLOSED';
  end if;

  if v_phone_key is null then
    raise exception 'primary_has_no_phone';
  end if;

  if char_length(v_name) < 1 or char_length(v_name) > 100 then
    raise exception 'invalid_guest_name';
  end if;

  if coalesce(p_dietary,'regular')
       not in ('regular','vegetarian','vegan','gluten_free','kids','under_5') then
    raise exception 'invalid_dietary';
  end if;

  select count(*) into v_size
    from public.event_guests g
   where g.event_id = v_event_id
     and public.normalize_guest_phone(g.phone) = v_phone_key;
  if v_size >= 20 then
    raise exception 'invalid_guests_count';
  end if;

  insert into public.event_guests
    (event_id, guest_name, phone, status, guests_count, dietary, responded_at)
  values
    (v_event_id, v_name, v_phone, 'confirmed', 1,
     coalesce(p_dietary,'regular'), now())
  returning id into v_id;

  return v_id;
end;
$function$;

-- ---------------------------------------------------------------------------
-- rsvp_remove_companion
-- ---------------------------------------------------------------------------
create or replace function public.rsvp_remove_companion(
  p_primary_guest_id uuid,
  p_companion_id uuid
)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_event_id  uuid;
  v_phone_key text;
begin
  if p_primary_guest_id = p_companion_id then
    raise exception 'cannot_remove_primary';
  end if;

  select g.event_id, public.normalize_guest_phone(g.phone)
    into v_event_id, v_phone_key
    from public.event_guests g where g.id = p_primary_guest_id;

  if v_event_id is null then
    raise exception 'guest_not_found';
  end if;

  if not public.rsvp_is_open(v_event_id) then
    raise exception 'RSVP_CLOSED';
  end if;

  if v_phone_key is null then
    raise exception 'primary_has_no_phone';
  end if;

  delete from public.event_guests g
   where g.id = p_companion_id
     and g.event_id = v_event_id
     and public.normalize_guest_phone(g.phone) = v_phone_key;

  if not found then
    raise exception 'guest_not_found';
  end if;
end;
$function$;

-- ---------------------------------------------------------------------------
-- הטבלה הישנה rsvps: INSERT ציבורי ישיר (WITH CHECK true). ALTER ולא
-- DROP/CREATE — ה-policy נשאר באותו שם ובאותם תפקידים.
-- ---------------------------------------------------------------------------
alter policy rsvps_insert_public on public.rsvps
  with check (public.rsvp_is_open(event_id));
