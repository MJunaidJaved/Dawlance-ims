#!/usr/bin/env python3
"""
Process raw scraped data into a clean catalog + download images.

Fixes:
  - Concatenated dual prices → take discounted (second) price
  - Names with subcategory appended → strip suffix
  - productCode = "Coupon Code" → extract from URL
  - Downloads images via Playwright browser session (bypasses Akamai 403)

Usage:
  python scraper/process_catalog.py                # clean data + download images
  python scraper/process_catalog.py --skip-images  # clean data only
  python scraper/process_catalog.py --headed       # watch the browser
"""

import json
import re
import sys
import time
import argparse
from pathlib import Path
from urllib.parse import urlparse

RAW_JSON = Path(__file__).parent / "raw" / "products.json"
CATALOG_OUT = Path(__file__).parent.parent / "src" / "data" / "dawlance-catalog.json"
IMAGES_OUT = Path(__file__).parent.parent.parent / "frontend" / "public" / "assets" / "products"
SCRAPER_IMAGES = Path(__file__).parent / "raw" / "images"


# ─── Name cleanup ────────────────────────────────────────────────────────────

CATEGORY_SUFFIXES = [
    "Refrigerators and Freezers",
    "Double Door Refrigerator",
    "Single Door Refrigerator",
    "Multi Door Refrigerator",
    "No Frost Refrigerator",
    "Refrigerator",
    "No Frost Vertical Freezer",
    "Chest Freezer",
    "Vertical Freezer",
    "Twin Door Freezer",
    "No Frost",
    "Freezer",
    "Top Load Washing Machine",
    "Front Load Washing Machine",
    "Washing Machine",
    "Microwave Oven",
    "Split AC",
    "Air Conditioner",
    "Water Dispenser",
    "Room Air Cooler",
    "Air Cooler",
    "E-Cooking",
]


def clean_name(name):
    """Strip the concatenated category suffix from product names."""
    cleaned = name.strip()
    for suffix in CATEGORY_SUFFIXES:
        if cleaned.endswith(suffix):
            cleaned = cleaned[: -len(suffix)].strip()
            break
    # Remove leading "REF " prefix if present (redundant with category)
    cleaned = re.sub(r"^REF\s+", "", cleaned, flags=re.IGNORECASE).strip()
    return cleaned


# ─── Price parsing ───────────────────────────────────────────────────────────

def parse_dual_price(display):
    """
    Parse concatenated dual price like 'Rs 93,500.00Rs 92,000.00'.
    Returns (original_paisa, discounted_paisa).
    The discounted (second) price is what the customer pays.
    """
    if not display:
        return None, None

    # Find all price values
    prices = re.findall(r"[\d,]+(?:\.\d{2})?", display)
    if not prices:
        return None, None

    parsed = []
    for p in prices:
        digits = p.replace(",", "").replace(".", "")
        # If it had .00 at end, the value was in rupees with decimals
        if "." in p:
            rupees = float(p.replace(",", ""))
            parsed.append(int(rupees * 100))
        else:
            parsed.append(int(digits) * 100)

    if len(parsed) >= 2:
        return parsed[0], parsed[1]  # original, discounted
    elif len(parsed) == 1:
        return parsed[0], parsed[0]
    return None, None


# ─── Product code extraction ────────────────────────────────────────────────

def extract_product_code(url, name):
    """
    Extract a unique model code from the URL slug.
    Uses the full slug minus the category suffix, since different color
    variants of the same base model have different URL slugs.
    """
    path = urlparse(url).path
    slug = path.rstrip("/").split("/")[-1]

    # Strip common category suffixes from the slug
    for suffix in (
        "-refrigerators-and-freezers", "-refrigerators", "-freezers",
        "-automatic-washing-machines", "-washing-machines",
        "-microwave-ovens", "-air-conditioners", "-water-dispensers",
        "-air-coolers", "-e-cooking",
    ):
        if slug.endswith(suffix):
            slug = slug[: -len(suffix)]
            break

    # Format: uppercase, hyphens to spaces
    return slug.upper().replace("-", " ").strip()


# ─── Slug generation ─────────────────────────────────────────────────────────

def slugify(text):
    text = text.lower().strip()
    text = re.sub(r"[^\w\s-]", "", text)
    text = re.sub(r"[\s_]+", "-", text)
    text = re.sub(r"-+", "-", text)
    return text.strip("-")


# ─── Image download via Playwright ───────────────────────────────────────────

