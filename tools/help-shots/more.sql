-- What the imported season doesn't have: a ref's link and a score saved from it, a dispute, colors, pages and brackets
insert into access_links (token,kind,event_id,official_id,plays_on)
  select 'local-test-ref-link-000000000001','ref',e.id,o.id,'2026-12-22' from events e, officials o join players p on p.id=o.player_id where p.first_name='Theo';
select set_config('request.jwt.claims', '{"role":"service_role"}', false);
select save_match_result(id,'[{"home":25,"away":21},{"home":18,"away":25},{"home":25,"away":17}]', p_link => (select id from access_links)) from matches m
  where status='scheduled' and starts_at<'2026-12-24';
update teams t set color=c.color from (values ('Net Gains','#0ea5e9'),('Sand Witches','#f59e0b'),('Block Party','#ef4444'),('Dig Deep','#84cc16'),('Set Phasers','#a855f7'),('Bump in the Night','#64748b'),('Ace Ventures','#14b8a6'),('Libero Arts','#ec4899')) c(n,color) where t.name=c.n;
update leagues set scorecards_auto=true; update events set scorecards_auto=true, show_captains=true;
insert into org_pages (org_id,slug,title,body,sort_order) select id,'rules','Rules','<p>Six on the court, win by two.</p>',0 from organizations;
insert into org_pages (org_id,slug,title,body,sort_order) select id,'champions','Past champions','<p>Fall 2026: Net Gains</p>',1 from organizations;
insert into score_disputes (match_id,sets,name,note,was) select m.id,'[{"home":25,"away":21},{"home":18,"away":25},{"home":23,"away":25}]','Casey Okafor','We won the third set 25-23',jsonb_build_object('status','final','sets',(select jsonb_agg(jsonb_build_object('home',home_points,'away',away_points) order by set_number) from match_sets where match_id=m.id),'forfeit',null) from matches m join teams h on h.id=m.home_team_id join teams a on a.id=m.away_team_id where h.name='Sand Witches' and a.name='Libero Arts' and m.status='final';
update leagues set team_count=8, playoffs='[{"key":"gold","kind":"single","name":"Gold","size":4,"reset":false,"seeds":[{"kind":"seed","seed":1},{"kind":"seed","seed":2},{"kind":"seed","seed":3},{"kind":"seed","seed":4}],"format":{"all":{"kind":"best_of","sets":3}},"schedule":{"dates":[],"startTime":"18:00","minutesPerSet":30},"thirdPlace":false},{"key":"silver","kind":"single","name":"Silver","size":4,"reset":false,"seeds":[{"kind":"seed","seed":5},{"kind":"seed","seed":6},{"kind":"seed","seed":7},{"kind":"seed","seed":8}],"format":{"all":{"kind":"best_of","sets":3}},"schedule":{"dates":[],"startTime":"18:00","minutesPerSet":30},"thirdPlace":false}]';
alter role anon login;
create role authenticator login noinherit;
grant anon, authenticated, service_role to authenticator;
