import { EnvironmentId } from "@t3tools/contracts";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import type * as McpInvocationContext from "./McpInvocationContext.ts";
import { McpSessionRegistry } from "./McpSessionRegistry.ts";

export const layer = Layer.sync(McpSessionRegistry, () => {
  const sessions = new Map<string, McpInvocationContext.McpInvocationScope>();
  return McpSessionRegistry.of({
    issue: ({ threadId, providerInstanceId }) =>
      Effect.map(Clock.currentTimeMillis, (issuedAt) => {
        const token = `mcp-test:${threadId}`;
        sessions.set(token, {
          environmentId: EnvironmentId.make("environment:mcp-test"),
          threadId,
          providerSessionId: token,
          providerInstanceId,
          capabilities: new Set(["preview", "orchestration"]),
          issuedAt,
        });
        return {
          config: {
            environmentId: EnvironmentId.make("environment:mcp-test"),
            threadId,
            providerSessionId: token,
            providerInstanceId,
            endpoint: "http://127.0.0.1/mcp",
            authorizationHeader: `Bearer ${token}`,
          },
        };
      }),
    resolve: (rawToken) => Effect.sync(() => sessions.get(rawToken)),
    revokeProviderSession: (providerSessionId) =>
      Effect.sync(() => {
        for (const [token, scope] of sessions) {
          if (scope.providerSessionId === providerSessionId) {
            sessions.delete(token);
          }
        }
      }),
    revokeThread: (threadId) =>
      Effect.sync(() => {
        for (const [token, scope] of sessions) {
          if (scope.threadId === threadId) {
            sessions.delete(token);
          }
        }
      }),
    revokeAll: Effect.sync(() => {
      sessions.clear();
    }),
  });
});
