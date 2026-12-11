// Public replies to Google reviews (SPEC 6.4.9): HIPAA-safe drafts, and the checks every reply passes before an
// owner, admin or director can approve it. Same rules as concierge.js EVC.reviewReplyDraft / EVC.replySafety.
// A reply never confirms that anyone is or was a resident, a patient or a family member, and never names anyone.
import { isEs } from "./records.ts";

/** Draft in the review's language: a careful invitation to talk for 1-3 stars, a short thank-you for 4-5. */
export function draftReply(
  review: { rating: number; lang?: string | null },
  f: { name: string; phone?: string | null },
  admin = "administrator",
): string {
  const es = isEs(review.lang);
  const name = f.name;
  const phone = f.phone ?? "";
  if (Number(review.rating) <= 3) {
    return es
      ? `Gracias por compartir esto. Tomamos en serio cada inquietud y nos gustaría hablar con usted directamente. Por favor llame a nuestra dirección al ${phone}. — ${name}`
      : `Thank you for sharing this. We take every concern seriously and would like to talk with you directly. Please call our ${admin} at ${phone}. — ${name}`;
  }
  return es
    ? `Gracias por tomarse el tiempo de escribir esto. Compartiremos sus amables palabras con nuestro equipo. — ${name}`
    : `Thank you for taking the time to write this. We'll share your kind words with our team. — ${name}`;
}

const REL =
  /\b(your|tu|su) (mother|mom|mum|father|dad|husband|wife|spouse|parent|parents|grandmother|grandma|grandfather|grandpa|loved one|family member|aunt|uncle|sister|brother|madre|mam[aá]|padre|pap[aá]|esposo|esposa|abuela|abuelo|ser querido|familiar|t[ií]a|t[ií]o|hermana|hermano)(?![\wÀ-ɏ])/i;
const CARE =
  /\b(admitted|discharged|discharge|moved in|moved out|passed away|died|death|diagnos\w*|medications?|meds|wound\w*|care plan|treatment|internad[oa]|dad[oa] de alta|alta m[eé]dica|falleci\w*|muri[oó]|diagn[oó]stic\w*|medicamentos?|medicinas?|se cay[oó]|ca[ií]da|herida|plan de cuidado|tratamiento|dialysis|insulin|cancer|chemo\w*|radiation|pacemaker|blood (sugar|thinners?)|amputat\w*|parkinson\w*|copd|heart (failure|attack|condition)|di[aá]lisis|insulina|derrame cerebral|(su|sus|un|el) derrames?(?! de (agua|aceite|l[ií]quido|caf[eé]|jugo|leche|comida|pintura))|cáncer|quimio\w*|marcapasos|az[uú]car en la sangre|(?<!(sin|bajos? en|bajas? en|poca|poco|reducid[oa]s? en|libres? de|menos) )az[uú]car(?! (morena|glass|refinada|de ca[nñ]a))|amputa\w*|(started|put|moved|transferred|placed|switched|admitted) (him|her|them) (on|to|in|into|onto) (hospice|palliative|comfort care|memory care|skilled nursing|rehab)|(she|he|they|mom|dad|mother|father|the resident|the patient|(her|his|their|your) \w+)( \w+){0,2} (fell|has fallen|had fallen|keeps falling|kept falling)(?! (short|behind|asleep|through|apart|in love))|((?<!(in|this|next|last|during|by|until|since|early|late|through|for) )the|had|has had|took|taking|takes|another|a recent|recent|her|his|their|your|a) (bad |hard |serious |small |minor )?falls?(?! (of|festival|fair|colou?rs?|leaves|foliage|season|harvest|semester|term|menu|open house|concert|picnic|carnival|party|social|dance|bazaar|celebration|events?|fun|decor|crafts?|activities|program|lineup|schedule|sale|clean-?up|afternoon|morning|evening|day|weekend|tradition|favorite|treat|feast|theme|wreath|walk|outing|drive|trip|prevention))|falls? risk)(?![\wÀ-ɏ])/i;
/** Words that are a care detail about someone, unless they name a service ("dementia care", "diabetic-friendly",
 * "blood pressure checks", "proceso de ingreso") or a sentence about people in general with no one in it. */
const CARE_SOFT =
  /\b(dementia|alzheimer\w*|demencia|alzh?[eé]imer|diabet\w*|diab[eé]t\w*|blood pressure|presi[oó]n arterial|stroke|surgery|cirug[ií]a|admission|ingres[oó])(?![\wÀ-ɏ])/gi;
