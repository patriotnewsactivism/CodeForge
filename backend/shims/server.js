/**
 * Local stand-in for the `convex/server` function builders.
 *
 * Each builder simply tags the definition with its kind so the local runtime
 * can invoke it. Argument/return validators are ignored.
 */
const builder = (kind) => (definition = {}) => ({
  __kind: kind,
  __isFunction: true,
  args: definition.args ?? {},
  returns: definition.returns,
  handler: definition.handler,
});

export const query = builder("query");
export const mutation = builder("mutation");
export const action = builder("action");
export const internalQuery = builder("query");
export const internalMutation = builder("mutation");
export const internalAction = builder("action");

export const httpAction = (handler) => ({ __kind: "http", __isFunction: true, handler });

export function defineSchema(schema) {
  return schema;
}

export function defineTable(fields) {
  const table = {
    __fields: fields,
    index() {
      return table;
    },
    searchIndex() {
      return table;
    },
    vectorIndex() {
      return table;
    },
  };
  return table;
}

export function httpRouter() {
  const routes = [];
  const router = {
    __httpRoutes: routes,
    route(definition) {
      routes.push(definition);
      return router;
    },
  };
  return router;
}

export class HttpRouter {}

export function paginationOptsValidator() {
  return { __validator: "pagination" };
}
