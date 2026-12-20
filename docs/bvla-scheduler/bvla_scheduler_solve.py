import sys, json
from ortools.sat.python import cp_model

PAIR = None  # e.g. (5, 7) -> Team5 and Team7 can't share a time unless playing each other
if len(sys.argv) >= 3:
    PAIR = (int(sys.argv[1]), int(sys.argv[2])) if int(sys.argv[1]) > 0 else None
TL = float(sys.argv[3]) if len(sys.argv) >= 4 else 60.0

T = list(range(1, 9))
W = list(range(14))
S = [0, 1, 2, 3]  # 0=6:30 C1, 1=6:30 C2, 2=8:00 C1, 3=8:00 C2
EARLY = {0: 1, 1: 1, 2: 0, 3: 0}
C1 = {0: 1, 1: 0, 2: 1, 3: 0}
pairs = [(a, b) for a in T for b in T if a < b]
DATES = ["01/05/2027","01/12/2027","01/19/2027","01/26/2027","02/02/2027","02/09/2027","02/16/2027",
         "02/23/2027","03/02/2027","03/09/2027","03/23/2027","03/30/2027","04/06/2027","04/13/2027"]

# week 1 layouts: slot -> (home, away)
DEFAULT = {0: (1, 2), 1: (3, 4), 2: (5, 6), 3: (7, 8)}
ALT = {0: (1, 2), 1: (5, 6), 2: (3, 4), 3: (7, 8)}
MIRROR_SLOT = {0: 3, 1: 2, 2: 1, 3: 0}  # flip time and court


def build():
    m = cp_model.CpModel()
    y = {}  # y[w,p,s] game p in slot s in week w
    for w in W:
        for p in pairs:
            for s in S:
                y[w, p, s] = m.NewBoolVar("")
    h = {(w, p): m.NewBoolVar("") for w in W for p in pairs}  # 1 -> p[0] is home
    play = {(w, p): sum(y[w, p, s] for s in S) for w in W for p in pairs}
    for w in W:
        for p in pairs:
            m.Add(play[w, p] <= 1)
        for s in S:
            m.Add(sum(y[w, p, s] for p in pairs) == 1)
        for t in T:
            m.Add(sum(play[w, p] for p in pairs if t in p) == 1)
    # strict double round robin
    for p in pairs:
        m.Add(sum(play[w, p] for w in W[:7]) == 1)
        m.Add(sum(play[w, p] for w in W[7:]) == 1)
    # week 1 / week 14
    alt = m.NewBoolVar("alt")
    for layout, flag in ((DEFAULT, alt.Not()), (ALT, alt)):
        for s, (hm, aw) in layout.items():
            p = (min(hm, aw), max(hm, aw))
            m.Add(y[0, p, s] == 1).OnlyEnforceIf(flag)
            m.Add(h[0, p] == (1 if hm == p[0] else 0)).OnlyEnforceIf(flag)
            m.Add(y[13, p, MIRROR_SLOT[s]] == 1).OnlyEnforceIf(flag)
            m.Add(h[13, p] == (0 if hm == p[0] else 1)).OnlyEnforceIf(flag)
    # team-level indicators
    e, c, home = {}, {}, {}
    for w in W:
        for t in T:
            e[w, t] = sum(y[w, p, s] for p in pairs if t in p for s in S if EARLY[s])
            c[w, t] = sum(y[w, p, s] for p in pairs if t in p for s in S if C1[s])
            hv = []
            for p in pairs:
                if t not in p:
                    continue
                z = m.NewBoolVar("")
                hb = h[w, p] if t == p[0] else h[w, p].Not()
                m.AddBoolAnd([hb]).OnlyEnforceIf(z)
                m.Add(play[w, p] == 1).OnlyEnforceIf(z)
                m.Add(z >= play[w, p] + (h[w, p] if t == p[0] else 1 - h[w, p]) - 1)
                hv.append(z)
            home[w, t] = sum(hv)
    # medium: exact 7/7 time and court
    for t in T:
        m.Add(sum(e[w, t] for w in W) == 7)
        m.Add(sum(c[w, t] for w in W) == 7)

    def same(vals):  # booleans "same value as next week"
        out = {}
        for t in T:
            for w in W[:-1]:
                b = m.NewBoolVar("")
                a1, a2 = vals[w, t], vals[w + 1, t]
                # b == (a1 == a2)
                m.Add(a1 == a2).OnlyEnforceIf(b)
                m.Add(a1 != a2).OnlyEnforceIf(b.Not())
                out[w, t] = b
        return out

    def streak_terms(sv):
        triples = []
        for t in T:
            for w in W[:-2]:
                tr = m.NewBoolVar("")
                m.AddBoolAnd([sv[w, t], sv[w + 1, t]]).OnlyEnforceIf(tr)
                m.AddBoolOr([sv[w, t].Not(), sv[w + 1, t].Not(), tr])
                triples.append(tr)
        return sum(triples), sum(sv.values())

    tsame = same(e)
    csame = same(c)
    t_trip, t_b2b = streak_terms(tsame)
    c_trip, c_b2b = streak_terms(csame)

    # soft 1: pair rule
    pair_viol = 0
    if PAIR:
        a, b = PAIR
        vs = []
        for w in W:
            v = m.NewBoolVar("")
            together = play[w, (min(a, b), max(a, b))]
            # same time & not together -> v
            m.Add(e[w, a] + e[w, b] - 1 - together <= v)
            m.Add((1 - e[w, a]) + (1 - e[w, b]) - 1 - together <= v)
            vs.append(v)
        pair_viol = sum(vs)
    # soft 4: home/away deviation
    hdev = []
    for t in T:
        d = m.NewIntVar(0, 7, "")
        tot = sum(home[w, t] for w in W)
        m.Add(d >= tot - 7)
        m.Add(d >= 7 - tot)
        hdev.append(d)
    ha_dev = sum(hdev)
    return m, dict(y=y, h=h, alt=alt), [pair_viol, t_trip, t_b2b, c_trip, c_b2b, ha_dev]


