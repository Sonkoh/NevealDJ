/**
 * Minimal type declarations for the Node built-ins used by the engine tests (the project does not
 * install @types/node). Only function declarations, so it merges harmlessly with other shims or with
 * real Node typings if they are added later.
 */
declare module "node:test" {
  export function test(name: string, fn: () => void | Promise<void>): Promise<void>;
  export function test(name: string, opts: { skip?: boolean | string; timeout?: number }, fn: () => void | Promise<void>): Promise<void>;
}

declare module "node:assert/strict" {
  function assert(value: unknown, message?: string): asserts value;
  namespace assert {
    function ok(value: unknown, message?: string): asserts value;
    function equal(actual: unknown, expected: unknown, message?: string): void;
    function notEqual(actual: unknown, expected: unknown, message?: string): void;
    function deepEqual(actual: unknown, expected: unknown, message?: string): void;
    function notDeepEqual(actual: unknown, expected: unknown, message?: string): void;
    function throws(fn: () => unknown, message?: string): void;
  }
  export default assert;
}

declare module "node:fs" {
  export function readFileSync(path: string, encoding: "utf8"): string;
  export function existsSync(path: string): boolean;
}

declare module "node:path" {
  export function join(...parts: string[]): string;
}

interface ImportMeta {
  dirname: string;
}

