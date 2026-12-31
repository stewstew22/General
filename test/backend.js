// A throwaway copy of what Supabase runs: Postgres behind PostgREST, in Docker.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";

const SCHEMA = new URL("../supabase/schema.sql", import.meta.url);
const run = (args, input) => execFileSync("docker", args, { input, encoding: "utf8", stdio: ["pipe", "pipe", "pipe"] });

export function hasDocker() {
  try { run(["info", "--format", "{{.ServerVersion}}"]); return true; } catch { return false; }
}

export async function startBackend(port) {
  const db = `together-test-db-${port}`;
  const api = `together-test-api-${port}`;
  const stop = () => { try { run(["rm", "-f", "-v", db, api]); } catch { /* Already gone. */ } };
  stop();
  run(["run", "-d", "--name", db, "--network", "host", "-e", "POSTGRES_PASSWORD=test",
    "postgres:17-alpine", "-p", String(port)]);

  const sql = (text) => run(["exec", "-i", db, "psql", "-h", "127.0.0.1", "-p", String(port),
    "-U", "postgres", "-v", "ON_ERROR_STOP=1", "-qAt"], text).trim();
  for (let i = 0; ; i += 1) {
    try { sql("select 1"); break; } catch (error) { if (i > 60) throw error; await sleep(500); }
  }
  // Roles as Supabase has them, including its habit of granting new functions to anon.
  sql(`create role anon nologin; create role authenticated nologin;
       create role authenticator login password 'test' noinherit; grant anon to authenticator;
       grant usage on schema public to anon, authenticated;`);
  sql(readFileSync(SCHEMA, "utf8"));

  const url = `http://127.0.0.1:${port + 1}`;
  run(["run", "-d", "--name", api, "--network", "host",
    "-e", `PGRST_DB_URI=postgres://authenticator:test@127.0.0.1:${port}/postgres`,
    "-e", "PGRST_DB_ANON_ROLE=anon", "-e", "PGRST_DB_SCHEMAS=public",
    "-e", `PGRST_SERVER_PORT=${port + 1}`, "postgrest/postgrest:latest"]);
  for (let i = 0; ; i += 1) {
    try { if ((await fetch(url)).status < 500) break; } catch { /* Not up yet. */ }
    if (i > 60) throw new Error("PostgREST did not start");
    await sleep(500);
  }

  const rpc = async (name, body) => {
    const response = await fetch(`${url}/rpc/together_${name}`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
    });
    return { status: response.status, body: await response.json() };
  };
  return { url, sql, rpc, stop, schema: () => sql(readFileSync(SCHEMA, "utf8")) };
}
