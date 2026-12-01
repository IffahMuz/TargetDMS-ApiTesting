# TargetDMS API test suite

Playwright + TypeScript tests for the TargetDMS API. The tests call the API over HTTP and judge **correct behavior**: when the API answers wrongly, the test fails, and a test for a known problem is labelled `[known defect]`.

Request chain under test: this suite -> TargetDMS API (.NET) -> Everest API -> IDEAL reverse proxy. The TargetDMS API forwards most calls to Everest with the caller's token. Its own validation errors are 400; failures from Everest or other external services come back as 502.

## Where the code lives

This project is kept in two git repositories. Azure DevOps is where changes are reviewed; GitHub keeps a copy of the same `main`.

| Repository | Address | Git remote name |
|---|---|---|
| Azure DevOps (the team's test repo) | `https://dev.azure.com/ConstellationDealer/Ideal%20Agile/_git/TargetService.TestAutomation` (project `Ideal Agile`, repo `TargetService.TestAutomation`) | `ado` |
| GitHub | `https://github.com/IffahMuz/TargetDMS-ApiTesting` | `origin` |

### Making a change (branch and pull request)

Nobody pushes to `main` directly. Every change goes through a pull request in Azure DevOps:

1. Start a branch from the latest `main` in Azure DevOps. Branch names follow the team convention `feature/<first three letters of your name>/<work item id>/<short_description>`, for example `feature/iff/188124/warrantor_only_checkout`.

   ```
   git fetch ado
   git switch -c feature/iff/188124/warrantor_only_checkout ado/main
   ```

2. Commit on the branch and push the branch to Azure DevOps only:

   ```
   git push -u ado feature/iff/188124/warrantor_only_checkout
   ```

3. Open a pull request into `main` in Azure DevOps, add reviewers, link the work item (the **+** next to "Work items"; writing the number in the description does not link it), and complete it once approved.
4. After it is merged, update your `main` and copy it to GitHub (only when GitHub has nothing that Azure DevOps lacks):

   ```
   git fetch ado
   git switch main
   git merge --ff-only ado/main
   git push origin ado/main:refs/heads/main
   git branch -d feature/iff/188124/warrantor_only_checkout
   ```

Keep one short branch per change. Feature branches are not pushed to GitHub. `main` has no branch policy yet, so nothing technically stops a direct push: the rule depends on everyone following it. Never commit `.env`: it holds the logins and the Azure DevOps token.

The defects created from the dashboard go to the Azure DevOps board of project `TargetDMS` (see "Reading the results"), which is a different project from the code repo above.

## Setup

1. `npm install`
2. Copy `.env.example` to `.env` and fill it in (`.env` is git-ignored, never commit it). It needs the API base URL, the Swagger basic-auth user, the dealer GUID, the dealer id, the DMS location id, a test customer id and the app login.
3. Dealer data (a stocked part, a warrantor, a wholegood unit, ...) lives in `testdata/dealers/<dealerId>.json`. A new dealer needs its own file there.

Nothing dealer-specific is hard-coded. The locations of the company are read from `Dealer/Locations` at run time; set `SECOND_LOCATION_DEALER_ID` to choose which other location the multi-location tests compare with.

## Running the tests

Start the live runner (the app does this for you when you ask it to run):

```
npm run dashboard
```

Open **http://localhost:9000/runner** (Home) and click a module. The module page opens in a new tab, titled `Home › <module>`:

- The module's tests are listed straight away as "waiting". Nothing is sent to the API yet, and no earlier run is shown.
- **Run** starts the module. The page updates as each test finishes: counts, the test being run, and the requests and responses of every test.
- **Stop** stops the run. Tests that never ran are shown as skipped.
- **Reset** clears the page back to the waiting list and the Run button.
- The header shows when the run started, when it ended and how long it took.
- Modules that check orders out ask for confirmation when you click Run.
- While the suite waits for the request limit (see "Rate limits"), the "Running now" box says so and counts down, so a paused run does not look stuck.
- Opening a test that has not run yet shows the requests and responses from the newest saved run that has it, with a note naming that run.
- Once a run has finished, **Generate Report** (right of the tabs) opens a report of that run, which can be downloaded as a PDF.

Every page has a menu (the ☰ button at the top left):

| Item | What it opens |
|---|---|
| Home | The module boxes (`/runner`) |
| Report Analysis | Compares two saved runs of the same module from the last 7 days: counts, pie and bar charts, what improved or got worse in Run 2, and a **Download PDF** button |
| Coverage | Which Swagger endpoints have tests, for the whole suite |
| Modules | Opens any module page |
| Saved runs | Reopens a finished run (listed as `Module - date - time - day`, last 7 days) |
| Dark / Light | Switches the colour theme on every page (remembered in the browser) |

Request and response bodies are shown as coloured, indented JSON with a **Copy** button.

Every failed or known-defect row starts with a **What went wrong** box that explains the reason in plain words (for example "the connection to the test server was cut, that is a network problem and not a fault in the API"). The technical error stays below it.

Plain `npm test` also works while the dashboard is running, and the results stream into it. Do not pass `--reporter`: that bypasses the dashboard.

### Logging in

The suite logs in **once per run**. If the saved token is still valid (more than 10 minutes left), the runner reuses it and makes no login call at all. If the token stops working part way through a long run (a 401 on a call made with the suite's own token), the suite logs in again **once** and repeats the call; it never tries more than once per 5 minutes, and after a failed login it stops trying for the rest of the run. The login tests are the only ones that log in again, and they are skipped unless `SINGLE_LOGIN=false` (the "Login and tokens" module sets it). Never run with a wrong password: it can lock the account.

### Switches (environment variables)

| Variable | Effect |
|---|---|
| `RUN_CHECKOUT=true` | Runs the tests that really check orders out. This finalizes orders, uses stock and leaves payments behind. Off by default. |
| `ALLOW_WRITES=true` / `METHODS=GET,POST` | The generic Swagger-driven tests only send GET unless this is set. |
| `SINGLE_LOGIN=true` | Only global setup calls `Auth/Login`; the tests that log in again are skipped. |
| `SKIP_TOKEN_REVOKE=true` | Skips the revoke test (a revoked token keeps working, which is a known defect). |
| `REUSE_TOKEN=true` | Set by the runner when it passes a valid `API_TOKEN`: global setup makes no login call. |
| `RELOGIN_ON_401=false` | Turns off the single re-login after a 401. |
| `REQUEST_BUDGET` | Calls allowed per 3 minutes (default 80). `0` turns the throttle off. |
| `RUN_HISTORY_DAYS` | How many days of saved runs are offered (default 7). |
| `API_TOKEN` | A ready bearer token to use instead of logging in (it expires quickly). |
| `REQUEST_TIMEOUT_MS` | How long each call may take before it fails as a timeout (default 30000). Raise it on days the test server is slow. |
| `EXCLUDE` | Comma-separated endpoints the generic Swagger-driven tests leave out. |
| `LIST_ONLY=true` | Set by the runner when it only lists a module's tests: the report files and the dashboard reporter are switched off, so listing changes nothing. |
| `DASHBOARD_PORT` | Port of the dashboard (default 9000). |
| `WORK_DIR` | Where the token cache, saved runs and Playwright output go (default: `%TEMP%\targetdms-api-tests`, outside OneDrive). Saved runs are the `runs\run-*.json` files there. |

### Rate limits

The API allows 100 requests per 3 minutes per user and 150 per IP. The suite throttles itself to 80 per 3 minutes (`src/fixtures.ts`), so a long run pauses now and then, usually for a minute or two. If the server still answers 429 "too many requests", the call waits about 3 minutes and is sent once more. The dashboard shows both kinds of pause. Login and a few user endpoints allow only 5 calls per 3 minutes per path, so avoid repeated login runs.

## What is covered

| Module | Files |
|---|---|
| Read-only endpoint checks | `tests/get`, `tests/api.spec.ts` (every GET in the Swagger file) |
| Login and tokens | `tests/flows/auth.flow.spec.ts` |
| Customers | `tests/flows/customer.flow.spec.ts`, `tests/post/customer.post.spec.ts` |
| Work orders and sales orders | `tests/flows/order*.ts`, `work-order.flow.spec.ts` (lines, tags, wholegoods) |
| Inspections | `inspection*.ts` (templates, inspections on work orders, per-location rules, negatives) |
| Locations | `location.flow.spec.ts`, `location-negative.spec.ts` |
| Payment deposits (cash, $10) | `payment-deposit*.spec.ts` (split deposits, negatives, checkout with deposits and overpay) |
| Warranty | `tests/flows/warranty*` |
| Inventory, purchase orders, time clock, receipts, notifications, dealer, user | `tests/flows`, `tests/post` |
| Change events, dealer settings, email | `tests/post/other-endpoints.spec.ts` (ChangeRelay TestEvent; bad input to the dealer configuration save and RegisterEmail; login validation). A valid configuration save and a valid RegisterEmail are left out on purpose. |
| Known server defects | `tests/defects/server-defects.spec.ts` |

The module list of the runner is `scripts/modules.js` (each module names its test files, an optional title filter and any switches it needs). Add new test files there so they appear on the runner page. The runner starts Playwright itself without a shell, so a title filter such as `Deposit|PAY-DEF` is passed on unchanged.

Not covered yet: card payments (they need the card gateway) and `POST /PickList/{dealerGuid}`. The warranty checkouts and the checkouts with deposits only run with `RUN_CHECKOUT=true` (their modules and Everything set it).

## Reading the results

- **Green** passed. **Purple** known server defect (the test asserts the correct behavior and still fails). **Red** unexpected failure. **Amber** skipped (the reason is shown on the row).
- Known defects and failures can be sent to Azure DevOps: the **Create a defect on ADO** button on a row opens a page that shows the bug exactly as it will be created (title `[Automated API Defect] ...`, steps to reproduce, payloads, environment) and only creates it when you click. A **Delete** button removes the work item again (it goes to the Recycle Bin). Set `ADO_ORG_URL`, `ADO_PROJECT`, `ADO_AREA_PATH` and `ADO_PAT` in `.env` (the PAT needs "Work Items (Read & write)"). Optional: `ADO_WORK_ITEM_TYPE` (default `Bug`), `ADO_ITERATION_PATH` and `ADO_ASSIGNED_TO`.
- Reports are written to `reports/` (`api-report.html|json|csv`). `npm run report:detail` builds the detailed report, and `npm run report` opens Playwright's own HTML report of the last run.

### Results that are not defects

Check these before logging a failure as a defect:

- **Timeouts, 502s and `ECONNRESET` / `ENOTFOUND`.** The test server has slow days. A run with many of these (27 November 2026: 7 timeouts and a 502) usually passes cleanly when run again. Rerun the failed tests first.
- **NEG-19 off by one** (`payment-deposit-negative.spec.ts`, "Nothing was recorded by any refused request"). It compares the number of payments on the standing work order before and after the negative cases. The starting read now and then misses a payment that already exists, so it fails with, for example, 84 against 85 although every bad request was refused. Check the order's payment times before treating it as a defect.

### Publishing tests to the Azure DevOps test plan

`scripts/publish-test-cases.js` adds every test as a Test Case in the test plan (`ADO_PLAN_ID`, default 185673), in the suite of its runner module:

```
node scripts/publish-test-cases.js                  preview only: writes testdata/ado-test-case-preview.json, creates nothing
node scripts/publish-test-cases.js --go             creates the cases that do not exist yet
node scripts/publish-test-cases.js --go --limit 3   creates at most 3
```

`testdata/ado-test-case-map.json` records which test is which work item, so running it again only adds new tests. It uses the same `.env` settings as the defect button.

## Writing tests

- A test judges correct behavior. If the API is wrong, add the test to `tests/defects/` with `[known defect]` in the title instead of changing the expectation.
- Orders that have a payment cannot be deleted through the API, so payment tests reuse two standing orders (ids kept in the work folder) instead of creating new ones every run.
- Connection drops (`ECONNRESET`, timeouts) happen against the test environment. Use `transient()` from `src/payment-helpers.ts` only for reads and for requests that must be refused. Never use it for a request that records money.
- What a customer owes is the invoice's `invoiceAmount` **plus** `invoiceTaxes` (before any checkout, `invoiceAmount` leaves tax out). Read it from the order (`amountDue()` in `src/warranty-helpers.ts`) instead of paying the part price. After a "warrantor only" checkout the open invoice's `invoiceAmount` already includes the tax, so take the amount owed before checking out.
- "Warrantor only" checks out just the items under warranty onto their own closed warranty invoice. Everything else, including the job every new work order has, stays on the open original invoice, so the order stays `InProgress` until the customer checks out the rest.
- Some calls have real effects outside the test dealer and must never get a valid request:
  - Notification send endpoints, `SendPayByLinkEmail` and the Transaction endpoints send real email or create real tokens and pay-by-link links. Test them with bad input only.
  - `PurchaseOrder/Receive` changes stock permanently and cannot be undone. Use only the fake item id `999999999`.
  - `User/RegisterEmail` is not tested.
  - Payments are cash only, $10 each. Card payments need the card gateway.
- Shared setup lives in `src/*-helpers.ts`. Keep specs short and put repeated steps in a helper.

## Source repos (read only)

The TargetDMS front end (`TargetDMS.Web`) and backend (`TargetDMS.Backend`) are in Azure DevOps, project `Ideal Agile`. They are read for request bodies and validation rules only. Never copy them into this repo.
