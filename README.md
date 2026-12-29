# Encargo

MVP fullstack para la evaluación técnica de New World LATAM. Estado actual: contratos y reglas del
pedido en [`packages/shared`](packages/shared/README.md), persistencia y **API REST** de pedidos en
`apps/api`, y en `apps/web` el **listado de pedidos** con búsqueda, filtros, paginación y tema claro u
oscuro. Todavía no hay formularios: los pedidos se crean y modifican por la API.

## Requisitos

- Node.js 24.24.0 (`.node-version`)
- pnpm 11.29.1 mediante Corepack (`packageManager` en `package.json`)
- Docker con Docker Compose

Con fnm, si tu PowerShell todavía no lo activa (solo afecta a esa ventana):

```powershell
fnm env | Out-String | Invoke-Expression
```

```powershell
fnm use
```

## Primer arranque

```powershell
Copy-Item .env.example .env
```

```powershell
corepack pnpm install --frozen-lockfile
```

```powershell
corepack pnpm dev
```

`dev` levanta PostgreSQL, espera a que esté sano, aplica las migraciones pendientes y arranca la API
y la web. Si una migración falla, no arranca nada. La web queda en
<http://127.0.0.1:5174>. `Ctrl+C` detiene la API y la web; la base de datos sigue activa hasta:

```powershell
corepack pnpm db:down
```

`db:down` conserva los datos (volumen `encargo_pgdata`).

## Comandos

| Comando | Qué hace |
|---|---|
| `corepack pnpm dev` | Base de datos, migraciones, API y web en modo desarrollo |
| `corepack pnpm verify` | Lint, typecheck, pruebas unitarias y build |
| `corepack pnpm e2e` | Pruebas de punta a punta (levanta lo que necesita) |
| `corepack pnpm db:up` / `db:down` | Solo PostgreSQL |
| `corepack pnpm db:migrate` | Aplica las migraciones pendientes a `DATABASE_URL` |
| `corepack pnpm db:generate` | Genera una migración a partir de `apps/api/src/schema.ts` |
| `corepack pnpm test:integration` | Persistencia y API contra PostgreSQL real |

`test:integration` crea bases `encargo_test_*` en el mismo servidor, las migra desde cero y las
borra al terminar; la de desarrollo no se toca. Sin PostgreSQL, falla. `verify` no la incluye porque
no exige Docker.

`e2e` arranca sus propios servidores, así que `dev` debe estar detenido. La API trabaja sobre una
base `encargo_test_e2e_*` que crea y borra el mismo proceso que la sirve: no recibe de fuera el
nombre de ninguna base. La primera vez necesita Chromium:

```powershell
corepack pnpm --filter @encargo/e2e exec playwright install chromium
```

Si ya tienes `pnpm` en el PATH puedes escribir `pnpm` en lugar de `corepack pnpm`. Los scripts usan
`corepack pnpm` por dentro para no exigir `corepack enable`, que modifica la instalación de Node.

## Web

| Ruta | Contenido |
|---|---|
| `/pedidos` | Listado; `/` redirige aquí |
| `/estado` | Diagnóstico: la web llega a la API y la API a PostgreSQL |

El listado usa en la URL los mismos parámetros que la API (`q`, `status`, `fulfillmentMode`, `page`),
así que un enlace conserva la vista. Un parámetro inválido se descarta. La búsqueda se aplica 300 ms
después de dejar de escribir, o con Intro: empezarla o borrarla crea una entrada de historial y
afinarla reemplaza la actual.

El tema sigue al sistema hasta que se elige Claro u Oscuro; la elección se guarda en el navegador.

### Esperas y errores

- Sin datos de la consulta actual se muestran huecos con la forma de la tabla o de las tarjetas,
  según el ancho. No hay duración mínima.
- Al cambiar un filtro no se enseñan los pedidos anteriores como si fueran el resultado.
- Al refrescar una consulta que ya tiene datos, estos se quedan y aparece «Actualizando…». Si el
  refresco falla, se avisa y se puede reintentar sin perderlos.

### Movimiento

Las duraciones (120, 160 y 200 ms) y la curva están en `apps/web/src/index.css`. Para que lo que
venga (diálogos, formularios, secciones desplegables) se mueva igual:

- `motion-enter` para lo que aparece y `motion-fade` para lo que sustituye a otra cosa en su sitio.
  Se vuelve a animar solo al montar, así que la `key` se pone donde cambia el contenido.
- Se transicionan propiedades concretas, nunca `all`, y nada espera a que termine una animación.
- Con `prefers-reduced-motion` las animaciones y transiciones quedan anuladas.

## API

| Método y ruta | Cuerpo | Respuesta |
|---|---|---|
| `GET /api/health` | | Estado de la API y de PostgreSQL (200 o 503) |
| `GET /api/orders` | | Página de pedidos |
| `GET /api/orders/:id` | | Pedido |
| `POST /api/orders` | `createOrderSchema` | 201 y el pedido creado |
| `PUT /api/orders/:id` | `updateOrderSchema` | Datos generales editados; no toca productos |
| `PATCH /api/orders/:id/status` | `statusChangeSchema` | `preparing`, `ready`, `out_for_delivery` o `cancelled` |
| `POST /api/orders/:id/actions` | `orderActionSchema` | Pedido actualizado |

Los esquemas están en `packages/shared`. Un pedido se devuelve con la forma de `orderViewSchema`:
cantidades y totales calculados. No hay `DELETE`: se cancela, y el historial se conserva.

