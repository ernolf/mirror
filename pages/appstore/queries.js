/**
 * SPDX-FileCopyrightText: 2026 [ernolf] Raphael Gradenwitz <raphael.gradenwitz@googlemail.com>
 * SPDX-License-Identifier: MIT
 */

// The questions of the query page. Each one answers in the browser (run) and
// builds the same query for sh with curl and jq, PowerShell, PHP and Python.
// Every form prints the same rows, sorted by their first column, so a test can
// compare their results with the page's.

export const EXT = 'https://ernolf.github.io/mirror/appstore/ext/v1'

// String literals of each language, for values the user typed.
const lit = {
	sh: (s) => `'${String(s).replace(/'/g, '\'\\\'\'')}'`,
	// PowerShell also ends a single-quoted string at the typographic quotes.
	ps: (s) => `'${String(s).replace(/['\u2018\u2019\u201a\u201b]/g, '$&$&')}'`,
	php: (s) => `'${String(s).replace(/[\\']/g, '\\$&')}'`,
	py: (s) => JSON.stringify(String(s)),
}

const byId = (x, y) => (x.id < y.id ? -1 : x.id > y.id ? 1 : 0)
const asciiLower = (s) => String(s).replace(/[A-Z]/g, (c) => c.toLowerCase())
const isObject = (x) => x !== null && typeof x === 'object' && !Array.isArray(x)

export const listPath = (platform) => `nc-apps/apps/${platform}.json`

/**
 * The list of a major, as versions.json names it.
 *
 * @param {Function} get fetches a file of the extracts as JSON
 * @param {number} major the Nextcloud major
 */
export async function platformOf(get, major) {
	const v = (await get('nc-apps/versions.json')).find((x) => x.major === major)
	if (!v) {
		throw new Error(`The mirror has no list for Nextcloud ${major}.`)
	}
	return v.platform
}

// The head of each script: the base URL and a function that fetches a file.
const head = {
	sh: 'B=https://ernolf.github.io/mirror/appstore/ext/v1',
	ps: `$B = 'https://ernolf.github.io/mirror/appstore/ext/v1'`,
	php: `<?php
$B = 'https://ernolf.github.io/mirror/appstore/ext/v1';
function get(string $path) { global $B; return json_decode(file_get_contents("$B/$path"), true); }
function platform(int $major) {
	foreach (get('nc-apps/versions.json') as $v) { if ($v['major'] === $major) { return $v['platform']; } }
	exit("The mirror has no list for Nextcloud $major.\\n");
}`,
	py: `import json, urllib.request
B = "https://ernolf.github.io/mirror/appstore/ext/v1"
def get(path):
    with urllib.request.urlopen(B + "/" + path) as r:
        return json.load(r)
def platform(major):
    for v in get("nc-apps/versions.json"):
        if v["major"] == major:
            return v["platform"]
    raise SystemExit("The mirror has no list for Nextcloud %d." % major)`,
}

const psPlatform = (major) => `$versions = Invoke-RestMethod "$B/nc-apps/versions.json"
$platform = ($versions | Where-Object { $_.major -eq ${major} }).platform`

const wrap = {
	php: (body) => `php <<'EOF'\n${head.php}\n${body}\nEOF`,
	py: (body) => `python3 - <<'EOF'\n${head.py}\n${body}\nEOF`,
}

const PHP_JSON = 'JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE'
const PS_SORT = `$keys = [string[]]@($rows.Keys); [Array]::Sort($keys, [StringComparer]::Ordinal)
ConvertTo-Json -InputObject @(foreach ($k in $keys) { [pscustomobject]$rows[$k] }) -Depth 4`

const OCC_ARGS = ['app:list', '--shipped=false', '--output=json']
const occSh = (p) => `sudo -u ${lit.sh(p.user)} php ${lit.sh(p.nc + '/occ')} ${OCC_ARGS.join(' ')}`

const blockersJq = String.raw`(.[1] | map(.id)) as $have
| (.[2] | map({key: .id, value: .}) | from_entries) as $all
| [.[0].enabled, .[0].disabled] | map(if type == "object" then . else {} end) | add
| to_entries
| map(select(.key | IN($have[]) | not)
  | {id: .key, installed: .value, newest: ($all[.key].version // ""), NCmax: ($all[.key].NCmax // "")})
| sort_by(.id)`

