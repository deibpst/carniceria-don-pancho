import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import express from "express";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { serveWeb } from "./web.js";

describe("serveWeb", () => {
  let base: string;
  let close: () => void;
  beforeAll(async () => {
    const dir = mkdtempSync(join(tmpdir(), "web-"));
    mkdirSync(join(dir, "assets"));
    writeFileSync(join(dir, "index.html"), "<html>app</html>");
    writeFileSync(join(dir, "sw.js"), "// sw");
    writeFileSync(join(dir, "assets", "a-123.js"), "// a");
    const app = express();
    app.use("/api", express.Router().get("/health", (_q, r) => void r.json({ ok: true })));
    serveWeb(app, dir);
    const server = app.listen(0);
    await new Promise((r) => server.once("listening", r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    close = () => server.close();
  });
  afterAll(() => close());

  const get = async (path: string) => {
    const res = await fetch(base + path);
    return { status: res.status, text: await res.text(), cache: res.headers.get("cache-control") };
  };

  it("rutas de pantalla devuelven index.html", async () => {
    for (const p of ["/", "/clientes", "/ordenes/12/editar"]) expect((await get(p)).text).toBe("<html>app</html>");
  });
  it("assets con hash: inmutables; faltante: 404 (no index.html)", async () => {
    const hit = await get("/assets/a-123.js");
    expect(hit.cache).toBe("public, max-age=31536000, immutable");
    expect((await get("/assets/missing.js")).status).toBe(404);
  });
  it("sw.js se revalida (sin max-age largo) y se sirve tal cual", async () => {
    const sw = await get("/sw.js");
    expect(sw.text).toBe("// sw");
    expect(sw.cache).toBe("public, max-age=0");
  });
  it("/api desconocido no cae en index.html", async () => {
    expect((await get("/api/health")).text).toContain("ok");
    expect((await get("/api/nada")).text).not.toContain("app");
  });
});
