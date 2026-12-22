#!/usr/bin/env python3
"""
Download product images from the catalog.

Tries requests first (fast), falls back to Playwright browser session
if Akamai CDN blocks direct downloads.

Usage:
  python scraper/download_images.py              # auto-detect method
  python scraper/download_images.py --playwright  # force Playwright
  python scraper/download_images.py --headed      # watch the browser
"""

import json
import time
import argparse
import sys
from pathlib import Path
from urllib.parse import urlparse

import requests

CATALOG = Path(__file__).parent.parent / "src" / "data" / "dawlance-catalog.json"
RAW_JSON = Path(__file__).parent / "raw" / "products.json"
FRONTEND_IMAGES = Path(__file__).parent.parent.parent / "frontend" / "public" / "assets" / "products"

HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
        "AppleWebKit/537.36 (KHTML, like Gecko) "
        "Chrome/131.0.0.0 Safari/537.36"
    ),
    "Accept": "image/webp,image/apng,image/*,*/*;q=0.8",
    "Referer": "https://www.dawlance.com.pk/",
}


def load_products():
    """Load from raw products.json (has imageUrl field)."""
    if not RAW_JSON.exists():
        print(f"Not found: {RAW_JSON}")
        sys.exit(1)
    with open(RAW_JSON, "r", encoding="utf-8") as f:
        return json.load(f)


def load_catalog():
    """Load the cleaned catalog."""
    if not CATALOG.exists():
        print(f"Not found: {CATALOG}")
        sys.exit(1)
    with open(CATALOG, "r", encoding="utf-8") as f:
        return json.load(f)


def build_image_map(raw_products, catalog):
    """Map slug → imageUrl from raw data, filtered to catalog slugs."""
    catalog_slugs = {p["slug"] for p in catalog}
    result = {}
    for p in raw_products:
        url = p.get("imageUrl")
        if not url:
            continue
        # Regenerate slug matching the cleanup logic
        slug = _slugify(clean_name(p["name"]))
        if slug in catalog_slugs:
            result[slug] = url
    return result


def _slugify(text):
    import re
    text = text.lower().strip()
    text = re.sub(r"[^\w\s-]", "", text)
    text = re.sub(r"[\s_]+", "-", text)
    text = re.sub(r"-+", "-", text)
    return text.strip("-")


CATEGORY_SUFFIXES = [
    "Double Door Refrigerator", "Single Door Refrigerator",
    "Multi Door Refrigerator", "No Frost Refrigerator", "Refrigerator",
    "Chest Freezer", "Vertical Freezer", "No Frost Vertical Freezer",
    "Twin Door Freezer", "Freezer",
    "Top Load Washing Machine", "Front Load Washing Machine", "Washing Machine",
    "Microwave Oven", "Split AC", "Air Conditioner",
    "Water Dispenser", "Room Air Cooler", "Air Cooler", "E-Cooking",
]


def clean_name(name):
    import re
    cleaned = name.strip()
    for suffix in CATEGORY_SUFFIXES:
        if cleaned.endswith(suffix):
            cleaned = cleaned[: -len(suffix)].strip()
            break
    cleaned = re.sub(r"^REF\s+", "", cleaned, flags=re.IGNORECASE).strip()
    return cleaned


def download_with_requests(image_map):
    """Try downloading with plain requests."""
    FRONTEND_IMAGES.mkdir(parents=True, exist_ok=True)
    session = requests.Session()
    session.headers.update(HEADERS)

    downloaded = 0
    failed = 0

    for slug, url in image_map.items():
        ext = Path(urlparse(url).path).suffix or ".webp"
        filepath = FRONTEND_IMAGES / f"{slug}{ext}"

        if filepath.exists() and filepath.stat().st_size > 1000:
            downloaded += 1
            continue

        try:
            r = session.get(url, timeout=20)
            if r.status_code == 200 and len(r.content) > 1000:
                filepath.write_bytes(r.content)
                downloaded += 1
            else:
                failed += 1
                if failed <= 3:
                    print(f"  [{r.status_code}] {url[:80]}")
                if failed == 3:
                    print(f"  ... (suppressing further errors)")
                if failed == 5:
                    print(f"\nToo many failures — CDN is blocking requests.")
                    print(f"Try: python scraper/download_images.py --playwright")
                    return downloaded, failed, True
        except Exception as e:
            failed += 1
            if failed <= 3:
                print(f"  Error: {e}")

        time.sleep(0.2)

    return downloaded, failed, False


