/// <reference types="vite/client" />

// Tests read src/styles.css to guard layout rules; @types/node is not a
// dependency, so declare the one function they use.
declare module 'node:fs' {
  export function readFileSync(path: string, encoding: string): string;
}
