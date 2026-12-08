import type { APIRequestContext } from "@playwright/test";
import { WORKSPACES } from "../../src/lib/workspaces.js";
import { userToken } from "./session.js";

// The manifest's routes with concrete ids for the dynamic segments, taken from the seeded data (feature 013,
// task T021). A dynamic route with nothing seeded behind it is left out and reported by `unresolved`.

const API = "http://127.0.0.1:3999/api/v1";

/** For each dynamic route pattern, the API list that holds the ids and where the id goes. */
const SOURCES: Record<string, string> = {
  "/accounts/[id]/workspace": "/accounts",
  "/accounts/[id]/stakeholders": "/accounts",
  "/workshops/[id]": "/workshops",
  "/content/[id]": "/content",
  "/campaigns/[id]": "/campaigns",
  "/replies/[id]": "/replies",
  "/qualifications/[id]": "/qualifications",
  "/pipeline/[id]": "/opportunities",
  "/experiments/[id]": "/experiments",
};

async function firstId(request: APIRequestContext, listPath: string): Promise<string | undefined> {
  const response = await request.get(`${API}${listPath}`, {
    headers: { authorization: `Bearer ${userToken("administrator")}` },
  });
  if (!response.ok()) return undefined;
  const body = (await response.json()) as unknown;
  const items = Array.isArray(body) ? body : ((body as { items?: unknown[] }).items ?? []);
  const first = items[0] as { id?: string } | undefined;
  return first?.id;
}

export interface ConcreteRoute {
  pattern: string;
  path: string;
  label: string;
  read: string;
  edit: readonly string[];
}

export async function concreteRoutes(
  request: APIRequestContext,
): Promise<{ routes: ConcreteRoute[]; unresolved: string[] }> {
  const routes: ConcreteRoute[] = [];
  const unresolved: string[] = [];
  for (const route of WORKSPACES.flatMap((w) => w.routes)) {
    if (!route.path.includes("[")) {
      routes.push({
        pattern: route.path,
        path: route.path,
        label: route.label,
        read: route.read,
        edit: route.edit,
      });
      continue;
    }
    const source = SOURCES[route.path];
    const id = source ? await firstId(request, source) : undefined;
    if (!id) {
      unresolved.push(route.path);
      continue;
    }
    routes.push({
      pattern: route.path,
      path: route.path.replace("[id]", id),
      label: route.label,
      read: route.read,
      edit: route.edit,
    });
  }
  return { routes, unresolved };
}
