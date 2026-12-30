# HDRezka Nuvio scraper

Install `manifest.json` as a Nuvio plugin repository (or host this folder and point Nuvio at the manifest).

## Settings
Email/username and password are optional. Do not share your credentials with anyone. The plugin attempts login during stream lookup when both fields are configured.

## Current limitations
- The scraper resolves the TMDB id to a title using Nuvio's `TMDB_API_KEY`, then searches HDRezka.
- HDRezka may change its HTML, AJAX endpoints, or stream obfuscation. The plugin must be tested against current site responses.
- Cookie handling is best-effort: Nuvio's Android fetch runtime may not expose `Set-Cookie` or retain cookies. If HDRezka requires a persistent authenticated session, the login setting may not work until cookie behavior is confirmed on-device.
- Translator selection is currently automatic (up to eight available translators); quality variants are returned individually.
- The provider does not bypass geo-blocking, DRM, paywalls, or access controls.

Reference implementation studied: Hexated CloudStream HDRezka provider (GPL-3.0 repository):
https://github.com/hexated/cloudstream-extensions-hexated/tree/master/HDrezkaProvider

This is an experimental first Nuvio port, not yet verified on a real Nuvio device.
