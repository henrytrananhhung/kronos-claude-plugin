# Integration guide for participants

Kronos tests parking applications from outside, over HTTP with JSON. It sends the requests of many users at the same
time and then checks whether your application stored exactly what it answered: no space given twice, no charge too many,
no deposit lost. You can use any language, framework and database. Nothing from Kronos is installed in your application,
and Kronos never connects to your database.

The portal has the same guide with examples to copy: **Integration Guide** at the top of every page, or
<http://localhost:8090/my-app/guide>.

**Words:** *required* means that no test can start without it, or that the result cannot be a pass. *Recommended* is the
best choice for most teams. *Conditional* is required only in the named case.

## 1. What your application needs

| API | Who makes it | Format | Purpose |
|---|---|---|---|
| **Seed**, `POST /api/seed` | You add it | Standard (recommended), or your own format that you map | Creates test users and 80 free spaces, and returns them |
| **Audit**, `POST /api/audit` | You add it | Standard, **required** | Reports what is stored |
| **Cleanup**, `POST /api/cleanup` | You add it | Standard, **required** | Removes the test data |
| **Reserve a space** | You have it | Your own | Reserves one space for one user and charges the price |
| **View the spaces** | You have it | Your own | Lists all spaces in one response and shows which are reserved |
| **Deposit money** | You have it | Your own | Adds money to the account of one user |

**Your team writes Seed, Audit and Cleanup.** Kronos does not create them, also not when you choose the standard format.
Your business APIs, your database and your field names stay as they are.

You also need an isolated test environment that Kronos can reach: no real customers, no real money, and nobody else uses
it during a test. Which address that is depends on the Kronos you use.

### Local and shared Kronos

A **local** Kronos runs in Docker on your own computer and has no login. A **shared** Kronos runs on Google Cloud for several
teams, behind a Google sign-in. Contract, configuration and benchmarks are the same. This differs:

| | Local Kronos | Shared Kronos |
|---|---|---|
| **Address of your application** | Any address that the Kronos container reaches. An application on the same computer has the host name `host.docker.internal`, not `localhost` | Only a public `https://` address on port 443. `host.docker.internal`, `localhost`, private addresses, `http://` and other ports are refused |
| **Approval of the address** | Not needed | An administrator approves it once for the owner of the application, **before the first run, also before a trial** |
| **Official benchmarks** | Need no monitoring | Need ready **infrastructure monitoring**, or they do not start. Under My App, "More", "Infrastructure monitoring …", say where your application runs, name its Google Cloud resources and give Kronos read access; an administrator approves the project. For an application outside Google Cloud, an administrator confirms that instead. Trials and custom benchmarks need none |
| **Application ID** | Yours | Belongs to the person who saved it first. When it belongs to somebody else, the portal refuses to save: choose another ID |
| **Check by the Claude Code plugin** | The plugin asks the portal by itself | The plugin cannot sign in. Import the file under My App instead: the portal runs the same check |

### What happens in a test

1. Kronos checks the configuration and the address.
2. **Seed** creates the users and spaces. Kronos reads the spaces once; all must be free.
3. Kronos prepares every request, and reads the spaces several more times to open connections.
4. **The test users send their requests. Only this step is measured.** A workload such as "70% reservations, 20% reads,
   10% deposits", or "only deposits", describes only this step.
5. **Audit** reports the stored facts, and Kronos compares them with the answers.
6. The report is shown. **The test data of the last execution stays** in your application for investigation.
7. **Cleanup** removes it when you ask: "Clean up" in the report, under Reports or under My App. Between the executions
   of one benchmark, and after a cancelled or failed one, Kronos calls Cleanup by itself. The cleanup never changes the
   verdict.

Editing, saving and previews never call your application. Only "Start the trial" and "Start benchmark" do.

| File | Use |
|---|---|
| [`contract/openapi/management-api.yaml`](../contract/openapi/management-api.yaml) | Exact definition of Seed, Audit and Cleanup |
| [`contract/schemas/`](../contract/schemas) | JSON Schemas, to check your messages and your configuration automatically |
| [`contract/examples/`](../contract/examples) | Responses and complete configurations. [`contract/README.md`](../contract/README.md) says which are shortened |

