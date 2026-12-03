import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { customer, customerListItem } from "@don-pancho/contract";
import { pendingByCustomer } from "../orders/payments.js";
import { startTestApi } from "../test/harness.js";

type Api = Awaited<ReturnType<typeof startTestApi>>;
let api: Api;
let token: string;

beforeAll(async () => {
  api = await startTestApi();
});
afterAll(() => api.close());
beforeEach(async () => {
  // Orden por las FK Restrict (otros archivos de test dejan órdenes).
  await api.prisma.payment.deleteMany();
  await api.prisma.animalPiece.deleteMany();
  await api.prisma.animal.deleteMany();
  await api.prisma.stockMovement.deleteMany();
  await api.prisma.orderItem.deleteMany();
  await api.prisma.order.deleteMany();
  await api.prisma.product.deleteMany();
  await api.prisma.customer.deleteMany();
  token = await api.ownerToken();
});

const post = (body: unknown) => api.call("POST", "/customers", body, token);
const list = (qs = "") => api.call("GET", `/customers${qs}`, undefined, token);
/** Crea un cliente por la API y devuelve su id. */
async function make(name: string, phone = "5512345678") {
  const r = await post({ name, phone });
  return (r.body as unknown as { id: number }).id;
}
const names = (r: { body: unknown }) => (r.body as { name: string }[]).map((c) => c.name);

describe("auth", () => {
  it("las 4 rutas exigen token → 401 NO_AUTENTICADO", async () => {
    const id = await make("Ana");
    for (const [m, p, b] of [
      ["GET", "/customers", undefined],
      ["POST", "/customers", { name: "x", phone: "5512345678" }],
      ["PATCH", `/customers/${id}`, { name: "x" }],
      ["DELETE", `/customers/${id}`, undefined],
    ] as const) {
      const r = await api.call(m, p, b);
      expect(r.status, `${m} ${p}`).toBe(401);
      expect(r.body.code).toBe("NO_AUTENTICADO");
    }
  });
});

describe("POST /customers", () => {
  it("crea → 201 con la forma del contrato, sin deletedAt, nombre recortado", async () => {
    const r = await post({ name: "  Ana Pérez ", phone: "5512345678" });
    expect(r.status).toBe(201);
    expect(customer.safeParse(r.body).success).toBe(true);
    expect(r.body).toMatchObject({ name: "Ana Pérez", phone: "5512345678" });
    expect(r.body).not.toHaveProperty("deletedAt");
  });

  it.each([
    ["teléfono de 9 dígitos", { name: "Ana", phone: "551234567" }],
    ["teléfono con +52", { name: "Ana", phone: "+525512345678" }],
    ["nombre vacío", { name: "   ", phone: "5512345678" }],
    ["sin teléfono", { name: "Ana" }],
  ])("%s → 400 VALIDACION y no crea", async (_t, body) => {
    const r = await post(body);
    expect(r.status).toBe(400);
    expect(r.body.code).toBe("VALIDACION");
    expect(await api.prisma.customer.count()).toBe(0);
  });
});

describe("GET /customers", () => {
  it("lista ordenada por nombre y excluye borrados", async () => {
    await make("Carlos");
    await make("Ana");
    const borrado = await make("Beto");
    await api.call("DELETE", `/customers/${borrado}`, undefined, token);
    expect(names(await list())).toEqual(["Ana", "Carlos"]);
  });

  it("q busca por nombre sin importar mayúsculas, o por teléfono", async () => {
    await make("Ana Pérez", "5511111111");
    await make("Carlos", "5522222222");
    expect(names(await list("?q=ana"))).toEqual(["Ana Pérez"]);
    expect(names(await list("?q=2222"))).toEqual(["Carlos"]);
    expect(names(await list("?q=zzz"))).toEqual([]);
  });

  it("q vacío o solo espacios → todos; q repetido → 400", async () => {
    await make("Ana");
    await make("Beto");
    expect(names(await list("?q="))).toHaveLength(2);
    expect(names(await list("?q=%20%20"))).toHaveLength(2);
    expect((await list("?q=a&q=b")).status).toBe(400);
  });

  it("no muestra clientes borrados ni con q", async () => {
    const id = await make("Ana");
    await api.call("DELETE", `/customers/${id}`, undefined, token);
    expect(names(await list("?q=ana"))).toEqual([]);
  });
});

describe("PATCH /customers/:id", () => {
  it("cambia solo los campos enviados y devuelve el cliente", async () => {
    const id = await make("Ana", "5511111111");
    const a = await api.call("PATCH", `/customers/${id}`, { name: "Ana María" }, token);
    expect(a.status).toBe(200);
    expect(a.body).toMatchObject({ id, name: "Ana María", phone: "5511111111" });
    const b = await api.call("PATCH", `/customers/${id}`, { phone: "5599999999" }, token);
    expect(b.body).toMatchObject({ name: "Ana María", phone: "5599999999" });
    expect(customer.safeParse(b.body).success).toBe(true);
  });

  it("cuerpo vacío o teléfono inválido → 400 y no cambia", async () => {
    const id = await make("Ana");
    expect((await api.call("PATCH", `/customers/${id}`, {}, token)).status).toBe(400);
    expect((await api.call("PATCH", `/customers/${id}`, { phone: "123" }, token)).status).toBe(400);
    expect((await api.prisma.customer.findUniqueOrThrow({ where: { id } })).phone).toBe("5512345678");
  });

  it("inexistente o borrado → 404 NO_ENCONTRADO", async () => {
    const id = await make("Ana");
    await api.call("DELETE", `/customers/${id}`, undefined, token);
    for (const target of [id, 999999]) {
      const r = await api.call("PATCH", `/customers/${target}`, { name: "x" }, token);
      expect(r.status).toBe(404);
      expect(r.body.code).toBe("NO_ENCONTRADO");
    }
    expect((await api.prisma.customer.findUniqueOrThrow({ where: { id } })).name).toBe("Ana");
  });

  it.each(["abc", "0", "-1", "1.5", "99999999999"])("id inválido %j → 400 VALIDACION", async (bad) => {
    const r = await api.call("PATCH", `/customers/${bad}`, { name: "x" }, token);
    expect(r.status).toBe(400);
    expect(r.body.code).toBe("VALIDACION");
  });
});

