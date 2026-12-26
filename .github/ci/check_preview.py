"""Exercise the built synthetic preview inside the CI network namespace."""

import asyncio
import hashlib
import json
import re
import sys
from pathlib import Path
from urllib.parse import urlsplit
from xml.etree import ElementTree

from playwright.async_api import Browser, Locator, Page, Route, async_playwright, expect

ORIGIN = "http://127.0.0.1:3100"
FILL = "synthetic-eurusd-5m-fill-001"
REJECTION = "synthetic-eurusd-5m-rejection-001"
UNAVAILABLE = (
    "/backend/health", "/api/config/trading-mode", "/accounts", "/settings",
    "/optimizer", "/alert-setup", "/api/ai-runs", "/terminal", "/risk", "/journal",
    "/api/v1/dashboard/summary", "/positions/active", "/backend/api/v1/dashboard/summary",
)


def check_reports(output: Path) -> None:
    # A missing test file or newly skipped case can otherwise leave a successful exit code.
    for name, minimum in (("api-Jerusalem", 56), ("api-Los_Angeles", 56), ("frontend", 45)):
        cases = ElementTree.parse(output / f"{name}.xml").findall(".//testcase")
        assert len(cases) >= minimum, (name, len(cases), minimum)
        for case in cases:
            assert not any(case.find(tag) is not None for tag in ("skipped", "error", "failure")), case.attrib
        if name == "frontend":
            paths = [case.attrib["classname"] for case in cases]
            assert sum(not p.startswith((
                "preview/app/v3/", "preview/app/evaluation/", "preview/app/lifecycle/", "preview/app/unified/",
            )) for p in paths) >= 45
            assert paths.count("preview/app/v3/lifecycle.test.ts") >= 30
            assert paths.count("preview/app/v3/inspector.test.tsx") >= 2
            assert paths.count("preview/app/evaluation/account.test.ts") >= 34
            assert paths.count("preview/app/evaluation/cases.test.ts") >= 24
            assert paths.count("preview/app/evaluation/dashboard.test.tsx") >= 4
            assert paths.count("preview/app/evaluation/comparison.test.ts") >= 19
            assert paths.count("preview/app/lifecycle/replay.test.ts") >= 83
            assert paths.count("preview/app/lifecycle/dashboard.test.tsx") >= 8
            assert paths.count("preview/app/unified/join.test.ts") >= 169
            assert paths.count("preview/app/unified/dashboard.test.tsx") >= 30
            assert paths.count("preview/app/unified/report.test.ts") >= 70
            assert paths.count("preview/app/unified/costs.test.ts") >= 313
        print(f"- {name} passed {len(cases)} focused cases with no skips.")


async def check_signals(page: Page, output: Path, device: str) -> None:
    rows = page.locator("button[data-signal-id]")
    tabs = page.get_by_role("group", name="Filter signals").get_by_role("button")
    dialog = page.get_by_role("dialog")

    async def select(label: str, *ids: str) -> None:
        tab = tabs.filter(has_text=re.compile(f"^{label}$", re.I))
        await tab.click()
        await expect(tab).to_have_attribute("aria-pressed", "true")
        await expect(rows).to_have_count(len(ids))
        assert await rows.evaluate_all("els => els.map(el => el.dataset.signalId)") == list(ids)

    async def capture(state: str) -> None:
        await page.evaluate("document.fonts.ready")
        assert await page.evaluate("document.documentElement.scrollWidth <= innerWidth")
        await page.screenshot(path=output / f"{device}-{state}.png", animations="disabled")

    await expect(page.locator("header dd")).to_have_text(["Local", "Synthetic", "Read-only", "Disabled"])
    await expect(tabs).to_have_text(["All2", "Filled1", "Rejected1", "Filtered0", "Open", "Closed"])
    await expect(rows).to_have_count(2)
    baseline = await rows.all_text_contents()
    await capture("dashboard")

    await select("Filled1", FILL)
    await rows.click()
    await expect(dialog).to_be_visible()
    for text in (FILL, "1.08520 USD per EUR", "synthetic-fill-001", "09:00:01 UTC"):
        await expect(dialog).to_contain_text(text)
    await expect(dialog.locator("dt:text-is('Position') + dd")).to_have_text("Unavailable")
    await capture("filled")
    await page.keyboard.press("Escape")
    await expect(rows).to_be_focused()

    await select("Rejected1", REJECTION)
    await expect(rows).to_contain_text("Rejected")
    await rows.click()
    await expect(dialog).to_be_visible()
    for text in (REJECTION, "09:05:00 UTC", "Quote evidence was unavailable", "No simulated fill"):
        await expect(dialog).to_contain_text(text)
    await expect(dialog).not_to_contain_text(re.compile(r"1\.08520|synthetic-fill-001|09:00:01"))
    await capture("rejected")
    await dialog.get_by_role("button", name="Close signal inspector").click()
    await expect(rows).to_be_focused()

    await select("Filtered0")
    await expect(page.get_by_text("No filtered signals", exact=True)).to_be_visible()
    for label in ("Open", "Closed"):
        await select(label)
        await expect(page.get_by_text("Position data unavailable", exact=True)).to_be_visible()
    await select("All2", REJECTION, FILL)
    for _ in range(2):
        response = await page.reload()
        assert response and response.status == 200
        await expect(rows).to_have_count(2)
        assert await rows.all_text_contents() == baseline
        assert await rows.evaluate_all("els => els.map(el => el.dataset.signalId)") == [REJECTION, FILL]


