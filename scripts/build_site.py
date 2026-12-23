"""Builds the site's own pages from the structure ownership set on November 30, 2026: three verticals,
Marketplace (enterprise), Services (web, social, agentic: build, deploy, operate) and Academy (individuals).

  /                    front page: the three verticals
  /marketplace/        buyers: the agents, bundles, how buying works
  /marketplace/sell/   sellers: revenue share, approval, payouts, apply
  /services/           web, social, agentic x build, deploy, operate
  /academy/            individuals: courses, building agents, listing them, consulting
  /404.html, /sitemap.xml

The header, moving-dot hero, bottom menu and footer come from site_shell.py; styles in /vendor/site-pages.css and
behaviour in /vendor/site-pages.js. Run:  python3 scripts/build_site.py
"""
import datetime, html, os, sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import site_shell as S

PUB = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "public")
YEAR = datetime.date.today().year
E = html.escape
BASE = "https://mosesagentic.com"

HEAD = S.HEAD.replace('<link rel="stylesheet" href="/vendor/site-ticker.css">\n', "").replace(
    '\n<script src="/vendor/site-ticker.js" defer></script>', "") + (
    '\n<link rel="stylesheet" href="/vendor/site-pages.css?v=20261222e">\n<script src="/vendor/site-pages.js?v=20261222a" defer></script>')

# ---------------------------------------------------------------------------------------------- the agents we list
# (key, name, categories, one line, three points). Ownership's list, November 30, 2026.
AGENTS = [
    ("surveypass", "Healthcare SurveyPass", "healthcare", "A live daily mock survey for assisted living and memory care.",
     ["Daily department checklists on a phone, with a deadline", "Every finding gets a fix, an owner and a due date", "One-click surveyor binder for any date range"]),
    ("cmo", "Chief Marketing Officer", "marketing", "Takes over marketing, from the back office to the executive level.",
     ["Strategy, budget and brand", "Campaigns, ad spend and results", "Social posts, email and lead lists"]),
    ("cfo", "Chief Financial Officer", "finance", "Takes over finance, from the back office to the executive level.",
     ["Forecasts, budgets and cash strategy", "Controls, reconciliations and approvals", "Payables, receivables, billing and payroll prep"]),
    ("abk", "AbraKadabra Proposals", "marketing cre", "Proposals, pipeline and deals in one app, from idea to proposal with a full video presentation.",
     ["Branded proposal, website concept and narrated video", "Prospects, clients and billing in one pipeline", "The Deal Desk: underwriting, lender packages and closing"]),
    ("hr", "Human Resources", "finance", "Hiring, onboarding and policies, handled.",
     ["Job posts and interview prep", "Onboarding checklists and paperwork", "Policies kept current and easy to find"]),
    ("acq", "CRE Acquisitions Director", "cre", "Finds, screens and underwrites deals for you.",
     ["Sources and screens new opportunities", "First-pass underwriting and offers", "Due-diligence checklists to closing"]),
    ("cream", "CRE Asset Manager", "cre", "Tracks every property and loan, so you review instead of compile.",
     ["Collects operating statements and rent rolls", "Compares results to budget and loan covenants", "Drafts the investor report for your review"]),
    ("alf", "Senior Housing Asset Manager", "healthcare cre", "Runs your senior housing portfolio's numbers, occupancy and reporting.",
     ["Census and occupancy tracked", "Operating results against budget", "Reports ready for owners and lenders"]),
]
CATS = [("all", "All agents"), ("cre", "Commercial real estate"), ("healthcare", "Healthcare and senior living"),
        ("marketing", "Marketing and sales"), ("finance", "Finance and people")]
BUNDLES = [
    ("Commercial real estate", ["AbraKadabra Proposals", "CRE Acquisitions Director", "CRE Asset Manager"]),
    ("Senior living", ["Healthcare SurveyPass", "Senior Housing Asset Manager", "Chief Marketing Officer"]),
    ("Back office", ["Chief Financial Officer", "Human Resources", "Chief Marketing Officer"]),
]


def hl(text):
    """*phrase* becomes the front page's highlighted serif phrase."""
    a, b, c = text.partition("*")
    if not b:
        return E(text)
    mid, _, rest = c.partition("*")
    return E(a) + '<span class="ms-hl">' + E(mid) + "</span>" + E(rest)


def hero(kicker, h1, sub, btns):
    inner = ('<p class="ms-k">%s</p><h1 class="ms-h1">%s</h1>%s<div class="ms-btns">%s</div>'
             % (E(kicker), hl(h1), '<p class="ms-p">%s</p>' % E(sub) if sub else "", "".join(btns)))
    return S.hero(inner)


def btn(label, href="#", ghost=False, ask=None):
    return '<a class="ms-btn%s" href="%s"%s>%s</a>' % (" ghost" if ghost else "", href, ' data-ask="%s"' % E(ask, True) if ask is not None else "", E(label))


def sec(inner, cls="", id=""):
    return '<section class="pg-sec%s"%s><div class="ms-wrap">%s</div></section>' % (" " + cls if cls else "", ' id="%s"' % id if id else "", inner)


def head(k, h2, sub="", center=False):
    return '<div class="pg-head%s"><p class="pg-k">%s</p><h2 class="pg-h2">%s</h2>%s</div>' % (
        " c" if center else "", E(k), h2, '<p class="pg-sub">%s</p>' % E(sub) if sub else "")


def ul(items):
    return "<ul>" + "".join("<li><span>%s</span></li>" % E(i) for i in items) + "</ul>"


def form(lead, title, sub, extra="", interest="What are you interested in?", button="Send request"):
    return sec(
        '<div class="fm"><div>' + head("Get in touch", title, sub)
        + '<p class="mail">Or email <a href="mailto:welcome@mosesagentic.com">welcome@mosesagentic.com</a></p></div>'
        '<form data-lead="%s" novalidate>'
        '<label class="hp" aria-hidden="true">Website<input name="website" tabindex="-1" autocomplete="off"></label>'
        '<div class="two"><label>Name<input name="name" autocomplete="name" required></label>'
        '<label>Company<input name="company" autocomplete="organization"></label></div>'
        '<div class="two"><label>Email<input name="email" type="email" autocomplete="email"></label>'
        '<label>Phone<input name="phone" type="tel" autocomplete="tel"></label></div>'
        '%s<label>%s<input name="interest"></label>'
        '<label>Anything else we should know?<textarea name="message"></textarea></label>'
        '<p class="err" role="alert" hidden></p>'
        '<button class="ms-btn" type="submit">%s</button><a class="ms-btn ghost fm-book" href="https://calendar.app.google/SziK8xiAre7NxCrR6" target="_blank" rel="noopener">Book a call with us</a></form></div>' % (E(lead, True), extra, E(interest), E(button)),
        "soft", "contact")


def page(path, title, desc, body, current="", menu=False):
    url = BASE + path
    out = ('<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n'
           '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">\n'
           '<title>%s</title>\n<meta name="description" content="%s">\n<link rel="canonical" href="%s">\n'
           '<meta name="robots" content="index, follow">\n<meta property="og:type" content="website">\n'
           '<meta property="og:site_name" content="Moses Agentic">\n<meta property="og:title" content="%s">\n'
           '<meta property="og:description" content="%s">\n<meta property="og:url" content="%s">\n'
           '<meta property="og:image" content="%s/og.png">\n<meta name="theme-color" content="#0B2545">\n%s\n</head>\n<body>\n%s\n<main>\n%s\n</main>\n%s\n%s\n</body>\n</html>\n'
           % (E(title), E(desc, True), url, E(title, True), E(desc, True), url, BASE, HEAD, S.header(current), body, S.footer(YEAR), ''))
    d = os.path.join(PUB, path.strip("/"))
    os.makedirs(d, exist_ok=True)
    with open(os.path.join(d, "index.html"), "w", encoding="utf-8") as f:
        f.write(out)


