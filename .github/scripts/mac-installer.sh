#!/usr/bin/env bash
# The macOS installer is built apart from the release, because GitHub often has
# no free Mac: a job that gets none fails after 15 minutes. Until it is there,
# the release says so. Used by release.yml and mac-installer.yml.
#
#   find            which release to build for, and whether its installer is missing
#   note <tag>      say on the release that the installer follows, if it is missing
#   clear <tag>     take that away again
#   failed <tag> <url>  say that the build itself went wrong, and where
#   give-up <job>   cancel this run if that job gets no machine in time
#   outcome <job>   what became of it: no-mac, stopped or failed
#
# Needs GH_TOKEN and GH_REPO.
set -euo pipefail

START='<!-- mac-installer -->'
END='<!-- /mac-installer -->'
# How often a build may go wrong before the schedule leaves that release alone.
MAX_FAILURES=3
# How long to wait for a Mac. Less than the 15 minutes after which GitHub fails
# the job, and with it the run: continue-on-error does not prevent that.
PATIENCE="${PATIENCE:-780}"
PAUSE="${PAUSE:-30}"

release() { gh api "repos/${GH_REPO}/releases/tags/$1"; }

asset() { echo "PriPerFin-${1#v}-arm64.dmg"; }

attached() { # <release as JSON> <file name>
  jq -e --arg name "$2" 'any(.assets[]; .name == $name and .state == "uploaded")' <<<"$1" >/dev/null
}

job() { # <name>
  gh api "repos/${GH_REPO}/actions/runs/${GITHUB_RUN_ID}/attempts/${GITHUB_RUN_ATTEMPT}/jobs?per_page=100" \
    | jq -c --arg name "$1" '[.jobs[] | select(.name == $name)][0] // {}'
}

failures() { # <release as JSON>
  jq -r '[(.body // "") | scan("<!-- failed: ([0-9]+) -->")[0]][0] // 0' <<<"$1"
}

set_note() { # <release as JSON> <text, or nothing to take it away>
  local before after
  before="$(jq -r '.body // ""' <<<"$1")"
  after="$(jq -r --arg start "${START}" --arg end "${END}" --arg text "$2" '
    (.body // "")
    | sub("\\s*" + $start + "[\\s\\S]*" + $end; "")
    | if $text == "" then . else . + "\n\n" + $start + "\n\n---\n\n" + $text + "\n" + $end end
  ' <<<"$1")"
  [ "${before}" != "${after}" ] || return 0
  gh api -X PATCH "repos/${GH_REPO}/releases/$(jq -r .id <<<"$1")" -f body="${after}" --silent
}

case "${1:-}" in
  find)
    if [ -n "${TAG:-}" ]; then
      tag="${TAG}"
    else
      tag="$(gh api "repos/${GH_REPO}/releases/latest" --jq .tag_name)"
    fi
    if ! [[ "${tag}" =~ ^v[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
      echo "::error::Not a release this can build an installer for: ${tag}"
      exit 1
    fi
    found="$(release "${tag}")"
    missing=true
    if attached "${found}" "$(asset "${tag}")"; then
      missing=false
      set_note "${found}" ""
      echo "::notice::${tag} has its macOS installer."
    elif [ -z "${TAG:-}" ] && [ "$(failures "${found}")" -ge "${MAX_FAILURES}" ]; then
      missing=false
      echo "::notice::The macOS installer of ${tag} went wrong ${MAX_FAILURES} times. Start this workflow by hand to try again."
    fi
    {
      echo "tag=${tag}"
      echo "version=${tag#v}"
      echo "asset=$(asset "${tag}")"
      echo "missing=${missing}"
    } >>"${GITHUB_OUTPUT}"
    ;;

  note)
    found="$(release "$2")"
    attached "${found}" "$(asset "$2")" && exit 0
    set_note "${found}" "> [!NOTE]
> **The macOS installer follows.** GitHub builds it separately, when it has a Mac free, and adds it here by itself. Until then, use the one of an earlier version. The Home Assistant add-on and the Windows installer don't wait for it."
    ;;

  failed)
    found="$(release "$2")"
    set_note "${found}" "> [!WARNING]
> **The macOS installer could not be built.** Until it is, use the one of an earlier version. The Home Assistant add-on and the Windows installer are not affected. What went wrong: $3
<!-- failed: $(($(failures "${found}") + 1)) -->"
    ;;

  clear)
    set_note "$(release "$2")" ""
    ;;

  give-up)
    while :; do
      # A failed look is no reason to stop: there is a next one.
      found="$(job "$2")" || found='{}'
      state="$(jq -r '.status // "unknown"' <<<"${found}")"
      case "${state}" in
        in_progress | completed)
          echo "The Mac job is ${state}. Nothing to give up."
          exit 0
          ;;
      esac
      since="$(jq -r '.created_at // empty' <<<"${found}")"
      if [ -n "${since}" ] && [ $(($(date +%s) - $(date -d "${since}" +%s))) -ge "${PATIENCE}" ]; then
        break
      fi
      sleep "${PAUSE}"
    done
    echo "::notice::GitHub had no free Mac. This run cancels itself, and it is tried again within three hours."
    gh api -X POST "repos/${GH_REPO}/actions/runs/${GITHUB_RUN_ID}/cancel" --silent
    # Until the cancelling arrives here, so that this does not count as done.
    sleep "${PATIENCE}"
    ;;

  outcome)
    job "$2" | jq -r '
      if (.runner_id // 0) == 0 then "no-mac"
      elif .conclusion == "cancelled" then "stopped"
      else "failed" end'
    ;;

  *)
    echo "Usage: $0 find | note <tag> | clear <tag> | failed <tag> <url> | give-up <job> | outcome <job>" >&2
    exit 2
    ;;
esac
