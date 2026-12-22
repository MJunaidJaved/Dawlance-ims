#!/usr/bin/env python3
"""
Dawlance Product Catalog Scraper
=================================
Scrapes ALL Dawlance products from dawlance.com.pk using Playwright
(real browser) to bypass Akamai CDN bot detection.

Output:
  scraper/raw/products.json                    — Full product catalog
  scraper/raw/images/{category}/{slug}.webp    — Product images

Install:
  pip install playwright requests beautifulsoup4 lxml
  python -m playwright install chromium

Run:
  cd backend
  python scraper/dawlance_scraper.py
  python scraper/dawlance_scraper.py --headed   # debug: watch the browser
  python scraper/dawlance_scraper.py --skip-images  # skip image download
"""

import json
import os
import re
import sys
import time
import hashlib
import argparse
from pathlib import Path
from urllib.parse import urljoin, urlparse

import requests
from bs4 import BeautifulSoup
from playwright.sync_api import sync_playwright, TimeoutError as PwTimeout

# ─── Configuration ───────────────────────────────────────────────────────────

BASE_URL = "https://www.dawlance.com.pk"
OUTPUT_DIR = Path(__file__).parent / "raw"
IMAGES_DIR = OUTPUT_DIR / "images"
PRODUCTS_JSON = OUTPUT_DIR / "products.json"

PAGE_LOAD_TIMEOUT = 60_000     # ms — Hybris pages can be slow
NETWORK_IDLE_TIMEOUT = 15_000  # ms — wait for AJAX to settle
REQUEST_DELAY = 2.0            # seconds between page navigations
IMAGE_DELAY = 0.3              # seconds between image downloads
MAX_RETRIES = 3

# ─── Category URLs ───────────────────────────────────────────────────────────

LEAF_CATEGORIES = [
    # Refrigerators
    {"url": "/double-door-refrigerator", "category": "Refrigerators", "subcategory": "Double Door"},
    {"url": "/single-door-refrigerator", "category": "Refrigerators", "subcategory": "Single Door"},
    {"url": "/multi-door-refrigerator", "category": "Refrigerators", "subcategory": "Multi Door"},
    {"url": "/PrimaLineNoFrost", "category": "Refrigerators", "subcategory": "No Frost"},

    # Freezers
    {"url": "/freezer", "category": "Freezers", "subcategory": "Chest Freezer"},
    {"url": "/vertical-freezer", "category": "Freezers", "subcategory": "Vertical Freezer"},
    {"url": "/no-frost-vertical-freezer", "category": "Freezers", "subcategory": "No Frost Vertical"},
    {"url": "/twin-door-freezer", "category": "Freezers", "subcategory": "Twin Door Freezer"},

    # Washing Machines
    {"url": "/top-load-washing-machine", "category": "Washing Machines", "subcategory": "Top Load"},
    {"url": "/front-load-washing-machine", "category": "Washing Machines", "subcategory": "Front Load"},

    # Microwave Ovens
    {"url": "/microwave-oven", "category": "Microwave Ovens", "subcategory": "Microwave Oven"},

    # Air Conditioners
    {"url": "/split-air-conditioner", "category": "Air Conditioners", "subcategory": "Split AC"},

    # Water Dispensers
    {"url": "/water-dispenser", "category": "Water Dispensers", "subcategory": "Water Dispenser"},

    # Room Coolers / Air Coolers
    {"url": "/room-air-cooler", "category": "Air Coolers", "subcategory": "Room Air Cooler"},

    # E-cooking
    {"url": "/e-cooking", "category": "E-Cooking", "subcategory": "E-Cooking"},
]


# ─── Browser helpers ─────────────────────────────────────────────────────────

def launch_browser(pw, headed=False):
    browser = pw.chromium.launch(
        headless=not headed,
        args=[
            "--disable-blink-features=AutomationControlled",
            "--no-sandbox",
            "--disable-dev-shm-usage",
        ],
    )
    ctx = browser.new_context(
        viewport={"width": 1920, "height": 1080},
        user_agent=(
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
            "AppleWebKit/537.36 (KHTML, like Gecko) "
            "Chrome/131.0.0.0 Safari/537.36"
        ),
        locale="en-US",
    )
    ctx.add_init_script("""
        Object.defineProperty(navigator, 'webdriver', { get: () => undefined });
        Object.defineProperty(navigator, 'plugins', {
            get: () => [1, 2, 3, 4, 5]
        });
        Object.defineProperty(navigator, 'languages', {
            get: () => ['en-US', 'en']
        });
        window.chrome = { runtime: {} };
    """)
    return browser, ctx


