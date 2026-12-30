# Encargo

MVP fullstack para la evaluación técnica de New World LATAM. Estado actual: contratos y reglas del
pedido en [`packages/shared`](packages/shared/README.md), persistencia y **API REST** de pedidos en
`apps/api`, y en `apps/web` el **listado de pedidos** con búsqueda, filtros, paginación y tema claro u
oscuro, el **alta** de pedidos y su **detalle**, con edición de datos generales y gestión de
**productos, entregas y estados**.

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
| `/pedidos/nuevo` | Alta de un pedido con uno o más productos |
| `/pedidos/:id/editar` | Detalle del pedido: productos, entregas, estado y datos generales |
| `/estado` | Diagnóstico: la web llega a la API y la API a PostgreSQL |

El listado usa en la URL los mismos parámetros que la API (`q`, `status`, `fulfillmentMode`, `page`),
así que un enlace conserva la vista. Un parámetro inválido se descarta. La búsqueda se aplica 300 ms
después de dejar de escribir, o con Intro: empezarla o borrarla crea una entrada de historial y
afinarla reemplaza la actual.

El tema sigue al sistema hasta que se elige Claro u Oscuro; la elección se guarda en el navegador.

### Formularios

- React Hook Form guarda lo escrito. `apps/web/src/orders/form/values.ts` lo convierte en la entrada
  del contrato (pesos a centavos, vacíos a `null`) y la valida con `createOrderSchema` o
  `updateOrderSchema`, los mismos de la API: no hay reglas ni mensajes propios de la web.
- El precio desconocido se marca aparte («Precio pendiente de confirmar»); un precio vacío sin marcar
  es un error, no un cero. Lo que no está disponible queda por confirmar con el cliente: el alta no
  registra la aceptación de la espera porque su contrato no la admite.
- Si guardar falla, lo escrito se conserva. Mientras se envía, un segundo envío se ignora.
- Un pedido entregado o cancelado es de solo lectura; tras la primera entrega no cambian la modalidad
  ni la preferencia.
- Al volver del alta o del detalle se recuperan los filtros y la página del listado.

Comprobar que web y API dan el mismo mensaje: enviar un dato inválido desde `/pedidos/nuevo` y el
mismo a la API. La prueba `orders-create.spec.ts` lo automatiza.

```powershell
curl.exe -s -X POST http://127.0.0.1:3001/api/orders -H "content-type: application/json" -d "{}"
```

### Productos de un pedido registrado

Desde la sección Productos del detalle, cada acción es una petición a `POST /api/orders/:id/actions`
y se guarda por su cuenta: «Guardar cambios» solo afecta a los datos generales.

| En pantalla | Acción | Cuándo se ofrece |
|---|---|---|
| Agregar producto | `add_item` | Pedido abierto |
| Editar, Confirmar precio | `update_item` | Pedido abierto; tras entregar la línea no cambian nombre ni precio |
| Aceptar espera | `apply_item_operation`: `accept_wait` | Hay unidades por confirmar |
| Registrar llegada | `register_arrival` | Hay unidades encargadas |
| Rechazar unidades | `reject` | Hay unidades que se puedan rechazar |
| Corregir disponibilidad | `correct_availability` | La cantidad disponible puede cambiar |
| Quitar producto | `remove_item` | Sin encargadas, rechazadas ni entregadas, y no es la única línea |

- La pantalla pregunta al dominio de `@encargo/shared` qué se puede hacer
  (`apps/web/src/orders/products/limits.ts`); la API vuelve a decidir siempre.
- Rechazar y quitar piden confirmación, y se avisa si un rechazo va a cerrar el pedido.
- Las acciones y el guardado de datos generales de un mismo pedido se envían de uno en uno. Ninguna
  se reintenta sola, y lo escrito se conserva si falla.
- «Fecha vencida» es solo un aviso de pantalla: la fecha estimada ya pasó y siguen faltando unidades.
  El dominio no define retrasos.

### Entregas y estados de un pedido

Desde la sección Entregas del detalle. Preparar no entrega nada: las cantidades solo cuentan como
entregadas al confirmar, y una entrega completada ya no cambia.