The portal offers the same files as a ZIP, under "Technical references" of its guide.

## 2. Rules for Seed, Audit and Cleanup

**Address:** base URL + path. With the base URL `https://parking.example.com/bench`, Seed is
`https://parking.example.com/bench/api/seed`. Kronos uses the base URL exactly as written, for every request, and follows
no redirect, so give the address that answers directly: `https://` instead of an `http://` address that redirects. With
`https://`, the certificate must come from a public certificate authority and name the host; Kronos accepts no
self-signed or development certificate, so for an application on the same computer use its `http://` port. The method
is always `POST`, also for Audit. Other paths are possible; name only those that differ. A path starts with `/`, has no
host, query or placeholder, and the three are different:

```json
"managementPaths": { "seed": "/internal/benchmark/prepare", "cleanup": "/internal/benchmark/reset" }
```

**Headers that Kronos sends**

| Header | When |
|---|---|
| `X-Kronos-Contract-Version: 1` | Always |
| `Content-Type: application/json` | Always |
| `Accept: application/json` | Always |
| `Authorization: Bearer <management key>`, or a header that you name, such as `X-Benchmark-Key: <management key>` | Only with management authentication. With `NONE`, there is no header with a key |

**Your response**

| You answer | Kronos |
|---|---|
| **200** with a JSON body | Reads it. **Only 200 means success**, not 201 or 204 |
| 401 or 403 | Stops, and says that the key was refused or that a login is missing |
| Another status from 300 to 499 | Stops and shows your error text. It does not try again and follows no redirect |
| 429, or 500 and higher | Tries again: three attempts, with one and two seconds between them |
| Nothing within 60 seconds, or no connection | Tries again in the same way |

- Errors look like `{"code": "SPACES_NOT_FREE", "message": "..."}`.
- **Everything belongs to a batch.** `batchId` names the test data of one test. Store it with everything that Seed
  creates. Audit and Cleanup use the same one.
- **The same call can arrive twice.** Repeating it must not create or change anything more.
- Ignore fields that you do not know. Never write the key or the logins of users into your logs.

## 3. Authentication: two separate settings

| | Management authentication | Login of the test users |
|---|---|---|
| Protects | Seed, Audit, Cleanup | Reserve a space, View the spaces, Deposit money |
| Who logs in | Kronos, with one key for all three | Each test user, with an own login |
| Comes from | Your team makes up a long, random text and enters it once in Kronos | Your Seed API returns it with each user |
| Configuration | `managementAuth`: `BEARER`, `API_KEY` with a header name, or `NONE` | `applicationAuth`: `LOGIN_HEADERS` (the meaning when it is missing), or `NONE` |
| In the portal | Step "Connection" | Step "Test data" |

Both are independent: you can use one, both or none of them. One of these three lines belongs to your configuration:

```json
"managementAuth": { "type": "BEARER" }
"managementAuth": { "type": "API_KEY", "header": "X-Benchmark-Key" }
"managementAuth": { "type": "NONE" }
```

- **With a key:** compare it in every call, and answer 401 when it is missing or wrong. The key is never part of the
  configuration. Kronos stores it apart, never shows it, and uses it only for the base URL it was entered for.
- **`NONE`** is allowed, but it is not a recommendation. Kronos then needs no key and sends none, also not an old one.
  All other headers and all three APIs stay required. Something else has to protect them: an isolated environment, a
  private network, or a gateway. Never leave them open on a public address.
- **No login does not mean no user.** With `applicationAuth` `NONE`, Seed still returns a different `userId` for each
  user. If an API has to know who reserves, put `{{user.userId}}` or `{{user.data.*}}` into a header or the body of that
  request. Example: [`no-login.json`](../contract/examples/no-login.json). Without both:
  [`no-authentication.json`](../contract/examples/no-authentication.json).

## 4. Seed: create test users and spaces

Kronos calls Seed at the start of every trial and of every execution of a benchmark:

