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

With Node.js 20.9 or newer, run `npm --prefix frontend ci` once to install the
locked frontend dependencies. From the repository root, launch the preview:

```sh
sh frontend/preview/run.sh
```

Open `http://127.0.0.1:3000` and select a row in **Latest Signals**. The two
bundled EUR/USD 5-minute examples show a simulated fill and a rejection with
its reason and no fill. The same values and IDs appear after reload. Evidence
absent from the fixtures is unavailable.

After setup the command builds and serves the preview offline. It binds to
loopback and uses a separate frontend entry point that reads bundled fixtures.
No service configuration or credentials are required. Press Ctrl+C to stop it.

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
