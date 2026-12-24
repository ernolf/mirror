/**
 * SPDX-FileCopyrightText: 2026 [ernolf] Raphael Gradenwitz <raphael.gradenwitz@googlemail.com>
 * SPDX-License-Identifier: MIT
 */

import { EXT, QUERIES, parseParams } from './queries.js'

const $ = (id) => document.getElementById(id)
const files = new Map()

// One fetch per file and page view: the questions share all.json and the lists.
function get(path) {
	if (!files.has(path)) {
		files.set(path, fetch(`${EXT}/${path}`).then((res) => {
			if (!res.ok) {
				throw new Error(`${path}: HTTP ${res.status}`)
			}
			return res.json()
		}))
	}
	return files.get(path)
}

const state = { query: QUERIES[0], params: null, rows: null, result: 'table', command: 'sh' }
let ctx

function element(tag, props = {}, ...children) {
	const el = Object.assign(document.createElement(tag), props)
	el.append(...children)
	return el
}

function renderQuestions(selected) {
	for (const q of QUERIES) {
		const input = element('input', { type: 'radio', name: 'q', value: q.id, checked: q === selected })
		input.addEventListener('change', () => {
			state.query = q
			renderParams({})
		})
		$('questions').append(element('label', { className: 'question' }, input, ` ${q.title}`))
	}
}

function renderParams(values) {
	const q = state.query
	$('help').textContent = q.help
	$('params').replaceChildren()
	const defaults = {}
	for (const def of q.params) {
		const id = `p-${def.name}`
		let field
		if (def.type === 'major') {
			field = element('select', { id, name: def.name })
			for (const m of [...ctx.majors].reverse()) {
				field.append(element('option', { value: m.major, textContent: `${m.major} (${m.meta})` }))
			}
		} else if (def.type === 'choice') {
			field = element('select', { id, name: def.name })
			for (const c of def.choices) {
				field.append(element('option', { value: c.value, textContent: c.label }))
			}
		} else if (def.type === 'occ') {
			field = element('textarea', { id, name: def.name, spellcheck: false, placeholder: '{"enabled":{"calendar":"5.0.0"},"disabled":{}}' })
		} else {
			field = element('input', { id, name: def.name, type: 'text', spellcheck: false })
		}
		const value = values[def.name] ?? (def.default ? def.default(ctx, defaults) : '')
		defaults[def.name] = value
		field.value = value
		const note = def.cli ? ' (for the command line)' : def.browser ? ' (for the page; the command line asks occ itself)' : ''
		$('params').append(element('label', { className: 'param', htmlFor: id }, element('span', { textContent: def.label + note }), field))
	}
}

function readParams() {
	const raw = {}
	for (const def of state.query.params) {
		raw[def.name] = $(`p-${def.name}`).value
	}
	return parseParams(state.query, raw, ctx)
}

// The query in the address, without the apps of a server: they stay on the page.
function link(params) {
	const search = new URLSearchParams({ q: state.query.id })
	for (const def of state.query.params) {
		if (def.type !== 'occ') {
			search.set(def.name, params[def.name])
		}
	}
	return `?${search}`
}

const cell = {
	text: (v) => String(v ?? ''),
	md: (v) => String(v ?? '').replace(/\|/g, '\\|').replace(/\s*\n\s*/g, ' '),
}

function markdown(rows, cols) {
	const head = `| ${cols.map((c) => `**${c.label}**`).join(' | ')} |`
	const sep = `|${cols.map(() => '---').join('|')}|`
	const body = rows.map((r) => `| ${cols.map((c) => {
		const v = r[c.key]
		if (c.type === 'bool') {
			return v ? ':white_check_mark:' : ':x:'
		}
		if ((c.type === 'tracker' || c.type === 'url') && v) {
			return `[${c.type === 'tracker' ? ':beetle:' : cell.md(v.split('/').pop())}](${v})`
		}
		return cell.md(v)
	}).join(' | ')} |`)
	const lines = [head, sep, ...body]
	if (rows.totals) {
		lines.push(sep, `| Total apps with support | ${rows.totals.join(' | ')} | |`)
	}
	const now = new Date()
	const date = `${now.toLocaleString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' }).replace(',', '')}, ${now.toISOString().slice(11, 16)} UTC`
	lines.push('', `Table updated on ${date}, from [the mirror of the App Store](${new URL(link(state.params), location.href)})`)
	return lines.join('\n')
}