def lex_solve():
    names = ["pair_violations", "time_3plus_streaks", "time_back_to_backs",
             "court_3plus_streaks", "court_back_to_backs", "home_away_deviation"]
    best_vals = {}
    sol = None
    m, v, objs = build()
    hint = None
    import os
    seed = os.environ.get("SEED")
    if seed:
        rows = json.load(open(seed))["rows"]
        slot = {("18:30:00","Court 1"):0,("18:30:00","Court 2"):1,("20:00:00","Court 1"):2,("20:00:00","Court 2"):3}
        on = {}
        for r in rows:
            a, b = int(r["home"][4:]), int(r["away"][4:])
            p_ = (min(a,b), max(a,b))
            on[(r["week"]-1, p_, slot[(r["time"], r["court"])])] = 1
            on[("h", r["week"]-1, p_)] = 1 if a == p_[0] else 0
        hint = [(var, on.get(k, 0)) for k, var in v["y"].items()] + [(var, on.get(("h",)+k, 0)) for k, var in v["h"].items()]
    stage_tl = {k: float(x) for k, x in (kv.split("=") for kv in os.environ.get("STAGE_TL","").split(",") if kv)}
    for i, nm in enumerate(names):
        if isinstance(objs[i], int):
            best_vals[nm] = 0; continue
        m.ClearHints()
        if hint:
            for var, val in hint:
                m.AddHint(var, val)
        m.Minimize(objs[i])
        sv = cp_model.CpSolver()
        sv.parameters.max_time_in_seconds = stage_tl.get(nm, TL)
        sv.parameters.num_workers = 8
        st = sv.Solve(m)
        if st not in (cp_model.OPTIMAL, cp_model.FEASIBLE):
            print("INFEASIBLE at", nm, sv.StatusName(st)); return None
        val = int(sv.ObjectiveValue())
        best_vals[nm] = (val, sv.StatusName(st), round(sv.BestObjectiveBound()))
        print(f"{nm}: {val} ({sv.StatusName(st)}, bound {round(sv.BestObjectiveBound())})", flush=True)
        m.Add(objs[i] <= val)
        hint = [(x, sv.Value(x)) for x in list(v["y"].values()) + list(v["h"].values())]
        sol = (sv, v)
    sv, v = sol
    rows = []
    for w in W:
        for s in S:
            for p in pairs:
                if sv.Value(v["y"][w, p, s]):
                    hm, aw = (p[0], p[1]) if sv.Value(v["h"][w, p]) else (p[1], p[0])
                    rows.append(dict(week=w + 1, date=DATES[w], time="18:30:00" if EARLY[s] else "20:00:00",
                                     court="Court 1" if C1[s] else "Court 2", home=f"Team{hm}", away=f"Team{aw}"))
    return dict(rows=rows, alt=bool(sv.Value(v["alt"])), scores=best_vals)


if __name__ == "__main__":
    res = lex_solve()
    out = sys.argv[4] if len(sys.argv) >= 5 else "result.json"
    json.dump(res, open(out, "w"), indent=1)
    print("alt layout used:", res["alt"] if res else None)
