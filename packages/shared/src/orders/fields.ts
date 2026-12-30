/** Campos Zod reutilizados por las entradas y por las entidades. */
import { z } from 'zod';
import {
  DELIVERY_PREFERENCES,
  FULFILLMENT_MODES,
  MAX_AMOUNT_CENTS,
  MAX_NAME_LENGTH,
  MAX_QUANTITY,
  MAX_TEXT_LENGTH,
  PAYMENT_AGREEMENTS,
} from './catalog.ts';

/** Mensaje para objetos mal formados o con campos no permitidos. */
export const objectError = {
  error: 'Los datos no son válidos o incluyen campos no permitidos.',
};

/** PostgreSQL no admite el carácter NUL en un texto: se rechaza antes de llegar a la base. */
export const withoutNul = (value: string) => !value.includes('\0');
export const nulError = { error: 'El texto contiene un carácter no permitido (NUL).' };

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
  .int({ error: 'Escribe un importe válido, sin fracciones de centavo.' })
  .min(0, { error: 'El importe no puede ser negativo.' })
  .max(MAX_AMOUNT_CENTS, { error: 'El importe no puede superar 1 000 000 MXN.' })
  .nullable();

export const dateSchema = z.iso.date({ error: 'La fecha debe tener el formato AAAA-MM-DD.' });
export const timestampSchema = z.iso.datetime({ error: 'La fecha y hora no son válidas.' });

function requiredText(required: string, maximum: number) {
  return z
    .string({ error: required })
    .trim()
    .min(1, { error: required })
    .max(maximum, { error: `Usa como máximo ${maximum} caracteres.` })
    .refine(withoutNul, nulError);
}

export const customerNameSchema = requiredText(
  'El nombre del cliente es obligatorio.',
  MAX_NAME_LENGTH,
);
export const productNameSchema = requiredText(
  'El nombre del producto es obligatorio.',
  MAX_NAME_LENGTH,
);

/** Texto opcional: vacío se normaliza a `null`. */
export const optionalTextSchema = z
  .string({ error: 'El valor debe ser texto.' })
  .trim()
  .max(MAX_TEXT_LENGTH, { error: `Usa como máximo ${MAX_TEXT_LENGTH} caracteres.` })
  .refine(withoutNul, nulError)
  .transform((value) => (value === '' ? null : value))
  .nullable();

const stripPhoneSeparators = (value: string) => value.replace(/[\s().-]/g, '');

/**
 * Dígitos a buscar dentro de los teléfonos guardados, o `null` si el texto no parece parte de uno.
 * Admite fragmentos; `+52` y `+52 1` se descartan porque ningún número nacional empieza por 1.
 * Con menos de 3 dígitos coincidiría casi cualquier teléfono.
 */
export function phoneSearchDigits(search: string): string | null {
  const digits = stripPhoneSeparators(search).replace(/^\+521?/, '');
  return /^\d{3,}$/.test(digits) ? digits : null;
}

/**
 * Teléfono mexicano: se guardan los 10 dígitos nacionales, así `+52` y el antiguo `+52 1` dan la
 * misma identidad. Ningún número nacional empieza por 0 o 1; exigirlo evita aceptar como válido
 * un `+52 1` al que le falta un dígito.
 */
export const phoneSchema = z
  .string({ error: 'El teléfono es obligatorio.' })
  .overwrite((value) => stripPhoneSeparators(value).replace(/^\+521?(?=\d{10}$)/, ''))
  .regex(/^[2-9]\d{9}$/, { error: 'Escribe un teléfono mexicano de 10 dígitos (admite +52).' });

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
