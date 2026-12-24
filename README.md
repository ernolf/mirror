<!--
SPDX-FileCopyrightText: 2026 [ernolf] Raphael Gradenwitz <raphael.gradenwitz@googlemail.com>
SPDX-License-Identifier: MIT
-->

# <img src="img/mirror.svg" alt="" width="48" align="absmiddle"> mirror

<p>
  <a href="https://api.reuse.software/info/github.com/ernolf/mirror"><img alt="REUSE status" src="https://api.reuse.software/badge/github.com/ernolf/mirror"></a>
  <a href="LICENSE"><img alt="License" src="https://img.shields.io/badge/license-MIT-blue"></a>
  <img alt="Bash" src="https://img.shields.io/badge/shell-bash-4EAA25">
  <a href="https://github.com/ernolf/ncmake"><img alt="built with ncmake" src="https://cdn.jsdelivr.net/gh/ernolf/ncmake@main/img/ncmake-badge.svg"></a>
</p>

A mirror of the Nextcloud App Store and related data, served as static files through GitHub Pages.

mirror fetches the store on a fixed schedule, with conditional requests, and publishes a complete, verified copy at [ernolf.github.io/mirror](https://ernolf.github.io/mirror/). Consumers read the copy instead of the store.

Planned content:

* the App Store API (`apps.json`, the platform lists, categories) byte for byte;
* extracts derived from it, ready-made objects for [nc-apps](https://github.com/ernolf/ebtb) and RSS feeds;
* Nextcloud release data (versions, shipped apps).

> [!IMPORTANT]
> **Early development.** Only the App Store API, under [`appstore/api/v1/`](https://ernolf.github.io/mirror/appstore/api/v1/apps.json), and the extracts of it, under [`appstore/ext/v1/`](https://ernolf.github.io/mirror/appstore/ext/v1/downloads.json), are published so far; paths and formats may still change.
