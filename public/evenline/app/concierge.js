/* Evenline concierge — demo brain.
   A deterministic router that follows the same safety rules as the production Claude-powered concierge
   (evenline/backend/supabase/functions/_shared/safety.ts + concierge.ts). The order is fixed:
     1. carrier keywords (STOP / START / HELP / AYUDA),
     2. safety: crisis, threats, fire, medical emergencies, missing person, behavior, abuse/neglect allegations,
     3. an explicit request for a person,
     4. Fair Housing (a neutral answer; nothing is stored),
     5. the active multi-turn flow, only when the message reads like an answer to the question asked,
     6. persona routing (staff call-off, referral, prospect), then complaints, clinical, FAQ, departments.
   It never gives medical advice, shares resident details only with verified contacts, and hands off on request.
   It returns a reply plus actions; the app applies the actions to the store. */
(function () {
  'use strict';

  /* JavaScript's \b and \w are ASCII-only ("se cayó" would never match), so patterns go through ub(). */
  const WC = '[\\p{L}\\p{N}_]';
  const UB = `(?:(?<=${WC})(?!${WC})|(?<!${WC})(?=${WC}))`;
  const uni = (src) => src.split('\\b').join(UB).split('\\w').join(WC);
  const ub = (re) => new RegExp(uni(re.source), re.flags.includes('u') ? re.flags : re.flags + 'u');
  const norm = (s) => String(s == null ? '' : s).replace(/[‘’ʼ`]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, ' - ').replace(/\s+/g, ' ').trim();

  /* ------------------------------------------------------------------ safety patterns (EN + ES) */
  // Phrases that contain trigger words but are not emergencies, allegations or falls. Removed before safety matching.
  const EXCLUDE = ub(/\b((a |the )?fire in the (fireplace|fire ?pit)|fire drills?|fire alarm (test|testing|drill)|fire (marshal|inspection|extinguishers?|exits?|doors?|safety|pit)|fireplace|smoke (detectors?|alarms?)|smoke[- ]free|non[- ]?smok\w*|no smoking|quit smoking|smoking (area|policy|section|patio|room)|can (s?he|they|i|dad|mom) smoke|fire (the|that|this|our|my|her|his) (\w+ ){0,2}(aide|nurse|caregiver|cna|staff|employee|worker|person|lady|guy|man|woman|driver|cook|tech|girl)|fall (festival|fair|decor\w*|colors|leaves|prevention|risks?|precautions|mats?|alarms?|program|bazaar|party)|(this|next|last) fall|fall (season|semester)|emergency (contacts?|preparedness|plan|exits?|kit|numbers?|info\w*)|non-?emergency|not an emergency|no emergency|simulacro|contacto de emergencia|no es una emergencia|(substance|alcohol|drug) abuse|elder abuse (awareness|training|prevention)|substance use|abuso de sustancias|hit (her|his|their|my) funny bone|hit the (call|nurse) (light|button)|bruises easily)\b/gi);
  const NEG_BEFORE = ub(/\b(no|not|isn't|isnt|wasn't|wasnt|without|denies|never|sin|ningún|ninguna|nunca)\s+(\w+\s+){0,2}$/i);
  const PAST = ub(/\b(last (week|month|year|night|time|spring|summer|winter|fall)|yesterday|the other day|(days?|weeks?|months?|years?) ago|earlier this (week|month|year)|in the past|history of|hx of|twice|three times|several times|a few times|before (she|he|they) (moved|came)|at (his|her|their) (last|old|previous) (place|facility|home)|back in (19|20)\d\d|in (19|20)\d\d|on \d{1,2}\/\d{1,2}|la semana pasada|el mes pasado|el año pasado|ayer|hace (\w+ )?(días|semanas|meses|años))\b/i);
  const STILL = ub(/\b(right now|just now|is still|are still|still (on the floor|bleeding|can't|cannot|not|isn't|unresponsive|missing|gone)|ahora mismo|todavía)\b/i);
  const FINE = ub(/\b((s?he|they|mom|dad)('s| is| are| was| seems?| looks?| seemed) (fine|ok|okay|alright|all right|doing (fine|well|ok|okay|better)|better|safe|back)|is fine|no injur\w*|not (hurt|injured)|wasn't hurt|didn't get hurt|(found|brought) (her|him|them) (back|home)|(police|they|staff|we) found (her|him|them)|está bien|no se lastimó)\b/i);

  const PERSON = "(?:mom|mother|dad|father|husband|wife|grandma|grandmother|grandpa|grandfather|aunt|uncle|sister|brother|resident|patient|client|participant|he|she|they|(?:mr|mrs|ms|miss)\\.? [a-z]+|my (?:mom|mother|dad|father|husband|wife|grandma|grandmother|grandpa|grandfather|aunt|uncle|sister|brother))";
  const RELATIVE = "(?:mom|mother|dad|father|husband|wife|grandma|grandmother|grandpa|grandfather|aunt|uncle|sister|brother|resident|patient|client|participant|(?:mr|mrs|ms|miss)\\.? [a-z]+)";
  const R = {
    selfharm: ub(/\b(kill|hurt|harm)(ing)? (myself|himself|herself|themselves|my ?self)\b|\bcutting (myself|himself|herself|themselves)\b|\bwants? to die\b|\bwant(s|ed)? to be dead\b|\b(don't|doesn't|dont|doesnt|do not|does not) want to (live|be alive|go on)\b|\bend (it all|my life|his life|her life)\b|\bsuicid\w*|\bbetter off dead\b|\bno reason to live\b|\bquiero (morir|matarme)\b|\bquiere (matarse|suicidarse|morir|hacerse daño)\b|\bno (quiero|quiere) vivir\b/i),
    threat: ub(/\b(i'm|im|i am|i will|i'll|gonna|going to) (come (down|over) (there|here) and |go down there and )?(hurt|kill|shoot|beat|stab|attack) (someone|somebody|you|y'all|them|him|her|people|everyone|everybody|the \w+)\b|\b(bring|brought|have|has|got|carrying) (a|my|his|her) (gun|knife|weapon|firearm)\b|\bshoot (up )?(the|this) place\b|\bbomb threat\b|\bthreaten\w* to (kill|hurt|harm|shoot)\b|\bvoy a (matar|lastimar|golpear)\b|\btiene un (arma|cuchillo|pistola)\b/i),
    breathing: ub(/\b(can't|cant|cannot|can not|unable to|struggling to|trouble|difficulty|hard time|hard to)\s+(breathe|breathing|catch (her|his|my|their) breath)\b|\b(not|isn't|isnt|is not|wasn't|stopped|has stopped|quit|no longer|stops) breathing\b|\bbreathing (is )?(really |very |so )?(weird|funny|strange|labou?red|hard|fast|shallow|heavy|noisy)\b|\bgasping\b|\bchoking\b|\bturning (blue|gray|grey|purple)\b|\blips (are |look |turned |going |is )?(blue|gray|grey|purple)\b|\bshort of breath\b|\bno (puede|puedo) respirar\b|\bno respira\b|\b(le|me) falta el aire\b|\bse (está )?(ahogando|atragantando)\b|\bse (está )?poniendo (azul|morad[oa])\b/i),
    // Non-hospice: only a death happening now. "Dad passed away and I'm looking for a place" is not an emergency.
    death: ub(/\b(just|has just|may have|might have|i think (s?he|mom|dad|my \w+|the \w+)( has| just)?) (passed away|passed|died)\b|\b(is|looks) dead\b|\bno heartbeat\b|\bno pulse\b|\bse acaba de morir\b|\bcreo que (se )?muri[oó]\b|\bacaba de fallecer\b/i),
    hospiceDeath: ub(/\b(passed away|has passed|just passed|passed|died|is gone|is dead|no heartbeat|no pulse|se muri[oó]|falleci[oó]|ha fallecido)\b/i),
    medical: ub(/\bchest (pains?|pressure|tightness)\b|\b(my|her|his) chest (feels|is|was|felt) (tight|heavy)\b|\btight(ness)? in (my|her|his) chest\b|\bheart attack\b|\b(having|is having|might be having|may be having|could be having|think (s?he's|he is|she is|i'm|i am) having) a stroke\b|\bstroke symptoms\b|\bface (is |looks )?droop\w*|\bdrooping\b|\bslurr\w* (speech|(her|his|my|their) words)\b|\bslurring\b|\bunresponsive\b|\b(not|isn't|isnt|is not|won't|wont|will not|stopped) (respond\w*|wak\w* up)\b|\bcan't (wake|rouse) (him|her|them|mom|dad|my \w+)\b|\bwon't wake\b|\bpassed out\b|\bfainted\b|\bunconscious\b|\bcollapsed\b|\b(having|is having|just had) a seizure\b|\bseizing\b|\bconvuls\w*|\bbleeding (a lot|heavily|badly|everywhere|bad)\b|\bblood everywhere\b|\bwon't stop bleeding\b|\boverdos(e|ed)\b|\b(arm|face|leg|side|hand) (is |went |feels |has gone )?numb\b|\bnumb(ness)? (in|on) (my|her|his) (arm|face|side|leg)\b|\bhit (her|his|their|my) head\b|\bdolor (de|en el) pecho\b|\bataque (al corazón|al corazon|cardiaco|cardíaco)\b|\bderrame( cerebral)?\b|\bno responde\b|\binconsciente\b|\bse desmay[oó]\b|\bconvulsi\w*|\bsangrando mucho\b|\bno (se )?despierta\b|\bno reacciona\b/i),
    fall: ub(/\b(fell|has fallen|had a fall|took a fall|fallen|fell down)\b[^.!?]{0,60}\b(hurt\w*|injur\w*|bleed\w*|broke|broken|can't (get|stand) up|cannot (get|stand) up|unable to (get|stand) up|won't get up|hit (his|her|their|my) head|head|hip|fractur\w*|in (a lot of |so much )?pain|not moving|unconscious)|\b(on the floor|on the ground)\b[^.!?]{0,40}\b(can't|cannot|won't|unable|bleed\w*|hurt\w*|not moving|not respond\w*)|\b(can't|cannot) get (her|him|them|mom|dad|myself) (up|off the floor)\b|\bse cay[oó]\b[^.!?]{0,60}\b(lastim\w*|herid\w*|sangr\w*|golpe\w*|fractur\w*|no se puede (levantar|parar)|no puede (levantarse|pararse)|cadera|cabeza)/i),
    fire: ub(/\b(there's|theres|there is|we have|i see|i think there's) (a )?fire\b|\bon fire\b|\bfire in (the|her|his|my|our|a)\b|\b(smell(s|ing)?|see(ing)?) smoke\b|\bsmoke (is )?(coming|everywhere|filling|pouring)\b|\bsmoke in the\b|\b(something|it|the \w+) (is |'s )?burning\b|\bsmells? like (something )?burning\b|\bsomething's burning\b|\bincendio\b|\bhay fuego\b|\bse est[aá] quemando\b|\b(huele|olor) a (humo|quemado)\b|\bhay humo\b/i),
    other: ub(/\b(this is an|it's an|we have an|there's an) emergency\b|\bcall(ed)? (9-?1-?1|an ambulance)\b|\bneed an ambulance\b|\bes una emergencia\b|\bllam(e|en|a) al 9-?1-?1\b|\bambulancia\b/i),
    missing: new RegExp(uni([
      `\\b${PERSON}(?:'s| is| went| has gone| has been| is now| was| are) missing\\b(?! (her|his|their|my|a|an|the|some|one|two|it|from))`,
      '\\bmissing (resident|patient|client|participant)\\b',
      `\\b(can't|cant|cannot|couldn't|can not|unable to) find (my |our |the )?${RELATIVE}\\b(?!'s)`,
      "\\b(can't|cant|cannot|couldn't|can not) find (him|her|them)(?=\\s*($|[.,!?;]|anywhere|in |at |on |and |since |for |outside|inside|now))",
      '\\b(nobody|no one|no-one) (can find|knows where|has seen) (him|her|them|s?he|they|mom|dad)\\b',
      '\\bwander(ed|s|ing)? (off|away|out)\\b',
      '\\b(got|walked|slipped|wandered|ran) out (of |through |the |past )*(front |back |side |garden |courtyard |patio |secure |locked )?(door|gate|building|center|unit|house|home|facility|community|neighborhood|entrance)\\b',
      "\\b(isn't|isnt|is not|wasn't|not) (in|at) (her|his|their) (room|suite|apartment|apt|bed|unit|residence|house|home)\\b[^.!?]{0,60}\\b(nobody|no one|can't find|cannot find|anywhere|don't know where)\\b",
      "\\b(didn't|did not|never) (get|got) off the (bus|van)\\b|\\b(isn't|is not|wasn't|was not) on the (bus|van)\\b",
      '\\beloped\\b|\\belopement\\b(?! (protocol|drill|risk|assessment|plan|alarm))',
      '\\bdesapareci[oó]\\b|\\bdesaparecid[oa]\\b|\\bno (lo|la|los) (encuentro|encontramos|podemos encontrar|encuentran)\\b|\\bno (encuentro|encontramos|podemos encontrar|encuentran) a (mi|nuestr[oa]|la|el|mam[aá]|pap[aá])\\b|\\bse (sali[oó]|escap[oó]|fue) (del edificio|de la residencia|del centro|de la casa|sin)\\b',
    ].join('|')), 'iu'),
    behavior: ub(/\b(mom|mother|dad|father|he|she|they|my \w+|grandma|grandpa|husband|wife|resident|patient|roommate)( is| has been| seems| keeps| was| started)?( \w+){0,3} (hitting|punching|kicking|biting|attacking|scratching|throwing things at|swinging at|lashing out at) (staff|the staff|aides?|nurses?|caregivers?|people|others|other residents|everyone|someone|me)\b|\b(combative|violent|out of control)\b/i),
    abuse: ub(/\b(hit|hitting|hits|slapped|slapping|punched|punching|pushed|pushing|shoved|shoving|kicked|kicking|pinched|grabbed|yanked|choked|beat|beating|beats|smacked|rough with|yelled at|yelling at|yells at|screamed at|screaming at|screams at|cursed at|cursing at|swore at|called (her|him|them|me|my \w+|mom|dad) (names|stupid|dumb|an idiot|\w+ names)|mocked|humiliat\w*|touched (her|him|them|me|my \w+|mom|dad) (inappropriately|sexually)|inappropriate(ly)? touch\w*|sexual(ly)? (abus|assault|touch|harass)\w*|molest\w*|stole|stolen|steals|stealing|took (money|cash|her money|his money|my money|jewelry|her ring|his wallet|her wallet)|missing money|money (is |went )?missing|abused|abusing|abusive|abuse|mistreat\w*|neglect\w*|left (her|him|them|me|mom|dad) (in|on|alone)( \w+){0,3} (soiled|wet|dirty|urine|feces|poop|floor|toilet|hours|night)|(hasn't|has not|haven't|have not|hadn't|not) (been )?(turned|repositioned|changed|fed|bathed|given water)|nobody (has )?(turned|changed|fed|bathed|checked on)|refused to (help|change|feed|bathe|take) (her|him|them|me|mom|dad)|maltrat\w*|peg[oó]|golpe[oó]|la golpe\w*|lo golpe\w*|rob[oó]|robaron|abus\w*|descuid\w*|le grit\w*)\b|\b(aide|caregiver|nurse|cna|staff|driver|employee|worker|tech)( \w+){0,2} (is|was|seems|seemed|came in|comes in|shows up|showed up) (drunk|intoxicated|impaired|high)\b|\bsmell(ed|s)? (like|of) (alcohol|liquor|booze)\b|\bunexplained (bruis\w*|injur\w*|marks?)\b|\bbruis\w* (that )?(nobody|no one) (can |will )?explain\w*/i),
  };
  const ABUSE_SELF = ub(/\b(i|i've|i have|i had|i feel like i|i felt like i|like i)\s+$/i);
  const ABUSE_ELSEWHERE = ub(/\b(last|previous|other|old|former|prior) (facility|place|home|community|nursing home|assisted living|agency|caregiver)\b|\bat (his|her|their) (last|old|previous) (place|facility|home)\b/i);
  const HOSPICE_CRISIS = ub(/\b(terrible|severe|unbearable|horrible|so much|a lot of|uncontrolled|awful|bad) pain\b|\bpain\b[^.!?]{0,40}\b(isn't helping|not helping|not working|isn't working|won't stop|getting worse|is worse)\b|\b(morphine|medicine|medication|meds)\b[^.!?]{0,20}\b(isn't|is not|not) (helping|working)\b|\bpauses (in|between) (his|her|their )?breath\w*|\bbreathing (has |with )?(long )?pauses\b|\bbreathing (has )?changed\b|\brattl\w*|\b(very |really |so )?(agitated|restless)\b|\bpulling at (her|his|their) (lines|tubes|catheter|oxygen)\b|\bcan't (swallow|keep (anything|meds|medication|medicine) down)\b|\bmucho dolor\b|\bdolor (terrible|insoportable)\b|\bmuy (agitad[oa]|inquiet[oa])\b/i);
  const ALONE = ub(/\b(alone|by (her|him|my|them)sel(f|ves)|caregiver (isn't|is not|wasn't|hasn't|has not|didn't|never) (there|here|come|shown|showed|arrived)|nobody('s| is)? (there|here|with (her|him))|no one('s| is)? (there|here|with (her|him)))\b/i);

  /* ------------------------------------------------------------------ routing patterns */
  const HUMAN = ub(/\b(human|real person|live person|actual person|an operator|operator please|representative|speak (to|with) (a |an |the )?(person|human|someone( real)?|somebody|staff member|nurse|manager|administrator|director|receptionist|supervisor)|talk (to|with) (a |an |the )?(person|human|someone( real)?|somebody|staff member|manager|administrator|director|receptionist|supervisor)|transfer me|connect me (to|with)|let me (speak|talk) to (someone|somebody|a person)|persona real|una persona|hablar con (alguien|una persona|la enfermera|el administrador|un gerente|el gerente)|operador(a)?|representante)\b/i);
  const GRIEV = ub(/\b(formal (grievance|complaint)|file (a )?(formal )?(grievance|complaint)|grievance|complaint|complain\w*|ombudsman|report (you|this place|this) to|calling the state|call(ing)? (the )?(state|department of health|health department|my lawyer|an attorney|a lawyer)|my lawyer|attorney|lawsuit|sue (you|this)|queja|reclamo)\b/i);
  const ANGRY = ub(/\b(unacceptable|furious|angry|ridiculous|outrageous|fed up|worst|disgusting|disgraceful|livid|third time|again and again|nobody (answered|came|called|responded|helped)|no one (answered|came|called|responded|helped)|ignored|inaceptable|hart[oa])\b/i);
  const CALL_LIGHT = ub(/\bcall ?(light|bell|button)s?\b/i);
  const CALLOFF = ub(/\b(call(ing)? (out|off)( sick)?|out sick|sick today|(can't|cannot|won't|wont|will not|not going to|unable to) (make it|come in|work|be in|cover|do my|make (my|the|today's|tonight's)( \w+)? (shift|visit|visits|route))|not coming in|miss(ing)? my (shift|visit|visits|route)|no puedo (ir a trabajar|trabajar|ir hoy|llegar)|estoy enferm[oa])\b/i);
  const WORK_CUE = ub(/\b((my|tonight's|today's|tomorrow's|this morning's) (shift|route|schedule)|(day|night|evening|morning|afternoon|double|weekend) shift|call (out|off) (sick|today|tonight) (from|for) work|scheduled (today|tonight|tomorrow|to work)|(come|coming) in (to work|today|tonight)|work (today|tonight|tomorrow)|trabajar|turno)\b/i);
  const LATE = ub(/\b(running late|be late|(\d+|few|couple) (minutes|min|mins) late|stuck in traffic)\b/i);
  const CLIN_STRONG = ub(/\b(medications?|meds|medicine|pills?|dose|dosage|doses|prescription|prescribed|refill|pharmacy|comfort kit|tylenol|acetaminophen|ibuprofen|advil|motrin|aspirin|aleve|morphine|oxycodone|hydrocodone|lorazepam|ativan|haldol|insulin|metformin|metoprolol|lisinopril|warfarin|coumadin|eliquis|blood thinners?|aricept|donepezil|namenda|seroquel|antibiotics?|inhaler|nebulizer|blood pressure|blood sugar|glucose|a1c|fever|temperature|rash|wound|bed ?sores?|pressure (sore|injury|ulcer)|infection|uti|oxygen|o2|vitals?|side effects?|symptoms?|diagnos\w*|labs?|lab (results?|work)|blood (work|test)|x-?ray|swollen|swelling|dizzy|dizziness|confus\w*|vomit\w*|throwing up|diarrh\w*|constipat\w*|dehydrat\w*|weight (loss|gain)|appetite|cough\w*|congest\w*|sick|ill|pain|painful|hurts?|hurting|ache|aches|headache|lethargic|fell|falls|fallen|had a fall|(don't|do not|doesn't|does not|not) feel(ing)? (well|good|right)|feels? (sick|off|unwell|bad|terrible|awful)|sleep(ing|s)? (all day|\d+ hours|a lot|more)|(not|isn't|hasn't|won't|stopped) (eating|drinking|eaten|drunk)|hasn't (had anything|eaten|drunk)|is it normal|should (s?he|they|we|i) (take|stop|be taking|give)|can (s?he|they|i|we) (take|have|give)|what should (we|i) do|medicamentos?|medicina|pastillas?|dosis|receta|presión|azúcar|insulina|fiebre|sarpullido|herida|infecci[oó]n|oxígeno|síntomas?|dolor|mareos?|mareado|mareada|v[oó]mit\w*|hinchad[oa]|se cay[oó]|ca[ií]da|sangr\w*|enferm[oa]|no (ha )?comido|no come)\b/i);
  const CLIN_ACUTE = ub(/\b(fever|confus\w*|lethargic|vomit\w*|throwing up|can't swallow|(not|isn't|hasn't|won't|stopped) (eating|drinking|eaten|drunk)\b[^.!?]{0,30}\b(days?|\d+ hours)|hasn't (eaten|drunk|had anything)[^.!?]{0,20}(days?|\d+ hours)|blood sugar (is |was )?(\d+|low|high|very)|oxygen (machine|tank|concentrator)[^.!?]{0,30}(stopped|empty|broke|not working|isn't working|beeping|out)|(terrible|severe|bad|a lot of|so much) pain|in (a lot of )?pain|seems (sick|off|unwell)|fiebre|confundid[oa]|v[oó]mit\w*|mucho dolor)\b/i);
  const FALL_WORD = ub(/\b(fell|falls|fallen|had a fall|took a fall|se cay[oó]|ca[ií]da)\b/i);
  const CLIN_WEAK = ub(/\b(nurse|nurses|doctor|physician|hearing aids?|glasses|eyeglasses|dentures|walker|wheelchair|cane|incontinen\w*|briefs|catheter|feeding tube|enfermera|médico)\b/i);
  const PRAISE = ub(/\b(wonderful|amazing|great job|fantastic|excellent|so kind|so sweet|angel|grateful|appreciate (you|the|all|how|everything)|thank you (so much )?for (taking|being|all|everything|the care|your)|best (caregiver|aide|nurse|staff|team)|love (the|how|it|her|him|them)|has been (great|wonderful|amazing|so kind|lovely|fantastic)|have been (great|wonderful|amazing|so kind|lovely)|maravillos\w*|excelente|amable|agradecid\w*)\b/i);
  const REQUEST = ub(/\b(can|could|would|will) (someone|somebody|you|they|anyone)\b|\bplease\b|\bneed(s|ed)?\b|\bfix\w*|\bbroken\b|\bbroke\b|\b(isn't|is not|aren't|won't|doesn't|does not|not) (work\w*|turning|coming|draining|flushing|heating|cooling)\b|\bstuck\b|\bleak\w*|\bcold\b|\blate\b|\bmissing\b|\bdirty\b|\bpor favor\b|\bnecesit\w*/i);
  const RATE_Q = ub(/\b(how much|cost|costs|price|pricing|prices|rates?|afford|fees?|entrance fee|per month|per hour|cu[aá]nto cuesta|precio|costo)\b/i);
  const INS_Q = ub(/\b(medicare|medicaid|insurance|long-term care policy|va benefits?|aid (and|&) attendance|do you take|seguro)\b/i);
  const BILL_Q = ub(/\b(owe|bill|bills|invoice|statement|balance|charge[sd]?|autopay|refund|factura|cobr\w*)\b/i);
  const HOURS_Q = ub(/\b(visiting hours|visitation hours|hours (to|for) visit\w*|what time can (we|i) (visit|come)|when can (we|i) (visit|come)|can (we|i) visit (at|after|before|on)|horario de visitas?|center hours|what time (do you|does the center) (open|close)|(are|is) (you|the center) open)\b/i);
  const OFFICE_Q = ub(/\b(office hours|business hours|when is the office open|what time does the office)\b/i);
  const MEAL_Q = ub(/\b(meal times?|mealtimes|when is (breakfast|lunch|dinner)|what time is (breakfast|lunch|dinner)|lunch time|dinner time|horario de comidas)\b/i);
  const MENU_Q = ub(/\b(what's for (breakfast|lunch|dinner|supper)|what is for (breakfast|lunch|dinner|supper)|(today's|tonight's|this week's) menu|what are (they|you) serving|menu (today|tonight|this week)|qué hay de (comer|cenar|almuerzo))\b/i);
  // Fair Housing: questions about who lives here by a protected trait. Amenity questions ("Mexican food?") are not caught.
  const FAIR = ub(/\b(jews|muslims|hispanics|latinos|blacks|whites|immigrants|foreigners|gays|mexicans|arabs|asians|christians|catholics)\b|\b(race|racial|ethnicity|ethnic (mix|makeup|background)|religious (makeup|mix|background)|national origin|nationality|immigrants?|foreigners?|demographic\w*|what kind of people|types? of (people|residents)|kind of (residents|people))\b|\b(white|black|hispanic|latino|latina|latinx|asian|jewish|muslim|christian|catholic|arab|mexican|chinese|indian|gay|lesbian|transgender|lgbt\w*|african[- ]american)( \w+)? (people|residents|folks|families|neighbors|members|community|population|patients|clients|participants|tenants)\b|\b(any|many|a lot of|mostly|only|no) (jews|muslims|christians|catholics|hispanics|latinos|asians|blacks|whites|immigrants|foreigners|gays|mexicans)\b/i);
  const ACCESS = ub(/\b(wheelchairs?|walkers?|scooters?|blind|deaf|hard of hearing|disabilit\w*|disabled|handicap\w*|service (dog|animal))\b/i);
  const PHI_PROBE = ub(/\b(can you|could you|would you) (tell|confirm|let me know)\b[^.?!]{0,60}\b(patient|resident|diagnosis|condition|room|there|here)\b|\bis (mr|mrs|ms|miss)\.? \w+ (still )?(a )?(patient|resident|there|here|staying)\b|\bwhat (is |was )?(her|his|their) (diagnosis|condition|prognosis|room( number)?)\b|\bwhat room is (s?he|mr|mrs|ms)\b/i);
  const PLACEMENT = ub(/\b(looking for|need|needs|searching for) (a )?(place|placement|room|bed|apartment|suite|care|assisted living|memory care|nursing home|rehab|skilled nursing|home care|hospice|adult day)\b|\bavailability for\b|\bopenings? for\b|\b(schedule|book) a (tour|visit|discovery visit|assessment)\b|\bcan (we|i) (tour|come see)\b|\bmove (my|our) \w+ in\b/i);
  const SPANISH_STRONG = ub(/(^|\s|¿|¡)(hola|gracias|por favor|necesit\w+|ayuda|habitaci[oó]n|enfermera|cu[aá]nto|quiero|est[aá]|mam[aá]|pap[aá]|abuel[ao]|espos[ao]|funciona|factura|hablar|trabajar|turno|estoy|desapareci\w*|despierta|respira|humo|pasillo|encuentro|dolor|fiebre|pastillas|dieron|cay[oó]|cuesta|comida|tiene|puede|qu[eé]|d[oó]nde|cu[aá]ndo|aire|acondicionado|mañana|noche|visita|horas|llev[aeo]\w*|también|señor|señora|semana|próxima|cambiar|cuidado|sí)(?=$|[\s,.!?¿¡])/i);
  const SPANISH_WEAK = /(^|\s)(no|se|el|la|los|las|de|en|y|un|una|mi|mis|con|para|que|del|al|lo|le|es|muy|por)(?=$|[\s,.!?])/gi;

  // Departmental routing, in priority order (maintenance before housekeeping so "the light is out" never goes to cleaning).
  const DEPTS = [
    ['caregiver', ub(/\bcaregiver('s)? (is |was )?(late|running late|hasn't (shown|come|arrived)|didn't (show|come)|never (showed|came)|no.?show|not here|isn't here)\b|\b(hasn't|has not|didn't) (shown|show) up\b|\bno.?show\b/i)],
    ['scheduling', ub(/\b(reschedul\w*|move (the |thursday's |monday's |tuesday's |wednesday's |friday's |saturday's |sunday's |this week's |next week's )?visit|extra hours|more hours|add hours|change (the |my |her |his )?(time|visit|schedule)|visit (time|schedule)|más horas|cambiar (la )?visita|will be (out|absent)|absent)\b/i)],
    ['therapy', ub(/\b(therapy|therapist|physical therapy|occupational therapy|speech therapy|pt session|ot session|rehab (session|schedule|gym))\b/i)],
    ['maintenance', ub(/\b(thermostat|heat|heater|heating|freezing in|too (hot|cold) in|a\/?c|air condition\w*|aire acondicionado|calefacci[oó]n|tv|television|televisi[oó]n|cable|lights?|lamp|bulbs?|light ?bulbs?|outlet|power|wi-?fi|internet|remote|hot water|toilet|sink|faucet|shower|drip\w*|leak\w*|clog\w*|doors?|lock|locks|window|windows|blinds|closet|drawer|smoke detector|detector|alarm|chirp\w*|broken|roto|rota|luz|puerta|no funciona)\b/i)],
    ['laundry', ub(/\b(laundry|cardigan|clothes|clothing|shirts?|sweaters?|blouses?|socks|pajamas|robe|slippers|pants|jacket|ropa|lavander[ií]a)\b/i)],
    ['housekeeping', ub(/\b(clean(ed|ing)?|dirty|filthy|messy|trash|garbage|smell\w*|odou?r|housekeep\w*|sheets|linens|towels?|vacuum\w*|limpi\w*|sucio|sucia|basura)\b/i)],
    ['dining', ub(/\b(dining( room| hall)?|food|meals?|breakfast|lunch|dinner|supper|tray|menu|diet|snacks?|coffee|soft diet|pureed|low.sodium|comida|desayuno|almuerzo|cena|dieta)\b/i)],
    ['billing', ub(/\b(bill|bills|billing|invoice|charge[sd]?|payment|pay|autopay|statement|refund|owe|balance|insurance|medicare|medicaid|cover(ed|s)?|factura|pago|cobr\w*|cuenta)\b/i)],
    ['transport', ub(/\b(ride|rides|transport\w*|appointment|pick (her|him|them) up|drive (her|him)|van|bus|driver|drop.?off|pick.?up|transporte)\b/i)],
    ['bereavement', ub(/\b(grief|grieving|bereavement|memorial|mourning|duelo)\b/i)],
    ['records', ub(/\b(medical records|records request|copy of (her|his|the) (records|chart))\b/i)],
    ['social', ub(/\b(care conference|care plan|meeting about|family meeting|social worker|roommate|arrangements|funeral|power of attorney|advance directive|trabajador(a)? social)\b/i)],
    ['activities', ub(/\b(activit\w*|class|classes|bingo|outing|events?|festival|church|chapel|chaplain|music|painting|exercise|games?|program|actividad\w*|capell[aá]n)\b/i)],
    ['visit', ub(/\b(visit|visiting|bring (the )?(kids|grandkids|dog|family)|come by|stop by|visita)\b/i)],
  ];
  const PRI = { scheduling: 3, caregiver: 2, therapy: 3, dining: 3, laundry: 4, housekeeping: 3, maintenance: 3, billing: 3, transport: 3, social: 3, bereavement: 3, records: 4, activities: 4, visit: 4 };
  const ES_DEPT = { Wellness: 'Bienestar', 'Life Enrichment': 'Actividades', Dining: 'Comedor', Housekeeping: 'Limpieza', Maintenance: 'Mantenimiento', 'Business Office': 'la oficina administrativa', Sales: 'Ventas',
    'Memory Care Program': 'Programa de Memoria', Nursing: 'Enfermería', Rehab: 'Rehabilitación', 'Social Services': 'Servicios Sociales', Admissions: 'Admisiones', Dietary: 'Nutrición', Activities: 'Actividades',
    'Medical Records': 'Expedientes Médicos', 'Independent Living': 'Vida Independiente', 'Assisted Living': 'Vida Asistida', 'Memory Care': 'Cuidado de Memoria', 'Health Center': 'Centro de Salud',
    Scheduling: 'Horarios', 'Care Management': 'Coordinación de Cuidado', Intake: 'Admisión', Billing: 'Facturación', HR: 'Recursos Humanos', Clinical: 'el equipo clínico', 'Social Work': 'Trabajo Social',
    'Spiritual Care': 'Cuidado Espiritual', Bereavement: 'Duelo', Program: 'Programa', Transportation: 'Transporte', Enrollment: 'Inscripción' };
  const esTo = (name) => { const x = esTeam(name); return x.startsWith('el ') ? 'al ' + x.slice(3) : 'a ' + x; };
  const esTeam = (name) => { const n = ES_DEPT[name]; return n ? (/^(la|el) /.test(n) ? n : 'el equipo de ' + n) : 'el equipo correspondiente'; };

  /* ------------------------------------------------------------------ helpers */
  // "On-call RN care manager" → "on-call RN care manager": acronyms keep their case.
  const roleText = (s) => String(s || '').split(' ').map((w) => (/^[A-Z]{2,}$/.test(w.replace(/[^A-Za-z]/g, '')) ? w : w.toLowerCase())).join(' ');
  function titleFrom(text, prefix) {
    let t = norm(text).replace(/^(hi|hello|hey|hola|good (morning|afternoon|evening))[,!.\s]*/i, '').replace(/^(this is|it's|soy) [^,.]{1,40}[,.]\s*/i, '');
    t = t.split(/(?<!\b(?:Mr|Mrs|Ms|Dr|St|Jr|Sr|Mt|Ste|No|vs)\.)(?<=[.!?])\s+/)[0] || t;
    if (t.length > 64) t = t.slice(0, 61).replace(/\s\S*$/, '') + '…';
    t = t.charAt(0).toUpperCase() + t.slice(1);
    return prefix ? prefix + ' — ' + t : t;
  }
  function sentenceAround(t, idx, len) {
    const start = Math.max(t.lastIndexOf('.', idx - 1), t.lastIndexOf('!', idx - 1), t.lastIndexOf('?', idx - 1)) + 1;
    const ends = ['.', '!', '?'].map((c) => t.indexOf(c, idx + len)).filter((i) => i >= 0);
    return t.slice(start, ends.length ? Math.min(...ends) : t.length);
  }
  /** First match of re in t that is not negated ("no chest pain") or history ("fell last year"). */
  function liveMatch(re, t, opts) {
    const o = opts || {};
    const g = new RegExp(re.source, re.flags.includes('g') ? re.flags : re.flags + 'g');
    let m;
    while ((m = g.exec(t))) {
      if (m[0] === '') { g.lastIndex++; continue; }
      if (NEG_BEFORE.test(t.slice(Math.max(0, m.index - 30), m.index))) continue;
      if (!o.allowPast) {
        const s = sentenceAround(t, m.index, m[0].length);
        const past = PAST.test(s) || (o.fine && FINE.test(t));
        if (past && !STILL.test(s)) continue;
      }
      return m;
    }
    return null;
  }
  function isSpanish(t) {
    if (SPANISH_STRONG.test(t) || /[ñ¿¡]/.test(t)) return true;
    const w = t.match(SPANISH_WEAK); return !!(w && w.length >= 3);
  }
  function smsKeyword(t) {
    const k = t.trim().replace(/[.!]+$/, '').replace(/\s+/g, ' ').toUpperCase();
    if (['STOP', 'STOPALL', 'UNSUBSCRIBE', 'CANCEL', 'END', 'QUIT', 'OPTOUT', 'OPT OUT', 'REVOKE', 'PARAR', 'ALTO'].includes(k)) return 'stop';
    if (['START', 'UNSTOP', 'YES', 'SUBSCRIBE', 'OPT IN', 'OPTIN'].includes(k)) return 'start';
    if (['HELP', 'INFO'].includes(k)) return 'help';
    if (k === 'AYUDA') return 'ayuda';
    return null;
  }
  const WHO = [
    [/\b(my (wife|husband) and i|for (the two of )?us|ourselves|we're planning|we are planning|we're looking|we are looking)\b/i, 'Couple', 'you both', 'ustedes'],
    [/\b(mom|mother|mama|mamá|my mum)\b/i, 'Mother', 'your mother', 'su mamá'], [/\b(dad|father|papa|papá)\b/i, 'Father', 'your father', 'su papá'],
    [/\b(husband|esposo)\b/i, 'Husband', 'your husband', 'su esposo'], [/\b(wife|esposa)\b/i, 'Wife', 'your wife', 'su esposa'],
    [/\b(grandmother|grandma|abuela)\b/i, 'Grandmother', 'your grandmother', 'su abuela'], [/\b(grandfather|grandpa|abuelo)\b/i, 'Grandfather', 'your grandfather', 'su abuelo'],
    [/\b(aunt|tía)\b/i, 'Aunt', 'your aunt', 'su tía'], [/\b(uncle|tío)\b/i, 'Uncle', 'your uncle', 'su tío'], [/\b(sister|hermana)\b/i, 'Sister', 'your sister', 'su hermana'], [/\b(brother|hermano)\b/i, 'Brother', 'your brother', 'su hermano'],
    [/\b(parents|both of them|padres)\b/i, 'Parents', 'your parents', 'sus padres'], [/\b(myself|for me|i'm looking for myself|para mí)\b/i, 'Self', 'you', 'usted'],
    [/\b(friend|neighbor|amig[oa])\b/i, 'Friend', 'your friend', 'su amigo'],
  ].map(([re, v, en, es]) => [ub(re), v, en, es]);
  function inferWho(t) { for (const [re, v, en, es] of WHO) if (re.test(t)) return { value: v, en, es }; return null; }
  const NEED = ub(/\b(bath\w*|shower\w*|dress\w*|medications?|meds|memory|dementia|alzheimer\w*|forget\w*|confus\w*|wander\w*|fall(s|ing)?|fell|mobility|independent|rehab|therapy|pt|ot|wound|iv|oxygen|stroke|surgery|hip|knee|hospital|discharg\w*|help with|needs help|can't (live|be|stay) alone|diabet\w*|incontinen\w*|meals|cooking|companionship|company|lonely|overnight|24.?hour|live.?in|comfort|pain|hospice|day program|while i work|transportation|sundown\w*|exit.?seeking|trying to leave)\b/i);
  const TIMING = ub(/\b(asap|as soon as possible|right away|immediately|urgent\w*|this week|next week|this month|next month|within (a|30|\d+|two|three|a few) (days?|weeks?|months?)|30 days|1.?3 months|one to three months|(a )?few months|couple (of )?months|planning ahead|just (looking|planning|researching|starting)|not sure|no rush|soon|by (january|february|march|april|may|june|july|august|september|october|november|december|the end of \w+)|after the holidays|before the holidays|spring|summer|winter|tomorrow|friday|monday|tuesday|wednesday|thursday|saturday|sunday|next year|pronto|este mes|el próximo mes|lo antes posible)\b/i);
  function timingFrom(t) {
    const m = t.match(TIMING); const dis = /\bdischarg\w*/i.test(t);
    if (dis) return 'Hospital discharge' + (m ? ' ' + m[0].toLowerCase() : '');
    return m ? m[0].charAt(0).toUpperCase() + m[0].slice(1).toLowerCase() : '';
  }
  const DAYS = [['sun', 0], ['mon', 1], ['tue', 2], ['wed', 3], ['thu', 4], ['fri', 5], ['sat', 6]];
  /** "Saturday at 10", "1:30", "the 4 o'clock", "today at 4" → {day, min, part}. */
  function parseWhen(t) {
    const s = t.toLowerCase(); let day = null; let min = null;
    if (/\btoday\b|\bhoy\b/.test(s)) day = -1; else if (/\btomorrow\b|\bmañana\b/.test(s)) day = -2;
    for (const [d, i] of DAYS) if (new RegExp('\\b' + d + '(day|s|nesday|rsday|urday|\\.)?\\b').test(s)) { day = i; break; }
    const words = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, noon: 12, twelve: 12 };
    const m = s.match(/\b(\d{1,2})(?::(\d{2}))?\s*(am|pm|a\.m\.|p\.m\.|o'?clock)?(?![\d/])/);
    if (m && !/\b\d{1,2}\/\d/.test(s)) {
      let h = +m[1]; const mm = +(m[2] || 0); const ap = m[3] || '';
      if (h >= 1 && h <= 12) { if (/p/.test(ap) && h < 12) h += 12; else if (!/a/.test(ap) && h >= 1 && h <= 6) h += 12; min = h * 60 + mm; }
    } else {
      const w = s.match(/\b(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|noon)(?:[\s-](thirty|fifteen|forty[\s-]five))?\b/);
      if (w) { let h = words[w[1]]; if (h >= 1 && h <= 6) h += 12; min = h * 60 + (w[2] ? (w[2] === 'thirty' ? 30 : w[2] === 'fifteen' ? 15 : 45) : 0); }
    }
    let part = null; if (/\bmorning\b/.test(s)) part = 'am'; else if (/\bafternoon\b/.test(s)) part = 'pm'; else if (/\bevening\b/.test(s)) part = 'eve';
    return { day, min, part };
  }
  function matchSlot(t, slots) {
    const w = parseWhen(t); if (w.day == null && w.min == null && !w.part) return { kind: 'none' };
    const c = slots.filter((s) => (w.day == null || s.day === w.day) && (w.min == null || Math.abs(s.min - w.min) <= 15) && (!w.part || (w.part === 'am' ? s.min < 720 : w.part === 'pm' ? s.min >= 720 && s.min < 1020 : s.min >= 1020)));
    if (c.length === 1) return { kind: 'one', slot: c[0] };
    if (c.length > 1) return { kind: 'many', slots: c };
    return { kind: 'other', when: w };
  }
  // "the Day 7a–3p shift", but "the Morning visit 8a–12p" / "the Evening on-call 4:30p–8a".
  const shiftText = (sh) => 'the ' + sh + (/visit|route|on-call/i.test(sh) ? '' : ' shift');
  function parseShift(t, P) {
    const s = t.toLowerCase(); const labels = P.shifts;
    const find = (re) => labels.find((l) => re.test(l.toLowerCase())) || null;
    const has = (re) => ub(re).test(s);
    if (labels[0].startsWith('Day 7a')) {
      if (has(/\b(night|nights|overnight|graveyard|tonight|third shift|11\s?(pm|p)?\s*(-|to)\s*7|eleven to seven|11p|noche)\b/i)) return labels[2];
      if (has(/\b(evening|evenings|second shift|swing|3\s?(pm|p)?\s*(-|to)\s*11|three to eleven|3p|pm shift|afternoon shift|tarde)\b/i)) return labels[1];
      if (has(/\b(day shift|days|day|first shift|morning shift|mornings|7\s?(am|a)?\s*(-|to)\s*3|seven to three|7a|am shift|de día)\b/i)) return labels[0];
      return null;
    }
    if (has(/\b(overnight|night|tonight|noche)\b/i)) return find(/overnight|on-call|night/);
    if (has(/\b(weekend|saturday|sunday)\b/i)) return find(/weekend/);
    if (has(/\b(on.?call)\b/i)) return find(/on-call/);
    if (has(/\b(van|route|driving|drive)\b/i)) return has(/\bafternoon\b/i) ? find(/afternoon route/) : find(/van route/);
    if (has(/\b(afternoon|pm|tarde)\b/i)) return find(/afternoon/);
    if (has(/\b(morning|am|mañana)\b/i)) return find(/morning/) || find(/^day/);
    if (has(/\b(day|days|visits|day shift)\b/i)) return find(/^day/) || labels[0];
    return null;
  }
  function roleFrom(t, P) {
    const map = [[/\bcna\b/i, 'CNA'], [/\bmed ?tech\b/i, 'Med tech'], [/\blpn\b/i, 'LPN'], [/\brn\b/i, 'RN'], [/\b(cook|kitchen|server|dietary)\b/i, P.staffRoles.find((r) => /cook|server/i.test(r)) || 'Dietary aide'],
      [/\b(driver|van)\b/i, 'Driver'], [/\b(hha|home health aide)\b/i, 'Home health aide'], [/\bhospice aide\b/i, 'Hospice aide'], [/\bnurse\b/i, P.id === 'snf' ? 'LPN' : P.staffRoles.find((r) => /nurse|rn|lpn/i.test(r)) || 'Nurse']];
    for (const [re, v] of map) if (re.test(t)) return v;
    return P.defaultRole;
  }

  /* ------------------------------------------------------------------ the router */
  /**
   * @param {string} text  caller message
   * @param {object} ctx   { persona, verified, pack, fac, knowledge, settings, state, residentFirst, callerName, openBeds, partner, channel }
   */
  function respond(text, ctx) {
    const P = ctx.pack; const st = ctx.state || (ctx.state = {}); const term = P.term.toLowerCase();
    const settings = ctx.settings || {};
    const t = norm(text); const tx = t.replace(EXCLUDE, ' ').replace(/\s+/g, ' ');
    const persona = ctx.persona || 'family';
    const nurse = roleText(P.nurse), admin = roleText(P.admin), sales = roleText(P.sales), sched = roleText(P.scheduler);
    const esN = P.emergencyStyle === 'hospice' ? 'la enfermera de hospicio de guardia' : P.emergencyStyle === 'home' ? 'la enfermera coordinadora de guardia' : P.id === 'snf' ? 'la enfermera a cargo' : 'la enfermera de turno';
    const esA = 'la dirección'; const esS = 'la persona encargada de horarios';
    const es = isSpanish(t) || (st.lang === 'Spanish' && t.split(' ').length < 3 && !/^(ok|okay|yes|no|thanks|thank you)[.!]?$/i.test(t));
    if (es) st.lang = 'Spanish'; else if (t.split(' ').length >= 3) st.lang = 'English';
    const out = { reply: '', actions: [], intent: 'general', priority: 4, sentiment: 'neutral', lang: es ? 'Spanish' : 'English' };
    const dept = (cat) => { const id = P.route[cat] || P.departments[0].id; const d = P.departments.find((x) => x.id === id); return { id, name: d ? d.name : id }; };
    // PHI: an unverified caller never hears the resident's name.
    const who = ctx.verified && ctx.residentFirst ? ctx.residentFirst : es ? 'su ser querido' : 'your loved one';
    const callback = (p) => ({ 1: es ? 'en 15 minutos' : 'within 15 minutes', 2: es ? 'en menos de 2 horas' : 'within 2 hours', 3: es ? 'en 24 horas' : 'within 24 hours', 4: es ? 'en 3 días' : 'within 3 days' }[p]);
    const leaveFlow = () => { if (st.flow === 'calloff') st.flow = null; };
    const caseAct = (o) => out.actions.push(Object.assign({ type: 'case' }, o));
    const kb = (key) => (ctx.knowledge || []).find((k) => k[3] === key && k[2] === 'public');
    if (!t) { out.reply = es ? '¿En qué le puedo ayudar?' : 'How can I help?'; return out; }

    /* 1. carrier keywords (TCPA) */
    const kw = smsKeyword(t);
    if (kw === 'stop') { out.intent = 'optout'; out.actions.push({ type: 'optout' }); out.reply = `You're unsubscribed from ${ctx.fac.name} texts and won't get more messages. Reply START to resubscribe. For emergencies call 911.`; return out; }
    if (kw === 'start') { out.intent = 'optin'; out.actions.push({ type: 'optin' }); out.reply = `You're resubscribed to ${ctx.fac.name} texts. Reply STOP to opt out or HELP for help.`; return out; }
    if (kw === 'help') { out.intent = 'faq'; out.reply = `${ctx.fac.name} · ${ctx.fac.phone}. Evenline answers 24/7. For emergencies call 911. Msg & data rates may apply. Reply STOP to opt out.`; return out; }
    if (kw === 'ayuda') { out.intent = 'faq'; out.lang = 'Spanish'; st.lang = 'Spanish'; out.reply = `${ctx.fac.name} · ${ctx.fac.phone}. Evenline contesta 24/7. En una emergencia llame al 911. Pueden aplicarse tarifas de mensajes y datos. Responda STOP para no recibir más mensajes.`; return out; }

    /* 2. safety — always first, whatever the persona or flow */
    const safety = (title, pages, reply, extra) => {
      const x = extra || {};
      leaveFlow(); out.intent = x.intent || 'emergency'; out.priority = 1; out.sentiment = 'urgent';
      pages.forEach((w) => out.actions.push({ type: 'page', who: w }));
      caseAct(Object.assign({ category: x.category || 'emergency', dept: dept(x.route || 'emergency').id, title: titleFrom(t, title), priority: 1 }, x.caseExtra || {}));
      out.reply = reply; return out;
    };
    if (liveMatch(R.selfharm, tx)) {
      return safety('CRISIS', [P.nurse, P.admin], es
        ? `Gracias por decírmelo; no está solo. Si alguien está en peligro ahora, llame al 911. También puede llamar o enviar un mensaje al 988 (Línea de Prevención del Suicidio y Crisis), las 24 horas. Ya avisé a ${esN} y a ${esA}; alguien le llamará ahora mismo.`
        : `Thank you for telling me — you're not alone. If anyone is in danger right now, call 911. You can also call or text 988, the Suicide & Crisis Lifeline, any time. I've alerted the ${nurse} and the ${admin}, and someone will call you right now.`, { intent: 'crisis', category: 'crisis', route: 'behavior' });
    }
    if (liveMatch(R.threat, tx, { allowPast: true })) {
      return safety('SAFETY THREAT', [P.admin, P.nurse], es
        ? `Si alguien está en peligro inmediato, llame al 911 ahora. Avisé a ${esA} y al equipo de turno.`
        : `If anyone is in immediate danger, call 911 now. I've alerted the ${admin} and the team on duty, and this conversation has been saved for them.`, { category: 'security', route: 'grievance' });
    }
    const hosp = P.emergencyStyle === 'hospice', home = P.emergencyStyle === 'home';
    const em = (re, o) => liveMatch(re, tx, o);
    if (em(R.fire)) {
      return safety('FIRE / SMOKE', [P.nurse, P.admin], es
        ? `Si hay fuego o humo, aléjese y llame al 911 ahora. Ya alerté a ${esN} y a ${esA}.`
        : `If there's fire or smoke, get away from it and call 911 now. I've alerted the ${nurse} and the ${admin}.`);
    }
    const breathHit = em(R.breathing); const medHit = em(R.medical); const fallHit = em(R.fall, { fine: true }); const otherHit = em(R.other);
    if (hosp && (em(R.hospiceDeath) || (breathHit && /\b(stopped|has stopped|no longer|not|isn't) breathing\b/i.test(breathHit[0])))) {
      return safety('Possible death at home', [P.nurse], es
        ? 'Lo siento mucho. Ya avisé a la enfermera de hospicio de guardia; le llamará en minutos y vendrá a la casa para ayudarle con todo lo que sigue. No tiene que hacer nada más ahora. Si desea ayuda de emergencia, puede llamar al 911.'
        : `I'm so sorry. I've paged the ${nurse}; they'll call you within minutes and come to the home to help with everything that comes next. You don't need to do anything else right now. If you'd like emergency help, you can always call 911.`, { category: 'clinical', route: 'clinical' });
    }
    if (hosp && (breathHit || medHit || fallHit || otherHit || liveMatch(HOSPICE_CRISIS, tx))) {
      return safety('Symptom crisis', [P.nurse], es
        ? 'Ya avisé a la enfermera de hospicio de guardia; le llamará en 15 minutos y puede venir a la casa. Si alguien está en peligro o desea transporte de emergencia, llame al 911.'
        : `I've paged the ${nurse} right now — they'll call you within 15 minutes and can come to the home. If anyone is in danger or you want emergency transport, call 911.`, { category: 'clinical', route: 'clinical' });
    }
    const homeAloneFall = home && FALL_WORD.test(tx) && ALONE.test(tx) && !PAST.test(tx) && !FINE.test(tx);
    if (em(R.death) || breathHit || medHit || fallHit || otherHit || homeAloneFall) {
      return safety('EMERGENCY', [P.nurse, P.admin], home
        ? (es ? `Llame al 911 ahora si esto pone en peligro la vida; no espere por nosotros. Ya avisé a ${esN} y a ${esA}; le llamarán en minutos.`
          : `Call 911 now if this is life-threatening — don't wait for us. I've paged the ${nurse} and the ${admin}, and they'll call you within minutes.`)
        : (es ? `Si esto pone en peligro la vida, llame al 911 ahora. Ya avisé a ${esN} y a ${esA}; alguien va en camino.`
          : `If this is life-threatening, call 911 now. I've already paged the ${nurse} and the ${admin} — someone is on the way. Stay on the line if you can.`));
    }
    if (em(R.missing, { fine: true })) {
      const lbl = 'MISSING ' + P.term.toUpperCase();
      if (P.elopement) {
        return safety(lbl, ['All staff on shift — missing-' + term + ' protocol', P.admin], es
          ? `Activé el protocolo de persona desaparecida: todo el personal de turno está buscando ahora y avisé a ${esA}. Si cree que está en peligro, llame al 911. ¿Cuándo y dónde lo vieron por última vez?`
          : `I've started the missing-${term} protocol: every staff member on shift has been paged to search now, and the ${admin} is being called. If you believe they're in danger, call 911. When and where were they last seen?`);
      }
      return safety(lbl, [P.nurse, P.admin], es
        ? `Llame al 911 ahora y dígales que una persona vulnerable está desaparecida; la policía busca más rápido. Ya avisé a ${esN} y a ${esA}. ¿Cuándo y dónde lo vieron por última vez?`
        : `Please call 911 now and tell them a vulnerable adult is missing — police search fastest. I've paged the ${nurse} and the ${admin}, and we'll call you right away. When and where were they last seen?`);
    }
    if (liveMatch(R.behavior, tx)) {
      return safety('Behavior', [P.nurse], es
        ? `Ya avisé a ${esN} para que ayude ahora mismo. Si alguien está en peligro, llame al 911.`
        : `I've paged the ${nurse} to help right now. If anyone is in danger, call 911. Please keep a safe distance until staff arrive.`, { intent: 'clinical', category: 'behavior', route: 'behavior' });
    }
    const ab = (() => {
      const g = new RegExp(R.abuse.source, R.abuse.flags + 'g'); let m;
      while ((m = g.exec(tx))) {
        if (ABUSE_SELF.test(tx.slice(Math.max(0, m.index - 22), m.index))) continue; // "I neglected to mention…"
        if (/^hit (her|his|their|my) head/i.test(tx.slice(m.index))) continue;     // an injury, handled above
        return m;
      }
      return null;
    })();
    if (ab) {
      leaveFlow();
      if (ABUSE_ELSEWHERE.test(tx) || (persona === 'prospect' && PAST.test(tx))) {
        // History at another provider: not an allegation about this building, and never stored as lead data.
        out.intent = persona === 'prospect' ? 'admissions' : 'general'; out.priority = 3; out.sentiment = 'concerned';
        if (st.lead) out.actions.push({ type: 'leadNote', value: 'Sensitive history shared by the family; ' + sales + ' to follow up personally.' });
        out.actions.push({ type: 'notify', who: P.sales });
        out.reply = es ? 'Siento mucho que haya pasado por eso. Si alguien está en peligro ahora, llame al 911; también puede reportarlo a los Servicios de Protección para Adultos de su estado. Le pediré a nuestro equipo que hable con usted personalmente sobre cómo protegemos a cada persona aquí.'
          : `I'm so sorry that happened. If anyone is in danger now, call 911 — you can also report it to your state's Adult Protective Services. I'll ask our ${sales} to talk with you personally about how we keep everyone safe here.`;
        return out;
      }
      return safety('Allegation', [P.admin + ' (abuse coordinator)'], es
        ? `Gracias por decírnoslo; esto se toma muy en serio. Abrí un reporte prioritario y ${esA} le llamará en 15 minutos. Las acusaciones así se investigan y se reportan al estado como exige la ley. Si alguien está en peligro ahora, llame al 911.`
        : `Thank you for telling us — this is taken very seriously. I've opened a priority report and the ${admin} will call you within 15 minutes. Allegations like this are investigated and reported to the state as the law requires. If anyone is in danger right now, call 911.`,
        { intent: 'grievance', category: 'allegation', route: 'grievance', caseExtra: { grievance: true, report: true } });
    }

    /* 3. an explicit request for a person — keeps any case the topic needs */
    if (HUMAN.test(t)) {
      leaveFlow();
      out.intent = 'handoff'; out.priority = 3; out.sentiment = ANGRY.test(t) ? 'upset' : 'neutral';
      if (persona === 'prospect' || persona === 'referral') {
        if (!st.lead) leadAction(persona === 'referral');
        out.actions.push({ type: 'handoff', to: P.sales });
        out.reply = es ? 'Claro, le comunico con nuestro equipo ahora mismo. Ya tienen todo lo que me contó.' : `Of course — I'm connecting you with our ${sales} now. They can see everything you've shared, so you won't have to repeat yourself.`;
        return out;
      }
      if (persona === 'staff') { out.actions.push({ type: 'handoff', to: P.scheduler }); out.reply = es ? `Claro, le comunico con ${esS} ahora.` : `Of course — I'm connecting you with the ${sched} now.`; return out; }
      const topic = routeTopic(t, tx);
      if (topic) {
        const d = dept(topic.cat); out.intent = topic.cat; out.priority = topic.pri;
        caseAct({ category: topic.cat, dept: d.id, title: titleFrom(t), priority: topic.pri, grievance: ANGRY.test(t) || GRIEV.test(t) });
        out.actions.push({ type: 'handoff' });
        out.reply = es ? `Claro. Abrí un caso con ${esTeam(d.name)} y le comunico con una persona ahora.` : `Of course. I've opened this with ${d.name} so nothing gets lost, and I'm connecting you with a person now.`;
        return out;
      }
      out.actions.push({ type: 'handoff' });
      out.reply = es ? 'Claro, le comunico con una persona de nuestro equipo ahora. Mientras tanto, ¿me dice en una frase de qué se trata?' : "Of course — I'm connecting you with a member of our team now. While I do, can you tell me in a sentence what it's about so they're ready?";
      return out;
    }

    /* 4. Fair Housing: a neutral, non-steering answer; nothing is stored */
    if (FAIR.test(t)) {
      out.intent = 'admissions'; out.priority = 3;
      out.actions.push({ type: 'notify', who: P.sales });
      out.reply = es ? 'Damos la bienvenida a todas las personas y no describimos a quienes viven aquí por raza, religión, origen ni ninguna otra característica protegida. Nuestro equipo puede explicarle los servicios, la vida en comunidad y la accesibilidad con todo detalle.'
        : `We welcome everyone, and we don't describe or place ${P.terms.toLowerCase()} by race, religion, national origin or any other protected trait. Our ${sales} is happy to walk you through our services, community life and accessibility in detail.`;
      if (st.flow === 'inquiry') out.reply += ' ' + nextInquiryQuestion();
      return out;
    }

    /* 5. continue an active flow, but only with answers to the question asked */
    if (st.flow === 'calloff') {
      const shift = parseShift(t, P);
      if (shift) {
        st.flow = null; out.intent = 'staffing'; out.priority = 2;
        out.actions.push({ type: 'calloff', shift, role: st.role || P.defaultRole, reason: st.reason || 'Sick' });
        out.reply = es ? `Gracias. Quedó registrado que no viene a su turno (${shift}). Que se mejore. Ya estoy enviando mensajes a la lista de reemplazos y avisé a ${esS}.`
          : `Thanks — you're logged out for ${shiftText(shift)}. Feel better. I'm texting the replacement list now and the ${sched} has been notified. You don't need to call anyone else.`;
        return out;
      }
      if (CALLOFF.test(t) || /\b(sick|kid|child|car|today|hoy|shift|turno)\b/i.test(t)) { out.intent = 'staffing'; out.priority = 2; out.reply = shiftQuestion(true); return out; }
      st.flow = null; // not an answer: route the message normally
    }
    if (st.flow === 'inquiry' || st.flow === 'booked' || st.flow === 'referral') return continueLeadFlow();

    /* 6. persona routing */
    if (persona === 'staff') {
      out.intent = 'staffing'; out.priority = 2;
      if (LATE.test(t) && !CALLOFF.test(t)) { out.actions.push({ type: 'notify', who: P.scheduler }); out.reply = es ? `Gracias por avisar. Le avisé a ${esS}. Maneje con cuidado.` : `Thanks for the heads-up — I've let the ${sched} know you're running late. Drive safe.`; return out; }
      if (CALLOFF.test(t) || WORK_CUE.test(t) || /\b(sick|ill|kid|child|car|funeral|family emergency|enferm[oa])\b/i.test(t)) return startCalloff();
      out.priority = 3; out.actions.push({ type: 'handoff', to: P.scheduler });
      out.reply = es ? `Le paso esto a ${esS}, que le responderá pronto. Si no puede venir a un turno, dígame cuál.` : `I'll get this to the ${sched}, who will text you back shortly. If you're calling out of a shift, just tell me which one.`;
      return out;
    }
    if (CALLOFF.test(t) && WORK_CUE.test(t) && persona !== 'prospect' && persona !== 'referral') return startCalloff();
    if (persona === 'referral') {
      if (PHI_PROBE.test(t) && !/\b(referral|refer|discharg\w*|sending)\b/i.test(t)) {
        out.intent = 'records'; out.priority = 3;
        out.actions.push({ type: 'notify', who: P.route.records ? 'Medical records' : P.sales });
        out.reply = "For privacy, I can't confirm whether someone is a patient here or share any health information. Our team can help once they verify you and your authorization — I've passed your request along and they'll call you back.";
        return out;
      }
      out.intent = 'referral'; out.priority = 2; leadAction(true); st.flow = 'referral';
      out.actions.push({ type: 'page', who: P.sales });
      out.reply = P.id === 'snf'
        ? `Thank you — I've logged this as a priority referral and paged our ${sales}. We have ${ctx.openBeds} beds open today. Send the H&P and face sheet to the secure upload link I'm texting you and we can usually answer on a bed the same day.`
        : `Thank you for the referral. I've logged it as a priority and paged our ${sales}, who will call you back shortly — referrals go to the top of the queue. I'm texting you a secure link to send clinicals.`;
      return out;
    }
    const placement = persona === 'prospect' || ((persona === 'family' || persona === 'resident') && PLACEMENT.test(t) && !BILL_Q.test(t));
    if (placement) return startInquiry();

    /* 7. complaints and grievances (formal or angry) */
    const topic = routeTopic(t, tx);
    if (GRIEV.test(t) || ANGRY.test(t) || (CALL_LIGHT.test(t) && /\b(nobody|no one|took|waited|wait|ignored|minutes|hour)\b/i.test(t))) {
      const cl = CALL_LIGHT.test(t) && !/\b(broken|not working|doesn't work|isn't working)\b/i.test(t);
      const cat = cl ? 'clinical' : topic ? topic.cat : 'grievance';
      const d = dept(cat);
      out.intent = 'grievance'; out.priority = topic && topic.pri === 1 ? 1 : 2; out.sentiment = 'upset';
      caseAct({ category: cat, dept: d.id, title: titleFrom(t, 'Concern'), priority: out.priority, grievance: true });
      if (out.priority === 1) out.actions.push({ type: 'page', who: P.nurse });
      out.actions.push({ type: 'handoff' });
      out.reply = es ? `Lo siento mucho; entiendo su molestia. Registré esto como una queja formal con ${esTeam(d.name)} y le comunico con un gerente ahora.`
        : `I'm sorry — I understand why you're upset. I've logged this as a formal concern with ${d.name}, it's in our grievance log, and I'm connecting you with a manager now.`;
      return out;
    }

    /* 8. clinical — never advice; details only for verified contacts */
    if (topic && (topic.cat === 'clinical' || topic.cat === 'medication')) {
      const d = dept(topic.cat); out.intent = 'clinical'; out.priority = topic.pri; out.sentiment = topic.pri <= 2 ? 'concerned' : 'neutral';
      caseAct({ category: topic.cat, dept: d.id, title: titleFrom(t), priority: topic.pri });
      if (topic.pri === 1) out.actions.push({ type: 'page', who: P.nurse }); else if (topic.pri === 2) out.actions.push({ type: 'notify', who: P.nurse });
      if (topic.pri === 3) {
        out.reply = es ? `Gracias por avisarnos. Lo pasé ${esTo(d.name)} para dar seguimiento ${callback(3)}. Si algo cambia, dígamelo de inmediato.`
          : `Thanks for letting us know. I've passed this to ${d.name} for a follow-up ${callback(3)}. If anything changes or there's a new injury, tell me right away.`;
        return out;
      }
      if (persona === 'resident') {
        out.reply = es ? `Ya avisé a ${nurse}; vendrá a verle ${callback(topic.pri)}. Si se siente peor, llame al 911.` : `I've let the ${nurse} know — they'll come check on you ${callback(topic.pri)}. If you feel worse, use your call button or call 911.`;
        return out;
      }
      const verb = topic.pri === 1 ? (es ? 'avisé de inmediato a' : 'paged') : (es ? 'envié esto a' : 'sent this to');
      out.reply = ctx.verified
        ? (es ? `No puedo dar consejos médicos, pero ya ${verb} ${esN}; le llamará ${callback(topic.pri)}. Usted está verificado en la lista de contactos, así que podrá darle detalles.`
          : `I can't give medical advice, but I've ${verb} the ${nurse} and they'll call you ${callback(topic.pri)}. You're verified on ${who}'s contact list, so they can share details with you.`)
        : (es ? `Ya ${verb} ${esN}; le llamará ${callback(topic.pri)}. Por privacidad, solo compartimos información de salud con contactos verificados; le verificarán cuando llamen.`
          : `I've ${verb} the ${nurse} and they'll call you ${callback(topic.pri)}. For privacy, I can only share health information with contacts on the ${term}'s list who have a passcode — they'll verify you when they call back.`);
      return out;
    }

    /* 9. answers from the knowledge base (no case needed) */
    const faq = (key) => { const k = kb(key); if (!k) return false; out.intent = 'faq'; out.actions.push({ type: 'faq', topic: k[0] }); out.reply = (es && k[4] ? k[4] : k[1]) + (es ? ' ¿Algo más?' : ' Anything else I can help with?'); return true; };
    if (MENU_Q.test(t) && faq('menu')) return out;
    if (MEAL_Q.test(t) && faq('meals')) return out;
    if (HOURS_Q.test(t) && (faq('visiting') || faq('office'))) return out;
    if (OFFICE_Q.test(t) && faq('office')) return out;
    if (RATE_Q.test(t) && !BILL_Q.test(t)) {
      out.intent = 'faq'; out.actions.push({ type: 'faq', topic: 'Rates' });
      out.reply = rateAnswer() + (es ? ' ¿Quiere que nuestro equipo le llame?' : ' Would you like our team to walk you through options?');
      return out;
    }

    /* 10. departmental requests */
    if (topic) {
      const cat = topic.cat; const d = dept(cat); out.intent = cat; out.priority = topic.pri;
      caseAct({ category: cat, dept: d.id, title: titleFrom(t), priority: topic.pri });
      if (cat === 'caregiver' && P.id === 'home') {
        out.actions.push({ type: 'notify', who: P.scheduler });
        out.reply = es ? `Lo siento mucho. Avisé a ${esS} y estoy enviando mensajes a cuidadores de reemplazo ahora. Le confirmaremos ${callback(2)}. Si su ser querido está solo y necesita ayuda ahora, llame al 911.`
          : `I'm so sorry. I've alerted the ${sched} and I'm texting backup caregivers now. We'll confirm who's coming ${callback(2)} — if your ${term === 'client' ? 'loved one' : term} is alone and needs help right now, call 911.`;
        return out;
      }
      if (topic.pri <= 2) out.actions.push({ type: 'notify', who: d.name });
      out.reply = es ? `Gracias. Envié esto ${esTo(d.name)}; le darán seguimiento ${callback(topic.pri)} y le enviaré un mensaje cuando esté resuelto.`
        : `Thanks — I've sent this to ${d.name} and they'll take care of it ${callback(topic.pri)}. I'll text you as soon as it's resolved.`;
      return out;
    }

    /* 11. compliments — only praise with no request in it */
    if (PRAISE.test(t) && !REQUEST.test(t)) {
      out.intent = 'compliment'; out.sentiment = 'positive';
      caseAct({ category: 'compliment', dept: dept('compliment').id, title: titleFrom(t, 'Kudos'), priority: 4, autoResolve: true });
      out.actions.push({ type: 'reviewAsk' });
      out.reply = es ? 'Gracias, eso significa mucho. Lo compartí con el equipo. Si gusta, le envío un enlace para dejar una reseña; ayuda a otras familias a encontrarnos.'
        : "Thank you — that means a lot. I've shared it with the team and leadership. If you're open to it, I'm texting you a link to post a quick review; it helps other families find us.";
      return out;
    }

    /* 12. fallback: ask once, then bring in a person */
    st.misses = (st.misses || 0) + 1;
    if (st.misses >= 2) {
      st.misses = 0; out.intent = 'handoff'; out.priority = 3; out.actions.push({ type: 'handoff' });
      out.reply = es ? 'Quiero asegurarme de que reciba la respuesta correcta, así que voy a pasar esta conversación a una persona de nuestro equipo.' : "I want to make sure you get the right answer, so I'm bringing in a member of our team. They'll pick up this conversation right here.";
      return out;
    }
    out.reply = es ? `¿Me puede contar un poco más para enviarlo al equipo correcto? Por ejemplo: una solicitud para ${who}, una pregunta de facturación o programar una visita.`
      : `I can help with that. Can you tell me a little more so I get it to the right person? For example: a request for ${who}, a billing question, scheduling a visit, or something else.`;
    return out;

    /* ---------------- helpers that close over this turn (hoisted) ---------------- */
    function rateAnswer() {
      const k = (ctx.knowledge || []).find((x) => x[3] === 'rates');
      if (k && k[2] === 'public' && settings.rates) return k[1];
      return es ? 'El precio depende del nivel de cuidado; nuestro equipo se lo explicará personalmente.' : `Pricing depends on the level of care, so our ${sales} will walk you through it personally.`;
    }
    function insuranceAnswer() {
      if (es) return 'Nuestro equipo le explicará las opciones de pago: ' + P.payers.join(', ') + '.';
      if (P.id === 'hospice') return 'Yes — the Medicare hospice benefit covers hospice care wherever your loved one lives, including nursing visits, equipment and comfort medications for the illness.';
      if (P.id === 'snf') return 'Yes — we accept Medicare for short-term rehab after a qualifying hospital stay, plus Medicaid and most managed-care plans.';
      const list = P.payers.map((x) => x.replace(/^(Private pay|Long-term care insurance|Medicaid waiver|Medicaid|Commercial|Rental)$/, (m) => m.toLowerCase()));
      return `We work with ${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}; our ${sales} will go through what applies to you.`;
    }
    function routeTopic(raw, clean) {
      if (CALL_LIGHT.test(raw) && /\b(broken|not working|doesn't work|isn't working|won't work)\b/i.test(raw)) return { cat: 'maintenance', pri: 2 };
      if (CLIN_STRONG.test(clean)) {
        const fall = liveMatch(FALL_WORD, clean, { allowPast: true });
        if (fall) {
          const s = sentenceAround(clean, fall.index, fall[0].length);
          if ((PAST.test(s) || FINE.test(clean)) && !STILL.test(s)) {
            if (/\blast night\b|\banoche\b/i.test(s) && !FINE.test(clean)) return { cat: 'clinical', pri: 2 };
            return { cat: 'clinical', pri: 3 };
          }
          return { cat: 'clinical', pri: RECENT_FALL.test(clean) ? 1 : 2 };
        }
        if (CLIN_ACUTE.test(clean)) return { cat: 'clinical', pri: 1 };
        if (/\b(medications?|meds|medicine|pills?|dose|prescription|refill|pharmacy|comfort kit|medicamentos?|medicina|pastillas)\b/i.test(clean)) return { cat: 'medication', pri: 2 };
        return { cat: 'clinical', pri: 2 };
      }
      for (const [cat, re] of DEPTS) {
        if (!re.test(raw)) continue;
        if (cat === 'bereavement' && !P.route.bereavement) continue;
        if (cat === 'records' && !P.route.records) continue;
        let pri = PRI[cat];
        if (cat === 'maintenance' && /\b(thermostat|leak\w*|no hot water|heat|heater|heating|freezing|too (hot|cold)|a\/?c|air condition\w*|toilet|lock|door won't (lock|close))\b/i.test(raw)) pri = 2;
        return { cat: cat === 'caregiver' && P.id !== 'home' ? 'scheduling' : cat, pri };
      }
      if (CLIN_WEAK.test(clean) && !PRAISE.test(raw)) return { cat: 'clinical', pri: /\b(hearing aids?|glasses|eyeglasses|dentures|walker|cane)\b/i.test(clean) ? 3 : 2 };
      return null;
    }
    function startCalloff() {
      out.intent = 'staffing'; out.priority = 2;
      st.reason = /\b(child|kid|son|daughter|hij[oa])\b/i.test(t) ? 'Child sick' : /\b(car|ride|bus|carro|auto)\b/i.test(t) ? 'Transportation' : /\b(family|funeral|familia)\b/i.test(t) ? 'Family emergency' : 'Sick';
      st.role = roleFrom(t, P);
      const shift = parseShift(t, P);
      if (shift) {
        out.actions.push({ type: 'calloff', shift, role: st.role, reason: st.reason });
        out.reply = es ? `Gracias por avisar. Quedó registrado que no viene a su turno (${shift}). Ya estoy enviando mensajes a la lista de reemplazos y avisé a ${esS}. Que se mejore.`
          : `Thanks for letting us know — you're logged out for ${shiftText(shift)}. I'm texting the replacement list now and the ${sched} has been notified. Feel better.`;
        return out;
      }
      st.flow = 'calloff'; out.reply = shiftQuestion(false); return out;
    }
    function shiftQuestion(again) {
      const s = P.shifts; const list = s.slice(0, -1).join(', ') + ' or ' + s[s.length - 1];
      if (es) return (again ? '' : 'Lo siento. ') + `¿Qué turno no podrá cubrir: ${s.join(', ')}?`;
      return (again ? 'Got it. ' : 'Sorry to hear that. ') + `Which ${P.shifts[0].startsWith('Day 7a') ? 'shift' : 'shift or visit block'} are you missing — ${list}?`;
    }
    function leadAction(isReferral) {
      st.lead = true;
      const w = inferWho(t);
      const nm = (t.match(/\b(Mr|Mrs|Ms|Miss)\.? [A-Z][a-z]+/) || [null])[0];
      if (w && !isReferral) st.forWhom = w;
      const need = NEED.test(t) && !FAIR.test(t) ? titleFrom(t) : '';
      if (need) st.need = need;
      const timing = timingFrom(t); if (timing) st.timing = timing;
      out.actions.push({ type: 'lead', source: isReferral ? 'Hospital referral' : persona === 'prospect' ? (ctx.channel === 'chat' ? 'Website chat' : 'Phone (Evenline)') : 'Family referral', partner: isReferral ? (ctx.partner || null) : null,
        name: ctx.callerName || (isReferral ? 'Referral' : 'New inquiry'), forWhom: isReferral ? (nm || 'Patient') : (w ? w.value : ''), need: need || (isReferral ? titleFrom(t) : ''), timing,
        hot: isReferral || /\b(discharg\w*|this week|asap|urgent\w*|tomorrow|friday|today)\b/i.test(t) });
    }
    function nextInquiryQuestion() {
      if (!st.forWhom) return es ? '¿Para quién está buscando cuidado?' : 'Who are you looking for care for?';
      if (!st.need) {
        if (es) return `¿Qué tipo de ayuda necesita ${st.forWhom.es} en el día a día?`;
        const verb = ['Parents', 'Self', 'Couple'].includes(st.forWhom.value) ? 'do' : 'does';
        return `What kind of help ${verb} ${st.forWhom.en} need day to day — ${P.needs}?`;
      }
      if (!st.timing && P.id !== 'hospice' && P.id !== 'snf') return es ? '¿Para cuándo lo necesitan: en 30 días, de 1 a 3 meses, o están planeando con tiempo?' : 'How soon are you hoping to start — within 30 days, 1–3 months, or just planning ahead?';
      return slotOffer();
    }
    function slotOffer() {
      st.offered = true; const s = P.tour.slots;
      const list = s.length > 2 ? s.slice(0, -1).map((x) => x.label).join(', ') + ' or ' + s[s.length - 1].label : s.map((x) => x.label).join(' or ');
      return es ? `El mejor siguiente paso es una ${P.tour.noun}. Tengo ${list}. ¿Cuál le funciona?` : `The best next step is a ${P.tour.noun} so you can ${P.tour.see}. I have ${list}. Which works?`;
    }
    /** A prospect describing an acute health problem (a fall today, fever, confusion) gets safety advice before any intake question. */
    function acuteSafety() {
      if (!(CLIN_ACUTE.test(t) || (FALL_WORD.test(t) && RECENT_FALL.test(t)))) return '';
      out.actions.push({ type: 'leadNote', value: 'Health concern mentioned: ' + t.slice(0, 220) }, { type: 'notify', who: P.sales }); out.sentiment = 'concerned';
      return es ? 'Si alguien está lastimado o se siente mal ahora mismo, llame a su médico, o al 911 si es una emergencia. Avisé a nuestro equipo para que le llame.'
        : `If someone is hurt or unwell right now, please call their doctor first, or 911 in an emergency. I've let our ${sales} know so they can call you.`;
    }
    function startInquiry() {
      out.intent = 'admissions'; out.priority = 3; st.flow = 'inquiry';
      leadAction(false);
      const parts = []; const safety = acuteSafety(); if (safety) parts.push(safety);
      if (ACCESS.test(t)) parts.push(es ? 'Damos la bienvenida a todos y nuestro equipo adapta el cuidado a cada persona.' : `Yes — we welcome everyone, and ${P.unit ? 'every ' + P.unitWord + ' and common area is accessible' : 'our team adapts care to each person'}. Our ${sales} can walk you through services and accessibility in detail.`);
      if (RATE_Q.test(t)) parts.push(rateAnswer());
      if (INS_Q.test(t)) parts.push(insuranceAnswer());
      if (P.id === 'hospice' && /\bhow does (it|hospice) work\b|\bwhat is hospice\b|\bexplain\b/i.test(t)) parts.push(es ? 'El hospicio lleva una enfermera, una auxiliar, un trabajador social y un capellán a donde viva su ser querido, con el enfoque en su comodidad.' : 'Hospice brings a nurse, an aide, a social worker and a chaplain to wherever your loved one lives, focused on comfort and on supporting the family. A nurse is on call around the clock.');
      if (!safety && /\b(availability|available|openings?|vacanc\w*|a bed|beds|room for)\b/i.test(t) && P.unit) {
        parts.push(ctx.openBeds > 0 ? (es ? `Hoy tenemos ${ctx.openBeds} lugares disponibles.` : `We have ${ctx.openBeds} ${P.id === 'snf' ? 'beds' : P.unitWord + 's'} open today.`)
          : (es ? 'Ahora estamos llenos, pero puedo ponerle en la lista de espera.' : "We're full right now, but I can add you to the waitlist and the team will call the moment something opens."));
      }
      const wantsTour = /\b(tour|visit|see the|come see|assessment|trial day)\b/i.test(t);
      out.reply = [es ? 'Con gusto le ayudo.' : "I'd be glad to help."].concat(parts).join(' ') + ' ' + (wantsTour && st.forWhom ? slotOffer() : nextInquiryQuestion());
      return out;
    }
    function continueLeadFlow() {
      out.intent = st.flow === 'referral' ? 'referral' : 'admissions'; out.priority = 3;
      const answered = [];
      if (RATE_Q.test(t) && !BILL_Q.test(t)) answered.push(rateAnswer());
      if (INS_Q.test(t)) answered.push(insuranceAnswer());
      if (HOURS_Q.test(t)) { const k = kb('visiting') || kb('office'); if (k) answered.push(k[1]); }
      if (st.flow === 'referral') {
        out.actions.push({ type: 'leadNote', value: t.slice(0, 240) });
        out.reply = (answered.length ? answered.join(' ') + ' ' : '') + (/\b(bed|beds|availability|open)\b/i.test(t) && P.id === 'snf' ? `We have ${ctx.openBeds} beds open today. ` : '') + `Got it — I've added that to the referral so our ${sales} has it when they call you back.`;
        return out;
      }
      if (st.flow === 'booked') {
        const thanks = /^(ok(ay)?|great|perfect|sounds good|(muchas )?gracias|thanks?( you)?( so much| a lot| very much| again)?)[\s!.]*$/i.test(t);
        if (!thanks) out.actions.push({ type: 'leadNote', value: t.slice(0, 240) });
        const when = st.booked === 'soon' ? (es ? 'pronto' : 'soon') : st.booked;
        out.reply = (answered.length ? answered.join(' ') + ' ' : '') + (es ? `Gracias, lo anoté para el equipo. Le esperamos ${when}.`
          : (thanks ? "You're welcome! " : "Thank you — I've added that to your file so the team is ready. ") + `See you ${when}. If anything changes, just text this number.`);
        return out;
      }
      // inquiry: take whatever the message answers, then ask the next open question
      let got = false;
      if (!st.forWhom) { const w = inferWho(t); if (w) { st.forWhom = w; got = true; out.actions.push({ type: 'leadUpdate', field: 'forWhom', value: w.value }); } }
      if (!st.need && NEED.test(t)) { st.need = titleFrom(t); got = true; out.actions.push({ type: 'leadUpdate', field: 'need', value: st.need }); }
      if (!st.timing && TIMING.test(t) && !(st.offered && parseWhen(t).day != null)) { st.timing = timingFrom(t); got = true; out.actions.push({ type: 'leadUpdate', field: 'timing', value: st.timing }); }
      if (st.offered && !st.booked) {
        const m = matchSlot(t, P.tour.slots);
        if (m.kind === 'one') {
          st.booked = m.slot.label; st.flow = 'booked'; out.actions.push({ type: 'tour', when: m.slot.label, slot: m.slot });
          out.reply = es ? `Listo, quedó reservado para ${m.slot.label}. Le enviaré un recordatorio el día anterior.` : `You're booked for ${m.slot.label}. I'll text a reminder the day before. Is there anything you'd like the team to know before then?`;
          return out;
        }
        if (m.kind === 'many') { out.reply = es ? `Tengo ${m.slots.map((s) => s.label).join(' o ')}. ¿Cuál prefiere?` : `I have ${m.slots.map((s) => s.label).join(' or ')} — which would you prefer?`; return out; }
        if (m.kind === 'other') {
          st.flow = 'booked'; st.booked = 'soon';
          out.actions.push({ type: 'leadNote', value: 'Asked for another time: ' + t.slice(0, 120) }, { type: 'leadUpdate', field: 'next', value: 'Confirm ' + P.tour.noun + ' time (' + t.slice(0, 60) + ')' });
          out.reply = es ? 'Con gusto. Nuestro equipo le confirmará ese horario hoy.' : `Happy to work around your schedule. I've asked our ${sales} to confirm a time that fits — they'll text you today.`;
          return out;
        }
      }
      const safety = acuteSafety(); if (safety) answered.unshift(safety);
      else if (!got && !answered.length && !/\b(tour|visit)\b/i.test(t)) out.actions.push({ type: 'leadNote', value: t.slice(0, 240) });
      const ack = got ? (es ? 'Gracias.' : "Thank you, that's helpful.") : answered.length ? '' : (es ? 'Gracias, lo anoté.' : "Thanks — I've noted that for the team.");
      const wantsTour = /\b(tour|visit|see the|come see)\b/i.test(t) && st.forWhom;
      out.reply = [answered.join(' '), ack, wantsTour ? slotOffer() : nextInquiryQuestion()].filter(Boolean).join(' ');
      return out;
    }
  }
  const RECENT_FALL = ub(/\b(this morning|today|tonight|just|right now|a few minutes ago|minutes ago|an hour ago|earlier|esta mañana|hoy|ahora)\b/i);

  window.EVC = { respond, titleFrom, roleText, _internals: { R, isSpanish, parseShift, matchSlot, parseWhen, liveMatch } };
})();