async def check_zones(page: Page, output: Path, device: str) -> None:
    open_view = page.get_by_role("button", name="V3 zone inspector", exact=True)
    panel = page.get_by_role("region", name="V3 zone inspector")
    selector = panel.get_by_role("combobox", name="Synthetic case")
    candles = panel.locator("[data-candle]")
    decision = panel.locator("h3[data-state]")
    slider = panel.get_by_role("slider", name="Closed candles")

    def fact(label: str) -> Locator:
        return panel.locator(f"dt:text-is('{label}') + dd")

    async def capture(name: str) -> None:
        await page.evaluate("document.fonts.ready")
        await page.screenshot(path=output / f"{device}-v3-{name}.png", animations="disabled")

    # Independent expected results. In particular the geometry case can record
    # a close but cannot satisfy the strictly earlier sweep required at entry.
    cases = {
        "demand": ("observed", "1.08578", "1.08478", "1.08778"),
        "supply": ("observed", "1.08454", "1.08554", "1.08254"),
        "early": ("rejected", None, None, None),
        "wick": ("invalid-wick", None, None, None),
        "edge": ("invalid-close", None, None, None),
        "unclear": ("ambiguous-touch", None, None, None),
        "geometry": ("geometry", "1.08554", None, None),
        "simultaneous": ("ambiguous-break", None, None, None),
        "both": ("observed", "1.08578", "1.08478", "1.08778"),
    }
    baseline = {}
    for run in range(2):
        if run:
            response = await page.reload()
            assert response and response.status == 200
        await open_view.click()
        await expect(selector).to_have_value("demand")
        await expect(selector.locator("option")).to_have_count(len(cases))
        await expect(panel).to_contain_text("Owner comparison blocked")
        await expect(page.locator("[data-signal-id]")).to_have_count(0)
        for name, (state, close, stop, target) in cases.items():
            await selector.select_option(name)
            await expect(decision).to_have_attribute("data-state", state)
            await expect(fact("Directional close")).to_have_text(close or "Unavailable")
            await expect(fact("Conditional stop")).to_have_text(stop or "Unavailable")
            await expect(fact("Conditional target")).to_have_text(target or "Unavailable")
            await expect(fact("Fill")).to_have_text("Unavailable")
            await expect(fact("Origin open")).to_have_text("08:05")
            await expect(fact("Confirmed at")).to_have_text("08:15")
            bounds = "1.08522 – 1.08592" if name == "supply" else "1.08460 – 1.08510"
            await expect(fact("Bounds")).to_have_text(bounds)
            if name == "both":
                await expect(decision).to_have_text("Exit order ambiguous")
                await expect(fact("Level contact")).to_have_text("Both levels")
            assert await page.evaluate("""() => [document.documentElement, document.querySelector('main'),
                ...document.querySelectorAll('.v3-grid, .v3-replay, .v3-decision')].every(
                el => el.scrollWidth <= el.clientWidth + 1)""")
            evidence = (await panel.inner_text(), await panel.get_by_role("img").evaluate("el => el.outerHTML"))
            if run:
                assert evidence == baseline[name], (device, name, "reload changed V3 evidence")
            else:
                baseline[name] = evidence
                if name in {"demand", "supply", "geometry"}:
                    await capture(name)
                    if device == "mobile":
                        await decision.evaluate("el => el.scrollIntoView({block: 'start'})")
                        await capture(f"{name}-decision")
                        await page.locator("main").evaluate("el => el.scrollTop = 0")

    await selector.select_option("demand")
    await slider.press("Home")
    for count in range(1, 14):
        if count > 1:
            await slider.press("ArrowRight")
        await expect(candles).to_have_count(count)
        await expect(panel.locator("[data-zone]")).to_have_count(int(count >= 3))
        await expect(fact("Pivot known at")).to_have_text("08:45" if count >= 9 else "Unavailable")
        await expect(fact("Directional close")).to_have_text("1.08578" if count == 13 else "Unavailable")
    await panel.get_by_role("button", name="Previous candle").click()
    await expect(decision).to_have_text("Awaiting first touch")
    await expect(fact("Conditional target")).to_have_text("Unavailable")
    await panel.get_by_role("button", name="Latest candle").click()
    await expect(decision).to_have_text("Long observation")
    await page.get_by_role("button", name="Signal examples").click()
    await expect(page.locator("[data-signal-id]")).to_have_count(2)
    print(f"- {device} passed all nine V3 cases before and after reload, plus 13 closed prefixes.")


