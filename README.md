# Encargo

Gestión de pedidos para una distribuidora familiar de productos de belleza. Es un MVP desarrollado
para la evaluación técnica de New World LATAM.

Para usar la aplicación sin conocimientos técnicos: [Manual de usuario](MANUAL.md).

## El problema

La distribuidora recibe pedidos por WhatsApp. En un mismo pedido suele haber productos que están en
la tienda, otros que hay que encargar al proveedor y alguno cuyo precio todavía no se conoce; el
cliente puede querer recibirlo todo junto o por partes. Llevarlo en la conversación hace difícil
saber qué falta, qué ya se entregó y en qué condiciones.

Encargo registra cada pedido con sus cantidades separadas por situación (disponibles, por confirmar,
encargadas, entregadas, rechazadas), deduce el estado a partir de ellas y conserva cada entrega con
su costo de envío y su acuerdo de pago.

Una integración futura con Beauty Supply POS, el punto de venta, permitiría consultar existencias y
precios en lugar de capturarlos a mano. Hoy esa integración no existe: Encargo es independiente.

## Instalación y ejecución

### Prerrequisitos

- Node.js 24.24.0 (indicado en `.node-version`).
- pnpm 11.29.1 mediante Corepack. No hace falta instalarlo aparte; la primera vez Corepack puede
  pedir confirmación para descargarlo.
- Docker con Docker Compose, **ya iniciado** (en Windows, Docker Desktop abierto).
- Puertos libres 5174 (web), 3001 (API) y 5434 (PostgreSQL), todos en `127.0.0.1`.

Los comandos están escritos para PowerShell. La validación se hizo en Windows 11.

### Instalación inicial (una vez)

```powershell
Copy-Item .env.example .env
```

```powershell
corepack pnpm install --frozen-lockfile
```

Los valores de `.env.example` sirven tal cual para desarrollo local; no son secretos.

### Arranque (un comando)

```powershell
corepack pnpm dev
```

Levanta PostgreSQL 18.7, espera a que esté sano, aplica las migraciones pendientes y arranca la API y
la web. La primera ejecución puede tardar más porque descarga la imagen de PostgreSQL.

La aplicación queda en <http://127.0.0.1:5174>. Empieza vacía: no hay datos de ejemplo.

### Detener sin perder datos

`Ctrl+C` detiene la API y la web. PostgreSQL sigue activo hasta:

```powershell
corepack pnpm db:down
```

Los pedidos se conservan en el volumen de Docker y reaparecen en el siguiente `dev`.

### Solo si hay dos copias en el mismo equipo

`compose.yaml` fija el nombre del proyecto como `encargo`, así que dos clones compartirían
contenedor y **base de datos**. Para aislar la segunda copia, añade a su `.env` un nombre propio y
usa otros puertos:

```ini
COMPOSE_PROJECT_NAME=encargo-copia
DB_PORT=5444
DATABASE_URL=postgres://encargo:encargo_local_only@127.0.0.1:5444/encargo
API_PORT=3011
WEB_PORT=5184
```

## Alcance funcional

- Registrar un pedido con uno o varios productos, recogida en tienda o reparto local y preferencia de
  entrega completa o parcial.
- Listar, buscar por cliente, teléfono o producto, filtrar por estado y modalidad y paginar de 10 en
  10.
- Consultar un pedido y editar sus datos generales.
- Gestionar productos: agregar, editar, quitar, aceptar la espera, registrar la llegada, rechazar
  unidades y corregir la disponibilidad.
- Dejar un precio pendiente y confirmarlo después.
- Preparar, corregir, descartar y confirmar entregas completas o parciales.
- En reparto local, registrar por entrega la dirección, el costo de envío y el acuerdo de pago.
- Marcar como listo, iniciar el reparto, volver a preparación y cancelar.
- Consultar el estado del pedido y el historial de entregas.
- Tema claro u oscuro, y diagnóstico de API y base de datos en `/estado`.

No está implementado, y quedaría para más adelante: autenticación y usuarios, inventario o
integración con Beauty Supply POS, integración con WhatsApp, cobros y gestión de repartidores.

## Núcleo obligatorio de New World LATAM

