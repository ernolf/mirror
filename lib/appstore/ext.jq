# SPDX-FileCopyrightText: 2026 [ernolf] Raphael Gradenwitz <raphael.gradenwitz@googlemail.com>
# SPDX-License-Identifier: MIT
#
# Builds appstore/ext/v1/apps/<id>.json, one object per app, from a stream of:
#   an object        the file of an app as the run before wrote it
#   ["a", id, rank, appapi, app]        the metadata of an app, without releases
#   ["r", id, rank, major, release]     a release, major null for apps.json and
#                                       appapi_apps.json, which are no platform
# rank orders the sources: 0 apps.json, 1 appapi_apps.json, 2 and up the
# platform lists, newest major first.
#
# $now is the time of the run, $present the majors whose list the tree holds.
# Prints for each app its id and then its object, so that the caller can name
# the file; run with -c -S, which sorts the keys.

def key: "\(.version)|\(.isNightly)";

# A total order: the numbers of the version, a release before its
# prereleases, the version as it is written, a nightly after the release.
def order:
	(.version | split("-")) as $v
	| [($v[0] | split(".") | map(tonumber? // .)), ($v | length == 1), ($v[1:] | join("-")), .version, .isNightly];

reduce inputs as $l ({old: {}, app: {}, rel: {}};
	if ($l | type) == "object" then
		.old[$l.id] = $l
	elif $l[0] == "a" then
		if .app[$l[1]] == null or .app[$l[1]].rank > $l[2] then
			.app[$l[1]] = {rank: $l[2], appapi: $l[3], app: $l[4]}
		else . end
	else
		# The same release can differ between two sources, when one of them
		# was read before the App Store changed it: the one changed last wins,
		# on a tie the source of the lower rank.
		($l[4] | key) as $k
		| .rel[$l[1]][$k] |= (
			if . == null then {rank: $l[2], release: $l[4], majors: []}
			elif ($l[4].lastModified // "") > (.release.lastModified // "")
				or (($l[4].lastModified // "") == (.release.lastModified // "") and $l[2] < .rank)
			then .rank = $l[2] | .release = $l[4]
			else . end
			| if $l[3] == null then . else .majors += [$l[3]] end)
	end)
| . as $s
| ($s.old | keys) + ($s.app | keys) + ($s.rel | keys) | unique[]
| select(test("^[a-z0-9_]+$"))
| . as $id
| ($s.old[$id] // {}) as $old
| $s.app[$id] as $app
| ($s.rel[$id] // {}) as $cur
| ($old.releases // [] | map({key: key, value: .}) | from_entries) as $before
| $id,
	{
		id: $id,
		appapi: ($app.appapi // $old.appapi // false),
		# Only apps.json and appapi_apps.json name the apps of the App Store; an
		# app that is in neither has left it, even when a list still holds it.
		app: ($app.app // $old.app),
		removed: (if $app != null and $app.rank <= 1 then null else ($old.removed // $now) end),
		releases: (
			[$cur | to_entries[] | .key as $k | .value as $v
				| $v.release + {
					# A major whose list the tree does not hold, as between a
					# new release and its list, keeps what the run before saw.
					platforms: ($v.majors + [($before[$k].platforms // [])[] | select(IN($present[]) | not)] | unique | sort_by(tonumber)),
					firstSeen: ($before[$k].firstSeen // $now),
					removed: null
				}]
			# A release no source carries is gone only when the tree holds the
			# list of every major it was seen in.
			+ [$before | to_entries[] | select($cur[.key] == null) | .value
				| if .removed == null and all(.platforms[]; IN($present[])) then .removed = $now else . end]
			| sort_by(order) | reverse)
	}