# ------------------------------------------------------------------------------------------------------ front page
def home():
    """The front page ownership approved on November 30, 2026: one headline and three animated buttons, no bottom menu.
    Its markup, styles and script are in templates/front.html."""
    title = "Moses Agentic: the next era in enterprise services"
    desc = "Enterprise services for what comes next: a marketplace of agents, done-for-you services and an academy."
    inner = open(os.path.join(PUB, "..", "templates", "front.html"), encoding="utf-8").read().replace("{{year}}", str(YEAR))
    out = ('<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n'
           '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">\n'
           '<title>%s</title>\n<meta name="description" content="%s">\n<link rel="canonical" href="%s/">\n'
           '<meta name="robots" content="index, follow">\n<meta property="og:type" content="website">\n'
           '<meta property="og:site_name" content="Moses Agentic">\n<meta property="og:title" content="%s">\n'
           '<meta property="og:description" content="%s">\n<meta property="og:url" content="%s/">\n'
           '<meta property="og:image" content="%s/og.png">\n<meta name="theme-color" content="#FFFFFF">\n'
           '<link rel="icon" href="/favicon.svg" type="image/svg+xml">\n<link rel="apple-touch-icon" href="/apple-touch-icon.png">\n'
           '<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>\n</head>\n<body>\n%s\n</body>\n</html>\n'
           % (E(title), E(desc, True), BASE, E(title, True), E(desc, True), BASE, BASE, inner))
    with open(os.path.join(PUB, "index.html"), "w", encoding="utf-8") as f:
        f.write(out)


# ----------------------------------------------------------------------------------------------------------- about
def about():
    """The About us page, approved on November 30, 2026. Its markup, styles and script are in templates/about.html."""
    title = "About us | Moses Agentic"
    desc = "Moses Agentic provides an Agentic Marketplace and Managed Services for enterprises."
    inner = open(os.path.join(PUB, "..", "templates", "about.html"), encoding="utf-8").read().replace("{{year}}", str(YEAR))
    out = ('<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n'
           '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">\n'
           '<title>%s</title>\n<meta name="description" content="%s">\n<link rel="canonical" href="%s/about/">\n'
           '<meta name="robots" content="index, follow">\n<meta property="og:type" content="website">\n'
           '<meta property="og:site_name" content="Moses Agentic">\n<meta property="og:title" content="%s">\n'
           '<meta property="og:description" content="%s">\n<meta property="og:url" content="%s/about/">\n'
           '<meta property="og:image" content="%s/og.png">\n<meta name="theme-color" content="#FFFFFF">\n'
           '<link rel="icon" href="/favicon.svg" type="image/svg+xml">\n<link rel="apple-touch-icon" href="/apple-touch-icon.png">\n<link rel="stylesheet" href="/vendor/site-header.css">\n<link rel="stylesheet" href="/vendor/chrome.css?v=20261215a">\n</head>\n<body>\n%s\n</body>\n</html>\n'
           % (E(title), E(desc, True), BASE, E(title, True), E(desc, True), BASE, BASE, inner))
    d = os.path.join(PUB, "about"); os.makedirs(d, exist_ok=True)
    with open(os.path.join(d, "index.html"), "w", encoding="utf-8") as f:
        f.write(out)


# ----------------------------------------------------------------------------------------------------- marketplace
def marketplace():
    """The Marketplace ownership approved on November 30, 2026: a store with filters and an animated agent on every listing.
    Its markup, styles and script are in templates/marketplace.html."""
    title = "Agentic Marketplace: business agents by subscription | Moses Agentic"
    desc = "Tested, approved business agents and agent teams for enterprises. Filter by industry, function and price, and watch each one work."
    inner = open(os.path.join(PUB, "..", "templates", "marketplace.html"), encoding="utf-8").read().replace("{{year}}", str(YEAR))
    out = ('<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n'
           '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">\n'
           '<title>%s</title>\n<meta name="description" content="%s">\n<link rel="canonical" href="%s/marketplace/">\n'
           '<meta name="robots" content="index, follow">\n<meta property="og:type" content="website">\n'
           '<meta property="og:site_name" content="Moses Agentic">\n<meta property="og:title" content="%s">\n'
           '<meta property="og:description" content="%s">\n<meta property="og:url" content="%s/marketplace/">\n'
           '<meta property="og:image" content="%s/og.png">\n<meta name="theme-color" content="#FFFFFF">\n'
           '<link rel="icon" href="/favicon.svg" type="image/svg+xml">\n<link rel="apple-touch-icon" href="/apple-touch-icon.png">\n<script src="/vendor/cart.js?v=20261214m" defer></script>\n<link rel="stylesheet" href="/vendor/site-header.css">\n<link rel="stylesheet" href="/vendor/chrome.css?v=20261215a">\n</head>\n<body>\n%s\n</body>\n</html>\n'
           % (E(title), E(desc, True), BASE, E(title, True), E(desc, True), BASE, BASE, inner))
    d = os.path.join(PUB, "marketplace"); os.makedirs(d, exist_ok=True)
    with open(os.path.join(d, "index.html"), "w", encoding="utf-8") as f:
        f.write(out)


def sell():
    ways = ('<div class="cards two">'
            '<article class="card big"><span class="tag">You build it</span><p class="pct">50 / 50</p>'
            '<p>We list and sell your agent. You keep 50% of what the Marketplace nets from its sales.</p></article>'
            '<article class="card big"><span class="tag">We build it with you</span><p class="pct">30 / 70</p>'
            '<p>We build the agent around your know-how and list it. You keep 30% of what the Marketplace nets from its sales.</p></article></div>')
    steps = ('<ol class="steps"><li><b>Submit</b><span>Send us the agent, its user manual, a full description book and its use cases.</span></li>'
             '<li><b>We test</b><span>We run it through our system for bugs, security issues and flaws, and check that it does what it says.</span></li>'
             '<li><b>We decide</b><span>We review the results and the use cases, then approve or decline the listing.</span></li>'
             '<li><b>Listed</b><span>Approved agents go on the Marketplace, priced from $99 to $599 a month.</span></li></ol>')
    pay = ('<ol class="steps two"><li><b>Buyers pay Moses Agentic</b><span>Buyers subscribe and check out on the Marketplace.</span></li>'
           '<li><b>We figure your share</b><span>Your share is taken from what we net after any bundle discount and payment processing fees.</span></li>'
           '</ol>')
    extra = ('<label>Your agent<select name="built"><option>I have built an agent</option><option>I want Moses Agentic to build it with me</option></select></label>')
    body = (
        hero("For sellers", "List your agent on the *Marketplace*",
             "You know your business and your trade. Turn that into an agent other enterprises subscribe to.",
             [btn("Apply to sell", "#contact", False, ""), btn("See the Marketplace", "/marketplace/", True)])
        + sec(head("Two ways to sell", "Build it yourself, or <em>build it with us.</em>") + ways)
        + sec(head("Approval", "Every listing is <em>reviewed first.</em>") + steps, "soft")
        + sec(head("Getting paid", "One checkout. <em>One monthly payout.</em>") + pay
              + '<p class="note">In a bundle of three, each agent is sold at 15% off, and your share follows the price paid.</p>')
        + form("Seller application", "Apply to sell.", "", extra, "What does the agent do?", "Send application")
    )
    page("/marketplace/sell/", "Sell your agent on the Marketplace | Moses Agentic",
         "List your business agent on the Moses Agentic Marketplace. Reviewed before listing, sold by subscription, paid out monthly.", body, "/marketplace/")


# -------------------------------------------------------------------------------------------------------- services
PAGES = {"web": "/services/websites/", "social": "/services/social/", "agentic": "/services/agentic/"}