async def check_evaluation(page: Page, output: Path, device: str) -> None:
    open_view = page.get_by_role("button", name="Evaluation & Risk", exact=True)
    panel = page.get_by_role("region", name="Evaluation & Risk")
    selector = panel.get_by_role("combobox", name="Scenario")
    status = panel.get_by_role("status")
    daily = panel.get_by_role("region", name="Daily loss")
    overall = panel.get_by_role("region", name="Overall loss")
    rows = panel.get_by_role("region", name="Account marks").locator("tbody tr")
    comparison = panel.get_by_role("region", name="Controlled cost comparison")

    def fact(scope: Locator, label: str) -> Locator:
        return scope.locator(f"dt:text-is('{label}') + dd")

    def compared(label: str) -> Locator:
        row = comparison.get_by_role("row").filter(has=page.get_by_role("rowheader", name=label, exact=True))
        return row.get_by_role("cell")

    async def capture(name: str, target: Locator | None = None) -> None:
        await page.evaluate("document.fonts.ready")
        if target is not None:
            await target.evaluate("el => el.scrollIntoView({block: 'start'})")
        else:
            await page.locator("main").evaluate("el => el.scrollTop = 0")
        await page.screenshot(path=output / f"{device}-evaluation-{name}.png", animations="disabled")

    # Independent expected equity and signed room at the last observed slot.
    missing = "Unavailable"
    cases = {
        "recovery": ("breach", "$48,800.00", "+$700.00", "+$800.00", 6),
        "daily": ("at-limit", "$49,000.00", "$0.00", "+$1,000.00", 2),
        "cent": ("breach", "$48,999.99", "−$0.01", "+$999.99", 3),
        "overall": ("breach", "$48,000.00", "−$1,000.00", "$0.00", 2),
        "exposure": ("breach", "$48,975.00", "−$25.00", "+$975.00", 2),
        "booked": ("at-limit", "$49,000.00", "$0.00", "+$1,000.00", 3),
        "rollover": ("at-limit", "$49,100.00", "$0.00", "+$1,100.00", 6),
        "reset": ("incomplete", "$49,100.00", missing, "+$1,100.00", 6),
        "cost": ("incomplete", missing, missing, missing, 2),
        "valuation": ("incomplete", missing, missing, missing, 2),
        "gap": ("incomplete", "$50,080.00", "+$1,080.00", "+$2,080.00", 3),
        "order": ("incomplete", missing, missing, missing, 3),
    }
    baseline = {}
    for run in range(2):
        if run:
            response = await page.reload()
            assert response and response.status == 200
        await open_view.click()
        await expect(selector).to_have_value("recovery")
        await expect(selector.locator("option")).to_have_count(len(cases))
        await expect(page.locator("[data-signal-id], [data-candle]")).to_have_count(0)
        for name, (state, equity, day, total, count) in cases.items():
            await selector.select_option(name)
            await expect(status).to_have_attribute("data-state", state)
            await expect(rows).to_have_count(count)
            await expect(fact(panel, "Equity")).to_have_text(equity)
            await expect(fact(daily, "Headroom")).to_have_text(day)
            await expect(fact(overall, "Headroom")).to_have_text(total)
            if name == "booked":
                await expect(fact(panel, "Booked costs")).to_have_text("$100.00")
                await expect(fact(panel, "Unbooked costs")).to_have_text("$0.00")
            if name == "daily":
                await expect(compared("Equity")).to_have_text(["$49,000.00", "$48,975.00", "−$25.00"])
                await expect(compared("Daily headroom")).to_have_text(["$0.00", "−$25.00", "−$25.00"])
                await expect(compared("Unbooked costs")).to_have_text(["$100.00", "$125.00", "+$25.00"])
            assert await page.evaluate("""() => [document.documentElement, document.querySelector('main'),
                ...document.querySelectorAll('.evaluation, .eval-limit, .eval-history, .eval-comparison, .eval-comparison :is(th, td)')].every(
                el => el.scrollWidth <= el.clientWidth + 1)""")
            evidence = await panel.inner_text()
            if run:
                assert evidence == baseline[name], (device, name, "reload changed account evidence")
            else:
                baseline[name] = evidence
                if name == "daily":
                    await page.evaluate("document.fonts.ready")
                    await comparison.screenshot(path=output / f"{device}-evaluation-daily-edge.png", animations="disabled")
                if name in {"recovery", "cent", "reset", "cost"}:
                    await capture(name)
                if name == "recovery" and device == "mobile":
                    await capture("limits", panel.locator(".eval-limits"))
                    await capture("history", panel.locator(".eval-history"))

    await selector.select_option("recovery")
    await panel.get_by_role("button", name="Previous mark").click()
    await expect(fact(daily, "Baseline")).to_have_text("$49,100.00")
    await expect(fact(overall, "Floor")).to_have_text("$48,000.00")
    await panel.get_by_role("button", name="Inspect 15 Jan 06:00 UTC").click()
    await expect(rows).to_have_count(2)
    await expect(status).to_have_attribute("data-state", "at-limit")
    await expect(fact(daily, "First observed breach")).to_have_text("None observed")
    await expect(fact(overall, "First observed breach")).to_have_text("None observed")
    await expect(compared("Daily headroom")).to_have_text(["$0.00", "−$25.00", "−$25.00"])
    await expect(compared("First observed daily breach")).to_have_text(["None observed", "15 Jan 06:00 UTC", "—"])
    await expect(compared("First observed daily recovery")).to_have_text(["None observed", "None observed", "—"])
    await panel.get_by_role("button", name="Next mark").click()
    await expect(fact(daily, "Headroom")).to_have_text("−$0.01")
    await panel.get_by_role("button", name="Latest mark").click()
    await expect(fact(daily, "Headroom")).to_have_text("+$700.00")
    await expect(fact(daily, "First observed breach")).to_contain_text("15 Jan 12:00 UTC")
    await expect(fact(overall, "First observed breach")).to_contain_text("15 Jan 18:00 UTC")
    await expect(compared("Equity")).to_have_text(["$48,800.00", "$48,775.00", "−$25.00"])
    await expect(compared("Daily headroom")).to_have_text(["+$700.00", "+$700.00", "$0.00"])
    await expect(compared("Overall headroom")).to_have_text(["+$800.00", "+$775.00", "−$25.00"])
    await expect(compared("First observed daily breach")).to_have_text(["15 Jan 12:00 UTC", "15 Jan 06:00 UTC", "—"])
    await expect(compared("First observed overall breach")).to_have_text(["15 Jan 18:00 UTC", "15 Jan 18:00 UTC", "—"])
    for limit in ("daily", "overall"):
        await expect(compared(f"First observed {limit} recovery")).to_have_text(["16 Jan 00:00 UTC", "16 Jan 00:00 UTC", "—"])
    await page.evaluate("document.fonts.ready")
    await comparison.screenshot(path=output / f"{device}-evaluation-comparison.png", animations="disabled")

    await selector.select_option("booked")
    await expect(compared("Booked costs")).to_have_text(["$100.00", "$100.00", "$0.00"])
    await expect(compared("Unbooked costs")).to_have_text(["$0.00", "$25.00", "+$25.00"])
    await panel.get_by_role("button", name="Previous mark").click()
    await expect(compared("Unbooked costs")).to_have_text(["$100.00", "$125.00", "+$25.00"])
    await expect(compared("Equity")).to_have_text(["$49,000.00", "$48,975.00", "−$25.00"])
    await panel.get_by_role("button", name="Previous mark").click()
    await expect(compared("Unbooked costs")).to_have_text(["$0.00", "$0.00", "$0.00"])
    await expect(compared("Equity")).to_have_text(["$50,000.00", "$50,000.00", "$0.00"])
    await selector.select_option("reset")
    await expect(compared("Daily headroom")).to_have_text([missing] * 3)
    await expect(compared("Overall headroom")).to_have_text(["+$1,100.00", "+$1,075.00", "−$25.00"])
    await selector.select_option("cost")
    await expect(compared("Equity")).to_have_text([missing] * 3)
    await expect(compared("First observed daily breach")).to_have_text(["Insufficient evidence"] * 2 + ["—"])
    await expect(compared("Evidence")).to_have_text(["Cost evidence incomplete · 15 Jan 06:00 UTC"] * 2 + ["—"])
    await page.get_by_role("button", name="Signal examples").click()
    await expect(page.locator("[data-signal-id]")).to_have_count(2)
    print(f"- {device} passed 12 evaluation cases before and after reload, rewind, reset and breach history.")
    print(f"- {device} passed the $25 daily edge, opening mark, rewind, recovery, booking and missing evidence.")


