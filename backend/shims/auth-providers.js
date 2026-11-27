/**
 * Local stand-in for the `@convex-dev/auth/providers/*` modules.
 * Provider configuration is not used by the local session handling.
 */
const provider = (id) => (config = {}) => ({ id, ...config });

export const Password = provider("password");
export const Email = provider("email");
export const ConvexCredentials = provider("credentials");
export const Anonymous = provider("anonymous");
export const GitHub = provider("github");
export const Google = provider("google");

export default Password;
