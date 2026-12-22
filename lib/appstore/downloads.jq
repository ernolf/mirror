# SPDX-FileCopyrightText: 2026 [ernolf] Raphael Gradenwitz <raphael.gradenwitz@googlemail.com>
# SPDX-License-Identifier: MIT
#
# Builds appstore/ext/v1/downloads.json from the files of ext.jq: per app,
# version to download URL, a nightly as <version>-nightly. A release that is
# gone is left out, and so is an app without one left.

reduce inputs as $a ({};
	([$a.releases[] | select(.removed == null)
		| {key: (.version + (if .isNightly then "-nightly" else "" end)), value: .download}]
		| from_entries) as $urls
	| if $urls == {} then . else .[$a.id] = $urls end)