async def check_lifecycle(page: Page, output: Path, device: str) -> None:
    open_view = page.get_by_role("button", name="Trade lifecycle", exact=True)
    panel = page.get_by_role("region", name="Trade lifecycle")
    selector = panel.get_by_role("combobox", name="Run")
    status = panel.get_by_role("status")
    rows = panel.get_by_role("region", name="Lifecycle events").locator("tbody tr")
    quote = panel.get_by_role("region", name="Valuation quote", exact=True)

    def fact(region: str, label: str) -> Locator:
        return panel.get_by_role("region", name=region, exact=True).locator(f"dt:text-is('{label}') + dd")

    def account(label: str) -> Locator:
        return fact("Account at this step", label)

    async def capture(name: str, target: Locator | None = None) -> None:
        await page.evaluate("document.fonts.ready")
        if target is not None:
            await target.evaluate("el => el.scrollIntoView({block: 'start'})")
        else:
            await page.locator("main").evaluate("el => el.scrollTop = 0")
        await page.screenshot(path=output / f"{device}-lifecycle-{name}.png", animations="disabled")

    async def contained() -> None:
        assert await page.evaluate("""() => [document.documentElement, document.querySelector('main'),
            ...document.querySelectorAll('.evaluation, .eval-limit, .eval-history, .lifecycle-stage, '
                + '.lifecycle-run, .research-views button')]
            .every(el => el.scrollWidth <= el.clientWidth + 1)""")

    # Independent expected evidence after each of the six steps of run A.
    missing = "Unavailable"
    steps = (
        ("$50,000.00", missing, "+$1,000.00", "+$2,000.00"),
        ("$50,000.00", missing, "+$1,000.00", "+$2,000.00"),
        ("$50,000.00", "$25.00", "+$1,000.00", "+$2,000.00"),
        (missing, "$25.00", missing, missing),
        ("$49,985.00", "$25.00", "+$985.00", "+$1,985.00"),
        ("$49,970.00", "$25.00", "+$970.00", "+$1,970.00"),
    )
    # Status, balance, equity, position, event count, daily and overall room, completeness.
    cases = {
        "a": ("over-plan", "$49,970.00", "$49,970.00", "Closed", 6, "+$970.00", "+$1,970.00", "No gap recorded"),
        "b": ("incomplete", "$50,000.00", "$50,000.00", "No position", 3, missing, missing, "Unknown"),
        "c": ("incomplete", "$49,970.00", "$49,970.00", "Closed", 6, "+$970.00", "+$1,970.00", "Unknown"),
        "d": ("incomplete", missing, missing, "Closed", 6, missing, missing, "Unknown"),
    }
    baseline = {}
    for run in range(2):
        if run:
            response = await page.reload()
            assert response and response.status == 200
        await open_view.click()
        await expect(selector).to_have_value("a")
        await expect(selector.locator("option")).to_have_text(["Run A", "Run B", "Run C", "Run D"])
        await expect(page.locator("[data-signal-id], [data-candle]")).to_have_count(0)
        for name, (state, balance, equity, position, count, day, total, history) in cases.items():
            await selector.select_option(name)
            await expect(panel.locator(".lifecycle-run code")).to_have_text(f"synthetic-eurusd-lifecycle.v2.{name}")
            await expect(status).to_have_attribute("data-state", state)
            await expect(account("Balance")).to_have_text(balance)
            await expect(account("Equity")).to_have_text(equity)
            await expect(fact("Position", "State")).to_have_text(position)
            await expect(rows).to_have_count(count)
            await expect(fact("Daily loss", "Headroom")).to_have_text(day)
            await expect(fact("Overall loss", "Headroom")).to_have_text(total)
            await expect(fact("Breach history", "Breach history completeness")).to_have_text(history)
            await contained()
            evidence = await panel.inner_text()
            if run:
                assert evidence == baseline[name], (device, name, "reload changed lifecycle evidence")
                continue
            baseline[name] = evidence
            await capture(f"run-{name}")
            await capture(f"run-{name}-limits", panel.locator(".eval-limits"))
            if device == "mobile":
                await capture(f"run-{name}-evidence", panel.locator(".lifecycle-stages"))
                await capture(f"run-{name}-events", panel.locator(".eval-history"))

    await selector.select_option("a")
    await expect(account("Realized P&L")).to_have_text("−$30.00")
    for region, label, value in (
        ("Planned risk", "Planned gross loss", "$20.00"),
        ("Planned risk", "Planned costs", "$5.00"),
        ("Planned risk", "Planned total", "$25.00"),
        ("Costs and result", "Realized gross loss", "$25.00"),
        ("Costs and result", "Realized costs", "$5.00"),
        ("Costs and result", "Realized total loss", "$30.00"),
        ("Costs and result", "Loss beyond plan", "$5.00"),
    ):
        await expect(fact(region, label)).to_have_text(value)
    await capture("result", panel.locator(".lifecycle-stages"))
    await panel.get_by_role("button", name="Inspect step 1", exact=True).click()
    for number, (equity, planned, day, total) in enumerate(steps, 1):
        if number > 1:
            await panel.get_by_role("button", name="Next step").click()
        await expect(rows).to_have_count(number)
        await expect(panel.locator(".eval-nav")).to_contain_text(f"Step {number}")
        await expect(panel.locator(".eval-nav")).not_to_contain_text("/")
        await expect(account("Equity")).to_have_text(equity)
        await expect(account("Planned loss")).to_have_text(planned)
        await expect(fact("Daily loss", "Headroom")).to_have_text(day)
        await expect(fact("Overall loss", "Headroom")).to_have_text(total)
        await expect(quote.locator("dt")).to_have_count(3 if number == 5 else 0)
        if number < 3:
            await expect(panel).not_to_contain_text(re.compile(r"synthetic-lifecycle-accepted|1\.08320"))
        if number < 5:
            await expect(panel).not_to_contain_text(re.compile(r"1\.08420|49,985|synthetic-lifecycle-mark"))
        if number < 6:
            await expect(panel).not_to_contain_text(re.compile(r"1\.08270|10:15:00|49,970|synthetic-lifecycle-exit"))
    await panel.get_by_role("button", name="Previous step").click()
    await expect(account("Floating P&L")).to_have_text("−$10.00")
    await expect(account("Balance")).to_have_text("$49,997.50")
    await expect(fact("Valuation quote", "Exit-side bid")).to_have_text("1.08420")
    await expect(fact("Valuation quote", "Mark ID")).to_have_text("synthetic-lifecycle-mark")
    await expect(fact("Valuation quote", "Values fill")).to_have_text("synthetic-lifecycle-entry")
    await contained()
    await capture("floating")
    await capture("quote", quote)
    await selector.select_option("b")
    await expect(status).to_contain_text("Fill claims a rejected signal")
    await expect(panel.get_by_role("region", name="Entry fill")).to_contain_text("No entry fill recorded.")
    await page.get_by_role("button", name="Signal examples").click()
    await expect(page.locator("[data-signal-id]")).to_have_count(2)
    print(f"- {device} passed six lifecycle steps and four runs before and after reload, with no future or rejected fill.")


