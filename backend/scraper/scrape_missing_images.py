#!/usr/bin/env python3
"""
Visit product detail pages for the 42 products that had no image URL
in the initial scrape, extract their image URLs, and download them.

Usage:
  python scraper/scrape_missing_images.py --headed
"""

import json
import re
import time
import argparse
from pathlib import Path
from urllib.parse import urlparse

CATALOG = Path(__file__).parent.parent / "src" / "data" / "dawlance-catalog.json"
RAW_JSON = Path(__file__).parent / "raw" / "products.json"
FRONTEND_IMAGES = (
    Path(__file__).parent.parent.parent
    / "frontend" / "public" / "assets" / "products"
)

CATEGORY_SUFFIXES = [
    "Double Door Refrigerator", "Single Door Refrigerator",
    "Multi Door Refrigerator", "No Frost Refrigerator", "Refrigerator",
    "Chest Freezer", "Vertical Freezer", "No Frost Vertical Freezer",
    "Twin Door Freezer", "Freezer",
    "Refrigerators and Freezers",
    "Top Load Washing Machine", "Front Load Washing Machine", "Washing Machine",
    "Microwave Oven", "Split AC", "Air Conditioner",
    "Water Dispenser", "Room Air Cooler", "Air Cooler", "E-Cooking",
    "No Frost",
]


def slugify(text):
    text = text.lower().strip()
    text = re.sub(r"[^\w\s-]", "", text)
    text = re.sub(r"[\s_]+", "-", text)
    text = re.sub(r"-+", "-", text)
    return text.strip("-")


def clean_name(name):
    cleaned = name.strip()
    for suffix in CATEGORY_SUFFIXES:
        if cleaned.endswith(suffix):
            cleaned = cleaned[: -len(suffix)].strip()
            break
    cleaned = re.sub(r"^REF\s+", "", cleaned, flags=re.IGNORECASE).strip()
    return cleaned


def find_missing():
    """Find products that have a detail URL but no downloaded image."""
    with open(RAW_JSON, "r", encoding="utf-8") as f:
        raw = json.load(f)
    with open(CATALOG, "r", encoding="utf-8") as f:
        catalog = json.load(f)

    catalog_slugs = {p["slug"] for p in catalog}
    FRONTEND_IMAGES.mkdir(parents=True, exist_ok=True)

    missing = []
    for p in raw:
        if not p.get("url"):
            continue
        slug = slugify(clean_name(p["name"]))
        if slug not in catalog_slugs:
            continue

        has_file = False
        for ext in (".webp", ".png", ".jpg", ".jpeg"):
            fp = FRONTEND_IMAGES / f"{slug}{ext}"
            if fp.exists() and fp.stat().st_size > 1000:
                has_file = True
                break
        if not has_file:
            missing.append({"slug": slug, "name": p["name"], "url": p["url"]})

    return missing


