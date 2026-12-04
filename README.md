# stellarsage-backend

The StellarSage oracle service (Node.js/Express). It runs the HTTP 402 payment flow, pushes paid questions to online workers over Server-Sent Events, reconciles their answers (Claude, with a deterministic exact-match fallback), and settles on [stellarsage-contract](https://github.com/Romansage6/stellarsage-contract): `resolve()` on confident consensus, `refund()` otherwise. It never holds payer or worker keys.

```bash
npm install
cp .env.example .env   # set ORACLE_CONTRACT_ID, PLATFORM_SECRET, PLATFORM_ADDRESS (the contract's admin)
npm test
npm start              # :4000
```

To serve the worker UI from this backend too, build [stellarsage-app](https://github.com/Romansage6/stellarsage-app) and set `APP_DIST=/path/to/stellarsage-app/app/dist`. Without it, this is an API only. Without `ANTHROPIC_API_KEY`, answers are reconciled by normalized exact-match vote.

## API

| Route | |
|---|---|
| `GET /health` | `{ ok, onlineWorkers, contractId }` |
| `POST /oracle` | no headers → 402 challenge; with `X-Payment-Tx` + `X-Question-Id` → 200 `{ outcome: resolved\|refunded, … }` |
| `POST /sponsor/onboard/build`, `/submit` | sponsored account + USDC trustline (workers need 0 XLM) |
| `POST /sponsor/pay` | fee-bumps a signed `submit()`; rejects anything but that exact call |
| `GET /app/events?worker=G…` | SSE: `connected`, `question`, 15s keep-alive |
| `POST /app/answer` | 409 if closed, duplicate, or worker offline |

## Known limits (v1)

- Pending questions and quorum state are in memory: run one instance, and state is lost on restart.
- Worker identity is an unauthenticated address: one actor can run many addresses.
- No rate limiting on `/oracle` or the sponsor routes.

## StellarSage repositories

| Repo | Role |
|---|---|
| [stellarsage-contract](https://github.com/Romansage6/stellarsage-contract) | Soroban escrow contract: custodies USDC, pays workers or refunds |
| [stellarsage-backend](https://github.com/Romansage6/stellarsage-backend) | Oracle service: HTTP 402 flow, worker dispatch, reconciliation, settlement, gas sponsorship |
| [stellarsage-app](https://github.com/Romansage6/stellarsage-app) | Worker web app, headless demo scripts, e2e check |
| [stellarsage](https://github.com/Romansage6/stellarsage) | Original monorepo, frozen as of 2026-12-04. All development happens in the three repos above |

How they connect: the **app** and **demo scripts** call the **backend** over HTTP/SSE; the **backend** is the only caller of the **contract**'s `resolve`/`refund`; payers sign `submit` on the **contract** directly. Testnet contract: `CA2IFVQOVRHYKB3API5YYAA4OYOUY34WFZ4DZ72KTL7XQ2QIQIJR7PBW`.

## License

Apache-2.0
