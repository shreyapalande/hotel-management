# Rolling back week 6

For the merge of pull request #5, which adds two migrations: `3bc9b1cb08be` and `c3167cd6cec7`.

**Never downgrade the live database.** The old code works with the new tables, but `alembic upgrade head` fails if the two migration files are missing: `Can't locate revision identified by 'c3167cd6cec7'`. So the rollback goes back to the old code and keeps those two files.

**Don't use Render's Rollback button for this release.** Render runs `alembic upgrade head` in the start command, and a rollback starts the old version without the two migration files. It fails with the error above and the old version never starts. If someone already pressed it, deploy the latest commit of `main` by hand on Render and turn automatic deploys back on, because a rollback turns them off. Then follow the steps below.

Leave Vercel's Instant Rollback alone too: step 1 brings the old pages back together with the old API.

If only the demo is the problem, set `DEMO_ENABLED=false` on Render and stop here.

## 1. Undo the merge, but keep the migrations

`MERGE` is the merge commit of pull request #5 (`git log --merges --oneline -3 origin/main`).

```sh
git fetch origin
git switch -c revert/week-6 origin/main
git revert -m 1 --no-commit MERGE
git checkout MERGE -- backend/alembic/versions
git commit -m "fix: roll back week 6"
git diff --name-status MERGE^1 HEAD
```

If nothing else was merged after pull request #5, the last command must show only the two migration files, each with an `A`. Then:

```sh
git push -u origin revert/week-6
```

Open a pull request, wait for CI, and merge. Render and Vercel then both deploy the old version. In Render's log, `alembic upgrade head` finds nothing to do.

## 2. End the demo sessions

The old code doesn't know that demo users are special: they could create hotels. Once the old version is live, run this in Neon's SQL editor:

```sql
UPDATE refresh_tokens SET revoked_at = now()
WHERE revoked_at IS NULL AND user_id IN (SELECT id FROM users WHERE is_demo);
```

Demo users who are still logged in are out after at most 15 minutes.

## 3. Bring week 6 back later

Undo the undo, on a new branch from `main`. `REVERT` is the commit "fix: roll back week 6", not its merge commit.

```sh
git revert REVERT
```

Then fix the problem on that branch and merge it. Merging `feat/checkin` again does nothing, because Git considers it merged already.
