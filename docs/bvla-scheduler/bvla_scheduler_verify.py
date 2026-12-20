import json, sys
from collections import Counter, defaultdict

res = json.load(open(sys.argv[1]))
rows = res["rows"]
T = [f"Team{i}" for i in range(1, 9)]
bad = []
weeks = defaultdict(list)
for r in rows:
    weeks[r["week"]].append(r)

# hard 1: each team once per week, 4 distinct slots
for w in range(1, 15):
    g = weeks[w]
    teams = [x for r in g for x in (r["home"], r["away"])]
    if sorted(teams) != sorted(T): bad.append(f"week {w} team coverage")
    if len({(r["time"], r["court"]) for r in g}) != 4: bad.append(f"week {w} slots")

# hard 2: strict double round robin
def pairset(ws):
    return Counter(frozenset((r["home"], r["away"])) for w in ws for r in weeks[w])
for half in (range(1, 8), range(8, 15)):
    c = pairset(half)
    if len(c) != 28 or max(c.values()) != 1: bad.append(f"round robin weeks {half.start}-{half.stop-1}")

# hard 3/4: week 1 layout and mirror
def key(r): return (r["time"], r["court"], r["home"], r["away"])
w1 = sorted(map(key, weeks[1]))
default = sorted([("18:30:00","Court 1","Team1","Team2"),("18:30:00","Court 2","Team3","Team4"),
                  ("20:00:00","Court 1","Team5","Team6"),("20:00:00","Court 2","Team7","Team8")])
alt = sorted([("18:30:00","Court 1","Team1","Team2"),("18:30:00","Court 2","Team5","Team6"),
              ("20:00:00","Court 1","Team3","Team4"),("20:00:00","Court 2","Team7","Team8")])
layout = "default" if w1 == default else "alternate" if w1 == alt else None
if not layout: bad.append("week 1 layout")
flipT = {"18:30:00": "20:00:00", "20:00:00": "18:30:00"}
flipC = {"Court 1": "Court 2", "Court 2": "Court 1"}
mirror = sorted((flipT[t], flipC[c], a, h) for t, c, h, a in w1)
if sorted(map(key, weeks[14])) != mirror: bad.append("week 14 mirror")

# per-team sequences
seq = {t: [] for t in T}
for w in range(1, 15):
    for r in weeks[w]:
        for t, ha in ((r["home"], "H"), (r["away"], "A")):
            seq[t].append((r["time"], r["court"], ha, r["home"] if ha == "A" else r["away"]))

def streaks(vals):
    b2b = sum(vals[i] == vals[i + 1] for i in range(len(vals) - 1))
    longest, cur = 1, 1
    for i in range(1, len(vals)):
        cur = cur + 1 if vals[i] == vals[i - 1] else 1
        longest = max(longest, cur)
    return b2b, longest

summary = {}
for t in T:
    times = [s[0] for s in seq[t]]; courts = [s[1] for s in seq[t]]; has = [s[2] for s in seq[t]]
    tb, tl = streaks(times); cb, cl = streaks(courts); hb, hl = streaks(has)
    summary[t] = dict(early=times.count("18:30:00"), court1=courts.count("Court 1"), home=has.count("H"),
                      time_b2b=tb, time_longest=tl, court_b2b=cb, court_longest=cl, ha_longest=hl,
                      time_pattern="".join("E" if x == "18:30:00" else "L" for x in times),
                      court_pattern="".join("1" if x == "Court 1" else "2" for x in courts))

# pair rule
a, b = sys.argv[2], sys.argv[3]
pair_bad = []
for w in range(1, 15):
    ta = next(r for r in weeks[w] if a in (r["home"], r["away"]))
    tb_ = next(r for r in weeks[w] if b in (r["home"], r["away"]))
    if ta is not tb_ and ta["time"] == tb_["time"]: pair_bad.append(w)

print("HARD CHECKS:", "all pass" if not bad else bad)
print("week 1 layout:", layout)
print(f"{a}/{b} same-time weeks (not vs each other):", pair_bad or "none")
print(f"{'team':7}{'E/L':>6}{'C1/C2':>7}{'H/A':>6}{'tB2B':>6}{'tMax':>6}{'cB2B':>6}{'cMax':>6}  time      court")
for t in T:
    s = summary[t]
    print(f"{t:7}{s['early']:>3}/{14-s['early']:<2}{s['court1']:>4}/{14-s['court1']:<2}{s['home']:>3}/{14-s['home']:<2}"
          f"{s['time_b2b']:>6}{s['time_longest']:>6}{s['court_b2b']:>6}{s['court_longest']:>6}  {s['time_pattern']} {s['court_pattern']}")
print("TOTAL time b2b:", sum(s["time_b2b"] for s in summary.values()),
      " court b2b:", sum(s["court_b2b"] for s in summary.values()),
      " max time streak:", max(s["time_longest"] for s in summary.values()),
      " max court streak:", max(s["court_longest"] for s in summary.values()))
json.dump(summary, open(sys.argv[1].replace(".json", "_summary.json"), "w"), indent=1)