def services():
    SVC3 = [
        ("web", '<svg viewBox="0 0 48 48"><rect x="6" y="9" width="36" height="26" rx="5"/><path d="M6 16h36"/><path d="M18 41h12M24 35v6"/></svg>',
         "Website", "Designed, built, launched on your domain and managed every month.", 149),
        ("social", '<svg viewBox="0 0 48 48"><circle cx="14" cy="24" r="5"/><circle cx="34" cy="13" r="5"/><circle cx="34" cy="35" r="5"/><path d="m18.5 21.5 11-6M18.5 26.5l11 6"/></svg>',
         "Social media", "Your pages set up, your posts scheduled and published, managed every month.", None),
        ("agentic", '<svg viewBox="0 0 48 48"><rect x="10" y="14" width="28" height="22" rx="7"/><circle cx="19" cy="25" r="2.5"/><circle cx="29" cy="25" r="2.5"/><path d="M24 14V8M21 8h6M6 23v6M42 23v6"/></svg>',
         "Agentic", "Agents and digital executives that do real work in your business, run by us.", None),
    ]
    # Plans with prices and a Stripe checkout per term (Max, December 2, 2026: click and go straight to Stripe).
    SB = "https://buy.stripe.com/"
    def plan(tag, name, lead, items, terms, note=""):
        url = lambda lk: lk if (":" in lk or lk.startswith("/")) else SB + lk
        pills = "".join('<button type="button" role="radio" aria-checked="%s" data-price="%s" data-per="%s" data-link="%s" data-code="%s"%s>%s</button>'
                        % ("true" if i == 0 else "false", pr, E(per, True), url(lk), code, "" if code else ' data-btn="Request this plan"', E(lb)) for i, (lb, pr, per, lk, code) in enumerate(terms))
        first = terms[0]
        return ('<article class="card plan" id="plan-%s"><h3 class="pg-h3">%s</h3>%s'
                '<div class="terms" role="radiogroup" aria-label="Plan length">%s</div>'
                '<p class="pp"><b>$%s</b> a month<small>%s</small></p>'
                '<a class="ms-btn go" href="%s" data-cart="%s">Add to cart</a></article>'
                % (tag.lower(), E(name), ul(items + ([note] if note else [])), pills, first[1], E(first[2]), url(first[3]), first[4]))
    # Max, December 14, 2026: build and management included in every plan; up to 25 pages; $149 / $199 / $249.
    # The monthly plan's Stripe link is not made yet (Stripe needs signing in again), so it opens an email for now.
    web = plan("Web", "Websites, built and managed",
               "",
               ["Up to 25 pages", "Custom design for your brand", "Mobile-friendly on every screen",
                "Contact and quote forms", "Booking and scheduling links", "Photo galleries and maps",
                "Set up for search (SEO basics)", "Google Analytics set up", "Hosting and SSL security",
                "Launched on your domain", "Monthly updates and support"],
               [("24 months", 149, "24-month plan. Build and management included.", "7sY14m79x4n1gmv1uL0co06", "website-24"),
                ("12 months", 199, "12-month plan. Build and management included.", "fZu3cufG3bPt1rB7T90co07", "website-12"),
                ("Monthly", 249, "Month to month. Build and management included.", "/subscribe/?p=website-m2m", "website-m2m")],
               "You own your domain and content")
    # Social media is priced by quote (Max, December 14, 2026): it depends on how many platforms a business uses.
    # The person writes to us themselves (an email they send); nothing goes out to them automatically.
    social = ('<article class="card plan" id="plan-social"><h3 class="pg-h3">Social media, run for you</h3>'
              + ul(["Setup and configuration of your social media accounts", "Google Business Profile, Meta Business, YouTube and every other platform you use",
                    "Posts planned, published and managed for you", "Analytics on your reach, followers and engagement",
                    "Campaigns adjusted and managed to reach the right audience", "You send the photos, videos and copy, or we refer you to trusted creators"]) +
              '<p class="pp"><b>Custom quote</b><small>Priced by how many platforms you use and how often you post.</small></p>'
              '<a class="ms-btn go" data-quote href="mailto:welcome@mosesagentic.com?subject=Social%20media%20quote&amp;body=Hi%2C%20I%20would%20like%20a%20quote%20for%20social%20media%20management.%0D%0A%0D%0ABusiness%20name%3A%0D%0AWebsite%3A%0D%0APlatforms%20%28for%20example%20Instagram%2C%20Facebook%2C%20TikTok%2C%20X%2C%20YouTube%29%3A%0D%0AHow%20often%20you%20would%20like%20us%20to%20post%3A%0D%0ABest%20phone%20number%3A">Request a quote</a></article>')
    # Managed agents are tailored to each client and priced by quote (Max, December 14, 2026). Ready-made agents keep their prices on the Marketplace.
    agentic = ('<article class="card plan" id="plan-agentic"><h3 class="pg-h3">Agents and digital executives</h3>'
               + ul(["Agents and digital executives built around how your business works", "Or ready-made agents for your industry",
                     "Connected to the tools you already use", "Set up to learn your rules and how you work", "Run and watched by us every day",
                     "Everything prepared as a draft for your approval"]) +
               '<p class="pp"><b>Custom quote</b><small>Tailored to your business: priced by what the agents handle and the tools they connect to.</small></p>'
               '<a class="ms-btn go" data-quote href="mailto:welcome@mosesagentic.com?subject=Agents%20quote&amp;body=Hi,%20I%20would%20like%20a%20quote%20for%20agents%20or%20digital%20executives.%0D%0A%0D%0ABusiness%20name%3A%0D%0AWebsite%3A%0D%0AWhat%20you%20would%20like%20the%20agents%20to%20handle%3A%0D%0ATools%20you%20use%20today%3A%0D%0ABest%20phone%20number%3A">Request a quote</a>'
               '<a class="ms-btn ghost go2" href="/marketplace/">Browse ready-made agents</a></article>')
    fine = '<p class="note fine">Plans renew automatically each month at the price shown, for the term you choose, until you cancel. Cancel by emailing welcome@mosesagentic.com; it takes effect at the end of the period you have paid for. Taxes may apply. See the <a href="/terms/">Terms</a> and <a href="/disclosures/#subscriptions">Disclosures</a>.</p>'
    dlg = lambda k, card: ('<dialog class="svc-dlg" id="dlg-%s" aria-label="%s plans"><button type="button" class="svc-x" aria-label="Close">&times;</button>%s%s</dialog>'
                           % (k, k.title(), card, fine))
    dialogs = ""   # every service now opens its own page
    opener = ('<script>(function(){var d=document;d.addEventListener("click",function(e){var t=e.target.closest&&e.target.closest("[data-dlg]");'
              'if(t){var g=d.getElementById(t.dataset.dlg);if(g&&g.showModal){g.showModal();}return;}'
              'var x=e.target.closest&&e.target.closest(".svc-x,.svc-dlg [data-cart],.svc-dlg a");if(x){var o=x.closest("dialog");if(o)o.close();}});'
              'd.querySelectorAll(".svc-dlg").forEach(function(g){g.addEventListener("click",function(e){if(e.target===g)g.close();});});})();</script>')
    body = (
        S.hero('<h1 class="ms-h1 svc-h1">We build it, deploy it and <span class="ms-hl">operate it</span></h1>'
               + '<div class="svc3">' + "".join(
                   ('<a class="svc" href="%s">' % PAGES[k] if k in PAGES else '<button type="button" class="svc" data-dlg="dlg-%s">' % k)
                   + '<span class="svc-ic" aria-hidden="true">%s</span><b>%s</b><span class="svc-l">%s</span>'
                   '<span class="svc-p">%s</span><span class="svc-go">%s <span aria-hidden="true">&rarr;</span></span>'
                   % (ic, E(n), E(l), ("From <b>$%s</b> a month" % pr) if pr else "<b>Custom quote</b>", {"web": "See our websites", "social": "See social media", "agentic": "See our agents"}.get(k, "See plans"))
                   + ('</a>' if k in PAGES else '</button>') for k, ic, n, l, pr in SVC3) + '</div>'
               ).replace('class="ms-hero"', 'class="ms-hero svc-top"', 1)
        + dialogs
    )
    page("/services/", "Services: web, social and agentic, built, deployed and operated | Moses Agentic",
         "Moses Agentic builds, deploys and operates websites, social media and business agents. Take one stage or all three.",
         body + opener + '<script src="/vendor/cart.js?v=20261214m" defer></script>', "/services/")
    websites(web, fine)
    socialpage(social, fine)
    agenticpage(agentic, fine)


