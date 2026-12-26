import { applyDecorators } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse } from '@nestjs/swagger';
import { SWAGGER_AUTH_SCHEME } from 'src/common/swagger/swagger-auth.constants';

export function ApiDocsSignUp() {
	return applyDecorators(
		ApiOperation({
			summary: 'Create a new user account',
			description: 'Register a new user with email and password',
		}),
		ApiResponse({ status: 201, description: 'User successfully created' }),
		ApiResponse({ status: 400, description: 'Invalid input data' }),
		ApiResponse({ status: 409, description: 'Email already exists' }),
		ApiResponse({ status: 429, description: 'Too many requests' }),
	);
}

export function ApiDocsSignIn() {
	return applyDecorators(
		ApiOperation({
			summary: 'Sign in to user account',
			description: 'Authenticate user and receive access tokens',
		}),
		ApiResponse({ status: 200, description: 'Successfully authenticated' }),
		ApiResponse({ status: 401, description: 'Invalid credentials' }),
		ApiResponse({ status: 429, description: 'Too many requests' }),
	);
}

export function ApiDocsCreateLoginApiKey() {
	return applyDecorators(
		ApiOperation({
			summary: 'Create temporary login API key',
			description:
				'Create a temporary API key for admin self-login replacement',
		}),
		ApiResponse({
			status: 201,
			description: 'Login API key created successfully',
		}),
		ApiResponse({
			status: 401,
			description: 'Unauthorized',
		}),
		ApiResponse({
			status: 403,
			description: 'Forbidden',
		}),
		ApiBearerAuth(SWAGGER_AUTH_SCHEME),
	);
}

export function ApiDocsSignInWithApiKey() {
	return applyDecorators(
		ApiOperation({
			summary: 'Sign in using a temporary API key',
			description: 'Authenticate user with API key and return tokens',
		}),
		ApiResponse({ status: 200, description: 'Successfully authenticated' }),
		ApiResponse({ status: 401, description: 'Invalid API key' }),
		ApiResponse({ status: 429, description: 'Too many requests' }),
	);
}

export function ApiDocsRefreshTokens() {
	return applyDecorators(
		ApiOperation({
			summary: 'Refresh access token',
			description: 'Get a new access token using refresh token',
		}),
		ApiResponse({
			status: 200,
			description: 'Token refreshed successfully',
		}),
		ApiResponse({
			status: 401,
			description:
				'The session is dead; sign out. `code` is one of: REFRESH_TOKEN_MISSING (no refresh cookie); REFRESH_TOKEN_INVALID (bad signature, expired, wrong issuer or audience, or a token that is not stored, e.g. one already rotated or revoked); REFRESH_SESSION_NOT_FOUND (the user has no live session); REFRESH_TOKEN_REUSED (reuse detected under the refresh lock; the token family was revoked); REFRESH_USER_NOT_FOUND (the user was deleted).',
		}),
		ApiResponse({
			status: 403,
			description:
				'Web only: the CSRF header is missing or does not match the csrfToken cookie (`code`: CSRF_TOKEN_INVALID). The session is still alive.',
		}),
		ApiResponse({
			status: 409,
			description:
				'Another refresh for this user is in progress (`code`: REFRESH_IN_PROGRESS). The session is alive; retry after the `Retry-After` header (seconds).',
			headers: {
				'Retry-After': {
					description: 'Seconds to wait before retrying',
					schema: { type: 'integer', example: 1 },
				},
			},
		}),
		ApiResponse({ status: 429, description: 'Too many requests' }),
		ApiBearerAuth(SWAGGER_AUTH_SCHEME),
	);
}

export function ApiDocsLogout() {
	return applyDecorators(
		ApiOperation({
			summary: 'Logout from current session',
			description: 'Invalidate the current refresh token',
		}),
		ApiResponse({ status: 200, description: 'Successfully logged out' }),
		ApiResponse({
			status: 401,
			description:
				'Unauthorized. Refresh-cookie failures carry the same `code` values as POST /auth/refresh.',
		}),
		ApiResponse({
			status: 403,
			description:
				'Web only: the CSRF header is missing or does not match the csrfToken cookie (`code`: CSRF_TOKEN_INVALID).',
		}),
		ApiResponse({ status: 429, description: 'Too many requests' }),
		ApiBearerAuth(SWAGGER_AUTH_SCHEME),
	);
}

export function ApiDocsLogoutAll() {
	return applyDecorators(
		ApiOperation({
			summary: 'Logout from all sessions',
			description: 'Invalidate all refresh tokens for the user',
		}),
		ApiResponse({
			status: 200,
			description: 'Successfully logged out from all sessions',
		}),
		ApiResponse({ status: 401, description: 'Unauthorized' }),
		ApiResponse({ status: 429, description: 'Too many requests' }),
		ApiBearerAuth(SWAGGER_AUTH_SCHEME),
	);
}

export function ApiDocsGetMfaStatus() {
	return applyDecorators(ApiBearerAuth(SWAGGER_AUTH_SCHEME));
}

export function ApiDocsBeginTotpSetup() {
	return applyDecorators(
		ApiBearerAuth(SWAGGER_AUTH_SCHEME),
		ApiOperation({
			summary: 'Start TOTP set-up',
			description:
				'Issue a new TOTP secret, to be confirmed on verify-setup. While two-factor authentication is enabled, disable it first.',
		}),
		ApiResponse({ status: 201, description: 'Secret and otpauth URI' }),
		ApiResponse({
			status: 409,
			description:
				'Two-factor authentication is already enabled (`code: MFA_ALREADY_ENABLED`)',
		}),
		ApiResponse({ status: 429, description: 'Too many requests' }),
	);
}

export function ApiDocsVerifyTotpSetup() {
	return applyDecorators(ApiBearerAuth(SWAGGER_AUTH_SCHEME));
}

export function ApiDocsDisableTotp() {
	return applyDecorators(ApiBearerAuth(SWAGGER_AUTH_SCHEME));
}

export function ApiDocsListPasskeys() {
	return applyDecorators(ApiBearerAuth(SWAGGER_AUTH_SCHEME));
}

export function ApiDocsBeginPasskeyRegistration() {
	return applyDecorators(ApiBearerAuth(SWAGGER_AUTH_SCHEME));
}

export function ApiDocsVerifyPasskeyRegistration() {
	return applyDecorators(ApiBearerAuth(SWAGGER_AUTH_SCHEME));
}

export function ApiDocsDeletePasskey() {
	return applyDecorators(ApiBearerAuth(SWAGGER_AUTH_SCHEME));
}

export function ApiDocsListSessions() {
	return applyDecorators(ApiBearerAuth(SWAGGER_AUTH_SCHEME));
}

export function ApiDocsRevokeOtherSessions() {
	return applyDecorators(ApiBearerAuth(SWAGGER_AUTH_SCHEME));
}

export function ApiDocsRevokeSession() {
	return applyDecorators(ApiBearerAuth(SWAGGER_AUTH_SCHEME));
}

export function ApiDocsGetAuditHistory() {
	return applyDecorators(ApiBearerAuth(SWAGGER_AUTH_SCHEME));
}