async def check_replay(page: Page, output: Path, device: str) -> None:
    open_view = page.get_by_role("button", name="Strategy replay", exact=True)
    panel = page.get_by_role("region", name="Strategy replay")
    selector = panel.get_by_role("combobox", name="Run")
    candles = panel.locator("[data-candle]")

    def fact(region: str, label: str) -> Locator:
        return panel.get_by_label(region, exact=True).locator(f"dt:text-is('{label}') + dd")

    def decision(label: str) -> Locator:
        return fact("Decision at this step", label)

    def account(label: str) -> Locator:
        return fact("Account at this step", label)

    async def press(name: str) -> None:
        await panel.get_by_role("button", name=name, exact=True).click()

    async def capture(name: str, target: Locator | None = None) -> None:
        await page.evaluate("document.fonts.ready")
        if target is not None:
            await target.evaluate("el => el.scrollIntoView({block: 'start'})")
        else:
            await page.locator("main").evaluate("el => el.scrollTop = 0")
        await page.screenshot(path=output / f"{device}-replay-{name}.png", animations="disabled")

    async def contained(where: str) -> None:
        over = await page.evaluate("""() => [document.documentElement, document.querySelector('main'),
            ...document.querySelectorAll('.unified, .v3-grid, .v3-replay, .v3-decision, .eval-limit, '
                + '.eval-history, .lifecycle-stage, .research-views button')]
            .filter(el => el.scrollWidth > el.clientWidth + 1).map(el => el.className || el.tagName)""")
        assert not over, (device, where, over)

    async def evidence() -> tuple[str, str]:
        # Hovering a candle changes the price strip, so leave the chart first.
        await page.mouse.move(0, 0)
        return (await panel.inner_text(), await panel.locator(".v3-plot svg").evaluate("el => el.outerHTML"))

    async def at_start(where: str) -> None:
        # One closed candle, with no later signal, fill or P&L anywhere in the view.
        await expect(candles).to_have_count(1)
        await expect(panel.locator(".eval-nav")).to_contain_text("08:05:00 UTC")
        await expect(panel.locator("[data-level], [data-zone]")).to_have_count(0)
        await expect(panel.get_by_role("region", name="Decision journal").locator("tbody tr")).to_have_count(1)
        for label in ("Hypothetical entry", "Hypothetical exit"):
            await expect(decision(label)).to_have_text("No fill")
        for label, value in (
            ("Equity", "$50,000.00"), ("Floating P&L", "$0.00"), ("Realized P&L", "$0.00"), ("Planned loss", "Unavailable"),
        ):
            await expect(account(label)).to_have_text(value)
        await expect(panel).not_to_contain_text(re.compile(
            r"Buy accepted|Sell rejected|fill refused|synthetic-replay-(?!opening)"
            r"|Long observation|Short observation|Zone formation|49,9"
        ))
        for name, enabled in (
            ("First candle", False), ("Previous candle", False), ("Next candle", True), ("Latest candle", True),
        ):
            await expect(panel.get_by_role("button", name=name, exact=True)).to_be_enabled(enabled=enabled)
        await contained(where)

    # Independent expected equity, daily and overall room, and closed candles.
    missing = "Unavailable"
    cases = {
        "a": ("$49,980.00", "+$980.00", "+$1,980.00", 15),
        "b": ("$50,000.00", missing, missing, 6),
        "c": (missing, missing, missing, 14),
        "d": (missing, missing, missing, 15),
        "e": (missing, missing, missing, 15),
        "f": ("$50,000.00", "+$1,000.00", "+$2,000.00", 13),
        "g": ("$50,000.00", missing, missing, 14),
        "h": ("$50,000.00", missing, missing, 13),
        "i": ("$49,980.00", "+$980.00", "+$1,980.00", 15),
    }
    baseline = {}
    for run in range(2):
        if run:
            response = await page.reload()
            assert response and response.status == 200
        await open_view.click()
        await expect(selector).to_have_value("a")
        await expect(selector.locator("option")).to_have_count(len(cases))
        # Initial load, then reload from the late candle the first round ended on.
        await at_start("reload" if run else "initial load")
        if not run:
            await capture("initial")
        for name, (equity, day, total, count) in cases.items():
            if name != "a":
                # Selected from the previous run's latest candle.
                await selector.select_option(name)
                await at_start(f"selecting {name}")
            await expect(panel.locator(".lifecycle-run code")).to_have_text(f"synthetic-eurusd-replay.v{2 if name == 'f' else 1}.{name}")
            await press("Latest candle")
            await expect(candles).to_have_count(count)
            await expect(account("Equity")).to_have_text(equity)
            await expect(fact("Daily loss", "Headroom")).to_have_text(day)
            await expect(fact("Overall loss", "Headroom")).to_have_text(total)
            if name in {"b", "f", "g", "h"}:
                await expect(decision("Hypothetical entry")).to_have_text("No fill")
                await expect(panel.get_by_role("region", name="Entry fill")).to_contain_text("No entry fill recorded.")
                await expect(fact("Position", "State")).to_have_text("No position")
            if name == "f":
                await expect(panel).to_contain_text("legacy fixture, which predates short execution")
            if name == "h":
                await expect(panel.locator("h3[data-state]")).to_have_attribute("data-state", "geometry")
                await expect(panel.locator("[data-level]")).to_have_count(0)
                await expect(panel).to_contain_text("strict entry did not qualify")
            await contained(name)
            seen = await evidence()
            if run:
                assert seen == baseline[name], (device, name, "reload changed replay evidence")
            else:
                baseline[name] = seen
                await capture(f"run-{name}")
                await capture(f"run-{name}-journal", panel.get_by_role("region", name="Decision journal"))

    await selector.select_option("a")
    await at_start("selecting a from a late candle")
    await press("Latest candle")
    for label, value in (
        ("Hypothetical entry", "1.08578"), ("Conditional stop", "1.08478"), ("Conditional target", "1.08778"),
        ("Hypothetical exit", "1.08428"), ("Realized P&L", "−$20.00"),
    ):
        await expect(decision(label)).to_have_text(value)
    await expect(account("Planned loss")).to_have_text("$15.00")
    await capture("account", panel.get_by_role("region", name="Account at this step"))
    await capture("evidence", panel.locator(".lifecycle-stages"))
    await press("Previous candle")
    await expect(account("Equity")).to_have_text("$49,990.00")
    await expect(account("Floating P&L")).to_have_text("−$5.00")
    await expect(panel).not_to_contain_text(re.compile(r"1\.08428|49,980|replay-exit"))
    await capture("floating")
    await capture("floating-account", panel.get_by_role("region", name="Account at this step"))

    await press("First candle")
    prefixes = []
    for count in range(1, 16):
        if count > 1:
            await press("Next candle")
        await expect(candles).to_have_count(count)
        prefixes.append(await evidence())
        if count < 13:
            await expect(panel).not_to_contain_text(re.compile(r"1\.08478|Buy accepted"))
        if count < 14:
            await expect(panel).not_to_contain_text(re.compile(r"1\.08528|49,990|replay-entry"))
    await expect(panel.get_by_role("button", name="Next candle")).to_be_disabled()
    for count in range(14, 0, -1):
        await press("Previous candle")
        assert await evidence() == prefixes[count - 1], (device, count, "rewind changed replay evidence")
    await press("Latest candle")
    await panel.locator("[data-select='9']").click()
    await expect(candles).to_have_count(9)
    assert await evidence() == prefixes[8], (device, "chart selection changed replay evidence")
    await capture("candle-9")
    await press("Latest candle")
    await press("Inspect candle 13: Buy accepted")
    await expect(candles).to_have_count(13)
    await check_short(page, output, device)
    await page.get_by_role("button", name="Signal examples").click()
    await expect(page.locator("[data-signal-id]")).to_have_count(2)
    print(
        f"- {device} opened every replay run on its first candle and passed nine runs before and after reload, "
        "15 closed prefixes, rewind and chart selection."
    )


