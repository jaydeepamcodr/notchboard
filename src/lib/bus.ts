/** Tiny in-page event bus used instead of Tauri events in the browser preview. */
type Handler = (payload: unknown) => void;
const handlers = new Map<string, Set<Handler>>();

export function on(name: string, h: Handler): () => void {
  if (!handlers.has(name)) handlers.set(name, new Set());
  handlers.get(name)!.add(h);
  return () => handlers.get(name)?.delete(h);
}

export function emit(name: string, payload?: unknown) {
  handlers.get(name)?.forEach((h) => h(payload));
}
