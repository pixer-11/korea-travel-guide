# Daily OG mirror patrol (ASCII only - Windows scheduled task).
# Runs after the 16:19 KST publish: mirrors any NEW hero images to R2 and
# commits the updated table so the next site build serves /og/ URLs for them.
# Registered as scheduled task WA_OgMirror (17:30 daily) on 2026-08-09.
$ErrorActionPreference = 'Continue'
Set-Location 'C:\Users\user\wa-main'

# The checkout used to live in %TEMP%, where Windows Disk Cleanup emptied it on
# 2026-08-13 (67 tracked files and most of node_modules). It has since moved out,
# but the healer stays: it costs nothing when the tree is intact, and the
# stash/pop below would otherwise carry any damage into the commit.
node scripts\heal-worktree.mjs 2>&1 | Out-File -Encoding utf8 "$env:TEMP\og-mirror-last.log"

# Pop ONLY the stash this run created. With a clean tree `git stash` makes
# nothing, and the old unconditional pop then re-applied whatever stash was
# already sitting there - on 2026-09-09 that was a session's abandoned WIP from
# the afternoon, which landed on top of newer commits as three UU conflicts and
# blocked the commit below. (ASCII only in this file.)
# Counting stashes proved quantity, not identity: if another session stashed
# while this run was pulling, an unqualified pop took THEIR entry. Name ours
# with a marker and pop that entry only, wherever it sits in the list.

# 2026-12-20: the pull below stopped on a conflict, its output went to Out-Null,
# and this script carried on: it committed data/city-hero-rejects.json with the
# conflict markers inside and left the shared tree mid-rebase on a detached HEAD,
# where every later pull and push failed. So: log the pull, never work on top of
# an unfinished rebase or a stale base, and parse what is about to be committed.
$log = "$env:TEMP\og-mirror-last.log"
function Test-Rebasing {
  foreach ($d in 'rebase-merge', 'rebase-apply') {
    if (Test-Path -LiteralPath (git rev-parse --git-path $d)) { return $true }
  }
  return $false
}
function Restore-OwnStash {
  $mine = git stash list | Select-String -SimpleMatch $marker | Select-Object -First 1
  if ($mine) {
    $ref = ($mine.Line -split ':')[0]   # "stash@{N}"
    git stash pop --quiet $ref 2>&1 | Out-File -Append -Encoding utf8 $log
  }
}
if (Test-Rebasing) {
  # Not ours to abort: another session may be resolving it right now.
  "ABORT: a rebase is already in progress in this tree" | Out-File -Append -Encoding utf8 $log
  exit 1
}
$marker = "og-mirror-" + [guid]::NewGuid().ToString('N')
git stash push --quiet -m $marker 2>&1 | Out-Null
git pull --rebase origin main 2>&1 | Out-File -Append -Encoding utf8 $log
if (Test-Rebasing) { git rebase --abort 2>&1 | Out-File -Append -Encoding utf8 $log }
git merge-base --is-ancestor origin/main HEAD
$current = ($LASTEXITCODE -eq 0)
Restore-OwnStash
if (-not $current) {
  "ABORT: pull did not bring this tree up to origin/main, nothing written" | Out-File -Append -Encoding utf8 $log
  exit 1
}

node scripts\mirror-og-images.mjs 2>&1 | Out-File -Append -Encoding utf8 "$env:TEMP\og-mirror-last.log"
# Region tiles without a photo: resumable, skips regions already covered.
node scripts\backfill-region-covers.mjs 2>&1 | Out-File -Append -Encoding utf8 "$env:TEMP\og-mirror-last.log"

$diff = git status --porcelain data/og-mirror.json data/region-covers.json data/city-hero-rejects.json
if ($diff) {
  node -e "for (const f of ['og-mirror', 'region-covers', 'city-hero-rejects']) JSON.parse(require('fs').readFileSync('data/' + f + '.json', 'utf8'))" 2>&1 | Out-File -Append -Encoding utf8 $log
  if ($LASTEXITCODE -ne 0) {
    "ABORT: a data file does not parse, refusing to commit" | Out-File -Append -Encoding utf8 $log
    exit 1
  }
  git add data/og-mirror.json data/region-covers.json data/city-hero-rejects.json
  # A patrol adds photo records; it never removes files. If a deletion reached
  # the index anyway (a purge the healer could not undo), unstage and stop --
  # pushing it would drop live data from main.
  $doomed = git diff --cached --name-only --diff-filter=D
  if ($doomed) {
    git reset --quiet
    "ABORT: staged deletions, refusing to commit: $doomed" | Out-File -Append -Encoding utf8 "$env:TEMP\og-mirror-last.log"
    exit 1
  }
  git commit -m "chore: og mirror + region cover catch-up (daily patrol)" -m "Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>"
  # Another session pushing first makes this push bounce. The old script ignored
  # that and exited 0, leaving the day's mirror table committed but local-only --
  # observed 2026-08-13, and invisible because nothing reads the log. Rebase on
  # top of whatever landed and try once more; say so loudly if it still fails.
  git push origin main | Out-File -Append -Encoding utf8 "$env:TEMP\og-mirror-last.log"
  if ($LASTEXITCODE -ne 0) {
    "push rejected - rebasing onto origin/main and retrying" | Out-File -Append -Encoding utf8 "$env:TEMP\og-mirror-last.log"
    # --autostash: the stash is already back, so a plain pull refuses the dirty tree.
    git pull --rebase --autostash origin main 2>&1 | Out-File -Append -Encoding utf8 $log
    if (Test-Rebasing) { git rebase --abort 2>&1 | Out-File -Append -Encoding utf8 $log }
    git push origin main | Out-File -Append -Encoding utf8 "$env:TEMP\og-mirror-last.log"
    if ($LASTEXITCODE -ne 0) {
      "PUSH FAILED TWICE - mirror table is committed locally but not on main" | Out-File -Append -Encoding utf8 "$env:TEMP\og-mirror-last.log"
      exit 1
    }
  }
}
