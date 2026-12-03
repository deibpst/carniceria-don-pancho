import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { me, type CustomerListItem, type Order, type Product, type Statement } from "@don-pancho/contract";
import { JWT_SECRET, SETUP_CODE, SETUP_CODE_MENUDEO, startTestApi } from "./test/harness.js";
import { resetData } from "./test/reset.js";
import { signToken } from "./auth/token.js";

type Api = Awaited<ReturnType<typeof startTestApi>>;
let api: Api;
const NOW = new Date("2026-11-18T18:00:00Z");
const DAY = "2026-11-10T06:00:00.000Z";

beforeAll(async () => {
  api = await startTestApi({ setupCode: SETUP_CODE, setupCodeMenudeo: SETUP_CODE_MENUDEO, now: () => NOW });
});
afterAll(async () => {
  await api.prisma.user.deleteMany();
  await api.close();
});
beforeEach(async () => {
  await resetData(api.prisma);
  await api.prisma.user.deleteMany();
});

const account = { user: "don", password: "clave1234" };

describe("cuentas por perfil", () => {
  const setup = (setupCode: string, user: string) => api.call("POST", "/auth/setup", { ...account, setupCode, user });

  it("el código decide el perfil; status.canSetup se apaga al crear ambas", async () => {
    const a = await setup(SETUP_CODE_MENUDEO, "menudeo");
    expect((await api.call("GET", "/auth/me", undefined, a.body.token)).body).toEqual({ profile: "MENUDEO" });
    expect((await api.call("GET", "/auth/status")).body).toEqual({ configured: true, canSetup: true });
    const b = await setup(SETUP_CODE, "don");
    const r = await api.call("GET", "/auth/me", undefined, b.body.token);
    expect(me.safeParse(r.body).success).toBe(true);
    expect(r.body).toEqual({ profile: "PRINCIPAL" });
    expect((await api.call("GET", "/auth/status")).body).toEqual({ configured: true, canSetup: false });
    for (const code of [SETUP_CODE, SETUP_CODE_MENUDEO, "mal"]) expect((await setup(code, "otro")).status).toBe(409);
  });

  it("código de un perfil ya creado o equivocado, faltando el otro → 403", async () => {
    await setup(SETUP_CODE, "don");
    for (const code of [SETUP_CODE, "mal"]) expect((await setup(code, "otro")).status).toBe(403);
    expect(await api.prisma.user.count()).toBe(1);
  });

  it("usuario repetido al crear o renombrar → 400 con mensaje", async () => {
    await setup(SETUP_CODE, "don");
    const dup = await setup(SETUP_CODE_MENUDEO, "don");
    expect([dup.status, dup.body.code, dup.body.message]).toEqual([400, "VALIDACION", "Ese usuario ya existe"]);
    const m = await setup(SETUP_CODE_MENUDEO, "menudeo");
    const ren = await api.call("PATCH", "/auth/account", { currentPassword: "clave1234", user: "don" }, m.body.token);
    expect([ren.status, ren.body.message]).toEqual([400, "Ese usuario ya existe"]);
  });

  it("cambiar credenciales de un perfil no toca al otro ni cierra su sesión; el login entra a su perfil", async () => {
    const owner = await api.ownerToken();
    const m = await api.menudeoToken();
    const r = await api.call("PATCH", "/auth/account", { currentPassword: "clave1234", user: "mostrador" }, m);
    expect(r.status).toBe(200);
    expect((await api.call("GET", "/auth/me", undefined, owner)).status).toBe(200);
    expect((await api.call("GET", "/auth/me", undefined, m)).status).toBe(401);
    expect((await api.prisma.user.findUniqueOrThrow({ where: { id: 1 } })).username).toBe("don");
    const login = await api.call("POST", "/auth/login", { ...account, user: "mostrador" });
    expect((await api.call("GET", "/auth/me", undefined, login.body.token)).body).toEqual({ profile: "MENUDEO" });
  });

  it("un token no vale para el otro usuario aunque coincida la versión", async () => {
    await api.ownerToken();
    await api.menudeoToken();
    const { tokenVersion } = await api.prisma.user.findUniqueOrThrow({ where: { id: 1 } });
    await api.prisma.user.update({ where: { id: 2 }, data: { tokenVersion: tokenVersion + 1 } });
    expect((await api.call("GET", "/auth/me", undefined, signToken(tokenVersion, JWT_SECRET, 2))).status).toBe(401);
  });
});

