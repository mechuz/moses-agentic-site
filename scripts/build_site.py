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
    ("dealdesk", "The Deal Desk", "cre", "Research, underwriting, lender packages, outreach and closing for commercial real estate.",
     ["Underwriting rebuilt from the source documents", "Lender-ready packages and outreach", "Every lender's status, always current"]),
    ("cmo", "Chief Marketing Officer", "marketing", "Takes over marketing, from the back office to the executive level.",
     ["Strategy, budget and brand", "Campaigns, ad spend and results", "Social posts, email and lead lists"]),
    ("cfo", "Chief Financial Officer", "finance", "Takes over finance, from the back office to the executive level.",
     ["Forecasts, budgets and cash strategy", "Controls, reconciliations and approvals", "Payables, receivables, billing and payroll prep"]),
    ("abk", "AbraKadabra Proposals", "marketing", "From idea to proposal, with a full video presentation.",
     ["Researches the business", "Writes a branded proposal", "Designs a website concept and a narrated video"]),
    ("hr", "Human Resources", "finance", "Hiring, onboarding and policies, handled.",
     ["Job posts and interview prep", "Onboarding checklists and paperwork", "Policies kept current and easy to find"]),
    ("acq", "CRE Acquisitions Director", "cre", "Finds, screens and underwrites deals for you.",
     ["Sources and screens new opportunities", "First-pass underwriting and offers", "Due-diligence checklists to closing"]),
    ("cream", "CRE Asset Manager", "cre", "Tracks every property and loan, so you review instead of compile.",
     ["Collects operating statements and rent rolls", "Compares results to budget and loan covenants", "Drafts the investor report for your review"]),
    ("alf", "Assisted Living Facility Asset Manager", "healthcare cre", "Runs your senior housing portfolio's numbers, occupancy and reporting.",
     ["Census and occupancy tracked", "Operating results against budget", "Reports ready for owners and lenders"]),
]
CATS = [("all", "All agents"), ("cre", "Commercial real estate"), ("healthcare", "Healthcare and senior living"),
        ("marketing", "Marketing and sales"), ("finance", "Finance and people")]
