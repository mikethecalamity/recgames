-- The scorecard timer runs every minute, and nearly always there's nothing to send. The database says whether anything could be
-- due, so the site is only called then, and only looks at those seasons (Mike, Dec 25: Vercel's free CPU time ran out).

-- One league's made-up time zone would make the check below fail for everyone, so there can't be one: this raises on it
alter table leagues add constraint leagues_timezone_real check ((timestamptz '2027-01-01 00:00+00' at time zone timezone) is not null);

-- The seasons with a scorecard or a reminder that could be due. Same times as src/lib/games/scorecard-send.ts (scorecards,
-- reminders, dueNow), without who gets one or whether it went already: it may name a season with nothing to send, never miss one.
create function public.scorecards_due(p_now timestamptz default now()) returns setof uuid
language sql stable security definer set search_path = public, private as $$
  select e.id
  from events e
  join seasons s on s.id = e.season_id
  join leagues l on l.id = e.league_id
  cross join lateral (select make_interval(mins => coalesce(e.scorecard_lead, l.scorecard_lead, 15)) as lead,
                             make_interval(hours => coalesce(e.scorecard_remind, l.scorecard_remind, 18)) as remind) c
  where e.scorecards_auto and s.archived_at is null and (
    -- A scorecard goes `lead` before a game with no result yet, up to two hours late
    exists (
      select 1 from matches m
      where m.event_id = e.id and m.status not in ('final', 'forfeit', 'cancelled', 'postponed')
        and m.home_team_id is not null and m.away_team_id is not null
        and m.starts_at between p_now + c.lead - interval '2 hours 1 minute' and p_now + c.lead + interval '1 minute'
    )
    -- A reminder goes `remind` after the last game of a night that still has one without a score, between 8 AM and 9 PM there
    or exists (
      select 1 from matches m
      cross join lateral (select (m.starts_at + c.remind) at time zone l.timezone as at) w
      cross join lateral (select case when w.at::time < '08:00' then w.at::date + time '08:00'
                                      when w.at::time >= '21:00' then w.at::date + 1 + time '08:00'
                                      else w.at end at time zone l.timezone as at) d
      where m.event_id = e.id and m.status not in ('cancelled', 'postponed')
        and m.home_team_id is not null and m.away_team_id is not null
        and d.at between p_now - interval '2 hours 1 minute' and p_now + interval '1 minute'
        and exists (
          select 1 from matches u
          where u.event_id = e.id and u.status not in ('final', 'forfeit', 'cancelled', 'postponed') and u.result_status <> 'confirmed'
            and u.home_team_id is not null and u.away_team_id is not null
            and u.starts_at between m.starts_at - interval '36 hours' and m.starts_at + interval '1 minute'
        )
    )
  );
$$;
revoke all on function public.scorecards_due(timestamptz) from public, anon, authenticated;
grant execute on function public.scorecards_due(timestamptz) to service_role;

-- The timer itself is set up by hand (docs/scores.md), so it may not be there. Its address and secret stay as they are.
do $$
declare
  job record;
begin
  if not exists (select 1 from pg_extension where extname = 'pg_cron') then return; end if;
  for job in execute $q$select jobid, command from cron.job where jobname = 'scorecards' and command not like '%scorecards_due%'$q$ loop
    execute 'select cron.alter_job(job_id := $1, command := $2)'
      using job.jobid, rtrim(job.command, E'; \n\r\t') || E'\n  where exists (select 1 from public.scorecards_due());';
  end loop;
end;
$$;
