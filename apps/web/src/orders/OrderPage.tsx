/** Detalle operativo de un pedido y edición de sus datos generales. */
import { orderParamsSchema } from '@encargo/shared';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useLocation, useParams } from 'react-router';
import { Notice } from '../ui/Notice.tsx';
import { PageHeading } from '../ui/PageHeading.tsx';
import { RetryButton, StaleNotice } from '../ui/Retry.tsx';
import { isMissing, orderQueryOptions, useUpdateOrder } from './api.ts';
import { formatDay, formatPhone, formatTime } from './format.ts';
import { backToList, readOrderPageState } from './navigation.ts';
import { GeneralData, OrderDetails } from './OrderDetails.tsx';
import { OrderEditForm } from './OrderEditForm.tsx';
import { OrderPageSkeleton } from './OrderPageSkeleton.tsx';
import { Status } from './Status.tsx';

function Missing({ from }: { from: string }) {
  return (
    <div className="space-y-5">
      <PageHeading back={backToList(from)} title="Pedido" />
      <Notice
        icon="noMatch"
        title="Pedido no encontrado"
        action={
          <Link to={backToList(from)} className="button">
            Ir a pedidos
          </Link>
        }
      >
        Puede que el enlace esté incompleto o que el pedido no exista.
      </Notice>
    </div>
  );
}

function OrderById({ id, from, created }: { id: string; from: string; created: boolean }) {
  const query = useQuery(orderQueryOptions(id));
  const save = useUpdateOrder(id);
  // Se conserva cuando el formulario desaparece: así se sabe que un cierre descartó cambios.
  const [unsaved, setUnsaved] = useState(false);
  const order = query.data;
  const retry = () => void query.refetch();

  if (isMissing(query.error)) return <Missing from={from} />;

  if (!order) {
    return (
      <div className="space-y-5">
        <PageHeading back={backToList(from)} title="Pedido">
          {/* El sitio de la línea de estado, para que nada salte al llegar los datos. */}
          {!query.isError && <span aria-hidden="true" className="skeleton mt-1 h-6 w-72 max-w-full" />}
        </PageHeading>
        {query.isError ? (
          <Notice
            role="alert"
            icon="alert"
            title="No pudimos cargar el pedido"
            action={<RetryButton busy={query.isFetching} onRetry={retry} />}
          >
            Revisa tu conexión y vuelve a intentarlo.
          </Notice>
        ) : (
          <OrderPageSkeleton />
        )}
      </div>
    );
  }

  const closed = order.status === 'delivered' || order.status === 'cancelled';
  return (
    <div className="space-y-5">
      <PageHeading back={backToList(from)} title={order.customerName}>
        <p className="text-muted mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm tabular-nums">
          <Status status={order.status} />
          <span>{formatPhone(order.customerPhone)}</span>
          <span>
            Registrado el {formatDay(order.createdAt)}, {formatTime(order.createdAt)}
          </span>
        </p>
      </PageHeading>

      {created && (
        <p role="status" className="panel motion-enter text-tone-success p-3 text-sm font-semibold">
          Pedido registrado.
        </p>
      )}
      {query.isError && <StaleNotice busy={query.isFetching} onRetry={retry} />}
      {closed && save.error && (
        <p role="alert" className="panel text-tone-danger p-3 text-sm font-semibold">
          No se guardaron los cambios. {save.error.message}
        </p>
      )}
      {closed && unsaved && !save.error && (
        <p role="alert" className="panel text-tone-danger p-3 text-sm font-semibold">
          El pedido se cerró: los cambios sin guardar de sus datos se descartaron.
        </p>
      )}

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,26rem)]">
        <OrderDetails order={order} closed={closed} unsaved={unsaved} />
        {closed ? (
          <GeneralData order={order} />
        ) : (
          <OrderEditForm order={order} save={save} onDirtyChange={setUnsaved} />
        )}
      </div>
    </div>
  );
}

export function OrderPage() {
  const { id = '' } = useParams();
  const { from, created } = readOrderPageState(useLocation().state);

  // Lo que no es un identificador no llega a pedirse.
  if (!orderParamsSchema.safeParse({ id }).success) return <Missing from={from} />;
  // La clave evita que un pedido herede el formulario o el guardado de otro.
  return <OrderById key={id} id={id} from={from} created={created} />;
}
