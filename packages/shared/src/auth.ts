import { z } from 'zod';

/** ADR 0007: name of the signed, HTTP-only session cookie. */
export const SESSION_COOKIE_NAME = 'as_session';
export const LOGIN_PASSWORD_MAX_LENGTH = 1024;

/** `POST /auth/login` request body. */
export const loginRequestSchema = z.object({
  password: z.string().min(1).max(LOGIN_PASSWORD_MAX_LENGTH),
});

/** Body of `POST /auth/login` (200) and `GET /auth/me` (200); `POST /auth/logout` gives `false`. */
export const authStatusSchema = z.strictObject({ authenticated: z.boolean() });

export type LoginRequest = z.infer<typeof loginRequestSchema>;
export type AuthStatus = z.infer<typeof authStatusSchema>;
