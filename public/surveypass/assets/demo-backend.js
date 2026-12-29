// Survey Pass demo backend (/surveypass/demo/).
// The page sets window.DEMO_BRAND first (brand.js) to brand it.
// Stands in for the Supabase client the real app uses, so the demo runs the
// real app code with sample data that lives only in this browser
// (localStorage). Nothing here talks to a server or touches real records.
(function () {
  "use strict";
  var DB_CFG = window.DEMO_BRAND || {};
  window.SP_APP = Object.assign({ url: "demo", anonKey: "demo", demo: true }, DB_CFG);
  var PREFIX = DB_CFG.storageKey || "surveypass-demo", DOMAIN = DB_CFG.staffDomain || "@demo.surveypass.app";

  var DB_KEY = PREFIX + "-db-v4", AUTH_KEY = PREFIX + "-auth", OUT_KEY = PREFIX + "-signedout";
  var TZ = "America/Chicago";
  var ITEMS = { nursing: 23, activities: 1, dietary: 14, maint: 28, admin: 37 };
  var USERS = {};
  function user(name, full, role, depts) { USERS[name + DOMAIN] = { pw: "demo", id: "demo-" + name, username: name, name: full, role: role, depts: depts }; }
  user("leader", DB_CFG.leaderName || "Executive Director", "admin", []);
  user("nursing", "Nursing Director", "director", ["nursing"]);
  user("dining", "Dining Manager", "director", ["dietary"]);
  user("maintenance", "Maintenance Director", "director", ["maint"]);
  user("activities", "Activities Director", "director", ["activities"]);
  user("former", "Former Employee", "director", ["maint"]);
  user("owner", "Owner (view only)", "viewer", []);

  function ls(k, v) { try { if (v === undefined) return JSON.parse(localStorage.getItem(k)); if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); } catch (e) { return null; } }
  var fmt = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" });
  function today() { return fmt.format(new Date()); }
  function addDays(s, n) { var p = s.split("-").map(Number); return new Date(Date.UTC(p[0], p[1] - 1, p[2] + n)).toISOString().slice(0, 10); }
  // UTC timestamp for a Central-time clock reading on a given date
  function centralISO(day, h, m) {
    var p = day.split("-").map(Number), t = Date.UTC(p[0], p[1] - 1, p[2], h + 6, m);
    var shown = +new Intl.DateTimeFormat("en-US", { timeZone: TZ, hour: "numeric", hourCycle: "h23" }).format(new Date(t));
    return new Date(t - (shown - h) * 3600000).toISOString();
  }
  var seed = 20261125;
  function rnd() { seed = (seed * 16807) % 2147483647; return seed / 2147483647; }

  // Sample times for today are kept in the past, whatever time the demo is opened.
  function past(day, h, m) {
    var iso = centralISO(day, h, m); if (day !== today()) return iso;
    var start = +new Date(centralISO(day, 0, 0)), now = Date.now(), want = +new Date(iso);
    return want < now ? iso : new Date(start + (now - start) * ((want - start) / 86400000)).toISOString();
  }
  function makeSample() {
    var db = { checks: {}, actions: {}, audits: {}, access: {} }, t = today();
    var who = { nursing: "Nursing Director", activities: "Activities Director", dietary: "Dining Manager", maint: "Maintenance Director", admin: "Executive Director" };
    var LATE = { "2-maint": 1, "5-admin": 1, "9-dietary": 1 };
    // Sample findings: checklist item, what was found, immediate fix, permanent fix.
    var POOL = {
      nursing: [[3, "New order not yet matched in the record", "Order matched and confirmed", "Check new orders at shift change"], [7, "Service plan not updated after a change", "Plan updated", "Review plans every Monday"], [9, "Staff assignment sheet incomplete", "Sheet completed", "Charge nurse signs each sheet"], [11, "Monthly summary missing", "Summary completed", "Track due dates on one list"], [15, "Prevention notes missing from handoff", "Notes shared with the shift", "Add notes to the handoff form"]],
      dietary: [[6, "Two containers without date labels", "Items labeled", "Label station by the cooler"], [8, "Dishwasher test strip not logged", "Tested and logged", "Post the log at the machine"], [9, "Menu substitution not written down", "Substitution recorded", "Add a line to the daily menu"], [13, "Storage shelf needs cleaning", "Shelf cleaned", "Add shelf to the weekly list"], [14, "Closing log not signed", "Log completed", "Manager checks the log nightly"]],
      maint: [[4, "Fire extinguisher blocked by a cart", "Cart moved", "Mark the floor area"], [6, "Boxes stacked near a sprinkler", "Boxes moved", "Mark the height limit on the wall"], [7, "Exit sign bulb out", "Bulb replaced", "Check signs every Friday"], [11, "Slow drain in a bathroom", "Drain cleared", "Service the line"], [16, "Handrail in a shower room needs cleaning", "Handrail cleaned", "Add to the daily route"], [20, "Linen shelf low", "Shelf restocked", "Raise the restock level"], [24, "Wet floor sign missing", "Sign placed", "Keep a sign on every cart"]],
      admin: [[1, "Posted notice out of date", "New notice posted", "Review postings monthly"], [10, "Glove delivery late", "Extra stock moved in", "Add a second supplier"], [18, "Staff certificate due to expire", "Renewal requested", "Reminder 60 days ahead"], [19, "Orientation form incomplete", "Form completed", "Check forms on day one"], [20, "Two missing time punches", "Times confirmed", "Review punches daily"], [37, "Admissions file missing a signature", "Signature requested", "Checklist on every file"]]
    };
    var turn = { nursing: 0, dietary: 0, maint: 0, admin: 0 };
    function act(id, dept, day, item, text, o) {
      id = item ? day + "_" + dept + "_" + item : id;
      db.actions[id] = { id: id, dept: dept, day: day, data: Object.assign({ dept: dept, date: day, item: item, itemText: text, status: "Open", urgent: false, createdAt: past(day, 9, 12), createdByName: who[dept], source: item ? "checklist" : "manual" }, o) };
      if (item && db.checks[day + "_" + dept]) db.checks[day + "_" + dept].data.marks[item] = "NC";
    }
    for (var back = 29; back >= 0; back--) {
      var d = addDays(t, -back);
      Object.keys(ITEMS).forEach(function (dept, di) {
        if (back === 0 && (dept === "admin" || dept === "activities")) return;            // not started yet today
        var n = ITEMS[dept], upto = (back === 0 && dept === "maint") ? 17 : n, marks = {}; // in progress today
        for (var i = 1; i <= upto; i++) marks[i] = rnd() < 0.06 ? "NA" : "C";
        // points lost: fewer each week, so the readiness score rises
        var off = back === 0 ? 0 : ({ nursing: 0.8, activities: 0, dietary: 0.8, maint: 2.6, admin: 2.6 })[dept] + Math.min(back, 14) * ({ nursing: 0.09, activities: 0, dietary: 0.07, maint: 0.11, admin: 0.13 })[dept];
        off = Math.round(off); var found = Math.ceil(off / 3), open = off - found;
        for (i = 0; i < open; i++) delete marks[({ nursing: 23, dietary: 12, maint: 28, admin: 36 })[dept] - i];
        var doc = { date: d, dept: dept, marks: marks, reviewer: who[dept], updatedAt: past(d, 13, 0) };
        if (upto === n) {
          var late = LATE[back + "-" + dept];
          doc.submitted = true; doc.submittedAt = late ? past(d, 14, 41 + di * 3) : past(d, 13, 10 + Math.floor(rnd() * 45)); doc.signature = who[dept]; doc.urgentEscalated = "N/A";
        }
        db.checks[d + "_" + dept] = { id: d + "_" + dept, dept: dept, day: d, data: doc };
        for (i = 0; i < found; i++) {
          var f = POOL[dept][turn[dept]++ % POOL[dept].length], nx = addDays(d, 1);
          act("", dept, d, f[0], "", { deficiency: f[1], safety: f[2], corrective: f[3], responsible: who[dept], targetDate: addDays(d, 3), status: "Closed", createdAt: past(d, 9 + i, 20), fixedAt: past(d, 11 + i, 5), fixedBy: who[dept], signedAt: past(d, 15, 10 + i * 6), signedBy: who[dept], closedAt: past(nx, 9, 5 + di * 4 + i), verifiedBy: "Executive Director", actualDate: nx });
        }
      });
    }
    act("", "maint", t, 2, "Fire/smoke doors unobstructed and functioning; not improperly propped open.", { deficiency: "Fire door propped open", safety: "Door closed and checked", corrective: "New door closer", responsible: "Maintenance Director", targetDate: addDays(t, 2), status: "In Progress", urgent: true, fixedAt: past(t, 9, 40), fixedBy: "Maintenance Director" });
    act("", "dietary", addDays(t, -4), 5, "Refrigerator and freezer temperatures documented; excursions addressed.", { deficiency: "Freezer log missing two readings", safety: "Temperature taken and logged", corrective: "Add the log to closing duties", responsible: "Dining Manager", targetDate: addDays(t, -1) });
    act("", "admin", addDays(t, -2), 7, "Resident/family concerns assigned and tracked.", { deficiency: "Family concern not logged", safety: "Family called back", corrective: "Log every call the same day", responsible: "Executive Director", targetDate: addDays(t, 1) });
    act("sample-light", "maint", addDays(t, -1), null, "", { deficiency: "Dining room light out", safety: "Lamp added", corrective: "New fixture", responsible: "Maintenance Director", targetDate: addDays(t, 3), status: "In Progress", fixedAt: past(addDays(t, -1), 14, 5), fixedBy: "Maintenance Director", signedAt: past(addDays(t, -1), 16, 30), signedBy: "Maintenance Director" });
    // Past audits, so each one shows a history
    function audit(id, dept, key, day, by) { var k = id + "_" + key; db.audits[k] = { id: k, dept: dept, day: day > addDays(t, -190) ? day : addDays(t, -190), data: { audit: id, period: key, dept: dept, doneBy: by, result: "No issues", note: "", doneAt: past(day, 10, 15), doneDate: day } }; }
    function week(day) { var x = new Date(day + "T00:00:00Z"), w = (x.getUTCDay() + 6) % 7; x.setUTCDate(x.getUTCDate() - w + 3); var y = x.getUTCFullYear(), j = new Date(Date.UTC(y, 0, 4)); return y + "-W" + ("0" + (1 + Math.round(((x - j) / 864e5 - 3 + ((j.getUTCDay() + 6) % 7)) / 7))).slice(-2); }
    [["wk-clin", "nursing"], ["wk-diet", "dietary"], ["wk-evs", "maint"]].forEach(function (a, i) { for (var w = i === 0 ? 1 : 0; w < 8; w++) { var dd = w ? addDays(t, -7 * w) : t; audit(a[0], a[1], week(dd), dd, who[a[1]]); } });
    for (var m = 0; m < 8; m++) {
      var y0 = +t.slice(0, 4), m0 = +t.slice(5, 7) - 1 - m, first = new Date(Date.UTC(y0, m0, 1)).toISOString().slice(0, 10), key = first.slice(0, 7);
      if (m || +t.slice(8) >= 4) audit("mo-weights", "nursing", key, addDays(first, 3), who.nursing);
      if (m) [["mo-summ", "nursing"], ["mo-maint", "maint"], ["mo-hr", "admin"], ["mo-qapi", "admin"]].forEach(function (a) { audit(a[0], a[1], key, addDays(first, 24), who[a[1]]); });
      if (m) { var q0 = Math.floor((+t.slice(5, 7) - 1) / 3) - m, qy = y0 + Math.floor(q0 / 4), qq = ((q0 % 4) + 4) % 4; audit("q-isp", "nursing", qy + "-Q" + (qq + 1), new Date(Date.UTC(qy, qq * 3 + 2, 20)).toISOString().slice(0, 10), who.nursing); }
    }
    db.audits["mo-maint_" + t.slice(0, 7)] = { id: "mo-maint_" + t.slice(0, 7), dept: "maint", day: t, data: { audit: "mo-maint", period: t.slice(0, 7), dept: "maint", doneBy: "Maintenance Director", result: "No issues", note: "Fire drill, all shifts", doneAt: past(t, 8, 5), doneDate: t } };
    db.audits["shift-med_" + t + "-D"] = { id: "shift-med_" + t + "-D", dept: "nursing", day: t, data: { audit: "shift-med", period: t + "-D", dept: "nursing", doneBy: "Charge Nurse", result: "No issues", note: "", doneAt: past(t, 8, 40), doneDate: t } };
    db.access["demo-former"] = { active: false, at: past(addDays(t, -3), 16, 10), by: "Executive Director" };
    return db;
  }

  var db = ls(DB_KEY);
  if (!db || db.seededFor !== today()) { db = makeSample(); db.seededFor = today(); ls(DB_KEY, db); }
  function persist() { ls(DB_KEY, db); }

  var session = ls(AUTH_KEY);
  if (!session && !ls(OUT_KEY)) { session = { access_token: "demo", user: { id: "demo-leader" } }; ls(AUTH_KEY, session); logAccess("demo-leader", "open", "admin"); }
  function me() { if (!session) return null; for (var k in USERS) if (USERS[k].id === session.user.id) return isOn(USERS[k].id) ? USERS[k] : null; return null; }
  function isOn(id) { var a = (db.access || {})[id]; return !a || a.active; }
  function clone(o) { return o == null ? o : JSON.parse(JSON.stringify(o)); }
  function merge(t, p) { t = (t && typeof t === "object") ? t : {}; Object.keys(p).forEach(function (k) { var v = p[k]; if (v === null) delete t[k]; else if (v && typeof v === "object" && !Array.isArray(v) && t[k] && typeof t[k] === "object") t[k] = merge(t[k], v); else t[k] = clone(v); }); return t; }
  function err(code, message) { return { data: null, error: { code: code, message: message } }; }

  function saveDoc(a) {
    var u = me(); if (!u) return err("28000", "Not signed in");
    var table = a.p_table, id = a.p_id, patch = clone(a.p_patch), cur = db[table] && db[table][id];
    if (!db[table]) return err("22023", "Unknown table");
    var dept = cur ? cur.dept : patch.dept;
    if (u.role === "viewer") return err("42501", "View-only account");
    if (u.role === "director" && u.depts.indexOf(dept) < 0) return err("42501", "Your account cannot change this department");
    ["updatedAt", "updatedBy", "submittedAt", "submittedBy", "createdAt", "createdBy", "doneAt", "closedAt", "reopenedAt", "reopenedBy", "previousSubmittedAt", "previousSubmittedBy", "previousSignature"].forEach(function (k) { delete patch[k]; });
    var stamp = new Date().toISOString(); ["fixedAt", "signedAt", "returnedAt"].forEach(function (k) { if (patch[k]) patch[k] = stamp; }); patch.updatedAt = stamp; patch.updatedBy = u.id;
    if (table === "checks") {
      if (cur && cur.data.submitted && !("submitted" in patch)) return err("55000", "This checklist is already submitted. Reopen it to make changes.");
      if (patch.submitted === false) {
        if (!cur || !cur.data.submitted) return err("55000", "This checklist is not submitted");
        if (u.role !== "admin") return err("42501", "Only leadership can reopen a submitted checklist");
        var reason = String(patch.reopenReason || "").trim();
        if (reason.length < 3) return err("22023", "Give a reason for reopening this checklist");
        patch.reopenReason = reason.slice(0, 500); patch.reopenedAt = stamp; patch.reopenedBy = u.id;
        patch.previousSubmittedAt = cur.data.submittedAt; patch.previousSubmittedBy = cur.data.submittedBy; patch.previousSignature = cur.data.signature;
      }
      if (patch.submitted === true) { patch.submittedAt = stamp; patch.submittedBy = u.id; }
    } else if (table === "actions") {
      if (!cur) { patch.createdAt = stamp; patch.createdBy = u.id; }
      if (patch.status === "Closed" && u.role !== "admin") return err("42501", "Leadership verifies a fix before it closes");
      if (patch.status === "Closed" && !((cur && cur.data.signedAt) || patch.signedAt)) return err("55000", "The owner signs off before a finding closes");
      if (patch.status === "Closed" && (!cur || cur.data.status !== "Closed")) patch.closedAt = stamp;
    } else if (table === "audits") {
      if (cur) return err("55000", "This audit is already logged");
      patch.doneAt = stamp; patch.doneDate = today();
    }
    var data = merge(cur ? clone(cur.data) : {}, patch);
    db[table][id] = { id: id, dept: dept, day: data.date || data.doneDate, data: data };
    logChange(u.id, table, id, patch);
    persist();
    return { data: data, error: null };
  }

  // Activity records, readable by leadership only (the real database keeps the same two logs).
  function rid(p) { return p + Date.now() + "_" + Math.random().toString(36).slice(2, 6); }
  function logChange(uid, table, id, patch) { db.change_log = db.change_log || {}; var k = rid("c"); db.change_log[k] = { id: k, at: new Date().toISOString(), user_id: uid, table_name: table, doc_id: id, patch: clone(patch) }; }
  function logAccess(uid, event, detail) { db.access_log = db.access_log || {}; var k = rid("a"); db.access_log[k] = { id: k, at: new Date().toISOString(), user_id: uid, event: event, detail: detail || null }; persist(); }

  function query(table) {
    var filters = [], lim = 1000, ord = null;
    var q = {
      select: function () { return q; },
      gte: function (c, v) { filters.push(function (r) { return String(r[c] || "") >= v; }); return q; },
      lte: function (c, v) { filters.push(function (r) { return String(r[c] || "") <= v; }); return q; },
      order: function (c, o) { ord = [c, o && o.ascending === false ? -1 : 1]; return q; },
      limit: function (n) { lim = n; return q; },
      then: function (res, rej) {
        var out;
        if (!me()) out = err("28000", "This login is shut off");
        else if ((table === "change_log" || table === "access_log") && me().role !== "admin") out = { data: [], error: null };
        else if (table === "staff") out = { data: Object.keys(USERS).map(function (k) { return { user_id: USERS[k].id, full_name: USERS[k].name }; }), error: null };
        else {
          var rows = Object.keys(db[table] || {}).map(function (k) { return db[table][k]; }).filter(function (r) { return filters.every(function (f) { return f(r); }); });
          if (ord) rows.sort(function (a, b) { return String(a[ord[0]]).localeCompare(String(b[ord[0]])) * ord[1]; });
          out = { data: clone(rows.slice(0, lim)), error: null };
        }
        return Promise.resolve(out).then(res, rej);
      }
    };
    return q;
  }

  var listeners = [];
  function emit(ev) { listeners.forEach(function (fn) { try { fn(ev, session); } catch (e) {} }); }
  window.supabase = {
    createClient: function () {
      return {
        auth: {
          getSession: function () { return Promise.resolve({ data: { session: session } }); },
          onAuthStateChange: function (fn) { listeners.push(fn); return { data: { subscription: { unsubscribe: function () {} } } }; },
          signInWithPassword: function (c) {
            var u = USERS[c.email];
            if (u && u.pw === c.password && !isOn(u.id)) return Promise.resolve({ data: {}, error: { message: "This login has been shut off. Ask leadership.", status: 403, code: "off" } });
            if (!u || u.pw !== c.password) return Promise.resolve({ data: {}, error: { message: "Invalid login credentials", status: 400 } });
            session = { access_token: "demo", user: { id: u.id } }; ls(AUTH_KEY, session); ls(OUT_KEY, null); logAccess(u.id, "open", u.role); emit("SIGNED_IN");
            return Promise.resolve({ data: { session: session }, error: null });
          },
          updateUser: function () { return Promise.resolve({ data: {}, error: null }); },
          refreshSession: function () { return Promise.resolve(session ? { data: { session: session }, error: null } : { error: { message: "no session" } }); },
          signOut: function () { if (session) logAccess(session.user.id, "sign_out"); session = null; ls(AUTH_KEY, null); ls(OUT_KEY, true); emit("SIGNED_OUT"); return Promise.resolve({ error: null }); }
        },
        rpc: function (name, args) {
          var u = me();
          if (name === "my_profile") return Promise.resolve({ data: u ? { id: u.id, username: u.username, name: u.name, role: u.role, depts: u.depts, mustChangePassword: false, canReopen: u.role === "admin" } : null, error: null });
          if (name === "password_changed") return Promise.resolve({ data: null, error: null });
          if (name === "team_status") {
            if (!u || (u.role !== "admin" && u.role !== "viewer")) return Promise.resolve({ data: [], error: null });
            var now = Date.now();
            return Promise.resolve({ data: Object.keys(USERS).map(function (k, i) { var x = USERS[k];
              return { user_id: x.id, full_name: x.name, username: x.username, role: x.role, depts: x.depts, active: isOn(x.id), off_at: (db.access[x.id] || {}).at, off_by: (db.access[x.id] || {}).by,
                       set_password: true, last_sign_in: new Date(now - (i + 1) * 47 * 60000).toISOString() }; }), error: null });
          }
          if (name === "set_access") {
            if (!u || u.role !== "admin") return Promise.resolve(err("42501", "Only leadership can change logins"));
            if (args.p_user === u.id) return Promise.resolve(err("55000", "You cannot shut off your own login"));
            db.access[args.p_user] = { active: !!args.p_active, at: new Date().toISOString(), by: u.name }; persist();
            return Promise.resolve({ data: true, error: null });
          }
          if (name === "save_doc") return Promise.resolve(saveDoc(args));
          return Promise.resolve(err("22023", "Unknown function"));
        },
        from: query,
        channel: function () { var c = { on: function () { return c; }, subscribe: function () { return c; } }; return c; }
      };
    }
  };
  window.SP_DEMO_RESET = function () { ls(DB_KEY, null); ls(AUTH_KEY, null); ls(OUT_KEY, null); location.replace(window.SP_APP.homePath || "/surveypass/demo/"); };
})();
