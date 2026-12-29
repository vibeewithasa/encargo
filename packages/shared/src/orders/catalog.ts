/** Valores cerrados del dominio, etiquetas en español y límites de entrada. */

export const FULFILLMENT_MODES = ['store_pickup', 'local_delivery'] as const;
export type FulfillmentMode = (typeof FULFILLMENT_MODES)[number];
export const FULFILLMENT_MODE_LABELS: Record<FulfillmentMode, string> = {
  store_pickup: 'Recogida en tienda',
  local_delivery: 'Reparto local',
};

export const DELIVERY_PREFERENCES = ['complete', 'partial'] as const;
export type DeliveryPreference = (typeof DELIVERY_PREFERENCES)[number];
export const DELIVERY_PREFERENCE_LABELS: Record<DeliveryPreference, string> = {
  complete: 'Entrega completa',
  partial: 'Entrega parcial',
};

export const ORDER_STATUSES = [
  'pending',
  'to_order',
  'preparing',
  'ready',
  'out_for_delivery',
  'partially_delivered',
  'delivered',
  'cancelled',
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];
export const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  pending: 'Pendiente',
  to_order: 'Por encargar',
  preparing: 'En preparación',
  ready: 'Listo',
  out_for_delivery: 'En reparto',
  partially_delivered: 'Parcialmente entregado',
  delivered: 'Entregado',
  cancelled: 'Cancelado',
};

/** Estados que una persona puede pedir; el resto se deducen de las cantidades. */
export const REQUESTABLE_STATUSES = [
  'preparing',
  'ready',
  'out_for_delivery',
  'cancelled',
] as const;

export const PAYMENT_AGREEMENTS = [
  'business_collects_all',
  'courier_collects_shipping',
  'courier_advances_products',
] as const;
export type PaymentAgreement = (typeof PAYMENT_AGREEMENTS)[number];
export const PAYMENT_AGREEMENT_LABELS: Record<PaymentAgreement, string> = {
  business_collects_all: 'El cliente paga productos y envío al negocio',
  courier_collects_shipping: 'El cliente paga productos al negocio y envío al repartidor',
  courier_advances_products:
    'El repartidor adelanta los productos al negocio y cobra productos y envío al cliente',
};

// Límites de entrada. Ninguno se aplica a los totales acumulados.

/** Unidades por línea de producto (y por tanto en cada cantidad que sale de ella). */
export const MAX_QUANTITY = 10_000;
/** Cada precio unitario y cada costo de envío individual: 1 000 000 MXN. */
export const MAX_AMOUNT_CENTS = 100_000_000;
/** Productos por pedido. */
export const MAX_ITEMS = 100;
export const MAX_NAME_LENGTH = 120;
export const MAX_TEXT_LENGTH = 500;

/** Pedidos por página del listado. */
export const PAGE_SIZE = 10;
/** Cota de la página pedida, para que el desplazamiento nunca desborde la consulta. */
export const MAX_PAGE = 1_000_000;
