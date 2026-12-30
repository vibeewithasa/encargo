import { useRef } from 'react';
import { FormProvider, useForm, useWatch, type Control } from 'react-hook-form';
import { Link, useLocation, useNavigate } from 'react-router';
import { PageHeading } from '../ui/PageHeading.tsx';
import { ApiRequestError, useCreateOrder } from './api.ts';
import { CustomerSection, DeliverySection, NotesSection } from './form/GeneralFields.tsx';
import { ProductsSection } from './form/ProductFields.tsx';
import { SubmitArea } from './form/SubmitArea.tsx';
import { createResolver, emptyOrder, previewOrder, type OrderValues } from './form/values.ts';
import { backToList, readOrderPageState } from './navigation.ts';
import { Summary } from './Summary.tsx';
import type { CreateOrderInput } from '@encargo/shared';

/** Aparte, para que escribir en un producto solo repinte el resumen. */
function LiveSummary({ control }: { control: Control<OrderValues, unknown, CreateOrderInput> }) {
  const [items, mode] = useWatch({ control, name: ['items', 'fulfillmentMode'] });
  const preview = previewOrder(items);
  return (
    <>
      <Summary order={preview} />
      {preview.incomplete > 0 && (
        <p className="text-tone-pending mt-2 text-xs">
          Hay productos con cantidades sin completar que aún no se suman.
        </p>
      )}
      {mode === 'local_delivery' && (
        <p className="text-muted mt-2 text-xs">El envío se define al preparar la entrega.</p>
      )}
    </>
  );
}

export function NewOrderPage() {
  const { from } = readOrderPageState(useLocation().state);
  const navigate = useNavigate();
  const create = useCreateOrder();
  const form = useForm<OrderValues, unknown, CreateOrderInput>({
    defaultValues: emptyOrder(),
    resolver: createResolver,
  });
  // Síncrono: dos envíos seguidos no esperan a que se repinte el botón.
  const sending = useRef(false);
  // Sin respuesta no se sabe si llegó a guardarse, y repetir el envío crearía otro.
  let failure = create.error?.message;
  if (create.error instanceof ApiRequestError && create.error.status === 0) {
    failure += ' Antes de repetirlo, comprueba en el listado que no se haya registrado.';
  }

  function send(input: CreateOrderInput) {
    if (sending.current) return;
    sending.current = true;
    create.mutate(input, {
      onSuccess: (order) => {
        void navigate(`/pedidos/${order.id}/editar`, {
          replace: true,
          state: { from, created: true },
        });
      },
      onSettled: () => {
        sending.current = false;
      },
    });
  }

  return (
    <div className="space-y-5">
      <PageHeading back={backToList(from)} title="Nuevo pedido" />

      <FormProvider {...form}>
        <form
          noValidate
          aria-label="Nuevo pedido"
          onSubmit={(event) => void form.handleSubmit(send)(event)}
          className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]"
        >
          <div className="panel divide-line divide-y">
            <CustomerSection />
            <ProductsSection />
            <DeliverySection />
            <NotesSection />
          </div>

          <aside aria-label="Resumen del pedido" className="panel p-4 sm:p-5 lg:sticky lg:top-4">
            <h2 className="font-display mb-3 text-lg font-semibold">Resumen</h2>
            <LiveSummary control={form.control} />
            <SubmitArea
              label="Registrar pedido"
              busyLabel="Registrando…"
              busy={create.isPending}
              invalid={Object.keys(form.formState.errors).length > 0}
              failure={failure}
            >
              <Link to={backToList(from)} className="button button-quiet">
                Cancelar
              </Link>
            </SubmitArea>
          </aside>
        </form>
      </FormProvider>
    </div>
  );
}
