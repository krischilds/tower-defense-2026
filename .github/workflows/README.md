# GitHub Actions workflow

The [Build and package workflow](deploy.yml) tests and builds the game and
produces a downloadable .NET web-host artifact. Pushes to `master` also deploy
that artifact to the Lightsail server through its self-hosted runner.

## When it runs

| Trigger | Behavior |
| --- | --- |
| Push to `master` | Test/build, package the host, then deploy to Lightsail |
| Push to a branch beginning with `release` | Test and build the frontend; package the .NET host |
| Pull request targeting `master` or a branch beginning with `release` | Test and build the frontend; package the .NET host; no deployment |
| Manual run on any branch | Test and build the frontend; package the .NET host; no deployment |

Examples of matching release branches include `release`, `release-1.0`,
`release/1.0`, and `release/1.0/fix`. Other branches do not trigger a push
build. To run manually, open **Actions → Build and package → Run workflow** and
choose a branch. The workflow file must be present on the default branch for
manual runs to be available.

## Jobs

The **build** job runs on Ubuntu, installs dependencies with `npm ci`, runs
`npm test`, and type-checks and builds the frontend with
`npm run build -- --base=./`.

The independent **publish-web-host** job builds the frontend, publishes the
.NET 10 host, and uploads the result as the `dotnet-web-host` workflow artifact.
Because the jobs are independent, this artifact can be uploaded even if tests
fail. The deploy job waits for both jobs to succeed before using it.
See the [project README](../../README.md#net-web-host) for server prerequisites.

## Deploy to Lightsail

On a push to `master`, the **deploy** job runs on the Windows self-hosted runner
installed on the Lightsail server. It downloads `dotnet-web-host`, stops the IIS
application pool if needed, copies the files into the deployment directory, then starts
the pool and checks its state. Deployments are serialized; the workflow waits
up to 60 seconds for the pool to stop and another 60 seconds for it to start,
retrying start requests when IIS temporarily cannot accept control messages.
If it times out, check the WAS and W3SVC services and Windows event logs on the
server. Pull requests, release branches, and manual runs do not deploy.

Configure these Actions variables for the `DEV` environment under **Settings →
Environments → DEV → Environment variables**:

| Variable | Value |
| --- | --- |
| `LIGHTSAIL_DEPLOY_DIR` | Absolute path to the IIS site's existing directory, such as `C:\deploy\tower-defense-v2`; grant the runner account write access. |
| `LIGHTSAIL_APP_POOL_NAME` | The IIS application pool name, such as `TowerDefenseX1`. |

The server must have IIS, its PowerShell management tools, and the .NET 10
ASP.NET Core Hosting Bundle installed, with the site configured for the deployment
directory and application pool. The runner account needs permission to stop and
start that pool. Keep the deployment runner restricted to trusted repository code.

## Test the Lightsail self-hosted runner

The [Test self-hosted runner workflow](test-runner.yml) verifies that a
self-hosted GitHub Actions runner can check out this repository and run the
frontend test suite. It runs only when manually started, so pushes and pull
requests do not automatically execute jobs on the Lightsail server.

### Before running it

- Register the Lightsail runner with this repository (or its organization) and
  confirm it is online in **Settings → Actions → Runners**.
- The workflow targets the standard `self-hosted` runner label. If multiple
  self-hosted runners can access the repository, GitHub may choose any
  available matching runner; add and target a custom label if the job must run
  on a particular machine.
- Keep `test-runner.yml` on the repository's default branch so GitHub offers
  the manual run.

### Start a run

1. Open the repository's **Actions** tab.
2. Select **Test self-hosted runner** from the workflow list.
3. Select **Run workflow**, choose the branch to test, and confirm **Run
   workflow**.
4. Open the new run to follow the job and inspect its logs. A green check means
   all steps passed; a red X identifies a failed step and its log.

### What the workflow does

The `test` job requests an available runner labeled `self-hosted`, checks out
the selected branch, sets up Node.js 22, installs the exact dependencies from
`package-lock.json` with `npm ci`, then runs `npm test` (Vitest). A failure in
any step fails the job and prevents later steps from running. This workflow
tests the frontend; it does not deploy the site or modify Lightsail resources.

## `deploy.yml` line by line

Line numbers refer to [`deploy.yml`](deploy.yml).

| Line | Code | Explanation |
| --- | --- | --- |
| 1 | `name: Build and package` | Names the workflow in GitHub Actions. |
| 3–8 | `on:` | Runs on pushes and pull requests for `master` and release branches, or manually. Pull request branch filters refer to the target branch. |
| 10–11 | `permissions:`, `contents: read` | Grants the workflow token read access to repository contents. |
| 13–16 | `jobs:`, `build:` | Defines the frontend build job on an Ubuntu runner. |
| 17–21 | `actions/checkout@v4`, `actions/setup-node@v4` | Checks out the code, sets up Node.js 22, and enables npm's download cache. |
| 22 | `npm ci` | Installs dependencies from the lockfile. |
| 23 | `npm test` | Runs the test suite. |
| 24 | `npm run build -- --base=./` | Type-checks and builds the frontend with relative asset paths. |
| 26–28 | `publish-web-host:` | Defines a separate Ubuntu job to package the host. |
| 29–33 | `actions/checkout@v4`, `actions/setup-node@v4` | Checks out the code and sets up Node.js 22 with the npm cache. |
| 34–36 | `actions/setup-dotnet@v4` | Sets up the .NET 10 SDK. |
| 37–38 | `npm ci`, `npm run build -- --base=./` | Installs dependencies and builds the frontend for the host. |
| 39 | `dotnet publish ...` | Publishes the .NET host and frontend into `host-publish`. |
| 40–44 | `actions/upload-artifact@v4` | Uploads `host-publish` as `dotnet-web-host`, failing if no files are found. |
| 46–51 | `deploy:` | Runs only on pushes to `master`, after both the test/build and package jobs succeed, in `DEV` on the Windows self-hosted runner. |
| 53–57 | `actions/download-artifact@v4` | Downloads the published host artifact onto the Lightsail runner. |
| 58 onward | Copy, restart, verify | Validates deployment variables and directory, stops the IIS application pool, copies the published files, then starts and checks the pool. |

To inspect a run or download its artifact, open **Actions → Build and package**
and select the run. The workflow does not disable any existing GitHub Pages
site or change repository Pages settings.
