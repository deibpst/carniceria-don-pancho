import { extname, join } from "node:path";
import express, { type Express } from "express";

/** Sirve la web compilada desde el mismo origen que la API: archivos con hash inmutables y fallback a index.html para las rutas del router. */
export function serveWeb(app: Express, dir: string) {
  app.use("/assets", express.static(join(dir, "assets"), { maxAge: "1y", immutable: true, fallthrough: false }));
  app.use(express.static(dir)); // sin maxAge: sw.js, manifest e index.html se revalidan con ETag
  app.use((req, res, next) => {
    // Solo rutas de pantalla (sin extensión); /api desconocido y archivos faltantes no devuelven index.html.
    if (req.method !== "GET" || req.path.startsWith("/api") || extname(req.path)) return next();
    res.sendFile(join(dir, "index.html"));
  });
}