def navigate(page, url, retries=MAX_RETRIES):
    """Navigate with retries, waiting for network idle."""
    for attempt in range(retries):
        try:
            page.goto(url, timeout=PAGE_LOAD_TIMEOUT, wait_until="domcontentloaded")
            page.wait_for_load_state("networkidle", timeout=NETWORK_IDLE_TIMEOUT)
            return True
        except PwTimeout:
            if attempt < retries - 1:
                print(f"  Timeout on {url}, retry {attempt + 2}/{retries}")
                time.sleep(REQUEST_DELAY)
            else:
                print(f"  FAILED after {retries} attempts: {url}")
                return False
    return False


# ─── Parsing ─────────────────────────────────────────────────────────────────

def slugify(text):
    text = text.lower().strip()
    text = re.sub(r"[^\w\s-]", "", text)
    text = re.sub(r"[\s_]+", "-", text)
    text = re.sub(r"-+", "-", text)
    return text.strip("-")


def parse_price(text):
    """Extract integer paisa from price text like 'Rs. 123,456'."""
    if not text:
        return None
    digits = re.sub(r"[^\d]", "", text)
    if not digits:
        return None
    return int(digits) * 100  # PKR → paisa


def extract_products_from_page(html, category, subcategory):
    """
    Parse product listings from rendered HTML.
    SAP Hybris uses several possible structures — we try them all.
    """
    soup = BeautifulSoup(html, "lxml")
    products = []

    # ─── Strategy 1: Hybris product grid (.product-item, .product-listing) ───
    cards = soup.select(".product-item, .product__listing--item, .product-tile")
    if not cards:
        # Strategy 2: Common e-commerce patterns
        cards = soup.select("[class*='product-card'], [class*='productCard'], [class*='product_card']")
    if not cards:
        # Strategy 3: Look for links to /p/ pattern (Hybris product detail URLs)
        cards = soup.select("a[href*='/p/']")
        if cards:
            # Dedupe by href
            seen = set()
            unique = []
            for a in cards:
                href = a.get("href", "")
                if href not in seen:
                    seen.add(href)
                    unique.append(a)
            cards = unique

    if cards:
        products = _parse_product_cards(cards, category, subcategory)

    # ─── Strategy 4: Fallback — find all product-like links ──────────────
    if not products:
        products = _parse_product_links_fallback(soup, category, subcategory)

    # ─── Strategy 5: JSON-LD structured data ─────────────────────────────
    if not products:
        products = _parse_jsonld(soup, category, subcategory)

    return products


def _parse_product_cards(cards, category, subcategory):
    products = []
    for card in cards:
        name = None
        url = None
        price_text = None
        image_url = None

        # Find product name
        name_el = (
            card.select_one(".product-item__name, .product-tile__name, h3, h4, .name")
            or card.select_one("[class*='name'], [class*='title']")
        )
        if name_el:
            name = name_el.get_text(strip=True)

        # Find product URL
        link = card if card.name == "a" else card.select_one("a[href]")
        if link:
            url = link.get("href", "")
            if url and not url.startswith("http"):
                url = BASE_URL + url
            # Try to extract name from link text if we don't have it
            if not name and link.get_text(strip=True):
                name = link.get_text(strip=True)

        # Find price
        price_el = card.select_one(
            ".product-item__price, .price, [class*='price'], .product-tile__price"
        )
        if price_el:
            price_text = price_el.get_text(strip=True)

        # Find image
        img = card.select_one("img[src], img[data-src], img[data-lazy]")
        if img:
            image_url = img.get("data-src") or img.get("data-lazy") or img.get("src")
            if image_url and not image_url.startswith("http"):
                image_url = BASE_URL + image_url

        if name and url:
            products.append({
                "name": name,
                "url": url,
                "category": category,
                "subcategory": subcategory,
                "pricePaisa": parse_price(price_text),
                "priceDisplay": price_text,
                "imageUrl": image_url,
                "slug": slugify(name),
            })

    return products


