// BD aparte de la de desarrollo: los tests borran tablas. Crearla una vez:
//   docker compose exec db createdb -U donpancho donpancho_test
export const TEST_DB_URL =
  process.env.TEST_DATABASE_URL ?? "postgresql://donpancho:donpancho@localhost:5432/donpancho_test";
