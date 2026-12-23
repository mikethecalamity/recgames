-- Scorecards can go out 5 or 10 minutes before the first game too
alter table leagues drop constraint leagues_scorecard_lead_check,
  add constraint leagues_scorecard_lead_check check (scorecard_lead in (0, 5, 10, 15, 30, 60, 120));
alter table events drop constraint events_scorecard_lead_check,
  add constraint events_scorecard_lead_check check (scorecard_lead in (0, 5, 10, 15, 30, 60, 120));
