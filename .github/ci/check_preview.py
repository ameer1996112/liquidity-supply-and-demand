"""Exercise the built synthetic preview inside the CI network namespace."""

import asyncio
import re
import sys
from pathlib import Path
from urllib.parse import urlsplit
from xml.etree import ElementTree

from playwright.async_api import Browser, Page, Route, async_playwright, expect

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