describe.each(["PRINCIPAL", "MENUDEO"] as const)("aislamiento: %s no alcanza lo del otro perfil", (mine) => {
  let token: string; // el que prueba
  let other: string; // dueño de lo ajeno
  let c: number;
  let theirs: { product: number; order: number; payment: number };
  let ownProduct: number;
  const category = { PRINCIPAL: "RES_CARNE", MENUDEO: "MENUDEO_RES" } as const;
  const their = mine === "PRINCIPAL" ? "MENUDEO" : "PRINCIPAL";

  const call = (method: string, path: string, body?: unknown, t = token) => api.call(method, path, body, t);
  const line = (productId: number) => ({ productId, kg: "1", unitPrice: "100" });
  const mkProduct = async (t: string, cat: string, name: string) =>
    ((await call("POST", "/products", { name, category: cat, price: "100" }, t)).body as unknown as Product).id;
  const mkOrder = async (t: string, productId: number) =>
    (await call("POST", "/orders", { customerId: c, concept: "Pedido", items: [line(productId)], date: DAY, confirmOverstock: true }, t))
      .body as unknown as Order;

  beforeEach(async () => {
    const principal = await api.ownerToken();
    const menudeo = await api.menudeoToken();
    [token, other] = mine === "PRINCIPAL" ? [principal, menudeo] : [menudeo, principal];
    c = (await api.prisma.customer.create({ data: { name: "Ana", phone: "5512345678" } })).id;
    ownProduct = await mkProduct(token, category[mine], "Mío");
    const product = await mkProduct(other, category[their], "Ajeno");
    const o = await mkOrder(other, product);
    const paid = (await call("POST", `/orders/${o.id}/payments`, { amount: "10", paidAt: DAY }, other)).body as unknown as Order;
    theirs = { product, order: o.id, payment: paid.payments[0]!.id };
  });

  it("productos: lista solo lo propio; ajenos 404; no se crea ni se cruza de categoría", async () => {
    const list = (await call("GET", "/products")).body as unknown as Product[];
    expect(list.map((p) => p.name)).toEqual(["Mío"]);
    expect((await call("GET", `/products?category=${category[their]}`)).body).toEqual([]);
    expect((await call("POST", "/products", { name: "x", category: category[their], price: "1" })).status).toBe(400);
    expect((await call("PATCH", `/products/${theirs.product}`, { price: "1" })).status).toBe(404);
    expect((await call("PATCH", `/products/${ownProduct}`, { category: category[their] })).status).toBe(400);
    expect((await call("POST", `/products/${theirs.product}/stock-adjust`, { deltaKg: "5" })).status).toBe(404);
    expect((await call("GET", `/products/${theirs.product}/last-price`)).status).toBe(404);
    const p = await api.prisma.product.findUniqueOrThrow({ where: { id: theirs.product } });
    expect([p.price.toFixed(2), p.stockKg.toFixed(3)]).toEqual(["100.00", "-1.000"]);
  });

  it("órdenes: no se listan, ven, editan, cancelan, abonan, anulan ni anotan (404, también canceladas)", async () => {
    expect((await call("GET", "/orders")).body).toEqual([]);
    const paths: [string, string, unknown?][] = [
      ["GET", `/orders/${theirs.order}`],
      ["PUT", `/orders/${theirs.order}`, { customerId: c, concept: "x", items: [line(ownProduct)] }],
      ["POST", `/orders/${theirs.order}/cancel`],
      ["POST", `/orders/${theirs.order}/payments`, { amount: "1", paidAt: DAY }],
      ["POST", `/orders/${theirs.order}/payments/${theirs.payment}/void`, { reason: "x" }],
      ["POST", `/orders/${theirs.order}/notes`, { text: "x" }],
    ];
    for (const [method, path, body] of paths) expect([path, (await call(method, path, body)).status]).toEqual([path, 404]);
    const row = await api.prisma.order.findUniqueOrThrow({ where: { id: theirs.order }, include: { payments: true, notes: true } });
    expect([row.status, row.concept, row.payments.length, row.payments[0]!.voidedAt, row.notes.length]).toEqual(["ACTIVA", "Pedido", 1, null, 0]);
    await call("POST", `/orders/${theirs.order}/cancel`, undefined, other);
    for (const [method, path, body] of paths) expect([path, (await call(method, path, body)).status]).toEqual([path, 404]);
  });

  it("no se arma una orden con productos del otro", async () => {
    const r = await call("POST", "/orders", { customerId: c, concept: "x", items: [line(theirs.product)] });
    expect(r.status).toBe(404);
    const o = await mkOrder(token, ownProduct);
    expect((await call("PUT", `/orders/${o.id}`, { customerId: c, concept: "x", items: [line(theirs.product)] })).status).toBe(404);
  });

  it("clientes y estado de cuenta: ni deuda, órdenes ni abonos ajenos; el abono general no los paga", async () => {
    await mkOrder(token, ownProduct);
    await call("PUT", `/customers/${c}/opening-balance`, { amount: "50", date: DAY });
    const list = (await call("GET", "/customers")).body as unknown as CustomerListItem[];
    expect(list[0]!.pending).toBe("150.00");
    const s = (await call("GET", `/customers/${c}/statement?period=month`)).body as unknown as Statement;
    expect(s).toMatchObject({ profile: mine, total: "100.00", previousBalance: "50.00", paidInPeriod: "0.00", balance: "150.00" });
    expect(s.orders).toHaveLength(1);
    expect(s.payments).toEqual([]);
    const over = await call("POST", `/customers/${c}/payments`, { amount: "151", paidAt: DAY });
    expect(over.body.details).toEqual({ pending: "150.00" });
    await call("POST", `/customers/${c}/payments`, { amount: "150", paidAt: DAY });
    expect(await api.prisma.payment.count({ where: { orderId: theirs.order } })).toBe(1);
  });

  it("saldo inicial compartido: el otro lo ve, lo abona y lo anula", async () => {
    await call("PUT", `/customers/${c}/opening-balance`, { amount: "50", date: DAY });
    const s = (await call("GET", `/customers/${c}/statement?period=month`, undefined, other)).body as unknown as Statement;
    expect(s.openingBalance?.amount).toBe("50.00");
    const paid = await call("POST", `/customers/${c}/payments`, { amount: "20", paidAt: DAY }, other);
    const part = (paid.body as unknown as { payments: { id: number; orderId: number }[] }).payments[0]!;
    expect(part.orderId).toBe(s.openingBalance!.orderId);
    expect((await call("POST", `/orders/${part.orderId}/payments/${part.id}/void`, { reason: "x" })).status).toBe(200);
  });

  it("borrar cliente: bloqueado si debe en órdenes del otro (sin montos); permitido si no", async () => {
    const r = await call("DELETE", `/customers/${c}`);
    expect([r.status, r.body.code, r.body.details]).toEqual([409, "SALDO_EN_OTRO_PERFIL", undefined]);
    expect(r.body.message).not.toMatch(/\d/);
    await call("POST", `/orders/${theirs.order}/cancel`, undefined, other);
    await mkOrder(token, ownProduct); // deuda propia no bloquea
    expect((await call("DELETE", `/customers/${c}`)).status).toBe(204);
  });
});

describe("menudeo es todo por kg", () => {
  it("sin animales (404) ni productos por pieza (400)", async () => {
    await api.ownerToken();
    const m = await api.menudeoToken();
    expect((await api.call("GET", "/animals", undefined, m)).status).toBe(404);
    expect((await api.call("POST", "/animals", { name: "x", pieces: [{ productId: 1, quantity: 1 }] }, m)).status).toBe(404);
    const body = { name: "Maciza", category: "MENUDEO_PUERCO", price: "100" };
    expect((await api.call("POST", "/products", { ...body, countsPieces: true }, m)).status).toBe(400);
    const p = (await api.call("POST", "/products", body, m)).body as unknown as Product;
    expect((await api.call("PATCH", `/products/${p.id}`, { countsPieces: true }, m)).status).toBe(400);
  });
});