async def check_short(page: Page, output: Path, device: str) -> None:
    panel = page.get_by_role("region", name="Strategy replay")
    candles = panel.locator("[data-candle]")

    def fact(region: str, label: str) -> Locator:
        return panel.get_by_label(region, exact=True).locator(f"dt:text-is('{label}') + dd")

    async def press(name: str) -> None:
        await panel.get_by_role("button", name=name, exact=True).click()

    async def capture(name: str, target: Locator | None = None) -> None:
        await page.evaluate("document.fonts.ready")
        if target is not None:
            await target.evaluate("el => el.scrollIntoView({block: 'start'})")
        else:
            await page.locator("main").evaluate("el => el.scrollTop = 0")
        await page.screenshot(path=output / f"{device}-short-{name}.png", animations="disabled")

    async def evidence() -> tuple[str, str]:
        await page.mouse.move(0, 0)
        return (await panel.inner_text(), await panel.locator(".v3-plot svg").evaluate("el => el.outerHTML"))

    async def contained(where: str) -> None:
        over = await page.evaluate("""() => [document.documentElement, document.querySelector('main'),
            ...document.querySelectorAll('.unified, .v3-grid, .v3-replay, .v3-decision, .eval-limit, '
                + '.eval-history, .lifecycle-stage')]
            .filter(el => el.scrollWidth > el.clientWidth + 1).map(el => el.className || el.tagName)""")
        assert not over, (device, where, over)

    decision, account = "Decision at this step", "Account at this step"
    await panel.get_by_role("combobox", name="Run").select_option("i")
    await expect(candles).to_have_count(1)
    prefixes = []
    for count in range(1, 16):
        if count > 1:
            await press("Next candle")
        await expect(candles).to_have_count(count)
        prefixes.append(await evidence())
        await contained(f"short candle {count}")
        if count < 13:
            await expect(fact(decision, "Direction")).to_have_text("Unavailable")
            await expect(panel).not_to_contain_text(re.compile(r"1\.08554|Sell accepted"))
        if count < 14:
            await expect(panel).not_to_contain_text(re.compile(r"1\.08354|50,005|short-entry"))
        if count < 15:
            await expect(panel).not_to_contain_text(re.compile(r"1\.08604|49,980|short-exit"))
    for label, value in (
        ("Direction", "Short"), ("Hypothetical entry", "1.08454"), ("Conditional stop", "1.08554"),
        ("Conditional target", "1.08254"), ("Hypothetical exit", "1.08604"), ("Realized P&L", "−$20.00"),
    ):
        await expect(fact(decision, label)).to_have_text(value)
    for region, label, value in (
        (account, "Planned loss", "$15.00"), ("Costs and result", "Realized total loss", "$20.00"),
        ("Costs and result", "Loss beyond plan", "$5.00"), ("Position", "State", "Closed"),
        ("Entry fill", "Side", "Sell to open · at bid"), ("Exit fill", "Side", "Buy to close · at ask"),
    ):
        await expect(fact(region, label)).to_have_text(value)
    await capture("closed")
    await capture("account", panel.get_by_role("region", name=account))
    await capture("evidence", panel.locator(".lifecycle-stages"))
    await capture("journal", panel.get_by_role("region", name="Decision journal"))
    await press("Previous candle")
    for region, label, value in (
        (account, "Equity", "$50,005.00"), (account, "Floating P&L", "+$10.00"),
        ("Position", "State", "Open short"), ("Valuation quote", "Exit-side ask", "1.08354"),
    ):
        await expect(fact(region, label)).to_have_text(value)
    await capture("open")
    await capture("open-evidence", panel.locator(".lifecycle-stages"))
    await press("First candle")
    for count in range(2, 16):
        await press("Next candle")
    for count in range(14, 0, -1):
        await press("Previous candle")
        assert await evidence() == prefixes[count - 1], (device, count, "rewind changed short evidence")
    print(f"- {device} replayed the short run through 15 closed prefixes and back, with no future evidence.")


