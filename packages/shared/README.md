# @encargo/shared

Contratos Zod y reglas del pedido, para que la API y los formularios validen igual. Hoy los usan
`apps/api` y `apps/web` (salud, listado, alta, edición, productos, entregas y estados). Las acciones,
el listado y los errores de la API están en `src/orders/api.ts`.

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
| Cancelado | Cancelación explícita, o todas las unidades rechazadas; siempre sin entregas |

- A mano solo se cambia entre En preparación, Listo y En reparto, o se cancela. Confirmar no
  exige pasar por Listo ni por En reparto.
- Después de la primera entrega el estado sigue en Parcialmente entregado, también mientras se
  prepara la siguiente.
- Listo o En reparto vuelven a En preparación si cambian los productos preparados o si la entrega
  deja de cumplir la preferencia o la modalidad. Cambiar solo costo o acuerdo no lo hace.
- Cancelar no es rechazar: cambia el estado y deja las cantidades como registro histórico, sin
  crear rechazos ni entregas. Con una entrega preparada, primero hay que descartarla.
- En un pedido cancelado, `totals.historicalOnly` es `true`: sus cantidades e importes no son
  algo por entregar ni por pagar.

### Cantidades y ediciones

- Corregir disponibilidad afecta solo a unidades no entregadas, y la diferencia sale de (o vuelve
  a) pendientes o encargadas, según `counterpart`.
- Subir la cantidad solicitada deja las unidades nuevas pendientes.
- Solo se baja en líneas sin unidades encargadas, rechazadas ni entregadas: salen primero de
  pendientes y después de disponibles. Con seguimiento, se usa el rechazo.
- Tampoco se quita un producto con unidades encargadas, rechazadas o entregadas.
- Una vez registrada la llegada, esas unidades cuentan como disponibles, no como encargadas.
- Tras la primera entrega de una línea se bloquean su precio y también su nombre, porque las
  entregas no guardan copia de ninguno.
- Un rechazo no se deshace; si el cliente cambia de idea, se sube la cantidad solicitada.

### Dirección de entrega

- `delivery.deliveryAddress` se copia del pedido al preparar; en recogida en tienda es `null`.
- Una entrega completada conserva la suya aunque después cambie la del pedido.
- Con una entrega preparada, no se puede cambiar el destino del pedido a otro distinto del que
  tiene la preparación: antes hay que corregirla (`updatePreparedDelivery`) o descartarla. Al
  pasar de recogida a reparto solo cabe descartarla, porque la recogida no admite dirección.
- Confirmar un reparto local exige dirección.

### Entregas y formatos

- Se puede preparar sin precio, sin costo y sin acuerdo; al confirmar se revalida todo.
- `deliveredAt` es el momento de la confirmación.
- Fechas y horas en ISO 8601 UTC (`...Z`); `expectedArrivalDate`, `AAAA-MM-DD`. Importes en
  centavos MXN. Identificadores UUID.
- El teléfono se guarda con sus 10 dígitos nacionales; `+52` y el antiguo `+52 1` dan lo mismo.

### Límites (en `src/orders/catalog.ts`)

| Límite | Se aplica a |
|---|---|
| 10 000 unidades | La cantidad solicitada de cada línea; las demás salen de ella |
| 100 productos | Cada pedido |
| 1 000 000 MXN | Cada precio unitario y cada costo de envío |
| 120 / 500 caracteres | Nombres / direcciones y notas |

Los totales no tienen ese tope. `knownSubtotalCents` (productos) y `knownShippingCostCents`
(envíos de entregas completadas) van por separado, y los envíos sin importe se cuentan en
`unknownShippingCount`. El máximo posible sigue siendo un entero seguro.

## Desde los formularios

- La web convierte lo escrito antes de validar (`apps/web/src/orders/form/values.ts`): una fecha vacía
  es `null`; un precio solo es `null` si se marca como pendiente, y un número vacío no es válido.