def _parse_product_links_fallback(soup, category, subcategory):
    """Find product links by URL pattern."""
    products = []
    seen = set()

    for a in soup.find_all("a", href=True):
        href = a["href"]
        # Hybris product URLs: /Category/SubCategory/ProductName/p/MODELCODE
        if "/p/" in href and href not in seen:
            seen.add(href)
            full_url = href if href.startswith("http") else BASE_URL + href
            name = a.get_text(strip=True) or href.split("/p/")[-1]
            img = a.select_one("img")
            image_url = None
            if img:
                image_url = img.get("data-src") or img.get("src")
                if image_url and not image_url.startswith("http"):
                    image_url = BASE_URL + image_url

            products.append({
                "name": name,
                "url": full_url,
                "category": category,
                "subcategory": subcategory,
                "pricePaisa": None,
                "priceDisplay": None,
                "imageUrl": image_url,
                "slug": slugify(name),
            })

    return products


def _parse_jsonld(soup, category, subcategory):
    """Extract products from JSON-LD structured data if present."""
    products = []
    for script in soup.select('script[type="application/ld+json"]'):
        try:
            data = json.loads(script.string or "")
        except (json.JSONDecodeError, TypeError):
            continue

        items = []
        if isinstance(data, list):
            items = data
        elif isinstance(data, dict):
            if data.get("@type") == "Product":
                items = [data]
            elif data.get("@type") == "ItemList":
                items = data.get("itemListElement", [])

        for item in items:
            if isinstance(item, dict) and item.get("@type") == "ListItem":
                item = item.get("item", item)
            if not isinstance(item, dict):
                continue

            name = item.get("name")
            url = item.get("url", "")
            if not name:
                continue

            price_val = None
            offers = item.get("offers", {})
            if isinstance(offers, dict):
                p = offers.get("price")
                if p:
                    try:
                        price_val = int(float(p) * 100)
                    except (ValueError, TypeError):
                        pass

            image_url = item.get("image")
            if isinstance(image_url, list):
                image_url = image_url[0] if image_url else None

            products.append({
                "name": name,
                "url": url if url.startswith("http") else BASE_URL + url,
                "category": category,
                "subcategory": subcategory,
                "pricePaisa": price_val,
                "priceDisplay": f"Rs. {price_val // 100:,}" if price_val else None,
                "imageUrl": image_url,
                "slug": slugify(name),
            })

    return products


# ─── Product detail page ─────────────────────────────────────────────────────

def scrape_product_detail(page, product):
    """Visit a product detail page to get specs and high-res image."""
    if not navigate(page, product["url"]):
        return product

    html = page.content()
    soup = BeautifulSoup(html, "lxml")

    # Extract specs table
    specs = {}
    for row in soup.select(".product-classifications tr, .specifications tr, table tr"):
        cells = row.select("td, th")
        if len(cells) >= 2:
            key = cells[0].get_text(strip=True)
            val = cells[1].get_text(strip=True)
            if key and val:
                specs[key] = val

    # Also try dl/dt/dd pattern
    if not specs:
        for dl in soup.select("dl, .specs-list, .product-specs"):
            dts = dl.select("dt, .spec-name, .label")
            dds = dl.select("dd, .spec-value, .value")
            for dt, dd in zip(dts, dds):
                k = dt.get_text(strip=True)
                v = dd.get_text(strip=True)
                if k and v:
                    specs[k] = v

    product["specs"] = specs

    # Try to extract model/product code from the page
    code_el = soup.select_one(
        ".product-code, [class*='code'], [class*='model'], .product-info__code"
    )
    if code_el:
        code_text = code_el.get_text(strip=True).replace("Product Code:", "").strip()
        if code_text:
            product["productCode"] = code_text

    # If no product code, try to extract from URL (/p/CODE)
    if "productCode" not in product:
        m = re.search(r"/p/([^/?#]+)", product["url"])
        if m:
            product["productCode"] = m.group(1)

    # High-res image
    hero_img = soup.select_one(
        ".product-image img, .gallery-image img, .product__image img, "
        "[class*='hero'] img, [class*='gallery'] img, .zoom-image img"
    )
    if hero_img:
        big_src = hero_img.get("data-zoom-src") or hero_img.get("data-src") or hero_img.get("src")
        if big_src:
            if not big_src.startswith("http"):
                big_src = BASE_URL + big_src
            product["imageUrl"] = big_src

    # Extract price if we didn't get it from the listing
    if not product.get("pricePaisa"):
        price_el = soup.select_one(".product-price, .price, [class*='price']")
        if price_el:
            product["pricePaisa"] = parse_price(price_el.get_text())
            product["priceDisplay"] = price_el.get_text(strip=True)

    # Stock status
    stock_el = soup.select_one(
        ".stock, [class*='stock'], [class*='availability'], .product-availability"
    )
    if stock_el:
        stock_text = stock_el.get_text(strip=True).lower()
        product["inStock"] = "out of stock" not in stock_text
    else:
        product["inStock"] = True  # assume in stock if no indicator

    time.sleep(REQUEST_DELAY)
    return product


