# SND RD 5M V3 Rollback and Palette Persistence Design

## Goal

Restore `scripts/pinescript/SND_RD_5M_V3_RELEASE.pine` to the exact indicator version supplied by the user, while keeping one stable, editable default color palette for TradingView.

## Rollback baseline

The user-supplied `pasted-text.txt` attachment is the authoritative rollback baseline. The production Pine file will match that baseline except for comments that document the palette compatibility contract. Trading and alert logic must not otherwise change.

## Stable palette contract

The existing seven `input.color` declarations remain in the `Colors` group, in this exact order and with these exact titles:

1. `Demand` — translucent teal
2. `Supply` — translucent red
3. `Tapped` — translucent gray
4. `Invalidated` — highly translucent black
5. `Liquidity pending` — orange
6. `Liquidity swept` — teal
7. `Liquidity own extreme` — gray

Their existing variable names, input types, titles, group name, declaration order, and default values are compatibility-sensitive and must not be renamed or reordered in later releases. This lets an existing TradingView script instance retain manually selected colors across compatible code updates. A new script instance, or an explicit **Reset settings**, will use the fixed defaults.

TradingView does not expose a persistent storage API from Pine. Persistence therefore depends on updating the same saved script and keeping these input declarations compatible; copying the source into a newly created script cannot carry settings from an older instance.

## Verification

A one-time normalized comparison during implementation will verify that the restored release matches the supplied rollback baseline apart from the palette-contract comment. A permanent static regression test will assert that:

- all seven color inputs retain their exact variable names, titles, group, order, and defaults;
- no chart-theme palette toggle or replacement color inputs are introduced.

The existing Pine static test suite will be run after the rollback.