# Websites page (Max, December 14, 2026): a tilted, moving wall of what we have built (websites, apps and
# operating systems), a phone scrolling through BizziLaw, and the website plans in a strip at the bottom.
# Client names, logos and contact details are removed from the client-site photos.
WALL = [("Website", "woodmere-d"), ("Operating system", "d-bz-home"), ("App", "d-sp-dash"), ("Website", "boulder-d"),
        ("Operating system", "d-bz-matters"), ("App", "d-fc-app"), ("Website", "d-bz-site"), ("Operating system", "d-bz-calendar"),
        ("App", "d-sp-check"), ("Website", "moses-d"), ("Operating system", "d-bz-invoices"), ("App", "d-fc-site"),
        ("Website", "services-d"), ("Operating system", "d-bz-approvals"), ("App", "d-sp-site"), ("Operating system", "d-bz-trust"),
        ("App", "d-sp-act"), ("Operating system", "d-bz-frontdoor")]


SVC_TABS = [("/services/websites/", "Websites"), ("/services/social/", "Social media"), ("/services/agentic/", "Agentic")]


def svc_tabs(cur):
    """Links between the three service pages (Max, December 14, 2026)."""
    return ('<nav class="wsc-tabs" aria-label="Managed services">' + "".join(
        '<a href="%s"%s>%s</a>' % (h, ' aria-current="page"' if h == cur else "", n) for h, n in SVC_TABS) + '</nav>')


def websites(web, fine):
    cols = [[] for _ in range(5)]
    for i, t in enumerate(WALL * 2):
        cols[i % 5].append(t)
    wall = "".join('<div class="wsc-col" style="--d:%ss;--o:%s%%">%s</div>' % (40 + i * 7, -i * 9, "".join(
        '<figure><img src="img/%s.webp" alt="" decoding="async"></figure>' % k
        for j, (lab, k) in enumerate(c * 2))) for i, c in enumerate(cols))
    card = web.replace('<h3 class="pg-h3">Websites, built and managed</h3>', "", 1).replace('<div class="terms"', '<p class="wsx-plans">Select your plan</p><div class="terms"', 1).replace('<ul>', '<p class="wsx-lab">What&rsquo;s included</p><ul>', 1)
    panel = ('<section class="wsx-panel strip" id="wsx-panel" aria-labelledby="wsx-h">'
             '<div id="wsx-body"><div class="wsx-l"><h2 class="wsx-h" id="wsx-h">Websites, built and managed</h2><p class="wsx-incl">For one low monthly subscription.</p><p class="wsx-bundle">Bundle with our other services for better pricing. <a href="https://calendar.app.google/SziK8xiAre7NxCrR6" target="_blank" rel="noopener">Book a call with us</a></p></div>%s%s</div></section>' % (card, fine))
    phone = ('<div class="wsc-ph" aria-hidden="true"><div class="wsc-scr"><img src="img/m-bz-home.webp" alt="" width="720" height="6646"></div><i></i></div>')
    hero = (svc_tabs("/services/websites/") + '<section class="wsc" aria-label="What we have built"><div class="wsc-wall" aria-hidden="true">%s</div><div class="wsc-shade"></div>'
            '<div class="wsc-copy"><h1>Everything we <em>build</em>, running for you.</h1></div>%s</section>' % (wall, phone))
    # one screen: the wall runs on its own, the plans and the footer sit under it (Max, December 14, 2026)
    js = ('<script>(function(){'
          'var im=document.querySelector(".wsc-scr img"),sc=document.querySelector(".wsc-scr"),t=0;'
          'if(!matchMedia("(prefers-reduced-motion: reduce)").matches){(function f(){var m=im.offsetHeight-sc.offsetHeight;if(m>0){t+=.5;im.style.transform="translateY("+(-(t%m))+"px)";}requestAnimationFrame(f);})();}})();</script>')
    page("/services/websites/", "Websites we build and manage | Moses Agentic",
         "Websites designed, built, launched on your domain and run every month by Moses Agentic. See websites we have built and the plans.",
         hero + panel + js + '<script src="/vendor/cart.js?v=20261214m" defer></script>', "/services/")


# Social media page (Max, December 14, 2026): the Websites page's layout, with the platforms' logos and
# analytics dashboards moving on the wall. The dashboards are our own illustrations with sample numbers, marked
# "Sample data"; they are not screenshots of anyone's account. Logos: Simple Icons (CC0), each platform's own mark.
SOCIAL = [("instagram", "Instagram", "#E4405F"), ("facebook", "Facebook", "#0866FF"), ("tiktok", "TikTok", "#000000"),
          ("x", "X", "#000000"), ("youtube", "YouTube", "#FF0000"),
          ("pinterest", "Pinterest", "#BD081C"), ("threads", "Threads", "#000000"), ("snapchat", "Snapchat", "#FFFC00"),
          ("google", "Google Business Profile", "#4285F4"), ("whatsapp", "WhatsApp", "#25D366"), ("reddit", "Reddit", "#FF4500"),
          ("bluesky", "Bluesky", "#0285FF"), ("meta", "Meta", "#0467DF"), ("googleanalytics", "Google Analytics", "#E37400")]


def _icon(k, fill="#fff"):
    import json
    d = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "social_icons.json")))[k]
    return '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="%s" d="%s"/></svg>' % (fill, d)


def _line(vals, w=260, h=70, col="#1F6FFF"):
    lo, hi = min(vals), max(vals); n = len(vals) - 1
    pts = ["%.1f,%.1f" % (i * w / n, h - 6 - (v - lo) / ((hi - lo) or 1) * (h - 12)) for i, v in enumerate(vals)]
    return ('<svg class="sd-ch" viewBox="0 0 %d %d" preserveAspectRatio="none" aria-hidden="true"><path d="M%s L%d,%d L0,%d Z" fill="%s" opacity=".12"/>'
            '<polyline points="%s" fill="none" stroke="%s" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/></svg>'
            % (w, h, " L".join(pts), w, h, h, col, " ".join(pts), col))


def _bars(vals, w=260, h=70, col="#1F6FFF"):
    hi = max(vals); bw = w / len(vals)
    return ('<svg class="sd-ch" viewBox="0 0 %d %d" preserveAspectRatio="none" aria-hidden="true">%s</svg>'
            % (w, h, "".join('<rect x="%.1f" y="%.1f" width="%.1f" height="%.1f" rx="2" fill="%s" opacity="%s"/>'
                             % (i * bw + 2, h - v / hi * (h - 4), bw - 4, v / hi * (h - 4), col, ".55" if i < len(vals) - 1 else "1") for i, v in enumerate(vals))))


def _dash(k, title, period, stats, chart, col):
    return ('<div class="sd"><div class="sd-hd"><span class="sd-ic" style="background:%s">%s</span><b>%s</b><small>%s</small></div>'
            '<div class="sd-st">%s</div>%s<span class="sd-s">Sample data</span></div>'
            % (col, _icon(k, "#111" if col == "#FFFC00" else "#fff"), E(title), E(period),
               "".join('<div><span>%s</span><b>%s</b><i class="%s">%s</i></div>' % (E(a), E(b), "dn" if c.startswith("-") else "up", E(c)) for a, b, c in stats),
               chart))


