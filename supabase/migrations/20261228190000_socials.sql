-- An organization's Facebook, Instagram and TikTok handles, linked at the bottom of its public pages (Mike, Dec 23). A handle, never
-- an address: src/lib/socials.ts puts the site in front, and the check keeps it a plain path there.
alter table organizations
  add column facebook text check (facebook ~ '^(profile\.php\?id=[0-9]+|[A-Za-z0-9][A-Za-z0-9.-]*(/[A-Za-z0-9_%-][A-Za-z0-9._%-]*){0,2})$' and length(facebook) <= 100),
  add column instagram text check (instagram ~ '^[A-Za-z0-9._]{1,30}$'),
  add column tiktok text check (tiktok ~ '^[A-Za-z0-9._]{1,24}$');
grant update (facebook, instagram, tiktok) on organizations to authenticated;
