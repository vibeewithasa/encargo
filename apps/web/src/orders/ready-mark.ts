/**
 * Marca de un «Marcar como listo» enviado y sin confirmar. Vive en sessionStorage: sobrevive a una
 * recarga de la pestaña y desaparece con ella. Guarda la fecha del pedido al enviar. No caduca: que
 * pase el tiempo no demuestra que el servidor haya terminado.
 */
const PREFIX = 'encargo:ready:';
/** Copia para cuando el navegador no deja usar sessionStorage. */
const memory = new Map<string, string>();
const listeners = new Set<() => void>();

export function subscribeMarks(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function readMark(id: string): string | null {
  try {
    return sessionStorage.getItem(PREFIX + id) ?? memory.get(id) ?? null;
  } catch {
    return memory.get(id) ?? null;
  }
}

/** Con `null` la quita. */
export function writeMark(id: string, since: string | null) {
  if (since === null) memory.delete(id);
  else memory.set(id, since);
  try {
    if (since === null) sessionStorage.removeItem(PREFIX + id);
    else sessionStorage.setItem(PREFIX + id, since);
  } catch {
    // Vale la copia en memoria, que dura lo que dure la página.
  }
  listeners.forEach((listener) => listener());
}
