// Tours (SPEC 3.8): openSlots, pickOffer, slot labels, reply detection, line texts and the reminder time.
// Same rules as concierge.js and SQL public.open_tour_slots.
import { assert, assertEquals } from "jsr:@std/assert@1";
import {
  CANCEL_TOUR,
  firstAndInitial,
  offerFor,
  offerList,
  openSlots,
  optOutBy,
  pickOffer,
  reminderTime,
  RESCHEDULE_TOUR,
  slotLabel,
  slotsFor,
  tourDateLabel,
  type TourHost,
  tourPref,
  tourText,
} from "../_shared/tours.ts";
import { zonedToUtc } from "../_shared/time.ts";

const TZ = "America/Chicago";
const chi = (s: string) => {
  const [d, t] = s.split(" ");
  const [y, m, day] = d.split("-").map(Number);
  const [h, mi] = t.split(":").map(Number);
  return zonedToUtc(y, m, day, h, mi, TZ).getTime();
};
// Sun 2026-12-13 08:00 local; the week runs Sun 13 .. Sat 19.
const NOW = chi("2026-12-13 08:00");
const ana: TourHost = {
  id: "h-ana",
  name: "Ana Reyes",
  tour_minutes: 45,
  buffer_minutes: 15,
  windows: [
    { dow: 2, start_time: "10:00", end_time: "12:00" },
    { dow: 2, start_time: "14:00", end_time: "16:00" },
    { dow: 3, start_time: "11:00", end_time: "12:00" },
  ],
};
const starts = (slots: { at: number }[]) => slots.map((s) => s.at);

Deno.test("openSlots: windows stepped by length + buffer, sorted, labelled", () => {
  const s = openSlots({ tz: TZ, now: NOW, hosts: [ana], horizonDays: 7 });
  assertEquals(starts(s), [
    chi("2026-12-15 10:00"),
    chi("2026-12-15 11:00"),
    chi("2026-12-15 14:00"),
    chi("2026-12-15 15:00"),
    chi("2026-12-16 11:00"),
  ]);
  assertEquals(s[0].label, "Tue 10:00 am");
  assertEquals(s[0].labelEs, "martes 10:00 a. m.");
  assertEquals(
    [s[0].hostId, s[0].hostFirst, s[0].minutes, s[0].end - s[0].at],
    ["h-ana", "Ana", 45, 45 * 60000],
  );
});

Deno.test("pickOffer: the SPEC example (one per day or 3+ hours apart, then earliest)", () => {
  const s = openSlots({ tz: TZ, now: NOW, hosts: [ana], horizonDays: 7 });
  const o = pickOffer(s, 3, TZ);
  assertEquals(
    offerList(o.map((x) => x.label), "en"),
    "Tue 10:00 am, Tue 2:00 pm or Wed 11:00 am",
  );
  assertEquals(
    offerList(o.map((x) => x.labelEs), "es"),
    "martes 10:00 a. m., martes 2:00 p. m. o miércoles 11:00 a. m.",
  );
  // fewer than 3 spread-out slots: fill with the earliest untaken ones
  const tue = s.filter((x) => x.at < chi("2026-12-16 00:00"));
  assertEquals(starts(pickOffer(tue, 3, TZ)), [
    chi("2026-12-15 10:00"),
    chi("2026-12-15 11:00"),
    chi("2026-12-15 14:00"),
  ]);
  assertEquals(pickOffer([], 3, TZ), []);
});

Deno.test("openSlots: lead time, horizon, holidays, time off, extra windows", () => {
  const tue9 = chi("2026-12-15 09:00");
  assertEquals(
    starts(openSlots({ tz: TZ, now: tue9, hosts: [ana], horizonDays: 1 }))
      .slice(0, 1),
    [chi("2026-12-15 11:00")],
    "lead 120 min",
  );
  assertEquals(
    starts(
      openSlots({
        tz: TZ,
        now: tue9,
        hosts: [ana],
        horizonDays: 1,
        leadMinutes: 0,
      }),
    ).slice(0, 1),
    [chi("2026-12-15 10:00")],
  );
  assertEquals(
    openSlots({ tz: TZ, now: NOW, hosts: [ana], horizonDays: 2 }),
    [],
    "horizon is today + n - 1",
  );
  // Fri 2026-12-25 is a holiday by default; a building's own (empty) list brings it back
  const fri: TourHost = {
    id: "h-fri",
    name: "Lee",
    windows: [{ dow: 5, start_time: "10:00", end_time: "11:00" }],
  };
  const xmasWeek = chi("2026-12-21 08:00");
  assertEquals(
    openSlots({ tz: TZ, now: xmasWeek, hosts: [fri], horizonDays: 7 }),
    [],
  );
  assertEquals(
    starts(
      openSlots({
        tz: TZ,
        now: xmasWeek,
        hosts: [fri],
        horizonDays: 7,
        holidays: [],
      }),
    ),
    [chi("2026-12-25 10:00")],
  );
  const off: TourHost = {
    ...ana,
    exceptions: [
      { on_date: "2026-12-16", kind: "time_off" },
      {
        on_date: "2026-12-15",
        kind: "time_off",
        start_time: "10:30",
        end_time: "11:30",
      },
      {
        on_date: "2026-12-17",
        kind: "extra",
        start_time: "13:00",
        end_time: "14:00",
      },
    ],
  };
  assertEquals(
    starts(openSlots({ tz: TZ, now: NOW, hosts: [off], horizonDays: 7 })),
    [chi("2026-12-15 14:00"), chi("2026-12-15 15:00"), chi("2026-12-17 13:00")],
  );
});

