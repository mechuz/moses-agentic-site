/* BizziLaw sample data: a made-up practice for trying the app. Dates are set relative to today,
   so the sample always looks like a normal week. Every name, address and index number is invented. */
window.BZ_SAMPLE = {
  v: 9,
  build() {
    const D = n => { const d = new Date(); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
    const T = (n, h, m) => { const d = new Date(); d.setDate(d.getDate() + n); d.setHours(h, m, 0, 0); return d.toISOString(); };
    let k = 0; const id = p => p + '-' + (++k);
    const R = [];
    const add = (kind, o) => { const r = Object.assign({ id: id(kind), kind, created_at: T(-30, 9, 0) }, o); R.push(r); return r; };

    add('person', { id: 'p-alex', name: 'Alex', email: 'alex@sample.bizzilaw', role: 'owner', title: 'Attorney', money: true, nda: true });
    add('person', { id: 'p-lucy', name: 'Lucy', email: 'lucy@sample.bizzilaw', role: 'staff', title: 'Front desk', money: false, nda: true });
    add('person', { id: 'p-max', name: 'Max', email: 'max@sample.bizzilaw', role: 'admin', title: 'Moses Agentic', money: false, nda: false });
    add('person', { id: 'p-eddie', name: 'Eddie', email: 'eddie@sample.bizzilaw', role: 'admin', title: 'Moses Agentic', money: false, nda: false });

    add('settings', { id: 'settings', firm: 'Levkovich Law', mainLine: '(347) 464-0831',
      stages: { B: ['Beginning', 'Intake and evaluation'], A: ['Active', 'Retained, where the work lives'], S: ['Sleep', 'Waiting on the other side'], I: ['Idle', 'Check in every 3 to 6 months'], C: ['Closed', 'Done'] },
      fees: [['Hourly rate', 450], ['Motion to vacate (flat)', 7500], ['Court appearance', 500], ['Appeal (from)', 12000], ['Order to show cause (flat)', 5000]],
      contingency: '10% of the savings',
      menu: [['1', 'Courts, attorneys and opposing counsel', 'Rings Lucy right away', true], ['2', 'Existing clients', 'Finds the case by address and texts a secure update link', true], ['3', 'New case review', 'Takes the details and checks the court records', true], ['4', 'Billing and payments', 'Texts a secure payment link', true], ['0', 'Speak to someone', 'Rings Lucy', true], ['9', 'Español', 'The whole call in Spanish', true]],
      steps: ['Intake', 'Retained', 'Papers', 'Filed', 'Decision', 'Resolved'],
      agentEmail: 'assistant@ (the firm\'s domain, to be set up)',
      rules: { noe: true, noeDays: 30, newlead: true, clientask: true, retainer: true, docket: true },
      mtypes: {
        'Foreclosure defense': [['Intake and pre-commencement audit', 'Engagement letter, full docket index, recording history, client documents'], ['Party defendants and plaintiff capacity', 'Standing, capacity, necessary parties'], ['Notice of pendency', 'Filing, service, 3-year life'], ['Summons, complaint and service', 'Pre-foreclosure notices, affidavits of service, 120-day service'], ['Answer, settlement conference and default', 'Answer and defenses, settlement conference, default'], ['Summary judgment, default motion and order of reference', 'Opposition, cross-motion, appeal of the order'], ["Referee's computation", 'Objections to the computation'], ['Confirmation and judgment of foreclosure and sale', 'Opposition, appeal of the judgment'], ['Notice of sale, auction and deed', 'Notice of sale, motion to set aside the sale'], ['Post-sale: report, surplus, deficiency, possession', 'Report of sale, surplus claim, deficiency defense'], ['Defense appeals', 'Notice of appeal, cross-appeal, perfecting the appeal']],
        'Motion to vacate a default': [['Intake', 'Retainer agreement, client questionnaire'], ['Record review', 'Full docket, affidavit of service, default papers'], ['Papers', 'Notice of motion, attorney affirmation, memorandum of law, client affidavit'], ['Filed and served', 'Affidavit of service'], ['Decision', 'Notice of entry; appeal within 30 days if needed']],
        'Appeal': [['Notice of appeal', 'Notice of appeal within 30 days of service of the notice of entry'], ['Record on appeal', 'Record or appendix'], ['Briefs', 'Appellant\'s brief, reply brief'], ['Argument and decision', 'Notice of entry of the decision']],
        'Uncontested divorce': [['Intake', 'Retainer agreement, questionnaire'], ['Papers', 'Summons with notice, affidavits, settlement agreement'], ['Filing', 'Note of issue, proposed judgment'], ['Judgment', 'Judgment of divorce']],
        'Will': [['Intake', 'Questionnaire'], ['Draft', 'Will, health care proxy, power of attorney'], ['Signing', 'Execution with two witnesses and a notary']]
      },
      /* from the firm's tracker (December 3, 2026): practice areas, urgency tiers, the defendant's deadline rules and the file audit */
      areas: ['State court', 'Federal court', 'Bankruptcy', 'Appellate', 'Closings and deals', 'Pre-litigation and negotiation', 'Prospects and retainers'],
      tiers: ['Critical', 'High', 'Medium', 'Low'],
      deadlines: [
        ['answer-pd', 'Answer due (personal delivery)', 'Service complete (personal delivery)', 20, 0, 0],
        ['answer', 'Answer due', 'Service complete (other methods)', 30, 0, 0],
        ['juris', 'Move on personal jurisdiction (CPLR 3211(e))', 'Answer served', 60, 0, 0],
        ['conf', 'Residential settlement conference', 'Proof of service filed', 60, 0, 0],
        ['svc120', '120-day service deadline', 'Action commenced', 120, 0, 0],
        ['nop30', 'Service within 30 days of the notice of pendency', 'Notice of pendency filed', 30, 0, 0],
        ['nop3y', 'Notice of pendency expires (3 years)', 'Notice of pendency filed', 0, 36, 0],
        ['deflt', "Plaintiff's 1-year clock after default", 'Default', 0, 12, 0],
        ['appeal', 'Notice of appeal', 'Order served with notice of entry', 30, 0, 1],
        ['vacate', 'Motion to vacate (CPLR 5015(a))', 'Order served with notice of entry', 0, 12, 0],
        ['xappeal', 'Cross-appeal', 'Adverse notice of appeal served', 10, 0, 1],
        ['perfect', 'Perfect the appeal', 'Notice of appeal filed', 0, 6, 0],
        ['setaside', 'Motion to set aside the sale', 'Sale held', 0, 12, 0],
        ['report', 'Report of sale', 'Deed delivered', 30, 0, 0],
        ['deficiency', "Plaintiff's deficiency motion deadline", 'Deed delivered', 90, 0, 0]],
      audit: [
        ['1', 'Intake', [['1.1', 'Conflict check and engagement letter'], ['1.2', 'Full court docket downloaded and indexed'], ['1.3', 'Recording history pulled: mortgage, assignments, deed'], ['1.4', "Client's documents and mail collected"]]],
        ['2', 'Parties and capacity', [['2.1', "Plaintiff's standing when the case started"], ['2.2', 'Every necessary defendant named']]],
        ['3', 'Notice of pendency', [['3.1', 'Filed and served on time'], ['3.2', 'Still in effect']]],
        ['4', 'Summons, complaint and service', [['4.1', 'Pre-foreclosure notices mailed properly'], ['4.2', 'Affidavits of service valid']]],
        ['5', 'Answer and settlement conference', [['5.1', 'Answer served on time, defenses preserved'], ['5.2', 'Settlement conference held']]],
        ['6', 'Summary judgment and order of reference', [['6.1', "Plaintiff's business-records affidavit"], ['6.2', 'Order of reference served with notice of entry']]],
        ['7', "Referee's computation", [['7.1', 'Computation and notice to the defendant']]],
        ['8', 'Judgment of foreclosure and sale', [['8.1', 'Motion to confirm and the judgment']]],
        ['9', 'Sale and deed', [['9.1', 'Notice of sale published and served']]],
        ['10', 'After the sale', [['10.1', 'Report of sale and surplus']]],
        ['A', 'Appeals', [['A.1', 'Notice of appeal filed on time'], ['A.2', 'Appeal perfected on time']]]],
      connections: [['RingCentral phone line', 'The main line plus the other office numbers, forwarded. Needs the RingCentral login.', 'Waiting'], ['Assistant email', 'A third email for the firm\'s assistant. Drafts go to the Outbox for review.', 'Waiting'], ['Google Calendar', 'Brings in every court date and appointment.', 'Waiting'], ['Google Drive (or SharePoint)', 'Case folders, opened from each case.', 'Waiting'], ['NYSCEF', 'Download the full docket when a case becomes Active.', 'Waiting'], ['LexisNexis', 'Research and citation checks for drafting.', 'Waiting'], ['Houdini contacts', 'Export to Excel, then import into Contacts.', 'Waiting'], ['Matter ID spreadsheet', 'Each matter ID sets the documents the case needs.', 'Waiting'], ['Stripe', 'Client payments and payment plans.', 'Waiting'], ['Claude account for the firm', 'The firm\'s own assistant account, with Perplexity know-how loaded.', 'Waiting']] });

    const cl = {};
    [['gomez', 'Maria Gomez', '(718) 555-0142', 'none'], ['chen', 'Robert Chen', '(718) 555-0118', 'using'], ['murphy', 'Grace Murphy', '(516) 555-0151', 'using'], ['brooks', 'Angela Brooks', '(516) 555-0190', 'using'],
     ['lin', 'Teresa Lin', '(516) 555-0163', 'using'], ['walsh', 'Kevin Walsh', '(914) 555-0127', 'invited'], ['amato', 'Joseph Amato', '(718) 555-0109', 'invited'], ['park', 'Linda Park', '(516) 555-0175', 'using'], ['okafor', 'Samuel Okafor', '(718) 555-0136', 'none']]
      .forEach(([key, name, phone, app]) => { cl[key] = add('client', { name, phone, email: key + '@example.com', language: 'English', app }); });

    const cs = {};
    const C = (key, o) => { cs[key] = add('case', Object.assign({ client_id: cl[key].id, opened: D(-120) }, o)); return cs[key]; };
    C('gomez', { mtype: 'Motion to vacate a default', matter_id: 'MV-0142', mt_step: 1, files_link: 'https://drive.google.com/', address: '88-14 Linden Ave, Queens', county: 'Queens', index_no: '718203/2023', court: 'Queens Supreme Court', part: 'Part 14', judge: 'Hon. R. Alvarez', plaintiff: 'Northbank Mortgage Trust', stage: 'B', step: 0, urgent: true, plan: 'Keep the property', next_step: 'Default judgment entered. File a motion to vacate before the receiver motion returns.', fee: 'Motion to vacate $7,500 flat, plus $500 per appearance', opened: D(0) });
    C('chen', { mtype: 'Foreclosure defense', matter_id: 'FC-0118', mt_step: 3, files_link: 'https://drive.google.com/', files_shared: true, address: '402 Pine St, Brooklyn', county: 'Kings', index_no: '512990/2024', court: 'Kings Supreme Court', part: 'Part 9', judge: 'Hon. S. Okoye', plaintiff: 'Ridgeway Bank, N.A.', stage: 'A', step: 3, plan: 'Keep the property', next_step: 'Order to show cause: Alex to read the papers before Thursday.', fee: 'Order to show cause $5,000 flat' });
    C('murphy', { mtype: 'Foreclosure defense', matter_id: 'FC-0151', mt_step: 3, files_link: 'https://drive.google.com/', address: '27 Orchard Lane, Valley Stream', county: 'Nassau', index_no: '604112/2024', court: 'Nassau Supreme Court', part: 'IAS Part 31', judge: 'Hon. M. Feld', plaintiff: 'Coastline Loan Servicing', stage: 'A', step: 2, plan: 'Loan modification', next_step: 'Adjournment of the receiver motion to a Tuesday in January requested. Cross-motion to follow.', fee: 'Hourly $450' });
    C('brooks', { mtype: 'Foreclosure defense', matter_id: 'FC-0190', mt_step: 4, files_link: 'https://drive.google.com/', address: '15 Willow Ct, Hempstead', county: 'Nassau', index_no: '601457/2022', court: 'Nassau Supreme Court', part: 'IAS Part 12', judge: 'Hon. L. Brandt', plaintiff: 'First Harbor Bank', stage: 'A', step: 2, plan: 'Keep the property', next_step: 'Review the new bank letter the client uploaded. Opposition papers due this week.', fee: 'Opposition $5,000 flat' });
    C('lin', { mtype: 'Foreclosure defense', matter_id: 'FC-0163', mt_step: 2, files_link: 'https://drive.google.com/', address: '9 Harbor View, Long Beach', county: 'Nassau', index_no: '607733/2024', court: 'Nassau Supreme Court', part: 'IAS Part 22', judge: 'Hon. M. Feld', plaintiff: 'Bayside Mortgage LLC', stage: 'A', step: 1, plan: 'Sell the property', next_step: 'Collect the second half of the retainer.', fee: 'Retainer $7,500' });
    C('walsh', { mtype: 'Foreclosure defense', matter_id: 'FC-0127', mt_step: 3, files_link: 'https://drive.google.com/', address: '61 Elm Ave, Yonkers', county: 'Westchester', index_no: '55213/2023', court: 'Westchester Supreme Court', part: 'Part 4', judge: 'Hon. D. Ruiz-Hall', plaintiff: 'Hudson Valley Savings', stage: 'S', step: 3, plan: 'Considering a sale', next_step: 'Waiting on the bank\'s motion. Client wants to talk about selling.', fee: 'Hourly $450' });
    C('amato', { mtype: 'Motion to vacate a default', matter_id: 'MV-0109', mt_step: 2, files_link: 'https://drive.google.com/', address: '1140 Beach 9th St, Far Rockaway', county: 'Queens', index_no: '712845/2023', court: 'Queens Supreme Court', part: 'Part 14', judge: 'Hon. R. Alvarez', plaintiff: 'Atlas Home Loans', stage: 'A', step: 3, plan: 'Keep the property', next_step: 'Conference moved to 10:30 AM, courtroom 25.', fee: 'Motion to vacate $7,500 flat' });
    C('park', { mtype: 'Foreclosure defense', matter_id: 'FC-0175', mt_step: 3, files_link: 'https://drive.google.com/', address: '77 Cedar Rd, Freeport', county: 'Nassau', index_no: '600981/2021', court: 'Nassau Supreme Court', part: 'IAS Part 8', judge: 'Hon. L. Brandt', plaintiff: 'Granite Trust Bank', stage: 'I', step: 4, plan: 'Keep the property', next_step: 'Six-month check-in is due.', fee: 'Hourly $450' });

    /* practice area and urgency tier for each sample case */
    [['gomez', 'State court', 'Critical'], ['chen', 'State court', 'High'], ['murphy', 'State court', 'Critical'], ['brooks', 'State court', 'High'], ['lin', 'State court', 'Medium'], ['walsh', 'Pre-litigation and negotiation', 'Low'], ['amato', 'State court', 'Medium'], ['park', 'State court', 'Low']].forEach(([k, area, tier]) => Object.assign(cs[k], { area, tier }));
    cs.chen.audit = { '1.1': 'ok', '1.2': 'ok', '1.3': 'ok', '1.4': 'unknown', '2.1': 'defect', '2.2': 'ok', '3.1': 'ok', '3.2': 'ok', '4.1': 'unknown', '4.2': 'defect' };
    const E = (key, date, etype, title, detail, time) => add('event', { case_id: cs[key].id, date, etype, title, detail: detail || '', time: time || '' });
    E('gomez', '2023-03-14', 'filing', 'Summons and complaint filed');
    E('gomez', '2023-04-02', 'filing', 'Affidavit of service (substituted service)');
    E('gomez', '2023-06-20', 'filing', '90-day notice (RPAPL 1304): proof of mailing not attached');
    E('gomez', D(-89), 'filing', 'Default judgment entered');
    E('gomez', D(-21), 'filing', 'Motion for a receiver filed');
    E('gomez', D(8), 'court', 'Motion for a receiver returns', 'Queens Supreme, Part 14', '9:30 AM');
    E('gomez', D(0), 'call', 'Client called (press 3). Intake taken, report sent to Alex.');
    E('chen', D(0), 'court', 'Conference', 'Kings, Part 9 · Alex appears', '2:15 PM');
    E('chen', D(2), 'court', 'Order to show cause', 'Kings Supreme', '11:00 AM');
    E('chen', D(-40), 'filing', 'Notice of appearance filed');
    E('murphy', D(1), 'court', 'Motion for a receiver', 'Nassau · second time on · adjournment requested', '9:30 AM');
    E('brooks', D(2), 'deadline', 'Opposition papers due', 'Draft at 80%');
    E('brooks', D(14), 'court', 'Conference', 'Nassau, IAS Part 12', '10:00 AM');
    E('amato', D(3), 'deadline', 'Reply papers due', 'Not started');
    E('amato', D(8), 'court', 'Conference', 'Courtroom 25 · moved to 10:30 AM', '10:30 AM');
    E('lin', D(36), 'court', 'Motion', 'Nassau, IAS Part 22', '9:30 AM');
    E('park', D(9), 'deadline', 'Six-month check-in with the client');

    const I = (group, channel, who, kind, mins, summary, o) => add('inbox', Object.assign({ group, channel, who, label: kind, at: new Date(Date.now() - mins * 60000).toISOString(), summary, done: false, urgent: false, facts: [] }, o || {}));
    I('court', 'call', 'Daniel Ruiz, Esq.', 'Opposing counsel', 25, 'Asks whether we will consent to adjourn tomorrow\'s motion for a receiver to a Tuesday in January.', { urgent: true, case_id: cs.murphy.id, facts: [['Asked for', 'Adjourn the receiver motion to January'], ['Court', 'Nassau Supreme'], ['History', 'Second adjournment on this motion'], ['Judge\'s motion day', 'Tuesday']] });
    I('court', 'voicemail', 'Part 14 clerk', 'Queens Supreme', 72, 'The conference is moved to 10:30 AM in courtroom 25. Already added to the calendar.', { case_id: cs.amato.id, facts: [['Change', 'Conference moved to 10:30 AM'], ['Where', 'Courtroom 25']] });
    I('new', 'call', 'Maria Gomez', 'New case review', 36, 'Four-unit building, behind a year and a half. Default judgment three months ago, receiver motion pending. Wants to keep it.', { case_id: cs.gomez.id, facts: [['Case found', 'Index 718203/2023, Queens Supreme'], ['Default judgment', 'About three months ago'], ['Pending', 'Motion for a receiver'], ['Notice of entry', 'Not filed yet'], ['Her plan', 'Keep the property'], ['Suggested fee', '$7,500 motion to vacate + $500 per appearance']] });
    I('new', 'web', 'Samuel Okafor', 'New case review', 97, 'Website form: auction notice for January. Asked for an emergency review.', { facts: [['Address', '330 Hill Rd, Staten Island'], ['Urgency', 'Auction in January']] });
    I('client', 'text', 'Robert Chen', 'Client', 49, 'Asked "any news?" He was sent his case update link and read it. Nothing else needed.', { case_id: cs.chen.id, facts: [['Answered by', 'The assistant'], ['Update link', 'Sent and opened']] });
    I('client', 'call', 'Angela Brooks', 'Client', 80, 'Uploaded a photo of a new letter from the bank. Waiting for Alex to review.', { case_id: cs.brooks.id, facts: [['Upload', 'Letter from the bank, 2 pages']] });
    I('client', 'email', 'Kevin Walsh', 'Client', 129, 'Wants to meet next week about selling the property.', { case_id: cs.walsh.id, facts: [['Asked for', 'A meeting next week']] });
    I('bill', 'call', 'Teresa Lin', 'Billing', 155, 'Paying the second half of her retainer. Payment link sent, not paid yet.', { case_id: cs.lin.id, facts: [['Amount', '$3,750']] });
    I('msg', 'call', 'Courthouse Copy Services', 'Vendor', 1100, 'Offering filing and copy services. Message taken.', {});

    const Doc = (key, name, source, status, days) => add('document', { case_id: cs[key].id, name, source, status, date: D(days == null ? -10 : days) });
    Doc('gomez', 'Summons and complaint.pdf', 'court', 'filed', -600); Doc('gomez', 'Affidavit of service.pdf', 'court', 'filed', -580); Doc('gomez', 'Default judgment.pdf', 'court', 'filed', -89); Doc('gomez', 'Motion for a receiver.pdf', 'court', 'filed', -21); Doc('gomez', 'Deed and mortgage history (ACRIS).pdf', 'acris', 'filed', 0);
    Doc('brooks', 'Letter from the bank (photo, 2 pages).jpg', 'client', 'review', 0);
    Doc('chen', 'Order to show cause (draft).docx', 'firm', 'filed', -2);

    add('draft', { case_id: cs.gomez.id, title: 'Motion to vacate the default', step: 3,
      issues: [
        { t: '90-day notice (RPAPL 1304): no proof of mailing', s: 'The affidavit of service lacks the mailing log. Supports vacating under CPLR 5015(a)(4).', d: 'keep', note: '' },
        { t: 'Substituted service: follow-up mailing filed late', s: 'Mailing filed 41 days after delivery, outside the 20-day window.', d: 'keep', note: '' },
        { t: '30-day contractual default notice not in the record', s: 'The plaintiff\'s affidavit refers to it but it was never attached.', d: 'adjust', note: 'Ask the client if she ever got this letter.' },
        { t: 'Standing: assignment dated after the complaint', s: 'Second assignment recorded after filing.', d: null, note: '' },
        { t: 'Bank affidavit signed by an unidentified servicer employee', s: 'Weak for this judge.', d: 'delete', note: '' }],
      papers: [['Notice of motion', 'todo'], ['Attorney affirmation', 'todo'], ['Memorandum of law', 'todo'], ['Client affidavit', 'todo'], ['Exhibits', 'todo'], ['Affidavit of service', 'todo']] });
    add('draft', { case_id: cs.brooks.id, title: 'Opposition to summary judgment', step: 6, issues: [], papers: [['Affirmation in opposition', 'done'], ['Memorandum of law', 'done'], ['Client affidavit', 'done'], ['Exhibits', 'review'], ['Affidavit of service', 'todo']] });

    const Ch = (key, desc, amount, status, days, due) => add('charge', { case_id: cs[key].id, desc, amount, status, date: D(days), due: due ? D(due) : '' });
    Ch('chen', 'Court appearance', 500, 'unbilled', 0); Ch('amato', 'Court appearance', 500, 'unbilled', -7); Ch('brooks', 'Opposition papers (flat fee)', 5000, 'unbilled', -3); Ch('park', 'Phone consultation, 25 minutes', 500, 'unbilled', -1);
    Ch('walsh', 'Hourly work, October', 2500, 'billed', -64, -34); Ch('amato', 'Court appearance', 1000, 'billed', -42, -12); Ch('lin', 'Retainer, second half', 3750, 'billed', -5, 10);
    Ch('chen', 'Order to show cause (flat fee)', 5000, 'billed', -20, 5); Ch('murphy', 'Hourly work, November', 3150, 'billed', -2, 28);

    const P = (key, amount, method, account, days, note) => add('payment', { case_id: cs[key].id, amount, method, account, date: D(days), note: note || '' });
    P('lin', 3750, 'Card', 'trust', -3, 'Retainer, first half'); P('amato', 500, 'ACH', 'operating', -2, 'Appearance'); P('park', 1250, 'Zelle', 'operating', -1, 'Payment plan');
    P('chen', 4000, 'Wire', 'trust', -30, 'Retainer'); P('murphy', 6000, 'Check', 'trust', -60, 'Retainer'); P('brooks', 20000, 'Wire', 'trust', -90, 'Retainer'); P('gomez', 0, 'Card', 'trust', 0, '');
    R.splice(R.findIndex(r => r.kind === 'payment' && r.amount === 0), 1);
    const ATT = { chen: 'no', amato: 'yes', brooks: 'no' };
    R.filter(r => r.kind === 'event' && r.etype === 'court').forEach(e => { const key = Object.keys(cs).find(k => cs[k].id === e.case_id); e.attend = ATT[key] || ''; });
    R.filter(r => r.kind === 'document' && r.source === 'court').forEach(d => { d.shared = /Summons|Default judgment|Motion for a receiver/.test(d.name); });
    const U = (key, days, text) => add('update', { case_id: cs[key].id, client_id: cl[key].id, text, at: T(days, 10, 15), by: 'Alex' });
    U('chen', -1, 'The judge signed the temporary order. The sale is on hold for now. Your next court date is Thursday at 11:00 AM. You do not need to come; I will update you right after.');
    U('chen', -20, 'We filed papers asking the court to stop the sale. The court will set a date to hear them.');
    U('brooks', -6, 'We are preparing our answer to the bank\'s motion. Please upload any letters you get from the bank right away.');
    U('murphy', -2, 'I asked the bank\'s lawyer to move tomorrow\'s court date to January. I will confirm here once they agree.');
    U('lin', -5, 'Thank you for the first half of the retainer. The second half is due this month.');
    U('park', -150, 'Nothing new from the court. Your case is quiet for now, and we check on it every few months.');
    U('amato', -3, 'The conference moved to 10:30 AM in courtroom 25. Please come with your ID; I will meet you outside the courtroom.');
    /* a decision came in on Chen with a notice of entry: the 30-day appeal rule made the to-do and the deadline */
    Doc('chen', 'Decision and order, with notice of entry.pdf', 'court', 'filed', 0);
    add('event', { case_id: cs.chen.id, date: D(30), etype: 'deadline', title: 'Notice of appeal due (30 days from the notice of entry)', detail: 'Made by the notice-of-entry rule', time: '' });

    const Tk = (title, due, who, key, rule, o) => add('task', Object.assign({ title, due: D(due), who, case_id: key ? cs[key].id : null, done: false, rule: rule || '' }, o || {}));
    Tk('File the notice of appeal', 30, 'Alex', 'chen', 'noe', { detail: 'A notice of entry came in today. The appeal must be filed within 30 days.' });
    Tk('Review the new potential client and send a proposal', 1, 'Alex', 'gomez', 'newlead', { detail: 'Maria Gomez called the main line (press 3).' });
    Tk('Review the new potential client and send a proposal', 0, 'Alex', null, 'newlead', { detail: 'Samuel Okafor: auction notice for January (website form).' });
    Tk('Prepare a report for Alex to get back to the client', 0, 'Lucy', 'walsh', 'clientask', { detail: 'Kevin Walsh asked about selling. Pull the case status and the latest court papers.' });
    Tk('Download the full NYSCEF docket and save it to the case folder', 0, 'Lucy', 'lin', 'docket', { detail: 'Teresa Lin is now Active. This runs by itself once NYSCEF and Google Drive are connected.' });
    Tk('Read the Chen order to show cause papers', -1, 'Alex', 'chen', '', {});
    Tk('Call the Part 14 clerk to confirm the courtroom', 2, 'Lucy', 'amato', '', {});
    Tk('Six-month check-in call with the client', 9, 'Lucy', 'park', '', {});
    Tk('Send the October invoice reminder', -3, 'Alex', 'walsh', '', { done: true });

    const Ct = (name, cat, org, phone, email, world) => add('contact', { name, cat, org: org || '', phone: phone || '', email: email || '', world: world || '' });
    Ct('Part 14 clerk', 'Court', 'Queens Supreme Court', '(718) 555-0300', '', 'Courts');
    Ct('IAS Part 31 clerk', 'Court', 'Nassau Supreme Court', '(516) 555-0310', '', 'Courts');
    Ct('Hon. R. Alvarez', 'Judge', 'Queens Supreme Court, Part 14', '', '', 'Courts');
    Ct('Hon. M. Feld', 'Judge', 'Nassau Supreme Court', '', '', 'Courts');
    Ct('Daniel Ruiz, Esq.', 'Opposing counsel', 'Ruiz & Pratt LLP (for Coastline Loan Servicing)', '(212) 555-0177', 'druiz@example.com', 'Lawyers');
    Ct('Priya Nair, Esq.', 'Lawyer', 'Per diem appearances', '(917) 555-0144', 'pnair@example.com', 'Lawyers');
    Ct('Northbank Mortgage Trust', 'Adverse party', 'Plaintiff in Gomez', '', '', '');
    Ct('Courthouse Copy Services', 'Vendor', 'Filing and copies', '(718) 555-0199', 'orders@example.com', '');
    Ct('Metro Process Serving', 'Process server', '', '(646) 555-0122', 'dispatch@example.com', '');
    Ct('J. Ortiz Investigations', 'Investigator', '', '(347) 555-0166', '', '');
    Ct('Harbor Appraisals', 'Expert', 'Residential appraisals', '(516) 555-0133', '', '');
    Ct('Mark (EOM)', 'Real estate', 'EOM, leasing', '', '', 'Brokerage');
    Ct('Law school classmate', 'Personal', '', '', '', 'Law school');

    const Out = (to, channel, subject, body, key, o) => add('outgoing', Object.assign({ to, channel, subject, body, case_id: key ? cs[key].id : null, status: 'review', drafted_by: 'Assistant', at: T(0, 9, 40) }, o || {}));
    Out('Samuel Okafor', 'email', 'Your foreclosure review', 'Dear Mr. Okafor,\n\nThank you for reaching out about the auction notice for 330 Hill Rd. We can review your case right away. Our fee for an emergency order to show cause to stop the sale is $5,000 flat. Please reply with a good time to talk today or tomorrow.\n\nLevkovich Law', null);
    Out('Daniel Ruiz, Esq.', 'email', 'Murphy: adjournment of the receiver motion', 'Dear Mr. Ruiz,\n\nWe consent to adjourn the motion for a receiver in the Murphy matter to a Tuesday in January, on consent of both sides. Please send the stipulation for signature.\n\nLevkovich Law', 'murphy');
    Out('Teresa Lin', 'text', '', 'Hi Teresa, a reminder that the second half of your retainer ($3,750) is due this month. You can pay with this secure link: (payment link). Levkovich Law', 'lin');

    const Pay = (payee, what, amount, paid, due, key) => add('payable', { payee, what, amount, paid, due: D(due), case_id: key ? cs[key].id : null });
    Pay('Priya Nair, Esq.', 'Per diem court appearances, November', 2000, 1000, 5, 'amato');
    Pay('Office rent', 'December rent', 4500, 0, 2, null);
    Pay('Con Edison', 'Electric, November', 310, 0, 9, null);
    Pay('Courthouse Copy Services', 'Filing and copies', 240, 240, -4, 'chen');
    return { v: this.v, records: R };
  }
};