Una acción es `{ "type": …, "input": … }`:

| `type` | `input` |
|---|---|
| `add_item` | `createItemSchema` |
| `update_item` | `updateItemSchema` |
| `remove_item` | `removeItemSchema` |
| `apply_item_operation` | `itemOperationSchema`: `accept_wait`, `reject`, `register_arrival` o `correct_availability` |
| `prepare_delivery` | `prepareDeliverySchema` |
| `update_prepared_delivery` | `updateDeliverySchema` |
| `discard_prepared_delivery` | `deliveryReferenceSchema` |
| `confirm_delivery` | `deliveryReferenceSchema` |

### Listado

`GET /api/orders?q=&status=&fulfillmentMode=&page=`, todos opcionales; otro parámetro es un 400.
Devuelve `{ items, page, pageSize, total, totalPages }` con 10 pedidos por página, del más reciente
al más antiguo (a igual fecha, por identificador). Una página sin resultados llega vacía.

`q` busca en el nombre del cliente y de los productos (sin distinguir mayúsculas; los acentos sí
cuentan) y en el teléfono: desde 3 dígitos, con o sin `+52`, `+52 1` y separadores. `%`, `_` y `\` se
buscan como texto.

### Errores

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "El nombre del cliente es obligatorio.",
    "fields": [{ "path": "customerName", "message": "El nombre del cliente es obligatorio." }]
  }
}
```

| Estado | `code` |
|---|---|
| 400 | `VALIDATION_ERROR` (con `fields`), `INVALID_JSON`, `INVALID_REQUEST` |
| 404 | `ORDER_NOT_FOUND`, `ROUTE_NOT_FOUND` |
| 409 | El código de la regla del dominio que rechaza la operación |
| 413 | `INVALID_REQUEST`: cuerpo de más de 100 kB |
| 500 | `INTERNAL_ERROR` |

El registro de un 500 lleva método, ruta sin consulta y la clase y el código de cada causa; nunca
mensajes, SQL, datos ni pilas.

## Puertos

Todos escuchan solo en `127.0.0.1` y se cambian en `.env`.

| Servicio | Puerto | Variable |
|---|---|---|
| Web (Vite) | 5174 | `WEB_PORT` |
| API | 3001 | `API_PORT` |
| PostgreSQL | 5434 | `DB_PORT` (ajusta también `DATABASE_URL`) |

## Estructura

```text
apps/api         API REST (Express) y persistencia del pedido
apps/api/drizzle Migraciones SQL versionadas
apps/web         React + Vite, React Router, TanStack Query y Tailwind
packages/shared  Contratos Zod y reglas del pedido
e2e              Playwright
compose.yaml     PostgreSQL 18
```

## Decisiones técnicas

- **Contrato compartido.** La API tipa su respuesta con el esquema de `@encargo/shared` y la web la
  valida con ese mismo esquema. La unión discriminada impide estados contradictorios.
- **Sin compilación en la API.** Node 24 ejecuta TypeScript eliminando los tipos. No hace falta
  `tsx` ni un `dist/`; `erasableSyntaxOnly` hace que `tsc` rechace lo que Node no podría ejecutar.
  Los tipos se comprueban con `typecheck`, no al arrancar.
- **La URL manda en el listado.** No hay copia de los filtros ni de los pedidos en un store: la URL
  decide la consulta y TanStack Query guarda cada combinación por separado, así que una respuesta
  atrasada no puede sustituir a la vigente.
- **Lo desconocido no es cero.** El listado distingue un subtotal incompleto, un precio por definir y
  un envío sin importe, y nunca suma envío y productos.
- **Proxy de Vite en lugar de CORS.** El navegador solo habla con un origen.
- **`createApp` recibe sus dependencias.** La API se prueba, incluido el fallo de la base de datos,
  sin un PostgreSQL real.
- **Persistencia sin reglas propias.** Cada cambio bloquea el pedido (`SELECT … FOR UPDATE`), lo lee,
  aplica la operación de `@encargo/shared` y escribe solo lo que cambió, en una transacción.
- **La base de datos refuerza lo que cabe declarar:** rangos, referencias (una línea de entrega no
  puede apuntar a otro pedido) y una sola entrega preparada por pedido. Lo que depende de varias
  filas lo comprueba el dominio.
- **TypeScript 6.0 y no 7.** `typescript-eslint` todavía no admite TypeScript 7.
- **Versiones exactas** y `pnpm-lock.yaml` versionado, para instalaciones reproducibles.
- **Compose aislado.** El proyecto se llama `encargo`, así que su contenedor, red y volumen no
  chocan con los de otros proyectos.

## Limitaciones actuales

- La interfaz solo lista: no crea ni edita pedidos ni tiene vista de detalle. No hay autenticación.
- `start` de la API no aplica migraciones: solo lo hacen `dev` y `db:migrate` (`e2e` migra su base
  temporal).
- Con PostgreSQL caído, las rutas de pedidos responden 500; solo `/api/health` lo distingue con 503.
- La búsqueda recorre las tablas sin índices de texto: suficiente para el volumen de un MVP.
- Un POST repetido crea otro pedido: no hay claves de idempotencia.
- El historial de entregas completadas lo protege la capa de persistencia, no un trigger.
- React Hook Form se añadirá cuando existan formularios.
- Si una ejecución de `e2e` se interrumpe a la fuerza, puede quedar su base `encargo_test_e2e_*`.
- No hay configuración de despliegue ni integración continua. `build` solo genera la web.
- E2E se ejecuta únicamente en Chromium.