Deno.test("openSlots: busy blocks (with buffer), booked tours, tours per slot", () => {
  const busy = [{
    host_id: "h-ana",
    starts_at: new Date(chi("2026-12-15 14:50")).toISOString(),
    ends_at: new Date(chi("2026-12-15 15:00")).toISOString(),
  }];
  const s1 = starts(
    openSlots({ tz: TZ, now: NOW, hosts: [ana], horizonDays: 7, busy }),
  );
  assert(
    !s1.includes(chi("2026-12-15 14:00")) &&
      !s1.includes(chi("2026-12-15 15:00")),
    "busy 14:50-15:00 blocks both (15 min buffer)",
  );
  assert(s1.includes(chi("2026-12-15 10:00")));
  const tours = [{
    host_id: "h-ana",
    at: chi("2026-12-15 10:00"),
    duration_minutes: 45,
    status: "scheduled",
  }];
  assert(
    !starts(
      openSlots({ tz: TZ, now: NOW, hosts: [ana], horizonDays: 7, tours }),
    ).includes(chi("2026-12-15 10:00")),
  );
  const cancelled = [{ ...tours[0], status: "cancelled" }];
  assert(
    starts(
      openSlots({
        tz: TZ,
        now: NOW,
        hosts: [ana],
        horizonDays: 7,
        tours: cancelled,
      }),
    ).includes(chi("2026-12-15 10:00")),
  );
  assert(
    starts(
      openSlots({
        tz: TZ,
        now: NOW,
        hosts: [{ ...ana, tours_per_slot: 2 }],
        horizonDays: 7,
        tours,
      }),
    ).includes(chi("2026-12-15 10:00")),
  );
});

Deno.test("openSlots: hosts merge to one slot per start; fewest tours that day wins, tie by host order", () => {
  const ben: TourHost = { ...ana, id: "h-ben", name: "Ben Okafor" };
  const both = openSlots({
    tz: TZ,
    now: NOW,
    hosts: [ana, ben],
    horizonDays: 7,
  });
  assertEquals(both.length, 5);
  assert(both.every((x) => x.hostId === "h-ana"), "tie: host order");
  const tours = [{
    host_id: "h-ana",
    at: chi("2026-12-15 15:00"),
    duration_minutes: 45,
    status: "requested",
  }];
  const s = openSlots({
    tz: TZ,
    now: NOW,
    hosts: [ana, ben],
    horizonDays: 7,
    tours,
  });
  assertEquals(
    s.find((x) => x.at === chi("2026-12-15 10:00"))?.hostId,
    "h-ben",
    "Ana already has a tour on Tuesday",
  );
  assertEquals(
    s.find((x) => x.at === chi("2026-12-15 15:00"))?.hostId,
    "h-ben",
  );
  assertEquals(
    s.find((x) => x.at === chi("2026-12-16 11:00"))?.hostId,
    "h-ana",
  );
  assertEquals(
    openSlots({
      tz: TZ,
      now: NOW,
      hosts: [{ ...ana, active: false }],
      horizonDays: 7,
    }),
    [],
  );
  assert(
    openSlots({
      tz: TZ,
      now: NOW,
      hosts: [ana, ben],
      horizonDays: 7,
      hostId: "h-ben",
    }).every((x) => x.hostId === "h-ben"),
  );
});

