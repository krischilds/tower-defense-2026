# GitHub Actions workflow

The [Build and package workflow](deploy.yml) tests and builds the game and
produces a downloadable .NET web-host artifact. It does not deploy the site.

## When it runs

| Trigger | Behavior |
| --- | --- |
| Push to `master` or a branch beginning with `release` | Test and build the frontend; package the .NET host |
| Pull request targeting `master` or a branch beginning with `release` | Test and build the frontend; package the .NET host |
| Manual run on any branch | Test and build the frontend; package the .NET host |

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
fail. It is not deployed automatically. See the [project README](../../README.md#net-web-host)
for local hosting and server prerequisites.

## Test the Lightsail self-hosted runner

The [Test self-hosted runner workflow](test-runner.yml) runs the frontend tests
on a GitHub Actions runner registered on the Lightsail server. It runs only
when manually started; open **Actions → Test self-hosted runner → Run workflow**
and choose a branch. The workflow must be present on the default branch for
manual runs to be available. It uses the runner's `self-hosted` label, sets up
Node.js 22, installs dependencies with `npm ci`, and runs `npm test`.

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

To inspect a run or download its artifact, open **Actions → Build and package**
and select the run. The workflow does not disable any existing GitHub Pages
site or change repository Pages settings.
