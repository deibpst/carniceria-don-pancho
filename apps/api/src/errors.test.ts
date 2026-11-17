import type { AddressInfo } from "node:net";
import express from "express";
import { afterEach, describe, expect, it, vi } from "vitest";
import { apiError } from "@don-pancho/contract";
import { errorHandler, parseId } from "./errors.js";

afterEach(() => vi.restoreAllMocks());

describe("parseId", () => {
  it.each(["1", "42", "2147483647"])("acepta %j", (raw) => {
    expect(parseId(raw)).toBe(Number(raw));
  });
  it.each(["1e1", "0x2", " 7", "7 ", "1.0", "007", "+7", "-1", "0", "", "abc", "2147483648", undefined])(
    "rechaza %j → 400 VALIDACION",
    (raw) => {
      expect(() => parseId(raw)).toThrowError(expect.objectContaining({ status: 400, code: "VALIDACION" }));
    },
  );
});

describe("errorHandler", () => {
  it("errores 4xx del parser de body (cuerpo demasiado grande) → 400 VALIDACION, no 500", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const server = express().use(express.json({ limit: "10b" })).post("/x", (_q, r) => r.end()).use(errorHandler).listen(0);
    await new Promise((r) => server.once("listening", r));
    try {
      const res = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/x`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ texto: "más de diez bytes" }),
      });
      const body: unknown = await res.json();
      expect(res.status).toBe(400);
      expect(apiError.safeParse(body).success).toBe(true);
      expect(body).toMatchObject({ code: "VALIDACION" });
      expect(log).not.toHaveBeenCalled(); // error del cliente, no del servidor
    } finally {
      server.close();
    }
  });

  it("error inesperado → 500 con forma del contrato y sin filtrar el mensaje interno", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const server = express()
      .get("/boom", () => {
        throw new Error("password de la BD: secreto");
      })
      .use(errorHandler)
      .listen(0);
    await new Promise((r) => server.once("listening", r));
    try {
      const res = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/boom`);
      const body: unknown = await res.json();
      expect(res.status).toBe(500);
      expect(apiError.safeParse(body).success).toBe(true);
      expect(body).toMatchObject({ code: "INTERNO", message: "Error interno" });
      expect(JSON.stringify(body)).not.toContain("secreto");
    } finally {
      server.close();
    }
  });
});
