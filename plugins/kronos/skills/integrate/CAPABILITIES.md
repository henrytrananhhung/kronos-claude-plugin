# Capabilities and their classes

Kronos needs a few capabilities around the three business APIs. This page says how to classify each one, what to
recommend, and how to report it. The rule is always the same: **describe what exists, recommend the standard for what
is missing, invent nothing.** Kronos can import an unfinished configuration and shows what is missing at the step where
it belongs.

Building a missing part is the team's work in their own application, after this task: by hand, or with
`/kronos:implement`, which builds Seed, Audit and Cleanup with the team's approval of each change. The contract for it is
in [docs/integration-guide.md](docs/integration-guide.md) and [contract/](contract/README.md).

## Four classes

| Class | Meaning | What to write and recommend |
|---|---|---|
| **Standard** | The application does what the Kronos contract describes, with the defaults | Describe it. Nothing to recommend |
| **Compatible** | The application does it its own way, and the configuration can describe that way with Kronos's existing mapping (`seed`, `managementPaths`, outcome rules, `correlation`) | Describe it. Keep it: never report a working mapping as a defect, and never recommend a rewrite only to reach the standard |
| **Missing** | The application has no such capability yet | Leave it out of the configuration. Recommend the **standard** form from the guide, never a design of your own |
| **Unsupported** | The application has it, but Kronos cannot describe or use it | Leave it out. Report the incompatibility and what the team could offer instead. Never write a workaround |

Where the contract names no preference, every form it describes is Standard: for example both `MAJOR` and `MINOR` money,
and business APIs with or without a login.

## Per capability

| Capability | Standard | Compatible | Missing: recommend | Unsupported |
|---|---|---|---|---|
| Management authentication | `BEARER` or `API_KEY`, with a key check in Seed, Audit and Cleanup (guide, section 3) | `NONE`: allowed, but not a recommendation. Name the risk: only the network protects the three APIs. It never blocks the integration | The team's choice of `NONE`, `BEARER` or `API_KEY` when building Seed, Audit and Cleanup (`/kronos:implement --management-auth`); the guide recommends a key | — |
| Management paths | `/api/seed`, `/api/audit`, `/api/cleanup` | Other plain paths, in `managementPaths` | The default paths | Paths with placeholders |
| Seed | The standard format (guide, section 4) | Its own format with all the information, described in `seed` | The standard format (guide, sections 2 and 4) | Missing information that no mapping can supply: see the table below |
| Audit | The contract format (guide, section 5) | — (the format is fixed) | The contract format | Another format |
| Cleanup | The contract format (guide, section 6) | — (the format is fixed) | The contract format | Another format |
| Login of the business APIs | Login headers that Seed returns for every user, or no login at all (`applicationAuth` `NONE`) | One API without a login on purpose: nothing to configure, `publicAccess` is optional and changes nothing in a benchmark | — | Logins that must be renewed during the test, cookies, client certificates, signed requests |
| `reserve`, `spaces`, `deposit` | — (business APIs are always described by mapping) | JSON over HTTP, every answer mapped to an outcome | The API itself: no trial can start without it | XML or form bodies; a list of spaces in several pages |
| Refusal reasons | — | A distinct status code, or a distinct code in the body, also inside HTTP 200 with `where` | A distinct answer for "space taken" | — |
| Accepted now, finished later | — | `PENDING` with `correlation` | An ID in the answer, or one accepted from the request (`{{operation.uuid}}`) | — |
| Money | `MAJOR` or `MINOR`, as the application writes amounts | — | — | — (floating-point amounts are described as they are; report the risk) |

## When something is missing or different

| Missing or different | Class | Effect | Write into the configuration | What the team can do |
|---|---|---|---|---|
| **Seed, Audit or Cleanup** missing | Missing | No trial can start | Everything else. Leave out `managementAuth`, and `managementPaths` unless the team has chosen paths. The file then misses one required field, which Kronos shows at the import | Build them as described in the guide, sections 2, 4, 5 and 6, or with `/kronos:implement`, choosing the management authentication |
| **Audit or Cleanup in another format** | Unsupported | Kronos cannot read them; their format is fixed | Their paths, if they exist | Change them to the contract |
| **Seed in another format** | Compatible | None, if all information is there | A `seed` mapping | Nothing, or add the missing fields |
| **Seed lacks information**: no login per user although the business APIs need one, no 80 spaces numbered 1 to 80, no booking date or price, no balance | Missing | No trial can start | The mapping of what exists | Add the missing fields |
| **No management key check** | Compatible | Allowed only in an isolated environment | `"managementAuth": {"type": "NONE"}` only when Seed, Audit and Cleanup exist and the code checks no key | Add a key check, or protect the three APIs another way (guide, section 3) |
| **Business API missing**: no reservation, list of spaces or deposit | Missing | No trial can start | The other operations. An operation without method, path and outcomes cannot be written | Build it, or explain why the application has none |
| **No error for "space taken"** that can be told apart from other errors | Missing | Every refusal counts as a technical error | `reserve` without the rule; Kronos reports it as missing | Return a distinct status or code |
| **Accepts first, finishes later, but returns no ID** | Missing | Accepted requests cannot be matched with Audit | The operation without `PENDING` and without `correlation` | Return an ID, or accept one from the request (`{{operation.uuid}}`) |
| **List of spaces in several pages**, or not all 80 in one answer | Unsupported | Not supported yet; Kronos stops before the load | `spaces` as it is, with `board` | Offer one answer with all spaces |
| **Login that must be renewed** during the test, cookies, client certificates, signed requests | Unsupported | Not supported yet | What exists | Offer a login header that stays valid until `credentialsValidUntil` |
| **XML or form bodies** | Unsupported | Not supported yet | Nothing for that operation | Offer a JSON variant of the API |
| **No single charges stored** | Compatible | Allowed; financial checks use what exists | Nothing; Audit reports `evidence.charges` `AGGREGATE` or `UNAVAILABLE` | Nothing, or store charges |
| **No balances that Audit can read** | Missing | Without any evidence about money, the result cannot be a pass | Nothing; Audit reports `evidence.balances` `UNAVAILABLE` | Make balances readable |
| **Amounts in floating point** | Compatible, with a risk | Rounding can break the financial checks | `money` as the API sends it | Store whole cents or decimal numbers |

## How to report

In `kronos-findings.md`, under "Capabilities", one row per capability:

- the capability and its class;
- the evidence: the place in the code where it is, or where it would belong;
- for Missing and Unsupported: its effect on Kronos from the table above, and the section of the guide that describes
  what is needed;
- the recommendation, or "none" for Standard and Compatible.

Set "Complete for an integration trial" to "no" when a Missing or Unsupported capability blocks the trial. Never add an
endpoint, field, status code or error code to the configuration because the application *should* have it.
