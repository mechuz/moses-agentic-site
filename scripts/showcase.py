#!/usr/bin/env python3
"""Product showcase pages, one per Marketplace listing, at /marketplace/<slug>/ (Max, December 14, 2026).

Style: Instrument's case studies (giant serif title, narrow text, device frames, carousels) and Joby's
"Electric Skies" (bold colour blocks, rounded display type, scroll-driven scenes).
Copy comes straight from the Marketplace listings in templates/marketplace.html, so the two never disagree:
  me -> "The work", steps -> the phone narration, d -> what it handles, bots -> the team, how -> how it works with you.
Screens are real captures of our own products (BizziLaw's and SurveyPass's live demos, which use sample data).
Run: python3 scripts/showcase.py   (needs node, which reads the listings)
"""
import html, json, os, re, subprocess, tempfile

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
PUB = os.path.join(ROOT, "public")
TPL = os.path.join(ROOT, "templates", "marketplace.html")
E = lambda s: html.escape(str(s), quote=True)

SLUG = {"BizziLaw": "bizzilaw", "Healthcare SurveyPass": "surveypass", "AbraKadabra Proposals": "abrakadabra",
        "Chief Marketing Officer": "chief-marketing-officer", "Chief Financial Officer": "chief-financial-officer",
        "CRE Acquisitions Director": "cre-acquisitions-director", "CRE Asset Manager": "cre-asset-manager",
        "Senior Housing Asset Manager": "senior-housing-asset-manager", "Human Resources": "human-resources"}
CODE = {"Healthcare SurveyPass": "agent-surveypass", "Chief Marketing Officer": "agent-cmo", "Chief Financial Officer": "agent-cfo",
        "CRE Acquisitions Director": "agent-acq", "CRE Asset Manager": "agent-cre", "Senior Housing Asset Manager": "agent-senior"}
# real screens: desktop captures for the moving collage, one tall phone capture for the phone in hand
SCREENS = {
    "BizziLaw": (["d-bz-home", "d-bz-matters", "d-bz-calendar", "d-bz-invoices", "d-bz-approvals", "d-bz-trust", "d-bz-frontdoor", "d-bz-site"], "m-bz-home"),
    "Healthcare SurveyPass": (["d-sp-dash", "d-sp-check", "d-sp-act", "d-sp-aud", "d-sp-site"], "m-sp-dash"),
}
VIDEO = {"BizziLaw": "https://bizzilaw.com/assets/bizzilaw-tour.mp4"}
# building and business photos only (Adobe Stock, already licensed for the site)
PHOTO = {"BizziLaw": "269411598", "Healthcare SurveyPass": "450479339", "AbraKadabra Proposals": "303492268",
         "Chief Marketing Officer": "435290092", "Chief Financial Officer": "659218843", "CRE Acquisitions Director": "316758933",
         "CRE Asset Manager": "128699161", "Senior Housing Asset Manager": "255623940", "Human Resources": "568744152"}
HERO = {"#1F6FFF": "#1F6FFF", "#4DB8FF": "#0D6FD6", "#0B2545": "#0B2545"}


def listings():
    src = open(TPL, encoding="utf-8").read().split("\n")
    start = next(i for i, l in enumerate(src) if l.strip() == "<script>") + 1
    end = next(i for i, l in enumerate(src) if i > start and l.startswith("  const A = ["))
    end = next(i for i in range(end, len(src)) if src[i] == "  ];") + 1
    lv = [l for l in src if l.startswith("  const LV = {")][0]
    js = ("const document={querySelector:()=>null,querySelectorAll:()=>[]};const esc=t=>String(t).replace(/[&<>\"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','\"':'&quot;',\"'\":'&#39;'}[c]));\n"
          + "\n".join(src[start:end]) + "\n" + lv +
          "\nprocess.stdout.write(JSON.stringify(A.map(a=>{const b={...a,lv:a.lv||LV[a.n]||'Agent'};return {...b,scene:scene(b),label:label(b)}})));}")
    with tempfile.NamedTemporaryFile("w", suffix=".js", delete=False) as f:
        f.write(js)
    try:
        return json.loads(subprocess.check_output(["node", f.name]))
    finally:
        os.remove(f.name)


# a hand holding a phone: palm behind the phone, fingers and thumb in front (all one coordinate box, 460 x 820)
SKIN, SHADE, CUFF = "#E8B48E", "#CF946D", "#0B2545"
HAND_BACK = ('<svg class="hb" viewBox="0 0 460 820" aria-hidden="true">'
             f'<path d="M150 820 L158 712 C112 690 74 650 68 600 C64 560 76 530 94 515 L94 430 L390 372 C412 420 416 520 408 600 C400 662 362 700 322 712 L330 820 Z" fill="{SKIN}"/>'
             f'<path d="M322 712 C356 698 392 664 404 612" stroke="{SHADE}" stroke-width="4" fill="none" stroke-linecap="round" opacity=".6"/>'
             f'<path d="M148 820 L154 764 L334 764 L340 820 Z" fill="{CUFF}"/></svg>')
