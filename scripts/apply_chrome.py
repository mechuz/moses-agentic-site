#!/usr/bin/env python3
"""Puts the site's header menu and the front page's footer on pages that are not rebuilt by build_site.py
(December 14, 2026: "make every page match"). Safe to run again: it only replaces the old pieces.
  - pages written from the shell (Insights, Technology news, Tech Newswire): old header, bottom menu, old footer
  - About and the Marketplace (templates/about.html, templates/marketplace.html) are updated in their templates
  - Support, Privacy, Terms, Disclosures and the order page: their own header and footer
Run: python3 scripts/apply_chrome.py"""
import os, re, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import site_shell as S

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
PUB = os.path.join(ROOT, "public")
YEAR = 2026
LINK = '<link rel="stylesheet" href="/vendor/chrome.css?v=20261229a">'
CSS = ('<link rel="stylesheet" href="/vendor/site-header.css">\n' + LINK)


def link(s, full=False):
    if "/vendor/chrome.css?v=20261229a" in s:
        return s
    if "/vendor/site-ticker.css" in s:
        return re.sub(r'(<link rel="stylesheet" href="/vendor/site-ticker.css">)', r'\1\n' + LINK, s, 1)
    if "/vendor/site-header.css" in s:
        return re.sub(r'(<link rel="stylesheet" href="/vendor/site-header.css">)', r'\1\n' + LINK, s, 1)
    return s.replace("</head>", (CSS if full else LINK) + "\n</head>", 1)


def shell_page(s):
    s = re.sub(r'<header class="top ms-top">.*?</header>', lambda m: S.header(), s, count=1, flags=re.S)
    s = re.sub(r'\s*<nav class="v2dock".*?</nav>', "", s, flags=re.S)
    s = re.sub(r'<footer class="ms-foot">.*?</footer>', lambda m: S.footer(YEAR), s, count=1, flags=re.S)
    return link(s)


def legal_page(s):
    # their own navy bar and footer become the site's header and footer
    s = re.sub(r'<header>.*?</header>', lambda m: S.header(), s, count=1, flags=re.S)
    s = re.sub(r'<footer>.*?</footer>', lambda m: S.footer(YEAR), s, count=1, flags=re.S)
    return link(s, True)


def order_page(s):
    if "ms-menu" not in s:
        s = s.replace('  <div class="ms-langs"', '  ' + S.menu() + '\n  <div class="ms-langs"', 1)
    if 'class="ft"' not in s:
        s = s.replace("</body>", S.footer(YEAR) + "\n</body>", 1)
    return link(s)


MOSES_PAGES = (
    "index.html", "404.html", "about/", "marketplace/", "services/", "academy/", "finance/",
    "blog/", "news/", "newswire/", "support/", "privacy/", "terms/", "disclosures/", "subscribe/", "book/",
)


def is_moses_page(rel):
    rel = rel.replace(os.sep, "/")
    return rel in ("index.html", "404.html") or rel.startswith(MOSES_PAGES)


def run():
    done = []
    for root, _, files in os.walk(PUB):
        for n in files:
            if not n.endswith(".html"):
                continue
            p = os.path.join(root, n)
            rel = os.path.relpath(p, PUB)
            s = open(p, encoding="utf-8").read()
            if rel in ("support/index.html", "privacy/index.html", "terms/index.html", "disclosures/index.html"):
                t = legal_page(s)
            elif rel == "subscribe/index.html":
                t = order_page(s)
            elif 'class="v2dock"' in s or 'class="ms-foot"' in s:
                t = shell_page(s)
            elif is_moses_page(rel):
                t = s
            else:
                continue
            # Moses public pages keep share tags and footer social links when chrome is already current.
            if is_moses_page(rel):
                t = S.complete_share_meta(t)
                if 'class="ft"' in t:
                    t = S.add_footer_social(t)
                if rel == "index.html" and "application/ld+json" not in t:
                    t = t.replace("</head>", S.organization_jsonld() + "\n</head>", 1)
                t = S.install_gtm(t)
            if t != s:
                open(p, "w", encoding="utf-8").write(t)
                done.append(rel)
    return done


if __name__ == "__main__":
    d = run()
    print(len(d), "pages"); print("\n".join(sorted(d)[:12]))
