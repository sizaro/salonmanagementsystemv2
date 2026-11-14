# Salehish Owner Mobile

Cross-platform Expo Router foundation for the future Salehish owner application.

## Sprint 1 boundary

- No mobile authentication is implemented.
- No owner, financial, service, payment, or employee endpoint is called.
- The login form is visibly disabled.
- Owner screens redirect to `/login` unless a future reviewed session provider reports an authenticated owner.
- `EXPO_PUBLIC_*` variables are public build-time values. Never add secrets to them.

## Local setup

```powershell
pnpm install
pnpm start
```

Use `.env.example` as the source for a local `.env`; do not commit `.env`.

## Future work

Before enabling login, remove and replace the backend `GET /api/mobile/auth/test` route, define a secure mobile session strategy, and add backend authorization tests.
