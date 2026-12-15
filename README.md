# 💰 AlCentavo

App de finanzas personales: cuentas, categorías, movimientos, transferencias, presupuestos mensuales y reportes.

**Stack:** Node 24 + Express 5 · PostgreSQL 16 · JWT · Zod · Frontend SPA (HTML/CSS/JS sin build) servido con nginx · Docker Compose.

## Arranque (Docker)

```bash
cp .env.example .env        # edita POSTGRES_PASSWORD y JWT_SECRET
docker compose up --build
```

- App web: http://localhost:8080
- API directa: http://localhost:3000 (el frontend la usa vía `/api`)

> El esquema SQL solo se carga la primera vez (volumen vacío). Si cambias `schema.sql`: `docker compose down -v`.

## Desarrollo sin Docker

```bash
cd backend && npm install
# necesitas un Postgres con el esquema cargado: psql -f db/schema.sql
DATABASE_URL=postgres://user:pass@localhost:5432/alcentavo JWT_SECRET=algo npm run dev
API_URL=http://localhost:3000 npm test     # pruebas de integración (con la API corriendo)
```

## API

Todas las rutas (salvo `/auth/*` y `/health`) requieren `Authorization: Bearer <token>`.

| Método | Ruta | Descripción |
|---|---|---|
| POST | `/auth/register`, `/auth/login` | Registro (crea categorías y cuenta "Efectivo" por defecto) / login |
| GET | `/auth/me` | Perfil |
| GET/POST | `/accounts` | Listar (con saldo calculado) / crear |
| GET/PUT/DELETE | `/accounts/:id` | Detalle / editar / borrar |
| GET/POST | `/categories` (`?type=`) | Listar / crear |
| PUT/DELETE | `/categories/:id` | Renombrar / borrar |
| GET | `/transactions` | Filtros: `account_id, category_id, type, from, to, search, limit, offset` |
| POST | `/transactions` | Crear ingreso/gasto |
| POST | `/transactions/transfer` | Transferencia entre cuentas (misma moneda) |
| PUT/DELETE | `/transactions/:id` | Editar / borrar (borrar una transferencia elimina ambos lados) |
| GET/POST | `/budgets` (`?month=&year=`) | Listar con gasto acumulado / crear o actualizar límite |
| PUT/DELETE | `/budgets/:id` | Editar límite / borrar |
| GET | `/reports/summary?month=&year=` | Ingresos, gastos, balance, gastos por categoría, saldo total |
| GET | `/reports/monthly?year=` | Ingresos y gastos de los 12 meses |

Las transferencias no cuentan como ingreso ni gasto en reportes y presupuestos.

## Seguridad

Contraseñas con bcrypt, JWT, validación con Zod, consultas parametrizadas, aislamiento de datos por usuario, límite de intentos en `/auth`, y escape de HTML en el frontend.
