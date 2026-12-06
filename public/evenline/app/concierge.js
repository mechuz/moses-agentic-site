/* Evenline concierge — demo brain.
   A deterministic intent router that follows the same safety rules as the production
   Claude-powered concierge (evenline/backend/supabase/functions/_shared/concierge.ts):
   emergencies first, never clinical advice, PHI only to verified contacts, hand-off on request.
   It returns a reply plus actions; the app applies the actions to the store. */
(function () {
  'use strict';
  const RX = {
    emergency: /\b(chest pains?|can'?t breathe|cannot breathe|not breathing|trouble breathing|unresponsive|stroke|bleeding (a lot|badly|heavily)|fire|smoke|choking|passed out|collapsed|hit (her|his|their) head|seizure|overdose|no puede respirar|dolor de pecho|no responde)\b/i,
    missing: /\b(missing|can'?t find (mom|dad|her|him)|wandered|left the building|eloped|walked out)\b/i,
    abuse: /\b(abuse|abused|hit (my|her|him)|slapped|bruises?|neglect(ed)?|rough with)\b/i,
    calloff: /\b(call(ing)? (out|off)|can'?t (make it|come in|work)|won'?t (make it|be in)|not coming in|sick today|out sick|miss(ing)? my shift)\b/i,
    referral: /\b(discharg\w*|referral|refer(ring)?|case manager|sending (a|you a) patient|clinicals|facesheet|face sheet|H&P|skilled need|bed (for|available for) (a|my) patient)\b/i,
    admissions: /\b(availability|available|openings?|tour|pricing|price|cost|how much|looking for|move(-| )in|vacanc|waitlist|accepting|room for my|place for my|apartment for)\b/i,
    clinical: /\b(medications?|meds|pain|fell|fall|nurse|doctor|confus\w*|sick|fever|wound|blood pressure|dizzy|vomit\w*|rash|not eating|lethargic|swollen|cough)\b/i,
    dining: /\b(food|meals?|breakfast|lunch|dinner|tray|menu|diet|snacks?|cold food|coffee|comida|desayuno|almuerzo|cena)\b/i,
    laundry: /\b(laundry|cardigan|clothes|clothing|shirt|sweater|blouse|socks|pajamas|robe|slippers|ropa|lavander[ií]a)\b/i,
    housekeeping: /\b(clean(ed|ing)?|dirty|trash|smells?|odor|housekeep\w*|bathroom|sheets|linens|towels?|limpi\w*|sucio|ba[ñn]o)\b/i,
    maintenance: /\b(thermostat|heat(er|ing)?|a\/?c|air condition\w*|tv|television|light ?bulb|leak\w*|toilet|broken|door|lock|wi-?fi|internet|remote|hot water|outlet|window)\b/i,
    billing: /\b(bill(ing)?|invoice|charge[sd]?|payment|autopay|statement|refund|deposit|insurance|factura|pago)\b/i,
    activities: /\b(activit\w*|class|bingo|outing|events?|church|chapel|music|painting|exercise|games?)\b/i,
    visit: /\b(visit(ing)?|bring (the )?(kids|grandkids|dog|family)|come by|stop by)\b/i,
    transport: /\b(ride|transport\w*|appointment|pick (her|him) up|drive (her|him)|van)\b/i,
    social: /\b(care conference|care plan|meeting about|family meeting)\b/i,
    schedule: /\b(reschedul\w*|move (the|thursday|monday|tuesday|wednesday|friday|saturday|sunday)?.*visit|extra hours|change (the )?(time|visit)|caregiver (is |was )?(late|didn'?t show|no.?show))\b/i,
    compliment: /\b(thank(s| you)|wonderful|amazing|great job|love (the|how|it)|best (caregiver|aide|nurse|staff)|so kind|grateful)\b/i,
    human: /\b(human|real person|talk to (someone|a person)|representative|operator|speak (to|with) (someone|a person|the manager|the administrator))\b/i,
    angry: /\b(unacceptable|furious|angry|ridiculous|lawsuit|lawyer|report (you|this)|the state|ombudsman|fed up|worst)\b/i,
    spanish: /(^|[\s¿¡])(hola|mam[aá]|pap[aá]|necesit\w*|por favor|gracias|habitaci[oó]n|ayuda|comida|enfermera|puede|tiene)(?=$|[\s,.!?])/i,
    rateQ: /\b(cost|price|pricing|how much|rates?)\b/i,
    hoursQ: /\b(visiting hours|what time can (we|i) visit|hours)\b/i,
    mealQ: /\b(meal times?|when is (breakfast|lunch|dinner)|what time is (breakfast|lunch|dinner))\b/i,
  };
  const ORDER = ['schedule', 'dining', 'laundry', 'housekeeping', 'maintenance', 'billing', 'transport', 'social', 'activities', 'visit'];
  const CAT = { schedule: 'scheduling', dining: 'dining', laundry: 'laundry', housekeeping: 'housekeeping', maintenance: 'maintenance', billing: 'billing', transport: 'transport', social: 'social', activities: 'activities', visit: 'visit' };
  const PRI = { scheduling: 3, dining: 3, laundry: 4, housekeeping: 3, maintenance: 3, billing: 3, transport: 3, social: 3, activities: 4, visit: 4 };

  function titleFrom(text, prefix) {
    let t = text.replace(/\s+/g, ' ').trim().replace(/^(hi|hello|hey|good (morning|afternoon|evening))[,!.\s]*/i, '');
    t = t.split(/(?<=[.!?])\s/)[0]; if (t.length > 64) t = t.slice(0, 61).replace(/\s\S*$/, '') + '…';
    t = t.charAt(0).toUpperCase() + t.slice(1);
    return prefix ? prefix + ' — ' + t : t;
  }

  /**
   * @param {string} text  caller message
   * @param {object} ctx   { persona, verified, pack, fac, knowledge, settings, state }
   */
  function respond(text, ctx) {
    const P = ctx.pack, st = ctx.state; const term = P.term.toLowerCase();
    const dname = (cat) => { const id = P.route[cat] || P.departments[0].id; const d = P.departments.find((x) => x.id === id); return { id, name: d ? d.name : id }; };
    const es = RX.spanish.test(text) || st.lang === 'Spanish';
    if (es) st.lang = 'Spanish';
    const out = { reply: '', actions: [], intent: 'general', priority: 4, sentiment: 'neutral', lang: es ? 'Spanish' : 'English' };
    const t = text.trim();

    // 0. continuing a multi-turn flow
    if (st.flow === 'calloff' && !RX.emergency.test(t)) {
      const shift = /night|11\s?p/i.test(t) ? 'Night 11p–7a' : /even|3\s?p/i.test(t) ? 'Evening 3p–11p' : /day|7\s?a|morning/i.test(t) ? 'Day 7a–3p' : null;
      if (shift) {
        st.flow = null; out.intent = 'staffing'; out.priority = 2;
        out.actions.push({ type: 'calloff', shift, role: st.role || 'Care partner', reason: st.reason || 'Sick' });
        out.reply = `Thanks — you're logged out for the ${shift} shift. Feel better. I'm texting the replacement list now and the scheduler has been notified. You don't need to call anyone else.`;
        return out;
      }
      out.reply = 'Which shift are you missing — day, evening or night?'; return out;
    }
    if (st.flow === 'inquiry' && !RX.emergency.test(t)) {
      out.intent = 'admissions';
      if (!st.forWhom) { st.forWhom = t.slice(0, 60); out.actions.push({ type: 'leadUpdate', field: 'forWhom', value: st.forWhom }); out.reply = `Thank you. What kind of help does ${/(mom|mother)/i.test(t) ? 'your mother' : /(dad|father)/i.test(t) ? 'your father' : 'they'} need day to day — help with bathing and dressing, medication management, memory support, or mostly independent?`; return out; }
      if (!st.need) { st.need = t.slice(0, 80); out.actions.push({ type: 'leadUpdate', field: 'need', value: st.need }); out.reply = `That's helpful. How soon are you hoping to make a move — within 30 days, 1–3 months, or just planning ahead?`; return out; }
      if (!st.timing) { st.timing = t.slice(0, 40); out.actions.push({ type: 'leadUpdate', field: 'timing', value: st.timing });
        out.reply = `Got it. The best next step is a personal tour so you can see ${({ Apt: 'the apartments', Suite: 'the suites', Room: 'the rooms', Res: 'the residences' })[P.unit] || 'how we work'} and meet the team. I have Saturday at 10:00 am or 1:30 pm, or Monday at 4:00 pm. Which works?`; return out; }
      if (!st.toured) {
        const when = /sat.*1|1:?30/i.test(t) ? 'Saturday 1:30 pm' : /sat|10/i.test(t) ? 'Saturday 10:00 am' : /mon|4/i.test(t) ? 'Monday 4:00 pm' : null;
        if (when) { st.toured = true; st.flow = null; out.actions.push({ type: 'tour', when }); out.reply = `You're booked for ${when}. I'll text a reminder the day before with directions and parking. Is there anything you'd like the team to know before you come?`; return out; }
      }
    }

    // 1. emergencies — deterministic, before anything else
    if (RX.emergency.test(t)) {
      out.intent = 'emergency'; out.priority = 1; out.sentiment = 'urgent';
      out.actions.push({ type: 'page', who: P.oncall[0] + ' + ' + P.oncall[2] }, { type: 'case', category: 'emergency', dept: dname('emergency').id, title: titleFrom(t, 'EMERGENCY'), priority: 1 });
      out.reply = es ? 'Si es una emergencia que pone en riesgo la vida, cuelgue y llame al 911 ahora. Ya avisé a la enfermera de turno y al administrador.'
        : `If this is life-threatening, hang up and call 911 now. I've already paged the ${P.oncall[0].toLowerCase()} and the ${P.oncall[2].toLowerCase()} — someone is on the way. Stay on the line if you can.`;
      return out;
    }
    if (RX.missing.test(t) && (P.id === 'mc' || P.id === 'alf' || P.id === 'ccrc' || P.id === 'snf')) {
      out.intent = 'emergency'; out.priority = 1; out.sentiment = 'urgent';
      out.actions.push({ type: 'page', who: 'All staff on shift — missing ' + term + ' protocol' }, { type: 'case', category: 'emergency', dept: dname('emergency').id, title: titleFrom(t, 'MISSING ' + P.term.toUpperCase()), priority: 1 });
      out.reply = `I've started the missing-${term} protocol: every staff member on shift has been paged to search now, and the ${P.oncall[2].toLowerCase()} is being called. If you can see them, stay with them and tell me where you are.`;
      return out;
    }
    if (RX.abuse.test(t)) {
      out.intent = 'grievance'; out.priority = 1; out.sentiment = 'concerned';
      out.actions.push({ type: 'page', who: P.oncall[2] }, { type: 'case', category: 'clinical', dept: dname('clinical').id, title: titleFrom(t, 'Allegation'), priority: 1, grievance: true });
      out.reply = `Thank you for telling us — this is taken very seriously. I've opened a priority report and the ${P.oncall[2].toLowerCase()} is being called now; they'll contact you within 15 minutes. Allegations like this are investigated and reported as required by law.`;
      return out;
    }

    // 2. staff call-off
    if (ctx.persona === 'staff' || RX.calloff.test(t)) {
      if (RX.calloff.test(t) || ctx.persona === 'staff') {
        out.intent = 'staffing'; out.priority = 2;
        st.reason = /child|kid|son|daughter/i.test(t) ? 'Child sick' : /car|ride|bus/i.test(t) ? 'Transportation' : /family|funeral/i.test(t) ? 'Family emergency' : 'Sick';
        st.role = /cna/i.test(t) ? 'CNA' : /med ?tech/i.test(t) ? 'Med tech' : /nurse|lpn|rn/i.test(t) ? 'Nurse' : /cook|kitchen/i.test(t) ? 'Cook' : P.id === 'home' ? 'Caregiver' : 'Care partner';
        const shift = /night|11\s?p|tonight/i.test(t) ? 'Night 11p–7a' : /even|3\s?p/i.test(t) ? 'Evening 3p–11p' : /day shift|7\s?a|morning/i.test(t) ? 'Day 7a–3p' : null;
        if (shift) { out.actions.push({ type: 'calloff', shift, role: st.role, reason: st.reason }); out.reply = `Thanks for letting us know — you're logged out for the ${shift} shift. I'm texting the replacement list now and the scheduler has been notified. Feel better.`; return out; }
        st.flow = 'calloff'; out.reply = 'Sorry to hear that. Which shift are you missing — day, evening or night?'; return out;
      }
    }

    // 3. hospital / professional referral
    if (ctx.persona === 'referral' || (RX.referral.test(t) && ctx.persona !== 'prospect' && ctx.persona !== 'family')) {
      out.intent = 'referral'; out.priority = 2;
      out.actions.push({ type: 'lead', source: 'Hospital referral', partner: ctx.partner || 'St. Brendan Medical Center', name: ctx.callerName || 'Referral', forWhom: (t.match(/\b(Mr|Mrs|Ms)\.? [A-Z][a-z]+/) || ['Patient'])[0], need: titleFrom(t), hot: true });
      out.actions.push({ type: 'page', who: P.id === 'snf' ? 'Admissions director' : P.id === 'hospice' ? 'Intake nurse' : 'Sales director' });
      out.reply = P.id === 'snf'
        ? `Thank you — I've logged this as a priority referral and paged our admissions director. We currently have ${ctx.openBeds} beds open. Clinical review usually takes under 30 minutes; you can send the H&P and face sheet to the secure upload link I'm texting you.`
        : `Thank you for the referral. I've logged it as a priority and paged our ${P.id === 'hospice' ? 'intake nurse' : 'sales director'}, who will call you back within 30 minutes. I'm texting you a secure link to send clinicals.`;
      return out;
    }

    // 4. prospect / admissions
    if (ctx.persona === 'prospect' || RX.admissions.test(t)) {
      out.intent = 'admissions'; out.priority = 3; st.flow = 'inquiry';
      out.actions.push({ type: 'lead', source: 'Phone (Evenline)', name: ctx.callerName || 'New inquiry', forWhom: '', need: titleFrom(t), hot: /discharg|this week|asap|urgent/i.test(t) });
      let rate = ' ';
      if (RX.rateQ.test(t)) { const k = ctx.knowledge.find((x) => x[0] === 'Rates'); rate = k && k[2] === 'public' && ctx.settings.rates ? ' ' + k[1] + ' ' : ' Pricing depends on the level of care, so our team will walk you through it personally. '; }
      out.reply = es ? 'Con gusto le ayudo. ¿Para quién está buscando cuidado?' : `I'd be glad to help.${rate}Who are you looking for care for?`;
      return out;
    }

    // 5. FAQ answers from the knowledge base (no case needed)
    if (RX.hoursQ.test(t) && !RX.clinical.test(t)) { const k = ctx.knowledge.find((x) => x[0] === 'Visiting hours'); out.intent = 'faq'; out.reply = k[1] + ' Anything else I can help with?'; out.actions.push({ type: 'faq', topic: 'Visiting hours' }); return out; }
    if (RX.mealQ.test(t)) { const k = ctx.knowledge.find((x) => x[0] === 'Meal times'); out.intent = 'faq'; out.reply = k[1]; out.actions.push({ type: 'faq', topic: 'Meal times' }); return out; }

    // 6. clinical — never advice; PHI only if verified
    if (RX.clinical.test(t)) {
      out.intent = 'clinical'; out.priority = /fell|fall|confus|lethargic|not eating|fever|vomit/i.test(t) ? 1 : 2; out.sentiment = 'concerned';
      const d = dname('clinical');
      out.actions.push({ type: 'case', category: 'clinical', dept: d.id, title: titleFrom(t), priority: out.priority, grievance: RX.angry.test(t) });
      out.actions.push({ type: 'page', who: P.oncall[0] });
      out.reply = ctx.verified
        ? (es ? 'Ya avisé a la enfermera de turno; le llamará en 15 minutos. No puedo dar consejos médicos, pero ella podrá ayudarle.' : `I can't give medical advice, but I've paged the ${P.oncall[0].toLowerCase()} and they'll call you within ${out.priority === 1 ? '15 minutes' : 'the hour'}. You're verified on ${ctx.residentFirst}'s contact list, so they can share details with you.`)
        : `I've passed this to the ${P.oncall[0].toLowerCase()}. For privacy, I can only share health information with contacts on ${ctx.residentFirst || 'the ' + term}'s list who have a passcode — the nurse will verify you when they call back.`;
      if (RX.angry.test(t)) { out.actions.push({ type: 'handoff' }); out.reply += ' I\'m also connecting you with a manager now.'; }
      return out;
    }

    // 7. compliment
    if (RX.compliment.test(t) && !RX.angry.test(t)) {
      out.intent = 'compliment'; out.sentiment = 'positive';
      out.actions.push({ type: 'case', category: 'compliment', dept: dname('compliment').id, title: titleFrom(t, 'Kudos'), priority: 4, autoResolve: true }, { type: 'reviewAsk' });
      out.reply = "Thank you — that means a lot. I've shared it with the team and leadership. If you're open to it, I'm texting you a link to post a quick review; it helps other families find us.";
      return out;
    }

    // 8. departmental requests
    for (const k of ORDER) {
      if (RX[k].test(t)) {
        const cat = CAT[k]; const d = dname(cat); out.intent = cat; out.priority = RX.angry.test(t) ? 2 : PRI[cat];
        if (/thermostat|leak|no hot water|heat/i.test(t)) out.priority = 2;
        out.sentiment = RX.angry.test(t) ? 'upset' : 'neutral';
        out.actions.push({ type: 'case', category: cat, dept: d.id, title: titleFrom(t), priority: out.priority, grievance: RX.angry.test(t) });
        const when = { 1: 'within 15 minutes', 2: 'within 2 hours', 3: 'today', 4: 'within a day or two' }[out.priority];
        out.reply = es ? `Gracias. Envié esto al equipo de ${d.name}; le daremos seguimiento ${out.priority <= 2 ? 'pronto' : 'hoy'} y le enviaré un mensaje cuando esté resuelto.`
          : `Thanks — I've sent this to ${d.name} and they'll take care of it ${when}. I'll text you as soon as it's resolved.`;
        if (RX.angry.test(t)) { out.actions.push({ type: 'handoff' }); out.reply = `I'm sorry — I understand why you're upset. I've opened this as a formal concern with ${d.name} and I'm connecting you with a manager now.`; }
        return out;
      }
    }

    // 9. human hand-off
    if (RX.human.test(t) || RX.angry.test(t)) {
      out.intent = 'handoff'; out.priority = 3; out.sentiment = RX.angry.test(t) ? 'upset' : 'neutral';
      out.actions.push({ type: 'handoff' });
      out.reply = "Of course — I'm connecting you with a member of our team now. While I do, can you tell me in a sentence what it's about so they're ready?";
      return out;
    }

    // 10. fallback — low confidence → ask, then hand off
    st.misses = (st.misses || 0) + 1;
    if (st.misses >= 2) { out.intent = 'handoff'; out.actions.push({ type: 'handoff' }); out.reply = "I want to make sure you get the right answer, so I'm bringing in a member of our team. They'll pick up this conversation right here."; return out; }
    out.reply = es ? 'Con gusto. ¿Me puede contar un poco más para enviarlo al equipo correcto?' : "I can help with that. Can you tell me a little more so I get it to the right person? For example: a request for " + (ctx.residentFirst || 'your loved one') + ", a billing question, scheduling a visit, or something else.";
    return out;
  }

  const SAMPLES = {
    family: ["Mom's lunch tray came up cold again today", "The thermostat in Dad's apartment is stuck at 80", "What are the visiting hours?", "Can someone tell me why Mom was started on a new medication?", "Just want to say the night aide has been wonderful", "Mamá necesita ayuda con la comida, por favor"],
    prospect: ["Do you have availability for memory care?", "How much does a one-bedroom cost?", "My mom is being discharged Friday and needs a place"],
    referral: ["Hi, this is the case manager at St. Brendan. I have a referral for Mrs. Delgado, discharging Thursday, needs skilled therapy"],
    staff: ["Hi this is Tasha, I'm calling out sick for tonight's shift", "My kid is sick, I can't make it in for day shift"],
    resident: ["My TV isn't working", "I'd like to sign up for the painting class", "I can't breathe very well"],
  };
  window.EVC = { respond, SAMPLES };
})();