| # | Requisito | Dónde está | Qué lo demuestra | Cómo verificarlo |
|---|---|---|---|---|
| 1 | TypeScript estricto en cliente y servidor, sin `any` explícito ni `@ts-ignore` | [`tsconfig.base.json`](tsconfig.base.json) (`strict`), [`eslint.config.js`](eslint.config.js) (`no-explicit-any` es error) | `typecheck` y `lint` sin avisos | [Revisión de tipos](#1-typescript-estricto) |
| 2 | Mismo esquema en formulario y API, con el mismo mensaje | [`inputs.ts`](packages/shared/src/orders/inputs.ts), [`values.ts`](apps/web/src/orders/form/values.ts), [`order-routes.ts`](apps/api/src/order-routes.ts) | [`orders-create.spec.ts`](e2e/tests/orders-create.spec.ts): «un dato inválido da el mismo mensaje en el formulario y en la API» | [Validación compartida](#2-validación-compartida) |
| 3 | Actualización optimista con reversión y aviso | [`optimistic.ts`](apps/web/src/orders/optimistic.ts), [`api.ts`](apps/web/src/orders/api.ts), [`DeliveriesSection.tsx`](apps/web/src/orders/deliveries/DeliveriesSection.tsx) | [`orders-optimistic.spec.ts`](e2e/tests/orders-optimistic.spec.ts): «rechazo real de la API: deshace, avisa y se recupera con el teclado» | [Actualización optimista](#3-actualización-optimista) |
| 4 | Filtros y página en la URL; enlace compartible y botón atrás | [`search-params.ts`](apps/web/src/orders/search-params.ts), [`OrdersPage.tsx`](apps/web/src/orders/OrdersPage.tsx), [`Pagination.tsx`](apps/web/src/orders/Pagination.tsx) | [`orders.spec.ts`](e2e/tests/orders.spec.ts): «restaura la URL al recargar y sigue atrás y adelante», «pagina de 10 en 10 y vuelve a la primera al filtrar o buscar». [`orders-detail.spec.ts`](e2e/tests/orders-detail.spec.ts): «vuelve a la misma página del listado, con el botón propio y con atrás» | Filtrar, copiar la URL en otra pestaña y usar atrás y adelante |
| 5 | Descartar respuestas viejas, con prueba en desorden | [`query.ts`](apps/web/src/orders/query.ts): una entrada de caché por consulta y cancelación | [`orders-stale.spec.ts`](e2e/tests/orders-stale.spec.ts): «descarta la respuesta vieja aunque llegue porque nadie la canceló». [`query.test.ts`](apps/web/src/orders/query.test.ts): «no deja que una respuesta antigua sustituya a la más reciente» | `corepack pnpm e2e orders-stale` |
| 6 | Carga, error y vacío en las vistas que piden datos | [`OrdersPage.tsx`](apps/web/src/orders/OrdersPage.tsx), [`OrderPage.tsx`](apps/web/src/orders/OrderPage.tsx), [`HealthPage.tsx`](apps/web/src/health/HealthPage.tsx) | [`orders-states.spec.ts`](e2e/tests/orders-states.spec.ts): «anuncia la carga hasta que llegan los pedidos», «permite reintentar tras un error del servidor». [`orders-detail.spec.ts`](e2e/tests/orders-detail.spec.ts): «muestra la carga, el error y permite reintentar». [`health.spec.ts`](e2e/tests/health.spec.ts) | [Estados](#6-estados-de-carga-error-y-vacío) |
| 7 | Flujo principal solo con teclado, foco visible y etiquetas | [`Field.tsx`](apps/web/src/orders/form/Field.tsx), [`Dialog.tsx`](apps/web/src/ui/Dialog.tsx), [`index.css`](apps/web/src/index.css) (`:focus-visible`) | [`orders-flow.spec.ts`](e2e/tests/orders-flow.spec.ts): «del listado a la entrega completa, con lo guardado tras recargar» | Tab, Shift+Tab, Intro, Espacio y flechas, o `corepack pnpm e2e orders-flow` |
| 8 | Prueba de punta a punta del flujo principal; todo con un comando | [`playwright.config.ts`](e2e/playwright.config.ts), [`global-setup.ts`](e2e/global-setup.ts), [`e2e-server.ts`](apps/api/src/e2e-server.ts) | [`orders-flow.spec.ts`](e2e/tests/orders-flow.spec.ts), contra la API y PostgreSQL reales | `corepack pnpm e2e` ([antes](#pruebas)) |

### 1. TypeScript estricto

```powershell
corepack pnpm verify
```

Esta búsqueda no debe devolver ninguna línea:

```powershell
git grep -nE "@ts-ignore|@ts-expect-error|@ts-nocheck|eslint-disable" -- "*.ts" "*.tsx"
```

### 2. Validación compartida

El mismo teléfono inválido, primero en el formulario y después directo a la API.

1. En **Nuevo pedido**, escribe cualquier nombre, el teléfono `12345` y un producto con precio, y
   pulsa **Registrar pedido**. Bajo el teléfono aparece «Escribe un teléfono mexicano de 10 dígitos
   (admite +52).» y no se envía nada.
2. Con la aplicación abierta, ve a la consola del navegador (F12, Console) y envía el mismo dato sin
   pasar por el formulario. Chrome puede pedir antes que escribas `allow pasting`.

```js
const response = await fetch('/api/orders', {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({
    customerName: 'Cliente Ficticio',
    customerPhone: '12345',
    fulfillmentMode: 'store_pickup',
    deliveryPreference: 'complete',
    deliveryAddress: null,
    notes: null,
    items: [
      {
        name: 'Cera ficticia',
        requestedQuantity: 1,
        availableQuantity: 1,
        unitPriceCents: 1000,
        expectedArrivalDate: null,
      },
    ],
  }),
});
console.log(response.status, (await response.json()).error.fields);
```

Responde **400** con el campo `customerPhone` y el mismo mensaje. No se crea ningún pedido.

### 3. Actualización optimista

Solo «Marcar como listo», al pasar de **En preparación** a **Listo**, se muestra antes de que el
servidor responda. El resto de acciones espera la respuesta.

#### Demostración principal: rechazo real del servidor (409)

1. Registra un pedido de **Recogida en tienda** con **Entrega parcial** y un producto: cantidad 2,
   con precio y **Todo disponible**.
2. En el detalle, pulsa **Preparar entrega**, deja **1** unidad y confirma con **Preparar entrega**.
3. Sin recargar ni cambiar de pestaña, pega esto en la consola (F12). Cambia la preferencia a entrega
   completa por detrás de la pantalla:

```js
const url = `/api/orders/${location.pathname.split('/')[2]}`;
const o = await (await fetch(url)).json();
const put = await fetch(url, {
  method: 'PUT',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({
    customerName: o.customerName,
    customerPhone: o.customerPhone,
    fulfillmentMode: o.fulfillmentMode,
    deliveryPreference: 'complete',
    deliveryAddress: o.deliveryAddress,
    notes: o.notes,
  }),
});
console.log(put.status, (await put.json()).deliveryPreference);
```

4. La consola debe mostrar `200 'complete'`. Si muestra otra cosa, el cambio no se guardó.
5. Pulsa **Marcar como listo**. La pantalla todavía lo ofrece; el servidor lo rechaza, el estado
   vuelve a «En preparación» y aparece «No se pudo cambiar el estado. La entrega completa debe
   incluir todas las unidades confirmadas.»

#### Fallo del servidor (500 real)

Con un pedido en preparación abierto, detén PostgreSQL desde otra terminal en la carpeta del
proyecto:

```powershell
docker compose stop db
```

Al pulsar **Marcar como listo**, la API responde 500, el cambio se deshace y aparece «No se pudo
confirmar el estado.». Después, vuelve a levantar la base y sigue lo indicado en
[Resultado incierto y recuperación](#resultado-incierto-y-recuperación):

```powershell
corepack pnpm db:up
```

#### Fallo de comunicación (la petición no llega)

Cualquiera de las dos opciones, en las herramientas del navegador:

- **Bloquear solo el cambio de estado:** menú ⋮ de DevTools → More tools → Request conditions →
  Add rule, escribe `*://*:*/api/orders/*/status`, pulsa Intro y deja la acción en Block. Para
  quitarlo, desmarca «Enable blocking and throttling».
- **Cortar la red:** en la pestaña Network, cambia «No throttling» por «Offline».

Comprobado en las DevTools de Chromium 161; en otras versiones los nombres pueden variar.

#### Resultado incierto y recuperación

Un rechazo (4xx) confirma que **esa solicitud** no guardó nada, pero no permite saber por sí solo qué
pasó con una anterior que quedó sin confirmar: si lo rechazado es un reintento, la duda y la pausa
siguen, salvo que al releer se vea que el pedido ya llegó a «Listo».

Con un 500, sin conexión o con la respuesta perdida no se sabe, así que la pantalla vuelve a leer el
pedido:

- Si ya está en «Listo», se muestra así.
- Si no, queda «No se pudo confirmar el estado» y las demás acciones del pedido en pausa, porque la
  petición podría seguir en camino.
- Mientras **Marcar como listo** siga disponible, se puede volver a pulsar; la pausa se quita si el
  servidor lo confirma.
- **Comprobar estado** vuelve a leer el pedido. Si eso no resuelve la duda, aparece **Continuar sin
  confirmar**, que pide confirmación y no envía nada. La solicitud anterior todavía podría aplicarse
  después.

Deshacer el estado visible **no revierte nada en PostgreSQL**: si el servidor llegó a guardar, eso es
lo que queda y lo que se mostrará al volver a leer.

#### Cómo se prueba

```powershell
corepack pnpm e2e orders-optimistic
```

La prueba del 409 cambia el cuerpo de la petición dentro de la prueba para que el dominio la rechace.
La titulada «respuesta 500 simulada por Playwright» no detiene PostgreSQL: Playwright fabrica la
respuesta.

### 6. Estados de carga, error y vacío

| Vista | Carga | Vacío | Error |
|---|---|---|---|
| Listado | Filas o tarjetas provisionales | «Todavía no hay pedidos», «Sin coincidencias» | «No pudimos cargar los pedidos» con **Reintentar** |
| Detalle | Bloques provisionales | «Pedido no encontrado» | «No pudimos cargar el pedido» con **Reintentar** |
| `/estado` | «Comprobando la API…» | No aplica | «No se pudo contactar con la API.» o «Base de datos no disponible.» |

Para ver los errores, detén PostgreSQL con `docker compose stop db` y recarga; `corepack pnpm db:up`
lo recupera.

## Arquitectura y decisiones técnicas

```text
apps/web         React, React Router, TanStack Query, React Hook Form, Tailwind
apps/api         API REST con Express, persistencia con Drizzle y migraciones SQL
packages/shared  Contratos Zod y reglas del pedido
e2e              Playwright
compose.yaml     PostgreSQL
```

- **Un monorepositorio con pnpm Workspaces** para que web y API importen
  [el mismo paquete](packages/shared/README.md) sin publicarlo ni copiarlo.
- **Las reglas del pedido son funciones puras** en `packages/shared`. La API decide con ellas; la web
  les pregunta qué acciones ofrecer y por qué no se puede confirmar
  ([`limits.ts`](apps/web/src/orders/deliveries/limits.ts)), sin reescribirlas.
- **El estado se deduce de las cantidades**
  ([`rules.ts`](packages/shared/src/orders/rules.ts)). Solo se marcan a mano Listo, En reparto,
  Volver a preparación y Cancelar, lo que evita estados contradictorios.
- **Cada cambio es una transacción que bloquea el pedido**
  ([`order-repository.ts`](apps/api/src/order-repository.ts)): lo lee, aplica la operación del
  dominio y escribe. PostgreSQL refuerza además rangos, referencias y una sola entrega preparada por
  pedido.
- **Lo desconocido no es cero.** Un precio o un envío sin definir se guarda vacío y se muestra como
  tal; el envío nunca se suma al subtotal de productos.
- **La URL es la fuente de verdad del listado.** No hay copia de los filtros en un estado global, y
  TanStack Query guarda cada combinación por separado, con lo que una respuesta atrasada no puede
  ocupar el sitio de la vigente.
- **React Hook Form valida lo que va a enviar:** convierte el texto al contrato (pesos a centavos,
  vacíos a `null`) y decide el esquema Zod compartido. La web no tiene mensajes propios para esos
  datos.
- **Una sola actualización optimista**, en la acción más repetida y sin datos que capturar. Las demás
  esperan al servidor porque no conviene adelantar entregas ni importes.
- **Node 24 ejecuta la API directamente**, borrando los tipos; no hay paso de compilación.
  `erasableSyntaxOnly` hace que `tsc` rechace lo que Node no podría ejecutar.
- **Vite hace de proxy**, así que el navegador habla con un solo origen y la API no necesita CORS.
- **Vitest** cubre el dominio y las funciones de la web, además de la persistencia contra PostgreSQL;
  **Playwright**, los recorridos en un navegador real.

### API

| Método y ruta | Uso |
|---|---|
| `GET /api/health` | Estado de la API y de PostgreSQL |
| `GET /api/orders?q=&status=&fulfillmentMode=&page=` | Listado, 10 por página |
| `GET /api/orders/:id` | Un pedido |
| `POST /api/orders` | Alta |
| `PUT /api/orders/:id` | Datos generales |
| `PATCH /api/orders/:id/status` | `preparing`, `ready`, `out_for_delivery` o `cancelled` |
| `POST /api/orders/:id/actions` | Productos y entregas |

Los esquemas están en [`packages/shared`](packages/shared/src/orders). Los errores llevan `code`,
`message` y, si son de validación, `fields`. No hay `DELETE`: un pedido se cancela y se conserva.

## Pruebas

| Comando | Qué ejecuta | Necesita Docker |
|---|---|---|
| `corepack pnpm verify` | Lint, tipos, pruebas unitarias y build | No |
| `corepack pnpm test:integration` | Persistencia y API contra PostgreSQL | Sí |
| `corepack pnpm e2e` | Recorridos en Chromium con la API y PostgreSQL | Sí |

Antes de la primera ejecución de `e2e`, instala Chromium:

```powershell
corepack pnpm --filter @encargo/e2e exec playwright install chromium
```

`e2e` arranca sus propios servidores, por lo que `dev` debe estar detenido. Las pruebas de
integración y E2E crean bases temporales `encargo_test_*` y las borran al terminar; no usan la de
desarrollo.

Resultado de la validación sobre el commit `db292fc`, que incorpora la prueba integral
`orders-flow.spec.ts`: **298** unitarias, **45** de integración y **91** E2E, en total **434 pruebas
distintas**, todas aprobadas en Windows 11.

## Limitaciones

Encargo es un MVP, no un sistema listo para producción.

- **Sin autenticación ni permisos.** Los servicios escuchan solo en `127.0.0.1`.
- **Sin inventario.** La disponibilidad y los precios se capturan a mano; no hay sincronización con
  Beauty Supply POS ni con otro sistema.
- **Sin WhatsApp.** Los pedidos se transcriben.
- **Sin pagos.** El acuerdo de pago se anota; no registra ni procesa cobros.
- **Sin idempotencia.** Repetir un envío cuya respuesta se perdió puede duplicar un pedido.
- **Sin control de versiones concurrentes.** Si dos personas editan los mismos datos generales, gana
  el último guardado.
- **Sin despliegue ni integración continua.** `build` solo genera la web, y avisa de un bloque de
  unos 520 kB sin dividir.
- La pausa por estado sin confirmar vale para una pestaña: sobrevive a recargar, no a cerrarla. Ver
  «Listo» tampoco garantiza que una petición muy retrasada no llegue después.
- Las peticiones no tienen tiempo límite propio.
- Salir de un formulario con cambios sin guardar no pide confirmación.
- Con PostgreSQL detenido, las rutas de pedidos responden 500; solo `/api/health` lo distingue (503).
- Las pruebas E2E se ejecutan solo en Chromium y no se ha probado con lector de pantalla.

## Uso de IA

Encargo se construyó con ayuda de herramientas de IA. Esta fue la participación de cada una:

| Herramienta | Participación |
|---|---|
| ChatGPT | Ideación, planificación, definición funcional, arquitectura, coordinación técnica, revisión de resultados y seguimiento de requisitos |
| Claude Code | Implementación, pruebas, correcciones y documentación |
| Codex | Revisión independiente y focalizada de la actualización optimista; identificó problemas que después se corrigieron y validaron |

Asahel definió el problema de negocio, tomó las decisiones de alcance y revisó, validó y aprobó los
cambios.

**Una propuesta de la IA que Asahel corrigió.** La propuesta inicial era registrar un costo de envío
global por pedido. Asahel decidió registrarlo por entrega, porque en la zona los repartidores y los
destinos pueden tener tarifas distintas y un pedido puede completarse en varias entregas. Por esa
decisión, el costo no es un dato del pedido: cada entrega guarda el suyo junto con su dirección y su
acuerdo de pago ([`entities.ts`](packages/shared/src/orders/entities.ts)), las entregas
completadas no se modifican, y el total de envío del pedido se calcula sumando las que tienen importe
y contando aparte las que no ([`calculations.ts`](packages/shared/src/orders/calculations.ts)).