```http
POST /api/seed
Authorization: Bearer <management key>
X-Kronos-Contract-Version: 1
Content-Type: application/json
Accept: application/json

{
  "runId": "20261216-101500-a1b2c3",
  "batchId": "20261216-101500-a1b2c3-trial",
  "offset": 0,
  "count": 50,
  "totalUsers": 50,
  "initialBalance": 100,
  "currency": "USD",
  "requiredSpaces": 80,
  "credentialsValidUntil": "2026-12-16T11:15:00Z"
}
```

| Field | Meaning |
|---|---|
| `batchId` | Store it with everything you create |
| `offset`, `count` | How many users Kronos already has, and how many to return now: exactly this number, at most 250 |
| `totalUsers`, `runId`, `currency` | Information. Do not create all users in one call |
| `initialBalance` | Money of each new user, in the money format of your configuration |
| `requiredSpaces` | Always 80 |
| `credentialsValidUntil` | The logins must work at least until this time. Ignore it when you need no login |

**Response, shortened to one user and one space.** A real one has every user of the page and all 80 spaces:
[`complete-standard.json`](../contract/examples/seed-responses/complete-standard.json) is a complete, valid response to the
request above.

```json
{
  "batchId": "20261216-101500-a1b2c3-trial",
  "credentialsExpireAt": "2026-12-16T12:00:00Z",
  "booking": { "open": true, "date": "2026-12-17", "price": 10 },
  "spaces": [{ "spaceId": 12, "number": 12 }],
  "users": [
    {
      "userId": "1001",
      "headers": { "Authorization": "Bearer example-token-1001" },
      "data": { "vehicleId": 2001, "initialBalance": 100 }
    }
  ]
}
```

| Field | Needed | Meaning |
|---|---|---|
| `booking.open` | Required | Must be `true`, at any time of day |
| `booking.date` | Required | The day for which the users reserve. You choose it |
| `booking.price` | Required | Official benchmarks need **USD 10**. A trial and a custom benchmark accept any price and currency |
| `spaces` | Required | All 80, the same list in every call, all free on that day |
| `spaces[].spaceId` | Required | Your own ID, any text or whole number |
| `spaces[].number` | Required | 1 to 80, each exactly once. It may differ from your ID |
| `spaces[].data` (object) | Optional | Further fields that your reservation API needs |
| `users[].userId` | Required | Your own ID, different for each user |
| `users[].headers` | With a login | The complete login headers of this user, different for each user. Kronos sends them unchanged. Bearer, Basic, API keys, session headers and several headers together all work |
| `credentialsExpireAt` | With a login | Not earlier than `credentialsValidUntil` |
| `users[].data` | Required | What your business APIs need to know about the user, such as `vehicleId`. Add any field |
| `users[].data.initialBalance` | Required | The money that is really in the account. At least the price of one reservation |

**Your business APIs need no login?** Leave out `headers` and `credentialsExpireAt`. Shortened:
[`no-login.json`](../contract/examples/seed-responses/no-login.json), complete:
[`complete-no-login.json`](../contract/examples/seed-responses/complete-no-login.json).

### More users than fit in one call

Kronos asks for at most 250 users per call. For the race with 1,000 users, it calls Seed four times with the same
`batchId` and the offsets 0, 250, 500 and 750.

- Create only the users of the page. Create the 80 spaces once, and return the same list, date and price in every call.
- If the same page is asked for again, return the same users and create nothing new. Fresh logins are allowed.
- Never delete data of another batch. Answer 409 `SPACES_NOT_FREE` when other reservations are in the way.

### Your Seed API already has another format

Keep it and describe it. All information of the standard format is still needed: Kronos can rename a field, but it cannot
invent a missing one. This example maps a response with `accounts` and `slots`
([shortened](../contract/examples/seed-responses/custom.json),
[complete](../contract/examples/seed-responses/complete-custom.json)). It is **configuration, not an HTTP message**; the
setup pages write it for you:

```json
"seed": {
  "request": { "body": { "batch": "{{batch.id}}", "page": { "from": "{{seed.offset}}", "size": "{{seed.count}}" } } },
  "response": {
    "credentialsExpireAt": "/loginValidUntil",
    "booking": { "open": "/window/isOpen", "date": "/window/day", "price": "/window/fee" },
    "spaces": { "items": "/slots", "spaceId": "/ref", "number": "/label" },
    "users": {
      "items": "/accounts",
      "userId": "/id",
      "headers": { "Authorization": { "path": "/accessToken", "prefix": "Bearer " } },
      "data": { "vehicleId": "/car_id", "initialBalance": "/balance" }
    }
  }
}
```