| En pantalla | Petición | Cuándo se ofrece |
|---|---|---|
| Preparar entrega | `prepare_delivery` | Hay unidades disponibles y no hay otra preparada |
| Editar entrega | `update_prepared_delivery` | Hay una preparada |
| Descartar entrega | `discard_prepared_delivery` | Hay una preparada |
| Confirmar entrega | `confirm_delivery` | Nada lo impide; si algo falta, se enumera |
| Marcar como listo | `PATCH …/status`: `ready` | En preparación o En reparto, antes de la primera entrega |
| Iniciar reparto | `out_for_delivery` | Listo, solo reparto local |
| Volver a preparación | `preparing` | Listo o En reparto |
| Cancelar pedido | `cancelled` | Sin entregas y sin preparación |

- «En preparación» no se elige: el pedido pasa a ese estado al preparar una entrega.
- En reparto local, cada entrega guarda su dirección, costo de envío y acuerdo de pago. Un costo
  vacío es desconocido, no cero.
- La dirección se copia del pedido al preparar y puede corregirse en la entrega.
- Confirmar y cancelar piden confirmación, porque no se pueden deshacer.
- Los impedimentos salen de preguntar al dominio
  (`apps/web/src/orders/deliveries/limits.ts`); la API vuelve a decidir siempre.

Ver el fallo y la conservación de lo escrito: con la web abierta, detener la API (o bloquear
`/api/orders/*/actions` en las herramientas del navegador) e intentar preparar una entrega. La prueba
`orders-deliveries.spec.ts` lo automatiza.

### Actualización optimista: «Marcar como listo»

Es la única: solo el paso de **En preparación** a **Listo**. Las demás acciones esperan la respuesta,
también «Marcar como listo» desde **En reparto**.

- Al pulsar, el estado cambia a «Listo» y aparece «Guardando estado…». En el listado también, salvo
  con un filtro de estado: ahí se deja lo último confirmado y se avisa de que se actualizará.
- Hasta terminar no sale otra escritura del mismo pedido desde esa pestaña. El formulario se puede
  seguir escribiendo.
- Si la API confirma, queda lo que responda y se muestra «Pedido marcado como listo.»
- Si la API rechaza el cambio (4xx), vuelve el estado anterior, se muestra el motivo y se relee el
  pedido.
- Si no se sabe qué pasó (respuesta perdida, sin conexión o error 500), se relee el pedido. Si ya
  está en «Listo», se muestra así: deshacer en pantalla no deshace nada en PostgreSQL.
- Si no, queda «No se pudo confirmar el estado» y las demás escrituras del pedido en pausa, también
  tras recargar la pestaña. Leer todavía «En preparación» no basta, porque la petición puede seguir en
  camino. La pausa termina cuando una versión posterior al envío muestra que se llegó a «Listo»
  («Comprobar estado»), o cuando se confirma una repetición de «Marcar como listo».
- Una respuesta que llega tarde no pisa una versión más reciente ya leída.
- Nada se reintenta solo: ni el cambio ni ninguna otra escritura.

#### Continuar sin confirmar

Hay dudas que no se resuelven solas: la petición nunca llegó y «Listo» ya no se puede repetir, o la
API rechaza la repetición. Para que el pedido no quede detenido hasta cerrar la pestaña, después de
«Comprobar estado» aparece **Continuar sin confirmar**.

- Solo se ofrece si esa comprobación, una petición nueva a la API para ese pedido, salió bien y aun
  así no se sabe el resultado. Sin conexión, o con el envío todavía en curso, no aparece.
- Pide confirmación y lo comprueba de nuevo al aceptar. Cancelar conserva la pausa.
- Solo quita la marca de ese pedido en esa pestaña. No envía ni reintenta nada.
- No demuestra que la solicitud anterior haya terminado: el servidor aún podría aplicarla. El
  servidor sigue decidiendo el estado real y qué cambios admite.

#### Provocar el fallo a mano

Con el detalle de un pedido en preparación abierto y las herramientas del navegador (F12).