Deno.test("slot labels (3.10): today, tomorrow, weekday, beyond 6 days; EN and ES", () => {
  const mon = chi("2026-12-14 08:00");
  assertEquals(
    slotLabel(chi("2026-12-14 16:00"), "en", mon, TZ),
    "today 4:00 pm",
  );
  assertEquals(
    slotLabel(chi("2026-12-14 16:00"), "es", mon, TZ),
    "hoy 4:00 p. m.",
  );
  assertEquals(
    slotLabel(chi("2026-12-15 10:00"), "en", mon, TZ),
    "tomorrow 10:00 am",
  );
  assertEquals(
    slotLabel(chi("2026-12-15 10:00"), "es", mon, TZ),
    "mañana 10:00 a. m.",
  );
  assertEquals(
    slotLabel(chi("2026-12-20 10:00"), "en", mon, TZ),
    "Sun 10:00 am",
  );
  assertEquals(
    slotLabel(chi("2026-12-22 10:00"), "en", mon, TZ),
    "Tue Dec 22, 10:00 am",
  );
  assertEquals(
    slotLabel(chi("2026-12-22 10:00"), "es", mon, TZ),
    "martes 22 dic, 10:00 a. m.",
  );
  assertEquals(
    slotLabel(chi("2026-12-15 00:00"), "en", mon, TZ),
    "tomorrow 12:00 am",
  );
});

Deno.test("reply detection: cancel / reschedule a tour; a bare CANCEL is not a tour cancel", () => {
  for (
    const t of [
      "CANCEL TOUR",
      "please cancel the tour",
      "cancel my visit tomorrow",
      "I can't make it",
      "we won't be able to attend",
      "CANCELAR VISITA",
      "no podré ir",
    ]
  ) {
    assert(CANCEL_TOUR.test(t), t);
  }
  for (
    const t of [
      "CANCEL",
      "STOP",
      "cancel my subscription",
      "she can't eat",
      "can you cancel her podiatrist appointment",
      "please cancel her appointment",
      "cancel the doctor visit on friday",
      "she can't make her doctor's visit on friday",
      "I can't make it to the doctor tomorrow",
      "cancelar la cita del podólogo",
      "cancelar su cita con el doctor",
    ]
  ) assert(!CANCEL_TOUR.test(t), t);
  for (
    const t of [
      "please cancel my appointment",
      "cancel the appointment",
      "we can't make it on Tuesday",
      "cancelar la cita",
      "quiero cancelar mi cita",
    ]
  ) assert(CANCEL_TOUR.test(t), t);
  for (
    const t of [
      "CHANGE",
      "change.",
      "Can we reschedule?",
      "change the time",
      "another day would be better",
      "move it to Friday",
      "CAMBIAR",
      "cambiar la hora",
      "reprogramar",
    ]
  ) {
    assert(RESCHEDULE_TOUR.test(t), t);
  }
  for (
    const t of [
      "change her sheets",
      "she needs a change of clothes",
      "what time is lunch",
    ]
  ) assert(!RESCHEDULE_TOUR.test(t), t);
});