Say once whether your amounts are dollars (`10`, `"unit": "MAJOR"`) or whole cents (`1000`, `"unit": "MINOR"`). Kronos never
guesses it.

## 5. Audit: report what is stored

After the load, Kronos asks for the section `status` once per second until `settled` is `true`, for at most 120 seconds.
Then it reads `reservations`, `charges`, `accounts` and `operations`, page by page. It leaves out `charges` when you
report that you do not store single charges. After Cleanup, it asks for `status` once more; all totals must be 0.

```json
{ "runId": "20261216-101500-a1b2c3", "batchId": "20261216-101500-a1b2c3-trial", "section": "status", "cursor": null, "limit": 1000 }
```

**`status`**

```json
{
  "batchId": "20261216-101500-a1b2c3-trial",
  "section": "status",
  "settled": true,
  "outstanding": 0,
  "snapshotAt": "2026-12-16T10:17:02Z",
  "serverTime": "2026-12-16T10:17:02Z",
  "source": "postgresql",
  "targetDate": "2026-12-17",
  "priceMinor": 1000,
  "currency": "USD",
  "totals": { "reservations": 1, "charges": 1, "accounts": 1, "operations": 0 },
  "otherReservationsOnTargetDate": 0,
  "evidence": { "charges": "TRANSACTIONS", "balances": "AVAILABLE" }
}
```

Optional: `source`, where the facts come from.

**The lists.** Each response has `batchId`, `section`, `items` and `nextCursor` (text or null). The first request has
`"cursor": null`. After that, Kronos sends your `nextCursor`, until it is `null`. Never return the same cursor twice.

| Section | One record for each | Example of an entry in `items` |
|---|---|---|
| `reservations` | Stored reservation | `{"reservationId": "R-501", "userId": "1001", "vehicleRef": 2001, "spaceId": 12, "date": "2026-12-17"}`. Optional: `correlationId` (text or null), the ID of its request |
| `charges` | Stored charge | `{"chargeId": "C-900", "userId": "1001", "reservationId": "R-501", "amountMinor": 1000}`. `reservationId` (text, whole number or null) is `null` when the charge belongs to none |
| `accounts` | User of the batch, also without a reservation | `{"userId": "1001", "vehicleRef": 2001, "openingMinor": 10000, "depositCount": 1, "depositMinor": 2500, "chargedMinor": 1000, "closingMinor": 11500}`. Optional when `evidence.balances` is `UNAVAILABLE`: `openingMinor`, `depositCount`, `depositMinor`, `chargedMinor`, `closingMinor` |
| `operations` | Accepted request of an asynchronous application. Otherwise an empty list | `{"correlationId": "Q-7001", "type": "RESERVE", "userId": "1001", "spaceId": 12, "outcome": "SUCCESS", "reservationId": "R-501", "completedAt": "2026-12-16T10:16:40Z"}` |

**The fields of `operations`**, only for asynchronous applications. Kronos refuses any other `type` or `outcome`:

| Field | Type | Needed | Meaning |
|---|---|---|---|
| `correlationId` | text | Required | The ID that `correlation` names (section 7). Always text, also when your ID is a number |
| `type` | text | Required | `RESERVE` or `DEPOSIT` |
| `userId` | text or whole number | Required | The user who sent the request |
| `outcome` | text | Required | `SUCCESS`, `REJECTED` (a correct business "no") or `FAILED` (a technical error) |
| `completedAt` | time (ISO 8601) | Required | When the result was stored, not when the request arrived |
| `reason` | text or null | Optional | For `REJECTED`: one of the reasons of section 7, such as `SPACE_TAKEN`. Anything else, or nothing, counts as `OTHER`: a refusal that should not occur and that fails a check |
| `spaceId` | text or whole number | Optional | The space of a reservation. Leave it out when there is none, as for a deposit: `null` is refused |
| `amountMinor` | whole number | Optional | The amount of a deposit. Leave it out when there is none, as for a reservation: `null` is refused |
| `reservationId` | text, whole number or null | Optional | The stored reservation |

