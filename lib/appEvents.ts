type Event = 'restored' | 'planning';
const listeners: Record<Event, Set<() => void>> = { restored: new Set(), planning: new Set() };
export function subscribeAppEvent(event: Event, listener: () => void) {
  listeners[event].add(listener);
  return () => { listeners[event].delete(listener); };
}
export function emitAppEvent(event: Event) { listeners[event].forEach(listener => listener()); }
