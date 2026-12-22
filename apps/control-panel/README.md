# Flashloan Control Center

A private, server-rendered-by-Node control panel for RPC administration. This first delivery is deliberately read-only: it can authenticate an operator, test RPC endpoints, and save RPC URLs encrypted at rest. It does not submit transactions, manage wallets, or claim scanner/opportunity functionality that is not integrated yet.

## Requirements

- Node.js 22+
- A private host. Do not expose this service directly to the public internet.
- HTTPS reverse proxy and network access controls for remote/mobile access.

## Configure

Create two server-side environment variables. Never commit them:

- `CONTROL_PANEL_PASSWORD`: a unique password with at least 16 characters.
- `CONTROL_PANEL_ENCRYPTION_KEY`: 32 cryptographically random bytes encoded as 64 hex characters.\n- `SCANNER_CONTROL_TOKEN`: shared service token with at least 32 characters; configure the same value in the scanner runtime. It authorizes the scanner to read only the saved provider selection, never RPC URLs or secrets.

Generate the encryption key on the host without printing it into logs:

```sh
node -e "process.stdout.write(require('node:crypto').randomBytes(32).toString('hex'))"
```

Keep a secure backup of the encryption key. If it is lost, saved RPC values cannot be decrypted. The application stores encrypted settings at `data/control-panel.enc.json`; this path is git-ignored and created with owner-only file permissions.

## Run locally

```sh
CONTROL_PANEL_PASSWORD='use-a-long-unique-password' CONTROL_PANEL_ENCRYPTION_KEY='64-hex-character-key' npm run control-panel
```

Open `http://127.0.0.1:4173` on the same machine. The default bind address is loopback only. To access from another device, deploy behind a correctly configured HTTPS reverse proxy and set `CONTROL_PANEL_HOST=127.0.0.1` behind that proxy. Do not set the host to `0.0.0.0` on an untrusted network.

## Security boundary

The RPC probe rejects loopback, private, link-local, and selected reserved address ranges after DNS lookup. This is defense-in-depth, not a substitute for outbound network policy or a hardened deployment gateway.

- RPC URLs are sent only to this server and encrypted with AES-256-GCM before disk storage.
- RPC URL values are never returned by the API after save.
- Login uses an HttpOnly, SameSite=Strict session cookie, with an eight-hour in-memory session.
- The server validates the chain ID before saving an endpoint.
- No private keys, seed phrases, wallet signing, or transaction submission are supported.
- Add TLS, rate limiting, persistent session storage, audit logging, CSRF review, and a stronger identity/access layer before any internet-facing deployment.

## Current limitations

The provider-selection preference is wired to the scanner through `GET /internal/providers/selection`, protected by the shared bearer token. Set `FLASHLOAN_CONTROL_PLANE_URL` in the scanner runtime (for example `http://127.0.0.1:4173` for a same-host setup); non-loopback endpoints must use HTTPS. The RPC URL store is still not wired into the scanner. Provider selection filters configured protocol candidates only; it does not supply deployment addresses, live fees, liquidity, or fork qualification. Verified opportunity feeds, complete per-provider live readers, fork simulation orchestration, durable audit records, and multi-user permissions remain future integration work. Do not interpret placeholder states as live market results.
