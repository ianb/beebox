/**
 * A claude-engine run selected a third-party model (an owner-added OpenRouter
 * model) that this box cannot run yet. The provider's subclass names the fix;
 * callers catch this base to refuse the turn before any subprocess exists
 * (`core/provider-env.ts`).
 */
export class ProviderSetupError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ProviderSetupError";
  }
}
