# Flashloan Control Center

A private, server-rendered-by-Node control panel for RPC administration. This first delivery is deliberately read-only: it can authenticate an operator, test RPC endpoints, and save RPC URLs encrypted at rest. It does not submit transactions, manage wallets, or claim scanner/opportunity functionality that is not integrated yet.

## Requirements

- Node.js 22+
- A private host. Do not expose this service directly to the public internet.
- HTTPS reverse proxy and network access controls for remote/mobile access.

## Configure

Create two server-side environment variables. Never commit them:

- `CONTROL_PANEL_PASSWORD`: a unique password with at least 16 characters.
- `CONTROL_PANEL_ENCRYPTION_KEY`: 32 cryptographically random bytes encoded as 64 hex characters.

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

The panel is a configuration foundation, not yet a full trading terminal. Existing scanner modules are not yet wired to this configuration store. Scanner controls, verified opportunity feeds, fork simulation orchestration, durable audit records, and multi-user permissions are future integration work. Do not interpret placeholder states as live market results.
