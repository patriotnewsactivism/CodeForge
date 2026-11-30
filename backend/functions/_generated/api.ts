/**
 * Local runtime: function references.
 *
 * `api.notes.list` and `internal.engine.runAgentLoop` are plain descriptors —
 * the local client sends `module.function` to the backend server, which looks
 * the handler up in the loaded module registry.
 */
export type FunctionRef = { __module: string; __name: string };

const UNSAFE = new Set(["then", "toJSON", "inspect", "constructor", "prototype", "nodeType"]);

function isUnsafe(key: string | symbol): boolean {
  return typeof key === "symbol" || UNSAFE.has(key as string);
}

function namespaceRefs(): any {
  return new Proxy(
    {},
    {
      get(_target, moduleName: string | symbol) {
        if (isUnsafe(moduleName)) return undefined;
        return new Proxy(
          {},
          {
            get(_t2, name: string | symbol) {
              if (isUnsafe(name)) return undefined;
              const ref: FunctionRef = { __module: String(moduleName), __name: String(name) };
              return ref;
            },
          },
        );
      },
    },
  );
}

export const api: any = namespaceRefs();
export const internal: any = namespaceRefs();
export const components: any = {};
