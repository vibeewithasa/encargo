# Manual de usuario de Encargo

Las capturas usan clientes, productos y direcciones inventados.

- [Para qué sirve](#para-qué-sirve)
- [Cómo entrar](#cómo-entrar)
- [Estados de un pedido](#estados-de-un-pedido)
- [Registrar un pedido](#registrar-un-pedido)
- [Buscar un pedido](#buscar-un-pedido)
- [Cambiar datos y productos](#cambiar-datos-y-productos)
- [Productos que hay que esperar](#productos-que-hay-que-esperar)
- [Confirmar un precio pendiente](#confirmar-un-precio-pendiente)
- [Recogida, reparto y tipos de entrega](#recogida-reparto-y-tipos-de-entrega)
- [Preparar y completar una entrega](#preparar-y-completar-una-entrega)
- [Acuerdo de pago no es pago](#acuerdo-de-pago-no-es-pago)
- [Consultar el historial](#consultar-el-historial)
- [Si algo sale mal](#si-algo-sale-mal)

## Para qué sirve

Encargo sirve para anotar los pedidos que llegan por WhatsApp y saber, de cada uno, qué hay
disponible, qué falta por llegar, qué precio está sin confirmar y qué ya se entregó.

Encargo no lee ni envía mensajes de WhatsApp, no avisa al cliente ni al proveedor, no lleva las
existencias de la tienda y no cobra. Lo que anotas es lo que sabe.

## Cómo entrar

En el equipo donde está instalado Encargo, y con la aplicación encendida, abre el navegador en
<http://127.0.0.1:5174>. Si la página no carga, pide a quien la instaló que la inicie.

No hay usuario ni contraseña. Arriba a la derecha puedes elegir el tema **Claro** u **Oscuro**.

Todo se puede usar sin ratón: **Tab** y **Shift+Tab** para moverte, **Intro** para pulsar, **Espacio**
para marcar una casilla, las **flechas** para elegir entre opciones y **Esc** para cerrar una ventana.

## Estados de un pedido

Encargo pone el estado según lo que has registrado. Solo marcas a mano **Listo**, **En reparto**,
volver a preparación y cancelar.

| Estado | Qué significa |
|---|---|
| Pendiente | Falta que el cliente acepte esperar algo, o todo está disponible y aún no se prepara |
| Por encargar | El cliente aceptó esperar y hay productos encargados |
| En preparación | Hay una entrega preparada |
| Listo | La entrega preparada está lista |
| En reparto | Salió a entregarse (solo reparto local) |
| Parcialmente entregado | Ya se entregó una parte y queda algo |
| Entregado | No queda nada por entregar |
| Cancelado | El pedido se canceló, o se rechazaron todas sus unidades |

Cada producto, además, reparte sus unidades así:

- **Solicitadas:** las que pidió el cliente.
- **Disponibles:** las que ya se pueden entregar.
- **Por confirmar:** no las hay ahora y falta saber si el cliente quiere esperar.
- **Encargadas:** el cliente aceptó esperar.
- **Entregadas** y **Rechazadas:** las que ya se entregaron o ya no se van a entregar.

## Registrar un pedido

1. En **Pedidos**, pulsa **Nuevo pedido**.
2. Escribe el **Nombre del cliente** y el **Teléfono** (10 dígitos; puedes incluir +52).
3. Por cada producto, escribe el **Nombre del producto**, la **Cantidad** y el **Precio unitario**.
   Si aún no sabes el precio, marca **Precio pendiente de confirmar**; no escribas cero.
4. En **Disponibilidad**, elige **Todo disponible**, **Solo una parte** (e indica las **Unidades
   disponibles ahora**) o **Nada por ahora**. Si falta algo, puedes anotar la fecha estimada de
   llegada.
5. Con **Agregar producto** añades otro.
6. Elige la **Modalidad** y la **Preferencia**. Para reparto local, escribe la **Dirección de
   entrega**.
7. Revisa el **Resumen** y pulsa **Registrar pedido**.

El **Subtotal confirmado** no incluye lo que está por confirmar, lo que no tiene precio ni el envío.

![Formulario de pedido nuevo con tres productos y reparto local](docs/manual/01-nuevo-pedido.png)

Si falta algo o está mal escrito, aparece «Revisa los campos marcados.» y cada campo dice qué
corregir. Todavía no se ha guardado nada.

## Buscar un pedido

La lista de **Pedidos** muestra primero los más recientes, 10 por página.

![Lista de pedidos con distintos estados](docs/manual/02-listado-pedidos.png)

- En **Buscar**, escribe parte del nombre del cliente, del nombre de un producto o al menos 3 dígitos
  del teléfono. No importan las mayúsculas, pero sí los acentos.
- Con **Estado** y **Modalidad** reduces la lista.
- **Limpiar filtros** vuelve a mostrar todo.

![Búsqueda del producto keratina con un resultado](docs/manual/03-busqueda-por-producto.png)

Para abrir un pedido, pulsa el nombre del cliente. La dirección de la barra del navegador guarda la
búsqueda, los filtros y la página: puedes copiarla o guardarla en favoritos.

## Cambiar datos y productos

![Detalle de un pedido con sus productos, resumen y datos del cliente](docs/manual/04-detalle-pedido.png)

**Datos del cliente, entrega y notas** (a la derecha): cambia lo que necesites y pulsa **Guardar
cambios**. Si sales sin guardar, los cambios se pierden sin aviso.

**Productos** (a la izquierda): cada cambio se guarda al confirmar su ventana.

- **Agregar producto** añade uno nuevo.
- En **Más acciones** de cada producto:
  - **Editar:** nombre, cantidad, precio o fecha estimada.
  - **Corregir disponibilidad:** cuántas unidades hay disponibles de verdad.
  - **Rechazar unidades:** lo que ya no se va a entregar. Queda registrado y **no se puede
    deshacer**.
  - **Quitar producto:** lo borra sin dejar registro. Solo aparece si no tiene unidades encargadas,
    rechazadas ni entregadas y no es el único producto.

Después de entregar unidades de un producto, ya no cambian su nombre ni su precio. Un pedido
**Entregado** o **Cancelado** solo se puede consultar.

Para cancelar un pedido, pulsa **Cancelar pedido**, al final de **Entregas**. No se puede deshacer y
solo es posible si no hay entregas hechas ni preparadas.

## Productos que hay que esperar

Cuando el cliente confirma que quiere esperar, pulsa **Aceptar espera** en ese producto, indica
cuántas unidades y pulsa **Registrar espera**. Pasan de «Por confirmar» a «Encargadas».

![Ventana para registrar que el cliente acepta esperar](docs/manual/05-aceptar-espera.png)

Cuando lleguen, pulsa **Registrar llegada**, indica cuántas y confirma. Pasan a «Disponibles».

![Ventana para registrar las unidades que llegaron](docs/manual/06-registrar-llegada.png)

La etiqueta **Fecha vencida** avisa de que la fecha estimada ya pasó y todavía faltan unidades.

## Confirmar un precio pendiente

Pulsa **Confirmar precio** en el producto, escribe el **Precio unitario** y pulsa **Guardar
producto**.

![Ventana para confirmar el precio de un producto](docs/manual/07-confirmar-precio.png)

## Recogida, reparto y tipos de entrega

| Elección | Qué cambia |
|---|---|
| **Recogida en tienda** | El cliente pasa por su pedido. No hay dirección, costo de envío ni acuerdo de pago |
| **Reparto local** | Se lleva a una dirección. Cada entrega tiene su dirección, su costo de envío y su acuerdo de pago |
| **Entrega completa** | Todo se entrega de una vez: antes hay que resolver lo que esté por confirmar o encargado |
| **Entrega parcial** | Se puede entregar lo que haya y completar después |

Después de la primera entrega ya no se pueden cambiar la modalidad ni la preferencia.

## Preparar y completar una entrega

Preparar es apartar; **nada cuenta como entregado hasta que confirmas**.

1. En **Entregas**, pulsa **Preparar entrega**.
2. Indica cuántas unidades van de cada producto. Deja 0 en lo que no va.
3. En reparto local, escribe el **Costo de envío** y elige el **Acuerdo de pago**. Si todavía no
   sabes el costo, déjalo vacío: vacío significa «no se sabe» y 0 significa «sin costo».
4. Pulsa **Preparar entrega**.

![Ventana para preparar una entrega con costo de envío y acuerdo de pago](docs/manual/08-preparar-entrega.png)

Con la entrega preparada:

- **Marcar como listo** indica que ya está preparada.
- **Iniciar reparto** aparece en reparto local cuando ya está listo, e indica que salió.
- **Editar entrega** corrige cantidades, dirección, costo o acuerdo.
- En **Más acciones** están **Volver a preparación** y **Descartar entrega**.

![Entrega preparada de un pedido marcado como listo](docs/manual/09-entrega-lista-para-reparto.png)

Cuando el cliente ya la tiene, pulsa **Confirmar entrega**, revisa y vuelve a pulsar **Confirmar
entrega**. **No se puede deshacer.**

![Ventana de confirmación de una entrega](docs/manual/10-confirmar-entrega.png)

Si no aparece el botón, la pantalla muestra **Para confirmar falta:** con lo que hay que resolver; por
ejemplo, un precio, el acuerdo de pago o, si el negocio cobra el envío, su costo.

Si quedan productos, el pedido pasa a **Parcialmente entregado**. Cuando estén disponibles, prepara y
confirma otra entrega. Desde la primera entrega el pedido sigue en ese estado hasta completarse, así
que las siguientes ya no se marcan como listas.

## Acuerdo de pago no es pago

El **Acuerdo de pago** anota **cómo se acordó** pagar:

- El cliente paga productos y envío al negocio.
- El cliente paga productos al negocio y envío al repartidor.
- El repartidor adelanta los productos al negocio y cobra productos y envío al cliente.

No significa que el dinero ya se haya recibido. Encargo no registra pagos ni saldos: compruébalo por
tu cuenta.

## Consultar el historial

Abre el pedido y ve a **Entregas → Entregas completadas**. Cada entrega muestra la fecha y la hora,
los productos, su importe y, en reparto, el envío, el acuerdo de pago y la dirección. Una entrega
completada ya no cambia.

![Pedido entregado en dos partes, cada una con su costo de envío](docs/manual/11-historial-de-entregas.png)

El historial es el de las entregas; no hay un registro de quién cambió cada dato.

## Si algo sale mal

| Qué ves | Qué hacer |
|---|---|
| «No pudimos cargar los pedidos» o «No pudimos cargar el pedido» | Pulsa **Reintentar** |
| «No se pudo actualizar. Se muestran los últimos datos cargados.» | Lo que ves puede estar atrasado. Pulsa **Reintentar** |
| «No se pudo guardar» | Lo que escribiste se conserva. Lee el motivo. Si dice que no hubo conexión, revisa el pedido o la lista antes de repetir, para no duplicarlo |
| «No se pudo cambiar el estado.» y un motivo | Lee el motivo. Si fue un fallo de conexión o del sistema, revisa el estado del pedido antes de repetir. |
| «Pedido no encontrado» | Vuelve a la lista con **Ir a pedidos** y búscalo |
| Nada responde o todo falla | Abre **Estado del sistema**, al pie de la página, y avisa a quien instaló Encargo de lo que diga |

### «No se pudo confirmar el estado»

Puede pasar al pulsar **Marcar como listo** si se corta la conexión o falla el sistema: no se sabe si
el cambio llegó a guardarse. Las demás acciones de ese pedido quedan en pausa para no hacer cambios
sobre un dato dudoso.

1. Cuando vuelva la conexión, pulsa **Comprobar estado**. Si se guardó, el pedido aparece como
   **Listo** y puedes seguir.
2. Si sigue en preparación y el botón **Marcar como listo** continúa disponible, puedes pulsarlo otra
   vez.
3. Si el botón ya no está disponible, o pulsarlo no lo resuelve, pulsa **Comprobar estado** y, si el
   aviso sigue, **Continuar sin confirmar**, que aparece después de comprobar.

![Aviso de estado sin confirmar, con los botones Comprobar estado y Continuar sin confirmar](docs/manual/12-estado-sin-confirmar.png)

**Continuar sin confirmar** no envía nada: solo te deja seguir. El cambio anterior todavía podría
aplicarse más tarde, así que revisa el estado antes de hacer otra cosa con el pedido.

![Ventana que pide confirmar antes de continuar](docs/manual/13-continuar-sin-confirmar.png)
