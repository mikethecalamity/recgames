-- A single-score game by quarter, half, period or inning: [[home, away], …], adding up to the final score. A final score
-- changed later leaves it as it was; the app shows it only while it still adds up.
alter table leagues add column period_scores boolean not null default false;
grant update (period_scores) on leagues to authenticated;
alter table matches add column periods jsonb;

create function public.save_match_periods(p_match uuid, p_periods jsonb) returns void
language plpgsql security definer set search_path = public, private as $$
declare
  m matches;
  lg uuid;
  final match_sets;
begin
  select * into m from matches where id = p_match for update;
  select e.league_id into lg from events e where e.id = m.event_id;
  if lg is null or not (is_league_admin(lg) or is_service_role()) then
    raise exception 'Only league admins can change this' using errcode = '42501';
  end if;
  if p_periods is not null then
    if jsonb_typeof(p_periods) <> 'array' or jsonb_array_length(p_periods) not between 1 and 30
      or exists (select 1 from jsonb_array_elements(p_periods) p
                 where p::text !~ '^\[[0-9]{1,3}, [0-9]{1,3}\]$') then
      raise exception 'Bad scores' using errcode = '22023';
    end if;
    select * into final from match_sets where match_id = p_match and set_number = 1;
    if m.status <> 'final' or m.sets <> 1 or final.match_id is null then
      raise exception 'Enter the final score first.' using errcode = '55000';
    end if;
    if (select (sum((p ->> 0)::int), sum((p ->> 1)::int)) is distinct from (final.home_points::bigint, final.away_points::bigint)
        from jsonb_array_elements(p_periods) p) then
      raise exception 'Those don''t add up to the final score.' using errcode = '55000';
    end if;
  end if;
  update matches set periods = p_periods, updated_at = now() where id = p_match;
end;
$$;
revoke all on function public.save_match_periods(uuid, jsonb) from public, anon;
grant execute on function public.save_match_periods(uuid, jsonb) to authenticated, service_role;
