"""The front page's header, moving-dot hero, bottom menu and footer, as HTML, for the pages the site's scripts
generate: Insights and Technology news (scripts/publish_from_airtable.py with templates/) and the Tech Newswire
(scripts/newswire.py). Styles: /vendor/site-header.css (header and moving dots) and /vendor/site-shell.css (the rest).
Behaviour: /vendor/site-shell.js. The checkout page uses HEADER (no ticker) with site-header.css only.

Ownership, November 20, 2026: "No page on the site should look different from the front page."

Site structure (ownership, November 30, 2026): three verticals, Marketplace, Services and Academy. The header menu
has exactly those three; the pages themselves are built by scripts/build_site.py.
"""
import html as htmlmod
import json
import re

FONTS = ("https://fonts.googleapis.com/css2?family=Outfit:wght@300;400;500;600;700;800"
         "&family=Instrument+Serif:ital@0;1&display=swap")

# Google Tag Manager. Standard snippet only: GA4 is configured inside the container, not as a separate gtag.
GTM_ID = "GTM-WS8VT356"
GTM_HEAD = (
    "<!-- Google Tag Manager -->\n"
    "<script>(function(w,d,s,l,i){w[l]=w[l]||[];w[l].push({'gtm.start':\n"
    "new Date().getTime(),event:'gtm.js'});var f=d.getElementsByTagName(s)[0],\n"
    "j=d.createElement(s),dl=l!='dataLayer'?'&l='+l:'';j.async=true;j.src=\n"
    "'https://www.googletagmanager.com/gtm.js?id='+i+dl;f.parentNode.insertBefore(j,f);\n"
    "})(window,document,'script','dataLayer','" + GTM_ID + "');</script>\n"
    "<!-- End Google Tag Manager -->"
)
GTM_BODY = (
    "<!-- Google Tag Manager (noscript) -->\n"
    '<noscript><iframe src="https://www.googletagmanager.com/ns.html?id=' + GTM_ID + '"\n'
    'height="0" width="0" style="display:none;visibility:hidden"></iframe></noscript>\n'
    "<!-- End Google Tag Manager (noscript) -->"
)

# everything a page needs in <head>, after its own <title> and meta tags
HEAD = (
    '<link rel="icon" href="/favicon.svg?v=3" type="image/svg+xml"><link rel="icon" type="image/png" sizes="32x32" href="/favicon-32.png?v=3"><link rel="shortcut icon" href="/favicon.ico?v=3">\n'
    '<link rel="apple-touch-icon" href="/apple-touch-icon.png?v=3">\n'
    '<link rel="preconnect" href="https://fonts.googleapis.com">\n'
    '<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>\n'
    '<link rel="stylesheet" href="' + FONTS + '">\n'
    '<link rel="stylesheet" href="/vendor/site-header.css">\n'
    '<link rel="stylesheet" href="/vendor/site-shell.css">\n'
    '<link rel="stylesheet" href="/vendor/site-ticker.css">\n'
    '<link rel="stylesheet" href="/vendor/chrome.css?v=20261229a">\n'
    '<script src="/vendor/site-shell.js" defer></script>\n'
    '<script src="/vendor/site-ticker.js" defer></script>\n'
    '<script src="/vendor/consent.js" defer></script>\n'
    '<script src="/vendor/cart.js?v=20261227d" defer></script>'
)

GLOBE = ('<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">'
         '<circle cx="12" cy="12" r="10"></circle><path d="M2 12h20M12 2a15 15 0 0 1 0 20M12 2a15 15 0 0 0 0 20"></path></svg>')
LOCK = ('<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'
        '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>')
PIN = ('<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'
       '<path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21z"></path><circle cx="12" cy="9.5" r="2.5"></circle></svg>')

# the stock ticker band
TICKER = (
    '<div class="site-ticker" id="site-ticker" aria-label="Technology sector stocks"></div>'
    '<script>document.documentElement.classList.add("has-ticker")</script>'
)

BOOK = "https://calendar.app.google/SziK8xiAre7NxCrR6"   # the Moses Agentic booking page (Google Calendar; Fireflies joins the call)
BOOK_LINK = '<a class="ms-book" href="https://calendar.app.google/SziK8xiAre7NxCrR6" target="_blank" rel="noopener" title="Book a call with us to discuss your project"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/></svg><span>Book a call with us</span></a>'

# the header: logo, the three verticals as a menu (the Team link was taken out on December 14, 2026) (Max, December 14, 2026: the bottom menu moved up here,
# on every page). Styles for the menu and the footer: /vendor/chrome.css.
MENU = [("/marketplace/", "Marketplace"), ("/services/", "Services"), ("/academy/", "Academy")]


