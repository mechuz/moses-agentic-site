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
    '\n<link rel="stylesheet" href="/vendor/site-pages.css">\n<script src="/vendor/site-pages.js" defer></script>')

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
    inner = ('<p class="ms-k">%s</p><h1 class="ms-h1">%s</h1><p class="ms-p">%s</p><div class="ms-btns">%s</div>'
             % (E(kicker), hl(h1), E(sub), "".join(btns)))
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
        '<button class="ms-btn" type="submit">%s</button></form></div>' % (E(lead, True), extra, E(interest), E(button)),
        "soft", "contact")


def page(path, title, desc, body, current=""):
    url = BASE + path
    out = ('<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n'
           '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">\n'
           '<title>%s</title>\n<meta name="description" content="%s">\n<link rel="canonical" href="%s">\n'
           '<meta name="robots" content="index, follow">\n<meta property="og:type" content="website">\n'
           '<meta property="og:site_name" content="Moses Agentic">\n<meta property="og:title" content="%s">\n'
           '<meta property="og:description" content="%s">\n<meta property="og:url" content="%s">\n'
           '<meta property="og:image" content="%s/og.png">\n<meta name="theme-color" content="#0B2545">\n%s\n</head>\n<body>\n%s\n<main>\n%s\n</main>\n%s\n%s\n</body>\n</html>\n'
           % (E(title), E(desc, True), url, E(title, True), E(desc, True), url, BASE, HEAD, S.HEADER, body, S.footer(YEAR), S.dock(current)))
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
           '<link rel="icon" href="/favicon.svg" type="image/svg+xml">\n<link rel="apple-touch-icon" href="/apple-touch-icon.png">\n</head>\n<body>\n%s\n</body>\n</html>\n'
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
           '<link rel="icon" href="/favicon.svg" type="image/svg+xml">\n<link rel="apple-touch-icon" href="/apple-touch-icon.png">\n<script src="/vendor/cart.js" defer></script>\n</head>\n<body>\n%s\n</body>\n</html>\n'
           % (E(title), E(desc, True), BASE, E(title, True), E(desc, True), BASE, BASE, inner))
    d = os.path.join(PUB, "marketplace"); os.makedirs(d, exist_ok=True)
    with open(os.path.join(d, "index.html"), "w", encoding="utf-8") as f:
        f.write(out)


def sell():
    ways = ('<div class="cards two">'
            '<article class="card big"><span class="tag">You build it</span><p class="pct">50 / 50</p><h3 class="pg-h3">You built the agent. We list and sell it.</h3>'
            '<p>You keep 50% of what the Marketplace nets from your agent\'s sales.</p></article>'
            '<article class="card big"><span class="tag">We build it with you</span><p class="pct">30 / 70</p><h3 class="pg-h3">You know the trade. We build the agent.</h3>'
            '<p>We build the agent around your know-how and list it. You keep 30% of what the Marketplace nets from its sales.</p></article></div>')
    steps = ('<ol class="steps"><li><b>Submit</b><span>Send us the agent, its user manual, a full description book and its use cases.</span></li>'
             '<li><b>We test</b><span>We run it through our system for bugs, security issues and flaws, and check that it does what it says.</span></li>'
             '<li><b>We decide</b><span>We review the results and the use cases, then approve or decline the listing.</span></li>'
             '<li><b>Listed</b><span>Approved agents go on the Marketplace, priced from $99 to $599 a month.</span></li></ol>')
    pay = ('<ol class="steps three"><li><b>Buyers pay Moses Agentic</b><span>Buyers subscribe and check out on the Marketplace.</span></li>'
           '<li><b>We figure your share</b><span>Your share is taken from what we net after any bundle discount and payment processing fees.</span></li>'
           '<li><b>Paid monthly</b><span>We pay out every seller once a month.</span></li></ol>')
    extra = ('<label>Your agent<select name="built"><option>I have built an agent</option><option>I want Moses Agentic to build it with me</option></select></label>')
    body = (
        hero("Marketplace · for sellers", "List your agent on the *Marketplace*",
             "You know your business and your trade. Turn that into an agent other enterprises subscribe to.",
             [btn("Apply to sell", "#contact", False, ""), btn("See the Marketplace", "/marketplace/", True)])
        + sec(head("Two ways to sell", "Build it yourself, or <em>build it with us.</em>") + ways)
        + sec(head("Approval", "Every listing is <em>reviewed first.</em>", "Nothing is listed until it passes.") + steps, "soft")
        + sec(head("Getting paid", "One checkout. <em>One monthly payout.</em>") + pay
              + '<p class="note">In a bundle of three, each agent is sold at 15% off, and your share follows the price paid.</p>')
        + form("Seller application", "Apply to sell.", "Tell us what your agent does and who it is for.", extra, "What does the agent do?", "Send application")
    )
    page("/marketplace/sell/", "Sell your agent on the Marketplace | Moses Agentic",
         "List your business agent on the Moses Agentic Marketplace. Reviewed before listing, sold by subscription, paid out monthly.", body, "/marketplace/")


