// Pure helpers only: this directory is unit-tested with `bun test`, so no Nuxt or Vue imports.
import { type ApiClient, ApiError, CLIENT_ERROR_CODES, isApiError } from './api-client';

/** Returns the validated body, or null if it does not match the `/health` contract. */
export type HealthParser<T> = (body: unknown) => T | null;

/**
 * `GET /api/health`. A 503 whose body is a valid health response (DB down, ADR 0005) is data,
 * not an error. Anything else that is not a valid health body rejects with an ApiError.
 */
export async function fetchHealth<T>(
  client: ApiClient,
  parse: HealthParser<T>,
  signal?: AbortSignal,
): Promise<T> {
  let body: unknown;
  try {
    body = await client.request('/health', { signal });
  } catch (error) {
    const health = isApiError(error) && error.status === 503 ? parse(error.body) : null;
    if (health !== null) return health;
    throw error;
  }
  const health = parse(body);
  if (health === null) {
    throw new ApiError({
      status: 200,
      code: CLIENT_ERROR_CODES.invalidResponse,
      message: 'The /health response does not match the contract',
    });
  }
  return health;
}