def menu(current=""):
    return ('<nav class="ms-menu" aria-label="Sections">' + "".join(
        '<a href="%s"%s>%s</a>' % (h, ' aria-current="page"' if current and current.startswith(h) else "", n) for h, n in MENU) + '</nav>')


def header(current=""):
    return (
        '<header class="top ms-top"><div class="ms-wrap">\n'
        '  <a class="ms-brand" href="/" aria-label="Moses Agentic home"><img src="/logo-full.png" alt="Moses Agentic" width="1088" height="216"></a>\n'
        '  ' + menu(current) + BOOK_LINK + '\n'
        '</div></header>'
    )


HEADER = header()

# the first thing in <body> on the content pages
TOP = TICKER + "\n" + HEADER

# the hero: the front page's moving dots behind the page's title block
FX = '<canvas class="ms-fx" aria-hidden="true"></canvas>'


def hero(inner):
    return '<section class="ms-hero">' + FX + '<div class="ms-in">' + inner + '</div></section>'


IC = {
    "home": '<svg viewBox="0 0 48 48"><circle cx="15" cy="24" r="7"/><circle cx="24" cy="24" r="9"/><circle cx="33" cy="24" r="7"/></svg>',
    "dw": '<svg viewBox="0 0 48 48"><circle cx="17" cy="18" r="9"/><circle cx="31" cy="20" r="7"/><circle cx="24" cy="31" r="10"/><circle class="g" cx="38" cy="34" r="4"/></svg>',
    "ms": '<svg viewBox="0 0 48 48"><rect x="8" y="10" width="32" height="22" rx="7"/><rect x="18" y="34" width="12" height="5" rx="2.5"/><circle class="g" cx="38" cy="12" r="5"/></svg>',
    "sol": '<svg viewBox="0 0 48 48"><circle cx="24" cy="11" r="6"/><circle cx="11" cy="24" r="6"/><circle cx="37" cy="24" r="6"/><circle class="g" cx="24" cy="37" r="6"/></svg>',
    "ac": '<svg viewBox="0 0 48 48"><path d="M24 9 44 19 24 29 4 19z"/><path d="M13 25v8c3 4 19 4 22 0v-8l-11 6z"/><circle class="g" cx="42" cy="30" r="3.5"/></svg>',
    "pr": '<svg viewBox="0 0 48 48"><path d="M8 10h17l15 15a4 4 0 0 1 0 6L30 41a4 4 0 0 1-6 0L8 26z"/><circle class="w" cx="17" cy="19" r="4"/></svg>',
}

IC["mk"] = '<svg viewBox="0 0 48 48"><path d="M8 18 11 8h26l3 10a5 5 0 0 1-10 0 5 5 0 0 1-12 0 5 5 0 0 1-10 0z"/><rect x="11" y="24" width="26" height="16" rx="4"/><rect class="w" x="20" y="29" width="8" height="11" rx="2"/><circle class="g" cx="39" cy="9" r="4.5"/></svg>'

# the bottom menu: the three verticals
DOCK_ITEMS = [("/marketplace/", "mk", "Marketplace"), ("/services/", "ms", "Services"), ("/academy/", "ac", "Academy")]


def dock(current=""):
    """The bottom menu is retired (December 14, 2026): its three links are in the header. Kept so callers still work."""
    return ""


DOCK = dock()


# Official profiles. Footer links and Organization sameAs use the same two URLs.
LINKEDIN = "https://www.linkedin.com/company/moses-agentic"
FACEBOOK = "https://www.facebook.com/mosesagentic"
YOUTUBE = "https://www.youtube.com/@MosesAgentic"
SOCIAL_LINKS = (
    '<a href="%s">LinkedIn</a><a href="%s">Facebook</a><a href="%s">YouTube</a>' % (LINKEDIN, FACEBOOK, YOUTUBE)
)
ORG_LOGO = "https://mosesagentic.com/logo-full.png"
ORG_DESC = "Enterprise services for what comes next: the Agentic Marketplace, done-for-you services and an academy."


def twitter_meta(title, desc, url, image):
    """Twitter/X card tags that reuse the page title, description, canonical URL and image."""
    e = htmlmod.escape
    return (
        '<meta name="twitter:card" content="summary_large_image">\n'
        '<meta name="twitter:title" content="%s">\n'
        '<meta name="twitter:description" content="%s">\n'
        '<meta name="twitter:url" content="%s">\n'
        '<meta name="twitter:image" content="%s">'
        % (e(title, True), e(desc, True), e(url, True), e(image, True))
    )