def quote_dialog(lead, title, ask, hint, intro="Tell us a little about your business and we will send you a quote.", send="Request a quote"):
    """Request a quote opens this form on the page (December 14, 2026: a mail link does nothing on computers with no
    email program set up). It posts to the same lead endpoint as the site's other request forms."""
    return ('<dialog class="svc-dlg qdlg" id="quote" aria-labelledby="quote-h"><button type="button" class="svc-x" aria-label="Close">&times;</button>'
            '<h2 class="qd-h" id="quote-h">%s</h2><p class="qd-p">%s</p>'
            '<form data-lead="%s" novalidate>'
            '<label class="hp" aria-hidden="true">Website<input name="website" tabindex="-1" autocomplete="off"></label>'
            '<div class="two"><label>Name<input name="name" autocomplete="name" required></label>'
            '<label>Business<input name="company" autocomplete="organization"></label></div>'
            '<div class="two"><label>Email<input name="email" type="email" autocomplete="email"></label>'
            '<label>Phone<input name="phone" type="tel" autocomplete="tel"></label></div>'
            '<label>%s<input name="interest" placeholder="%s"></label>'
            '<label>Anything else we should know?<textarea name="message" rows="3"></textarea></label>'
            '<p class="err" role="alert" hidden></p>'
            '<button class="ms-btn" type="submit">%s</button>'
            '<a class="ms-btn ghost qd-book" href="https://calendar.app.google/SziK8xiAre7NxCrR6" target="_blank" rel="noopener">Book a call to discuss your project</a>'
            '<p class="qd-or">Or email <a href="mailto:welcome@mosesagentic.com">welcome@mosesagentic.com</a></p></form></dialog>'
            '<script>(function(){var d=document.getElementById("quote");document.addEventListener("click",function(e){'
            'var b=e.target.closest&&e.target.closest("[data-quote]");if(b&&d&&d.showModal){e.preventDefault();d.showModal();var n=d.querySelector("input[name=name]");if(n)n.focus();return;}'
            'if(e.target.closest&&e.target.closest("#quote .svc-x"))d.close();});if(d)d.addEventListener("click",function(e){if(e.target===d)d.close();});})();</script>'
            % (E(title), E(intro), E(lead, True), E(ask), E(hint, True), E(send)))


def socialpage(social, fine):
    dashes = [
        _dash("googleanalytics", "Google Analytics", "Last 28 days", [("Users", "12.4K", "+18%"), ("Sessions", "18.9K", "+12%"), ("Engagement", "61%", "+4%")],
              _line([30, 34, 31, 38, 42, 40, 47, 52, 49, 58, 61, 66], col="#E37400"), "#E37400"),
        _dash("meta", "Meta Business Suite", "Facebook and Instagram, 30 days", [("Reach", "48.2K", "+23%"), ("Interactions", "3.1K", "+9%"), ("Followers", "+412", "+6%")],
              _bars([12, 15, 11, 18, 21, 17, 24, 27, 22, 30], col="#0467DF"), "#0467DF"),
        _dash("x", "X", "Last 28 days", [("Impressions", "31.5K", "+14%"), ("Engagements", "1.9K", "+7%"), ("Profile visits", "740", "+11%")],
              _bars([9, 11, 8, 13, 15, 12, 16, 19, 17, 21], col="#111111"), "#000000"),
        _dash("tiktok", "TikTok", "Last 28 days", [("Video views", "96.3K", "+42%"), ("Likes", "8.8K", "+27%"), ("Followers", "+1.2K", "+19%")],
              _line([10, 14, 12, 21, 26, 24, 35, 41, 38, 52], col="#FE2C55"), "#000000"),
        _dash("youtube", "YouTube", "Last 28 days", [("Views", "14.1K", "+16%"), ("Watch time", "620 h", "+12%"), ("Subscribers", "+238", "+9%")],
              _bars([7, 9, 8, 10, 12, 11, 14, 13, 16, 18], col="#FF0000"), "#FF0000"),
        _dash("instagram", "Instagram", "Last 30 days", [("Reach", "27.9K", "+21%"), ("Profile visits", "2.4K", "+13%"), ("Saves", "530", "+17%")],
              _line([15, 17, 16, 20, 19, 24, 27, 26, 31, 34], col="#E4405F"), "#E4405F"),
        _dash("google", "Google Business Profile", "Last 30 days", [("Searches", "5.6K", "+10%"), ("Calls", "142", "+8%"), ("Directions", "318", "+12%")],
              _bars([8, 9, 11, 10, 12, 13, 12, 15, 14, 16], col="#4285F4"), "#4285F4"),
    ]
    logos = ['<div class="sl" style="background:%s"><span>%s</span><b style="color:%s">%s</b></div>'
             % (c, _icon(k, "#111" if c == "#FFFC00" else "#fff"), "#111" if c == "#FFFC00" else "#fff", E(n)) for k, n, c in SOCIAL]
    tiles = []
    for i in range(max(len(dashes), len(logos))):
        if i < len(dashes): tiles.append(dashes[i])
        if i < len(logos): tiles.append(logos[i])
    cols = [[] for _ in range(5)]
    for i, t in enumerate(tiles * 2):
        cols[i % 5].append(t)
    wall = "".join('<div class="wsc-col" style="--d:%ss;--o:%s%%">%s</div>' % (40 + i * 7, -i * 9, "".join('<figure class="sx">%s</figure>' % t for t in c * 2))
                   for i, c in enumerate(cols))
    # the phone: a feed of posts across the channels (Max, December 14, 2026: Instagram photos, Facebook, X, TikTok, YouTube)
    def head(k, col, name, when):
        return ('<div class="pf-h"><span class="fi" style="background:%s">%s</span><div><b>%s</b><small>%s</small></div></div>'
                % (col, _icon(k, "#111" if col == "#FFFC00" else "#fff"), E(name), E(when)))
    heart = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21s-7.5-4.6-9.5-9.3C1 7.9 3.6 4.5 7 4.5c2 0 3.6 1.1 5 3 1.4-1.9 3-3 5-3 3.4 0 6 3.4 4.5 7.2C19.5 16.4 12 21 12 21z"/></svg>'
    play = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14l11-7z"/></svg>'
    posts = [
        '<li class="pf ig">%s<img src="img/cafe.webp" alt="" loading="lazy"><div class="pf-a">%s<span>1,284 likes</span></div><p><b>yourbrand</b> New menu, starting this weekend.</p></li>' % (head("instagram", "#E4405F", "Instagram", "2 hours ago"), heart),
        '<li class="pf fb">%s<p>We are open late this Friday. Come by and see the new space.</p><img src="img/lobby.webp" alt="" loading="lazy"><div class="pf-a"><span>Like · 236</span><span>Comment · 18</span><span>Share · 9</span></div></li>' % head("facebook", "#0866FF", "Facebook", "Yesterday"),
        '<li class="pf x">%s<p>Three things every owner should check before signing a lease. A short thread.</p><div class="pf-a"><span>Reposts 42</span><span>Likes 318</span><span>Views 12.4K</span></div></li>' % head("x", "#000000", "X", "5 hours ago"),
        '<li class="pf tt">%s<div class="pf-v" style="background-image:url(img/store.webp)"><span class="pl">%s</span><span class="tag">0:28</span></div><div class="pf-a"><span>46.2K views</span><span>3.1K likes</span></div></li>' % (head("tiktok", "#000000", "TikTok", "Today"), play),
        '<li class="pf yt">%s<div class="pf-v wide" style="background-image:url(img/office.webp)"><span class="pl red">%s</span><span class="tag">4:12</span></div><p><b>How we plan a month of content</b></p><div class="pf-a"><span>8.9K views</span><span>2 days ago</span></div></li>' % (head("youtube", "#FF0000", "YouTube", "Channel"), play),
        '<li class="pf ig">%s<img src="img/tower.webp" alt="" loading="lazy"><div class="pf-a">%s<span>962 likes</span></div><p><b>yourbrand</b> Our new location is open.</p></li>' % (head("instagram", "#E4405F", "Instagram", "3 days ago"), heart),
    ]
    feed = "".join(posts)
    phone = ('<div class="wsc-ph" aria-hidden="true"><div class="wsc-scr sp-scr"><div class="sp-hd"><b>Your channels</b><small>Posted for you · sample</small></div>'
             '<ul class="pf-feed">%s%s</ul></div><i></i></div>' % (feed, feed))
    hero = (svc_tabs("/services/social/") + '<section class="wsc wsc-social" aria-label="Social media we run"><div class="wsc-wall" aria-hidden="true">%s</div><div class="wsc-shade"></div>'
            '<div class="wsc-copy"><h1>Every channel, <em>running</em> for you.</h1></div>%s</section>' % (wall, phone))
    card = social.replace('<h3 class="pg-h3">Social media, run for you</h3>', "", 1).replace('<p class="pp">', '<p class="wsx-plans">Pricing</p><p class="pp">', 1).replace('<ul>', '<p class="wsx-lab">What&rsquo;s included</p><ul>', 1)
    panel = ('<section class="wsx-panel strip" id="wsx-panel" aria-labelledby="wsx-h">'
             '<div id="wsx-body"><div class="wsx-l"><h2 class="wsx-h" id="wsx-h">Social media, run for you</h2>'
             '<p class="wsx-incl">One monthly subscription, quoted for your platforms.</p><p class="wsx-bundle">Bundle with our other services for better pricing. <a href="https://calendar.app.google/SziK8xiAre7NxCrR6" target="_blank" rel="noopener">Book a call with us</a></p></div>%s%s</div></section>' % (card, fine))
    page("/services/social/", "Social media we run for you | Moses Agentic",
         "Moses Agentic sets up and runs your social media: Instagram, Facebook, TikTok, X, YouTube and more, posted and tracked every month.",
         hero + panel + quote_dialog("Social media quote", "Get a social media quote", "Which platforms do you use?", "For example Instagram, Facebook, TikTok, YouTube") + '<script src="/vendor/cart.js?v=20261214m" defer></script>', "/services/")