HAND_FRONT = ('<svg class="hf" viewBox="0 0 460 820" aria-hidden="true">'
              + "".join(f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="{h / 2}" fill="{SKIN}"/>'
                        f'<path d="M{x + 14} {y + 9}q-7 {h / 2 - 9} 0 {h - 18}" stroke="{SHADE}" stroke-width="3.5" fill="none" stroke-linecap="round" opacity=".75"/>'
                        f'<path d="M{x + w - 6} {y + h - 2}h-{w - 30}" stroke="{SHADE}" stroke-width="2.5" opacity=".5" stroke-linecap="round"/>'
                        for x, y, w, h in ((346, 372, 70, 52), (348, 424, 72, 52), (346, 476, 68, 50), (340, 526, 60, 46)))
              + f'<g transform="translate(112 568) rotate(22)"><rect x="-26" y="-118" width="52" height="210" rx="26" fill="{SKIN}"/>'
              f'<path d="M-15 -104h30a0 0 0 0 1 0 0v26a15 15 0 0 1 -15 15a15 15 0 0 1 -15 -15z" fill="#F3CDB0"/>'
              f'<path d="M24 -20 q-8 20 0 40" stroke="{SHADE}" stroke-width="3.5" fill="none" stroke-linecap="round" opacity=".6"/></g></svg>')


def phone(inner, cls=""):
    return ('<div class="hand %s">%s<div class="ph"><div class="ph-scr">%s</div><i class="ph-notch"></i></div>%s</div>' % (cls, HAND_BACK, inner, HAND_FRONT))


def chat(a):
    names = [b["role"] for b in a["bots"]]
    out = []
    for who, said in a["steps"]:
        out.append('<div class="msg"><b>%s</b>%s</div>' % (E(names[who] if who < len(names) else a["n"]), E(said)))
    return '<div class="chat"><div class="chat-h"><span class="dot"></span>%s</div>%s</div>' % (E(a["n"]), "".join(out))


