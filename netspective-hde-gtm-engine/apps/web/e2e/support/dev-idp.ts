import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
import type { FakeIssuer } from "../../../api/test-support/fake-oidc/issuer.js";

// A local sign-in provider for running the app by hand (not for tests, not for production). It speaks just
// enough OpenID Connect for the app's real "Sign in" button: discovery, a page that lists the synthetic users,
// a token endpoint and the key set. Synthetic identities only (example.org); no password exists anywhere.

export interface DevUser {
  label: string;
  email: string;
  sub: string;
}

export function startDevIdp(issuer: FakeIssuer, users: DevUser[], port: number): void {
  if (process.env["NODE_ENV"] === "production")
    throw new Error("the dev IdP must not run in production");
  const base = issuer.options.issuer;
  const codes = new Map<string, DevUser>();
  const access = new Map<string, DevUser>();
  const esc = (v: string) => v.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

  createServer((req, res) => {
    const url = new URL(req.url ?? "/", base);
    const json = (body: unknown) =>
      res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(body));

    if (url.pathname === "/.well-known/openid-configuration") {
      return json({
        issuer: base,
        authorization_endpoint: `${base}/authorize`,
        token_endpoint: `${base}/token`,
        userinfo_endpoint: `${base}/userinfo`,
        jwks_uri: `${base}/jwks`,
        response_types_supported: ["code"],
        subject_types_supported: ["public"],
        id_token_signing_alg_values_supported: ["RS256"],
        code_challenge_methods_supported: ["S256"],
      });
    }
    if (url.pathname === "/userinfo") {
      const user = access.get((req.headers.authorization ?? "").replace(/^Bearer /i, ""));
      if (!user) return void res.writeHead(401).end();
      return json({ sub: user.sub, email: user.email, name: user.label });
    }
    if (url.pathname === "/jwks") return json(issuer.jwks());

    if (url.pathname === "/authorize") {
      const redirect = url.searchParams.get("redirect_uri") ?? "";
      const state = url.searchParams.get("state") ?? "";
      const pick = url.searchParams.get("user");
      const user = users.find((u) => u.sub === pick);
      if (user) {
        const code = randomUUID();
        codes.set(code, user);
        const back = new URL(redirect);
        back.searchParams.set("code", code);
        back.searchParams.set("state", state);
        return void res.writeHead(302, { location: back.toString() }).end();
      }
      const links = users
        .map((u) => {
          const next = new URL(url);
          next.searchParams.set("user", u.sub);
          return `<li><a href="${esc(next.pathname + next.search)}">${esc(u.label)}</a> <small>${esc(u.email)}</small></li>`;
        })
        .join("");
      return void res
        .writeHead(200, { "content-type": "text/html" })
        .end(
          `<!doctype html><title>Dev sign-in</title><body style="font-family:sans-serif;max-width:32rem;margin:3rem auto"><h1>Local sign-in (synthetic users)</h1><p>Pick who to sign in as. This provider exists only on this machine.</p><ul>${links}</ul></body>`,
        );
    }

    if (url.pathname === "/token" && req.method === "POST") {
      let body = "";
      req.on("data", (c: Buffer) => (body += c.toString()));
      req.on("end", () => {
        void (async () => {
          const code = new URLSearchParams(body).get("code") ?? "";
          const user = codes.get(code);
          codes.delete(code);
          if (!user)
            return void res
              .writeHead(400, { "content-type": "application/json" })
              .end('{"error":"invalid_grant"}');
          const idToken = await issuer.mint({ sub: user.sub, email: user.email, name: user.label });
          const accessToken = randomUUID();
          access.set(accessToken, user);
          res.writeHead(200, { "content-type": "application/json", "cache-control": "no-store" });
          res.end(
            JSON.stringify({
              access_token: accessToken,
              token_type: "Bearer",
              expires_in: 3600,
              id_token: idToken,
            }),
          );
        })();
      });
      return;
    }
    res.writeHead(404).end();
  }).listen(port, "127.0.0.1");
}
