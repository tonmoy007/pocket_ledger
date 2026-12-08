# PocketLedger Agent Skills

This package contains 12 reusable `SKILL.md` instruction sets for building PocketLedger.

## Contents
- `react-native-expo/SKILL.md`
- `typescript-engineering/SKILL.md`
- `mobile-ui-ux/SKILL.md`
- `sqlite-local-first/SKILL.md`
- `offline-first-architecture/SKILL.md`
- `offline-speech-recognition/SKILL.md`
- `bangla-multilingual-nlp/SKILL.md`
- `receipt-ocr-intelligence/SKILL.md`
- `financial-intelligence/SKILL.md`
- `financial-query-engine/SKILL.md`
- `mobile-testing/SKILL.md`
- `mobile-security-privacy/SKILL.md`
- `pocketledger-product-engineering/SKILL.md`

## Canonical installation
Copy the skill directories into the agent's supported project-level skills directory. The canonical layout in this package is:

```text
.agents/skills/<skill-name>/SKILL.md
```

If your coding agent uses a different discovery directory, copy the same skill folders there rather than rewriting their contents. Keep one canonical source in version control where possible.

## Suggested rollout
**M0 / foundation:** `react-native-expo`, `typescript-engineering`, `mobile-ui-ux`, `sqlite-local-first`, `offline-first-architecture`, `mobile-testing`, `pocketledger-product-engineering`.

**M2 / voice:** `offline-speech-recognition`, `bangla-multilingual-nlp`.

**M3 / receipts:** `receipt-ocr-intelligence`.

**M4 / intelligence and hardening:** `financial-intelligence`, `financial-query-engine`, `mobile-security-privacy`.

The product-engineering skill should be active throughout the project. Load specialist skills when their area is being implemented to reduce irrelevant context.

## Important
These are agent instruction files, not installed npm packages or executable plugins. They guide implementation but do not replace official package documentation, platform builds, security review, or physical-device testing. Verify package versions and API details against the project's actual lockfile and current upstream documentation before coding.
