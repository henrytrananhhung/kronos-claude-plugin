# Workloads

Three kinds of benchmark exist. Java plans each of them (`Workloads`, `OperationMix`) with the official numbers in
`ParkingBenchmark`, and the portal shows the plan of the same code before the start.

| Category | Presets | What its result says |
|---|---|---|
| Integration trial | `trial` | Whether the setup works. No proof of performance, and not required before other runs |
| Official | `race`, `sustained`, `full` | The official result, with the settings written in it |
| Custom | `custom` | Whatever you want to find out. **Never official**, also when its numbers match an official benchmark |

Three kinds of numbers are kept apart: **requirements** of an official benchmark, **recommended** settings that you may
change, and **limits of the runner**, which protect the computer that sends the load and are no business rule.

## Integration trial

Always 50 users, 20 operations per second for 15 s, mix 70/20/10. For other numbers use `custom`.

## Official race

Everything is required: 1,000 distinct users, 1,000 virtual users, one reservation each, all launched together, 80 spaces,
one execution. Expected: 80 successes and 920 business refusals. The launch spread is recorded and not judged. First
come, first served is never claimed as verified.

## Official sustained load

| Setting | Required | Recommended default |
|---|---|---|
| Operations per second | 1,500 | |
| Measured seconds | 180 | |
| Operations per execution | 270,000 | |
| Test users | 5,000 | |
| Pre-allocated virtual users | At least 1,500 | 1,500 |
| Largest number of virtual users | At least the pre-allocated number | 4,000 |
| Reservations | At least 70% | 70% |
| Space reads and deposits | The rest, together 100% | 20% and 10% |
| Executions | At least 1 | 1 |

**The default numbers of virtual users are not proven yet.** They were chosen in Phase 4.3 and have not run under a full
official load. The only complete run at 1,500 per second (feasibility) used 4,000 from the start.
k6 adds virtual users up to the largest number while it runs. If it is too slow, operations are dropped and the result is
`INVALID`; then set a higher pre-allocated number. Runs before Phase 4.3 keep the 4,000 that they used.

Valid mixes are, for example, 70/15/15, 80/10/10, 90/5/5 and 100/0/0. `full` is the race, followed by these executions.

Executions run one after the other, each with fresh test data. Each has its own result. Nothing is averaged, and the worst
execution decides the overall result. **Do not rank applications that were measured with different settings.**

## Custom

- **Race:** only the number of users. Each has one virtual user and one attempt. Expected: `min(users, 80)` successes and
  refusals for the rest, for example 30 → 30/0, 100 → 80/20, 500 → 80/420.
- **Constant load:** users, rate, seconds, virtual users, mix and executions. There is no smallest share of reservations:
  0/100/0 tests only the space reads. Defaults: 50 users, 20 per second, 15 s, 70/20/10, 1 execution.

## Limits of the local runner

5,000 users, 1,500 operations per second, 600 s, 270,000 operations per execution, 10,000 virtual users, 5 executions.

## How a mix becomes operations

1. The shares are reduced to their smallest group: 70/20/10 is 7 reservations, 2 reads and 1 deposit.
2. Every full group contains exactly these numbers, in an order that the random seed decides.
3. The operations left at the end are divided by the largest remainder. Equal remainders go to reservations first, then
   reads, then deposits. The three numbers always add up to the total: 200 operations with 33/33/34 are 66, 66 and 68.

A mix names every operation of the benchmark, `reserve`, `spaces` and `deposit`, in any order. Portal and worker refuse a
missing or unknown name, a fraction, a text, a share outside 0 to 100 and a total other than 100. The order in the benchmark
decides the plan, not the order in the request.

An operation with 0% is never planned. The same random seed gives the same plan, and plans with 70/20/10 are the same as
before Phase 4.2.

## Operations that are left out

- A check that needs an operation outside the mix is `NOT_APPLICABLE`, never `PASS`, and only while the audit is complete and
  shows no trace of that operation.
- "Operations outside the workload left no trace" fails when the audit has a reservation, charge or deposit that nobody
  asked for. Balances, isolation and cleanup are always checked.
- An operation that was **planned but not sent** is something else: its checks stay, and the delivery rule judges it.

**Warm-up:** every execution first reads the parking spaces to open connections, also when the mix has no reads: once per
user in a race, 1,999 times in an official sustained load. These reads are not measured and not in the counts, and
the report says so when reads are outside the mix.

## Files written before Phase 4.2

They stay as they are. A missing mix means reservations only for a race and 70/20/10 for a constant load, the only
mixes at that time. The report says that the mix was not recorded.

## Command line

```bash
W="docker compose run --rm worker run --config /configs/standard-seed.json"
$W --preset trial
$W --preset race
$W --preset sustained                                          # 1 execution, 70/20/10, 1,500 to 4,000 virtual users
$W --preset sustained --executions 2 --mix 80,10,10 --pre-allocated-vus 3000 --max-vus 5000
$W --preset custom --shape race --users 100
$W --preset custom --shape sustained --users 60 --rate 25 --duration 10 --mix 0,100,0
```

`--mix` is reservations, space reads, deposits. A setting that the preset does not allow ends with exit code 2 before
anything is sent.

The management key comes from `KRONOS_MANAGEMENT_KEY` in `.env`, never from the command. A configuration with
`managementAuth` `NONE` needs no key and never sends one, also when one is set.
