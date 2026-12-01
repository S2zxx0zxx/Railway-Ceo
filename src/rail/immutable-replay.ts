/** Cache observations only for exact, deeply immutable inputs. A freeze flag on
 * the root, a revision number, hash supplied by a caller, or a serialized copy
 * never establishes trust. Every cache miss still executes the full validator.
 * Weak keys let obsolete histories be collected; no checkpoint is exported. */
const immutable = new WeakSet<object>();
export function deeplyImmutable(value: unknown, visiting = new WeakSet<object>()): boolean {
  if (value === null || typeof value !== 'object') return typeof value !== 'function';
  if (immutable.has(value)) return true;
  if (!Object.isFrozen(value) || visiting.has(value)) return false;
  const proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null && !Array.isArray(value)) return false;
  visiting.add(value);
  for (const key of Reflect.ownKeys(value)) {
    const d = Object.getOwnPropertyDescriptor(value, key)!;
    if (!('value' in d) || !deeplyImmutable(d.value, visiting)) { visiting.delete(value); return false; }
  }
  visiting.delete(value); immutable.add(value); return true;
}
type Node<T> = { next: WeakMap<object, Node<T>>; value?: Promise<T> };
const absent = Object.freeze({}), nullValue = Object.freeze({});
export function immutableReplayCache<T>() {
  const root: Node<T> = { next: new WeakMap() };
  return async (identity: object, inputs: readonly unknown[], compute: () => Promise<T>): Promise<T> => {
    // identity is an internal immutable catalog/engine, never a caller token.
    if (!inputs.every(x => x === undefined || x === null || (typeof x === 'object' && deeplyImmutable(x)))) return compute();
    let node = root;
    for (const key of [identity, ...inputs.map(x => x === undefined ? absent : x === null ? nullValue : x)]) {
      let child = node.next.get(key as object);
      if (!child) { child = { next: new WeakMap() }; node.next.set(key as object, child); }
      node = child;
    }
    if (node.value) return node.value;
    const result = compute(); node.value = result;
    try { return await result; } catch (error) { if (node.value === result) delete node.value; throw error; }
  };
}
