"""The front page's header, moving-dot hero, bottom menu and footer, as HTML, for the pages the site's scripts
generate: Insights and Technology news (scripts/publish_from_airtable.py with templates/) and the Tech Newswire
(scripts/newswire.py). Styles: /vendor/site-header.css (header and moving dots) and /vendor/site-shell.css (the rest).
Behaviour: /vendor/site-shell.js. The checkout page uses HEADER (no ticker) with site-header.css only.

Ownership, November 20, 2026: "No page on the site should look different from the front page."

Site structure (ownership, November 30, 2026): three verticals, Marketplace, Services and Academy. The header menu
has exactly those three; the pages themselves are built by scripts/build_site.py.
"""

FONTS = ("https://fonts.googleapis.com/css2?family=Outfit:wght@300;400;500;600;700;800"
         "&family=Instrument+Serif:ital@0;1&display=swap")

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
    '<link rel="stylesheet" href="/vendor/chrome.css?v=20261215a">\n'
    '<script src="/vendor/site-shell.js" defer></script>\n'
    '<script src="/vendor/site-ticker.js" defer></script>\n'
    '<script src="/vendor/consent.js" defer></script>\n'
    '<script src="/vendor/cart.js?v=20261214m" defer></script>'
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


def footer(year):
    """The front page's footer, exactly (December 14, 2026: every page matches the front page)."""
    return ('<footer class="ft"><a href="/about/">About us</a><a href="/marketplace/sell/">Partner with us</a><a href="/academy/">Academy</a><a href="/support/">Support</a>'
            '<a href="/privacy/">Privacy</a><a href="/privacy/#cookies" data-cookie-settings>Cookie settings</a><a href="/disclosures/">Disclosures</a>'
            '<a href="/disclosures/#privacy-choices">Your privacy choices</a><a href="/terms/">Terms</a><a href="/abrakadabra/" rel="nofollow">Team</a>'
            '<a href="mailto:welcome@mosesagentic.com">welcome@mosesagentic.com</a><span>&copy; %d Moses Agentic LLC</span></footer>' % year)


def values(year):
    """The shell pieces as template values: {{shell_head}}, {{shell_top}}, {{shell_fx}}, {{shell_dock}}, {{shell_footer}}."""
    return {"shell_head": HEAD, "shell_top": TOP, "shell_fx": FX, "shell_dock": DOCK, "shell_footer": footer(year)}