# -------------------------------------------------------------------------------------------------------- services
def services():
    SVC3 = [
        ("web", '<svg viewBox="0 0 48 48"><rect x="6" y="9" width="36" height="26" rx="5"/><path d="M6 16h36"/><path d="M18 41h12M24 35v6"/></svg>',
         "Website", "Designed, built, launched on your domain and managed every month.", 149),
        ("social", '<svg viewBox="0 0 48 48"><circle cx="14" cy="24" r="5"/><circle cx="34" cy="13" r="5"/><circle cx="34" cy="35" r="5"/><path d="m18.5 21.5 11-6M18.5 26.5l11 6"/></svg>',
         "Social media", "Your pages set up, your posts scheduled and published, managed every month.", 499),
        ("agentic", '<svg viewBox="0 0 48 48"><rect x="10" y="14" width="28" height="22" rx="7"/><circle cx="19" cy="25" r="2.5"/><circle cx="29" cy="25" r="2.5"/><path d="M24 14V8M21 8h6M6 23v6M42 23v6"/></svg>',
         "Agentic", "Agents and digital executives that do real work in your business, run by us.", 149),
    ]
    rows = [
        ("Web", ["We design and build your website.", "We launch it on your domain.", "We host it, update it and manage it every month."]),
        ("Social", ["We set up your pages and profiles.", "We schedule and publish your posts.", "We manage your pages every month."]),
        ("Agentic", ["We build an agent around how your business works.", "We connect it to your tools and put it to work.", "We run it and watch it for you."]),
    ]
    # Plans with prices and a Stripe checkout per term (Max, December 2, 2026: click and go straight to Stripe).
    SB = "https://buy.stripe.com/"
    def plan(tag, name, lead, items, terms, note=""):
        pills = "".join('<button type="button" role="radio" aria-checked="%s" data-price="%s" data-per="%s" data-link="%s" data-code="%s">%s</button>'
                        % ("true" if i == 0 else "false", pr, E(per, True), SB + lk, code, E(lb)) for i, (lb, pr, per, lk, code) in enumerate(terms))
        first = terms[0]
        return ('<article class="card plan" id="plan-%s"><span class="tag lime">%s</span><h3 class="pg-h3">%s</h3><p>%s</p>%s'
                '<div class="terms" role="radiogroup" aria-label="Plan length">%s</div>'
                '<p class="pp"><b>$%s</b> a month<small>%s</small></p>'
                '<a class="ms-btn go" href="%s" data-cart="%s">Add to cart</a>'
                '<a class="ms-btn ghost go2" href="#contact" data-ask="%s">Questions first? Talk to us</a></article>'
                % (tag.lower(), E(tag), E(name), E(lead), ul(items + ([note] if note else [])), pills, first[1], E(first[2]), SB + first[3], first[4], E(name, True)))
    web = plan("Web", "Website, built and managed",
               "We design and build your website, launch it on your domain, then host, update and manage it every month.",
               ["Build: designed and built for your business", "Deploy: launched on your domain", "Operate: hosting, updates and support"],
               [("24 months", 149, "24-month plan. Build included.", "7sY14m79x4n1gmv1uL0co06", "website-24"),
                ("12 months", 199, "12-month plan. Build included.", "fZu3cufG3bPt1rB7T90co07", "website-12"),
                ("Monthly", 199, "Month to month, plus a one-time $1,999 build.", "bJe7sK0L9g5J6LVehx0co08", "website-m2m")],
               "You own your domain name and your content")
    social = plan("Social", "Social media, run for you",
                  "We set up your pages, then schedule, publish and manage your posts every month.",
                  ["Up to 4 channels you choose", "2 posts a week on each channel", "You send the photos, videos and copy, or we refer you to trusted creators"],
                  [("24 months", 499, "24-month plan.", "5kQ8wO9hF7zdfir6P50co0d", "smm-24"),
                   ("12 months", 549, "12-month plan.", "6oUbJ0ctR6v99Y75L10co0e", "smm-12"),
                   ("Monthly", 599, "Month to month. Cancel any time.", "9B6eVc65t9Hl8U33CT0co0f", "smm-m2m")])
    agentic = ('<article class="card plan" id="plan-agentic"><span class="tag lime">Agentic</span><h3 class="pg-h3">Agents and digital executives</h3>'
               '<p>Ready-made agents for your industry, subscribed by the month, or a custom agent built around how your business works.</p>'
               + ul(["Build: an agent shaped around your work", "Deploy: connected to the tools you use", "Operate: we run it and watch it for you"]) +
               '<p class="pp"><b>From $149</b> a month<small>Ready-made agents on the Marketplace.</small></p>'
               '<a class="ms-btn go" href="/marketplace/">Browse agents</a>'
               '<a class="ms-btn ghost go2" href="#contact" data-ask="Custom agent">Custom agent? Get a quote</a></article>')
    grid = '<div class="cards plans">' + web + social + agentic + '</div><p class="note">Add a plan and any agents to your cart, then check out securely with Stripe. Questions first? <a href="#contact" data-ask="">Talk to us</a>.</p>' + '<p class="note fine">Plans renew automatically each month at the price shown, for the term you choose, until you cancel. Cancel by emailing welcome@mosesagentic.com; it takes effect at the end of the period you have paid for. Taxes may apply. See the <a href="/terms/">Terms</a> and <a href="/disclosures/#subscriptions">Disclosures</a>.</p>'
    three = ('<ol class="steps three"><li><b>Build</b><span>We make it: the website, the pages, the agent.</span></li>'
             '<li><b>Deploy</b><span>We put it live in your business, connected to what you already use.</span></li>'
             '<li><b>Operate</b><span>We keep running it month after month, so your team does not have to.</span></li></ol>')
    body = (
        S.hero('<p class="ms-k">Services · done for you</p><h1 class="ms-h1 svc-h1">Our services</h1>'
               + '<div class="svc3">' + "".join(
                   '<a class="svc" href="#plan-%s"><span class="svc-ic" aria-hidden="true">%s</span><b>%s</b><span class="svc-l">%s</span>'
                   '<span class="svc-p">From <b>$%s</b> a month</span><span class="svc-go">See plans <span aria-hidden="true">&rarr;</span></span></a>'
                   % (k, ic, E(n), E(l), pr) for k, ic, n, l, pr in SVC3) + '</div>'
               + '<p class="ms-p svc-sub">We build it, deploy it and operate it. Take one, two or all three.</p>'
               + '<div class="ms-btns">' + btn("Talk to us", "#contact", True, "") + '</div>').replace('class="ms-hero"', 'class="ms-hero svc-top"', 1)
        + sec(head("Plans and prices", "Choose <em>exactly what you need.</em>", "Pick a plan and check out. We start as soon as you subscribe.") + grid, "", "grid")
        + sec(head("The stages", "Build. Deploy. <em>Operate.</em>") + three, "soft")
        + form("Services quote", "Questions or a custom quote?", "Tell us what you need and we will come back within one business day.", interest="Services you want")
    )
    page("/services/", "Services: web, social and agentic, built, deployed and operated | Moses Agentic",
         "Moses Agentic builds, deploys and operates websites, social media and business agents. Take one stage or all three.",
         body + '<script src="/vendor/cart.js" defer></script>', "/services/")


