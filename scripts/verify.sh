#!/usr/bin/env sh
# The CI gate, run locally before a push (.husky/pre-push) or by hand
# (`npm run verify`). It mirrors .github/workflows/ci.yml so a red CI email
# is never the first place a failure shows up. Keep the two in step.
#
#   scripts/verify.sh          everything
#   scripts/verify.sh --quick  formatting and the critical audit only
#
# The pre-push hook passes --quick when the push touches only docs, so a
# docs push still catches a NEW critical advisory (which needs no code change
# to appear) without paying for the full run.
set -e
cd "$(git rev-parse --show-toplevel)"

step() { printf '\n▸ %s\n' "$1"; }

audit_critical() {
  step "npm audit, $1 (critical blocks)"
  cd "$2"
  # A network failure must not block a push; only a real critical finding does.
  out=$(npm audit --omit=dev --audit-level=critical --json 2>/dev/null || true)
  n=$(printf '%s' "$out" | node -e '
    let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{
      try{const j=JSON.parse(s);const c=j.metadata&&j.metadata.vulnerabilities;
        process.stdout.write(c?String(c.critical):"?")}catch{process.stdout.write("?")}})')
  if [ "$n" = "?" ]; then
    echo "warning: npm audit could not run (offline?) — not blocking; CI will check."
  elif [ "$n" != "0" ]; then
    npm audit --omit=dev --audit-level=critical || true
    echo "✖ $n critical advisory(ies). Fix with: npm update <package> --ignore-scripts"
    exit 1
  else
    echo "no critical advisories"
  fi
  cd - >/dev/null
}

step "prettier --check"
npx prettier --check . --log-level warn

if [ "$1" != "--quick" ]; then
  step "lint"; npm run lint --silent
  step "typecheck"; npm run typecheck --silent
  step "unit tests"; npm run test:unit --silent
  # The web app imports the app's src/, so a change to either must build it.
  step "web build"; ( cd web && { [ -d node_modules ] || npm ci --ignore-scripts; } && npm run build --silent >/dev/null )
  step "media-worker typecheck"; ( cd media-worker && { [ -d node_modules ] || npm ci --ignore-scripts; } && npm run typecheck --silent )
fi

audit_critical app .
audit_critical web web
printf '\n✔ verify passed\n'
