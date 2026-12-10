"""The confidentiality agreement every Moses Agentic proposal carries, just above the signatures (Max, December 10, 2026).
Plain language, short. confidentiality(law_firm=True) adds the attorney-client privilege paragraph for law firms.
Proposals are locked pages: decrypt, insert before <div class="sign">, re-lock with the same passcode."""

PRIVILEGE_ALL = ("<li><b>Client privilege.</b> We treat everything you share as privileged and confidential, "
                 "the way your lawyer or accountant would.</li>")
PRIVILEGE_LAW = ("<li><b>Attorney-client privilege.</b> We work under the firm's direction, as part of how it serves its clients, "
                 "and we protect privileged information. We never share it or waive privilege. The privilege belongs to the firm "
                 "and its clients; Moses Agentic is not a law firm.</li>")


def confidentiality(law_firm=False):
    return (
        '<h2 id="confidentiality">Confidentiality agreement</h2>\n'
        '  <p>Everything you share with us stays private. That is our promise, and it is part of this agreement.</p>\n'
        '  <ul class="clean">'
        '<li><b>What is private.</b> Everything we receive or see while working with you: your business, your '
        + ("clients and their cases" if law_firm else "customers") +
        ', your files, money, messages and calls.</li>'
        '<li><b>How we use it.</b> Only to do the work in this proposal. We never sell it, never use it for our own marketing, '
        'and never share it outside our team without your written OK.</li>'
        '<li><b>Who sees it.</b> Only the people on our team who need it, and each of them signs a confidentiality agreement. '
        'The services that run our software, such as hosting, AI and payments, may handle it only to provide their service.</li>'
        + (PRIVILEGE_LAW if law_firm else PRIVILEGE_ALL) +
        '<li><b>If someone asks for it.</b> If a court, an agency or anyone else demands your information, we tell you right away, '
        'unless the law forbids it, so you can object, and we give only what the law requires.</li>'
        '<li><b>If something goes wrong.</b> If your information is ever exposed, we tell you promptly and help fix it.</li>'
        '<li><b>After we are done.</b> This promise continues after our work ends. When you ask, we return or delete your information.</li>'
        '</ul>\n'
        '  <p>This does not cover information that is already public or that you tell us we may share.</p>\n'
        '  <p><b>By signing below, we both agree to this proposal, including this confidentiality agreement.</b></p>\n'
        '  '
    )


def continuity():
    """Service continuity (Max, December 10, 2026): the client's work keeps going if GitHub or any provider we use is down."""
    return (
        '<h2 id="continuity">Keeping your work running</h2>\n'
        '  <p>Your business should not stop because one of our providers does, such as GitHub, where code is stored, or a hosting, AI or phone service.</p>\n'
        '  <ul class="clean">'
        '<li><b>Your data is yours.</b> It stays in your own accounts, and we back it up every day to a separate place. '
        'You can ask for a full copy at any time.</li>'
        '<li><b>A second copy of your software.</b> We keep a copy of everything we build for you outside the service where it is stored, '
        'so we can restore it or move it if that service fails.</li>'
        '<li><b>A fallback for every key task.</b> If a service goes down, we tell you right away, switch to a backup where there is one, '
        'and keep your team working with a simple fallback, such as calls ringing straight through to your staff.</li>'
        '<li><b>After an outage.</b> We check that nothing was lost and tell you what happened.</li>'
        '</ul>\n'
        '  '
    )