async def check_download(page: Page, output: Path, device: str) -> None:
    panel = page.get_by_role("region", name="Strategy replay")
    link = panel.get_by_role("link", name="Download report (JSON)")
    root = Path(__file__).resolve().parents[2]
    pine = re.search(r"^V3 blob ([0-9a-f]{40})$", (output / "revision.txt").read_text(), re.M)
    assert pine, "revision.txt records no V3 blob"

    async def fetch(run: str, back: int, candle: int) -> dict:
        await panel.get_by_role("combobox", name="Run").select_option(run)
        await panel.get_by_role("button", name="Latest candle").click()
        for _ in range(back):
            await panel.get_by_role("button", name="Previous candle").click()
        await expect(panel.locator("[data-candle]")).to_have_count(candle)
        async with page.expect_download() as pending:
            await link.click()
        download = await pending.value
        assert download.suggested_filename == f"synthetic-eurusd-replay.v1.{run}-candle-{candle}.json"
        target = output / f"report-{run}{candle}.json"
        body = (await download.path()).read_bytes()
        # The second viewport and the second load must reproduce the first bytes.
        if target.exists():
            assert target.read_bytes() == body, (device, run, candle, "report changed")
        target.write_bytes(body)
        report = json.loads(body)
        # The report must name the files and the Pine blob of the checked-out head.
        identity = report["identity"]
        assert identity["pineSource"]["gitBlob"] == pine[1] and identity["pineSource"]["ownerSource"] is None
        files = {**identity["producer"], **identity["reconstruction"], **identity["fixture"]["files"]}
        assert files and identity["fixture"]["id"] == report["run"]["id"]
        for name, digest in files.items():
            assert hashlib.sha256((root / name).read_bytes()).hexdigest() == digest, name
        return report

    terms = {"units": 10_000, "entry": "1.08578", "stop": "1.08478", "costsCents": 500}
    for _ in range(2):
        await page.reload()
        await page.get_by_role("button", name="Strategy replay", exact=True).click()
        a12, a13, a14, a15 = [await fetch("a", back, 15 - back) for back in (3, 2, 1, 0)]
        assert a12["plannedTrade"] is None
        assert a13["plannedTrade"] == terms and a13["hypotheticalFills"] == []
        assert a14["account"]["equityCents"] == 4_999_000
        assert a15["account"]["equityCents"] == 4_998_000 and a15["loss"]["realized"]["totalCents"] == 2000
        assert a15["headroom"]["daily"]["headroomCents"] == 98_000
        h = await fetch("h", 0, 13)
        assert h["plannedTrade"] is None and h["hypotheticalFills"] == [] and h["position"] == "none"
        assert "strict entry did not qualify" in h["refusedEvidence"][0]["reason"]
        e = await fetch("e", 0, 15)
        assert e["hypotheticalFills"][1]["commissionCents"] is None and e["account"]["equityCents"] is None
        c = await fetch("c", 0, 14)
        assert c["strategy"]["levelContact"]["result"] == "ambiguous" and c["account"]["equityCents"] is None
        i13, i14, i15 = [await fetch("i", back, 15 - back) for back in (2, 1, 0)]
        assert a15["direction"] == "long" and h["direction"] is None and h["quoteEvidence"] == []
        assert i13["direction"] == "short" and i13["hypotheticalFills"] == [] and i13["quoteEvidence"] == []
        assert i13["plannedTrade"] == {"units": 10_000, "entry": "1.08454", "stop": "1.08554", "costsCents": 500}
        assert i14["account"]["equityCents"] == 5_000_500 and i14["valuationQuote"]["ask"] == "1.08354"
        assert "bid" not in i14["valuationQuote"]
        assert i15["account"]["equityCents"] == 4_998_000 and i15["loss"]["realized"]["totalCents"] == 2000
        assert [q["pricedAt"] for q in i15["quoteEvidence"]] == ["bid", "ask", "ask"]
    box = await link.bounding_box()
    assert box and box["height"] >= 44 and box["x"] + box["width"] <= page.viewport_size["width"], (device, box)
    print(f"- {device} downloaded ten replay reports, byte-identical across reload and viewport.")


