 # Trading System

Institutional liquidity-based trading system with TradingView Pine Script strategies and Python backend.

## Project Structure

```
trading/
├── backend/              # Python backend for webhooks and trading automation
│   ├── trading_bot.py   # Main trading bot logic
│   ├── paper_trader.py  # Paper trading implementation
│   ├── supabase_db.py   # Database integration
│   ├── models/          # AI/ML models
│   ├── scripts/         # Utility scripts
│   └── venv/            # Python virtual environment
│
├── scripts/             # Trading scripts and strategies
│   ├── pinescript/      # TradingView Pine Script strategies
│   │   ├── supply_and_demand.pine          # Main institutional liquidity strategy (6,367 lines)
│   │   ├── supply_and_demand_optimized.pine # Optimized version (coming soon)
│   │   └── rd_concepts_strategy.pine       # RD concepts strategy
│   └── sql/             # Database schemas
│       └── supabase_schema.sql
│
├── docs/                # Documentation
│   ├── README.md                      # Original project info
│   ├── EXECUTION_PLAN.md              # Development roadmap
│   ├── PINE_SCRIPT_FIX.md             # Pine Script fixes
│   ├── QUICK_FIX.txt                  # Quick fixes
│   └── SUPABASE_MIGRATION_GUIDE.md    # Database migration guide
│
└── tests/               # Test suite
    └── e2e_test.py      # End-to-end tests
```

## Quick Start

### Local synthetic dashboard (macOS)

Use Node.js 20.9 or newer and the locked frontend dependencies. If those
dependencies are missing, install them once with `npm --prefix frontend ci`.
From the repository root, start the local research workspace with one command.

```sh
sh frontend/preview/run.sh
```

Open the loopback URL printed in the terminal. The preview uses port 3000
when available or picks a free port. Pass `--port 3481` to choose a port.
Press Ctrl+C to stop. After dependency setup the preview builds and runs
offline. It needs no credentials, database, broker, worker or cloud services.
The original backend and client setup below is separate.

**Dashboard** is the only research destination. Select a row in **Latest
Signals** to open the **Signal Inspector**. The bundled EUR/USD 5-minute
examples keep the same IDs, prices and UTC times across reloads.

- **Filled** shows the 09:00 simulated entry. It supplies no later position
  snapshot, so **Open** and **Closed** both report unavailable evidence.
- **Rejected** shows the 09:05 decision with its reason and no fill.
  **Filtered** contains no examples.

Expand **Why?** for evidence limits. These two signals lack matching
candles, exits, costs and equity history. No performance is inferred.

Switch to **V3 zone inspector** for a separate set of nine synthetic
EUR/USD cases. Select a case, then use the arrow buttons or the slider
to inspect the closed candles. The chart shows when a zone forms and
why a return qualifies, fails or remains ambiguous. Observations and
conditional levels provide no evidence of a fill. See the
[pinned V3 rules and expected events](docs/v3-zone-inspection.md).

Open **Evaluation & Risk** to inspect a separate hypothetical $50,000 USD
account. Choose one of 12 fixed scenarios, then select a mark or use the
arrows to replay it. The daily and overall loss cards show current headroom
and the first observed breach, even after recovery. The example rules use
a $1,000 daily limit, a $2,000 overall limit and a confirmed midnight UTC
equity reset. Only negative headroom breaches a limit. See the
[account calculations and evidence limits](docs/synthetic-evaluation.md).

Open **Trade lifecycle** to step through one synthetic EUR/USD long trade,
from a rejected and an accepted signal through fills, planned risk, floating
P&L, costs and realized P&L to loss headroom. See the
[lifecycle assumptions and expected values](docs/synthetic-lifecycle.md).

**Strategy replay** joins the two: one candle cursor drives the V3 zone
chart, a decision journal, a hypothetical fill and the account limits.
Run A is a long trade and Run I a short one, valued and closed at the ask.
See the [replay rules, runs and limits](docs/synthetic-replay.md).

Run the focused regression suite from `frontend/`.

```sh
./node_modules/.bin/vitest run preview/app src/components/dashboard src/components/layout/topBarTodayPnl.test.ts
```

### Backend Setup
```bash
cd backend
python3 -m venv venv
source venv/bin/activate  # On Windows: venv\Scripts\activate
pip install -r requirements.txt
python trading_bot.py
```

### Pine Script
1. Open TradingView
2. Pine Editor > New
3. Copy content from [scripts/pinescript/supply_and_demand.pine](scripts/pinescript/supply_and_demand.pine)
4. Save and add to chart

## Key Components

- **Supply & Demand Strategy**: Institutional liquidity-based trading with smart money concepts
- **Webhook Backend**: Flask server for TradingView alerts
- **Paper Trading**: Simulated trading for strategy testing
- **AI Filter**: Machine learning quality filter for setups

## Documentation

See the [docs/](docs/) directory for detailed documentation on:
- Execution plans
- Pine Script fixes and optimizations
- Database migration guides
- Quick fixes and troubleshooting

### Testing the Visual Annotator (LLM Council Shadow Mode)
You can validate how the AI grades historical trades using the standalone script:
```bash
python scripts/test_visual_annotator.py path/to/chart.png '{"symbol":"EURUSD", "side":"buy"}'
```