# ─── Image download ──────────────────────────────────────────────────────────

def download_image(product, session):
    """Download the product's main image."""
    image_url = product.get("imageUrl")
    if not image_url:
        return None

    cat_slug = slugify(product["category"])
    prod_slug = product["slug"]
    cat_dir = IMAGES_DIR / cat_slug
    cat_dir.mkdir(parents=True, exist_ok=True)

    ext = ".webp"
    parsed = urlparse(image_url)
    path_ext = Path(parsed.path).suffix.lower()
    if path_ext in (".jpg", ".jpeg", ".png", ".webp", ".gif"):
        ext = path_ext

    filename = f"{prod_slug}{ext}"
    filepath = cat_dir / filename

    if filepath.exists() and filepath.stat().st_size > 0:
        product["imageFilename"] = f"{cat_slug}/{filename}"
        return filepath

    for attempt in range(MAX_RETRIES):
        try:
            r = session.get(image_url, timeout=30)
            if r.status_code == 200 and len(r.content) > 1000:
                filepath.write_bytes(r.content)
                product["imageFilename"] = f"{cat_slug}/{filename}"
                time.sleep(IMAGE_DELAY)
                return filepath
            else:
                print(f"    Image {r.status_code} ({len(r.content)}B): {image_url}")
        except Exception as e:
            if attempt < MAX_RETRIES - 1:
                time.sleep(1)
            else:
                print(f"    Image download failed: {e}")

    return None


# ─── Main ────────────────────────────────────────────────────────────────────

