# A made-up league, as SQL, for the help pictures. Names only invented.
import json,random,datetime as d
random.seed(4)
teams=['Net Gains','Sand Witches','Block Party','Dig Deep','Set Phasers','Bump in the Night','Ace Ventures','Libero Arts']
first='Robin Casey Jamie Alex Morgan Taylor Riley Quinn Avery Jordan Drew Skyler Rowan Emery Hayden Parker Reese Sage Finley Dakota Kendall Blake Harper Logan'.split()
last='Vale Brooks Rivera Kim Lee Reed Moss Lark Quill Okafor Frost Hale Marsh Pike Stone Wren Ash Birch Clay Dune Fern Glen Heath Ivy'.split()
ns=[]; 
for i in range(56): ns.append((first[i%24],last[(i*7+i//24)%24]))
T=[{"name":t,"players":[{"player_id":None,"first_name":a,"last_name":b,"captain":j==0} for j,(a,b) in enumerate(ns[k*7:k*7+7])]} for k,t in enumerate(teams)]
start=d.date(2026,12,1); nights=[start+d.timedelta(7*i) for i in range(10)]
def rounds():
    a=teams[:]; out=[]
    for r in range(7):
        out.append([(a[i],a[7-i]) if (r+i)%2 else (a[7-i],a[i]) for i in range(4)]); a=[a[0],a[-1]]+a[1:-1]
    return out
R=rounds(); G=[]
strength={t:i for i,t in enumerate([teams[i] for i in (1,0,4,2,6,3,5,7)])}
for n,day in enumerate(nights):
    for g,(h,a) in enumerate(R[n%7]):
        x={"date":str(day),"time":["18:30","19:30"][g//2],"court":["c1","c2"][g%2],"home":h,"away":a,"status":"scheduled","sets":[]}
        if n<4 and not (n==3 and g==3):
            s=[]
            for k in range(3):
                hw=random.random()<0.5+0.07*(strength[a]-strength[h]); lo=random.randint(12,23); s.append({"home":25 if hw else lo,"away":lo if hw else 25})
            x.update(status="final",sets=s)
        G.append(x)
J={"name":"Winter 2027","slug":"2027-winter","starts_on":str(nights[0]),"ends_on":"2027-02-16","weekdays":[2],"weeks":10,"format":"fixed","sets":3,
"nights":[{"plays_on":str(x),"blackout":False} for x in nights],"slots":[{"weekday":None,"times":["18:30","19:30"]}],
"venues":[{"key":"v","id":None,"name":"Riverside Park Gym","address":"100 Example Street"}],
"courts":[{"key":"c1","venue":"v","id":None,"name":"Court 1"},{"key":"c2","venue":"v","id":None,"name":"Court 2"}],
"places":[{"weekday":None,"venues":["v"],"courts":["c1","c2"]}],"teams":T,"games":G}
A='00000000-0000-4000-8000-00000000000a'; O='a0000000-0000-4000-8000-000000000001'; L='10000000-0000-4000-8000-000000000001'
print(f"""begin;
insert into auth.users (id,email) values ('{A}','admin@example.com'),('00000000-0000-4000-8000-00000000000b','casey@example.com');
insert into organizations (id,slug,name) values ('{O}','sandbar','Sandbar Sports');
insert into leagues (id,org_id,is_main,slug,name,timezone,sport) values ('{L}','{O}',true,'volleyball','Tuesday Volleyball','America/New_York','volleyball');
insert into org_admins values ('{O}','{A}','owner');
insert into league_admins values ('{L}','00000000-0000-4000-8000-00000000000b','admin');
select set_config('request.jwt.claims','{{"role":"authenticated","sub":"{A}"}}',true); set local role authenticated;
select import_season('{L}', $j${json.dumps(J)}$j$);
reset role;
update seasons set is_private=false; update venues set nickname='RP';
insert into league_venues (league_id,venue_id) select '{L}',id from venues on conflict do nothing;
update leagues set score_entry='{{refs}}';
insert into player_contacts (player_id,org_id,email,phone) select p.id,p.org_id,lower(p.first_name)||row_number() over (order by p.slug)||'@example.com','412555'||lpad((100+row_number() over (order by p.slug))::text,4,'0') from players p on conflict (player_id) do update set email=excluded.email, phone=excluded.phone;
with r as (insert into players (org_id,slug,first_name,last_name) values ('{O}','maya-okafor-ref','Maya','Okafor'),('{O}','theo-quill-ref','Theo','Quill') returning id)
insert into officials (org_id,player_id) select '{O}',id from r;
insert into player_contacts (player_id,org_id,email,phone) select o.player_id,o.org_id,'ref'||row_number() over ()||'@example.com','412555019'||row_number() over () from officials o;
insert into league_officials (league_id,official_id) select '{L}',id from officials;
insert into event_officials (event_id,official_id) select e.id,o.id from events e, officials o;
insert into ref_assignments (event_id,official_id,court_id) select e.id,o.id,c.id from events e join (select id,row_number() over () n from officials) o on true join (select id,row_number() over (order by name) n from courts) c on c.n=o.n;
commit;""")