**Fallo de comunicación** (la petición no llega a la API). En Network, bloquear el patrón
`*/api/orders/*/status` («Request blocking») y pulsar «Marcar como listo»: «Listo» se deshace casi al
instante y queda «No se pudo confirmar el estado», con las demás acciones en pausa. Con Network en
«Offline» ocurre lo mismo. Para salir: quitar el bloqueo y volver a pulsar «Marcar como listo», o
pulsar «Comprobar estado» y después «Continuar sin confirmar».

**Rechazo del servidor** (la API responde 409). Hace falta un pedido con entrega parcial que pida dos
unidades, las dos **disponibles**, y con **solo una** en la entrega preparada. Sin recargar la página,
cambiar la preferencia a entrega completa por detrás, desde la consola:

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
console.log(put.status, await put.json());
```

La última línea debe mostrar **200** y el pedido con `deliveryPreference: 'complete'`. Con otro código
no hay que seguir: el cambio no se guardó (un 409 aquí suele indicar unidades pendientes o por
llegar). Después, pulsar «Marcar como listo»: la pantalla todavía lo ofrece, la API responde que la
entrega completa debe incluir todas las unidades y vuelve «En preparación».

Para ver «Guardando estado…» sin fallo, limitar la red (Network, «3G»).

#### Pruebas

```powershell
corepack pnpm e2e orders-optimistic
```

```powershell
corepack pnpm test optimistic
```

La primera usa la API y PostgreSQL reales. «rechazo real de la API: deshace, avisa y se recupera con
el teclado» es la que demuestra un rechazo HTTP de verdad: retiene el `PATCH` y, **solo dentro de la
prueba**, cambia su cuerpo de `ready` a `out_for_delivery` para que el dominio lo rechace con un 409.
La del 500 es una respuesta simulada por Playwright, no una caída de PostgreSQL. La segunda orden
prueba las cachés: lecturas tardías, restauración y bloqueo.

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
- **El formulario valida lo que va a enviar.** La conversión de texto a contrato es una función pura y
  el esquema compartido decide; el resumen del alta usa el mismo `calculateTotals` que la API.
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

- No hay autenticación.
- Solo «Marcar como listo» es optimista. Su pausa vale para una pestaña: ante cambios de otra
  pestaña o persona decide la API.
- Las peticiones no tienen tiempo límite propio: si el servidor no responde, «Guardando estado…»
  dura hasta que el navegador desiste.
- La marca de «estado sin confirmar» vive en `sessionStorage`: sobrevive a recargar, pero no a cerrar
  la pestaña, y otra pestaña no la ve. Si el navegador no deja usarlo, solo dura hasta recargar.
- Ver «Listo» demuestra que se llegó a ese estado, no que aquella petición haya terminado: una muy
  retrasada aún podría aplicarse si entretanto el pedido volvió a preparación. Sin versiones ni
  idempotencia en la API no se puede saber.
- «Continuar sin confirmar» es una decisión de quien atiende, no una garantía: la solicitud anterior
  aún podría llegar a aplicarse.
- No se registran pagos, cobros ni repartidores: el acuerdo de pago es solo informativo.
- Las ediciones no llevan control de versión: si dos personas editan los mismos datos generales, gana
  el último guardado.
- Salir de un formulario con cambios sin guardar no pide confirmación.
- El esquema compartido no evalúa las reglas entre campos (dirección obligatoria, disponibles frente a
  solicitadas) mientras algún dato tenga un tipo inválido, como un precio vacío: aparecen al
  corregirlo, igual en la web y en la API.
- `start` de la API no aplica migraciones: solo lo hacen `dev` y `db:migrate` (`e2e` migra su base
  temporal).
- Con PostgreSQL caído, las rutas de pedidos responden 500; solo `/api/health` lo distingue con 503.
- La búsqueda recorre las tablas sin índices de texto: suficiente para el volumen de un MVP.
- No hay claves de idempotencia: repetir un envío cuya respuesta se perdió puede duplicarlo.
- El historial de entregas completadas lo protege la capa de persistencia, no un trigger.
- Si una ejecución de `e2e` se interrumpe a la fuerza, puede quedar su base `encargo_test_e2e_*`.
- No hay configuración de despliegue ni integración continua. `build` solo genera la web.
- E2E se ejecuta únicamente en Chromium.