Deno.test("tour line texts (3.8), EN and ES", () => {
  const list = "Tue 10:00 am, Tue 2:00 pm or Wed 11:00 am";
  assertEquals(
    tourText.offer({
      noun: "tour",
      see: "see the community",
      list,
      lang: "en",
    }),
    `The best next step is a tour so you can see the community. I have ${list}. Which works?`,
  );
  assertEquals(
    tourText.offer({ noun: "visita", see: "", list: "A, B o C", lang: "es" }),
    "El mejor siguiente paso es una visita. Tengo A, B o C. ¿Cuál le funciona?",
  );
  assertEquals(
    tourText.booked({ label: "Tue 10:00 am", host: "Ana", lang: "en" }),
    "You're booked for Tue 10:00 am with Ana. I'll text a reminder the day before. Is there anything you'd like the team to know before then?",
  );
  assertEquals(
    tourText.booked({ label: "martes 10:00 a. m.", host: "Ana", lang: "es" }),
    "Listo, quedó reservado para el martes 10:00 a. m. con Ana. Le enviaré un recordatorio el día anterior.",
  );
  assertEquals(
    tourText.notOpen({ list, lang: "en" }),
    `That time isn't open. I have ${list}. Which works?`,
  );
  assertEquals(
    tourText.nothingOpen({ days: 14, sales: "admissions team", lang: "en" }),
    "I don't see an open time in the next 14 days, so I've asked our admissions team to call you to find one.",
  );
  assertEquals(
    tourText.rescheduleOffer({ list: "A, B o C", lang: "es" }),
    "Con gusto. Tengo A, B o C. ¿Cuál le funciona?",
  );
  assertEquals(
    tourText.rescheduled({ noun: "tour", label: "Wed 11:00 am", lang: "en" }),
    "Done — your tour is moved to Wed 11:00 am. I'll text a reminder the day before.",
  );
  assertEquals(
    tourText.cancelled({
      noun: "tour",
      label: "Tue 10:00 am",
      list,
      lang: "en",
    }),
    `I've cancelled your tour for Tue at 10:00 am. If you'd like a new time, I have ${list}.`,
  );
  assertEquals(
    tourText.confirmation({
      noun: "tour",
      facility: "Riverbend Gardens",
      label: "Tue 10:00 am",
      ics: "https://x.example.com/t.ics",
      lang: "en",
    }),
    "Confirmed: your tour at Riverbend Gardens on Tue 10:00 am. Add it to your calendar: https://x.example.com/t.ics Reply CHANGE for a new time or CANCEL TOUR to cancel.",
  );
  assertEquals(
    tourText.reminder({
      noun: "tour",
      facility: "Riverbend Gardens",
      time: "10:00 a. m.",
      lang: "es",
    }),
    "Recordatorio de Riverbend Gardens: su cita es mañana a las 10:00 a. m. Responda CAMBIAR para otro horario o CANCELAR VISITA para cancelar. Responda STOP para no recibir más mensajes.",
  );
  // Spanish labels take "el" / "del" except today / tomorrow, and never end a sentence in "a. m.."
  assertEquals(
    tourText.booked({ label: "hoy 4:00 p. m.", host: "Ana", lang: "es" }),
    "Listo, quedó reservado para hoy 4:00 p. m. con Ana. Le enviaré un recordatorio el día anterior.",
  );
  assertEquals(
    tourText.rescheduled({
      noun: "visita",
      label: "martes 10:00 a. m.",
      lang: "es",
    }),
    "Listo, su cita quedó para el martes 10:00 a. m. Le enviaré un recordatorio el día anterior.",
  );
  assertEquals(
    tourText.cancelled({
      noun: "visita",
      label: "mañana 10:00 a. m.",
      list: "A, B o C",
      lang: "es",
    }),
    "Cancelé su cita de mañana 10:00 a. m. Si desea otro horario, tengo A, B o C.",
  );
  assertEquals(
    tourText.cancelledOnly({
      noun: "visita",
      label: "martes 10:00 a. m.",
      lang: "es",
    }),
    "Cancelé su cita del martes 10:00 a. m.",
  );
  assertEquals(
    tourText.cancelledOnly({ noun: "tour", label: "Tue 10:00 am", lang: "en" }),
    "I've cancelled your tour for Tue at 10:00 am.",
  );
  assertEquals(
    tourText.confirmation({
      noun: "visita",
      facility: "Riverbend Gardens",
      label: "martes 2:00 p. m.",
      ics: "https://x.example.com/t.ics",
      lang: "es",
    }),
    "Confirmado: su cita en Riverbend Gardens el martes 2:00 p. m. Agréguela a su calendario: https://x.example.com/t.ics Responda CAMBIAR para otro horario o CANCELAR VISITA para cancelar.",
  );
  assertEquals(
    tourText.optedOutNote({
      by: optOutBy("cancel.", true),
      date: "Tue, Dec 15, 2:00 pm",
    }),
    "Opted out by CANCEL with a tour still booked on Tue, Dec 15, 2:00 pm; call to confirm.",
  );
  assertEquals(
    optOutBy("  please stop   texting me!! ", false),
    '"please stop texting me"',
  );
  assertEquals(optOutBy("STOPALL", true), "STOPALL");
  assertEquals(
    tourDateLabel(zonedToUtc(2026, 12, 15, 14, 0, TZ).getTime(), TZ),
    "Tue, Dec 15, 2:00 pm",
  );
});

Deno.test("reminder time: 24 h before; quiet hours move it to the next 09:00 if still 2 h ahead, else none", () => {
  const quiet = (m: number) => {
    const h = new Date(m).toLocaleString("en-US", {
      timeZone: TZ,
      hour: "numeric",
      hourCycle: "h23",
    });
    return Number(h) >= 21 || Number(h) < 8;
  };
  assertEquals(
    reminderTime(chi("2026-12-16 10:00"), TZ, quiet),
    chi("2026-12-15 10:00"),
  );
  assertEquals(
    reminderTime(chi("2026-12-16 07:00"), TZ, quiet),
    chi("2026-12-15 09:00"),
  );
  assertEquals(
    reminderTime(chi("2026-12-16 22:00"), TZ, quiet),
    chi("2026-12-16 09:00"),
  );
  const allMorningQuiet = (m: number) => m < chi("2026-12-16 09:00");
  assertEquals(
    reminderTime(chi("2026-12-16 10:00"), TZ, allMorningQuiet),
    null,
    "09:00 is under 2 h before the tour",
  );
});

