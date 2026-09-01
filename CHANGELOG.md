# Changelog
## [1.1.0.0] - 2026-09-01

### Added
- **SND RD 5M V3 Release**: Added the production TradingView release script and static palette contract coverage.

### Fixed
- **Chart-native palette**: Restored the intended neutral release palette while preserving chart-default foreground colors.
- **Same-bar sweep entries**: Allow a liquidity sweep and first zone engagement on the same candle when price geometry proves the sweep occurred first; ambiguous ordering remains fail-closed.

## [1.0.1.0] - 2026-03-26

### Added
- **Visual Annotator Shadow Mode**: New `test_visual_annotator.py` script to run historical 5m/1H screenshots through Claude 3.5 Sonnet's Vision model against the 4-dimension grading rubric.
- **Multimodal LLM Payloads**: Extended `AnthropicClient` to natively support multimodal lists (images + text).
- **Tool Use Extraction**: Enforced strict JSON output using Anthropic's Tool Use API.
- **Auto Image Compression**: Added a Pillow-based utility to resize images > 5MB to comply with Anthropic limits.