def scrape_and_download(missing, headed=False):
    from playwright.sync_api import sync_playwright
    from playwright._impl._errors import TimeoutError as PwTimeout

    print(f"Will visit {len(missing)} product pages to find images.\n")

    with sync_playwright() as pw:
        browser = pw.chromium.launch(
            headless=not headed,
            args=["--disable-blink-features=AutomationControlled", "--no-sandbox"],
        )
        ctx = browser.new_context(
            user_agent=(
                "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
                "AppleWebKit/537.36 (KHTML, like Gecko) "
                "Chrome/131.0.0.0 Safari/537.36"
            ),
        )
        ctx.add_init_script("""
            Object.defineProperty(navigator, 'webdriver', { get: () => undefined });
            Object.defineProperty(navigator, 'plugins', { get: () => [1,2,3] });
            Object.defineProperty(navigator, 'languages', { get: () => ['en-US','en'] });
            window.chrome = { runtime: {} };
        """)
        page = ctx.new_page()

        # Warm up
        print("Warming up browser...")
        try:
            page.goto("https://www.dawlance.com.pk", timeout=30000,
                       wait_until="domcontentloaded")
        except PwTimeout:
            print("  Homepage slow, continuing...")
        time.sleep(3)

        downloaded = 0
        failed = 0
        no_image = 0
        found_urls = {}

        for i, item in enumerate(missing):
            slug = item["slug"]
            detail_url = item["url"]

            print(f"  [{i+1}/{len(missing)}] {item['name'][:60]}")

            try:
                page.goto(detail_url, timeout=20000, wait_until="domcontentloaded")
                time.sleep(1.5)

                # Try multiple selectors to find the main product image
                img_url = None
                selectors = [
                    # Hybris product detail image
                    ".product-gallery img",
                    ".product-image img",
                    ".productImagePrimaryContainer img",
                    "#product-image img",
                    ".carousel-inner img",
                    ".slick-slide img",
                    # Generic large image
                    "img.product-img",
                    "img.primary-image",
                    # Any large image in the main content
                    ".product-details img",
                    "main img",
                    ".pdp img",
                    # Fallback: biggest image on the page
                    "img[src*='/media/']",
                    "img[src*='product']",
                ]

                for sel in selectors:
                    try:
                        el = page.query_selector(sel)
                        if el:
                            src = (
                                el.get_attribute("data-zoom-image")
                                or el.get_attribute("data-src")
                                or el.get_attribute("src")
                            )
                            if src and "/media/" in src and "logo" not in src.lower():
                                if src.startswith("//"):
                                    src = "https:" + src
                                elif src.startswith("/"):
                                    src = "https://www.dawlance.com.pk" + src
                                img_url = src
                                break
                    except Exception:
                        continue

                # If selectors didn't work, try JavaScript to find all images
                if not img_url:
                    img_url = page.evaluate("""() => {
                        const imgs = Array.from(document.querySelectorAll('img'));
                        const product = imgs.filter(i => {
                            const src = i.src || i.dataset.src || '';
                            return src.includes('/media/') &&
                                   !src.includes('logo') &&
                                   !src.includes('icon') &&
                                   !src.includes('banner') &&
                                   i.naturalWidth > 100;
                        });
                        if (product.length > 0) {
                            return product[0].dataset.zoomImage ||
                                   product[0].dataset.src ||
                                   product[0].src;
                        }
                        return null;
                    }""")

                if not img_url:
                    print(f"    No image found on page")
                    no_image += 1
                    continue

                found_urls[slug] = img_url

                # Navigate to the image URL to download it
                ext = Path(urlparse(img_url).path).suffix or ".png"
                filepath = FRONTEND_IMAGES / f"{slug}{ext}"

                try:
                    resp = page.goto(img_url, timeout=15000, wait_until="commit")
                    if resp and resp.ok:
                        body = resp.body()
                        if len(body) > 1000:
                            filepath.write_bytes(body)
                            downloaded += 1
                            print(f"    Downloaded! ({len(body)} bytes)")
                        else:
                            print(f"    Too small ({len(body)} bytes)")
                            failed += 1
                    else:
                        status = resp.status if resp else "no resp"
                        print(f"    Download failed [{status}]")
                        failed += 1
                except PwTimeout:
                    print(f"    Download timed out")
                    failed += 1

            except PwTimeout:
                print(f"    Page timed out")
                failed += 1
            except Exception as e:
                print(f"    Error: {type(e).__name__}: {e}")
                failed += 1

            time.sleep(0.5)

        browser.close()

    # Save found URLs back into raw JSON for future runs
    if found_urls:
        with open(RAW_JSON, "r", encoding="utf-8") as f:
            raw = json.load(f)
        updated = 0
        for p in raw:
            slug = slugify(clean_name(p["name"]))
            if slug in found_urls and not p.get("imageUrl"):
                p["imageUrl"] = found_urls[slug]
                updated += 1
        with open(RAW_JSON, "w", encoding="utf-8") as f:
            json.dump(raw, f, indent=2, ensure_ascii=False)
        print(f"\nUpdated {updated} image URLs in raw/products.json")

    return downloaded, failed, no_image


def update_catalog():
    """Update catalog imageFilename fields."""
    with open(CATALOG, "r", encoding="utf-8") as f:
        catalog = json.load(f)

    updated = 0
    for product in catalog:
        if product.get("imageFilename"):
            continue
        slug = product["slug"]
        for ext in (".webp", ".png", ".jpg", ".jpeg"):
            filepath = FRONTEND_IMAGES / f"{slug}{ext}"
            if filepath.exists() and filepath.stat().st_size > 1000:
                product["imageFilename"] = f"{slug}{ext}"
                updated += 1
                break

    with open(CATALOG, "w", encoding="utf-8") as f:
        json.dump(catalog, f, indent=2, ensure_ascii=False)
    print(f"Updated {updated} image filenames in catalog")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--headed", action="store_true", help="Show browser window")
    args = parser.parse_args()

    missing = find_missing()
    print(f"Found {len(missing)} products without images\n")

    if not missing:
        print("All products have images!")
        return

    downloaded, failed, no_image = scrape_and_download(missing, headed=args.headed)
    print(f"\nDone: {downloaded} downloaded, {failed} failed, {no_image} no image on page")

    update_catalog()


if __name__ == "__main__":
    main()