def main():
    parser = argparse.ArgumentParser(description="Scrape Dawlance product catalog")
    parser.add_argument("--headed", action="store_true", help="Run browser in headed mode (visible)")
    parser.add_argument("--skip-images", action="store_true", help="Skip image downloads")
    parser.add_argument("--skip-details", action="store_true", help="Skip product detail pages")
    parser.add_argument("--category", type=str, help="Scrape only this category (e.g. 'Refrigerators')")
    parser.add_argument("--resume", action="store_true", help="Resume from existing products.json")
    args = parser.parse_args()

    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    IMAGES_DIR.mkdir(parents=True, exist_ok=True)

    all_products = []
    scraped_urls = set()

    if args.resume and PRODUCTS_JSON.exists():
        with open(PRODUCTS_JSON, "r", encoding="utf-8") as f:
            all_products = json.load(f)
        scraped_urls = {p["url"] for p in all_products}
        print(f"Resuming with {len(all_products)} existing products")

    categories = LEAF_CATEGORIES
    if args.category:
        categories = [c for c in categories if c["category"].lower() == args.category.lower()]
        if not categories:
            print(f"No category matching '{args.category}'")
            print("Available:", ", ".join(sorted({c["category"] for c in LEAF_CATEGORIES})))
            sys.exit(1)

    print(f"Scraping {len(categories)} category pages from dawlance.com.pk")
    print(f"Output: {OUTPUT_DIR.resolve()}")
    print()

    with sync_playwright() as pw:
        browser, ctx = launch_browser(pw, headed=args.headed)
        page = ctx.new_page()

        # Warm up — visit homepage first to get cookies/session
        print("Warming up browser session...")
        navigate(page, BASE_URL)
        time.sleep(2)

        # Phase 1: Scrape category listings
        for cat_info in categories:
            cat_url = BASE_URL + cat_info["url"]
            category = cat_info["category"]
            subcategory = cat_info["subcategory"]

            print(f"\n{'='*60}")
            print(f"Category: {category} > {subcategory}")
            print(f"URL: {cat_url}")

            if not navigate(page, cat_url):
                print("  SKIPPED — page load failed")
                continue

            # Check for pagination — scroll to load all products (infinite scroll)
            prev_height = 0
            scroll_attempts = 0
            while scroll_attempts < 20:
                page.evaluate("window.scrollTo(0, document.body.scrollHeight)")
                time.sleep(1)
                new_height = page.evaluate("document.body.scrollHeight")
                if new_height == prev_height:
                    break
                prev_height = new_height
                scroll_attempts += 1

            # Also click "Load More" / "Show More" buttons if present
            for _ in range(50):
                btn = page.query_selector(
                    "button.show-more, .load-more, [class*='loadMore'], "
                    "[class*='show-more'], a.show-more"
                )
                if btn and btn.is_visible():
                    btn.click()
                    time.sleep(1.5)
                else:
                    break

            # Check for Hybris pagination links (?currentPage=N)
            page_num = 0
            category_html = page.content()
            while True:
                html = page.content() if page_num == 0 else category_html
                products = extract_products_from_page(html, category, subcategory)
                new_count = 0
                for p in products:
                    if p["url"] not in scraped_urls:
                        all_products.append(p)
                        scraped_urls.add(p["url"])
                        new_count += 1

                print(f"  Page {page_num + 1}: found {len(products)} products ({new_count} new)")

                # Check for next page link
                page_num += 1
                next_link = page.query_selector(
                    f'a[href*="currentPage={page_num}"], '
                    f'.pagination .next a, a.next'
                )
                if next_link and next_link.is_visible():
                    next_link.click()
                    page.wait_for_load_state("networkidle", timeout=NETWORK_IDLE_TIMEOUT)
                    category_html = page.content()
                    time.sleep(REQUEST_DELAY)
                else:
                    break

            time.sleep(REQUEST_DELAY)

        print(f"\n{'='*60}")
        print(f"Category scraping done: {len(all_products)} products total")

        # Phase 2: Scrape product detail pages
        if not args.skip_details:
            print(f"\nScraping product detail pages...")
            for i, product in enumerate(all_products):
                if product.get("specs"):
                    continue  # already scraped
                print(f"  [{i+1}/{len(all_products)}] {product['name'][:50]}")
                scrape_product_detail(page, product)

                # Save progress periodically
                if (i + 1) % 10 == 0:
                    _save_products(all_products)

        browser.close()

    # Phase 3: Download images
    if not args.skip_images:
        print(f"\nDownloading product images...")
        session = requests.Session()
        session.headers.update({
            "User-Agent": (
                "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
                "AppleWebKit/537.36 (KHTML, like Gecko) "
                "Chrome/131.0.0.0 Safari/537.36"
            ),
            "Referer": BASE_URL,
        })
        downloaded = 0
        for i, product in enumerate(all_products):
            if product.get("imageFilename"):
                continue
            result = download_image(product, session)
            if result:
                downloaded += 1
            if (i + 1) % 20 == 0:
                print(f"  Progress: {i+1}/{len(all_products)} ({downloaded} images)")

        print(f"  Downloaded {downloaded} images")

    # Save final output
    _save_products(all_products)

    print(f"\n{'='*60}")
    print(f"DONE")
    print(f"  Products: {len(all_products)}")
    print(f"  With price: {sum(1 for p in all_products if p.get('pricePaisa'))}")
    print(f"  With image: {sum(1 for p in all_products if p.get('imageFilename'))}")
    print(f"  With specs: {sum(1 for p in all_products if p.get('specs'))}")
    print(f"  Output: {PRODUCTS_JSON.resolve()}")


def _save_products(products):
    with open(PRODUCTS_JSON, "w", encoding="utf-8") as f:
        json.dump(products, f, indent=2, ensure_ascii=False)


if __name__ == "__main__":
    main()