def organization_jsonld():
    """Homepage Organization schema. Visible contact email and phone match the site footer."""
    return '<script type="application/ld+json">{\n  "@context": "https://schema.org",\n  "@graph": [\n    {\n      "@type": [\n        "Organization",\n        "ProfessionalService"\n      ],\n      "@id": "https://mosesagentic.com/#organization",\n      "name": "Moses Agentic",\n      "legalName": "Moses Agentic LLC",\n      "url": "https://mosesagentic.com/",\n      "logo": "https://mosesagentic.com/logo-full.png",\n      "image": "https://mosesagentic.com/og.png",\n      "description": "Moses Agentic is an applied AI company for the agentic era in enterprise: the Agentic Marketplace, Managed Services, Agentic Finance and the Academy.",\n      "email": "service@mosesagentic.com",\n      "telephone": "+1-888-772-0345",\n      "contactPoint": [\n        {\n          "@type": "ContactPoint",\n          "contactType": "customer service",\n          "telephone": "+1-888-772-0345",\n          "email": "service@mosesagentic.com",\n          "availableLanguage": [\n            "English"\n          ]\n        }\n      ],\n      "founder": [\n        {\n          "@type": "Person",\n          "name": "Max Echuz",\n          "jobTitle": "CEO and Co-Founder"\n        },\n        {\n          "@type": "Person",\n          "name": "Eddie Beylin",\n          "jobTitle": "Co-Founder and Chief Revenue Officer / COO"\n        }\n      ],\n      "sameAs": [\n        "https://www.linkedin.com/company/moses-agentic",\n        "https://www.facebook.com/mosesagentic",\n        "https://www.youtube.com/@MosesAgentic"\n      ],\n      "hasOfferCatalog": {\n        "@type": "OfferCatalog",\n        "name": "Moses Agentic offerings",\n        "itemListElement": [\n          {\n            "@type": "Offer",\n            "itemOffered": {\n              "@type": "Service",\n              "name": "Agentic Marketplace",\n              "url": "https://mosesagentic.com/marketplace/",\n              "description": "Ready-to-use enterprise AI software, operating systems and modules, by subscription."\n            }\n          },\n          {\n            "@type": "Offer",\n            "itemOffered": {\n              "@type": "Service",\n              "name": "Managed Services",\n              "url": "https://mosesagentic.com/services/",\n              "description": "Websites, social media and customized applied AI solutions, built, deployed and operated."\n            }\n          },\n          {\n            "@type": "Offer",\n            "itemOffered": {\n              "@type": "Service",\n              "name": "Agentic Finance",\n              "url": "https://mosesagentic.com/finance/",\n              "description": "Commercial real estate and commercial and industrial (C&I) financing, arranged and taken to lenders."\n            }\n          },\n          {\n            "@type": "Offer",\n            "itemOffered": {\n              "@type": "Service",\n              "name": "Academy",\n              "url": "https://mosesagentic.com/academy/",\n              "description": "AI training and one-on-one consulting for individuals."\n            }\n          }\n        ]\n      }\n    },\n    {\n      "@type": "WebSite",\n      "@id": "https://mosesagentic.com/#website",\n      "url": "https://mosesagentic.com/",\n      "name": "Moses Agentic",\n      "publisher": {\n        "@id": "https://mosesagentic.com/#organization"\n      }\n    }\n  ]\n}<\\/script>'


def _meta_content(s, attr, key):
    m = re.search(r'<meta\s+%s="%s"\s+content="([^"]*)"' % (attr, re.escape(key)), s)
    if m:
        return m.group(1)
    m = re.search(r'<meta\s+content="([^"]*)"\s+%s="%s"' % (attr, re.escape(key)), s)
    return m.group(1) if m else ""


