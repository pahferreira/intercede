#!/usr/bin/env bash
set -euo pipefail

if [ "$#" -lt 2 ] || [ "$#" -gt 3 ]; then
  echo "usage: $0 <stack> <run-url> [changes-file]" >&2
  exit 2
fi

stack=$1
run_url=$2
changes_file=${3:-}
label=terraform-drift
marker="<!-- intercede-terraform-drift -->"

issue=$(
  gh issue list --state open --label "$label" --json number,body |
    jq -r --arg marker "$marker" '[.[] | select(.body | startswith($marker))][0].number // empty'
)

if [ -z "$changes_file" ]; then
  if [ -n "$issue" ]; then
    gh issue close "$issue" --comment "The drift plan in $run_url found no changes in \`$stack\`." > /dev/null
    echo "Closed #$issue." >&2
  fi
  exit 0
fi

body=$(mktemp)
trap 'rm -f "$body"' EXIT
{
  echo "$marker"
  echo
  echo "The weekly drift plan found changes in \`$stack\` that Terraform would apply: the infrastructure no longer matches the code."
  echo
  echo "Planned changes:"
  echo
  cat "$changes_file"
  echo
  echo "Latest run: $run_url"
  echo
  echo "Run \`terraform plan\` in \`$stack\` with your own credentials to see the changes, then apply the code or update it to match. The plan output stays out of this issue because it can hold Lambda secrets (ADR-0010). The next drift run that finds no changes closes this issue."
} > "$body"

if [ -n "$issue" ]; then
  gh issue edit "$issue" --body-file "$body" > /dev/null
  gh issue comment "$issue" --body "Still drifting in $run_url." > /dev/null
else
  gh label create "$label" --color D93F0B --description "Infrastructure differs from Terraform" > /dev/null 2>&1 || true
  issue_url=$(gh issue create --title "Terraform drift in $stack" --label "$label" --body-file "$body")
  issue=${issue_url##*/}
fi

echo "$issue"
