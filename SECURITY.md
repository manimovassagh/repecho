# Security policy

Please report security problems **privately** via
[GitHub security advisories](https://github.com/manimovassagh/repecho/security/advisories/new),
not as a public issue. You'll get an answer within a few days.

RepEcho's security model, in short:

- OAuth 2.0 with Hevy; the client secret and the code→token exchange stay on the server.
- No database. Hevy tokens are stored only in an AES-256-GCM encrypted, `HttpOnly`, `Secure`,
  `SameSite=Lax` cookie. Hevy refresh tokens are single-use and are rotated on every refresh.
- The `/api/hevy` proxy only forwards an allow-list of endpoints and validates workout bodies.
- State-changing endpoints check the request origin; strict security headers and CSP are set in `vercel.json`.
- Secrets are kept in GitHub repository secrets and synced to Vercel by CI.
