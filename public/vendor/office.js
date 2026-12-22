/* Moses Agentic: the Agentic Finance office (Max, December 22, 2026).
   A real place you move through by scrolling: elevator doors, a busy finance floor, Marius walking out to greet you,
   then a seat across his desk with Central Park behind him.
   How it works: the room was ray traced from a fixed line of camera positions (/finance/office/f/NN.webp). The browser
   holds the real shape of the room (room.dat) and lays the two nearest pictures onto it from where you are standing, so
   the view moves smoothly and with true depth. Marius and the staff are video cut-outs standing inside that room.
   Marius is an AI assistant and the page says so. His questions end in one request to the lead system. */
(function () {
  "use strict";
  var ROOT = document.getElementById("office"); if (!ROOT) return;
  var BASE = "/finance/office/", ENDPOINT = "https://hooks.zapier.com/hooks/catch/27563206/tHNY93KrYmljtGhD/";
  var $ = function (s) { return ROOT.querySelector(s); }, $$ = function (s) { return [].slice.call(ROOT.querySelectorAll(s)); };
  var stage = $(".of-stage"), canvas = $(".of-canvas"), panel = $("#ofPanel"), cap = $("#ofCap"), soundB = $("#ofSound");
  var calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  var small = Math.min(screen.width, screen.height) < 700 || (navigator.deviceMemory && navigator.deviceMemory < 4);
  var clamp = function (x, a, b) { return x < a ? a : x > b ? b : x; }, mixn = function (a, b, t) { return a + (b - a) * t; };
  var ease = function (a, b, x) { x = clamp((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); };

  /* ------------------------------------------------------------------ small matrix kit (column major) */
  function mul(a, b) { var o = new Float32Array(16); for (var c = 0; c < 4; c++) for (var r = 0; r < 4; r++) { var s = 0; for (var k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k]; o[c * 4 + r] = s; } return o; }
  function persp(vf, asp, n, f, sx, sy) { var t = 1 / Math.tan(vf / 2), o = new Float32Array(16); o[0] = t / asp; o[5] = t; o[8] = sx || 0; o[9] = sy || 0; o[10] = (f + n) / (n - f); o[11] = -1; o[14] = 2 * f * n / (n - f); return o; }
  function view(p, yaw, pitch) {           /* yaw + looks left, pitch + looks up; x right, y up, z toward the elevator */
    var cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
    var R = [cy, 0, -sy], U = [sy * sp, cp, cy * sp], B = [sy * cp, -sp, cy * cp];
    var d = function (v) { return -(v[0] * p[0] + v[1] * p[1] + v[2] * p[2]); };
    return new Float32Array([R[0], U[0], B[0], 0, R[1], U[1], B[1], 0, R[2], U[2], B[2], 0, d(R), d(U), d(B), 1]);
  }
  var NEAR = .08, FAR = 90, RAD = Math.PI / 180, CAPV = 52 * RAD, CAPA = 16 / 9;

  /* ------------------------------------------------------------------ the walk */
  var PATH = null, N = 0, G = null, gl = null;     /* PATH[i] = [x, z(three), height, yaw, pitch] */
  function at(s) {
    s = clamp(s, 0, N - 1); var i = Math.min(Math.floor(s), N - 2), t = s - i, a = PATH[i], b = PATH[i + 1], o = [];
    var p = PATH[Math.max(0, i - 1)], q = PATH[Math.min(N - 1, i + 2)];
    for (var k = 0; k < 5; k++) o.push(.5 * (2 * a[k] + (b[k] - p[k]) * t + (2 * p[k] - 5 * a[k] + 4 * b[k] - q[k]) * t * t + (3 * a[k] - p[k] - 3 * b[k] + q[k]) * t * t * t));
    return o;
  }
  function sAt(y) { for (var i = 1; i < N; i++) if (PATH[i][1] >= y) return i - 1 + (y - PATH[i - 1][1]) / (PATH[i][1] - PATH[i - 1][1]); return N - 1; }

  /* ------------------------------------------------------------------ shaders */
  var HEAD = "#version 300 es\nprecision highp float;precision highp int;precision highp sampler2D;\n";
  var VS_ROOM = HEAD + "layout(location=0) in vec3 a;uniform mat4 uVP,uA,uB;uniform float uS;uniform vec3 uO;out vec4 vA,vB;out vec3 vP;void main(){vec3 p=a*uS+uO;vP=p;vec4 q=vec4(p,1.);gl_Position=uVP*q;vA=uA*q;vB=uB*q;}";
  var FS_ROOM = HEAD + "in vec4 vA,vB;in vec3 vP;uniform sampler2D tA,tB,tD,dA,dB;uniform float uMix,uDoor,uSky;out vec4 o;" +
    "float lin(float z){z=z*2.-1.;return 2.*" + FAR.toFixed(1) + "*" + NEAR + "/(" + (FAR + NEAR).toFixed(3) + "-z*" + (FAR - NEAR).toFixed(3) + ");}" +
    "vec3 look(sampler2D t,vec2 uv){return texture(t,vec2(uv.x,1.-uv.y)).rgb;}" +
    "float vis(sampler2D d,vec4 c,out vec2 uv,out float ins){uv=vec2(.5);ins=0.;if(c.w<.05)return 0.;uv=c.xy/c.w*.5+.5;vec2 e=min(uv,1.-uv);ins=smoothstep(0.,.012,min(e.x,e.y));if(ins<=0.||uSky>.5)return ins;" +
    "vec2 px=1.2/vec2(textureSize(d,0));float s=0.,w=c.w*.985-.05;for(int i=0;i<4;i++){vec2 q=uv+px*vec2(float(i&1)*2.-1.,float(i>>1)*2.-1.);s+=step(w,lin(texture(d,q).r));}return ins*s*.25;}" +
    "void main(){vec2 ua,ub;float ia,ib;float a=vis(dA,vA,ua,ia),b=vis(dB,vB,ub,ib);float wa=(1.-uMix)*a,wb=uMix*b;" +
    "if(wa+wb<.02){wa=a*.02+ia*.001;wb=b*.02+ib*.001;}if(wa+wb<1e-5){wa=1.;ua=clamp(ua,.002,.998);}" +
    "vec3 ca=look(tA,ua);if(uDoor>0.&&vP.z>.12)ca=mix(ca,look(tD,ua),uDoor);o=vec4((ca*wa+look(tB,ub)*wb)/(wa+wb),1.);}";
  var FS_DEPTH = HEAD + "void main(){}";
  /* a video cut-out: colour on the left half, matte on the right half */
  var VS_BILL = HEAD + "layout(location=0) in vec2 a;uniform mat4 uVP;uniform vec3 uC,uR;uniform vec4 uBox;out vec2 v;void main(){v=a;vec3 p=uC+uR*mix(uBox.x,uBox.z,a.x)+vec3(0,1,0)*mix(uBox.y,uBox.w,a.y);gl_Position=uVP*vec4(p,1.);}";
  var CUT = "vec4 cut(sampler2D t,vec4 c,vec2 u){vec2 h=.75/vec2(textureSize(t,0));vec2 p=vec2(mix(c.x,c.z,u.x),mix(c.y,c.w,1.-u.y));p=clamp(p,c.xy+h*vec2(2.,1.),c.zw-h*vec2(2.,1.));vec3 k=texture(t,p).rgb;float a=smoothstep(.07,.93,texture(t,p+vec2(.5,0.)).r);return vec4(k,a);}";
  var FS_BILL = HEAD + "in vec2 v;uniform sampler2D t;uniform vec4 uCell;uniform vec4 uTint;uniform float uGam,uEdge;uniform vec3 uArm;out vec4 o;" + CUT + "void main(){vec4 c=cut(t,uCell,v);if(uEdge>0.)c.a*=smoothstep(.004,uEdge,v.y);if(uArm.z>0.&&v.y>.6)c.a*=v.x<.5?mix(uArm.x,1.,smoothstep(.355,.368,v.x)):mix(uArm.y,1.,1.-smoothstep(.694,.707,v.x));c.rgb=pow(c.rgb,vec3(uGam))*uTint.rgb;c.a*=uTint.a;if(c.a<.004)discard;o=vec4(c.rgb*c.a,c.a);}";
  /* the polished floor under a person: a soft contact shadow and a faint reflection */
  var VS_FLOOR = HEAD + "layout(location=0) in vec2 a;uniform mat4 uVP;uniform vec3 uC;uniform float uSz;out vec3 p;void main(){p=uC+vec3((a.x-.5)*uSz,.004,(a.y-.5)*uSz);gl_Position=uVP*vec4(p,1.);}";
  var FS_FLOOR = HEAD + "in vec3 p;uniform vec3 uC,uR,uE;uniform vec4 uBox,uCell,uTint;uniform sampler2D t;uniform float uRef;out vec4 o;" + CUT +
    "void main(){vec3 d=normalize(p-uE);d.y=-d.y;vec3 n=normalize(vec3(-uR.z,0.,uR.x));float k=dot(uC-p,n)/dot(d,n);vec4 r=vec4(0);if(k>0.){vec3 h=p+d*k;vec2 u=vec2((dot(h-uC,uR)-uBox.x)/(uBox.z-uBox.x),(h.y-uBox.y)/(uBox.w-uBox.y));" +
    "if(u.x>0.&&u.x<1.&&u.y<1.&&u.y>0.){float b=.004+u.y*.02;r=(cut(t,uCell,u)+cut(t,uCell,clamp(u+vec2(b,b),0.,1.))+cut(t,uCell,clamp(u-vec2(b,-b),0.,1.)))/3.;r.a*=uRef*exp(-h.y*1.15);}}" +
    "vec2 q=(p-uC).xz;float s=.52*exp(-dot(q,q)*14.)+.22*exp(-dot(q,q)*2.6);float a=uTint.a;o=vec4(r.rgb*uTint.rgb*r.a*a,1.-(1.-r.a*a)*(1.-s*a));}";
  var VS_DOOR = HEAD + "layout(location=0) in vec2 a;uniform mat4 uVP,uA;uniform vec4 uQ;uniform float uSl;out vec4 vA;void main(){vec3 p=vec3(mix(uQ.x,uQ.y,a.x),mix(0.,uQ.z,a.y),uQ.w);vA=uA*vec4(p,1.);p.x+=uSl;gl_Position=uVP*vec4(p,1.);}";
  var FS_DOOR = HEAD + "in vec4 vA;uniform sampler2D t;out vec4 o;void main(){vec2 u=vA.xy/vA.w*.5+.5;o=vec4(texture(t,vec2(u.x,1.-u.y)).rgb,1.);}";

  function prog(vs, fs) {
    var p = gl.createProgram();
    [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]].forEach(function (d) { var s = gl.createShader(d[0]); gl.shaderSource(s, d[1]); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error("shader: " + gl.getShaderInfoLog(s)); gl.attachShader(p, s); });
    gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error("link: " + gl.getProgramInfoLog(p));
    var u = {}, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); for (var i = 0; i < n; i++) { var a = gl.getActiveUniform(p, i); u[a.name] = gl.getUniformLocation(p, a.name); }
    p.u = u; return p;
  }
  function tex(w, h, depth) {
    var t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
    if (depth) gl.texImage2D(gl.TEXTURE_2D, 0, gl.DEPTH_COMPONENT24, w, h, 0, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, null);
    var f = depth ? gl.NEAREST : gl.LINEAR; gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, f); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, f);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); return t;
  }
  function bind(unit, t) { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t); }

  /* ------------------------------------------------------------------ the pictures: load the nearest first, keep few decoded */
  var F = [], KEEP = small ? 6 : 10, loading = 0, dir = small ? "m/" : "f/", decoding = 0;
  function pad(i) { return (i < 10 ? "0" : "") + i; }
  function want() {
    /* coarse first (every 8th, 4th, 2nd), and always the ones closest to where the visitor is */
    var best = -1, score = 1e9;
    for (var i = 0; i < N; i++) { var f = F[i]; if (f.st) continue; var lv = (i === N - 1 || i % 8 === 0) ? 0 : i % 4 === 0 ? 1 : i % 2 === 0 ? 2 : 3, d = Math.abs(i - cam.s); var sc = lv * 14 + d; if (sc < score) { score = sc; best = i; } }
    return best;
  }
  function pump() {
    while (loading < 4) {
      var i = want(); if (i < 0) return; load(i);
    }
  }
  function load(i) {
    F[i].st = 1; loading++;
    fetch(BASE + dir + pad(i) + ".webp").then(function (r) { if (!r.ok) throw 0; return r.blob(); }).then(function (b) { F[i].blob = b; F[i].st = 2; }).catch(function () { F[i].st = 9; }).then(function () { loading--; pump(); });
  }
  function decode(i) {
    var f = F[i]; if (!f || f.st !== 2 || f.tex || f.dec || decoding > 1) return;
    f.dec = 1; decoding++;
    createImageBitmap(f.blob, { colorSpaceConversion: "none", premultiplyAlpha: "none" }).then(function (b) { f.bmp = b; }).catch(function () { f.st = 9; }).then(function () { f.dec = 0; decoding--; });
  }
  function capVP(i) { var p = PATH[i]; return mul(persp(CAPV, CAPA, NEAR, FAR), view([p[0], p[2], -p[1]], p[3] * RAD, p[4] * RAD)); }
  function upload(i) {
    var f = F[i]; f.tex = tex(); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, f.bmp); f.bmp.close(); f.bmp = null; f.vp = capVP(i);
    f.dep = tex(G.dw, G.dh, true); gl.bindFramebuffer(gl.FRAMEBUFFER, G.fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, f.dep, 0);
    gl.viewport(0, 0, G.dw, G.dh); gl.clearDepth(1); gl.depthMask(true); gl.clear(gl.DEPTH_BUFFER_BIT); gl.enable(gl.DEPTH_TEST);
    gl.useProgram(G.depth); gl.uniformMatrix4fv(G.depth.u.uVP, false, f.vp); room(G.depth); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }
  function room(p) { gl.uniform1f(p.u.uS, .001); gl.uniform3f(p.u.uO, 0, 0, 0); gl.bindVertexArray(G.vao); gl.drawElements(gl.TRIANGLES, G.n, gl.UNSIGNED_INT, 0); }
  function trim(a, b) {
    var live = []; F.forEach(function (f, i) { if (f.tex && i !== a && i !== b && i !== 0) live.push(i); });
    if (live.length <= KEEP) return; live.sort(function (p, q) { return Math.abs(q - cam.s) - Math.abs(p - cam.s); });
    var f = F[live[0]]; gl.deleteTexture(f.tex); gl.deleteTexture(f.dep); f.tex = f.dep = null;
  }
  function pair(s) {
    var a = -1, b = -1, i; for (i = Math.floor(s); i >= 0; i--) if (F[i].tex) { a = i; break; } for (i = Math.floor(s) + 1; i < N; i++) if (F[i].tex) { b = i; break; }
    if (b < 0 && a === N - 1) { b = a; for (i = N - 5; i >= 0; i--) if (F[i].tex) { a = i; break; } return [a, b, a === b ? 0 : 1]; }   /* at the desk: an earlier picture fills the edges */
    if (a < 0) a = b; if (b < 0) b = a; return [a, b, a === b ? 0 : clamp((s - a) / (b - a), 0, 1)];
  }

  /* ------------------------------------------------------------------ people */
  function vid(name, loop, pre) {
    var v = document.createElement("video"); v.src = BASE + name; v.loop = !!loop; v.muted = true; v.playsInline = true; v.setAttribute("playsinline", ""); v.setAttribute("muted", ""); v.preload = pre || "auto"; v.crossOrigin = "anonymous";
    v.className = "of-src"; v.tabIndex = -1; v.setAttribute("aria-hidden", "true"); stage.insertBefore(v, stage.firstChild); var o = { v: v, tex: null, seen: -1, ok: false };
    if (v.requestVideoFrameCallback) { o.cb = true; var on = function () { o.fresh = true; v.requestVideoFrameCallback(on); }; v.requestVideoFrameCallback(on); }
    return o;
  }
  function pull(o) {
    var v = o.v; if (v.readyState < 2 || v.seeking || !v.videoWidth) return o.ok;
    if (o.cb ? (o.ok && !o.fresh) : (o.ok && v.currentTime === o.seen)) return true;
    if (!o.tex) o.tex = tex(); else gl.bindTexture(gl.TEXTURE_2D, o.tex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    try { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, v); } catch (e) { return o.ok; }
    o.seen = v.currentTime; o.fresh = false; o.stale = false; o.ok = true; return true;
  }
  function go(v) { var p = v.play(); if (p && p.catch) p.catch(function () { }); }

  /* Marius: pixels per metre, the floor line and the middle of his body in each clip (measured from the clips) */
  var CLIP = {
    walk: { ppm: 657, foot: 1290, cx: 384 }, idle: { ppm: 657, foot: 1290, cx: 384 },
    hello: { ppm: 657 * 1.74, foot: 2229, cx: 313, to: [657 * 1.79, 2286, 314] },   /* he comes a touch closer as he speaks */
    reply: { ppm: 657 * 1.772, foot: 2248, cx: 293, ask: 307 }
  };
  function box(k) { var c = CLIP[k]; if (c.to) { var q = clamp(V[k].v.currentTime / 15, 0, 1); c = { ppm: mixn(c.ppm, c.to[0], q), foot: mixn(c.foot, c.to[1], q), cx: mixn(c.cx, c.to[2], q) }; } var m = c.ask && V[k].v.currentTime < 3.38 ? c.ask : c.cx; return [-m / c.ppm, (c.foot - 1344) / c.ppm, (768 - m) / c.ppm, c.foot / c.ppm]; }
  var WALKPATH = [[-1.9, 20.3], [-2.0, 17.2], [.40, 12.6]], DESK = [0, 19.32], STAND = 162 / 24, SPEED = 1.27;
  var LINES = {
    hello: [[0, "Welcome to Moses Agentic."], [2.15, "I\u2019m Marius, your AI financier."], [5.2, "We arrange financing for commercial real estate and C&I, from first review through closing."], [12.65, "Now, let\u2019s get to business."]],
    ask: "Commercial real estate, or C&I?", tell: "Good. Tell me about the deal, and how much you need.",
    reach: "Understood. How do we reach you?", done: "Thank you. Our team will be right back to you."
  };
  var SEG = { ask: [.1, 3.3], tell: [3.45, 7.3], reach: [7.45, 10.85], done: [11, 15] };
  var man = { st: "wait", clip: "idle", old: null, fade: 1, pos: [-1.9, 20.3], show: 1, where: "hall", queue: null, helloDone: false };

  /* ------------------------------------------------------------------ state */
  var cam = { s: 0, t: 0, yaw: 0, pitch: 0, my: 0, mp: 0 }, doors = 0, ready = false, started = 0, V = {}, amb = null, sound = false, W = 0, H = 0, last = 0, seated = false, dead = false, skipTo = -1, fps = 60, qual = 1, slow = 0, hold = false;

  function size() {
    var r = canvas.getBoundingClientRect(), d = Math.min(window.devicePixelRatio || 1, small ? 1.6 : 1.5) * qual; W = Math.max(2, Math.round(r.width * d)); H = Math.max(2, Math.round(r.height * d));
    if (W * H > 2600000) { var k = Math.sqrt(2600000 / (W * H)); W = Math.round(W * k); H = Math.round(H * k); }
    if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
  }
  function progress() { var r = ROOT.getBoundingClientRect(), top = parseFloat(getComputedStyle(stage).top) || 0, len = r.height - stage.offsetHeight; return clamp((top - r.top) / Math.max(1, len), 0, 1); }
  /* page scroll to a place on the walk, with a pause where Marius greets you */
  var MAP = null;
  function toS(p) { for (var i = 1; i < MAP.length; i++) if (p <= MAP[i][0]) return mixn(MAP[i - 1][1], MAP[i][1], (p - MAP[i - 1][0]) / (MAP[i][0] - MAP[i - 1][0])); return N - 1; }

  /* ------------------------------------------------------------------ Marius: what he does and when */
  function play(k, from) {
    var o = V[k]; if (!o) return; if (man.clip !== k) { man.old = man.clip; man.fade = 0; man.clip = k; }
    var v = o.v; if (from != null && Math.abs(v.currentTime - from) > .06) { o.stale = true; o.fresh = false; try { v.currentTime = from; } catch (e) { } }
    v.muted = !(sound && (k === "hello" || k === "reply")); var p = v.play();
    if (p && p.catch) p.catch(function () { v.muted = true; setSound(false, true); go(v); });
  }
  function caption(t) { if (cap.dataset.t !== t) { cap.dataset.t = t; if (t) $("#ofCapT").textContent = t; cap.classList.toggle("on", !!t); ROOT.classList.toggle("talk", !!t); } }
  function walkPos(d) {     /* metres already walked along his line */
    for (var i = 1; i < WALKPATH.length; i++) { var a = WALKPATH[i - 1], b = WALKPATH[i], l = Math.hypot(b[0] - a[0], b[1] - a[1]); if (d <= l || i === WALKPATH.length - 1) { var t = clamp(d / l, 0, 1); return [mixn(a[0], b[0], t), mixn(a[1], b[1], t)]; } d -= l; }
  }
  var WLEN = 0; for (var wi = 1; wi < WALKPATH.length; wi++) WLEN += Math.hypot(WALKPATH[wi][0] - WALKPATH[wi - 1][0], WALKPATH[wi][1] - WALKPATH[wi - 1][1]);
  function ask(k) {            /* one of the four replies */
    man.seg = k; man.st = "say"; caption(LINES[k]); play("reply", SEG[k][0]);
  }
  function settle() { man.st = man.where === "desk" ? "desk" : "met"; play("idle"); if (man.queue) { var q = man.queue; man.queue = null; ask(q); } }
  function marius(dt, y) {
    var cur = V[man.clip]; if (cur.ok && !cur.stale) man.fade = Math.min(1, man.fade + dt / .22);
    if (man.st === "wait" && y > .3 && V.walk.v.readyState >= 3) { man.st = "walk"; V.hello.v.preload = "auto"; play("walk", Math.max(0, STAND - WLEN / SPEED - .25)); }
    if (man.st === "walk") {
      var left = Math.max(0, STAND - V.walk.v.currentTime), slow = left < .5 ? left * left : left - .25;   /* he slows over the last half second */
      man.pos = walkPos(WLEN - slow * SPEED); if (V.walk.v.ended || V.walk.v.currentTime > STAND + .35) { man.pos = WALKPATH[WALKPATH.length - 1]; man.st = "met"; play("idle"); man.at = performance.now(); }
    }
    if (man.st === "met" && !man.helloDone && !man.hi && (y > 7 || performance.now() - man.at > 1500)) { man.hi = true; man.st = "hello"; V.reply.v.preload = "auto"; play("hello", 0); }
    if (man.st === "hello") {
      var t = V.hello.v.currentTime, L = LINES.hello, c = ""; for (var i = 0; i < L.length; i++) if (t >= L[i][0]) c = L[i][1]; caption(c);
      if (V.hello.v.ended || t > 14.9) { man.helloDone = true; caption(""); settle(); }
    }
    if (man.st === "say") { var g = SEG[man.seg]; if (V.reply.v.currentTime >= g[1] || V.reply.v.ended) { V.reply.v.pause(); settle(); } }
    /* once you pass him he goes back behind his desk; walk back out and he meets you in the hall again */
    if (man.st !== "wait" && man.st !== "walk") {
      var target = y > 12.35 ? "desk" : y < 11.6 ? "hall" : man.where;
      if (target !== man.where) { man.where = target; man.show = target === "desk" ? -.35 : 0; man.pos = target === "desk" ? DESK : WALKPATH[2]; if (man.st === "met" || man.st === "desk") man.st = target === "desk" ? "desk" : "met"; }
      man.show = Math.min(1, man.show + dt / .55);
    }
    if (!seated && y > 16.35) { seated = true; openPanel(); }
  }

  /* ------------------------------------------------------------------ draw */
  /* when his hands are down by his sides in the speaking clips (they must not show twice while he gestures) */
  function hands(k, t) { return k === "hello" ? [1 - ease(1.9, 2.1, t) + ease(3.1, 3.3, t) - ease(4.3, 4.5, t) + ease(13.6, 13.8, t), 1 - ease(.2, .4, t) + ease(2.05, 2.25, t) - ease(4.3, 4.5, t) + ease(13.6, 13.8, t)] : [1 - ease(.2, .4, t) + ease(2.5, 2.7, t), 1 - ease(.8, 1, t) + ease(2.5, 2.7, t)]; }
  function drawMan(vp, eye, k, a) {
    var o = V[k]; if (!o || !pull(o) || a <= 0) return; var x = man.pos[0], z = -man.pos[1], dx = eye[0] - x, dz = eye[2] - z, l = Math.hypot(dx, dz); if (l < .75) return;
    a *= clamp((l - .75) / .45, 0, 1); var R = [dz / l, 0, -dx / l], b = box(k), ti = [1.0, .985, .965, a], cell = [0, 0, .5, 1];
    /* his speaking clips are framed from the thigh up: the standing clip carries his legs underneath */
    var legs = man.where === "hall" && b[1] > .1 && pull(V.idle), ft = legs ? V.idle.tex : o.tex, fb = legs ? box("idle") : b;
    if (man.where === "hall") { gl.useProgram(G.floor); bind(0, ft); gl.depthMask(false); var u = G.floor.u; gl.uniformMatrix4fv(u.uVP, false, vp); gl.uniform3f(u.uC, x, 0, z); gl.uniform3fv(u.uR, R); gl.uniform3fv(u.uE, eye); gl.uniform4fv(u.uBox, fb); gl.uniform4fv(u.uCell, cell); gl.uniform4fv(u.uTint, ti); gl.uniform1f(u.uSz, 3.4); gl.uniform1f(u.uRef, man.pos[1] > 13.4 ? .05 : .2); gl.uniform1i(u.t, 0); gl.bindVertexArray(G.quad); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); }
    if (legs) { var top = b[1] + .13, cut = 1 - (top - fb[1]) / (fb[3] - fb[1]); bill(vp, ft, [x, 0, z], R, [fb[0], fb[1], fb[2], top], [0, cut, .5, 1], ti, 1.0, 0, hands(k, o.v.currentTime)); }
    bill(vp, o.tex, [x, 0, z], R, b, cell, ti, 1.0, legs ? .11 / (b[3] - b[1]) : 0);
  }
  function bill(vp, t, c, R, b, cell, tint, gam, edge, arm) {
    gl.useProgram(G.bill); bind(0, t); gl.depthMask(false); var u = G.bill.u; gl.uniformMatrix4fv(u.uVP, false, vp); gl.uniform3fv(u.uC, c); gl.uniform3fv(u.uR, R); gl.uniform4fv(u.uBox, b); gl.uniform4fv(u.uCell, cell); gl.uniform4fv(u.uTint, tint); gl.uniform1f(u.uGam, gam); gl.uniform1f(u.uEdge, edge || 0); gl.uniform3f(u.uArm, arm ? arm[0] : 0, arm ? arm[1] : 0, arm ? 1 : 0); gl.uniform1i(u.t, 0);
    gl.bindVertexArray(G.quad); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
  function staff(vp, eye) {
    var o = V.staff; if (!o || !pull(o)) return; var L = G.meta.staff, m = G.meta.cell, list = [];
    for (var i = 0; i < 12; i++) { var c = G.meta.desks[i], z = -(c[1] - .12); if (z > eye[2] - .9) continue; list.push([Math.hypot(c[0] - eye[0], z - eye[2]), i, c[0], z]); }
    list.sort(function (a, b) { return b[0] - a[0]; });
    list.forEach(function (d) {
      var i = d[1], p = L[i], r = Math.floor(p / 4), k = p % 4, dk = m.desk[p] / m.h, dx = eye[0] - d[2], dz = eye[2] - d[3], ang = Math.atan2(dx, dz) * .55, R = [Math.cos(ang), 0, -Math.sin(ang)];
      var w = m.w / m.ppm, h = m.h / m.ppm, bot = .745 - (1 - dk) * h;
      bill(vp, o.tex, [d[2], 0, d[3]], R, [-w / 2, bot, w / 2, bot + h], [k / 8, r / 3, (k + 1) / 8, (r + 1) / 3], [.90, .895, .885, 1], 1.04);
    });
  }
  function draw(now) {
    if (dead) return; requestAnimationFrame(draw);
    var r = ROOT.getBoundingClientRect(), raw = (now - last) / 1000 || .016, dt = Math.min(.05, raw); last = now; fps += (1 / raw - fps) * .1;
    if (ready && !hold && raw < .5) { slow = raw > .03 ? slow + 1 : Math.max(0, slow - .5); if (slow > 45 && qual > .5) { qual *= .82; slow = 0; } }
    var seen = r.bottom > 0 && r.top < innerHeight; if (seen !== G.seen) { G.seen = seen; visible(seen); } if (!seen || document.hidden) return;
    size();
    /* where you are standing */
    var p = progress(), t = doors > .55 ? toS(p) : 0; if (man.st === "wait" || man.st === "walk") t = Math.min(t, G.gate); if (skipTo >= 0) { t = skipTo; }
    var want_ = (t - cam.s) * (1 - Math.exp(-dt * 4.2)), max = dt * G.speed; cam.s = clamp(cam.s + clamp(want_, -max, max), 0, N - 1);
    if (started && doors < 1) doors = Math.min(1, doors + dt / 1.9);
    var c = at(cam.s), k = 1 - Math.exp(-dt * 5); cam.yaw += (cam.my - cam.yaw) * k; cam.pitch += (cam.mp - cam.pitch) * k;
    marius(dt, c[1]);
    var asp = W / H, end = ease(N - 7, N - 1, cam.s), vf = (asp < 1 ? 50 : mixn(45, 38, end)) * RAD; vf = Math.min(vf, 2 * Math.atan(Math.tan(mixn(37.6, asp > 1.15 ? 32.5 : 37.6, end) * RAD) / asp));
    var shift = asp > 1.15 ? .30 * end : 0, bob = Math.sin(cam.s * 3.6) * .006 * Math.min(1, Math.abs(want_) * 14), br = Math.sin(now / 1900) * .0025;
    var eye = [c[0], c[2] + bob + br, -c[1]], vp = mul(persp(vf, asp, NEAR, FAR, shift, 0), view(eye, c[3] * RAD + cam.yaw * (1 - .72 * end), c[4] * RAD + cam.pitch));
    /* pictures around you */
    var near = [cam.s > N - 4 ? N - 6 : 0, Math.floor(cam.s), Math.floor(cam.s) + 1, Math.floor(cam.s) + 2, Math.floor(cam.s) - 1, Math.floor(cam.s) + 3], done = false, q;
    for (q = 0; q < near.length; q++) decode(near[q]);
    var pr = pair(cam.s); if (pr[0] < cam.s - 1.01 || pr[1] > cam.s + 1.01) for (q = 1; q < 9; q++) { decode(Math.floor(cam.s) - q); decode(Math.floor(cam.s) + 1 + q); }
    for (q = 0; q < N && !done; q++) if (F[q].bmp) { upload(q); done = true; }
    pr = pair(cam.s); if (pr[0] < 0) return; trim(pr[0], pr[1]);
    var A = F[pr[0]], B = F[pr[1]];
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, W, H); gl.disable(gl.BLEND); gl.enable(gl.DEPTH_TEST); gl.depthMask(true); gl.clearColor(.8, .85, .9, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.useProgram(G.room); var u = G.room.u; gl.uniformMatrix4fv(u.uVP, false, vp); gl.uniformMatrix4fv(u.uA, false, A.vp); gl.uniformMatrix4fv(u.uB, false, B.vp); gl.uniform1f(u.uMix, pr[2]); gl.uniform1f(u.uDoor, 1 - ease(.35, 1, doors));
    bind(0, A.tex); bind(1, B.tex); bind(2, A.dep); bind(3, B.dep); bind(4, G.doorTex); gl.uniform1i(u.tA, 0); gl.uniform1i(u.tB, 1); gl.uniform1i(u.dA, 2); gl.uniform1i(u.dB, 3); gl.uniform1i(u.tD, 4);
    gl.uniform1f(u.uSky, 0); room(G.room);
    gl.uniform1f(u.uSky, 1); gl.uniform1f(u.uS, 1); gl.uniform3f(u.uO, eye[0], eye[1], eye[2]); gl.bindVertexArray(G.sky); gl.drawArrays(gl.TRIANGLES, 0, 36);
    /* people, back to front */
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    var a = clamp(man.show, 0, 1), old = man.old && man.fade < 1, inHall = man.where === "hall" && man.pos[1] < 13;
    function him() { if (old) drawMan(vp, eye, man.old, a); drawMan(vp, eye, man.clip, a * (old ? man.fade : 1)); if (man.old && V[man.old] && man.fade >= 1) { if (man.old !== "idle") V[man.old].v.pause(); man.old = null; } }
    if (!inHall) him(); staff(vp, eye); if (inHall) him();
    /* elevator doors */
    if (doors < 1) {
      gl.disable(gl.BLEND); gl.depthMask(true); gl.useProgram(G.door); var d = G.door.u, sl = ease(0, .92, doors) * 1.07; gl.uniformMatrix4fv(d.uVP, false, vp); gl.uniformMatrix4fv(d.uA, false, F[0].vp || capVP(0)); bind(0, G.doorTex); gl.uniform1i(d.t, 0); gl.bindVertexArray(G.quad);
      [-1, 1].forEach(function (s) { gl.uniform4f(d.uQ, s < 0 ? -1.08 : 0, s < 0 ? 0 : 1.08, 2.62, .2); gl.uniform1f(d.uSl, s * sl); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); });
    }
    gl.depthMask(true); if (!ready) { ready = true; ROOT.classList.add("live"); setTimeout(function () { started = 1; ROOT.classList.add("open"); }, calm ? 0 : 700); }
    words(p, c[1]);
  }

  /* ------------------------------------------------------------------ headlines over the walk */
  var says = $$("[data-from]").map(function (e) { return [e, +e.dataset.from, +e.dataset.to]; }), chap = $$("[data-go]");
  function words(p, y) {
    var top = 0; says.forEach(function (w) { var on = ease(w[1] - .5, w[1] + .3, y) * (1 - ease(w[2] - .3, w[2] + .5, y)); if (w[1] < -1) on = (1 - ease(w[2] - .3, w[2] + .5, y)) * ease(.5, 1, doors); w[0].style.opacity = on.toFixed(3); w[0].style.transform = "translateY(" + ((1 - on) * 18).toFixed(1) + "px)"; w[0].classList.toggle("on", on > .5); top = Math.max(top, on); }); ROOT.style.setProperty("--sh", (doors < .5 ? .6 : ROOT.classList.contains("talk") ? .3 : .3 + .7 * top).toFixed(3));
    ROOT.style.setProperty("--p", (cam.s / (N - 1)).toFixed(4)); var cur = y < 2.2 ? 0 : y < 9.6 ? 1 : y < 12.6 ? 2 : 3; chap.forEach(function (b, i) { if (b.dataset.go !== "") b.setAttribute("aria-current", String(i === cur)); });
    ROOT.classList.toggle("moved", y > .2);
  }
  function scrollToS(s, quick) {
    var p = 1; for (var i = 1; i < MAP.length; i++) if (s <= MAP[i][1] + 1e-6) { p = mixn(MAP[i - 1][0], MAP[i][0], (s - MAP[i - 1][1]) / Math.max(1e-6, MAP[i][1] - MAP[i - 1][1])); break; }
    var top = parseFloat(getComputedStyle(stage).top) || 0, y = scrollY + ROOT.getBoundingClientRect().top - top + p * (ROOT.offsetHeight - stage.offsetHeight);
    window.scrollTo({ top: Math.ceil(y), behavior: quick || calm ? "auto" : "smooth" });
  }
  /* straight to the desk, for people who do not want the walk */
  function skip() {
    ROOT.classList.add("cutting"); setTimeout(function () {
      started = 1; doors = 1; cam.s = N - 1; V.reply.v.preload = "auto"; man.helloDone = true; man.hi = true; if (man.st !== "say") { man.where = "desk"; man.pos = DESK; man.show = 1; man.st = "desk"; V.hello.v.pause(); V.walk.v.pause(); man.old = null; man.fade = 1; man.clip = "idle"; if (V.idle) go(V.idle.v); }
      caption(""); scrollToS(N - 1, true); setTimeout(function () { ROOT.classList.remove("cutting"); }, 500);
    }, 260);
  }

  /* ------------------------------------------------------------------ sound */
  function setSound(on, quiet) {
    sound = on; soundB.setAttribute("aria-pressed", String(on)); soundB.querySelector("span").textContent = on ? "Sound on" : "Sound off"; ROOT.classList.toggle("hear", on);
    if (V.hello) V.hello.v.muted = !on; if (V.reply) V.reply.v.muted = !on;
    if (!amb) { amb = new Audio(BASE + "ambience.mp3"); amb.loop = true; amb.volume = .16; }
    if (on) { var p = amb.play(); if (p && p.catch) p.catch(function () { if (!quiet) setSound(false, true); }); } else amb.pause();
  }
  function visible(on) {
    if (!V.staff) return; if (on) { go(V.staff.v); if (V.idle) go(V.idle.v); if (sound && amb) go(amb); if (man.st === "walk") go(V.walk.v); if (man.st === "hello") go(V.hello.v); if (man.st === "say") go(V.reply.v); }
    else { Object.keys(V).forEach(function (k) { V[k].v.pause(); }); if (amb) amb.pause(); }
  }
  document.addEventListener("visibilitychange", function () { if (G) visible(!document.hidden && G.seen); });

  /* ------------------------------------------------------------------ the conversation at the desk */
  var st = { step: "ask", kind: "", rec: null }, SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  function show(id, on) { var e = $(id); if (e) e.hidden = !on; }
  function say(k) { if (dead || !G) { $("#ofLine").textContent = LINES[k]; return; } $("#ofLine").textContent = LINES[k]; if (man.st === "walk" || man.st === "wait") return; if (man.st === "hello") { if (k === "ask") { man.queue = "ask"; return; } man.helloDone = true; } ask(k); }
  function openPanel() { panel.classList.add("on"); panel.removeAttribute("inert"); if (st.step === "ask" && !st.asked) { st.asked = true; say("ask"); } }
  function kindOf(t) {
    t = (t || "").toLowerCase();
    if (/real estate|property|building|apartment|multifamily|retail|office|warehouse|cre\b|mortgage|refinanc|purchase|construction|land\b|hotel/.test(t)) return "CRE";
    if (/business|working capital|line of credit|equipment|c\s*&\s*i|c and i|industrial|inventory|payroll|expansion/.test(t)) return "C&I"; return "";
  }
  function choose(k) { st.kind = k; st.step = "tell"; $("#ofKind").textContent = k === "CRE" ? "Commercial real estate" : "Commercial & industrial (C&I)"; show("#ofAsk", false); show("#ofTell", true); show("#ofBack", true); say("tell"); note(""); }
  function note(t) { var n = $("#ofNote"); n.textContent = t; n.hidden = !t; }
  function toContact() { if (!$("#ofSaid").value.trim()) { note("Tell me a little about the loan first, by voice or by typing."); return; } if (st.rec) st.rec.stop(); note(""); st.step = "reach"; $("#ofHeard").textContent = "\u201c" + $("#ofSaid").value.trim() + "\u201d"; show("#ofTell", false); show("#ofForm", true); say("reach"); var f = $("#ofForm"); if (innerWidth > 720 && f.elements.name) f.elements.name.focus({ preventScroll: true }); }
  function listen(btn, label, onText) {
    if (st.rec) { st.rec.stop(); return; }
    if (!SR) { note("This browser can\u2019t take voice here. Please tap or type instead."); return; }
    var r = new SR(), fin = "", ta = $("#ofSaid"), before = ta.value.trim(), t = btn.querySelector("span"); r.lang = "en-US"; r.interimResults = true; r.continuous = true; st.rec = r;
    btn.classList.add("on"); btn.setAttribute("aria-pressed", "true"); t.textContent = "Listening. Tap when you\u2019re done."; note(""); if (amb) amb.volume = .03; if (V.reply && man.st === "say") { V.reply.v.pause(); settle(); }
    r.onresult = function (e) { var mid = ""; for (var i = e.resultIndex; i < e.results.length; i++) { if (e.results[i].isFinal) fin += e.results[i][0].transcript + " "; else mid += e.results[i][0].transcript; } if (st.step === "tell") ta.value = ((before ? before + " " : "") + fin + mid).trim(); else note("I heard: " + (fin + mid).trim()); if (st.step === "ask" && fin && kindOf(fin)) r.stop(); };
    r.onerror = function (e) { note(e.error === "not-allowed" || e.error === "service-not-allowed" ? "The microphone is blocked. You can allow it in your browser, or just type." : e.error === "no-speech" ? "I didn\u2019t catch that. Try again, or type it." : "Voice isn\u2019t working right now. Please type instead."); };
    r.onend = function () { st.rec = null; btn.classList.remove("on"); btn.setAttribute("aria-pressed", "false"); t.textContent = label; if (amb) amb.volume = .16; if (fin.trim()) onText(fin.trim()); };
    try { r.start(); } catch (e) { r.onend(); note("Voice isn\u2019t working right now. Please type instead."); }
  }
  function wire() {
    $$("[data-kind]").forEach(function (b) { b.addEventListener("click", function () { choose(b.dataset.kind); }); });
    if (!SR) { show("#ofMicAsk", false); show("#ofMic", false); show("#ofMicNote", false); }
    $("#ofMicAsk").addEventListener("click", function () { listen(this, "Or say it", function (t) { var k = kindOf(t); if (k) { $("#ofSaid").value = t; choose(k); } else note("I heard: \u201c" + t + "\u201d. Please tap one of the two."); }); });
    $("#ofMic").addEventListener("click", function () { listen(this, "Tap and tell Marius", function () { note("Fix anything I misheard, then continue."); }); });
    $("#ofNext").addEventListener("click", toContact);
    $("#ofBack").addEventListener("click", function () { if (st.rec) st.rec.stop(); note(""); if (st.step === "reach") { st.step = "tell"; show("#ofForm", false); show("#ofTell", true); $("#ofLine").textContent = LINES.tell; } else { st.step = "ask"; show("#ofTell", false); show("#ofAsk", true); show("#ofBack", false); $("#ofLine").textContent = LINES.ask; } });
    $("#ofForm").addEventListener("submit", function (e) {
      e.preventDefault(); var f = e.target, v = function (n) { return (f.elements[n].value || "").trim(); }, err = $("#ofErr"), btn = $("#ofSend");
      if (v("website")) return;
      if (!v("name") || (!v("email") && !v("phone"))) { err.textContent = "Please add your name and an email or phone number."; err.hidden = false; return; }
      err.hidden = true; btn.disabled = true;
      var data = { name: v("name"), company: v("company"), phone: v("phone"), email: v("email"), message: ["Request: Agentic Finance loan request (Marius, office)", "Financing type: " + (st.kind || "not chosen"), "In the customer\u2019s words: " + $("#ofSaid").value.trim()].join("\n"), language: "en", source: location.hostname || "mosesagentic.com", page: location.pathname, sentAt: new Date().toISOString() };
      fetch(ENDPOINT, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify(data) }).then(function (r) { if (!r.ok) throw 0; st.step = "done"; show("#ofForm", false); show("#ofBack", false); show("#ofDone", true); $("#ofDone").focus({ preventScroll: true }); say("done"); })
        .catch(function () { btn.disabled = false; err.textContent = "That did not go through. Please try again, or email welcome@mosesagentic.com."; err.hidden = false; });
    });
    /* the first tap inside the office also turns his voice on, unless the visitor switched it off */
    ROOT.addEventListener("click", function (e) { if (!sound && !st.mute && !e.target.closest("#ofSound") && G) setSound(true, true); });
    soundB.addEventListener("click", function () { st.mute = sound; setSound(!sound); });
    chap.forEach(function (b) { b.addEventListener("click", function () { if (!G) { panel.scrollIntoView({ behavior: "smooth", block: "center" }); return; } if (b.dataset.go === "skip") skip(); else scrollToS(sAt(+b.dataset.go)); }); });
    $$(".of-skip").forEach(function (b) { b.addEventListener("click", function (e) { e.preventDefault(); if (G && !dead) skip(); panel.scrollIntoView({ block: "nearest" }); }); });
    if (matchMedia("(pointer: fine)").matches && !calm) addEventListener("pointermove", function (e) { cam.my = -(e.clientX / innerWidth - .5) * 6.4 * RAD; cam.mp = -(e.clientY / innerHeight - .5) * 3.6 * RAD; }, { passive: true });
  }

  /* ------------------------------------------------------------------ start, or fall back to a still picture */
  function flat(why) { dead = true; G = null; ROOT.classList.add("flat"); panel.classList.add("on"); panel.removeAttribute("inert"); st.asked = true; $("#ofLine").textContent = LINES.ask; if (why && window.console) console.info("office: still view (" + why + ")"); }
  function inflate(buf) { var u = new Uint8Array(buf); if (u[0] !== 31 || u[1] !== 139) return buf; if (typeof DecompressionStream === "undefined") throw new Error("no DecompressionStream"); return new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer(); }
  function picture(url) { return fetch(url).then(function (r) { if (!r.ok) throw new Error(url); return r.blob(); }).then(function (b) { return createImageBitmap(b, { colorSpaceConversion: "none", premultiplyAlpha: "none" }); }); }
  function start() {
    gl = canvas.getContext("webgl2", { antialias: true, alpha: false, powerPreference: "high-performance" }); if (!gl) return flat("no WebGL2");
    canvas.addEventListener("webglcontextlost", function (e) { e.preventDefault(); flat("context lost"); });
    Promise.all([fetch(BASE + "office.json").then(function (r) { if (!r.ok) throw new Error("office.json"); return r.json(); }), fetch(BASE + "room.dat").then(function (r) { if (!r.ok) throw new Error("room.dat"); return r.arrayBuffer(); }).then(inflate), picture(BASE + (small ? "door-m.webp" : "door.webp"))]).then(function (d) {
      PATH = d[0].path; N = PATH.length; for (var i = 0; i < N; i++) F.push({ st: !d[0].have || d[0].have.indexOf(i) >= 0 ? 0 : 9 });
      G = { meta: d[0], dw: small ? 512 : 960, dh: small ? 288 : 540, seen: null };
      G.room = prog(VS_ROOM, FS_ROOM); G.depth = prog(VS_ROOM, FS_DEPTH); G.bill = prog(VS_BILL, FS_BILL); G.floor = prog(VS_FLOOR, FS_FLOOR); G.door = prog(VS_DOOR, FS_DOOR); G.fb = gl.createFramebuffer();
      var h = new Uint32Array(d[1], 0, 2), nv = h[0]; G.n = h[1]; var pos = new Int16Array(d[1], 8, nv * 3), off = 8 + nv * 6; off += off % 4; var idx = new Uint32Array(d[1], off, G.n);
      G.vao = gl.createVertexArray(); gl.bindVertexArray(G.vao); gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, pos, gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.SHORT, false, 0, 0); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx, gl.STATIC_DRAW);
      G.quad = gl.createVertexArray(); gl.bindVertexArray(G.quad); gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      var q = 40, C = [], fc = [[0, 1, 2], [0, 2, 1], [1, 2, 0]]; fc.forEach(function (a) { [-1, 1].forEach(function (s) { [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]].forEach(function (e) { var v = [0, 0, 0]; v[a[0]] = e[0] * q; v[a[1]] = e[1] * q; v[a[2]] = s * q; C.push(v[0], v[1], v[2]); }); }); });
      G.sky = gl.createVertexArray(); gl.bindVertexArray(G.sky); gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(C), gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
      G.doorTex = tex(); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, d[2]);
      var meet = sAt(10.55); G.gate = meet; G.speed = (N - 1) / 17.6 * 3.1; MAP = [[0, 0], [.44, sAt(9.4)], [.52, meet], [.66, meet + .001], [.95, N - 1], [1, N - 1]];
      var x = small ? "-s.mp4" : ".mp4"; V.staff = vid("staff" + x, true); V.idle = vid("idle" + x, true); V.walk = vid("walk" + x); V.hello = vid("hello" + x, false, "metadata"); V.reply = vid("reply" + x, false, "metadata");
      cam.s = 0; pump(); requestAnimationFrame(draw);
      /* sound is on from the start where the browser allows it (it does when you arrive by clicking from our own pages) */
      var probe = new Audio(BASE + "ambience.mp3"); probe.volume = 0; var pp = probe.play(); if (pp && pp.then) pp.then(function () { probe.pause(); setSound(true, true); }, function () { });
    }).catch(function (e) { flat(e && e.message); });
  }
  wire(); if (calm) flat("reduced motion"); else start();
  /* for our own tests */
  window.__office = { cam: cam, man: man, st: st, get ready() { return ready; }, get frames() { return F.map(function (f) { return f.st; }); }, get dead() { return dead; }, tex: function () { return F.filter(function (f) { return f.tex; }).length; }, V: V, jump: function (y) { doors = 1; started = 1; cam.s = sAt(y); scrollToS(cam.s, true); }, get fps() { return Math.round(fps); }, hq: function () { hold = true; qual = 1; } };
})();