async def check_comparison(page: Page, output: Path, device: str) -> None:
    panel = page.get_by_role("region", name="Strategy replay")
    comparison = panel.get_by_role("region", name="Controlled cost comparison")
    link = comparison.get_by_role("link", name="Download comparison (JSON)")
    root = Path(__file__).resolve().parents[2]
    missing = "Unavailable"

    async def press(name: str) -> None:
        await panel.get_by_role("button", name=name, exact=True).click()

    async def shown(label: str, *values: str) -> None:
        row = comparison.get_by_role("row").filter(has=page.get_by_role("rowheader", name=label, exact=True))
        await expect(row.get_by_role("cell")).to_have_text(list(values))

    async def go(run: str, candle: int, latest: int) -> None:
        await panel.get_by_role("combobox", name="Run").select_option(run)
        await press("Latest candle")
        for _ in range(latest - candle):
            await press("Previous candle")
        await expect(panel.locator("[data-candle]")).to_have_count(candle)

    async def contained(where: str) -> None:
        over = await page.evaluate("""() => [document.documentElement, document.querySelector('main'),
            ...document.querySelectorAll('.eval-comparison, .eval-comparison table, .eval-comparison :is(th, td), '
                + '.unified-comparison-download a')]
            .filter(el => el.scrollWidth > el.clientWidth + 1).map(el => el.textContent)""")
        assert not over, (device, where, over)
        # A value that wraps has no overflow, so also require one line for each.
        wrapped = await comparison.locator("tbody td").evaluate_all("""cells => cells.filter(cell => {
            const range = document.createRange();
            range.selectNodeContents(cell);
            return new Set([...range.getClientRects()].map(rect => Math.round(rect.top))).size > 1;
        }).map(cell => cell.textContent)""")
        assert not wrapped, (device, where, wrapped)

    async def capture(name: str) -> None:
        await page.evaluate("document.fonts.ready")
        if device == "desktop":
            await comparison.screenshot(path=output / f"{device}-comparison-{name}.png", animations="disabled")
            return
        # The panel is taller than the phone and the page chrome is fixed, so shoot the page twice.
        for part, block, target in (("top", "start", comparison), ("end", "end", link)):
            await target.evaluate("(el, block) => el.scrollIntoView({block})", block)
            await page.screenshot(path=output / f"{device}-comparison-{name}-{part}.png", animations="disabled")

    async def fetch(run: str, candle: int, latest: int) -> dict:
        await go(run, candle, latest)
        async with page.expect_download() as pending:
            await link.click()
        download = await pending.value
        assert download.suggested_filename == f"synthetic-eurusd-replay.v1.{run}-candle-{candle}-cost-comparison.json"
        target = output / f"comparison-{run}{candle}.json"
        body = (await download.path()).read_bytes()
        if target.exists():
            assert target.read_bytes() == body, (device, run, candle, "comparison changed")
        target.write_bytes(body)
        report = json.loads(body)
        identity = report["identity"]
        for name, digest in {**identity["producer"], **identity["reconstruction"], **identity["fixture"]["files"]}.items():
            assert hashlib.sha256((root / name).read_bytes()).hexdigest() == digest, name
        return report

    for load in range(2):
        response = await page.reload()
        assert response and response.status == 200
        await page.get_by_role("button", name="Strategy replay", exact=True).click()
        for run in ("a", "i"):
            await go(run, 15, 15)
            for label, base, adverse, difference in (
                ("Starting balance", "$50,000.00", "$50,000.00", "$0.00"),
                ("Planned loss", "$15.00", "$15.00", "$0.00"),
                ("Gross loss", "$15.00", "$15.00", "$0.00"),
                ("Total commissions", "$5.00", "$10.00", "+$5.00"),
                ("Realized loss", "$20.00", "$25.00", "+$5.00"),
                ("Loss beyond plan", "$5.00", "$10.00", "+$5.00"),
                ("Equity", "$49,980.00", "$49,975.00", "\u2212$5.00"),
                ("Daily headroom", "+$980.00", "+$975.00", "\u2212$5.00"),
                ("Overall headroom", "+$1,980.00", "+$1,975.00", "\u2212$5.00"),
            ):
                await shown(label, base, adverse, difference)
            await contained(f"{run} closed")
            if not load:
                await capture(f"{run}-closed")
            await press("Previous candle")
            floating, equity, adverse_equity = (
                ("\u2212$5.00", "$49,990.00", "$49,985.00") if run == "a" else ("+$10.00", "$50,005.00", "$50,000.00"))
            await shown("Floating P&L", floating, floating, "$0.00")
            await shown("Equity", equity, adverse_equity, "\u2212$5.00")
            await shown("Exit commission still due", "$2.50", "$5.00", "+$2.50")
            await shown("Realized loss", missing, missing, missing)
            await contained(f"{run} open")
            if not load:
                await capture(f"{run}-open")
        for run in ("b", "f", "g", "h"):
            await go(run, *((6, 6) if run == "b" else (13, 13) if run in "fh" else (14, 14)))
            await shown("Total commissions", "$0.00", "$0.00", "$0.00")
            await shown("Balance", "$50,000.00", "$50,000.00", "$0.00")
        await go("e", 15, 15)
        for label in ("Equity", "Total commissions", "Realized loss", "Daily headroom", "Overall headroom"):
            await shown(label, missing, missing, missing)
        await contained("e")
        if not load:
            await capture("e-unavailable")
        # Forward through every candle of both trades, then back to the same text and bytes.
        for run in ("a", "i"):
            await go(run, 1, 15)
            seen = []
            for candle in range(1, 16):
                if candle > 1:
                    await press("Next candle")
                seen.append((await comparison.inner_text(), await link.get_attribute("href")))
                if candle < 15:
                    assert "49,975" not in seen[-1][0], (device, run, candle)
                await contained(f"{run} candle {candle}")
            for candle in range(14, 0, -1):
                await press("Previous candle")
                assert (await comparison.inner_text(), await link.get_attribute("href")) == seen[candle - 1], (
                    device, run, candle, "rewind changed the comparison")
        a14 = await fetch("a", 14, 15)
        a15 = await fetch("a", 15, 15)
        e15 = await fetch("e", 15, 15)
        i14 = await fetch("i", 14, 15)
        i15 = await fetch("i", 15, 15)
        assert [a14["adverse"]["equityCents"], i14["adverse"]["equityCents"]] == [4_998_500, 5_000_000]
        for report in (a15, i15):
            assert [report["baseline"]["equityCents"], report["adverse"]["equityCents"]] == [4_998_000, 4_997_500]
            assert report["difference"]["commissionsCents"] == 500 and report["difference"]["plannedLossCents"] == 0
        assert e15["adverse"]["equityCents"] is None and e15["difference"]["equityCents"] is None
        # Each side states its own completeness.
        clean = {"breachHistory": "no gap recorded", "firstGap": None, "firstRefusal": None}
        for report in (a14, a15, i14, i15):
            assert report["completeness"] == {"baseline": clean, "adverse": clean}
        missing_exit = {"at": "2025-01-15T09:12:00.000Z", "reason": "Exit fill evidence incomplete"}
        unknown = {"breachHistory": "unknown", "firstGap": missing_exit, "firstRefusal": None}
        assert e15["completeness"] == {"baseline": unknown, "adverse": unknown}
    box = await link.bounding_box()
    assert box and box["height"] >= 44 and box["x"] + box["width"] <= page.viewport_size["width"], (device, box)
    print(f"- {device} passed the cost comparison: runs A and I, rejected and missing evidence, rewind and reload.")


async def check_viewport(browser: Browser, output: Path, device: str, width: int, height: int) -> None:
    context = await browser.new_context(
        viewport={"width": width, "height": height}, is_mobile=device == "mobile",
        has_touch=device == "mobile", service_workers="block", reduced_motion="reduce",
    )
    violations: list[str] = []

    async def local_only(route: Route) -> None:
        request = route.request
        url = urlsplit(request.url)
        if (
            f"{url.scheme}://{url.netloc}" != ORIGIN
            or request.method != "GET"
            or request.resource_type not in {"document", "stylesheet", "script", "font", "image"}
        ):
            violations.append(f"unexpected {request.resource_type} request")
            await route.abort()
        else:
            await route.continue_()

    await context.route("**/*", local_only)
    page = await context.new_page()
    page.on("websocket", lambda _: violations.append("WebSocket"))
    page.on("pageerror", lambda error: violations.append(str(error)))
    page.on("console", lambda msg: violations.append(msg.text) if msg.type == "error" else None)
    response = await page.goto(ORIGIN)
    assert response and response.status == 200
    assert "connect-src 'none'" in response.headers["content-security-policy"]
    await check_signals(page, output, device)
    await check_zones(page, output, device)
    await check_evaluation(page, output, device)
    await check_lifecycle(page, output, device)
    await check_replay(page, output, device)
    await check_download(page, output, device)
    await check_comparison(page, output, device)
    assert not violations, violations
    await context.close()
    print(
        f"- {device} {width} × {height} passed all six filters, both inspectors, focus return, "
        "two deterministic reloads and the network checks."
    )


async def main(output: Path) -> None:
    check_reports(output)
    async with async_playwright() as playwright:
        client = await playwright.request.new_context(base_url=ORIGIN)
        for path in UNAVAILABLE:
            response = await client.get(path, max_redirects=0)
            assert response.status == 404, (path, response.status)
        await client.dispose()
        print(f"- All {len(UNAVAILABLE)} unavailable routes returned 404.")
        browser = await playwright.chromium.launch(channel="chrome", chromium_sandbox=True)
        print(f"- Chrome {browser.version} used loopback only.")
        await check_viewport(browser, output, "desktop", 1440, 920)
        await check_viewport(browser, output, "mobile", 375, 812)
        await browser.close()


if __name__ == "__main__":
    asyncio.run(main(Path(sys.argv[1])))
