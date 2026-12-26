// Stands in for Supabase's front door: signs everyone in as the made-up admin, and passes the rest to PostgREST
import http from "node:http";
import crypto from "node:crypto";
const SECRET = "local-only-secret-local-only-secret-1234";
const b = (x) => Buffer.from(typeof x == "string" ? x : JSON.stringify(x)).toString("base64url");
const sign = (p) => {
  const h = b({ alg: "HS256", typ: "JWT" }) + "." + b(p);
  return h + "." + crypto.createHmac("sha256", SECRET).update(h).digest("base64url");
};
const now = () => Math.floor(Date.now() / 1000);
const user = {
  id: "00000000-0000-4000-8000-00000000000a",
  email: "admin@example.com",
  user_metadata: { first_name: "Sam", last_name: "Lee" },
  aud: "authenticated",
  role: "authenticated",
  email_confirmed_at: "2026-12-20T00:00:00Z",
  app_metadata: {},
  identities: [],
  created_at: "2026-12-20T00:00:00Z",
};
const sess = () => ({
  access_token: sign({
    sub: user.id,
    email: user.email,
    role: "authenticated",
    aud: "authenticated",
    user_metadata: user.user_metadata,
    exp: now() + 36000,
    iat: now(),
    amr: [{ method: "password", timestamp: now() }],
  }),
  refresh_token: "r",
  token_type: "bearer",
  expires_in: 36000,
  expires_at: now() + 36000,
  user,
});
http
  .createServer((q, r) => {
    const J = (o, s = 200) => {
      r.writeHead(s, { "content-type": "application/json" });
      r.end(JSON.stringify(o));
    };
    const p = q.url.split("?")[0];
    if (p.startsWith("/auth/v1/")) {
      if (p.endsWith("/verify") || p.endsWith("/token")) return J(sess());
      if (p.endsWith("/user")) return (q.headers.authorization || "").split(".").length == 3 ? J(user) : J({ msg: "no" }, 401);
      if (p.includes("/admin/users")) return J(p.endsWith("/users") ? { users: [user] } : user);
      if (p.endsWith("/logout")) return (r.writeHead(204), r.end());
      return J({ keys: [] });
    }
    if (p.startsWith("/rest/v1")) {
      const h = { ...q.headers, host: "127.0.0.1" };
      const t = (h.authorization || "").replace(/^Bearer /, "");
      if (h.apikey == "secret") h.authorization = "Bearer " + sign({ role: "service_role", exp: now() + 600 });
      else if (t.split(".").length != 3) delete h.authorization;
      const x = http.request({ host: "127.0.0.1", port: 9987, path: q.url.slice(8) || "/", method: q.method, headers: h }, (y) => {
        if (y.statusCode >= 400) {
          let e = "";
          y.on("data", (d) => (e += d));
          y.on("end", () => {
            console.log(y.statusCode, q.method, q.url.slice(0, 200), e.slice(0, 300));
            r.writeHead(y.statusCode, y.headers);
            r.end(e);
          });
        } else {
          r.writeHead(y.statusCode, y.headers);
          y.pipe(r);
        }
      });
      x.on("error", (e) => J({ message: e.message }, 500));
      return q.pipe(x);
    }
    J({}, 404);
  })
  .listen(9986, "127.0.0.1");
