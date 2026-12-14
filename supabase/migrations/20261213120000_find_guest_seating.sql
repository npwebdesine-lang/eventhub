-- Guest table lookup that copes with duplicate names.
--
-- The guest screen (Home.jsx) used to query public.seating directly: an exact
-- name match, else a partial match only when it was unique. Seating lists often
-- hold two guests with the same name, told apart by a note after a dash
-- ("הילה אביעד – אוהד ושרון אביעד" on table 14, "הילה אביעד – ערן והילה
-- אביעד" on table 3). A guest who typed "הילה אביעד" matched neither exactly
-- and two rows partially, so they got "table not found".
--
-- find_guest_seating returns every row that is the guest's name, so the screen
-- can show one card per match with its table and tablemates.
--
-- Matching (names normalized: trimmed, spaces collapsed, lower-cased, en/em
-- dashes read as "-"):
--   1. strong: the whole name equals the query, or the part before " - " does.
--   2. partial: the name contains the query; used only when there is no strong
--      match and at most 4 rows contain it (a vaguer query returns nothing
--      rather than a list of strangers).
-- Queries shorter than 2 characters return nothing. At most 8 rows.
--
-- Returns only display fields: the seating row id, the name as seated, the
-- table, and up to 8 other names at that table. public.seating has no private
-- columns, so nothing beyond what the table already shows is exposed.
--
-- Backward-compatible: new function only; safe before or after the frontend.

create or replace function public.find_guest_seating(p_event_id uuid, p_query text)
returns table (
  guest_id     uuid,
  display_name text,
  table_number text,
  tablemates   text[]
)
language plpgsql
stable
security definer
set search_path to ''
as $function$
#variable_conflict use_column
declare
  v_query text := lower(regexp_replace(
    translate(btrim(coalesce(p_query, '')), '–—', '--'), '\s+', ' ', 'g'));
  v_like  text;
begin
  if p_event_id is null or char_length(v_query) < 2 then
    return;
  end if;

  v_like := '%' || replace(replace(replace(v_query, '\', '\\'), '%', '\%'), '_', '\_') || '%';

  return query
  with seats as (
    select s.id, s.guest_name, s.table_number, s.created_at,
           lower(regexp_replace(
             translate(btrim(s.guest_name), '–—', '--'), '\s+', ' ', 'g')) as norm
      from public.seating s
     where s.event_id = p_event_id
  ),
  named as (
    select se.id, se.guest_name, se.table_number, se.created_at, se.norm,
           btrim(regexp_replace(se.norm, '\s-\s.*$', '')) as base
      from seats se
  ),
  strong as (
    select n.id, n.guest_name, n.table_number, n.created_at
      from named n
     where n.norm = v_query or n.base = v_query
  ),
  partial as (
    select n.id, n.guest_name, n.table_number, n.created_at
      from named n
     where n.norm like v_like
  ),
  picked as (
    select st.id, st.guest_name, st.table_number, st.created_at from strong st
    union all
    select pa.id, pa.guest_name, pa.table_number, pa.created_at
      from partial pa
     where not exists (select 1 from strong)
       and (select count(*) from partial) <= 4
  )
  select p.id,
         p.guest_name,
         p.table_number,
         coalesce((
           select array_agg(m.guest_name order by m.guest_name)
             from (
               select o.guest_name
                 from public.seating o
                where o.event_id = p_event_id
                  and o.table_number = p.table_number
                  and o.id <> p.id
                order by o.guest_name
                limit 8
             ) m
         ), '{}'::text[])
    from picked p
   order by p.created_at, p.guest_name
   limit 8;
end;
$function$;

revoke all on function public.find_guest_seating(uuid, text) from public;
grant execute on function public.find_guest_seating(uuid, text) to anon, authenticated;