Complete messages: [`contract/examples/management-answers/`](../contract/examples/management-answers).

- **Report facts, not a verdict.** Read them from your database, never from a cache. If a space has two reservations, list
  both. Read the closing balance; do not calculate it.
- **Amounts are always whole cents**, whatever your Seed format is: 1000 means USD 10.00.
- **`null` only where this section allows it.** Kronos refuses it in every other field, so leave out an optional field that has
  no value.
- `settled: true` is a promise: no work of this batch is waiting or running, so the facts no longer change.
- **You do not store something?** Say so in `evidence` (`charges`: `TRANSACTIONS`, `AGGREGATE` or `UNAVAILABLE`; `balances`:
  `AVAILABLE` or `UNAVAILABLE`). Never invent records. Without any evidence about money, the result cannot be a pass.
- **Unknown or cleaned batch:** no error. Answer `settled: true`, totals of 0, and `null` for `targetDate`, `priceMinor`
  and `currency`.
- **Asynchronous applications** report the final outcome of every request that they accepted, with the ID that connects it
  to the request, and `settled: false` until the last one is decided. Each ID belongs to one request and appears once.
  The report shows the time until `completedAt` apart from the time until your first answer. These rules are tested from start
  to end with two reference applications
  ([`mock-async.json`](../contract/examples/mock-async.json), [`mock-hybrid.json`](../contract/examples/mock-hybrid.json)),
  but not yet with the application of a team. Start with a trial.

## 6. Cleanup: remove the batch

Request: `{"runId": "…", "batchId": "20261216-101500-a1b2c3-trial"}`. Response:

```json
{
  "batchId": "20261216-101500-a1b2c3-trial",
  "status": "CLEAN",
  "remaining": { "users": 0, "reservations": 0, "pendingOperations": 0 }
}
```

Optional: `deleted` (object of whole numbers), what you removed. Only information.

- **Remove only this batch:** data, cache entries, queued messages and retries. Never reset the whole database.
- After `CLEAN`, nothing of this batch may change anything again. A late message must do nothing.
- Still working? Answer `IN_PROGRESS`. Kronos asks again, for up to 40 seconds.
- An unknown batch is also `CLEAN`. Cleanup can be repeated.
- Kronos remembers each batch until a cleanup is confirmed. A new benchmark of the same application, or of any
  application at the same Base URL, first asks "Clean up and start new benchmark" or "Cancel". It starts only when every
  confirmed batch is clean, and removes nothing else.
- If Cleanup fails, the error is shown and the new benchmark does not start. Kronos retries leftovers of a crash by
  itself, but never kept data. If it keeps failing, check the path and the key, then find the data of that batch in your
  own application, database and cache and remove only that. Then click "Try again": Kronos closes the batch only when
  Cleanup answers `CLEAN` and Audit shows nothing left.

## 7. Describe your business APIs

For each API you describe two things: what a request looks like, and what the responses mean. In the portal you paste a
request that works today and connect its fields. Values come from your Seed response (vehicle ID, space ID, login), from
Kronos (deposit amount, unique request ID) or are always the same. With the Seed response above, this configuration:

```json
"reserve": {
  "method": "POST",
  "path": "/api/reservations",
  "body": { "vehicleId": "{{user.data.vehicleId}}", "spaceId": "{{space.spaceId}}" },
  "correlation": { "from": "response.body", "path": "/reservationId" },
  "outcomes": [
    { "as": "SUCCESS", "status": [201] },
    { "as": "REJECTED", "reason": "SPACE_TAKEN", "status": [409], "where": { "/code": "SPACE_ALREADY_RESERVED" } },
    { "as": "CAPACITY_ERROR", "status": [429, 503] }
  ]
}
```

becomes this HTTP request of user 1001:

```http
POST /api/reservations
Authorization: Bearer example-token-1001
Content-Type: application/json

{ "vehicleId": 2001, "spaceId": 12 }
```

Complete configurations: [`standard-seed.json`](../contract/examples/standard-seed.json), and
[`custom-api.json`](../contract/examples/custom-api.json) with other paths, names, types and refusals inside HTTP 200.

