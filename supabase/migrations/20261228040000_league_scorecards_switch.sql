-- The league's Scorecards switch: whether new seasons start with automatic scorecards on. Each season keeps its own.
alter table leagues add column scorecards_auto boolean not null default false;
grant update (scorecards_auto) on leagues to authenticated;

create function private.start_scorecards() returns trigger language plpgsql security definer set search_path = public, private as $$
begin
  new.scorecards_auto := new.scorecards_auto or (select l.scorecards_auto from leagues l where l.id = new.league_id);
  return new;
end;
$$;
revoke all on function private.start_scorecards() from public, anon, authenticated;
create trigger start_scorecards before insert on events for each row execute function private.start_scorecards();
