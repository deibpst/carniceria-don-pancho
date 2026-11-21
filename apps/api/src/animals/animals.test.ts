import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { animal, product } from "@don-pancho/contract";
import { lockProducts } from "../orders/stock.js";
import { startTestApi } from "../test/harness.js";

type Api = Awaited<ReturnType<typeof startTestApi>>;
let api: Api;
let token: string;

beforeAll(async () => {
  api = await startTestApi();
});
afterAll(() => api.close());
beforeEach(async () => {
  // Orden por las FK Restrict.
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

const list = () => api.call("GET", "/animals", undefined, token);
const post = (body: unknown) => api.call("POST", "/animals", body, token);
const put = (id: number | string, body: unknown) => api.call("PUT", `/animals/${id}`, body, token);
const arrive = (id: number | string, body: unknown) => api.call("POST", `/animals/${id}/arrivals`, body, token);
const rows = (r: { body: unknown }) => r.body as unknown as { id: number; name: string; pieces: { productId: number; quantity: number; productName: string }[] }[];
const one = (r: { body: unknown }) => rows({ body: [r.body] })[0]!;

/** Producto por pieza (o no) directo en BD: el interruptor `countsPieces` llega con otra parte de la app. */
async function make(name: string, countsPieces = true) {
  return (await api.prisma.product.create({ data: { name, category: "RES_CARNE", price: "100", countsPieces } })).id;
}
/** Animal por la API con piezas [productId, quantity]; devuelve su id. */
async function makeAnimal(name: string, pieces: [number, number][]) {
  const r = await post({ name, pieces: pieces.map(([productId, quantity]) => ({ productId, quantity })) });
  expect(r.status).toBe(201);
  return one(r).id;
}
const stockPieces = async (id: number) => (await api.prisma.product.findUniqueOrThrow({ where: { id } })).stockPieces;
const piecesOf = async (animalId: number) =>
  (await api.prisma.animalPiece.findMany({ where: { animalId }, orderBy: { productId: "asc" } })).map((p) => [p.productId, p.quantity]);

describe("auth", () => {
  it("las 4 rutas exigen token → 401 NO_AUTENTICADO", async () => {
    const p = await make("Pezcuezo");
    const a = await makeAnimal("Becerro", [[p, 1]]);
    for (const [m, path, b] of [
      ["GET", "/animals", undefined],
      ["POST", "/animals", { name: "x", pieces: [{ productId: p, quantity: 1 }] }],
      ["PUT", `/animals/${a}`, { name: "x", pieces: [{ productId: p, quantity: 1 }] }],
      ["POST", `/animals/${a}/arrivals`, { count: 1 }],
    ] as const) {
      const r = await api.call(m, path, b);
      expect(r.status, `${m} ${path}`).toBe(401);
      expect(r.body.code).toBe("NO_AUTENTICADO");
    }
    expect(await stockPieces(p)).toBe(0);
  });
});

describe("POST /animals", () => {
  it("crea → 201 con la forma del contrato; nombre sin espacios; piezas ordenadas por productId con productName", async () => {
    const a = await make("Cuarto trasero");
    const b = await make("Pezcuezo");
    const r = await post({ name: "  Becerro ", pieces: [{ productId: b, quantity: 1 }, { productId: a, quantity: 2 }] });
    expect(r.status).toBe(201);
    expect(animal.safeParse(r.body).success).toBe(true);
    expect(one(r).name).toBe("Becerro");
    expect(one(r).pieces).toEqual([
      { productId: a, productName: "Cuarto trasero", quantity: 2 },
      { productId: b, productName: "Pezcuezo", quantity: 1 },
    ]);
  });

  it.each([
    ["sin piezas", () => ({ name: "Becerro", pieces: [] })],
    ["sin campo pieces", () => ({ name: "Becerro" })],
    ["nombre vacío", (p: number) => ({ name: "  ", pieces: [{ productId: p, quantity: 1 }] })],
    ["cantidad 0", (p: number) => ({ name: "Becerro", pieces: [{ productId: p, quantity: 0 }] })],
    ["cantidad 1.5", (p: number) => ({ name: "Becerro", pieces: [{ productId: p, quantity: 1.5 }] })],
    ["cantidad como string", (p: number) => ({ name: "Becerro", pieces: [{ productId: p, quantity: "2" }] })],
    ["producto repetido", (p: number) => ({ name: "Becerro", pieces: [{ productId: p, quantity: 1 }, { productId: p, quantity: 2 }] })],
  ])("%s → 400 VALIDACION y no crea", async (_t, body) => {
    const p = await make("Pezcuezo");
    const r = await post(body(p));
    expect(r.status).toBe(400);
    expect(r.body.code).toBe("VALIDACION");
    expect(await api.prisma.animal.count()).toBe(0);
  });

  it("producto que no es por pieza → 400 VALIDACION con el nombre y no crea nada", async () => {
    const ok = await make("Pezcuezo");
    const kg = await make("Lomo", false);
    const r = await post({ name: "Becerro", pieces: [{ productId: ok, quantity: 1 }, { productId: kg, quantity: 1 }] });
    expect(r.status).toBe(400);
    expect(r.body.code).toBe("VALIDACION");
    expect(r.body.message).toContain("Lomo");
    expect(await api.prisma.animal.count()).toBe(0);
    expect(await api.prisma.animalPiece.count()).toBe(0);
  });

  it("producto inexistente → 404 NO_ENCONTRADO con details.productIds y no crea", async () => {
    const ok = await make("Pezcuezo");
    const r = await post({ name: "Becerro", pieces: [{ productId: ok, quantity: 1 }, { productId: 999999, quantity: 1 }] });
    expect(r.status).toBe(404);
    expect(r.body.code).toBe("NO_ENCONTRADO");
    expect(r.body.details).toEqual({ productIds: [999999] });
    expect(await api.prisma.animal.count()).toBe(0);
  });

  it("nombre repetido (también tras recortar espacios) → 400 VALIDACION y no crea otro", async () => {
    const p = await make("Pezcuezo");
    await makeAnimal("Becerro", [[p, 1]]);
    for (const name of ["Becerro", " Becerro "]) {
      const r = await post({ name, pieces: [{ productId: p, quantity: 3 }] });
      expect(r.status, name).toBe(400);
      expect(r.body.code).toBe("VALIDACION");
      expect(r.body.message).toBe("Ya existe un animal con ese nombre");
    }
    expect(await api.prisma.animal.count()).toBe(1);
  });
});

describe("GET /animals", () => {
  it("sin animales → []", async () => {
    const r = await list();
    expect(r.status).toBe(200);
    expect(r.body).toEqual([]);
  });

  it("ordena por nombre y cada animal cumple el contrato", async () => {
    const p = await make("Pezcuezo");
    await makeAnimal("Res", [[p, 4]]);
    await makeAnimal("Becerro", [[p, 1]]);
    const r = await list();
    expect(r.status).toBe(200);
    expect(rows(r).map((a) => a.name)).toEqual(["Becerro", "Res"]);
    expect(rows(r).every((a) => animal.safeParse(a).success)).toBe(true);
  });
});

describe("PUT /animals/:id", () => {
  it("reemplaza nombre y piezas (las que no vienen se quitan) → 200 con el animal", async () => {
    const a = await make("A");
    const b = await make("B");
    const c = await make("C");
    const id = await makeAnimal("Becerro", [[a, 1], [b, 2]]);
    const r = await put(id, { name: "Ternera", pieces: [{ productId: b, quantity: 5 }, { productId: c, quantity: 1 }] });
    expect(r.status).toBe(200);
    expect(animal.safeParse(r.body).success).toBe(true);
    expect(one(r)).toMatchObject({ id, name: "Ternera" });
    expect(await piecesOf(id)).toEqual([[b, 5], [c, 1]]);
    expect(rows(await list())[0]!.pieces.map((x) => x.productName)).toEqual(["B", "C"]);
  });

  it("conservar su propio nombre es válido", async () => {
    const a = await make("A");
    const id = await makeAnimal("Becerro", [[a, 1]]);
    const r = await put(id, { name: " Becerro ", pieces: [{ productId: a, quantity: 3 }] });
    expect(r.status).toBe(200);
    expect(await piecesOf(id)).toEqual([[a, 3]]);
  });

  it("nombre de otro animal → 400 VALIDACION y no cambia nada", async () => {
    const a = await make("A");
    await makeAnimal("Res", [[a, 1]]);
    const id = await makeAnimal("Becerro", [[a, 2]]);
    for (const name of ["Res", " Res "]) {
      const r = await put(id, { name, pieces: [{ productId: a, quantity: 9 }] });
      expect(r.status, name).toBe(400);
      expect(r.body.code).toBe("VALIDACION");
      expect(r.body.message).toBe("Ya existe un animal con ese nombre");
    }
    expect((await api.prisma.animal.findUniqueOrThrow({ where: { id } })).name).toBe("Becerro");
    expect(await piecesOf(id)).toEqual([[a, 2]]);
  });

  it.each([
    ["sin piezas", () => ({ name: "Becerro", pieces: [] })],
    ["cantidad 0", (p: number) => ({ name: "Becerro", pieces: [{ productId: p, quantity: 0 }] })],
    ["cantidad 1.5", (p: number) => ({ name: "Becerro", pieces: [{ productId: p, quantity: 1.5 }] })],
    ["producto repetido", (p: number) => ({ name: "Becerro", pieces: [{ productId: p, quantity: 1 }, { productId: p, quantity: 2 }] })],
    ["nombre vacío", (p: number) => ({ name: " ", pieces: [{ productId: p, quantity: 1 }] })],
  ])("%s → 400 y conserva las piezas", async (_t, body) => {
    const a = await make("A");
    const id = await makeAnimal("Becerro", [[a, 2]]);
    const r = await put(id, body(a));
    expect(r.status).toBe(400);
    expect(r.body.code).toBe("VALIDACION");
    expect(await piecesOf(id)).toEqual([[a, 2]]);
  });

  it("producto que no es por pieza → 400 y conserva las piezas anteriores (atómico)", async () => {
    const a = await make("A");
    const kg = await make("Lomo", false);
    const id = await makeAnimal("Becerro", [[a, 2]]);
    const r = await put(id, { name: "Otro", pieces: [{ productId: kg, quantity: 1 }] });
    expect(r.status).toBe(400);
    expect(r.body.code).toBe("VALIDACION");
    expect(r.body.message).toContain("Lomo");
    expect(await piecesOf(id)).toEqual([[a, 2]]);
    expect((await api.prisma.animal.findUniqueOrThrow({ where: { id } })).name).toBe("Becerro");
  });

  it("producto inexistente → 404 con details y conserva las piezas anteriores", async () => {
    const a = await make("A");
    const id = await makeAnimal("Becerro", [[a, 2]]);
    const r = await put(id, { name: "Otro", pieces: [{ productId: 999999, quantity: 1 }] });
    expect(r.status).toBe(404);
    expect(r.body.code).toBe("NO_ENCONTRADO");
    expect(r.body.details).toEqual({ productIds: [999999] });
    expect(await piecesOf(id)).toEqual([[a, 2]]);
    expect((await api.prisma.animal.findUniqueOrThrow({ where: { id } })).name).toBe("Becerro");
  });

  it("animal inexistente → 404; id inválido → 400", async () => {
    const a = await make("A");
    const body = { name: "x", pieces: [{ productId: a, quantity: 1 }] };
    const r = await put(999999, body);
    expect(r.status).toBe(404);
    expect(r.body.code).toBe("NO_ENCONTRADO");
    expect((await put("abc", body)).status).toBe(400);
  });
});

describe("POST /animals/:id/arrivals", () => {
  it("suma quantity × count a cada pieza, devuelve los productos y deja bitácora LLEGADA_ANIMAL ordenada por productId", async () => {
    const pezcuezo = await make("Pezcuezo");
    const delantero = await make("Cuarto delantero");
    const trasero = await make("Cuarto trasero");
    await api.prisma.product.update({ where: { id: delantero }, data: { stockPieces: 3, stockKg: "7.5" } });
    // Piezas dadas en desorden: la llegada las aplica por productId.
    const id = await makeAnimal("Becerro", [[trasero, 2], [pezcuezo, 1], [delantero, 2]]);
    const r = await arrive(id, { count: 2 });
    expect(r.status).toBe(200);
    const body = r.body as unknown as { id: number; stockPieces: number; stockKg: string }[];
    expect(body.every((p) => product.safeParse(p).success)).toBe(true);
    expect(body.map((p) => [p.id, p.stockPieces])).toEqual([[pezcuezo, 2], [delantero, 7], [trasero, 4]]);
    expect(await stockPieces(pezcuezo)).toBe(2);
    expect(await stockPieces(delantero)).toBe(7);
    expect(await stockPieces(trasero)).toBe(4);
    expect(body.find((p) => p.id === delantero)!.stockKg).toBe("7.500"); // los kg no se tocan
    const mov = await api.prisma.stockMovement.findMany({ orderBy: { id: "asc" } });
    expect(mov.map((m) => [m.productId, m.deltaPieces, m.deltaKg.toFixed(3), m.reason, m.note, m.orderId])).toEqual([
      [pezcuezo, 2, "0.000", "LLEGADA_ANIMAL", "Llegada: 2 × Becerro", null],
      [delantero, 4, "0.000", "LLEGADA_ANIMAL", "Llegada: 2 × Becerro", null],
      [trasero, 4, "0.000", "LLEGADA_ANIMAL", "Llegada: 2 × Becerro", null],
    ]);
  });

  it("la nota del usuario se agrega a la de la bitácora; una nota vacía no", async () => {
    const p = await make("Pezcuezo");
    const id = await makeAnimal("Becerro", [[p, 1]]);
    await arrive(id, { count: 1, note: "  camión 3 " });
    await arrive(id, { count: 1, note: "   " });
    const notes = (await api.prisma.stockMovement.findMany({ orderBy: { id: "asc" } })).map((m) => m.note);
    expect(notes).toEqual(["Llegada: 1 × Becerro · camión 3", "Llegada: 1 × Becerro"]);
  });

  it("dos llegadas seguidas acumulan; las simultáneas no pierden ninguna", async () => {
    const a = await make("A");
    const b = await make("B");
    const id = await makeAnimal("Becerro", [[a, 1], [b, 2]]);
    await arrive(id, { count: 3 });
    expect(await stockPieces(a)).toBe(3);
    expect(await stockPieces(b)).toBe(6);
    const all = await Promise.all(Array.from({ length: 5 }, () => arrive(id, { count: 1 })));
    expect(all.map((r) => r.status)).toEqual([200, 200, 200, 200, 200]);
    expect(await stockPieces(a)).toBe(8);
    expect(await stockPieces(b)).toBe(16);
    expect(await api.prisma.stockMovement.count()).toBe(2 + 10);
  });

  it("count 100 es válido (tope)", async () => {
    const p = await make("Pezcuezo");
    const id = await makeAnimal("Becerro", [[p, 3]]);
    expect((await arrive(id, { count: 100 })).status).toBe(200);
    expect(await stockPieces(p)).toBe(300);
  });

  it.each([
    ["0", { count: 0 }],
    ["101", { count: 101 }],
    ["1.5", { count: 1.5 }],
    ["-1", { count: -1 }],
    ["como string", { count: "2" }],
    ["sin count", { note: "x" }],
  ])("count %s → 400 VALIDACION y no cambia nada", async (_t, body) => {
    const p = await make("Pezcuezo");
    const id = await makeAnimal("Becerro", [[p, 1]]);
    const r = await arrive(id, body);
    expect(r.status).toBe(400);
    expect(r.body.code).toBe("VALIDACION");
    expect(await stockPieces(p)).toBe(0);
    expect(await api.prisma.stockMovement.count()).toBe(0);
  });

  it("si un producto dejó de ser por pieza → 400 VALIDACION con su nombre y no se escribe nada (rollback total)", async () => {
    const a = await make("A");
    const b = await make("Cuarto delantero");
    const id = await makeAnimal("Becerro", [[a, 1], [b, 2]]);
    await api.prisma.product.update({ where: { id: b }, data: { countsPieces: false } });
    const r = await arrive(id, { count: 2 });
    expect(r.status).toBe(400);
    expect(r.body.code).toBe("VALIDACION");
    expect(r.body.message).toContain("Cuarto delantero");
    expect(await stockPieces(a)).toBe(0);
    expect(await stockPieces(b)).toBe(0);
    expect(await api.prisma.stockMovement.count()).toBe(0);
  });

  it("si falla a mitad del ciclo, la transacción deshace lo ya escrito (rollback real, no solo la validación previa)", async () => {
    const a = await make("A");
    const b = await make("B");
    // El 2.º producto desborda el Int de stockPieces al incrementar: el UPDATE falla (500 INTERNO esperado) tras haber escrito el 1.º.
    await api.prisma.product.update({ where: { id: b }, data: { stockPieces: 2147483647 } });
    const id = await makeAnimal("Becerro", [[a, 1], [b, 1]]);
    const r = await arrive(id, { count: 1 });
    expect(r.status).toBe(500);
    expect(await stockPieces(a)).toBe(0);
    expect(await stockPieces(b)).toBe(2147483647);
    expect(await api.prisma.stockMovement.count()).toBe(0);
  });

  it("animal inexistente → 404 y sin bitácora; id inválido → 400", async () => {
    const r = await arrive(999999, { count: 1 });
    expect(r.status).toBe(404);
    expect(r.body.code).toBe("NO_ENCONTRADO");
    expect(await api.prisma.stockMovement.count()).toBe(0);
    expect((await arrive("abc", { count: 1 })).status).toBe(400);
  });
});

// Apagar `countsPieces` (PATCH /products/:id) toma el candado de la fila del producto y revisa si es pieza de un animal.
// Crear/editar animales y registrar llegadas toman el mismo candado antes de leer `countsPieces`; sin él, un PATCH puede
// confirmarse entre el chequeo y la escritura y quedar un animal (o un incremento de piezas) sobre un producto por kg.
describe("concurrencia con apagar countsPieces", () => {
  const ROUNDS = 20;
  const patchOff = (id: number) => api.call("PATCH", `/products/${id}`, { countsPieces: false }, token);
  const noByKgPieces = () => api.prisma.animalPiece.count({ where: { product: { countsPieces: false } } });

  it("PATCH apagar vs POST /animals: el PATCH gana (animal 400) o el animal gana (PATCH 409), nunca ambos", async () => {
    for (let i = 0; i < ROUNDS; i++) {
      const p = await make(`P${i}`);
      const [off, created] = await Promise.all([patchOff(p), post({ name: `A${i}`, pieces: [{ productId: p, quantity: 1 }] })]);
      const outcome = [off.status, off.body.code ?? "", created.status];
      expect([[200, "", 400], [409, "PRODUCTO_EN_ANIMAL", 201]], `ronda ${i}: ${outcome}`).toContainEqual(outcome);
      expect(await noByKgPieces(), `ronda ${i}`).toBe(0);
    }
  });

  it("PATCH apagar vs PUT /animals/:id que agrega ese producto: igual", async () => {
    const q = await make("Q");
    for (let i = 0; i < ROUNDS; i++) {
      const p = await make(`P${i}`);
      const id = await makeAnimal(`A${i}`, [[q, 1]]);
      const [off, edited] = await Promise.all([
        patchOff(p),
        put(id, { name: `A${i}`, pieces: [{ productId: q, quantity: 1 }, { productId: p, quantity: 1 }] }),
      ]);
      const outcome = [off.status, off.body.code ?? "", edited.status];
      expect([[200, "", 400], [409, "PRODUCTO_EN_ANIMAL", 200]], `ronda ${i}: ${outcome}`).toContainEqual(outcome);
      expect(await noByKgPieces(), `ronda ${i}`).toBe(0);
    }
  });

  // Determinista: el 3-way de abajo casi nunca cae en la ventana. Aquí un "PATCH en vuelo" (candado + quitar el producto del
  // animal + apagar el modo, sin confirmar) retiene la fila mientras la llegada ya leyó la receta.
  it("llegada que espera el candado de un producto que se apaga: revalida y no suma piezas (400, nada escrito)", async () => {
    const p = await make("P");
    const q = await make("Q");
    const id = await makeAnimal("Becerro", [[p, 1], [q, 1]]);
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    let locked!: () => void;
    const hasLock = new Promise<void>((r) => (locked = r));
    const patchInFlight = api.prisma.$transaction(async (tx) => {
      await lockProducts(tx, [p]);
      locked();
      await gate;
      await tx.animalPiece.deleteMany({ where: { productId: p } });
      await tx.product.update({ where: { id: p }, data: { countsPieces: false } });
    });
    await hasLock;
    const arrival = arrive(id, { count: 1 });
    await new Promise((r) => setTimeout(r, 300)); // la llegada ya leyó la receta; con candado queda esperando, sin él ya habría escrito
    release();
    await patchInFlight;
    const r = await arrival;
    expect(r.status).toBe(400);
    expect(r.body.code).toBe("VALIDACION");
    expect(r.body.message).toContain('"P"');
    expect(await stockPieces(p)).toBe(0);
    expect(await stockPieces(q)).toBe(0);
    expect(await api.prisma.stockMovement.count()).toBe(0);
  });

  it("llegada vs PUT que quita el producto vs PATCH apagar: nunca suma piezas a un producto que quedó por kg, sin 500", async () => {
    for (let i = 0; i < ROUNDS; i++) {
      const p = await make(`P${i}`);
      const q = await make(`Q${i}`);
      const id = await makeAnimal(`A${i}`, [[p, 1], [q, 1]]);
      const rs = await Promise.all([
        arrive(id, { count: 1 }),
        put(id, { name: `A${i}`, pieces: [{ productId: q, quantity: 1 }] }),
        patchOff(p),
      ]);
      expect(rs.map((r) => r.status).filter((s) => s >= 500), `ronda ${i}: ${rs.map((r) => r.status)}`).toEqual([]);
      const row = await api.prisma.product.findUniqueOrThrow({ where: { id: p } });
      expect(row.countsPieces || row.stockPieces === 0, `ronda ${i}: por kg con ${row.stockPieces} piezas`).toBe(true);
      expect(await noByKgPieces(), `ronda ${i}`).toBe(0);
    }
  });
});
