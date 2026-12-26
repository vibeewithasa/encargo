/** Campos Zod reutilizados por las entradas y por las entidades. */
import { z } from 'zod';
import {
  DELIVERY_PREFERENCES,
  FULFILLMENT_MODES,
  MAX_AMOUNT_CENTS,
  MAX_QUANTITY,
  PAYMENT_AGREEMENTS,
} from './catalog.ts';

/** Mensaje para objetos mal formados o con campos no permitidos. */
export const objectError = {
  error: 'Los datos no son válidos o incluyen campos no permitidos.',
};

export const idSchema = z.uuid({ error: 'El identificador no es válido.' });

function quantityFrom(minimum: number, tooSmall: string) {
  return z
    .int({ error: 'La cantidad debe ser un número entero.' })
    .min(minimum, { error: tooSmall })
    .max(MAX_QUANTITY, { error: `La cantidad no puede superar ${MAX_QUANTITY}.` });
}

export const quantitySchema = quantityFrom(0, 'La cantidad no puede ser negativa.');
export const positiveQuantitySchema = quantityFrom(1, 'La cantidad debe ser al menos 1.');

/** `null` significa importe desconocido; nunca equivale a cero. */
export const amountSchema = z
  .int({ error: 'El importe debe ser un número entero de centavos.' })
  .min(0, { error: 'El importe no puede ser negativo.' })
  .max(MAX_AMOUNT_CENTS, { error: 'El importe es demasiado grande.' })
  .nullable();

export const dateSchema = z.iso.date({ error: 'La fecha debe tener el formato AAAA-MM-DD.' });
export const timestampSchema = z.iso.datetime({ error: 'La fecha y hora no son válidas.' });

function requiredText(required: string, maximum: number) {
  return z
    .string({ error: required })
    .trim()
    .min(1, { error: required })
    .max(maximum, { error: `Usa como máximo ${maximum} caracteres.` });
}

export const customerNameSchema = requiredText('El nombre del cliente es obligatorio.', 120);
export const productNameSchema = requiredText('El nombre del producto es obligatorio.', 120);

/** Texto opcional: vacío se normaliza a `null`. */
export const optionalTextSchema = z
  .string({ error: 'El valor debe ser texto.' })
  .trim()
  .max(500, { error: 'Usa como máximo 500 caracteres.' })
  .transform((value) => (value === '' ? null : value))
  .nullable();

/** Teléfono mexicano: se guardan los 10 dígitos; admite `+52` y separadores habituales. */
export const phoneSchema = z
  .string({ error: 'El teléfono es obligatorio.' })
  .overwrite((value) => value.replace(/[\s().-]/g, '').replace(/^\+52(?=\d{10}$)/, ''))
  .regex(/^\d{10}$/, { error: 'Escribe un teléfono mexicano de 10 dígitos (admite +52).' });

export const fulfillmentModeSchema = z.enum(FULFILLMENT_MODES, {
  error: 'Elige recogida en tienda o reparto local.',
});
export const deliveryPreferenceSchema = z.enum(DELIVERY_PREFERENCES, {
  error: 'Elige entrega completa o parcial.',
});
export const paymentAgreementSchema = z
  .enum(PAYMENT_AGREEMENTS, { error: 'Elige un acuerdo de pago válido.' })
  .nullable();

export const deliveryLinesSchema = z
  .array(
    z.strictObject({ orderItemId: idSchema, quantity: positiveQuantitySchema }, objectError),
    { error: 'Indica los productos de la entrega.' },
  )
  .min(1, { error: 'La entrega necesita al menos un producto.' })
  .refine((lines) => new Set(lines.map((line) => line.orderItemId)).size === lines.length, {
    error: 'No repitas un producto en la misma entrega.',
  });