# Agentic page (Max, December 14, 2026): the same layout, with snapshots of the agents and agent apps we built
# (the Marketplace listings and their windows, BizziLaw, SurveyPass and Family Concierge) moving on the wall.
AGENT_WALL = (["card-%d" % i for i in range(9)] + ["sheet-%d" % i for i in range(9)]
              + ["../../websites/img/d-bz-home", "../../websites/img/d-sp-dash", "../../websites/img/d-fc-app", "../../websites/img/d-bz-matters",
                 "../../websites/img/d-sp-check", "../../websites/img/d-bz-approvals"])


def agenticpage(agentic, fine):
    order = []
    cards, sheets, apps = AGENT_WALL[:9], AGENT_WALL[9:18], AGENT_WALL[18:]
    for i in range(9):
        order += [cards[i], sheets[(i + 4) % 9]] + ([apps[i % len(apps)]] if i % 2 == 0 else [])
    cols = [[] for _ in range(5)]
    for i, k in enumerate(order):
        cols[i % 5].append(k)
    wall = "".join('<div class="wsc-col" style="--d:%ss;--o:%s%%">%s</div>' % (40 + i * 7, -i * 9, "".join(
        '<figure><img src="img/%s.webp" alt="" decoding="async"></figure>' % k for k in c * 2)) for i, c in enumerate(cols))
    phone = ('<div class="wsc-ph" aria-hidden="true"><div class="wsc-scr"><img src="img/m-fc-app.webp" alt="" width="720" height="4737"></div><i></i></div>')
    hero = (svc_tabs("/services/agentic/") + '<section class="wsc" aria-label="Agents we built"><div class="wsc-wall" aria-hidden="true">%s</div><div class="wsc-shade"></div>'
            '<div class="wsc-copy"><h1>Every agent, <em>running</em> for you.</h1></div>%s</section>' % (wall, phone))
    card = agentic.replace('<h3 class="pg-h3">Agents and digital executives</h3>', "", 1).replace('<p class="pp">', '<p class="wsx-plans">Pricing</p><p class="pp">', 1).replace('<ul>', '<p class="wsx-lab">What&rsquo;s included</p><ul>', 1)
    panel = ('<section class="wsx-panel strip" id="wsx-panel" aria-labelledby="wsx-h">'
             '<div id="wsx-body"><div class="wsx-l"><h2 class="wsx-h" id="wsx-h">Agents and digital executives</h2>'
             '<p class="wsx-incl">One monthly subscription, quoted for your business.</p><p class="wsx-bundle">Bundle with our other services for better pricing. <a href="https://calendar.app.google/SziK8xiAre7NxCrR6" target="_blank" rel="noopener">Book a call with us</a></p></div>%s%s</div></section>' % (card, fine))
    js = ('<script>(function(){'
          'var im=document.querySelector(".wsc-scr img"),sc=document.querySelector(".wsc-scr"),t=0;'
          'if(!matchMedia("(prefers-reduced-motion: reduce)").matches){(function f(){var m=im.offsetHeight-sc.offsetHeight;if(m>0){t+=.5;im.style.transform="translateY("+(-(t%m))+"px)";}requestAnimationFrame(f);})();}})();</script>')
    page("/services/agentic/", "Agents and digital executives, run for you | Moses Agentic",
         "Moses Agentic builds and runs agents and digital executives for your business: ready-made from the Marketplace or custom, connected to your tools and watched by us.",
         hero + panel + quote_dialog("Agents quote", "Get a quote for agents", "What should the agents handle?", "For example intake calls, bookkeeping, proposals") + js + '<script src="/vendor/cart.js?v=20261214m" defer></script>', "/services/")


# --------------------------------------------------------------------------------------------------------- academy
def academy():
    cards = ('<div class="cards four">'
             '<article class="card"><h3 class="pg-h3">Use AI</h3><p>Learn to use AI well in everyday work.</p></article>'
             '<article class="card"><h3 class="pg-h3">Build agents</h3><p>Learn to build, deploy and operate agents of your own.</p></article>'
             '<article class="card"><h3 class="pg-h3">Sell what you build</h3><p>Agents you build can be listed on the Marketplace once they pass review.</p>%s</article>'
             '<article class="card"><h3 class="pg-h3">Consulting</h3><p>One on one, for individuals.</p>%s</article></div>'
             % ('<a class="ms-btn ghost" href="/marketplace/sell/">How selling works</a>', btn("Book consulting", "#contact", True, "Consulting")))
    extra = '<label>I am interested in<select name="built"><option>Learning to use AI</option><option>Building agents</option><option>Consulting</option></select></label>'
    body = (
        hero("Academy · for individuals", "Learn AI. Build agents. *Sell what you build*",
             "",
             [btn("Join the Academy", "#contact", False, ""), btn("Book consulting", "#contact", True, "Consulting")])
        + sec(head("What you get", "From first prompt to <em>your own agent.</em>") + cards)
        + form("Academy", "Join the Academy.", "Tell us where you are starting from and we will point you to the right first step.", extra, "What do you want to learn?", "Send")
    )
    page("/academy/", "Academy: learn AI and build agents | Moses Agentic",
         "The Moses Agentic Academy teaches individuals to use AI and to build, deploy and operate agents, with one-on-one consulting.", body, "/academy/")