function csv(rows, cols) {
	const quote = (v) => {
		const s = String(v ?? '')
		return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
	}
	return [cols.map((c) => quote(c.key)), ...rows.map((r) => cols.map((c) => quote(r[c.key])))].map((l) => l.join(',')).join('\r\n')
}

function table(rows, cols) {
	const thead = element('thead', {}, element('tr', {}, ...cols.map((c) => element('th', { textContent: c.label }))))
	const tbody = element('tbody', {}, ...rows.map((r) => element('tr', {}, ...cols.map((c) => {
		const v = r[c.key]
		if (c.type === 'bool') {
			return element('td', { textContent: v ? '✓' : '✗', title: v ? 'has a release' : 'no release' })
		}
		if ((c.type === 'tracker' || c.type === 'url') && v) {
			return element('td', {}, element('a', { href: v, textContent: c.type === 'tracker' ? 'issues' : v.split('/').pop(), rel: 'noopener', target: '_blank' }))
		}
		return element('td', { textContent: cell.text(v) })
	}))))
	return element('div', { className: 'table' }, element('table', {}, thead, tbody))
}

function select(panel, view) {
	for (const b of document.querySelectorAll(`[data-panel="${panel}"] [data-view]`)) {
		b.setAttribute('aria-selected', String(b.dataset.view === view))
	}
}

function showResult() {
	const { rows, query, params } = state
	const cols = query.columns(params)
	select('result-view', state.result)
	$('count').textContent = `${rows.length} ${rows.length === 1 ? 'row' : 'rows'}`
	const view = state.result === 'table'
		? table(rows, cols)
		: element('pre', { textContent: state.result === 'json' ? JSON.stringify(rows, null, 2) : state.result === 'markdown' ? markdown(rows, cols) : csv(rows, cols) })
	$('result-view').replaceChildren(view)
}

function showCommand() {
	select('command-view', state.command)
	$('command-view').textContent = state.query[state.command](state.params)
}

async function run() {
	$('error').textContent = ''
	$('result').hidden = true
	try {
		state.params = readParams()
	} catch (e) {
		$('error').textContent = e.message
		return
	}
	const href = link(state.params)
	history.replaceState(null, '', href)
	$('permalink').href = href
	$('commands').hidden = false
	showCommand()
	$('run').disabled = true
	try {
		state.rows = await state.query.run(state.params, get)
		$('result').hidden = false
		showResult()
	} catch (e) {
		$('error').textContent = e.message
	} finally {
		$('run').disabled = false
	}
}

for (const b of document.querySelectorAll('[data-view]')) {
	b.addEventListener('click', () => {
		if (b.closest('[data-panel]').dataset.panel === 'result-view') {
			state.result = b.dataset.view
			showResult()
		} else {
			state.command = b.dataset.view
			showCommand()
		}
	})
}
for (const b of document.querySelectorAll('[data-copy]')) {
	b.addEventListener('click', () => {
		navigator.clipboard.writeText($(b.dataset.copy).textContent).then(() => {
			b.textContent = 'Copied'
			setTimeout(() => { b.textContent = 'Copy' }, 1500)
		})
	})
}
$('form').addEventListener('submit', (e) => {
	e.preventDefault()
	run()
})

try {
	const majors = (await get('nc-apps/versions.json')).map((v) => ({ major: v.major, meta: v.meta })).sort((x, y) => x.major - y.major)
	const stable = majors.filter((m) => m.meta === 'stable')
	ctx = { majors, oldest: majors[0].major, newest: majors.at(-1).major, stable: (stable.at(-1) ?? majors.at(-1)).major }
	const search = new URLSearchParams(location.search)
	state.query = QUERIES.find((q) => q.id === search.get('q')) ?? QUERIES[0]
	renderQuestions(state.query)
	renderParams(Object.fromEntries(search))
	if (search.has('q') && !state.query.params.some((d) => d.type === 'occ')) {
		run()
	}
} catch (e) {
	$('error').textContent = `The mirror could not be read: ${e.message}`
}