def download_images_playwright(products, headed=False):
    """Download product images using a real browser to bypass Akamai."""
    from playwright.sync_api import sync_playwright

    to_download = [p for p in products if p.get("imageUrl") and not p.get("imageFilename")]
    if not to_download:
        print("No images to download")
        return

    IMAGES_OUT.mkdir(parents=True, exist_ok=True)

    print(f"Downloading {len(to_download)} images via Playwright...")

    with sync_playwright() as pw:
        browser = pw.chromium.launch(
            headless=not headed,
            args=["--disable-blink-features=AutomationControlled"],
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
        """)
        page = ctx.new_page()

        # Warm up with homepage
        page.goto("https://www.dawlance.com.pk", timeout=30000, wait_until="domcontentloaded")
        time.sleep(2)

        downloaded = 0
        failed = 0
        for i, product in enumerate(to_download):
            image_url = product["imageUrl"]
            slug = product["slug"]
            ext = Path(urlparse(image_url).path).suffix or ".webp"
            filename = f"{slug}{ext}"
            filepath = IMAGES_OUT / filename

            if filepath.exists() and filepath.stat().st_size > 1000:
                product["imageFilename"] = filename
                downloaded += 1
                continue

            try:
                resp = page.request.get(image_url, timeout=15000)
                if resp.ok and len(resp.body()) > 1000:
                    filepath.write_bytes(resp.body())
                    product["imageFilename"] = filename
                    downloaded += 1
                else:
                    failed += 1
                    if i < 3:
                        print(f"  [{resp.status}] {image_url[:80]}")
            except Exception as e:
                failed += 1
                if i < 3:
                    print(f"  Error: {e}")

            if (i + 1) % 25 == 0:
                print(f"  Progress: {i+1}/{len(to_download)} ({downloaded} ok, {failed} failed)")

            time.sleep(0.3)

        browser.close()

    print(f"  Done: {downloaded} downloaded, {failed} failed")


# ─── Main ────────────────────────────────────────────────────────────────────

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--skip-images", action="store_true")
    parser.add_argument("--headed", action="store_true")
    args = parser.parse_args()

    if not RAW_JSON.exists():
        print(f"Raw data not found: {RAW_JSON}")
        sys.exit(1)

    with open(RAW_JSON, "r", encoding="utf-8") as f:
        raw = json.load(f)

    print(f"Processing {len(raw)} raw products...")

    products = []
    seen_slugs = set()

    for p in raw:
        name = clean_name(p["name"])
        original_paisa, discounted_paisa = parse_dual_price(p.get("priceDisplay"))
        code = extract_product_code(p["url"], name)
        slug = slugify(name)

        # Dedupe by slug
        if slug in seen_slugs:
            # Append code to make unique
            slug = slugify(f"{name}-{code}")
        if slug in seen_slugs:
            continue
        seen_slugs.add(slug)

        product = {
            "name": name,
            "productCode": code,
            "slug": slug,
            "category": p["category"],
            "subcategory": p["subcategory"],
            "pricePaisa": discounted_paisa or original_paisa,
            "originalPricePaisa": original_paisa if original_paisa != discounted_paisa else None,
            "imageUrl": p.get("imageUrl"),
            "imageFilename": None,
            "inStock": p.get("inStock", True),
            "specs": p.get("specs", {}),
            "sourceUrl": p["url"],
        }
        products.append(product)

    print(f"Cleaned: {len(products)} unique products")

    # Stats
    with_price = sum(1 for p in products if p["pricePaisa"])
    with_specs = sum(1 for p in products if p["specs"])
    with_image = sum(1 for p in products if p["imageUrl"])
    print(f"  With price: {with_price}")
    print(f"  With specs: {with_specs}")
    print(f"  With imageUrl: {with_image}")

    # Download images
    if not args.skip_images:
        download_images_playwright(products, headed=args.headed)

    # Save catalog
    CATALOG_OUT.parent.mkdir(parents=True, exist_ok=True)
    catalog_entries = []
    for p in products:
        entry = {
            "name": p["name"],
            "productCode": p["productCode"],
            "slug": p["slug"],
            "category": p["category"],
            "subcategory": p["subcategory"],
            "pricePaisa": p["pricePaisa"],
            "originalPricePaisa": p["originalPricePaisa"],
            "imageFilename": p["imageFilename"],
            "inStock": p["inStock"],
            "specs": p["specs"],
        }
        catalog_entries.append(entry)

    with open(CATALOG_OUT, "w", encoding="utf-8") as f:
        json.dump(catalog_entries, f, indent=2, ensure_ascii=False)

    print(f"\nCatalog written: {CATALOG_OUT}")
    print(f"  {len(catalog_entries)} products")
    img_count = sum(1 for e in catalog_entries if e["imageFilename"])
    print(f"  {img_count} with downloaded images")


if __name__ == "__main__":
    main()