describe("DELETE /customers/:id", () => {
  it("204 sin cuerpo, soft delete: la fila queda con deletedAt", async () => {
    const id = await make("Ana");
    const r = await api.call("DELETE", `/customers/${id}`, undefined, token);
    expect(r.status).toBe(204);
    expect(r.body).toEqual({});
    expect((await api.prisma.customer.findUniqueOrThrow({ where: { id } })).deletedAt).not.toBeNull();
  });

  it("borrar dos veces o un id inexistente → 404", async () => {
    const id = await make("Ana");
    await api.call("DELETE", `/customers/${id}`, undefined, token);
    expect((await api.call("DELETE", `/customers/${id}`, undefined, token)).status).toBe(404);
    expect((await api.call("DELETE", "/customers/999999", undefined, token)).status).toBe(404);
  });
});

describe("saldo pendiente por cliente", () => {
  /** Orden directa en BD: líneas [kg, precio] sin tocar stock. */
  async function mkOrder(customerId: number, lines: [string, string][], status: "ACTIVA" | "CANCELADA" = "ACTIVA") {
    const product =
      (await api.prisma.product.findFirst()) ??
      (await api.prisma.product.create({ data: { name: "Lomo", category: "RES_CARNE", price: "100" } }));
    const created = await api.prisma.order.create({
      data: { customerId, concept: "Pedido", status, items: { create: lines.map(([kg, unitPrice]) => ({ productId: product.id, kg, unitPrice })) } },
    });
    return created.id;
  }
  const pay = (orderId: number, amount: string, voided = false) =>
    api.prisma.payment.create({
      data: { orderId, amount, paidAt: new Date(), ...(voided && { voidedAt: new Date(), voidReason: "Error" }) },
    });
  const pendings = (r: { body: unknown }) =>
    Object.fromEntries((r.body as { name: string; pending: string }[]).map((c) => [c.name, c.pending]));
  const asPairs = (m: Map<number, { toFixed(n: number): string }>) => [...m].map(([id, d]) => [id, d.toFixed(2)]);

  it("GET /customers trae pending: suma de lo pendiente de sus órdenes ACTIVA (líneas truncadas, abonos vigentes), '0.00' sin órdenes", async () => {
    const ana = await make("Ana");
    await make("Beto");
    const carlos = await make("Carlos");
    await mkOrder(ana, [["2.505", "3"]]); // 7.51
    const b = await mkOrder(ana, [["2.505", "3"]]); // 7.51
    await pay(b, "0.01");
    await pay(b, "5", true); // anulado: no cuenta
    const cancelled = await mkOrder(ana, [["1", "999"]], "CANCELADA");
    await pay(cancelled, "10"); // una cancelada no debe nada
    await mkOrder(carlos, [["1", "100"]]);

    const r = await list();
    expect(r.status).toBe(200);
    for (const row of r.body as unknown as object[]) expect(customerListItem.safeParse(row).success).toBe(true);
    expect(pendings(r)).toEqual({ Ana: "15.01", Beto: "0.00", Carlos: "100.00" }); // 7.51 + 7.51 − 0.01
    expect(pendings(await list("?q=ana"))).toEqual({ Ana: "15.01" });
  });

  it("pendingByCustomer: todos los clientes con saldo, o solo el pedido; ignora CANCELADA", async () => {
    const ana = await make("Ana");
    const beto = await make("Beto");
    await mkOrder(ana, [["1", "100"]]);
    await mkOrder(beto, [["2", "100"]]);
    await mkOrder(beto, [["1", "100"]], "CANCELADA");
    expect(asPairs(await pendingByCustomer(api.prisma, {})).sort()).toEqual([[ana, "100.00"], [beto, "200.00"]].sort());
    expect(asPairs(await pendingByCustomer(api.prisma, { customerId: beto }))).toEqual([[beto, "200.00"]]);
    expect((await pendingByCustomer(api.prisma, { customerId: 999999 })).size).toBe(0);
  });

  it("POST y PATCH siguen devolviendo el cliente (sin pending)", async () => {
    const created = await post({ name: "Ana", phone: "5512345678" });
    expect(created.body).not.toHaveProperty("pending");
    const id = (created.body as unknown as { id: number }).id;
    expect((await api.call("PATCH", `/customers/${id}`, { name: "Ana M" }, token)).body).not.toHaveProperty("pending");
  });
});