FLOOR = "20261223s"
DESKS = (
    ("cre", "CRE Finance", "Graham", "Debt and equity for commercial real estate.",
     ("Purchase, refinance, bridge and construction loans", "Mezzanine, preferred and joint venture equity", "Multifamily, mixed-use, retail, office, industrial and hospitality")),
    ("ci", "C&amp;I Finance", "Andre", "Credit for operating companies.",
     ("Working capital and lines of credit", "Equipment and term loans", "Acquisition financing")),
    ("sales", "Investment Sales", "Claire", "Selling or buying an investment property.",
     ("Pricing and the offering memorandum", "Buyer outreach, with offers compared side by side", "Due diligence through closing")),
    ("lease", "Commercial Leasing", "Rohan", "Space for owners and for tenants.",
     ("Office, retail and industrial", "Rents and lease terms, compared", "From letter of intent to a signed lease")),
    ("research", "Research", "Elena", "The facts behind the deal.",
     ("Rent and sale comparables", "Supply and demand by neighborhood", "Lender and buyer activity")),
    ("uw", "Underwriting &amp; Analysis", "Victor", "The numbers, before a lender asks.",
     ("Rent rolls and operating statements", "Loan sizing and stress tests", "A full financial model and summary")),
)

# what a visitor picks when Marius asks, and the desk he walks them to
PICKS = (("cre", "Finance a property"), ("ci", "Finance a company"), ("sales", "Buy or sell a property"),
         ("lease", "Lease a space"), ("research", "Research a market"), ("uw", "Underwrite a deal"))


def floor():
    """The Agentic Capital Markets floor: Marius introduces his team and walks you to the desk you pick, or you scroll forward on your own (public/vendor/floor.js)."""
    signs = "".join('<button type="button" class="fl-sign" data-desk="%s" style="--late:-%.1fs"><span class="fl-bob"><span class="fl-pane"><b>%s</b><span class="fl-by">%s</span>'
                    '<span class="fl-more"><span><i>%s</i><u>Go to this desk</u></span></span></span></span></button>' % (d[0], n * 1.7, d[1], d[2], d[3]) for n, d in enumerate(DESKS))
    cards = "".join(
        '<article class="fl-card" id="desk-%s" hidden><h2 tabindex="-1">%s</h2><p class="fl-head">%s <i>AI</i> heads this desk</p><p>%s</p><ul>%s</ul>'
        '<button type="button" class="fl-main fl-go">Start a request</button><button type="button" class="fl-x" aria-label="Back to the floor"></button></article>'
        % (d[0], d[1], d[2], d[3], "".join("<li>%s</li>" % x for x in d[4])) for d in DESKS)
    form = ('<form id="ofForm" hidden novalidate><p class="of-heard" id="ofHeard"></p>'
            '<label class="hp" aria-hidden="true">Website<input name="website" tabindex="-1" autocomplete="off"></label>'
            '<div class="two"><label>Your name<input name="name" autocomplete="name" required></label>'
            '<label>Company<input name="company" autocomplete="organization" placeholder="Optional"></label></div>'
            '<div class="two"><label>Email<input name="email" type="email" autocomplete="email"></label>'
            '<label>Phone<input name="phone" type="tel" autocomplete="tel"></label></div>'
            '<p class="err" id="ofErr" role="alert" hidden></p>'
            '<button class="of-main" type="submit" id="ofSend">Send my request</button></form>')
    picks = "".join('<button type="button" data-pick="%s">%s</button>' % p for p in PICKS)
    panel = ('<section class="fl-card fl-qs" id="ofPanel" aria-labelledby="ofLine" hidden>'
             '<div class="fl-ph"><b><span id="ofWho">Graham</span> <i>AI</i></b><span id="ofDesk">CRE Finance desk</span></div>'
             '<p class="of-line" id="ofLine" tabindex="-1" aria-live="polite">So, tell me about the deal.</p>'
             '<div id="ofTell"><button type="button" class="of-mic" id="ofMic" aria-pressed="false"><i></i><span>Tap and tell Graham</span></button>'
             '<label for="ofSaid">Or type it</label><textarea id="ofSaid" rows="4"></textarea>'
             '<button type="button" class="of-main" id="ofNext">Continue</button></div>'
             + form +
             '<div id="ofDone" tabindex="-1" hidden><p class="of-ok">Your request is in.</p><p>Our team will be right back to you, usually within one business day.</p></div>'
             '<p class="of-note" id="ofNote" role="status" hidden></p>'
             '<div class="fl-steps"><button type="button" class="of-back" id="ofBack" hidden>Back</button><span id="ofStep">1 of 4</span></div>'
             '<p class="of-small" id="ofMicNote">A person reviews every request. If you talk, your browser&rsquo;s speech service (it may be Google or Apple) turns your voice into text; we keep only the text you send us.</p>'
             '<button type="button" class="fl-x" id="ofClose" aria-label="Close and go back to the floor"></button></section>')
    up = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12l7-7 7 7M5 20l7-7 7 7"/></svg>'
    return ('<link rel="stylesheet" href="/vendor/floor.css?v=%s">' % FLOOR +
            '<section class="fl" id="floor" aria-label="The Agentic Capital Markets floor"><script>document.getElementById("floor").classList.add("go")</script><div class="fl-stage">'
            '<picture class="fl-still"><source media="(max-aspect-ratio: 1/1)" srcset="/finance/floor/still-p.webp">'
            '<img src="/finance/floor/still.webp" alt="The Agentic Capital Markets floor: six desks in a bright office above Manhattan" fetchpriority="high" width="1920" height="1084"></picture>'
            '<canvas class="fl-view" aria-hidden="true"></canvas>'
            '<div class="fl-signs">' + signs + '</div>'
            '<h1 class="fl-title">Agentic Capital Markets</h1>'
            '<div class="fl-foot"><div class="fl-pick"><p class="fl-says"><b>Marius <i>AI</i></b> <span id="mqSays" aria-live="polite">I&rsquo;m Marius, and this is my team. What are you looking to do?</span></p>'
            '<button type="button" class="fl-hear" id="mqHear"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9z"/><path class="w" d="M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12"/></svg><span class="a">Hear Marius introduce the team</span><span class="b">Turn on his voice</span><span class="c">Skip the introduction</span></button>'
            '<div class="fl-opts" role="group" aria-label="What are you looking to do?">' + picks + '</div></div>'
            '<div class="fl-end"><div class="fl-row"><button type="button" class="fl-on" id="flOn">' + up + '<span id="flHint">Or scroll forward and choose a desk</span></button>'
            '<button type="button" class="fl-main" data-ask-marius>Start a new request</button></div>'
            '<p class="fl-ai">Everyone here is an AI agent. A person reviews every request.</p></div></div>'
            '<button type="button" class="fl-skip" id="flSkip">Skip the walk</button>'
            '<div class="fl-desks">' + cards + '</div>'
            '<button type="button" class="fl-snd" id="ofSound" aria-pressed="false"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9z"/><path class="w" d="M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12"/></svg><span>Sound off</span></button>'
            + panel + '</div></section>'
            '<script src="/vendor/floor.js?v=%s" defer></script>' % FLOOR)


