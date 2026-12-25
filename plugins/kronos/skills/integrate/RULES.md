# Rules of meaning (level 2)

Kronos checks these rules after the schema. Check them by reading only when Kronos cannot check the file: the plugin's result
then says **NOT VERIFIED**. A check by reading is never a validation result. Each rule refers to the field where Kronos
reports it.

**Management**

- [ ] `managementAuth` `API_KEY`: the header is not a technical header (`Host`, `Connection`, `Cookie`, `Forwarded`,
      `Content-*`, `Proxy-*`, `X-Forwarded-*`, `X-Kronos-*` and similar).
- [ ] `managementPaths`: each path is plain: no placeholders, no `.` or `..` parts, only letters, digits, `-`, `.`, `_`, `~`
      and `/`, or percent-encoded characters. Seed, Audit and Cleanup have three different paths, also with the defaults
      `/api/seed`, `/api/audit` and `/api/cleanup`.

**Seed with its own format**

- [ ] `seed.request.body` uses `{{batch.id}}`, `{{seed.offset}}` and `{{seed.count}}`, and only these variables:
      `batch.id`, `batch.runId`, `seed.offset`, `seed.count`, `seed.totalUsers`, `seed.requiredSpaces`,
      `seed.initialBalance`, `seed.initialBalanceMinor`, `seed.credentialsValidUntil`, `money.currency`.
- [ ] With a login (no `applicationAuth`, or `LOGIN_HEADERS`): `seed.response.users.headers` and
      `seed.response.credentialsExpireAt` are mapped.
- [ ] With `applicationAuth` `NONE`: `seed.response.users.headers` is empty or missing.
- [ ] No mapped login header is a technical header.
- [ ] Every `{{user.data.X}}` and `{{space.data.X}}` used by an operation is mapped under `seed.response.users.data` or
      `seed.response.spaces.data`. With the standard format this is checked only when Kronos reads the Seed answer.

**Every operation**

- [ ] Placeholders are written `{{name}}` with a known name: `user.userId`, `user.data.*`, `booking.date`, `operation.uuid`,
      `batch.id`, `batch.runId`, `money.currency`; in `reserve` also `space.spaceId`, `space.number` and `space.data.*`; in
      `deposit` also `deposit.amount`, `deposit.amountMinor` and `deposit.amountText`.
- [ ] A `GET` request has no `body`. Its parameters go into `query`.
- [ ] `headers` set neither `Authorization`, nor the management header, nor a mapped login header, nor a technical header.
      Kronos adds the login headers itself.
- [ ] `correlation` with `"from": "request"`: the request uses `{{operation.uuid}}` in a header or the body.
- [ ] An outcome with `"as": "PENDING"` exists only together with `correlation`.
- [ ] Without a `PENDING` outcome, at least one outcome is `SUCCESS`.
- [ ] Status 429 and every status from 500 can only be `CAPACITY_ERROR`.

**Per operation**

- [ ] `reserve` uses a `space.*` value in path, query or body.
- [ ] `reserve` without `PENDING` has a `REJECTED` rule with `SPACE_TAKEN`. A rule for `ALREADY_HAS_SPACE` is strongly
      recommended: Kronos warns without it, because users reserve repeatedly under load.
- [ ] `deposit` uses a `deposit.*` value.
- [ ] `spaces` has only `SUCCESS` and `CAPACITY_ERROR` outcomes, and a `board`.
