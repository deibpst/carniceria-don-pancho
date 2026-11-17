import type { AddressInfo } from "node:net";
import express from "express";
import { afterEach, describe, expect, it, vi } from "vitest";
import { apiError } from "@don-pancho/contract";
import { errorHandler } from "./errors.js";

afterEach(() => vi.restoreAllMocks());

describe("errorHandler", () => {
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