def finance():
    pick = ('<div class="fin-pick" role="group" aria-label="Choose your financing">'
            '<button type="button" class="fin-opt" data-kind="CRE" aria-pressed="false"><b>Commercial real estate</b>'
            '<span>Buy, refinance or build: multifamily, mixed-use, retail, office, industrial and more.</span></button>'
            '<button type="button" class="fin-opt" data-kind="C&amp;I" aria-pressed="false"><b>Commercial &amp; industrial (C&amp;I)</b>'
            '<span>Working capital, lines of credit, equipment and term loans for your operating business.</span></button></div>')

    def f(label, name, ph=""):
        return '<label>%s<input name="%s" placeholder="%s" data-in="%s"></label>' % (label, name, ph, label)

    def sel(label, name, opts):
        return '<label>%s<select name="%s" data-in="%s">%s</select></label>' % (label, name, label, "".join("<option>%s</option>" % o for o in opts))

    cre = ('<fieldset class="fin-set" data-kind="CRE" hidden>'
           + '<div class="two">' + sel("What is the loan for?", "purpose", ["Purchase", "Refinance", "Construction or development", "Bridge or other"])
           + sel("Property type", "ptype", ["Multifamily", "Mixed-use", "Retail", "Office", "Industrial", "Hospitality", "Other"]) + '</div>'
           + '<div class="two">' + f("Property address or city and state", "where", "For example Brooklyn, NY")
           + f("Loan amount you need", "amount", "For example $5,000,000") + '</div>'
           + f("Purchase price or current value (optional)", "value", "For example $8,000,000")
           + '</fieldset>')
    ci = ('<fieldset class="fin-set" data-kind="C&amp;I" hidden>'
          + '<div class="two">' + sel("What is the financing for?", "purpose2", ["Working capital", "Line of credit", "Equipment", "Term loan or expansion", "Acquisition", "Other"])
          + f("Industry", "industry", "For example manufacturing") + '</div>'
          + '<div class="two">' + f("Amount you need", "amount2", "For example $750,000")
          + f("Years in business", "years", "For example 6") + '</div>'
          + f("Annual revenue (optional)", "revenue", "For example $4,000,000")
          + '</fieldset>')
    formbox = ('<div class="fm fin-fm" id="request" hidden><div>' + head("Loan request", "Submit <em>your request.</em>",
               "Provide the key terms. Our agents prepare the request, a person on our team reviews it, and we come back to you with next steps.")
               + '<p class="mail">Or email <a href="mailto:welcome@mosesagentic.com">welcome@mosesagentic.com</a></p></div>'
               '<form data-lead="Agentic Capital Markets loan request" novalidate>'
               '<label class="hp" aria-hidden="true">Website<input name="website" tabindex="-1" autocomplete="off"></label>'
               '<p class="fin-kind" aria-live="polite"></p>' + cre + ci +
               '<div class="two"><label>Your name<input name="name" autocomplete="name" required></label>'
               '<label>Company<input name="company" autocomplete="organization"></label></div>'
               '<div class="two"><label>Email<input name="email" type="email" autocomplete="email"></label>'
               '<label>Phone<input name="phone" type="tel" autocomplete="tel"></label></div>'
               '<label>Anything else we should know? (optional)<textarea name="message"></textarea></label>'
               '<p class="err" role="alert" hidden></p>'
               '<button class="ms-btn" type="submit">Send my loan request</button></form></div>')
    how = ('<div class="cards five">'
           '<article class="card"><h3 class="pg-h3">1. Request</h3><p>You choose commercial real estate or C&amp;I and provide the key terms. It takes a couple of minutes.</p></article>'
           '<article class="card"><h3 class="pg-h3">2. Underwriting package</h3><p>We prepare the financial analysis, market research and offering memorandum for a lender&rsquo;s review.</p></article>'
           '<article class="card"><h3 class="pg-h3">3. Lender placement</h3><p>We bring it to lenders and capital sources that fit, collect their offers and compare them for you.</p></article>'
           '<article class="card"><h3 class="pg-h3">4. Processing</h3><p>From signed term sheet to commitment: the application, appraisal and other reports, lender questions and conditions, tracked step by step with one person owning your deal.</p></article>'
           '<article class="card"><h3 class="pg-h3">5. Closing</h3><p>We coordinate the attorneys, title and insurance, check the numbers with you and stay with you through funding.</p></article></div>')
    body = (
        floor()
        + sec(head("Prefer a form?", "What do you need <em>to finance?</em>", "Select a financing type to submit your request in writing.") + pick, "", "choose")
        + sec(formbox, "", "request-sec")
        + sec(head("How it works", "A defined process, <em>from request to closing.</em>") + how)
        + sec('<p class="pg-sub">Moses Agentic arranges and advises on financing; it is not a lender and does not commit capital. Terms, rates and approval are set by the lenders and are not guaranteed. See our <a href="/disclosures/">disclosures</a>.</p>')
    )
    page("/finance/", "Agentic Capital Markets: commercial real estate and C&I loan requests | Moses Agentic",
         "Agentic Capital Markets: capital advisory for commercial real estate and commercial and industrial financing. We prepare your request, take it to lenders and manage it through closing.", body, "/finance/")


def notfound():
    body = hero("Page not found", "That page has *moved*", "The site has a new structure. Start from one of these.",
                [btn("Marketplace", "/marketplace/"), btn("Services", "/services/", True), btn("Academy", "/academy/", True)])
    page("/404/", "Page not found | Moses Agentic", "This page is not here. Start from the Marketplace, Services or Academy.", body)
    src = os.path.join(PUB, "404", "index.html")
    s = open(src, encoding="utf-8").read().replace('<meta name="robots" content="index, follow">', '<meta name="robots" content="noindex">').replace(
        '<link rel="canonical" href="%s/404/">\n' % BASE, "")
    open(os.path.join(PUB, "404.html"), "w", encoding="utf-8").write(s)
    os.remove(src); os.rmdir(os.path.join(PUB, "404"))


def sitemap():
    urls = ["/", "/about/", "/marketplace/", "/marketplace/sell/", "/services/", "/services/websites/", "/services/social/", "/services/agentic/", "/academy/", "/finance/", "/blog/", "/news/", "/newswire/", "/support/", "/privacy/", "/terms/", "/disclosures/"]
    for sect in ("blog", "news"):
        d = os.path.join(PUB, sect)
        for n in sorted(os.listdir(d)):
            if os.path.isfile(os.path.join(d, n, "index.html")):
                urls.append("/%s/%s/" % (sect, n))
    x = '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' + "".join(
        "  <url><loc>%s%s</loc></url>\n" % (BASE, u) for u in urls) + "</urlset>\n"
    open(os.path.join(PUB, "sitemap.xml"), "w", encoding="utf-8").write(x)


CONSENT = '<script src="/vendor/consent.js" defer></script>'


def consent():
    """The cookie notice (/vendor/consent.js) on the Moses pages that do not use the shared shell head.
    Client sites, proposals and the apps are left alone."""
    for rel in ("index.html", "about/index.html", "marketplace/index.html", "marketplace/sell/index.html", "services/index.html",
                "services/websites/index.html", "academy/index.html",
                "privacy/index.html", "terms/index.html", "disclosures/index.html", "support/index.html", "404.html"):
        p = os.path.join(PUB, rel)
        _consent_file(p)
    # pages built by newswire.py and the blog share the shell head, which now carries the tag; this covers pages built before it
    for sect in ("news", "newswire", "blog", "subscribe"):
        for root, _, files in os.walk(os.path.join(PUB, sect)):
            for n in files:
                if n.endswith(".html"):
                    _consent_file(os.path.join(root, n))


CART = '<script src="/vendor/cart.js?v=20261214m" defer></script>'


def _consent_file(p):
    """The cookie notice, and the cart in the header's top right (December 14, 2026), on every Moses page; the order page is the cart itself."""
    if not os.path.isfile(p):
        return
    s = t = open(p, encoding="utf-8").read()
    if "/vendor/consent.js" not in t and "</head>" in t:
        t = t.replace("</head>", CONSENT + "\n</head>", 1)
    if "/vendor/cart.js?v=20261214m" not in t and "</head>" in t and "/subscribe/" not in p.replace(os.sep, "/"):
        t = t.replace("</head>", CART + "\n</head>", 1)
    if t != s:
        open(p, "w", encoding="utf-8").write(t)


if __name__ == "__main__":
    home(); about(); marketplace(); sell(); services(); academy(); finance(); notfound(); sitemap(); consent()
    print("built")
