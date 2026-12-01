import { ApiError } from '../utils/api-client';

/** Awaits a promise that must reject with an ApiError, and returns that error. */
export async function rejection(promise: Promise<unknown>): Promise<ApiError> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof ApiError) return error;
    throw new Error('expected an ApiError', { cause: error });
  }
  throw new Error('expected a rejection');
}
