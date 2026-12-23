# SPDX-FileCopyrightText: 2026 [ernolf] Raphael Gradenwitz <raphael.gradenwitz@googlemail.com>
# SPDX-License-Identifier: MIT
#
# Builds appstore/ext/v1/nc-apps/apps/<list>.json from apps.json or a platform
# list: the filter of appstore() in modules/nc-apps/appstore of ernolf/ebtb,
# which is the reference, except that name and summary are not resolved for one
# language. Each app carries them for every language as l10n; with
#   map({id, name: ((.l10n[$lang] // .l10n.en).name),
#        summary: ((.l10n[$lang] // .l10n.en).summary)} + del(.id, .l10n))
# a client gets the list appstore() writes for $lang, key order included, so
# the file is written in the key order of this filter, not sorted.

def l10n:
	.translations | map_values({name, summary});
def extract_version:
	(.latestPlatformVersion|gsub(">=|<=";"")) as $versions|
	($versions|split(" ")) as [$min, $max]|
	{NCmin: $min, NCmax: $max};
def extract_php_versions:
	.phpVersionSpec as $phpSpec|
	if $phpSpec == "*" then
		{phpMin: "", phpMax: ""}
	else
		($phpSpec|gsub(">=|<";"")) as $versions|
		($versions|split(" ")) as [$min, $max]|
		{
			phpMin: ($min|sub("\\.[0-9]+$";"")),
			phpMax: ($max|if . == null then "" else .|sub("\\.[0-9]+$";"")|split(".")|map(tonumber)|.[0] * 10 + .[1] - 1|tostring|sub("(?<major>[0-9])(?<minor>[0-9])";"\(.major).\(.minor)") end)
		}
	end;
map(select(.releases|length > 0))|
map({
	id,
	l10n: l10n,
	categories: (.categories|join(", ")),
	version: (.releases|sort_by(.created)|last|.version),
	userDocs,
	adminDocs,
	developerDocs,
	issueTracker,
	website,
	created,
	lastModified,
	databases: (.releases|sort_by(.created)|last|.databases|map("\(.id) \(.rawVersionSpec)"|sub(" +";" ")|sub(" \\*";"")|sub(",$";""))|join(", ")),
	phpVersionSpec: (.releases|sort_by(.created)|last|.phpVersionSpec),
	phpExtensions: (.releases|sort_by(.created)|last|.phpExtensions|map("\(.id) \(.rawVersionSpec)"|sub(" +";" ")|sub(" \\*";"")|sub(",$";""))|join(", ")),
	phpMinIntSize: (.releases|sort_by(.created)|last|.minIntSize),
	latestPlatformVersion: (.releases|sort_by(.created)|last|.rawPlatformVersionSpec),
})|map(. + (extract_php_versions)|del(.phpVersionSpec))|map(. + (extract_version)|del(.latestPlatformVersion))
