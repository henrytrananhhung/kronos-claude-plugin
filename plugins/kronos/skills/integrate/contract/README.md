# Kronos contract

What a parking application needs so that Kronos can test it. Everything is HTTP with JSON. All examples use invented
data.

| Path | Content | Kind |
|---|---|---|
| `openapi/management-api.yaml` | Exact definition of Seed, Audit and Cleanup | HTTP messages |
| `schemas/management-api.schema.json` | JSON Schema of the same messages, to check yours automatically | HTTP messages |
| `schemas/participant-configuration.schema.json` | JSON Schema of a Kronos configuration file | Configuration |
| `examples/seed-responses/` | Responses of Seed | HTTP messages |
| `examples/management-answers/` | Responses of Audit and Cleanup | HTTP messages |
| `examples/*.json` | Complete configuration files to import or to start from | Configuration |

**HTTP messages** travel between Kronos and your application. **A configuration** describes your application. It stays in
Kronos and is never sent to you.

## Shortened and complete Seed responses

| Format | Shortened, for reading | Complete and valid: 50 users, 80 spaces |
|---|---|---|
| Standard, business APIs with a login | `standard.json` | `complete-standard.json` |
| Standard, business APIs without a login | `no-login.json` | `complete-no-login.json` |
| Own format of `examples/custom-seed.json` | `custom.json` | `complete-custom.json` |

The shortened files have one user and one space. A real response has every user of the page and all 80 spaces, so a
shortened file would be refused.

## Configurations

| File | Shows |
|---|---|
| `standard-seed.json` | Standard Seed format, management key as bearer token. **Start with this one** |
| `custom-seed.json` | Own Seed format, management key in an own header |
| `custom-api.json` | Own Seed format, other paths and names, refusals inside HTTP 200 |
| `no-login.json` | Business APIs without a login, with a management key |
| `no-authentication.json` | Neither a login nor a management key |
| `asynchronous.json` | Requests that are accepted first and decided later, with other paths, names and whole amounts of money |
| `mock-async.json` | The same idea for the reference application `mock-async`, tested from start to end |
| `mock-hybrid.json` | A mixture: some answers are final, others are accepted first. For `mock-hybrid`, tested from start to end |

Keys and logins are never part of a configuration.