const SOFT_OWNER = /(?:^|[^\wÀ-ɏ])(her|his|their|your|su|sus|tu|she|he|ella|él)\s+(\S+\s+){0,2}$/i;
const SERVICE_NEXT =
  /^(['’]s)?[\s-]+(care|support|association|education|educational|friendly|options?|menus?|meals?|diets?|programs?|programming|class(es)?|screenings?|checks?|clinics?|process|director|team|office|coordinator|counselors?|units?|neighborhoods?|services?|specialists?|training|awareness|walk|research|resources|community|communities|wing|suites?|cottages?|households?|living)(?![\wÀ-ɏ])/i;
const SERVICE_PREV =
  /(proceso de|personas con|para personas con|cuidados? de( la)?|educaci[oó]n sobre( la)?|apoyo (para|de)( la)?|unidad de|programa de|especialistas en|expertos en|(chequeos?|controles?|toma|medici[oó]n|revisiones?) de( la)?|speciali[sz]\w* in|specialists in|experts? in|expertise in|certified in|trained in|education (on|about))\s+$/i;
const GENERIC =
  /(?<![\wÀ-ɏ])(people|patients|residents|adults|seniors|older adults|families|anyone|those|guests|neighbors|individuals|personas|pacientes|residentes|adultos|mayores|familias|quienes)(?![\wÀ-ɏ])/i;
const PERSONAL =
  /(?<![\wÀ-ɏ])(she|he|her|his|him|they|them|their|you|your|ella|él|su|sus|tu|usted|mr|mrs|ms)(?![\wÀ-ɏ])/i;
const ROOM =
  /\b(room|rm\.?|apt\.?|apartment|unit|suite|bed|habitaci[oó]n|cuarto|cama)\s*#?\s*\d+[a-z]?\b|\bresident (in|from|of) #?\d+[a-z]?\b/i;
const DATE =
  /\b\d{1,2}\/\d{1,2}(\/\d{2,4})?\b|\b(jan(uary)?|feb(ruary)?|mar(ch)?|apr(il)?|may|june?|july?|aug(ust)?|sept?(ember)?|oct(ober)?|nov(ember)?|dec(ember)?)\.? \d{1,2}(st|nd|rd|th)?\b|\b\d{1,2} de (enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre)\b/i;
/** "since April", "in the spring": a time someone came, said of her or him (THIRD_PERSON in the same sentence). */
const DATE_SEASON =
  /(?<![\wÀ-ɏ])(since|in|starting in|started in|joined us in|arrived in|came to us in|moved here in|desde|en) (the |el |la )?(january|february|march|april|may|june|july|august|september|october|november|december|spring|summer|fall|autumn|winter|enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre|primavera|verano|oto[nñ]o|invierno)(?![\wÀ-ɏ])/i;
const THIRD_PERSON = /(?<![\wÀ-ɏ])(she|he|her|him|his|ella|él)(?![\wÀ-ɏ])/i;
/** Clinical words a public reply must never confirm (a bedsore, an infection, "we are treating it"). */
const CLIN =
  /\b(bed ?sores?|pressure (sores?|ulcers?|injur(y|ies))|ulcers?|infections?|uti|pneumonia|sepsis|injur(y|ies|ed)|bruis\w*|fractur\w*|broken (hip|arm|leg|wrist|bone)|treating (it|her|him|them|the \w+)|treated (it|her|him|them)\b|treated for|catheter|feeding tube|oxygen|weight loss|dehydrat\w*|emergency room|escaras?|llagas?|[uú]lceras?|infecci[oó]n|lesi[oó]n|moret[oó]n(es)?|fractura|tratando|tratamos|ox[ií]geno|sonda|deshidrat\w*|skin (breakdown|tears?|issues?|problems?|conditions?|integrity)|decubitus|pressure wounds?|rash(es)?|hospitali[sz]\w*|hospital stay|(her|his) (\w+ )?(wound|skin|weight|blood pressure|blood sugar|sugars?|labs?|vitals|swallowing|appetite|hospice|palliative|hip|knee|kidneys?|flu|eye doctor|a1c|seizures?|shots?|vaccines?|surgery|stroke|dementia|alzheimer\w*|diabetes|insulin|dialysis|pain|fall|falls)|piel (lastimada|rota|da[nñ]ada)|hospitaliz\w*|seizures?|kidney failure|renal failure|convulsi[oó]n(es)?|(she|he|they)( \w+){0,2} wander\w*|wander(s|ed|ing) (off|away|at night|the halls|into))(?![\wÀ-ɏ])/i;
/** Condolences confirm a death. */
const LOSS =
  /\b(condolences?|sympath(y|ies)|sorry for (your|the|their) loss|your loss|(his|her|their) (passing|loss)|rest in peace|in loving memory|p[eé]same|condolencias|(su|tu) p[eé]rdida|(en|que) paz descanse|descanse en paz|thoughts (and prayers )?(are|remain) with (you|your family|the family|all of you)|thoughts and prayers|keeping (you|your family) in our (thoughts|prayers)|(during|in|through) (this|such a|so) (very )?(difficult|hard|sad|painful|trying|tender) (time|season)|(we|i|everyone)( all| truly| really| will)? (miss|missed) (her|him|them)|miss (her|him|them) (dearly|so much|terribly|already)|the time we had with (her|him|them)|grateful for the time we had|(by|at) (her|his|their) side|with (her|him|them) at the end|at the end of (her|his|their) life|(her|his|their) (final|last) (days?|hours?|moments?|weeks?|months?)|honou?red to (have )?(care for|cared for|serve|served|be with|been with|know|known) (her|him|them)|(she|he|they) (has |have |had )?passed( away| on)?|la (extra[nñ]amos|extra[nñ]aremos)|lo (extra[nñ]amos|extra[nñ]aremos)|(nuestros )?pensamientos (est[aá]n )?con (usted|ustedes|su familia)|(en|durante) este momento (tan )?(dif[ií]cil|doloroso|triste)|(sus|los) [uú]ltimos d[ií]as|al final de su vida)(?![\wÀ-ɏ])/i;
/** Someone cared for here: "the nurse caring for her", "her stay", "your care", "su enfermera". */
const CARED =
  /\b((caring|cared|cares?) for (her|him|them|your \w+)|(her|his) (care|stay|nurses?|aides?|caregivers?|doctor|physician|therapist|care team|condition|health|recovery|roommate)|your (stay|care|treatment|recovery|condition|nurse|aide|caregiver|doctor|therapist|care team|roommate)|(spoke|spoken|talked|met|meeting|followed up|following up) (with|to) (the|her|his|your|their) (charge nurse|nurse|aide|caregiver|doctor|physician|therapist|care team|social worker)|(cuidando|cuid[oó]|atendiendo|atendi[oó]) a (su|tu)|(su|tu) (estancia|estad[ií]a|enfermer[ao]|cuidador[ae]?|m[eé]dic[oa]|doctor[ae]?|terapeuta|recuperaci[oó]n|condici[oó]n|compa[nñ]er[oa] de cuarto)|(hablamos|hemos hablado|habl[eé]) con (la|el|su) (enfermer[ao]|cuidador[ae]?|m[eé]dic[oa]|doctor[ae]?|terapeuta)|(her|his) (\w+ )?(floor|unit|wing|hall|hallway|room|apartment|suite|neighborhood|meals?|food|diet|tray|call (light|button|bell)|therapy|therapies|schedule|medications?|meds|appointments?|admission|discharge|move[- ]in|laundry|baths?|bathing|showers?|activities|belongings|wheelchair|walker|bed|hospital stay|stay)|(cares?|looks? after|looked after|looking after|treats|attends to|works with|worked with|checks on|checked on) (her|him|them)\b|(she|he|they)('s| is| was| were| has been| have been)( \w+)? (settling in|settled in|living here|living with us|staying here|staying with us|here with us|with us|a resident|a patient|our resident|in (our )?(memory care|assisted living|skilled nursing|rehab|hospice|the health center|long[- ]term care|our care|good hands))|settl(e|es|ed|ing) in (well|nicely|here|with us)|(she|he) (was|is) (such )?a (joy|pleasure|delight|blessing|treasure|light|favorite)|(a joy|a pleasure|a delight|a blessing|an honou?r|a privilege) to (have|care for|serve|know) (her|him|them)|(have|had|having) (her|him|them) (here|with us|in our (care|community|home))|(que|quien|quienes) (la|lo|le|los|las) (atiende|atienden|atendi[oó]|atendieron|cuida|cuidan|cuid[oó]|cuidaron|trata|trat[oó])|(su|sus) (piso|unidad|ala|comidas?|terapias?|habitaci[oó]n|cuarto|medicamentos|citas? m[eé]dicas?|horario de terapia|ba[nñ]o|cama|silla de ruedas|andadera)|(se )?(est[aá]|sigue) (adaptando|acostumbrando|instalando)|(ella|[eé]l) (est[aá]|estaba|vive|viv[ií]a|sigue) (aqu[ií]|con nosotros|en (nuestra )?(unidad de memoria|vida asistida|residencia))|fue un (placer|gusto|honor|privilegio) (tenerla|tenerlo|cuidarla|cuidarlo|atenderla|atenderlo|conocerla|conocerlo))(?![\wÀ-ɏ])/i;
/** First names that are also words ("Hope", "Grace", "Will", "Rosa", "Luz"): only a capitalized one inside a sentence counts. */
const NAME_WORDS = new Set(
  ("hope grace joy faith charity june may april august rose will bill art mark pat sue dawn ray rob frank grant glen dale gene earl guy chase sandy rusty sunny holly ivy lily daisy violet olive ginger angel christian sky river summer autumn iris ruby pearl jewel honor constance prudence patience mercy dean don drew jack jean max miles nick norm penny rich rocky ted wade wes woody buck bud carol crystal amber candy cherry destiny ebony hazel heather misty robin star sterling " +
    "luz paz sol rosa pilar dolores mercedes consuelo amparo esperanza socorro gloria soledad victoria cruz angeles ángeles concepción asunción trinidad rocío rocio blanca alba aurora estrella flor lucero milagros nieves reyes ramos santos salvador ángel caridad fe remedios")
    .split(" "),
);
const NAME_VERB =
  /^\s+(is|was|has|had|feels|felt|seems|seemed|looks|looked|loves|loved|enjoys|enjoyed|says|said|told|está|estaba|estuvo|se siente|ha|había|tiene|dijo)(?![\wÀ-ɏ])/i;
const PHONE = /(?:\+?1[\s.-]?)?\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}\b/g;
/** International numbers ("+44 20 555 0150"); compared by digits, so the building's own +1 number passes. */
const INTL = /\+\d{1,3}[\s.-]?\(?\d{1,4}\)?(?:[\s.-]?\d{2,4}){2,4}\b/g;
const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const digits = (s: string | null | undefined) =>
  String(s ?? "").replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
const escRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/**
 * A capitalized first name that is also a word: inside a sentence, or first in one when a verb follows ("Grace is
 * doing well"); never "Grace and dignity guide us" or a signature.
 */
function nameInSentence(t: string, c: string): RegExpExecArray | null {
  const g = new RegExp(
    "(?<![A-Za-zÀ-ÿ])" + escRe(c.charAt(0).toUpperCase() + c.slice(1)) +
      "(?![A-Za-zÀ-ÿ])",
    "g",
  );
  let m: RegExpExecArray | null;
  while ((m = g.exec(t))) {
    const before = t.slice(0, m.index).replace(/\s+$/, "");
    if (
      (before && !/[.!?¡¿:;"“«(—–-]$/.test(before)) ||
      NAME_VERB.test(t.slice(m.index + m[0].length))
    ) return m;
  }
  return null;
}

/** The sentence around position i (for "people in general" and "since April, said of her"). */
function sentenceAt(t: string, i: number): string {
  const a = Math.max(
    t.lastIndexOf(".", i - 1),
    t.lastIndexOf("!", i - 1),
    t.lastIndexOf("?", i - 1),
    t.lastIndexOf("\n", i - 1),
  ) + 1;
  const rest = t.slice(i).search(/[.!?\n]/);
  return t.slice(a, rest < 0 ? t.length : i + rest);
}

/**
 * A care detail: a word that always is one ("medication", "se cayó", "her fall"), a clinical word, or a condition or
 * admission word said about someone. "Our dementia care", "diabetic-friendly options", "blood pressure checks for the
 * community", "nuestro proceso de ingreso" and "we help people home after surgery" name a service, not a person.
 */
function careDetail(t: string): string | null {
  const hard = t.match(CARE) ?? t.match(CLIN);
  if (hard) return hard[0];
  for (const m of t.matchAll(CARE_SOFT)) {
    const i = m.index ?? 0;
    const before = t.slice(Math.max(0, i - 40), i);
    if (SOFT_OWNER.test(before)) return m[0];
    const s = sentenceAt(t, i);
    const service = SERVICE_NEXT.test(t.slice(i + m[0].length)) ||
      SERVICE_PREV.test(before);
    if (service && !THIRD_PERSON.test(s)) continue;
    if (GENERIC.test(s) && !PERSONAL.test(s)) continue;
    return m[0];
  }
  return null;
}

/** "Since April", "in the spring" in a sentence about her or him: when someone came. */
function seasonOfSomeone(t: string): string | null {
  const g = new RegExp(DATE_SEASON.source, "gi");
  let m: RegExpExecArray | null;
  while ((m = g.exec(t))) {
    if (THIRD_PERSON.test(sentenceAt(t, m.index))) return m[0];
  }
  return null;
}

export interface ReplyCheck {
  ok: boolean;
  /** Readable sentences, e.g. `Mentions a care detail ("medication").` */
  problems: string[];
}

/**
 * Problems that block approval: a resident or contact name of the building (full name, a last name of 4+ letters,
 * or a first name; a first name that is also a word, such as "Grace" or "Rosa", only when written as a name; the
 * building's own name and email address are not counted), a relationship ("your mother"), a care detail ("bedsore",
 * "treating it"), condolences, someone cared for here ("the nurse caring for her", "your stay"), a room or unit
 * number, a date, a phone number or email address that is not the building's.
 */
export function checkReplySafe(
  text: string,
  o: {
    names?: string[];
    phone?: string | null;
    email?: string | null;
    facility?: string | null;
  } = {},
): ReplyCheck {
  const t = String(text ?? "");
  const problems: string[] = [];
  const seen = new Set<string>();
  // Names are looked for outside the building's own email address and name ("Dana Example" vs info@example.com).
  let forNames = t;
  for (const own of [o.email, o.facility]) {
    if (own && String(own).trim()) {
      forNames = forNames.replace(
        new RegExp(escRe(String(own).trim()), "gi"),
        " ",
      );
    }
  }
  for (const raw of o.names ?? []) {
    const full = String(raw ?? "").trim();
    if (!full) continue;
    const parts = full.split(/\s+/);
    const last = parts[parts.length - 1];
    const first = parts[0];
    const cands = [full].concat(
      parts.length > 1 && last.replace(/[^A-Za-zÀ-ÿ'-]/g, "").length >= 4
        ? [last]
        : [],
    ).concat(
      parts.length > 1 && first.replace(/[^A-Za-zÀ-ÿ'-]/g, "").length >= 2
        ? [first]
        : [],
    );
    for (const c of cands) {
      const wordy = c === first && parts.length > 1 &&
        (c.length <= 3 || NAME_WORDS.has(c.toLowerCase()));
      const m = wordy ? nameInSentence(forNames, c) : forNames.match(
        new RegExp("(?<![A-Za-zÀ-ÿ])" + escRe(c) + "(?![A-Za-zÀ-ÿ])", "i"),
      );
      if (m && !seen.has(full.toLowerCase())) {
        seen.add(full.toLowerCase());
        problems.push(`Mentions a name ("${m[0]}").`);
      }
    }
  }
  let m: RegExpMatchArray | null;
  if ((m = t.match(REL))) problems.push(`Confirms a relationship ("${m[0]}").`);
  const care = careDetail(t);
  if (care) problems.push(`Mentions a care detail ("${care}").`);
  if ((m = t.match(LOSS))) {
    problems.push(`Implies a death or a loss ("${m[0]}").`);
  }
  if ((m = t.match(CARED))) {
    problems.push(`Confirms someone was cared for here ("${m[0]}").`);
  }
  if ((m = t.match(ROOM))) {
    problems.push(`Mentions a room or unit number ("${m[0]}").`);
  }
  const when = t.match(DATE)?.[0] ?? seasonOfSomeone(t);
  if (when) problems.push(`Mentions a date ("${when}").`);
  const own = digits(o.phone);
  for (const p of [...(t.match(PHONE) ?? []), ...(t.match(INTL) ?? [])]) {
    if (digits(p) !== own) {
      problems.push(
        `Includes a phone number that isn't the building's ("${p.trim()}").`,
      );
      break;
    }
  }
  const ownMail = String(o.email ?? "").toLowerCase();
  for (const e of t.match(EMAIL) ?? []) {
    if (e.toLowerCase() !== ownMail) {
      problems.push(
        `Includes an email address that isn't the building's ("${e}").`,
      );
      break;
    }
  }
  return { ok: problems.length === 0, problems };
}

/** Google's limit for a reply is 4096 bytes (UTF-8). */
export const MAX_REPLY_BYTES = 4096;
export const replyBytes = (s: string) => new TextEncoder().encode(s).length;
