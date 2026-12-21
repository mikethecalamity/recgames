-- "Either" is gone: Phone or Email alone covers it (Mike, Dec 22). New organizations start on Phone, like RecDraft.
update organizations set contact_rule = 'phone' where contact_rule = 'either';
alter table organizations alter column contact_rule set default 'phone';
alter table organizations add constraint organizations_contact_rule_not_either check (contact_rule <> 'either');