BUNDLES = [
    ("Commercial real estate", ["The Deal Desk", "CRE Acquisitions Director", "CRE Asset Manager"]),
    ("Senior living", ["Healthcare SurveyPass", "Assisted Living Facility Asset Manager", "Chief Marketing Officer"]),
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
    tiles = [
        ("lead", "Marketplace", "/marketplace/", "For enterprises", ["Agents tested and approved before they are listed", "Subscribe by the month", "Built an agent? Sell it here"], "Browse the agents"),
        ("", "Services", "/services/", "Done for you", ["Web, social and agentic", "We build, deploy and operate", "Take one stage or all three"], "See the services"),
        ("", "Academy", "/academy/", "For individuals", ["Learn to use AI", "Build, deploy and operate agents", "List what you build on the Marketplace"], "Start learning"),
    ]
    vt = '<div class="vt">' + "".join(
        '<a class="%s" href="%s"><span class="n">0%d</span><h3>%s</h3><p class="who">%s</p>%s<span class="go">%s <i aria-hidden="true">→</i></span></a>'
        % (cls, href, i + 1, E(n), E(who), ul(pts), E(go)) for i, (cls, n, href, who, pts, go) in enumerate(tiles)) + "</div>"
    nums = ('<div class="nums"><div><b>81</b><span>agents built</span></div><div><b>59,269</b><span>document pages processed</span></div>'
            '<div><b>4,700</b><span>automated agent runs, about</span></div><div><b>445</b><span>deals screened</span></div></div>')
    body = (
        hero("Moses Agentic", "Agents that do *real work*",
             "A marketplace of business agents, a team that builds and runs them for you, and an academy that teaches you to build your own.",
             [btn("Browse the Marketplace", "/marketplace/"), btn("Talk to us", "#contact", True, "")])
        + sec(head("Three ways in", "Buy an agent. Have one built. <em>Learn to build your own.</em>") + vt)
        + sec(head("Why us", "Built by <em>business people</em>, not by engineers alone.",
                   "CEOs, finance people, bankers, real estate developers and professionals in their fields, who know where the inefficiencies are.") + nums, "ink")
        + form("Front page", "Tell us what you need.", "A short note is enough. We answer within one business day.")
    )
    page("/", "Moses Agentic: agents that do real work", "A marketplace of business agents for enterprises, services that build, deploy and operate them, and an academy for individuals.", body)


# ----------------------------------------------------------------------------------------------------- marketplace
def marketplace():
    catname = dict(CATS)
    cards = '<div class="filt" role="group" aria-label="Filter agents">' + "".join(
        '<button type="button" data-cat="%s" aria-pressed="%s">%s</button>' % (k, "true" if k == "all" else "false", E(n)) for k, n in CATS) + "</div>"
    cards += '<div class="cards">' + "".join(
        '<article class="card" data-cats="%s"><span class="tag">%s</span><h3 class="pg-h3">%s</h3><p class="by">By Moses Agentic</p><p>%s</p>%s%s</article>'
        % (cats, E(catname[cats.split()[0]]), E(name), E(line), ul(pts), btn("Request a demo", "#contact", False, name))
        for key, name, cats, line, pts in AGENTS) + "</div>"
    price = ('<div class="band"><div><div class="big">$99 to $599 <em>a month</em></div>'
             '<p>Each agent is a monthly subscription. The price depends on the agent.</p></div>'
             '<div><h3 class="pg-h3">Bundle three, save 15%% on each.</h3>'
             '<p>Pick three agents for your workflow or your industry, from any seller, and each one is 15%% off.</p>'
             '<div class="ms-btns" style="justify-content:flex-start">%s</div></div></div>' % btn("Ask about a bundle", "#contact", False, "A bundle of three agents"))
    bundles = '<div class="cards">' + "".join(
        '<article class="card"><span class="tag lime">Bundle · 15%% off each</span><h3 class="pg-h3">%s</h3>%s%s</article>'
        % (E(n), ul(a), btn("Request this bundle", "#contact", True, "Bundle: " + ", ".join(a))) for n, a in BUNDLES) + "</div>"
    steps = ('<ol class="steps three"><li><b>Choose</b><span>Pick an agent or a bundle of three.</span></li>'
             '<li><b>See it work</b><span>We show it to you on your kind of work.</span></li>'
             '<li><b>Subscribe</b><span>Pay by the month at checkout.</span></li></ol>')
    sell = ('<div class="band"><div><div class="big">Built an agent? <em>List it.</em></div>'
            '<p>Enterprises that know their trade sell their agents here. Build it yourself, or have us build it with you.</p></div>'
            '<div class="ms-btns" style="justify-content:flex-start">%s</div></div>' % btn("Sell on the Marketplace", "/marketplace/sell/"))
    body = (
        hero("Marketplace · for enterprises", "Agents for your business, *by subscription*",
             "Every agent is tested and approved by Moses Agentic before it is listed. Businesses and nonprofits subscribe to the ones they need.",
             [btn("Browse the agents", "#agents"), btn("Sell your agent", "/marketplace/sell/", True)])
        + sec(head("The agents", "Pick the work you want <em>taken off your desk.</em>") + cards, "", "agents")
        + sec(price + '<div style="height:28px"></div>' + head("Ready-made bundles", "Three agents that <em>work together.</em>") + bundles, "soft", "bundles")
        + sec(head("How buying works", "Three steps.") + steps
              + '<p class="note">Agents can make mistakes. Review anything important before you rely on it or send it.</p>')
        + sec(sell)
        + form("Marketplace demo", "Request a demo.", "Tell us which agent or bundle you want to see.", interest="Agent or bundle")
    )
    page("/marketplace/", "Agentic Marketplace: business agents by subscription | Moses Agentic",
         "Tested, approved business agents for enterprises and nonprofits, $99 to $599 a month. Bundle three and save 15% on each.", body, "/marketplace/")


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
    rows = [
        ("Web", ["We design and build your website.", "We launch it on your domain.", "We host it, update it and manage it every month."]),
        ("Social", ["We set up your pages and profiles.", "We schedule and publish your posts.", "We manage your pages every month."]),
        ("Agentic", ["We build an agent around how your business works.", "We connect it to your tools and put it to work.", "We run it and watch it for you."]),
    ]
    stages = ["Build", "Deploy", "Operate"]
    grid = '<div class="sg"><div class="h"></div>' + "".join('<div class="h">%s</div>' % s for s in stages)
    for name, cells in rows:
        grid += '<div class="r">%s</div>' % name + "".join(
            '<button type="button" aria-pressed="false" data-row="%s" data-stage="%s"><b>%s</b><span>%s</span></button>' % (name, st, st, E(c))
            for st, c in zip(stages, cells))
    grid += ('</div><div class="sgbar"><span id="sgsum"></span>'
             '<a class="ms-btn" id="sggo" href="#contact" data-ask="">Request a quote</a></div>'
             '<p class="note">Social content: you send the photos, videos and copy, or we refer you to trusted content creators.</p>')
    three = ('<ol class="steps three"><li><b>Build</b><span>We make it: the website, the pages, the agent.</span></li>'
             '<li><b>Deploy</b><span>We put it live in your business, connected to what you already use.</span></li>'
             '<li><b>Operate</b><span>We keep running it month after month, so your team does not have to.</span></li></ol>')
    body = (
        hero("Services · done for you", "We build it, deploy it and *operate it*",
             "Web, social and agentic. Take one stage, two, or all three.",
             [btn("Pick your services", "#grid"), btn("Talk to us", "#contact", True, "")])
        + sec(head("Three services, three stages", "Choose <em>exactly what you need.</em>", "Tap the boxes to build your request.") + grid, "", "grid")
        + sec(head("The stages", "Build. Deploy. <em>Operate.</em>") + three, "soft")
        + form("Services quote", "Request a quote.", "Your picks from the grid are carried into the form.", interest="Services you want")
    )
    page("/services/", "Services: web, social and agentic, built, deployed and operated | Moses Agentic",
         "Moses Agentic builds, deploys and operates websites, social media and business agents. Take one stage or all three.", body, "/services/")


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
    urls = ["/", "/marketplace/", "/marketplace/sell/", "/services/", "/academy/", "/blog/", "/news/", "/newswire/", "/support/", "/privacy/", "/terms/"]
    for sect in ("blog", "news"):
        d = os.path.join(PUB, sect)
        for n in sorted(os.listdir(d)):
            if os.path.isfile(os.path.join(d, n, "index.html")):
                urls.append("/%s/%s/" % (sect, n))
    x = '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' + "".join(
        "  <url><loc>%s%s</loc></url>\n" % (BASE, u) for u in urls) + "</urlset>\n"
    open(os.path.join(PUB, "sitemap.xml"), "w", encoding="utf-8").write(x)


if __name__ == "__main__":
    home(); marketplace(); sell(); services(); academy(); notfound(); sitemap()
    print("built")