# --------------------------------------------------------------------------------------------------------- academy
def academy():
    cards = ('<div class="cards four">'
             '<article class="card"><span class="tag">Start here</span><h3 class="pg-h3">Use AI</h3><p>Learn to use AI well in everyday work.</p></article>'
             '<article class="card"><span class="tag">Build</span><h3 class="pg-h3">Build agents</h3><p>Learn to build, deploy and operate agents of your own.</p></article>'
             '<article class="card"><span class="tag lime">Earn</span><h3 class="pg-h3">Sell what you build</h3><p>Agents you build can be listed on the Marketplace once they pass review.</p>%s</article>'
             '<article class="card"><span class="tag">One on one</span><h3 class="pg-h3">Consulting</h3><p>Personal AI consulting for individuals.</p>%s</article></div>'
             % ('<a class="ms-btn ghost" href="/marketplace/sell/">How selling works</a>', btn("Book consulting", "#contact", True, "Consulting")))
    path = ('<ol class="steps"><li><b>Learn</b><span>How to use AI.</span></li><li><b>Build</b><span>Your first agent.</span></li>'
            '<li><b>Deploy and operate</b><span>Put it to work and keep it running.</span></li><li><b>List it</b><span>Submit it to the Marketplace for review.</span></li></ol>')
    extra = '<label>I am interested in<select name="built"><option>Learning to use AI</option><option>Building agents</option><option>Consulting</option></select></label>'
    body = (
        hero("Academy · for individuals", "Learn AI. Build agents. *Sell what you build*",
             "The Academy teaches people how to use AI and how to build, deploy and operate agents.",
             [btn("Join the Academy", "#contact", False, ""), btn("Book consulting", "#contact", True, "Consulting")])
        + sec(head("What you get", "From first prompt to <em>your own agent.</em>") + cards)
        + sec(head("The path", "Four steps, <em>one direction.</em>") + path, "soft")
        + form("Academy", "Join the Academy.", "Tell us where you are starting from and we will point you to the right first step.", extra, "What do you want to learn?", "Send")
    )
    page("/academy/", "Academy: learn AI and build agents | Moses Agentic",
         "The Moses Agentic Academy teaches individuals to use AI and to build, deploy and operate agents, with one-on-one consulting.", body, "/academy/")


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
    urls = ["/", "/about/", "/marketplace/", "/marketplace/sell/", "/services/", "/academy/", "/blog/", "/news/", "/newswire/", "/support/", "/privacy/", "/terms/", "/disclosures/"]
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
    for rel in ("index.html", "about/index.html", "marketplace/index.html", "marketplace/sell/index.html",
                "privacy/index.html", "terms/index.html", "disclosures/index.html", "support/index.html", "404.html"):
        p = os.path.join(PUB, rel)
        _consent_file(p)
    # pages built by newswire.py and the blog share the shell head, which now carries the tag; this covers pages built before it
    for sect in ("news", "newswire", "blog", "subscribe"):
        for root, _, files in os.walk(os.path.join(PUB, sect)):
            for n in files:
                if n.endswith(".html"):
                    _consent_file(os.path.join(root, n))


def _consent_file(p):
    if not os.path.isfile(p):
        return
    s = open(p, encoding="utf-8").read()
    if "/vendor/consent.js" not in s and "</head>" in s:
        open(p, "w", encoding="utf-8").write(s.replace("</head>", CONSENT + "\n</head>", 1))


if __name__ == "__main__":
    home(); about(); marketplace(); sell(); services(); academy(); notfound(); sitemap(); consent()
    print("built")
