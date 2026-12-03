import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { apiError } from "@don-pancho/contract";
import { JWT_SECRET, SETUP_CODE, startTestApi } from "../test/harness.js";
import { signToken } from "./token.js";

type Api = Awaited<ReturnType<typeof startTestApi>>;
let api: Api;
const owner = { setupCode: SETUP_CODE, user: "don", password: "clave1234" };

beforeAll(async () => {
  api = await startTestApi();
});
afterAll(() => api.close());
beforeEach(() => api.prisma.user.deleteMany());

/** Crea el usuario y devuelve su token. */
async function setup() {
  const r = await api.call("POST", "/auth/setup", owner);
  expect(r.status).toBe(200);
  return r.body.token!;
}

describe("GET /auth/status", () => {
  it("configured false sin usuario, true tras setup", async () => {
    expect((await api.call("GET", "/auth/status")).body).toEqual({ configured: false, canSetup: true });
    await setup();
    expect((await api.call("GET", "/auth/status")).body).toEqual({ configured: true, canSetup: false });
  });
});

describe("POST /auth/setup", () => {
  it("crea el usuario, devuelve token y guarda la contraseña hasheada", async () => {
    const token = await setup();
    expect(token).toMatch(/^[\w-]+\.[\w-]+\.[\w-]+$/);
    const u = await api.prisma.user.findUniqueOrThrow({ where: { id: 1 } });
    expect(u.username).toBe("don");
    expect(u.passwordHash).not.toContain("clave1234");
    expect(Number.isInteger(u.tokenVersion)).toBe(true);
  });

  it("tras borrar al usuario (auth:reset) y crear otro, un token anterior ya no vale", async () => {
    const old = await setup();
    await api.prisma.user.deleteMany(); // lo que hace `bun run auth:reset`
    const fresh = await setup();
    expect((await api.call("GET", "/customers", undefined, fresh)).status).toBe(200);
    const r = await api.call("GET", "/customers", undefined, old);
    expect(r.status).toBe(401);
    expect(r.body.code).toBe("NO_AUTENTICADO");
  });

  it("código incorrecto → 403 CODIGO_INVALIDO y no crea usuario", async () => {
    const r = await api.call("POST", "/auth/setup", { ...owner, setupCode: "mal" });
    expect(r.status).toBe(403);
    expect(r.body.code).toBe("CODIGO_INVALIDO");
    expect(await api.prisma.user.count()).toBe(0);
  });

  it("SETUP_CODE sin configurar en el servidor → 403 siempre", async () => {
    const other = await startTestApi({ setupCode: undefined });
    try {
      expect((await other.call("POST", "/auth/setup", { ...owner, setupCode: "" })).status).toBe(400);
      expect((await other.call("POST", "/auth/setup", owner)).status).toBe(403);
    } finally {
      await other.close();
    }
  });

  it("con usuario ya creado → 409 YA_CONFIGURADO, con código bueno o malo (no revela nada)", async () => {
    await setup();
    for (const setupCode of [SETUP_CODE, "mal"]) {
      const r = await api.call("POST", "/auth/setup", { ...owner, setupCode, user: "otro" });
      expect(r.status).toBe(409);
      expect(r.body.code).toBe("YA_CONFIGURADO");
    }
    expect((await api.prisma.user.findUniqueOrThrow({ where: { id: 1 } })).username).toBe("don");
  });

  it("dos setups simultáneos: uno gana (200) y el otro 409", async () => {
    const rs = await Promise.all([
      api.call("POST", "/auth/setup", { ...owner, user: "a" }),
      api.call("POST", "/auth/setup", { ...owner, user: "b" }),
    ]);
    expect(rs.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(rs.find((r) => r.status === 409)?.body.code).toBe("YA_CONFIGURADO");
    expect(await api.prisma.user.count()).toBe(1);
  });

  it("contraseña de 3 caracteres → 400 VALIDACION; de 4 → ok (P19)", async () => {
    const bad = await api.call("POST", "/auth/setup", { ...owner, password: "abc" });
    expect(bad.status).toBe(400);
    expect(bad.body.code).toBe("VALIDACION");
    expect((await api.call("POST", "/auth/setup", { ...owner, password: "abcd" })).status).toBe(200);
  });

  it("JSON malformado → 400 VALIDACION", async () => {
    const r = await api.call("POST", "/auth/setup", "{no es json");
    expect(r.status).toBe(400);
    expect(r.body.code).toBe("VALIDACION");
  });
});

describe("POST /auth/login", () => {
  it("credenciales correctas → token que autentica", async () => {
    await setup();
    const r = await api.call("POST", "/auth/login", { user: "don", password: "clave1234" });
    expect(r.status).toBe(200);
    const me = await api.call("PATCH", "/auth/account", { currentPassword: "clave1234", user: "don" }, r.body.token);
    expect(me.status).toBe(200);
  });

  it("contraseña mala, usuario inexistente o sin usuario → 401 NO_AUTENTICADO, mismo mensaje", async () => {
    const none = await api.call("POST", "/auth/login", { user: "don", password: "x" });
    await setup();
    const badPw = await api.call("POST", "/auth/login", { user: "don", password: "mala" });
    const badUser = await api.call("POST", "/auth/login", { user: "otro", password: "clave1234" });
    for (const r of [none, badPw, badUser]) {
      expect(r.status).toBe(401);
      expect(r.body.code).toBe("NO_AUTENTICADO");
      expect(r.body.message).toBe(badPw.body.message);
    }
  });

  it("no revalida el largo en login (3 caracteres → 401, no 400)", async () => {
    await setup();
    expect((await api.call("POST", "/auth/login", { user: "don", password: "abc" })).status).toBe(401);
  });

  it("falta un campo → 400 VALIDACION", async () => {
    expect((await api.call("POST", "/auth/login", { user: "don" })).status).toBe(400);
  });
});

describe("PATCH /auth/account", () => {
  it("currentPassword incorrecta → 403 CONTRASENA_INCORRECTA (no NO_AUTENTICADO) y no cambia nada", async () => {
    const token = await setup();
    const before = (await api.prisma.user.findUniqueOrThrow({ where: { id: 1 } })).tokenVersion;
    const r = await api.call("PATCH", "/auth/account", { currentPassword: "mala", newPassword: "nueva1234" }, token);
    expect(r.status).toBe(403);
    expect(r.body.code).toBe("CONTRASENA_INCORRECTA");
    expect(apiError.safeParse(r.body).success).toBe(true);
    expect((await api.prisma.user.findUniqueOrThrow({ where: { id: 1 } })).tokenVersion).toBe(before);
    expect((await api.call("POST", "/auth/login", { user: "don", password: "clave1234" })).status).toBe(200);
  });

  it("sin campos a actualizar → 400 VALIDACION", async () => {
    const token = await setup();
    const r = await api.call("PATCH", "/auth/account", { currentPassword: "clave1234" }, token);
    expect(r.status).toBe(400);
    expect(r.body.code).toBe("VALIDACION");
  });

  it("newPassword de 3 caracteres → 400", async () => {
    const token = await setup();
    expect((await api.call("PATCH", "/auth/account", { currentPassword: "clave1234", newPassword: "abc" }, token)).status).toBe(400);
  });

  it("cambia contraseña: token nuevo vale, el anterior deja de valer (tokenVersion), login con la nueva", async () => {
    const old = await setup();
    const before = (await api.prisma.user.findUniqueOrThrow({ where: { id: 1 } })).tokenVersion;
    const r = await api.call("PATCH", "/auth/account", { currentPassword: "clave1234", newPassword: "nueva1234" }, old);
    expect(r.status).toBe(200);
    const fresh = r.body.token!;
    expect((await api.prisma.user.findUniqueOrThrow({ where: { id: 1 } })).tokenVersion).toBe(before + 1);
    // old falla, fresh pasa (se prueba con una ruta protegida)
    const probe = (t: string) => api.call("PATCH", "/auth/account", { currentPassword: "nueva1234", user: "don" }, t);
    expect((await probe(old)).status).toBe(401);
    expect((await probe(fresh)).status).toBe(200);
    expect((await api.call("POST", "/auth/login", { user: "don", password: "nueva1234" })).status).toBe(200);
    expect((await api.call("POST", "/auth/login", { user: "don", password: "clave1234" })).status).toBe(401);
  });

  it("cambia usuario: login con el nuevo; el token anterior se invalida", async () => {
    const old = await setup();
    const r = await api.call("PATCH", "/auth/account", { currentPassword: "clave1234", user: "  nuevo  " }, old);
    expect(r.status).toBe(200);
    expect((await api.call("POST", "/auth/login", { user: "nuevo", password: "clave1234" })).status).toBe(200);
    expect((await api.call("POST", "/auth/login", { user: "don", password: "clave1234" })).status).toBe(401);
    expect((await api.call("PATCH", "/auth/account", { currentPassword: "clave1234", user: "x" }, old)).status).toBe(401);
  });
});

describe("autenticación Bearer", () => {
  const probe = (token?: string) => api.call("PATCH", "/auth/account", { currentPassword: "clave1234", user: "don" }, token);

  it("sin header, token basura o firmado con otro secreto → 401 NO_AUTENTICADO", async () => {
    await setup();
    for (const t of [undefined, "basura", signToken(0, "otro-secreto")]) {
      const r = await probe(t);
      expect(r.status).toBe(401);
      expect(r.body.code).toBe("NO_AUTENTICADO");
    }
  });

  it("token con versión futura o sin usuario en BD (reseteo) → 401", async () => {
    const token = await setup();
    expect((await probe(signToken(5, JWT_SECRET))).status).toBe(401);
    await api.prisma.user.deleteMany(); // auth:reset borra la fila
    expect((await probe(token)).status).toBe(401);
  });
});