Deno.test("staff feed names: first name + last initial only", () => {
  assertEquals(firstAndInitial("Pat Doe"), "Pat D.");
  assertEquals(firstAndInitial("  Mary Ann van dyke "), "Mary D.");
  assertEquals(firstAndInitial("Cher"), "Cher");
  assertEquals(firstAndInitial(""), "Guest");
  assertEquals(firstAndInitial(null), "Guest");
});

Deno.test("tourPref: days, parts of the day, weeks and a stated time, EN and ES", () => {
  assertEquals(tourPref("any morning next week works"), {
    dows: [],
    part: "am",
    week: "next",
    rel: null,
    min: null,
  });
  assertEquals(tourPref("Afternoons are best for me")?.part, "pm");
  assertEquals(tourPref("do you have anything on Saturday?")?.dows, [6]);
  assertEquals(tourPref("weekends")?.dows, [0, 6]);
  const tue = tourPref("next Tuesday at 10")!;
  assertEquals([tue.dows, tue.min], [[2], 600]);
  assertEquals(tourPref("el sábado por la tarde"), {
    dows: [6],
    part: "pm",
    week: null,
    rel: null,
    min: null,
  });
  const mm = tourPref("mañana por la mañana")!;
  assertEquals([mm.part, mm.rel], ["am", "tomorrow"]);
  assertEquals(tourPref("la próxima semana")?.week, "next");
  assertEquals(tourPref("a las 2")?.min, 14 * 60);
  assertEquals(tourPref("10:30 am")?.min, 10 * 60 + 30);
  for (
    const t of [
      "my mother",
      "within 1-3 months",
      "she needs help with meds",
      "ok",
    ]
  ) {
    assertEquals(tourPref(t), null, t);
  }
});

Deno.test("slotsFor / offerFor: the offer fits what the prospect said; Monday starts the next week", () => {
  // Sun 2026-12-13: this week ends tonight, next week is Mon 14 .. Sun 20.
  const lee: TourHost = {
    id: "h-lee",
    name: "Lee Park",
    tour_minutes: 45,
    buffer_minutes: 15,
    windows: [1, 2, 3, 4, 5, 6].flatMap((dow) => [
      { dow, start_time: "09:00", end_time: "12:00" },
      { dow, start_time: "13:00", end_time: "17:00" },
    ]),
  };
  const all = openSlots({ tz: TZ, now: NOW, hosts: [lee], horizonDays: 14 });
  const am = offerFor(all, tourPref("any morning next week")!, NOW, TZ);
  assertEquals(am.length, 3);
  for (const x of am) {
    assert(x.at >= chi("2026-12-14 00:00") && x.at < chi("2026-12-21 00:00"));
    assert(/ am$/.test(x.label), x.label);
  }
  const pm = slotsFor(all, tourPref("afternoons")!, NOW, TZ);
  assert(pm.length > 0 && pm.every((x) => /(1|2|3|4):00 pm$/.test(x.label)));
  const sat = offerFor(all, tourPref("Saturday?")!, NOW, TZ);
  assert(sat.length > 0 && sat.every((x) => x.label.startsWith("Sat")));
  const tue10 = offerFor(all, tourPref("Tuesday at 10")!, NOW, TZ);
  assert(
    tue10.some((x) => x.at === chi("2026-12-15 10:00")),
    "the stated time is offered",
  );
  assertEquals(slotsFor(all, tourPref("Sunday")!, NOW, TZ), []);
  assertEquals(slotsFor(all, null, NOW, TZ), all);
});

Deno.test("prefOffer: the nearest times when nothing fits, EN and ES (no a. m.. at the end)", () => {
  assertEquals(
    tourText.prefOffer({ list: "A, B or C", lang: "en", miss: false }),
    "I have A, B or C. Which works?",
  );
  assertEquals(
    tourText.prefOffer({ list: "A, B or C", lang: "en", miss: true }),
    "I don't have an open time that matches what you said. I have A, B or C. Which works?",
  );
  assertEquals(
    tourText.prefOffer({ list: "lunes 9:00 a. m.", lang: "es", miss: false }),
    "Tengo lunes 9:00 a. m. ¿Cuál le funciona?",
  );
  assertEquals(
    tourText.notOpen({ list: "lunes 2:00 p. m.", lang: "es" }),
    "Ese horario no está disponible. Tengo lunes 2:00 p. m. ¿Cuál le funciona?",
  );
});
