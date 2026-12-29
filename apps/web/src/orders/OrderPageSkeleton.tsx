/** Huecos con las dos columnas del detalle: productos y resumen a un lado, formulario al otro. */
function Block({ lines }: { lines: string[] }) {
  return (
    <div className="space-y-3 p-4 sm:p-5">
      <span className="skeleton h-5 w-28" />
      {lines.map((width, index) => (
        <span key={index} className={`skeleton h-3.5 ${width}`} />
      ))}
    </div>
  );
}

function Fields({ count }: { count: number }) {
  return (
    <div className="space-y-3 p-4 sm:p-5">
      <span className="skeleton h-5 w-24" />
      {Array.from({ length: count }, (_, index) => (
        <span key={index} className="skeleton rounded-control h-11 w-full" />
      ))}
    </div>
  );
}

export function OrderPageSkeleton() {
  return (
    <>
      <p role="status" className="sr-only">
        Cargando pedido…
      </p>
      <div
        aria-hidden="true"
        data-skeleton
        className="motion-delayed grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,26rem)]"
      >
        <div className="panel divide-line divide-y">
          <Block lines={['w-3/4', 'w-1/2', 'w-2/3', 'w-2/5']} />
          <Block lines={['w-full', 'w-full', 'w-full', 'w-full']} />
        </div>
        <div className="panel divide-line divide-y">
          <Fields count={2} />
          <Fields count={2} />
          <Fields count={1} />
        </div>
      </div>
    </>
  );
}
