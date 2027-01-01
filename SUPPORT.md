# Support

## Supported product boundary

The project maintains stable releases starting with 4.0.7. The 4.0.x product supports Obsidian Desktop 1.12.7 or newer, Markdown Reading View translation, interface translation in host popout windows such as Settings and the community plugin or theme browsers, and the official PDF/document translation workspace. Plugin settings show the locally installed runtime and current official version, with install and update actions from the official source. Routine fixes target the latest stable release.

Named translation-region presets control Reading View, sidebars and navigation, title and status bars, Settings and dialogs, and community browsers independently. All are enabled by default. Disabling Settings and dialogs stops detached Settings windows from translating as well; editor source remains excluded. If too much UI is translated, narrow the selected presets rather than adding custom selectors. Restoring defaults enables every preset again.

Automatic translation and partial re-translation in Settings and other host windows require an official runtime version this plugin has verified. Verified runtime versions are 1.36.8 (the current verified install version), 1.36.7, 1.36.6, 1.36.5, 1.36.4, 1.36.3, 1.36.2, 1.35.4, 1.35.3, 1.35.2, 1.35.1, 1.34.4, 1.34.1, 1.33.2, 1.33.3, and the 1.32.x line (1.32.8, 1.32.9, 1.32.10 were probed). A newer official runtime disables those features; the plugin reports this once at startup and in its settings, and the verified runtime can be installed from there.

Vault PDFs expose a languages action in the active PDF view and attempt a controlled handoff to the isolated official workspace. Other supported documents use manual file selection in that workspace. Release testing focuses on macOS and Windows; Linux remains outside the verified platform coverage.

## Before opening an issue

1. Confirm the plugin was installed from the complete ZIP attached to the latest stable GitHub Release.
2. Open plugin settings and check that “翻译运行时” lists the local runtime, the current official version, and the version this plugin has verified. If a notice reported closed features, use the install, update, or verified-version button there.
3. Reproduce in the relevant Markdown Reading View, host popout window, or active PDF view on the latest stable release. For a missing PDF action, reload Obsidian or disable and re-enable the plugin after replacing its files. For an untranslated Settings or community browser window, confirm UI translation is enabled, keep the main window in bilingual or translation-only mode, then close and reopen that window.
4. Restart Obsidian and test with overlapping translation plugins kept inactive when that is safe for your Vault.
5. Check the release notes and existing issues for the same behavior.

## A useful bug report

Provide the plugin version, Obsidian version, operating system, install or upgrade path, expected result, actual result, and minimal reproduction. State which translation provider and mode were selected, but replace account identifiers and secrets with placeholders.

Screenshots and console output must be reviewed for note text, file paths, usernames, email addresses, cookies, tokens, authorization headers, API keys, and provider responses before upload.

Use the repository's bug-report template for reproducible defects and the feature-request template for scoped proposals. General provider billing, quota, or account questions belong with that provider.

Security vulnerabilities and sensitive privacy reports follow [SECURITY.md](SECURITY.md), not the public issue tracker.
