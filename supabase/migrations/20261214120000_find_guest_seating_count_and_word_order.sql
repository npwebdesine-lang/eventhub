-- find_guest_seating: real tablemate count + names typed in any word order.
--
-- 1. tablemates_count. The function returns at most 8 tablemate names, and the
--    guest screen showed "ועוד X" as (names returned - names shown), so a table
--    of 22 read "ועוד 4" instead of "ועוד 18". The new column is the full number
--    of other guests at the table, without the LIMIT.
--
-- 2. Word order. "בראון איתן" now finds "איתן בראון":
--    - strong match also when the query's words, sorted, equal the name's
--      words (the part before " - "), sorted;
--    - partial match when every word of the query appears somewhere in the
--      name, in any order (was: the query as one contiguous substring, which
--      this includes). Still used only when there is no strong match and at
--      most 4 rows match.
--
-- Everything else is unchanged: normalization, the 2-character minimum, the
-- 8-row and 8-name limits, the returned columns and their order.
--
-- The return type gains a column, which CREATE OR REPLACE cannot do, so the
-- function is dropped and recreated inside one transaction: callers never see
-- it missing. Backward-compatible: the live frontend reads columns by name and
-- ignores the new one.

begin;

drop function if exists public.find_guest_seating(uuid, text);

create function public.find_guest_seating(p_event_id uuid, p_query text)
returns table (
  guest_id         uuid,
  display_name     text,
  table_number     text,
  tablemates       text[],
  tablemates_count integer
)
language plpgsql
stable
security definer
set search_path to ''
as $function$
#variable_conflict use_column
declare
  v_query  text := lower(regexp_replace(
    translate(btrim(coalesce(p_query, '')), '–—', '--'), '\s+', ' ', 'g'));
  v_words  text[];
  v_sorted text;
begin
  if p_event_id is null or char_length(v_query) < 2 then
    return;
  end if;

  v_words  := string_to_array(v_query, ' ');
  v_sorted := (select string_agg(w, ' ' order by w) from unnest(v_words) w);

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
     where n.norm = v_query
        or n.base = v_query
        or (select string_agg(w, ' ' order by w)
              from unnest(string_to_array(n.base, ' ')) w) = v_sorted
  ),
  partial as (
    select n.id, n.guest_name, n.table_number, n.created_at
      from named n
     where not exists (
       select 1 from unnest(v_words) w where strpos(n.norm, w) = 0
     )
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
         ), '{}'::text[]),
         (select count(*)::integer
            from public.seating o
           where o.event_id = p_event_id
             and o.table_number = p.table_number
             and o.id <> p.id)
    from picked p
   order by p.created_at, p.guest_name
   limit 8;
end;
$function$;

revoke all on function public.find_guest_seating(uuid, text) from public;
grant execute on function public.find_guest_seating(uuid, text) to anon, authenticated;

commit;