def page(a, all_):
    n, slug = a["n"], SLUG[a["n"]]
    ac = a["c"]
    hero_bg = HERO.get(ac, "#0B2545")
    shots, tall = SCREENS.get(n, ([], None))
    img = lambda k: "/marketplace/showcase/%s.webp" % k
    # hero: overlapping, drifting screens, or the agents themselves
    if shots:
        pos = [(-4, 8, 46, -6, .35), (40, 0, 44, 4, .6), (64, 34, 40, -3, .9), (10, 44, 42, 5, .5), (50, 60, 38, -5, .75), (-8, 70, 34, 3, 1.05)]
        stack = "".join('<figure class="sx-shot" data-speed="%s" style="left:%s%%;top:%s%%;width:%s%%;--r:%sdeg"><img src="%s" alt="%s screen" width="1800" height="1125"%s></figure>'
                        % (s, x, y, w, r, img(k), E(n), "" if i < 2 else ' loading="lazy"') for i, (k, (x, y, w, r, s)) in enumerate(zip(shots, pos)))
        hero_vis = '<div class="sx-stack">%s</div>' % stack
    else:
        hero_vis = '<div class="sx-agents" data-speed=".3">%s</div>' % a["scene"]
    # buy
    if a.get("site"):
        buy = '<a class="sx-btn" href="%s" target="_blank" rel="noopener">Go to %s</a>' % (E(a["site"]), E(re.sub(r"^https?://|/$", "", a["site"])))
    elif a["p"] and n in CODE:
        buy = '<a class="sx-btn" href="/subscribe/" data-cart="%s">Add to cart</a>' % CODE[n]
    else:
        buy = '<a class="sx-btn" href="mailto:welcome@mosesagentic.com?subject=%s">%s</a>' % (E(n.replace(" ", "%20")), "Request access" if not a["p"] else "Subscribe")
    price = ('<p class="sx-price"><b>$%s</b> a month</p>' % format(a["p"], ",")) if a["p"] else '<p class="sx-price"><b>On request</b></p>'
    # phone in hand, narrated by the listing's own steps
    screen = ('<img class="tall" src="%s" alt="%s on a phone" width="720">' % (img(tall), E(n))) if tall else chat(a)
    names = [b["role"] for b in a["bots"]]
    steps = "".join('<li class="st"><span>%02d</span><p>%s</p></li>' % (i + 1, E(s)) for i, (w, s) in enumerate(a["steps"]))
    pin = ('<section class="sx-pin %s" style="--n:%d"><div class="sx-pin-in"><div class="sx-pin-t"><p class="sx-k">A day with %s</p><ol>%s</ol></div>%s</div></section>'
           % ("is-chat" if not tall else "", len(a["steps"]), E(n), steps, phone(screen, "is-chat" if not tall else "")))
    marquee = ""
    if shots:
        row = lambda ks: "".join('<img src="%s" alt="" width="1800" height="1125" loading="lazy">' % img(k) for k in ks)
        half = len(shots) // 2 + 1
        r1, r2 = shots[:half] or shots, shots[half - 1:] or shots
        marquee = ('<section class="sx-mq" aria-label="%s screens"><div class="mq"><div class="mq-t">%s%s</div></div><div class="mq r"><div class="mq-t">%s%s</div></div></section>'
                   % (E(n), row(r1), row(r1), row(r2), row(r2)))
    feats = "".join('<li class="rv"><span>%02d</span><p>%s</p></li>' % (i + 1, E(d)) for i, d in enumerate(a["d"]))
    team = "".join('<div class="gl rv" style="--d:%dms"><b>%s</b><p>%s</p></div>' % (i * 120, E(b["role"]), E(b["does"])) for i, b in enumerate(a["bots"]))
    how = "".join("<li>%s</li>" % E(h) for h in a["how"])
    video = ('<section class="sx-vid"><div class="sx-narrow"><p class="sx-k">The tour</p><h2 class="sx-h2">See it run.</h2></div>'
             '<video src="%s" controls playsinline preload="metadata"></video></section>' % E(VIDEO[n])) if n in VIDEO else ""
    more = "".join('<a class="mo" href="/marketplace/%s/" style="--c:%s"><span class="mo-v">%s</span><b>%s</b><small>%s</small></a>'
                   % (SLUG[o["n"]], HERO.get(o["c"], "#0B2545"), o["scene"], E(o["n"]), E(o["l"])) for o in all_ if o["n"] != n)
    body = f'''<header class="sx-top"><a class="sx-logo" href="/"><img src="/logo-mark.svg" alt="" width="34" height="33"><span>Moses <em>Agentic</em></span></a>
<nav><a href="/marketplace/">Marketplace</a><a href="/services/">Services</a></nav>{buy.replace('class="sx-btn"', 'class="sx-btn sm"')}</header>
<main id="main">
<section class="sx-hero{"" if shots else " is-agents"}" style="--hero:{hero_bg};--ac:{ac}">
  <div class="sx-hero-t"><p class="sx-crumb"><a href="/marketplace/">Marketplace</a> / {E(a["label"])}</p>
  <h1 class="sx-title">{E(n)}</h1><p class="sx-lead">{E(a["l"])}</p><div class="sx-cta-row">{buy}{price}</div></div>
  {hero_vis}<div class="sx-cloud" aria-hidden="true"></div>
</section>
<section class="sx-text"><div class="sx-narrow rv"><p class="sx-k">The work</p><p class="sx-big">{E(a["me"])}</p></div></section>
{pin}
{marquee}
<section class="sx-feat"><div class="sx-wide"><p class="sx-k">What it handles</p><ol class="fl">{feats}</ol></div></section>
<section class="sx-photo"><div class="sx-photo-bg" data-speed="-.18" style="background-image:url(/photos/{PHOTO[n]}.jpg)"></div>
  <div class="sx-photo-in"><p class="sx-k">{"The team" if len(a["bots"]) > 1 else "On the job"}</p><div class="gls">{team}</div></div></section>
{video}
<section class="sx-text"><div class="sx-narrow rv"><p class="sx-k">How it works with you</p><ul class="hw">{how}</ul></div></section>
<section class="sx-buy" style="--ac:{ac};--hero:{hero_bg}"><div class="sx-buy-in"><h2 class="sx-title sm">{E(n)}</h2>{price}{buy}</div><i class="arc a1"></i><i class="arc a2"></i><i class="arc a3"></i></section>
<section class="sx-more"><div class="sx-wide"><p class="sx-k">More from the Marketplace</p><div class="mos">{more}</div></div></section>
</main>
<footer class="sx-ft"><a href="/about/">About us</a><a href="/support/">Support</a><a href="/privacy/">Privacy</a><a href="/terms/">Terms</a><a href="/disclosures/">Disclosures</a><span>Screens show our live demos with sample data.</span><span>© 2026 Moses Agentic LLC</span></footer>'''
    title = "%s: %s | Moses Agentic" % (n, a["l"].rstrip("."))
    out = f'''<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>{E(title)}</title>
<meta name="description" content="{E(a["l"])}">
<link rel="canonical" href="https://mosesagentic.com/marketplace/{slug}/">
<meta property="og:title" content="{E(n)} | Moses Agentic"><meta property="og:description" content="{E(a["l"])}"><meta property="og:image" content="https://mosesagentic.com/og.png">
<meta name="theme-color" content="{hero_bg}">
<link rel="icon" href="/favicon.svg">
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Instrument+Serif:ital@0;1&family=Outfit:wght@300;400;500;600;700&display=swap">
<link rel="stylesheet" href="/vendor/showcase.css">
</head>
<body>
{body}
<script src="/vendor/showcase.js" defer></script>
<script src="/vendor/cart.js" defer></script>
<script src="/vendor/consent.js" defer></script>
</body>
</html>
'''
    d = os.path.join(PUB, "marketplace", slug)
    os.makedirs(d, exist_ok=True)
    open(os.path.join(d, "index.html"), "w", encoding="utf-8").write(out)
    return slug


if __name__ == "__main__":
    A = listings()
    for a in A:
        print(page(a, A))
