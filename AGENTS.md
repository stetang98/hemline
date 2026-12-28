# Hemline contributor notes

Start the creator receipt with `npm ci && npm run dev -- --open /creator.html` from the repository root. No environment variables are needed. See [README.md](README.md) for Testnet receipts, independent verification, and contract builds.

- Use Testnet only. Generate disposable identities at runtime. Keep signing keys out of the repository, browser storage, URLs and logs.
- Store all money as integer stroops. Keep the exact time boundary shared across the contract, tests and product copy.
- Keep recorded orders distinct from live RPC reads. Do not replace the reference proof with a different deployment.
- Run `npm run build`, `npm test` and `npm run e2e` after making changes. Run `npm run proof` for local receipt consistency. The seven opt-in browser tests use disposable accounts and free Testnet assets. No mainnet or user signing keys.