def download_with_playwright(image_map, headed=False):
    """
    Download images by navigating the browser to each URL.
    Uses page.goto() (full browser navigation) instead of page.request.get()
    so Akamai sees a real browser request with all cookies and JS challenges solved.
    """
    from playwright.sync_api import sync_playwright
    from playwright._impl._errors import TimeoutError as PwTimeout

    FRONTEND_IMAGES.mkdir(parents=True, exist_ok=True)

    print("Starting Playwright browser...")

    with sync_playwright() as pw:
        browser = pw.chromium.launch(
            headless=not headed,
            args=[
                "--disable-blink-features=AutomationControlled",
                "--no-sandbox",
            ],
        )
        ctx = browser.new_context(
            user_agent=HEADERS["User-Agent"],
            accept_downloads=True,
        )
        ctx.add_init_script("""
            Object.defineProperty(navigator, 'webdriver', { get: () => undefined });
            Object.defineProperty(navigator, 'plugins', { get: () => [1,2,3] });
            Object.defineProperty(navigator, 'languages', { get: () => ['en-US','en'] });
            window.chrome = { runtime: {} };
        """)
        page = ctx.new_page()

        # Warm up — visit homepage so the browser picks up Akamai cookies
        print("  Warming up browser session (visit homepage)...")
        try:
            page.goto("https://www.dawlance.com.pk", timeout=30000, wait_until="domcontentloaded")
        except PwTimeout:
            print("  Homepage slow, continuing anyway...")
        time.sleep(3)

        # Now visit a product page to deepen the session
        print("  Visiting a product page to establish session...")
        try:
            page.goto("https://www.dawlance.com.pk/double-door-refrigerator",
                       timeout=30000, wait_until="domcontentloaded")
        except PwTimeout:
            print("  Product page slow, continuing anyway...")
        time.sleep(2)

        downloaded = 0
        failed = 0
        consecutive_fails = 0
        total = len(image_map)

        for i, (slug, url) in enumerate(image_map.items()):
            ext = Path(urlparse(url).path).suffix or ".webp"
            filepath = FRONTEND_IMAGES / f"{slug}{ext}"

            if filepath.exists() and filepath.stat().st_size > 1000:
                downloaded += 1
                consecutive_fails = 0
                continue

            try:
                # Navigate to the image URL — the browser handles Akamai
                # challenge cookies automatically
                resp = page.goto(url, timeout=15000, wait_until="commit")

                if resp and resp.ok:
                    body = resp.body()
                    if len(body) > 1000:
                        filepath.write_bytes(body)
                        downloaded += 1
                        consecutive_fails = 0
                    else:
                        failed += 1
                        consecutive_fails += 1
                else:
                    status = resp.status if resp else "no response"
                    failed += 1
                    consecutive_fails += 1
                    if failed <= 5:
                        print(f"  [{status}] {url[:80]}")
            except PwTimeout:
                failed += 1
                consecutive_fails += 1
            except Exception as e:
                failed += 1
                consecutive_fails += 1
                if failed <= 3:
                    print(f"  Error: {type(e).__name__}: {e}")

            if (i + 1) % 25 == 0:
                print(f"  [{i+1}/{total}] {downloaded} ok, {failed} failed")

            # If too many consecutive failures, pause and re-warm
            if consecutive_fails == 20:
                print("  20 consecutive failures — re-warming session...")
                try:
                    page.goto("https://www.dawlance.com.pk",
                               timeout=30000, wait_until="domcontentloaded")
                except PwTimeout:
                    pass
                time.sleep(5)
                consecutive_fails = 0

            time.sleep(0.4)

        browser.close()

    return downloaded, failed


def update_catalog(catalog):
    """Update catalog imageFilename fields based on what was downloaded."""
    for product in catalog:
        slug = product["slug"]
        for ext in (".webp", ".png", ".jpg", ".jpeg"):
            filepath = FRONTEND_IMAGES / f"{slug}{ext}"
            if filepath.exists() and filepath.stat().st_size > 1000:
                product["imageFilename"] = f"{slug}{ext}"
                break

    with open(CATALOG, "w", encoding="utf-8") as f:
        json.dump(catalog, f, indent=2, ensure_ascii=False)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--playwright", action="store_true", help="Use Playwright browser")
    parser.add_argument("--headed", action="store_true", help="Show browser window")
    args = parser.parse_args()

    raw_products = load_products()
    catalog = load_catalog()
    image_map = build_image_map(raw_products, catalog)

    to_download = {}
    for slug, url in image_map.items():
        exists = False
        for ext in (".webp", ".png", ".jpg", ".jpeg"):
            fp = FRONTEND_IMAGES / f"{slug}{ext}"
            if fp.exists() and fp.stat().st_size > 1000:
                exists = True
                break
        if not exists:
            to_download[slug] = url

    print(f"Catalog: {len(catalog)} products")
    print(f"With image URLs: {len(image_map)}")
    print(f"Already downloaded: {len(image_map) - len(to_download)}")
    print(f"To download: {len(to_download)}")
    print(f"Output: {FRONTEND_IMAGES}")
    print()

    if not to_download:
        print("All images already downloaded!")
        update_catalog(catalog)
        return

    if args.playwright or args.headed:
        downloaded, failed = download_with_playwright(to_download, headed=args.headed)
    else:
        print("Trying direct download (requests)...")
        downloaded, failed, needs_pw = download_with_requests(to_download)
        if needs_pw:
            print("\nFalling back to Playwright...")
            remaining = {s: u for s, u in to_download.items()
                        if not (FRONTEND_IMAGES / f"{s}{Path(urlparse(u).path).suffix or '.webp'}").exists()}
            d2, f2 = download_with_playwright(remaining)
            downloaded += d2
            failed = f2

    print(f"\nDone: {downloaded} downloaded, {failed} failed")

    update_catalog(catalog)
    print(f"Catalog updated with image filenames")


if __name__ == "__main__":
    main()
