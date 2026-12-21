/* A replaceable clock, so tests can freeze "now". */
let source = () => Date.now();
export const now = () => source();
export function setClock(fn) { source = fn || (() => Date.now()); }