const missingJq = String.raw`. as $l
| ($l[-1] | map(.id)) as $have
| [range(0; ($l | length) - 1) as $i | $l[$i][] | select(.id | IN($have[]) | not) | {id, i: $i, t: .issueTracker}]
| group_by(.id)
| map(. as $g | {id: $g[0].id}
  + ([range(0; $l | length) as $i | {key: "nc\($a + $i)", value: any($g[]; .i == $i)}] | from_entries)
  + {issueTracker: ($g | max_by(.i).t)})`

const releaseJq = String.raw`[first(.releases[] | select(.removed == null and (.isNightly | not) and any(.platforms[]; . == $m)))
  | {version, created, platformVersionSpec, phpVersionSpec, download}]`

// Where the keyword search looks. Each form tests only the fields chosen, so a
// command shows what it searches.
const SCOPES = [
	{ value: 'all', label: 'id, name and summary' },
	{ value: 'id', label: 'app id only' },
	{ value: 'name', label: 'name only' },
	{ value: 'summary', label: 'summary only' },
]
const inId = (s) => s === 'all' || s === 'id'
const textFields = (s) => (s === 'all' ? ['name', 'summary'] : s === 'id' ? [] : [s])

const searchJq = (s) => {
	const tests = []
	if (inId(s)) {
		tests.push('(.id | lc | contains($k))')
	}
	if (textFields(s).length) {
		tests.push(`any(.l10n[]; ${textFields(s).map((f) => `((.${f} // "") | lc | contains($k))`).join(' or ')})`)
	}
	return `def lc: ascii_downcase;
($k | lc) as $k
| map(select(${tests.join('\n  or ')}))
| map({id, name: (.l10n.en.name // ""), version, summary: (.l10n.en.summary // "")})
| sort_by(.id)`
}

export const QUERIES = [
	{
		id: 'blockers',
		title: 'Which of my apps have no release for a Nextcloud yet?',
		help: 'Before an upgrade: the apps of a server that have no release for the target major. Newest release and its upper bound come from all.json.',
		params: [
			{ name: 'b', label: 'Target Nextcloud', type: 'major', default: (ctx) => ctx.newest },
			{ name: 'installed', label: 'Apps of the server: the output of occ app:list --shipped=false --output=json', type: 'occ', browser: true },
			{ name: 'nc', label: 'Directory of Nextcloud', type: 'path', default: () => '/var/www/nextcloud', cli: true },
			{ name: 'user', label: 'User of the web server', type: 'user', default: () => 'www-data', cli: true },
		],
		columns: () => [
			{ key: 'id', label: 'App ID' },
			{ key: 'installed', label: 'Installed' },
			{ key: 'newest', label: 'Newest release' },
			{ key: 'NCmax', label: 'Newest supports up to' },
		],
		async run(p, get) {
			let inst
			try {
				inst = JSON.parse(p.installed)
			} catch {
				throw new Error('The apps of the server are not the JSON of occ app:list --output=json.')
			}
			const apps = Object.assign({}, isObject(inst.enabled) ? inst.enabled : {}, isObject(inst.disabled) ? inst.disabled : {})
			const have = new Set((await get(listPath(await platformOf(get, p.b)))).map((a) => a.id))
			const all = new Map((await get('nc-apps/apps/all.json')).map((a) => [a.id, a]))
			return Object.keys(apps)
				.filter((id) => !have.has(id))
				.map((id) => ({ id, installed: apps[id], newest: all.get(id)?.version ?? '', NCmax: all.get(id)?.NCmax ?? '' }))
				.sort(byId)
		},
		sh: (p) => `${head.sh}
L=$(curl -fsSL "$B/nc-apps/versions.json" | jq -r --argjson m ${p.b} '.[] | select(.major == $m).platform')
(${occSh(p)}; curl -fsSL --compressed "$B/nc-apps/apps/$L.json" "$B/nc-apps/apps/all.json") | jq -s '
${blockersJq}'`,
		jq: (p) => `# installed.json: the output of occ app:list --shipped=false --output=json
# ${p.b}.json: the list of Nextcloud ${p.b}, all.json: every app
jq -s '
${blockersJq}' installed.json ${p.b}.json all.json`,
		ps: (p) => `# installed.json: the output of occ app:list --shipped=false --output=json
${head.ps}
${psPlatform(p.b)}
$have = @{}; foreach ($a in (Invoke-RestMethod "$B/nc-apps/apps/$platform.json")) { $have[$a.id] = $true }
$all = @{}; foreach ($a in (Invoke-RestMethod "$B/nc-apps/apps/all.json")) { $all[$a.id] = $a }
$inst = Get-Content -Raw -Encoding UTF8 'installed.json' | ConvertFrom-Json
$rows = @{}
foreach ($part in @($inst.enabled, $inst.disabled)) {
	if ($part -isnot [pscustomobject]) { continue }
	foreach ($app in $part.PSObject.Properties) {
		if ($have.ContainsKey($app.Name)) { continue }
		$n = $all[$app.Name]
		$rows[$app.Name] = [ordered]@{ id = $app.Name; installed = $app.Value; newest = $(if ($n) { $n.version } else { '' }); NCmax = $(if ($n) { $n.NCmax } else { '' }) }
	}
}
${PS_SORT}`,
		php: (p) => wrap.php(`$have = array_flip(array_column(get('nc-apps/apps/' . platform(${p.b}) . '.json'), 'id'));
$all = array_column(get('nc-apps/apps/all.json'), null, 'id');
$inst = json_decode(shell_exec('sudo -u ' . escapeshellarg(${lit.php(p.user)}) . ' php ' . escapeshellarg(${lit.php(p.nc + '/occ')}) . ' ${OCC_ARGS.join(' ')}'), true);
$apps = [];
foreach (['enabled', 'disabled'] as $part) {
	foreach (is_array($inst[$part] ?? null) ? $inst[$part] : [] as $id => $version) { $apps[(string)$id] = $version; }
}
ksort($apps, SORT_STRING);
$rows = [];
foreach ($apps as $id => $version) {
	if (isset($have[$id])) { continue; }
	$rows[] = ['id' => (string)$id, 'installed' => $version, 'newest' => $all[$id]['version'] ?? '', 'NCmax' => $all[$id]['NCmax'] ?? ''];
}
echo json_encode($rows, ${PHP_JSON}), "\\n";`),
		py: (p) => wrap.py(`import subprocess
have = {a["id"] for a in get("nc-apps/apps/" + platform(${p.b}) + ".json")}
latest = {a["id"]: a for a in get("nc-apps/apps/all.json")}
out = subprocess.run(["sudo", "-u", ${lit.py(p.user)}, "php", ${lit.py(p.nc + '/occ')}, ${OCC_ARGS.map(lit.py).join(', ')}],
                     stdout=subprocess.PIPE, encoding="utf-8", check=True).stdout
inst = json.loads(out)
apps = {}
for part in ("enabled", "disabled"):
    if isinstance(inst.get(part), dict):
        apps.update(inst[part])
rows = [{"id": i, "installed": v, "newest": latest.get(i, {}).get("version", ""), "NCmax": latest.get(i, {}).get("NCmax", "")}
        for i, v in sorted(apps.items()) if i not in have]
print(json.dumps(rows, indent=2, ensure_ascii=False))`),
	},
	{
		id: 'missing',
		title: 'Which apps have no release for a Nextcloud yet?',
		help: 'The apps that have a release for one of the majors from the first to the one before the target, but none for the target; per major whether it has one, and the issue tracker of the app.',
		params: [
			{ name: 'a', label: 'From Nextcloud', type: 'major', default: (ctx, p) => Math.max(ctx.oldest, (p.b ?? ctx.newest) - 2) },
			{ name: 'b', label: 'Target Nextcloud', type: 'major', default: (ctx) => ctx.newest },
		],
		check: (p) => (p.a < p.b ? '' : 'From must be a major below the target.'),
		columns: (p) => [
			{ key: 'id', label: 'App ID' },
			...Array.from({ length: p.b - p.a + 1 }, (_, i) => ({ key: `nc${p.a + i}`, label: `NC ${p.a + i}`, type: 'bool' })),
			{ key: 'issueTracker', label: 'Issue Tracker', type: 'tracker' },
		],
		async run(p, get) {
			const lists = []
			for (let m = p.a; m <= p.b; m++) {
				lists.push(await get(listPath(await platformOf(get, m))))
			}
			const have = new Set(lists.at(-1).map((x) => x.id))
			const rows = new Map()
			lists.slice(0, -1).forEach((list, i) => {
				for (const app of list) {
					if (have.has(app.id)) {
						continue
					}
					if (!rows.has(app.id)) {
						const row = { id: app.id }
						for (let m = p.a; m <= p.b; m++) {
							row[`nc${m}`] = false
						}
						row.issueTracker = ''
						rows.set(app.id, row)
					}
					const row = rows.get(app.id)
					row[`nc${p.a + i}`] = true
					row.issueTracker = app.issueTracker
				}
			})
			const out = [...rows.values()].sort(byId)
			// For the total row of the Markdown table; JSON leaves it out.
			out.totals = lists.map((l) => l.length)
			return out
		},
		sh: (p) => `${head.sh}
L=$(curl -fsSL "$B/nc-apps/versions.json" | jq -r --arg B "$B" --argjson a ${p.a} --argjson b ${p.b} '[.[] | select(.major >= $a and .major <= $b)] | sort_by(.major)[] | "\\($B)/nc-apps/apps/\\(.platform).json"')
curl -fsSL --compressed $L | jq -s --argjson a ${p.a} '
${missingJq}'`,
		jq: (p) => `# the lists of Nextcloud ${p.a} to ${p.b}, in that order
jq -s --argjson a ${p.a} '
${missingJq}' ${Array.from({ length: p.b - p.a + 1 }, (_, i) => `${p.a + i}.json`).join(' ')}`,
		ps: (p) => `${head.ps}
# PowerShell names ignore case: $B is the base URL, so the majors are $from and $to.
$from = ${p.a}; $to = ${p.b}
$versions = Invoke-RestMethod "$B/nc-apps/versions.json"
$have = @{}
foreach ($x in (Invoke-RestMethod "$B/nc-apps/apps/$(($versions | Where-Object { $_.major -eq $to }).platform).json")) { $have[$x.id] = $true }
$rows = @{}
for ($m = $from; $m -lt $to; $m++) {
	foreach ($app in (Invoke-RestMethod "$B/nc-apps/apps/$(($versions | Where-Object { $_.major -eq $m }).platform).json")) {
		if ($have.ContainsKey($app.id)) { continue }
		if (-not $rows.ContainsKey($app.id)) {
			$row = [ordered]@{ id = $app.id }
			for ($n = $from; $n -le $to; $n++) { $row["nc$n"] = $false }
			$row.issueTracker = ''
			$rows[$app.id] = $row
		}
		$rows[$app.id]["nc$m"] = $true
		$rows[$app.id].issueTracker = $app.issueTracker
	}
}
${PS_SORT}`,
		php: (p) => wrap.php(`$a = ${p.a}; $b = ${p.b};
$have = array_flip(array_column(get('nc-apps/apps/' . platform($b) . '.json'), 'id'));
$rows = [];
for ($m = $a; $m < $b; $m++) {
	foreach (get('nc-apps/apps/' . platform($m) . '.json') as $app) {
		if (isset($have[$app['id']])) { continue; }
		if (!isset($rows[$app['id']])) {
			$rows[$app['id']] = ['id' => $app['id']];
			for ($n = $a; $n <= $b; $n++) { $rows[$app['id']]["nc$n"] = false; }
			$rows[$app['id']]['issueTracker'] = '';
		}
		$rows[$app['id']]["nc$m"] = true;
		$rows[$app['id']]['issueTracker'] = $app['issueTracker'];
	}
}
ksort($rows, SORT_STRING);
echo json_encode(array_values($rows), ${PHP_JSON}), "\\n";`),
		py: (p) => wrap.py(`a, b = ${p.a}, ${p.b}
have = {x["id"] for x in get("nc-apps/apps/" + platform(b) + ".json")}
rows = {}
for m in range(a, b):
    for app in get("nc-apps/apps/" + platform(m) + ".json"):
        if app["id"] in have:
            continue
        row = rows.setdefault(app["id"], dict([("id", app["id"])] + [("nc%d" % n, False) for n in range(a, b + 1)] + [("issueTracker", "")]))
        row["nc%d" % m] = True
        row["issueTracker"] = app["issueTracker"]
print(json.dumps([rows[k] for k in sorted(rows)], indent=2, ensure_ascii=False))`),
	},
	{
		id: 'release',
		title: 'Which release of an app is there for a Nextcloud?',
		help: 'The newest release of an app for a major, nightlies and releases that left the App Store left out, with what it allows and its download URL.',
		params: [
			{ name: 'app', label: 'App ID', type: 'appid', default: () => 'calendar' },
			{ name: 'm', label: 'Nextcloud', type: 'major', default: (ctx) => ctx.stable },
		],
		columns: () => [
			{ key: 'version', label: 'Version' },
			{ key: 'created', label: 'Created' },
			{ key: 'platformVersionSpec', label: 'Nextcloud' },
			{ key: 'phpVersionSpec', label: 'PHP' },
			{ key: 'download', label: 'Download', type: 'url' },
		],
		async run(p, get) {
			let app
			try {
				app = await get(`apps/${p.app}.json`)
			} catch {
				throw new Error(`The mirror has no app ${p.app}.`)
			}
			const r = app.releases.find((x) => x.removed === null && !x.isNightly && x.platforms.includes(String(p.m)))
			return r ? [{ version: r.version, created: r.created, platformVersionSpec: r.platformVersionSpec, phpVersionSpec: r.phpVersionSpec, download: r.download }] : []
		},
		sh: (p) => `${head.sh}
curl -fsSL --compressed "$B/apps/${p.app}.json" | jq --arg m ${p.m} '
${releaseJq}'`,
		jq: (p) => `# ${p.app}.json: apps/${p.app}.json of the extracts
jq --arg m ${p.m} '
${releaseJq}' ${p.app}.json`,
		ps: (p) => `${head.ps}
$m = '${p.m}'
$r = (Invoke-RestMethod "$B/apps/${p.app}.json").releases | Where-Object { $null -eq $_.removed -and -not $_.isNightly -and $_.platforms -contains $m } | Select-Object -First 1
ConvertTo-Json -InputObject @($r | Where-Object { $_ } | Select-Object version, created, platformVersionSpec, phpVersionSpec, download) -Depth 4`,
		php: (p) => wrap.php(`$rows = [];
foreach (get('apps/${p.app}.json')['releases'] as $r) {
	if ($r['removed'] === null && !$r['isNightly'] && in_array('${p.m}', $r['platforms'], true)) {
		$rows[] = ['version' => $r['version'], 'created' => $r['created'], 'platformVersionSpec' => $r['platformVersionSpec'], 'phpVersionSpec' => $r['phpVersionSpec'], 'download' => $r['download']];
		break;
	}
}
echo json_encode($rows, ${PHP_JSON}), "\\n";`),
		py: (p) => wrap.py(`rows = []
for r in get("apps/${p.app}.json")["releases"]:
    if r["removed"] is None and not r["isNightly"] and "${p.m}" in r["platforms"]:
        rows.append({k: r[k] for k in ("version", "created", "platformVersionSpec", "phpVersionSpec", "download")})
        break
print(json.dumps(rows, indent=2, ensure_ascii=False))`),
	},
	{
		id: 'search',
		title: 'Which apps match a keyword?',
		help: 'The apps with the keyword where Search in says: in their id, their name or their summary, name and summary in any language. Upper and lower case of A to Z count the same.',
		params: [
			{ name: 'k', label: 'Keyword', type: 'text', default: () => 'calendar' },
			{ name: 'in', label: 'Search in', type: 'choice', choices: SCOPES, default: () => 'all' },
		],
		columns: () => [
			{ key: 'id', label: 'App ID' },
			{ key: 'name', label: 'Name' },
			{ key: 'version', label: 'Version' },
			{ key: 'summary', label: 'Summary' },
		],
		async run(p, get) {
			const k = asciiLower(p.k)
			const hit = (s) => asciiLower(s ?? '').includes(k)
			const fields = textFields(p.in)
			return (await get('nc-apps/apps/all.json'))
				.filter((a) => (inId(p.in) && hit(a.id)) || Object.values(a.l10n).some((t) => fields.some((f) => hit(t[f]))))
				.map((a) => ({ id: a.id, name: a.l10n.en?.name ?? '', version: a.version, summary: a.l10n.en?.summary ?? '' }))
				.sort(byId)
		},
		sh: (p) => `${head.sh}
curl -fsSL --compressed "$B/nc-apps/apps/all.json" | jq --arg k ${lit.sh(p.k)} '
${searchJq(p.in)}'`,
		jq: (p) => `jq --arg k ${lit.sh(p.k)} '
${searchJq(p.in)}' all.json`,
		ps: (p) => `${head.ps}
function lc($s) { [regex]::Replace([string]$s, '[A-Z]', { param($c) $c.Value.ToLowerInvariant() }) }
$k = lc ${lit.ps(p.k)}
$rows = @{}
foreach ($a in (Invoke-RestMethod "$B/nc-apps/apps/all.json")) {
	$hit = ${inId(p.in) ? '(lc $a.id).Contains($k)' : '$false'}
${textFields(p.in).length ? `	foreach ($t in $a.l10n.PSObject.Properties) { if (${textFields(p.in).map((f) => `(lc $t.Value.${f}).Contains($k)`).join(' -or ')}) { $hit = $true } }
` : ''}	if ($hit) { $rows[$a.id] = [ordered]@{ id = $a.id; name = [string]$a.l10n.en.name; version = $a.version; summary = [string]$a.l10n.en.summary } }
}
${PS_SORT}`,
		php: (p) => wrap.php(`function lc($s) { return strtr((string)$s, 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', 'abcdefghijklmnopqrstuvwxyz'); }
$k = lc(${lit.php(p.k)});
$rows = [];
foreach (get('nc-apps/apps/all.json') as $a) {
	$hit = ${inId(p.in) ? "strpos(lc($a['id']), $k) !== false" : 'false'};
${textFields(p.in).length ? `	foreach ($a['l10n'] as $t) {
		if (${textFields(p.in).map((f) => `strpos(lc($t['${f}'] ?? ''), $k) !== false`).join(' || ')}) { $hit = true; }
	}
` : ''}	if ($hit) { $rows[$a['id']] = ['id' => $a['id'], 'name' => $a['l10n']['en']['name'] ?? '', 'version' => $a['version'], 'summary' => $a['l10n']['en']['summary'] ?? '']; }
}
ksort($rows, SORT_STRING);
echo json_encode(array_values($rows), ${PHP_JSON}), "\\n";`),
		py: (p) => wrap.py(`import string
LOWER = str.maketrans(string.ascii_uppercase, string.ascii_lowercase)
def lc(s):
    return (s or "").translate(LOWER)
k = lc(${lit.py(p.k)})
rows = [{"id": a["id"], "name": a["l10n"].get("en", {}).get("name", ""), "version": a["version"], "summary": a["l10n"].get("en", {}).get("summary", "")}
        for a in get("nc-apps/apps/all.json")
        if ${[
		...(inId(p.in) ? ['k in lc(a["id"])'] : []),
		...(textFields(p.in).length ? [`any(${textFields(p.in).map((f) => `k in lc(t.get("${f}"))`).join(' or ')} for t in a["l10n"].values())`] : []),
	].join(' or ')}]
print(json.dumps(sorted(rows, key=lambda r: r["id"]), indent=2, ensure_ascii=False))`),
	},
]

// Check and convert the values of a query's parameters; the first problem
// found is thrown.
export function parseParams(query, raw, ctx) {
	const p = {}
	for (const def of query.params) {
		let v = raw[def.name]
		if (v === undefined || v === '') {
			v = def.default ? def.default(ctx, p) : ''
		}
		if (def.type === 'major') {
			v = Number(v)
			if (!ctx.majors.some((x) => x.major === v)) {
				throw new Error(`${def.label}: the mirror has no list for Nextcloud ${raw[def.name]}.`)
			}
		} else if (def.type === 'appid') {
			v = String(v).trim()
			if (!/^[a-z0-9_]+$/.test(v)) {
				throw new Error(`${def.label}: an app id has only a to z, 0 to 9 and _.`)
			}
		} else if (def.type === 'occ') {
			v = String(v)
		} else if (def.type === 'choice') {
			v = String(v)
			if (!def.choices.some((c) => c.value === v)) {
				throw new Error(`${def.label}: choose one of ${def.choices.map((c) => c.value).join(', ')}.`)
			}
		} else {
			v = String(v).trim()
			if (v === '' || [...v].some((c) => c.charCodeAt(0) < 32)) {
				throw new Error(`${def.label}: give one line of text.`)
			}
		}
		p[def.name] = v
	}
	const problem = query.check ? query.check(p) : ''
	if (problem) {
		throw new Error(problem)
	}
	return p
}