**Values**

| Name | Meaning |
|---|---|
| `user.userId`, `user.data.*` | The user that sends the request |
| `space.spaceId`, `space.number`, `space.data.*` | The space to reserve. Only for `reserve` |
| `deposit.amount`, `deposit.amountMinor`, `deposit.amountText` | 25, 2500 or "25.00". Only for `deposit` |
| `booking.date` | Booking date from your Seed response |
| `operation.uuid` | A new ID for every request, for example for an idempotency key |
| `batch.id`, `batch.runId`, `money.currency` | Run information |
| `seed.offset`, `seed.count`, `seed.totalUsers`, `seed.requiredSpaces`, `seed.initialBalance`, `seed.initialBalanceMinor`, `seed.credentialsValidUntil` | Only in `seed.request.body` |

- A field that contains only a placeholder keeps its type: `"{{space.spaceId}}"` becomes the number `12`. Inside longer text
  it becomes text. Values in `path` and `query` are encoded for you.
- Kronos adds the login headers of the user itself. Placeholders cannot set them.

**Meaning of the responses**

| Class | Needed | Use it for |
|---|---|---|
| `SUCCESS` | Required | Done and stored |
| `REJECTED` + `reason` | For each reason your API has | A correct business "no": `SPACE_TAKEN`, `ALREADY_HAS_SPACE`, `INSUFFICIENT_BALANCE`, `BOOKING_CLOSED`, `OTHER` |
| `CAPACITY_ERROR` | Recommended | Overloaded. 429 and 5xx can only be this class |
| `PENDING` | Only for asynchronous applications | Accepted, not finished. Needs `correlation`, an ID that Audit reports later |

- The first matching rule decides. **A response without a rule is a technical error**, so describe "space taken".
- If your API answers 200 also for a refusal, add fields of the body to the rule with `where`.
- `correlation` is recommended: point it at the reservation ID, and Kronos connects each answer with one stored record.
- **View the spaces** also needs `board`: where the list is, which field is the space ID, and how a reserved space looks. One
  response has to list all 80 spaces with the IDs from Seed.

**Requests without a valid login.** A benchmark does not test them. The load sends the login that Seed
returned, and nothing has to be described for requests without one. Your APIs should still refuse them with 401 or 403,
for your own security.

`"publicAccess": true` on an API that works without a login on purpose is optional. It is kept in the configuration
and changes nothing in a benchmark.

## 8. Test it

1. **Integration trial** (recommended, not required): 50 users, 20 requests per second for 15 seconds, 300 requests. It shows
   whether the setup fits your application, and says nothing about performance. A case that did not occur is not an error.
2. **Benchmarks:** official race, official sustained load, full, or custom. Requirements and recommended settings are in
   [workloads](workloads.md).
3. **Report:** `PASS`, `FAIL` (a broken rule is proven), `INCOMPLETE` (evidence is missing) or `INVALID`, shown as "Needs review"
   (the evidence of the load is missing or unreliable, so a person looks at the cause before the numbers are used; not a
   failure of your application). When Kronos sent less than planned and knows why, the report shows the shortfall and says
   that the target was not reached, but the verdict stays. A refusal such as "space taken" is correct behaviour, not an error. The verdict judges
   what your application stored. Errors, missing answers and answer times are shown beside it, "reported, not judged",
   until limits for them are approved. First come, first served is not verified by Kronos: the order is decided inside
   your application, for example by a lock or a queue, and needs a separate review of its design.

The guide in the portal lists the messages of Kronos with their likely cause under "Troubleshooting".

### Checklist before the first trial

- [ ] The same Seed page returns the same users twice
- [ ] Every user has a different vehicle, and a different login unless your business APIs need none
- [ ] With management authentication: a wrong key gets 401. Without it: something else protects the three APIs
- [ ] The totals of Audit equal the number of records in its lists
- [ ] Cleanup can be repeated, and Audit then shows only zeros
- [ ] Other data in the environment is untouched

## Not supported yet

Signed requests, logins that must be renewed during a test, cookies, client certificates, XML or form bodies, lists of
spaces with several pages, and services that only accept Google Cloud identities.
