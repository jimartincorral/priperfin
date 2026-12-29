#!/usr/bin/env bash
# The macOS installer is built apart from the release, because GitHub often has
# no free Mac: a job that gets none is given up after 15 minutes. Until it is
# there, the release says so. Used by release.yml and mac-installer.yml.
#
#   find            which release to build for, and whether its installer is missing
#   note <tag>      say on the release that the installer follows, if it is missing
#   clear <tag>     take that away again
#   failed <tag> <url>  say that the build itself went wrong, and where
#   had-a-mac <job> whether that job of this run ever got a machine
#
# Needs GH_TOKEN and GH_REPO.
set -euo pipefail

START='<!-- mac-installer -->'
END='<!-- /mac-installer -->'
# How often a build may go wrong before the schedule leaves that release alone.
MAX_FAILURES=3

release() { gh api "repos/${GH_REPO}/releases/tags/$1"; }

asset() { echo "PriPerFin-${1#v}-arm64.dmg"; }

attached() { # <release as JSON> <file name>
  jq -e --arg name "$2" 'any(.assets[]; .name == $name and .state == "uploaded")' <<<"$1" >/dev/null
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

  had-a-mac)
    runner="$(gh api "repos/${GH_REPO}/actions/runs/${GITHUB_RUN_ID}/attempts/${GITHUB_RUN_ATTEMPT}/jobs?per_page=100" \
      | jq -r --arg name "$2" '[.jobs[] | select(.name == $name)][0].runner_id // 0')"
    [ "${runner}" != 0 ]
    ;;

  *)
    echo "Usage: $0 find | note <tag> | clear <tag> | had-a-mac <job>" >&2
    exit 2
    ;;
esac
