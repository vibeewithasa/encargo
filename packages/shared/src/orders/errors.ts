/** Rechazos de las reglas que dependen del estado del pedido. */
import type { Order } from './entities.ts';

export const DOMAIN_ERRORS = {
  ORDER_CLOSED: 'El pedido está entregado o cancelado y ya no admite cambios.',
  ITEM_NOT_FOUND: 'El producto no pertenece a este pedido.',
  ITEM_LIMIT: 'El pedido ya no admite más productos.',
  ITEM_HAS_HISTORY:
    'No se puede quitar un producto con unidades encargadas, rechazadas o entregadas.',
  LAST_ITEM: 'El pedido necesita al menos un producto.',
  NAME_LOCKED: 'El nombre no se puede cambiar después de la primera entrega del producto.',
  PRICE_LOCKED: 'El precio no se puede cambiar después de la primera entrega del producto.',
  QUANTITY_REDUCTION_BLOCKED:
    'Este producto tiene unidades encargadas, rechazadas o entregadas. Rechaza las que ya no quiera.',
  INSUFFICIENT_QUANTITY: 'La cantidad supera las unidades que admiten esta operación.',
  MODE_LOCKED: 'La modalidad y la preferencia no cambian después de la primera entrega.',
  DELIVERY_NOT_FOUND: 'No existe esa entrega preparada en el pedido.',
  PREPARED_DELIVERY_EXISTS: 'El pedido ya tiene una entrega preparada.',
  PREPARED_DELIVERY_CONFLICT: 'Corrige o descarta la entrega preparada antes de continuar.',
  ORDER_NOT_COMPLETE: 'La entrega completa exige resolver las unidades pendientes y encargadas.',
  DELIVERY_NOT_COMPLETE: 'La entrega completa debe incluir todas las unidades confirmadas.',
  UNKNOWN_PRICE: 'Falta el precio de algún producto de la entrega.',
  SHIPPING_NOT_APPLICABLE: 'La recogida en tienda no lleva dirección, costo ni acuerdo de reparto.',
  DELIVERY_ADDRESS_REQUIRED: 'Indica la dirección de entrega antes de confirmar el reparto.',
  PAYMENT_AGREEMENT_REQUIRED: 'Define el acuerdo de pago antes de confirmar el reparto.',
  SHIPPING_COST_REQUIRED: 'Indica el costo de envío que cobra el negocio.',
  CANCEL_AFTER_DELIVERY: 'No se puede cancelar un pedido que ya tiene entregas.',
  INVALID_STATUS_CHANGE: 'El pedido no puede pasar a ese estado.',
} as const;

export type DomainErrorCode = keyof typeof DOMAIN_ERRORS;

export type DomainResult =
  | { ok: true; order: Order }
  | { ok: false; error: { code: DomainErrorCode; message: string } };

export const failure = (code: DomainErrorCode): DomainResult => ({
  ok: false,
  error: { code, message: DOMAIN_ERRORS[code] },
});