def complete_share_meta(s):
    """Fill missing Open Graph description and Twitter/X card tags from the page's own title, description, URL and image.
    Safe to run again: existing tags are left alone, so pages never pick up duplicates."""
    if "<head>" not in s or "</head>" not in s:
        return s
    title_m = re.search(r"<title>(.*?)</title>", s, flags=re.S)
    title = htmlmod.unescape(title_m.group(1).strip()) if title_m else ""
    desc = htmlmod.unescape(_meta_content(s, "name", "description") or _meta_content(s, "property", "og:description"))
    canon_m = re.search(r'<link rel="canonical" href="([^"]+)"', s)
    url = htmlmod.unescape(canon_m.group(1) if canon_m else (_meta_content(s, "property", "og:url") or ""))
    image = htmlmod.unescape(_meta_content(s, "property", "og:image") or "https://mosesagentic.com/og.png")
    og_title = htmlmod.unescape(_meta_content(s, "property", "og:title") or title)
    if 'property="og:description"' not in s and desc:
        insert = '<meta property="og:description" content="%s">\n' % htmlmod.escape(desc, True)
        if 'property="og:title"' in s:
            s = re.sub(r'(<meta property="og:title" content="[^"]*">)', r"\1\n" + insert.rstrip("\n"), s, count=1)
        elif 'property="og:url"' in s:
            s = re.sub(r'(<meta property="og:url")', insert + r"\1", s, count=1)
        else:
            s = s.replace("</head>", insert + "</head>", 1)
    missing = []
    if 'name="twitter:card"' not in s:
        missing.append('<meta name="twitter:card" content="summary_large_image">')
    if 'name="twitter:title"' not in s and (og_title or title):
        missing.append('<meta name="twitter:title" content="%s">' % htmlmod.escape(og_title or title, True))
    if 'name="twitter:description"' not in s and desc:
        missing.append('<meta name="twitter:description" content="%s">' % htmlmod.escape(desc, True))
    if 'name="twitter:url"' not in s and url:
        missing.append('<meta name="twitter:url" content="%s">' % htmlmod.escape(url, True))
    if 'name="twitter:image"' not in s and image:
        missing.append('<meta name="twitter:image" content="%s">' % htmlmod.escape(image, True))
    if missing:
        block = "\n".join(missing)
        if 'name="twitter:card"' in s:
            s = re.sub(r'(<meta name="twitter:card" content="[^"]*">)', r"\1\n" + block, s, count=1)
        elif 'property="og:image"' in s:
            s = re.sub(r'(<meta property="og:image" content="[^"]*">)', r"\1\n" + block, s, count=1)
        else:
            s = s.replace("</head>", block + "\n</head>", 1)
    return s


def add_footer_social(s):
    """Put LinkedIn and Facebook in the shared footer only. Body contact emails stay unchanged."""
    def repl(m):
        foot = m.group(0)
        if LINKEDIN in foot:
            return foot
        return foot.replace(
            '<a href="mailto:service@mosesagentic.com">service@mosesagentic.com</a>',
            SOCIAL_LINKS + '<a href="tel:+18887720345">(888) 772-0345</a><a href="mailto:service@mosesagentic.com">service@mosesagentic.com</a>',
            1,
        )
    return re.sub(r'<footer class="ft">.*?</footer>', repl, s, count=1, flags=re.S)


def footer(year):
    """The front page's footer, exactly (December 14, 2026: every page matches the front page)."""
    return ('<footer class="ft"><a href="/about/">About us</a><a href="/marketplace/sell/">Partner with us</a><a href="/academy/">Academy</a><a href="/finance/">Agentic Finance</a><a href="/blog/">Insights</a><a href="/news/">News</a><a href="/support/">Support</a>'
            '<a href="/privacy/">Privacy</a><a href="/privacy/#cookies" data-cookie-settings>Cookie settings</a><a href="/disclosures/">Disclosures</a>'
            '<a href="/disclosures/#privacy-choices">Your privacy choices</a><a href="/terms/">Terms</a><a href="/abrakadabra/" rel="nofollow">Team</a>'
            + SOCIAL_LINKS +
            '<a href="tel:+18887720345">(888) 772-0345</a><a href="mailto:service@mosesagentic.com">service@mosesagentic.com</a><span>&copy; %d Moses Agentic LLC</span></footer>' % year)


def install_gtm(s):
    """Put the GTM head snippet as high as possible in <head>, and the noscript iframe right after <body>.
    Safe to run again: a page that already has this container is left unchanged."""
    if not s or "<head" not in s.lower() or "<body" not in s.lower():
        return s
    head = s.split("</head>", 1)[0]
    if GTM_ID not in head or "googletagmanager.com/gtm.js" not in head:
        s = re.sub(r"(<head[^>]*>)", r"\1\n" + GTM_HEAD, s, count=1, flags=re.I)
    if ("googletagmanager.com/ns.html?id=" + GTM_ID) not in s:
        s = re.sub(r"(<body[^>]*>)", r"\1\n" + GTM_BODY, s, count=1, flags=re.I)
    return s


def values(year):
    """The shell pieces as template values: {{shell_head}}, {{shell_top}}, {{shell_fx}}, {{shell_dock}}, {{shell_footer}}."""
    return {"shell_head": HEAD, "shell_top": TOP, "shell_fx": FX, "shell_dock": DOCK, "shell_footer": footer(year),
            "gtm_head": GTM_HEAD, "gtm_body": GTM_BODY}
