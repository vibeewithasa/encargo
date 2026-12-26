# @encargo/shared

Contratos Zod y reglas del pedido, para que la API y los formularios validen igual. Hoy solo los
usan sus pruebas (y la API y la web, el contrato de `/api/health`).

## Dos niveles de validación

- **Estructural** (`src/orders/inputs.ts`): forma de los datos y mensajes en español. Los esquemas
  son estrictos: un campo como `pendingQuantity` en una edición se rechaza.
- **De estado** (operaciones): lo que depende del pedido actual. Devuelven
  `{ ok: true, order }` o `{ ok: false, error: { code, message } }` y no modifican el original.
  Esperan entradas **ya validadas** por su esquema.

`orderSchema` describe el agregado y sus invariantes (lo que se guardará); `orderViewSchema`, la
salida con las cantidades y totales calculados (`toOrderView`).

## Uso

```ts
const context = { now: new Date().toISOString(), newId: () => crypto.randomUUID() };
const order = createOrder(createOrderSchema.parse(formValues), context);

const result = prepareDelivery(
  order,
  prepareDeliverySchema.parse({
    items: [{ orderItemId: order.items[0]!.id, quantity: 3 }],
    paymentAgreement: 'courier_collects_shipping',
    shippingCostCents: null,
  }),
  context,
);
if (!result.ok) return result.error.message;
```

## Detalles operativos concretados

### Estados

| Estado | Cuándo |
|---|---|
| Pendiente | Hay unidades sin aceptar la espera, o todo está disponible y aún no se prepara |
| Por encargar | Nada por aceptar y hay unidades encargadas |
| En preparación | Existe una entrega preparada |
| Listo | Marca manual sobre una entrega preparada |
| En reparto | Marca manual desde Listo, solo reparto local |
| Parcialmente entregado | Hay entregas y queda algo por resolver o entregar |
| Entregado | Hay entregas y no queda nada |
| Cancelado | Sin entregas y todas las unidades rechazadas |

- A mano solo se cambia entre En preparación, Listo y En reparto, o se cancela. Confirmar no
  exige pasar por Listo ni por En reparto.
- Después de la primera entrega el estado sigue en Parcialmente entregado, también mientras se
  prepara la siguiente.
- Listo o En reparto vuelven a En preparación si cambian los productos preparados o si la entrega
  deja de cumplir la preferencia o la modalidad. Cambiar solo costo o acuerdo no lo hace.
- Cancelar es rechazar todo lo restante. Con una entrega preparada, primero hay que descartarla.

### Cantidades y ediciones

- Corregir disponibilidad afecta solo a unidades no entregadas, y la diferencia sale de (o vuelve
  a) pendientes o encargadas, según `counterpart`.
- Subir la cantidad solicitada deja las unidades nuevas pendientes. Bajarla quita pendientes,
  luego encargadas y por último disponibles; nunca entregadas ni rechazadas.
- No se quita un producto con unidades entregadas o rechazadas.
- Tras la primera entrega de una línea se bloquean su precio y también su nombre, porque las
  entregas no guardan copia de ninguno.
- Un rechazo no se deshace; si el cliente cambia de idea, se sube la cantidad solicitada.

### Entregas y formatos

- Se puede preparar sin precio, sin costo y sin acuerdo; al confirmar se revalida todo.
- `deliveredAt` es el momento de la confirmación.
- Fechas y horas en ISO 8601 UTC (`...Z`); `expectedArrivalDate`, `AAAA-MM-DD`. Importes en
  centavos MXN. Identificadores UUID.
- Límites: 10 000 unidades por cantidad, 1 000 000 MXN por importe, 100 productos por pedido.
- El teléfono se guarda con 10 dígitos.

## Pendiente para la API y la persistencia

- Ejecutar cada operación en una transacción que bloquee el pedido, y reforzar en la base de datos
  la única entrega preparada (índice único parcial).
- Los formularios tendrán que convertir un número o una fecha vacíos a `null`.
